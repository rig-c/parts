import { type Check, type Json, show } from './config-check.ts';

/** Array.forEach skips holes and can read inherited entries. Neither is a declared track or stop. */
export function eachMotionEntry(c: Check, path: string, list: Json[], visit: (entry: Json, index: number) => void): void {
  for (let i = 0; i < list.length; i++) {
    if (!Object.hasOwn(list, i)) {
      c.fail('CONFIG_FIELD_PRESENT', `${path}[${i}]`, 'is absent and required');
      continue;
    }
    visit(list[i], i);
  }
}

/** What an empty blink group is told: the tags whose parts make its bones, and what to write instead. */
const BLINK_GROUP_EMPTY: Readonly<Record<'eyes' | 'brows', string>> = {
  eyes: 'is []; the eyes group must name at least one bone (rigc refuses a group with no members). The eye bones come from eyewhite-r / eyewhite-l parts; a figure with none has nothing to blink, so leave config.motion.blink out',
  brows: 'is []; the brows group must name at least one bone (rigc refuses a group with no members). The brow bones come from eyebrow-r / eyebrow-l parts; a figure with none has nothing to drop, so leave brows and brow_drop out',
};

export function checkBlinkGroups(
  c: Check, p: string, b: Record<string, Json>, bones: Set<string>, claim: (target: string, by: string) => void,
): void {
  if ('t' in b) c.number(`${p}.blink.t`, b.t, 'non-negative');
  if ('more' in b) {
    if (!Array.isArray(b.more) || b.more.length === 0) {
      c.fail('CONFIG_BLINK_MORE_TIMES', `${p}.blink.more`, `is ${show(b.more)}; a non-empty list of finite times strictly increasing after t is required`);
    } else {
      Array.from(b.more).forEach((time, i) => {
        const previous = i === 0 ? b.t : (b.more as Json[])[i - 1];
        if (typeof time !== 'number' || !Number.isFinite(time) || typeof b.t !== 'number' || !(time > b.t) || typeof previous !== 'number' || !(time > previous)) {
          c.fail('CONFIG_BLINK_MORE_TIMES', `${p}.blink.more[${i}]`, `is ${show(time)}; a finite time greater than t (${show(b.t)}) and the preceding time (${show(previous)}) is required`);
        }
      });
    }
  }
  if ('squash' in b) c.number(`${p}.blink.squash`, b.squash, 'positive');
  if ('brow_drop' in b) c.number(`${p}.blink.brow_drop`, b.brow_drop);
  if ('brows' in b && !('brow_drop' in b)) {
    c.fail('CONFIG_BLINK_BROWS_PAIRED', `${p}.blink.brow_drop`, 'is absent while config.motion.blink.brows is stated; the brows group drops by brow_drop, so state both or neither');
  }
  if ('brow_drop' in b && !('brows' in b)) {
    c.fail('CONFIG_BLINK_BROWS_PAIRED', `${p}.blink.brows`, `is absent while config.motion.blink.brow_drop is ${show(b.brow_drop)}; nothing would drop, so state both or neither`);
  }
  for (const key of ['eyes', 'brows'] as const) {
    if (key in b && c.array(`${p}.blink.${key}`, b[key], false)) {
      const list = b[key] as Json[];
      // rigc refuses a group with no members (`group "eyes" declares no
      // members`) one stage later, at the gate; the stage whose input is
      // wrong is this one.
      if (list.length === 0) c.fail('CONFIG_BLINK_GROUP_MEMBERS', `${p}.blink.${key}`, BLINK_GROUP_EMPTY[key]);
      const at = new Map<string, number[]>();
      eachMotionEntry(c, `${p}.blink.${key}`, list, (name, k) => {
        if (typeof name !== 'string' || !bones.has(name)) c.fail('CONFIG_NAME_RESOLVES', `${p}.blink.${key}[${k}]`, `is ${show(name)}; a declared bone is required`);
        if (typeof name === 'string') at.set(name, [...(at.get(name) ?? []), k]);
      });
      // The group track keys one property on every member: scaley for the
      // eyes, translatey for the brows — and the brows track is written only
      // when brow_drop is stated beside them (idleMotion). A member named
      // twice is CONFIG_BLINK_GROUP_UNIQUE's, so each bone claims once, at
      // its first index.
      const prop = key === 'eyes' ? 'scaley' : 'translatey';
      if (key === 'eyes' || 'brow_drop' in b) {
        for (const [name, ks] of at) if (bones.has(name)) claim(`${name}.${prop}`, `${p}.blink.${key}[${ks[0]}] (the blink's ${key} group, which keys ${prop} on every member)`);
      }
      // rigc refuses a member named twice (`group "eyes" names member "eye"
      // twice`) at the gate, one stage late — issue #45, the sibling of the
      // empty group above. One refusal per repeated name, in first-seen order.
      for (const [name, ks] of at) {
        if (ks.length > 1) {
          c.fail(
            'CONFIG_BLINK_GROUP_UNIQUE',
            `${p}.blink.${key}`,
            `names ${show(name)} ${ks.length === 2 ? 'twice' : `${ks.length} times`} (at ${ks.map((k) => `[${k}]`).join(', ')}); each bone is named once — the group keys every member it names, so a repeat keys one bone twice, and rigc refuses a group naming a member twice`,
          );
        }
      }
    }
  }
}

/**
 * Two tracks keying one bone property — two single tracks, a single track
 * beside a chain link's rotate or a blink group's member — are one refusal
 * per property, naming every track that keys it (issue #49). rigc refuses the
 * pair at the rig gate (`animation "idle" has two tracks on eye.scaley`), one
 * stage after the input that was wrong; the loader knows every track it
 * writes. The control bones the rig stage adds (`<bone>_ctl`) cannot make two
 * distinct targets one: the rename is the same suffix on every key of a bone,
 * and a declared bone already holding the control's name is the rig stage's
 * refusal, `RIG_CONTROL_NAME_FREE`.
 */
export function refuseSharedTargets(c: Check, claims: ReadonlyMap<string, string[]>): void {
  for (const [target, by] of claims) {
    if (by.length < 2) continue;
    c.fail(
      'CONFIG_BONE_PROPERTY_KEYED_ONCE',
      `bone property "${target}"`,
      `is keyed by ${by.length} tracks: ${by.join(' and ')}; one track per bone property is required — the idle would hold ${by.length} timelines on ${target}, and rigc refuses two tracks on one bone property. Merge them into one track, or key another property or bone`,
    );
  }
}
