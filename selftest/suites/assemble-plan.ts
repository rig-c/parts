import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  assembleConfig, C, EXPECTED_HEADWEAR_NOTE, EXPECTED_PROPOSAL, EXPECTED_UNPLANNED_NOTES, flatPainting,
  HEAD_BOX, HEAD_LAYERS, LANDSCAPE_EXPECTED_PARTS, LANDSCAPE_FULL_LAYERS, LANDSCAPE_H, LANDSCAPE_PAD_TOP,
  landscapePainting, PLAN, RESOLUTION, RIG_SCALE, SOURCE_SIDE, BAND_FULL_LAYERS, BAND_PX, HEADWEAR_BODY,
  TAIL_BODY, TAIL_FULL_LAYERS, TAIL_HEAD_LAYERS, TAIL_UNCOVERED_ERROR_PX, writeAssembleFixture, writeRun,
} from '../../fixtures/assemble_fixture.ts';
import {
  assemble, checkGeometry, layerToRig, proposeFields, proposePlan, stageFields, uncoveredLine,
} from '../../src/assemble.ts';
import { type Extend, type PlanEntry, parseConfig, parseEarlyConfig } from '../../src/config.ts';
import { type LayerSet, readWrapperLayers } from '../../src/layers.ts';
import { serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster } from '../../src/raster/index.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

export function runAssemblyPlanGeometryControls(
  dir: string,
  say: FixtureCaseReporter,
  base: ReturnType<AssembleSuiteDependencies['fixtureInput']>,
  result: ReturnType<typeof assemble>,
  { codes, fixtureInput, refusals }: Pick<AssembleSuiteDependencies, 'codes' | 'fixtureInput' | 'refusals'>,
): void {
  // Derivation (fixtures/assemble_fixture.ts): full-run tags with >= 150 run px
  // are headwear (192), bottomwear (336) and topwear (600) — back hair (132) and
  // footwear (120 after its speck) fall short; head-run tags: back hair (704) and
  // face (576). back hair first; headwear is a head tag the head run lacks while
  // the full run has 192 rig px (k = 1), so it goes after back hair with a note;
  // then bottomwear and topwear in the full run's draw order; then face. The full
  // run's back hair ends on run row 43, and 44 * 1 = 44 > the crop line 28 + 8.
  const prop = proposePlan(base.full, base.head, { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
  say(
    'AS05_PROPOSE_PLAN_IS_THE_HAND_DERIVED_ONE',
    JSON.stringify(prop) === JSON.stringify(EXPECTED_PROPOSAL),
    `plan ${prop.plan.map((p) => p[0]).join(', ')}; extend ${prop.extend_below_crop.map((e) => e.part).join(', ')}; notes: ${prop.notes.join(' | ')}`,
    'the order rules, the 150-px floor, the head-run shortfall note and the extend rule of assemble_parts.py propose_plan, each exercised once',
  );

  const mutants: Array<[string, string, () => unknown]> = [
    ['a plan entry naming a tag its run does not hold', 'ASSEMBLE_PLAN_TAG_IN_RUN', () => assemble({ ...base, plan: [...base.plan, ['wings', 'full', 'wings']], seamRule: 'near-white' })],
    ['an extend entry naming a tag its run does not hold', 'ASSEMBLE_EXTEND_TAG_IN_RUN', () => assemble({ ...base, extend: [{ part: 'hair_back', run: 'full', tag: 'front hair' }], seamRule: 'near-white' })],
    ['a part whose layer is all ghost', 'ASSEMBLE_PART_OPAQUE', () => assemble({ ...base, plan: [...base.plan, ['neck', 'full', 'neck']], seamRule: 'near-white' })],
    ['a head box past the painting', 'ASSEMBLE_HEAD_BOX_INSIDE', () => assemble({ ...base, headBox: [96, 0, 160, 64], seamRule: 'near-white' })],
    ['a resolution the runs were not made at', 'ASSEMBLE_RUN_CANVAS', () => assemble({ ...base, resolution: 32, seamRule: 'near-white' })],
    ['a rig scale that makes no rig', 'ASSEMBLE_RIG_SIZE', () => assemble({ ...base, rigScale: 0.001, seamRule: 'near-white' })],
    ['a patch box past the rig', 'ASSEMBLE_PATCH_BOX_INSIDE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 65, 64], alpha: 'box', draw: 'back' }], seamRule: 'near-white' })],
    ['a silhouette patch where the painting has no figure', 'ASSEMBLE_PATCH_OPAQUE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 4, 64], alpha: 'silhouette', draw: 'back' }], seamRule: 'near-white' })],
    ['a config with no seethrough block', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseConfig(assembleConfig({ seethrough: false })))],
    ['a proposal config with no rig_scale', 'CONFIG_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: {} }, 'layers'))],
    ['a proposal config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 } }, 'layers'))],
    ['an assemble config with no plan yet', 'CONFIG_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: 0.5 } }, 'assemble'))],
    ['an assemble config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5, plan: PLAN } }, 'assemble'))],
  ];
  const outcomes = mutants.map(([what, code, run]) => {
    const err = refusals(run);
    return { what, code, ok: err !== null && err.problems.some((p) => p.code === code), got: codes(err), line: err?.problems.find((p) => p.code === code) };
  });
  const missed = outcomes.filter((o) => !o.ok);
  say(
    'AS06_EVERY_REFUSAL_PATH_FIRES_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? `${outcomes.length} planted inputs, each refused under its code; e.g. ${outcomes[0].line?.code}: ${outcomes[0].line?.object} — ${outcomes[0].line?.detail}`
      : missed.map((o) => `${o.what}: wanted ${o.code}, got ${o.got}`).join('; '),
    'the reference raised a KeyError, printed EMPTY and went on, read row -1, or assumed 1024 on each of these; here each is a refusal naming the object, the value found and the value required',
  );

  // Issue #78: the landscape twin (fixtures/assemble_fixture.ts, "The landscape twin"). The painting is
  // 128x124, so the full run's map is k = (128 / 64) x 0.5 = 1, tx = 0, ty = -2 x 0.5 = -1: a run
  // rectangle on rows 21..50 lands on rig rows 20..49 of a 64x62 rig. The planted frame has its top pad
  // dropped, which is the map before #78 on a square painting: the same rectangle on rows 21..50.
  const wideFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
  const block64 = newRaster(RESOLUTION, RESOLUTION);
  for (let y = 21; y < 51; y++) for (let x = 10; x < 30; x++) block64.data.set([...C, 255], (y * RESOLUTION + x) * 4);
  const rows = (r: Raster): string => {
    let lo = -1;
    let hi = -1;
    for (let y = 0; y < r.height; y++) {
      for (let x = 0; x < r.width; x++) {
        if (r.data[(y * r.width + x) * 4 + 3] > 0) {
          if (lo < 0) lo = y;
          hi = y;
          break;
        }
      }
    }
    return `${lo}..${hi}`;
  };
  const mapped = layerToRig(block64, wideFrame, 'full');
  const dropped = layerToRig(block64, { ...wideFrame, fullPadTop: 0 }, 'full');
  say(
    'AS20_A_LANDSCAPE_FULL_RUN_MAPS_BACK_THROUGH_THE_TOP_PAD',
    wideFrame.fullPad === 0 && wideFrame.fullPadTop === LANDSCAPE_PAD_TOP && mapped.width === 64 && mapped.height === 62 && rows(mapped) === '20..49' && rows(dropped) === '21..50',
    `128x124 -> pads left ${wideFrame.fullPad}, top ${wideFrame.fullPadTop} (0 and 2 by hand); run rows 21..50 -> rig rows ${rows(mapped)} of ${mapped.width}x${mapped.height} (20..49 by hand); with the top pad dropped: ${rows(dropped)}`,
    'the full run is See-through on the padded square; mapping it back without the vertical pad moves every full-run part down by the pad in rig pixels',
  );

  const wideDir = join(dir, 'landscape');
  writeAssembleFixture(wideDir, assembleConfig(), landscapePainting(), { full: LANDSCAPE_FULL_LAYERS, head: HEAD_LAYERS });
  const wideBase = fixtureInput(wideDir);
  const wide = assemble({ ...wideBase, seamRule: 'near-white' });
  const wideGot = serializeParts(wide.parts);
  const sameImages = wide.images.length === result.images.length && wide.images.every((p, i) => p.record.name === result.images[i].record.name && Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(result.images[i].image))) === 0);
  // The planted input: the portrait's full run read against the landscape painting — See-through layers
  // cut from a square the painting was NOT centred on — lands every full-run part one rig row high.
  const highDir = join(dir, 'landscape-unshifted');
  writeAssembleFixture(highDir, assembleConfig(), landscapePainting());
  const high = assemble({ ...fixtureInput(highDir), seamRule: 'near-white' });
  const highTop = high.parts.parts.find((p) => p.name === 'topwear');
  say(
    'AS21_THE_LANDSCAPE_TWIN_ASSEMBLES_TO_THE_PORTRAIT_S_PARTS_IN_PAINTING_PIXELS',
    wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS) && sameImages && highTop?.y === 19 && serializeParts(high.parts) !== wideGot,
    `parts.json equals the hand-derived landscape one (the portrait's parts on a 64x62 rig): ${wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS)}; every part PNG byte-identical to the portrait run's: ${sameImages}; ` +
      `the unmoved full run on the landscape painting puts topwear at y ${highTop?.y} (20 is the figure's)`,
    'the rig stays in painting pixels: the pad is See-through\'s input only, so the same figure is the same parts whichever square it was fed on',
  );

  // --propose-plan's extend rule reads a full-run row as a rig row, so it carries the pad as the warp
  // does: rig row = (row + 1) x 1 - 1. A back hair ending on landscape run row 36 ends on rig row 36,
  // which is not more than 8 below the crop line 28: no extend. Read without the pad (the same run on a
  // square painting), it ends on 37 and is extended.
  const wideG = { sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
  const wideProp = proposePlan(wideBase.full, wideBase.head, wideG);
  const edgeHair = LANDSCAPE_FULL_LAYERS.map((l) => (l.name === 'back hair' ? { ...l, rects: [{ ...l.rects[0], y0: 15, y1: 37 }] } : l));
  writeRun(join(dir, 'edge-full'), edgeHair);
  const edgeFull = readWrapperLayers(join(dir, 'edge-full'));
  const atEdge = proposePlan(edgeFull, wideBase.head, wideG);
  const atEdgeUnpadded = proposePlan(edgeFull, wideBase.head, { ...wideG, sourceH: SOURCE_SIDE });
  say(
    'AS22_PROPOSE_PLAN_ON_THE_LANDSCAPE_TWIN_READS_FULL_RUN_ROWS_THROUGH_THE_TOP_PAD',
    JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL) && atEdge.extend_below_crop.length === 0 && atEdgeUnpadded.extend_below_crop.length === 1,
    `the twin's proposal equals the portrait's hand-derived one: ${JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL)}; back hair ending on run row 36: extend ${JSON.stringify(atEdge.extend_below_crop)}; the same run read with no pad: extend ${atEdgeUnpadded.extend_below_crop.map((e) => e.part).join(', ') || 'none'}`,
    'the extend rule compares a full-run row with the crop line in rig pixels, so it must map the row exactly as the warp does, or a lock that ends at the crop is pulled below it',
  );
}

export function runAssemblyPlanNoteControls(
  dir: string,
  say: FixtureCaseReporter,
  base: ReturnType<AssembleSuiteDependencies['fixtureInput']>,
  result: ReturnType<typeof assemble>,
  r1: ReturnType<AssembleSuiteDependencies['runCli']>,
  { fixtureInput, paintedLayer, withLayer }: Pick<AssembleSuiteDependencies, 'fixtureInput' | 'paintedLayer' | 'withLayer'>,
): void {
  // Issue #233: a full-run body no planned part covers is named, by the proposer and by the assemble summary
  // (fixtures/assemble_fixture.ts, "The uncovered-body twins", derives every figure below).
  const tailDir = join(dir, 'tail');
  writeAssembleFixture(tailDir, assembleConfig({ plan: EXPECTED_PROPOSAL.plan, extend: EXPECTED_PROPOSAL.extend_below_crop }), flatPainting(), { full: TAIL_FULL_LAYERS, head: TAIL_HEAD_LAYERS });
  const tailBase = fixtureInput(tailDir);
  const g0 = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
  const tailProp = proposePlan(tailBase.full, tailBase.head, g0);
  const tb = TAIL_BODY;
  const tailNote =
    `back hair: the full run's layer holds a body of ${tb.px} rig px at ${tb.x},${tb.y} ${tb.w}x${tb.h} that no planned part covers (a body: at least 150 rig px past a 5x5 opening); ` +
    'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere ' +
    '-> take hair_back from the full run (["hair_back", "full", "back hair"]), or add the full-run layer as a second part drawn just behind hair_back';
  const tailWant = { ...EXPECTED_PROPOSAL, notes: [EXPECTED_HEADWEAR_NOTE, tailNote, ...EXPECTED_UNPLANNED_NOTES] };
  say(
    'AS58_PROPOSE_PLAN_NAMES_A_FULL_RUN_BODY_THE_HEAD_RUN_PART_DOES_NOT_REACH',
    JSON.stringify(tailProp) === JSON.stringify(tailWant),
    `a head-run bob that stops above the crop line and a full-run tail beside it -> notes: ${tailProp.notes.join(' | ')}`,
    'the plan is printed before anything is assembled; a tail extend_below_crop cannot reach is lost whole, and notes: [] told the author nothing — the note names the layer, the body, the rule that skipped it and the continuation',
  );

  const bandDir = join(dir, 'band');
  writeAssembleFixture(bandDir, assembleConfig(), flatPainting(), { full: BAND_FULL_LAYERS, head: HEAD_LAYERS });
  const bandBase = fixtureInput(bandDir);
  const bandProp = proposePlan(bandBase.full, bandBase.head, g0);
  const baseProp = proposePlan(base.full, base.head, g0);
  const quietNotes = (p: { notes: string[] }): boolean => p.notes.every((n) => !n.includes('no planned part covers'));
  say(
    'AS59_HAIR_CONTINUED_BELOW_THE_CROP_AND_A_SEAM_BAND_ARE_NOT_UNCOVERED_BODIES',
    JSON.stringify(baseProp) === JSON.stringify(EXPECTED_PROPOSAL) && JSON.stringify(bandProp) === JSON.stringify(EXPECTED_PROPOSAL) && quietNotes(baseProp) && quietNotes(bandProp),
    `hair reaching the crop line, continued: notes ${JSON.stringify(baseProp.notes)}; the same hair grown by a ${BAND_PX}-px band (over the 150 bar, no 5x5 square inside): notes ${JSON.stringify(bandProp.notes)}`,
    'extend_below_crop covers a lock that reaches the crop line, as today, so nothing is said; and the two runs\' silhouettes of one layer differ by a few pixels all round, a long band that is no hair — the opening is what keeps the note off every outline',
  );

  // Issue #308: every tag a layer of either run holds that no row takes is named once, with why. Derived by hand
  // (fixtures/assemble_fixture.ts, EXPECTED_UNPLANNED_NOTES): the flat fixture leaves out footwear (120 run px, under
  // the 150 floor) and the full run's neck (a head tag, all ghost); the planted twins below move one fact each.
  const px = '(px: run pixels of alpha above 8 after ghost clean-up)';
  const inNoRow = (p: { notes: string[] }): string[] => p.notes.filter((n) => n.includes(': in no plan row — '));
  const namedOnce = (p: { plan: unknown[]; notes: string[] }, full: LayerSet, head: LayerSet): string[] => {
    const rows = new Set((p.plan as PlanEntry[]).map((e) => e[2]));
    const tags = [...new Set([...full.layers, ...head.layers].map((l) => l.name))];
    return tags.filter((t) => (rows.has(t) ? 1 : 0) + p.notes.filter((n) => n.startsWith(`${t}: in no plan row — `)).length !== 1);
  };
  // The footwear grown to 20 x 8 = 160 px, over the floor: proposed as shoes, in the full run's draw order after topwear, and named no more.
  const grownFull = withLayer(base.full, paintedLayer('footwear', [10, 54, 20, 8], () => [100, 60, 40, 255]));
  const grown = proposePlan(grownFull, base.head, g0);
  // A head-run eyewear of 20 x 10 = 200 px: over the floor, but eyewear is no head tag, and the full run holds none.
  const eyeHead = withLayer(base.head, paintedLayer('eyewear', [0, 0, 20, 10], () => [100, 60, 40, 255]));
  const eyed = proposePlan(base.full, eyeHead, g0);
  const eyewearNote = `eyewear: in no plan row — full run: no layer; head run: 200 px, but the proposer takes eyewear from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts) ${px}`;
  say(
    'AS231_PROPOSE_PLAN_NAMES_EVERY_LAYER_IN_NO_ROW_ONCE_WITH_WHY',
    JSON.stringify(inNoRow(baseProp)) === JSON.stringify(EXPECTED_UNPLANNED_NOTES) &&
      namedOnce(baseProp, base.full, base.head).length === 0 &&
      JSON.stringify(grown.plan.map((e) => e[0])) === JSON.stringify(['hair_back', 'bottomwear', 'topwear', 'shoes', 'hairpin', 'face']) &&
      JSON.stringify(inNoRow(grown)) === JSON.stringify([EXPECTED_UNPLANNED_NOTES[1]]) &&
      namedOnce(grown, grownFull, base.head).length === 0 &&
      JSON.stringify(eyed.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
      JSON.stringify(inNoRow(eyed)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, eyewearNote]) &&
      namedOnce(eyed, base.full, eyeHead).length === 0,
    `flat fixture: ${JSON.stringify(inNoRow(baseProp))}; tags named other than once: ${JSON.stringify(namedOnce(baseProp, base.full, base.head))}; footwear grown to 160 px -> plan ${grown.plan.map((e) => e[0]).join(', ')}, in-no-row notes ${JSON.stringify(inNoRow(grown).map((n) => n.split(':')[0]))}; a 200-px head-run eyewear -> ${JSON.stringify(inNoRow(eyed).at(-1) ?? null)}`,
    'issue #308: a run of 29 layers drafted a plan of 22 rows with notes: [] — the reader could not tell an empty layer from one no rule takes from one left out by mistake; each is named once with its count and the line or the rule, and a layer the plan takes is named by none',
  );

  // nose: never planned (the reference's rule) at any size, and the note says what a nose part would buy.
  const noseHead = (n: number): LayerSet => withLayer(base.head, paintedLayer('nose', [30, 30, 8, 8], (i) => (i < n ? [100, 60, 40, 255] : null)));
  const noseNote = (counts: string, how: string): string =>
    `nose: in no plan row — the proposer never plans nose (the reference implementation's rule, which this port keeps); ${counts} ${px}; ${how}`;
  const addRow =
    'propose reads the head\'s pitch (where the nose sits between the eye midpoint and the mouth) only off a part tagged nose, and without one prints "not read: no part tagged nose"; to have it read, add ["nose", "head", "nose"] to assemble.plan after the row that takes "face" (the head run\'s layer holds the more of it) and run assemble and propose again';
  // 48 px (six rows of the 8 x 8 box): under the floor, kept by the ghost rule (one component of at least 40 px); 64 px: the whole box, still under the floor.
  const small = proposePlan(base.full, noseHead(48), g0);
  const whole = proposePlan(base.full, noseHead(64), g0);
  const blank = proposePlan(base.full, noseHead(0), g0);
  const wantSmall = noseNote('full run no layer, head run 48 px', addRow);
  const wantWhole = noseNote('full run no layer, head run 64 px', addRow);
  const wantBlank = noseNote('full run no layer, head run 0 px', "neither run's layer holds a pixel, so there is no nose part to add");
  say(
    'AS232_NOSE_IS_NAMED_AS_NEVER_PLANNED_WITH_THE_ROW_THAT_LETS_PROPOSE_READ_THE_PITCH',
    JSON.stringify(small.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
      JSON.stringify(inNoRow(small)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantSmall]) &&
      JSON.stringify(inNoRow(whole)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantWhole]) &&
      JSON.stringify(inNoRow(blank)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantBlank]),
    `48 px -> ${JSON.stringify(inNoRow(small).at(-1) ?? null)}; 0 px -> ${JSON.stringify(inNoRow(blank).at(-1) ?? null)}`,
    "issue #308: propose said 'the nose sits — (not read: no part tagged nose)' and was the first to mention the layer at all; the plan step is where the author can still add the row, so it says the layer existed, that leaving it out is the rule, and what adding it buys",
  );

  const tailRun = assemble({ ...tailBase, seamRule: 'near-white' });
  const tailLines = tailRun.uncovered.map((d) => uncoveredLine(d));
  const tailLine =
    `uncovered: ${tb.px} of the ${TAIL_UNCOVERED_ERROR_PX} uncovered error px lie on the full run's "back hair", in a body of ${tb.px} px at ${tb.x},${tb.y} ${tb.w}x${tb.h}; ` +
    'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere';
  const hb = HEADWEAR_BODY;
  const headwearLine = `uncovered: ${hb.px} of the 2611 uncovered error px lie on the full run's "headwear", in a body of ${hb.px} px at ${hb.x},${hb.y} ${hb.w}x${hb.h}; the plan takes no part from "headwear"`;
  const proposedRun = assemble({ ...base, plan: EXPECTED_PROPOSAL.plan as PlanEntry[], extend: EXPECTED_PROPOSAL.extend_below_crop as Extend[], seamRule: 'near-white' });
  say(
    'AS60_THE_ASSEMBLE_SUMMARY_NAMES_THE_FULL_RUN_LAYER_ITS_UNCOVERED_ERROR_LIES_ON',
    tailRun.figures.uncoveredErrorPx === TAIL_UNCOVERED_ERROR_PX && tailLines.length === 1 && tailLines[0] === tailLine && r1.out.includes(`\n${headwearLine}\n`) && result.uncovered.length === 1 && proposedRun.uncovered.length === 0,
    `the tail twin on its proposed plan: ${tailLines.join(' | ') || 'no line'}; the flat fixture on its own plan, from the CLI: ${r1.out.includes(headwearLine) ? headwearLine : 'MISSING'}; the flat fixture on its proposed plan (hairpin taken, hair continued): ${proposedRun.uncovered.length} line(s)`,
    'the error map showed the lost tail and the summary said only a count; the line puts the layer, the body and the rule into the text an agent reads, and says nothing when every body is covered',
  );
}

export function runAssemblyCliPlanControls(
  dir: string,
  say: FixtureCaseReporter,
  args: (out: string) => string[],
  { runCli }: Pick<AssembleSuiteDependencies, 'runCli'>,
): void {
  const pp = runCli(['assemble', '--propose-plan', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
  let printed: unknown = null;
  try {
    printed = JSON.parse(pp.out);
  } catch {
    printed = null;
  }
  const noOut = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
  const badProjectOut = join(dir, 'bad-project');
  const badProject = runCli([...args(badProjectOut), '--project', 'thin']);
  const badProjectLine = badProject.out.split('\n').find((l) => l.includes('--project')) ?? '';
  say(
    'AS09_PROPOSE_PLAN_PRINTS_THE_PROPOSAL_AND_A_MISSING_FLAG_IS_A_USAGE_ERROR',
    pp.status === 0 &&
      JSON.stringify(printed) === JSON.stringify(EXPECTED_PROPOSAL) &&
      noOut.status === 2 &&
      noOut.out.includes('--out') &&
      badProject.status === 2 &&
      badProjectLine.includes('--project thin; one of core, visible is required') &&
      !existsSync(badProjectOut),
    `--propose-plan -> exit ${pp.status}, ${printed === null ? 'not JSON' : 'JSON equal to the derived proposal'}; no --out -> exit ${noOut.status}; --project thin -> exit ${badProject.status}, "${badProjectLine.trim()}", ${existsSync(badProjectOut) ? 'wrote an out directory' : 'nothing written'}`,
    'the proposal is read by an agent and pasted into the config, so it is printed as the JSON it is and nothing else',
  );
}
