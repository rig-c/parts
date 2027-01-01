import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe, dressHipJoints } from '../../fixtures/cloth.ts';
import { C, writeRun } from '../../fixtures/assemble_fixture.ts';
import { runHeadCropPreflightChecks } from '../../fixtures/head_crop_preflight_checks.ts';
import {
  CUT_BASE_PARTS, CUT_PARTS, eyeParts, LONG_ROBE_PARTS, LONG_ROBE_RIG, NO_EYE_PARTS, PROPOSE_PARTS,
  PROPOSE_RIG, type ProposeFixturePart, STRAND_RIG,
} from '../../fixtures/propose.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { type BoneEntry, parseConfig } from '../../src/config.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import { proposeHeadBox } from '../../src/headbox.ts';
import { type LayerSet, readLayers } from '../../src/layers.ts';
import { type PartsFile, readParts } from '../../src/parts.ts';
import { torsoRows } from '../../src/propose-measure.ts';
import {
  BREATH_FRACTION, checkProposal, compare, compareLines, DEFAULT_GRID_RULE, draftTurn, type GridRule, lint, lintLine,
  PartSet, type Proposal, propose, readBustLandmarks, serializeProposal, TURN_DEPTH_CAVEAT, withTurn,
} from '../../src/propose.ts';
import { decodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import type { RigOutput } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import { TURN_BONE, TURN_RIDER_APART, turnFractions, turnRiderDepth, type TurnSpec } from '../../src/turn.ts';
import { influences, MIN_WEIGHT } from '../../src/weights.ts';
import { runBustLandmarkChecks } from '../../tools/check_bust_landmarks.ts';
import { runBustMovedChecks } from '../../tools/check_bust_moved.ts';
import { runBustShapeChecks } from '../../tools/check_bust_shape.ts';
import { runNamedCutSkirtChecks } from '../../tools/check_named_cut_skirt.ts';
import { runNeckBustChecks } from '../../tools/check_neck_bust.ts';
import { counter, section } from '../support.ts';
import type { WindRiderDependencies, ProposeSuiteDependencies } from './propose-types.ts';
import { headRun } from './propose-fixtures.ts';
import { runStrandCases, runBlinkCases, runFacelessCases, runCutPieceCases, runBasisFixtureCases } from './propose-features.ts';
import { runKeypointPoseCases } from './propose-pose.ts';
import { runGridRuleControls, runSqueezeControls, runDraftChainSignControls } from './propose-chains.ts';
import { runClothProposeControls } from './propose-cloth.ts';
import { runChainLeftBehindControls, runSkirtInsideProposeControls } from './propose-skirt.ts';

/**
 * Issue #535 bars 1 and 3 on the public wind example (`examples/wind`, inputs from `bun run fetch-examples`). Bar 1:
 * under the config's binding the drafted `hairpin` sits at `hair_back` − 0.001 (parts.json draws it after the back
 * hair) and, through the rig stage, its constraint fraction is `hair_back`'s within TURN_RIDER_APART of the dial.
 * Bar 3: the CLI's binding (the drafted proposal's own) changes no byte of the turn, and under the config's binding
 * every other part keeps its depth and — at the pivot the draft had before — its constraint's bytes.
 */
function runWindRiderCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dir: string,
  { ROOT, buildRig, codes, readPartSet, refusals, sampleBuild, sampleScratchConfig, validationHole }: WindRiderDependencies,
): void {
  const input = validationInput(ROOT);
  if (input === null) { validationHole('rider'); return; }
  const cached = sampleBuild('physics');
  if (cached === null) throw new Error('validation rider input disappeared');
  const inputs = join(input, 'inputs');
  const pdir = cached.out;
  const raw = sampleScratchConfig(cached.config, dir);
  (raw.regions as Record<string, unknown>).hairpin = 'hair_fall0';
  const cfg = parseConfig(raw);
  const P = readPartSet(pdir);
  const absent = refusals(() => readPartSet(join(dir, 'missing-parts')));
  say('PR535_SAMPLE_ASSEMBLED_PARTS_ARE_READ_AND_A_MISSING_MANIFEST_IS_NAMED', P.recs.length > 0 && absent?.problems.some(problem => problem.code === 'PARTS_FILE_PRESENT') === true, `${P.recs.length} actual parts; missing manifest ${codes(absent)}`, "The actual sample rider follows its host depth and transform; an out-of-range rider depth is refused. Non-rider constraint bytes remain exact and a nudge is detected.");
  const runs = { full: readLayers(join(inputs, 'layers', 'full')), head: readLayers(join(inputs, 'layers', 'head')) };
  const ruled = draftTurn(P, runs, cfg);
  const plain = draftTurn(P, runs);
  const viaProposal = draftTurn(P, runs, propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  const parts = readParts(join(pdir, 'parts.json'));
  const images = new Map(parts.parts.map((q) => [q.name, readPng(join(pdir, 'parts', `${q.name}.png`))] as const));
  // A drafted depth of a part a limb takes is carried by each of its limb parts (withTurn's mapping, on the config's limbs).
  const limbs = (cfg.limbs ?? {}) as Record<string, { segments: Array<{ part: string; from: string }> }>;
  const forConfig = (t: TurnSpec & { pivot: number; depths: Record<string, number> }): TurnSpec & { pivot: number; depths: Record<string, number> } => {
    const into = new Map<string, string[]>();
    for (const l of Object.values(limbs)) for (const sg of l.segments) into.set(sg.from, [...(into.get(sg.from) ?? []), sg.part]);
    const depths: Record<string, number> = {};
    for (const [q, d] of Object.entries(t.depths)) for (const x of into.get(q) ?? [q]) depths[x] = d;
    return { pivot: t.pivot, depths };
  };
  const rigOf = (t: TurnSpec & { pivot: number; depths: Record<string, number> }): RigOutput | PartsError => refusals(() => buildRig(parseConfig({ ...raw, turn: forConfig(t) }), parts, images)) ?? buildRig(parseConfig({ ...raw, turn: forConfig(t) }), parts, images);
  const turnConstraints = (r: RigOutput | PartsError): Map<string, string> => (r instanceof PartsError ? new Map() : new Map((r.rig.constraints ?? []).filter((c) => c.type === 'transform' && String(c.name).startsWith(`${TURN_BONE}_`)).map((c) => [String(c.name), JSON.stringify(c)] as const)));
  const scaleOf = (r: RigOutput | PartsError, part: string): number | null => {
    const c = turnConstraints(r).get(`${TURN_BONE}_${part}`);
    return c === undefined ? null : ((JSON.parse(c) as { properties: { x: { to: { x: { scale: number } } } } }).properties.x.to.x.scale ?? null);
  };
  const DIAL = 60;
  const order = parts.parts.map((q) => q.name);
  const hbIdx = order.indexOf('hair_back');
  const hpIdx = order.indexOf('hairpin');
  const own = runs.head.layers.find((l) => l.name === 'headwear')?.depth ?? null;
  const note = ruled.notes.find((n) => n.startsWith('turn: "hairpin" rides "hair_back" by bone')) ?? '';
  const built = ruled.turn === null ? null : rigOf(ruled.turn);
  const far = ruled.turn === null ? null : rigOf({ ...ruled.turn, depths: { ...ruled.turn.depths, hairpin: ruled.turn.depths.hair_back - 0.2 } });
  const farNamed = far instanceof PartsError && far.problems.some(problem => problem.code === 'CONFIG_TURN_RIDER_DEPTH');
  const fpin = built === null ? null : scaleOf(built, 'hairpin');
  const fback = built === null ? null : scaleOf(built, 'hair_back');
  const plainBuilt = plain.turn === null ? null : rigOf(plain.turn);
  if (plainBuilt instanceof PartsError) console.error('validation rider plain binding: ' + plainBuilt.problems.map(problemLine).join(' | '));
  const ppin = plainBuilt === null ? null : scaleOf(plainBuilt, 'hairpin');
  const pback = plainBuilt === null ? null : scaleOf(plainBuilt, 'hair_back');
  say(
    'PR535_ON_WIND_THE_HAIRPIN_IS_DRAFTED_AT_THE_BACK_HAIRS_DEPTH_AND_TRAVELS_WITH_IT_THROUGH_THE_RIG_STAGE',
    ruled.turn !== null &&
      hbIdx >= 0 &&
      hpIdx > hbIdx &&
      ruled.turn.depths.hairpin === turnRiderDepth(ruled.turn.depths.hair_back, true) &&
      own !== null &&
      note.includes(`drawn above it; own head:headwear ${own}`) &&
      built !== null &&
      !(built instanceof PartsError) &&
      fpin !== null &&
      fback !== null &&
      Math.abs(fpin - fback) <= TURN_RIDER_APART && farNamed,
    `parts.json draws hair_back at ${hbIdx}, hairpin at ${hpIdx}; drafted hairpin ${ruled.turn?.depths.hairpin} = hair_back ${ruled.turn?.depths.hair_back} − 0.001 (own head:headwear ${own}); "${note}"; the rig stage -> ${built === null ? 'no turn' : built instanceof PartsError ? codes(built) : 'green'}, constraint fractions hairpin ${fpin} and hair_back ${fback}, travel at +${DIAL}: ${fpin === null ? 'none' : pyRound(fpin * DIAL, 4)} px and ${fback === null ? 'none' : pyRound(fback * DIAL, 4)} px (${fpin === null || fback === null ? '' : pyRound(Math.abs(fpin - fback) * DIAL, 4)} px apart, bound ${pyRound(TURN_RIDER_APART * DIAL, 4)}); at its own median the rig stage gives hairpin ${ppin} and hair_back ${pback}, ${ppin === null || pback === null ? '' : pyRound(Math.abs(ppin - pback), 6)} of the dial apart`,
    "The actual sample rider follows its host depth and transform; an out-of-range rider depth is refused. Non-rider constraint bytes remain exact and a nudge is detected.",
  );

  // Bar 3: what parts without a host relation travel.
  const sameDraft = viaProposal.turn !== null && plain.turn !== null && JSON.stringify(viaProposal.turn) === JSON.stringify(plain.turn) && JSON.stringify(viaProposal.notes) === JSON.stringify(plain.notes);
  const others = Object.keys(plain.turn?.depths ?? {}).filter((q) => q !== 'hairpin');
  const sameDepths = ruled.turn !== null && plain.turn !== null && others.every((q) => ruled.turn?.depths[q] === plain.turn?.depths[q]) && Object.keys(ruled.turn.depths).length === Object.keys(plain.turn.depths).length;
  const held = ruled.turn === null || plain.turn === null ? null : rigOf({ pivot: plain.turn.pivot, depths: ruled.turn.depths });
  const hashOf = (r: RigOutput | PartsError | null): string => {
    const m = r === null ? new Map<string, string>() : turnConstraints(r);
    return createHash('sha256').update([...m].filter(([k]) => k !== `${TURN_BONE}_hairpin`).map(([k, v]) => `${k}=${v}`).join('\n')).digest('hex');
  };
  const nudgedOther = plain.turn === null ? null : rigOf({ ...plain.turn, depths: { ...plain.turn.depths, footwear: plain.turn.depths.footwear + 0.001 } });
  const hPlain = hashOf(plainBuilt);
  const hHeld = hashOf(held);
  const nOthers = plainBuilt === null ? 0 : [...turnConstraints(plainBuilt).keys()].filter((k) => k !== `${TURN_BONE}_hairpin`).length;
  const fr = (t: TurnSpec | null): Map<string, number> => new Map(t === null ? [] : turnFractions(t, order).map((f) => [f.part, f.fraction]));
  const fRuled = fr(ruled.turn);
  const fPlain = fr(plain.turn);
  const drift = Math.max(0, ...others.map((q) => Math.abs((fRuled.get(q) ?? 0) - (fPlain.get(q) ?? 0))));
  say(
    'PR535_ON_WIND_PARTS_WITHOUT_A_HOST_KEEP_THEIR_DEPTH_AND_THE_CLIS_DRAFT_IS_THE_ONE_BEFORE',
    sameDraft && sameDepths && held !== null && !(held instanceof PartsError) && hPlain === hHeld && nOthers > 0 && nudgedOther !== null && hashOf(nudgedOther) !== hPlain,
    `propose --full/--head's binding (the drafted proposal's own) -> turn and notes ${sameDraft ? 'byte-equal to' : 'DIFFER from'} the draft with the bone rule off; under the config's binding ${others.length} other part(s) ${sameDepths ? 'keep their depth byte for byte' : 'MOVED'}, the pivot ${plain.turn?.pivot} -> ${ruled.turn?.pivot} (the hairpin's ${ruled.turn?.depths.hairpin} re-weighs it), every other fraction moving at most ${pyRound(drift, 6)}; at the pivot before, the ${nOthers} other turn constraint(s) hash ${hHeld.slice(0, 16)} against ${hPlain.slice(0, 16)} without the rule`,
    "The actual sample rider follows its host depth and transform; an out-of-range rider depth is refused. Non-rider constraint bytes remain exact and a nudge is detected.",
  );
}

/** The screen-y torso guard on a figure with legwear and no bottomwear (issue #1675). */
function runHipPlacementCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, failLines, proposalConfig, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const draft = (label: string, faceHeight: number, top: number, bottom: number, waist?: number) => {
    const parts: ProposeFixturePart[] = [
      {
        name: 'legs', from: 'full:legwear', x: 60, y: top, w: 80, h: bottom - top + 1, colour: [70, 110, 200],
        rects: waist === undefined ? undefined : [
          [60, top, 80, waist - top],
          [75, waist, 51, 12],
          [60, waist + 12, 80, bottom - waist - 11],
        ],
      },
      { name: 'face', from: 'head:face', x: 45, y: 0, w: 110, h: faceHeight, colour: [240, 210, 190] },
    ];
    const home = join(dir, `hip-placement-${label}`);
    const source = writeProposeFixture(home, parts, LONG_ROBE_RIG);
    const args = ['propose', '--parts', home, '--source', source];
    const out = join(home, 'draft');
    return { args, home, out, parts, result: runCli([...args, '--out', out]) };
  };

  // On rows 0..239 the legacy proportion puts hip at 76.48, above neck at 100.8.
  // Row 112 narrows from 80 px to 51. Adding 0.14 * 90 places hip at 124.6 and chest at 112.7.
  const waist = draft('waist', 90, 101, 239, 112);
  const proposalPath = join(waist.out, 'proposal.json');
  const proposal = existsSync(proposalPath) ? JSON.parse(readFileSync(proposalPath, 'utf8')) as Proposal : null;
  const hip = proposal === null ? 'absent' : boneAt(proposal.bones, 'hip');
  const chest = proposal === null ? 'absent' : boneAt(proposal.bones, 'chest');
  const overlay = join(waist.home, 'lint');
  let checked: ReturnType<typeof runCli> | null = null;
  if (waist.result.status === 0 && proposal !== null) {
    const config = join(waist.home, 'draft-config.json');
    writeFileSync(config, JSON.stringify(proposalConfig(waist.parts, proposal)));
    checked = runCli([...waist.args, '--out', overlay, '--from-config', config]);
  }
  const lines = (result: ReturnType<typeof runCli>): string => result.out.trim().split('\n').join(' | ');
  say('PR1675_LEGWEAR_WITH_A_LARGE_HEAD_DRAFTS_A_WAIST_THAT_LINTS_CLEAN',
    waist.result.status === 0 && hip === '[100,125]' && chest === '[100,113]' &&
      checked?.status === 0 && /^0 LINT line\(s\)/m.test(checked.out) && existsSync(join(overlay, 'render', 'landmarks_config.png')),
    `draft exit ${waist.result.status}, hip ${hip}, chest ${chest}; --from-config exit ${checked?.status ?? 'not run'}; ${checked === null ? lines(waist.result) : lines(checked)}`,
    'the waist places the serialized hip below the chest on the same silhouette that put the 0.32 hip above the neck');

  const refused = (name: string, plant: Pick<ReturnType<typeof draft>, 'out' | 'result'>, rule: string, rows: string, why: string): void => {
    const failures = failLines(plant.result.out);
    const line = failures[0] ?? '';
    const wrote = existsSync(plant.out);
    say(name,
      plant.result.status === 1 && failures.length === 1 && line.startsWith('FAIL  PROPOSE_HIP_PLACEMENT: bone "hip"') &&
        line.includes(rule) && line.includes(rows) && line.includes('--keypoints') && line.includes('bottomwear') && !wrote,
      `draft exit ${plant.result.status}, output ${wrote ? 'present' : 'absent'}; ${lines(plant.result)}`,
      why);
  };
  refused('PR1675_NO_WAIST_AND_A_PROPORTION_ABOVE_THE_NECK_REFUSE_BEFORE_WRITING',
    draft('no-waist', 90, 101, 239), '0.32', 'rounds hip to y=76 and chest to y=89',
    'filling the waist leaves every torso row 80 px wide and the 0.32 hip at 76.48, above neck at 100.8');
  refused('PR1675_A_HIP_AND_CHEST_ROUNDED_TO_THE_SAME_ROW_REFUSE_BEFORE_WRITING',
    draft('rounded', 90, 101, 316), '0.32', 'rounds hip to y=101 and chest to y=101',
    'the 0.32 hip at 101.12 clears neck at 100.8 before rounding, but it and chest at 100.96 both serialize to row 101');
  refused('PR1675_A_WAIST_HIP_ABOVE_THE_QUARTER_HEIGHT_LINE_REFUSES_BEFORE_WRITING',
    draft('band', 50, 56, 399, 91), 'waist', 'rounds hip to y=98 and chest to y=77',
    'the measured waist puts the hip at 98, below neck at 56 and above the figure quarter at 99.75');

  const headOnly = join(dir, 'hip-placement-head-only');
  const headSource = writeProposeFixture(headOnly, NO_EYE_PARTS.filter((p) => p.from.startsWith('head:')), STRAND_RIG, true);
  const headOut = join(headOnly, 'draft');
  refused('PR1675_A_HEAD_WITHOUT_A_BODY_REFUSES_BEFORE_WRITING',
    { out: headOut, result: runCli(['propose', '--parts', headOnly, '--source', headSource, '--out', headOut]) },
    '0.32 of the figure height', 'rounds hip to y=28 and chest to y=62',
    'the face and crown alone span rows 0..89, so the 0.32 hip at 28.48 would sit above neck at 96');
}

function runTorsoRowControls(say: ReturnType<typeof counter>['say']): void {
  const images = new Map<string, Raster>();
  const parts = [
    ['coat', 'full:topwear', 1, 1, ['#...#', '..#..', '.....', '....#']],
    ['skirt', 'full:bottomwear', 2, 2, ['#....#', '......', '....#.']],
    ['boot', 'full:footwear', 0, 4, ['#', '#']],
    ['hair', 'full:back hair', 0, 3, ['########']],
    ['patch', 'painting:topwear', 0, 0, ['########']],
  ] as const;
  const records = parts.map(([name, from, x, y, rows]) => {
    const im = newRaster(rows[0].length, rows.length);
    let opaque_px = 0;
    for (const [row, pixels] of rows.entries()) {
      for (let col = 0; col < pixels.length; col++) {
        if (pixels[col] !== '#') continue;
        im.data[(row * im.width + col) * 4 + 3] = 255;
        opaque_px++;
      }
    }
    images.set(name, im);
    return {
      name, from, x, y, w: im.width, h: im.height, opaque_px, projected_core_px: opaque_px,
      source_px_taken: opaque_px, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
    };
  });
  const measure = (parts: PartsFile['parts']) => {
    const { lo, hi } = torsoRows(new PartSet({ rig_size: [8, 6], scale_rig_per_source: 1, ghost_px: {}, parts }, images));
    return JSON.stringify([[...lo], [...hi]]);
  };
  const mixed = measure(records);
  say('PR1867_TORSO_ROWS_KEEP_OVERLAPPING_LAYER_EXTREMA', mixed === '[[-1,1,2,-1,0,0],[-1,5,7,-1,6,0]]', mixed,
    'disconnected pixels, transparent edges and overlapping layers contribute only their opaque extrema');
  const ignored = measure(records.filter(p => p.name === 'hair' || p.name === 'patch'));
  say('PR1867_TORSO_ROWS_IGNORE_NON_TORSO_ART', ignored === '[[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]]', ignored,
    'hair and painting patches leave the empty-row sentinel even when they span the canvas');
}

function runProposeBoundaryControls(
  say: ReturnType<typeof counter>['say'],
  P: PartSet,
  bustSet: PartSet,
  clothSet: PartSet,
): void {
  const bad = (f: () => unknown): string => {
    try {
      f();
      return 'returned';
    } catch (error) {
      if (!(error instanceof PartsError)) throw error;
      const { code, object } = error.problems[0];
      return `${code} ${object}`;
    }
  };
  const positive = propose(P);
  checkProposal(P, positive);
  const image = P.images.get('skirt')!;
  const replaceImage = (replacement: Raster | undefined): PartSet => {
    const images = new Map(P.images);
    if (replacement === undefined) images.delete('skirt');
    else images.set('skirt', replacement);
    return new PartSet(P.manifest, images);
  };
  const rasters = [
    undefined,
    { ...image, width: image.height, height: image.width },
    { ...image, data: image.data.subarray(0, 4) },
  ].map(raster => bad(() => propose(replaceImage(raster))));
  say('PR1886_PROPOSE_DIRECT_RASTER_MATCHES_DECLARED_BOX',
    positive.meshes.skirt !== undefined && rasters[0] === 'PROPOSE_PNG_PRESENT part "skirt"' &&
      rasters.slice(1).every(result => result === 'PROPOSE_PNG_MATCHES_BOX part "skirt"'),
    rasters.join(' | '), 'a part needs its crop dimensions and the complete RGBA buffer');

  const sparse = [...P.recs];
  delete sparse[1];
  const inherited = [...sparse];
  delete inherited[1];
  Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 1: P.recs[1] }));
  const withName = (name: string): PartSet => {
    const parts = P.recs.map(record => record.name === 'skirt' ? { ...record, name } : record);
    return new PartSet({ ...P.manifest, parts }, new Map(P.images).set(name, image));
  };
  const sparseResults = [sparse, inherited].map(parts => bad(() => propose(new PartSet({ ...P.manifest, parts }, P.images))));
  const unsafeNames = ['skirt\0', 'skirt\ud800', '../skirt'].map(name => bad(() => propose(withName(name))));
  const prototypeName = propose(withName('__proto__'));
  say('PR1886_PROPOSE_DIRECT_RECORDS_OWN_SAFE_NAMES_AND_SLOTS',
    sparseResults.every(result => result === 'PARTS_FIELD_TYPE parts[1]') &&
      unsafeNames.every(result => result === 'PARTS_FIELD_TYPE parts[0].name') &&
      Object.hasOwn(prototypeName.meshes, '__proto__'),
    [...sparseResults, ...unsafeNames].join(' | '), 'holes and prototype-supplied records are absent; file-safe names remain valid own keys');

  const transparentImages = new Map([...P.images].map(([name, raster]) => [name, newRaster(raster.width, raster.height)] as const));
  const empty = bad(() => propose(new PartSet(P.manifest, transparentImages)));
  const sparseSize = new Array<number>(2) as [number, number];
  sparseSize[1] = P.H;
  const badSize = bad(() => propose(new PartSet({ ...P.manifest, rig_size: sparseSize }, P.images)));
  const badScale = bad(() => propose(new PartSet({ ...P.manifest, scale_rig_per_source: NaN }, P.images)));
  say('PR1886_PROPOSE_DIRECT_FIGURE_NEEDS_ART_AND_FINITE_FRAME',
    positive.bones.length > 0 && empty === 'PARTS_FIELD_TYPE layered figure' &&
      badSize === 'PARTS_FIELD_TYPE parts.json field "rig_size"' &&
      badScale === 'PARTS_FIELD_TYPE parts.json field "scale_rig_per_source"',
    [empty, badSize, badScale].join(' | '), 'placement needs occupied figure rows and declared finite frame dimensions and scale');

  const plainParts = P.recs.filter(record => !record.from.startsWith('full:handwear'));
  const plain = new PartSet({ ...P.manifest, parts: plainParts }, P.images);
  const joints = dressHipJoints();
  const at = Object.assign(new Array<number>(2), { 1: 100 }) as [number, number];
  const badJoints = { ...joints, joints: { ...joints.joints, neck: { ...joints.joints.neck, at } } };
  const bust = { noBust: 'rigid breastplate' };
  const withBust = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, bust);
  const invalidOptions = [
    bad(() => propose(plain, joints, Infinity)),
    bad(() => propose(plain, badJoints)),
    bad(() => propose(P, undefined, null, 'typo' as GridRule)),
    bad(() => propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, Object.create(bust))),
  ];
  say('PR1886_PROPOSE_DIRECT_OPTIONS_REQUIRE_DECLARED_VALUES',
    propose(plain, joints, 21).meshes.skirt !== undefined &&
      withBust.notes.some(note => note.includes(bust.noBust)) &&
      invalidOptions.join(' | ') === 'PROPOSE_WRIST_SNAP --wrist-snap | PROPOSE_JOINT_POINT keypoints.joints.neck.at | CONFIG_FIELD_TYPE --grid-rule | PROPOSE_BUST_INPUT bust.noBust',
    invalidOptions.join(' | '), 'a declaration needs valid own data even when some drafting routes are absent');

  const recipes = clothRecipe();
  const clothPositive = propose(clothSet, undefined, null, DEFAULT_GRID_RULE, recipes);
  const oversizedSplit = clothRecipe();
  const skirt = oversizedSplit.bottomwear!;
  skirt.split = { at: skirt.links, into: 2 };
  const invalidCloth = [
    bad(() => propose(clothSet, undefined, null, DEFAULT_GRID_RULE, Object.create(recipes))),
    bad(() => propose(clothSet, undefined, null, DEFAULT_GRID_RULE, oversizedSplit)),
  ];
  say('PR1886_PROPOSE_DIRECT_CLOTH_REQUIRES_OWN_RECIPES_AND_FORK_BEFORE_TIP',
    clothPositive.meshes.skirt !== undefined &&
      invalidCloth.join(' | ') === 'CONFIG_FIELD_PRESENT config.cloth."bottomwear" | CONFIG_CLOTH_SPLIT_BEFORE_TIP config.cloth."bottomwear".split.at',
    invalidCloth.join(' | '), 'a prototype cannot supply a recipe, and a split must leave a link for its branches');
}

function runProposeSuite(dependencies: ProposeSuiteDependencies): number {
  const {
    boneAt,
    codes,
    proposalConfig,
    readPartSet,
    refusals,
    runCli,
    temp,
    writeProposeFixture,
    writeWrapperFixture,
  } = dependencies;
  section('propose: bones, meshes and regions from the parts');
  const { say, bad } = counter();
  runTorsoRowControls(say);
  const dir = temp('propose');
  try {
    runHeadCropPreflightChecks(join(dir, 'head-crop-preflight'), say);
    writeProposeFixture(dir);
    const P = readPartSet(dir);
    const prop = propose(P);
    const clothDir = join(dir, 'draft-input');
    writeProposeFixture(clothDir, CLOTH_PARTS, CLOTH_RIG);
    const clothSet = readPartSet(clothDir);
    const draftClothInput = (recipes: ReturnType<typeof clothRecipe>, parts = clothSet) => propose(parts, undefined, null, DEFAULT_GRID_RULE, recipes);
    const positive = draftClothInput(clothRecipe());
    for (const [tag, name] of [['bottomwear', 'skirt'], ['back hair', 'hair_back']] as const) {
      const results: string[] = [];
      for (const patch of [
        { wind: [NaN, 1] }, { gravity: [0, Infinity] }, { wind: [-Infinity, 2] }, { wind: [0, JSON.parse('1e999')] },
        { gravity: new Array<number>(2) }, { wind: undefined }, { parts: 4 }, { parts: [name, name] }, { part: [name], parts: [name] },
      ]) {
        const recipes = clothRecipe();
        Object.assign(recipes[tag]!, patch);
        results.push(refusals(() => draftClothInput(recipes))?.problems[0].code ?? 'returned');
      }
      const inherited = clothRecipe();
      const { wind, ...fields } = inherited[tag]!;
      inherited[tag] = Object.assign(Object.create({ wind }), fields);
      const error = refusals(() => draftClothInput(inherited));
      say(tag === 'bottomwear' ? 'PR1837_SKIRT_RECIPE_INPUTS' : 'PR1837_HAIR_RECIPE_INPUTS',
        positive.meshes[name] !== undefined && results.slice(0, 7).every(code => code === 'CONFIG_FIELD_TYPE') &&
        results.slice(7).every(code => code === 'CONFIG_CLOTH_PARTS_UNIQUE') &&
        error?.problems[0].object === `config.cloth."${tag}".wind` && error.problems[0].code === 'CONFIG_FIELD_TYPE',
        `${tag}: ${results.join(', ')}, inherited wind ${codes(error)}`,
        'direct recipes need own finite response pairs and a single list of distinct part names');
    }
    const boxes = [{ h: 0 }, { x: 1000000 }].map(patch => {
      const parts = readPartSet(clothDir);
      Object.assign(parts.recs.find(p => p.name === 'skirt')!, patch);
      return refusals(() => draftClothInput(clothRecipe(), parts))?.problems[0];
    });
    say('PR1837_SKIRT_BOX_BEFORE_COLUMN_WALK',
      positive.meshes.skirt !== undefined && boxes.every(p => p?.code === 'PARTS_BOX_INSIDE_RIG' && p.object === 'part "skirt"'),
      boxes.map(p => p?.code ?? 'returned').join(', '), 'a skirt needs a non-empty box inside the rig before walking its columns');
    // Keep the unsafe column increment in a child so a regression cannot hang the suite.
    const extremeBox = spawnSync(process.execPath, ['-e', `
      import { propose, readPartSet } from './src/propose.ts';
      import { clothRecipe } from './fixtures/cloth.ts';
      const parts = readPartSet(${JSON.stringify(clothDir)});
      parts.recs.find(p => p.name === 'skirt').x = Number.MAX_SAFE_INTEGER;
      try {
        propose(parts, undefined, null, undefined, clothRecipe());
      } catch (error) {
        const problem = error.problems?.[0];
        if (problem?.code !== 'PARTS_BOX_INSIDE_RIG' || problem.object !== 'part "skirt"') throw error;
        console.log(problem.code);
      }
    `], { cwd: dependencies.ROOT, encoding: 'utf8', timeout: 10000 });
    say('PR1837_EXTREME_SKIRT_COLUMN_CANNOT_STALL_TORSO_ROWS',
      positive.meshes.skirt !== undefined && extremeBox.status === 0 && extremeBox.stdout.trim() === 'PARTS_BOX_INSIDE_RIG',
      `exit ${extremeBox.status}, ${extremeBox.error?.message ?? (extremeBox.stdout || extremeBox.stderr || 'no refusal').trim()}`,
      'at 2**53 the column increment stops advancing, so the box must be refused before torsoRows');
    const { bones: inheritedBones, ...ownSections } = prop;
    const inheritedProposal = Object.assign(Object.create({ bones: inheritedBones }) as Proposal, ownSections);
    const absent = refusals(() => checkProposal(P, inheritedProposal));
    const nonfinite = refusals(() => serializeProposal({ ...prop, motion: { ...prop.motion, duration: Infinity } }));
    say('PR1791_CHECK_AND_WRITE_REQUIRE_SERIALIZABLE_PROPOSAL_FIELDS',
      refusals(() => checkProposal(P, prop)) === null && JSON.parse(serializeProposal(prop)).motion.duration === prop.motion.duration &&
      absent?.problems.some(p => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'proposal.bones') === true &&
      nonfinite?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object.includes('duration')) === true,
      `inherited bones ${codes(absent)}, infinite duration ${codes(nonfinite)}`,
      'JSON drops inherited sections and turns non-finite numbers into null');
    say('PR767_A_FIXTURE_WITHOUT_A_CHEST_TORSO_NEEDS_NO_BUST_DECLARATION',
      P.byTag('topwear').length === 0 && serializeProposal(prop) === serializeProposal(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' })), 'no chest-holding topwear; ordinary proposal and explicit omission agree',
      'the declaration is required only for a chest carrier');
    const bustParts: ProposeFixturePart[] = [...PROPOSE_PARTS, { name: 'bodice', from: 'full:topwear', x: 50, y: 100, w: 100, h: 45, colour: [60, 80, 100] }];
    const bustDir = join(dir, 'bust');
    writeProposeFixture(bustDir, bustParts);
    const bustSet = readPartSet(bustDir);
    runProposeBoundaryControls(say, P, bustSet, clothSet);
    const historicalBust = propose(bustSet, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const declaredBust = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { landmarks: { apex_r: [75, 125], apex_l: [125, 125] } });
    const omittedBust = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'rigid breastplate' });
    const bustMesh = declaredBust.meshes.bodice;
    say('PR752_CHEST_CARRIER_IS_CONTOUR_WITH_DECLARED_BUST_AND_MIDLINE_CLEAVAGE',
      'contour' in bustMesh && JSON.stringify(bustMesh.contour.bust) === '{"apex_r":[75,125],"apex_l":[125,125],"cleavage":[100,125]}' &&
      boneAt(declaredBust.bones, 'boob_r') === '[75,125]' && boneAt(declaredBust.bones, 'boob_l') === '[125,125]' &&
      declaredBust.bones.filter(b => 'name' in b && b.name.startsWith('boob_')).every(b => b.parent === 'chest') &&
      refusals(() => parseConfig(proposalConfig(bustParts, declaredBust))) === null,
      JSON.stringify(bustMesh), 'declared landmarks create both named regions through the existing bust shorthand and bones under chest');
    say('PR753_REASONED_OMISSION_KEEPS_THE_CONTOUR',
      'contour' in historicalBust.meshes.bodice && historicalBust.meshes.bodice.contour.bust === undefined &&
      historicalBust.notes.some(n => n.includes('contour bust omitted for the declared reason: historical fixture: no bust landmarks recorded')) &&
      'contour' in omittedBust.meshes.bodice && omittedBust.meshes.bodice.contour.bust === undefined &&
      omittedBust.notes.some(n => n.includes('rigid breastplate')) &&
      JSON.stringify(omittedBust.meshes.skirt) === JSON.stringify(prop.meshes.skirt),
      JSON.stringify(omittedBust.meshes.bodice), 'explicit omission records its reason while keeping the contour and other garment drafts');
    const dense = readBustLandmarks({ apex_r: [0, 2], apex_l: [3, 4] });
    const sparse = refusals(() => readBustLandmarks({ apex_r: [, 2], apex_l: [3, 4], cleavage: [2, ,] }));
    say('PR1764_BUST_POINTS_REQUIRE_BOTH_COORDINATES',
      dense.apex_r[0] === 0 && sparse?.problems.length === 2 &&
      sparse.problems.every((p, i) => p.code === 'PROPOSE_BUST_INPUT' && p.object === ['landmarks.apex_r', 'landmarks.cleavage'][i]),
      JSON.stringify(sparse?.problems), 'zero is finite, but a hole at either index is a missing coordinate');
    const inherited = [
      Object.assign(Object.create({ apex_r: [0, 2] }), { apex_l: [3, 4] }),
      Object.assign(Object.create({ cleavage: [1, 3] }), dense),
      { ...dense, apex_l: Object.setPrototypeOf([, 4], { 0: 3 }) },
    ].map(raw => refusals(() => readBustLandmarks(raw)));
    say('PR1787_BUST_POINTS_REQUIRE_OWN_FIELDS',
      dense.apex_l[0] === 3 && inherited.every((error, i) => error?.problems.length === 1 &&
        error.problems[0].code === 'PROPOSE_BUST_INPUT' &&
        error.problems[0].object === ['landmarks.apex_r', 'landmarks.cleavage', 'landmarks.apex_l'][i]),
      JSON.stringify(inherited), 'a prototype cannot supply a landmark or fill a missing coordinate');
    say('PR754_BUST_INPUT_REFUSES_BLANK_CONFLICTING_AND_MALFORMED_DECLARATIONS',
      refusals(() => propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: '  ' }))?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true &&
      refusals(() => readBustLandmarks({ apex_r: [1, 2], apex_l: [3, NaN] }))?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true &&
      refusals(() => readBustLandmarks({ apex_r: [1, 2], apex_l: [3, 4], guessed: true }))?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true &&
      refusals(() => propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'plate', landmarks: { apex_r: [75,125], apex_l: [125,125] } }))?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true,
      'blank, non-finite, unknown and conflicting inputs planted', 'no malformed declaration is silently replaced');


    const torsoIslands = (pixels: number): PartSet => {
      const image = bustSet.images.get('bodice') as Raster;
      const data = new Uint8ClampedArray(image.data);
      for (let y = 0; y < image.height; y++) {
        data[(y * image.width) * 4 + 3] = y < pixels ? 255 : 0;
        data[(y * image.width + 1) * 4 + 3] = 0;
      }
      const images = new Map(bustSet.images);
      images.set('bodice', { ...image, data });
      return new PartSet(JSON.parse(readFileSync(join(bustDir, 'parts.json'), 'utf8')) as PartsFile, images);
    };
    const dustTorso = propose(torsoIslands(1), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const dustMesh = dustTorso.meshes.bodice;
    say('PR763_CONTOUR_TORSO_REUSES_THE_DUST_RULE_AND_REPORTS_LEFT_OUT_ISLANDS_AND_PIXELS',
      'contour' in dustMesh && dustMesh.contour.stray === 1 &&
      dustTorso.notes.some(note => note.includes('1 island(s), 1 px; contour.stray=1')),
      JSON.stringify(dustMesh), 'one isolated pixel beside 4410 art pixels meets both existing dust limits');
    // By hand: the fixture's union runs from y=40 to y=250, H=210; round(210/37)=6,
    // so one drafted cell is 36 px. The main rectangle is 98*45=4410 px. PR764's 5 px
    // now moves from refusal to WARN: it is non-dust (>4), but strictly below 36.
    const smallTorso = propose(torsoIslands(5), undefined, undefined, undefined, undefined, true, { noBust: 'rigid plate' });
    say('PR764_A_FIVE_PIXEL_TORSO_ISLAND_NOW_WARNS_BELOW_ONE_DRAFTED_CELL',
      'contour' in smallTorso.meshes.bodice && smallTorso.meshes.bodice.contour.stray === 5 &&
      smallTorso.notes.some(note => note.includes('WARN  PROPOSE_TORSO_ISLAND_LEFT_OUT:') && note.includes('5 art px at box [50, 100, 1, 5] rig px')),
      JSON.stringify(smallTorso.meshes.bodice), '5 > 4 dust px but 5 < 6*6 cell px; explicitly moved verdict');
    const sliver = propose(torsoIslands(26), undefined, undefined, undefined, undefined, true, { noBust: 'rigid plate' });
    const sliverMesh = sliver.meshes.bodice;
    say('PR1299_A_NON_DUST_SLIVER_DRAFTS_THE_LARGEST_ISLAND_WITH_A_NAMED_WARNING',
      'contour' in sliverMesh && sliverMesh.contour.stray === 26 && sliverMesh.contour.spacing === 6 &&
      sliver.notes.some(note => note.includes('WARN  PROPOSE_TORSO_ISLAND_LEFT_OUT:') &&
        note.includes('26 art px at box [50, 100, 1, 26] rig px') && note.includes('6 * 6 = 36 art px')),
      JSON.stringify(sliverMesh), '26 < 36; source pixels remain untouched');
    for (const pixels of [36, 37]) {
      const split = refusals(() => propose(torsoIslands(pixels), undefined, undefined, undefined, undefined, true, { noBust: 'rigid plate' }));
      say(`PR1299_SPLIT_TORSO_${pixels}_PX_REFUSES_AT_OR_ABOVE_ONE_CELL`,
        split?.problems.some(problem => problem.code === 'PROPOSE_TORSO_ISLANDS' && problem.detail.includes('6 * 6 = 36 art px')) === true,
        codes(split), `${pixels} >= 36; strict boundary is refused`);
    }
    const tieImage = bustSet.images.get('bodice') as Raster;
    const tieData = new Uint8ClampedArray(tieImage.data);
    // Two 100*21=2100 px rectangles: rows 0..20 and 23..43; rows 21,22,44 are empty.
    // Chest at rig [100,126.5] remains on the lower island, so the chest-carrier rule runs.
    for (const y of [21, 22, 44]) for (let x = 0; x < 100; x++) tieData[(y * 100 + x) * 4 + 3] = 0;
    const tieImages = new Map(bustSet.images);
    tieImages.set('bodice', { ...tieImage, data: tieData });
    const tiedTorso = new PartSet(JSON.parse(readFileSync(join(bustDir, 'parts.json'), 'utf8')) as PartsFile, tieImages);
    const tieRefusal = refusals(() => propose(tiedTorso, undefined, undefined, undefined, undefined, true, { noBust: 'rigid plate' }));
    say('PR1299_TIED_LARGEST_ISLANDS_STILL_REFUSE',
      tieRefusal?.problems.some(problem => problem.code === 'PROPOSE_TORSO_ISLANDS' && problem.detail.includes('two share the largest count')) === true,
      codes(tieRefusal), 'equal 2100 px islands have no uniquely largest island');
    const sliverDir = join(dir, 'torso-sliver');
    // Opaque rectangles: 98*45 main pixels plus 1*26 sliver pixels, with column 51 empty.
    writeProposeFixture(sliverDir, [...PROPOSE_PARTS, { name: 'bodice', from: 'full:topwear', x: 50, y: 100, w: 100, h: 45, colour: [60,80,100], rects: [[52,100,98,45], [50,100,1,26]] }]);
    const sliverOut = join(sliverDir, 'draft');
    const sliverCli = runCli(['propose', '--parts', sliverDir, '--source', join(sliverDir, 'painting.png'), '--out', sliverOut, '--no-bust', 'rigid plate']);
    say('PR1299_CLI_WRITES_THE_PROPOSAL_AND_PRINTS_THE_LEFT_OUT_WARNING',
      sliverCli.status === 0 && existsSync(join(sliverOut, 'proposal.json')) &&
      sliverCli.out.split('\n').some(line => line.startsWith('WARN  PROPOSE_TORSO_ISLAND_LEFT_OUT:') && line.includes('26 art px at box [50, 100, 1, 26] rig px')) &&
      JSON.parse(readFileSync(join(sliverOut, 'proposal.json'), 'utf8')).meshes.bodice.contour.stray === 26,
      `CLI ${sliverCli.status}; 26 art px; box [50, 100, 1, 26]; stray 26`, 'WARN is emitted and the proposal is written');

    const chainBustDir = join(dir, 'chain-bust');
    writeProposeFixture(chainBustDir, [...PROPOSE_PARTS, { name: 'coat', from: 'full:topwear', x: 50, y: 100, w: 100, h: 160, colour: [60, 80, 100] }]);
    const chainBust = propose(readPartSet(chainBustDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    say('PR755_ONLY_A_NEW_CONTOUR_TORSO_ON_CHAINS_DRAFTS_THE_CONTINUOUS_UNCAPPED_POLICY',
      'contour' in chainBust.meshes.coat && chainBust.meshes.coat.segments.some(s => typeof s === 'string' && s.startsWith('robe_')) &&
      JSON.stringify(chainBust.meshes.coat.influences) === '{"maxInfluences":null,"floor":"continuous"}' &&
      'contour' in historicalBust.meshes.bodice && historicalBust.meshes.bodice.influences === undefined &&
      chainBust.notes.some(n => n.includes("influence cut's weight step")),
      JSON.stringify(chainBust.meshes.coat), 'issue #991 applies only to a newly drafted contour torso that names chains');
    const bustLandmarksPath = join(bustDir, 'landmarks.json');
    writeFileSync(bustLandmarksPath, JSON.stringify({ apex_r: [75, 125], apex_l: [125, 125] }));
    const bustCliArgs = ['propose', '--parts', bustDir, '--source', join(bustDir, 'painting.png')];
    const undeclaredOut = join(bustDir, 'undeclared');
    const undeclaredBust = runCli([...bustCliArgs, '--out', undeclaredOut]);
    const missingDeclaration = refusals(() => propose(bustSet));
    say('PR766_A_CHEST_TORSO_WITHOUT_BUST_OR_REASON_IS_REFUSED_BEFORE_PROPOSAL_EMISSION',
      undeclaredBust.status === 1 && undeclaredBust.out.includes('PROPOSE_BUST_INPUT') && undeclaredBust.out.includes('bodice') &&
      !existsSync(join(undeclaredOut, 'proposal.json')) && missingDeclaration?.problems.some(problem => problem.code === 'PROPOSE_BUST_INPUT' && problem.object.includes('bodice')) === true,
      `CLI ${undeclaredBust.status}; proposal ${existsSync(join(undeclaredOut, 'proposal.json')) ? 'written' : 'absent'}; ${codes(missingDeclaration)}`,
      'a chest torso requires declared landmarks or an explicit omission reason, and refusal emits no proposal');
    const bustCliOut = join(bustDir, 'declared');
    const bustCli = runCli([...bustCliArgs, '--out', bustCliOut, '--bust-landmarks', bustLandmarksPath]);
    const omittedCliOut = join(bustDir, 'omitted');
    const omittedCli = runCli([...bustCliArgs, '--out', omittedCliOut, '--no-bust', 'rigid breastplate']);
    const blankCliOut = join(bustDir, 'blank');
    const blankCli = runCli([...bustCliArgs, '--out', blankCliOut, '--no-bust', '  ']);
    const authoredPath = join(bustDir, 'authored.json');
    const authoredText = JSON.stringify(proposalConfig(bustParts, declaredBust), null, 3) + '\n';
    writeFileSync(authoredPath, authoredText);
    const authoredCli = runCli([...bustCliArgs, '--out', join(bustDir, 'authored-overlay'), '--from-config', authoredPath]);
    say('PR756_CLI_DRAFTS_BUST_AND_REASON_AND_LEAVES_AN_AUTHORED_CONFIG_BYTE_UNCHANGED',
      bustCli.status === 0 && omittedCli.status === 0 && blankCli.status === 2 && !existsSync(blankCliOut) &&
      JSON.parse(readFileSync(join(bustCliOut, 'proposal.json'), 'utf8')).meshes.bodice.contour.bust !== undefined &&
      JSON.parse(readFileSync(join(omittedCliOut, 'proposal.json'), 'utf8')).notes.some((n: string) => n.includes('rigid breastplate')) &&
      authoredCli.status === 0 && readFileSync(authoredPath, 'utf8') === authoredText,
      `landmarks ${bustCli.status}; reason ${omittedCli.status}; blank ${blankCli.status}; authored ${authoredCli.status}, bytes unchanged ${readFileSync(authoredPath, 'utf8') === authoredText}`,
      'normal CLI entry points emit validated drafts, blank reasons emit nothing, and authored meshes are read without redrafting');
    writeFileSync(bustLandmarksPath, '{broken');
    const malformedOut = join(bustDir, 'malformed');
    const malformedCli = runCli([...bustCliArgs, '--out', malformedOut, '--bust-landmarks', bustLandmarksPath]);
    const conflictingCli = runCli([...bustCliArgs, '--out', join(bustDir, 'conflict'), '--bust-landmarks', bustLandmarksPath, '--no-bust', 'plate']);
    say('PR757_MALFORMED_LANDMARK_FILES_AND_CONFLICTING_FLAGS_EMIT_NOTHING',
      malformedCli.status === 1 && malformedCli.out.includes('PROPOSE_BUST_INPUT') && !existsSync(malformedOut) &&
      conflictingCli.status === 2 && !existsSync(join(bustDir, 'conflict')),
      `malformed ${malformedCli.status}; conflicting ${conflictingCli.status}`,
      'the file is a declared input, so unreadable JSON has a named refusal before output');
    let landmarkIndex = 0;
    runBustLandmarkChecks(join(dir, 'bust-landmarks'), (name, pass, detail) => say(`LMK${String(++landmarkIndex).padStart(2, '0')}_${name}`, pass, detail,
      'issue #1382: a synthetic chest-landmarks act over the propose fixture, through the shipped command and propose --bust-landmarks unchanged'));
    runNeckBustChecks(join(dir, 'neck-bust'), (name, pass, detail) => say(name, pass, detail,
      'issue #1436: the chest-only write on a sampled body-turn neck config, over the neck-draft blocks with a chest carrier, through both shipped commands'));
    runBustShapeChecks(join(dir, 'bust-shape'), (name, pass, detail) => say(name, pass, detail,
      'issue #1441: the bust points checked with the effective shape (declared, then pending, then default) on both routes and by bust-landmarks, over the neck-draft blocks with a chest carrier'));
    runBustMovedChecks(join(dir, 'bust-moved'), (name, pass, detail) => say(name, pass, detail,
      'issue #1443: a second correction that moves the points leaves the shape pending, and propose writes points and shape in one staged write, on both routes'));

    const asymmetricBust = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, {
      landmarks: { apex_r: [70, 115], apex_l: [125, 135] },
    });
    const asymmetricMesh = asymmetricBust.meshes.bodice;
    const asymmetricCleavage = 'contour' in asymmetricMesh ? asymmetricMesh.contour.bust?.cleavage : undefined;
    const outsideMidline = refusals(() => propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, {
      landmarks: { apex_r: [110, 115], apex_l: [140, 135] },
    }));
    const parallelMidline = refusals(() => propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, {
      landmarks: { apex_r: [80, 110], apex_l: [80, 135] },
    }));
    say('PR758_CLEAVAGE_IS_ON_THE_APEX_SEGMENT_AND_TORSO_MIDLINE_AND_AMBIGUOUS_CROSSINGS_REFUSE',
      asymmetricCleavage !== undefined && asymmetricCleavage[0] === 100 &&
      asymmetricCleavage[1] === 32233 / 256 &&
      refusals(() => checkProposal(bustSet, asymmetricBust)) === null &&
      outsideMidline?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true &&
      parallelMidline?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true,
      `asymmetric cleavage ${JSON.stringify(asymmetricCleavage)}; outside ${codes(outsideMidline)}; parallel ${codes(parallelMidline)}`,
      'issue #475 projects the midline onto the apex segment; projecting its midpoint onto the midline would give the wrong y=125 here');

    const fractionalBust = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, {
      landmarks: { apex_r: [75.25, 125.5], apex_l: [125.25, 125.5] },
    });
    say('PR759_DECLARED_SUBPIXEL_APICES_ARE_PRESERVED_IN_BOTH_BONES_AND_REGIONS',
      boneAt(fractionalBust.bones, 'boob_r') === '[75.25,125.5]' &&
      boneAt(fractionalBust.bones, 'boob_l') === '[125.25,125.5]' &&
      'contour' in fractionalBust.meshes.bodice && fractionalBust.meshes.bodice.contour.bust?.apex_r[0] === 75.25 &&
      refusals(() => checkProposal(bustSet, fractionalBust)) === null,
      `right ${boneAt(fractionalBust.bones, 'boob_r')}; left ${boneAt(fractionalBust.bones, 'boob_l')}`,
      'declared landmark coordinates are exact inputs, while the derived crossing uses the existing 1/256-pixel config grid');
    const ambiguousDir = join(dir, 'ambiguous-bust');
    writeProposeFixture(ambiguousDir, [...bustParts, { ...bustParts[bustParts.length - 1], name: 'second_bodice', from: 'head:topwear' }]);
    const ambiguousBust = refusals(() => propose(readPartSet(ambiguousDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const absentBust = refusals(() => propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { landmarks: { apex_r: [75, 125], apex_l: [125, 125] } }));
    say('PR760_CHEST_CARRIER_OWNERSHIP_IS_NAMED_WHEN_ABSENT_OR_AMBIGUOUS',
      ambiguousBust?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT' && p.detail.includes('second_bodice')) === true &&
      absentBust?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT') === true,
      `ambiguous ${codes(ambiguousBust)}; absent ${codes(absentBust)}`,
      'overlapping topwear is not resolved by iteration order, and declared landmarks cannot target a missing torso');

    // Hand-derived from fixtures/propose.ts (face 80,40 40x50; skirt 60,150 80x100; sleeves 20,100 and 160,100 20x60):
    //   axis = 80 + 40/2 = 100; chin = 90; no neck part -> neck y = 90 + 0.12*50 = 96; head y = 40 + 0.88*50 = 84.
    //   hip = (60 + 80/2, 150 + 0.14*50) = (100, 157); chest y = 96 + 0.5*(157 - 96) = 126.5, which Python's round takes to EVEN: 126.
    //   skirt chains: y = 177 + k*(250 - 4 - 177)/3 = 177, 200, 223, tip 246; x = 60 + f*79 = 83.7 -> 84, 99.5 -> 100 (even), 115.3 -> 115.
    //   sleeves: rows 100..159, y0 = 115, span = 159 - 6 - 115 = 38 -> y 115, 127.67 -> 128, 140.33 -> 140, tip 156;
    //   x = the band centroid 29.5 -> 30 and 169.5 -> 170 (ties, to even; ties-up agrees on these two).
    const want: Record<string, string> = {
      hip: '[100,157]',
      chest: '[100,126]',
      neck: '[100,96]',
      head: '[100,84]',
      skirt_r: '[[84,177],[84,200],[84,223]]->[84,246]',
      skirt_c: '[[100,177],[100,200],[100,223]]->[100,246]',
      skirt_l: '[[115,177],[115,200],[115,223]]->[115,246]',
      sleeve_r: '[[30,115],[30,128],[30,140]]->[30,156]',
      sleeve_l: '[[170,115],[170,128],[170,140]]->[170,156]',
    };
    const wrong = Object.entries(want).filter(([n, v]) => boneAt(prop.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(prop.bones, n)} (want ${v})`);
    const names = prop.bones.map((b) => ('name' in b ? b.name : b.chain));
    say(
      'PR01_HAND_COMPUTED_PARTS_YIELD_THE_HAND_COMPUTED_BONES',
      wrong.length === 0 && names.join(',') === 'hip,chest,neck,head,sleeve_r,sleeve_l,skirt_r,skirt_c,skirt_l',
      `${names.length} bone entries (${names.join(', ')}); ${wrong.length === 0 ? 'face -> hip/chest/neck/head, bottomwear -> three skirt chains, two handwear blobs -> two sleeve chains, every coordinate as derived' : `wrong: ${wrong.join('; ')}`}`,
      "the rules are the reference proposer's; the fixture's rectangles make every one of them checkable by hand, and chest y 126.5 is an exact tie that only a round-half-to-even port takes to 126 (measured: a ties-up round makes this case FAIL on chest alone; the other ties, 29.5, 99.5 and 169.5, land on the same integer either way)",
    );

    const segs = (m: string): string => JSON.stringify(prop.meshes[m]?.segments ?? null);
    const regionsOk = JSON.stringify(prop.regions) === '{"face":"head"}';
    const meshOk =
      // Issue #347: the two-blob rule drafts no chest stub, so each sleeve rides its chain alone.
      segs('sleeve_a') === '["sleeve_r"]' &&
      segs('sleeve_b') === '["sleeve_l"]' &&
      segs('skirt') === '[["hip",[67,162],[133,162]],"skirt_r","skirt_c","skirt_l"]';
    const bytes = serializeProposal(prop);
    const again = serializeProposal(propose(readPartSet(dir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const loads = refusals(() => parseConfig(proposalConfig(PROPOSE_PARTS, prop)));
    say(
      'PR02_ROLES_COME_FROM_THE_TAG_AND_THE_PROPOSAL_IS_A_LOADABLE_DETERMINISTIC_CONFIG',
      meshOk && regionsOk && bytes === again && loads === null,
      `sleeve_a (handwear-r) -> ${segs('sleeve_a')}; sleeve_b (handwear-l) -> ${segs('sleeve_b')}; regions ${JSON.stringify(prop.regions)}; two runs ${bytes === again ? 'identical' : 'DIFFERENT'} (${bytes.length} bytes); config loader: ${codes(loads)}`,
      'the parts are named sleeve_a/sleeve_b/skirt, not by role, so a name-based rule would miss them; and a proposal is pasted into a config, so it must load as one',
    );

    // A planted config: skirt_c moved to x = 190, outside the skirt (60..139) dilated 15 px (45..154).
    const planted = proposalConfig(PROPOSE_PARTS, prop) as { bones: BoneEntry[] } & Record<string, unknown>;
    planted.bones = prop.bones.map((b) => ('chain' in b && b.chain === 'skirt_c' ? { ...b, points: b.points.map((q): [number, number] => [190, q[1]]) } : b));
    const clean = lint(P, prop).findings.map(lintLine);
    const found = lint(P, { bones: planted.bones, meshes: prop.meshes }).findings.map(lintLine);
    const wantLint = [0, 1, 2].map((k) => `LINT skirt_c${k} at [190, ${177 + 23 * k}] is off the art of mesh 'skirt'`);
    const cfgClean = join(dir, 'clean.json');
    const cfgPlanted = join(dir, 'planted.json');
    writeFileSync(cfgClean, JSON.stringify(proposalConfig(PROPOSE_PARTS, prop)));
    writeFileSync(cfgPlanted, JSON.stringify(planted));
    const out = join(dir, 'out');
    const cliClean = runCli(['propose', '--parts', dir, '--source', join(dir, 'painting.png'), '--out', out, '--from-config', cfgClean]);
    const cliPlanted = runCli(['propose', '--parts', dir, '--source', join(dir, 'painting.png'), '--out', out, '--from-config', cfgPlanted]);
    const printed = cliPlanted.out.split('\n').filter((l) => l.startsWith('LINT '));
    say(
      'PR03_A_CHAIN_POINT_ON_TRANSPARENT_ART_IS_A_LINT_LINE_IN_THE_REFERENCE_FORMAT',
      clean.length === 0 && found.join('|') === wantLint.join('|') && cliClean.status === 0 && cliPlanted.status === 1 && printed.join('|') === wantLint.join('|'),
      `the proposal lints ${clean.length}; skirt_c planted at x 190 -> ${found.length} line(s): ${found.join(' | ')}; --from-config exits ${cliClean.status} clean and ${cliPlanted.status} planted, printing ${printed.length}`,
      "the LINT line is the reference's, verbatim, so an agent reading either tool reads the same finding; a mesh's candidate bone sitting in the background still weights by distance, which is how a rig moves the wrong pixels in silence",
    );

    // Issues #252, #270: the breath travels BREATH_FRACTION (2.5 %) of the torso — the neck bone to the hip bone as
    // written — peak to peak, the amplitude half of it and the base the amplitude. By hand, on PROPOSE_PARTS: no neck
    // part, so neck [100, 96] (chin 90 + 0.12 x 50); hip [100, 157] (skirt top 150 + 0.14 x 50, 157 to the integer);
    // 61 px, 0.025 x 61 = 1.525 px, amp round(0.7625, 2) = 0.76 under Python's round (the double 0.025 * 61 / 2 sits on
    // the 0.76 side), 1.52 px peak to peak. The same figure in a vest (80,96 40x80, topwear 80 px), in the cut
    // fixture's coat (50,100 100x160, 160 px) and with no topwear at all writes that one breath: under #252's rule
    // (2.5 % of the topwear's height) the first two were 2.00 and 4.00 px and the third the reference's 2.60. Chest
    // scalex, head and neck are the same on all; the idle is 40 frames at 12 fps, every period scaled from the
    // reference's 4 s idle by 40/12 / 4.
    const breathOf = (label: string, parts: typeof PROPOSE_PARTS) => {
      const d = join(dir, `breath-${label}`);
      writeProposeFixture(d, parts);
      const pr = propose(readPartSet(d), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const tr = pr.motion.tracks.find((t) => 'bone' in t && t.bone === 'chest' && t.prop === 'translatey');
      const others = JSON.stringify(pr.motion.tracks.filter((t) => 'bone' in t && ((t.bone === 'chest' && t.prop === 'scalex') || t.bone === 'head' || t.bone === 'neck')));
      return { pr, tr, others, note: pr.notes.find((n) => n.startsWith('breath:') || n.startsWith('no breath:')) ?? 'no breath note', loads: refusals(() => parseConfig(proposalConfig(parts, pr))) };
    };
    const vest = breathOf('vest', [...PROPOSE_PARTS, { name: 'vest', from: 'full:topwear', x: 80, y: 96, w: 40, h: 80, colour: [60, 90, 60] }]);
    const coat = breathOf('coat', CUT_BASE_PARTS);
    const cut = breathOf('cut', CUT_PARTS);
    const bare = breathOf('bare', PROPOSE_PARTS);
    const amp = (b: ReturnType<typeof breathOf>): string => (b.tr === undefined ? 'none' : `amp ${(b.tr as { amp: number }).amp} base ${String((b.tr as { base?: number }).base)} period ${b.tr.period}`);
    const wantBreath = "breath: chest translatey 1.52 px peak to peak (amp 0.76, base 0.76) = 2.5 % of the torso's length, 61.0 px (neck [100, 96] -> hip [100, 157]), once per 40-frame idle at 12 fps";
    say(
      'PR97_THE_BREATH_TRAVELS_A_FRACTION_OF_THE_NECK_TO_HIP_RUN_WHATEVER_THE_TOP_AND_THE_IDLE_IS_FORTY_FRAMES',
      BREATH_FRACTION === 0.025 &&
        [vest, coat, cut, bare].every((b) => amp(b) === `amp 0.76 base 0.76 period ${40 / 12}` && b.note === wantBreath) &&
        [vest, coat, bare].every((b) => b.pr.motion.duration === 40 / 12 && b.loads === null) &&
        cut.pr.motion.duration === 40 / 12 &&
        vest.others === bare.others &&
        coat.others === bare.others &&
        cut.others === bare.others &&
        vest.pr.motion.tracks.every((t) => t.period === 40 / 12),
      `vest (topwear 80 px) -> ${amp(vest)}; coat (160 px) -> ${amp(coat)}; coat cut with its lapel piece -> ${amp(cut)}; no topwear -> ${amp(bare)}; note ${JSON.stringify(vest.note)}${[coat, cut, bare].every((b) => b.note === vest.note) ? ', the same on all four' : ', NOT the same on all four'}; duration ${vest.pr.motion.duration}; chest scalex, head and neck ${vest.others === bare.others && coat.others === bare.others ? 'identical' : 'DIFFERENT'}; loader ${[vest, coat, bare].map((b) => codes(b.loads)).join(', ')}`,
      "issue #270: #252 took the torso as the topwear part's height, and scarf's sweater, which runs to the thighs, breathed 2.9 times as deep as demo; a garment's box is not the body, so the breath is a fraction of the trunk the rig has — neck to hip, the run the chest sits half way along — and one figure breathes one breath in whatever it wears. A fixed 1.3 px (#252) stays only where the trunk has no length (PR98). The scalex ratio and the head and neck angles do not scale",
    );

    const unknownDir = join(dir, 'unknown');
    // writeParts refuses an unknown tag itself, so the plant is made in the file after a green write.
    writeProposeFixture(unknownDir);
    writeFileSync(join(unknownDir, 'parts.json'), readFileSync(join(unknownDir, 'parts.json'), 'utf8').replace('"full:bottomwear"', '"full:skirt"'));
    const e = refusals(() => readPartSet(unknownDir));
    const cliUnknown = runCli(['propose', '--parts', unknownDir, '--source', join(unknownDir, 'painting.png'), '--out', join(dir, 'out2'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const noFaceDir = join(dir, 'noface');
    writeProposeFixture(noFaceDir, PROPOSE_PARTS.filter((p) => p.name !== 'face'));
    const noFace = refusals(() => propose(readPartSet(noFaceDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR04_AN_UNKNOWN_TAG_AND_A_MISSING_FACE_ARE_REFUSED_BY_NAME',
      e !== null &&
        e.problems.some((p) => p.code === 'PARTS_FROM_KNOWN' && p.object.includes('part "skirt"') && p.detail.includes('"full:skirt"')) &&
        cliUnknown.status === 1 &&
        !existsSync(join(dir, 'out2', 'proposal.json')) &&
        noFace !== null &&
        noFace.problems[0].code === 'PROPOSE_FACE_PRESENT',
      `"full:skirt" -> ${codes(e)} (CLI exit ${cliUnknown.status}, proposal.json ${existsSync(join(dir, 'out2', 'proposal.json')) ? 'WRITTEN' : 'not written'}); no face part -> ${codes(noFace)}`,
      'a role is read from the tag, so a tag the vocabulary does not hold is refused rather than mapped to a near one; the reference crashed with an IndexError on a missing face',
    );

    // Compare: the config's head moved by (3, 4) -> exactly 5.0 px; everything else 0.0.
    const moved = prop.bones.map((b) => ('name' in b && b.name === 'head' ? { ...b, at: [b.at[0] + 3, b.at[1] + 4] as [number, number] } : b));
    const lines = compareLines(compare(prop.bones, moved));
    say(
      'PR05_COMPARE_PRINTS_EACH_SHARED_BONE_S_DISTANCE_IN_THE_REFERENCE_FORMAT',
      lines.includes('  head            5.0 px') && lines.includes('  hip             0.0 px') && lines.includes('matched 19 bones: median 0.0 px, mean 0.3, p90 0.0, max 5.0; <=10 px 19, <=25 px 19'),
      lines.filter((l) => l.startsWith('  head') || l.startsWith('matched')).join(' | '),
      'the head moved (3, 4) is a 3-4-5 triangle; 19 origins (4 single bones + 5 chains of 3 links), one of them 5 px off: mean 5/19 = 0.263 -> "0.3"; p90 by numpy\'s linear rule sits at index 19*0.9 + 0.1 - 1 = 16.2, between two zeros',
    );

    const inside = proposeHeadBox(headRun(100, [['face', 40, 40, 20, 20]]), { w: 100, h: 100 });
    const leaving = proposeHeadBox(headRun(100, [['face', 40, 0, 20, 20]]), { w: 100, h: 100 });
    const tooBig = refusals(() => proposeHeadBox(headRun(100, [['face', 4, 4, 92, 92]]), { w: 100, h: 100 }));
    const faceless = refusals(() => proposeHeadBox(headRun(100, [['front hair', 40, 40, 20, 20]]), { w: 100, h: 100 }));
    // The face 40..59 x 40..59: size = 19*1.12 = 21.28 about (49.5, 49.5): edges round(38.86) = 39, round(60.14) = 60 -> [39, 39, 60, 60].
    // At y 0..19 the same box is [39, -1, 60, 20]: one pixel above the canvas, so it moves down 1 at the same size.
    // A 92 px face spans 91 px: 91*1.12 = 101.92, so its box is 102 px and no 100 px canvas holds it.
    say(
      'PR06_A_HEAD_BOX_THAT_LEAVES_THE_CANVAS_IS_SHIFTED_INSIDE_AT_THE_SAME_SIZE',
      inside.head_box.join(',') === '39,39,60,60' &&
        inside.shift.join(',') === '0,0' &&
        leaving.unclamped.join(',') === '39,-1,60,20' &&
        leaving.head_box.join(',') === '39,0,60,21' &&
        leaving.shift.join(',') === '0,1' &&
        tooBig?.problems[0].code === 'HEADBOX_FITS_CANVAS' &&
        faceless?.problems[0].code === 'HEADBOX_FACE_PRESENT',
      `inside: [${inside.head_box.join(', ')}] shift ${inside.shift.join(',')}; at the top edge: [${leaving.unclamped.join(', ')}] -> [${leaving.head_box.join(', ')}] shift ${leaving.shift.join(',')}; a box larger than the canvas -> ${codes(tooBig)}; no face -> ${codes(faceless)}`,
      'the reference proposed a box 118 px above the public demo painting and the crop filled that band with black; the control is the same geometry on a 100 px canvas',
    );

    // Issue #78: the full run of a landscape painting is the painting padded top and bottom, and the
    // box comes back through that pad. The same face on a 100-px run, k = 100 / 100 = 1, run box
    // [39, 39, 60, 60] (PR06's): on a 100x60 painting the top pad is floor(40 / 2) = 20, so
    // [39, 19, 60, 40]; on 60x100 the left pad is 20, so [19, 39, 40, 60]; on 100x61 the top pad is
    // floor(39 / 2) = 19, so [39, 20, 60, 41]. A dropped top pad reads the run box as the painting's:
    // [39, 39, 60, 60], which a 100x60 painting holds, so nothing would refuse it.
    const faceRun = headRun(100, [['face', 40, 40, 20, 20]]);
    const wideBox = proposeHeadBox(faceRun, { w: 100, h: 60 });
    const tallBox = proposeHeadBox(faceRun, { w: 60, h: 100 });
    const oddBox = proposeHeadBox(faceRun, { w: 100, h: 61 });
    const unpadded = proposeHeadBox(faceRun, { w: 100, h: 100 });
    say(
      'PR42_A_LANDSCAPE_PAINTING_S_HEAD_BOX_COMES_BACK_THROUGH_THE_TOP_PAD',
      wideBox.head_box.join(',') === '39,19,60,40' &&
        wideBox.shift.join(',') === '0,0' &&
        tallBox.head_box.join(',') === '19,39,40,60' &&
        oddBox.head_box.join(',') === '39,20,60,41' &&
        unpadded.head_box.join(',') !== wideBox.head_box.join(','),
      `100x60: [${wideBox.head_box.join(', ')}] shift ${wideBox.shift.join(',')}; 60x100: [${tallBox.head_box.join(', ')}]; 100x61: [${oddBox.head_box.join(', ')}]; the run box read with no pad: [${unpadded.head_box.join(', ')}]`,
      'the head run is fed the painting cropped at this box, so a box one pad too low cuts the chin and the shoulders instead of the head, and the crop is in the painting so nothing refuses it',
    );

    // What is still impossible: a painting whose SHORT side cannot hold the box at its size. A 20-px-tall
    // landscape painting under the same face: edge 21 > 20. And a box that leaves the top of a landscape
    // painting is held inside: the face at run y 18..37 -> run edges round(38.86) = 39, round(16.86) = 17,
    // so [39, 17 - 20, 60, 38 - 20] = [39, -3, 60, 18], shifted down 3 to [39, 0, 60, 21].
    const flat = refusals(() => proposeHeadBox(faceRun, { w: 100, h: 20 }));
    const highFace = proposeHeadBox(headRun(100, [['face', 40, 18, 20, 20]]), { w: 100, h: 60 });
    const flatLine = flat?.problems.find((p) => p.code === 'HEADBOX_FITS_CANVAS');
    say(
      'PR43_A_LANDSCAPE_PAINTING_TOO_SHORT_FOR_THE_BOX_IS_REFUSED_AND_ONE_LEAVING_ITS_TOP_IS_HELD_INSIDE',
      flat?.problems.length === 1 &&
        flatLine !== undefined &&
        flatLine.detail.includes('is 21x21 source px') &&
        flatLine.detail.includes('the 100x20 painting cannot hold it') &&
        highFace.unclamped.join(',') === '39,-3,60,18' &&
        highFace.head_box.join(',') === '39,0,60,21' &&
        highFace.shift.join(',') === '0,3',
      `100x20 -> ${codes(flat)}: ${flatLine?.detail ?? 'nothing'}; a face high on a 100x60 painting: [${highFace.unclamped.join(', ')}] -> [${highFace.head_box.join(', ')}] shift ${highFace.shift.join(',')}`,
      'HEADBOX_CANVAS_PORTRAIT is gone because a landscape painting is mapped back now; what stays impossible is a box larger than the painting\'s shorter side, whichever side that is',
    );

    const wideRunDir = join(dir, 'wide-full');
    writeRun(wideRunDir, [{ name: 'face', depth: 0.5, rects: [{ x0: 40, y0: 40, x1: 60, y1: 60, colour: C }] }], 100);
    const wideCli = runCli(['propose', '--head-box', '--full', wideRunDir, '--canvas', '100x60']);
    const wideJson = wideCli.out.split('\n').filter((ln) => ln.trim() !== '').pop() ?? '';
    say(
      'PR44_PROPOSE_HEAD_BOX_TAKES_A_LANDSCAPE_CANVAS',
      wideCli.status === 0 && wideJson === '{"head_box":[39,19,60,40]}' && wideCli.out.includes('painting 100x60;') && wideCli.out.includes('inside the painting, no shift'),
      `--canvas 100x60 -> exit ${wideCli.status}, last line ${wideJson}`,
      'the CLI refused a landscape --canvas by HEADBOX_CANVAS_PORTRAIT before issue #78; its answer is the one PR42 derives by hand',
    );

    // Issue #351 item 2: when "back hair" grows the union, without_back_hair is reported and --no-back-hair leaves it out;
    // when "back hair" pushes the box past the canvas, HEADBOX_FITS_CANVAS names the growth and --no-back-hair.
    const withBackHairRun = headRun(100, [
      ['face', 40, 40, 20, 20],
      ['back hair', 20, 20, 60, 60],
    ]);
    const withBack = proposeHeadBox(withBackHairRun, { w: 100, h: 100 });
    const noBack = proposeHeadBox(withBackHairRun, { w: 100, h: 100 }, { backHair: false });
    const overBackHairRun = headRun(100, [
      ['face', 40, 40, 20, 20],
      ['back hair', 4, 4, 92, 92],
    ]);
    const overBack = refusals(() => proposeHeadBox(overBackHairRun, { w: 100, h: 100 }));
    const overNoBack = proposeHeadBox(overBackHairRun, { w: 100, h: 100 }, { backHair: false });
    const backHairDir = join(dir, 'back-hair-full');
    writeRun(
      backHairDir,
      [
        { name: 'face', depth: 0.5, rects: [{ x0: 40, y0: 40, x1: 60, y1: 60, colour: C }] },
        { name: 'back hair', depth: 0.9, rects: [{ x0: 20, y0: 20, x1: 80, y1: 80, colour: C }] },
      ],
      100,
    );
    const backCli = runCli(['propose', '--head-box', '--full', backHairDir, '--canvas', '100x100']);
    const noBackCli = runCli(['propose', '--head-box', '--full', backHairDir, '--canvas', '100x100', '--no-back-hair']);
    const noBackJson = noBackCli.out.split('\n').filter((ln) => ln.trim() !== '').pop() ?? '';
    say(
      'PR45_PROPOSE_HEAD_BOX_NAMES_BACK_HAIR_CONTRIBUTION_AND_HONOURS_NO_BACK_HAIR',
      withBack.head_box.join(',') === '16,9,83,76' &&
        withBack.without_back_hair?.head_box?.join(',') === '39,39,60,60' &&
        noBack.head_box.join(',') === '39,39,60,60' &&
        noBack.without_back_hair === undefined &&
        overBack?.problems[0].code === 'HEADBOX_FITS_CANVAS' &&
        overBack.problems[0].detail.includes('("back hair" grew the side from 21 to 101 px; without it, [39, 39, 60, 60] (21x21) fits — pass --no-back-hair)') &&
        overNoBack.head_box.join(',') === '39,39,60,60' &&
        backCli.status === 0 &&
        backCli.out.includes('back hair: without "back hair" the box is [39, 39, 60, 60], 21x21 ("back hair" adds 46 px to the side, 90% of the box\'s area; pass --no-back-hair to leave it out)') &&
        noBackCli.status === 0 &&
        noBackJson === '{"head_box":[39,39,60,60]}',
      `with back hair: [${withBack.head_box.join(', ')}] (without: [${withBack.without_back_hair?.head_box?.join(', ') ?? ''}]); --no-back-hair: ${noBackJson}; 92x92 back hair -> ${overBack?.problems[0].detail ?? 'none'}`,
      'issue #351: waist-length back hair in HEAD_TAGS can double the head crop or push it past the canvas; proposeHeadBox reports the box without "back hair" whenever it grows the union, names it in HEADBOX_FITS_CANVAS, and drops it under --no-back-hair',
    );

    const cliOut = join(dir, 'cli');
    const cli = runCli(['propose', '--parts', dir, '--source', join(dir, 'painting.png'), '--out', cliOut, '--compare', cfgClean, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const written = existsSync(join(cliOut, 'proposal.json')) ? readFileSync(join(cliOut, 'proposal.json'), 'utf8') : '';
    const overlay = existsSync(join(cliOut, 'render', 'landmarks.png')) ? decodePngBytes(new Uint8Array(readFileSync(join(cliOut, 'render', 'landmarks.png'))), 'landmarks.png') : null;
    const head = existsSync(join(cliOut, 'render', 'landmarks_head.png')) ? decodePngBytes(new Uint8Array(readFileSync(join(cliOut, 'render', 'landmarks_head.png'))), 'landmarks_head.png') : null;
    say(
      'PR07_THE_CLI_WRITES_THE_PROPOSAL_AND_BOTH_OVERLAYS_AND_PRINTS_THE_COMPARISON',
      cli.status === 0 && written === bytes && overlay?.width === PROPOSE_RIG.w && overlay.height === PROPOSE_RIG.h && head?.width === 600 && head.height === 640 && cli.out.includes('matched 19 bones: median 0.0 px'),
      `exit ${cli.status}; proposal.json ${written === bytes ? 'is' : 'is NOT'} the serialised proposal; landmarks.png ${overlay === null ? 'absent' : `${overlay.width}x${overlay.height}`}, landmarks_head.png ${head === null ? 'absent' : `${head.width}x${head.height}`}`,
      'the overlay is the rig size and the head crop is 300x320 rig px at 2x, as the reference draws them; the proposal file is the same bytes the function serialises',
    );

    // ---- issues #22 and #23: the long robe (fixtures/propose.ts LONG_ROBE_PARTS), hand-derived there:
    //   figure y 40..389 -> 0.25 of it is y 127.25; the robe's top 95 + 0.14*50 = 102 is above it, so the hip comes from the waist.
    //   shoulder band y 96..146: 80 px (60..139) from y 96; waist band y 96..214 (the figure's middle, 214.5): the belt, 51 px at y 170,
    //   51 <= 0.8*80 = 64 -> waist; x (75 + 125)/2 = 100; hip y 170 + 7 = 177; chest 96 + 0.5*(177 - 96) = 136.5 -> 136 (to even).
    //   hands 88,160 24x24: one 576 px blob, 24 <= 0.5*80 = 40 wide, centre 100 on the axis -> clasped, a region on hip.
    // The reference rule on the same parts: hip [100, 102], chest [100, 99] (three px apart, at the collar), and two sleeve chains on the
    // 24 px blob starting on one point [100, 99] — four LINT lines (measured with the two departures switched off).
    const robeDir = join(dir, 'robe');
    writeProposeFixture(robeDir, LONG_ROBE_PARTS, LONG_ROBE_RIG);
    const RP = readPartSet(robeDir);
    const robe = propose(RP, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const robeLint = lint(RP, robe).findings.map(lintLine);
    const robeNames = robe.bones.map((b) => ('name' in b ? b.name : b.chain));
    const waistNote = 'hip from the waist: silhouette narrowest at y=170 (width 51 px, shoulders 80 px at y=96), hip 0.14 face heights below it';
    const topNote = robe.notes.find((n) => n.startsWith('hip: robe (full:bottomwear) starts at y=95'));
    say(
      'PR08_A_ROBE_TAGGED_BOTTOMWEAR_FROM_THE_COLLAR_TAKES_ITS_HIP_FROM_THE_WAIST_BELOW_THE_CHEST',
      boneAt(robe.bones, 'hip') === '[100,177]' &&
        boneAt(robe.bones, 'chest') === '[100,136]' &&
        robe.notes.includes(waistNote) &&
        topNote !== undefined &&
        topNote.includes('above 0.25 of the figure height (y=127, figure y 40..389)') &&
        robeLint.length === 0 &&
        boneAt(robe.bones, 'skirt_c') === '[[100,197],[100,250],[100,303]]->[100,356]',
      `hip ${boneAt(robe.bones, 'hip')} (want [100,177]), chest ${boneAt(robe.bones, 'chest')} (want [100,136]), skirt_c ${boneAt(robe.bones, 'skirt_c')}; notes: ${robe.notes.filter((n) => n.startsWith('hip')).join(' | ')}; ${robeLint.length} LINT line(s)${robeLint.length > 0 ? `: ${robeLint.join(' | ')}` : ''}`,
      "issue #22: a long under-robe tagged bottomwear starts at the collar, and the reference put the hip 0.14 face heights below that edge — three px under the chest at the collar, with breath and skirt sway hanging from the shoulders and no line saying so",
    );

    // Issue #262: a skirt whose art starts below the chest bone hangs from the waist — no chest segment, so the breath
    // does not carry its root. The fixture's skirt starts at y 150, 23.5 px under chest's 126.5; the draft before #262
    // gave it ['chest', [100, 96], [100, 137]] (chest - 30 down to hip - 20), which pulled its top rows by chest. The
    // robe above starts at y 95, over chest's 136: its art is on the chest and keeps the segment.
    const linksOf = (q: Proposal, segments: readonly (string | [string, [number, number], [number, number]])[]): Array<{ bone: string; a: [number, number]; b: [number, number] }> =>
      segments.flatMap((sg) => {
        if (typeof sg !== 'string') return [{ bone: sg[0], a: sg[1], b: sg[2] }];
        const c = q.bones.find((b) => 'chain' in b && b.chain === sg);
        if (c === undefined || !('chain' in c)) return [];
        const pts = [...c.points, c.tip];
        return c.points.map((pt, k) => ({ bone: `${sg}${k}`, a: pt, b: pts[k + 1] }));
      });
    const skirtNow = prop.meshes.skirt?.segments ?? [];
    const skirtOld: Array<string | [string, [number, number], [number, number]]> = [['chest', [100, 96], [100, 137]], ...skirtNow];
    // The chest's largest weight over the skirt's top rows (y 150..157, x 60..139), the waistband the breath carried.
    const chestOnTop = (segments: readonly (string | [string, [number, number], [number, number]])[]): number => {
      let most = 0;
      for (let y = 150; y < 158; y++) for (let x = 60; x < 140; x++) for (const w of influences([x, y], linksOf(prop, segments), (prop.meshes.skirt as { r?: number } | undefined)?.r ?? 0)) if (w.bone === 'chest') most = Math.max(most, w.weight);
      return most;
    };
    const hangNote = prop.notes.find((n) => n.startsWith('skirt (full:bottomwear): its art starts '));
    const robeSegs = JSON.stringify((robe.meshes.robe?.segments ?? []).filter((sg) => typeof sg !== 'string').map((sg) => sg[0]));
    say(
      'PR96_A_SKIRT_BELOW_THE_CHEST_HANGS_FROM_THE_HIP_AND_A_ROBE_OVER_THE_CHEST_KEEPS_THE_CHEST',
      !skirtNow.some((sg) => typeof sg !== 'string' && sg[0] === 'chest') &&
        chestOnTop(skirtNow) === 0 &&
        chestOnTop(skirtOld) >= MIN_WEIGHT &&
        hangNote === 'skirt (full:bottomwear): its art starts 23.5 px below chest\'s origin, so it hangs from the waist — its mesh takes the hip line and its skirt chains, no chest segment, and the breath does not carry its root' &&
        robeSegs === '["chest","hip"]' &&
        !robe.notes.some((n) => n.startsWith('robe (full:bottomwear): its art starts ')),
      `skirt segments ${JSON.stringify(skirtNow)}: chest's largest weight on rows 150..157 ${chestOnTop(skirtNow)}; the draft before #262 (chest - 30 to hip - 20 first): ${chestOnTop(skirtOld)} (floor ${MIN_WEIGHT}); note ${JSON.stringify(hangNote ?? null)}; the robe from the collar keeps ${robeSegs}`,
      'issue #262: on scarf the chest segment ending 5 px over the skirt gave the waistband chest weight, so the 2.5 % breath moved the root 0.492 rig px against a 0.148 hem (TIP_OVER_ROOT 0.300); a skirt hangs from the waist, and only a bottomwear whose art is on the chest is pulled by it',
    );

    // No waist: the same robe as one 80 px column (60,95 80x265). Every torso row is the shoulders' 80 px, none reaches 64 ->
    // hip 40 + 0.32*349 = 151.68 -> 152 on the axis; chest 96 + 0.5*(151.68 - 96) = 123.84 -> 124.
    const straightDir = join(dir, 'straight');
    writeProposeFixture(
      straightDir,
      LONG_ROBE_PARTS.map((p) => (p.name === 'robe' ? { ...p, x: 60, w: 80, rects: undefined } : p)),
      LONG_ROBE_RIG,
    );
    const SP = readPartSet(straightDir);
    const straight = propose(SP, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const fallback = straight.notes.find((n) => n.startsWith('hip from 0.32 of figure height (no waist found: the silhouette never narrows to 0.8 of the shoulders (80 px at y=96)'));
    say(
      'PR09_A_ROBE_WITH_NO_WAIST_TAKES_ITS_HIP_FROM_A_STATED_PROPORTION_AND_SAYS_SO',
      boneAt(straight.bones, 'hip') === '[100,152]' && boneAt(straight.bones, 'chest') === '[100,124]' && fallback !== undefined && lint(SP, straight).findings.length === 0,
      `hip ${boneAt(straight.bones, 'hip')} (want [100,152]), chest ${boneAt(straight.bones, 'chest')} (want [100,124]); note: ${fallback ?? `ABSENT (notes: ${straight.notes.join(' | ')})`}`,
      'a waist that is not there is not measured: the fallback is the proportion the reference already uses without bottomwear, and the note names why the waist rule found nothing',
    );

    // Two planted configs on the robe: hip [100,140] under chest [100,150] (below 127.25, so only the chest line), and hip [100,120]
    // with chest [100,110] (below the chest, above the figure line: only the height line). Both exit 1 from --from-config.
    const plantHip = (hipAt: [number, number], chestAt: [number, number]): Record<string, unknown> => {
      const c = proposalConfig(LONG_ROBE_PARTS, robe) as { bones: BoneEntry[] } & Record<string, unknown>;
      c.bones = robe.bones.map((b) => ('name' in b && b.name === 'hip' ? { ...b, at: hipAt } : 'name' in b && b.name === 'chest' ? { ...b, at: chestAt } : b));
      return c;
    };
    const aboveChest = plantHip([100, 140], [100, 150]);
    const tooHigh = plantHip([100, 120], [100, 110]);
    const lintOf = (c: Record<string, unknown>): string[] =>
      lint(RP, { bones: (c as { bones: BoneEntry[] }).bones, meshes: robe.meshes })
        .findings.filter((f) => f.kind !== 'off-art')
        .map(lintLine);
    const wantChest = 'LINT hip at [100, 140] is not below chest at [100, 150]: the hip must have the larger y, or breathing and the skirt hang from the shoulders';
    const wantHigh = 'LINT hip at [100, 120] is above 0.25 of the figure height (figure y 40..389, so hip y must be at least 127.2): a hip at the shoulders';
    const cfgRobe = join(dir, 'robe.json');
    const cfgAbove = join(dir, 'robe-above.json');
    const cfgHigh = join(dir, 'robe-high.json');
    writeFileSync(cfgRobe, JSON.stringify(proposalConfig(LONG_ROBE_PARTS, robe)));
    writeFileSync(cfgAbove, JSON.stringify(aboveChest));
    writeFileSync(cfgHigh, JSON.stringify(tooHigh));
    const robeOut = join(dir, 'robe-out');
    const cliRobe = runCli(['propose', '--parts', robeDir, '--source', join(robeDir, 'painting.png'), '--out', robeOut, '--from-config', cfgRobe]);
    const cliAbove = runCli(['propose', '--parts', robeDir, '--source', join(robeDir, 'painting.png'), '--out', robeOut, '--from-config', cfgAbove]);
    const cliHigh = runCli(['propose', '--parts', robeDir, '--source', join(robeDir, 'painting.png'), '--out', robeOut, '--from-config', cfgHigh]);
    const printedOf = (r: { out: string }): string[] => r.out.split('\n').filter((l) => l.startsWith('LINT hip'));
    say(
      'PR10_A_HIP_NOT_BELOW_THE_CHEST_OR_ABOVE_A_QUARTER_OF_THE_FIGURE_IS_A_LINT_LINE',
      lintOf(aboveChest).join('|') === wantChest &&
        lintOf(tooHigh).join('|') === wantHigh &&
        cliRobe.status === 0 &&
        cliAbove.status === 1 &&
        cliHigh.status === 1 &&
        printedOf(cliAbove).join('|') === wantChest &&
        printedOf(cliHigh).join('|') === wantHigh,
      `hip under chest -> ${lintOf(aboveChest).join(' | ') || 'no line'}; hip at y 120 -> ${lintOf(tooHigh).join(' | ') || 'no line'}; --from-config exits ${cliRobe.status} on the proposal, ${cliAbove.status} and ${cliHigh.status} planted`,
      "issue #22: no LINT line or note flagged a hip at shoulder height, and a mesh lint cannot see it — every chain link was on its art. The two lines are separate because a proposal's chest is half-way to the neck, so a hip at the collar is still below its chest (the issue's hip y 270 under chest y 259): only the height line catches that case",
    );
    runHipPlacementCases(dir, say, dependencies);

    // Clasped hands vs the three shapes that must keep the sleeve rule: the same hands moved off the axis (20,160: centre 32,
    // 68 px from the axis, over 0.25*80 = 20), widened to 50 px at the axis (75,160 50x24: over 0.5*80 = 40), and PR01's two blobs.
    const handsCase = (name: string, hands: Partial<ProposeFixturePart>): Proposal => {
      const d = join(dir, name);
      writeProposeFixture(
        d,
        LONG_ROBE_PARTS.map((p) => (p.name === 'hands' ? { ...p, ...hands } : p)),
        LONG_ROBE_RIG,
      );
      return propose(readPartSet(d), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    };
    const offAxis = handsCase('offaxis', { x: 20 });
    const wide = handsCase('wide', { x: 75, w: 50 });
    const sleeveChains = (p: Proposal): string[] => p.bones.filter((b) => 'chain' in b && b.chain.startsWith('sleeve_')).map((b) => ('chain' in b ? b.chain : ''));
    const claspedNote = robe.notes.find((n) => n.startsWith('handwear is one blob (hands) 24x24 px centred at x=100: at most 0.5 of the shoulder width (80 px at y=96)'));
    say(
      'PR11_ONE_NARROW_BLOB_AT_THE_AXIS_IS_CLASPED_HANDS_A_REGION_WITH_NO_SLEEVE_CHAINS',
      robe.regions.hands === 'hip' &&
        !('hands' in robe.meshes) &&
        sleeveChains(robe).length === 0 &&
        claspedNote !== undefined &&
        robeNames.join(',') === 'hip,chest,neck,head,skirt_r,skirt_c,skirt_l' &&
        sleeveChains(offAxis).join(',') === 'sleeve_r,sleeve_l' &&
        'hands' in offAxis.meshes &&
        sleeveChains(wide).join(',') === 'sleeve_r,sleeve_l' &&
        'hands' in wide.meshes &&
        sleeveChains(prop).join(',') === 'sleeve_r,sleeve_l' &&
        prop.notes.includes('handwear is two blobs: one sleeve chain per mesh, and nothing on chest'),
      `clasped: region ${robe.regions.hands ?? 'none'}, sleeve chains [${sleeveChains(robe).join(', ')}], note ${claspedNote === undefined ? 'ABSENT' : 'present'}; off the axis: [${sleeveChains(offAxis).join(', ')}]; 50 px wide: [${sleeveChains(wide).join(', ')}]; two blobs (PR01): [${sleeveChains(prop).join(', ')}]`,
      'issue #23: hands clasped in front of the waist are one small blob at the midline, and the one-blob rule read it as both sleeves — two chains on one vertical line, six LINT lines once pasted. Two sleeves hanging from the shoulders are at least as wide as them, so a blob half as wide cannot be both',
    );

    runStrandCases(dir, say, dependencies);
    runBlinkCases(dir, say, dependencies);
    runFacelessCases(dir, say, dependencies);
    runCutPieceCases(dir, say, dependencies);
    runKeypointPoseCases(dir, say, dependencies);
    runBasisFixtureCases(dir, say, dependencies);

    // issue #26: the eye parts of fixtures/propose.ts, once with a clear gap between crease and lash line and once without.
    const eyed = join(dir, 'eyes');
    writeProposeFixture(eyed, [...PROPOSE_PARTS, ...eyeParts(true)]);
    const withGap = propose(readPartSet(eyed), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const shut = join(dir, 'eyes-shut');
    writeProposeFixture(shut, [...PROPOSE_PARTS, ...eyeParts(false)]);
    const noGap = propose(readPartSet(shut), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const plain = propose(readPartSet(dir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const lashNotes = (p: Proposal): string[] => p.notes.filter((n) => n.startsWith('lash_'));
    const gapNote = lashNotes(withGap);
    const noGapNote = lashNotes(noGap);
    const loadsWithStill = refusals(() => parseConfig(proposalConfig([...PROPOSE_PARTS, ...eyeParts(true)], withGap)));
    say(
      'PR16_A_LASH_FAR_ABOVE_ITS_EYEWHITE_IS_NOTED_AND_SPLIT_AT_A_CLEAR_ROW_AND_A_NORMAL_ONE_IS_NOT',
      JSON.stringify(withGap.motion.blink?.still) === '{"lash_a":{"row":55,"bone":"head"}}' &&
        gapNote.length === 1 &&
        gapNote[0].includes('reaches 8 px above white_a\'s top, 80 % of its 10 px height (noted above 35 %)') &&
        gapNote[0].includes('is 1.67x the height of lash_b, 6 px (noted above 1.20x)') &&
        gapNote[0].includes('rows above 55') &&
        noGap.motion.blink !== undefined &&
        noGap.motion.blink.still === undefined &&
        noGapNote.length === 1 &&
        noGapNote[0].includes('no row between its top and the lid is clear') &&
        plain.motion.blink?.still === undefined &&
        lashNotes(plain).length === 0 &&
        loadsWithStill === null,
      `with a clear gap: still ${JSON.stringify(withGap.motion.blink?.still)}, note "${gapNote.join(' | ')}"; without one: still ${JSON.stringify(noGap.motion.blink?.still ?? null)}, ${noGapNote.length} note(s); lash_b (33 %, 0.6x): ${gapNote.some((n) => n.startsWith('lash_b')) ? 'NOTED' : 'not noted'}; the proposal with its still loads: ${codes(loadsWithStill)}`,
      'every figure derived in fixtures/propose.ts: 80 % is over the 35 % bar and 1.67x over 1.2x, 33 % and 0.6x are under both; the cut is proposed only on a row the rig stage accepts (RIG_STILL_ROW_CLEAR), and the bars sit above both public examples (17-26 %, 1.00-1.04x)',
    );


    // A painting patch (issue #28) named like a tag: no rule may read it by
    // that name, and the proposal must still load with it as a region.
    const patched = join(dir, 'patched');
    writeProposeFixture(patched, [...PROPOSE_PARTS, { name: 'bottomwear', from: 'painting:bottomwear', x: 60, y: 250, w: 80, h: 10, colour: [70, 110, 200] }]);
    const PP = readPartSet(patched);
    const pprop = propose(PP, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const pLoad = refusals(() => checkProposal(PP, pprop));
    const same = JSON.stringify(pprop.bones) === JSON.stringify(prop.bones) && JSON.stringify(pprop.meshes) === JSON.stringify(prop.meshes) && JSON.stringify(pprop.motion) === JSON.stringify(prop.motion);
    const pNote = pprop.notes.find((n) => n.startsWith('bottomwear (painting:bottomwear)')) ?? '';
    say(
      'PR17_A_PAINTING_PATCH_IS_A_REGION_NO_TAG_RULE_READS_AND_THE_PROPOSAL_STILL_LOADS',
      same && pprop.regions.bottomwear === 'hip' && !('bottomwear' in pprop.meshes) && pNote.includes('config.regions.bottomwear is the bone it rides') && pLoad === null,
      `bones, meshes and motion ${same ? 'identical to' : 'DIFFER from'} the unpatched proposal; regions.bottomwear = ${pprop.regions.bottomwear}; note "${pNote}"; the proposal ${pLoad === null ? 'loads' : `is refused: ${codes(pLoad)}`}`,
      'a patch has no See-through tag, so a patch named "bottomwear" must not become a skirt; its centre (y 255) is below the hip (157), so the trunk rule puts it on hip, and the loader then holds it to a patch\'s rule (a region, never a mesh)',
    );

    // Issue #251: the turn control's draft. By hand on PROPOSE_PARTS with these depths (fixtures/propose.ts boxes, all
    // opaque): skirt 80x100 = 8000 px at 0.75, sleeve_a 20x60 = 1200 px at 0.5, sleeve_b 1200 px at 0.875, face 40x50 =
    // 2000 px at 0.25. Pivot = (8000 * 0.75 + 1200 * 0.5 + 1200 * 0.875 + 2000 * 0.25) / 12400 = 8150 / 12400 =
    // 0.6572580645 -> 0.657258. Nearest: face at 0.25, so the denominator is 0.407258 and the fractions are skirt
    // -0.092742 / 0.407258 = -0.227723, sleeve_a 0.386139, sleeve_b -0.534654, face 1.
    const TURN_DEPTHS: Array<[string, string, number]> = [
      ['full', 'bottomwear', 0.75],
      ['full', 'handwear-r', 0.5],
      ['full', 'handwear-l', 0.875],
      ['head', 'face', 0.25],
    ];
    const depthRun = (run: 'full' | 'head', skip: string | null = null, depth: number | null | undefined = undefined): LayerSet => ({
      form: 'wrapper',
      hidden: [],
      source: `fixture ${run} layers.json`,
      canvas: { w: 1, h: 1 },
      layers: TURN_DEPTHS.filter(([r, tag]) => r === run && tag !== skip).map(([, tag, d], i) => ({ name: tag, tag: readTag(tag) as TagReading, file: null, pixels: newRaster(1, 1), left: 0, top: 0, right: 1, bottom: 1, depth: depth === undefined ? d : depth, drawOrder: i, opaquePx: 1 })),
    });
    const tdir = join(dir, 'turn');
    writeProposeFixture(tdir);
    const TP = readPartSet(tdir);
    const tprop = propose(TP, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const draft = draftTurn(TP, { full: depthRun('full'), head: depthRun('head') });
    {
      const full = depthRun('full');
      const head = depthRun('head');
      const sparse = depthRun('full');
      delete sparse.layers[0];
      const duplicate = depthRun('full');
      duplicate.layers.push({ ...full.layers[0], depth: 0.125 });
      const cases: Array<[Parameters<typeof draftTurn>[1], string]> = [
        [Object.create({ full }), 'full'],
        [{ full: sparse, head }, 'full.layers[0]'],
        [{ full: duplicate, head }, 'full.layers[3]'],
        [{ full: depthRun('full', null, Number.MAX_VALUE), head }, 'turn.pivot'],
      ];
      for (const value of [NaN, Infinity, -Infinity, '1' as unknown as number]) {
        cases.push([{ full: depthRun('full', null, value), head }, 'full.layers[0].depth']);
      }
      const missed = cases.filter(([runs, object]) =>
        !refusals(() => draftTurn(TP, runs))?.problems.some(p => p.code === 'PROPOSE_TURN_INPUT' && p.object === object));
      say('PR1823_DIRECT_TURN_DEPTHS', draft.turn?.pivot === 0.657258 && missed.length === 0,
        `${missed.length} missed of ${cases.length}`, 'One explicit depth per tag must yield a finite area-weighted pivot.');
    }
    const turned = withTurn(tprop, draft);
    const tNote = draft.notes.find((n) => n.startsWith('turn: control')) ?? '';
    const tLoad = refusals(() => checkProposal(TP, turned));
    say(
      'PR93_THE_DRAFTED_TURN_HOLDS_EACH_PARTS_DEPTH_THE_AREA_WEIGHTED_PIVOT_AND_THE_HAND_FRACTIONS_AND_LOADS',
      JSON.stringify(draft.turn) === JSON.stringify({ pivot: 0.657258, depths: { skirt: 0.75, sleeve_a: 0.5, sleeve_b: 0.875, face: 0.25 } }) &&
        tNote.includes('Pivot depth 0.657258') &&
        JSON.stringify(draft.notes.slice(-TURN_DEPTH_CAVEAT.length)) === JSON.stringify(TURN_DEPTH_CAVEAT) &&
        tNote.includes('skirt -0.227723 (depth 0.75), sleeve_a 0.386139 (depth 0.5), sleeve_b -0.534654 (depth 0.875), face 1 (depth 0.25)') &&
        JSON.stringify(Object.keys(turned)) === JSON.stringify(['bones', 'meshes', 'regions', ...(tprop.motion_seams === undefined ? [] : ['motion_seams']), 'motion', 'turn', 'proposed_rig_scale', 'notes']) &&
        serializeProposal(withTurn(tprop, { turn: null, notes: [] })) === serializeProposal(tprop) &&
        tLoad === null,
      `turn ${JSON.stringify(draft.turn)}; note "${tNote}"; keys ${Object.keys(turned).join(', ')}; the proposal with it ${tLoad === null ? 'loads' : `is refused: ${codes(tLoad)}`}`,
      "issue #251: the pivot is the opaque_px-weighted mean depth, the one depth at which the painted pixels' centroid does not slide under the dial, and each fraction is (pivot − depth) / (pivot − nearest) — stated in the proposal beside the depth it came from, every figure here derived by hand",
    );

    // What a depth cannot be read for, refused by name and all at once; a patch, noted and not carried; one depth, no turn.
    const noHead = refusals(() => draftTurn(TP, { full: depthRun('full') }));
    const both = refusals(() => draftTurn(TP, { full: depthRun('full', 'handwear-l'), head: depthRun('head', null, null) }));
    const pdir = join(dir, 'turn-patched');
    writeProposeFixture(pdir, [...PROPOSE_PARTS, { name: 'mole', from: 'painting:mole', x: 60, y: 250, w: 4, h: 4, colour: [90, 60, 40] }]);
    const patchDraft = draftTurn(readPartSet(pdir), { full: depthRun('full'), head: depthRun('head') });
    const flatDraft = draftTurn(TP, { full: depthRun('full', null, 0.5), head: depthRun('head', null, 0.5) });
    say(
      'PR94_A_DEPTH_THAT_CANNOT_BE_READ_IS_REFUSED_BY_NAME_A_PATCH_IS_NOTED_AND_NOT_CARRIED_AND_ONE_DEPTH_DRAFTS_NO_TURN',
      noHead?.problems.length === 1 &&
        noHead.problems[0].code === 'PROPOSE_TURN_RUN_GIVEN' &&
        noHead.problems[0].object === 'the head run' &&
        noHead.problems[0].detail.startsWith('part(s) "face" came from it') &&
        both?.problems.map((q) => `${q.code} ${q.object}`).join(' | ') === 'PROPOSE_TURN_LAYER_PRESENT part "sleeve_b" (full:handwear-l) | PROPOSE_TURN_DEPTH_PRESENT part "face" (head:face)' &&
        patchDraft.turn !== null &&
        !('mole' in patchDraft.turn.depths) &&
        patchDraft.notes[0] === 'turn: painting patch(es) "mole" carry no See-through depth and are not carried — each moves only as its bone does, as the pivot depth does; a value in config.turn.depths carries one' &&
        flatDraft.turn === null &&
        flatDraft.notes.at(-1) === 'turn: every carried part lies at depth 0.5, so none is nearer than the pivot and no turn control is drafted',
      `no head run -> ${noHead?.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') ?? 'accepted'}; handwear-l missing and a depthless head run -> ${both?.problems.map((q) => `${q.code} ${q.object}`).join(' | ') ?? 'accepted'}; a painting patch -> depths ${JSON.stringify(Object.keys(patchDraft.turn?.depths ?? {}))}, "${patchDraft.notes[0] ?? ''}"; every part at 0.5 -> turn ${JSON.stringify(flatDraft.turn)}, "${flatDraft.notes.at(-1) ?? ''}"`,
      "issue #251: a depth is read off See-through's layer or not at all — never guessed for a part whose run, layer or depth is missing — and a patch, which no layer made, is said to stay rather than given a depth",
    );

    // PR121 — issue #359: runs that carry no depth at all — every part's layer null, as a PSD's or an export of one —
    // are skipped by name: no turn, no refusal, one note starting "turn: SKIP" that names the runs. A mix (PR94's
    // depthless head run beside a full run with depths) is still refused part by part.
    const psdRun = (run: 'full' | 'head'): LayerSet => ({ ...depthRun(run, null, null), form: 'psd', source: `fixture ${run}.psd` });
    const skipped = draftTurn(TP, { full: psdRun('full'), head: psdRun('head') });
    const mixedTurn = refusals(() => draftTurn(TP, { full: depthRun('full'), head: depthRun('head', null, null) }));
    say(
      'PR121_RUNS_WITH_NO_DEPTH_ON_ANY_PART_SKIP_THE_TURN_BY_NAME_AND_A_MIX_IS_STILL_REFUSED',
      skipped.turn === null &&
        skipped.notes.length === 1 &&
        skipped.notes[0].startsWith('turn: SKIP — fixture full.psd, fixture head.psd carry no depth_median (a PSD carries none), so no turn control is drafted from 4 part(s)') &&
        mixedTurn?.problems.map((q) => `${q.code} ${q.object}`).join(' | ') === 'PROPOSE_TURN_DEPTH_PRESENT part "face" (head:face)',
      `two PSD runs -> turn ${JSON.stringify(skipped.turn)}, "${skipped.notes[0] ?? ''}"; full with depths, head without -> ${mixedTurn?.problems.map((q) => `${q.code} ${q.object}`).join(' | ') ?? 'accepted'}`,
      'issue #359: a depth-reading check over an input that carries none reports SKIP and names the source — it never passes, and it never refuses an artist\'s file for lacking what no artist\'s file has',
    );

    // The CLI: without --full/--head the proposal is the one written before the flags existed; with them it carries
    // the turn draftTurn writes, from wrapper runs on disk; --from-config refuses them.
    const wrap = (sub: string, run: 'full' | 'head'): string => {
      const d = join(tdir, 'runs', sub);
      writeWrapperFixture(
        d,
        TURN_DEPTHS.filter(([r]) => r === run).map(([, tag, depth]) => ({ name: tag, left: 0, top: 0, width: 2, height: 2, depth, colour: [100, 100, 100] as [number, number, number], painted: 4, layout: 'by-tag' as const })),
      );
      return d;
    };
    const fullDir = wrap('full', 'full');
    const headDir = wrap('head', 'head');
    const painting = join(tdir, 'painting.png');
    const cliPlain = runCli(['propose', '--parts', tdir, '--source', painting, '--out', join(tdir, 'o-plain'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const cliTurn = runCli(['propose', '--parts', tdir, '--source', painting, '--out', join(tdir, 'o-turn'), '--full', fullDir, '--head', headDir, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const cliCfg = runCli(['propose', '--parts', tdir, '--source', painting, '--out', join(tdir, 'o-cfg'), '--from-config', join(tdir, 'none.json'), '--full', fullDir]);
    const read = (sub: string): string => (existsSync(join(tdir, sub, 'proposal.json')) ? readFileSync(join(tdir, sub, 'proposal.json'), 'utf8') : '');
    say(
      'PR95_PROPOSE_DRAFTS_THE_TURN_ONLY_WITH_FULL_OR_HEAD_AND_WITHOUT_THEM_WRITES_WHAT_IT_WROTE_BEFORE',
      cliPlain.status === 0 &&
        read('o-plain') === serializeProposal(tprop) &&
        cliTurn.status === 0 &&
        read('o-turn') === serializeProposal(turned) &&
        cliTurn.out.includes(`note: ${tNote}`) &&
        cliCfg.status === 2 &&
        cliCfg.out.includes('--full and --head draft the turn control while proposing; --from-config proposes nothing'),
      `no flags: exit ${cliPlain.status}, proposal.json ${read('o-plain') === serializeProposal(tprop) ? 'is' : 'is NOT'} propose()'s; --full/--head: exit ${cliTurn.status}, proposal.json ${read('o-turn') === serializeProposal(turned) ? 'is' : 'is NOT'} withTurn(propose(), draftTurn()), the turn note ${cliTurn.out.includes(`note: ${tNote}`) ? 'printed' : 'NOT printed'}; --from-config with --full: exit ${cliCfg.status}`,
      'issue #251: the depths live in the See-through runs, which propose did not read before; the flags are the only way in, so a proposal written without them is byte for byte the one before the turn existed',
    );

    // Issue #271: riders (eye group, nose, mouth) take the face's depth, offset 0.001 by draw order; everything else
    // is its own carrier. By hand on PROPOSE_PARTS plus `nose` (head:nose) 98,60 4x4 = 16 px drawn before the face,
    // `ear` (head:ears-r) 70,60 6x10 = 60 px and `brow` (head:eyebrow-l) 90,50 10x3 = 30 px drawn after it. Own
    // medians: nose 0.1, ear 0.3, brow 0.6 — the brow's and the nose's are not read. Riders: nose 0.25 + 0.001 = 0.251
    // (under the face), brow 0.25 - 0.001 = 0.249 (above it); the ear keeps 0.3. Pivot = (8000 * 0.75 + 1200 * 0.5 +
    // 1200 * 0.875 + 16 * 0.251 + 2000 * 0.25 + 60 * 0.3 + 30 * 0.249) / 12506 = 8179.486 / 12506 = 0.65404494 ->
    // 0.654045; nearest brow 0.249, span 0.405045, 10 % of it 0.0405045. The head run also holds bottomwear at 0.6
    // (0.15 from the full run's 0.75: named) and handwear-r at 0.52 (0.02 from 0.5: not named); the full run holds
    // eyebrow-l at 0.9 (a rider: never compared).
    const RIDE_PARTS = [
      ...PROPOSE_PARTS.filter((q) => q.name !== 'face'),
      { name: 'nose', from: 'head:nose', x: 98, y: 60, w: 4, h: 4, colour: [230, 190, 170] as [number, number, number] },
      ...PROPOSE_PARTS.filter((q) => q.name === 'face'),
      { name: 'ear', from: 'head:ears-r', x: 70, y: 60, w: 6, h: 10, colour: [235, 200, 180] as [number, number, number] },
      { name: 'brow', from: 'head:eyebrow-l', x: 90, y: 50, w: 10, h: 3, colour: [60, 40, 30] as [number, number, number] },
    ];
    const rideRun = (rows: Array<[string, number]>): LayerSet => ({
      form: 'wrapper',
      hidden: [],
      source: 'fixture layers.json',
      canvas: { w: 1, h: 1 },
      layers: rows.map(([tag, d], i) => ({ name: tag, tag: readTag(tag) as TagReading, file: null, pixels: newRaster(1, 1), left: 0, top: 0, right: 1, bottom: 1, depth: d, drawOrder: i, opaquePx: 1 })),
    });
    const RIDE_FULL: Array<[string, number]> = [['bottomwear', 0.75], ['handwear-r', 0.5], ['handwear-l', 0.875], ['eyebrow-l', 0.9]];
    const RIDE_HEAD: Array<[string, number]> = [['face', 0.25], ['nose', 0.1], ['ears-r', 0.3], ['eyebrow-l', 0.6], ['bottomwear', 0.6], ['handwear-r', 0.52]];
    const rdir = join(dir, 'turn-ride');
    writeProposeFixture(rdir, RIDE_PARTS);
    const RideP = readPartSet(rdir);
    const ride = draftTurn(RideP, { full: rideRun(RIDE_FULL), head: rideRun(RIDE_HEAD) });
    const whence = ride.notes.find((n) => n.startsWith('turn: where each depth came from')) ?? '';
    const apart = ride.notes.filter((n) => / reads .* more than 10 % of the span /.test(n));
    const rideLoad = refusals(() => checkProposal(RideP, withTurn(propose(RideP, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }), ride)));
    say(
      'PR118_A_RIDER_TAKES_THE_FACES_DEPTH_OFFSET_BY_DRAW_ORDER_AN_EAR_KEEPS_ITS_OWN_AND_A_CARRIER_THE_RUNS_PLACE_APART_IS_NAMED',
      JSON.stringify(ride.turn) === JSON.stringify({ pivot: 0.654045, depths: { skirt: 0.75, sleeve_a: 0.5, sleeve_b: 0.875, nose: 0.251, face: 0.25, ear: 0.3, brow: 0.249 } }) &&
        whence.includes('nose 0.251 ("face" + 0.001, drawn under it; own head:nose 0.1)') &&
        whence.includes('brow 0.249 ("face" - 0.001, drawn above it; own head:eyebrow-l 0.6)') &&
        whence.includes('ear 0.3 (own, head:ears-r)') &&
        whence.includes('skirt 0.75 (own, full:bottomwear)') &&
        apart.length === 1 &&
        apart[0] === 'turn: "skirt" reads 0.75 in the full run and 0.6 in the head run, more than 10 % of the span 0.405045 apart; the full run it was assembled from is read' &&
        rideLoad === null,
      `turn ${JSON.stringify(ride.turn)}; "${whence}"; ${apart.length} run note(s): ${apart.join(' | ')}; the proposal with it ${rideLoad === null ? 'loads' : `is refused: ${codes(rideLoad)}`}`,
      "issue #271 (HQ ruling): See-through makes no depth of its own for the eye group (cut from one eyes depth map) and clamps nose and mouth to face - 0.001, so those ride the face at that offset, its sign set by parts.json's draw order; ears and every other layer keep their own median, read from the run their part came from; the 10 % line is the issue's judgment line, set before measuring — every figure here derived by hand",
    );

    // Planted: no face part. The riders cannot be carried, so they keep their own medians and a note says why;
    // pivot = (8000 * 0.75 + 1200 * 0.5 + 1200 * 0.875 + 16 * 0.1 + 60 * 0.3 + 30 * 0.6) / 10506 = 7687.6 / 10506 =
    // 0.73173425 -> 0.731734.
    const ndir = join(dir, 'turn-faceless');
    writeProposeFixture(ndir, RIDE_PARTS.filter((q) => q.name !== 'face'));
    const lone = draftTurn(readPartSet(ndir), { full: rideRun(RIDE_FULL.filter(([t]) => t !== 'eyebrow-l')), head: rideRun(RIDE_HEAD) });
    const loneNote = lone.notes.find((n) => n.startsWith('turn: rider(s)')) ?? '';
    say(
      'PR119_WITH_NO_FACE_PART_THE_RIDERS_KEEP_THEIR_OWN_DEPTH_AND_A_NOTE_SAYS_WHY',
      JSON.stringify(lone.turn) === JSON.stringify({ pivot: 0.731734, depths: { skirt: 0.75, sleeve_a: 0.5, sleeve_b: 0.875, nose: 0.1, ear: 0.3, brow: 0.6 } }) &&
        loneNote === 'turn: rider(s) "nose", "brow" keep their own See-through depth_median: no part comes from a "face" layer — a value in config.turn.depths sets one' &&
        lone.notes.some((n) => n.includes('nose 0.1 (own, head:nose)')),
      `turn ${JSON.stringify(lone.turn)}; "${loneNote}"`,
      'issue #271: a rider is carried by the face part; where there is none, its own median is the only depth there is, and the draft says so rather than inventing a carrier',
    );

    // Issue #535 on the public wind example: its config pins `hairpin` to the six back-hair links `hair_back` binds
    // with more opaque px, so under the config's binding the hairpin rides the back hair; the drafted proposal binds the
    // hairpin to its own bone and tassel instead, so `propose --full/--head` (which reads the proposal's own) drafts
    // what it drafted before. Assembled here from the fetched inputs; absent, a SKIP and a HOLE.
    runWindRiderCases(say, join(dir, 'wind-rider'), dependencies);

    // Issue #466: short back hair ending above neckY + 0.5 * fh (shoulder line, y 121 on PROPOSE_PARTS) drafts a single
    // central `bun` bone when its 31 px dilated mask bridges the eye axis near its bottom ([axis, bot - 0.1 * p.h]), and
    // drafts two-side back-hair chains (`hairback_r` / `hairback_l`, or `hairback_r0_` / `hairback_l0_` under `--cloth`)
    // when separated into two side twintails with a gap across the eye axis.
    const bunDir120 = join(dir, 'short-bun');
    writeProposeFixture(bunDir120, [
      { name: 'hair_back', from: 'head:back hair', x: 70, y: 40, w: 60, h: 60, colour: [80, 60, 50] },
      ...PROPOSE_PARTS,
    ]);
    const bunProp120 = propose(readPartSet(bunDir120), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const twinDir120 = join(dir, 'short-twintails');
    writeProposeFixture(twinDir120, [
      {
        name: 'hair_back',
        from: 'head:back hair',
        x: 10,
        y: 40,
        w: 180,
        h: 60,
        colour: [80, 60, 50],
        rects: [
          [10, 40, 30, 60],
          [160, 40, 30, 60],
        ],
      },
      ...PROPOSE_PARTS,
    ]);
    const twinPartSet120 = readPartSet(twinDir120);
    const twinProp120 = propose(twinPartSet120, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const twinClothProp120 = propose(twinPartSet120, undefined, null, DEFAULT_GRID_RULE, {
      'back hair': { chains: 1, links: 3, wind: [0.3, 1.0], gravity: [0.1, 0.4] },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const twinChainNames120 = twinProp120.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b).map((b) => b.chain);
    const twinClothChainNames120 = twinClothProp120.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b).map((b) => b.chain);
    const bunExistsOnBridged = bunProp120.bones.some((b: BoneEntry) => 'name' in b && b.name === 'bun');
    const bunExistsOnTwin = twinProp120.bones.some((b: BoneEntry) => 'name' in b && b.name === 'bun');
    say(
      'PR120_SHORT_BACK_HAIR_BRIDGING_THE_AXIS_MAKES_A_BUN_AND_SEPARATED_SIDE_TWINTAILS_MAKE_TWO_CHAINS',
      bunExistsOnBridged &&
        !bunExistsOnTwin &&
        twinChainNames120.includes('hairback_r') &&
        twinChainNames120.includes('hairback_l') &&
        twinClothChainNames120.includes('hairback_r0_') &&
        twinClothChainNames120.includes('hairback_l0_'),
      `bridged short back hair: bun=${bunExistsOnBridged}; separated short side twintails (cols 10..40 and 160..190, gap 120 px across axis 100): bun=${bunExistsOnTwin}, chains=${JSON.stringify(twinChainNames120)}, cloth chains=${JSON.stringify(twinClothChainNames120)}`,
      'issue #466: short back hair above the shoulder line is a central bun only when its dilated silhouette bridges the eye axis; separated side twintails take the two-side back-hair chain and cloth rules',
    );

    runGridRuleControls(dir, say, dependencies);
    runSqueezeControls(say);
    runDraftChainSignControls(dir, say, dependencies);
    runClothProposeControls(say, dependencies);
    runChainLeftBehindControls(say, dependencies);
    runSkirtInsideProposeControls(say, dependencies);
    runNamedCutSkirtChecks(join(dir, 'named-cut-skirt'), (name, ok, detail) => say(name, ok, detail,
      'issue #412: real waist-cut selection, unchanged automatic exclusion, exact named refusals, hem riders and independently posed attachment geometry'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runProposeSuite, runWindRiderCases };
