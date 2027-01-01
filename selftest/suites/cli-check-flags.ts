import { type counter } from '../support.ts';
import { CHECK_FLAGS_IN_BUILD, type CheckFlagInBuild } from '../../src/build.ts';
import { runCli } from '../../selftest.ts';

export function runCheckFlagCliCases(say: ReturnType<typeof counter>['say']): void {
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
}
