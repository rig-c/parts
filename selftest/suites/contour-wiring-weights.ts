import { isDeepStrictEqual } from 'node:util';
import { type ContourRegionSpec, type Point, parseConfig } from '../../src/config.ts';
import { influences } from '../../src/weights.ts';
import type { PartsError } from '../../src/errors.ts';
import { rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, rigJsonText, roundShares } from '../../src/rig.ts';
import { localInfluences, regionWeight } from '../../src/localweights.ts';
import { pyRound } from '../../src/round.ts';
import { type ContourContext, contourRegion0, hasCode } from './contour-wiring-config.ts';

export function checkContourWeights(
  { say, load, buildRig, contourRigConfig, contourCloth, codes }: ContourContext,
  okContour: PartsError | null,
): void {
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
}
