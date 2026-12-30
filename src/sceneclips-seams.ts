import { bezierPolyline, CoreInputError, readModel, type CompiledDocument } from '@rig-c/core/core';
import type { Problem } from './errors.ts';
import type { SceneRepeatSeam } from './scenerepeat.ts';

interface StoredCurveKey { time: number; curve?: number[] | 'stepped' }
interface StoredTrackTarget { name: string; timelines: Array<{ name: string; keys: StoredCurveKey[] }> }

export function curveSeamProblem(curve: number[], start: number, end: number, duration: number, object: string): Problem | null {
  for (let i = 0; i < curve.length; i += 4) {
    const points = bezierPolyline(start, 0, curve[i], 0, curve[i + 2], 0, end, 0);
    const overlap = points.find((n, j) => j % 2 === 0 && n >= duration);
    if (overlap !== undefined) return { code: 'SCENE_REPEAT_KEY_SEAM', object,
      detail: `Bezier channel ${i / 4} has a stored time sample ${overlap} s at or past the closing key ${duration} s. The source channel must splice without changing its keyed motion` };
  }
  return null;
}

type CompiledSceneAnimation = CompiledDocument['animations'][number];
interface CompiledSeamKey {
  time: number;
  stated: number | { time: number };
  curve: number[] | 'linear' | 'stepped';
}

function compiledSeamKeys(animation: CompiledSceneAnimation, address: SceneRepeatSeam['timeline']): readonly CompiledSeamKey[] | null | undefined {
  const { timelines, constraints } = animation;
  if (address.family === 'deform') {
    return timelines.attachments.find(a => a.skin === address.skin && a.slot === address.slot && a.attachment === address.attachment)?.deform;
  }
  const { family, target, property } = address;
  if (family === 'path') {
    const track = constraints.path.find(t => t.name === target);
    return property === 'position' || property === 'spacing' || property === 'mix' ? track?.[property] : undefined;
  }
  if (family === 'slider') {
    const track = constraints.slider.find(t => t.name === target);
    return property === 'time' || property === 'mix' ? track?.[property] : undefined;
  }
  const bone = family === 'bone' || family === 'group'
    ? timelines.bones.find(t => t.name === target)?.timelines.find(t => t.kind === property)?.keys : undefined;
  const slot = family === 'slot' || family === 'group'
    ? timelines.slots.find(t => t.name === target)?.timelines.find(t => t.kind === property)?.keys : undefined;
  const physics = family === 'physics' || family === 'group'
    ? constraints.physicsKeyed?.find(t => t.name === target && t.kind === property)?.keys : undefined;
  const matches = [bone, slot, physics].filter(keys => keys !== undefined);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Read the final Core model so both raw curves and expanded named easings use
 * the actual stored handles. Key ordinals identify the splice after quantizing
 * the clock; a different timeline can have a key at the same time.
 */
export function sceneRepeatCurveProblems(modelText: string, seams: readonly SceneRepeatSeam[]): Problem[] {
  if (seams.length === 0) return [];
  let doc: CompiledDocument;
  try { doc = readModel(modelText, 'composed repeat model'); }
  catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    return [{ code: 'SCENE_REPEAT_KEY_SEAM', object: seams[0].object, detail: err.message }];
  }
  const problems: Problem[] = [];
  const statedTime = (key: CompiledSeamKey): number => typeof key.stated === 'number' ? key.stated : key.stated.time;
  for (const { take, object, timeline, stride, count } of seams) {
    const animation = doc.animations.find(a => a.name === take);
    const keys = animation === undefined ? undefined : compiledSeamKeys(animation, timeline);
    const timelineName = timeline.family === 'deform' ? `deform ${timeline.skin}/${timeline.slot}/${timeline.attachment}`
      : `${timeline.family} ${JSON.stringify(timeline.target)} ${timeline.property}`;
    const where = `${object} (${timelineName} in take ${JSON.stringify(take)})`;
    const expected = stride * count + 1;
    if (keys?.length !== expected) {
      problems.push({ code: 'SCENE_REPEAT_KEY_SEAM', object: where,
        detail: `compiled timeline has ${keys === undefined || keys === null ? 'no uniquely resolved key list' : `${keys.length} keys`}. The splice requires ${expected} keys to locate its closing segments` });
      continue;
    }
    for (let copy = 1; copy <= count; copy++) {
      const i = copy * stride;
      const before = keys[i - 1], end = keys[i];
      if (!Array.isArray(before.curve)) continue;
      const problem = curveSeamProblem(before.curve, statedTime(before), statedTime(end), end.time, where);
      if (problem !== null) {
        problems.push(problem);
        break;
      }
    }
  }
  return problems;
}

/** At a splice, Core's sampled Bezier must reach the closing key from the left.
 * Check the stored polyline, including curves generated from named easings.
 */
export function sourceCurveSeamProblems(modelText: string, duration: number, object: string): Problem[] {
  const { animations } = JSON.parse(modelText) as { animations: Array<{
    name: string;
    bones: StoredTrackTarget[];
    slots: StoredTrackTarget[];
    constraints: { physics: StoredTrackTarget[] };
    attachments: Array<{ name: string; slots: Array<{ name: string; attachments: Array<{ name: string; deform?: StoredCurveKey[] }> }> }>;
  }> };
  const idle = animations.find(a => a.name === 'idle');
  if (idle === undefined) return [];
  const problems: Problem[] = [];
  const check = (keys: StoredCurveKey[], timeline: string, deform = false): void => {
    const before = keys.at(-2), end = keys.at(-1);
    if (end === undefined || Math.fround(end.time) !== duration || !Array.isArray(before?.curve)) return;
    // Core's deform polyline uses the stored float for the leading key time;
    // bone and physics curves use its name.
    const problem = curveSeamProblem(before.curve, deform ? Math.fround(before.time) : before.time, end.time, duration, `${object}.${timeline}`);
    if (problem !== null) problems.push(problem);
  };
  for (const [family, targets] of [['bone', idle.bones], ['slot', idle.slots], ['physics', idle.constraints.physics]] as const) {
    for (const target of targets) for (const track of target.timelines) check(track.keys, `${family} ${JSON.stringify(target.name)} ${track.name}`);
  }
  for (const skin of idle.attachments) for (const slot of skin.slots) for (const attachment of slot.attachments) {
    if (attachment.deform !== undefined) check(attachment.deform, `deform ${skin.name}/${slot.name}/${attachment.name}`, true);
  }
  return problems;
}
