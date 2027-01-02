/** Own-key, sparse-array, and boundary config controls (CF1765–CF1843, CF1897). */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import {
  configFileReferences,
  loadConfig,
  loadEarlyConfig,
  parseConfig,
  parseEarlyConfig,
  parseProposalSections,
} from '../../src/config.ts';
import { Check, type Json } from '../../src/config-check.ts';
import { poseBesideFile, readControlPose } from '../../src/config-files.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import { type Temp, type Refusals, type Codes, type FixtureGeneration } from './config-shared.ts';

type ConfigSay = (name: string, ok: boolean, detail: string, why: string) => void;

export function runOwnKeyAndSparseConfigControls(say: ConfigSay, temp: Temp, refusals: Refusals, codes: Codes, fixtureGeneration: FixtureGeneration): void {
  {
    const raw = minimalConfig();
    const { plan } = raw.assemble as { plan: unknown[] };
    const valid = parseConfig(raw).key;
    const tail = plan.length++;
    const sparse = refusals(() => parseConfig(raw));
    plan.length = tail;
    Object.setPrototypeOf(plan, [plan[0]]);
    delete plan[0];
    const inherited = refusals(() => parseConfig(raw));
    const missing = (error: typeof sparse, index: number) => error?.problems.some(p =>
      p.code === 'CONFIG_FIELD_PRESENT' && p.object === `config.assemble.plan[${index}]`);
    say('CF1843_PLAN_ENTRIES_ARE_OWN_AND_DENSE',
      valid === raw.key && !!missing(sparse, tail) && !!missing(inherited, 0),
      `tail ${codes(sparse)}, inherited ${codes(inherited)}`,
      'a missing last entry has no dependent part to expose it, and inherited entries disappear when copied by own keys');
  }
  {
    const raw = minimalConfig();
    const bones = raw.bones as Record<string, unknown>[];
    const recipe = { links: 2, wind: [0, 1], gravity: [0, 1] };
    const cloth = { 'back hair': recipe };
    const inherited = Object.assign(Object.create({ bottomwear: { ...recipe, chains: 1 } }), cloth);
    const wind = { 'back hair': { ...recipe, wind: new Array<number>(2) } };
    const clothCodes = [inherited, wind].map(value => codes(refusals(() => parseConfig({ ...raw, cloth: value }))));
    say('CF1831_CLOTH_ENTRIES', parseConfig({ ...raw, cloth }).key === raw.key &&
      clothCodes[0] === 'CONFIG_FIELD_PRESENT config.cloth."bottomwear"' &&
      clothCodes[1] === 'CONFIG_FIELD_TYPE config.cloth."back hair".wind',
      clothCodes.join('; '), 'only declared recipes and dense response pairs survive serialization');
    const sparse = [...bones];
    sparse.length++;
    const point = new Array<number>(2);
    const chain = new Array<unknown>(2);
    chain[0] = [28, 40];
    const read = (entries: unknown[]) => codes(refusals(() => parseConfig({ ...raw, bones: entries })));
    const results = [
      read(sparse),
      read([{ ...bones[0], at: point }, ...bones.slice(1)]),
      read([...bones.slice(0, 3), { ...bones[3], points: chain }]),
    ];
    say('CF1831_BONE_ENTRIES', parseConfig(raw).key === raw.key &&
      results[0] === 'CONFIG_FIELD_PRESENT config.bones[4]' &&
      results[1] === 'CONFIG_FIELD_TYPE config.bones[0].at' &&
      results[2].startsWith('CONFIG_FIELD_PRESENT config.bones[3].points[1]'),
      results.join('; '), 'a declared bone, coordinate or link cannot disappear during iteration');
  }
  {
    const clean = minimalConfig();
    const motion = clean.motion as Record<string, unknown>;
    const holes = new Array<unknown>(1);
    const tracks = refusals(() => parseConfig({ ...clean, motion: { ...motion, tracks: holes } }));
    const stops = refusals(() => parseConfig({ ...clean, stops: holes }));
    say(
      'CF1815_MOTION_ENTRIES_ARE_PRESENT',
      parseConfig(clean).key === clean.key && codes(tracks) === 'CONFIG_FIELD_PRESENT config.motion.tracks[0]' &&
        codes(stops) === 'CONFIG_FIELD_PRESENT config.stops[0]',
      `tracks ${codes(tracks)}, stops ${codes(stops)}`,
      'a hole in a declared list must not disappear during iteration',
    );
  }
  {
    const clean = minimalConfig();
    const motion = clean.motion as { tracks: { amps?: number[] }[]; blink: { eyes: string[]; brows: string[] } };
    const inherited = motion.tracks.slice();
    Object.setPrototypeOf(inherited, [inherited[0]]);
    delete inherited[0];
    const proto = refusals(() => parseConfig({ ...clean, motion: { ...motion, tracks: inherited } }));
    const stop = { chain: 'hem', against: 'hip', at: [0, 0], inward: 0, outward: 1, links: ['hem0'] };
    const valid = parseConfig({ ...clean, stops: [stop] });
    delete stop.links[0];
    delete motion.tracks[1].amps?.[0];
    delete motion.blink.eyes[0];
    delete motion.blink.brows[0];
    const nested = refusals(() => parseConfig({ ...clean, stops: [stop] }));
    const paths = ['motion.tracks[1].amps[0]', 'motion.blink.eyes[0]', 'motion.blink.brows[0]', 'stops[0].links[0]'];
    say(
      'CF1815_NESTED_MOTION_ENTRIES_ARE_OWN',
      valid.key === clean.key && codes(proto) === 'CONFIG_FIELD_PRESENT config.motion.tracks[0]' &&
        codes(nested) === paths.map(path => 'CONFIG_FIELD_PRESENT config.' + path).join('; '),
      `inherited ${codes(proto)}, nested ${codes(nested)}`,
      'the length of a group or chain cannot establish the presence of its members',
    );
  }
  const duplicateDir = temp('config-duplicate');
  try {
    const file = join(duplicateDir, 'config.json');
    const clean = minimalConfig();
    const text = JSON.stringify(clean);
    writeFileSync(file, text);
    const loaded = loadConfig(file);
    writeFileSync(file, '{"k\\u0065y":"discarded",' + text.slice(1));
    const duplicate = refusals(() => loadConfig(file));
    say(
      'CF1793_CONFIG_FILE_KEYS_ARE_UNIQUE_AFTER_DECODING',
      loaded.key === clean.key && codes(duplicate) === 'CONFIG_KEY_UNIQUE config' &&
        duplicate?.problems[0].detail.includes('"key" 2 times') === true,
      `single key ${loaded.key}, escaped duplicate ${codes(duplicate)}`,
      'a conflicting first key would disappear before validation if only the parsed object were read',
    );
  } finally { rmSync(duplicateDir, { recursive: true, force: true }); }
  {
    const own = minimalConfig();
    const inherited = Object.create({ key: own.key });
    Object.assign(inherited, own);
    delete inherited.key;
    const missing = refusals(() => parseConfig(inherited));
    const inheritedPaint = refusals(() => parseEarlyConfig({ __proto__: { generation: fixtureGeneration() }, key: own.key }, 'paint'));
    const shadow = refusals(() => parseEarlyConfig({ key: own.key, generation: { ...fixtureGeneration(), constructor: {} } }, 'paint'));
    const clean = parseConfig(Object.assign(Object.create(null), own));
    say(
      'CF1765_CONFIG_FIELDS_ARE_OWN_KEYS',
      clean.key === own.key &&
        missing?.problems.some((p) => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'config.key') === true &&
        inheritedPaint?.problems.some((p) => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'config.generation') === true &&
        shadow?.problems.some((p) => p.code === 'CONFIG_KEY_KNOWN' && p.object === 'config.generation.constructor') === true,
        `own key ${clean.key}, inherited key ${codes(missing)}, inherited generation ${codes(inheritedPaint)}, shadowed constructor ${codes(shadow)}`,
        'issue #1765: fields and retired-key advice come from own properties, including on records without a prototype',
    );
  }
}

export function runBoundary1897ConfigControls(say: ConfigSay, temp: Temp, refusals: Refusals, codes: Codes): void {
  // Issue #1897 boundary controls: own-key, sparse-array, and absolute edited-part reference guards.
  {
    const dir1897 = temp('cf1897');
    const poseFile = join(dir1897, 'pose.json');
    const fullPoints = Object.fromEntries(KEYPOINT_NAMES.map((k) => [k, [1, 1]]));
    const readPoseObj = (c: Check, at: string, raw: Json) => c.object(at, raw, ['width', 'height', 'points'], []);
    const proto = Object.prototype as Record<string, unknown>;
    const hadNose = Object.hasOwn(proto, 'nose');
    const prevNose = proto.nose;
    let inheritedRejected = false;
    let sparseLatentNull = false;
    let sparsePointTyped = false;
    try {
      const missingNose = { ...fullPoints };
      delete missingNose.nose;
      writeFileSync(poseFile, JSON.stringify({ width: 64, height: 64, points: missingNose }));
      proto.nose = [1, 1];
      const c1 = new Check();
      readControlPose(c1, poseFile, [64, 64], readPoseObj);
      inheritedRejected = c1.problems.some((p) => p.code === 'CONFIG_POSE_KEYPOINTS' && p.detail.includes('nose'));
    } finally {
      if (hadNose) proto.nose = prevNose;
      else delete proto.nose;
    }
    const sparseLatent: unknown[] = [];
    sparseLatent[1] = 64;
    sparseLatent.length = 2;
    writeFileSync(poseFile, JSON.stringify({ width: 64, height: 64, points: fullPoints }));
    const c2 = new Check();
    // With sparse latent rejected as null, a mismatched 32x32 pose file must NOT trigger CONFIG_POSE_CANVAS.
    writeFileSync(poseFile, JSON.stringify({ width: 32, height: 32, points: fullPoints }));
    poseBesideFile(c2, { control: { skeleton: 'pose.json' }, latent: sparseLatent } as Json, poseFile, readPoseObj);
    sparseLatentNull = !c2.problems.some((p) => p.code === 'CONFIG_POSE_CANVAS');
    const sparsePts = { ...fullPoints } as Record<string, unknown>;
    const holePt: unknown[] = [];
    holePt[1] = 10;
    holePt.length = 2;
    // Inject the sparse hole directly through a mocked object by checking via c.object reader returning the hole.
    const c3 = new Check();
    readControlPose(c3, poseFile, [32, 32], () => ({ width: 32, height: 32, points: { ...sparsePts, nose: holePt } } as unknown as Record<string, Json>));
    sparsePointTyped = c3.problems.some((p) => p.code === 'CONFIG_FIELD_TYPE' && p.object.endsWith('.points.nose'));
    say(
      'CF1897_CONTROL_POSE_OWN_KEYPOINTS_AND_SPARSE_HOLES',
      inheritedRejected && sparseLatentNull && sparsePointTyped,
      `inherited nose rejected=${inheritedRejected}; sparse latent ignored=${sparseLatentNull}; sparse point CONFIG_FIELD_TYPE=${sparsePointTyped}`,
      'issue #1897: readControlPose checks Object.hasOwn for keypoints and rejects sparse holes in latent and point tuples',
    );

    // configFileReferences skips inherited fields and sparse holes, and keeps absolute edited receipt file verbatim.
    const prevAsm = proto.assemble;
    const hadAsm = Object.hasOwn(proto, 'assemble');
    let inheritedSkipped = false;
    try {
      proto.assemble = { occluders: [{ image: 'ghost.png' }], edited_parts: { dir: 'edits', receipts: [{ file: 'r.json' }] } };
      inheritedSkipped = configFileReferences({}).length === 0;
    } finally {
      if (hadAsm) proto.assemble = prevAsm;
      else delete proto.assemble;
    }
    const sparseOcc: unknown[] = [];
    sparseOcc.length = 2;
    sparseOcc[1] = { image: 'real.png' };
    const sparseRec: unknown[] = [];
    sparseRec.length = 2;
    sparseRec[1] = { file: '/abs/receipt.json' };
    const refs = configFileReferences({ assemble: { occluders: sparseOcc, edited_parts: { dir: 'edits', receipts: sparseRec } } });
    const absKept = refs.length === 2 && refs[0].value === 'real.png' && refs[1].value === '/abs/receipt.json';
    say(
      'CF1897_CONFIG_FILE_REFS_OWN_SPARSE_AND_ABSOLUTE',
      inheritedSkipped && absKept,
      `inherited skipped=${inheritedSkipped}; refs=${JSON.stringify(refs.map((r) => [r.at, r.value]))}`,
      'issue #1897: configFileReferences ignores inherited fields and sparse holes and avoids joining absolute receipt paths onto dir',
    );

    // proposal.notes sparse hole fails with CONFIG_FIELD_PRESENT.
    const sparseNotes: unknown[] = [];
    sparseNotes.length = 2;
    sparseNotes[1] = 'ok';
    const notesErr = refusals(() => parseProposalSections({ notes: sparseNotes } as unknown as Record<string, unknown>));
    say(
      'CF1897_PROPOSAL_NOTES_SPARSE_HOLE_REFUSED',
      notesErr !== null && notesErr.problems.some((p) => p.code === 'CONFIG_FIELD_PRESENT' && p.object === 'proposal.notes[0]'),
      `notes err=${codes(notesErr)}`,
      'issue #1897: parseProposalSections uses eachDeclared on notes so sparse holes are refused instead of skipped',
    );

    // Inherited ground/project do not trigger requirements precheck in the assemble door.
    const prevGround = proto.ground;
    const hadGround = Object.hasOwn(proto, 'ground');
    const prevProject = proto.project;
    const hadProject = Object.hasOwn(proto, 'project');
    let noInheritedReq = false;
    try {
      proto.ground = 'busy';
      proto.project = 'visible';
      const err = refusals(() => loadEarlyConfig(join(dir1897, 'missing-none.json'), 'assemble'));
      // Directly exercise parseEarlyConfig without a disk path triggering file read.
      const e2 = refusals(() => parseEarlyConfig({ assemble: {}, requirements: 'missing-reqs.json' }, 'assemble'));
      noInheritedReq = err !== null && (e2 === null || !e2.problems.some((p) => p.code === 'CONFIG_FILE_PRESENT' && p.object === 'config.requirements'));
    } finally {
      if (hadGround) proto.ground = prevGround;
      else delete proto.ground;
      if (hadProject) proto.project = prevProject;
      else delete proto.project;
    }
    say(
      'CF1897_ASSEMBLE_DOOR_OWNS_GROUND_AND_PROJECT',
      noInheritedReq,
      `inherited ground/project did not trigger requirements check=${noInheritedReq}`,
      'issue #1897: assemble door checks Object.hasOwn before reading ground/project for the requirements precheck',
    );
  }
}
