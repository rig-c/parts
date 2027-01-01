import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSEMBLE_STAGE_FLAG,
  CORPUS_FLAG,
  MERGE_FLAG,
  ONLY_FLAG,
  RECORD_FLAG,
  ROOT,
  RUN_FLAGS,
  RunTally,
  SELFTEST_USAGE_EXIT,
  SHARDS,
  SHARD_FLAG,
  SUMMARY_JSON_FLAG,
  TALLY_SUITE,
  VERDICT_GUTTER,
  buildSummaryJson,
  gutterWord,
  isSectionHeader,
  partialVerdict,
  printGreenSummary,
  readRunArgs,
  temp,
  type SelftestSummaryJson,
} from '../../selftest.ts';
import type { counter } from '../support.ts';
import { checkSummaryAgreement } from './run-tally-summary.ts';

/** What a child run of the selftest left: its exit, and everything it printed. */
interface ChildRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

function child(args: readonly string[], timeout: number): ChildRun {
  const c = spawnSync(process.execPath, [join(ROOT, 'selftest.ts'), ...args], { encoding: 'utf8', maxBuffer: 1 << 26, timeout, killSignal: 'SIGKILL' });
  return { status: c.status, stdout: c.stdout ?? '', stderr: c.stderr ?? '' };
}

/** Where a child run is not a refusal of its command line (issue #500): it exits with the expected code, names `want` on stderr, and opens no section. Empty is a refusal. */
function refusalFaults(run: ChildRun, want: string, exitCode = SELFTEST_USAGE_EXIT): string[] {
  const faults: string[] = [];
  if (run.status !== exitCode) faults.push(`exited ${run.status ?? 'on a signal'}, not ${exitCode}`);
  if (!run.stderr.includes(want)) faults.push(`did not print ${JSON.stringify(want)} on stderr`);
  const opened = `${run.stdout}\n${run.stderr}`.split('\n').filter(isSectionHeader).length;
  if (opened > 0) faults.push(`opened ${opened} suite section(s), so suites started`);
  return faults;
}

/**
 * Where a child run with `--only` is not a partial run of the suites `ran` among `suites` (issue #500): it exits 2, opens
 * one section per suite, prints a case for what it ran and the SKIP line for every other, and ends on the PARTIAL line
 * without the summary. Empty is agreement.
 */
function partialFaults(run: ChildRun, ran: readonly string[], suites: readonly string[]): string[] {
  const faults: string[] = [];
  const lines = run.stdout.split('\n');
  if (run.status !== 2) faults.push(`exited ${run.status ?? 'on a signal'}, not 2`);
  const opened = lines.filter(isSectionHeader).length;
  if (opened !== suites.length) faults.push(`opened ${opened} section(s) for ${suites.length} suite(s)`);
  const unskipped = suites.filter((k) => !ran.includes(k) && !lines.includes(`  SKIP  ${k}: not run — ${ONLY_FLAG}`));
  if (unskipped.length > 0) faults.push(`printed no SKIP line for ${unskipped.length} suite(s) it did not name (${unskipped.slice(0, 3).join(', ')}${unskipped.length > 3 ? ', …' : ''})`);
  const skippedNamed = ran.filter((k) => lines.includes(`  SKIP  ${k}: not run — ${ONLY_FLAG}`));
  if (skippedNamed.length > 0) faults.push(`skipped the suite(s) it named: ${skippedNamed.join(', ')}`);
  if (!lines.some((l) => VERDICT_GUTTER.includes(gutterWord(l) ?? ''))) faults.push('printed no case line, so nothing it named ran');
  const last = lines.filter((l) => l.trim() !== '').at(-1) ?? '';
  if (!last.startsWith('rig-parts selftest: PARTIAL run')) faults.push(`ended on ${JSON.stringify(last.slice(0, 80))}, not the PARTIAL line`);
  if (lines.some((l) => l.startsWith('rig-parts selftest: green'))) faults.push('printed the summary of a whole run');
  return faults;
}

export function runArgumentControls(keys: string[], named: string, say: ReturnType<typeof counter>['say']): void {
  // Issue #500: the parent read the flags it knew and ignored every other word, so `--suite assemble` and `--only tree`
  // each ran every suite. Each command line below is run in a child process, which must refuse it by name and exit EX_USAGE
  // before a single section opens; the judges are held to forged runs of the old behaviour, which they must refuse.
  const stageRefusals = [
    [ASSEMBLE_STAGE_FLAG],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE99', '--result', 'unused.json'],
    [ASSEMBLE_STAGE_FLAG, 'no-such-example', 'AE01', '--result', 'unused.json'],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result'],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', 'unused.json', '--result', 'again.json'],
  ].map((args) => refusalFaults(child(args, 30_000), 'ASSEMBLE_STAGE_SELECTOR:', 2));
  const refusedLines: Array<[readonly string[], string]> = [
    [['--unknown-flag'], '"--unknown-flag" is no flag of this run'],
    [['stray'], '"stray" follows no flag; this run takes no positional argument'],
    ...RUN_FLAGS.flatMap(([flag]): Array<[readonly string[], string]> => [
      [[flag], `${flag} needs a value`],
      [[flag, ''], `${flag} needs a value`],
      [[flag, ONLY_FLAG, 'png'], `${flag} needs a value`],
      [[flag, 'one', flag, 'two'], `${flag} was given twice`],
    ]),
    [[ONLY_FLAG, 'png', MERGE_FLAG, 'unused'], `${ONLY_FLAG} and ${SHARD_FLAG} or ${MERGE_FLAG}`],
    [[SHARD_FLAG, 'no-such-shard', RECORD_FLAG, 'unused.json'], 'is no shard; the shards are '],
    [[SHARD_FLAG, '1'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[MERGE_FLAG, 'unused', SHARD_FLAG, '1', RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[MERGE_FLAG, 'unused', RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [['--pre', '--unknown-flag'], '"--unknown-flag" is no flag of this run'],
    [['--pre', ONLY_FLAG, 'no-such-suite'], '"no-such-suite", which is no suite of this run; the suites are '],
    [['--pre', ONLY_FLAG, [...keys, TALLY_SUITE].join(',')], 'selftest:pre cannot select the full tree; its full verdict belongs to PR CI'],
    ...[ONLY_FLAG, SUMMARY_JSON_FLAG].flatMap((flag): Array<[readonly string[], string]> => [
      [['--pre', flag], `${flag} needs a value`],
      [['--pre', flag, ''], `${flag} needs a value`],
      [['--pre', flag, 'one', flag, 'two'], `${flag} was given twice`],
    ]),
    [[ONLY_FLAG, 'png,,tree'], 'holds an empty name between its commas'],
    [[ONLY_FLAG, 'png,png'], 'names the suite "png" twice'],
    [['--suite', 'assemble'], '"--suite" is no flag of this run'],
    [[ONLY_FLAG, 'no-such-suite'], '"no-such-suite", which is no suite of this run; the suites are '],
    [[ONLY_FLAG, 'png', SHARD_FLAG, SHARDS[0][0], RECORD_FLAG, 'unused.json'], `${ONLY_FLAG} and ${SHARD_FLAG} or ${MERGE_FLAG} each choose which suites run`],
  ];
  const refusedRuns = refusedLines.map(([args, want]) => [args, want, refusalFaults(child(args, 30_000), want)] as const);
  const pure = readRunArgs(['--suite', 'assemble'], RUN_FLAGS);
  const pureWhole = readRunArgs([CORPUS_FLAG, 'c', ONLY_FLAG, 'png'], RUN_FLAGS);
  const pureTwice = readRunArgs([ONLY_FLAG, 'png', ONLY_FLAG, 'tree'], RUN_FLAGS);
  // The mutant that drops the refusal: the old parent, which ran every suite and printed green.
  const oldWhole: ChildRun = { status: 0, stdout: '\n── png ──\n  PASS  PN01\n\nrig-parts selftest: green — 1 control(s) over 1 suite(s)\n', stderr: '' };
  const oldRefused = refusalFaults(oldWhole, refusedLines[0][1]);
  const oldUsageCode = refusalFaults({ status: 2, stdout: '', stderr: refusedLines[0][1] }, refusedLines[0][1]);
  say(
    'RT12_AN_UNKNOWN_FLAG_A_STRAY_WORD_AND_AN_UNKNOWN_SUITE_ARE_REFUSED_BY_NAME_BEFORE_ANY_SUITE_STARTS',
    stageRefusals.every((f) => f.length === 0) &&
    refusedRuns.every(([, , f]) => f.length === 0) &&
      Array.isArray(pure) &&
      pure.length === 2 &&
      pure[0].includes('"--suite"') &&
      pure[1].includes('"assemble" follows no flag') &&
      !Array.isArray(pureWhole) &&
      pureWhole.get(ONLY_FLAG) === 'png' &&
      Array.isArray(pureTwice) &&
      pureTwice.some((r) => r.includes('given twice')) &&
      oldRefused.length > 0 && oldUsageCode.some(fault => fault.includes(`not ${SELFTEST_USAGE_EXIT}`)),
    `${refusedRuns.map(([args, , f]) => `${args.join(' ')} -> ${f.length === 0 ? `exit ${SELFTEST_USAGE_EXIT}, named, no section opened` : f.join('; ')}`).join('; ')}; read: --suite assemble -> ${Array.isArray(pure) ? pure.join(' | ') : 'ACCEPTED'}; --only twice -> ${Array.isArray(pureTwice) ? pureTwice.join(' | ') : 'ACCEPTED'}; the old parent (every suite run, exit 0) -> ${oldRefused.join('; ') || 'NOT refused'}; former exit 2 -> ${oldUsageCode.join('; ')}${stageRefusals.every((f) => f.length === 0) ? '' : '; stage selectors: ' + stageRefusals.flat().join('; ')}`,
    'issue #500: a word the run does not read is a word the caller meant, and ignoring it ran the whole suite for every request of one — so it is refused by name, before a worker starts, rather than guessed at',
  );

  // Issue #500: `--only` is a PARTIAL run — the named suites run as they would in the whole run, every other suite opens
  // its section and prints one SKIP, and the run ends without the summary, on a line saying it was partial, exiting 2.
  const partialRun = child([ONLY_FLAG, named], 120_000);
  const partialAt = partialFaults(partialRun, [named], [...keys, TALLY_SUITE]);
  const oldPartial = partialFaults({ ...oldWhole, stdout: [...keys, TALLY_SUITE].map((k) => `\n── ${k} ──\n  PASS  ${k}01`).join('\n') + `\n\nrig-parts selftest: green — ${keys.length + 1} control(s)\n` }, [named], [...keys, TALLY_SUITE]);
  const verdictGreen = partialVerdict([named], ['tree'], 3, 0);
  const verdictRed = partialVerdict([named], ['tree'], 3, 1);
  const verdictWhole = partialVerdict([...keys, TALLY_SUITE], [], 3, 0);
  say(
    'RT13_ONLY_RUNS_THE_NAMED_SUITE_SKIPS_EVERY_OTHER_BY_NAME_AND_EXITS_2_WHEN_GREEN_WITHOUT_THE_SUMMARY',
    partialAt.length === 0 &&
      oldPartial.length > 0 &&
      verdictGreen?.code === 2 &&
      verdictGreen.err === null &&
      verdictRed?.code === 1 &&
      verdictRed.err === 'rig-parts selftest: 1 control(s) failed' &&
      verdictRed.out.includes('PARTIAL') &&
      verdictWhole === null,
    `${ONLY_FLAG} ${named} in a child process -> exit ${partialRun.status ?? 'on a signal'}, ${partialAt.length === 0 ? `every other suite skipped by name, the PARTIAL line last, no summary` : partialAt.join('; ')}; the old parent (every suite run, the summary, exit 0) -> ${oldPartial.join('; ') || 'NOT refused'}; a red partial -> exit ${verdictRed?.code ?? 'none'}; ${ONLY_FLAG} naming every suite -> ${verdictWhole === null ? 'the whole run' : 'PARTIAL'}`,
    'issue #500: a partial green is a true statement about the suites it named and none about the tree, so it must never end the way the whole run ends — and a red found in part is still a red',
  );
}

export function runSummaryControls(live: RunTally, keys: string[], named: string, say: ReturnType<typeof counter>['say']): void {
  // RT15–RT17 — issue #725: `--summary-json <file>` writes a machine-readable summary derived from the same RunTally
  // that prints the console summary, with per-suite counts, skips, holes, partial flag and exit code.
  const allSuiteKeys = [...keys, TALLY_SUITE];
  const buildSyntheticFullTally = (withHoles: boolean): RunTally => {
    const t = new RunTally();
    for (let i = 0; i < allSuiteKeys.length; i++) {
      const k = allSuiteKeys[i];
      const liveBlock = live.blocks.find((b) => b.key === k);
      if (withHoles && k === 'corpus') {
        t.of(k, () => {
          t.observe(
            `── ${k} ──\n` +
              '  SKIP  no --corpus <dir>, no RIG_PARTS_CORPUS (or SPINE_PARTS_CORPUS) and no fetched examples/*/inputs\n' +
              '          ⚠️ This is a HOLE in this run, not a pass — no real layer set was read.',
          );
          return null;
        });
        continue;
      }
      const count = liveBlock !== undefined && liveBlock.ran && liveBlock.controls > 0 ? liveBlock.controls : 2;
      t.of(k, () => {
        t.observe(`── ${k} ──`);
        if (withHoles && k === 'cli') {
          t.observe(
            '  SKIP  CL213: no fetched examples/wind/inputs (painting.png + layers/{full,head}), so --write-config --from was not measured on the public example\n' +
              '          ⚠️ This is a HOLE in this run, not a pass — run `bun run fetch-examples` to measure issue #571 on the wind example.',
          );
        }
        for (let c = 1; c <= count; c++) t.observe(`  PASS  S${i}C${c}_OK`);
        return 0;
      });
    }
    return t;
  };
  const fullGreenTally = buildSyntheticFullTally(false);
  const greenPrinted: string[] = [];
  printGreenSummary(fullGreenTally, (l) => greenPrinted.push(l));
  const greenDoc = buildSummaryJson(fullGreenTally, null, [], 0);
  const greenAgree = checkSummaryAgreement(greenDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);

  const holeTally = buildSyntheticFullTally(true);
  const holePrinted: string[] = [];
  printGreenSummary(holeTally, (l) => holePrinted.push(l));
  const holeDoc = buildSummaryJson(holeTally, null, [], 0);
  const holeAgree = checkSummaryAgreement(holeDoc, holeTally, holePrinted.join('\n'), '', 0);

  const summaryDir = temp('summary-json');
  const partialJsonPath = join(summaryDir, 'partial-summary.json');
  let partialJsonRun: ChildRun = { status: null, stdout: '', stderr: '' };
  let partialDoc: SelftestSummaryJson | null = null;
  let partialJsonAgree: string[] = ['partial summary JSON was not written'];
  let shardSummaryRefusal: string[] = ['shard summary refusal did not run'];
  try {
    partialJsonRun = child([ONLY_FLAG, named, SUMMARY_JSON_FLAG, partialJsonPath], 120_000);
    if (existsSync(partialJsonPath)) {
      partialDoc = JSON.parse(readFileSync(partialJsonPath, 'utf8')) as SelftestSummaryJson;
      partialJsonAgree = checkSummaryAgreement(partialDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
    }
    shardSummaryRefusal = refusalFaults(
      child([SUMMARY_JSON_FLAG, join(summaryDir, 'unused.json'), SHARD_FLAG, SHARDS[0][0], RECORD_FLAG, join(summaryDir, 'rec.json')], 30_000),
      `${SUMMARY_JSON_FLAG} and ${SHARD_FLAG}`,
    );
  } finally {
    rmSync(summaryDir, { recursive: true, force: true });
  }
  const partialJsonAt = partialFaults(partialJsonRun, [named], allSuiteKeys);
  say(
    'RT15_SUMMARY_JSON_AGREES_WITH_PRINTED_SUMMARY_ON_FULL_HOLE_AND_PARTIAL_RUNS',
    greenAgree.length === 0 &&
      greenDoc.exit === 0 &&
      !greenDoc.partial &&
      greenDoc.totals.holes === 0 &&
      greenDoc.totals.controls === fullGreenTally.total &&
      holeAgree.length === 0 &&
      holeDoc.totals.holes === 2 &&
      holeDoc.holes.map((h) => `${h.suite}:${h.name}`).join(',') === 'cli:CL213,corpus:corpus' &&
      holeDoc.suites.find((s) => s.suite === 'corpus')?.status === 'hole' &&
      holeDoc.suites.find((s) => s.suite === 'cli')?.status === 'pass' &&
      partialJsonAt.length === 0 &&
      partialJsonAgree.length === 0 &&
      partialDoc !== null &&
      partialDoc.exit === 2 &&
      partialDoc.partial &&
      partialDoc.only?.join(',') === named &&
      partialDoc.totals.holes === 0 &&
      partialDoc.totals.skipped_suites === allSuiteKeys.length - 1,
    `full green (${greenDoc.totals.controls} controls over ${greenDoc.totals.ran} suites): ${greenAgree.join('; ') || 'agrees with printed summary'}; ` +
      `run with HOLEs (cli:CL213 + corpus): ${holeAgree.join('; ') || `agrees, holes=[${holeDoc.holes.map((h) => `${h.suite}:${h.name}`).join(', ')}]`}; ` +
      `partial ${ONLY_FLAG} ${named} ${SUMMARY_JSON_FLAG}: exit ${partialDoc?.exit ?? 'none'}, partial=${String(partialDoc?.partial)}, ${partialJsonAgree.join('; ') || 'agrees with PARTIAL line'}`,
    'issue #725: the JSON summary is derived from the same RunTally that prints the console summary, and must agree with it on a full green run, a run with suite-level and case-level HOLEs, and a partial --only run (exit 2)',
  );

  const blinkTally = new RunTally();
  blinkTally.of('rig', () => {
    blinkTally.observe(
      '── rig ──\n' +
        '  PASS  RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK\n' +
        '          face axes: BLINK_NO_HOLE: PASS; HOLE and SKIP in detail text\n' +
        '  PASS  SO21_ZERO_SETUP_BANDS_REMAIN_NAMED_SKIPS_AND_MEASURED_FAILURE_WINS\n' +
        '          detail quoting SKIP  A15_IDLE_NO_MESH_BONE_KEYS and HOLE text',
    );
    return 0;
  });
  const blinkDoc = buildSummaryJson(blinkTally, null, [], 0);
  const blinkAgree = checkSummaryAgreement(blinkDoc, blinkTally, '', '', 0);
  say(
    'RT16_CHECK_NAMES_WITH_HOLE_OR_SKIP_DO_NOT_CHANGE_SKIP_OR_HOLE_COUNTS',
    blinkAgree.length === 0 &&
      blinkDoc.totals.controls === 2 &&
      blinkDoc.totals.passed === 2 &&
      blinkDoc.totals.failed === 0 &&
      blinkDoc.totals.skipped === 0 &&
      blinkDoc.totals.holes === 0 &&
      blinkDoc.skips.length === 0 &&
      blinkDoc.holes.length === 0,
    `controls=${blinkDoc.totals.controls}, passed=${blinkDoc.totals.passed}, skipped=${blinkDoc.totals.skipped}, holes=${blinkDoc.totals.holes} (${blinkAgree.join('; ') || 'no fault'})`,
    'issue #725: a loose regex over logs captured RG82_BLINK_NO_HOLE as a HOLE; RunTally counts only 2-space gutter words, so PASS/FAIL case names and 10-space detail lines containing HOLE or SKIP never increment skipped or holes',
  );

  const plantSuiteDoc: SelftestSummaryJson = {
    ...greenDoc,
    suites: greenDoc.suites.map((s) => (s.suite === 'png' ? { ...s, controls: s.controls + 1, passed: s.passed + 1 } : s)),
  };
  const plantSuiteFaults = checkSummaryAgreement(plantSuiteDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantTotalsDoc: SelftestSummaryJson = {
    ...greenDoc,
    totals: { ...greenDoc.totals, controls: greenDoc.totals.controls + 1, failed: 1 },
  };
  const plantTotalsFaults = checkSummaryAgreement(plantTotalsDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantMissingHoleDoc: SelftestSummaryJson = {
    ...holeDoc,
    totals: { ...holeDoc.totals, holes: 0 },
    holes: [],
  };
  const plantMissingHoleFaults = checkSummaryAgreement(plantMissingHoleDoc, holeTally, holePrinted.join('\n'), '', 0);
  const plantForgedBlinkHoleDoc: SelftestSummaryJson = {
    ...blinkDoc,
    totals: { ...blinkDoc.totals, holes: 1 },
    holes: [{ suite: 'rig', name: 'RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK', reason: 'BLINK_NO_HOLE: PASS' }],
  };
  const plantForgedBlinkHoleFaults = checkSummaryAgreement(plantForgedBlinkHoleDoc, blinkTally, '', '', 0);
  const plantPartialExitDoc: SelftestSummaryJson | null =
    partialDoc === null ? null : { ...partialDoc, exit: 0, partial: false, only: null };
  const plantPartialExitFaults =
    plantPartialExitDoc === null ? [] : checkSummaryAgreement(plantPartialExitDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
  const flagNoVal = readRunArgs([SUMMARY_JSON_FLAG], RUN_FLAGS);
  const flagEmptyVal = readRunArgs([SUMMARY_JSON_FLAG, ''], RUN_FLAGS);
  const flagTwice = readRunArgs([SUMMARY_JSON_FLAG, 'a.json', SUMMARY_JSON_FLAG, 'b.json'], RUN_FLAGS);
  say(
    'RT17_SUMMARY_JSON_DISAGREEMENT_AND_BAD_FLAGS_ARE_REFUSED',
    plantSuiteFaults.some((f) => f.includes('suite "png"')) &&
      plantSuiteFaults.some((f) => f.includes('codec')) &&
      plantTotalsFaults.some((f) => f.includes('totals.controls=')) &&
      plantTotalsFaults.some((f) => f.includes('totals.failed=1')) &&
      plantMissingHoleFaults.some((f) => f.includes('missing 2 hole(s) recorded by the tally: cli:CL213, corpus:corpus')) &&
      plantMissingHoleFaults.some((f) => f.includes('printed HOLE line names "corpus"')) &&
      plantForgedBlinkHoleFaults.some((f) => f.includes('unexpected hole(s) not in the tally: rig:RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK')) &&
      plantPartialExitFaults.some((f) => f.includes('exit=0 disagrees with process exit 2')) &&
      plantPartialExitFaults.some((f) => f.includes('printed PARTIAL line was emitted, but summary JSON has partial=false')) &&
      Array.isArray(flagNoVal) &&
      flagNoVal.includes(`${SUMMARY_JSON_FLAG} needs a value`) &&
      Array.isArray(flagEmptyVal) &&
      flagEmptyVal.includes(`${SUMMARY_JSON_FLAG} needs a value`) &&
      Array.isArray(flagTwice) &&
      flagTwice.includes(`${SUMMARY_JSON_FLAG} was given twice`) &&
      shardSummaryRefusal.length === 0,
    `suite count plant -> ${plantSuiteFaults.join(' | ') || 'NOT refused'}; ` +
      `totals plant -> ${plantTotalsFaults.join(' | ') || 'NOT refused'}; ` +
      `missing hole plant -> ${plantMissingHoleFaults.join(' | ') || 'NOT refused'}; ` +
      `forged BLINK_NO_HOLE plant -> ${plantForgedBlinkHoleFaults.join(' | ') || 'NOT refused'}; ` +
      `partial exit/flag plant -> ${plantPartialExitFaults.join(' | ') || 'NOT refused'}; ` +
      `flags: no value -> ${Array.isArray(flagNoVal) ? flagNoVal.join(', ') : 'ACCEPTED'}, empty -> ${Array.isArray(flagEmptyVal) ? flagEmptyVal.join(', ') : 'ACCEPTED'}, twice -> ${Array.isArray(flagTwice) ? flagTwice.join(', ') : 'ACCEPTED'}, with --shard -> ${shardSummaryRefusal.length === 0 ? `exit ${SELFTEST_USAGE_EXIT}, named, no section opened` : shardSummaryRefusal.join(', ')}`,
    'issue #725: a gate nobody has seen fail is not a gate — planted per-suite count drift, total/failure drift, dropped HOLEs, a forged BLINK_NO_HOLE entry, a partial run claiming exit 0/partial=false, and invalid --summary-json flags are each refused by name',
  );
}
