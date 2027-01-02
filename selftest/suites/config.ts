import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  join,
  relative,
  sep,
} from 'node:path';
import { RIG_BONE_INHERIT } from '@rig-c/core/rig';
import { ARTIST_SIDE, artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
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
  CONFIG_SECTIONS,
  type ConfigSection,
  loadConfig,
  loadConfigAndAnimations,
  loadEarlyConfig,
  parseConfig,
  parseEarlyConfig,
} from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type readPartSet as originalReadPartSet } from '../../src/propose.ts';
import { AUTHOR_LABEL_RULE } from '../../src/tags.ts';
import { runExplicitMeshChecks } from '../../tools/check_explicitmesh.ts';
import { runGroundConfigChecks } from '../../tools/check_ground.ts';
import { runProjectConfigChecks } from '../../tools/check_project_config.ts';
import { runRevisionChainChecks } from '../../tools/check_revision_chain.ts';
import { runSeamConfigChecks } from '../../tools/check_seam_config.ts';
import { runSetAnchorChecks } from '../../tools/check_set_anchor.ts';
import { counter, section } from '../support.ts';
import {
  type Temp,
  type Refusals,
  type Codes,
  type FixtureGeneration,
  type RunCli,
  type ProposalConfig,
  build,
} from './config-shared.ts';
import {
  runRequirementsConfigControls,
  runBustConfigControls,
  runArmSplitConfigControls,
  runProposedRigScaleConfigControls,
  runStopConfigControls,
  runSkirtPartConfigControls,
  runClothConfigControls,
  runRecordConfigCases,
} from './config-sections.ts';
import { runConstraintConfigCases } from './config-constraints.ts';
import { runBlinkConfigCases, runAnimationsFromDocControls } from './config-motion.ts';
import { runBoundary1897ConfigControls, runOwnKeyAndSparseConfigControls } from './config-boundaries.ts';
import { runConfigFileRefControls } from './config-file-refs.ts';
import { runTurnAutoSurfaceConfigControls, runTurnConfigControls } from './config-turn.ts';
import { runLimbConfigControls, runPatchAndCutConfigControls } from './config-assembly.ts';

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
  runOwnKeyAndSparseConfigControls(say, temp, refusals, codes, fixtureGeneration);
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
  runConfigFileRefControls(say, ROOT, temp, refusals, codes, fixtureGeneration, sampleScratchConfig);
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

  runPatchAndCutConfigControls(say, temp, refusals, codes);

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

  runTurnAutoSurfaceConfigControls(say, refusals, codes);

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

  runTurnConfigControls(say, temp, refusals);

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

  runLimbConfigControls(say, refusals, codes);
  runClothConfigControls(say, temp, refusals, codes);
  runSkirtPartConfigControls(say, temp, refusals, codes);
  runStopConfigControls(say, refusals, codes);
  runProposedRigScaleConfigControls(say, temp, refusals, codes, runCli, writeProposeFixture, readPartSet);
  runArmSplitConfigControls(say, refusals, codes);
  runBustConfigControls(say, refusals, codes);
  runRequirementsConfigControls(say, temp, refusals, codes);

  runBoundary1897ConfigControls(say, temp, refusals, codes);
  return bad();
}

export { runConfigSuite };
