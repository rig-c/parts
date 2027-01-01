import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assembleConfig, C, FRAMED_HEAD, flatPainting, HEAD_BOX, RESOLUTION, RIG_SCALE, SOURCE_SIDE, DRIFT_BODY,
  DRIFT_FULL, DRIFT_HEAD, DRIFT_PLAN, DRIFT_SCATTER_FULL, DRIFT_SCATTER_PX, NAVY, OVERLAP_EXPECTED,
  OVERLAP_FULL, OVERLAP_PLAN, OVERLAP_SHARED, writeAssembleFixture, type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import { driftShare } from '../../src/build.ts';
import {
  assemble, checkGeometry, driftLine, ERROR_LIMIT as ASSEMBLE_ERROR_LIMIT, layerToRig, type PlacedPart,
  planRanks, projectSource, runLayers, sourceInRig,
} from '../../src/assemble.ts';
import { type PlanEntry } from '../../src/config.ts';
import { type Raster } from '../../src/raster/index.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

export function runAssemblyDriftDiagnostics(
  dir: string,
  say: FixtureCaseReporter,
  result: ReturnType<typeof assemble>,
  r1: ReturnType<AssembleSuiteDependencies['runCli']>,
  { fixtureInput, runCli }: Pick<AssembleSuiteDependencies, 'fixtureInput' | 'runCli'>,
) {
  // Issue #255: the owner of a painting pixel follows the plan's draw order.
  const overDir = join(dir, 'overlap');
  writeAssembleFixture(overDir, assembleConfig({ plan: OVERLAP_PLAN, extend: [] }), flatPainting(), { full: OVERLAP_FULL, head: FRAMED_HEAD });
  const overBase = fixtureInput(overDir);
  const overRun = assemble({ ...overBase, seamRule: 'near-white' });
  const overFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
  const overSrc = sourceInRig(overBase.source, overFrame.W, overFrame.H);
  const [sx0, sy0, sx1, sy1] = OVERLAP_SHARED;
  const rgbOff = (d: Uint8ClampedArray, i: number, rgb: readonly number[]): number => Math.max(Math.abs(d[i] - rgb[0]), Math.abs(d[i + 1] - rgb[1]), Math.abs(d[i + 2] - rgb[2]));
  const navy = (r: Raster, at: (x: number, y: number) => number): number => {
    let n = 0;
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (r.data[at(x, y) * 4 + 3] >= 250 && rgbOff(r.data, at(x, y) * 4, NAVY) !== 0) n++;
    return n;
  };
  /** The stage's figures per part, and the shared pixels of bottomwear that are not NAVY, under one owner rule (null rank = See-through's depth). */
  const overRule = (rank: number[] | null): { counts: Record<string, number[]>; stolen: number } => {
    const layers = runLayers(overBase.full, RESOLUTION);
    const rigLayers = layers.map((l) => layerToRig(l.canvas, overFrame, 'full'));
    const st = projectSource(rigLayers, overSrc, overFrame, 'full', 'core', rank);
    const counts: Record<string, number[]> = {};
    layers.forEach((l, i) => {
      let vis = 0;
      let occ = 0;
      for (let p = 0; p < overFrame.W * overFrame.H; p++) if (rigLayers[i].data[p * 4 + 3] > 8) st[i].clear.data[p] === 1 ? vis++ : occ++;
      counts[l.tag] = [st[i].taken, vis, occ];
    });
    const bi = layers.findIndex((l) => l.tag === 'bottomwear');
    return { counts, stolen: navy(rigLayers[bi], (x, y) => y * overFrame.W + x) };
  };
  const ranks = planRanks(runLayers(overBase.full, RESOLUTION).map((l) => l.tag), 'full', OVERLAP_PLAN as PlanEntry[]);
  const byPlan = overRule(ranks);
  const byDepth = overRule(null);
  const wantRule = (e: { legwear: readonly number[]; bottomwear: readonly number[]; stolen: number }): string => JSON.stringify({ counts: { legwear: e.legwear, bottomwear: e.bottomwear }, stolen: e.stolen });
  const gotRule = (g: { counts: Record<string, number[]>; stolen: number }): string => JSON.stringify({ counts: { legwear: g.counts.legwear, bottomwear: g.counts.bottomwear }, stolen: g.stolen });
  const overPart = (n: string): PlacedPart | undefined => overRun.images.find((q) => q.record.name === n);
  const skirt = overPart('bottomwear');
  const thigh = overPart('legwear');
  const stageStolen = skirt === undefined ? -1 : navy(skirt.image, (x, y) => (y - skirt.record.y) * skirt.record.w + (x - skirt.record.x));
  const stageCounts = [thigh, skirt].map((q) => (q === undefined ? null : [q.record.source_px_taken, q.record.visible_px, q.record.occluded_px]));
  let sharedErr = 0;
  for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (rgbOff(overRun.recomposite.data, (y * overFrame.W + x) * 4, C) > ASSEMBLE_ERROR_LIMIT) sharedErr++;
  say(
    'AS61_WHERE_DEPTH_AND_THE_PLAN_DISAGREE_THE_PART_THE_PLAN_DRAWS_IN_FRONT_TAKES_THE_SHARED_PIXELS',
    gotRule(byPlan) === wantRule(OVERLAP_EXPECTED.plan) &&
      gotRule(byDepth) === wantRule(OVERLAP_EXPECTED.depth) &&
      JSON.stringify(stageCounts) === JSON.stringify([OVERLAP_EXPECTED.plan.legwear, OVERLAP_EXPECTED.plan.bottomwear]) &&
      stageStolen === OVERLAP_EXPECTED.plan.stolen &&
      sharedErr === 0,
    `plan order (the stage): ${gotRule(byPlan)}, the stage's records [taken, visible, occluded] ${JSON.stringify(stageCounts)}, shared bottomwear px off NAVY in parts/bottomwear.png ${stageStolen}; See-through's depth: ${gotRule(byDepth)}; recomposite error px over the ${(sx1 - sx0) * (sy1 - sy0)}-px shared region ${sharedErr}`,
    'a skirt See-through puts in front of the thigh the plan draws over it: by depth the skirt takes 208 thigh pixels from the painting (its colour is inside the drift limit), a patchwork that cracks once the two parts move apart; the recomposite cannot see it (the thigh is drawn over it), so the owner rule is the only place it is decided',
  );

  // Issue #255: refusals that form a body are named, with who holds the body in the draw order.
  const driftDir = join(dir, 'drift');
  writeAssembleFixture(driftDir, assembleConfig({ plan: DRIFT_PLAN, extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
  const driftRun = assemble({ ...fixtureInput(driftDir), seamRule: 'near-white' });
  const db = DRIFT_BODY;
  const driftVerdictFacts = (s: string): boolean =>
    /informational/i.test(s) &&
    /no gate reads/i.test(s) &&
    /can clear/i.test(s) &&
    /or move/i.test(s) &&
    /swap, rebuild and read (?:this line )?again/i.test(s) &&
    /removing.*input layers/i.test(s) &&
    /seam.*repaints.*rule.*painting/i.test(s) &&
    !/only moves it between parts/i.test(s);
  const driftWant =
    `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
    `by the plan's draw order "face" holds ${db.px} px of it (the top-most part at alpha >= 250), "face" drawn in front of "topwear"`;
  const driftLines = driftRun.drift.map(driftLine);
  const driftCli = runCli(['assemble', '--source', join(driftDir, 'painting.png'), '--full', join(driftDir, 'full'), '--head', join(driftDir, 'head'), '--config', join(driftDir, 'config.json'), '--out', join(driftDir, 'out')]);
  say(
    'AS62_A_REFUSED_BODY_ANOTHER_PART_HOLDS_IS_NAMED_WITH_ITS_BOX_AND_THAT_PART',
    driftLines.length === 1 &&
      driftLines[0].startsWith(`${driftWant}; `) &&
      driftVerdictFacts(driftLines[0]) &&
      driftCli.status === 0 &&
      driftCli.out.includes(`\n${driftLines[0]}\n`),
    `a Z block on topwear under the head run's face: ${driftLines.join(' | ') || 'no line'}; from the CLI (exit ${driftCli.status}): ${driftLines.length === 1 && driftCli.out.includes(driftLines[0]) ? 'printed' : 'MISSING'}`,
    'refused pixels in one large body that the plan draws another part over are the signature of "this layer is not the owner here", and the log gave a count; the line names the part, the body and the part the plan puts there',
  );

  const scatterDir = join(dir, 'scatter');
  writeAssembleFixture(scatterDir, assembleConfig({ plan: [['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_SCATTER_FULL, head: FRAMED_HEAD });
  const scatterRun = assemble({ ...fixtureInput(scatterDir), seamRule: 'near-white' });
  const scatterRefused = scatterRun.parts.parts.find((q) => q.name === 'topwear')?.refused_drift_px ?? -1;
  say(
    'AS63_SCATTERED_REFUSALS_AND_A_BODY_NO_OTHER_PART_HOLDS_PRINT_NO_LINE',
    scatterRefused === DRIFT_SCATTER_PX && scatterRun.drift.length === 0 && result.parts.parts.find((q) => q.name === 'bottomwear')?.refused_drift_px === 200 && result.drift.length === 0 && overRun.drift.length === 0,
    `a Z checkerboard over topwear's core: ${scatterRefused} px refused (more than the 150 px bar), ${scatterRun.drift.length} drift line(s); the flat fixture's all-Z bottomwear, a 200-px body nothing is drawn over: ${result.drift.length}; the overlap fixture (NAVY inside the limit): ${overRun.drift.length}`,
    'a See-through layer disagrees with the painting a pixel here and there all over a real figure, and size alone would print on every part — the 5x5 opening keeps the line to a body; a body the part holds itself names no owner, and on four of five public paintings such bodies exist on parts nothing is drawn over',
  );

  // Issue #351 items 3 and 5: when a part holds its own refused body and a part drawn behind it matches the painting
  // within DRIFT_LIMIT, driftBodies names the behind part; and holeKinds partitions uncoveredErrorPx into no-layer
  // and on-a-layer components.
  const behindDir = join(dir, 'drift-behind');
  writeAssembleFixture(behindDir, assembleConfig({ plan: [['face', 'head', 'face'], ['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
  const behindRun = assemble({ ...fixtureInput(behindDir), seamRule: 'near-white' });
  const behindLines = behindRun.drift.map(driftLine);
  const behindWant =
    `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
    `by the plan's draw order "topwear" holds ${db.px} px of it (the top-most part at alpha >= 250); the painting is within 90 of "face" (${db.px} px at alpha >= 250, drawn behind "topwear")`;
  say(
    'AS64_A_REFUSED_BODY_MATCHED_BY_A_PART_DRAWN_BEHIND_IT_IS_NAMED_AND_HOLE_KINDS_PARTITIONS_UNCOVERED_ERROR',
    behindLines.length === 1 &&
      behindLines[0].startsWith(`${behindWant}; `) &&
      driftVerdictFacts(behindLines[0]) &&
      result.holeKinds.noLayer.px + result.holeKinds.betweenLayers.px === result.figures.uncoveredErrorPx &&
      result.holeKinds.noLayer.px === 2443 &&
      result.holeKinds.betweenLayers.px === 168 &&
      r1.out.includes('uncovered error by cause: no layer (alpha <= 8 on every layer; only assemble.patches from the painting can cover): 2443 px in 1 component(s) (largest 2443 px at 0,0 64x64); on a layer (alpha > 8 on a layer, below covered alpha 128 in the parts): 168 px in 1 component(s) (largest 168 px at 4,2 16x12)'),
    `behind drift: ${behindLines[0] ?? 'none'}; holeKinds on flat fixture: noLayer=${result.holeKinds.noLayer.px} + betweenLayers=${result.holeKinds.betweenLayers.px} = ${result.figures.uncoveredErrorPx}`,
    'issue #351: when a part drawn in front refuses a body whose painting colour matches a part drawn behind it, driftLine names that behind part; and holeKindsLine splits uncoveredErrorPx into pixels where no See-through layer has alpha > 8 (only assemble.patches can cover) vs pixels on a layer',
  );
  return { driftRun, driftCli, behindWant, db, driftVerdictFacts };
}

export function runAssemblyDriftLineControls(
  dir: string,
  say: FixtureCaseReporter,
  { driftRun, driftCli, behindWant, db, driftVerdictFacts }: ReturnType<typeof runAssemblyDriftDiagnostics>,
  { ROOT, fixtureInput }: Pick<AssembleSuiteDependencies, 'ROOT' | 'fixtureInput'>,
): void {
  // Issue #314: the per-part line's drift= carries its scale — refused_drift_px against the part's projection
  // candidates (projected_core_px), which it is a subset of. By hand: 13 of 77 is 16.883 %, one decimal 16.9; a part
  // with no candidate has nothing to refuse. From the CLI, AS62's topwear row prints its record's two counts so.
  const driftRec = driftRun.parts.parts.find((q) => q.name === 'topwear');
  const driftRow = driftCli.out.split('\n').find((l) => l.startsWith('  topwear ')) ?? '';
  const driftCol = driftRec === undefined ? '' : `drift=${String(driftRec.refused_drift_px).padStart(5)} (${((100 * driftRec.refused_drift_px) / driftRec.projected_core_px).toFixed(1)}% of core) merged=`;
  say(
    'AS233_THE_PART_LINE_PRINTS_DRIFT_WITH_ITS_SHARE_OF_THE_PART_S_PROJECTION_CANDIDATES',
    driftShare(13, 77) === '(16.9% of core)' &&
      driftShare(0, 0) === '(no core)' &&
      driftShare(0, 5) === '(0.0% of core)' &&
      driftRec !== undefined &&
      driftRec.projected_core_px > 0 &&
      driftRow.includes(driftCol),
    `13 of 77: ${driftShare(13, 77)}; 0 of 0: ${driftShare(0, 0)}; 0 of 5: ${driftShare(0, 5)}; AS62's topwear row: ${driftRow.trim()}`,
    "issue #314: an examinee read drift=21999 on one part, far above the others, and could not tell whether it mattered — the column gave a count with nothing to read it against; it is now read against the candidates it was taken from (no bar reads it: AUTHORING §5)",
  );

  // Issue #758: when two same-run layers both have opaque inpainted synthesis off the painting by > 90 over pixels
  // where the painting matches the other layer, swapping their order in assemble.plan moves which part driftLine
  // names without removing the drift line; only replacing the input layers removes it, and driftLine and AUTHORING
  // state the verdict and facts (no gate reads it, plan draw order moves it between parts, input layers remove it,
  // seam pass repaints the holder's pixels that pass its rule at rest).
  const [mutualBaseRect, zUpper] = DRIFT_FULL[0].rects;
  const zLower = { ...zUpper, y0: 28, y1: 42 };
  const mutualFull: RunLayerSpec[] = [
    { name: 'legwear', depth: 0.6, rects: [mutualBaseRect, zUpper] },
    { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
  ];
  const cleanMutualFull: RunLayerSpec[] = [
    { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
    { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect] },
  ];
  const swapDirA = join(dir, 'drift-swap-a');
  const swapDirB = join(dir, 'drift-swap-b');
  const swapDirClean = join(dir, 'drift-swap-clean');
  const planBottomFront: Array<[string, 'full' | 'head', string]> = [
    ['legwear', 'full', 'legwear'],
    ['bottomwear', 'full', 'bottomwear'],
  ];
  const planLegFront: Array<[string, 'full' | 'head', string]> = [
    ['bottomwear', 'full', 'bottomwear'],
    ['legwear', 'full', 'legwear'],
  ];
  writeAssembleFixture(swapDirA, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
  writeAssembleFixture(swapDirB, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
  writeAssembleFixture(swapDirClean, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: cleanMutualFull, head: FRAMED_HEAD });
  const swapRunA = assemble({ ...fixtureInput(swapDirA), seamRule: 'near-white' });
  const swapRunB = assemble({ ...fixtureInput(swapDirB), seamRule: 'near-white' });
  const swapRunClean = assemble({ ...fixtureInput(swapDirClean), seamRule: 'near-white' });
  const swapLineA = swapRunA.drift.length === 1 ? driftLine(swapRunA.drift[0]) : '';
  const swapLineB = swapRunB.drift.length === 1 ? driftLine(swapRunB.drift[0]) : '';
  const swapBottomSeam = swapRunA.parts.parts.find((q) => q.name === 'bottomwear')?.seam_override_px ?? -1;
  const swapLegSeam = swapRunB.parts.parts.find((q) => q.name === 'legwear')?.seam_override_px ?? -1;
  const authoringAssembleRow =
    readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8')
      .split('\n')
      .find((l) => l.startsWith('| `assemble` | one line per part')) ?? '';
  const oldUniversalLine = `${behindWant}; informational: no gate reads this. The plan's draw order only moves it between parts; removing it needs different input layers. At rest, the seam pass repaints the holder's pixels that pass its rule from the painting`;
  say(
    'AS258_SWAPPING_PLAN_ORDER_MOVES_DRIFT_BETWEEN_OVERLAPPING_PARTS_WITHOUT_REMOVING_IT_AND_DRIFT_LINE_STATES_ITS_VERDICT',
    swapRunA.drift.length === 1 &&
      swapRunA.drift[0].part === 'bottomwear' &&
      swapRunA.drift[0].refusedPx === db.px &&
      swapRunA.drift[0].bodies[0]?.y === 28 &&
      swapRunA.drift[0].behind?.[0]?.part === 'legwear' &&
      swapBottomSeam === db.px &&
      swapRunB.drift.length === 1 &&
      swapRunB.drift[0].part === 'legwear' &&
      swapRunB.drift[0].refusedPx === db.px &&
      swapRunB.drift[0].bodies[0]?.y === 12 &&
      swapRunB.drift[0].behind?.[0]?.part === 'bottomwear' &&
      swapLegSeam === db.px &&
      swapRunClean.drift.length === 0 &&
      driftVerdictFacts(swapLineA) &&
      driftVerdictFacts(swapLineB) &&
      driftVerdictFacts(authoringAssembleRow) &&
      !driftVerdictFacts(behindWant) &&
      !driftVerdictFacts(oldUniversalLine) &&
      !driftVerdictFacts('informational: inputs only, no gate reads this'),
    `bottomwear in front -> drift part=${swapRunA.drift[0]?.part ?? 'none'} (${swapRunA.drift[0]?.refusedPx ?? 0} px at y=${swapRunA.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunA.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapBottomSeam}); legwear in front -> drift part=${swapRunB.drift[0]?.part ?? 'none'} (${swapRunB.drift[0]?.refusedPx ?? 0} px at y=${swapRunB.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunB.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapLegSeam}); clean input layers -> ${swapRunClean.drift.length} drift line(s); AUTHORING row facts=${driftVerdictFacts(authoringAssembleRow)}; planted pre-#758=${driftVerdictFacts(behindWant)}, planted old-universal=${driftVerdictFacts(oldUniversalLine)}, planted inputs-only=${driftVerdictFacts('informational: inputs only, no gate reads this')}`,
    'issue #758: reordering assemble.plan over mutually overlapping layers moves which part owns and refuses the shared core without removing the drift line, while clean input layers remove it and the seam pass repaints the holder at rest; driftLine and AUTHORING §5 state those facts and refuse the universal "only moves" claim',
  );

  // Issue #758 (PR #761 review): when two opaque layers in one run overlap and only the front one differs from the
  // painting, swapping their plan order gives ownership to the matching layer and clears the drift count to 0.
  const frontOnlyFull: RunLayerSpec[] = [
    { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
    { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
  ];
  const clearDirBefore = join(dir, 'drift-clear-before');
  const clearDirAfter = join(dir, 'drift-clear-after');
  writeAssembleFixture(clearDirBefore, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
  writeAssembleFixture(clearDirAfter, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
  const clearRunBefore = assemble({ ...fixtureInput(clearDirBefore), seamRule: 'near-white' });
  const clearRunAfter = assemble({ ...fixtureInput(clearDirAfter), seamRule: 'near-white' });
  const clearLineBefore = clearRunBefore.drift.length === 1 ? driftLine(clearRunBefore.drift[0]) : '';
  say(
    'AS259_SWAPPING_PLAN_ORDER_CLEARS_DRIFT_WHEN_ONLY_THE_FRONT_PART_DIFFERS_FROM_THE_PAINTING',
    clearRunBefore.drift.length === 1 &&
      clearRunBefore.drift[0].part === 'bottomwear' &&
      clearRunBefore.drift[0].refusedPx === db.px &&
      clearRunBefore.drift[0].behind?.[0]?.part === 'legwear' &&
      driftVerdictFacts(clearLineBefore) &&
      clearRunAfter.drift.length === 0 &&
      (clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1) === 0,
    `bottomwear (mismatching) in front -> ${clearRunBefore.drift.length} drift entry on "${clearRunBefore.drift[0]?.part ?? 'none'}" (${clearRunBefore.drift[0]?.refusedPx ?? 0} px, behind="${clearRunBefore.drift[0]?.behind?.[0]?.part ?? 'none'}"); swapped so legwear (matching) is in front -> ${clearRunAfter.drift.length} drift entries (legwear refused_drift_px=${clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1})`,
    'issue #758 (PR #761): when only the front layer in the same run differs from the painting, swapping the plan ranks gives pixelOwners to the matching layer and clears the drift to 0',
  );
}
