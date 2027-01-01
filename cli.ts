#!/usr/bin/env bun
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
import { cliHelp } from './src/cli-help.ts';
import { runBuildProcess, processRigcRunner as rigcRunner } from './tools/build-process.ts';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRigc } from './src/check.ts';
import { failLine, guidePointer, PartsError } from './src/errors.ts';
import { GUIDE_DOC, type GuideAnswer, guideRule, guideSection } from './src/guide.ts';
import { readPackageIdentity } from './src/runstamp.ts';
import { cliArguments } from './src/cli-arguments.ts';
import { assetCommands } from './src/cli-assets.ts';
import { buildCommands } from './src/cli-build.ts';
import { comfyCommands } from './src/cli-comfy.ts';
import { depthCommands } from './src/cli-depth.ts';
import { EXIT_OK, EXIT_REFUSED, EXIT_USAGE, printRefusal, usage } from './src/cli-output.ts';
import { proposalCommands } from './src/cli-proposal.ts';
import { riggingCommands } from './src/cli-rigging.ts';
import type { CliRuntime } from './src/cli-runtime.ts';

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

const parsing = cliArguments(TAKES);
const { takesValued, notTaken } = parsing;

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
const runtime: CliRuntime = {
  findRigc: () => findRigc(import.meta.dir, process.env.PATH ?? ''),
  rigcRunner,
  readPackageIdentity: () => readPackageIdentity(join(import.meta.dir, 'package.json')),
  runStampClock,
  now: () => new Date().toISOString(),
  cwd: () => process.cwd(),
  writeStdout: (text) => { process.stdout.write(text); },
};

const {
  cmdDiffComponents, cmdDiffDrafts, cmdLayers, cmdSheet, cmdHeadCropPreflight, cmdCompare,
  cmdInputs, cmdPainting, cmdEditedPart, cmdReplaceParts, cmdExternalReceipt,
} = assetCommands(parsing, version);
const { cmdRig, cmdCheckParts, cmdCheck, cmdAssemble, cmdBuild } = buildCommands(parsing, runtime, runBuildProcess);
const { cmdLoop, cmdCompose, cmdMeshDraft, cmdMeshStats, cmdRemesh, cmdRetune } = riggingCommands(parsing, runtime, version);
const { cmdDepthPrepare, cmdDepthMap, cmdDepthBind, cmdDepthApply, cmdDepthPlace } = depthCommands(parsing, runtime);
const { cmdComfy } = comfyCommands(parsing, () => process.env.COMFY_HOST);
const { cmdPropose, cmdBustLandmarks } = proposalCommands(parsing, randomUUID);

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
