import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { RIG_BONE_INHERIT, RIG_KEYS, RIG_SKIN_CONSTRAINT_KEYS } from '@rig-c/core/rig';
import { ARTIST_SIDE, artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import { limbConfig } from '../../fixtures/assemble_fixture.ts';
import { blankRigcRunClock, RIGC_RENDER_RUN_FILE } from '../../fixtures/rigc_run_clock.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { clothRecipe } from '../../fixtures/cloth.ts';
import { runHiddenExtentConfigChecks } from '../../fixtures/hidden_extent.ts';
import { NO_EYE_PARTS, type ProposeFixturePart, STRAND_RIG, type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import { constraintConfig, rigConfig, type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { measurePhase } from '../../scripts/selftest_measure.ts';
import { build as originalBuild, rigStage } from '../../src/build.ts';
import { DEFAULT_PAGE_EDGES, type RigcRunner, rigcRunnerAt } from '../../src/check.ts';
import { spawnRigc, suiteRigc } from '../../selftest.ts';
import {
  CONFIG_SECTIONS, CONSTRAINT_BONE_FIELDS, type ConfigSection, configFileReferences, contourRegionsOf,
  isDoorKey, loadClothConfig, loadConfig, loadConfigAndAnimations, loadEarlyConfig,
  parseConfig, parseEarlyConfig, parseProposalSections, turnMovingPartPair,
} from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { checkProposal, propose, type Proposal, type readPartSet as originalReadPartSet } from '../../src/propose.ts';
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

type Temp = (label: string) => string;
type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;
type FixtureGeneration = () => Record<string, unknown>;
type RunCli = (args: string[]) => { status: number; out: string };
type ProposalConfig = (parts: readonly ProposeFixturePart[], prop: Proposal) => Record<string, unknown>;

const build = (...args: Parameters<typeof originalBuild>): ReturnType<typeof originalBuild> =>
  measurePhase('producer', 'build', () => originalBuild(...args));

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
  return bad();
}

/**
 * Issue #556: `config.requirements` names the requirements file `build` reads when no `--requirements` is given, a path
 * relative to the config's directory; the key is known to every loader, and the full loader reading from a path refuses
 * a value that is not a non-empty string, or a file that is not there, at its field.
 */
function runRequirementsConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('config-requirements');
  try {
    mkdirSync(join(dir, 'scene'));
    writeFileSync(join(dir, 'scene', 'reqs.json'), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 4, requirements: [] })}\n`);
    const at = (name: string, value: unknown): string => {
      const pth = join(dir, `${name}.json`);
      writeFileSync(pth, JSON.stringify({ ...minimalConfig(), requirements: value }));
      return pth;
    };
    const good = at('good', 'scene/reqs.json');
    const read = loadConfig(good).requirements;
    const loads = [refusals(() => loadConfig(good)), refusals(() => parseConfig({ ...minimalConfig(), requirements: 'not/read.json' })), refusals(() => parseEarlyConfig({ ...minimalConfig(), seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8] }, requirements: 'scene/reqs.json' }, 'assemble'))];
    const planted: Array<[string, string, string, string]> = [
      ['a number', at('number', 42), 'CONFIG_FIELD_TYPE', 'is 42; a non-empty string is required'],
      ['an empty string', at('empty', ''), 'CONFIG_FIELD_TYPE', 'is ""; a non-empty string is required'],
      ['a missing file', at('missing', 'scene/absent.json'), 'CONFIG_FILE_PRESENT', `names ${join(dir, 'scene', 'absent.json')}, which is no such file; a spine-parts-requirements/1 file`],
    ];
    const outcomes = planted.map(([what, pth, code, start]) => {
      const e = refusals(() => loadConfig(pth));
      const ok = e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === 'config.requirements' && e.problems[0].detail.startsWith(start);
      return { what, ok, got: `${codes(e)}: ${e?.problems[0]?.detail ?? ''}` };
    });
    say(
      'CF498_CONFIG_REQUIREMENTS_LOADS_AS_DECLARED_AND_A_NON_STRING_EMPTY_OR_MISSING_FILE_IS_REFUSED_AT_ITS_FIELD',
      loads.every((e) => e === null) && read === 'scene/reqs.json' && outcomes.every((o) => o.ok),
      `full loader from a path, parseConfig, assemble door: ${loads.map((e) => (e === null ? 'loads' : codes(e))).join(', ')}; read back ${JSON.stringify(read)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at config.requirements' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #556: a rebuild finds the requirements file a build needed only if the config names it; the path is the author\'s, kept as declared and read beside the config, and a value that names no file is refused at the field, as motion.animations_from is, before any stage runs',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #475: `meshes.<part>.contour.bust`, deriving `bust_r` and `bust_l` from `apex_r`, `apex_l` and `cleavage` with
 * `alpha` (default 0.22), `clearance` (default 3.8 px), `bone_r` (`boob_r`), `bone_l` (`boob_l`) and `spacing` (14 px),
 * refusing non-positive or overlapping `clearance` (`CONFIG_BUST_CLEARANCE`), duplicate `bust_r`/`bust_l` in
 * `contour.regions` (`CONFIG_REGION_NAME_UNIQUE`) and unresolved bones (`CONFIG_NAME_RESOLVES`).
 */
function runBustConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const bustCfg = (bust: unknown, regions?: unknown, extraBones = true): Record<string, unknown> => {
    const c = minimalConfig();
    if (extraBones) {
      (c.bones as Array<Record<string, unknown>>).push(
        { name: 'boob_r', parent: 'chest', at: [295, 665] },
        { name: 'boob_l', parent: 'chest', at: [496, 661] },
      );
    }
    const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
    delete robe.grid;
    robe.contour = {
      tolerance: 1,
      margin: 2,
      spacing: 28,
      ...(regions === undefined ? {} : { regions }),
      bust,
    };
    return c;
  };
  const defCfg = bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663] });
  const customCfg = bustCfg({ apex_r: [318, 776], apex_l: [498, 780], cleavage: [412, 778], alpha: 0.27, clearance: 9, bone_r: 'chest', bone_l: 'hip', spacing: 12 }, undefined, false);
  const loads = [refusals(() => parseConfig(defCfg)), refusals(() => parseConfig(customCfg))];
  const robeMesh = parseConfig(defCfg).meshes.robe;
  const parsedDef = 'contour' in robeMesh && robeMesh.contour !== undefined ? robeMesh.contour : (() => { throw new Error('expected contour mesh'); })();
  const derivedDef = contourRegionsOf(parsedDef);
  const BAT = 'config.meshes.robe.contour.bust';
  const planted: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['bust not an object', bustCfg('auto'), 'CONFIG_FIELD_TYPE', BAT, 'is "auto"; an object is required'],
    ['unknown key on bust', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], band: 80 }), 'CONFIG_KEY_KNOWN', `${BAT}.band`, 'is not a field here'],
    ['missing cleavage', bustCfg({ apex_r: [295, 665], apex_l: [496, 661] }), 'CONFIG_FIELD_PRESENT', `${BAT}.cleavage`, 'is absent and required'],
    ['apex_r off 1/256 grid', bustCfg({ apex_r: [295.001, 665], apex_l: [496, 661], cleavage: [402, 663] }), 'CONFIG_FIELD_TYPE', `${BAT}.apex_r[0]`, 'is 295.001; a multiple of 1/256 px within ±32768 px is required'],
    ['alpha 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], alpha: 0 }), 'CONFIG_FIELD_TYPE', `${BAT}.alpha`, 'is 0; a number above 0 is required'],
    ['alpha 1', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], alpha: 1 }), 'CONFIG_FIELD_TYPE', `${BAT}.alpha`, 'is 1; a core ratio in (0, 1) is required'],
    ['spacing 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], spacing: 0 }), 'CONFIG_FIELD_TYPE', `${BAT}.spacing`, 'is 0; a number above 0 is required'],
    ['unresolved default bone_r', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], bone_l: 'chest' }, undefined, false), 'CONFIG_NAME_RESOLVES', `${BAT}.bone_r`, 'is "boob_r"; a bone config.bones declares is required'],
    ['unresolved custom bone_l', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], bone_r: 'chest', bone_l: 'nobody' }, undefined, false), 'CONFIG_NAME_RESOLVES', `${BAT}.bone_l`, 'is "nobody"; a bone config.bones declares is required'],
    ['duplicate bust_r in regions', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663] }, [{ name: 'bust_r', shape: 'circle', cx: 295, cy: 665, r: 21, spacing: 14, band: 83, bone: 'boob_r' }]), 'CONFIG_REGION_NAME_UNIQUE', BAT, '"bust_r" is declared in both config.meshes.robe.contour.regions and config.meshes.robe.contour.bust'],
    ['clearance 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: 0 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 0 (giving R_r = 107, R_l = 94, R_r + R_l = 201 px against apex distance D = 201.04 px'],
    ['clearance negative', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: -2 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is -2 (giving R_r = 109, R_l = 96, R_r + R_l = 205 px against apex distance D = 201.04 px'],
    ['off-axis cleavage where R_r + R_l >= D', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [395, 600], clearance: 3.8 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 3.8 (giving R_r = 115, R_l = 114, R_r + R_l = 229 px against apex distance D = 201.04 px'],
    ['clearance exceeding cleavage distance', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: 100 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 100 (giving R_r = 7, R_l = -6'],
  ];
  const outcomes = planted.map(([what, c, code, object, start]) => {
    const e = refusals(() => parseConfig(c));
    const ok = e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start);
    return { what, ok, got: `${codes(e)}: ${e?.problems[0]?.detail ?? ''}` };
  });
  say(
    'CF497_CONTOUR_BUST_LOADS_DERIVES_BOTH_REGIONS_AND_REFUSES_OVERLAPPING_CLEARANCE_DUPLICATES_AND_BAD_FIELDS',
    loads.every((e) => e === null) &&
      derivedDef.length === 2 &&
      JSON.stringify(derivedDef[0]) === '{"name":"bust_r","shape":"circle","cx":295,"cy":665,"r":23,"spacing":14,"band":80,"bone":"boob_r"}' &&
      JSON.stringify(derivedDef[1]) === '{"name":"bust_l","shape":"circle","cx":496,"cy":661,"r":20,"spacing":14,"band":70,"bone":"boob_l"}' &&
      outcomes.every((o) => o.ok),
    `default and custom contour.bust load (${loads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), derived ${JSON.stringify(derivedDef)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #475: meshes.<part>.contour.bust derives bust_r and bust_l from apex_r, apex_l and cleavage, refuses clearance <= 0 or R_r + R_l >= D with CONFIG_BUST_CLEARANCE, refuses duplicate bust_r/bust_l in contour.regions with CONFIG_REGION_NAME_UNIQUE, and resolves bone_r/bone_l against config.bones',
  );
  // Issue #534: the printed remedy must pass the rounded predicate, not only its unrounded bound.
  const hinted = (apex_l: number[], cleavage: number[], clearance: number) =>
    bustCfg({ apex_r: [0, 0], apex_l, cleavage, clearance });
  const hintCases = [
    { what: 'off-axis rounding interval', apex_l: [20, 0], cleavage: [10, 3], bad: 0.45, first: 0.95 },
    { what: 'exact half rounds up', apex_l: [20, 0], cleavage: [10, 0], bad: 0.5, first: 0.51 },
  ].map(({ what, apex_l, cleavage, bad, first }) => {
    const e = refusals(() => parseConfig(hinted(apex_l, cleavage, bad)));
    const detail = e?.problems[0]?.detail ?? '';
    const match = /first passing clearance in 0\.01 px steps is ([0-9.]+) px/.exec(detail);
    const suggested = match === null ? NaN : Number(match[1]);
    const passes = Number.isFinite(suggested) && refusals(() => parseConfig(hinted(apex_l, cleavage, suggested))) === null;
    const below = refusals(() => parseConfig(hinted(apex_l, cleavage, first - 0.01)));
    return { what, ok: e?.problems.length === 1 && e.problems[0].code === 'CONFIG_BUST_CLEARANCE' && suggested === first && passes && below?.problems[0]?.code === 'CONFIG_BUST_CLEARANCE', detail };
  });
  const invalidDomain = [
    { what: 'near MAX_SAFE_INTEGER', apex_l: [Number.MAX_SAFE_INTEGER, 0], cleavage: [Number.MAX_SAFE_INTEGER / 2, Number.MAX_SAFE_INTEGER], object: `${BAT}.apex_l[0]`, hintUnavailable: true },
    { what: 'finite coordinates overflow the distances', apex_l: [1e200, 0], cleavage: [0, 1e200], object: `${BAT}.apex_l[0]`, hintUnavailable: true },
    { what: 'non-finite coordinate', apex_l: [20, 0], cleavage: [Infinity, 0], object: `${BAT}.cleavage`, hintUnavailable: false },
  ].map(({ what, apex_l, cleavage, object, hintUnavailable }) => {
    const e = refusals(() => parseConfig(hinted(apex_l, cleavage, 0)));
    const details = e?.problems.map((p) => p.detail).join('; ') ?? '';
    return { what, ok: e !== null && e.problems.some((p) => p.code === 'CONFIG_FIELD_TYPE' && p.object === object) &&
      !details.includes('first passing clearance') && (!hintUnavailable || details.includes('clearance hint unavailable')), details };
  });
  const impossible = refusals(() => parseConfig(hinted([2, 0], [1, 0], 0.1)));
  const impossibleDetail = impossible?.problems[0]?.detail ?? '';
  say(
    'CF521_BUST_CLEARANCE_HINT_PASSES_THE_ROUNDED_RULE_AND_NAMES_AN_INFEASIBLE_HUNDREDTH_GRID',
    hintCases.every((c) => c.ok) && invalidDomain.every((c) => c.ok) && impossible?.problems.length === 1 && impossible.problems[0].code === 'CONFIG_BUST_CLEARANCE' &&
      impossibleDetail.includes('no clearance in 0.01 px steps') && !impossibleDetail.includes('first passing clearance'),
    hintCases.map((c) => `${c.what}: ${c.ok ? 'hint passes and previous hundredth refuses' : c.detail}`).join('; ') + `; small-span: ${impossibleDetail}; invalid domain: ${invalidDomain.map((c) => `${c.what} ${c.ok ? 'named refusal, no numeric remedy' : c.details}`).join('; ')}`,
    'issue #534: round(d_s - clearance) controls overlap; the unrounded lower-bound mutant and exact half must refuse, each printed candidate must load, infeasible geometry must not promise a passing number, and invalid numerical domains must return named refusals without searching',
  );

}

/**
 * Issue #439: `config.seethrough.arm_split`, an optional declaration separating overlapping arms in a single handwear
 * layer by a column `x` or a polyline `line` and an explicit draw `order`.
 */
function runArmSplitConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const withArmSplit = (arm_split: unknown): Record<string, unknown> => ({
    ...minimalConfig(),
    seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8], arm_split },
  });
  const xCfg = withArmSplit({ x: 32, order: ['handwear-r', 'handwear-l'] });
  const lineCfg = withArmSplit({ line: [[30, 0], [34, 64]], order: ['handwear-l', 'handwear-r'] });
  const loads = [
    refusals(() => parseConfig(xCfg)),
    refusals(() => parseEarlyConfig(xCfg, 'layers')),
    refusals(() => parseEarlyConfig(xCfg, 'assemble')),
    refusals(() => parseConfig(lineCfg)),
    refusals(() => parseEarlyConfig(lineCfg, 'assemble')),
  ];
  const readX = parseConfig(xCfg).seethrough?.arm_split;
  const readLine = parseConfig(lineCfg).seethrough?.arm_split;
  const planted: Array<[string, unknown, string, string, string]> = [
    ['arm_split not an object', 'none', 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split', 'is "none"; an object'],
    ['unknown key on arm_split', { x: 32, order: ['handwear-r', 'handwear-l'], extra: 1 }, 'CONFIG_KEY_KNOWN', 'config.seethrough.arm_split.extra', 'is not a field here'],
    ['missing order', { x: 32 }, 'CONFIG_FIELD_PRESENT', 'config.seethrough.arm_split.order', 'is absent and required'],
    ['duplicate tag in order', { x: 32, order: ['handwear-r', 'handwear-r'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.order', 'is ["handwear-r","handwear-r"]'],
    ['neither x nor line', { order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_PRESENT', 'config.seethrough.arm_split', 'has neither x nor line'],
    ['both x and line', { x: 32, line: [[30, 0], [34, 64]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line', 'is set alongside x'],
    ['x below 0', { x: -1, order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.x', 'is -1; a number at or above 0'],
    ['x above resolution', { x: 65, order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.x', 'is 65; a column inside the 64x64 run canvas'],
    ['line with 1 point', { line: [[32, 0]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line', 'is [[32,0]]; an array of at least 2 [x, y] points'],
    ['line point outside resolution', { line: [[32, 0], [65, 64]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line[1]', 'is [65, 64]; a point inside the 64x64 run canvas'],
  ];
  const outcomes = planted.map(([what, s, code, object, start]) => {
    const c = withArmSplit(s);
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF496_SEETHROUGH_ARM_SPLIT_LOADS_WITH_X_OR_LINE_AND_ORDER_AND_REFUSES_BOTH_NEITHER_BAD_COORDINATES_OR_BAD_ORDER',
    loads.every((e) => e === null) &&
      JSON.stringify(readX) === '{"x":32,"order":["handwear-r","handwear-l"]}' &&
      JSON.stringify(readLine) === '{"line":[[30,0],[34,64]],"order":["handwear-l","handwear-r"]}' &&
      outcomes.every((o) => o.ok),
    `x and line load at full/layers/assemble doors (${loads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), read back ${JSON.stringify(readX)} and ${JSON.stringify(readLine)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #439: seethrough.arm_split declares either a split x or a polyline in seethrough.resolution coordinates and the two-tag draw order; declaring both, neither, a coordinate outside [0, resolution], a polyline of fewer than two points, or a draw order that does not name handwear-r and handwear-l once each is refused by name',
  );
}

/**
 * Issue #354: `propose` records `parts.json`'s `scale_rig_per_source` on the proposal as `proposed_rig_scale`, and
 * `assemble`, `rig` and `build` compare it against `assemble.rig_scale` when present and refuse a mismatch by name.
 */
function runProposedRigScaleConfigControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  runCli: RunCli,
  writeProposeFixture: typeof originalWriteProposeFixture,
  readPartSet: typeof originalReadPartSet,
): void {
  const dir = temp('proposed-rig-scale');
  try {
    writeProposeFixture(dir);
    const pPath = join(dir, 'parts.json');
    const rawParts = JSON.parse(readFileSync(pPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(pPath, `${JSON.stringify({ ...rawParts, scale_rig_per_source: 0.5 }, null, 2)}\n`);
    const P = readPartSet(dir);
    const prop = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const min = minimalConfig();
    const baseCfg = {
      ...min,
      seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8] },
      assemble: { ...(min.assemble as Record<string, unknown>), rig_scale: 0.5 },
    };
    const handAuthored = [refusals(() => parseEarlyConfig(baseCfg, 'assemble')), refusals(() => parseConfig(baseCfg))];
    const matchingCfg = { ...baseCfg, proposed_rig_scale: prop.proposed_rig_scale };
    const matching = [refusals(() => parseEarlyConfig(matchingCfg, 'assemble')), refusals(() => parseConfig(matchingCfg)), refusals(() => checkProposal(P, prop))];
    const mismatchedCfg = { ...matchingCfg, assemble: { ...baseCfg.assemble, rig_scale: 1.0 } };
    const misAssemble = refusals(() => parseEarlyConfig(mismatchedCfg, 'assemble'));
    const misFull = refusals(() => parseConfig(mismatchedCfg));
    const cfgPath = join(dir, 'mismatch.json');
    writeFileSync(cfgPath, `${JSON.stringify(mismatchedCfg, null, 2)}\n`);
    const cliAssemble = runCli(['assemble', '--config', cfgPath, '--source', join(dir, 'none.png'), '--full', dir, '--head', dir, '--out', join(dir, 'out-a')]);
    const cliRig = runCli(['rig', '--config', cfgPath, '--parts', dir, '--out', join(dir, 'out-r')]);
    const cliBuild = runCli(['build', '--config', cfgPath, '--source', join(dir, 'none.png'), '--full', dir, '--head', dir, '--out', join(dir, 'out-b')]);
    const badType = refusals(() => parseConfig({ ...baseCfg, proposed_rig_scale: 0 }));
    const badProp = refusals(() => parseProposalSections({ bones: prop.bones, meshes: prop.meshes, regions: prop.regions, motion: prop.motion, proposed_rig_scale: -0.5 }));
    const wantDetail = 'is 0.5, and config.assemble.rig_scale is 1 — the bones, meshes, limbs and motion were proposed at rig_scale 0.5 and are in that rig canvas\'s pixels, so they do not scale when assemble.rig_scale changes; re-run assemble and propose at rig_scale 1 and paste the new proposal, or restore config.assemble.rig_scale to 0.5';
    say(
      'CF495_PROPOSED_RIG_SCALE_IS_RECORDED_BY_PROPOSE_AND_REFUSED_ON_MISMATCH_AT_ASSEMBLE_RIG_AND_BUILD',
      prop.proposed_rig_scale === 0.5 &&
        handAuthored.every((e) => e === null) &&
        matching.every((e) => e === null) &&
        misAssemble !== null && misAssemble.problems.length === 1 && misAssemble.problems[0].code === 'CONFIG_PROPOSED_RIG_SCALE' && misAssemble.problems[0].object === 'config.proposed_rig_scale' && misAssemble.problems[0].detail === wantDetail &&
        misFull !== null && misFull.problems.length === 1 && misFull.problems[0].code === 'CONFIG_PROPOSED_RIG_SCALE' && misFull.problems[0].detail === wantDetail &&
        [cliAssemble, cliRig, cliBuild].every((r) => r.status === 1 && r.out.includes('FAIL  CONFIG_PROPOSED_RIG_SCALE: config.proposed_rig_scale — is 0.5, and config.assemble.rig_scale is 1') && r.out.includes('re-run assemble and propose at rig_scale 1')) &&
        badType !== null && badType.problems.length === 1 && badType.problems[0].code === 'CONFIG_FIELD_TYPE' && badType.problems[0].object === 'config.proposed_rig_scale' &&
        badProp !== null && badProp.problems.length === 1 && badProp.problems[0].code === 'CONFIG_FIELD_TYPE' && badProp.problems[0].object === 'proposal.proposed_rig_scale',
      `propose at scale_rig_per_source 0.5 -> proposed_rig_scale ${prop.proposed_rig_scale}; positive: at 0.5 -> ${matching.map((e) => (e === null ? 'loads' : codes(e))).join('/')}, hand-authored without the field -> ${handAuthored.map((e) => (e === null ? 'loads' : codes(e))).join('/')}; planted: assemble.rig_scale 1.0 -> assemble ${codes(misAssemble)}, full ${codes(misFull)}, CLI assemble/rig/build exits ${cliAssemble.status}/${cliRig.status}/${cliBuild.status} (${(cliBuild.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}); 0 / -0.5 -> ${codes(badType)} / ${codes(badProp)}`,
      'issue #354: every coordinate propose writes is in the rig pixels of the assemble.rig_scale it read from parts.json, and changing rig_scale later leaves the bones and meshes at the old canvas size without a refusal unless the proposed scale is carried and checked',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #404: `config.stops`, rig-c's `RigStop` declarations (`@rig-c/core/stop`) carried in the character config and
 * proposal sections. CF490 loads an entry with explicit `links`, `lower`, `note` and `x-` and one that defaults `links`
 * to its chain's links, at both `parseConfig` and `parseProposalSections`, and refuses each planted structural or
 * resolution fault once by name at both doors.
 */
function runStopConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const withStops = (stops: unknown): Record<string, unknown> => ({
    ...minimalConfig(),
    stops,
  });
  const propOf = (c: Record<string, unknown>): Record<string, unknown> => ({
    bones: c.bones,
    meshes: c.meshes,
    regions: c.regions,
    motion: c.motion,
    ...(c.stops === undefined ? {} : { stops: c.stops }),
  });
  const validStops = [
    {
      chain: 'hem',
      against: 'hip',
      at: [10, 0],
      inward: 0,
      outward: 60,
      lower: { inward: 0, outward: 30 },
      note: 'right leg stop',
      'x-author': 'test',
    },
    {
      chain: 'hem',
      links: ['hem0'],
      against: 'hip',
      at: [12, -2],
      inward: -5,
      outward: 45,
    },
  ];
  const fullLoad = refusals(() => parseConfig(withStops(validStops)));
  const propLoad = refusals(() => parseProposalSections(propOf(withStops(validStops))));
  const parsed = fullLoad === null ? parseConfig(withStops(validStops)).stops : undefined;
  const planted: Array<[string, unknown, string, string, string]> = [
    ['stops not an array', 'none', 'CONFIG_FIELD_TYPE', 'config.stops', 'is "none"; an array'],
    ['unknown key on stop', [{ ...validStops[1], extra: 1 }], 'CONFIG_KEY_KNOWN', 'config.stops[0].extra', 'is not a field here'],
    ['unknown key on lower', [{ ...validStops[0], lower: { inward: 0, outward: 30, extra: 1 } }], 'CONFIG_KEY_KNOWN', 'config.stops[0].lower.extra', 'is not a field here'],
    ['chain is a single bone', [{ ...validStops[1], chain: 'hip' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].chain', 'names "hip", which config.bones does not declare as a chain'],
    ['chain unknown', [{ ...validStops[1], chain: 'nowhere' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].chain', 'names "nowhere", which config.bones does not declare as a chain'],
    ['against unknown', [{ ...validStops[1], against: 'nowhere' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].against', 'names "nowhere", which config.bones does not declare'],
    ['empty links', [{ ...validStops[0], links: [] }], 'CONFIG_FIELD_TYPE', 'config.stops[0].links', 'is []; a non-empty array is required'],
    ['unknown link bone', [{ ...validStops[1], links: ['nowhere'] }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].links[0]', 'names "nowhere", which config.bones does not declare'],
    ['at not a pair', [{ ...validStops[1], at: [10] }], 'CONFIG_FIELD_TYPE', 'config.stops[0].at', 'is [10]; a point [x, y] in rig pixels is required'],
    ['inward above outward', [{ ...validStops[1], inward: 50, outward: 10 }], 'CONFIG_FIELD_TYPE', 'config.stops[0].inward', 'is 50, above outward 10; inward <= outward is required'],
    ['lower missing on 2-link stop', [{ chain: 'hem', against: 'hip', at: [10, 0], inward: 0, outward: 60 }], 'CONFIG_FIELD_PRESENT', 'config.stops[0].lower', 'is absent and required when the stop holds 2 links'],
    ['lower present on 1-link stop', [{ ...validStops[1], lower: { inward: 0, outward: 30 } }], 'CONFIG_FIELD_TYPE', 'config.stops[0].lower', 'is {"inward":0,"outward":30} on a 1-link stop'],
    ['lower missing outward', [{ ...validStops[0], lower: { inward: 0 } }], 'CONFIG_FIELD_PRESENT', 'config.stops[0].lower.outward', 'is absent and required'],
  ];
  const outcomes = planted.map(([what, s, code, object, start]) => {
    const c = withStops(s);
    const e1 = refusals(() => parseConfig(c));
    const e2 = refusals(() => parseProposalSections(propOf(c)));
    const obj2 = object.replace(/^config\./, 'proposal.');
    const ok1 = e1 !== null && e1.problems.length === 1 && e1.problems[0].code === code && e1.problems[0].object === object && e1.problems[0].detail.startsWith(start);
    const ok2 = e2 !== null && e2.problems.length === 1 && e2.problems[0].code === code && e2.problems[0].object === obj2 && e2.problems[0].detail.startsWith(start);
    return { what, ok: ok1 && ok2, got: `${codes(e1)} (${e1?.problems[0]?.detail ?? ''}) / ${codes(e2)}` };
  });
  say(
    'CF490_STOPS_LOAD_WITH_EXPLICIT_OR_DEFAULT_CHAIN_LINKS_AND_REFUSE_UNKNOWN_OR_UNRESOLVED_FIELDS_AT_BOTH_DOORS',
    fullLoad === null &&
      propLoad === null &&
      parsed?.length === 2 &&
      parsed[0].links === undefined &&
      JSON.stringify(parsed[1].links) === '["hem0"]' &&
      outcomes.every((o) => o.ok),
    `valid stops: parseConfig ${fullLoad === null ? 'loads' : codes(fullLoad)}, parseProposalSections ${propLoad === null ? 'loads' : codes(propLoad)}, count ${parsed?.length ?? 0}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #404: a stop names a chain in config.bones, optionally its links, and an against bone; unknown keys, single bones named as chains, unknown bones and missing or inverted bounds are refused at the config and proposal doors before rigc runs',
  );
}

/**
 * Issue #402: `cloth.bottomwear.part`, the field that hands the skirt's recipe to a topwear part holding a skirt (a
 * dress). CF480 it loads on the skirt's recipe at the full loader and through the cloth door; planted, it is refused
 * once by name on another tag's recipe, empty, or not a string. Whether the part exists is propose's (PR483).
 */
function runSkirtPartConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('skirt-part-config');
  try {
    const withPart = (tag: 'bottomwear' | 'back hair', v: unknown): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r[tag].part = v;
      return r;
    };
    const door = join(dir, 'door.json');
    writeFileSync(door, JSON.stringify({ key: 'k', cloth: withPart('bottomwear', 'dress') }));
    const read = refusals(() => loadClothConfig(door));
    const loads = [refusals(() => parseConfig({ ...minimalConfig(), cloth: withPart('bottomwear', 'dress') })), read];
    const readBack = read === null ? loadClothConfig(door).cloth.bottomwear?.part : 'refused';
    const planted: Array<[string, string, string, Record<string, unknown>]> = [
      ['part on back hair', 'CONFIG_CLOTH_PART_ON_BOTTOMWEAR', 'config.cloth."back hair".part', withPart('back hair', 'dress')],
      ['an empty name', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".part', withPart('bottomwear', '')],
      ['a number', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".part', withPart('bottomwear', 3)],
    ];
    const outcomes = planted.map(([what, code, object, cloth]) => {
      const e = refusals(() => parseConfig({ ...minimalConfig(), cloth }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF480_CLOTH_BOTTOMWEAR_PART_LOADS_ON_THE_SKIRT_S_RECIPE_AND_IS_REFUSED_ONCE_BY_NAME_ELSEWHERE',
      loads.every((e) => e === null) && readBack === 'dress' && outcomes.every((o) => o.ok),
      `the fixture recipe with bottomwear.part "dress": full loader ${loads[0] === null ? 'loads' : codes(loads[0])}, cloth door ${loads[1] === null ? 'loads' : codes(loads[1])}, read back as ${JSON.stringify(readBack)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #402: a skirt See-through returns inside topwear (a dress) is declared by the author, not guessed from its shape; the declaration names a part, so it is a non-empty string, and only the skirt has a recipe it can hand over',
    );
    const withParts = (tag: 'bottomwear' | 'back hair', field: 'parts' | 'part', v: unknown): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r[tag][field] = v;
      return r;
    };
    const partsDoor = join(dir, 'parts-door.json');
    writeFileSync(partsDoor, JSON.stringify({ key: 'k', cloth: withParts('back hair', 'parts', ['hair_back', 'hair_back_front']) }));
    const partsLoads = [
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'parts', ['hair_back', 'hair_back_front']) })),
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'part', ['hair_back', 'hair_back_front']) })),
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'parts', ['hair_back']) })),
      refusals(() => loadClothConfig(partsDoor)),
    ];
    const partsReadBack = partsLoads[3] === null ? loadClothConfig(partsDoor).cloth['back hair']?.parts : null;
    const bothFields = ((): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r.bottomwear.part = 'dress';
      r.bottomwear.parts = ['dress'];
      return r;
    })();
    const partsPlanted: Array<[string, string, string, Record<string, unknown>]> = [
      ['empty parts list', 'CONFIG_FIELD_TYPE', 'config.cloth."back hair".parts', withParts('back hair', 'parts', [])],
      ['empty string in parts list', 'CONFIG_FIELD_TYPE', 'config.cloth."back hair".parts[1]', withParts('back hair', 'parts', ['hair_back', ''])],
      ['duplicate part in parts list', 'CONFIG_CLOTH_PARTS_UNIQUE', 'config.cloth."back hair".parts[1]', withParts('back hair', 'parts', ['hair_back', 'hair_back'])],
      ['both part and parts declared', 'CONFIG_CLOTH_PARTS_UNIQUE', 'config.cloth."bottomwear".parts', bothFields],
    ];
    const partsOutcomes = partsPlanted.map(([what, code, object, cloth]) => {
      const e = refusals(() => parseConfig({ ...minimalConfig(), cloth }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF482_CLOTH_PARTS_LIST_LOADS_ON_ANY_TAG_AND_DUPLICATES_OR_EMPTY_LISTS_ARE_REFUSED_ONCE_BY_NAME',
      partsLoads.every((e) => e === null) && JSON.stringify(partsReadBack) === '["hair_back","hair_back_front"]' && partsOutcomes.every((o) => o.ok),
      `multi-part and 1-element lists load (${partsLoads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), read back ${JSON.stringify(partsReadBack)}; planted: ${partsOutcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #437: a declared tree accepts a list of parts in order from root to tip (parts or array part), the single-part form stays as the one-element list, and an empty list, non-string entry, duplicate part name, or both part and parts together is refused once by name',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #364: the `cloth` block. CF300 the fixture recipe loads at every door that sees it and through the cloth
 * door, and every planted fault is refused once by its own rule; CF301 the cloth door reads `key` and `cloth` and
 * nothing else; CF302 a block read by propose only moves no byte the full loader hands on.
 */
function runClothConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('cloth-config');
  try {
    const withCloth = (edit: (r: Record<string, Record<string, unknown>>) => void = () => {}): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      edit(r);
      return { ...minimalConfig(), cloth: r };
    };
    const loads = [
      refusals(() => parseConfig(withCloth())),
      refusals(() => parseConfig(withCloth((r) => (r['front hair'].strength = { trunk: 100, branch: 100, edge: 13300 })))),
      refusals(() => parseConfig(withCloth((r) => (r.bottomwear.split = { at: 1, into: 2, hold_tip: true })))),
      refusals(() => parseConfig(withCloth((r) => delete r['back hair'].chains))),
      refusals(() => parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 }, cloth: clothRecipe() }, 'layers')),
    ];
    const planted: Array<[string, string, string, Record<string, unknown>]> = [
      ['a tag no recipe is for', 'CONFIG_KEY_KNOWN', 'config.cloth."topwear"', withCloth((r) => (r.topwear = { ...r.bottomwear }))],
      ['split.at at links', 'CONFIG_CLOTH_SPLIT_BEFORE_TIP', 'config.cloth."back hair".split.at', withCloth((r) => (r['back hair'].split = { at: 3, into: 2 }))],
      ['split.hold_tip not a boolean', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".split.hold_tip', withCloth((r) => (r.bottomwear.split = { at: 1, into: 2, hold_tip: 'yes' }))],
      ['wind tip below root', 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP', 'config.cloth."bottomwear".wind', withCloth((r) => (r.bottomwear.wind = [10, 2]))],
      ['gravity tip below root', 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP', 'config.cloth."front hair".gravity', withCloth((r) => (r['front hair'].gravity = [3, 1]))],
      ['alternate_damping equal to damping', 'CONFIG_CLOTH_ALTERNATE_DIFFERS', 'config.cloth."bottomwear".alternate_damping', withCloth((r) => (r.bottomwear.alternate_damping = 0.85))],
      ['alternate_damping without damping', 'CONFIG_CLOTH_ALTERNATE_DIFFERS', 'config.cloth."back hair".alternate_damping', withCloth((r) => (r['back hair'].alternate_damping = 0.7))],
      ['three scales for four trees', 'CONFIG_CLOTH_SWING_SCALE_PER_TREE', 'config.cloth."bottomwear".swing.scales', withCloth((r) => (r.bottomwear.swing = { scales: [1.3, 1, 1.3] }))],
      // A23 by hand: step 1/60, mass 1, damping 0.85 (rig-c's default; front hair declares none) -> bound 2(1 + 0.85) = 3.7;
      // strength 13400 is k = 13400/3600 = 3.722, past it, and 13300 (the positive control above) 3.694, below it. Damping 0.7
      // (the skirt's odd trees) gives 3.4: strength 12300 is k = 3.417, past that bound and below the even trees' 3.7.
      ['a strength past the bound', 'CONFIG_CLOTH_SPRING_STABLE', 'config.cloth."front hair".strength.edge', withCloth((r) => (r['front hair'].strength = { trunk: 100, branch: 100, edge: 13400 }))],
      ['a strength past the alternate damping\'s bound only', 'CONFIG_CLOTH_SPRING_STABLE', 'config.cloth."bottomwear".strength.branch', withCloth((r) => (r.bottomwear.strength = { trunk: 100, branch: 12300, edge: 50 }))],
      ['a swing on back hair', 'CONFIG_CLOTH_SWING_SCALE_PER_TREE', 'config.cloth."back hair".swing', withCloth((r) => (r['back hair'].swing = { scales: [1, 1] }))],
      ['no chains on bottomwear', 'CONFIG_FIELD_PRESENT', 'config.cloth."bottomwear".chains', withCloth((r) => delete r.bottomwear.chains)],
      ['no chains on front hair', 'CONFIG_FIELD_PRESENT', 'config.cloth."front hair".chains', withCloth((r) => delete r['front hair'].chains)],
      ['no wind', 'CONFIG_FIELD_PRESENT', 'config.cloth."front hair".wind', withCloth((r) => delete r['front hair'].wind)],
      ['translate 0', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".translate', withCloth((r) => (r.bottomwear.translate = 0))],
      ['links 0', 'CONFIG_FIELD_TYPE', 'config.cloth."front hair".links', withCloth((r) => (r['front hair'].links = 0))],
      ['an empty block', 'CONFIG_FIELD_PRESENT', 'config.cloth', { ...minimalConfig(), cloth: {} }],
    ];
    const outcomes = planted.map(([what, code, object, cfg]) => {
      const e = refusals(() => parseConfig(cfg));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF300_THE_CLOTH_RECIPE_LOADS_AND_EACH_PLANTED_FAULT_IS_REFUSED_ONCE_BY_ITS_RULE',
      loads.every((e) => e === null) && outcomes.every((o) => o.ok),
      `the fixture recipe (fixtures/cloth.ts) at the full loader, with an edge strength of 13300 (k 3.694 < 3.7), and at the layers door: ${loads.map((e) => (e === null ? 'loads' : codes(e))).join(', ')}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #364: a recipe that would draft something other than it says — no branch links, a response weaker at the tip, an alternate that alternates nothing, a swing scale missing for a tree, a spring past the step\'s stability bound (A23: k = strength·massInverse·step² < 2(1 + damping^(60·step))) — is refused by name, not drafted',
    );

    const at = (name: string, v: unknown): string => {
      const f = join(dir, name);
      writeFileSync(f, JSON.stringify(v));
      return f;
    };
    const door = refusals(() => loadClothConfig(at('door.json', { key: 'k', assemble: { rig_scale: 'not read' }, cloth: clothRecipe() })));
    const noCloth = refusals(() => loadClothConfig(at('none.json', { key: 'k' })));
    const stray = refusals(() => loadClothConfig(at('stray.json', { key: 'k', cloth: clothRecipe(), drape: 1 })));
    say(
      'CF301_THE_CLOTH_DOOR_READS_KEY_AND_CLOTH_AND_REFUSES_NEITHER_ABSENT_NOR_AN_UNKNOWN_KEY_IN_SILENCE',
      door === null &&
        noCloth !== null && noCloth.problems.length === 1 && noCloth.problems[0].code === 'CONFIG_FIELD_PRESENT' && noCloth.problems[0].object === 'config.cloth' &&
        stray !== null && stray.problems.length === 1 && stray.problems[0].code === 'CONFIG_KEY_KNOWN' && stray.problems[0].object === 'config.drape',
      `key + cloth + an unread assemble: ${door === null ? 'loads' : codes(door)}; no cloth: ${codes(noCloth)}; an unknown top-level key: ${codes(stray)}`,
      'propose runs before the rig sections exist, so its door requires only what it reads; a config is still never half-known',
    );

    const plain = parseConfig(minimalConfig());
    const clothed = parseConfig(withCloth());
    const same = JSON.stringify({ ...clothed, cloth: undefined }) === JSON.stringify(plain);
    const changed = JSON.stringify({ ...clothed }) === JSON.stringify(plain);
    say(
      'CF302_THE_FULL_LOADER_HANDS_ON_A_CLOTHED_CONFIG_UNCHANGED_BUT_FOR_THE_BLOCK',
      same && !changed,
      `the clothed config, cloth left out, equals the plain one: ${same}; with cloth it differs (the comparison can see a block): ${!changed}`,
      'the loader vouches for cloth and passes it on as written; no stage after propose reads it, and RG200 holds the rig bytes to that',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #70: a key beginning `x-` holds any JSON value in every object the
 * loader vouches for, and nothing reads it. The door, its edges, the three
 * refusals that now name it, the part-name maps where it stays shut, and an
 * early door. That nothing reads a record is BU08's (the build) and CF13's
 * (the painting meta), byte for byte.
 */
function runRecordConfigCases(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes, fixtureGeneration: FixtureGeneration): void {
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  const line = (q: Problem | null, err: PartsError | null): string => (q === null ? codes(err) : `${q.code}: ${q.object} — ${q.detail}`);
  const kinds: Record<string, unknown> = { 'x-status': { gate: 'green', built_with: '0.8.2' }, 'x-seeds': [3, 7], 'x-builds': 2, 'x-reviewed': null };

  // Three depths, four kinds of value at each, and x-seed_note holding an object.
  const deep = { ...minimalConfig(), ...kinds };
  const g = fixtureGeneration();
  deep.generation = { ...g, ...kinds, 'x-seed_note': { why: 'a record, not an annotation' }, 'x-seeds_tried': [{ seed: 3, why: 'two figures' }], sampler: { ...(g.sampler as Record<string, unknown>), ...kinds } };
  const motion = deep.motion as Record<string, unknown>;
  motion.blink = { ...(motion.blink as Record<string, unknown>), ...kinds };
  const deepErr = refusals(() => parseConfig(deep));
  say(
    'CF50_RECORDS_UNDER_X_KEYS_LOAD_AT_THREE_DEPTHS_HOLDING_AN_OBJECT_AN_ARRAY_A_NUMBER_AND_NULL',
    deepErr === null,
    `${Object.keys(kinds).join(', ')} (an object, an array, a number, null) at config, config.generation, config.generation.sampler and config.motion.blink, with generation.x-seed_note holding an object and generation.x-seeds_tried a list of seeds with reasons -> ${deepErr === null ? 'loads' : codes(deepErr)}`,
    'issue #70: a project keeps its own records — gate results, rejected seeds — beside the conditions that made the rig; the record test comes before the annotation test, so x-seed_note is a record and may hold an object',
  );

  // The entry kinds that meet a test before Check.object: a bone entry (chain or
  // single by `'chain' in entry`), a track (the same), a patch (a bespoke `bone`
  // refusal first); and an entry of a part-name map, which Check.object checks.
  const entriesCfg = minimalConfig();
  const bones = entriesCfg.bones as Array<Record<string, unknown>>;
  bones[0]['x-placed'] = [32, 40];
  bones[3]['x-placed'] = null;
  const tracks = (entriesCfg.motion as { tracks: Array<Record<string, unknown>> }).tracks;
  tracks[0]['x-was'] = { amp: 0 };
  tracks[1]['x-was'] = 1;
  const asm = entriesCfg.assemble as Record<string, unknown>;
  (asm.extend_below_crop as Array<Record<string, unknown>>)[0]['x-n'] = 0;
  asm.patches = [{ name: 'hem', box: [2, 40, 30, 44], alpha: 'box', draw: 'back', 'x-bone': 'hip', 'x-from': { issue: 28 } }];
  (entriesCfg.regions as Record<string, unknown>).hem = 'hip';
  ((entriesCfg.meshes as Record<string, Record<string, unknown>>).robe)['x-grid_was'] = 4;
  const entriesErr = refusals(() => parseConfig(entriesCfg));
  const boneStill = structuredClone(entriesCfg);
  ((boneStill.assemble as Record<string, unknown>).patches as Array<Record<string, unknown>>)[0].bone = 'hip';
  const boneLine = one(refusals(() => parseConfig(boneStill)));
  say(
    'CF51_A_RECORD_ON_A_BONE_A_TRACK_A_PATCH_AN_EXTEND_AND_A_MESH_ENTRY_LOADS_AND_A_PATCH_BONE_IS_STILL_REFUSED',
    entriesErr === null && boneLine?.code === 'CONFIG_KEY_KNOWN' && boneLine.object === 'config.assemble.patches[0].bone' && boneLine.detail.includes('config.regions.<name>'),
    `x- records on bones[0] (single), bones[3] (chain), tracks[0] (single), tracks[1] (chain), extend_below_crop[0], patches[0] (x-bone among them) and meshes.robe -> ${entriesErr === null ? 'loads' : codes(entriesErr)}; the same patch with a plain bone besides -> ${line(boneLine, null)}`,
    'a bone and a track are told chain from single by a test before Check.object, and a patch meets a bespoke bone refusal first; none of those tests looks at an x- key, so each entry is an object Check.object vouches for and the door is open there. That the records change no byte of the build is BU08\'s',
  );

  const status = one(refusals(() => parseConfig({ ...minimalConfig(), status: { gate: 'green' } })));
  const nested = one(refusals(() => parseConfig({ ...minimalConfig(), motion: { ...(minimalConfig().motion as Record<string, unknown>), colour: 'warm' } })));
  const doors = (q: Problem | null): boolean => q !== null && q.detail.includes('a project\'s own record goes under a key beginning "x-" (any JSON, read by nothing)') && q.detail.includes('a remark under note or <name>_note (a string)');
  say(
    'CF52_A_PLAIN_UNKNOWN_KEY_IS_STILL_REFUSED_AND_THE_REFUSAL_NAMES_BOTH_DOORS',
    status?.code === 'CONFIG_KEY_KNOWN' && status.object === 'config.status' && status.detail.startsWith('is not a field here; known: key, ') && doors(status) && nested?.code === 'CONFIG_KEY_KNOWN' && nested.object === 'config.motion.colour' && doors(nested),
    `status: {"gate":"green"} -> ${line(status, null)}; motion.colour -> ${nested === null ? 'not one refusal' : `${nested.code} ${nested.object}, naming the doors: ${doors(nested)}`}`,
    'issue #70: the downstream author stripped the keys from a copy on every rebuild because the refusal listed the known fields and stopped; typo protection is the point of the loader, so the key is still refused, and the refusal now says where a record goes',
  );

  const near = ['xstatus', 'x_status', 'X-status', 'x-'].map((k) => ({ k, q: one(refusals(() => parseConfig({ ...minimalConfig(), [k]: { gate: 'green' } }))) }));
  const shortest = refusals(() => parseConfig({ ...minimalConfig(), 'x-s': 1 }));
  say(
    'CF53_XSTATUS_X_UNDERSCORE_A_CAPITAL_X_AND_A_BARE_X_DASH_ARE_REFUSED_AND_X_DASH_ONE_CHARACTER_LOADS',
    near.every(({ k, q }) => q?.code === 'CONFIG_KEY_KNOWN' && q.object === `config.${k}` && doors(q)) && shortest === null,
    `${near.map(({ k, q }) => `"${k}" -> ${q === null ? 'not one refusal' : `${q.code} ${q.object}`}`).join('; ')}; "x-s" -> ${codes(shortest)}`,
    'the prefix is exactly "x-" and a name after it: a near miss is a typo the loader names, not a record it swallows, and a bare "x-" names nothing',
  );

  const retiredAt = (key: string): Problem | null => one(refusals(() => parseConfig({ ...minimalConfig(), generation: { ...fixtureGeneration(), [key]: key === 'seed0' ? 3 : [3, 7] } })));
  const tried = retiredAt('seeds_tried');
  const seed0 = retiredAt('seed0');
  const structured = (q: Problem | null): boolean => q?.code === 'CONFIG_KEY_RETIRED' && q.detail.includes('the search belongs in generation.seed_note') && q.detail.includes('or as a structured record in generation.x-seeds_tried');
  say(
    'CF54_A_RETIRED_SEED_KEY_STAYS_RETIRED_AND_ITS_REFUSAL_NAMES_THE_STRUCTURED_DOOR',
    structured(tried) && tried?.object === 'config.generation.seeds_tried' && structured(seed0) && seed0?.object === 'config.generation.seed0',
    `generation.seeds_tried -> ${line(tried, null)}; generation.seed0 -> ${seed0 === null ? 'not one refusal' : `${seed0.code}, naming the structured door: ${structured(seed0)}`}`,
    'issue #70: a list of seeds with reasons is exactly the record the string rule refused; the retired key keeps its sentence, because a plain seeds_tried still is not a field, and gains the place a structured search now goes',
  );

  const objNote = one(refusals(() => parseConfig({ ...minimalConfig(), status_note: { gate: 'green' } })));
  const samplerNote = one(refusals(() => parseConfig({ ...minimalConfig(), generation: { ...fixtureGeneration(), sampler: { ...(fixtureGeneration().sampler as Record<string, unknown>), note: 4 } } })));
  const recordDoor = (q: Problem | null): boolean => q?.code === 'CONFIG_FIELD_TYPE' && q.detail.includes('an annotation is a string — a structured record goes under a key beginning "x-" (any JSON, read by nothing)');
  say(
    'CF55_A_NON_STRING_ANNOTATION_IS_STILL_REFUSED_AND_ITS_REFUSAL_NAMES_THE_RECORD_DOOR',
    recordDoor(objNote) && objNote?.object === 'config.status_note' && objNote.detail.startsWith('is {"gate":"green"}; ') && recordDoor(samplerNote) && samplerNote?.object === 'config.generation.sampler.note',
    `status_note: {"gate":"green"} -> ${line(objNote, null)}; generation.sampler.note: 4 -> ${samplerNote === null ? 'not one refusal' : `${samplerNote.code} ${samplerNote.object}`}`,
    'a note is prose beside the value it explains, and the string rule is what keeps it that; an author who wrote an object there meant a record, and is told where one goes',
  );

  // The part-name maps: the refusal an x- key meets there, measured, is the one
  // any part the plan does not make meets — the same code and the same words.
  const mapCase = (name: string, edit: (c: Record<string, unknown>, key: string) => void): { x: string[]; plain: string[] } => {
    const run = (key: string): string[] => {
      const c = minimalConfig();
      edit(c, key);
      return refusals(() => parseConfig(c))?.problems.map((q) => `${q.code} ${q.object} — ${q.detail}`.replaceAll(key, '<part>')) ?? [];
    };
    return { x: run('x-foo'), plain: run(`ghost_${name}`) };
  };
  const maps = {
    meshes: mapCase('meshes', (c, k) => { (c.meshes as Record<string, unknown>)[k] = { grid: 8, r: 4, segments: ['chest'] }; }),
    regions: mapCase('regions', (c, k) => { (c.regions as Record<string, unknown>)[k] = 'head'; }),
    still: mapCase('still', (c, k) => {
      const m = c.motion as { blink: Record<string, unknown> };
      m.blink.still = { [k]: { row: 3, bone: 'chest' } };
    }),
  };
  const shut = Object.values(maps).every((m) => m.x.length === 1 && m.x.join() === m.plain.join());
  const partCfg = minimalConfig();
  ((partCfg.assemble as Record<string, unknown>).plan as unknown[]).push(['x-cape', 'full', 'bottomwear']);
  (partCfg.regions as Record<string, unknown>)['x-cape'] = 'hip';
  const partErr = refusals(() => parseConfig(partCfg));
  const partMissing = structuredClone(partCfg);
  delete (partMissing.regions as Record<string, unknown>)['x-cape'];
  const unattached = one(refusals(() => parseConfig(partMissing)));
  say(
    'CF56_THE_DOOR_IS_SHUT_INSIDE_MESHES_REGIONS_AND_BLINK_STILL_WHERE_AN_X_KEY_IS_A_PART_NAME',
    shut && maps.meshes.x[0].startsWith('CONFIG_NAME_RESOLVES config.meshes.<part> — names a part that neither assemble.plan nor assemble.patches makes') && maps.still.x[0].startsWith('CONFIG_NAME_RESOLVES config.motion.blink.still.<part> — names "<part>", which config.regions does not attach') && partErr === null && unattached?.code === 'CONFIG_PART_ATTACHED' && unattached.object === 'part "x-cape"',
    `${Object.entries(maps).map(([k, m]) => `${k}["x-foo"] -> ${m.x.join('; ') || 'loads'} (a part named ghost_${k}: ${m.x.join() === m.plain.join() ? 'the same' : m.plain.join('; ')})`).join(' | ')}; a plan part named x-cape on a region -> ${codes(partErr)}, and with its region removed -> ${line(unattached, null)}`,
    'issue #70: meshes, regions and blink.still are keyed by part name, so an x- key there is a part name and meets whatever a part the plan does not make meets — it is never a record nothing reads. The positive half: a part named x-cape is a part, attached and required to be like any other',
  );

  const dir = temp('records-early');
  try {
    const early = { key: 'fixture', ...kinds, seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, ...kinds }, assemble: { rig_scale: 0.5, ...kinds } };
    const paintOnly = { key: 'fixture', ...kinds, generation: { ...fixtureGeneration(), ...kinds, sampler: { ...(fixtureGeneration().sampler as Record<string, unknown>), ...kinds } } };
    writeFileSync(join(dir, 'early.json'), JSON.stringify(early));
    writeFileSync(join(dir, 'paint.json'), JSON.stringify(paintOnly));
    writeFileSync(join(dir, 'typo.json'), JSON.stringify({ ...early, status: { gate: 'green' } }));
    const layersErr = refusals(() => loadEarlyConfig(join(dir, 'early.json'), 'layers'));
    const paintErr = refusals(() => loadEarlyConfig(join(dir, 'paint.json'), 'paint'));
    const typo = one(refusals(() => loadEarlyConfig(join(dir, 'typo.json'), 'layers')));
    say(
      'CF57_AN_EARLY_DOOR_ACCEPTS_A_RECORD_AND_STILL_REFUSES_A_PLAIN_UNKNOWN_NAMING_THE_DOORS',
      layersErr === null && paintErr === null && typo?.code === 'CONFIG_KEY_KNOWN' && typo.object === 'config.status' && doors(typo),
      `loadEarlyConfig(…, "layers") with records at config, seethrough and assemble -> ${codes(layersErr)}; loadEarlyConfig(…, "paint") with records at config, generation and generation.sampler -> ${codes(paintErr)}; the layers config plus a plain status -> ${line(typo, null)}`,
      'the early doors read through the same Check.object, so a config that carries its records from the first step is not refused before the rig exists and accepted after',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #92: `config.constraints`, rig-c's own constraint shapes. The
 * loader owns the list, each entry's `type` and `name`, the bone names, and
 * what cannot mean what it says on the declared bones; every other field is
 * rigc's (RG59, BU15). The fixture is {@link minimalConfig} plus a scene
 * target `tgt` under root: bones root, hip, chest, head, hem0, hem1, tgt —
 * hem0's parent hip, hem1's hem0.
 */
function constraintCfg(constraints: unknown): Record<string, unknown> {
  const c = minimalConfig();
  (c.bones as unknown[]).push({ name: 'tgt', parent: 'root', at: [40, 20] });
  c.constraints = constraints;
  return c;
}

/** Each kind once, with a record, a note, a field rigc does not read, and an ik and a transform sharing a name. */
function everyKind(): Array<Record<string, unknown>> {
  return [
    { name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt', mixx: 1, 'x-why': { issue: 92 } },
    { name: 'aim', type: 'ik', bones: ['head'], target: 'tgt', note: 'the head turns toward the scene' },
    { name: 'reach', type: 'transform', bones: ['chest'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } },
    { name: 'ride', type: 'path', bones: ['hem0'], slot: 'robe' },
    { name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 },
    { name: 'dial', type: 'slider', animation: 'idle', bone: 'tgt', property: 'x' },
  ];
}

/**
 * The bone-field table held to rigc's `RIG_KEYS`: every field it names is a
 * key of rigc's shape for that kind, and no key of rigc's five shapes is a
 * record or annotation name (which `constraintForRig` leaves out). Returns
 * what disagrees; parameters so a planted table and a planted shape can be
 * shown to disagree.
 */
function boneFieldsAgainstRigc(table: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>>, keys: Readonly<Record<string, readonly string[]>>): string[] {
  const shape: Record<string, string> = { ik: 'RigIkConstraint', transform: 'RigTransformConstraint', path: 'RigPathConstraint', physics: 'RigPhysicsConstraint', slider: 'RigSliderConstraint' };
  const out: string[] = [];
  const kinds = RIG_SKIN_CONSTRAINT_KEYS as readonly string[];
  if (Object.keys(table).join(',') !== kinds.join(',')) out.push(`the table's kinds are ${Object.keys(table).join(', ')}; rigc's are ${kinds.join(', ')}`);
  for (const kind of kinds) {
    const own = keys[shape[kind]] ?? [];
    for (const [field] of table[kind] ?? []) if (!own.includes(field)) out.push(`${kind}.${field} is not a key of rigc's ${shape[kind]}`);
    for (const key of own) if (isDoorKey(key)) out.push(`rigc's ${shape[kind]} reads "${key}", a key the loader treats as a record or an annotation`);
  }
  return out;
}

function runConstraintConfigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  runCli: RunCli,
  writeRigFixture: typeof originalWriteRigFixture,
): void {
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  const line = (q: Problem | null, err: PartsError | null): string => (q === null ? codes(err) : `${q.code}: ${q.object} — ${q.detail}`);
  const load = (constraints: unknown): PartsError | null => refusals(() => parseConfig(constraintCfg(constraints)));
  const edited = (i: number, edit: (c: Record<string, unknown>) => void): Array<Record<string, unknown>> => {
    const list = everyKind();
    edit(list[i]);
    return list;
  };

  const green = load(everyKind());
  const none = refusals(() => parseConfig(minimalConfig()));
  const empty = load([]);
  say(
    'CF58_EACH_OF_RIGCS_FIVE_CONSTRAINT_KINDS_LOADS_WITH_ITS_BONES_RESOLVED_AND_ITS_OTHER_FIELDS_UNREAD',
    green === null && none === null && empty === null,
    `an ik over hem0 and hem1 with a field rigc does not read (mixx) and an x- record, a one-bone ik with a note, a transform sharing the ik's name, a path naming a slot, a physics on a link, a slider on the target -> ${codes(green)}; no constraints -> ${codes(none)}; [] -> ${codes(empty)}`,
    'issue #92: the list is rigc\'s shape, verbatim — the loader resolves the bones and leaves mixx, slot and animation to rigc, which refuses them in its own words (RG59); an ik and a transform may share a name because rigc finds a constraint by its kind and its name',
  );

  const misses: Array<[string, number, (c: Record<string, unknown>) => void, string, string]> = [
    ['an ik link', 0, (c) => { c.bones = ['hem0', 'ghost']; }, 'config.constraints[0].bones[1]', 'ik constraint "reach"'],
    ['an ik target', 1, (c) => { c.target = 'ghost'; }, 'config.constraints[1].target', 'ik constraint "aim"'],
    ['a transform source', 2, (c) => { c.source = 'ghost'; }, 'config.constraints[2].source', 'transform constraint "reach"'],
    ['a path bone', 3, (c) => { c.bones = ['ghost']; }, 'config.constraints[3].bones[0]', 'path constraint "ride"'],
    ['a physics bone', 4, (c) => { c.bone = 'ghost'; }, 'config.constraints[4].bone', 'physics constraint "sway"'],
    ['a slider bone', 5, (c) => { c.bone = 'ghost'; }, 'config.constraints[5].bone', 'slider constraint "dial"'],
  ];
  const missOut = misses.map(([what, i, edit, object, label]) => {
    const err = load(edited(i, edit));
    const q = one(err);
    const ok = q?.code === 'CONFIG_NAME_RESOLVES' && q.object === object && q.detail === `names "ghost", which config.bones does not declare (${label}); the bones that exist: root, hip, chest, head, hem0, hem1, tgt`;
    return { what, ok, got: line(q, err) };
  });
  say(
    'CF59_A_BONE_NO_CONFIG_DECLARES_IS_REFUSED_IN_EVERY_BONE_FIELD_OF_THE_FIVE_KINDS_NAMING_THE_CONSTRAINT_FIELD_AND_NAME',
    missOut.every((m) => m.ok),
    missOut.every((m) => m.ok) ? `${missOut.length} fields, each one refusal; e.g. ${missOut[0].got}` : missOut.filter((m) => !m.ok).map((m) => `${m.what}: ${m.got}`).join(' | '),
    'everything resolves by name, and a miss is refused by name: the constraint, the field, the name and the bones that exist, before rigc\'s parser says only that the rig does not declare it',
  );

  const twice = one(load([...everyKind(), { name: 'reach', type: 'ik', bones: ['head'], target: 'tgt' }]));
  say(
    'CF60_TWO_CONSTRAINTS_OF_ONE_KIND_UNDER_ONE_NAME_ARE_REFUSED_AND_TWO_KINDS_MAY_SHARE_ONE',
    twice?.code === 'CONFIG_CONSTRAINT_NAME_UNIQUE' && twice.object === 'config.constraints[6].name' && twice.detail.startsWith('names the ik constraint "reach" again (first at constraints[0])') && green === null,
    `a second ik "reach" -> ${line(twice, null)}; the ik "reach" and the transform "reach" of CF58 -> ${codes(green)}`,
    'rig-c 2.10.1 resolves a constraint by its kind and its name (SkeletonData.findConstraint(name, type)) and refuses two of a kind under one name, so the loader keeps that identity — not a stricter one rigc measured production rigs breaking',
  );

  const typeCase = (edit: (c: Record<string, unknown>) => void): Problem | null => one(load(edited(1, edit)));
  const aimType = typeCase((c) => { c.type = 'aim'; });
  const capital = typeCase((c) => { c.type = 'IK'; });
  const untyped = typeCase((c) => { delete c.type; });
  const fiveNamed = `one of ${(RIG_SKIN_CONSTRAINT_KEYS as readonly string[]).join(', ')} is required`;
  say(
    'CF61_A_TYPE_RIGCS_UNION_DOES_NOT_NAME_IS_REFUSED_NAMING_THE_FIVE_AND_AN_ABSENT_ONE_IS_REQUIRED',
    aimType?.code === 'CONFIG_CONSTRAINT_TYPE_KNOWN' && aimType.object === 'config.constraints[1].type' && aimType.detail.startsWith(`is "aim"; ${fiveNamed}`) &&
      capital?.code === 'CONFIG_CONSTRAINT_TYPE_KNOWN' && capital.detail.startsWith(`is "IK"; ${fiveNamed}`) &&
      untyped?.code === 'CONFIG_FIELD_PRESENT' && untyped.object === 'config.constraints[1].type',
    `"aim" -> ${line(aimType, null)}; "IK" -> ${capital === null ? 'not one refusal' : `${capital.code} ${capital.object}`}; no type -> ${untyped === null ? 'not one refusal' : `${untyped.code} ${untyped.object}`}`,
    'the five kinds are read off rigc (RIG_SKIN_CONSTRAINT_KEYS), not typed here; rigc refuses an unknown type too, but the config is the input that is wrong, and "IK" is not a near miss to map to "ik" — no silent mapping of an unknown name to a nearby one',
  );

  const nameless = one(load(edited(1, (c) => { delete c.name; })));
  const blank = one(load(edited(1, (c) => { c.name = ''; })));
  const numbered = one(load(edited(1, (c) => { c.name = 3; })));
  say(
    'CF62_A_CONSTRAINT_WITHOUT_A_NON_EMPTY_STRING_NAME_IS_REFUSED',
    nameless?.code === 'CONFIG_FIELD_PRESENT' && nameless.object === 'config.constraints[1].name' && blank?.code === 'CONFIG_FIELD_TYPE' && blank.object === 'config.constraints[1].name' && numbered?.code === 'CONFIG_FIELD_TYPE' && numbered.detail.startsWith('is 3;'),
    `no name -> ${line(nameless, null)}; "" -> ${blank === null ? 'not one refusal' : `${blank.code} ${blank.object}`}; 3 -> ${numbered === null ? 'not one refusal' : `${numbered.code}: ${numbered.detail}`}`,
    'a constraint is found by its kind and its name, so a constraint with no name is one nothing can key, mix or exempt',
  );

  const shapes: Array<[string, unknown, string, string]> = [
    ['an object for the list', { reach: everyKind()[0] }, 'CONFIG_FIELD_TYPE', 'config.constraints'],
    ['a string for an entry', ['reach'], 'CONFIG_FIELD_TYPE', 'config.constraints[0]'],
    ['a number for a note', edited(1, (c) => { c.note = 4; }), 'CONFIG_FIELD_TYPE', 'config.constraints[1].note'],
    ['a name for a list of bones', edited(0, (c) => { c.bones = 'hem0'; }), 'CONFIG_FIELD_TYPE', 'config.constraints[0].bones'],
    ['a list for one bone', edited(4, (c) => { c.bone = ['hem1']; }), 'CONFIG_FIELD_TYPE', 'config.constraints[4].bone'],
  ];
  const shapeOut = shapes.map(([what, value, code, object]) => {
    const err = load(value);
    const q = one(err);
    return { what, ok: q?.code === code && q.object === object, got: line(q, err) };
  });
  say(
    'CF63_A_LIST_THAT_IS_NOT_ONE_AN_ENTRY_THAT_IS_NOT_AN_OBJECT_AND_A_BONE_FIELD_THAT_HOLDS_NO_NAME_ARE_REFUSED',
    shapeOut.every((s) => s.ok),
    shapeOut.map((s) => `${s.what} -> ${s.ok ? s.got.split(' — ')[0] : `WRONG: ${s.got}`}`).join('; '),
    'what the loader owns it refuses by shape: the list, the entry, an annotation (a string, as everywhere) and the fields that name bones; a bone field holding no name has nothing to resolve',
  );

  // CF64 — an ik's bones as a shape are rigc's (issue #103): the loader passes every shape, and rigc's
  // refusal reaches the author through the rig command in rigc's words. The rig fixture (fixtures/rig.ts)
  // under --idle-keys direct, so no control stands anywhere: hem1's parents are hem0, body, root, and
  // hem0's is body. The sentences are rig-c 2.15.0's (ikShapeFault, src/assertions/bodies/a47.ts),
  // filled in by hand from those parents.
  const ikShapes: Array<[string, string[], string]> = [
    ['[body, hem1]', ['body', 'hem1'], 'ik constraint "reach": "hem1" is not a child of "body" ("hem0" stands between), so the two-bone solve is not of the chain drawn'],
    ['[hem1, hem0]', ['hem1', 'hem0'], 'ik constraint "reach": "hem0" is not a child of "hem1" ("hem1" is not above it; its parent is "body"), so the two-bone solve is not of the chain drawn'],
    ['[body, hem0, hem1]', ['body', 'hem0', 'hem1'], 'ik constraint "reach" names 3 bones ("body", "hem0", "hem1"); the solver applies one or two, so a constraint over 3 moves nothing'],
  ];
  const shapeDir = temp('constraints-ik-shape');
  try {
    const shapeRuns = ikShapes.map(([what, bones, sentence], i) => {
      const cfg = constraintConfig([{ name: 'reach', type: 'ik', bones, target: 'tgt' }]);
      const loaded = refusals(() => parseConfig(cfg));
      const f = writeRigFixture(join(shapeDir, String(i)), cfg);
      const out = join(shapeDir, String(i), 'out');
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', out, '--idle-keys', 'direct']);
      const fails = r.out.split('\n').filter((l) => l.includes('FAIL'));
      const ok = loaded === null && r.status === 1 && fails.length === 1 && fails[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') && fails[0].includes(sentence) && !fails[0].includes('--idle-keys direct`') && !existsSync(out);
      return { what, ok, got: `loader ${codes(loaded)}, rig exit ${r.status}, ${fails.length} FAIL line(s)${fails[0] === undefined ? '' : `: …${fails[0].slice(Math.max(0, fails[0].indexOf('ik constraint')), fails[0].indexOf('ik constraint') + 110)}…`}, --out ${existsSync(out) ? 'WRITTEN' : 'not written'}` };
    });
    const pairCfg = constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' }]);
    const pairFix = writeRigFixture(join(shapeDir, 'pair'), pairCfg);
    const pairRun = runCli(['rig', '--config', pairFix.config, '--parts', pairFix.parts, '--out', join(shapeDir, 'pair', 'out'), '--idle-keys', 'direct']);
    const oneCfg = constraintConfig([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'tgt' }]);
    const oneFix = writeRigFixture(join(shapeDir, 'one'), oneCfg);
    const oneRun = runCli(['rig', '--config', oneFix.config, '--parts', oneFix.parts, '--out', join(shapeDir, 'one', 'out'), '--idle-keys', 'direct']);
    say(
      'CF64_AN_IK_OVER_A_PAIR_THAT_IS_NOT_PARENT_AND_CHILD_OR_OVER_THREE_LOADS_AND_RIGC_REFUSES_IT_AT_RIG_IN_ITS_OWN_WORDS',
      shapeRuns.every((s) => s.ok) && pairRun.status === 0 && oneRun.status === 0 && existsSync(join(shapeDir, 'pair', 'out', 'rig.json')) && existsSync(join(shapeDir, 'one', 'out', 'rig.json')),
      `${shapeRuns.map((s) => `${s.what} -> ${s.ok ? '' : 'WRONG: '}${s.got}`).join('; ')}; positive: [hem0, hem1] -> rig exit ${pairRun.status}, [hem1] -> rig exit ${oneRun.status}`,
      'issue #103: from rig-c 2.15.0 the rig-spec parser refuses an ik over more than two bones, or over a pair whose second bone is not the first\'s child, by name (firejune/rigc#1205), so the loader\'s own refusal of #92 is gone and nothing here re-implements it; what holds is that rigc\'s sentence reaches the author on the one FAIL line, with nothing of this package\'s added where no control stands between',
    );
  } finally {
    rmSync(shapeDir, { recursive: true, force: true });
  }

  const under = one(load([{ name: 'reach', type: 'ik', bones: ['hem0'], target: 'hem1' }]));
  const itself = one(load([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'hem1' }]));
  const sourced = one(load([{ name: 'follow', type: 'transform', bones: ['hip'], source: 'head', properties: { rotate: { to: { rotate: {} } } } }]));
  const outside = load([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'chest' }, { name: 'follow', type: 'transform', bones: ['chest'], source: 'hem1', properties: { x: { to: { x: {} } } } }]);
  say(
    'CF65_A_TARGET_OR_SOURCE_THAT_MOVES_WITH_THE_BONES_ITS_CONSTRAINT_DRIVES_IS_REFUSED_AND_ONE_BESIDE_THEM_LOADS',
    under?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && under.object === 'config.constraints[0].target' && under.detail.startsWith('is "hem1", which sits under "hem0" (hem1 < hem0), a bone ik constraint "reach" drives;') &&
      itself?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && itself.detail.startsWith('is "hem1", which ik constraint "aim" also drives;') &&
      sourced?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && sourced.object === 'config.constraints[0].source' && sourced.detail.startsWith('is "head", which sits under "hip" (head < chest < hip)') &&
      outside === null,
    `ik over hem0 following hem1 -> ${line(under, null)}; ik over hem1 following hem1 -> ${itself === null ? 'not one refusal' : itself.code}; transform over hip reading head -> ${sourced === null ? 'not one refusal' : `${sourced.object}: ${sourced.detail.slice(0, 60)}…`}; an ik over hem1 following chest and a transform over chest reading hem1 -> ${codes(outside)}`,
    'a bone a constraint follows that moves with the bones it drives is a loop the solver chases; rigc measures that parentage only where a rig declares it (A25, which the rig stage declares — RG60), and the stage whose input is wrong is this one',
  );

  const agree = boneFieldsAgainstRigc(CONSTRAINT_BONE_FIELDS, RIG_KEYS as unknown as Record<string, readonly string[]>);
  const typo = boneFieldsAgainstRigc({ ...CONSTRAINT_BONE_FIELDS, ik: [['bones', 'list'], ['targett', 'one']] }, RIG_KEYS as unknown as Record<string, readonly string[]>);
  const noted = boneFieldsAgainstRigc(CONSTRAINT_BONE_FIELDS, { ...(RIG_KEYS as unknown as Record<string, readonly string[]>), RigPhysicsConstraint: [...RIG_KEYS.RigPhysicsConstraint, 'note'] });
  say(
    'CF66_THE_BONE_FIELD_TABLE_NAMES_ONLY_RIGCS_OWN_KEYS_AND_NO_RIGC_CONSTRAINT_KEY_IS_A_RECORD_OR_AN_ANNOTATION',
    agree.length === 0 && typo.length === 1 && typo[0] === 'ik.targett is not a key of rigc\'s RigIkConstraint' && noted.length === 1 && noted[0].includes('reads "note"'),
    `against the installed rig-c's RIG_KEYS: ${agree.length === 0 ? 'every field a key of its kind, no key a door' : agree.join('; ')}; planted "targett" -> ${typo.join('; ') || 'not named'}; planted a physics key "note" -> ${noted.join('; ') || 'not named'}`,
    'the one table kept of rigc\'s shapes is the bone-bearing field names, typed against rigc\'s interfaces and held at run time to rigc\'s RIG_KEYS; and since the rig stage leaves records and annotations out of what it hands rigc, no key rigc reads may look like one',
  );

  const dir = temp('constraints-early');
  try {
    writeFileSync(join(dir, 'early.json'), JSON.stringify({ key: 'fixture', seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true }, assemble: { rig_scale: 0.5 }, constraints: 'not read yet' }));
    const early = refusals(() => loadEarlyConfig(join(dir, 'early.json'), 'layers'));
    const full = one(load('not read yet'));
    say(
      'CF67_AN_EARLY_DOOR_CARRIES_CONSTRAINTS_UNREAD_AND_THE_FULL_LOADER_READS_THEM',
      early === null && full?.code === 'CONFIG_FIELD_TYPE' && full.object === 'config.constraints',
      `loadEarlyConfig(…, "layers") with constraints "not read yet" -> ${codes(early)}; parseConfig with the same -> ${line(full, null)}`,
      'constraints are written after the bones exist, like meshes and motion; a step before that carries the section without vouching for it, and the full loader, in front of rig and build, reads it',
    );

    // The refusal comes before any rigc process, at rig and at build.
    const fixture = writeRigFixture(join(dir, 'rig'), constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'ghost'], target: 'tgt' }]));
    const calls: string[] = [];
    const counting: RigcRunner = (args) => {
      calls.push(args[0] ?? '');
      return { status: 1, out: 'counting runner: no rigc here' };
    };
    const scratch = join(dir, 'scratch');
    mkdirSync(scratch, { recursive: true });
    const atRig = refusals(() => rigStage({ config: fixture.config, parts: fixture.parts, out: join(dir, 'rig-out') }, counting, scratch, () => {}));
    const cleanFixture = writeRigFixture(join(dir, 'clean'), constraintConfig([{ name: 'aim', type: 'ik', bones: ['eye'], target: 'tgt' }]));
    const reached = refusals(() => rigStage({ config: cleanFixture.config, parts: cleanFixture.parts, out: join(dir, 'clean-out') }, counting, scratch, () => {}));
    const q = one(atRig);
    say(
      'CF68_AN_UNRESOLVED_CONSTRAINT_BONE_STOPS_THE_RIG_STAGE_BEFORE_ANY_RIGC_PROCESS',
      q?.code === 'CONFIG_NAME_RESOLVES' && q.object === 'config.constraints[0].bones[1]' && calls.length === 1 && reached?.problems[0]?.code === 'RIG_RIGC_GREEN' && !existsSync(join(dir, 'rig-out')),
      `rig -> ${line(q, atRig)}; rigc calls: ${calls.length} (the unforged config's one: ${calls.join(', ')}, answered red by the counting runner -> ${reached?.problems[0]?.code ?? 'no refusal'}); rig-out written: ${existsSync(join(dir, 'rig-out'))}`,
      'the loader runs in front of the rig stage, so a name that does not resolve never reaches a rigc process; the unforged config reaching the runner is the witness that the count of one is not a runner nobody calls',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Issue #35: a blink group with no members, and brows stated without their drop, are the loader's refusals — before rig or build starts rigc. */
function runBlinkConfigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  ROOT: string,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  writeProposeFixture: typeof originalWriteProposeFixture,
  readPartSet: typeof originalReadPartSet,
  proposalConfig: ProposalConfig,
): void {
  const blinkCfg = (edit: (b: Record<string, unknown>) => void): Record<string, unknown> => {
    const c = minimalConfig();
    edit((c.motion as Record<string, unknown>).blink as Record<string, unknown>);
    return c;
  };
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  // Issue #1304: t remains the first scalar time; more is explicitly optional.
  const scalar1304 = parseConfig(blinkCfg(() => {})).motion.blink;
  const more1304 = parseConfig(blinkCfg((b) => { b.more = [2, 3]; })).motion.blink;
  say(
    'CF1304_MORE_TIMES_LOAD_WITHOUT_REPLACING_SCALAR_T_OR_INVENTING_A_LIST',
    scalar1304?.t === 1.5 && !Object.hasOwn(scalar1304, 'more') &&
      more1304?.t === 1.5 && JSON.stringify(more1304.more) === '[2,3]',
    `absent ${JSON.stringify(scalar1304)}; declared ${JSON.stringify(more1304)}`,
    'issue #1304: omission preserves the scalar-only shape; a nonempty increasing list loads in its declared order',
  );
  const morePlants1304: Array<[string, unknown, string]> = [
    ['CF1304_MORE_NONARRAY', 2, 'more'],
    ['CF1304_MORE_NULL', null, 'more'],
    ['CF1304_MORE_OBJECT', { t: 2 }, 'more'],
    ['CF1304_MORE_EMPTY', [], 'more'],
    ['CF1304_MORE_NONNUMBER', ['2'], 'more[0]'],
    ['CF1304_MORE_NAN', [2, NaN], 'more[1]'],
    ['CF1304_MORE_INFINITY', [2, Infinity], 'more[1]'],
    ['CF1304_MORE_NEGATIVE_INFINITY', [-Infinity], 'more[0]'],
    ['CF1304_MORE_DUPLICATE', [2, 2], 'more[1]'],
    ['CF1304_MORE_DECREASING', [3, 2], 'more[1]'],
    ['CF1304_MORE_EQUALS_T', [1.5], 'more[0]'],
    ['CF1304_MORE_BEFORE_T', [1.4], 'more[0]'],
    ['CF1304_MORE_SPARSE_ENTRY', Array(1), 'more[0]'],
  ];
  for (const [name, value, field] of morePlants1304) {
    // Parse the object directly: JSON.stringify would turn nonfinite values into null.
    const err = refusals(() => parseConfig(blinkCfg((b) => { b.more = value; })));
    const problem = one(err);
    say(name,
      problem?.code === 'CONFIG_BLINK_MORE_TIMES' && problem.object === `config.motion.blink.${field}`,
      `${String(value)} -> ${problem === null ? codes(err) : `${problem.code}: ${problem.object} — ${problem.detail}`}`,
      'issue #1304: each independently planted invalid list names more or its offending entry; sorting, deduplication and fallback would hide the input error',
    );
  }
  const arrayT1304 = one(refusals(() => parseConfig(blinkCfg((b) => { b.t = [1.5, 2]; }))));
  say('CF1304_T_STAYS_SCALAR',
    arrayT1304?.code === 'CONFIG_FIELD_TYPE' && arrayT1304.object === 'config.motion.blink.t',
    JSON.stringify(arrayT1304), 'issue #1304: more does not widen or replace the existing scalar t contract');
  const stillMore1304 = refusals(() => parseConfig(blinkCfg((b) => {
    b.more = [2]; b.still = { face: { row: 3, bone: 'head' } };
  })));
  const stillMoreGood1304 = refusals(() => parseConfig(blinkCfg((b) => {
    b.more = [2]; b.still = { face: { row: 3, bone: 'chest' } };
  })));
  say('CF1304_STILL_CUTOFF_NAMES_EVERY_BLINK_ENTRY',
    stillMoreGood1304 === null && stillMore1304?.problems.length === 2 &&
      stillMore1304.problems.every(p => p.code === 'CONFIG_STILL_OFF_THE_BLINK') &&
      stillMore1304.problems[0].object.endsWith('(config.motion.blink.t)') &&
      stillMore1304.problems[1].object.endsWith('(config.motion.blink.more[0])'),
    JSON.stringify(stillMore1304?.problems),
    'issue #1304: one shared still group failure names both owning blinks; the same cut on a non-eye bone loads');
  const noEyes = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = []))));
  const noBrows = refusals(() => parseConfig(blinkCfg((b) => (b.brows = []))));
  const eyesOnly = refusals(() => parseConfig(blinkCfg((b) => {
    delete b.brows;
    delete b.brow_drop;
  })));
  const noBlink = refusals(() => parseConfig((() => {
    const c = minimalConfig();
    delete (c.motion as Record<string, unknown>).blink;
    return c;
  })()));
  const e = one(noEyes);
  const b = one(noBrows);
  say(
    'CF30_AN_EMPTY_BLINK_GROUP_IS_REFUSED_BY_NAME_AND_A_BLINK_WITHOUT_BROWS_OR_NO_BLINK_LOADS',
    e?.code === 'CONFIG_BLINK_GROUP_MEMBERS' &&
      e.object === 'config.motion.blink.eyes' &&
      e.detail.includes('eyewhite-r / eyewhite-l') &&
      e.detail.includes('leave config.motion.blink out') &&
      b?.code === 'CONFIG_BLINK_GROUP_MEMBERS' &&
      b.object === 'config.motion.blink.brows' &&
      b.detail.includes('eyebrow-r / eyebrow-l') &&
      eyesOnly === null &&
      noBlink === null,
    `eyes [] -> ${e === null ? codes(noEyes) : `${e.code}: ${e.object} — ${e.detail}`}; brows [] -> ${codes(noBrows)}; no brows and no brow_drop -> ${codes(eyesOnly)}; no blink -> ${codes(noBlink)}`,
    'issue #35: rigc refuses a group with no members (group "eyes" declares no members), but at the rig gate, one stage after the input that was wrong; the loader names the field and the tags that would have filled it, and the two shapes the proposer now writes — eyes only, and no blink — both load',
  );

  const dropless = one(refusals(() => parseConfig(blinkCfg((b) => delete b.brow_drop))));
  const browless = one(refusals(() => parseConfig(blinkCfg((b) => delete b.brows))));
  say(
    'CF31_BROWS_AND_BROW_DROP_ARE_STATED_TOGETHER_OR_NOT_AT_ALL',
    dropless?.code === 'CONFIG_BLINK_BROWS_PAIRED' && dropless.object === 'config.motion.blink.brow_drop' && browless?.code === 'CONFIG_BLINK_BROWS_PAIRED' && browless.object === 'config.motion.blink.brows',
    `brows without brow_drop -> ${dropless === null ? 'not one refusal' : `${dropless.code} ${dropless.object}`}; brow_drop without brows -> ${browless === null ? 'not one refusal' : `${browless.code}: ${browless.object} — ${browless.detail}`}`,
    'brows became optional so an eyebrow-less figure can be stated; without the pairing, a drop with no brows would be a value nothing reads and brows with no drop a value the idle would have to invent',
  );

  const twiceEyes = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = ['head', 'head']))));
  // hip, not chest: the fixture keys chest.translatey with a single track, so
  // a brows group naming chest is also two tracks on one property (issue #49).
  const thriceBrows = refusals(() => parseConfig(blinkCfg((b) => (b.brows = ['head', 'hip', 'head', 'head']))));
  const bothOnce = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = ['head', 'chest']))));
  const te = one(twiceEyes);
  const tb = one(thriceBrows);
  say(
    'CF40_A_BLINK_GROUP_NAMING_A_BONE_TWICE_IS_REFUSED_BY_NAME_WITH_ITS_INDICES',
    te?.code === 'CONFIG_BLINK_GROUP_UNIQUE' &&
      te.object === 'config.motion.blink.eyes' &&
      te.detail.startsWith('names "head" twice (at [0], [1]); each bone is named once') &&
      tb?.code === 'CONFIG_BLINK_GROUP_UNIQUE' &&
      tb.object === 'config.motion.blink.brows' &&
      tb.detail.startsWith('names "head" 3 times (at [0], [2], [3])') &&
      bothOnce === null,
    `eyes ["head", "head"] -> ${te === null ? codes(twiceEyes) : `${te.code}: ${te.object} — ${te.detail}`}; brows ["head", "hip", "head", "head"] -> ${tb === null ? codes(thriceBrows) : `${tb.code}: ${tb.detail.slice(0, 40)}…`}; eyes ["head", "chest"] -> ${codes(bothOnce)}`,
    'issue #45: rigc refuses a group naming a member twice, but at the rig gate; the loader names the group, the bone and every index it sits at, once per repeated bone, and two distinct members still load',
  );

  // Issue #49: two tracks keying one bone property. The three shapes, each a
  // refusal naming the property and both tracks by their config paths.
  const withTracks = (...extra: Array<Record<string, unknown>>): Record<string, unknown> => {
    const c = minimalConfig();
    ((c.motion as Record<string, unknown>).tracks as unknown[]).push(...extra);
    return c;
  };
  const sine = (bone: string, prop: string): Record<string, unknown> => ({ bone, prop, amp: 1, period: 4, phase: 0 });
  const twoSingles = one(refusals(() => parseConfig(withTracks(sine('head', 'rotate'), sine('head', 'rotate')))));
  const besideEyes = one(refusals(() => parseConfig(withTracks(sine('head', 'scaley')))));
  const besideLink = one(refusals(() => parseConfig(withTracks(sine('hem1', 'rotate')))));
  // The positive half: another property on the same bones (translatex beside the brows' translatey, scaley on a chain link), and every public example config as tracked.
  const otherProps = refusals(() => parseConfig(withTracks(sine('head', 'translatex'), sine('hem1', 'scaley'))));
  const sampleInput = validationInput(ROOT);
  const examples = sampleInput === null ? [] : [{ k: 'validation', err: refusals(() => loadConfig(join(sampleInput, 'config.json'))) }];
  const keyedOnce = (q: Problem | null, target: string, first: string, second: string): boolean =>
    q?.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE' && q.object === `bone property "${target}"` && q.detail.startsWith(`is keyed by 2 tracks: ${first} and ${second}; one track per bone property is required`);
  say(
    'CF42_TWO_TRACKS_ON_ONE_BONE_PROPERTY_ARE_REFUSED_NAMING_THE_PROPERTY_AND_BOTH_TRACKS',
    keyedOnce(twoSingles, 'head.rotate', 'config.motion.tracks[2]', 'config.motion.tracks[3]') &&
      keyedOnce(besideEyes, 'head.scaley', 'config.motion.tracks[2]', "config.motion.blink.eyes[0] (the blink's eyes group, which keys scaley on every member)") &&
      keyedOnce(besideLink, 'hem1.rotate', 'config.motion.tracks[1] (chain "hem", link 1)', 'config.motion.tracks[2]') &&
      otherProps === null &&
      examples.length > 0 &&
      examples.every((e) => e.err === null),
    `two singles on head.rotate -> ${twoSingles === null ? 'not one refusal' : `${twoSingles.code}: ${twoSingles.object} — ${twoSingles.detail}`}; a single on head.scaley beside the eyes group -> ${besideEyes === null ? 'not one refusal' : `${besideEyes.object}: ${besideEyes.detail.slice(0, 130)}…`}; a single on hem1.rotate beside the hem chain -> ${besideLink === null ? 'not one refusal' : `${besideLink.object}: ${besideLink.detail.slice(0, 90)}…`}; head.translatex and hem1.scaley -> ${codes(otherProps)}; ${examples.map((e) => `examples/${e.k}/config.json -> ${codes(e.err)}`).join(', ')}`,
    'issue #49: rigc refuses two tracks on one bone property (animation "idle" has two tracks on <bone>.<property>), but at the rig gate; the loader knows every track idleMotion writes — a chain keys rotate on each link, the eyes group scaley and the brows group translatey on each member — so it names the property and both tracks first, and a track on another property of the same bone still loads',
  );

  // The same forged config at rig and at build, with runners that count: the refusal must come before any rigc process.
  const dir = temp('blink-config');
  try {
    writeProposeFixture(dir, NO_EYE_PARTS, STRAND_RIG, true);
    const clean = proposalConfig(NO_EYE_PARTS, propose(readPartSet(dir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const forged = { ...clean, motion: { ...(clean.motion as Record<string, unknown>), blink: { t: 2.3, eyes: [], brows: [], squash: 0.12, brow_drop: 1.2 } } };
    writeFileSync(join(dir, 'clean.json'), JSON.stringify(clean));
    writeFileSync(join(dir, 'forged.json'), JSON.stringify(forged));
    const calls: string[] = [];
    const counting = (label: string): RigcRunner => (args) => {
      calls.push(`${label} ${args[0] ?? ''}`);
      return { status: 1, out: 'counting runner: no rigc here' };
    };
    const scratch = join(dir, 'scratch');
    mkdirSync(scratch, { recursive: true });
    const quiet = (): void => {};
    const atRig = refusals(() => rigStage({ config: join(dir, 'forged.json'), parts: dir, out: join(dir, 'rig-out') }, counting('rig'), scratch, quiet));
    const rigCalls = calls.length;
    const lines: string[] = [];
    const built = build(
      { config: join(dir, 'forged.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'build-out'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('build-rig'), check: counting('build-check'), checkBin: 'counting', scratch },
      (l) => lines.push(l),
    );
    const buildCalls = calls.length - rigCalls;
    // The positive control: the unforged config does reach the runner, so a count of zero above is the refusal and not a runner nobody calls.
    const reached = refusals(() => rigStage({ config: join(dir, 'clean.json'), parts: dir, out: join(dir, 'clean-out') }, counting('clean'), scratch, quiet));
    const cleanCalls = calls.length - rigCalls - buildCalls;
    const rigCodes = atRig?.problems.map((q) => `${q.code} ${q.object}`) ?? [];
    const buildFail = lines.filter((l) => l.includes('FAIL'));
    say(
      'CF32_AN_EMPTY_EYES_GROUP_STOPS_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      rigCodes.join('|') === 'CONFIG_BLINK_GROUP_MEMBERS config.motion.blink.eyes|CONFIG_BLINK_GROUP_MEMBERS config.motion.blink.brows' &&
        rigCalls === 0 &&
        built.stoppedAt === 'assemble' &&
        buildCalls === 0 &&
        buildFail.length === 2 &&
        buildFail.every((l) => l.includes('CONFIG_BLINK_GROUP_MEMBERS')) &&
        !existsSync(join(dir, 'rig-out')) &&
        reached !== null &&
        cleanCalls > 0,
      `rig -> ${rigCodes.join('; ') || 'nothing'}, ${rigCalls} rigc call(s); build stopped at ${built.stoppedAt ?? 'nothing'} with ${buildFail.length} FAIL line(s) (${buildFail[0]?.trim() ?? ''}), ${buildCalls} rigc call(s); the unforged config reaches the runner ${cleanCalls} time(s) (${reached?.problems[0]?.code ?? 'no refusal'} from the counting runner's red answer)`,
      'the loop\'s rule is that a refusal names the stage whose input is wrong: rig reads motion first and build asks the full loader before assemble writes anything, so neither may leave the empty group for rigc to find; the counting runner is the witness that no process was asked',
    );

    // Issue #45: a group naming one bone twice — the same forged-config walk, through the same counting runners.
    const twice = { ...clean, motion: { ...(clean.motion as Record<string, unknown>), blink: { t: 2.3, eyes: ['head', 'head'], squash: 0.12 } } };
    writeFileSync(join(dir, 'twice.json'), JSON.stringify(twice));
    const before = calls.length;
    const twiceRig = refusals(() => rigStage({ config: join(dir, 'twice.json'), parts: dir, out: join(dir, 'twice-out') }, counting('twice-rig'), scratch, quiet));
    const twiceRigCalls = calls.length - before;
    const twiceLines: string[] = [];
    const twiceBuilt = build(
      { config: join(dir, 'twice.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'twice-build'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('twice-build-rig'), check: counting('twice-build-check'), checkBin: 'counting', scratch },
      (l) => twiceLines.push(l),
    );
    const twiceBuildCalls = calls.length - before - twiceRigCalls;
    const twiceCodes = twiceRig?.problems.map((q) => `${q.code} ${q.object}`) ?? [];
    const twiceFail = twiceLines.filter((l) => l.includes('FAIL'));
    say(
      'CF41_A_BLINK_GROUP_NAMING_A_BONE_TWICE_STOPS_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      twiceCodes.join('|') === 'CONFIG_BLINK_GROUP_UNIQUE config.motion.blink.eyes' &&
        twiceRigCalls === 0 &&
        twiceBuilt.stoppedAt === 'assemble' &&
        twiceBuildCalls === 0 &&
        twiceFail.length === 1 &&
        twiceFail[0].includes('CONFIG_BLINK_GROUP_UNIQUE: config.motion.blink.eyes — names "head" twice') &&
        !existsSync(join(dir, 'twice-out')) &&
        cleanCalls > 0,
      `rig -> ${twiceCodes.join('; ') || 'nothing'}, ${twiceRigCalls} rigc call(s); build stopped at ${twiceBuilt.stoppedAt ?? 'nothing'} with ${twiceFail.length} FAIL line(s) (${twiceFail[0]?.trim() ?? ''}), ${twiceBuildCalls} rigc call(s); the unforged config reached the runner ${cleanCalls} time(s) above`,
      'issue #45: rigc refused a member named twice (group "eyes" names member "eye" twice) at the gate, one stage late; the loader refuses it first, so neither stage hands the group to a rigc process — CF32\'s positive control is the witness that the runner is one that gets called',
    );

    // Issue #49: a proposal config with its first track written twice — the same walk, the same counting runners.
    const cleanMotion = clean.motion as Record<string, unknown>;
    const cleanTracks = cleanMotion.tracks as unknown[];
    const shared = { ...clean, motion: { ...cleanMotion, tracks: [...cleanTracks, cleanTracks[0]] } };
    writeFileSync(join(dir, 'shared.json'), JSON.stringify(shared));
    const sharedBefore = calls.length;
    const sharedRig = refusals(() => rigStage({ config: join(dir, 'shared.json'), parts: dir, out: join(dir, 'shared-out') }, counting('shared-rig'), scratch, quiet));
    const sharedRigCalls = calls.length - sharedBefore;
    const sharedLines: string[] = [];
    const sharedBuilt = build(
      { config: join(dir, 'shared.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'shared-build'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('shared-build-rig'), check: counting('shared-build-check'), checkBin: 'counting', scratch },
      (l) => sharedLines.push(l),
    );
    const sharedBuildCalls = calls.length - sharedBefore - sharedRigCalls;
    const sharedProblems = sharedRig?.problems ?? [];
    const sharedFail = sharedLines.filter((l) => l.includes('FAIL'));
    const lastAt = `config.motion.tracks[${cleanTracks.length}]`;
    say(
      'CF43_TWO_TRACKS_ON_ONE_BONE_PROPERTY_STOP_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      sharedProblems.length > 0 &&
        sharedProblems.every((q) => q.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE' && q.detail.includes('config.motion.tracks[0]') && q.detail.includes(lastAt)) &&
        sharedRigCalls === 0 &&
        sharedBuilt.stoppedAt === 'assemble' &&
        sharedBuildCalls === 0 &&
        sharedFail.length === sharedProblems.length &&
        sharedFail.every((l) => l.includes('CONFIG_BONE_PROPERTY_KEYED_ONCE')) &&
        !existsSync(join(dir, 'shared-out')) &&
        cleanCalls > 0,
      `the proposal's tracks[0] written again as ${lastAt}: rig -> ${sharedProblems.length} refusal(s) (${sharedProblems[0] === undefined ? 'none' : `${sharedProblems[0].code}: ${sharedProblems[0].object} — ${sharedProblems[0].detail.slice(0, 120)}…`}), ${sharedRigCalls} rigc call(s); build stopped at ${sharedBuilt.stoppedAt ?? 'nothing'} with ${sharedFail.length} FAIL line(s), ${sharedBuildCalls} rigc call(s); the unforged config reached the runner ${cleanCalls} time(s) above`,
      'issue #49: rigc refused the pair at the gate (animation "idle" has two tracks on …), one stage after the config that was wrong; the loader refuses it first, so neither stage starts a rigc process — CF32\'s positive control is the witness that the runner is one that gets called',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const altSetConfig = (firstName: string, secondName: string): Record<string, unknown> => {
    const c = minimalConfig();
    (c.assemble as Record<string, unknown>).alternates = [
      { name: firstName, parts: ['face'] },
      { name: secondName, parts: ['face'] },
    ];
    return c;
  };
  const altSetCase = one(refusals(() => parseConfig(altSetConfig('Warm', 'warm'))));
  const altSetNfd = one(refusals(() => parseConfig(altSetConfig('\u00e9', 'e\u0301'))));
  const altSetNearMiss = refusals(() => parseConfig(altSetConfig('Warm', 'cool')));
  say(
    'CF44_CASE_AND_UNICODE_COLLIDING_ALTERNATE_SETS_ARE_REFUSED_WITH_BOTH_NAMES',
    altSetCase?.code === 'CONFIG_PART_UNIQUE' &&
      altSetCase.object === 'config.assemble.alternates[1].name' &&
      altSetCase.detail.includes('"warm"') &&
      altSetCase.detail.includes('"Warm"') &&
      altSetNfd?.code === 'CONFIG_PART_UNIQUE' &&
      altSetNfd.object === 'config.assemble.alternates[1].name' &&
      altSetNfd.detail.includes('"e\u0301"') &&
      altSetNfd.detail.includes('"\u00e9"') &&
      altSetNearMiss === null,
    `Warm + warm -> ${altSetCase === null ? 'not one refusal' : `${altSetCase.code}: ${altSetCase.object} — ${altSetCase.detail}`}; NFC é + NFD e\\u0301 -> ${altSetNfd === null ? 'not one refusal' : `${altSetNfd.code}: ${altSetNfd.object} — ${altSetNfd.detail}`}; Warm + cool -> ${codes(altSetNearMiss)}`,
    'issue #1172: two alternate sets that fold equal under NFC + lower-case would collide on painting_allocation.<set>.json on a case-insensitive or Unicode-normalizing filesystem; the loader refuses them in memory with both set names',
  );
}

/**
 * Issue #569: the three refusals an author meets first in a `motion.animations_from` file print their
 * remedy, and AUTHORING's example file is held to the tree. CF510–CF512 plant each refusal through the
 * loader (`loadConfig`, which resolves the path); CF513 reads the example block out of AUTHORING's recipe
 * and loads it; CF514 builds it through rigc's gate on the rig fixture and plants the boundary key twice,
 * which is rigc's verdict, not the loader's; CF515 holds the recipe's quoted lines to what the tree prints.
 */
function runAnimationsFromDocControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  ROOT: string,
  temp: Temp,
  refusals: Refusals,
  runCli: RunCli,
  writeRigFixture: typeof originalWriteRigFixture,
): void {
  const dir = temp('animations-from-doc');
  try {
    const SPEC = 'rigc-motion/1';
    const FORM = `{"spec": "${SPEC}", "animations": {"<name>": {"duration": …, "tracks": [...]}}}`;
    const asConfig = (sub: string, from: string): string => {
      mkdirSync(join(dir, sub), { recursive: true });
      const c = minimalConfig();
      (c.motion as Record<string, unknown>).animations_from = from;
      const at = join(dir, sub, 'config.json');
      writeFileSync(at, JSON.stringify(c));
      return at;
    };
    const fileAt = (sub: string, name: string, body: unknown): void => {
      writeFileSync(join(dir, sub, name), typeof body === 'string' ? body : JSON.stringify(body));
    };
    const only = (e: PartsError | null): { code: string; object: string; detail: string } | null => (e !== null && e.problems.length === 1 ? e.problems[0] : null);
    const shown = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object.replace(dir, '<dir>')}: ${q.detail.replace(dir, '<dir>')}`).join('; '));
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] };

    // CF510 — `spec` absent: the line names the line to write and the whole file's shape.
    const noSpecCfg = asConfig('nospec', 'a.json');
    fileAt('nospec', 'a.json', { animations: { nod } });
    const noSpec = refusals(() => loadConfig(noSpecCfg));
    const specAt = `config.motion.animations_from (${join(dir, 'nospec', 'a.json')}).spec`;
    const namesSpec = (q: { code: string; object: string; detail: string } | null, object: string): boolean =>
      q !== null && q.code === 'CONFIG_FIELD_PRESENT' && q.object === object && q.detail.startsWith(`is absent and required: write "spec": "${SPEC}" beside "animations"`) && q.detail.endsWith(`the whole file is ${FORM}`);
    const oldLine = { code: 'CONFIG_FIELD_PRESENT', object: specAt, detail: 'is absent and required' };
    say(
      'CF510_AN_ANIMATIONS_FROM_FILE_WITH_NO_SPEC_IS_TOLD_THE_LINE_TO_WRITE_AND_THE_FILE_S_SHAPE',
      namesSpec(only(noSpec), specAt) && !namesSpec(oldLine, specAt),
      `{"animations": {"nod": …}} -> ${shown(noSpec)}; planted, the line before issue #569 ("is absent and required") -> ${namesSpec(oldLine, specAt) ? 'PASSES' : 'fails the bar'}`,
      'issue #569: an author who had never seen a motion-spec file was refused with the field\'s name and nothing to write; the version line is a value only rig-c\'s spec defines, so the refusal states it, and the shape, rather than leaving it to be copied from another file',
    );

    // CF511 — `spec` another value: the value found and the one required.
    const otherCfg = asConfig('otherspec', 'a.json');
    fileAt('otherspec', 'a.json', { spec: 'rigc-motion/2', animations: { nod } });
    const numCfg = asConfig('numspec', 'a.json');
    fileAt('numspec', 'a.json', { spec: 1, animations: { nod } });
    const other = only(refusals(() => loadConfig(otherCfg)));
    const num = only(refusals(() => loadConfig(numCfg)));
    const foundAndRequired = (q: { code: string; detail: string } | null, found: string): boolean =>
      q !== null && q.code === 'CONFIG_FIELD_TYPE' && q.detail === `is ${found}; "${SPEC}" is required, the motion-spec version motion.json states`;
    say(
      'CF511_AN_ANIMATIONS_FROM_SPEC_OF_ANOTHER_VALUE_NAMES_THE_VALUE_FOUND_AND_THE_ONE_REQUIRED',
      foundAndRequired(other, '"rigc-motion/2"') && other?.object === `config.motion.animations_from (${join(dir, 'otherspec', 'a.json')}).spec` && foundAndRequired(num, '1') &&
        !foundAndRequired({ code: 'CONFIG_FIELD_TYPE', detail: `is a string; "${SPEC}" is required, the motion-spec version motion.json states` }, '"rigc-motion/2"'),
      `"rigc-motion/2" -> ${other === null ? 'not one problem' : `${other.code}: ${other.detail}`}; 1 -> ${num === null ? 'not one problem' : `${num.code}: ${num.detail}`}; planted, a line without the value found -> fails the bar`,
      'issue #569: the version an author wrote is the value found, and the one rig-c reads is the value required; both on the line is the remedy',
    );

    // CF512 — the path is resolved beside the config: the line names the path as typed, the directory and the result.
    // The file sits where a reader resolving against the working directory of the run's parent would look: dir/anims.
    mkdirSync(join(dir, 'anims'), { recursive: true });
    fileAt('anims', 'a.json', { spec: SPEC, animations: { nod } });
    const besideCfg = asConfig('cfg', 'anims/a.json');
    const beside = only(refusals(() => loadConfig(besideCfg)));
    const base = join(dir, 'cfg');
    const resolvedTo = join(base, 'anims', 'a.json');
    const statesWhere = (d: string): boolean => d.startsWith(`names "anims/a.json", resolved against the config's directory ${base} (not the working directory) to ${resolvedTo}, which is no such file; `);
    const before569 = `names ${resolvedTo}, which is no such file; a file in rig-c's motion-spec shape, ${FORM}, its path relative to the config's directory is required`;
    say(
      'CF512_A_MISSING_ANIMATIONS_FROM_FILE_NAMES_THE_PATH_AS_TYPED_THE_CONFIG_S_DIRECTORY_AND_WHAT_THEY_RESOLVED_TO',
      beside !== null && beside.code === 'CONFIG_FILE_PRESENT' && beside.object === 'config.motion.animations_from' && statesWhere(beside.detail) && !statesWhere(before569),
      `config in <dir>/cfg naming "anims/a.json", the file at <dir>/anims/a.json -> ${beside === null ? 'not one problem' : `${beside.code}: ${beside.detail.split(dir).join('<dir>')}`}; planted, the line before issue #569 -> ${statesWhere(before569) ? 'PASSES' : 'fails the bar'}`,
      'issue #569: an author who put the file beside the working directory read "no such file" and a path it had not typed; the path as typed, the directory it was resolved against and the result are value found and where it looked',
    );

    // CF513 — AUTHORING's example file, read out of the recipe, loads; with `spec` removed it is CF510's line.
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const recipeOf = (t: string): string => {
      const at = t.indexOf('### Recipe: expressions and other named animations');
      return at === -1 ? '' : t.slice(at, t.indexOf('\n**Which way a key moves a bone.**', at));
    };
    const recipe = recipeOf(guide);
    const exampleOf = (r: string): string => {
      const at = r.indexOf('```json\n');
      return at === -1 ? '' : r.slice(at + '```json\n'.length, r.indexOf('\n```', at + 1));
    };
    const example = exampleOf(recipe);
    let parsed: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(example) as unknown;
      parsed = typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    const docCfg = asConfig('doc', 'animations.json');
    fileAt('doc', 'animations.json', example);
    const docLoad = parsed === null ? null : loadConfigAndAnimations(docCfg);
    const docNames = docLoad?.animations === null || docLoad === null ? '' : Object.keys(docLoad.animations.table).join();
    const noSpecDocCfg = asConfig('doc-nospec', 'animations.json');
    const { spec: _spec, ...withoutSpec } = parsed ?? {};
    fileAt('doc-nospec', 'animations.json', withoutSpec);
    const docNoSpec = only(refusals(() => loadConfig(noSpecDocCfg)));
    const exampleSays = parsed !== null && parsed.spec === SPEC && docNames !== '';
    say(
      'CF513_AUTHORING_S_ANIMATIONS_FROM_EXAMPLE_LOADS_AS_WRITTEN_AND_WITHOUT_SPEC_IS_CF510_S_LINE',
      exampleSays && namesSpec(docNoSpec, `config.motion.animations_from (${join(dir, 'doc-nospec', 'animations.json')}).spec`) && exampleOf(recipeOf('### Recipe: expressions and other named animations\n\nno block\n\n**Which way a key moves a bone.**')) === '',
      `the recipe's json block, ${example.split('\n').length} lines -> ${parsed === null ? 'does not parse' : `spec ${JSON.stringify(parsed.spec)}, loads beside a config: ${docNames || 'NOTHING'}`}; with spec removed -> ${docNoSpec === null ? 'not one problem' : `${docNoSpec.code}: ${docNoSpec.detail.slice(0, 80)}…`}; planted, a recipe with no block -> no example read`,
      'issue #569: the shape was found only by copying another file; the document now shows one, and a document example the loader would refuse is worse than none, so the tree reads it',
    );

    // CF514 — through rigc's gate on the rig fixture (chest and head added): the example builds; its boundary key
    // written twice is rigc's refusal, naming the animation, the track and the time, beside the line naming the file.
    const gateFixture = (name: string, file: unknown): { config: string; parts: string; out: string; file: string } => {
      const c = rigConfig();
      (c.bones as unknown[]).push({ name: 'chest', parent: 'body', at: [20, 24] }, { name: 'head', parent: 'chest', at: [20, 18] });
      (c.motion as Record<string, unknown>).animations_from = 'animations.json';
      const f = writeRigFixture(join(dir, name), c);
      writeFileSync(join(dir, name, 'animations.json'), JSON.stringify(file));
      return { ...f, out: join(dir, name, 'out'), file: join(dir, name, 'animations.json') };
    };
    const docGate = gateFixture('gate-doc', parsed);
    const green = runCli(['rig', '--config', docGate.config, '--parts', docGate.parts, '--out', docGate.out]);
    const twice = JSON.parse(JSON.stringify(parsed ?? {})) as { animations?: Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number }> }> }> };
    const sway = twice.animations?.sway;
    const head = sway?.tracks.find((tr) => tr.bone === 'head');
    if (sway !== undefined && head !== undefined) head.keys.push({ ...head.keys[head.keys.length - 1] });
    const dupGate = gateFixture('gate-dup', twice);
    const red = runCli(['rig', '--config', dupGate.config, '--parts', dupGate.parts, '--out', dupGate.out]);
    const rigcSays = 'animation "sway" bone "head" rotate: key times must strictly increase';
    const keyOrderCode = 'CE_COMPILE_KEY_TIMES_NOT_INCREASING';
    const keyOrderRefusal = (line: string): boolean => line.includes('rigc compile error: ') && line.includes(rigcSays) && new RegExp(`\\b${keyOrderCode}\\b`).test(line);
    const redLines = red.out.split('\n');
    const gateLine = redLines.find((l) => l.includes('FAIL') && l.includes('RIG_RIGC_GREEN')) ?? '';
    const fromLine = redLines.find((l) => l.includes(`animations beside the idle, from ${dupGate.file} as written: sway`)) ?? '';
    // Detail may grow; the code and named animation/bone/property cannot drift.
    const extended = `rigc compile error: <motion>: ${rigcSays} — additional adjacent-key detail (see rigc guide ${keyOrderCode})`;
    const detailExtensionHeld = keyOrderRefusal(extended);
    const wrongCodeRejected = !keyOrderRefusal(extended.replace(keyOrderCode, `${keyOrderCode}_OTHER`));
    const wrongBoneRejected = !keyOrderRefusal(extended.replace('bone "head"', 'bone "chest"'));
    const wrongPropertyRejected = !keyOrderRefusal(extended.replace('rotate:', 'translate:'));
    say(
      'CF514_THE_EXAMPLE_GATES_GREEN_AND_ITS_BOUNDARY_KEY_WRITTEN_TWICE_IS_RIGC_S_REFUSAL_BESIDE_THE_LINE_NAMING_THE_FILE',
      green.status === 0 && existsSync(join(docGate.out, 'motion.json')) &&
        red.status === 1 && keyOrderRefusal(gateLine) && fromLine !== '' &&
        !existsSync(join(dupGate.out, 'motion.json')) && detailExtensionHeld && wrongCodeRejected && wrongBoneRejected && wrongPropertyRejected,
      `the example on the fixture -> rig exit ${green.status}; head's last key written twice -> exit ${red.status}; gate line ${gateLine.includes(rigcSays) ? `holds "${rigcSays}"` : `LACKS "${rigcSays}": ${JSON.stringify(gateLine.trim())}`}; stable code ${new RegExp(`\\b${keyOrderCode}\\b`).test(gateLine)}; detail extension ${detailExtensionHeld}; wrong code/bone/property rejected ${wrongCodeRejected}/${wrongBoneRejected}/${wrongPropertyRejected}; the line naming the file: ${fromLine === '' ? 'ABSENT' : 'present'}; motion.json written: ${existsSync(join(dupGate.out, 'motion.json'))}`,
      'issue #569: a duplicate key time is rigc\'s to refuse (this package does not re-implement rigc\'s validation); what the author needs is that the refusal reaches them naming the animation, the track and the time, and the file it came from, which the rig stage\'s line above it names',
    );

    // CF515 — the recipe quotes the three lines as the tree prints them, and states the allowed and refused top-level keys (issue #753); the recipe before issue #569 quotes none.
    const flat = (t: string): string => t.replace(/\s+/g, ' ');
    const quotedCoreVersion = 'rig-c 2.69.0';
    const quotedKeyOrder = 'animation "sway" bone "head" rotate: key times must strictly increase — key 3 at t=2 does not come after key 2 at t=2 (keys counted from 0)';
    const quoted: Array<[string, string]> = [
      ['spec', `is absent and required: write "spec": "${SPEC}" beside "animations"`],
      ['path', `resolved against the config's directory`],
      ['path', '(not the working directory) to'],
      ['rigc', quotedKeyOrder],
    ];
    const printed: Record<string, string> = { spec: noSpec?.problems[0]?.detail ?? '', path: beside?.detail ?? '', rigc: gateLine };
    const easingsCfg = asConfig('easings', 'a.json');
    fileAt('easings', 'a.json', { spec: SPEC, animations: { nod }, easings: { slow: [0.2, 0, 0.8, 1] } });
    const easingsRefusal = only(refusals(() => loadConfig(easingsCfg)));
    const doorsCfg = asConfig('doors', 'a.json');
    fileAt('doors', 'a.json', { spec: SPEC, animations: { nod }, note: 'ok', 'x-record': 1 });
    const doorsOk = refusals(() => loadConfig(doorsCfg)) === null;
    const keyFacts = ['spec', 'animations', 'note', 'x-', 'easings', 'groups', 'setup', 'physics', 'mix', 'CONFIG_KEY_KNOWN', '§3'];
    const held = (r: string): boolean =>
      flat(r).includes(quotedCoreVersion) &&
      quoted.every(([k, q]) => flat(r).includes(q) && printed[k].includes(q)) &&
      keyFacts.every((w) => flat(r).includes(w));
    const before = '### Recipe: expressions and other named animations\n\nWrite a file in rig-c\'s motion-spec shape beside the config and name it:\n';
    const withoutKeyFacts = flat(recipe).replace(/easings/g, 'other');
    say(
      'CF515_THE_RECIPE_QUOTES_THE_THREE_REFUSALS_AS_THE_TREE_PRINTS_THEM',
      easingsRefusal !== null &&
        easingsRefusal.code === 'CONFIG_KEY_KNOWN' &&
        easingsRefusal.detail.includes('known: spec, animations') &&
        doorsOk &&
        held(recipe) &&
        !held(before) &&
        !held(withoutKeyFacts) &&
        !held(flat(recipe).replace(quotedKeyOrder, 'key times must strictly increase (at t=2)')) &&
        !held(recipe.replace(quotedCoreVersion, 'rig-c')),
      `${quoted.map(([k, q]) => `"${q}": recipe ${flat(recipe).includes(q) ? 'yes' : 'NO'}, printed ${printed[k].includes(q) ? 'yes' : 'NO'}`).join('; ')}; easings -> ${easingsRefusal === null ? 'loads' : `${easingsRefusal.code} (${easingsRefusal.detail.slice(0, 60)}…)`}; note + x-record -> ${doorsOk ? 'loads' : 'REFUSED'}; key facts in recipe: ${keyFacts.every((w) => flat(recipe).includes(w)) ? 'all present' : 'MISSING'}; planted without easings -> ${held(withoutKeyFacts) ? 'PASSES' : 'fails the bar'}`,
      'issues #569, #753: the document is the interface for the author who meets the line; the recipe quotes what the tree prints and names the allowed top-level keys (spec, animations, note, x-*) and the rig-c top-level keys CONFIG_KEY_KNOWN refuses (easings, groups, setup, physics, mix), pointing to the §3 field row',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { runConfigSuite };
