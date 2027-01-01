import type { Problem } from './errors.ts';
import type { MotionTrack } from './motion.ts';
import type { AutoMotionCase, StimulusPose } from './automotion-case.ts';

/** The two animations one declared bend is walked as: the chain bent by +degrees, then by −degrees. */
export function stimulusAnimationNames(s: StimulusPose): [string, string] {
  return [`stimulus ${s.chain} +${s.degrees}`, `stimulus ${s.chain} -${s.degrees}`];
}

/** What every stimulus animation says of itself in `motion.json`'s note field. */
export const STIMULUS_NOTE = 'rig-parts: a declared stimulus (meshes.<part>.auto.stimulus) — every link of the chain turned by the declared degrees about its joint, walked at time 0 by the motion gate only; never written';

/**
 * The animations of every declared bend, by name: each one key at time 0 on
 * every link of the chain, `rotate` by +degrees or −degrees, duration 0. Only
 * the comparison's builds carry them ({@link stimulusMotion}).
 */
export function stimulusAnimations(stimulus: readonly StimulusPose[]): Record<string, { duration: number; note: string; tracks: MotionTrack[] }> {
  const out: Record<string, { duration: number; note: string; tracks: MotionTrack[] }> = {};
  for (const s of stimulus) {
    const [plus, minus] = stimulusAnimationNames(s);
    for (const [name, v] of [[plus, s.degrees], [minus, -s.degrees]] as const) {
      out[name] = { duration: 0, note: STIMULUS_NOTE, tracks: s.links.map((bone) => ({ bone, property: 'rotate', keys: [{ t: 0, v: [v] }] })) };
    }
  }
  return out;
}

/**
 * The motion a comparison build reads for one part: the motion as written
 * (`motion.json`'s parsed object) with that part's stimulus animations added
 * after every animation it already has. A name already taken is refused by
 * name — an animation of the author's is never replaced. With no stimulus,
 * the motion as given.
 */
export function stimulusMotion(c: AutoMotionCase, written: Record<string, unknown>): { motion: Record<string, unknown> } | { problem: Problem } {
  if (c.stimulus === null) return { motion: written };
  // A programmatic case can arrive past the config loader. Check before
  // building the animation map, where duplicate names overwrite a pose.
  const invalid = (field: string, detail: string): { problem: Problem } => ({
    problem: { code: 'AUTO_MESH_MOTION_INPUT', object: `${c.object}.stimulus${field}`, detail },
  });
  if (!Array.isArray(c.stimulus) || c.stimulus.length === 0) return invalid('', 'requires a non-empty pose list or null for no stimulus');
  const chains = new Set<string>();
  for (let i = 0; i < c.stimulus.length; i++) {
    const pose = c.stimulus[i];
    const at = `[${i}]`;
    if (!Object.hasOwn(c.stimulus, i) || !pose || !['chain', 'degrees', 'links'].every(k => Object.hasOwn(pose, k))) {
      return invalid(at, 'requires a pose with its own chain, degrees and links');
    }
    if (typeof pose.chain !== 'string' || !pose.chain.length || chains.has(pose.chain)) {
      return invalid(`${at}.chain`, `expected a distinct non-empty chain name, got "${pose.chain}"`);
    }
    chains.add(pose.chain);
    if (!Number.isFinite(pose.degrees) || pose.degrees <= 0) return invalid(`${at}.degrees`, `expected a finite positive bend, got ${pose.degrees}`);
    // The compiler stores rotation keys as float32. A bend that rounds to
    // zero or infinity cannot supply the requested comparison pose.
    const stored = Math.fround(pose.degrees);
    if (!Number.isFinite(stored) || stored === 0) return invalid(`${at}.degrees`, `bend ${pose.degrees} rounds to ${stored}; a finite nonzero rotation key in float32 is required`);
    if (!Array.isArray(pose.links) || !pose.links.length) return invalid(`${at}.links`, 'requires at least one bone name');
    const seen = new Set<string>();
    for (let j = 0; j < pose.links.length; j++) {
      const bone = pose.links[j];
      if (!Object.hasOwn(pose.links, j) || typeof bone !== 'string' || !bone.length || seen.has(bone)) {
        return invalid(`${at}.links[${j}]`, `expected a distinct bone name, got "${bone}"`);
      }
      seen.add(bone);
    }
  }
  if (!Object.hasOwn(written, 'animations') && 'animations' in written) return invalid('', 'motion.animations is inherited. Declare it directly on the motion');
  const animations = written.animations === undefined ? {} : written.animations;
  if (typeof animations !== 'object' || animations === null || Array.isArray(animations)) {
    return invalid('', `motion.animations is ${Array.isArray(animations) ? 'an array' : String(animations)}; an object keyed by animation name is required`);
  }
  for (const [name, animation] of Object.entries(animations)) {
    if (typeof animation === 'object' && animation !== null && 'duration' in animation && !Number.isFinite(animation.duration)) {
      return invalid('', `motion.animations.${name}.duration is ${animation.duration}. A finite duration is required`);
    }
  }
  const added = stimulusAnimations(c.stimulus);
  const taken = Object.keys(added).filter((n) => n in animations);
  if (taken.length > 0) {
    return {
      problem: {
        code: 'AUTO_MESH_MOTION_INPUT',
        object: `${c.object}.stimulus`,
        detail: `walks the animation(s) ${taken.map((n) => `"${n}"`).join(', ')}, and the motion already has an animation of that name; a stimulus is added beside the motion's animations and never replaces one — rename the animation in config.motion.animations_from`,
      },
    };
  }
  return { motion: { ...written, animations: { ...animations, ...added } } };
}

/**
 * The refusal of a part neither the idle nor a declared stimulus can deform:
 * which bones had no motion against each other, and the field that declares
 * one (issue #196). `keyed` is the idle's moving keys ({@link motionStimulus}'s
 * `keyed`); the declared links are read off the case.
 */
export function noStimulusProblem(c: AutoMotionCase, keyed: readonly string[]): Problem {
  const declared = c.stimulus === null ? '' : ` and the declared stimulus turns [${c.stimulus.flatMap((s) => s.links).join(', ')}]`;
  const chains = c.segmentChains.length > 0 ? `a chain its segments name: ${c.segmentChains.join(', ')}` : 'its segments name no chain, so name one there first';
  return {
    code: 'AUTO_MESH_NO_STIMULUS',
    object: c.object,
    detail:
      `the part binds [${c.boundBones.join(', ')}] and the idle keys [${keyed.join(', ') || 'nothing'}] with changing values${declared}; none of those moves some bound bones against the others, so the bones [${c.boundBones.join(', ')}] have no motion against each other, no frame deforms the part and a comparison would read 0 over nothing — ` +
      `missing stimulus is not a PASS. Declare ${c.object}.stimulus ({ "chain", "degrees" }: ${chains}; degrees the largest bend the physics is expected to reach), put the part in contour or grid mode, or key a bone it binds (a chain link it is weighted to)`,
  };
}
