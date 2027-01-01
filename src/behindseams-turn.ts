import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Frame } from '@rig-c/core/render-shared';
import { seamsOf, setupCellReader } from '@rig-c/core/seam';
import { BODY_TURN_ANIM, BODY_YAW_DIAL_BONE, PITCH_DIAL_BONE, TURN_BONE, YAW_DIAL_BONE } from './turn-model.ts';
import { record } from './behindseams-declaration.ts';
import type { BehindSeamsInput, BehindSeamsTurnInput, BehindSeamsTurnPose } from './behindseams-types.ts';

interface BehindTurnDial { bone: string; field: 'rotation' | 'x' | 'y'; min: number; max: number; setup: number }
/** Read emitted declarations, not config defaults, dial-name guesses or animation times. */
export function behindTurnPlan(rig: Record<string, unknown>): { dials: BehindTurnDial[]; poses: BehindSeamsTurnPose[]; reason?: string } {
  for (const key of ['bones', 'constraints']) if (key in rig && !Object.hasOwn(rig, key)) {
    return { dials: [], poses: [], reason: `turn rig field ${key} is inherited; an own declaration is required` };
  }
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(record);
  const sliders = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(record).filter(c => c.type === 'slider' &&
    ([YAW_DIAL_BONE, PITCH_DIAL_BONE, BODY_YAW_DIAL_BONE, TURN_BONE].includes(String(c.bone)) || ['turn', 'tilt', BODY_TURN_ANIM].includes(String(c.animation))));
  const dials: BehindTurnDial[] = [];
  for (const c of sliders) {
    const inherited = ['name', 'type', 'bone', 'animation', 'property', 'local', 'from', 'max'].find(k => k in c && !Object.hasOwn(c, k));
    if (inherited !== undefined) {
      return { dials: [], poses: [], reason: `turn slider "${String(c.name)}" field ${inherited} is inherited; an own declaration is required` };
    }
    const matched = bones.filter(b => b.name === c.bone), field = c.property === 'rotate' ? 'rotation' : c.property === 'x' ? 'x' : c.property === 'y' ? 'y' : null;
    if (typeof c.bone !== 'string' || matched.length !== 1 || field === null || c.local !== true ||
      typeof c.from !== 'number' || !Number.isFinite(c.from) || typeof c.max !== 'number' || !Number.isFinite(c.max) || c.from >= c.max || dials.some(d => d.bone === c.bone)) {
      return { dials: [], poses: [], reason: `turn slider "${String(c.name)}" has no unique local dial with finite increasing from/max range; no range is invented` };
    }
    const bone = matched[0];
    const inheritedBoneField = ['name', field].find(k => k in bone && !Object.hasOwn(bone, k));
    if (inheritedBoneField !== undefined) {
      return { dials: [], poses: [], reason: `turn dial "${c.bone}" field ${inheritedBoneField} is inherited; an own declaration is required` };
    }
    const setup = bone[field] ?? 0;
    if (typeof setup !== 'number' || !Number.isFinite(setup) || setup < c.from || setup > c.max) return { dials: [], poses: [], reason: `turn dial "${c.bone}" has no finite in-range setup value` };
    dials.push({ bone: c.bone, field, min: c.from, max: c.max, setup });
  }
  if (bones.some(b => b.name === TURN_BONE) && !dials.some(d => d.bone === TURN_BONE)) return { dials: [], poses: [], reason: `legacy dial "${TURN_BONE}" has no declared finite range; no x range is invented` };
  if (dials.length === 0) return { dials, poses: [], reason: 'no declared turn dial; turn is SKIP, never a pass' };
  const poses: BehindSeamsTurnPose[] = [], seen = new Set<string>();
  const add = (values: Record<string, number>): void => {
    const key = JSON.stringify(values);
    if (!seen.has(key)) { seen.add(key); poses.push({ name: dials.map(d => `${d.bone}=${values[d.bone]}`).join(','), values }); }
  };
  const setup = Object.fromEntries(dials.map(d => [d.bone, d.setup]));
  for (const dial of dials) for (const value of [dial.min, dial.max]) add({ ...setup, [dial.bone]: value });
  const corners = (index: number, values: Record<string, number>): void => {
    if (index === dials.length) { add(values); return; }
    const dial = dials[index];
    for (const value of [dial.min, dial.max]) corners(index + 1, { ...values, [dial.bone]: value });
  };
  corners(0, {});
  return { dials, poses };
}

/** One gated copy can carry every selected pose. Motion keys are offsets from
 * setup, so convert planned absolute locals to the public timeline schema. */
export function behindTurnAnimations(rig: Record<string, unknown>): Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number; v: number[] }> }> }> {
  const plan = behindTurnPlan(rig);
  return Object.fromEntries(plan.poses.map(pose => [behindTurnAnimationName(pose.name), {
    duration: 0,
    tracks: plan.dials.map(d => ({ bone: d.bone, property: d.field === 'rotation' ? 'rotate' : d.field === 'x' ? 'translatex' : 'translatey',
      keys: [{ t: 0, v: [pose.values[d.bone] - d.setup] }] })),
  }]));
}
/** Injective safe encoding of the pose name, including every UTF-16 code unit;
 * no index, truncation or per-pose digest can hide a sample identity. */
export function behindTurnAnimationName(name: string): string {
  return `_behind_seams_turn_${name.split('').map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}`;
}

/** Read the throwaway gated copy through the same public facade as idle.
 * No skeleton, model, setup or poser implementation is changed here. */
export function sampleBehindTurn(api: typeof import('@rig-c/core/render-shared'), input: BehindSeamsInput,
  accepted: ReturnType<typeof api.loadCandidate>, acceptedSetup: Frame | null, acceptedPoser: string,
  sourceProblems: (rig: Record<string, unknown>, frames: readonly Frame[]) => string[]): BehindSeamsTurnInput {
  const plan = behindTurnPlan(input.rig);
  const empty: BehindSeamsTurnInput = { poses: plan.poses, frames: [], setup: null, rest: [], stock: null };
  if (plan.reason !== undefined) return { ...empty, reason: plan.reason };
  try {
    empty.sourceSkeletonSha256 = createHash('sha256').update(readFileSync(join(input.build, 'skeleton.json'))).digest('hex');
    if (input.turnBuild?.reason !== undefined) throw new Error(input.turnBuild.reason);
    const build = input.turnBuild?.build;
    if (build === undefined) throw new Error('gated turn animation copy is unavailable');
    const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
    const atlasText = readFileSync(atlas, 'utf8');
    if (atlasText !== readFileSync(join(input.build, 'skeleton.atlas'), 'utf8')) throw new Error('turn copy atlas text differs from accepted build');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText, atlasDir: build, label: 'behind seams turn samples' }, { skeleton, atlas }, undefined);
    if (candidate.pages.size !== accepted.pages.size || [...accepted.pages].some(([name, page]) => {
      const other = candidate.pages.get(name);
      return other === undefined || other.width !== page.width || other.height !== page.height || !Buffer.from(other.data).equals(Buffer.from(page.data));
    })) throw new Error('turn copy decoded atlas pages differ from accepted build');
    const observed = api.throughPoser(candidate.choice, poser => {
      const opts = { geometry: true, texture: true };
      const setup = api.sampleSetupPose(poser, opts)[0] ?? null;
      if (setup === null || JSON.stringify(setup) !== JSON.stringify(acceptedSetup)) throw new Error('turn copy setup geometry differs from accepted build');
      const poses: BehindSeamsTurnPose[] = [];
      const frames = plan.poses.map((pose, index) => {
        const name = behindTurnAnimationName(pose.name);
        const samples = api.sampleAnimation(poser, name, input.fps, { ...opts, channels: true });
        if (samples.length !== 1 || samples[0].time !== 0) throw new Error(`turn ${pose.name}: animation "${name}" does not supply exactly one t=0 sample`);
        const frame = samples[0];
        if (frame.channelError !== undefined || frame.channels === undefined) throw new Error(`turn ${pose.name}: dial channels unavailable`);
        const observed_values: Record<string, number> = {}, slider_times: Record<string, number> = {};
        for (const dial of plan.dials) {
          const property = dial.field === 'rotation' ? 'rotate' : `translate.${dial.field}`;
          const local = frame.channels.filter(c => JSON.stringify(c.path) === JSON.stringify(['bone', dial.bone, property]));
          const want = pose.values[dial.bone];
          // The compiler stores float32 keys; compare at that declared precision.
          if (local.length !== 1 || !Number.isFinite(local[0].value) || Math.fround(local[0].value) !== Math.fround(want)) throw new Error(`turn ${pose.name}: dial "${dial.bone}" did not reach planned local ${want}`);
          observed_values[dial.bone] = local[0].value;
          const slider = (Array.isArray(input.rig.constraints) ? input.rig.constraints : []).filter(record).find(c => c.type === 'slider' && c.bone === dial.bone);
          const times = frame.channels.filter(c => JSON.stringify(c.path) === JSON.stringify(['slider', slider?.name, 'mapped-time']));
          if (times.length !== 1 || !Number.isFinite(times[0].value)) throw new Error(`turn ${pose.name}: slider on "${dial.bone}" has no finite mapped-time observation`);
          slider_times[String(slider!.name)] = times[0].value;
        }
        poses.push({ ...pose, observed_values, slider_times });
        return { ...frame, index, time: 0 };
      });
      const rest = poser.rest(undefined, [setup.attachments ?? [], ...frames.map(f => f.attachments ?? [])]);
      return { poses, frames, setup, rest };
    });
    if (observed.poser !== acceptedPoser) throw new Error(`turn copy poser "${observed.poser}" differs from accepted "${acceptedPoser}"`);
    const { poses, frames, setup, rest } = observed.value;
    const sources = sourceProblems(input.rig, [setup, ...frames]);
    if (sources.length > 0) throw new Error(sources.join('; '));
    const pairs = input.pairs.filter(p => p.unread === undefined);
    const stock = seamsOf(pairs, rest, frames.map(f => ({ ...f, attachments: f.attachments ?? [] })), candidate.pages, {},
      { cells: setupCellReader(() => setup.pieces, candidate.pages) }).map((read, i) => ({ pair: pairs[i].pair,
        frames: frames.length, drawn: read.drawn, banded: read.banded,
        gapCovered: read.gapCovered.frames.map(hit => ({ index: hit.index, time: hit.time, cell: hit.cell, cells: hit.cells ?? [] })) }));
    return { poses, frames, setup, rest, stock, sourceSkeletonSha256: empty.sourceSkeletonSha256, poser: observed.poser };
  } catch (e) { return { ...empty, reason: `official turn copy unread: ${e instanceof Error ? e.message : String(e)}` }; }
}
