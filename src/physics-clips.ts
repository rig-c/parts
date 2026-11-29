import { PartsError, type Problem, refuseIfAny } from './errors.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function kind(value: unknown): string {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : value === undefined ? 'absent' : typeof value;
}

const CLIP_FIELDS = new Set(['duration', 'loop', 'note', 'tracks']);
const OTHER_TARGETS = ['bone', 'group', 'slot', 'path', 'slider'];

/** The side clips that need a compose `with_idle` declaration, in motion order. */
export function physicsOnlyClips(motion: unknown): Array<{ name: string; duration: number; constraints: string[] }> {
  const code = 'PHYSICS_CLIPS_MOTION';
  if (!isRecord(motion) || motion.spec !== 'rigc-motion/1' || !isRecord(motion.animations)) {
    const found = isRecord(motion)
      ? `spec ${typeof motion.spec === 'string' ? JSON.stringify(motion.spec) : kind(motion.spec)}; animations ${kind(motion.animations)}`
      : kind(motion);
    throw new PartsError([{ code, object: 'motion', detail: `found ${found}. Pass a parsed rigc-motion/1 with an animations object` }]);
  }
  const clips: ReturnType<typeof physicsOnlyClips> = [];
  const problems: Problem[] = [];
  for (const [name, clip] of Object.entries(motion.animations)) {
    if (!isRecord(clip) || typeof clip.duration !== 'number' || !Number.isFinite(clip.duration) ||
      !Array.isArray(clip.tracks) || !clip.tracks.every(isRecord)) {
      const found = isRecord(clip)
        ? `duration ${typeof clip.duration === 'number' ? clip.duration : kind(clip.duration)}, tracks ${kind(clip.tracks)}`
        : kind(clip);
      problems.push({ code, object: `motion.animations[${JSON.stringify(name)}]`, detail: `found ${found}. Requires a finite duration and an array of track objects` });
      continue;
    }
    if (name === 'idle' || clip.tracks.length === 0 || Object.entries(clip).some(([key, value]) =>
      !CLIP_FIELDS.has(key) && value !== undefined && !(Array.isArray(value) && value.length === 0))) continue;

    const constraints = new Set<string>();
    for (const track of clip.tracks) {
      if (typeof track.physics !== 'string' || track.physics === '' ||
        OTHER_TARGETS.some(key => Object.hasOwn(track, key))) {
        constraints.clear();
        break;
      }
      constraints.add(track.physics);
    }
    if (constraints.size > 0) clips.push({ name, duration: clip.duration, constraints: [...constraints] });
  }
  refuseIfAny(problems);
  return clips;
}
