import { type Check, type Json, isPlainObject, show } from './config-check.ts';
import type { AnimationsFrom } from './config-model-motion.ts';
import { EAR_DEPTH_RANGE, FACE_RATED_PITCH_BAND, FACE_RATED_YAW_BAND } from './turn-model.ts';

export function hasAlternateFaceSet(assemble: Json, planParts: readonly string[]): boolean {
  if (!isPlainObject(assemble) || !Array.isArray(assemble.alternates)) return false;
  const allParts = new Set(planParts);
  for (const alt of assemble.alternates) {
    if (!isPlainObject(alt)) continue;
    const hides = Array.isArray(alt.hides) ? alt.hides : [];
    if (Array.isArray(alt.parts)) {
      if (alt.parts.includes('face') && !hides.includes('face')) return true;
    } else if (allParts.has('face') && !hides.includes('face')) {
      return true;
    }
  }
  return false;
}

function maxDeriveDegrees(anim: unknown): number {
  if (!isPlainObject(anim) || !Array.isArray(anim.tracks)) return 0;
  let maxDeg = 0;
  for (const tr of anim.tracks) {
    if (!isPlainObject(tr) || !Array.isArray(tr.keys)) continue;
    for (const k of tr.keys) {
      if (!isPlainObject(k) || !isPlainObject(k.derive)) continue;
      const deg = k.derive.degrees;
      if (typeof deg === 'number' && Number.isFinite(deg)) {
        const a = Math.abs(deg);
        if (a > maxDeg) maxDeg = a;
      }
    }
  }
  return maxDeg;
}

export function checkFaceAnimationBand(c: Check, animations: AnimationsFrom, hasAltFace: boolean, turn?: Json, attached?: Set<string>): void {
  const at = `config.motion.animations_from (${animations.file}).animations`;
  const maxYaw = maxDeriveDegrees(animations.table.turn);
  const maxPitch = maxDeriveDegrees(animations.table.tilt);
  if (maxYaw > 0 || maxPitch > 0) {
    if (turn === undefined) {
      c.fail(
        'CONFIG_TURN_REQUIRED',
        'config.turn',
        "is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys; copy the turn block propose drafted into config.turn so the head pivot and each head part's depth are declared",
      );
    } else if (isPlainObject(turn) && isPlainObject(turn.depths) && !isPlainObject(turn.roles) && attached !== undefined) {
      for (const reqPart of ['face', 'hair_front', 'hair_back'] as const) {
        if (attached.has(reqPart) && !Object.hasOwn(turn.depths, reqPart)) {
          c.fail(
            'CONFIG_TURN_REQUIRED',
            `config.turn.depths.${reqPart}`,
            `is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys and "${reqPart}" is attached; include "${reqPart}"'s See-through depth_median in config.turn.depths so the head pivot and fraction are defined`,
          );
        }
      }
    }
  }
  if (maxYaw > FACE_RATED_YAW_BAND && !hasAltFace) {
    c.fail(
      'CONFIG_FACE_BAND_EXCEEDED',
      `${at}.turn`,
      `rates yaw ±${maxYaw}° on a single face plate; the rated band for one face plate is yaw ±${FACE_RATED_YAW_BAND}° / pitch ±${FACE_RATED_PITCH_BAND}° — declare an alternate face set in config.assemble.alternates to go beyond ±${FACE_RATED_YAW_BAND}° / ±${FACE_RATED_PITCH_BAND}°`,
    );
  }
  if (maxPitch > FACE_RATED_PITCH_BAND && !hasAltFace) {
    c.fail(
      'CONFIG_FACE_BAND_EXCEEDED',
      `${at}.tilt`,
      `rates pitch ±${maxPitch}° on a single face plate; the rated band for one face plate is yaw ±${FACE_RATED_YAW_BAND}° / pitch ±${FACE_RATED_PITCH_BAND}° — declare an alternate face set in config.assemble.alternates to go beyond ±${FACE_RATED_YAW_BAND}° / ±${FACE_RATED_PITCH_BAND}°`,
    );
  }
  const [earLo, earHi] = EAR_DEPTH_RANGE;
  for (const [animName, anim] of [
    ['tilt', animations.table.tilt],
    ['turn', animations.table.turn],
  ] as const) {
    if (!isPlainObject(anim) || !Array.isArray(anim.tracks)) continue;
    anim.tracks.forEach((tr, ti) => {
      if (!isPlainObject(tr) || !Array.isArray(tr.keys)) return;
      const isEarTrack = tr.group === 'ears' || tr.bone === 'ear_r' || tr.bone === 'ear_l';
      if (!isEarTrack) return;
      tr.keys.forEach((k, ki) => {
        if (!isPlainObject(k) || !isPlainObject(k.derive)) return;
        const d = k.derive.depth;
        if (typeof d === 'number' && Number.isFinite(d)) {
          if (d < earLo || d > earHi) {
            c.fail(
              'CONFIG_TURN_EAR_DEPTH_RANGE',
              `${at}.${animName}.tracks[${ti}].keys[${ki}].derive.depth`,
              `is ${d}; an ear depth in [${earLo}, ${earHi}] (at or behind the head pivot) is required`,
            );
          }
        } else if (isPlainObject(d)) {
          for (const [member, val] of Object.entries(d)) {
            if (typeof val === 'number' && Number.isFinite(val) && (val < earLo || val > earHi)) {
              c.fail(
                'CONFIG_TURN_EAR_DEPTH_RANGE',
                `${at}.${animName}.tracks[${ti}].keys[${ki}].derive.depth.${member}`,
                `is ${val}; an ear depth in [${earLo}, ${earHi}] (at or behind the head pivot) is required`,
              );
            }
          }
        }
      });
    });
  }
}

/**
 * Issue #473: an attachment track key in `motion.animations_from` may name an
 * alternate set (`{"t": …, "set": "<name>" | null}`) instead of spelling out the
 * `<set>_<slot>` attachment name. Refuses (`CONFIG_SET_COVERS_SLOT`) when `"set"`
 * appears on a non-attachment track, names an undeclared alternate set, or keys a
 * slot the set does not cover (`slots` or `hides`).
 */
export function checkAnimationSetKeys(
  c: Check,
  animations: AnimationsFrom,
  assemble: Json,
  allSlots: Set<string>,
): void {
  const at = `config.motion.animations_from (${animations.file}).animations`;
  const sets = new Map<string, { slots: Set<string>; hides: Set<string> }>();
  if (isPlainObject(assemble) && Array.isArray(assemble.alternates)) {
    for (const alt of assemble.alternates) {
      if (!isPlainObject(alt) || typeof alt.name !== 'string' || alt.name === '') continue;
      const hides = new Set<string>(
        Array.isArray(alt.hides) ? alt.hides.filter((h): h is string => typeof h === 'string') : [],
      );
      for (const sl of allSlots) {
        const m = /^(.+)__island[2-9]\d*$/.exec(sl);
        if (m !== null && hides.has(m[1])) hides.add(sl);
      }
      const altCuts = Array.isArray(alt.cuts)
        ? alt.cuts.filter(isPlainObject).map((cu) => cu.into).filter((s): s is string => typeof s === 'string')
        : [];
      const slots = Array.isArray(alt.parts)
        ? new Set<string>(alt.parts.filter((p): p is string => typeof p === 'string' && !hides.has(p)))
        : new Set<string>([...allSlots, ...altCuts].filter((p) => !hides.has(p)));
      sets.set(alt.name, { slots, hides });
    }
  }
  const declaredSets = sets.size === 0 ? 'none' : [...sets.keys()].map((n) => `"${n}"`).join(', ');
  for (const [animName, anim] of Object.entries(animations.table)) {
    if (!isPlainObject(anim) || !Array.isArray(anim.tracks)) continue;
    anim.tracks.forEach((tr, ti) => {
      if (!isPlainObject(tr) || !Array.isArray(tr.keys)) return;
      const slot = typeof tr.slot === 'string' && tr.slot !== '' ? tr.slot : null;
      const isAttachmentTrack = tr.property === 'attachment' && slot !== null;
      tr.keys.forEach((k, ki) => {
        if (!isPlainObject(k) || !('set' in k)) return;
        const keyAt = `${at}.${animName}.tracks[${ti}].keys[${ki}].set`;
        if (!isAttachmentTrack || slot === null) {
          c.fail(
            'CONFIG_SET_COVERS_SLOT',
            keyAt,
            `is ${show(k.set)} on a ${show(tr.property)} track${slot === null ? '' : ` for slot "${slot}"`}; a "set" key belongs on a slot attachment track ({"slot": "<part>", "property": "attachment", "keys": [{"t": …, "set": "<name>" | null}]})`,
          );
          return;
        }
        if ('v' in k) {
          c.fail(
            'CONFIG_FIELD_TYPE',
            keyAt,
            `is declared beside v (${show(k.v)}); state either "set": "<name>" | null or "v": "<attachment>" | null on an attachment key, not both`,
          );
          return;
        }
        const setVal = k.set;
        if (setVal === null) {
          if (!allSlots.has(slot)) {
            c.fail(
              'CONFIG_SET_COVERS_SLOT',
              keyAt,
              `restores the base attachment on slot "${slot}", which is not a declared slot of the rig (declared slots: ${[...allSlots].map((s) => `"${s}"`).join(', ')})`,
            );
          }
          return;
        }
        if (typeof setVal !== 'string' || setVal === '') {
          c.fail(
            'CONFIG_FIELD_TYPE',
            keyAt,
            `is ${show(setVal)}; a non-empty alternate set name or null (the base pose) is required`,
          );
          return;
        }
        const entry = sets.get(setVal);
        if (entry === undefined) {
          c.fail(
            'CONFIG_SET_COVERS_SLOT',
            keyAt,
            `names alternate set "${setVal}" for slot "${slot}", which config.assemble.alternates does not declare (declared sets: ${declaredSets})`,
          );
          return;
        }
        if (!entry.slots.has(slot) && !entry.hides.has(slot)) {
          const covered = [...entry.slots, ...entry.hides].map((s) => `"${s}"`).join(', ') || 'none';
          c.fail(
            'CONFIG_SET_COVERS_SLOT',
            keyAt,
            `names alternate set "${setVal}" on slot "${slot}", which set "${setVal}" does not cover (set "${setVal}" covers: ${covered}); add "${slot}" to that set's parts (or hides) in config.assemble.alternates, or key a slot the set covers`,
          );
        }
      });
    });
  }
}
