import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPECTED_PROPOSAL, FULL_LAYERS, HEAD_BOX, RESOLUTION, RIG_SCALE, SOURCE_SIDE, writeAssembleFixture, writeRun } from '../../fixtures/assemble_fixture.ts';
import { assemble, type AssembleInput, proposePlan } from '../../src/assemble.ts';
import type { PlanEntry } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import { implausibleRules, type Layer, layerFigures, type LayerSet, PLAUSIBLE_AREA_RATIO_MAX, PLAUSIBLE_BACKGROUND_MAX, PLAUSIBLE_BACKGROUND_TRANSLUCENT_MIN, PLAUSIBLE_JUDGED_AREA_RATIO, PLAUSIBLE_TRANSLUCENT_MAX, ruleSummary } from '../../src/layers.ts';
import { encodePngBytes, newRaster, type Raster } from '../../src/raster/index.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type FixtureInput = (dir: string, painting?: string) => Omit<AssembleInput, 'seamRule'>;
type PaintedLayer = (name: string, box: [number, number, number, number], fill: (i: number) => [number, number, number, number] | null, drawOrder?: number) => Layer;
type Refusals = (run: () => unknown) => PartsError | null;
type RunCli = (args: string[]) => { status: number; out: string };

/**
 * `--propose-plan`'s plausibility rules (`implausibleRules`, `src/layers.ts`).
 *
 * Derivation on the flat fixture (fixtures/assemble_fixture.ts): the full
 * run's six layers are disjoint rectangles — headwear 16 x 12 = 192, back hair
 * 6 x 22 = 132, bottomwear 14 x 24 = 336, topwear 20 x 30 = 600, footwear
 * 20 x 6 + 2 x 2 = 124, neck 3 x 3 = 9 — disjoint but for neck's column 4 over
 * rows 2..4 (3 px under headwear), so a planted layer's rest of the figure is
 * their union, 1,393 - 3 = 1,390 px, wherever it lies.
 */
function runPlausibilitySuite(
  fixtureInput: FixtureInput,
  paintedLayer: PaintedLayer,
  withLayer: (set: LayerSet, layer: Layer) => LayerSet,
  hazeLayer: (name: string, side: number, n: number) => Layer,
  refusals: Refusals,
  runCli: RunCli,
): number {
  section('plausibility: --propose-plan leaves out a translucent, background-coloured or oversized layer, by rule');
  const { say, bad } = counter();
  const dir = temp('plausible');
  try {
    // Counting: one 10 x 4 layer — row 0 opaque C, row 1 alpha 100 C, row 2
    // opaque white 245, row 3 alpha 5 (not opaque) — over a second 10 x 2
    // layer covering rows 0..1. Opaque 30; translucent 10 (row 1); background
    // 10 (row 2); rest = the other layer's 20.
    const probe: LayerSet = {
      form: 'wrapper',
      hidden: [],
      source: 'probe',
      canvas: { w: 10, h: 4 },
      layers: [
        paintedLayer('topwear', [0, 0, 10, 2], () => [100, 60, 40, 255]),
        paintedLayer('bottomwear', [0, 0, 10, 4], (i) => (i < 10 ? [100, 60, 40, 255] : i < 20 ? [100, 60, 40, 100] : i < 30 ? [245, 245, 245, 255] : [245, 245, 245, 5]), 1),
      ],
    };
    const [pt, pb] = layerFigures(probe);
    say(
      'PU01_THE_THREE_FIGURES_COUNT_WHAT_THEIR_DEFINITIONS_SAY',
      pb.opaquePx === 30 && pb.translucentPx === 10 && pb.backgroundPx === 10 && pb.restPx === 20 && pb.areaRatio === 1.5 && pt.restPx === 30 && pt.translucent === 0 && pt.areaRatio === 20 / 30,
      `bottomwear: opaque ${pb.opaquePx}, translucent ${pb.translucentPx}, background ${pb.backgroundPx}, rest ${pb.restPx}, area ${pb.areaRatio}; topwear: rest ${pt.restPx}, area ${pt.areaRatio?.toFixed(4)}`,
      'alpha 1..8 is not a pixel of the layer (See-through hazes whole canvases at that alpha), alpha below 128 is translucent, a min channel above 235 is the seam rule\'s near-white, and the rest of the figure is the OTHER layers\' union',
    );

    // Each bar, at the bar and one step past it: the smallest edit that crosses.
    // A 100-px layer beside a rest of `rest` px, with `t` translucent and `b` background pixels.
    const judge = (t: number, b: number, rest: number, n = 100): string[] => {
      const set: LayerSet = {
        form: 'wrapper',
        hidden: [],
        source: 'bars',
        canvas: { w: 100, h: 200 },
        layers: [
          paintedLayer('topwear', [0, 100, 100, 100], (i) => (i < rest ? [100, 60, 40, 255] : null)),
          paintedLayer('wings', [0, 0, 100, 100], (i) => (i >= n ? null : [i < b ? 245 : 100, i < b ? 245 : 60, i < b ? 245 : 40, i < t ? 100 : 255]), 1),
        ],
      };
      return implausibleRules(layerFigures(set)[1]);
    };
    const cases: Array<[string, string[], string[]]> = [
      ['50 translucent of 100 (at the bar)', judge(50, 0, 1000), []],
      ['51 translucent of 100', judge(51, 0, 1000), ['PLAN_LAYER_TRANSLUCENT']],
      ['51 translucent of 100 at 100/2001 of the rest (below the judged floor)', judge(51, 0, 2001), []],
      ['51 translucent of 100 at 100/2000 = 0.05 of the rest (on the floor)', judge(51, 0, 2000), ['PLAN_LAYER_TRANSLUCENT']],
      ['100 background, 25 translucent', judge(25, 100, 1000), []],
      ['100 background, 26 translucent', judge(26, 100, 1000), ['PLAN_LAYER_BACKGROUND']],
      ['50 background, 40 translucent', judge(40, 50, 1000), []],
      ['51 background, 40 translucent', judge(40, 51, 1000), ['PLAN_LAYER_BACKGROUND']],
      ['100 opaque background (a white garment)', judge(0, 100, 1000), []],
      ['100 px beside a rest of 25 (4x, at the bar)', judge(0, 0, 25), []],
      ['100 px beside a rest of 24', judge(0, 0, 24), ['PLAN_LAYER_OVERSIZED']],
    ];
    const wrong = cases.filter(([, got, want]) => got.join(',') !== want.join(','));
    say(
      'PU02_EACH_RULE_FIRES_ONE_STEP_PAST_ITS_BAR_AND_NOT_AT_IT',
      wrong.length === 0 && PLAUSIBLE_TRANSLUCENT_MAX === 0.5 && PLAUSIBLE_BACKGROUND_MAX === 0.5 && PLAUSIBLE_BACKGROUND_TRANSLUCENT_MIN === 0.25 && PLAUSIBLE_AREA_RATIO_MAX === 4 && PLAUSIBLE_JUDGED_AREA_RATIO === 0.05,
      wrong.length === 0 ? cases.map(([what, got]) => `${what} -> ${got.length === 0 ? 'kept' : got.join('+')}`).join('; ') : wrong.map(([what, got, want]) => `${what}: got ${got.join('+') || 'kept'}, wanted ${want.join('+') || 'kept'}`).join('; '),
      'a bar is a line: the control stands on it and one pixel past it, so a bar that moved, or a comparison that turned from > into >=, is named',
    );

    writeAssembleFixture(dir);
    const base = fixtureInput(dir);
    const g = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    // Issue #863: flat rectangles, independent of private art. Identity registration makes rig/run px equal.
    const fallbackGeometry = { sourceW: 64, sourceH: 64, resolution: 64, headBox: [0, 0, 64, 64] as [number, number, number, number], rigScale: 1 };
    const solid = (tag: string, box: [number, number, number, number], order: number): Layer => paintedLayer(tag, box, () => [100, 60, 40, 255], order);
    const fallbackFull: LayerSet = { form: 'wrapper', hidden: [], source: 'generated-full', canvas: { w: 64, h: 64 }, layers: [
      solid('back hair', [0, 0, 20, 20], 0), solid('topwear', [10, 30, 20, 20], 1),
      solid('face', [10, 10, 20, 20], 2), solid('front hair', [10, 0, 20, 10], 3),
    ] };
    // Face 4096 / mouth 256 = 16x, above the unchanged 4x guard; both hair tags are absent.
    const fallbackHead: LayerSet = { ...fallbackFull, source: 'generated-head', layers: [
      solid('face', [0, 0, 64, 64], 0), solid('mouth', [16, 16, 16, 16], 1),
    ] };
    const fallbackPlan = proposePlan(fallbackFull, fallbackHead, fallbackGeometry);
    const fallbackRows = fallbackPlan.plan.filter(([, , t]) => ['back hair', 'face', 'front hair'].includes(t));
    say('PU86301_MISSING_HAIR_AND_GUARD_REFUSED_FACE_FALL_BACK_IN_DRAW_ORDER',
      JSON.stringify(fallbackRows) === '[["hair_back","full","back hair"],["face","full","face"],["hair_front","full","front hair"]]' &&
      fallbackPlan.extend_below_crop.length === 0 &&
      ['back hair', 'face', 'front hair'].every(t => fallbackPlan.notes.some(n => n.startsWith(`${t}: head run `) && n.includes('-> full-run layer, drawn '))) &&
      layerFigures(fallbackHead).find(f => f.name === 'face')?.areaRatio === 16,
      `rows ${JSON.stringify(fallbackRows)}; notes ${fallbackPlan.notes.join(' | ')}`,
      'a head run losing its hair makes a valid full-run face disappear too; the candidate guards must still reject the 16x head face while selecting valid full-run parts');
    const suitableHead: LayerSet = { ...fallbackFull, source: 'generated-suitable-head', layers: fallbackFull.layers.filter(l => l.name !== 'topwear') };
    const suitable = proposePlan(fallbackFull, suitableHead, fallbackGeometry);
    say('PU86302_SUITABLE_HEAD_LAYERS_KEEP_THEIR_RUN_AND_ORDER',
      suitable.plan.filter(([, , t]) => ['back hair', 'face', 'front hair'].includes(t)).every(([, r]) => r === 'head') &&
      JSON.stringify(suitable.plan.map(([, , t]) => t)) === '["back hair","topwear","face","front hair"]' &&
      !suitable.notes.some(n => n.includes('-> full-run layer')),
      `plan ${JSON.stringify(suitable.plan)}`,
      'the fallback is for unusable head hair/face, not an area preference that replaces a suitable head layer');
    // Each reason and tag independently, including rejected full candidates and the exact hair floor.
    const tags863 = ['back hair', 'face', 'front hair'];
    const trials863: string[] = [];
    for (const tag of tags863) {
      for (const mode of ['missing', 'below floor', 'translucent', 'background', 'oversized']) {
        const altered = mode === 'missing' ? suitableHead.layers.filter(l => l.name !== tag)
          : withLayer(suitableHead, mode === 'below floor' ? solid(tag, [10, 10, 10, 10], 0)
            : mode === 'oversized' ? solid(tag, [0, 0, 64, 64], 0)
            : paintedLayer(tag, [10, 10, 20, 20], i => mode === 'translucent' ? [100, 60, 40, 100] : [245, 245, 245, i % 5 < 2 ? 100 : 255])).layers;
        const hp = { ...suitableHead, layers: altered };
        const p = proposePlan(fallbackFull, hp, fallbackGeometry);
        if (p.plan.find(([, , t]) => t === tag)?.[1] !== 'full') trials863.push(`${tag}/${mode}`);
      }
      const noHead = { ...suitableHead, layers: suitableHead.layers.filter(l => l.name !== tag) };
      const noFull = { ...fallbackFull, layers: fallbackFull.layers.filter(l => l.name !== tag) };
      const absent = proposePlan(noFull, noHead, fallbackGeometry);
      if (absent.plan.some(([, , t]) => t === tag)) trials863.push(`${tag}/absent full`);
      // The full candidate itself fails the unchanged translucency guard; it cannot rescue a missing head layer.
      const dimFull = withLayer(fallbackFull, paintedLayer(tag, [10, 10, 20, 20], () => [100, 60, 40, 100]));
      const rejected = refusals(() => {
        const p = proposePlan(dimFull, noHead, fallbackGeometry);
        if (p.plan.some(([, , t]) => t === tag)) throw new Error(`invalid full ${tag} accepted`);
      });
      if (tag === 'face' ? rejected?.problems[0]?.code !== 'SEETHROUGH_HEAD_RUN_HOLLOW' : rejected !== null) trials863.push(`${tag}/rejected full`);
    }
    const floorHair = withLayer(suitableHead, solid('front hair', [10, 0, 15, 10], 3));
    const floorPlan = proposePlan(fallbackFull, floorHair, fallbackGeometry);
    say('PU86303_EVERY_FALLBACK_REASON_REQUIRES_A_VALID_FULL_LAYER_AND_RETAINS_THE_FLOOR',
      trials863.length === 0 && floorPlan.plan.find(([, , t]) => t === 'front hair')?.[1] === 'head',
      `failed variants ${JSON.stringify(trials863)}; front hair at the 150-px floor (full 200 px) -> ${JSON.stringify(floorPlan.plan)}`,
      'missing, below-floor, translucent, background and oversized head layers each fall back; absent or guard-refused full layers never do; a suitable 150-px head hair stays despite being below 0.8 of full');
    const generatedSource = newRaster(64, 64);
    for (let i = 0; i < 64 * 64; i++) generatedSource.data.set([100, 60, 40, 255], i * 4);
    const assembled863 = (plan: PlanEntry[]): ReturnType<typeof assemble> => assemble({
      ...base, ...fallbackGeometry, source: generatedSource, full: fallbackFull, head: fallbackHead,
      plan, extend: [], patches: [], cuts: [], seamRule: 'near-white',
    });
    const dropped863 = assembled863(fallbackPlan.plan.filter(([, , t]) => !tags863.includes(t)));
    const restored863 = assembled863(fallbackPlan.plan);
    // Independent raw masks: the head-tag rectangles' union is 800 px. Body + mouth covers 196 of them.
    const rawMissing863 = (r: Raster): number => {
      let n = 0;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const target = (x < 20 && y < 20) || (x >= 10 && x < 30 && y >= 10 && y < 30) || (x >= 10 && x < 30 && y < 10);
        if (target && r.data[(y * 64 + x) * 4] !== 100) n++;
      }
      return n;
    };
    say('PU86304_RAW_RECOMPOSITE_RESTORES_THE_GENERATED_HEAD_MASK_WITHOUT_REPAIR_PIXELS',
      rawMissing863(dropped863.recomposite) === 604 && rawMissing863(restored863.recomposite) === 0 &&
      restored863.parts.parts.filter(p => tags863.some(t => p.from === `full:${t}`)).length === 3 &&
      (restored863.headFaceUnderfillPx ?? 0) === 0,
      `raw missing target px ${rawMissing863(dropped863.recomposite)} -> ${rawMissing863(restored863.recomposite)} (target union 800 px); uncovered error ${dropped863.figures.uncoveredErrorPx} -> ${restored863.figures.uncoveredErrorPx}; parts ${JSON.stringify(restored863.parts.parts.map(p => [p.name, p.from]))}`,
      'the oracle counts generated rectangle coverage directly from recomposite RGB; full:face bypasses preparation of an unused head face even while head:mouth remains planned');
    const clean = proposePlan(base.full, base.head, g);
    const expectedNotes = EXPECTED_PROPOSAL.notes;
    const samePlan = (p: { plan: unknown; extend_below_crop: unknown }): boolean => JSON.stringify(p.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) && JSON.stringify(p.extend_below_crop) === JSON.stringify(EXPECTED_PROPOSAL.extend_below_crop);

    // The issue's layer: the haze over 2,780 px = 2.000x the rest (1,390).
    // 2,780 / 5 = 556 at alpha 200, 2,224 at alpha 40: 80.0 % translucent, all 245: 100.0 % background.
    const hazed = proposePlan(withLayer(base.full, hazeLayer('wings', RESOLUTION, 2780)), base.head, g);
    const hazeNote = hazed.notes.at(-1) ?? '';
    const wantPrefix = 'wings: full run layer 80.0% translucent, 100.0% background-coloured, 2.000x the rest of the figure -> not proposed by ';
    const wantRules = `PLAN_LAYER_TRANSLUCENT (${ruleSummary('PLAN_LAYER_TRANSLUCENT')}), PLAN_LAYER_BACKGROUND (${ruleSummary('PLAN_LAYER_BACKGROUND')})`;
    say(
      'PU03_THE_ISSUES_HAZE_IS_LEFT_OUT_BY_NAME_AND_THE_REST_OF_THE_PROPOSAL_IS_UNMOVED',
      JSON.stringify(clean) === JSON.stringify(EXPECTED_PROPOSAL) && samePlan(hazed) && hazed.notes.length === expectedNotes.length + 1 && hazed.notes.slice(0, -1).join('|') === expectedNotes.join('|') && hazeNote === wantPrefix + wantRules,
      `plan ${hazed.plan.map((p) => p[0]).join(', ')}; note "${hazeNote}"`,
      'See-through hallucinated a wings layer of mostly translucent grey on a character with none; proposed as an ordinary part it became an 832 x 1096 part and the recomposite error rose to mean |d| 15.01 (issue #21)',
    );

    // A real layer copied under the planted tag: topwear's own 600 opaque C px.
    const topwear = base.full.layers.find((l) => l.name === 'topwear') as Layer;
    const copied = proposePlan(withLayer(base.full, { ...topwear, name: 'wings', tag: readTag('wings') as TagReading }), base.head, g);
    // The white garment: the fixture's own bottomwear is opaque Z (250, 250, 250), 100 % background-coloured and 0 % translucent.
    const bottom = layerFigures(base.full).find((f) => f.name === 'bottomwear');
    say(
      'PU04_A_REAL_LAYER_COPY_AND_AN_OPAQUE_WHITE_GARMENT_ARE_PROPOSED',
      copied.plan.some((p) => p[2] === 'wings') && !copied.notes.some((n) => n.includes('PLAN_LAYER_')) && bottom !== undefined && bottom.background === 1 && bottom.translucent === 0 && clean.plan.some((p) => p[2] === 'bottomwear'),
      `a copy of topwear as wings -> plan ${copied.plan.map((p) => p[0]).join(', ')}, ${copied.notes.length} note(s); bottomwear ${bottom === undefined ? 'absent' : `${(bottom.background ?? 0) * 100}% background, ${(bottom.translucent ?? 0) * 100}% translucent`} -> proposed`,
      "the positive control: the rules read a haze, not a tag and not a colour — a white dress is the page's colour at full alpha",
    );

    // One rule each, through the paths that consult a layer.
    // TRANSLUCENT: 700 px of C at alpha 100 (0.504x the rest, judged): 100 % translucent, 0 % background.
    const dim = (tag: string): Layer => paintedLayer(tag, [0, 0, 64, 64], (i) => (i < 700 ? [100, 60, 40, 100] : null));
    const tr = proposePlan(withLayer(base.full, dim('wings')), base.head, g);
    // BACKGROUND: 700 px of 245, i % 5 < 2 at alpha 100 (280, 40 %) and the rest opaque: 100 % background, 40 % translucent.
    const bg = proposePlan(withLayer(base.full, paintedLayer('wings', [0, 0, 64, 64], (i) => (i < 700 ? [245, 245, 245, i % 5 < 2 ? 100 : 255] : null))), base.head, g);
    // OVERSIZED: a full run of topwear (600) and 64 x 40 = 2,560 opaque C as wings: 4.267x.
    const bigRun: LayerSet = { ...base.full, layers: [paintedLayer('wings', [0, 0, 64, 40], () => [100, 60, 40, 255]), { ...topwear, drawOrder: 1 }] };
    const big = proposePlan(bigRun, base.head, g);
    // The extend path: the full run's back hair replaced by the translucent layer — the head run's back hair is still proposed, but not extended from it.
    const ext = proposePlan(withLayer(base.full, dim('back hair')), base.head, g);
    // The fallback path: the full run's headwear replaced by it — no hairpin, and no fallback note.
    const fall = proposePlan(withLayer(base.full, dim('headwear')), base.head, g);
    const only = (p: { notes: string[] }, tag: string, rule: string, what: string): boolean => {
      const n = p.notes.filter((x) => x.includes('PLAN_LAYER_'));
      return n.length === 1 && n[0].startsWith(`${tag}: full run layer `) && n[0].includes(`-> ${what} by ${rule} (`) && ['PLAN_LAYER_TRANSLUCENT', 'PLAN_LAYER_BACKGROUND', 'PLAN_LAYER_OVERSIZED'].filter((r) => n[0].includes(r)).length === 1;
    };
    const outcomes: Array<[string, boolean, string]> = [
      ['translucent wings', only(tr, 'wings', 'PLAN_LAYER_TRANSLUCENT', 'not proposed') && samePlan(tr), tr.notes.at(-1) ?? ''],
      ['background-coloured wings', only(bg, 'wings', 'PLAN_LAYER_BACKGROUND', 'not proposed') && samePlan(bg), bg.notes.at(-1) ?? ''],
      ['oversized wings', only(big, 'wings', 'PLAN_LAYER_OVERSIZED', 'not proposed') && !big.plan.some((p) => p[2] === 'wings') && big.plan.some((p) => p[2] === 'topwear'), big.notes.at(-1) ?? ''],
      ['hazy full-run back hair', only(ext, 'back hair', 'PLAN_LAYER_TRANSLUCENT', 'not extended below the crop') && ext.extend_below_crop.length === 0 && ext.plan.some((p) => p[1] === 'head' && p[2] === 'back hair'), ext.notes.at(-1) ?? ''],
      ['hazy full-run headwear', only(fall, 'headwear', 'PLAN_LAYER_TRANSLUCENT', 'not proposed') && !fall.plan.some((p) => p[2] === 'headwear') && !fall.notes.some((n) => n.includes('0.8 x full run')), fall.notes.at(-1) ?? ''],
    ];
    const missed = outcomes.filter(([, ok]) => !ok);
    say(
      'PU05_EACH_RULE_LEAVES_ITS_MUTANT_OUT_THROUGH_EVERY_PATH_THAT_READS_A_LAYER',
      missed.length === 0,
      missed.length === 0 ? `${outcomes.length} planted layers, each left out under its one rule; e.g. "${outcomes[2][2]}"` : missed.map(([what, , note]) => `${what}: "${note}"`).join('; '),
      'the body order, the head-run fallback and the extend below the crop each read a layer; a rule that guarded one of them would let the haze in through another',
    );

    // Issue #308: a tag left out by a plausibility rule in one run and empty in the other is named once in no row, the rule
    // pointing at its own note; one only a plausibility note leaves out (PU03's, full run alone) gets no second note.
    // The head run's wings: 8 x 8 = 64 px of C, one component (kept by the ghost rule); wings is no head tag, so the head run's reason is that rule.
    const headWings = withLayer(base.head, paintedLayer('wings', [0, 40, 8, 8], () => [100, 60, 40, 255]));
    const mixed = proposePlan(withLayer(base.full, hazeLayer('wings', RESOLUTION, 2780)), headWings, g);
    const mixedNote =
      "wings: in no plan row — full run: 2780 px, crosses PLAN_LAYER_TRANSLUCENT, PLAN_LAYER_BACKGROUND (named with its figures in the note below); head run: 64 px, but the proposer takes wings from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts) (px: run pixels of alpha above 8 after ghost clean-up)";
    const wingsNamed = (p: { notes: string[] }): string[] => p.notes.filter((n) => n.startsWith('wings: '));
    say(
      'PU07_A_LAYER_A_RULE_LEFT_OUT_IS_NAMED_IN_NO_ROW_ONLY_WHERE_ANOTHER_RUN_HOLDS_IT_TOO',
      samePlan(mixed) && JSON.stringify(wingsNamed(mixed)) === JSON.stringify([mixedNote, hazeNote]) && mixed.notes.at(-1) === hazeNote && JSON.stringify(wingsNamed(hazed)) === JSON.stringify([hazeNote]),
      `haze in the full run, 64 px in the head run -> ${JSON.stringify(wingsNamed(mixed))}; haze in the full run alone -> ${wingsNamed(hazed).length} wings note(s)`,
      'a plausibility note names its layer with the figures and the rule, so a second note for the same layer would say it twice; where the other run holds the tag too, that run\'s reason has nowhere else to be said',
    );

    // The reader: `layers` prints the figures and a WARN line per rule crossed, and refuses nothing.
    writeRun(join(dir, 'hazed'), FULL_LAYERS);
    const manifest = JSON.parse(readFileSync(join(dir, 'hazed', 'layers.json'), 'utf8')) as { layers: unknown[]; width: number; height: number };
    manifest.layers.push({ name: 'wings', filename: 'wings.png', left: 0, top: 0, right: RESOLUTION, bottom: RESOLUTION, depth_median: 0.99 });
    writeFileSync(join(dir, 'hazed', 'wings.png'), encodePngBytes(hazeLayer('wings', RESOLUTION, 2780).pixels));
    writeFileSync(join(dir, 'hazed', 'layers.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    const warned = runCli(['layers', join(dir, 'hazed')]);
    const quiet = runCli(['layers', join(dir, 'full')]);
    const warnLines = warned.out.split('\n').filter((l) => l.startsWith('  WARN  '));
    const wingsRow = warned.out.split('\n').find((l) => /^ {2}0 +wings /.test(l)) ?? '';
    say(
      'PU06_LAYERS_PRINTS_THE_FIGURES_AND_WARNS_WITHOUT_REFUSING',
      warned.status === 0 &&
        warnLines.length === 2 &&
        warnLines[0].startsWith('  WARN  PLAN_LAYER_TRANSLUCENT: layer "wings" — 80.0% translucent, 100.0% background-coloured, 2.000x the rest of the figure; ') &&
        warnLines[1].startsWith('  WARN  PLAN_LAYER_BACKGROUND: layer "wings" — ') &&
        warned.out.includes('  2 WARN line(s)') &&
        // 2780 = 43 * 64 + 28 drawn pixels, spanning 64x44; the haze's alpha 200/40 is all below CORE_ALPHA.
        /80\.0%\s+100\.0%\s+2\.000x\s+0,0\s+64,44\s+64x44\s+none\s+none\s+none$/.test(wingsRow) &&
        quiet.status === 0 &&
        quiet.out.includes('  0 WARN line(s)'),
      `hazed run -> exit ${warned.status}, ${warnLines.length} WARN line(s), first "${warnLines[0]?.trim() ?? ''}"; wings row "${wingsRow.trim()}"; the fixture's run -> exit ${quiet.status}, ${quiet.out.includes('  0 WARN line(s)') ? '0 WARN lines' : 'WARN lines'}`,
      'the reader says what the plan will leave out and why, in the same words as the note, and exits 0: a WARN is a finding, and the plan step is where it acts',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runPlausibilitySuite };
