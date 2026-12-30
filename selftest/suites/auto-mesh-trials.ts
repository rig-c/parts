import {
  exampleTotals, figuresOf, gridFrame, policyEcho, TrialLedger, trialPolicy,
} from '../../tools/production_trial.ts';
import {
  assertUnchanged, crumbsLeft, lossOf, lossTotal, maskMd5, strayCleared,
} from '../../tools/production_trial_stray.ts';
import {
  ART_ARM_ALPHA, ARMS, armSpec, clearFaint, finalPassOf, rowOf, specPaths, strayFor,
} from '../../tools/auto_policy_survey.ts';
import { type Raster } from '../../src/raster/index.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';

export function runAutoMeshTrialControls(say: FixtureCaseReporter): void {
  // ---------------------------------------------------------------------------
  // Issue #172 unit 1: tools/production_trial.ts's instruments (PD01-PD04), each on a hand-built input.
  // ---------------------------------------------------------------------------

  // PD01 — no authored count before the build: the ledger hands the tracked mesh out only for an example whose
  // automatic build ran. Planted: the tracked mesh asked for first — refused by name, the loader never called; and an
  // example built is not another example built.
  const ledgerPd01 = new TrialLedger();
  let calledPd01 = 0;
  const loadPd01 = (): number => ++calledPd01;
  const firstPd01 = ((): string => {
    try {
      ledgerPd01.read('demo', 'the tracked skeleton', loadPd01);
      return 'read';
    } catch (e) {
      return (e as Error).message;
    }
  })();
  ledgerPd01.built('demo');
  const afterPd01 = ledgerPd01.read('demo', 'the tracked skeleton', loadPd01);
  const otherPd01 = ((): string => {
    try {
      ledgerPd01.read('sample', 'the tracked skeleton', loadPd01);
      return 'read';
    } catch (e) {
      return (e as Error).message;
    }
  })();
  say(
    'PD01_THE_TRACKED_MESH_IS_READ_ONLY_AFTER_ITS_EXAMPLES_AUTOMATIC_BUILD_AND_A_READ_BEFORE_IT_IS_REFUSED_BY_NAME',
    firstPd01.startsWith('TRIAL_TRACKED_BEFORE_BUILD: demo') && afterPd01 === 1 && calledPd01 === 1 && otherPd01.startsWith('TRIAL_TRACKED_BEFORE_BUILD: sample'),
    `before the build: ${firstPd01.slice(0, 120)}; after it: loader call ${afterPd01}; another example: ${otherPd01.slice(0, 60)}; loader called ${calledPd01} time(s)`,
    'the trial reads no authored vertex count before a build: the tracked mesh is a comparison column, so the one door to it is shut until the automatic build of its example is on disk',
  );

  // PD02 — the declared policy echoed by the written row. The row is written by hand as the rig stage echoes the
  // policy at spacing 12 (settings, the motion bound in `deformation.bounds`, the residual bound in
  // `skinning_residual`). Planted: the declaration changed after the run (maxBoundaryDeviation 3), and a row with the
  // residual's echo missing — each one difference, by path.
  const declPd02 = trialPolicy(12);
  const rowPd02: Record<string, unknown> = {
    settings: {
      threshold: 1,
      source: { tolerance: 2, margin: 2, spacing: 12, stray: null },
      sourceBounds: { minCoverage: 1, maxOvershoot: 5, maxUndercut: null },
      targets: { artFit: { minCoverage: 1, maxOvershoot: 5, maxUndercut: 0 }, maxBoundaryDeviation: 2, minAngle: null },
      influences: { maxInfluences: 4, minWeight: 0 },
      budget: { maxCandidates: 5000 },
      minArtSamples: 1,
      boundaryRuns: { maxVertices: 8 },
      retriangulate: 'delaunay',
      removalOrder: 'deformation-load',
    },
    deformation: { bounds: { maxLocalDeformation: 1 } },
    skinning_residual: { max_residual: 1 },
  };
  const echoPd02 = policyEcho(declPd02, rowPd02);
  const movedPd02 = policyEcho({ ...declPd02, targets: { ...declPd02.targets, maxBoundaryDeviation: 3 } }, rowPd02);
  const noResPd02 = policyEcho(declPd02, { ...rowPd02, skinning_residual: undefined });
  say(
    'PD02_THE_WRITTEN_ROW_ECHOES_THE_DECLARED_POLICY_AND_A_FIELD_CHANGED_AFTER_THE_RUN_IS_NAMED',
    echoPd02.length === 0 &&
      JSON.stringify(movedPd02) === JSON.stringify(['targets.maxBoundaryDeviation: declared 3, echoed 2']) &&
      JSON.stringify(noResPd02) === JSON.stringify(['motion.residual.maxResidual: declared 1, echoed null']),
    `as written: ${JSON.stringify(echoPd02)}; declaration moved: ${JSON.stringify(movedPd02)}; residual echo missing: ${JSON.stringify(noResPd02)}`,
    'the page prints the policy once, before the results; every result row is held to it field by field, so a policy edited after the run cannot sit above rows it did not produce',
  );

  // PD03 — the per-example totals, summed by program. Tracked 10 + 20 + 30 = 60; automatic 4 + 20 (left on its tracked
  // mesh) + 12 = 36; 2 of 3 switched. Planted: one part with no figure — the total is null, not a partial sum.
  const setPd03 = (vs: Array<[string, 'auto' | 'tracked', number | null]>) => ({
    stoppedAt: null,
    problems: [],
    wallS: 0,
    parts: vs.map(([part, mode, v]) => ({ part, mode, figures: v === null ? null : { vertices: v, triangles: 0, bindings: 0 }, step: null, manual: null, fallback: null })),
  });
  const exPd03 = {
    example: 'demo',
    tracked: setPd03([['a', 'tracked', 10], ['b', 'tracked', 20], ['c', 'tracked', 30]]),
    auto: setPd03([['a', 'auto', 4], ['b', 'tracked', 20], ['c', 'auto', 12]]),
  };
  const totPd03 = exampleTotals(exPd03);
  const holePd03 = ((): ReturnType<typeof exampleTotals> | string => {
    try {
      return exampleTotals({ ...exPd03, auto: setPd03([['a', 'auto', 4], ['b', 'tracked', null], ['c', 'auto', 12]]) });
    } catch (e) {
      return `threw: ${(e as Error).message}`;
    }
  })();
  say(
    'PD03_THE_PER_EXAMPLE_TOTALS_ARE_THE_HAND_SUMS_AND_A_PART_WITH_NO_FIGURE_LEAVES_THE_TOTAL_EMPTY',
    JSON.stringify(totPd03) === JSON.stringify({ tracked: 60, automatic: 36, switched: 2, parts: 3 }) && typeof holePd03 !== 'string' && holePd03.automatic === null && holePd03.tracked === 60,
    `totals ${JSON.stringify(totPd03)}; one figure missing ${JSON.stringify(holePd03)}`,
    'the page\'s per-example totals are computed from the rows, never typed; a total over a set that lacks a part would understate the set, so it is not printed',
  );

  // PD04 — the figures read off a Spine mesh, and the worst grid frame's index. A weighted mesh of three vertices
  // binding 2, 1 and 3 bones: 3 vertices, 1 triangle, 6 bindings; the same three unweighted bind nothing. A grid frame id
  // carries its time: idle@grid@1.5 at 12 fps is frame 18; an irr id, and a time off the grid, give no frame.
  const uvsPd04 = [0, 0, 1, 0, 0, 1];
  const wPd04 = figuresOf({ uvs: uvsPd04, triangles: [0, 1, 2], vertices: [2, 0, 0, 0, 0.5, 1, 0, 0, 0.5, 1, 0, 1, 0, 1, 3, 0, 0, 1, 0.2, 1, 0, 1, 0.3, 2, 0, 1, 0.5] });
  const uPd04 = figuresOf({ uvs: uvsPd04, triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 0, 1] });
  const framesPd04 = [gridFrame('idle@grid@1.5', 12), gridFrame('idle@grid@0', 12), gridFrame('idle@irr@1.448497', 12), gridFrame('idle@grid@0.04', 12), gridFrame(null, 12)];
  say(
    'PD04_A_MESHS_VERTICES_TRIANGLES_AND_BINDINGS_ARE_THE_HAND_COUNTS_AND_ONLY_A_GRID_TIME_NAMES_A_FRAME',
    JSON.stringify(wPd04) === JSON.stringify({ vertices: 3, triangles: 1, bindings: 6 }) && JSON.stringify(uPd04) === JSON.stringify({ vertices: 3, triangles: 1, bindings: 0 }) && JSON.stringify(framesPd04) === JSON.stringify([18, 0, null, null, null]),
    `weighted ${JSON.stringify(wPd04)}; unweighted ${JSON.stringify(uPd04)}; frames ${JSON.stringify(framesPd04)}`,
    'the V / T / B columns of both builds are read by one function off the packed skeleton JSON, so the tracked and the automatic counts are counted the same way; the posed frame is the comparison\'s own worst grid frame, never a nearby one',
  );

  // ---------------------------------------------------------------------------
  // Issue #172, the nine parts: tools/production_trial_stray.ts's instruments (SM01-SM03), each on a hand-built mask.
  // ---------------------------------------------------------------------------

  // The fixture: an 8x6 mask, a 4x3 block at (0, 0) at alpha 255 (12 px) and one crumb at (6, 4) at alpha 1 — art at
  // alpha 1 and above is 13 px in two 4-connected islands.
  const maskSm = (crumb: boolean): { width: number; height: number; alpha: Uint8Array } => {
    const alpha = new Uint8Array(8 * 6);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) alpha[y * 8 + x] = 255;
    if (crumb) alpha[4 * 8 + 6] = 1;
    return { width: 8, height: 6, alpha };
  };

  // SM01 — the cleared-mask builder: under stray 1 the crumb is cleared (alpha 0 at (6, 4)), listed as 1 px with its
  // 1x1 box, the art px counted with it (13), and the result holds no crumb. Planted: the mask as assembled, the crumb
  // left in — named by `crumbsLeft` with its px and place.
  const sm01 = strayCleared(maskSm(true), 1);
  const leftSm01 = crumbsLeft(sm01.mask, 1);
  const plantSm01 = crumbsLeft(maskSm(true), 1);
  say(
    'SM01_THE_ISLANDS_STRAY_LEAVES_OUT_ARE_CLEARED_FROM_THE_MASK_BOTH_READERS_READ_AND_A_CRUMB_LEFT_IN_IS_NAMED',
    JSON.stringify(sm01.cleared.islands) === JSON.stringify([{ px: 1, left: 6, top: 4, width: 1, height: 1 }]) &&
      sm01.cleared.artPx === 13 && sm01.cleared.clearedPx === 1 && sm01.mask.alpha[4 * 8 + 6] === 0 && sm01.mask.alpha[0] === 255 &&
      leftSm01.length === 0 && JSON.stringify(plantSm01) === JSON.stringify(['STRAY_CRUMB_LEFT: 1 px at (6, 4)']),
    `cleared ${JSON.stringify(sm01.cleared.islands)}, art ${sm01.cleared.artPx} px; left after clearing ${JSON.stringify(leftSm01)}; planted (not cleared) ${JSON.stringify(plantSm01)}`,
    'the rig stage is handed the mask the trace read: every island `stray` leaves out is gone from it, so the bounds and the reduction read the art the source was traced from; a builder that leaves one in would hand the reduction a crumb no source vertex covers',
  );

  // SM02 — nothing stray, nothing moves: no stray declared on the two-island mask, and stray 5 on the one-island mask,
  // each return the mask with md5 before = after = the mask's own md5, no island listed. Planted: one pixel flipped
  // after the fact — the md5 moves and `assertUnchanged` refuses by name.
  const noneSm02 = strayCleared(maskSm(true), undefined);
  const oneSm02 = strayCleared(maskSm(false), 5);
  const flippedSm02 = maskSm(false);
  flippedSm02.alpha[5 * 8 + 7] = 9;
  const plantSm02 = ((): string => {
    try {
      assertUnchanged('p', { ...oneSm02.cleared, md5After: maskMd5(flippedSm02) });
      return 'accepted';
    } catch (e) {
      return (e as Error).message;
    }
  })();
  say(
    'SM02_WITH_NOTHING_STRAY_THE_MASK_MD5_IS_UNCHANGED_AND_A_MOVED_MASK_IS_REFUSED_BY_NAME',
    noneSm02.cleared.islands.length === 0 && noneSm02.cleared.md5Before === noneSm02.cleared.md5After && noneSm02.cleared.md5Before === maskMd5(maskSm(true)) &&
      oneSm02.cleared.islands.length === 0 && oneSm02.cleared.md5After === maskMd5(maskSm(false)) && maskMd5(flippedSm02) !== maskMd5(maskSm(false)) &&
      plantSm02.startsWith('STRAY_MASK_MOVED: part "p"'),
    `no stray: ${noneSm02.cleared.islands.length} island(s), md5 ${noneSm02.cleared.md5Before === noneSm02.cleared.md5After ? 'equal' : 'moved'}; one island under stray 5: md5 ${oneSm02.cleared.md5Before === oneSm02.cleared.md5After ? 'equal' : 'moved'}; planted flip: ${plantSm02.slice(0, 60)}`,
    'a part with no `stray` — the eight policy parts of the trial — must reach the rig stage with the very mask it had, so its row is the trial\'s; the md5 is the program\'s assertion of that, not a reading of the row',
  );

  // SM03 — the loss, summed by program: islands of 3 and 1 px on 200 art px are 4 px, 0.02; with a second row of 0 px on
  // 300, the total is 4 px of 500, 0.008. Planted: a row whose cleared px was typed (5) — refused by name.
  const rowSm03 = { stray: 3, artPx: 200, islands: [{ px: 3, left: 0, top: 0, width: 3, height: 1 }, { px: 1, left: 9, top: 9, width: 1, height: 1 }], clearedPx: 4, md5Before: 'a', md5After: 'b' };
  const zeroSm03 = { stray: null, artPx: 300, islands: [], clearedPx: 0, md5Before: 'c', md5After: 'c' };
  const oneSm03 = lossOf(rowSm03);
  const totSm03 = lossTotal([rowSm03, zeroSm03]);
  const plantSm03 = ((): string => {
    try {
      lossTotal([{ ...rowSm03, clearedPx: 5 }, zeroSm03]);
      return 'summed';
    } catch (e) {
      return (e as Error).message;
    }
  })();
  say(
    'SM03_THE_LOSS_IS_THE_CLEARED_ISLANDS_SUMMED_OVER_THE_ART_AND_A_TYPED_FIGURE_IS_REFUSED',
    oneSm03.px === 4 && oneSm03.ratio === 0.02 && totSm03.px === 4 && totSm03.artPx === 500 && totSm03.ratio === 0.008 && plantSm03.startsWith('LOSS_NOT_SUMMED: the row says 5 px cleared; its 2 island(s) hold 4 px'),
    `one row ${JSON.stringify(oneSm03)}; total ${JSON.stringify(totSm03)}; planted typed figure: ${plantSm03}`,
    'what a declared stray costs is the px it stops drawing; the page\'s loss column is computed from the islands the tool cleared, never typed',
  );

  // ---------------------------------------------------------------------------
  // Issue #266 Stage A: tools/auto_policy_survey.ts's instruments (PV01-PV03), each on a hand-built input.
  // ---------------------------------------------------------------------------

  // PV01 — each arm is the one change its row of the card names, over trialPolicy at spacing 12: the leaf paths it
  // differs from base at, written by hand. `both` derives its result overshoot as the source bound 5 + the deviation 8.
  // Planted: an arm that also moved a second field is named by the same comparison.
  const basePv01 = armSpec('base', 12);
  const pathsPv01 = Object.fromEntries(ARMS.map((a) => [a, specPaths(basePv01, armSpec(a, 12))]));
  const wantPv01: Record<string, string[]> = {
    base: [],
    art: [],
    dev4: ['targets.maxBoundaryDeviation'],
    dev8: ['targets.maxBoundaryDeviation'],
    cover: ['targets.artFit.minCoverage', 'targets.artFit.maxUndercut'],
    res2: ['motion.maxLocalDeformation', 'motion.residual.maxResidual'],
    res4: ['motion.maxLocalDeformation', 'motion.residual.maxResidual'],
    both: ['targets.artFit.minCoverage', 'targets.artFit.maxOvershoot', 'targets.artFit.maxUndercut', 'targets.maxBoundaryDeviation', 'motion.maxLocalDeformation', 'motion.residual.maxResidual'],
    trace4: ['source.tolerance', 'source.margin', 'sourceBounds.maxOvershoot', 'targets.artFit.maxOvershoot', 'targets.maxBoundaryDeviation'],
    trace8: ['source.tolerance', 'source.margin', 'sourceBounds.maxOvershoot', 'targets.artFit.maxOvershoot', 'targets.maxBoundaryDeviation'],
  };
  const bothPv01 = armSpec('both', 12);
  const t8Pv01 = armSpec('trace8', 12);
  const plantPv01 = specPaths(basePv01, { ...armSpec('cover', 12), targets: { ...armSpec('cover', 12).targets, maxBoundaryDeviation: 3 } });
  say(
    'PV01_EACH_ARM_DIFFERS_FROM_BASE_AT_THE_PATHS_ITS_ROW_NAMES_AND_A_SECOND_MOVED_FIELD_IS_NAMED',
    JSON.stringify(pathsPv01) === JSON.stringify(wantPv01) && bothPv01.targets.artFit.maxOvershoot === 13 && bothPv01.motion?.maxLocalDeformation === 4 &&
      t8Pv01.source.tolerance === 8 && t8Pv01.sourceBounds.maxOvershoot === 17 && JSON.stringify(plantPv01) === JSON.stringify(['targets.artFit.minCoverage', 'targets.artFit.maxUndercut', 'targets.maxBoundaryDeviation']),
    `paths ${JSON.stringify(pathsPv01)}; both overshoot ${bothPv01.targets.artFit.maxOvershoot}; trace8 source overshoot ${t8Pv01.sourceBounds.maxOvershoot}; planted ${JSON.stringify(plantPv01)}`,
    'the card asks for one change at a time; an arm that moved a second bound would credit the first with the second\'s effect, so each arm is held to the fields its row names',
  );

  // PV02 — the final pass, counted by hand. A source of 6 vertices, hull 4 (0..3 outline, 4..5 interior). Pass 1: a
  // removal of 5 taken and one of 2 refused by MQ_COVERAGE (an earlier pass, not counted). Pass 2: 0 refused by
  // MQ_BOUNDARY_DEVIATION, 1 by the same row decided by the floor, 4 by MQ_SKINNING_RESIDUAL, a boundary run refused
  // by MQ_OVERSHOOT. So: deviation 2 outline, residual 1 interior, 1 floored, 0 taken, runs { MQ_OVERSHOOT: 1 }.
  // Planted: the same attempts with pass 2's taken, the count says one taken and keeps the refusals.
  const attPv02 = [
    { kind: 'removal' as const, pass: 1, sourceVertices: [5], refusal: null, floored: false },
    { kind: 'removal' as const, pass: 1, sourceVertices: [2], refusal: 'MQ_COVERAGE: 0.98 against >= 1', floored: false },
    { kind: 'removal' as const, pass: 2, sourceVertices: [0], refusal: 'MQ_BOUNDARY_DEVIATION: 2.4 against <= 2', floored: false },
    { kind: 'removal' as const, pass: 2, sourceVertices: [1], refusal: 'MQ_BOUNDARY_DEVIATION: 3.1 against <= 2', floored: true },
    { kind: 'removal' as const, pass: 2, sourceVertices: [4], refusal: 'MQ_SKINNING_RESIDUAL: 1.2 against <= 1', floored: false },
    { kind: 'boundary-run' as const, pass: 2, sourceVertices: [2, 3], refusal: 'MQ_OVERSHOOT: 6 against <= 5', floored: false },
  ];
  const finPv02 = finalPassOf(attPv02, { vertices: 6, hull: 4 });
  const takenPv02 = finalPassOf([...attPv02, { kind: 'removal' as const, pass: 2, sourceVertices: [3], refusal: null, floored: false }], { vertices: 6, hull: 4 });
  say(
    'PV02_THE_FINAL_PASS_COUNTS_EACH_REFUSED_SINGLE_REMOVAL_UNDER_ITS_ROW_SPLIT_BY_THE_HULL_AND_NOTHING_FROM_AN_EARLIER_PASS',
    JSON.stringify(finPv02) === JSON.stringify({ pass: 2, byRow: { MQ_BOUNDARY_DEVIATION: { outline: 2, interior: 0 }, MQ_SKINNING_RESIDUAL: { outline: 0, interior: 1 } }, floored: 1, taken: 0, runs: { MQ_OVERSHOOT: 1 }, source: { vertices: 6, hull: 4 } }) &&
      takenPv02.taken === 1 && JSON.stringify(takenPv02.byRow) === JSON.stringify(finPv02.byRow) && rowOf('MQ_X: 1 against <= 0') === 'MQ_X',
    `final ${JSON.stringify(finPv02)}; with one taken ${takenPv02.taken}`,
    'which bound holds the outline and which the interior is the card\'s question; the count is the kept vertices of the last pass, each under the row that refused it, outline and interior by the source hull',
  );

  // PV03 — the art arm's clearing and the stray rule. An 8x6 image: a 4x3 block at (0, 0) alpha 255 (12 px), a 2 px
  // crumb at (6, 0)-(7, 0) alpha 200, and 1 px at (6, 4) alpha 8 — art 15 px in 3 islands; stray = the second largest,
  // 2, leaving 3 px out. Cleared at 8: the alpha-8 pixel goes (all four channels 0), 14 px in 2 islands. Planted: alpha
  // 9 at the same pixel is kept.
  const imgPv03 = (a: number): Raster => {
    const data = new Uint8ClampedArray(8 * 6 * 4);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) data.set([10, 20, 30, 255], (y * 8 + x) * 4);
    data.set([1, 2, 3, 200], 6 * 4);
    data.set([1, 2, 3, 200], 7 * 4);
    data.set([40, 50, 60, a], (4 * 8 + 6) * 4);
    return { width: 8, height: 6, data };
  };
  const strayPv03 = strayFor(imgPv03(8));
  const clrPv03 = clearFaint(imgPv03(8), ART_ARM_ALPHA);
  const afterPv03 = strayFor(clrPv03.image);
  const keepPv03 = clearFaint(imgPv03(9), ART_ARM_ALPHA);
  const px = (r: Raster, x: number, y: number): number[] => [...r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4)];
  say(
    'PV03_THE_ART_ARM_CLEARS_ALPHA_8_AND_BELOW_AND_THE_STRAY_RULE_TAKES_THE_SECOND_LARGEST_ISLAND',
    JSON.stringify(strayPv03) === JSON.stringify({ stray: 2, islands: 3, leftOutPx: 3, artPx: 15 }) && clrPv03.cleared === 1 && JSON.stringify(px(clrPv03.image, 6, 4)) === '[0,0,0,0]' &&
      JSON.stringify(afterPv03) === JSON.stringify({ stray: 2, islands: 2, leftOutPx: 2, artPx: 14 }) && keepPv03.cleared === 0 && JSON.stringify(px(keepPv03.image, 6, 4)) === '[40,50,60,9]',
    `stray ${JSON.stringify(strayPv03)}; cleared ${clrPv03.cleared}, after ${JSON.stringify(afterPv03)}; alpha 9 cleared ${keepPv03.cleared}`,
    'the card reads the art at alpha > 8 by pre-clearing the mask; the boundary is the card\'s number, and a part of several islands is built by one rule on every arm, never by a value chosen per part',
  );
}
