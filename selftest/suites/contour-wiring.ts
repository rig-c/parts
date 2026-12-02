import { counter, section } from '../support.ts';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assembleConfig, EXPECTED_PARTS, writeAssembleFixture } from '../../fixtures/assemble_fixture.ts';
import {
  type CharacterConfig,
  type ContourRegionSpec,
  DEFAULT_BUST_ALPHA,
  DEFAULT_BUST_CLEARANCE,
  deriveBustRegions,
  type Point,
  parseConfig,
} from '../../src/config.ts';
import {
  BUST_FIT_ALPHA,
  BUST_FIT_CLEARANCE,
  BUST_RESIDUAL_BOUND_PX,
  CALIBRATED_BUST_FIXTURES,
  midlineFallbackCleavage,
} from '../../fixtures/bust.ts';
import { blockOutline } from '../../fixtures/contour.ts';
import { influences } from '../../src/weights.ts';
import type { PartsError } from '../../src/errors.ts';
import { configRoles } from '../../src/structure.ts';
import { block, islandImages, islandParts, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, rigJsonText, type RigOutput, roundShares } from '../../src/rig.ts';
import { localInfluences, regionWeight } from '../../src/localweights.ts';
import {
  apply as applyAffine,
  type ComparedMesh,
  contourAtBudget,
  cost,
  errors,
  fieldAt,
  fieldContour,
  fieldLattice,
  locator,
  pixelErrors,
  pixelsOver,
} from '../../tools/local_compare.ts';
import { FIELD_LATTICE_GRID, FIELD_POSES, fieldRegion, REGION_SPACINGS } from '../../fixtures/localfield.ts';
import {
  BASE_SPACINGS,
  CONTROL,
  describeWorst,
  displacement,
  frameOpenings,
  kindOf,
  neighbours,
  pickAtBudget,
  type PlacedMask,
  POSE_PHASE,
  ranked,
  regionPoses,
  regionSpacings,
  seamOpening,
  seamPairs,
  sineAt,
  SWEEP_TOLERANCES,
  testRegion,
  toWorldPx,
  variantConfig,
} from '../../tools/real_compare.ts';
import { pyRound } from '../../src/round.ts';
import type { ContourWiringSuiteDependencies } from '../../selftest.ts';

/** The lattice rig fixture's config, edited, without the loader. */
function latticeRaw(edit: (c: Record<string, unknown>) => void): Record<string, unknown> {
  const c = rigConfig();
  edit(c);
  return c;
}

function contourRegion0(c: Record<string, unknown>, contourCloth: ContourWiringSuiteDependencies['contourCloth']): Record<string, unknown> {
  return (contourCloth(c).regions as Array<Record<string, unknown>>)[0];
}

export function runContourWiringSuite({
  buildArgs, buildRig, codes, contourCloth, contourRigConfig, lastLines, refusals, rigCfg, runCli, temp,
}: ContourWiringSuiteDependencies): number {
  section('contour-wiring: the config, the local weights, the rig stage and the comparison\'s definitions');
  const { say, bad } = counter();
  const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
  const hasCode = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing' : e.problems.map((p) => `${p.code} ${p.object}: ${p.detail}`).join('; '));

  // CW01 — a contour mesh loads, records and all; the lattice fixture still loads.
  const okContour = load(contourRigConfig());
  const okLattice = load(rigConfig());
  say(
    'CW01_A_CONTOUR_MESH_WITH_A_REGION_AND_RECORDS_LOADS_AND_THE_LATTICE_STILL_DOES',
    okContour === null && okLattice === null,
    `contour: ${lines(okContour)}; lattice: ${lines(okLattice)}`,
    'the x- record convention (#71) holds inside contour and inside a region as in every object the loader vouches for',
  );

  // CW02 — exactly one mode.
  const both = load(contourRigConfig((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.grid = 8)));
  const neither = load(contourRigConfig((c) => delete (c.meshes as Record<string, Record<string, unknown>>).cloth.contour));
  say(
    'CW02_A_MESH_WITH_BOTH_GRID_AND_CONTOUR_OR_NEITHER_IS_REFUSED_BY_NAME',
    hasCode(both, 'CONFIG_MESH_MODE', 'config.meshes.cloth', 'has both grid') && hasCode(neither, 'CONFIG_MESH_MODE', 'config.meshes.cloth', 'has neither grid') && okContour === null,
    `both: ${lines(both)}; neither: ${lines(neither)}`,
    'grid keeps its meaning and contour is the other mode; a mesh that is both, or neither, is not a mesh this stage can build',
  );

  // CW03 — the contour block: every field named in one run.
  const block3 = load(
    contourRigConfig((c) => {
      const k = contourCloth(c);
      delete k.margin;
      delete k.spacing;
      k.tolerence = 1;
      k.budget = 2;
      k.stray = -1;
    }),
  );
  const want3: Array<[string, string]> = [
    ['CONFIG_KEY_KNOWN', 'config.meshes.cloth.contour.tolerence'],
    ['CONFIG_FIELD_PRESENT', 'config.meshes.cloth.contour.margin'],
    ['CONFIG_FIELD_PRESENT', 'config.meshes.cloth.contour.spacing'],
    ['CONFIG_FIELD_TYPE', 'config.meshes.cloth.contour.budget'],
    ['CONFIG_FIELD_TYPE', 'config.meshes.cloth.contour.stray'],
  ];
  say(
    'CW03_EVERY_BAD_CONTOUR_FIELD_IS_NAMED_IN_ONE_RUN',
    want3.every(([code, obj]) => block3?.problems.some((p) => p.code === code && p.object === obj)) && block3?.problems.length === want3.length,
    lines(block3),
    'tolerance, margin and spacing are required and nothing defaults them; budget is 3 or more vertices and stray a whole pixel count',
  );

  // CW04 — a region: its bone resolves, its name is unique, its shape is one of two.
  const region4 = load(
    contourRigConfig((c) => {
      const regs = contourCloth(c).regions as Array<Record<string, unknown>>;
      regs[0].bone = 'nobody';
      regs.push({ ...regs[0], bone: 'soft' }, { name: 'sq', shape: 'square', spacing: 1, band: 0, bone: 'soft' }, { name: 'poly', shape: 'polygon', points: [[10, 10], [12, 10]], spacing: 1, band: 0, bone: 'soft' });
    }),
  );
  say(
    'CW04_A_REGIONS_BONE_NAME_SHAPE_AND_POINTS_ARE_EACH_REFUSED_BY_NAME',
    hasCode(region4, 'CONFIG_NAME_RESOLVES', 'regions[0].bone', '"nobody"') &&
      hasCode(region4, 'CONFIG_REGION_NAME_UNIQUE', 'regions[1].name', '"pinch" is declared twice') &&
      hasCode(region4, 'CONFIG_FIELD_TYPE', 'regions[2].shape', '"square"') &&
      hasCode(region4, 'CONFIG_FIELD_TYPE', 'regions[3].points', 'has 2 point(s)'),
    lines(region4),
    'a region\'s bone is resolved by name like every bone reference; two regions of one name would be one name for two falloffs',
  );

  // CW05 — region numbers sit on the 1/256 px grid.
  const off = load(contourRigConfig((c) => (contourRegion0(c, contourCloth).cx = 18.001)));
  const on = load(contourRigConfig((c) => (contourRegion0(c, contourCloth).cx = 18 + 1 / 256)));
  say(
    'CW05_A_REGION_NUMBER_OFF_THE_1_256_PX_GRID_IS_REFUSED_AND_ONE_ON_IT_IS_NOT',
    hasCode(off, 'CONFIG_FIELD_TYPE', 'regions[0].cx', 'is 18.001', 'multiple of 1/256 px') && on === null,
    `cx 18.001: ${lines(off)}; cx 18 + 1/256: ${lines(on)}`,
    'the weight is 1 inside a region and 0 past its band, and those two decisions are made exactly on the grid the mesh is on; a number off it is named, not rounded',
  );

  // CW06 — a lattice mesh's refusals read as they did.
  const noR = load(latticeRaw((c) => delete (c.meshes as Record<string, Record<string, unknown>>).cloth.r));
  const typo = load(latticeRaw((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth.gird = 8)));
  say(
    'CW06_A_LATTICE_MESHS_REFUSALS_READ_AS_THEY_DID',
    noR?.problems.length === 1 &&
      noR.problems[0].code === 'CONFIG_FIELD_PRESENT' &&
      noR.problems[0].object === 'config.meshes.cloth.r' &&
      noR.problems[0].detail === 'is absent and required' &&
      hasCode(typo, 'CONFIG_KEY_KNOWN', 'config.meshes.cloth.gird', 'known: grid, r, segments, contour'),
    `no r: ${lines(noR)}; a typo: ${lines(typo)}`,
    'the known keys keep their order with contour after them, and r and segments are required in the words the object check uses — the one change a lattice config sees is that contour is now a known key',
  );

  // CW07 — the declared falloff on a circle, by hand.
  const circle = { name: 'c', shape: 'circle', cx: 10, cy: 10, r: 4, spacing: 1, band: 4, bone: 'b' } as const;
  const u = 1 / 256;
  const g7: Array<[string, number, number]> = [
    ['centre', regionWeight([10, 10], circle), 1],
    ['on the circle (14, 10)', regionWeight([14, 10], circle), 1],
    ['one unit outside it', regionWeight([14 + u, 10], circle), 1 - u / 4],
    ['mid-band (16, 10)', regionWeight([16, 10], circle), 0.5],
    ['3-4-5: (13, 14), d 5 − 4 = 1', regionWeight([13, 14], circle), 0.75],
    ['on the band edge (18, 10)', regionWeight([18, 10], circle), 0],
    ['one unit inside the band edge', regionWeight([18 - u, 10], circle), u / 4],
    ['band 0, outside', regionWeight([14 + u, 10], { ...circle, band: 0 }), 0],
    ['band 0, on the circle', regionWeight([14, 10], { ...circle, band: 0 }), 1],
  ];
  say(
    'CW07_A_CIRCLE_REGIONS_WEIGHT_IS_1_INSIDE_LINEAR_ACROSS_THE_BAND_AND_0_PAST_IT',
    g7.every(([, got, want]) => Math.abs(got - want) < 1e-12) && g7[5][1] === 0 && g7[6][1] > 0 && g7[1][1] === 1 && g7[2][1] < 1,
    g7.map(([what, got, want]) => `${what}: ${got} (by hand ${want})`).join('; '),
    'g = 1 − d/band, d the distance past the circle: linear, no smoothstep; the 1 on the circle and the 0 on the band edge are decided on integers, so one 1/256 px unit either side is not',
  );

  // CW08 — on a polygon: the edge, inside, the band, a corner.
  const square: ContourRegionSpec = { name: 's', shape: 'polygon', points: [[0, 0], [16, 0], [16, 16], [0, 16]], spacing: 1, band: 4, bone: 'b' };
  const g8: Array<[string, number, number]> = [
    ['on an edge (16, 8)', regionWeight([16, 8], square), 1],
    ['inside (8, 8)', regionWeight([8, 8], square), 1],
    ['(18, 8): d 2', regionWeight([18, 8], square), 0.5],
    ['(20, 8): d 4, the band edge', regionWeight([20, 8], square), 0],
    ['(17, 17): d √2 to the corner', regionWeight([17, 17], square), 1 - Math.SQRT2 / 4],
    ['(19, 20): d 5 to the corner, past the band', regionWeight([19, 20], square), 0],
  ];
  say(
    'CW08_A_POLYGON_REGIONS_WEIGHT_READS_THE_DISTANCE_TO_ITS_EDGES',
    g8.every(([, got, want]) => Math.abs(got - want) < 1e-12) && g8[3][1] === 0,
    g8.map(([what, got, want]) => `${what}: ${got} (by hand ${want})`).join('; '),
    'the distance is to the polygon\'s edges, so past a convex corner it is the distance to the corner — the band rounds there; a point on an edge is inside',
  );

  const falloffRows = [
    [0, 1, 1],
    [1, 0.75, 0.75],
    [2, 0.5, 0.5],
    [2 + u, 511 / 1024, 133955073 / 268435456],
    [3, 0.25, 3 / 16],
    [4 - u, 1 / 1024, 1023 / 268435456],
    [4, 0, 0],
    [4 + u, 0, 0],
  ] as const;
  const falloffSegments = [{ bone: 'base', a: [0, 0] as Point, b: [24, 0] as Point }];
  const falloffReadings = [circle, square].flatMap((region) => falloffRows.map(([distance, nominal, eased]) => {
    const p: Point = region.shape === 'circle' ? [14 + distance, 10] : [16 + distance, 8];
    const read = (r: ContourRegionSpec) => localInfluences(p, falloffSegments, 8, [r], undefined, undefined, undefined, 'contour');
    const legacy: ContourRegionSpec = { ...region, falloff: 'linear' };
    const linear = read(legacy);
    const curve = read(region);
    const want = (g: number) => ({
      influences: [
        ...(g > 0 ? [{ bone: region.bone, weight: g }] : []),
        ...(g < 1 ? [{ bone: 'base', weight: 1 - g }] : []),
      ],
      region: g > 0 ? 0 : -1,
      g,
    });
    return {
      nominal: regionWeight(p, region),
      eased: 'g' in curve ? curve.g : NaN,
      ok: regionWeight(p, legacy) === nominal && regionWeight(p, region) === nominal &&
        isDeepStrictEqual(linear, want(nominal)) && isDeepStrictEqual(curve, want(eased)),
    };
  }));
  say(
    'CW1578_CONTOUR_FALLOFF_PINS_THE_REGION_EDGE_JOIN_OUTER_SHARE_AND_CUTOFF',
    falloffReadings.every(row => row.ok),
    `circle then polygon, nominal/default: ${falloffReadings.map(row => `${row.nominal}/${row.eased}`).join(', ')}`,
    'The axis-aligned distances give exact binary shares, including one grid step outside the join and one inside the unchanged cutoff.',
  );

  const falloffRig = (band: number, falloff?: 'linear') => buildRig(parseConfig(contourRigConfig(c => {
    const region = contourRegion0(c, contourCloth);
    region.band = band;
    if (falloff !== undefined) region.falloff = falloff;
  })), rigParts(), rigImages());
  const easedCloth = falloffRig(4).rig.skins.default.cloth.cloth as MeshAttachment;
  const linearCloth = falloffRig(4, 'linear').rig.skins.default.cloth.cloth as MeshAttachment;
  const nominalAt = (i: number): number => {
    const x = Math.round((linearCloth.uvs[2 * i] * 24 + 6) * 256) / 256;
    const y = Math.round((linearCloth.uvs[2 * i + 1] * 16 + 6) * 256) / 256;
    return regionWeight([x, y], { ...circle, cx: 18, cy: 14, r: 2 });
  };
  const innerWeights = linearCloth.weights.flatMap((weights, i) => {
    const g = nominalAt(i);
    return g >= 0.5 && g < 1 ? [{ i, weights }] : [];
  });
  const outerChanges = linearCloth.weights.filter((weights, i) => {
    const g = nominalAt(i);
    return g > 0 && g < 0.5 && rigJsonText(weights) !== rigJsonText(easedCloth.weights[i]);
  }).length;
  say(
    'CW1578_INNER_HALF_CONTOUR_WEIGHT_BYTES_MATCH_EXPLICIT_LINEAR',
    isDeepStrictEqual(linearCloth.uvs, easedCloth.uvs) && innerWeights.length > 0 &&
      innerWeights.every(({ i, weights }) => rigJsonText(weights) === rigJsonText(easedCloth.weights[i])) && outerChanges > 0,
    `inner-band byte comparisons ${innerWeights.length}; changed outer-band rows ${outerChanges}`,
    'Compare complete emitted influence rows on an unchanged topology and witness a different outer row in the same two builds.',
  );

  const hardEdge = falloffRig(0);
  const linearHardEdge = falloffRig(0, 'linear');
  const hardWeights = (hardEdge.rig.skins.default.cloth.cloth as MeshAttachment).weights;
  const softShares = hardWeights.map(ws => ws.find(w => w.bone === 'soft')?.weight ?? 0);
  const zeroBytes = [rigJsonText(hardEdge.rig), rigJsonText(hardEdge.motion), rigJsonText(hardEdge.meshReport)];
  const linearZeroBytes = [rigJsonText(linearHardEdge.rig), rigJsonText(linearHardEdge.motion), rigJsonText(linearHardEdge.meshReport)];
  const sameZeroBytes = isDeepStrictEqual(zeroBytes, linearZeroBytes);
  say(
    'CW1578_ZERO_WIDTH_CONTOUR_REGION_PRESERVES_LEGACY_BYTES',
    sameZeroBytes && softShares.includes(1) && softShares.includes(0) && softShares.every(w => w === 1 || w === 0),
    `rig/motion/report bytes match ${sameZeroBytes}; whole vertices ${softShares.filter(w => w === 1).length} of ${softShares.length}`,
    'A zero-width band is a hard shape edge with whole and untouched vertices. The default and explicit legacy ramp serialize identically.',
  );

  const badFalloffs = ['cubic', '', null, 0, true].map(value =>
    load(contourRigConfig(c => { contourRegion0(c, contourCloth).falloff = value; })),
  );
  const linearConfig = parseConfig(contourRigConfig(c => { contourRegion0(c, contourCloth).falloff = 'linear'; })).meshes.cloth;
  const falloffPath = 'config.meshes.cloth.contour.regions[0].falloff';
  say(
    'CW1578_ONLY_LINEAR_IS_ACCEPTED_AS_AN_EXPLICIT_CONTOUR_FALLOFF',
    okContour === null && 'contour' in linearConfig && linearConfig.contour.regions?.[0]?.falloff === 'linear' &&
      badFalloffs.every(error => error?.problems.length === 1 && hasCode(error, 'CONFIG_FIELD_TYPE', falloffPath, '"linear"')),
    `explicit linear preserved; invalid string, empty string, null, number, boolean: ${badFalloffs.map(codes).join(', ')}`,
    'The config reader names the field and required literal for each invalid declaration.',
  );

  // CW09 — no region reaches a vertex: the weights are influences(), exactly.
  const segs9 = [
    { bone: 'a', a: [0, 0] as Point, b: [10, 0] as Point },
    { bone: 'b', a: [10, 0] as Point, b: [20, 0] as Point },
  ];
  const far9 = localInfluences([5, 30], segs9, 8, [circle]);
  const near9 = localInfluences([16, 10], segs9, 8, [circle]);
  say(
    'CW09_WITH_NO_REGION_REACHING_IT_A_VERTEXS_WEIGHTS_ARE_INFLUENCES_EXACTLY',
    !('first' in far9) && far9.region === -1 && JSON.stringify(far9.influences) === JSON.stringify(influences([5, 30], segs9, 8)) && !('first' in near9) && JSON.stringify(near9.influences) !== JSON.stringify(influences([16, 10], segs9, 8)),
    `(5, 30), past the band: ${JSON.stringify('first' in far9 ? far9 : far9.influences)}; influences(): ${JSON.stringify(influences([5, 30], segs9, 8))}; planted (16, 10), mid-band: ${JSON.stringify('first' in near9 ? near9 : near9.influences)}`,
    'the region is opt-in at each vertex: where g is 0 the vertex is weighted as the lattice weights it, entry for entry',
  );

  // CW10 — g = 1 is the region bone alone; a region bone that is a segment bone is one entry.
  const whole10 = localInfluences([10, 10], segs9, 8, [circle]);
  const shared10 = localInfluences([16, 10], segs9, 8, [{ ...circle, bone: 'a' }]);
  const s10 = influences([16, 10], segs9, 8);
  const a10 = s10.find((e) => e.bone === 'a')?.weight ?? 0;
  say(
    'CW10_INSIDE_THE_REGION_ITS_BONE_ALONE_AND_A_REGION_BONE_THAT_IS_A_SEGMENT_BONE_IS_ONE_ENTRY',
    !('first' in whole10) &&
      JSON.stringify(whole10.influences) === '[{"bone":"b","weight":1}]' &&
      !('first' in shared10) &&
      shared10.influences.length === s10.length &&
      shared10.influences[0].bone === 'a' &&
      Math.abs(shared10.influences[0].weight - (0.5 + 0.5 * a10)) < 1e-15,
    `centre: ${JSON.stringify('first' in whole10 ? whole10 : whole10.influences)}; mid-band with the region on segment bone "a": ${JSON.stringify('first' in shared10 ? shared10 : shared10.influences)} (by definition a = 0.5 + 0.5 x ${a10})`,
    'g + (1 − g) S(bone) when the region\'s bone is among the segment bones: one bone, one weight',
  );

  // CW11 — the cap: four segment bones and a region at g 0.5 keep four bones, the region's g untouched.
  const segs11 = ['p', 'q', 'r', 's'].map((bone, i) => ({ bone, a: [i * 6, 0] as Point, b: [i * 6 + 6, 0] as Point }));
  const s11 = influences([12, 10], segs11, 30);
  const cap11 = localInfluences([12, 10], segs11, 30, [{ ...circle, cx: 12, cy: 4, r: 2, band: 8, bone: 'x' }]);
  const kept11 = s11.slice(0, 3);
  const sum11 = kept11.reduce((t, e) => t + e.weight, 0);
  say(
    'CW11_THE_MAX_INFLUENCES_CAP_DROPS_THE_LIGHTEST_SEGMENT_BONE_NEVER_THE_REGION',
    s11.length === 4 &&
      !('first' in cap11) &&
      cap11.influences.length === 4 &&
      cap11.influences[0].bone === 'x' &&
      cap11.influences[0].weight === 0.5 &&
      cap11.influences.slice(1).every((e, k) => e.bone === kept11[k].bone && Math.abs(e.weight - (0.5 * kept11[k].weight) / sum11) < 1e-15),
    `influences(): ${JSON.stringify(s11)}; with the region (g ${'first' in cap11 ? '?' : cap11.g}): ${JSON.stringify('first' in cap11 ? cap11 : cap11.influences)}`,
    'MAX_INFLUENCES is 4: with four segment bones and a region bone, the lightest segment bone goes and the other three share 1 − g renormalised; g itself is the declared falloff and is never cut',
  );

  // CW12 — rounding: the remainder goes to the heaviest; the lattice's "last" would write a zero.
  const list12 = [
    { bone: 'R', weight: 0.99999 },
    { bone: 's1', weight: 0.000006 },
    { bone: 's2', weight: 0.000006 },
  ];
  const round12 = roundShares(list12);
  const last12 = list12.map((e) => ({ bone: e.bone, weight: pyRound(e.weight, 5) }));
  last12[2].weight = pyRound(1 - last12[0].weight - last12[1].weight, 5);
  say(
    'CW12_A_REGION_VERTEXS_ROUNDING_REMAINDER_GOES_TO_ITS_HEAVIEST_ENTRY',
    JSON.stringify(round12) === '[{"bone":"R","weight":0.99998},{"bone":"s1","weight":0.00001},{"bone":"s2","weight":0.00001}]' && last12[2].weight === 0 && JSON.stringify(roundShares([{ bone: 'a', weight: 0.7 }, { bone: 'b', weight: 0.000004 }, { bone: 'c', weight: 0.299996 }])) === '[{"bone":"a","weight":0.7},{"bone":"c","weight":0.3}]',
    `${JSON.stringify(list12)} -> ${JSON.stringify(round12)}; the lattice's rule (last = 1 − others) writes ${JSON.stringify(last12)}; an entry rounding to 0 is dropped: ${JSON.stringify(roundShares([{ bone: 'a', weight: 0.7 }, { bone: 'b', weight: 0.000004 }, { bone: 'c', weight: 0.299996 }]))}`,
    'below the MIN_WEIGHT floor a share can round to 0.00001 or 0; the lattice can write its remainder into the last entry because influences() floors every entry at 0.03, a region\'s ramp cannot',
  );

  // CW13, CW14 — the rig stage writes the contour mesh by hand; the region is carried from rig px by a translation.
  const r13 = buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages());
  const cloth13 = r13.rig.skins.default.cloth.cloth as MeshAttachment;
  const at13 = (x: number, y: number): number => {
    for (let i = 0; i < cloth13.uvs.length / 2; i++) if (cloth13.uvs[2 * i] === pyRound(x / 24, 6) && cloth13.uvs[2 * i + 1] === pyRound(y / 16, 6)) return i;
    return -1;
  };
  const centre13 = at13(12, 8);
  const band13 = at13(12, 11);
  const row13 = r13.meshReport.find((m) => m.part === 'cloth');
  const hull13 = cloth13.uvs.slice(0, 24).join(',');
  say(
    'CW13_THE_RIG_STAGE_WRITES_A_CONTOUR_MESH_WITH_ITS_REGION_WEIGHTS_DERIVED_BY_HAND',
    cloth13.hull === 12 &&
      hull13 === blockOutline(4, 4, 16, 8).flatMap(([x, y]) => [x / 24, y / 16]).map((v) => pyRound(v, 6)).join(',') &&
      centre13 >= 0 &&
      JSON.stringify(cloth13.weights[centre13]) === '[{"bone":"soft","x":0,"y":0,"weight":1}]' &&
      band13 >= 0 &&
      JSON.stringify(cloth13.weights[band13]) === '[{"bone":"soft","x":0,"y":-3,"weight":0.5},{"bone":"hem0","x":4,"y":-3,"weight":0.29138},{"bone":"hem1","x":-4,"y":-3,"weight":0.20862}]' &&
      cloth13.weights.every((ws) => pyRound(ws.reduce((t, w) => t + w.weight, 0), 5) === 1) &&
      row13 !== undefined &&
      'mode' in row13 &&
      row13.mode === 'contour' &&
      row13.art_coverage === 1 &&
      row13.params.spacing === 4 &&
      row13.params.budget === null &&
      row13.regions[0].bone === 'soft' &&
      row13.regions[0].whole > 0 &&
      row13.regions[0].reached > row13.regions[0].whole &&
      row13.bones.join(',') === 'hem0,hem1,soft' &&
      r13.rig.slots.find((s) => s.name === 'cloth')?.bone === 'hem0',
    `hull uvs ${hull13}; padded (12, 8) = rig (18, 14): vertex ${centre13} ${JSON.stringify(cloth13.weights[centre13] ?? null)}; padded (12, 11) = rig (18, 17): vertex ${band13} ${JSON.stringify(cloth13.weights[band13] ?? null)}; report ${JSON.stringify(row13 === undefined ? null : { ...row13, contour: undefined })}`,
    'fixture by hand (contourRigConfig): the outline is the 16x8 block grown by 1 px — its four neighbours\' rows and columns, not its corners; at the centre g = 1, the bone alone; 3 px below it g = 0.5, and the segments share the other half as w = 1/(d + 8)^2 at d = 3 (hem0, nearest (18, 14)) and d = 5 (hem1, nearest (22, 14)): 169/290 and 121/290, halved, 0.29138 and 0.20862; bind offsets in Spine axes from each bone\'s origin',
  );
  const shifted = buildRig(parseConfig(contourRigConfig((c) => Object.assign(contourRegion0(c, contourCloth), { cx: 12, cy: 8 }))), rigParts(), rigImages());
  const cloth14 = shifted.rig.skins.default.cloth.cloth as MeshAttachment;
  // Planted: the same numbers read as part px — the region written at rig (12, 8), padded (6, 2). Every vertex it
  // holds whole lies within its radius 2 of padded (6, 2), and none is at padded (12, 8).
  const whole14: Array<[number, number]> = [];
  cloth14.weights.forEach((ws, i) => {
    if (ws.length === 1 && ws[0].bone === 'soft') whole14.push([cloth14.uvs[2 * i] * 24, cloth14.uvs[2 * i + 1] * 16]);
  });
  const near14 = whole14.every(([x, y]) => Math.hypot(x - 6, y - 2) <= 2 + 1e-4);
  const notAtCentre = !cloth14.weights.some((ws, i) => cloth14.uvs[2 * i] === 0.5 && cloth14.uvs[2 * i + 1] === 0.5 && ws.length === 1 && ws[0].bone === 'soft');
  say(
    'CW14_A_REGION_IS_WRITTEN_IN_RIG_PX_AND_MOVED_INTO_THE_PART_BY_A_TRANSLATION',
    centre13 >= 0 && whole14.length > 0 && near14 && notAtCentre,
    `the region at rig (18, 14) puts a whole-weight vertex at padded (12, 8) (vertex ${centre13}); planted, the region at rig (12, 8): ${whole14.length} whole-weight vertex(es), all within 2 px of padded (6, 2): ${near14}; none at padded (12, 8): ${notAtCentre}`,
    'a config length is a rig length; the part image is the rig less (p.x − PAD, p.y − PAD), so a position moves and a length does not',
  );

  // CW15 — two regions reaching one vertex: refused, naming both.
  const overlap = refusals(() =>
    buildRig(
      parseConfig(contourRigConfig((c) => (contourCloth(c).regions as unknown[]).push({ name: 'other', shape: 'circle', cx: 20, cy: 14, r: 1, spacing: 1, band: 1, bone: 'soft' }))),
      rigParts(),
      rigImages(),
    ),
  );
  const apart = refusals(() =>
    buildRig(
      parseConfig(contourRigConfig((c) => (contourCloth(c).regions as unknown[]).push({ name: 'other', shape: 'circle', cx: 25, cy: 14, r: 1, spacing: 1, band: 0, bone: 'soft' }))),
      rigParts(),
      rigImages(),
    ),
  );
  say(
    'CW15_A_VERTEX_TWO_REGIONS_REACH_IS_REFUSED_NAMING_BOTH',
    hasCode(overlap, 'RIG_CONTOUR_REGIONS_OVERLAP', 'config.meshes.cloth.contour.regions', 'region "pinch"', 'region "other"') && apart === null,
    `overlapping: ${lines(overlap)}; apart (the second at rig (25, 14), r 1, band 0 — 7 px from the first's centre, past its 4): ${lines(apart)}`,
    'each vertex holds one region\'s falloff; a sum or a maximum would rewrite the declared g = 1 inside one region wherever another\'s band reaches it',
  );

  // CW16 — every contour refusal is collected with the others.
  const twoBad = refusals(() =>
    buildRig(
      parseConfig(
        contourRigConfig((c) => {
          c.meshes = { ...(c.meshes as object), eye: { contour: { tolerance: 1, margin: 1, spacing: 4, budget: 3 }, r: 8, segments: ['eye'] } };
          c.regions = {};
          (c.bones as Array<Record<string, unknown>>).find((b) => b.name === 'eye')!.tip = [17, 20];
          delete (c.motion as Record<string, unknown>).blink;
        }),
      ),
      islandParts(),
      islandImages(),
    ),
  );
  say(
    'CW16_EVERY_CONTOUR_REFUSAL_IS_COLLECTED_WITH_THE_OTHERS_IN_ONE_RUN',
    hasCode(twoBad, 'CONTOUR_ONE_ISLAND', 'contour mesh "cloth"') && hasCode(twoBad, 'CONTOUR_BUDGET', 'contour mesh "eye"', 'the declared budget is 3'),
    lines(twoBad),
    'cloth as two islands and eye over a 3-vertex budget: one run names both, and nothing falls back to the lattice',
  );

  // CW17 — a lattice part's bytes do not move when another part is a contour mesh.
  const plain = buildRig(rigCfg(), rigParts(), rigImages());
  const mixedCfg = (grid: number): CharacterConfig =>
    rigCfg((c) => {
      (c.meshes as Record<string, unknown>).cloth = { grid, r: 8, segments: ['hem'] };
      (c.meshes as Record<string, unknown>).eye = { contour: { tolerance: 1, margin: 1, spacing: 4 }, r: 8, segments: [['eye', [17, 28], [17, 20]]] };
      c.regions = {};
      delete (c.motion as Record<string, unknown>).blink;
    });
  const mixed = buildRig(mixedCfg(8), rigParts(), rigImages());
  const coarse = buildRig(mixedCfg(4), rigParts(), rigImages());
  const clothText = (r: ReturnType<typeof buildRig>): string => JSON.stringify([r.rig.skins.default.cloth, r.meshReport.find((m) => m.part === 'cloth')]);
  say(
    'CW17_A_LATTICE_PARTS_ATTACHMENT_AND_REPORT_ROW_DO_NOT_MOVE_BESIDE_A_CONTOUR_PART',
    clothText(plain) === clothText(mixed) && clothText(coarse) !== clothText(mixed) && !('mode' in (mixed.meshReport.find((m) => m.part === 'cloth') ?? {})),
    `cloth beside a region eye and beside a contour eye: ${clothText(plain) === clothText(mixed) ? 'the same bytes' : 'DIFFERENT'}; planted grid 4: ${clothText(coarse) === clothText(mixed) ? 'the same' : 'different'}`,
    'the lattice row carries no mode key and the same figures; the two examples\' builds against expected/ (chain suite) hold every other byte',
  );

  // CW18 — a region bone keyed by the idle moves its keys to a control under ctl, as a segment bone's do.
  const keyed = buildRig(parseConfig(contourRigConfig((c) => (c.motion as { tracks: unknown[] }).tracks.push({ bone: 'soft', prop: 'rotate', amp: 1, period: 4, phase: 0 }))), rigParts(), rigImages());
  say(
    'CW18_A_REGION_BONE_THE_IDLE_KEYS_GETS_ITS_CONTROL_LIKE_A_SEGMENT_BONE',
    keyed.controls.includes('soft') && keyed.rig.bones.some((b) => b.name === 'soft_ctl') && !r13.controls.includes('soft'),
    `keyed: controls ${keyed.controls.join(', ')}; unkeyed: controls ${r13.controls.join(', ')}`,
    'a region\'s bone is weighted to, so A15_IDLE_NO_MESH_BONE_KEYS reads it as a mesh bone; under ctl its keys move to soft_ctl',
  );

  // CW19 — configRoles reads a region's bone as bound.
  const roles = configRoles(parseConfig(contourRigConfig()));
  say(
    'CW19_A_REGION_BONE_IS_A_DEFORMING_BONE_IN_THE_ROLES_PROPOSE_AND_STRUCTURE_READ',
    roles.get('soft')?.role === 'deforms' && (roles.get('soft')?.why ?? '').includes('meshes.cloth.contour.regions[0]') && configRoles(rigCfg()).get('soft') === undefined,
    `soft: ${JSON.stringify(roles.get('soft'))}`,
    'without it the control bone would read as binding nothing and keyed by nothing — unclassified — though a mesh is weighted to it',
  );

  // CW20 — the same inputs, the same bytes.
  const again20 = buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages());
  say(
    'CW20_A_CONTOUR_RIG_IS_THE_SAME_BYTES_TWICE',
    rigJsonText(r13.rig) === rigJsonText(again20.rig) && rigJsonText(r13.meshReport) === rigJsonText(again20.meshReport) && rigJsonText(r13.rig) !== rigJsonText(shifted.rig),
    `rig.json ${rigJsonText(r13.rig).length} bytes, mesh_report.json ${rigJsonText(r13.meshReport).length} bytes, twice; planted region at (12, 8): ${rigJsonText(r13.rig) === rigJsonText(shifted.rig) ? 'the same' : 'different'}`,
    'determinism is a contract: no clock, no randomness, a fixed order everywhere',
  );

  // CW21, CW22 — the real build: a contour part through assemble, rig (rigc's gate) and check; and refused before anything is written.
  const dir = temp('contour-wiring');
  try {
    const cfg = assembleConfig();
    const top = EXPECTED_PARTS.parts.find((p) => p.name === 'topwear') as { x: number; y: number; w: number; h: number };
    const skirtTop = EXPECTED_PARTS.parts.find((p) => p.name === 'bottomwear') as { x: number; y: number; w: number };
    cfg.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [top.x + top.w / 2, top.y] },
      { name: 'soft', parent: 'chest', at: [top.x + top.w / 2, top.y + top.h / 2] },
      { name: 'skirt', parent: 'root', at: [skirtTop.x + skirtTop.w / 2, skirtTop.y] },
    ];
    const regions = { ...(cfg.regions as Record<string, string>), bottomwear: 'skirt' };
    delete (regions as Record<string, string>).topwear;
    cfg.regions = regions;
    const contour = { tolerance: 1, margin: 1, spacing: 8, regions: [{ name: 'soft', shape: 'circle', cx: top.x + top.w / 2, cy: top.y + top.h / 2, r: 4, spacing: 2, band: 4, bone: 'soft' }] };
    cfg.meshes = { topwear: { contour, r: 8, segments: [['chest', [top.x + top.w / 2, top.y], [top.x + top.w / 2, top.y + top.h]]] } };
    cfg.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { bone: 'skirt', prop: 'rotate', amp: 2, period: 1, phase: 0 },
      ],
    };
    writeAssembleFixture(dir, cfg);
    writeFileSync(join(dir, 'budget.json'), `${JSON.stringify({ ...cfg, meshes: { topwear: { contour: { ...contour, budget: 4 }, r: 8, segments: (cfg.meshes as { topwear: { segments: unknown } }).topwear.segments } } }, null, 2)}\n`);
    const out = join(dir, 'out');
    const green = runCli(buildArgs(dir, out));
    const reportPath = join(out, 'rig', 'mesh_report.json');
    const rows = existsSync(reportPath) ? (JSON.parse(readFileSync(reportPath, 'utf8')) as Array<Record<string, unknown>>) : [];
    const check = existsSync(join(out, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(out, 'check', 'check.json'), 'utf8')) as Record<string, unknown>) : existsSync(join(out, 'check.json')) ? (JSON.parse(readFileSync(join(out, 'check.json'), 'utf8')) as Record<string, unknown>) : null;
    const meshLine = green.out.split('\n').find((l) => l.includes('mesh topwear')) ?? '';
    say(
      'CW21_A_CONTOUR_PART_BUILDS_GREEN_THROUGH_THE_REAL_BUILD_AND_RIGCS_GATE',
      green.status === 0 && rows.length === 1 && rows[0].mode === 'contour' && rows[0].art_coverage === 1 && check !== null && check.gate_spine_html_green === true && meshLine.includes('contour tol=1 margin=1 spacing=8') && meshLine.includes('region soft->soft'),
      `exit ${green.status}; mesh line "${meshLine.trim()}"; mesh_report rows ${rows.length} (${rows.map((r) => `${String(r.part)} ${String(r.mode)} V ${String(r.vertices)} cover ${String(r.art_coverage)}`).join(', ')}); check.json gate_spine_html_green ${String(check?.gate_spine_html_green)}; last line ${lastLines(green.out, 1).join('').trim()}`,
      'the gate is rigc\'s and it decides: a contour mesh with a region on its own bone, weighted by name, compiled, packed and checked by the same build every lattice goes through',
    );
    const outRed = join(dir, 'out-budget');
    const red = runCli(buildArgs(dir, outRed, 'budget.json'));
    say(
      'CW22_A_CONTOUR_REFUSAL_STOPS_THE_BUILD_BEFORE_THE_RIG_IS_WRITTEN',
      red.status !== 0 && red.out.includes('CONTOUR_BUDGET') && red.out.includes('the declared budget is 4') && !existsSync(join(outRed, 'rig', 'rig.json')),
      `exit ${red.status}; ${red.out.split('\n').find((l) => l.includes('CONTOUR_BUDGET'))?.trim() ?? 'no CONTOUR_BUDGET line'}; rig/rig.json written: ${existsSync(join(outRed, 'rig', 'rig.json'))}`,
      'emit only after green: a refusal is named and the rig is not on disk',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // CW23 — the comparison's poses, by hand.
  const [rot, tr, sc] = FIELD_POSES;
  const p23 = applyAffine(rot.map, [72, 30]);
  const t23 = applyAffine(tr.map, [10, 10]);
  const s23 = applyAffine(sc.map, [72, 30]);
  const th23 = (20 * Math.PI) / 180;
  say(
    'CW23_THE_DECLARED_POSES_MOVE_IMAGE_PX_AS_THEIR_SPINE_KEYS_DO',
    Math.abs(p23[0] - (64 + 8 * Math.cos(th23))) < 1e-12 && Math.abs(p23[1] - (30 - 8 * Math.sin(th23))) < 1e-12 && t23[0] === 14 && t23[1] === 7 && s23[0] === 74 && s23[1] === 30 && Math.hypot(applyAffine(rot.map, [64, 30])[0] - 64, applyAffine(rot.map, [64, 30])[1] - 30) < 1e-12,
    `rotate 20° about (64, 30): (72, 30) -> (${p23.join(', ')}); translate: (10, 10) -> (${t23.join(', ')}); scale 1.25: (72, 30) -> (${s23.join(', ')})`,
    'a positive Spine rotation is counter-clockwise with y up, so on the y-down image a point to the right of the centre rises: y falls by 8 sin 20°; Spine\'s translate (4, 3) is (4, −3) on the image',
  );

  // CW24 — the field, by hand.
  const reg24 = fieldRegion(1);
  const f24 = [fieldAt([64, 30], reg24, tr.map), fieldAt([76, 30], reg24, tr.map), fieldAt([90, 30], reg24, tr.map)];
  say(
    'CW24_THE_FIELD_IS_THE_POINT_PLUS_G_TIMES_THE_CONTROLS_MOTION_AT_THE_POINT',
    JSON.stringify(f24) === '[[68,27],[78,28.5],[90,30]]',
    `translate (4, −3): the centre -> (${f24[0].join(', ')}); (76, 30), 12 px out, g 0.5 -> (${f24[1].join(', ')}); (90, 30), past the band -> (${f24[2].join(', ')})`,
    'the field is what the declaration defines everywhere: g at the point (1, 1 − (12 − 8)/8 = 0.5, 0) times the control\'s displacement',
  );

  // CW25 — the locator: the triangle holding a pixel centre and its barycentric weights.
  const sqV: Array<[number, number]> = [[0, 0], [8, 0], [8, 8], [0, 8]];
  const sqT = [0, 1, 2, 0, 2, 3];
  const find25 = locator(sqV, sqT);
  const a25 = find25([6, 2]);
  const b25 = find25([4, 4]);
  const c25 = find25([9, 4]);
  say(
    'CW25_A_PIXEL_IS_READ_IN_THE_FIRST_TRIANGLE_HOLDING_IT_BY_ITS_BARYCENTRIC_WEIGHTS',
    a25?.t === 0 && JSON.stringify(a25.l) === '[0.25,0.5,0.25]' && b25?.t === 0 && JSON.stringify(b25.l) === '[0.5,0,0.5]' && c25 === null,
    `(6, 2): ${JSON.stringify(a25)}; (4, 4), on the diagonal: ${JSON.stringify(b25)}; (9, 4), outside: ${JSON.stringify(c25)}`,
    'in (0,0) (8,0) (8,8): λ = (1 − x/8, (x − y)/8, y/8); a point on the shared diagonal belongs to the first triangle in index order, a point off the mesh to none',
  );

  // CW26 — the errors: an affine motion is exact on any mesh whose vertices all carry weight 1; zero one vertex and the error is λ times the motion.
  const mask26 = { width: 8, height: 8, alpha: new Uint8Array(64).fill(255) };
  const big = { name: 'all', shape: 'circle', cx: 4, cy: 4, r: 64, spacing: 1, band: 0, bone: 'c' } as const;
  const ones = { label: 'ones', vertices: sqV, triangles: sqT, hull: 4, weights: sqV.map(() => [{ bone: 'c', weight: 1 }]) };
  const holed = { ...ones, weights: sqV.map((_, i) => [{ bone: i === 0 ? 'other' : 'c', weight: 1 }]) };
  const e26 = errors(ones, mask26, 8, big, tr.map);
  const h26 = errors(holed, mask26, 8, big, tr.map);
  say(
    'CW26_THE_LOCAL_ERROR_IS_ZERO_FOR_AN_EXACT_MESH_AND_LAMBDA_TIMES_THE_MOTION_WITH_ONE_VERTEX_LEFT_STILL',
    e26.localMax < 1e-12 && e26.pixels.local === 64 && e26.uncovered === 0 && Math.abs(h26.localMax - 0.9375 * 5) < 1e-12 && h26.worstLocal !== null && h26.worstLocal.pixel.join(',') === '0.5,0.5',
    `all weights 1: local max ${e26.localMax} over ${e26.pixels.local} px; vertex 0 on another bone: local max ${h26.localMax} at (${h26.worstLocal?.pixel.join(', ')}) (by hand λ0 = 1 − 0.5/8 = 0.9375 at (0.5, 0.5), times |(4, −3)| = 5)`,
    'the mesh reproduces the field at its vertices and linearly between them; the error at a pixel is the barycentric share of the vertex that did not move, times the motion',
  );

  // CW27 — the cost: bindings, and the surround density over the pixels g leaves still.
  const small = { name: 'small', shape: 'circle', cx: 2, cy: 2, r: 1, spacing: 1, band: 0, bone: 'c' } as const;
  const c27 = cost({ ...ones, weights: sqV.map((_, i) => (i === 2 ? [{ bone: 'c', weight: 0.5 }, { bone: 'd', weight: 0.5 }] : [{ bone: 'c', weight: 1 }])) }, mask26, 8, small);
  say(
    'CW27_THE_COST_COUNTS_BINDINGS_AND_VERTICES_PER_STILL_PIXEL',
    c27.vertices === 4 && c27.triangles === 2 && c27.bindings === 5 && c27.surroundVertices === 4 && c27.surroundDensity === (1000 * 4) / 60,
    `V ${c27.vertices}, T ${c27.triangles}, bindings ${c27.bindings}, surround ${c27.surroundVertices} vertices over the still pixels, density ${c27.surroundDensity} per 1000 px`,
    'by hand: a circle of radius 1 at (2, 2) holds the 4 pixel centres (1.5..2.5, 1.5..2.5), so 60 of the 64 are still; no corner of the square is inside it; one vertex with two entries makes 5 bindings',
  );

  // CW28 — table 1's contour mesh: the finest declared region spacing whose mesh fits the lattice's vertex count.
  const lattice28 = fieldLattice(FIELD_LATTICE_GRID, fieldRegion(1));
  const picked28 = contourAtBudget(lattice28.vertices.length);
  const idx28 = picked28 === null ? -1 : REGION_SPACINGS.indexOf(picked28.spacing);
  const finer = idx28 > 0 ? fieldContour(REGION_SPACINGS[idx28 - 1]) : null;
  const tooSmall = contourAtBudget(3);
  say(
    'CW28_TABLE_1S_CONTOUR_MESH_IS_THE_FINEST_DECLARED_SPACING_THAT_FITS_THE_LATTICES_VERTEX_COUNT',
    picked28 !== null && picked28.mesh.vertices.length <= lattice28.vertices.length && (idx28 === 0 || (finer !== null && typeof finer !== 'string' && finer.vertices.length > lattice28.vertices.length)) && tooSmall === null,
    `the lattice ${lattice28.vertices.length} V; tried ${picked28?.tried.join('; ') ?? 'none'}; picked spacing ${picked28?.spacing}; planted budget 3: ${tooSmall === null ? 'none fits' : `spacing ${tooSmall.spacing}`}`,
    'the rule picks by vertex count and never by error, so the comparison cannot be tuned toward a pass: the next finer spacing is over the lattice\'s count',
  );

  // CV01–CV13 — tools/real_compare.ts (issue #107): the rules that pick the real part, its test region and poses, and the seam's definition.
  const cvBlock = (x: number, y: number, w: number, h: number): PlacedMask => ({ x, y, width: w, height: h, data: new Uint8Array(w * h).fill(1) });

  // CV01 — a neighbour is a part whose art coincides with or 4-touches the part's.
  const cvP = cvBlock(10, 10, 3, 3);
  const cvMasks: Array<readonly [string, PlacedMask]> = [
    ['P', cvP],
    ['A', cvBlock(13, 10, 2, 2)],
    ['B', cvBlock(11, 11, 2, 2)],
    ['C', cvBlock(14, 10, 2, 2)],
    ['D', cvBlock(13, 13, 2, 2)],
  ];
  const nb01 = neighbours(cvMasks, 'P');
  const moved01 = neighbours([['P', cvP], ['A', cvBlock(14, 10, 2, 2)]], 'P');
  say(
    'CV01_A_NEIGHBOUR_TOUCHES_OR_OVERLAPS_THE_PARTS_ART_AND_A_GAP_OR_A_CORNER_IS_NOT_ONE',
    nb01.join() === 'A,B' && moved01.length === 0,
    `P 3x3 at (10, 10): A beside it at x 13 -> ${nb01.includes('A')}, B over it -> ${nb01.includes('B')}, C one column away -> ${nb01.includes('C')}, D corner to corner -> ${nb01.includes('D')}; planted A moved to x 14: ${moved01.length === 0 ? 'not a neighbour' : moved01.join()}`,
    'by hand: P covers x 10..12; A starts at x 13 (4-adjacent), B shares (11..12, 11..12), C starts at 14 (a column apart), D only meets P at the corner (12, 12)-(13, 13)',
  );

  // CV02 — the seam pairs: a part pixel beside a neighbour pixel that is not the part's.
  const pairs02 = seamPairs(cvBlock(0, 0, 3, 3), cvBlock(3, 0, 3, 3));
  const over02 = seamPairs(cvBlock(0, 0, 3, 3), cvBlock(2, 0, 3, 3));
  const under02 = seamPairs(cvBlock(0, 0, 3, 3), cvBlock(0, 0, 3, 3));
  say(
    'CV02_A_SEAM_PAIR_IS_A_PART_PIXEL_BESIDE_A_NEIGHBOUR_PIXEL_OUTSIDE_THE_PART',
    pairs02.length === 3 && pairs02[0].join() === '2,0,3,0' && over02.length === 3 && over02[0].join() === '2,0,3,0' && under02.length === 0,
    `side by side: ${pairs02.length} pair(s), the first ${pairs02[0]?.join(',')}; overlapping one column: ${over02.length}, the first ${over02[0]?.join(',')}; planted neighbour wholly under the part: ${under02.length}`,
    'by hand: column 2 of the part meets column 3 of the neighbour on 3 rows; where they overlap (column 2) the neighbour pixel is the part\'s, so only column 3 counts; a neighbour wholly under the part has no seam with it',
  );

  // CV03, CV04 — the kind of a part and the rule's order.
  const kinds03 = ['head:front hair', 'full:back hair', 'full:handwear-r', 'full:bottomwear', 'head:neck', 'head:headwear'].map(kindOf);
  say(
    'CV03_A_PARTS_KIND_IS_READ_OFF_ITS_TAG',
    kinds03.join() === 'hair,hair,clothing,clothing,other,other',
    `front hair, back hair, handwear-r, bottomwear, neck, headwear -> ${kinds03.join(', ')}`,
    'the rule prefers hair and clothing over any other part; the tag, not the part\'s name, says which',
  );
  const order04 = ranked([
    { example: 'x', part: 'n', kind: 'other', neighbours: 9 },
    { example: 'x', part: 'c3', kind: 'clothing', neighbours: 3 },
    { example: 'x', part: 'h5', kind: 'hair', neighbours: 5 },
    { example: 'y', part: 'c5', kind: 'clothing', neighbours: 5 },
  ]).map((c) => c.part);
  say(
    'CV04_THE_RULE_ORDERS_HAIR_AND_CLOTHING_FIRST_THEN_MORE_NEIGHBOURS_THEN_THE_ORDER_GIVEN',
    order04.join() === 'h5,c5,c3,n',
    `${order04.join(' > ')}`,
    'by hand: the other-kind part with 9 neighbours goes last; h5 and c5 tie on 5 and h5 was given first',
  );

  // CV05 — the region rule: the last link's midpoint, the nearest art pixel, a tenth of the box.
  const cfg05 = {
    bones: [
      { name: 'trunk', parent: 'root', at: [0, 0] as Point },
      { chain: 'c', parent: 'trunk', points: [[10, 10], [10, 20]] as Point[], tip: [14, 30] as Point },
    ],
    meshes: { p: { grid: 8, r: 2, segments: [['trunk', [0, 0], [0, 10]], 'c'] as Array<string | [string, Point, Point]> } },
  };
  const full05 = cvBlock(0, 0, 40, 40);
  const t05 = testRegion(cfg05, 'p', full05, { w: 40, h: 33 });
  const holed05 = cvBlock(0, 0, 40, 40);
  holed05.data[25 * 40 + 12] = 0;
  const h05 = testRegion(cfg05, 'p', holed05, { w: 40, h: 33 });
  const noChain05 = testRegion({ ...cfg05, meshes: { p: { grid: 8, r: 2, segments: [['trunk', [0, 0], [0, 10]]] } } }, 'p', full05, { w: 40, h: 33 });
  const chainFirst05 = testRegion({ ...cfg05, meshes: { p: { grid: 8, r: 2, segments: ['c'] } } }, 'p', full05, { w: 40, h: 33 });
  const ok05 = typeof t05 !== 'string' && t05.cx === 12.5 && t05.cy === 25.5 && t05.r === 3 && t05.band === 3 && t05.parent === 'trunk' && t05.chain === 'c' && t05.mid.join() === '12,25';
  say(
    'CV05_THE_TEST_REGION_IS_PLACED_BY_THE_STATED_RULE_AND_REFUSED_WHERE_IT_NAMES_NOTHING',
    ok05 && typeof h05 !== 'string' && h05.cx === 11.5 && h05.cy === 24.5 && typeof noChain05 === 'string' && typeof chainFirst05 === 'string',
    `${typeof t05 === 'string' ? t05 : `centre (${t05.cx}, ${t05.cy}), r ${t05.r}, band ${t05.band}, under ${t05.parent}`}; planted midpoint pixel cleared: ${typeof h05 === 'string' ? h05 : `(${h05.cx}, ${h05.cy})`}; no chain: ${noChain05}; a chain first: ${chainFirst05}`,
    'by hand: the last link (10, 20) -> (14, 30) has midpoint (12, 25), on pixel (12, 25), centre (12.5, 25.5); floor(min(40, 33) / 10) = 3; with (12, 25) cleared, (11, 24), (12, 24) and (11, 25) are all sqrt(0.5) from the midpoint and (11, 24) is first in row-major order',
  );

  // CV06 — the region spacings: #104's ten, scaled by grid / 8.
  const sp06 = regionSpacings(12);
  say(
    'CV06_THE_REGION_SPACINGS_ARE_104S_SCALED_BY_THE_GRID_SO_THE_COARSEST_IS_THE_BACKGROUND',
    sp06.join() === '1.5,3,4.5,6,7.5,9,12,15,18,24' && regionSpacings(8).join() === BASE_SPACINGS.join() && sp06[sp06.length - 1] === 2 * 12,
    `grid 12 -> ${sp06.join(', ')}; grid 8 -> ${regionSpacings(8).join(', ')}`,
    'by hand: 12 / 8 = 1.5 times 1, 2, 3, 4, 5, 6, 8, 10, 12, 16; at #104\'s grid 8 the list is #104\'s own',
  );

  // CV07 — the poses: #104's, the translation scaled by r / 8.
  const p07 = regionPoses([64, 30], 8);
  const q07 = regionPoses([0, 0], 11);
  const eq07 = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  say(
    'CV07_THE_POSES_ARE_104S_WITH_THE_TRANSLATION_SCALED_BY_THE_RADIUS',
    eq07(p07[0].map, FIELD_POSES[0].map) && eq07(p07[1].map, FIELD_POSES[1].map) && eq07(p07[2].map, FIELD_POSES[2].map) && eq07(q07[1].map, [1, 0, 0, 1, 5.5, -4.125]) && q07[1].tracks.map((t) => `${t.prop} ${t.amp}`).join() === 'translatex 5.5,translatey 4.125' && q07[2].tracks.every((t) => t.amp === 0.25 && t.base === 1),
    `at #104's centre and r 8: ${p07.map((p) => p.map.map((v) => pyRound(v, 4)).join(' ')).join(' | ')}; r 11 translation ${q07[1].map.slice(4).join(', ')} image px, keys ${q07[1].tracks.map((t) => `${t.prop} ${t.amp}`).join(', ')}`,
    'by hand: r 8 gives (4, -3), #104\'s translation; r 11 gives (5.5, -4.125) image px, which is (5.5, 4.125) in Spine\'s y up',
  );

  // CV08 — the pose tracks reach the pose at half the idle and the opposite one at its start.
  const per08 = 4;
  const peak08 = per08 * (POSE_PHASE + 0.25);
  say(
    'CV08_A_POSE_TRACK_PEAKS_AT_THE_DECLARED_POSE',
    peak08 === 2 && sineAt(peak08, 20, per08, POSE_PHASE, 0) === 20 && sineAt(0, 20, per08, POSE_PHASE, 0) === -20 && sineAt(peak08, 0.25, per08, POSE_PHASE, 1) === 1.25 && sineAt(1, 20, per08, POSE_PHASE, 0) === 0,
    `peak at t ${peak08}: rotate ${sineAt(peak08, 20, per08, POSE_PHASE, 0)}, scale ${sineAt(peak08, 0.25, per08, POSE_PHASE, 1)}; t 0: ${sineAt(0, 20, per08, POSE_PHASE, 0)}; t 1: ${sineAt(1, 20, per08, POSE_PHASE, 0)}`,
    'by hand: 2 pi (2/4 - 1/4) = pi/2 and sin(pi/2) = 1; at t 0 the argument is -pi/2; at t 1 it is 0',
  );

  // CV09 — rig px to Spine world.
  const w09 = [toWorldPx([50, 60], [100, 60]), toWorldPx([0, 0], [100, 60]), toWorldPx([75.5, 10.5], [100, 60])];
  say(
    'CV09_A_RIG_PIXEL_IS_CARRIED_TO_SPINES_WORLD_ABOUT_THE_ROOT',
    w09.map((p) => p.join(' ')).join() === '0 0,-50 60,25.5 49.5',
    w09.map((p) => `(${p.join(', ')})`).join(', '),
    'by hand: the root stands at the canvas\'s bottom centre (50, 60) and y turns up',
  );

  // CV10 — a displacement is the same barycentric mix of the posed triangle.
  const quad10 = { rest: [0, 0, 10, 0, 10, 10, 0, 10], triangles: [0, 1, 2, 0, 2, 3] };
  const shift10 = displacement({ ...quad10, posed: [3, 4, 13, 4, 13, 14, 3, 14] });
  const scale10 = displacement({ ...quad10, posed: [0, 0, 20, 0, 20, 20, 0, 20] });
  const d10 = [shift10([5, 5]), scale10([2, 7]), shift10([20, 20])];
  say(
    'CV10_A_DISPLACEMENT_IS_READ_OFF_THE_POSED_TRIANGLE_AND_NONE_OFF_THE_MESH',
    d10[0]?.join() === '3,4' && d10[1]?.join() === '2,7' && d10[2] === null,
    `translated by (3, 4): ${d10[0]?.join(', ')}; scaled 2 about the origin, at (2, 7): ${d10[1]?.join(', ')}; off the mesh: ${d10[2] === null ? 'none' : d10[2].join(', ')}`,
    'by hand: a translation moves every point by itself; a scale of 2 about the origin moves (2, 7) by (2, 7); (20, 20) lies in no rest triangle',
  );

  // CV11 — the seam opening: the two sides' displacements apart.
  const pair11: Array<[number, number, number, number]> = [[0, 0, 1, 0]];
  const o11 = seamOpening(pair11, () => [3, 4], () => [0, 0], [10, 10]);
  const both11 = seamOpening(pair11, () => [3, 4], () => [3, 4], [10, 10]);
  const u11 = seamOpening(pair11, () => [3, 4], () => null, [10, 10]);
  say(
    'CV11_A_SEAM_OPENS_BY_HOW_FAR_ITS_TWO_SIDES_MOVE_APART',
    o11.max === 5 && o11.at?.join() === '0,0,1,0' && both11.max === 0 && u11.pairs === 0 && u11.unread === 1,
    `part moved (3, 4), neighbour still: ${o11.max}; both moved (3, 4): ${both11.max}; neighbour unread: ${u11.pairs} measured, ${u11.unread} unread`,
    'by hand: |(3, 4) - (0, 0)| = 5; a seam moved whole does not open; a side no rest triangle holds is counted as unread, not as 0',
  );

  // CV12 — a frame's openings off a rigc-geometry/1 shape: per pair, in neighbour order, NaN where a side is absent.
  const quadAt13 = (x0: number, y0: number): number[] => [x0, y0, x0 + 10, y0, x0 + 10, y0 + 10, x0, y0 + 10];
  // Size 20 x 20: rig (x, y) is world (x - 10, 20 - y). The part's pixels (2, 12) and (3, 12) are world (-7.5, 7.5) and (-6.5, 7.5): inside a quad at world (-10, 0).
  const geo13 = {
    rest: [
      { slot: 'p', vertices: quadAt13(-10, 0), triangles: [0, 1, 2, 0, 2, 3] },
      { slot: 'n', vertices: quadAt13(-10, 0), triangles: [0, 1, 2, 0, 2, 3] },
    ],
    frames: [
      { time: 0, attachments: [{ slot: 'p', vertices: quadAt13(-7, 4) }, { slot: 'n', vertices: quadAt13(-10, 0) }] },
      { time: 1, attachments: [{ slot: 'p', vertices: quadAt13(-7, 4) }] },
    ],
  };
  const by13: Array<readonly [string, Array<[number, number, number, number]>]> = [['n', [[2, 12, 3, 12]]]];
  const f13 = [frameOpenings(geo13, 0, 'p', by13, [20, 20]), frameOpenings(geo13, 1, 'p', by13, [20, 20])];
  say(
    'CV12_A_FRAMES_SEAM_OPENINGS_ARE_READ_PAIR_BY_PAIR_OFF_THE_POSED_GEOMETRY',
    f13[0].length === 1 && f13[0][0] === 5 && f13[1].length === 1 && Number.isNaN(f13[1][0]),
    `part moved (3, 4) over a still neighbour: ${f13[0][0]}; the neighbour absent from the frame: ${f13[1][0]}`,
    'by hand: |(3, 4)| = 5; a neighbour slot the frame does not draw is not a seam that held, so it reads NaN, not 0',
  );

  // CV13 — the out-of-tree config: the control bone, its tracks, and the mesh switched; the loader takes it; the input is not touched.
  const raw12 = rigConfig();
  const before12 = JSON.stringify(raw12);
  const t12 = { cx: 18.5, cy: 14.5, r: 3, band: 3, chain: 'hem', mid: [18, 14] as Point, parent: 'body' };
  const pose12 = regionPoses([18.5, 14.5], 3)[0];
  const lat12 = variantConfig(raw12 as Parameters<typeof variantConfig>[0], 'cloth', t12, pose12, null);
  const con12 = variantConfig(raw12 as Parameters<typeof variantConfig>[0], 'cloth', t12, pose12, { spacing: 16, regionSpacing: 2 });
  const latErr12 = load(lat12 as Record<string, unknown>);
  const conErr12 = load(con12 as Record<string, unknown>);
  const conMesh12 = (con12.meshes as Record<string, Record<string, unknown>>).cloth;
  const track12 = ((lat12.motion as Record<string, unknown>).tracks as Array<Record<string, unknown>>).find((tr) => tr.bone === CONTROL);
  say(
    'CV13_THE_OUT_OF_TREE_CONFIG_ADDS_THE_CONTROL_AND_ITS_TRACKS_AND_LOADS',
    latErr12 === null && conErr12 === null && JSON.stringify(raw12) === before12 && !('grid' in conMesh12) && 'contour' in conMesh12 && 'grid' in (lat12.meshes as Record<string, Record<string, unknown>>).cloth && track12?.prop === 'rotate' && track12.amp === 20 && track12.period === 4 && track12.phase === POSE_PHASE,
    `lattice copy: ${lines(latErr12)}; contour copy: ${lines(conErr12)}; the control track ${JSON.stringify(track12)}; the input ${JSON.stringify(raw12) === before12 ? 'unchanged' : 'CHANGED'}`,
    'the tracked config is copied, never edited; the lattice copy keeps grid and gains only the bone and its track',
  );

  // CV14–CV17 — the diagnosis issue #110 asked for (tools/local_compare.ts, tools/real_compare.ts): every pixel's error,
  // the distribution behind a maximum, the count-only pick, and where a worst pixel sits. One hand-computed case: a 4x4
  // all-art mask, the square (0,0) (4,0) (4,4) (0,4) as triangles 0 = (0,1,2) (y <= x) and 1 = (0,2,3), only vertex 0
  // weighted to the control "c" (weight 1), the region a circle about (0, 0), r 2, band 1, the pose a translation by
  // (1, 0). Then a pixel moves by λ0 = 1 - max(x, y) / 4 on the mesh and by g on the field, and its error is |λ0 - g|.
  const sq14: ComparedMesh = { label: 'square', vertices: [[0, 0], [4, 0], [4, 4], [0, 4]], triangles: [0, 1, 2, 0, 2, 3], hull: 4, weights: [[{ bone: 'c', weight: 1 }], [], [], []] };
  const mask14 = { width: 4, height: 4, alpha: new Uint8Array(16).fill(255) };
  const reg14: ContourRegionSpec = { name: 'c', shape: 'circle', cx: 0, cy: 0, r: 2, band: 1, spacing: 1, bone: 'c' };
  const move14: [number, number, number, number, number, number] = [1, 0, 0, 1, 1, 0];
  const e14 = errors(sq14, mask14, 8, reg14, move14);
  const read14 = pixelErrors(sq14, mask14, 8, reg14, move14);
  const holed14 = errors({ ...sq14, triangles: [0, 1, 2] }, mask14, 8, reg14, move14);
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-12;
  // By hand: local (d <= 2) (0.5,0.5) (1.5,0.5) (0.5,1.5): errors 1/8, 3/8, 3/8. Band: (1.5,1.5) |5/8 - (3 - √4.5)|,
  // (2.5,0.5) and (0.5,2.5) |3/8 - (3 - √6.5)|, (2.5,1.5) and (1.5,2.5) |3/8 - (3 - √8.5)|. Outside (d >= 3): λ0, largest 3/8 at (2.5,2.5).
  const tMax = Math.abs(3 / 8 - (3 - Math.sqrt(8.5)));
  say(
    'CV14_EVERY_PIXELS_ERROR_IS_READ_ONCE_AND_THE_WORST_LOCAL_AND_TRANSITION_PIXELS_NAME_THEIR_TRIANGLE',
    read14.length === 16 && read14.every((x) => x !== null) &&
      e14.pixels.local === 3 && e14.pixels.transition === 5 && e14.pixels.outside === 8 &&
      near(e14.localMax, 3 / 8) && near(e14.localRms, Math.sqrt((1 / 64 + 9 / 64 + 9 / 64) / 3)) && near(e14.outsideMax, 3 / 8) && near(e14.transitionMax, tMax) &&
      e14.worstLocal?.pixel.join() === '1.5,0.5' && e14.worstLocal.corners.join() === '0,1,2' &&
      e14.worstTransition?.pixel.join() === '2.5,1.5' && e14.worstTransition.triangle === 0 &&
      holed14.uncovered === 6,
    `pixels ${e14.pixels.local} / ${e14.pixels.transition} / ${e14.pixels.outside}; local max ${e14.localMax} at (${e14.worstLocal?.pixel.join(', ')}) corners ${e14.worstLocal?.corners.join(', ')}; transition max ${e14.transitionMax} (by hand ${tMax}) at (${e14.worstTransition?.pixel.join(', ')}) in triangle ${e14.worstTransition?.triangle}; outside max ${e14.outsideMax}; planted, triangle 1 removed: ${holed14.uncovered} uncovered`,
    'issue #110 asks where the worst pixel sits and what triangle holds it; the error of every pixel is the one §3 defines, and the maxima are folds over the same per-pixel reading, first in row-major order at a tie; the six pixels above the diagonal lie in triangle 1 alone',
  );

  // CV15 — the distribution: strictly above a bar, per class, by triangle, most pixels first.
  const over14 = pixelsOver(read14, 'local', 0.2);
  const overT14 = pixelsOver(read14, 'transition', 0.2);
  const atMax14 = pixelsOver(read14, 'local', 3 / 8);
  say(
    'CV15_THE_PIXELS_ABOVE_A_BAR_ARE_COUNTED_PER_CLASS_AND_TRIANGLE_AND_THE_BAR_ITSELF_IS_NOT_ABOVE',
    over14.pixels === 2 && over14.of === 3 && over14.triangles.map((x) => `${x.triangle}:${x.pixels}`).join() === '0:1,1:1' &&
      overT14.pixels === 3 && overT14.of === 5 && overT14.triangles.map((x) => `${x.triangle}:${x.pixels}`).join() === '0:2,1:1' &&
      atMax14.pixels === 0,
    `local above 0.2: ${over14.pixels} of ${over14.of} (${over14.triangles.map((x) => `${x.triangle}: ${x.pixels}`).join(', ')}); transition above 0.2: ${overT14.pixels} of ${overT14.of} (${overT14.triangles.map((x) => `${x.triangle}: ${x.pixels}`).join(', ')}); planted bar 3/8, the local maximum: ${atMax14.pixels}`,
    'by hand: local errors 1/8, 3/8, 3/8 (one in each triangle above 0.2); transition 0.0755 twice, 0.2537 (triangle 0), 0.2905 in triangle 0 and in 1 — a maximum is one pixel, the distribution says whether a few triangles or the whole region hold it',
  );

  // CV16 — the count-only pick: the first spacing whose mesh fits, a refusal passed over, none when nothing fits.
  const sizes16 = new Map<number, number>([[2, 10], [3, 6], [4, 4]]);
  const make16 = (s: number): { vertices: number[] } | string => (sizes16.has(s) ? { vertices: new Array<number>(sizes16.get(s) as number).fill(0) } : 'CONTOUR_COVERAGE');
  const fits16 = pickAtBudget([1, 2, 3, 4], 6, make16);
  const none16 = pickAtBudget([1, 2, 3, 4], 3, make16);
  say(
    'CV16_THE_COUNT_ONLY_RULE_PICKS_THE_FINEST_SPACING_THAT_FITS_AND_NONE_WHEN_NONE_DOES',
    fits16.spacing === 3 && fits16.tried.join('; ') === '1: CONTOUR_COVERAGE; 2: 10 V; 3: 6 V' && none16.mesh === null && none16.tried.length === 4 &&
      SWEEP_TOLERANCES.includes(1) && SWEEP_TOLERANCES.every((v, i) => i === 0 || v > SWEEP_TOLERANCES[i - 1]),
    `budget 6: spacing ${fits16.spacing}, tried ${fits16.tried.join('; ')}; planted budget 3: ${none16.mesh === null ? 'none' : `spacing ${none16.spacing}`} after ${none16.tried.length}; sweep tolerances ${SWEEP_TOLERANCES.join(', ')}`,
    'the region spacing is chosen by vertex count and never by error, at every tolerance the sweep reads; a spacing the settled refusals refuse is passed over and named; the sweep includes the shipped tolerance 1',
  );

  // CV17 — where a worst pixel sits, in words: corners by kind, g, the distances, the triangle's shape.
  const wl14 = e14.worstLocal;
  const said = wl14 === null ? '' : describeWorst(sq14, wl14, reg14, [10, 20], true);
  const saidLattice = wl14 === null ? '' : describeWorst(sq14, wl14, reg14, [10, 20], false);
  say(
    'CV17_A_WORST_PIXEL_IS_DESCRIBED_BY_ITS_TRIANGLES_CORNERS_THEIR_G_AND_ITS_DISTANCE_TO_THE_OUTLINE',
    said.startsWith('0.375 at (11.5, 20.5) rig px, g 1.000, 0.500 px from the outline, -0.419 px from the region\'s edge; triangle 0 [outline v0 (10, 20) g 1.000; outline v1 (14, 20) g 0.000; outline v2 (14, 24) g 0.000], smallest angle 45°, longest edge 5.657 px') &&
      !saidLattice.includes('from the outline'),
    `${said} | planted, as a lattice: ${saidLattice}`,
    'by hand: (1.5, 0.5) is 0.5 px from the edge y = 0, √2.5 - 2 = -0.419 px from the circle, in triangle 0 whose corners are hull vertices 0, 1, 2 at g 1, 0, 0 and whose longest edge is the diagonal 4√2; a lattice\'s hull is not the art\'s outline, so no distance to it is printed',
  );

  // CW88 — issue #265: contour.maxEdge loads as a length, and anything else is refused by name.
  const edge88 = (v: unknown): PartsError | null => load(contourRigConfig((c) => (contourCloth(c).maxEdge = v as number)));
  const bad88 = [0, -1, '4'].map((v) => ({ v, e: edge88(v) }));
  say(
    'CW88_CONTOUR_MAXEDGE_LOADS_AS_A_LENGTH_ABOVE_0_AND_ANYTHING_ELSE_IS_REFUSED_BY_NAME',
    edge88(4) === null && bad88.every(({ e }) => e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.cloth.contour.maxEdge'),
    `4: ${lines(edge88(4))}; ${bad88.map(({ v, e }) => `${JSON.stringify(v)}: ${lines(e)}`).join(' | ')}`,
    'issue #265: the outline\'s longest edge is an authored length like spacing, optional and with no default — absent cuts nothing',
  );

  // CW89 — the rig stage hands maxEdge to the contour mesh and echoes it in the row only when declared.
  const rowOf89 = (r: RigOutput): Record<string, unknown> => r.meshReport.find((m) => m.part === 'cloth') as unknown as Record<string, unknown>;
  const with89 = rowOf89(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).maxEdge = 4))), rigParts(), rigImages()));
  const without89 = rowOf89(buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages()));
  const params89 = (row: Record<string, unknown>): Record<string, unknown> => row.params as Record<string, unknown>;
  const cut89 = (row: Record<string, unknown>): unknown => (row.contour as Record<string, unknown>).outlineCut;
  say(
    'CW89_THE_RIG_STAGE_CUTS_THE_OUTLINE_AT_MAXEDGE_AND_ECHOES_IT_ONLY_WHEN_DECLARED',
    params89(with89).maxEdge === 4 &&
      cut89(with89) === 8 &&
      (with89.hull as number) === (without89.hull as number) + 8 &&
      Object.keys(params89(without89)).join() === 'tolerance,margin,spacing,budget,stray' &&
      cut89(without89) === undefined,
    `with: params ${JSON.stringify(params89(with89))}, hull ${String(with89.hull)}, outlineCut ${String(cut89(with89))}; without: params ${JSON.stringify(params89(without89))}, hull ${String(without89.hull)}`,
    "by hand: the fixture's cloth (16x8 at margin 1, tolerance 0) traces CT01's outline at 16x8 — two 16-px edges cut in 4 (3 points each) and two 8-px edges in 2 (1 each) at maxEdge 4: 8 points, none where the pinch region's support (radius 4 round part px (12, 8)) reaches the outline; a mesh that does not declare it writes the row it always wrote",
  );

  // CW90 — issue #326: contour.bridges loads as true only, and the rig stage hands it to the mesh and echoes it only when declared.
  const bridges90 = (v: unknown): PartsError | null => load(contourRigConfig((c) => (contourCloth(c).bridges = v as true)));
  const bad90 = [false, 'yes', 1].map((v) => ({ v, e: bridges90(v) }));
  const with90 = rowOf89(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).bridges = true))), rigParts(), rigImages()));
  const att90 = (r: RigOutput): unknown => (r.rig.skins.default.cloth as Record<string, unknown>).cloth;
  const meshWith90 = att90(buildRig(parseConfig(contourRigConfig((c) => (contourCloth(c).bridges = true))), rigParts(), rigImages()));
  const meshWithout90 = att90(buildRig(parseConfig(contourRigConfig()), rigParts(), rigImages()));
  const bridgesRow90 = (row: Record<string, unknown>): unknown => (row.contour as Record<string, unknown>).bridges;
  say(
    'CW90_CONTOUR_BRIDGES_LOADS_AS_TRUE_ONLY_AND_THE_RIG_STAGE_ECHOES_IT_ONLY_WHEN_DECLARED',
    bridges90(true) === null &&
      bad90.every(({ e }) => e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.cloth.contour.bridges') &&
      params89(with90).bridges === true &&
      JSON.stringify(bridgesRow90(with90)) === JSON.stringify({ islands: [128], units: [[128]], joins: [] }) &&
      JSON.stringify(meshWith90) === JSON.stringify(meshWithout90) &&
      !('bridges' in params89(without89)) &&
      bridgesRow90(without89) === undefined,
    `true: ${lines(bridges90(true))}; ${bad90.map(({ v, e }) => `${JSON.stringify(v)}: ${lines(e)}`).join(' | ')}; declared: params ${JSON.stringify(params89(with90))}, bridges ${JSON.stringify(bridgesRow90(with90))}, attachment as undeclared ${JSON.stringify(meshWith90) === JSON.stringify(meshWithout90)}`,
    "issue #326: bridges has one value, true, and no default; the fixture's cloth is one 16x8 island (128 art px), so declaring it writes the attachment it always wrote and only the row says it was read",
  );

  // CW91 — issue #475 (Bars 1 & 2): the 5 calibrated example characters (15 outfit configs) are reproduced within <= 6 px
  // on outer radius R_s (max |dR| = 5 px) and <= 3 px on core radius r_s by alpha = 0.22 and clearance = 3.8 px, while
  // the torso-midline fallback (projecting chest or intersecting neck->hip onto apex_r->apex_l) misses all 5 (0/5 within 6 px).
  const fit91 = CALIBRATED_BUST_FIXTURES.map((f) => {
    const [br, bl] = deriveBustRegions({
      apex_r: f.landmarks.apex_r,
      apex_l: f.landmarks.apex_l,
      cleavage: f.landmarks.cleavage,
    });
    const Rr = (br.shape === 'circle' ? br.r : 0) + br.band;
    const Rl = (bl.shape === 'circle' ? bl.r : 0) + bl.band;
    const dR_r = Rr - f.calibrated.bust_r.R;
    const dR_l = Rl - f.calibrated.bust_l.R;
    const dr_r = (br.shape === 'circle' ? br.r : 0) - f.calibrated.bust_r.r;
    const dr_l = (bl.shape === 'circle' ? bl.r : 0) - f.calibrated.bust_l.r;
    const dband_r = br.band - f.calibrated.bust_r.band;
    const dband_l = bl.band - f.calibrated.bust_l.band;
    const fb = midlineFallbackCleavage(f);
    return {
      id: f.id,
      outfits: f.outfits.length,
      matchDerived:
        br.shape === 'circle' &&
        bl.shape === 'circle' &&
        br.cx === f.calibrated.bust_r.cx &&
        br.cy === f.calibrated.bust_r.cy &&
        bl.cx === f.calibrated.bust_l.cx &&
        bl.cy === f.calibrated.bust_l.cy &&
        Rr === f.derived.bust_r.R &&
        Rl === f.derived.bust_l.R &&
        br.r === f.derived.bust_r.r &&
        bl.r === f.derived.bust_l.r &&
        br.band === f.derived.bust_r.band &&
        bl.band === f.derived.bust_l.band &&
        dR_r === f.residual.dR_r &&
        dR_l === f.residual.dR_l &&
        dr_r === f.residual.dr_r &&
        dr_l === f.residual.dr_l &&
        dband_r === f.residual.dband_r &&
        dband_l === f.residual.dband_l,
      withinBound: Math.abs(dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(dR_l) <= BUST_RESIDUAL_BOUND_PX && Math.abs(dr_r) <= 3 && Math.abs(dr_l) <= 3,
      maxAbsDR: Math.max(Math.abs(dR_r), Math.abs(dR_l)),
      maxAbsDr: Math.max(Math.abs(dr_r), Math.abs(dr_l)),
      fbMatch:
        fb.chestProjection.dR_r === f.midlineFallbackResidual.chestProjection[0] &&
        fb.chestProjection.dR_l === f.midlineFallbackResidual.chestProjection[1] &&
        fb.neckHipIntersection.dR_r === f.midlineFallbackResidual.neckHipIntersection[0] &&
        fb.neckHipIntersection.dR_l === f.midlineFallbackResidual.neckHipIntersection[1],
      fbWithin6:
        (Math.abs(fb.chestProjection.dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(fb.chestProjection.dR_l) <= BUST_RESIDUAL_BOUND_PX) ||
        (Math.abs(fb.neckHipIntersection.dR_r) <= BUST_RESIDUAL_BOUND_PX && Math.abs(fb.neckHipIntersection.dR_l) <= BUST_RESIDUAL_BOUND_PX),
      summary: `${f.id}: dR=(${dR_r},${dR_l}) dr=(${dr_r},${dr_l}) fb=(${fb.chestProjection.dR_r},${fb.chestProjection.dR_l})`,
    };
  });
  const maxDR91 = Math.max(...fit91.map((x) => x.maxAbsDR));
  const maxDr91 = Math.max(...fit91.map((x) => x.maxAbsDr));
  const outfits91 = fit91.reduce((s, x) => s + x.outfits, 0);
  say(
    'CW91_CALIBRATED_BUST_REGIONS_ARE_REPRODUCED_WITHIN_6_PX_BY_ALPHA_022_AND_CLEARANCE_38_AND_MIDLINE_FALLBACK_MISSES_ALL_5',
    BUST_FIT_ALPHA === DEFAULT_BUST_ALPHA &&
      BUST_FIT_CLEARANCE === DEFAULT_BUST_CLEARANCE &&
      fit91.length === 5 &&
      outfits91 === 15 &&
      fit91.every((x) => x.matchDerived && x.withinBound && x.fbMatch && !x.fbWithin6) &&
      maxDR91 === 5 &&
      maxDr91 === 3,
    `5 characters (${outfits91} outfit sets) at alpha=${BUST_FIT_ALPHA}, clearance=${BUST_FIT_CLEARANCE} px: max |dR|=${maxDR91} px (<= ${BUST_RESIDUAL_BOUND_PX}), max |dr|=${maxDr91} px, midline fallback 0/5 within 6 px (${fit91.map((x) => x.summary).join('; ')})`,
    'issue #475: one alpha (0.22) and one clearance (3.8 px) reproduce all 5 calibrated characters within <= 6 px on outer radius R_s and <= 3 px on core radius r_s, whereas projecting the torso midline onto apex_r->apex_l misses cleavage by 14-93 px on 3/4-yaw characters (0/5), so all three landmarks are required',
  );

  // CW92 — issue #475 (Bars 3 & 4): contour.bust builds byte-identically to explicitly linear circles and wires
  // through configRoles; moving apex_r/apex_l by 20 px moves cx/cy by 20 px; clearance = 0 is
  // refused by CONFIG_BUST_CLEARANCE across all 5 calibrated characters (and bypassing CONFIG_BUST_CLEARANCE lets an
  // epsilon = 0 collinear build pass RIG_CONTOUR_REGIONS_OVERLAP); and an overlapping vertex names contour.bust.clearance.
  const bustSpec92 = { apex_r: [14, 14] as Point, apex_l: [22, 14] as Point, cleavage: [18, 14] as Point, alpha: 0.5, clearance: 1, spacing: 2 };
  const bustCfg92 = (bust: unknown, regions?: unknown): Record<string, unknown> =>
    contourRigConfig((c) => {
      (c.bones as Array<Record<string, unknown>>).push(
        { name: 'boob_r', parent: 'body', at: [14, 14] },
        { name: 'boob_l', parent: 'body', at: [22, 14] },
      );
      const cl = contourCloth(c);
      if (regions === undefined) delete cl.regions;
      else cl.regions = regions;
      if (bust !== undefined) cl.bust = bust;
    });
  const builtBust92 = buildRig(parseConfig(bustCfg92(bustSpec92)), rigParts(), rigImages());
  const authoredBustRegions92 = deriveBustRegions(bustSpec92);
  const linearBustRegions92 = authoredBustRegions92.map(region => ({ ...region, falloff: 'linear' }));
  const builtEquiv92 = buildRig(parseConfig(bustCfg92(undefined, linearBustRegions92)), rigParts(), rigImages());
  const authoredDefault92 = buildRig(parseConfig(bustCfg92(undefined, authoredBustRegions92)), rigParts(), rigImages());
  const roles92 = configRoles(parseConfig(bustCfg92(bustSpec92)));
  const moved20 = deriveBustRegions({
    apex_r: [CALIBRATED_BUST_FIXTURES[0].landmarks.apex_r[0] + 20, CALIBRATED_BUST_FIXTURES[0].landmarks.apex_r[1] - 20],
    apex_l: [CALIBRATED_BUST_FIXTURES[0].landmarks.apex_l[0] - 20, CALIBRATED_BUST_FIXTURES[0].landmarks.apex_l[1] + 20],
    cleavage: CALIBRATED_BUST_FIXTURES[0].landmarks.cleavage,
  });
  const baseDerived92 = deriveBustRegions(CALIBRATED_BUST_FIXTURES[0].landmarks);
  const shiftedBust92 = buildRig(parseConfig(bustCfg92({ ...bustSpec92, apex_r: [13, 14] as Point })), rigParts(), rigImages());
  const zeroClearanceAll5 = CALIBRATED_BUST_FIXTURES.map((f) =>
    load(bustCfg92({ apex_r: f.landmarks.apex_r, apex_l: f.landmarks.apex_l, cleavage: f.landmarks.cleavage, clearance: 0 })),
  );
  // Mutant: if CONFIG_BUST_CLEARANCE is bypassed by feeding deriveBustRegions({ ...bustSpec92, clearance: 0 }) directly
  // as contour.regions, collinear touching circles (R_r + R_l = D) pass RIG_CONTOUR_REGIONS_OVERLAP because regionWeight
  // is strictly > 0 only inside < R.
  const bypassedZeroClearance92 = refusals(() =>
    buildRig(parseConfig(bustCfg92(undefined, deriveBustRegions({ ...bustSpec92, clearance: 0 }))), rigParts(), rigImages()),
  );
  const overlapWithBustHint92 = refusals(() =>
    buildRig(
      parseConfig(bustCfg92(bustSpec92, [{ name: 'pinch', shape: 'circle', cx: 14, cy: 14, r: 2, spacing: 2, band: 2, bone: 'soft' }])),
      rigParts(),
      rigImages(),
    ),
  );
  say(
    'CW92_CONTOUR_BUST_WIRES_PROPOSE_ROLES_AND_RIG_MOVES_WITH_LANDMARKS_AND_GATES_ZERO_CLEARANCE',
    rigJsonText(builtBust92.rig) === rigJsonText(builtEquiv92.rig) &&
      rigJsonText(builtBust92.meshReport) === rigJsonText(builtEquiv92.meshReport) &&
      rigJsonText(builtBust92.rig) !== rigJsonText(authoredDefault92.rig) &&
      rigJsonText(r13.rig) === rigJsonText(again20.rig) &&
      roles92.get('boob_r')?.role === 'deforms' &&
      roles92.get('boob_l')?.role === 'deforms' &&
      moved20[0].shape === 'circle' &&
      moved20[1].shape === 'circle' &&
      baseDerived92[0].shape === 'circle' &&
      baseDerived92[1].shape === 'circle' &&
      moved20[0].cx - baseDerived92[0].cx === 20 &&
      moved20[0].cy - baseDerived92[0].cy === -20 &&
      moved20[1].cx - baseDerived92[1].cx === -20 &&
      moved20[1].cy - baseDerived92[1].cy === 20 &&
      rigJsonText(shiftedBust92.rig) !== rigJsonText(builtBust92.rig) &&
      zeroClearanceAll5.every((e) => hasCode(e, 'CONFIG_BUST_CLEARANCE', 'config.meshes.cloth.contour.bust.clearance')) &&
      bypassedZeroClearance92 === null &&
      hasCode(overlapWithBustHint92, 'RIG_CONTOUR_REGIONS_OVERLAP', 'config.meshes.cloth.contour.regions', 'contour.bust.clearance >='),
    `bust == explicit linear: ${rigJsonText(builtBust92.rig) === rigJsonText(builtEquiv92.rig)}; authored default differs: ${rigJsonText(builtBust92.rig) !== rigJsonText(authoredDefault92.rig)}; roles boob_r=${roles92.get('boob_r')?.role}, boob_l=${roles92.get('boob_l')?.role}; +20 px shift -> d_cx=(${moved20[0].shape === 'circle' && baseDerived92[0].shape === 'circle' ? moved20[0].cx - baseDerived92[0].cx : 0},${moved20[1].shape === 'circle' && baseDerived92[1].shape === 'circle' ? moved20[1].cx - baseDerived92[1].cx : 0}); clearance=0 on all 5 sets -> ${zeroClearanceAll5.map((e) => e?.problems[0]?.code ?? 'none').join(',')}; mutant (CONFIG_BUST_CLEARANCE bypassed at clearance=0) -> ${lines(bypassedZeroClearance92)}; vertex overlap hint -> ${lines(overlapWithBustHint92)}`,
    'contour.bust keeps the linear ramp, is read by propose and rig, moves cx/cy with apex_r/apex_l, refuses clearance <= 0 or R_r + R_l >= D with CONFIG_BUST_CLEARANCE, and names contour.bust.clearance when a vertex overlaps',
  );

  // CW100 — issue #570: what a bridge's corners bind. islandImages (fixtures/rig.ts) clears the cloth's unpadded
  // columns 4..11, leaving two 4x8 islands of 32 px at rig x 10..13 and 22..25, rows 10..17 — the left one under
  // hem0 (14, 14) -> (22, 14), the right one under hem1 (22, 14) -> (30, 14). Tolerance 0, margin 1 and no region:
  // each grown silhouette is CT01's 12-vertex outline, and one bridge joins them. By hand, the bridged mesh is the two
  // one-island meshes' vertices and no other, and every vertex — a bridge corner like the rest — weighs each segment
  // by 1 / (d + 8)^2 over its distance d, normalised: the corner at rig (15, 10) lies 4 px from hem0 (at (15, 14)) and
  // sqrt(65) from hem1's origin, so hem0 1/144 against hem1 1/(8 + sqrt 65)^2, written 0.64179 and 0.35821. The planted
  // weighting is the one the sentence says does not exist: each vertex on the bone over its own island alone.
  const cfg100 = (): CharacterConfig =>
    parseConfig(
      contourRigConfig((c) => {
        contourCloth(c).bridges = true;
        delete contourCloth(c).regions;
      }),
    );
  const mesh100 = (gap: [number, number]): { att: Record<string, unknown>; row: Record<string, unknown> } => {
    const p = rigParts();
    p.parts[0].opaque_px = (16 - (gap[1] - gap[0])) * 8;
    const r = buildRig(cfg100(), p, new Map([['cloth', block(16, 8, gap)], ['eye', block(4, 2)]]));
    return { att: (r.rig.skins.default.cloth as Record<string, unknown>).cloth as Record<string, unknown>, row: r.meshReport.find((m) => m.part === 'cloth') as unknown as Record<string, unknown> };
  };
  const bridged100 = mesh100([4, 12]);
  const leftAlone100 = mesh100([4, 16]);
  const rightAlone100 = mesh100([0, 12]);
  const uvPairs100 = (att: Record<string, unknown>): string[] => {
    const uv = att.uvs as number[];
    return Array.from({ length: uv.length / 2 }, (_, i) => `${uv[2 * i]},${uv[2 * i + 1]}`);
  };
  const joins100 = ((bridged100.row.contour as Record<string, unknown>).bridges as { joins: Array<{ vertices: number[] }> }).joins;
  const corners100 = joins100.length === 1 ? joins100[0].vertices : [];
  type W100 = Array<Array<{ bone: string; weight: number }>>;
  const written100 = bridged100.att.weights as W100;
  const rigAt100 = (i: number): [number, number] => {
    const uv = bridged100.att.uvs as number[];
    return [uv[2 * i] * 24 + 6, uv[2 * i + 1] * 16 + 6];
  };
  const toSeg100 = ([x, y]: [number, number], ax: number, bx: number): number => {
    const cx = Math.min(Math.max(x, ax), bx);
    return Math.sqrt((x - cx) ** 2 + (y - 14) ** 2);
  };
  const byHand100 = (i: number): Record<string, number> => {
    const p = rigAt100(i);
    const w0 = 1 / (toSeg100(p, 14, 22) + 8) ** 2;
    const w1 = 1 / (toSeg100(p, 22, 30) + 8) ** 2;
    return { hem0: w0 / (w0 + w1), hem1: w1 / (w0 + w1) };
  };
  const followsDistance100 = (w: W100): boolean =>
    w.length === uvPairs100(bridged100.att).length && w.every((vw, i) => vw.length === 2 && vw.every((q) => Math.abs(q.weight - byHand100(i)[q.bone]) <= 1.5e-5));
  const leftOnes100 = written100.map((_, i) => i).filter((i) => rigAt100(i)[0] < 18);
  const fromOther100 = (w: W100, i: number): number => w[i].find((q) => q.bone === 'hem1')?.weight ?? 0;
  const ownIslandOnly100: W100 = written100.map((_, i) => [{ bone: rigAt100(i)[0] < 18 ? 'hem0' : 'hem1', weight: 1 }]);
  const leftCorners100 = corners100.filter((i) => leftOnes100.includes(i));
  const union100 = [...uvPairs100(leftAlone100.att), ...uvPairs100(rightAlone100.att)].sort();
  say(
    'CW100_A_BRIDGE_ADDS_NO_VERTEX_AND_ITS_CORNERS_ARE_WEIGHTED_BY_DISTANCE_TO_EVERY_SEGMENT_THE_OTHER_ISLAND_S_BONE_INCLUDED',
    corners100.length === 4 &&
      JSON.stringify(uvPairs100(bridged100.att).sort()) === JSON.stringify(union100) &&
      corners100.every((i) => i < (bridged100.att.hull as number)) &&
      followsDistance100(written100) &&
      JSON.stringify(rigAt100(corners100[0])) === '[15,10]' &&
      JSON.stringify(written100[corners100[0]]) === JSON.stringify([{ bone: 'hem0', x: 1, y: 4, weight: 0.64179 }, { bone: 'hem1', x: -7, y: 4, weight: 0.35821 }]) &&
      leftCorners100.length === 2 &&
      leftCorners100.every((i) => fromOther100(written100, i) === 0.35821) &&
      Math.min(...leftOnes100.map((i) => fromOther100(written100, i))) === 0.30431 &&
      !followsDistance100(ownIslandOnly100) &&
      leftCorners100.every((i) => fromOther100(ownIslandOnly100, i) === 0),
    `the bridged mesh: ${uvPairs100(bridged100.att).length} vertices, the left island alone ${uvPairs100(leftAlone100.att).length} and the right alone ${uvPairs100(rightAlone100.att).length}, the same uv set: ${JSON.stringify(uvPairs100(bridged100.att).sort()) === JSON.stringify(union100)}; the bridge's corners ${JSON.stringify(corners100)} at rig ${corners100.map((i) => JSON.stringify(rigAt100(i))).join(' ')} (hull ${String(bridged100.att.hull)}), weighted ${corners100.map((i) => written100[i].map((q) => `${q.bone} ${q.weight}`).join(' + ')).join('; ')}; every vertex by 1/(d + 8)^2 over both segments: ${followsDistance100(written100)}; the left island's least weight from hem1 ${Math.min(...leftOnes100.map((i) => fromOther100(written100, i)))}; planted (each vertex on its own island's bone alone): ${followsDistance100(ownIslandOnly100) ? 'ACCEPTED' : 'refused'}`,
    "issue #570: the sentence under contour.bridges says a bridge adds no vertex and that its corners bind by distance to every bone the segments name, reading no island — so on two legs in one layer each leg's vertices take the other leg's bones too. The two one-island meshes hand-check the first, the distance rule from its definition the second, and the planted island-bound weighting is what the sentence would say if it were wrong",
  );

  return bad();
}
