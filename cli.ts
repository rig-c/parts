#!/usr/bin/env bun
import { cliHelp } from './src/cli-help.ts';
import { assemblyChangeDetail, assemblyConfigChanges } from './src/assembly-reading.ts';
import { diffComponentsCommand } from './src/diffcomponents.ts';
import { diffDraftsCommand } from './src/diffdrafts.ts';
import { applyTakenLayers } from './src/takelayers.ts';
import { applyDepth, bindDepthMap, type DepthPlacementTurnCheck, prepareDepth, stageDepthPlacement } from './src/depthworkflow.ts';
import { depthMapFail } from './src/depthmaps.ts';
import { modelArrayMap, serializeModelArrayMap } from './src/modelarray.ts';
import { externalReceipt } from './src/externalreceipt.ts';
import { BUST_POINT_SHAPE_FIELDS, bustShapeClause, type BustSidecar, effectiveBustShape, planBustLandmarks, readBustSidecar, stageBustLandmarks, stageReplacements, type StagedBustLandmarks } from './src/bustlandmarks.ts';
import { writeEditedPart } from './tools/edited-part-cli.ts';
import { replaceParts } from './src/replaceparts.ts';
/**
 * rig-parts — one painting and its See-through layers in, Spine-ready parts
 * and rig specs out, verified through rig-c.
 *
 * Every command prints named, numeric findings and nothing else an agent has
 * to interpret: a refusal is a `FAIL` line naming the rule, the object, the
 * value found and the value required. Exit codes are part of that interface:
 *
 *   0  the command did what it says
 *   1  it refused its input — every refusal is printed as a FAIL line
 *   2  a usage error, or a command this version does not implement
 */
import { runBuildProcess, processRigcRunner as rigcRunner } from './tools/build-process.ts';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { headGarmentOverlaps, headGarmentWarning, PROJECT_RULES, type ProjectRule, proposeFields, proposePlan, proposeSinglePlan, SEAM_RULES, type SeamRule } from './src/assemble.ts';
import { proposeNeck } from './tools/neck-propose.ts';
import { parseAltArg } from './tools/alternate-cli.ts';
import { type AlternateCliInput, assembleStage, build, BUILD_OWNS, BUILD_OWNS_FILES, checkStage, checkWrote, emitFillMasksStage, ERROR_MAP_FILE, loopStage, readRuns, readSource, rigStage, suppliedCheckFlag } from './src/build.ts';
import { DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, findRigc, LOOP_SEAM_BAR_UNMET, type LoopSeamRequest, PACK_SHAPES, type PackShape, PAGE_EDGES, type PageEdges, parsePageSize, rigcRanClause } from './src/check.ts';
import { checkClipStretch } from './src/clipstretch.ts';
import { ComfyClient, resolveHost, runBackground, runMatte, runPainting, runSeeThrough } from './src/comfy/index.ts';
import { coreCfg, DEFAULT_GROW_PX, runForeground } from './src/plate.ts';
import { type CharacterConfig, loadClothConfig, loadConfig, loadEarlyConfig, loadPaintConfig } from './src/config.ts';
import { type ConfigWritePatch, onlyMissingAttachments } from './src/configwrite.ts';
import { configWriteLines, type ConfigWriteTarget, readConfigWriteTarget, separateConfigWriteTarget, stageConfigWrite, type StagedConfigWrite } from './tools/configwrite.ts';
import { failLine, guidePointer, PartsError, type Problem, problemLine } from './src/errors.ts';
import { GUIDE_DOC, type GuideAnswer, guideRule, guideSection } from './src/guide.ts';
import { proposeHeadBox, type Box } from './src/headbox.ts';
import { headCropPreflight, headCropPreflightLines } from './src/headcroppreflight.ts';
import { makeInputs } from './src/inputs.ts';
import { idleKeysOf, isIdleKeys } from './src/rig.ts';
import { bodyCoreBox, bodyOpaqueBox, CORE_ALPHA, depthSkipLine, exportLayers, figuresPhrase, hiddenLayerLine, implausibleRules, layerCoreBox, layerFigures, layerOpaqueBox, type LayerSet, layerSetDiff, type OpaqueBox, OPAQUE_ALPHA_ABOVE, pct, readLayers, readLayersForExport, readWrapperLayers, ruleSummary, templateLayerNames, templatePsdBytes, times } from './src/layers.ts';
import { checkImageSize, choosePerson, loadKeypoints, loadKeypointsWithBytes, type RigJoints, toRigJoints } from './src/keypoints.ts';
import { checkPartsStage } from './src/partscheck.ts';
import { withinPartsPath } from './src/partsfiles.ts';
import { basisLines, branchSqueezeLine, bustCleavage, checkProposal, compare, compareLines, DEFAULT_GRID_RULE, draftTurn, drawLandmarks, GRID_RULES, type GridRule, type BustDraft, type Proposal, type DraftLintFinding, lint, lintLine, type PartSet, PROPOSAL_CONFIG_SECTIONS, proposalAsConfig, proposeWithBasis, readBustLandmarks, readPartSet, serializeProposal, withTurn, WRIST_ON_PART_PX } from './src/propose.ts';
import { BASIS_FILE, basisFile, basisLine, coverageLines, legChainChoice, serializeBasis } from './src/diagnostics.ts';
import { meshDraftStage, MORE_TRIANGLES_FLAG, relativeConfigPaths } from './src/meshdraft.ts';
import { meshStatsStage } from './src/meshstats.ts';
import { chainsLeftBehind, clothConfigEdits, editPaths, plainCount, previousCount, writtenClothConfig } from './src/clothconfig.ts';
import { remeshStage } from './src/remesh.ts';
import { retuneStage } from './src/retune.ts';
import { checkPainting, isPaintingForm, paintingFormOf } from './src/paintcheck.ts';
import { decodePngBytes, readPng, writePng } from './src/raster/png.ts';
import { replacementTreeDigest } from './src/replacementrecord.ts';
import { clearComposeSeams, readComposeSeamRequest, verifyComposeSeams } from './src/compose-seams.ts';
import { clearComposeRefusal, type ComposeInput, composeStage, isComposePreviewWithLoopSeam } from './src/scene.ts';
import { buildSheet, defaultCaption, type Tile, tilesFrom } from './src/sheet.ts';
import { loadComparison, requiredProblems, structureLines } from './src/structure.ts';
import { type ArgvTable, assembleOutputFiles, bindAssembleWrapperInputs, buildAllocationOutputFiles, BUILD_RUN_FILE, type BuildWrapperRole, CHECK_RUN_FILE, clearComposeRun, clearRunRecord, clearRunStamp, type PartsRoute, readPackageIdentity, realWhereItExists, recordArgv, rigOutputFiles, type RunStampFileEntry, type RunStampInputEntry, writeRunRecord, writeRunStamp } from './src/runstamp.ts';
import { authorLayerLine } from './src/tags.ts';

const EXIT_OK = 0;
const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;

function version(): string {
  const pkg = JSON.parse(readFileSync(join(import.meta.dir, 'package.json'), 'utf8')) as { version?: string };
  return pkg.version ?? '(no version field)';
}

/**
 * The commands a later version will carry, registered now so the surface and
 * the help are honest about what exists. Each one exits 2 with the same
 * sentence, and the selftest holds every name here to that. Empty in this
 * version — every command is real — and kept so the next one has a place.
 */
const LATER: ReadonlyArray<[string, string]> = [];

const HELP = cliHelp(version(), LATER);

function printRefusal(err: unknown): number {
  if (err instanceof PartsError) {
    for (const p of err.problems) {
      if (p.code === LOOP_SEAM_BAR_UNMET) console.error(p.detail);
      else console.log(failLine(p));
    }
    console.log(`refused: ${err.problems.length} problem(s)`);
    return EXIT_REFUSED;
  }
  throw err;
}

function usage(message: string): number {
  console.log(`  FAIL  USAGE: ${message}${guidePointer('USAGE')}`);
  console.log('rig-parts --help lists the commands');
  return EXIT_USAGE;
}

function cmdDiffComponents(args: string[]): number {
  const switches: readonly string[] = TAKES['diff-components'].switches;
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i += 2) {
    if (switches.includes(args[i])) {
      if (seen.has(args[i])) return usage(`${args[i]} is given twice`);
      seen.add(args[i]);
      i--;
      continue;
    }
    if (!takesValued('diff-components', args[i])) return usage(notTaken('diff-components', args[i]));
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`diff-components ${args[i]} requires a value`);
  }
  try { diffComponentsCommand(args); return EXIT_OK; } catch (err) { return printRefusal(err); }
}

function cmdDiffDrafts(args: string[]): number {
  for (let i = 0; i < args.length; i += 2) {
    if (!takesValued('diff-drafts', args[i])) return usage(notTaken('diff-drafts', args[i]));
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`diff-drafts ${args[i]} requires a value`);
  }
  try { diffDraftsCommand(args); return EXIT_OK; } catch (err) { return printRefusal(err); }
}

/** `guide`: one argument, a rule name or a section; the slice printed, or the refusal. */
function cmdGuide(args: string[]): number {
  if (args.length !== 1) return usage(`guide takes one rule name or one §<n> / §<n>.<m> / §<n>.<m>.<k>; got ${args.length} argument(s)`);
  if (args[0].startsWith('-')) return usage(`guide takes no flag; "${args[0]}" is neither a rule name nor §<n> / §<n>.<m>`);
  const path = join(import.meta.dir, GUIDE_DOC);
  if (!existsSync(path)) return printRefusal(new PartsError([{ code: 'GUIDE_FILE_PRESENT', object: path, detail: 'no such file; the guide ships in the package beside cli.ts' }]));
  const text = readFileSync(path, 'utf8');
  const answer: GuideAnswer = args[0].startsWith('§') ? guideSection(text, args[0]) : guideRule(text, args[0]);
  // The shared form: an unknown name or section is one coded FAIL line on stderr, exit 1.
  if ('problem' in answer) {
    console.error(failLine(answer.problem));
    return EXIT_REFUSED;
  }
  for (const l of answer.lines) console.log(l);
  return EXIT_OK;
}

function fixed(v: number | null): string {
  return v === null ? '-' : v.toFixed(4);
}

function printLayerTable(set: LayerSet): void {
  console.log(`rig-parts layers: ${set.form === 'wrapper' ? 'ComfyUI wrapper form' : 'PSD'}, ${set.source}`);
  console.log(`  canvas ${set.canvas.w}x${set.canvas.h}, ${set.layers.length} layer(s), back to front`);
  const figures = layerFigures(set);
  const rows = set.layers.map((l, i) => [
    String(l.drawOrder),
    l.name,
    l.tag.group,
    `${l.left},${l.top}`,
    `${l.right},${l.bottom}`,
    `${l.pixels.width}x${l.pixels.height}`,
    String(l.opaquePx),
    fixed(l.depth),
    pct(figures[i].translucent),
    pct(figures[i].background),
    times(figures[i].areaRatio),
  ]);
  const head = ['order', 'name', 'group', 'left,top', 'right,bottom', 'size', 'opaque_px', 'depth', 'translucent', 'background', 'area'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]): string => `  ${cells.map((c, i) => c.padEnd(widths[i])).join('  ')}`.trimEnd();
  // Keep every legacy line byte-for-byte as a prefix; size the trailing fields separately.
  const legacy = [line(head), ...rows.map(line)];
  const legacyWidth = Math.max(...legacy.map(l => l.length));
  const drawn = `drawn(a>${OPAQUE_ALPHA_ABOVE})`;
  const opaque = `opaque(a>=${CORE_ALPHA})`;
  const boxes = set.layers.map(l => [layerOpaqueBox(l), layerCoreBox(l)] as const);
  const opaqueHead = [drawn, opaque].flatMap(label => [`${label}_left,top`, `${label}_right,bottom`, `${label}_size`]);
  const opaqueRows = boxes.map(pair => pair.flatMap(b => b === null ? ['none', 'none', 'none'] : [`${b.left},${b.top}`, `${b.right},${b.bottom}`, `${b.right - b.left}x${b.bottom - b.top}`]));
  const opaqueWidths = opaqueHead.map((h, i) => Math.max(h.length, ...opaqueRows.map(r => r[i].length)));
  for (const [i, cells] of [opaqueHead, ...opaqueRows].entries()) {
    console.log(`${legacy[i].padEnd(legacyWidth)}  ${cells.map((c, j) => c.padEnd(opaqueWidths[j])).join('  ')}`.trimEnd());
  }
  const painted = set.layers.filter((l) => l.opaquePx > 0).length;
  console.log(`  ${set.layers.length} layer(s): ${painted} with opaque pixels, ${set.layers.length - painted} with none`);
  console.log(`  source-alpha boxes: ${drawn}, ${opaque}; legacy opaque_px remains alpha > ${OPAQUE_ALPHA_ABOVE}; INPUT-CANVAS px; right/bottom exclusive`);
  for (const [i, [drawnBox, coreBox]] of boxes.entries()) {
    if (drawnBox === null) console.log(`  layer "${set.layers[i].name}": no ${drawn} box (no pixels with alpha > ${OPAQUE_ALPHA_ABOVE})`);
    if (coreBox === null) console.log(`  layer "${set.layers[i].name}": no ${opaque} box (no pixels with alpha >= ${CORE_ALPHA})${drawnBox === null ? '' : `; ${drawn} box is present`}`);
  }
  const bodyBounds = (body: OpaqueBox | null): string => body === null ? 'none; height unavailable INPUT-CANVAS px' : `${body.left},${body.top} to ${body.right},${body.bottom}; size ${body.right - body.left}x${body.bottom - body.top}; height ${body.bottom - body.top} INPUT-CANVAS px`;
  console.log(`  body-group union [${opaque}]: ${bodyBounds(bodyCoreBox(set))}; source alpha >= ${CORE_ALPHA} only, not an owned/eroded core or anatomical height`);
  console.log(`  body-group union [${drawn}]: ${bodyBounds(bodyOpaqueBox(set))}; source alpha > ${OPAQUE_ALPHA_ABOVE} only; not an anatomical height`);
  console.log('  body-group population: drawn group=body (includes hair/head/wings/objects; excludes face/headwear, author and hidden art); before cleanup, resampling or painting registration');
  // Issue #256: a layer the author made is said to be one, so it never reads as See-through's. None, no line.
  for (const l of set.layers) if (l.tag.group === 'author') console.log(`  ${authorLayerLine(l.name)}`);
  // Issue #359: a hidden-art layer is listed apart, never in the drawn table. None, no line.
  for (const h of set.hidden) console.log(`  ${hiddenLayerLine(h)}`);
  // Issue #359: an input with no depth is said once, with what reads depth and that it is skipped, never passed.
  if (set.layers.length > 0 && set.layers.every((l) => l.depth === null)) console.log(`  ${depthSkipLine(set)}`);
  // A reader refuses nothing on plausibility: it says what --propose-plan will leave out, and why.
  let warned = 0;
  for (const f of figures) {
    for (const rule of implausibleRules(f)) {
      console.log(`  WARN  ${rule}: layer "${f.name}" — ${figuresPhrase(f)}; ${ruleSummary(rule)} is required, so --propose-plan leaves it out`);
      warned++;
    }
  }
  console.log(`  ${warned} WARN line(s)`);
}

/**
 * Every flag each command takes: `valued` flags carry a value, `switches` are bare. Each parser reads its row to
 * decide what it accepts, and {@link notTaken} prints the same row in the unknown-flag refusal, so the refusal
 * lists exactly the flags the parser accepts (CL26). `guide` takes one positional argument and no flag, so it has
 * no row; `layers` takes one positional path beside its flags (issue #359).
 */
const TAKES = {
  'edited-part': { valued: ['--config', '--part', '--file', '--from', '--editor', '--producer', '--parts', '--rig-config'], switches: ['--help'] },
  'replace-parts': { valued: ['--parts', '--edits', '--out', '--source-sha256'], switches: ['--help'] },
  'external-receipt': { valued: ['--kind', '--file', '--painting', '--producer', '--out', '--verify'], switches: ['--help'] },
  'check-parts': { valued: ['--parts', '--out'], switches: ['--json', '--help'] },
  'bust-landmarks': { valued: ['--from-act', '--parts', '--config', '--out'], switches: ['--write-config', '--help'] },
  'diff-components': { valued: ['--stack', '--painting', '--parts', '--figure', '--floor', '--threshold', '--out', '--verify'], switches: ['--owners', '--help'] },
  'diff-drafts': { valued: ['--left', '--right', '--out'], switches: ['--help'] },
  'depth-map': { valued: ['--array', '--input', '--kind', '--part', '--out', '--padding'], switches: ['--help'] },
  'depth-bind': { valued: ['--map', '--input', '--part'], switches: ['--help'] },
  'depth-prepare': { valued: ['--parts', '--config', '--out'], switches: ['--help'] },
  'depth-place': { valued: ['--parts', '--config', '--rig-config', '--out'], switches: ['--check-turn', '--help'] },
  'depth-apply': { valued: ['--parts', '--manifest', '--config', '--rig-config', '--out', '--groups', '--source-sha256'], switches: ['--help'] },
  layers: { valued: ['--export', '--template', '--canvas', '--full', '--source', '--config'], switches: ['--help'] },
  sheet: { valued: ['--source', '--layers', '--out', '--cell', '--cols'], switches: ['--help'] },
  rig: { valued: ['--config', '--parts', '--out', '--idle-keys', '--page-edges', '--pack-shape', '--page-size'], switches: ['--help'] },
  propose: { valued: ['--parts', '--source', '--out', '--from-config', '--compare', '--full', '--head', '--canvas', '--keypoints', '--person', '--wrist-snap', '--grid-rule', '--cloth', '--write-config', '--from', '--bust-landmarks', '--no-bust'], switches: ['--head-box', '--no-back-hair', '--only-missing', '--help'] },
  compare: { valued: ['--left', '--right', '--map'], switches: ['--help'] },
  check: { valued: ['--rig', '--out', '--parts', '--source', '--page-edges', '--pack-shape', '--page-size', '--requirements', '--set', '--environment', '--wind-band', '--loop-seam-bar', '--loop-seam-cap', '--clip-stretch'], switches: ['--seam-pairs', '--keep-stills', '--all-sets', '--no-extremes', '--json', '--help'] },
  loop: { valued: ['--frames', '--out'], switches: ['--palette', '--help'] },
  assemble: { valued: ['--source', '--full', '--head', '--config', '--out', '--emit-fill-masks', '--seam', '--project', '--alt', '--write-config', '--requirements'], switches: ['--propose-plan', '--help'] },
  'comfy seethrough': { valued: ['--image', '--out', '--resolution', '--steps', '--seed', '--prefix', '--host', '--wait', '--timeout', '--poll', '--config', '--depth-run'], switches: ['--offload', '--no-offload', '--lama', '--nf4', '--help'] },
  'comfy paint': { valued: ['--config', '--out', '--seeds', '--seed0', '--host', '--wait', '--timeout', '--poll'], switches: ['--help'] },
  'comfy matte': { valued: ['--painting', '--out', '--node', '--model', '--checkpoint-sha256', '--resolution', '--threshold', '--host', '--wait', '--timeout', '--poll'], switches: ['--help'] },
  'comfy plate': { valued: ['--mode', '--painting', '--mask-from', '--occluder', '--out', '--graph', '--model', '--checkpoint-sha256', '--seed', '--grow', '--steps', '--cfg', '--prompt', '--negative', '--host', '--wait', '--timeout', '--poll'], switches: ['--holes', '--help'] },
  inputs: { valued: ['--source', '--config', '--out'], switches: ['--help'] },
  build: { valued: ['--config', '--source', '--full', '--head', '--out', '--seam', '--project', '--page-edges', '--pack-shape', '--page-size', '--requirements', '--idle-keys', '--lead-in', '--alt', '--set', '--environment', '--wind-band'], switches: ['--loop', '--seam-pairs', '--keep-stills', '--all-sets', '--no-extremes', '--help'] },
  compose: { valued: ['--scene', '--out', '--requirements', '--accept', '--page-size', '--loop-seam-bar', '--loop-seam-cap', '--output-profile', '--motion-seams', '--verify-motion-seams'], switches: ['--no-extremes', '--help'] },
  'mesh-draft': { valued: ['--config', '--parts', '--out', '--requirements', '--idle-keys', '--page-edges', '--pack-shape', '--page-size'], switches: ['--more-triangles', '--help'] },
  'mesh-stats': { valued: ['--config', '--parts'], switches: ['--help'] },
  remesh: { valued: ['--rig', '--config', '--parts', '--part', '--mesh', '--delta', '--out', '--requirements', '--idle-keys', '--page-edges', '--pack-shape', '--page-size', '--input-check'], switches: ['--record-input-check', '--help'] },
  retune: { valued: ['--rig', '--config', '--parts', '--out', '--requirements', '--idle-keys', '--page-edges', '--pack-shape', '--page-size', '--input-check'], switches: ['--record-input-check', '--help'] },
  'head-crop-preflight': { valued: ['--full', '--canvas', '--head-box'], switches: ['--help'] },
  painting: { valued: ['--keypoints', '--person', '--form'], switches: ['--help'] },
} as const satisfies Record<string, { valued: readonly string[]; switches: readonly string[] }>;

type Command = keyof typeof TAKES;

/** `check`'s flags as its `check-run.json` record writes them back (issue #1541): its {@link TAKES} row and which values are paths. */
const CHECK_ARGV: ArgvTable = { ...TAKES.check, paths: ['--rig', '--out', '--parts', '--source', '--requirements', '--environment', '--wind-band'] };
/** `build`'s, for `build-run.json`; `--alt` holds up to three paths after its set name. */
const BUILD_ARGV: ArgvTable = {
  ...TAKES.build,
  paths: ['--config', '--source', '--full', '--head', '--out', '--requirements', '--environment', '--wind-band'],
  compound: {
    '--alt': (value, path) => {
      const alt = parseAltArg(value);
      if (typeof alt === 'string') throw new Error(`run record: --alt ${JSON.stringify(value)} was accepted and no longer parses: ${alt}`);
      return `${alt.name}=${path(alt.source)}:${path(alt.full)}${alt.head === undefined ? '' : `:${path(alt.head)}`}`;
    },
  },
};

/** Whether `command` takes `flag` as a valued flag, read off its {@link TAKES} row. */
function takesValued(command: Command, flag: string): boolean {
  return (TAKES[command].valued as readonly string[]).includes(flag);
}

/** The unknown-flag refusal: the flag, and every flag the command's {@link TAKES} row holds, valued then bare (keeping `--help` out of non-compose refusals so no non-help output byte changes, issue #1360). */
function notTaken(command: Command, flag: string): string {
  const row = TAKES[command];
  const switches = command === 'compose' ? row.switches : row.switches.filter((f) => f !== '--help');
  return `${command} does not take "${flag}"; it takes ${[...row.valued, ...switches].join(', ')}`;
}

/** One command's (or comfy subcommand's) own usage section from {@link HELP}. */
function commandUsage(target: string): string | null {
  const end = HELP.indexOf('\n  rig-parts --version');
  const lines = (end < 0 ? HELP : HELP.slice(0, end)).split('\n');
  const head = `  rig-parts ${target} `;
  const from = lines.findIndex((l) => l.startsWith(head));
  if (from < 0) return null;
  let to = lines.length;
  for (let i = from + 1; i < lines.length; i++) {
    if (lines[i].startsWith('  rig-parts ') && !lines[i].startsWith(head)) {
      to = i;
      break;
    }
  }
  while (to > from && lines[to - 1] === '') to--;
  return lines.slice(from, to).join('\n');
}

/** Shared `--help` / `-h` path taken before any command's own flag parsing (issue #1360). */
function maybeCommandHelp(command: string, args: readonly string[]): number | null {
  if (!args.includes('--help') && !args.includes('-h')) return null;
  if (command === 'guide') {
    if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
      console.log(commandUsage('guide'));
      return EXIT_OK;
    }
    return null;
  }
  if (command === 'comfy' && (args[0] === '--help' || args[0] === '-h')) {
    if (args.filter((a) => a === '--help' || a === '-h').length > 1) return usage('--help is given twice');
    const extra = args.find((a) => a !== '--help' && a !== '-h');
    if (extra !== undefined) return usage(`comfy takes seethrough, paint, plate or matte; got "${extra}"`);
    console.log(commandUsage('comfy'));
    return EXIT_OK;
  }
  const target: Command | null =
    command === 'comfy'
      ? args[0] === 'seethrough' || args[0] === 'paint' || args[0] === 'plate' || args[0] === 'matte'
        ? `comfy ${args[0]}`
        : null
      : Object.hasOwn(TAKES, command)
        ? (command as Command)
        : null;
  if (target === null) return null;
  const cmdArgs = command === 'comfy' ? args.slice(1) : args;
  const help = cmdArgs.filter((a) => a === '--help' || a === '-h').length;
  if (help === 0) return null;
  if (help > 1) return usage('--help is given twice');
  const rest = cmdArgs.filter((a) => a !== '--help' && a !== '-h');
  const switches = (TAKES[target].switches as readonly string[]).filter((f) => f !== '--help');
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (switches.includes(flag)) continue;
    if ((target === 'layers' || target === 'painting') && !flag.startsWith('--')) continue;
    if (!takesValued(target, flag)) return usage(notTaken(target, flag));
    if (rest[i + 1] === undefined) return usage(`${flag} needs a value`);
    i++;
  }
  console.log(commandUsage(target));
  return EXIT_OK;
}


/**
 * `layers <path>` prints the table; `layers --export <dir> <path>` writes the
 * set as the wrapper form and reads it back (issue #359); `layers --template
 * <out.psd> --canvas <W>x<H>` writes the artist's template. One positional
 * path, except with --template, which reads nothing.
 */
function cmdLayers(args: string[]): number {
  const flags = new Map<string, string>();
  const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) {
      paths.push(a);
      continue;
    }
    if (!takesValued('layers', a)) return usage(notTaken('layers', a));
    const value = args[i + 1];
    if (value === undefined) return usage(`${a} needs a value`);
    if (flags.has(a)) return usage(`${a} is given twice`);
    flags.set(a, value);
    i++;
  }
  const template = flags.get('--template');
  if (template !== undefined) {
    if (flags.has('--export') || paths.length > 0 || ['--full', '--source', '--config'].some(f => flags.has(f))) return usage(`--template writes a PSD and reads nothing; it takes --canvas only, and got ${[...[...flags.keys()].filter((f) => f !== '--template' && f !== '--canvas'), ...paths].join(', ')}`);
    const canvasArg = flags.get('--canvas');
    if (canvasArg === undefined) return usage('--template needs --canvas <W>x<H>, the canvas size in px (with one run, a square of seethrough.resolution)');
    const canvas = parseCanvas(canvasArg);
    if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
    if (extname(template).toLowerCase() !== '.psd') return usage(`--template ${template} is not a .psd path`);
    const names = templateLayerNames();
    mkdirSync(dirname(template), { recursive: true });
    writeFileSync(template, templatePsdBytes(canvas.w, canvas.h));
    console.log(`rig-parts layers --template: wrote ${template}, ${canvas.w}x${canvas.h}, ${names.length} empty layer(s), bottom first: ${names.join(', ')}`);
    console.log('  paint into the layers the figure has and delete the rest: an empty layer is refused by name (PSD_LAYER_HAS_PIXELS)');
    return EXIT_OK;
  }
  if (flags.has('--canvas')) return usage('--canvas belongs to --template');
  if (paths.length !== 1) return usage(`layers takes one path; got ${paths.length}`);
  try {
    const dir = flags.get('--export');
    const { set, source } = dir === undefined
      ? { set: readLayers(paths[0]), source: undefined }
      : readLayersForExport(paths[0], version());
    printLayerTable(set);
    const context = ['--full', '--source', '--config'];
    if (context.some(f => flags.has(f))) {
      if (!context.every(f => flags.has(f))) return usage('layers crop overlap inspection requires --full, --source and --config together; the positional path is the head run');
      const full = readLayers(flags.get('--full')!), source = readSource(flags.get('--source')!);
      const cfg = loadEarlyConfig(flags.get('--config')!, 'assemble');
      const g = { sourceW: source.width, sourceH: source.height, ...proposeFields(cfg) };
      for (const w of headGarmentOverlaps(full, set, g, cfg.assemble.plan)) console.log(`  ${headGarmentWarning(w)}`);
    }
    if (dir !== undefined) {
      const w = exportLayers(set, dir, undefined, source);
      // The round trip, read now: what was written must read back as what was read.
      const back = readWrapperLayers(dir);
      const diff = layerSetDiff(set, back);
      if (diff !== null) throw new PartsError([{ code: 'LAYERS_EXPORT_ROUND_TRIP', object: w.manifest, detail: `reads back unlike ${paths[0]}: ${diff}; the same layers, boxes, pixels and order are required (a bug in the exporter, not in the input)` }]);
      console.log(`rig-parts layers --export: wrote ${w.manifest} and ${w.files.length} PNG(s) in ${dir}; read back: ${back.layers.length} drawn and ${back.hidden.length} hidden-art layer(s), boxes, pixels and order as read`);
      console.log(`  correct it there — move pixels between PNGs, change a box in layers.json with its PNG — and hand ${dir} to any command that reads layers (docs/AUTHORING.md, *The correction loop*)`);
    }
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdSheet(args: string[]): number {
  const layers: string[] = [];
  let source: string | null = null;
  let out: string | null = null;
  let cell = 220;
  let cols = 8;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const value = args[i + 1];
    if (!takesValued('sheet', flag)) return usage(notTaken('sheet', flag));
    if (value === undefined) return usage(`${flag} needs a value`);
    i++;
    if (flag === '--source') source = value;
    else if (flag === '--layers') layers.push(value);
    else if (flag === '--out') out = value;
    else {
      const n = Number(value);
      if (!Number.isInteger(n) || n < (flag === '--cell' ? 40 : 1)) {
        return usage(`${flag} ${value} is not an integer of at least ${flag === '--cell' ? 40 : 1}`);
      }
      if (flag === '--cell') cell = n;
      else cols = n;
    }
  }
  if (source === null) return usage('sheet needs --source <painting.png>');
  if (layers.length === 0) return usage('sheet needs at least one --layers <path>');
  if (out === null) return usage('sheet needs --out <sheet.png>');
  if (extname(out).toLowerCase() !== '.png') return usage(`--out ${out} is not a .png; the sheet is written as PNG only`);
  try {
    if (!existsSync(source)) {
      throw new PartsError([{ code: 'SHEET_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is the first tile' }]);
    }
    const src = readPng(source);
    const tiles: Tile[] = [{ name: 'source', image: src, caption: basename(source) }];
    for (const path of layers) tiles.push(...tilesFrom(path));
    const sheet = buildSheet(tiles, cols, cell);
    // The README's loop writes sheets/layers.png into a folder nothing made yet;
    // every other command creates its --out, so this one does too.
    mkdirSync(dirname(out), { recursive: true });
    writePng(out, sheet);
    console.log(`rig-parts sheet: ${out}`);
    console.log(`  ${tiles.length} tile(s) in ${cols} column(s) of ${cell} px, sheet ${sheet.width}x${sheet.height}`);
    tiles.forEach((t, i) => console.log(`  tile ${String(i).padStart(3)}  ${t.name}  ${t.caption ?? defaultCaption(t.image)}`));
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

/** `--page-edges`, or its default; a value rig-c does not take is a usage error naming the two it does. */
function pageEdgesOf(value: string | undefined): PageEdges | string {
  const edges = value ?? DEFAULT_PAGE_EDGES;
  return (PAGE_EDGES as readonly string[]).includes(edges) ? (edges as PageEdges) : `--page-edges ${edges}; one of ${PAGE_EDGES.join(', ')} is required`;
}

function isPageEdges(v: PageEdges | string): v is PageEdges {
  return (PAGE_EDGES as readonly string[]).includes(v);
}

/** `--pack-shape`, or its default; a value rig-c does not take is a usage error naming the two it does. */
function packShapeOf(value: string | undefined): PackShape | string {
  const shape = value ?? DEFAULT_PACK_SHAPE;
  return (PACK_SHAPES as readonly string[]).includes(shape) ? (shape as PackShape) : `--pack-shape ${shape}; one of ${PACK_SHAPES.join(', ')} is required`;
}

function isPackShape(v: PackShape | string): v is PackShape {
  return (PACK_SHAPES as readonly string[]).includes(v);
}

/** Resolve the optional stamp clock before either command touches output. */
function runStampClock(): string | undefined {
  const value = process.env.SOURCE_DATE_EPOCH;
  if (value === undefined) return undefined;
  const millis = Number(value) * 1000;
  if (!/^(0|[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(millis) || Number(value) > 253402300799) {
    throw new PartsError([{
      code: 'RUN_STAMP_EPOCH', object: 'environment variable SOURCE_DATE_EPOCH',
      detail: `${JSON.stringify(value)} found; canonical non-negative integer seconds <= 253402300799 (9999-12-31T23:59:59Z) are required`,
    }]);
  }
  return new Date(millis).toISOString();
}

/** Capture before clearing or writing outputs. Let the stage report its own input refusals first. */
function capturePartsInput(path: string, out: string): () => RunStampFileEntry {
  let root: string;
  let sha256: string;
  try {
    root = realWhereItExists(resolve(path));
    sha256 = replacementTreeDigest(root);
  } catch (error) {
    return () => { throw error; };
  }
  return () => {
    const finalRoot = realWhereItExists(resolve(path));
    const outRoot = realWhereItExists(resolve(out));
    let detail: string | undefined;
    if (finalRoot !== root) detail = `resolved to ${JSON.stringify(finalRoot)} after the stage; expected ${JSON.stringify(root)}`;
    // An overlapping output can change the source inventory itself, so its digest is the pre-stage snapshot.
    else if (!withinPartsPath(root, outRoot) && !withinPartsPath(outRoot, root)) {
      const after = replacementTreeDigest(root);
      if (after !== sha256) detail = `SHA-256 ${after} after the stage; expected ${sha256} from before the stage`;
    }
    if (detail !== undefined) throw new PartsError([{ code: 'RUN_PARTS_INPUT_CHANGED', object: path, detail }]);
    return { path, sha256 };
  };
}

function cmdRig(args: string[]): number {
  let fixedClock: string | undefined;
  try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
  let config: string | null = null;
  let partsDir: string | null = null;
  let out: string | null = null;
  let idleKeys: string | null = null;
  let pageEdges: string | null = null;
  let packShape: string | null = null;
  let pageSize: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const value = args[i + 1];
    if (!takesValued('rig', flag)) return usage(notTaken('rig', flag));
    if (value === undefined) return usage(`${flag} needs a value`);
    i++;
    if (flag === '--config') config = value;
    else if (flag === '--parts') partsDir = value;
    else if (flag === '--idle-keys') {
      if (idleKeys !== null) return usage('--idle-keys is given twice');
      idleKeys = value;
    } else if (flag === '--page-edges') {
      if (pageEdges !== null) return usage('--page-edges is given twice');
      pageEdges = value;
    } else if (flag === '--pack-shape') {
      if (packShape !== null) return usage('--pack-shape is given twice');
      packShape = value;
    } else if (flag === '--page-size') {
      if (pageSize !== null) return usage('--page-size is given twice');
      pageSize = value;
    } else out = value;
  }
  if (config === null) return usage('rig needs --config <config.json>');
  if (partsDir === null) return usage('rig needs --parts <dir> (the directory holding parts.json and parts/)');
  if (out === null) return usage('rig needs --out <dir>');
  const keys = idleKeysOf(idleKeys ?? undefined);
  if (!isIdleKeys(keys)) return usage(keys);
  const edges = pageEdgesOf(pageEdges ?? undefined);
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(packShape ?? undefined);
  if (!isPackShape(shape)) return usage(shape);
  let size: number | undefined;
  try {
    size = parsePageSize(pageSize ?? undefined);
  } catch (err) {
    return printRefusal(err);
  }
  const partsInput = capturePartsInput(partsDir, out);
  clearRunStamp(out);
  let bin: string;
  try {
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-rig-'));
  const startedAt = fixedClock ?? new Date().toISOString();
  try {
    const pkg = readPackageIdentity(join(import.meta.dir, 'package.json'));
    const rig = rigStage({ config, parts: partsDir, out, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }) }, rigcRunner(bin), scratch, console.log);
    const finishedAt = fixedClock ?? new Date().toISOString();
    writeRunStamp({ pkg, command: 'rig', startedAt, finishedAt, outDir: out, configPath: config, partsInput: partsInput(), outputPaths: rigOutputFiles(rig) });
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * The rigc process, for every stage that runs rigc — `rig`'s gate, `check`, and
 * both inside `build`: the `rigc` binary {@link findRigc} located, spawned as
 * it is, so rig-c's own launcher (`bin/rigc.cjs`) chooses the entry —
 * `cli.ts` and the spine-core round trip where the runtime resolves beside it,
 * `cli_core.ts` and rigc's own validator where it does not. No stage runs a
 * rigc source file by path: under rig-c 2.0, `cli.ts` by path is the
 * spine-core entry whether or not spine-core is there. `src/` is pure and takes
 * the spawn from here. A call that fails carries which rigc ran it, path and
 * version ({@link rigcRunnerAt}, issue #337), and every refusal quoting it says so.
 */
/** Read the command's required and optional `--flag value` pairs, and collect its bare switches in `on` when supplied. A string is a usage error. */
function flags(args: string[], command: Command, required: readonly string[], on?: Set<string>, got = new Map<string, string>()): Map<string, string> | string {
  const switches: readonly string[] = TAKES[command].switches;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (on !== undefined && switches.includes(flag)) {
      if (on.has(flag)) return `${flag} is given twice`;
      on.add(flag);
      continue;
    }
    if (!takesValued(command, flag)) return notTaken(command, flag);
    if (args[i + 1] === undefined) return `${flag} needs a value`;
    if (got.has(flag)) return `${flag} is given twice`;
    got.set(flag, args[i + 1]);
    i++;
  }
  for (const k of required) if (!got.has(k)) return `${command} needs ${k} <value>`;
  return got;
}

function parseLoopSeamFlags(values: ReadonlyMap<string, string>): LoopSeamRequest | string | undefined {
  const bar = values.get('--loop-seam-bar');
  const capText = values.get('--loop-seam-cap');
  if (bar === undefined && capText === undefined) return undefined;
  if (bar === undefined || capText === undefined) return '--loop-seam-bar and --loop-seam-cap must be given together';

  const match = /^(\d+),(\d+)$/.exec(bar);
  const channelDelta = Number(match?.[1]);
  const pixelsAbove = Number(match?.[2]);
  if (!Number.isInteger(channelDelta) || channelDelta > 255 || !Number.isSafeInteger(pixelsAbove)) {
    return `--loop-seam-bar ${JSON.stringify(bar)}: expected <channel-delta,pixels>, with delta in 0..255 and a nonnegative safe integer pixel count`;
  }
  const cap = Number(capText);
  if (!/^\d+$/.test(capText) || !Number.isSafeInteger(cap)) {
    return `--loop-seam-cap ${JSON.stringify(capText)}: expected a nonnegative safe integer number of loops`;
  }
  if (values.has('--environment')) return '--loop-seam-bar takes no --environment';
  return { channelDelta, pixelsAbove, cap };
}

function cmdCheckParts(args: string[]): number {
  const json = args.filter(arg => arg === '--json').length;
  if (json > 1) return usage('--json is given twice');
  const values = flags(args.filter(arg => arg !== '--json'), 'check-parts', ['--parts', '--out']);
  if (typeof values === 'string') return usage(values);
  try {
    const input = values.get('--parts') as string;
    const parts = existsSync(input) ? realpathSync(input) : input;
    const report = checkPartsStage(parts, values.get('--out') as string, json === 1 ? () => {} : console.log);
    if (json === 1) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return report.exit_code;
  } catch (error) {
    if (error instanceof PartsError) return printRefusal(error);
    return printRefusal(new PartsError([{ code: 'PARTS_CHECK_INTERNAL', object: 'check-parts', detail: 'unexpected internal exception; no report was published' }]));
  }
}

function cmdCheck(args: string[]): number {
  // The switches check takes (issues #202, #209, #454): they carry no value, so they are taken out before the valued flags are read.
  const json = args.filter((a) => a === '--json').length;
  if (json > 1) return usage('--json is given twice');
  const seamPairs = args.filter((a) => a === '--seam-pairs').length;
  if (seamPairs > 1) return usage('--seam-pairs is given twice');
  const keepStills = args.filter((a) => a === '--keep-stills').length;
  if (keepStills > 1) return usage('--keep-stills is given twice');
  const noExtremes = args.filter((a) => a === '--no-extremes').length;
  if (noExtremes > 1) return usage('--no-extremes is given twice');
  const allSets = args.filter((a) => a === '--all-sets').length;
  if (allSets > 1) return usage('--all-sets is given twice');
  const f = flags(
    args.filter((a) => a !== '--seam-pairs' && a !== '--keep-stills' && a !== '--all-sets' && a !== '--no-extremes' && a !== '--json'),
    'check',
    [],
  );
  if (typeof f === 'string') return usage(f);
  const clipScene = f.get('--clip-stretch');
  if (clipScene !== undefined) {
    if (clipScene === '' || clipScene.startsWith('--')) return usage('--clip-stretch needs a scene path');
    if (args.length !== 2) return usage('--clip-stretch <scene.json> takes no other check flags');
    try {
      const bin = findRigc(import.meta.dir, process.env.PATH ?? '');
      const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-clip-stretch-'));
      try {
        return checkClipStretch(clipScene, scratch, rigcRunner(bin), console.log) ? EXIT_OK : EXIT_REFUSED;
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    } catch (err) {
      return printRefusal(err);
    }
  }
  if (!f.has('--rig')) return usage('check needs --rig <value>');
  if (!f.has('--out')) return usage('check needs --out <value>');
  if (allSets === 1 && f.has('--set')) return usage('--set and --all-sets are two modes; give one');
  const loopSeam = parseLoopSeamFlags(f);
  if (typeof loopSeam === 'string') return usage(loopSeam);
  const rig = f.get('--rig') as string;
  const out = f.get('--out') as string;
  let fixedClock: string | undefined;
  try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
  const edges = pageEdgesOf(f.get('--page-edges'));
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(f.get('--pack-shape'));
  if (!isPackShape(shape)) return usage(shape);
  try {
    const size = parsePageSize(f.get('--page-size'));
    const pkg = readPackageIdentity(join(import.meta.dir, 'package.json'));
    const parts = f.get('--parts');
    const partsHome = parts ?? rig;
    const partsInput = existsSync(join(resolve(partsHome), 'parts.json')) ? capturePartsInput(partsHome, out) : undefined;
    clearRunRecord(out, CHECK_RUN_FILE);
    const bin = findRigc(import.meta.dir, process.env.PATH ?? '');
    const startedAt = fixedClock ?? new Date().toISOString();
    const r = checkStage(
      {
        rig, parts, source: f.get('--source'), out, pageEdges: edges, packShape: shape,
        ...(size === undefined ? {} : { pageSize: size }), requirements: f.get('--requirements'), seamPairs: seamPairs === 1,
        keepStills: keepStills === 1, noExtremes: noExtremes === 1, ...(f.has('--set') ? { set: f.get('--set') as string } : {}),
        allSets: allSets === 1, ...(f.has('--environment') ? { environment: f.get('--environment') as string } : {}),
        ...(f.has('--wind-band') ? { windBand: f.get('--wind-band') as string } : {}), ...(loopSeam === undefined ? {} : { loopSeam }),
      },
      rigcRunner(bin),
      bin,
      json === 1 ? () => {} : console.log,
    );
    // Issue #1541: the record of the run, beside the report it completed.
    const wrote = checkWrote(r, out);
    writeRunRecord({ pkg, command: 'check', startedAt, finishedAt: fixedClock ?? new Date().toISOString(), outDir: out,
      partsInput: partsInput?.(),
      outputs: [...wrote.written, ...wrote.dirs.map((d) => `${d}/`)], argv: recordArgv('check', args, CHECK_ARGV, out, process.cwd()) });
    if (json === 1) process.stdout.write(`${JSON.stringify(r.figures, null, 1)}\n`);
    return r.figures.PASS ? EXIT_OK : EXIT_REFUSED;
  } catch (err) {
    return printRefusal(err);
  }
}

function parseCanvas(v: string): { w: number; h: number } | null {
  const m = /^(\d+)x(\d+)$/.exec(v);
  return m === null ? null : { w: Number(m[1]), h: Number(m[2]) };
}

function printLint(P: PartSet, spec: { bones: CharacterConfig['bones']; meshes: CharacterConfig['meshes']; regions: CharacterConfig['regions']; motion: CharacterConfig['motion']; constraints?: CharacterConfig['constraints']; limbs?: CharacterConfig['limbs']; notes?: readonly string[] }, joints?: RigJoints, drafted: readonly DraftLintFinding[] = []): number {
  const res = lint(P, spec, joints, drafted);
  // Under --keypoints only: which rule set read the torso and the chains, and on what basis.
  if (res.basis !== undefined) for (const l of basisLines(res.basis)) console.log(l);
  for (const f of res.findings) console.log(lintLine(f));
  for (const m of res.unknownMeshes) console.log(`note: mesh ${JSON.stringify(m)} names no part in parts.json, so it was not linted`);
  for (const w of res.lockUnread) console.log(`note: off-lock not read: ${w}`);
  for (const w of res.squeezeUnread) console.log(`note: squeeze not read: ${w}`);
  for (const b of res.branchSqueezes) console.log(branchSqueezeLine(b));
  for (const b of res.missingTorsoBones) {
    console.log(
      res.basis?.torso.read === true
        ? `note: no single bone named ${JSON.stringify(b)}, so it was not linted against the torso joints`
        : `note: no single bone named ${JSON.stringify(b)}, so the hip was not linted against the chest${b === 'hip' ? ' or the figure height' : ''}`,
    );
  }
  console.log(`${res.findings.length} LINT line(s) over ${Object.keys(spec.meshes).length - res.unknownMeshes.length} mesh(es) and the hip`);
  // Issue #86: after every line above, which check read each bone, or why none did.
  for (const l of coverageLines(res.coverage, legChainChoice(P, spec, joints))) console.log(l);
  return res.findings.length;
}

/** A separate command preserves all existing command parsers and their output bytes. */
function cmdHeadCropPreflight(args: string[]): number {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if (!takesValued('head-crop-preflight', flag)) return usage(notTaken('head-crop-preflight', flag));
    if (flags.has(flag)) return usage(`${flag} is given twice`);
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`${flag} needs a value`);
    flags.set(flag, args[i + 1]);
  }
  const full = flags.get('--full'), canvasArg = flags.get('--canvas'), boxArg = flags.get('--head-box');
  if (full === undefined || canvasArg === undefined || boxArg === undefined) return usage("head-crop-preflight needs --full <run>, --canvas <W>x<H> and --head-box '[left,top,right,bottom]'");
  const canvas = parseCanvas(canvasArg);
  if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
  let box: unknown;
  try { box = JSON.parse(boxArg); } catch { return usage('--head-box needs a JSON array of four finite coordinates'); }
  if (!Array.isArray(box) || box.length !== 4 || !box.every(n => typeof n === 'number' && Number.isFinite(n))) return usage('--head-box needs a JSON array of four finite coordinates');
  try {
    const report = headCropPreflight(readLayers(full), canvas, box as Box);
    console.log(JSON.stringify(report));
    for (const line of headCropPreflightLines(report)) console.error(line);
    return EXIT_OK;
  } catch (err) { return printRefusal(err); }
}

const PROPOSE_WRITE_RECEIPT_FILE = 'propose-write-config.json';

function proposalWriteReceiptProblem(path: string, action: string, error: unknown): PartsError {
  return new PartsError([{ code: 'PROPOSE_WRITE_CONFIG_RECEIPT', object: path, detail: `${action}: ${error instanceof Error ? error.message : String(error)}; check the output directory and permissions` }]);
}

function publishProposalWriteReceipt(path: string, keypointsPath: string, keypointsBytes: Buffer, configPath: string, configBytes: Buffer): void {
  const identity = (file: string, bytes: Buffer) => ({ file: basename(file), sha256: createHash('sha256').update(bytes).digest('hex') });
  const record = {
    spec: 'rig-parts-propose-write-config/1',
    operation: 'propose --write-config',
    keypoints: identity(keypointsPath, keypointsBytes),
    config: identity(configPath, configBytes),
  };
  const temporary = join(dirname(path), `.${PROPOSE_WRITE_RECEIPT_FILE}.${randomUUID()}.tmp`);
  let staged = false;
  try {
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
    staged = true;
    renameSync(temporary, path);
  } catch (error) {
    const failure = proposalWriteReceiptProblem(path, 'publishing the receipt failed', error);
    if (!staged && error instanceof Error && 'code' in error && error.code === 'EEXIST') throw failure;
    try { rmSync(temporary, { force: true }); }
    catch (cleanup) { throw new PartsError([...failure.problems, ...proposalWriteReceiptProblem(temporary, 'removing the staged receipt failed', cleanup).problems]); }
    throw failure;
  }
}

function cmdPropose(args: string[]): number {
  const flags = new Map<string, string>();
  let headBox = false;
  let noBackHair = false;
  let onlyMissing = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--head-box') {
      headBox = true;
      continue;
    }
    if (flag === '--only-missing') {
      if (onlyMissing) return usage('--only-missing is given twice');
      onlyMissing = true;
      continue;
    }
    if (flag === '--no-back-hair') {
      if (noBackHair) return usage('--no-back-hair is given twice');
      noBackHair = true;
      continue;
    }
    if (!takesValued('propose', flag)) return usage(notTaken('propose', flag));
    const value = args[i + 1];
    if (value === undefined) return usage(`${flag} needs a value`);
    if (flags.has(flag)) return usage(`${flag} is given twice`);
    flags.set(flag, value);
    i++;
  }
  // Issue #671: --only-missing adds entries to an existing config for the parts it attaches by neither section; it
  // belongs to the ordinary proposal's --write-config alone.
  const fromConfigTakes = '(takes --parts, --source, --out, --from-config and optional --keypoints [--person] only)';
  const out = flags.get('--out');
  const writeArg = flags.get('--write-config');
  const kpPath = flags.get('--keypoints');
  const receiptPath = !headBox && out !== undefined && writeArg !== undefined ? join(out, PROPOSE_WRITE_RECEIPT_FILE) : undefined;
  let staged: StagedConfigWrite | null = null;
  // Issue #1382: the landmarks file's record, marked applied beside the config write that applies its pending shape.
  let sidecarStaged: StagedBustLandmarks | null = null;
  try {
    if (receiptPath !== undefined) {
      try {
        const physicalEntry = (path: string) => join(realWhereItExists(dirname(resolve(path))), basename(path));
        const reserved = physicalEntry(receiptPath);
        const existing = existsSync(receiptPath) ? realpathSync(receiptPath) : reserved;
        for (const flag of ['--write-config', '--keypoints', '--cloth', '--from', '--parts', '--source', '--compare', '--from-config', '--full', '--head', '--bust-landmarks']) {
          const path = flags.get(flag);
          if (path !== undefined && (physicalEntry(path) === reserved || (existsSync(path) && realpathSync(path) === existing))) {
            throw new Error(`${flag} names the reserved receipt path; choose another file`);
          }
        }
        rmSync(receiptPath, { force: true });
      } catch (error) { throw proposalWriteReceiptProblem(receiptPath, 'clearing the previous receipt failed', error); }
    }
    if (onlyMissing) {
      const mode = 'propose --parts … --write-config <config.json> --only-missing';
      if (headBox) return usage(`--only-missing belongs to ${mode}; --head-box writes seethrough.head_box only`);
      if (!flags.has('--parts')) return usage(`--only-missing belongs to ${mode}; give --parts <dir>, the parts the entries are drafted from`);
      if (flags.has('--from-config')) return usage(`--only-missing belongs to ${mode}; --from-config proposes nothing ${fromConfigTakes}`);
      if (flags.has('--cloth')) return usage(`--only-missing belongs to ${mode}; --cloth writes a new config with the recipe's entries spliced in`);
      if (writeArg === undefined) return usage(`--only-missing belongs to ${mode}; give --write-config <config.json>, the existing config the entries are added to`);
    }
    if (headBox) {
      const stray = [...flags.keys()].filter((f) => f !== '--full' && f !== '--canvas' && f !== '--write-config');
      if (stray.length > 0) return usage(`--head-box takes --full, --canvas and optional --write-config only; got ${stray.join(', ')}`);
      const full = flags.get('--full');
      const canvasArg = flags.get('--canvas');
      if (full === undefined) return usage('--head-box needs --full <dir | layers.json | file.psd>, the full run\'s layers');
      if (canvasArg === undefined) return usage('--head-box needs --canvas <W>x<H>, the painting\'s size in px');
      const canvas = parseCanvas(canvasArg);
      if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
      const target = flags.has('--write-config') ? readConfigWriteTarget(flags.get('--write-config') as string) : null;
      const r = proposeHeadBox(readLayers(full), canvas, { backHair: !noBackHair });
      if (target !== null) {
        staged = stageConfigWrite(target, { kind: 'head-box', head_box: r.head_box });
        staged.commit();
        for (const line of configWriteLines(target, staged.changes)) console.error(line);
      }
      console.log(`rig-parts propose --head-box: ${full}`);
      console.log(`  painting ${canvas.w}x${canvas.h}; head layers ${r.layers.map(([n, c]) => `${n} ${c} px`).join(', ')}`);
      if (r.shift[0] !== 0 || r.shift[1] !== 0) {
        console.log(`  clamped: the proposed box [${r.unclamped.join(', ')}] leaves the ${canvas.w}x${canvas.h} painting; shifted by ${r.shift[0]},${r.shift[1]} px at the same size`);
      } else console.log('  inside the painting, no shift');
      const edge = r.head_box[2] - r.head_box[0];
      const w = r.without_back_hair;
      if (w !== undefined) {
        const share = edge > 0 ? Math.round((1 - (w.edge * w.edge) / (edge * edge)) * 100) : 0;
        console.log(`  back hair: without "back hair" the box is ${w.head_box !== null ? `[${w.head_box.join(', ')}], ` : ''}${w.edge}x${w.edge} ("back hair" adds ${edge - w.edge} px to the side, ${share}% of the box's area; pass --no-back-hair to leave it out)`);
      }
      console.log(`  head_box [${r.head_box.join(', ')}], ${edge}x${r.head_box[3] - r.head_box[1]}`);
      console.log(JSON.stringify({ head_box: r.head_box }));
      return EXIT_OK;
    }
    if (noBackHair) return usage('--no-back-hair belongs to --head-box');
    if (flags.has('--canvas')) return usage('--canvas belongs to --head-box');
    const partsArg = flags.get('--parts');
    const source = flags.get('--source');
    if (partsArg === undefined) return usage('propose needs --parts <dir>, the directory holding parts.json and parts/');
    if (source === undefined) return usage('propose needs --source <painting.png>, drawn under the overlay');
    if (out === undefined) return usage('propose needs --out <dir>');
    if (flags.has('--from-config') && flags.has('--compare')) return usage(`--from-config and --compare are two modes; give one (--from-config ${fromConfigTakes.slice(1, -1)})`);
    if (flags.has('--person') && !flags.has('--keypoints')) return usage('--person names a person in the --keypoints file; give --keypoints <file>');
    // Issue #251: the See-through runs the turn control's depths are read from; without them nothing is drafted.
    if (flags.has('--from-config') && (flags.has('--full') || flags.has('--head'))) return usage(`--full and --head draft the turn control while proposing; --from-config proposes nothing ${fromConfigTakes}`);
    // Issue #199: a declared tolerance for a wrist on no handwear part. Whole px above the built-in one: the distance is
    // counted in whole px, so a fraction would bind what its floor binds, and a value at or under the built-in binds nothing.
    const snapArg = flags.get('--wrist-snap');
    let wristSnap: number | null = null;
    if (snapArg !== undefined) {
      if (!flags.has('--keypoints')) return usage('--wrist-snap binds a wrist joint to a handwear part; give --keypoints <file>');
      if (flags.has('--from-config')) return usage(`--wrist-snap binds a wrist while proposing; --from-config proposes nothing ${fromConfigTakes}`);
      if (!/^[0-9]+$/.test(snapArg) || Number(snapArg) <= WRIST_ON_PART_PX) {
        return usage(`--wrist-snap ${snapArg} is not an integer above ${WRIST_ON_PART_PX}, the px within which a wrist already holds a part`);
      }
      wristSnap = Number(snapArg);
    }
    // Issue #265: the drafted lattice's spacing; the figure's unless the reference's per-part rule is asked for.
    const ruleArg = flags.get('--grid-rule');
    if (ruleArg !== undefined && flags.has('--from-config')) return usage(`--grid-rule chooses the drafted spacing; --from-config proposes nothing ${fromConfigTakes}`);
    if (ruleArg !== undefined && !(GRID_RULES as readonly string[]).includes(ruleArg)) return usage(`--grid-rule ${ruleArg}; one of ${GRID_RULES.join(', ')} is required`);
    const gridRule = (ruleArg ?? DEFAULT_GRID_RULE) as GridRule;
    // Issue #364: the cloth and hair recipe, read from a config's cloth block; without it nothing changes.
    const clothArg = flags.get('--cloth');
    if (clothArg !== undefined && flags.has('--from-config')) return usage(`--cloth drafts trees while proposing; --from-config proposes nothing ${fromConfigTakes}`);
    // Issue #537: the --cloth config's own text with what its recipe drafts spliced in, beside proposal.json.
    if (writeArg !== undefined && flags.has('--from-config')) return usage(`--write-config writes what the recipe drafts into its config; --from-config proposes nothing ${fromConfigTakes}`);
    // Issue #571: the config the recipe is changed from; an entry equal to its recipe's draft is the recipe's, not a hand edit.
    const fromArg = flags.get('--from');
    if (fromArg !== undefined && writeArg === undefined) return usage('--from names the config the recipe is changed from, for --write-config; give --write-config <out.json>');
    if (fromArg !== undefined && clothArg === undefined) return usage('--from names a previous cloth recipe; give --cloth <config.json>');
    if (writeArg !== undefined && clothArg !== undefined) {
      const ours = ['proposal.json', BASIS_FILE, 'render/landmarks.png', 'render/landmarks_head.png'].map((f) => resolve(out, f));
      if (existsSync(writeArg) || ours.includes(resolve(writeArg))) {
        throw new PartsError([{ code: 'PROPOSE_WRITE_CONFIG_FRESH', object: writeArg, detail: existsSync(writeArg) ? 'exists; the config is written to a new file, never over the --cloth config or an earlier one (unlike assemble --propose-plan and propose without --cloth, which update an existing --config in place)' : `is a file this run writes under ${out}; name another file` }]);
      }
      separateConfigWriteTarget({ path: resolve(writeArg) }, ours, 'PROPOSE_WRITE_CONFIG_FRESH');
    }
    // The existing cloth writer keeps its fresh-file, per-entry splice contract.
    // Without --cloth, #356 updates only an existing config through the stage loader.
    const target = writeArg === undefined || clothArg !== undefined ? null : readConfigWriteTarget(writeArg);
    if (target !== null) separateConfigWriteTarget(target, [join(out, 'proposal.json'), join(out, BASIS_FILE), join(out, 'render', 'landmarks.png'), join(out, 'render', 'landmarks_head.png')]);
    const cloth = clothArg === undefined ? null : loadClothConfig(clothArg).cloth;
    const previousCloth = fromArg === undefined ? null : loadClothConfig(fromArg).cloth;
    const partsDir = existsSync(partsArg) && statSync(partsArg).isFile() ? dirname(partsArg) : partsArg;
    if (!existsSync(source)) {
      throw new PartsError([{ code: 'PROPOSE_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is drawn under the overlay' }]);
    }
    // Issue #1436: on a sampled body-turn neck config the chest flags without the runs write the chest alone.
    let chestOnly = false;
    if (target !== null && typeof target.raw === 'object' && target.raw !== null && 'turn' in target.raw) {
      const turn = target.raw.turn;
      if (typeof turn === 'object' && turn !== null && 'body' in turn && (loadEarlyConfig(target.path, 'assemble').assemble.plan.some(([, , tag]) => tag === 'neck'))) {
        const chestFlags = ['--bust-landmarks', '--no-bust'].filter((f) => flags.has(f));
        const runs = ['--full', '--head'].filter((f) => flags.has(f));
        const chestCommand = `rig-parts propose --parts <dir> --source <painting.png> --out <dir> --write-config ${writeArg} ${chestFlags.includes('--no-bust') ? '--no-bust "<reason>"' : '--bust-landmarks <landmarks.json>'}`;
        if (chestFlags.length > 0 && runs.length > 0) {
          throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: [...chestFlags, ...runs].join(', '), detail: `the neck draft (--full, --head) and the chest-only write (${chestFlags.join(', ')}) are separate runs on a sampled body-turn neck config; write the chest with ${chestCommand}, without --full and --head, and draft the neck in its own run` }]);
        }
        chestOnly = chestFlags.length > 0;
        const allowed = chestOnly ? ['--parts', '--source', '--out', '--write-config', '--bust-landmarks', '--no-bust'] : ['--parts', '--source', '--out', '--full', '--head', '--write-config'];
        const unsupported = [...flags.keys()].filter(f => !allowed.includes(f));
        if (unsupported.length > 0) {
          throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: unsupported.join(', '), detail: chestOnly
            ? `cannot be combined with the chest-only write on a sampled body-turn neck config; use --parts, --source, --out, --write-config and ${chestFlags.join(', ')} only (${chestCommand}); run comparison or other drafting separately`
            : 'cannot be combined with the authored sampled-turn neck draft; use --parts, --source, --out, --full, --head and --write-config only; run comparison or landmark drafting separately' }]);
        }
        if (onlyMissing) throw new PartsError([{ code: 'PROPOSE_NECK_MODE', object: '--only-missing', detail: 'cannot replace an attached neck; omit --only-missing for the explicit sampled body-turn neck draft' }]);
        if (!chestOnly) {
          proposeNeck(target, { source, parts: partsDir, out, full: flags.get('--full'), head: flags.get('--head') });
          return EXIT_OK;
        }
      }
    }
    if (flags.has('--from-config') && (flags.has('--bust-landmarks') || flags.has('--no-bust'))) return usage('--bust-landmarks and --no-bust draft a torso. --from-config reads authored meshes');
    const P = readPartSet(partsDir);
    const painting = readPng(source);
    // Issue #75: the keypoint file, held to this painting's size and taken to rig px by the overlay's map.
    let joints: RigJoints | undefined;
    let keypointsBytes: Buffer | undefined;
    if (kpPath !== undefined) {
      const { keypoints: kp, bytes } = loadKeypointsWithBytes(kpPath);
      keypointsBytes = bytes;
      checkImageSize(kp, painting.width, painting.height, kpPath, source);
      joints = toRigJoints(kp, choosePerson(kp, flags.get('--person'), kpPath), P.W, P.H);
    }
    const render = join(out, 'render');
    const fromConfig = flags.get('--from-config');
    if (fromConfig !== undefined) {
      const cfg = loadConfig(fromConfig);
      const img = drawLandmarks(P, painting, cfg.bones, 'config bones');
      mkdirSync(render, { recursive: true });
      writePng(join(render, 'landmarks_config.png'), img.full);
      if (img.head !== null) writePng(join(render, 'landmarks_config_head.png'), img.head);
      console.log(`wrote ${join(render, 'landmarks_config.png')}${img.head !== null ? ' (+_head)' : ' (no bone named "head", so no head crop)'}`);
      return printLint(P, cfg, joints) > 0 ? EXIT_REFUSED : EXIT_OK;
    }
    const cmpPath = flags.get('--compare');
    const cfg = cmpPath === undefined ? null : loadConfig(cmpPath);
    const noBust = flags.get('--no-bust');
    const bustPath = flags.get('--bust-landmarks');
    if (noBust !== undefined && (noBust.trim().length === 0 || bustPath !== undefined)) return usage('--no-bust requires a non-blank reason and cannot accompany --bust-landmarks');
    const bust: BustDraft = {};
    if (noBust !== undefined) bust.noBust = noBust;
    let sidecar: BustSidecar | null = null;
    if (bustPath !== undefined) {
      let bytes: Buffer;
      try {
        bytes = readFileSync(bustPath);
        bust.landmarks = readBustLandmarks(JSON.parse(bytes.toString('utf8')) as unknown);
      } catch (error) {
        if (error instanceof PartsError) throw error;
        throw new PartsError([{
          code: 'PROPOSE_BUST_INPUT', object: '--bust-landmarks',
          detail: `cannot read the declared JSON file (${error instanceof Error ? error.message : String(error)}). Give an object with apex_r, apex_l and optional cleavage in rig pixels`,
        }]);
      }
      // Issue #1382: no record beside the file is the hand-written fallback, read as before.
      sidecar = readBustSidecar(bustPath, bytes);
      if (sidecar?.pending != null) {
        const what = `${sidecar.path} holds a pending shape (${pendingFields(sidecar.pending.fields)}) from act ${JSON.stringify(sidecar.provenance.act.act_id)}`;
        if (writeArg === undefined) throw new PartsError([{ code: 'PROPOSE_BUST_PENDING', object: '--bust-landmarks', detail: `${what}, which only a config write keeps; give --write-config <config.json> so propose writes it into contour.bust with the three points, or it is lost — nothing was written` }]);
        if (target === null || onlyMissing) throw new PartsError([{ code: 'PROPOSE_BUST_PENDING', object: onlyMissing ? '--only-missing' : '--cloth', detail: `${what}; propose writes it only through an ordinary --write-config update of an existing config, not with ${onlyMissing ? '--only-missing' : '--cloth'} — nothing was written` }]);
        separateConfigWriteTarget(target, [sidecar.path]);
      }
    }
    // Issue #1436: the config is the record, so a cleavage the file leaves out is derived from the config's own midline.
    let cleavageSource: string | null = null;
    if (chestOnly && bust.landmarks !== undefined) {
      if (bust.landmarks.cleavage === undefined) {
        const declared = loadConfig(target!.path).bones;
        const at = (name: string): [number, number] => {
          const bone = declared.find((b) => 'name' in b && b.name === name);
          if (bone === undefined || !('at' in bone)) throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'landmarks.cleavage', detail: `is absent and config.bones declares no "${name}" bone with an origin; the config's neck-to-hip midline is required to derive it, or declare cleavage in the landmarks file` }]);
          return [bone.at[0], bone.at[1]];
        };
        const neckAt = at('neck'), hipAt = at('hip');
        bust.landmarks = { ...bust.landmarks, cleavage: bustCleavage(bust.landmarks.apex_r, bust.landmarks.apex_l, neckAt, hipAt) };
        cleavageSource = `derived at the apex segment crossing of the config's neck [${neckAt.join(', ')}] -> hip [${hipAt.join(', ')}] midline`;
        bust.cleavageFrom = cleavageSource;
      } else cleavageSource = 'from the landmarks file';
    }
    const { proposal: drafted, basis, draftLint } = proposeWithBasis(P, joints, wristSnap, gridRule, cloth, true, bust);
    const fullRun = flags.get('--full');
    const headRun = flags.get('--head');
    const prop =
      fullRun === undefined && headRun === undefined
        ? drafted
        : withTurn(drafted, draftTurn(P, { ...(fullRun === undefined ? {} : { full: readLayers(fullRun) }), ...(headRun === undefined ? {} : { head: readLayers(headRun) }) }, drafted));
    // Emit only after green: a proposal the config loader would refuse is not written, nor a basis record that does not hold to it.
    // Issue #1441: the chest carrier's points are checked with the shape the config write will hold.
    checkProposalWithBustShape(P, prop, target, sidecar, onlyMissing);
    if (sidecar !== null) {
      // The record's part must be the chest carrier this draft makes: points placed on another part are not these.
      const carriers = Object.entries(prop.meshes).filter(([, mesh]) => 'contour' in mesh && mesh.contour.bust !== undefined).map(([part]) => part);
      if (!carriers.includes(sidecar.provenance.slot)) {
        throw new PartsError([{ code: 'PROPOSE_BUST_SIDECAR_PART', object: `${sidecar.path} slot`, detail: `is "${sidecar.provenance.slot}"; the chest carrier this draft makes (${carriers.length === 0 ? 'none' : carriers.map((c) => `"${c}"`).join(', ')}) is required: the record's points were placed on another part` }]);
      }
    }
    // The same parts drafted without the recipe: what --write-config measures its edits against, and what issue #572's chain reading compares with.
    const plain = cloth === null ? null : proposeWithBasis(P, joints, wristSnap, gridRule, null, true, bust).proposal;
    // Issue #537: the sections the recipe moves, measured against the same parts drafted without it, spliced before anything is written.
    const written =
      writeArg === undefined || clothArg === undefined || plain === null
        ? null
        : (() => {
            const text = readFileSync(clothArg, 'utf8');
            // Issue #552: bones, constraints and motion.tracks entry by entry; a hand edit the recipe would drop is refused by name.
            // Issue #571: with --from, the same parts drafted a third time with the previous recipe.
            const previous = previousCloth === null ? null : proposeWithBasis(P, joints, wristSnap, gridRule, previousCloth, true, bust).proposal;
            const edits = clothConfigEdits(drafted, plain, JSON.parse(text) as unknown, false, previous);
            return { at: writeArg, input: text, text: writtenClothConfig(clothArg, text, edits), paths: editPaths(edits), vouched: previousCount(edits), returned: plainCount(edits), relative: relativeConfigPaths(dirname(resolve(clothArg)), JSON.parse(text) as Record<string, unknown>) };
          })();
    // Issue #572: the keyed chains CHAIN_LAG reads only once the recipe took its trees' idle keys — in the config written
    // against the --cloth config with --write-config, else in the proposal against the draft without the recipe.
    const leftBehind: { findings: DraftLintFinding[]; unread: string | null } = (() => {
      if (plain === null) return { findings: [], unread: null };
      if (written === null) return { findings: chainsLeftBehind(proposalAsConfig(P, plain), proposalAsConfig(P, prop)), unread: null };
      const read = (what: string, text: string): CharacterConfig | string => {
        try {
          return proposalAsConfig(P, JSON.parse(text) as Record<string, unknown>);
        } catch (err) {
          if (!(err instanceof PartsError)) throw err;
          return `${what} does not load as a config (${err.problems[0].code}: ${err.problems[0].object})`;
        }
      };
      const before = read(String(clothArg), written.input);
      const after = read(written.at, written.text);
      if (typeof before === 'string') return { findings: [], unread: before };
      if (typeof after === 'string') return { findings: [], unread: after };
      return { findings: chainsLeftBehind(before, after), unread: null };
    })();
    const bfile = basisFile(P, prop, basis, cfg === null || cmpPath === undefined ? null : { where: cmpPath, config: cfg });
    const img = drawLandmarks(P, painting, prop.bones, 'PROPOSAL - CORRECT ME');
    const pending = sidecar?.pending ?? null;
    let chest: { patch: Extract<ConfigWritePatch, { kind: 'bust' }>; line: string } | null = null;
    if (target !== null && chestOnly) {
      chest = chestOnlyPatch(target, prop, bust, cleavageSource);
      staged = stageConfigWrite(target, { ...chest.patch, ...(pending === null ? {} : { bustShape: pending }) });
    } else if (target !== null) staged = stageConfigWrite(target, onlyMissing ? { kind: 'proposal-missing', proposal: prop, parts: P.recs } : { kind: 'proposal', proposal: prop, sections: PROPOSAL_CONFIG_SECTIONS, ...(pending === null ? {} : { bustShape: pending }) });
    else if (written !== null) staged = stageConfigWrite({ kind: 'fresh', path: written.at, text: written.text });
    // The record marked applied is staged after the config and renamed in before the config's commit; a failed
    // config commit puts the record back, so the two change together or not at all.
    if (sidecar !== null && sidecar.appliedText !== null && staged !== null) sidecarStaged = stageReplacements([[sidecar.path, sidecar.appliedText]]);
    mkdirSync(render, { recursive: true });
    writeFileSync(join(out, 'proposal.json'), serializeProposal(prop));
    writeFileSync(join(out, BASIS_FILE), serializeBasis(bfile));
    writePng(join(render, 'landmarks.png'), img.full);
    if (img.head !== null) writePng(join(render, 'landmarks_head.png'), img.head);
    let configBytes: Buffer | undefined;
    if (staged !== null) {
      const marked = sidecarStaged;
      if (marked !== null) { marked.commit(); sidecarStaged = null; }
      try { configBytes = staged.commit(); }
      catch (error) {
        if (marked === null) throw error;
        const problems = error instanceof PartsError ? [...error.problems] : [];
        try { marked.undo(); } catch (cleanup) { if (cleanup instanceof PartsError) problems.push(...cleanup.problems); }
        staged = null;
        if (problems.length === 0) throw error;
        throw new PartsError(problems);
      }
      if (target !== null) for (const line of configWriteLines(target, staged.changes)) console.error(line);
      if (chest !== null) console.log(chest.line);
      if (marked !== null && pending !== null && sidecar !== null) {
        console.log(`propose: wrote the pending shape of act ${JSON.stringify(sidecar.provenance.act.act_id)} into meshes.${pending.part}.contour.bust (${pendingFields(pending.fields)}) with the three points; marked it applied in ${sidecar.path}`);
      }
      const writtenPath = target?.path ?? written?.at;
      if (writtenPath !== undefined && P.manifest.assembly_config !== undefined) {
        try {
          const changes = assemblyConfigChanges(writtenPath, P.manifest);
          if (changes.length > 0) console.log(`note: ${assemblyChangeDetail(changes)}`);
        } catch (error) {
          if (!(error instanceof PartsError)) throw error;
          console.log('note: the written config is not ready for assemble; complete its assembly inputs and re-run assemble');
        }
      }
    }
    console.log(`wrote proposal.json (${prop.bones.length} bone entries, ${Object.keys(prop.meshes).length} meshes) and render/landmarks.png (+_head) under ${out}`);
    for (const n of prop.notes) console.log(n.startsWith('WARN  PROPOSE_TORSO_ISLAND_LEFT_OUT:') ? n : `note: ${n}`);
    if (leftBehind.unread !== null) console.log(`note: the keyed chains were not read after the recipe (issue #572): ${leftBehind.unread}`);
    printLint(P, prop, joints, [...draftLint, ...leftBehind.findings]);
    console.log(basisLine(bfile, out));
    if (written !== null && clothArg !== undefined) {
      // Issue #630: the entries a recipe dropped since --from gives back to the draft without the recipe.
      const from = fromArg === undefined ? '' : `; --from ${fromArg}: ${written.vouched} ${written.vouched === 1 ? 'entry' : 'entries'} taken as the previous recipe's draft, ${written.returned} ${written.returned === 1 ? 'entry' : 'entries'} returned to the plain draft`;
      console.log(
        written.paths.length > 0
          ? `wrote ${written.at}: ${clothArg}'s text with ${written.paths.join(', ')} spliced in from the draft; every other byte as read${from}`
          : `wrote ${written.at}: ${clothArg}'s text byte for byte; every entry the recipe drafts is already as drafted${from}`,
      );
      if (written.relative.length > 0 && dirname(resolve(written.at)) !== dirname(resolve(clothArg))) {
        console.log(`note: ${written.relative.map((r) => `${r.at} "${r.value}"`).join(', ')} written as stated; the loader resolves each against the directory the config sits in, ${dirname(written.at)} for ${written.at}, not ${dirname(clothArg)}; put the config beside ${clothArg} or rewrite them`);
      }
    }
    if (cfg !== null) for (const l of compareLines(compare(prop.bones, cfg.bones))) console.log(l);
    if (receiptPath !== undefined && kpPath !== undefined && keypointsBytes !== undefined && writeArg !== undefined && configBytes !== undefined) {
      publishProposalWriteReceipt(receiptPath, kpPath, keypointsBytes, writeArg, configBytes);
    }
    return EXIT_OK;
  } catch (err) {
    if (sidecarStaged !== null) {
      try { sidecarStaged.cancel(); } catch (cleanup) { if (!(cleanup instanceof PartsError)) throw cleanup; }
    }
    if (staged !== null) {
      try { staged.abort(err); } catch (combined) { return printRefusal(combined); }
    }
    return printRefusal(err);
  } finally {
    staged?.cancel();
  }
}

function cmdCompare(args: string[]): number {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!takesValued('compare', flag)) return usage(notTaken('compare', flag));
    const value = args[i + 1];
    if (value === undefined) return usage(`${flag} needs a value`);
    if (flags.has(flag)) return usage(`${flag} is given twice`);
    flags.set(flag, value);
    i++;
  }
  const left = flags.get('--left');
  const right = flags.get('--right');
  if (left === undefined) return usage('compare needs --left <config.json | proposal.json | rig.json>');
  if (right === undefined) return usage('compare needs --right <config.json | proposal.json | rig.json>');
  const map = flags.get('--map') ?? null;
  try {
    const c = loadComparison(left, right, map);
    console.log(`rig-parts compare: left ${left}, right ${right}${map === null ? ', no map' : `, map ${map}`}`);
    for (const l of structureLines(c)) console.log(l);
    const missing = requiredProblems(c, map ?? 'the map');
    for (const p of missing) console.log(failLine(p));
    return missing.length > 0 ? EXIT_REFUSED : EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdLoop(args: string[]): number {
  const palettes = args.filter((a) => a === '--palette').length;
  if (palettes > 1) return usage('--palette is given twice');
  const f = flags(
    args.filter((a) => a !== '--palette'),
    'loop',
    ['--frames', '--out'],
  );
  if (typeof f === 'string') return usage(f);
  const out = f.get('--out') as string;
  const ext = extname(out).toLowerCase();
  if (ext === '.webp') return usage(`--out ${out}: animated WebP needs a VP8/VP8L encoder, which is out of scope; write .png (APNG) or .gif`);
  if (ext !== '.png' && ext !== '.gif') return usage(`--out ${out} is neither .png (APNG) nor .gif`);
  if (palettes === 1 && ext !== '.png') return usage(`--palette selects the indexed APNG, so --out must be a .png; ${out} is a GIF, which is always one palette`);
  try {
    loopStage(f.get('--frames') as string, out, ext === '.gif' ? 'gif' : palettes === 1 ? 'indexed' : 'apng', console.log);
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdAssemble(args: string[]): number {
  let fixedClock: string | undefined;
  try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
  const flags = new Map<string, string>();
  const alts: AlternateCliInput[] = [];
  let propose = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--propose-plan') {
      propose = true;
      continue;
    }
    if (!takesValued('assemble', flag)) return usage(notTaken('assemble', flag));
    const value = args[i + 1];
    if (value === undefined) return usage(`${flag} needs a value`);
    if (flag === '--alt') {
      const parsed = parseAltArg(value);
      if (typeof parsed === 'string') return usage(parsed);
      if (alts.some((a) => a.name === parsed.name)) return usage(`--alt set "${parsed.name}" is given twice`);
      alts.push(parsed);
      i++;
      continue;
    }
    if (flags.has(flag)) return usage(`${flag} is given twice`);
    flags.set(flag, value);
    i++;
  }
  // --head is optional (issue #359): without it the full run is the one run, and it must hold the face.
  for (const f of ['--source', '--full', '--config']) if (!flags.has(f)) return usage(`assemble needs ${f}`);
  if (propose && flags.has('--requirements')) return usage('--requirements belongs to assemble output, not --propose-plan');
  if (propose && (flags.has('--out') || flags.has('--emit-fill-masks') || flags.has('--seam') || flags.has('--project') || alts.length > 0)) return usage('--propose-plan prints to the console; it takes none of --out, --emit-fill-masks, --seam, --project, --alt');
  if (!propose && flags.has('--write-config')) return usage('--write-config belongs to assemble --propose-plan');
  if (!propose && flags.has('--out') && flags.has('--emit-fill-masks')) return usage('--out and --emit-fill-masks are two modes; give one');
  if (!propose && !flags.has('--out') && !flags.has('--emit-fill-masks')) return usage('assemble needs --out <dir>');
  const seam = flags.get('--seam');
  if (seam !== undefined && !(SEAM_RULES as readonly string[]).includes(seam)) return usage(`--seam ${seam}; one of ${SEAM_RULES.join(', ')} is required`);
  const project = flags.get('--project');
  if (project !== undefined && !(PROJECT_RULES as readonly string[]).includes(project)) return usage(`--project ${project}; one of ${PROJECT_RULES.join(', ')} is required`);
  const [source, full, config] = ['--source', '--full', '--config'].map((f) => flags.get(f) as string);
  const head = flags.get('--head') ?? null;
  const writePath = flags.get('--write-config');
  if (writePath !== undefined && resolve(writePath) !== resolve(config)) return usage('--write-config must name the same file as --config for assemble --propose-plan (assemble --propose-plan updates --config in place; only propose --cloth --write-config writes to a new file)');
  let staged: StagedConfigWrite | null = null;
  try {
    if (propose) {
      const target = writePath === undefined ? null : readConfigWriteTarget(writePath);
      const src = readSource(source);
      const cfg = loadEarlyConfig(config, 'layers');
      const regionTakes = (cfg.assemble.take ?? []).filter((item) => 'seed' in item);
      if (regionTakes.length > 0) {
        throw new PartsError(regionTakes.map((item) => ({
          code: 'ASSEMBLE_REGION_TAKE_PLAN',
          object: `config.assemble.take part "${item.part}" from "${item.run_dir}"`,
          detail: `seeded region take (${item.run}, seed [${item.seed.join(', ')}]): region takes require a declared plan and setup_painting requirements at assemble/build; draft the plan before declaring a region take`,
        })));
      }
      const runs = applyTakenLayers(readRuns(full, head), src, { ...cfg, assemble: { ...cfg.assemble, plan: undefined } }, config);
      const g = proposeFields(cfg, runs.single ? { w: src.width, h: src.height } : null);
      const geometry = { sourceW: src.width, sourceH: src.height, ...g };
      const proposal = runs.single ? proposeSinglePlan(runs.full, geometry) : proposePlan(runs.full, runs.head, geometry);
      proposal.notes.unshift(...runs.notes);
      if (target !== null) {
        staged = stageConfigWrite(target, { kind: 'assemble-plan', plan: proposal.plan, extend_below_crop: proposal.extend_below_crop });
        staged.commit();
        for (const line of configWriteLines(target, staged.changes)) console.error(line);
      }
      console.log(JSON.stringify(proposal, null, 2));
      return EXIT_OK;
    }
    if (flags.has('--emit-fill-masks')) {
      const cfg = loadEarlyConfig(config, 'assemble', project as ProjectRule | undefined);
      if ((cfg.assemble.cuts ?? []).length === 0) return usage('assemble --emit-fill-masks requires at least one entry in config.assemble.cuts');
      emitFillMasksStage(
        { source, full, head, config, outDir: flags.get('--emit-fill-masks') as string, ...(flags.has('--requirements') ? { requirements: flags.get('--requirements') as string } : {}), ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }) },
        console.log,
      );
      return EXIT_OK;
    }
    const out = flags.get('--out') as string;
    clearRunStamp(out);
    const pkg = readPackageIdentity(join(import.meta.dir, 'package.json'));
    const startedAt = fixedClock ?? new Date().toISOString();
    let wrapperInputs: ReturnType<typeof bindAssembleWrapperInputs>;
    let route: PartsRoute | undefined;
    const result = assembleStage(
      { source, full, head, config, ...(flags.has('--requirements') ? { requirements: flags.get('--requirements') as string } : {}), ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }), ...(alts.length === 0 ? {} : { alts }) },
      { partsJson: join(out, 'rig', 'parts.json'), partsDir: join(out, 'rig', 'parts'), recomposite: join(out, 'render', 'recomposite_rig.png'), errorMap: join(out, 'render', ERROR_MAP_FILE) },
      console.log,
      (readings) => {
        wrapperInputs = bindAssembleWrapperInputs(readings);
        route = readings.route;
      },
    );
    const finishedAt = fixedClock ?? new Date().toISOString();
    writeRunStamp({ pkg, command: 'assemble', route, startedAt, finishedAt, outDir: out, configPath: config, inputs: { cwd: process.cwd(), source, full, head }, wrapperInputs, outputPaths: assembleOutputFiles(out, result) });
    return EXIT_OK;
  } catch (err) {
    if (staged !== null) {
      try { staged.abort(err); } catch (combined) { return printRefusal(combined); }
    }
    return printRefusal(err);
  } finally {
    staged?.cancel();
  }
}

/** Parse `--flag value` pairs and bare `--switch`es, as the command's {@link TAKES} row names them; a string is a usage error. */
function comfyFlags(args: string[], command: 'comfy seethrough' | 'comfy paint' | 'comfy plate' | 'comfy matte'): { v: Map<string, string>; on: Set<string> } | string {
  const switches: readonly string[] = TAKES[command].switches;
  const v = new Map<string, string>();
  const on = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (switches.includes(flag)) {
      if (on.has(flag)) return `${flag} is given twice`;
      on.add(flag);
      continue;
    }
    if (!takesValued(command, flag)) return notTaken(command, flag);
    const value = args[i + 1];
    if (value === undefined) return `${flag} needs a value`;
    if (v.has(flag)) return `${flag} is given twice`;
    v.set(flag, value);
    i++;
  }
  return { v, on };
}

/** The resolved flag or fallback must be an integer at or above `min`; a string is a usage error. */
function intFlag(v: Map<string, string>, flag: string, fallback: number, min: number, fallbackSource = flag): number | string {
  const raw = v.get(flag);
  const n = raw === undefined ? fallback : Number(raw);
  return Number.isInteger(n) && n >= min ? n : `${raw === undefined ? fallbackSource : flag} ${raw ?? fallback} is not an integer of at least ${min}`;
}

/** A seconds flag above 0, or its stated default. */
function secondsFlag(v: Map<string, string>, flag: string, fallback: number): number | string {
  const raw = v.get(flag);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : `${flag} ${raw} is not a number of seconds above 0`;
}

/** Flags `comfy plate --mode foreground` does not take: it runs no box and no model. */
const PLATE_BOX_FLAGS = ['--graph', '--model', '--checkpoint-sha256', '--seed', '--grow', '--steps', '--cfg', '--prompt', '--negative', '--host', '--wait', '--timeout', '--poll'];

async function cmdComfyPlate(v: Map<string, string>, on: Set<string> = new Set()): Promise<number> {
  const mode = v.get('--mode');
  if (mode !== 'background' && mode !== 'foreground' && mode !== 'occluder') return usage(`comfy plate needs --mode background, foreground or occluder${mode === undefined ? '' : `; got "${mode}"`}`);
  // Issue #1230: the occluder mode reads its mask from --occluder and nothing else; the other modes never read one.
  if (mode === 'occluder' && v.has('--mask-from')) return usage('comfy plate --mode occluder reads its mask from --occluder; --mask-from is for --mode background or foreground');
  if (mode === 'occluder' && !v.has('--occluder')) return usage('comfy plate --mode occluder needs --occluder <rgba png>');
  if (mode !== 'occluder') for (const x of ['--occluder', '--holes']) if (v.has(x) || on.has(x)) return usage(`${x} is for --mode occluder`);
  const painting = v.get('--painting');
  if (painting === undefined) return usage('comfy plate needs --painting <png>');
  const out = v.get('--out');
  if (out === undefined) return usage('comfy plate needs --out <dir>');
  try {
    if (mode === 'foreground') {
      const extra = PLATE_BOX_FLAGS.filter((x) => v.has(x));
      if (extra.length > 0) return usage(`comfy plate --mode foreground runs no box and no model; ${extra.join(', ')} ${extra.length === 1 ? 'is' : 'are'} for --mode background`);
      console.log(`rig-parts comfy plate: foreground ${painting} -> ${out}`);
      const r = runForeground({ painting, maskFrom: v.get('--mask-from'), out });
      console.log(`  mask from ${r.mask.source} ${r.mask.from}; no box, no model (graph ${r.graph})`);
      console.log(`  wrote ${join(out, r.output.path)} (sha256 ${r.output.sha256}), ${r.mask.path} and receipt.json`);
      return EXIT_OK;
    }
    const graph = v.get('--graph') ?? 'lama';
    if (graph !== 'lama' && graph !== 'core') return usage(`--graph ${graph} is not lama or core`);
    const wait = secondsFlag(v, '--wait', 1800);
    const timeout = secondsFlag(v, '--timeout', 3600);
    const poll = secondsFlag(v, '--poll', 3);
    for (const x of [wait, timeout, poll]) if (typeof x === 'string') return usage(x);
    const seed = intFlag(v, '--seed', 0, 0);
    const grow = intFlag(v, '--grow', DEFAULT_GROW_PX, 0);
    const steps = intFlag(v, '--steps', 30, 1);
    for (const x of [seed, grow, steps]) if (typeof x === 'string') return usage(x);
    if (graph === 'lama') for (const x of ['--steps', '--prompt', '--negative']) if (v.has(x)) return usage(`${x} is for --graph core; the lama graph takes no prompt and no steps`);
    const cfg = coreCfg(v.get('--cfg'), graph);
    console.log(`rig-parts comfy plate: ${mode} (${graph}) ${painting} -> ${out}`);
    // Every local refusal (no source mask, the checksum, the grid) comes before the host is resolved.
    const r = await runBackground(
      () => new ComfyClient(resolveHost(v.get('--host'), process.env.COMFY_HOST), { poll: poll as number, request: 30, wait: wait as number }),
      { mode, painting, maskFrom: v.get('--mask-from'), ...(mode === 'occluder' ? { occluder: v.get('--occluder'), holes: on.has('--holes') } : {}), out, graph, model: v.get('--model'), checkpointSha256: v.get('--checkpoint-sha256'), seed: seed as number, growPx: grow as number, steps: steps as number, ...(v.has('--cfg') ? { cfg } : {}), prompt: v.get('--prompt'), negative: v.get('--negative'), wait: wait as number, timeout: timeout as number },
      (l) => console.log(l),
    );
    console.log(`  wrote ${join(out, r.output.path)} (sha256 ${r.output.sha256}), ${r.mask.path} and receipt.json; model ${r.model?.name} (checkpoint sha256 declared), GPU ${r.gpu}`);
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

async function cmdComfyMatte(v: Map<string, string>): Promise<number> {
  const painting = v.get('--painting');
  const out = v.get('--out');
  if (painting === undefined || out === undefined) return usage('comfy matte needs --painting <png> and --out <dir>');
  const resolution = intFlag(v, '--resolution', 1024, 64);
  const threshold = intFlag(v, '--threshold', 10, 0);
  const wait = secondsFlag(v, '--wait', 1800);
  const timeout = secondsFlag(v, '--timeout', 3600);
  const poll = secondsFlag(v, '--poll', 3);
  for (const n of [resolution, threshold, wait, timeout, poll]) if (typeof n === 'string') return usage(n);
  try {
    const receipt = await runMatte(
      () => new ComfyClient(resolveHost(v.get('--host'), process.env.COMFY_HOST), { poll: poll as number, request: 30, wait: wait as number }),
      { painting, out, node: v.get('--node'), model: v.get('--model'), checkpointSha256: v.get('--checkpoint-sha256'), resolution: resolution as number, threshold: threshold as number, wait: wait as number, timeout: timeout as number },
      line => console.log(line),
    );
    console.log(`  wrote model-mask.png, mask.png and receipt.json; mask sha256 ${receipt.output.sha256}; checkpoint sha256 declared`);
    return EXIT_OK;
  } catch (err) { return printRefusal(err); }
}

async function cmdComfy(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  if (sub !== 'seethrough' && sub !== 'paint' && sub !== 'plate' && sub !== 'matte') return usage(`comfy takes seethrough, paint, plate or matte; got ${sub === undefined ? 'nothing' : `"${sub}"`}`);
  const f = comfyFlags(rest, `comfy ${sub}`);
  if (typeof f === 'string') return usage(f);
  if (sub === 'plate') return cmdComfyPlate(f.v, f.on);
  if (sub === 'matte') return cmdComfyMatte(f.v);
  const { v, on } = f;
  if (on.has('--offload') && on.has('--no-offload')) return usage('--offload and --no-offload cannot be combined');
  const wait = secondsFlag(v, '--wait', 1800);
  const timeout = secondsFlag(v, '--timeout', 3600);
  const poll = secondsFlag(v, '--poll', 3);
  for (const x of [wait, timeout, poll]) if (typeof x === 'string') return usage(x);
  const out = v.get('--out');
  if (out === undefined) return usage(`comfy ${sub} needs --out <dir>`);
  const configPath = v.get('--config');
  if (sub === 'paint' && configPath === undefined) return usage('comfy paint needs --config <config.json>');
  try {
    // The config is a local file, so it is answered before any host is: a
    // config comfy paint cannot paint from is refused with no box named.
    const paint = sub === 'paint' ? loadPaintConfig(configPath as string) : null;
    const cfg = paint === null ? null : paint.config;
    const early = sub === 'seethrough' && configPath !== undefined ? loadEarlyConfig(configPath, 'layers') : undefined;
    const depthConfig = early?.depth;
    const depthRun = v.get('--depth-run');
    if (sub === 'seethrough' && depthConfig !== undefined && depthRun !== 'full' && depthRun !== 'head') return usage('active config.depth requires --depth-run <full|head>; the source run is not inferred');
    if (sub === 'seethrough' && depthConfig === undefined && depthRun !== undefined) return usage('--depth-run requires --config with an explicit depth block');
    if (sub === 'seethrough') {
      const image = v.get('--image');
      if (image === undefined) return usage('comfy seethrough needs --image <png>');
      const resolution = intFlag(v, '--resolution', early?.seethrough.resolution ?? 1024, 64, 'config.seethrough.resolution');
      const steps = v.has('--steps') || early === undefined ? intFlag(v, '--steps', 30, 1) : early.seethrough.steps;
      const seed = v.has('--seed') || early === undefined ? intFlag(v, '--seed', 42, 0) : early.seethrough.seed;
      for (const x of [resolution, steps, seed]) if (typeof x === 'string') return usage(x);
      const prefix = v.get('--prefix') ?? 'spine_parts';
      if (!/^[A-Za-z0-9_-]+$/.test(prefix)) return usage(`--prefix ${prefix} is not letters, digits, "_" and "-"`);
      const cliOffload = on.has('--offload') || on.has('--no-offload');
      if (early !== undefined) {
        const missing: Problem[] = [];
        if (!v.has('--steps') && early.seethrough.steps === undefined) {
          missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.steps', detail: 'is absent and required by comfy seethrough; set config.seethrough.steps or pass --steps <n>' });
        }
        if (!v.has('--seed') && early.seethrough.seed === undefined) {
          missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.seed', detail: 'is absent and required by comfy seethrough; set config.seethrough.seed or pass --seed <n>' });
        }
        if (!cliOffload && early.seethrough.offload === undefined) {
          missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.offload', detail: 'is absent and required by comfy seethrough; set config.seethrough.offload or pass --offload or --no-offload' });
        }
        if (missing.length > 0) throw new PartsError(missing);
      }
      const offload = on.has('--offload') ? true : on.has('--no-offload') ? false : (early?.seethrough.offload ?? false);
      const host = resolveHost(v.get('--host'), process.env.COMFY_HOST);
      const client = new ComfyClient(host, { poll: poll as number, request: 30, wait: wait as number });
      const run = {
        image,
        out,
        prefix,
        resolution: resolution as number,
        steps: steps as number,
        seed: seed as number,
        offload,
        lama: on.has('--lama'),
        quant: on.has('--nf4') ? ('nf4' as const) : ('none' as const),
        wait: wait as number,
        timeout: timeout as number,
        ...(depthConfig === undefined ? {} : { depth: { config: depthConfig, run: depthRun as 'full' | 'head', base: dirname(resolve(configPath as string)) } }),
      };
      console.log(`rig-parts comfy seethrough: ${image} -> ${out}`);
      const source = (key: 'resolution' | 'steps' | 'seed' | 'offload'): string => {
        if (v.has(`--${key}`) || (key === 'offload' && cliOffload)) return 'cli';
        if (early !== undefined && Object.hasOwn(early.seethrough, key) && early.seethrough[key] !== undefined) return `config.seethrough.${key}`;
        return 'default';
      };
      console.log(`  resolution ${run.resolution} (source=${source('resolution')}), steps ${run.steps} (source=${source('steps')}), seed ${run.seed} (source=${source('seed')}), offload ${run.offload} (source=${source('offload')}); lama ${run.lama}, quant ${run.quant}; wait <= ${run.wait} s, timeout ${run.timeout} s`);
      if (early === undefined) console.log('  no config loaded; give --config <config.json> to use config.seethrough settings; explicit CLI flags override them');
      const r = await runSeeThrough(client, run, (l) => console.log(l));
      console.log(`  ${r.layers.length} layer(s) on a ${r.canvas[0]}x${r.canvas[1]} canvas, read back green by the layer reader: ${r.layers.join(', ')}`);
      console.log(`  wrote ${join(out, 'layers.json')}, meta.json, parts/ (${r.layers.length} PNG) and previews/ (${r.previews.length} PNG); GPU job ended`);
      return EXIT_OK;
    }
    const host = resolveHost(v.get('--host'), process.env.COMFY_HOST);
    const client = new ComfyClient(host, { poll: poll as number, request: 30, wait: wait as number });
    if (cfg === null) return usage('comfy paint needs --config <config.json>');
    const seeds = intFlag(v, '--seeds', 1, 1);
    if (typeof seeds === 'string') return usage(seeds);
    const seed0 = intFlag(v, '--seed0', cfg.generation.seed, 0);
    if (typeof seed0 === 'string') return usage(seed0);
    console.log(`rig-parts comfy paint: ${cfg.key} -> ${out}`);
    console.log(`  ${seeds} seed(s) from ${seed0}${v.has('--seed0') ? '' : ' (generation.seed)'}; wait <= ${wait} s per seed, timeout ${timeout} s`);
    const done = await runPainting(client, { config: cfg, pose: paint === null ? null : paint.pose, out, seeds, seed0, wait: wait as number, timeout: timeout as number }, (l) => console.log(l));
    console.log(`  wrote ${done.length} painting(s): ${done.map((d) => `${d.file} ${d.size[0]}x${d.size[1]} in ${d.elapsed.toFixed(1)} s`).join(', ')}; GPU job(s) ended`);
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdInputs(args: string[]): number {
  const f = flags(args, 'inputs', ['--source', '--config', '--out']);
  if (typeof f === 'string') return usage(f);
  const source = f.get('--source') as string;
  const out = f.get('--out') as string;
  try {
    if (!existsSync(source)) throw new PartsError([{ code: 'INPUTS_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is required' }]);
    const cfg = loadEarlyConfig(f.get('--config') as string, 'layers');
    const painting = readPng(source);
    const r = makeInputs(painting, cfg, source);
    mkdirSync(out, { recursive: true });
    writePng(join(out, 'st_input_full.png'), r.full);
    console.log(`rig-parts inputs: ${source} (${painting.width}x${painting.height}) -> ${out}`);
    console.log(
      r.padTop > 0
        ? `  st_input_full.png ${r.full.width}x${r.full.height}: the painting at y ${r.padTop}, white above and below (${r.padTop} + ${r.full.height - painting.height - r.padTop} px)`
        : `  st_input_full.png ${r.full.width}x${r.full.height}: the painting at x ${r.padLeft}, white either side (${r.padLeft} + ${r.full.width - painting.width - r.padLeft} px)`,
    );
    if (r.head !== null && r.headBox !== null) {
      writePng(join(out, 'st_input_head.png'), r.head);
      console.log(`  st_input_head.png ${r.head.width}x${r.head.height}: seethrough.head_box [${r.headBox.join(', ')}]`);
    } else {
      console.log('  no seethrough.head_box in the config, so no st_input_head.png: run the full See-through pass, then `propose --head-box`, then this again');
    }
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdBuild(args: string[]): number {
  const flags = new Map<string, string>();
  const alts: AlternateCliInput[] = [];
  // The bare switches build takes: --loop its own, --seam-pairs and --keep-stills check's, forwarded (issue #257).
  const on = new Set<string>();
  const switches: readonly string[] = TAKES.build.switches;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (switches.includes(flag)) {
      if (on.has(flag)) return usage(`${flag} is given twice`);
      on.add(flag);
      continue;
    }
    // A check flag whose value build supplies itself (--rig, --parts) is refused with what build reads instead (issue #257).
    const supplied = suppliedCheckFlag(flag);
    if (supplied !== null) return usage(supplied);
    if (!takesValued('build', flag)) return usage(notTaken('build', flag));
    const value = args[i + 1];
    if (value === undefined) return usage(`${flag} needs a value`);
    if (flag === '--alt') {
      const parsed = parseAltArg(value);
      if (typeof parsed === 'string') return usage(parsed);
      if (alts.some((a) => a.name === parsed.name)) return usage(`--alt set "${parsed.name}" is given twice`);
      alts.push(parsed);
      i++;
      continue;
    }
    if (flags.has(flag)) return usage(`${flag} is given twice`);
    flags.set(flag, value);
    i++;
  }
  // --head is optional (issue #359), as for assemble.
  for (const f of ['--config', '--source', '--full', '--out']) if (!flags.has(f)) return usage(`build needs ${f}`);
  if (on.has('--all-sets') && flags.has('--set')) return usage('--set and --all-sets are two modes; give one');
  const seam = flags.get('--seam');
  if (seam !== undefined && !(SEAM_RULES as readonly string[]).includes(seam)) return usage(`--seam ${seam}; one of ${SEAM_RULES.join(', ')} is required`);
  const project = flags.get('--project');
  if (project !== undefined && !(PROJECT_RULES as readonly string[]).includes(project)) return usage(`--project ${project}; one of ${PROJECT_RULES.join(', ')} is required`);
  const edges = pageEdgesOf(flags.get('--page-edges'));
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(flags.get('--pack-shape'));
  if (!isPackShape(shape)) return usage(shape);
  const keys = idleKeysOf(flags.get('--idle-keys'));
  if (!isIdleKeys(keys)) return usage(keys);
  const loop = on.has('--loop');
  const leadText = flags.get('--lead-in');
  if (leadText !== undefined && !/^[1-9][0-9]*$/.test(leadText)) return usage(`--lead-in ${leadText}; a whole number of idle periods, 1 or more, is required`);
  if (leadText !== undefined && !loop) return usage('--lead-in needs --loop; it says which frames the loop is encoded from');
  let size: number | undefined;
  try {
    size = parsePageSize(flags.get('--page-size'));
  } catch (err) {
    return printRefusal(err);
  }
  const [config, source, full, out] = ['--config', '--source', '--full', '--out'].map((f) => flags.get(f) as string);
  const head = flags.get('--head') ?? null;
  const requirements = flags.get('--requirements');
  const environment = flags.get('--environment');
  const windBand = flags.get('--wind-band');
  let bin: string;
  let fixedClock: string | undefined;
  let pkg: { name: string; version: string };
  try {
    fixedClock = runStampClock();
    pkg = readPackageIdentity(join(import.meta.dir, 'package.json'));
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  clearRunRecord(out, BUILD_RUN_FILE);
  const startedAt = fixedClock ?? new Date().toISOString();
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-build-'));
  try {
    let wrapperPngs: RunStampInputEntry<BuildWrapperRole>[] | undefined;
    let route: PartsRoute | undefined;
    const r = build(
      { config, source, full, head, out, ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }), loop, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(requirements === undefined ? {} : { requirements }), idleKeys: keys, ...(leadText === undefined ? {} : { leadIn: Number(leadText) }), seamPairs: on.has('--seam-pairs'), keepStills: on.has('--keep-stills'), noExtremes: on.has('--no-extremes'), ...(alts.length === 0 ? {} : { alts }), ...(flags.has('--set') ? { set: flags.get('--set') as string } : {}), allSets: on.has('--all-sets'), ...(environment === undefined ? {} : { environment }), ...(windBand === undefined ? {} : { windBand }) },
      { rig: rigcRunner(bin), check: rigcRunner(bin), checkBin: bin, scratch: join(scratch, 'rig-gate'), stages: {
        assemble: (input, outputs) => {
          const reading = runBuildProcess({ stage: 'assemble', bin, input, outputs }, join(scratch, 'workers'));
          wrapperPngs = reading?.wrapperPngs;
          route = reading?.route;
          return reading;
        },
        rig: (input, _rigc, gateScratch) => runBuildProcess({ stage: 'rig', bin, input, scratch: gateScratch }, join(scratch, 'workers')),
        check: (input, _rigc, checkBin) => runBuildProcess({ stage: 'check', bin: checkBin, input }, join(scratch, 'workers')),
      } },
      console.log,
    );
    // Issue #1541: written whenever this build's check completed its report, green or not.
    if (r.check !== null) {
      const cwd = process.cwd();
      writeRunRecord({ pkg, command: 'build', route, startedAt, finishedAt: fixedClock ?? new Date().toISOString(), outDir: out, configPath: config,
        inputs: { cwd, source, full, head, requirements, environment, windBand, alts },
        ...(wrapperPngs === undefined ? {} : { wrapperPngs }),
        outputs: [...BUILD_OWNS, ...BUILD_OWNS_FILES, ...buildAllocationOutputFiles(out)], argv: recordArgv('build', args, BUILD_ARGV, out, cwd) });
    }
    return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function cmdCompose(args: string[]): number {
  const on = new Set<string>();
  // Keep an output that was parsed before a later syntax error so this invocation clears its stale refusal.
  const values = new Map<string, string>();
  const f = flags(args, 'compose', [], on, values);
  const out = values.get('--out');
  if (out !== undefined) clearComposeRefusal(out);
  if (typeof f === 'string') return usage(f);
  const seamRequest = f.get('--motion-seams');
  const verifySeams = f.get('--verify-motion-seams');
  if (verifySeams !== undefined) {
    if (seamRequest === undefined || f.size !== 2 || on.size > 0) return usage('--verify-motion-seams takes only --motion-seams <request.json>');
    try {
      const verdict = verifyComposeSeams(verifySeams, readComposeSeamRequest(seamRequest));
      console.log(`bound motion seams: ${verdict.status} — ${verdict.reason}, ${verdict.frameCount} verified frame(s); binding SHA-256 ${verdict.bindingSha256}`);
      return verdict.status === 'PASS' ? EXIT_OK : EXIT_REFUSED;
    } catch (err) {
      return printRefusal(err);
    }
  }
  const scene = f.get('--scene');
  if (scene === undefined) return usage('compose needs --scene <value>');
  if (out === undefined) return usage('compose needs --out <value>');
  const profile = f.get('--output-profile');
  if (profile !== undefined && profile !== 'preview') return usage(`--output-profile ${JSON.stringify(profile)}; preview is required when this flag is given`);
  const outputProfile = profile ?? (on.has('--no-extremes') ? 'no-extremes' : undefined);
  const loopSeam = parseLoopSeamFlags(f);
  if (typeof loopSeam === 'string') return usage(loopSeam);
  clearComposeRun(out);
  clearComposeSeams(out);
  let input: ComposeInput;
  try {
    const size = parsePageSize(f.get('--page-size'));
    const req = f.get('--requirements');
    const accept = f.get('--accept');
    const motionSeams = seamRequest === undefined ? undefined : readComposeSeamRequest(seamRequest);
    input = {
      scene, out, ...(size === undefined ? {} : { pageSize: size }),
      ...(req === undefined ? {} : { requirements: req }), ...(accept === undefined ? {} : { accept: accept.split(',') }),
      ...(loopSeam === undefined ? {} : { loopSeam }),
      ...(motionSeams === undefined ? {} : { motionSeams }),
      ...(outputProfile === undefined ? {} : { outputProfile }),
    };
  } catch (err) {
    return printRefusal(err);
  }
  if (isComposePreviewWithLoopSeam(input)) {
    const r = composeStage(input, printRefusal, console.log);
    return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
  }
  let bin: string;
  try {
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-compose-'));
  try {
    const r = composeStage(
      input,
      { rig: rigcRunner(bin), check: rigcRunner(bin), checkBin: bin, scratch: join(scratch, 'gate') },
      console.log,
    );
    return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function cmdMeshDraft(args: string[]): number {
  // The one switch mesh-draft takes (#295): taken out before the valued flags are read.
  const more = args.filter((a) => a === MORE_TRIANGLES_FLAG).length;
  if (more > 1) return usage(`${MORE_TRIANGLES_FLAG} is given twice`);
  const f = flags(
    args.filter((a) => a !== MORE_TRIANGLES_FLAG),
    'mesh-draft',
    ['--config', '--parts', '--out'],
  );
  if (typeof f === 'string') return usage(f);
  const keys = idleKeysOf(f.get('--idle-keys'));
  if (!isIdleKeys(keys)) return usage(keys);
  const edges = pageEdgesOf(f.get('--page-edges'));
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(f.get('--pack-shape'));
  if (!isPackShape(shape)) return usage(shape);
  let size: number | undefined;
  try {
    size = parsePageSize(f.get('--page-size'));
  } catch (err) {
    return printRefusal(err);
  }
  let bin: string;
  try {
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-mesh-draft-'));
  try {
    const req = f.get('--requirements');
    meshDraftStage(
      { config: f.get('--config') as string, parts: f.get('--parts') as string, out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(more === 1 ? { moreTriangles: true } : {}) },
      rigcRunner(bin),
      bin,
      scratch,
      console.log,
    );
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** `mesh-stats --config <config.json> --parts <dir>` (issue #566): every configured mesh's counts, through the rig stage's own `buildRig`, without rigc. Writes nothing. */
function cmdMeshStats(args: string[]): number {
  const f = flags(args, 'mesh-stats', ['--config', '--parts']);
  if (typeof f === 'string') return usage(f);
  try {
    meshStatsStage({ config: f.get('--config') as string, parts: f.get('--parts') as string }, console.log);
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

/** `remesh` (issue #495): one part of a gated rig re-fitted under a requested mesh entry, into a new revision. */
function cmdRemesh(args: string[]): number {
  // Issue #617: --record-input-check carries no value, so it is taken out before the valued flags are read.
  const record = args.filter((a) => a === '--record-input-check').length;
  if (record > 1) return usage('--record-input-check is given twice');
  const f = flags(args.filter((a) => a !== '--record-input-check'), 'remesh', ['--rig', '--config', '--parts', '--part', '--out']);
  if (typeof f === 'string') return usage(f);
  if (f.has('--mesh') === f.has('--delta')) return usage('remesh needs exactly one of --mesh, --delta');
  const keys = idleKeysOf(f.get('--idle-keys'));
  if (!isIdleKeys(keys)) return usage(keys);
  const edges = pageEdgesOf(f.get('--page-edges'));
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(f.get('--pack-shape'));
  if (!isPackShape(shape)) return usage(shape);
  let size: number | undefined;
  try {
    size = parsePageSize(f.get('--page-size'));
  } catch (err) {
    return printRefusal(err);
  }
  let bin: string;
  try {
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  const runner = rigcRunner(bin);
  const said = runner(['--version']);
  const rigcVersion = said.status === 0 ? (said.out.trim().split('\n')[0] ?? '') : '';
  if (rigcVersion === '') return printRefusal(new PartsError([{ code: 'REMESH_RIGC_GREEN', object: 'rigc --version', detail: `exited ${said.status}${rigcRanClause(said)}; the provenance names the rigc that gated the revision, so its version is required` }]));
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-remesh-'));
  try {
    const req = f.get('--requirements');
    const ic = f.get('--input-check');
    remeshStage(
      { rig: f.get('--rig') as string, config: f.get('--config') as string, parts: f.get('--parts') as string, part: f.get('--part') as string, ...(f.has('--mesh') ? { mesh: f.get('--mesh') as string } : { delta: f.get('--delta') as string }), out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(ic === undefined ? {} : { inputCheck: ic }), ...(record === 1 ? { recordInputCheck: true } : {}) },
      runner,
      bin,
      { parts: version(), rigc: rigcVersion },
      scratch,
      console.log,
    );
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** `retune` (issue #527): the constraints and the idle a config states, spliced onto a gated rig, into a new revision. */
function cmdRetune(args: string[]): number {
  // Issue #617: --record-input-check carries no value, so it is taken out before the valued flags are read.
  const record = args.filter((a) => a === '--record-input-check').length;
  if (record > 1) return usage('--record-input-check is given twice');
  const f = flags(args.filter((a) => a !== '--record-input-check'), 'retune', ['--rig', '--config', '--parts', '--out']);
  if (typeof f === 'string') return usage(f);
  const keys = idleKeysOf(f.get('--idle-keys'));
  if (!isIdleKeys(keys)) return usage(keys);
  const edges = pageEdgesOf(f.get('--page-edges'));
  if (!isPageEdges(edges)) return usage(edges);
  const shape = packShapeOf(f.get('--pack-shape'));
  if (!isPackShape(shape)) return usage(shape);
  let size: number | undefined;
  try {
    size = parsePageSize(f.get('--page-size'));
  } catch (err) {
    return printRefusal(err);
  }
  let bin: string;
  try {
    bin = findRigc(import.meta.dir, process.env.PATH ?? '');
  } catch (err) {
    return printRefusal(err);
  }
  const runner = rigcRunner(bin);
  const said = runner(['--version']);
  const rigcVersion = said.status === 0 ? (said.out.trim().split('\n')[0] ?? '') : '';
  if (rigcVersion === '') return printRefusal(new PartsError([{ code: 'RETUNE_RIGC_GREEN', object: 'rigc --version', detail: `exited ${said.status}${rigcRanClause(said)}; the provenance names the rigc that gated the revision, so its version is required` }]));
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-retune-'));
  try {
    const req = f.get('--requirements');
    const ic = f.get('--input-check');
    retuneStage(
      { rig: f.get('--rig') as string, config: f.get('--config') as string, parts: f.get('--parts') as string, out: f.get('--out') as string, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(req === undefined ? {} : { requirements: req }), ...(ic === undefined ? {} : { inputCheck: ic }), ...(record === 1 ? { recordInputCheck: true } : {}) },
      runner,
      bin,
      { parts: version(), rigc: rigcVersion },
      scratch,
      console.log,
    );
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * `painting --keypoints <k.json> [--person <id>] [--form standee|illustration] <painting.png>` (issues #350, #931):
 * what the painting must be before See-through runs on it, read off its pixels and the body-18 joints
 * `propose --keypoints` reads. Writes nothing.
 */
function cmdPainting(args: string[]): number {
  const flags = new Map<string, string>();
  const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) {
      paths.push(a);
      continue;
    }
    if (!takesValued('painting', a)) return usage(notTaken('painting', a));
    const value = args[i + 1];
    if (value === undefined) return usage(`${a} needs a value`);
    if (flags.has(a)) return usage(`${a} is given twice`);
    flags.set(a, value);
    i++;
  }
  const kpPath = flags.get('--keypoints');
  if (kpPath === undefined) return usage('painting needs --keypoints <file>, the body-18 joints of the figure in painting px (the file propose --keypoints reads)');
  const form = paintingFormOf(flags.get('--form'));
  if (!isPaintingForm(form)) return usage(form);
  if (paths.length !== 1) return usage(`painting takes one painting path; got ${paths.length}`);
  const source = paths[0];
  try {
    if (!existsSync(source)) throw new PartsError([{ code: 'PAINTING_SOURCE_PRESENT', object: source, detail: 'no such file; the painting to check is required' }]);
    let painting: ReturnType<typeof readPng>;
    try {
      painting = readPng(source);
    } catch (err) {
      throw new PartsError([{ code: 'PAINTING_SOURCE_DECODES', object: source, detail: `${(err as Error).message}; a PNG is required` }]);
    }
    const kp = loadKeypoints(kpPath);
    checkImageSize(kp, painting.width, painting.height, kpPath, source);
    const person = choosePerson(kp, flags.get('--person'), kpPath);
    console.log(`rig-parts painting${form === 'illustration' ? ' (--form illustration)' : ''}: ${source}, joints from ${kpPath} person "${person.id}" (source: ${kp.source})`);
    const r = checkPainting(painting, person, source, kpPath, form);
    for (const l of r.lines) console.log(l);
    if (r.problems.length > 0) throw new PartsError(r.problems);
    console.log(
      form === 'illustration'
        ? '  PASS  the painting holds the framed-illustration checks that apply (source, keypoint canvas and bounds, stated joints on painted pixels); standee background and gap rules reported SKIP above, not passed (docs/PAINTING.md)'
        : '  PASS  the painting holds every requirement this check reads (docs/PAINTING.md); what only an eye reads is listed there',
    );
    return EXIT_OK;
  } catch (err) {
    return printRefusal(err);
  }
}

function cmdDepthPrepare(args: string[]): number {
  const f = flags(args, 'depth-prepare', ['--parts', '--config', '--out']);
  if (typeof f === 'string') return usage(f);
  try {
    const result = prepareDepth({ parts: f.get('--parts')!, config: f.get('--config')!, out: f.get('--out')! });
    console.log(`depth-prepare: ${result.parts.length} part(s); manifest.json binds crop, padding and source/input hashes`);
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function cmdEditedPart(args: string[]): number {
  const f = flags(args, 'edited-part', ['--config', '--part', '--file', '--from']);
  if (typeof f === 'string') return usage(f);
  if (!f.has('--editor') && !f.has('--producer')) return usage('edited-part needs --producer <json> or --editor <text>');
  try {
    const { receipt, writes } = writeEditedPart({ config: f.get('--config')!, part: f.get('--part')!, file: f.get('--file')!, from: f.get('--from')!, editor: f.get('--editor'), producer: f.get('--producer'), rigConfig: f.get('--rig-config'), parts: f.get('--parts') });
    for (const { target, changes } of writes) for (const line of configWriteLines(target, changes)) console.error(line);
    if (!f.has('--parts')) console.log('note: no assembly config check ran; pass --parts <parts.json> to check the assembled inputs');
    console.log(`edited-part: part ${JSON.stringify(receipt.part)} sha256=${receipt.sha256} from_sha256=${receipt.from_sha256} ${receipt.editor === undefined ? 'producer' : 'editor'}=${JSON.stringify(receipt.editor ?? receipt.producer)}`);
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function cmdReplaceParts(args: string[]): number {
  const values = flags(args, 'replace-parts', ['--parts', '--edits', '--out']);
  if (typeof values === 'string') return usage(values);
  try {
    replaceParts({
      parts: values.get('--parts')!,
      edits: values.get('--edits')!,
      out: values.get('--out')!,
      sourceSha256: values.get('--source-sha256'),
    });
    console.log('replace-parts: wrote the derived parts set and its replacement record');
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function cmdExternalReceipt(args: string[]): number {
  const f = flags(args, 'external-receipt', []);
  if (typeof f === 'string') return usage(f);
  try {
    externalReceipt(f);
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

/** A pending shape's fields, as `alpha 0.3, bone_r "chest"`. */
function pendingFields(fields: Readonly<Record<string, number | string | undefined>>): string {
  return Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
}

/**
 * The chest-only write on a sampled body-turn neck config (issue #1436): the chest carrier this draft makes, its
 * `contour.bust` points (none with --no-bust) and the `boob_r` / `boob_l` bones, as one `bust` patch, and the line
 * that says what it writes and where the cleavage came from. The config's carrier must already be a contour mesh.
 */
/**
 * Issue #1441: `checkProposal`, with the chest carrier's `contour.bust` checked against the effective shape
 * (`effectiveBustShape`): the config's declared shape fields on that part, a pending record's over them, the
 * defaults for the rest, which is what the config write keeps. The proposal written is the draft as it was. With
 * no declared or pending alpha or clearance the check is the draft's own, so its refusals read as before; otherwise a
 * clearance refusal names the shape it used and where each value came from.
 */
function checkProposalWithBustShape(P: PartSet, prop: Proposal, target: ConfigWriteTarget | null, sidecar: BustSidecar | null, onlyMissing: boolean): void {
  const carrier = Object.entries(prop.meshes).find(([, mesh]) => 'contour' in mesh && mesh.contour.bust !== undefined);
  if (carrier === undefined || !('contour' in carrier[1]) || carrier[1].contour.bust === undefined) { checkProposal(P, prop); return; }
  const [part, mesh] = carrier;
  // --only-missing skips a part the config attaches (the write's own decision), so the draft's points are not
  // written and the declared shape is not theirs: the draft is checked as drafted, as before #1441.
  if (onlyMissing && target !== null && onlyMissingAttachments(target.raw).has(part)) { checkProposal(P, prop); return; }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const raw = target === null ? undefined : target.raw;
  const meshes = isObject(raw) && isObject(raw.meshes) ? raw.meshes : undefined;
  const declaredMesh = meshes !== undefined && Object.hasOwn(meshes, part) ? meshes[part] : undefined;
  const declared = isObject(declaredMesh) && isObject(declaredMesh.contour) && isObject(declaredMesh.contour.bust) ? declaredMesh.contour.bust : undefined;
  const pending = sidecar?.pending?.part === part ? sidecar.pending.fields : undefined;
  const shape = effectiveBustShape(declared, pending);
  const used = BUST_POINT_SHAPE_FIELDS.filter((key) => shape[key].source !== 'the default');
  if (used.length === 0) { checkProposal(P, prop); return; }
  const bust = { ...mesh.contour.bust, ...Object.fromEntries(used.map((key) => [key, shape[key].value])) };
  // checkProposal's own reader (proposalAsConfig), given the shape values as read: the loader types them.
  const meshesChecked: Record<string, unknown> = { ...prop.meshes, [part]: { ...mesh, contour: { ...mesh.contour, bust } } };
  try { proposalAsConfig(P, { ...prop, meshes: meshesChecked }); }
  catch (error) {
    if (!(error instanceof PartsError)) throw error;
    const at = `config.meshes.${part}.contour.bust.clearance`;
    throw new PartsError(error.problems.map((p) => p.code === 'CONFIG_BUST_CLEARANCE' && p.object === at ? { ...p, detail: `${p.detail}; ${bustShapeClause(shape)}` } : p));
  }
}

function chestOnlyPatch(target: ConfigWriteTarget, prop: Proposal, bust: BustDraft, cleavageSource: string | null): { patch: Extract<ConfigWritePatch, { kind: 'bust' }>; line: string } {
  const omitted = (part: string): boolean => prop.notes.some((n) => n.startsWith(`${part}: contour bust omitted for the declared reason: `));
  const carrier = Object.entries(prop.meshes).find(([part, mesh]) => 'contour' in mesh && (mesh.contour.bust !== undefined || omitted(part)));
  if (carrier === undefined) {
    const chestBone = prop.bones.find((b) => 'name' in b && b.name === 'chest');
    const where = chestBone !== undefined && 'at' in chestBone ? ` at [${chestBone.at.join(', ')}]` : '';
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `no topwear art covers chest${where}. A chest-holding topwear part is required for the declared bust input` }]);
  }
  const [part, mesh] = carrier;
  const raw = target.raw as { meshes?: Record<string, unknown> };
  const declared = typeof raw.meshes === 'object' && raw.meshes !== null ? raw.meshes[part] : undefined;
  if (typeof declared !== 'object' || declared === null || !('contour' in declared)) {
    const found = typeof declared !== 'object' || declared === null ? 'no mesh' : `a ${['grid', 'auto', 'influence', 'explicit'].find((m) => m in declared) ?? 'non-contour'} mesh`;
    throw new PartsError([{ code: 'PROPOSE_BUST_CARRIER_MESH', object: `config.meshes.${part}`, detail: `is ${found}; the chest-only write on a sampled body-turn neck config sets contour.bust on the chest carrier's contour mesh, which it does not draft. Produce one in this order: rig-parts propose … --write-config <config> --no-bust "<reason>" before turn.body is written, then write turn.body and draft the neck` }]);
  }
  const points = 'contour' in mesh ? mesh.contour.bust : undefined;
  const bones = prop.bones.filter((b): b is { name: string; parent: string; at: [number, number] } => 'name' in b && (b.name === 'boob_r' || b.name === 'boob_l') && 'at' in b).map((b) => ({ name: b.name, parent: b.parent, at: [b.at[0], b.at[1]] }));
  const patch: Extract<ConfigWritePatch, { kind: 'bust' }> = { kind: 'bust', part, bust: points === undefined || points.cleavage === undefined ? null : { apex_r: [...points.apex_r], apex_l: [...points.apex_l], cleavage: [...points.cleavage] }, bones };
  const line = patch.bust === null
    ? `propose: chest-only write on the sampled body-turn neck config: meshes.${part}.contour.bust and bones boob_r, boob_l removed where present (--no-bust: ${bust.noBust ?? ''}); every other entry as read`
    : `propose: chest-only write on the sampled body-turn neck config: meshes.${part}.contour.bust apex_r ${JSON.stringify(patch.bust.apex_r)} apex_l ${JSON.stringify(patch.bust.apex_l)} cleavage ${JSON.stringify(patch.bust.cleavage)} (${cleavageSource ?? 'from the landmarks file'}); bones boob_r, boob_l under chest at the apices; every other entry as read`;
  return { patch, line };
}

function cmdBustLandmarks(args: string[]): number {
  // The one switch (issue #1382, round 2): taken out before the valued flags are read.
  const writes = args.filter((a) => a === '--write-config').length;
  if (writes > 1) return usage('--write-config is given twice');
  const f = flags(args.filter((a) => a !== '--write-config'), 'bust-landmarks', ['--from-act', '--parts', '--config', '--out']);
  if (typeof f === 'string') return usage(f);
  try {
    const input = { act: f.get('--from-act')!, parts: f.get('--parts')!, config: f.get('--config')!, out: f.get('--out')!, writeConfig: writes === 1 };
    // The config to write is read before it is checked, so its commit refuses a change made in between; a refusal
    // reading it joins the act's and the inputs' in one report.
    const prior: Problem[] = [];
    let target: ConfigWriteTarget | null = null;
    if (input.writeConfig) {
      try { target = readConfigWriteTarget(input.config); }
      catch (error) { if (error instanceof PartsError) prior.push(...error.problems); else throw error; }
    }
    const plan = planBustLandmarks(input, prior);
    if (target !== null) separateConfigWriteTarget(target, [plan.out, plan.provenancePath], 'BUST_LANDMARKS_OUT');
    // propose's order: the config staged (and checked through the loader) first, then the outputs written, then the
    // config committed; a failure before the config's commit leaves it as it was, and a failed config commit puts
    // the earlier outputs back.
    const staged: StagedConfigWrite | null = target !== null && plan.configPatch !== null ? stageConfigWrite(target, plan.configPatch) : null;
    let outputs: StagedBustLandmarks;
    try {
      outputs = stageBustLandmarks(plan);
      outputs.commit();
    } catch (error) {
      if (staged !== null) staged.abort(error);
      throw error;
    }
    if (staged !== null) {
      try { staged.commit(); }
      catch (error) {
        const problems = error instanceof PartsError ? [...error.problems] : [];
        try { outputs.undo(); } catch (cleanup) { if (cleanup instanceof PartsError) problems.push(...cleanup.problems); }
        if (problems.length === 0) throw error;
        throw new PartsError(problems);
      }
    }
    const { landmarks, provenance } = plan;
    if (target !== null) for (const line of configWriteLines(target, staged?.changes ?? [])) console.error(line);
    console.log(`bust-landmarks: slot "${provenance.slot}" apex_r ${JSON.stringify(landmarks.apex_r)} apex_l ${JSON.stringify(landmarks.apex_l)} cleavage ${landmarks.cleavage === undefined ? 'absent (propose derives it)' : JSON.stringify(landmarks.cleavage)}; act ${JSON.stringify(provenance.act.act_id)} sha256=${provenance.act.file_sha256} row sha256=${provenance.row_sha256} (verified against the row's edit)`);
    const shape = provenance.shape;
    // Issue #1436: both lines name the command that writes the points into the config; without --write-config,
    // propose writes only proposal.json.
    const next = `wrote ${plan.out} and ${plan.provenancePath}; next, to apply it: rig-parts propose … --write-config ${resolve(input.config)} --bust-landmarks ${plan.out}`;
    if (shape === undefined) console.log(next);
    else {
      // Issue #1382: the config declares no contour.bust, so the reviewed shape waits in the record for propose.
      // Issue #1443: or the act moved the declared points, and the shape is not written against the old ones.
      const why = plan.moved ? `the act moves the points of meshes.${provenance.slot}.contour.bust, so the config is not written and` : 'the config declares no contour.bust yet, so';
      console.log(`bust-landmarks: pending shape for "${provenance.slot}": ${pendingFields(shape.fields)}; ${why} ${plan.provenancePath} carries it until propose writes it with the three points`);
      console.log(next);
    }
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function readDepthMapInput(file: string): Uint8Array {
  try {
    if (!statSync(file).isFile()) throw new Error('found a nonregular file');
    return readFileSync(file);
  } catch (error) {
    return depthMapFail('DEPTH_INPUT_PRESENT', JSON.stringify(file),
      `read failed (${JSON.stringify(error instanceof Error ? error.message : String(error))}); required a readable regular file`);
  }
}

function writeDepthMapFile(out: string, contents: string): void {
  try {
    const stage = mkdtempSync(join(realpathSync(dirname(out)), '.depth-map-'));
    try {
      const candidate = join(stage, 'map.json');
      writeFileSync(candidate, contents, { flag: 'wx' });
      // Publish complete bytes exclusively, including when two writers race for --out.
      linkSync(candidate, out);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  } catch (error) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown error';
    return depthMapFail('DEPTH_OUTPUT_EMPTY', JSON.stringify(out),
      `map write failed (${code}); required an absent output file in a writable directory`);
  }
}

function cmdDepthMap(args: string[]): number {
  const f = flags(args, 'depth-map', ['--array', '--input', '--kind', '--part', '--out']);
  if (typeof f === 'string') return usage(f);
  const array = f.get('--array')!, input = f.get('--input')!, part = f.get('--part')!, out = f.get('--out')!;
  try {
    // Match depth-bind's accepted part names so the printed command can use the same name.
    if (!part || part.startsWith('.') || /[\\/]/.test(part) || part.includes('\0')) {
      return depthMapFail('DEPTH_MAP_BINDING', 'depth-map --part',
        `found ${JSON.stringify(part)}; required a nonempty plain part filename accepted by depth-bind`);
    }
    const raw = readDepthMapInput(array), png = readDepthMapInput(input);
    let image: ReturnType<typeof decodePngBytes>;
    try { image = decodePngBytes(png, JSON.stringify(input)); }
    catch (error) {
      return depthMapFail('DEPTH_INPUT_PRESENT', JSON.stringify(input),
        `decode failed (${JSON.stringify(error instanceof Error ? error.message : String(error))}); required a decodable prepared PNG`);
    }
    const map = modelArrayMap(raw, image, f.get('--kind')!, f.get('--padding'), JSON.stringify(array));
    writeDepthMapFile(out, serializeModelArrayMap(map));
    const quote = (value: string): string => "'" + value.replaceAll("'", "'\"'\"'") + "'";
    console.log(`depth-map: wrote ${JSON.stringify(out)} (${map.width}x${map.height}, ${map.channels} channel(s))`);
    console.log(`rig-parts depth-bind --map ${quote(out)} --input ${quote(input)} --part ${quote(part)}`);
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function cmdDepthBind(args: string[]): number {
  const f = flags(args, 'depth-bind', ['--map', '--input', '--part']);
  if (typeof f === 'string') return usage(f);
  try {
    const result = bindDepthMap({ map: f.get('--map')!, input: f.get('--input')!, part: f.get('--part')! });
    console.log(`depth-bind: part "${result.part}" mapSha256=${result.mapSha256} inputSha256=${result.inputSha256}; wrote map binding receipt`);
    console.log('depth-bind: binds these files at invocation; does not prove the map was inferred from this input');
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function cmdDepthApply(args: string[]): number {
  const f = flags(args, 'depth-apply', ['--parts', '--manifest', '--config', '--rig-config', '--out']);
  if (typeof f === 'string') return usage(f);
  try {
    const groups = f.get('--groups'), selected = groups === undefined ? {} : { groups: groups === '' ? [] : groups.split(',') };
    const sourceSha256 = f.get('--source-sha256');
    const result = applyDepth({ parts: f.get('--parts')!, manifest: f.get('--manifest')!, config: f.get('--config')!, rigConfig: f.get('--rig-config')!, out: f.get('--out')!, sourceSha256, ...selected });
    for (const row of result.parts as Array<Record<string, unknown>>) console.log(`depth-apply: ${row.part} levels=${row.levels} clip=${row.clipFraction} reliefRigPixels=${row.reliefRigPixels} sign=${row.sign}`);
    const selection = result.selection as { groups: string[]; leftOut: string[] } | undefined;
    if (selection !== undefined) console.log(`depth-apply: applied groups ${selection.groups.join(', ')}; left out ${selection.leftOut.length === 0 ? 'no part' : selection.leftOut.join(', ')}, without a depth sheet`);
    console.log(sourceSha256 === undefined
      ? 'depth-apply: wrote registered parts, config.json and depth-report.json; run rig for the core gate'
      : 'depth-apply: wrote registered parts with derivation receipt in set, with config.json and depth-report.json beside set; run rig for the core gate');
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function depthPlaceTurnCheck(parts: string, scratch: string, placed: { recipe: string; config: string }): DepthPlacementTurnCheck {
  const config = placed.recipe, rigConfig = placed.config;
  const prepared = join(scratch, 'prepared'), applied = join(scratch, 'applied');
  let stage: 'prepare' | 'apply' | 'rig' = 'prepare';
  type WindingFinding = Extract<DepthPlacementTurnCheck, { status: 'refused' }>['winding'][number];
  const findings = new Map<string, WindingFinding>();
  try {
    prepareDepth({ parts, config, out: prepared });
    stage = 'apply';
    applyDepth({ parts, config, rigConfig, manifest: join(prepared, 'manifest.json'), out: applied }, () => {});
    stage = 'rig';
    const bin = findRigc(import.meta.dir, process.env.PATH ?? '');
    const configPath = join(applied, 'config.json');
    const { meshes } = loadConfig(configPath);
    rigStage({ config: configPath, parts: applied, out: join(scratch, 'rig') }, rigcRunner(bin), join(scratch, 'gate'), line => {
      const address = /^\s*FAIL\s+(A39_DEFORM_KEEPS_TRIANGLE_WINDING): animation "([^"]+)"(?: \(applied by slider "([^"]+)", not played on a track\))? deform ([^/]+)\/(\S+) (.+)$/.exec(line);
      if (address === null) return;
      const [, rule, animation, frame, slot, attachment, detail] = address;
      const witness = /^(?:BETWEEN )?key (\d+) \(t=[^)]+\)(?: and key (\d+) \(t=[^)]+\), [^:]+)?: (\d+) of (\d+) triangle\(s\) reverse winding\b/.exec(detail);
      if (witness === null) return;
      const [, key, endKey, reversed, triangles] = witness;
      const owners = Object.keys(meshes).filter(part => slot.startsWith(`${part}__island`));
      const part = !Object.hasOwn(meshes, slot) && owners.length === 1 ? owners[0] : slot;
      findings.set(line.trim(), {
        rule, animation, part, attachment, key: Number(key),
        ...(endKey === undefined ? {} : { endKey: Number(endKey) }),
        reversedTriangles: Number(reversed), triangles: Number(triangles),
        ...(frame === undefined ? {} : { frame }),
      });
    });
    return { status: 'built' };
  } catch (error) {
    if (!(error instanceof PartsError)) throw error;
    const problems = error.problems.map(({ code, object, detail }) => ({ code, object: object.replaceAll(scratch, '<scratch>'), detail: detail.replaceAll(scratch, '<scratch>') }));
    return { status: 'refused', stage, problems, winding: [...findings.values()] };
  }
}

function cmdDepthPlace(args: string[]): number {
  const checks = args.filter(arg => arg === '--check-turn').length;
  if (checks > 1) return usage('--check-turn is given twice');
  const f = flags(args.filter(arg => arg !== '--check-turn'), 'depth-place', ['--parts', '--config', '--rig-config', '--out']);
  if (typeof f === 'string') return usage(f);
  try {
    const input = { parts: f.get('--parts')!, config: f.get('--config')!, rigConfig: f.get('--rig-config')!, out: f.get('--out')! };
    const placement = stageDepthPlacement(input);
    if (checks === 0) placement.write(input.out);
    else {
      const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'rig-parts-depth-place-')));
      try {
        const placed = placement.write(join(scratch, 'placed'));
        const check = depthPlaceTurnCheck(input.parts, scratch, placed);
        placement.write(input.out, check);
        console.log(`depth-place: turn check ${check.status}`);
        if (check.status === 'refused') for (const problem of check.problems) {
          console.log(`depth-place: turn check ${problemLine(problem)}${guidePointer(problem.code)}`);
        }
      } finally { rmSync(scratch, { recursive: true, force: true }); }
    }
    const { anchor, near, pivot, scale, parts } = placement.report;
    console.log(`depth-place: anchor=${anchor} near=${near} scale=${scale} pivot=${pivot}`);
    for (const row of parts) {
      const round = row.round === undefined ? '' : ` roundScale=${row.round.scale} sections=${row.round.sections} IQR=${JSON.stringify(row.round.iqr)}`;
      console.log(`depth-place: ${row.part} visible=${row.visibleCount} fraction=${row.visibleFraction} mapMedian=${row.rawMedian} rigMedian=${row.rigMedian} impliedReliefScale=${row.reliefRatio}${round}`);
    }
    console.log('depth-place: wrote recipe.json, config.json and depth-place-report.json');
    return EXIT_OK;
  } catch (error) { return printRefusal(error); }
}

function main(argv: string[]): number | Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
    console.log(HELP);
    return command === undefined ? EXIT_USAGE : EXIT_OK;
  }
  if (command === '--version' || command === '-v') {
    console.log(version());
    return EXIT_OK;
  }
  const helped = maybeCommandHelp(command, rest);
  if (helped !== null) return helped;
  if (command === 'diff-components') return cmdDiffComponents(rest);
  if (command === 'diff-drafts') return cmdDiffDrafts(rest);
  if (command === 'layers') return cmdLayers(rest);
  if (command === 'depth-prepare') return cmdDepthPrepare(rest);
  if (command === 'depth-map') return cmdDepthMap(rest);
  if (command === 'depth-place') return cmdDepthPlace(rest);
  if (command === 'edited-part') return cmdEditedPart(rest);
  if (command === 'replace-parts') return cmdReplaceParts(rest);
  if (command === 'external-receipt') return cmdExternalReceipt(rest);
  if (command === 'bust-landmarks') return cmdBustLandmarks(rest);
  if (command === 'depth-bind') return cmdDepthBind(rest);
  if (command === 'depth-apply') return cmdDepthApply(rest);
  if (command === 'sheet') return cmdSheet(rest);
  if (command === 'rig') return cmdRig(rest);
  if (command === 'propose') return cmdPropose(rest);
  if (command === 'head-crop-preflight') return cmdHeadCropPreflight(rest);
  if (command === 'compare') return cmdCompare(rest);
  if (command === 'check') return cmdCheck(rest);
  if (command === 'check-parts') return cmdCheckParts(rest);
  if (command === 'loop') return cmdLoop(rest);
  if (command === 'assemble') return cmdAssemble(rest);
  if (command === 'inputs') return cmdInputs(rest);
  if (command === 'comfy') return cmdComfy(rest);
  if (command === 'build') return cmdBuild(rest);
  if (command === 'compose') return cmdCompose(rest);
  if (command === 'mesh-draft') return cmdMeshDraft(rest);
  if (command === 'mesh-stats') return cmdMeshStats(rest);
  if (command === 'remesh') return cmdRemesh(rest);
  if (command === 'retune') return cmdRetune(rest);
  if (command === 'painting') return cmdPainting(rest);
  if (command === 'guide') return cmdGuide(rest);
  const later = LATER.find(([name]) => name === command);
  if (later !== undefined) {
    console.log(`  FAIL  NOT_IMPLEMENTED: \`rig-parts ${command}\` (${later[1]}) is not implemented in this version, ${version()}${guidePointer('NOT_IMPLEMENTED')}`);
    return EXIT_USAGE;
  }
  return usage(`unknown command "${command}"`);
}

process.exit(await main(process.argv.slice(2)));
