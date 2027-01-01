import { runDiffComponentCliChecks } from '../../tools/check_diffcomponents.ts';
import { runDiffDraftCliChecks } from '../../tools/check_diffdrafts.ts';
import { runExternalReceiptChecks } from '../../tools/check_external_receipt.ts';
import { counter, section } from '../support.ts';
import { selftestCliArgs } from '../../fixtures/check_options.ts';
import { parseAltArg } from '../../tools/alternate-cli.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { CHECK_FLAGS_IN_BUILD, type CheckFlagInBuild } from '../../src/build.ts';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe } from '../../fixtures/cloth.ts';
import { type ClothRecipes } from '../../src/cloth.ts';
import { PROPOSE_PARTS } from '../../fixtures/propose.ts';
import { layerRaster, minimalConfig, WRAPPER_LAYERS } from '../../fixtures/synthetic.ts';
import { artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import { armRig, base, baseWith } from '../../fixtures/structure.ts';
import { clothConfigEdits, writtenClothConfig } from '../../src/clothconfig.ts';
import { PartsError } from '../../src/errors.ts';
import { writeReqRig } from '../../fixtures/reqrig.ts';
import { loadClothConfig, loadConfig } from '../../src/config.ts';
import { GUIDE_DOC, guideRule, guideSection, nearestNames, NEAREST_LISTED } from '../../src/guide.ts';
import { layerSetDiff, readPsdLayers, readWrapperLayers, templatePsdBytes } from '../../src/layers.ts';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { BONEMAP_SPEC } from '../../src/structure.ts';
import { compare, compareLines, lint, lintLine, propose, proposalAssemble, proposeWithBasis, DEFAULT_GRID_RULE, type Proposal } from '../../src/propose.ts';
import { BASIS_FILE, BASIS_SPEC, basisFile, basisLine, coverageLines, legChainChoice, serializeBasis } from '../../src/diagnostics.ts';
import { KEYPOINTS_SPEC } from '../../src/keypoints.ts';
import { figureJoints as paintJoints, FIGURE as PAINT_FIGURE, keypointFile as paintKeypointFile, paint as paintFigure } from '../../fixtures/painting.ts';
import { constraintConfig } from '../../fixtures/rig.ts';
import { jsonValueSpan } from '../../src/meshdraft.ts';
import { ROOT, WC_ARRAYS, canonJson, caseGroupsOf, cliSurface, failLines, proposalConfig, readJsonFile, readPartSet, runCli, splitPart, temp, wcDiffPaths, withValueAt, writeProposeFixture, writeRigFixture, writeWrapperFixture } from '../../selftest.ts';

/** What is wrong between one command's listed flags and the flags its parser accepts, one sentence per difference. */
function listDrift(command: string, listed: readonly string[], accepted: readonly string[]): string[] {
  return [
    ...accepted.filter((f) => !listed.includes(f)).map((f) => `${command} accepts ${f} and its refusal does not list it`),
    ...listed.filter((f) => !accepted.includes(f)).map((f) => `${command} lists ${f} and does not accept it`),
    ...(new Set(listed).size === listed.length ? [] : [`${command} lists a flag twice`]),
  ];
}

/**
 * Every command `cli.ts` dispatches (comfy by the subcommands its own refusal names; `layers` and `guide`, which
 * take one positional argument and no flag, left out), each probed twice over: once with a flag no command takes, whose refusal is read for the
 * flags it lists, and once with each flag `cli.ts` spells, given alone, where a refusal naming that flag as not
 * taken means the parser does not accept it. A flag given alone stops at a usage error before any work.
 */
function usageDrift(run: (args: string[]) => { status: number; out: string }, surface: { commands: string[]; flags: string[] }): { rows: Array<{ command: string; listed: string[]; accepted: string[] }>; faults: string[]; candidates: number } {
  const bogus = '--not-a-flag';
  const faults: string[] = [];
  const commands: string[][] = [];
  for (const c of surface.commands) {
    if (c === 'guide') continue;
    if (c !== 'comfy') {
      commands.push([c]);
      continue;
    }
    // The refusal names every subcommand: "comfy takes a, b or c;" (issue #1183 added plate).
    const subs = /comfy takes ((?:[a-z]+, )*[a-z]+) or ([a-z]+);/.exec(run(['comfy']).out);
    if (subs === null) faults.push('comfy with no subcommand does not name its subcommands');
    else for (const sub of [...subs[1].split(', '), subs[2]]) commands.push(['comfy', sub]);
  }
  const rows = commands.map((cmd) => {
    const command = cmd.join(' ');
    const r = run([...cmd, bogus]);
    const m = new RegExp(`^ {2}FAIL {2}USAGE: ${command} does not take "${bogus}"; it takes (.+) \\(see rig-parts guide USAGE\\)$`, 'm').exec(r.out);
    if (r.status !== 2 || m === null) faults.push(`${command} ${bogus} -> exit ${r.status}, "${r.out.split('\n')[0].trim()}"; a refusal listing the flags it takes was required`);
    const listed = m === null ? [] : m[1].split(', ');
    const accepted = surface.flags.filter((f) => (f !== '--help' || command === 'compose') && !run([...cmd, f]).out.includes(`does not take "${f}"`));
    faults.push(...listDrift(command, listed, accepted));
    return { command, listed, accepted };
  });
  return { rows, faults, candidates: surface.flags.length };
}

/**
 * Issue #1456: CL26's commands in four case lines, CL26A to CL26D, each its own `cli@usage-<letter>` unit, so no
 * one unit holds every probe. A set names top-level commands as `cliSurface` reads them; comfy stands for the
 * subcommands its refusal names. `guide` is in no set: it takes no flag, so it has no refusal to read.
 */
const CL26_COMMAND_SETS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['A', ['assemble', 'build', 'bust-landmarks', 'check', 'check-parts', 'compare', 'compose']],
  ['B', ['comfy', 'depth-apply', 'depth-bind', 'depth-map', 'depth-place', 'depth-prepare']],
  ['C', ['diff-components', 'diff-drafts', 'edited-part', 'external-receipt', 'head-crop-preflight', 'inputs', 'layers', 'loop']],
  ['D', ['mesh-draft', 'mesh-stats', 'painting', 'propose', 'remesh', 'replace-parts', 'retune', 'rig', 'sheet']],
];

/** Every way the declared command sets differ from the commands `cli.ts` dispatches, `guide` aside; empty when each is in exactly one set. */
function usageSetFaults(sets: ReadonlyArray<readonly [string, readonly string[]]>, commands: readonly string[]): string[] {
  const declared = sets.flatMap(([, set]) => set);
  return [
    ...commands.filter((c) => c !== 'guide').flatMap((c) => {
      const n = declared.filter((d) => d === c).length;
      return n === 1 ? [] : [n === 0 ? `the command "${c}" is in no CL26 command set, so no line probes it` : `the command "${c}" is in ${n} CL26 command sets`];
    }),
    ...[...new Set(declared)].filter((d) => d === 'guide' || !commands.includes(d)).map((d) => `a CL26 command set names "${d}", which is no command cli.ts dispatches with flags`),
  ];
}

/** One CL26 line: its set's commands probed exactly as CL26 probed every command; line A also holds the sets to the surface. */
function runUsageDriftLine(say: ReturnType<typeof counter>['say'], letter: string): void {
  const surface = cliSurface(readFileSync(join(ROOT, 'cli.ts'), 'utf8'));
  const set = CL26_COMMAND_SETS.find(([l]) => l === letter)?.[1] ?? [];
  const usageReport = usageDrift((args) => runCli(args), { commands: surface.commands.filter((c) => set.includes(c)), flags: surface.flags });
  const dropLast = (listed: readonly string[]): string[] => listed.slice(0, -1);
  const planted = usageReport.rows.map((r) => listDrift(r.command, dropLast(r.listed), r.accepted));
  const plantedAll = planted.length > 0 && planted.every((p) => p.length > 0);
  const first = letter === CL26_COMMAND_SETS[0][0];
  const setFaults = first ? usageSetFaults(CL26_COMMAND_SETS, surface.commands) : [];
  const lastSet = CL26_COMMAND_SETS.at(-1)!;
  const dropped = lastSet[1].at(-1) ?? '';
  const plantedSets = first ? usageSetFaults([...CL26_COMMAND_SETS.slice(0, -1), [lastSet[0], lastSet[1].slice(0, -1)]], surface.commands) : [];
  const setsHeld = !first || (setFaults.length === 0 && plantedSets.length === 1 && plantedSets[0].includes(`"${dropped}" is in no CL26 command set`));
  const names: Readonly<Record<string, string>> = {
    A: 'CL26A_EVERY_UNKNOWN_FLAG_REFUSAL_LISTS_EXACTLY_THE_FLAGS_ITS_PARSER_ACCEPTS_AND_THE_SETS_COVER_EVERY_COMMAND',
    B: 'CL26B_EVERY_UNKNOWN_FLAG_REFUSAL_LISTS_EXACTLY_THE_FLAGS_ITS_PARSER_ACCEPTS_COMFY_AND_DEPTH',
    C: 'CL26C_EVERY_UNKNOWN_FLAG_REFUSAL_LISTS_EXACTLY_THE_FLAGS_ITS_PARSER_ACCEPTS_DIFF_TO_LOOP',
    D: 'CL26D_EVERY_UNKNOWN_FLAG_REFUSAL_LISTS_EXACTLY_THE_FLAGS_ITS_PARSER_ACCEPTS_MESH_TO_SHEET',
  };
  say(
    names[letter] ?? `CL26${letter}_UNNAMED_COMMAND_SET`,
    usageReport.rows.length > 0 && usageReport.faults.length === 0 && plantedAll && setsHeld,
    `set ${letter}: ${usageReport.rows.length} command(s) probed with each of the ${usageReport.candidates} flag(s) cli.ts spells: ${usageReport.faults.length === 0 ? usageReport.rows.map((r) => `${r.command} ${r.accepted.length}`).join(', ') : usageReport.faults.join('; ')}` +
      (first ? `; the ${CL26_COMMAND_SETS.length} sets against cli.ts's ${surface.commands.length} commands: ${setFaults.length === 0 ? 'each in exactly one set' : setFaults.join('; ')}; guide takes one positional argument and no flag, so it has no refusal to read; planted: "${dropped}" dropped from set ${lastSet[0]} -> ${plantedSets.join('; ') || 'NOT CAUGHT'}` : '') +
      `; planted: the last listed flag dropped from each refusal -> ${planted.filter((p) => p.length > 0).length} of ${planted.length} caught (${planted[0]?.[0] ?? 'none'})`,
    'an agent that guesses a flag learns the real ones from the refusal, so a refusal that leaves one out (loop omitted --palette; sheet, rig and assemble listed none) hides a flag the command takes; the accepted set is probed flag by flag, not read from the table the refusal prints; issue #1456: the probes are split by command set, held to the commands cli.ts dispatches',
  );
}

type CliCaseGroup = readonly [string, (say: ReturnType<typeof counter>['say']) => void];

/**
 * Issue #1456: the cli case groups in replay order, each one worker unit (`cli@<group>`). A group builds every
 * fixture, temp directory and help text it reads itself, so no group reads another's state; run whole, the groups
 * print the suite's case lines in the order they were printed before the split.
 */
function cliCaseGroups(): readonly CliCaseGroup[] {
  return [['receipts', (say) => {
  const diffDir1005 = temp('diff-cli');
  try {
    runDiffComponentCliChecks(diffDir1005, (name, ok, detail) => say(name, ok, detail, 'issue #1005: shipped command and reader on generated PNG bytes'), join(ROOT, 'cli.ts'));
    runDiffDraftCliChecks(diffDir1005, (name, ok, detail) => say(name, ok, detail, 'issue #1369: draft-to-draft assemble diff CLI surface and refusals'), join(ROOT, 'cli.ts'));
  } finally { rmSync(diffDir1005, { recursive: true, force: true }); }
  const externalDir = temp('external-receipt');
  let externalIndex = 0;
  try {
    runExternalReceiptChecks(externalDir, (name, ok, detail) => say(`XR1368${++externalIndex}_${name}`, ok, detail,
      'issue #1368: generated two-pixel masks and hashes, checked through shipped write and verify modes'));
  } finally { rmSync(externalDir, { recursive: true, force: true }); }
  }], ['surface', (say) => {
  const measureArgs829 = ['check', '--rig', 'fixture', '--out', 'result'];
  const buildArgs829 = ['build', '--config', 'fixture.json', '--out', 'result'];
  const missingArgs829 = ['check', '--rig'];
  const quietArgs829 = selftestCliArgs(measureArgs829);
  say('CL829_ONLY_TEST_MEASUREMENT_CALLS_OPT_OUT_AND_DEFAULT_CONTROLS_CAN_KEEP_EXTREMES',
    quietArgs829.join('|') === [measureArgs829[0], '--no-extremes', ...measureArgs829.slice(1)].join('|') &&
      selftestCliArgs(buildArgs829)[1] === '--no-extremes' &&
      selftestCliArgs(quietArgs829).filter(a => a === '--no-extremes').length === 1 &&
      selftestCliArgs(measureArgs829, true).join('|') === measureArgs829.join('|') &&
      selftestCliArgs(['check', '--not-a-flag']).join('|') === 'check|--not-a-flag' &&
      selftestCliArgs(['retune', '--rig', 'fixture']).join('|') === 'retune|--rig|fixture' &&
      selftestCliArgs(missingArgs829).join('|') === missingArgs829.join('|') &&
      selftestCliArgs([...buildArgs829, '--idle-keys']).at(-1) === '--idle-keys' &&
      [...buildArgs829, '--idle-keys', '--no-extremes'].at(-1) !== '--idle-keys',
    'check/build adapters insert the opt-out after the command; terminal missing-value flags remain terminal (the appended plant does not); CK01 keeps the default',
    'HQ follow-up to issue #829: existing-bar tests need no extra pictures; actual default-on controls must remain explicit');
  const altLexCases = [
    {
      "value": "side=C:\\x\\y:C:\\x\\full:abc1234",
      "expected": {
        "name": "side",
        "source": "C:\\x\\y",
        "full": "C:\\x\\full",
        "head": "abc1234"
      }
    },
    {
      "value": "side=C:\\x\\y:C:\\x\\full",
      "expected": {
        "name": "side",
        "source": "C:\\x\\y",
        "full": "C:\\x\\full"
      }
    },
    {
      "value": "side=c:/x/y:D:/x/full:E:/x/head",
      "expected": {
        "name": "side",
        "source": "c:/x/y",
        "full": "D:/x/full",
        "head": "E:/x/head"
      }
    },
    {
      "value": "side=C:\\x y\\p.png:C:\\x y\\full:head",
      "expected": {
        "name": "side",
        "source": "C:\\x y\\p.png",
        "full": "C:\\x y\\full",
        "head": "head"
      }
    },
    {
      "value": "side=/x/y:/x/full:abc1234",
      "expected": {
        "name": "side",
        "source": "/x/y",
        "full": "/x/full",
        "head": "abc1234"
      }
    },
    {
      "value": "side=/x/y:/x/full",
      "expected": {
        "name": "side",
        "source": "/x/y",
        "full": "/x/full"
      }
    },
    {
      "value": "side=paint.png:layers/full:layers/head",
      "expected": {
        "name": "side",
        "source": "paint.png",
        "full": "layers/full",
        "head": "layers/head"
      }
    },
    {
      "value": "side=a:b:c",
      "expected": {
        "name": "side",
        "source": "a",
        "full": "b",
        "head": "c"
      }
    }
  ];
  const altLexResults = altLexCases.map(row => parseAltArg(row.value));
  const oldDriveFields = altLexCases.slice(0, 2).map(row => row.value.slice(row.value.indexOf('=') + 1).split(':'));
  say('CL225_ALT_LEXER_KEEPS_DRIVE_PREFIX_COLONS_AND_EXISTING_POSIX_FIELDS_BYTE_FOR_BYTE',
    altLexResults.every((value, i) => JSON.stringify(value) === JSON.stringify(altLexCases[i].expected)) && oldDriveFields.every(fields => fields.length > 3),
    'two Windows absolute paths, optional abc1234 head, forward-slash drives, spaces, POSIX and relative paths retain their exact fields; the old split rejects both required drive controls',
    'a drive prefix is part of its one path, not another alternate input; no canonicalization or new path syntax is involved');
  const badAltLexCases = ["side=source","side=source:full:head:extra","=source:full",".side=source:full","a/b=source:full","a\\b=source:full","side=:full","side=source:","side=source:full:","side=C:\\x\\y::head","side=C:\\x\\y:C:\\x\\full:","side=C:\\x\\y:C:\\x\\full:head:extra"];
  const badAltLexResults = badAltLexCases.map(value => parseAltArg(value));
  say('CL226_ALT_LEXER_STILL_REFUSES_MISSING_EXTRA_EMPTY_AND_UNSAFE_NAME_SEGMENTS',
    badAltLexResults.every(value => typeof value === 'string' && value.startsWith('--alt ')),
    badAltLexResults.length + ' planted malformed inputs are refused by the existing usage messages',
    'keeping a leading drive colon must not accept an empty source/full/head, a fourth field, or a forbidden set name');
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const v = runCli(['--version']);
  say(
    'CL01_VERSION_PRINTS_THE_PACKAGE_VERSION',
    v.status === 0 && v.out.trim() === pkg.version,
    `--version -> exit ${v.status}, "${v.out.trim()}"; package.json says ${pkg.version}`,
    'the version a user reports is the one the package carries, read at run time rather than copied',
  );

  const later: string[] = [];
  const help = runCli(['--help']);
  const stubs = later.map((c) => ({ c, r: runCli([c]) }));
  const honest = stubs.filter(({ r }) => r.status === 2 && r.out.includes('NOT_IMPLEMENTED') && r.out.includes('not implemented in this version'));
  say(
    'CL02_EVERY_LATER_COMMAND_IS_LISTED_AND_EXITS_TWO_SAYING_SO',
    help.status === 0 && [...later, 'layers', 'sheet', 'assemble', 'propose', 'rig', 'check', 'loop', 'inputs', 'comfy seethrough', 'comfy paint', 'build'].every((c) => help.out.includes(c)) && honest.length === later.length,
    `${honest.length} of ${later.length} stubs exit 2 with NOT_IMPLEMENTED (${stubs.map(({ c, r }) => `${c}=${r.status}`).join(', ')}); --help names all of them`,
    'the surface is visible before it exists, and the help does not promise a command that would do nothing',
  );

  const dir = temp('cli');
  try {
    writeWrapperFixture(dir);
    const table = runCli(['layers', dir]);
    const rows = table.out.split('\n').filter((l) => /^ {2}\d+ {2}/.test(l));
    const empty = WRAPPER_LAYERS.filter((l) => l.painted === 0).length;
    say(
      'CL03_LAYERS_PRINTS_ONE_ROW_PER_LAYER_AND_A_LINE_DERIVED_FROM_THEM',
      table.status === 0 && rows.length === WRAPPER_LAYERS.length && table.out.includes(`${WRAPPER_LAYERS.length} layer(s): ${WRAPPER_LAYERS.length - empty} with opaque pixels, ${empty} with none`),
      `exit ${table.status}, ${rows.length} row(s) for ${WRAPPER_LAYERS.length} fixture layers; first row "${rows[0]?.trim() ?? ''}"`,
      'an agent reads this table instead of the images, so every layer is a row and the closing line counts the rows it printed',
    );

    const refused = runCli(['layers', join(dir, 'nowhere')]);
    const usage = runCli(['layers']);
    say(
      'CL04_A_REFUSAL_EXITS_ONE_WITH_FAIL_LINES_AND_A_USAGE_ERROR_EXITS_TWO',
      refused.status === 1 && /^ {2}FAIL {2}LAYERS_INPUT_KIND: /m.test(refused.out) && usage.status === 2,
      `a missing path -> exit ${refused.status} "${refused.out.split('\n')[0].trim()}"; no path -> exit ${usage.status}`,
      'exit codes are part of the interface: 1 means the input was refused and says why, 2 means the call was malformed',
    );

    const src = join(dir, 'painting.png');
    writeFileSync(src, encodePngBytes(layerRaster({ ...WRAPPER_LAYERS[0] })));
    const out = join(dir, 'sheet.png');
    const cell = 60;
    const cols = 3;
    const sheet = runCli(['sheet', '--source', src, '--layers', dir, '--out', out, '--cell', String(cell), '--cols', String(cols)]);
    const written = existsSync(out) ? decodePngBytes(new Uint8Array(readFileSync(out)), out) : null;
    const tiles = WRAPPER_LAYERS.length + 1;
    const w = cols * cell;
    const h = Math.ceil(tiles / cols) * cell;
    say(
      'CL05_SHEET_WRITES_A_PNG_OF_THE_SIZE_IT_PRINTS',
      sheet.status === 0 && written !== null && written.width === w && written.height === h && sheet.out.includes(`sheet ${w}x${h}`) && (sheet.out.match(/^ {2}tile /gm) ?? []).length === tiles,
      `exit ${sheet.status}; ${written === null ? 'no file' : `${written.width}x${written.height}`} for the source plus ${WRAPPER_LAYERS.length} layers in ${cols} columns of ${cell} px`,
      'the printed tile list is the sheet for a reader that cannot open it, so it has to describe the sheet that was written',
    );

    const shim = spawnSync('node', [join(ROOT, 'bin', 'rig-parts.cjs'), '--version'], { encoding: 'utf8' });
    say(
      'CL06_THE_BIN_SHIM_HANDS_OFF_TO_BUN',
      shim.status === 0 && (shim.stdout ?? '').trim() === pkg.version,
      `node bin/rig-parts.cjs --version -> exit ${shim.status}, "${(shim.stdout ?? '').trim()}"`,
      'npm installs the bin as a Node script; the shim is what makes a Bun program runnable from it, and the smoke checks its no-Bun half on an install',
    );

    const checkHelp = help.out.slice(help.out.indexOf('rig-parts check'), help.out.indexOf('rig-parts loop'));
    const bare = runCli(['check', '--rig', dir, '--out', join(dir, 'src-bare'), '--source']);
    say(
      'CL07_CHECK_HELP_NAMES_SOURCE_AND_THE_SKIPS_AND_A_SOURCE_WITH_NO_VALUE_IS_A_USAGE_ERROR',
      ['[--source <painting.png>]', 'SETUP_POSE_VS_SOURCE', 'CHECK_SOURCE_SIZE', 'not a compiled skeleton.json', 'say SKIP, by name'].every((t) => checkHelp.includes(t)) && bare.status === 2 && bare.out.includes('--source needs a value') && !existsSync(join(dir, 'src-bare')),
      `help names --source, the line, its refusal, the spec and the skips: ${['[--source <painting.png>]', 'SETUP_POSE_VS_SOURCE', 'CHECK_SOURCE_SIZE', 'not a compiled skeleton.json', 'say SKIP, by name'].map((t) => `${t} ${checkHelp.includes(t)}`).join(', ')}; --source with no value -> exit ${bare.status}, ${(bare.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'issue #77: the help is where an agent learns that check takes a rig spec, that a missing parts.json or idle is measured around by name, and what --source adds; a malformed call is exit 2 before anything runs',
    );

    const twice = runCli(['check', '--rig', dir, '--out', join(dir, 'src-twice'), '--source', 'a.png', '--source', 'b.png']);
    say(
      'CL08_A_SOURCE_GIVEN_TWICE_IS_A_USAGE_ERROR',
      twice.status === 2 && twice.out.includes('--source is given twice') && !existsSync(join(dir, 'src-twice')),
      `exit ${twice.status}; ${(twice.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'two paintings would be two measurements and the line has one; which one was meant is not this package\'s guess',
    );

    // Issue #538: --environment is a valued flag of check (and of build, forwarded); malformed calls are usage errors.
    const envBare = runCli(['check', '--rig', dir, '--out', join(dir, 'env-bare'), '--environment']);
    const envTwice = runCli(['check', '--rig', dir, '--out', join(dir, 'env-twice'), '--environment', 'a.json', '--environment', 'b.json']);
    const envGuide = runCli(['guide', 'CHECK_ENVIRONMENT']);
    const buildHelp = help.out.slice(help.out.indexOf('rig-parts build'), help.out.indexOf('rig-parts compose'));
    const envTexts = ['[--environment <schedule.json>]', 'CHECK_ENVIRONMENT', 'rigc-environment/1', 'wind [1, 0] and gravity [0, 1]'];
    say(
      'CL204_CHECK_AND_BUILD_HELP_NAME_ENVIRONMENT_AND_ITS_REFUSAL_AND_A_MISSING_OR_TWICE_GIVEN_VALUE_IS_A_USAGE_ERROR',
      envTexts.every((t) => checkHelp.includes(t)) &&
        buildHelp.includes('[--environment <schedule.json>]') &&
        buildHelp.includes('--environment is forwarded to check') &&
        envBare.status === 2 &&
        envBare.out.includes('--environment needs a value') &&
        !existsSync(join(dir, 'env-bare')) &&
        envTwice.status === 2 &&
        envTwice.out.includes('--environment is given twice') &&
        !existsSync(join(dir, 'env-twice')) &&
        envGuide.status === 0 &&
        envGuide.out.includes('CHECK_ENVIRONMENT') &&
        envGuide.out.includes('readEnvironmentSchedule'),
      `check help: ${envTexts.map((t) => `${t} ${checkHelp.includes(t)}`).join(', ')}; build help names it ${buildHelp.includes('[--environment <schedule.json>]')}; no value -> exit ${envBare.status}, ${(envBare.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; twice -> exit ${envTwice.status}, ${(envTwice.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; guide CHECK_ENVIRONMENT -> exit ${envGuide.status}, ${envGuide.out.split('\n').length} line(s)`,
      'issue #538: the help is where an agent learns that the readings can be taken in a stated world, what a still schedule states and what refuses; one schedule per run, as one painting per --source',
    );

    // ---- issue #85: rig-parts compare ----
    const sk = join(dir, 'skeletons');
    mkdirSync(sk, { recursive: true });
    const put = (name: string, v: unknown): string => {
      writeFileSync(join(sk, name), typeof v === 'string' ? v : JSON.stringify(v));
      return join(sk, name);
    };
    const baseFile = put('base.json', base());
    const movedFile = put('moved.json', baseWith('eye', (e) => ({ ...e, at: [100, 80] })));
    const wingMap = put('wing.json', { spec: BONEMAP_SPEC, required: ['hip', 'wing'] });
    const shown = runCli(['compare', '--left', baseFile, '--right', movedFile]);
    const missed = runCli(['compare', '--left', baseFile, '--right', movedFile, '--map', wingMap]);
    const broken = runCli(['compare', '--left', put('empty.json', { meshes: {} }), '--right', put('cut.json', '{"bones": [')]);
    const noRight = runCli(['compare', '--left', baseFile]);
    const leftTwice = runCli(['compare', '--left', baseFile, '--left', baseFile, '--right', baseFile]);
    const failLines = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'CL12_COMPARE_EXITS_0_ON_A_REPORT_1_ON_A_MISSING_REQUIRED_BONE_OR_A_REFUSED_FILE_AND_2_ON_A_MALFORMED_CALL',
      shown.status === 0 &&
        shown.out.includes('  eye: origin 10.000 px · parent same: head') &&
        failLines(shown.out).length === 0 &&
        missed.status === 1 &&
        failLines(missed.out).length === 1 &&
        failLines(missed.out)[0].startsWith('  FAIL  STRUCTURE_REQUIRED_PRESENT: bone "wing" — is required by ') &&
        broken.status === 1 &&
        failLines(broken.out).map((l) => l.split(':')[0].trim()).join(',') === 'FAIL  STRUCTURE_FORM,FAIL  STRUCTURE_FILE_IS_JSON' &&
        broken.out.includes('refused: 2 problem(s)') &&
        noRight.status === 2 &&
        noRight.out.includes('compare needs --right') &&
        leftTwice.status === 2 &&
        leftTwice.out.includes('--left is given twice'),
      `a moved bone -> exit ${shown.status}; a required bone missing -> exit ${missed.status}, ${failLines(missed.out)[0]?.trim().slice(0, 60) ?? 'no FAIL line'}…; two bad files -> exit ${broken.status}, ${failLines(broken.out).length} FAIL line(s) in one run; no --right -> exit ${noRight.status}; --left twice -> exit ${leftTwice.status}`,
      'issue #85: a distance is a report and exits 0; only a required bone missing through the map fails a comparison; a file that cannot be read is refused with every reason across both files at once (1, this CLI\'s refusal code), and a malformed call is a usage error (2)',
    );

    const cfgAsRig = put('rig.json', minimalConfig());
    const byContent = runCli(['compare', '--left', cfgAsRig, '--right', put('config.json', armRig())]);
    const proposeHelp = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --parts', help.out.indexOf('rig-parts propose --parts') + 1));
    const compareHelp = help.out.slice(help.out.indexOf('rig-parts compare'), help.out.indexOf('rig-parts rig'));
    say(
      'CL13_THE_HELP_NAMES_COMPARE_AND_WHAT_PROPOSE_COMPARE_DOES_NOT_READ_AND_A_FILE_IS_READ_BY_WHAT_IT_STATES',
      compareHelp.includes('rig-parts compare --left <file> --right <file> [--map <bonemap.json>]') &&
        compareHelp.includes('spine-parts-bonemap/1') &&
        proposeHelp.includes('It reads bone origins only') &&
        proposeHelp.includes('rig-parts compare reads those') &&
        byContent.status === 0 &&
        byContent.out.includes('  left: config "fixture"') &&
        byContent.out.includes('  right: rig.json "arm_rig"'),
      `help: compare ${compareHelp.length > 0 ? 'listed' : 'MISSING'}, --compare's sentence ${proposeHelp.includes('rig-parts compare reads those') ? 'present' : 'MISSING'}; a config saved as rig.json and a rig saved as config.json -> exit ${byContent.status}, ${byContent.out.split('\n').filter((l) => /^ {2}(left|right): /.test(l)).map((l) => l.trim().split(',')[0]).join(' / ')}`,
      'issue #85: the flag that reads origins only says so where it is documented, and names the command that reads the rest; a skeleton file is a config, a proposal or a rig.json by its content, never its name',
    );

    const px = join(dir, 'propose-fixture');
    writeProposeFixture(px);
    const prop = propose(readPartSet(px), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const head = prop.bones.find((b) => 'name' in b && b.name === 'head');
    const headParent = head !== undefined && 'name' in head ? head.parent : '';
    const reparent = proposalConfig(PROPOSE_PARTS, prop);
    reparent.bones = prop.bones.map((b) => ('name' in b && b.name === 'head' ? { ...b, parent: 'chest' } : b));
    const cleanCfg = put('px-clean.json', proposalConfig(PROPOSE_PARTS, prop));
    const reparentCfg = put('px-reparent.json', reparent);
    const tail = (out: string, n: number): string => out.split('\n').filter((l) => l !== '').slice(-n).join('\n');
    const want = compareLines(compare(prop.bones, prop.bones));
    const viaClean = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', join(px, 'out-clean'), '--compare', cleanCfg, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const viaReparent = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', join(px, 'out-reparent'), '--compare', reparentCfg, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const structural = runCli(['compare', '--left', join(px, 'out-clean', 'proposal.json'), '--right', reparentCfg]);
    say(
      'CL14_PROPOSE_COMPARE_PRINTS_ITS_TABLE_UNCHANGED_AND_COMPARE_NAMES_THE_PARENT_IT_CANNOT_SEE',
      headParent !== 'chest' &&
        viaClean.status === 0 &&
        viaReparent.status === 0 &&
        tail(viaClean.out, want.length) === want.join('\n') &&
        tail(viaReparent.out, want.length) === want.join('\n') &&
        structural.status === 0 &&
        structural.out.includes(`  head: origin 0.000 px · parent DIFFERENT: left ${headParent}, right chest`),
      `propose --compare's last ${want.length} lines are compareLines(compare()) for the clean and the re-parented config alike (head's parent ${headParent} -> chest); compare --left proposal.json --right the re-parented config -> exit ${structural.status}, "${structural.out.split('\n').find((l) => l.startsWith('  head:'))?.trim().slice(0, 80) ?? 'no head line'}…"`,
      'issue #85: the --compare printout is the distance table it was, line for line — a different parent scores 0.0 px there by its definition — and the new command, reading the proposal propose wrote, is where the parent shows',
    );

    // Issue #75: the propose help names the keypoint door; malformed calls are usage errors before anything is read.
    const kpHelp = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --head-box'));
    const kpTokens = ['[--keypoints <keypoints.json> [--person <id>] [--wrist-snap <px>]]', '--wrist-snap <px>, an integer above 15', `"${KEYPOINTS_SPEC}"`, 'painting-px, origin top-left, y down', 'KEYPOINTS_IMAGE_SIZE', 'x * W/width', 'nothing picks', 'Without\n      --keypoints nothing changes'];
    const checkSlice = help.out.slice(help.out.indexOf('rig-parts check'), help.out.indexOf('rig-parts loop'));
    say(
      'CL09_PROPOSE_HELP_NAMES_THE_KEYPOINT_FILE_ITS_SPACE_THE_PERSON_AND_THE_MAP',
      kpTokens.every((t) => kpHelp.includes(t)) && !kpTokens.every((t) => checkSlice.includes(t)),
      kpTokens.map((t) => `${JSON.stringify(t)} ${kpHelp.includes(t)}`).join(', '),
      'the help is where an agent learns that the file states its own space, size and people, that a person is chosen and never picked, and which map takes painting px to the rig; the same tokens are looked for in the check section, which must not hold them',
    );

    const parts = join(dir, 'kp-parts');
    writeProposeFixture(parts);
    const callP = (extra: string[]): { status: number; out: string } => runCli(['propose', '--parts', parts, '--source', join(parts, 'painting.png'), '--out', join(dir, 'kp-out'), ...extra]);
    const personAlone = callP(['--person', 'a']);
    say(
      'CL10_PERSON_WITHOUT_KEYPOINTS_IS_A_USAGE_ERROR',
      personAlone.status === 2 && personAlone.out.includes('--person names a person in the --keypoints file; give --keypoints <file>') && !existsSync(join(dir, 'kp-out')),
      `exit ${personAlone.status}; ${(personAlone.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}`,
      'a person with no file to find it in is a call that cannot mean anything; it is refused before the parts are read',
    );

    const twiceKp = callP(['--keypoints', 'a.json', '--keypoints', 'b.json']);
    const bareKp = callP(['--keypoints']);
    const headBoxKp = runCli(['propose', '--head-box', '--full', parts, '--canvas', '10x10', '--keypoints', 'a.json']);
    say(
      'CL11_KEYPOINTS_TWICE_WITHOUT_A_VALUE_OR_BESIDE_HEAD_BOX_IS_A_USAGE_ERROR',
      twiceKp.status === 2 && twiceKp.out.includes('--keypoints is given twice') && bareKp.status === 2 && bareKp.out.includes('--keypoints needs a value') && headBoxKp.status === 2 && headBoxKp.out.includes('--head-box takes --full, --canvas and optional --write-config only; got --keypoints') && !existsSync(join(dir, 'kp-out')),
      `twice -> exit ${twiceKp.status}; no value -> exit ${bareKp.status}; beside --head-box -> exit ${headBoxKp.status}, ${(headBoxKp.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}`,
      'two files would be two poses and the proposer reads one; the head box is read off the full run before any parts exist, so a pose has nothing to place there',
    );

    // Issue #86: the help names the coverage lines and the basis file; a refused run writes no basis file and
    // --from-config writes none (nothing is proposed); the new lines sit between the LINT summary and the compare table,
    // and every other line is the one printed before them.
    const help86 = help.out.slice(help.out.indexOf('rig-parts propose --parts'), help.out.indexOf('rig-parts propose --head-box'));
    const tokens86 = ['one "coverage" line per bone', '("checked, clean" or "checked, LINT")', `Writes <out>/${BASIS_FILE} beside`, `(spec "${BASIS_SPEC}")`, 'No confidence is', `no ${BASIS_FILE}, as nothing is proposed`];
    say(
      'CL15_PROPOSE_HELP_NAMES_THE_COVERAGE_LINES_AND_THE_BASIS_FILE',
      tokens86.every((t) => help86.includes(t)) && !tokens86.some((t) => checkSlice.includes(t)),
      tokens86.map((t) => `${JSON.stringify(t)} ${help86.includes(t)}`).join(', '),
      'the help is where an agent learns that "checked, clean" and "not checked" are different lines and that a file beside the proposal says what each bone rests on; the same tokens are looked for in the check section, which must not hold them',
    );

    const PX = readPartSet(px);
    const refusedOut = join(px, 'out-refused');
    const refused86 = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', refusedOut, '--compare', join(px, 'no-such-config.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const fcOut = join(px, 'out-fc');
    const fromCfg = runCli(['propose', '--parts', px, '--source', join(px, 'painting.png'), '--out', fcOut, '--from-config', cleanCfg]);
    const writtenBasis = existsSync(join(px, 'out-clean', BASIS_FILE)) ? readFileSync(join(px, 'out-clean', BASIS_FILE), 'utf8') : '';
    const wantBasis = serializeBasis(basisFile(PX, prop, proposeWithBasis(PX, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis, { where: cleanCfg, config: loadConfig(cleanCfg) }));
    say(
      'CL16_A_REFUSED_PROPOSE_WRITES_NO_BASIS_FILE_FROM_CONFIG_WRITES_NONE_AND_A_GREEN_ONE_WRITES_THE_SERIALISED_RECORD',
      refused86.status === 1 &&
        !existsSync(join(refusedOut, BASIS_FILE)) &&
        !existsSync(join(refusedOut, 'proposal.json')) &&
        fromCfg.status === 0 &&
        existsSync(join(fcOut, 'render', 'landmarks_config.png')) &&
        !existsSync(join(fcOut, BASIS_FILE)) &&
        writtenBasis === wantBasis,
      `--compare naming no file: exit ${refused86.status}, basis.json ${existsSync(join(refusedOut, BASIS_FILE)) ? 'WRITTEN' : 'absent'}; --from-config: exit ${fromCfg.status}, basis.json ${existsSync(join(fcOut, BASIS_FILE)) ? 'WRITTEN' : 'absent'}; green --compare: basis.json ${writtenBasis === wantBasis ? `is the serialised record (${writtenBasis.length} bytes)` : 'is NOT the serialised record'}`,
      'emit only after green: the record is written beside the proposal or not at all, and only where something was proposed',
    );

    // The printout. `block` holds the lines issue #86 adds; they must be one run right after the LINT summary, the compare
    // table right after them, and the rest, line for line, what the functions that printed before them print.
    const lines86 = viaReparent.out.replace(/\n$/, '').split('\n');
    const isNew = (l: string): boolean => l.startsWith('coverage') || l.startsWith(`wrote ${BASIS_FILE} `);
    const placed = (ls: readonly string[]): string | null => {
      const first = ls.findIndex(isNew);
      const last = ls.length - 1 - [...ls].reverse().findIndex(isNew);
      if (first < 0) return 'no line added';
      if (!/^\d+ LINT line\(s\) over /.test(ls[first - 1] ?? '')) return `the first added line follows "${ls[first - 1]}", not the LINT summary`;
      if (ls.slice(first, last + 1).some((l) => !isNew(l))) return 'the added lines are not one run';
      if (!ls[last].startsWith(`wrote ${BASIS_FILE} `)) return 'the basis line is not the last added line';
      return null;
    };
    const reparentOut = join(px, 'out-reparent');
    const RP86 = loadConfig(reparentCfg);
    const lint86 = lint(PX, prop);
    const old86 = [
      `wrote proposal.json (${prop.bones.length} bone entries, ${Object.keys(prop.meshes).length} meshes) and render/landmarks.png (+_head) under ${reparentOut}`,
      ...prop.notes.map((n) => `note: ${n}`),
      ...lint86.findings.map(lintLine),
      `${lint86.findings.length} LINT line(s) over ${Object.keys(prop.meshes).length} mesh(es) and the hip`,
      ...compareLines(compare(prop.bones, RP86.bones)),
    ];
    const added86 = [...coverageLines(lint86.coverage, legChainChoice(PX, prop)), basisLine(basisFile(PX, prop, proposeWithBasis(PX, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis, { where: reparentCfg, config: RP86 }), reparentOut)];
    const stray = [...lines86.filter((l) => !isNew(l))];
    stray.splice(2, 0, 'note: a line nobody printed before');
    const movedUp = [...lines86];
    const firstNew = movedUp.findIndex(isNew);
    movedUp.splice(1, 0, ...movedUp.splice(firstNew, 1));
    say(
      'CL17_THE_ADDED_LINES_RUN_FROM_THE_LINT_SUMMARY_TO_THE_COMPARE_TABLE_AND_EVERY_OTHER_LINE_IS_AS_IT_WAS',
      viaReparent.status === 0 &&
        placed(lines86) === null &&
        lines86.filter((l) => !isNew(l)).join('\n') === old86.join('\n') &&
        lines86.filter(isNew).join('\n') === added86.join('\n') &&
        stray.join('\n') !== old86.join('\n') &&
        placed(movedUp) !== null,
      `${lines86.length} line(s): ${lines86.filter(isNew).length} added, placed ${placed(lines86) ?? 'after the LINT summary, before the compare table'}; the other ${lines86.filter((l) => !isNew(l)).length} ${lines86.filter((l) => !isNew(l)).join('\n') === old86.join('\n') ? 'are' : 'are NOT'} the printout before issue #86; planted: a stray line ${stray.join('\n') === old86.join('\n') ? 'NOT caught' : 'caught'}, a coverage line moved up: ${placed(movedUp) ?? 'NOT caught'}`,
      'additions only: an agent that read propose\'s printout before issue #86 reads it the same, and CL14 still finds the compare table last',
    );

    // Issue #92 on the command surface: a constraint's refusals are printed as every other refusal is.
    const conDir = join(dir, 'constraints');
    const ghost = writeRigFixture(join(conDir, 'ghost'), constraintConfig([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'ghost' }]));
    const ghostRun = runCli(['rig', '--config', ghost.config, '--parts', ghost.parts, '--out', join(conDir, 'ghost', 'out')]);
    const ghostFail = ghostRun.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'CL18_A_CONSTRAINT_NAMING_A_BONE_NO_CONFIG_DECLARES_EXITS_1_WITH_ONE_FAIL_LINE_AND_WRITES_NOTHING',
      ghostRun.status === 1 &&
        ghostFail.length === 1 &&
        ghostFail[0].trim().startsWith('FAIL  CONFIG_NAME_RESOLVES: config.constraints[0].target — names "ghost", which config.bones does not declare (ik constraint "aim"); the bones that exist: root, body, hem0, hem1, eye, tgt') &&
        !existsSync(join(conDir, 'ghost', 'out')),
      `rig with an ik following "ghost" -> exit ${ghostRun.status}, ${ghostFail.length} FAIL line(s): ${ghostFail[0]?.trim() ?? ''}; --out written: ${existsSync(join(conDir, 'ghost', 'out'))}`,
      'the messages are the UI: the agent that wrote the constraint reads the rule, the field, the name and the names it could have written, in one line, from the exit it got',
    );

    const pair = constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' }]);
    const ctlFix = writeRigFixture(join(conDir, 'ctl'), pair);
    const directFix = writeRigFixture(join(conDir, 'direct'), pair);
    const ctlRun = runCli(['rig', '--config', ctlFix.config, '--parts', ctlFix.parts, '--out', join(conDir, 'ctl', 'out')]);
    const directRun = runCli(['rig', '--config', directFix.config, '--parts', directFix.parts, '--out', join(conDir, 'direct', 'out'), '--idle-keys', 'direct']);
    const ctlFail = ctlRun.out.split('\n').filter((l) => l.includes('FAIL'));
    const directRig = readJsonFile(join(conDir, 'direct', 'out', 'rig.json'));
    const inv = (directRig?.invariants ?? {}) as Record<string, unknown>;
    say(
      'CL19_A_TWO_BONE_IK_ON_KEYED_LINKS_IS_REFUSED_UNDER_THE_DEFAULT_IDLE_KEYS_NAMING_DIRECT_AND_BUILDS_UNDER_DIRECT',
      ctlRun.status === 1 &&
        ctlFail.length === 1 &&
        ctlFail[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') &&
        ctlFail[0].includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between)') &&
        ctlFail[0].includes('run `rig --idle-keys direct`') &&
        !existsSync(join(conDir, 'ctl', 'out')) &&
        directRun.status === 0 &&
        Object.keys(inv).join(',') === 'idleDrivesMeshes,detached' &&
        JSON.stringify(directRig?.constraints) === JSON.stringify(pair.constraints),
      `no --idle-keys -> exit ${ctlRun.status}, ${ctlFail.length} FAIL line(s): …${ctlFail[0]?.slice(ctlFail[0].indexOf('ik constraint'), ctlFail[0].indexOf('ik constraint') + 100) ?? ''}…${ctlFail[0]?.includes('run `rig --idle-keys direct`') === true ? ' naming `rig --idle-keys direct`' : ''}; --idle-keys direct -> exit ${directRun.status}, rig.json invariants ${Object.keys(inv).join(', ')}, constraints ${JSON.stringify(directRig?.constraints ?? null)}`,
      'issue #92, ruling 4: the default ctl puts a control between the links, which a two-bone ik cannot read; from rig-c 2.15.0 rigc refuses that pair by name and the line names the value of the flag under which the same config builds (issue #103)',
    );

    // Issue #93: --requirements on check and build.
    const helpText = runCli(['--help']).out;
    say(
      'CL20_THE_HELP_NAMES_REQUIREMENTS_UNDER_CHECK_AND_UNDER_BUILD',
      helpText.split('\n').filter((l) => l.includes('[--requirements <file.json>]')).length === 7 && helpText.split('\n').some((l) => l.trim().startsWith('rig-parts compose') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l) => l.trim().startsWith('rig-parts mesh-draft') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l) => l.trim().startsWith('--mesh <entry.json>') && l.includes('[--requirements <file.json>]')) && helpText.split('\n').some((l, i, all) => l.trim().startsWith('rig-parts retune') && (all[i + 1] ?? '').trim().startsWith('[--requirements <file.json>]')) && helpText.includes('--requirements is forwarded to check') && helpText.includes('CHECK_REQUIREMENT_MEASURABLE'),
      `${helpText.split('\n').filter((l) => l.includes('[--requirements <file.json>]')).map((l) => l.trim()).join(' | ')}`,
      'an agent learns a flag from --help: check, build, compose (issue #74), mesh-draft (issue #265, which forwards it to its checks), remesh (issue #495, likewise) and retune (issue #527, likewise) each show it, and the check text names the two codes a requirement line can be refused with',
    );
    const bareReq = runCli(['check', '--rig', join(dir, 'nowhere'), '--out', join(dir, 'req-usage'), '--requirements']);
    const twiceReq = runCli(['build', '--config', 'c', '--source', 's', '--full', 'f', '--head', 'h', '--out', join(dir, 'req-usage-build'), '--requirements', 'a.json', '--requirements', 'b.json']);
    say(
      'CL21_REQUIREMENTS_WITHOUT_A_VALUE_OR_GIVEN_TWICE_IS_A_USAGE_ERROR',
      bareReq.status === 2 && bareReq.out.includes('  FAIL  USAGE: --requirements needs a value') && twiceReq.status === 2 && twiceReq.out.includes('  FAIL  USAGE: --requirements is given twice') && !existsSync(join(dir, 'req-usage')) && !existsSync(join(dir, 'req-usage-build')),
      `check with no value: exit ${bareReq.status}, ${bareReq.out.split('\n')[0].trim()}; build twice: exit ${twiceReq.status}, ${twiceReq.out.split('\n')[0].trim()}`,
      'a flag without its value, or two values, is a usage error before anything runs, like every other valued flag',
    );
    const reqRig = join(dir, 'req-rig');
    writeReqRig(reqRig);
    rmSync(join(reqRig, 'motion.json'));
    const both = runCli(['check', '--rig', reqRig, '--out', join(dir, 'req-both'), '--requirements', join(dir, 'absent-requirements.json')]);
    const bothFails = both.out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'CL22_A_RIG_AND_A_REQUIREMENTS_FILE_THAT_CANNOT_BE_READ_ARE_NAMED_TOGETHER_BEFORE_ANYTHING_IS_BUILT',
      both.status === 1 &&
        bothFails.length === 2 &&
        bothFails[0].startsWith(`  FAIL  CHECK_INPUT_PRESENT: ${join(reqRig, 'motion.json')}`) &&
        bothFails[1].startsWith(`  FAIL  REQUIREMENTS_FILE: ${join(dir, 'absent-requirements.json')}`) &&
        both.out.includes('refused: 2 problem(s)') &&
        !existsSync(join(dir, 'req-both', 'build')),
      `exit ${both.status}; ${bothFails.map((l) => l.trim().slice(0, 100)).join(' | ')}`,
      'readers collect every problem and throw once: the rig directory and the requirements file are both read before rigc builds anything, and one run names what is wrong with each',
    );

    // Issue #95: build takes --idle-keys as rig does.
    const buildUsage = helpText.slice(helpText.indexOf('  rig-parts build '), helpText.indexOf('  rig-parts --version'));
    const rigUsage = helpText.slice(helpText.indexOf('  rig-parts rig '), helpText.indexOf('  rig-parts check '));
    say(
      'CL24_THE_HELP_NAMES_IDLE_KEYS_UNDER_BUILD_AS_UNDER_RIG_AND_SAYS_WHERE_IT_GOES',
      buildUsage.includes('[--idle-keys ctl|direct]') && rigUsage.includes('[--idle-keys ctl|direct]') && buildUsage.includes('--idle-keys is forwarded to the rig stage') && buildUsage.includes('rigc refuses the pair a control splits, and the RIG_RIGC_GREEN line') && !helpText.includes('takes no --idle-keys'),
      `build usage: ${buildUsage.split('\n').filter((l) => l.includes('--idle-keys')).map((l) => l.trim()).join(' | ')}; rig usage carries the same option: ${rigUsage.includes('[--idle-keys ctl|direct]')}`,
      'an agent learns a flag from --help: build shows it in the same spelling as rig, and says it goes to the rig stage and which refusal asks for it',
    );
    const both2 = (extra: string[]): Array<{ status: number; line: string }> =>
      [
        runCli(['rig', '--config', 'c', '--parts', 'p', '--out', join(dir, 'ik-usage-rig'), ...extra]),
        runCli(['build', '--config', 'c', '--source', 's', '--full', 'f', '--head', 'h', '--out', join(dir, 'ik-usage-build'), ...extra]),
      ].map((r) => ({ status: r.status, line: r.out.split('\n')[0] }));
    const cases: Array<[string, string[], string]> = [
      ['a value neither command knows', ['--idle-keys', 'controls'], '  FAIL  USAGE: --idle-keys controls; one of ctl, direct is required (see rig-parts guide USAGE)'],
      ['the flag twice', ['--idle-keys', 'ctl', '--idle-keys', 'direct'], '  FAIL  USAGE: --idle-keys is given twice (see rig-parts guide USAGE)'],
      ['no value', ['--idle-keys'], '  FAIL  USAGE: --idle-keys needs a value (see rig-parts guide USAGE)'],
    ];
    const got = cases.map(([what, extra, want]) => ({ what, want, runs: both2(extra) }));
    say(
      'CL25_BUILD_REFUSES_A_BAD_IDLE_KEYS_IN_RIGS_OWN_WORDS_EXIT_2_BEFORE_ANYTHING_IS_WRITTEN',
      got.every((g) => g.runs.every((r) => r.status === 2 && r.line === g.want)) && !existsSync(join(dir, 'ik-usage-rig')) && !existsSync(join(dir, 'ik-usage-build')),
      got.map((g) => `${g.what}: rig exit ${g.runs[0].status} "${g.runs[0].line.trim()}", build exit ${g.runs[1].status} "${g.runs[1].line.trim()}"`).join('; '),
      'ruling 1 of issue #95: one parser for the value (idleKeysOf in src/rig.ts), so the two commands refuse the same input with the same line; the three plants are the three ways a valued flag is malformed',
    );

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  }], ...CL26_COMMAND_SETS.map(([letter]): CliCaseGroup => [`usage-${letter.toLowerCase()}`, (say) => runUsageDriftLine(say, letter)]),
  ['check-flags', (say) => {
    const diagnostic = (args: string[]) => runCli(['check', ...args], undefined, true);
    const diagCases = [
      [['--clip-stretch'], '--clip-stretch needs a value'],
      [['--clip-stretch', '--out'], '--clip-stretch needs a scene path'],
      [['--clip-stretch', 'scene.json', '--clip-stretch', 'other.json'], '--clip-stretch is given twice'],
      [['--clip-stretch', 'scene.json', '--json'], '--clip-stretch <scene.json> takes no other check flags'],
      [['--rig', 'rig', '--clip-stretch', 'scene.json', '--out', 'check'], '--clip-stretch <scene.json> takes no other check flags'],
    ] as const;
    const diagUsage = diagCases.map(([args, expected]) => ({ run: diagnostic([...args]), expected }));
    const diagHelp = diagnostic(['--help']);
    say('CL1623_CLIP_STRETCH_TAKES_ONE_SCENE_PATH_AND_KEEPS_JSON_A_SEPARATE_MODE',
      diagHelp.status === 0 && diagHelp.out.includes('rig-parts check --clip-stretch <scene.json>') &&
        diagUsage.every(({ run, expected }) => run.status === 2 && run.out.split('\n')[0] === `  FAIL  USAGE: ${expected} (see rig-parts guide USAGE)`),
      `help exit ${diagHelp.status}; usage exits ${diagUsage.map(({ run }) => run.status).join(', ')}`,
      'issue #1623: the scene diagnostic is text-only and cannot take stock check flags');

    // CL166 (issue #257): every flag check takes is forwarded by build, taken by build as its own, or refused by build by
    // name with what build reads instead — read off the two refusals and probed, held to CHECK_FLAGS_IN_BUILD.
    const takenBy = (command: string): string[] => /it takes (.+) \(see rig-parts guide USAGE\)$/m.exec(runCli([command, '--not-a-flag']).out)?.[1].split(', ') ?? [];
    const checkTakes = takenBy('check');
    const buildTakes = takenBy('build');
    const refusalOf = (flag: string): { status: number; line: string } => {
      const r = runCli(['build', flag, 'x']);
      return { status: r.status, line: r.out.split('\n')[0] };
    };
    const auditFaults = (table: Readonly<Record<string, CheckFlagInBuild>>, checkFlags: readonly string[]): string[] => [
      ...checkFlags.filter((f) => !Object.hasOwn(table, f)).map((f) => `check takes ${f} and CHECK_FLAGS_IN_BUILD says nothing of it`),
      ...Object.keys(table).filter((f) => !checkFlags.includes(f)).map((f) => `CHECK_FLAGS_IN_BUILD names ${f}, which check does not take`),
      ...Object.entries(table).flatMap(([f, row]) => {
        if (row.as !== 'supplied') return buildTakes.includes(f) ? [] : [`${f} is ${row.as} and build does not take it`];
        const r = refusalOf(f);
        const want = `  FAIL  USAGE: build does not take "${f}"; ${row.why} (see rig-parts guide USAGE)`;
        return r.status === 2 && r.line === want && !buildTakes.includes(f) ? [] : [`build ${f} -> exit ${r.status}, "${r.line.trim()}"; "${want.trim()}" was required`];
      }),
    ];
    const audit = auditFaults(CHECK_FLAGS_IN_BUILD, checkTakes);
    const lastKey = Object.keys(CHECK_FLAGS_IN_BUILD).at(-1) ?? '';
    const lessOne = Object.fromEntries(Object.entries(CHECK_FLAGS_IN_BUILD).filter(([f]) => f !== lastKey));
    const plantedUnsaid = auditFaults(lessOne, checkTakes);
    const plantedNewFlag = auditFaults(CHECK_FLAGS_IN_BUILD, [...checkTakes, '--not-yet-a-check-flag']);
    const plantedDropped = auditFaults({ ...CHECK_FLAGS_IN_BUILD, '--seam-pairs': { as: 'supplied', why: 'planted' } }, checkTakes);
    const byKind = (as: CheckFlagInBuild['as']): string => Object.entries(CHECK_FLAGS_IN_BUILD).filter(([, r]) => r.as === as).map(([f]) => f).join(', ');
    say(
      'CL166_EVERY_CHECK_FLAG_IS_FORWARDED_BY_BUILD_TAKEN_AS_ITS_OWN_OR_REFUSED_BY_NAME',
      checkTakes.length > 0 &&
        buildTakes.length > 0 &&
        audit.length === 0 &&
        plantedUnsaid.join() === `check takes ${lastKey} and CHECK_FLAGS_IN_BUILD says nothing of it` &&
        plantedNewFlag.join() === 'check takes --not-yet-a-check-flag and CHECK_FLAGS_IN_BUILD says nothing of it' &&
        plantedDropped.length === 1 &&
        plantedDropped[0].startsWith('build --seam-pairs -> exit 2, '),
      `check takes ${checkTakes.length} flag(s): forwarded ${byKind('forwarded')}; build's own ${byKind('own')}; refused ${byKind('supplied')}; ${audit.length === 0 ? 'no fault' : audit.join('; ')}` +
        `; planted: ${lastKey} left out of the table -> ${plantedUnsaid.join('; ') || 'NOT CAUGHT'}; a check flag the table does not know -> ${plantedNewFlag.join('; ') || 'NOT CAUGHT'}; --seam-pairs said refused -> ${plantedDropped.join('; ').slice(0, 120) || 'NOT CAUGHT'}`,
      "issue #257: build forwarded --requirements and silently dropped --seam-pairs, so a build's artifact was checked without what the consumer asked check for; the table is the one statement of what build does with each check flag, held to check's own refusal so a flag check gains is a named fault here until it is forwarded or refused",
    );

  }], ['guide', (say) => {
  const dir = temp('cli');
  const helpText = runCli(['--help']).out;
  try {
  // CL167 — issue #343: `guide` prints a slice of the installed guide, read when it runs.
  const guidePath = join(ROOT, GUIDE_DOC);
  const guideNow = readFileSync(guidePath, 'utf8');
  const guideLines = guideNow.split('\n');
  const rowText = (name: string): string => guideLines.find((l) => l.startsWith(`| <a id="${name}"></a>`) || l.includes(`<a id="${name}"></a>\``)) ?? '(no row)';
  const g1 = runCli(['guide', 'CHECK_LOOP_CLOSES']);
  const g1Want = guideRule(guideNow, 'CHECK_LOOP_CLOSES');
  const g2 = runCli(['guide', 'CHECK_BREATH_VISIBLE']);
  const g3 = runCli(['guide', 'BREATH_VISIBLE']);
  const at = (out: string, line: string): number => out.split('\n').indexOf(line);
  const g4 = runCli(['guide', 'CHECK_LOOP_CLOSE']);
  const g4Fail = g4.out.split('\n').filter((l) => l.includes('FAIL'));
  // The shared form puts an unknown name's refusal on stderr and nothing on stdout.
  const g4Split = spawnSync('bun', [join(ROOT, 'cli.ts'), 'guide', 'CHECK_LOOP_CLOSE'], { cwd: ROOT, encoding: 'utf8' });
  const g5 = runCli(['guide', '§6']);
  let fence = false;
  let inSix = false;
  const sixSubs: string[] = [];
  for (const l of guideLines) {
    if (l.startsWith('```')) fence = !fence;
    if (fence) continue;
    if (l.startsWith('## ')) inSix = l.startsWith('## 6. ');
    else if (inSix && l.startsWith('### ')) sixSubs.push(l.slice(4));
  }
  // The first #### outside a fence, addressed by hand: its ## number, its ###'s place under that, its own under the ###.
  let fence4 = false;
  let n4 = '';
  let m4 = 0;
  let k4 = 0;
  let deep: { address: string; heading: string } | null = null;
  for (const l of guideLines) {
    if (l.startsWith('```')) fence4 = !fence4;
    if (fence4 || deep !== null) continue;
    if (l.startsWith('## ')) [n4, m4, k4] = [/^## (\d+)\. /.exec(l)?.[1] ?? '', 0, 0];
    else if (l.startsWith('### ')) [m4, k4] = [m4 + 1, 0];
    else if (l.startsWith('#### ') && n4 !== '' && m4 > 0) deep = { address: `${n4}.${m4}.${++k4}`, heading: l };
  }
  const g10 = deep === null ? null : runCli(['guide', `§${deep.address}`]);
  const g11 = deep === null ? null : runCli(['guide', `§${deep.address.split('.').slice(0, 2).join('.')}`]);
  const okDeep = deep !== null && g10?.status === 0 && g10.out.split('\n').includes(deep.heading) && g11?.status === 0 && g11.out.split('\n').some((l) => new RegExp(`^§${(deep?.address ?? '-').replaceAll('.', '\\.')} +\\d+\\.\\d KB {2}`).test(l) && l.endsWith(deep?.heading.slice(5) ?? '-'));
  const listed = /^§6\.\d+ +\d+\.\d KB {2}/;
  const g5Listed = g5.out.split('\n').filter((l) => listed.test(l)).map((l) => l.replace(listed, ''));
  const g6 = runCli(['guide', `§6.${sixSubs.length}`]);
  const g7 = runCli(['guide', `§6.${sixSubs.length + 1}`]);
  const g8 = runCli(['guide']);
  const g9 = runCli(['guide', '--rule']);
  const gHelp = runCli(['guide', '--help']);
  const gShortHelp = runCli(['guide', '-h']);
  const g12 = runCli(['guide', '§0']);
  const sixHeading = guideLines.find((l) => l.startsWith('## 6. ')) ?? '(no ## 6.)';
  const okVerbatim =
    g5.out.split('\n')[0].startsWith(`docs/AUTHORING.md §6 "${sixHeading.slice(3)}", lines `) &&
    g12.status === 1 && g12.out.includes('GUIDE_SECTION_KNOWN: "§0" — no such section; the deepest that exists is the guide itself, docs/AUTHORING.md, whose sections are: §1, ');
  const plantedGuide = guideNow.replace(rowText('CHECK_LOOP_CLOSES'), rowText('CHECK_LOOP_CLOSES').replace('| frame 0', '| PLANTED WORDS frame 0'));
  const plantedRow = guideRule(plantedGuide, 'CHECK_LOOP_CLOSES');
  const sixOne = `### ${sixSubs[0]}\n`;
  const plantedSection = guideSection(guideNow.replace(sixOne, `### Planted\n\nplanted\n\n${sixOne}`), '§6.2');
  const near = nearestNames(['CHECK_LOOP_CLOSES', 'CHECK_LOOP_LAST_FRAME_AT_DURATION', 'LAYERS_INPUT_KIND'], 'check_loop_close');
  const g1Lines = g1.out.split('\n');
  const okRow =
    'lines' in g1Want && g1.status === 0 && g1.out === `${g1Want.lines.join('\n')}\n` &&
    /^docs\/AUTHORING\.md §6\.\d+, line \d+ — under "check and build"$/.test(g1Lines[0]) && g1Lines[1] === rowText('CHECK_LOOP_CLOSES') && g1Lines.length === 3;
  const okPair =
    g2.status === 0 && g3.status === 0 &&
    at(g2.out, rowText('CHECK_BREATH_VISIBLE')) > 0 && at(g2.out, rowText('CHECK_BREATH_VISIBLE')) < at(g2.out, rowText('BREATH_VISIBLE')) &&
    at(g3.out, rowText('BREATH_VISIBLE')) > 0 && at(g3.out, rowText('BREATH_VISIBLE')) < at(g3.out, rowText('CHECK_BREATH_VISIBLE')) &&
    at(g2.out, 'paired with BREATH_VISIBLE:') === at(g2.out, rowText('CHECK_BREATH_VISIBLE')) + 1 && at(g3.out, 'paired with CHECK_BREATH_VISIBLE:') === at(g3.out, rowText('BREATH_VISIBLE')) + 1;
  const okUnknown =
    g4.status === 1 && g4Fail.length === 1 && g4Split.stdout === '' &&
    /^ {2}FAIL {2}GUIDE_RULE_KNOWN: "CHECK_LOOP_CLOSE" — no row in docs\/AUTHORING\.md names it; the nearest: CHECK_LOOP_CLOSES, [A-Z_]+, [A-Z_]+ \(see rig-parts guide GUIDE_RULE_KNOWN\)$/.test(g4Fail[0]);
  const okGuideHelp =
    gHelp.status === 0 &&
    gShortHelp.status === 0 &&
    gHelp.out === gShortHelp.out &&
    gHelp.out.startsWith('  rig-parts guide <RULE | §<n> | §<n>.<m> | §<n>.<m>.<k>>\n') &&
    gHelp.out.trimEnd().endsWith('Exit 0 printed, 1\n      refused, 2 usage.');
  const okSections = okDeep && okVerbatim && g5.status === 0 && sixSubs.length > 0 && g5Listed.join('\n') === sixSubs.join('\n') && g6.status === 0 && g6.out.includes(`\n### ${sixSubs[sixSubs.length - 1]}\n`) && g7.status === 1 && g7.out.includes(`GUIDE_SECTION_KNOWN: "§6.${sixSubs.length + 1}" — no such section; the deepest that exists is §6 "`) && g8.status === 2 && g9.status === 2 && g9.out.includes('guide takes no flag') && okGuideHelp;
  const okPlants = 'lines' in plantedRow && plantedRow.lines.some((l) => l.includes('PLANTED WORDS')) && 'lines' in plantedSection && plantedSection.lines.join('\n').split('\n').includes(sixOne.trimEnd()) && near.length <= NEAREST_LISTED && near[0] === 'CHECK_LOOP_CLOSES';
  say(
    'CL167_GUIDE_PRINTS_THE_ONE_ROW_A_RULE_NAMES_ITS_PAIR_AND_SECTIONS_READ_FROM_THE_GUIDE_AT_CALL_TIME',
    okRow && okPair && okUnknown && okSections && okPlants,
    `guide CHECK_LOOP_CLOSES -> exit ${g1.status}, ${okRow ? 'where it is, then the row as the file holds it' : `"${g1.out.split('\n')[0]}"`}; CHECK_BREATH_VISIBLE and BREATH_VISIBLE -> exit ${g2.status}, ${g3.status}, ${okPair ? "each one's own row first, then \"paired with\" and its pair's" : 'NOT in that order or form'}` +
      `; CHECK_LOOP_CLOSE -> exit ${g4.status}, stdout ${g4Split.stdout === '' ? 'empty' : 'NOT empty'}, ${(g4Fail[0] ?? 'no FAIL line').trim().slice(0, 200)}; §6 -> exit ${g5.status}, ${g5Listed.length} subsection(s) listed of the ${sixSubs.length} ### heading(s) under ## 6.; §6.${sixSubs.length} -> exit ${g6.status}; §6.${sixSubs.length + 1} -> exit ${g7.status}; no argument -> exit ${g8.status}; a flag -> exit ${g9.status}; --help/-h -> exit ${gHelp.status}/${gShortHelp.status} (equal=${gHelp.out === gShortHelp.out}); §6's header carries its heading verbatim and §0 names the guide itself: ${okVerbatim}; the first #### by hand, ${deep === null ? 'none found' : `§${deep.address}`} -> exit ${g10?.status ?? '-'}, and its ### lists it: ${okDeep}` +
      `; planted: words in the row -> ${okPlants ? 'printed' : 'NOT printed'}, a ### inserted before §6.1 -> the old §6.1 is §6.2; nearest to "check_loop_close": ${near.join(', ')}`,
    "issue #343: an agent reads a failure line and needs exactly the row that line names; the guide is one ledger, so every answer is a slice of the installed file taken when the command runs, and a name it does not hold is refused with real names, never a substitute row",
  );

  // CL168 — issue #343: a refusal at run time ends with the pointer, and the pointer's command answers.
  const refusals = [runCli(['layers', join(ROOT, 'no-such-layers')]), runCli(['guide', 'NO_SUCH_RULE']), runCli(['guide', '§0']), runCli(['rig', '--not-a-flag'])];
  const refusalLines = refusals.flatMap((r) => r.out.split('\n').filter((l) => l.includes('FAIL  ')));
  const pointed = refusalLines.map((l) => /^ {2}FAIL {2}([A-Z][A-Z0-9_]*): .* \(see rig-parts guide ([A-Z][A-Z0-9_]*)\)$/.exec(l)).map((m) => (m !== null && m[1] === m[2] ? m[1] : null));
  const answered = [...new Set(pointed.filter((c): c is string => c !== null))].map((c) => ({ c, r: runCli(['guide', c]) }));
  say(
    'CL168_EVERY_FAIL_LINE_A_REFUSAL_PRINTS_ENDS_WITH_THE_COMMAND_THAT_PRINTS_ITS_ROW',
    refusalLines.length === refusals.length && pointed.every((c) => c !== null) && answered.length > 0 && answered.every(({ r }) => r.status === 0) && !/\(see rig-parts guide [A-Z_]+\)$/.test('  FAIL  X_Y: o — d'),
    `${refusalLines.length} FAIL line(s) from ${refusals.length} refusing call(s): ${refusalLines.map((l, i) => `${pointed[i] === null ? 'NO POINTER' : 'pointer'} "${l.trim().slice(0, 90)}…"`).join(' | ')}; guide on each rule -> ${answered.map(({ c, r }) => `${c} exit ${r.status}`).join(', ')}`,
    "issue #343, in the form rig-c/core#1397 shares: a production consumer lost its time searching the guide for what a line's row already said (#321, #325); the line now says which command prints that row, and the command answers",
  );

  // CL227 — issue #1360: every command in cli.ts (and comfy with each of its subcommands) answers --help and -h with its own usage section.
  const helpSurface1360 = cliSurface(readFileSync(join(ROOT, 'cli.ts'), 'utf8'));
  const comfySubs1360 = /comfy takes ((?:[a-z]+, )*[a-z]+) or ([a-z]+);/.exec(runCli(['comfy']).out);
  const helpTargets1360: string[][] = [
    ...helpSurface1360.commands.map((c) => [c]),
    ...(comfySubs1360 === null ? [] : [...comfySubs1360[1].split(', '), comfySubs1360[2]].map((s) => ['comfy', s])),
  ];
  const expectedSection1360 = (target: string): string => {
    const end = helpText.indexOf('\n  rig-parts --version');
    const lines = (end < 0 ? helpText : helpText.slice(0, end)).split('\n');
    const head = `  rig-parts ${target} `;
    const from = lines.findIndex((l) => l.startsWith(head));
    if (from < 0) return '';
    let to = lines.length;
    for (let i = from + 1; i < lines.length; i++) {
      if (lines[i].startsWith('  rig-parts ') && !lines[i].startsWith(head)) {
        to = i;
        break;
      }
    }
    while (to > from && lines[to - 1] === '') to--;
    return `${lines.slice(from, to).join('\n')}\n`;
  };
  const auditCommandHelp1360 = (runner: (args: string[]) => { status: number; out: string }): string[] => {
    const faults: string[] = [];
    for (const cmd of helpTargets1360) {
      const name = cmd.join(' ');
      const want = expectedSection1360(name);
      if (want === '') {
        faults.push(`${name}: no usage section in HELP`);
        continue;
      }
      for (const flag of ['--help', '-h'] as const) {
        const res = runner([...cmd, flag]);
        if (res.status !== 0 || res.out !== want) {
          faults.push(`${name} ${flag} -> exit ${res.status} (${res.out === want ? 'section matched' : `unexpected output "${res.out.split('\n')[0]?.trim() ?? ''}"`})`);
        }
      }
    }
    return faults;
  };
  const helpFaults1360 = auditCommandHelp1360((args) => runCli(args));
  const plantedHelpFaults1360 = auditCommandHelp1360((args) =>
    args[0] === 'check' ? { status: 2, out: '  FAIL  USAGE: check does not take "--help"\n' } : runCli(args),
  );
  say(
    'CL227_EVERY_COMMAND_AND_COMFY_SUBCOMMAND_ANSWERS_HELP_AND_SHORT_H_WITH_ITS_OWN_USAGE_SECTION',
    comfySubs1360 !== null &&
      helpTargets1360.length === helpSurface1360.commands.length + 4 &&
      helpFaults1360.length === 0 &&
      plantedHelpFaults1360.length === 2 &&
      plantedHelpFaults1360[0].startsWith('check --help -> exit 2') &&
      plantedHelpFaults1360[1].startsWith('check -h -> exit 2'),
    `${helpTargets1360.length} command target(s) (${helpSurface1360.commands.length} top-level + 4 comfy subcommands), both --help and -h: ${helpFaults1360.length === 0 ? 'all exit 0 with their own usage section' : helpFaults1360.join('; ')}; planted: check missing from the shared help path -> ${plantedHelpFaults1360.join(' | ')}`,
    'issue #1360: one shared help path prints each command\'s own usage section and exits 0 on --help and -h before per-command flag parsing; a command missing from that path fails the loop on both spellings',
  );

  // CL228 — issue #1360: layers and painting treat -h as help even when a file literally named -h sits in cwd; ./-h reaches the file.
  const dashHDir = join(dir, 'dash-h-1360');
  const dashHLayers = join(dashHDir, 'layers-cwd');
  const dashHPaint = join(dashHDir, 'paint-cwd');
  mkdirSync(dashHLayers, { recursive: true });
  mkdirSync(dashHPaint, { recursive: true });
  writeWrapperFixture(join(dashHLayers, '-h'));
  writeFileSync(join(dashHPaint, '-h'), encodePngBytes(paintFigure(PAINT_FIGURE)));
  writeFileSync(join(dashHPaint, 'kp.json'), JSON.stringify(paintKeypointFile(paintJoints())));
  const runInCwd1360 = (cwd: string, args: string[]): { status: number; out: string } => {
    const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...args], { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const layersShortH = runInCwd1360(dashHLayers, ['layers', '-h']);
  const layersDotSlash = runInCwd1360(dashHLayers, ['layers', './-h']);
  const paintShortH = runInCwd1360(dashHPaint, ['painting', '-h']);
  const paintWithKpShortH = runInCwd1360(dashHPaint, ['painting', '--keypoints', 'kp.json', '-h']);
  const paintDotSlash = runInCwd1360(dashHPaint, ['painting', '--keypoints', 'kp.json', './-h']);
  say(
    'CL228_LAYERS_AND_PAINTING_TREAT_SHORT_H_AS_HELP_AND_REACH_A_LITERAL_DASH_H_FILE_VIA_DOT_SLASH',
    layersShortH.status === 0 &&
      layersShortH.out === expectedSection1360('layers') &&
      layersDotSlash.status === 0 &&
      layersDotSlash.out.includes(`rig-parts layers: ComfyUI wrapper form, ${join('./-h', 'layers.json')}`) &&
      paintShortH.status === 0 &&
      paintShortH.out === expectedSection1360('painting') &&
      paintWithKpShortH.status === 0 &&
      paintWithKpShortH.out === expectedSection1360('painting') &&
      paintDotSlash.status === 0 &&
      paintDotSlash.out.includes('  PASS  the painting holds every requirement'),
    `layers -h -> exit ${layersShortH.status} (usage=${layersShortH.out === expectedSection1360('layers')}); layers ./-h -> exit ${layersDotSlash.status} "${layersDotSlash.out.split('\n')[0]?.trim() ?? ''}"; painting -h -> exit ${paintShortH.status} (usage=${paintShortH.out === expectedSection1360('painting')}); painting --keypoints kp.json -h -> exit ${paintWithKpShortH.status}; painting --keypoints kp.json ./-h -> exit ${paintDotSlash.status}`,
    'issue #1360: -h is help on every command, including layers and painting when a literal "-h" exists in the working directory; the literal path is reached as ./-h',
  );

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  }], ['artist', (say) => {
  const dir = temp('cli');
  try {
  // CL169 — issue #359: the artist route from the command line. `layers --export` writes the wrapper form and says it
  // read it back; `layers` on the PSD says once that it carries no depth; `layers --template` writes the bytes
  // templatePsdBytes writes; --template without --canvas, --canvas without --template and --template beside a path
  // are usage errors that write nothing; `assemble --propose-plan` with no --head prints every row from the full run.
  const artCl = join(dir, 'cl-artist');
  writeArtistFixture(artCl);
  const psd = join(artCl, 'art.psd');
  const shownArt = runCli(['layers', psd]);
  const exported = runCli(['layers', '--export', join(artCl, 'work'), psd]);
  const tplPath = join(artCl, 'tpl', 'art.psd');
  const tpl = runCli(['layers', '--template', tplPath, '--canvas', '64x64']);
  const noCanvas = runCli(['layers', '--template', join(artCl, 'x.psd')]);
  const strayCanvas = runCli(['layers', '--canvas', '64x64', psd]);
  const withPath = runCli(['layers', '--template', join(artCl, 'y.psd'), '--canvas', '64x64', psd]);
  const plan1 = runCli(['assemble', '--propose-plan', '--source', join(artCl, 'painting.png'), '--full', psd, '--config', join(artCl, 'config.json')]);
  let planRows = '';
  try {
    planRows = (JSON.parse(plan1.out) as { plan: string[][] }).plan.map((r) => r[1]).join(',');
  } catch {
    planRows = 'not JSON';
  }
  say(
    'CL169_LAYERS_EXPORTS_AND_WRITES_THE_TEMPLATE_AND_ASSEMBLE_PROPOSES_FROM_ONE_RUN_WITH_NO_HEAD',
    shownArt.status === 0 &&
      shownArt.out.includes(`  SKIP  depth: ${psd} carries no depth_median (a PSD carries none)`) &&
      exported.status === 0 &&
      exported.out.includes('read back: 6 drawn and 0 hidden-art layer(s), boxes, pixels and order as read') &&
      layerSetDiff(readPsdLayers(psd), readWrapperLayers(join(artCl, 'work'))) === null &&
      tpl.status === 0 &&
      existsSync(tplPath) &&
      Buffer.from(readFileSync(tplPath)).equals(Buffer.from(templatePsdBytes(64, 64))) &&
      tpl.out.includes('29 empty layer(s)') &&
      [noCanvas, strayCanvas, withPath].every((r) => r.status === 2) &&
      !existsSync(join(artCl, 'x.psd')) &&
      !existsSync(join(artCl, 'y.psd')) &&
      plan1.status === 0 &&
      planRows === 'full,full,full,full,full,full',
    `layers on the PSD exit ${shownArt.status}, SKIP depth line ${shownArt.out.includes('  SKIP  depth: ') ? 'printed' : 'MISSING'}; --export exit ${exported.status}, ${exported.out.split('\n').find((l) => l.startsWith('rig-parts layers --export'))?.slice(-80) ?? 'no line'}; --template exit ${tpl.status}, bytes ${existsSync(tplPath) && Buffer.from(readFileSync(tplPath)).equals(Buffer.from(templatePsdBytes(64, 64))) ? 'templatePsdBytes\'s' : 'DIFFERENT'}; no --canvas, a stray --canvas, a path beside --template -> exit ${[noCanvas, strayCanvas, withPath].map((r) => r.status).join(', ')}; --propose-plan with no --head exit ${plan1.status}, runs ${planRows}`,
    'issue #359: an agent drives the artist route from the command line, so each new form is checked there — what it writes, what it prints, and that a form it does not take is a usage error before anything is written',
  );

  const exportFromFixture = (output: string, input: string): number =>
    spawnSync('bun', [join(ROOT, 'cli.ts'), 'layers', '--export', output, input], { cwd: artCl }).status ?? 1;
  const psdArg = './art.psd';
  const firstDir = join(artCl, 'source-first');
  const replayDir = join(artCl, 'source-replay');
  const changedDir = join(artCl, 'source-changed');
  const first = exportFromFixture(firstDir, psdArg);
  const replay = exportFromFixture(replayDir, psdArg);
  const originalPsd = readPsdLayers(psd);
  const originalBytes = readFileSync(psd);
  const changedBytes = Buffer.concat([originalBytes, Buffer.from([0])]);
  writeFileSync(psd, changedBytes);
  const changed = exportFromFixture(changedDir, psdArg);
  writeFileSync(psd, originalBytes);
  const hash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
  const manifestBytes = (folder: string): Buffer => readFileSync(join(folder, 'layers.json'));
  const sourceOf = (folder: string): Record<string, unknown> | undefined =>
    (JSON.parse(manifestBytes(folder).toString('utf8')) as { source?: Record<string, unknown> }).source;
  const partsVersion = runCli(['--version']).out.trim();
  const sameReceipt = first === 0 && replay === 0 && manifestBytes(firstDir).equals(manifestBytes(replayDir));
  const sameLayers = changed === 0 && layerSetDiff(originalPsd, readWrapperLayers(changedDir)) === null;
  const psdSource = (bytes: Buffer) => ({ path: psdArg, sha256: hash(bytes), format: 'psd', parts_version: partsVersion, command: 'rig-parts layers --export' });
  say(
    'CL1689_PSD_EXPORT_BINDS_THE_TYPED_PATH_AND_DECODED_BYTES',
    sameReceipt && sameLayers && hash(originalBytes) !== hash(changedBytes) &&
      JSON.stringify(sourceOf(firstDir)) === JSON.stringify(psdSource(originalBytes)) &&
      JSON.stringify(sourceOf(changedDir)) === JSON.stringify(psdSource(changedBytes)),
    `export/replay/changed exit ${first}/${replay}/${changed}; identical replay ${sameReceipt}; identical changed-source layers ${sameLayers}; digests ${first === 0 ? sourceOf(firstDir)?.sha256 : '-'} / ${changed === 0 ? sourceOf(changedDir)?.sha256 : '-'}`,
    'issue #1689: a trailing PSD byte changes the input digest while the decoded layers stay the same',
  );
  const wrapperArg = './source-first';
  const manifestArg = `${wrapperArg}/layers.json`;
  const wrapperDir = join(dir, 'source-wrapper');
  const manifestDir = join(dir, 'source-manifest');
  const wrapper = exportFromFixture(wrapperDir, wrapperArg);
  const manifest = exportFromFixture(manifestDir, manifestArg);
  const wrapperMatches = (folder: string, path: string, format: string): boolean => {
    const expected = { path, sha256: hash(manifestBytes(firstDir)), format, parts_version: partsVersion, command: 'rig-parts layers --export' };
    return JSON.stringify(sourceOf(folder)) === JSON.stringify(expected) &&
      layerSetDiff(originalPsd, readWrapperLayers(folder)) === null;
  };
  const wrapperOk = wrapper === 0 && wrapperMatches(wrapperDir, wrapperArg, 'wrapper-directory');
  const manifestOk = manifest === 0 && wrapperMatches(manifestDir, manifestArg, 'layers.json');
  say(
    'CL1690_WRAPPER_REEXPORT_BINDS_ITS_IMMEDIATE_MANIFEST',
    wrapperOk && manifestOk,
    `directory/file export exit ${wrapper}/${manifest}; immediate manifest hash, format, typed path and layer round trip match ${wrapperOk}/${manifestOk}`,
    'issue #1689: both wrapper input forms digest the immediate manifest instead of copying its PSD record',
  );

  // CL180 — issue #366: the portrait file from the command line. `assemble --propose-plan` with no --head over the
  // 75x128 PSD prints the square file's rows; `assemble` prints the `padded:` line under `one run:` and exits 0; the
  // square file at resolution 120 exits 1 with one ASSEMBLE_RUN_CANVAS FAIL line and writes nothing.
  const artPt = join(dir, 'cl-artist-portrait');
  writeArtistFixture(artPt, { portrait: true });
  const ptPsd = join(artPt, 'art.psd');
  const planPt = runCli(['assemble', '--propose-plan', '--source', join(artPt, 'painting.png'), '--full', ptPsd, '--config', join(artPt, 'config.json')]);
  let planPtRows = '';
  try {
    planPtRows = JSON.stringify((JSON.parse(planPt.out) as { plan: string[][] }).plan);
  } catch {
    planPtRows = 'not JSON';
  }
  let planSqRows = '';
  try {
    planSqRows = JSON.stringify((JSON.parse(plan1.out) as { plan: string[][] }).plan);
  } catch {
    planSqRows = 'not JSON';
  }
  const asmPt = runCli(['assemble', '--source', join(artPt, 'painting.png'), '--full', ptPsd, '--config', join(artPt, 'config.json'), '--out', join(artPt, 'out')]);
  const asmLines = asmPt.out.split('\n');
  const oneAt = asmLines.findIndex((l) => l.startsWith('  one run: '));
  const over = join(dir, 'cl-artist-over');
  writeArtistFixture(over, { config: { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 120 } } });
  const overRun = runCli(['assemble', '--source', join(over, 'painting.png'), '--full', join(over, 'art.psd'), '--config', join(over, 'config.json'), '--out', join(over, 'out')]);
  const overFail = overRun.out.split('\n').filter((l) => l.includes('FAIL  '));
  say(
    'CL180_ASSEMBLE_PROPOSES_AND_PADS_A_PORTRAIT_FILE_FROM_THE_COMMAND_LINE_AND_REFUSES_ONE_WIDER_THAN_THE_SQUARE',
    planPt.status === 0 &&
      planPtRows === planSqRows &&
      asmPt.status === 0 &&
      oneAt >= 0 &&
      (asmLines[oneAt + 1] ?? '').startsWith(`  padded: ${ptPsd} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0)`) &&
      overRun.status === 1 &&
      overFail.length === 1 &&
      overFail[0].trim().startsWith(`FAIL  ASSEMBLE_RUN_CANVAS: the full run (${join(over, 'art.psd')}) — has a 128x128 canvas; with one run the file is padded to the 120x120 square`) &&
      !existsSync(join(over, 'out')),
    `--propose-plan over the portrait exit ${planPt.status}, rows ${planPtRows === planSqRows ? 'the square file\'s' : planPtRows}; assemble exit ${asmPt.status}, the line under one run: "${(asmLines[oneAt + 1] ?? 'none').trim().slice(0, 100)}…"; resolution 120 over the 128 file exit ${overRun.status}, ${overFail.map((l) => l.trim().slice(0, 120)).join(' | ')}, out ${existsSync(join(over, 'out')) ? 'WRITTEN' : 'not written'}`,
    'issue #366: an agent reaches the artist route from the command line, so the pad is checked there too — what it prints, and the refusal of the one size padding cannot reach, before anything is written',
  );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  }], ['cloth', (say) => runClothCliCases(say)]];
}

function runCliSuite(): number {
  if (splitPart('cli').head) section('cli: the command surface');
  const { say, bad } = counter();
  for (const [, run] of caseGroupsOf('cli', cliCaseGroups())) run(say);
  return bad();
}

/**
 * Issue #364, CL200: `propose --cloth` writes the recipe's constraints and one note per piece; beside `--from-config`
 * it is a usage error before anything is written, and a config whose recipe is refused writes no proposal.
 */
function runClothCliCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('cloth-cli');
  try {
    const painting = writeProposeFixture(join(dir, 'parts'), CLOTH_PARTS, CLOTH_RIG);
    const cfg = join(dir, 'config.json');
    writeFileSync(cfg, JSON.stringify({ key: 'cloth', cloth: clothRecipe() }));
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify({ key: 'cloth', cloth: { bottomwear: { ...clothRecipe().bottomwear, wind: [5, 1] } } }));
    const base = ['propose', '--parts', join(dir, 'parts'), '--source', painting];
    const ok = runCli([...base, '--out', join(dir, 'ok'), '--cloth', cfg, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const written = existsSync(join(dir, 'ok', 'proposal.json')) ? (JSON.parse(readFileSync(join(dir, 'ok', 'proposal.json'), 'utf8')) as { constraints?: unknown[] }) : null;
    const both = runCli([...base, '--out', join(dir, 'both'), '--cloth', cfg, '--from-config', cfg]);
    const refused = runCli([...base, '--out', join(dir, 'refused'), '--cloth', bad, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const notes = ok.out.split('\n').filter((l) => l.startsWith('note: ') && l.includes('config.cloth.'));
    say(
      'CL200_PROPOSE_CLOTH_WRITES_THE_RECIPES_CONSTRAINTS_AND_REFUSES_BEFORE_WRITING',
      ok.status === 0 &&
        written !== null && (written.constraints ?? []).length === 62 &&
        notes.length === 4 &&
        both.status === 2 && both.out.includes('--cloth drafts trees while proposing; --from-config proposes nothing') && !existsSync(join(dir, 'both')) &&
        refused.status === 1 && refused.out.includes('CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP') && !existsSync(join(dir, 'refused', 'proposal.json')),
      `--cloth: exit ${ok.status}, ${written === null ? 'no proposal.json' : `${(written.constraints ?? []).length} constraint(s)`}, ${notes.length} cloth note(s) (want 4: skirt, back hair, fringe, lock); with --from-config: exit ${both.status}; a recipe whose wind falls toward the tip: exit ${refused.status}, ${refused.out.includes('CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP') ? 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP' : 'no rule named'}, proposal ${existsSync(join(dir, 'refused', 'proposal.json')) ? 'WRITTEN' : 'not written'}`,
      'emit only after green: a recipe the loader refuses writes nothing, and a flag beside a mode that proposes nothing is a usage error',
    );
    runWriteConfigCases(say, dir, painting);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #537, CL201–CL203: `propose --cloth … --write-config <out>` writes the `--cloth` config's own text with the
 * sections the recipe moves spliced in. CL201 (bar 1): on the cloth fixture, a whole config holding the draft without
 * the recipe, every top-level key the recipe does not move keeps its bytes (spans by `jsonValueSpan`), the moved ones
 * equal proposal.json's, two runs write the same bytes, and `rig` then `check` on the written config exit 0. CL202:
 * a partial config (`key` and `cloth` only) has the drafted sections inserted. CL203 (bars 2 and 3): every refusal by
 * name, exit 1 (or the usage error, exit 2), and no config written.
 */
function runWriteConfigCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string, painting: string): void {
  const parts = join(dir, 'parts');
  const P = readPartSet(parts);
  const plain = propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const input = join(dir, 'wc-config.json');
  const inputText = `${JSON.stringify({ key: 'fixture', cloth: clothRecipe(), assemble: proposalAssemble(P), bones: plain.bones, meshes: plain.meshes, regions: plain.regions, motion: plain.motion, proposed_rig_scale: plain.proposed_rig_scale }, null, 2)}\n`;
  writeFileSync(input, inputText);
  const base = ['propose', '--parts', parts, '--source', painting, '--cloth'];
  const run = (name: string): { r: { status: number; out: string }; text: string | null } => {
    const at = join(dir, `wc-${name}.json`);
    const r = runCli([...base, input, '--out', join(dir, `wc-${name}`), '--write-config', at, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    return { r, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
  };
  const one = run('one');
  const two = run('two');
  const prop = existsSync(join(dir, 'wc-one', 'proposal.json')) ? (JSON.parse(readFileSync(join(dir, 'wc-one', 'proposal.json'), 'utf8')) as Record<string, unknown>) : {};
  const outText = one.text ?? '{}';
  const inObj = JSON.parse(inputText) as Record<string, unknown>;
  const outObj = JSON.parse(outText) as Record<string, unknown>;
  const spliced = /spliced in from the draft/.test(one.r.out) ? (/text with (.+) spliced in from the draft/.exec(one.r.out)?.[1] ?? '').split(', ') : [];
  const moved = [...new Set(spliced.map((p) => p.split(/[.[]/)[0]))];
  const span = (text: string, k: string): string => {
    const sp = jsonValueSpan(text, [k]);
    return text.slice(sp.start, sp.end);
  };
  const rows = [...new Set([...Object.keys(inObj), ...Object.keys(outObj)])].map((k) => {
    const a = k in inObj ? span(inputText, k) : null;
    const b = k in outObj ? span(outText, k) : null;
    return { k, a, b, drafted: moved.includes(k) };
  });
  const keptOk = rows.filter((x) => !x.drafted).every((x) => x.a !== null && x.a === x.b);
  const draftedOk = rows.filter((x) => x.drafted).every((x) => x.b !== null && canonJson(outObj[x.k]) === canonJson(prop[x.k]));
  const table = rows.map((x) => `${x.k} ${x.a === null ? 'absent' : x.a.length}->${x.b === null ? 'absent' : x.b.length} B ${x.drafted ? 'drafted' : x.a === x.b ? 'same bytes' : 'MOVED'}`).join(', ');
  // Issue #552: entry by entry. The recipe replaces six plain chains with its trees (and removes their nine chain
  // tracks, the fringe's included); the input holds no constraints, so that section is inserted whole.
  const plainNames = plain.bones.map((b) => ('chain' in b ? b.chain : b.name));
  const wcExpected = [
    ...['hairback_r', 'hairback_l', 'lock', 'skirt_r', 'skirt_c', 'skirt_l'].map((n) => `bones["${n}"] removed`),
    ...((prop.bones ?? []) as Array<{ name?: string; chain?: string }>).map((b) => String(b.name ?? b.chain)).filter((n) => !plainNames.includes(n)).map((n) => `bones["${n}"] inserted`),
    'meshes.hair_back',
    'meshes.hair_front',
    'meshes.skirt',
    ...['hairback_r', 'hairback_l', 'bang_r', 'bang_c', 'bang_l', 'lock', 'skirt_r', 'skirt_c', 'skirt_l'].map((n) => `motion.tracks["${n}"] removed`),
    'constraints',
  ];
  const rigDir = join(dir, 'wc-rig');
  const rig = one.text === null ? { status: -1, out: '' } : runCli(['rig', '--config', join(dir, 'wc-one.json'), '--parts', parts, '--out', rigDir]);
  const chk = rig.status !== 0 ? { status: -1, out: '' } : runCli(['check', '--rig', rigDir, '--parts', parts, '--out', join(dir, 'wc-check')]);
  const summary = chk.out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no check line';
  say(
    'CL201_PROPOSE_WRITE_CONFIG_SPLICES_ONLY_THE_SECTIONS_THE_RECIPE_MOVES_AND_THE_CONFIG_BUILDS_AND_CHECKS',
    one.r.status === 0 &&
      two.r.status === 0 &&
      one.text !== null &&
      one.text === two.text &&
      spliced.join(',') === wcExpected.join(',') &&
      !outText.includes(dir) &&
      keptOk &&
      draftedOk &&
      span(outText, 'motion') !== span(inputText, 'motion') &&
      (outObj.motion as { duration: unknown }).duration === (inObj.motion as { duration: unknown }).duration &&
      rig.status === 0 &&
      chk.status === 0 &&
      summary.startsWith('check: PASS'),
    `propose exit ${one.r.status}/${two.r.status} (two runs ${one.text !== null && one.text === two.text ? 'byte-identical' : 'DIFFER'}, ${outText.length} B from ${inputText.length} B); spliced ${spliced.join(', ') || 'nothing'}; per key (input -> written): ${table}; kept keys byte-equal ${keptOk}, drafted keys equal proposal.json's ${draftedOk}; rig exit ${rig.status}, check exit ${chk.status}: "${summary}"`,
    'issue #537 bar 1: the config written differs from the input only under the sections the recipe drafts (measured against the same parts drafted without it), equal to the proposal\'s, and builds and checks green; the producer is the one writer of its own config',
  );

  // CL202: a partial config, key and cloth only, gets every drafted section inserted; its two keys keep their bytes.
  const partial = join(dir, 'wc-partial.json');
  const partialText = `${JSON.stringify({ key: 'fixture', cloth: clothRecipe() }, null, 2)}\n`;
  writeFileSync(partial, partialText);
  const pr = runCli([...base, partial, '--out', join(dir, 'wc-p'), '--write-config', join(dir, 'wc-p.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const pText = existsSync(join(dir, 'wc-p.json')) ? readFileSync(join(dir, 'wc-p.json'), 'utf8') : '{}';
  const pObj = JSON.parse(pText) as Record<string, unknown>;
  const pProp = existsSync(join(dir, 'wc-p', 'proposal.json')) ? (JSON.parse(readFileSync(join(dir, 'wc-p', 'proposal.json'), 'utf8')) as { bones: unknown; constraints: unknown; meshes: Record<string, unknown>; motion: { tracks: unknown } }) : null;
  say(
    'CL202_PROPOSE_WRITE_CONFIG_INSERTS_THE_DRAFTED_SECTIONS_A_PARTIAL_CONFIG_LACKS',
    pr.status === 0 &&
      pProp !== null &&
      Object.keys(pObj).join(',') === 'key,cloth,bones,meshes,motion,constraints' &&
      span(pText, 'key') === span(partialText, 'key') &&
      span(pText, 'cloth') === span(partialText, 'cloth') &&
      canonJson(pObj.bones) === canonJson(pProp.bones) &&
      canonJson(pObj.constraints) === canonJson(pProp.constraints) &&
      Object.keys(pObj.meshes as Record<string, unknown>).join(',') === 'hair_back,hair_front,skirt' &&
      canonJson((pObj.motion as { tracks: unknown }).tracks) === canonJson(pProp.motion.tracks),
    `exit ${pr.status}; written keys ${Object.keys(pObj).join(', ')}; meshes ${Object.keys((pObj.meshes ?? {}) as Record<string, unknown>).join(', ')}; motion ${Object.keys((pObj.motion ?? {}) as Record<string, unknown>).join(', ')}`,
    'issue #537: a config holding only the recipe has no section to replace, so the splice inserts each drafted one, an absent parent with it, and every byte it does not name stays the input\'s',
  );

  // CL203: every refusal; none writes the config (nor, past the usage errors, the proposal).
  const refusal = (args: string[], at: string): { status: number; out: string; written: boolean } => {
    const r = runCli(args);
    return { ...r, written: existsSync(at) };
  };
  const noCloth = refusal(['propose', '--parts', parts, '--source', painting, '--out', join(dir, 'wc-r1'), '--write-config', join(dir, 'wc-r1.json')], join(dir, 'wc-r1.json'));
  const fromCfg = refusal(['propose', '--parts', parts, '--source', painting, '--out', join(dir, 'wc-r2'), '--from-config', input, '--write-config', join(dir, 'wc-r2.json')], join(dir, 'wc-r2.json'));
  const fresh = runCli([...base, input, '--out', join(dir, 'wc-r3'), '--write-config', input, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const freshSame = readFileSync(input, 'utf8') === inputText;
  const ours = refusal([...base, input, '--out', join(dir, 'wc-r4'), '--write-config', join(dir, 'wc-r4', 'proposal.json')], join(dir, 'wc-r4'));
  const bare = join(dir, 'wc-bare');
  writeProposeFixture(bare, CLOTH_PARTS.filter((q) => q.name !== 'skirt'), CLOTH_RIG);
  const nothingCfg = join(dir, 'wc-nothing.json');
  writeFileSync(nothingCfg, JSON.stringify({ key: 'fixture', cloth: { bottomwear: clothRecipe().bottomwear } }));
  const nothing = refusal(['propose', '--parts', bare, '--source', join(bare, 'painting.png'), '--out', join(dir, 'wc-r5'), '--cloth', nothingCfg, '--write-config', join(dir, 'wc-r5.json')], join(dir, 'wc-r5.json'));
  const twice = join(dir, 'wc-twice.json');
  const twiceText = inputText.replace('\n  "bones": ', `\n  "bones": ${JSON.stringify(plain.bones)},\n  "bones": `);
  writeFileSync(twice, twiceText);
  const dup = refusal([...base, twice, '--out', join(dir, 'wc-r6'), '--write-config', join(dir, 'wc-r6.json')], join(dir, 'wc-r6.json'));
  let spliceRefusal = '';
  try {
    writtenClothConfig(twice, twiceText, [{ path: ['bones'], value: [] }]);
  } catch (err) {
    if (err instanceof PartsError) spliceRefusal = err.problems.map((p) => `${p.code}: ${p.detail}`).join('; ');
    else throw err;
  }
  const grows = join(dir, 'wc-grows.json');
  writeFileSync(grows, JSON.stringify({ ...inObj, cloth: { ...clothRecipe(), bottomwear: { ...clothRecipe().bottomwear, wind: [5, 1] } } }, null, 2));
  const cf = refusal([...base, grows, '--out', join(dir, 'wc-r7'), '--write-config', join(dir, 'wc-r7.json')], join(dir, 'wc-r7.json'));
  const nopart = join(dir, 'wc-nopart.json');
  writeFileSync(nopart, JSON.stringify({ ...inObj, cloth: { ...clothRecipe(), bottomwear: { ...clothRecipe().bottomwear, part: 'nowhere' } } }, null, 2));
  const cp = refusal([...base, nopart, '--out', join(dir, 'wc-r8'), '--write-config', join(dir, 'wc-r8.json')], join(dir, 'wc-r8.json'));
  const failed = (r: { out: string }, code: string): boolean => r.out.includes(`FAIL  ${code}: `);
  const noProposal = (name: string): boolean => !existsSync(join(dir, name, 'proposal.json'));
  const line = (r: { status: number; out: string; written?: boolean }): string => `exit ${r.status}, ${(r.out.split('\n').find((l) => l.includes('FAIL  ')) ?? 'no FAIL line').trim().slice(0, 110)}${r.written === true ? ', WRITTEN' : ''}`;
  say(
    'CL203_PROPOSE_WRITE_CONFIG_REFUSES_BY_NAME_AND_WRITES_NOTHING',
    noCloth.status === 1 && failed(noCloth, 'CONFIG_FILE_PRESENT') && !noCloth.written && noProposal('wc-r1') &&
      fromCfg.status === 2 && fromCfg.out.includes('--write-config writes what the recipe drafts into its config; --from-config proposes nothing') && !fromCfg.written && noProposal('wc-r2') &&
      fresh.status === 1 && failed(fresh, 'PROPOSE_WRITE_CONFIG_FRESH') && freshSame && noProposal('wc-r3') &&
      ours.status === 1 && failed(ours, 'PROPOSE_WRITE_CONFIG_FRESH') && !ours.written &&
      nothing.status === 1 && failed(nothing, 'PROPOSE_CLOTH_DRAFTED') && !nothing.written && noProposal('wc-r5') &&
      dup.status === 1 && failed(dup, 'CONFIG_KEY_UNIQUE') && dup.out.includes('names "bones" 2 times') && !dup.written && noProposal('wc-r6') &&
      spliceRefusal.includes('PROPOSE_WRITE_CONFIG_SPLICE:') && spliceRefusal.includes('bones moved') &&
      cf.status === 1 && failed(cf, 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP') && !cf.written && noProposal('wc-r7') &&
      cp.status === 1 && failed(cp, 'PROPOSE_CLOTH_PART') && !cp.written && noProposal('wc-r8'),
    `without --cloth: ${noCloth.out.trim().split('\n')[0].slice(0, 90)} (exit ${noCloth.status}); with --from-config: exit ${fromCfg.status}; over the input: ${line(fresh)}, input ${freshSame ? 'unchanged' : 'CHANGED'}; over its own proposal.json: ${line(ours)}; a bottomwear recipe on parts with no bottomwear: ${line(nothing)}; "bones" stated twice: ${line(dup)}; direct writtenClothConfig splice: ${spliceRefusal.slice(0, 110)}; planted CF wind tip below root: ${line(cf)}; planted bottomwear.part "nowhere": ${line(cp)}`,
    'issue #537 bars 2 and 3 (and #1793): with --cloth the flag draws its meaning from the recipe and writes a new file; without it #356 requires an existing config, duplicate keys stop at readConfigBytes with CONFIG_KEY_UNIQUE before parsing drops an earlier value, direct writtenClothConfig still refuses a splice that would not parse to the intended config by the key that moved, and a recipe that drafts nothing and the existing cloth refusals stop the run before anything is written',
  );
  runEntrySpliceCases(say, dir);
  runEntryAnchorCase1876(say);
  runWriteConfigFromCases(say, dir, painting);
  runDroppedRecipeCases(say, dir, painting);
  // CL213/CL214/CL215/CL224 execute once in chain's authoring feature child.
  // Keeping this second call would repeat the same full sample build in another shard.

}

function runEntryAnchorCase1876(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const bone = (name: string): Proposal['bones'][number] => ({ name, parent: 'root', at: [0, 0] });
  const proposal = (names: string[]): Proposal => ({
    bones: names.map(bone), meshes: {}, regions: {}, motion: { duration: 1, tracks: [] }, proposed_rig_scale: 1, notes: [],
  });
  const plain = proposal(['anchor', 'absent', 'tail', 'removed']);
  const drafted = proposal(['first', 'anchor', 'absent', 'next', 'following', 'tail', 'last']);
  const input = { bones: ['tail', 'anchor', 'hand', 'anchor', 'removed'].map(bone) };
  const edits = clothConfigEdits(drafted, plain, input);
  const actual = edits.map((edit) => [edit.path[1], edit.label]);
  const expected = [[4, 'bones["removed"] removed'], [4, 'bones["first"] inserted'], [2, 'bones["next"] inserted'],
    [3, 'bones["following"] inserted'], [1, 'bones["last"] inserted']];
  say('CL1876_ARRAY_INSERTIONS_USE_THE_NEAREST_PRESENT_DRAFT_PREDECESSOR', JSON.stringify(actual) === JSON.stringify(expected),
    JSON.stringify(actual), 'issue #1876: insertion uses the first surviving occurrence of the nearest earlier present draft name, including an earlier insertion, and appends when no anchor exists');
}

/**
 * Issue #571, CL209–CL211, on the cloth fixture: `--write-config --from <previous config>`. Generation 1 is the
 * partial config (`key` and `cloth`, recipe A = the fixture's) written by `--write-config`; generation 2 is that
 * config with recipe B (`cloth.bottomwear.links` 3 -> 4). CL209 (the bar): gen 2 with `--from <gen 1>` exits 0 and
 * the written config differs from its input exactly at the entries the drafts of A and B differ at (by entry name,
 * the sections gen 1 holds); two runs write the same bytes; without `--from` the same run is refused,
 * `PROPOSE_WRITE_CONFIG_CONFLICT`, and writes nothing. CL210: gen 2 with one recipe bone's `tip` edited by hand, with
 * `--from`, is refused naming that bone and the three drafts, exit 1, nothing written. CL211: `--from` whose recipe
 * equals `--cloth`'s writes the same bytes as no `--from`, on gen 1 and on the partial config. CL212: `--from` without
 * `--write-config`, twice, and without a value are usage errors, exit 2, nothing written.
 */
function runWriteConfigFromCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string, painting: string): void {
  const parts = join(dir, 'parts');
  const P = readPartSet(parts);
  const recipeB: ClothRecipes = { ...clothRecipe(), bottomwear: { ...(clothRecipe().bottomwear ?? { wind: [0, 0], gravity: [0, 0] }), links: 4 } };
  const draftA = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftB = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, recipeB, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const base = ['propose', '--parts', parts, '--source', painting];
  const write = (cfg: string, name: string, extra: string[] = []): { r: { status: number; out: string }; text: string | null } => {
    const at = join(dir, `wf-${name}.json`);
    const r = runCli([...base, '--cloth', cfg, '--out', join(dir, `wf-${name}`), '--write-config', at, '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { r, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
  };
  const partial = join(dir, 'wf-partial.json');
  writeFileSync(partial, `${JSON.stringify({ key: 'fixture', cloth: clothRecipe() }, null, 2)}\n`);
  const gen1 = write(partial, 'gen1');
  const gen1At = join(dir, 'wf-gen1.json');
  const g2Text = gen1.text === null ? null : withValueAt(gen1.text, ['cloth', 'bottomwear', 'links'], 4);
  const g2At = join(dir, 'wf-g2-input.json');
  writeFileSync(g2At, g2Text ?? '{}');
  const from = write(g2At, 'from', ['--from', gen1At]);
  const again = write(g2At, 'again', ['--from', gen1At]);
  const without = write(g2At, 'without');
  const g2Obj = JSON.parse(g2Text ?? '{}') as Record<string, unknown>;
  const diff = from.text === null ? ['not written'] : wcDiffPaths(g2Obj, JSON.parse(from.text) as unknown);
  const want = wcDiffPaths(draftA, draftB).filter((q) => q.split('/')[1] in g2Obj && q.split('/')[1] !== 'cloth');
  const same = diff.length === want.length && diff.every((q) => want.includes(q));
  const vouched = /--from \S+: (\d+) entr(?:y|ies) taken as the previous recipe's draft/.exec(from.r.out)?.[1] ?? 'no count';
  const wl = failLines(without.r.out);
  say(
    'CL209_WRITE_CONFIG_FROM_TAKES_THE_PREVIOUS_RECIPES_DRAFT_AS_THE_RECIPES_AND_WRITES_ONLY_WHAT_THE_CHANGE_MOVES',
    gen1.r.status === 0 &&
      g2Text !== null &&
      from.r.status === 0 &&
      again.r.status === 0 &&
      from.text !== null &&
      from.text === again.text &&
      !from.text.includes(dir) &&
      want.length > 0 &&
      same &&
      vouched !== 'no count' &&
      Number(vouched) > 0 &&
      without.r.status === 1 &&
      wl.length > 0 &&
      wl.every((l) => l.startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: ')) &&
      without.text === null &&
      !existsSync(join(dir, 'wf-without', 'proposal.json')),
    `gen 1 exit ${gen1.r.status}; gen 2 (bottomwear.links 3 -> 4) with --from gen 1: exit ${from.r.status}/${again.r.status} (two runs ${from.text !== null && from.text === again.text ? 'byte-identical' : 'DIFFER'}), ${vouched} entr(ies) taken as the previous recipe's draft; structural diff ${diff.length} path(s), ${same ? 'equal to' : 'NOT'} the ${want.length} the drafts of A and B differ at: ${diff.join(' ')}; without --from: exit ${without.r.status}, ${wl.length} FAIL line(s), first ${(wl[0] ?? 'none').slice(0, 160)}; config ${without.text === null ? 'not written' : 'WRITTEN'}`,
    'issue #571: a config holding the previous recipe\'s draft untouched is not hand-edited; named as the config the recipe is changed from, its draft is the recipe\'s, and the write moves exactly the entries the change moves',
  );

  // CL210: a hand edit to a recipe bone, in the --from run, is still refused by name.
  const bones = (g2Obj.bones ?? []) as Array<Record<string, unknown>>;
  const bi = bones.findIndex((b) => b.chain === 'skirt0_');
  const tip = bi < 0 ? null : (bones[bi].tip as number[]);
  const handText = g2Text === null || tip === null ? null : withValueAt(g2Text, ['bones', bi, 'tip'], [tip[0] + 3, tip[1]]);
  const handAt = join(dir, 'wf-hand-input.json');
  writeFileSync(handAt, handText ?? '{}');
  const hand = write(handAt, 'hand', ['--from', gen1At]);
  const hl = failLines(hand.r.out);
  say(
    'CL210_WITH_FROM_A_HAND_EDIT_EQUAL_TO_NONE_OF_THE_THREE_DRAFTS_IS_STILL_REFUSED_BY_NAME',
    handText !== null &&
      hand.r.status === 1 &&
      hl.length === 1 &&
      hl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "skirt0_" — `) &&
      hl[0].includes("it equals neither the draft, the draft without the recipe, nor the previous recipe's draft") &&
      tip !== null &&
      hl[0].includes(`tip [${tip[0] + 3},${tip[1]}]`) &&
      hl[0].includes(`the previous recipe's draft writes tip [${tip[0]},${tip[1]}]`) &&
      hand.text === null &&
      !existsSync(join(dir, 'wf-hand', 'proposal.json')),
    `skirt0_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] + 3},${tip[1]}]`} by hand, --from gen 1: exit ${hand.r.status}, ${hl.join(' | ') || 'no FAIL line'}; config ${hand.text === null ? 'not written' : 'WRITTEN'}`,
    'issue #571 bar: --from vouches only for the previous recipe\'s draft; an entry equal to none of the three drafts is a hand edit, refused by the entry and the field read against the draft it was edited from',
  );

  // CL211: a --from whose recipe equals --cloth's changes no byte.
  const g1from = write(gen1At, 'g1-from', ['--from', gen1At]);
  const g1plain = write(gen1At, 'g1-plain');
  const pfrom = write(partial, 'p-from', ['--from', partial]);
  const pplain = write(partial, 'p-plain');
  say(
    'CL211_A_FROM_WHOSE_RECIPE_IS_THE_CURRENT_ONE_WRITES_THE_BYTES_WRITTEN_WITHOUT_IT',
    g1from.r.status === 0 && g1plain.r.status === 0 && g1from.text !== null && g1from.text === g1plain.text && pfrom.r.status === 0 && pplain.r.status === 0 && pfrom.text !== null && pfrom.text === pplain.text && pfrom.text === gen1.text,
    `gen 1 re-drafted with --from itself: exit ${g1from.r.status}, without: exit ${g1plain.r.status}, ${g1from.text !== null && g1from.text === g1plain.text ? 'byte-identical' : 'DIFFER'} (${g1from.text?.length ?? 0} B); the partial config with --from itself: exit ${pfrom.r.status}, without: exit ${pplain.r.status}, ${pfrom.text !== null && pfrom.text === pplain.text ? 'byte-identical' : 'DIFFER'}, ${pfrom.text !== null && pfrom.text === gen1.text ? 'equal to gen 1' : 'NOT gen 1'}`,
    'issue #571: when the previous recipe is the current one its draft is the draft, so --from vouches for nothing the draft does not, and the write is the one without it',
  );

  // CL212: the flag's usage errors.
  const usageRun = (extra: string[], name: string): { status: number; out: string; written: boolean } => {
    const r = runCli([...base, '--cloth', partial, '--out', join(dir, `wf-u-${name}`), '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { ...r, written: existsSync(join(dir, `wf-u-${name}`)) || existsSync(join(dir, `wf-u-${name}.json`)) };
  };
  const noWrite = usageRun(['--from', gen1At], 'nowrite');
  const twice = usageRun(['--write-config', join(dir, 'wf-u-twice.json'), '--from', gen1At, '--from', gen1At], 'twice');
  const noValue = usageRun(['--write-config', join(dir, 'wf-u-novalue.json'), '--from'], 'novalue');
  const missing = usageRun(['--write-config', join(dir, 'wf-u-missing.json'), '--from', join(dir, 'wf-none.json')], 'missing');
  const first = (r: { out: string }): string => r.out.trim().split('\n')[0].slice(0, 110);
  say(
    'CL212_FROM_WITHOUT_WRITE_CONFIG_TWICE_OR_WITHOUT_A_VALUE_IS_A_USAGE_ERROR_AND_WRITES_NOTHING',
    noWrite.status === 2 && noWrite.out.includes('--from names the config the recipe is changed from, for --write-config') && !noWrite.written &&
      twice.status === 2 && twice.out.includes('--from is given twice') && !twice.written &&
      noValue.status === 2 && noValue.out.includes('--from needs a value') && !noValue.written &&
      missing.status === 1 && failLines(missing.out).some((l) => l.includes(join(dir, 'wf-none.json'))) && !missing.written,
    `without --write-config: exit ${noWrite.status}, ${first(noWrite)}; twice: exit ${twice.status}, ${first(twice)}; no value: exit ${noValue.status}, ${first(noValue)}; a --from that does not exist: exit ${missing.status}, ${(failLines(missing.out)[0] ?? 'no FAIL line').replace(dir, '<dir>').slice(0, 110)}; ${[noWrite, twice, noValue, missing].some((r) => r.written) ? 'SOMETHING WRITTEN' : 'nothing written'}`,
    'issue #571: --from means the config a --write-config recipe is changed from, so alone it is a usage error, as a flag given twice or without a value is; a previous config the reader refuses stops the run by the reader\'s own code',
  );
}

/** Each entry of the rig sections `--write-config` splices, by name: `/bones/{hip}`, `/meshes/{skirt}`, `/regions/{face}`. */
function wcEntries(o: unknown): Map<string, string> {
  const m = new Map<string, string>();
  const at = (path: string[]): unknown => path.reduce<unknown>((v, k) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>)[k] : undefined), o);
  for (const s of WC_ARRAYS) {
    const arr = at(s.path);
    if (Array.isArray(arr)) for (const e of arr as Record<string, unknown>[]) m.set(`/${s.path.join('/')}/{${s.id(e)}}`, canonJson(e));
  }
  for (const sec of ['meshes', 'regions']) {
    const obj = at([sec]);
    if (typeof obj === 'object' && obj !== null && !Array.isArray(obj)) for (const [k, e] of Object.entries(obj)) m.set(`/${sec}/{${k}}`, canonJson(e));
  }
  return m;
}

/**
 * Issue #630, CL220–CL223, on the cloth fixture: a `--from` change that drops one tag's recipe (`back hair`) and keeps
 * the others. Generation 1 is the partial config written with the fixture's whole recipe; its input for generation 2
 * is that config with `cloth["back hair"]` deleted. CL220 (the bar): with `--from <gen 1>` the run exits 0, two runs
 * write the same bytes, every entry of the sections the input holds equals the draft of the kept recipe (so the dropped
 * tag's entries equal the draft without any recipe, value for value), the written config differs from its input only
 * at the entries the two recipes' drafts differ at (so no kept-tag entry moves), and the write line counts as returned
 * to the plain draft exactly the entries, counted from the three drafts by definition, that the kept recipe's draft holds
 * equal to the plain draft and the whole recipe's draft holds otherwise. CL221: a hand edit to one of the dropped tag's
 * entries — a tree bone, and its mesh `meshes.hair_back` — is refused by name, exit 1, nothing written. CL222 (the
 * mutant): the writer before #630 (`clothConfigEdits`'s `keepDropped`, the selftest's only door to it) leaves the
 * dropped tag's plain bones and tracks out and its mesh as the previous recipe wrote it. CL223: on the same input,
 * `--from` naming the input itself (its recipe the current one) writes the bytes written without `--from`.
 */
function runDroppedRecipeCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string, painting: string): void {
  const parts = join(dir, 'parts');
  const P = readPartSet(parts);
  const kept = clothRecipe();
  delete kept['back hair'];
  const draftAll = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftKept = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, kept, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const draftPlain = JSON.parse(JSON.stringify(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }))) as Record<string, unknown>;
  const base = ['propose', '--parts', parts, '--source', painting];
  const write = (cfg: string, name: string, extra: string[] = []): { r: { status: number; out: string }; text: string | null } => {
    const at = join(dir, `dr-${name}.json`);
    const r = runCli([...base, '--cloth', cfg, '--out', join(dir, `dr-${name}`), '--write-config', at, '--no-bust', 'historical fixture: no bust landmarks recorded', ...extra]);
    return { r, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
  };
  const partial = join(dir, 'dr-partial.json');
  writeFileSync(partial, `${JSON.stringify({ key: 'fixture', cloth: clothRecipe() }, null, 2)}\n`);
  const gen1 = write(partial, 'gen1');
  const gen1At = join(dir, 'dr-gen1.json');
  const g1Obj = gen1.text === null ? null : (JSON.parse(gen1.text) as Record<string, Record<string, unknown>>);
  const dropText = g1Obj === null ? '{}' : `${JSON.stringify({ ...g1Obj, cloth: kept }, null, 2)}\n`;
  // The input keeps gen 1's bytes except the cloth block: the same text with `back hair` taken out of it.
  const inputText = gen1.text === null ? '{}' : withValueAt(gen1.text, ['cloth'], kept);
  const inputAt = join(dir, 'dr-input.json');
  writeFileSync(inputAt, inputText);
  const from = write(inputAt, 'from', ['--from', gen1At]);
  const again = write(inputAt, 'again', ['--from', gen1At]);
  const inObj = JSON.parse(inputText) as Record<string, unknown>;
  const outObj = from.text === null ? {} : (JSON.parse(from.text) as Record<string, unknown>);
  // Every rig section the input holds, against the kept recipe's draft (motion by its tracks, the member the write splices).
  const held = Object.keys(inObj).filter((k) => k !== 'key' && k !== 'cloth');
  const sectionOf = (o: Record<string, unknown>, k: string): unknown => (k === 'motion' ? (o.motion as { tracks?: unknown } | undefined)?.tracks : o[k]);
  const unequal = held.filter((k) => canonJson(sectionOf(outObj, k)) !== canonJson(sectionOf(draftKept, k)));
  const moved = wcDiffPaths(draftAll, draftKept).filter((q) => q.split('/')[1] in inObj);
  const diff = from.text === null ? ['not written'] : wcDiffPaths(inObj, outObj);
  const confined = diff.length > 0 && diff.every((q) => moved.includes(q));
  // By definition: an entry the kept recipe's draft holds equal to the plain draft and the whole recipe's draft does not.
  const all = wcEntries(draftAll);
  const keptE = wcEntries(draftKept);
  const plainE = wcEntries(draftPlain);
  const returned = [...keptE.keys()].filter((q) => q.split('/')[1] in inObj && keptE.get(q) === plainE.get(q) && all.get(q) !== keptE.get(q));
  const count = /entr(?:y|ies) taken as the previous recipe's draft, (\d+) entr(?:y|ies) returned to the plain draft/.exec(from.r.out)?.[1] ?? 'no count';
  const dropped = [...keptE.keys()].filter((q) => q.includes('{hairback') || q === '/meshes/{hair_back}');
  const asPlain = dropped.length > 0 && dropped.every((q) => wcEntries(outObj).get(q) === plainE.get(q));
  say(
    'CL220_FROM_A_DROPPED_RECIPE_RETURNS_ITS_TAG_TO_THE_PLAIN_DRAFT_AND_KEEPS_THE_KEPT_TAGS',
    gen1.r.status === 0 &&
      dropText !== '{}' &&
      from.r.status === 0 &&
      again.r.status === 0 &&
      from.text !== null &&
      from.text === again.text &&
      !from.text.includes(dir) &&
      held.length > 0 &&
      unequal.length === 0 &&
      confined &&
      asPlain &&
      returned.length > 0 &&
      count === String(returned.length),
    `gen 1 exit ${gen1.r.status}; cloth["back hair"] dropped, --from gen 1: exit ${from.r.status}/${again.r.status} (two runs ${from.text !== null && from.text === again.text ? 'byte-identical' : 'DIFFER'}); ${held.map((k) => (k === 'motion' ? 'motion.tracks' : k)).join(', ')} ${unequal.length === 0 ? 'equal' : `NOT equal at ${unequal.join(', ')}`} to the kept recipe's draft; the dropped tag's ${dropped.length} entries (${dropped.join(' ')}) ${asPlain ? 'equal' : 'NOT equal'} to the plain draft; structural diff ${diff.length} path(s), ${confined ? 'every one' : 'NOT all'} among the ${moved.length} the two recipes' drafts differ at; ${count} returned to the plain draft, by definition ${returned.length}: ${returned.join(' ')}`,
    "issue #630: a tag whose recipe is dropped while another is kept is the draft without the recipe again — its plain bones, tracks and mesh back, the previous recipe's trees out — and the tags the change keeps do not move",
  );

  // CL221: a hand edit to one of the dropped tag's entries is refused by name — a tree bone (the array rule) and its mesh (the entry rule).
  const bones = (inObj.bones ?? []) as Array<Record<string, unknown>>;
  const bi = bones.findIndex((b) => b.chain === 'hairback_r0_');
  const tip = bi < 0 ? null : (bones[bi].tip as number[]);
  const boneText = tip === null ? null : withValueAt(inputText, ['bones', bi, 'tip'], [tip[0] + 3, tip[1]]);
  const boneAt = join(dir, 'dr-hand-bone-input.json');
  writeFileSync(boneAt, boneText ?? '{}');
  const hb = write(boneAt, 'hand-bone', ['--from', gen1At]);
  const hbl = failLines(hb.r.out);
  const meshR = ((inObj.meshes as Record<string, Record<string, unknown>> | undefined)?.hair_back?.r ?? null) as number | null;
  const meshText = meshR === null ? null : withValueAt(inputText, ['meshes', 'hair_back', 'r'], meshR + 1);
  const meshAt = join(dir, 'dr-hand-mesh-input.json');
  writeFileSync(meshAt, meshText ?? '{}');
  const hm = write(meshAt, 'hand-mesh', ['--from', gen1At]);
  const hml = failLines(hm.r.out);
  say(
    'CL221_A_HAND_EDIT_TO_A_DROPPED_TAGS_BONE_OR_MESH_IS_STILL_REFUSED_BY_NAME',
    boneText !== null &&
      hb.r.status === 1 &&
      hbl.length === 1 &&
      hbl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "hairback_r0_" — `) &&
      tip !== null &&
      hbl[0].includes(`tip [${tip[0] + 3},${tip[1]}]`) &&
      hb.text === null &&
      !existsSync(join(dir, 'dr-hand-bone', 'proposal.json')) &&
      meshText !== null &&
      meshR !== null &&
      hm.r.status === 1 &&
      hml.length === 1 &&
      hml[0].startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.meshes.hair_back — ') &&
      hml[0].includes(`it holds r ${meshR + 1} where the previous recipe's draft writes r ${meshR}`) &&
      hm.text === null &&
      !existsSync(join(dir, 'dr-hand-mesh', 'proposal.json')),
    `hairback_r0_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] + 3},${tip[1]}]`}: exit ${hb.r.status}, ${hbl.join(' | ').slice(0, 220) || 'no FAIL line'}; meshes.hair_back r ${meshR} -> ${meshR === null ? 'none' : meshR + 1}: exit ${hm.r.status}, ${hml.join(' | ').slice(0, 260) || 'no FAIL line'}; configs ${hb.text === null && hm.text === null ? 'not written' : 'WRITTEN'}`,
    "issue #630 bar: the dropped tag's entries go back to the plain draft only where they are the previous recipe's draft untouched; a hand edit to one is refused by the entry and the field, not dropped",
  );

  // CL222: the mutant, the writer before #630 — the dropped tag's plain entries never come back.
  const g1Draft = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const mutantEdits = clothConfigEdits(propose(P, undefined, null, DEFAULT_GRID_RULE, kept, true, { noBust: 'historical fixture: no bust landmarks recorded' }), propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }), inObj, false, g1Draft, true);
  const mutantObj = JSON.parse(writtenClothConfig(inputAt, inputText, mutantEdits)) as Record<string, unknown>;
  const mE = wcEntries(mutantObj);
  const missingPlain = ['/bones/{hairback_r}', '/bones/{hairback_l}', '/motion/tracks/{hairback_r}', '/motion/tracks/{hairback_l}'].filter((q) => plainE.has(q) && !mE.has(q));
  const staleMesh = mE.get('/meshes/{hair_back}') === all.get('/meshes/{hair_back}') && all.get('/meshes/{hair_back}') !== plainE.get('/meshes/{hair_back}');
  say(
    'CL222_THE_WRITER_BEFORE_630_LEAVES_THE_DROPPED_TAGS_PLAIN_CHAINS_OUT_AND_ITS_OLD_MESH_IN',
    missingPlain.length === 4 && staleMesh,
    `keepDropped: ${missingPlain.length} of 4 plain entries of the dropped tag missing (${missingPlain.join(' ')}); meshes.hair_back ${staleMesh ? "the previous recipe's, not the plain draft's" : 'NOT stale'}`,
    "issue #630 mutant: a gate nobody has seen fail is not a gate; the writer before #630, kept as a test-only parameter, writes what step 0 measured — the old mesh kept, the plain chains missing — with no refusal",
  );

  // CL223: --from naming a config whose recipe is the current one changes no byte of this input's write.
  const self = write(inputAt, 'self', ['--from', inputAt]);
  const none = write(inputAt, 'none');
  say(
    'CL223_ON_A_DROPPED_RECIPES_INPUT_A_FROM_WHOSE_RECIPE_IS_THE_CURRENT_ONE_WRITES_THE_BYTES_WRITTEN_WITHOUT_IT',
    self.r.status === 0 && none.r.status === 0 && self.text !== null && self.text === none.text && /, 0 entries returned to the plain draft/.test(self.r.out),
    `--from the input itself: exit ${self.r.status}; without --from: exit ${none.r.status}; ${self.text !== null && self.text === none.text ? 'byte-identical' : 'DIFFER'} (${self.text?.length ?? 0} B); ${/, 0 entries returned to the plain draft/.test(self.r.out) ? '0 entries returned' : 'a nonzero or missing returned count'}`,
    "issue #630: the return to the plain draft is the previous recipe's difference from the current one, so a --from whose recipe is the current one returns nothing and writes what no --from writes",
  );
}

/** The text of the `section` element named `name` in a config's text, or null when the config holds none. */
function wcEntryText(text: string, path: string[], id: (e: Record<string, unknown>) => string, name: string): string | null {
  let arr: unknown = JSON.parse(text);
  for (const k of path) arr = (arr as Record<string, unknown>)[k];
  const i = (arr as Record<string, unknown>[]).findIndex((e) => id(e) === name);
  if (i < 0) return null;
  const sp = jsonValueSpan(text, [...path, i]);
  return text.slice(sp.start, sp.end);
}

/**
 * Issue #552, CL205–CL208: `--write-config` splices `bones`, `constraints` and `motion.tracks` entry by entry. The
 * input is the cloth fixture's plain draft (as CL201's) tuned by hand: a single bone `ribbon` (between the plain
 * back-hair chains `hairback_r` and `hairback_l`) and a chain `tassel_`, a physics constraint on each, an idle
 * track on `ribbon`, and a `bow` part (the cloth fixture's parts and one neckwear block) moved from `regions` to a
 * mesh the recipe does not draft, bound to both, whose author removed a segment from it. CL205 (the bar): the written config differs from the input only at
 * the entries the recipe drafts — the structural diff, by entry name, equals the set the two drafts differ at — the
 * hand-added entries and `meshes.bow` keep their bytes, two runs write the same bytes, and `rig` then `check` on it
 * exit 0. CL206 (the mutant): the #537 writer (`clothConfigEdits`'s `whole`, the selftest's only door to it) drops
 * the hand-added names, and `rig` refuses `CONFIG_NAME_RESOLVES` naming them. CL207: a recipe constraint's
 * `damping` changed by hand in the written config, re-drafted, is `PROPOSE_WRITE_CONFIG_CONFLICT` naming the
 * constraint and the field, exit 1, nothing written. CL208 (order): a bone added by hand between two recipe bones of
 * the written config, and a recipe constraint removed by hand, re-drafted: the bone stays between them, the
 * constraint is inserted back after its drafted neighbour, and nothing else moves.
 */
function runEntrySpliceCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string): void {
  // The cloth fixture and a bow at the neck (a full:neckwear block, 24x12 px), which the plain draft binds to chest as a region.
  const parts = join(dir, 'es-parts');
  const painting = writeProposeFixture(parts, [...CLOTH_PARTS, { name: 'bow', from: 'full:neckwear', x: 108, y: 96, w: 24, h: 12, colour: [180, 40, 60] }], CLOTH_RIG);
  const P = readPartSet(parts);
  const plain = propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const draft = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const handBone = { name: 'ribbon', parent: 'chest', at: [126, 100], tip: [134, 110] };
  const handChain = { chain: 'tassel_', parent: 'chest', points: [[114, 100], [112, 104]], tip: [111, 108] };
  const handCons = [
    { type: 'physics', name: 'ribbon_physics', bone: 'ribbon', rotate: 1, strength: 100, wind: 1, gravity: 4 },
    { type: 'physics', name: 'tassel_0_physics', bone: 'tassel_0', rotate: 1, strength: 100, wind: 1, gravity: 4 },
  ];
  const headTrack = plain.motion.tracks.find((t) => 'bone' in t && t.bone === 'head');
  const handTrack = { bone: 'ribbon', prop: 'rotate', amp: 3, period: headTrack === undefined ? 0 : headTrack.period, phase: 0.2 };
  const at = plain.bones.findIndex((b) => 'chain' in b && b.chain === 'hairback_l');
  const bones: unknown[] = [...plain.bones.slice(0, at), handBone, ...plain.bones.slice(at), handChain];
  // The bow's mesh as its author left it: bound to the hand-added bones, a neck segment removed by hand.
  const bowMesh = { grid: 4, r: 2, segments: [['chest', [120, 134], [120, 100]], 'ribbon', 'tassel_'] };
  const regions = Object.fromEntries(Object.entries(plain.regions).filter(([k]) => k !== 'bow'));
  const input = join(dir, 'es-config.json');
  const inputText = `${JSON.stringify({ key: 'fixture', cloth: clothRecipe(), assemble: proposalAssemble(P), bones, meshes: { ...plain.meshes, bow: bowMesh }, regions, motion: { ...plain.motion, tracks: [...plain.motion.tracks, handTrack] }, constraints: handCons, proposed_rig_scale: plain.proposed_rig_scale }, null, 2)}\n`;
  writeFileSync(input, inputText);
  const base = ['propose', '--parts', parts, '--source', painting, '--cloth'];
  const run = (cfg: string, name: string): { r: { status: number; out: string }; at: string; text: string | null } => {
    const out = join(dir, `es-${name}.json`);
    const r = runCli([...base, cfg, '--out', join(dir, `es-${name}`), '--write-config', out, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    return { r, at: out, text: existsSync(out) ? readFileSync(out, 'utf8') : null };
  };
  const one = run(input, 'one');
  const two = run(input, 'two');
  const outText = one.text ?? '{}';
  const inObj = JSON.parse(inputText) as Record<string, unknown>;
  const outObj = JSON.parse(outText) as Record<string, unknown>;
  // What the recipe drafts, by the definition: each named entry the two drafts differ at, and each mesh they differ at.
  const plainObj = JSON.parse(JSON.stringify(plain)) as Record<string, unknown>;
  const draftObj = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
  const owned = new Set([...wcDiffPaths(plainObj, draftObj)].filter((p) => !p.startsWith('/notes')));
  const diff = wcDiffPaths(inObj, outObj);
  const hand: Array<{ path: string[]; name: string }> = [
    { path: ['bones'], name: 'ribbon' },
    { path: ['bones'], name: 'tassel_' },
    { path: ['constraints'], name: 'ribbon_physics' },
    { path: ['constraints'], name: 'tassel_0_physics' },
    { path: ['motion', 'tracks'], name: 'ribbon rotate' },
  ];
  const idOf = (path: string[]): ((e: Record<string, unknown>) => string) => (WC_ARRAYS.find((s) => s.path.join('.') === path.join('.')) ?? WC_ARRAYS[0]).id;
  const handRows = hand.map((h) => {
    const a = wcEntryText(inputText, h.path, idOf(h.path), h.name);
    const b = one.text === null ? null : wcEntryText(outText, h.path, idOf(h.path), h.name);
    return { ...h, ok: a !== null && a === b, text: `${h.path.join('.')}["${h.name}"] ${b === null ? 'MISSING' : a === b ? 'byte-equal' : 'MOVED'}` };
  });
  const span = (text: string, path: string[]): string | null => {
    try {
      const sp = jsonValueSpan(text, path);
      return text.slice(sp.start, sp.end);
    } catch {
      return null;
    }
  };
  const bowKept = span(inputText, ['meshes', 'bow']) !== null && span(inputText, ['meshes', 'bow']) === span(outText, ['meshes', 'bow']);
  const regionsKept = span(inputText, ['regions']) === span(outText, ['regions']);
  const outBones = ((outObj.bones as Record<string, unknown>[] | undefined) ?? []).map((b) => String(b.name ?? b.chain));
  const order = outBones.indexOf('head') < outBones.indexOf('ribbon') && outBones.indexOf('ribbon') === outBones.indexOf('bang_r') - 1;
  const rigDir = join(dir, 'es-rig');
  const rig = one.text === null ? { status: -1, out: '' } : runCli(['rig', '--config', one.at, '--parts', parts, '--out', rigDir]);
  const chk = rig.status !== 0 ? { status: -1, out: '' } : runCli(['check', '--rig', rigDir, '--parts', parts, '--out', join(dir, 'es-check')]);
  const summary = chk.out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no check line';
  const sameSet = diff.length === owned.size && diff.every((p) => owned.has(p));
  say(
    'CL205_PROPOSE_WRITE_CONFIG_SPLICES_BONES_CONSTRAINTS_AND_TRACKS_BY_ENTRY_AND_KEEPS_THE_HAND_ADDED_ONES',
    one.r.status === 0 &&
      two.r.status === 0 &&
      one.text !== null &&
      one.text === two.text &&
      !outText.includes(dir) &&
      sameSet &&
      handRows.every((h) => h.ok) &&
      bowKept &&
      regionsKept &&
      order &&
      rig.status === 0 &&
      chk.status === 0 &&
      summary.startsWith('check: PASS'),
    `propose exit ${one.r.status}/${two.r.status} (two runs ${one.text !== null && one.text === two.text ? 'byte-identical' : 'DIFFER'}, ${outText.length} B from ${inputText.length} B); structural diff ${diff.length} path(s), ${sameSet ? 'equal to' : 'NOT'} the ${owned.size} the two drafts differ at: ${diff.join(' ')}; hand-added: ${handRows.map((h) => h.text).join(', ')}; meshes.bow ${bowKept ? 'byte-equal' : 'MOVED'}, regions ${regionsKept ? 'byte-equal' : 'MOVED'}; ribbon ${order ? 'between head and bang_r' : `at ${outBones.indexOf('ribbon')} of ${outBones.join(' ')}`}; rig exit ${rig.status}, check exit ${chk.status}: "${summary}"`,
    'issue #552 bar: an unchanged recipe re-drafted over a config tuned by hand writes only the entries the recipe drafts (measured as the entries the drafts with and without it differ at), keeps every hand-added entry and a mesh the recipe does not draft byte for byte, and the written config builds and checks green',
  );

  // CL206: the mutant, the #537 writer — bones, constraints and motion.tracks whole.
  const mutantEdits = clothConfigEdits(propose(P, undefined, null, DEFAULT_GRID_RULE, loadClothConfig(input).cloth, true, { noBust: 'historical fixture: no bust landmarks recorded' }), plain, inObj, true);
  const mutantAt = join(dir, 'es-mutant.json');
  writeFileSync(mutantAt, writtenClothConfig(input, inputText, mutantEdits));
  const mutantObj = JSON.parse(readFileSync(mutantAt, 'utf8')) as Record<string, unknown>;
  const missing = hand.filter((h) => wcEntryText(readFileSync(mutantAt, 'utf8'), h.path, idOf(h.path), h.name) === null).map((h) => h.name);
  const mrig = runCli(['rig', '--config', mutantAt, '--parts', parts, '--out', join(dir, 'es-mutant-rig')]);
  const resolves = mrig.out.split('\n').filter((l) => l.includes('FAIL  CONFIG_NAME_RESOLVES: ')).map((l) => l.trim());
  say(
    'CL206_THE_WHOLE_ARRAY_WRITER_DROPS_THE_HAND_ADDED_NAMES_AND_THE_BUILD_REFUSES_THEM_BY_NAME',
    Object.keys(mutantObj).length > 0 &&
      missing.length === hand.length &&
      mrig.status === 1 &&
      resolves.some((l) => l.includes('"ribbon"')) &&
      resolves.some((l) => l.includes('"tassel_"')),
    `whole replacement: ${missing.length} of ${hand.length} hand-added entries missing (${missing.join(', ')}); rig exit ${mrig.status}: ${resolves.join(' | ') || 'no CONFIG_NAME_RESOLVES line'}`,
    'issue #552 mutant: a gate nobody has seen fail is not a gate; the #537 writer, kept as a test-only parameter, loses what the author added and the build names each loss',
  );

  // CL207: a hand edit inside a recipe-owned constraint or track, re-drafted, is a conflict by name; nothing is written,
  // and the refusal names the recovery step (remove the hand-edited entry from config.<section> and run propose --cloth again).
  const physName = 'skirt0a_0_physics';
  const tuned = JSON.parse(outText) as { constraints: Array<Record<string, unknown>>; motion: { tracks: Array<Record<string, unknown>> } };
  const tunedAt = join(dir, 'es-tuned.json');
  const physIndex = tuned.constraints.findIndex((c) => c.name === physName);
  const sp = physIndex < 0 ? null : jsonValueSpan(outText, ['constraints', physIndex]);
  const tunedText = sp === null ? outText : `${outText.slice(0, sp.start)}${outText.slice(sp.start, sp.end).replace('"damping": 0.85', '"damping": 0.6')}${outText.slice(sp.end)}`;
  writeFileSync(tunedAt, tunedText);
  const cf = run(tunedAt, 'conflict');
  const cfLines = cf.r.out.split('\n').filter((l) => l.includes('FAIL  ')).map((l) => l.trim());
  const trackName = 'hairback_r';
  const trackIndex = plain.motion.tracks.findIndex((t) => 'chain' in t && t.chain === trackName);
  const trackSpan = trackIndex < 0 ? null : jsonValueSpan(inputText, ['motion', 'tracks', trackIndex, 'amps', 0]);
  const handTrackText = trackSpan === null ? inputText : `${inputText.slice(0, trackSpan.start)}5${inputText.slice(trackSpan.end)}`;
  const handTrackAt = join(dir, 'es-hand-track.json');
  writeFileSync(handTrackAt, handTrackText);
  const tf = run(handTrackAt, 'track-conflict');
  const tfLines = tf.r.out.split('\n').filter((l) => l.includes('FAIL  ')).map((l) => l.trim());
  const namesRecovery = (line: string, kind: string, name: string, sec: string): boolean =>
    line.includes(`remove the hand-edited ${kind} "${name}" from config.${sec}`) && line.includes('propose --cloth');
  const oldConflictLine = 'FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.motion.tracks[0] "hairback_r" — motion.tracks entry "hairback_r" is the recipe\'s, and it was changed by hand: take the draft by removing the hand edit (or the entry), or leave the recipe out for that part (its config.cloth block)';
  // Removing the hand-edited track as the message says lets propose --cloth write the recipe's draft.
  const recoveredObj = JSON.parse(handTrackText) as { motion: { tracks: Array<Record<string, unknown>> } };
  recoveredObj.motion.tracks = recoveredObj.motion.tracks.filter((t) => t.chain !== trackName);
  const recoveredAt = join(dir, 'es-recovered-input.json');
  writeFileSync(recoveredAt, `${JSON.stringify(recoveredObj, null, 2)}\n`);
  const rec = run(recoveredAt, 'recovered');
  say(
    'CL207_A_HAND_EDIT_TO_A_RECIPE_ENTRY_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
    tunedText !== outText &&
      cf.r.status === 1 &&
      cfLines.length === 1 &&
      cfLines[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.constraints[${physIndex}] "${physName}" — `) &&
      cfLines[0].includes('damping 0.6') &&
      cfLines[0].includes('damping 0.85') &&
      namesRecovery(cfLines[0], 'constraint', physName, 'constraints') &&
      cf.text === null &&
      !existsSync(join(dir, 'es-conflict', 'proposal.json')) &&
      handTrackText !== inputText &&
      tf.r.status === 1 &&
      tfLines.length === 1 &&
      tfLines[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.motion.tracks[${trackIndex}] "${trackName}" — `) &&
      namesRecovery(tfLines[0], 'track', trackName, 'motion.tracks') &&
      !namesRecovery(oldConflictLine, 'track', trackName, 'motion.tracks') &&
      tf.text === null &&
      rec.r.status === 0 &&
      rec.text !== null,
    `damping 0.85 -> 0.6 on ${physName}: exit ${cf.r.status}, ${cfLines.join(' | ') || 'no FAIL line'}; hand-edited track ${trackName}: exit ${tf.r.status}, ${tfLines.join(' | ') || 'no FAIL line'}; after removing track ${trackName} as instructed: exit ${rec.r.status}; planted pre-#753 line -> ${namesRecovery(oldConflictLine, 'track', trackName, 'motion.tracks') ? 'PASSES' : 'fails the bar'}`,
    'issues #552, #753: a re-draft that would drop a hand edit to an entry the recipe owns refuses by the entry and the field before anything is written, and names the recovery step — remove the hand-edited track/bone/constraint from config.<section> and run propose --cloth again',
  );

  // CL208: order — a hand bone between two recipe bones stays there; a recipe constraint removed by hand comes back after its drafted neighbour.
  const gen2 = JSON.parse(outText) as { bones: Array<Record<string, unknown>>; constraints: Array<Record<string, unknown>> };
  const b0 = gen2.bones.findIndex((b) => b.chain === 'skirt0_');
  const c0 = gen2.constraints.findIndex((c) => c.name === physName);
  let g2 = outText;
  if (b0 >= 0 && c0 >= 0) {
    const cs = jsonValueSpan(g2, ['constraints', c0]);
    let cut = cs.start;
    while (g2[cut - 1] !== ',') cut--;
    g2 = `${g2.slice(0, cut - 1)}${g2.slice(cs.end)}`;
    const bs = jsonValueSpan(g2, ['bones', b0]);
    const indent = '    ';
    g2 = `${g2.slice(0, bs.end)},\n${indent}${JSON.stringify({ name: 'ribbon2', parent: 'hip', at: [120, 175] }, null, 2).split('\n').join(`\n${indent}`)}${g2.slice(bs.end)}`;
  }
  const g2At = join(dir, 'es-gen2.json');
  writeFileSync(g2At, g2);
  const re = run(g2At, 're');
  const reObj = re.text === null ? { bones: [] as Array<Record<string, unknown>>, constraints: [] as Array<Record<string, unknown>> } : (JSON.parse(re.text) as { bones: Array<Record<string, unknown>>; constraints: Array<Record<string, unknown>> });
  const reBones = reObj.bones.map((b) => String(b.name ?? b.chain));
  const reCons = reObj.constraints.map((c) => String(c.name));
  const draftCons = (draft.constraints ?? []).map((c) => c.name);
  const neighbour = draftCons[draftCons.indexOf(physName) - 1];
  const reDiff = re.text === null ? ['not written'] : wcDiffPaths(JSON.parse(g2) as unknown, reObj);
  const sameAsFirst = re.text !== null && wcDiffPaths(outObj, reObj).join(' ') === '/bones/{ribbon2}';
  say(
    'CL208_A_HAND_BONE_BETWEEN_RECIPE_BONES_KEEPS_ITS_PLACE_AND_A_REMOVED_RECIPE_ENTRY_RETURNS_BESIDE_ITS_DRAFTED_NEIGHBOUR',
    g2 !== outText &&
      re.r.status === 0 &&
      reBones[reBones.indexOf('ribbon2') - 1] === 'skirt0_' &&
      reBones[reBones.indexOf('ribbon2') + 1] === 'skirt0a_' &&
      reCons[reCons.indexOf(physName) - 1] === neighbour &&
      reDiff.join(' ') === `/constraints/{${physName}}` &&
      sameAsFirst &&
      re.r.out.includes(`constraints["${physName}"] inserted spliced in from the draft`),
    `exit ${re.r.status}; ribbon2 between ${reBones[reBones.indexOf('ribbon2') - 1]} and ${reBones[reBones.indexOf('ribbon2') + 1]}; ${physName} after ${reCons[reCons.indexOf(physName) - 1]} (drafted neighbour ${neighbour}); diff from its input: ${reDiff.join(' ')}; from the first write: ${re.text === null ? 'none' : wcDiffPaths(outObj, reObj).join(' ')}`,
    'issue #552: a kept entry keeps its place among the recipe\'s, and an owned entry the input lacks is inserted after the entry that precedes it in the draft',
  );
}

export { cliCaseGroups, runCliSuite };
