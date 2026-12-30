import { type Problem, refuseIfAny } from './errors.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';

// Direct callers can bypass the config and parts readers. Check before the
// band defaults, name map and geometry operations erase the offending value.
export function checkTurnInputs({ turn, parts }: Depth25DTurnOptions): void {
  const problems: Problem[] = [];
  const record = (value: unknown, object: string): boolean => {
    if (value !== null && typeof value === 'object' && !Array.isArray(value) &&
        (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) return true;
    problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: `got ${Array.isArray(value) ? 'an array' : value === null ? 'null' : typeof value}; a plain record with own fields is required` });
    return false;
  };
  if (record(turn, 'config.turn')) {
    const band = turn.band;
    const angle = (value: number, object: string): void => {
      if (!Number.isFinite(value) || value <= 0) {
        problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: `is ${value}; a finite positive angle in degrees is required` });
      }
    };
    if (typeof band === 'number') angle(band, 'config.turn.band');
    else if (band !== undefined && record(band, 'config.turn.band')) {
      for (const axis of ['yaw', 'pitch'] as const) {
        const value = band[axis];
        if (value !== undefined) angle(value, `config.turn.band.${axis}`);
      }
    }
    if (turn.roles !== undefined) record(turn.roles, 'config.turn.roles');
    if (turn.body !== undefined && record(turn.body, 'config.turn.body')) record(turn.body.roles, 'config.turn.body.roles');
  }
  const seen = new Map<string, number>();
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const at = `parts.json parts[${i}]`;
    if (!Object.hasOwn(parts, i) || part == null) {
      problems.push({ code: 'PARTS_FIELD_PRESENT', object: at, detail: 'is missing; a part record is required at every index' });
      continue;
    }
    const previous = seen.get(part.name);
    if (previous === undefined) seen.set(part.name, i);
    else problems.push({ code: 'PARTS_NAME_UNIQUE', object: at, detail: `name "${part.name}" also appears at parts[${previous}]; a unique name is required` });
    const finite = (value: number, field: string): void => {
      if (!Number.isFinite(value)) {
        problems.push({ code: 'PARTS_FIELD_PRESENT', object: `${at}.${field}`, detail: `is ${value}; a finite number is required for "${part.name}"` });
      }
    };
    finite(part.x, 'x');
    finite(part.y, 'y');
    if (part.depth !== undefined) finite(part.depth.zScale, 'depth.zScale');
  }
  refuseIfAny(problems);
}
