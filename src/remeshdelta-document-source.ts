import type { Problem } from './errors.ts';
import { hasFields, isActArray, isActId, isActRecord, isActVec, isId, isNumber, isRecord, ownField } from './remeshdelta-document-fields.ts';

const ACT_SOURCE_FIELDS = ['vertexCount', 'triangleCount', 'hullLength', 'hash', 'frame', 'positions'];

export function appendSourceProblems(
  problems: Problem[], source: unknown, object: string, act: boolean,
  show: (v: unknown) => string, isSha256: (v: unknown) => boolean,
): void {
  const src = source;
  const validId = act ? isActId : isId;
  if (!isRecord(src) || (act && !isActRecord(src)) ||
      !validId(ownField(src, 'vertexCount')) || !validId(ownField(src, 'triangleCount')) ||
      !validId(ownField(src, 'hullLength')) || (act ? !isSha256(ownField(src, 'hash')) : typeof ownField(src, 'hash') !== 'string')) {
    const required = act ? 'vertexCount, triangleCount and hullLength must be whole numbers and hash must be 64 lowercase hex digits' : '{ vertexCount, triangleCount, hullLength: whole numbers, hash: a string } is required';
    problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source`, detail: `is ${show(src)}; ${required}` });
    return;
  }
  if (!act) return;
  if (!hasFields(src, ACT_SOURCE_FIELDS)) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source`, detail: `has keys ${Object.keys(src).join(', ')}; requires exactly ${ACT_SOURCE_FIELDS.join(', ')}` });
  const frame = ownField(src, 'frame');
  const positions = ownField(src, 'positions');
  if (!isActRecord(frame) || !hasFields(frame, ['width', 'height']) || !isNumber(frame.width) || frame.width <= 0 || !isNumber(frame.height) || frame.height <= 0) {
    problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.frame`, detail: `is ${show(frame)}; width and height must each be positive finite numbers` });
  }
  if (!isActArray(positions)) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.positions`, detail: 'must be a dense array of unrounded crop-pixel coordinate pairs in source-vertex order' });
  else if (positions.length !== src.vertexCount) problems.push({ code: 'REMESH_DELTA_SOURCE', object: `${object} source.positions`, detail: `holds ${positions.length} positions; source.vertexCount requires ${src.vertexCount}` });
  else {
    const bad = positions.findIndex(p => !isActVec(p));
    if (bad >= 0) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.positions[${bad}]`, detail: `is ${show(positions[bad])}; two finite coordinates without negative zero are required` });
  }
}
