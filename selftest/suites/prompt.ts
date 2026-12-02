import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { type Generation, loadConfig } from '../../src/config.ts';
import { buildPrompts, checkGraph, fillSeeThrough, FRAMING, NEGATIVE_HEAD, paintingGraph, POSITIVE_HEAD, stripWords } from '../../src/graphs.ts';
import { isSkeletonName, SKELETONS } from '../../src/skeleton.ts';
import { counter, section, threw } from '../support.ts';

/** The reference's default pose words when generation.pose was absent — the planted mutant, private tail included. */
function referencePoseWords(skeleton: 'stand_sides' | 'stand_clasp'): string {
  return `${FRAMING}, ${SKELETONS[skeleton].words}, gentle smile, long robe to the ankles, feet visible, shoes`;
}

/** Every positive term that none of its named sources holds. Empty means each word is traceable to the config, the head or the skeleton. */
function untraceable(positive: string, g: Generation): string[] {
  const terms = (s: string): string[] => s.split(',').map((t) => t.trim()).filter((t) => t !== '');
  const pose = g.pose !== undefined ? g.pose : g.control !== undefined && isSkeletonName(g.control.skeleton) ? `${FRAMING}, ${SKELETONS[g.control.skeleton].words}` : '';
  const known = new Set([POSITIVE_HEAD, g.trigger, g.identity, g.costume, pose, g.style].flatMap(terms));
  return terms(positive).filter((t) => !known.has(t));
}

export function runPromptSuite(ROOT: string): number {
  section('prompt: the words and the graphs the ComfyUI adapter submits');
  const { say, bad } = counter();
  const s = stripWords('a, Symmetry, , b ,character sheet, symmetrical composition, c');
  say(
    'PW01_DUP_WORDS_ARE_STRIPPED_CASE_INSENSITIVELY_PER_TERM',
    s.text === 'a, b, c' && s.dropped.join('|') === 'Symmetry|character sheet|symmetrical composition' && stripWords('asymmetry').text === 'asymmetry',
    `"${s.text}", dropped ${s.dropped.join(' | ')}; "asymmetry" kept ("${stripWords('asymmetry').text}")`,
    'prompt-only batches drew two figures side by side in 21 of 24 images with these terms in; the match is per term, so a word containing one is kept',
  );

  const g: Generation = {
    checkpoint: 'base.safetensors',
    loras: [{ name: 'style.safetensors', strength: 0.6 }],
    trigger: '',
    identity: '1girl, solo, adult woman',
    sampler: { steps: 30, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal' },
    costume: 'grey coat, black boots',
    negative_extra: '2girls',
    style: 'anime illustration',
    negative_pose: 'cropped',
    latent: [832, 1216],
    seed: 1,
    control: { skeleton: 'stand_clasp', strength: 0.8, end_percent: 0.7 },
  };
  const p = buildPrompts(g);
  const want = `${POSITIVE_HEAD}, 1girl, solo, adult woman, grey coat, black boots, ${FRAMING}, ${SKELETONS.stand_clasp.words}, anime illustration`;
  const planted = stripWords([POSITIVE_HEAD, g.trigger, g.identity, g.costume, referencePoseWords('stand_clasp'), g.style].join(', ')).text;
  const promptInput = validationInput(ROOT);
  const examples = (promptInput === null ? [] : [['validation', loadConfig(join(promptInput, 'config.json')).generation] as readonly [string, Generation | undefined]]).filter((e): e is readonly [string, Generation] => e[1] !== undefined);
  const exampleHits = examples.flatMap(([k, eg]) => {
    const pos = buildPrompts(eg).positive;
    const cfgText = JSON.stringify(eg);
    return [...untraceable(pos, eg).map((t) => `${k}: "${t}"`), ...(pos.includes('long robe') && !cfgText.includes('long robe') ? [`${k}: long robe`] : [])];
  });
  const cleanOk = p.positive === want && !p.positive.includes('long robe') && untraceable(p.positive, g).length === 0 && p.poseFrom === 'the stand_clasp skeleton';
  const plantCaught = planted.includes('long robe') && untraceable(planted, g).length > 0;
  say(
    'PW02_WITHOUT_A_POSE_THE_POSE_WORDS_ARE_THE_SKELETONS_AND_NO_CAST_WORD_IS_EMITTED',
    cleanOk && plantCaught && exampleHits.length === 0,
    `positive = head, identity, costume, FRAMING, the stand_clasp words, style (${p.positive.length} chars, ${p.positive === want ? 'as assembled by hand' : `differs: ${p.positive}`}); ` +
      `no "long robe", 0 untraceable terms; the reference's default planted -> untraceable ${untraceable(planted, g).map((t) => `"${t}"`).join(', ')}; ` +
      `${examples.length} example config(s): ${exampleHits.length === 0 ? '0 untraceable terms' : exampleHits.join('; ')}`,
    "the reference appended one private cast's expression and costume words after the skeleton's; a word no config and no skeleton holds is a word the tool invented",
  );

  const posed = buildPrompts({ ...g, pose: 'standing, arms crossed' });
  say(
    'PW03_A_POSE_IN_THE_CONFIG_IS_THE_WHOLE_OF_THE_POSE_WORDS',
    posed.positive.includes('standing, arms crossed') && !posed.positive.includes(SKELETONS.stand_clasp.words) && !posed.positive.includes('head to toe') && posed.poseFrom === 'generation.pose',
    `pose "standing, arms crossed" with a stand_clasp control -> skeleton words ${posed.positive.includes(SKELETONS.stand_clasp.words) ? 'present' : 'absent'}, framing ${posed.positive.includes('head to toe') ? 'present' : 'absent'}`,
    'the skeleton is a fallback for the words and never an addition to what the config wrote',
  );

  const bare = buildPrompts({ ...g, negative_extra: '' });
  say(
    'PW04_THE_NEGATIVE_IS_HEAD_EXTRA_POSE_AND_AN_EMPTY_EXTRA_LEAVES_NO_GAP',
    p.negative === `${NEGATIVE_HEAD}, 2girls, cropped` && bare.negative === `${NEGATIVE_HEAD}, cropped` && NEGATIVE_HEAD.includes('child, loli, shota') && NEGATIVE_HEAD.includes('nsfw, nude'),
    `"...${p.negative.slice(-24)}"; with negative_extra "" -> "...${bare.negative.slice(-24)}"; the safety terms of the head are present`,
    "the reference's negative is NEG_HEAD + extra + ', ' + pose; the head's nudity and minor terms are a guard, not a cast",
  );

  const graph = paintingGraph(g, 9, p, 'pfx', 'skel.png');
  const ks = graph['3'].inputs;
  const wired =
    JSON.stringify(ks.positive) === '["32",0]' &&
    JSON.stringify(ks.negative) === '["32",1]' &&
    JSON.stringify(ks.model) === '["20",0]' &&
    ks.seed === 9 &&
    graph['20'].inputs.strength_clip === 0.6 &&
    graph['31'].inputs.control_net_name === 'controlnet-openpose-sdxl-1.0.safetensors' &&
    graph['30'].inputs.image === 'skel.png' &&
    graph['14'].inputs.scale_by === 0.5;
  const noControl = paintingGraph({ ...g, control: undefined, pose: 'standing' }, 9, p, 'pfx', null);
  say(
    'PW05_THE_PAINTING_GRAPH_CHAINS_LORAS_AND_CONTROL_INTO_THE_SAMPLER',
    wired && !('32' in noControl) && JSON.stringify(noControl['3'].inputs.positive) === '["6",0]',
    `KSampler positive ${JSON.stringify(ks.positive)}, negative ${JSON.stringify(ks.negative)}, model ${JSON.stringify(ks.model)}, seed ${ks.seed}; LoRA strength_clip ${graph['20'].inputs.strength_clip} (= strength when absent); without control the sampler reads node 6 directly`,
    "checkpoint -> LoRAs -> encoders -> ControlNetApplyAdvanced -> KSampler -> 4x-AnimeSharp -> 0.5 is the reference's graph; a link to the wrong node is a valid graph that ignores the control",
  );

  const template: unknown = JSON.parse(readFileSync(join(ROOT, 'workflows', 'seethrough.json'), 'utf8'));
  const params = { image: 'in.png', seed: 7, resolution: 512, steps: 3, quant: 'none' as const, offload: true, lama: false, prefix: 'run1' };
  const st = fillSeeThrough(template, params);
  const stray = threw(() => fillSeeThrough({ '1': { class_type: 'X', inputs: { a: '%NOBODY%' } } }, params));
  const filled =
    !JSON.stringify(st).includes('%') &&
    !('_comment' in st) &&
    st['10']?.class_type === 'JoinImageWithAlpha' &&
    JSON.stringify(st['10'].inputs) === '{"image":["1",0],"alpha":["1",1]}' &&
    JSON.stringify(st['3'].inputs.image) === '["10",0]' &&
    st['3'].inputs.seed === 7 &&
    st['3'].inputs.resolution === 512 &&
    st['2'].inputs.group_offload === true &&
    st['9'].inputs.filename_prefix === 'run1_preview_parts';
  say(
    'PW06_THE_SEETHROUGH_TEMPLATE_IS_FILLED_TYPED_AND_A_STRAY_PLACEHOLDER_IS_REFUSED',
    filled && stray !== null && stray.includes('%NOBODY%'),
    `${Object.keys(st).length} nodes, no "%" left, seed ${String(st['3'].inputs.seed)} (a number), offload ${String(st['2'].inputs.group_offload)}; a template holding %NOBODY% -> ${stray ?? 'nothing thrown'}`,
    'a placeholder sent unfilled is a string where the node wants an integer, which the box refuses only after the upload',
  );

  const info = {
    CheckpointLoaderSimple: { input: { required: { ckpt_name: [['base.safetensors']] } } },
    UpscaleModelLoader: { input: { required: { model_name: ['COMBO', { options: ['4x-AnimeSharp.pth'] }] } } },
    SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING'] }, hidden: { prompt: 'PROMPT' } } },
  };
  const probe = {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'base.safetensors' } },
    '12': { class_type: 'UpscaleModelLoader', inputs: { model_name: '4x-AnimeSharp.pth' } },
    '9': { class_type: 'SaveImage', inputs: { images: ['14', 0] as [string, number], filename_prefix: 'p' } },
  };
  const green = checkGraph(probe, info, 'box');
  const red = checkGraph(
    {
      ...probe,
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'other.safetensors' } },
      '12': { class_type: 'UpscaleModelLoader', inputs: { model_name: 'nope.pth' } },
      '9': { class_type: 'SaveImage', inputs: { images: ['14', 0] as [string, number], fps: 3 } },
      '40': { class_type: 'SeeThrough_SavePSD', inputs: {} },
    },
    info,
    'box',
  );
  const got = red.map((q) => q.code).sort().join(',');
  say(
    'PW07_A_GRAPH_IS_CHECKED_AGAINST_OBJECT_INFO_NODE_BY_NODE',
    green.length === 0 && got === 'COMFY_CHOICE_PRESENT,COMFY_CHOICE_PRESENT,COMFY_INPUT_KNOWN,COMFY_INPUT_SET,COMFY_NODE_PRESENT',
    `a matching graph -> ${green.length} problem(s); planted -> ${red.map((q) => `${q.code} ${q.object}`).join('; ')}`,
    'both enum spellings /object_info uses are read, hidden inputs are inputs, and a missing node class is named before anything is uploaded',
  );
  return bad();
}
