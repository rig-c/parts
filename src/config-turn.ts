import {
  BODYSHIFT_BONE,
  BODY_TURN_ROLES,
  BODY_REAR_SHIFT_BONE,
  BODY_YAW_DIAL_BONE,
  EAR_DEPTH_RANGE,
  FACESHIFT_BONE,
  FACE_DEFORM_FRACTIONS,
  FACE_DEFORM_RANGES,
  FACE_RATED_PITCH_BAND,
  FACE_RATED_YAW_BAND,
  type FaceDeformKey,
  PITCH_DIAL_BONE,
  REAR_SHIFT_BONE,
  TURN_BONE,
  TURN_ROLES,
  YAW_DIAL_BONE,
  turnNearest,
  turnSurfaceBone,
  turnUnitBone,
} from './turn.ts';
import { isRecordKey, DOORS, type Json, type Check, show, isPlainObject } from './config-check.ts';
import { DEFAULT_BUST_BONE_R, DEFAULT_BUST_BONE_L, type AnimationsFrom } from './config-model.ts';

/** The parts `meshes` and `regions` attach, read off whatever they hold; `turn.depths` may name only these. */
export function attachedParts(meshes: Json, regions: Json): Set<string> {
  const out = new Set<string>();
  for (const v of [meshes, regions]) if (isPlainObject(v)) for (const k of Object.keys(v)) out.add(k);
  return out;
}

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
        if (attached.has(reqPart) && !(reqPart in turn.depths)) {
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

type TurnObjectReader = (c: Check, path: string, value: Json) => Record<string, Json> | null;
export type TurnReaders = Record<'roles' | 'bodyOnly' | 'depths' | 'boundary' | 'body' | 'surface' | 'head' | 'band', TurnObjectReader>;

/**
 * `config.turn` (issue #251, `src/turn.ts`): `pivot`, the depth that stays put
 * when the control moves, and `depths`, each carried part's See-through
 * `depth_median` as `propose` read it. Neither has a default: a config without
 * `turn` gets no control, and one with it states both.
 *
 * - `CONFIG_FIELD_TYPE` / `CONFIG_FIELD_PRESENT` / `CONFIG_KEY_KNOWN`: not an
 *   object; `pivot` or `depths` absent; another key (records and annotations
 *   aside); a pivot or a depth that is not a finite number; `depths` not an
 *   object or empty.
 * - `CONFIG_NAME_RESOLVES`: a `depths` key that names no part `meshes` or
 *   `regions` attaches. Its keys are part names, so no annotation or record
 *   door is open there.
 * - `CONFIG_TURN_PIVOT_BEHIND_NEAREST`: a pivot at or in front of the nearest
 *   part's depth. The law divides by `pivot − nearest`, so at the nearest depth
 *   it has no value, and in front of it every part would travel against the
 *   dial — no part would be nearer than what stays put.
 * - `CONFIG_TURN_BONE_FREE`: `bones` declares a bone named {@link TURN_BONE},
 *   the control the rig stage adds.
 */

export function checkTurn(
  read: TurnReaders,
  c: Check,
  v: Json,
  attached: Set<string>,
  bones: Set<string>,
  hasAltFace: boolean,
  parts: readonly string[] = [],
  declaredSliders: ReadonlySet<string> = new Set(),
  meshParts: ReadonlySet<string> = new Set(),
  rawMeshes: Json = undefined,
  chains: ReadonlyMap<string, number> = new Map(),
  parents: ReadonlyMap<string, string> = new Map(),
): void {
  const at = 'config.turn';
  // The auto motion gate swaps in the unreduced source but retains the motion.
  // A depth surface's numeric deform belongs to the emitted topology and its
  // influence order; it cannot also describe that reference attachment.
  const checkSurfaceMeshMode = (part: string, roleAt: string, role: 'surface' | 'counter'): void => {
    if (isPlainObject(rawMeshes) && isPlainObject(rawMeshes[part]) && 'auto' in rawMeshes[part]) {
      c.fail(
        'CONFIG_TURN_SURFACE_AUTO',
        roleAt,
        `declares "${part}" as "${role}", but config.meshes.${part} uses auto; depth-turn deform keys target the emitted mesh, while auto's motion gate also builds its unreduced source with the same motion; use grid or contour for config.meshes.${part} to keep the depth turn`,
      );
    }
  };
  const meshBoundBones = (part: string): string[] => {
    if (!isPlainObject(rawMeshes) || !isPlainObject(rawMeshes[part])) return [];
    const m = rawMeshes[part] as Record<string, Json>;
    const out: string[] = [];
    const add = (rawBone: string): void => {
      const b = rawBone.endsWith('_d') && bones.has(rawBone.slice(0, -2)) ? rawBone.slice(0, -2) : rawBone;
      if (bones.has(b) && !out.includes(b)) out.push(b);
    };
    if (Array.isArray(m.segments)) {
      for (const s of m.segments) {
        if (typeof s === 'string') {
          const linkCount = chains.get(s);
          if (linkCount !== undefined) {
            for (let lk = 0; lk < linkCount; lk++) add(`${s}${lk}`);
          } else {
            add(s);
          }
        } else if (Array.isArray(s) && typeof s[0] === 'string') {
          add(s[0]);
        }
      }
    }
    if (isPlainObject(m.contour)) {
      if (Array.isArray(m.contour.regions)) {
        for (const rg of m.contour.regions) {
          if (isPlainObject(rg) && typeof rg.bone === 'string') add(rg.bone);
        }
      }
      if (isPlainObject(m.contour.bust)) {
        add(typeof m.contour.bust.bone_r === 'string' ? m.contour.bust.bone_r : DEFAULT_BUST_BONE_R);
        add(typeof m.contour.bust.bone_l === 'string' ? m.contour.bust.bone_l : DEFAULT_BUST_BONE_L);
      }
    }
    if (isPlainObject(m.auto) && Array.isArray(m.auto.regions)) {
      for (const rg of m.auto.regions) {
        if (isPlainObject(rg) && typeof rg.bone === 'string') add(rg.bone);
      }
    }
    if (isPlainObject(m.explicit)) {
      const addWeights = (ws: Json): void => {
        if (!Array.isArray(ws)) return;
        for (const row of ws) {
          if (!Array.isArray(row)) continue;
          for (const w of row) {
            if (isPlainObject(w) && typeof w.bone === 'string') add(w.bone);
          }
        }
      };
      addWeights(m.explicit.weights);
      if (Array.isArray(m.explicit.islands)) {
        for (const isl of m.explicit.islands) {
          if (isPlainObject(isl)) addWeights(isl.weights);
        }
      }
    }
    return out;
  };
  const headSubtreeRoot = (boneName: string): string | null => {
    if (boneName === 'head') return 'head';
    let cur: string | undefined = boneName;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const p = parents.get(cur);
      if (p === 'head') return cur;
      cur = p;
    }
    return null;
  };
  const canCarryHeadUnitBone = (boneName: string): boolean => headSubtreeRoot(boneName) !== null;
  const bodySubtreeRoot = (boneName: string, torsoRoots: ReadonlySet<string>, headExclusion: ReadonlySet<string>): string | null => {
    if (headExclusion.has(boneName)) return null;
    if (torsoRoots.has(boneName)) return boneName;
    let cur: string | undefined = boneName;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const p = parents.get(cur);
      if (p === undefined || headExclusion.has(p)) return null;
      if (torsoRoots.has(p)) return !torsoRoots.has(cur) && !headExclusion.has(cur) ? cur : null;
      cur = p;
    }
    return null;
  };
  const canCarryBodyUnitBone = (boneName: string, torsoRoots: ReadonlySet<string>, headExclusion: ReadonlySet<string>): boolean =>
    bodySubtreeRoot(boneName, torsoRoots, headExclusion) !== null;
  const hasRoles = isPlainObject(v) && 'roles' in v;
  const hasBody = isPlainObject(v) && 'body' in v;
  const hasDepths = isPlainObject(v) && 'depths' in v;
  const o = hasRoles
    ? read.roles(c, at, v)
    : hasBody && !hasDepths
      ? read.bodyOnly(c, at, v)
      : read.depths(c, at, v);
  if (o === null) return;
  const pivot = 'pivot' in o && c.number(`${at}.pivot`, o.pivot) ? (o.pivot as number) : null;
  const checkGridField = (gAt: string, gv: Json): void => {
    const checkGridPair = (pAt: string, pv: Json): void => {
      if (!Array.isArray(pv) || pv.length !== 2 || !pv.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 2)) {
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
  };
  const checkUnitDepthsField = (uAt: string, uv: Json): void => {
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
  };
  const checkBoundaryDepths = (bAt: string, value: Json, roles: Json | undefined): void => {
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
  };
  if ('boundaryDepths' in o) checkBoundaryDepths(`${at}.boundaryDepths`, o.boundaryDepths, o.roles);
  if ('counter' in o && c.number(`${at}.counter`, o.counter)) {
    const cnt = o.counter as number;
    if (cnt < 0 || cnt > 1) {
      c.fail('CONFIG_TURN_COUNTER_RANGE', `${at}.counter`, `is ${cnt}; a rear counter fraction in [0, 1] is required`);
    }
  }
  if ('grid' in o) checkGridField(`${at}.grid`, o.grid);
  if ('unitDepths' in o) checkUnitDepthsField(`${at}.unitDepths`, o.unitDepths);
  if ('roles' in o) {
    const r = o.roles;
    if (!isPlainObject(r) || Object.keys(r).length === 0) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.roles`, `is ${show(r)}; a non-empty object of part name -> ("surface" | "unit" | "rear" | "counter") is required`);
    } else {
      const surfaceParts: string[] = [];
      const unitMeshParts: string[] = [];
      const earParts: string[] = [];
      const headUnitRootOwner = new Map<string, { part: string; bone: string }>();
      for (const [part, role] of Object.entries(r)) {
        if (isRecordKey(part)) continue;
        if (!attached.has(part)) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required`);
        }
        if (typeof role !== 'string' || !(TURN_ROLES as readonly string[]).includes(role)) {
          c.fail('CONFIG_TURN_ROLE_UNKNOWN', `${at}.roles.${part}`, `is ${show(role)}; expected one of ${TURN_ROLES.map((x) => `"${x}"`).join(', ')}`);
        } else {
          if (role === 'surface') {
            surfaceParts.push(part);
            checkSurfaceMeshMode(part, `${at}.roles.${part}`, role);
          } else if (role === 'counter') {
            const roleAt = `${at}.roles.${part}`;
            if (!meshParts.has(part)) {
              c.fail('CONFIG_TURN_COUNTER_MESH', roleAt, `declares "${part}" as "counter"; a weighted mesh is required`);
            } else {
              checkSurfaceMeshMode(part, roleAt, role);
            }
          }
          if (role === 'unit') {
            if (part === 'ear_r' || part === 'ear_l') earParts.push(part);
            if (meshParts.has(part)) {
              unitMeshParts.push(part);
              if (bones.has('head')) {
                const bound = meshBoundBones(part);
                const uncarried = bound.filter((b) => !canCarryHeadUnitBone(b));
                if (bound.length > 0 && uncarried.length > 0) {
                  c.fail(
                    'CONFIG_TURN_UNIT_MESH_BONES',
                    `${at}.roles.${part}`,
                    `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "head" subtree, which cannot be carried by "${turnUnitBone(part)}" under "${FACESHIFT_BONE}"; bind a head "unit" mesh only to "head" or bones and chains under "head"`,
                  );
                }
                const reportedRoots = new Set<string>();
                for (const b of bound) {
                  if (b === 'head') continue;
                  const rootBone = headSubtreeRoot(b);
                  if (rootBone === null) continue;
                  const owner = headUnitRootOwner.get(rootBone);
                  if (owner !== undefined && owner.part !== part) {
                    if (!reportedRoots.has(rootBone)) {
                      reportedRoots.add(rootBone);
                      const sharedDetail =
                        owner.bone === b
                          ? `bone "${b}"${b === rootBone ? '' : ` (under "${rootBone}")`}`
                          : `chain root "${rootBone}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${b}")`;
                      c.fail(
                        'CONFIG_TURN_UNIT_MESH_BONES',
                        `${at}.roles.${part}`,
                        `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (${at}.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "head"`,
                      );
                    }
                  } else if (owner === undefined) {
                    headUnitRootOwner.set(rootBone, { part, bone: b });
                  }
                }
              }
            }
          }
        }
      }
      if (surfaceParts.length === 0 && !Object.values(r).includes('counter')) {
        c.fail('CONFIG_TURN_SURFACE_REQUIRED', `${at}.roles`, 'declares no part with role "surface" or "counter"; 2.5D head turn requires a surface part (such as "face") or a weighted counter mesh');
      }
      for (const ear of earParts) {
        const earIdx = parts.indexOf(ear);
        for (const surf of surfaceParts.filter((p) => p === 'face')) {
          const surfIdx = parts.indexOf(surf);
          if (earIdx !== -1 && surfIdx !== -1 && earIdx > surfIdx) {
            c.fail(
              'CONFIG_TURN_EAR_DRAW_ORDER',
              `${at}.roles.${ear}`,
              `draws "${ear}" (plan index ${earIdx}) after surface part "${surf}" (plan index ${surfIdx}); place "${ear}" before "${surf}" in config.assemble.plan so the ear is occluded behind the face`,
            );
          }
        }
      }
      if (!bones.has('head')) {
        c.fail('CONFIG_TURN_HEAD_BONE', `${at}.roles`, 'requires a declared "head" bone in config.bones to parent the 2.5D turn carriers');
      }
      for (const reserved of [FACESHIFT_BONE, REAR_SHIFT_BONE, ...surfaceParts.filter((p) => !meshParts.has(p)).map(turnSurfaceBone), ...unitMeshParts.map(turnUnitBone)]) {
        if (bones.has(reserved)) {
          c.fail('CONFIG_TURN_BONE_FREE', `bone "${reserved}"`, `is a carrier bone the rig stage adds under head for config.turn.roles, and config.bones already declares a bone of that name; rename it`);
        }
      }
    }
  }
  if ('body' in o) {
    const bAt = `${at}.body`;
    const bo = read.body(c, bAt, o.body);
    if (bo !== null && 'boundaryDepths' in bo) checkBoundaryDepths(`${bAt}.boundaryDepths`, bo.boundaryDepths, bo.roles);
    if (bo !== null) {
      if ('pivot' in bo) {
        c.number(`${bAt}.pivot`, bo.pivot);
      } else if (pivot === null) {
        c.fail('CONFIG_FIELD_PRESENT', `${bAt}.pivot`, 'is absent and required when config.turn.pivot is not declared');
      }
      if ('counter' in bo && c.number(`${bAt}.counter`, bo.counter)) {
        const cnt = bo.counter as number;
        if (cnt < 0 || cnt > 1) {
          c.fail('CONFIG_TURN_COUNTER_RANGE', `${bAt}.counter`, `is ${cnt}; a rear counter fraction in [0, 1] is required`);
        }
      }
      if ('grid' in bo) checkGridField(`${bAt}.grid`, bo.grid);
      if ('unitDepths' in bo) checkUnitDepthsField(`${bAt}.unitDepths`, bo.unitDepths);
      if ('bone' in bo) {
        if (c.string(`${bAt}.bone`, bo.bone) && !bones.has(bo.bone as string)) {
          c.fail('CONFIG_NAME_RESOLVES', `${bAt}.bone`, `names "${bo.bone}", which config.bones does not declare`);
        }
      } else if (!bones.has('chest') && !bones.has('hip')) {
        c.fail('CONFIG_TURN_HEAD_BONE', `${bAt}.roles`, 'requires a declared "chest" or "hip" bone (or config.turn.body.bone) in config.bones to parent the 2.5D body turn carriers');
      }
      let sliderName = BODY_YAW_DIAL_BONE;
      if ('slider' in bo) {
        if (c.string(`${bAt}.slider`, bo.slider)) sliderName = bo.slider as string;
      }
      const headSliders = new Set(['yaw', 'pitch', YAW_DIAL_BONE, PITCH_DIAL_BONE]);
      if (declaredSliders.has(sliderName) || headSliders.has(sliderName)) {
        c.fail(
          'CONFIG_TURN_SLIDER_NAME_FREE',
          `${bAt}.slider`,
          `is "${sliderName}", which collides with an existing slider constraint "${sliderName}"; choose a distinct slider name`,
        );
      }
      if (bones.has(sliderName)) {
        c.fail(
          'CONFIG_TURN_BONE_FREE',
          `bone "${sliderName}"`,
          `is the dial bone the rig stage adds under root for config.turn.body, and config.bones already declares a bone of that name; rename it`,
        );
      }
      const br = bo.roles;
      if (!isPlainObject(br) || Object.keys(br).length === 0) {
        c.fail('CONFIG_FIELD_TYPE', `${bAt}.roles`, `is ${show(br)}; a non-empty object of part name -> ("surface" | "unit" | "rear") is required`);
      } else {
        const bodySurfaceParts: string[] = [];
        const bodyUnitMeshParts: string[] = [];
        const bodyRoot = typeof bo.bone === 'string' && bones.has(bo.bone) ? bo.bone : bones.has('chest') ? 'chest' : 'hip';
        const torsoRoots = new Set<string>([bodyRoot, 'chest', 'hip']);
        const headExclusion = new Set<string>(['head', 'neck']);
        const bodyUnitRootOwner = new Map<string, { part: string; bone: string }>();
        for (const [part, role] of Object.entries(br)) {
          if (isRecordKey(part)) continue;
          if (!attached.has(part)) {
            c.fail('CONFIG_NAME_RESOLVES', `${bAt}.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required`);
          }
          if (typeof role !== 'string' || !(BODY_TURN_ROLES as readonly string[]).includes(role)) {
            c.fail('CONFIG_TURN_ROLE_UNKNOWN', `${bAt}.roles.${part}`, `is ${show(role)}; expected one of ${BODY_TURN_ROLES.map((x) => `"${x}"`).join(', ')}`);
          } else if (role === 'surface') {
            bodySurfaceParts.push(part);
            checkSurfaceMeshMode(part, `${bAt}.roles.${part}`, role);
          } else if (role === 'unit' && meshParts.has(part)) {
            bodyUnitMeshParts.push(part);
            if (bones.has(bodyRoot)) {
              const bound = meshBoundBones(part);
              const uncarried = bound.filter((b) => !canCarryBodyUnitBone(b, torsoRoots, headExclusion));
              if (bound.length > 0 && uncarried.length > 0) {
                c.fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `${bAt}.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "${bodyRoot}" torso subtree, which cannot be carried by "${turnUnitBone(part)}" under "${BODYSHIFT_BONE}"; bind a body "unit" mesh only to the torso root or bones and chains under it`,
                );
              }
              const reportedRoots = new Set<string>();
              for (const b of bound) {
                if (torsoRoots.has(b)) continue;
                const rootBone = bodySubtreeRoot(b, torsoRoots, headExclusion);
                if (rootBone === null) continue;
                const owner = bodyUnitRootOwner.get(rootBone);
                if (owner !== undefined && owner.part !== part) {
                  if (!reportedRoots.has(rootBone)) {
                    reportedRoots.add(rootBone);
                    const sharedDetail =
                      owner.bone === b
                        ? `bone "${b}"${b === rootBone ? '' : ` (under "${rootBone}")`}`
                        : `chain root "${rootBone}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${b}")`;
                    c.fail(
                      'CONFIG_TURN_UNIT_MESH_BONES',
                      `${bAt}.roles.${part}`,
                      `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (${bAt}.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "${bodyRoot}"`,
                    );
                  }
                } else if (owner === undefined) {
                  bodyUnitRootOwner.set(rootBone, { part, bone: b });
                }
              }
            }
          }
        }
        if (bodySurfaceParts.length === 0) {
          c.fail('CONFIG_TURN_SURFACE_REQUIRED', `${bAt}.roles`, 'declares no part with role "surface"; at least one surface part is required for 2.5D body turn');
        }
        for (const reserved of [BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE, ...bodySurfaceParts.filter((p) => !meshParts.has(p)).map(turnSurfaceBone), ...bodyUnitMeshParts.map(turnUnitBone)]) {
          if (bones.has(reserved)) {
            c.fail('CONFIG_TURN_BONE_FREE', `bone "${reserved}"`, `is a carrier bone the rig stage adds for config.turn.body.roles, and config.bones already declares a bone of that name; rename it`);
          }
        }
      }
    }
  }
  if ('radius' in o) c.number(`${at}.radius`, o.radius, 'positive');
  if ('surface' in o) {
    const so = read.surface(c, `${at}.surface`, o.surface);
    if (so !== null && 'radius' in so) c.number(`${at}.surface.radius`, so.radius, 'positive');
  }
  let headPivot: number | null = null;
  if ('head' in o) {
    const ho = read.head(c, `${at}.head`, o.head);
    if (ho !== null) {
      if ('pivot' in ho && c.number(`${at}.head.pivot`, ho.pivot)) {
        headPivot = ho.pivot as number;
      }
      if ('radius' in ho) c.number(`${at}.head.radius`, ho.radius, 'positive');
    }
  }
  const depths: Record<string, number> = {};
  let depthsOk = false;
  if ('depths' in o) {
    const d = o.depths;
    if (!isPlainObject(d) || Object.keys(d).length === 0) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.depths`, `is ${show(d)}; a non-empty object of part name -> See-through depth_median is required`);
    } else {
      depthsOk = true;
      for (const [part, depth] of Object.entries(d)) {
        if (!attached.has(part)) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.depths.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required — a depth for a part nobody draws carries nothing`);
          depthsOk = false;
        }
        if (c.number(`${at}.depths.${part}`, depth)) depths[part] = depth;
        else depthsOk = false;
      }
    }
  }
  if ('band' in o) {
    const b = o.band;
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
  if ('deform' in o) {
    const df = o.deform;
    if (!isPlainObject(df)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.deform`, `is ${show(df)}; an object of face deform key -> per-degree fraction is required`);
    } else {
      const known = Object.keys(FACE_DEFORM_FRACTIONS);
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
  if (!hasRoles && pivot !== null && depthsOk) {
    const nearest = turnNearest(depths);
    if (nearest !== null && !(pivot > nearest.depth)) {
      c.fail(
        'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
        `${at}.pivot`,
        `is ${pivot}; the nearest part, "${nearest.part}", lies at depth ${nearest.depth}, and a pivot above that (further back) is required — each part travels (pivot − depth) / (pivot − ${nearest.depth}) of the control's offset, which has no value at the nearest depth and turns every part against the dial in front of it`,
      );
    }
  }
  if (!hasRoles && headPivot !== null && depthsOk) {
    const nearest = turnNearest(depths);
    if (nearest !== null && !(headPivot > nearest.depth)) {
      c.fail(
        'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
        `${at}.head.pivot`,
        `is ${headPivot}; the nearest part, "${nearest.part}", lies at depth ${nearest.depth}, and a head pivot above that (further back) is required`,
      );
    }
  }
  if (!hasRoles && (!hasBody || hasDepths) && bones.has(TURN_BONE)) {
    c.fail('CONFIG_TURN_BONE_FREE', `bone "${TURN_BONE}"`, `is the control the rig stage adds under root for config.turn, and config.bones already declares a bone of that name; rename it`);
  }
}

/**
 * Issue #1548: `meshes.<part>.contour.regions[i].cover` names the `"surface"` part in the
 * other 2.5D turn group whose extended depth sheet supplies the region's other-group depth.
 * Refuses (`CONFIG_TURN_BAND_COVER`) when `part` is not a 2.5D turn surface, when the region's
 * bone is not in the other turn group (where `cover` would read nothing), when `cover` is not
 * an attached part, when `cover` lacks role `"surface"` in that other group, or when two regions
 * on one mesh share a bone with disagreeing `cover` declarations.
 */
export function checkContourBandCovers(
  c: Check,
  rawMeshes: Json,
  rawTurn: Json,
  attached: ReadonlySet<string>,
  bones: ReadonlySet<string>,
  chains: ReadonlyMap<string, number>,
  parents: ReadonlyMap<string, string>,
): void {
  if (!isPlainObject(rawMeshes)) return;
  const turnObj = isPlainObject(rawTurn) ? rawTurn : null;
  const headRoles = turnObj !== null && isPlainObject(turnObj.roles) ? turnObj.roles : null;
  const bodyObj = turnObj !== null && isPlainObject(turnObj.body) ? turnObj.body : null;
  const bodyRoles = bodyObj !== null && isPlainObject(bodyObj.roles) ? bodyObj.roles : null;
  const bodyRoot =
    bodyObj !== null && typeof bodyObj.bone === 'string' && bones.has(bodyObj.bone)
      ? bodyObj.bone
      : bones.has('chest')
        ? 'chest'
        : 'hip';
  const descends = (bone: string, root: string): boolean => {
    if (!bones.has(bone) || !bones.has(root)) return false;
    const seen = new Set<string>();
    for (let cur: string | undefined = bone; cur !== undefined && !seen.has(cur); cur = parents.get(cur)) {
      if (cur === root) return true;
      seen.add(cur);
    }
    return false;
  };
  const groupOf = (bone: string): 'head' | 'body' | null =>
    descends(bone, 'head') ? 'head' : !descends(bodyRoot, 'head') && descends(bone, bodyRoot) ? 'body' : null;

  for (const [part, spec] of Object.entries(rawMeshes)) {
    if (isRecordKey(part) || !isPlainObject(spec) || !isPlainObject(spec.contour) || !Array.isArray(spec.contour.regions)) continue;
    const headSurface = headRoles?.[part] === 'surface';
    const bodySurface = bodyRoles?.[part] === 'surface';
    const segGroups = new Set<'head' | 'body'>();
    if (Array.isArray(spec.segments)) {
      for (const s of spec.segments) {
        if (typeof s === 'string') {
          const count = chains.get(s);
          const list = count !== undefined ? Array.from({ length: count }, (_, k) => `${s}${k}`) : [s];
          for (const b of list) {
            const g = groupOf(b);
            if (g !== null) segGroups.add(g);
          }
        } else if (Array.isArray(s) && typeof s[0] === 'string') {
          const g = groupOf(s[0]);
          if (g !== null) segGroups.add(g);
        }
      }
    }
    const coverByBone = new Map<string, string | null>();
    spec.contour.regions.forEach((rv, i) => {
      if (!isPlainObject(rv)) return;
      const bone = typeof rv.bone === 'string' ? rv.bone : null;
      const hasCover = 'cover' in rv;
      if (bone !== null && bones.has(bone)) {
        const curCover = hasCover && typeof rv.cover === 'string' && rv.cover.length > 0 ? rv.cover : null;
        const prev = coverByBone.get(bone);
        if (prev !== undefined && prev !== curCover) {
          c.fail(
            'CONFIG_TURN_BAND_COVER',
            `config.meshes.${part}.contour.regions[${i}].cover`,
            `disagrees with an earlier contour region on bone "${bone}" (${prev === null ? 'absent' : `"${prev}"`} vs ${curCover === null ? 'absent' : `"${curCover}"`}); regions sharing a control bone on one mesh must agree on cover`,
          );
        } else if (prev === undefined) {
          coverByBone.set(bone, curCover);
        }
      }
      if (!hasCover || typeof rv.cover !== 'string' || rv.cover.length === 0) return;
      const cover = rv.cover;
      const at = `config.meshes.${part}.contour.regions[${i}].cover`;
      const regName = typeof rv.name === 'string' ? rv.name : String(i);
      if (!headSurface && !bodySurface) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `is "${cover}" on region "${regName}" of "${part}", which has no 2.5D turn "surface" role; cover reads a depth sheet only on a turn "surface" part`,
        );
        return;
      }
      if (bone === null || !bones.has(bone)) return;
      const regGroup = groupOf(bone);
      const inOtherGroup =
        headSurface && !bodySurface
          ? regGroup === 'body'
          : bodySurface && !headSurface
            ? regGroup === 'head'
            : regGroup !== null && segGroups.size === 1 && !segGroups.has(regGroup);
      if (!inOtherGroup || regGroup === null) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `is "${cover}" on region "${regName}" (bone "${bone}"), which is ${regGroup === null ? 'outside both 2.5D turn subtrees' : `in "${part}"'s own ${regGroup} turn group`}, so cover would read nothing; bind the region to a bone in the other turn group or remove cover`,
        );
        return;
      }
      const otherRoles = regGroup === 'head' ? headRoles : bodyRoles;
      const otherPath = regGroup === 'head' ? 'config.turn.roles' : 'config.turn.body.roles';
      if (!attached.has(cover)) {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `names "${cover}", which config.meshes and config.regions do not attach; a declared part with role "surface" in ${otherPath} is required`,
        );
        return;
      }
      if (otherRoles?.[cover] !== 'surface') {
        c.fail(
          'CONFIG_TURN_BAND_COVER',
          at,
          `names "${cover}", which has role ${otherRoles === null || !(cover in otherRoles) ? 'none' : show(otherRoles[cover])} in ${otherPath}; role "surface" in the ${regGroup} turn group is required`,
        );
      }
    });
  }
}
