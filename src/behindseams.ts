import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Plate } from '@rig-c/core/plate';
import type { AttachmentRest, Frame } from '@rig-c/core/render-shared';
import { checkRow } from './checkrow.ts';
import { seamSourceAttachment } from './check.ts';
import type { Problem } from './errors.ts';
import { behindSeamsProblems, record } from './behindseams-declaration.ts';
import { measureBehindSeamFrames } from './behindseams-measure.ts';
import { stockOf } from './behindseams-stock.ts';
import { behindTurnPlan, sampleBehindTurn } from './behindseams-turn.ts';
import {
  BEHIND_SEAM_LINE,
  UNDECLARED_BEHIND_SEAM_REASON,
  BEHIND_SEAM_UNMEASURED_CODE,
  type BehindSeams,
  type BehindSeamsStockPair,
  type BehindSeamsFramesInput,
  type BehindSeamsMeasured,
  type BehindSeamsInput,
} from './behindseams-types.ts';

export * from './behindseams-types.ts';
export { BEHIND_SAMPLE_CAP, standingWorse, WorstStanding, evenlySpaced, ambiguousOwnerReason } from './behindseams-frame.ts';
export { behindSeamsProblems } from './behindseams-declaration.ts';
export { measureBehindSeamFrames } from './behindseams-measure.ts';
export { behindTurnPlan, behindTurnAnimations, behindTurnAnimationName } from './behindseams-turn.ts';

function sourceProblems(rig: Record<string, unknown>, frames: readonly Frame[]): string[] {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(record);
  const reasons = new Set<string>();
  const seen = new Set<string>();
  for (const frame of frames) for (const piece of frame.pieces) {
    const matches = slots.filter(s => s.name === piece.slot);
    if (matches.length !== 1) { reasons.add(`slot "${piece.slot}" has no unique rig source/order declaration`); continue; }
    if (matches[0].blend !== undefined && matches[0].blend !== 'normal') { reasons.add(`slot "${piece.slot}" uses unsupported blend ${JSON.stringify(matches[0].blend)}; source-over contribution is unmeasured`); continue; }
    const attached = frame.attachments?.filter(a => a.slot === piece.slot) ?? [];
    if (attached.length !== 1 || piece.texture === undefined || piece.texture.artUvs.length !== piece.uvs.length) { reasons.add(`slot "${piece.slot}" has unavailable whole attachment/art-UV source evidence`); continue; }
    const key = JSON.stringify([piece.slot, attached[0].attachment]);
    if (seen.has(key)) continue;
    seen.add(key);
    try { seamSourceAttachment(rig, piece.slot, attached[0].attachment); }
    catch (e) { reasons.add(`slot "${piece.slot}" attachment "${attached[0].attachment}" source unread: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return [...reasons];
}

/** Production reader. It neither builds nor emits files, and never substitutes
 * its own seam algorithm for the full stock gapCovered result. */
export function measureBehindSeams(api: typeof import('@rig-c/core/render-shared'), input: BehindSeamsInput, declared: BehindSeams, problems: Problem[]): BehindSeamsMeasured {
  const empty: BehindSeamsFramesInput = { pairs: input.pairs, setup: null, idle: [], rest: [], pages: new Map(), stock: null, fps: input.fps };
  if (behindSeamsProblems(declared, 'requirements.behind_seams').length > 0) return measureBehindSeamFrames(api, empty, declared, problems);
  const active = declared.threshold !== undefined || declared.pairs?.some(p => p.threshold !== undefined) === true;
  if (!active) {
    if (declared.turn === true) {
      const plan = behindTurnPlan(input.rig);
      empty.turn = { poses: plan.poses, frames: [], setup: null, rest: [], stock: null,
        reason: plan.reason ?? 'no authored threshold T; turn samples are not measured, never a pass' };
    }
    return measureBehindSeamFrames(api, empty, declared, problems);
  }
  const fail = (reason: string): BehindSeamsMeasured => {
    const line = measureBehindSeamFrames(api, empty, declared, problems);
    line.status = 'FAIL';
    line.unmeasured.push({ ...checkRow('BEHIND_PART_SEAMS.unmeasured', 'rig', true, []), pair: null, frame: 'render/source', reason: `HOLE: ${reason}` });
    problems.push({ code: BEHIND_SEAM_UNMEASURED_CODE, object: BEHIND_SEAM_LINE, detail: `HOLE: ${reason}; required setup and idle cannot pass unmeasured` });
    return line;
  };
  if (input.unsupported !== undefined) return fail(input.unsupported);
  let candidate: ReturnType<typeof api.loadCandidate>;
  let sampled: { setup: Frame | null; idle: Frame[]; rest: AttachmentRest[] };
  let acceptedPoser: string;
  try {
    const skeleton = join(input.build, 'skeleton.json'), atlas = join(input.build, 'skeleton.atlas');
    candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: input.build, label: 'behind-part seams' }, { skeleton, atlas }, undefined);
    const observed = api.throughPoser(candidate.choice, p => {
      const opts = { geometry: true, texture: true };
      const setup = api.sampleSetupPose(p, opts)[0] ?? null;
      const idle = p.animations.some(a => a.name === 'idle') ? api.sampleAnimation(p, 'idle', input.fps, opts) : [];
      const rest = p.rest(undefined, [...(setup?.attachments === undefined ? [] : [setup.attachments]), ...idle.map(f => f.attachments ?? [])]);
      return { setup, idle, rest };
    });
    sampled = observed.value;
    acceptedPoser = observed.poser;
    const sources = sourceProblems(input.rig, [...(sampled.setup === null ? [] : [sampled.setup]), ...sampled.idle]);
    if (sources.length > 0) return fail(sources.join('; '));
  } catch (e) { return fail(`official renderer/source unavailable: ${e instanceof Error ? e.message : String(e)}`); }
  let stock: BehindSeamsStockPair[] | null = null, stockError: string | null = null;
  try {
    if (input.stockDir === null || sampled.setup === null) throw new Error('existing full stock seam render/setup is unavailable');
    stock = stockOf(input.stockDir, input.pairs.filter(p => p.unread === undefined), input.fps, sampled.setup, sampled.idle, sampled.rest);
  } catch (e) { stockError = e instanceof Error ? e.message : String(e); }
  const pages = new Map(candidate.pages);
  let recomposite: Frame | null = null;
  if (input.recomposite !== undefined && input.recomposite !== null) {
    const { stage, raster } = input.recomposite;
    if (raster.width !== stage.width || raster.height !== stage.height) {
      return fail(`parts.json rig_size (${raster.width}x${raster.height}) differs from rig stage (${stage.width}x${stage.height}); setup standing does not resample the parts' recomposite`);
    }
    const page = new Plate(raster.width, raster.height);
    page.data.set(raster.data);
    const pageName = 'behind-seams:recomposite';
    pages.set(pageName, page);
    const wx0 = stage.x, wx1 = stage.x + stage.width, wy0 = stage.y, wy1 = stage.y + stage.height;
    recomposite = { index: 0, time: 0, pieces: [{ kind: 'region', slot: 'recomposite', page: pageName, tint: [1, 1, 1, 1],
      world: [wx1, wy1, wx0, wy1, wx0, wy0, wx1, wy0], uvs: [1, 0, 0, 0, 0, 1, 1, 1] }] };
  }
  const line = measureBehindSeamFrames(api, { ...sampled, pairs: input.pairs, pages, stock, fps: input.fps,
    recomposite,
    ...(declared.turn === true ? { turn: sampleBehindTurn(api, input, candidate, sampled.setup, acceptedPoser, sourceProblems) } : {}) }, declared, problems);
  if (stockError !== null) {
    line.status = 'FAIL';
    line.unmeasured.push({ ...checkRow('BEHIND_PART_SEAMS.unmeasured', 'rig', true, []), pair: null, frame: 'stock render', reason: `HOLE: ${stockError}` });
    problems.push({ code: BEHIND_SEAM_UNMEASURED_CODE, object: 'stock full seam render', detail: `HOLE: ${stockError}; unavailable stock coverage cannot become zero motion-opened cells` });
  }
  return line;
}

/** Null has no JSON/tally effect, but its console declaration is always honest. */
export function behindSeamLines(line: BehindSeamsMeasured | null): string[] {
  if (line === null) return [`${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`];
  return [
    `${BEHIND_SEAM_LINE}: ${line.status} — ${line.pairs.length} selected pair(s), setup separately and every idle frame at ${line.fps} fps; ${line.limitations}`,
    ...line.pairs.flatMap(p => {
      const setup = p.setup;
      const summary = (kind: 'motion_opened' | 'standing'): string => {
        const r = p[kind], w = r.worst;
        if (r.reason !== undefined) {
          return `${BEHIND_SEAM_LINE}: pair "${p.pair}" ${kind} ${r.status} — ${r.reason}; threshold ${p.threshold === null ? 'undeclared' : p.threshold}, allowance ${p.allowance}`;
        }
        const support = kind === 'motion_opened' && p.motion_support !== undefined
          ? `; support ${p.motion_support}${r.lower_bound_frames === undefined ? '' : `, lower bound on ${r.lower_bound_frames} frame(s)`}` : '';
        return `${BEHIND_SEAM_LINE}: pair "${p.pair}" ${kind} ${r.status} — ${r.hit_frames}/${p.frames.length} idle hit frames, sampled/read/unmeasured ${p.sampled_frames ?? p.frames.length}/${p.read_frames ?? 0}/${p.unmeasured_frames ?? 0}, max_px ${r.max_px}, max_run ${r.max_run.frames} frames (${r.max_run.seconds} s), max_spatial_run_cells ${r.max_spatial_run_cells} (${r.max_spatial_run_world} world units), earliest worst ${w === null ? 'none' : `frame ${w.index} t ${w.time}, cell ${w.cell}, box [${w.box.join(', ')}]`}; threshold ${p.threshold === null ? 'undeclared' : p.threshold}, allowance ${p.allowance}${support}`;
      };
      const setupStanding = setup === null ? '' : setup.standing.reason !== undefined ? `${setup.standing.status} (${setup.standing.reason}), ${setup.standing.px} cells` : setup.standing.px > 0 && setup.standing.status === 'SKIP' ? `${setup.standing.px} cells` : `${setup.standing.status}, ${setup.standing.px} cells`;
      return [summary('motion_opened'), summary('standing'), `${BEHIND_SEAM_LINE}: pair "${p.pair}" setup ${setup === null ? 'SKIP — HOLE: setup not read' : `standing ${setupStanding}; motion_opened ${setup.motion_opened.status}, ${setup.motion_opened.px} cells; behind [${setup.behind_slots.join(', ')}]`}`];
    }),
    ...(line.turn === undefined ? [] : [
      `${BEHIND_SEAM_LINE}: turn ${line.turn.status} — ${line.turn.poses.length} preselected endpoint/corner pose(s); ${line.turn.limitations}`,
      ...line.turn.pairs.flatMap(p => p.frames.map(f => `${BEHIND_SEAM_LINE}: pair "${p.pair}" turn ${f.pose} — motion_opened ${f.motion_opened.status}, ${f.motion_opened.px} cells${f.motion_support === undefined ? '' : ` (support ${f.motion_support}${f.motion_opened.lower_bound_cells === undefined ? '' : `, lower bound: ${f.motion_opened.lower_bound_cells} uncounted`})`}; standing ${f.standing.reason !== undefined ? `${f.standing.status} (${f.standing.reason})` : f.standing.status}, ${f.standing.px} cells; threshold ${p.threshold}, allowance ${p.allowance}`)),
      ...line.turn.unmeasured.map(u => `${BEHIND_SEAM_LINE}: ${u.pair === null ? 'rig' : `pair "${u.pair}"`} ${u.frame} SKIP — ${u.reason}`),
    ]),
    ...line.unmeasured.map(u => {
      const target = u.pair === null ? 'rig' : `pair "${u.pair}"`;
      const pair = u.pair === null ? undefined : line.pairs.find(p => p.pair === u.pair);
      const frame = pair === undefined ? undefined : u.frame === 'setup' ? pair.setup ?? undefined : pair.frames.find(f => `idle frame ${f.index}` === u.frame);
      const corridors = frame?.standing.unread_corridors;
      if (frame !== undefined && frame.standing.px > 0 && corridors !== undefined && corridors.length > 0 && u.reason.includes('unread corridors')) {
        const status = frame.standing.status === 'FAIL' ? `FAIL, ${frame.standing.px} cells` : `${frame.standing.px} cells`;
        return `${BEHIND_SEAM_LINE}: ${target} ${u.frame} standing ${status} — unread corridors: ${corridors.length} (cells ${frame.standing.unread_cells ?? 0}); ${u.reason}`;
      }
      return `${BEHIND_SEAM_LINE}: ${target} ${u.frame} SKIP — ${u.reason}`;
    }),
  ];
}
