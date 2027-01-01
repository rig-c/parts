import { counter, section } from '../support.ts';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { RIGC_MODEL_DOCUMENT, rigStage, stimulusTexts, strayClause } from '../../src/build.ts';
import type { RigcRunner } from '../../src/check.ts';
import type { MotionSpec } from '../../src/motion.ts';
import { type AutoSpec, type BoneEntry, type Point, parseConfig } from '../../src/config.ts';
import { contourFit, contourMesh, type ContourParams, GRID, MAX_SIDE } from '../../src/contour.ts';
import { blocks, CONVEX } from '../../fixtures/contour.ts';
import { ART_ALPHA, counterClockwiseInSpineWorld } from '../../src/mesh.ts';
import { type AlphaMask, measureAuthoredMeshFit, measureMeshQuality, type MeshReductionInput } from '@rig-c/core/mesh';
import {
  AUTO_SOURCE_FIT_CONNECTIVITY, AUTO_THRESHOLD, autoReductionInput, autoSource, autoVerdict,
  CIRCLE_CLEARANCE, circlePolygon, reductionKey, type Residual, residuals, runReduction, sourceWeights,
  legacyArtCoverage, terminationText, unboundedClause, worstRegion, worstResidual,
} from '../../src/automesh.ts';
import {
  AUTO_CASES, densityOnly, DIAGONAL_POCKET_SIDE, diagonalPocketMask, examplePolicy, matrixRegion,
  permissivePolicy, permissiveSyntheticPolicy, SMALL_STRIP_MASK, SPECK_RULE_PX, speckMask, squareRegion,
  STRIP_MASK, syntheticPolicy, TWO_PIECES_MASK,
} from '../../fixtures/automesh.ts';
import {
  BLOCKED_LABEL, barsOf, classify, type Counts as MatrixCounts, countsCell, geometryRow, lossAgainstOriginal,
  quietLabel, stretchOf, verdictText,
} from '../../tools/auto_matrix.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import {
  type AutoMotionCase, explicitFrameId, idleSchedule, motionStimulus, stimulusAnimations, withStimulus,
} from '../../src/automotion.ts';
import { commonSurvivors, densitySquare, pruneShares, weightDiff } from '../../tools/auto_density_survey.ts';
import {
  BLINK as BLINK_FIXTURE, blinkFixture, blinkMask, blinkShare, boneOrigins, censusOf, edgeDisplacement,
  fixtureEnvelope, footprintsOn, holeCensus, jointsIn, motionAgainstSource, onRings, ringEdges, ringSamples,
  verdict as featureVerdict, type WeightedMesh,
} from '../../tools/feature_contour_survey.ts';
import { refreshControls } from '../../tools/feature_contour_refresh.ts';
import {
  affineFit, boneHeat, capFloor, columnsOf, footprintRegion, HEAT as WX_HEAT, heatAt, heaviestOf, l1,
  lidReading, localOffset, nearestRank as wxNearestRank, skinPoint,
} from '../../tools/weight_rule_survey.ts';
import { maskMd5, strayCleared } from '../../tools/production_trial_stray.ts';
import { DEFAULT_LIMITS, influences, MIN_WEIGHT } from '../../src/weights.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import { type Mask, newMask, newRaster, pad, type Raster } from '../../src/raster/index.ts';
import { block, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import {
  type AutoMeshReport, type MeshAttachment, type MeshReport, PAD, rigJsonText, type RigOutput, roundShares,
} from '../../src/rig.ts';
import { regionWeight } from '../../src/localweights.ts';
import { pyRound } from '../../src/round.ts';
import type { AutoMeshSuiteDependencies, MotionStageRun } from '../../selftest.ts';
import { autoGeometry } from './auto-mesh-geometry.ts';
import { runAutoMeshSurveyControls } from './auto-mesh-surveys.ts';
import { runAutoMeshEnvelopeControls } from './auto-mesh-envelopes.ts';
import { runAutoMeshTrialControls } from './auto-mesh-trials.ts';

export function runAutoMeshSuite({
  autoRigConfig, buildRig, clothMask, contourRigConfig, motionStage, refusals, ROOT, sameVertices,
  scanText, suiteRigc, temp, TEXT_FILE, treeFiles, vertexText, writeRigFixture,
}: AutoMeshSuiteDependencies): number {
  section('auto-mesh: the automatic mode — config, source, the call, acceptance, weights, report');
  const { say, bad } = counter();
  const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing' : e.problems.map((p) => `${p.code} ${p.object}: ${p.detail}`).join('; ').slice(0, 1500));
  const AT = 'config.meshes.cloth.auto';

  // AM01 — an auto mesh loads, records and all; the two older modes still do.
  const ok = load(autoRigConfig());
  say(
    'AM01_AN_AUTO_MESH_LOADS_AND_THE_LATTICE_AND_CONTOUR_FIXTURES_STILL_DO',
    ok === null && load(rigConfig()) === null,
    `auto: ${lines(ok)}; lattice: ${lines(load(rigConfig()))}`,
    'issue #126 item 2: a third mode beside grid and contour; the x- record door holds inside it as everywhere',
  );

  // AM02 — exactly one mode.
  const pair = (mode: 'grid' | 'contour'): PartsError | null =>
    load(autoRigConfig((c) => ((c.meshes as Record<string, Record<string, unknown>>).cloth[mode] = mode === 'grid' ? 8 : { tolerance: 0, margin: 1, spacing: 4 })));
  const three = load(autoRigConfig((c) => Object.assign((c.meshes as Record<string, Record<string, unknown>>).cloth, { grid: 8, contour: { tolerance: 0, margin: 1, spacing: 4 } })));
  const none = load(autoRigConfig((c) => delete (c.meshes as Record<string, Record<string, unknown>>).cloth.auto));
  say(
    'AM02_A_MESH_WITH_AUTO_AND_ANOTHER_MODE_OR_NO_MODE_IS_REFUSED_BY_NAME',
    has(pair('grid'), 'CONFIG_MESH_MODE', 'has grid and auto') &&
      has(pair('contour'), 'CONFIG_MESH_MODE', 'has contour and auto') &&
      has(three, 'CONFIG_MESH_MODE', 'has grid and contour and auto') &&
      has(none, 'CONFIG_MESH_MODE', 'nor auto') &&
      ok === null,
    `grid+auto: ${lines(pair('grid'))}; contour+auto: ${lines(pair('contour'))}; all three: ${lines(three)}; none: ${lines(none)}`,
    'a mesh is one mode; the rule CONFIG_MESH_MODE already held for grid and contour is extended, not replaced',
  );

  // AM03 — every required number, missing, named in one run.
  const missing = load(
    autoRigConfig((_c, a) => {
      delete a.budget;
      delete a.minArtSamples;
      delete (a.source as Record<string, unknown>).spacing;
      delete (a.sourceBounds as Record<string, unknown>).maxUndercut;
      delete ((a.targets as Record<string, unknown>).artFit as Record<string, unknown>).minCoverage;
      delete (a.targets as Record<string, unknown>).maxBoundaryDeviation;
      delete (a.influences as Record<string, unknown>).minWeight;
    }),
  );
  const want3 = [`${AT}.budget`, `${AT}.minArtSamples`, `${AT}.source.spacing`, `${AT}.sourceBounds.maxUndercut`, `${AT}.targets.artFit.minCoverage`, `${AT}.targets.maxBoundaryDeviation`, `${AT}.influences.minWeight`];
  say(
    'AM03_EVERY_MISSING_NUMBER_OF_THE_AUTO_BLOCK_IS_NAMED_IN_ONE_RUN_AND_NONE_IS_DEFAULTED',
    want3.every((o) => missing?.problems.some((p) => p.code === 'CONFIG_FIELD_PRESENT' && p.object === o)) && missing?.problems.length === want3.length,
    lines(missing),
    'never invent a value: a quality input the author did not write is a refusal naming the field, not a number this package picks (issue #126, P5)',
  );

  // AM04 — out-of-range numbers, one by one, each named.
  const bad4: Array<[string, (a: Record<string, unknown>) => void, string]> = [
    ['minCoverage 1.5', (a) => ((a.sourceBounds as Record<string, unknown>).minCoverage = 1.5), `${AT}.sourceBounds.minCoverage`],
    ['maxOvershoot -1', (a) => (((a.targets as Record<string, unknown>).artFit as Record<string, unknown>).maxOvershoot = -1), `${AT}.targets.artFit.maxOvershoot`],
    ['margin 0.5', (a) => ((a.source as Record<string, unknown>).margin = 0.5), `${AT}.source.margin`],
    ['spacing 0', (a) => ((a.source as Record<string, unknown>).spacing = 0), `${AT}.source.spacing`],
    ['maxInfluences 0', (a) => ((a.influences as Record<string, unknown>).maxInfluences = 0), `${AT}.influences.maxInfluences`],
    ['minWeight 1', (a) => ((a.influences as Record<string, unknown>).minWeight = 1), `${AT}.influences.minWeight`],
    ['maxCandidates -1', (a) => ((a.budget as Record<string, unknown>).maxCandidates = -1), `${AT}.budget.maxCandidates`],
    ['minArtSamples 0', (a) => (a.minArtSamples = 0), `${AT}.minArtSamples`],
    ['minAngle -1', (a) => ((a.targets as Record<string, unknown>).minAngle = -1), `${AT}.targets.minAngle`],
    ['stray 1.5', (a) => ((a.source as Record<string, unknown>).stray = 1.5), `${AT}.source.stray`],
    ['an unknown key', (a) => (a.maxSpacing = 4), `${AT}.maxSpacing`],
  ];
  const got4 = bad4.map(([what, edit, obj]) => {
    const e = load(autoRigConfig((_c, a) => edit(a)));
    return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].object === obj && (e.problems[0].code === 'CONFIG_FIELD_TYPE' || e.problems[0].code === 'CONFIG_KEY_KNOWN'), line: lines(e) };
  });
  say(
    'AM04_EACH_OUT_OF_RANGE_AUTO_NUMBER_IS_REFUSED_ALONE_BY_NAME',
    got4.every((g) => g.ok),
    got4.map((g) => `${g.what}: ${g.line}`).join(' || ').slice(0, 2000),
    'each number is read as rig-c\'s contract types it (a coverage is a fraction, a distance 0 or more, a cap a whole number from 1, minWeight below 1); an unknown key such as maxSpacing — a name the issue says is not an API — is refused like any other',
  );

  // AM05 — regions and protect: every field and every name.
  const region = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, band: 2, bone: 'soft', maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1, ...over });
  const autoFalloff = load(autoRigConfig((_c, a) => { a.regions = [region({ falloff: 'linear' })]; }));
  const autoLegacy = sourceWeights(
    [[10, 8], [11, 8], [12, 8], [13, 8], [14, 8]], 0, 0,
    [{ bone: 'base', a: [0, 0], b: [24, 0] }], 8,
    { ...syntheticPolicy(4), regions: [{ ...squareRegion(8, 8, 4, 2), band: 4 }] },
  );
  const autoExpected = [
    [{ bone: 'soft', weight: 1 }],
    [{ bone: 'soft', weight: 0.75 }, { bone: 'base', weight: 0.25 }],
    [{ bone: 'soft', weight: 0.5 }, { bone: 'base', weight: 0.5 }],
    [{ bone: 'soft', weight: 0.25 }, { bone: 'base', weight: 0.75 }],
    [{ bone: 'base', weight: 1 }],
  ];
  const autoBytes = 'weights' in autoLegacy ? JSON.stringify(autoLegacy.weights) : '';
  say(
    'AM1578_AUTO_REGION_SOURCE_WEIGHT_BYTES_KEEP_THE_LINEAR_RAMP',
    autoBytes === JSON.stringify(autoExpected) && autoFalloff?.problems.length === 1 &&
      has(autoFalloff, 'CONFIG_KEY_KNOWN', `${AT}.regions[0].falloff`),
    `automatic source weights ${autoBytes || 'missing'}; contour falloff key: ${lines(autoFalloff)}`,
    'The square ends at x=10 and its four-pixel band gives the legacy ordered influence bytes at each whole-pixel sample.',
  );
  const r5 = load(
    autoRigConfig((_c, a) => {
      const noL0 = region({ name: 'a' });
      delete noL0.maxEdgeLength;
      a.regions = [noL0, region({ name: 'b', grade: -1 }), region({ name: 'c', bone: 'nobody' }), region({ name: 'c', cx: 18.001 }), region({ name: 'd', maxEdgeLength: 0 })];
      a.protect = { hull: 'yes', edges: [[1]], regionBoundaries: ['zz'], influences: ['nobody'], weightJump: -1 };
    }),
  );
  const want5: Array<[string, string]> = [
    ['CONFIG_FIELD_PRESENT', `${AT}.regions[0].maxEdgeLength`],
    ['CONFIG_FIELD_TYPE', `${AT}.regions[1].grade`],
    ['CONFIG_NAME_RESOLVES', `${AT}.regions[2].bone`],
    ['CONFIG_REGION_NAME_UNIQUE', `${AT}.regions[3].name`],
    ['CONFIG_FIELD_TYPE', `${AT}.regions[3].cx`],
    ['CONFIG_FIELD_TYPE', `${AT}.regions[4].maxEdgeLength`],
    ['CONFIG_FIELD_TYPE', `${AT}.protect.hull`],
    ['CONFIG_FIELD_TYPE', `${AT}.protect.edges[0]`],
    ['CONFIG_NAME_RESOLVES', `${AT}.protect.regionBoundaries[0]`],
    ['CONFIG_NAME_RESOLVES', `${AT}.protect.influences[0]`],
    ['CONFIG_FIELD_TYPE', `${AT}.protect.weightJump`],
  ];
  say(
    'AM05_A_REGIONS_DENSITY_FIELDS_ITS_BONE_ITS_GRID_AND_EVERY_PROTECT_FIELD_ARE_EACH_REFUSED_BY_NAME',
    want5.every(([code, obj]) => r5?.problems.some((p) => p.code === code && p.object === obj)) && r5?.problems.length === want5.length,
    lines(r5),
    'a region declares shape, bone and weight band as the contour mode does, plus its density (L0 = maxEdgeLength, transition, grade, the art sample floor — §5 and P9 of the contract), each required; protect names regions and bones that exist',
  );

  // AM06 — transition 0 is admitted (the owner's rule); a negative one is not.
  const t0 = load(autoRigConfig((_c, a) => (a.regions = [region({ transition: 0 })])));
  const tn = load(autoRigConfig((_c, a) => (a.regions = [region({ transition: -1 })])));
  say(
    'AM06_A_REGION_WITH_TRANSITION_0_LOADS_AND_A_NEGATIVE_ONE_IS_REFUSED',
    t0 === null && has(tn, 'CONFIG_FIELD_TYPE', `${AT}.regions[0].transition`),
    `transition 0: ${lines(t0)}; -1: ${lines(tn)}`,
    'issue #126, the decision of 2026-10-07: transition 0 is a hard edge and is allowed; finite and nonnegative is the contract\'s §5',
  );

  // AM07 — the weights' limits: the defaults are the old call bit for bit; the author's no-floor keeps a share the 0.03 floor drops.
  const segs7 = [
    { bone: 'a', a: [0, 0] as Point, b: [10, 0] as Point },
    { bone: 'b', a: [0, 9] as Point, b: [10, 9] as Point },
  ];
  const old7 = influences([0, 0], segs7, 1);
  const dflt7 = influences([0, 0], segs7, 1, DEFAULT_LIMITS);
  const free7 = influences([0, 0], segs7, 1, { maxInfluences: 4, minWeight: 0 });
  // By hand: d_a = 0, d_b = 9, r = 1: w_a = 1, w_b = 1/100; shares 1/1.01 and 0.01/1.01 = 0.0099…, under 0.03.
  say(
    'AM07_DEFAULT_LIMITS_ARE_THE_OLD_CALL_BIT_FOR_BIT_AND_MINWEIGHT_0_KEEPS_THE_SHARE_THE_FLOOR_DROPS',
    JSON.stringify(old7) === JSON.stringify(dflt7) &&
      old7.length === 1 &&
      old7[0].bone === 'a' &&
      old7[0].weight === 1 &&
      free7.length === 2 &&
      Math.abs(free7[0].weight - 1 / 1.01) < 1e-15 &&
      Math.abs(free7[1].weight - 0.01 / 1.01) < 1e-15 &&
      free7[1].weight < MIN_WEIGHT,
    `no limits: ${JSON.stringify(old7)}; DEFAULT_LIMITS: ${JSON.stringify(dflt7)}; minWeight 0: ${JSON.stringify(free7)} (by hand 1/1.01, 0.01/1.01)`,
    'P19: the automatic mode passes the author\'s influence limits and applies no 0.03 floor of its own; the lattice and the contour mode keep theirs, byte for byte',
  );

  // AM08 — the cap is the author's too.
  const segs8 = [...segs7, { bone: 'c', a: [0, 3] as Point, b: [10, 3] as Point }];
  const cap8 = influences([0, 0], segs8, 1, { maxInfluences: 2, minWeight: 0 });
  // By hand: w_a = 1, w_c = 1/16, w_b = 1/100: the two strongest are a and c, normalised over 1 + 1/16.
  say(
    'AM08_MAXINFLUENCES_KEEPS_THE_STRONGEST_BONES_UP_TO_THE_AUTHORS_CAP',
    cap8.length === 2 && cap8[0].bone === 'a' && cap8[1].bone === 'c' && Math.abs(cap8[0].weight - 16 / 17) < 1e-15 && Math.abs(cap8[1].weight - 1 / 17) < 1e-15,
    JSON.stringify(cap8),
    'P19: explicit limits on every weighted call, never inherited; 1, 1/16 and 1/100 keep a and c at 16/17 and 1/17',
  );

  // AM09 — the source reads alpha 1 and above; the contour mode at alpha above 8 does not.
  const faint = clothMask((a) => {
    for (let y = 4; y < 12; y++) a[y * 24 + 20] = 1;
  });
  const src9 = autoSource('cloth', faint, syntheticPolicy(4));
  const con9 = contourMesh('cloth', faint, { threshold: ART_ALPHA, tolerance: 0, margin: 1, spacing: 4, regions: [] });
  // By hand: the block holds 16 x 8 = 128 px; the alpha-1 column beside it 8 more.
  say(
    'AM09_THE_SOURCE_COUNTS_AN_ALPHA_1_PIXEL_AS_ART_AND_THE_CONTOUR_MODE_DOES_NOT',
    !Array.isArray(src9) && src9.report.artPixels === 136 && !Array.isArray(con9) && con9.report.artPixels === 128,
    `auto source art ${Array.isArray(src9) ? src9.map(problemLine).join('; ') : src9.report.artPixels} (by hand 136); contour at alpha above ${ART_ALPHA}: ${Array.isArray(con9) ? 'refused' : con9.report.artPixels} (by hand 128)`,
    'P4: the new policy\'s final acceptance is at alpha 1 and above; the existing alpha-above-8 paths are untouched, so a faint pixel is art here and not there',
  );

  // AM10 — the source is gated by this package's checks: a faint speck is a second island and refuses the part by name.
  const speckImages = rigImages();
  const cloth10 = block(16, 8);
  cloth10.data.set([200, 120, 80, 1], 0);
  cloth10.data.set([0, 0, 0, 0], 4);
  cloth10.data.set([0, 0, 0, 0], 16 * 4);
  speckImages.set('cloth', cloth10);
  const speckParts = rigParts();
  speckParts.parts[0].opaque_px = 125;
  const e10 = refusals(() => buildRig(parseConfig(autoRigConfig()), speckParts, speckImages));
  const c10 = refusals(() => buildRig(parseConfig(autoRigConfig((c) => ((c.meshes as Record<string, unknown>).cloth = { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'] }))), speckParts, speckImages));
  say(
    'AM10_AN_ALPHA_1_SPECK_IS_A_SECOND_ISLAND_THE_SOURCE_GATE_REFUSES_BY_NAME_AND_THE_CONTOUR_MODE_BUILDS',
    has(e10, 'CONTOUR_ONE_ISLAND', 'contour mesh "cloth"', '1 px at (4, 4)', "automatic mode's source, at alpha 1 and above") && e10?.problems.length === 1 && c10 === null,
    `auto: ${lines(e10)}; contour (alpha above 8): ${lines(c10)}`,
    'P8: the source is gated by contourMesh\'s own checks before it is handed on; one pixel at alpha 1 cut off by two cleared neighbours is an island at the new threshold and not at the old one — on the public examples this is what refuses most parts',
  );

  // AM11 — the winding the call is handed.
  const conv = autoSource('convex', CONVEX.mask, syntheticPolicy(8));
  const measureWinding = (triangles: number[]): number | null => {
    if (Array.isArray(conv)) return null;
    const input = autoReductionInput({ part: 'convex', mask: CONVEX.mask, ox: 0, oy: 0, spec: syntheticPolicy(8), source: conv, weights: null, boneOrder: [] });
    const rep = measureMeshQuality({ ...input, id: 'w', source: { ...input.source, triangles }, targets: { artFit: null, maxBoundaryDeviation: null, regions: [] }, referenceHull: null, protect: null, influences: null, boneOrder: null });
    return rep.candidates[0]?.geometry?.rows.find((r) => r.code === 'MQ_ORIENTATION')?.value ?? null;
  };
  const handed = Array.isArray(conv) ? null : autoReductionInput({ part: 'convex', mask: CONVEX.mask, ox: 0, oy: 0, spec: syntheticPolicy(8), source: conv, weights: null, boneOrder: [] }).source.triangles;
  const asHanded = handed === null ? null : measureWinding(handed);
  // The plant: the turn this module made before issue #126, applied once more — a double inversion.
  const turnedTwice = handed === null ? null : measureWinding(counterClockwiseInSpineWorld(handed));
  const nTri = Array.isArray(conv) ? -1 : conv.triangles.length / 3;
  say(
    'AM11_THE_SOURCE_IS_HANDED_OVER_AS_THE_CONTOUR_MESH_WRITES_IT_COUNTER_CLOCKWISE_AND_A_SECOND_TURN_READS_ALL_FLIPPED',
    !Array.isArray(conv) && JSON.stringify(handed) === JSON.stringify(conv.triangles) && asHanded === 0 && turnedTwice === nTri && nTri === 22,
    `handed over ${handed === null || Array.isArray(conv) ? 'nothing' : JSON.stringify(handed) === JSON.stringify(conv.triangles) ? 'as contourMesh returns it' : 'CHANGED from what contourMesh returns'}; rig-c's MQ_ORIENTATION: as handed ${asHanded}, turned once more (planted) ${turnedTwice} of ${nTri} (fixtures/contour.ts: 22 triangles)`,
    'issue #126: rig-c\'s SourceMesh is counter-clockwise in Spine world and the contour mesh now writes that winding, so the source is passed through untouched; one more [a, b, c] -> [a, c, b] turn — the swap this module made before — reads every triangle flipped',
  );

  // AM12 — every number in the call comes from the config.
  const primes: AutoSpec = {
    source: { tolerance: 0, margin: 1, spacing: 4 },
    sourceBounds: { minCoverage: 0.97, maxOvershoot: 2.3, maxUndercut: 0.7 },
    targets: { artFit: { minCoverage: 0.91, maxOvershoot: 2.9, maxUndercut: 1.1 }, maxBoundaryDeviation: 1.3, minAngle: 1.7 },
    protect: { hull: true, vertices: [5], edges: [[0, 1]], regionBoundaries: ['pinch'], weightJump: 0.37, influences: ['hem1'] },
    influences: { maxInfluences: 3, minWeight: 0.019 },
    budget: { maxCandidates: 41 },
    minArtSamples: 43,
    regions: [{ name: 'pinch', shape: 'polygon', points: [[16, 12], [20, 12], [20, 16], [16, 16]], band: 2, bone: 'soft', maxEdgeLength: 2.1, transition: 3.1, grade: 0.53, minArtSamples: 47 }],
  };
  const csrc = autoSource('cloth', clothMask(), primes);
  const in12 = Array.isArray(csrc) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 6, oy: 6, spec: primes, source: csrc, weights: null, boneOrder: ['root', 'hem0', 'hem1', 'soft'] });
  const pairs12: Array<[string, unknown, unknown]> =
    in12 === null
      ? []
      : [
          ['sourceBounds', in12.sourceBounds, primes.sourceBounds],
          ['targets.artFit', in12.targets.artFit, primes.targets.artFit],
          ['targets.maxBoundaryDeviation', in12.targets.maxBoundaryDeviation, 1.3],
          ['targets.minAngle', in12.targets.minAngle, 1.7],
          ['protect', in12.protect, { hull: true, vertices: [5], edges: [[0, 1]], regionBoundaries: ['pinch'], weightJump: 0.37, influences: ['hem1', 'soft'] }],
          ['influences', in12.influences, primes.influences],
          ['budget', in12.budget, primes.budget],
          ['minArtSamples', in12.minArtSamples, 43],
          ['regionArtSamples', in12.regionArtSamples, [{ region: 'pinch', minArtSamples: 47 }]],
          ['region (rig px less the offset 6, 6)', in12.targets.regions[0], { name: 'pinch', polygon: [[10, 6], [14, 6], [14, 10], [10, 10]], maxEdgeLength: 2.1, transition: 3.1, grade: 0.53, approximation: null }],
          ['art', [in12.art.threshold, in12.art.frame.pageScale, in12.art.frame.width, in12.art.frame.height], [1, 1, 24, 16]],
          ['preset, deform, linkedMeshes, boneOrder', [in12.preset, in12.deform, in12.linkedMeshes, in12.boneOrder], [null, [], [], ['root', 'hem0', 'hem1', 'soft']]],
        ];
  const wrong12 = pairs12.filter(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b));
  // Every number anywhere in the call but the mask and the source mesh is one of the config's, the mask's size, or the threshold and page scale 1.
  const allowed = new Set<number>([0, 1, 24, 16, 5, 6, 2, 0.97, 2.3, 0.7, 0.91, 2.9, 1.1, 1.3, 1.7, 0.37, 3, 0.019, 41, 43, 47, 2.1, 3.1, 0.53, 10, 14]);
  const strays = (v: unknown, path: string, out: string[]): string[] => {
    if (typeof v === 'number') {
      if (!allowed.has(v)) out.push(`${path}=${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => strays(x, `${path}[${i}]`, out));
    else if (v !== null && typeof v === 'object' && !(v instanceof Uint8Array)) for (const [k, x] of Object.entries(v)) if (path !== '' || (k !== 'source' && k !== 'art')) strays(x, path === '' ? k : `${path}.${k}`, out);
    return out;
  };
  const found12 = in12 === null ? ['no input'] : strays(in12, '', []);
  const planted12 = in12 === null ? [] : strays({ ...in12, budget: { maxCandidates: 1000 } }, '', []);
  say(
    'AM12_EVERY_NUMBER_THE_CALL_IS_HANDED_IS_THE_CONFIGS_AND_A_PLANTED_PACKAGE_NUMBER_IS_CAUGHT',
    in12 !== null && wrong12.length === 0 && found12.length === 0 && planted12.join() === 'budget.maxCandidates=1000',
    `${pairs12.length} field(s) compared, ${wrong12.length} differ${wrong12.length > 0 ? `: ${wrong12.map(([k, a, b]) => `${k} ${JSON.stringify(a)} != ${JSON.stringify(b)}`).join('; ')}` : ''}; numbers not from the config: ${found12.join(', ') || 'none'}; planted 1000: ${planted12.join(', ') || 'not caught'}`,
    'issue #126: quality inputs are numeric and the author\'s; the call\'s only other numbers are the threshold and page scale 1 (P4, P3), the mask\'s size, and the region carried by the part\'s offset; the region bone joins protect.influences; preset null, no deform key, no linked mesh',
  );

  // AM1868 — x and y may share a coordinate while their UVs use different extents.
  const uvMask = { width: 128, height: 256, alpha: new Uint8Array(128 * 256) };
  const uvRead = Array.isArray(csrc) ? [] : autoReductionInput({
    part: 'cloth', mask: uvMask, ox: 0, oy: 0, spec: primes,
    source: { ...csrc, vertices: [[0, -0], [-0, 0], [1, 1], [3, 1]], triangles: [0, 2, 3], hull: 3, mask: uvMask },
    weights: null, boneOrder: [],
  }).source.uvs;
  const uvExpected = [0, -0, -0, 0, 0.007812, 0.003906, 0.023438, 0.003906];
  say(
    'AM1868_SOURCE_UVS_KEEP_AXES_TIES_AND_SIGNED_ZEROS',
    uvRead.length === uvExpected.length && uvExpected.every((value, i) => Object.is(value, uvRead[i])),
    `UVs ${uvRead.map((value) => Object.is(value, -0) ? '-0' : String(value)).join(', ')}`,
    '1/128 and 3/128 are ties that round to even at six decimals. 1/256 rounds to 0.003906, and dividing signed zeros by a positive extent keeps their signs.',
  );

  // AM13 — an accepted result through the rig stage: the attachment is the report's mesh.
  const okRig = refusals(() => buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages()));
  const built13 = okRig === null ? buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages()) : null;
  const row13 = built13?.meshReport.find((m) => m.part === 'cloth') as AutoMeshReport | undefined;
  const att13 = built13?.rig.skins.default.cloth?.cloth as MeshAttachment | undefined;
  const geo13 = autoGeometry('cloth', clothMask(), syntheticPolicy(4));
  const srcPts = typeof geo13 === 'string' ? [] : geo13.source.vertices.map(([x, y]) => `${x},${y}`);
  const resPts = typeof geo13 === 'string' || geo13.ran.mesh === null ? [] : geo13.ran.mesh.points;
  const fit13 = resPts.length === 0 ? null : measureAuthoredMeshFit(clothMask(), 1, resPts, typeof geo13 === 'string' || geo13.ran.mesh === null ? [] : geo13.ran.mesh.triangles);
  say(
    'AM13_AN_ACCEPTED_RESULT_IS_WRITTEN_AS_RIG_C_RETURNED_IT_AND_HOLDS_EVERY_ART_PIXEL_ON_AN_INDEPENDENT_READING',
    okRig === null &&
      row13?.mode === 'auto' &&
      att13 !== undefined &&
      att13.hull === row13.hull &&
      att13.uvs.length === 2 * row13.vertices &&
      row13.vertices < (row13.source.counts?.boundaryVertices ?? 0) + (row13.source.counts?.interiorVertices ?? 0) &&
      resPts.length > 0 &&
      resPts.every(([x, y]) => srcPts.includes(`${x},${y}`)) &&
      fit13 !== null &&
      fit13.coveredArt === fit13.artPixels &&
      fit13.artPixels === 128,
    `rig stage: ${lines(okRig)}; ${row13 === undefined ? 'no row' : `${row13.source.counts?.boundaryVertices}+${row13.source.counts?.interiorVertices} -> ${row13.result.counts.boundaryVertices}+${row13.result.counts.interiorVertices} vertices, attachment hull ${att13?.hull}, ${row13.termination.reason}`}; every result vertex a source vertex: ${resPts.every(([x, y]) => srcPts.includes(`${x},${y}`))}; measureAuthoredMeshFit at alpha >= 1: ${fit13?.coveredArt}/${fit13?.artPixels} (by hand 128)`,
    'with no region the reduction only removes, so every vertex is a source vertex; the result is held to coverage 1 and the fit counter that is not rig-c\'s measurement agrees',
  );

  // AM14 — none-met-the-targets: a budget spent before the region's density is met returns no mesh, and the part is refused.
  const regionSpec = (over: Partial<AutoSpec> = {}): AutoSpec => ({ ...syntheticPolicy(2), regions: [squareRegion(32, 24, 4, 2)], ...over });
  const g14 = autoGeometry('strip', STRIP_MASK, regionSpec({ budget: { maxCandidates: 1 } }));
  const t14 = typeof g14 === 'string' ? null : g14.ran.report.termination;
  say(
    'AM14_A_BUDGET_SPENT_BEFORE_ANY_CANDIDATE_MEETS_THE_TARGETS_RETURNS_NO_MESH_AND_REFUSES_THE_PART',
    typeof g14 !== 'string' &&
      t14?.reason === 'budget-exhausted' &&
      t14.result === 'none-met-the-targets' &&
      g14.ran.mesh === null &&
      !g14.verdict.accepted &&
      g14.verdict.problem.code === 'AUTO_MESH_TERMINATION' &&
      g14.verdict.problem.detail.includes('none-met-the-targets'),
    typeof g14 === 'string' ? g14 : `termination ${JSON.stringify(t14)}; mesh ${g14.ran.mesh === null ? 'null' : 'returned'}; ${g14.verdict.accepted ? 'accepted' : problemLine(g14.verdict.problem)}`,
    'issue #126: a planted bound that cannot be met is refused by name, never a silent fallback; one insertion cannot bring a 4 px region to L0 2 px',
  );

  // AM15 — a budget of 1 with nothing to refine: one removal attempted, the best that meets every bound accepted.
  const g15 = autoGeometry('convex', CONVEX.mask, { ...syntheticPolicy(8), budget: { maxCandidates: 1 } });
  const g15z = autoGeometry('convex', CONVEX.mask, { ...syntheticPolicy(8), budget: { maxCandidates: 0 } });
  const t15 = typeof g15 === 'string' ? null : g15.ran.report.termination;
  const v15 = typeof g15 === 'string' || g15.ran.mesh === null ? -1 : g15.ran.mesh.points.length;
  const v15z = typeof g15z === 'string' || g15z.ran.mesh === null ? -1 : g15z.ran.mesh.points.length;
  // By hand (fixtures/contour.ts, CONVEX): the source has 18 vertices; one attempt removes at most one.
  say(
    'AM15_A_BUDGET_OF_1_TRIES_ONE_REMOVAL_AND_A_BUDGET_OF_0_RETURNS_THE_SOURCE_BOTH_ACCEPTED',
    typeof g15 !== 'string' &&
      t15?.reason === 'budget-exhausted' &&
      t15.candidatesTried === 1 &&
      t15.result === 'best-meeting-every-bound' &&
      g15.verdict.accepted &&
      (v15 === 17 || v15 === 18) &&
      v15z === 18 &&
      typeof g15z !== 'string' &&
      g15z.verdict.accepted,
    `budget 1: ${JSON.stringify(t15)}, ${v15} vertices; budget 0: ${v15z} vertices (by hand: 18, one attempt removes at most one)`,
    'P6: budget exhaustion may return an accepted best-so-far only when it meets every required bound; it never means optimal',
  );

  // AM16 — invalid-input: a source that fails its own bounds is no reference.
  const g16 = autoGeometry('convex', CONVEX.mask, { ...syntheticPolicy(8), sourceBounds: { minCoverage: 1, maxOvershoot: 0, maxUndercut: 0 } });
  say(
    'AM16_A_SOURCE_THAT_FAILS_ITS_OWN_BOUNDS_IS_REFUSED_WITH_RIG_CS_CODE',
    typeof g16 !== 'string' && !g16.verdict.accepted && g16.verdict.problem.code === 'AUTO_MESH_TERMINATION' && g16.verdict.problem.detail.includes('invalid-input REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') && g16.ran.mesh === null,
    typeof g16 === 'string' ? g16 : g16.verdict.accepted ? 'accepted' : problemLine(g16.verdict.problem),
    'correction 3 and P8: the margin-1 source overshoots by 1 px (fixtures/contour.ts), so a sourceBounds.maxOvershoot of 0 refuses it as a reference; the report\'s own code and detail are carried',
  );

  // AM17 — a malformed input rig-c throws on is the part's refusal too.
  const e17 = refusals(() => buildRig(parseConfig(autoRigConfig((_c, a) => (a.protect = { vertices: [9999] }))), rigParts(), rigImages()));
  say(
    'AM17_A_PROTECTED_VERTEX_THE_SOURCE_DOES_NOT_HAVE_IS_RIG_CS_THROWN_REFUSAL_BY_NAME',
    has(e17, 'AUTO_MESH_INPUT', AT, 'REDUCE_INPUT_MISSING', 'protect.vertices[0] is 9999') && e17?.problems.length === 1,
    lines(e17),
    'only rig-c knows how many vertices the source has; its MeshReductionError is caught and named, never let through as a crash',
  );

  // AM18 — the coarse source with a region converges since rig-c 2.19.1 (option 1); a result returned and not accepted
  // (here: a minimum angle no triangle can meet) still refuses the part by its blocking row, with no fallback.
  let r18: AutoMeshReport | null = null;
  const ok18 = refusals(() => {
    const out = buildRig(parseConfig(autoRigConfig((_c, a) => (a.regions = [region()]))), rigParts(), rigImages());
    r18 = (out.meshReport.find((m) => m.part === 'cloth' && 'mode' in m && m.mode === 'auto') as AutoMeshReport | undefined) ?? null;
  });
  const got18 = r18 as AutoMeshReport | null;
  const edge18 = got18?.residuals.find((q) => q.code === 'MQ_MAX_EDGE' && q.region === 'pinch') ?? null;
  const rc18 = got18?.result.counts ?? null;
  const sc18 = got18?.source.counts ?? null;
  const e18 = refusals(() =>
    buildRig(
      parseConfig(
        autoRigConfig((_c, a) => {
          a.regions = [region()];
          (a.targets as Record<string, unknown>).minAngle = 61;
        }),
      ),
      rigParts(),
      rigImages(),
    ),
  );
  say(
    'AM18_A_COARSE_SOURCE_WITH_A_REGION_IS_REFINED_AND_ACCEPTED_AND_A_RESULT_NOT_ACCEPTED_REFUSES_THE_PART_WITH_THE_BLOCKING_ROW',
    ok18 === null &&
      got18 !== null &&
      rc18 !== null &&
      sc18 !== null &&
      got18.termination.reason === 'no-further-valid-reduction' &&
      got18.result.insertedVertices > 0 &&
      rc18.interiorVertices > sc18.interiorVertices &&
      rc18.triangles === 2 * (rc18.boundaryVertices + rc18.interiorVertices) - rc18.boundaryVertices - 2 &&
      edge18 !== null &&
      edge18.state === 'pass' &&
      edge18.value !== null &&
      edge18.value <= 2 &&
      (got18.regions.find((g) => g.name === 'pinch')?.bound_in_result ?? 0) > 0 &&
      has(e18, 'AUTO_MESH_ACCEPTED', AT, 'MQ_MIN_ANGLE', '>= 61', 'nothing is built in its place') &&
      e18?.problems.length === 1,
    `region "pinch" (L0 2): ${ok18 === null && got18 !== null && rc18 !== null && sc18 !== null ? `accepted, ${got18.termination.reason}; source ${sc18.boundaryVertices}+${sc18.interiorVertices} v ${sc18.triangles} t -> result ${rc18.boundaryVertices}+${rc18.interiorVertices} v ${rc18.triangles} t, ${got18.result.insertedVertices} inserted; MQ_MAX_EDGE[pinch] ${edge18?.state} ${edge18?.value}; ${got18.regions.find((g) => g.name === 'pinch')?.bound_in_result ?? 0} result vertices bound to "soft"` : `refused: ${lines(ok18)}`}; planted minAngle 61: ${lines(e18)}`,
    'rig-c 2.19.1 (option 1, rigc#1231) exempts only an edge touching the band\'s outer boundary at a single point, so the coarse source with a region now converges where 2.19.0 stopped by name: by definition the result holds more interior vertices than the source, T = 2V - hull - 2, and every edge the region holds is within its L0 of 2. A refinement limited by a minimum angle still ends not accepted (2.19.1\'s angle-limited failure): no triangle has three angles of 61 degrees or more, since they sum to 180, so the part is refused by that row and nothing is built in its place',
  );

  // AM19 — weights: a survivor keeps the source's bindings bit for bit; an inserted vertex is bound by name.
  const strip19 = autoSource('strip', STRIP_MASK, regionSpec());
  let detail19 = 'no source';
  let ok19 = false;
  if (!Array.isArray(strip19)) {
    const segs19 = [{ bone: 'a', a: [0, 0] as Point, b: [64, 0] as Point }, { bone: 'b', a: [0, 48] as Point, b: [64, 48] as Point }];
    const spec19 = { ...regionSpec(), regions: [{ ...squareRegion(32, 24, 4, 2), band: 2, bone: 'soft' }] };
    const sw = sourceWeights(strip19.vertices, 0, 0, segs19, 8, spec19);
    if ('weights' in sw) {
      const ran = runReduction('strip', autoReductionInput({ part: 'strip', mask: STRIP_MASK, ox: 0, oy: 0, spec: spec19, source: strip19, weights: sw.weights, boneOrder: ['a', 'b', 'soft'] }));
      if (!('code' in ran) && ran.mesh !== null) {
        const mesh = ran.mesh;
        const key = (l: ReadonlyArray<{ bone: string; weight: number }>): string => [...l].sort((p, q) => (p.bone < q.bone ? -1 : 1)).map((e) => `${e.bone}:${e.weight}`).join(',');
        let same = 0;
        let differ = 0;
        mesh.indexMap.forEach((r, v) => {
          if (r === null) return;
          if (key(sw.weights[v]) === key((mesh.weights as Array<Array<{ bone: string; weight: number }>>)[r])) same++;
          else differ++;
        });
        const planted = [...sw.weights[0]].map((e, i) => (i === 0 ? { bone: e.bone, weight: e.weight + Number.EPSILON } : e));
        const caught = key(planted) !== key(sw.weights[0]);
        const insertedSoft = mesh.inserted.filter((r) => (mesh.weights as Array<Array<{ bone: string }>>)[r].some((e) => e.bone === 'soft')).length;
        ok19 = same > 0 && differ === 0 && caught && mesh.inserted.length > 0 && insertedSoft > 0;
        detail19 = `${same} surviving source vertices keep their bindings bit for bit, ${differ} differ; a 1-ulp plant is ${caught ? 'caught' : 'missed'}; ${mesh.inserted.length} inserted, ${insertedSoft} of them carry the region bone "soft"`;
      } else detail19 = 'code' in ran ? problemLine(ran) : terminationText(ran.report.termination);
    } else detail19 = 'overlap';
  }
  say(
    'AM19_A_SURVIVING_VERTEX_KEEPS_THE_SOURCES_BINDINGS_BIT_FOR_BIT_AND_INSERTED_ONES_CARRY_THE_REGION_BONE',
    ok19,
    detail19,
    'P19: surviving vertices keep their attributes unchanged; an inserted vertex is interpolated by bone name, and the region bone is a protected influence so its share is never pruned silently',
  );

  // AM20 — the written weights: roundShares on every vertex, never the lattice's last-entry close.
  const vtx20 = [{ bone: 'a', weight: 0.999996 }, { bone: 'b', weight: 0.000004 }];
  const lattice20 = vtx20.map((e) => ({ bone: e.bone, weight: pyRound(e.weight, 5) }));
  lattice20[1].weight = pyRound(1 - lattice20[0].weight, 5);
  const round20 = roundShares(vtx20);
  const sums = (att13?.weights ?? []).map((v) => pyRound(v.reduce((s, e) => s + e.weight, 0), 5));
  const zeros = (att13?.weights ?? []).flat().filter((e) => e.weight <= 0).length;
  say(
    'AM20_EVERY_WRITTEN_VERTEX_SUMS_TO_1_WITH_NO_ZERO_ENTRY_AND_THE_LATTICES_ROUNDING_WOULD_WRITE_ONE',
    att13 !== undefined && sums.every((s) => s === 1) && zeros === 0 && lattice20[1].weight === 0 && round20.length === 1 && round20[0].weight === 1,
    `${sums.length} vertices, every sum 1: ${sums.every((s) => s === 1)}, zero entries ${zeros}; [0.999996, 0.000004] closed the lattice's way: ${JSON.stringify(lattice20)}, by roundShares: ${JSON.stringify(round20)}`,
    'with the author\'s minWeight the 0.03 floor that makes the lattice\'s last-entry close safe is gone, so every vertex is rounded by roundShares (5 places, zeros dropped, the heaviest closes)',
  );

  // AM21 — protected influences over the cap are refused, never dropped.
  // The strip of AM19, weighted to a (top edge) and b (bottom edge) with the region's bone: every source vertex
  // carries a and b (no floor), so a vertex inserted beside the region carries a, b and soft, all three protected.
  let detail21 = 'no source';
  let ok21 = false;
  if (!Array.isArray(strip19)) {
    const segs21 = [{ bone: 'a', a: [0, 0] as Point, b: [64, 0] as Point }, { bone: 'b', a: [0, 48] as Point, b: [64, 48] as Point }];
    const spec21 = { ...regionSpec(), regions: [{ ...squareRegion(32, 24, 4, 2), band: 2, bone: 'soft' }] };
    const sw21 = sourceWeights(strip19.vertices, 0, 0, segs21, 8, spec21);
    if ('weights' in sw21) {
      const capped = (cap: number, guarded: string[]): string => {
        const spec = { ...spec21, influences: { maxInfluences: cap, minWeight: 0 }, protect: { influences: guarded } };
        const ran = runReduction('strip', autoReductionInput({ part: 'strip', mask: STRIP_MASK, ox: 0, oy: 0, spec, source: strip19, weights: sw21.weights, boneOrder: ['a', 'b', 'soft'] }));
        if ('code' in ran) return problemLine(ran);
        const v = autoVerdict('strip', ran);
        return v.accepted ? 'accepted' : problemLine(v.problem);
      };
      const over = capped(2, ['a', 'b']);
      const fits = capped(3, ['a', 'b']);
      ok21 = over.includes('REDUCE_PROTECTED_INFLUENCES_OVER_CAP') && over.startsWith('AUTO_MESH_TERMINATION') && fits === 'accepted';
      detail21 = `cap 2 with a, b and soft protected: ${over.slice(0, 600)}; cap 3: ${fits}`;
    }
  }
  say(
    'AM21_PROTECTED_INFLUENCES_OVER_THE_AUTHORS_CAP_ARE_REFUSED_BY_NAME_AND_UNDER_IT_ACCEPTED',
    ok21,
    detail21,
    'P19: if the protected influences of an inserted vertex do not fit the cap the call is refused, never pruned silently; the region bone is always among them',
  );

  // AM22 — the circle's polygon: the rule, its error and its containment.
  const radii = [2, 11, 65];
  const circ = radii.map((r) => {
    const c = circlePolygon(0, 0, r);
    const fewer = (r + CIRCLE_CLEARANCE) / Math.cos(Math.PI / (c.sides - 1)) - r + 7.1e-7;
    const vd = c.polygon.map(([x, y]) => Math.sqrt(x * x + y * y));
    let edgeMin = Infinity;
    for (let k = 0; k < c.polygon.length; k++) {
      const [ax, ay] = c.polygon[k];
      const [bx, by] = c.polygon[(k + 1) % c.polygon.length];
      edgeMin = Math.min(edgeMin, Math.abs(ax * by - ay * bx) / Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2));
    }
    const inscribed = c.polygon.map((_, k) => [r * Math.cos((2 * Math.PI * k) / c.sides), r * Math.sin((2 * Math.PI * k) / c.sides)]);
    const [ix0, iy0] = inscribed[0];
    const [ix1, iy1] = inscribed[1];
    const inscribedEdge = Math.abs(ix0 * iy1 - iy0 * ix1) / Math.sqrt((ix1 - ix0) ** 2 + (iy1 - iy0) ** 2);
    return { r, sides: c.sides, maxError: c.maxError, ok: c.sides >= 3 && (c.sides === 3 || fewer > 1 / GRID) && c.maxError <= 1 / GRID && Math.max(...vd) - r <= 1 / GRID && edgeMin >= r && inscribedEdge < r };
  });
  say(
    'AM22_A_CIRCLE_BECOMES_THE_FEWEST_SIDED_CIRCUMSCRIBED_POLYGON_WITHIN_1_256_PX_AND_AN_INSCRIBED_ONE_WOULD_NOT_HOLD_IT',
    circ.every((c) => c.ok),
    circ.map((c) => `r ${c.r}: ${c.sides} sides, error ${c.maxError}`).join('; '),
    'P17: the conversion has a stated policy and error, echoed in the region\'s approximation; a polygon that holds the circle holds every edge that meets the circle to its bound; one side fewer is over the 1/256 px grid the region\'s numbers are on, and the inscribed polygon would leave the circle\'s rim out',
  );

  // AM23 — transition 0: no band, no transition row, and the hard edge as the owner ruled.
  const t23 = autoGeometry('strip', STRIP_MASK, { ...syntheticPolicy(2), regions: [{ ...squareRegion(32, 24, 8, 0), maxEdgeLength: 3 }] });
  const t23x = autoGeometry('strip', STRIP_MASK, { ...syntheticPolicy(2), regions: [squareRegion(32, 24, 4, 0)] });
  const rows23 = typeof t23 === 'string' ? [] : (t23.ran.report.candidates[0]?.geometry?.rows ?? []);
  say(
    'AM23_A_REGION_WITH_TRANSITION_0_HAS_NO_TRANSITION_ROW_AND_A_ZERO_BAND_CASE_RIG_C_CANNOT_REFINE_IS_REFUSED_BY_NAME',
    typeof t23 !== 'string' &&
      t23.verdict.accepted &&
      t23.input.targets.regions[0].transition === 0 &&
      !rows23.some((r) => r.code === 'MQ_TRANSITION') &&
      rows23.some((r) => r.code === 'MQ_MAX_EDGE' && r.state === 'pass') &&
      typeof t23x !== 'string' &&
      !t23x.verdict.accepted &&
      t23x.verdict.problem.code === 'AUTO_MESH_ACCEPTED' &&
      t23x.verdict.problem.detail.includes('MQ_MAX_EDGE'),
    `L0 3 on an 8 px square: ${typeof t23 === 'string' ? t23 : `${t23.verdict.accepted ? 'accepted' : problemLine(t23.verdict.problem)}, rows ${rows23.filter((r) => r.object.region !== null).map((r) => `${r.code} ${r.state}`).join(', ')}`}; L0 2 on a 4 px square: ${typeof t23x === 'string' ? t23x : t23x.verdict.accepted ? 'accepted' : problemLine(t23x.verdict.problem)}`,
    'the owner\'s rule on issue #126: transition 0 keeps the region boundary constrained under the closed-region rule; where that leaves a refinement infeasible the limitation is reported by name (the source grid\'s 2.83 px diagonals cross the 4 px square with no point inside to split at)',
  );

  // AM24 — determinism.
  const once = buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  const twice = buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  say(
    'AM24_TWO_RUNS_OF_ONE_AUTO_CONFIG_WRITE_THE_SAME_BYTES',
    once !== null && rigJsonText(once.rig) === rigJsonText(twice.rig) && rigJsonText(once.meshReport) === rigJsonText(twice.meshReport),
    `rig.json ${rigJsonText(twice.rig).length} bytes, mesh_report.json ${rigJsonText(twice.meshReport).length} bytes, identical: ${once !== null && rigJsonText(once.meshReport) === rigJsonText(twice.meshReport)}`,
    'determinism is a contract: the same config writes the same bytes, rig-c\'s document inside the row included',
  );

  // AM25 — the report row: every field the brief names, and deformation said to be unmeasured.
  const doc = row13?.quality_report as { spec?: string; operation?: string; poser?: unknown; motionRequired?: unknown; sourceCounts?: unknown; candidates?: Array<{ counts?: unknown; motion?: unknown; geometry?: { rows?: unknown[] } }>; effective?: { preset?: unknown } } | undefined;
  say(
    'AM25_THE_MESH_REPORT_ROW_CARRIES_SETTINGS_COUNTS_RESIDUALS_TERMINATION_AND_THE_WHOLE_DOCUMENT_AND_SAYS_DEFORMATION_IS_UNMEASURED',
    row13 !== undefined &&
      doc !== undefined &&
      doc.spec === 'mesh-quality-report/1' &&
      doc.operation === 'reduce' &&
      doc.poser === null &&
      doc.motionRequired === false &&
      doc.candidates?.[0]?.motion === null &&
      doc.effective?.preset === null &&
      row13.settings.preset === null &&
      JSON.stringify(row13.source.counts) === JSON.stringify(doc.sourceCounts) &&
      JSON.stringify(row13.result.counts) === JSON.stringify(doc.candidates?.[0]?.counts) &&
      row13.residuals.length === (doc.candidates?.[0]?.geometry?.rows?.length ?? -1) &&
      JSON.stringify(row13.settings.sourceBounds) === JSON.stringify(syntheticPolicy(4).sourceBounds) &&
      row13.settings.threshold === 1 &&
      row13.settings.protect.hull === false &&
      typeof row13.deformation === 'string' &&
      row13.deformation.startsWith('unmeasured') &&
      row13.worst_residual !== null,
    row13 === undefined ? 'no row' : `mode ${row13.mode}; deformation "${String(row13.deformation)}"; ${row13.residuals.length} residual(s), worst ${row13.worst_residual?.code}; termination ${row13.termination.reason}; document ${doc?.spec}, operation ${doc?.operation}, poser ${String(doc?.poser)}, motion ${String(doc?.candidates?.[0]?.motion)}`,
    'issue #126 "Evidence and reports": effective settings, counts, residuals, worst region, termination and the measured/unmeasured split; geometry-only acceptance stays visibly geometry-only (P6)',
  );

  // AM26 — the worst residual, by hand.
  const res26: Residual[] = [
    { code: 'MQ_A', region: null, state: 'pass', value: 1, bound: { op: '<=', value: 4 }, unit: 'px' },
    { code: 'MQ_B', region: null, state: 'pass', value: 0.95, bound: { op: '>=', value: 0.9 }, unit: 'fraction' },
    { code: 'MQ_C', region: 'r', state: 'pass', value: 3, bound: { op: '<=', value: 6 }, unit: 'px' },
    { code: 'MQ_D', region: null, state: 'undeclared', value: 99, bound: null, unit: 'px' },
  ];
  const w26 = worstResidual(res26);
  // By hand: A uses 1/4, B 0.9/0.95 = 0.947…, C 3/6; D has no bound.
  say(
    'AM26_THE_WORST_RESIDUAL_IS_THE_DECLARED_ROW_NEAREST_ITS_BOUND_AND_AN_UNDECLARED_ONE_IS_NEVER_IT',
    w26?.code === 'MQ_B' && Math.abs(w26.used - 0.9 / 0.95) < 1e-15 && worstRegion(res26) === 'r' && worstResidual([res26[3]]) === null,
    `worst ${w26?.code} at ${w26?.used} (by hand 0.9/0.95); worst region ${worstRegion(res26)}`,
    'the build line prints one residual; it is defined as the share of its bound used, so a coverage and a distance compare, and an undeclared row satisfies nothing (P6)',
  );

  // AM27 — the build line.
  const dir27 = temp('auto-line');
  try {
    const fx = writeRigFixture(dir27, autoRigConfig());
    const log27: string[] = [];
    // A runner that exits 0 and writes nothing: the gate is "green" and leaves no model document, so the motion gate has
    // no candidate to compare (issue #126 item 3) — the line says so and the stage refuses, never writing.
    const e27 = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out: join(dir27, 'out') }, () => ({ status: 0, out: '' }), join(dir27, 'scratch'), (l) => log27.push(l)));
    const line27 = log27.find((l) => l.includes('mesh cloth')) ?? '';
    say(
      'AM27_THE_MESH_LINE_PRINTS_THE_COUNTS_THE_TERMINATION_THE_WORST_RESIDUAL_AND_WHY_MOTION_WAS_NOT_COMPARED',
      /auto \d+\+\d+ -> \d+\+\d+ \(hull\+interior\) bindings \d+/.test(line27) &&
        line27.includes('no-further-valid-reduction after') &&
        line27.includes('; worst MQ_') &&
        line27.endsWith(`; motion not compared (no candidate ${RIGC_MODEL_DOCUMENT})`) &&
        has(e27, 'AUTO_MESH_MOTION_INPUT', AT, RIGC_MODEL_DOCUMENT) &&
        !existsSync(join(dir27, 'out')),
      `${line27.trim()} || ${lines(e27)}`,
      'issue #126 items 2–3: build\'s mesh line names the counts, the termination reason and the worst residual, and what the motion gate found; a gate that leaves no model document is a refusal, not an unmeasured pass',
    );
  } finally {
    rmSync(dir27, { recursive: true, force: true });
  }

  // AM28 — the fixture's auto rig through the installed rig-c's gate.
  const dir28 = temp('auto-gate');
  try {
    const fx = writeRigFixture(dir28, autoRigConfig());
    const rigc = suiteRigc();
    const runner: RigcRunner = (args) => {
      const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const log28: string[] = [];
    const e28 = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out: join(dir28, 'out') }, runner, join(dir28, 'scratch'), (l) => log28.push(l)));
    const gate = log28.filter((l) => l.includes('rigc ') && l.includes('exit'));
    say(
      'AM28_THE_FIXTURES_AUTO_RIG_PASSES_RIG_CS_GATE_AND_IS_WRITTEN',
      e28 === null && gate.length > 0 && gate.every((l) => l.includes('exit 0')) && existsSync(join(dir28, 'out', 'rig.json')),
      `${lines(e28)}; ${gate.map((l) => l.trim()).join(' | ')}`,
      'the reduced mesh goes through the ordinary build and its full gate (contract, Non-goals): nothing here writes skeleton data without it',
    );
  } finally {
    rmSync(dir28, { recursive: true, force: true });
  }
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

  // ---------------------------------------------------------------------------
  // issue #155: the density-only region (AM48-AM55). A region with no bone and no band asks rig-c for density and
  // weights nothing; the weight-and-density form is unchanged (AM05, AM06, AM18, AM19, AM21 hold it as before).
  // ---------------------------------------------------------------------------
  const denseRaw = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1, ...over });
  const densePoly = { name: 'patch', shape: 'polygon', points: [[6, 6], [10, 6], [10, 10], [6, 10]], maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1 };

  // AM48 — both forms load: a circle and a polygon with neither bone nor band, beside a region with both.
  const e48 = load(autoRigConfig((_c, a) => (a.regions = [denseRaw(), densePoly, region({ name: 'weighted', cx: 14 })])));
  const read48 = e48 === null ? parseConfig(autoRigConfig((_c, a) => (a.regions = [denseRaw(), densePoly, region({ name: 'weighted', cx: 14 })]))) : null;
  const regs48 = read48 === null ? [] : (read48.meshes.cloth as { auto: AutoSpec }).auto.regions ?? [];
  say(
    'AM48_A_DENSITY_ONLY_REGION_LOADS_IN_EITHER_SHAPE_BESIDE_A_REGION_THAT_WEIGHTS_A_BONE',
    e48 === null && regs48.length === 3 && !('bone' in regs48[0]) && !('band' in regs48[0]) && !('bone' in regs48[1]) && 'bone' in regs48[2] && 'band' in regs48[2],
    `loader: ${lines(e48)}; regions read: ${regs48.map((rg) => `${rg.name} (${rg.shape}${'bone' in rg ? `, bone ${rg.bone}, band ${rg.band}` : ', density only'})`).join(', ')}`,
    'issue #155: the density rig-c holds a mesh to (contract §5) is separable from the weight band this package adds; a region that leaves both bone and band out declares density alone, and the form with both is read as before',
  );

  // AM49 — a band with no bone is refused by its own name, alone.
  const e49 = load(autoRigConfig((_c, a) => (a.regions = [denseRaw({ band: 2 })])));
  say(
    'AM49_A_REGION_WITH_A_BAND_AND_NO_BONE_IS_REFUSED_BY_NAME',
    e49 !== null && e49.problems.length === 1 && has(e49, 'CONFIG_REGION_BAND_NEEDS_BONE', `${AT}.regions[0].band`, 'names no bone') && e48 === null,
    `planted band 2 without bone: ${lines(e49)}; positive (AM48's regions): ${lines(e48)}`,
    'a band is the falloff of a bone\'s weight, so a band with no bone is neither form: refused by name rather than read as density only (the band silently ignored) or as a bone guessed',
  );

  // AM50 — a bone with no band is refused by its own name, alone.
  const e50 = load(autoRigConfig((_c, a) => (a.regions = [denseRaw({ bone: 'soft' })])));
  say(
    'AM50_A_REGION_WITH_A_BONE_AND_NO_BAND_IS_REFUSED_BY_NAME',
    e50 !== null && e50.problems.length === 1 && has(e50, 'CONFIG_REGION_BONE_NEEDS_BAND', `${AT}.regions[0].bone`, 'declares no band') && e48 === null,
    `planted bone "soft" without band: ${lines(e50)}; positive (AM48's regions): ${lines(e48)}`,
    'never invent a value: a region that weights a bone needs its band, and no band is defaulted (0 is a hard edge the author writes)',
  );

  // The strip of AM19, weighted to a (top edge) and b (bottom edge), r 8, the author's limits 4 / 0 (no floor):
  // the same source with no region, with AM19's square as density only, and with it weighting "soft".
  const segs51 = [{ bone: 'a', a: [0, 0] as Point, b: [64, 0] as Point }, { bone: 'b', a: [0, 48] as Point, b: [64, 48] as Point }];
  const square51 = { ...squareRegion(32, 24, 4, 2), band: 2 };
  const none51 = { ...regionSpec(), regions: [] };
  const dense51 = { ...regionSpec(), regions: [densityOnly(square51)] };
  const bone51 = { ...regionSpec(), regions: [square51] };
  const listKey = (l: ReadonlyArray<{ bone: string; weight: number }>): string => l.map((e) => `${e.bone}:${e.weight}`).join(',');
  const sortedKey = (l: ReadonlyArray<{ bone: string; weight: number }>): string => listKey([...l].sort((p, q) => (p.bone < q.bone ? -1 : 1)));
  const sw51 = (spec: AutoSpec): ReturnType<typeof sourceWeights> | null => (Array.isArray(strip19) ? null : sourceWeights(strip19.vertices, 0, 0, segs51, 8, spec));
  const swNone = sw51(none51);
  const swDense = sw51(dense51);
  const swBone = sw51(bone51);
  const ran51 =
    swDense !== null && 'weights' in swDense && !Array.isArray(strip19)
      ? runReduction('strip', autoReductionInput({ part: 'strip', mask: STRIP_MASK, ox: 0, oy: 0, spec: dense51, source: strip19, weights: swDense.weights, boneOrder: ['a', 'b'] }))
      : null;
  const mesh51 = ran51 !== null && !('code' in ran51) ? ran51.mesh : null;

  // AM51 — a density-only region leaves every source vertex's weights byte-identical to the part with no region, and
  // every survivor of the reduction keeps them; the bone-band form, planted, is seen to differ.
  let detail51 = 'no source or no weights';
  let ok51 = false;
  if (swNone !== null && swDense !== null && swBone !== null && 'weights' in swNone && 'weights' in swDense && 'weights' in swBone) {
    const n = swNone.weights.length;
    const sameSource = swDense.weights.filter((l, v) => listKey(l) === listKey(swNone.weights[v])).length;
    const reachedDense = swDense.local.filter((li) => li.region >= 0 || li.g !== 0).length;
    const differBone = swBone.weights.filter((l, v) => listKey(l) !== listKey(swNone.weights[v])).length;
    let survivors = 0;
    let survivorsDiffer = 0;
    if (mesh51 !== null && mesh51.weights !== null) {
      const out = mesh51.weights as Array<Array<{ bone: string; weight: number }>>;
      mesh51.indexMap.forEach((r, v) => {
        if (r === null) return;
        survivors++;
        if (sortedKey(out[r]) !== sortedKey(swNone.weights[v])) survivorsDiffer++;
      });
    }
    ok51 = n > 0 && sameSource === n && reachedDense === 0 && differBone > 0 && mesh51 !== null && survivors > 0 && survivorsDiffer === 0 && mesh51.inserted.length > 0;
    detail51 =
      `${sameSource} of ${n} source vertices carry the same weights with the density-only region as with none (no vertex given a region or a g: ${reachedDense} reached); ` +
      `${mesh51 === null ? `reduction: ${ran51 === null ? 'not run' : 'code' in ran51 ? problemLine(ran51) : terminationText(ran51.report.termination)}` : `${survivors} survivors of the reduction, ${survivorsDiffer} differ from the no-region weights; ${mesh51.inserted.length} vertices inserted`}; ` +
      `planted (the same square weighting "soft", band 2): ${differBone} source vertices differ`;
  }
  say(
    'AM51_A_DENSITY_ONLY_REGION_LEAVES_EVERY_SOURCE_AND_SURVIVING_VERTEXS_WEIGHTS_IDENTICAL_TO_THE_PART_WITH_NO_REGION',
    ok51,
    detail51,
    'issue #155: a density-only region contributes nothing to any vertex\'s g, so the source the reduction is handed is weighted as with no region, and a survivor keeps the source\'s bindings bit for bit (P19, AM19); the same square as the bone-band form changes the weights, so the comparison can fail',
  );

  // AM52 — every inserted vertex carries rig-c's §6 interpolation: the barycentric mix of the source triangle that
  // holds it (the first by index whose smallest coordinate is the largest), on the 6-decimal weight grid with the last
  // share closing at 1 − others, so within 1e-6 of the unrounded mix (one grid half-unit on each of two shares). The
  // lattice rule at the same point, planted, is seen to miss: it is not linear in position.
  let detail52 = 'no reduction';
  let ok52 = false;
  if (mesh51 !== null && mesh51.weights !== null && !Array.isArray(strip19) && swDense !== null && 'weights' in swDense) {
    const src = strip19;
    const out = mesh51.weights as Array<Array<{ bone: string; weight: number }>>;
    const mix = (p: Point): Map<string, number> => {
      let best = -1;
      let bestMin = -Infinity;
      let bestL: number[] = [];
      for (let t = 0; t * 3 + 2 < src.triangles.length; t++) {
        const [A, B, C] = [src.vertices[src.triangles[t * 3]], src.vertices[src.triangles[t * 3 + 1]], src.vertices[src.triangles[t * 3 + 2]]];
        const det = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
        if (Math.abs(det) < 1e-12) continue;
        const l0 = ((B[1] - C[1]) * (p[0] - C[0]) + (C[0] - B[0]) * (p[1] - C[1])) / det;
        const l1 = ((C[1] - A[1]) * (p[0] - C[0]) + (A[0] - C[0]) * (p[1] - C[1])) / det;
        const l = [l0, l1, 1 - l0 - l1];
        if (Math.min(...l) > bestMin + 1e-12) {
          best = t;
          bestMin = Math.min(...l);
          bestL = l;
        }
      }
      const clamped = bestL.map((v) => Math.max(0, v));
      const sum = clamped.reduce((s, v) => s + v, 0);
      const shares = new Map<string, number>();
      [0, 1, 2].forEach((i) => {
        for (const e of swDense.weights[src.triangles[best * 3 + i]]) shares.set(e.bone, (shares.get(e.bone) ?? 0) + (clamped[i] / sum) * e.weight);
      });
      return shares;
    };
    const within = (got: ReadonlyArray<{ bone: string; weight: number }>, want: Map<string, number>, tol: number): boolean => {
      const bones = new Set([...got.map((e) => e.bone), ...[...want.entries()].filter(([, w]) => w > 0).map(([b]) => b)]);
      return [...bones].every((b) => Math.abs((got.find((e) => e.bone === b)?.weight ?? 0) - (want.get(b) ?? 0)) <= tol);
    };
    const TOL = 1e-6 + 1e-12;
    let held = 0;
    let missed = 0;
    let latticeMissed = 0;
    let shiftedCaught = 0;
    for (const r of mesh51.inserted) {
      const p = mesh51.points[r] as Point;
      const want = mix(p);
      if (within(out[r], want, TOL)) held++;
      else missed++;
      const lattice = new Map(influences(p, segs51, 8, { maxInfluences: 4, minWeight: 0 }).map((e) => [e.bone, e.weight]));
      if (!within(out[r], lattice, TOL)) latticeMissed++;
      const shifted = new Map([...want.entries()].map(([b, w], i) => [b, i === 0 ? w + 3e-6 : w]));
      if (!within(out[r], shifted, TOL)) shiftedCaught++;
    }
    const n = mesh51.inserted.length;
    ok52 = n > 0 && held === n && missed === 0 && latticeMissed > 0 && shiftedCaught === n;
    detail52 = `${held} of ${n} inserted vertices within 1e-6 of the §6 mix of their source triangle, ${missed} not; planted: the lattice rule at the same point misses ${latticeMissed} of ${n}; the mix moved by 3e-6 on one share is caught on ${shiftedCaught} of ${n}`;
  }
  say(
    'AM52_EVERY_INSERTED_VERTEX_OF_A_DENSITY_ONLY_REGION_CARRIES_RIG_CS_SECTION_6_INTERPOLATION_NOT_THE_LATTICE_RULE',
    ok52,
    detail52,
    'issue #155 as restated: parts weights only the source; rig-c inserts the refined vertices and gives each the interpolation of its source triangle, then prunes (contract §6) — the rule the bone-band form\'s inserted vertices carry too. The lattice rule (normalised 1/(d+r)^2 per bone) is not linear in position, so the two disagree inside a triangle, and the withdrawn wording would have asked parts to rewrite a mesh rig-c gated',
  );

  // AM53 — the hand-off: the density-only region reaches rig-c as the bone-band form's region does, the same polygon,
  // density and art-sample floor, and adds nothing to protect.influences; the bone-band form, planted, adds its bone.
  let detail53 = 'no source';
  let ok53 = false;
  let keyBytes = false;
  if (!Array.isArray(strip19)) {
    const input = (spec: AutoSpec): MeshReductionInput => autoReductionInput({ part: 'strip', mask: STRIP_MASK, ox: 0, oy: 0, spec, source: strip19, weights: null, boneOrder: ['a', 'b', 'soft'] });
    const iNone = input(none51);
    const alpha = new Uint8Array([9, 0, 127, 255, 9]).subarray(1, 4);
    const mask = { width: 3, height: 1, alpha };
    const sample = { ...iNone, art: { ...iNone.art, mask } };
    const literal = { ...sample, art: { ...sample.art, mask: { ...mask, alpha: [0, 127, 255] } } };
    const names = ['@rig-c/bytes', '"@rig-c/bytes"'];
    const key = reductionKey(sample);
    keyBytes = key === JSON.stringify(literal) && reductionKey({ ...sample, boneOrder: names }) === JSON.stringify({ ...literal, boneOrder: names });
    alpha[2]--;
    keyBytes &&= reductionKey(sample) !== key;
    const iDense = input(dense51);
    const iBone = input(bone51);
    const sameTargets = JSON.stringify(iDense.targets.regions) === JSON.stringify(iBone.targets.regions) && iDense.targets.regions.length === 1;
    const sameFloors = JSON.stringify(iDense.regionArtSamples) === JSON.stringify(iBone.regionArtSamples);
    const guardedDense = JSON.stringify(iDense.protect.influences);
    const rest = (i: MeshReductionInput): string => reductionKey({ ...i, targets: { ...i.targets, regions: [] }, regionArtSamples: [], protect: { ...i.protect, influences: [] } });
    ok53 = sameTargets && sameFloors && guardedDense === JSON.stringify(iNone.protect.influences) && iBone.protect.influences.includes('soft') && rest(iDense) === rest(iNone) && rest(iBone) === rest(iNone);
    detail53 = `targets.regions the same as the bone-band form's: ${sameTargets}; regionArtSamples the same: ${sameFloors}; protect.influences ${guardedDense} (no region: ${JSON.stringify(iNone.protect.influences)}); every other field of the input the no-region input's: ${rest(iDense) === rest(iNone)}; planted bone-band form: protect.influences ${JSON.stringify(iBone.protect.influences)}`;
  }
  say(
    'AM53_A_DENSITY_ONLY_REGION_REACHES_RIG_C_AS_THE_SAME_REFINEMENT_TARGET_AND_GUARDS_NO_INFLUENCE',
    ok53,
    detail53,
    'rig-c\'s RefinementRegion is geometry only, so the two forms hand it the same region; the region bone is guarded so an inserted vertex never loses its share (AM19), and a region with no bone has no share to guard',
  );

  say(
    'AM65_REDUCTION_KEY_PRESERVES_MASK_BYTES_AND_LITERAL_BONE_NAMES',
    keyBytes,
    `mask view, marker in bone names and a one-byte change distinguished: ${keyBytes}`,
    'issue #1849: a view contributes just its bytes in order, a bone name remains a string and changing the last pixel must miss the cache',
  );

  // AM54 — overlap: two density-only regions reaching the same source vertices are accepted (they decide no weight,
  // and rig-c holds each region's rows on its own, §5); a density-only region over a bone-band one leaves that one's
  // weights; two bone-band regions over the same vertices, planted, are still refused, named by their index in the
  // mesh's list with a density-only region before them.
  let detail54 = 'no source';
  let ok54 = false;
  if (!Array.isArray(strip19) && swNone !== null && swBone !== null && 'weights' in swNone && 'weights' in swBone) {
    const shifted = { ...squareRegion(34, 24, 8, 2), name: 'soft2', band: 2 };
    const wide = { ...squareRegion(32, 24, 8, 2), band: 2 };
    const twoDense = { ...regionSpec(), regions: [densityOnly(wide), densityOnly(shifted)] };
    const sw2 = sourceWeights(strip19.vertices, 0, 0, segs51, 8, twoDense);
    const same2 = 'weights' in sw2 && sw2.weights.every((l, v) => listKey(l) === listKey(swNone.weights[v]));
    const in2 = autoReductionInput({ part: 'strip', mask: STRIP_MASK, ox: 0, oy: 0, spec: twoDense, source: strip19, weights: 'weights' in sw2 ? sw2.weights : null, boneOrder: ['a', 'b'] });
    const ran2 = runReduction('strip', in2);
    const verdict2 = 'code' in ran2 ? null : autoVerdict('strip', ran2);
    const mixed = { ...regionSpec(), regions: [densityOnly(wide), square51] };
    const swMixed = sourceWeights(strip19.vertices, 0, 0, segs51, 8, mixed);
    const sameMixed = 'weights' in swMixed && swMixed.weights.every((l, v) => listKey(l) === listKey(swBone.weights[v]));
    const reachedMixed = 'local' in swMixed ? swMixed.local.filter((li) => li.region === 1).length : -1;
    const reachedBone = swBone.local.filter((li) => li.region === 0).length;
    const planted = { ...regionSpec(), regions: [densityOnly(wide), wide, { ...shifted, bone: 'soft' }] };
    const swPlanted = sourceWeights(strip19.vertices, 0, 0, segs51, 8, planted);
    const fired = 'overlap' in swPlanted && swPlanted.overlap.first === 1 && swPlanted.overlap.second === 2;
    ok54 = same2 && in2.targets.regions.length === 2 && verdict2 !== null && verdict2.accepted && sameMixed && reachedMixed === reachedBone && reachedBone > 0 && fired;
    detail54 =
      `two overlapping density-only regions: weights as with none ${same2}, rig-c handed ${in2.targets.regions.length} regions, ${verdict2 === null ? `refused: ${'code' in ran2 ? problemLine(ran2) : ''}` : verdict2.accepted ? `accepted (${verdict2.mesh.points.length} vertices)` : problemLine(verdict2.problem)}; ` +
      `density-only over the bone-band square: weights as the bone-band square alone ${sameMixed}, its vertices reached ${reachedMixed} (alone: ${reachedBone}); ` +
      `planted two bone-band squares after a density-only one: ${'overlap' in swPlanted ? `overlap of regions ${swPlanted.overlap.first} and ${swPlanted.overlap.second} at source vertex ${swPlanted.vertex}` : 'no overlap'}`;
  }
  say(
    'AM54_DENSITY_ONLY_REGIONS_MAY_OVERLAP_ANY_REGION_AND_TWO_WEIGHT_REGIONS_OVER_ONE_VERTEX_ARE_STILL_REFUSED',
    ok54,
    detail54,
    'RIG_CONTOUR_REGIONS_OVERLAP exists because two falloffs would both decide a vertex\'s weight; a density-only region decides none, so overlapping it changes no weight (by program, above), and rig-c measures and refines each region on its own rows (§5), the smallest bound holding an edge — the rule is kept, unchanged, between two regions that weight a bone',
  );

  // AM55 — the rig stage: the row says what a density-only region is — bone and band null, nothing reached or bound —
  // and its bone list and guarded influences name no region bone; AM18's bone-band row, planted, names "soft".
  let r55: AutoMeshReport | null = null;
  const e55 = refusals(() => {
    const out = buildRig(parseConfig(autoRigConfig((_c, a) => (a.regions = [denseRaw()]))), rigParts(), rigImages());
    r55 = (out.meshReport.find((m) => m.part === 'cloth' && 'mode' in m && m.mode === 'auto') as AutoMeshReport | undefined) ?? null;
  });
  const got55 = r55 as AutoMeshReport | null;
  const row55 = got55?.regions[0];
  const set55 = got55?.settings.regions[0];
  say(
    'AM55_THE_ROW_OF_A_DENSITY_ONLY_REGION_ECHOES_BONE_AND_BAND_AS_NULL_AND_BINDS_NO_REGION_BONE',
    e55 === null &&
      got55 !== null &&
      row55 !== undefined &&
      set55 !== undefined &&
      row55.name === 'pinch' &&
      row55.bone === null &&
      row55.reached === 0 &&
      row55.whole === 0 &&
      row55.bound_in_result === 0 &&
      set55.bone === null &&
      set55.band === null &&
      set55.maxEdgeLength === 2 &&
      !got55.bones.includes('soft') &&
      !got55.settings.protect.influences.includes('soft') &&
      got55.result.insertedVertices > 0 &&
      got18 !== null &&
      got18.regions[0]?.bone === 'soft' &&
      got18.settings.regions[0]?.band === 2,
    `${e55 !== null ? `refused: ${lines(e55)}` : got55 === null ? 'no auto row' : `row regions ${JSON.stringify(got55.regions)}; settings bone ${set55?.bone} band ${set55?.band} L0 ${set55?.maxEdgeLength}; bones ${got55.bones.join(', ')}; guarded ${JSON.stringify(got55.settings.protect.influences)}; ${got55.result.insertedVertices} inserted`}; planted (AM18's bone-band row): ${got18 === null ? 'no row' : `${JSON.stringify(got18.regions[0])}, band ${got18.settings.regions[0]?.band}`}`,
    'mesh_report.json is what an agent reads: a region that declares no bone is written as null, never as a bone or band this package picked, and its counts of vertices reached and bound are 0 because it weights nothing',
  );

  // AM56 — tools/auto_density_survey.ts's instruments on AM51's strip: weightDiff and commonSurvivors count every vertex
  // as AM51/AM52 do, the prune reproduction matches a hand case, the square is the stated rule; each planted change is
  // counted against it.
  let detail56 = 'no reduction';
  let ok56 = false;
  if (mesh51 !== null && mesh51.weights !== null && !Array.isArray(strip19) && swNone !== null && swDense !== null && 'weights' in swNone && 'weights' in swDense) {
    const rules = { maxInfluences: 4, minWeight: 0, guarded: [] as string[], boneOrder: ['a', 'b'] };
    const src = { points: strip19.vertices, triangles: strip19.triangles };
    const d = weightDiff(swNone.weights, swDense.weights, src, mesh51, rules);
    const outW = mesh51.weights as Array<Array<{ bone: string; weight: number }>>;
    const firstSurvivor = mesh51.indexMap.findIndex((r) => r !== null);
    const nudged = swDense.weights.map((l, v) => (v === firstSurvivor ? l.map((e, i) => (i === 0 ? { bone: e.bone, weight: e.weight + Number.EPSILON } : e)) : l));
    const dSurv = weightDiff(swNone.weights, nudged, src, mesh51, rules);
    const firstInserted = mesh51.inserted[0];
    const shiftedMesh = { ...mesh51, weights: outW.map((l, r) => (r === firstInserted ? l.map((e, i) => (i === 0 ? { bone: e.bone, weight: pyRound(e.weight + 1e-6, 6) } : e)) : l)) };
    const dIns = weightDiff(swNone.weights, swDense.weights, src, shiftedMesh, rules);
    const both = commonSurvivors(mesh51, mesh51);
    const bothPlanted = commonSurvivors(mesh51, shiftedMesh.weights === null ? mesh51 : { ...mesh51, weights: outW.map((l, r) => (r === mesh51.indexMap[firstSurvivor] ? l.map((e, i) => (i === 0 ? { bone: e.bone, weight: e.weight + Number.EPSILON } : e)) : l)) });
    // The hand case: shares 0.5, 0.3, 0.15, 0.04, 0.01 under a cap of 4 drop 0.01 and renormalise by 0.99:
    // 0.505051, 0.30303, 0.151515 on the grid, and the last closes at 1 - 0.959596 = 0.040404.
    const pruned = pruneShares(new Map([['a', 0.5], ['b', 0.3], ['c', 0.15], ['d', 0.04], ['e', 0.01]]), { maxInfluences: 4, minWeight: 0, guarded: [], boneOrder: ['a', 'b', 'c', 'd', 'e'] });
    const prunedOk = JSON.stringify(pruned) === JSON.stringify([{ bone: 'a', weight: 0.505051 }, { bone: 'b', weight: 0.30303 }, { bone: 'c', weight: 0.151515 }, { bone: 'd', weight: 0.040404 }]);
    const overCap = pruneShares(new Map([['a', 0.5], ['b', 0.5]]), { maxInfluences: 1, minWeight: 0, guarded: ['a', 'b'], boneOrder: ['a', 'b'] });
    // The square on a hand circle: centre (10.5, 20.5), radius 27, grid 28 — half side floor(27 / sqrt 2 * 256) / 256 =
    // 4887 / 256 = 19.08984375 (27 / sqrt 2 * 256 = 4887.52...); L0 14, transition 27, grade 14 / 27.
    const sq = densitySquare({ cx: 10.5, cy: 20.5, r: 27 }, 28);
    const sqOk =
      sq.shape === 'polygon' &&
      JSON.stringify(sq.points) === JSON.stringify([[10.5 - 19.08984375, 20.5 - 19.08984375], [10.5 + 19.08984375, 20.5 - 19.08984375], [10.5 + 19.08984375, 20.5 + 19.08984375], [10.5 - 19.08984375, 20.5 + 19.08984375]]) &&
      sq.maxEdgeLength === 14 &&
      sq.transition === 27 &&
      sq.grade === 14 / 27 &&
      !('bone' in sq) &&
      !('band' in sq);
    ok56 =
      d.sourceVertices > 0 &&
      d.sourceIdentical === d.sourceVertices &&
      d.survivors > 0 &&
      d.survivorsIdentical === d.survivors &&
      d.inserted === mesh51.inserted.length &&
      d.inserted > 0 &&
      d.insertedInterpolated === d.inserted &&
      dSurv.survivorsIdentical === d.survivors - 1 &&
      dSurv.sourceIdentical === d.sourceVertices - 1 &&
      dIns.insertedInterpolated === d.inserted - 1 &&
      both.both === d.survivors &&
      both.identical === both.both &&
      bothPlanted.identical === both.both - 1 &&
      prunedOk &&
      overCap === null &&
      sqOk;
    detail56 =
      `strip: source ${d.sourceIdentical}/${d.sourceVertices}, survivors ${d.survivorsIdentical}/${d.survivors}, inserted reproduced exactly ${d.insertedInterpolated}/${d.inserted}, common survivors ${both.identical}/${both.both}; ` +
      `planted: one ulp on a survivor's source -> source ${dSurv.sourceIdentical}, survivors ${dSurv.survivorsIdentical}; 1e-6 on an inserted vertex -> ${dIns.insertedInterpolated}; one ulp on a common survivor -> ${bothPlanted.identical}; ` +
      `prune hand case ${JSON.stringify(pruned)}; two guarded over a cap of 1 -> ${JSON.stringify(overCap)}; square ${JSON.stringify(sq)}`;
  }
  say(
    'AM56_THE_DENSITY_SURVEYS_WEIGHT_DIFF_COUNTS_EVERY_VERTEX_REPRODUCES_SECTION_6_EXACTLY_AND_CATCHES_EACH_PLANT',
    ok56,
    detail56,
    'the evidence page\'s weight table is a program\'s count, so the program is held here: on a fixture whose counts AM51 and AM52 establish independently it must agree, and one ulp on a survivor, one grid step on an inserted share and one ulp on a common survivor must each cost exactly one vertex; the prune reproduction is held to a hand-computed case',
  );

  runAutoMeshSurveyControls(say, { autoRigConfig, refusals });

  // ---------------------------------------------------------------------------
  // Issue #160 Stage A: tools/feature_contour_survey.ts's instruments (FC01-FC06), each on a hand-built input.
  // ---------------------------------------------------------------------------

  // A hand raster: `cells` as [x, y, alpha], every other pixel transparent.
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

  runAutoMeshEnvelopeControls(say);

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

  runAutoMeshTrialControls(say);

  // ---------------------------------------------------------------------------
  // Issue #172 unit 1b: one mask for every reader of a part that declares `source.stray` (SY01-SY06).
  // ---------------------------------------------------------------------------

  // The fixture: the rig fixture's cloth (16x8 at (10, 10), fixtures/rig.ts) with only its columns 0..9 opaque — 10 x 8 =
  // 80 px at alpha 255 — and a crumb at (14, 6) at alpha 200, four transparent columns away; a second crumb pixel at
  // (14, 5) makes it 2 px. Padded by 4 as the rig stage pads it: the block at (4, 4) 10x8 in 24x16, the crumb at (18, 10).
  const crumbImagesSy = (crumbPx: 0 | 1 | 2): Map<string, Raster> => {
    const im = rigImages();
    const cl = block(16, 8, [10, 16]);
    if (crumbPx >= 1) cl.data.set([200, 120, 80, 200], (6 * 16 + 14) * 4);
    if (crumbPx === 2) cl.data.set([200, 120, 80, 200], (5 * 16 + 14) * 4);
    im.set('cloth', cl);
    return im;
  };
  const crumbMaskSy = (crumbPx: 0 | 1 | 2): AlphaMask => {
    const rects: Array<readonly [number, number, number, number, number?]> = [[4, 4, 10, 8]];
    if (crumbPx >= 1) rects.push([18, 10, 1, 1, 200]);
    if (crumbPx === 2) rects.push([18, 9, 1, 1, 200]);
    return blocks(24, 16, rects);
  };
  const strayConfigSy = (stray: number | undefined): Record<string, unknown> =>
    autoRigConfig((_c, a) => {
      if (stray !== undefined) (a.source as Record<string, unknown>).stray = stray;
    });
  const builtSy = (stray: number | undefined, crumbPx: 0 | 1 | 2): RigOutput | PartsError => {
    try {
      const p = rigParts();
      p.parts[0].opaque_px = 80 + crumbPx;
      return buildRig(parseConfig(strayConfigSy(stray)), p, crumbImagesSy(crumbPx));
    } catch (err) {
      if (err instanceof PartsError) return err;
      throw err;
    }
  };
  const rowSy = (b: RigOutput | PartsError): AutoMeshReport | undefined => (b instanceof PartsError ? undefined : (b.meshReport.find((m) => m.part === 'cloth') as AutoMeshReport | undefined));
  const errSy = (b: RigOutput | PartsError): PartsError | null => (b instanceof PartsError ? b : null);
  const noStraySy = builtSy(undefined, 1);
  const stray1Sy = builtSy(1, 1);
  const row1Sy = rowSy(stray1Sy);

  // SY01 — the crumb part refuses without stray (CONTOUR_ONE_ISLAND names the 1 px island at (18, 10)) and builds with
  // stray 1; its row names what was cleared: 1 island, 1 px, of 81 art px (80 + 1, by hand), right after `source`, and
  // the printed mesh line says so.
  const keysSy01 = row1Sy === undefined ? [] : Object.keys(row1Sy);
  say(
    'SY01_A_CRUMB_PART_REFUSES_WITHOUT_STRAY_BUILDS_WITH_IT_AND_ITS_ROW_NAMES_THE_CLEARED_ISLAND_AND_PIXELS',
    has(errSy(noStraySy), 'CONTOUR_ONE_ISLAND', '80 px at (4, 4), 1 px at (18, 10)') &&
      row1Sy !== undefined &&
      JSON.stringify(row1Sy.stray_cleared) === JSON.stringify({ islands: 1, pixels: 1, art_pixels: 81 }) &&
      keysSy01.indexOf('stray_cleared') === keysSy01.indexOf('source') + 1 &&
      strayClause(row1Sy.stray_cleared) === '; stray cleared 1 island(s), 1 of 81 art px, from the art every reader of the mesh takes (the image is drawn as assembled)',
    `no stray: ${lines(errSy(noStraySy))}; stray 1: ${row1Sy === undefined ? lines(errSy(stray1Sy)) : `built, stray_cleared ${JSON.stringify(row1Sy.stray_cleared)} after "${keysSy01[keysSy01.indexOf('stray_cleared') - 1]}"; line${strayClause(row1Sy.stray_cleared)}`}`,
    'issue #172 unit 1b: a declared stray now builds the part it was declared for, and what it cleared is a named field and a printed clause, not a silent drop',
  );

  // SY02 — the plant is the whole-mask path, the reading before this unit: the same source handed to reduceMesh with
  // the part's whole alpha ends invalid-input on the source's own coverage, 80 of 81 art pixel centres (the crumb lies 5
  // px past the block's edge, beyond margin 1 + tolerance 0); the cleared mask, the package's, is accepted.
  const specSy: AutoSpec = { ...syntheticPolicy(4), source: { ...syntheticPolicy(4).source, stray: 1 } };
  const wholeSy = crumbMaskSy(1);
  const srcSy = autoSource('cloth', wholeSy, specSy);
  const callSy = (mask: AlphaMask): string => {
    if (Array.isArray(srcSy)) return `source refused: ${srcSy.map(problemLine).join('; ')}`;
    const ran = runReduction('cloth', autoReductionInput({ part: 'cloth', mask, ox: 0, oy: 0, spec: specSy, source: srcSy, weights: null, boneOrder: [] }));
    if ('code' in ran) return problemLine(ran);
    const v = autoVerdict('cloth', ran);
    return v.accepted ? 'accepted' : problemLine(v.problem);
  };
  const clearedCallSy = Array.isArray(srcSy) ? 'no source' : callSy(srcSy.mask);
  const wholeCallSy = callSy(wholeSy);
  say(
    'SY02_THE_WHOLE_MASK_PATH_IS_REFUSED_ON_THE_SOURCES_COVERAGE_AND_THE_CLEARED_MASK_IS_ACCEPTED',
    clearedCallSy === 'accepted' && wholeCallSy.includes('REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') && wholeCallSy.includes(`MQ_COVERAGE is ${80 / 81} against >= 1`),
    `cleared mask: ${clearedCallSy}; planted whole mask: ${wholeCallSy.slice(0, 400)}`,
    'the measurement of PR #175: the trace and the reduction must read one mask, or the crumb the trace dropped is art no source vertex covers; 80/81 is the hand count, not a figure read off a run',
  );

  // SY03 — no stray, no move: a part with nothing left out reads the very mask it was handed (the same object, the
  // same md5) — no stray on the one-island block, stray 5 on it, and the standard cloth — and its row has no
  // `stray_cleared` key; a declared stray that clears nothing writes zeros and prints nothing. The package's cleared
  // mask is the #175 instrument's (`strayCleared`), md5 for md5. Planted: the crumb under stray 1 — the md5 moves.
  const oneSy = crumbMaskSy(0);
  const sameSy = [autoSource('cloth', oneSy, syntheticPolicy(4)), autoSource('cloth', oneSy, { ...syntheticPolicy(4), source: { ...syntheticPolicy(4).source, stray: 5 } })].map((s) => !Array.isArray(s) && s.mask === oneSy && maskMd5(s.mask) === maskMd5(crumbMaskSy(0)));
  const clothSy = clothMask();
  const clothSrcSy = autoSource('cloth', clothSy, syntheticPolicy(4));
  const plainRowSy = rowSy(builtSy(undefined, 0));
  const zeroRowSy = rowSy(builtSy(5, 0));
  const movedSy = !Array.isArray(srcSy) && srcSy.mask !== wholeSy && maskMd5(srcSy.mask) !== maskMd5(wholeSy);
  const agreeSy = !Array.isArray(srcSy) && maskMd5(srcSy.mask) === strayCleared(crumbMaskSy(1), 1).cleared.md5After;
  say(
    'SY03_WITH_NOTHING_LEFT_OUT_THE_MASK_IS_THE_SAME_OBJECT_AND_MD5_AND_A_CLEARED_CRUMB_MOVES_IT',
    sameSy.every(Boolean) &&
      !Array.isArray(clothSrcSy) &&
      clothSrcSy.mask === clothSy &&
      plainRowSy !== undefined &&
      !('stray_cleared' in plainRowSy) &&
      strayClause(plainRowSy.stray_cleared) === '' &&
      zeroRowSy !== undefined &&
      JSON.stringify(zeroRowSy.stray_cleared) === JSON.stringify({ islands: 0, pixels: 0, art_pixels: 80 }) &&
      strayClause(zeroRowSy.stray_cleared) === '' &&
      movedSy &&
      agreeSy,
    `one island, no stray / stray 5: ${sameSy.map((s) => (s ? 'same object, md5 equal' : 'moved')).join(' / ')}; cloth: ${!Array.isArray(clothSrcSy) && clothSrcSy.mask === clothSy ? 'same object' : 'moved'}; no-stray row: ${plainRowSy === undefined ? 'no row' : 'stray_cleared' in plainRowSy ? 'has stray_cleared' : 'no stray_cleared'}; stray 5 on one island: ${JSON.stringify(zeroRowSy?.stray_cleared)}; planted crumb under stray 1: md5 ${movedSy ? 'moved' : 'equal'}; package vs strayCleared: ${agreeSy ? 'equal' : 'differ'}`,
    'a part without stray, and every lattice and contour part, must reach every reader with the mask it always had — asserted by program on the object and its md5, not read off a row',
  );

  // SY04 — an island larger than stray is still refused by name: the 2 px crumb under stray 1 is CONTOUR_ONE_ISLAND
  // naming both counts; under stray 2 it builds, 1 island and 2 px cleared of 82 art px (80 + 2).
  const two1Sy = builtSy(1, 2);
  const two2Sy = rowSy(builtSy(2, 2));
  say(
    'SY04_AN_ISLAND_ABOVE_STRAY_IS_STILL_CONTOUR_ONE_ISLAND_BY_NAME_AND_AT_THE_FIGURE_IT_IS_CLEARED',
    has(errSy(two1Sy), 'CONTOUR_ONE_ISLAND', 'With stray 1 px declared, besides the largest (80 px) 1 island(s) hold more than 1 px — 2 px') &&
      errSy(two1Sy)?.problems.length === 1 &&
      two2Sy !== undefined &&
      JSON.stringify(two2Sy.stray_cleared) === JSON.stringify({ islands: 1, pixels: 2, art_pixels: 82 }),
    `2 px under stray 1: ${lines(errSy(two1Sy))}; under stray 2: ${JSON.stringify(two2Sy?.stray_cleared)}`,
    'nothing is cleared silently: only an island at or under the declared figure leaves the art, and the refusal above it is the one the contour mode already says',
  );

  // SY05 — the written image is untouched (docs/AUTHORING.md, `stray`): every check reader of a part's alpha reads
  // parts/<part>.png as assembled, through the attachment's rest triangles (CHECK_TIP_OVER_ROOT, CHECK_STILL_REGIONS_DARK)
  // or flat against the render (CHECK_SEAM_WITHIN_BAR), so the rig stage's image keeps the crumb: 81 px at alpha above
  // 0 (by hand 80 + 1), alpha 200 at (18, 10), byte-identical to the part padded. Planted: that image with the
  // package's cleared mask applied — 80 px, and (18, 10) named.
  const imgSy = stray1Sy instanceof PartsError ? undefined : stray1Sy.images.find(([f]) => f === 'cloth.png')?.[1];
  const paddedSy = pad(crumbImagesSy(1).get('cloth') as Raster, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
  const opaqueSy = (r: Raster): number => {
    let n = 0;
    for (let i = 0; i < r.width * r.height; i++) if (r.data[i * 4 + 3] > 0) n++;
    return n;
  };
  const alphaDiffSy = (a: Raster, b: Raster): string[] => {
    const out: string[] = [];
    for (let i = 0; i < a.width * a.height; i++) if (a.data[i * 4 + 3] !== b.data[i * 4 + 3]) out.push(`(${i % a.width}, ${Math.floor(i / a.width)}): alpha ${a.data[i * 4 + 3]} vs ${b.data[i * 4 + 3]}`);
    return out;
  };
  const clearedImgSy = ((): Raster => {
    const r = { width: paddedSy.width, height: paddedSy.height, data: new Uint8ClampedArray(paddedSy.data) };
    if (!Array.isArray(srcSy)) for (let i = 0; i < srcSy.mask.alpha.length; i++) r.data[i * 4 + 3] = srcSy.mask.alpha[i];
    return r;
  })();
  const sameBytesSy = imgSy !== undefined && Buffer.from(imgSy.data).equals(Buffer.from(paddedSy.data));
  say(
    'SY05_THE_WRITTEN_IMAGE_KEEPS_THE_CRUMB_AS_ASSEMBLED_AND_A_CLEARED_IMAGE_IS_NAMED',
    imgSy !== undefined &&
      opaqueSy(imgSy) === 81 &&
      imgSy.data[(10 * 24 + 18) * 4 + 3] === 200 &&
      sameBytesSy &&
      opaqueSy(clearedImgSy) === 80 &&
      JSON.stringify(alphaDiffSy(paddedSy, clearedImgSy)) === JSON.stringify(['(18, 10): alpha 200 vs 0']),
    `written: ${imgSy === undefined ? 'none' : `${opaqueSy(imgSy)} px at alpha above 0, (18, 10) at ${imgSy.data[(10 * 24 + 18) * 4 + 3]}, ${sameBytesSy ? 'byte-identical to the part padded' : 'differs from the part padded'}`}; planted cleared image: ${opaqueSy(clearedImgSy)} px, ${alphaDiffSy(paddedSy, clearedImgSy).join('; ')}`,
    'one answer for every reader of the image: check reads the assembled part and the runtime draws the rig\'s image, each through the mesh; clearing the rig\'s image alone would make check count a crumb the runtime no longer draws',
  );

  // SY06 — the coverage and the motion gate read the cleared mask: the row's art_coverage is 1 (80 of 80 at alpha above
  // 8) and the motion case's mask is the package's cleared mask (alpha 0 at (18, 10), md5 equal). Planted: the
  // written mesh measured against the whole mask — 80 of 81, 0.98765 at five places.
  const caseSy = stray1Sy instanceof PartsError ? undefined : stray1Sy.autoMotion.find((c) => c.part === 'cloth');
  const attSy = stray1Sy instanceof PartsError ? undefined : (stray1Sy.rig.skins.default.cloth?.cloth as MeshAttachment | undefined);
  const ptsSy: Array<[number, number]> = [];
  if (attSy !== undefined) for (let k = 0; k < attSy.uvs.length; k += 2) ptsSy.push([attSy.uvs[k] * attSy.width, attSy.uvs[k + 1] * attSy.height]);
  const wholeCovSy = attSy === undefined ? null : pyRound(legacyArtCoverage(wholeSy, ptsSy, attSy.triangles), 5);
  const caseMd5Sy = caseSy !== undefined && !Array.isArray(srcSy) && maskMd5(caseSy.mask) === maskMd5(srcSy.mask);
  say(
    'SY06_THE_COVERAGE_AND_THE_MOTION_GATE_READ_THE_CLEARED_MASK_AND_THE_WHOLE_MASK_READS_80_OF_81',
    row1Sy?.art_coverage === 1 && caseSy !== undefined && caseSy.mask.alpha[10 * 24 + 18] === 0 && caseMd5Sy && wholeCovSy === pyRound(80 / 81, 5),
    `art_coverage ${row1Sy?.art_coverage}; motion case mask at (18, 10): ${caseSy?.mask.alpha[10 * 24 + 18]}, md5 ${caseMd5Sy ? 'the cleared mask\'s' : 'not the cleared mask\'s'}; planted whole mask: ${wholeCovSy} (by hand 80/81 = ${pyRound(80 / 81, 5)})`,
    'the coverage figure and the motion gate\'s art bounds read the art the mesh was built for; a reader left on the whole mask would report the crumb the declaration accepted as uncovered',
  );

  // AM57–AM59 — issue #188: ribs in the automatic mode. The fixture's cloth (a 16x8 block at (4, 4) in 24x16) with the
  // hem chain carried into it: (8, 8), (16, 8), tip (24, 8); stations 0 places a rib at each link origin.
  const HEM_IN_CLOTH: Array<[number, number]> = [[8, 8], [16, 8], [24, 8]];
  const ribSpec57 = syntheticPolicy(4);
  const src57 = autoSource('cloth', clothMask(), ribSpec57, [{ chain: 'hem', points: HEM_IN_CLOTH, stations: 0 }]);
  const plain57 = autoSource('cloth', clothMask(), ribSpec57);
  const in57 = Array.isArray(src57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [5, 1] } }, source: src57, weights: null, boneOrder: [] });
  const ran57 = in57 === null ? null : runReduction('cloth', in57);
  const res57 = ran57 === null || 'code' in ran57 ? null : ran57.mesh;
  const kept57 = (pts: ReadonlyArray<readonly [number, number]>, at: readonly [number, number]): number => pts.findIndex((q) => q[0] === at[0] && q[1] === at[1]);
  const rows57 =
    res57 !== null && !Array.isArray(src57)
      ? (src57.ribs ?? []).every((r) => {
          const idx = r.vertices.map((v) => kept57(res57.points, src57.vertices[v]));
          const e = new Set<string>();
          for (let t = 0; t < res57.triangles.length; t += 3) for (let k = 0; k < 3; k++) e.add([res57.triangles[t + k], res57.triangles[t + ((k + 1) % 3)]].sort((a, b) => a - b).join(','));
          return idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || e.has([idx[i - 1], v].sort((a, b) => a - b).join(',')));
        })
      : false;
  const want57: Array<[number, number]> = [[8, 3], [8, 5.5], [8, 8], [8, 10.5], [8, 13]];
  // AM57 — the source carries the ribs, every rib vertex is protected (after the author's, as written) and sent as a
  // named line with bound 0, and the reduced mesh keeps every rib vertex and every rib edge.
  say(
    'AM57_THE_AUTO_SOURCE_CARRIES_THE_RIBS_AND_THE_REDUCTION_KEEPS_EVERY_RIB_VERTEX_AND_EDGE_AS_A_NAMED_LINE',
    !Array.isArray(src57) &&
      !Array.isArray(plain57) &&
      src57.ribs?.length === 2 &&
      sameVertices(src57.ribs[0].vertices.map((v) => src57.vertices[v]), want57) &&
      sameVertices(src57.ribs[1].vertices.map((v) => src57.vertices[v]), want57.map(([, y]): [number, number] => [16, y])) &&
      in57 !== null &&
      JSON.stringify(in57.protect.vertices) === JSON.stringify([5, 1, ...[...new Set(src57.ribs.flatMap((r) => r.vertices))].filter((v) => v !== 5 && v !== 1).sort((a, b) => a - b)]) &&
      JSON.stringify(in57.lines) === JSON.stringify(src57.ribs.map((r) => ({ name: r.name, vertices: r.vertices, closed: false, maxDeviation: 0 }))) &&
      res57 !== null &&
      rows57 &&
      res57.points.length < src57.vertices.length,
    Array.isArray(src57)
      ? `source refused: ${src57.map(problemLine).join('; ')}`
      : `source ${src57.vertices.length} vertices (without ribs ${Array.isArray(plain57) ? 'refused' : plain57.vertices.length}); ${(src57.ribs ?? []).map((r) => `${r.name}: ${vertexText(r.vertices.map((v) => src57.vertices[v]))}`).join('; ')}; protect.vertices ${JSON.stringify(in57?.protect.vertices)}; lines ${JSON.stringify(in57?.lines)}; result ${res57 === null ? (ran57 !== null && 'code' in ran57 ? problemLine(ran57) : 'none') : `${res57.points.length} vertices, every rib vertex and edge kept ${rows57}`}`,
    "issue #188: the root rib is the column x 8 from the outline's top edge y 3 through the joint (8, 8) to its bottom edge y 13, each 5 px half cut at spacing 4 into 2 — so (8, 5.5) and (8, 10.5); the reduction removes what its bounds allow and none of these, because each is protected, and rig-c's named line keeps the row's edges from its post-pass",
  );

  // AM58 — absent: the source and the reduction input are the ones they were (no lines key, the author's protect list
  // alone); planted: the author's protect list naming a rib vertex keeps it once, at the author's place.
  const in58 = Array.isArray(plain57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [2] } }, source: plain57, weights: null, boneOrder: [] });
  const empty58 = autoSource('cloth', clothMask(), ribSpec57, []);
  const dup58 = Array.isArray(src57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [src57.ribs?.[1].vertices[2] ?? -1] } }, source: src57, weights: null, boneOrder: [] });
  const ribCount58 = Array.isArray(src57) ? 0 : new Set((src57.ribs ?? []).flatMap((r) => r.vertices)).size;
  say(
    'AM58_WITHOUT_RIBS_THE_SOURCE_AND_THE_CALL_ARE_THE_ONES_THEY_WERE_AND_A_RIB_VERTEX_THE_AUTHOR_PROTECTS_IS_LISTED_ONCE',
    in58 !== null &&
      !('lines' in in58) &&
      JSON.stringify(in58.protect.vertices) === '[2]' &&
      JSON.stringify(empty58) === JSON.stringify(plain57) &&
      !Array.isArray(plain57) &&
      !('ribs' in plain57) &&
      dup58 !== null &&
      dup58.protect.vertices.length === ribCount58 &&
      dup58.protect.vertices[0] === (Array.isArray(src57) ? -1 : src57.ribs?.[1].vertices[2]),
    `no ribs: lines ${in58 === null ? 'n/a' : 'lines' in in58 ? 'SENT' : 'not sent'}, protect.vertices ${JSON.stringify(in58?.protect.vertices)}; ribs [] against none: ${JSON.stringify(empty58) === JSON.stringify(plain57) ? 'byte-identical' : 'DIFFERENT'}; planted, the author protecting a rib vertex: ${JSON.stringify(dup58?.protect.vertices)} (${ribCount58} rib vertices)`,
    'issue #188: the call a part without ribs makes is the call it always made, byte for byte (the key reuseReductions caches by included), and the protected list is a set the author\'s order leads',
  );

  // AM59 — the rig stage: the row of a contour and of an automatic mesh echoes the ribs — what was declared, the ribs
  // placed and their vertices — and a mesh without ribs writes no such key.
  const row59 = (mesh: Record<string, unknown>): MeshReport | string => {
    const c = autoRigConfig();
    c.meshes = { cloth: mesh };
    try {
      return buildRig(parseConfig(c), rigParts(), rigImages()).meshReport.find((m) => m.part === 'cloth') ?? 'no row';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const c59 = row59({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], ribs: { hem: { stations: 0 } } });
  const a59 = row59({ auto: withPolicyMotion(syntheticPolicy(4)), r: 8, segments: ['hem'], ribs: { hem: { stations: 0 } } });
  const n59 = row59({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'] });
  const echo59 = (r: MeshReport | string): string => (typeof r === 'string' ? r : JSON.stringify('ribs' in r ? r.ribs : null));
  const want59 = JSON.stringify({ chains: { hem: { stations: 0 } }, count: 2, vertices: 10 });
  say(
    'AM59_THE_MESH_ROW_ECHOES_THE_RIBS_IN_THE_CONTOUR_AND_THE_AUTOMATIC_MODE_AND_NOT_WITHOUT_THEM',
    echo59(c59) === want59 && echo59(a59) === want59 && typeof n59 !== 'string' && !('ribs' in n59) && typeof c59 !== 'string' && 'contour' in c59 && c59.contour.ribs?.length === 2,
    `contour: ${echo59(c59)}; auto: ${echo59(a59)}; contour without ribs: ${echo59(n59)}`,
    'issue #188: mesh_report.json is what an agent reads, so it says how many ribs each part carries and how many vertices hold them (two ribs of five on the fixture: two ends, the joint and a cut each side); each rib\'s own vertex list is in the contour report beside it',
  );

  // AM60–AM63 — issue #196: meshes.<part>.auto.stimulus. The fixture is the motion suite's MO05 cloth: the idle keys
  // only `body`, the parent of `hem0`, which carries `hem1` — one map for both bound bones, so no idle frame deforms
  // the part. A declared bend of `hem` turns each link about its joint; `hem1` turned moves `hem1` and not `hem0`.
  const still60 = (stimulus?: unknown): Record<string, unknown> =>
    autoRigConfig((c, a) => {
      (c.motion as Record<string, unknown>).tracks = [{ bone: 'body', prop: 'rotate', amp: 2, period: 4, phase: 0 }];
      if (stimulus !== undefined) a.stimulus = stimulus;
    });
  const case60 = (stimulus: unknown): AutoMotionCase | string => {
    try {
      return buildRig(parseConfig(still60(stimulus)), rigParts(), rigImages()).autoMotion.find((c) => c.part === 'cloth') ?? 'no case';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const rowOf60 = (stimulus: unknown): MeshReport | string => {
    try {
      return buildRig(parseConfig(still60(stimulus)), rigParts(), rigImages()).meshReport.find((m) => m.part === 'cloth') ?? 'no row';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const texts60: Array<readonly [string, string]> = [['rig.json', '{}'], ['motion.json', '{"animations":{"idle":{}}}\n'], ['mesh_report.json', '[]']];
  const absent60 = case60(undefined);
  const declared60 = case60({ chain: 'hem', degrees: 2 });
  const absentRow60 = rowOf60(undefined);
  const declaredRow60 = rowOf60({ chain: 'hem', degrees: 2 });
  const idle60 = idleSchedule();
  const sameSchedule60 = typeof absent60 !== 'string' && withStimulus(idle60, absent60.stimulus) === idle60;
  const sameTexts60 = typeof absent60 !== 'string' && stimulusTexts(absent60, texts60) === texts60;
  const plantTexts60 = typeof declared60 === 'string' ? null : stimulusTexts(declared60, texts60);
  const plantMotion60 = plantTexts60 === null || 'code' in plantTexts60 ? null : plantTexts60.find(([f]) => f === 'motion.json')?.[1];
  // AM60 — absent: the case carries null, the schedule and the staged texts come back as the very objects handed in, and
  // the row has no stimulus key. Planted: a declared bend changes the staged motion.json and adds the row's key.
  say(
    'AM60_WITHOUT_A_STIMULUS_THE_SCHEDULE_THE_STAGED_TEXTS_AND_THE_ROW_ARE_THE_ONES_THEY_WERE_AND_A_DECLARED_ONE_CHANGES_EACH',
    typeof absent60 !== 'string' &&
      absent60.stimulus === null &&
      sameSchedule60 &&
      sameTexts60 &&
      typeof absentRow60 !== 'string' &&
      !('stimulus' in absentRow60) &&
      typeof declaredRow60 !== 'string' &&
      'stimulus' in declaredRow60 &&
      typeof plantMotion60 === 'string' &&
      plantMotion60 !== texts60[1][1],
    `absent: case stimulus ${typeof absent60 === 'string' ? absent60 : JSON.stringify(absent60.stimulus)}, schedule ${sameSchedule60 ? 'the same object' : 'CHANGED'}, texts ${sameTexts60 ? 'the same object' : 'CHANGED'}, row key ${typeof absentRow60 === 'string' ? absentRow60 : 'stimulus' in absentRow60 ? 'PRESENT' : 'absent'}; planted { hem, 2 }: motion.json ${plantMotion60 === texts60[1][1] ? 'UNCHANGED' : 'changed'}, row key ${typeof declaredRow60 === 'string' ? declaredRow60 : 'stimulus' in declaredRow60 ? 'present' : 'ABSENT'}`,
    'issue #196: the compiler invents no motion — a config that declares none takes the path it always took, object for object (the byte identity of every written file is the pull request\'s cmp on the sample)',
  );

  // AM61 — the poses by hand: { hem, 7 } is two animations of duration 0, one key at t 0 on each link, +7 and -7; the
  // schedule walks each at the explicit time 0, appended after the idle; a schedule with a selection takes their ids into
  // it (rig-c's id for an explicit time is <animation>@explicit@<time>). The declared links read as moving keys:
  // hem1 (under hem0) reaches one of the two bound bones and is a stimulus, hem0 reaches both and is not.
  const pose61 = { chain: 'hem', degrees: 7, links: ['hem0', 'hem1'] };
  const anims61 = stimulusAnimations([pose61]);
  const want61 = {
    'stimulus hem +7': { duration: 0, note: anims61['stimulus hem +7']?.note, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [7] }] }, { bone: 'hem1', property: 'rotate', keys: [{ t: 0, v: [7] }] }] },
    'stimulus hem -7': { duration: 0, note: anims61['stimulus hem +7']?.note, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [-7] }] }, { bone: 'hem1', property: 'rotate', keys: [{ t: 0, v: [-7] }] }] },
  };
  const full61 = withStimulus(idle60, [pose61]);
  const sel61 = withStimulus({ ...idle60, phases: ['grid'], selection: ['idle@grid@0'] }, [pose61]);
  const bones61 = [{ name: 'root', x: 0, y: 0 }, { name: 'body', parent: 'root', x: 0, y: 0 }, { name: 'hem0', parent: 'body', x: 0, y: 0 }, { name: 'hem1', parent: 'hem0', x: 0, y: 0 }];
  const body61: MotionSpec = { spec: 'rigc-motion/1', archetype: 'x', cut: 'x', easings: {}, groups: {}, animations: { idle: { duration: 1, loop: true, note: '', tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }] }] } } };
  const by61 = motionStimulus(bones61, body61, ['hem0', 'hem1'], pose61.links);
  const none61 = motionStimulus(bones61, body61, ['hem0', 'hem1']);
  say(
    'AM61_A_DECLARED_BEND_IS_TWO_ONE_KEY_POSES_WALKED_AT_TIME_0_AND_ITS_INNER_LINK_IS_A_STIMULUS_BY_THE_KEYED_RULE',
    JSON.stringify(anims61) === JSON.stringify(want61) &&
      JSON.stringify(full61.frames) === JSON.stringify([...idle60.frames, { animation: 'stimulus hem +7', times: [0] }, { animation: 'stimulus hem -7', times: [0] }]) &&
      full61.selection.length === 0 &&
      JSON.stringify(sel61.selection) === JSON.stringify(['idle@grid@0', 'stimulus hem +7@explicit@0', 'stimulus hem -7@explicit@0']) &&
      explicitFrameId('a') === 'a@explicit@0' &&
      by61.by.join() === 'hem1' &&
      by61.keyed.join() === 'body' &&
      none61.by.length === 0,
    `animations ${JSON.stringify(anims61).slice(0, 400)}; frames ${JSON.stringify(full61.frames)}; selection with one ${JSON.stringify(sel61.selection)}; by ${JSON.stringify(by61)}; without the declaration ${JSON.stringify(none61)}`,
    'issue #196: each link rotated by +degrees and by -degrees about its joint, both signs measured; at time 0, right after the physics reset, the pose is the declared bend and nothing a constraint does; Spine adds a rotate key to the setup rotation, so the value is the turn',
  );

  // AM62 — the stage: MO05's cloth, refused AUTO_MESH_NO_STIMULUS today, builds with { hem, 2 } declared — three
  // gated builds (the stage's own, the candidate with the stimulus, the reference), the comparison walks the two
  // stimulus frames, and the row echoes the declaration.
  const root62 = temp('auto-stimulus');
  try {
    const run62 = motionStage(join(root62, 'declared'), still60({ chain: 'hem', degrees: 2 }));
    const row62 = run62.rows.find((r) => r.part === 'cloth');
    const echo62 = row62 !== undefined && 'stimulus' in row62 ? JSON.stringify(row62.stimulus) : 'absent';
    const want62 = JSON.stringify([{ chain: 'hem', degrees: 2, links: ['hem0', 'hem1'], animations: ['stimulus hem +2', 'stimulus hem -2'] }]);
    const report62 = row62 !== undefined && 'motion_report' in row62 ? (row62.motion_report as { candidates: Array<{ motion: { schedule: { walked: Array<{ id: string; role: string }> } } }> }) : null;
    const walked62 = report62?.candidates[0]?.motion.schedule.walked.filter((f) => f.id.startsWith('stimulus ')) ?? [];
    const written62 = existsSync(join(run62.out, 'motion.json')) ? readFileSync(join(run62.out, 'motion.json'), 'utf8') : '';
    say(
      'AM62_A_PART_NO_IDLE_KEY_DEFORMS_BUILDS_WITH_A_DECLARED_STIMULUS_WALKED_IN_BOTH_BUILDS_AND_ECHOED_IN_ITS_ROW',
      run62.e === null &&
        run62.builds.length === 3 &&
        run62.builds.every((b) => b.model !== null) &&
        echo62 === want62 &&
        JSON.stringify(walked62.map((f) => [f.id, f.role])) === JSON.stringify([['stimulus hem +2@explicit@0', 'held-out'], ['stimulus hem -2@explicit@0', 'held-out']]) &&
        written62 !== '' &&
        !written62.includes('stimulus'),
      `${run62.e === null ? 'built' : run62.e.problems.map(problemLine).join('; ').slice(0, 1500)}; builds ${run62.builds.length}; row ${echo62}; walked ${JSON.stringify(walked62)}; written motion.json ${written62.includes('stimulus') ? 'CARRIES the stimulus' : 'carries no stimulus'}`,
      'issue #196: the declared poses are measured exactly as keyed ones are — the same comparison, the same bound — in builds that carry them, while the motion the stage writes carries none',
    );

    // AM63 — the refusal: without the declaration the part is refused before any reference is compiled, and the refusal
    // says which bones had no motion against each other and names the field to declare.
    const run63 = motionStage(join(root62, 'absent'), still60());
    const p63 = run63.e?.problems.find((q) => q.code === 'AUTO_MESH_NO_STIMULUS');
    say(
      'AM63_AUTO_MESH_NO_STIMULUS_NAMES_THE_BONES_WITH_NO_MOTION_AND_THE_STIMULUS_FIELD_TO_DECLARE',
      p63 !== undefined &&
        p63.object === 'config.meshes.cloth.auto' &&
        p63.detail.includes('the bones [hem0, hem1] have no motion against each other') &&
        p63.detail.includes('Declare config.meshes.cloth.auto.stimulus ({ "chain", "degrees" }: a chain its segments name: hem;') &&
        run63.builds.length === 1,
      `${p63 === undefined ? 'not refused' : problemLine(p63).slice(0, 1500)}; builds ${run63.builds.length}`,
      'issue #196: a refusal the author can act on names the field that resolves it; missing stimulus is still not a PASS',
    );

    // AM64 — issue #280: a source that inverts under its own declared stimulus. The cloth's hem bent 150 degrees flips
    // a triangle of the unreduced source itself (MQ_INVERSION is an absolute count, so the source against itself reads
    // it), so no replayed step can pass and no search runs. The one FAIL line says so: the source, the stimulus by its
    // animation's name, the row and its value, the remedy; and the replay line names the stimulus, not "the grid
    // frames". At 90 degrees the source holds and the search runs (its refusal is the reduction's, MO23's words).
    const run64 = motionStage(join(root62, 'inverts'), still60({ chain: 'hem', degrees: 150 }));
    const fails64 = (run64.e?.problems ?? []).filter((q) => q.code === 'AUTO_MESH_MOTION');
    const line64 = fails64.length === 1 ? problemLine(fails64[0]) : '';
    const replay64 = run64.log.filter((l) => l.includes('replay "cloth"'));
    const run64b = motionStage(join(root62, 'holds'), still60({ chain: 'hem', degrees: 90 }));
    const line64b = (run64b.e?.problems ?? []).filter((q) => q.code === 'AUTO_MESH_MOTION').map(problemLine).join(' | ');
    say(
      'AM64_A_SOURCE_THAT_FAILS_ITSELF_AT_A_STIMULUS_IS_REFUSED_IN_ONE_LINE_NAMING_THE_SOURCE_THE_STIMULUS_AND_THE_ROW',
      run64.e !== null &&
        run64.e.problems.length === 1 &&
        fails64.length === 1 &&
        fails64[0].object === 'config.meshes.cloth.auto' &&
        fails64[0].detail.startsWith('the unreduced source itself fails at stimulus hem +150 (MQ_INVERSION 1 against <= 0), so no replayed step can pass — change the source (its spacing or its outline) or lower the stimulus. ') &&
        !line64.includes('grid frames') &&
        replay64.length === 1 &&
        replay64[0].trim() === 'replay "cloth": the unreduced source is not accepted against itself at stimulus hem +150; no search runs' &&
        run64b.e !== null &&
        !line64b.includes('the unreduced source itself fails') &&
        line64b.includes('a bisection over the removal steps'),
      `150 degrees: ${run64.e === null ? 'built' : run64.e.problems.map(problemLine).join(' | ').slice(0, 900)}; replay line(s) ${JSON.stringify(replay64.map((l) => l.trim()))}; 90 degrees: ${line64b.slice(0, 300)}`,
      "issue #280: on the trailer's hair_long the source itself flipped 7 triangles at tail_l -10, and the FAIL line pointed at the reduction while the reason sat five lines up, said to be on \"the grid frames\"; the refusal now carries the reason, where it was read and what to change",
    );
  } finally {
    rmSync(root62, { recursive: true, force: true });
  }

  return bad();
}
