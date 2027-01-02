/**
 * Shared `rig_scale`, idle clock, `idle_repeats`, and `with_idle` physics-clip
 * folding validation for `composeScene`.
 */
import { type Problem } from './errors.ts';
import { physicsOnlyClips } from './physics-clips.ts';
import { type CharacterBuild, type SceneAnimation, animationsOf } from './scene-character.ts';
import { WITH_IDLE_DIAGNOSTIC_COPY_LIMIT, type WithIdleDurationData, compareRepeatDurations, idleRepeatAdvice, searchIdleRepeats } from './scene-idle.ts';
import { type SceneFile, show } from './scene-input.ts';

export interface ResolveSceneClockInput {
  scene: SceneFile;
  ready: readonly CharacterBuild[];
  byId: ReadonlyMap<string, CharacterBuild>;
  problems: Problem[];
  fail: (code: string, object: string, detail: string) => void;
}

export interface SceneClockResult {
  idleDuration: number;
  sceneIdleRepeat: number | undefined;
  idleClockFields: string[];
  foldedClips: Map<string, Map<string, SceneAnimation>>;
}

function positiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function resolveSceneClock(input: ResolveSceneClockInput): SceneClockResult {
  const { scene, ready, byId, problems, fail } = input;
  const scales = ready.map((b) => `"${b.id}" ${b.rigScale}`);
  const hasInvalidScale = ready.some((b) => !positiveFinite(b.rigScale));
  if (hasInvalidScale || new Set(ready.map((b) => b.rigScale)).size > 1) {
    fail('SCENE_RIG_SCALE_AGREES', 'scene.characters', `were built at assemble.rig_scale ${scales.join(', ')} (parts.json's scale_rig_per_source); one rig_scale is required — offsets are canvas px and a character's rig px are canvas px at scale 1, and a character's scale (characters[].scale) sizes it on the canvas but does not make two rig_scales one`);
  }
  const durations = ready.map((b) => b.motion.animations.idle.duration);
  const hasRepeats = scene.characters.some((c) => Object.hasOwn(c, 'idle_repeats') && c.idle_repeats !== undefined);
  const animationsField = Object.hasOwn(scene, 'animations') ? scene.animations : undefined;
  const clip = animationsField !== undefined && Object.hasOwn(animationsField, 'idle') ? animationsField.idle : undefined;
  const idleDuration = hasRepeats ? clip?.duration ?? 0 : durations[0];
  const repeatsField = Object.hasOwn(scene, 'repeats') ? scene.repeats : undefined;
  const sceneIdleRepeat = repeatsField !== undefined && Object.hasOwn(repeatsField, 'idle') ? repeatsField.idle : undefined;
  const sceneIdleClock = sceneIdleRepeat === undefined ? 'scene.animations.idle.duration' : `scene.animations.idle.duration for scene.repeats["idle"]: ${sceneIdleRepeat}`;
  const idleClockFields: string[] = [];
  const importedIdleMismatches: Array<{ field: string; found: number; problem: Problem }> = [];
  if (hasRepeats) scene.characters.forEach((c, i) => {
    const idleRepeats = Object.hasOwn(c, 'idle_repeats') ? c.idle_repeats : undefined;
    if (clip === undefined) {
      if (idleRepeats !== undefined) fail('SCENE_REPEAT_IDLE_REQUIRED', 'scene.animations.idle', `is absent for character ${show(c.id)} with idle_repeats ${idleRepeats}. Declare the scene idle and its duration`);
      return;
    }
    if (idleRepeats !== undefined && !(typeof idleRepeats === 'number' && Number.isSafeInteger(idleRepeats) && idleRepeats >= 2)) {
      fail('SCENE_REPEAT_COUNT', `scene.characters[${i}].idle_repeats`, `is ${show(idleRepeats)}. Declare a safe integer of 2 or more, or omit the field to use one source period`);
      return;
    }
    const idle = byId.get(c.id)?.motion.animations.idle;
    if (idle === undefined) return;
    const count = idleRepeats ?? 1;
    const period = idle.duration;
    const field = `scene.characters[${i}].idle_repeats`;
    if (idleRepeats !== undefined) idleClockFields.push(`${field} for character ${show(c.id)} implies ${count * period} s (${count} × ${period} s)`);
    if (!positiveFinite(period) || !positiveFinite(idleDuration) || compareRepeatDurations(idleDuration, count * period) !== 0) {
      const problem = { code: 'SCENE_REPEAT_DURATION', object: 'scene.animations.idle.duration',
        detail: `is ${idleDuration} s for character ${show(c.id)}. Its ${period} s idle repeated ${count} times requires exactly ${count * period} s (tolerance 0 s)` };
      problems.push(problem);
      importedIdleMismatches.push({ field, found: count * period, problem });
    }
    if (idleRepeats !== undefined && idle.loop !== true) {
      fail('SCENE_REPEAT_SOURCE_LOOP_CLOSES', `scene.characters[${i}] motion.json animations.idle`, `loop is ${show(idle.loop)}; repeating requires a closed source idle with loop: true`);
    }
  });
  else if (ready.some((_, i) => !positiveFinite(durations[i])) || new Set(durations).size > 1) {
    fail('SCENE_DURATION_AGREES', 'scene.characters', `have idles of ${ready.map((b, i) => `"${b.id}" ${durations[i]} s`).join(', ')}; one idle holds every character's tracks, so one duration is required — rebuild with one motion.duration`);
  }

  const foldedClips = new Map<string, Map<string, SceneAnimation>>();
  const withIdleClockFields: string[] = [];
  for (const [i, c] of scene.characters.entries()) {
    const character = `scene.characters[${i}]`;
    const declarations = Object.hasOwn(c, 'with_idle') && c.with_idle !== undefined ? c.with_idle : {};
    if (c.scale !== 1 && Object.values(declarations).some((count) => typeof count === 'number')) {
      fail('SCENE_SCALE_EXACT', `${character}.with_idle`, `character ${show(c.id)} has scale ${c.scale}. with_idle applies at scale 1 only`);
    }
    const b = byId.get(c.id);
    if (b === undefined) continue;
    const animations = animationsOf(b.motion);
    const physicsClips = new Map(physicsOnlyClips(b.motion).map((row) => [row.name, row]));
    const clips = new Map<string, SceneAnimation>();
    for (const { name, constraints } of physicsClips.values()) {
      if (!Object.hasOwn(declarations, name)) {
        const count = constraints.length;
        const advice = c.scale === 1
          ? 'Declare its whole-period repeat count to carry it into idle or false to play idle without it'
          : `At scale ${c.scale}, declare false to play idle without it. A repeat count applies at scale 1 only`;
        fail('SCENE_PHYSICS_CLIP_DECLARED', `${character}.with_idle[${JSON.stringify(name)}]`,
          `character ${show(c.id)} carries physics-only clip ${show(name)} keying ${count} physics constraint${count === 1 ? '' : 's'}. ${advice}`);
      }
    }
    for (const [name, count] of Object.entries(declarations)) {
      const object = `${character}.with_idle[${JSON.stringify(name)}]`;
      if (!(count === false || (typeof count === 'number' && Number.isSafeInteger(count) && count >= 1))) {
        fail('SCENE_REPEAT_COUNT', object, `is ${show(count)}. A safe integer of 1 or more, or false, is required`);
        continue;
      }
      const source = name !== 'idle' && Object.hasOwn(animations, name) ? animations[name] : undefined;
      const physicsClip = physicsClips.get(name);
      if (source === undefined || physicsClip === undefined) {
        fail('SCENE_PHYSICS_CLIP_ONLY', object, `character ${show(c.id)} ${source === undefined ? 'has no clip beside idle named' : 'has a clip with other timelines or no physics keys named'} ${show(name)}. Name a clip beside idle with only physics-constraint tracks`);
        continue;
      }
      if (count === false || c.scale !== 1) continue;
      const period = physicsClip.duration;
      const foldedDuration = count * period;
      if (Number.isFinite(foldedDuration)) withIdleClockFields.push(`${object} for character ${show(c.id)} implies ${foldedDuration} s (${count} × ${period} s)`);
      const sourceIdle = animations.idle.duration;
      const idleRepeats = Object.hasOwn(c, 'idle_repeats') ? c.idle_repeats : undefined;
      if (!positiveFinite(period) || !positiveFinite(foldedDuration) || !positiveFinite(idleDuration) || compareRepeatDurations(idleDuration, foldedDuration) !== 0) {
        const idleField = idleRepeats === undefined ? `character ${show(c.id)}'s source idle` : `${character}.idle_repeats: ${idleRepeats} (implies ${idleRepeats * sourceIdle} s)`;
        const sceneField = clip === undefined ? '' : ` ${sceneIdleClock} declares ${clip.duration} s.`;
        const data: WithIdleDurationData = {
          idle_period: sourceIdle,
          clip_period: period,
          search: { limit: WITH_IDLE_DIAGNOSTIC_COPY_LIMIT, result: searchIdleRepeats(sourceIdle, period) },
        };
        const advice = idleRepeatAdvice(name, data, sceneIdleRepeat === undefined && clip?.duration === sourceIdle);
        const problem: Problem & { data: WithIdleDurationData } = {
          code: 'SCENE_WITH_IDLE_DURATION', object,
          detail: `character ${show(c.id)} clip ${show(name)} at ${count} × ${period} s implies ${foldedDuration} s. The played idle is ${idleDuration} s with ${idleField}.${sceneField} ${advice}`,
          data,
        };
        problems.push(problem);
        continue;
      }
      clips.set(name, source);
    }
    foldedClips.set(c.id, clips);
  }
  for (const mismatch of importedIdleMismatches) {
    const opts = [
      ...(sceneIdleRepeat === undefined ? [] : [`${sceneIdleClock} declares ${idleDuration} s`]),
      ...withIdleClockFields,
    ];
    if (opts.length > 0) mismatch.problem.detail += `. ${mismatch.field} implies ${mismatch.found} s. ${opts.join('. ')}.`;
  }
  idleClockFields.push(...withIdleClockFields);

  return { idleDuration, sceneIdleRepeat, idleClockFields, foldedClips };
}
