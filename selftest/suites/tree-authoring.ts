import { join } from 'node:path';
import ts from 'typescript-api';
import { runReadmePolicyChecks } from '../../scripts/readme_policy.ts';
import {
  barsNotMet,
  checkStatuses,
  requirementsNotPass,
  type CheckFigures,
  FOLD_LINE,
  MOTION_SEAM_LINE,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
} from '../../src/check.ts';
import { failLine as printedFailLine } from '../../src/errors.ts';
import { PROPOSAL_CONFIG_SECTIONS } from '../../src/propose.ts';
import { AUTOMATIC_WRITERS as AW817 } from '../../src/provenance.ts';
import { jsonDifferences } from '../../tools/auto_spacing_survey.ts';
import type { CheckBarId, FixtureCaseReporter } from '../../selftest.ts';
import { sourceBeforeScissors } from './tree-headings.ts';
import { pointerless } from './tree-ledger.ts';
import { STABILITY_DOC } from './tree-stability.ts';

type AuthoringDependencies = Pick<typeof import('../../selftest.ts'),
  | 'ROOT' | 'CHECK_SKIP_REASONS' | 'OLD_README_PASTE_LINE'
  | 'checkBarIs' | 'checkBarOutcomes' | 'checkLegacyProjection' | 'checkOutcomeFaults'
  | 'failedCheckBars' | 'foldDocLineFaults' | 'pasteSites' | 'plantedFeetRecipeFixture'
  | 'readJsonFile' | 'seamDocBullet' | 'seamDocFaults' | 'seamExampleFaults'
>;

type GuideReading = {
  guideSources: ReadonlyArray<readonly [string, string]>;
  guideText: string;
  rowLine: (name: string) => string;
};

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
function feetRecipeFaults(plantedFeetRecipeFixture: AuthoringDependencies['plantedFeetRecipeFixture'], file: string, guide: string): string[] {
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
function pasteListFaults(pasteSites: AuthoringDependencies['pasteSites'], docs: ReadonlyArray<readonly [string, string]>, sections: readonly string[]): string[] {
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

export function runTreeAuthoringCases(
  text: ReadonlyArray<readonly [string, string]>,
  say: FixtureCaseReporter,
  { guideSources, guideText, rowLine }: GuideReading,
  {
    ROOT, CHECK_SKIP_REASONS, OLD_README_PASTE_LINE,
    checkBarIs, checkBarOutcomes, checkLegacyProjection, checkOutcomeFaults,
    failedCheckBars, foldDocLineFaults, pasteSites, plantedFeetRecipeFixture,
    readJsonFile, seamDocBullet, seamDocFaults, seamExampleFaults,
  }: AuthoringDependencies,
): string {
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
  const drift18 = pasteListFaults(pasteSites, text, sections18);
  const sites18 = text.filter(([f]) => f.endsWith('.md') && f !== 'CHANGELOG.md').flatMap(([f, t]) => pasteSites(t).map((s) => `${f}:${s.line}`));
  const readmeText = text.find(([f]) => f === 'README.md')?.[1] ?? '';
  const readmeSite = pasteSites(readmeText)[0];
  const readmeLine = readmeSite === undefined ? '' : readmeText.split('\n')[readmeSite.line - 1];
  const withDoc = (f: string, edit: (t: string) => string): Array<readonly [string, string]> => text.map(([g, t]) => [g, g === f ? edit(t) : t] as const);
  const plants18 = [
    pasteListFaults(pasteSites, withDoc('README.md', (t) => t.replace(readmeLine, OLD_README_PASTE_LINE)), sections18),
    pasteListFaults(pasteSites, withDoc('skills/rig-parts/SKILL.md', (t) => t.replace(/\bcopy `bones`/, 'take `bones`')), sections18),
    pasteListFaults(pasteSites, [...text, ['examples/plant/README.md', 'Copy `motion`, `bones`, `meshes`, `regions`, `limbs`, `constraints`, `turn`, `motion_seams` and `proposed_rig_scale` into the config.\n']], sections18),
    pasteListFaults(pasteSites, [...text, ['examples/plant/README.md', 'Paste `bones`, `meshes`, `regions`, `limbs`, `motion`, `constraints`, `turn`, `motion_seams`, `proposed_rig_scale` and `notes` into the config.\n']], sections18),
    pasteListFaults(pasteSites, [...text.filter(([f]) => f !== 'CHANGELOG.md'), ['CHANGELOG.md', `${OLD_README_PASTE_LINE}\n`], ['examples/plant/README.md', 'paste `plan` and `extend_below_crop` into `config.assemble`\n']], sections18),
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
  const recipe21 = feetRecipeFaults(plantedFeetRecipeFixture, file21, guide21), firstRecipe21 = feetRecipeBlocks(guide21)[0] ?? '';
  const recipeAt21 = guide21.indexOf(firstRecipe21, guide21.indexOf(FEET_HEADING));
  const parent21 = recipeJsonField(firstRecipe21, 'bones[3].parent');
  const lineRecipe21 = guide21.slice(0, recipeAt21 + (parent21?.from ?? 0)).split('\n').length;
  const staleRecipeText21 = parent21 === null ? guide21 : guide21.slice(0, recipeAt21 + parent21.from) + JSON.stringify('leg_r1') + guide21.slice(recipeAt21 + parent21.to);
  const staleRecipe21 = feetRecipeFaults(plantedFeetRecipeFixture, file21, staleRecipeText21);
  const missingRecipe21 = feetRecipeFaults(plantedFeetRecipeFixture, file21, guide21.replace(FEET_HEADING, '### Removed recipe'));
  const invalidRecipe21 = feetRecipeFaults(plantedFeetRecipeFixture, file21, guide21.replace(firstRecipe21, '{'));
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
  return skill24;
}
