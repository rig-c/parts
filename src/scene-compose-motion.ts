import type { MotionSpec } from './motion.ts';
import { repeatSceneKeys, type SceneRepeatSeam } from './scenerepeat.ts';
import type { CharacterBuild, SceneAnimation, SceneDeform, animationsOf } from './scene-character.ts';
import type { SceneCharacter, isRecord, prefixed } from './scene-input.ts';
import type { scaledBy, scaledTrack } from './scene-transform.ts';

interface SceneMotionInput {
  name: string;
  characters: readonly SceneCharacter[];
  ready: readonly CharacterBuild[];
  byId: ReadonlyMap<string, CharacterBuild>;
  idleDuration: number;
  foldedClips: ReadonlyMap<string, ReadonlyMap<string, SceneAnimation>>;
  verifyRepeatSource?: (build: CharacterBuild, object: string) => void;
}

interface SceneMotionTransforms {
  prefixed: typeof prefixed;
  boneName: typeof prefixed;
  isRecord: typeof isRecord;
  animationsOf: typeof animationsOf;
  scaledBy: typeof scaledBy;
  scaledTrack: typeof scaledTrack;
}

/** Prefix and combine the validated source motions, including repeats and folded physics clips. */
export function composeSceneMotion(input: SceneMotionInput, transforms: SceneMotionTransforms): { motion: MotionSpec; repeatSeams: SceneRepeatSeam[] } {
  const { name, characters, ready, byId, idleDuration, foldedClips, verifyRepeatSource } = input;
  const { prefixed, boneName, isRecord, animationsOf, scaledBy, scaledTrack } = transforms;
  const easings: MotionSpec['easings'] = {};
  const groups: MotionSpec['groups'] = {};
  const tracks: MotionSpec['animations']['idle']['tracks'] = [];
  const idleDeform: SceneDeform[] = [];
  const repeatSeams: SceneRepeatSeam[] = [];
  // Every animation beside a character's idle rides along under its character's prefix (issue #183).
  // A with_idle count also folds the declared physics clip into the composed idle (#1615).
  const beside: Record<string, SceneAnimation> = {};
  const notes = new Set(ready.map((b) => b.motion.animations.idle.note));
  for (const [i, c] of characters.entries()) {
    const b = byId.get(c.id) as CharacterBuild;
    const id = c.id;
    for (const [k, v] of Object.entries(b.motion.easings)) easings[prefixed(id, k)] = v;
    for (const [k, v] of Object.entries(b.motion.groups)) groups[prefixed(id, k)] = v.map((n) => boneName(id, n));
    const prefixTrack = (t: MotionSpec['animations']['idle']['tracks'][number], literalStepped = false): MotionSpec['animations']['idle']['tracks'][number] => {
      const tr = { ...t } as Record<string, unknown>;
      if (typeof tr.bone === 'string') tr.bone = boneName(id, tr.bone);
      if (typeof tr.group === 'string') tr.group = prefixed(id, tr.group);
      if (typeof tr.physics === 'string') tr.physics = prefixed(id, tr.physics);
      const memberMap = (v: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(v).map(([n, value]) => [boneName(id, n), value]));
      tr.keys = (t.keys as unknown as Array<Record<string, unknown>>).map((k) => ({
        ...k,
        ...(typeof k.ease === 'string' && !(literalStepped && k.ease === 'stepped') ? { ease: prefixed(id, k.ease) } : {}),
        ...(isRecord(k.v) ? { v: memberMap(k.v) } : {}),
        ...(isRecord(k.derive) ? { derive: { ...k.derive, ...(isRecord(k.derive.depth) ? { depth: memberMap(k.derive.depth) } : {}) } } : {}),
      }));
      return tr as unknown as MotionSpec['animations']['idle']['tracks'][number];
    };
    const deforms = (a: SceneAnimation, repeatedIdle = false): { deform?: SceneDeform[] } => a.deform === undefined ? {} : { deform: a.deform.map((d) => ({
      ...d, slot: prefixed(id, d.slot), attachment: prefixed(id, d.attachment),
      // default is the one shared skin, not a per-character name.
      keys: d.keys.map((k) => ({ ...k,
        ...(repeatedIdle && typeof k.ease === 'string' && k.ease !== 'stepped' ? { ease: prefixed(id, k.ease) } : {}),
        ...(Array.isArray(k.vertices) && c.scale !== 1 ? { vertices: k.vertices.map((v) => scaledBy(v as number, c.scale)) } : {}),
      })),
    })) };
    const animations = animationsOf(b.motion);
    let idle = animations.idle;
    const repeats = c.idle_repeats;
    if (repeats !== undefined) {
      const object = `scene.characters[${i}] motion.json animations.idle`;
      verifyRepeatSource?.(b, object);
      idle = repeatSceneKeys(idle, repeats, idleDuration, b.motion.groups, object);
    }
    for (const t of idle.tracks) tracks.push(scaledTrack(prefixTrack(t, repeats !== undefined), c.scale));
    idleDeform.push(...(deforms(idle, repeats !== undefined).deform ?? []));
    for (const [n, a] of Object.entries(animations)) if (n !== 'idle') {
      const source = foldedClips.get(id)?.get(n);
      const count = c.with_idle?.[n];
      const declared = c.with_idle !== undefined && Object.hasOwn(c.with_idle, n);
      beside[prefixed(id, n)] = { ...a, tracks: a.tracks.map(t => scaledTrack(prefixTrack(t, declared), c.scale)), ...deforms(a) };
      if (source === undefined || typeof count !== 'number') continue;
      const object = `scene.characters[${i}].with_idle[${JSON.stringify(n)}]`;
      const folded = repeatSceneKeys(source, count, idleDuration, b.motion.groups, object, undefined, {
        take: 'idle', into: repeatSeams, mapTarget: name => prefixed(id, name),
      });
      for (const t of folded.tracks) tracks.push(prefixTrack(t, true));
    }
  }
  const note = notes.size === 1 ? [...notes][0] : ready.map((b) => `${b.id}: ${b.motion.animations.idle.note}`).join(' | ');
  const motion: MotionSpec = { spec: 'rigc-motion/1', archetype: name, cut: name, easings, groups, animations: { idle: { duration: idleDuration, loop: true, note, tracks, ...(idleDeform.length === 0 ? {} : { deform: idleDeform }) }, ...beside } };
  return { motion, repeatSeams };
}
