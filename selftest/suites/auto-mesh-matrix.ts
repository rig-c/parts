/** Auto-mesh matrix, unbounded art bounds, and connectivity controls (AM30–AM47). */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseConfig } from '../../src/config.ts';
import { contourFit, contourMesh, type ContourParams, MAX_SIDE } from '../../src/contour.ts';
import {
  AUTO_SOURCE_FIT_CONNECTIVITY,
  AUTO_THRESHOLD,
  autoReductionInput,
  autoSource,
  type Residual,
  residuals,
  runReduction,
  terminationText,
  unboundedClause,
  worstResidual,
} from '../../src/automesh.ts';
import {
  AUTO_CASES,
  DIAGONAL_POCKET_SIDE,
  diagonalPocketMask,
  examplePolicy,
  matrixRegion,
  permissivePolicy,
  permissiveSyntheticPolicy,
  SMALL_STRIP_MASK,
  SPECK_RULE_PX,
  speckMask,
  squareRegion,
  STRIP_MASK,
  syntheticPolicy,
  TWO_PIECES_MASK,
} from '../../fixtures/automesh.ts';
import {
  BLOCKED_LABEL,
  barsOf,
  classify,
  type Counts as MatrixCounts,
  countsCell,
  geometryRow,
  lossAgainstOriginal,
  quietLabel,
  stretchOf,
  verdictText,
} from '../../tools/auto_matrix.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import { rigImages, rigParts } from '../../fixtures/rig.ts';
import { type AutoMeshReport } from '../../src/rig.ts';
import type { AutoMeshSuiteDependencies, MotionStageRun } from '../../selftest.ts';
import { autoGeometry } from './auto-mesh-geometry.ts';

export interface AutoMeshMatrixDeps extends Pick<AutoMeshSuiteDependencies, 'autoRigConfig' | 'buildRig' | 'contourRigConfig' | 'motionStage' | 'ROOT' | 'scanText' | 'temp' | 'TEXT_FILE' | 'treeFiles'> {
  say: (name: string, ok: boolean, detail: string, why: string) => void;
  load: (c: Record<string, unknown>) => PartsError | null;
  lines: (e: PartsError | null) => string;
  AT: string;
}

export function runAutoMeshMatrixControls({
  say, load, lines, AT, autoRigConfig, buildRig, contourRigConfig, motionStage, ROOT, scanText, temp, TEXT_FILE, treeFiles,
}: AutoMeshMatrixDeps): void {
  // ---- the evaluation matrix (issue #126 items 4-5; tools/auto_matrix.ts, fixtures/automesh.ts) ----
  const still = (): number => 0;

  // AM30 — the permissive policy's loss figure: a speck left out is counted against the ORIGINAL mask, by hand.
  const g30 = geometryRow('speck3', speckMask(3), permissiveSyntheticPolicy(8), null, null, still);
  const erased30 = g30.mesh === null ? null : lossAgainstOriginal(STRIP_MASK, g30.mesh.points, g30.mesh.triangles);
  const cov30 = g30.rows.find((r) => r.code === 'MQ_COVERAGE');
  const strict30 = geometryRow('speck3', speckMask(3), syntheticPolicy(8), null, null, still);
  say(
    'AM30_THE_PERMISSIVE_LOSS_FIGURE_COUNTS_A_LEFT_OUT_SPECK_AGAINST_THE_ORIGINAL_IMAGE',
    g30.verdict.kind === 'accepted' &&
      g30.strayIslands === 1 &&
      g30.strayPixels === 3 &&
      g30.lossResult?.artPixels === 2243 &&
      g30.lossResult.uncovered === 3 &&
      g30.lossResult.share === 3 / 2243 &&
      cov30?.value === 2240 / 2243 &&
      erased30?.uncovered === 0 &&
      strict30.verdict.kind === 'refused' &&
      strict30.verdict.code === 'CONTOUR_ONE_ISLAND' &&
      strict30.verdict.detail.includes('3 px at (62, 45)'),
    `permissive: ${verdictText(g30.verdict)}, specks ${g30.strayIslands} (${g30.strayPixels} px), loss ${g30.lossResult?.uncovered} of ${g30.lossResult?.artPixels} (by hand 3 of 2240 + 3), rigc MQ_COVERAGE ${cov30?.value} (by hand 2240/2243); planted: the same mesh read against the speck-erased mask -> ${erased30?.uncovered} uncovered; strict: ${verdictText(strict30.verdict)}`,
    'the owner\'s condition 1: the final measurement is the original image at alpha >= 1; a mask with the speck erased reads 0 and would hide the loss. The speck sits 3 px right of the block, past the margin-1 outline (x <= 61), and with no region the result\'s vertices are source vertices, so no triangle can reach its centres',
  );

  // AM31 — the speck rule: an island at the rule is left out, one pixel over it is a piece and refuses by name.
  const g31a = geometryRow('speck4', speckMask(SPECK_RULE_PX), permissiveSyntheticPolicy(8), null, null, still);
  const g31b = geometryRow('speck5', speckMask(SPECK_RULE_PX + 1), permissiveSyntheticPolicy(8), null, null, still);
  say(
    'AM31_THE_SPECK_RULE_LEAVES_OUT_AN_ISLAND_AT_4_PX_AND_REFUSES_ONE_AT_5_PX_BY_NAME',
    SPECK_RULE_PX === 4 &&
      g31a.verdict.kind === 'accepted' &&
      g31a.strayPixels === 4 &&
      g31a.lossResult?.uncovered === 4 &&
      g31b.verdict.kind === 'refused' &&
      g31b.verdict.code === 'CONTOUR_ONE_ISLAND' &&
      g31b.verdict.detail.includes('5 px at (62, 43)') &&
      g31b.verdict.detail.includes('With stray 4 px declared'),
    `4 px: ${verdictText(g31a.verdict)}, loss ${g31a.lossResult?.uncovered}; 5 px: ${verdictText(g31b.verdict)}: ${g31b.verdict.kind === 'refused' ? g31b.verdict.detail.slice(0, 300) : ''}`,
    'the speck rule is a number of pixels stated before any part was measured (issue #106\'s stray 4): at or under it an island is a speck and counts as loss; over it, a piece, never dropped',
  );

  // AM32 — two real pieces are refused with both counts named; a rule large enough to swallow one is what would drop it.
  const g32 = geometryRow('pieces', TWO_PIECES_MASK, permissiveSyntheticPolicy(8), null, null, still);
  const swallow = permissiveSyntheticPolicy(8);
  const g32p = geometryRow('pieces', TWO_PIECES_MASK, { ...swallow, source: { ...swallow.source, stray: 256 }, sourceBounds: { ...swallow.sourceBounds, minCoverage: 0 }, targets: { ...swallow.targets, artFit: { ...swallow.targets.artFit, minCoverage: 0 } } }, null, null, still);
  say(
    'AM32_TWO_REAL_PIECES_ARE_REFUSED_WITH_BOTH_COUNTS_NAMED_AND_NEVER_DROPPED_AS_SPECKS',
    g32.verdict.kind === 'refused' && g32.verdict.code === 'CONTOUR_ONE_ISLAND' && g32.verdict.detail.includes('400 px') && g32.verdict.detail.includes('256 px') && g32p.verdict.kind === 'accepted' && g32p.lossResult?.uncovered === 256,
    `rule 4: ${verdictText(g32.verdict)}: ${g32.verdict.kind === 'refused' ? g32.verdict.detail.slice(0, 200) : ''}; planted rule 256 with no coverage floor: ${verdictText(g32p.verdict)}, loss ${g32p.lossResult?.uncovered} px (by hand 256: the whole second piece)`,
    'the owner\'s condition 1: the demo\'s earring is two real pieces; it stays refused under the stated rule, and the plant shows what a rule sized to the piece would silently cost',
  );

  // AM33 — the three counts: (a) as handed in, (b) rig-c's count of the gated source, (c) = (b) - removed + inserted.
  const tracked33: MatrixCounts = { boundary: 7, interior: 5, triangles: 9, bindings: 0, meanInfluences: 0 };
  const g33 = geometryRow('small', SMALL_STRIP_MASK, { ...syntheticPolicy(2), regions: [squareRegion(12, 10, 4, 2)] }, null, tracked33, still);
  const src33 = autoSource('small', SMALL_STRIP_MASK, { ...syntheticPolicy(2), regions: [squareRegion(12, 10, 4, 2)] });
  const vOf = (c: MatrixCounts | null): number => (c === null ? -1 : c.boundary + c.interior);
  const identity = (row: { source: MatrixCounts | null; result: MatrixCounts | null; removed: number | null; inserted: number | null }): boolean => vOf(row.result) === vOf(row.source) - (row.removed ?? 0) + (row.inserted ?? 0);
  say(
    'AM33_A_ROW_CARRIES_THREE_COUNTS_AND_THE_RESULT_IS_THE_SOURCE_LESS_REMOVED_PLUS_INSERTED',
    g33.tracked === tracked33 &&
      !Array.isArray(src33) &&
      g33.source?.boundary === src33.report.boundaryVertices &&
      g33.source.interior === src33.report.interiorVertices &&
      g33.source.triangles === src33.report.triangles &&
      (g33.inserted ?? 0) > 0 &&
      (g33.removed ?? 0) > 0 &&
      identity(g33) &&
      !identity({ ...g33, source: tracked33 }),
    `(a) ${countsCell(g33.tracked)}; (b) ${countsCell(g33.source)} (the contour source's own report: ${Array.isArray(src33) ? 'refused' : `${src33.report.boundaryVertices}+${src33.report.interiorVertices} / ${src33.report.triangles}`}); (c) ${countsCell(g33.result)}; removed ${g33.removed}, inserted ${g33.inserted}; planted (a) in (b)'s place breaks the identity`,
    'the owner\'s condition 2: 1704 -> 796 was the whole pipeline; a row keeps the source\'s choice (a -> b) apart from the reducer\'s (b -> c), and (c) must follow from (b) by the report\'s own changes',
  );

  // AM34 — a declared region on the fixture: interior vertices inserted, and every edge meeting the region within L0 on an independent reading.
  let over34 = -1;
  let meeting34 = 0;
  if (g33.mesh !== null) {
    over34 = 0;
    const [x0, y0, x1, y1] = [10, 8, 14, 12];
    const inside = (x: number, y: number): boolean => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const meets = (a: [number, number], b: [number, number]): boolean => {
      if (inside(a[0], a[1]) || inside(b[0], b[1])) return true;
      for (let k = 1; k < 256; k++) {
        const t = k / 256;
        if (inside(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return true;
      }
      return false;
    };
    const tri = g33.mesh.triangles;
    const pts = g33.mesh.points;
    const seen = new Set<string>();
    for (let t = 0; t < tri.length; t += 3) {
      for (const [i, j] of [[tri[t], tri[t + 1]], [tri[t + 1], tri[t + 2]], [tri[t + 2], tri[t]]]) {
        const key = i < j ? `${i},${j}` : `${j},${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!meets(pts[i], pts[j])) continue;
        meeting34++;
        if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) > 2 + 1e-9) over34++;
      }
    }
  }
  const edge34 = g33.rows.find((r) => r.code === 'MQ_MAX_EDGE' && r.object.region === 'soft');
  say(
    'AM34_A_DECLARED_REGION_ON_THE_FIXTURE_INSERTS_INTERIOR_VERTICES_AND_HOLDS_EVERY_EDGE_IT_MEETS_TO_L0',
    g33.verdict.kind === 'accepted' && (g33.inserted ?? 0) > 0 && (g33.result?.interior ?? 0) > 0 && edge34?.state === 'pass' && (edge34.value ?? 99) <= 2 && meeting34 > 0 && over34 === 0,
    `${verdictText(g33.verdict)}; inserted ${g33.inserted}, interior ${g33.result?.interior}; MQ_MAX_EDGE ${edge34?.state} ${edge34?.value}; independent: ${meeting34} edge(s) meet the 4 px square (sampled at 1/256 of each edge), ${over34} longer than L0 2`,
    'the owner\'s condition 2: every accepted #131 result had 0 interior vertices, so local refinement was unverified; here the source spacing is L0 (2.19.0 refines only then), and the bound is read off the triangles, not off the report',
  );

  // AM35 — the verdict classes: only rig-c's named P16 refinement stop is "stopped"; every other refusal keeps its code.
  const g35 = geometryRow('tiny region, source spacing 14', STRIP_MASK, { ...syntheticPolicy(14), regions: [squareRegion(32, 24, 4, 2)] }, null, null, still);
  const p16Detail = g35.verdict.kind === 'accepted' ? '' : g35.verdict.detail;
  const coarse = AUTO_CASES.find((c) => c.name === 'tiny region, coarse source');
  const g35c = coarse === undefined ? null : geometryRow(coarse.name, coarse.mask, coarse.spec, null, null, still);
  const zero = classify({ code: 'AUTO_MESH_ACCEPTED', object: 'x', detail: 'MQ_MAX_EDGE[soft] (the refinement found no point of edge 256-284 strictly between its ends inside region "soft" or its band)' });
  const other = classify({ code: 'AUTO_MESH_TERMINATION', object: 'x', detail: 'vertex 1 lies 9 px beyond region "soft"\'s 2 px band — P16' });
  say(
    'AM35_ONLY_RIG_CS_NAMED_REFINEMENT_STOP_IS_MARKED_STOPPED_AND_EVERY_OTHER_REFUSAL_KEEPS_ITS_CODE',
    g35.verdict.kind === 'blocked' &&
      verdictText(g35.verdict) === "stopped by rig-c's refinement (P16)" &&
      BLOCKED_LABEL === verdictText(g35.verdict) &&
      !p16Detail.includes('MQ_DEGENERATE') &&
      g35c !== null &&
      g35c.verdict.kind === 'refused' &&
      zero.kind === 'refused' &&
      other.kind === 'refused' &&
      classify(null).kind === 'accepted',
    `source spacing 14: ${verdictText(g35.verdict)}, MQ_DEGENERATE named: ${p16Detail.includes('MQ_DEGENERATE')}; coarse source (spacing 12): ${g35c === null ? 'no case' : verdictText(g35c.verdict)}; planted transition-0 stop -> ${verdictText(zero)}; planted P16 words under another code -> ${verdictText(other)}`,
    'the brief: a row rig-c stops by name in its refinement (AUTO_MESH_ACCEPTED naming P16, an edge end beyond the band) is a limit of the installed rig-c, not a refusal on the part\'s merits, and is not pre-densified. The positive case is the coarse strip\'s region on a source at spacing 14, which stops on P16 with no degenerate triangle. The coarse strip itself (spacing 12) stopped on P16 through 2.32.0 with 26 degenerate triangles behind the stop; rig-c 2.32.1 (rigc#1311) refuses the degenerate insertion by name before P16 is reached, an author action (move the region), so it is held here as refused',
  );

  // AM36 — the strict policy is #131's, unchanged; the permissive one differs in exactly the stated numbers.
  const strict36 = examplePolicy(28);
  const hand36 = {
    source: { tolerance: 1, margin: 1, spacing: 28 },
    sourceBounds: { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 },
    targets: { artFit: { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 }, maxBoundaryDeviation: 1 },
    influences: { maxInfluences: 4, minWeight: 0 },
    budget: { maxCandidates: 5000 },
    minArtSamples: 1,
  };
  const leaves = (v: unknown, at = ''): Array<[string, unknown]> =>
    v !== null && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => leaves(x, at === '' ? k : `${at}.${k}`)) : [[at, v]];
  const diff = (a: unknown, b: unknown): string[] => {
    const la = new Map(leaves(a));
    const lb = new Map(leaves(b));
    return [...new Set([...la.keys(), ...lb.keys()])].filter((k) => la.get(k) !== lb.get(k)).sort();
  };
  const perm36 = permissivePolicy(28);
  const d36 = diff(strict36, perm36);
  const planted36 = diff(strict36, { ...perm36, targets: { ...perm36.targets, maxBoundaryDeviation: 2 } });
  say(
    'AM36_THE_STRICT_POLICY_IS_UNCHANGED_AND_THE_PERMISSIVE_ONE_DIFFERS_IN_EXACTLY_THE_STATED_NUMBERS',
    diff(strict36, hand36).length === 0 &&
      d36.join(',') === 'source.stray,sourceBounds.maxUndercut,sourceBounds.minCoverage,targets.artFit.maxUndercut,targets.artFit.minCoverage' &&
      perm36.source.stray === 4 &&
      perm36.targets.artFit.minCoverage === 0.995 &&
      perm36.sourceBounds.minCoverage === 0.995 &&
      perm36.targets.artFit.maxUndercut === null &&
      perm36.sourceBounds.maxUndercut === null &&
      planted36.length === 6 &&
      load(autoRigConfig((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.auto = JSON.parse(JSON.stringify(withPolicyMotion(permissivePolicy(4)))) as unknown))) === null,
    `strict against #131's numbers by hand: ${diff(strict36, hand36).join(', ') || 'no difference'}; permissive differs at ${d36.join(', ')}; planted boundary deviation 2 -> ${planted36.length} difference(s)`,
    'the owner\'s condition 1: the strict policy stays the control group; the permissive one is named and its three changes (stray 4 from #106; minCoverage = rig-c CONTOUR_MIN_COVERAGE 0.995; maxUndercut null, declared absent: measured and reported undeclared, not gated — AM40) were written before any part was measured, and with its motion block (withPolicyMotion, which the loader requires since #134) it loads as a config',
  );

  // AM37 — the matrix region: L0 = grid / 2, transition = radius = band, and the bound reaches the grid at the band's outer edge.
  const r37 = matrixRegion({ cx: 10.5, cy: 20.5, r: 27, band: 27 }, 28);
  const r37b = matrixRegion({ cx: 10.5, cy: 20.5, r: 65, band: 65 }, 36);
  say(
    'AM37_THE_MATRIX_REGION_ASKS_HALF_THE_GRID_AND_RELAXES_TO_THE_GRID_AT_THE_BANDS_OUTER_EDGE',
    r37.shape === 'circle' &&
      r37.bone === 'test_region' &&
      r37.maxEdgeLength === 14 &&
      r37.transition === 27 &&
      r37.band === 27 &&
      Math.abs(r37.maxEdgeLength + r37.grade * r37.transition - 28) < 1e-12 &&
      r37b.maxEdgeLength === 18 &&
      Math.abs(r37b.maxEdgeLength + r37b.grade * r37b.transition - 36) < 1e-12 &&
      r37b.minArtSamples === 1,
    `grid 28, r 27: L0 ${r37.maxEdgeLength}, transition ${r37.transition}, grade ${r37.grade}, L(transition) ${r37.maxEdgeLength + r37.grade * r37.transition} (by hand 28); grid 36, r 65: L0 ${r37b.maxEdgeLength}, L(transition) ${r37b.maxEdgeLength + r37b.grade * r37b.transition} (by hand 36)`,
    'the owner\'s condition 2: a declared region on real parts with its numbers written down and derived from the part\'s own grid and the #107 rule\'s radius, not tuned',
  );

  // AM38 — quiet: the one-minute load under 2 before AND after; 2.00 is not under 2, and an unread line is loaded.
  const up = (one: string): string => `13:00  up 1 day, 10 users, load averages: ${one} 3.10 3.20`;
  say(
    'AM38_A_TIMING_IS_QUIET_ONLY_WHEN_THE_ONE_MINUTE_LOAD_IS_UNDER_2_BEFORE_AND_AFTER',
    quietLabel(up('1.99'), up('0.40')) === 'quiet' &&
      quietLabel(up('2.00'), up('0.40')) === 'loaded' &&
      quietLabel(up('1.00'), up('2.50')) === 'loaded' &&
      quietLabel('no load here', up('1.00')) === 'loaded' &&
      quietLabel(' 10:00:00 up 3 days,  load average: 0.50, 0.40, 0.30', up('1.50')) === 'quiet',
    `1.99/0.40 ${quietLabel(up('1.99'), up('0.40'))}; 2.00/0.40 ${quietLabel(up('2.00'), up('0.40'))}; 1.00/2.50 ${quietLabel(up('1.00'), up('2.50'))}; unread ${quietLabel('no load here', up('1.00'))}; the other uptime format 0.50 ${quietLabel(' 10:00:00 up 3 days,  load average: 0.50, 0.40, 0.30', up('1.50'))}`,
    'the owner\'s condition 4: the #131 timing was read at load 10-90; a figure is called quiet only under 2 on both sides of it, and otherwise is printed as loaded',
  );

  // AM39 — the nine bars and the part's stretch, read off a check.json.
  const passing: Record<string, unknown> = { gate_spine_html_green: true, loop_max_diff: 0, seam_mean: 0.3, seam_px_over_40: 2 };
  for (const b of ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'CHAIN_LAG', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK']) passing[b] = { status: 'PASS' };
  passing.TEXTURE_STRETCH = { status: 'PASS', severity: 1.2, per_mesh: [{ slot: 'cloth', severity: 1.1, min_ratio: 0.95, min_at: 'edge 1-2', max_ratio: 1.1, max_at: 'edge 3-4' }] };
  const failing39 = { ...passing, seam_mean: 1.01, BLINK_NO_HOLE: { status: 'SKIP' }, TEXTURE_STRETCH: { status: 'FAIL', per_mesh: [{ slot: 'cloth', severity: 2.6, min_ratio: 0.38, min_at: 'edge 7-8', max_ratio: 1.0, max_at: 'edge 9-10' }] } };
  const b39 = barsOf(passing);
  const f39 = barsOf(failing39);
  say(
    'AM39_THE_NINE_BARS_ARE_READ_OFF_CHECK_JSON_AND_A_FAILING_STRETCH_IS_NAMED_WITH_THE_PARTS_SEVERITY',
    b39.passed === 9 &&
      b39.failing.length === 0 &&
      f39.passed === 6 &&
      f39.failing.join(',') === 'seam,TEXTURE_STRETCH' &&
      f39.skipped.join(',') === 'BLINK_NO_HOLE' &&
      stretchOf(passing, 'cloth')?.severity === 1.1 &&
      stretchOf(passing, 'cloth')?.at === 'max 1.1 at edge 3-4' &&
      stretchOf(failing39, 'cloth')?.at === 'min 0.38 at edge 7-8' &&
      stretchOf(passing, 'other') === null,
    `all pass: ${b39.passed}; planted seam 1.01, a SKIP and a FAIL: ${f39.passed} passed, failing ${f39.failing.join(', ')}, skipped ${f39.skipped.join(', ')}; stretch ${JSON.stringify(stretchOf(failing39, 'cloth'))}`,
    'the brief: the full-build check outcome per switched part (9 bars) and TEXTURE_STRETCH severity per part; a bar that did not measure is not counted as passed',
  );

  // AM40 — issue #126 and rigc#1254, from rig-c 2.21.0: a bound declared absent (`null`) loads, reaches rig-c as null,
  // comes back `undeclared` with its value, and the part is accepted on its other rows. The fixture is AM30's: the
  // 56x40 block with a 3 px speck the permissive policy leaves out, so its undercut is above 0 and a bound of 0 refuses
  // it. By hand: an uncovered art pixel's centre lies at least 1 px from any covered one (centres are a whole pixel
  // apart), and every block pixel is covered (MQ_COVERAGE 2240/2243, AM30), so the farthest speck pixel (62, 47) is at
  // most 5 px from the block's corner pixel (59, 43): 1 <= undercut <= 5.
  const art40 = permissiveSyntheticPolicy(8);
  const loads40 = load(
    autoRigConfig((_c, a) => {
      (a.sourceBounds as Record<string, unknown>).maxUndercut = null;
      ((a.targets as Record<string, unknown>).artFit as Record<string, unknown>).maxUndercut = null;
    }),
  );
  const g40 = autoGeometry('speck3', speckMask(3), art40);
  const z40 = autoGeometry('speck3', speckMask(3), { ...art40, sourceBounds: { ...art40.sourceBounds, maxUndercut: 0 }, targets: { ...art40.targets, artFit: { ...art40.targets.artFit, maxUndercut: 0 } } });
  const rows40 = typeof g40 === 'string' ? [] : residuals(g40.ran.report);
  const under40 = rows40.find((r) => r.code === 'MQ_UNDERCUT' && r.region === null);
  const others40 = rows40.filter((r) => r.bound !== null);
  const zText40 = typeof z40 === 'string' ? z40 : z40.verdict.accepted ? 'accepted' : `${z40.verdict.problem.code} ${z40.verdict.problem.detail}`;
  say(
    'AM40_A_NULL_ART_BOUND_LOADS_REACHES_RIG_C_AS_NULL_COMES_BACK_UNDECLARED_AND_THE_PART_IS_ACCEPTED_ON_ITS_OTHER_ROWS',
    loads40 === null &&
      typeof g40 !== 'string' &&
      art40.targets.artFit.maxUndercut === null &&
      art40.sourceBounds.maxUndercut === null &&
      g40.input.targets.artFit.maxUndercut === null &&
      g40.input.sourceBounds.maxUndercut === null &&
      g40.verdict.accepted &&
      under40 !== undefined &&
      under40.state === 'undeclared' &&
      under40.bound === null &&
      under40.value !== null &&
      under40.value >= 1 &&
      under40.value <= 5 &&
      others40.length > 0 &&
      others40.every((r) => r.state === 'pass') &&
      zText40.includes('MQ_UNDERCUT') &&
      zText40.includes(`${under40.value} against <= 0`) &&
      !zText40.startsWith('accepted'),
    `loader: ${lines(loads40)}; handed to rig-c: targets.artFit.maxUndercut ${typeof g40 === 'string' ? g40 : String(g40.input.targets.artFit.maxUndercut)}, sourceBounds.maxUndercut ${typeof g40 === 'string' ? '-' : String(g40.input.sourceBounds.maxUndercut)}; verdict ${typeof g40 === 'string' ? g40 : g40.verdict.accepted ? 'accepted' : 'refused'}; MQ_UNDERCUT ${JSON.stringify(under40)} (by hand 1 to 5); bounded rows ${others40.map((r) => `${r.code} ${r.state}`).join(', ')}; planted maxUndercut 0: ${zText40.slice(0, 260)}`,
    'issue #126 (the owner\'s ruling on the stand-in number) and rigc#1254: an explicit "not bounded" agreed with rigc replaces the number that stood in for it; the value is still measured and reported, the row is undeclared and gates nothing, and the same part under a numeric bound of 0 is refused naming the same value, so the acceptance is the null\'s and nothing else\'s',
  );

  // AM41 — the loader: null accepted on each of the four bound fields alone; each left out refused by name; minCoverage
  // takes no null; a bound that is neither a number at or above 0 nor null is refused, naming null as the other form.
  const fields41 = ['sourceBounds.maxOvershoot', 'sourceBounds.maxUndercut', 'targets.artFit.maxOvershoot', 'targets.artFit.maxUndercut'] as const;
  const block41 = (a: Record<string, unknown>, f: string): Record<string, unknown> =>
    f.startsWith('sourceBounds') ? (a.sourceBounds as Record<string, unknown>) : ((a.targets as Record<string, unknown>).artFit as Record<string, unknown>);
  const leaf41 = (f: string): string => f.slice(f.lastIndexOf('.') + 1);
  const nulls41 = fields41.map((f) => [f, load(autoRigConfig((_c, a) => (block41(a, f)[leaf41(f)] = null)))] as const);
  const absent41 = fields41.map((f) => [f, load(autoRigConfig((_c, a) => delete block41(a, f)[leaf41(f)]))] as const);
  const wrong41 = fields41.map((f) => [f, load(autoRigConfig((_c, a) => (block41(a, f)[leaf41(f)] = 'none')))] as const);
  const cov41 = load(autoRigConfig((_c, a) => ((a.sourceBounds as Record<string, unknown>).minCoverage = null)));
  const one41 = (e: PartsError | null, code: string, f: string): boolean => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === `${AT}.${f}`;
  say(
    'AM41_THE_LOADER_TAKES_NULL_ON_EACH_OF_THE_FOUR_ART_BOUNDS_AND_STILL_REFUSES_EACH_LEFT_OUT_BY_NAME',
    nulls41.every(([, e]) => e === null) &&
      absent41.every(([f, e]) => one41(e, 'CONFIG_FIELD_PRESENT', f)) &&
      wrong41.every(([f, e]) => one41(e, 'CONFIG_FIELD_TYPE', f) && (e?.problems[0].detail ?? '').includes('or null (declared absent')) &&
      one41(cov41, 'CONFIG_FIELD_TYPE', 'sourceBounds.minCoverage'),
    `null: ${nulls41.map(([f, e]) => `${f} ${lines(e)}`).join('; ')} || left out: ${absent41.map(([f, e]) => `${f} ${lines(e)}`).join('; ').slice(0, 700)} || "none": ${wrong41.map(([, e]) => lines(e)).join('; ').slice(0, 500)} || minCoverage null: ${lines(cov41)}`,
    'rig-c 2.21.0\'s contract, read in this loader too: null is "declared absent: measured and reported, not bounded"; a field left out cannot be told from a forgotten one, so it stays a refusal (never invent a value), and minCoverage has no absent form',
  );

  // AM42 — the row: settings echo the null, the residual carries rig-c's `undeclared` with its value and no bound, and
  // worst_residual never picks it — planted: the same row given a bound of 1 px is picked at once (its value is above 1).
  const raw42 = autoRigConfig((_c, a) => {
    (a.sourceBounds as Record<string, unknown>).maxUndercut = null;
    ((a.targets as Record<string, unknown>).artFit as Record<string, unknown>).maxUndercut = null;
  });
  const refused42 = load(raw42);
  const row42 = refused42 !== null ? undefined : buildRig(parseConfig(raw42), rigParts(), rigImages()).meshReport.find((m): m is AutoMeshReport => 'mode' in m && m.mode === 'auto');
  const u42 = row42?.residuals.find((r) => r.code === 'MQ_UNDERCUT' && r.region === null);
  const planted42 = under40 === undefined ? null : worstResidual([...rows40.filter((r) => r !== under40), { ...under40, state: 'fail', bound: { op: '<=', value: 1 } }]);
  say(
    'AM42_THE_ROW_ECHOES_THE_NULL_CARRIES_THE_UNDECLARED_RESIDUAL_WITH_ITS_VALUE_AND_WORST_RESIDUAL_NEVER_PICKS_IT',
    row42 !== undefined &&
      row42.settings.sourceBounds.maxUndercut === null &&
      row42.settings.targets.artFit.maxUndercut === null &&
      typeof row42.settings.targets.artFit.maxOvershoot === 'number' &&
      u42 !== undefined &&
      u42.state === 'undeclared' &&
      u42.bound === null &&
      typeof u42.value === 'number' &&
      row42.worst_residual !== null &&
      row42.worst_residual.code !== 'MQ_UNDERCUT' &&
      under40 !== undefined &&
      worstResidual(rows40)?.code !== 'MQ_UNDERCUT' &&
      planted42?.code === 'MQ_UNDERCUT',
    `${refused42 === null ? '' : `loader: ${lines(refused42)}; `}settings ${JSON.stringify(row42?.settings.sourceBounds)} / ${JSON.stringify(row42?.settings.targets.artFit)}; residual ${JSON.stringify(u42)}; worst ${row42?.worst_residual?.code ?? 'none'}; on AM40's rows worst ${worstResidual(rows40)?.code ?? 'none'}; planted bound 1 on the undercut row -> worst ${planted42?.code ?? 'none'} (used ${planted42?.used})`,
    'the owner\'s ruling: keep reporting the value and mark the row not bounded; mesh_report.json carries rig-c\'s row as rig-c reports it, and the worst residual is "nearest its bound", which a row with none cannot be',
  );

  // AM43 — the build line: each null art bound prints its value and "(not bounded)" after the worst residual; a config
  // with numbers prints none (the line it always printed). The pure clause reads the first MQ_OVERSHOOT row (rig-c's
  // gated 8-connected reading), never the 4-connected twin it reports after it — planted with two.
  const root43 = temp('am43');
  try {
    const num43 = motionStage(join(root43, 'num'), autoRigConfig());
    const both43 = motionStage(
      join(root43, 'null'),
      autoRigConfig((_c, a) => {
        for (const b of [a.sourceBounds as Record<string, unknown>, (a.targets as Record<string, unknown>).artFit as Record<string, unknown>]) {
          b.maxUndercut = null;
          b.maxOvershoot = null;
        }
      }),
    );
    const line43 = (r: MotionStageRun): string => r.log.find((l) => l.includes('mesh cloth')) ?? '';
    const row43 = both43.rows.find((m): m is AutoMeshReport => 'mode' in m && m.mode === 'auto');
    const val43 = (code: string): number | null | undefined => row43?.residuals.find((x) => x.code === code && x.region === null)?.value;
    const twin43: Residual[] = [
      { code: 'MQ_OVERSHOOT', region: null, state: 'undeclared', value: 1, bound: null, unit: 'px' },
      { code: 'MQ_OVERSHOOT', region: null, state: 'undeclared', value: 2, bound: null, unit: 'px' },
      { code: 'MQ_UNDERCUT', region: null, state: 'undeclared', value: 0.5, bound: null, unit: 'px' },
    ];
    say(
      'AM43_THE_BUILD_LINE_PRINTS_EACH_NULL_BOUNDS_VALUE_AS_NOT_BOUNDED_AND_A_NUMERIC_CONFIG_PRINTS_NONE',
      num43.e === null &&
        both43.e === null &&
        line43(num43).includes('; worst ') &&
        !line43(num43).includes('not bounded') &&
        typeof val43('MQ_OVERSHOOT') === 'number' &&
        typeof val43('MQ_UNDERCUT') === 'number' &&
        // rig-c 2.29.0: the load, the other undeclared reading the line prints, follows the unbounded art rows (MO46).
        line43(both43).includes(`; overshoot ${val43('MQ_OVERSHOOT')} (not bounded); undercut ${val43('MQ_UNDERCUT')} (not bounded); deform load ${val43('MQ_DEFORM_LOAD')} px (undeclared); motion `) &&
        unboundedClause(twin43, { maxOvershoot: null, maxUndercut: null }) === '; overshoot 1 (not bounded); undercut 0.5 (not bounded)' &&
        unboundedClause(twin43, { maxOvershoot: 3, maxUndercut: 0 }) === '' &&
        unboundedClause(twin43, { maxOvershoot: 3, maxUndercut: null }) === '; undercut 0.5 (not bounded)',
      `numbers: ${line43(num43).trim()} || both null: ${line43(both43).trim()} ${lines(both43.e)} || planted twin rows: "${unboundedClause(twin43, { maxOvershoot: null, maxUndercut: null })}"`,
      'an agent reading the build cannot open mesh_report.json to learn that a bound was absent: the line says so beside the bounded ones, and an input that declares numbers prints what it printed before',
    );
  } finally {
    rmSync(root43, { recursive: true, force: true });
  }

  // AM44 — no number stands in for "not bounded": both permissive policies carry null, and no text file of the tree
  // holds the retired stand-in, ceil(MAX_SIDE x sqrt 2), as a whole number, nor its retired constant's name. Planted: a
  // file holding either is named; a decimal that merely contains the digits (a tracked rig.json carries 0.1 followed
  // by them) is not.
  const sentinel44 = Math.ceil(MAX_SIDE * Math.SQRT2);
  const name44 = ['PERMISSIVE', 'MAX', 'UNDERCUT'].join('_');
  const token44 = new RegExp(`(?<![0-9.])${sentinel44}(?![0-9.])`);
  const test44 = (text: string): string | null => {
    const at = text.search(token44);
    if (at >= 0) return `the number ${sentinel44} at offset ${at}`;
    const n = text.indexOf(name44);
    return n >= 0 ? `${name44} at offset ${n}` : null;
  };
  const tree44 = treeFiles()
    .filter((f) => TEXT_FILE.test(f))
    .map((f) => [f, readFileSync(join(ROOT, f), 'utf8')] as const);
  const hits44 = scanText(tree44, test44);
  const plantHits44 = scanText(
    [
      ['planted.ts', `const fit = { maxUndercut: ${sentinel44} };`],
      ['planted.md', `uses ${name44} here`],
      ['near.json', `[0.1${sentinel44}, 1${sentinel44}0]`],
    ],
    test44,
  );
  say(
    'AM44_NO_NUMBER_STANDS_IN_FOR_NOT_BOUNDED_ANYWHERE_IN_THE_TREE',
    [permissivePolicy(8), permissiveSyntheticPolicy(8)].every((p) => p.sourceBounds.maxUndercut === null && p.targets.artFit.maxUndercut === null) &&
      tree44.length > 0 &&
      hits44.length === 0 &&
      plantHits44.length === 2 &&
      plantHits44[0].startsWith('planted.ts') &&
      plantHits44[1].startsWith('planted.md'),
    `${tree44.length} text files scanned for ${sentinel44} (= ceil(${MAX_SIDE} x sqrt 2)) and ${name44}; hits ${hits44.join('; ') || 'none'}; planted -> ${plantHits44.join('; ')}`,
    'issue #126: the stand-in is retired, not renamed; a large number in a bound reads as a measured limit, and the next session would copy it',
  );

  // AM45 — the automatic mode's source gate reads overshoot 8-connected, the fill rig-c's admission reads: on a pocket
  // of background joined to the outside only at a corner (fixtures/automesh.ts, by hand 4 at 8 and 1 at 4) autoSource
  // refuses with this package's CONTOUR_OVERSHOOT naming 4, and the source the 4-connected reading would have passed is
  // refused by rig-c's reduceMesh naming the same 4 — so the two gates now read one number. Positive: a block with no
  // such pocket builds at 8, its report says 8, and its overshoot is the 4-connected reading's.
  const pocket45 = diagonalPocketMask();
  const policy45 = syntheticPolicy(8);
  const src45 = autoSource('pocket', pocket45, policy45);
  const srcParams45: ContourParams = { threshold: AUTO_THRESHOLD - 1, tolerance: policy45.source.tolerance, margin: policy45.source.margin, spacing: policy45.source.spacing, regions: [] };
  const at4_45 = contourMesh('pocket', pocket45, srcParams45);
  const admit45 = Array.isArray(at4_45) ? null : runReduction('pocket', autoReductionInput({ part: 'pocket', mask: pocket45, ox: 0, oy: 0, spec: policy45, source: at4_45, weights: null, boneOrder: [] }));
  const admitText45 = admit45 === null ? 'no 4-connected source' : 'code' in admit45 ? problemLine(admit45) : terminationText(admit45.report.termination);
  const hand45 = (DIAGONAL_POCKET_SIDE + 1) / 2;
  const strip45 = autoSource('strip', STRIP_MASK, policy45);
  const strip4_45 = contourMesh('strip', STRIP_MASK, { ...srcParams45, spacing: policy45.source.spacing });
  const srcText45 = Array.isArray(src45) ? src45.map(problemLine).join('; ') : `built, overshoot ${src45.report.overshoot}`;
  say(
    'AM45_THE_AUTO_SOURCE_GATE_READS_OVERSHOOT_8_CONNECTED_AND_REFUSES_WHAT_RIG_C_ADMISSION_REFUSES_WITH_THE_SAME_NUMBER',
    AUTO_SOURCE_FIT_CONNECTIVITY === 8 &&
      Array.isArray(src45) &&
      src45.length === 1 &&
      src45[0].code === 'CONTOUR_OVERSHOOT' &&
      src45[0].detail.startsWith(`the mesh reaches ${hand45} px past the art (the background flooded 8-connected`) &&
      admitText45.includes('REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') &&
      admitText45.includes(`MQ_OVERSHOOT is ${hand45} against <= ${policy45.sourceBounds.maxOvershoot}`) &&
      !Array.isArray(strip45) &&
      !Array.isArray(strip4_45) &&
      strip45.report.fitConnectivity === 8 &&
      strip45.report.overshoot === strip4_45.report.overshoot,
    `AUTO_SOURCE_FIT_CONNECTIVITY ${AUTO_SOURCE_FIT_CONNECTIVITY}; pocket: autoSource ${srcText45} (by hand ${hand45}); the 4-connected source handed to reduceMesh: ${admitText45.slice(0, 400)}; strip: ${Array.isArray(strip45) ? strip45.map(problemLine).join('; ') : `built at ${strip45.report.fitConnectivity}, overshoot ${strip45.report.overshoot}`} against ${Array.isArray(strip4_45) ? 'refused' : strip4_45.report.overshoot} at 4`,
    'rig-c 2.23.0 (rigc#1262): measureAuthoredMeshFit at connectivity 8 is the fill MQ_OVERSHOOT and reduceMesh\'s admission read; a source this package gates at 4 could pass here and be refused by rig-c naming a number this package never printed (sample/hair_back, 2 px at 4 and 5.09902 at 8)',
  );

  // AM46 — the contour gate itself: the pocket passes at 4 (overshoot 1, by hand) and fails at 8 (4, by hand), whether
  // read through contourMesh or contourFit; 4 is the default and the contour mode declares nothing (its report carries
  // no fitConnectivity, src/rig.ts's call names none); a connectivity other than 4 or 8 is refused by name.
  const c4_46 = contourMesh('pocket', pocket45, { ...srcParams45, tolerance: 0 });
  const c8_46 = contourMesh('pocket', pocket45, { ...srcParams45, tolerance: 0, fitConnectivity: 8 });
  const cx4_46 = contourMesh('pocket', pocket45, { ...srcParams45, tolerance: 0, fitConnectivity: 4 });
  const c6_46 = contourMesh('pocket', pocket45, { ...srcParams45, fitConnectivity: 6 as unknown as 4 });
  const fitDefault46 = Array.isArray(c4_46) ? null : contourFit('pocket', pocket45, 0, { margin: 1, tolerance: 0 }, c4_46.vertices, c4_46.triangles);
  const fit8_46 = Array.isArray(c4_46) ? null : contourFit('pocket', pocket45, 0, { margin: 1, tolerance: 0 }, c4_46.vertices, c4_46.triangles, 8);
  const rigSrc46 = readFileSync(join(ROOT, 'src', 'rig.ts'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('contourMesh(p.name'));
  const withoutKey46 = (r: Record<string, unknown>): string => JSON.stringify({ ...r, fitConnectivity: undefined });
  say(
    'AM46_A_DIAGONAL_ONLY_BACKGROUND_POCKET_PASSES_THE_CONTOUR_GATE_AT_4_AND_FAILS_IT_AT_8_AND_THE_CONTOUR_MODE_KEEPS_4',
    !Array.isArray(c4_46) &&
      c4_46.report.overshoot === 1 &&
      !('fitConnectivity' in c4_46.report) &&
      !Array.isArray(cx4_46) &&
      cx4_46.report.fitConnectivity === 4 &&
      withoutKey46({ ...cx4_46.report }) === withoutKey46({ ...c4_46.report }) &&
      Array.isArray(c8_46) &&
      c8_46.length === 1 &&
      c8_46[0].code === 'CONTOUR_OVERSHOOT' &&
      c8_46[0].detail.startsWith(`the mesh reaches ${hand45} px past the art`) &&
      fitDefault46 !== null &&
      fitDefault46.problems.length === 0 &&
      fitDefault46.overshoot === 1 &&
      fit8_46 !== null &&
      fit8_46.overshoot === hand45 &&
      fit8_46.problems.some((p) => p.code === 'CONTOUR_OVERSHOOT') &&
      Array.isArray(c6_46) &&
      c6_46.some((p) => p.code === 'CONTOUR_PARAMETER' && p.object.endsWith('fitConnectivity')) &&
      rigSrc46.length === 1 &&
      !rigSrc46[0].includes('fitConnectivity'),
    `contourMesh at the default: ${Array.isArray(c4_46) ? c4_46.map(problemLine).join('; ') : `overshoot ${c4_46.report.overshoot}, fitConnectivity ${'fitConnectivity' in c4_46.report ? c4_46.report.fitConnectivity : 'absent'}`} (by hand 1); at 8: ${Array.isArray(c8_46) ? c8_46.map(problemLine).join('; ') : 'built'} (by hand ${hand45}); contourFit default ${fitDefault46?.overshoot} / at 8 ${fit8_46?.overshoot}; at 6: ${Array.isArray(c6_46) ? c6_46.map(problemLine).join('; ') : 'built'}; src/rig.ts contour call(s): ${rigSrc46.length}, naming a connectivity: ${rigSrc46.some((l) => l.includes('fitConnectivity'))}`,
    'measured on the three public examples before choosing: no contour part changes verdict at 8, but the contour mode\'s mesh is admitted by nothing that reads 8, and moving it would change mesh_report.json and the meaning of every user\'s contour config with such a pocket; it keeps the reading it has always had',
  );

  // AM47 — the row records the connectivity: the auto row's source.contour says 8; a contour-mode row says nothing (its
  // bytes are the ones it always wrote). Planted: the auto row's report with the key removed, and with 4, are both read
  // as not 8 by the same reader.
  const read47 = (r: object): string => ('fitConnectivity' in r ? String((r as { fitConnectivity: unknown }).fitConnectivity) : 'missing');
  const dropped47 = (r: object): object => {
    const c: Record<string, unknown> = { ...r };
    delete c.fitConnectivity;
    return c;
  };
  const auto47 = buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages()).meshReport.find((m): m is AutoMeshReport => 'mode' in m && m.mode === 'auto');
  const contour47 = buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages()).meshReport.find((m) => 'mode' in m && m.mode === 'contour');
  const contourRep47: object | undefined = contour47 !== undefined && 'contour' in contour47 ? contour47.contour : undefined;
  const planted47 = auto47 === undefined ? [] : [read47({ ...auto47.source.contour, fitConnectivity: undefined }), read47(dropped47(auto47.source.contour)), read47({ ...auto47.source.contour, fitConnectivity: 4 })];
  say(
    'AM47_THE_AUTO_ROW_RECORDS_THE_CONNECTIVITY_ITS_SOURCE_WAS_GATED_AT_AND_A_CONTOUR_ROW_RECORDS_NONE',
    auto47 !== undefined &&
      read47(auto47.source.contour) === '8' &&
      contourRep47 !== undefined &&
      read47(contourRep47) === 'missing' &&
      planted47.length === 3 &&
      planted47.every((v) => v !== '8'),
    `auto row source.contour.fitConnectivity: ${auto47 === undefined ? 'no auto row' : read47(auto47.source.contour)}; contour row: ${contourRep47 === undefined ? 'no contour row' : read47(contourRep47)}; planted (undefined, removed, 4): ${planted47.join(', ')}`,
    'mesh_report.json is what an agent reads when it cannot see the mesh: which fill the overshoot figure was taken against is part of the figure, and the contour mode, which did not change, writes what it wrote',
  );
}
