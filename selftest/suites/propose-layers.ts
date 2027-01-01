import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clothRecipe } from '../../fixtures/cloth.ts';
import {
  MANNEQUIN_BLOCKS, MANNEQUIN_FIGURE_PX, MANNEQUIN_KEYPOINTS, MANNEQUIN_PARTS, MANNEQUIN_PLAN,
  MANNEQUIN_SIDE, writeMannequinFixture,
} from '../../fixtures/mannequin.ts';
import { POSES, SEATED_PARTS, SEATED_RIG } from '../../fixtures/poses.ts';
import { PROPOSE_PARTS, PROPOSE_RIG, type ProposeFixturePart } from '../../fixtures/propose.ts';
import type { KeypointJson } from '../../selftest.ts';
import { LIMB_LINE } from '../../src/check.ts';
import { type ClothRecipes } from '../../src/cloth.ts';
import { basisFile, checkBasis, serializeBasis } from '../../src/diagnostics.ts';
import { parseKeypoints, type RigJoints, toRigJoints } from '../../src/keypoints.ts';
import { type PartRecord, type PartsFile } from '../../src/parts.ts';
import {
  checkProposal, DEFAULT_GRID_RULE, lint, lintLine, PartSet, type Proposal, propose, proposeWithBasis,
  serializeProposal,
} from '../../src/propose.ts';
import { artDistance, trunkLineOf } from '../../src/propose-joints.ts';
import { newMask, newRaster, type Raster } from '../../src/raster/index.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';
import { limbText } from './propose-fixtures.ts';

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
  const invalidSnap = [Infinity, NaN, 21.5, 15].map((value) =>
    codes(refusals(() => propose(Pe, Jm, value, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }))),
  );
  say('PR1856_WRIST_SNAP_REQUIRES_A_FINITE_WHOLE_PIXEL_TOLERANCE',
    invalidSnap.every((code) => code === 'PROPOSE_WRIST_SNAP --wrist-snap') &&
      snaps(bound) === 1 && snaps(none) === 0,
    `refusals: ${invalidSnap.join(' | ')}; snap notes with 21 px and null: ${snaps(bound)}, ${snaps(none)}`,
    'the in-process proposal accepts the same declared whole-pixel tolerance as the CLI and keeps null as the no-snap choice');

  const mask = newMask(3, 3);
  const emptyDistance = artDistance(mask, [1, 1]);
  mask.data[4] = 1;
  const sparse = new Array<number>(2) as [number, number];
  sparse[1] = 1;
  const inherited = Object.setPrototypeOf(sparse.slice(), Object.assign(Object.create(Array.prototype), { 0: 1 })) as [number, number];
  const pointRefusals = [sparse, inherited, [Infinity, 1] as const].map((point) =>
    codes(refusals(() => artDistance(mask, point))),
  );
  const unrepresentable = codes(refusals(() => trunkLineOf([-1e308, 1], [1e308, 1])));
  say('PR1856_JOINT_GEOMETRY_REFUSES_BAD_POINTS_AND_UNREPRESENTABLE_LINES',
    pointRefusals.every((code) => code === 'PROPOSE_JOINT_POINT art distance point') &&
      unrepresentable === 'PROPOSE_JOINT_TRUNK_LINE trunk from neck [-1e+308, 1] to hip [1e+308, 1]' &&
      artDistance(mask, [3, 1]) === 2 && emptyDistance === Infinity &&
      trunkLineOf([1, 1], [1, 1]) === null &&
      JSON.stringify(trunkLineOf([1, 1], [1, 2])) === '{"u":[0,1],"v":[1,0]}',
    `refusals: ${pointRefusals.join(' | ')} | ${unrepresentable}; empty mask distance: ${emptyDistance}`,
    'an empty mask and coincident trunk endpoints keep their sentinels; invalid points and a line whose length overflows do not masquerade as geometry');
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

export { runWristSnapCases, runFigureLayerCases };
