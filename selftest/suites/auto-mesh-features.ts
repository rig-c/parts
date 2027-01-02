/** Auto-mesh feature-contour (FC01–FC07) and weight-rule (WX01–WX06) controls. */
import { type BoneEntry, parseConfig } from '../../src/config.ts';
import {
  BLINK as BLINK_FIXTURE,
  blinkFixture,
  blinkMask,
  blinkShare,
  boneOrigins,
  censusOf,
  edgeDisplacement,
  fixtureEnvelope,
  footprintsOn,
  holeCensus,
  jointsIn,
  motionAgainstSource,
  onRings,
  ringEdges,
  ringSamples,
  verdict as featureVerdict,
  type WeightedMesh,
} from '../../tools/feature_contour_survey.ts';
import { refreshControls } from '../../tools/feature_contour_refresh.ts';
import {
  affineFit,
  boneHeat,
  capFloor,
  columnsOf,
  footprintRegion,
  HEAT as WX_HEAT,
  heatAt,
  heaviestOf,
  l1,
  lidReading,
  localOffset,
  nearestRank as wxNearestRank,
  skinPoint,
} from '../../tools/weight_rule_survey.ts';
import { DEFAULT_LIMITS, MIN_WEIGHT } from '../../src/weights.ts';
import { type Mask, newMask, newRaster, type Raster } from '../../src/raster/index.ts';
import { rigConfig } from '../../fixtures/rig.ts';
import { regionWeight } from '../../src/localweights.ts';

const rasterFc = (w: number, h: number, cells: ReadonlyArray<readonly [number, number, number]>): Raster => {
    const r = newRaster(w, h);
    for (const [x, y, a] of cells) r.data.set([255, 255, 255, a], (y * w + x) * 4);
    return r;
  };
const blockFc = (w: number, h: number, x0: number, y0: number, bw: number, bh: number, alpha = 255): Array<[number, number, number]> => {
    const out: Array<[number, number, number]> = [];
    for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) if (x < w && y < h) out.push([x, y, alpha]);
    return out;
  };


export function runAutoMeshFeatureControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // FC01 — the hole census by hand: an 8x6 block at (1, 1) in 10x8 (48 px) with a 2x2 hole cleared at (3, 2) (4 px),
  // one pixel at alpha 5 at (6, 4) (art at >= 1, a hole at >= 8), a notch cleared at the block's edge (1, 3) — open to
  // the outside, so not a hole — and a 1 px island at (9, 7). At >= 1: one hole of 4 px, box (3, 2) 2x2, two islands;
  // at >= 8: two holes, 4 + 1 = 5 px, the larger first. The positive control, the bare block, has no hole.
  const plantedFc01 = blockFc(10, 8, 1, 1, 8, 6)
    .filter(([x, y]) => !((x === 3 || x === 4) && (y === 2 || y === 3)) && !(x === 1 && y === 3))
    .map(([x, y, a]): [number, number, number] => (x === 6 && y === 4 ? [x, y, 5] : [x, y, a]));
  plantedFc01.push([9, 7, 255]);
  const bare01 = rasterFc(10, 8, blockFc(10, 8, 1, 1, 8, 6));
  const at1Fc01 = holeCensus(rasterFc(10, 8, plantedFc01), 1);
  const at8Fc01 = holeCensus(rasterFc(10, 8, plantedFc01), 8);
  const bare1Fc01 = holeCensus(bare01, 1);
  say(
    'FC01_THE_HOLE_CENSUS_COUNTS_ENCLOSED_TRANSPARENT_COMPONENTS_AT_EACH_THRESHOLD_AND_NOT_A_NOTCH_OPEN_TO_THE_OUTSIDE',
    JSON.stringify(at1Fc01) === JSON.stringify({ threshold: 1, islands: 2, holes: [{ px: 4, box: [3, 2, 2, 2] }], holePixels: 4 }) &&
      JSON.stringify(at8Fc01) === JSON.stringify({ threshold: 8, islands: 2, holes: [{ px: 4, box: [3, 2, 2, 2] }, { px: 1, box: [6, 4, 1, 1] }], holePixels: 5 }) &&
      bare1Fc01.holes.length === 0 && bare1Fc01.islands === 1 && holeCensus(bare01, 8).holes.length === 0,
    `planted at >= 1 ${JSON.stringify(at1Fc01)}; at >= 8 ${JSON.stringify(at8Fc01)}; bare block ${JSON.stringify(bare1Fc01)}`,
    "issue #160 item 1: the census counts what the filled-silhouette trace spans and discards — fillHoles' 4-connected flood from the border — at the source's alpha >= 1 and at the addendum's >= 8, so a pixel at alpha 5 is art at one and a hole at the other, and a notch open to the outside is never a hole",
  );

  // FC02 — footprints by hand: a base 8x8 block at (1, 1) in 10x10, placed at (0, 0). Above it: a 4x2 block at
  // (3, 4) — 8 px on the base, its outline inside the base 4 + 4 + 2 + 2 = 12 edges; a 3x1 strip at (7, 2) crossing
  // the base's right edge — 2 px on it (x 7 and 8), outline 3 edges at x 7 (left, up, down) + 2 at x 8 (up, down; its
  // right neighbour is off the silhouette) = 5; a 2x2 block at alpha 7 — under the footprint alpha, no footprint.
  // Through censusOf, a part listed BEFORE the base (drawn under it) puts no footprint on it, and the base puts one on
  // that part instead.
  const baseFc02 = { name: 'base', x: 0, y: 0, img: rasterFc(10, 10, blockFc(10, 10, 1, 1, 8, 8)) };
  const qFc02 = { name: 'q', x: 3, y: 4, img: rasterFc(4, 2, blockFc(4, 2, 0, 0, 4, 2)) };
  const stripFc02 = { name: 'strip', x: 7, y: 2, img: rasterFc(3, 1, blockFc(3, 1, 0, 0, 3, 1)) };
  const faintFc02 = { name: 'faint', x: 2, y: 2, img: rasterFc(2, 2, blockFc(2, 2, 0, 0, 2, 2, 7)) };
  const fpFc02 = footprintsOn(baseFc02, [qFc02, stripFc02, faintFc02]);
  const cfgFc02 = parseConfig(rigConfig());
  const rowsFc02 = censusOf('fixture', cfgFc02, [
    { ...qFc02, from: 'full:q' },
    { ...baseFc02, from: 'full:base' },
  ]);
  say(
    'FC02_A_FOOTPRINT_IS_A_LATER_PARTS_PIXELS_AT_ALPHA_8_ON_THE_FILLED_SILHOUETTE_WITH_ITS_OUTLINE_INSIDE_COUNTED_BY_HAND',
    JSON.stringify(fpFc02) === JSON.stringify([{ part: 'q', px: 8, line: 12 }, { part: 'strip', px: 2, line: 5 }]) &&
      rowsFc02[1].footprints.length === 0 &&
      JSON.stringify(rowsFc02[0].footprints) === JSON.stringify([{ part: 'base', px: 8, line: 0 }]),
    `footprints on the base ${JSON.stringify(fpFc02)}; through censusOf, q listed first: base gets ${JSON.stringify(rowsFc02[1].footprints)}, q gets ${JSON.stringify(rowsFc02[0].footprints)}`,
    'the census reads features from the parts drawn over a part: a part drawn under it is never a footprint on it, a footprint below alpha 8 is not counted, and a footprint covering the whole of a part has no outline inside it (line 0)',
  );

  // FC03 — joints and the verdict: on FC01's planted raster placed at (0, 0), a bone at (4.5, 4.5) is inside, a chain
  // "c" with links at (0.5, 0.5) (transparent: outside) and (3.5, 2.5) (in the 2x2 hole: inside, the silhouette is
  // filled), named c0 and c1 in points order; one at (1.5, 3.5) sits in the notch, open to the outside: outside. The
  // verdict: a footprint whose line is 0 supplies no contour.
  const partFc03 = { name: 'p', x: 0, y: 0, img: rasterFc(10, 8, plantedFc01) };
  const bonesFc03: BoneEntry[] = [
    { name: 'a', parent: 'root', at: [4.5, 4.5] },
    { chain: 'c', parent: 'a', points: [[0.5, 0.5], [3.5, 2.5]], tip: [6, 2] },
    { name: 'n', parent: 'root', at: [1.5, 3.5] },
  ];
  const originsFc03 = boneOrigins(bonesFc03);
  const jointsFc03 = jointsIn(partFc03, originsFc03);
  const fp0 = { part: 'x', px: 4, line: 0 };
  const fp3 = { part: 'x', px: 4, line: 3 };
  say(
    'FC03_A_JOINT_IS_A_DECLARED_ORIGIN_ON_THE_FILLED_SILHOUETTE_AND_THE_VERDICT_NEEDS_A_FOOTPRINT_LINE_ABOVE_0',
    JSON.stringify(originsFc03.map((o) => o.bone)) === JSON.stringify(['a', 'c0', 'c1', 'n']) &&
      JSON.stringify(jointsFc03) === JSON.stringify(['a', 'c1']) &&
      featureVerdict([], []) === 'neither' &&
      featureVerdict([fp0], []) === 'neither' &&
      featureVerdict([fp3], []) === 'footprints' &&
      featureVerdict([], ['a']) === 'joints' &&
      featureVerdict([fp0, fp3], ['a']) === 'footprints + joints',
    `origins ${JSON.stringify(originsFc03)}; inside ${JSON.stringify(jointsFc03)}; verdicts: none ${featureVerdict([], [])}, line 0 ${featureVerdict([fp0], [])}, line 3 ${featureVerdict([fp3], [])}, joint ${featureVerdict([], ['a'])}, both ${featureVerdict([fp0, fp3], ['a'])}`,
    'issue #160 addendum 2: per part, which feature contours the declared bones supply — an origin in a hole the source fills is inside the mesh, one in a notch open to the outside is not — and a footprint that draws no line inside the part supplies none',
  );

  // FC04 — the edge displacement by hand. Mesh A: the square (0,0)-(8,8) in two triangles, the lid's share 1 at y 0 and
  // 0 at y 8. The rule: 1 at y <= 3, (8 - y)/5 below. T = (0, 5). At (2, 3) A carries 1 - 3/8 = 0.625 against the
  // rule's 1: (1 - 0.625) * 5 = 1.875 px; at (6, 8) both are 0; (9, 9) is carried by no triangle and is counted, not
  // read as 0. Mesh B (planted): a vertex row at y 3, share 1 — it carries the kink, and the displacement is 0.
  const meshAFc: WeightedMesh = {
    points: [[0, 0], [8, 0], [8, 8], [0, 8]],
    triangles: [0, 1, 2, 0, 2, 3],
    weights: [[{ bone: 'lid', weight: 1 }], [{ bone: 'lid', weight: 1 }], [{ bone: 'root', weight: 1 }], [{ bone: 'root', weight: 1 }]],
  };
  const meshBFc: WeightedMesh = {
    points: [[0, 0], [8, 0], [8, 3], [0, 3], [8, 8], [0, 8]],
    triangles: [0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5],
    weights: [[{ bone: 'lid', weight: 1 }], [{ bone: 'lid', weight: 1 }], [{ bone: 'lid', weight: 1 }], [{ bone: 'lid', weight: 1 }], [{ bone: 'root', weight: 1 }], [{ bone: 'root', weight: 1 }]],
  };
  const ruleFc = (p: readonly [number, number]): number => (p[1] <= 3 ? 1 : (8 - p[1]) / 5);
  const samplesFc: Array<[number, number]> = [[2, 3], [6, 8], [9, 9]];
  const dAFc = edgeDisplacement(meshAFc, 'lid', samplesFc, ruleFc, [0, 5]);
  const dBFc = edgeDisplacement(meshBFc, 'lid', samplesFc, ruleFc, [0, 5]);
  say(
    'FC04_THE_EDGE_DISPLACEMENT_IS_THE_INTERPOLATED_SHARE_AGAINST_THE_RULE_TIMES_T_AND_A_VERTEX_ON_THE_KINK_CLOSES_IT',
    dAFc.max === 1.875 && JSON.stringify(dAFc.at) === JSON.stringify([2, 3]) && dAFc.carried === 2 && dAFc.uncarried === 1 && dBFc.max === 0 && dBFc.uncarried === 1,
    `lattice-like A ${JSON.stringify(dAFc)}; planted vertex row on the kink B ${JSON.stringify(dBFc)}`,
    "issue #160 item 2's measure: a mesh draws p at p + w(p)·T, the dense reference at p + rule(p)·T, so the displacement is |w - rule|·|T|; a sample no triangle carries is counted, never read as 0, and a mesh with a vertex on the rule's kink reads 0 — the instrument tells a lattice from a feature line by hand",
  );

  // FC05 — the comparison's quantity and the edge samples by hand. A against B over (2, 3) and (4, 6), T = (0, 5):
  // |0.625 - 1|·5 = 1.875 at (2, 3); at (4, 6) A carries 1 - 6/8 = 0.25 and B, in its triangle (0,3)-(8,8)-(0,8),
  // 1 - 3/5 = 0.4: 0.75 — the largest is 1.875. A against itself is 0 (the positive control). The samples along the
  // ring (0,0)-(2,0)-(2,1) every 0.5 px: 4 + 2 + ceil(sqrt 5 / 0.5) = 5, eleven in all, starting at each vertex.
  const mFc = motionAgainstSource(meshAFc, meshBFc, 'lid', [[2, 3], [4, 6]], [0, 5]);
  const selfFc = motionAgainstSource(meshAFc, meshAFc, 'lid', [[2, 3], [4, 6]], [0, 5]);
  const ringFc = ringSamples([[0, 0], [2, 0], [2, 1]], 0.5);
  say(
    'FC05_THE_COMPARISONS_QUANTITY_IS_THE_LARGEST_SHARE_GAP_TIMES_T_AND_THE_RING_SAMPLES_COUNT_BY_HAND',
    mFc.max === 1.875 && mFc.uncarried === 0 && selfFc.max === 0 &&
      ringFc.length === 11 && JSON.stringify(ringFc.slice(0, 7)) === JSON.stringify([[0, 0], [0.5, 0], [1, 0], [1.5, 0], [2, 0], [2, 0.5], [2, 1]]),
    `A vs B ${JSON.stringify(mFc)}; A vs A ${JSON.stringify(selfFc)}; ring samples ${ringFc.length}: ${JSON.stringify(ringFc)}`,
    "the motion comparison's quantity for one translation, computed on the meshes, must read 0 against itself and the hand figure against a mesh that carries the kink; the edge's sample count is ceil(edge / step) per edge",
  );

  // FC06 — the blink fixture and the ring instruments by hand. The blink: one hole of 24 x 6 = 144 px at (20, 19), one
  // island; the rule 1 at y 19, 0 at y 25, 0.5 at y 22; its envelope through rig-c's helper: the lid translating by 6
  // and nothing rotating or scaling — linear 0, translation 6, pivot the hole's top centre (32, 19). The ring
  // instruments: of the points (0,0), (1,0), (2,0), (5,5) the ring (0,0)-(2,0)-(2,2)-(0,2) holds the first three, in
  // order along it; triangles (0,1,3), (1,2,3) hold ring edges 0-1 and 1-2 but not 2-0: 2 of 3. Planted: the hole
  // filled (no census hole), a point moved off the ring by 1/128 px (more than one 1/256 grid unit: off it).
  const blinkFc06 = blinkFixture();
  const holesFc06 = holeCensus(
    { width: BLINK_FIXTURE.w, height: BLINK_FIXTURE.h, data: Uint8ClampedArray.from(Array.from(blinkMask().alpha).flatMap((a) => [255, 255, 255, a])) },
    1,
  );
  const filledFc06 = holeCensus(rasterFc(BLINK_FIXTURE.w, BLINK_FIXTURE.h, blockFc(BLINK_FIXTURE.w, BLINK_FIXTURE.h, BLINK_FIXTURE.block[0], BLINK_FIXTURE.block[1], BLINK_FIXTURE.block[2], BLINK_FIXTURE.block[3])), 1);
  const envFc06 = fixtureEnvelope(blinkFc06);
  const ringFc06: Array<[number, number]> = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const onFc06 = onRings([[0, 0], [1, 0], [2, 0], [5, 5]], [ringFc06]);
  const offFc06 = onRings([[0, 0], [1, 1 / 128], [2, 0], [5, 5]], [ringFc06]);
  const edgesFc06 = ringEdges([0, 1, 3, 1, 2, 3], onFc06);
  say(
    'FC06_THE_BLINK_FIXTURE_AND_THE_RING_INSTRUMENTS_ARE_THE_HAND_FIGURES_AND_EACH_PLANT_MOVES_ONE',
    JSON.stringify(holesFc06) === JSON.stringify({ threshold: 1, islands: 1, holes: [{ px: 144, box: [20, 19, 24, 6] }], holePixels: 144 }) &&
      filledFc06.holes.length === 0 &&
      blinkShare([30, 19]) === 1 && blinkShare([30, 25]) === 0 && blinkShare([30, 22]) === 0.5 &&
      envFc06.reference === 'root' && envFc06.bones.length === 1 && envFc06.bones[0].bone === 'lid' && envFc06.bones[0].linear === 0 && envFc06.bones[0].translation === 6 &&
      JSON.stringify(envFc06.bones[0].pivot) === JSON.stringify([32, 19]) &&
      JSON.stringify(onFc06) === JSON.stringify([[0, 1, 2]]) && JSON.stringify(offFc06) === JSON.stringify([[0, 2]]) &&
      edgesFc06.of === 3 && JSON.stringify(edgesFc06.present) === JSON.stringify([[0, 1], [1, 2]]),
    `blink holes ${JSON.stringify(holesFc06)}; filled ${JSON.stringify(filledFc06)}; rule at 19/25/22 ${blinkShare([30, 19])}/${blinkShare([30, 25])}/${blinkShare([30, 22])}; envelope ${JSON.stringify(envFc06)}; on ring ${JSON.stringify(onFc06)}, planted off by 1/128 ${JSON.stringify(offFc06)}; ring edges ${JSON.stringify(edgesFc06)}`,
    'the fixture the evidence page reads is the one its text states: the hole, the rule that closes it, and an envelope that bounds exactly the lid\'s travel; the ring instruments, which say how much of a feature line a triangulation holds, are held to a hand case',
  );

  for (const [i, control] of refreshControls().entries()) {
    say(`FC07_${i + 1}_FEATURE_REFRESH_CONTROL`, control.pass, control.name, 'issue #160 refresh: analytical normal, defect and edge controls precede the measurement');
  }
}

export function runAutoMeshWeightRuleControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // ---------------------------------------------------------------------------
  // Issue #161 Stage A: tools/weight_rule_survey.ts's instruments (WX01-WX06), each on a hand-built input.
  // ---------------------------------------------------------------------------

  // WX01 — bone heat on a 1-D case by hand: a 9x3 block, bone A's segment the vertical line x = 0.5 and B's x = 8.5,
  // so column 0 holds A's sources and column 8 B's (centres within 0.75 px), nothing else does; with no flux through the
  // block's edge the heat equilibrium is the linear ramp A(x) = (8 − x) / 8 in every row, and A + B = 1. Planted: B moved
  // to x = 4.5 (A(2) becomes 0.5, not the hand 0.75), and an iteration bound of 2 (not converged, and said so).
  const blockWx = (w: number, h: number): Mask => {
    const m = newMask(w, h);
    m.data.fill(1);
    return m;
  };
  const segWx = (bone: string, x0: number, y0: number, x1: number, y1: number): { bone: string; a: [number, number]; b: [number, number] } => ({ bone, a: [x0, y0], b: [x1, y1] });
  const specWx = { ...WX_HEAT, tolerance: 1e-12 };
  const rampWx01 = boneHeat(blockWx(9, 3), [segWx('A', 0.5, 0, 0.5, 3), segWx('B', 8.5, 0, 8.5, 3)], specWx);
  let errWx01 = 0;
  let sumWx01 = 0;
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 9; x++) {
      errWx01 = Math.max(errWx01, Math.abs(rampWx01.fields[0][y * 9 + x] - (8 - x) / 8));
      sumWx01 = Math.max(sumWx01, Math.abs(rampWx01.fields[0][y * 9 + x] + rampWx01.fields[1][y * 9 + x] - 1));
    }
  }
  const movedWx01 = boneHeat(blockWx(9, 3), [segWx('A', 0.5, 0, 0.5, 3), segWx('B', 4.5, 0, 4.5, 3)], specWx);
  const boundWx01 = boneHeat(blockWx(9, 3), [segWx('A', 0.5, 0, 0.5, 3), segWx('B', 8.5, 0, 8.5, 3)], { ...specWx, maxIterations: 2 });
  say(
    'WX01_BONE_HEAT_ON_A_TWO_BONE_STRIP_IS_THE_HAND_LINEAR_RAMP_AND_A_MOVED_BONE_OR_A_SHORT_BOUND_IS_SEEN',
    errWx01 < 1e-6 && sumWx01 < 1e-6 && rampWx01.converged.every(Boolean) && JSON.stringify(rampWx01.sources) === JSON.stringify([3, 3]) &&
      Math.abs(movedWx01.fields[0][2] - 0.75) > 0.1 && Math.abs(movedWx01.fields[0][2] - 0.5) < 1e-6 &&
      boundWx01.converged.every((c) => !c) && JSON.stringify(boundWx01.iterations) === JSON.stringify([2, 2]),
    `ramp: largest error against (8 − x)/8 ${errWx01.toExponential(1)}, largest |A + B − 1| ${sumWx01.toExponential(1)}, sweeps ${rampWx01.iterations.join('/')}, sources ${rampWx01.sources.join('/')}; planted B at x 4.5: A(2) = ${movedWx01.fields[0][2]}; planted bound 2: converged ${boundWx01.converged.join('/')}`,
    'issue #161 Stage A: bone heat is this tool\'s rule, and the page echoes its discretisation, tolerance and bound — so the solve is held to the one case whose answer is known by hand, and a solve the bound cut short is reported as not converged rather than read as an answer',
  );

  // WX02 — the source rule, the sampling and the cap by hand. A 5x1 strip, A a point at (−3, 0.5) outside it, B a point
  // at (4.5, 0.5) on pixel 4: A has no pixel within the band, so its source is the nearest pixel no bone holds (pixel 0),
  // and the field is A(x) = (4 − x) / 4; a vertex at (1.2, 0.5) takes pixel 1: A 0.75, B 0.25. Planted: B also outside,
  // at (−2, 0.5) — B then takes pixel 1, the nearest pixel no bone holds (pixel 0 is A's, though B is nearer it), so each keeps one
  // source and A(1) is 0, not 0.75. The cap: 0.5, 0.3, 0.15, 0.04, 0.01
  // capped at 4 keeps a, b, c, d, each over 0.99; planted at cap 2: 0.625, 0.375.
  const stripWx02 = (bx: number): ReturnType<typeof boneHeat> => boneHeat(blockWx(5, 1), [segWx('A', -3, 0.5, -3, 0.5), segWx('B', bx, 0.5, bx, 0.5)], specWx);
  const okWx02 = stripWx02(4.5);
  const atWx02 = heatAt(okWx02, blockWx(5, 1), [1.2, 0.5]);
  const plantWx02 = stripWx02(-2);
  const vecWx02 = [
    { bone: 'a', weight: 0.5 },
    { bone: 'b', weight: 0.3 },
    { bone: 'c', weight: 0.15 },
    { bone: 'd', weight: 0.04 },
    { bone: 'e', weight: 0.01 },
  ];
  const cap4Wx02 = capFloor(vecWx02, DEFAULT_LIMITS);
  const cap2Wx02 = capFloor(vecWx02, { maxInfluences: 2, minWeight: MIN_WEIGHT });
  const nearWx02 = (got: ReadonlyArray<{ bone: string; weight: number }>, want: ReadonlyArray<[string, number]>): boolean => got.length === want.length && got.every((e, i) => e.bone === want[i][0] && Math.abs(e.weight - want[i][1]) < 1e-9);
  say(
    'WX02_A_BONE_OUTSIDE_THE_SILHOUETTE_IS_SOURCED_AT_ITS_NEAREST_FREE_PIXEL_AND_THE_CAP_IS_INFLUENCES_OWN',
    JSON.stringify(okWx02.nearest) === JSON.stringify(['A']) && Math.abs(okWx02.fields[0][1] - 0.75) < 1e-6 &&
      nearWx02(atWx02, [['A', 0.75], ['B', 0.25]]) &&
      Math.abs(plantWx02.fields[0][1]) < 1e-9 && JSON.stringify(plantWx02.nearest) === JSON.stringify(['A', 'B']) && JSON.stringify(plantWx02.sources) === JSON.stringify([1, 1]) &&
      nearWx02(cap4Wx02, [['a', 0.5 / 0.99], ['b', 0.3 / 0.99], ['c', 0.15 / 0.99], ['d', 0.04 / 0.99]]) &&
      nearWx02(cap2Wx02, [['a', 0.625], ['b', 0.375]]),
    `outside bone: nearest ${JSON.stringify(okWx02.nearest)}, A(1) ${okWx02.fields[0][1]}; vertex at 1.2 ${JSON.stringify(atWx02)}; planted B outside: A(1) ${plantWx02.fields[0][1]}, nearest ${JSON.stringify(plantWx02.nearest)}, sources ${plantWx02.sources.join('/')}; cap 4 ${JSON.stringify(cap4Wx02)}; planted cap 2 ${JSON.stringify(cap2Wx02)}`,
    'a bone whose segment misses the art still pulls it — the rule says from where, and a bone that loses every source pixel is the case the page names; the capped heat must cap exactly as influences() does, or the cap column measures a different rule',
  );

  // WX03 — the weight columns by hand: vertex 1 authored a 0.8 b 0.2, rule a 0.6 b 0.4 (L1 0.4, same, on 0.6); vertex 2
  // authored a 0.3 b 0.7, rule a 0.7 b 0.3 (L1 0.8, not same, on 0.7's complement 0.3). Means: L1 0.6, same 0.5, on
  // 0.45, authored heaviest 0.75. A tie (0.5 / 0.5) goes to the bone first in the order. Planted: vertex 2's rule
  // equal to its authored vector (L1 0.2, same 1).
  const vWx03 = (a: number, b: number): Array<{ bone: string; weight: number }> => [
    { bone: 'a', weight: a },
    { bone: 'b', weight: b },
  ];
  const colWx03 = columnsOf(
    [
      { authored: vWx03(0.8, 0.2), rule: vWx03(0.6, 0.4) },
      { authored: vWx03(0.3, 0.7), rule: vWx03(0.7, 0.3) },
    ],
    ['a', 'b'],
  );
  const plantWx03 = columnsOf(
    [
      { authored: vWx03(0.8, 0.2), rule: vWx03(0.6, 0.4) },
      { authored: vWx03(0.3, 0.7), rule: vWx03(0.3, 0.7) },
    ],
    ['a', 'b'],
  );
  const closeWx = (a: number, b: number): boolean => Math.abs(a - b) < 1e-12;
  say(
    'WX03_THE_WEIGHT_COLUMNS_ARE_THE_HAND_MEANS_AND_A_PLANTED_VERTEX_MOVES_THEM',
    colWx03.vertices === 2 && closeWx(colWx03.l1, 0.6) && closeWx(colWx03.same, 0.5) && closeWx(colWx03.onAuthored, 0.45) && closeWx(colWx03.authoredHeaviest, 0.75) &&
      heaviestOf(vWx03(0.5, 0.5), ['b', 'a']) === 'b' && heaviestOf(vWx03(0.5, 0.5), ['a', 'b']) === 'a' && closeWx(l1(vWx03(1, 0), [{ bone: 'c', weight: 1 }]), 2) &&
      !closeWx(plantWx03.l1, 0.6) && closeWx(plantWx03.l1, 0.2) && closeWx(plantWx03.same, 1),
    `columns ${JSON.stringify(colWx03)}; planted ${JSON.stringify(plantWx03)}`,
    'the card\'s three columns are what the page ranks the rules by; held to vectors whose means are written by hand, with L1 over the union of bones (two disjoint vectors are 2 apart)',
  );

  // WX04 — skinning and the percentile by hand: bone A the identity at the origin, bone B rotated 90° (a 0, b −1, c 1,
  // d 0) at (10, 0). The point (10, 5) is offset (5, 0) in B. Posed: B translated by (3, 4); authored {A: 1} keeps
  // (10, 5), a rule {A: 0.5, B: 0.5} draws 0.5·(10, 5) + 0.5·(13, 9) = (11.5, 7): 2.5 px away. Nearest rank of 1..10:
  // p95 = 10, p50 = 5. Planted: B not moved — 0 px.
  const xA = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
  const xB = { a: 0, b: -1, c: 1, d: 0, worldX: 10, worldY: 0 };
  const offWx04 = localOffset(xB, [10, 5]);
  const poseWx04 = new Map([
    ['A', xA],
    ['B', { ...xB, worldX: 13, worldY: 4 }],
  ]);
  const ruleWx04 = [
    { bone: 'A', weight: 0.5, offset: localOffset(xA, [10, 5]) },
    { bone: 'B', weight: 0.5, offset: offWx04 },
  ];
  const authWx04 = skinPoint([{ bone: 'A', weight: 1, offset: localOffset(xA, [10, 5]) }], poseWx04);
  const posedWx04 = skinPoint(ruleWx04, poseWx04);
  const stillWx04 = skinPoint(ruleWx04, new Map([['A', xA], ['B', xB]]));
  const tenWx04 = [3, 1, 4, 10, 5, 9, 2, 6, 8, 7];
  say(
    'WX04_THE_SKINNED_VERTEX_AND_THE_NEAREST_RANK_PERCENTILE_ARE_THE_HAND_FIGURES',
    JSON.stringify(offWx04) === JSON.stringify([5, 0]) && JSON.stringify(authWx04) === JSON.stringify([10, 5]) && JSON.stringify(posedWx04) === JSON.stringify([11.5, 7]) &&
      Math.hypot(posedWx04[0] - authWx04[0], posedWx04[1] - authWx04[1]) === 2.5 && JSON.stringify(stillWx04) === JSON.stringify([10, 5]) &&
      wxNearestRank(tenWx04, 0.95) === 10 && wxNearestRank(tenWx04, 0.5) === 5 && Number.isNaN(wxNearestRank([], 0.95)),
    `offset in B ${JSON.stringify(offWx04)}; authored ${JSON.stringify(authWx04)}; rule ${JSON.stringify(posedWx04)}; planted B still ${JSON.stringify(stillWx04)}; p95 ${wxNearestRank(tenWx04, 0.95)}, p50 ${wxNearestRank(tenWx04, 0.5)}`,
    'the displacement columns compare two meshes skinned from the same bones, so the skinning is held to a hand case (and the page checks it against spine-core\'s own world vertices on the export), and the percentile is named and held: nearest rank, no interpolation',
  );

  // WX05 — the footprint region's polygon by hand: a base 10x10 block at (1, 1) in 12x12, placed at (0, 0); a layer, a
  // 3x2 block placed at (4, 5) — its footprint is those 6 pixels; padded by 4, the polygon spans x 8..11, y 9..11 (area 6),
  // the bone and band passed through; the region's weight is 1 at (9.5, 10) and 1 − 2/4 = 0.5 at 2 px below its bottom
  // edge, (9.5, 13), at band 4. A second, 1 px island at (9, 2) is counted and the larger kept. Planted: the layer at
  // alpha 7 (under the footprint's alpha 8) and the layer placed off the base, each refused by name.
  const baseWx05 = { name: 'base', x: 0, y: 0, img: rasterFc(12, 12, blockFc(12, 12, 1, 1, 10, 10)) };
  const layerWx05 = { name: 'lash', x: 4, y: 5, img: rasterFc(3, 2, blockFc(3, 2, 0, 0, 3, 2)) };
  const twoWx05 = { name: 'lash', x: 4, y: 2, img: rasterFc(6, 5, [...blockFc(6, 5, 0, 3, 3, 2), [5, 0, 255]]) };
  const fpWx05 = footprintRegion(baseWx05, layerWx05, 4, 'eye', 4);
  const twoFpWx05 = footprintRegion(baseWx05, twoWx05, 4, 'eye', 4);
  const faintWx05 = footprintRegion(baseWx05, { ...layerWx05, img: rasterFc(3, 2, blockFc(3, 2, 0, 0, 3, 2, 7)) }, 4, 'eye', 4);
  const offWx05 = footprintRegion(baseWx05, { ...layerWx05, x: 30 }, 4, 'eye', 4);
  const areaWx05 = (pts: ReadonlyArray<readonly [number, number]>): number => Math.abs(pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0)) / 2;
  const boxWx05 = (pts: ReadonlyArray<readonly [number, number]>): number[] => [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))];
  const polyWx05 = 'region' in fpWx05 && fpWx05.region.shape === 'polygon' ? fpWx05.region.points : [];
  say(
    'WX05_A_FOOTPRINT_REGION_IS_THE_LAYERS_FOOTPRINT_TRACED_ON_THE_BASE_AND_AN_EMPTY_FOOTPRINT_IS_REFUSED_BY_NAME',
    'region' in fpWx05 && fpWx05.px === 6 && fpWx05.islands === 1 && fpWx05.region.bone === 'eye' && fpWx05.region.band === 4 &&
      areaWx05(polyWx05) === 6 && JSON.stringify(boxWx05(polyWx05)) === JSON.stringify([8, 9, 11, 11]) &&
      regionWeight([9.5, 10], fpWx05.region) === 1 && regionWeight([9.5, 13], fpWx05.region) === 0.5 &&
      'region' in twoFpWx05 && twoFpWx05.islands === 2 && twoFpWx05.px === 6 &&
      'refused' in faintWx05 && faintWx05.refused.startsWith('FOOTPRINT_EMPTY: layer "lash"') && 'refused' in offWx05 && offWx05.refused.startsWith('FOOTPRINT_EMPTY'),
    `region ${JSON.stringify(fpWx05)}; area ${areaWx05(polyWx05)}, box ${JSON.stringify(boxWx05(polyWx05))}; two islands ${'region' in twoFpWx05 ? `${twoFpWx05.islands} islands, kept ${twoFpWx05.px} px` : JSON.stringify(twoFpWx05)}; planted alpha 7 ${JSON.stringify(faintWx05)}; planted off the base ${JSON.stringify(offWx05)}`,
    'issue #161 HQ comment: the region a feature bone owns is derived from the feature layer\'s footprint on the part beneath, not painted — so the derivation is held to a layer whose footprint is known by hand, and a layer that leaves no footprint is refused by name rather than read as an empty region',
  );

  // WX06 — the lid reading and the fit by hand. T = 10; field 1 on two edge samples where the rule gives the lid 0.8 and
  // 0.6 (displacements 2 and 4: max 4, nearest-rank p95 of two = 4); one footprint point (lid 0.8: heaviest a lid) and one
  // off it (lid 0.2, field 0: 2 px, heaviest the head). Planted: no lid bones — every share 0, the edge 10 px. The fit:
  // a square mapped by x' = 2x + 1, y' = 2y − 3 is recovered with residual 0 and scale 2.
  const ptsWx06: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ];
  const lidAtWx06 = [0.8, 0.6, 0.8, 0.2];
  const vecWx06 = (p: readonly [number, number]): Array<{ bone: string; weight: number }> => [
    { bone: 'lid', weight: lidAtWx06[p[0]] },
    { bone: 'head', weight: 1 - lidAtWx06[p[0]] },
  ];
  const fieldWx06 = (p: readonly [number, number]): number => (p[0] === 3 ? 0 : 1);
  const readWx06 = lidReading(vecWx06, ['lid'], ['head', 'lid'], fieldWx06, 10, ptsWx06.slice(0, 2), [ptsWx06[2]], [ptsWx06[3]]);
  const plantWx06 = lidReading(vecWx06, [], ['head', 'lid'], fieldWx06, 10, ptsWx06.slice(0, 2), [ptsWx06[2]], [ptsWx06[3]]);
  const sqWx06: Array<[number, number]> = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ];
  const fitWx06 = affineFit(sqWx06, sqWx06.map(([x, y]) => [2 * x + 1, 2 * y - 3] as [number, number]));
  say(
    'WX06_THE_LID_READING_AND_THE_IMAGE_FIT_ARE_THE_HAND_FIGURES_AND_A_RULE_WITH_NO_LID_IS_SEEN',
    closeWx(readWx06.edgeMax, 4) && closeWx(readWx06.edgeP95, 4) && closeWx(readWx06.artMax, 2) && readWx06.insideLid === 1 && readWx06.outsideLid === 0 &&
      closeWx(plantWx06.edgeMax, 10) && plantWx06.insideLid === 0 &&
      fitWx06.residual < 1e-9 && Math.abs(fitWx06.scale - 2) < 1e-9 && JSON.stringify(fitWx06.map([1, 1]).map((v) => Math.round(v * 1e9) / 1e9)) === JSON.stringify([3, -1]),
    `reading ${JSON.stringify(readWx06)}; planted no lid ${JSON.stringify(plantWx06)}; fit residual ${fitWx06.residual.toExponential(1)}, scale ${fitWx06.scale}`,
    'the footprint row on the page is read with #160\'s measure, |lid share − lid field|·|T|, and the export\'s bones reach the image through a fitted map whose residual the page prints; both are held to cases whose answers are written by hand',
  );
}
