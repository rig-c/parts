import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LYING_PARTS, LYING_RIG, type PoseName, POSES } from '../../fixtures/poses.ts';
import type { ProposeFixturePart, writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import type { KeypointJson } from '../../selftest.ts';
import type { PartsError } from '../../src/errors.ts';
import {
  checkImageSize,
  choosePerson,
  KEYPOINTS_SPACE,
  KEYPOINTS_SPEC,
  loadKeypoints,
  parseKeypoints,
  type RigJoints,
  toRigJoints,
} from '../../src/keypoints.ts';
import {
  basisLines,
  drawLandmarks,
  lint,
  lintLine,
  type Proposal,
  propose,
  type readPartSet as originalReadPartSet,
} from '../../src/propose.ts';
import { newRaster } from '../../src/raster/index.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import { counter, section } from '../support.ts';

type KeypointsSuiteDependencies = {
  ROOT: string;
  codes: (error: PartsError | null) => string;
  jointNoteLines: (proposal: Proposal) => string[];
  poseJoints: (name: PoseName, edit?: (keypoints: KeypointJson) => void) => RigJoints;
  proposalConfig: (parts: readonly ProposeFixturePart[], proposal: Proposal) => Record<string, unknown>;
  readPartSet: typeof originalReadPartSet;
  refusals: (run: () => unknown) => PartsError | null;
  runCli: (args: string[]) => { status: number; out: string };
  temp: (label: string) => string;
  writeProposeFixture: typeof originalWriteProposeFixture;
};

function runKeypointsSuite(
  {
    ROOT,
    codes,
    jointNoteLines,
    poseJoints,
    proposalConfig,
    readPartSet,
    refusals,
    runCli,
    temp,
    writeProposeFixture,
  }: KeypointsSuiteDependencies,
): number {
  section('keypoints: the file, the person, the map and the door');
  const { say, bad } = counter();
  const dir = temp('keypoints');
  try {
    const base = (): KeypointJson => structuredClone(POSES.standing.keypoints) as KeypointJson;
    const parse = (k: unknown): ReturnType<typeof parseKeypoints> => parseKeypoints(k, 'kp.json');
    const f = parse(base());
    const j = f.people[0].joints;
    say(
      'KP01_A_WELL_FORMED_FILE_LOADS_AND_AN_UNLISTED_JOINT_IS_MISSING',
      f.width === 200 &&
        f.height === 300 &&
        f.source === 'hand-written for the rig-parts selftest' &&
        f.people.length === 1 &&
        f.people[0].id === 'a' &&
        Object.keys(j).join(',') === KEYPOINT_NAMES.join(',') &&
        JSON.stringify(j.r_ankle) === '{"state":"missing","at":null,"score":null,"listed":false}' &&
        JSON.stringify(j.r_ear) === '{"state":"missing","at":null,"score":null,"listed":true}' &&
        JSON.stringify(j.l_ear) === '{"state":"occluded","at":null,"score":null,"listed":true}' &&
        JSON.stringify(j.l_elbow) === '{"state":"occluded","at":[170,130],"score":0.4,"listed":true}' &&
        JSON.stringify(j.neck) === '{"state":"observed","at":[100,98],"score":null,"listed":true}',
      `${f.width}x${f.height}, source ${JSON.stringify(f.source)}, person ${f.people[0].id}; r_ankle ${JSON.stringify(j.r_ankle)}; l_elbow ${JSON.stringify(j.l_elbow)}`,
      'every body-18 joint is present after reading, so nothing downstream meets an absent name; a joint the file does not list is missing, said as not listed; an occluded joint keeps its position as the producer\'s estimate and its score as the producer\'s',
    );

    const wrongSpec = refusals(() => parse({ ...base(), spec: 'spine-parts-keypoints/2' }));
    const noSpec = refusals(() => {
      const k = base();
      delete k.spec;
      parse(k);
    });
    say(
      'KP02_THE_SPEC_TAG_IS_REQUIRED_AND_HELD',
      codes(wrongSpec) === 'KEYPOINTS_SPEC_KNOWN kp.json.spec' && codes(noSpec) === 'KEYPOINTS_FIELD_PRESENT kp.json.spec' && wrongSpec?.problems[0].detail === `is "spine-parts-keypoints/2"; "${KEYPOINTS_SPEC}" is required`,
      `spec /2 -> ${codes(wrongSpec)}; no spec -> ${codes(noSpec)}`,
      'the tag says which reading of the file is meant; a file written for another version is refused rather than read as this one',
    );

    const space = refusals(() => parse({ ...base(), space: { units: 'normalised', origin: 'bottom-left', y: 'up', z: 'none' } }));
    say(
      'KP03_ANOTHER_COORDINATE_SPACE_IS_REFUSED_FIELD_BY_FIELD',
      codes(space) === 'KEYPOINTS_KEY_KNOWN kp.json.space.z; KEYPOINTS_SPACE_STATED kp.json.space.units; KEYPOINTS_SPACE_STATED kp.json.space.origin; KEYPOINTS_SPACE_STATED kp.json.space.y' &&
        space?.problems[1].detail.startsWith('is "normalised"; "painting-px" is required') === true &&
        refusals(() => parse({ ...base(), space: { ...KEYPOINTS_SPACE } })) === null,
      `${codes(space)}; ${space?.problems[1].detail ?? ''}`,
      'a pose estimator may write normalised or y-up coordinates; read as painting pixels they would put every joint somewhere plausible and wrong, so the space is stated in the file and anything else is refused by field',
    );

    const types = refusals(() => parse({ ...base(), width: 0, height: 1.5, source: ' ', people: [] }));
    say(
      'KP04_WIDTH_HEIGHT_SOURCE_AND_PEOPLE_ARE_HELD_TO_THEIR_TYPES',
      codes(types) === 'KEYPOINTS_FIELD_TYPE kp.json.width; KEYPOINTS_FIELD_TYPE kp.json.height; KEYPOINTS_FIELD_TYPE kp.json.source; KEYPOINTS_FIELD_TYPE kp.json.people',
      codes(types),
      'the size is a whole pixel count, the source a non-empty statement of what produced the file, and there is at least one person: none of them has a default',
    );

    const unknownJoint = refusals(() => {
      const k = base();
      k.people[0].joints.r_hand = { state: 'observed', at: [1, 1] };
      k.people[0].joints.R_shoulder = { state: 'observed', at: [1, 1] };
      parse(k);
    });
    say(
      'KP05_AN_UNKNOWN_JOINT_NAME_IS_REFUSED_BY_NAME',
      codes(unknownJoint) === 'KEYPOINTS_JOINT_KNOWN kp.json.people[0].joints.r_hand; KEYPOINTS_JOINT_KNOWN kp.json.people[0].joints.R_shoulder' && unknownJoint?.problems[0].detail.includes(KEYPOINT_NAMES.join(', ')) === true,
      codes(unknownJoint),
      'the names are body-18\'s, read from src/skeleton.ts; a name outside them is not mapped to a near one (r_hand is not r_wrist)',
    );

    const outside = refusals(() => {
      const k = base();
      k.people[0].joints.nose = { state: 'observed', at: [201, 10] };
      k.people[0].joints.neck = { state: 'occluded', at: [-1, 0] };
      parse(k);
    });
    const edge = refusals(() => {
      const k = base();
      k.people[0].joints.nose = { state: 'observed', at: [200, 300] };
      k.people[0].joints.neck = { state: 'observed', at: [0, 0] };
      parse(k);
    });
    say(
      'KP06_A_POSITION_OUTSIDE_THE_IMAGE_IS_REFUSED_AND_THE_EDGES_ARE_INSIDE',
      codes(outside) === 'KEYPOINTS_POSITION_INSIDE kp.json.people[0].joints.nose.at; KEYPOINTS_POSITION_INSIDE kp.json.people[0].joints.neck.at' && edge === null,
      `[201, 10] and [-1, 0] -> ${codes(outside)}; [200, 300] and [0, 0] -> ${codes(edge)}`,
      'a joint outside the image it was measured on is a joint on another image; the edges are continuous coordinates of this one, so they are inside',
    );

    const dup = refusals(() => {
      const k = base();
      k.people.push({ id: 'a', joints: {} });
      parse(k);
    });
    say(
      'KP07_A_DUPLICATE_PERSON_ID_IS_REFUSED',
      codes(dup) === 'KEYPOINTS_PERSON_UNIQUE kp.json.people[1].id',
      `${codes(dup)}: ${dup?.problems[0].detail ?? ''}`,
      '--person chooses by id, so two people with one id are a choice nobody can make',
    );

    const states = refusals(() => {
      const k = base();
      k.people[0].joints.nose = { state: 'observed' };
      k.people[0].joints.r_ear = { state: 'missing', at: [1, 1] };
      k.people[0].joints.l_ear = { state: 'visible', at: [1, 1] };
      parse(k);
    });
    say(
      'KP08_EACH_STATE_SAYS_WHAT_IT_IS',
      codes(states).split('; ').sort().join('; ') ===
        ['KEYPOINTS_POSITION_STATED kp.json.people[0].joints.nose.at', 'KEYPOINTS_JOINT_STATE kp.json.people[0].joints.l_ear.state', 'KEYPOINTS_POSITION_STATED kp.json.people[0].joints.r_ear.at'].sort().join('; ') &&
        f.people[0].joints.l_ear.state === 'occluded',
      `observed with no position, missing with one, state "visible" -> ${codes(states)}; occluded with none (the standing file's l_ear) loads`,
      'an observed joint is a position, a missing one has none, and an occluded one may carry the producer\'s estimate; a state outside the three is not mapped to one of them',
    );

    const keys = refusals(() => {
      const k = base() as KeypointJson & { people: Array<Record<string, unknown> & { joints: Record<string, unknown> }> };
      k.format = 'coco';
      k.people[0].name = 'x';
      k.people[0].joints.neck = { state: 'observed', at: [100, 98], confidence: 0.9 };
      parse(k);
    });
    say(
      'KP09_AN_UNKNOWN_KEY_IS_REFUSED_AT_EVERY_LEVEL',
      codes(keys) === 'KEYPOINTS_KEY_KNOWN kp.json.format; KEYPOINTS_KEY_KNOWN kp.json.people[0].name; KEYPOINTS_KEY_KNOWN kp.json.people[0].joints.neck.confidence',
      codes(keys),
      'a key this reader does not know is a value someone meant and nobody reads; "confidence" is not "score", and is refused rather than taken for it',
    );

    const many = refusals(() => parse({ ...base(), spec: 'x', width: -1, source: '', format: 1, people: [{ id: '', joints: { knee: {} } }] }));
    say(
      'KP10_EVERY_PROBLEM_IS_COLLECTED_AND_THROWN_ONCE',
      many !== null && many.problems.length === 6 && new Set(many.problems.map((p) => p.code)).size === 4,
      `one throw, ${many?.problems.length ?? 0} problem(s): ${codes(many)}`,
      'one run names everything wrong with the file, as the config loader does, rather than one problem per attempt',
    );

    const absent = refusals(() => loadKeypoints(join(dir, 'nowhere.json')));
    writeFileSync(join(dir, 'bad.json'), '{"spec": ');
    const notJson = refusals(() => loadKeypoints(join(dir, 'bad.json')));
    say(
      'KP11_THE_FILE_MUST_EXIST_AND_PARSE',
      absent?.problems[0].code === 'KEYPOINTS_FILE_PRESENT' && notJson?.problems[0].code === 'KEYPOINTS_IS_JSON',
      `absent -> ${codes(absent)}; truncated -> ${codes(notJson)}`,
      'a path that names nothing and a file that is not JSON are refused by name before anything is read from them',
    );

    const two = parse({ ...base(), people: [base().people[0], { id: 'b', joints: { neck: { state: 'observed', at: [10, 10] } } }] });
    const unchosen = refusals(() => choosePerson(two, undefined, 'kp.json'));
    const wrongId = refusals(() => choosePerson(two, 'c', 'kp.json'));
    say(
      'KP12_MORE_THAN_ONE_PERSON_NEEDS_PERSON_AND_NOTHING_PICKS_ONE',
      codes(unchosen) === 'KEYPOINTS_PERSON_CHOSEN kp.json' &&
        unchosen?.problems[0].detail.includes('holds 2 people ("a", "b")') === true &&
        codes(wrongId) === 'KEYPOINTS_PERSON_CHOSEN --person c' &&
        choosePerson(two, 'b', 'kp.json').id === 'b' &&
        choosePerson(f, undefined, 'kp.json').id === 'a',
      `two people, no --person -> ${unchosen?.problems[0].detail ?? 'nothing'}; --person c -> ${codes(wrongId)}; --person b -> ${choosePerson(two, 'b', 'kp.json').id}; one person, no --person -> ${choosePerson(f, undefined, 'kp.json').id}`,
      'the largest or the first person is a guess about which figure is the character; the file names the people and the caller names the one',
    );

    const sizeWrong = refusals(() => checkImageSize(f, 300, 200, 'kp.json', 'painting.png'));
    say(
      'KP13_THE_IMAGE_SIZE_IS_HELD_TO_THE_PAINTING',
      codes(sizeWrong) === 'KEYPOINTS_IMAGE_SIZE kp.json width, height' && sizeWrong?.problems[0].detail.startsWith('are 200x300; the painting painting.png is 300x200') === true && refusals(() => checkImageSize(f, 200, 300, 'kp.json', 'painting.png')) === null,
      `200x300 against a 300x200 painting -> ${sizeWrong?.problems[0].detail ?? 'nothing'}; against 200x300 -> nothing`,
      'a keypoint file measured on another size of image (a resized copy, the square See-through input) has its joints elsewhere on this one; it is refused rather than rescaled by a guess',
    );

    // The map is the overlay's: drawLandmarks resizes a 600x400 painting onto the 300x200 rig. A black 2x2 block at painting
    // (450..451, 350..351), centre (451, 351), maps to (225.5, 175.5), in rig pixel (225, 175); that pixel must be the darkest
    // the overlay draws there, clear of every part outline and grid line (x 200 and 250, y 150 and 200).
    const ldir = join(dir, 'lying');
    writeProposeFixture(ldir, LYING_PARTS, LYING_RIG);
    const LP = readPartSet(ldir);
    const big = newRaster(600, 400);
    for (let i = 0; i < 600 * 400; i++) big.data.set([255, 255, 255, 255], i * 4);
    for (const [x, y] of [
      [450, 350],
      [451, 350],
      [450, 351],
      [451, 351],
    ]) big.data.set([0, 0, 0, 255], (y * 600 + x) * 4);
    const overlay = drawLandmarks(LP, big, [], '').full;
    let dark: [number, number] = [-1, -1];
    let least = 999;
    for (let y = 160; y < 190; y++) {
      for (let x = 210; x < 240; x++) {
        const v = overlay.data[(y * 300 + x) * 4];
        if (v < least) {
          least = v;
          dark = [x, y];
        }
      }
    }
    const wide = parse({ ...base(), width: 600, height: 400, people: [{ id: 'a', joints: { neck: { state: 'observed', at: [451, 351] }, nose: { state: 'observed', at: [600, 400] } } }] });
    const rj = toRigJoints(wide, wide.people[0], 300, 200);
    say(
      'KP14_PAINTING_PX_REACH_RIG_PX_BY_THE_OVERLAYS_OWN_MAP',
      JSON.stringify(rj.joints.neck.at) === '[225.5,175.5]' && JSON.stringify(rj.joints.nose.at) === '[300,200]' && dark.join(',') === '225,175' && rj.joints.r_ear.at === null,
      `painting (451, 351) of 600x400 -> rig ${JSON.stringify(rj.joints.neck.at)} on 300x200; (600, 400) -> ${JSON.stringify(rj.joints.nose.at)}; the overlay's darkest pixel near the planted block: ${dark.join(',')} (value ${least})`,
      'the bones are drawn over the painting the overlay resized onto the rig, so a joint must land where the overlay puts the painting pixel it was measured on — one map, x * W/width and y * H/height, not assemble\'s rig_scale, which truncates the canvas',
    );

    // The code, not the doc comment, whose example file names joints as a file would.
    const src = readFileSync(join(ROOT, 'src', 'keypoints.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const literal = new RegExp(`['"](${KEYPOINT_NAMES.join('|')})['"]`);
    const copied = `${src}\nconst NAMES = ['nose', 'neck'];\n`;
    say(
      'KP15_THE_LOADER_IMPORTS_THE_BODY_18_NAMES_RATHER_THAN_COPYING_THEM',
      /import \{[^}]*KEYPOINT_NAMES[^}]*\} from '\.\/skeleton\.ts'/.test(src) && !literal.test(src) && literal.test(copied),
      `src/keypoints.ts imports KEYPOINT_NAMES from ./skeleton.ts: ${/from '\.\/skeleton\.ts'/.test(src)}; a quoted joint name in it: ${literal.exec(src)?.[0] ?? 'none'}; planted copy: ${literal.exec(copied)?.[0] ?? 'NOT SEEN'}`,
      'one vocabulary: the names the generation adapter draws are the names this reader accepts, and a second list would drift from the first in silence',
    );

    // The door. The lying figure: a good file writes the proposal; a file with a joint outside the image, or measured on
    // another size, is refused by name and writes nothing.
    const LY = join(dir, 'door');
    writeProposeFixture(LY, LYING_PARTS, LYING_RIG);
    const good = join(dir, 'lying.json');
    writeFileSync(good, JSON.stringify(POSES.lying.keypoints));
    const off = join(dir, 'off.json');
    const offK = structuredClone(POSES.lying.keypoints) as KeypointJson;
    offK.people[0].joints.r_ankle = { state: 'observed', at: [310, 95] };
    writeFileSync(off, JSON.stringify(offK));
    const sized = join(dir, 'sized.json');
    writeFileSync(sized, JSON.stringify({ ...POSES.lying.keypoints, width: 600, height: 400 }));
    const run = (kp: string, out: string, extra: string[] = []): { status: number; out: string } => runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', join(dir, out), '--keypoints', kp, '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    const ok = run(good, 'ok');
    const offRun = run(off, 'off');
    const sizedRun = run(sized, 'sized');
    const written = (out: string): boolean => existsSync(join(dir, out, 'proposal.json'));
    const okNotes = written('ok') ? (JSON.parse(readFileSync(join(dir, 'ok', 'proposal.json'), 'utf8')) as Proposal).notes : [];
    say(
      'KP16_THE_DOOR_WRITES_ONLY_AFTER_GREEN_AND_REFUSES_BY_NAME',
      ok.status === 0 &&
        okNotes.some((n) => n.startsWith('keypoints: person "a"')) &&
        offRun.status === 1 &&
        /^ {2}FAIL {2}KEYPOINTS_POSITION_INSIDE: .*joints\.r_ankle\.at — is \[310, 95\]; a point inside the 300x200 image is required/m.test(offRun.out) &&
        !written('off') &&
        sizedRun.status === 1 &&
        sizedRun.out.includes('KEYPOINTS_IMAGE_SIZE') &&
        !written('sized'),
      `good file: exit ${ok.status}, proposal.json ${written('ok') ? 'written' : 'NOT written'}; r_ankle at [310, 95]: exit ${offRun.status}, ${(offRun.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}, proposal.json ${written('off') ? 'WRITTEN' : 'not written'}; 600x400: exit ${sizedRun.status}, proposal.json ${written('sized') ? 'WRITTEN' : 'not written'}`,
      'emit only after green: a proposal from a file that was refused is not on disk to be pasted',
    );

    const twoFile = join(dir, 'two.json');
    writeFileSync(twoFile, JSON.stringify({ ...POSES.lying.keypoints, people: [...(POSES.lying.keypoints.people as unknown[]), { id: 'b', joints: {} }] }));
    const noPerson = run(twoFile, 'two');
    const personB = run(twoFile, 'two-b', ['--person', 'b']);
    const bNotes = existsSync(join(dir, 'two-b', 'proposal.json')) ? (JSON.parse(readFileSync(join(dir, 'two-b', 'proposal.json'), 'utf8')) as Proposal).notes : [];
    say(
      'KP17_AT_THE_DOOR_TWO_PEOPLE_NEED_PERSON',
      noPerson.status === 1 && noPerson.out.includes('KEYPOINTS_PERSON_CHOSEN') && noPerson.out.includes('("a", "b")') && !written('two') && personB.status === 0 && bNotes.some((n) => n.startsWith('keypoints: person "b"')) && bNotes.some((n) => n.startsWith('neck missing (not listed): the rule')),
      `no --person: exit ${noPerson.status}, ${(noPerson.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}; --person b: exit ${personB.status}, every joint of b missing, so every bone is the rule's: ${bNotes.find((n) => n.startsWith('neck')) ?? 'no neck note'}`,
      'the door holds the same rule as the reader: a choice between people is the caller\'s, and a person with no joints is a proposal from the rules, said joint by joint',
    );

    // --from-config with keypoints lints the CONFIG by the joints: today's lying proposal (no keypoints) pasted as a config
    // gets, besides its ten off-art lines, two torso lines (its chest at 98/88 = 1.11 of the way, its hip at the same 1.11)
    // and four chain lines: sleeve_r's links and tip all at x 40, -35 px along r_shoulder (75,67) -> r_wrist (145,67), and
    // sleeve_l's tip at x 110, 35 px, behind its link 2 at x 137, 62 px. Without --keypoints the same config prints the
    // eleven lines of PR58.
    const rule = propose(readPartSet(LY), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const cfgPath = join(dir, 'lying-rule.json');
    writeFileSync(cfgPath, JSON.stringify(proposalConfig(LYING_PARTS, rule)));
    const fromCfg = runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', join(dir, 'fc'), '--from-config', cfgPath, '--keypoints', good]);
    const fromCfgPlain = runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', join(dir, 'fc2'), '--from-config', cfgPath]);
    const lintOut = fromCfg.out.split('\n').filter((l) => l.startsWith('LINT ') && !l.includes('off the art'));
    const wantFc = [
      'LINT chest at [160, 106] is not between the neck joint [62.0, 100.0] and the midpoint of the hip joints [150.0, 100.0]: it falls at 1.11 of the way from one to the other, and strictly between 0 and 1 is required',
      'LINT hip at [160, 87] is not past chest at [160, 106] on the way from the neck joint to the hip joints (hip at 1.11, chest at 1.11 of the way): breathing and the skirt hang from the wrong end of the torso',
      'LINT sleeve_r1 at [40, 117] does not advance from r_shoulder toward r_wrist: it falls -35.0 px along that line and sleeve_r0 -35.0 px, and each must fall further than the one before',
      'LINT sleeve_r2 at [40, 128] does not advance from r_shoulder toward r_wrist: it falls -35.0 px along that line and sleeve_r1 -35.0 px, and each must fall further than the one before',
      'LINT sleeve_r tip at [40, 136] does not advance from r_shoulder toward r_wrist: it falls -35.0 px along that line and sleeve_r2 -35.0 px, and each must fall further than the one before',
      'LINT sleeve_l tip at [110, 136] does not advance from l_shoulder toward l_wrist: it falls 35.0 px along that line and sleeve_l2 62.0 px, and each must fall further than the one before',
    ];
    say(
      'KP18_FROM_CONFIG_WITH_KEYPOINTS_LINTS_THE_CONFIG_BY_THE_JOINTS',
      fromCfg.status === 1 &&
        lintOut.join('|') === wantFc.join('|') &&
        fromCfg.out.includes('16 LINT line(s) over 3 mesh(es) and the hip') &&
        fromCfg.out.split('\n')[1]?.startsWith('lint rule set: joints') === true &&
        fromCfgPlain.out.includes('11 LINT line(s) over 3 mesh(es) and the hip') &&
        !fromCfgPlain.out.includes('lint rule set'),
      `with --keypoints: exit ${fromCfg.status}, ${lintOut.length} joint line(s)${lintOut.join('|') === wantFc.join('|') ? ', each as derived' : `: ${lintOut.join(' | ')}`}; ${(fromCfg.out.split('\n').find((l) => / LINT line\(s\) /.test(l)) ?? '').trim()}; without: ${(fromCfgPlain.out.split('\n').find((l) => / LINT line\(s\) /.test(l)) ?? '').trim()}`,
      'a corrected config is linted by the same joints the proposal was made from, so a correction that put the hip back at the top of the screen is caught; the screen rule sees one torso fault in the card\'s figure, the joints see the chest outside the torso and both sleeves running the wrong way',
    );

    const scored = jointNoteLines(propose(readPartSet(LY), poseJoints('lying'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'KP19_A_SCORE_IS_RECORDED_AS_THE_PRODUCERS_AND_NO_CONFIDENCE_IS_COMPUTED',
      scored.length > 0 &&
        scored.every((n) => !n.includes('score')) &&
        jointNoteLines(propose(readPartSet(LY), poseJoints('lying', (k) => (k.people[0].joints.nose = { state: 'observed', at: [35, 95], score: 0.25 })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })).some((n) => n.includes("nose observed at [35.0, 95.0] (score 0.25, the producer's)")) &&
        !/confidence|Math\.(exp|log)\b/.test(readFileSync(join(ROOT, 'src', 'keypoints.ts'), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '')),
      `the lying file carries no score: ${scored.filter((n) => n.includes('score')).length} note(s) mention one; a nose with score 0.25 is printed as the producer's; src/keypoints.ts code computes no confidence`,
      'a score is the producer\'s statement about its own joint; this package records it beside the joint and neither computes one nor applies a bar to it',
    );

    // Two joints at one point declare no line (review of #75): the lying proposal, linted with its neck joint moved onto the
    // hips' midpoint (150, 100), and one pixel short of it (149, 100). On the point the torso is not read: the screen rules
    // run (hip y 100 is not larger than chest y 100). One pixel off it is read: v = (1, 0), so the chest at x 106 falls at
    // (106 - 149) / 1 = -43 of the way, a finite figure. Through the CLI the coincident file prints no NaN anywhere.
    const LP2 = readPartSet(LY);
    const lyKp = propose(LP2, poseJoints('lying'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const neckAt = (x: number): RigJoints => poseJoints('lying', (k) => (k.people[0].joints.neck = { state: 'observed', at: [x, 100] }));
    const onTorso = lint(LP2, lyKp, neckAt(150));
    const offTorso = lint(LP2, lyKp, neckAt(149));
    const torsoOut = (r: typeof onTorso): string[] => [...basisLines(r.basis as NonNullable<typeof r.basis>), ...r.findings.map(lintLine)];
    const coincident = join(dir, 'coincident.json');
    const coK = structuredClone(POSES.lying.keypoints) as KeypointJson;
    coK.people[0].joints.neck = { state: 'observed', at: [150, 100] };
    writeFileSync(coincident, JSON.stringify(coK));
    const kpCfg = join(dir, 'lying-kp.json');
    writeFileSync(kpCfg, JSON.stringify(proposalConfig(LYING_PARTS, lyKp)));
    const coCli = runCli(['propose', '--parts', LY, '--source', join(LY, 'painting.png'), '--out', join(dir, 'co'), '--from-config', kpCfg, '--keypoints', coincident]);
    say(
      'KP20_A_NECK_ON_THE_HIPS_MIDPOINT_DECLARES_NO_TORSO_LINE_AND_ONE_PIXEL_OFF_IT_DOES',
      onTorso.basis?.torso.read === false &&
        torsoOut(onTorso)[0] === 'lint rule set: screen — the torso joints do not declare a line (neck and the midpoint of r_hip and l_hip are one point, [150.0, 100.0], so they declare no line), so the hip is read by screen y as without keypoints; the off-art check is unchanged' &&
        onTorso.findings.map(lintLine).join('|') === 'LINT hip at [150, 100] is not below chest at [106, 100]: the hip must have the larger y, or breathing and the skirt hang from the shoulders' &&
        offTorso.basis?.torso.read === true &&
        offTorso.findings.map(lintLine).join('|') === 'LINT chest at [106, 100] is not between the neck joint [149.0, 100.0] and the midpoint of the hip joints [150.0, 100.0]: it falls at -43.00 of the way from one to the other, and strictly between 0 and 1 is required' &&
        ![...torsoOut(onTorso), ...torsoOut(offTorso)].some((l) => l.includes('NaN')) &&
        coCli.status === 1 &&
        !coCli.out.includes('NaN') &&
        coCli.out.includes('(neck and the midpoint of r_hip and l_hip are one point, [150.0, 100.0], so they declare no line)'),
      `on the point: ${torsoOut(onTorso).join(' | ')}; one pixel off: ${offTorso.findings.map(lintLine).join(' | ')}; CLI on the point: exit ${coCli.status}, NaN ${coCli.out.includes('NaN') ? 'PRINTED' : 'nowhere'}`,
      'a share of the way along a line of length zero divides by zero; the torso the joints do not declare is not read, said with both joints and the point, and the screen rules run as they do for any undeclared torso — while a line one pixel long is still a line and is read',
    );

    // The same for a chain: r_wrist on r_shoulder (75, 67) declares no line, so sleeve_r is not read and a link planted
    // behind the shoulder at [60, 67] goes unflagged — said in the basis; r_wrist one pixel on at (76, 67) reads it, and the
    // planted link falls -15.0 px along (1, 0), behind link 0 at 0.0.
    const wristAt = (x: number): RigJoints => poseJoints('lying', (k) => (k.people[0].joints.r_wrist = { state: 'observed', at: [x, 67] }));
    const backBones = lyKp.bones.map((b) => ('chain' in b && b.chain === 'sleeve_r' ? { ...b, points: [b.points[0], [60, 67] as [number, number]] } : b));
    const onChain = lint(LP2, { bones: backBones, meshes: lyKp.meshes }, wristAt(75));
    const offChain = lint(LP2, { bones: backBones, meshes: lyKp.meshes }, wristAt(76));
    const offClean = lint(LP2, lyKp, wristAt(76));
    const chainLine = (r: typeof onChain): string => basisLines(r.basis as NonNullable<typeof r.basis>).find((l) => l.startsWith('lint chain sleeve_r:')) ?? 'none';
    say(
      'KP21_A_WRIST_ON_ITS_SHOULDER_DECLARES_NO_CHAIN_LINE_AND_ONE_PIXEL_OFF_IT_DOES',
      chainLine(onChain) === 'lint chain sleeve_r: not read against the joints (r_shoulder and r_wrist are one point, [75.0, 67.0], so they declare no line)' &&
        onChain.findings.filter((f) => f.kind === 'chain-not-advancing').length === 0 &&
        chainLine(offChain) === 'lint chain sleeve_r: each link and the tip must advance from r_shoulder [75.0, 67.0] toward r_wrist [76.0, 67.0]' &&
        offChain.findings.filter((f) => f.kind === 'chain-not-advancing').map(lintLine).join('|') === 'LINT sleeve_r1 at [60, 67] does not advance from r_shoulder toward r_wrist: it falls -15.0 px along that line and sleeve_r0 0.0 px, and each must fall further than the one before' &&
        offClean.findings.length === 0 &&
        ![...torsoOut(onChain), ...torsoOut(offChain)].some((l) => l.includes('NaN')),
      `on the point: ${chainLine(onChain)}, ${onChain.findings.filter((f) => f.kind === 'chain-not-advancing').length} chain line(s); one pixel off: ${chainLine(offChain)}; ${offChain.findings.filter((f) => f.kind === 'chain-not-advancing').map(lintLine).join(' | ')}; the clean proposal against it: ${offClean.findings.length} line(s)`,
      'every projection onto a line of length zero is NaN, and NaN <= NaN is false, so a chain read against it would pass in silence; it is not read, the basis says why naming both joints and the point, and one pixel apart is a direction and is read',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runKeypointsSuite };
