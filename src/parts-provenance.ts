/** Manifest validation and serialization of final pixel provenance and edited-part counts. */
import { compareRemovedRegions, editedPartReceiptProblem, orderedEditedPartReceipt, type EditedPartRemovedRegion } from './editedparts.ts';
import { show } from './parts-records.ts';
import { readFrom } from './parts-schema.ts';
import { AUTOMATIC_WRITERS, provenanceAddsUp, type PixelProvenance } from './provenance.ts';

export function orderedProvenance(p: PixelProvenance): PixelProvenance {
  return { unchanged_layer_px: p.unchanged_layer_px, hand_px: p.hand_px, automatic_px: p.automatic_px,
    edits: p.edits.map(e => ({ edit: e.edit, px: e.px })), automatic: p.automatic.map(e => ({ stage: e.stage, px: e.px })),
    ...(p.depth === undefined ? {} : { depth: { kind: p.depth.kind, values: p.depth.values.map(v => ({ group: v.group, ...(v.bone === undefined ? {} : { bone: v.bone }), value: v.value })) } }),
    ...(p.edited_part === undefined ? {} : { edited_part: {
      edit: p.edited_part.edit, dir: p.edited_part.dir,
      receipt: orderedEditedPartReceipt(p.edited_part.receipt),
      changed_px: p.edited_part.changed_px, changed_counted_px: p.edited_part.changed_counted_px,
      changed_excluded_px: p.edited_part.changed_excluded_px, removed_opaque_px: p.edited_part.removed_opaque_px,
      ...(p.edited_part.removed_opaque_regions === undefined ? {} : {
        removed_opaque_regions: p.edited_part.removed_opaque_regions.map(r => ({ box: [r.box[0], r.box[1], r.box[2], r.box[3]] as [number, number, number, number], px: r.px })),
      }),
    } }) };
}

/**
 * Issue #1383: `removed_opaque_regions`, when present, is a non-empty list of
 * `{box: [x, y, w, h], px}` inside the part box, in the writer's order, whose
 * `px` sum to `removed_opaque_px`. Absent is a manifest written before the
 * field existed, or an edit that removed nothing.
 */
function editedRemovedRegions(value: unknown, removed: number, w: unknown, h: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  const int = (n: unknown): n is number => Number.isSafeInteger(n);
  const rows = Array.isArray(value) ? value as unknown[] : null;
  const shaped = rows !== null && rows.length > 0 && int(w) && int(h) && rows.every(r => r !== null && typeof r === 'object' && !Array.isArray(r) &&
    Object.keys(r).sort().join(',') === 'box,px' && Array.isArray((r as EditedPartRemovedRegion).box) && (r as EditedPartRemovedRegion).box.length === 4 &&
    (r as EditedPartRemovedRegion).box.every(int) && int((r as EditedPartRemovedRegion).px));
  if (!shaped) {
    fail('PARTS_FIELD_TYPE', object, `is ${show(value)}; a non-empty list of {box: [x, y, w, h], px} with safe integers is required`);
    return;
  }
  const regions = rows as EditedPartRemovedRegion[];
  regions.forEach((r, i) => {
    const [x, y, bw, bh] = r.box;
    if (x < 0 || y < 0 || bw < 1 || bh < 1 || x + bw > (w as number) || y + bh > (h as number) || r.px < 1 || r.px > bw * bh) {
      fail('PARTS_COUNTS_ADD_UP', `${object}[${i}]`, `is box [${r.box.join(', ')}] px ${r.px}; a box of at least 1x1 inside the part's ${w as number}x${h as number} pixels and px from 1 to its area ${bw * bh} is required`);
    }
    if (i > 0 && compareRemovedRegions(regions[i - 1], r) > 0) fail('PARTS_FIELD_TYPE', `${object}[${i}]`, `box [${r.box.join(', ')}] follows box [${regions[i - 1].box.join(', ')}]; the order y, x, h, w, px is required`);
  });
  const sum = regions.reduce((n, r) => n + r.px, 0);
  if (sum !== removed) fail('PARTS_COUNTS_ADD_UP', object, `px sum to ${sum}; removed_opaque_px ${removed} is required`);
}

/** The same optional measurement contract for base and alternate records. */
export function checkProvenance(raw: unknown, opaque: unknown, object: string, fail: (code: string, object: string, detail: string) => void, hasScalar = false, identity?: { name: unknown; w: unknown; h: unknown }): void {
  const v = raw as PixelProvenance | null;
  const count = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0;
  const edit = (name: string): boolean => /^(cuts\[\d+\]|patches\[\d+\])$/.test(name) ||
    (/^edited_parts\[\d+\]$/.test(name) && name === v?.edited_part?.edit) ||
    (/^(full|head):author:/.test(name) && readFrom(name) !== null);
  const shape = v !== null && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).filter(k => k !== 'depth' && k !== 'edited_part').sort().join(',') === 'automatic,automatic_px,edits,hand_px,unchanged_layer_px' &&
    [v.unchanged_layer_px, v.hand_px, v.automatic_px].every(count) && Array.isArray(v.edits) && Array.isArray(v.automatic) &&
    v.edits.every(e => e !== null && typeof e === 'object' && Object.keys(e).sort().join(',') === 'edit,px' && typeof e.edit === 'string' && edit(e.edit) && count(e.px) && e.px > 0) &&
    v.automatic.every(e => e !== null && typeof e === 'object' && Object.keys(e).sort().join(',') === 'px,stage' && typeof e.stage === 'string' && Object.hasOwn(AUTOMATIC_WRITERS, e.stage) && count(e.px) && e.px > 0) &&
    new Set(v.edits.map(e => e.edit)).size === v.edits.length && new Set(v.automatic.map(e => e.stage)).size === v.automatic.length;
  if (!shape) {
    fail('PARTS_FIELD_TYPE', object, `is ${show(raw)}; unchanged_layer_px, hand_px and automatic_px as nonnegative safe integers, edits as distinct cuts[i]/patches[i]/<run>:author:<label> entries, and automatic as distinct known stage entries, each with a positive integer px, are required`);
  } else if (!count(opaque)) {
    fail('PARTS_FIELD_TYPE', object, `opaque_px is ${show(opaque)}; a nonnegative safe integer opaque_px is required beside provenance`);
  } else if (!provenanceAddsUp(v as PixelProvenance, opaque as number)) {
    const p = v as PixelProvenance;
    const total = p.unchanged_layer_px + p.hand_px + p.automatic_px;
    const hand = p.edits.reduce((n, e) => n + e.px, 0), automatic = p.automatic.reduce((n, e) => n + e.px, 0);
    fail('PARTS_COUNTS_ADD_UP', object, `unchanged_layer_px ${p.unchanged_layer_px} + hand_px ${p.hand_px} + automatic_px ${p.automatic_px} = ${total}; opaque_px ${opaque} is required; edit subtotal ${hand} (hand_px ${p.hand_px} required), stage subtotal ${automatic} (automatic_px ${p.automatic_px} required)`);
  }
  if (v !== null && typeof v === 'object' && 'edited_part' in v) {
    const e = v.edited_part;
    const keys = 'changed_counted_px,changed_excluded_px,changed_px,dir,edit,receipt,removed_opaque_px';
    const withRegions = 'changed_counted_px,changed_excluded_px,changed_px,dir,edit,receipt,removed_opaque_px,removed_opaque_regions';
    const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
    const relativePath = (value: unknown): boolean => nonempty(value) && !/^(?:[\\/]|[A-Za-z]:[\\/])/.test(value);
    const valid = e !== null && e !== undefined && typeof e === 'object' && !Array.isArray(e) && [keys, withRegions].includes(Object.keys(e).sort().join(',')) &&
      typeof e.edit === 'string' && /^edited_parts\[\d+\]$/.test(e.edit) && relativePath(e.dir) &&
      [e.changed_px, e.changed_counted_px, e.changed_excluded_px, e.removed_opaque_px].every(count) &&
      editedPartReceiptProblem(e.receipt) === undefined && e.receipt.part === identity?.name;
    if (!valid) fail('PARTS_FIELD_TYPE', object + ' edited_part', 'requires edited_parts[i], a config-relative dir, a receipt with the enclosing part name, dir-relative file, two lowercase sha256 hashes and either editor or producer, and four nonnegative safe integer change counts');
    else {
      const area = typeof identity?.w === 'number' && typeof identity.h === 'number' ? identity.w * identity.h : NaN;
      if (!Number.isSafeInteger(area) || !count(opaque) || e.changed_px !== e.changed_counted_px + e.changed_excluded_px ||
          e.changed_px > area || e.changed_counted_px > (opaque as number) || e.changed_excluded_px > area - (opaque as number) ||
          e.removed_opaque_px > e.changed_excluded_px) {
        fail('PARTS_COUNTS_ADD_UP', object + ' edited_part', `changed_px ${e.changed_px} must equal counted ${e.changed_counted_px} + excluded ${e.changed_excluded_px}; counted must fit opaque_px ${show(opaque)}, excluded must fit the remaining box pixels (area ${area}), and removed_opaque_px ${e.removed_opaque_px} must be at most changed_excluded_px`);
      }
      if ('removed_opaque_regions' in e) editedRemovedRegions(e.removed_opaque_regions, e.removed_opaque_px, identity?.w, identity?.h, object + ' edited_part.removed_opaque_regions', fail);
    }
  }
  if (v !== null && typeof v === 'object' && 'depth' in v) {
    const d = v.depth;
    const valid = !hasScalar && d !== null && typeof d === 'object' && !Array.isArray(d) &&
      Object.keys(d).sort().join(',') === 'kind,values' && d.kind === 'authored-unit' && Array.isArray(d.values) && d.values.length > 0 &&
      d.values.every(q => q !== null && typeof q === 'object' && !Array.isArray(q) &&
        Object.keys(q).sort().join(',') === (Object.hasOwn(q, 'bone') ? 'bone,group,value' : 'group,value') &&
        (q.group === 'head' || q.group === 'body') && typeof q.value === 'number' && Number.isFinite(q.value) &&
        (!Object.hasOwn(q, 'bone') || (typeof q.bone === 'string' && q.bone.length > 0))) &&
      new Set(d.values.map(q => `${q.group}:${q.bone ?? ''}`)).size === d.values.length &&
      d.values.every(q => q.bone !== undefined || d.values.filter(r => r.group === q.group).length === 1);
    if (!valid) fail('PARTS_FIELD_TYPE', object + ' depth', 'requires authored-unit with nonempty distinct head/body finite values, optional nonempty bone names, and no transported scalar reference');
  }
}

export function checkPaintingExtensionCount(r: Record<string, unknown>, label: string, fail: (code: string, object: string, detail: string) => void): void {
  if (!('painting_extension_px' in r)) return;
  const n = r.painting_extension_px;
  if (!Number.isSafeInteger(n) || (n as number) < 0) fail('PARTS_FIELD_TYPE', label + ' painting_extension_px', `is ${show(n)}; a nonnegative safe integer is required`);
  else if (!Number.isSafeInteger(r.opaque_px) || (n as number) > (r.opaque_px as number)) fail('PARTS_COUNTS_ADD_UP', label + ' painting_extension_px', `is ${show(n)}; at most opaque_px ${show(r.opaque_px)} is required`);
}
