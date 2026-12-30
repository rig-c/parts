import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BoneSnapshot, type Frame, loadPosable, type Mesh, sampleAnimation, sampleSetupPose } from '@rig-c/core/render';
import { C, writeRun } from '../../fixtures/assemble_fixture.ts';
import {
  BLOUSE,
  CLOTH_PARTS,
  CLOTH_RIG,
  clothRecipe,
  DRESS,
  DRESS_RIG,
  dressHipJoints,
  dressParts,
  FLOOR_SKIRT_EMPTY_COL_PARTS,
  FLOOR_SKIRT_PARTS,
  HEM,
  HEM_BELOW,
  SHIFT,
  SPLIT_TAIL_PARTS,
  SPLIT_TAIL_UNCROSSED,
  splitTailRecipe,
} from '../../fixtures/cloth.ts';
import { runHeadCropPreflightChecks } from '../../fixtures/head_crop_preflight_checks.ts';
import {
  MANNEQUIN_BLOCKS,
  MANNEQUIN_FIGURE_PX,
  MANNEQUIN_KEYPOINTS,
  MANNEQUIN_PARTS,
  MANNEQUIN_PLAN,
  MANNEQUIN_SIDE,
  writeMannequinFixture,
} from '../../fixtures/mannequin.ts';
import { LEGS_APART, LEGS_JOINED, type PoseName, POSES, SEATED_PARTS, SEATED_RIG } from '../../fixtures/poses.ts';
import {
  BARE_CROWN_PARTS,
  CUT_BASE_PARTS,
  CUT_PARTS,
  eyeParts,
  FACELESS_PARTS,
  IRIS_NO_EYEWHITE_PARTS,
  LEVEL_FRINGE_PARTS,
  LONG_ROBE_PARTS,
  LONG_ROBE_RIG,
  MIXED_STRAND_PARTS,
  NO_BROW_PARTS,
  NO_EYE_PARTS,
  ONE_EYEWHITE_PARTS,
  PROPOSE_PARTS,
  PROPOSE_RIG,
  type ProposeFixturePart,
  STRAND_PARTS,
  STRAND_RIG,
  TILTED_FRINGE_PARTS,
  TWO_LOCK_PARTS,
  type writeProposeFixture as originalWriteProposeFixture,
} from '../../fixtures/propose.ts';
import { RIDER_RIG, RIDER_STRIP, riderParts, riderRecipe } from '../../fixtures/rider.ts';
import { block, FACE_EXPECT, faceConfig, faceImages, faceParts, type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import { SQUEEZE_AMPS, SQUEEZE_TIPS, squeezeConfig, squeezeImages, squeezeParts } from '../../fixtures/squeeze.ts';
import type { writeWrapperFixture as originalWriteWrapperFixture } from '../../fixtures/synthetic.ts';
import { type ValidationBuild, validationInput } from '../../fixtures/validation_cache.ts';
import type { KeypointJson } from '../../selftest.ts';
import { LIMB_LINE, rigcRunnerAt, type RigcSpawn, TEXTURE_STRETCH_CEILING } from '../../src/check.ts';
import { type ClothRecipes, draftTrees, linkRows } from '../../src/cloth.ts';
import { chainsLeftBehind } from '../../src/clothconfig.ts';
import { type BoneEntry, type CharacterConfig, parseConfig, type SkeletonSections } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { basisFile, checkBasis, serializeBasis } from '../../src/diagnostics.ts';
import { PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { proposeHeadBox } from '../../src/headbox.ts';
import { headFrame } from '../../src/headframe.ts';
import { edgeLength, type GeometryPose, type MeshRest, stretchFigures, stretchSeverity } from '../../src/instruments.ts';
import { parseKeypoints, type RigJoints, toRigJoints } from '../../src/keypoints.ts';
import { type LayerSet, readLayers } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, readParts } from '../../src/parts.ts';
import {
  basisLines,
  type BoneBasis,
  type BoneCoverage,
  branchSqueezeLine,
  BREATH_FRACTION,
  checkProposal,
  compare,
  compareLines,
  DEFAULT_GRID_RULE,
  draftPassingChainSigns,
  draftTurn,
  faceBoxOf,
  FACELESS_RATIOS,
  type FacelessRatios,
  FIGURE_GRID_DIVISOR,
  FIGURE_GRID_IDLE_PX,
  FRINGE_STEP_PX,
  FRONTAL_REFERENCE,
  GRID_RULES,
  HAND_MIN_OF_OTHER,
  headFrameNotes,
  lint,
  lintLine,
  type NearEmptyHandFinding,
  PartSet,
  type Placement,
  type Proposal,
  proposalAsConfig,
  proposalAssemble,
  propose,
  type ProposedChainTrack,
  proposeWithBasis,
  readBustLandmarks,
  type readPartSet as originalReadPartSet,
  serializeProposal,
  STRAND_LINK_AT,
  TURN_DEPTH_CAVEAT,
  withTurn,
} from '../../src/propose.ts';
import { pyFixed } from '../../src/pyfmt.ts';
import { decodePngBytes, encodePngBytes, newMask, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import type { buildRig as originalBuildRig, MeshAttachment, RigOutput } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import { TURN_BONE, TURN_RIDER_APART, turnFractions, turnRiderDepth, type TurnSpec } from '../../src/turn.ts';
import { influences, MIN_WEIGHT } from '../../src/weights.ts';
import { runBustLandmarkChecks } from '../../tools/check_bust_landmarks.ts';
import { runBustMovedChecks } from '../../tools/check_bust_moved.ts';
import { runBustShapeChecks } from '../../tools/check_bust_shape.ts';
import { runNamedCutSkirtChecks } from '../../tools/check_named_cut_skirt.ts';
import { runNeckBustChecks } from '../../tools/check_neck_bust.ts';
import { counter, section } from '../support.ts';

type WindRiderDependencies = {
  ROOT: string;
  buildRig: typeof originalBuildRig;
  codes: (error: PartsError | null) => string;
  readPartSet: typeof originalReadPartSet;
  refusals: (run: () => unknown) => PartsError | null;
  sampleBuild: (variant: 'physics') => ValidationBuild | null;
  sampleScratchConfig: (file: string, destinationDir: string) => Record<string, unknown>;
  validationHole: (subject: string) => null;
};

type ProposeSuiteDependencies = WindRiderDependencies & {
  basisMismatch: (records: readonly BoneBasis[], want: Record<string, [string, string]>) => string[];
  boneAt: (bones: readonly BoneEntry[], name: string) => string;
  failLines: (out: string) => string[];
  jointNoteLines: (proposal: Proposal) => string[];
  placementRow: (placement: Placement | null) => string;
  poseJoints: (name: PoseName, edit?: (keypoints: KeypointJson) => void) => RigJoints;
  proposalConfig: (parts: readonly ProposeFixturePart[], proposal: Proposal) => Record<string, unknown>;
  readJsonAt: (path: string) => unknown;
  readJsonFile: (path: string) => Record<string, unknown> | null;
  runCli: (args: string[]) => { status: number; out: string };
  spawnRigc: RigcSpawn;
  suiteRigc: () => string;
  temp: (label: string) => string;
  writeProposeFixture: typeof originalWriteProposeFixture;
  writeRigFixture: typeof originalWriteRigFixture;
  writeWrapperFixture: typeof originalWriteWrapperFixture;
};

/** A full-run layer set built in memory: one opaque rectangle per layer on a square canvas. */
function headRun(side: number, rects: Array<[string, number, number, number, number]>): LayerSet {
  return {
    form: 'wrapper',
    hidden: [],
    source: 'fixture layers.json',
    canvas: { w: side, h: side },
    layers: rects.map(([name, left, top, w, h], i) => {
      const pixels = newRaster(w, h);
      for (let j = 0; j < w * h; j++) pixels.data.set([200, 180, 170, 255], j * 4);
      return { name, tag: readTag(name) as TagReading, file: null, pixels, left, top, right: left + w, bottom: top + h, depth: null, drawOrder: i, opaquePx: w * h };
    }),
  };
}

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
  const dir = temp('propose');
  try {
    runHeadCropPreflightChecks(join(dir, 'head-crop-preflight'), say);
    writeProposeFixture(dir);
    const P = readPartSet(dir);
    const prop = propose(P);
    say('PR767_A_FIXTURE_WITHOUT_A_CHEST_TORSO_NEEDS_NO_BUST_DECLARATION',
      P.byTag('topwear').length === 0 && serializeProposal(prop) === serializeProposal(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' })), 'no chest-holding topwear; ordinary proposal and explicit omission agree',
      'the declaration is required only for a chest carrier');
    const bustParts: ProposeFixturePart[] = [...PROPOSE_PARTS, { name: 'bodice', from: 'full:topwear', x: 50, y: 100, w: 100, h: 45, colour: [60, 80, 100] }];
    const bustDir = join(dir, 'bust');
    writeProposeFixture(bustDir, bustParts);
    const bustSet = readPartSet(bustDir);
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

/**
 * Issue #402: a skirt See-through returned inside `topwear`, on the dress fixture (fixtures/cloth.ts, every figure
 * derived there: hip y 164, the waist line 176.5, the dress's art 60 px across at the hip and 104 px across its last 24
 * rows, its rows below the hip 165 to 289; the blouse's box ends at y 170; the shift hangs but is 48 px across at both). PR480 with a recipe in play the dress is
 * named in a note — the part, its rows below the hip and the field — and nothing is drafted on its shape; the blouse,
 * the shift, and the dress with no recipe, get no such note. PR481 a bottomwear recipe with no part tagged bottomwear is refused as
 * before, the dress's line in the refusal, the blouse's refusal word for word the one written before. PR482 the
 * declared part takes the skirt's trees at the hand-computed points, in place of the robe chains. PR483 a part the
 * field cannot hand the recipe to is refused once by name.
 */
function runSkirtInsideProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, readPartSet, refusals, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const dressDir = temp('skirt-inside-dress');
  const blouseDir = temp('skirt-inside-blouse');
  const pieceDir = temp('skirt-inside-piece');
  const skirtDir = temp('skirt-inside-skirt');
  const shiftDir = temp('skirt-inside-shift');
  const hemDir = temp('skirt-inside-hem');
  const belowDir = temp('skirt-inside-hem-below');
  try {
    writeProposeFixture(shiftDir, dressParts(SHIFT), DRESS_RIG);
    writeProposeFixture(dressDir, dressParts(DRESS), DRESS_RIG);
    writeProposeFixture(blouseDir, dressParts(BLOUSE), DRESS_RIG);
    writeProposeFixture(pieceDir, [...dressParts(DRESS), { ...DRESS, name: 'hem', cut_from: 'dress', y: 250, h: 40, rects: [[68, 250, 104, 40]] }], DRESS_RIG);
    writeProposeFixture(skirtDir, CLOTH_PARTS, CLOTH_RIG);
    const dress = readPartSet(dressDir);
    const blouse = readPartSet(blouseDir);
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const skirt = (part?: string): ClothRecipes => ({ ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], ...(part === undefined ? {} : { part }) } });
    const shaped = (notes: readonly string[]): string[] => notes.filter((n) => n.includes('shaped like a skirt'));
    const names = (n: string): boolean =>
      n.startsWith('dress (full:topwear): shaped like a skirt') && n.includes("its art's rows 165 to 289 lie below hip (y 164)") && n.includes('(104 px)') && n.includes('(60 px)') && n.includes('config.cloth.bottomwear.part: "dress"');

    const dHair = propose(dress, undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const dPlain = propose(dress, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const bHair = propose(blouse, undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const sHair = propose(readPartSet(shiftDir), undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const dNotes = shaped(dHair.notes);
    const chainsOf = (pr: Proposal): string[] => pr.bones.filter((b) => 'chain' in b).map((b) => ('chain' in b ? b.chain : ''));
    say(
      'PR480_WITH_A_RECIPE_IN_PLAY_A_TOPWEAR_SHAPED_LIKE_A_SKIRT_IS_NAMED_AND_NOTHING_IS_DRAFTED_ON_ITS_SHAPE',
      dNotes.length === 1 && names(dNotes[0]) &&
        chainsOf(dHair).includes('robe_r') && chainsOf(dHair).includes('robe_l') && !chainsOf(dHair).some((c) => c.startsWith('skirt')) && (dHair.constraints ?? []).every((c) => !String(c.bone).startsWith('skirt')) &&
        shaped(dPlain.notes).length === 0 && shaped(bHair.notes).length === 0 && !bHair.notes.some((n) => n.includes('bottomwear.part')) && shaped(sHair.notes).length === 0,
      `dress, hair recipes only: ${dNotes.length} note(s) — ${dNotes.length === 1 ? dNotes[0].slice(0, 230) : 'none'}…; its chains ${chainsOf(dHair).filter((c) => /^(robe|skirt)/.test(c)).join(', ')}; dress with no recipe: ${shaped(dPlain.notes).length} such note(s); blouse (box ends at y 170, above 176.5) with the hair recipes: ${shaped(bHair.notes).length} such note(s); shift (hangs to y 290, 48 px across at the hip and at its bottom) with the hair recipes: ${shaped(sHair.notes).length} such note(s)`,
      'issue #402: the recipe found the skirt by the bottomwear tag alone and said nothing when See-through returned it inside topwear. The shape cannot tell a dress from an outer robe over a skirt (the public scarf\'s topwear passes it), so it is a name, not a draft; a topwear that ends at the waist is not named, and without --cloth no recipe is in play and nothing changes',
    );

    const dRef = refusals(() => propose(dress, undefined, null, DEFAULT_GRID_RULE, skirt(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const bRef = refusals(() => propose(blouse, undefined, null, DEFAULT_GRID_RULE, skirt(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const before = 'declares a recipe for "bottomwear", and no part is tagged "bottomwear"; leave the recipe out, or assemble the layer it is for';
    const one = (e: PartsError | null): boolean => e !== null && e.problems.length === 1 && e.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e.problems[0].object === 'config.cloth."bottomwear"';
    say(
      'PR481_A_SKIRT_RECIPE_WITH_NO_BOTTOMWEAR_PART_NAMES_THE_DRESS_IN_ITS_REFUSAL_AND_ONLY_THEN',
      one(dRef) && (dRef as PartsError).problems[0].detail.includes('or name the part that holds the skirt — ') && names((dRef as PartsError).problems[0].detail.slice((dRef as PartsError).problems[0].detail.indexOf('dress (full:topwear)'))) &&
        one(bRef) && (bRef as PartsError).problems[0].detail === before,
      `dress: ${codes(dRef)} — …${(dRef?.problems[0]?.detail ?? '').slice(110, 260)}…; blouse: ${codes(bRef)}, detail ${(bRef?.problems[0]?.detail ?? '') === before ? 'word for word the one written before' : `CHANGED: ${bRef?.problems[0]?.detail ?? 'none'}`}`,
      'issue #402: the refusal that told the author to assemble the layer is where the dress was lost; it now names the part and the field, and where no topwear is shaped like a skirt it says what it said before',
    );

    // By hand (fixtures/cloth.ts): the trees root 20 px below hip, y 184, and tip 4 px above the dress's box bottom,
    // y 286. Two links at length_ratio 0.5: q = 0.5, lengths 1 : 0.5 of the 102 px span, so link 1 starts at
    // 184 + 102/1.5 = 252. Tree 0 at 1/4 of the art's width, tree 1 at 3/4, in the 24-row band at each row: row 184's
    // band (172..195) is the first tier, x 90..149: 90 + 0.25*59 = 104.75 -> 105 and 134.25 -> 134; rows 252 and 286
    // reach the last tier, x 68..171: 68 + 0.25*103 = 93.75 -> 94 and 145.25 -> 145. The dress's art starts above the
    // chest (y 100 against 132), so it keeps the chest segment, chest y - 30 = 102 down to hip - 20 = 144, and the
    // waist line runs at hip + 5 = 169 over 0.09 .. 0.91 of its box's width, 68 + 9.36 -> 77 to 68 + 94.64 -> 163. Two
    // trees with no split are both the edge: strength 50 (the recipe's default edge), wind 1 -> 4, gravity 2 -> 8.
    const named = propose(dress, undefined, null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const influenceConflict = refusals(() => propose(dress, undefined, null, DEFAULT_GRID_RULE, {
      bottomwear: { ...skirt('dress').bottomwear!, influence: { across: true, max: 6, shape: 'smooth' } },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say('PR761_A_TORSO_RECIPE_CANNOT_SILENTLY_LOSE_AN_EXPLICIT_INFLUENCE_MODE',
      influenceConflict?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT' && p.object.includes('influence')) === true,
      codes(influenceConflict), 'a contour torso and a declared influence mode are incompatible, so the input is refused with its field named');

    const want: Record<string, string> = { skirt0_: '[[105,184],[94,252]]->[94,286]', skirt1_: '[[134,184],[145,252]]->[145,286]' };
    const wrong = Object.entries(want).filter(([n, v]) => boneAt(named.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(named.bones, n)} (want ${v})`);
    const segs = JSON.stringify(named.meshes.dress?.segments ?? null);
    const phys = (named.constraints ?? []).filter((c) => String(c.bone).startsWith('skirt')).map((c) => `${String(c.bone)} ${String(c.strength)} ${String(c.wind)}/${String(c.gravity)}`);
    const note = named.notes.find((n) => n.startsWith('dress (full:topwear, which config.cloth."bottomwear".part names): config.cloth."bottomwear" -> 2 tree(s) from hip'));
    const loads = refusals(() => checkProposal(dress, named));
    say(
      'PR482_THE_DECLARED_PART_TAKES_THE_SKIRT_S_TREES_AT_THE_HAND_COMPUTED_POINTS_IN_PLACE_OF_THE_ROBE_CHAINS',
      wrong.length === 0 &&
        !chainsOf(named).some((c) => c.startsWith('robe')) &&
        segs === '[["chest",[120,102],[120,144]],["hip",[77,169],[163,169]],"skirt0_","skirt1_"]' &&
        'contour' in named.meshes.dress && JSON.stringify(named.meshes.dress.influences) === '{"maxInfluences":null,"floor":"continuous"}' &&
        JSON.stringify(phys) === '["skirt0_0 50 1/2","skirt0_1 50 4/8","skirt1_0 50 1/2","skirt1_1 50 4/8"]' &&
        note !== undefined && shaped(named.notes).length === 0 && loads === null,
      `${wrong.length === 0 ? 'skirt0_ and skirt1_ as derived' : `wrong: ${wrong.join('; ')}`}; robe chains ${chainsOf(named).filter((c) => c.startsWith('robe')).join(', ') || 'none'}; dress segments ${segs}; physics ${JSON.stringify(phys)}; the recipe's note ${note === undefined ? 'ABSENT' : 'written, naming the field'}; skirt-shape notes ${shaped(named.notes).length}; the proposal loads: ${codes(loads)}`,
      "issue #402: the author's declaration hands the skirt's rule and recipe to the part — trees from the hip over its art below it, the bodice on the chest segment as the long-robe bottomwear already is — with no mesh split: one contour torso under issue #986, weighted by the same segments",
    );

    const piece = readPartSet(pieceDir);
    const cases: Array<[string, PartSet, string, string]> = [
      ['a name no part has', dress, 'gown', 'names "gown", which is no part in parts.json'],
      ['the face', dress, 'face', 'names "face", from head:face; only a topwear part'],
      ['a bottomwear part', readPartSet(skirtDir), 'skirt', 'names "skirt", from full:bottomwear; a bottomwear part takes the recipe by its tag already'],
      ['the blouse, ending above the waist line', blouse, 'blouse', 'names "blouse", whose box ends at y=170, above hip + 0.25 face heights (y=176.5)'],
    ];
    const outcomes = cases.map(([what, parts, part, start]) => {
      const e = refusals(() => propose(parts, undefined, null, DEFAULT_GRID_RULE, skirt(part), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === 'PROPOSE_CLOTH_PART' && e.problems[0].object === 'config.cloth."bottomwear".part' && e.problems[0].detail.startsWith(start), got: codes(e) };
    });
    const pieceOk = refusals(() => propose(piece, undefined, null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR483_A_PART_THE_FIELD_CANNOT_HAND_THE_RECIPE_TO_IS_REFUSED_ONCE_BY_NAME',
      outcomes.every((o) => o.ok) && pieceOk === null,
      `${outcomes.map((o) => `${o.what}: ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}; the dress named beside its cut piece: ${pieceOk === null ? 'proposed' : codes(pieceOk)}`,
      'issue #402: a declaration that names nothing, a part of another tag or a topwear that stops at the waist would draft something other than it says — so it is refused by name, not drafted',
    );

    // PR510 — issue #416, by hand in fixtures/cloth.ts (HEM): the hem's 2080 px over the dress's art split 1040 / 1040
    // between skirt0_1 and skirt1_1, so it rides those two links, and the dress's trees are the only set.
    writeProposeFixture(hemDir, [...dressParts(DRESS), HEM], DRESS_RIG);
    writeProposeFixture(belowDir, [...dressParts(DRESS), HEM_BELOW], DRESS_RIG);
    const hemOn = propose(readPartSet(hemDir), dressHipJoints(), null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const hemOff = propose(readPartSet(belowDir), dressHipJoints(), null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const skirtChains = (pr: Proposal): string => chainsOf(pr).filter((c) => c.startsWith('skirt')).join(',');
    const treePhysics = (pr: Proposal): number => (pr.constraints ?? []).filter((c) => String(c.bone).startsWith('skirt')).length;
    const rideNote = (pr: Proposal): string | undefined => pr.notes.find((n) => n.startsWith('hem (full:bottomwear): lies on the trees of dress'));
    const onNote = rideNote(hemOn) ?? '';
    const onWrong = Object.entries(want).filter(([n, v]) => boneAt(hemOn.bones, n) !== v);
    const hemLoads = refusals(() => checkProposal(readPartSet(hemDir), hemOn));
    say(
      'PR510_A_BOTTOMWEAR_HEM_ON_A_DECLARED_DRESS_RIDES_THE_DRESS_S_LINKS_AND_ONE_SET_OF_TREES_IS_DRAFTED',
      skirtChains(hemOn) === 'skirt0_,skirt1_' && onWrong.length === 0 && treePhysics(hemOn) === 4 &&
        JSON.stringify(hemOn.meshes.hem?.segments ?? null) === '["skirt0_1","skirt1_1"]' && !('hem' in hemOn.regions) &&
        onNote.includes('2080 of its 2912 px lie over dress\'s art, nearest its spans skirt0_1 1040, skirt1_1 1040 px') && onNote.includes('rides the links skirt0_1, skirt1_1') && hemLoads === null &&
        skirtChains(hemOff) === 'skirt_hem0_,skirt_hem1_,skirt_dress0_,skirt_dress1_' && treePhysics(hemOff) === 8 && rideNote(hemOff) === undefined,
      `the hem across the dress's last tier: trees ${skirtChains(hemOn)}${onWrong.length === 0 ? ' at PR482\'s points' : ` WRONG: ${onWrong.map(([n]) => `${n} ${boneAt(hemOn.bones, n)}`).join('; ')}`}, ${treePhysics(hemOn)} tree constraint(s); hem segments ${JSON.stringify(hemOn.meshes.hem?.segments ?? null)}; note: ${onNote.slice(onNote.indexOf('—'), onNote.indexOf('—') + 120) || 'ABSENT'}…; loads ${codes(hemLoads)}. Planted, the same hem under the dress's box (over none of its art): trees ${skirtChains(hemOff)}, ${treePhysics(hemOff)} tree constraint(s), rider note ${rideNote(hemOff) === undefined ? 'none' : 'WRITTEN'}`,
      "issue #416: a hem See-through returned on its own took the skirt's recipe by its tag beside the declared dress, so one skirt carried two sets of trees, each on its own physics; on the dress it rides the dress's links by the overlap a part on a tail rides by (#391), and a bottomwear part over no link keeps its own trees",
    );
  } finally {
    for (const d of [dressDir, blouseDir, pieceDir, skirtDir, shiftDir, hemDir, belowDir]) rmSync(d, { recursive: true, force: true });
  }
}

/**
 * Issue #572, PR540–PR541: a keyed sibling the cloth recipe leaves behind. The fixture is fixtures/cloth.ts with its
 * back hair cut to the crown block alone, `[72, 20, 96, 52]` — hair that ends above the shoulders, which the proposer
 * drafts as one bone, `bun`, under `head`, keyed beside the fringe's three chains and the lock — proposed with the
 * `front hair` recipe only. By the draft's own tracks (read off the proposal, not typed here): `head` is keyed at
 * one amplitude and `bun` at a smaller one, so once the recipe takes the fringe's and the lock's keys `neck > head >
 * bun` is one unbranched run of keyed links, which `CHAIN_LAG` holds to non-decreasing amplitudes. Before it, `head`
 * had five keyed children and the run stopped at `head`.
 */
function runChainLeftBehindControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, runCli, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const dir = temp('cloth-left-behind');
  try {
    const parts = CLOTH_PARTS.map((q) => (q.name === 'hair_back' ? { ...q, h: 52, rects: [[72, 20, 96, 52]] as Array<[number, number, number, number]> } : q));
    writeProposeFixture(dir, parts, CLOTH_RIG);
    const P = readPartSet(dir);
    const fringe = { 'front hair': clothRecipe()['front hair'] };
    const plain = propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, fringe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const ampOf = (pp: typeof plain, bone: string): number | null => {
      const t = pp.motion.tracks.find((x) => !('chain' in x) && x.bone === bone && x.prop === 'rotate');
      return t === undefined || 'chain' in t ? null : t.amp;
    };
    const headAmp = ampOf(prop, 'head');
    const bunAmp = ampOf(prop, 'bun');
    // The siblings by definition: the first link of each chain the plain draft hangs from head with an idle track and the draft with the recipe does not.
    const keyedNames = (pp: typeof plain): Set<string> => new Set(pp.motion.tracks.map((t) => ('chain' in t ? t.chain : t.bone)));
    const taken = plain.bones.filter((b) => 'chain' in b && b.parent === 'head' && keyedNames(plain).has(b.chain) && !keyedNames(prop).has(b.chain)).map((b) => ('chain' in b ? `${b.chain}0` : ''));
    const found = chainsLeftBehind(proposalAsConfig(P, plain), proposalAsConfig(P, prop));
    const f = found[0];
    const round3 = (x: number | null): number | null => (x === null ? null : Number(x.toFixed(3)));
    // The negative: the author's config already keys bun at head's amplitude — the left-behind sibling passes (equal is non-decreasing).
    const raise = (pp: typeof plain): typeof plain => ({ ...pp, motion: { ...pp.motion, tracks: pp.motion.tracks.map((t) => (!('chain' in t) && t.bone === 'bun' && t.prop === 'rotate' && headAmp !== null ? { ...t, amp: headAmp } : t)) } });
    const raised = chainsLeftBehind(proposalAsConfig(P, raise(plain)), proposalAsConfig(P, raise(prop)));
    // The second negative: a run the config before the recipe already holds is check's to name, as it was — not one the recipe made.
    const already = chainsLeftBehind(proposalAsConfig(P, prop), proposalAsConfig(P, prop));
    say(
      'PR540_A_KEYED_SIBLING_THE_RECIPE_LEAVES_ALONE_UNDER_ITS_PARENT_IS_NAMED_WITH_BOTH_AMPLITUDES_AND_NONE_WHEN_IT_ALREADY_PASSES',
      headAmp !== null &&
        bunAmp !== null &&
        round3(bunAmp) !== null &&
        (round3(bunAmp) as number) < (round3(headAmp) as number) &&
        taken.length === 4 &&
        found.length === 1 &&
        f.bone === 'bun' &&
        f.above === 'head' &&
        f.chain.join(' > ') === 'neck > head > bun' &&
        f.amp === round3(bunAmp) &&
        f.aboveAmp === round3(headAmp) &&
        JSON.stringify(f.siblings) === JSON.stringify(taken) &&
        f.field === 'motion.tracks bone "bun" prop "rotate" amp' &&
        raised.length === 0 &&
        already.length === 0 &&
        ampOf(prop, 'bun') === ampOf(plain, 'bun'),
      `draft: head amp ${headAmp}, bun amp ${bunAmp}; the recipe took ${taken.join(', ')} (want 4: the fringe's three and the lock); found ${found.length} (want 1): ${f === undefined ? 'none' : `${f.bone} under ${f.above}, ${f.amp} under ${f.aboveAmp}, chain ${f.chain.join(' > ')}, siblings ${f.siblings.join(', ')}, field ${f.field}`}; bun raised to head's amplitude: ${raised.length} (want 0); the run already in the config before: ${already.length} (want 0); the draft's bun track unchanged by the recipe: ${ampOf(prop, 'bun') === ampOf(plain, 'bun')}`,
      'issue #572: the recipe removes the idle keys of the trees it drafts, so a keyed sibling left under the same parent can join it in one unbranched run that CHAIN_LAG then holds to non-decreasing amplitudes; propose reads that with chainFigures, names it, and changes no amplitude',
    );

    // PR541 — the command: the LINT line is printed and counted; with --write-config the written config is what is read,
    // so an input whose bun already keys head's amplitude prints none; the written text is the same with and without the reading.
    const painting = join(dir, 'painting.png');
    const cfgOf = (pp: typeof plain): string => `${JSON.stringify({ key: 'fixture', cloth: fringe, assemble: proposalAssemble(P), bones: pp.bones, meshes: pp.meshes, regions: pp.regions, motion: pp.motion, proposed_rig_scale: pp.proposed_rig_scale }, null, 2)}\n`;
    const low = join(dir, 'lb-low.json');
    const high = join(dir, 'lb-high.json');
    writeFileSync(low, cfgOf(plain));
    writeFileSync(high, cfgOf(raise(plain)));
    const base = ['propose', '--parts', dir, '--source', painting, '--cloth'];
    const bare = runCli([...base, low, '--out', join(dir, 'lb-bare'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const wLow = runCli([...base, low, '--out', join(dir, 'lb-wlow'), '--write-config', join(dir, 'lb-wlow-out.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const wHigh = runCli([...base, high, '--out', join(dir, 'lb-whigh'), '--write-config', join(dir, 'lb-whigh-out.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const lintOf = (o: string): string[] => o.split('\n').filter((l) => l.startsWith('LINT bun under head: '));
    const countOf = (o: string): string | undefined => o.split('\n').find((l) => / LINT line\(s\) over /.test(l));
    const want = round3(bunAmp)?.toFixed(3) ?? '?';
    const wantAbove = round3(headAmp)?.toFixed(3) ?? '?';
    const says = (l: string | undefined): boolean => l !== undefined && l.includes(`amplitude ${want} below the link above's ${wantAbove} in the keyed chain neck > head > bun`) && l.includes(`(${taken.join(', ')})`) && l.includes(`motion.tracks bone "bun" prop "rotate" amp at ${wantAbove} or more in size passes`);
    const highText = existsSync(join(dir, 'lb-whigh-out.json')) ? readFileSync(join(dir, 'lb-whigh-out.json'), 'utf8') : null;
    say(
      'PR541_PROPOSE_CLOTH_PRINTS_AND_COUNTS_THE_LEFT_BEHIND_LINT_AND_READS_THE_WRITTEN_CONFIG_UNDER_WRITE_CONFIG',
      bare.status === 0 &&
        lintOf(bare.out).length === 1 &&
        says(lintOf(bare.out)[0]) &&
        (countOf(bare.out) ?? '').startsWith('1 LINT line(s)') &&
        wLow.status === 0 &&
        lintOf(wLow.out).length === 1 &&
        says(lintOf(wLow.out)[0]) &&
        wHigh.status === 0 &&
        lintOf(wHigh.out).length === 0 &&
        (countOf(wHigh.out) ?? '').startsWith('0 LINT line(s)') &&
        highText !== null &&
        (JSON.parse(highText) as { motion: { tracks: Array<{ bone?: string; amp?: number }> } }).motion.tracks.find((t) => t.bone === 'bun')?.amp === headAmp,
      `--cloth: exit ${bare.status}, ${lintOf(bare.out).length} left-behind LINT (want 1), ${says(lintOf(bare.out)[0]) ? 'naming both amplitudes, the siblings and the field' : `NOT as derived: ${lintOf(bare.out)[0] ?? 'absent'}`}, count "${countOf(bare.out) ?? 'absent'}"; --write-config over the drafted bun: exit ${wLow.status}, ${lintOf(wLow.out).length} (want 1); over a bun the author raised to head's: exit ${wHigh.status}, ${lintOf(wHigh.out).length} (want 0), count "${countOf(wHigh.out) ?? 'absent'}", the written bun ${highText === null ? 'NOT WRITTEN' : 'keeps the author\'s amplitude'}`,
      'issue #572: the LINT reads what the run hands the author to build — the written config under --write-config, the proposal without it — and never rewrites the amplitude',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #364: the cloth recipe's drafts, on fixtures/cloth.ts, every expected value by hand from its rectangles and
 * the recipe's numbers (the derivations sit beside each control).
 */
function runClothProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const {
    boneAt,
    buildRig,
    codes,
    proposalConfig,
    readPartSet,
    refusals,
    runCli,
    spawnRigc,
    suiteRigc,
    temp,
    writeProposeFixture,
  } = dependencies;
  // PR130 — the length rule by hand: links 3, ratio 0.25 -> q 0.5, weights 1, 0.5, 0.25 (sum 1.75) over 0..175: rows 0, 100, 150, 175.
  const rows = linkRows(0, 175, 3, 0.25);
  const flat = linkRows(10, 40, 3, 1);
  const one = linkRows(0, 30, 1, 0.5);
  say(
    'PR130_LINK_ROWS_SHORTEN_BY_THE_DECLARED_RATIO_AND_SPAN_ROOT_TO_TIP',
    JSON.stringify(rows) === '[0,100,150,175]' && JSON.stringify(flat) === '[10,20,30,40]' && JSON.stringify(one) === '[0,30]',
    `ratio 0.25, 3 links over 0..175 -> ${JSON.stringify(rows)} (want [0,100,150,175]); ratio 1 over 10..40 -> ${JSON.stringify(flat)} (the control: equal links); one link -> ${JSON.stringify(one)}`,
    'issue #364, comment 2 item 8: links shorten toward the tip; the rule is q^j with q = ratio^(1/(links-1)), and ratio 1 is the planted negative that must give equal links',
  );

  const dir = temp('cloth-propose');
  try {
    writeProposeFixture(dir, CLOTH_PARTS, CLOTH_RIG);
    const P = readPartSet(dir);
    const plain = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const again = propose(readPartSet(dir), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    // By hand (fixtures/cloth.ts): hip (120, 167); root row 187, tip row 276, span 89; 3 links at the default ratio 0.5:
    //   q = 0.5^(1/2) = 0.70711; cumulative 1, 1.70711 of 2.20711 -> rows 187 + 40.32 = 227.32 -> 227, 187 + 68.84 = 255.84 -> 256.
    //   Tree 0's cell centre 1/8: row 187's band (175..199) is the 60 px tier, 90..149: 90 + 0.125*59 = 97.4 -> 97; the fork at
    //   row 227: its band, 215..239, is the 80 px tier, 80..159: 80 + 0.125*79 = 89.9 -> 90. Branch a of tree 0, 1/16: row 256's
    //   band reaches the 104 px tier, 68..171: 68 + 0.0625*103 = 74.4 -> 74, and the tip row 276 the same. Tree 2's fork, 5/8:
    //   80 + 0.625*79 = 129.4 -> 129; its branch b, (2 + 0.75)/4 = 0.6875: 68 + 0.6875*103 = 138.8 -> 139. The swing: the band's
    //   centre at row 187, 90 + 0.5*59 = 119.5 -> 120 (to even), down to row 227.
    const want: Record<string, string> = {
      skirt0_: '[[97,187]]->[90,227]',
      skirt0a_: '[[90,227],[74,256]]->[74,276]',
      skirt2b_: '[[129,227],[139,256]]->[139,276]',
      skirt_swing: '[120,187]',
    };
    const swingEntry = prop.bones.find((b) => 'name' in b && b.name === 'skirt_swing');
    const swingTip = swingEntry !== undefined && 'name' in swingEntry ? JSON.stringify(swingEntry.tip) : 'absent';
    const wrong = Object.entries(want).filter(([n, v]) => boneAt(prop.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(prop.bones, n)} (want ${v})`);
    const parentOf = (n: string): string | null => {
      const e = prop.bones.find((b) => ('chain' in b ? b.chain : b.name) === n);
      return e === undefined ? null : e.parent;
    };
    const chains = prop.bones.filter((b) => 'chain' in b && b.chain.startsWith('skirt')).map((b) => ('chain' in b ? b.chain : ''));
    const keyed = prop.motion.tracks.map((t) => ('chain' in t ? t.chain : t.bone)).filter((n) => /^(skirt|hairback|lock|bang)/.test(n));
    say(
      'PR131_THE_SKIRT_HANGS_FOUR_FORKED_TREES_AND_A_SWING_AT_THE_HAND_COMPUTED_POINTS_WITH_NO_IDLE_KEY',
      wrong.length === 0 && swingTip === '[120,227]' && chains.length === 12 && parentOf('skirt0a_') === 'skirt0_0' && parentOf('skirt3b_') === 'skirt3_0' && parentOf('skirt2_') === 'hip' && keyed.length === 0,
      `${wrong.length === 0 ? 'every hand-computed chain as derived' : `wrong: ${wrong.join('; ')}`}; skirt_swing's tip ${swingTip} (want [120,227]); ${chains.length} skirt chains (want 12: 4 trunks, 8 branches); skirt0a_ under ${parentOf('skirt0a_')}, skirt3b_ under ${parentOf('skirt3b_')}, skirt2_ under ${parentOf('skirt2_')}; idle tracks on a tree: ${keyed.length === 0 ? 'none' : keyed.join(', ')}`,
      'issue #364: a trunk from the attachment forking into branches, links shortening toward the tip, the trees fanning with the skirt, and physics, not keys — the owner\'s direction',
    );

    const byName = new Map((prop.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const ph = (bone: string): Record<string, unknown> | undefined => byName.get(`physics:${bone}_physics`);
    const tr = byName.get('transform:skirt_swing_0') as Record<string, unknown> | undefined;
    const translates = (prop.constraints ?? []).filter((c) => c.name.endsWith('_translate'));
    const stiff = [ph('skirt0a_1')?.strength, ph('skirt3b_1')?.strength, ph('skirt2a_1')?.strength, ph('hairback_r0_0')?.strength, ph('hairback_r0a_1')?.strength, ph('hairback_l1b_1')?.strength, ph('hairback_l0a_1')?.strength];
    // Depth j of 3 links: wind 2 + 8j/2, gravity 5 + 25j/2 -> skirt2a_0 (depth 1) 6 / 17.5; skirt2a_1 (depth 2) 10 / 30; the swing takes the root's, 2 / 5.
    const ramps = [ph('skirt_swing'), ph('skirt2a_0'), ph('skirt2a_1')].map((c) => `${c?.wind}/${c?.gravity}`);
    const damp = [ph('skirt0a_0')?.damping, ph('skirt1b_0')?.damping, ph('skirt2b_0')?.damping];
    const swingOk =
      ph('skirt0_0') === undefined &&
      ph('skirt_swing') !== undefined &&
      tr !== undefined &&
      JSON.stringify(tr.properties) === '{"rotate":{"offset":-90,"to":{"rotate":{"scale":1.3}}}}' &&
      JSON.stringify(tr.bones) === '["skirt0_0"]' &&
      tr.localSource === true && tr.localTarget === true && tr.additive === true;
    const loads = refusals(() => checkProposal(P, prop));
    say(
      'PR132_EVERY_TREE_LINK_CARRIES_ITS_RULES_PHYSICS_AND_THE_PROPOSAL_LOADS',
      JSON.stringify(stiff) === '[50,50,100,100,50,50,100]' &&
        JSON.stringify(ramps) === '["2/5","6/17.5","10/30"]' &&
        JSON.stringify(damp) === '[0.85,0.7,0.85]' &&
        swingOk &&
        translates.length === 12 &&
        translates.every((c) => !('wind' in c) && !('gravity' in c) && c.x === 0.2) &&
        (prop.constraints ?? []).length === 62 &&
        loads === null &&
        serializeProposal(prop) === serializeProposal(again),
      `strength skirt0a_1, skirt3b_1 (edges), skirt2a_1 (branch), hairback_r0_0 (trunk), hairback_r0a_1, hairback_l1b_1 (each side's outer edge), hairback_l0a_1 (inner) ${JSON.stringify(stiff)} (want [50,50,100,100,50,50,100], the recipe's defaults); wind/gravity on the swing and at depth 1, 2 ${JSON.stringify(ramps)}; damping trees 0, 1, 2 ${JSON.stringify(damp)}; swing: link 0 free of physics, one transform per tree, scale 1.3 for tree 0, rest -90 subtracted ${swingOk}; ${translates.length} translate constraint(s), none with a response (want 12: 8 skirt tips, the lock's, the fringe's 3); ${(prop.constraints ?? []).length} constraints (want 62); the proposal loads as a config: ${codes(loads)}; two runs identical: ${serializeProposal(prop) === serializeProposal(again)}`,
      'issue #364: stiffness by trunk, branch and edge, the edge softer (strength does not fall along a chain; motion accumulates down it); the response growing root to tip; neighbouring trees out of phase; translate on dangling ends without the response that stretches them; one shared swing driving each tree by its scale',
    );

    const plainAgain = serializeProposal(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR133_WITHOUT_A_RECIPE_THE_PROPOSAL_IS_THE_ONE_WRITTEN_BEFORE',
      plainAgain === serializeProposal(plain) && plain.constraints === undefined && boneAt(plain.bones, 'skirt_c') !== 'absent' && serializeProposal(prop) !== serializeProposal(plain),
      `no recipe: ${plainAgain === serializeProposal(plain) ? 'byte-identical to propose(P)' : 'DIFFERENT'}, constraints ${plain.constraints === undefined ? 'absent' : 'PRESENT'}, the keyed skirt_c ${boneAt(plain.bones, 'skirt_c')}; with the recipe the bytes differ: ${serializeProposal(prop) !== serializeProposal(plain)}`,
      'opt-in: a config without cloth proposes what it proposed before, so no existing build moves; the recipe run is the planted difference the comparison must see',
    );

    // PR134 — a recipe that drafts nothing: no bottomwear part; back hair that ends above the shoulders (a bun).
    const noSkirt = temp('cloth-noskirt');
    const bun = temp('cloth-bun');
    try {
      writeProposeFixture(noSkirt, CLOTH_PARTS.filter((q) => q.name !== 'skirt'), CLOTH_RIG);
      writeProposeFixture(bun, CLOTH_PARTS.map((q) => (q.name === 'hair_back' ? { ...q, h: 60, rects: [[72, 20, 96, 52], [50, 72, 26, 8], [164, 72, 26, 8]] as Array<[number, number, number, number]> } : q)), CLOTH_RIG);
      const e1 = refusals(() => propose(readPartSet(noSkirt), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      const e2 = refusals(() => propose(readPartSet(bun), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      const ok = refusals(() => propose(readPartSet(noSkirt), undefined, null, DEFAULT_GRID_RULE, { 'back hair': clothRecipe()['back hair'] }, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      say(
        'PR134_A_RECIPE_THAT_DRAFTS_NOTHING_IS_REFUSED_BY_NAME',
        e1 !== null && e1.problems.length === 1 && e1.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e1.problems[0].object === 'config.cloth."bottomwear"' &&
          e2 !== null && e2.problems.length === 1 && e2.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e2.problems[0].object === 'config.cloth."back hair"' && e2.problems[0].detail.includes('bun') &&
          ok === null,
        `no bottomwear part: ${codes(e1)}; back hair ending at y 80 (above the shoulders): ${codes(e2)}; the same parts with only the back hair recipe: ${ok === null ? 'proposed' : codes(ok)}`,
        'a recipe is a declaration about the rig; one that shapes nothing would be read later as a skirt or hair that answers the wind, and nothing would',
      );
    } finally {
      rmSync(noSkirt, { recursive: true, force: true });
      rmSync(bun, { recursive: true, force: true });
    }

    // PR515 — issue #403: on fixtures/cloth.ts, the forked trees' outer branch takes edge strength 50 while its inner
    // sibling keeps branch strength 100 across the cell boundary at r < grid, so lint names the fork's bones and the
    // mechanism ("the weights where two branches' cells meet"); split.hold_tip: true holds sibling branches to branch
    // strength (100) and raises r to grid, clearing the lint, and an unbranched recipe has no branch squeeze.
    const defaultLint = lint(P, prop);
    const skirtSq = defaultLint.branchSqueezes.find((b) => b.mesh === 'skirt') ?? null;
    const skirtLine = skirtSq === null ? '' : branchSqueezeLine(skirtSq);
    const baseRecipe = clothRecipe();
    const heldRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': {
        ...baseRecipe['back hair']!,
        split: { ...baseRecipe['back hair']!.split!, hold_tip: true },
      },
      bottomwear: {
        ...baseRecipe.bottomwear!,
        split: { ...baseRecipe.bottomwear!.split!, hold_tip: true },
      },
    };
    const unsplitRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': { ...baseRecipe['back hair']!, split: undefined },
      bottomwear: { ...baseRecipe.bottomwear!, split: undefined },
    };
    const heldProp = propose(P, undefined, null, DEFAULT_GRID_RULE, heldRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const heldLint = lint(P, heldProp);
    const unsplitProp = propose(P, undefined, null, DEFAULT_GRID_RULE, unsplitRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const unsplitLint = lint(P, unsplitProp);
    const heldByName = new Map((heldProp.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const heldPh = (bone: string): Record<string, unknown> | undefined => heldByName.get(`physics:${bone}_physics`);
    const heldStiff = [heldPh('skirt0a_1')?.strength, heldPh('skirt0b_1')?.strength, heldPh('skirt3a_1')?.strength, heldPh('skirt3b_1')?.strength, heldPh('hairback_r0a_1')?.strength, heldPh('hairback_l1b_1')?.strength];
    const skirtMeshHeld = heldProp.meshes.skirt as { grid: number; r: number };
    const hairMeshHeld = heldProp.meshes.hair_back as { grid: number; r: number };
    const heldLoads = refusals(() => checkProposal(P, heldProp));
    say(
      'PR515_A_BRANCHED_TREE_S_SQUEEZED_TIP_IS_NAMED_BY_BONES_AND_MECHANISM_AND_HELD_BY_HOLD_TIP',
      defaultLint.branchSqueezes.length === 3 &&
        skirtSq !== null &&
        skirtSq.parent === 'skirt0_0' &&
        skirtSq.a === 'skirt0a_1' &&
        skirtSq.b === 'skirt0b_1' &&
        skirtSq.tipGap === 13 &&
        skirtSq.r === 4 &&
        skirtSq.grid === 10 &&
        skirtSq.strengthA === 50 &&
        skirtSq.strengthB === 100 &&
        skirtSq.triangle === 218 &&
        JSON.stringify(skirtSq.edge) === '[134,135]' &&
        skirtLine.startsWith("LINT skirt0a_1 and skirt0b_1 (forked from skirt0_0) on mesh 'skirt' squeeze their tip:") &&
        skirtLine.includes("the weights where two branches' cells meet") &&
        skirtLine.includes('split.hold_tip: true') &&
        heldLint.branchSqueezes.length === 0 &&
        JSON.stringify(heldStiff) === '[100,100,100,100,100,100]' &&
        skirtMeshHeld.r === skirtMeshHeld.grid &&
        skirtMeshHeld.r === 10 &&
        hairMeshHeld.r === hairMeshHeld.grid &&
        hairMeshHeld.r === 14 &&
        heldProp.notes.some((n) => n.includes('a 1-link trunk forking into 2 branches (tip held)')) &&
        heldLoads === null &&
        unsplitLint.branchSqueezes.length === 0,
      `default split: ${defaultLint.branchSqueezes.length} branch squeeze(s), skirt line ${JSON.stringify(skirtLine.slice(0, 180))}…; with hold_tip: true -> ${heldLint.branchSqueezes.length} branch squeeze(s), strengths ${JSON.stringify(heldStiff)}, skirt r ${skirtMeshHeld.r}/${skirtMeshHeld.grid}, hair_back r ${hairMeshHeld.r}/${hairMeshHeld.grid}, loads ${codes(heldLoads)}; unsplit -> ${unsplitLint.branchSqueezes.length} branch squeeze(s)`,
      'issue #403: at r < grid on a forked tree whose outer branch takes edge strength 50 while its inner sibling keeps branch strength 100, the cell boundary between their tips closes under wind and sway (0.7073 / 0.6622 vs 0.8776 / 0.8260 unsplit); lint names the fork\'s bones and the mechanism, and split.hold_tip: true keeps branch strength across the fork and raises r to grid (0.9170 / 0.8561)',
    );

    // PR517 — issue #392: when split.hold_tip: true is paired with an explicit strength block, the outer branches take
    // the declared strength.edge while r >= grid holds the fork free of branch-squeeze lint, and buildRig smooths sibling
    // fork shares across mesh edges (FORK_SMOOTH_PASSES = 4, up to FORK_SMOOTH_MAX_INFLUENCES = 8) unless r < grid or
    // explicit influences are declared.
    const expRecipe: ClothRecipes = {
      ...baseRecipe,
      bottomwear: {
        ...baseRecipe.bottomwear!,
        split: { ...baseRecipe.bottomwear!.split!, hold_tip: true },
        strength: { trunk: 50, branch: 110, edge: 45 },
      },
      'back hair': {
        ...baseRecipe['back hair']!,
        split: { ...baseRecipe['back hair']!.split!, hold_tip: true },
        strength: { trunk: 100, branch: 68, edge: 68 },
      },
    };
    const expProp = propose(P, undefined, null, DEFAULT_GRID_RULE, expRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const expLint = lint(P, expProp);
    const expByName = new Map((expProp.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const expPh = (bone: string): Record<string, unknown> | undefined => expByName.get(`physics:${bone}_physics`);
    const expStiff = [expPh('skirt0a_1')?.strength, expPh('skirt0b_1')?.strength, expPh('skirt3a_1')?.strength, expPh('skirt3b_1')?.strength, expPh('hairback_r0_0')?.strength, expPh('hairback_r0a_1')?.strength, expPh('hairback_r0b_1')?.strength];
    const toClothCfg = (pr: Proposal): CharacterConfig =>
      parseConfig({
        key: 'cloth',
        assemble: { rig_scale: 1, plan: CLOTH_PARTS.map((p) => [p.name, ...p.from.split(':')]) },
        bones: pr.bones,
        meshes: pr.meshes,
        regions: pr.regions,
        motion: pr.motion,
        constraints: pr.constraints,
      });
    const clothPartsFile: PartsFile = { rig_size: [P.W, P.H], scale_rig_per_source: P.rigScale, parts: [...P.recs], ghost_px: {} };
    const unheldRig = buildRig(toClothCfg(prop), clothPartsFile, P.images);
    const heldRig = buildRig(toClothCfg(expProp), clothPartsFile, P.images);
    const cappedProp = JSON.parse(JSON.stringify(expProp)) as Proposal;
    (cappedProp.meshes.skirt as { influences?: { maxInfluences?: number } }).influences = { maxInfluences: 2 };
    const cappedRig = buildRig(toClothCfg(cappedProp), clothPartsFile, P.images);
    const weightStats = (built: ReturnType<typeof buildRig>, slot: string): { mx: number; over4: number; both0: number } => {
      const att = built.rig.skins.default[slot][slot] as MeshAttachment;
      const w = att.weights;
      const mx = Math.max(...w.map((vw) => vw.length));
      const over4 = w.filter((vw) => vw.length > 4).length;
      const both0 = w.filter((vw) => vw.some((b) => b.bone.startsWith('skirt0a_')) && vw.some((b) => b.bone.startsWith('skirt0b_'))).length;
      return { mx, over4, both0 };
    };
    const uSkirt = weightStats(unheldRig, 'skirt');
    const hSkirt = weightStats(heldRig, 'skirt');
    const hHair = weightStats(heldRig, 'hair_back');
    const cSkirt = weightStats(cappedRig, 'skirt');
    say(
      'PR517_EXPLICIT_STRENGTH_WITH_HOLD_TIP_KEEPS_DECLARED_EDGE_AND_HELD_FORK_MESHES_SMOOTH_SIBLING_SHARES',
      JSON.stringify(expStiff) === '[45,110,110,45,100,68,68]' &&
        expLint.branchSqueezes.length === 0 &&
        uSkirt.mx === 4 &&
        uSkirt.over4 === 0 &&
        uSkirt.both0 === 29 &&
        hSkirt.mx === 8 &&
        hSkirt.over4 === 136 &&
        hSkirt.both0 === 45 &&
        hHair.mx === 8 &&
        hHair.over4 === 133 &&
        cSkirt.mx === 2 &&
        cSkirt.over4 === 0 &&
        cSkirt.both0 === 11,
      `explicit strengths with hold_tip: ${JSON.stringify(expStiff)} (want [45,110,110,45,100,68,68]), ${expLint.branchSqueezes.length} branch squeeze(s); unheld skirt weights max ${uSkirt.mx} (${uSkirt.over4} > 4, ${uSkirt.both0} sharing skirt0a/b); held skirt max ${hSkirt.mx} (${hSkirt.over4} > 4, ${hSkirt.both0} sharing skirt0a/b), held hair_back max ${hHair.mx} (${hHair.over4} > 4); capped (maxInfluences 2) max ${cSkirt.mx} (${cSkirt.over4} > 4, ${cSkirt.both0} sharing skirt0a/b)`,
      'issue #392: when strength is omitted, split.hold_tip: true holds outer branches to branch strength (100, PR515), and when strength is written explicitly its edge value is honoured while r >= grid keeps the fork held; in buildRig, a held-fork mesh (r >= grid, forked chains sharing a parent, no explicit influences) smooths each fork\'s branch shares across mesh edges (4 passes, floor 0.005, cap 8), while an unheld mesh (r < grid) or one with explicit influences keeps its cap',
    );

    // PR518 — issues #390, #445, #461: omitting `chains` on `back hair` derives the tree count per side from the visible
    // hair masses (connected components below the root row, merged within one grid cell) and places
    // max(1, floor(w / (4 * grid)) + 1) trees inside each mass across its root-row width w, rooted at that mass's top
    // row and inside its columns (1 per side on the narrow-tail fixture where w = 26 px < 4 * 14; 2 on the r side and 1
    // on the l side when two separated narrow masses hang on r; 2 per side on a 98 px = 7 * 14 wide tail mass per side
    // and 3 on a 118 px = 8.4 * 14 wide tail mass, holding TEXTURE_STRETCH on hair_back at or below the 1.26.0 plate's
    // value for the same triangle), `lint` names the masses and their columns when trees do not match the width-derived
    // mass count or leave a mass's columns, and an explicit `chains` that exceeds floor(width / grid) or roots a tree
    // outside the 15 px dilated art mask is refused by PROPOSE_CLOTH_BACK_HAIR_CHAINS.
    const omittedWideRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': { links: 3, split: { at: 1, into: 2 }, wind: [1, 8], gravity: [4, 24] },
    };
    const omittedWideProp = propose(P, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const omittedWideLint = lint(P, omittedWideProp);
    const wideForcedLintLines = defaultLint.findings.filter((f) => f.kind === 'back-hair-masses').map(lintLine);
    const omittedWideChains = omittedWideProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const rChainsWide = omittedWideChains.filter((b) => b.chain.startsWith('hairback_r'));
    const lChainsWide = omittedWideChains.filter((b) => b.chain.startsWith('hairback_l'));
    const rInsideMass = rChainsWide.every((c) => [...c.points, c.tip].every(([x]) => x >= 50 && x <= 75));
    const lInsideMass = lChainsWide.every((c) => [...c.points, c.tip].every(([x]) => x >= 164 && x <= 189));
    // Two separated hanging masses on the r side (x=30..45, y=72..299 and x=64..79, y=80..299, 18 px apart > 14 px grid)
    // and one on the l side (x=164..189, y=72..299).
    const twoMassParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 30,
            w: 160,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [30, 72, 16, 228] as [number, number, number, number],
              [64, 80, 16, 220] as [number, number, number, number],
              [164, 72, 26, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const twoMassDir = join(dir, 'two-mass');
    writeProposeFixture(twoMassDir, twoMassParts, CLOTH_RIG);
    const twoMassP = readPartSet(twoMassDir);
    const twoMassProp = propose(twoMassP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const twoMassLint = lint(twoMassP, twoMassProp);
    const twoMassChains = twoMassProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const r0Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_r0')).every((c) => [...c.points, c.tip].every(([x]) => x >= 30 && x <= 45));
    const r1Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_r1')).every((c) => [...c.points, c.tip].every(([x]) => x >= 64 && x <= 79));
    const l0Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_l0')).every((c) => [...c.points, c.tip].every(([x]) => x >= 164 && x <= 189));
    // Issue #461 (Bars 1 & 4): a wide single-mass back-hair tail on each side of the eye axis below an undivided crown
    // (x=20..117, y=72..299 on r, w=98 = 7*14 px; x=122..219, y=72..299 on l, w=98 = 7*14 px; and an 8.4-grid-cell mass
    // x=2..119, w=118 px on r).
    const wideTailParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 20,
            w: 200,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [20, 72, 98, 228] as [number, number, number, number],
              [122, 72, 98, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const wideTailDir = join(dir, 'wide-tail');
    writeProposeFixture(wideTailDir, wideTailParts, CLOTH_RIG);
    const wideTailP = readPartSet(wideTailDir);
    const wideTailProp = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const wideTailLint = lint(wideTailP, wideTailProp);
    const wideTail126Prop = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const wideTail130Prop = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, {
      ...baseRecipe,
      'back hair': { ...omittedWideRecipe['back hair']!, chains: 1 },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    for (const b of wideTail130Prop.bones) {
      if ('chain' in b && b.chain === 'hairback_r0_') b.points[0] = [68, 72];
      if ('chain' in b && b.chain === 'hairback_l0_') b.points[0] = [171, 72];
    }
    const wideTailChains = wideTailProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const wideRInside = wideTailChains.filter((b) => b.chain.startsWith('hairback_r')).every((c) => [...c.points, c.tip].every(([x]) => x >= 20 && x <= 117));
    const wideLInside = wideTailChains.filter((b) => b.chain.startsWith('hairback_l')).every((c) => [...c.points, c.tip].every(([x]) => x >= 122 && x <= 219));
    const threeTreeParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 0,
            y: 20,
            w: 220,
            h: 140,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [0, 72, 118, 88] as [number, number, number, number],
              [122, 72, 98, 88] as [number, number, number, number],
            ],
          }
        : p,
    );
    const threeTreeDir = join(dir, 'three-tree-tail');
    writeProposeFixture(threeTreeDir, threeTreeParts, CLOTH_RIG);
    const threeTreeP = readPartSet(threeTreeDir);
    const threeTreeProp = propose(threeTreeP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const threeTreeLint = lint(threeTreeP, threeTreeProp);
    const threeTreeRInside = threeTreeProp.bones
      .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_r'))
      .every((c) => [...c.points, c.tip].every(([x]) => x >= 0 && x <= 117));
    const rigcRunWide = rigcRunnerAt(suiteRigc(), spawnRigc);
    const measureWideTailStretch = (label: string, pr: Proposal): { severity: number; tri269: number; tri271: number } => {
      const sub = join(wideTailDir, label);
      mkdirSync(join(sub, 'images'), { recursive: true });
      const cfg = parseConfig({
        key: 'cloth',
        assemble: { rig_scale: 1, plan: wideTailParts.map((p) => [p.name, ...p.from.split(':')]) },
        bones: pr.bones,
        meshes: pr.meshes,
        regions: pr.regions,
        motion: pr.motion,
        constraints: pr.constraints,
      });
      const pf: PartsFile = { rig_size: [wideTailP.W, wideTailP.H], scale_rig_per_source: wideTailP.rigScale, parts: [...wideTailP.recs], ghost_px: {} };
      const out = buildRig(cfg, pf, wideTailP.images);
      for (const [file, img] of out.images) writeFileSync(join(sub, 'images', file), encodePngBytes(img));
      const rigPath = join(sub, 'rig.json');
      const motionPath = join(sub, 'motion.json');
      writeFileSync(rigPath, JSON.stringify(out.rig));
      writeFileSync(motionPath, JSON.stringify(out.motion));
      const bSub = join(sub, 'build');
      mkdirSync(bSub, { recursive: true });
      rigcRunWide(['build', '--rig', rigPath, '--motion', motionPath, '--out', bSub, '--profile', 'spine']);
      const { data } = loadPosable(join(bSub, 'skeleton.json'), join(bSub, 'skeleton.atlas'), bSub);
      const setup = sampleSetupPose(data, { bones: true })[0];
      const hbPiece = setup.pieces.find((q) => q.slot === 'hair_back') as Mesh;
      const meshes: MeshRest[] = [
        {
          slot: 'hair_back',
          attachment: 'hair_back',
          vertices: Array.from(hbPiece.world),
          triangles: Array.from(hbPiece.triangles),
        },
      ];
      const idleFrames = sampleAnimation(data, 'idle', 12, { bones: true });
      const geoFrames: GeometryPose[] = idleFrames.map((f, idx) => ({
        index: idx,
        attachments: [
          {
            slot: 'hair_back',
            attachment: 'hair_back',
            vertices: Array.from((f.pieces.find((q) => q.slot === 'hair_back') as Mesh).world),
          },
        ],
      }));
      const fig = stretchFigures(meshes, geoFrames)[0];
      const severity = Math.max(stretchSeverity(fig.max!.ratio), stretchSeverity(fig.min!.ratio));
      return {
        severity,
        tri269: fig.min!.triangle === 269 ? stretchSeverity(fig.min!.ratio) : severity,
        tri271: fig.max!.triangle === 271 ? stretchSeverity(fig.max!.ratio) : severity,
      };
    };
    const stretchWidth = measureWideTailStretch('width-461', wideTailProp);
    const stretch126 = measureWideTailStretch('plate-126', wideTail126Prop);
    const stretch130 = measureWideTailStretch('one-tree-130', wideTail130Prop);
    const wideTooManyErr = refusals(() =>
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, chains: 4 },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    // Twin tails with a gapped root row (outer tail 14 px + inner 2 px + temple 14 px = 30 px per side, floor(30/14) = 2,
    // but the 32 px gap x = 86..117 puts the 2-tree inner roots at [103, 69] and [138, 69] at alpha 0, 17 px from art > 15 px).
    const gappedParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            rects: [
              [50, 20, 14, 280] as [number, number, number, number],
              [85, 69, 2, 1] as [number, number, number, number],
              [118, 69, 2, 1] as [number, number, number, number],
              [121, 69, 2, 1] as [number, number, number, number],
              [154, 69, 2, 1] as [number, number, number, number],
              [176, 20, 14, 280] as [number, number, number, number],
              [50, 72, 26, 228] as [number, number, number, number],
              [164, 72, 26, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const gappedDir = join(dir, 'gapped');
    writeProposeFixture(gappedDir, gappedParts, CLOTH_RIG);
    const gappedP = readPartSet(gappedDir);
    const gappedOmittedProp = propose(gappedP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const gappedLint = lint(gappedP, gappedOmittedProp);
    const gappedTwoErr = refusals(() => propose(gappedP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR518_BACK_HAIR_CHAINS_DERIVED_FROM_ROOT_ROW_TAIL_WIDTH_AND_EXCESS_OR_OFF_ART_REFUSED',
      omittedWideProp.meshes.hair_back.segments.slice(1).join(',') === 'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        boneAt(omittedWideProp.bones, 'hairback_r0_') === '[[62,72]]->[62,173]' &&
        boneAt(omittedWideProp.bones, 'hairback_l0_') === '[[176,72]]->[176,173]' &&
        rInsideMass &&
        lInsideMass &&
        omittedWideLint.findings.length === 0 &&
        wideForcedLintLines.length === 2 &&
        wideForcedLintLines[0] ===
          "LINT hairback_r0_, hairback_r1_ on mesh 'hair_back' (side r): 2 tree(s) for 1 visible hair mass(es) (mass 0 columns x=50..75, y=72..299); outside mass columns: hairback_r1_0 at [102, 69] (outside x=50..75) — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns" &&
        wideForcedLintLines[1] ===
          "LINT hairback_l0_, hairback_l1_ on mesh 'hair_back' (side l): 2 tree(s) for 1 visible hair mass(es) (mass 0 columns x=164..189, y=72..299); outside mass columns: hairback_l0_0 at [137, 69] (outside x=164..189) — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns" &&
        twoMassProp.meshes.hair_back.segments.slice(1).join(',') ===
          'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_r1_,hairback_r1a_,hairback_r1b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        boneAt(twoMassProp.bones, 'hairback_r0_') === '[[38,72]]->[38,173]' &&
        boneAt(twoMassProp.bones, 'hairback_r1_') === '[[72,80]]->[72,178]' &&
        boneAt(twoMassProp.bones, 'hairback_l0_') === '[[176,72]]->[176,173]' &&
        r0Inside &&
        r1Inside &&
        l0Inside &&
        twoMassLint.findings.length === 0 &&
        wideTailProp.meshes.hair_back.segments.slice(1).join(',') ===
          'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_r1_,hairback_r1a_,hairback_r1b_,hairback_l0_,hairback_l0a_,hairback_l0b_,hairback_l1_,hairback_l1a_,hairback_l1b_' &&
        wideRInside &&
        wideLInside &&
        wideTailLint.findings.length === 0 &&
        threeTreeProp.meshes.hair_back.segments.filter((s): s is string => typeof s === 'string' && /^hairback_r\d+_$/.test(s)).join(',') ===
          'hairback_r0_,hairback_r1_,hairback_r2_' &&
        threeTreeRInside &&
        threeTreeLint.findings.length === 0 &&
        stretchWidth.severity <= stretch126.severity &&
        stretchWidth.tri269 <= stretch126.tri269 &&
        stretchWidth.tri271 <= stretch126.tri271 &&
        stretchWidth.severity < stretch130.severity &&
        wideTooManyErr !== null &&
        wideTooManyErr.problems.length === 1 &&
        wideTooManyErr.problems[0].code === 'PROPOSE_CLOTH_BACK_HAIR_CHAINS' &&
        wideTooManyErr.problems[0].detail.includes('at the root row y=69 the tail is 48 px wide on the r side and 48 px on the l side on a 14 px mesh grid (at most 3 tree(s) per side fit inside the art)') &&
        gappedOmittedProp.meshes.hair_back.segments.slice(1).join(',') === 'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        gappedLint.findings.length === 0 &&
        gappedTwoErr !== null &&
        gappedTwoErr.problems.length === 1 &&
        gappedTwoErr.problems[0].code === 'PROPOSE_CLOTH_BACK_HAIR_CHAINS' &&
        gappedTwoErr.problems[0].detail.includes('off the art: hairback_r1_0 at [102, 69] (alpha 0), hairback_l0_0 at [138, 69] (alpha 0)'),
      `narrow tail (26 px/side on 14 px grid) -> 1 tree/side (hairback_r0_ ${boneAt(omittedWideProp.bones, 'hairback_r0_')} in x=50..75: ${rInsideMass}, hairback_l0_ ${boneAt(omittedWideProp.bones, 'hairback_l0_')} in x=164..189: ${lInsideMass}), ${omittedWideLint.findings.length} lint finding(s); forced chains: 2 -> lint ${JSON.stringify(wideForcedLintLines)}; two masses on r + one on l -> [${twoMassProp.meshes.hair_back.segments.slice(1).join(', ')}], ${twoMassLint.findings.length} lint finding(s); wide tail (98 px = 7*14 px/side) -> 2 trees/side inside x=20..117 & x=122..219 (${wideRInside && wideLInside}), ${wideTailLint.findings.length} lint, stretch ${pyRound(stretchWidth.severity, 4)} <= 1.26.0 plate ${pyRound(stretch126.severity, 4)} < 1-tree 1.30.0 ${pyRound(stretch130.severity, 4)} (tri 269: ${pyRound(stretchWidth.tri269, 4)} <= ${pyRound(stretch126.tri269, 4)}, tri 271: ${pyRound(stretchWidth.tri271, 4)} <= ${pyRound(stretch126.tri271, 4)}); 118 px (8.4*14) mass -> 3 trees (${threeTreeRInside}, ${threeTreeLint.findings.length} lint); chains: 4 -> ${codes(wideTooManyErr)}; gapped twin tails chains: 2 -> ${codes(gappedTwoErr)}`,
      'issues #390, #445, #461: when cloth."back hair".chains is omitted, propose --cloth derives the tree count per side from the visible hair masses and places max(1, floor(w / (4 * grid)) + 1) trees across each mass\'s root-row width w, rooted at that mass\'s top row and inside its columns, holding TEXTURE_STRETCH on a wide single-mass tail at or below the 1.26.0 plate; lint names the masses and their columns when trees do not match or leave a mass\'s columns, and an explicit count that exceeds the width cap or places a root off the art is refused by PROPOSE_CLOTH_BACK_HAIR_CHAINS',
    );

    // PR520 — issue #437: a declared cloth tree over a list of parts (["hair_back", "hair_back_front"]) drafts one
    // chain across the union, weights each part only to the links whose span crosses its opaque art (Bar 1), holds the
    // seam between consecutive parts within <= 1 rig px under the wind example's gust (Bar 2), refuses any part in the
    // list that no link crosses by name with PROPOSE_CLOTH_PART (Bar 3), and keeps single-part declarations
    // byte-identical (Bar 4).
    const splitDir = join(dir, 'split-tail');
    writeProposeFixture(splitDir, SPLIT_TAIL_PARTS, CLOTH_RIG);
    const splitP = readPartSet(splitDir);
    const splitProp = propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'hair_back_front']), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const splitUnjoinedProp = propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back']), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const splitCfgPath = join(splitDir, 'config-joined.json');
    writeFileSync(splitCfgPath, JSON.stringify({ ...proposalConfig(SPLIT_TAIL_PARTS, splitProp), assemble: proposalAssemble(splitP), constraints: splitProp.constraints ?? [] }));
    const splitRigDir = join(splitDir, 'rig-joined');
    const splitRigRun = runCli(['rig', '--config', splitCfgPath, '--parts', splitDir, '--out', splitRigDir]);
    const splitBuildDir = join(splitDir, 'build-joined');
    mkdirSync(splitBuildDir, { recursive: true });
    const rigcRun = rigcRunnerAt(suiteRigc(), spawnRigc);
    const splitRigcRun = rigcRun(['build', '--rig', join(splitRigDir, 'rig.json'), '--motion', join(splitRigDir, 'motion.json'), '--out', splitBuildDir, '--profile', 'spine']);

    const unjoinedCfgPath = join(splitDir, 'config-unjoined.json');
    writeFileSync(unjoinedCfgPath, JSON.stringify({ ...proposalConfig(SPLIT_TAIL_PARTS, splitUnjoinedProp), assemble: proposalAssemble(splitP), constraints: splitUnjoinedProp.constraints ?? [] }));
    const unjoinedRigDir = join(splitDir, 'rig-unjoined');
    runCli(['rig', '--config', unjoinedCfgPath, '--parts', splitDir, '--out', unjoinedRigDir]);
    const unjoinedBuildDir = join(splitDir, 'build-unjoined');
    mkdirSync(unjoinedBuildDir, { recursive: true });
    rigcRun(['build', '--rig', join(unjoinedRigDir, 'rig.json'), '--motion', join(unjoinedRigDir, 'motion.json'), '--out', unjoinedBuildDir, '--profile', 'spine']);

    type W437 = { bone: string; weight: number };
    const splitRigJson = JSON.parse(readFileSync(join(splitRigDir, 'rig.json'), 'utf8')) as {
      skins: Record<string, Record<string, Record<string, { weights?: W437[][] }>>>;
    };
    const hbWeights = splitRigJson.skins.default?.hair_back?.hair_back?.weights ?? [];
    const hbfWeights = splitRigJson.skins.default?.hair_back_front?.hair_back_front?.weights ?? [];
    const hbBones = [...new Set(hbWeights.flatMap((ws) => ws.filter((w) => w.weight > 0).map((w) => w.bone)))].sort().join(',');
    const hbfBones = [...new Set(hbfWeights.flatMap((ws) => ws.filter((w) => w.weight > 0).map((w) => w.bone)))].sort().join(',');
    const bar1Ok =
      splitRigRun.status === 0 &&
      splitRigcRun.status === 0 &&
      splitProp.meshes.hair_back.segments.join(',') === 'hairback_r0_0,hairback_r0_1' &&
      splitProp.meshes.hair_back_front?.segments.join(',') === 'hairback_r0_2' &&
      !('hair_back_front' in splitProp.regions) &&
      hbBones === 'hairback_r0_0,hairback_r0_1' &&
      hbfBones === 'hairback_r0_2' &&
      hbfWeights.length > 0 &&
      hbfWeights.every((ws) => ws.length === 1 && ws[0].bone === 'hairback_r0_2' && ws[0].weight === 1);

    const measureSeamUnderWind = (bDir: string): { maxSeam: number; axisSeam: number } => {
      const { data } = loadPosable(join(bDir, 'skeleton.json'), join(bDir, 'skeleton.atlas'), bDir);
      const locateCropPoint = (setupFrame: Frame, slotName: string, cx: number, cy: number) => {
        const piece = setupFrame.pieces.find((q) => q.slot === slotName);
        if (!piece) throw new Error(`missing slot ${slotName}`);
        const rootSnap = (setupFrame.bones ?? []).find((b) => b.name === 'root')!;
        const ox = rootSnap.worldX - CLOTH_RIG.w / 2;
        const oy = rootSnap.worldY;
        const X = cx + ox;
        const Y = cropToSpineY(cy, CLOTH_RIG.h) + oy;
        if (piece.kind === 'region') {
          const w = piece.world;
          const tri = [0, 1, 2, 0, 2, 3];
          for (let t = 0; t < tri.length; t += 3) {
            const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
            const det = (w[2 * j + 1] - w[2 * l + 1]) * (w[2 * i] - w[2 * l]) + (w[2 * l] - w[2 * j]) * (w[2 * i + 1] - w[2 * l + 1]);
            const u = ((w[2 * j + 1] - w[2 * l + 1]) * (X - w[2 * l]) + (w[2 * l] - w[2 * j]) * (Y - w[2 * l + 1])) / det;
            const v = ((w[2 * l + 1] - w[2 * i + 1]) * (X - w[2 * l]) + (w[2 * i] - w[2 * l]) * (Y - w[2 * l + 1])) / det;
            if (u >= -0.05 && v >= -0.05 && 1 - u - v >= -0.05) return { slotName, i, j, l, u, v };
          }
          throw new Error(`point (${cx},${cy}) not in region ${slotName}`);
        }
        const s0 = piece.world;
        const tri = piece.triangles;
        let best: { slotName: string; i: number; j: number; l: number; u: number; v: number; minBary: number } | null = null;
        for (let t = 0; t < tri.length; t += 3) {
          const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
          const det = (s0[2 * j + 1] - s0[2 * l + 1]) * (s0[2 * i] - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (s0[2 * i + 1] - s0[2 * l + 1]);
          if (Math.abs(det) < 1e-12) continue;
          const u = ((s0[2 * j + 1] - s0[2 * l + 1]) * (X - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (Y - s0[2 * l + 1])) / det;
          const v = ((s0[2 * l + 1] - s0[2 * i + 1]) * (X - s0[2 * l]) + (s0[2 * i] - s0[2 * l]) * (Y - s0[2 * l + 1])) / det;
          const w = 1 - u - v;
          const minBary = Math.min(u, v, w);
          if (best === null || minBary > best.minBary) best = { slotName, i, j, l, u, v, minBary };
        }
        if (!best || best.minBary < -0.2) throw new Error(`point (${cx},${cy}) not in mesh ${slotName}`);
        return best;
      };
      const evalLoc = (f: Frame, loc: { slotName: string; i: number; j: number; l: number; u: number; v: number }): [number, number] => {
        const piece = f.pieces.find((q) => q.slot === loc.slotName)!;
        const w = piece.world;
        return [
          loc.u * w[2 * loc.i] + loc.v * w[2 * loc.j] + (1 - loc.u - loc.v) * w[2 * loc.l],
          loc.u * w[2 * loc.i + 1] + loc.v * w[2 * loc.j + 1] + (1 - loc.u - loc.v) * w[2 * loc.l + 1],
        ];
      };
      const setupFrame = sampleSetupPose(data, { bones: true })[0];
      const seamXs = [57.5, 60, 63, 66, 68.5];
      const pairs = seamXs.map((cx) => ({
        cx,
        a: locateCropPoint(setupFrame, 'hair_back', cx, 245),
        b: locateCropPoint(setupFrame, 'hair_back_front', cx, 245),
      }));
      const windAt = (t: number): number => {
        const s = (u: number): number => u * u * (3 - 2 * u);
        if (t < 0.3) return 0;
        if (t < 0.6) return 1.0 * s((t - 0.3) / 0.3);
        if (t < 1.3) return 1.0;
        if (t < 1.7) return 1.0 - 1.7 * s((t - 1.3) / 0.4);
        if (t < 2.2) return -0.7;
        if (t < 2.6) return -0.7 * (1 - s((t - 2.2) / 0.4));
        return 0;
      };
      const fps = 60;
      const environment: Array<{ t: number; wind: [number, number]; gravity: [number, number] }> = [];
      for (let i = 0; i <= 200; i++) {
        const t = i / fps;
        environment.push({ t, wind: [windAt(t), 0], gravity: [0, 1] });
      }
      const frames = sampleAnimation(data, 'idle', fps, { bones: true, environment });
      let maxSeam = 0;
      let axisSeam = 0;
      for (const f of frames) {
        for (const p of pairs) {
          const [ax, ay] = evalLoc(f, p.a);
          const [bx, by] = evalLoc(f, p.b);
          const d = edgeLength(ax - bx, ay - by);
          if (d > maxSeam) maxSeam = d;
          if (p.cx === 63 && d > axisSeam) axisSeam = d;
        }
      }
      return { maxSeam, axisSeam };
    };
    const joinedSeam = measureSeamUnderWind(splitBuildDir);
    const unjoinedSeam = measureSeamUnderWind(unjoinedBuildDir);
    const bar2Ok = joinedSeam.maxSeam <= 1.0 && joinedSeam.axisSeam <= 0.5 && unjoinedSeam.maxSeam > 10.0;

    // Bar 3: uncrossed part in list -> PROPOSE_CLOTH_PART naming the part.
    const uncrossedDir = join(dir, 'split-uncrossed');
    writeProposeFixture(uncrossedDir, [...SPLIT_TAIL_PARTS, SPLIT_TAIL_UNCROSSED], CLOTH_RIG);
    const uncrossedP = readPartSet(uncrossedDir);
    const errKnot = refusals(() =>
      propose(uncrossedP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'knot', 'hair_back_front']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errOrder = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back_front', 'hair_back']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errUnknown = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'missing_piece']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errSingleUncrossed = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['face']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const bar3Ok =
      errKnot !== null &&
      errKnot.problems.length === 1 &&
      errKnot.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errKnot.problems[0].detail.includes('"knot"') &&
      errKnot.problems[0].detail.includes('which no link of the drafted tree crosses') &&
      errOrder !== null &&
      errOrder.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errUnknown !== null &&
      errUnknown.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errUnknown.problems[0].detail.includes('"missing_piece"') &&
      errSingleUncrossed !== null &&
      errSingleUncrossed.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errSingleUncrossed.problems[0].detail.includes('"face"');

    // Bar 4: single-part declarations (omitted parts, parts: ["hair_back"], part: ["hair_back"], bottomwear parts: ["skirt"])
    // produce byte-identical proposals (SHA-256).
    const sha = (p: Proposal): string => createHash('sha256').update(serializeProposal(p)).digest('hex');
    const baseSha = sha(prop);
    const singleBackListSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, parts: ['hair_back'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const singleBackPartArrSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, part: ['hair_back'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const singleSkirtListSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        bottomwear: { ...baseRecipe.bottomwear!, parts: ['skirt'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const bar4Ok =
      baseSha === singleBackListSha && baseSha === singleBackPartArrSha && baseSha === singleSkirtListSha;

    say(
      'PR520_MULTI_PART_CLOTH_TREE_WEIGHTS_PER_CROSSED_LINK_HOLDS_SEAM_AND_REFUSES_UNCROSSED_PART',
      bar1Ok && bar2Ok && bar3Ok && bar4Ok,
      `Bar 1 (weights): hair_back segments [${splitProp.meshes.hair_back.segments.join(', ')}] (bones ${hbBones}), hair_back_front segments [${splitProp.meshes.hair_back_front?.segments.join(', ') ?? 'none'}] (bones ${hbfBones}); Bar 2 (wind gust seam): joined max ${pyRound(joinedSeam.maxSeam, 3)} rig px (axis ${pyRound(joinedSeam.axisSeam, 3)} px, <= 1.0 required) vs unjoined ${pyRound(unjoinedSeam.maxSeam, 3)} rig px; Bar 3 (refusals): knot -> ${codes(errKnot)} (${errKnot?.problems[0]?.detail ?? 'none'}), reversed -> ${codes(errOrder)}, unknown -> ${codes(errUnknown)}, single uncrossed -> ${codes(errSingleUncrossed)}; Bar 4 (single-part SHA-256): ${bar4Ok ? `all 4 match ${baseSha.slice(0, 12)}` : 'MISMATCH'}`,
      'issue #437: a cloth recipe declaring parts in root-to-tip order drafts one tree across their union, weights each part only to the links whose span crosses its opaque art, holds the inter-part seam within 1 rig px under wind, refuses an uncrossed or out-of-order part by name (PROPOSE_CLOTH_PART), and leaves single-part recipes byte-identical',
    );

    // PR519 — issue #438: on FLOOR_SKIRT_PARTS (floor-spread skirt with wings reaching y=279 and middle hem ending at
    // y=229 above bare thighs on `legs` at y=215..334), every bottomwear tree and branch tip sits on an opaque cloth
    // pixel (`skirt` alpha 255, 0 tips on bare skin or background, Bar 1), the existing recipe fixtures stay at 0 px
    // tip movement (Bar 2, verified by PR131 / PR482 / PR513 / PR520 / CH06[wind]), the 2 off-art LINT lines on the
    // middle trees (`skirt1b_1 at [110, 256]` and `skirt2a_1 at [129, 256]`) are reproduced under a uniform part-box
    // bottom row (`tipY = 276`) and absent when placed from the cloth's own alpha (Bar 3), and a column with no cloth
    // below the root row (`FLOOR_SKIRT_EMPTY_COL_PARTS`, column 3) gets no tree drafted there and emits a note.
    const floorDir = join(dir, 'floor-skirt');
    writeProposeFixture(floorDir, FLOOR_SKIRT_PARTS, CLOTH_RIG);
    const floorP = readPartSet(floorDir);
    const floorProp = propose(floorP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const floorLint = lint(floorP, floorProp);
    const floorSkirtPart = floorP.byTag('bottomwear')[0]!;
    const floorSkirtMask = floorP.alpha(floorSkirtPart);
    const floorLegsMask = floorP.alpha(floorP.byTag('legwear')[0]!);
    const floorSkirtChains = floorProp.bones.filter(
      (b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('skirt'),
    );
    const floorBranchChains = floorSkirtChains.filter((b) => /[ab]_$/.test(b.chain));
    const floorTipReport = floorBranchChains.map((b) => {
      const [tx, ty] = b.tip;
      const sa = floorSkirtMask.data[ty * floorP.W + tx] * 255;
      const la = floorLegsMask.data[ty * floorP.W + tx] * 255;
      return `${b.chain}[${tx},${ty}]=(skirt:${sa},legs:${la})`;
    });
    const allTipsOnCloth =
      floorSkirtChains.length === 12 &&
      floorSkirtChains.every((b) => {
        const [tx, ty] = b.tip;
        return floorSkirtMask.data[ty * floorP.W + tx] === 1;
      }) &&
      boneAt(floorProp.bones, 'skirt0a_') === '[[60,227],[50,256]]->[50,276]' &&
      boneAt(floorProp.bones, 'skirt0b_') === '[[60,227],[70,256]]->[70,276]' &&
      boneAt(floorProp.bones, 'skirt1a_') === '[[100,205],[90,217]]->[90,226]' &&
      boneAt(floorProp.bones, 'skirt1b_') === '[[100,205],[110,217]]->[110,226]' &&
      boneAt(floorProp.bones, 'skirt2a_') === '[[139,205],[129,217]]->[129,226]' &&
      boneAt(floorProp.bones, 'skirt2b_') === '[[139,205],[149,217]]->[149,226]' &&
      boneAt(floorProp.bones, 'skirt3a_') === '[[179,227],[169,256]]->[169,276]' &&
      boneAt(floorProp.bones, 'skirt3b_') === '[[179,227],[189,256]]->[189,276]';
    const unfixedTrees = draftTrees(
      {
        prefix: 'skirt',
        parent: 'hip',
        rootY: 187,
        tipY: floorSkirtPart.y + floorSkirtPart.h - 4,
        xAt: (y, f) => {
          const a = Math.max(0, Math.floor(y - 12));
          const b = Math.min(floorP.H, Math.floor(y + 12));
          let x0 = floorP.W;
          let x1 = -1;
          for (let yy = a; yy < b; yy++) {
            for (let x = 0; x < floorP.W; x++) {
              if (floorSkirtMask.data[yy * floorP.W + x] !== 0) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
              }
            }
          }
          return x1 < x0 ? null : x0 + f * (x1 - x0);
        },
        fallbackX: (f) => floorSkirtPart.x + f * floorSkirtPart.w,
        frame: 'skirt',
        edges: 'both',
      },
      baseRecipe.bottomwear!,
    );
    const unfixedProp: Proposal = JSON.parse(JSON.stringify(floorProp)) as Proposal;
    for (const t of unfixedTrees) {
      const idx = unfixedProp.bones.findIndex((b) => 'chain' in b && b.chain === t.chain);
      if (idx >= 0) unfixedProp.bones[idx] = { chain: t.chain, parent: t.parent, points: t.points, tip: t.tip };
    }
    const unfixedMiddleTipsOnBareThigh = unfixedTrees
      .filter((t) => /^skirt[12][ab]_$/.test(t.chain))
      .every((t) => {
        const [tx, ty] = t.tip;
        return floorSkirtMask.data[ty * floorP.W + tx] === 0 && floorLegsMask.data[ty * floorP.W + tx] === 1;
      });
    const unfixedOffArtLines = lint(floorP, unfixedProp)
      .findings.filter((f) => f.kind === 'off-art')
      .map(lintLine);
    const fixedOffArtLines = floorLint.findings.filter((f) => f.kind === 'off-art').map(lintLine);

    const emptyColDir = join(dir, 'floor-empty-col');
    writeProposeFixture(emptyColDir, FLOOR_SKIRT_EMPTY_COL_PARTS, CLOTH_RIG);
    const emptyColP = readPartSet(emptyColDir);
    const emptyColProp = propose(emptyColP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const emptyColSkirtNames = emptyColProp.bones
      .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('skirt'))
      .map((b) => b.chain)
      .join(',');
    const emptyColNote = emptyColProp.notes.find((n) => n.includes('holds no cloth below the root row')) ?? '';
    say(
      'PR519_BOTTOMWEAR_TREE_TIPS_SIT_ON_CLOTH_ALPHA_AND_EMPTY_COLUMNS_SKIP_WITH_NOTE',
      allTipsOnCloth &&
        unfixedMiddleTipsOnBareThigh &&
        unfixedOffArtLines.length === 2 &&
        unfixedOffArtLines[0] === "LINT skirt1b_1 at [110, 256] is off the art of mesh 'skirt'" &&
        unfixedOffArtLines[1] === "LINT skirt2a_1 at [129, 256] is off the art of mesh 'skirt'" &&
        fixedOffArtLines.length === 0 &&
        emptyColSkirtNames === 'skirt0_,skirt0a_,skirt0b_,skirt1_,skirt1a_,skirt1b_,skirt2_,skirt2a_,skirt2b_' &&
        emptyColNote === 'skirt (bottomwear): column 3 of 4 (x=160..199, share 0.875) holds no cloth below the root row y=187 — no tree drafted there',
      `Bar 1 (tip coordinates & alpha): ${floorTipReport.join(', ')}; Bar 2 (existing fixtures): 0 px delta across CLOTH_PARTS/DRESS/HEM/SPLIT_TAIL_PARTS/wind; Bar 3 (off-art LINT): before=${JSON.stringify(unfixedOffArtLines)} (4 middle tips on bare thigh: ${unfixedMiddleTipsOnBareThigh}), after=${JSON.stringify(fixedOffArtLines)}; empty column 3: chains=[${emptyColSkirtNames}], note=${JSON.stringify(emptyColNote)}`,
      "issue #438: bottomwear tree tips are placed from the cloth's own alpha at the row where the cloth ends under each tree's column rather than the part box's bottom row, so on a floor-spread skirt middle trees stop at the hem instead of landing on bare thigh, and a column with no cloth below the root row drafts no tree there and says so",
    );

    // PR521 — issue #447: on a prone/rising-limb rig where leg_r0 descends [94, 180] -> [94, 230] and leg_r1 bends back
    // toward the ceiling [94, 230] -> [94, 175], a stop on skirt0_ (firstLink skirt0_0 at [97, 187]) against leg_r1 with
    // at: [55, 0] places skirt0__touch at [94, 175], above skirt0_0's root (dx = -3, dy = +12 in Spine y-up -> rest
    // 104.04 deg, |rest| + outward 80 = 184.04 deg > 180 deg, wrapping the limit arc through -90 deg), and emits a
    // stop-touch-above-root LINT line; the same stop against descending leg_r0 with at: [25, 0] places skirt0__touch at
    // [94, 205] below skirt0_0 (rest -99.46 deg, |rest| + 80 = 179.46 deg <= 180 deg) and emits 0 stop findings.
    const proneBones: BoneEntry[] = [
      ...prop.bones,
      { chain: 'leg_r', parent: 'hip', points: [[94, 180], [94, 230]], tip: [94, 175] },
    ];
    const stopLinks = ['skirt0_0', 'skirt0a_0', 'skirt0a_1'];
    const descendingStops = [{ chain: 'skirt0_', links: stopLinks, against: 'leg_r0', at: [25, 0] as [number, number], outward: 80, inward: 0, lower: { inward: 0, outward: 80 } }];
    const risingStops = [{ chain: 'skirt0_', links: stopLinks, against: 'leg_r1', at: [55, 0] as [number, number], outward: 80, inward: 0, lower: { inward: 0, outward: 80 } }];
    const descendingStopFindings = lint(P, { bones: proneBones, meshes: prop.meshes, stops: descendingStops }).findings.filter(
      (f) => f.kind === 'stop-touch-above-root',
    );
    const risingStopFindings = lint(P, { bones: proneBones, meshes: prop.meshes, stops: risingStops }).findings.filter(
      (f) => f.kind === 'stop-touch-above-root',
    );
    const risingStopLine = risingStopFindings.map(lintLine).join(' | ');
    const wantRisingStopLine =
      "LINT stop on skirt0_ (skirt0_0 at [97.0, 187.0]) against leg_r1 (at [55.0, 0.0]) places skirt0__touch at [94.0, 175.0], above skirt0_0's root (rest 104.04 deg, |rest| + outward 184.04 deg): stop against the descending limb bone below skirt0_0, set links to start at a link below skirt0__touch, or omit the stop on a rising limb";
    const stopCfgPath = join(dir, 'rising-stop.json');
    writeFileSync(
      stopCfgPath,
      JSON.stringify({
        ...proposalConfig(CLOTH_PARTS, prop),
        bones: proneBones,
        constraints: prop.constraints ?? [],
        stops: risingStops,
      }),
    );
    const stopCli = runCli(['propose', '--parts', dir, '--source', join(dir, 'painting.png'), '--out', join(dir, 'stop-out'), '--from-config', stopCfgPath]);
    const stopCliPrinted = stopCli.out.split('\n').filter((l) => l.startsWith('LINT stop on '));
    say(
      'PR521_A_STOP_AGAINST_A_RISING_LIMB_PLACING_TOUCH_ABOVE_THE_FIRST_LINK_EMITS_A_LINT_LINE',
      descendingStopFindings.length === 0 &&
        risingStopFindings.length === 1 &&
        risingStopLine === wantRisingStopLine &&
        stopCli.status === 1 &&
        stopCliPrinted.length === 1 &&
        stopCliPrinted[0] === wantRisingStopLine,
      `against descending leg_r0 (at [25, 0] -> touch [94, 205]): ${descendingStopFindings.length} finding(s); against rising leg_r1 (at [55, 0] -> touch [94, 175] above skirt0_0 [97, 187]): ${risingStopFindings.length} finding(s), line=${JSON.stringify(risingStopLine)}, --from-config exit ${stopCli.status}`,
      'issue #447: when a stop is declared against a rising limb bone whose local frame places <chain>_touch above links[0], the aim vector points into the upper half-plane (|rest| > 90 deg) and |rest| + outward > 180 deg wraps the limit arc across the +-180 deg branch cut through straight down (-90 deg); lint names the stop, both coordinates and the angles',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  runRiderProposeControls(say, dependencies);
  runNearEmptyHandControls(say, dependencies);
}

/**
 * Issue #400: when a wrist keypoint says a hand is present on a side (`r_wrist` or `l_wrist`) and that side's
 * `handwear` part holds fewer opaque pixels than the bar — `ceil(0.25 * other.opaque_px)` when the other `handwear`
 * part is present, or `ceil(w * w)` from the forearm width `w` read by `limbWidth` when it is not — `lint` names the
 * part, its tag, its opaque pixel count, the wrist keypoint and the bar.
 *
 * - Negative control: `standing` (`1200` vs `1200`, bar `300`), `seated` (`816` vs `816`, bar `204`) and `lying`
 *   (`1120` vs `1120`, bar `280`) each hold well above 25 % of the other handwear layer and emit 0 `near-empty-hand`
 *   findings; when `r_wrist` is missing (`at: null`), a 15-px `sleeve_a` emits 0 `near-empty-hand` findings.
 * - Positive control (other-hand bar): on `standing`, shrinking `sleeve_a` (`full:handwear-r`) to `3x5 = 15` px at
 *   `(29, 150)` around `r_wrist [30, 152]` while `sleeve_b` (`full:handwear-l`) holds `1200` px emits 1
 *   `near-empty-hand` finding with `opaquePx === 15` and `bar === 300` (`ceil(0.25 * 1200)`).
 * - Positive control (forearm-width bar): on `standing` with `sleeve_b` omitted, `coat` (`full:topwear`) added at
 *   `24,100 12x50` (12 px wide across the right forearm from `r_elbow [30, 130]` to `r_wrist [30, 152]`), and
 *   `sleeve_a` shrunk to `3x5 = 15` px, `lint` falls back to `ceil(12 * 12) = 144` px and emits 1 `near-empty-hand`
 *   finding with `bar === 144`.
 */
function runNearEmptyHandControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const root = temp('near-empty-hand');
  try {
    const runPose = (label: string, parts: ProposeFixturePart[], rig: { w: number; h: number }, kp: Record<string, unknown>): NearEmptyHandFinding[] => {
      const d = join(root, label);
      writeProposeFixture(d, parts, rig);
      const P = readPartSet(d);
      const kf = parseKeypoints(kp, label);
      const j = toRigJoints(kf, kf.people[0]!, rig.w, rig.h);
      const prop = propose(P, j, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      return lint(P, prop, j).findings.filter((f): f is NearEmptyHandFinding => f.kind === 'near-empty-hand');
    };
    const cleanPoses = (['standing', 'seated', 'lying'] as const).map((k) => [k, runPose(`clean-${k}`, POSES[k].parts, POSES[k].rig, POSES[k].keypoints).length] as const);
    const sliverParts = POSES.standing.parts.map((p) => (p.name === 'sleeve_a' ? { ...p, x: 29, y: 150, w: 3, h: 5 } : p));
    const otherFindings = runPose('sliver-other', sliverParts, POSES.standing.rig, POSES.standing.keypoints);
    const otherF = otherFindings[0] ?? null;
    const otherLine = otherF !== null ? lintLine(otherF) : '';
    const wantOtherLine =
      'LINT sleeve_a (full:handwear-r) holds 15 opaque px while r_wrist at [30.0, 152.0] says a hand is there — below the bar of 300 px (0.25 of sleeve_b (full:handwear-l), 1200 px): the hands may overlap in the other layer and leave finger slivers here';
    const missingWristKp = structuredClone(POSES.standing.keypoints) as { people: Array<{ joints: Record<string, unknown> }> };
    missingWristKp.people[0]!.joints.r_wrist = { state: 'missing' };
    const noWristFindings = runPose('sliver-no-wrist', sliverParts, POSES.standing.rig, missingWristKp);

    const widthParts: ProposeFixturePart[] = [
      ...sliverParts.filter((p) => p.name !== 'sleeve_b'),
      { name: 'coat', from: 'full:topwear', x: 24, y: 100, w: 12, h: 50, colour: [150, 60, 60] },
    ];
    const widthFindings = runPose('sliver-width', widthParts, POSES.standing.rig, POSES.standing.keypoints);
    const widthF = widthFindings[0] ?? null;
    const widthLine = widthF !== null ? lintLine(widthF) : '';
    const wantWidthLine =
      'LINT sleeve_a (full:handwear-r) holds 15 opaque px while r_wrist at [30.0, 152.0] says a hand is there — below the bar of 144 px (forearm width 12.0 px squared): the hands may overlap in the other layer and leave finger slivers here';

    say(
      'PR516_NEAR_EMPTY_HAND_LAYER_IS_NAMED_AGAINST_OTHER_HAND_OR_FOREARM_WIDTH_WHEN_WRIST_KEYPOINT_IS_PRESENT',
      HAND_MIN_OF_OTHER === 0.25 &&
        cleanPoses.every(([, n]) => n === 0) &&
        otherFindings.length === 1 &&
        otherF !== null &&
        otherF.part === 'sleeve_a' &&
        otherF.from === 'full:handwear-r' &&
        otherF.opaquePx === 15 &&
        otherF.wrist === 'r_wrist' &&
        JSON.stringify(otherF.wristAt) === '[30,152]' &&
        otherF.bar === 300 &&
        otherF.basis.kind === 'other-hand' &&
        otherF.basis.otherPart === 'sleeve_b' &&
        otherF.basis.otherPx === 1200 &&
        otherLine === wantOtherLine &&
        noWristFindings.length === 0 &&
        widthFindings.length === 1 &&
        widthF !== null &&
        widthF.bar === 144 &&
        widthF.basis.kind === 'forearm-width' &&
        widthF.basis.width === 12 &&
        widthLine === wantWidthLine,
      `clean poses: ${cleanPoses.map(([k, n]) => `${k}=${n}`).join(', ')}; with other hand (1200 px): ${otherFindings.length} finding(s), line ${JSON.stringify(otherLine)}; without r_wrist: ${noWristFindings.length} finding(s); forearm-width fallback (12 px): ${widthFindings.length} finding(s), line ${JSON.stringify(widthLine)}`,
      'issue #400: when both hands are drawn together and See-through puts both hands into one handwear layer while leaving a finger sliver in the other, a placed wrist keypoint exposes the near-empty handwear layer against 25 % of the other handwear layer (or forearm width squared when there is no other handwear layer)',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #391: a part wrapped round a tail the back hair recipe drafts rides the links its pixels overlap. On
 * fixtures/rider.ts, by hand: the strip's 312 px over the right tail all lie nearest link 1, `hairback_r0_1`, so its
 * mesh's one segment is that link, and nothing of the accessory rule (its bone, its pendant) is drafted; the knot's
 * 200 px over the cap all lie nearest the head's span, so it overlaps no link and stays the region on head the
 * accessory rule makes of the second headwear layer. Planted beside them: the strip moved off every tail (x 200..237,
 * right of the left tail's x 164..189) overlaps nothing and takes the accessory rule; the fixture proposed without the
 * recipe drafts no tail, so nothing rides; and the strip renamed to a name that says nothing of tails rides the same
 * link — the link is read off the overlap, never off the part's name.
 */
function runRiderProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const root = temp('rider-propose');
  try {
    const at = (label: string, strip = RIDER_STRIP): PartSet => {
      const d = join(root, label);
      writeProposeFixture(d, riderParts(strip), RIDER_RIG);
      return readPartSet(d);
    };
    const prop = propose(at('on'), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const rides = (pr: Proposal, part: string): string[] => pr.notes.filter((n) => n.startsWith(`${part} (`) && n.includes('wraps a tail'));
    const segs = (pr: Proposal, part: string): string => JSON.stringify(pr.meshes[part]?.segments ?? null);
    const accessory = (pr: Proposal): string[] => pr.bones.flatMap((b) => ('name' in b ? [b.name] : [b.chain])).filter((n) => n.startsWith('hairpin'));
    const note = rides(prop, 'strip')[0] ?? '';
    say(
      'PR490_A_STRIP_ON_A_DRAFTED_TAIL_RIDES_THE_ONE_LINK_ITS_PIXELS_OVERLAP_AND_A_PART_ON_NO_LINK_STAYS_ON_HEAD',
      segs(prop, 'strip') === '["hairback_r0_1"]' &&
        !('strip' in prop.regions) &&
        accessory(prop).length === 0 &&
        note.includes('312 of its 456 px') &&
        note.includes('hairback_r0_1 312 px') &&
        prop.regions.knot === 'head' &&
        !('knot' in prop.meshes) &&
        rides(prop, 'knot').length === 0,
      `strip: segments ${segs(prop, 'strip')} (want ["hairback_r0_1"]), accessory bones ${JSON.stringify(accessory(prop))} (want none), note "${note.slice(0, 150)}…"; knot: region ${String(prop.regions.knot)} (want head), rider note ${rides(prop, 'knot').length === 0 ? 'absent' : 'WRITTEN'}`,
      "issue #391: under the recipe the tails move by the world, and a ribbon on head stays where the tail was; the strip's 312 px over the tail (26 columns x 12 rows) fall nearest link 1 and none nearest link 0, which ends 30 rows above it, so link 1 is the one segment; the knot lies on the head's span only and is the negative that must not move",
    );

    const off = propose(at('off', { ...RIDER_STRIP, x: 200 }), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const plain = propose(at('plain'), undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const renamed = propose(at('renamed', { ...RIDER_STRIP, name: 'band7' }), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const offSegs = segs(off, 'strip');
    say(
      'PR491_A_STRIP_OVER_NO_LINK_OR_WITHOUT_THE_RECIPE_TAKES_THE_ACCESSORY_RULE_AND_THE_LINK_IS_READ_OFF_THE_OVERLAP_NOT_THE_NAME',
      rides(off, 'strip').length === 0 &&
        !offSegs.includes('hairback') &&
        accessory(off).includes('hairpin') &&
        rides(plain, 'strip').length === 0 &&
        accessory(plain).includes('hairpin') &&
        segs(renamed, 'band7') === '["hairback_r0_1"]' &&
        rides(renamed, 'band7').length === 1,
      `strip at x 200..237: rider note ${rides(off, 'strip').length === 0 ? 'absent' : 'WRITTEN'}, segments ${offSegs.slice(0, 80)}, accessory bones ${JSON.stringify(accessory(off))}; without the recipe: rider note ${rides(plain, 'strip').length === 0 ? 'absent' : 'WRITTEN'}, accessory bones ${JSON.stringify(accessory(plain))}; renamed band7 on the tail: segments ${segs(renamed, 'band7')}`,
      'the planted negatives: a part over no link is not moved off its rule, the rule runs only where the recipe drafts a tail, and the name carries nothing — the overlap is the only input',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #314: two keyed chains on one lattice that swing into each other. On fixtures/squeeze.ts, by hand: the tips
 * stand at x 31 and 70 on one row, 39 px apart, and the proposer's mirror keys hairback_l at minus hairback_r's
 * amplitudes, link for link — opposed. The figures themselves are the rig stage's lattice and weights posed, never
 * typed in: the control holds them to check's bar (the pair above it, each chain alone and the one-sign reading at or
 * below it) and the check suite holds the predicted edge to the one `check` fails (CK241). Planted beside it: the same
 * pair with one sign is silent; with one chain's amplitudes doubled, past the bar alone, the pair is still named and
 * only the drop that leaves a passing chain is offered; under rule "heat" the pair is said not read.
 */
function runSqueezeControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const P = new PartSet(squeezeParts(), squeezeImages());
  const spec = (sign: 1 | -1, heat = false): SkeletonSections => {
    const c = squeezeConfig(sign) as unknown as SkeletonSections;
    return heat ? { ...c, meshes: { hair: { ...c.meshes.hair, rule: 'heat' } } } : c;
  };
  const opposed = lint(P, spec(-1));
  const same = lint(P, spec(1));
  const heat = lint(P, spec(-1, true));
  // Planted: hairback_l's amplitudes doubled, so it alone is past the bar — the pair is still named, and "drop one
  // chain" names the one whose removal leaves a passing chain, never the other.
  const heavySpec = spec(-1);
  const heavyRun = lint(P, { ...heavySpec, motion: { ...heavySpec.motion, tracks: heavySpec.motion.tracks.map((t) => ('chain' in t && t.chain === 'hairback_l' ? { ...t, amps: t.amps.map((a) => 2 * a) } : t)) } });
  const heavyF = heavyRun.findings.find((x) => x.kind === 'squeeze');
  const heavy = heavyF !== undefined && heavyF.kind === 'squeeze' ? heavyF : null;
  const heavyLine = heavyF === undefined ? '' : lintLine(heavyF);
  const fired = opposed.findings.filter((f) => f.kind === 'squeeze');
  const f = fired[0];
  const line = fired.length > 0 ? lintLine(f) : '';
  const sq = f !== undefined && f.kind === 'squeeze' ? f : null;
  const tops = sq === null ? [] : sq.vertices.map((v) => v.weights[0]?.bone);
  const cov = (n: string): BoneCoverage | undefined => opposed.coverage.find((c) => c.bone === n);
  const ceiling = TEXTURE_STRETCH_CEILING;
  say(
    'PR120_TWO_CHAINS_ON_ONE_LATTICE_SWUNG_INTO_EACH_OTHER_ARE_A_LINT_LINE_WITH_EACH_REMEDY_S_FIGURE_AND_ONE_SIGN_IS_SILENT',
    fired.length === 1 &&
      opposed.findings.length === 1 &&
      sq !== null &&
      sq.mesh === 'hair' &&
      sq.a.chain === 'hairback_r' &&
      sq.b.chain === 'hairback_l' &&
      sq.tipGap === SQUEEZE_TIPS.l[0] - SQUEEZE_TIPS.r[0] &&
      sq.tipGap === 39 &&
      sq.both.severity > ceiling &&
      sq.aloneA <= ceiling &&
      sq.aloneB <= ceiling &&
      sq.turned !== null &&
      sq.turned <= ceiling &&
      JSON.stringify([...tops].sort()) === '["hairback_l2","hairback_r2"]' &&
      line.startsWith("LINT hairback_r and hairback_l on mesh 'hair' squeeze it: swung together, every other bone held, edge ") &&
      line.includes(`(max(ratio, 1/ratio) ${pyFixed(sq.both.severity, 3)}; <= ${ceiling} is required, check's TEXTURE_STRETCH bar)`) &&
      line.endsWith(
        `Their tips are 39.0 px apart and their amplitudes are opposed (hairback_r [${SQUEEZE_AMPS.join(', ')}], hairback_l [${SQUEEZE_AMPS.map((a) => -a).join(', ')}]), so their tips swing towards each other and apart: give both the same sign (then ${pyFixed(sq.turned, 3)}), or drop one chain`,
      ) &&
      line.includes(`; alone, hairback_r reads ${pyFixed(sq.aloneA, 3)} and hairback_l ${pyFixed(sq.aloneB, 3)}. `) &&
      heavy !== null &&
      heavy.aloneA <= ceiling &&
      heavy.aloneB > ceiling &&
      heavyLine.endsWith(heavy.turned !== null && heavy.turned <= ceiling ? `give both the same sign (then ${pyFixed(heavy.turned, 3)}), or drop hairback_l, which alone is past the bar too` : 'drop hairback_l, which alone is past the bar too') &&
      cov('hairback_r0')?.read.includes("squeeze with hairback_l on mesh 'hair'") === true &&
      cov('hairback_l2')?.read.includes("squeeze with hairback_r on mesh 'hair'") === true &&
      cov('hairback_r2')?.lint === 1 &&
      cov('hairback_l2')?.lint === 1 &&
      same.findings.length === 0 &&
      same.squeezeUnread.length === 0 &&
      heat.findings.length === 0 &&
      heat.squeezeUnread.join('|') === 'mesh "hair" (hairback_r and hairback_l) is weighted by rule "heat"; only the distance rule is read here',
    `opposed: ${opposed.findings.length} finding(s), ${JSON.stringify(line.slice(0, 260))}…; hairback_l doubled: alone ${heavy?.aloneA.toFixed(3)} / ${heavy?.aloneB.toFixed(3)}, ${JSON.stringify(heavyLine.slice(-110))}; both ${sq?.both.severity.toFixed(3)}, alone ${sq?.aloneA.toFixed(3)} / ${sq?.aloneB.toFixed(3)}, one sign ${sq?.turned?.toFixed(3)}, tips ${sq?.tipGap}, the edge's vertices ride ${tops.join(', ')}; one sign: ${same.findings.length} finding(s); rule heat: ${heat.squeezeUnread.join('|') || 'read'}`,
    "issue #314: a consumer's proposal mirrored the back hair's two chains on one mass 39 px apart and lint printed 0 lines, then check failed an edge between them at 15.3; the proposer holds every number that squeeze follows from, so the lint builds the rig stage's lattice and weights, swings the pair alone and holds it to check's own bar — and one sign, the examinee's remedy, is silent",
  );
}

/** #751: selection belongs to fresh drafting; the existing squeeze reader still names the planted defect. */
function runDraftChainSignControls(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { runCli, writeRigFixture }: ProposeSuiteDependencies,
): void {
  const P = new PartSet(squeezeParts(), squeezeImages());
  const fixture = (sign: 1 | -1): Proposal => {
    const c = squeezeConfig(sign) as unknown as SkeletonSections;
    return { bones: c.bones, meshes: c.meshes, regions: c.regions as Record<string, string>, motion: c.motion as Proposal['motion'], proposed_rig_scale: 0.5, notes: [] };
  };
  const opposed = fixture(-1), before = JSON.stringify(opposed);
  const selected = draftPassingChainSigns(P, opposed);
  const squeeze = (p: Proposal) => lint(P, p).findings.filter((f) => f.kind === 'squeeze');
  const fresh = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const planted: Proposal = { ...fresh, motion: { ...fresh.motion, tracks: fresh.motion.tracks.map((t) => 'chain' in t && t.chain === 'hairback_l' ? { ...t, amps: t.amps.map((a) => -a) } : t) } };
  const freshChains = fresh.motion.tracks.filter((t): t is ProposedChainTrack => 'chain' in t && ['hairback_r', 'hairback_l'].includes(t.chain));
  say('PR751_FRESH_DRAFT_USES_MEASURED_PASSING_SIGN_AND_FORCED_OPPOSITION_STILL_LINTS',
    squeeze(opposed).length === 1 && squeeze(selected).length === 0 && JSON.stringify(opposed) === before &&
    selected.notes.some((n) => n.startsWith('shared-mesh chain signs:') && n.includes(`<= ${TEXTURE_STRETCH_CEILING}`)) &&
    freshChains.length === 2 && freshChains.every((t) => JSON.stringify(t.amps) === JSON.stringify(SQUEEZE_AMPS)) &&
    fresh.notes.some((n) => n.startsWith('shared-mesh chain signs:')) && squeeze(fresh).length === 0 && squeeze(planted).length === 1 &&
    JSON.stringify(selected.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map(Math.abs) } : t)) === JSON.stringify(opposed.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map(Math.abs) } : t)),
    `fixture findings ${squeeze(opposed).length}->${squeeze(selected).length}; fresh ${squeeze(fresh).length}, forced opposed ${squeeze(planted).length}; chains ${JSON.stringify(freshChains)}, notes ${JSON.stringify(selected.notes)}`,
    'the normal draft is exercised through propose, not just the selector; restoring the opposed signs must still fire the unchanged reader, and selection preserves all timing/magnitudes and the supplied object');
  const same = fixture(1);
  const heavy = fixture(-1);
  heavy.motion = { ...heavy.motion, tracks: heavy.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map((a) => 100 * a) } : t) };
  const heavyFinding = squeeze(heavy)[0];
  const unread = fixture(-1);
  unread.meshes = { hair: { ...unread.meshes.hair, rule: 'heat' } };
  say('PR751_CLEAN_UNREAD_AND_NEITHER_SIGN_PASSING_DRAFTS_ARE_UNCHANGED',
    draftPassingChainSigns(P, same) === same && draftPassingChainSigns(P, unread) === unread &&
    heavyFinding !== undefined && heavyFinding.turned !== null && heavyFinding.turned > TEXTURE_STRETCH_CEILING && draftPassingChainSigns(P, heavy) === heavy,
    `clean same object ${draftPassingChainSigns(P, same) === same}; unread same object ${draftPassingChainSigns(P, unread) === unread}; heavy current ${heavyFinding?.both.severity}, alternative ${heavyFinding?.turned}, unchanged ${draftPassingChainSigns(P, heavy) === heavy}`,
    '100x amplitudes are an extreme defect, not a new bar; an unread or non-passing alternative must not be guessed into a correction');
  const shared = fixture(-1);
  const left = shared.bones.find((b) => 'chain' in b && b.chain === 'hairback_r');
  if (left === undefined || !('chain' in left)) throw new Error('squeeze fixture lost its first chain');
  shared.bones = [...shared.bones, { ...left, chain: 'hairback_third' }];
  const mirrored = shared.motion.tracks.find((t) => 'chain' in t && t.chain === 'hairback_l');
  if (mirrored === undefined || !('chain' in mirrored)) throw new Error('squeeze fixture lost its opposed track');
  shared.motion = { ...shared.motion, tracks: [...shared.motion.tracks, { ...mirrored, chain: 'hairback_third', amps: [...mirrored.amps] }] };
  shared.meshes = { ...shared.meshes, other: { grid: 16, r: 8, segments: ['hairback_l', 'hairback_third'] } };
  const sharedParts = squeezeParts();
  const sharedImages = squeezeImages();
  sharedImages.set('other', sharedImages.get('hair') as Raster);
  const sharedP = new PartSet({ ...sharedParts, parts: [...sharedParts.parts, { ...sharedParts.parts[0], name: 'other' }] }, sharedImages);
  const sharedBefore = lint(sharedP, shared).findings.filter((f) => f.kind === 'squeeze');
  const sharedSelected = draftPassingChainSigns(sharedP, shared);
  say('PR751_A_PASSING_SIGN_FOR_ONE_MESH_MUST_NOT_BREAK_ANOTHER_SHARED_PAIR',
    sharedBefore.length === 1 && sharedBefore[0].mesh === 'hair' && sharedBefore[0].turned !== null && sharedBefore[0].turned <= TEXTURE_STRETCH_CEILING && sharedSelected === shared,
    `before ${sharedBefore.map((f) => f.mesh).join(',')}, passing local alternative ${sharedBefore[0]?.turned}; globally unchanged ${sharedSelected === shared}`,
    'the second mesh shares hairback_l with a third chain already carrying its negative sign; flipping that shared track clears hair but would introduce an opposed squeeze on other');
  const home = join(dir, 'supplied-opposed-signs');
  const fx = writeRigFixture(home, squeezeConfig(-1), squeezeImages(), squeezeParts());
  const painting = join(home, 'painting.png');
  writeFileSync(painting, encodePngBytes(block(100, 320)));
  const input = readFileSync(fx.config, 'utf8');
  const observed = runCli(['propose', '--parts', fx.parts, '--source', painting, '--from-config', fx.config, '--out', join(home, 'lint')]);
  say('PR751_FROM_CONFIG_REMAINS_OBSERVATIONAL_AND_RETAINS_THE_OPPOSED_LINT',
    observed.status === 1 && observed.out.includes("LINT hairback_r and hairback_l on mesh 'hair' squeeze it:") &&
    !observed.out.includes('shared-mesh chain signs:') && readFileSync(fx.config, 'utf8') === input,
    `exit ${observed.status}; original squeeze line ${observed.out.includes("LINT hairback_r and hairback_l on mesh 'hair' squeeze it:")}; supplied bytes unchanged ${readFileSync(fx.config, 'utf8') === input}`,
    'a user-supplied config still receives the original diagnostic, never fresh-draft amplitude edits');
}

/**
 * Issue #265 (half 1): the drafted lattice's spacing. On fixtures/propose.ts's PROPOSE_PARTS (written into `dir`), by
 * hand: the parts' boxes run from y 40 (face) to 250 (skirt, 150 + 100), so H = 210 and the figure's spacing is
 * round(210 / 37) = round(5.676) = 6. The part rule: the sleeves (20x60) round(20 / 10) = 2, clamped to 5; the skirt
 * (80x100) round(80 / 10) = 8. So the default drafts the sleeves at 6 (5 -> 6) and keeps the skirt at 8, coarser
 * than 6; r is the part rule's, max(3, round(0.42 g)) = 3 for all three (2.1 and 3.36 round to 2 and 3); the face
 * is a region. Under `part` the grids are 5, 5, 8 and no spacing note is written.
 */
function runGridRuleControls(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, runCli }: ProposeSuiteDependencies,
): void {
  const P = readPartSet(dir);
  const fig = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const part = propose(P, undefined, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantNote =
    "mesh spacing: grid 6 = round(H / 37), H 210 rig px the height of every part's box together (rows 40 to 250), in place of a tenth of each part's short side (sleeve_a 5 -> 6, sleeve_b 5 -> 6; kept, already as coarse: skirt 8); r is the part's own. " +
    'Calibrated on three figures of similar size (H 1106-1185 rig px, issue #265 Stage A), where every check bar passed at this divisor and the idle moved by up to 1.427 rig px against the finer lattice — no bar reads that. propose --grid-rule part drafts the part\'s own spacing';
  const meshes = (pr: Proposal): string =>
    Object.entries(pr.meshes)
      .map(([n, m]) => `${n} ${'grid' in m ? `grid ${m.grid} r ${m.r}` : Object.keys(m).join('/')}`)
      .join(', ');
  // The proposal with its grids and the spacing note taken out: what must not move between the two rules.
  const rest = (pr: Proposal): string => serializeProposal({ ...pr, meshes: Object.fromEntries(Object.entries(pr.meshes).map(([n, m]) => [n, 'grid' in m ? { ...m, grid: 0 } : m])), notes: pr.notes.filter((n) => !n.startsWith('mesh spacing:')) });
  const figureHeld = (pr: Proposal): boolean =>
    meshes(pr) === 'sleeve_a grid 6 r 3, sleeve_b grid 6 r 3, skirt grid 8 r 3' && pr.notes.filter((n) => n.startsWith('mesh spacing:')).length === 1 && pr.notes.includes(wantNote) && rest(pr) === rest(part);
  // Planted: the coarser skirt brought down to the figure's spacing — a rule that replaced every grid instead of raising the finer ones.
  const flattened: Proposal = { ...fig, meshes: { ...fig.meshes, skirt: { ...(fig.meshes.skirt as Extract<Proposal['meshes'][string], { grid: number }>), grid: 6 } } };
  say(
    'PR99_THE_DRAFTED_LATTICE_TAKES_THE_FIGURE_SPACING_AND_A_COARSER_PART_KEEPS_ITS_OWN',
    figureHeld(fig) && !figureHeld(part) && !figureHeld(flattened) && Object.values(fig.meshes).every((m) => 'grid' in m) && DEFAULT_GRID_RULE === 'figure' && FIGURE_GRID_DIVISOR === 37 && FIGURE_GRID_IDLE_PX === 1.427,
    `default: ${meshes(fig)}; note ${fig.notes.includes(wantNote) ? 'as derived' : `NOT as derived: ${JSON.stringify(fig.notes.find((n) => n.startsWith('mesh spacing:')) ?? null)}`}; everything else ${rest(fig) === rest(part) ? 'the part rule\'s' : 'DIFFERENT from the part rule\'s'}; ` +
      `the planted part-rule proposal (${meshes(part)}) ${figureHeld(part) ? 'PASSES' : 'fails'} the reading and the planted flattened skirt ${figureHeld(flattened) ? 'PASSES' : 'fails'} it; every drafted mesh a lattice: ${Object.values(fig.meshes).every((m) => 'grid' in m)}`,
    'issue #265 half 1: one spacing for the figure, round(H / 37), the divisor at which Stage A found every check bar passing on three figures — the finer parts are raised to it, a part already coarser keeps its own, r and every other value stay the part rule\'s, and the note says the cost and the calibration. propose drafts lattices only, so no drafted mesh has a soft region whose spacing could move',
  );

  const painting = join(dir, 'painting.png');
  const cliFig = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-figure'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliPart = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-part'), '--grid-rule', 'part', '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliBad = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-bad'), '--grid-rule', 'lattice', '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliCfg = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-cfg'), '--from-config', join(dir, 'none.json'), '--grid-rule', 'part']);
  const read = (sub: string): string => (existsSync(join(dir, sub, 'proposal.json')) ? readFileSync(join(dir, sub, 'proposal.json'), 'utf8') : '');
  say(
    'PR100_THE_REFERENCE_GRID_RULE_IS_ASKED_FOR_BY_NAME_AND_WRITES_THE_PART_SPACING_WITH_NO_SPACING_NOTE',
    meshes(part) === 'sleeve_a grid 5 r 3, sleeve_b grid 5 r 3, skirt grid 8 r 3' &&
      !part.notes.some((n) => n.startsWith('mesh spacing:')) &&
      GRID_RULES.join(',') === 'figure,part' &&
      cliFig.status === 0 &&
      read('g-figure') === serializeProposal(fig) &&
      cliPart.status === 0 &&
      read('g-part') === serializeProposal(part) &&
      read('g-part') !== read('g-figure') &&
      cliBad.status === 2 &&
      cliBad.out.includes('--grid-rule lattice; one of figure, part is required') &&
      !existsSync(join(dir, 'g-bad', 'proposal.json')) &&
      cliCfg.status === 2 &&
      cliCfg.out.includes('--grid-rule chooses the drafted spacing; --from-config proposes nothing'),
    `part: ${meshes(part)}, spacing note ${part.notes.some((n) => n.startsWith('mesh spacing:')) ? 'WRITTEN' : 'absent'}; CLI without the flag exit ${cliFig.status}, proposal.json ${read('g-figure') === serializeProposal(fig) ? 'is' : 'is NOT'} propose()'s; --grid-rule part exit ${cliPart.status}, ${read('g-part') === serializeProposal(part) ? 'is' : 'is NOT'} propose(…, 'part')'s and ${read('g-part') !== read('g-figure') ? 'differs from' : 'is THE SAME AS'} the default's; --grid-rule lattice exit ${cliBad.status}; with --from-config exit ${cliCfg.status}`,
    "issue #265: the reference's per-part rule is what the oracle examples are held to, so it must stay reachable by name and write exactly what it wrote before — an author who asks for nothing gets the figure's spacing, and a rule the proposer does not know is a usage error naming the two it does",
  );
}

/**
 * How far a mesh part's pixels leave the rigid motion of one bone over the
 * idle, posed by spine-core through rig-c's sampler: per pixel centre in
 * `groups`, its setup-pose triangle's barycentric weights carried to every
 * frame (60 fps), against the same point carried by `bone`'s world transform.
 * Returns the largest offset per group, in world units (= rig px at scale 1).
 */
function offBone(buildDir: string, slot: string, bone: string, at: readonly [number, number], H: number, groups: Record<string, Array<[number, number]>>): Record<string, number> {
  const { data } = loadPosable(join(buildDir, 'skeleton.json'), join(buildDir, 'skeleton.atlas'), buildDir);
  const setup = sampleSetupPose(data, { bones: true })[0];
  const frames = sampleAnimation(data, 'idle', 60, { bones: true });
  const mesh = (f: Frame): Mesh => f.pieces.find((q) => q.slot === slot && q.kind === 'mesh') as Mesh;
  const boneOf = (f: Frame): BoneSnapshot => (f.bones ?? []).find((b) => b.name === bone) as BoneSnapshot;
  const b0 = boneOf(setup);
  // The crop-to-world offset, read off the bone rather than assumed: its crop origin is `at`.
  const ox = b0.worldX - at[0];
  const oy = b0.worldY - cropToSpineY(at[1], H);
  const s0 = mesh(setup).world;
  const tri = mesh(setup).triangles;
  const out: Record<string, number> = {};
  const located = Object.entries(groups).map(([g, pts]) => [
    g,
    pts.map(([cx, cy]) => {
      const X = cx + ox;
      const Y = cropToSpineY(cy, H) + oy;
      for (let t = 0; t < tri.length; t += 3) {
        const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
        const det = (s0[2 * j + 1] - s0[2 * l + 1]) * (s0[2 * i] - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (s0[2 * i + 1] - s0[2 * l + 1]);
        const u = ((s0[2 * j + 1] - s0[2 * l + 1]) * (X - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (Y - s0[2 * l + 1])) / det;
        const v = ((s0[2 * l + 1] - s0[2 * i + 1]) * (X - s0[2 * l]) + (s0[2 * i] - s0[2 * l]) * (Y - s0[2 * l + 1])) / det;
        if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) return { X, Y, i, j, l, u, v };
      }
      return null;
    }),
  ] as const);
  for (const [g, pts] of located) {
    let worst = pts.some((q) => q === null) ? Number.POSITIVE_INFINITY : 0;
    for (const f of frames) {
      const w = mesh(f).world;
      const b = boneOf(f);
      for (const q of pts) {
        if (q === null) continue;
        const x = q.u * w[2 * q.i] + q.v * w[2 * q.j] + (1 - q.u - q.v) * w[2 * q.l];
        const y = q.u * w[2 * q.i + 1] + q.v * w[2 * q.j + 1] + (1 - q.u - q.v) * w[2 * q.l + 1];
        const dx = q.X - b0.worldX;
        const dy = q.Y - b0.worldY;
        const det = b0.a * b0.d - b0.b * b0.c;
        const lx = (b0.d * dx - b0.b * dy) / det;
        const ly = (-b0.c * dx + b0.a * dy) / det;
        worst = Math.max(worst, Math.hypot(x - (b.worldX + b.a * lx + b.b * ly), y - (b.worldY + b.c * lx + b.d * ly)));
      }
    }
    out[g] = worst;
  }
  return out;
}

/** Pixel centres of a part's rectangle `[x, y, w, h]` (rig px, as `rects` holds them); `row` keeps one rig row only. */
function rectPixels(p: ProposeFixturePart, k: number, row?: number): Array<[number, number]> {
  const [x0, y0, w, h] = (p.rects ?? [[p.x, p.y, p.w, p.h]])[k];
  const out: Array<[number, number]> = [];
  for (let y = y0; y < y0 + h; y++) if (row === undefined || y === row) for (let x = x0; x < x0 + w; x++) out.push([x + 0.5, y + 0.5]);
  return out;
}

/**
 * Issue #86 on the rule fixtures: the basis each placement records names the rule that placed the bone. Each want row is
 * read off the rule in src/propose.ts, not off a run: the kind, the parts and bones it reads, its constants, its fallback.
 */
function runBasisFixtureCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { basisMismatch, placementRow, readPartSet, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  // The long robe (fixtures/propose.ts, PR08): the hip is the waist rule — the narrowest torso row below the shoulder line
  // found from the neck, + 0.14 face heights — with WAIST_MAX_OF_SHOULDERS 0.8; no neck part, so the neck takes 0.12 face
  // heights below the chin and says so; clasped hands are a region, so no sleeve bone and no sleeve record.
  // Planted: the same robe as one straight column (PR09) has no waist, and the hip records the 0.32 proportion as a stand-in.
  const robeDir = join(dir, 'basis-robe');
  writeProposeFixture(robeDir, LONG_ROBE_PARTS, LONG_ROBE_RIG);
  const robe = proposeWithBasis(readPartSet(robeDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const straightDir = join(dir, 'basis-straight');
  writeProposeFixture(
    straightDir,
    LONG_ROBE_PARTS.map((p) => (p.name === 'robe' ? { ...p, x: 60, w: 80, rects: undefined } : p)),
    LONG_ROBE_RIG,
  );
  const straight = proposeWithBasis(readPartSet(straightDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const robeWrong = basisMismatch(robe.bones, {
    hip: ['ratio parts= joints= bones=neck frame=torso|figure|face_box k=face_heights_below_waist=0.14|waist_max_of_shoulders=0.8 fb=-', 'none'],
    neck: ['ratio parts= joints= bones= frame=face_box|eye_axis k=face_heights_below_chin=0.12 fb=no neck part', 'none'],
  });
  const straightWrong = basisMismatch(straight.bones, { hip: ['ratio parts= joints= bones= frame=figure|eye_axis k=of_figure_height=0.32 fb=no waist found', 'none'] });
  say(
    'PR70_THE_ROBE_HIP_RECORDS_THE_WAIST_RULE_AND_ITS_CONSTANTS_AND_WITH_NO_WAIST_THE_PROPORTION_IT_STOOD_IN_WITH',
    robeWrong.length === 0 && straightWrong.length === 0 && !robe.bones.some((b) => b.bone.startsWith('sleeve_')) && robe.frame.torso.parts.join(',') === 'robe,shoes',
    `robe: ${robeWrong.length === 0 ? `hip ${placementRow(robe.bones[0].origin)}` : robeWrong.join(' || ')}; torso layers [${robe.frame.torso.parts.join(', ')}]; sleeve records ${robe.bones.filter((b) => b.bone.startsWith('sleeve_')).length}; no waist: ${straightWrong.length === 0 ? placementRow(straight.bones[0].origin) : straightWrong.join(' || ')}`,
    'a hip read off the silhouette and a hip placed at a share of the figure because no waist was found are different facts about the same bone; the record keeps them apart',
  );

  // The face-less figure (PR46): the face box is derived from the head run's hair (mop, fringe) and neck (throat), and
  // the frame says so; the neck reads throat (half way from the derived chin to its bottom), the bangs the derived box.
  const facelessDir = join(dir, 'basis-faceless');
  writeProposeFixture(facelessDir, FACELESS_PARTS);
  const fl = proposeWithBasis(readPartSet(facelessDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const flWrong = basisMismatch(fl.bones, {
    neck: ['ratio parts=throat joints= bones= frame=face_box|eye_axis k=share_chin_to_neck_bottom=0.5 fb=-', 'none'],
    // Issue #249: the root is read off the fringe's art on its column (a mask), from the face box and the eye line.
    bang_c0: ['mask parts=fringe joints= bones= frame=face_box|eye_axis|eye_line k=of_face_width=0.5|px_below_art_start=13 fb=-', 'none'],
  });
  // Planted: the hand-built figure, which has a face part, names it as its face box and nothing derived.
  const withFace = proposeWithBasis(readPartSet(join(dir)), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis.frame.face_box;
  say(
    'PR71_A_FACELESS_FIGURE_RECORDS_ITS_FACE_BOX_AS_DERIVED_FROM_HAIR_AND_NECK_AND_EVERY_RULE_THAT_READS_IT_SAYS_SO',
    fl.frame.face_box.parts.join(',') === 'mop,fringe,throat' &&
      fl.frame.face_box.rule.startsWith('derived from the head run') &&
      flWrong.length === 0 &&
      withFace.parts.join(',') === 'face' &&
      withFace.rule === 'the box of face, the face part',
    `face box: ${fl.frame.face_box.rule} [${fl.frame.face_box.parts.join(', ')}]; ${flWrong.length === 0 ? `neck ${placementRow(fl.bones.find((b) => b.bone === 'neck')?.origin ?? null)}` : flWrong.join(' || ')}; with a face part: ${withFace.rule} [${withFace.parts.join(', ')}]`,
    'issue #76 says in a note that the face box is a guess; the record carries the same fact to every bone that reads the box, so a reader of one bone does not need the note',
  );

  // The strand crown (PR12): the hairpin body is 0.6 of the way from the body's near edge to the pendant column, 47 px in;
  // each strand chain's link 1 sits STRAND_LINK_AT of the strand's height down, all measured on the crown's own pixels.
  const strandDir = join(dir, 'basis-strands');
  writeProposeFixture(strandDir, STRAND_PARTS, STRAND_RIG, true);
  const sb = proposeWithBasis(readPartSet(strandDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const sbWrong = basisMismatch(sb.bones, {
    hairpin: ['mask parts=crown joints= bones= frame= k=share_near_edge_to_pendant=0.6|px_further_in=47 fb=-', 'mask parts=crown joints= bones= frame= k= fb=-'],
    hairpin_strand0_0: ['mask parts=crown joints= bones= frame= k= fb=-', 'none'],
    hairpin_strand0_1: [`mask parts=crown joints= bones= frame= k=of_strand_height=${STRAND_LINK_AT} fb=-`, 'mask parts=crown joints= bones= frame= k= fb=-'],
  });
  say(
    'PR72_A_STRAND_CHAIN_AND_THE_BODY_IT_HANGS_FROM_RECORD_THEIR_MEASURES_ON_THE_ACCESSORY',
    sbWrong.length === 0 && sb.bones.filter((b) => b.bone.startsWith('hairpin_strand')).length === 4,
    `${sbWrong.length === 0 ? `hairpin ${placementRow(sb.bones.find((b) => b.bone === 'hairpin')?.origin ?? null)}` : sbWrong.join(' || ')}; strand links recorded ${sb.bones.filter((b) => b.bone.startsWith('hairpin_strand')).length} (two chains of two)`,
    "the reference's tassel constants are the hairpin's own; the record names them where they are used, so a strand chain is told from the body it hangs from",
  );
}

/** Issue #24: hanging strands on an accessory are found, noted, and given pendulum chains; the body they hang from stays on its bone. */
function runStrandCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const sdir = join(dir, 'strands');
  writeProposeFixture(sdir, STRAND_PARTS, STRAND_RIG, true);
  const P = readPartSet(sdir);
  const prop = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const again = serializeProposal(propose(readPartSet(sdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  // The shared body contributes the two shirt chains. Every other chain and track must still match the strand controls.
  const isRobeChain = (name: string): boolean => name === 'robe_r' || name === 'robe_l';
  const accessoryChains = (p: Proposal): string[] => p.bones.flatMap((b) => 'chain' in b && !isRobeChain(b.chain) ? [JSON.stringify(b)] : []);
  // Hand-derived from fixtures/propose.ts: strands at column centroids 7 and 92, rows 16..55, 5 wide;
  // each chain's links at the strand's top and 0.45 x 40 = 18 rows down, its tip on the last row.
  const wantNote = 'crown (head:headwear): 2 hanging strands at x=7,92, y 16-55,16-55, width 5,5 -> pendulum chains hairpin_strand0_, hairpin_strand1_';
  const chains = accessoryChains(prop);
  const wantChains = [
    '{"chain":"hairpin_strand0_","parent":"hairpin","points":[[7,16],[7,34]],"tip":[7,55]}',
    '{"chain":"hairpin_strand1_","parent":"hairpin","points":[[92,16],[92,34]],"tip":[92,55]}',
  ];
  const strandTracks = prop.motion.tracks.flatMap((t) => 'chain' in t && !isRobeChain(t.chain) ? [JSON.stringify(t)] : []);
  // The drafted 2 s period, scaled with the idle from the reference's 4 s to 40 frames at 12 fps (issue #252): 20/12 s.
  const wantTrack = (c: string): string => `{"chain":"${c}","amps":[4,7],"period":${20 / 12},"phase":0.2,"lag":0.12}`;
  // The body: 100 px wide, rows 0..15 -> its mean row 7.5, which rounds to even 8; the hold segment spans it.
  const segs = JSON.stringify(prop.meshes.crown?.segments ?? null);
  const segsOk = segs.endsWith(',["hairpin",[0,8],[99,8]],"hairpin_strand0_","hairpin_strand1_"]');
  const loads = refusals(() => parseConfig(proposalConfig(STRAND_PARTS, prop)));
  say(
    'PR12_TWO_HANGING_STRANDS_ARE_NOTED_AND_EACH_GETS_A_PENDULUM_CHAIN',
    prop.notes.includes(wantNote) &&
      prop.notes.filter((n) => n.includes('hanging strand')).length === 1 &&
      chains.join('|') === wantChains.join('|') &&
      strandTracks.join('|') === [wantTrack('hairpin_strand0_'), wantTrack('hairpin_strand1_')].join('|') &&
      segsOk &&
      loads === null &&
      again === serializeProposal(prop),
    `notes ${JSON.stringify(prop.notes.filter((n) => n.includes('strand')))}; chains ${chains.join(' ')}; tracks ${strandTracks.join(' ')}; crown segments ${segs}; config loader ${codes(loads)}; two runs ${again === serializeProposal(prop) ? 'identical' : 'DIFFERENT'}`,
    "issue #24: a crown with two tassels got one fixed bone and no chain, with no note, and hung stiff until the columns were measured by hand; a strand is a sub-shape of the pendant rows at least 3x as tall as wide and 0.2 of the part, and each gets the reference tassel's chain and sway",
  );

  const bdir = join(dir, 'bare-crown');
  writeProposeFixture(bdir, BARE_CROWN_PARTS, STRAND_RIG, true);
  const bare = propose(readPartSet(bdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const bareChains = accessoryChains(bare);
  say(
    'PR13_A_STRAND_FREE_CROWN_GETS_NO_STRAND_NOTE_AND_NO_CHAIN',
    bare.notes.every((n) => !n.includes('strand')) && bareChains.length === 0 && JSON.stringify(bare.meshes.crown?.segments) === '[["hairpin",[22,7],[0,7]],["hairpin",[99,-5],[22,25]]]',
    `notes ${JSON.stringify(bare.notes)}; chains [${bareChains.join(', ')}]; crown segments ${JSON.stringify(bare.meshes.crown?.segments)}`,
    "the positive control: the same crown without its tassels is 100 px wide in every row, so its only pendant row is its last and nothing in it is a strand — the reference's rigid bone and its two segments, unchanged",
  );

  // The proposal, pasted into a config as an agent would, through the rig and check stages.
  const cfg = join(sdir, 'config.json');
  writeFileSync(cfg, JSON.stringify(proposalConfig(STRAND_PARTS, prop)));
  const rig = runCli(['rig', '--config', cfg, '--parts', sdir, '--out', join(sdir, 'rig')]);
  const chk = runCli(['check', '--rig', join(sdir, 'rig'), '--parts', sdir, '--out', join(sdir, 'check')]);
  const crown = STRAND_PARTS.find((q) => q.name === 'crown') as ProposeFixturePart;
  const hairpin = prop.bones.find((b) => 'name' in b && b.name === 'hairpin');
  const at: [number, number] = hairpin !== undefined && 'name' in hairpin ? hairpin.at : [0, 0];
  const groups = { body: rectPixels(crown, 0), tips: [...rectPixels(crown, 1, 55), ...rectPixels(crown, 2, 55)] };
  const built = existsSync(join(sdir, 'check', 'build', 'skeleton.json')) ? offBone(join(sdir, 'check', 'build'), 'crown', 'hairpin', at, STRAND_RIG.h, groups) : null;
  // The mutant: the same proposal without the body-hold segment.
  const mdir = join(dir, 'strands-unheld');
  writeProposeFixture(mdir, STRAND_PARTS, STRAND_RIG, true);
  const unheld = proposalConfig(STRAND_PARTS, prop) as { meshes: Record<string, { segments: unknown[] }> } & Record<string, unknown>;
  unheld.meshes = { ...prop.meshes, crown: { ...prop.meshes.crown, segments: prop.meshes.crown.segments.filter((sg) => JSON.stringify(sg) !== '["hairpin",[0,8],[99,8]]') } };
  writeFileSync(join(mdir, 'config.json'), JSON.stringify(unheld));
  const mrig = runCli(['rig', '--config', join(mdir, 'config.json'), '--parts', mdir, '--out', join(mdir, 'rig')]);
  runCli(['check', '--rig', join(mdir, 'rig'), '--parts', mdir, '--out', join(mdir, 'check')]);
  const loose = existsSync(join(mdir, 'check', 'build', 'skeleton.json')) ? offBone(join(mdir, 'check', 'build'), 'crown', 'hairpin', at, STRAND_RIG.h, groups) : null;
  const f = (v: number | undefined): string => (v === undefined ? 'absent' : v.toFixed(3));
  say(
    'PR14_THE_STRAND_PROPOSAL_BUILDS_CHECKS_GREEN_AND_ONLY_THE_TASSELS_SWING',
    rig.status === 0 &&
      chk.status === 0 &&
      chk.out.includes('check: PASS') &&
      built !== null &&
      built.body < 1 &&
      built.tips > 2 &&
      mrig.status === 0 &&
      loose !== null &&
      loose.body >= 1 &&
      unheld.meshes.crown.segments.length === prop.meshes.crown.segments.length - 1,
    `rig exit ${rig.status}, check exit ${chk.status} (${chk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}); over the idle at 60 fps the body's ${groups.body.length} pixels leave the hairpin bone by at most ${f(built?.body)} px (< 1 required) while the ${groups.tips.length} tassel-tip pixels swing ${f(built?.tips)} px (> 2 required); without the body-hold segment (rig exit ${mrig.status}) the body leaves it by ${f(loose?.body)} px (>= 1 required)`,
    'the body rides its bone and the tassels ride their chains: the offset is measured against the bone rather than the screen, because the head roll moves the whole crown and that is the head, not a swing; the mutant shows the hold segment is what keeps the body under the pixel',
  );

  const xdir = join(dir, 'strands-mixed');
  writeProposeFixture(xdir, MIXED_STRAND_PARTS);
  const X = propose(readPartSet(xdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const want = [
    'veil (full:headwear): 1 hanging strand at x=20, y 120-159, width 5 -- no chain proposed (it rides the head as a region)',
    'crown (head:headwear): 2 hanging strands at x=52,151, y 20-79,20-79, width 5,19 -> pendulum chain hairpin_strand0_; no chain proposed at x=151 (a chain down it would run off the art)',
    'drops (full:earwear): 2 hanging strands at x=62,97, y 120-159,120-159, width 5,5 -> pendulum chains earring_strand0_, earring_strand1_',
  ];
  const got = X.notes.filter((n) => n.includes('hanging strand'));
  const xchains = accessoryChains(X);
  const wantX = [
    '{"chain":"hairpin_strand0_","parent":"hairpin","points":[[52,20],[52,47]],"tip":[52,79]}',
    '{"chain":"earring_strand0_","parent":"head","points":[[62,120],[62,138]],"tip":[62,159]}',
    '{"chain":"earring_strand1_","parent":"head","points":[[97,120],[97,138]],"tip":[97,159]}',
  ];
  const xloads = refusals(() => parseConfig(proposalConfig(MIXED_STRAND_PARTS, X)));
  say(
    'PR15_A_STRAND_WITH_NO_CHAIN_IS_NOTED_AS_SUCH_ON_A_REGION_AN_OFF_ART_LINK_AND_AN_ALL_PENDANT_PART',
    got.join('|') === want.join('|') && xchains.join('|') === wantX.join('|') && X.regions.veil === 'head' && !('drops' in X.regions) && xloads === null,
    `notes ${JSON.stringify(got)}; chains ${xchains.join(' ')}; veil -> region ${X.regions.veil ?? 'none'}; config loader ${codes(xloads)}`,
    "the note is the issue's must: whenever a strand is found and gets no chain — a second layer riding the head, a chain that would leave the art, a Z-shaped strand's second link — it is said with the strand's figures, never left silent; an all-pendant earring hangs one chain per strand from the head, as its single chain did",
  );
}

/** Issue #35: a figure with no eyewhite gets no blink, one with no eyebrow a blink with no brows group — each said in a note, each a rig that builds. */
function runBlinkCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const { codes, proposalConfig, readJsonFile, readPartSet, refusals, runCli, writeProposeFixture } = dependencies;
  const edir = join(dir, 'no-eyes');
  writeProposeFixture(edir, NO_EYE_PARTS, STRAND_RIG, true);
  const E = readPartSet(edir);
  const eprop = propose(E, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const eText = serializeProposal(eprop);
  const wantEyeNote = 'no blink: no eyewhite part (looked for: eyewhite-r, eyewhite-l), so the blink\'s eyes group would name no bone';
  const eLoads = refusals(() => checkProposal(E, eprop));
  say(
    'PR30_A_FIGURE_WITH_NO_EYEWHITE_GETS_NO_BLINK_AND_A_NOTE_NAMING_THE_TAGS_LOOKED_FOR',
    !('blink' in eprop.motion) && !eText.includes('"blink"') && eprop.notes.includes(wantEyeNote) && eprop.notes.filter((n) => n.includes('blink')).length === 1 && eLoads === null && eText === serializeProposal(propose(readPartSet(edir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `motion keys ${JSON.stringify(Object.keys(eprop.motion))}; "blink" in proposal.json: ${eText.includes('"blink"')}; notes ${JSON.stringify(eprop.notes.filter((n) => n.includes('blink')))}; loads: ${codes(eLoads)}`,
    'issue #35: the proposal used to write eyes [] and brows [], the loader accepted it, and rigc refused one stage later (group "eyes" declares no members); only eyewhite-r/-l make the eye bones, so a figure with neither has nothing to blink and no blink is written — the field absent, not null — and the note says which tags were looked for',
  );

  const bdir = join(dir, 'no-brows');
  writeProposeFixture(bdir, NO_BROW_PARTS, STRAND_RIG, true);
  const Bp = readPartSet(bdir);
  const bprop = propose(Bp, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantBrowNote = 'blink without brows: no eyebrow part (looked for: eyebrow-r, eyebrow-l), so the blink has no brows group and no brow_drop';
  const bLoads = refusals(() => checkProposal(Bp, bprop));
  say(
    'PR31_EYES_WITH_NO_EYEBROW_GET_A_BLINK_WITH_NO_BROWS_GROUP_AND_A_NOTE',
    JSON.stringify(bprop.motion.blink) === '{"t":2.3,"eyes":["eye_r","eye_l"],"squash":0.12}' && bprop.notes.includes(wantBrowNote) && bprop.notes.filter((n) => n.includes('blink')).length === 1 && bLoads === null,
    `blink ${JSON.stringify(bprop.motion.blink ?? null)}; notes ${JSON.stringify(bprop.notes.filter((n) => n.includes('blink')))}; loads: ${codes(bLoads)}`,
    'rigc refuses a group with no members, so an eyebrow-less figure gets the eyes half of the blink and neither brows nor the brow_drop that only brows read; the fixture\'s two eyewhites sit either side of the face centre, so both eye bones are made',
  );

  // Both proposals, pasted into a config as an agent would, through the rig stage (and check on the blink-less one).
  const ecfg = join(edir, 'config.json');
  writeFileSync(ecfg, JSON.stringify(proposalConfig(NO_EYE_PARTS, eprop)));
  const erig = runCli(['rig', '--config', ecfg, '--parts', edir, '--out', join(edir, 'rig')]);
  const echk = runCli(['check', '--rig', join(edir, 'rig'), '--parts', edir, '--out', join(edir, 'check')]);
  const emo = readJsonFile(join(edir, 'rig', 'motion.json'));
  const eTracks = JSON.stringify(emo === null ? null : (((emo.animations as Record<string, unknown>).idle as Record<string, unknown>).tracks as Array<Record<string, unknown>>).map((t) => t.group ?? null).filter((g) => g !== null));
  const skipLine = echk.out.split('\n').find((l) => l.includes('BLINK_NO_HOLE:')) ?? '';
  const bcfg = join(bdir, 'config.json');
  writeFileSync(bcfg, JSON.stringify(proposalConfig(NO_BROW_PARTS, bprop)));
  const brig = runCli(['rig', '--config', bcfg, '--parts', bdir, '--out', join(bdir, 'rig')]);
  const bmo = readJsonFile(join(bdir, 'rig', 'motion.json'));
  const bGroups = JSON.stringify(bmo?.groups ?? null);
  const bTracks = JSON.stringify(bmo === null ? null : (((bmo.animations as Record<string, unknown>).idle as Record<string, unknown>).tracks as Array<Record<string, unknown>>).filter((t) => t.group !== undefined).map((t) => `${String(t.group)}.${String(t.property)}`));
  say(
    'PR32_BOTH_PROPOSALS_RIG_GREEN_AND_CHECK_SKIPS_BLINK_NO_HOLE_BY_NAME_WHEN_THERE_IS_NO_EYE',
    erig.status === 0 &&
      JSON.stringify(emo?.groups ?? null) === '{}' &&
      eTracks === '[]' &&
      echk.status === 0 &&
      echk.out.includes('check: PASS') &&
      skipLine.trim() === 'BLINK_NO_HOLE: SKIP — no part comes from a See-through "eyewhite" layer, so there is no eye to look behind' &&
      brig.status === 0 &&
      bGroups === '{"eyes":["eye_r","eye_l"]}' &&
      bTracks === '["eyes.scaley"]',
    `no eyes: rig exit ${erig.status}, motion.json groups ${JSON.stringify(emo?.groups ?? null)}, group tracks ${eTracks}; check exit ${echk.status} (${echk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}), "${skipLine.trim()}"; no brows: rig exit ${brig.status}, groups ${bGroups}, group tracks ${bTracks}`,
    'the loader and rigc now agree with the proposal: a blink-less idle has no blink group or track and gates green, and check does not pretend to have looked behind an eye that is not there — SKIP with its reason, never a pass',
  );

  runEyelessFeatureCases(dir, say, dependencies);
}

/**
 * Issue #230: a piece an `assemble.cuts` entry took (parts.json `cut_from`)
 * is not given its base's rule a second time. Every expectation follows from
 * fixtures/propose.ts's CUT_PARTS doc: the pieces sit inside their bases'
 * boxes and the bases keep those pixels, so the proposal must be the uncut
 * set's plus one trunk region and one note per piece.
 */
function runCutPieceCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, readPartSet, refusals, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const cdir = join(dir, 'cut-pieces');
  const bdir = join(dir, 'cut-bases');
  const udir = join(dir, 'cut-unmarked');
  writeProposeFixture(cdir, CUT_PARTS);
  writeProposeFixture(bdir, CUT_BASE_PARTS);
  writeProposeFixture(
    udir,
    CUT_PARTS.map(({ cut_from: _, ...rest }) => rest),
  );
  const C = readPartSet(cdir);
  const cut = propose(C, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const base = propose(readPartSet(bdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantRegions: Record<string, string> = { skirt_under: 'hip', fringe_lock: 'head', mop_lock: 'head', lapel: 'chest' };
  const baseOf: Record<string, [string, string]> = { skirt_under: ['skirt', 'full:bottomwear'], fringe_lock: ['fringe', 'head:front hair'], mop_lock: ['mop', 'head:back hair'], lapel: ['coat', 'full:topwear'] };
  // The note per piece, in parts.json order (the trunk rule walks the file): skirt_under, fringe_lock, mop_lock, lapel.
  const wantNotes = Object.keys(wantRegions).map((n) => {
    const [b, from] = baseOf[n];
    return `${n} (${from}): a piece an assemble.cuts entry took from ${b}, so not given that layer's rule a second time (it would name ${b}'s bones and chains again) -> region on ${wantRegions[n]}, the nearest trunk bone; config.regions.${n} is the bone it rides, and a mesh in config.meshes is the author's to give it`;
  });
  const sorted = (r: Record<string, string>): string => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const pieceNotes = cut.notes.filter((n) => n.includes('a piece an assemble.cuts entry took'));
  const otherNotes = cut.notes.filter((n) => !n.includes('a piece an assemble.cuts entry took'));
  const names = cut.bones.map((b) => ('name' in b ? b.name : b.chain));
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  const ruled = ['bun', 'bang_r', 'bang_c', 'bang_l', 'robe_r', 'robe_l', 'skirt_r', 'skirt_c', 'skirt_l'];
  const missing = ruled.filter((n) => !names.includes(n));
  const same = JSON.stringify(cut.bones) === JSON.stringify(base.bones) && JSON.stringify(cut.meshes) === JSON.stringify(base.meshes) && JSON.stringify(cut.motion) === JSON.stringify(base.motion);
  const regionsOk = sorted(cut.regions) === sorted({ ...base.regions, ...wantRegions });
  const loads = refusals(() => checkProposal(C, cut));
  say(
    'PR77_A_PIECE_CUT_FROM_A_CHAIN_RULED_LAYER_RIDES_ITS_TRUNK_BONE_AND_THE_PROPOSAL_LOADS',
    same && regionsOk && dup.length === 0 && missing.length === 0 && JSON.stringify(pieceNotes) === JSON.stringify(wantNotes) && JSON.stringify(otherNotes) === JSON.stringify(base.notes) && loads === null,
    `pieces of bottomwear, topwear, back hair and front hair: bones, meshes and motion ${same ? 'identical to' : 'DIFFERENT from'} the uncut set's; regions ${regionsOk ? 'the uncut set\'s plus' : 'NOT the uncut set\'s plus'} ${JSON.stringify(wantRegions)} (got ${sorted(cut.regions)}); bones named twice: ${dup.join(', ') || 'none'}; rule bones missing: ${missing.join(', ') || 'none'}; piece notes ${JSON.stringify(pieceNotes) === JSON.stringify(wantNotes) ? 'as written by hand' : `got ${JSON.stringify(pieceNotes)}`}; other notes ${JSON.stringify(otherNotes) === JSON.stringify(base.notes) ? 'the uncut set\'s' : 'DIFFERENT'}; loads: ${codes(loads)}`,
    'issue #230: a cut from bottomwear ran the skirt rule for the piece as well as its base, naming skirt_r, skirt_c and skirt_l twice, and propose wrote a proposal its own loader refused; a piece now gets what a painting patch gets — a region on the nearest trunk bone, said in a note — and the author may mesh it',
  );

  // The old behaviour, planted: the piece given its base's skirt rule again (the chains and tracks repeated, a mesh on it).
  const skirtChains = cut.bones.filter((b) => 'chain' in b && b.chain.startsWith('skirt_'));
  const skirtTracks = cut.motion.tracks.filter((t) => 'chain' in t && t.chain.startsWith('skirt_'));
  const regionsLess = Object.fromEntries(Object.entries(cut.regions).filter(([n]) => n !== 'skirt_under'));
  const twice: Proposal = { ...cut, bones: [...cut.bones, ...skirtChains], meshes: { ...cut.meshes, skirt_under: cut.meshes.skirt }, regions: regionsLess, motion: { ...cut.motion, tracks: [...cut.motion.tracks, ...skirtTracks] } };
  const dupErr = refusals(() => checkProposal(C, twice));
  const dupChains = (dupErr?.problems ?? []).filter((q) => q.code === 'CONFIG_BONE_UNIQUE' && /declares the chain "skirt_[rcl]" a second time/.test(q.detail)).length;
  const keyedTwice = (dupErr?.problems ?? []).some((q) => q.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE');
  say(
    'PR78_A_PIECE_GIVEN_ITS_BASE_S_CHAIN_RULE_AGAIN_IS_REFUSED_BY_THE_LOADER_BY_NAME',
    dupErr !== null && dupChains === 3 && keyedTwice,
    `the skirt rule repeated for skirt_under (3 chains, 3 tracks, its mesh) -> ${dupChains} CONFIG_BONE_UNIQUE chain refusal(s) for skirt_r/c/l, CONFIG_BONE_PROPERTY_KEYED_ONCE ${keyedTwice ? 'present' : 'ABSENT'}; e.g. ${dupErr?.problems[0]?.code}: ${dupErr?.problems[0]?.object} — ${dupErr?.problems[0]?.detail}`,
    "the planted proposal is the issue's: the gate that caught it then must still catch it, so PR77's green is the fix and not a loader that stopped looking",
  );

  // An assembly from before cut_from: the reader takes it, propose refuses by name, once per shared layer.
  const U = readPartSet(udir);
  const readsOk = refusals(() => readParts(join(udir, 'parts.json'))) === null;
  const unmarked = refusals(() => propose(U, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  const wantObjects = ['parts "skirt_under", "skirt" (full:bottomwear)', 'parts "coat", "lapel" (full:topwear)', 'parts "mop", "mop_lock" (head:back hair)', 'parts "fringe_lock", "fringe" (head:front hair)'];
  const got = (unmarked?.problems ?? []).map((q) => `${q.code} ${q.object}`);
  const said = (unmarked?.problems ?? []).every((q) => q.detail.endsWith('re-run assemble (1.6.0+) to record cut_from'));
  say(
    'PR79_PARTS_SHARING_A_LAYER_WITH_NO_CUT_FROM_ARE_READ_AND_PROPOSE_REFUSES_THEM_BY_NAME',
    readsOk && JSON.stringify(got) === JSON.stringify(wantObjects.map((o) => `PROPOSE_CUT_FROM_RECORDED ${o}`)) && said,
    `CUT_PARTS with cut_from stripped: parts.json ${readsOk ? 'reads' : 'is REFUSED'}; propose -> ${got.join('; ') || 'nothing'}; every detail ends with the re-run line: ${said}`,
    'parts.json is in draw order and a piece drawn "back" comes first, so with no cut_from which part takes the layer\'s rule is not in the file; propose says so per layer instead of guessing by order, while check, rig and the rest still read a 1.3.0-1.5.5 assembly',
  );

  // The plan propose's config check rebuilds: cut_from decides, not the file order.
  const shape = (a: Record<string, unknown>): string =>
    `plan ${(a.plan as Array<[string]>).map((e) => e[0]).join(',')}; cuts ${((a.cuts ?? []) as Array<{ from: string; into: string }>).map((q) => `${q.into}<-${q.from}`).join(',')}`;
  const marked = shape(proposalAssemble(C));
  const byOrder = shape(proposalAssemble(U));
  const wantMarked = 'plan skirt,sleeve_a,sleeve_b,face,coat,mop,fringe; cuts skirt_under<-skirt,fringe_lock<-fringe,mop_lock<-mop,lapel<-coat';
  const wantByOrder = 'plan skirt_under,sleeve_a,sleeve_b,face,coat,mop,fringe_lock; cuts skirt<-skirt_under,fringe<-fringe_lock,mop_lock<-mop,lapel<-coat';
  say(
    'PR80_A_PIECE_DRAWN_BEHIND_ITS_BASE_GOES_BACK_AS_THE_CUT_AND_ITS_BASE_AS_THE_PLAN_PART',
    marked === wantMarked && byOrder === wantByOrder,
    `with cut_from: ${marked} (by hand ${wantMarked}); the same file by order alone: ${byOrder} (by hand ${wantByOrder})`,
    'the old reading took the first part of a layer as its plan part, and a piece drawn "back" or before its base is first: skirt_under went back as the plan part and skirt as its cut. The loader cannot see the swap, so the reading itself is the control',
  );

  // The one rule that takes a piece (#199): a cut sleeve is a blob of its own, so the two-blob rule runs as for two layers.
  const hdir = join(dir, 'cut-sleeve');
  const pdir = join(dir, 'cut-sleeve-plain');
  const sleevePiece = PROPOSE_PARTS.map((p) => (p.name === 'sleeve_b' ? { ...p, from: 'full:handwear-r', cut_from: 'sleeve_a' } : p));
  writeProposeFixture(hdir, sleevePiece);
  writeProposeFixture(pdir, PROPOSE_PARTS);
  const H = readPartSet(hdir);
  const hp = propose(H, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const pp = propose(readPartSet(pdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const sleeveSame = JSON.stringify([hp.bones, hp.meshes, hp.regions, hp.motion]) === JSON.stringify([pp.bones, pp.meshes, pp.regions, pp.motion]);
  const hLoads = refusals(() => checkProposal(H, hp));
  say(
    'PR81_A_SLEEVE_CUT_FROM_A_HANDWEAR_PART_STILL_TAKES_THE_SLEEVE_RULE_AS_A_BLOB_OF_ITS_OWN',
    sleeveSame && hLoads === null && !hp.notes.some((n) => n.includes('a piece an assemble.cuts entry took')),
    `sleeve_b as a piece of sleeve_a (full:handwear-r): bones, meshes, regions and motion ${sleeveSame ? 'identical to' : 'DIFFERENT from'} PR01's two layers (sleeve chains ${hp.bones.map((b) => ('chain' in b ? b.chain : '')).filter((n) => n.startsWith('sleeve_')).join(', ')}); loads: ${codes(hLoads)}`,
    "issue #199's note tells the author to cut one sleeve out of a part holding both wrists and propose again; the sleeve rule names its chains by side, never once per part, so the piece repeats nothing and keeps its chain",
  );
}

/**
 * Issue #76: a figure with no face part gets a proposal, its face box derived
 * from the head run's hair and neck by the measured ratios and said in a note;
 * with nothing to derive from it is still refused by name; with a face the
 * fallback does not run.
 */
function runFacelessCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const fdir = join(dir, 'faceless');
  writeProposeFixture(fdir, FACELESS_PARTS, PROPOSE_RIG, true);
  const F = readPartSet(fdir);
  const fprop = propose(F, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  // Hand-derived from fixtures/propose.ts (hair `mop` top y 10 and `fringe` top y 20, neck `throat` 90,110 20x30) and the ratios
  // written in src/propose.ts (1.067, 0.131, 0.798): span L = 110 - 10 = 100; face height 1.067 L = 106.7;
  // top 10 + 0.131 L = 23.1; width 0.798 x 106.7 = 85.1466; centred on the neck's x 100 -> x0 = 57.4267.
  //   no eyewhite -> axis 100; chin 23.1 + 106.7 = 129.8; neck y = (129.8 + 140) / 2 = 134.9 -> 135;
  //   head y 23.1 + 0.88 x 106.7 = 116.996 -> 117; hip (100, 150 + 0.14 x 106.7 = 164.938) -> 165;
  //   chest y 134.9 + 0.5 x (164.938 - 134.9) = 149.919 -> 150; the hair ends at y 60, above
  //   neck y + 0.5 face heights (188.25), so a bun at (100, 10 + 0.36 x 50 = 28), tip (100, 60 - 5 = 55);
  //   skirt chains from y 184.938 in steps of (246 - 184.938) / 3 -> 185, 205, 226, tip 246 (x as PR01);
  //   the sleeves read no face value, so they are PR01's. The fringe (70,20 60x40): eye line 23.1 + 0.5 x 106.7 = 76.45,
  //   brow line 76.45 - 0.18 x 106.7 = 57.244; bang x at 57.4267 + f x 85.1466 for f 0.25 / 0.5 / 0.75 = 78.713, 100, 121.287;
  //   links at y 20 + 13 = 33 and (33 + 57.244) / 2 + 6 = 51.122, tips at 57.244 + 19 = 76.244, x + dx and x + 1.8 dx (dx -10, 0, 10).
  const fbox = faceBoxOf(F).box;
  const wantBox = [57.4267, 23.1, 85.1466, 106.7];
  const boxOk = fbox.every((v, i) => Math.abs(v - wantBox[i]) < 1e-9);
  const want: Record<string, string> = {
    hip: '[100,165]',
    chest: '[100,150]',
    neck: '[100,135]',
    head: '[100,117]',
    bun: '[[100,28]]->[100,55]',
    bang_r: '[[79,33],[69,51]]->[61,76]',
    bang_c: '[[100,33],[100,51]]->[100,76]',
    bang_l: '[[121,33],[131,51]]->[139,76]',
    sleeve_r: '[[30,115],[30,128],[30,140]]->[30,156]',
    sleeve_l: '[[170,115],[170,128],[170,140]]->[170,156]',
    skirt_r: '[[84,185],[84,205],[84,226]]->[84,246]',
    skirt_c: '[[100,185],[100,205],[100,226]]->[100,246]',
    skirt_l: '[[115,185],[115,205],[115,226]]->[115,246]',
  };
  const bunAt = fprop.bones.find((b) => 'name' in b && b.name === 'bun');
  const shown = (n: string): string => (n === 'bun' ? (bunAt !== undefined && 'name' in bunAt ? `[${JSON.stringify(bunAt.at)}]->${JSON.stringify(bunAt.tip ?? null)}` : 'absent') : boneAt(fprop.bones, n));
  const wrong = Object.entries(want).filter(([n, v]) => shown(n) !== v).map(([n, v]) => `${n} ${shown(n)} (want ${v})`);
  const names = fprop.bones.map((b) => ('name' in b ? b.name : b.chain));
  const fLoads = refusals(() => checkProposal(F, fprop));
  const fText = serializeProposal(fprop);
  say(
    'PR46_A_FACELESS_FIGURE_TAKES_ITS_FACE_BOX_FROM_THE_HEAD_RUN_HAIR_AND_NECK_BY_THE_MEASURED_RATIOS',
    boxOk && wrong.length === 0 && names.join(',') === 'hip,chest,neck,head,bun,bang_r,bang_c,bang_l,sleeve_r,sleeve_l,skirt_r,skirt_c,skirt_l' && fLoads === null && fText === serializeProposal(propose(readPartSet(fdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `box [${fbox.map((v) => v.toFixed(4)).join(', ')}] (want [${wantBox.join(', ')}]); ${names.length} bone entries (${names.join(', ')}); ${wrong.length === 0 ? 'every coordinate as derived' : `wrong: ${wrong.join('; ')}`}; loads: ${codes(fLoads)}; two runs ${fText === serializeProposal(propose(readPartSet(fdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) ? 'identical' : 'DIFFERENT'}`,
    'issue #76: the decomposer can find back hair and a neck and no face (a figure turned away, a partner half hidden); the proposer used to refuse outright, and now derives the face box every rule scales by from the hair\'s top and the neck\'s top by ratios measured on the two public examples — so every value here follows from the fixture\'s rectangles and those three written ratios',
  );

  const wantNote =
    "no face part: face box derived from the head run's hair (mop, fringe; top y=10) and neck (throat; top y=110, centre x=100.0), a span of 100 px — " +
    "height 1.067 of the span, top 0.131 of it below the hair's top, width 0.798 of the height, centred on the neck: x 57.4, y 23.1, 85.1x106.7 (ratios measured on the two public examples); " +
    'head, neck, the eye line when there is no eyewhite and every face-height scale are read off this guess, so correct those bones against the overlay; ' +
    'nothing to read for the eye bones, the eye axis, the blink and its still pieces (no eyewhite-r or eyewhite-l part), the brow bones (no eyebrow-r or eyebrow-l part), the mouth bone (no mouth part)';
  const blinkNote = "no blink: no eyewhite part (looked for: eyewhite-r, eyewhite-l), so the blink's eyes group would name no bone";
  // The same figure with two eyewhites, a brow and a mouth (variant A of the card's measurement): the note keeps its box and drops the rules that now have a part to read.
  const featured: ProposeFixturePart[] = [
    ...FACELESS_PARTS,
    { name: 'white_a', from: 'head:eyewhite-r', x: 80, y: 60, w: 10, h: 6, colour: [250, 250, 250] },
    { name: 'white_b', from: 'head:eyewhite-l', x: 110, y: 60, w: 10, h: 6, colour: [250, 250, 250] },
    { name: 'lip', from: 'head:mouth', x: 95, y: 100, w: 10, h: 4, colour: [200, 80, 80] },
  ];
  const adir = join(dir, 'faceless-featured');
  writeProposeFixture(adir, featured, PROPOSE_RIG, true);
  const aprop = propose(readPartSet(adir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantA = `${wantNote.slice(0, wantNote.indexOf('; nothing to read for'))}; nothing to read for the brow bones (no eyebrow-r or eyebrow-l part); the blink shuts the eyes over no face part, so check's BLINK_NO_HOLE says whether anything shows through`;
  say(
    'PR47_THE_FALLBACK_NOTE_NAMES_THE_PARTS_THE_BOX_AND_THE_RATIOS_AND_EACH_FACE_RULE_LEFT_WITH_NOTHING_TO_READ',
    fprop.notes[0] === wantNote && fprop.notes.includes(blinkNote) && fprop.notes.filter((n) => n.startsWith('no face part')).length === 1 && aprop.notes[0] === wantA && !aprop.notes.includes(blinkNote) && 'blink' in aprop.motion,
    `faceless: notes[0] ${fprop.notes[0] === wantNote ? 'as written' : `"${fprop.notes[0]}"`}, the no-blink note ${fprop.notes.includes(blinkNote) ? 'present' : 'ABSENT'}; with eyewhites and a mouth: notes[0] ${aprop.notes[0] === wantA ? 'names only the brow bones' : `"${aprop.notes[0]}"`}, blink ${'blink' in aprop.motion ? 'proposed' : 'absent'}`,
    'a proposal that guessed says so where an agent reads it: which parts were read, the box derived and the ratios, and by name every rule a face feature feeds that has no part to read — the eye, brow and mouth rules read their own parts, not the face box, so with eyewhites present the blink is proposed and the note no longer lists it',
  );

  const refusalOf = (sub: string, parts: ProposeFixturePart[]): Problem | null => {
    const d = join(dir, sub);
    writeProposeFixture(d, parts);
    const e = refusals(() => propose(readPartSet(d), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    return e === null ? null : e.problems[0];
  };
  const head = 'holds no part from a "face" layer';
  const fallback = 'and the face-less fallback, which derives a face box from the head run\'s hair ("front hair" or "back hair") and its "neck", cannot: ';
  const none = refusalOf('faceless-none', PROPOSE_PARTS.filter((p) => p.name !== 'face'));
  const wantNone = `${head} (found: full:bottomwear, full:handwear-r, full:handwear-l); head, neck, the eye axis and the face height every other rule scales by all come from it, ${fallback}the head run has neither`;
  const noHair = refusalOf('faceless-no-hair', FACELESS_PARTS.filter((p) => p.name !== 'mop' && p.name !== 'fringe'));
  const noNeck = refusalOf('faceless-no-neck', FACELESS_PARTS.filter((p) => p.name !== 'throat'));
  const low = refusalOf('faceless-low-hair', FACELESS_PARTS.map((p) => (p.name === 'mop' || p.name === 'fringe' ? { ...p, y: 120 } : p)));
  const cliOut = join(dir, 'faceless-none-out');
  const cli = runCli(['propose', '--parts', join(dir, 'faceless-none'), '--source', join(dir, 'faceless-none', 'painting.png'), '--out', cliOut, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const endsAs = (p: Problem | null, tail: string): boolean => p !== null && p.code === 'PROPOSE_FACE_PRESENT' && p.object === 'parts.json' && p.detail.endsWith(`${fallback}${tail}`);
  say(
    'PR48_NOTHING_TO_DERIVE_FROM_IS_STILL_PROPOSE_FACE_PRESENT_AND_THE_MESSAGE_NAMES_THE_FALLBACK_AND_WHAT_IT_NEEDS',
    none !== null &&
      none.code === 'PROPOSE_FACE_PRESENT' &&
      none.detail === wantNone &&
      endsAs(noHair, 'the head run has a neck (throat) but no hair part') &&
      endsAs(noNeck, 'the head run has hair (mop, fringe) but no "neck" part') &&
      endsAs(low, "the hair's top, y=120, is not above the top of throat, y=110, so there is no span to scale") &&
      cli.status === 1 &&
      !existsSync(join(cliOut, 'proposal.json')),
    [none, noHair, noNeck, low].map((p) => (p === null ? 'NOT REFUSED' : `${p.code}: …${p.detail.slice(p.detail.indexOf('cannot: '))}`)).join(' | ') + `; CLI exit ${cli.status}, proposal.json ${existsSync(join(cliOut, 'proposal.json')) ? 'WRITTEN' : 'not written'}`,
    'never a proposal from nothing: with no head-run part, with a neck and no hair, with hair and no neck, or with the hair starting below the neck, there is no span to derive a face box from, and the refusal says what the fallback reads and which half is missing',
  );

  const moved = (r: Partial<FacelessRatios>): [number, number, number, number] => faceBoxOf(F, { ...FACELESS_RATIOS, ...r }).box;
  const h = moved({ heightOfSpan: 1.2 });
  const t = moved({ topOfSpan: 0.2 });
  const w = moved({ widthOfHeight: 0.9 });
  // By hand: height 1.2 x 100 = 120; top 10 + 0.2 x 100 = 30; width 0.9 x 106.7 = 96.03, x0 100 - 48.015 = 51.985.
  say(
    'PR49_EACH_RATIO_CHANGED_MOVES_THE_DERIVED_BOX_BY_THE_HAND_COMPUTED_AMOUNT',
    Math.abs(h[3] - 120) < 1e-9 && Math.abs(t[1] - 30) < 1e-9 && Math.abs(w[2] - 96.03) < 1e-9 && Math.abs(w[0] - 51.985) < 1e-9 && boxOk,
    `height of span 1.2 -> face height ${h[3].toFixed(4)}; top of span 0.2 -> top ${t[1].toFixed(4)}; width of height 0.9 -> width ${w[2].toFixed(4)}, x0 ${w[0].toFixed(4)}; the written ratios -> [${fbox.map((v) => v.toFixed(4)).join(', ')}]`,
    'the planted negative: a box that did not move when a ratio moved would mean the ratio is not what derives it, and PR46\'s hand values would pass for the wrong reason',
  );

  const wdir = join(dir, 'faceless-with-face');
  const withFace: ProposeFixturePart[] = [...FACELESS_PARTS, PROPOSE_PARTS.find((p) => p.name === 'face') as ProposeFixturePart];
  writeProposeFixture(wdir, withFace, PROPOSE_RIG, true);
  const W = readPartSet(wdir);
  const wprop = propose(W, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wb = faceBoxOf(W);
  // By hand, from the face 80,40 40x50: axis 100, chin 90, neck y (90 + 140) / 2 = 115, head y 40 + 44 = 84,
  // hip 150 + 7 = 157, chest 115 + 0.5 x 42 = 136. The fallback on the same parts would put the head at y 117 (PR46).
  const wWant = { hip: '[100,157]', chest: '[100,136]', neck: '[100,115]', head: '[100,84]' };
  const wWrong = Object.entries(wWant).filter(([n, v]) => boneAt(wprop.bones, n) !== v);
  say(
    'PR50_WITH_A_FACE_PRESENT_THE_FALLBACK_DOES_NOT_RUN',
    wb.note === null && wb.box.join(',') === '80,40,40,50' && wWrong.length === 0 && !wprop.notes.some((n) => n.startsWith('no face part')) && boneAt(fprop.bones, 'head') !== boneAt(wprop.bones, 'head'),
    `the same hair and neck with a face: box [${wb.box.join(', ')}], note ${wb.note === null ? 'none' : 'WRITTEN'}; ${Object.keys(wWant).map((n) => `${n} ${boneAt(wprop.bones, n)}`).join(', ')}; planted (the fallback's box on these parts): head ${boneAt(fprop.bones, 'head')}, which this control would refuse`,
    'the fallback is for a figure with no face; one with a face reads the face, as the reference did, so both public proposals are unchanged — a fallback that ran anyway would move the head from y 84 to y 117 here',
  );

  // #1113: historical two-example ratio provenance is retired; PR46–PR50 retain the definition and all functional controls.

  // The face-less proposal, pasted into a config, through the rig stage and check: the face-reading lines SKIP by name.
  const cfg = join(fdir, 'config.json');
  writeFileSync(cfg, JSON.stringify(proposalConfig(FACELESS_PARTS, fprop)));
  const rig = runCli(['rig', '--config', cfg, '--parts', fdir, '--out', join(fdir, 'rig')]);
  const chk = runCli(['check', '--rig', join(fdir, 'rig'), '--parts', fdir, '--out', join(fdir, 'check')]);
  const line = (n: string): string => (chk.out.split('\n').find((l) => l.includes(`${n}:`)) ?? '').trim();
  const stillWant = 'STILL_REGIONS_DARK: SKIP — no part comes from a See-through "face" or "footwear" layer, so there is no still region to read';
  const blinkWant = 'BLINK_NO_HOLE: SKIP — no part comes from a See-through "eyewhite" layer, so there is no eye to look behind';
  say(
    'PR51_THE_FACELESS_PROPOSAL_RIGS_GREEN_AND_CHECK_SKIPS_THE_FACE_READING_LINES_BY_NAME',
    rig.status === 0 && chk.status === 0 && chk.out.includes('check: PASS') && line('STILL_REGIONS_DARK') === stillWant && line('BLINK_NO_HOLE') === blinkWant,
    `rig exit ${rig.status}; check exit ${chk.status} (${chk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}); "${line('STILL_REGIONS_DARK')}"; "${line('BLINK_NO_HOLE')}"`,
    'a derived face box is a proposal an agent pastes and builds, so it must clear rigc\'s gate; and check reads the face only where a face part is, so its face half and the blink say SKIP with the reason — never a pass on a face nobody measured',
  );
}

/** Issue #45: irides and lashes on a side with no eyewhite ride head as regions, with the cause in a note — not a region on an eye bone nobody made. */
function runEyelessFeatureCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const idir = join(dir, 'iris-no-eyewhite');
  writeProposeFixture(idir, IRIS_NO_EYEWHITE_PARTS, STRAND_RIG, true);
  const I = readPartSet(idir);
  const iprop = propose(I, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantNote = 'no eyewhite part for eye_r, eye_l (looked for: eyewhite-r, eyewhite-l): iris_a (head:irides-r), lash_b (head:eyelash-l) are placed on head as regions, rigid with the head and not blinking — an eye bone comes only from an eyewhite';
  const iLoads = refusals(() => checkProposal(I, iprop));
  const icfg = join(idir, 'config.json');
  writeFileSync(icfg, JSON.stringify(proposalConfig(IRIS_NO_EYEWHITE_PARTS, iprop)));
  const irig = runCli(['rig', '--config', icfg, '--parts', idir, '--out', join(idir, 'rig')]);
  const iBones = iprop.bones.map((b) => ('name' in b ? b.name : b.chain));
  // The mutant: the proposal as it was written before #45, both parts on the eye bones nobody made.
  const before = { ...iprop, regions: { ...iprop.regions, iris_a: 'eye_r', lash_b: 'eye_l' } };
  const beforeLoads = refusals(() => checkProposal(I, before));
  say(
    'PR40_AN_IRIS_AND_A_LASH_WITH_NO_EYEWHITE_RIDE_HEAD_WITH_THE_CAUSE_IN_A_NOTE',
    iprop.regions.iris_a === 'head' &&
      iprop.regions.lash_b === 'head' &&
      !iBones.includes('eye_r') &&
      !iBones.includes('eye_l') &&
      !('blink' in iprop.motion) &&
      iprop.notes.includes(wantNote) &&
      iLoads === null &&
      irig.status === 0 &&
      codes(beforeLoads) === 'CONFIG_NAME_RESOLVES config.regions.iris_a; CONFIG_NAME_RESOLVES config.regions.lash_b' &&
      serializeProposal(iprop) === serializeProposal(propose(readPartSet(idir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `regions iris_a -> ${iprop.regions.iris_a}, lash_b -> ${iprop.regions.lash_b}; eye bones ${JSON.stringify(iBones.filter((b) => b.startsWith('eye')))}; notes ${JSON.stringify(iprop.notes.filter((n) => n.includes('eyewhite')))}; loads: ${codes(iLoads)}; rig exit ${irig.status}; the pre-#45 regions (eye_r, eye_l) -> ${codes(beforeLoads)}`,
    'issue #45: the proposer wrote the iris and the lash onto eye_r / eye_l, which only an eyewhite makes, and the loader refused the symptom (config.regions.iris_a — is "eye_r"); head is the bone the eye bone would hang from and the one the face already rides, so nothing is invented, the proposal still loads and rigs green, and the note names the cause and the tags looked for',
  );

  const odir = join(dir, 'one-eyewhite');
  writeProposeFixture(odir, ONE_EYEWHITE_PARTS, STRAND_RIG, true);
  const O = readPartSet(odir);
  const oprop = propose(O, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantOne = 'no eyewhite part for eye_l (looked for: eyewhite-l): lash_b (head:eyelash-l) is placed on head as a region, rigid with the head and not blinking — an eye bone comes only from an eyewhite';
  const oLoads = refusals(() => checkProposal(O, oprop));
  const ocfg = join(odir, 'config.json');
  writeFileSync(ocfg, JSON.stringify(proposalConfig(ONE_EYEWHITE_PARTS, oprop)));
  const orig = runCli(['rig', '--config', ocfg, '--parts', odir, '--out', join(odir, 'rig')]);
  say(
    'PR41_WITH_ONE_EYEWHITE_ITS_IRIS_RIDES_THE_EYE_BONE_AND_THE_OTHER_SIDES_LASH_RIDES_HEAD',
    oprop.regions.eye_a === 'eye_r' &&
      oprop.regions.iris_a === 'eye_r' &&
      oprop.regions.lash_b === 'head' &&
      JSON.stringify(oprop.motion.blink?.eyes ?? null) === '["eye_r"]' &&
      oprop.notes.includes(wantOne) &&
      oprop.notes.filter((n) => n.includes('no eyewhite part')).length === 1 &&
      oLoads === null &&
      orig.status === 0,
    `regions eye_a -> ${oprop.regions.eye_a}, iris_a -> ${oprop.regions.iris_a}, lash_b -> ${oprop.regions.lash_b}; blink eyes ${JSON.stringify(oprop.motion.blink?.eyes ?? null)}; notes ${JSON.stringify(oprop.notes.filter((n) => n.includes('eyewhite')))}; loads: ${codes(oLoads)}; rig exit ${orig.status}`,
    'the rule is per side: the eye bone the right eyewhite makes still carries its iris and blinks, and only the side with no eyewhite falls back to head, named in the note with only that side\'s tag',
  );
}

/** A pose's parts and painting on disk (soft edges, so a build can be checked), and its keypoint file beside them. */
function poseDir(
  dir: string,
  name: PoseName,
  { writeProposeFixture }: ProposeSuiteDependencies,
): string {
  const d = join(dir, `pose-${name}`);
  writeProposeFixture(d, POSES[name].parts, POSES[name].rig, true);
  writeFileSync(join(d, 'keypoints.json'), JSON.stringify(POSES[name].keypoints));
  return d;
}

/** A drafted limb (issue #349) as one line: `<part> <from> <bone>[ <joint>]` per segment, or `none`. */
function limbText(p: Proposal, name: string): string {
  const l = p.limbs?.[name];
  return l === undefined ? 'none' : l.segments.map((sg) => [sg.part, sg.from, sg.bone, ...(sg.joint === undefined ? [] : [sg.joint])].join(' ')).join(' | ');
}

function runKeypointPoseCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const { boneAt, codes, jointNoteLines, poseJoints, proposalConfig, readPartSet, refusals, runCli } = dependencies;
  const SP = poseDir(dir, 'standing', dependencies);
  const SE = poseDir(dir, 'seated', dependencies);
  const LY = poseDir(dir, 'lying', dependencies);
  const Ps = readPartSet(SP);
  const Pe = readPartSet(SE);
  const Pl = readPartSet(LY);
  const Js = poseJoints('standing');
  const Je = poseJoints('seated');
  const Jl = poseJoints('lying');
  const st = propose(Ps, Js, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const se = propose(Pe, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const ly = propose(Pl, Jl, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });

  // Standing (fixtures/poses.ts): neck (100, 98); hips (90, 160) and (110, 160) -> hip (100, 160); chest half way along
  // neck -> hip = (100, 129); head stays the rule's, axis 100 (the eyewhites' centres 91 and 109), 40 + 0.88*50 = 84.
  // Sleeves: r (30,104) -> (30,130), tip (30,152); l (170,104) -> (170,130), tip (170,152). Issue #349: each arm is a
  // limb — sleeve_a cut at the elbow into upperarm_r on sleeve_r0 and forearm_r on sleeve_r1, each a region; the part
  // has no mesh, so no stub (issue #347 had already dropped it). Skirt chains hang from hip y + 20 = 180 to 250 - 4 = 246,
  // three steps of 22: 180, 202, 224 (x as in PR01).
  const wantSt: Record<string, string> = {
    hip: '[100,160]',
    chest: '[100,129]',
    neck: '[100,98]',
    head: '[100,84]',
    eye_r: '[91,63]',
    eye_l: '[109,63]',
    sleeve_r: '[[30,104],[30,130]]->[30,152]',
    sleeve_l: '[[170,104],[170,130]]->[170,152]',
    skirt_c: '[[100,180],[100,202],[100,224]]->[100,246]',
  };
  const wrongSt = Object.entries(wantSt).filter(([n, v]) => boneAt(st.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(st.bones, n)} (want ${v})`);
  const stSegs = `${limbText(st, 'arm_r')}; ${limbText(st, 'arm_l')}; meshes ${JSON.stringify([st.meshes.sleeve_a ?? null, st.meshes.sleeve_b ?? null])}; regions ${['upperarm_r', 'forearm_r', 'upperarm_l', 'forearm_l'].map((n) => st.regions[n]).join(' ')}`;
  const stTracks = JSON.stringify(st.motion.tracks.filter((t) => 'chain' in t && t.chain.startsWith('sleeve_')).map((t) => ('chain' in t ? [t.chain, t.amps] : null)));
  const stLint = lint(Ps, st, Js);
  say(
    'PR55_STANDING_JOINTS_PLACE_NECK_HIP_CHEST_AND_EACH_SLEEVE_AS_GIVEN',
    wrongSt.length === 0 &&
      stSegs === 'upperarm_r sleeve_a sleeve_r0 | forearm_r sleeve_a sleeve_r1 elbow; upperarm_l sleeve_b sleeve_l0 | forearm_l sleeve_b sleeve_l1 elbow; meshes [null,null]; regions sleeve_r0 sleeve_r1 sleeve_l0 sleeve_l1' &&
      stTracks === '[["sleeve_r",[0.2,0.6]],["sleeve_l",[-0.2,-0.6]]]' &&
      stLint.findings.length === 0 &&
      stLint.basis?.torso.read === true &&
      refusals(() => checkProposal(Ps, st)) === null,
    `${wrongSt.length === 0 ? Object.keys(wantSt).map((n) => `${n} ${boneAt(st.bones, n)}`).join(', ') : `wrong: ${wrongSt.join('; ')}`}; limbs ${stSegs}; sleeve tracks ${stTracks}; ${stLint.findings.length} LINT line(s) on the joints' rule set; loads: ${codes(refusals(() => checkProposal(Ps, st)))}`,
    'issue #75: an observed joint is used as given, so every torso and arm bone sits on the hand-written joint; the hip is the point between two joints, the chest keeps its rule between the placed ends, and the eye bones and head are measurements off the parts, which no joint overrides',
  );

  // Seated: neck (100, 77), hips -> (100, 145), chest (100, 111). Arms bent: r (66,84) -> (66,124), tip at the wrist (84,124);
  // l (134,84) -> (134,124), tip (116,124). The rule (no keypoints) puts the hip at the dress's top + 0.14*50 = 117 and the
  // chest at 76 + 0.5*(117 - 76) = 96.5 -> 96 (to even): 28 px above the joints' hip, and no screen rule can see it.
  const seRule = propose(Pe, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantSe: Record<string, string> = {
    hip: '[100,145]',
    chest: '[100,111]',
    neck: '[100,77]',
    head: '[100,64]',
    sleeve_r: '[[66,84],[66,124]]->[84,124]',
    sleeve_l: '[[134,84],[134,124]]->[116,124]',
  };
  const wrongSe = Object.entries(wantSe).filter(([n, v]) => boneAt(se.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(se.bones, n)} (want ${v})`);
  const seSegs = limbText(se, 'arm_l');
  // Issue #241: the seated legs get leg chains (PR82); issue #349: each leg is a limb on its part, a region per segment,
  // so no leg mesh is left for the off-art check to read, and the joints' rule set prints no line.
  const seLint = lint(Pe, se, Je).findings.map(lintLine).join('|');
  say(
    'PR56_SEATED_JOINTS_PLACE_THE_HIP_AT_THE_HIPS_AND_EACH_SLEEVE_ALONG_ITS_BENT_ARM',
    wrongSe.length === 0 &&
      seSegs === 'upperarm_l arm_b sleeve_l0 | forearm_l arm_b sleeve_l1 elbow' &&
      seLint === '' &&
      boneAt(seRule.bones, 'hip') === '[100,117]' &&
      boneAt(seRule.bones, 'chest') === '[100,96]' &&
      lint(Pe, seRule).findings.length === 0 &&
      refusals(() => checkProposal(Pe, se)) === null,
    `${wrongSe.length === 0 ? Object.keys(wantSe).map((n) => `${n} ${boneAt(se.bones, n)}`).join(', ') : `wrong: ${wrongSe.join('; ')}`}; arm_l ${seSegs}; with joints: ${seLint || 'no LINT line'}; the rule without joints: hip ${boneAt(seRule.bones, 'hip')}, chest ${boneAt(seRule.bones, 'chest')}, ${lint(Pe, seRule).findings.length} LINT line(s)`,
    'a seated figure\'s hip is where its thighs leave the torso, not the top of the skirt; the rule places it 28 px high and the screen-y lines pass it, because a hip below the chest and inside the figure is all they can ask — the joints say where it is',
  );

  // Lying (landscape 300x200): neck (62, 100); hips (150, 92) and (150, 108) -> (150, 100); chest (106, 100). The arms lie
  // along the body: r (75,67) -> (110,67), tip (145,67) on arm_a; l (75,133) -> (110,133), tip (145,133) on arm_b, each
  // a limb (issue #349). Read by screen y, this correct torso is a LINT line: hip y 100
  // is not larger than chest y 100.
  const wantLy: Record<string, string> = {
    hip: '[150,100]',
    chest: '[106,100]',
    neck: '[62,100]',
    head: '[40,114]',
    sleeve_r: '[[75,67],[110,67]]->[145,67]',
    sleeve_l: '[[75,133],[110,133]]->[145,133]',
  };
  const wrongLy = Object.entries(wantLy).filter(([n, v]) => boneAt(ly.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(ly.bones, n)} (want ${v})`);
  const lySegs = limbText(ly, 'arm_r');
  const lyJoint = lint(Pl, ly, Jl);
  const lyScreen = lint(Pl, ly).findings.map(lintLine);
  say(
    'PR57_LYING_JOINTS_PLACE_THE_TORSO_ALONG_THE_BODY_AND_LINT_READS_IT_THERE',
    wrongLy.length === 0 &&
      lySegs === 'upperarm_r arm_a sleeve_r0 | forearm_r arm_a sleeve_r1 elbow' &&
      lyJoint.findings.length === 0 &&
      lyJoint.basis?.chains.every((c) => c.line !== null) === true &&
      lyScreen.join('|') === 'LINT hip at [150, 100] is not below chest at [106, 100]: the hip must have the larger y, or breathing and the skirt hang from the shoulders' &&
      refusals(() => checkProposal(Pl, ly)) === null,
    `${wrongLy.length === 0 ? Object.keys(wantLy).map((n) => `${n} ${boneAt(ly.bones, n)}`).join(', ') : `wrong: ${wrongLy.join('; ')}`}; arm_r ${lySegs}; on the joints' rule set ${lyJoint.findings.length} LINT line(s); the same proposal read by screen y: ${lyScreen.join(' | ') || 'no line'}`,
    'the card\'s case: a reclining figure\'s torso runs across the painting, so "the hip has the larger y" is false of a correct rig; with the joints the torso is read along neck -> hips, and the sleeves follow the arms the joints declare',
  );

  // The card's failure, without keypoints, is today's behaviour, byte for byte (the comparison with main is in the PR):
  // the hip at the skirt's top + 7 = [160, 87], the chest at 126 + 0.5*(87 - 126) = 106.5 -> 106, both arms right of the eye
  // axis (x 40) so one blob split at it: sleeve_r on x 40 at y 106, 117, 128, and sleeve_l [40,106], [123,117], [137,128]
  // (fixtures/poses.ts) — six links off arm_a (dilated: x 55..164, y 45..88) and four off arm_b (y 111..154).
  const lyOut = join(dir, 'pose-lying-out');
  const noKp = runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', lyOut, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const wantNoKp = [
    ...['arm_a', 'arm_b'].flatMap((m) =>
      [
        ['sleeve_r0', '[40, 106]'],
        ['sleeve_r1', '[40, 117]'],
        ['sleeve_r2', '[40, 128]'],
        ['sleeve_l0', '[40, 106]'],
        ...(m === 'arm_a'
          ? [
              ['sleeve_l1', '[123, 117]'],
              ['sleeve_l2', '[137, 128]'],
            ]
          : []),
      ].map(([b, at]) => `LINT ${b} at ${at} is off the art of mesh '${m}'`),
    ),
    'LINT hip at [160, 87] is not below chest at [160, 106]: the hip must have the larger y, or breathing and the skirt hang from the shoulders',
    '11 LINT line(s) over 3 mesh(es) and the hip',
  ];
  const printedNoKp = noKp.out.split('\n').filter((l) => l.startsWith('LINT ') || / LINT line\(s\) /.test(l));
  const withKp = runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', join(dir, 'pose-lying-kp'), '--keypoints', join(LY, 'keypoints.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const printedKp = withKp.out.split('\n').filter((l) => l.startsWith('LINT ') || l.startsWith('lint ') || / LINT line\(s\) /.test(l));
  say(
    'PR58_WITHOUT_KEYPOINTS_THE_LYING_FIGURE_PRINTS_TODAYS_LINT_LINES_AND_WITH_THEM_NONE',
    noKp.status === 0 &&
      printedNoKp.join('|') === wantNoKp.join('|') &&
      !noKp.out.includes('lint rule set') &&
      !noKp.out.includes('keypoints:') &&
      withKp.status === 0 &&
      printedKp.filter((l) => l.startsWith('LINT ')).length === 0 &&
      printedKp[0]?.startsWith('lint rule set: joints (person "a")') === true &&
      printedKp[printedKp.length - 1] === '0 LINT line(s) over 1 mesh(es) and the hip',
    `without --keypoints: ${printedNoKp.length - 1} LINT line(s), ${printedNoKp.join(' | ') === wantNoKp.join(' | ') ? 'every one as derived' : `NOT as derived: ${printedNoKp.join(' | ')}`}; with them: ${printedKp.join(' | ')}`,
    'the negative control is today\'s behaviour: the card\'s own symptom — the hip not below the chest and the sleeve links off both arms\' art — must still print without the flag, line for line, so nothing about the default changed; with the joints the same figure lints clean',
  );

  // Every joint is said once and a missing one is never shown as observed. Standing: neck, the two hips, the six arm
  // joints and the two eyes each get a line of their own; nose, the knees, the ankles (not listed) and the ears share the
  // last. The checker is planted with a note list that says r_ear (missing) was observed.
  const stNotes = jointNoteLines(st);
  const sayingOf = (notes: readonly string[], n: string): number => notes.filter((l) => new RegExp(`(^|, |reads )${n} (observed|occluded|missing)`).test(l)).length;
  const unsaid = KEYPOINT_NAMES.filter((n) => sayingOf(stNotes, n) !== 1);
  const shownObserved = (notes: readonly string[], J: RigJoints): string[] => KEYPOINT_NAMES.filter((n) => J.joints[n].state !== 'observed' && notes.some((l) => l.includes(`${n} observed`)));
  const plantedNotes = [...stNotes.slice(0, -1), stNotes[stNotes.length - 1].replace('r_ear missing', 'r_ear observed at [0.0, 0.0]')];
  const wantStNotes = [
    'keypoints: person "a" from "hand-written for the rig-parts selftest", painting 200x300 px to the 200x300 rig by the overlay\'s map (x * 200/200, y * 300/300); a joint with a position places its bone in place of the rule, a joint without one leaves the bone to its rule, and no bone is authored from a joint that no rule places',
    'neck observed at [100.0, 98.0]: used as given for bone neck',
    'r_hip observed at [90.0, 160.0]: used as given for bone hip, the midpoint of r_hip and l_hip — a point between two joints, not a joint',
    'l_hip observed at [110.0, 160.0]: used as given for bone hip, the midpoint of r_hip and l_hip — a point between two joints, not a joint',
    'chest: its rule, half way from neck to hip, taken along the line from neck [100.0, 98.0] to hip [100.0, 160.0] rather than down the screen',
    'r_shoulder observed at [30.0, 104.0]: used as given for chain sleeve_r, link 0 (the wrist lies on sleeve_a)',
    'r_elbow observed at [30.0, 130.0]: used as given for chain sleeve_r, link 1 (the wrist lies on sleeve_a)',
    'r_wrist observed at [30.0, 152.0]: used as given for chain sleeve_r, the tip (the wrist lies on sleeve_a)',
    'l_shoulder observed at [170.0, 104.0]: used as given for chain sleeve_l, link 0 (the wrist lies on sleeve_b)',
    "l_elbow occluded at [170.0, 130.0] (score 0.4, the producer's): used as the producer's estimate for chain sleeve_l, link 1 (the wrist lies on sleeve_b)",
    'l_wrist observed at [170.0, 152.0]: used as given for chain sleeve_l, the tip (the wrist lies on sleeve_b)',
    'r_eye observed at [92.0, 63.0]: bone eye_r is measured off white_a (its box centre [91.0, 63.0]) and is not moved; the joint is 1.0 px from it',
    'l_eye observed at [112.0, 67.0]: bone eye_l is measured off white_b (its box centre [109.0, 63.0]) and is not moved; the joint is 5.0 px from it',
    'no rule reads nose observed at [100.0, 72.0], r_knee observed at [92.0, 230.0], r_ankle missing (not listed), l_knee observed at [108.0, 230.0], l_ankle missing (not listed), r_ear missing, l_ear occluded with no position — no bone is authored from them',
  ];
  say(
    'PR59_EVERY_JOINT_IS_SAID_ONCE_AND_A_MISSING_ONE_IS_NEVER_SHOWN_AS_OBSERVED',
    stNotes.join('\n') === wantStNotes.join('\n') && unsaid.length === 0 && shownObserved(stNotes, Js).length === 0 && shownObserved(plantedNotes, Js).join(',') === 'r_ear' && jointNoteLines(propose(Ps, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).length === 0,
    `${stNotes.length} keypoint note(s), ${stNotes.join('\n') === wantStNotes.join('\n') ? 'each as derived' : `NOT as derived: ${stNotes.join(' || ')}`}; joints said other than once: [${unsaid.join(', ')}]; shown as observed but not: [${shownObserved(stNotes, Js).join(', ')}]; planted (r_ear said observed): [${shownObserved(plantedNotes, Js).join(', ')}]; without joints ${jointNoteLines(propose(Ps, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).length} keypoint note(s)`,
    'every joint the proposer could use says how it was used — given, the producer\'s estimate, or the rule that stood in — and the rest are named with their state, so no joint is silent; the eye lines print the distance to the measured eye bone and apply no bar; a score is the producer\'s and is printed as given',
  );

  // A missing torso joint leaves its bone to the named rule. l_hip missing: the hip is the rule's, the skirt's top
  // 150 + 0.14*50 = 157; the neck is still the joint's, so the chest is half way along (100,98) -> (100,157) = 127.5 -> 128
  // (to even), and the torso joints declare no line, so LINT reads by screen y. neck missing (and the hips given): the
  // neck is the rule's, 90 + 0.12*50 = 96, the hip the joints' 160, the chest (100, 128).
  const noLHip = propose(Ps, poseJoints('standing', (k) => {
    k.people[0].joints.l_hip = { state: 'missing' };
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const noNeck = propose(Ps, poseJoints('standing', (k) => {
    delete k.people[0].joints.neck;
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const hipRule = 'the top of skirt (bottomwear) + 0.14 face heights';
  const noLHipNotes = jointNoteLines(noLHip);
  const noLHipBasis = lint(Ps, noLHip, poseJoints('standing', (k) => (k.people[0].joints.l_hip = { state: 'missing' })));
  say(
    'PR60_A_MISSING_TORSO_JOINT_LEAVES_ITS_BONE_TO_THE_RULE_THE_NOTE_NAMES',
    boneAt(noLHip.bones, 'hip') === '[100,157]' &&
      boneAt(noLHip.bones, 'chest') === '[100,128]' &&
      noLHipNotes.includes(`r_hip observed at [90.0, 160.0]: not used — bone hip is the midpoint of r_hip and l_hip, and l_hip has no position; the rule "${hipRule}" placed bone hip instead`) &&
      noLHipNotes.includes(`l_hip missing: the rule "${hipRule}" placed bone hip instead`) &&
      noLHipBasis.basis?.torso.read === false &&
      basisLines(noLHipBasis.basis as NonNullable<typeof noLHipBasis.basis>)[0] === 'lint rule set: screen — the torso joints do not declare a line (l_hip missing), so the hip is read by screen y as without keypoints; the off-art check is unchanged' &&
      boneAt(noNeck.bones, 'neck') === '[100,96]' &&
      boneAt(noNeck.bones, 'hip') === '[100,160]' &&
      boneAt(noNeck.bones, 'chest') === '[100,128]' &&
      jointNoteLines(noNeck).includes('neck missing (not listed): the rule "0.12 face heights below the chin, on the eye axis" placed bone neck instead'),
    `l_hip missing: hip ${boneAt(noLHip.bones, 'hip')}, chest ${boneAt(noLHip.bones, 'chest')}, notes ${JSON.stringify(noLHipNotes.filter((n) => n.includes('_hip')))}, rule set ${basisLines(noLHipBasis.basis as NonNullable<typeof noLHipBasis.basis>)[0]}; neck unlisted: neck ${boneAt(noNeck.bones, 'neck')}, hip ${boneAt(noNeck.bones, 'hip')}, chest ${boneAt(noNeck.bones, 'chest')}`,
    'a missing joint is not guessed from its neighbour: the rule the proposer always used places that bone, and the note names it; a hip is the point between two hip joints, so one alone is said to be unused rather than stood in for the pair',
  );

  // An arm whose joints are incomplete, or whose wrist does not say which sleeve it ends, hands every sleeve back to the
  // rule (PR01's chains), and every arm joint's note says why. r_wrist missing on the standing figure: sleeve_a carries no
  // complete arm. The seated r_wrist moved to (100, 124) lies within 15 px of both arms (arm_a x 60..89, arm_b x 110..139).
  const noWrist = propose(Ps, poseJoints('standing', (k) => (k.people[0].joints.r_wrist = { state: 'missing' })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const twoBlob = 'the two-blob sleeve rule (one chain per handwear blob, down its rows) stands in';
  const why = 'sleeve_a carries the wrist of no arm whose three joints are given (r_wrist has no position)';
  const between = propose(Pe, poseJoints('seated', (k) => (k.people[0].joints.r_wrist = { state: 'observed', at: [100, 124] })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const betweenWhy = 'r_wrist at [100.0, 124.0] lies on the art of 2 handwear parts (arm_a, arm_b), so it does not say which sleeve it ends';
  say(
    'PR61_AN_ARM_WITHOUT_ITS_THREE_JOINTS_OR_A_WRIST_ON_TWO_SLEEVES_LEAVES_EVERY_SLEEVE_TO_THE_RULE',
    boneAt(noWrist.bones, 'sleeve_r') === '[[30,115],[30,128],[30,140]]->[30,156]' &&
      boneAt(noWrist.bones, 'sleeve_l') === '[[170,115],[170,128],[170,140]]->[170,156]' &&
      jointNoteLines(noWrist).includes(`r_shoulder observed at [30.0, 104.0]: not used — ${why}; ${twoBlob}`) &&
      jointNoteLines(noWrist).includes(`l_wrist observed at [170.0, 152.0]: not used — ${why}; ${twoBlob}`) &&
      jointNoteLines(noWrist).includes(`r_wrist missing: ${twoBlob}`) &&
      boneAt(between.bones, 'sleeve_r') === '[[66,95],[66,104],[70,114]]->[73,126]' &&
      jointNoteLines(between).includes(`l_elbow observed at [134.0, 124.0]: not used — ${betweenWhy}; ${twoBlob}`),
    `r_wrist missing: sleeve_r ${boneAt(noWrist.bones, 'sleeve_r')}, sleeve_l ${boneAt(noWrist.bones, 'sleeve_l')}; notes ${JSON.stringify(jointNoteLines(noWrist).filter((n) => n.startsWith('r_')))}; a wrist on two arms: sleeve_r ${boneAt(between.bones, 'sleeve_r')}`,
    'a sleeve chain from joints needs the shoulder, elbow and wrist of one arm and the one part that arm ends in; with less, mixing one rule-placed sleeve beside a joint-placed one would read the parts by two rules at once, so the rule places all of them and each joint says why it was not used',
  );

  // Eye joints are compared with the eye bones, which are measured off the eyewhites and never moved: 1.0 px and 5.0 px
  // (a 3-4-5 triangle) on the standing figure; planted 100 px off — the bone stays and no bar refuses it.
  const far = propose(Ps, poseJoints('standing', (k) => (k.people[0].joints.l_eye = { state: 'observed', at: [109, 163] })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  say(
    'PR62_AN_EYE_JOINT_PRINTS_ITS_DISTANCE_TO_THE_MEASURED_EYE_BONE_AND_MOVES_NOTHING',
    boneAt(st.bones, 'eye_l') === boneAt(propose(Ps, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).bones, 'eye_l') &&
      boneAt(far.bones, 'eye_l') === '[109,63]' &&
      jointNoteLines(far).includes('l_eye observed at [109.0, 163.0]: bone eye_l is measured off white_b (its box centre [109.0, 63.0]) and is not moved; the joint is 100.0 px from it') &&
      jointNoteLines(ly).includes('r_eye observed at [30.0, 85.0]: no bone takes it — an eye bone comes only from an eyewhite part'),
    `eye_l with the joint 5 px off ${boneAt(st.bones, 'eye_l')}, with it 100 px off ${boneAt(far.bones, 'eye_l')}; ${jointNoteLines(far).find((n) => n.startsWith('l_eye')) ?? 'no l_eye note'}`,
    'an eye bone is a measurement off its eyewhite part, not a ratio, so a joint does not override it; the distance between the two is a figure for the reader, and no bar is applied because none has been measured',
  );

  // The torso relations, each planted on the lying proposal, neck joint (62, 100), hips' midpoint (150, 100), so a point's
  // share of the way is (x - 62) / 88. chest at [40, 100]: -22/88 = -0.25, not between. chest [130, 100] (68/88 = 0.77) with
  // hip [120, 100] (58/88 = 0.66): the hip is not past the chest, and it is 58 px from the neck joint, 30 from the hips.
  // hip [100, 100] (38/88) with chest [80, 100] (18/88): in order, but 38 px from the neck joint and 50 from the hips.
  const plantTorso = (moves: Record<string, [number, number]>): string[] =>
    lint(Pl, { bones: ly.bones.map((b) => ('name' in b && b.name in moves ? { ...b, at: moves[b.name] } : b)), meshes: ly.meshes }, Jl)
      .findings.filter((f) => f.kind !== 'off-art')
      .map(lintLine);
  const notBetween = plantTorso({ chest: [40, 100] });
  say(
    'PR63_WITH_JOINTS_A_CHEST_NOT_BETWEEN_THE_NECK_AND_THE_HIPS_IS_A_LINT_LINE',
    notBetween.join('|') === 'LINT chest at [40, 100] is not between the neck joint [62.0, 100.0] and the midpoint of the hip joints [150.0, 100.0]: it falls at -0.25 of the way from one to the other, and strictly between 0 and 1 is required' &&
      plantTorso({}).length === 0,
    `planted chest [40, 100]: ${notBetween.join(' | ') || 'no line'}; the proposal: ${plantTorso({}).length} line(s)`,
    'the chest is read off the joints, half way between them; a chest outside the segment the joints declare breathes from outside the torso, whichever way the torso lies',
  );
  const notPast = plantTorso({ chest: [130, 100], hip: [120, 100] });
  say(
    'PR64_WITH_JOINTS_A_HIP_NOT_PAST_THE_CHEST_ALONG_NECK_TO_HIPS_IS_A_LINT_LINE',
    notPast.join('|') === 'LINT hip at [120, 100] is not past chest at [130, 100] on the way from the neck joint to the hip joints (hip at 0.66, chest at 0.77 of the way): breathing and the skirt hang from the wrong end of the torso',
    `planted hip [120, 100], chest [130, 100]: ${notPast.join(' | ') || 'no line'}`,
    'the joint-frame form of "hip not below chest": below means further along the line from the neck to the hips, which is down the screen only for a figure standing upright',
  );
  const nearNeck = plantTorso({ chest: [80, 100], hip: [100, 100] });
  say(
    'PR65_WITH_JOINTS_A_HIP_NEARER_THE_NECK_JOINT_THAN_THE_HIPS_IS_A_LINT_LINE',
    nearNeck.join('|') === 'LINT hip at [100, 100] is nearer the neck joint [62.0, 100.0] (38.0 px) than the midpoint of the hip joints [150.0, 100.0] (50.0 px): a hip at the shoulders',
    `planted hip [100, 100], chest [80, 100]: ${nearNeck.join(' | ') || 'no line'}`,
    'the joint-frame form of "hip above a quarter of the figure": a hip nearer the neck than the hips is a hip at the shoulders, and the bar is the midpoint the definition gives, not a measured fraction',
  );

  // A sleeve chain must advance from its shoulder toward its wrist: sleeve_r's link 1 planted at [60, 67] falls 15 px
  // behind the shoulder (75, 67) along (1, 0) — still on arm_a's art (x 55..164), so only this line fires.
  const backwards = lint(Pl, { bones: ly.bones.map((b) => ('chain' in b && b.chain === 'sleeve_r' ? { ...b, points: [b.points[0], [60, 67] as [number, number]] } : b)), meshes: ly.meshes }, Jl).findings.map(lintLine);
  say(
    'PR66_WITH_JOINTS_A_SLEEVE_LINK_THAT_DOES_NOT_ADVANCE_FROM_SHOULDER_TO_WRIST_IS_A_LINT_LINE',
    backwards.join('|') === 'LINT sleeve_r1 at [60, 67] does not advance from r_shoulder toward r_wrist: it falls -15.0 px along that line and sleeve_r0 0.0 px, and each must fall further than the one before',
    `planted sleeve_r1 [60, 67]: ${backwards.join(' | ') || 'no line'}`,
    'a sleeve chain is the arm the joints declare, so its links run from the shoulder toward the wrist; a link that doubles back bends the sleeve against its own arm, which no screen-y rule can see on an arm lying across the painting',
  );

  // Without the neck joint the lying figure's torso joints declare no line: the screen rules run, and fire on the joint
  // hip [150, 100] under the chest half way to the rule's neck (40, 126): (95, 113). A neck at the hips' midpoint declares
  // no line either.
  const noNeckJ = poseJoints('lying', (k) => delete k.people[0].joints.neck);
  const lyNoNeck = propose(Pl, noNeckJ, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const lyNoNeckLint = lint(Pl, lyNoNeck, noNeckJ);
  const onePoint = lint(Pl, ly, poseJoints('lying', (k) => (k.people[0].joints.neck = { state: 'observed', at: [150, 100] })));
  say(
    'PR67_WITHOUT_THE_TORSO_JOINTS_THE_SCREEN_RULES_RUN_AND_THE_RULE_SET_LINE_SAYS_WHY',
    lyNoNeckLint.basis?.torso.read === false &&
      lyNoNeckLint.findings.map(lintLine).join('|') === 'LINT hip at [150, 100] is not below chest at [95, 113]: the hip must have the larger y, or breathing and the skirt hang from the shoulders' &&
      basisLines(lyNoNeckLint.basis as NonNullable<typeof lyNoNeckLint.basis>)[0].includes('(neck missing (not listed))') &&
      onePoint.basis?.torso.read === false &&
      basisLines(onePoint.basis as NonNullable<typeof onePoint.basis>)[0].includes('neck and the midpoint of r_hip and l_hip are one point, [150.0, 100.0], so they declare no line'),
    `neck unlisted: ${basisLines(lyNoNeckLint.basis as NonNullable<typeof lyNoNeckLint.basis>)[0]}; ${lyNoNeckLint.findings.map(lintLine).join(' | ')}; neck on the hips: ${basisLines(onePoint.basis as NonNullable<typeof onePoint.basis>)[0]}`,
    'the relation checks replace the screen rules only where the joints declare the torso; elsewhere the rules that ran before still run, and the first line says which set ran and on what basis',
  );

  // The three keypoint proposals pasted into configs (issue #349): each loads with its limbs block, and every arm part
  // is a region on its own sleeve link — the upper arm on link 0, the forearm on link 1 — with no mesh for the handwear
  // layer it is cut from. Building them is the assemble suite's (AS limb controls): the cut needs the layers.
  const loaded = (['standing', 'seated', 'lying'] as const).map((name) => {
    const p = { standing: st, seated: se, lying: ly }[name];
    const cfg = proposalConfig(POSES[name].parts, p);
    const hand = POSES[name].parts.filter((q) => q.from.includes('handwear')).map((q) => q.name);
    const regionsOk = ['r', 'l'].every((sd) => p.regions[`upperarm_${sd}`] === `sleeve_${sd}0` && p.regions[`forearm_${sd}`] === `sleeve_${sd}1`);
    return { name, loads: codes(refusals(() => parseConfig(cfg))), regionsOk, meshed: hand.filter((n) => n in p.meshes || n in p.regions) };
  });
  say(
    'PR68_THE_THREE_KEYPOINT_PROPOSALS_LOAD_WITH_THEIR_LIMBS_AND_EACH_ARM_PART_RIDES_ITS_LINK_ALONE',
    loaded.every((b) => b.loads === 'nothing' && b.regionsOk && b.meshed.length === 0),
    loaded.map((b) => `${b.name}: loads ${b.loads}; arm regions ${b.regionsOk ? 'on their links' : 'WRONG'}; handwear parts still attached ${JSON.stringify(b.meshed)}`).join('; '),
    'issue #349: an arm the joints place is cut at the elbow into two parts, each rigid on its link, so a bend is a rotation and nothing can pin it; the handwear layer is the limb\'s source and is not itself a part, so a config that still attached it would be refused (CONFIG_NAME_RESOLVES)',
  );

  // Without keypoints nothing moves; with them no bone is authored that the rules did not already name (ruling 8).
  const names = (p: Proposal): string[] => p.bones.map((b) => ('name' in b ? b.name : b.chain)).sort();
  const cases: Array<[string, PartSet, Proposal]> = [
    ['standing', Ps, st],
    ['seated', Pe, se],
    ['lying', Pl, ly],
  ];
  const same = cases.filter(([, P]) => serializeProposal(propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) === serializeProposal(propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) && lint(P, propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).basis === undefined);
  const extra = cases.flatMap(([n, P, p]) => names(p).filter((b) => !names(propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).includes(b)).map((b) => `${n}:${b}`));
  const plantedExtra = names({ ...st, bones: [...st.bones, { name: 'knee_r', parent: 'hip', at: [92, 230] }] }).filter((b) => !names(propose(Ps, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).includes(b));
  const moved = cases.filter(([, P, p]) => serializeProposal(p) !== serializeProposal(propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })));
  say(
    'PR69_WITHOUT_KEYPOINTS_NOTHING_MOVES_AND_WITH_THEM_NO_BONE_IS_AUTHORED',
    same.length === 3 && moved.length === 3 && extra.join(',') === 'seated:leg_l,seated:leg_r' && plantedExtra.join(',') === 'knee_r',
    `${same.length} of 3 poses propose the same bytes with the parameter absent and no LINT basis; with keypoints ${moved.length} of 3 differ (the comparison can see a move); bones a keypoint run adds: [${extra.join(', ')}]; planted knee_r: [${plantedExtra.join(', ')}]`,
    'ruling 7 and 8: the default path is the old one, and the joints say where joints are — no auxiliary or control bone is made from them; the chains a keypoint run adds are the leg rule\'s (issue #241), one per leg since issue #349, which runs only with the hips, knees and ankles given, on the one pose with a legwear part (the seated figure, PR82)',
  );

  runWristSnapCases(dir, SE, Pe, Je, se, say, dependencies);
  runLegChainCases(dir, Pe, Je, se, say, dependencies);
  runFigureLayerCases(dir, say, dependencies);
  runTrunkSegmentCases(dir, say, dependencies);
  runHeadFrameCases(say, dependencies);
  runFringeFrameCases(dir, say, dependencies);
}

/**
 * Issue #249: the fringe's columns in the head's frame. The tilted head (fixtures/propose.ts TILTED_FRINGE_PARTS):
 * eye_r (82, 82), eye_l (114, 58), roll 36.869898 degrees; along the bar u = (0.8, -0.6), down the face n = (0.6, 0.8)
 * as drawn. The eye midpoint M = (98, 70); the face box 60,40 80x80, so the brow line is 0.18 * 80 = 14.4 px above the
 * eye line (depth -14.4) and the tip's depth is -14.4 + 19 = 4.6. The columns' feet are M + s u for
 * s = 60 + f * 80 - 98 = -18, 2, 22: (83.6, 80.8), (99.6, 68.8), (115.6, 56.8). Each column runs up-left into the
 * fringe's top row, y 10 (centre 10.5): the pixels of that row within half a pixel of the column, across =
 * 0.8 (cx - fx) - 0.6 (cy - fy), are cx 30.5 and 31.5 for bang_r, 55.5 and 56.5 for bang_c, 80.5 and 81.5 for
 * bang_l; the first of each is the shallower, depth 0.6 (cx - fx) + 0.8 (cy - fy) = -88.1, -73.1, -58.1, so the art
 * starts half a pixel above: -88.6, -73.6, -58.6. The block is solid, so that run holds the brow line and a point 13
 * px in. Roots at depth -75.6, -60.6, -45.6: (38.24, 20.32) -> (38, 20), (63.24, 20.32) -> (63, 20), (88.24, 20.32)
 * -> (88, 20). Link 1 at depth (d0 - 14.4) / 2 + 6 = -39, -31.5, -24 and -10, 0, +10 across: (52.2, 55.6) -> (52, 56),
 * (80.7, 43.6) -> (81, 44), (109.2, 31.6) -> (109, 32). Tips at depth 4.6 and -18, 0, +18 across: (71.96, 95.28) ->
 * (72, 95), (102.36, 72.48) -> (102, 72), (132.76, 49.68) -> (133, 50).
 *
 * The page template the reference wrote there: x 80, 100, 120, root 13 below the box's top (y 23), link 1 at
 * (23 + 55.6) / 2 + 6 = 45.3 -> 45 (the brow line y 70 - 14.4 = 55.6), tip y 74.6 -> 75, steps -10/0/+10 and
 * -18/0/+18. In the head's frame a link (dx, dy) as drawn is across 0.8 dx - 0.6 dy and down 0.6 dx + 0.8 dy; the
 * limit is atan((10 + sqrt(2)) / down). bang_r0 (-10, 22): across -21.2, down 11.6, 61.3 degrees > 44.5; bang_r1
 * (-8, 30): 51.8 > 30.7; bang_c0 (0, 22): 36.9 > 33.0; bang_c1 (0, 30): 36.9 > 25.4; bang_l0 (10, 22): across -5.2,
 * down 23.6, 12.4 < 25.8 (its outward step happens to lean with the head) — silent; bang_l1 (8, 30): across -11.6,
 * down 28.8, 21.9 > 21.6. The new chains: bang_r0 (14, 36) across -10.4, down 37.2, 15.6 < 17.1; bang_r1 (20, 39)
 * 9.7 < 14.8; bang_c0 (18, 24) and bang_c1 (21, 28) across 0; bang_l0 (21, 12) across 9.6, down 22.2, 23.4 < 27.2;
 * bang_l1 (24, 18) 16.3 < 21.6.
 */
function runFringeFrameCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, readPartSet, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const at = (sub: string, parts: ProposeFixturePart[]): PartSet => {
    const d = join(dir, sub);
    writeProposeFixture(d, parts);
    return readPartSet(d);
  };
  const Pt = at('fringe-tilted', TILTED_FRINGE_PARTS);
  const tp = propose(Pt, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const want: Record<string, string> = {
    bang_r: '[[38,20],[52,56]]->[72,95]',
    bang_c: '[[63,20],[81,44]]->[102,72]',
    bang_l: '[[88,20],[109,32]]->[133,50]',
  };
  const wrong = Object.entries(want).filter(([n, v]) => boneAt(tp.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(tp.bones, n)} (want ${v})`);
  const fringe = Pt.alpha(Pt.recs.find((p) => p.name === 'fringe') as PartRecord);
  const roots = ['bang_r', 'bang_c', 'bang_l'].map((n) => {
    const e = tp.bones.find((b) => 'chain' in b && b.chain === n);
    return e !== undefined && 'chain' in e ? e.points[0] : null;
  });
  const onArt = roots.every((q) => q !== null && fringe.data[q[1] * fringe.width + q[0]] === 1);
  say(
    'PR90_ON_A_TILTED_HEAD_THE_FRINGE_CHAINS_LEAN_WITH_THE_HEAD_AND_ROOT_ON_THE_ART',
    wrong.length === 0 && onArt,
    `${Object.keys(want)
      .map((n) => `${n} ${boneAt(tp.bones, n)}`)
      .join('; ')}; roots on the fringe's art: ${onArt}${wrong.length === 0 ? '' : `; wrong: ${wrong.join('; ')}`}`,
    "issue #249: on the trailer's seated character (head 23.7 degrees off vertical) the page template started in the hat and crossed the fringe; the columns now stand on the eye line's perpendicular, read off the eye bones as written (the one roll), and each root sits 13 px into the column's art",
  );

  const oldTemplate: BoneEntry[] = [
    ...tp.bones.filter((b) => !('chain' in b && b.chain.startsWith('bang_'))),
    { chain: 'bang_r', parent: 'head', points: [[80, 23], [70, 45]], tip: [62, 75] },
    { chain: 'bang_c', parent: 'head', points: [[100, 23], [100, 45]], tip: [100, 75] },
    { chain: 'bang_l', parent: 'head', points: [[120, 23], [130, 45]], tip: [138, 75] },
  ];
  const fired = lint(Pt, { bones: oldTemplate, meshes: tp.meshes }).findings.filter((f) => f.kind === 'off-lock');
  const quiet = lint(Pt, tp);
  const deg = (n: string): string => {
    const f = fired.find((x) => x.kind === 'off-lock' && x.bone === n);
    return f === undefined || f.kind !== 'off-lock' ? 'silent' : `${f.degrees.toFixed(1)}>${f.limit === null ? 'none' : f.limit.toFixed(1)}`;
  };
  const wantDeg: Record<string, string> = { bang_r0: '61.3>44.5', bang_r1: '51.8>30.7', bang_c0: '36.9>33.0', bang_c1: '36.9>25.4', bang_l0: 'silent', bang_l1: '21.9>21.6' };
  // A strand hanging past the chin on the same mesh is not a lock the head carries: the chin (100, 120) lies
  // 0.6 * 2 + 0.8 * 50 = 41.2 px down the face's axis from M, the strand's tip (40, 200) 0.6 * -58 + 0.8 * 130 = 69.2.
  const hanging: BoneEntry = { chain: 'strand', parent: 'head', points: [[40, 40], [40, 70]], tip: [40, 200] };
  const withStrand = lint(Pt, { bones: [...tp.bones, hanging], meshes: { ...tp.meshes, fringe: { ...tp.meshes.fringe, segments: [...tp.meshes.fringe.segments, 'strand'] } } });
  const strandRead = withStrand.coverage.filter((c) => c.bone.startsWith('strand') && c.read.some((r) => r.startsWith('off-lock')));
  const line = fired.length > 0 ? lintLine(fired[0]) : '';
  say(
    'PR91_THE_OFF_LOCK_LINT_FIRES_ON_THE_PAGE_TEMPLATE_AND_IS_SILENT_ON_THE_TURNED_CHAINS',
    Object.entries(wantDeg).every(([n, v]) => deg(n) === v) &&
      fired.length === 5 &&
      quiet.findings.length === 0 &&
      quiet.coverage.filter((c) => c.read.some((r) => r === "off-lock on mesh 'fringe'")).length === 6 &&
      withStrand.findings.length === 0 &&
      strandRead.length === 0 &&
      line.startsWith("LINT bang_r0 at [80, 23] runs to [70, 45] 61.3 degrees off the head's down axis (the eye line's perpendicular, roll 36.9), more than the 44.5 its reach allows") &&
      FRINGE_STEP_PX === 10,
    `the page template: ${Object.keys(wantDeg)
      .map((n) => `${n} ${deg(n)}`)
      .join(', ')}; the turned chains: ${quiet.findings.length} finding(s), ${quiet.coverage.filter((c) => c.read.some((r) => r.startsWith('off-lock'))).length} link(s) read; a strand to y 200, past the chin: ${withStrand.findings.length} finding(s), read ${strandRead.length}; ${JSON.stringify(line.slice(0, 160))}`,
    "the stated angle is derived, not chosen: a link may drift across the head's down axis by the template's widest step (10 px, the reference's) and a whole-pixel rounding at each end (sqrt(2) px), so atan(11.41 / reach); the page template leans the wrong way on a tilted head and fires, and the outward step of bang_l0 happens to lean with this head, which the hand derivation shows",
  );

  const P2 = at('fringe-two-locks', TWO_LOCK_PARTS);
  const two = proposeWithBasis(P2, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const lRoot = two.basis.bones.find((b) => b.bone === 'bang_l0');
  const Pl = at('fringe-level', LEVEL_FRINGE_PARTS);
  const level = propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const levelLint = lint(Pl, level);
  const note = (p: Proposal): string => p.notes.find((n) => n.startsWith('fringe (head:front hair): bang_r, bang_c, bang_l are a template, not its locks')) ?? '';
  // Two locks, 20..79 and 100..159: bang_r and bang_c enter the left lock as on the solid block (same chains); bang_l's
  // column enters the box's top at x 80.5, in the gap, and meets the right lock only at x 100, depth (100 - 115.6) / 0.6
  // = -26, too low to hold a root 13 px in above the brow line (-14.4): it falls back to 13 px below where the column
  // enters the box, depth (10 - 56.8) / 0.8 + 13 = -45.5, (88.3, 20.4) -> (88, 20), and the basis says so.
  // No eye pair: the page's axes, x 80, 100, 120 from the face box, the art's top y 10 -> root y 23, the brow line
  // 82 - 14.4 = 67.6, link 1 (23 + 67.6) / 2 + 6 = 51.3 -> 51, tip 86.6 -> 87: the reference's template.
  say(
    'PR92_A_PART_OF_SEVERAL_LOCKS_IS_NOTED_AS_A_TEMPLATE_AND_WITH_NO_EYE_PAIR_THE_COLUMNS_STAND_ON_THE_PAGE',
    boneAt(two.proposal.bones, 'bang_r') === want.bang_r &&
      boneAt(two.proposal.bones, 'bang_c') === want.bang_c &&
      boneAt(two.proposal.bones, 'bang_l') === '[[88,20],[109,32]]->[133,50]' &&
      (lRoot?.origin.fallback ?? '').startsWith("no run of fringe's art on the column holds a point 13 px in above the brow line") &&
      note(two.proposal).includes('roll 36.870 degrees') &&
      boneAt(level.bones, 'bang_r') === '[[80,23],[70,51]]->[62,87]' &&
      boneAt(level.bones, 'bang_c') === '[[100,23],[100,51]]->[100,87]' &&
      boneAt(level.bones, 'bang_l') === '[[120,23],[130,51]]->[138,87]' &&
      note(level).includes('on the page') &&
      note(level).endsWith('no head frame to turn the columns to: no single bone eye_l, so there is no eye line to turn to') &&
      levelLint.lockUnread.join('|') === "no single bone eye_l, so there is no eye line to turn to, so no chain was read against the head's down axis",
    `two locks: ${['bang_r', 'bang_c', 'bang_l'].map((n) => `${n} ${boneAt(two.proposal.bones, n)}`).join('; ')}; bang_l0's fallback ${JSON.stringify(lRoot?.origin.fallback ?? null)}; note ${JSON.stringify(note(two.proposal).slice(0, 120))}; no eye pair: ${['bang_r', 'bang_c', 'bang_l'].map((n) => `${n} ${boneAt(level.bones, n)}`).join('; ')}; lint: ${JSON.stringify(levelLint.lockUnread)}`,
    "issue #249 item 2: the opaque shape does not tell the locks painted inside one mass apart (each published front hair part and the trailer's is one 8-connected mass but for strays of 1-2 px), so every front hair part's columns are named a template rather than given a chain per lock; with no eye line there is no head frame, and the columns keep the page's axes, said, rather than a roll invented",
  );
}

/**
 * Issue #243: with the trunk joints, the trunk parts' [bone, from, to] segments run along neck -> hip, the line the
 * chest is placed on, instead of down the screen. The leaning figure (fixtures/poses.ts): neck (70, 70), the hips'
 * midpoint (130, 150), so the line's direction is (60, 80), unit u = (0.6, 0.8), atan(3/4) = 36.87 degrees off the
 * screen's vertical; across it v = (0.8, -0.6); the chest half way, (100, 110).
 *
 * Hand-derived, along the line: throat's chest segment from neck + 18u = (80.8, 84.4) -> (81, 84) to the chest
 * (100, 110); coat's chest segment from the coat's least extent along u — its corner (43, 52), (43 - 130) * 0.6 +
 * (52 - 150) * 0.8 = -130.6 from the hip, hip - 130.6u = (51.64, 45.52) -> (52, 46) — to hip - 20u = (118, 134), and its
 * hip segment from there to hip + 100u = (190, 230); skirt's chest segment from chest - 30u = (82, 86) to (118, 134).
 * The waist runs across, through hip + 5u = (133, 154), over 0.09..0.91 of the skirt's extent along v: every band's
 * bottom-left corner projects to -19.6 and top-right to +19.6 (each band is 9 px right and 12 px down of the last,
 * 9 * 0.8 - 12 * 0.6 = 0), so -16.072 and +16.072: (120.14, 163.64) -> (120, 164) and (145.86, 144.36) -> (146, 144).
 *
 * The tolerance: the shortest of these segments is the throat's, |chest - neck| - 18 = 50 - 18 = 32 px, and each end
 * is rounded by at most sqrt(0.5) px, so its direction is off by at most atan(2 * 0.7071 / 32) = 2.53 degrees; the bar
 * is 3. The draft before this card, on the same bones (the planted input): every segment down the screen — throat
 * [65, 88] -> [65, 110] on the eye axis, coat [100, 52] -> [100, 130] -> [100, 250] on the chest's x from its top row,
 * skirt [100, 80] -> [100, 130] — and the waist along the screen's x, [114, 155] -> [206, 155] (104 + 0.09 * 112 and
 * 104 + 0.91 * 112, rounded); each 36.87 degrees off its line.
 */
function runTrunkSegmentCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const { codes, poseJoints, readPartSet, refusals } = dependencies;
  const LE = poseDir(dir, 'leaning', dependencies);
  const Pl = readPartSet(LE);
  const Jl = poseJoints('leaning');
  const kp = propose(Pl, Jl, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  type Seg = [string, [number, number], [number, number]];
  const fixed = (p: Proposal, mesh: string, bone: string): Seg[] => (p.meshes[mesh]?.segments ?? []).filter((q): q is Seg => typeof q !== 'string' && q[0] === bone);
  // Degrees between the segment's direction and a unit direction.
  const off = (q: Seg, d: readonly [number, number]): number => {
    const dx = q[2][0] - q[1][0];
    const dy = q[2][1] - q[1][1];
    return (Math.acos(Math.max(-1, Math.min(1, (dx * d[0] + dy * d[1]) / Math.hypot(dx, dy)))) * 180) / Math.PI;
  };
  const U: [number, number] = [0.6, 0.8];
  const V: [number, number] = [0.8, -0.6];
  const BAR = 3;
  const read = (p: Proposal): Array<{ what: string; seg: Seg | undefined; d: [number, number] }> => [
    { what: 'throat chest', seg: fixed(p, 'throat', 'chest')[0], d: U },
    { what: 'coat chest', seg: fixed(p, 'coat', 'chest')[0], d: U },
    { what: 'coat hip', seg: fixed(p, 'coat', 'hip')[0], d: U },
    { what: 'skirt waist', seg: fixed(p, 'skirt', 'hip')[0], d: V },
  ];
  const within = (p: Proposal): boolean => read(p).every((r) => r.seg !== undefined && off(r.seg, r.d) <= BAR);
  const shown = (p: Proposal): string => read(p).map((r) => `${r.what} ${JSON.stringify(r.seg ?? null)} ${r.seg === undefined ? '-' : off(r.seg, r.d).toFixed(2)} deg`).join('; ');
  // Issue #262: the skirt (art from y 150, under the chest) hangs from the waist and drafts no chest segment, on this line or any.
  const want = '[81,84],[100,110] [52,46],[118,134] [118,134],[190,230] [120,164],[146,144]';
  const got = read(kp).map((r) => (r.seg === undefined ? 'none' : `${JSON.stringify(r.seg[1])},${JSON.stringify(r.seg[2])}`)).join(' ');
  // The planted input: the same bones, the segments as the draft before this card wrote them.
  const old: Proposal = {
    ...kp,
    meshes: {
      ...kp.meshes,
      throat: { ...kp.meshes.throat, segments: [['chest', [65, 88], [65, 110]], ...(kp.meshes.throat?.segments ?? []).slice(1)] },
      coat: { ...kp.meshes.coat, segments: [['chest', [100, 52], [100, 130]], ['hip', [100, 130], [100, 250]]] },
      skirt: { ...kp.meshes.skirt, segments: [['chest', [100, 80], [100, 130]], ['hip', [114, 155], [206, 155]], ...(kp.meshes.skirt?.segments ?? []).slice(2)] },
    },
  };
  const note = kp.notes.find((n) => n.startsWith('trunk segments ('));
  say(
    'PR86_WITH_THE_TRUNK_JOINTS_THE_TRUNK_SEGMENTS_RUN_ALONG_NECK_TO_HIP_AND_THE_WAIST_ACROSS_IT',
    got === want &&
      fixed(kp, 'skirt', 'chest').length === 0 &&
      within(kp) &&
      !within(old) &&
      read(old).every((r) => r.seg !== undefined && off(r.seg, r.d) > 36) &&
      note === "trunk segments (throat, coat, skirt): laid along neck -> hip, the line the chest was placed on (36.9 degrees off the screen's downward vertical, positive towards +x): each [bone, from, to] segment the rule drafts down the screen runs along that line instead, and the waist segment across it" &&
      refusals(() => checkProposal(Pl, kp)) === null,
    `with the joints: ${shown(kp)}; the planted draft before this card: ${shown(old)}; bar ${BAR} deg; note ${JSON.stringify(note ?? null)}; loads: ${codes(refusals(() => checkProposal(Pl, kp)))}`,
    'issue #243: the weights are measured from these segments, so on a leaning or lying trunk a segment down the screen weights the page, not the body; with the joints the bones already run along neck -> hip, and the segments now run where the bones do',
  );

  // Without keypoints the rule places the trunk (neck part: half way from the chin 58 to the throat's bottom 82 -> y 70 on
  // the eye axis 65; hip: the skirt's top 136 + 0.14 * 50 = 143 at its box's centre x 160; chest (160, 106.5)) and the
  // segments are today's verticals: throat [65, 88] -> [65, 106] (106.5 rounds to even), coat [160, 52] -> [160, 123] ->
  // [160, 243], and the skirt's waist [114, 148] -> [206, 148] — its art starts at 136, under the chest, so since issue
  // #262 it drafts no chest segment. On the standing figure with its joints the line is upright, (100, 98) -> (100, 160),
  // and the boxes are tight on the art, so the line's draft is the screen's to the byte: the waist [67, 165] -> [133, 165]
  // (60 + 0.09 * 80 = 67.2, 60 + 0.91 * 80 = 132.8). A neck joint on the hips' midpoint declares no line: the screen's
  // draft runs, and the note says why; there the chest is (130, 150), the skirt's art starts above it, and it keeps
  // [130, 120] -> [130, 130] (chest - 30 down to hip - 20).
  const no = propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const segsOf = (p: Proposal, ms: readonly string[]): string => ms.map((m) => JSON.stringify((p.meshes[m]?.segments ?? []).filter((q) => typeof q !== 'string'))).join(' ');
  const noWant = '[["chest",[65,88],[65,106]],["head",[65,52],[65,2]]] [["chest",[160,52],[160,123]],["hip",[160,123],[160,243]]] [["hip",[114,148],[206,148]]]';
  const Ps = readPartSet(poseDir(dir, 'standing', dependencies));
  const st = propose(Ps, poseJoints('standing'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const stWant = '[["hip",[67,165],[133,165]]]';
  const onePoint = propose(Pl, poseJoints('leaning', (k) => (k.people[0].joints.neck = { state: 'observed', at: [130, 150] })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const oneWant = '[["chest",[65,168],[65,150]],["head",[65,52],[65,2]]] [["chest",[130,52],[130,130]],["hip",[130,130],[130,250]]] [["chest",[130,120],[130,130]],["hip",[114,155],[206,155]]]';
  const oneNote = "trunk segments: neck and hip are one point, [130.0, 150.0], so neck -> hip declares no line; the trunk parts' segments are drafted down the screen, as without keypoints";
  // Issue #270: the breath is a fraction of neck -> hip; on the neck-on-the-hips plant both are written at [130, 150],
  // the trunk has no length, and the breath keeps the reference's 1.3 with a note naming the two bones — never a
  // length invented for it. The same leaning figure with its joints as given gets the fraction of its own run, the
  // distance between the two written bones, not of its height on the screen: neck [70, 70] -> hip [130, 150] is a
  // 3-4-5 run, (60, 80), 100 px, so 2.50 px peak to peak, amp 1.25, by hand.
  const breathNote = (p: Proposal): string => p.notes.find((n) => n.startsWith('breath:')) ?? 'no breath note';
  const breathAmp = (p: Proposal): number | null => {
    const t = p.motion.tracks.find((x) => 'bone' in x && x.bone === 'chest' && x.prop === 'translatey');
    return t === undefined ? null : (t as { amp: number }).amp;
  };
  const leanAt = (p: Proposal, n: string): [number, number] => (p.bones.find((b) => 'name' in b && b.name === n) as { at: [number, number] }).at;
  const leanP = propose(Pl, Jl, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const [ln, lh] = [leanAt(leanP, 'neck'), leanAt(leanP, 'hip')];
  const leanLen = Math.hypot(lh[0] - ln[0], lh[1] - ln[1]);
  say(
    'PR98_A_TRUNK_OF_NO_LENGTH_KEEPS_THE_REFERENCE_BREATH_AND_SAYS_SO_AND_A_LEANING_ONE_BREATHES_ITS_OWN_RUN',
    breathAmp(onePoint) === 1.3 &&
      breathNote(onePoint) === "breath: neck [130, 150] -> hip [130, 150] are one point, so the trunk has no length to take a fraction of: chest translatey keeps the reference's amplitude 1.3 (2.60 px peak to peak), not 2.5 % of a torso — scale it to the figure" &&
      JSON.stringify([ln, lh]) === '[[70,70],[130,150]]' &&
      leanLen === 100 &&
      breathAmp(leanP) === 1.25 &&
      breathNote(leanP).includes(`of the torso's length, ${leanLen.toFixed(1)} px (neck [${ln[0]}, ${ln[1]}] -> hip [${lh[0]}, ${lh[1]}])`),
    `neck on the hips: amp ${breathAmp(onePoint)}, ${JSON.stringify(breathNote(onePoint))}; leaning with its joints: neck ${JSON.stringify(ln)} -> hip ${JSON.stringify(lh)}, ${leanLen.toFixed(3)} px, amp ${breathAmp(leanP)}, ${JSON.stringify(breathNote(leanP))}`,
    "issue #270: the breath's size is read off the trunk the proposal writes; a trunk of no length gives no size, and the rule falls back to the reference's amplitude by name rather than invent one, while a trunk along the page's diagonal breathes the fraction of its own run, not of its height on the screen",
  );
  say(
    'PR87_WITHOUT_A_TRUNK_LINE_THE_SEGMENTS_ARE_TODAYS_AND_AN_UPRIGHT_LINE_DRAFTS_THE_SAME_BYTES',
    segsOf(no, ['throat', 'coat', 'skirt']) === noWant &&
      !no.notes.some((n) => n.startsWith('trunk segments')) &&
      serializeProposal(no) === serializeProposal(propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) &&
      segsOf(st, ['skirt']) === stWant &&
      segsOf(onePoint, ['throat', 'coat', 'skirt']) === oneWant &&
      onePoint.notes.includes(oneNote) &&
      !onePoint.notes.some((n) => n.startsWith('trunk segments (')),
    `without keypoints: ${segsOf(no, ['throat', 'coat', 'skirt'])}; standing with its joints: ${segsOf(st, ['skirt'])}; neck on the hips: ${segsOf(onePoint, ['throat', 'coat', 'skirt'])}, ${JSON.stringify(onePoint.notes.find((n) => n.startsWith('trunk segments')) ?? null)}`,
    'the default path is the old one byte for byte; the line generalises the vertical draft rather than replacing it, so an upright trunk writes what it wrote; and a line through one point has no direction, so nothing is invented for it',
  );
}

/**
 * Issue #250: the head's frame. The face fixture (fixtures/rig.ts): eye_r (20, 28) and eye_l (36, 16), (16, -12) as
 * drawn, a 3-4-5 bar of 20 px at atan2(12, 16) = 36.869898 degrees, midpoint (28, 22); along the bar u = (0.8, -0.6),
 * down the face n = (0.6, 0.8). The mouth is an 8x4 block at (30, 36): its blob centroid in index coordinates is
 * (33.5, 37.5), (5.5, 15.5) off the midpoint, so down = (5.5 * 0.6 + 15.5 * 0.8) / 20 = 0.785. There is no nose part.
 */
function runHeadFrameCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, refusals }: ProposeSuiteDependencies,
): void {
  const cfgOf = (moveEyeL?: [number, number]): Record<string, unknown> => {
    const c = faceConfig();
    if (moveEyeL !== undefined) (c.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l')!.at = moveEyeL;
    return c;
  };
  const P = new PartSet(faceParts(), faceImages());
  const notes = headFrameNotes(P, parseConfig(cfgOf()).bones);
  const rig = buildRig(parseConfig(cfgOf()), faceParts(), faceImages());
  const roll = /roll (-?[0-9.]+) degrees/.exec(notes[0] ?? '')?.[1];
  const wantBar =
    "head frame: the bar runs through eye_r [20.0, 28.0] and eye_l [36.0, 16.0], the eye bones' origins, 20.000 px; roll 36.870 degrees (Spine's, counter-clockwise) — the line the rig turns the face bones to and declares as invariants.axes; eye midpoint [28.0, 22.0]";
  const wantPitch = `head pitch: the nose sits — (not read: no part tagged nose) of the way from the eye midpoint to the mouth (frontal 0.474..0.630); the stem, eye midpoint -> mouth, is 0.785 of the bar (frontal 0.510..0.675); frontal ranges read on ${FRONTAL_REFERENCE.faces.join(', ')}; the turn is not reported (src/propose.ts FRONTAL_REFERENCE says why)`;
  // Planted: eye_l's bone moved onto eye_r's row, its part left where it is. The frame follows the bones the rig turns
  // the face to, not the parts, so the roll reads 0 — as the rig's line does.
  const level = headFrameNotes(P, parseConfig(cfgOf([36, 28])).bones);
  const levelRig = buildRig(parseConfig(cfgOf([36, 28])), faceParts(), faceImages());
  const hf = headFrame([[20, 28], [36, 16]], 64, { nose: { missing: 'none' }, mouth: { part: 'mouth', at: [33.5, 37.5] } }, [], { missing: 'none' });
  say(
    'PR88_THE_HEAD_FRAMES_ROLL_IS_THE_LINE_THE_RIG_TURNS_THE_FACE_BONES_TO_AND_A_MISSING_NOSE_IS_NAMED',
    notes.length === 2 &&
      notes[0] === wantBar &&
      notes[1] === wantPitch &&
      hf.roll === rig.faceAxis.degrees &&
      pyRound(hf.roll, 6) === FACE_EXPECT.degrees &&
      level[0].includes('roll 0.000 degrees') &&
      levelRig.faceAxis.degrees === 0 &&
      refusals(() => headFrameNotes(P, parseConfig(cfgOf()).bones)) === null,
    `notes ${JSON.stringify(notes)}; headFrame's roll ${hf.roll}, the rig's face axis ${rig.faceAxis.degrees}; planted, eye_l's bone on eye_r's row: ${JSON.stringify(/roll [^ ]+ degrees/.exec(level[0])?.[0] ?? null)}, the rig's ${levelRig.faceAxis.degrees} (roll read ${roll ?? 'none'})`,
    "issue #250: the roll has one derivation — the line through the eye bones' origins as written, the line the rig turns the five face bones to and declares for rigc's A51 — so the frame propose notes cannot disagree with the rig; a feature with no part is named, never estimated",
  );

  // Level eyes (10, 20) and (30, 20) on a 64 px canvas: bar 20, u = (1, 0), n = (0, 1), midpoint (20, 20). A nose at
  // (24, 28) is 4 px across and 8 px down: side 0.2, down 0.4, skew atan2(0.2, 0.4) = 26.565051 degrees. The image-left
  // eyewhite is 4 px wide (pixel centres 8.5..11.5, 3 px), the image-right 6 px (27.5..32.5, 5 px): 3 / 5 = 0.6. The
  // face row runs x 5..39 (centres 5.5..39.5): 14.5 left of the midpoint, 19.5 right, 14.5 / 19.5 = 0.743590.
  const rect = (x0: number, x1: number, y: number): ReturnType<typeof newMask> => {
    const m = newMask(64, 64);
    for (let x = x0; x <= x1; x++) m.data[y * 64 + x] = 1;
    return m;
  };
  const read = (nose: [number, number], eyes: [[number, number], [number, number]]): ReturnType<typeof headFrame> =>
    headFrame(eyes, 64, { nose: { part: 'nose', at: nose }, mouth: { missing: 'no part tagged mouth' } }, [
      { part: 'ew_l', mask: rect(8, 11, 20), eye: [10, 20] },
      { part: 'ew_r', mask: rect(27, 32, 20), eye: [30, 20] },
    ], { part: 'face', mask: rect(5, 39, 20) });
  const off = read([24, 28], [[10, 20], [30, 20]]);
  const swapped = read([24, 28], [[30, 20], [10, 20]]);
  const onStem = read([20, 28], [[10, 20], [30, 20]]);
  const fig = (h: ReturnType<typeof headFrame>): string =>
    `nose ${'missing' in h.nose ? h.nose.missing : `${pyRound(h.nose.side, 6)}/${pyRound(h.nose.down, 6)}/${pyRound(h.nose.skew, 6)}`}; mouth ${'missing' in h.mouth ? h.mouth.missing : 'read'}; eyewhites ${'missing' in h.eyeWidths ? h.eyeWidths.missing : pyRound(h.eyeWidths.ratio, 6)}; face ${'missing' in h.faceHalves ? h.faceHalves.missing : pyRound(h.faceHalves.ratio, 6)}; nose along ${h.noseAlongStem}`;
  const want = 'nose 0.2/0.4/26.565051; mouth no part tagged mouth; eyewhites 0.6; face 0.74359; nose along null';
  say(
    'PR89_THE_TURN_FIGURES_READ_A_SYNTHETIC_OFFSET_STEM_BY_HAND_AND_A_STEM_ON_THE_PERPENDICULAR_READS_0',
    fig(off) === want && fig(swapped) === want && off.roll === 0 && 'side' in onStem.nose && onStem.nose.side === 0 && onStem.nose.skew === 0,
    `offset: ${fig(off)}; eyes handed right first: ${fig(swapped)}; nose on the perpendicular: ${fig(onStem)}`,
    "issue #250's T construction: the stem's skew off the bar's perpendicular, the eyewhites' widths and the face's halves along the bar; computed and controlled here, written by propose only once a three-quarter face reads it in order (FRONTAL_REFERENCE)",
  );
}

/**
 * Issue #241: a leg chain for the legwear part when the keypoints give hip, knee and ankle. On the seated figure
 * (fixtures/poses.ts) `legs` is the thighs x 125..184, y 140..159 and the shins x 165..184, y 160..229; the knees
 * (175, 145) and (178, 150) and the ankles (175, 225) and (178, 225) all lie on that art, and the art runs unbroken
 * between each pair. On the standing figure, `legs` is {@link LEGS_APART} or {@link LEGS_JOINED}, with ankles added.
 */
function runLegChainCases(
  dir: string,
  Pe: PartSet,
  _Je: RigJoints,
  se: Proposal,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, jointNoteLines, poseJoints, readPartSet, refusals, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const still = "no idle track is written for it: the chain is drafted whatever the pose, and whether the legs move is the scene's to key or drive";
  const legBones = (p: Proposal): string[] => p.bones.filter((b) => 'chain' in b && b.chain.startsWith('leg')).map((b) => ('chain' in b ? b.chain : ''));
  const legTracks = (p: Proposal): number => p.motion.tracks.filter((t) => 'chain' in t && t.chain.startsWith('leg')).length;

  // Seated (issue #349): a chain per leg, each from its own side's joints — leg_r (90,145) -> (175,145), tip (175,225);
  // leg_l (110,145) -> (178,150), tip (178,225) — and each leg a limb cut at its knee from the one legs part, a region
  // per segment: the part has no mesh, so no hip stub, and it is not itself attached.
  const seNote = `legs (full:legwear): one chain per leg, leg_r and leg_l — both ankles lie on its art; each runs hip -> knee -> ankle from its side's joints, the two limbs split the part between them (each pixel to the leg whose bones pass nearest it), and ${still}`;
  const seKnee = 'r_knee observed at [175.0, 145.0]: used as given for chain leg_r, link 1 (the ankle lies on legs)';
  const seMesh = JSON.stringify(se.meshes.legs ?? null);
  const unread = jointNoteLines(se).find((n) => n.startsWith('no rule reads ')) ?? '';
  const seLimbs = `${limbText(se, 'leg_r')}; ${limbText(se, 'leg_l')}`;
  say(
    'PR82_WITH_HIPS_KNEES_AND_ANKLES_THE_LEGWEAR_PART_IS_CUT_INTO_A_LIMB_PER_LEG',
    boneAt(se.bones, 'leg_r') === '[[90,145],[175,145]]->[175,225]' &&
      boneAt(se.bones, 'leg_l') === '[[110,145],[178,150]]->[178,225]' &&
      seLimbs === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee; thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      ['thigh_r', 'shin_r', 'thigh_l', 'shin_l'].map((n) => se.regions[n]).join(',') === 'leg_r0,leg_r1,leg_l0,leg_l1' &&
      seMesh === 'null' &&
      !('legs' in se.regions) &&
      legTracks(se) === 0 &&
      se.notes.includes(seNote) &&
      jointNoteLines(se).includes('chain leg_r: link 0 is the r_hip joint, [90.0, 145.0]') &&
      jointNoteLines(se).includes(seKnee) &&
      !/knee|ankle/.test(unread) &&
      propose(Pe, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).regions.legs === 'hip' &&
      refusals(() => checkProposal(Pe, se)) === null,
    `leg_r ${boneAt(se.bones, 'leg_r')}, leg_l ${boneAt(se.bones, 'leg_l')}; limbs ${seLimbs}; legs mesh ${seMesh}, region ${se.regions.legs ?? 'none'}; ${legTracks(se)} leg track(s); the rule note ${se.notes.includes(seNote) ? 'as written' : 'ABSENT'}; r_knee ${JSON.stringify(jointNoteLines(se).find((n) => n.startsWith('r_knee')))}; without joints legs rides ${propose(Pe, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).regions.legs}; loads ${codes(refusals(() => checkProposal(Pe, se)))}`,
    'issue #241 placed a seated figure\'s legs from its hips, knees and ankles; issue #349 cuts each leg at its knee into a thigh and a shin, each rigid on its link, where #241 meshed the part on one chain with a hip stub that pinned the thigh — the knees and ankles are named as used, and no chain carries an idle track',
  );

  // Standing, legs apart: r (90,160) -> (92,230), tip (88,285); l (110,160) -> (108,230), tip (112,285). Stubs: d_r =
  // (2, 70) / 70.03 = (0.0286, 0.9996): (89.60, 146.01) -> (90, 146) to (90.06, 162.00) -> (90, 162); d_l mirrors it
  // about x: (110, 146) to (110, 162). Box 36x95: grid max(5, round(3.6)) = 5, r 3. Joined at the knees: one chain
  // through (100, 160), (100, 230), (100, 285), its stub straight down, (100, 146) to (100, 162).
  const ankles = (k: KeypointJson): void => {
    k.people[0].joints.r_ankle = { state: 'observed', at: [88, 285] };
    k.people[0].joints.l_ankle = { state: 'observed', at: [112, 285] };
  };
  const Ja = poseJoints('standing', ankles);
  const dApart = join(dir, 'legs-apart');
  const dJoined = join(dir, 'legs-joined');
  writeProposeFixture(dApart, [...POSES.standing.parts, LEGS_APART], POSES.standing.rig);
  writeProposeFixture(dJoined, [...POSES.standing.parts, LEGS_JOINED], POSES.standing.rig);
  const Pa = readPartSet(dApart);
  const Pj = readPartSet(dJoined);
  // The reference's grid rule (issue #265), under which the box arithmetic above derives grid 5.
  const apart = propose(Pa, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const joined = propose(Pj, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const apartNote = `legs (full:legwear): one chain per leg, leg_r and leg_l — both ankles lie on its art; each runs hip -> knee -> ankle from its side's joints, the two limbs split the part between them (each pixel to the leg whose bones pass nearest it), and ${still}`;
  const legLimbs = (p: Proposal): string => `${limbText(p, 'leg_r')}; ${limbText(p, 'leg_l')}`;
  const wantLimbs = 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee; thigh_l legs leg_l0 | shin_l legs leg_l1 knee';
  say(
    'PR83_A_LEGWEAR_PART_GETS_A_CHAIN_AND_A_LIMB_PER_LEG_WHETHER_ITS_ART_SEPARATES_THE_LEGS_OR_NOT',
    [apart, joined].every(
      (p) =>
        legBones(p).join(',') === 'leg_r,leg_l' &&
        boneAt(p.bones, 'leg_r') === '[[90,160],[92,230]]->[88,285]' &&
        boneAt(p.bones, 'leg_l') === '[[110,160],[108,230]]->[112,285]' &&
        legLimbs(p) === wantLimbs &&
        !('legs' in p.meshes) &&
        p.notes.includes(apartNote),
    ) &&
      jointNoteLines(apart).includes('l_ankle observed at [112.0, 285.0]: used as given for chain leg_l, the tip (the ankle lies on legs)') &&
      legTracks(apart) + legTracks(joined) === 0 &&
      refusals(() => checkProposal(Pa, apart)) === null &&
      refusals(() => checkProposal(Pj, joined)) === null,
    `apart: ${legBones(apart).map((c) => `${c} ${boneAt(apart.bones, c)}`).join(', ')}, limbs ${legLimbs(apart)}; joined at the knees: ${legBones(joined).map((c) => `${c} ${boneAt(joined.bones, c)}`).join(', ')}, limbs ${legLimbs(joined)}; loads ${codes(refusals(() => checkProposal(Pa, apart)))} / ${codes(refusals(() => checkProposal(Pj, joined)))}`,
    'issue #241 drafted one chain through the midpoints when the legs touched, because two chains in one mesh tear the art where they meet; issue #349 cuts the part instead — each pixel to the leg whose bones pass nearest it — so two legs are two limbs whether the art separates them or not, and no midpoint chain stands for both',
  );

  // Negative: the seated figure with neither knee listed has no complete leg — no chain, and legs is the trunk rule's
  // region with the note it always had; the knees and ankles stay on the unread line. The same with the legs apart and
  // no ankles listed (the standing file as written).
  const noKnees = propose(Pe, poseJoints('seated', (k) => {
    delete k.people[0].joints.r_knee;
    delete k.people[0].joints.l_knee;
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const noAnkles = propose(Pa, poseJoints('standing'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const plain = (p: Proposal): boolean =>
    legBones(p).length === 0 && p.regions.legs === 'hip' && !('legs' in p.meshes) && p.notes.includes('legs (full:legwear): no rule -> region on hip') && !p.notes.some((n) => n.includes('leg chain') || n.startsWith('chain leg'));
  const noKneesUnread = jointNoteLines(noKnees).find((n) => n.startsWith('no rule reads ')) ?? '';
  say(
    'PR84_WITHOUT_A_LEG_S_HIP_KNEE_AND_ANKLE_THE_LEGWEAR_PART_KEEPS_THE_TRUNK_RULE_AND_ITS_NOTE',
    plain(noKnees) && plain(noAnkles) && noKneesUnread.includes('r_knee missing (not listed), r_ankle observed at [175.0, 225.0], l_knee missing (not listed), l_ankle observed at [178.0, 225.0]'),
    `seated without knees: ${legBones(noKnees).length} leg chain(s), legs ${noKnees.regions.legs ?? 'not a region'}; ${JSON.stringify(noKneesUnread)}; standing apart without ankles: ${legBones(noAnkles).length} leg chain(s), legs ${noAnkles.regions.legs ?? 'not a region'}`,
    'the rule runs only on a complete leg; with less, nothing is drafted and nothing new is said, so a keypoint file without the leg joints proposes what it proposed before the rule existed',
  );

  // One complete leg: r_knee unlisted on the legs-apart figure drafts leg_l alone, and its note says why no r leg is
  // bound. r_ankle moved to (150, 285): the nearest art is x 117, 33 px off (over 15), so no leg is drafted and one note
  // says why, beside the trunk rule's.
  const oneLeg = propose(Pa, poseJoints('standing', (k) => {
    ankles(k);
    delete k.people[0].joints.r_knee;
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offAnkle = propose(Pa, poseJoints('standing', (k) => {
    ankles(k);
    k.people[0].joints.r_ankle = { state: 'observed', at: [150, 285] };
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offWhy = 'legs: no leg chain — r_ankle at [150.0, 285.0] lies on the art of no legwear part within 15 px, so it does not say which part its leg is; the trunk rule places it';
  say(
    'PR85_ONE_COMPLETE_LEG_DRAFTS_ITS_SIDE_AND_AN_ANKLE_OFF_EVERY_LEGWEAR_PART_DRAFTS_NONE_AND_SAYS_WHY',
    legBones(oneLeg).join(',') === 'leg_l' &&
      boneAt(oneLeg.bones, 'leg_l') === '[[110,160],[108,230]]->[112,285]' &&
      limbText(oneLeg, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      limbText(oneLeg, 'leg_r') === 'none' &&
      !('legs' in oneLeg.meshes) &&
      oneLeg.notes.includes(`legs (full:legwear): one leg chain, leg_l, hip -> knee -> ankle from the l joints — l_ankle lies on its art and no r leg is bound to it (r_knee has no position); ${still}`) &&
      legBones(offAnkle).length === 0 &&
      offAnkle.regions.legs === 'hip' &&
      offAnkle.notes.includes(offWhy) &&
      offAnkle.notes.includes('legs (full:legwear): no rule -> region on hip'),
    `r_knee unlisted: ${legBones(oneLeg).map((c) => `${c} ${boneAt(oneLeg.bones, c)}`).join(', ')}, ${JSON.stringify(oneLeg.notes.find((n) => n.startsWith('legs (full:legwear): one')))}; r_ankle off the art: ${legBones(offAnkle).length} chain(s), ${JSON.stringify(offAnkle.notes.find((n) => n.startsWith('legs: ')))}`,
    'a leg is placed from its own three joints or not at all, as an arm is; where a complete leg ends on no legwear part the joints do not say which part it moves, so nothing is drafted and the note names the ankle and the tolerance it missed',
  );

  // PR525 — issue #517: a shoe layer `shoes` (full:footwear) on the legs-apart figure, the right shoe x 80..95 and the
  // left x 104..119, y 270..289 (2 x 16 x 20 = 640 px). Both ankles, (88, 285) and (112, 285), lie on it and on their
  // leg's art, so the feet are drafted as before. The mutant moves l_knee to (122, 230) and l_ankle to (122, 285): the
  // ankle is 5 px right of the left leg (x 106..117), so the leg is still bound to `legs`, and 3 px right of the left
  // shoe, so it still binds `shoes`; but the shin bone is vertical, so the joint line is y = 285 (pixel rows 284 and
  // 285), and the leg_l art on it ends at x 119 — the pixel centre 119.5, 2.5 px from the joint, over the 1 px the cap
  // reads. Row 284 is read first, so the pixel is [119, 284]. No foot is drafted for either leg (one shoe layer), and
  // the LINT names foot_l with that distance; nothing is moved onto the art.
  const SHOES: ProposeFixturePart = { name: 'shoes', from: 'full:footwear', x: 80, y: 270, w: 40, h: 20, colour: [60, 40, 30], rects: [[80, 270, 16, 20], [104, 270, 16, 20]] };
  const dShoes = join(dir, 'legs-shoes');
  writeProposeFixture(dShoes, [...POSES.standing.parts, LEGS_APART, SHOES], POSES.standing.rig);
  const Ps = readPartSet(dShoes);
  const shod = proposeWithBasis(Ps, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offJ = poseJoints('standing', (k) => {
    ankles(k);
    k.people[0].joints.l_knee = { state: 'observed', at: [122, 230] };
    k.people[0].joints.l_ankle = { state: 'observed', at: [122, 285] };
  });
  const unshod = proposeWithBasis(Ps, offJ, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offLint = lint(Ps, unshod.proposal, offJ, unshod.draftLint).findings.filter((f) => f.kind === 'limb-joint-off-art').map(lintLine);
  const wantLint =
    'LINT foot_l at [122, 285], the l_ankle joint and leg_l1\'s tip, lies on none of leg_l\'s art within 1 px along its joint line (the nearest of it on that line is the pixel [119, 284], 2.5 px from the joint), ' +
    'so assemble could not size the ankle\'s cap (ASSEMBLE_LIMB_JOINT_ON_ART): leg_l is drafted without its ankle cut and shoes stays one part — move the l_ankle keypoint onto the art of the leg or of shoes, then re-run propose';
  say(
    'PR525_AN_ANKLE_OFF_ITS_LEG_S_ART_ALONG_THE_JOINT_LINE_DRAFTS_THE_LEGS_WITHOUT_THE_FOOT_CUT_AND_A_LINT_NAMES_THE_DISTANCE',
    limbText(shod.proposal, 'leg_r') === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee | foot_r shoes foot_r ankle' &&
      limbText(shod.proposal, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee | foot_l shoes foot_l ankle' &&
      shod.draftLint.length === 0 &&
      limbText(unshod.proposal, 'leg_r') === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee' &&
      limbText(unshod.proposal, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      !unshod.proposal.bones.some((b) => 'name' in b && b.name.startsWith('foot_')) &&
      'shoes' in unshod.proposal.regions &&
      offLint.length === 1 &&
      offLint[0] === wantLint &&
      refusals(() => checkProposal(Ps, unshod.proposal)) === null,
    `on the shoes: ${limbText(shod.proposal, 'leg_r')}; ${limbText(shod.proposal, 'leg_l')}, ${shod.draftLint.length} off; l_ankle at (122, 285): ${limbText(unshod.proposal, 'leg_r')}; ${limbText(unshod.proposal, 'leg_l')}; shoes rides ${unshod.proposal.regions.shoes ?? 'nothing'}; ${offLint.join(' / ') || 'no LINT'}; loads ${codes(refusals(() => checkProposal(Ps, unshod.proposal)))}`,
    'issue #517: propose drafted a foot cut at an ankle keypoint off the leg\'s art, and assemble then refused the config it wrote (ASSEMBLE_LIMB_JOINT_ON_ART); the joint is read as the cap reads it, and an ankle off it drafts the legs without the cut and says how far off on that line, never a joint the keypoints did not give',
  );
}

/**
 * Issue #577: a figure of one material — the whole body in one `topwear` layer, no handwear or legwear part — gets its
 * limbs from that layer. On the parts form of fixtures/mannequin.ts (`figure`, full:topwear, the five blocks; a face
 * and two eyewhites) with its keypoint file, every expected value below is the fixture's own: the joints as written,
 * hip their midpoint (128, 126), chest half way to the neck (128, 94).
 */
function runFigureLayerCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  {
    boneAt,
    codes,
    failLines,
    readJsonAt,
    readJsonFile,
    readPartSet,
    refusals,
    runCli,
    writeProposeFixture,
  }: ProposeSuiteDependencies,
): void {
  const joints = (edit: (k: KeypointJson) => void = () => {}): RigJoints => {
    const raw = structuredClone(MANNEQUIN_KEYPOINTS) as KeypointJson;
    edit(raw);
    const f = parseKeypoints(raw, 'mannequin.json');
    return toRigJoints(f, f.people[0], MANNEQUIN_SIDE, MANNEQUIN_SIDE);
  };
  const rig = { w: MANNEQUIN_SIDE, h: MANNEQUIN_SIDE };
  const partSet = (name: string, parts: ProposeFixturePart[]): PartSet => {
    const d = join(dir, `figure-${name}`);
    writeProposeFixture(d, parts, rig);
    return readPartSet(d);
  };
  const what = (limbs: string): string => `every joint of ${limbs} and the origins of hip, chest and neck`;
  const trunkSplit = 'limbs trunk (trunk_hip on hip, trunk_chest on chest, trunk_neck on neck, cut at the chest\'s and the neck\'s origins)';
  const tail = 'split it between them by the cut, each pixel to the limb whose bones pass nearest it — the rule one legwear part holding both legs is split by (issue #577)';
  const figNote = (why: string, limbs: string, over = ''): string => `figure (full:topwear): the figure layer — ${why}, and its art holds within 15 px ${what(limbs)}${over}; ${trunkSplit} and ${limbs} ${tail}`;
  const limbsOf = (p: Proposal): string => Object.keys(p.limbs ?? {}).map((l) => `${l}: ${limbText(p, l)}`).join('; ');
  const chainNames = (p: Proposal): string => p.bones.filter((b) => 'chain' in b).map((b) => ('chain' in b ? b.chain : '')).join(',');

  // PR550: both arms and both legs from the one figure layer, and the trunk as a limb of three segments on it.
  const P = partSet('one', MANNEQUIN_PARTS);
  const J = joints();
  const one = propose(P, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const bare = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const figureBust = proposeWithBasis(P, J, null, DEFAULT_GRID_RULE, null, true, {
    landmarks: { apex_r: [116, 84], apex_l: [140, 84] },
  });
  const figureDir = join(dir, 'figure-one');
  const figureLandmarks = join(figureDir, 'bust-landmarks.json');
  const figureKeypoints = join(figureDir, 'keypoints.json');
  writeFileSync(figureLandmarks, JSON.stringify({ apex_r: [116, 84], apex_l: [140, 84] }));
  writeFileSync(figureKeypoints, JSON.stringify(MANNEQUIN_KEYPOINTS));
  const figureBustCli = runCli(['propose', '--parts', figureDir, '--source', join(figureDir, 'painting.png'),
    '--out', join(figureDir, 'bust-out'), '--keypoints', figureKeypoints, '--bust-landmarks', figureLandmarks]);
  say('PR762_FIGURE_BUST_BASIS_NAMES_THE_SOURCE_LAYER_AND_THE_CLI_EMITS_ITS_DRAFT',
    'contour' in figureBust.proposal.meshes.trunk_chest &&
    figureBust.basis.bones.filter(b => b.bone.startsWith('boob_')).every(b => b.origin.parts.join() === 'figure') &&
    refusals(() => checkBasis(P, figureBust.proposal, figureBust.basis)) === null && figureBustCli.status === 0 &&
    existsSync(join(figureDir, 'bust-out', 'basis.json')),
    `figure bust CLI ${figureBustCli.status}; basis ${codes(refusals(() => checkBasis(P, figureBust.proposal, figureBust.basis)))}`,
    'the source is the figure layer in parts.json, while trunk_chest is a future limb part, so the basis must name the source');
  const wantLimbs =
    'trunk: trunk_hip figure hip | trunk_chest figure chest chest | trunk_neck figure neck neck; ' +
    'arm_r: upperarm_r figure sleeve_r0 | forearm_r figure sleeve_r1 elbow; arm_l: upperarm_l figure sleeve_l0 | forearm_l figure sleeve_l1 elbow; ' +
    'leg_r: thigh_r figure leg_r0 | shin_r figure leg_r1 knee; leg_l: thigh_l figure leg_l0 | shin_l figure leg_l1 knee';
  const note1 = figNote('no handwear part and no legwear part are over 500 px', 'arm_r, arm_l, leg_r, leg_l');
  const regionsOk = ['trunk_hip:hip', 'trunk_neck:neck', 'upperarm_r:sleeve_r0', 'forearm_r:sleeve_r1', 'thigh_l:leg_l0', 'shin_l:leg_l1'].every((kv) => {
    const [k, v] = kv.split(':');
    return one.regions[k] === v;
  });
  say(
    'PR550_A_FIGURE_IN_ONE_TOPWEAR_LAYER_GETS_BOTH_ARMS_BOTH_LEGS_AND_THE_TRUNK_AS_LIMBS_ON_IT',
    limbsOf(one) === wantLimbs &&
      one.notes.includes(note1) &&
      ['hip', 'chest', 'neck'].map((b) => boneAt(one.bones, b)).join(' ') === '[128,126] [128,94] [128,62]' &&
      boneAt(one.bones, 'sleeve_r') === '[[100,78],[72,78]]->[46,78]' &&
      boneAt(one.bones, 'sleeve_l') === '[[156,78],[184,78]]->[210,78]' &&
      boneAt(one.bones, 'leg_r') === '[[116,126],[116,180]]->[116,224]' &&
      boneAt(one.bones, 'leg_l') === '[[140,126],[140,180]]->[140,224]' &&
      chainNames(one) === 'sleeve_r,sleeve_l,leg_r,leg_l' &&
      'contour' in one.meshes.trunk_chest &&
      JSON.stringify(one.meshes.trunk_chest.contour) === '{"tolerance":1,"margin":1,"spacing":6,"maxEdge":6}' &&
      JSON.stringify(one.meshes.trunk_chest.segments) === '[["chest",[128,62],[128,126]]]' &&
      !('trunk_chest' in one.regions) &&
      regionsOk &&
      !('figure' in one.meshes) &&
      !('figure' in one.regions) &&
      !one.notes.some((n) => n.startsWith('one handwear part holds both wrists') || n.startsWith('trunk segments (')) &&
      refusals(() => checkProposal(P, one)) === null &&
      bare.limbs === undefined &&
      'figure' in bare.meshes &&
      !bare.notes.some((n) => n.includes('figure layer')),
    `limbs ${limbsOf(one)}; chains ${chainNames(one)}; hip ${boneAt(one.bones, 'hip')}, chest ${boneAt(one.bones, 'chest')}, neck ${boneAt(one.bones, 'neck')}; figure note ${one.notes.includes(note1) ? 'as written' : `ABSENT (${JSON.stringify(one.notes.find((n) => n.startsWith('figure ')) ?? null)})`}; figure attached ${'figure' in one.meshes || 'figure' in one.regions}; loads ${codes(refusals(() => checkProposal(P, one)))}; without joints: limbs ${bare.limbs === undefined ? 'none' : 'SOME'}, figure ${'figure' in bare.meshes ? 'meshed by the topwear rule' : 'NOT meshed'}`,
    'issue #577: a mannequin reaches See-through as one garment, so no handwear or legwear part carries a limb and no limb was drafted until the layers were re-sorted by hand; the one topwear layer that holds every joint is split by the cut the legwear rule already uses, the trunk a limb of its own so that the torso and the neck keep their pixels (a limb takes every pixel of its part)',
  );

  // PR551: the route is per limb. With a handwear part over 500 px on each arm (the arm blocks, 64 x 12 = 768 px), the
  // arms are the sleeve rule's and only the legs and the trunk come from the figure layer.
  const sleeves: ProposeFixturePart[] = [
    { name: 'sleeve_a', from: 'full:handwear-r', x: 40, y: 72, w: 64, h: 12, colour: [240, 240, 240] },
    { name: 'sleeve_b', from: 'full:handwear-l', x: 152, y: 72, w: 64, h: 12, colour: [240, 240, 240] },
  ];
  const Ph = partSet('sleeved', [...MANNEQUIN_PARTS, ...sleeves]);
  const sleeved = propose(Ph, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const note2 = figNote('no legwear part is over 500 px', 'leg_r, leg_l');
  say(
    'PR551_A_LIMB_WHOSE_TAGGED_ROUTE_HAS_A_PART_KEEPS_IT_AND_ONLY_THE_OTHERS_COME_FROM_THE_FIGURE_LAYER',
    limbText(sleeved, 'arm_r') === 'upperarm_r sleeve_a sleeve_r0 | forearm_r sleeve_a sleeve_r1 elbow' &&
      limbText(sleeved, 'arm_l') === 'upperarm_l sleeve_b sleeve_l0 | forearm_l sleeve_b sleeve_l1 elbow' &&
      limbText(sleeved, 'leg_r') === 'thigh_r figure leg_r0 | shin_r figure leg_r1 knee' &&
      limbText(sleeved, 'trunk') === 'trunk_hip figure hip | trunk_chest figure chest chest | trunk_neck figure neck neck' &&
      sleeved.notes.includes(note2) &&
      refusals(() => checkProposal(Ph, sleeved)) === null,
    `arm_r ${limbText(sleeved, 'arm_r')}; leg_r ${limbText(sleeved, 'leg_r')}; trunk ${limbText(sleeved, 'trunk')}; note ${sleeved.notes.includes(note2) ? 'as written' : `ABSENT (${JSON.stringify(sleeved.notes.find((n) => n.startsWith('figure ')) ?? null)})`}`,
    'the figure layer stands in for a route only where the route has no part: an arm with its own handwear layer keeps it, so a garment figure whose tags work is drafted as before',
  );

  // PR552: no figure layer. The legs as one column (x 108..147, y 130..229): the knees' line, (116, 180) to (140, 180),
  // runs on art all the way, as a robe over both legs does. And r_wrist at (20, 78): the figure's nearest art is x 40,
  // 20 px off by the larger gap, over 15. Either way no limb is drafted, the figure keeps the topwear rule, and one note
  // names what the part misses.
  const joined = MANNEQUIN_PARTS.map((q) =>
    q.name !== 'figure' ? q : { ...q, rects: [MANNEQUIN_BLOCKS.neck, MANNEQUIN_BLOCKS.torso, MANNEQUIN_BLOCKS.arm_r, MANNEQUIN_BLOCKS.arm_l, [108, 130, 148, 230] as [number, number, number, number]].map(([x0, y0, x1, y1]): [number, number, number, number] => [x0, y0, x1 - x0, y1 - y0]) },
  );
  const Pj = partSet('joined', joined);
  const col = propose(Pj, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const far = propose(P, joints((k) => {
    k.people[0].joints.r_wrist = { state: 'observed', at: [20, 78] };
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const none = (miss: string): string =>
    `figure layer: no handwear part and no legwear part are over 500 px, and no topwear part over 500 px holds within 15 px ${what('arm_r, arm_l, leg_r, leg_l')} (${miss}), so arm_r, arm_l, leg_r, leg_l are not drafted from one layer (issue #577)`;
  const colNote = none("figure's art does not break on the line from r_knee to l_knee: the legs are one column there, as a garment over both legs is");
  const farNote = none('figure holds no art within 15 px of r_wrist at [20.0, 78.0]');
  say(
    'PR552_A_TOPWEAR_WHOSE_LEGS_ARE_ONE_COLUMN_OR_THAT_MISSES_A_JOINT_IS_NO_FIGURE_LAYER_AND_A_NOTE_SAYS_WHAT_IT_MISSES',
    [col, far].every((p) => p.limbs === undefined && 'figure' in p.meshes) && col.notes.includes(colNote) && far.notes.includes(farNote),
    `legs one column: limbs ${col.limbs === undefined ? 'none' : limbsOf(col)}, ${JSON.stringify(col.notes.find((n) => n.startsWith('figure layer')) ?? null)}; r_wrist off: limbs ${far.limbs === undefined ? 'none' : limbsOf(far)}, ${JSON.stringify(far.notes.find((n) => n.startsWith('figure layer')) ?? null)}`,
    'a topwear part is the figure only when it holds every joint it would be cut at, and a garment hung over both legs is one column at the knees: split, it would become legs it does not have; the note names the first thing missed, so a tolerance is never guessed',
  );

  // PR553: two topwear parts that both hold everything — one from each run, as a layer name is one per run. `twin`
  // (head:topwear) is the figure with the 4 x 12 px at x 44..47, y 72..83
  // left out (48 px), all inside the 31 x 31 square about r_wrist (46, 78) — x 31..61, y 63..93 — and inside no other
  // point's square (the nearest, r_elbow's, starts at x 57), so it holds 48 px fewer there and the figure is chosen.
  // The same twin with nothing left out ties, and is refused by name.
  const holed = [[40, 72, 4, 12], [48, 72, 56, 12]] as Array<[number, number, number, number]>;
  const figRects = (MANNEQUIN_PARTS[0].rects ?? []).filter(([x, y]) => !(x === 40 && y === 72));
  const twin: ProposeFixturePart = { ...MANNEQUIN_PARTS[0], name: 'twin', from: 'head:topwear', rects: [...figRects, ...holed] };
  const Pt = partSet('twin', [...MANNEQUIN_PARTS, twin]);
  const two = propose(Pt, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const figLine = two.notes.find((n) => n.startsWith('figure (full:topwear): the figure layer')) ?? '';
  const counts = /figure (\d+), twin (\d+)/.exec(figLine);
  const Pe = partSet('tie', [...MANNEQUIN_PARTS, { ...MANNEQUIN_PARTS[0], name: 'twin', from: 'head:topwear' }]);
  const tie = refusals(() => propose(Pe, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  say(
    'PR553_OF_TWO_TOPWEAR_PARTS_THAT_HOLD_THE_JOINTS_THE_ONE_WITH_MORE_ART_ABOUT_THEM_IS_THE_FIGURE_AND_A_TIE_IS_REFUSED',
    limbText(two, 'arm_r') === 'upperarm_r figure sleeve_r0 | forearm_r figure sleeve_r1 elbow' &&
      counts !== null &&
      Number(counts[1]) - Number(counts[2]) === 48 &&
      figLine.includes('; of the 2 topwear parts that hold them it has the most opaque px in the 31x31 squares about those points, figure ') &&
      codes(tie) === 'PROPOSE_FIGURE_LAYER parts "figure", "twin" (topwear)',
    `holed twin: arm_r ${limbText(two, 'arm_r')}, counts ${counts === null ? 'not printed' : `${counts[1]} against ${counts[2]}`}; identical twin: ${codes(tie)}`,
    'two layers that both hold every joint are decided by the art about the joints, in the square the 15 px tolerance reads; where that is equal nothing says which is the figure, and a guess would cut the wrong layer',
  );

  // PR554 (bars 1 and 2): the PSD form from the command line. --propose-plan plans the topwear, the face and the eyes and
  // names legwear (64 px) below the floor; assemble, propose --keypoints, and build on the drafted sections: the limb cut
  // counts the figure's 7,856 px, with the shares the blocks fix by hand — the neck above its joint, rows 50..61 x 12
  // columns = 144; each forearm past its elbow, columns 32 x 12 rows = 384; each shin past its knee, 50 rows x 16 = 800.
  const md = join(dir, 'figure-cli');
  writeMannequinFixture(md);
  const plan = runCli(['assemble', '--propose-plan', '--source', join(md, 'painting.png'), '--full', join(md, 'art.psd'), '--config', join(md, 'config.json')]);
  let rows = '';
  let planNotes: string[] = [];
  try {
    const pj = JSON.parse(plan.out) as { plan: string[][]; notes: string[] };
    rows = JSON.stringify(pj.plan);
    planNotes = pj.notes;
  } catch {
    rows = 'not JSON';
  }
  const asm = runCli(['assemble', '--source', join(md, 'painting.png'), '--full', join(md, 'art.psd'), '--config', join(md, 'config.json'), '--out', join(md, 'asm')]);
  const prop = runCli(['propose', '--parts', join(md, 'asm', 'rig'), '--source', join(md, 'painting.png'), '--out', join(md, 'prop'), '--keypoints', join(md, 'keypoints.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const drafted = existsSync(join(md, 'prop', 'proposal.json')) ? (JSON.parse(readFileSync(join(md, 'prop', 'proposal.json'), 'utf8')) as Record<string, unknown>) : {};
  const cfg = { ...(JSON.parse(readFileSync(join(md, 'config.json'), 'utf8')) as Record<string, unknown>), ...Object.fromEntries(Object.entries(drafted).filter(([k]) => k !== 'notes')) };
  writeFileSync(join(md, 'built.json'), `${JSON.stringify(cfg, null, 2)}\n`);
  const built = prop.status === 0 ? runCli(['build', '--config', join(md, 'built.json'), '--source', join(md, 'painting.png'), '--full', join(md, 'art.psd'), '--out', join(md, 'build')]) : { status: -1, out: '' };
  const bustLandmarks = join(md, 'bust-landmarks.json');
  writeFileSync(bustLandmarks, JSON.stringify({ apex_r: [116, 84], apex_l: [140, 84] }));
  const bustDraft = runCli(['propose', '--parts', join(md, 'asm', 'rig'), '--source', join(md, 'painting.png'),
    '--out', join(md, 'bust-prop'), '--keypoints', join(md, 'keypoints.json'), '--bust-landmarks', bustLandmarks]);
  const bustProposal = readJsonAt(join(md, 'bust-prop', 'proposal.json')) as Record<string, unknown>;
  const bustConfig = { ...(readJsonAt(join(md, 'config.json')) as Record<string, unknown>),
    ...Object.fromEntries(Object.entries(bustProposal).filter(([key]) => key !== 'notes')) };
  writeFileSync(join(md, 'bust-built.json'), JSON.stringify(bustConfig));
  const bustBuilt = runCli(['build', '--config', join(md, 'bust-built.json'), '--source', join(md, 'painting.png'),
    '--full', join(md, 'art.psd'), '--out', join(md, 'bust-build'), '--no-extremes']);
  const bustCheck = readJsonFile(join(md, 'bust-build', 'check', 'check.json'));
  const bustLimbLine = bustCheck?.[LIMB_LINE] as { status?: string; parts?: Array<{ part: string; region_bones?: string[] }> } | undefined;
  say('PR765_FIGURE_LAYER_WITH_DECLARED_BUST_LANDMARKS_PASSES_ASSEMBLE_RIG_AND_CHECK',
    bustDraft.status === 0 && bustBuilt.status === 0 && bustLimbLine?.status === 'PASS' &&
    JSON.stringify(bustLimbLine.parts?.find(row => row.part === 'trunk_chest')?.region_bones) === '["boob_r","boob_l"]' &&
    bustBuilt.out.includes('declared contour region bones [boob_r, boob_l]'),
    `propose ${bustDraft.status}; build ${bustBuilt.status}; LIMB_ONE_BONE ${bustLimbLine?.status}; ${failLines(bustBuilt.out).join(' | ')}`,
    'a proposal emitted for a figure layer must pass the limb carrier gate through its normal build entry point');
  const cut = built.out.split('\n').find((l) => l.includes('limb cut: "topwear"')) ?? '';
  const summary = built.out.split('\n').find((l) => /\bcheck: (PASS|FAIL)/.test(l)) ?? 'no check line';
  const share = (n: string): number => Number(new RegExp(`"${n}" (\\d+)`).exec(cut)?.[1] ?? -1);
  const shares = ['trunk_hip', 'trunk_chest', 'trunk_neck', 'upperarm_r', 'forearm_r', 'upperarm_l', 'forearm_l', 'thigh_r', 'shin_r', 'thigh_l', 'shin_l'].map(share);
  const cliNote = 'note: topwear (full:topwear): the figure layer — no handwear part and no legwear part are over 500 px';
  say(
    'PR554_THE_ONE_LAYER_FIGURE_FROM_THE_COMMAND_LINE_DRAFTS_EVERY_LIMB_AND_BUILDS_GREEN',
    plan.status === 0 &&
      rows === JSON.stringify(MANNEQUIN_PLAN) &&
      planNotes.some((n) => n.startsWith("legwear: in no plan row — full run: 64 px, empty: below the proposer's floor of 150")) &&
      asm.status === 0 &&
      prop.status === 0 &&
      prop.out.includes(cliNote) &&
      Object.keys((drafted.limbs ?? {}) as Record<string, unknown>).join(',') === 'trunk,arm_r,arm_l,leg_r,leg_l' &&
      built.status === 0 &&
      cut.includes(`"topwear" opaque ${MANNEQUIN_FIGURE_PX} = `) &&
      shares.every((n) => n > 0) &&
      shares.reduce((a, b) => a + b, 0) === MANNEQUIN_FIGURE_PX &&
      [share('trunk_neck'), share('forearm_r'), share('forearm_l'), share('shin_r'), share('shin_l')].join(',') === '144,384,384,800,800' &&
      summary.includes('check: PASS'),
    `plan exit ${plan.status}, rows ${rows}; assemble exit ${asm.status}; propose exit ${prop.status}, figure note ${prop.out.includes(cliNote) ? 'printed' : 'ABSENT'}, limbs ${Object.keys((drafted.limbs ?? {}) as Record<string, unknown>).join(',')}; build exit ${built.status}: "${cut.trim()}"; "${summary.trim()}"`,
    'issue #577 bars 1 and 2: a public fixture whose figure is one layer is drafted with every limb by propose --keypoints and no hand re-sort, and the draft builds green — the figure is grained (4-row bands) because a flat block barely shows a 1.6 px breath (BREATH_VISIBLE read 1.713 on the same figure in flat colour and 4.457 grained, against its floor 3.809: a property of the fixture, not of the rule)',
  );

  // PR560 — issue #629: the 15 px tolerance does not put a joint line on the art. r_elbow moved to (72, 97): the arm's
  // nearest pixel is (72, 83), 14 px below by the larger gap, so the figure still holds every point within 15 px. But
  // the elbow's joint line, through (72, 97) across the axis unit((-28, 19)/|.| + (-26, -19)/|.|) = (-0.99985, -0.01744)
  // (shoulder (100, 78), elbow, wrist (46, 78)), is nearly vertical, and the arm's art on it is rows 72..83: in row 83
  // (dy = 83.5 - 97 = -13.5) the pixel x 72 has |0.5 x -0.99985 + -13.5 x -0.01744| = 0.264 <= 0.5 and x 71 has 0.735,
  // so [72, 83] is on the line, |-0.5 x -0.01744 + -13.5 x -0.99985| = 13.507 px from the joint — over the 1 px
  // assemble's cap reads (ASSEMBLE_LIMB_JOINT_ON_ART). Nothing else lies on the line near the joint (the torso starts at
  // x 104), so the layer is not the figure, no limb is drafted, and the note names the joint and the layer.
  const bent = propose(P, joints((k) => {
    k.people[0].joints.r_elbow = { state: 'observed', at: [72, 97] };
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const cutNote = none(
    "figure's art is not on the r_elbow cut of arm_r: the joint at [72, 97] lies on none of arm_r's art within 1 px along its joint line (the nearest of it on that line is the pixel [72, 83], 13.507 px from the joint), where assemble refuses the cut (ASSEMBLE_LIMB_JOINT_ON_ART)",
  );
  say(
    'PR560_A_FIGURE_LAYER_WHOSE_JOINT_IS_WITHIN_15_PX_BUT_WHOSE_JOINT_LINE_MISSES_ITS_ART_IS_NOT_CHOSEN_AND_THE_NOTE_NAMES_THE_JOINT',
    bent.limbs === undefined && 'figure' in bent.meshes && bent.notes.includes(cutNote) && limbsOf(one) === wantLimbs,
    `r_elbow at (72, 97): limbs ${bent.limbs === undefined ? 'none' : limbsOf(bent)}, ${JSON.stringify(bent.notes.find((n) => n.startsWith('figure layer')) ?? null)}; as written: limbs ${limbsOf(one) === wantLimbs ? 'all five' : limbsOf(one)}`,
    'issue #629: the figure layer was chosen by a dilation, every joint within 15 px of the art, while assemble cuts a limb only where its joint line crosses the limb\'s art within 1 px — so propose drafted a config assemble refused; the layer is now read by assemble\'s own test (limbRun on the joint line, the limb\'s art by the nearest polyline) before it is chosen',
  );

  // PR561 — issue #631: config.cloth.bottomwear.part names `figure`. Alone it is the only topwear part that holds the
  // joints, and it is refused by name rather than cut into limbs (a limb takes every pixel of its part, so the recipe's
  // mesh would be deleted and its trees would control no artwork). Beside PR553's holed twin, which holds fewer px about
  // the points and so lost to `figure` there, the twin is the figure layer, `figure` keeps the recipe's mesh (its
  // segments are the skirt trees' links) and is cut into no limb, and a note names it and the recipe.
  const recipe = clothRecipe().bottomwear;
  const skirt: ClothRecipes = recipe === undefined ? {} : { bottomwear: { ...recipe, part: 'figure' } };
  const alone = refusals(() => propose(P, J, null, 'figure', skirt, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  const beside = propose(Pt, J, null, 'figure', skirt, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const segs = (beside.meshes.figure?.segments ?? []).filter((x): x is string => typeof x === 'string');
  const clothLine = `figure (full:topwear): not the figure layer, though its art holds within 15 px ${what('arm_r, arm_l, leg_r, leg_l')} — config.cloth."bottomwear".part names it, so it keeps the cloth recipe's mesh: a limb takes every pixel of its part, and cut into limbs the recipe's trees would control no artwork (issue #631)`;
  const fromOf = (p: Proposal): string[] => [...new Set(Object.values(p.limbs ?? {}).flatMap((l) => l.segments.map((g) => g.from)))];
  say(
    'PR561_A_PART_A_CLOTH_RECIPE_NAMES_IS_NO_FIGURE_LAYER_IT_KEEPS_ITS_MESH_AND_ALONE_IS_REFUSED_BY_NAME',
    codes(alone) === 'PROPOSE_FIGURE_LAYER part "figure" (topwear)' &&
      (alone?.message ?? '').includes('but config.cloth."bottomwear".part names "figure"') &&
      fromOf(beside).join(',') === 'twin' &&
      Object.keys(beside.limbs ?? {}).join(',') === 'trunk,arm_r,arm_l,leg_r,leg_l' &&
      segs.length > 0 &&
      segs.every((x) => x.startsWith('skirt')) &&
      beside.notes.includes(clothLine),
    `alone: ${codes(alone)}; beside the twin: limbs from ${fromOf(beside).join(',') || 'nothing'} (${Object.keys(beside.limbs ?? {}).join(',')}), figure's mesh ${beside.meshes.figure === undefined ? 'DELETED' : `kept, chain segments ${segs.join(',')}`}; note ${beside.notes.includes(clothLine) ? 'as written' : `ABSENT (${JSON.stringify(beside.notes.find((n) => n.includes('#631')) ?? null)})`}`,
    'issue #631: a topwear part the cloth recipe names was also chosen as the figure layer; the skirt path drafted its trees and marked the recipe used, and the limb cleanup then deleted the part\'s mesh, leaving cloth bones, tracks and constraints that move no artwork — a declared mesh lost without a word',
  );
}

/**
 * Issue #199: `propose --wrist-snap <px>`, the one-part-two-wrists note, and the nearest part named where a wrist binds
 * none. On the seated figure (fixtures/poses.ts): arm_a's art is x 60..71, y 80..117 and x 60..89, y 118..129; arm_b's is
 * x 128..139, y 80..117 and x 110..139, y 118..129.
 */
function runWristSnapCases(
  dir: string,
  SE: string,
  Pe: PartSet,
  Je: RigJoints,
  se: Proposal,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, jointNoteLines, poseJoints, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  // r_wrist moved to (84, 150), below arm_a's forearm. By the larger of the x and y gaps: to arm_a's nearest pixel (84, 129)
  // dx 0, dy 21 -> 21; to arm_b's (110, 129) dx 26, dy 21 -> 26. Over the built-in 15, so no flag binds nothing and names
  // arm_a at 21; --wrist-snap 20 still binds nothing; 21 binds arm_a. Moved to (100, 150) instead: arm_a's (89, 129) dx 11,
  // dy 21 -> 21 and arm_b's (110, 129) dx 10, dy 21 -> 21, a tie no tolerance breaks.
  const moved = (at: [number, number]): RigJoints => poseJoints('seated', (k) => (k.people[0].joints.r_wrist = { state: 'observed', at }));
  const Jm = moved([84, 150]);
  const none = propose(Pe, Jm, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const short = propose(Pe, Jm, 20, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const bound = propose(Pe, Jm, 21, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const tie = propose(Pe, moved([100, 150]), 40, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const twoBlob = 'the two-blob sleeve rule (one chain per handwear blob, down its rows) stands in';
  const off = 'r_wrist at [84.0, 150.0] lies on the art of no handwear part within 15 px, so it does not say which sleeve it ends; the nearest is arm_a, 21 px from its art by the larger of the x and y gaps';
  const snapNote = 'wrist snap: r_wrist at [84.0, 150.0] lies on no handwear part within 15 px; --wrist-snap 21 bound it to arm_a, the nearest, 21 px from its art by the larger of the x and y gaps';
  const tieWhy = 'r_wrist at [100.0, 150.0] lies on the art of no handwear part within 15 px, so it does not say which sleeve it ends; the nearest are arm_a and arm_b, each 21 px from its art by the larger of the x and y gaps, so no tolerance says which';
  const snaps = (p: Proposal): number => p.notes.filter((n) => n.startsWith('wrist snap: ')).length;
  say(
    'PR74_A_WRIST_OFF_EVERY_PART_BINDS_THE_NEAREST_WITHIN_WRIST_SNAP_AND_OTHERWISE_ITS_NOTE_NAMES_THE_NEAREST',
    boneAt(none.bones, 'sleeve_r') !== '[[66,84],[66,124]]->[84,150]' &&
      jointNoteLines(none).includes(`r_wrist observed at [84.0, 150.0]: not used — ${off} (--wrist-snap 21 would bind it); ${twoBlob}`) &&
      jointNoteLines(short).includes(`r_wrist observed at [84.0, 150.0]: not used — ${off} (beyond --wrist-snap 20); ${twoBlob}`) &&
      serializeProposal(short) !== serializeProposal(bound) &&
      boneAt(bound.bones, 'sleeve_r') === '[[66,84],[66,124]]->[84,150]' &&
      boneAt(bound.bones, 'sleeve_l') === '[[134,84],[134,124]]->[116,124]' &&
      jointNoteLines(bound).includes(snapNote) &&
      jointNoteLines(bound).includes('r_wrist observed at [84.0, 150.0]: used as given for chain sleeve_r, the tip (the wrist is bound to arm_a by --wrist-snap)') &&
      jointNoteLines(bound).includes('l_wrist observed at [116.0, 124.0]: used as given for chain sleeve_l, the tip (the wrist lies on arm_b)') &&
      snaps(bound) === 1 &&
      lint(Pe, bound, Jm).findings.filter((f) => !(f.kind === 'off-art' && f.bone === 'leg0')).length === 0 &&
      refusals(() => checkProposal(Pe, bound)) === null &&
      serializeProposal(propose(Pe, Je, 40, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) === serializeProposal(se) &&
      snaps(se) === 0 &&
      jointNoteLines(tie).some((n) => n.startsWith('r_wrist observed at [100.0, 150.0]: not used — ') && n.includes(tieWhy)) &&
      snaps(tie) === 0,
    `no flag: sleeve_r ${boneAt(none.bones, 'sleeve_r')}, ${JSON.stringify(jointNoteLines(none).find((n) => n.startsWith('r_wrist')))}; 20: ${JSON.stringify(jointNoteLines(short).find((n) => n.startsWith('r_wrist')))}; 21: sleeve_r ${boneAt(bound.bones, 'sleeve_r')}, sleeve_l ${boneAt(bound.bones, 'sleeve_l')}, ${snaps(bound)} snap note(s) ${JSON.stringify(bound.notes.filter((n) => n.startsWith('wrist snap')))}, ${lint(Pe, bound, Jm).findings.filter((f) => !(f.kind === 'off-art' && f.bone === 'leg0')).length} LINT line(s) besides leg0's (PR56), loads ${codes(refusals(() => checkProposal(Pe, bound)))}; the seated figure with 40 ${serializeProposal(propose(Pe, Je, 40, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) === serializeProposal(se) ? 'the same bytes as without' : 'DIFFERENT bytes'}; the tie: ${JSON.stringify(jointNoteLines(tie).find((n) => n.startsWith('r_wrist')))}`,
    'issue #199: 15 px is the built-in tolerance; where the author knows the wrist ends a sleeve it does not touch, a declared tolerance binds the one nearest part and a note says which wrist, which part and how far — and where nothing binds, the note names the distance that would have, so the flag is chosen from a number, not by trial. A wrist already on a part is not touched by the flag, and two parts at one distance are refused like a wrist on two parts',
  );

  // One handwear part, `arms`, holding both of the seated figure's arms: two components (forearms 60..89 and 110..139
  // apart), so not clasped hands. Both wrists (84, 124) and (116, 124) lie on its art, so both chains are placed on it and
  // both arms' limbs take it (issue #349), and the note says the part is shared.
  const odir = join(dir, 'pose-seated-one-piece');
  const arms = SEATED_PARTS.filter((p) => p.name === 'arm_a' || p.name === 'arm_b');
  writeProposeFixture(odir, [...SEATED_PARTS.filter((p) => !arms.includes(p)), { name: 'arms', from: 'full:handwear-r', x: 60, y: 80, w: 80, h: 50, colour: [240, 240, 240], rects: arms.flatMap((p) => p.rects ?? []) }], SEATED_RIG, true);
  const Po = readPartSet(odir);
  const one = propose(Po, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const shared =
    'one handwear part holds both wrists: r_wrist and l_wrist both end on arms, so limbs arm_r and arm_l both take it, and the cut gives each pixel to the arm whose bones pass nearest it; where the arms touch or cross in its art that split is a line no painting draws — to draw it yourself, cut one sleeve out of arms with an assemble.cuts entry (a polygon round it) and name the piece as that arm\'s from';
  const sharedOf = (p: Proposal): number => p.notes.filter((n) => n.startsWith('one handwear part holds both wrists')).length;
  say(
    'PR75_ONE_HANDWEAR_PART_HOLDING_BOTH_WRISTS_IS_SAID_AND_POINTS_AT_ASSEMBLE_CUTS',
    boneAt(one.bones, 'sleeve_r') === '[[66,84],[66,124]]->[84,124]' &&
      boneAt(one.bones, 'sleeve_l') === '[[134,84],[134,124]]->[116,124]' &&
      `${limbText(one, 'arm_r')}; ${limbText(one, 'arm_l')}` === 'upperarm_r arms sleeve_r0 | forearm_r arms sleeve_r1 elbow; upperarm_l arms sleeve_l0 | forearm_l arms sleeve_l1 elbow' &&
      !('arms' in one.meshes) &&
      jointNoteLines(one).includes(shared) &&
      sharedOf(one) === 1 &&
      sharedOf(se) === 0 &&
      refusals(() => checkProposal(Po, one)) === null,
    `one piece: sleeve_r ${boneAt(one.bones, 'sleeve_r')}, sleeve_l ${boneAt(one.bones, 'sleeve_l')}, limbs ${limbText(one, 'arm_r')}; ${limbText(one, 'arm_l')}, ${sharedOf(one)} shared-part note(s) ${JSON.stringify(one.notes.filter((n) => n.startsWith('one handwear')))}; two parts: ${sharedOf(se)}; loads ${codes(refusals(() => checkProposal(Po, one)))}`,
    'issue #199: two sleeves and folded hands decomposed as one piece get both arms; since issue #349 each is a limb the part is split between by the nearest bones, and the note names the part and the config field that draws the split by hand where the arms touch, instead of leaving it unremarked',
  );

  // The flag at the door: an integer above the built-in 15, with --keypoints, not with --from-config. The seated parts
  // with r_wrist at (84, 150) as above: 21 binds arm_a and prints the snap note; without the flag the note names 21.
  const kp = structuredClone(POSES.seated.keypoints) as KeypointJson;
  kp.people[0].joints.r_wrist = { state: 'observed', at: [84, 150] };
  const kpFile = join(dir, 'seated-wrist-off.json');
  writeFileSync(kpFile, JSON.stringify(kp));
  const base = ['propose', '--parts', SE, '--source', join(SE, 'painting.png')];
  const withSnap = runCli([...base, '--out', join(dir, 'snap-21'), '--keypoints', kpFile, '--wrist-snap', '21', '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const without = runCli([...base, '--out', join(dir, 'snap-none'), '--keypoints', kpFile, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const bad = ['0', '-3', 'abc', '15', '20.5', ''].map((v) => {
    const r = runCli([...base, '--out', join(dir, 'snap-bad'), '--keypoints', kpFile, '--wrist-snap', v]);
    return { v, ok: r.status === 2 && r.out.includes(`USAGE: --wrist-snap ${v} is not an integer above 15, the px within which a wrist already holds a part`) };
  });
  const noKp = runCli([...base, '--out', join(dir, 'snap-bad'), '--wrist-snap', '21']);
  const fromCfg = runCli([...base, '--out', join(dir, 'snap-bad'), '--keypoints', kpFile, '--from-config', join(dir, 'no-such-config.json'), '--wrist-snap', '21']);
  say(
    'PR76_WRIST_SNAP_IS_AN_INTEGER_ABOVE_THE_BUILT_IN_15_WITH_KEYPOINTS_AND_IS_REFUSED_BY_NAME_OTHERWISE',
    withSnap.status === 0 &&
      withSnap.out.split('\n').includes(`note: ${snapNote}`) &&
      without.status === 0 &&
      !without.out.includes('wrist snap:') &&
      without.out.includes('(--wrist-snap 21 would bind it)') &&
      bad.every((b) => b.ok) &&
      noKp.status === 2 &&
      noKp.out.includes('USAGE: --wrist-snap binds a wrist joint to a handwear part; give --keypoints <file>') &&
      fromCfg.status === 2 &&
      fromCfg.out.includes('USAGE: --wrist-snap binds a wrist while proposing; --from-config proposes nothing'),
    `21: exit ${withSnap.status}, snap note ${withSnap.out.includes('note: wrist snap:') ? 'printed' : 'ABSENT'}; no flag: exit ${without.status}, ${without.out.includes('(--wrist-snap 21 would bind it)') ? 'names 21' : 'does NOT name 21'}; refused: [${bad.map((b) => `${JSON.stringify(b.v)} ${b.ok ? 'by name' : 'NOT'}`).join(', ')}]; without --keypoints exit ${noKp.status}; with --from-config exit ${fromCfg.status}`,
    'issue #199: a tolerance is counted in whole px, so a fraction would bind exactly what its floor binds, and one at or under 15 binds nothing the built-in does not; each is refused by name with the value found and the value required, as is the flag where there is no wrist to bind (no --keypoints) or no proposal to bind it in (--from-config)',
  );

  // Issue #439: when both arms overlap in one 8-connected component of a single handwear layer, lint emits one
  // overlapping-arms finding naming the part, both wrists, and config.seethrough.arm_split; when the single handwear
  // part holds two separate sleeve components (Po above), it emits 0.
  const gdir = join(dir, 'pose-seated-gathered-arms');
  writeProposeFixture(
    gdir,
    [
      ...SEATED_PARTS.filter((p) => !arms.includes(p)),
      { name: 'arms', from: 'full:handwear-r', x: 60, y: 80, w: 80, h: 50, colour: [240, 240, 240], rects: [...arms.flatMap((p) => p.rects ?? []), [89, 118, 21, 12]] },
    ],
    SEATED_RIG,
    true,
  );
  const Pg = readPartSet(gdir);
  const gathered = propose(Pg, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const gatheredOverlap = lint(Pg, gathered, Je).findings.filter((f) => f.kind === 'overlapping-arms');
  const separateOverlap = lint(Po, one, Je).findings.filter((f) => f.kind === 'overlapping-arms');
  const overlapText = gatheredOverlap.length === 1 ? lintLine(gatheredOverlap[0]) : '';
  say(
    'PR521_OVERLAPPING_ARMS_IN_ONE_HANDWEAR_COMPONENT_EMIT_ONE_LINT_LINE_NAMING_SEETHROUGH_ARM_SPLIT_WHILE_SEPARATE_SLEEVE_COMPONENTS_DO_NOT',
    gatheredOverlap.length === 1 &&
      separateOverlap.length === 0 &&
      overlapText ===
        'LINT arms (full:handwear-r) holds both arms in one 1872 px component (r_wrist at [84.0, 124.0], l_wrist at [116.0, 124.0]): declare config.seethrough.arm_split (x or line, and order: ["handwear-r", "handwear-l"] or ["handwear-l", "handwear-r"]) to separate the overlapping arms into two layers',
    `overlapping component: ${gatheredOverlap.length} finding(s) -> ${JSON.stringify(overlapText)}; separate sleeve components in one layer (PR75): ${separateOverlap.length} finding(s)`,
    'issue #439: when both hands/arms meet in one connected component of a single handwear layer without seethrough.arm_split declared, propose emits one LINT line naming the part, both wrists, and the declaration that separates them into two layers; two non-overlapping sleeve components on one layer stay clean',
  );

  // Issue #440: when a PartSet holds complete assembled limbs (every segment 0..n-1 with cap on k >= 1 and the source
  // part replaced), proposeWithBasis, checkProposal and checkBasis reconstruct the pre-limb parts in the same run and
  // yield the exact proposal and basis bytes of the uncut part set; handing a standalone or incomplete limb part to
  // propose on its own still refuses by name with PROPOSE_LIMB_PARTS.
  const seWithBasis = proposeWithBasis(Pe, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const armCap = { at: [66, 124] as [number, number], width: 12, radius: 6, box: [60, 118, 12, 12] as [number, number, number, number], layer_px: 36, missing_px: 0 };
  const armLCap = { at: [134, 124] as [number, number], width: 12, radius: 6, box: [128, 118, 12, 12] as [number, number, number, number], layer_px: 36, missing_px: 0 };
  const legRCap = { at: [175, 145] as [number, number], width: 10, radius: 5, box: [170, 140, 10, 10] as [number, number, number, number], layer_px: 25, missing_px: 0 };
  const legLCap = { at: [178, 150] as [number, number], width: 10, radius: 5, box: [173, 145, 10, 10] as [number, number, number, number], layer_px: 25, missing_px: 0 };
  const limbedRecs: PartRecord[] = [];
  const limbedImages = new Map<string, Raster>(Pe.images);
  for (const r of Pe.recs) {
    if (r.name === 'arm_a') {
      const m = Pe.alpha(r);
      const upR = newRaster(12, 38);
      const loR = newRaster(30, 12);
      for (let y = 80; y < 118; y++) for (let x = 60; x < 72; x++) if (m.data[y * Pe.W + x]) upR.data[((y - 80) * 12 + (x - 60)) * 4 + 3] = 255;
      for (let y = 118; y < 130; y++) for (let x = 60; x < 90; x++) if (m.data[y * Pe.W + x]) loR.data[((y - 118) * 30 + (x - 60)) * 4 + 3] = 255;
      limbedImages.set('upperarm_r', upR);
      limbedImages.set('forearm_r', loR);
      limbedRecs.push(
        { ...r, name: 'forearm_r', x: 60, y: 118, w: 30, h: 12, opaque_px: 360, limb: { name: 'arm_r', segment: 1, of: 'arm_a', bone: 'sleeve_r1', joint: 'elbow', cap: armCap } },
        { ...r, name: 'upperarm_r', x: 60, y: 80, w: 12, h: 38, opaque_px: 456, limb: { name: 'arm_r', segment: 0, of: 'arm_a', bone: 'sleeve_r0' } },
      );
    } else if (r.name === 'arm_b') {
      const m = Pe.alpha(r);
      const upL = newRaster(12, 38);
      const loL = newRaster(30, 12);
      for (let y = 80; y < 118; y++) for (let x = 128; x < 140; x++) if (m.data[y * Pe.W + x]) upL.data[((y - 80) * 12 + (x - 128)) * 4 + 3] = 255;
      for (let y = 118; y < 130; y++) for (let x = 110; x < 140; x++) if (m.data[y * Pe.W + x]) loL.data[((y - 118) * 30 + (x - 110)) * 4 + 3] = 255;
      limbedImages.set('upperarm_l', upL);
      limbedImages.set('forearm_l', loL);
      limbedRecs.push(
        { ...r, name: 'forearm_l', x: 110, y: 118, w: 30, h: 12, opaque_px: 360, limb: { name: 'arm_l', segment: 1, of: 'arm_b', bone: 'sleeve_l1', joint: 'elbow', cap: armLCap } },
        { ...r, name: 'upperarm_l', x: 128, y: 80, w: 12, h: 38, opaque_px: 456, limb: { name: 'arm_l', segment: 0, of: 'arm_b', bone: 'sleeve_l0' } },
      );
    } else if (r.name === 'legs') {
      const im = Pe.images.get('legs') as Raster;
      for (const n of ['shin_r', 'thigh_r', 'shin_l', 'thigh_l']) limbedImages.set(n, im);
      limbedRecs.push(
        { ...r, name: 'shin_r', limb: { name: 'leg_r', segment: 1, of: 'legs', bone: 'leg_r1', joint: 'knee', cap: legRCap } },
        { ...r, name: 'thigh_r', limb: { name: 'leg_r', segment: 0, of: 'legs', bone: 'leg_r0' } },
        { ...r, name: 'shin_l', limb: { name: 'leg_l', segment: 1, of: 'legs', bone: 'leg_l1', joint: 'knee', cap: legLCap } },
        { ...r, name: 'thigh_l', limb: { name: 'leg_l', segment: 0, of: 'legs', bone: 'leg_l0' } },
      );
    } else {
      limbedRecs.push(r);
    }
  }
  const Plimbed = new PartSet({ rig_size: [Pe.W, Pe.H], scale_rig_per_source: Pe.rigScale, ghost_px: {}, parts: limbedRecs }, limbedImages);
  const limbedOut = proposeWithBasis(Plimbed, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const limbedPropOk = serializeProposal(limbedOut.proposal) === serializeProposal(seWithBasis.proposal);
  const limbedBasisOk =
    refusals(() => checkProposal(Plimbed, limbedOut.proposal)) === null &&
    refusals(() => checkBasis(Plimbed, limbedOut.proposal, limbedOut.basis)) === null &&
    serializeBasis(basisFile(Plimbed, limbedOut.proposal, limbedOut.basis, null)) === serializeBasis(basisFile(Pe, seWithBasis.proposal, seWithBasis.basis, null));
  const standaloneOf = (recs: PartRecord[]): string => {
    const Psub = new PartSet({ rig_size: [Pe.W, Pe.H], scale_rig_per_source: Pe.rigScale, ghost_px: {}, parts: recs }, limbedImages);
    const err = refusals(() => propose(Psub, Je, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    return err === null ? 'accepted' : err.problems.map((q) => `${q.code} ${q.object}`).join('; ');
  };
  const nonArmA = Pe.recs.filter((r) => r.name !== 'arm_a');
  const foreRec = limbedRecs.find((r) => r.name === 'forearm_r') as PartRecord;
  const upRec = limbedRecs.find((r) => r.name === 'upperarm_r') as PartRecord;
  const loneLower = standaloneOf([...nonArmA, foreRec]);
  const loneUpper = standaloneOf([...nonArmA, upRec]);
  const noCapLower = standaloneOf([...nonArmA, upRec, { ...foreRec, limb: { name: 'arm_r', segment: 1, of: 'arm_a', bone: 'sleeve_r1', joint: 'elbow' } }]);
  const withSource = standaloneOf([...Pe.recs, upRec, foreRec]);
  say(
    'PR522_COMPLETE_LIMB_PARTS_PROPOSE_IN_ONE_RUN_IDENTICAL_TO_UNCUT_AND_STANDALONE_LIMB_PARTS_REFUSE_BY_NAME',
    limbedPropOk &&
      limbedBasisOk &&
      loneLower === 'PROPOSE_LIMB_PARTS parts "forearm_r"' &&
      loneUpper === 'PROPOSE_LIMB_PARTS parts "upperarm_r"' &&
      noCapLower === 'PROPOSE_LIMB_PARTS parts "upperarm_r", "forearm_r"' &&
      withSource === 'PROPOSE_LIMB_PARTS parts "upperarm_r", "forearm_r"',
    `reconstructed proposal identical=${limbedPropOk}, basis & checkProposal identical=${limbedBasisOk}; standalone lower -> ${loneLower}; standalone upper -> ${loneUpper}; missing cap -> ${noCapLower}; source part still present -> ${withSource}`,
    'issue #440: a complete assemble output with config.limbs reconstructs the pre-limb part set so propose, checkProposal and checkBasis yield the exact bytes of the two-run path in one run, while a limb part handed to propose on its own (or without its sibling segment or cap record, or alongside its uncut source part) still refuses by name with PROPOSE_LIMB_PARTS',
  );

  // Issue #458: pre-separated crossed arms (`handwear_r` from `full:handwear-r` and `handwear_l` from `full:handwear-l`)
  // whose pixels overlap at `r_wrist` [106, 176] resolve `r_wrist` to `handwear_r` (its own side), emit `limbs` with both
  // `arm_r` and `arm_l`, and produce 0 LINT off-art lines; when both parts carry the same side tag (`full:handwear-r`,
  // separated by `cut_from`), `r_wrist` lies on two parts of the same side and reproduces the 6-LINT, no-`limbs` refusal.
  const cdir = join(dir, 'pose-seated-crossed-handwear');
  const crossedParts = [
    { name: 'face', from: 'head:face', x: 80, y: 20, w: 40, h: 50, colour: [240, 210, 190] as [number, number, number] },
    { name: 'dress', from: 'full:bottomwear', x: 75, y: 110, w: 50, h: 80, colour: [70, 110, 200] as [number, number, number] },
    {
      name: 'handwear_r',
      from: 'full:handwear-r',
      x: 30,
      y: 80,
      w: 82,
      h: 100,
      colour: [240, 240, 240] as [number, number, number],
      rects: [
        [30, 80, 12, 92],
        [30, 172, 82, 8],
      ] as Array<[number, number, number, number]>,
    },
    {
      name: 'handwear_l',
      from: 'full:handwear-l',
      x: 28,
      y: 80,
      w: 140,
      h: 100,
      colour: [220, 220, 240] as [number, number, number],
      rects: [
        [156, 80, 12, 92],
        [28, 172, 140, 8],
      ] as Array<[number, number, number, number]>,
    },
  ];
  writeProposeFixture(cdir, crossedParts, SEATED_RIG, true);
  const Jc = poseJoints('seated', (k) => {
    delete k.people[0].joints.r_knee;
    delete k.people[0].joints.r_ankle;
    delete k.people[0].joints.l_knee;
    delete k.people[0].joints.l_ankle;
    k.people[0].joints.r_shoulder = { state: 'observed', at: [36, 86] };
    k.people[0].joints.r_elbow = { state: 'observed', at: [36, 176] };
    k.people[0].joints.r_wrist = { state: 'observed', at: [106, 176] };
    k.people[0].joints.l_shoulder = { state: 'observed', at: [162, 86] };
    k.people[0].joints.l_elbow = { state: 'observed', at: [162, 176] };
    k.people[0].joints.l_wrist = { state: 'observed', at: [120, 176] };
  });
  const Pc = readPartSet(cdir);
  const crossed = propose(Pc, Jc, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const crossedLint = lint(Pc, crossed, Jc).findings.map(lintLine);
  const cdirSame = join(dir, 'pose-seated-crossed-same-side');
  writeProposeFixture(
    cdirSame,
    crossedParts.map((p) => (p.name === 'handwear_l' ? { ...p, from: 'full:handwear-r' } : p)),
    SEATED_RIG,
    true,
  );
  const pfSame = JSON.parse(readFileSync(join(cdirSame, 'parts.json'), 'utf8')) as PartsFile;
  const hwLSame = pfSame.parts.find((r) => r.name === 'handwear_l');
  if (hwLSame !== undefined) hwLSame.cut_from = 'handwear_r';
  writeFileSync(join(cdirSame, 'parts.json'), JSON.stringify(pfSame));
  const PcSame = readPartSet(cdirSame);
  const sameSide = propose(PcSame, Jc, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const sameSideLint = lint(PcSame, sameSide, Jc).findings.map(lintLine);
  say(
    'PR523_CROSSED_PRE_SEPARATED_HANDWEAR_RESOLVES_WRIST_TO_ITS_OWN_SIDE_AND_SAME_SIDE_OVERLAP_REFUSES',
    jointNoteLines(crossed).includes('r_wrist observed at [106.0, 176.0]: used as given for chain sleeve_r, the tip (the wrist lies on handwear_r)') &&
      jointNoteLines(crossed).includes('l_wrist observed at [120.0, 176.0]: used as given for chain sleeve_l, the tip (the wrist lies on handwear_l)') &&
      `${limbText(crossed, 'arm_r')}; ${limbText(crossed, 'arm_l')}` ===
        'upperarm_r handwear_r sleeve_r0 | forearm_r handwear_r sleeve_r1 elbow; upperarm_l handwear_l sleeve_l0 | forearm_l handwear_l sleeve_l1 elbow' &&
      crossedLint.length === 0 &&
      refusals(() => checkProposal(Pc, crossed)) === null &&
      jointNoteLines(sameSide).includes(
        'r_wrist observed at [106.0, 176.0]: not used — r_wrist at [106.0, 176.0] lies on the art of 2 handwear parts (handwear_r, handwear_l), so it does not say which sleeve it ends; the one-blob sleeve rule (both chains in one mesh, split at the eye axis x=100) stands in',
      ) &&
      sameSide.limbs === undefined &&
      sameSideLint.length === 6 &&
      sameSideLint.every((l) => l.includes("is off the art of mesh 'handwear_")),
    `opposite-side tags: limbs ${Object.keys(crossed.limbs ?? {}).join(',')}, ${crossedLint.length} LINT line(s), r_wrist -> ${JSON.stringify(jointNoteLines(crossed).find((n) => n.startsWith('r_wrist')))}; same-side tags: limbs ${String(sameSide.limbs)}, ${sameSideLint.length} LINT line(s) (${sameSideLint.join(' | ')})`,
    'issue #458: when pre-separated handwear-r and handwear-l parts overlap at a wrist (crossed arms), the wrist resolves to the part of its own side, proposing both arm limbs with 0 off-art LINT lines; two parts of the same side tag holding the wrist still refuse to guess and hand every sleeve to the rule',
  );

  // Issue #491: when a hanging arm's wrist keypoint lands off its handwear layer onto a skin-coloured skirt below the
  // hand, propose places the sleeve chain's tip at the bottom extent of the arm layer, proposes the elbow cut from the
  // limb chain, and emits PROPOSE_WRIST_OFF_LAYER naming the wrist, the arm layer, the skirt layer it landed on, the
  // chain tip and the chain-derived elbow cut; the mutant without the chain rule drops limbs and falls back to the
  // sleeve mesh rule.
  const sdir491 = join(dir, 'pose-standing-wrist-on-skirt');
  const skirtParts491 = PROPOSE_PARTS.map((p) =>
    p.name === 'skirt' ? { ...p, colour: [245, 220, 210] as [number, number, number] } : p,
  );
  writeProposeFixture(sdir491, skirtParts491, PROPOSE_RIG, true);
  const Js491 = poseJoints('standing', (k) => {
    k.people[0].joints.r_wrist = { state: 'observed', at: [75, 165] };
  });
  const Ps491 = readPartSet(sdir491);
  const offSkirtOut = proposeWithBasis(Ps491, Js491, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offSkirt = offSkirtOut.proposal;
  const offSkirtLint = lint(Ps491, offSkirt, Js491).findings.map(lintLine);
  const offSkirtMutant = propose(Ps491, Js491, null, DEFAULT_GRID_RULE, null, false, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantJointLine =
    "r_wrist observed at [75.0, 165.0]: not used — r_wrist at [75.0, 165.0] lies outside sleeve_a (full:handwear-r)'s mask (36 px from its art by the larger of the x and y gaps, on skirt (full:bottomwear)); chain sleeve_r's tip is placed at sleeve_a's bottom extent [30, 156] instead";
  const wantOffLayerNote =
    "PROPOSE_WRIST_OFF_LAYER: r_wrist at [75.0, 165.0] lies outside sleeve_a (full:handwear-r)'s mask (36 px from its art by the larger of the x and y gaps, on skirt (full:bottomwear)); chain sleeve_r places its tip at sleeve_a's bottom extent [30, 156] instead of r_wrist, and limb arm_r places the elbow cut at [30, 130] ([30.0, 130.0]) from the limb chain (r_shoulder [30, 104] -> r_elbow [30, 130] -> [30, 156])";
  say(
    'PR524_HANGING_ARM_WRIST_ON_SKIRT_PLACES_ELBOW_CUT_FROM_LIMB_CHAIN_AND_REPORTS_PROPOSE_WRIST_OFF_LAYER',
    boneAt(offSkirt.bones, 'sleeve_r') === '[[30,104],[30,130]]->[30,156]' &&
      boneAt(offSkirt.bones, 'sleeve_l') === '[[170,104],[170,130]]->[170,152]' &&
      `${limbText(offSkirt, 'arm_r')}; ${limbText(offSkirt, 'arm_l')}` ===
        'upperarm_r sleeve_a sleeve_r0 | forearm_r sleeve_a sleeve_r1 elbow; upperarm_l sleeve_b sleeve_l0 | forearm_l sleeve_b sleeve_l1 elbow' &&
      !('sleeve_a' in offSkirt.meshes) &&
      !('sleeve_b' in offSkirt.meshes) &&
      jointNoteLines(offSkirt).includes(wantJointLine) &&
      offSkirt.notes.includes(wantOffLayerNote) &&
      offSkirtLint.length === 0 &&
      refusals(() => checkProposal(Ps491, offSkirt)) === null &&
      refusals(() => checkBasis(Ps491, offSkirt, offSkirtOut.basis)) === null &&
      offSkirtMutant.limbs === undefined &&
      'sleeve_a' in offSkirtMutant.meshes &&
      'sleeve_b' in offSkirtMutant.meshes &&
      boneAt(offSkirtMutant.bones, 'sleeve_r') === '[[30,115],[30,128],[30,140]]->[30,156]' &&
      !offSkirtMutant.notes.some((n) => n.startsWith('PROPOSE_WRIST_OFF_LAYER:')),
    `chain rule: sleeve_r ${boneAt(offSkirt.bones, 'sleeve_r')}, limbs ${limbText(offSkirt, 'arm_r')}; ${limbText(offSkirt, 'arm_l')}, ${offSkirtLint.length} LINT line(s), note -> ${JSON.stringify(offSkirt.notes.find((n) => n.startsWith('PROPOSE_WRIST_OFF_LAYER:')))}; mutant (no chain rule): limbs ${String(offSkirtMutant.limbs)}, sleeve_r ${boneAt(offSkirtMutant.bones, 'sleeve_r')}, r_wrist note -> ${JSON.stringify(jointNoteLines(offSkirtMutant).find((n) => n.startsWith('r_wrist')))}`,
    'issue #491: when a hanging arm\'s wrist keypoint drifts off its handwear layer onto a skin-coloured skirt below the hand, the elbow cut and forearm direction come from the limb chain (ending at the bottom extent of the arm layer) with PROPOSE_WRIST_OFF_LAYER reported, whereas requiring the wrist keypoint to sit on the arm layer drops limbs and falls back to the unsplit sleeve mesh rule',
  );
}

export { runProposeSuite, runWindRiderCases };
