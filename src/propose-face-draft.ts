import type { PartRecord } from './parts.ts';
import { npMean } from './pyfmt.ts';
import { connectedComponents } from './raster/components.ts';
import { type DraftContext, placement } from './propose-basis.ts';
import { headFrameNotes, lashStills } from './propose-head.ts';
import { BROW_GROUP_TAGS, center, EYE_GROUP_TAGS, splitFrom, TAG_REGION } from './propose-measure.ts';
import type { ProposedBlink } from './propose-output.ts';

interface FaceDraft extends Pick<DraftContext, 'P' | 'B' | 'axis' | 'bones' | 'regions' | 'notes'> {
  ew: Record<'r' | 'l', PartRecord | null>;
  eyes: ReadonlyMap<'r' | 'l', [number, number]>;
}

/** Draft the feature bones, their region bindings, and the blink they can drive. */
export function draftFace({ P, B, axis, bones, regions, notes, ew, eyes }: FaceDraft): ProposedBlink | undefined {
  for (const s of ['r', 'l'] as const) {
    const e = eyes.get(s);
    if (e !== undefined) {
      B(`eye_${s}`, 'head', e, placement('mask', `the centre of ${(ew[s] as PartRecord).name}'s box`, { parts: [(ew[s] as PartRecord).name] }));
      // The reference keyed this by the literal "eyewhite_<s>"; keyed by the
      // part's own name it is the same entry whenever that is the name, and
      // not a region for a part that does not exist when it is not.
      regions[(ew[s] as PartRecord).name] = `eye_${s}`;
    }
  }
  // Brows by POSITION, not by tag: the head run has swapped the two brow tags
  // and lost one side, and a tag-bound brow bone then sits on the other eye.
  const browOf = new Map<string, string>();
  const bySide = new Map<'r' | 'l', PartRecord[]>();
  for (const b of [...P.byTag('eyebrow-r'), ...P.byTag('eyebrow-l')]) {
    const side = center(b)[0] < axis ? 'r' : 'l';
    if (!bySide.has(side)) bySide.set(side, []);
    (bySide.get(side) as PartRecord[]).push(b);
    browOf.set(b.name, `brow_${side}`);
    if (splitFrom(b.from)[1] !== `eyebrow-${side}`) notes.push(`${b.name} (${b.from}) sits on the ${side} side of the eye axis: bound to brow_${side}`);
  }
  for (const s of ['r', 'l'] as const) {
    const group = bySide.get(s);
    if (group !== undefined) {
      const cs = group.map(center);
      B(
        `brow_${s}`,
        'head',
        [npMean(cs.map((c) => c[0])), npMean(cs.map((c) => c[1]))],
        placement('mask', `the mean of the box centres of the eyebrow parts on the ${s} side of the eye axis`, { parts: group.map((p) => p.name), frame: ['eye_axis'] }),
      );
    }
  }
  const mouth = P.headFirst('mouth');
  if (mouth.length > 0) {
    // The centroid of the biggest blob: stray pixels inflate the box.
    const cc = connectedComponents(P.alpha(mouth[0]), 8);
    if (cc.count > 1) {
      let best = 1;
      for (let i = 2; i < cc.count; i++) if (cc.stats[i].area > cc.stats[best].area) best = i;
      B('mouth', 'head', [cc.stats[best].cx, cc.stats[best].cy], placement('mask', `the centroid of the biggest 8-connected blob of ${mouth[0].name}`, { parts: [mouth[0].name] }));
    } else B('mouth', 'head', center(mouth[0]), placement('mask', `the centre of ${mouth[0].name}'s box`, { parts: [mouth[0].name], fallback: 'its mask has no opaque pixel, so no blob' }));
  }
  // Issue #250: the head's frame, read off the head run once, written as notes. The bar is the line through the eye
  // bones' origins as written here: the one roll the rig turns the face bones to (src/headframe.ts).
  notes.push(...headFrameNotes(P, bones));
  // An eye bone comes only from an eyewhite (EYE_GROUP_TAGS). An iris or a
  // lash on a side with none has no eye bone to ride, and writing its region
  // as `eye_<s>` anyway named a bone that does not exist — refused by the
  // loader as the symptom (`config.regions.<part> — is "eye_r"`), never the
  // cause (issue #45). Such a part rides `head` — the bone the eye bone would
  // hang from and the one the face beside it already rides — so no value is
  // invented, the proposal stays one a person can correct, and the note names
  // the cause.
  const eyeless: string[] = [];
  const eyelessSides = new Set<'r' | 'l'>();
  for (const p of P.layered()) {
    // A cut's piece takes no tag's role (issue #230): it falls to the trunk rule below, which says so.
    if (p.cut_from !== undefined) continue;
    const t = splitFrom(p.from)[1];
    let role = browOf.get(p.name) ?? (Object.hasOwn(TAG_REGION, t) ? TAG_REGION[t] : undefined);
    const side = role === 'eye_r' ? 'r' : role === 'eye_l' ? 'l' : null;
    if (side !== null && !eyes.has(side)) {
      role = 'head';
      eyeless.push(`${p.name} (${p.from})`);
      eyelessSides.add(side);
    }
    if (role !== undefined) regions[p.name] = role;
  }
  if (eyeless.length > 0) {
    const sides = (['r', 'l'] as const).filter((s) => eyelessSides.has(s));
    notes.push(
      `no eyewhite part for ${sides.map((s) => `eye_${s}`).join(', ')} (looked for: ${sides.map((s) => `eyewhite-${s}`).join(', ')}): ${eyeless.join(', ')} ${eyeless.length === 1 ? 'is' : 'are'} placed on head as ${eyeless.length === 1 ? 'a region' : 'regions'}, rigid with the head and not blinking — an eye bone comes only from an eyewhite`,
    );
  }
  // A blink group rigc is handed must name a member (rigc refuses `group
  // "eyes" declares no members`), so a group with none is not written, and a
  // blink with no eyes is not written at all: a value with nothing to act on
  // would be invented. Each omission is a note naming the tags looked for.
  const eyeBonesProposed = (['r', 'l'] as const).filter((s) => eyes.has(s)).map((s) => `eye_${s}`);
  const browBonesProposed = (['r', 'l'] as const).filter((s) => bySide.has(s)).map((s) => `brow_${s}`);
  let blink: ProposedBlink | undefined;
  if (eyeBonesProposed.length === 0) {
    const brows = browBonesProposed.length === 0 ? '' : `; ${browBonesProposed.join(', ')} ${browBonesProposed.length === 1 ? 'is' : 'are'} placed and nothing drops ${browBonesProposed.length === 1 ? 'it' : 'them'}`;
    notes.push(`no blink: no eyewhite part (looked for: ${EYE_GROUP_TAGS.join(', ')}), so the blink's eyes group would name no bone${brows}`);
  } else {
    blink = browBonesProposed.length === 0 ? { t: 2.3, eyes: eyeBonesProposed, squash: 0.12 } : { t: 2.3, eyes: eyeBonesProposed, brows: browBonesProposed, squash: 0.12, brow_drop: 1.2 };
    const still = lashStills(P, ew, notes);
    if (Object.keys(still).length > 0) blink.still = still;
    if (browBonesProposed.length === 0) notes.push(`blink without brows: no eyebrow part (looked for: ${BROW_GROUP_TAGS.join(', ')}), so the blink has no brows group and no brow_drop`);
  }
  return blink;
}
