import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import ts from 'typescript-api';
import { ALIASES, AliasTarballError, compareTarballs, MANIFEST as ALIAS_MANIFEST, packAlias, packInto, renamed } from '../../scripts/alias_tarball.ts';
import { confirmAlias, DEFAULT_ALIAS_WAIT_MINUTES, EXIT_ALIAS_WAIT, EXIT_NOT_SERVED } from '../../scripts/install_smoke.ts';
import { runReadmePolicyChecks } from '../../scripts/readme_policy.ts';
import { runVerifyNovaChecks } from '../../scripts/verify_nova.ts';
import {
  barsNotMet,
  motionSeamFinding,
  checkStatuses,
  requirementsNotPass,
  type CheckFigures,
  FOLD_LINE,
  MOTION_SEAM_LINE,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
} from '../../src/check.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { failLine as printedFailLine } from '../../src/errors.ts';
import { GUIDE_DOC, ledgerRows } from '../../src/guide.ts';
import { edgeLength } from '../../src/instruments.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import { PROPOSAL_CONFIG_SECTIONS } from '../../src/propose.ts';
import { AUTOMATIC_WRITERS as AW817 } from '../../src/provenance.ts';
import { jsonDifferences } from '../../tools/auto_spacing_survey.ts';
import { runClothTargetsChecks } from '../../tools/check_cloth_targets.ts';
import { runCoincideMutants } from '../../tools/check_coincide.ts';
import { rowTableFaults, checkRowTypeInventory } from '../../tools/check_row_reference.ts';
import { CORE_LOOP_SEAM_SERIES_PATH, runCheckRowSchemaChecks, runCheckRowGuardChecks } from '../../tools/check_row_scope.ts';
import { compareExpected, firstKeyOutOfOrder, keyOrderDigest, machineClass, MACHINE_CLASS_FILE, machineClassLine, recordedKeyOrder } from '../../tools/expected_form.ts';
import { builtPartsOverPixels } from '../../tools/png_identity.ts';
import { noLeadInBuildSeamFault } from '../../tools/regenerate_examples.ts';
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
  type CheckBarId,
  type FixtureCaseReporter,
  type SelftestRssRow,
} from '../../selftest.ts';

/**
 * Issue #570: AUTHORING's recipe *planted feet on a parts figure*, its three json blocks — the config fragment,
 * `dance.json` and `feet.json` — read out of the guide and built as written on the figure the guide names: on the
 * 64x64 flat painting at scale 1 (a run pixel is a rig pixel), one `legwear` layer, two legs x 30..37 and 44..51 over
 * rows 12..49 joined by a band over rows 6..11 (one island), and one `footwear` layer, two shoes x 29..38 and 43..52
 * over rows 50..54. By hand, each leg is 44 px of bone, hip (34, 6) or (48, 6) to ankle (34, 50) or (48, 50):
 *
 * - The recipe: at t = 1 s the hip stands 3 px aside and 0 down, so the ankle lies sqrt(44^2 + 3^2) = 44.102154 px
 *   from the hip joint and the solver stretches the leg straight — the tip misses its stage point by 0.102154 px, the
 *   largest over the dance (at t = 0.5 s the hip has sunk 3 px, so the target is in reach). Each contact reads that,
 *   under its 0.5 px bar.
 * - The targets under the shins: the loader refuses both iks by name, and nothing is built.
 * - No ik: the shins ride the hip, so each tip travels as the hip does; its largest offset is at t = 0.5 s, (1.5, -3),
 *   sqrt(1.5^2 + 3^2) = 3.354102 px (between keys the offset is (3t, 3(1 - |2t - 1|)) over the first second, largest
 *   at the sink, and the same each second after).
 * - The knee: `leg_r`'s bendPositive true bends it outward (image left); drawn 1 px inward (x 35) the setup pose
 *   turns it over and the seam bar fails, drawn 1 px outward (x 33) it builds green.
 * - The outline uncut: without `maxEdge` each leg's side is one long edge, and the slivers fold in the dance.
 */
const FEET_HEADING = '### Recipe: planted feet on a parts figure';

/** The recipe's json blocks, in the order the guide writes them, from its heading to the next heading. */
function feetRecipeBlocks(guide: string): string[] {
  const at = guide.indexOf(`\n${FEET_HEADING}`);
  if (at === -1) return [];
  const end = guide.slice(at + 1).search(/\n#{2,3} /);
  const section = end === -1 ? guide.slice(at) : guide.slice(at, at + 1 + end);
  return [...section.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]);
}

/** Locate a JSON leaf in supplied bytes, for a source-line refusal or in-memory stale-field plant. */
function recipeJsonField(text: string, field: string): { from: number; to: number } | null {
  const source = ts.parseJsonText('recipe.json', text), statement = source.statements[0];
  let node: ts.Node | undefined = statement !== undefined && ts.isExpressionStatement(statement) ? statement.expression : undefined;
  for (const part of field.match(/[^.[\]]+/g) ?? []) {
    if (node !== undefined && ts.isObjectLiteralExpression(node)) {
      const property: ts.ObjectLiteralElementLike | undefined = node.properties.find((p) => ts.isPropertyAssignment(p) && (ts.isStringLiteral(p.name) || ts.isIdentifier(p.name)) && p.name.text === part);
      node = property !== undefined && ts.isPropertyAssignment(property) ? property.initializer : undefined;
    } else if (node !== undefined && ts.isArrayLiteralExpression(node) && /^\d+$/.test(part)) node = node.elements[Number(part)];
    else return null;
  }
  return node === undefined ? null : { from: node.getStart(source), to: node.end };
}

/** TY21 keeps the real recipe identical in meaning to the generated payloads CK540 actually builds. */
function feetRecipeFaults(file: string, guide: string): string[] {
  const blocks = feetRecipeBlocks(guide), heading = guide.indexOf(FEET_HEADING);
  const headingLine = heading < 0 ? 1 : guide.slice(0, heading).split('\n').length;
  if (blocks.length !== 3) return [`${file}:${headingLine} planted-feet recipe has ${blocks.length} JSON blocks; 3 generated payloads are required`];
  const expected = plantedFeetRecipeFixture(), faults: string[] = [];
  let cursor = heading;
  for (const [i, block] of blocks.entries()) {
    const at = guide.indexOf(block, cursor); cursor = at + block.length;
    let actual: unknown;
    try { actual = JSON.parse(block) as unknown; }
    catch { faults.push(`${file}:${guide.slice(0, at).split('\n').length} planted-feet recipe block ${i + 1} is not JSON`); continue; }
    for (const field of jsonDifferences(expected[i], actual)) {
      const range = recipeJsonField(block, field), line = guide.slice(0, at + (range?.from ?? 0)).split('\n').length;
      faults.push(`${file}:${line} planted-feet recipe block ${i + 1} field ${field} differs from the generated fixture`);
    }
  }
  return faults;
}

/** The documents that must each hold at least one paste sentence (issue #375): the README's loop, the guide's command order, the skill. */
const PASTE_DOCS: readonly string[] = ['README.md', 'docs/AUTHORING.md', 'skills/rig-parts/SKILL.md'];

/**
 * Where a paste sentence in the tracked Markdown disagrees with the sections
 * the proposal writes (issue #375), one sentence per fault: a sentence that
 * names a different list, or in another order, and a document of
 * {@link PASTE_DOCS} that holds none. CHANGELOG.md is history and is not read.
 */
function pasteListFaults(docs: ReadonlyArray<readonly [string, string]>, sections: readonly string[]): string[] {
  const faults: string[] = [];
  for (const [f, t] of docs) {
    if (!f.endsWith('.md') || f === 'CHANGELOG.md') continue;
    for (const s of pasteSites(t)) {
      if (s.names.join(',') === sections.join(',')) continue;
      const missing = sections.filter((k) => !s.names.includes(k));
      const extra = s.names.filter((k) => !sections.includes(k));
      faults.push(`${f}:${s.line} copies ${s.names.join(', ')}; the proposal's sections are ${sections.join(', ')}${missing.length > 0 ? ` (missing ${missing.join(', ')})` : ''}${extra.length > 0 ? ` (not a section: ${extra.join(', ')})` : ''}${missing.length === 0 && extra.length === 0 ? ' (another order)' : ''}`);
    }
  }
  for (const f of PASTE_DOCS) {
    const doc = docs.find(([g]) => g === f);
    if (doc === undefined || pasteSites(doc[1]).length === 0) faults.push(`${f} holds no sentence saying which proposal sections to copy into the config`);
  }
  return faults;
}

/**
 * Issue #397: the words an example README says `expected/rig.json` is stored
 * flat in. That file is `flattenRig` of the built rig, every bone unturned,
 * and a build's `rig/rig.json` carries `rotation` and `length` on its chain
 * links, so a reader who diffs the two without being told sees a broken
 * build. TY19 reads the phrase with every run of whitespace as one space, so
 * a line wrap inside it does not hide it.
 */
const FLAT_FORM_PHRASE = '`expected/rig.json` is the flat form';

/**
 * Every README under `examples/` in `docs` that names `expected/rig.json` and
 * does not say {@link FLAT_FORM_PHRASE} (issue #397), one fault per README,
 * and the READMEs that name it.
 */
function flatFormFaults(docs: ReadonlyArray<readonly [string, string]>): { named: string[]; faults: string[] } {
  const named: string[] = [];
  const faults: string[] = [];
  for (const [f, t] of docs) {
    if (!f.startsWith('examples/') || !f.endsWith('/README.md') || !t.includes('expected/rig.json')) continue;
    named.push(f);
    if (!t.replace(/\s+/g, ' ').includes(FLAT_FORM_PHRASE)) faults.push(`${f} names expected/rig.json and never says "${FLAT_FORM_PHRASE}"`);
  }
  return { named, faults };
}


/** Issue #591: only tree supplies the tracked guide to this document reader. */
function seamWorldDocFaults(file: string, text: string): string[] {
  const start = text.indexOf('**Physics seam environments**');
  const end = start < 0 ? -1 : text.indexOf('\n\n', start);
  const block = start < 0 ? '' : text.slice(start, end < 0 ? undefined : end);
  const required = ['Default: wind [1, 0], gravity [0, 1]', 'Still: wind [0, 0], gravity [0, 1]',
    'environment(null) returns to Default', 'informational', 'declared pairs', 'no wind response',
    'Adding reference worlds to a nonphysics reading stays byte-identical',
    'The original reading and any custom `--environment` schedule keep their existing meaning',
    'Per-frame hits are not embedded in check.json', '`seam_motion/default`', '`seam_motion/still`',
    'unrendered SKIP has no directory reference', 'no band is SKIP, never a measured zero',
    'issue #686 separately adds body-root declarations and their active-reading bar'];
  const rootStart = text.indexOf('**Body-root seam identity**');
  const rootEnd = rootStart < 0 ? -1 : text.indexOf('\n### ', rootStart);
  const roots = rootStart < 0 ? '' : text.slice(rootStart, rootEnd < 0 ? undefined : rootEnd);
  const rootRequired = ['exactly one segment0 part', 'named immediate parent', 'source provenance',
    '`topwear|upperarm_r`', '`topwear|upperarm_l`', '`bottomwear|thigh_r`', '`bottomwear|thigh_l`',
    'CHECK_MOTION_SEAM_ROOT', 'setup pose', '`banded > 0`', 'all matching drawings', 'px > round(max(box width, box height) / cell)',
    'eligible candidates all return valid setup banded 0', 'unmeasuredRoots', 'measured FAIL takes precedence over SKIP', 'measured PASS plus any unmeasured root stays SKIP',
    'active rendered environment fails `CHECK_SEAM_OVER_MOTION`',
    'overall PASS false and exits 1',
    'Existing internal-joint and explicit-only pairs remain warnings: their PASS, exit status and bar count are unchanged',
    'reference worlds remain informational', 'absence is not a zero or a PASS',
    'metric mode is `gap-open+under-ghost`', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB', 'resolved draw order', "pair's UNDER-owned drawing", 'stock partitions'];
  return required.every(s => block.includes(s)) && rootRequired.every(s => roots.includes(s)) ? [] :
    [file + ':' + (start < 0 ? 1 : text.slice(0, start).split('\n').length) + ' stale or missing physics seam environment or body-root exception contract'];
}

/** AUTHORING's reference-sample fold line before issue #568, verbatim: the wording from before issue #363. TY20 plants it (issue #627; CK560 until then). */
const OLD_FOLD_DOC_LINE = '[check]   ANIMATIONS_DO_NOT_FOLD: PASS — 2 animation(s) read by rigc render --folds at 12 fps, its 2 physics constraint(s) left out (idle, hop): 0 folding mesh(es), 0 not declared in may_fold (<= 0)';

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
const SELFTEST_SOURCE_FILE = /^(?:selftest\.ts|selftest\/.*\.ts)$/;
/** The binary files the tree may carry: fixture PNGs and PSDs, and the examples' contact sheets and reference renders. */
const IMAGE_FILE = /\.(png|psd|jpg|webp|gif)$/;

const HANGUL = new RegExp(
  `[${String.fromCharCode(0x1100)}-${String.fromCharCode(0x11ff)}${String.fromCharCode(0x3130)}-${String.fromCharCode(0x318f)}${String.fromCharCode(0xac00)}-${String.fromCharCode(0xd7a3)}]`,
);
const LAN_PREFIX = ['192', '168', ''].join('.');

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

/** Every `any` keyword a TypeScript file writes, with its line and whether an eslint-disable bracket covers it. */
function anyKeywords(name: string, text: string): Array<{ line: number; bracketed: boolean }> {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const src = text.split('\n');
  const open = (l: string): boolean => /eslint-disable\s+@typescript-eslint\/no-explicit-any/.test(l) && !/eslint-disable-(next-)?line/.test(l);
  const close = (l: string): boolean => /eslint-enable\s+@typescript-eslint\/no-explicit-any/.test(l);
  return lines.map((line) => {
    let inside = false;
    for (let i = 0; i < line - 1; i++) {
      if (open(src[i])) inside = true;
      if (close(src[i])) inside = false;
    }
    return { line, bracketed: inside };
  });
}

/** The code with every comment and every string, template and regex body blanked, offsets kept. */
function codeOnly(name: string, text: string): string {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const chars = text.split('');
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' ';
  };
  const seen = new Set<number>();
  const comments = (pos: number): void => {
    for (const r of [...(ts.getLeadingCommentRanges(text, pos) ?? []), ...(ts.getTrailingCommentRanges(text, pos) ?? [])]) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      blank(r.pos, r.end);
    }
  };
  const visit = (node: ts.Node): void => {
    comments(node.pos);
    comments(node.end);
    const literal =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node);
    if (literal) blank(node.getStart(sf) + 1, node.end - 1);
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return chars.join('');
}

const IMPURE: Array<[RegExp, string]> = [
  [/\bDate\s*\.\s*now\b|\bnew\s+Date\b/, 'reads the clock'],
  [/\bperformance\s*\.\s*now\b/, 'reads the clock'],
  [/\bMath\s*\.\s*random\b|\bcrypto\s*\.\s*(getRandomValues|randomUUID)\b/, 'draws randomness'],
  [/\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b/, 'opens the network'],
  [/\bfrom\s+['"]node:(http|https|net|dns|tls|dgram|child_process)['"]/, 'imports a network or process module'],
];

function impurityIn(code: string, imports: string): string | null {
  for (const [re, what] of IMPURE) if (re.test(what.startsWith('imports') ? imports : code)) return what;
  return null;
}

const SUMMARY_START = '// the summary' + ' begins here';
const SUMMARY_END = '// the summary' + ' ends here';

/** Digits written into the summary's literal text — a figure typed rather than counted. */
function typedFigures(region: string): string[] {
  const sf = ts.createSourceFile('summary.ts', region, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (/\d/.test(node.text)) hits.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** Top-level numeric constants only the summary region reads — a hand-kept figure one hop away. */
function summaryOnlyConstants(source: string, from: number, to: number): string[] {
  const sf = ts.createSourceFile('selftest.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const numeric = new Map<string, number>();
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer !== undefined && ts.isNumericLiteral(d.initializer)) numeric.set(d.name.text, d.name.getStart(sf));
    }
  }
  const inside = new Set<string>();
  const outside = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && numeric.has(node.text) && node.getStart(sf) !== numeric.get(node.text)) {
      const at = node.getStart(sf);
      (at >= from && at < to ? inside : outside).add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...inside].filter((k) => !outside.has(k));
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

function remeshApiExportFaults(path: string, source: string | undefined): string[] {
  if (source === undefined) return [`${path}: source file missing`];
  const expected = new Map([['ApplyMeshEditActInput', 'type-only'], ['RemeshResult', 'type-only'], ['applyMeshEditAct', 'runtime']]);
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const exports = new Map<string, string>();
  const bindingNames = (name: ts.BindingName): string[] => ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => ts.isBindingElement(element) ? bindingNames(element.name) : []);
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      const kind = statement.isTypeOnly ? 'type-only' : 'runtime';
      if (clause === undefined) exports.set('*', kind);
      else if (ts.isNamespaceExport(clause)) exports.set(clause.name.text, kind);
      else for (const element of clause.elements) exports.set(element.name.text, element.isTypeOnly ? 'type-only' : kind);
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      exports.set(statement.isExportEquals ? 'export =' : 'default', 'runtime');
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
    if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) exports.set('default', 'runtime');
    else if (ts.isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        for (const name of bindingNames(variable.name)) exports.set(name, 'runtime');
      }
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) {
      const kind = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ? 'type-only' : 'runtime';
      if (statement.name !== undefined) exports.set(statement.name.text, kind);
    }
  }
  return [
    ...[...expected].flatMap(([name, kind]) => {
      const found = exports.get(name);
      if (found === undefined) return [`${path}: missing export ${name}`];
      return found === kind ? [] : [`${path}: ${name} is ${found}; expected ${kind}`];
    }),
    ...[...exports.keys()].filter((name) => !expected.has(name)).sort().map((name) => `${path}: unexpected export ${name}`),
  ];
}

// SHA-256 of the exact tracked validation manifests before assembly_config was inserted. The public
// examples' entries were retired by issue #1439: their parts.json is regenerated on Linux by
// tools/regenerate_examples.ts, held in content by its --check in CI and in form by EXP01.
const EXPECTED_PARTS_LEGACY_HASHES = new Map([
  ['fixtures/validation-inputs/expected/cloth/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/gesture/parts.json', 'a314ce7d8e0cfbd4a6b8a862f9de59a9684a02ca7626400d715a18257215ca7d'],
  ['fixtures/validation-inputs/expected/no-neck/parts.json', '156073edc68e28a673afb477230053b489de717cf4e834b16639f1c535b7e311'],
  ['fixtures/validation-inputs/expected/physics-driven/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics-mixed/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/standard/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/structure/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/travel/parts.json', '7239884f86d5cc539fff0aa111fd18ce591ceb1220271dd676c9721c04c971b6'],
]);

function expectedPartsLegacyCase(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const files = text.filter(([file]) => /^fixtures\/validation-inputs\/expected\/[^/]+\/parts\.json$/.test(file));
  const missing = [...EXPECTED_PARTS_LEGACY_HASHES.keys()].filter(file => !files.some(([path]) => file === path));
  const keepsLegacyBytes = (body: string, sha256: string): boolean => {
    const stripped = withoutAssemblyConfig(body);
    return stripped !== body && createHash('sha256').update(stripped).digest('hex') === sha256;
  };
  const faults = [...missing.map(file => `${file}: missing snapshot`)];
  for (const [file, body] of files) {
    const expected = EXPECTED_PARTS_LEGACY_HASHES.get(file);
    if (expected === undefined) faults.push(`${file}: missing pre-migration hash`);
    else if (!keepsLegacyBytes(body, expected)) faults.push(`${file}: pre-migration bytes differ after stripping assembly_config`);
    else {
      const parsed = refusals(() => readParts(join(ROOT, file)));
      if (parsed !== null) faults.push(`${file}: ${parsed.message}`);
    }
  }
  const plantPath = 'fixtures/validation-inputs/expected/standard/parts.json';
  const plant = files.find(([file]) => file === plantPath)?.[1];
  const expected = EXPECTED_PARTS_LEGACY_HASHES.get(plantPath);
  const plantsRefused = plant !== undefined && expected !== undefined &&
    !keepsLegacyBytes(plant + '\n', expected) && !keepsLegacyBytes(withoutAssemblyConfig(plant), expected);
  say('TY1385_EXPECTED_PARTS_KEEP_PRE_MIGRATION_BYTES',
    faults.length === 0 && plantsRefused,
    `${files.length} expected validation manifests; ${faults.join(' | ') || 'all legacy hashes match'}; whitespace and missing field refused: ${plantsRefused}`,
    'Removing the assembly config record recovers the original file bytes. A whitespace change or removal of the record fails the same check.');
}

/** The expected parts.json and check.json files the regeneration tool writes (issue #1439). */
const EXPECTED_PARTS_FILE = /^(?:examples\/[^/]+\/expected(?:-wave)?|fixtures\/validation-inputs\/expected\/[^/]+)\/parts\.json$/;
const EXPECTED_CHECK_FILE = /^(?:examples\/[^/]+\/expected|fixtures\/validation-inputs\/expected\/[^/]+)\/check\.json$/;

/** A parts.json's form fault: null when the bytes are the writer's serialization of their own parse. */
function expectedPartsFormFault(file: string, body: string, at: string): string | null {
  let written: string;
  try { written = serializeParts(readParts(at)); }
  catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  if (written === body) return null;
  const key = firstKeyOutOfOrder(body, written);
  if (key !== null) return `${file}: key order is not the writer's; first key out of order ${key}`;
  const line = body.split('\n').findIndex((l, i) => l !== written.split('\n')[i]);
  return `${file}: bytes are not the writer's; line ${line + 1}`;
}

/** A check.json's form fault against its sidecar: null when the key order is the one the regeneration recorded and the indent is its writer's. */
function expectedCheckFormFault(file: string, body: string, sidecar: string | undefined): string | null {
  if (sidecar === undefined) return `${file}: no ${MACHINE_CLASS_FILE} beside it`;
  const recorded = recordedKeyOrder(sidecar);
  if (recorded === null) return `${file}: ${MACHINE_CLASS_FILE} is not the regeneration's one line`;
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  const indent = file.startsWith('fixtures/') ? 2 : 1;
  if (`${JSON.stringify(parsed, null, indent)}\n` !== body) return `${file}: bytes are not JSON.stringify(parse, null, ${indent})`;
  const found = keyOrderDigest(body);
  return found === recorded ? null : `${file}: key order sha256 ${found} is not the ${recorded} the regeneration recorded (a key added, removed or moved by hand)`;
}

function expectedFormCases(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const byPath = new Map(text);
  const parts = text.filter(([f]) => EXPECTED_PARTS_FILE.test(f));
  const partsFaults = parts.flatMap(([f, body]) => { const fault = expectedPartsFormFault(f, body, join(ROOT, f)); return fault === null ? [] : [fault]; });
  // Plant: demo's parts.json with its first record's first two keys swapped.
  const plantFile = 'examples/demo/expected/parts.json';
  const plantBody = byPath.get(plantFile);
  let plantFault: string | null = null;
  if (plantBody !== undefined) {
    const doc = JSON.parse(plantBody) as { parts: Array<Record<string, unknown>> };
    const [k0, k1, ...rest] = Object.keys(doc.parts[0]);
    const swapped: Record<string, unknown> = { [k1]: doc.parts[0][k1], [k0]: doc.parts[0][k0] };
    for (const k of rest) swapped[k] = doc.parts[0][k];
    doc.parts[0] = swapped;
    const dir = temp('exp01-plant');
    try {
      const at = join(dir, 'parts.json');
      const planted = JSON.stringify(doc, null, 1) + '\n';
      writeFileSync(at, planted);
      // readParts reads the painting the manifest declares beside it.
      cpSync(join(ROOT, 'examples', 'demo', 'expected', 'painting_in_rig.png'), join(dir, 'painting_in_rig.png'));
      plantFault = expectedPartsFormFault(plantFile, planted, at);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  say('EXP01_EXPECTED_PARTS_ARE_THE_WRITERS_SERIALIZATION',
    parts.length >= 15 && partsFaults.length === 0 && plantFault !== null && plantFault.includes('first key out of order parts[0].'),
    `${parts.length} expected parts.json: ${partsFaults.join(' | ') || 'each is serializeParts(readParts(file))'}; planted key swap -> ${plantFault ?? 'not caught'}`,
    'issue #1439: an expected parts.json is the writer\'s bytes, so a hand edit that reorders, respaces or splices it is refused by name without a build; its values are held by the regeneration tool\'s --check');

  const checks = text.filter(([f]) => EXPECTED_CHECK_FILE.test(f));
  const sidecarOf = (f: string): string | undefined => byPath.get(f.replace(/check\.json$/, MACHINE_CLASS_FILE));
  const checkFaults = checks.flatMap(([f, body]) => { const fault = expectedCheckFormFault(f, body, sidecarOf(f)); return fault === null ? [] : [fault]; });
  const demoCheck = 'examples/demo/expected/check.json';
  const demoBody = byPath.get(demoCheck) ?? '{}';
  const spliceDoc = JSON.parse(demoBody) as Record<string, unknown>;
  spliceDoc.SPLICED_BY_HAND = { status: 'PASS' };
  const spliced = expectedCheckFormFault(demoCheck, JSON.stringify(spliceDoc, null, 1) + '\n', sidecarOf(demoCheck));
  const respaced = expectedCheckFormFault(demoCheck, JSON.stringify(JSON.parse(demoBody), null, 2) + '\n', sidecarOf(demoCheck));
  const fresh = expectedCheckFormFault(demoCheck, demoBody, machineClassLine(demoBody));
  say('EXP02_EXPECTED_CHECK_JSON_HOLDS_THE_WRITERS_KEY_ORDER',
    checks.length >= 14 && checkFaults.length === 0 && spliced !== null && spliced.includes('key order sha256') && respaced !== null && fresh === null,
    `${checks.length} expected check.json: ${checkFaults.join(' | ') || `each holds the key order its ${MACHINE_CLASS_FILE} records`}; planted top-level key -> ${spliced ?? 'not caught'}; respaced -> ${respaced ?? 'not caught'}`,
    'issue #1439: the sidecar records the sha256 of check.json\'s key paths as the regeneration wrote it, so a key spliced, dropped or moved by hand is refused without a build');

  // The --check comparison itself, on demo's tracked files against planted builds.
  const partsBody = byPath.get(plantFile) ?? '{"parts":[]}';
  const self = compareExpected(demoCheck, demoBody, demoBody, 'linux', true);
  const splice = compareExpected(demoCheck, demoBody, JSON.stringify(spliceDoc, null, 1) + '\n', 'linux', true);
  const staleDoc = JSON.parse(partsBody) as { parts: Array<{ opaque_px: number }> };
  const opaque = staleDoc.parts[0]?.opaque_px ?? 0;
  staleDoc.parts[0].opaque_px = opaque + 1;
  const stale = compareExpected(plantFile, JSON.stringify(staleDoc, null, 1) + '\n', partsBody, 'linux', true);
  const poseDoc = JSON.parse(demoBody) as { seam_scope: { domain: { states: Array<{ pose_sha256: string }> } } };
  poseDoc.seam_scope.domain.states[0].pose_sha256 = '0'.repeat(64);
  const posed = JSON.stringify(poseDoc, null, 1) + '\n';
  const serialize = (v: unknown): string => JSON.stringify(v, null, 1) + '\n';
  const poseLinux = compareExpected(demoCheck, demoBody, posed, 'linux', true, serialize);
  const poseMac = compareExpected(demoCheck, demoBody, posed, 'darwin', true, serialize);
  const ok = self.faults.length === 0 &&
    splice.faults.length === 1 && splice.faults[0].includes('SPLICED_BY_HAND: expected absent') &&
    stale.faults.length === 1 && stale.faults[0].includes(`parts[0].opaque_px: expected ${opaque + 1}, built ${opaque}`) &&
    poseLinux.faults.length === 1 && poseLinux.faults[0].includes('seam_scope.domain.states[0].pose_sha256') &&
    poseMac.faults.length === 0 && poseMac.machine.length === 1 && poseMac.machine[0].includes('differs by machine class: held to Linux') &&
    !machineClass('build.model_sha256', 'a', 'b') && !machineClass('parts[0].opaque_px', 1, 2);
  say('EXP03_THE_REGENERATION_CHECK_NAMES_A_SPLICE_A_STALE_VALUE_AND_A_MACHINE_CLASS_FIELD', ok,
    JSON.stringify({ self: self.faults.length, splice: splice.faults, stale: stale.faults, poseLinux: poseLinux.faults, poseMac: poseMac.machine }),
    'issue #1439: tools/regenerate_examples.ts --check fails a spliced key and a stale value by path with both values, fails a changed pose_sha256 on Linux and reports it as machine class, exit 0, on another platform');

  // Same values, other bytes: an expected file is held to the build's bytes, not to the tool's serializer (#1439 review).
  const respacedCheck = JSON.stringify(JSON.parse(demoBody), null, 2) + '\n';
  const indentLinux = compareExpected(demoCheck, respacedCheck, demoBody, 'linux', true, serialize);
  const indentMac = compareExpected(demoCheck, respacedCheck, demoBody, 'darwin', true, serialize);
  const partsRespaced = compareExpected(plantFile, JSON.stringify(JSON.parse(partsBody), null, '\t') + '\n', partsBody, 'linux', true);
  // A build the serializer does not reproduce (the writer changed its indent) with a machine-class difference.
  const posedWide = JSON.stringify(poseDoc, null, 2) + '\n';
  const otherWriter = compareExpected(demoCheck, demoBody, posedWide, 'darwin', true, serialize);
  const okBytes = indentLinux.faults.length === 1 && indentLinux.faults[0].includes('same values, other bytes than the build: line 2') &&
    indentMac.faults.length === 1 && indentMac.machine.length === 0 && indentMac.faults[0].includes('other bytes than the build') &&
    partsRespaced.faults.length === 1 && partsRespaced.faults[0].includes('other bytes than the build') &&
    otherWriter.faults.length === 1 && otherWriter.faults[0].includes('the serializer is not the writer on this build');
  say('EXP04_SAME_VALUES_IN_OTHER_BYTES_ARE_NOT_THE_BUILD', okBytes,
    JSON.stringify({ indentLinux: indentLinux.faults, indentMac: indentMac.faults, partsRespaced: partsRespaced.faults, otherWriter: otherWriter.faults }),
    'issue #1439 review: with no value difference the bytes are compared with the build\'s, on every platform; with machine-class differences only, the serializer must first reproduce the built bytes');

  // Issue #1740: demo's tracked painting against itself with one channel of one pixel a level off, as a file and through parts.json.
  const paintingFile = 'examples/demo/expected/painting_in_rig.png';
  const paintingBytes = new Uint8Array(readFileSync(join(ROOT, paintingFile)));
  const offRaster = decodePngBytes(paintingBytes, paintingFile);
  const reencoded = encodePngBytes(offRaster);
  offRaster.data[0] ^= 1;
  const offBytes = encodePngBytes(offRaster);
  const recorded = (JSON.parse(partsBody) as { painting_in_rig: { sha256: string } }).painting_in_rig.sha256;
  const boundTo = (painting: Uint8Array): string => partsBody.replace(recorded, createHash('sha256').update(painting).digest('hex'));
  const againstParts = (painting: Uint8Array): string[] => compareExpected(plantFile, partsBody,
    builtPartsOverPixels({ json: partsBody, painting: paintingBytes }, { json: boundTo(painting), painting }), 'linux', true).faults;
  const samePng = compareExpected(paintingFile, paintingBytes, reencoded, 'linux', false).faults, offPng = compareExpected(paintingFile, paintingBytes, offBytes, 'linux', false).faults;
  const sameParts = againstParts(reencoded), offParts = againstParts(offBytes);
  say('EXP05_AN_EXPECTED_PAINTING_AND_ITS_RECORDED_HASH_ARE_HELD_TO_THE_PIXELS',
    samePng.length === 0 && sameParts.length === 0 && offPng.length === 1 && offPng[0].includes('pixels differ') &&
      offParts.length === 1 && offParts[0].includes('painting_in_rig.sha256: expected'),
    JSON.stringify({ reencodedSameBytes: Buffer.from(reencoded).equals(Buffer.from(paintingBytes)), samePng, sameParts, offPng, offParts }),
    'issue #1740: the package\'s own encoding of the expected pixels is no difference, and one changed pixel is named in the PNG and in parts.json');

  const trackedExampleLoopSeams = text.filter(([f]) => f.startsWith('examples/') && f.includes('loop-seam'));
  const seamCheckDir = temp('exp1699-seam');
  let cleanOutFault: string | null = 'not run';
  let plantedDirFault: string | null = null;
  let plantedRunFault: string | null = null;
  try {
    const cleanDir = join(seamCheckDir, 'clean');
    mkdirSync(cleanDir, { recursive: true });
    writeFileSync(join(cleanDir, 'build-run.json'), JSON.stringify({ outputs: [{ path: 'parts.json', sha256: '0'.repeat(64) }] }));
    cleanOutFault = noLeadInBuildSeamFault('demo', cleanDir);

    const plantedDir = join(seamCheckDir, 'planted-dir');
    mkdirSync(join(plantedDir, 'loop-seam'), { recursive: true });
    writeFileSync(join(plantedDir, 'loop-seam', 'receipt.json'), '{}\n');
    plantedDirFault = noLeadInBuildSeamFault('demo', plantedDir);

    const plantedRun = join(seamCheckDir, 'planted-run');
    mkdirSync(plantedRun, { recursive: true });
    writeFileSync(join(plantedRun, 'build-run.json'), JSON.stringify({ outputs: [{ path: 'loop-seam/first.png', sha256: '0'.repeat(64) }] }));
    plantedRunFault = noLeadInBuildSeamFault('demo', plantedRun);
  } finally {
    rmSync(seamCheckDir, { recursive: true, force: true });
  }
  say(
    'EXP1699_PUBLIC_EXAMPLE_BUILDS_WITHOUT_LEAD_IN_FORBID_LOOP_SEAM_OUTPUTS',
    trackedExampleLoopSeams.length === 0 &&
      cleanOutFault === null &&
      plantedDirFault?.includes('build wrote loop-seam/ without --lead-in') === true &&
      plantedRunFault?.includes('build-run.json outputs[] names loop-seam/first.png without --lead-in') === true,
    `tracked example loop-seam files: ${trackedExampleLoopSeams.length}; clean out -> ${cleanOutFault ?? 'null'}; planted loop-seam/ -> ${plantedDirFault ?? 'missed'}; planted build-run.json output -> ${plantedRunFault ?? 'missed'}`,
    'issue #1699: public example builds run without --lead-in, so tools/regenerate_examples.ts --check holds their expected files byte-identical and refuses any unsolicited loop-seam/ directory or build-run.json entry',
  );
}

function readTreeText(files: readonly string[]): Array<readonly [string, string]> {
  return files.filter(f => TEXT_FILE.test(f)).map(f => {
    const path = join(ROOT, f);
    return [f, f.endsWith('.md') ? readDocument(path) : readFileSync(path, 'utf8')] as const;
  });
}

/** Detect heading selectors fed by a raw Markdown read through local bindings or helper arguments. */
function rawHeadingReadFaults(text: ReadonlyArray<readonly [string, string]>): string[] {
  const sources = new Map(text.map(([file, source]) => [file.replaceAll('\\', '/'), source] as const)
    .filter(([file, source]) => (SELFTEST_SOURCE_FILE.test(file) || /^tools\/.*\.[cm]?[jt]s$/.test(file)) &&
      /\b(?:readFile(?:Sync)?|Bun)\b/.test(source) && /(?:\.md\b|\bGUIDE_DOC\b)/i.test(source)));
  const options: ts.CompilerOptions = { noResolve: true, noLib: true, types: [], allowJs: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (file, target) => {
    const source = sources.get(file);
    return source === undefined ? undefined : ts.createSourceFile(file, source, target, true);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  const checker = program.getTypeChecker();
  const declaration = (node: ts.Node): ts.Declaration | undefined =>
    checker.getSymbolAtLocation(node)?.declarations?.[0];
  const nameOf = (expr: ts.Expression): string | undefined => {
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
    if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) return expr.argumentExpression.text;
    if (!ts.isIdentifier(expr)) return undefined;
    const named = declaration(expr);
    return named !== undefined && ts.isImportSpecifier(named) ? (named.propertyName ?? named.name).text : expr.text;
  };
  const receiver = (expr: ts.Expression): ts.Expression | undefined =>
    ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr) ? expr.expression : undefined;
  const selectors = new Set(['split', 'indexOf', 'lastIndexOf', 'search', 'match', 'matchAll']);
  const markerText = (node: ts.Node, seen = new Set<ts.Node>()): string => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (seen.has(node)) return '';
    const next = new Set(seen).add(node);
    const value = (child: ts.Node): string => markerText(child, next);
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => value(span.expression) + span.literal.text).join('');
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return value(node.left) + value(node.right);
    if (ts.isParenthesizedExpression(node)) return value(node.expression);
    if (ts.isIdentifier(node)) {
      const binding = declaration(node);
      if (binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined) return value(binding.initializer);
    }
    return '';
  };
  const heading = (node: ts.Node): boolean => {
    if (ts.isRegularExpressionLiteral(node)) {
      return /\\n(?:#{2,6}|#\{\d+(?:,\d*)?\})(?: |\\[st]|\[)|(?:^|\^|\()(?:#{1,6}|#\{\d+(?:,\d*)?\})[^\r\n]*\\n/.test(node.text.slice(1));
    }
    return /(?:^|\n)#{1,6}[ \t][^\n]*\n|\n#{2,6}[ \t]/.test(markerText(node));
  };
  const faults: string[] = [];
  for (const source of program.getSourceFiles()) {
    const calls: ts.CallExpression[] = [];
    const directCalls = new Map<string, ts.CallExpression[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        calls.push(node);
        if (ts.isIdentifier(node.expression)) {
          const name = node.expression.text;
          const matches = directCalls.get(name);
          if (matches === undefined) directCalls.set(name, [node]);
          else matches.push(node);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    const parameterInputs = (param: ts.ParameterDeclaration): ts.Expression[] => {
      const fn = param.parent;
      const variable = ts.isVariableDeclaration(fn.parent) && fn.parent.initializer === fn ? fn.parent : undefined;
      const name = variable?.name ?? fn.name;
      const index = fn.parameters.indexOf(param);
      if (name !== undefined && ts.isIdentifier(name)) {
        return (directCalls.get(name.text) ?? []).flatMap(call => {
          const arg = call.arguments[index];
          return arg !== undefined && declaration(call.expression) === (variable ?? fn) ? [arg] : [];
        });
      }
      const array = index === 0 && ts.isCallExpression(fn.parent) ? receiver(fn.parent.expression) : undefined;
      return array === undefined ? [] : [array];
    };

    const reaches = (root: ts.Node, matches: (node: ts.Node) => boolean): boolean => {
      const seen = new Set<ts.Node>();
      const follow = (node: ts.Node): boolean => {
        if (seen.has(node)) return false;
        seen.add(node);
        if (matches(node)) return true;
        if (ts.isIdentifier(node)) {
          const binding = declaration(node);
          if (binding !== undefined && ts.isVariableDeclaration(binding)) {
            if (binding.initializer !== undefined && follow(binding.initializer)) return true;
            const loop = binding.parent.parent;
            if (ts.isForOfStatement(loop) && follow(loop.expression)) return true;
          }
          if (binding !== undefined && ts.isParameter(binding) && parameterInputs(binding).some(follow)) return true;
        }
        return ts.forEachChild(node, child => follow(child) ? true : undefined) ?? false;
      };
      return follow(root);
    };
    // Resolve literal markers and path arguments without following unrelated runtime value producers.
    const hasLiteral = (node: ts.Node, matches: (node: ts.Node) => boolean, seen = new Set<ts.Node>()): boolean => {
      if (matches(node)) return true;
      if (seen.has(node)) return false;
      seen.add(node);
      const has = (child: ts.Node): boolean => hasLiteral(child, matches, seen);
      if (ts.isIdentifier(node)) {
        const binding = declaration(node);
        return binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined && has(binding.initializer);
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) return [...(node.arguments ?? [])].reverse().some(has);
      if (ts.isTemplateExpression(node)) return matches(node.head) || node.templateSpans.some(span => matches(span.literal) || has(span.expression));
      if (ts.isParenthesizedExpression(node)) return has(node.expression);
      return false;
    };
    const markdownPath = (node: ts.Node): boolean =>
      ((ts.isStringLiteralLike(node) || ts.isTemplateTail(node)) && /\.md$/i.test(node.text)) ||
      (ts.isIdentifier(node) && nameOf(node) === 'GUIDE_DOC');
    const rawReads = calls.filter(call => {
      const name = nameOf(call.expression);
      const owner = receiver(call.expression);
      return (name === 'readFileSync' || name === 'readFile' || (name === 'file' && owner !== undefined && ts.isIdentifier(owner) && owner.text === 'Bun')) &&
        call.arguments[0] !== undefined && hasLiteral(call.arguments[0], markdownPath);
    });
    if (rawReads.length === 0) continue;

    const rawNodes = new Set<ts.Node>(rawReads);
    const selected = new Set<ts.Node>();
    const takeOrigin = (node: ts.Node): boolean => {
      if (rawNodes.has(node)) selected.add(node);
      return false;
    };
    for (const call of calls) {
      const name = nameOf(call.expression);
      if (name === undefined) continue;
      const arg = call.arguments[0];
      const owner = receiver(call.expression);
      let document: ts.Expression | undefined;
      if (arg !== undefined && owner !== undefined) {
        if (selectors.has(name) && hasLiteral(arg, heading)) document = owner;
        else if ((name === 'exec' || name === 'test') && hasLiteral(owner, heading)) document = arg;
      }
      if (document !== undefined) reaches(document, takeOrigin);
    }
    for (const read of selected) {
      const { line } = source.getLineAndCharacterOfPosition(read.getStart(source));
      faults.push(source.fileName + ':' + (line + 1) + ': Markdown heading reads must use readDocument');
    }
  }
  return faults.sort();
}

function sourceBeforeScissors(guide: string): string {
  return guide.split('### Source before scissors\n')[1]?.split('**Patching')[0] ?? '';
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
  expectedPartsLegacyCase(text, say);
  expectedFormCases(text, say);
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

  const sources = text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts')));
  const loose = sources.flatMap(([f, t]) => anyKeywords(f, t).map((a) => `${f}:${a.line}`));
  const selftestAny = text.filter(([f]) => SELFTEST_SOURCE_FILE.test(f))
    .flatMap(([f, t]) => anyKeywords(f, t).filter((a) => !a.bracketed).map((a) => `${f}:${a.line}`));
  const rootAnyCount = selftestAny.filter(f => f.startsWith('selftest.ts:')).length;
  const moduleAny = selftestAny.filter(f => f.startsWith('selftest/'));
  const plantAny = anyKeywords('plant.ts', 'const x: number = 1;\nexport const y = x as any;\n');
  const plantBracketed = anyKeywords(
    'plant.ts',
    '/* eslint-disable @typescript-eslint/no-explicit-any */\nconst y = 1 as any;\n/* eslint-enable @typescript-eslint/no-explicit-any */\nconst z = 2 as any;\n',
  );
  say(
    'TY01_NO_ANY_IN_SRC_OR_CLI_AND_NONE_OUTSIDE_THE_BRACKETS_IN_SELFTEST',
    sources.length > 0 && loose.length === 0 && selftestAny.length === 0 && plantAny.length === 1 && plantBracketed.map((a) => a.bracketed).join(',') === 'true,false',
    `${sources.length} file(s) in src/ and cli.ts with ${loose.length} \`any\`${loose.length > 0 ? ` at ${loose.join(', ')}` : ''}; selftest.ts outside a bracket: ${rootAnyCount}` +
      (moduleAny.length > 0 ? `; selftest/ outside a bracket: ${moduleAny.length} at ${moduleAny.join(', ')}` : '') +
      `; a planted \`as any\` is found (${plantAny.length}) and a bracket covers only what it brackets`,
    'bun lint enforces the rule; this is the half it cannot state — that any exemption in selftest.ts is exactly as wide as its brackets',
  );

  const hangul = scanText(text, (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  const plantHangul = scanText([['plant.md', `note ${String.fromCharCode(0xd55c)}`]], (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  say(
    'TY02_NO_TRACKED_FILE_HOLDS_KOREAN_TEXT',
    hangul.length === 0 && plantHangul.length === 1,
    `${text.length} text file(s): ${hangul.length === 0 ? 'none holds Hangul' : hangul.join('; ')}; a planted syllable is found (${plantHangul.length})`,
    'the repository is English only; a note meant for one reader lives somewhere untracked',
  );

  const lan = scanText(text, (t) => (t.includes(LAN_PREFIX) ? `holds ${LAN_PREFIX}` : null));
  const plantLan = scanText([['plant.ts', `const host = 'http://${LAN_PREFIX}1.2:8188';`]], (t) => (t.includes(LAN_PREFIX) ? 'hit' : null));
  say(
    'TY03_NO_TRACKED_FILE_HOLDS_A_LAN_ADDRESS',
    lan.length === 0 && plantLan.length === 1,
    `${text.length} text file(s): ${lan.length === 0 ? 'no private-range address' : lan.join('; ')}; a planted one is found (${plantLan.length})`,
    "the GPU box a run used is the user's machine, not a default; a host comes from the environment or a flag",
  );

  const names = scanText(text, forbiddenNameIn);
  const plantName = scanText([['plant.md', `the ${FORBIDDEN_NAMES[0]} rig`]], forbiddenNameIn);
  const blockOnly = forbiddenNameIn(readFileSync(join(ROOT, 'selftest.ts'), 'utf8'));
  say(
    'TY04_NO_PRIVATE_CHARACTER_NAME_OUTSIDE_THE_MARKED_BLOCK',
    names.length === 0 && plantName.length === 1 && blockOnly === null && FORBIDDEN_NAMES.length > 0,
    `${FORBIDDEN_NAMES.length} name(s) over ${text.length} file(s): ${names.length === 0 ? 'none found' : names.join('; ')}; a planted one is found (${plantName.length})`,
    'the port is verified against a private corpus that never enters this tree; its names are the easiest part of it to leak',
  );

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { files: string[] };
  const absent = pkg.files.filter((f) => !existsSync(join(ROOT, f)));
  const plantFiles = [...pkg.files, 'tools/not-here.ts'].filter((f) => !existsSync(join(ROOT, f)));
  say(
    'TY05_EVERY_FILES_ENTRY_IN_PACKAGE_JSON_EXISTS',
    pkg.files.length > 0 && absent.length === 0 && plantFiles.length === 1,
    `${pkg.files.length} entr(ies) in files: ${absent.length === 0 ? 'all present' : `absent: ${absent.join(', ')}`}; a planted entry is reported (${plantFiles.length})`,
    'an entry whose file is gone drops out of the published package with no error; the smoke catches the other direction',
  );

  const pure = sources.filter(([f]) => f.startsWith('src/') && !f.startsWith('src/comfy/'));
  const impure = pure.map(([f, t]) => [f, impurityIn(codeOnly(f, t), t)] as const).filter(([, w]) => w !== null);
  const plantImpure = impurityIn(codeOnly('plant.ts', 'export const t = Date.now();'), '');
  const plantQuiet = impurityIn(codeOnly('plant.ts', '// Date.now() is refused here\nexport const t = "Math.random";\n'), '');
  say(
    'TY06_SRC_IS_PURE_OUTSIDE_SRC_COMFY',
    pure.length > 0 && impure.length === 0 && plantImpure !== null && plantQuiet === null,
    `${pure.length} file(s): ${impure.length === 0 ? 'no clock, randomness or network' : impure.map(([f, w]) => `${f} ${w}`).join('; ')}; a planted Date.now() is found, and the same words in a comment and a string are not`,
    'determinism is a contract: a stage that read the clock or the network could not promise the same bytes twice',
  );

  const importers = sources.filter(([, t]) => t.includes("'@rig-c/core/transform'")).map(([f]) => f);
  say(
    'TY07_ONLY_SRC_COORDS_IMPORTS_THE_Y_FLIP',
    importers.join(',') === 'src/coords.ts' && cropToSpineY(10, 100) === 90,
    `importers of @rig-c/core/transform: ${importers.join(', ') || 'none'}; cropToSpineY(10, 100) through the door = ${cropToSpineY(10, 100)}`,
    "rig-c forbids a second copy of its coordinate conversion; one door keeps every later stage on rigc's",
  );

  // TY1445 — issue #1445: no open-coded y flip (`height - y`, `stage.y + H - y`, `H - (y - stage.y)`) in src/ outside
  // src/coords.ts. Every binary `-` in src/**/*.ts (excluding src/coords.ts) whose left operand's rightmost `+` term
  // is a height term and whose right operand is not a numeric literal must either go through cropToSpineY or match one
  // of the named non-flip expression reasons below.
  const heightTerm1445 = /^(?:H|h|rigH|cropHeight|height|[A-Za-z_$][\w$.]*\.(?:H|h|height)|[A-Za-z_$][\w$.]*(?:Size|size|_size|canvas)\[1\])$/;
  const yFlipExemptions1445: ReadonlyArray<readonly [string, (expr: string, term: string, rhs: string) => boolean]> = [
    ['height-difference', (_expr, _term, rhs) => heightTerm1445.test(rhs)],
    ['border-inset-constant', (_expr, _term, rhs) => /^[A-Z][A-Z0-9_]+$/.test(rhs)],
    ['viewport-world-top-around-cropToSpineY', (expr) => /^vp\.y\s*\+\s*vp\.height\s*-\s*\(stage\.y\s*\+\s*cropToSpineY\(/.test(expr)],
    ['union-viewport-top-offset-check', (expr) => /^y\s*\+\s*height\s*-\s*stage\.y$/.test(expr)],
    ['neighbour-stride-loop-bound', (expr) => /^h\s*-\s*dy$/.test(expr)],
    ['still-split-lower-piece-height', (expr) => /^p\.h\s*-\s*r$/.test(expr)],
  ];
  const openCodedYFlipFaults1445 = (files: ReadonlyArray<readonly [string, string]>): { faults: string[]; exempted: string[] } => {
    const faults: string[] = [];
    const exempted: string[] = [];
    const unwrap1445 = (n: ts.Expression): ts.Expression => {
      while (ts.isParenthesizedExpression(n)) n = n.expression;
      return n;
    };
    const rightTerm1445 = (n: ts.Expression): ts.Expression => {
      const u = unwrap1445(n);
      if (ts.isBinaryExpression(u) && u.operatorToken.kind === ts.SyntaxKind.PlusToken) return rightTerm1445(u.right);
      return u;
    };
    for (const [f, content] of files) {
      if (!f.startsWith('src/') || !f.endsWith('.ts') || f === 'src/coords.ts') continue;
      const sf = ts.createSourceFile(f, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.MinusToken) {
          const term = rightTerm1445(node.left).getText(sf).trim();
          const rhs = unwrap1445(node.right).getText(sf).trim();
          if (heightTerm1445.test(term) && !/^\d+(?:\.\d+)?$/.test(rhs)) {
            const expr = node.getText(sf).replace(/\s+/g, ' ').trim();
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            const why = yFlipExemptions1445.find(([, fn]) => fn(expr, term, rhs))?.[0];
            if (why !== undefined) exempted.push(`${f}:${line} (${why})`);
            else faults.push(`${f}:${line} open-coded y flip \`${expr}\` (route through cropToSpineY in src/coords.ts)`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    return { faults, exempted };
  };
  const yFlipLive1445 = openCodedYFlipFaults1445(sources);
  const scratch1445 = temp('y-flip-1445');
  let yFlipPlant1445: { faults: string[]; exempted: string[] } = { faults: [], exempted: [] };
  try {
    mkdirSync(join(scratch1445, 'src'), { recursive: true });
    writeFileSync(join(scratch1445, 'src', 'coords.ts'), 'export function cropToSpineY(cropY: number, cropHeight: number): number {\n  return cropHeight - cropY;\n}\n');
    writeFileSync(
      join(scratch1445, 'src', 'plant.ts'),
      'export const row = (H: number, y: number, stageY: number): number => Math.floor(H - (y - stageY) - 0.5);\nexport const dy = (H: number, Y: number, stageY: number, y0: number): number => stageY + H - (Y + 0.5) - y0;\n',
    );
    const scratchFiles1445 = readdirSync(join(scratch1445, 'src'))
      .sort()
      .map((n) => [`src/${n}`, readFileSync(join(scratch1445, 'src', n), 'utf8')] as const);
    yFlipPlant1445 = openCodedYFlipFaults1445(scratchFiles1445);
  } finally {
    rmSync(scratch1445, { recursive: true, force: true });
  }
  const expectedPlant1445 =
    'src/plant.ts:1 open-coded y flip `H - (y - stageY)` (route through cropToSpineY in src/coords.ts) | ' +
    'src/plant.ts:2 open-coded y flip `stageY + H - (Y + 0.5)` (route through cropToSpineY in src/coords.ts)';
  say(
    'TY1445_NO_OPEN_CODED_Y_FLIP_IN_SRC_OUTSIDE_SRC_COORDS',
    yFlipLive1445.faults.length === 0 &&
      yFlipExemptions1445.every(([name]) => yFlipLive1445.exempted.some((e) => e.endsWith(`(${name})`))) &&
      yFlipPlant1445.faults.join(' | ') === expectedPlant1445,
    `${sources.filter(([f]) => f.startsWith('src/') && f !== 'src/coords.ts').length} src/ file(s) outside src/coords.ts: ${yFlipLive1445.faults.length === 0 ? 'no open-coded y flip' : yFlipLive1445.faults.join('; ')} (${yFlipLive1445.exempted.length} non-flip expression(s) across ${yFlipExemptions1445.length} named reason(s)); planted under scratch src/: ${yFlipPlant1445.faults.join(' | ') || 'MISSED'}`,
    'issue #1445: TY07 holds who imports @rig-c/core/transform, and this rule refuses an open-coded height - y flip in src/ outside src/coords.ts so every y conversion goes through cropToSpineY',
  );

  // TY39 — issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map. No deep @rig-c/core/... file path
  // remains in the tree, and every @rig-c/core/... specifier in .ts sources resolves through a named entry in
  // @rig-c/core's exports map. Deep paths are assembled in pieces here so this file is scanned like every other.
  const rigcPkg39Path = join(ROOT, 'node_modules', RIGC_PACKAGE, 'package.json');
  const rigcExports39 = existsSync(rigcPkg39Path)
    ? ((JSON.parse(readFileSync(rigcPkg39Path, 'utf8')) as { exports?: Record<string, string> }).exports ?? {})
    : {};
  const allowedRigc39 = new Set<string>([
    `${RIGC_PACKAGE}/package.json`,
    ...Object.keys(rigcExports39)
      .filter((k) => k.startsWith('./') && !k.includes('*'))
      .map((k) => `${RIGC_PACKAGE}/${k.slice(2)}`),
  ]);
  const deepRigcRe39 = new RegExp(`${RIGC_PACKAGE}\\/(?:(?:src|tools)\\/[^\\s'"\`)]+|[^\\s'"\`)]*\\.ts\\b)|rig-c\\/(?:src|tools)\\/[^\\s'"\`)]+`);
  const specRigcRe39 = new RegExp(`['"](\\@rig-c\\/core\\/[^'"]+)['"]`, 'g');
  const deepRigcPathFaults = (files: ReadonlyArray<readonly [string, string]>, allowed: ReadonlySet<string>): string[] => {
    const faults: string[] = [];
    for (const [f, content] of files) {
      if (f === 'CHANGELOG.md') continue;
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        const hit = deepRigcRe39.exec(line);
        if (hit !== null) {
          faults.push(`${f}:${idx + 1} names deep path ${hit[0]}`);
          return;
        }
        if (f.endsWith('.ts')) {
          for (const m of line.matchAll(specRigcRe39)) {
            if (!allowed.has(m[1])) faults.push(`${f}:${idx + 1} imports unexported ${m[1]}`);
          }
        }
      });
    }
    return faults;
  };
  const deepFaults39 = deepRigcPathFaults(text, allowedRigc39);
  const plantSrcDeep39 = `${RIGC_PACKAGE}/${['src', 'rig.ts'].join('/')}`;
  const plantToolsDeep39 = `${RIGC_PACKAGE}/${['tools', 'plate.ts'].join('/')}`;
  const plantCliDeep39 = `${RIGC_PACKAGE}/${['cli', 'ts'].join('.')}`;
  const plantUnexported39 = `${RIGC_PACKAGE}/unexported-entry`;
  const plants39 = [
    deepRigcPathFaults([['src/plant.ts', `import { parseRigSpec } from '${plantSrcDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['tools/plant.ts', `import { encodePng } from '${plantToolsDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['docs/plant.md', `Read \`${plantCliDeep39}\` directly.\n`]], allowedRigc39),
    deepRigcPathFaults([['src/plant.ts', `import { x } from '${plantUnexported39}';\n`]], allowedRigc39),
    deepRigcPathFaults(
      [
        ['CHANGELOG.md', `* moved off ${plantSrcDeep39}\n`],
        ['src/plant.ts', `import { parseRigSpec } from '${RIGC_PACKAGE}/rig';\n`],
      ],
      allowedRigc39,
    ),
  ];
  say(
    'TY39_NO_DEEP_RIG_C_CORE_FILE_PATHS_REMAIN_IN_THE_TREE',
    !('./*.ts' in rigcExports39) &&
      allowedRigc39.size > 1 &&
      deepFaults39.length === 0 &&
      plants39[0].join() === `src/plant.ts:1 names deep path ${plantSrcDeep39}` &&
      plants39[1].join() === `tools/plant.ts:1 names deep path ${plantToolsDeep39}` &&
      plants39[2].join() === `docs/plant.md:1 names deep path ${plantCliDeep39}` &&
      plants39[3].join() === `src/plant.ts:1 imports unexported ${plantUnexported39}` &&
      plants39[4].length === 0,
    `${text.length} text file(s) scanned against ${allowedRigc39.size - 1} named export(s) in ${RIGC_PACKAGE} ('./*.ts' present: ${'./*.ts' in rigcExports39}): ${deepFaults39.length === 0 ? 'no deep path or unexported specifier' : deepFaults39.join('; ')}; planted: ${plants39.slice(0, 4).map((p) => p.join(', ') || 'MISSED').join(' | ')}; changelog + named entry -> ${plants39[4].join(', ') || 'quiet'}`,
    'issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map, so every import and doc reference must use a named entry',
  );

  const remeshApi = 'src/remesh-api.ts';
  const remeshApiFaults = remeshApiExportFaults(remeshApi, sources.find(([path]) => path === remeshApi)?.[1]);
  const apiPlant = "export { applyMeshEditAct } from './impl.ts';\nexport type { ApplyMeshEditActInput, RemeshResult } from './impl.ts';\n";
  const apiControl = remeshApiExportFaults(remeshApi, apiPlant);
  const apiMissingFile = remeshApiExportFaults(remeshApi, undefined);
  const apiMissingType = remeshApiExportFaults(remeshApi, apiPlant.replace(', RemeshResult', ''));
  const apiWrongKind = remeshApiExportFaults(remeshApi, apiPlant.replace('export {', 'export type {'));
  const apiExtra = remeshApiExportFaults(remeshApi, apiPlant + 'export const implementationDetail = 1;\n');
  const apiWildcard = remeshApiExportFaults(remeshApi, apiPlant + "export * from './impl.ts';\n");
  say(
    'TY41_REMESH_API_SOURCE_EXISTS_AND_EXPORTS_EXACTLY_THE_PROMISED_NAMES',
    remeshApiFaults.length === 0 && apiControl.length === 0 &&
      apiMissingFile.join() === `${remeshApi}: source file missing` &&
      apiMissingType.join() === `${remeshApi}: missing export RemeshResult` &&
      apiWrongKind.join() === `${remeshApi}: applyMeshEditAct is type-only; expected runtime` &&
      apiExtra.join() === `${remeshApi}: unexpected export implementationDetail` &&
      apiWildcard.join() === `${remeshApi}: unexpected export *`,
    `entry: ${remeshApiFaults.join('; ') || 'all promised names present'}; plants: ${[apiMissingFile, apiMissingType, apiWrongKind, apiExtra, apiWildcard].map((faults) => faults.join('; ') || 'MISSED').join(' | ')}`,
    'issue #1159: hold the stable Bun source entry to its documented function and types, and refuse extra or wildcard exports',
  );

  const declareCall = /(^|[^.\w$])declare\s*\(/;
  const declared = text.filter(([f]) => f.endsWith('.ts')).filter(([f, t]) => declareCall.test(codeOnly(f, t))).map(([f]) => f);
  const plantDeclare = declareCall.test(codeOnly('plant.ts', 'const declare = (n: string) => n;\ndeclare("x");\n'));
  say(
    'TY08_NO_CALL_TO_A_FUNCTION_NAMED_DECLARE',
    declared.length === 0 && plantDeclare,
    `${declared.length === 0 ? 'no declare(...) call in any .ts file' : declared.join(', ')}; a planted one is found`,
    'measured while writing the config loader: Bun strips a statement `declare(...)` as a TypeScript ambient declaration while tsc accepts it as a call, so the call vanished at run time with typecheck and lint green, and no bone was ever registered',
  );

  // Issue #279: no Math.hypot on any path that writes: Bun 1.4.2 rounds its last bit one way on macOS and another on
  // Linux (#276 measured it on bit-identical vertices), so every length is src/length.ts's edgeLength, which is
  // correctly rounded everywhere. The scan reads code only (comments and strings stripped), so the doc comments
  // that name the function stay, and it catches the identifier in any form a call could take — Math.hypot(...),
  // const { hypot } = Math, a local alias.
  const hypotWord = /\bhypot\b/;
  const hypotScanned = sources.filter(([f]) => f === 'cli.ts' || f.startsWith('src/'));
  const hypotFound = hypotScanned.filter(([f, t]) => hypotWord.test(codeOnly(f, t))).map(([f]) => f);
  const hypotPlants = ['export const d = Math.hypot(3, 4);\n', 'const { hypot } = Math;\nexport const d = hypot(3, 4);\n'].map((t) => hypotWord.test(codeOnly('plant.ts', t)));
  const hypotQuiet = hypotWord.test(codeOnly('plant.ts', '// Math.hypot rounds per platform\nexport const why = "Math.hypot";\n'));
  say(
    'TY15_NO_MATH_HYPOT_UNDER_SRC_OR_IN_CLI_TS',
    hypotScanned.length > 0 && hypotScanned.some(([f]) => f === 'cli.ts') && hypotFound.length === 0 && hypotPlants.every((x) => x) && !hypotQuiet && edgeLength(34.26716181006313, 0.5713103861783111) === 34.27192399143071,
    `${hypotScanned.length} file(s) (src/ and cli.ts): ${hypotFound.length === 0 ? 'no hypot in code' : `hypot in ${hypotFound.join(', ')}`}; planted Math.hypot(3, 4) and a destructured hypot ${hypotPlants.map((x) => (x ? 'found' : 'MISSED')).join(', ')}; the word in a comment and a string ${hypotQuiet ? 'FLAGGED' : 'not flagged'}; edgeLength on #276's edge ${edgeLength(34.26716181006313, 0.5713103861783111)}`,
    "issue #279: Math.hypot's last bit differs between Bun on macOS and on Linux, which split one check.json between two CI machines on bit-identical geometry (#276); a written byte may not depend on the platform, so the one length is sqrt(dx*dx + dy*dy) and the call is refused by name",
  );

  const { guideSources, guideText, rowLine } = treeGuideCase(text, say);

  const sourceSection817 = sourceBeforeScissors(guideText);
  const remedyNames817 = ['SEETHROUGH_ARM_RUN_MERGED', 'SEETHROUGH_HEAD_RUN_HOLLOW', 'CHECK_SEAM_WITHIN_BAR', 'CHECK_SEAM_OVER_RANGE', 'SEAM_OVER_MOTION', 'CHECK_SEAM_OVER_MOTION'];
  const configRemedies817 = ['assemble.patches', 'assemble.cuts'];
  const configLinked817 = (g: string): boolean => configRemedies817.every(name => (g.split('\n').find(l => l.startsWith('| `' + name + '` |')) ?? '').includes('[Source before scissors](#source-before-scissors)'));
  const remediesLinked817 = (g: string): boolean => remedyNames817.every(name => (g.split('\n').find(l => l.includes(`<a id="${name}"></a>`)) ?? '').includes('[Source before scissors](#source-before-scissors)'));
  say('TY817_SOURCE_BEFORE_SCISSORS_AND_LAST_WRITER_REMEDIES',
    sourceSection817.includes('Scissors are for structure, never for repair') && sourceSection817.includes('last stage that changed a value wins') &&
    Object.keys(AW817).every(name => sourceSection817.includes('`' + name + '`')) && remediesLinked817(guideText) && configLinked817(guideText) &&
    !remediesLinked817(guideText.replace(rowLine('CHECK_SEAM_WITHIN_BAR'), rowLine('CHECK_SEAM_WITHIN_BAR').replace('[Source before scissors](#source-before-scissors)', 'unlinked'))),
    `${remedyNames817.length} changed refusal/WARN remedies and ${configRemedies817.length} config rows link the source ladder; all automatic stage names are documented; planted missing link is rejected`,
    'issue #817: source-first repair guidance; separate value and structural ownership axes, with raw equality first and only actual value changes replacing lineage');

  // TY17 — issue #343: every FAIL line the source prints ends with the guide's pointer, written by one function.
  const bare17 = pointerless(guideSources);
  const plants17 = [
    pointerless([['src/plant.ts', 'export const f = (m: string): string => `  FAIL  PLANTED_RULE: ${m}`;\n']]),
    pointerless([['src/plant.ts', "export const f = (m: string): string => `  FAIL  PLANTED_RULE: ${m}${guidePointer('PLANTED_RULE')}`;\n"]]),
    pointerless([['src/plant.ts', "export const f = (): string => '  FAIL  PLANTED_RULE: x';\n"]]),
  ];
  say(
    'TY17_EVERY_FAIL_LINE_THE_SOURCE_PRINTS_ENDS_WITH_THE_GUIDE_POINTER',
    bare17.length === 0 && plants17[0].join() === 'src/plant.ts:1' && plants17[1].length === 0 && plants17[2].join() === 'src/plant.ts:1' && printedFailLine({ code: 'X_Y', object: 'o', detail: 'd' }) === '  FAIL  X_Y: o — d (see rig-parts guide X_Y)',
    `${bare17.length === 0 ? `no FAIL line head in runtime sources outside failLine or a template ending guidePointer(…)` : `without the pointer: ${bare17.join(', ')}`}; planted: a template -> ${plants17[0].join(', ') || 'not found'}, the same ending guidePointer -> ${plants17[1].join(', ') || 'not flagged'}, a plain string -> ${plants17[2].join(', ') || 'not found'}; failLine writes "${printedFailLine({ code: 'X_Y', object: 'o', detail: 'd' })}"`,
    "issue #343: the pointer is the line's way to its row, in the form rig-c shares word for word; one function writes it, and a FAIL line written by hand elsewhere would be the one line without it",
  );

  // TY18 — issue #375: every sentence in the documents that says which proposal sections to copy into the config names
  // exactly the sections the proposal can write, read off src/propose.ts (whose type refuses a Proposal key the list
  // lacks), so a new section cannot go missing from one copy of the instruction while the others name it.
  const sections18 = [...PROPOSAL_CONFIG_SECTIONS];
  const drift18 = pasteListFaults(text, sections18);
  const sites18 = text.filter(([f]) => f.endsWith('.md') && f !== 'CHANGELOG.md').flatMap(([f, t]) => pasteSites(t).map((s) => `${f}:${s.line}`));
  const readmeText = text.find(([f]) => f === 'README.md')?.[1] ?? '';
  const readmeSite = pasteSites(readmeText)[0];
  const readmeLine = readmeSite === undefined ? '' : readmeText.split('\n')[readmeSite.line - 1];
  const withDoc = (f: string, edit: (t: string) => string): Array<readonly [string, string]> => text.map(([g, t]) => [g, g === f ? edit(t) : t] as const);
  const plants18 = [
    pasteListFaults(withDoc('README.md', (t) => t.replace(readmeLine, OLD_README_PASTE_LINE)), sections18),
    pasteListFaults(withDoc('skills/rig-parts/SKILL.md', (t) => t.replace(/\bcopy `bones`/, 'take `bones`')), sections18),
    pasteListFaults([...text, ['examples/plant/README.md', 'Copy `motion`, `bones`, `meshes`, `regions`, `limbs`, `constraints`, `turn`, `motion_seams` and `proposed_rig_scale` into the config.\n']], sections18),
    pasteListFaults([...text, ['examples/plant/README.md', 'Paste `bones`, `meshes`, `regions`, `limbs`, `motion`, `constraints`, `turn`, `motion_seams`, `proposed_rig_scale` and `notes` into the config.\n']], sections18),
    pasteListFaults([...text.filter(([f]) => f !== 'CHANGELOG.md'), ['CHANGELOG.md', `${OLD_README_PASTE_LINE}\n`], ['examples/plant/README.md', 'paste `plan` and `extend_below_crop` into `config.assemble`\n']], sections18),
  ];
  const plantsHit18 =
    plants18[0].length === 1 && new RegExp(`^README\\.md:${readmeSite?.line ?? -1} copies bones, meshes, regions, motion; .* \\(missing limbs, constraints, turn, motion_seams, proposed_rig_scale\\)$`).test(plants18[0][0]) &&
    plants18[1].join() === 'skills/rig-parts/SKILL.md holds no sentence saying which proposal sections to copy into the config' &&
    plants18[2].length === 1 && plants18[2][0].startsWith('examples/plant/README.md:1 copies motion, bones,') && plants18[2][0].endsWith('(another order)') &&
    plants18[3].length === 1 && plants18[3][0].endsWith('(not a section: notes)') && !plants18[3][0].includes('(missing') &&
    plants18[4].length === 0;
  say(
    'TY18_EVERY_PASTE_SENTENCE_NAMES_EVERY_SECTION_THE_PROPOSAL_WRITES',
    sites18.length >= PASTE_DOCS.length && drift18.length === 0 && plantsHit18,
    `${drift18.length === 0 ? `${sites18.length} sentence(s) (${sites18.join(', ')}) each name ${sections18.join(', ')}, PROPOSAL_CONFIG_SECTIONS in src/propose.ts` : drift18.join('; ')}` +
      `; planted: the README's old line -> ${plants18[0].join('; ') || 'not found'} | the skill's sentence gone -> ${plants18[1].join('; ') || 'not found'} | another order -> ${plants18[2].join('; ') || 'not found'} | notes named -> ${plants18[3].join('; ') || 'not found'} | the old line in CHANGELOG.md and the plan's paste sentence -> ${plants18[4].join('; ') || 'not flagged'}`,
    "issue #375: the README's paste step named four sections after --keypoints began drafting limbs (#349), and a config without them is refused at the next step; the list is read off the proposal's type, so every copy of the instruction is held to it rather than kept by hand",
  );

  // TY19 — issue #397: every README under examples/ that names expected/rig.json says it is the flat form, so a reader
  // who diffs a build's rig/rig.json against it is told why the chain links differ before concluding the build is broken.
  const flat19 = flatFormFaults(text);
  const demoReadme19 = 'examples/demo/README.md';
  const plants19 = [
    flatFormFaults([...text, ['examples/plant/README.md', '`expected/` holds `parts.json` and `expected/rig.json`, the build as written.\n']]).faults,
    flatFormFaults([...text, ['examples/plant/README.md', '`expected/rig.json` is the\nflat form: every bone unturned.\n']]).faults,
    flatFormFaults(withDoc(demoReadme19, (t) => t.replaceAll(FLAT_FORM_PHRASE, '`expected/rig.json` is the reference form'))).faults,
    flatFormFaults([...text, ['README.md', 'Diff your build against `expected/rig.json`.\n']]).faults,
  ];
  const plantsHit19 =
    plants19[0].join() === `examples/plant/README.md names expected/rig.json and never says "${FLAT_FORM_PHRASE}"` &&
    plants19[1].length === 0 &&
    plants19[2].join() === `${demoReadme19} names expected/rig.json and never says "${FLAT_FORM_PHRASE}"` &&
    plants19[3].length === 0;
  say(
    'TY19_EVERY_EXAMPLE_README_NAMING_EXPECTED_RIG_JSON_SAYS_IT_IS_THE_FLAT_FORM',
    flat19.named.length > 0 && flat19.faults.length === 0 && plantsHit19,
    `${flat19.faults.length === 0 ? `${flat19.named.length} README(s) under examples/ name expected/rig.json (${flat19.named.join(', ')}), each saying "${FLAT_FORM_PHRASE}"` : flat19.faults.join('; ')}` +
      `; planted: a README naming it without the phrase -> ${plants19[0].join('; ') || 'not found'} | the phrase wrapped across a line -> ${plants19[1].join('; ') || 'not flagged'} | the phrase gone from the demo README -> ${plants19[2].join('; ') || 'not found'} | the root README naming it -> ${plants19[3].join('; ') || 'not flagged'}`,
    "issue #397: expected/rig.json is flattenRig of the built rig, every bone unturned, and a build's rig/rig.json carries rotation and length on its chain links; a reader who built wind at 1.21.0 and diffed the two read thousands of differing lines as a broken package, where flattenRig of that build matched exactly",
  );

  // TY20 — issue #627 (from CK560, issue #568): every ANIMATIONS_DO_NOT_FOLD head line tracked Markdown quotes is the
  // line foldsLines, the console's formatter, prints for its own figures. CK560 holds that reader to the printed line;
  // the quotes are the tree's, so they are read here. Planted: AUTHORING's line from before #568 ("its 2 physics
  // constraint(s) left out", the wording before #363) in place of the current one.
  const docs20 = text.filter(([f]) => f.endsWith('.md'));
  const held20 = foldDocLineFaults(docs20);
  const current20 = OLD_FOLD_DOC_LINE.replace('its 2 physics constraint(s) left out', 'with its 2 physics constraint(s) on and off');
  const authoring20 = docs20.find(([f]) => f === 'docs/AUTHORING.md')?.[1] ?? '';
  const plantOld20 = foldDocLineFaults(withDoc('docs/AUTHORING.md', (t) => t.replace(current20, OLD_FOLD_DOC_LINE)));
  say(
    'TY20_EVERY_FOLD_LINE_TRACKED_MARKDOWN_QUOTES_IS_THE_LINE_THE_CONSOLE_PRINTS',
    docs20.length > 0 &&
      held20.read > 0 &&
      held20.faults.length === 0 &&
      authoring20.includes(current20) &&
      plantOld20.read === held20.read &&
      plantOld20.faults.length === 1 &&
      plantOld20.faults[0].startsWith('docs/AUTHORING.md:') &&
      plantOld20.faults[0].includes('"its 2 physics constraint(s) left out"'),
    `${held20.read} quoted ${FOLD_LINE} line(s) over ${docs20.length} tracked Markdown file(s), ${held20.faults.length === 0 ? "every one the console's" : held20.faults.join('; ')}; planted, AUTHORING's pre-#568 line -> ${plantOld20.faults.join('; ') || 'not caught'}`,
    "issue #568: an examinee read \"physics constraint(s) left out\" as the fold bar's and concluded it was silent where cloth folds, so every quoted line is rebuilt by the console's own formatter; issue #627: CK560 read these files from the check suite, whose result then moved with the working tree, and the tree suite is the one that reads the tree",
  );

  // Issue #640: the live guide/example files are tree inputs; check's readers use generated fixtures only.
  const file21 = 'docs/AUTHORING.md', guide21 = text.find(([file]) => file === file21)?.[1] ?? '';
  const held21 = seamDocFaults(file21, guide21), bullet21 = seamDocBullet(guide21);
  const bar21 = `at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}`;
  const old21 = `at most ${SEAM_PX_BAR} pixels over ${SEAM_PX_LEVEL}`;
  const staleText21 = guide21.replace(bullet21.text, bullet21.text.replace(bar21, old21));
  const stale21 = seamDocFaults(file21, staleText21);
  const line21 = staleText21.split('\n').findIndex((line) => line.includes(old21)) + 1;
  const recipe21 = feetRecipeFaults(file21, guide21), firstRecipe21 = feetRecipeBlocks(guide21)[0] ?? '';
  const recipeAt21 = guide21.indexOf(firstRecipe21, guide21.indexOf(FEET_HEADING));
  const parent21 = recipeJsonField(firstRecipe21, 'bones[3].parent');
  const lineRecipe21 = guide21.slice(0, recipeAt21 + (parent21?.from ?? 0)).split('\n').length;
  const staleRecipeText21 = parent21 === null ? guide21 : guide21.slice(0, recipeAt21 + parent21.from) + JSON.stringify('leg_r1') + guide21.slice(recipeAt21 + parent21.to);
  const staleRecipe21 = feetRecipeFaults(file21, staleRecipeText21);
  const missingRecipe21 = feetRecipeFaults(file21, guide21.replace(FEET_HEADING, '### Removed recipe'));
  const invalidRecipe21 = feetRecipeFaults(file21, guide21.replace(firstRecipe21, '{'));
  say(
    'TY21_AUTHORING_SEAM_AND_PLANTED_FEET_RECIPE_MATCH_THE_GENERATED_CHECK_INPUTS',
    guide21.length > 0 && held21.length === 0 && stale21.length === 1 && line21 > 0 && stale21[0].startsWith(`${file21}:${line21} `) &&
      recipe21.length === 0 && firstRecipe21.length > 0 && parent21 !== null &&
      staleRecipe21.length === 1 && staleRecipe21[0].startsWith(`${file21}:${lineRecipe21} `) && staleRecipe21[0].includes('bones[3].parent') &&
      missingRecipe21.length === 1 && invalidRecipe21.length === 1 && invalidRecipe21[0].includes('is not JSON'),
    `guide faults ${held21.join('; ') || 'none'}; planted pre-#202 seam line -> ${stale21.join('; ') || 'not caught'}; recipe faults ${recipe21.join('; ') || 'none'}; stale parent -> ${staleRecipe21.join('; ') || 'not caught'}; missing/invalid recipe ${missingRecipe21.join('; ')} / ${invalidRecipe21.join('; ')}`,
    'issue #640: live AUTHORING assertions from CK100 and CK108 belong to tree; CK99/CK108 keep generated reader/help controls, and stale tracked lines are refused by file:line. The guide\'s three parsed planted-feet payloads equal the structured fixtures CK540-544 build, including their planted invalid parent, without reading docs from check',
  );

  const envDoc = seamWorldDocFaults(file21, guide21);
  const docPlants: Array<[string, string, string]> = [
    ['default', 'Default: wind [1, 0], gravity [0, 1]', 'Default: wind [0, 0], gravity [0, 1]'],
    ['null', 'environment(null) returns to Default', 'environment(null) returns to Still'],
    ['missing environment', '**Physics seam environments**', '**Removed contract**'],
    ['raw hits', 'Per-frame hits are not embedded in check.json', 'Per-frame hits are embedded in check.json'],
    ['raw directory', 'seam_motion/still', '_seam_motion/still'],
    ['custom schedule', 'The original reading and any custom `--environment` schedule keep their existing meaning', 'The reference worlds replace the custom environment'],
    ['nonphysics bytes', 'Adding reference worlds to a nonphysics reading stays byte-identical', 'Every new root declaration stays byte-identical'],
    ['availability', 'no band is SKIP, never a measured zero', 'no band is a measured zero'],
    ['root exception', 'issue #686 separately adds body-root declarations and their active-reading bar', 'there is no active-reading exception'],
    ['missing roots', '**Body-root seam identity**', '**Removed root contract**'],
    ['root identity', 'exactly one segment0 part', 'the nearest limb part'],
    ['root setup predicate', '`banded > 0`', '`banded >= 0`'],
    ['all root contacts', 'all matching drawings', 'only the first matching drawing'],
    ['zero setup bands', 'eligible candidates all return valid setup banded 0', 'zero setup bands are a measured PASS'],
    ['zero root metadata', 'unmeasuredRoots', 'discardedRoots'],
    ['root fail precedence', 'measured FAIL takes precedence over SKIP', 'SKIP masks a measured FAIL'],
    ['partial root coverage', 'measured PASS plus any unmeasured root stays SKIP', 'any measured PASS completes the root bar'],
    ['root floor', 'px > round(max(box width, box height) / cell)', 'px >= round(max(box width, box height) / cell)'],
    ['active root gate', 'active rendered environment fails `CHECK_SEAM_OVER_MOTION`', 'active rendered environment only reports a warning'],
    ['root exit', 'overall PASS false and exits 1', 'overall PASS true and exits 0'],
    ['legacy warnings', 'Existing internal-joint and explicit-only pairs remain warnings: their PASS, exit status and bar count are unchanged', 'Existing internal-joint and explicit-only pairs also fail'],
    ['reference gate', 'reference worlds remain informational', 'reference worlds also gate'],
    ['root availability', 'absence is not a zero or a PASS', 'absence is a zero and a PASS'],
    ['root metric mode', 'metric mode is `gap-open+under-ghost`', 'metric mode is `gap-only`'],
    ['open partition', 'stock partitions', 'whole-box exemption'],
    ['owner capability', 'resolved draw order', 'slot-name guess'],
    ['under owner', "pair's UNDER-owned drawing", "pair's OVER-owned drawing"],
  ];
  const docResults = docPlants.map(([name, from, to]) => ({ name, replaced: guide21.includes(from), faults: seamWorldDocFaults(file21, guide21.replace(from, to)) }));
  say('TY23_PHYSICS_SEAM_GUIDE_HOLDS_DEFAULT_STILL_NULL_AND_AVAILABILITY',
    envDoc.length === 0 && docResults.every(result => result.replaced && result.faults.length === 1),
    JSON.stringify({ normal: envDoc.length === 0 ? 'green' : envDoc, plants: docResults }),
    'issue #591 default/still/null, raw directories, nonphysics bytes, custom schedules and availability stay held; issue #686 permits only the active body-root bar while legacy warnings and reference worlds keep their policy.');

  const files22 = ['reference-demo', 'reference-sample', 'scarf'].map((key) => `examples/${key}/expected/check.json`);
  const records22 = files22.map((file) => [file, text.find(([path]) => path === file)?.[1] ?? ''] as const);
  const held22 = records22.flatMap(([file, record]) => seamExampleFaults(file, record));
  const [file22, record22] = records22[0];
  const stale22 = seamExampleFaults(file22, record22.replace('"seam_frame_scale"', '"seam_frame_scale_before"'));
  const line22 = record22.split('\n').findIndex((line) => line.includes('"seam_frame_scale"')) + 1;
  say(
    'TY22_TRACKED_EXAMPLE_SEAM_VERDICTS_KEEP_BOTH_PIXEL_BARS_AND_THE_SCALE_FIELD',
    records22.every(([, record]) => record.length > 0) && held22.length === 0 && line22 > 0 && stale22.length === 1 && stale22[0].startsWith(`${file22}:${line22} `),
    `${records22.length} expected check records: ${held22.join('; ') || 'all green with scale and key order'}; planted stale scale-field line -> ${stale22.join('; ') || 'not caught'}`,
    'issue #640: the tracked records from CK107 belong to tree; CK106 keeps the generated record positive/negative, and each stale input is refused by its actual file:line',
  );

  const examples1372 = ['demo', 'reference-demo', 'reference-sample', 'scarf', 'wind'].map(key => {
    const fig = readJsonFile(join(ROOT, 'examples', key, 'expected', 'check.json'));
    const faults = checkOutcomeFaults(fig);
    if (fig === null) return { key, faults };
    const legacy = checkLegacyProjection(fig);
    const legacyStatuses = checkStatuses(legacy as unknown as CheckFigures);
    const withVersion = checkStatuses(fig as unknown as CheckFigures);
    if (JSON.stringify(withVersion) !== JSON.stringify(legacyStatuses) ||
        JSON.stringify(barsNotMet(fig)) !== JSON.stringify(barsNotMet(legacy)) ||
        JSON.stringify(requirementsNotPass(fig)) !== JSON.stringify(requirementsNotPass(legacy))) faults.push('legacy reader drift');
    if (fig.PASS !== true || failedCheckBars(fig).length !== 0) faults.push('expected green report');
    for (const id of Object.keys(CHECK_SKIP_REASONS) as CheckBarId[]) {
      const status = legacyStatuses[id];
      if (id !== MOTION_SEAM_LINE && (status === 'PASS' || status === 'FAIL') && !checkBarIs(fig, id, status)) faults.push(`${id}: legacy verdict differs`);
    }
    const seamMatches = key === 'wind' ? checkBarIs(fig, MOTION_SEAM_LINE, 'PASS') : checkBarIs(fig, MOTION_SEAM_LINE, 'no-root-gate');
    if (!seamMatches) faults.push('motion-seam gate outcome');
    return { key, faults };
  });
  const demo1372 = readJsonFile(join(ROOT, 'examples', 'demo', 'expected', 'check.json'));
  const missingIds1372 = (Object.keys(CHECK_SKIP_REASONS) as CheckBarId[]).filter(id => {
    const outcomes = { ...checkBarOutcomes(demo1372) };
    delete outcomes[id];
    return checkOutcomeFaults({ ...demo1372, bar_outcomes: outcomes }).includes(`${id}: missing outcome`);
  });
  const stability1378 = text.find(([file]) => file === STABILITY_DOC)?.[1] ?? '';
  const checkSection1378 = stability1378.slice(stability1378.indexOf('### Check report (`rig-parts-check/1`)'), stability1378.indexOf('### Run stamp (`run.json`, spec `rig-run/1`)'));
  const holdsStability1378 = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return flat.includes('starts with `spec: "rig-parts-check/1"`, `bar_outcomes`, and `build: { "model_sha256": "<64 lowercase hex>" }`') &&
      flat.includes('primary `check/build/skeleton.model.json` the check read (auxiliary `_loop`, `_still` and `_behind_seams_turn` builds are not hashed)') &&
      flat.includes("The model file carries paths relative to the rig's images, so the same rig checked into another folder records another hash; the key identifies a build output, not rig content.") &&
      flat.includes('The check only records; a consumer holding the report and the build can detect a report that does not belong to it by hashing the model file.');
  };
  const missingBuild1378 = demo1372 !== null && checkOutcomeFaults(Object.fromEntries(Object.entries(demo1372).filter(([k]) => k !== 'build'))).includes('version or top-level order');
  const badSha1378 = demo1372 !== null && checkOutcomeFaults({ ...demo1372, build: { model_sha256: '00' } }).includes('build.model_sha256');
  say('TY1372_FIVE_TRACKED_CHECK_REPORTS_KEEP_THE_VERSIONED_OUTCOMES_AND_LEGACY_VIEWS',
    examples1372.every(({ faults }) => faults.length === 0) && missingIds1372.length === Object.keys(CHECK_SKIP_REASONS).length && missingBuild1378 && badSha1378 &&
      holdsStability1378(checkSection1378) && !holdsStability1378(checkSection1378.replace('model_sha256', 'model_sha')),
    JSON.stringify({ examples: examples1372, omittedBarMutantsCaught: missingIds1372.length, missingBuild1378, badSha1378, stability: holdsStability1378(checkSection1378) }),
    'All five tracked reports satisfy the closed outcome and build.model_sha256 contract. Dropping each id or build is caught. The existing readers return the same views with the additive fields present.');

  // TY27 — issue #753 item 1: AUTHORING §4 step 8 and SKILL.md step 6 write the full propose --from-config invocation
  // with --parts, --source and --out, never eliding required flags with `… --from-config`.
  const skill24 = text.find(([file]) => file === 'skills/rig-parts/SKILL.md')?.[1] ?? '';
  const step8Start = guide21.indexOf('\n8. Correct, then ');
  const step8Block = step8Start < 0 ? '' : guide21.slice(step8Start, guide21.indexOf('\n9. ', step8Start));
  const fullFromConfig = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return !/propose\s+…\s+--from-config/.test(flat) && /rig-parts propose\s+--parts\s+\S+\s+--source\s+\S+\s+--out\s+\S+\s+--from-config\s+config\.json/.test(flat);
  };
  const plantElided = '8. Correct, then `rig-parts propose … --from-config config.json` to redraw the';
  say(
    'TY27_STEP_8_AND_SKILL_WRITE_THE_FULL_PROPOSE_FROM_CONFIG_INVOCATION_WITH_OUT',
    fullFromConfig(step8Block) && fullFromConfig(skill24) && !fullFromConfig(plantElided),
    `AUTHORING §4 step 8 full invocation: ${fullFromConfig(step8Block) ? 'yes' : 'NO'}; SKILL.md full invocation: ${fullFromConfig(skill24) ? 'yes' : 'NO'}; planted pre-#753 elided line -> ${fullFromConfig(plantElided) ? 'PASSES' : 'caught'}`,
    'issue #753: step 8 elided required flags as `rig-parts propose … --from-config config.json`, and an examinee running it literally hit `FAIL USAGE: propose needs --out <dir>`',
  );

  // TY28 — issue #759: AUTHORING §4 (--write-config) and §6 (PROPOSE_WRITE_CONFIG_FRESH) state both --write-config
  // destination rules side by side with their cited tree sections; the README loop and AUTHORING command reference/step 8 list the
  // accepted and refused flags of `propose --from-config`.
  const readme28 = text.find(([file]) => file === 'README.md')?.[1] ?? '';
  const wcStart = guide21.indexOf('**Saving proposed config fields (`--write-config`, issue #356).**');
  const wcBlock = wcStart < 0 ? '' : guide21.slice(wcStart, guide21.indexOf('\n## 5. ', wcStart));
  const freshRow = guide21.split('\n').find((l) => l.includes('<a id="PROPOSE_WRITE_CONFIG_FRESH"></a>')) ?? '';
  const holdingWriteConfigDoc = (wc: string, row: string): boolean => {
    const flatWc = wc.replace(/\s+/g, ' ');
    const flatRow = row.replace(/\s+/g, ' ');
    return (
      flatWc.includes('two destination rules') &&
      flatWc.includes('in place on an existing regular config') &&
      flatWc.includes('must name `--config` itself') &&
      flatWc.includes('§4, *What each step requires of the config*') &&
      flatWc.includes('§4 step 6') &&
      flatWc.includes('`propose --cloth <input.json> --write-config <out.json>` writes to a new file (`PROPOSE_WRITE_CONFIG_FRESH`') &&
      flatWc.includes('§3, *The config written*') &&
      flatRow.includes('unlike `assemble --propose-plan` and `propose` without `--cloth`, which update an existing `--config` in place; §4, *Saving proposed config fields*')
    );
  };
  const loopStart28 = readme28.indexOf('## The loop, for an agent');
  const loopEnd28 = loopStart28 < 0 ? -1 : readme28.indexOf('\n```', readme28.indexOf('```sh\n', loopStart28) + 6);
  const loopBlock28 = loopStart28 < 0 || loopEnd28 < 0 ? '' : readme28.slice(loopStart28, loopEnd28);
  const cmdRow28 = guide21.split('\n').find((l) => l.startsWith('| `propose ') && l.includes('--from-config')) ?? '';
  const acceptedFlags28 = ['--parts', '--source', '--out', '--from-config', '--keypoints', '--person'];
  const refusedFlags28 = ['--full', '--head', '--cloth', '--write-config', '--wrist-snap', '--grid-rule', '--only-missing', '--compare'];
  const holdingFromConfigDoc = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return acceptedFlags28.every((f) => flat.includes(f)) && refusedFlags28.every((f) => flat.includes(f));
  };
  const plantPre759Wc = wcBlock.replace(/\s+/g, ' ').replaceAll('two destination rules', 'different modes');
  const plantPre759Loop = '#    -> LINT lines; exit 1 while any remain';
  say(
    'TY28_AUTHORING_WRITE_CONFIG_RULES_AND_README_FROM_CONFIG_FLAGS_HOLD_THE_PARSER_FACTS',
    holdingWriteConfigDoc(wcBlock, freshRow) &&
      holdingFromConfigDoc(loopBlock28) &&
      holdingFromConfigDoc(cmdRow28) &&
      holdingFromConfigDoc(step8Block) &&
      !holdingWriteConfigDoc(plantPre759Wc, freshRow) &&
      !holdingFromConfigDoc(plantPre759Loop) &&
      !holdingFromConfigDoc(cmdRow28.replace('--person', '')),
    `AUTHORING --write-config + PROPOSE_WRITE_CONFIG_FRESH hold both rules and cited sections: ${holdingWriteConfigDoc(wcBlock, freshRow) ? 'yes' : 'NO'}; README loop + AUTHORING Commands row + step 8 list 6 accepted and 8 refused --from-config flags: ${holdingFromConfigDoc(loopBlock28) && holdingFromConfigDoc(cmdRow28) && holdingFromConfigDoc(step8Block) ? 'yes' : 'NO'}; planted pre-#759 --write-config block -> ${holdingWriteConfigDoc(plantPre759Wc, freshRow) ? 'PASSES' : 'caught'}; planted pre-#759 README loop line -> ${holdingFromConfigDoc(plantPre759Loop) ? 'PASSES' : 'caught'}; planted moved command row without --person -> ${holdingFromConfigDoc(cmdRow28.replace('--person', '')) ? 'PASSES' : 'caught'}`,
    'issue #759: the two --write-config destination rules (in-place existing config vs fresh file for --cloth) and the accepted flags of propose --from-config are stated at each doc and refusal site',
  );

  runReadmePolicyChecks(readme28, (name, ok, detail) => say(name, ok, detail, 'issue #873: README scope is enforced by the same check as CI, including planted failures'));

  // TY29 — issue #769: AUTHORING states the cloth recipe's count units (explicit back-hair chains per emitted side,
  // front-hair chains per qualifying hanging strand vs the fringe's two-link columns, omitted back-hair chains derived
  // from visible hair masses rather than a universal default of 1 or 2, and the fixture example not recommending two
  // trees on a one-mass side) and points mesh-stats / soft-region readers at mesh_report.json's per-region report.
  const clothRecipeStart29 = guide21.indexOf('### Recipe: cloth and hair that answer the world');
  const clothRecipeBlock29 = clothRecipeStart29 < 0 ? '' : guide21.slice(clothRecipeStart29, guide21.indexOf('\n**A keyed sibling left behind', clothRecipeStart29));
  const contourReportStart29 = guide21.indexOf("**What it reports.** `mesh_report.json`'s row for a contour mesh");
  const contourReportBlock29 = contourReportStart29 < 0 ? '' : guide21.slice(contourReportStart29, guide21.indexOf('\n**Refusals**', contourReportStart29));
  const softRegionStart29 = guide21.indexOf('**Choose region spacing against the triangle budget.**');
  const softRegionBlock29 = softRegionStart29 < 0 ? '' : guide21.slice(softRegionStart29, guide21.indexOf('\nA bounded calibration', softRegionStart29));
  const meshStatsStart29 = guide21.indexOf('### Counting the triangles before a build (`mesh-stats`, issue #566)');
  const meshStatsBlock29 = meshStatsStart29 < 0 ? '' : guide21.slice(meshStatsStart29, guide21.indexOf('\n### For artists:', meshStatsStart29));
  const holdingClothUnitsDoc29 = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return (
      flat.includes('not a recommendation to declare two trees on a one-mass side') &&
      flat.includes('an explicit `chains: N` is passed to **each emitted side of the eye axis**') &&
      flat.includes('not a combined total across both sides') &&
      flat.includes("the recipe's `chains`, `links` and `split` are applied separately to each qualifying hanging strand and do not replace the fringe's fixed three two-link columns") &&
      flat.includes("applied **separately to each qualifying hanging strand** and does not replace the fringe's fixed two-link columns") &&
      flat.includes('**not** a universal default of 1 or 2 trees for every painting')
    );
  };
  const holdingMeshStatsRegionDoc29 = (ms: string, sr: string, cr: string): boolean => {
    const flatMs = ms.replace(/\s+/g, ' ');
    const flatSr = sr.replace(/\s+/g, ' ');
    const flatCr = cr.replace(/\s+/g, ' ');
    return (
      flatMs.includes('projects its `meshReport` via `meshStatsRows` to `{part, mode, vertices, triangles}` and the total (`meshStatsLines`)') &&
      flatMs.includes('writes no `mesh_report.json` or skeleton data and runs no `rigc` or `check`') &&
      flatMs.includes('it takes `--config` and `--parts` alone (no `--candidate`, `--regions`, `--report`') &&
      flatMs.includes('regions: [{ name, bone, reached, whole }, ...]') &&
      flatMs.includes('nonzero region contribution, `g > 0`, and `whole` counts vertices where `g >= 1`') &&
      flatMs.includes('see §3, *A contour mesh*, *What it reports*') &&
      flatMs.includes(
        "Neither `mesh-stats`'s dry totals nor `mesh_report.json`'s static `regions[].{reached, whole}` setup-weight counts are a rendered `> 0.5 px` counterfactual-motion count or a claim that the config passed the compiler, coverage, motion or visual `check` gates",
      ) &&
      flatSr.includes('see *A contour mesh*, *What it reports*, above, which `mesh-stats` does not print') &&
      flatCr.includes('regions: [{ name, bone, reached, whole }, ...]') &&
      flatCr.includes('where `g >= 1`') &&
      flatCr.includes('static setup-weight vertex counts, not a rendered frame-to-frame or `> 0.5 px` counterfactual-motion count')
    );
  };
  const plantPre769Cloth = clothRecipeBlock29.replaceAll('an explicit `chains: N` is passed to **each emitted side of the eye axis**', 'chains are across the piece');
  const plantPre769MeshStats =
    '(`demo` as tracked, nine lattices.) The package holds no triangle budget: a budget is the consumer\'s, and the command prints no line against one. One line per mesh, in parts.json\'s order, the row order of `mesh_report.json`; the mode is `lattice` for a `grid` entry, `contour`, `auto` or `influence`.';
  const plantPre769SoftRegion = "Read the part's `mesh_report.json` row first, and use `mesh-stats` for the candidate rather than waiting for a rendered build.";
  const plantPre769ContourReport = 'and, per region, the vertices its bone reaches (`g > 0`) and holds alone (`g = 1`).';
  say(
    'TY29_AUTHORING_CLOTH_COUNT_UNITS_AND_MESH_STATS_REGION_REPORT_POINTER_HOLD_THE_CODE_FACTS',
    holdingClothUnitsDoc29(clothRecipeBlock29) &&
      holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, contourReportBlock29) &&
      !holdingClothUnitsDoc29(plantPre769Cloth) &&
      !holdingMeshStatsRegionDoc29(plantPre769MeshStats, softRegionBlock29, contourReportBlock29) &&
      !holdingMeshStatsRegionDoc29(meshStatsBlock29, plantPre769SoftRegion, contourReportBlock29) &&
      !holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, plantPre769ContourReport),
    `AUTHORING cloth recipe count units: ${holdingClothUnitsDoc29(clothRecipeBlock29) ? 'yes' : 'NO'}; mesh-stats + soft-region + contour report cross-references: ${holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, contourReportBlock29) ? 'yes' : 'NO'}; planted pre-#769 cloth block -> ${holdingClothUnitsDoc29(plantPre769Cloth) ? 'PASSES' : 'caught'}; planted pre-#769 mesh-stats / soft-region / contour-report lines -> ${holdingMeshStatsRegionDoc29(plantPre769MeshStats, softRegionBlock29, contourReportBlock29) || holdingMeshStatsRegionDoc29(meshStatsBlock29, plantPre769SoftRegion, contourReportBlock29) || holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, plantPre769ContourReport) ? 'PASSES' : 'caught'}`,
    'issue #769: the cloth recipe states its count units at the where/trees rows (back-hair chains per emitted side, front-hair chains per qualifying hanging strand vs the fringe, omitted back-hair chains derived from visible masses), and mesh-stats / soft-region docs point to mesh_report.json\'s regions[].{name, bone, reached, whole} static setup-weight counts',
  );

  const self = readFileSync(join(ROOT, 'selftest.ts'), 'utf8');
  const from = self.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : self.indexOf(SUMMARY_END, from);
  const region = from < 0 || to < 0 ? null : self.slice(from + SUMMARY_START.length, to);
  const typed = region === null ? null : typedFigures(region);
  const hopped = region === null ? null : summaryOnlyConstants(self, from, to);
  const plantTyped = typedFigures("console.log(`green — ${n('a')} controls, + 4 static controls`);");
  const plantDerived = typedFigures("console.log(`green — ${n('a')} controls, + ${n('b')} static controls`);");
  const miniature = `const SIX = 6;\nconst USED = 2;\nexport const w = USED + 1;\n${SUMMARY_START}\nconsole.log(SIX, USED);\n${SUMMARY_END}\n`;
  const plantHop = summaryOnlyConstants(miniature, miniature.indexOf(SUMMARY_START), miniature.indexOf(SUMMARY_END));
  say(
    'TY09_EVERY_FIGURE_IN_THE_SUMMARY_IS_COUNTED_NOT_WRITTEN',
    typed !== null && typed.length === 0 && hopped !== null && hopped.length === 0 && plantTyped.length === 1 && plantDerived.length === 0 && plantHop.join(',') === 'SIX',
    region === null
      ? 'the summary region was not found between its markers, so there is nothing to scan and no clean scan to report'
      : `the summary's literal text holds ${typed?.length ?? 0} digit(s)${typed !== null && typed.length > 0 ? `: ${typed.join(' | ')}` : ''} and ${hopped?.length ?? 0} constant(s) only it reads; a planted "+ 4" is found (${plantTyped.length}), the interpolated one is not (${plantDerived.length}), and a constant read only by a miniature summary is named (${plantHop.join(', ')})`,
    'a hand-written figure never goes red — it goes stale; the summary may state only what the run counted',
  );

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

  // TY13 — docs/STABILITY.md's command table, held to the commands cli.ts dispatches and the flags it spells.
  const cliText = readFileSync(join(ROOT, 'cli.ts'), 'utf8');
  const stabilityText = existsSync(join(ROOT, STABILITY_DOC)) ? readFileSync(join(ROOT, STABILITY_DOC), 'utf8') : '';
  const surface = cliSurface(cliText);
  const drift13 = commandDrift(cliText, stabilityText);
  const docCommands = stableBlock(stabilityText, 'commands');
  const rowOf = (cmd: string): string => (docCommands ?? '').split('\n').find((l) => l.startsWith(`| \`${cmd}\``)) ?? '';
  const plants13 = [
    commandDrift(cliText, stabilityText.replace(`${rowOf('inputs')}\n`, '')),
    commandDrift(cliText, stabilityText.replace('| (none) |', '| `serve` | `--port` |\n| (none) |')),
    commandDrift(cliText.replace("  if (command === 'compose') return cmdCompose(rest);", "  if (command === 'compose') return cmdCompose(rest);\n  if (command === 'serve') return cmdServe(['--port']);"), stabilityText),
    commandDrift(cliText, stabilityText.replace('| `rig` | `--config`', '| rig | `--config`')),
    commandDrift(cliText, stabilityText.replace('<!-- /stable:commands -->', '')),
    commandDrift(cliText, stabilityText.replace(rowOf('sheet'), rowOf('sheet').replace('`--source`, ', ''))),
    commandDrift(cliText, stabilityText.replace(rowOf('inputs'), rowOf('inputs').replace('`--out`', '`--out`, `--palette`'))),
    commandDrift(cliText, stabilityText.replace(rowOf('comfy'), rowOf('comfy').replace('`--host`, ', ''))),
    commandDrift(cliText.replace('const TAKES = {', 'const OTHER_TAKES = {'), stabilityText),
    commandDrift(cliText.replace("layers: { valued:", "layers: { unknown:"), stabilityText),
    commandDrift(cliText, stabilityText.replace(rowOf('layers'), rowOf('layers').replace('`--full`, ', ''))),
  ];
  const plantsHit13 =
    plants13[0].includes('command inputs is in cli.ts and not in the table') &&
    plants13[1].join() === 'command serve is in the table and not in cli.ts,flag --port is in the table and not in cli.ts' &&
    plants13[2].join() === 'command serve is in cli.ts and not in the table,flag --port is in cli.ts and not in the table' &&
    plants13[3].some((p) => p.startsWith('a row the reader cannot read:')) &&
    plants13[4].join() === `${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->` &&
    plants13[5].includes('command sheet accepts --source and its row does not list it') &&
    plants13[6].includes('command inputs lists --palette and does not accept it') &&
    plants13[7].includes('command comfy paint accepts --host and its row does not list it') &&
    plants13[8].includes('cli.ts holds no readable TAKES table') &&
    plants13[9].some(p => p.startsWith('a TAKES row the reader cannot read:')) &&
    plants13[10].includes('command layers accepts --full and its row does not list it');
  say(
    'TY13_THE_STABILITY_COMMAND_TABLE_IS_THE_COMMANDS_CLI_TS_DISPATCHES_AND_THE_FLAGS_IT_SPELLS',
    surface.commands.length > 0 && surface.flags.length > 0 && drift13.length === 0 && plantsHit13,
    `${STABILITY_DOC}: ${drift13.length === 0 ? `the table names the ${surface.commands.length} command(s) cli.ts dispatches (${surface.commands.join(', ')}) and the ${surface.flags.length} flag(s) it spells` : drift13.join('; ')}` +
      `; planted: a row dropped -> ${plants13[0].join('; ') || 'not found'} | a row cli.ts lacks -> ${plants13[1].join('; ') || 'not found'} | a command and flag only cli.ts has -> ${plants13[2].join('; ') || 'not found'} | a command cell not in backticks -> ${plants13[3].join('; ') || 'not found'} | the closing marker gone -> ${plants13[4].join('; ') || 'not found'}` +
      `; per-command plants: sheet --source dropped -> ${plants13[5].join('; ') || 'not found'} | inputs --palette added -> ${plants13[6].join('; ') || 'not found'} | comfy paint --host dropped -> ${plants13[7].join('; ') || 'not found'} | TAKES marker gone -> ${plants13[8].join('; ') || 'not found'} | unread TAKES row -> ${plants13[9].join('; ') || 'not found'} | layers --full dropped -> ${plants13[10].join('; ') || 'not found'}`,
    "issue #126 item 7: the stability statement is a promise about the CLI, so it is read off the CLI and held to it in both directions — a command or flag the page omits is a surface nobody promised, and one it names that cli.ts does not is a promise the package cannot keep. Command flag unions are also held to the parser's TAKES rows, with comfy subcommands separate; mode combinations remain the CLI's and the cli suite reads them from the help",
  );

  // TY40 — issue #919: skills/rig-parts/SKILL.md is a router whose commands, flags and links are held to cli.ts and the
  // tracked/shipped docs on disk, with prose ("rig-parts is") ignored without an exception table.
  const skillAudit40 = skillRouterFaults('skills/rig-parts/SKILL.md', skill24, cliText, text, pkg.files);
  const skillPlants40 = [
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts noncommand --out work\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts assemble --no-such-flag\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts compare --left a --right b --seam silhouette\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nSee [dead](https://github.com/rig-c/parts/blob/main/docs/AUTHORING.md#no-such-heading) and [gone](https://github.com/rig-c/parts/blob/main/docs/NOWHERE.md).\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nrig-parts is a router and nothing more.\n`, cliText, text, pkg.files).faults,
  ];
  const plantsHit40 =
    skillPlants40[0].length === 1 && skillPlants40[0][0].includes('spells `rig-parts noncommand`') &&
    skillPlants40[1].length === 2 && skillPlants40[1][0].includes('spells `--no-such-flag` on `rig-parts assemble`') &&
    skillPlants40[2].length === 1 && skillPlants40[2][0].includes('spells `--seam` on `rig-parts compare`') &&
    skillPlants40[3].length === 2 && skillPlants40[3][0].includes('has no heading or anchor `#no-such-heading`') && skillPlants40[3][1].includes('links `docs/NOWHERE.md`') &&
    skillPlants40[4].length === 0;
  say(
    'TY40_THE_SKILL_ROUTER_HOLDS_EVERY_COMMAND_FLAG_AND_LINK_TO_THE_TREE',
    skillAudit40.commands > 0 && skillAudit40.flags > 0 && skillAudit40.links > 0 && skillAudit40.faults.length === 0 && plantsHit40,
    `skills/rig-parts/SKILL.md: ${skillAudit40.commands} command mention(s), ${skillAudit40.flags} flag mention(s), ${skillAudit40.links} link(s) — ${skillAudit40.faults.length === 0 ? 'all resolve against cli.ts and shipped docs' : skillAudit40.faults.join('; ')}` +
      `; planted: unknown command -> ${skillPlants40[0].join('; ') || 'MISSED'} | unknown flag -> ${skillPlants40[1].join('; ') || 'MISSED'} | wrong-command flag -> ${skillPlants40[2].join('; ') || 'MISSED'} | dead anchor and file -> ${skillPlants40[3].join('; ') || 'MISSED'} | prose "rig-parts is" -> ${skillPlants40[4].join('; ') || 'quiet'}`,
    'issue #919: every rig-parts command, --flag and guide link in skills/rig-parts/SKILL.md is held to cli.ts and the tracked/shipped docs on disk',
  );

  // TY14 — docs/STABILITY.md's config field list, held to the names the loader's object checks spell.
  const loaderText = readFileSync(join(ROOT, 'src', 'config.ts'), 'utf8');
  const loader = loaderFieldNames(loaderText);
  const drift14 = fieldDrift(loaderText, stabilityText);
  const plants14 = [
    fieldDrift(loaderText, stabilityText.replace('- **meshes.&lt;part&gt;.auto.motion.residual** — required: `maxResidual`\n', '')),
    fieldDrift(loaderText, stabilityText.replace('optional: `minAngle`', 'optional: `minAngle`, `maxEdgeRatio`')),
    fieldDrift(loaderText.replace("['maxResidual'], []", "['maxResidual'], ['tension']"), stabilityText),
    fieldDrift(loaderText.replace("c.object(`${at}.budget`, o.budget, ['maxCandidates'], [])", 'c.object(`${at}.budget`, o.budget, BUDGET_KEYS, [])'), stabilityText),
    fieldDrift(loaderText, stabilityText.replace('<!-- /stable:config -->', 'a sentence the list reader cannot read\n<!-- /stable:config -->')),
  ];
  const plantsHit14 =
    plants14[0].join() === 'field maxResidual is in the loader and not in the list' &&
    plants14[1].join() === 'field maxEdgeRatio is in the list and not in the loader' &&
    plants14[2].join() === 'field tension is in the loader and not in the list' &&
    plants14[3].some((p) => p.includes('BUDGET_KEYS')) &&
    plants14[4].join() === 'a line of the list the reader cannot read: a sentence the list reader cannot read';
  say(
    'TY14_THE_STABILITY_CONFIG_LIST_IS_THE_FIELDS_THE_LOADER_SPELLS',
    loader.names.length > 0 && loader.unread.length === 0 && drift14.length === 0 && plantsHit14,
    `${STABILITY_DOC}: ${drift14.length === 0 ? `the list names the ${loader.names.length} field(s) the ${loader.calls} object check(s) in src/config.ts spell` : drift14.join('; ')}` +
      `; planted: the residual line dropped -> ${plants14[0].join('; ') || 'not found'} | a field the loader lacks -> ${plants14[1].join('; ') || 'not found'} | a field only the loader has -> ${plants14[2].join('; ') || 'not found'} | a key list named by a constant the reader does not resolve -> ${plants14[3].join('; ') || 'not found'} | a stray line in the list -> ${plants14[4].join('; ') || 'not found'}`,
    "issue #126 item 7: the config contract is the loader's, so the page's field names are read off it in both directions; a key list the reader cannot resolve is named rather than skipped, so a new object check cannot pass this unread. It holds the names, not their nesting or which are required: the config suite holds those, refusal by refusal",
  );

  // TY1672 — issue #1672: checkSeeThrough's required/optional split agrees with docs/STABILITY.md and docs/AUTHORING.md §3/§4.
  {
    const seeThroughDocFaults = (cfgSrc: string, stabDoc: string, authDoc: string): string[] => {
      const faults: string[] = [];
      const m = /function checkSeeThrough\([\s\S]*?c\.object\('config\.seethrough',\s*v,\s*\[([^\]]*)\],\s*\[([^\]]*)\]\)/.exec(cfgSrc);
      if (m === null) return ['src/config.ts checkSeeThrough c.object call cannot be read'];
      const req = quotedNames(m[1]).sort();
      const opt = quotedNames(m[2]).sort();
      const stabLine = (stableBlock(stabDoc, 'config') ?? '').split('\n').find((l) => l.startsWith('- **seethrough** — '));
      if (stabLine === undefined) faults.push('docs/STABILITY.md stable:config has no seethrough line');
      else {
        const [reqHalf = '', optHalf = ''] = stabLine.split('; optional:');
        const stabReq = [...reqHalf.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((x) => x[1]).sort();
        const stabOpt = [...optHalf.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((x) => x[1]).sort();
        if (stabReq.join(',') !== req.join(',')) faults.push(`STABILITY seethrough required [${stabReq.join(', ')}] != loader [${req.join(', ')}]`);
        if (stabOpt.join(',') !== opt.join(',')) faults.push(`STABILITY seethrough optional [${stabOpt.join(', ')}] != loader [${opt.join(', ')}]`);
      }
      const row3 = authDoc.split('\n').find((l) => l.startsWith('| `seethrough.steps`, `.seed`, `.offload` |')) ?? '';
      if (!row3.includes('comfy seethrough') || !row3.includes('optional')) {
        faults.push('AUTHORING §3 seethrough.steps/.seed/.offload row does not state optional and comfy seethrough');
      }
      const sec4Start = authDoc.indexOf('## 4. The command order');
      const artistsStart = authDoc.indexOf('### For artists: your own layered file');
      const loopStart = authDoc.indexOf('### The correction loop');
      const tableZone = sec4Start >= 0 && artistsStart > sec4Start ? authDoc.slice(sec4Start, artistsStart) : '';
      const artistsZone = artistsStart >= 0 && loopStart > artistsStart ? authDoc.slice(artistsStart, loopStart) : '';
      if (!tableZone.includes('`seethrough: { "resolution": N }`')) {
        faults.push('AUTHORING §4 requirements section does not state `seethrough: { "resolution": N }`');
      }
      if (!artistsZone.includes('`seethrough: { "resolution": N }`')) {
        faults.push('AUTHORING §4 For artists section does not state `seethrough: { "resolution": N }`');
      }
      return faults;
    };
    const live1672 = seeThroughDocFaults(loaderText, stabilityText, guideText);
    const plantLoader1672 = seeThroughDocFaults(
      loaderText.replace("['resolution'], ['steps',", "['resolution', 'steps'], ["),
      stabilityText,
      guideText,
    );
    const plantStab1672 = seeThroughDocFaults(
      loaderText,
      stabilityText.replace('required: `resolution`; optional: `steps`, ', 'required: `resolution`, `steps`; optional: '),
      guideText,
    );
    const plantAuth1672 = seeThroughDocFaults(
      loaderText,
      stabilityText,
      guideText.replaceAll('`seethrough: { "resolution": N }`', '`seethrough`'),
    );
    say(
      'TY1672_SEETHROUGH_OPTIONAL_RUN_SETTINGS_HOLD_ACROSS_LOADER_STABILITY_AND_AUTHORING',
      live1672.length === 0 &&
        plantLoader1672.length === 2 &&
        plantStab1672.length === 2 &&
        plantAuth1672.length === 2,
      `live faults: ${live1672.join('; ') || 'none'}; planted loader steps required -> ${plantLoader1672.join(' | ')}; planted STABILITY steps required -> ${plantStab1672.join(' | ')}; planted AUTHORING §4 without resolution-only block -> ${plantAuth1672.join(' | ')}`,
      'issue #1672: checkSeeThrough, STABILITY.md and AUTHORING.md §3/§4 agree that only resolution is required in config.seethrough while steps, seed and offload are optional for comfy seethrough',
    );
  }
  runAliasControls(say);
  runRepublishControls(say);
  runPushProvenanceControls(say);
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

// ---------------------------------------------------------------------------
// the aliases: one gated tree, published under every name (AL01–AL09)
// ---------------------------------------------------------------------------

interface AliasStep {
  name?: string;
  if?: string;
  run?: string;
}

/**
 * What is wrong with how `release.yml` publishes and confirms the aliases, and with how RELEASING.md says to confirm
 * them, as one sentence per fault; empty when each name in `ALIASES` is packed by exactly one step, after a gated
 * `npm publish` in the same job and under the same condition, which publishes the path it printed, and every
 * `bun run smoke` call confirms every alias. rig-c's `CUR122`, ported, and widened to two aliases (#222).
 */
function aliasWorkflowFaults(yml: string, doc: string, packageName: string): string[] {
  const faults: string[] = [];
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const lines = (step: AliasStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
  const packers: Array<{ job: string; at: number; step: AliasStep }> = [];
  const publishers: Array<{ job: string; at: number; step: AliasStep }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      if (lines(step).some((line) => line.includes('scripts/alias_tarball.ts pack'))) packers.push({ job, at, step });
      if (lines(step).some((line) => /^npm publish(\s|$)/.test(line))) publishers.push({ job, at, step });
    });
  }
  const packed: string[] = [];
  for (const packer of packers) {
    const packLine = lines(packer.step).find((line) => line.includes('scripts/alias_tarball.ts pack')) ?? '';
    const named = /--name\s+"?([^"\s]+)"?/.exec(packLine)?.[1] ?? null;
    if (named === null || !ALIASES.includes(named)) faults.push(`release.yml: an alias is packed as ${JSON.stringify(named)}, and scripts/alias_tarball.ts names the aliases ${ALIASES.join(', ')}`);
    else packed.push(named);
    const variable = /^([A-Za-z_][A-Za-z_\d]*)="\$\(bun scripts\/alias_tarball\.ts pack\b/.exec(packLine)?.[1] ?? null;
    const publishesIt = variable !== null && lines(packer.step).some((line) => line.startsWith(`npm publish "$${variable}"`));
    if (!publishesIt) faults.push('release.yml: the step that packs the alias does not `npm publish` the path it printed, so what is published is not what was compared');
    const gated = publishers.filter((p) => p.job === packer.job && p.at < packer.at);
    if (gated.length === 0) faults.push(`release.yml: no \`npm publish\` from the checkout runs before the alias in job "${packer.job}", so the alias goes out ahead of — or without — the gated publish`);
    else if (gated.some((p) => p.step.if !== packer.step.if)) {
      faults.push(`release.yml: the alias step "${packer.step.name ?? '(unnamed)'}" runs under ${JSON.stringify(packer.step.if ?? null)} and the gated publish under ${JSON.stringify(gated[0].step.if ?? null)}, so one can run where the other does not`);
    }
  }
  for (const alias of ALIASES) {
    const steps = packed.filter((name) => name === alias).length;
    if (steps !== 1) faults.push(`release.yml: ${steps} step(s) pack the alias ${alias} with scripts/alias_tarball.ts, where one does`);
  }
  const smokeCalls: Array<{ job: string; at: number; step: AliasStep; call: string }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      for (const call of lines(step).filter((line) => line.startsWith('bun run smoke'))) smokeCalls.push({ job, at, step, call });
    });
  }
  const firstGated = publishers.find((p) => p.job === 'publish' && !lines(p.step).some((l) => l.includes('scripts/alias_tarball.ts pack')));
  const prePublishGates = smokeCalls.filter((c) => !c.call.includes('--source registry'));
  const registryConfirmations = smokeCalls.filter((c) => c.call.includes('--source registry'));
  if (prePublishGates.length !== 1) {
    faults.push(`release.yml: ${prePublishGates.length} pre-publish \`bun run smoke\` gate step(s) without \`--source registry\`, where 1 (\`bun run smoke -- --case clean\` before \`Publish to npm\`) is required`);
  } else {
    const pre = prePublishGates[0];
    if (pre.job !== 'publish' || pre.call !== 'bun run smoke -- --case clean' || firstGated === undefined || pre.at >= firstGated.at || pre.step.if !== firstGated.step.if) {
      faults.push(`release.yml: the pre-publish smoke gate \`${pre.call}\` in job "${pre.job}" at step ${pre.at + 1} must be \`bun run smoke -- --case clean\` before "Publish to npm" in job "publish" under the same condition`);
    }
  }
  if (registryConfirmations.length === 0) faults.push('release.yml calls no `bun run smoke -- --source registry`, so nothing confirms any name');
  for (const { call } of registryConfirmations) {
    const argv = call.split(/\s+/);
    const given = argv.flatMap((word, i) => (word === '--alias' ? [argv[i + 1] ?? '(nothing)'] : []));
    if ([...given].sort().join() !== [...ALIASES].sort().join()) {
      faults.push(`release.yml: \`${call}\` confirms ${given.length === 0 ? 'no alias' : `the alias(es) ${given.join(', ')}`}, and the aliases published are ${ALIASES.join(', ')}`);
    }
  }
  for (const name of [packageName, ...ALIASES]) {
    if (!doc.includes(`npm view ${name} version`)) faults.push(`RELEASING.md carries no \`npm view ${name} version\`, so the cut's own confirmation of that name is stated nowhere`);
  }
  faults.push(...releaseGraphFaults(wf as ReleaseWorkflow));
  return faults;
}

/** The one clause that picks a publish's dist-tag: `rc` exactly when the version in package.json holds a hyphen. */
const PRERELEASE_TAG_CASE = `case "$(node -p "require('./package.json').version")" in *-*) tag="--tag rc";; esac`;

/**
 * What is wrong with how `release.yml` keeps a prerelease off `latest`, one sentence per fault; empty when there are
 * two `npm publish` steps or more and each one sets `tag=""`, then runs `PRERELEASE_TAG_CASE`, then publishes with
 * `$tag` as its last word and no other `--tag`. A stable version then passes no tag, as before the clause existed.
 */
function prereleaseTagFaults(yml: string): string[] {
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  let publishes = 0;
  for (const body of Object.values(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      const lines = (step.run ?? '').split('\n').map((line) => line.trim());
      const at = lines.findIndex((line) => /^npm publish(\s|$)/.test(line));
      if (at === -1) continue;
      publishes++;
      const name = step.name ?? '(unnamed step)';
      const reset = lines.indexOf('tag=""');
      const clause = lines.indexOf(PRERELEASE_TAG_CASE);
      if (clause === -1 || clause > at) faults.push(`release.yml "${name}": no \`${PRERELEASE_TAG_CASE}\` before its \`npm publish\`, so a prerelease would go out on latest`);
      else if (reset === -1 || reset > clause) faults.push(`release.yml "${name}": \`tag=""\` is not set before the clause, so a stable version's tag is not empty`);
      const words = lines[at].split(/\s+/);
      if (words[words.length - 1] !== '$tag') faults.push(`release.yml "${name}": \`${lines[at]}\` does not end with $tag, so the clause's tag never reaches npm`);
      if (words.includes('--tag')) faults.push(`release.yml "${name}": \`${lines[at]}\` names a --tag of its own, so the tag does not follow the version`);
    }
  }
  if (publishes < 1 + ALIASES.length) faults.push(`release.yml: ${publishes} \`npm publish\` step(s), where the gated publish and the ${ALIASES.length} aliases are ${1 + ALIASES.length}`);
  return faults;
}

/** One file's bytes inside a tarball, read with tar rather than with the comparison under test. */
function tarMember(tgz: string, path: string): Buffer | null {
  const r = spawnSync('tar', ['-xzOf', `./${basename(tgz)}`, path], { cwd: dirname(tgz), maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** The regular files a tarball lists, by `tar -tzf`, independent of the comparison's own directory walk. */
function tarFileCount(tgz: string): number {
  const r = spawnSync('tar', ['-tzf', `./${basename(tgz)}`], { cwd: dirname(tgz), encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '' && !l.endsWith('/')).length : -1;
}

/** A copy of `tgz` repacked after `edit` ran on its extraction (`<dir>/package/...`), written into `out`. */
function editedTarball(tgz: string, out: string, edit: (pkgDir: string) => void): string {
  const dir = mkdtempSync(join(out, 'edit-'));
  const fd = fs.openSync(tgz, process.platform === 'win32' ? 'r' : fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`tar -xzf ${tgz} could not read its archive: archive is not a regular file`);
    const unpacked = spawnSync('tar', ['-xzf', '-'], { cwd: dir, stdio: [fd, 'pipe', 'pipe'] });
    if (unpacked.status !== 0) throw new Error(`tar -xzf ${tgz} exited ${unpacked.status}`);
  } finally {
    fs.closeSync(fd);
  }
  edit(join(dir, 'package'));
  return packInto(join(dir, 'package'), mkdtempSync(join(out, 'packed-')));
}

function runAliasControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;

  // AL01 — release.yml publishes each alias it confirms, after the gate, from the tarball it compared.
  const [firstAlias, lastAlias] = [ALIASES[0], ALIASES[ALIASES.length - 1]];
  const confirmed = ALIASES.map((name) => ` --alias ${name}`).join('');
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = aliasWorkflowFaults(yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasStepAt = yml.indexOf('      - name: Publish the alias');
  const aliasStep = aliasStepAt === -1 ? '' : yml.slice(aliasStepAt, yml.indexOf('\n\n', aliasStepAt) + 2);
  const preGateAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const preGateStep = preGateAt === -1 ? '' : yml.slice(preGateAt, yml.indexOf('\n\n', preGateAt) + 2);
  const gatedStep = '      - name: Publish to npm\n';
  const condition = "    if: ${{ needs.target.outputs.publish == 'true' }}\n";
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; quiet?: boolean }> = [
    { what: `the release run stops confirming ${lastAlias}`, yml: edit(yml, `"$version" --wait 15 --case clean${confirmed}`, `"$version" --wait 15 --case clean${confirmed.replace(` --alias ${lastAlias}`, '')}`) },
    { what: `the re-run stops confirming ${firstAlias}`, yml: edit(yml, `"$VERSION" --wait 15 --case clean${confirmed}`, `"$VERSION" --wait 15 --case clean${confirmed.replace(` --alias ${firstAlias}`, '')}`) },
    { what: `${lastAlias} is packed under another name`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${lastAlias}-other `) },
    { what: `${firstAlias} is packed twice and ${lastAlias} not at all`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${firstAlias} `) },
    { what: 'the alias step is dropped', yml: aliasStep === '' ? null : edit(yml, aliasStep, '') },
    { what: 'the alias is published ahead of the gated publish', yml: aliasStep === '' ? null : edit(yml.replace(aliasStep, ''), gatedStep, `${aliasStep}${gatedStep}`) },
    { what: 'the alias step publishes the checkout instead of the tarball', yml: edit(yml, 'npm publish "$alias_tgz" --provenance', 'npm publish --provenance') },
    { what: 'the publish job loses the release condition', yml: edit(yml, condition, '') },
    { what: 'the pre-publish smoke gate step is dropped', yml: preGateStep === '' ? null : edit(yml, preGateStep, '') },
    { what: 'the pre-publish smoke gate is moved after Publish to npm', yml: preGateStep === '' ? null : edit(yml.replace(preGateStep, ''), aliasStep, `${preGateStep}${aliasStep}`) },
    { what: `RELEASING.md stops confirming ${firstAlias}`, yml, doc: edit(doc, `npm view ${firstAlias} version`, `npm view ${firstAlias} dist-tags`) },
    { what: 'an alias step is renamed', yml: edit(yml, `name: Publish the alias ${lastAlias}`, 'name: Another name'), quiet: true },
  ];
  const probes: string[] = [];
  const cases: string[] = [];
  for (const plant of plants) {
    const plantedDoc = plant.doc === undefined ? doc : plant.doc;
    if (plant.yml === null || plantedDoc === null) {
      probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
      continue;
    }
    const raised = aliasWorkflowFaults(plant.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    if (plant.quiet === true) {
      if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
      cases.push(`${plant.what} -> quiet`);
      continue;
    }
    if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
    cases.push(`${plant.what} -> ${raised.length}: ${raised[0]?.slice(0, 160) ?? 'no fault'}`);
  }
  say(
    'AL01_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS',
    standing.length === 0 && probes.length === 0,
    `${standing.length === 0 ? `release.yml packs each of ${ALIASES.join(' and ')} — the names scripts/alias_tarball.ts holds — in a step of its own after the gated \`npm publish\` in the same job, under the same condition, and publishes the tarball it printed; every \`bun run smoke\` call confirms both; RELEASING.md carries \`npm view\` for ${[packageName, ...ALIASES].join(', ')}` : standing.join('; ')}` +
      `${probes.length === 0 ? '' : `; ${probes.join('; ')}`} — over ${plants.length} plant(s): ${cases.join('; ')}`,
    "an alias named in three places drifts in the one nobody reads, and an alias published ahead of the gate or from another tree than the one compared is the same files only by luck (rig-c's CUR122, rigc#1258); with two aliases (#222), one dropped from a step or a confirmation is the same drift",
  );

  // AL02–AL05 read tarballs packed from this tree into a temporary directory; the checkout is held untouched.
  const work = temp('alias');
  const rootBefore = readdirSync(ROOT).sort().join('\n');
  const manifestBefore = readFileSync(join(ROOT, 'package.json'));
  // The control a refusal from the script is reported under, so a pack that cannot be made is a named FAIL, not a crash.
  let pending = 'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED';
  try {
    const primary = packInto(ROOT, join(work, 'package'));
    const listed = tarFileCount(primary);
    // Every alias packed from the package tarball, as the release steps do; the first also straight from the tree.
    const packs = ALIASES.map((name) => {
      const pack = packAlias(name, join(work, `alias-${name}`), primary);
      const manifest = tarMember(pack.tgz, ALIAS_MANIFEST);
      return { name, pack, declared: manifest === null ? null : (JSON.parse(manifest.toString('utf8')) as { name?: string }).name };
    });
    const made = packs[0].pack;
    const reread = packAlias(ALIASES[0], join(work, 'alias-from-tree'));
    const untouched = readdirSync(ROOT).sort().join('\n') === rootBefore && readFileSync(join(ROOT, 'package.json')).equals(manifestBefore);
    say(
      'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED',
      packs.every(
        ({ name, pack, declared }) =>
          pack.comparison.faults.length === 0 && pack.comparison.name === packageName && pack.comparison.alias === name && declared === name && pack.comparison.files === listed,
      ) &&
        reread.comparison.faults.length === 0 &&
        listed > 0 &&
        reread.comparison.files === listed &&
        untouched,
      `${packageName} packed from this tree and repacked as ${packs
        .map(({ declared, pack }) => `${declared ?? '(no manifest)'}: ${pack.comparison.faults.length === 0 ? `no difference but the name line over ${pack.comparison.files} file(s)` : pack.comparison.faults.join('; ')}`)
        .join(' | ')}; \`tar -tzf\` lists ${listed}; ` +
        `${ALIASES[0]} packed again from the tree with no --tarball: ${reread.comparison.faults.length === 0 ? `${reread.comparison.files} file(s), no difference` : reread.comparison.faults.join('; ')}; the checkout's entries and package.json ${untouched ? 'unchanged' : 'CHANGED'}`,
      "the positive control the planted ones below stand beside: the alias is this tree's own pack with one line changed, and making it writes nothing where the gate and the confirmation read",
    );

    pending = 'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET';
    // AL03 — one byte appended to one file of the alias is named by its path, both sizes and where they part.
    const readme = readFileSync(join(ROOT, 'README.md')).length;
    const oneByte = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'README.md'), Buffer.concat([readFileSync(join(pkg, 'README.md')), Buffer.from('x')])));
    const byteReading = compareTarballs(primary, oneByte);
    const wantByte = `package/README.md differs: ${readme} byte(s) in ${packageName}'s tarball and ${readme + 1} in ${ALIASES[0]}'s, first parting at byte ${readme}`;
    say(
      'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET',
      byteReading.faults.length === 1 && byteReading.faults[0] === wantByte && made.comparison.faults.length === 0,
      `planted: one byte appended to package/README.md of the alias -> ${byteReading.faults.length} fault(s): ${byteReading.faults.join('; ') || 'none'} (by hand: the README is ${readme} byte(s) in this tree, so "${wantByte}"); the unplanted pair: ${made.comparison.faults.length} fault(s)`,
      'the two tarballs cannot share a hash, so the promise is the unpacked content; a difference the size of one byte is the smallest it has to see, and it has to say where',
    );

    pending = 'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED';
    // AL04 — a file added, a file removed, the name left as it was, and a manifest edited beyond its name line.
    const extra = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'src', 'planted_extra.ts'), 'export {};\n'));
    const missing = editedTarball(made.tgz, work, (pkg) => rmSync(join(pkg, 'NOTICE.md')));
    const versioned = editedTarball(made.tgz, work, (pkg) => {
      const m = join(pkg, 'package.json');
      writeFileSync(m, readFileSync(m, 'utf8').replace(/^(\s*"version"\s*:\s*")[^"]*(")/m, '$19.9.9$2'));
    });
    const readings: Array<[string, string[], string]> = [
      ['a file added to the alias', compareTarballs(primary, extra).faults, `package/src/planted_extra.ts is in ${ALIASES[0]}'s tarball and not in ${packageName}'s`],
      ['a file removed from the alias', compareTarballs(primary, missing).faults, `package/NOTICE.md is in ${packageName}'s tarball and not in ${ALIASES[0]}'s`],
      ['the package compared with itself', compareTarballs(primary, primary).faults, `${ALIAS_MANIFEST} names the alias ${JSON.stringify(packageName)}, the package's own name, so the second tarball is not under another name`],
      ['the alias version edited', compareTarballs(primary, versioned).faults, `${ALIAS_MANIFEST} differs beyond its name line`],
    ];
    const misread = readings.filter(([, faults, want]) => faults.length !== 1 || !faults[0].startsWith(want));
    say(
      'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED',
      misread.length === 0,
      readings.map(([what, faults]) => `${what} -> ${faults.length} fault(s): ${faults.join(' | ').slice(0, 220) || 'none'}`).join('; ') +
        (misread.length === 0 ? '' : `; not read as required: ${misread.map(([what, , want]) => `${what} (one fault starting "${want}")`).join('; ')}`),
      'the one permitted difference is the name line; every other way two tarballs can part has to be named by the path it parts at, or the alias carries different files and the confirmation says it does not',
    );

    pending = 'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM';
    // AL05 — the script's command line: exit 0 on the pair, 1 on the planted one, 2 on a call that measures nothing;
    // the smoke's --alias refused where it would confirm nothing, before any network.
    const cli = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'alias_tarball.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const smoke = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'install_smoke.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const same = cli(['compare', primary, made.tgz]);
    const differs = cli(['compare', primary, oneByte]);
    const absent = cli(['compare', primary, join(work, 'no-such.tgz')]);
    const ownName = cli(['pack', '--name', packageName, '--out', join(work, 'own'), '--tarball', primary]);
    const twoNames = renamed(`{\n  "name": "${packageName}",\n  "x": {\n    "name": "${packageName}"\n  }\n}\n`, packageName, ALIASES[0]);
    const noName = renamed('{\n  "version": "1.0.0"\n}\n', packageName, ALIASES[0]);
    // `--case` names no case and `--wait 0` asks once, so a smoke that lost a refusal ends in seconds rather than a battery.
    const tree = smoke(['--case', 'no-such-case', '--alias', ALIASES[0]]);
    const self = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', packageName]);
    const bare = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias']);
    const twice = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', ALIASES[0]]);
    const barePlay = smoke(['--case', 'no-such-case', '--play-version']);
    const twicePlay = smoke(['--case', 'no-such-case', '--play-version', '1.17.0', '--play-version', 'latest']);
    const help = smoke(['--help']);
    const cliOk =
      same.status === 0 &&
      same.out.includes('PASS  ALIAS_SAME_CONTENT') &&
      differs.status === 1 &&
      differs.out.includes('package/README.md differs') &&
      absent.status === 2 &&
      ownName.status === 2 &&
      ownName.out.includes("is the package's own name") &&
      twoNames === null &&
      noName === null;
    const refusal = 'FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES';
    const retryLines: string[] = [];
    const retryNaps: number[] = [];
    let packCalls = 0;
    const retryReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, DEFAULT_ALIAS_WAIT_MINUTES, '1.60.2', 'by-hand', {
      run: (_cmd, args) => {
        if (args[0] === 'view') return { status: 0, out: '1.60.2\n' };
        packCalls += 1;
        if (packCalls === 1) return { status: 1, out: 'npm error code ETARGET\n' };
        const dest = args[args.indexOf('--pack-destination') + 1];
        copyFileSync(made.tgz, join(dest, 'alias.tgz'));
        return { status: 0, out: '' };
      },
      sleep: (ms) => retryNaps.push(ms),
      log: (line) => retryLines.push(line),
    });
    const lateLines: string[] = [];
    const lateReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, 0, '1.60.2', 'by-hand', {
      run: () => ({ status: 1, out: 'npm error code E404\n' }),
      sleep: () => {},
      log: (line) => lateLines.push(line),
    });
    const waitOk =
      DEFAULT_ALIAS_WAIT_MINUTES === 15 &&
      EXIT_NOT_SERVED === 3 &&
      EXIT_ALIAS_WAIT === 4 &&
      retryReading === 'same' &&
      retryNaps.join(',') === '5000' &&
      retryLines.some((l) => l.includes(`waiting up to 15 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      retryLines.some((l) => l.includes('packument served on attempt 1') && l.includes('tarball not served yet') && l.includes('into its 15 min wait')) &&
      retryLines.some((l) => l.includes(`PASS  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${ALIASES[0]}@1.60.2`)) &&
      lateReading === 'late' &&
      lateLines.some((l) => l.includes(`waiting up to 0 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      lateLines.some((l) => l.includes(`WAIT  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry did not serve ${ALIASES[0]}@1.60.2 within its 0 min wait`) && l.includes(`${packageName}@1.60.2 installed and passed, and the alias is still waiting on the registry`)) &&
      !lateLines.some((l) => l.includes(refusal)) &&
      doc.includes('40021159671') &&
      doc.includes('2m 26s') &&
      doc.includes('| `4` |');
    const smokeOk =
      tree.status === 1 &&
      tree.out.includes(refusal) &&
      tree.out.includes('is for `--source registry`') &&
      self.status === 1 &&
      self.out.includes('is the name this tree publishes') &&
      bare.status === 1 &&
      bare.out.includes('needs the other name') &&
      twice.status === 1 &&
      twice.out.includes('is given twice') &&
      barePlay.status === 1 &&
      barePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version needs a version or dist-tag') &&
      twicePlay.status === 1 &&
      twicePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version is given twice') &&
      help.status === 0 &&
      help.out.includes('--alias <name>') &&
      help.out.includes('--play-version <ver>') &&
      help.out.includes('4  the main package installed and passed') &&
      ![tree, self, bare, twice, barePlay, twicePlay].some((r) => r.out.includes('install smoke —')) &&
      waitOk;
    say(
      'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM',
      cliOk && smokeOk,
      `compare: the pair ${same.status}, the one-byte plant ${differs.status}, an absent tarball ${absent.status}; pack under the package's own name ${ownName.status}; a manifest with two name lines and one with none -> ${twoNames === null ? 'refused' : 'rewritten'}, ${noName === null ? 'refused' : 'rewritten'} (0, 1, 2, 2, refused, refused required); ` +
        `smoke: --alias on a tree source ${tree.status}, a second --alias naming the package itself ${self.status}, a second --alias with no name ${bare.status}, the same --alias twice ${twice.status} (1, 1, 1, 1 required, each before the run's header line), --help ${help.status} and ${help.out.includes('--alias <name>') ? 'lists' : 'does NOT list'} --alias; ` +
        `alias wait: ${DEFAULT_ALIAS_WAIT_MINUTES} min per alias, packument-first tarball retry -> ${retryReading} after ${retryNaps.length} sleep(s), unserved alias after main passed -> ${lateReading} (WAIT, exit ${EXIT_ALIAS_WAIT} vs main exit ${EXIT_NOT_SERVED})`,
      'a confirmation given a flag it cannot use would print a reading nobody took; the refusal has to come before the registry is asked anything, and an alias whose tarball lags its packument or is still arriving after the main package passed is retried within its own 15 min wait and reported as WAIT (exit 4), never as a broken cut',
    );
  } catch (error) {
    if (!(error instanceof AliasTarballError)) throw error;
    say(pending, false, `scripts/alias_tarball.ts refused: ${error.message.slice(0, 600)}`, 'the pack or the extraction this control reads could not be made, so it measured nothing');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // AL06 — the alias spellings TY12 admits, and only those.
  const forms: Array<[string, number]> = [
    [`Publish the alias ${FORMER_PACKAGE_NAME}`, 0],
    [`and the alias \`${FORMER_PACKAGE_NAME}\`, the name`, 0],
    [`bun scripts/alias_tarball.ts pack --name ${FORMER_PACKAGE_NAME} --out x`, 0],
    [`bun run smoke -- --case clean --alias ${FORMER_PACKAGE_NAME}`, 0],
    [`npm view ${FORMER_PACKAGE_NAME} version`, 0],
    [`npm install -g ${FORMER_PACKAGE_NAME}`, 1],
    [`npm view ${FORMER_PACKAGE_NAME} dist-tags`, 1],
    [`--alias ${FORMER_PACKAGE_NAME}-other`, 1],
    [`the ${FORMER_PACKAGE_NAME} alias`, 1],
  ];
  const read = forms.map(([line, want]) => [line, want, formerNameLines('plant.md', line).length] as const);
  const wrong = read.filter(([, want, got]) => want !== got);
  say(
    'AL06_THE_ALIAS_IS_SPELLED_ONLY_WHERE_IT_IS_NAMED_AS_THE_ALIAS',
    ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() && wrong.length === 0,
    `ALIASES ${ALIASES.join(', ')} ${ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() ? 'are' : 'are NOT'} the command's name and the first former name; ${read.map(([line, want, got]) => `"${line}" -> ${got} hit(s) (${want} required)`).join('; ')}`,
    'the former name stays published as the alias, which is permanent rather than a transition; TY12 admits it introduced as the alias, in the pack and confirmation flags and in the registry confirmation, so an install line or a command naming it still goes red',
  );

  // AL07 — a prerelease goes out under the `rc` dist-tag on both publishes, and a stable version under none.
  const tagFaults = prereleaseTagFaults(yml);
  const gatedLine = 'npm publish "$x" --provenance --access public $tag';
  const clauseLine = `          ${PRERELEASE_TAG_CASE}\n`;
  const firstClause = yml.indexOf(clauseLine);
  const lastClause = yml.lastIndexOf(clauseLine);
  const cut = (at: number): string | null => (at === -1 ? null : yml.slice(0, at) + yml.slice(at + clauseLine.length));
  const tagPlants: Array<{ what: string; yml: string | null; want: string }> = [
    { what: 'the gated publish drops $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public'), want: 'does not end with $tag' },
    { what: "the alias's clause removed", yml: firstClause === lastClause ? null : cut(lastClause), want: 'Publish the alias' },
    { what: 'the clause matches rc instead of a hyphen', yml: edit(yml, 'in *-*) tag="--tag rc"', 'in *rc*) tag="--tag rc"'), want: 'a prerelease would go out on latest' },
    { what: 'the gated publish always tags rc', yml: yml.includes(`          tag=""\n${clauseLine}`) ? yml.replace(`          tag=""\n${clauseLine}`, '          tag="--tag rc"\n') : null, want: '"Publish to npm": no `case' },
    { what: 'a hard --tag next beside $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public --tag next $tag'), want: 'names a --tag of its own' },
  ];
  const tagCases = tagPlants.map((p) => {
    if (p.yml === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = prereleaseTagFaults(p.yml).filter((f) => !tagFaults.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  const releasingSays = doc.includes('prereleases go out under the `rc` dist-tag');
  say(
    'AL07_BOTH_PUBLISHES_TAG_A_HYPHENATED_VERSION_RC_AND_A_STABLE_ONE_NOT_AT_ALL',
    tagFaults.length === 0 && tagCases.every((c) => c.ok) && releasingSays,
    `${tagFaults.length === 0 ? `every \`npm publish\` in release.yml sets tag="" and runs \`${PRERELEASE_TAG_CASE}\` before publishing with $tag last` : tagFaults.join('; ')}; RELEASING.md ${releasingSays ? 'says' : 'does NOT say'} prereleases go out under rc` +
      ` — planted: ${tagCases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'a 0.16.0 user\'s plain install must not receive a release candidate: npm puts an untagged publish on latest (npm 12 refuses a prerelease without --tag; npm 10 publishes it there), so both names take rc exactly when the version holds a hyphen, and a stable cut passes no tag and publishes as it always did',
  );
}

/** The refusals the unified tag/dispatch resolve step names, each as `::error::<CODE>:` (#555, #1262). */
const REPUBLISH_REFUSALS = [
  'RELEASE_DISPATCH_INPUT',
  'RELEASE_TAG_FORM',
  'RELEASE_ALREADY_PUBLISHED',
  'RELEASE_TAG_BELOW_LATEST',
  'RELEASE_REGISTRY_QUERY',
  'RELEASE_DISPATCH_REF',
  'RELEASE_TAG_UNRESOLVED',
  'PROVENANCE_SHA_MISMATCH',
  'RELEASE_TAG_NOT_ON_MAIN',
  'RELEASE_PACKAGE_VERSION',
] as const;

/** The publication job consumes the resolver job's explicit decision. */
const PUBLISH_CONDITION = "${{ needs.target.outputs.publish == 'true' }}";

/** The line RELEASING.md carries for what a failure after the tag leaves, and the two ways out of it (#555, #1262). */
const UNPUBLISHED_CUT_LINE = 'a failure after the tag is pushed leaves a version unpublished; the next cut carries it, or the tag is republished by dispatch';

interface ReleaseStep extends AliasStep {
  id?: string;
  'continue-on-error'?: boolean | string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface ReleaseWorkflow {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean; type?: string }> };
  };
  jobs?: Record<string, { if?: string; needs?: string | string[]; outputs?: Record<string, string>; steps?: ReleaseStep[] }>;
}

/** The split keeps the resolver decision, checkout and reader on one explicit publish path. */
function releaseGraphFaults(wf: ReleaseWorkflow): string[] {
  const faults: string[] = [];
  const target = wf.jobs?.target;
  const publish = wf.jobs?.publish;
  if (target === undefined) faults.push('release.yml has no target job');
  if (publish === undefined) return [...faults, 'release.yml has no publish job'];
  const needs = typeof publish.needs === 'string' ? [publish.needs] : publish.needs ?? [];
  if (!needs.includes('target')) faults.push('release.yml: publish job does not need target');
  if (publish.if !== PUBLISH_CONDITION) faults.push(`release.yml: publish job runs under ${JSON.stringify(publish.if ?? null)}, required ${PUBLISH_CONDITION}`);
  for (const name of ['publish', 'tag', 'sha', 'canonical', 'rig_parts', 'spine_parts']) {
    if (target?.outputs?.[name] !== `\${{ steps.target.outputs.${name} }}`) faults.push(`release.yml: target job output ${name} does not expose steps.target.outputs.${name}`);
  }
  const steps = publish.steps ?? [];
  for (const step of steps) {
    const label = step.name ?? step.uses ?? step.id ?? '(unnamed)';
    if (step.if !== undefined) faults.push(`release.yml: "${label}" runs under ${JSON.stringify(step.if)}, required an unconditional step inside the publish job`);
    const text = JSON.stringify(step);
    if (text.includes('steps.target.outputs.')) faults.push(`release.yml: "${label}" reads steps.target.outputs across the job boundary`);
    if (text.includes('steps.release.outputs.')) faults.push(`release.yml: "${label}" reads steps.release.outputs, which a dispatch never sets`);
    if ((step.uses ?? '').startsWith('actions/checkout@') && step.with?.ref !== '${{ needs.target.outputs.sha || needs.target.outputs.tag }}') faults.push(`release.yml: publish checkout takes ${JSON.stringify(step.with?.ref ?? null)}, not the resolved tag or verified SHA`);
  }
  const proofAt = steps.findIndex((step) => step.id === 'reuse');
  const proof = steps[proofAt];
  if (proof === undefined || !/^rig-c\/core\/\.github\/actions\/tree-verdict@[0-9a-f]{40}$/.test(proof.uses ?? '') || proof.if !== undefined || proof['continue-on-error'] !== undefined || proof.with?.purpose !== 'publish' || proof.with?.declaration !== 'scripts/tree-verdict.json') faults.push('release.yml: publication reader has no unconditional pinned publish proof');
  const readerAt = steps.findIndex((step) => step.id === 'publication-reader');
  const reader = steps[readerAt];
  const readerCommand = 'node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"';
  if (reader === undefined || reader.run !== readerCommand || reader.if !== undefined || reader['continue-on-error'] !== undefined || readerAt <= proofAt || reader.env?.TREE_VERDICT_TOOLS !== '${{ steps.reuse.outputs.tooling-path }}' || reader.env?.TREE_VERDICT_PATH !== '${{ steps.reuse.outputs.verdict-path }}') faults.push('release.yml: publication reader must run unconditionally after its proof with the exact lifecycle command and evidence');
  const beforeGate = steps.findIndex((step) => (step.run ?? '').trim() === 'bun run smoke -- --case clean');
  const publications = steps.flatMap((step, at) => /\bnpm (?:publish|pack)\b|scripts\/alias_tarball\.ts pack/.test(step.run ?? '') ? [at] : []);
  if (readerAt === -1 || beforeGate === -1 || beforeGate >= readerAt || publications.some((at) => readerAt >= at)) faults.push('release.yml: smoke must precede the publication reader, which must precede every pack or publish');
  return faults;
}

/**
 * What is wrong with how `release.yml` validates version-tag pushes and tag dispatches, and with how
 * RELEASING.md says so, one sentence per fault; empty when push triggers on `tags: ['v*']` without release-please,
 * dispatch takes an optional `tag` beside an optional `version`, the `target` job checks out `github.sha` and runs
 * one `target` step naming each refusal in `REPUBLISH_REFUSALS` without requiring a pre-existing GitHub release,
 * the publication job runs under `PUBLISH_CONDITION` and reads the tag from `needs.target`, the `confirm` job runs
 * on a `version` dispatch alone, and no `run:` block interpolates an input.
 */
function republishFaults(yml: string, doc: string, packageName: string): string[] {
  let wf: ReleaseWorkflow;
  try {
    wf = Bun.YAML.parse(yml) as ReleaseWorkflow;
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  const pushTags = wf.on?.push?.tags ?? [];
  if (wf.on?.push?.branches !== undefined || pushTags.join(',') !== 'v*') {
    faults.push(`release.yml: push trigger is ${JSON.stringify(wf.on?.push ?? null)}, where tags ["v*"] without branches is required`);
  }
  if (existsSync(join(ROOT, 'release-please-config.json')) || existsSync(join(ROOT, '.release-please-manifest.json'))) {
    faults.push('release-please config or manifest still exists in the repository root');
  }
  const ciWf = Bun.YAML.parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as { jobs?: Record<string, unknown> };
  if (ciWf.jobs?.ships !== undefined) faults.push('ci.yml still defines the obsolete ships job');
  const inputs = wf.on?.workflow_dispatch?.inputs ?? {};
  for (const name of ['tag', 'version']) {
    const input = inputs[name];
    if (input === undefined) faults.push(`release.yml: workflow_dispatch has no \`${name}\` input`);
    else if (input.required !== false || input.type !== 'string') faults.push(`release.yml: the dispatch input \`${name}\` is ${JSON.stringify({ required: input.required ?? null, type: input.type ?? null })}, where an optional string is what lets a dispatch give the other input alone`);
  }
  const targetJob = wf.jobs?.target;
  const steps = targetJob?.steps ?? [];
  if (targetJob === undefined) faults.push('release.yml has no target job');
  const jobIf = targetJob?.if ?? '';
  if (!jobIf.includes("github.event_name == 'push'") || !jobIf.includes("inputs.tag != ''")) faults.push(`release.yml: the target job runs under ${JSON.stringify(targetJob?.if ?? null)}, which does not admit both a push and a \`tag\` dispatch`);
  const please = steps.findIndex((s) => (s.uses ?? '').startsWith('googleapis/release-please-action@'));
  if (please !== -1) faults.push('release.yml: the target job still runs release-please');
  const targetCheckout = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/checkout@'));
  const target = steps.findIndex((s) => s.id === 'target');
  if (targetCheckout === -1 || steps[targetCheckout]?.with?.ref !== '${{ github.sha }}') {
    faults.push('release.yml: the target job must check out ${{ github.sha }} before resolving the tag');
  }
  if (target === -1) faults.push('release.yml: the target job has no step with id `target` resolving the tag to publish');
  else {
    if (targetCheckout !== -1 && target <= targetCheckout) faults.push('release.yml: the resolve step must run after the target checkout');
    if (steps[target].if !== undefined) faults.push(`release.yml: the resolve step runs under ${JSON.stringify(steps[target].if)}, so a dispatch could skip its refusals`);
    const run = steps[target].run ?? '';
    for (const code of REPUBLISH_REFUSALS) if (!run.includes(`::error::${code}:`)) faults.push(`release.yml: the resolve step never prints \`::error::${code}:\`, so that refusal is not made by name`);
    if (run.includes('RELEASE_TAG_UNRELEASED') || run.includes('gh release view')) faults.push('release.yml: the resolve step still requires a pre-existing GitHub release');
    if (!run.includes('git rev-parse HEAD')) faults.push('release.yml: the resolve step does not verify the checked-out HEAD SHA');
    if (!run.includes('compare/refs%2Fheads%2Fmain...$tag_sha')) faults.push('release.yml: the resolve step does not verify protected-main ancestry');
    if (!run.includes("require('./package.json').version")) faults.push('release.yml: the resolve step does not verify package.json version');
    const already = run.indexOf('::error::RELEASE_ALREADY_PUBLISHED:');
    const below = run.indexOf('::error::RELEASE_TAG_BELOW_LATEST:');
    if (already !== -1 && below !== -1 && below < already) faults.push('release.yml: the resolve step refuses RELEASE_TAG_BELOW_LATEST before RELEASE_ALREADY_PUBLISHED, so a version already served is named as below latest');
    if (!run.includes(`registry_version "${packageName}"`)) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}" version\`, so a tag below the registry's latest is not refused`);
    if (!run.includes(`for name in ${[packageName, ...ALIASES].join(' ')}; do`) || !run.includes('registry_version "$name@$version"')) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}@$version" version\`, so a version the registry serves is not refused under the package's name`);
    for (const [variable, source] of [['INPUT_TAG', '${{ inputs.tag }}'], ['INPUT_VERSION', '${{ inputs.version }}']] as const) {
      if (steps[target].env?.[variable] !== source) faults.push(`release.yml: the resolve step's env does not set ${variable} to ${source}`);
    }
  }
  faults.push(...releaseGraphFaults(wf));
  const confirmIf = wf.jobs?.confirm?.if ?? '';
  if (!confirmIf.includes("inputs.version != ''") || !confirmIf.includes("inputs.tag == ''")) faults.push(`release.yml: the confirm job runs under ${JSON.stringify(wf.jobs?.confirm?.if ?? null)}, so it can run on a \`tag\` dispatch or with no version`);
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      if (/\$\{\{[^}]*\b(?:github\.event\.)?inputs\./.test(step.run ?? '')) faults.push(`release.yml: "${step.name ?? step.uses ?? '(unnamed)'}" in job "${job}" interpolates an input into its script; inputs reach a run block through env only`);
    }
  }
  if (!doc.includes(UNPUBLISHED_CUT_LINE)) faults.push(`RELEASING.md does not carry "${UNPUBLISHED_CUT_LINE}"`);
  if (!/gh workflow run release\.yml --ref (v[\w.-]+) -f tag=\1/.test(doc)) faults.push('RELEASING.md does not give the dispatch with matching --ref and tag');
  for (const code of REPUBLISH_REFUSALS) if (!doc.includes(code)) faults.push(`RELEASING.md does not name the refusal ${code}`);
  if (doc.includes('RELEASE_TAG_UNRELEASED')) faults.push('RELEASING.md still names the removed refusal RELEASE_TAG_UNRELEASED');
  return faults;
}

function runRepublishControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;
  // AL08 — a version tag is published on push or recovered by dispatch through the same unified validation and steps.
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = republishFaults(yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasCondition = `      - name: Publish the alias ${ALIASES[0]}\n`;
  const publishCondition = `    if: ${PUBLISH_CONDITION}\n`;
  const readerAt = yml.indexOf('      - name: Gate every publication through the lifecycle reader\n');
  const readerStep = readerAt === -1 ? '' : yml.slice(readerAt, yml.indexOf('\n\n', readerAt) + 2);
  const smokeAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const smokeStep = smokeAt === -1 ? '' : yml.slice(smokeAt, yml.indexOf('\n\n', smokeAt) + 2);
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; want: string }> = [
    { what: 'push trigger reverts to branches main', yml: edit(yml, "  push:\n    tags: ['v*']", '  push:\n    branches: [main]'), want: 'push trigger is' },
    { what: 'the tag input dropped', yml: edit(yml, '      tag:\n        description:', '      tagged:\n        description:'), want: 'no `tag` input' },
    { what: 'the version input required again', yml: edit(yml, '(leave tag empty)\n        required: false', '(leave tag empty)\n        required: true'), want: 'the dispatch input `version`' },
    { what: 'release-please step reintroduced', yml: edit(yml, '      - name: Resolve the tag to publish\n', '      - uses: googleapis/release-please-action@v4\n      - name: Resolve the tag to publish\n'), want: 'still runs release-please' },
    { what: 'target checkout omitted', yml: edit(yml, '      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.sha }}\n\n', ''), want: 'must check out ${{ github.sha }}' },
    { what: 'an alias publish keyed on release-please again', yml: edit(yml, aliasCondition, `${aliasCondition}        if: \${{ steps.release.outputs.release_created == 'true' }}\n`), want: `"Publish the alias ${ALIASES[0]}" runs under` },
    { what: 'the confirmation reads the cut tag again', yml: edit(yml, 'TAG_NAME: ${{ needs.target.outputs.tag }}', 'TAG_NAME: ${{ steps.release.outputs.tag_name }}'), want: 'reads steps.release.outputs' },
    { what: 'the checkout takes the cut tag again', yml: edit(yml, 'ref: ${{ needs.target.outputs.sha || needs.target.outputs.tag }}', 'ref: ${{ steps.release.outputs.tag_name }}'), want: 'not the resolved tag' },
    { what: 'the publish job loses its condition', yml: edit(yml, publishCondition, ''), want: 'publish job runs under' },
    { what: 'the publish job loses its target dependency', yml: edit(yml, '    needs: target\n', ''), want: 'publish job does not need target' },
    { what: 'the target job loses a published output', yml: edit(yml, '      canonical: ${{ steps.target.outputs.canonical }}\n', ''), want: 'target job output canonical' },
    { what: 'the publish step reads another job local output', yml: edit(yml, 'PUBLISH_NAME: ${{ needs.target.outputs.canonical }}', 'PUBLISH_NAME: ${{ steps.target.outputs.canonical }}'), want: 'reads steps.target.outputs across the job boundary' },
    { what: 'the publication reader becomes conditional', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        if: false\n'), want: 'publication reader must run unconditionally' },
    { what: 'the publication reader ignores failure', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        continue-on-error: true\n'), want: 'publication reader must run unconditionally' },
    { what: 'the pinned publication proof is dropped', yml: edit(yml, '        id: reuse\n', '        id: other-proof\n'), want: 'publication reader has no unconditional pinned publish proof' },
    { what: 'the publication reader is dropped', yml: readerStep === '' ? null : edit(yml, readerStep, ''), want: 'publication reader must run unconditionally' },
    { what: 'smoke runs after the publication reader', yml: readerStep === '' || smokeStep === '' ? null : edit(yml.replace(smokeStep, ''), readerStep, `${readerStep}${smokeStep}`), want: 'smoke must precede the publication reader' },
    { what: 'the form refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_FORM:', '::error::'), want: 'RELEASE_TAG_FORM' },
    { what: 'the main-ancestry refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_NOT_ON_MAIN:', '::error::'), want: 'RELEASE_TAG_NOT_ON_MAIN' },
    { what: 'the package-version refusal dropped', yml: edit(yml, '::error::RELEASE_PACKAGE_VERSION:', '::error::'), want: 'RELEASE_PACKAGE_VERSION' },
    { what: 'a pre-existing GitHub release required again', yml: edit(yml, 'version="${tag#v}"', 'gh release view "$tag"; version="${tag#v}"'), want: 'pre-existing GitHub release' },
    { what: 'the below-latest refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_BELOW_LATEST:', '::error::'), want: 'RELEASE_TAG_BELOW_LATEST' },
    { what: "the latest read dropped", yml: edit(yml, `registry_version "${packageName}"`, `registry_version "${packageName}-other"`), want: "below the registry's latest is not refused" },
    { what: 'the registry read under another name', yml: edit(yml, `for name in ${[packageName, ...ALIASES].join(' ')}; do`, `for name in ${['other', ...ALIASES].join(' ')}; do`), want: "under the package's name" },
    { what: 'an input interpolated into the script', yml: edit(yml, 'version="${tag#v}"', 'version="${{ inputs.tag }}"'), want: 'interpolates an input' },
    { what: 'the confirm job runs on a tag dispatch', yml: edit(yml, " && inputs.version != '' && inputs.tag == '' }}", ' }}'), want: 'the confirm job runs under' },
    { what: 'the release job runs on a push only', yml: edit(yml, "    if: ${{ github.event_name == 'push' || inputs.tag != '' || inputs.version == '' }}", "    if: ${{ github.event_name == 'push' }}"), want: 'the target job runs under' },
    { what: "RELEASING.md drops HQ's line", yml, doc: edit(doc, UNPUBLISHED_CUT_LINE, 'a failure after the tag is somebody else\'s'), want: 'RELEASING.md does not carry' },
  ];
  const cases = plants.map((p) => {
    const plantedDoc = p.doc === undefined ? doc : p.doc;
    if (p.yml === null || plantedDoc === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = republishFaults(p.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  say(
    'AL08_A_CUT_TAG_IS_REPUBLISHED_BY_DISPATCH_THROUGH_THE_SAME_STEPS_AND_EACH_REFUSAL_IS_NAMED',
    standing.length === 0 && cases.every((c) => c.ok),
    `${standing.length === 0 ? `release.yml triggers on push tags v* and workflow_dispatch (optional \`tag\` beside \`version\`), resolves and validates the tag in one step naming ${REPUBLISH_REFUSALS.join(', ')} (below-latest after already-published, without requiring a GitHub release), runs the publish job under ${PUBLISH_CONDITION} from the verified SHA with an unconditional reader, interpolates no input into a script, and RELEASING.md says how to cut and dispatch it` : standing.join('; ')}` +
      ` — planted ${plants.length}: ${cases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'issue #555, #1262: deliberate version-tag pushes and manual tag dispatches share one resolver, gate and publish path without release-please or a pre-existing GitHub release requirement, and an input reaching a script through anything but env is an injection',
  );
}

/** Port of core #1552's closed shell controls: execute the resolver and actual publish bodies, never services. */
function runPushProvenanceControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  if (process.platform === 'win32') {
    console.log('  SKIP  AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED: windows cannot run the POSIX /bin/bash harness with executable shell stubs');
    return;
  }
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const mock = temp('push-provenance');
  const bin = join(mock, 'bin');
  mkdirSync(bin);
  const trace = join(mock, 'calls.txt');
  const commit = '1'.repeat(40);
  const different = '2'.repeat(40);
  const object = '3'.repeat(40);
  const tag = 'v1.2.3';
  const rule = 'PROVENANCE_SHA_MISMATCH';
  const pinned = '${{ needs.target.outputs.sha || needs.target.outputs.tag }}';
  const bodies: Record<string, string> = {
    git: "printf \"git %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\n[ \"$*\" = \"rev-parse HEAD\" ] || exit 91\nprintf \"%s\\n\" \"$MOCK_HEAD\"\nexit \"$MOCK_GIT_EXIT\"\n",
    gh: "printf \"gh %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = api ]; then\n  wanted_tag=\"${GITHUB_REF#refs/tags/}\"\n  if [ \"$EVENT\" = workflow_dispatch ]; then wanted_tag=\"$INPUT_TAG\"; fi\n  case \"$*\" in\n    \"api repos/$REPO/commits/refs%2Ftags%2F$wanted_tag --jq .sha\") printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/commits/tags%2F$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then exit 1; fi; printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/git/ref/tags/$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then printf \"%s\\n\" \"$MOCK_OBJECT\"; else printf \"%s\\n\" \"$MOCK_COMMIT\"; fi; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/compare/refs%2Fheads%2Fmain...$MOCK_COMMIT --jq .status\") printf \"%s\\n\" \"$MOCK_MAIN_STATUS\"; exit \"$MOCK_MAIN_EXIT\";;\n    *) exit 94;;\n  esac\nfi\nexit 95\n",
    npm: "printf \"npm %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = publish ]; then exit 0; fi\nif [ \"$1\" = pack ]; then printf 'mock-primary.tgz\\n'; exit 0; fi\n[ \"$1\" = view ] && [ \"$3\" = version ] || exit 92\nif [ \"$2\" = \"$MOCK_QUERY_SPEC\" ]; then printf '%s\\n' \"$MOCK_QUERY_REPLY\"; exit \"$MOCK_QUERY_EXIT\"; fi\ncase \"$2\" in\n  @rig-c/parts) value=\"$MOCK_LATEST\";;\n  *@*)\n    spec=\"$2\"; name=\"${spec%@*}\"\n    case \"$MOCK_NAMES\" in *\"|$name|\"*) ;; *) exit 96;; esac\n    case \"$MOCK_PRESENT\" in *\"|$name|\"*) value=\"$MOCK_TARGET_VERSION\";; *) printf '{\"error\":{\"code\":\"E404\"}}\\n'; exit 1;; esac;;\n  *) exit 96;;\nesac\nif [ \"${4:-}\" = --json ]; then printf '\"%s\"\\n' \"$value\"; else printf '%s\\n' \"$value\"; fi\n",
    bun: "printf \"bun %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = run ] && [ \"$2\" = \"$MOCK_GATE_FAILURE\" ]; then exit 73; fi\ncase \"$*\" in 'run typecheck'|'run lint'|'run selftest') exit 0;; esac\n[ \"$1\" = scripts/alias_tarball.ts ] && [ \"$2\" = pack ] && [ \"$3\" = --name ] || exit 93\nprintf 'mock-%s.tgz\\n' \"$4\"\n",
  };
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(bin, name), `#!/bin/bash\nset -euo pipefail\n${body}`, { mode: 0o755 });
  // Only the spelling/semver logic and package version reader use real executables.
  // No service command or credentials are inherited by the child.
  symlinkSync('/usr/bin/grep', join(bin, 'grep'));
  writeFileSync(join(bin, 'node'), `#!/bin/bash\nset -euo pipefail\nif [[ "$1" = */lifecycle.mjs ]]; then\n  bun run typecheck && bun run lint && bun run selftest\n  exit $?\nfi\nexec "$MOCK_NODE_EXECUTABLE" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  interface Scenario {
    name: string; event?: string; cutTag?: string; inputTag?: string; inputVersion?: string;
    commit?: string; sha?: string; head?: string; gitExit?: string; apiExit?: string;
    mainStatus?: string; mainExit?: string; pkgVersion?: string; served?: string; latest?: string;
    rule?: string; apiReads?: number; kind?: string; present?: readonly string[];
    querySpec?: string; queryReply?: string; queryExit?: string; gateFailure?: string; exit?: number; ref?: string;
  }
  const names = ['@rig-c/parts', ...ALIASES];
  const plans = ['canonical', 'rig_parts', 'spine_parts'];
  const scenarios: Scenario[] = [
    { name: 'matching lightweight push' },
    { name: 'matching behind-main push', mainStatus: 'behind' },
    { name: 'matching annotated push', kind: 'tag' },
    { name: 'prerelease push keeps rc', cutTag: 'v1.2.3-rc.1' },
    { name: 'push from main branch ref refuses', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'push without workflow ref refuses', ref: '', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'invalid push tag form', cutTag: 'not-semver', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'invalid cut tag', cutTag: '../heads/main', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'mismatching rerun retains cut tag', sha: different, rule },
    { name: 'checked-out HEAD differs from tag commit on push', head: different, rule },
    { name: 'checked-out HEAD lookup fails on push', gitExit: '1', rule },
    { name: 'checked-out short HEAD refuses on push', head: commit.slice(0, 7), rule },
    { name: 'annotated tag object is not the commit', kind: 'tag', sha: object, rule },
    { name: 'lookup fails with plausible SHA', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    ...['', 'null', commit.slice(0, 7), 'g'.repeat(40), `${commit}\n${different}`, `{"sha":"${commit}"}`].map((value) => ({ name: `invalid commit ${JSON.stringify(value)}`, commit: value, rule: 'RELEASE_TAG_UNRESOLVED' })),
    { name: 'push commit ahead of main refuses', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push commit diverged from main refuses', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push main compare failure refuses', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push package version mismatch refuses', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'push already published refuses', served: '1.2.3', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'push below latest refuses', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'matching dispatch', event: 'workflow_dispatch' },
    { name: 'matching behind-main dispatch', event: 'workflow_dispatch', mainStatus: 'behind' },
    { name: 'dispatch from main refuses old tag', event: 'workflow_dispatch', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from another tag refuses', event: 'workflow_dispatch', ref: 'refs/tags/v1.2.2', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch without a workflow ref refuses', event: 'workflow_dispatch', ref: '', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from same-named branch refuses', event: 'workflow_dispatch', ref: 'refs/heads/v1.2.3', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'matching annotated dispatch', event: 'workflow_dispatch', kind: 'tag' },
    { name: 'dispatch run SHA differs from tag commit', event: 'workflow_dispatch', sha: different, rule },
    { name: 'dispatch checked-out HEAD differs from tag commit', event: 'workflow_dispatch', head: different, rule },
    { name: 'dispatch annotated object is not commit', event: 'workflow_dispatch', kind: 'tag', sha: object, rule },
    { name: 'dispatch commit lookup fails', event: 'workflow_dispatch', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch short commit refuses', event: 'workflow_dispatch', commit: commit.slice(0, 7), rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch null commit refuses', event: 'workflow_dispatch', commit: 'null', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch commit ahead of main refuses', event: 'workflow_dispatch', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch commit diverged from main refuses', event: 'workflow_dispatch', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch main compare failure refuses', event: 'workflow_dispatch', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch package version mismatch refuses', event: 'workflow_dispatch', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'prerelease dispatch keeps rc', event: 'workflow_dispatch', inputTag: 'v1.2.3-rc.1' },
    { name: 'both dispatch inputs', event: 'workflow_dispatch', inputVersion: '1.2.3', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'neither dispatch input', event: 'workflow_dispatch', inputTag: '', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'invalid dispatch form', event: 'workflow_dispatch', inputTag: 'main', rule: 'RELEASE_TAG_FORM' },
    { name: 'already published before below latest', event: 'workflow_dispatch', served: '1.2.3', latest: '1.2.4', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'below latest', event: 'workflow_dispatch', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    // Fixed before the resolver change: every subset, not just the reported alias failure.
    ...Array.from({ length: 8 }, (_, mask) => ({
      name: `registry subset ${mask}: ${names.filter((_, i) => (mask & (1 << i)) !== 0).join(',') || 'none'} served`,
      event: 'workflow_dispatch', present: names.filter((_, i) => (mask & (1 << i)) !== 0),
      ...(mask === 7 ? { rule: 'RELEASE_ALREADY_PUBLISHED' } : {}),
    })),
    ...['typecheck', 'lint', 'selftest'].map(gateFailure => ({ name: `alias recovery ${gateFailure} fails closed`, event: 'workflow_dispatch', present: names.slice(0, 2), gateFailure, exit: 73 })),
    { name: 'partial below latest', event: 'workflow_dispatch', present: names.slice(0, 2), latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease below stable latest', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.1', latest: '1.2.3', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease numeric ordering', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.10', latest: '1.2.3-rc.2' },
    { name: 'canonical latest absent', event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: '{"error":{"code":"E404"}}', queryExit: '1' },
    { name: 'npm 11 string view served', event: 'workflow_dispatch', present: [names[0]], querySpec: `${names[0]}@1.2.3`, queryReply: '"1.2.3"', queryExit: '0' },
    ...names.map(name => ({ name: `${name} npm 12 one-element array served`, event: 'workflow_dispatch', present: [name], querySpec: `${name}@1.2.3`, queryReply: '["1.2.3"]', queryExit: '0' })),
    { name: 'latest npm 12 one-element array', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.2"]', queryExit: '0' },
    { name: 'below latest npm 12 one-element array refuses', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.4"]', queryExit: '0', rule: 'RELEASE_TAG_BELOW_LATEST' },
    ...names.flatMap(name => [
      ...['EAI_AGAIN', 'ENOTFOUND', 'E401', 'E403', 'E500'].map(code => ({
        name: `${name} registry ${code} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: JSON.stringify({ error: { code } }), queryExit: '1', rule: 'RELEASE_REGISTRY_QUERY',
      })),
      ...[
        { label: 'E404 text', reply: 'transport failed with E404 in its text', exit: '1' },
        { label: 'E500 mentions E404', reply: '{"error":{"code":"E500","summary":"E404"}}', exit: '1' },
        { label: 'malformed success', reply: '{', exit: '0' },
        { label: 'wrong version', reply: '"1.2.2"', exit: '0' },
        { label: 'two-element array', reply: '["1.2.3","1.2.4"]', exit: '0' },
        { label: 'success with error body', reply: '{"error":{"code":"E404"}}', exit: '0' },
      ].map(response => ({
        name: `${name} ${response.label} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY',
      })),
    ]),
    ...[
      { label: 'transport', reply: '{"error":{"code":"EAI_AGAIN"}}', exit: '1' },
      { label: 'malformed', reply: 'not JSON', exit: '0' },
      { label: 'two-element array', reply: '["1.2.2","1.2.3"]', exit: '0' },
      { label: 'empty array', reply: '[]', exit: '0' },
      { label: 'non-string array element', reply: '[123]', exit: '0' },
      { label: 'wrong array version', reply: '["not-semver"]', exit: '0' },
      { label: 'object shape', reply: '{"version":"1.2.2"}', exit: '0' },
    ].map(response => ({ name: `latest ${response.label} is not absent`, event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY' })),

  ];
  const inspect = (text: string): { faults: string[]; rows: string[] } => {
    const faults: string[] = [];
    const rows: string[] = [];
    const wf = Bun.YAML.parse(text) as ReleaseWorkflow;
    const steps = wf.jobs?.target?.steps ?? [];
    const publicationSteps = wf.jobs?.publish?.steps ?? [];
    faults.push(...releaseGraphFaults(wf));
    const targetAt = steps.findIndex((step) => step.id === 'target');
    const target = steps[targetAt];
    if (target?.run === undefined) return { faults: ['no executable target'], rows };
    const checkoutAt = publicationSteps.findIndex((step) => (step.uses ?? '').startsWith('actions/checkout@'));
    if (checkoutAt === -1 || publicationSteps[checkoutAt]?.with?.ref !== pinned) faults.push('checkout must consume the verified push SHA with dispatch tag fallback after target');
    if (target.if !== undefined || target['continue-on-error'] !== undefined) faults.push('target refusal can be skipped or ignored');
    const publishes = publicationSteps.map((step, at) => ({ step, at })).filter(({ step }) => /\bnpm publish\b/.test(step.run ?? ''));
    if (publishes.length !== 1 + ALIASES.length || publishes.some(({ step, at }) => at <= checkoutAt || step.if !== undefined)) faults.push('every canonical and alias publish must follow the checked target and checkout under the publish condition');
    for (const scenario of scenarios) {
      writeFileSync(trace, '');
      const outputFile = join(mock, 'outputs.txt');
      writeFileSync(outputFile, '');
      const cutFile = join(mock, 'already-cut-tag.txt');
      const cutTag = scenario.cutTag ?? tag;
      const effectiveTag = (scenario.event ?? 'push') === 'workflow_dispatch' ? (scenario.inputTag ?? tag) : cutTag;
      const cut = `${cutTag}\n${commit}\n`;
      writeFileSync(cutFile, cut);
      writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: scenario.pkgVersion ?? effectiveTag.slice(1) }));
      const event = scenario.event ?? 'push';
      const sha = scenario.sha ?? commit;
      const env = {
        MOCK_NODE_EXECUTABLE: process.execPath,
        PATH: bin, MOCK_NAMES: `|${names.join('|')}|`, MOCK_TRACE: trace, MOCK_COMMIT: scenario.commit ?? commit, MOCK_HEAD: scenario.head ?? commit, MOCK_GIT_EXIT: scenario.gitExit ?? '0',
        MOCK_KIND: scenario.kind ?? 'commit', MOCK_OBJECT: object, MOCK_API_EXIT: scenario.apiExit ?? '0', MOCK_MAIN_STATUS: scenario.mainStatus ?? 'identical', MOCK_MAIN_EXIT: scenario.mainExit ?? '0',
        MOCK_PRESENT: `|${(scenario.present ?? (scenario.served ? names : [])).join('|')}|`, MOCK_LATEST: scenario.latest ?? '1.2.2',
        MOCK_GATE_FAILURE: scenario.gateFailure ?? '', MOCK_TARGET_VERSION: effectiveTag.slice(1), MOCK_QUERY_SPEC: scenario.querySpec ?? '', MOCK_QUERY_REPLY: scenario.queryReply ?? '', MOCK_QUERY_EXIT: scenario.queryExit ?? '1',
        EVENT: event, INPUT_TAG: scenario.inputTag ?? tag, INPUT_VERSION: scenario.inputVersion ?? '',
        REPO: 'mock/parts', GITHUB_SHA: sha, GITHUB_REF: scenario.ref ?? `refs/tags/${effectiveTag}`, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: outputFile, RUNNER_TEMP: 'mock-runner-temp',
      };
      const run = (body: string, stepEnv: Record<string, string> = {}) => spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', body], { cwd: mock, encoding: 'utf8', timeout: 5000, env: { ...env, ...stepEnv } });
      const resolved = run(target.run);
      const outputs = Object.fromEntries(readFileSync(outputFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split('=')));
      let exit = resolved.status;
      let output = `${resolved.stdout ?? ''}${resolved.stderr ?? ''}${resolved.error === undefined ? '' : String(resolved.error)}`;
      if (exit === 0 && outputs.publish === 'true') {
        const reader = publicationSteps.find((step) => step.id === 'publication-reader');
        const gated = run(reader?.run ?? 'exit 97', { TREE_VERDICT_TOOLS: 'mock-tooling', TREE_VERDICT_PATH: '' });
        exit = gated.status;
        output += `${gated.stdout ?? ''}${gated.stderr ?? ''}`;
        for (const { step } of exit === 0 ? publishes : []) {
          const stepEnv = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => {
            const field = /^\$\{\{ needs\.target\.outputs\.(\w+) \}\}$/.exec(String(value))?.[1];
            return [key, field === undefined ? String(value) : outputs[field] ?? ''];
          }));
          const ran = run(step.run ?? '', stepEnv);
          exit = ran.status;
          output += `${ran.stdout ?? ''}${ran.stderr ?? ''}${ran.error === undefined ? '' : String(ran.error)}`;
          if (exit !== 0) break;
        }
      }
      const calls = readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean);
      const published = calls.filter((line) => line.startsWith('npm publish '));
      const api = calls.filter((line) => line.startsWith('gh api '));
      const wantExit = scenario.exit ?? (scenario.rule === undefined ? 0 : 1);
      const missing = names.filter(name => !(scenario.present ?? (scenario.served ? names : [])).includes(name));
      const wantNames = wantExit === 0 ? missing : [];
      const wantPublished = wantNames.length;
      const publishedNames = published.map(line => {
        const tarball = /^npm publish mock-(.+)\.tgz /.exec(line)?.[1];
        return tarball === 'primary' ? names[0] : tarball ?? '(folder or unknown publish)';
      });
      if (JSON.stringify(publishedNames) !== JSON.stringify(wantNames)) faults.push(`${scenario.name}: published names ${JSON.stringify(publishedNames)}; required ${JSON.stringify(wantNames)}`);
      const packedNames = calls.filter(line => line.startsWith('bun scripts/alias_tarball.ts pack ')).map(line => /--name (\S+)/.exec(line)?.[1]);
      if (JSON.stringify(packedNames) !== JSON.stringify(wantNames.filter(name => name !== names[0]))) faults.push(`${scenario.name}: packed existing or wrong alias ${JSON.stringify(packedNames)}`);
      const canonicalPacks = calls.filter((line) => line === 'npm pack . --pack-destination .');
      if (canonicalPacks.length !== (wantNames.includes(names[0]) ? 1 : 0)) faults.push(`${scenario.name}: canonical pack count ${canonicalPacks.length}`);
      if (wantPublished > 0) {
        const gates = ['bun run typecheck', 'bun run lint', 'bun run selftest'];
        const firstPack = calls.findIndex((line) => line.startsWith('npm pack ') || line.startsWith('bun scripts/alias_tarball.ts pack '));
        if (gates.some((gate) => calls.filter((line) => line === gate).length !== 1 || calls.indexOf(gate) > firstPack)) faults.push(`${scenario.name}: publication reader must run each gate once before packing`);
      }
      if (exit !== wantExit || published.length !== wantPublished) faults.push(`${scenario.name}: exit ${exit}, publishes ${published.length}; required ${wantExit}/${wantPublished}; ${output}`);
      const beforeCommitApi = ['RELEASE_DISPATCH_INPUT', 'RELEASE_TAG_FORM', 'RELEASE_DISPATCH_REF'].includes(scenario.rule ?? '');
      const beforeCompareApi = beforeCommitApi || ['RELEASE_TAG_UNRESOLVED', 'PROVENANCE_SHA_MISMATCH'].includes(scenario.rule ?? '');
      const wantApi = scenario.apiReads === 0 || beforeCommitApi
        ? []
        : beforeCompareApi
          ? [`gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`]
          : [
              `gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`,
              `gh api repos/mock/parts/compare/refs%2Fheads%2Fmain...${commit} --jq .status`,
            ];
      if (JSON.stringify(api) !== JSON.stringify(wantApi)) faults.push(`${scenario.name}: unexpected API reads ${JSON.stringify(api)}; required ${JSON.stringify(wantApi)}`);
      if (scenario.rule !== undefined && !output.includes(`::error::${scenario.rule}:`)) faults.push(`${scenario.name}: missing named refusal ${scenario.rule}`);
      if (scenario.rule !== undefined && Object.keys(outputs).length !== 0) faults.push(`${scenario.name}: outputs emitted before refusal`);
      if (scenario.rule === rule && (!output.includes(scenario.head ?? sha) || !output.includes(commit) || !output.includes('the tag remains cut') || !output.includes(`gh workflow run release.yml --ref ${effectiveTag} -f tag=${effectiveTag}`))) faults.push(`${scenario.name}: refusal must name both SHAs and exact tag-ref recovery`);
      if (wantExit === 0 && JSON.stringify(outputs) !== JSON.stringify({ publish: 'true', tag: effectiveTag, sha: commit, ...Object.fromEntries(plans.map((plan, i) => [plan, missing.includes(names[i]) ? 'true' : 'false'])) })) faults.push(`${scenario.name}: wrong verified outputs ${JSON.stringify(outputs)}`);
      if (readFileSync(cutFile, 'utf8') !== cut) faults.push(`${scenario.name}: cut tag changed`);
      if (published.some((line) => !line.includes('--provenance'))) faults.push(`${scenario.name}: provenance dropped`);
      if (effectiveTag.includes('-') && published.some((line) => !line.endsWith('--tag rc'))) faults.push(`${scenario.name}: rc dist-tag dropped`);
      // Issue #977: one row per scenario, its exit and publishes only. With every scenario's calls and shell output this
      // detail was one 108,398-byte line, and `gh run view --log` stopped at it; a scenario that disagrees prints its
      // output in its fault above.
      rows.push(`${scenario.name}: exit ${exit}, publishes ${published.length}/${wantPublished}`);
    }
    return { faults, rows };
  };
  try {
    const standing = inspect(yml);
    const change = (from: string, to: string): string | null => yml.split(from).length === 2 ? yml.replace(from, to) : null;
    const plants = [
      { what: 'push ref prefix guard dropped', text: change('if [[ "${GITHUB_REF:-}" != refs/tags/* ]]; then', 'if false; then') },
      { what: 'tag form guard dropped', text: change('! printf \'%s\' "$tag" | grep -Eq', 'printf \'%s\' "$tag" | grep -Eq') },
      { what: 'workflow ref guard reversed', text: change('"${GITHUB_REF:-}" != "refs/tags/$tag"', '"${GITHUB_REF:-}" = "refs/tags/$tag"') },
      { what: 'SHA comparison reversed', text: change('"$GITHUB_SHA" != "$tag_sha"', '"$GITHUB_SHA" = "$tag_sha"') },
      { what: 'checked-out HEAD comparison reversed', text: change('"$head_sha" != "$tag_sha"', '"$head_sha" = "$tag_sha"') },
      { what: 'checked-out HEAD lookup failure ignored', text: change('if ! head_sha="$(git rev-parse HEAD)"', 'if head_sha="$(git rev-parse HEAD || echo ' + commit + ')"') },
      { what: 'lookup failure ignored', text: change('if ! tag_sha=', 'if tag_sha=') },
      { what: 'short SHA accepted', text: change('[[ ! "$tag_sha" =~ ^[0-9a-f]{40}$ ]]', '[[ ! "$tag_sha" =~ ^[0-9a-f]{7,40}$ ]]') },
      { what: 'short tag commit ref', text: change('commits/refs%2Ftags%2F$tag', 'commits/tags%2F$tag') },
      { what: 'tag object from refs API', text: change('commits/refs%2Ftags%2F$tag', 'git/ref/tags/$tag') },
      { what: 'main ancestry status check dropped', text: change('[ "$main_status" != identical ] && [ "$main_status" != behind ]', 'false') },
      { what: 'main ancestry accepts ahead commit', text: change('[ "$main_status" != behind ]', '[ "$main_status" != ahead ]') },
      { what: 'main compare failure ignored', text: change('if ! main_status=', 'if main_status=') },
      { what: 'package version check dropped', text: change('"$pkg_version" != "$version"', '"$pkg_version" = "$version"') },
      { what: 'publish output before comparison', text: change('if [ "$GITHUB_SHA" != "$tag_sha" ]; then', 'echo "publish=true" >> "$GITHUB_OUTPUT"; if [ "$GITHUB_SHA" != "$tag_sha" ]; then') },
      { what: 'checkout resolves mutable tag again', text: change(`ref: ${pinned}`, 'ref: ${{ needs.target.outputs.tag }}') },
      { what: 'recovery loses tag ref', text: yml.includes('release.yml --ref $tag -f tag=$tag') ? yml.replaceAll('release.yml --ref $tag -f tag=$tag', 'release.yml -f tag=$tag') : null },
      { what: 'target failure ignored', text: change('        id: target\n', '        id: target\n        continue-on-error: true\n') },
      { what: 'skip guards reversed', text: yml.includes('if [ "$PUBLISH_NAME" != true ]; then') ? yml.replaceAll('if [ "$PUBLISH_NAME" != true ]; then', 'if [ "$PUBLISH_NAME" = true ]; then') : null },
      { what: 'alias recovery loses tagged-tree gates', text: change('        run: node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"', '        run: echo removed-reader') },
      { what: 'canonical publish reverts to a folder', text: change('npm publish "$x" --provenance', 'npm publish --provenance') },
      { what: 'canonical pack writes another destination', text: change('npm pack . --pack-destination .', 'npm pack . --pack-destination elsewhere') },
      { what: 'alias plan fields swapped', text: change('PUBLISH_NAME: ${{ needs.target.outputs.rig_parts }}', 'PUBLISH_NAME: ${{ needs.target.outputs.spine_parts }}') },
      { what: 'registry failure accepted as absent', text: change('process.exit(v?.error?.code === "E404" ? 0 : 1);', 'process.exit(0);') },
      { what: 'registry version string-only parser rejects npm 12 array', text: change('const raw = JSON.parse(process.env.REGISTRY_REPLY); const v = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : null) : raw;', 'const v = JSON.parse(process.env.REGISTRY_REPLY);') },
      { what: 'registry version multi-element array takes first element', text: change('raw.length === 1 ? raw[0] : null', 'raw[0]') },
      { what: 'checkout SHA omitted', text: change('; echo "sha=$tag_sha" >> "$GITHUB_OUTPUT"', '') },
    ];
    const probes: string[] = [];
    const rows = [...standing.rows];
    for (const plant of plants) {
      if (plant.text === null || plant.text === yml) probes.push(`${plant.what}: no edit made`);
      else {
        const found = inspect(plant.text);
        if (found.faults.length === 0) probes.push(`${plant.what}: no fault fired`);
        // One row per mutant, with the affected scenario count and a sample of the first fault.
        const reds = [...new Set(found.faults.map((f) => scenarios.map((sc) => sc.name).filter((n) => f.startsWith(`${n}: `)).sort((a, b) => b.length - a.length)[0] ?? f.split(': ')[0]))];
        const redSummary = reds.length <= 4 ? reds.join(', ') : `${reds.slice(0, 4).join(', ')} (+${reds.length - 4} more)`;
        rows.push(`${plant.what}: ${found.faults.length} fault(s) in ${reds.length} scenario(s) (${redSummary}); first=${found.faults[0]?.slice(0, 160) ?? 'no fault'}`);
      }
    }
    const faults = [...standing.faults, ...probes];
    // Issue #977: keep each fault and each scenario or mutant on its own continuation line.
    const detail = [
      faults.length === 0 ? `${scenarios.length} shell scenarios and ${plants.length} mutants held` : `${faults.length} fault(s)`,
      ...faults,
      ...rows,
    ].map((line) => line.replaceAll('\n', '\\n')).join('\n          ');
    say('AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED', faults.length === 0, detail,
      'issue #653, #1262: unified tag push and dispatch validation requires a full commit SHA, matching run SHA and checked-out HEAD, protected-main ancestry, package.json version match, and registry/semver checks before any name is published');
  } finally { rmSync(mock, { recursive: true, force: true }); }
}

/**
 * The package's name (#222: the toolchain's npm scope), the command it installs — the package's name from 1.0.0-rc.1
 * to 1.5.3, published since as an alias — and the name it was published under before the first rename, spelled in
 * pieces so TY12 scans this file too.
 */
const PACKAGE_NAME = ['@rig-c', 'parts'].join('/');
const COMMAND_NAME = ['rig', 'parts'].join('-');
const FORMER_PACKAGE_NAME = ['spine', 'parts'].join('-');

/**
 * Spans that keep the former name wherever they appear: the examples repository, which was not renamed, and the spec
 * ids of the files authors write (requirements, scene, keypoints, bonemap) and this package writes (basis, scene
 * report). Those name a file format, not the tool, and a file written before the rename must still read.
 */
const FORMER_NAME_SPANS: readonly RegExp[] = [
  new RegExp(`${FORMER_PACKAGE_NAME}-examples`, 'g'),
  new RegExp(`${FORMER_PACKAGE_NAME}-(?:basis|bonemap|keypoints|requirements|scene-report|scene)/\\d+`, 'g'),
  ...aliasSpans(),
];

/**
 * The former name is also the alias every version is published under (RELEASING.md, *Two names, one tree*), which
 * is not a transition: it is spelled where it is introduced as the alias, where the pack step and the confirmation
 * name it, and where a cut confirms it on the registry — and nowhere else, so an install line or a command naming
 * it is still refused (AL06).
 */
function aliasSpans(): RegExp[] {
  return [
    new RegExp(`the alias \`?${FORMER_PACKAGE_NAME}\`?`, 'g'),
    new RegExp(`--(?:name|alias) ${FORMER_PACKAGE_NAME}(?![\\w-])`, 'g'),
    new RegExp(`npm view ${FORMER_PACKAGE_NAME} version`, 'g'),
  ];
}

/** Whole lines that keep the former name, by file, each with why; every one must still be found (`staleFormerNameLines`). */
const FORMER_NAME_LINES: ReadonlyArray<readonly [string, string, string]> = [
  ['package.json', `    "${FORMER_PACKAGE_NAME}": "./bin/${COMMAND_NAME}.cjs"`, 'the transition bin: the former command on the same launcher'],
  ['.gitignore', `/${FORMER_PACKAGE_NAME}-*.tgz`, 'npm pack in a checkout of a tag before the rename writes the tarball under the former name'],
  ['scripts/alias_tarball.ts', `export const ALIASES: readonly string[] = ['${COMMAND_NAME}', '${FORMER_PACKAGE_NAME}'];`, 'the one place a program reads the aliases the package is also published as (AL01)'],
  ['.github/workflows/release.yml', `          for name in ${[PACKAGE_NAME, COMMAND_NAME, FORMER_PACKAGE_NAME].join(' ')}; do`, 'the pre-checkout registry plan checks every publish name (AL09)'],
  ['.github/workflows/release.yml', `              case "$name" in ${PACKAGE_NAME}) canonical=true;; ${COMMAND_NAME}) rig_parts=true;; ${FORMER_PACKAGE_NAME}) spine_parts=true;; esac`, 'the registry plan maps each missing name to its own publish flag (AL09)'],

];

/** The lines of one file that name the former package outside every allowance, as `file:line: text`. */
function formerNameLines(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(FORMER_PACKAGE_NAME)) return [];
  const kept = new Set(FORMER_NAME_LINES.filter(([f]) => f === file).map(([, line]) => line));
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (kept.has(line)) return;
    const rest = FORMER_NAME_SPANS.reduce((l, span) => l.replace(span, ''), line);
    if (rest.includes(FORMER_PACKAGE_NAME)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

/**
 * The lines of one file whose install command names the command's name as the package (`npm install -g <command>`,
 * `bun add -d <command>`, `bunx <command>`), as `file:line: text`. The command keeps its name and so does the alias,
 * but an install line spells the package's name (#222); a command line (`<command> build …`) is not an install line.
 */
function installLineHits(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(COMMAND_NAME)) return [];
  const install = new RegExp(`(?:\\b(?:npm|pnpm|yarn|bun) (?:i|install|add)|\\bbunx|\\bnpx)(?: +-[\\w-]+)* +${COMMAND_NAME}(?![\\w-])`);
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (install.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

// ---------------------------------------------------------------------------
// the stability statement, held to the code it describes (TY13, TY14)
// ---------------------------------------------------------------------------

/** The page that states what 1.0.0-rc.1 holds stable (issue #126 item 7). */
const STABILITY_DOC = 'docs/STABILITY.md';

// ---------------------------------------------------------------------------
// the guide's ledger, held to what the source can print (TY16, TY17; issue #343)
// ---------------------------------------------------------------------------

/** Include local runtime adapters reached from cli.ts/src without scanning unrelated test tools. */
function runtimeRuleSources(text: ReadonlyArray<readonly [string, string]>): Array<readonly [string, string]> {
  const available = new Map(text);
  const selected = new Set(text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts'))).map(([f]) => f));
  for (const file of selected) {
    const sf = ts.createSourceFile(file, available.get(file) ?? '', ts.ScriptTarget.Latest, true);
    for (const statement of sf.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
      const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause;
      if (bindings !== undefined && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) && bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly) && !(ts.isImportDeclaration(statement) && statement.importClause?.name !== undefined)) continue;
      const specifier = statement.moduleSpecifier;
      if (specifier === undefined || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue;
      const dependency = join(dirname(file), specifier.text).split(sep).join('/');
      if (dependency.endsWith('.ts') && available.has(dependency)) selected.add(dependency);
    }
  }
  return text.filter(([file]) => selected.has(file));
}

/**
 * Names the source spells in an upper-snake string but never prints at the
 * head of a line, so the guide owes them no row: rig-c's mesh-report row codes
 * (`MQ_…`), which `src/automesh.ts` and its kin read off rig-c's report; rig-c's
 * assertion names (`A47_…`), which `src/requirements.ts` matches in rigc's
 * lines; and the envelope stop codes (`ENVELOPE_…`), printed only inside a
 * mesh row's `residual not measurable: <bone> <CODE>` clause
 * (`src/autoenvelope.ts`). Each is a prefix with its reason, so a new name
 * under it is read the same way, and nothing else is let through.
 */
const READ_NOT_PRINTED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^MQ_/, "rig-c's mesh-report row codes, read off its report"],
  [/^A\d+_/, "rig-c's assertion names, matched in rigc's lines"],
  [/^ENVELOPE_/, "the envelope stop codes, printed inside a mesh row's clause, never at a line's head"],
];

/** A rule name as the source spells one in a code: at least one underscore, so `PASS` and `FAIL` are not names. */
const SOURCE_RULE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

/**
 * Every rule name the source can print at the head of a line, read from the
 * TypeScript syntax tree of each file (so comments are never read):
 * 1. a string literal, or a template with no substitution, that is a
 *    {@link SOURCE_RULE} name — a problem's `code`, a check line's name, a
 *    `WARN` rule — unless {@link READ_NOT_PRINTED} names its prefix;
 * 2. a problem's `code:` written as a name's head and one constant,
 *    `` code: `CHECK_${FOLD_LINE}` ``, with the constant resolved to its literal
 *    anywhere in the sources (one that does not resolve is an `unread` fault,
 *    never skipped);
 * 3. the rule a literal `FAIL  RULE:` line head spells (`USAGE`, `NOT_IMPLEMENTED`).
 */
function emittableRules(sources: ReadonlyArray<readonly [string, string]>): { names: Map<string, string[]>; unread: string[] } {
  const names = new Map<string, string[]>();
  const unread: string[] = [];
  const consts = new Map<string, string>();
  const trees = sources.map(([f, t]) => [f, ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true)] as const);
  const each = (n: ts.Node, visit: (x: ts.Node) => void): void => {
    visit(n);
    n.forEachChild((c) => each(c, visit));
  };
  for (const [, sf] of trees) {
    each(sf, (n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) consts.set(n.name.text, n.initializer.text);
    });
  }
  const add = (name: string, at: string): void => {
    if (READ_NOT_PRINTED.some(([re]) => re.test(name))) return;
    names.set(name, [...(names.get(name) ?? []), at]);
  };
  for (const [f, sf] of trees) {
    each(sf, (n) => {
      const at = `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (SOURCE_RULE.test(n.text)) add(n.text, at);
        for (const m of n.text.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
      } else if (ts.isTemplateExpression(n)) {
        for (const part of [n.head.text, ...n.templateSpans.map((s) => s.literal.text)]) for (const m of part.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
        const span = n.templateSpans[0];
        const isCode = ts.isPropertyAssignment(n.parent) && ts.isIdentifier(n.parent.name) && n.parent.name.text === 'code';
        if (isCode && n.templateSpans.length === 1 && /^[A-Z][A-Z0-9_]*_$/.test(n.head.text) && span.literal.text === '') {
          const value = ts.isIdentifier(span.expression) ? consts.get(span.expression.text) : undefined;
          if (value !== undefined && SOURCE_RULE.test(`${n.head.text}${value}`)) add(`${n.head.text}${value}`, at);
          else unread.push(`${at} ${n.getText()}`);
        }
      }
    });
  }
  return { names, unread };
}

/**
 * The codes rig-c's mesh library throws (`MeshReductionError`), which this
 * package quotes inside its own lines — `AUTO_MESH_INPUT`, `AUTO_MESH_MOTION_INPUT`,
 * `MESH_DRAFT_COMPARE` and an automatic mesh's residual clause — so their rows
 * are this package's guide's (HQ's ruling on issue #343). Read from the
 * installed rig-c's syntax tree: each file that throws one, every string
 * literal handed as the first argument to `new MeshReductionError(…)` or to the
 * file's own thrower `refuse(…)`. Empty unless the sources catch the error by
 * name, since only then is a code quoted.
 */
function quotedRigcCodes(rigc: ReadonlyArray<readonly [string, string]>, sources: ReadonlyArray<readonly [string, string]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!sources.some(([, t]) => /instanceof MeshReductionError\b/.test(t))) return out;
  for (const [f, t] of rigc) {
    if (!t.includes('new MeshReductionError(')) continue;
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const callee = ts.isCallExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : ts.isNewExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : null;
      const first = (ts.isCallExpression(n) || ts.isNewExpression(n)) ? n.arguments?.[0] : undefined;
      if ((callee === 'refuse' || callee === 'MeshReductionError') && first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && SOURCE_RULE.test(first.text)) {
        out.set(first.text, [...(out.get(first.text) ?? []), `rig-c ${f}:${sf.getLineAndCharacterOfPosition(first.getStart()).line + 1}`]);
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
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

/** What is wrong between the names the source can print (rig-c's quoted mesh codes among them) and the guide's ledger rows, one sentence each. */
function ledgerDrift(sources: ReadonlyArray<readonly [string, string]>, guide: string, rigc: ReadonlyArray<readonly [string, string]> = []): { faults: string[]; emitted: number; named: number; rows: number; quoted: number } {
  const { names, unread } = emittableRules(sources);
  const quoted = quotedRigcCodes(rigc, sources);
  for (const [n, at] of quoted) names.set(n, [...(names.get(n) ?? []), ...at]);
  const rows = ledgerRows(guide);
  const onRows = new Map<string, number[]>();
  for (const r of rows) for (const n of r.names) onRows.set(n, [...(onRows.get(n) ?? []), r.line]);
  const faults = [
    ...unread.map((u) => `a name template whose constant does not resolve: ${u}`),
    ...[...names.keys()].sort().filter((n) => !onRows.has(n)).map((n) => `${n} is printed by ${names.get(n)?.[0]} and no row names it`),
    ...[...onRows.keys()].sort().filter((n) => !names.has(n)).map((n) => `${n} is named by the row at line ${onRows.get(n)?.join(', ')} and the source cannot print it`),
    ...[...onRows].filter(([, ls]) => ls.length > 1).map(([n, ls]) => `${n} is named by ${ls.length} rows, at lines ${ls.join(', ')}; one is required`),
    ...rows.filter((r) => r.anchors.join() !== r.names.join()).map((r) => `the row at line ${r.line} names ${r.names.join(', ')} and its first cell starts with the anchor(s) ${r.anchors.join(', ') || 'none'}; <a id="NAME"></a> for each name, in order, is required`),
  ];
  return { faults, emitted: names.size, named: onRows.size, rows: rows.length, quoted: quoted.size };
}

/**
 * The FAIL lines the source prints without the guide's pointer: a string or
 * template holding `FAIL  ` (two spaces, a line's head) outside `failLine` in
 * `src/errors.ts`, unless the same template ends with `guidePointer(…)`.
 */
function pointerless(sources: ReadonlyArray<readonly [string, string]>): string[] {
  const out: string[] = [];
  for (const [f, t] of sources) {
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const holds = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text.includes('FAIL  ') : ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].some((x) => x.includes('FAIL  ')) : false;
      if (holds) {
        const inFailLine = f === 'src/errors.ts' && ts.findAncestor(n, (a) => ts.isFunctionDeclaration(a) && a.name?.text === 'failLine') !== undefined;
        const last = ts.isTemplateExpression(n) ? n.templateSpans[n.templateSpans.length - 1] : undefined;
        const ends = last !== undefined && last.literal.text === '' && ts.isCallExpression(last.expression) && ts.isIdentifier(last.expression.expression) && last.expression.expression.text === 'guidePointer';
        if (!inFailLine && !ends) out.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        return;
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
}


/** The text between `<!-- stable:<name> -->` and `<!-- /stable:<name> -->`, or null when either marker is missing. */
function stableBlock(doc: string, name: string): string | null {
  const open = `<!-- stable:${name} -->`;
  const close = `<!-- /stable:${name} -->`;
  const from = doc.indexOf(open);
  const to = from < 0 ? -1 : doc.indexOf(close, from + open.length);
  return from < 0 || to < 0 ? null : doc.slice(from + open.length, to);
}

/** `a` less `b`, each named with `what`. */
function oneWay(a: readonly string[], b: readonly string[], what: (x: string) => string): string[] {
  return a.filter((x) => !b.includes(x)).map(what);
}

/** Every difference between the page's command table and `cli.ts`, in both directions; empty when they agree. */
function commandDrift(cli: string, doc: string): string[] {
  const block = stableBlock(doc, 'commands');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->`];
  const rows = block.split('\n').filter((l) => l.startsWith('|') && !l.startsWith('| command |') && !l.startsWith('| ---'));
  const unread = rows.filter((l) => !/^\| (`[a-z][a-z-]*`|\(none\)) \|/.test(l));
  const commands = sortedUnique(rows.map((l) => /^\| `([a-z][a-z-]*)` \|/.exec(l)?.[1]).filter((c): c is string => c !== undefined));
  const flags = sortedUnique([...block.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map((m) => m[1]));
  const cliSide = cliSurface(cli);
  // TAKES is the parser's own flag table. Repeated modes share a command;
  // comfy's two subcommands keep separate rows.
  const listed = new Map<string, string[]>();
  for (const row of rows) {
    const command = /^\| `([a-z][a-z-]*)` \|/.exec(row)?.[1];
    if (command === undefined) continue;
    const key = command === 'comfy' ? `comfy ${/^\| `comfy` \| `([^`]+)`/.exec(row)?.[1] ?? ''}` : command;
    listed.set(key, sortedUnique([...(listed.get(key) ?? []), ...[...row.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map(m => m[1])]));
  }
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1];
  const pairFaults: string[] = takes === undefined ? ['cli.ts holds no readable TAKES table'] : [];
  for (const row of takes?.split('\n').filter(l => l.trim() !== '') ?? []) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) { pairFaults.push(`a TAKES row the reader cannot read: ${row.trim().slice(0, 60)}`); continue; }
    const command = parsed[1] ?? parsed[2];
    const accepted = sortedUnique([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map(m => m[1]));
    const named = listed.get(command) ?? [];
    pairFaults.push(
      ...oneWay(accepted, named, f => `command ${command} accepts ${f} and its row does not list it`),
      ...oneWay(named, accepted, f => `command ${command} lists ${f} and does not accept it`),
    );
  }
  return [
    ...pairFaults,
    ...unread.map((l) => `a row the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(cliSide.commands, commands, (c) => `command ${c} is in cli.ts and not in the table`),
    ...oneWay(commands, cliSide.commands, (c) => `command ${c} is in the table and not in cli.ts`),
    ...oneWay(cliSide.flags, flags, (f) => `flag ${f} is in cli.ts and not in the table`),
    ...oneWay(flags, cliSide.flags, (f) => `flag ${f} is in the table and not in cli.ts`),
  ];
}

function githubHeadingSlug(rawHeading: string): string {
  return rawHeading
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s/g, '-');
}

function skillRouterFaults(
  skillFile: string,
  skillText: string,
  cli: string,
  tracked: ReadonlyArray<readonly [string, string]>,
  shippedAllowlist: readonly string[],
): { commands: number; flags: number; links: number; faults: string[] } {
  const faults: string[] = [];
  const cliSide = cliSurface(cli);
  const validCommands = new Set<string>(cliSide.commands);
  const validFlags = new Set<string>(cliSide.flags);
  const commandFlags = new Map<string, Set<string>>();
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1] ?? '';
  for (const row of takes.split('\n').filter((l) => l.trim() !== '')) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) continue;
    const key = parsed[1] ?? parsed[2];
    const accepted = new Set([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1]));
    commandFlags.set(key, accepted);
    validCommands.add(key);
  }
  const trackedMap = new Map<string, string>(tracked);
  const isShipped = (p: string): boolean =>
    shippedAllowlist.some((entry) => {
      const clean = entry.replace(/\/+$/, '');
      return p === clean || p.startsWith(`${clean}/`);
    });

  // Skip YAML frontmatter on lines 1..closing `---`.
  const lines = skillText.split('\n');
  let bodyStart = 0;
  if (lines[0] === '---') {
    const closeIdx = lines.indexOf('---', 1);
    if (closeIdx > 0) bodyStart = closeIdx + 1;
  }
  const bodyLines = lines.map((l, i) => (i < bodyStart ? '' : l));
  const bodyJoined = bodyLines.join('\n');

  let commands = 0;
  let flags = 0;
  let links = 0;

  for (const m of bodyJoined.matchAll(/`([^`]+)`/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const span = m[1].replace(/\s+/g, ' ').trim();
    const spelled =
      /^(?:rig-parts\s+(comfy\s+[a-z][a-z-]*|[a-z][a-z-]*)\b|(comfy\s+[a-z][a-z-]*)\b|(?!rig-parts\b|npm\b|bun\b|bunx\b)([a-z][a-z-]*)(?=\s+--[a-z]))/.exec(
        span,
      );
    const cmd = spelled === null ? null : (spelled[1] ?? spelled[2] ?? spelled[3] ?? null);
    if (cmd !== null) {
      commands++;
      if (!validCommands.has(cmd)) {
        faults.push(
          `${skillFile}:${line} spells \`${span.startsWith('rig-parts') ? `rig-parts ${cmd}` : cmd}\`, and cli.ts offers ${[...validCommands].sort().join(', ')}`,
        );
      }
    }
    for (const fm of span.matchAll(/(?:^|\s)(--[a-z0-9][a-z0-9-]*)\b/g)) {
      const flag = fm[1];
      flags++;
      const cmdSet = cmd !== null ? commandFlags.get(cmd) : undefined;
      if (cmd !== null && cmdSet !== undefined && !cmdSet.has(flag)) {
        faults.push(
          `${skillFile}:${line} spells \`${flag}\` on \`${cmd.startsWith('comfy ') ? cmd : `rig-parts ${cmd}`}\`, which takes ${[...cmdSet].sort().join(', ')}`,
        );
      }
      if (!validFlags.has(flag)) {
        faults.push(`${skillFile}:${line} spells \`${flag}\`, and no rig-parts command takes that flag`);
      }
    }
  }

  for (const m of bodyJoined.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const href = m[1].trim();
    const repoMatch = /^https:\/\/github\.com\/rig-c\/parts\/blob\/main\/([^#]+)(?:#(.+))?$/.exec(href);
    const relMatch = /^https?:\/\//.test(href) ? null : /^([^#]+)(?:#(.+))?$/.exec(href);
    const resolved = repoMatch ?? relMatch;
    if (resolved === null) continue;
    links++;
    const targetPath = resolved[1];
    const anchor = resolved[2];
    const targetContent = trackedMap.get(targetPath);
    if (targetContent === undefined || !isShipped(targetPath)) {
      faults.push(`${skillFile}:${line} links \`${targetPath}\`, which is not a tracked and shipped file`);
      continue;
    }
    if (anchor !== undefined) {
      const slugs = new Set<string>();
      for (const tl of targetContent.split('\n')) {
        const hm = /^#{1,6}\s+(.*)$/.exec(tl);
        if (hm !== null) slugs.add(githubHeadingSlug(hm[1]));
        for (const am of tl.matchAll(/<a\s+id="([^"]+)"\s*><\/a>/g)) slugs.add(am[1]);
      }
      if (!slugs.has(anchor)) {
        faults.push(`${skillFile}:${line} links \`${targetPath}#${anchor}\`, and \`${targetPath}\` has no heading or anchor \`#${anchor}\``);
      }
    }
  }

  return { commands, flags, links, faults };
}

/** The quoted identifiers in a piece of source. */
const quotedNames = (src: string): string[] => [...src.matchAll(/'([A-Za-z_][A-Za-z0-9_]*)'/g)].map((m) => m[1]);

/** The text of the call whose `(` is at `open`, without its parentheses, or null when it never closes. */
function callArguments(src: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

/** A call's arguments split at its top-level commas. */
function topLevelArguments(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(args.slice(from, i));
      from = i + 1;
    }
  }
  out.push(args.slice(from));
  return out;
}

/**
 * The field names the config loader spells: every key list handed to `c.object(path, value, required, optional)`
 * in `src/config.ts`, with the constants those lists name resolved from their declarations — `TOP_KEYS`,
 * `GENERATION_REQUIRED`, a region's shape fields (`own`), and the required lists derived from `CONFIG_REQUIRES`.
 * A key list naming anything else is `unread`, so a new object check cannot pass unseen.
 */
function loaderFieldNames(src: string): { names: string[]; unread: string[]; calls: number } {
  const arrayOf = (name: string): string[] => quotedNames(new RegExp(`const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(src)?.[1] ?? '');
  const shapes = [...src.matchAll(/const own = ([^;]*);/g)].flatMap((m) => [...m[1].matchAll(/\[([^\]]*)\]/g)].flatMap((a) => quotedNames(a[1])));
  const requires = /CONFIG_REQUIRES\b[^=]*=\s*\{([^}]*)\}/.exec(src)?.[1] ?? '';
  const required = [...requires.matchAll(/'([A-Za-z_][\w.]*)'/g)].map((m) => m[1].split('.').pop() as string);
  const topKeys = arrayOf('CONFIG_SECTIONS').length > 0 ? arrayOf('CONFIG_SECTIONS') : arrayOf('TOP_KEYS');
  const resolves: Record<string, string[]> = { CONFIG_SECTIONS: topKeys, TOP_KEYS: topKeys, GENERATION_REQUIRED: arrayOf('GENERATION_REQUIRED'), own: shapes, required, sectionRequired: required };
  const glue = new Set(['door', 'filter', 'includes', 'k']);
  const names: string[] = [];
  const unread: string[] = [];
  let calls = 0;
  for (const m of src.matchAll(/\bc\.object\(/g)) {
    const args = callArguments(src, (m.index ?? 0) + m[0].length - 1);
    const lists = args === null ? null : topLevelArguments(args).slice(2);
    if (lists === null || lists.length !== 2) {
      unread.push(`a c.object call at offset ${m.index ?? 0} whose key lists cannot be read`);
      continue;
    }
    calls++;
    for (const list of lists) {
      names.push(...quotedNames(list));
      for (const id of list.replace(/'[^']*'/g, '').match(/[A-Za-z_$][\w$]*/g) ?? []) {
        if (id in resolves) names.push(...resolves[id]);
        else if (!glue.has(id)) unread.push(`a key list names ${id}, which this reader does not resolve: ${list.trim().slice(0, 60)}`);
      }
    }
  }
  return { names: sortedUnique(names), unread: sortedUnique(unread), calls };
}

/** Every difference between the page's config field list and the loader, in both directions; empty when they agree. */
function fieldDrift(loader: string, doc: string): string[] {
  const block = stableBlock(doc, 'config');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:config --> and <!-- /stable:config -->`];
  const lines = block.split('\n').filter((l) => l.trim() !== '');
  const unreadLines = lines.filter((l) => !l.startsWith('- **'));
  const listed = sortedUnique(lines.filter((l) => l.startsWith('- **')).flatMap((l) => [...l.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1])));
  const read = loaderFieldNames(loader);
  return [
    ...read.unread,
    ...unreadLines.map((l) => `a line of the list the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(read.names, listed, (f) => `field ${f} is in the loader and not in the list`),
    ...oneWay(listed, read.names, (f) => `field ${f} is in the list and not in the loader`),
  ];
}

/** The kept lines of `FORMER_NAME_LINES` whose file no longer holds them, so an allowance cannot outlive its line. */
function staleFormerNameLines(files: ReadonlyArray<readonly [string, string]>): string[] {
  return FORMER_NAME_LINES.filter(([file, line]) => !(files.find(([f]) => f === file)?.[1] ?? '').split('\n').includes(line)).map(([file, line]) => `${file}: ${line.trim()}`);
}

export { runDocumentReadCases, runTreeSuite, TEXT_FILE, treeFiles, treeGuideCase };
