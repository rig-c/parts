import { runDiffComponentCliChecks } from '../../tools/check_diffcomponents.ts';
import { runDiffDraftCliChecks } from '../../tools/check_diffdrafts.ts';
import { runExternalReceiptChecks } from '../../tools/check_external_receipt.ts';
import { counter, section } from '../support.ts';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, caseGroupsOf, cliSurface, runCli, splitPart, temp } from '../../selftest.ts';
import { runSurfaceCliCases } from './cli-surface.ts';
import { runCheckFlagCliCases } from './cli-check-flags.ts';
import { runGuideCliCases } from './cli-guide.ts';
import { runArtistCliCases } from './cli-artist.ts';
import { runClothCliCases } from './cli-cloth.ts';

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
  return [
    ['receipts', (say) => {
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
    }],
    ['surface', (say) => runSurfaceCliCases(say)],
    ...CL26_COMMAND_SETS.map(([letter]): CliCaseGroup => [`usage-${letter.toLowerCase()}`, (say) => runUsageDriftLine(say, letter)]),
    ['check-flags', (say) => runCheckFlagCliCases(say)],
    ['guide', (say) => runGuideCliCases(say)],
    ['artist', (say) => runArtistCliCases(say)],
    ['cloth', (say) => runClothCliCases(say)],
  ];
}

function runCliSuite(): number {
  if (splitPart('cli').head) section('cli: the command surface');
  const { say, bad } = counter();
  for (const [, run] of caseGroupsOf('cli', cliCaseGroups())) run(say);
  return bad();
}

export { cliCaseGroups, runCliSuite };
