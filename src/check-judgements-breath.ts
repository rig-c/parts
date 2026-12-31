import type { PartRecord } from './parts.ts';
import {
  BREATH_FEET_MAX_CEILING, BREATH_TORSO_MEAN_FLOOR, type BreathPairRender, type Isolate, type ReadingSkip,
  type TorsoBreath, breathForwardedBlock, breathPairProblem, quoteParts, tagWords,
} from './check-idle.ts';
import type { FullInputs } from './check-inputs.ts';
import { round3 } from './check-motion.ts';
import type { JudgementLine } from './check.ts';
import { type Problem, refuseIfAny } from './errors.ts';

type Dependencies = {
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS;
  TORSO_TAGS: typeof import('./instruments.ts').TORSO_TAGS;
} & Pick<typeof import('./instruments.ts'), 'boxLabel' | 'breathHeat' | 'frameBox' | 'heatField' | 'partsTagged' | 'regionHeat'>
  & Pick<ReturnType<typeof import('./check-judgements-manifest.ts').bindManifestLines>, 'plantedFeet'>;

/** Measure torso and foot motion from the paired breath renders. */
export function bindBreath({ FEET_TAGS, TORSO_TAGS, boxLabel, breathHeat, frameBox, heatField, partsTagged, regionHeat, plantedFeet }: Dependencies) {
  /**
   * (1) The torso moves while the feet do not: each rendered alone, heat over
   * its own box. The feet are the `footwear` parts less those the scene file
   * declares `not_planted` (issue #231); a declaration is the line's first
   * figure, `declared_not_planted`, so the line never reads as though the feet
   * it names were held still. With every foot declared, the torso is measured
   * and the feet figures are an empty list and null.
   *
   * Issue #323: the two halves are read apart. With no `topwear` part the feet
   * half is still measured, and with no `footwear` part the torso half is; the
   * half that was measured decides the line, and the line says so first —
   * `halves_measured` `1 of 2`, then each half's own status, the unmeasured one
   * `SKIP` with its reason — so a half nobody read never passes by being silent.
   * With neither, the line is the SKIP it was. A run that measured both halves
   * writes the keys it always wrote.
   *
   * Issue #411: the torso half reads the breath alone ({@link torsoBreath}):
   * `torso_heat_mean` is the heat the breath makes, the idle rendered with and
   * without its breath tracks, on the same box and against the same floor.
   * Until #411 it was the whole idle's heat over the box, so a keyed cloth swing
   * or a physics response to the world inside the torso's box passed the bar
   * for a torso that did not breathe.
   */
  function breathLine(
    inp: FullInputs,
    isolated: Isolate,
    pair: BreathPairRender,
    problems: Problem[],
    notPlanted: readonly string[],
    skipped: ReadingSkip<'BREATH_VISIBLE'>,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const torso = partsTagged(inp.parts, TORSO_TAGS);
    const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
    const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
    const noTorso = `no part comes from a See-through ${tagWords(TORSO_TAGS)} layer, so there is no torso to see breathe`;
    const noFeet = `no part comes from a See-through ${tagWords(FEET_TAGS)} layer, so there are no feet to hold still`;
    // Issue #323: a figure without one of the two halves still has the other read; with neither, the SKIP it always was.
    if (torso.length === 0 && feet.length === 0) {
      const declaredWords = declared.map((n) => {
        const srcBuild = forwardedNotPlanted?.[n];
        return srcBuild !== undefined ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)` : `"${n}"`;
      });
      const got = skipped(`${noTorso}${declaredWords.length === 0 ? '' : `; ${declaredWords.join(', ')} declared not planted`}`, 'no-eligible-region');
      return Object.keys(fwdBlock).length === 0
        ? got
        : { ...got, ...(declared.length === 0 ? {} : { declared_not_planted: declared }), ...fwdBlock };
    }
    if (torso.length === 0) return oneHalf(inp, isolated, pair, problems, 'feet', feet, noTorso, declared, skipped, forwardedNotPlanted);
    if (allFeet.length === 0) return oneHalf(inp, isolated, pair, problems, 'torso', torso, noFeet, [], skipped, forwardedNotPlanted);
    const H = inp.parts.rig_size[1];
    const tr = torsoBreath(inp, torso, pair);
    const fs = feet.length === 0 ? null : isolated('feet', feet);
    const fb = fs === null ? null : frameBox(feet, H, inp.stage, fs.viewport);
    if ('skip' in tr || (fs !== null && fb === null)) return skipped(`the ${'skip' in tr ? 'torso' : 'feet'} box falls outside the idle frame`, 'no-reading');
    const fh = fs === null || fb === null ? null : regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, fb);
    const mean = tr.mean;
    const ok = mean >= BREATH_TORSO_MEAN_FLOOR && (fh === null || fh.max <= BREATH_FEET_MAX_CEILING);
    if (mean < BREATH_TORSO_MEAN_FLOOR) problems.push(torsoProblem(torso, tr, ''));
    if (fh !== null && fb !== null && fh.max > BREATH_FEET_MAX_CEILING) {
      problems.push({
        code: 'CHECK_BREATH_VISIBLE',
        object: `feet ${quoteParts(feet)} rendered alone, frame box ${boxLabel(fb)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}`,
        detail: `heat max ${fh.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
      });
    }
    return {
      status: ok ? 'PASS' : 'FAIL',
      ...(declared.length === 0 ? {} : { declared_not_planted: declared }),
      ...fwdBlock,
      torso_parts: torso.map((p) => p.name),
      torso_heat_mean: mean,
      torso_floor: BREATH_TORSO_MEAN_FLOOR,
      feet_parts: feet.map((p) => p.name),
      feet_heat_max: fh === null ? null : fh.max,
      feet_ceiling: BREATH_FEET_MAX_CEILING,
    };
  }

  /**
   * `BREATH_VISIBLE` with one half to read (issue #323): the torso with no
   * `footwear` part, or the feet with no `topwear` part. The half read decides
   * the line by the bar it always had, its figures under the names they always
   * had; the other half is `SKIP` with `reason`, and the line's first figure,
   * `halves_measured`, says `1 of 2` — after `declared_not_planted` when the scene
   * file declares some of the feet read (issue #231), which stays the first.
   */
  function oneHalf(
    inp: FullInputs,
    isolated: Isolate,
    pair: BreathPairRender,
    problems: Problem[],
    half: 'torso' | 'feet',
    ps: readonly PartRecord[],
    reason: string,
    declared: readonly string[],
    skipped: ReadingSkip<'BREATH_VISIBLE'>,
    forwardedNotPlanted?: Readonly<Record<string, string>>,
  ): JudgementLine {
    const H = inp.parts.rig_size[1];
    const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
    if (half === 'torso') {
      // Issue #411: the torso half is the breath alone.
      const tr = torsoBreath(inp, ps, pair);
      if ('skip' in tr) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
      const mean = tr.mean;
      const ok = mean >= BREATH_TORSO_MEAN_FLOOR;
      if (!ok) problems.push(torsoProblem(ps, tr, `; the feet half not measured: ${reason}`));
      return {
        status: ok ? 'PASS' : 'FAIL',
        halves_measured: '1 of 2',
        torso_status: ok ? 'PASS' : 'FAIL',
        torso_parts: ps.map((p) => p.name),
        torso_heat_mean: mean,
        torso_floor: BREATH_TORSO_MEAN_FLOOR,
        feet_status: 'SKIP',
        feet_reason: reason,
      };
    }
    const fs = isolated(half, ps);
    const box = frameBox(ps, H, inp.stage, fs.viewport);
    if (box === null) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
    const heat = regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, box);
    const ok = heat.max <= BREATH_FEET_MAX_CEILING;
    if (!ok) {
      problems.push({
        code: 'CHECK_BREATH_VISIBLE',
        object: `feet ${quoteParts(ps)} rendered alone, frame box ${boxLabel(box)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}; the torso half not measured: ${reason}`,
        detail: `heat max ${heat.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
      });
    }
    return {
      status: ok ? 'PASS' : 'FAIL',
      ...(declared.length === 0 ? {} : { declared_not_planted: [...declared] }),
      ...fwdBlock,
      halves_measured: '1 of 2',
      torso_status: 'SKIP',
      torso_reason: reason,
      feet_status: ok ? 'PASS' : 'FAIL',
      feet_parts: ps.map((p) => p.name),
      feet_heat_max: heat.max,
      feet_ceiling: BREATH_FEET_MAX_CEILING,
    };
  }

  /**
   * `BREATH_VISIBLE`'s torso half (issue #411): the breath alone. The breath
   * bones are every bone an idle track translates, and the breath tracks every
   * idle track that translates or scales one of them ({@link breathTracks}).
   * The torso is rendered alone, idle at its rate and size, from one throwaway
   * build carrying every animation of the rig and, beside them, the idle with
   * its breath tracks held at rest ({@link heldTrack}: the bone as it stands
   * without them, the idle still keyed to its end) — so both renders share a
   * grid. Per pixel, the largest
   * |(with_t - with_0) - (without_t - without_0)| over the frames and the RGB
   * channels ({@link breathHeat}), meaned over the torso's frame box. Motion that
   * is not the breath's — a keyed cloth swing, physics answering the world, a
   * head turn — is in both renders and cancels; physics the breath sets moving
   * is counted. The whole idle's heat over the same box, the reading until #411,
   * is carried for the refusal's sentence only.
   *
   * With no breath track the figure is 0, by the definition (the idle with and
   * without its breath is one idle), and the bar fails naming why: a torso with
   * no breath is what the bar exists to find, so it is not a SKIP; nothing is
   * rendered.
   */
  function torsoBreath(inp: FullInputs, ps: readonly PartRecord[], pair: BreathPairRender): TorsoBreath {
    const got = pair(ps);
    if (got === null) return { none: 'no idle track translates a bone, so the rig has no breath to read (the breath bones are every bone an idle track translates); whatever else the idle moves is not counted', mean: 0 };
    const grid = breathPairProblem(got);
    if (grid !== null) refuseIfAny([grid]);
    const box = frameBox(ps, inp.parts.rig_size[1], inp.stage, got.with.viewport);
    if (box === null) return { skip: true };
    const width = got.with.viewport.pixelWidth;
    const withFrames = got.with.frames.map((f) => f.image);
    const mean = round3(regionHeat(breathHeat(withFrames, got.without.frames.map((f) => f.image)), width, box).mean);
    const whole = round3(regionHeat(heatField(withFrames), width, box).mean);
    return { box, mean, whole, tracks: got.tracks };
  }

  /** The torso half's refusal (issue #411): the breath's figure, the tracks it was read from, and the whole idle's beside it. */
  function torsoProblem(ps: readonly PartRecord[], tr: Exclude<TorsoBreath, { skip: true }>, tail: string): Problem {
    if ('none' in tr) {
      return { code: 'CHECK_BREATH_VISIBLE', object: `torso ${quoteParts(ps)}${tail}`, detail: `breath heat mean 0/255: ${tr.none}; >= ${BREATH_TORSO_MEAN_FLOOR} is required — key the chest's breath (a translate track on the bone the torso is weighted to)` };
    }
    return {
      code: 'CHECK_BREATH_VISIBLE',
      object: `torso ${quoteParts(ps)} rendered alone, frame box ${boxLabel(tr.box)}${tail}`,
      detail: `breath heat mean ${tr.mean}/255 over the idle — the idle with and without its breath tracks (${tr.tracks.join(', ')}), on one grid; the whole idle reads ${tr.whole} over the box, and what is not the breath's is not counted; >= ${BREATH_TORSO_MEAN_FLOOR} is required — the chest's breath track moves too little, or the torso is not weighted to the bone it keys`,
    };
  }

  return { breathLine };
}
