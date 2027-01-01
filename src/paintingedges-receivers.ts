import type { PaintingReceivers } from './paintingowner.ts';
import { RasterError } from './raster/types.ts';

function refuse(field: string, detail: string): never {
  throw new RasterError(`paintingEdges: owner.${field} ${detail}`);
}

function checkNames(names: readonly string[], field: string, count?: number): void {
  if (!Array.isArray(names) || (count !== undefined && names.length !== count)) {
    refuse(field, count === undefined ? 'requires an array of names' : `requires ${count} names, got ${names?.length}`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (!Object.hasOwn(names, i) || typeof name !== 'string' || name === '' || seen.has(name)) {
      refuse(`${field}[${i}]`, `is ${name}; a unique own nonempty name is required`);
    }
    seen.add(name);
  }
}

/** The edge pass consumes frozen per-pixel owner/receiver and per-part root tables. */
export function checkEdgeReceivers(owner: PaintingReceivers, parts: number, pixels: number): void {
  for (const key of ['supplier', 'names', 'receiverNames', 'pixels', 'roots', 'receivers', 'reasons', 'faults'] as const) {
    if (owner == null || !Object.hasOwn(owner, key)) refuse(key, 'is absent; an own field is required');
  }
  if (typeof owner.supplier !== 'string' || owner.supplier === '') refuse('supplier', 'requires a nonempty name');
  checkNames(owner.names, 'names');
  checkNames(owner.receiverNames, 'receiverNames', parts);
  for (const [field, count] of [['pixels', pixels], ['receivers', pixels], ['roots', parts]] as const) {
    const table = owner[field];
    if (!(table instanceof Int32Array) || table.length !== count) {
      refuse(field, `has length ${table?.length}; an Int32Array of length ${count} is required`);
    }
  }
  if (!Array.isArray(owner.faults)) refuse('faults', 'requires a lineage fault array');
  if (!Array.isArray(owner.reasons) || owner.reasons.length !== pixels) {
    refuse('reasons', `has length ${owner.reasons?.length}; an array of ${pixels} reasons is required`);
  }
  for (let i = 0; i < parts; i++) {
    const root = owner.roots[i];
    if (root < -1 || root >= owner.names.length) {
      refuse(`roots[${i}]`, `is ${root}; -1 or an index into names (length ${owner.names.length}) is required`);
    }
  }
  for (let p = 0; p < pixels; p++) {
    const id = owner.pixels[p];
    const receiver = owner.receivers[p];
    if (id < -2 || id >= owner.names.length) {
      refuse(`pixels[${p}]`, `is ${id}; -2, -1 or an index into names (length ${owner.names.length}) is required`);
    }
    if (receiver < -1 || receiver >= parts) {
      refuse(`receivers[${p}]`, `is ${receiver}; -1 or an index into receiverNames (length ${parts}) is required`);
    }
    if (!Object.hasOwn(owner.reasons, p) || typeof owner.reasons[p] !== 'string' || owner.reasons[p] === '') {
      refuse(`reasons[${p}]`, 'requires an own nonempty reason');
    }
  }
}
