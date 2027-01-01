import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { runVerifyNovaChecks } from '../../scripts/verify_nova.ts';
import { motionSeamFinding } from '../../src/check.ts';
import { GUIDE_DOC } from '../../src/guide.ts';
import { runClothTargetsChecks } from '../../tools/check_cloth_targets.ts';
import { runCoincideMutants } from '../../tools/check_coincide.ts';
import { rowTableFaults, checkRowTypeInventory } from '../../tools/check_row_reference.ts';
import { CORE_LOOP_SEAM_SERIES_PATH, runCheckRowSchemaChecks, runCheckRowGuardChecks } from '../../tools/check_row_scope.ts';
import { runMotionSeamDocumentationCases } from '../../tools/fixtures/motion_seam_controls.ts';
import { readDocument } from '../../tools/fixtures/read_document.ts';
import { counter, section } from '../support.ts';
import {
  CHECK_SKIP_REASONS,
  ENTRY_FIXTURE_SPINE_CORE,
  ENV_TWINS,
  FORBIDDEN_BEGIN,
  FORBIDDEN_END,
  FORBIDDEN_NAMES,
  OLD_README_PASTE_LINE,
  RIGC_PACKAGE,
  ROOT,
  SELFTEST_MODULE_FILES,
  SPINE_CORE,
  checkBarIs,
  checkBarOutcomes,
  checkLegacyProjection,
  checkOutcomeFaults,
  cliSurface,
  envTwin,
  failedCheckBars,
  foldDocLineFaults,
  pasteSites,
  plantedFeetRecipeFixture,
  readJsonFile,
  refusals,
  scanText,
  seamDocBullet,
  seamDocFaults,
  seamExampleFaults,
  selftestFamilyRss,
  selftestPeakFinish,
  sortedUnique,
  spawnRigc,
  suiteRigc,
  temp,
  withoutAssemblyConfig,
  type FixtureCaseReporter,
  type SelftestRssRow,
} from '../../selftest.ts';
import { rawHeadingReadFaults, sourceBeforeScissors } from './tree-headings.ts';
import {
  PACKAGE_NAME, COMMAND_NAME, FORMER_PACKAGE_NAME, FORMER_NAME_SPANS, FORMER_NAME_LINES, formerNameLines,
  installLineHits, staleFormerNameLines,
} from './tree-names.ts';
import { runtimeRuleSources, emittableRules, ledgerDrift } from './tree-ledger.ts';
import { runTreeAuthoringCases } from './tree-authoring.ts';
import { expectedFormCases, expectedPartsLegacyCase } from './tree-expected-form.ts';
import { runAliasControls } from './tree-release-alias.ts';
import { runPushProvenanceControls, runRepublishControls } from './tree-release-workflow.ts';
import { runTreeSourceCases, runTreeSummaryCase } from './tree-source-controls.ts';
import { runTreeStabilityCases } from './tree-stability.ts';

// ---------------------------------------------------------------------------
// the tree itself
// ---------------------------------------------------------------------------

/**
 * The `.gitignore` entries, read by a deliberately small matcher: a bare name
 * matches that path component anywhere, a leading `/` anchors it to the root,
 * and `*` matches within one component. A pattern using anything else is a
 * fault rather than a guess (`ignoreReaderFaults`).
 */
function ignorePatterns(): string[] {
  const path = join(ROOT, '.gitignore');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

function ignoreReaderFaults(patterns: string[]): string[] {
  return patterns.filter((p) => /[!?[\]]|\*\*/.test(p) || p.endsWith('/')).map((p) => `.gitignore pattern "${p}" uses syntax this reader does not implement`);
}

function ignored(rel: string, patterns: string[]): boolean {
  const parts = rel.split('/');
  const glob = (pattern: string, text: string): boolean => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(text);
  return patterns.some((p) => {
    if (p.startsWith('/')) {
      const anchored = p.slice(1).split('/');
      return anchored.every((seg, i) => parts[i] !== undefined && glob(seg, parts[i]));
    }
    return parts.some((seg) => glob(p, seg));
  });
}

/**
 * The files a commit of this tree would carry: everything under the root
 * minus `.git` and what `.gitignore` excludes — read off the disk rather than
 * off git, so the population is the same before the first commit as after it.
 */
function treeFiles(): string[] {
  const patterns = ignorePatterns();
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const abs = join(dir, entry);
      const rel = relative(ROOT, abs).split(sep).join('/');
      if (rel === '.git' || ignored(rel, patterns)) continue;
      if (statSync(abs).isDirectory()) walk(abs);
      else out.push(rel);
    }
  };
  walk(ROOT);
  return out;
}

const TEXT_FILE = /\.(ts|js|cjs|mjs|json|md|yml|yaml|toml|lock|txt|sh|svg)$|(^|\/)(\.gitignore|LICENSE)$|^\.gitattributes$|^\.bun-version$|^\.githooks\/pre-commit$/;
/** The binary files the tree may carry: fixture PNGs and PSDs, and the examples' contact sheets and reference renders. */
const IMAGE_FILE = /\.(png|psd|jpg|webp|gif)$/;

function withoutForbiddenBlock(text: string): string {
  const a = text.indexOf(FORBIDDEN_BEGIN);
  const b = a < 0 ? -1 : text.indexOf(FORBIDDEN_END, a);
  return a < 0 || b < 0 ? text : text.slice(0, a) + text.slice(b + FORBIDDEN_END.length);
}

function forbiddenNameIn(text: string): string | null {
  const lower = withoutForbiddenBlock(text).toLowerCase();
  const found = FORBIDDEN_NAMES.filter((n) => lower.includes(n));
  return found.length === 0 ? null : `names ${found.join(', ')}`;
}

/** Where this repository's spine-core devDependency pin and the installed rig-c's devDependency pin disagree, or null when they are equal. */
function pinDrift(ours: { devDependencies?: Record<string, string> }, theirs: { version?: string; devDependencies?: Record<string, string> } | null): string | null {
  if (theirs === null) return 'node_modules/@rig-c/core/package.json is not there; run `bun install`';
  const a = ours.devDependencies?.[SPINE_CORE];
  const b = theirs.devDependencies?.[SPINE_CORE];
  if (a === undefined) return `package.json declares no ${SPINE_CORE} devDependency`;
  if (b === undefined) return `rig-c ${theirs.version ?? '?'} declares no ${SPINE_CORE} devDependency, so there is no pin to hold this one to`;
  return a === b ? null : `package.json pins ${SPINE_CORE} ${a}; rig-c ${theirs.version ?? '?'} develops against ${b}; the two must be equal`;
}

/** Hold CK51's generated pin to the live manifest, naming the manifest line on drift. */
function entryFixturePinDrift(file: string, text: string, fixturePin: string): string | null {
  const manifest = JSON.parse(text) as { devDependencies?: Record<string, string> };
  const actual = manifest.devDependencies?.[SPINE_CORE];
  if (actual === fixturePin) return null;
  const line = Math.max(1, text.split('\n').findIndex((row) => row.includes(JSON.stringify(SPINE_CORE))) + 1);
  return `${file}:${line} ${SPINE_CORE} pin ${actual ?? 'absent'}; CK51's named-entry fixture requires ${fixturePin}`;
}

function treeGuideCase(text: ReadonlyArray<readonly [string, string]>, say: ReturnType<typeof counter>['say']) {
  // TY16 — issue #343: every rule the source can print has exactly one row in the guide's rule/line tables, the row's
  // first cell starts with one anchor per name, and no row names a rule the source cannot print.
  const guideSources = runtimeRuleSources(text);
  const guideText = readDocument(join(ROOT, GUIDE_DOC));
  const rigc16 = rigcSources();
  const drift16 = ledgerDrift(guideSources, guideText, rigc16);
  const rowLine = (name: string): string => guideText.split('\n').find((l) => l.includes(`<a id="${name}"></a>`)) ?? '';
  const loopRow = rowLine('CHECK_LOOP_CLOSES');
  const usageRow = rowLine('USAGE');
  const plants16 = [
    ledgerDrift(guideSources, guideText.replace(`${rowLine('CHECK_RIGC_PACKAGE')}\n`, ''), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(`${loopRow}\n`, `${loopRow}\n${loopRow}\n`), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(`${usageRow}\n`, `${usageRow}\n| <a id="DEAD_RULE"></a>\`DEAD_RULE\` | planted | nothing |\n`), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(loopRow, loopRow.replace('<a id="CHECK_LOOP_CLOSES"></a>', '')), rigc16).faults,
    ledgerDrift([...guideSources, ['src/plant.ts', "export const p = { code: 'PLANTED_RULE', object: 'x', detail: 'y' };\n// code: 'COMMENT_RULE'\n"]], guideText, rigc16).faults,
    ledgerDrift([...guideSources, ['src/plant.ts', 'export const q = (n: string) => ({ code: `CHECK_${NOWHERE_DECLARED}`, object: n, detail: n });\n']], guideText, rigc16).faults,
    ledgerDrift(guideSources, guideText, [...rigc16, ['src/plant.ts', "function refuse(code: string, m: string): never { throw new MeshReductionError(code, m); }\nrefuse('PLANTED_MESH_CODE', 'x');\n"]]).faults,
    ledgerDrift(guideSources.map(([f, s]) => [f, s.replaceAll('instanceof MeshReductionError', 'instanceof Error')] as const), guideText, rigc16).faults,
  ];
  const discovery16 = runtimeRuleSources([
    ['cli.ts', "import './tools/adapter.ts'; import type { Shape } from './tools/types.ts';"],
    ['tools/adapter.ts', "export { rule } from './nested.ts';"],
    ['tools/nested.ts', "export const rule = 'PLANTED_RUNTIME_RULE'; // COMMENT_RULE"],
    ['tools/types.ts', "export type Shape = 'TYPE_ONLY_RULE';"],
    ['tools/check_adapter.ts', "export const rule = 'TEST_ONLY_RULE';"],
  ]);
  const discovered16 = emittableRules(discovery16);
  const discoveryHit16 = discovery16.map(([f]) => f).join(',') === 'cli.ts,tools/adapter.ts,tools/nested.ts' &&
    [...discovered16.names.keys()].join(',') === 'PLANTED_RUNTIME_RULE' && discovered16.unread.length === 0;
  const plantsHit16 =
    plants16[0].length === 1 && plants16[0][0].startsWith('CHECK_RIGC_PACKAGE is printed by src/check.ts:') &&
    plants16[1].length === 1 && /^CHECK_LOOP_CLOSES is named by 2 rows/.test(plants16[1][0]) &&
    plants16[2].length === 1 && /^DEAD_RULE is named by the row at line \d+ and the source cannot print it$/.test(plants16[2][0]) &&
    plants16[3].length === 1 && plants16[3][0].includes('names CHECK_LOOP_CLOSES and its first cell starts with the anchor(s) none') &&
    plants16[4].join() === 'PLANTED_RULE is printed by src/plant.ts:1 and no row names it' &&
    plants16[5].length === 1 && plants16[5][0].startsWith('a name template whose constant does not resolve: src/plant.ts:1') &&
    plants16[6].join() === 'PLANTED_MESH_CODE is printed by rig-c src/plant.ts:2 and no row names it' &&
    plants16[7].length === drift16.quoted && plants16[7].every((f) => / is named by the row at line \d+ and the source cannot print it$/.test(f));
  say(
    'TY16_EVERY_RULE_THE_SOURCE_CAN_PRINT_HAS_EXACTLY_ONE_ANCHORED_ROW_IN_THE_GUIDE',
    drift16.emitted > 0 && drift16.quoted > 0 && drift16.faults.length === 0 && plantsHit16 && discoveryHit16,
    `${GUIDE_DOC}: ${drift16.faults.length === 0 ? `the ${drift16.emitted} name(s) the source can print are the ${drift16.named} its ${drift16.rows} rule/line row(s) name, each on one row with its anchor (${drift16.quoted} of them rig-c's mesh codes, which this package quotes in its lines)` : drift16.faults.join('; ')}` +
      `; runtime dependency discovery ${discoveryHit16 ? 'caught the transitive rule and excluded type-only/test/comment rules' : 'FAILED'}; planted: a row dropped -> ${plants16[0].join('; ') || 'not found'} | a row twice -> ${plants16[1].join('; ') || 'not found'} | a row for a dead name -> ${plants16[2].join('; ') || 'not found'} | an anchor dropped -> ${plants16[3].join('; ') || 'not found'} | a new code in the source (and one in a comment) -> ${plants16[4].join('; ') || 'not found'} | a name template on an undeclared constant -> ${plants16[5].join('; ') || 'not found'} | a new code rig-c's mesh library throws -> ${plants16[6].join('; ') || 'not found'} | no source catching MeshReductionError -> ${plants16[7].length} row(s) named as for a code nothing prints`,
    "issue #343: the guide is the one ledger, and a FAIL line's pointer prints the row naming its rule; a rule with no row sends the pointer nowhere, a rule on two rows prints two answers, and a row for a rule nothing prints is advice about a line no build shows. Read in both directions from the syntax tree of src/, cli.ts and their local runtime dependencies, so a comment never counts",
  );

  return { guideSources, guideText, rowLine };
}
function treeNamesCase(text: ReadonlyArray<readonly [string, string]>, say: ReturnType<typeof counter>['say']) {
  // TY12 — this package was renamed to rig-parts, on rig-c's precedent (TY11), and then to the scoped @rig-c/parts
  // (#222) with rig-parts kept as its command and as an alias. The first former name stays only where the transition
  // keeps it (FORMER_NAME_SPANS, FORMER_NAME_LINES, CHANGELOG.md); the second is refused only on an install line
  // (installLineHits), since it is still the command. Spelled here only in pieces, as TY11 does.
  const ourPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name?: string; bin?: Record<string, string>; files?: string[] };
  const staleNameLines = (f: string, t: string): string[] => [...formerNameLines(f, t), ...installLineHits(f, t)];
  const formerHits = text.flatMap(([f, t]) => staleNameLines(f, t));
  const staleAllowances = staleFormerNameLines(text);
  const bins = ourPkg.bin ?? {};
  const launcher = bins[COMMAND_NAME];
  const binsOk =
    ourPkg.name === PACKAGE_NAME &&
    Object.keys(bins).sort().join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].sort().join() &&
    launcher !== undefined &&
    bins[FORMER_PACKAGE_NAME] === launcher &&
    existsSync(join(ROOT, launcher)) &&
    (ourPkg.files ?? []).includes(launcher.replace(/^\.\//, ''));
  const plantFormer = [
    staleNameLines('plant.md', `run \`${FORMER_PACKAGE_NAME} build\` here`),
    staleNameLines('plant.md', `the [${FORMER_PACKAGE_NAME}-examples](https://github.com/firejune/${FORMER_PACKAGE_NAME}-examples) repository`),
    staleNameLines('plant.ts', `const spec = '${FORMER_PACKAGE_NAME}-scene/1';`),
    staleNameLines('CHANGELOG.md', `* ${FORMER_PACKAGE_NAME} 0.1.0`),
    staleNameLines('README.md', `npm install -g ${FORMER_PACKAGE_NAME}`),
    staleNameLines('README.md', `\`npm install -g ${COMMAND_NAME}\` installs the`),
    staleNameLines('SKILL.md', `(bunx ${COMMAND_NAME}, or bun add -d ${COMMAND_NAME})`),
    staleNameLines('README.md', `run \`${COMMAND_NAME} build --config config.json\``),
    staleNameLines('README.md', `\`npm i -D ${PACKAGE_NAME}\` installs the`),
    staleNameLines('CHANGELOG.md', `* npm install -g ${COMMAND_NAME}`),
  ].map((h) => h.length);
  const aliasLine = FORMER_NAME_LINES[0][1];
  const plantStaleAllowance = staleFormerNameLines(text.map(([f, t]) => [f, f === 'package.json' ? t.split('\n').filter((l) => l !== aliasLine).join('\n') : t] as const));
  const env = ENV_TWINS.corpus;
  const twins = [envTwin({ [env[0]]: 'new', [env[1]]: 'old' }, env), envTwin({ [env[1]]: 'old' }, env), envTwin({ [env[0]]: '', [env[1]]: 'old' }, env), envTwin({}, env)];
  const twinsOk = twins[0]?.name === env[0] && twins[0]?.value === 'new' && twins[1]?.name === env[1] && twins[2]?.name === env[1] && twins[3] === null;
  const twinNames = Object.values(ENV_TWINS).every(([now, former]) => now.startsWith('RIG_PARTS_') && former === `SPINE_PARTS_${now.slice('RIG_PARTS_'.length)}`);
  say(
    'TY12_THE_FORMER_PACKAGE_NAME_ONLY_WHERE_THE_TRANSITION_KEEPS_IT',
    formerHits.length === 0 && staleAllowances.length === 0 && binsOk && plantFormer.join() === '1,0,0,0,1,1,1,0,0,0' && plantStaleAllowance.length === 1 && twinsOk && twinNames,
    `${text.length} text file(s): ${formerHits.length === 0 ? `none names ${FORMER_PACKAGE_NAME} outside CHANGELOG.md, the ${FORMER_NAME_SPANS.length} kept span(s) and the ${FORMER_NAME_LINES.length} kept line(s), and no install line names ${COMMAND_NAME} as the package` : formerHits.slice(0, 6).join('; ')}` +
      `${staleAllowances.length === 0 ? '' : `; kept line(s) no longer found: ${staleAllowances.join('; ')}`}; package.json ${ourPkg.name ?? '(no name)'}${ourPkg.name === PACKAGE_NAME ? '' : ` (${PACKAGE_NAME} was required)`}, bin ${JSON.stringify(bins)}${binsOk ? '' : ` (${COMMAND_NAME} and ${FORMER_PACKAGE_NAME} on one launcher that exists and is in files were required)`}` +
      `; planted: a command line, an examples link, a spec id, a changelog line, a README install line, then for ${COMMAND_NAME}: an npm install line, a line holding a bunx and a bun add, a command line, the scoped install line, a changelog install line -> ${plantFormer.join(', ')} hit(s) (1, 0, 0, 0, 1, 1, 1, 0, 0, 0 required); the alias bin line dropped -> ${plantStaleAllowance.join('; ') || 'not reported'}` +
      `; ${env[0]} and ${env[1]} set, the former alone, the new one empty, neither -> ${twins.map((t) => (t === null ? 'none' : t.name)).join(', ')}${twinNames ? '' : '; a twin is not RIG_PARTS_<x> over SPINE_PARTS_<x>'}`,
    "the package went from its first npm name to rig-parts beside rig-c's own rename, then to the toolchain's scope (#222); a sentence or command still naming the first one sends an agent to a name kept only for the transition, an install line naming the second installs an alias rather than the package, and an allowance that outlived its line would widen the rule unseen",
  );

}

/** The installed rig-c's source files, as `[path under src/, text]`. */
function rigcSources(): Array<readonly [string, string]> {
  const dir = join(ROOT, 'node_modules', '@rig-c', 'core', 'src');
  const out: Array<readonly [string, string]> = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d).sort()) {
      const abs = join(d, e);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (e.endsWith('.ts')) out.push([`src/${relative(dir, abs)}`, readFileSync(abs, 'utf8')]);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

function readTreeText(files: readonly string[]): Array<readonly [string, string]> {
  return files.filter(f => TEXT_FILE.test(f)).map(f => {
    const path = join(ROOT, f);
    return [f, f.endsWith('.md') ? readDocument(path) : readFileSync(path, 'utf8')] as const;
  });
}

function runDocumentReadCases(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const path = 'tools\\plant_document.ts';
  const raw = [
    "import { readFileSync as raw } from 'node:fs';",
    "const path = join('docs', 'plant.md');",
    "const title = '### Plant\\n';",
    "const doc = raw(path, 'utf8');",
    "const section = doc.split(title)[1];",
    "const line = raw(path, 'utf8').search(/\\n#{2,3} /);",
    "const next = '\\n' + '#### ';",
    "const sectionIndex = (text: string) => text.indexOf(next);",
    "sectionIndex(raw(path, 'utf8'));",
  ].join('\n');
  const shared = "import { readDocument } from './fixtures/read_document.ts';\n" +
    raw.replaceAll("raw(path, 'utf8')", 'readDocument(path)');
  const quiet = "const plain = readFileSync('README.md', 'utf8');\nplain.indexOf('### Heading');";
  const live = rawHeadingReadFaults(text);
  const planted = rawHeadingReadFaults([[path, raw]]);
  const allowed = rawHeadingReadFaults([[path, shared + '\n' + quiet], ['src/plant_document.ts', raw]]);
  const fault = (line: number): string => 'tools/plant_document.ts:' + line + ': Markdown heading reads must use readDocument';
  say('TY44_MARKDOWN_HEADING_READS_USE_THE_SHARED_READER',
    live.length === 0 && planted.join('\n') === [fault(4), fault(6), fault(9)].join('\n') && allowed.length === 0,
    JSON.stringify({ live, planted, allowed }),
    'Issue #1524: direct Markdown heading reads in selftest.ts and tools use the shared reader before slicing.');

  const guidePath = join(ROOT, GUIDE_DOC);
  const guide = readDocument(guidePath);
  const real = sourceBeforeScissors(guide);
  const crlf = guide.replaceAll('\n', '\r\n');
  const dir = temp('document-crlf');
  try {
    const copy = join(dir, 'AUTHORING.md');
    writeFileSync(copy, crlf);
    const actual = sourceBeforeScissors(readDocument(copy));
    const rawSection = sourceBeforeScissors(crlf);
    say('TY45_THE_REAL_AUTHORING_SECTION_SURVIVES_CRLF',
      real.includes('Scissors are for structure, never for repair') && actual === real && rawSection === '',
      'Source before scissors: ' + real.length + ' LF characters, ' + actual.length +
        ' normalized CRLF characters, ' + rawSection.length + ' raw CRLF characters',
      'Issue #1524: a CRLF copy of the real guide gives the same nonempty section through the shared reader.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function selftestModuleFaults(files: readonly string[], registered: readonly string[]): string[] {
  const disk = new Set(files.filter(file => file.startsWith('selftest/') && file.endsWith('.ts')));
  const seen = new Set<string>();
  const faults: string[] = [];
  for (const file of registered) {
    if (!disk.has(file)) faults.push(`${file} registered but missing on disk`);
    if (seen.has(file)) faults.push(`${file} registered more than once`);
    seen.add(file);
  }
  for (const file of disk) {
    if (!seen.has(file)) faults.push(`${file} on disk but missing from SELFTEST_MODULE_FILES`);
  }
  return faults;
}

function selftestModuleCase(files: readonly string[], say: ReturnType<typeof counter>['say']) {
  const faults = selftestModuleFaults(files, SELFTEST_MODULE_FILES);
  const helper = 'selftest/suites/planted-helper.ts';
  const unlisted = selftestModuleFaults([helper], []);
  const absent = selftestModuleFaults([], [helper]);
  const duplicate = selftestModuleFaults([helper], [helper, helper]);
  say(
    'TY1761_SELFTEST_MODULE_FILES_MATCH_THE_TREE',
    faults.length === 0 &&
      unlisted.join() === `${helper} on disk but missing from SELFTEST_MODULE_FILES` &&
      absent.join() === `${helper} registered but missing on disk` &&
      duplicate.join() === `${helper} registered more than once`,
    `${SELFTEST_MODULE_FILES.length} registered modules; ${faults.join('; ') || 'no differences'}; ` +
      `planted unlisted, absent and duplicate: ${unlisted.length}, ${absent.length}, ${duplicate.length}`,
    'static prefix discovery needs every TypeScript file under selftest/ registered exactly once and present on disk',
  );
}

function runTreeSuite(_corpus: string | null = null, pre = false): number {
  section('tree: the rules CLAUDE.md states, held to the files');
  const { say, bad } = counter();
  const files = treeFiles();
  selftestModuleCase(files, say);
  if (pre) {
    const text = readTreeText(files);
    treeNamesCase(text, say);
    treeGuideCase(text, say);
    return bad();
  }
  const supportMutants = temp('support-source-mutants');
  try { runCoincideMutants(supportMutants, (name, ok, detail) => say(name, ok, detail, 'issue #998: isolated source mutants belong to the tree-reading suite; generated check inputs retain their strict boundary')); }
  finally { rmSync(supportMutants, { recursive: true, force: true }); }
  runMotionSeamDocumentationCases(say);
  const patterns = ignorePatterns();
  const readerFaults = ignoreReaderFaults(patterns);
  const text = readTreeText(files);
  runDocumentReadCases(text, say);
  expectedPartsLegacyCase(text, say, { ROOT, refusals, withoutAssemblyConfig });
  expectedFormCases(text, say, { ROOT, temp });
  const unclassified = files.filter((f) => !TEXT_FILE.test(f) && !IMAGE_FILE.test(f));
  const missingSelftestSources = ['selftest.ts', ...SELFTEST_MODULE_FILES].filter(f => !text.some(([path]) => path === f));
  say(
    'TY00_THE_TREE_WALK_READS_EVERY_FILE_A_COMMIT_WOULD_CARRY',
    text.length > 0 && readerFaults.length === 0 && unclassified.length === 0 && missingSelftestSources.length === 0 && !files.some((f) => f.startsWith('node_modules/')),
    `${files.length} file(s) outside .gitignore, ${text.length} of them text, over ${patterns.length} ignore pattern(s)` +
      (readerFaults.length > 0 ? `; ${readerFaults.join('; ')}` : '') +
      (unclassified.length > 0 ? `; neither text nor a known image type: ${unclassified.join(', ')}` : '') +
      (missingSelftestSources.length > 0 ? `; missing selftest sources: ${missingSelftestSources.join(', ')}` : ''),
    'every scan below runs over this list, so the list is held first: a walk that read nothing, read node_modules, or skipped a file type would make every scan below green over the wrong population',
  );

  const pkg = runTreeSourceCases(text, say, forbiddenNameIn, { ROOT, FORBIDDEN_NAMES, RIGC_PACKAGE, scanText, temp });
  const guide = treeGuideCase(text, say);
  const skill24 = runTreeAuthoringCases(text, say, guide, {
    ROOT, CHECK_SKIP_REASONS, OLD_README_PASTE_LINE,
    checkBarIs, checkBarOutcomes, checkLegacyProjection, checkOutcomeFaults,
    failedCheckBars, foldDocLineFaults, pasteSites, plantedFeetRecipeFixture,
    readJsonFile, seamDocBullet, seamDocFaults, seamExampleFaults,
  });
  runTreeSummaryCase(say, ROOT);

  const oursText = readFileSync(join(ROOT, 'package.json'), 'utf8');
  const ours = JSON.parse(oursText) as { devDependencies?: Record<string, string> };
  const rigcPkgPath = join(ROOT, 'node_modules', RIGC_PACKAGE, 'package.json');
  const theirs = existsSync(rigcPkgPath) ? (JSON.parse(readFileSync(rigcPkgPath, 'utf8')) as { version?: string; devDependencies?: Record<string, string> }) : null;
  const drift = pinDrift(ours, theirs);
  const plantDrift = pinDrift({ devDependencies: { [SPINE_CORE]: '4.3.12' } }, theirs);
  const plantAbsent = pinDrift({ devDependencies: {} }, theirs);
  const fixtureDrift = entryFixturePinDrift('package.json', oursText, ENTRY_FIXTURE_SPINE_CORE);
  const fixturePlant = entryFixturePinDrift('package.json', oursText, `${ENTRY_FIXTURE_SPINE_CORE}-stale`);
  const pinLine = oursText.split('\n').findIndex((row) => row.includes(JSON.stringify(SPINE_CORE))) + 1;
  const installedVersion = spawnRigc(suiteRigc(), ['--version']);
  const cliVersion = installedVersion.out.trim().split('\n')[0];
  const versionDrift = (version: string | undefined): string | null => version === cliVersion ? null : `node_modules/${RIGC_PACKAGE}/package.json version ${version ?? 'absent'}; CLI reports ${cliVersion}`;
  const packageVersionDrift = versionDrift(theirs?.version);
  const versionPlant = versionDrift(`${cliVersion}-stale`);
  say(
    'TY10_THE_SPINE_CORE_PIN_IS_THE_ONE_RIG_C_DEVELOPS_AGAINST',
    drift === null && plantDrift !== null && plantAbsent !== null &&
      fixtureDrift === null && pinLine > 0 && fixturePlant !== null && fixturePlant.startsWith(`package.json:${pinLine} `) &&
      installedVersion.status === 0 && cliVersion.length > 0 && packageVersionDrift === null && versionPlant !== null,
    `package.json ${SPINE_CORE} ${ours.devDependencies?.[SPINE_CORE] ?? 'absent'}, rig-c ${theirs?.version ?? '(not installed)'}'s devDependency ${theirs?.devDependencies?.[SPINE_CORE] ?? 'absent'}: ${drift ?? 'equal'}; a planted 4.3.12 -> ${plantDrift ?? 'not found'}; a planted absence -> ${plantAbsent ?? 'not found'}; CK51 fixture ${ENTRY_FIXTURE_SPINE_CORE}: ${fixtureDrift ?? 'equal'}; planted fixture drift -> ${fixturePlant}; installed CLI ${cliVersion}: ${packageVersionDrift ?? 'equal'}, planted version drift -> ${versionPlant}`,
    "spine-core is this repository's development dependency — the round trip in its selftest and CI, the selftest's posing oracle, the two tools — because rig-c 2.0 stopped carrying it; a runtime other than the one rigc's round trip is developed against would be a second opinion nobody chose",
  );

  // TY11 — the upstream package was renamed on npm (2.20.4): every import, probe and sentence names the new one. The old
  // name is spelled here only in pieces, so this file is scanned like every other; CHANGELOG.md is history and keeps it.
  const oldPackage = ['spine', 'rigc'].join('-');
  const oldNameIn = (f: string, t: string): string | null => (f !== 'CHANGELOG.md' && t.includes(oldPackage) ? `names ${oldPackage}` : null);
  const stale = text.map(([f, t]) => [f, oldNameIn(f, t)] as const).filter(([, w]) => w !== null).map(([f]) => f);
  const deps = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {};
  const plantStale = [['plant.ts', `import { x } from '${oldPackage}/mesh';`], ['CHANGELOG.md', `* bump ${oldPackage}`]].map(([f, t]) => oldNameIn(f, t));
  say(
    'TY11_NO_FILE_BUT_THE_CHANGELOG_NAMES_THE_OLD_PACKAGE',
    stale.length === 0 && !(oldPackage in deps) && RIGC_PACKAGE in deps && theirs !== null && plantStale[0] !== null && plantStale[1] === null,
    `${text.length} text file(s): ${stale.length === 0 ? `none names ${oldPackage} outside CHANGELOG.md` : stale.join(', ')}; dependencies ${Object.keys(deps).join(', ')}; ${RIGC_PACKAGE} ${theirs?.version ?? '(not installed)'} installed; a planted import is found (${plantStale[0] ?? 'not found'}), the changelog's line is not (${plantStale[1] ?? 'exempt'})`,
    'npm renamed the upstream package to rig-c at 2.20.4 with the same exports map; an import of the old name resolves only while a stale node_modules still holds it, and a sentence naming it sends an agent to a package that is no longer published',
  );

  treeNamesCase(text, say);

  runTreeStabilityCases(text, say, guide.guideText, skill24, pkg, { ROOT, cliSurface, sortedUnique });
  runAliasControls(say, { ROOT, temp });
  runRepublishControls(say, ROOT);
  runPushProvenanceControls(say, { ROOT, temp });

  const rssRows: SelftestRssRow[] = [
    { pid: 11, parent: 1, start: '100', bytes: 16384 },
    { pid: 22, parent: 11, start: '200', bytes: 1073741824 },
    { pid: 33, parent: 22, start: '300', bytes: 8192 },
    { pid: 44, parent: 1, start: '400', bytes: 1073741824 },
  ];
  const holders = new Map<number, string>([[11, '100']]);
  const held = selftestFamilyRss(rssRows, holders);
  const parentOnly = rssRows[0].bytes;
  say('TY24_THE_PEAK_SAMPLER_INCLUDES_CHILDREN_AND_EXCLUDES_UNRELATED_HOLDERS', held === 1073766400 && parentOnly < 1073741824, `family ${held} B, planted parent-only ${parentOnly} B; the unrelated GiB is excluded`, 'issue #677: the child holds the allocation; parent-only accounting cannot establish the memory bar');
  const released = selftestFamilyRss([rssRows[0]], holders);
  const peakHeld = Math.max(held, released);
  say('TY25_THE_PEAK_SURVIVES_RELEASE_AND_REUSED_PIDS_DO_NOT_REVIVE_HOLDERS', peakHeld === held && released === 16384 && selftestFamilyRss([{ ...rssRows[0], start: 'replacement', bytes: 1073741824 }], holders) === 0, `held peak ${peakHeld} B, released current ${released} B; a different birth identity is excluded`, 'a peak is not the final current RSS and a reused PID is not its former allocation holder');
  const peakLines: string[] = [];
  const finishUnavailable = selftestPeakFinish(() => 'family RSS unavailable', (line) => { peakLines.push(line); });
  finishUnavailable();
  finishUnavailable();
  say('TY26_THE_UNAVAILABLE_FAMILY_PEAK_FINISHES_ONCE_AND_KEEPS_THE_OWN_PROCESS_PEAK', peakLines.length === 1 && peakLines[0].includes('self_max_rss_kib=') && peakLines[0].includes('family RSS unavailable'), `explicit finish plus exit finish writes ${peakLines.length} line(s); own-process field present: ${peakLines[0]?.includes('self_max_rss_kib=')}`, 'the fallback must be idempotent too; a platform without proc still keeps the own-process kernel maximum when its runtime supports it');
  runCheckRowSchemaChecks(say);
  runCheckRowGuardChecks(ROOT, say);
  const motionPredicates1092 = [false, true].flatMap(root => ['read', 'skip'].flatMap(status => [0, 1].flatMap(banded => [0, 1].map(opens => ({ root, status, banded, opens })))));
  say('TY830_MOTION_ROW_FINDINGS_SHARE_THE_EXISTING_WARNING_AND_ROOT_FAILURE_PREDICATES',
    motionPredicates1092.every(r => motionSeamFinding(r.root, r.status, r.banded, r.opens) === (r.root ? r.status === 'read' && r.banded > 0 && r.opens > 0 : r.opens > 0)),
    `${motionPredicates1092.length} combinations; non-root skip/open warns, root read/unbanded/open is not a finding`,
    'only the row labels change; the existing warning count and root failure logic stay in place');
  const rowType1092 = checkRowTypeInventory(ROOT);
  const unregisteredRowType = (path: string): string => `${path}: object-array type has no registered family`;
  const rowTypePlant1092 = checkRowTypeInventory(ROOT, '\nexport interface CheckFigures { planted_rows: Array<{ measured: number }>; planted_objects: object[]; planted_unknown: unknown; planted_loop_seam: { series: Array<{ warmup: number }> } }\n');
  say('TY831_SERIALIZED_OBJECT_ARRAY_TYPES_REQUIRE_REGISTERED_PATHS',
    rowType1092.arrays.includes(CORE_LOOP_SEAM_SERIES_PATH) && rowType1092.faults.length === 0 &&
    ['planted_rows', 'planted_objects', 'planted_loop_seam.series'].every(path => rowTypePlant1092.faults.includes(unregisteredRowType(path))) &&
    rowTypePlant1092.faults.includes('planted_unknown: unknown output type has no documented schema exclusion'),
    `${rowType1092.arrays.length} declared object-array paths including Core's ${CORE_LOOP_SEAM_SERIES_PATH}; ${rowType1092.unknown.length} explicit open-type exclusions; ${rowType1092.faults.join('; ') || 'record-array, object-array, lookalike and unknown-type plants refused'}`,
    'type coverage is independent of whether a fixture emits a row. Core owns the exact loop seam series path. Open legacy figure dictionaries remain guarded recursively at serialization.');
  const rowDoc1089 = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
  const rowDocFaults1089 = rowTableFaults(ROOT, rowDoc1089);
  const rowDocPlant1089 = rowDoc1089.replace('<!-- check-row-table:begin -->', '<!-- removed row table -->');
  say('TY823_CHECK_ROW_TABLE_IS_DERIVED_FROM_PRODUCERS', rowDocFaults1089.length === 0 && rowTableFaults(ROOT, rowDocPlant1089).length > 0,
    rowDocFaults1089.join('; ') || 'producer calls match; planted missing table caught', 'the table records the scope, finding predicate, subjects and source locations of every producing call');
  runClothTargetsChecks(ROOT, say);
  runVerifyNovaChecks(ROOT, (name, ok, detail) => say(name, ok, detail, 'issue #1327: verify:nova sets RIG_PARTS_VALIDATION_HEAD from a clean HEAD, refuses missing/dirty/invalid inputs, and maps inner exit codes'));

  return bad();
}

export { runDocumentReadCases, runTreeSuite, TEXT_FILE, treeFiles, treeGuideCase };
