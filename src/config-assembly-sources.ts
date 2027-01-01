import type { hiddenExtentNameProblems, HiddenExtentDeclaration } from './hiddenextent.ts';
import { occluderNameProblems, type OccluderDeclaration } from './occluders.ts';
import type { paintingExtensionProblems } from './paintingextension.ts';
import { edgeSplitProblems } from './edgesplit.ts';
import { isAbsolute } from 'node:path';
import { PartsError, type Problem } from './errors.ts';
import { parseReceiptProducer } from './receiptproducer.ts';
import { SHA256_PATTERN, SHA256_RULE } from './editreceipt.ts';
import { readLayerTag } from './tags.ts';
import { type Json, type Check, show, partNameOk, isPlainObject } from './config-check.ts';
import type { ObjectReaders } from './config-object-readers.ts';

export interface AssemblySourceReaders extends ObjectReaders<
  'paintingExtension' | 'edgeSplit' | 'hiddenExtent' | 'occluder' | 'occluderTake' | 'partTake' | 'tagTake' | 'takeCrop'
  | 'takeReference' | 'editedParts' | 'editedPartReceipt' | 'editorReceipts' | 'editorReceipt'
> {
  hiddenExtentNameProblems: typeof hiddenExtentNameProblems;
  paintingExtensionProblems: typeof paintingExtensionProblems;
}

/** Validate at the early door too; resolve against the plan once that door reads it. */
/** Spell the object schema at the config door, then share semantic checks with assemble. */
export function checkPaintingExtensions(readers: AssemblySourceReaders, c: Check, value: Json, names: ReadonlySet<string> | null = null): void {
  const at = 'config.assemble.extend_painting';
  if (c.array(at, value, false)) (value as Json[]).forEach((entry, i) => {
    readers.paintingExtension(c, `${at}[${i}]`, entry);
  });
  for (const p of readers.paintingExtensionProblems(value, names)) {
    if (!c.problems.some(old => old.code === p.code && old.object === p.object)) c.problems.push(p);
  }
}

export function checkEdgeSplits(readers: AssemblySourceReaders, c: Check, value: Json, names: ReadonlySet<string> | null = null): void {
  const at = 'config.assemble.edge_splits';
  if (c.array(at, value, false)) (value as Json[]).forEach((entry, i) => {
    readers.edgeSplit(c, `${at}[${i}]`, entry);
  });
  for (const p of edgeSplitProblems(value, names)) {
    if (!c.problems.some(old => old.code === p.code && old.object === p.object)) c.problems.push(p);
  }
}

export function checkRequiredHiddenExtent(readers: AssemblySourceReaders, c: Check, a: Record<string, Json>, names: readonly string[] | null): void {
  if (!('require_hidden_extent' in a)) return;
  const at = 'config.assemble.require_hidden_extent';
  if (!c.array(at, a.require_hidden_extent, false)) return;
  const declarations: HiddenExtentDeclaration[] = [];
  (a.require_hidden_extent as Json[]).forEach((value, i) => {
    const row = readers.hiddenExtent(c, `${at}[${i}]`, value);
    if (row === null) return;
    const partOk = c.string(`${at}[${i}].part`, row.part);
    const coverOk = c.string(`${at}[${i}].occluder`, row.occluder);
    if (partOk && coverOk) declarations.push({ part: row.part as string, occluder: row.occluder as string });
  });
  c.problems.push(...readers.hiddenExtentNameProblems(declarations, names));
}

/**
 * Issue #1230 / #1241 / #1246 / #1251 / #1259: `config.assemble.occluders`, `[{image, sha256, under, over?, rgb_within, plate?, part?, grow?, guard?}]`.
 * Shape at every door; `under`, `over` and `part` resolved against the plan where the door reads it; the file and its
 * sha256 where the door knows the config's directory (`checkOccluderFiles`). Returns the declared `part` names, in order.
 */
export function checkOccluders(readers: AssemblySourceReaders, c: Check, a: Record<string, Json>, names: readonly string[] | null, readFiles?: (declarations: readonly OccluderDeclaration[]) => Problem[]): string[] {
  if (!('occluders' in a)) return [];
  const at = 'config.assemble.occluders';
  if (!c.array(at, a.occluders, false)) return [];
  const declarations: OccluderDeclaration[] = [];
  const partNames: string[] = [];
  (a.occluders as Json[]).forEach((value, i) => {
    const p = `${at}[${i}]`;
    const row = readers.occluder(c, p, value);
    if (row === null) return;
    const imageOk = c.string(`${p}.image`, row.image);
    const shaOk = typeof row.sha256 === 'string' && SHA256_PATTERN.test(row.sha256);
    if (!shaOk) c.fail('CONFIG_FIELD_TYPE', `${p}.sha256`, `is ${show(row.sha256)}; ${SHA256_RULE} is required`);
    let underOk = c.array(`${p}.under`, row.under, true);
    if (underOk) (row.under as Json[]).forEach((name, j) => { if (!c.string(`${p}.under[${j}]`, name)) underOk = false; });
    let overOk = true;
    if ('over' in row) {
      overOk = c.array(`${p}.over`, row.over, true);
      if (overOk) (row.over as Json[]).forEach((name, j) => { if (!c.string(`${p}.over[${j}]`, name)) overOk = false; });
    }
    const rgbOk = typeof row.rgb_within === 'number' && Number.isInteger(row.rgb_within) && row.rgb_within >= 0 && row.rgb_within <= 255;
    if (!rgbOk) c.fail('CONFIG_FIELD_TYPE', `${p}.rgb_within`, `is ${show(row.rgb_within)}; an integer from 0 to 255 is required`);
    const plateOk = !('plate' in row) || c.string(`${p}.plate`, row.plate);
    let partOk = true;
    let partName: string | undefined;
    if ('part' in row) {
      partOk = c.string(`${p}.part`, row.part);
      if (partOk) {
        partName = row.part as string;
        if (!partNameOk(partName)) {
          c.fail('CONFIG_PART_NAME', `${p}.part`, `names the part ${show(partName)}; a part name is a file name, so it may not be empty, start with "." or hold a slash`);
          partOk = false;
        } else {
          partNames.push(partName);
        }
      }
    }
    let growOk = true;
    let growVal: number | undefined;
    if ('grow' in row) {
      growOk = typeof row.grow === 'number' && Number.isInteger(row.grow) && row.grow >= 0;
      if (!growOk) c.fail('CONFIG_FIELD_TYPE', `${p}.grow`, `is ${show(row.grow)}; a non-negative integer is required`);
      else growVal = row.grow as number;
    }
    let guardOk = true;
    let guardVal: number | undefined;
    if ('guard' in row) {
      guardOk = typeof row.guard === 'number' && Number.isInteger(row.guard) && row.guard >= 0;
      if (!guardOk) c.fail('CONFIG_FIELD_TYPE', `${p}.guard`, `is ${show(row.guard)}; a non-negative integer is required`);
      else guardVal = row.guard as number;
    }
    if (imageOk && shaOk && underOk && overOk && rgbOk && plateOk && partOk && growOk && guardOk) {
      declarations.push({ image: row.image as string, sha256: row.sha256 as string, under: row.under as string[], ...('over' in row ? { over: row.over as string[] } : {}), rgb_within: row.rgb_within as number, ...('plate' in row ? { plate: row.plate as string } : {}), ...(partName !== undefined ? { part: partName } : {}), ...(growVal !== undefined ? { grow: growVal } : {}), ...(guardVal !== undefined ? { guard: guardVal } : {}) });
    }
  });
  c.problems.push(...occluderNameProblems(declarations, names));
  if (readFiles !== undefined) c.problems.push(...readFiles(declarations));
  return partNames;
}

export function checkTakeLayers(readers: AssemblySourceReaders, c: Check, value: Json, plan: string[] | null = null, assemble?: Record<string, Json>): void {
  const at = 'config.assemble.take';
  if (!c.array(at, value, false)) return;
  const seen = new Set<string>();
  (value as Json[]).forEach((v, i) => {
    const p = `${at}[${i}]`;
    const split = isPlainObject(v) && ('occluder' in v || ('tag' in v && !('tags' in v)));
    const region = !split && isPlainObject(v) && ('part' in v || 'seed' in v);
    const o = split
      ? readers.occluderTake(c, p, v)
      : region
        ? readers.partTake(c, p, v)
        : readers.tagTake(c, p, v);
    if (o === null) return;
    if (o.run !== 'full' && o.run !== 'head') c.fail('CONFIG_FIELD_TYPE', p + '.run', '"full" or "head" is required');
    for (const k of ['run_dir', 'st_input']) c.string(`${p}.${k}`, o[k]);
    if ('crop' in o) {
      const crop = readers.takeCrop(c, `${p}.crop`, o.crop);
      if (crop !== null) {
        const box = crop.box;
        if (!(Array.isArray(box) && box.length === 4 && box.every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) && box[2] > box[0] && box[3] > box[1])) c.fail('CONFIG_FIELD_TYPE', `${p}.crop.box`, 'requires [left, top, right, bottom], nonnegative safe integers with positive width/height in source-painting pixels');
        if (crop.resample !== 'bilinear') c.fail('CONFIG_FIELD_TYPE', `${p}.crop.resample`, '"bilinear" is required explicitly');
      }
    }
    if (split) {
      const partName = c.string(`${p}.part`, o.part) ? o.part : null;
      if (partName !== null && plan !== null && !plan.includes(partName)) {
        c.fail('CONFIG_NAME_RESOLVES', `${p}.part`, `names "${partName}"; a part named in assemble.plan is required`);
      }
      const reading = typeof o.tag === 'string' ? readLayerTag(o.tag) : null;
      if (reading === null || reading.group === 'author') {
        c.fail('CONFIG_TAG_KNOWN', `${p}.tag`, 'a See-through tag is required; author layers do not carry a See-through role');
      } else if (partName !== null && plan !== null && plan.includes(partName) && Array.isArray(assemble?.plan)) {
        const row = assemble.plan.find((r): r is Json[] => Array.isArray(r) && r[0] === partName);
        if (row !== undefined && (row[1] !== o.run || row[2] !== o.tag)) {
          c.fail('CONFIG_NAME_RESOLVES', `${p}.tag`, `is "${String(o.run)}:${String(o.tag)}" for part "${partName}"; assemble.plan declares ["${partName}", "${String(row[1])}", "${String(row[2])}"]`);
        }
      }
      const tagKey = `${String(o.run)}:${String(o.tag)}`;
      const partKey = `${String(o.run)}:part:${String(o.part)}`;
      if (seen.has(tagKey) || seen.has(partKey)) {
        c.fail('CONFIG_TAKE_UNIQUE', `${p}.tag`, `names ${tagKey} again; one donor per target tag is required`);
      }
      seen.add(tagKey);
      seen.add(partKey);
      const occOk = c.int(`${p}.occluder`, o.occluder, 0);
      if (occOk && partName !== null && assemble !== undefined) {
        const occluders = Array.isArray(assemble.occluders) ? assemble.occluders : [];
        const idx = o.occluder as number;
        const entry = occluders[idx];
        const under = isPlainObject(entry) && Array.isArray(entry.under) ? entry.under : null;
        const over = isPlainObject(entry) && Array.isArray(entry.over) ? entry.over : [];
        if (!isPlainObject(entry) || under === null) {
          c.fail('ASSEMBLE_TAKE_SPLIT_OCCLUDER', `${p}.occluder`, `index ${idx} does not exist in config.assemble.occluders (${occluders.length} declared); a valid occluder index is required`);
        } else if (over.includes(partName)) {
          c.fail('ASSEMBLE_TAKE_SPLIT_OCCLUDER', `${p}.part`, `names "${partName}", which is in config.assemble.occluders[${idx}].over; a split take is for a part under the occluder, not in its over`);
        } else if (!under.includes(partName)) {
          c.fail('ASSEMBLE_TAKE_SPLIT_OCCLUDER', `${p}.part`, `names "${partName}", which is not in config.assemble.occluders[${idx}].under; a part declared under that occluder is required`);
        }
      }
      return;
    }
    if (region) {
      if (o.reference !== undefined) {
        const r = readers.takeReference(c, `${p}.reference`, o.reference);
        if (r !== null) {
          if (typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256)) c.fail('CONFIG_FIELD_TYPE', `${p}.reference.sha256`, 'a lowercase SHA-256 of the reference PNG bytes is required');
          if ((r.source === true) === (typeof r.painting === 'string') || ('source' in r && r.source !== true)) c.fail('CONFIG_FIELD_TYPE', `${p}.reference`, 'exactly one of source: true or painting is required');
          if ('painting' in r) c.string(`${p}.reference.painting`, r.painting);
        }
      }
      if (c.string(`${p}.part`, o.part) && plan !== null && !plan.includes(o.part)) {
        c.fail('CONFIG_NAME_RESOLVES', `${p}.part`, `names "${o.part}"; a part named in assemble.plan is required`);
      }
      const key = `${String(o.run)}:part:${String(o.part)}`;
      if (seen.has(key)) c.fail('CONFIG_TAKE_UNIQUE', `${p}.part`, `names ${key} again; one donor per target part is required`);
      seen.add(key);
      const seed = o.seed;
      if (!(Array.isArray(seed) && seed.length === 2 && seed.every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0))) {
        c.fail('CONFIG_FIELD_TYPE', `${p}.seed`, 'requires [x, y], nonnegative safe integers in target-run canvas pixels');
      }
      return;
    }
    if (!c.array(p + '.tags', o.tags, true)) return;
    (o.tags as Json[]).forEach((tag, j) => {
      const reading = typeof tag === 'string' ? readLayerTag(tag) : null;
      if (reading === null || reading.group === 'author') c.fail('CONFIG_TAG_KNOWN', `${p}.tags[${j}]`, 'a See-through tag is required; author layers do not carry a See-through role');
      const key = `${String(o.run)}:${String(tag)}`;
      if (seen.has(key)) c.fail('CONFIG_TAKE_UNIQUE', `${p}.tags[${j}]`, `names ${key} again; one donor per target tag is required`);
      seen.add(key);
    });
  });
}

/** Whole-file rig-space receipts; file/baseline verification is at assemble. */
export function checkEditedParts(readers: AssemblySourceReaders, c: Check, value: Json, plan: Json | undefined): void {
  const at = 'config.assemble.edited_parts';
  const absolute = (path: string): boolean => isAbsolute(path) || /^(?:[\\/]|[A-Za-z]:[\\/])/.test(path);
  const o = readers.editedParts(c, at, value);
  if (o === null) return;
  if (typeof o.dir === 'string' && o.dir.trim().length === 0 && o.dir !== '') c.fail('CONFIG_FIELD_TYPE', at + '.dir', 'is blank; a non-empty directory is required');
  if ('dir' in o && c.string(at + '.dir', o.dir) && absolute(o.dir as string)) c.fail('CONFIG_FIELD_TYPE', at + '.dir', 'is absolute; a directory relative to the config is required');
  if (!('receipts' in o) || !c.array(at + '.receipts', o.receipts, false)) return;
  const names = Array.isArray(plan) ? new Set(plan.filter((r): r is Json[] => Array.isArray(r) && typeof r[0] === 'string').map(r => r[0] as string)) : null;
  const seen = new Map<string, number>();
  (o.receipts as Json[]).forEach((value, i) => {
    const p = at + '.receipts[' + i + ']';
    const r = readers.editedPartReceipt(c, p, value);
    if (r === null) return;
    if (!('editor' in r) && !('producer' in r)) c.fail('CONFIG_FIELD_PRESENT', p, 'requires either editor or producer');
    if ('editor' in r && 'producer' in r) c.fail('CONFIG_KEY_KNOWN', p + '.producer', 'cannot accompany editor; one producer declaration is required');
    if ('producer' in r) {
      try { parseReceiptProducer(r.producer, p + '.producer'); }
      catch (error) {
        if (!(error instanceof PartsError)) throw error;
        c.problems.push(...error.problems);
      }
    }
    if ('part' in r && c.string(p + '.part', r.part)) {
      const part = r.part as string;
      if (seen.has(part)) c.fail('ASSEMBLE_EDITED_PART_DUPLICATE', p + '.part', `names "${part}" again (first at receipts[${seen.get(part)}]); one receipt per part is required`);
      else seen.set(part, i);
      if (names !== null && !names.has(part)) c.fail('ASSEMBLE_EDITED_PART_UNKNOWN', p + '.part', `names "${part}"; an existing assemble.plan part is required`);
    }
    if ('file' in r && c.string(p + '.file', r.file) && absolute(r.file as string)) c.fail('CONFIG_FIELD_TYPE', p + '.file', 'is absolute; a PNG path relative to edited_parts.dir is required');
    if ('editor' in r) c.string(p + '.editor', r.editor);
    for (const key of ['part', 'file', 'editor'] as const) if (typeof r[key] === 'string' && (r[key] as string).trim().length === 0 && r[key] !== '') c.fail('CONFIG_FIELD_TYPE', p + '.' + key, 'is blank; a non-empty value is required');
    for (const key of ['sha256', 'from_sha256'] as const) if (key in r && (typeof r[key] !== 'string' || !SHA256_PATTERN.test(r[key] as string))) c.fail('CONFIG_FIELD_TYPE', p + '.' + key, `is ${show(r[key])}; ${SHA256_RULE} is required`);
  });
}

/** Existing source-image receipts keep their own config-relative file contract. */
export function checkEditorReceipts(readers: AssemblySourceReaders, c: Check, value: Json, at = 'config.assemble.editor_receipts'): void {
  const o = readers.editorReceipts(c, at, value);
  if (o === null) return;
  for (const k of ['required', 'trace_parts'] as const) {
    if (k in o && typeof o[k] !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${at}.${k}`, `is ${show(o[k])}; true or false is required`);
  }
  if (!('receipts' in o) || !c.array(`${at}.receipts`, o.receipts, false)) return;
  const seen = new Map<string, number>();
  (o.receipts as Json[]).forEach((v, i) => {
    const p = `${at}.receipts[${i}]`;
    const r = readers.editorReceipt(c, p, v);
    if (r === null) return;
    if ('file' in r && c.string(`${p}.file`, r.file)) {
      const file = r.file as string;
      if (seen.has(file)) c.fail('CONFIG_EDITOR_RECEIPT', `${p}.file`, `names "${file}" again (first at receipts[${seen.get(file)}]); one receipt per file is required`);
      else seen.set(file, i);
    }
    for (const k of ['sha256', 'from_sha256'] as const) {
      if (k in r && (typeof r[k] !== 'string' || !SHA256_PATTERN.test(r[k] as string))) c.fail('CONFIG_FIELD_TYPE', `${p}.${k}`, `is ${show(r[k])}; ${SHA256_RULE} is required`);
    }
    if ('editor' in r) c.string(`${p}.editor`, r.editor);
    if (typeof r.sha256 === 'string' && r.sha256 === r.from_sha256) c.fail('CONFIG_EDITOR_RECEIPT', `${p}.from_sha256`, `is ${r.from_sha256}, the receipt's own sha256; the bytes the edit started from are required, and an edit that left the bytes unchanged is not an edit`);
  });
}
