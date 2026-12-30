import { CompileError } from '@rig-c/core/errors';
import { splitRigSkin, type RigSkin } from '@rig-c/core/rig';
import { cropToSpineY } from './coords.ts';
import { type FollowRequirement, type SceneTarget, isRecord } from './requirements-schema.ts';

// ---------------------------------------------------------------------------
// resolving against the rig
// ---------------------------------------------------------------------------

/** A file-system-safe animation name: it names a directory under `<out>/requirements/`. */
export function safeDirName(n: string): boolean {
  return n.length > 0 && n !== '.' && n !== '..' && !/[/\\\0]/.test(n);
}

export function bonesOf(rig: Record<string, unknown>): Array<Record<string, unknown>> {
  return (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
}

export function constraintsOf(rig: Record<string, unknown>): Array<Record<string, unknown>> {
  return (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord);
}

export function animationsOf(motion: Record<string, unknown>): Record<string, unknown> {
  return isRecord(motion.animations) ? motion.animations : {};
}

/** The `to` property names a transform constraint declares, over every `properties` entry. */
export function transformDrives(c: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  if (isRecord(c.properties)) for (const p of Object.values(c.properties)) if (isRecord(p) && isRecord(p.to)) for (const k of Object.keys(p.to)) out.add(k);
  return out;
}

/** The property names a bone track moves the bone's translation by. */
export const TRANSLATE_PROPERTIES = ['translate', 'translatex', 'translatey'];

/** The mesh attachment names a slot holds in any skin, through rig-c's own skin reader; a string (the refusal's detail) when a skin does not read. */
export function meshAttachmentsOf(rig: Record<string, unknown>, slot: string): string[] | string {
  const out = new Set<string>();
  const skins = isRecord(rig.skins) ? rig.skins : {};
  for (const [name, skin] of Object.entries(skins)) {
    let atts: Record<string, Record<string, unknown>>;
    try {
      atts = splitRigSkin(skin as RigSkin, `rig.json skin "${name}"`).attachments as Record<string, Record<string, unknown>>;
    } catch (err) {
      if (err instanceof CompileError) return `rig-c's skin reader refuses rig.json skin "${name}": ${err.message}`;
      throw err;
    }
    const held = atts[slot];
    if (!isRecord(held)) continue;
    for (const [att, v] of Object.entries(held)) if (isRecord(v) && v.type === 'mesh') out.add(att);
  }
  return [...out].sort();
}

// ---------------------------------------------------------------------------
// the throwaway copies
// ---------------------------------------------------------------------------

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** A stage point (stage px, y down) as a Spine world point, through the stage box and the one y door. */
export function stageToWorld(p: readonly [number, number], stage: { x: number; y: number; height: number }): [number, number] {
  return [stage.x + p[0], stage.y + cropToSpineY(p[1], stage.height)];
}

/**
 * The rig spec and motion with each scene target of `animation` written in:
 * the bone's setup position is its first point (a root at rest at the origin,
 * which {@link resolveRequirements} holds, makes a root-local position the
 * world point), every track of that animation that keys its translation
 * directly is dropped, and, for timed points, one `translate` track keys every
 * point relative to the first — linear between keys, and outside them the
 * first point (the setup) before and the last after. The inputs are not
 * altered.
 */
export function placeTargets(rig: Record<string, unknown>, motion: Record<string, unknown>, targets: readonly SceneTarget[], animation: string, stage: { x: number; y: number; height: number }): { rig: Record<string, unknown>; motion: Record<string, unknown> } {
  const r = clone(rig);
  const m = clone(motion);
  const mine = targets.filter((t) => t.animation === animation);
  if (mine.length === 0) return { rig: r, motion: m };
  const a = animationsOf(m)[animation] as Record<string, unknown>;
  let tracks = (Array.isArray(a.tracks) ? a.tracks : []).filter(isRecord);
  for (const t of mine) {
    const [x0, y0] = stageToWorld([t.points[0].x, t.points[0].y], stage);
    const b = bonesOf(r).find((x) => x.name === t.bone) as Record<string, unknown>;
    b.x = x0;
    b.y = y0;
    tracks = tracks.filter((tr) => !(tr.bone === t.bone && TRANSLATE_PROPERTIES.includes(String(tr.property))));
    if (t.points[0].t !== null) {
      tracks.push({
        bone: t.bone,
        property: 'translate',
        keys: t.points.map((p) => {
          const [x, y] = stageToWorld([p.x, p.y], stage);
          return { t: p.t, v: [x - x0, y - y0] };
        }),
      });
    }
  }
  a.tracks = tracks;
  return { rig: r, motion: m };
}

/** The mix fields of a follow's property and the curve channel each sits in: an ik's `mix` (channel 0); a transform's `mixRotate` (0), or `mixX` and `mixY` (1, 2). */
export function mixFields(f: Pick<FollowRequirement, 'constraint_type' | 'property'>): Array<{ field: string; channel: number }> {
  if (f.constraint_type === 'ik') return [{ field: 'mix', channel: 0 }];
  return f.property === 'rotate'
    ? [{ field: 'mixRotate', channel: 0 }]
    : [
        { field: 'mixX', channel: 1 },
        { field: 'mixY', channel: 2 },
      ];
}

/**
 * #87's released (`value` 0) or full (`value` 1) copy of a follow's rig and
 * motion: the constraint's mix for that property forced to `value` in the rig
 * spec, and every key of that mix in the animation replaced by `value`, its
 * curve channel's two value numbers with it — a timeline that holds `value`
 * throughout, which is what removing the keys under a setup mix of `value`
 * poses, while every other field those keys state (softness, bend, the other
 * mixes) stays as written, so the copy differs from the rig in that one mix
 * only. Other animations are not touched. The full copy also drops the
 * constraint from `invariants.consumerDrivenMix` if the rig declares it there:
 * at 1 it rests live, and rig-c refuses a declaration that exempts nothing.
 */
export function forceMix(rig: Record<string, unknown>, motion: Record<string, unknown>, f: FollowRequirement, value: 0 | 1): { rig: Record<string, unknown>; motion: Record<string, unknown> } {
  const r = clone(rig);
  const m = clone(motion);
  const fields = mixFields(f);
  const c = constraintsOf(r).find((x) => x.name === f.constraint && x.type === f.constraint_type) as Record<string, unknown>;
  for (const { field } of fields) c[field] = value;
  const a = animationsOf(m)[f.animation];
  if (isRecord(a)) {
    const group = f.constraint_type === 'ik' ? a.ik : a.transform;
    for (const track of (Array.isArray(group) ? group : []).filter(isRecord)) {
      if (track.constraint !== f.constraint) continue;
      for (const key of (Array.isArray(track.keys) ? track.keys : []).filter(isRecord)) {
        for (const { field, channel } of fields) {
          key[field] = value;
          if (Array.isArray(key.curve)) {
            if (4 * channel + 3 < key.curve.length) {
              key.curve[4 * channel + 1] = value;
              key.curve[4 * channel + 3] = value;
            }
          }
        }
      }
    }
  }
  if (value === 1 && isRecord(r.invariants) && Array.isArray(r.invariants.consumerDrivenMix)) {
    const kept = r.invariants.consumerDrivenMix.filter((e) => !(isRecord(e) && e.constraint === f.constraint && e.type === f.constraint_type));
    if (kept.length === 0) delete r.invariants.consumerDrivenMix;
    else r.invariants.consumerDrivenMix = kept;
  }
  return { rig: r, motion: m };
}

/** Why the released copy declares its constraint consumer-driven, written into the copy's `invariants.consumerDrivenMix`. */
export function releasedWhy(f: FollowRequirement): string {
  return `rig-parts check --requirements: the released pose of follow requirement "${f.name}" forces this mix to 0 on a throwaway copy; the rig under test is not altered`;
}

/**
 * The released copy with its constraint declared consumer-driven — rig-c's
 * door for a constraint muted throughout (`A47`/`A48`), which the released pose
 * is by construction. Used only when rigc's gate refused the released copy for
 * that constraint alone ({@link mutedOnly}).
 */
export function declareConsumerDriven(rig: Record<string, unknown>, f: FollowRequirement): Record<string, unknown> {
  const r = clone(rig);
  const inv = isRecord(r.invariants) ? r.invariants : {};
  const list = Array.isArray(inv.consumerDrivenMix) ? inv.consumerDrivenMix : [];
  r.invariants = { ...inv, consumerDrivenMix: [...list, { constraint: f.constraint, type: f.constraint_type, why: releasedWhy(f) }] };
  return r;
}

/** rig-c's rule a muted-throughout constraint of each type fails, and the words its line names the constraint with. */
export function mutedLine(f: Pick<FollowRequirement, 'constraint' | 'constraint_type'>): { rule: string; names: string } {
  return f.constraint_type === 'ik'
    ? { rule: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT', names: `ik constraint "${f.constraint}" has mix` }
    : { rule: 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT', names: `transform constraint "${f.constraint}" drives` };
}

/** Whether a red build's FAIL lines are all, and only, the muted-throughout refusal of the follow's own constraint. */
export function mutedOnly(failLines: readonly string[], f: Pick<FollowRequirement, 'constraint' | 'constraint_type'>): boolean {
  const { rule, names } = mutedLine(f);
  return failLines.length > 0 && failLines.every((l) => l.includes(`${rule}: ${names}`));
}
