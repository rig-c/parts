/** Ordering and validation of per-part source visibility, state maps and overlap records. */
import { show } from './parts-records.ts';
import type { PartSourceOverlap, PartSourceVisibility } from './parts.ts';

export const SOURCE_UNDECIDED_REASONS = ['partial-top', 'depth-tie', 'mixed-source-states'] as const;

export function orderedSourceVisibility(value: PartSourceVisibility): PartSourceVisibility {
  return {
    source_layers: [...value.source_layers].sort(),
    visible_px: value.visible_px,
    occluded_px: value.occluded_px,
    undecided_px: {
      'partial-top': value.undecided_px['partial-top'],
      'depth-tie': value.undecided_px['depth-tie'],
      'mixed-source-states': value.undecided_px['mixed-source-states'],
    },
    unrecorded_px: value.unrecorded_px,
  };
}

export function orderedSourceOverlap(value: PartSourceOverlap): PartSourceOverlap {
  return {
    front: value.front,
    source_layers: [...value.source_layers].sort(),
    overlap_px: value.overlap_px,
    inverted_px: value.inverted_px,
    agreeing_px: value.agreeing_px,
    unordered_px: value.unordered_px,
    undecided_px: {
      'partial-top': value.undecided_px['partial-top'],
      'depth-tie': value.undecided_px['depth-tie'],
      'mixed-source-states': value.undecided_px['mixed-source-states'],
    },
    unrecorded_px: value.unrecorded_px,
    ...(value.native_samples === undefined ? {} : { native_samples: {
      overlap_px: value.native_samples.overlap_px, inverted_px: value.native_samples.inverted_px,
    } }),
  };
}

/**
 * Pairwise source visibility over overlapping opaque pixels (issue #1474); names resolve within the carrying list.
 * The primary list is the draw order, so a front part comes later in it. An alternate set draws a front-slot part
 * after a target parts.json does not record (`pairs` is given): there a front is another record of the set, and
 * each pair of records is reported once.
 */
export function checkSourceOverlaps(raw: unknown, r: Record<string, unknown>, names: ReadonlyArray<unknown>, index: number, label: string, fail: (code: string, object: string, detail: string) => void, pairs?: Set<string>): void {
  const at = label + ' source_overlaps';
  if (!('source_visibility' in r)) fail('PARTS_FIELD_PRESENT', `${label} field "source_visibility"`, 'is absent; source_overlaps is written only beside it');
  if (!Array.isArray(raw)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; an array of overlap rows is required`);
    return;
  }
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  const fields = ['front', 'source_layers', 'overlap_px', 'inverted_px', 'agreeing_px', 'unordered_px', 'undecided_px', 'unrecorded_px'];
  let previous = index;
  raw.forEach((row: unknown, i) => {
    const rowAt = `${at}[${i}]`;
    const value = row as Record<string, unknown> | null;
    if (value === null || typeof value !== 'object' || Array.isArray(value) ||
        !fields.every(k => Object.hasOwn(value, k)) || Object.keys(value).some(k => k !== 'native_samples' && !fields.includes(k))) {
      fail('PARTS_FIELD_TYPE', rowAt, `is ${show(row)}; requires ${fields.join(', ')} and accepts optional native_samples`);
      return;
    }
    const front = names.indexOf(value.front);
    if (pairs !== undefined) {
      const key = JSON.stringify([String(r.name), String(value.front)].sort());
      if (typeof value.front !== 'string' || front < 0 || front === index || pairs.has(key)) {
        fail('PARTS_FIELD_TYPE', `${rowAt} front`, `is ${show(value.front)}; another record of the set, each pair of records once, is required`);
      } else pairs.add(key);
    } else if (typeof value.front !== 'string' || front <= previous) {
      const later = names.slice(index + 1).filter(n => typeof n === 'string').map(n => JSON.stringify(n)).join(', ') || 'none';
      fail('PARTS_FIELD_TYPE', `${rowAt} front`, `is ${show(value.front)}; a part drawn later than this one, once each in draw order, is required (later parts: ${later})`);
    } else previous = front;
    const layers = value.source_layers;
    if (!Array.isArray(layers) || layers.some(k => typeof k !== 'string' || !/^(full|head):.+$/.test(k)) ||
        new Set(layers).size !== layers.length) {
      fail('PARTS_FIELD_TYPE', `${rowAt} source_layers`, `is ${show(layers)}; requires unique full: or head: layer names`);
    }
    const undecided = value.undecided_px as Record<string, unknown> | null;
    const counts = ['overlap_px', 'inverted_px', 'agreeing_px', 'unordered_px', 'unrecorded_px'];
    if (undecided === null || typeof undecided !== 'object' || Array.isArray(undecided) ||
        Object.keys(undecided).length !== SOURCE_UNDECIDED_REASONS.length || !SOURCE_UNDECIDED_REASONS.every(k => count(undecided[k])) ||
        !counts.every(k => count(value[k]))) {
      fail('PARTS_FIELD_TYPE', rowAt, `is ${show(row)}; overlap counts must be non-negative safe integers for each class and undecided reason`);
      return;
    }
    const [overlap, inverted, agreeing, unordered, unrecorded] = counts.map(k => value[k] as number);
    const total = inverted + agreeing + unordered + unrecorded + SOURCE_UNDECIDED_REASONS.reduce((n, k) => n + Number(undecided[k]), 0);
    if (overlap === 0 || total !== overlap) fail('PARTS_COUNTS_ADD_UP', rowAt, `classes sum to ${total}; a positive overlap_px equal to that sum is required, found ${overlap}`);
    if (count(r.opaque_px) && overlap > r.opaque_px) fail('PARTS_COUNTS_ADD_UP', rowAt, `overlap_px ${overlap} is above opaque_px ${r.opaque_px}; at most opaque_px is required`);
    if (Array.isArray(layers) && (layers.length === 0) !== (inverted === 0)) {
      fail('PARTS_COUNTS_ADD_UP', `${rowAt} source_layers`, `lists ${layers.length} layer(s) for inverted_px ${inverted}; the layers of the inverted pixels, none exactly when there are none, are required`);
    }
    if (Object.hasOwn(value, 'native_samples')) {
      const native = value.native_samples as Record<string, unknown> | null;
      const nativeAt = `${rowAt} native_samples`;
      if (native === null || typeof native !== 'object' || Array.isArray(native) ||
          Object.keys(native).length !== 2 || !count(native.overlap_px) || !count(native.inverted_px)) {
        fail('PARTS_FIELD_TYPE', nativeAt, `is ${show(native)}; requires exactly overlap_px and inverted_px as non-negative safe integers`);
      } else if (native.overlap_px === 0 || native.inverted_px > native.overlap_px) {
        fail('PARTS_COUNTS_ADD_UP', nativeAt,
          `has inverted_px ${native.inverted_px} and overlap_px ${native.overlap_px}; a positive overlap_px at least as large as inverted_px is required`);
      }
    }
  });
}

/** Additive ownership census; not another term in the value partition. */
export function checkSourceVisibility(raw: unknown, opaque: unknown, label: string, fail: (code: string, object: string, detail: string) => void): void {
  const value = raw as Record<string, unknown> | null;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  const fields = ['source_layers', 'visible_px', 'occluded_px', 'undecided_px', 'unrecorded_px'];
  const at = label + ' source_visibility';
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every(k => Object.hasOwn(value, k))) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; requires exactly ${fields.join(', ')}`);
    return;
  }
  const layers = value.source_layers;
  if (!Array.isArray(layers) || layers.some(k => typeof k !== 'string' || !/^(full|head):.+$/.test(k)) ||
      new Set(layers).size !== layers.length) {
    fail('PARTS_FIELD_TYPE', at, `source_layers is ${show(layers)}; requires unique full: or head: layer names`);
  }
  const undecided = value.undecided_px as Record<string, unknown> | null;
  if (undecided === null || typeof undecided !== 'object' || Array.isArray(undecided) ||
      Object.keys(undecided).length !== SOURCE_UNDECIDED_REASONS.length || !SOURCE_UNDECIDED_REASONS.every(k => count(undecided[k])) ||
      !count(value.visible_px) || !count(value.occluded_px) || !count(value.unrecorded_px)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; visibility counts must be non-negative safe integers for each state and undecided reason`);
    return;
  }
  const total = value.visible_px + value.occluded_px + value.unrecorded_px +
    SOURCE_UNDECIDED_REASONS.reduce((n, k) => n + Number(undecided[k]), 0);
  if (!count(opaque)) fail('PARTS_FIELD_TYPE', at, `opaque_px is ${show(opaque)}; a non-negative safe integer is required`);
  else if (total !== opaque) fail('PARTS_COUNTS_ADD_UP', at, `state counts sum to ${total}; opaque_px ${opaque} is required`);
}

/** The map's reference only; `readSourceStateMap` (src/sourcestates.ts) reads the file it names. */
export function checkSourceStateMap(r: Record<string, unknown>, label: string, fail: (code: string, object: string, detail: string) => void): void {
  const at = label + ' source_state_map';
  const v = r.source_state_map as Record<string, unknown> | null;
  if (!('source_visibility' in r)) fail('PARTS_FIELD_TYPE', at, 'is present without source_visibility; the map locates source_visibility\'s counts, and a record without them has nothing for it to locate');
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== 'image,sha256' ||
      typeof v.image !== 'string' || !/^[^/\\]+\.png$/.test(v.image) || v.image.startsWith('.') ||
      typeof v.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.sha256)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(v)}; exactly image (one PNG filename in parts/) and sha256 (lowercase 64-hex) are required`);
  }
}
