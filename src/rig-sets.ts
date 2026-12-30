import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { skeletonLimbJoints } from './limbs.ts';
import { blinkHoldMisses, type MotionSpec } from './motion.ts';
import { pyRound } from './round.ts';
import { type PosePoints } from './skeleton.ts';
import { type RigBone, type RigSpec, type AttachmentSetsFile } from './rig-model.ts';
import { places } from './rig-frames.ts';

/**
 * Issue #465: pose a rig's bones so each bone named in `drawn` reaches that
 * world rotation (in Spine degrees, CCW, y up), adjusting its local `rotation`
 * from its parent's posed transform. Bones are walked in parent-first order.
 */
export function poseRigBonesForDrawn(
  bones: readonly RigBone[],
  drawn: Readonly<Record<string, number>>,
  stops?: ReadonlyArray<{ links: readonly string[] }>,
): RigBone[] {
  const undrawn = new Map<string, string>();
  for (const s of stops ?? []) for (const l of s.links) undrawn.set(`${l}_d`, l);
  const realBone = (n: string): string => undrawn.get(n) ?? n;
  const posed: RigBone[] = [];
  const posedRead: RigBone[] = [];
  for (const b of bones) {
    const readB: RigBone = { ...b, ...(b.parent === undefined ? {} : { parent: realBone(b.parent) }) };
    const target = drawn[b.name];
    if (target === undefined) {
      posed.push({ ...b });
      posedRead.push(readB);
      continue;
    }
    const m0 = computeExactFrameTransforms([...posedRead, { ...readB, rotation: 0 }]).get(b.name) as BoneTransform;
    const rotation = places(normaliseDegrees(target - normaliseDegrees(m0.worldRotation)));
    posed.push({ ...b, rotation });
    posedRead.push({ ...readB, rotation });
  }
  return posed;
}

/**
 * Issue #465: derive the alternate's `drawn` bone world rotations (in Spine
 * degrees, CCW, y up) from its body-18 skeleton read (`pts`, in rig pixels, y
 * down) against the base rig's setup bone origins (`B`) and setup world turns
 * (`turn`).
 */
export function deriveAlternateDrawn(
  pts: PosePoints,
  B: ReadonlyMap<string, { x: number; y: number }>,
  turn: ReadonlyMap<string, number>,
  CX: number,
  H: number,
): Record<string, number> {
  const sx = (x: number): number => x - CX;
  const sy = (y: number): number => cropToSpineY(y, H);
  const deg = (a: readonly [number, number], b: readonly [number, number]): number =>
    (Math.atan2(sy(b[1]) - sy(a[1]), sx(b[0]) - sx(a[0])) * 180) / Math.PI;
  const mid = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const out: Record<string, number> = {};
  if (B.has('chest') && B.has('hip') && B.has('sleeve_r0') && B.has('sleeve_l0')) {
    const hip = B.get('hip') as { x: number; y: number };
    const sr0 = B.get('sleeve_r0') as { x: number; y: number };
    const sl0 = B.get('sleeve_l0') as { x: number; y: number };
    const setupTrunkAim = deg([hip.x, hip.y], mid([sr0.x, sr0.y], [sl0.x, sl0.y]));
    const altTrunkAim = deg(mid(pts.r_hip, pts.l_hip), mid(pts.r_shoulder, pts.l_shoulder));
    out.chest = places(normaliseDegrees((turn.get('chest') ?? 0) + (altTrunkAim - setupTrunkAim)));
  }
  if (B.has('head') && B.has('eye_r') && B.has('eye_l')) {
    const er = B.get('eye_r') as { x: number; y: number };
    const el = B.get('eye_l') as { x: number; y: number };
    const setupEyeAim = deg([er.x, er.y], [el.x, el.y]);
    const altEyeAim = deg(pts.r_eye, pts.l_eye);
    out.head = places(normaliseDegrees((turn.get('head') ?? 0) + (altEyeAim - setupEyeAim)));
  }
  const limbPairs = skeletonLimbJoints(pts);
  for (const [bone, a, b] of limbPairs) {
    if (B.has(bone)) out[bone] = places(normaliseDegrees(deg(a, b)));
  }
  for (const foot of ['foot_r', 'foot_l'] as const) {
    if (B.has(foot)) out[foot] = places(normaliseDegrees(turn.get(foot) ?? 0));
  }
  return out;
}

/**
 * `RIG_BLINK_HOLD_SPANS_A_FRAME` (issue #32): the eyes' hold must put an
 * idle frame inside the closed window for every `blink.t`, or the idle
 * frames, the contact sheet and the loop show a blink that never closes. The
 * three numbers are the tree's own constants (`BLINK.shut`, `BLINK.hold`,
 * `IDLE_FPS`), which the rig stage passes on every build that has a blink;
 * they are parameters so the refusal can be planted without editing them.
 */
export function blinkHoldProblems(shut: number, hold: number, fps: number): Problem[] {
  const m = blinkHoldMisses(shut, hold, fps);
  if (m.misses === 0) return [];
  return [
    {
      code: 'RIG_BLINK_HOLD_SPANS_A_FRAME',
      object: 'BLINK.hold (src/motion.ts)',
      detail:
        `is ${hold} s; the idle is rendered at IDLE_FPS = ${fps}, a frame every ${pyRound(1 / fps, 6)} s, so the closed window [t + ${shut}, t + ${pyRound(shut + hold, 6)}] s holds no frame ` +
        `for ${m.misses} of the ${m.phases} phases a 6-decimal blink.t takes against the frame grid (the first at t = ${m.first} s), and the idle frames and the loop show no closed eye there; ` +
        `a hold of at least one frame, 1/${fps} s, is required`,
    },
  ];
}
/**
 * Issue #664: the final setup slot order with each front slot placed
 * immediately after its target part's whole slot family (the part's slot and
 * its `<part>_still`), wherever the closure (#646) left that family's last
 * member; several front slots after one family keep the order the config
 * declares them in. A target with no slot in the order is refused by name.
 */
export function spliceFrontSlots(order: RigSpec['slots'], fronts: RigSpec['slots'], targets: ReadonlyArray<{ slot: string; after: string; at: string }>, families: ReadonlyMap<string, readonly string[]>): RigSpec['slots'] {
  const problems: Problem[] = [];
  const out = [...order];
  for (const [i, f] of fronts.entries()) {
    const t = targets[i];
    const family = families.get(t.after) ?? [];
    const last = Math.max(-1, ...family.map((n) => out.findIndex((s) => s.name === n)));
    if (last < 0) {
      problems.push({ code: 'RIG_NAME_RESOLVES', object: `${t.at}.after`, detail: `names "${t.after}", which has no slot in the rig's setup order; a front slot is placed after a part's slot family` });
      continue;
    }
    let at = last + 1;
    while (at < out.length && fronts.slice(0, i).includes(out[at])) at++;
    out.splice(at, 0, f);
  }
  refuseIfAny(problems);
  return out;
}

export function expandAttachmentTracks(FRONT_SUFFIX: string, rig: RigSpec, sets: AttachmentSetsFile | undefined, merged: MotionSpec): void {
  let hasAnySetKey = false;
  for (const [animName, anim] of Object.entries(merged.animations)) {
    if (animName === 'idle' || typeof anim !== 'object' || anim === null || Array.isArray(anim)) continue;
    const tracks = (anim as Record<string, unknown>).tracks;
    if (!Array.isArray(tracks)) continue;
    for (const tr of tracks) {
      if (typeof tr !== 'object' || tr === null || Array.isArray(tr)) continue;
      const keys = (tr as Record<string, unknown>).keys;
      if (!Array.isArray(keys)) continue;
      for (const k of keys) {
        if (typeof k === 'object' && k !== null && !Array.isArray(k) && 'set' in k) {
          hasAnySetKey = true;
          break;
        }
      }
      if (hasAnySetKey) break;
    }
    if (hasAnySetKey) break;
  }
  if (!hasAnySetKey) return;

  const baseSlots = new Map<string, string | null>();
  const slotBoneMap = new Map<string, string>();
  for (const sl of rig.slots) {
    baseSlots.set(sl.name, sl.attachment ?? null);
    const rawBone = sl.bone.startsWith(`${sl.name}__`) ? sl.bone.slice(`${sl.name}__`.length) : sl.bone;
    slotBoneMap.set(sl.name, rawBone);
  }
  const setupRotByBone = new Map<string, number>();
  for (const b of rig.bones) setupRotByBone.set(b.name, b.rotation ?? 0);
  const setBoneDeltas = new Map<string, Map<string, number>>();
  if (sets !== undefined) {
    for (const [setName, entry] of Object.entries(sets.sets)) {
      if (entry.drawn === undefined || Object.keys(entry.drawn).length === 0) continue;
      const posed = poseRigBonesForDrawn(rig.bones, entry.drawn, rig.stops);
      const deltas = new Map<string, number>();
      for (const b of posed) {
        if (Object.hasOwn(entry.drawn, b.name)) {
          const d = places(normaliseDegrees((b.rotation ?? 0) - (setupRotByBone.get(b.name) ?? 0)));
          deltas.set(b.name, d);
        }
      }
      setBoneDeltas.set(setName, deltas);
    }
  }
  const declaredSets =
    sets === undefined || Object.keys(sets.sets).length === 0
      ? 'none'
      : Object.keys(sets.sets)
          .map((n) => `"${n}"`)
          .join(', ');
  const problems: Problem[] = [];

  for (const [animName, anim] of Object.entries(merged.animations)) {
    if (animName === 'idle' || typeof anim !== 'object' || anim === null || Array.isArray(anim)) continue;
    const tracks = (anim as Record<string, unknown>).tracks;
    if (!Array.isArray(tracks)) continue;
    const existingRotateBones = new Set<string>();
    for (const tr of tracks) {
      if (typeof tr === 'object' && tr !== null && !Array.isArray(tr)) {
        const r = tr as Record<string, unknown>;
        if (r.property === 'rotate' && typeof r.bone === 'string') existingRotateBones.add(r.bone);
      }
    }
    const synthesizedRotate = new Map<string, Array<Record<string, unknown>>>();
    tracks.forEach((tr, ti) => {
      if (typeof tr !== 'object' || tr === null || Array.isArray(tr)) return;
      const trRec = tr as Record<string, unknown>;
      const keys = trRec.keys;
      if (!Array.isArray(keys)) return;
      const slot = typeof trRec.slot === 'string' && trRec.slot !== '' ? trRec.slot : null;
      const isAttachmentTrack = trRec.property === 'attachment' && slot !== null;
      const slotBone = slot === null ? undefined : slotBoneMap.get(slot);
      let trackTouchesDrawnBone = false;
      const rawSetKeysForBone: Array<{ t: unknown; setVal: string | null }> = [];
      keys.forEach((k, ki) => {
        if (typeof k !== 'object' || k === null || Array.isArray(k) || !('set' in k)) return;
        const kRec = k as Record<string, unknown>;
        const keyAt = `animations.${animName}.tracks[${ti}].keys[${ki}].set`;
        if (!isAttachmentTrack || slot === null) {
          problems.push({
            code: 'CONFIG_SET_COVERS_SLOT',
            object: keyAt,
            detail: `is ${JSON.stringify(kRec.set)} on a ${JSON.stringify(trRec.property)} track${slot === null ? '' : ` for slot "${slot}"`}; a "set" key belongs on a slot attachment track ({"slot": "<part>", "property": "attachment", "keys": [{"t": …, "set": "<name>" | null}]})`,
          });
          return;
        }
        if ('v' in kRec) {
          problems.push({
            code: 'CONFIG_FIELD_TYPE',
            object: keyAt,
            detail: `is declared beside v (${JSON.stringify(kRec.v)}); state either "set": "<name>" | null or "v": "<attachment>" | null on an attachment key, not both`,
          });
          return;
        }
        const setVal = kRec.set;
        let resolvedV: string | null = null;
        if (setVal === null) {
          if (!baseSlots.has(slot)) {
            problems.push({
              code: 'CONFIG_SET_COVERS_SLOT',
              object: keyAt,
              detail: `restores the base attachment on slot "${slot}", which is not a declared slot of the rig (declared slots: ${[...baseSlots.keys()].map((s) => `"${s}"`).join(', ')})`,
            });
            return;
          }
          resolvedV = baseSlots.get(slot) ?? null;
          rawSetKeysForBone.push({ t: kRec.t, setVal: null });
        } else if (typeof setVal !== 'string' || setVal === '') {
          problems.push({
            code: 'CONFIG_FIELD_TYPE',
            object: keyAt,
            detail: `is ${JSON.stringify(setVal)}; a non-empty alternate set name or null (the base pose) is required`,
          });
          return;
        } else {
          const entry = sets?.sets[setVal];
          if (entry === undefined) {
            problems.push({
              code: 'CONFIG_SET_COVERS_SLOT',
              object: keyAt,
              detail: `names alternate set "${setVal}" for slot "${slot}", which config.assemble.alternates does not declare (declared sets: ${declaredSets})`,
            });
            return;
          }
          // Issue #664: a set that draws this track's part on its front slot moves the part in the draw order, which a
          // keyed attachment swap cannot do; keyed draw-order changes are out of scope.
          // A declared front slot is the one slot the rig writes with no setup attachment.
          const isFront = (name: string): boolean => rig.slots.some((sl) => sl.name === name && sl.attachment === null);
          const frontBase = slot.endsWith(FRONT_SUFFIX) && isFront(slot) ? slot.slice(0, -FRONT_SUFFIX.length) : null;
          const drawsFront =
            (isFront(`${slot}${FRONT_SUFFIX}`) && Object.hasOwn(entry.slots, `${slot}${FRONT_SUFFIX}`) && entry.hides?.includes(slot) === true) ||
            (frontBase !== null && Object.hasOwn(entry.slots, slot) && entry.hides?.includes(frontBase) === true);
          if (drawsFront) {
            const part = frontBase ?? slot;
            problems.push({
              code: 'CONFIG_SET_FRONT_KEYED',
              object: keyAt,
              detail: `names alternate set "${setVal}" on slot "${slot}", and set "${setVal}" draws "${part}" on its front slot "${part}${FRONT_SUFFIX}" (hiding "${part}"); a keyed set switch on a front part would change the draw order mid-clip, which is out of scope — show the set with setSet, or key a part the set draws on its base slot`,
            });
            return;
          }
          if (Object.hasOwn(entry.slots, slot)) {
            resolvedV = entry.slots[slot];
          } else if (entry.hides?.includes(slot) === true) {
            resolvedV = null;
          } else {
            const covered = [...Object.keys(entry.slots), ...(entry.hides ?? [])].map((s) => `"${s}"`).join(', ') || 'none';
            problems.push({
              code: 'CONFIG_SET_COVERS_SLOT',
              object: keyAt,
              detail: `names alternate set "${setVal}" on slot "${slot}", which set "${setVal}" does not cover (set "${setVal}" covers: ${covered}); add "${slot}" to that set's parts (or hides) in config.assemble.alternates, or key a slot the set covers`,
            });
            return;
          }
          if (slotBone !== undefined && setBoneDeltas.get(setVal)?.has(slotBone) === true) {
            trackTouchesDrawnBone = true;
          }
          rawSetKeysForBone.push({ t: kRec.t, setVal });
        }
        const expanded: Record<string, unknown> = {};
        for (const [prop, val] of Object.entries(kRec)) {
          if (prop === 'set') expanded.v = resolvedV;
          else expanded[prop] = val;
        }
        keys[ki] = expanded;
      });
      if (
        problems.length === 0 &&
        trackTouchesDrawnBone &&
        slotBone !== undefined &&
        !existingRotateBones.has(slotBone) &&
        !synthesizedRotate.has(slotBone)
      ) {
        const rotKeys = rawSetKeysForBone.map((rk, idx) => {
          const d = rk.setVal === null ? 0 : (setBoneDeltas.get(rk.setVal)?.get(slotBone) ?? 0);
          return idx + 1 < rawSetKeysForBone.length ? { t: rk.t, v: [d], curve: 'stepped' } : { t: rk.t, v: [d] };
        });
        synthesizedRotate.set(slotBone, rotKeys);
      }
    });
    if (problems.length === 0) {
      for (const [boneName, rotKeys] of synthesizedRotate) {
        tracks.push({ bone: boneName, property: 'rotate', keys: rotKeys });
      }
    }
  }
  refuseIfAny(problems);
}
