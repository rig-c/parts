import { join } from 'node:path';
import { POSES } from '../../fixtures/poses.ts';
import { type BoneEntry, parseConfig, type Point, type Segment } from '../../src/config.ts';
import { type RigJoints } from '../../src/keypoints.ts';
import {
  basisLines, checkProposal, lint, lintLine, PartSet, type Proposal, propose, serializeProposal,
} from '../../src/propose.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';
import { poseDir, limbText } from './propose-fixtures.ts';
import { runWristSnapCases, runFigureLayerCases } from './propose-layers.ts';
import { runLegChainCases, runTrunkSegmentCases, runHeadFrameCases, runFringeFrameCases } from './propose-frames.ts';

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

  const lintBones: BoneEntry[] = [
    { name: 'head', parent: 'root', at: [100, 84] },
    { chain: 'hairback_r1_', parent: 'head', points: [[90, 60]], tip: [90, 80] },
  ];
  const face = Ps.headFirst('face')[0];
  const backHair = { ...face, name: 'constructor', from: 'head:back hair' };
  const hairImage = Ps.images.get(face.name);
  if (hairImage === undefined) throw new Error('standing fixture has no face image');
  const hairParts = new PartSet(
    { ...Ps.manifest, parts: [face, backHair] },
    new Map([[face.name, hairImage], [backHair.name, hairImage]]),
  );
  const mesh = { segments: ['hairback_r1_'], grid: 5, r: 4 };
  const withoutHairMesh = lint(hairParts, { bones: lintBones, meshes: {} });
  const withHairMesh = lint(hairParts, { bones: lintBones, meshes: { constructor: mesh } });
  const readsHair = (result: ReturnType<typeof lint>): boolean =>
    result.coverage.some((record) => record.read.includes("off-art on mesh 'constructor'"));
  say('PR1856_LINT_BACK_HAIR_USES_ONLY_DECLARED_MESH_KEYS',
    !readsHair(withoutHairMesh) && readsHair(withHairMesh) && withoutHairMesh.unknownMeshes.length === 0,
    `mesh absent: ${readsHair(withoutHairMesh)}; mesh declared: ${readsHair(withHairMesh)}`,
    'a part named constructor has a mesh only when the spec declares its own constructor key');

  const sparsePoints = new Array<Point>(1);
  const sparseSegments = new Array<Segment>(1);
  const broken = [
    { spec: { bones: [{ chain: 'bad', parent: 'root', points: sparsePoints, tip: [2, 2] } as BoneEntry], meshes: {} },
      expected: 'PROPOSE_LINT_SLOT bones[0].points[0]' },
    { spec: { bones: [{ name: 'hip', parent: 'root', at: [0, NaN] } as BoneEntry], meshes: {} },
      expected: 'PROPOSE_LINT_POINT bones[0].at' },
    { spec: { bones: [...lintBones, { name: 'hairback_r1_0', parent: 'head', at: [90, 60] } as BoneEntry], meshes: {} },
      expected: 'PROPOSE_LINT_BONE_UNIQUE bones[2].name' },
    { spec: { bones: lintBones, meshes: { [face.name]: JSON.parse('null') } },
      expected: `PROPOSE_LINT_SLOT meshes[${JSON.stringify(face.name)}]` },
    { spec: { bones: lintBones, meshes: { [face.name]: { ...mesh, segments: sparseSegments } } },
      expected: `PROPOSE_LINT_SLOT meshes[${JSON.stringify(face.name)}].segments[0]` },
  ];
  const geometryRefusals = broken.map(({ spec }) => codes(refusals(() => lint(hairParts, spec))));
  const missingMesh = lint(hairParts, { bones: lintBones, meshes: { absent: mesh } });
  say('PR1856_LINT_REFUSES_AMBIGUOUS_BONE_AND_MESH_GEOMETRY',
    geometryRefusals.every((code, i) => code === broken[i].expected) && readsHair(withHairMesh) &&
      missingMesh.unknownMeshes.join() === 'absent',
    `${geometryRefusals.join(' | ')}; missing part: ${missingMesh.unknownMeshes.join()}`,
    'an absent mesh part is reported, while malformed coordinates, undeclared slots and a second declaration of the same expanded bone cannot produce a coverage result');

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

export { runKeypointPoseCases };
