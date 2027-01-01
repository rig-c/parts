/** Manifest values that must survive JSON serialization and resolve to the declared files. */
import { partDepthProblems as depthProblems } from './depthsheets.ts';
import { refuseIfAny, type Problem } from './errors.ts';
import { show } from './parts-records.ts';
import { PART_KEYS, REQUIRED_KEYS } from './parts-schema.ts';
import { checkSourceStateMap } from './parts-source-states.ts';

export type PartsFailure = (code: string, object: string, detail: string) => void;

function isFileSegment(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/[\\/\0]/.test(value) && value.isWellFormed();
}

export function isPartName(value: unknown): value is string {
  return isFileSegment(value) && !value.startsWith('.');
}

export function isPngFileName(value: unknown): value is string {
  return isFileSegment(value) && value.length > '.png'.length && value.endsWith('.png');
}

export function partDepthProblems(raw: unknown, at: string): Problem[] {
  const problems = depthProblems(raw, at);
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw) &&
      !problems.some(problem => problem.object === `${at}.image`) &&
      (!Object.hasOwn(raw, 'image') || !isPngFileName((raw as Record<string, unknown>).image))) {
    problems.push({ code: 'PARTS_DEPTH_REFERENCE', object: `${at}.image`,
      detail: 'requires one declared PNG filename with well-formed Unicode and no NUL bytes' });
  }
  return problems;
}

export function checkPartSourceStateMap(record: Record<string, unknown>, label: string, fail: PartsFailure): void {
  checkSourceStateMap(record, label, fail);
  const map = record.source_state_map as Record<string, unknown> | null;
  // The original rule already handles missing names, directory separators and leading dots.
  if (typeof map?.image === 'string' && /^[^/\\]+\.png$/.test(map.image) &&
      !map.image.startsWith('.') && !isPngFileName(map.image)) {
    fail('PARTS_FIELD_TYPE', `${label} source_state_map.image`,
      `is ${show(map.image)}; a PNG filename with well-formed Unicode and no NUL bytes is required`);
  }
}

export function checkPartBox(record: Record<string, unknown>, label: string, size: readonly number[] | null, fail: PartsFailure): void {
  const { x, y, w, h } = record;
  if (size === null || typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number' ||
      ![x, y, w, h].every(Number.isInteger)) return;
  const [W, H] = size;
  if (w < 1 || h < 1 || x + w > W || y + h > H) {
    fail('PARTS_BOX_INSIDE_RIG', label, `box ${x},${y} ${w}x${h}; a non-empty box inside the ${W}x${H} rig is required`);
  }
}

export function checkAlternatePartBox(record: Record<string, unknown>, label: string, size: readonly number[] | null, fail: PartsFailure): void {
  for (const field of ['x', 'y', 'w', 'h'] as const) {
    const value = record[field];
    if (!Object.hasOwn(record, field)) fail('PARTS_FIELD_PRESENT', `${label} field "${field}"`, 'is absent and required');
    else if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      fail('PARTS_FIELD_TYPE', `${label} field "${field}"`, `is ${typeof value === 'number' ? String(value) : show(value)}; a non-negative integer is required`);
    }
  }
  checkPartBox(record, label, size, fail);
}

export function checkInheritedFields(raw: Record<string, unknown>, label: string, fields: readonly string[], fail: PartsFailure): void {
  for (const field of fields) {
    if (!Object.hasOwn(raw, field) && field in raw) {
      fail('PARTS_FIELD_PRESENT', `${label} field "${field}"`, 'is inherited; a declaration must be written in parts.json');
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkRecords(list: unknown, label: string, fail: PartsFailure, visit: (record: Record<string, unknown>, at: string) => void): void {
  if (!Array.isArray(list)) {
    fail('PARTS_FIELD_TYPE', label, 'requires an array of records');
    return;
  }
  for (let i = 0; i < list.length; i++) {
    const at = `${label}[${i}]`;
    const record: unknown = Object.hasOwn(list, i) ? list[i] : undefined;
    if (!isRecord(record)) fail('PARTS_FIELD_TYPE', at, `is ${show(record)}; an own record object is required`);
    else visit(record, at);
  }
}

const INVENTORY_PART_FIELDS = ['name', 'depth', 'source_state_map'] as const;
const INVENTORY_SET_FIELDS = ['name', 'records', 'scene'] as const;
const INVENTORY_TOP_FIELDS = ['parts', 'alternates', 'scene', 'painting_in_rig'] as const;

export function checkInventoryShape(raw: unknown, label: string, writeFields?: readonly string[]): void {
  const problems: Problem[] = [];
  const fail: PartsFailure = (code, object, detail) => { problems.push({ code, object, detail }); };
  if (!isRecord(raw)) {
    fail('PARTS_FIELD_TYPE', label, `is ${show(raw)}; an object is required`);
  } else {
    const inheritedPartFields = writeFields === undefined ? INVENTORY_PART_FIELDS : PART_KEYS;
    const checkPart = (part: Record<string, unknown>, at: string): void => {
      checkInheritedFields(part, at, inheritedPartFields, fail);
    };
    checkInheritedFields(raw, label, writeFields ?? INVENTORY_TOP_FIELDS, fail);
    checkRecords(raw.parts, `${label} parts`, fail, (part, at) => {
      checkPart(part, at);
      if (writeFields !== undefined) {
        for (const field of REQUIRED_KEYS) {
          if (!(field in part)) fail('PARTS_FIELD_PRESENT', `${at} field "${field}"`, 'is absent and required');
        }
      }
    });
    if (Object.hasOwn(raw, 'alternates') && raw.alternates !== undefined) {
      checkRecords(raw.alternates, `${label} alternates`, fail, (set, at) => {
        checkInheritedFields(set, at, INVENTORY_SET_FIELDS, fail);
        // An absent set name would give every alternate the base part's path and role.
        if (!isPartName(set.name)) fail('PARTS_FIELD_TYPE', `${at} field "name"`, `is ${show(set.name)}; a file-name-safe set name is required`);
        checkRecords(set.records, `${at} records`, fail, checkPart);
      });
    }
  }
  refuseIfAny(problems);
}
