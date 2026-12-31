import { type Check, type Json, DOORS, isPlainObject, isRecordKey, show } from './config-check.ts';
import { FACE_DEFORM_FRACTIONS, FACE_DEFORM_RANGES, type FaceDeformKey } from './turn-model.ts';

/** The recipe loader and the direct surface producer accept the same fractions. */
export function checkFaceFractions(c: Check, df: Json, at: string): void {
  if (!isPlainObject(df)) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.deform`, `is ${show(df)}; an object of face deform key -> per-degree fraction is required`);
  } else {
    const known = Object.keys(FACE_DEFORM_FRACTIONS);
    for (const key of known) {
      if (key in df && !Object.hasOwn(df, key)) c.fail('CONFIG_FIELD_PRESENT', `${at}.deform.${key}`, 'is inherited; declare it on this object or omit it');
    }
    for (const [key, val] of Object.entries(df)) {
      if (isRecordKey(key)) continue;
      if (key === 'note' || key.endsWith('_note')) {
        if (typeof val !== 'string') c.fail('CONFIG_FIELD_TYPE', `${at}.deform.${key}`, `is ${show(val)}; an annotation is a string`);
        continue;
      }
      if (!Object.hasOwn(FACE_DEFORM_FRACTIONS, key)) {
        c.fail('CONFIG_KEY_KNOWN', `${at}.deform.${key}`, `is not a known face deform fraction; expected one of ${known.join(', ')} — ${DOORS}`);
        continue;
      }
      if (c.number(`${at}.deform.${key}`, val)) {
        const [lo, hi] = FACE_DEFORM_RANGES[key as FaceDeformKey];
        if (val < lo || val > hi) {
          c.fail(
            'CONFIG_TURN_DEFORM_RANGE',
            `${at}.deform.${key}`,
            `is ${val}; a per-degree fraction in [${lo}, ${hi}] is required (default ${FACE_DEFORM_FRACTIONS[key as FaceDeformKey]})`,
          );
        }
      }
    }
  }
}
