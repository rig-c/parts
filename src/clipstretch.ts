import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AttachmentRest, Frame } from '@rig-c/core/render-shared';
import { gateThroughRigc, type Log } from './build.ts';
import {
  DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, edgeBonesText, measureTextureStretch, officialRenderer, readSliderStretch, rigcRanClause,
  sliderStretchBindings, sliderStretchLine, TEXTURE_STRETCH_CEILING, type RigcRunner, type SliderStretchProvider,
} from './check.ts';
import { failLine, PartsError } from './errors.ts';
import { IDLE_FPS } from './motion.ts';
import { rigJsonText } from './rig.ts';
import { readSceneForClipStretch } from './scene.ts';

const CODE = 'CHECK_CLIP_STRETCH';

/** Read one take using the same Parts metric as CHECK_TEXTURE_STRETCH. */
export function clipStretchReading(
  take: string,
  rest: readonly AttachmentRest[],
  frames: readonly Frame[],
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  log: Log,
): boolean {
  const meshes = rest.filter(mesh => mesh.kind === 'mesh');
  const poses = frames.map(({ index, attachments }) => {
    if (attachments === undefined) throw new PartsError([{ code: CODE, object: take, detail: `frame ${index} has no attachment geometry` }]);
    return { index, attachments };
  });
  const figures = measureTextureStretch(meshes, poses);
  type Peak = NonNullable<(typeof figures)[number]['peak']>;
  let worst: (Peak & { mesh: (typeof figures)[number]['mesh'] }) | undefined;
  let failed = false;
  for (const { mesh, peak } of figures) {
    const first = mesh.degenerate[0];
    if (first !== undefined) {
      failed = true;
      log(failLine({ code: CODE, object: take,
        detail: `mesh ${JSON.stringify(mesh.slot)} attachment ${JSON.stringify(mesh.attachment)} has ${mesh.degenerate.length} rest edge(s) of length 0. First is triangle ${first.triangle}, edge ${first.edge.join('-')}, with no stretch ratio` }));
    }
    if (peak === null) continue;
    if (worst === undefined || peak.raw > worst.raw) worst = { ...peak, mesh };
    if (peak.exceeds) failed = true;
  }
  if (worst === undefined) {
    if (!failed) log(`  SKIP  ${CODE}: ${take} — no sampled frame shows a measurable mesh triangle edge`);
    return false;
  }
  const { at, raw, rounded, mesh } = worst;
  const time = frames.find(frame => frame.index === at.frame)!.time;
  const detail = `peak ${raw.toFixed(6)}x (gate ${rounded.toFixed(3)}x, limit ${TEXTURE_STRETCH_CEILING}x), ${frames.length} frame${frames.length === 1 ? '' : 's'} at ${IDLE_FPS} fps, ` +
    `mesh ${JSON.stringify(mesh.slot)} attachment ${JSON.stringify(mesh.attachment)}, triangle ${at.triangle} (vertices ${at.vertices.join(' ')}), ` +
    `edge ${at.edge.join('-')}, frame ${at.frame} at ${time.toFixed(6)} s; ${edgeBonesText(rig, motion, mesh.slot, mesh.attachment, at.edge)}`;
  log(failed ? failLine({ code: CODE, object: take, detail }) : `  PASS  ${CODE}: ${take} — ${detail}`);
  return !failed;
}

/** Compose in scratch, gate once, then sample each retained take without rasterizing or emitting a report. */
export function checkClipStretch(scene: string, scratch: string, rigc: RigcRunner, log: Log, provide?: SliderStretchProvider): boolean {
  const mode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE };
  const { rig, motion, images, explicitlyPlayed } = readSceneForClipStretch(scene, mode);
  const bindings = sliderStretchBindings({ ...rig });
  const sliderClips = new Set(bindings.map(binding => binding.clip));
  let passed = true;
  const [gate] = gateThroughRigc(images, [['rig.json', rigJsonText(rig)], ['motion.json', rigJsonText(motion)]], rigc, scratch, mode, build => {
    const api = officialRenderer();
    const skeleton = join(build, 'skeleton.json');
    const atlas = join(build, 'skeleton.atlas');
    const sceneObject = `scene ${JSON.stringify(scene)}`;
    let object = sceneObject;
    try {
      const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: sceneObject }, { skeleton, atlas }, undefined);
      const sides = Object.keys(motion.animations).filter(name =>
        name !== 'idle' && (!sliderClips.has(name) || explicitlyPlayed.has(name)));
      for (const name of [...sides, 'idle']) {
        object = `${name === 'idle' ? 'declared idle' : 'side clip'} ${JSON.stringify(name)}`;
        const { value } = api.throughPoser(candidate.choice, poser => {
          if (!poser.animations.some(animation => animation.name === name)) {
            return { passed: false, lines: [`  SKIP  ${CODE}: ${object} — the gated model retained no animation by that name`] };
          }
          const setup = api.sampleSetupPose(poser, { geometry: true })[0];
          const frames = api.sampleAnimation(poser, name, IDLE_FPS, { geometry: true });
          const rest = poser.rest(undefined, [setup, ...frames].map(frame => frame.attachments ?? []));
          const lines: string[] = [];
          const passed = clipStretchReading(object, rest, frames, { ...rig }, { ...motion }, line => lines.push(line));
          return { passed, lines };
        });
        for (const line of value.lines) log(line);
        if (!value.passed) passed = false;
      }
      for (const row of readSliderStretch(build, bindings, provide)?.rows ?? []) {
        log(sliderStretchLine(row));
        if (row.status === 'FAIL') passed = false;
      }
    } catch (err) {
      if (!(err instanceof api.CandidateAtlasError || err instanceof api.CandidatePairError || err instanceof api.CoreInputError ||
        err instanceof api.PoserChoiceError || err instanceof api.SpineRuntimeError)) throw err;
      throw new PartsError([{ code: CODE, object, detail: err.message }]);
    }
  });
  if (gate.status !== 0) throw new PartsError([{ code: CODE, object: `scene ${JSON.stringify(scene)}`,
    detail: `rigc ${gate.label} exited ${gate.status}${rigcRanClause(gate)}${gate.lines.length === 0 ? '' : `: ${gate.lines.map(line => line.trim()).join(' | ')}`}` }]);
  return passed;
}
