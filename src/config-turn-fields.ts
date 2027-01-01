import { type Check, type Json, isPlainObject, isRecordKey, show } from './config-check.ts';
import { FACE_RATED_PITCH_BAND, FACE_RATED_YAW_BAND } from './turn-model.ts';

type TurnObjectReader = (c: Check, path: string, value: Json) => Record<string, Json> | null;
export type TurnReaders = Record<'roles' | 'bodyOnly' | 'depths' | 'boundary' | 'body' | 'surface' | 'head' | 'band', TurnObjectReader>;

export function checkGridField(c: Check, attached: ReadonlySet<string>, gAt: string, gv: Json): void {
  const isDimension = (n: Json): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 2;
  const checkGridPair = (pAt: string, pv: Json): void => {
    if (
      !Array.isArray(pv) || pv.length !== 2 || !Object.hasOwn(pv, 0) || !Object.hasOwn(pv, 1) ||
      !isDimension(pv[0]) || !isDimension(pv[1])
    ) {
      c.fail('CONFIG_FIELD_TYPE', pAt, `is ${show(pv)}; a [cols, rows] pair of integers >= 2 is required`);
    }
  };
  if (Array.isArray(gv)) {
    checkGridPair(gAt, gv);
  } else if (isPlainObject(gv)) {
    for (const [part, pv] of Object.entries(gv)) {
      if (isRecordKey(part)) continue;
      if (!attached.has(part)) {
        c.fail('CONFIG_NAME_RESOLVES', `${gAt}.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches`);
      }
      checkGridPair(`${gAt}.${part}`, pv);
    }
  } else {
    c.fail('CONFIG_FIELD_TYPE', gAt, `is ${show(gv)}; a [cols, rows] pair or object of part -> [cols, rows] is required`);
  }
}

export function checkUnitDepthsField(c: Check, attached: ReadonlySet<string>, bones: ReadonlySet<string>, uAt: string, uv: Json): void {
  if (!isPlainObject(uv)) {
    c.fail('CONFIG_FIELD_TYPE', uAt, `is ${show(uv)}; an object of part or bone name -> scalar depth is required`);
  } else {
    for (const [k, dv] of Object.entries(uv)) {
      if (isRecordKey(k)) continue;
      if (!attached.has(k) && !bones.has(k)) {
        c.fail('CONFIG_NAME_RESOLVES', `${uAt}.${k}`, `names "${k}", which is neither an attached part nor a declared bone`);
      }
      c.number(`${uAt}.${k}`, dv);
    }
  }
}

export function checkBoundaryDepths(read: TurnReaders, c: Check, attached: ReadonlySet<string>, bAt: string, value: Json, roles: Json): void {
  if (!isPlainObject(value)) { c.fail('CONFIG_FIELD_TYPE', bAt, 'requires an object of target part -> {neighbour, band}'); return; }
  for (const [target, raw] of Object.entries(value)) {
    const field = `${bAt}.${target}`;
    const declaration = read.boundary(c, field, raw);
    if (!attached.has(target)) c.fail('CONFIG_NAME_RESOLVES', field, `names "${target}"; an exact attached part name is required`);
    if (!isPlainObject(roles) || roles[target] !== 'surface') c.fail('CONFIG_FIELD_TYPE', field, `target "${target}" requires role "surface" in this turn group`);
    if (declaration === null) continue;
    for (const key of ['neighbour', 'band']) {
      if (!(key in declaration)) continue;
      const name = declaration[key];
      if (typeof name !== 'string' || name.length === 0) c.fail('CONFIG_FIELD_TYPE', `${field}.${key}`, 'requires an exact nonempty part name');
      else if (!attached.has(name)) c.fail('CONFIG_NAME_RESOLVES', `${field}.${key}`, `names "${name}"; an exact attached part name is required`);
    }
    if (typeof declaration.neighbour === 'string' && (!isPlainObject(roles) || roles[declaration.neighbour] !== 'surface' || declaration.neighbour === target)) {
      c.fail('CONFIG_FIELD_TYPE', `${field}.neighbour`, `requires a different surface in the same turn group as "${target}"`);
    }
  }
}

export function checkCounter(c: Check, at: string, o: Record<string, Json>): void {
  if ('counter' in o && c.number(`${at}.counter`, o.counter)) {
    const cnt = o.counter as number;
    if (cnt < 0 || cnt > 1) {
      c.fail('CONFIG_TURN_COUNTER_RANGE', `${at}.counter`, `is ${cnt}; a rear counter fraction in [0, 1] is required`);
    }
  }
}

export function checkBand(read: TurnReaders, c: Check, at: string, b: Json, hasAltFace: boolean): void {
  if (typeof b === 'number' && Number.isFinite(b) && b > 0) {
    if (b > FACE_RATED_YAW_BAND && !hasAltFace) {
      c.fail(
        'CONFIG_FACE_BAND_EXCEEDED',
        `${at}.band`,
        `rates yaw ±${b}° on a single face plate; the rated band for one face plate is yaw ±${FACE_RATED_YAW_BAND}° / pitch ±${FACE_RATED_PITCH_BAND}° — declare an alternate face set in config.assemble.alternates to go beyond ±${FACE_RATED_YAW_BAND}° / ±${FACE_RATED_PITCH_BAND}°`,
      );
    }
  } else if (isPlainObject(b)) {
    const bo = read.band(c, `${at}.band`, b);
    if (bo !== null) {
      const yawOk = !('yaw' in bo) || c.number(`${at}.band.yaw`, bo.yaw, 'positive');
      const pitchOk = !('pitch' in bo) || c.number(`${at}.band.pitch`, bo.pitch, 'positive');
      const yawVal = yawOk && typeof bo.yaw === 'number' ? bo.yaw : null;
      const pitchVal = pitchOk && typeof bo.pitch === 'number' ? bo.pitch : null;
      if (!hasAltFace && ((yawVal !== null && yawVal > FACE_RATED_YAW_BAND) || (pitchVal !== null && pitchVal > FACE_RATED_PITCH_BAND))) {
        const foundParts = [
          ...(yawVal !== null ? [`yaw ±${yawVal}°`] : []),
          ...(pitchVal !== null ? [`pitch ±${pitchVal}°`] : []),
        ];
        c.fail(
          'CONFIG_FACE_BAND_EXCEEDED',
          `${at}.band`,
          `rates ${foundParts.join(' / ')} on a single face plate; the rated band for one face plate is yaw ±${FACE_RATED_YAW_BAND}° / pitch ±${FACE_RATED_PITCH_BAND}° — declare an alternate face set in config.assemble.alternates to go beyond ±${FACE_RATED_YAW_BAND}° / ±${FACE_RATED_PITCH_BAND}°`,
        );
      }
    }
  } else {
    c.fail('CONFIG_FIELD_TYPE', `${at}.band`, `is ${show(b)}; a positive yaw number or {yaw, pitch} is required`);
  }
}
