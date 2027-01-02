import { spawnSync } from 'node:child_process';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { RIG_BONE_INHERIT } from '@rig-c/core/rig';
import { ARTIST_SIDE, artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import { limbConfig } from '../../fixtures/assemble_fixture.ts';
import { blankRigcRunClock, RIGC_RENDER_RUN_FILE } from '../../fixtures/rigc_run_clock.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { runHiddenExtentConfigChecks } from '../../fixtures/hidden_extent.ts';
import { type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import { type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { DEFAULT_PAGE_EDGES, rigcRunnerAt } from '../../src/check.ts';
import { spawnRigc, suiteRigc } from '../../selftest.ts';
import {
  CONFIG_SECTIONS, type ConfigSection, configFileReferences, loadConfig, loadConfigAndAnimations,
  loadEarlyConfig, parseConfig, parseEarlyConfig, parseProposalSections, turnMovingPartPair,
} from '../../src/config.ts';
import { Check, type Json } from '../../src/config-check.ts';
import { poseBesideFile, readControlPose } from '../../src/config-files.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import { checkFaceAnimationBand } from '../../src/config-turn.ts';
import { PartsError } from '../../src/errors.ts';
import { type readPartSet as originalReadPartSet } from '../../src/propose.ts';
import { AUTHOR_LABEL_RULE } from '../../src/tags.ts';
import {
  EAR_DEPTH_RANGE, FACE_DEFORM_FRACTIONS, FACE_DEFORM_RANGES, FACE_RATED_PITCH_BAND, FACE_RATED_YAW_BAND,
  applyFaceSurfaceDeform, resolveFaceDeformFractions,
} from '../../src/turn.ts';
import { runEditedReferenceCwdChecks } from '../../tools/check_edited_parts.ts';
import { runExplicitMeshChecks } from '../../tools/check_explicitmesh.ts';
import { runCheckFileReferenceChecks } from '../../tools/check_file_references.ts';
import { runGroundConfigChecks } from '../../tools/check_ground.ts';
import { runProjectConfigChecks } from '../../tools/check_project_config.ts';
import { runRevisionChainChecks } from '../../tools/check_revision_chain.ts';
import { runSeamConfigChecks } from '../../tools/check_seam_config.ts';
import { runSetAnchorChecks } from '../../tools/check_set_anchor.ts';
import { counter, section } from '../support.ts';
import {
  type Temp, type Refusals, type Codes, type FixtureGeneration, type RunCli, type ProposalConfig, build,
} from './config-shared.ts';
import {
  runRequirementsConfigControls, runBustConfigControls, runArmSplitConfigControls,
  runProposedRigScaleConfigControls, runStopConfigControls, runSkirtPartConfigControls,
  runClothConfigControls, runRecordConfigCases,
} from './config-sections.ts';
import { runConstraintConfigCases } from './config-constraints.ts';
import { runBlinkConfigCases, runAnimationsFromDocControls } from './config-motion.ts';

function runConfigSuite(
  ROOT: string,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  fixtureGeneration: FixtureGeneration,
  sampleScratchConfig: (file: string, destinationDir?: string) => Record<string, unknown>,
  runCli: RunCli,
  writeRigFixture: typeof originalWriteRigFixture,
  writeProposeFixture: typeof originalWriteProposeFixture,
  readPartSet: typeof originalReadPartSet,
  proposalConfig: ProposalConfig,
): number {
  section('config: the character config loader');
  const { say, bad } = counter();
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
  runHiddenExtentConfigChecks((name, ok, detail) => say(name, ok, detail, 'issue #1047: declared original-source enclosed material'));
  const scopedCutConfig = (name: string) => {
    const base = minimalConfig();
    return {
      ...base,
      seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [0, 0, 32, 32] },
      assemble: {
        ...(base.assemble as object),
        cuts: [{ from: 'robe', into: 'sleeve', polygon: [[4, 4], [12, 4], [12, 20]], draw: 'front', overlap: 0 }],
        yield_refused: [name],
      },
      limbs: { arm: { segments: [
        { part: 'upper', from: 'sleeve', bone: 'chest' },
        { part: 'lower', from: 'sleeve', bone: 'head', joint: 'elbow' },
      ] } },
      regions: { ...(base.regions as object), upper: 'chest', lower: 'head' },
    };
  };
  const scopedCutDoors = [parseConfig, (raw: unknown) => parseEarlyConfig(raw, 'assemble')];
  const scopedCutReads = scopedCutDoors.map(load => ({
    consumed: refusals(() => load(scopedCutConfig('sleeve'))),
    final: refusals(() => load(scopedCutConfig('lower'))),
  }));
  say('CF1384_SCOPED_YIELD_REFUSES_A_LIMB_CONSUMED_CUT_AND_ACCEPTS_ITS_SEGMENT',
    scopedCutReads.every(({ consumed, final }) => final === null && consumed?.problems.length === 1 &&
      consumed.problems[0].code === 'CONFIG_NAME_RESOLVES' && consumed.problems[0].object === 'config.assemble.yield_refused[0]' &&
      consumed.problems[0].detail === 'names "sleeve"; config.limbs.arm consumes it; list its final segment parts instead ("upper", "lower")'),
    scopedCutReads.map(({ consumed, final }) => `cut: ${consumed?.problems.map(p => p.detail).join(' | ') ?? 'loads'}; segment: ${codes(final)}`).join(' / '),
    'limb segments replace the consumed cut in final part order, so both config doors resolve only the segment names');
  {
    const mkCoverCfg = (cover: unknown, regionBone = 'collar', hairRole: unknown = 'surface') => {
      const base = minimalConfig();
      return {
        ...base,
        bones: [
          ...(base.bones as object[]),
          { name: 'collar', parent: 'head', at: [32, 16], inherit: 'onlyTranslation' },
        ],
        meshes: {
          ...(base.meshes as object),
          robe: {
            r: 4,
            segments: [['chest', [32, 30], [32, 20]]],
            contour: {
              tolerance: 0,
              margin: 0,
              spacing: 4,
              regions: [{ name: 'collar', shape: 'circle', cx: 32, cy: 16, r: 4, spacing: 2, band: 4, bone: regionBone, ...(cover === undefined ? {} : { cover }) }],
            },
          },
        },
        turn: {
          pivot: 20,
          roles: { face: 'surface', hair_back: hairRole },
          body: { pivot: 24, roles: { robe: 'surface' } },
        },
      };
    };
    const ok1548 = refusals(() => parseConfig(mkCoverCfg('hair_back')));
    const empty1548 = refusals(() => parseConfig(mkCoverCfg('')));
    const badPart1548 = refusals(() => parseConfig(mkCoverCfg('ghost')));
    const badRole1548 = refusals(() => parseConfig(mkCoverCfg('hair_back', 'collar', 'unit')));
    const ownGroup1548 = refusals(() => parseConfig(mkCoverCfg('hair_back', 'chest')));
    say(
      'CF1548_CONTOUR_REGION_COVER_CHECKS_NONEMPTY_STRING_AND_OTHER_GROUP_SURFACE_ROLE',
      ok1548 === null &&
        empty1548?.problems.length === 1 && empty1548.problems[0].code === 'CONFIG_FIELD_TYPE' && empty1548.problems[0].object === 'config.meshes.robe.contour.regions[0].cover' &&
        badPart1548?.problems.length === 1 && badPart1548.problems[0].code === 'CONFIG_TURN_BAND_COVER' && badPart1548.problems[0].detail.includes('"ghost"') &&
        badRole1548?.problems.length === 1 && badRole1548.problems[0].code === 'CONFIG_TURN_BAND_COVER' && badRole1548.problems[0].detail.includes('"unit"') &&
        ownGroup1548?.problems.length === 1 && ownGroup1548.problems[0].code === 'CONFIG_TURN_BAND_COVER' && ownGroup1548.problems[0].detail.includes('"chest"'),
      `valid=${codes(ok1548)}; empty=${codes(empty1548)}; ghost=${codes(badPart1548)}; unit=${codes(badRole1548)}; ownGroup=${codes(ownGroup1548)}`,
      'issue #1548: contour.regions[].cover accepts an other-group 2.5D turn surface and refuses empty/non-string values, undeclared or non-surface parts, and same-group region bones',
    );
  }
  const seamDir = temp('seam-config-905');
  try { runSeamConfigChecks(seamDir, (name, ok, detail) => say(name, ok, detail, 'issue #905: CLI > config > unchanged default, with real readers and CLI controls')); }
  finally { rmSync(seamDir, { recursive: true, force: true }); }
  const projectDir = temp('project-config-953');
  try { runProjectConfigChecks(projectDir, (name, ok, detail) => say(name, ok, detail, 'issue #953: CLI > config > unchanged default for the projection rule, with real readers and CLI controls')); }
  finally { rmSync(projectDir, { recursive: true, force: true }); }
  const groundDir = temp('ground-config-996');
  try { runGroundConfigChecks(groundDir, (name, ok, detail) => say(name, ok, detail, 'issue #996: assemble.ground through the real readers; the ground WARN through the real CLI, fired and silent; declared plain is the absent bytes')); }
  finally { rmSync(groundDir, { recursive: true, force: true }); }

  const explicitDir = temp('explicit-658');
  try { runExplicitMeshChecks(explicitDir, (name, ok, detail) => say(name, ok, detail, 'issue #658: guarded accepted payload transfer, not regeneration')); }
  finally { rmSync(explicitDir, { recursive: true, force: true }); }
  runSetAnchorChecks((name, ok, detail) => say(name, ok, detail, 'issue #543: explicit keypoint-to-bone registration, no painting transform'));
  const lineageDir = temp('revision-chain-698');
  try { runRevisionChainChecks(lineageDir, (name, ok, detail) => say(name, ok, detail, 'issue #531: recoverable deterministic parent metadata and truthful output rows; full command acceptance is separate')); }
  finally { rmSync(lineageDir, { recursive: true, force: true }); }
  const files1134 = temp('config-files-1134');
  try {
    const generation = { ...fixtureGeneration(), control: { skeleton: 'missing-pose.json', strength: 0.8, end_percent: 0.7 } };
    const raw: Record<string, unknown> = { ...minimalConfig(), requirements: 'missing-req.json', generation };
    (raw.motion as Record<string, unknown>).animations_from = 'missing-motion.json';
    const file = join(files1134, 'config.json');
    writeFileSync(file, JSON.stringify(raw));
    const before = JSON.stringify(raw);
    const refs = configFileReferences(raw);
    const problems = refusals(() => loadConfig(file))?.problems.filter((p) => p.code === 'CONFIG_FILE_PRESENT') ?? [];
    const observed = problems.map((p) => p.object.replace(/^config\./, '')).sort();
    const enumerated = refs.map((r) => r.at).sort();
    const matches = JSON.stringify(observed) === JSON.stringify(enumerated) && refs.length > 0 && refs.every((r) => problems.some((p) => p.object === `config.${r.at}` && p.detail.includes(resolve(files1134, r.value))));
    const untouched = before === JSON.stringify(raw);
    refs.forEach((r) => r.set(resolve(files1134, r.value)));
    const rewritten = configFileReferences(raw).every((r) => r.value === resolve(files1134, r.value));
    generation.control.skeleton = 'stand_sides';
    const builtIn = configFileReferences(raw).every((r) => r.at !== 'generation.control.skeleton');
    writeFileSync(file, JSON.stringify(raw));
    const builtInProblems = refusals(() => loadConfig(file))?.problems ?? [];
    const builtInUnread = !builtInProblems.some((p) => p.object === 'config.generation.control.skeleton');
    say('CF1134_PUBLIC_REFERENCES_EQUAL_REAL_LOADER_FILE_READS', matches && untouched && rewritten && builtIn && builtInUnread,
      `loader ${observed.join(', ')}; export ${enumerated.join(', ')}; unchanged ${untouched}; setters ${rewritten}; built-in excluded ${builtIn && builtInUnread}`,
      'issue #1134: missing-file diagnostics from the production loader independently identify reads; enumeration does not validate or read files');
    const isolated = join(files1134, 'package');
    mkdirSync(isolated);
    cpSync(join(ROOT, 'src'), join(isolated, 'src'), { recursive: true });
    copyFileSync(join(ROOT, 'package.json'), join(isolated, 'package.json'));
    symlinkSync(join(ROOT, 'node_modules'), join(isolated, 'node_modules'), 'dir');
    const source = join(isolated, 'src', 'config.ts');
    const original = readFileSync(source, 'utf8');
    const planted = original.replace('const CONFIG_FILE_FIELDS = {', "const CONFIG_FILE_FIELDS = {\n  planted: { path: ['x-file'], isFile: (_value: string) => true },");
    writeFileSync(source, planted);
    const probe = spawnSync('bun', ['-e', "import { configFileReferences } from './src/config.ts'; console.log(JSON.stringify(configFileReferences({'x-file':'plant.json', note:'ignore.json'}).map(({at,value})=>({at,value}))));"], { cwd: isolated, encoding: 'utf8', timeout: 30000 });
    say('CF1134_TABLE_PLANT_REACHES_PUBLIC_ENTRY_WITHOUT_ANOTHER_EDIT', planted !== original && probe.status === 0 && probe.stdout.trim() === '[{"at":"x-file","value":"plant.json"}]',
      `isolated table-only plant exit ${probe.status}; ${probe.stdout.trim()}; ${probe.stderr.trim()}`,
      'issue #1134: the public entry follows a new loader declaration; unrelated strings remain excluded, and the working source is never mutated');
  } finally { rmSync(files1134, { recursive: true, force: true }); }

  // Issue #1281: enumeration is observational; edited receipt setters keep the relative-only config contract.
  const edited1281 = minimalConfig();
  const assemble1281 = edited1281.assemble as Record<string, unknown>;
  const plan1281 = assemble1281.plan as Array<[string, string, string]>;
  const block1281 = { dir: 'edits', receipts: plan1281.slice(0, 2).map(([part], i) => ({
    part, file: i === 0 ? 'first/deep/one.png' : 'second/two.png', sha256: 'a'.repeat(64), from_sha256: 'b'.repeat(64), editor: 'technical fixture',
  })) };
  assemble1281.edited_parts = block1281;
  const before1281 = JSON.stringify(edited1281);
  const refs1281 = configFileReferences(edited1281);
  const expected1281 = block1281.receipts.map((r, i) => ({ at: `assemble.edited_parts.receipts[${i}].file`, value: `edits/${r.file}` }));
  say('CF1281_TWO_NESTED_RECEIPTS_DECLARE_ONLY_CONFIG_RELATIVE_FILES',
    refs1281.length === 2 && JSON.stringify(refs1281.map(({ at, value }) => ({ at, value }))) === JSON.stringify(expected1281) &&
    JSON.stringify(edited1281) === before1281 && refusals(() => parseConfig(edited1281)) === null,
    JSON.stringify(refs1281.map(({ at, value }) => ({ at, value }))),
    'issue #1281: both receipt paths include the shared dir; enumeration neither declares the directory nor mutates or validates');
  const next1281 = ['elsewhere/deep/one.png', 'another/two.png'];
  refs1281.forEach((ref, i) => ref.set(next1281[i]));
  say('CF1281_RELATIVE_SETTERS_PRESERVE_SHARED_DIR_AND_ROUNDTRIP', block1281.dir === 'edits' &&
    JSON.stringify(configFileReferences(edited1281).map(r => r.value)) === JSON.stringify(next1281) &&
    refusals(() => parseConfig(edited1281)) === null,
    JSON.stringify(block1281), 'issue #1281: independent target folders remain consistent through every setter in one enumeration');
  const absolute1281 = ['/absolute/one.png', String.raw`C:\absolute\one.png`, 'C:/absolute/one.png', String.raw`\rooted\one.png`, String.raw`\\server\share\one.png`];
  const lexical1282: Array<[string, string, string, string]> = [
    ['edits', 'edits/./one.png', 'one.png', 'edits/one.png'],
    ['edits/a', 'edits/b/one.png', '../b/one.png', 'edits/b/one.png'],
    ['edits//nested/./', '.././receipts//unused/../one.png', '../../../receipts/one.png', '../receipts/one.png'],
    ['.', '../one.png', '../one.png', '../one.png'],
    ['../edits', '../one.png', '../one.png', '../one.png'],
    ['../../edits/nested', '../../../one.png', '../../../one.png', '../../../one.png'],
    ['../edits/..', '../../two.png', '../two.png', '../../two.png'],
  ];
  const lexicalResults1282 = lexical1282.map(([dir, target, file, value]) => {
    const raw = JSON.parse(before1281) as Record<string, unknown>;
    const b = (raw.assemble as { edited_parts: typeof block1281 }).edited_parts;
    b.dir = dir;
    configFileReferences(raw)[0].set(target);
    return b.dir === dir && b.receipts[0].file === file && b.receipts[1].file === 'second/two.png' &&
      configFileReferences(raw)[0].value === value && refusals(() => parseConfig(raw)) === null;
  });
  say('CF1282_REPRESENTABLE_POSIX_SEGMENTS_NORMALIZE_WITHOUT_CWD', lexicalResults1282.every(Boolean),
    JSON.stringify({ cases: lexical1282, accepted: lexicalResults1282 }),
    'issue #1282: dots, repeated separators, shared prefixes and leading-parent bases keep dir and the other receipt; expected segments are explicit');
  const prefixRaw1282 = JSON.parse(before1281) as Record<string, unknown>;
  const prefixBlock1282 = (prefixRaw1282.assemble as { edited_parts: typeof block1281 }).edited_parts;
  prefixBlock1282.dir = '../../edits';
  const prefixRefs1282 = configFileReferences(prefixRaw1282);
  const prefixSibling1282 = prefixRefs1282[1].value;
  prefixRefs1282[0].set('../one.png');
  say('CF1282_NONEMPTY_COMMON_PREFIX_PRESERVES_SIBLING_TARGET', prefixBlock1282.dir === '..' &&
    configFileReferences(prefixRaw1282)[0].value === '../one.png' && configFileReferences(prefixRaw1282)[1].value === prefixSibling1282 &&
    refusals(() => parseConfig(prefixRaw1282)) === null, JSON.stringify(prefixBlock1282),
    'issue #1282: rebasing to a nonempty parent prefix preserves the other config-relative target');
  const invalidSiblings1282: unknown[] = [null, 7, '', ' ', ...absolute1281];
  const invalidSiblingResults1282 = invalidSiblings1282.map(file => {
    const raw = JSON.parse(before1281) as Record<string, unknown>;
    const b = (raw.assemble as { edited_parts: typeof block1281 }).edited_parts;
    b.dir = '../edits';
    const sibling = b.receipts[1] as unknown as Record<string, unknown>;
    sibling.file = file;
    const before = JSON.stringify(sibling);
    const field = 'config.assemble.edited_parts.receipts[1].file';
    const problems = () => refusals(() => parseConfig(raw))?.problems.filter(p => p.object === field);
    const refusedBefore = problems();
    configFileReferences(raw)[0].set('foo.png');
    return b.dir === '.' && before === JSON.stringify(sibling) && (refusedBefore?.length ?? 0) > 0 &&
      JSON.stringify(problems()) === JSON.stringify(refusedBefore);
  });
  say('CF1282_REBASE_PRESERVES_INVALID_SIBLING_BYTES_AND_REFUSALS', invalidSiblingResults1282.every(Boolean),
    JSON.stringify({ files: invalidSiblings1282, preserved: invalidSiblingResults1282 }),
    'issue #1282: a sibling rebase never repairs absolute, blank, empty or non-string fields');
  const invalidDirs1282 = ['', ' ', ...absolute1281];
  const invalidDirResults1282 = invalidDirs1282.map(dir => {
    const raw = JSON.parse(before1281) as Record<string, unknown>;
    const b = (raw.assemble as { edited_parts: typeof block1281 }).edited_parts;
    const refs = configFileReferences(raw);
    b.dir = dir; // Read live even when the object changes after enumeration.
    const before = JSON.stringify(b.receipts[1]);
    const field = 'config.assemble.edited_parts.dir';
    const problems = () => refusals(() => parseConfig(raw))?.problems.filter(p => p.object === field);
    const refusedBefore = problems();
    refs[0].set('foo.png');
    return b.dir === dir && before === JSON.stringify(b.receipts[1]) && (refusedBefore?.length ?? 0) > 0 &&
      JSON.stringify(problems()) === JSON.stringify(refusedBefore);
  });
  say('CF1282_SETTER_PRESERVES_INVALID_LIVE_DIR_AND_REFUSALS', invalidDirResults1282.every(Boolean),
    JSON.stringify({ dirs: invalidDirs1282, preserved: invalidDirResults1282 }),
    'issue #1282: a stale enumeration cannot silently repair an absolute, blank or empty directory');
  const cwdDir1282 = temp('edited-reference-cwd');
  try { runEditedReferenceCwdChecks(cwdDir1282, (name, pass, detail) => say('CF1282_' + name, pass, detail,
    'issue #1282: parent count exceeds the setter child cwd depth; the same actual PNG read and byte oracle rejects an isolated old-line plant')); }
  finally { rmSync(cwdDir1282, { recursive: true, force: true }); }
  const rejected1281 = absolute1281.map(next => {
    const raw = JSON.parse(before1281) as Record<string, unknown>;
    configFileReferences(raw)[0].set(next);
    const b = (raw.assemble as { edited_parts: typeof block1281 }).edited_parts;
    const error = refusals(() => parseConfig(raw));
    return b.dir === 'edits' && b.receipts[0].file === next && b.receipts[1].file === 'second/two.png' &&
      error?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === 'config.assemble.edited_parts.receipts[0].file') === true;
  });
  say('CF1281_ABSOLUTE_SET_TARGETS_KEEP_EXISTING_LOADER_REFUSAL', rejected1281.every(Boolean),
    JSON.stringify({ targets: absolute1281, rejected: rejected1281 }),
    'issue #1281: POSIX, drive, root-relative and UNC forms remain invalid absolute files instead of being silently relativized');
  const helperDir1281 = temp('edited-reference-helper');
  try {
    const source = join(helperDir1281, 'source'); mkdirSync(source);
    const file = join(source, 'config.json'); writeFileSync(file, before1281);
    const destination = join(helperDir1281, 'destination', 'nested');
    const relocated = sampleScratchConfig(file, destination);
    const relocatedRefs = configFileReferences(relocated);
    say('CF1281_SAMPLE_SCRATCH_HELPER_REBASES_TO_DESTINATION',
      (relocated.assemble as { edited_parts: typeof block1281 }).edited_parts.dir === 'edits' &&
      JSON.stringify(relocatedRefs.map(r => resolve(destination, r.value))) === JSON.stringify(expected1281.map(r => resolve(source, r.value))) &&
      refusals(() => parseConfig(relocated)) === null,
      JSON.stringify(relocatedRefs.map(({ at, value }) => ({ at, value }))),
      'issue #1281: the shared sample helper keeps both original edited file targets through a nested config relocation');
  } finally { rmSync(helperDir1281, { recursive: true, force: true }); }
  const legacy1281 = { requirements: 'spec.json', motion: { animations_from: 'motion.json' }, generation: { control: { skeleton: 'pose.json' } },
    assemble: { occluders: [{ image: 'front.png', plate: 'plate' }] } };
  const legacyRows1281 = [
    { at: 'requirements', value: 'spec.json' }, { at: 'motion.animations_from', value: 'motion.json' },
    { at: 'generation.control.skeleton', value: 'pose.json' }, { at: 'assemble.occluders[0].image', value: 'front.png' },
    { at: 'assemble.occluders[0].plate', value: 'plate' },
  ];
  say('CF1281_WITHOUT_BLOCK_REFERENCE_ROWS_AND_ORDER_UNCHANGED',
    JSON.stringify(configFileReferences(legacy1281).map(({ at, value }) => ({ at, value }))) === JSON.stringify(legacyRows1281) &&
    configFileReferences(minimalConfig()).length === 0,
    JSON.stringify(configFileReferences(legacy1281).map(({ at, value }) => ({ at, value }))),
    'issue #1281: explicit pre-change single fields and occluder rows keep their values and order; the default fixture declares no files');

  const checkFilesDir = temp('check-files-1138');
  try { runCheckFileReferenceChecks(checkFilesDir, minimalConfig(), (name, pass, detail) => say(name, pass, detail, 'issue #1138: declared check inputs against real preflight reads')); }
  finally { rmSync(checkFilesDir, { recursive: true, force: true }); }

  const good = refusals(() => parseConfig(minimalConfig()));
  say(
    'CF01_A_MINIMAL_CONFIG_WITH_ANNOTATIONS_LOADS_GREEN',
    good === null,
    `the fixture config — bones with a chain, two meshes, two regions, a single and a chain track, a blink, and a rig_note — ${good === null ? 'loads' : `is refused: ${codes(good)}`}`,
    'the positive control: every negative below is only worth something if a correct config passes. Its parent chain root, hip, chest, head is what refused green configs while the bone-registering call was being stripped at run time (TY08)',
  );

  const e1 = refusals(() => parseConfig({ ...minimalConfig(), colour_grade: 'warm' }));
  say(
    'CF02_AN_UNKNOWN_KEY_IS_REFUSED_BY_NAME',
    e1 !== null && e1.problems.length === 1 && e1.problems[0].code === 'CONFIG_KEY_KNOWN' && e1.problems[0].object === 'config.colour_grade',
    `a top-level "colour_grade" -> ${codes(e1)}`,
    'a key the loader does not know is a value nothing will read, and its author believes something will',
  );

  // CF948 — issue #948: CONFIG_SECTIONS is exported at runtime from src/config.ts, held equal in both directions to
  // what parseConfig accepts at the top level, and top-level alternates is refused and absent from CharacterConfig.
  const topAltRefusal = refusals(() => parseConfig({ ...minimalConfig(), alternates: [] }));
  const topAltProblem = topAltRefusal?.problems.find((p) => p.code === 'CONFIG_KEY_KNOWN' && p.object === 'config.alternates');
  const parserKnownTop = /; known: ([^—]+?) — /.exec(topAltProblem?.detail ?? '')?.[1].split(', ').map((k) => k.trim()).filter((k) => k !== '') ?? [];
  const configTsText948 = readFileSync(join(ROOT, 'src', 'config.ts'), 'utf8');
  const charConfigBlock948 = /export interface CharacterConfig \{([\s\S]*?)\n\}/.exec(configTsText948)?.[1] ?? '';
  const charConfigHasTopAlternates = /^\s*alternates\??:/m.test(charConfigBlock948);
  const configSectionsFaults = (sections: readonly string[]): string[] => {
    const faults: string[] = [];
    const seen = new Set<string>();
    for (const s of sections) {
      if (seen.has(s)) faults.push(`CONFIG_SECTIONS lists "${s}" more than once`);
      seen.add(s);
      const probed = refusals(() => parseConfig({ ...minimalConfig(), [s]: null }));
      const refusedUnknown = probed?.problems.some((p) => p.code === 'CONFIG_KEY_KNOWN' && p.object === `config.${s}`) === true;
      if (refusedUnknown || !parserKnownTop.includes(s)) {
        faults.push(`CONFIG_SECTIONS lists "${s}", which parseConfig refuses at config.${s} with CONFIG_KEY_KNOWN`);
      }
    }
    for (const k of parserKnownTop) {
      if (!seen.has(k)) faults.push(`parseConfig accepts "${k}" at config.${k}, which CONFIG_SECTIONS omits`);
    }
    return faults;
  };
  const sectionsClean948 = configSectionsFaults(CONFIG_SECTIONS);
  const plantExtra948 = configSectionsFaults([...CONFIG_SECTIONS, 'alternates']);
  const plantMissing948 = configSectionsFaults(CONFIG_SECTIONS.filter((k): k is ConfigSection => k !== 'waist'));
  const plantDup948 = configSectionsFaults([...CONFIG_SECTIONS, 'key']);
  say(
    'CF948_CONFIG_SECTIONS_EQUALS_THE_TOP_LEVEL_KEYS_PARSE_CONFIG_ACCEPTS_AND_TOP_LEVEL_ALTERNATES_IS_REFUSED',
    CONFIG_SECTIONS.length > 0 &&
      parserKnownTop.length === CONFIG_SECTIONS.length &&
      topAltProblem !== undefined &&
      !charConfigHasTopAlternates &&
      sectionsClean948.length === 0 &&
      plantExtra948.join('; ') === 'CONFIG_SECTIONS lists "alternates", which parseConfig refuses at config.alternates with CONFIG_KEY_KNOWN' &&
      plantMissing948.join('; ') === 'parseConfig accepts "waist" at config.waist, which CONFIG_SECTIONS omits' &&
      plantDup948.join('; ') === 'CONFIG_SECTIONS lists "key" more than once',
    `CONFIG_SECTIONS (${CONFIG_SECTIONS.length}): ${CONFIG_SECTIONS.join(', ')} — ${sectionsClean948.length === 0 ? 'equal to parseConfig top-level accept list' : sectionsClean948.join('; ')}; top-level alternates -> ${topAltProblem === undefined ? 'NOT refused' : `${topAltProblem.code} ${topAltProblem.object}`}, in CharacterConfig: ${charConfigHasTopAlternates}; planted extra "alternates" -> ${plantExtra948.join('; ') || 'MISSED'} | planted missing "waist" -> ${plantMissing948.join('; ') || 'MISSED'} | planted duplicate "key" -> ${plantDup948.join('; ') || 'MISSED'}`,
    'issue #948: consumers import CONFIG_SECTIONS from @rig-c/parts/src/config.ts instead of regex-reading source text, held equal to parseConfig at the top level with planted mismatches in both directions',
  );

  const privateEra = {
    ...minimalConfig(),
    generation: {
      character_file: 'elsewhere/character.json',
      art_job: 'job',
      costume: 'plain robe',
      negative_extra: '',
      style: 'white background',
      negative_pose: 'back view',
      latent: [832, 1216],
      seed: 1,
      pose: 'standing',
    },
  };
  const e2 = refusals(() => parseConfig(privateEra));
  const retired = e2?.problems.find((p) => p.object === 'config.generation.character_file');
  const needsInline = e2?.problems.some((p) => p.object === 'config.generation.checkpoint' && p.code === 'CONFIG_FIELD_PRESENT') === true;
  say(
    'CF03_A_PRIVATE_ERA_KEY_IS_REFUSED_WITH_THE_FIELD_THAT_REPLACES_IT',
    retired?.code === 'CONFIG_KEY_RETIRED' && retired.detail.includes('generation.checkpoint') && needsInline,
    `generation.character_file -> ${retired?.code ?? 'not refused'}: ${retired?.detail ?? ''}`,
    'a config written against the private reference points at files that do not exist here; the refusal says what to write instead, and the inline fields it names are then required',
  );

  const forward = minimalConfig();
  const bones = forward.bones as Array<Record<string, unknown>>;
  forward.bones = [bones[1], bones[0], ...bones.slice(2)];
  const e3 = refusals(() => parseConfig(forward));
  say(
    'CF04_A_PARENT_DECLARED_BELOW_ITS_CHILD_IS_REFUSED_BY_NAME',
    e3 !== null && e3.problems.length === 1 && e3.problems[0].code === 'CONFIG_NAME_RESOLVES' && e3.problems[0].object === 'config.bones[0].parent',
    `chest declared before hip -> ${codes(e3)}: ${e3?.problems[0]?.detail ?? ''}`,
    'Spine resolves a parent by name against the bones already read, so a forward reference is a rig that fails to load — here the config fails to load instead, by name',
  );

  const broken = minimalConfig();
  const motion = broken.motion as { tracks: Array<Record<string, unknown>> };
  motion.tracks[1].amps = [1, 2, 3];
  motion.tracks[0].period = 3;
  delete (broken.regions as Record<string, unknown>).face;
  const e4 = refusals(() => parseConfig(broken));
  const got = new Set(e4?.problems.map((p) => p.code) ?? []);
  say(
    'CF05_THREE_SILENT_REFERENCE_DEFECTS_ARE_THREE_NAMED_REFUSALS',
    e4 !== null && e4.problems.length === 3 && ['CONFIG_AMPS_MATCH_CHAIN', 'CONFIG_PERIOD_DIVIDES_DURATION', 'CONFIG_PART_ATTACHED'].every((c) => got.has(c)),
    `three amplitudes for a two-link chain, a 3 s period in a 4 s idle, a part with neither mesh nor region -> ${codes(e4)}`,
    'the reference zipped amplitudes with links (a third amplitude vanished), sampled a sine that did not loop, and stopped at the first unattached part; each is now a refusal naming the field',
  );

  // CF69 — issue #161: meshes.<part>.exponent is a number above 0; 0 and the string "2" are refused at the field, 4 loads.
  const withExponent = (v: unknown): Record<string, unknown> => {
    const c = minimalConfig();
    (c.meshes as Record<string, Record<string, unknown>>).robe.exponent = v;
    return c;
  };
  const zero69 = refusals(() => parseConfig(withExponent(0)));
  const text69 = refusals(() => parseConfig(withExponent('2')));
  const four69 = refusals(() => parseConfig(withExponent(4)));
  const at69 = (e: PartsError | null, found: string): boolean =>
    e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.robe.exponent' && e.problems[0].detail === `is ${found}; a number above 0 is required`;
  say(
    'CF69_A_MESH_EXPONENT_THAT_IS_NOT_A_NUMBER_ABOVE_0_IS_REFUSED_AT_THE_FIELD_WITH_THE_VALUE_FOUND',
    four69 === null && at69(zero69, '0') && at69(text69, '"2"'),
    `exponent 4 -> ${codes(four69)}; planted exponent 0 -> ${zero69?.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ') ?? 'nothing'}; planted "2" -> ${text69?.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ') ?? 'nothing'}`,
    'issue #161: the distance rule w = 1/(d + r)^exponent has no meaning at 0 or below (every bone weighs the same, or the nearest weighs least), and a string is a value no arithmetic reads; absent is 2, which nothing fills in',
  );

  const box = { ...minimalConfig(), seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, head_box: [10, 10, 60, 61] } };
  const e5 = refusals(() => parseConfig(box));
  say(
    'CF06_A_HEAD_BOX_ONE_PIXEL_OFF_SQUARE_IS_REFUSED',
    e5 !== null && e5.problems.length === 1 && e5.problems[0].code === 'CONFIG_HEAD_BOX_SQUARE',
    `head_box [10, 10, 60, 61] -> ${codes(e5)}: ${e5?.problems[0]?.detail ?? ''}`,
    'the reference maps the head run back with ONE scale taken from the box width, so a box a pixel taller than wide is a vertical error nothing reports; its own head-box proposer rounds each corner separately and produces exactly this',
  );

  // Issue #1672: config.seethrough.steps, .seed and .offload are optional in the loader; resolution stays required,
  // present values keep their checks and messages, and an authored single-run config with only resolution builds to
  // the same bytes as the same config carrying placeholder See-through run settings.
  {
    const dir1672 = temp('seethrough-authored-1672');
    try {
      const placeholderCfg = artistConfig();
      const authoredCfg: Record<string, unknown> = { ...artistConfig(), seethrough: { resolution: ARTIST_SIDE } };
      const authoredFile = join(dir1672, 'authored-config.json');
      writeFileSync(authoredFile, `${JSON.stringify(authoredCfg, null, 2)}\n`);
      const doorLoads = [
        refusals(() => parseEarlyConfig(authoredCfg, 'layers')),
        refusals(() => parseEarlyConfig(authoredCfg, 'assemble')),
        refusals(() => parseConfig(authoredCfg)),
        refusals(() => loadEarlyConfig(authoredFile, 'layers')),
        refusals(() => loadEarlyConfig(authoredFile, 'assemble')),
        refusals(() => loadConfig(authoredFile)),
      ];

      writeArtistFixture(join(dir1672, 'authored'), { config: authoredCfg });
      writeArtistFixture(join(dir1672, 'placeholder'), { config: placeholderCfg });
      const mutatedCfg: Record<string, unknown> = {
        ...authoredCfg,
        motion: { duration: 1, tracks: [{ bone: 'chest', prop: 'translatey', amp: 2, period: 1, phase: 0 }] },
      };
      writeArtistFixture(join(dir1672, 'mutated'), { config: mutatedCfg });
      const bin1672 = suiteRigc();
      const runner1672 = rigcRunnerAt(bin1672, spawnRigc);
      const runSingleBuild = (sub: string) => {
        const subDir = join(dir1672, sub);
        const scratch = join(subDir, 'scratch');
        mkdirSync(scratch, { recursive: true });
        return build(
          {
            config: join(subDir, 'config.json'),
            source: join(subDir, 'painting.png'),
            full: join(subDir, 'art.psd'),
            head: null,
            out: join(subDir, 'out'),
            loop: false,
            pageEdges: DEFAULT_PAGE_EDGES,
            noExtremes: true,
          },
          { rig: runner1672, check: runner1672, checkBin: bin1672, scratch },
          () => {},
        );
      };
      const builtAuthored = runSingleBuild('authored');
      const builtPlaceholder = runSingleBuild('placeholder');
      const builtMutated = runSingleBuild('mutated');

      const walkFiles = (baseDir: string): string[] => {
        if (!existsSync(baseDir)) return [];
        const out: string[] = [];
        const visit = (cur: string): void => {
          for (const entry of readdirSync(cur).sort()) {
            const full = join(cur, entry);
            if (statSync(full).isDirectory()) visit(full);
            else out.push(relative(baseDir, full));
          }
        };
        visit(baseDir);
        const set = new Set(out);
        return out.filter((f) => !(f.startsWith(`check${sep}`) && basename(f) === RIGC_RENDER_RUN_FILE && set.has(join(dirname(f), 'frames.json'))));
      };
      const normCheckConfig = (bytes: Buffer, file: string): Buffer => {
        const unclocked = blankRigcRunClock(bytes, file);
        if (file !== join('check', 'check.json')) return unclocked;
        const { config: _cfgRec, ...rest } = JSON.parse(unclocked.toString('utf8')) as Record<string, unknown>;
        return Buffer.from(JSON.stringify(rest));
      };
      const compareTrees = (a: string, b: string): string[] => {
        const fa = walkFiles(a);
        const fb = walkFiles(b);
        if (fa.length === 0) return [`${a} holds nothing`];
        const diffs: string[] = [];
        for (const f of [...new Set([...fa, ...fb])].sort()) {
          if (!fa.includes(f) || !fb.includes(f)) {
            diffs.push(`${f}: only under ${fa.includes(f) ? a : b}`);
            continue;
          }
          if (!normCheckConfig(readFileSync(join(a, f)), f).equals(normCheckConfig(readFileSync(join(b, f)), f))) diffs.push(f);
        }
        return diffs;
      };
      const buildDiff = compareTrees(join(dir1672, 'authored', 'out'), join(dir1672, 'placeholder', 'out'));
      const partsIdentical = readFileSync(join(dir1672, 'authored', 'out', 'parts.json')).equals(readFileSync(join(dir1672, 'placeholder', 'out', 'parts.json')));
      const rigIdentical = readFileSync(join(dir1672, 'authored', 'out', 'rig', 'rig.json')).equals(readFileSync(join(dir1672, 'placeholder', 'out', 'rig', 'rig.json')));
      const plantedBuildDiff = compareTrees(join(dir1672, 'authored', 'out'), join(dir1672, 'mutated', 'out'));
      say(
        'CF1672A_AUTHORED_SEETHROUGH_CONFIG_LOADS_ON_EVERY_DOOR_AND_BUILDS_SINGLE_RUN_TO_IDENTICAL_BYTES',
        doorLoads.every((e) => e === null) &&
          builtAuthored.stoppedAt === null &&
          builtPlaceholder.stoppedAt === null &&
          builtMutated.stoppedAt === null &&
          partsIdentical &&
          rigIdentical &&
          buildDiff.length === 0 &&
          plantedBuildDiff.length > 0,
        `doors [layers, assemble, full] x [parse, load]: ${doorLoads.map(codes).join(', ')}; authored vs placeholder build diff: ${buildDiff.length === 0 ? '0 file(s) (parts.json and rig.json byte-identical)' : buildDiff.join(', ')}; planted amp 1->2 diff: [${plantedBuildDiff.join(', ')}]`,
        'issue #1672: an authored layered-file config needs only seethrough.resolution; omitting steps, seed and offload loads across layers, assemble and full and emits the exact same single-run build bytes',
      );

      const doors1672: ReadonlyArray<readonly [string, (raw: unknown) => unknown]> = [
        ['layers', (raw) => parseEarlyConfig(raw, 'layers')],
        ['assemble', (raw) => parseEarlyConfig(raw, 'assemble')],
        ['full', (raw) => parseConfig(raw)],
      ];
      const badCases1672: ReadonlyArray<readonly [string, Record<string, unknown>, string, string, string]> = [
        ['steps 0', { resolution: ARTIST_SIDE, steps: 0 }, 'CONFIG_FIELD_TYPE', 'config.seethrough.steps', 'is 0; an integer at or above 1 is required'],
        ['seed -1', { resolution: ARTIST_SIDE, seed: -1 }, 'CONFIG_FIELD_TYPE', 'config.seethrough.seed', 'is -1; an integer at or above 0 is required'],
        ['offload "no"', { resolution: ARTIST_SIDE, offload: 'no' }, 'CONFIG_FIELD_TYPE', 'config.seethrough.offload', 'is "no"; true or false is required'],
        ['missing resolution', {}, 'CONFIG_FIELD_PRESENT', 'config.seethrough.resolution', 'is absent and required'],
      ];
      const badFaults1672: string[] = [];
      for (const [label, st, wantCode, wantObj, wantDetail] of badCases1672) {
        for (const [doorName, load] of doors1672) {
          const err = refusals(() => load({ ...authoredCfg, seethrough: st }));
          const p = err?.problems;
          if (p === undefined || p.length !== 1 || p[0].code !== wantCode || p[0].object !== wantObj || p[0].detail !== wantDetail) {
            badFaults1672.push(`${label} on ${doorName}: got ${err === null ? 'OK' : err.problems.map((x) => `${x.code} ${x.object}: ${x.detail}`).join(' | ')}`);
          }
        }
      }
      say(
        'CF1672B_PRESENT_SEETHROUGH_RUN_SETTINGS_AND_MISSING_RESOLUTION_KEEP_EXACT_REFUSALS',
        badFaults1672.length === 0,
        badFaults1672.length === 0
          ? `${badCases1672.length} planted cases x ${doors1672.length} doors refused with exact code, object and detail`
          : badFaults1672.join('; '),
        'issue #1672: making steps, seed and offload optional does not relax their validation when present or relax resolution',
      );
    } finally {
      rmSync(dir1672, { recursive: true, force: true });
    }
  }

  // assemble.patches (issue #28): one entry that loads, then every malformed
  // one alone, each refused exactly once under its code and its object.
  const patchCfg = (entries: unknown[], edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = minimalConfig();
    (c.assemble as Record<string, unknown>).patches = entries;
    const regions = c.regions as Record<string, unknown>;
    for (const e of entries) if (typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string') regions[(e as { name: string }).name] = 'hip';
    edit(c);
    return c;
  };
  const hem = { name: 'hem', box: [2, 40, 30, 44], alpha: 'silhouette', draw: 'back' };
  const patchOk = refusals(() => parseConfig(patchCfg([hem, { ...hem, name: 'hem2', alpha: 'box', draw: { before: 'robe' } }, { ...hem, name: 'hem3', draw: 'front' }])));
  const patchMutants: Array<[string, unknown[], string, string, ((c: Record<string, unknown>) => void)?]> = [
    ['a name a plan part already has', [{ ...hem, name: 'face' }], 'CONFIG_PART_UNIQUE', 'config.assemble.patches[0].name'],
    ['a name two patches share', [hem, { ...hem }], 'CONFIG_PART_UNIQUE', 'config.assemble.patches[1].name'],
    ['a name that is a path', [{ ...hem, name: 'hem/x' }], 'CONFIG_PART_NAME', 'config.assemble.patches[0].name'],
    ['a box of three numbers', [{ ...hem, box: [2, 40, 30] }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].box'],
    ['a box with a negative corner', [{ ...hem, box: [-1, 40, 30, 44] }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].box'],
    ['an empty box', [{ ...hem, box: [30, 40, 30, 44] }], 'CONFIG_PATCH_BOX', 'config.assemble.patches[0].box'],
    ['an unknown alpha rule', [{ ...hem, alpha: 'union' }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].alpha'],
    ['a draw target no plan part has', [{ ...hem, draw: { before: 'skirt' } }], 'CONFIG_NAME_RESOLVES', 'config.assemble.patches[0].draw.before'],
    ['a draw value that is no position', [{ ...hem, draw: 'middle' }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].draw'],
    ['a draw object with an unknown key', [{ ...hem, draw: { before: 'robe', after: 'face' } }], 'CONFIG_KEY_KNOWN', 'config.assemble.patches[0].draw.after'],
    ['a bone written on the patch', [{ ...hem, bone: 'hip' }], 'CONFIG_KEY_KNOWN', 'config.assemble.patches[0].bone'],
    ['a missing field', [{ name: 'hem', box: [2, 40, 30, 44], draw: 'back' }], 'CONFIG_FIELD_PRESENT', 'config.assemble.patches[0].alpha'],
    ['a patch with a mesh', [hem], 'CONFIG_PART_ATTACHED', 'part "hem"', (c) => { (c.meshes as Record<string, unknown>).hem = { grid: 8, r: 4, segments: ['chest'] }; }],
    ['a patch with no region', [hem], 'CONFIG_PART_ATTACHED', 'part "hem"', (c) => { delete (c.regions as Record<string, unknown>).hem; }],
    ['patches that are not an array', [], 'CONFIG_FIELD_TYPE', 'config.assemble.patches', (c) => { (c.assemble as Record<string, unknown>).patches = { hem }; }],
  ];
  const patchOutcomes = patchMutants.map(([what, entries, code, object, edit]) => {
    const err = refusals(() => parseConfig(patchCfg(entries, edit)));
    const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
    return { what, code, object, ok: one !== null && one.code === code && one.object === object, got: err === null ? 'loads' : err.problems.map((q) => `${q.code} ${q.object}`).join('; '), line: one };
  });
  const patchMissed = patchOutcomes.filter((o) => !o.ok);
  const boneLine = patchOutcomes.find((o) => o.what === 'a bone written on the patch')?.line;
  say(
    'CF07_A_PATCH_ENTRY_LOADS_AND_EVERY_MALFORMED_ONE_IS_REFUSED_ONCE_BY_NAME',
    patchOk === null && patchMissed.length === 0 && (boneLine?.detail.includes('config.regions.<name>') ?? false),
    patchOk !== null
      ? `three good patches are refused: ${codes(patchOk)}`
      : patchMissed.length === 0
        ? `three patches (back, before robe, front; silhouette and box) load; ${patchOutcomes.length} planted entries, each refused exactly once under its code and object; e.g. ${boneLine?.code}: ${boneLine?.object} — ${boneLine?.detail}`
        : patchMissed.map((o) => `${o.what}: wanted ${o.code} at ${o.object}, got ${o.got}`).join(' | '),
    'issue #28: a patch is a part the tool cuts from the painting, so every field that places it resolves by name or is refused by name; the bone is not a patch field because a region\'s bone already has one place, config.regions',
  );

  // assemble.cuts (issue #170): one entry that loads — its piece a mesh, unlike a patch — then every malformed one alone,
  // each refused exactly once under its code and its object.
  const cutCfg = (entries: unknown[], edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = minimalConfig();
    const a = c.assemble as Record<string, unknown>;
    a.patches = [hem];
    a.cuts = entries;
    (c.regions as Record<string, unknown>).hem = 'hip';
    const regions = c.regions as Record<string, unknown>;
    for (const e of entries) if (typeof e === 'object' && e !== null && typeof (e as { into?: unknown }).into === 'string') regions[(e as { into: string }).into] = 'hip';
    edit(c);
    return c;
  };
  const tie = { from: 'robe', into: 'tie', polygon: [[2, 40], [30, 40], [30, 44]], draw: 'front', overlap: 0 };
  const cutOk = refusals(() =>
    parseConfig(
      cutCfg([tie, { ...tie, into: 'tie2', draw: { before: 'face' } }, { ...tie, from: 'face', into: 'tie3', draw: 'back' }], (c) => {
        delete (c.regions as Record<string, unknown>).tie;
        (c.meshes as Record<string, unknown>).tie = { grid: 8, r: 4, segments: ['hem'] };
      }),
    ),
  );
  const cutMutants: Array<[string, unknown[], string, string, ((c: Record<string, unknown>) => void)?]> = [
    ['a from no plan part has', [{ ...tie, from: 'skirt' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].from'],
    ['a from that is a patch', [{ ...tie, from: 'hem' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].from'],
    ["a from that is another cut's piece", [tie, { ...tie, from: 'tie', into: 'tie2' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[1].from'],
    ['an into a plan part already has', [{ ...tie, into: 'face' }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[0].into'],
    ['an into a patch already has', [{ ...tie, into: 'hem' }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[0].into'],
    ['an into two cuts share', [tie, { ...tie, polygon: [[2, 50], [30, 50], [30, 54]] }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[1].into'],
    ['an into that is a path', [{ ...tie, into: 'tie/x' }], 'CONFIG_PART_NAME', 'config.assemble.cuts[0].into'],
    ['a polygon of two points', [{ ...tie, polygon: [[2, 40], [30, 40]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon with a negative coordinate', [{ ...tie, polygon: [[2, 40], [30, -1], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon with a fractional coordinate', [{ ...tie, polygon: [[2, 40], [30.5, 40], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon point of three numbers', [{ ...tie, polygon: [[2, 40, 0], [30, 40], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a draw value that is no position', [{ ...tie, draw: 'middle' }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].draw'],
    ['a draw target no plan part has', [{ ...tie, draw: { before: 'hem' } }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].draw.before'],
    ['a missing field', [{ from: 'robe', into: 'tie', polygon: tie.polygon, overlap: 0 }], 'CONFIG_FIELD_PRESENT', 'config.assemble.cuts[0].draw'],
    ['an unknown field', [{ ...tie, bone: 'hip' }], 'CONFIG_KEY_KNOWN', 'config.assemble.cuts[0].bone'],
    ['cuts that are not an array', [], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts', (c) => { (c.assemble as Record<string, unknown>).cuts = { tie }; }],
  ];
  const cutOutcomes = cutMutants.map(([what, entries, code, object, edit]) => {
    const err = refusals(() => parseConfig(cutCfg(entries, edit)));
    const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
    return { what, code, object, ok: one !== null && one.code === code && one.object === object, got: err === null ? 'loads' : err.problems.map((q) => `${q.code} ${q.object}`).join('; '), line: one };
  });
  const cutMissed = cutOutcomes.filter((o) => !o.ok);
  const intoLine = cutOutcomes.find((o) => o.what === 'an into a plan part already has')?.line;
  say(
    'CF73_A_CUT_ENTRY_LOADS_AND_EVERY_MALFORMED_ONE_IS_REFUSED_ONCE_BY_NAME',
    cutOk === null && cutMissed.length === 0 && (intoLine?.detail.includes('assemble.plan[1]') ?? false),
    cutOk !== null
      ? `three good cuts (front, before face, back; one piece a mesh) are refused: ${codes(cutOk)}`
      : cutMissed.length === 0
        ? `three cuts (front, before face, back; the first piece a mesh) load; ${cutOutcomes.length} planted entries, each refused exactly once under its code and object; e.g. ${intoLine?.code}: ${intoLine?.object} — ${intoLine?.detail}`
        : cutMissed.map((o) => `${o.what}: wanted ${o.code} at ${o.object}, got ${o.got}`).join(' | '),
    'issue #170: a cut takes one plan part\'s pixels into a new part, so its source resolves to a plan part by name, its new name collides with no other part, and its polygon is rig pixels or nothing; a piece of a piece or of a patch would have no single layer behind it',
  );

  // The piece is a part like any other: the coverage rule holds it (neither a mesh nor a region is refused naming it),
  // two malformed cuts are named in one refusal, and plain assemble's early door reads the field with the same rules.
  const unattachedCut = refusals(() => parseConfig(cutCfg([tie], (c) => { delete (c.regions as Record<string, unknown>).tie; })));
  const bothCut = refusals(() => parseConfig(cutCfg([{ ...tie, from: 'skirt' }, { ...tie, into: 'tie2', polygon: [[1, 1]] }])));
  const early = (cuts: unknown): Record<string, unknown> => ({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [0, 0, 32, 32] }, assemble: { rig_scale: 0.5, plan: (minimalConfig().assemble as Record<string, unknown>).plan, cuts } });
  const earlyOk = refusals(() => parseEarlyConfig(early([tie]), 'assemble'));
  const earlyBad = refusals(() => parseEarlyConfig(early([{ ...tie, from: 'skirt' }]), 'assemble'));
  const layersDoor = refusals(() => parseEarlyConfig(early([{ ...tie, from: 'skirt' }]), 'layers'));
  const pairs = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; '));
  say(
    'CF74_A_CUT_PIECE_MUST_BE_ATTACHED_AND_EVERY_BAD_CUT_IS_NAMED_IN_ONE_REFUSAL_THROUGH_EITHER_DOOR',
    pairs(unattachedCut) === 'CONFIG_PART_ATTACHED part "tie"' &&
      pairs(bothCut) === 'CONFIG_NAME_RESOLVES config.assemble.cuts[0].from; CONFIG_FIELD_TYPE config.assemble.cuts[1].polygon' &&
      earlyOk === null &&
      pairs(earlyBad) === 'CONFIG_NAME_RESOLVES config.assemble.cuts[0].from' &&
      layersDoor === null,
    `a piece with neither a mesh nor a region -> ${pairs(unattachedCut)}; a bad from and a one-point polygon -> ${pairs(bothCut)}; plain assemble's door: a good cut -> ${pairs(earlyOk)}, a bad from -> ${pairs(earlyBad)}; the layers door, which reads no plan -> ${pairs(layersDoor)}`,
    'a piece the rig cannot attach is a refusal before any stage runs, as for a plan part; and assemble, which makes the piece, reads the field before it writes',
  );

  // A cut's overlap is required and is a whole number of rig pixels, 0 allowed: no width is guessed for the band.
  const overlapOf = (o: unknown): string => {
    const entry: Record<string, unknown> = { ...tie, overlap: o };
    if (o === undefined) delete entry.overlap;
    const e = refusals(() => parseConfig(cutCfg([entry])));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; ');
  };
  const ov = { zero: overlapOf(0), three: overlapOf(3), missing: overlapOf(undefined), negative: overlapOf(-1), half: overlapOf(1.5), text: overlapOf('2') };
  say(
    'CF77_A_CUT_S_OVERLAP_IS_REQUIRED_AND_A_NON_NEGATIVE_INTEGER',
    ov.zero === 'loads' && ov.three === 'loads' && ov.missing === 'CONFIG_FIELD_PRESENT config.assemble.cuts[0].overlap' &&
      [ov.negative, ov.half, ov.text].every((x) => x === 'CONFIG_FIELD_TYPE config.assemble.cuts[0].overlap'),
    `0 -> ${ov.zero}; 3 -> ${ov.three}; absent -> ${ov.missing}; -1 -> ${ov.negative}; 1.5 -> ${ov.half}; "2" -> ${ov.text}`,
    'HQ\'s ruling on #170: the band the base keeps under a piece is the author\'s to state, like draw — absent is a refusal naming the field, never a default',
  );

  // Issue #193: a cut's under is optional and, when present, a non-empty path string. The loader does not open the
  // file (the assemble stage reads it, relative to the config's directory), so a path to nothing still loads here.
  const underOf = (u: unknown, door: 'full' | 'assemble' = 'full'): string => {
    const entry: Record<string, unknown> = { ...tie, under: u };
    const e = refusals(() => (door === 'full' ? parseConfig(cutCfg([entry])) : parseEarlyConfig(early([entry]), 'assemble')));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; ');
  };
  const un = { path: underOf('under/tie.png'), early: underOf('under/tie.png', 'assemble'), blank: underOf(''), num: underOf(3), nul: underOf(null), earlyBlank: underOf('', 'assemble') };
  say(
    'CF78_A_CUT_S_UNDER_IS_AN_OPTIONAL_NON_EMPTY_PATH_THROUGH_EITHER_DOOR',
    un.path === 'loads' && un.early === 'loads' && [un.blank, un.num, un.nul, un.earlyBlank].every((x) => x === 'CONFIG_FIELD_TYPE config.assemble.cuts[0].under'),
    `"under/tie.png" -> ${un.path} (plain assemble's door: ${un.early}); "" -> ${un.blank} (plain assemble's door: ${un.earlyBlank}); 3 -> ${un.num}; null -> ${un.nul}; absent -> CF73's good cuts`,
    'issue #193: the fill under a piece is the author\'s image, named by path; anything but a path is refused at the field, and an absent field is #170\'s cut exactly',
  );

  // CF450 — issue #360 (unit C): a cut's under_fill is optional and, when present, the one value "colour", through both
  // doors. The loader does not ask whether the cut has an under to fill with — a hidden-art layer can be one, and only
  // the assemble stage reads the layers (ASSEMBLE_UNDER_FILL_SOURCE, AS452) — so "colour" with no under file loads here.
  const fillOf = (f: unknown, door: 'full' | 'assemble' = 'full', under: string | null = 'under/tie.png'): string => {
    const entry: Record<string, unknown> = { ...tie, ...(under === null ? {} : { under }), under_fill: f };
    const e = refusals(() => (door === 'full' ? parseConfig(cutCfg([entry])) : parseEarlyConfig(early([entry]), 'assemble')));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ');
  };
  const fl = {
    colour: fillOf('colour'),
    early: fillOf('colour', 'assemble'),
    bare: fillOf('colour', 'full', null),
    alpha: fillOf('alpha'),
    color: fillOf('color'),
    blank: fillOf(''),
    num: fillOf(1),
    nul: fillOf(null),
    earlyAlpha: fillOf('alpha', 'assemble'),
  };
  const fillRefused = (x: string): boolean => x.startsWith('CONFIG_FIELD_TYPE config.assemble.cuts[0].under_fill: is ') && x.includes('; "colour" is required') && !x.includes('; CONFIG_');
  say(
    'CF450_A_CUT_S_UNDER_FILL_IS_THE_ONE_VALUE_COLOUR_THROUGH_EITHER_DOOR_AND_ANY_OTHER_IS_REFUSED_AT_THE_FIELD',
    fl.colour === 'loads' && fl.early === 'loads' && fl.bare === 'loads' && [fl.alpha, fl.color, fl.blank, fl.num, fl.nul, fl.earlyAlpha].every(fillRefused) && fl.alpha.startsWith('CONFIG_FIELD_TYPE config.assemble.cuts[0].under_fill: is "alpha"'),
    `"colour" -> ${fl.colour} (plain assemble's door: ${fl.early}; with no under file: ${fl.bare}); "alpha" -> ${fl.alpha}; "color" -> ${fl.color.split(': ')[0]}; "" -> ${fl.blank.split(': ')[0]}; 1 -> ${fl.num.split(': ')[0]}; null -> ${fl.nul.split(': ')[0]}; "alpha" through plain assemble's door -> ${fl.earlyAlpha.split(': ')[0]}; absent -> CF78's cuts`,
    'issue #360 item 11: the colour-only fill is opt-in and has one spelling; a near miss ("color", "alpha") would otherwise be read as the absent field and fill the alpha the author asked to keep, so it is refused at the field, through the full loader and plain assemble\'s alike',
  );

  runBlinkConfigCases(say, ROOT, temp, refusals, codes, writeProposeFixture, readPartSet, proposalConfig);
  runRecordConfigCases(say, temp, refusals, codes, fixtureGeneration);
  runConstraintConfigCases(say, temp, refusals, codes, runCli, writeRigFixture);

  // Issue #161: a mesh's weight rule is one of two names; anything else is the loader's refusal, at the field.
  const ruled = (rule: unknown): Record<string, unknown> => {
    const c = minimalConfig();
    const meshes = c.meshes as Record<string, Record<string, unknown>>;
    meshes.hair_back = { ...meshes.hair_back, rule: 'distance' };
    meshes.robe = { ...meshes.robe, rule };
    return c;
  };
  const ruleOk = refusals(() => parseConfig(ruled('heat')));
  const ruleMutants: Array<[string, unknown]> = [['"heta"', 'heta'], ['2', 2], ['"Heat"', 'Heat']];
  const ruleOutcomes = ruleMutants.map(([what, v]) => {
    const err = refusals(() => parseConfig(ruled(v)));
    const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
    return { what, ok: one !== null && one.code === 'CONFIG_FIELD_TYPE' && one.object === 'config.meshes.robe.rule' && one.detail.includes('"distance"') && one.detail.includes('"heat"'), got: err === null ? 'loads' : err.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ') };
  });
  say(
    'CF70_A_MESH_RULE_IS_DISTANCE_OR_HEAT_AND_ANY_OTHER_VALUE_IS_REFUSED_AT_THE_FIELD',
    ruleOk === null && ruleOutcomes.every((o) => o.ok),
    `rule "distance" on hair_back and "heat" on robe -> ${ruleOk === null ? 'loads' : codes(ruleOk)}; ${ruleOutcomes.map((o) => `rule ${o.what} -> ${o.got}`).join(' | ')}`,
    'issue #161: an unknown rule mapped to a nearby one would weight a mesh by a rule nobody declared; the two names and what absent means are written in docs/AUTHORING.md',
  );

  // Issue #161, the two units together: the exponent is the distance rule's, so beside rule "heat" it is refused, not ignored.
  const both = (rule: string): Record<string, unknown> => {
    const c = minimalConfig();
    const meshes = c.meshes as Record<string, Record<string, unknown>>;
    meshes.robe = { ...meshes.robe, rule, exponent: 4 };
    return c;
  };
  const withDistance = refusals(() => parseConfig(both('distance')));
  const withHeat = refusals(() => parseConfig(both('heat')));
  const wh = withHeat !== null && withHeat.problems.length === 1 ? withHeat.problems[0] : null;
  say(
    'CF71_AN_EXPONENT_BESIDE_RULE_HEAT_IS_REFUSED_AT_THE_EXPONENT_AND_BESIDE_RULE_DISTANCE_LOADS',
    withDistance === null && wh !== null && wh.code === 'CONFIG_FIELD_TYPE' && wh.object === 'config.meshes.robe.exponent' && wh.detail.includes('rule "heat"') && wh.detail.includes('distance rule'),
    `exponent 4 with rule "distance" -> ${withDistance === null ? 'loads' : codes(withDistance)}; exponent 4 with rule "heat" -> ${withHeat === null ? 'loads' : withHeat.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ')}`,
    'issue #161: bone heat reads no exponent, so one declared beside it would be a number nothing reads while its author believes it sharpens the weights',
  );

  // CF72 — issue #183: motion.animations_from is read relative to the config's directory, and every refusal of its file comes at once.
  const af = temp('animations-from');
  try {
    mkdirSync(join(af, 'anims'));
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };
    writeFileSync(join(af, 'anims', 'good.json'), JSON.stringify({ spec: 'rigc-motion/1', note: 'two expressions', animations: { nod, wink: { duration: 0.5, tracks: [] } } }));
    // Five faults in one file, each counted by hand: "nod" twice in animations, an easings table, spec 2, an idle, and "wave" a list.
    writeFileSync(join(af, 'anims', 'bad.json'), '{"spec": "rigc-motion/2", "easings": {}, "animations": {"idle": {"duration": 1, "tracks": []}, "nod": {}, "nod": {"duration": 1}, "wave": []}}');
    writeFileSync(join(af, 'anims', 'list.json'), '[]');
    writeFileSync(join(af, 'anims', 'broken.json'), '{"spec": ');
    const withFile = (name: string, edit: (c: Record<string, unknown>) => void = () => {}): string => {
      const c = minimalConfig();
      (c.motion as Record<string, unknown>).animations_from = name;
      edit(c);
      const at = join(af, `config-${name.replace(/[^a-z]/g, '')}.json`);
      writeFileSync(at, JSON.stringify(c));
      return at;
    };
    const goodAf = loadConfigAndAnimations(withFile('anims/good.json'));
    const goodOk = goodAf.animations !== null && goodAf.animations.file === join(af, 'anims', 'good.json') && Object.keys(goodAf.animations.table).join() === 'nod,wink' && JSON.stringify(goodAf.animations.table.nod) === JSON.stringify(nod);
    const badAf = refusals(() => loadConfig(withFile('anims/bad.json', (c) => ((c.motion as Record<string, unknown>).duration = 0))));
    const at = `config.motion.animations_from (${join(af, 'anims', 'bad.json')})`;
    const want = [
      ['CONFIG_FIELD_TYPE', 'config.motion.duration'],
      ['CONFIG_KEY_UNIQUE', `${at}.animations`],
      ['CONFIG_KEY_KNOWN', `${at}.easings`],
      ['CONFIG_FIELD_TYPE', `${at}.spec`],
      ['CONFIG_ANIMATION_NAME_FREE', `${at}.animations.idle`],
      ['CONFIG_FIELD_TYPE', `${at}.animations.wave`],
    ];
    const got = badAf === null ? [] : badAf.problems.map((q) => [q.code, q.object]);
    const badOk = got.length === want.length && want.every(([code, object]) => got.some(([c2, o2]) => c2 === code && o2 === object)) && (badAf?.problems.find((q) => q.code === 'CONFIG_KEY_UNIQUE')?.detail.startsWith('names "nod" twice') ?? false);
    const one = (name: string): string => {
      const e = refusals(() => loadConfig(withFile(name)));
      return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object.startsWith('config.motion.animations_from') ? q.object.replace(af, '<dir>') : q.object}`).join('; ');
    };
    const list = one('anims/list.json');
    const broken = one('anims/broken.json');
    const missing = one('anims/missing.json');
    // Issue #569: the line names the path as typed, the directory it was resolved against and the result.
    const missingDetail = refusals(() => loadConfig(withFile('anims/missing.json')))?.problems[0]?.detail ?? '';
    const empty = one('');
    // Without a path to resolve against, the field is a string and nothing is read: parseConfig loads it.
    const unread = refusals(() => parseConfig({ ...minimalConfig(), motion: { ...(minimalConfig().motion as Record<string, unknown>), animations_from: 'anims/missing.json' } }));
    say(
      'CF72_ANIMATIONS_FROM_READS_THE_FILE_BESIDE_THE_CONFIG_AND_NAMES_EVERY_FAULT_OF_IT_AT_ONCE',
      goodOk && badOk &&
        list === 'CONFIG_FIELD_TYPE config.motion.animations_from (<dir>/anims/list.json)' &&
        broken === 'CONFIG_IS_JSON config.motion.animations_from (<dir>/anims/broken.json)' &&
        missing === 'CONFIG_FILE_PRESENT config.motion.animations_from' &&
        missingDetail.startsWith(`names "anims/missing.json", resolved against the config's directory ${af} (not the working directory) to ${join(af, 'anims', 'missing.json')}, which is no such file; `) &&
        empty === 'CONFIG_FIELD_TYPE config.motion.animations_from' &&
        unread === null,
      `anims/good.json -> ${goodAf.animations === null ? 'nothing read' : `${goodAf.animations.file.replace(af, '<dir>')}: ${Object.keys(goodAf.animations.table).join(', ')}; nod ${JSON.stringify(goodAf.animations.table.nod) === JSON.stringify(nod) ? 'as written' : 'CHANGED'}`}; anims/bad.json with motion.duration 0 -> ${badAf === null ? 'loads' : badAf.problems.map((q) => `${q.code} ${q.object.replace(af, '<dir>')}`).join('; ')} (by hand ${want.length}); [] -> ${list}; '{"spec": ' -> ${broken}; no such file -> ${missing}; "" -> ${empty}; parseConfig, no path -> ${unread === null ? 'loads, nothing read' : codes(unread)}`,
      'issue #183: the file is read where the config is read from a path, against its directory and not the working directory, so a config moves with its animations; a problem in it is named with the config\'s own problems in one refusal, and a key JSON would fold into its last value is read off the text',
    );
  } finally {
    rmSync(af, { recursive: true, force: true });
  }
  runAnimationsFromDocControls(say, ROOT, temp, refusals, runCli, writeRigFixture);

  // Issue #844: numeric surface deforms cannot key both auto topologies.
  {
    const turnAutoConfig = (group: 'head' | 'body', role = 'surface', mode = 'auto'): Record<string, unknown> => {
      const raw = minimalConfig();
      const part = group === 'head' ? 'hair_back' : 'robe';
      const mesh = (raw.meshes as Record<string, Record<string, unknown>>)[part];
      if (mode !== 'grid') delete mesh.grid;
      if (mode === 'auto') mesh.auto = withPolicyMotion(syntheticPolicy(4));
      if (mode === 'contour') mesh.contour = { tolerance: 0, margin: 1, spacing: 4 };
      raw.turn = group === 'head'
        ? { pivot: 20, roles: { face: 'surface', [part]: role } }
        : { body: { pivot: 20, roles: { face: 'surface', [part]: role } } };
      return raw;
    };
    for (const group of ['head', 'body'] as const) {
      const part = group === 'head' ? 'hair_back' : 'robe';
      const field = group === 'head' ? `config.turn.roles.${part}` : `config.turn.body.roles.${part}`;
      const red = refusals(() => parseConfig(turnAutoConfig(group)));
      const modes = ['grid', 'contour'].map(mode => refusals(() => parseConfig(turnAutoConfig(group, 'surface', mode))));
      const carriers = ['unit', 'rear'].map(role => refusals(() => parseConfig(turnAutoConfig(group, role))));
      say(
        `CF844_${group.toUpperCase()}_AUTO_SURFACE_IS_REFUSED_WITH_A_WORKING_MESH_MODE`,
        red !== null && red.problems.length === 1 && red.problems[0].code === 'CONFIG_TURN_SURFACE_AUTO'
          && red.problems[0].object === field && [part, 'auto', 'grid', 'contour', 'unreduced source'].every(word => red.problems[0].detail.includes(word))
          && modes.every(e => e === null) && carriers.every(e => e === null),
        `auto surface: ${codes(red)}; grid/contour: ${modes.map(codes).join(', ')}; auto unit/rear: ${carriers.map(codes).join(', ')}`,
        'the candidate deform uses emitted vertices and influence order; the automatic motion gate also substitutes its unreduced reference with that motion',
      );
    }
    const legacy = turnAutoConfig('head');
    legacy.turn = { pivot: 1, depths: { face: 0.5, hair_back: 0.9 } };
    const plain = turnAutoConfig('body'); delete plain.turn;
    const legacyError = refusals(() => parseConfig(legacy));
    const plainError = refusals(() => parseConfig(plain));
    say('CF844_AUTO_WITHOUT_A_DEPTH_SURFACE_RETAINS_ITS_CONFIG_CONTRACT', legacyError === null && plainError === null,
      `legacy scalar turn: ${codes(legacyError)}; no turn: ${codes(plainError)}`,
      'only numeric depth-surface deforms require two topology-specific timelines; legacy bone carriers and absent turns do not');
  }

  // CF75 — issue #188: meshes.<part>.ribs.<chain>.stations is a whole number, 0 or more, and required; a contour or an
  // automatic mesh with ribs on a chain its segments name loads, and each malformed entry is refused at its field.
  const ribbed = (ribs: unknown, mode: 'contour' | 'auto' | 'grid' = 'contour'): Record<string, unknown> => {
    const c = minimalConfig();
    const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
    if (mode !== 'grid') delete robe.grid;
    if (mode === 'contour') robe.contour = { tolerance: 0, margin: 1, spacing: 4 };
    if (mode === 'auto') robe.auto = withPolicyMotion(syntheticPolicy(4));
    robe.ribs = ribs;
    return c;
  };
  const RAT = 'config.meshes.robe.ribs';
  const one75 = (e: PartsError | null, code: string, object: string, detail?: string): boolean =>
    e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && (detail === undefined || e.problems[0].detail === detail);
  const show75 = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; '));
  const good75 = refusals(() => parseConfig(ribbed({ hem: { stations: 1 } })));
  const auto75 = refusals(() => parseConfig(ribbed({ hem: { stations: 0 }, 'x-why': 'selftest' }, 'auto')));
  const half75 = refusals(() => parseConfig(ribbed({ hem: { stations: 1.5 } })));
  const neg75 = refusals(() => parseConfig(ribbed({ hem: { stations: -1 } })));
  const text75 = refusals(() => parseConfig(ribbed({ hem: { stations: '1' } })));
  const none75 = refusals(() => parseConfig(ribbed({ hem: {} })));
  const typo75 = refusals(() => parseConfig(ribbed({ hem: { stations: 1, station: 1 } })));
  say(
    'CF75_RIB_STATIONS_ARE_A_WHOLE_NUMBER_FROM_0_REQUIRED_AND_EACH_MALFORMED_ENTRY_IS_REFUSED_AT_ITS_FIELD',
    good75 === null &&
      auto75 === null &&
      one75(half75, 'CONFIG_FIELD_TYPE', `${RAT}.hem.stations`, 'is 1.5; an integer at or above 0 is required') &&
      one75(neg75, 'CONFIG_FIELD_TYPE', `${RAT}.hem.stations`, 'is -1; an integer at or above 0 is required') &&
      one75(text75, 'CONFIG_FIELD_TYPE', `${RAT}.hem.stations`, 'is "1"; an integer at or above 0 is required') &&
      one75(none75, 'CONFIG_FIELD_PRESENT', `${RAT}.hem.stations`) &&
      one75(typo75, 'CONFIG_KEY_KNOWN', `${RAT}.hem.station`),
    `contour, hem stations 1 -> ${show75(good75)}; auto, hem stations 0 and a record -> ${show75(auto75)}; planted 1.5 -> ${show75(half75)}; -1 -> ${show75(neg75)}; "1" -> ${show75(text75)}; {} -> ${show75(none75)}; a misspelt key -> ${show75(typo75)}`,
    'issue #188: the stations between a link\'s origin and its end are counted ribs, so a fraction, a negative and a string have no reading; a rib at every joint is always placed, so stations is required rather than defaulted to a number the author did not write',
  );

  // CF76 — issue #188: ribs belong to the two modes that place vertices where declared, and to a chain the mesh's
  // segments name; a lattice with ribs, a key that is a bone and not a chain, and an object that names no chain are each
  // refused by name.
  const grid76 = refusals(() => parseConfig(ribbed({ hem: { stations: 0 } }, 'grid')));
  const bone76 = refusals(() => parseConfig(ribbed({ chest: { stations: 0 } })));
  const empty76 = refusals(() => parseConfig(ribbed({})));
  const list76 = refusals(() => parseConfig(ribbed([])));
  say(
    'CF76_RIBS_ON_A_LATTICE_ON_A_NAME_THAT_IS_NO_CHAIN_OF_THE_SEGMENTS_OR_ON_NO_CHAIN_ARE_REFUSED_BY_NAME',
    good75 === null &&
      one75(grid76, 'CONFIG_RIBS_MODE', RAT) &&
      one75(bone76, 'CONFIG_NAME_RESOLVES', `${RAT}.chest`, 'names "chest", which is not a chain config.bones declares; a chain among this mesh\'s segments is required (hem)') &&
      one75(empty76, 'CONFIG_FIELD_TYPE', RAT) &&
      one75(list76, 'CONFIG_FIELD_TYPE', RAT, 'is []; an object of chain name -> { stations } is required'),
    `planted on a lattice -> ${show75(grid76)}; on the bone chest -> ${show75(bone76)}; {} -> ${show75(empty76)}; [] -> ${show75(list76)}; the contour positive -> ${show75(good75)}`,
    "issue #188: a lattice's vertices are its grid's corners, so a row cannot be placed on it — refused, never ignored; a rib runs across a chain the mesh is weighted along, so a name that is not one of its chains has nothing to place a rib on, and an empty object places nothing",
  );

  // CF80 — issue #198: generation.control.skeleton is a built-in's name or a non-empty path; anything else is the field's
  // type refusal, naming both built-ins and the path. With no path to resolve against, a path string loads unread.
  /** A paint-door config whose control names `skeleton`; `pose: undefined` in `extra` drops generation.pose. */
  const ctl = (skeleton: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ key: 'k', generation: JSON.parse(JSON.stringify({ ...fixtureGeneration(), control: { skeleton, strength: 0.8, end_percent: 0.7 }, ...extra })) });
  const SKF = 'config.generation.control.skeleton';
  const need80 = '"stand_sides" or "stand_clasp", or the path of a pose file relative to the config\'s directory, is required';
  const num80 = refusals(() => parseEarlyConfig(ctl(3), 'paint'));
  const empty80 = refusals(() => parseEarlyConfig(ctl(''), 'paint'));
  const null80 = refusals(() => parseEarlyConfig(ctl(null), 'paint'));
  const builtin80 = refusals(() => parseEarlyConfig(ctl('stand_clasp'), 'paint'));
  const path80 = refusals(() => parseEarlyConfig(ctl('poses/none.json'), 'paint'));
  say(
    'CF80_A_CONTROL_SKELETON_IS_A_BUILT_IN_NAME_OR_A_PATH_AND_ANYTHING_ELSE_IS_REFUSED_AT_THE_FIELD',
    one75(num80, 'CONFIG_FIELD_TYPE', SKF, `is 3; ${need80}`) &&
      one75(empty80, 'CONFIG_FIELD_TYPE', SKF, `is ""; ${need80}`) &&
      one75(null80, 'CONFIG_FIELD_TYPE', SKF, `is null; ${need80}`) &&
      builtin80 === null &&
      path80 === null,
    `3 -> ${show75(num80)}; "" -> ${show75(empty80)}; null -> ${show75(null80)}; "stand_clasp" -> ${show75(builtin80)}; "poses/none.json" with no path to resolve -> ${show75(path80)}`,
    'issue #198: the field reads a string two ways, a built-in name or a path; a value that is neither string has no reading, and a parse with no config path cannot read the file, as motion.animations_from is not read there',
  );

  // CF81 — issue #198: a pose file carries points and no words, so generation.pose is required beside one (a built-in
  // brings its own); and the full loader, reading a config from a path, reads the pose file too.
  const words81 = refusals(() => parseEarlyConfig(ctl('poses/sit.json', { pose: undefined }), 'paint'));
  const wordsIn81 = refusals(() => parseEarlyConfig(ctl('poses/sit.json'), 'paint'));
  const clasp81 = refusals(() => parseEarlyConfig(ctl('stand_clasp', { pose: undefined }), 'paint'));
  const d81 = temp('pose-full');
  let full81: PartsError | null = null;
  let parsed81: PartsError | null = null;
  try {
    const c = { ...minimalConfig(), generation: (ctl('poses/none.json') as { generation: unknown }).generation };
    writeFileSync(join(d81, 'config.json'), JSON.stringify(c));
    full81 = refusals(() => loadConfig(join(d81, 'config.json')));
    parsed81 = refusals(() => parseConfig(c));
  } finally {
    rmSync(d81, { recursive: true, force: true });
  }
  say(
    'CF81_A_POSE_FILE_NEEDS_GENERATION_POSE_AND_THE_FULL_LOADER_READS_IT_BESIDE_THE_CONFIG',
    one75(words81, 'CONFIG_FIELD_PRESENT', 'config.generation.pose') &&
      (words81?.problems[0].detail.includes('which carries no words') ?? false) &&
      wordsIn81 === null &&
      clasp81 === null &&
      one75(full81, 'CONFIG_FILE_PRESENT', SKF) &&
      parsed81 === null,
    `pose file, no generation.pose -> ${show75(words81)}; with it -> ${show75(wordsIn81)}; stand_clasp, no generation.pose -> ${show75(clasp81)}; the full loader from a path, file absent -> ${full81 === null ? 'loads' : codes(full81)}; parseConfig, no path -> ${show75(parsed81)}`,
    'issue #198: the pose words come from the config or a built-in, and none is guessed for a file; a config is not half-known at any door, so a broken pose file is refused wherever the config is read from a path',
  );

  // CF82–CF83 — issue #196: meshes.<part>.auto.stimulus. The robe of minimalConfig in the automatic mode, segments
  // [chest, hem], with a second chain `tail` declared and named by no segment.
  const stimulated = (stimulus: unknown): Record<string, unknown> => {
    const c = minimalConfig();
    (c.bones as unknown[]).push({ chain: 'tail', parent: 'hip', points: [[36, 40]], tip: [36, 46] });
    const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
    delete robe.grid;
    robe.auto = { ...withPolicyMotion(syntheticPolicy(4)), stimulus };
    return c;
  };
  const SAT = 'config.meshes.robe.auto.stimulus';
  const one82 = refusals(() => parseConfig(stimulated({ chain: 'hem', degrees: 25 })));
  const list82 = refusals(() => parseConfig(stimulated([{ chain: 'hem', degrees: 25 }])));
  const tail82 = refusals(() => parseConfig(stimulated({ chain: 'tail', degrees: 25 })));
  const ghost82 = refusals(() => parseConfig(stimulated({ chain: 'ghost', degrees: 25 })));
  const bone82 = refusals(() => parseConfig(stimulated([{ chain: 'chest', degrees: 25 }])));
  const twice82 = refusals(() => parseConfig(stimulated([{ chain: 'hem', degrees: 25 }, { chain: 'hem', degrees: 10 }])));
  // CF82 — the field loads in both forms; a chain the mesh's segments do not name — another chain, no chain, a bone —
  // is CONFIG_NAME_RESOLVES at the field, and a chain named twice is refused.
  say(
    'CF82_A_STIMULUS_LOADS_ONE_OR_A_LIST_AND_A_CHAIN_THE_SEGMENTS_DO_NOT_NAME_IS_REFUSED_BY_NAME_AT_THE_FIELD',
    one82 === null &&
      list82 === null &&
      one75(tail82, 'CONFIG_NAME_RESOLVES', `${SAT}.chain`, 'names "tail", which is a chain this mesh\'s segments do not name; a chain among this mesh\'s segments is required (hem) — a bend of bones the part is not weighted to moves none of it') &&
      one75(ghost82, 'CONFIG_NAME_RESOLVES', `${SAT}.chain`, 'names "ghost", which is not a chain config.bones declares; a chain among this mesh\'s segments is required (hem) — a bend of bones the part is not weighted to moves none of it') &&
      one75(bone82, 'CONFIG_NAME_RESOLVES', `${SAT}[0].chain`) &&
      one75(twice82, 'CONFIG_FIELD_TYPE', `${SAT}[1].chain`),
    `{ hem, 25 } -> ${show75(one82)}; [{ hem, 25 }] -> ${show75(list82)}; planted tail -> ${show75(tail82)}; ghost -> ${show75(ghost82)}; [chest] -> ${show75(bone82)}; hem twice -> ${show75(twice82)}`,
    'issue #196: the bend is measured on the bones the part is weighted to, so a chain its segments do not name has nothing to bend; the compiler resolves every name and refuses a miss by name',
  );

  // CF83 — degrees is a number above 0 and required; 0, a negative, a string, its absence, an empty list, a non-object
  // and an unknown key are each refused at their field.
  const zero83 = refusals(() => parseConfig(stimulated({ chain: 'hem', degrees: 0 })));
  const neg83 = refusals(() => parseConfig(stimulated({ chain: 'hem', degrees: -5 })));
  const text83 = refusals(() => parseConfig(stimulated([{ chain: 'hem', degrees: '25' }])));
  const none83 = refusals(() => parseConfig(stimulated({ chain: 'hem' })));
  const empty83 = refusals(() => parseConfig(stimulated([])));
  const word83 = refusals(() => parseConfig(stimulated('hem')));
  const typo83 = refusals(() => parseConfig(stimulated({ chain: 'hem', degrees: 25, degree: 25 })));
  say(
    'CF83_STIMULUS_DEGREES_IS_A_NUMBER_ABOVE_0_AND_EVERY_MALFORMED_STIMULUS_IS_REFUSED_AT_ITS_FIELD',
    one82 === null &&
      one75(zero83, 'CONFIG_FIELD_TYPE', `${SAT}.degrees`, 'is 0; a number above 0 is required') &&
      one75(neg83, 'CONFIG_FIELD_TYPE', `${SAT}.degrees`, 'is -5; a number above 0 is required') &&
      one75(text83, 'CONFIG_FIELD_TYPE', `${SAT}[0].degrees`, 'is "25"; a number above 0 is required') &&
      one75(none83, 'CONFIG_FIELD_PRESENT', `${SAT}.degrees`) &&
      one75(empty83, 'CONFIG_FIELD_TYPE', SAT, 'is []; { chain, degrees } or a non-empty list of them is required — remove stimulus to declare none') &&
      one75(word83, 'CONFIG_FIELD_TYPE', SAT) &&
      one75(typo83, 'CONFIG_KEY_KNOWN', `${SAT}.degree`),
    `planted 0 -> ${show75(zero83)}; -5 -> ${show75(neg83)}; "25" -> ${show75(text83)}; no degrees -> ${show75(none83)}; [] -> ${show75(empty83)}; "hem" -> ${show75(word83)}; a misspelt key -> ${show75(typo83)}`,
    'issue #196: a bend of 0 measures nothing and a negative one is the other sign, which is measured anyway; no default is guessed for a bend the author did not write',
  );

  // CF84 — issue #251: `turn` loads with a pivot and a depth per part the config attaches (an annotation beside them),
  // and each malformed field is refused at its field: no pivot, a pivot that is not a number, empty depths, a depth
  // for a part nobody attaches, a depth that is not a number, an unknown key, a turn that is not an object.
  const turned84 = (turn: unknown, edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = { ...minimalConfig(), turn };
    edit(c);
    return c;
  };
  const TT = 'config.turn';
  const good84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.6 }, note: 'drafted by propose' })));
  const nopivot84 = refusals(() => parseConfig(turned84({ depths: { face: 0.4 } })));
  const text84 = refusals(() => parseConfig(turned84({ pivot: '0.5', depths: { face: 0.4 } })));
  const empty84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: {} })));
  const ghost84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, ghost: 0.3 } })));
  const nan84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: null } })));
  const typo84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, centre: 0.5 })));
  const word84 = refusals(() => parseConfig(turned84('left')));
  say(
    'CF84_A_TURN_LOADS_AND_EVERY_MALFORMED_TURN_FIELD_IS_REFUSED_AT_ITS_FIELD',
    good84 === null &&
      one75(nopivot84, 'CONFIG_FIELD_PRESENT', `${TT}.pivot`, 'is absent and required') &&
      one75(text84, 'CONFIG_FIELD_TYPE', `${TT}.pivot`, 'is "0.5"; a finite number is required') &&
      one75(empty84, 'CONFIG_FIELD_TYPE', `${TT}.depths`, 'is {}; a non-empty object of part name -> See-through depth_median is required') &&
      one75(ghost84, 'CONFIG_NAME_RESOLVES', `${TT}.depths.ghost`) &&
      one75(nan84, 'CONFIG_FIELD_TYPE', `${TT}.depths.face`, 'is null; a finite number is required') &&
      one75(typo84, 'CONFIG_KEY_KNOWN', `${TT}.centre`) &&
      one75(word84, 'CONFIG_FIELD_TYPE', TT, 'is "left"; an object is required'),
    `{pivot 0.5, depths {face 0.4, robe 0.6}, note} -> ${show75(good84)}; planted: no pivot -> ${show75(nopivot84)}; "0.5" -> ${show75(text84)}; depths {} -> ${show75(empty84)}; ghost -> ${show75(ghost84)}; face null -> ${show75(nan84)}; centre -> ${show75(typo84)}; "left" -> ${show75(word84)}`,
    "issue #251: the turn is a pivot and a depth per part, both stated — no default pivot is guessed and no depth is invented for a part — and a depth for a part nothing draws would carry nothing, so it is refused by name",
  );

  // CF85 — the pivot must lie behind the nearest part. By hand on {face 0.4, robe 0.6}: the nearest is face at 0.4, so
  // 0.4 (the law's denominator 0) and 0.3 (every part against the dial) are refused by name; 0.400001 loads. A config
  // bone named "turn" is the control's name, refused only when the config has a turn.
  const at85 = refusals(() => parseConfig(turned84({ pivot: 0.4, depths: { face: 0.4, robe: 0.6 } })));
  const front85 = refusals(() => parseConfig(turned84({ pivot: 0.3, depths: { face: 0.4, robe: 0.6 } })));
  const just85 = refusals(() => parseConfig(turned84({ pivot: 0.400001, depths: { face: 0.4, robe: 0.6 } })));
  const addTurnBone = (c: Record<string, unknown>): void => {
    c.bones = [...(c.bones as unknown[]), { name: 'turn', parent: 'root', at: [32, 60] }];
  };
  const bone85 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 } }, addTurnBone)));
  const noTurn85 = refusals(() => {
    const c = minimalConfig();
    addTurnBone(c);
    return parseConfig(c);
  });
  say(
    'CF85_A_PIVOT_AT_OR_IN_FRONT_OF_THE_NEAREST_PART_IS_REFUSED_BY_NAME_AND_SO_IS_A_BONE_NAMED_FOR_THE_CONTROL',
    one75(
      at85,
      'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
      `${TT}.pivot`,
      `is 0.4; the nearest part, "face", lies at depth 0.4, and a pivot above that (further back) is required — each part travels (pivot − depth) / (pivot − 0.4) of the control's offset, which has no value at the nearest depth and turns every part against the dial in front of it`,
    ) &&
      one75(front85, 'CONFIG_TURN_PIVOT_BEHIND_NEAREST', `${TT}.pivot`) &&
      just85 === null &&
      one75(bone85, 'CONFIG_TURN_BONE_FREE', 'bone "turn"') &&
      noTurn85 === null,
    `pivot 0.4 -> ${show75(at85)}; 0.3 -> ${show75(front85)}; 0.400001 -> ${show75(just85)}; a bone "turn" with a turn -> ${show75(bone85)}; without one -> ${show75(noTurn85)}`,
    "issue #251: the fraction law (pivot − depth) / (pivot − nearest) has no value when the pivot is the nearest depth and points every part against the dial in front of it, so the bad pivot is refused by the rule's name, not clamped",
  );

  {
    const roles = { face: 'surface' };
    const dense = refusals(() => parseConfig(turned84({ roles, grid: [2, 2], counter: 0 })));
    const hole = [2];
    hole.length = 2;
    const sparse = refusals(() => parseConfig(turned84({ roles, grid: hole })));
    Object.setPrototypeOf(hole, [2, 2]);
    const inherited = refusals(() => parseConfig(turned84({ roles, grid: { face: hole } })));
    const record = refusals(() => parseConfig(turned84({ roles: { face: 'unit', 'x-test': 'counter' } })));
    say(
      'CF1856_TURN_GRID_DIMENSIONS_AND_CARRIER_ROLES_MUST_BE_DECLARED',
      dense === null && one75(sparse, 'CONFIG_FIELD_TYPE', 'config.turn.grid') &&
        one75(inherited, 'CONFIG_FIELD_TYPE', 'config.turn.grid.face') &&
        one75(record, 'CONFIG_TURN_SURFACE_REQUIRED', 'config.turn.roles'),
      `dense and zero counter ${show75(dense)}; sparse ${show75(sparse)}; inherited ${show75(inherited)}; record ${show75(record)}`,
      'only an own grid index supplies a dimension, and a project record cannot supply a surface or counter role',
    );
  }

  {
    const finite = refusals(() => parseConfig(turned84({ pivot: 1e308, depths: { face: 0, robe: 1e308 } })));
    const span = refusals(() => parseConfig(turned84({ pivot: 1e308, depths: { face: -1e308 } })));
    const fraction = refusals(() => parseConfig(turned84({ pivot: Number.MIN_VALUE, depths: { face: 0, robe: 1 } })));
    const prototypeDepth = (pivot: number): PartsError | null => refusals(() => parseConfig({
      ...minimalConfig(),
      assemble: { rig_scale: 1, plan: [['__proto__', 'head', 'face']] },
      meshes: {},
      regions: { ['__proto__']: 'head' },
      motion: { duration: 4, tracks: [] },
      turn: { pivot, depths: { ['__proto__']: 0 } },
    }));
    const validPrototypeDepth = prototypeDepth(1);
    const invalidPrototypeDepth = prototypeDepth(0);
    say(
      'CF1856_LEGACY_TURN_DEPTHS_REQUIRE_FINITE_NORMALIZATION_FOR_EACH_PART',
      finite === null && validPrototypeDepth === null &&
        one75(span, 'CONFIG_FIELD_TYPE', 'config.turn.pivot') &&
        one75(fraction, 'CONFIG_FIELD_TYPE', 'config.turn.depths.robe') &&
        one75(invalidPrototypeDepth, 'CONFIG_TURN_PIVOT_BEHIND_NEAREST', 'config.turn.pivot'),
      `large finite ${show75(finite)}; span overflow ${show75(span)}; fraction overflow ${show75(fraction)}; prototype name ${show75(validPrototypeDepth)} / ${show75(invalidPrototypeDepth)}`,
      'the turn law needs a representable span and fractions, and every own depth participates in selecting the nearest part',
    );
  }

  {
    const faceDepths = (depths: unknown): Check['problems'] => {
      const check = new Check();
      const animations = { file: 'motion.json', table: { turn: { tracks: [{ keys: [{ derive: { degrees: 1 } }] }] } } };
      checkFaceAnimationBand(check, animations, false, { depths }, new Set(['face', 'hair_back']));
      return check.problems;
    };
    const own = faceDepths({ face: 0, hair_back: 1 });
    const inherited: { face: number } = Object.create({ hair_back: 1 });
    inherited.face = 0;
    const problems = faceDepths(inherited);
    say(
      'CF1856_FACE_ANIMATION_REQUIRES_OWN_DEPTHS_FOR_ATTACHED_HEAD_PARTS',
      own.length === 0 && problems.length === 1 &&
        problems[0].code === 'CONFIG_TURN_REQUIRED' && problems[0].object === 'config.turn.depths.hair_back',
      `own depths ${own.length} problems; inherited depth ${problems.map((p) => `${p.code} ${p.object}`).join('; ')}`,
      'a depth inherited by the JavaScript object never becomes a declared depth for a turn animation',
    );
  }

  // CF86 — issue #436: turn.deform overrides any entry in FACE_DEFORM_FRACTIONS; a value outside FACE_DEFORM_RANGES is
  // refused by name (CONFIG_TURN_DEFORM_RANGE), an unknown key by CONFIG_KEY_KNOWN, and a valid override loads and
  // resolves.
  const okDeform86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { tilt_mid_y: -0.005, turn_mid_x: -0.007, note: 'custom fraction' } })));
  const outLow86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { tilt_mid_y: -0.05 } })));
  const outHigh86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { turn_ear_x: 2.0 } })));
  const unknownDeform86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { no_such_fraction: 0.001 } })));
  const resolved86 = resolveFaceDeformFractions({ tilt_mid_y: -0.005 });
  const rangeKeysMatch86 = Object.keys(FACE_DEFORM_FRACTIONS).every((k) => {
    const [lo, hi] = FACE_DEFORM_RANGES[k as keyof typeof FACE_DEFORM_FRACTIONS];
    const d = FACE_DEFORM_FRACTIONS[k as keyof typeof FACE_DEFORM_FRACTIONS];
    return d >= lo && d <= hi;
  });
  say(
    'CF86_TURN_DEFORM_ACCEPTS_OVERRIDES_IN_RANGE_AND_REFUSES_OUT_OF_RANGE_BY_NAME',
    okDeform86 === null &&
      one75(outLow86, 'CONFIG_TURN_DEFORM_RANGE', 'config.turn.deform.tilt_mid_y', 'is -0.05; a per-degree fraction in [-0.02, 0] is required (default -0.0047)') &&
      one75(outHigh86, 'CONFIG_TURN_DEFORM_RANGE', 'config.turn.deform.turn_ear_x', 'is 2; a per-degree fraction in [0, 1.5] is required (default 0.85)') &&
      one75(unknownDeform86, 'CONFIG_KEY_KNOWN', 'config.turn.deform.no_such_fraction') &&
      resolved86.tilt_mid_y === -0.005 &&
      resolved86.turn_mid_x === FACE_DEFORM_FRACTIONS.turn_mid_x &&
      rangeKeysMatch86 &&
      typeof applyFaceSurfaceDeform === 'function',
    `in range -> ${show75(okDeform86)}; tilt_mid_y -0.05 -> ${show75(outLow86)}; turn_ear_x 2.0 -> ${show75(outHigh86)}; unknown -> ${show75(unknownDeform86)}; defaults inside ranges: ${rangeKeysMatch86}`,
    'issue #436: the Set B x2.5 per-degree fractions live in FACE_DEFORM_FRACTIONS with explicit [min, max] bounds in FACE_DEFORM_RANGES, and an override outside those bounds is refused by CONFIG_TURN_DEFORM_RANGE',
  );

  // CF87 — issue #472: single-plate rated band is ±15° yaw / ±12° pitch (FACE_RATED_BAND). Declaring turn.band or
  // animations_from turn/tilt derive.degrees above that without an assemble.alternates entry covering "face" is refused
  // by CONFIG_FACE_BAND_EXCEEDED; declaring an alternate face set accepts the wider band.
  const bandDir87 = temp('cf87-face-band');
  try {
    const okBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 15, pitch: 12 } })));
    const numBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: 30 })));
    const yawBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 20, pitch: 12 } })));
    const pitchBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 15, pitch: 25 } })));
    const altCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 30, pitch: 25 } });
    (altCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'three_quarter', parts: ['face'] }];
    const okAltBand87 = refusals(() => parseConfig(altCfg87));
    const hiddenAltCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 30, pitch: 25 } });
    (hiddenAltCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'faceless', hides: ['face'] }];
    const hiddenAltBand87 = refusals(() => parseConfig(hiddenAltCfg87));
    const animOverPath87 = join(bandDir87, 'over.motion.json');
    writeFileSync(
      animOverPath87,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 3,
            tracks: [{ group: 'features', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -30, depth: 36 } }, { t: 1.5, v: [0] }, { t: 3, derive: { kind: 'yaw', degrees: 30, depth: 36 } }] }],
          },
          tilt: {
            duration: 2.5,
            tracks: [{ group: 'features', property: 'translatey', keys: [{ t: 0, derive: { kind: 'pitch', degrees: -25, depth: 34 } }, { t: 1.25, v: [0] }, { t: 2.5, derive: { kind: 'pitch', degrees: 25, depth: 34 } }] }],
          },
        },
      }),
    );
    const animSinglePath87 = join(bandDir87, 'single.config.json');
    const animSingleCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (animSingleCfg87.motion as Record<string, unknown>).animations_from = 'over.motion.json';
    writeFileSync(animSinglePath87, JSON.stringify(animSingleCfg87));
    const animSingleRef87 = refusals(() => loadConfigAndAnimations(animSinglePath87));
    const animAltPath87 = join(bandDir87, 'alt.config.json');
    const animAltCfg87 = structuredClone(animSingleCfg87);
    (animAltCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'three_quarter', parts: ['face'] }];
    writeFileSync(animAltPath87, JSON.stringify(animAltCfg87));
    const animAltOk87 = refusals(() => loadConfigAndAnimations(animAltPath87));
    say(
      'CF87_SINGLE_PLATE_FACE_BAND_EXCEEDING_15_YAW_OR_12_PITCH_IS_REFUSED_UNLESS_AN_ALTERNATE_FACE_SET_IS_DECLARED',
      okBand87 === null &&
        one75(numBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±30° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        one75(yawBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±20° / pitch ±12° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        one75(pitchBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±15° / pitch ±25° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        okAltBand87 === null &&
        hiddenAltBand87 !== null &&
        hiddenAltBand87.problems.some((p) => p.code === 'CONFIG_FACE_BAND_EXCEEDED') &&
        animSingleRef87 !== null &&
        animSingleRef87.problems.filter((p) => p.code === 'CONFIG_FACE_BAND_EXCEEDED').length === 2 &&
        animAltOk87 === null &&
        FACE_RATED_YAW_BAND === 15 &&
        FACE_RATED_PITCH_BAND === 12,
      `band {15,12} -> ${show75(okBand87)}; band 30 -> ${show75(numBand87)}; yaw 20 -> ${show75(yawBand87)}; pitch 25 -> ${show75(pitchBand87)}; animations ±30/±25 without alt -> ${show75(animSingleRef87)}; with alt covering face -> ${show75(animAltOk87)}`,
      'issue #472: one front-facing face plate is rated to ±15° yaw / ±12° pitch; a config or motion file requesting a wider band without an alternate face set is refused by CONFIG_FACE_BAND_EXCEEDED naming the angle, the limit and the remedy',
    );

    // CF88 — issue #477: an ear track in animations_from turn/tilt with derive.depth in EAR_DEPTH_RANGE ([-50, 0]) loads,
    // and one outside [-50, 0] is refused by CONFIG_TURN_EAR_DEPTH_RANGE naming the value found and the allowed range.
    const earOkMotionPath88 = join(bandDir87, 'ear_ok.motion.json');
    writeFileSync(
      earOkMotionPath88,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 1.5,
            tracks: [{ group: 'ears', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: { ear_r: -14, ear_l: -14 } } }, { t: 0.75, v: [0] }, { t: 1.5, derive: { kind: 'yaw', degrees: 15, depth: { ear_r: -14, ear_l: -14 } } }] }],
          },
        },
      }),
    );
    const earOkCfgPath88 = join(bandDir87, 'ear_ok.config.json');
    const earOkCfg88 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (earOkCfg88.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(earOkCfgPath88, JSON.stringify(earOkCfg88));
    const earOk88 = refusals(() => loadConfigAndAnimations(earOkCfgPath88));

    const earBadMotionPath88 = join(bandDir87, 'ear_bad.motion.json');
    writeFileSync(
      earBadMotionPath88,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 1.5,
            tracks: [{ group: 'ears', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: 20 } }, { t: 0.75, v: [0] }, { t: 1.5, derive: { kind: 'yaw', degrees: 15, depth: { ear_r: -80, ear_l: -14 } } }] }],
          },
        },
      }),
    );
    const earBadCfgPath88 = join(bandDir87, 'ear_bad.config.json');
    const earBadCfg88 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (earBadCfg88.motion as Record<string, unknown>).animations_from = 'ear_bad.motion.json';
    writeFileSync(earBadCfgPath88, JSON.stringify(earBadCfg88));
    const earBad88 = refusals(() => loadConfigAndAnimations(earBadCfgPath88));
    const earBadProblems88 = earBad88?.problems.filter((p) => p.code === 'CONFIG_TURN_EAR_DEPTH_RANGE') ?? [];
    say(
      'CF88_TURN_EAR_DEPTH_IN_RANGE_LOADS_AND_OUT_OF_RANGE_IS_REFUSED_BY_NAME',
      earOk88 === null &&
        earBadProblems88.length === 2 &&
        earBadProblems88[0]?.detail === 'is 20; an ear depth in [-50, 0] (at or behind the head pivot) is required' &&
        earBadProblems88[1]?.detail === 'is -80; an ear depth in [-50, 0] (at or behind the head pivot) is required' &&
        JSON.stringify(EAR_DEPTH_RANGE) === JSON.stringify([-50, 0]),
      `depth -14 -> ${show75(earOk88)}; depth 20 & -80 -> ${show75(earBad88)}`,
      'issue #477: an authored ear derive.depth in [-50, 0] loads, and a depth outside [-50, 0] is refused by CONFIG_TURN_EAR_DEPTH_RANGE naming the value found and the allowed interval',
    );

    // CF89 — issue #478: animations_from with turn/tilt derive keys requires config.turn (CONFIG_TURN_REQUIRED) and
    // requires any attached head part (face, hair_front, hair_back) to appear in config.turn.depths; turn.head.pivot
    // loads when behind the nearest part and is refused by CONFIG_TURN_PIVOT_BEHIND_NEAREST when at or in front of it.
    const noTurnCfgPath89 = join(bandDir87, 'no_turn.config.json');
    const noTurnCfg89 = minimalConfig() as Record<string, unknown>;
    (noTurnCfg89.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(noTurnCfgPath89, JSON.stringify(noTurnCfg89));
    const noTurnRef89 = refusals(() => loadConfigAndAnimations(noTurnCfgPath89));

    const missingHeadPartCfgPath89 = join(bandDir87, 'missing_head_part.config.json');
    const missingHeadPartCfg89 = turned84({ pivot: 0.6, depths: { face: 0.4 } });
    (missingHeadPartCfg89.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(missingHeadPartCfgPath89, JSON.stringify(missingHeadPartCfg89));
    const missingHeadPartRef89 = refusals(() => loadConfigAndAnimations(missingHeadPartCfgPath89));

    const headPivotOk89 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.6 } })));
    const headPivotBad89 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.4 } })));
    const deformKeys89 = Object.keys(FACE_DEFORM_FRACTIONS);
    say(
      'CF89_TURN_SLIDER_DERIVE_REQUIRES_CONFIG_TURN_AND_ATTACHED_HEAD_DEPTHS_AND_VALIDATES_HEAD_PIVOT',
      one75(
        noTurnRef89,
        'CONFIG_TURN_REQUIRED',
        'config.turn',
        "is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys; copy the turn block propose drafted into config.turn so the head pivot and each head part's depth are declared",
      ) &&
        one75(
          missingHeadPartRef89,
          'CONFIG_TURN_REQUIRED',
          'config.turn.depths.hair_back',
          'is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys and "hair_back" is attached; include "hair_back"\'s See-through depth_median in config.turn.depths so the head pivot and fraction are defined',
        ) &&
        headPivotOk89 === null &&
        one75(
          headPivotBad89,
          'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
          'config.turn.head.pivot',
          'is 0.4; the nearest part, "face", lies at depth 0.4, and a head pivot above that (further back) is required',
        ) &&
        !deformKeys89.includes('turn_hair_back_cheek_x'),
      `no config.turn -> ${show75(noTurnRef89)}; missing hair_back depth -> ${show75(missingHeadPartRef89)}; head.pivot 0.6 -> ${show75(headPivotOk89)}; head.pivot 0.4 -> ${show75(headPivotBad89)}; turn_hair_back_cheek_x in FACE_DEFORM_FRACTIONS=${deformKeys89.includes('turn_hair_back_cheek_x')}`,
      'issue #478: face turn/tilt derive keys require config.turn and depths for attached face/hair_front/hair_back (CONFIG_TURN_REQUIRED), turn.head.pivot is checked behind the nearest part (CONFIG_TURN_PIVOT_BEHIND_NEAREST), and turn_hair_back_cheek_x is removed from FACE_DEFORM_FRACTIONS',
    );

    // CF90 — issue #479: turn.radius, turn.surface.radius and turn.head.radius accept positive numbers and refuse 0 / negative / unknown keys.
    const radOkTop90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, radius: 53 })));
    const radOkSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: 106.5 } })));
    const radOkHead90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.6, radius: 80 } })));
    const radZero90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, radius: 0 })));
    const radNegSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: -10 } })));
    const radUnkSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: 53, extra: 1 } })));
    say(
      'CF90_TURN_SURFACE_RADIUS_VALIDATES_POSITIVE_AND_REFUSES_NON_POSITIVE_OR_UNKNOWN_KEYS',
      radOkTop90 === null &&
        radOkSurf90 === null &&
        radOkHead90 === null &&
        one75(radZero90, 'CONFIG_FIELD_TYPE', 'config.turn.radius', 'is 0; a number above 0 is required') &&
        one75(radNegSurf90, 'CONFIG_FIELD_TYPE', 'config.turn.surface.radius', 'is -10; a number above 0 is required') &&
        one75(
          radUnkSurf90,
          'CONFIG_KEY_KNOWN',
          'config.turn.surface.extra',
          'is not a field here; known: radius — a project\'s own record goes under a key beginning "x-" (any JSON, read by nothing), a remark under note or <name>_note (a string)',
        ),
      `radius 53 -> ${show75(radOkTop90)}; surface.radius 106.5 -> ${show75(radOkSurf90)}; head.radius 80 -> ${show75(radOkHead90)}; radius 0 -> ${show75(radZero90)}; surface.radius -10 -> ${show75(radNegSurf90)}; surface.extra -> ${show75(radUnkSurf90)}`,
      'issue #479: config.turn accepts positive radius, surface.radius and head.radius for the cylinder face projection and refuses non-positive values (CONFIG_FIELD_TYPE) or unknown surface keys (CONFIG_KEY_KNOWN)',
    );

    // CF91 — issue #473: an attachment track key {"t": …, "set": "<name>" | null} in motion.animations_from loads when
    // the named alternate set covers the track's slot (or is null on a declared slot), and is refused by
    // CONFIG_SET_COVERS_SLOT when the set does not cover the slot, is undeclared, or sits on a non-attachment track.
    const setMotionOkPath91 = join(bandDir87, 'set_ok.motion.json');
    writeFileSync(
      setMotionOkPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'face', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 0.5, set: null }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setCfg91 = (motionFile: string): string => {
      const p = join(bandDir87, `${motionFile}.config.json`);
      const cfg = minimalConfig() as Record<string, unknown>;
      (cfg.assemble as Record<string, unknown>).alternates = [{ name: 'a', parts: ['face'] }];
      (cfg.motion as Record<string, unknown>).animations_from = motionFile;
      writeFileSync(p, JSON.stringify(cfg));
      return p;
    };
    const setOk91 = refusals(() => loadConfigAndAnimations(setCfg91('set_ok.motion.json')));

    const setUncoveredPath91 = join(bandDir87, 'set_uncovered.motion.json');
    writeFileSync(
      setUncoveredPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'robe', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setUncovered91 = refusals(() => loadConfigAndAnimations(setCfg91('set_uncovered.motion.json')));

    const setUndeclaredPath91 = join(bandDir87, 'set_undeclared.motion.json');
    writeFileSync(
      setUndeclaredPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'face', property: 'attachment', keys: [{ t: 0, set: 'no_such' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setUndeclared91 = refusals(() => loadConfigAndAnimations(setCfg91('set_undeclared.motion.json')));

    const setWrongPropPath91 = join(bandDir87, 'set_wrong_prop.motion.json');
    writeFileSync(
      setWrongPropPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ bone: 'head', property: 'rotate', keys: [{ t: 0, set: 'a' }] }],
          },
        },
      }),
    );
    const setWrongProp91 = refusals(() => loadConfigAndAnimations(setCfg91('set_wrong_prop.motion.json')));
    say(
      'CF91_ATTACHMENT_TRACK_SET_KEY_LOADS_ON_COVERED_SLOT_AND_REFUSES_UNCOVERED_OR_UNDECLARED_SET_WITH_CONFIG_SET_COVERS_SLOT',
      setOk91 === null &&
        one75(
          setUncovered91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setUncoveredPath91}).animations.speak.tracks[0].keys[0].set`,
          'names alternate set "a" on slot "robe", which set "a" does not cover (set "a" covers: "face"); add "robe" to that set\'s parts (or hides) in config.assemble.alternates, or key a slot the set covers',
        ) &&
        one75(
          setUndeclared91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setUndeclaredPath91}).animations.speak.tracks[0].keys[0].set`,
          'names alternate set "no_such" for slot "face", which config.assemble.alternates does not declare (declared sets: "a")',
        ) &&
        one75(
          setWrongProp91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setWrongPropPath91}).animations.speak.tracks[0].keys[0].set`,
          'is "a" on a "rotate" track; a "set" key belongs on a slot attachment track ({"slot": "<part>", "property": "attachment", "keys": [{"t": …, "set": "<name>" | null}]})',
        ),
      `covered slot -> ${show75(setOk91)}; uncovered slot "robe" -> ${show75(setUncovered91)}; undeclared set -> ${show75(setUndeclared91)}; non-attachment track -> ${show75(setWrongProp91)}`,
      'issue #473: an attachment track key {"t": …, "set": "<name>" | null} in motion.animations_from resolves against config.assemble.alternates and fails with CONFIG_SET_COVERS_SLOT when the set does not cover the track\'s slot, is undeclared, or sits on a non-attachment track',
    );

    // CF92 — issue #476: a gesture subset set over a limb chain carries `drawn` only on bones ridden by its covered parts
    // (CONFIG_SET_COVERS_BONE on an uncovered bone) and must cover all segments of the limb at the base's joints without
    // naming the unsplit `from` layer, omitting a segment, or declaring custom polygon `cuts` (CONFIG_LIMB_SET_JOINTS).
    const gestureLimbCfg92 = (alt: Record<string, unknown>): Record<string, unknown> => {
      const c = JSON.parse(JSON.stringify(minimalConfig())) as Record<string, unknown>;
      const ass = c.assemble as Record<string, unknown>;
      ass.plan = [...(ass.plan as Array<[string, string, string]>), ['arm', 'full', 'handwear-r']];
      ass.alternates = [alt];
      c.bones = [
        ...(c.bones as Array<Record<string, unknown>>),
        { chain: 'arm_r', parent: 'hip', points: [[15, 16], [15, 28], [15, 40]], tip: [15, 50] },
      ];
      c.limbs = {
        arm_r: {
          segments: [
            { part: 'upperarm_r', from: 'arm', bone: 'arm_r0' },
            { part: 'forearm_r', from: 'arm', bone: 'arm_r1', joint: 'elbow' },
            { part: 'hand_r', from: 'arm', bone: 'arm_r2', joint: 'wrist' },
          ],
        },
      };
      c.regions = {
        ...(c.regions as Record<string, string>),
        upperarm_r: 'arm_r0',
        forearm_r: 'arm_r1',
        hand_r: 'arm_r2',
      };
      return c;
    };
    const gestureOk92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r', 'hand_r'],
          drawn: { arm_r0: -45, arm_r1: 0, arm_r2: 45 },
        }),
      ),
    );
    const gestureUncoveredBone92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r', 'hand_r'],
          drawn: { arm_r0: -45, hip: 10 },
        }),
      ),
    );
    const gestureUnsplitFrom92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['arm'],
        }),
      ),
    );
    const gesturePartialLimb92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r'],
        }),
      ),
    );
    const gestureCustomCut92 = refusals(() => {
      const cutEntry = { from: 'face', into: 'chin', polygon: [[0, 0], [10, 0], [10, 10]], draw: 'front', overlap: 0 };
      const c = gestureLimbCfg92({
        name: 'wave',
        source: 'wave.png',
        full: 'full_wave',
        head: 'head_wave',
        parts: ['upperarm_r', 'forearm_r', 'hand_r'],
        cuts: [cutEntry],
      });
      (c.assemble as Record<string, unknown>).cuts = [cutEntry];
      (c.regions as Record<string, string>).chin = 'head';
      return parseConfig(c);
    });
    say(
      'CF92_GESTURE_LIMB_SUBSET_SET_ACCEPTS_COVERED_BONES_AND_REFUSES_UNCOVERED_DRAWN_BONE_OR_NON_BASE_LIMB_CUTS',
      gestureOk92 === null &&
        one75(
          gestureUncoveredBone92,
          'CONFIG_SET_COVERS_BONE',
          'config.assemble.alternates[0].drawn.hip',
          'names "hip", which alternate set "wave" does not cover (covered bones: "arm_r0", "arm_r1", "arm_r2"); a subset set may state drawn angles only for the bones its covered parts ride',
        ) &&
        one75(
          gestureUnsplitFrom92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].parts[0]',
          'names "arm", which config.limbs.arm_r cuts at the base\'s joints into "upperarm_r", "forearm_r", "hand_r"; a gesture set covers the limb chain\'s segment parts at the base\'s joints, not the unsplit layer',
        ) &&
        one75(
          gesturePartialLimb92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].parts',
          'covers ["upperarm_r", "forearm_r"] of config.limbs.arm_r, which cuts at the base\'s joints into ["upperarm_r", "forearm_r", "hand_r"]; a gesture set over a limb chain must cover all 3 of its segment parts so it is cut at the base\'s joints',
        ) &&
        one75(
          gestureCustomCut92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].cuts',
          'declares custom polygon cuts on a gesture set covering config.limbs.arm_r; a gesture set is cut at the base\'s joints and declares no cuts of its own',
        ),
      `valid gesture set -> ${show75(gestureOk92)}; uncovered bone "hip" -> ${show75(gestureUncoveredBone92)}; unsplit from "arm" -> ${show75(gestureUnsplitFrom92)}; partial limb segments -> ${show75(gesturePartialLimb92)}; custom cut on limb set -> ${show75(gestureCustomCut92)}`,
      'issue #476: a subset set over a limb chain accepts drawn angles on the chain\'s covered bones and refuses drawn on an uncovered bone (CONFIG_SET_COVERS_BONE) or any limb set whose cuts are not the base\'s joints (CONFIG_LIMB_SET_JOINTS)',
    );
  } finally {
    rmSync(bandDir87, { recursive: true, force: true });
  }

  // CF93 — issue #791: turnMovingPartPair(cfg) returns null when cfg.turn is absent and, when present, classifies
  // moving pairs (surface vs unit/rear/physics, two "unit" meshes on their own <part>_unit carriers even when both
  // bind only "head", different unitDepths or bones, physics chain over another part, or different 1D depths) vs
  // still pairs (two non-turn parts on the same bone, or two "unit" regions bound to the same bone), while treating
  // an incomplete assemble-door mesh entry without bindings as binding nothing rather than throwing.
  const noTurnPred93 = turnMovingPartPair({});
  const rolePred93 = turnMovingPartPair({
    bones: [
      { name: 'head', parent: 'root', at: [20, 20] },
      { name: 'eye_r', parent: 'head', at: [16, 18] },
      { name: 'eye_l', parent: 'head', at: [24, 18] },
      { chain: 'bang', parent: 'head', points: [[20, 12], [20, 20]], tip: [20, 28] },
    ],
    regions: {
      topwear: 'root',
      neckwear: 'root',
      face: 'head',
      eyewhite_r: 'eye_r',
      lash_r: 'eye_r',
      eyewhite_l: 'eye_l',
      hair_back: 'head',
    },
    meshes: {
      hair_front: { grid: 8, r: 4, segments: ['bang'] },
      ahoge: { grid: 8, r: 4, segments: ['head'] },
      ribbon: { grid: 8, r: 4, segments: ['head'] },
    },
    constraints: [{ type: 'physics', name: 'bang0_phys', bone: 'bang0', rotate: 1, strength: 50 }],
    turn: {
      pivot: 55,
      roles: {
        face: 'surface',
        eyewhite_r: 'unit',
        lash_r: 'unit',
        eyewhite_l: 'unit',
        hair_front: 'unit',
        ahoge: 'unit',
        ribbon: 'unit',
        hair_back: 'rear',
      },
    },
  });
  const incompleteMeshPred93 = turnMovingPartPair({
    regions: { face: 'head' },
    meshes: { hair_front: {} as never },
    turn: { roles: { face: 'surface', hair_front: 'unit' } },
  });
  const depthPred93 = turnMovingPartPair({
    regions: { face: 'head', hair_back: 'head', brow_r: 'head' },
    turn: { pivot: 0.8, depths: { face: 0.4, brow_r: 0.4, hair_back: 0.7 } },
  });
  say(
    'CF93_TURN_MOVING_PART_PAIR_CLASSIFIES_MOVING_AND_STILL_PAIRS_FROM_ROLES_DEPTHS_AND_PHYSICS',
    noTurnPred93 === null &&
      rolePred93 !== null &&
      rolePred93('face', 'hair_front') === true &&
      rolePred93('face', 'eyewhite_r') === true &&
      rolePred93('face', 'hair_back') === true &&
      rolePred93('hair_front', 'topwear') === true &&
      rolePred93('ahoge', 'ribbon') === true &&
      rolePred93('eyewhite_r', 'eyewhite_l') === true &&
      rolePred93('eyewhite_r', 'lash_r') === false &&
      rolePred93('topwear', 'neckwear') === false &&
      rolePred93('face', 'face') === false &&
      incompleteMeshPred93 !== null &&
      incompleteMeshPred93('face', 'hair_front') === true &&
      depthPred93 !== null &&
      depthPred93('face', 'hair_back') === true &&
      depthPred93('face', 'brow_r') === false,
    `no turn -> ${String(noTurnPred93)}; surface/unit=${String(rolePred93?.('face', 'hair_front'))}, surface/rear=${String(rolePred93?.('face', 'hair_back'))}, physics/still=${String(rolePred93?.('hair_front', 'topwear'))}, unitMesh(head)/unitMesh(head)=${String(rolePred93?.('ahoge', 'ribbon'))}, unit(eye_r)/unit(eye_l)=${String(rolePred93?.('eyewhite_r', 'eyewhite_l'))}, unit(eye_r)/unit(eye_r)=${String(rolePred93?.('eyewhite_r', 'lash_r'))}, still/still=${String(rolePred93?.('topwear', 'neckwear'))}, incomplete mesh={} -> ${String(incompleteMeshPred93?.('face', 'hair_front'))}; 1D depths 0.4 vs 0.7=${String(depthPred93?.('face', 'hair_back'))}, 0.4 vs 0.4=${String(depthPred93?.('face', 'brow_r'))}`,
    'issue #791: which part pairs move relative to each other in a turn is defined in one place from the config sections the rig stage reads (turn roles/depths, per-part <part>_unit mesh carriers and physics chains), returning null when no turn is declared',
  );

  // CF125 — issue #242: config.scene is an object with no field. {} and one holding only a record and an annotation
  // load, through the full loader and plain assemble's door alike; `true` is not an object; a field — here the
  // contacts a later issue may add — is refused by name, at both doors.
  const sceneCfg = (scene: unknown): Record<string, unknown> => ({ ...minimalConfig(), scene });
  const early125 = (scene: unknown): PartsError | null => refusals(() => parseEarlyConfig({ ...minimalConfig(), seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8] }, scene }, 'assemble'));
  const empty125 = refusals(() => parseConfig(sceneCfg({})));
  const doors125 = refusals(() => parseConfig(sceneCfg({ note: 'the room is painted', 'x-why': { by: 'selftest' } })));
  const bool125 = refusals(() => parseConfig(sceneCfg(true)));
  const field125 = refusals(() => parseConfig(sceneCfg({ contacts: [['hand_r', 'hip']] })));
  const earlyEmpty125 = early125({});
  const earlyField125 = early125({ contacts: [] });
  say(
    'CF125_THE_SCENE_DECLARATION_IS_AN_OBJECT_WITH_NO_FIELD_AND_A_FIELD_IN_IT_IS_REFUSED_BY_NAME_AT_BOTH_DOORS',
    empty125 === null &&
      doors125 === null &&
      one75(bool125, 'CONFIG_FIELD_TYPE', 'config.scene', 'is true; an object is required — {} declares the painting a scene') &&
      one75(field125, 'CONFIG_KEY_KNOWN', 'config.scene.contacts') &&
      (field125?.problems[0].detail.startsWith('is not a field here; scene takes no field — {} is the whole declaration') ?? false) &&
      earlyEmpty125 === null &&
      one75(earlyField125, 'CONFIG_KEY_KNOWN', 'config.scene.contacts'),
    `{} -> ${show75(empty125)}; {note, x-why} -> ${show75(doors125)}; true -> ${show75(bool125)}; {contacts} -> ${show75(field125)}; at the assemble door: {} -> ${show75(earlyEmpty125)}, {contacts} -> ${show75(earlyField125)}`,
    "issue #242: the figure and its threshold are derived, so the declaration has nothing to choose; an object, not true, so a later field adds to it without changing what a config that has it means — and until then a field in it is a typo or a wish, refused by name",
  );

  // CF245 — issue #256: a plan entry and an extend entry may take an author-made layer, `author:<label>`; an
  // `author:` name with a label that is no part name, and a word that is neither a v3 tag nor that form, are
  // refused by name, the first saying what the label must be and the second naming the author form.
  const authored245 = (tag: string, extendTag = 'back hair'): Record<string, unknown> => {
    const c = minimalConfig();
    const a = c.assemble as { plan: unknown[]; extend_below_crop: Array<Record<string, unknown>> };
    a.plan = [...a.plan, ['hand', 'full', tag]];
    a.extend_below_crop = [{ part: 'hair_back', run: 'full', tag: extendTag }];
    (c.regions as Record<string, string>).hand = 'hip';
    return c;
  };
  const good245 = refusals(() => parseConfig(authored245('author:hand')));
  const extend245 = refusals(() => parseConfig(authored245('author:hand', 'author:lock')));
  const empty245 = refusals(() => parseConfig(authored245('author:')));
  const dot245 = refusals(() => parseConfig(authored245('author:.hand')));
  const bare245 = refusals(() => parseConfig(authored245('hand')));
  const at245 = 'config.assemble.plan[4] tag';
  say(
    'CF245_A_PLAN_MAY_TAKE_AN_AUTHOR_MADE_LAYER_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
    good245 === null &&
      extend245 === null &&
      one75(empty245, 'CONFIG_TAG_KNOWN', at245) &&
      (empty245?.problems[0].detail.endsWith(`; after "author:", ${AUTHOR_LABEL_RULE}`) ?? false) &&
      one75(dot245, 'CONFIG_TAG_KNOWN', at245) &&
      one75(bare245, 'CONFIG_TAG_KNOWN', at245) &&
      (bare245?.problems[0].detail.endsWith('— or "author:<label>" for a layer the author made') ?? false),
    `["hand", "full", "author:hand"] -> ${show75(good245)}; extend tag "author:lock" -> ${show75(extend245)}; "author:" -> ${show75(empty245)}; "author:.hand" -> ${show75(dot245)}; "hand" -> ${show75(bare245)}`,
    'issue #256: an author who splits a layer by hand had no tag to give it and borrowed an unused See-through one; the author form is admitted, and a label that could not be a part name is refused rather than trimmed into one',
  );
  // CF126 — issue #284: meshes.<part>.influences, the lattice and contour modes' cut. maxInfluences is a whole number
  // at or above 1 or null (no cap), floor "cut" or "continuous"; either may be absent, but not both; beside auto it is
  // refused by name, since the automatic mode states its cap and floor in auto.influences.
  const IAT = 'config.meshes.robe.influences';
  const capped = (influences: unknown, mode: 'grid' | 'contour' | 'auto' = 'grid'): PartsError | null =>
    refusals(() =>
      parseConfig(
        (() => {
          const c = minimalConfig();
          const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
          if (mode !== 'grid') delete robe.grid;
          if (mode === 'contour') robe.contour = { tolerance: 0, margin: 1, spacing: 4 };
          if (mode === 'auto') robe.auto = withPolicyMotion(syntheticPolicy(4));
          robe.influences = influences;
          return c;
        })(),
      ),
    );
  const loads126 = [
    capped({ maxInfluences: 5 }),
    capped({ maxInfluences: null, floor: 'continuous' }),
    capped({ floor: 'cut', note: 'today, written out' }),
    capped({ maxInfluences: 1, 'x-why': { by: 'selftest' } }, 'contour'),
    capped({ maxInfluences: null, floor: 'continuous' }, 'contour'),
  ];
  const zero126 = capped({ maxInfluences: 0 });
  const half126 = capped({ maxInfluences: 4.5 });
  const word126 = capped({ maxInfluences: 'none' });
  const text126 = capped({ maxInfluences: '5' });
  const floor126 = capped({ floor: 'smooth' });
  const empty126 = capped({});
  const typo126 = capped({ maxInfluence: 5 });
  const bare126 = capped(5);
  const auto126 = capped({ maxInfluences: 5 }, 'auto');
  const CAP_NEED = 'an integer at or above 1, or null (no cap: every bone the mesh\'s segments name), is required';
  say(
    'CF126_A_MESHS_DECLARED_CAP_AND_FLOOR_FORM_LOAD_IN_THE_LATTICE_AND_CONTOUR_MODES_AND_EACH_MALFORMED_ONE_IS_REFUSED_BY_NAME',
    loads126.every((e) => e === null) &&
      one75(zero126, 'CONFIG_FIELD_TYPE', `${IAT}.maxInfluences`, `is 0; ${CAP_NEED}`) &&
      one75(half126, 'CONFIG_FIELD_TYPE', `${IAT}.maxInfluences`, `is 4.5; ${CAP_NEED}`) &&
      one75(word126, 'CONFIG_FIELD_TYPE', `${IAT}.maxInfluences`, `is "none"; ${CAP_NEED}`) &&
      one75(text126, 'CONFIG_FIELD_TYPE', `${IAT}.maxInfluences`, `is "5"; ${CAP_NEED}`) &&
      one75(floor126, 'CONFIG_FIELD_TYPE', `${IAT}.floor`) &&
      (floor126?.problems[0].detail.startsWith('is "smooth"; "cut" (shares under 0.03 dropped, what an absent floor means) or "continuous"') ?? false) &&
      one75(empty126, 'CONFIG_FIELD_TYPE', IAT, 'is {}, which names neither maxInfluences nor floor; remove influences to keep the cap of 4 and the cut at 0.03') &&
      typo126 !== null &&
      typo126.problems.map((q) => `${q.code} ${q.object}`).join('; ') === `CONFIG_KEY_KNOWN ${IAT}.maxInfluence; CONFIG_FIELD_TYPE ${IAT}` &&
      one75(bare126, 'CONFIG_FIELD_TYPE', IAT, 'is 5; an object is required') &&
      one75(auto126, 'CONFIG_INFLUENCES_MODE', IAT) &&
      (auto126?.problems[0].detail.includes('auto.influences (maxInfluences, minWeight)') ?? false),
    `loads: ${loads126.map(show75).join(', ')}; planted: cap 0 -> ${show75(zero126)}; 4.5 -> ${show75(half126)}; "none" -> ${show75(word126)}; "5" -> ${show75(text126)}; floor "smooth" -> ${show75(floor126)}; {} -> ${show75(empty126)}; maxInfluence (typo) -> ${show75(typo126)}; 5 -> ${show75(bare126)}; on an auto mesh -> ${show75(auto126)}`,
    'issue #284: the cut becomes the author\'s, so a malformed one is a refusal naming the field, never a nearby value: a cap of 0 keeps no bone, 4.5 bones is no count, no cap is null — the config\'s spelling of a bound declared absent (maxOvershoot, weightJump) — so the word "none" is a string no reader takes, and an unknown floor form is not mapped to a known one; an empty declaration declares nothing; and on an automatic mesh the field would be read by nothing while its author believed it cut the weights — that mode is handed its cap and floor in auto.influences',
  );
  // CF246 — issue #303: meshes.<part>.stray, the lattice's largest island that may be left out, a whole number 0 or
  // more; beside contour or auto it is refused by name, since those modes state it in contour.stray and auto.source.stray.
  const SAT246 = 'config.meshes.robe.stray';
  const strayed = (stray: unknown, mode: 'grid' | 'contour' | 'auto' = 'grid'): PartsError | null =>
    refusals(() =>
      parseConfig(
        (() => {
          const c = minimalConfig();
          const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
          if (mode !== 'grid') delete robe.grid;
          if (mode === 'contour') robe.contour = { tolerance: 0, margin: 1, spacing: 4 };
          if (mode === 'auto') robe.auto = withPolicyMotion(syntheticPolicy(4));
          robe.stray = stray;
          return c;
        })(),
      ),
    );
  const loads246 = [strayed(0), strayed(4)];
  const neg246 = strayed(-1);
  const half246 = strayed(1.5);
  const text246 = strayed('4');
  const contour246 = strayed(4, 'contour');
  const auto246 = strayed(4, 'auto');
  say(
    'CF246_A_LATTICE_STRAY_LOADS_AND_A_MALFORMED_ONE_OR_ONE_BESIDE_CONTOUR_OR_AUTO_IS_REFUSED_BY_NAME',
    loads246.every((e) => e === null) &&
      one75(neg246, 'CONFIG_FIELD_TYPE', SAT246, 'is -1; an integer at or above 0 is required') &&
      one75(half246, 'CONFIG_FIELD_TYPE', SAT246, 'is 1.5; an integer at or above 0 is required') &&
      one75(text246, 'CONFIG_FIELD_TYPE', SAT246, 'is "4"; an integer at or above 0 is required') &&
      one75(contour246, 'CONFIG_STRAY_MODE', SAT246, 'is 4 on a contour mesh (contour); that mode states the largest island it may leave out in contour.stray, which its trace reads — declare it there, or remove stray') &&
      one75(auto246, 'CONFIG_STRAY_MODE', SAT246, 'is 4 on an automatic mesh (auto); that mode states the largest island it may leave out in auto.source.stray, which its trace reads — declare it there, or remove stray'),
    `loads: ${loads246.map(show75).join(', ')}; planted: -1 -> ${show75(neg246)}; 1.5 -> ${show75(half246)}; "4" -> ${show75(text246)}; beside contour -> ${show75(contour246)}; beside auto -> ${show75(auto246)}`,
    'issue #303: the lattice gains the contour mode\'s stray with its meaning and its type; beside a mode that already states it elsewhere the field would be read by nothing while its author believed it left islands out, so it is refused naming the place it belongs',
  );

  // CF286 — issue #348: a single bone's inherit is one of rig-c's five mode names as its table spells them, passed
  // through as written; a first-letter-folded spelling, any other name, a non-string and an inherit on a chain are refused.
  const inherited = (v: unknown, onChain = false): ReturnType<typeof refusals> => {
    const c = minimalConfig();
    const bs = c.bones as Array<Record<string, unknown>>;
    (onChain ? bs[3] : bs[1]).inherit = v;
    return refusals(() => parseConfig(c));
  };
  const loaded286 = RIG_BONE_INHERIT.map((m) => inherited(m));
  const passed286 = (parseConfig((() => {
    const c = minimalConfig();
    (c.bones as Array<Record<string, unknown>>)[1].inherit = 'noRotationOrReflection';
    return c;
  })()).bones[1] as { inherit?: string }).inherit;
  const known286 = 'normal, onlyTranslation, noRotationOrReflection, noScale, noScaleOrReflection';
  const folded286 = inherited('NoScale');
  const unknown286 = inherited('sideways');
  const typed286 = inherited(7);
  const chain286 = inherited('noScale', true);
  const one286 = (e: ReturnType<typeof refusals>, code: string, object: string, detail?: string): boolean =>
    e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && (detail === undefined || e.problems[0].detail === detail);
  say(
    'CF286_A_BONES_INHERIT_IS_ONE_OF_RIG_CS_FIVE_MODES_AS_SPELLED_AND_ANY_OTHER_SPELLING_IS_REFUSED_BY_NAME',
    RIG_BONE_INHERIT.join(', ') === known286 &&
      loaded286.every((e) => e === null) &&
      passed286 === 'noRotationOrReflection' &&
      one286(folded286, 'CONFIG_BONE_INHERIT', 'config.bones[1].inherit', `is "NoScale"; one of rig-c's inherit modes, spelled as its table spells them, is required — ${known286} (rig-c's RigBone.inherit; nothing here folds a case or maps a name)`) &&
      one286(unknown286, 'CONFIG_BONE_INHERIT', 'config.bones[1].inherit') &&
      one286(typed286, 'CONFIG_FIELD_TYPE', 'config.bones[1].inherit') &&
      one286(chain286, 'CONFIG_KEY_KNOWN', 'config.bones[3].inherit'),
    `rig-c's table: ${RIG_BONE_INHERIT.join(', ')}; each loads: ${loaded286.map((e) => (e === null ? 'yes' : codes(e))).join(', ')}; passed through as ${String(passed286)}; planted: "NoScale" -> ${codes(folded286)}: ${folded286?.problems[0]?.detail ?? ''}; "sideways" -> ${codes(unknown286)}; 7 -> ${codes(typed286)}; on a chain -> ${codes(chain286)}`,
    "issue #348: rig-c's RigBone.inherit names five modes, and the runtime folds the first letter's case; this loader spells them as rig-c's table does and maps nothing, so a folded spelling is refused with the five listed rather than read as the mode it resembles, and a chain, whose links have no single parent edge to carry it, takes none",
  );

  // CF287 — issue #349: the limbs block. The limb fixture's config (fixtures/assemble_fixture.ts, limbConfig) loads in
  // the full loader and at the assemble door; each planted entry is refused once, under its code and object.
  const limbCfg = (edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = structuredClone(limbConfig());
    edit(c);
    return c;
  };
  const seg = (c: Record<string, unknown>, limb: string, i: number): Record<string, unknown> => (c.limbs as Record<string, { segments: Array<Record<string, unknown>> }>)[limb].segments[i];
  const loads287 = [refusals(() => parseConfig(limbCfg())), refusals(() => parseEarlyConfig(limbCfg(), 'assemble'))];
  const planted287: Array<[string, Record<string, unknown>, string, string]> = [
    ['a limb part on another bone', limbCfg((c) => ((c.regions as Record<string, string>).forearm_r = 'sleeve_r0')), 'CONFIG_LIMB_BONE', 'config.regions.forearm_r'],
    ['a lower bone not under the upper', limbCfg((c) => (seg(c, 'arm_r', 1).bone = 'leg_r1')), 'CONFIG_LIMB_BONES_CHAIN', 'config.limbs.arm_r.segments[1].bone'],
    ['a part taken twice with another between', limbCfg((c) => (c.limbs as Record<string, unknown>).leg_r = { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'shoes', bone: 'leg_r1', joint: 'knee' }, { part: 'foot_r', from: 'legs', bone: 'foot_r', joint: 'ankle' }] }), 'CONFIG_LIMB_FROM_RUN', 'config.limbs.leg_r.segments[2].from'],
    ['a range that leaves out rest', limbCfg((c) => (seg(c, 'arm_r', 1).range = [5, 30])), 'CONFIG_LIMB_RANGE', 'config.limbs.arm_r.segments[1].range'],
    ['a range that is no pair', limbCfg((c) => (seg(c, 'arm_r', 1).range = [-10])), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].range'],
    ['a joint on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).joint = 'shoulder')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].joint'],
    ['a lower segment with no joint', limbCfg((c) => delete seg(c, 'arm_r', 1).joint), 'CONFIG_FIELD_PRESENT', 'config.limbs.arm_r.segments[1].joint'],
    ['a limb of one segment', limbCfg((c) => ((c.limbs as Record<string, { segments: unknown[] }>).arm_r.segments = [{ part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' }])), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments'],
    ['a from that is no part', limbCfg((c) => (seg(c, 'arm_r', 0).from = 'sleeve')), 'CONFIG_NAME_RESOLVES', 'config.limbs.arm_r.segments[0].from'],
    ['a limb part named as a plan part', limbCfg((c) => {
      seg(c, 'arm_r', 0).part = 'shoes';
    }), 'CONFIG_PART_UNIQUE', 'config.limbs.arm_r.segments[0].part'],
    ['the taken part still attached', limbCfg((c) => ((c.regions as Record<string, string>).arm = 'hip')), 'CONFIG_NAME_RESOLVES', 'config.regions.arm'],
    ['a cap that is no path', limbCfg((c) => (seg(c, 'arm_r', 1).cap = '')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap'],
  ];
  const outcomes287 = planted287.map(([what, c, code, object]) => {
    const e = refusals(() => parseConfig(c));
    return { what, ok: e !== null && e.problems.filter((q) => q.code === code && q.object === object).length === 1, got: codes(e) };
  });
  const earlyNoBones = refusals(() => parseEarlyConfig(limbCfg((c) => delete c.bones), 'assemble'));
  const rangeOk = refusals(() => parseConfig(limbCfg((c) => (seg(c, 'arm_r', 1).range = [-10, 140]))));
  const withoutLimbs = refusals(() => parseConfig(limbCfg((c) => {
    delete c.limbs;
    c.regions = { legs: 'hip', shoes: 'hip', arm: 'hip' };
  })));
  say(
    'CF287_A_LIMBS_BLOCK_LOADS_AND_EACH_PLANTED_FAULT_IS_REFUSED_ONCE_BY_NAME',
    loads287.every((e) => e === null) && outcomes287.every((o) => o.ok) && rangeOk === null && withoutLimbs === null && earlyNoBones !== null && earlyNoBones.problems.some((q) => q.code === 'CONFIG_FIELD_PRESENT' && q.object === 'config.bones'),
    `the limb fixture loads: ${loads287.map((e) => (e === null ? 'yes' : codes(e))).join(', ')} (full, assemble door); a range [-10, 140] ${rangeOk === null ? 'loads' : codes(rangeOk)}; without limbs, the plan parts attached ${withoutLimbs === null ? 'load' : codes(withoutLimbs)}; at the assemble door with no bones: ${codes(earlyNoBones)}; planted: ${outcomes287.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #349: a limb names its parts, the parts they come from, and one bone each, the lower bone hanging from the upper; every name resolves or is refused by name, the part a limb takes is not a part itself, the joint and the range sit on the segment below the joint, and the range is measured from rest so rest is in it',
  );

  // CF440 — issue #360 (unit B): the cut's geometry at a joint, `edge: "feather"` and `cap_shape: "disc"`, on the
  // segment below it. Both load at both doors; any other value, and either field on the upper segment, is refused
  // once, by name, at both doors.
  const shaped440 = limbCfg((c) => Object.assign(seg(c, 'leg_r', 1), { edge: 'feather', cap_shape: 'disc' }));
  const loads440 = [refusals(() => parseConfig(shaped440)), refusals(() => parseEarlyConfig(shaped440, 'assemble'))];
  const read440 = parseConfig(shaped440).limbs?.leg_r.segments[1];
  const planted440: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['edge "soft"', limbCfg((c) => (seg(c, 'arm_r', 1).edge = 'soft')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].edge', 'is "soft"; "feather" is required'],
    ['edge true', limbCfg((c) => (seg(c, 'arm_r', 1).edge = true)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].edge', 'is true; "feather" is required'],
    ['cap_shape "round"', limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'round')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap_shape', 'is "round"; "disc" or "ball" is required'],
    ['edge on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).edge = 'feather')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].edge', 'is not a field on the upper segment'],
    ['cap_shape on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cap_shape = 'disc')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cap_shape', 'is not a field on the upper segment'],
  ];
  const outcomes440 = planted440.map(([what, c, code, object, start]) => {
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF440_A_LIMB_SEGMENT_S_EDGE_AND_CAP_SHAPE_LOAD_BELOW_A_JOINT_AND_ANY_OTHER_VALUE_OR_PLACE_IS_REFUSED_ONCE_BY_NAME_AT_BOTH_DOORS',
    loads440.every((e) => e === null) && read440?.edge === 'feather' && read440?.cap_shape === 'disc' && outcomes440.every((o) => o.ok),
    `edge "feather" and cap_shape "disc" on leg_r's knee: ${loads440.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door), read as ${JSON.stringify({ edge: read440?.edge, cap_shape: read440?.cap_shape })}; planted: ${outcomes440.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #360 (unit B): the two fields are the joint\'s, so they sit on the segment below it, as joint, range and cap do; each takes the one value it names, absent being the hard cut and the layer\'s half-disc, so no spelling is read as a nearby one and a field on the upper segment, which sits below no joint, is refused rather than ignored',
  );

  // CF520 — issue #579: `cap_shape: "ball"` on the segment below a joint loads at both doors and is read as written; a
  // spelling near it, and the value on the upper segment, are each refused once, by name, at both doors.
  const ball520 = limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'ball'));
  const loads520 = [refusals(() => parseConfig(ball520)), refusals(() => parseEarlyConfig(ball520, 'assemble'))];
  const read520 = parseConfig(ball520).limbs?.arm_r.segments[1].cap_shape;
  const planted520: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['cap_shape "Ball"', limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'Ball')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap_shape', 'is "Ball"; "disc" or "ball" is required'],
    ['cap_shape "ball" on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cap_shape = 'ball')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cap_shape', 'is not a field on the upper segment'],
  ];
  const outcomes520 = planted520.map(([what, c, code, object, start]) => {
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF520_CAP_SHAPE_BALL_LOADS_BELOW_A_JOINT_AND_A_NEAR_SPELLING_OR_THE_UPPER_SEGMENT_IS_REFUSED_ONCE_BY_NAME_AT_BOTH_DOORS',
    loads520.every((e) => e === null) && read520 === 'ball' && outcomes520.every((o) => o.ok),
    `cap_shape "ball" on arm_r's elbow: ${loads520.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door), read as ${JSON.stringify(read520)}; planted: ${outcomes520.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #579: the ball is a second value of the field "disc" introduced, so it sits where that one does and is read exactly as written — a capitalised spelling is not mapped onto it, and the upper segment, which sits below no joint, still takes neither value',
  );

  // CF470 — issue #360 (unit D, item 14): `cut_band`, the band the cut is placed in, on the segment below a joint whose
  // two segments take one part. It loads at the three doors that read config.limbs (the full loader, the assemble door,
  // and the proposal sections `compare` reads); a band that is not a whole number of px from 1, one on the upper
  // segment, and one on a joint between two layers (leg_r's ankle: the shin takes "legs", the foot "shoes") are each
  // refused once, by name, at all three.
  const proposal470 = (c: Record<string, unknown>): Record<string, unknown> => ({ bones: c.bones, meshes: c.meshes, regions: c.regions, motion: c.motion, limbs: c.limbs });
  const banded470 = limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 3));
  const doors470 = (c: Record<string, unknown>): Array<ReturnType<typeof refusals>> => [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble')), refusals(() => parseProposalSections(proposal470(c)))];
  const loads470 = doors470(banded470);
  const read470 = parseConfig(banded470).limbs?.arm_r.segments[1].cut_band;
  const planted470: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['cut_band 0', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 0)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is 0; a whole number of rig px, 1 or more, is required'],
    ['cut_band 2.5', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 2.5)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is 2.5; a whole number of rig px, 1 or more, is required'],
    ['cut_band "3"', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = '3')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is "3"; a whole number of rig px, 1 or more, is required'],
    ['cut_band on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cut_band = 3)), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cut_band', 'is not a field on the upper segment'],
    ['cut_band between two layers', limbCfg((c) => (seg(c, 'leg_r', 2).cut_band = 3)), 'CONFIG_KEY_KNOWN', 'config.limbs.leg_r.segments[2].cut_band', 'is not a field on a segment whose from ("shoes") is not the segment above\'s ("legs"); no line is cut between two layers'],
  ];
  const outcomes470 = planted470.map(([what, c, code, object, start]) => {
    const all = doors470(c);
    // The proposal sections are read under their own root, "proposal." for "config.".
    const objects = [object, object, object.replace(/^config\./, 'proposal.')];
    const ok = all.every((e, i) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === objects[i] && e.problems[0].detail.startsWith(start));
    return { what, ok, got: all.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF470_A_LIMB_SEGMENT_S_CUT_BAND_LOADS_BELOW_A_JOINT_IN_ONE_PART_AND_A_BAND_OF_NO_WHOLE_PX_OR_IN_THE_WRONG_PLACE_IS_REFUSED_ONCE_BY_NAME_AT_EVERY_DOOR',
    loads470.every((e) => e === null) && read470 === 3 && outcomes470.every((o) => o.ok),
    `cut_band 3 on arm_r's elbow: ${loads470.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door, proposal sections), read as ${String(read470)}; planted: ${outcomes470.map((o) => `${o.what} ${o.ok ? 'refused once at every door' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #360 (unit D): the band is the author\'s, a count of whole pixels the placement steps through, so no fraction or string is read as a nearby number; it is the joint\'s, so it sits below the joint; and a joint between two layers has no cut line to place, so a band there is refused rather than read by nothing',
  );
  runClothConfigControls(say, temp, refusals, codes);
  runSkirtPartConfigControls(say, temp, refusals, codes);
  runStopConfigControls(say, refusals, codes);
  runProposedRigScaleConfigControls(say, temp, refusals, codes, runCli, writeProposeFixture, readPartSet);
  runArmSplitConfigControls(say, refusals, codes);
  runBustConfigControls(say, refusals, codes);
  runRequirementsConfigControls(say, temp, refusals, codes);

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
  return bad();
}

export { runConfigSuite };
