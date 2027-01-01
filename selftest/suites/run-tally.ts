import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { sourceCaseNames } from '../../scripts/selftest_prefixes.ts';
import {
  ASSEMBLE_STAGES,
  ASSEMBLE_STAGE_FLAG,
  PRINTED_LINE_LIMIT,
  RunTally,
  STARTED_FIRST,
  SUITES,
  casePrefix,
  casePrefixFaults,
  dispatchOrder,
  finishSelftestPeak,
  longLineFaults,
  preRunExit,
  readAssembleStageArgs,
  replayAssembleStage,
  replayWorker,
  selftestPeakVerdict,
  suiteSetFaults,
  tallyFaults,
  temp,
  workerRunOf,
  type SelftestSummaryJson,
  type SuiteBlock,
  type WorkerRun,
} from '../../selftest.ts';
import { counter, section, threw } from '../support.ts';
import { runShardControls } from './run-tally-shards.ts';
import {
  runPeakControls,
  runUnitMeasurementControls,
  runValidationProducerControls,
} from './run-tally-measurement.ts';
import { checkSummaryAgreement } from './run-tally-summary.ts';
import { runArgumentControls, runSummaryControls } from './run-tally-cli.ts';

/** Planted stage records exercise the same reader as real ordinary children. */
function assembleStageControlFaults(): string[] {
  const faults: string[] = [];
  if (ASSEMBLE_STAGES.join(',') !== 'AE01,AE02,AE03,AE04') faults.push('stage sequence missing, duplicated or out of order');
  const known = ['demo'];
  const args = [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', 'stage.json'];
  const parsed = readAssembleStageArgs(args, known);
  if (typeof parsed === 'string' || parsed.example !== 'demo' || parsed.stage !== 'AE01' || parsed.result !== 'stage.json') faults.push('healthy stage selector refused');
  for (const planted of [[], args.slice(0, 4), [ASSEMBLE_STAGE_FLAG, 'unknown', 'AE01', '--result', 'x'], [ASSEMBLE_STAGE_FLAG, 'demo', 'AE99', '--result', 'x'], [...args, '--result', 'again'], [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', '--result']]) {
    const refusal = readAssembleStageArgs(planted, known);
    if (typeof refusal !== 'string' || !refusal.includes('ASSEMBLE_STAGE_SELECTOR')) faults.push('invalid stage selector accepted: ' + JSON.stringify(planted));
  }
  for (const stage of ASSEMBLE_STAGES) {
    const read = readAssembleStageArgs([ASSEMBLE_STAGE_FLAG, 'demo', stage, '--result', 'stage.json'], known);
    if (typeof read === 'string' || read.stage !== stage) faults.push('known stage selector refused: ' + stage);
  }
  const key = 'assemble-examples@demo/AE01';
  const name = 'AE01_EXAMPLE_ASSEMBLES_GREEN_AND_DETERMINISTIC[demo]';
  const fixture = (over: Partial<WorkerRun>): WorkerRun => ({ key, status: 0, stdout: '  PASS  ' + name + '\n          detail\n          origin: fixture\n', stderr: '', result: JSON.stringify({ key, returned: 0 }), ...over });
  const read = (run: WorkerRun | undefined): { value: number | string; out: string; err: string } => {
    const out: string[] = [], err: string[] = [];
    try { return { value: replayAssembleStage('demo', 'AE01', run, (l) => out.push(l), (s) => err.push(s)), out: out.join('\n'), err: err.join('') }; }
    catch (e) { return { value: (e as Error).message, out: out.join('\n'), err: err.join('') }; }
  };
  const healthy = read(fixture({ stderr: 'fixture stderr\n' }));
  if (healthy.value !== 0 || healthy.out + '\n' !== fixture({}).stdout || healthy.err !== 'fixture stderr\n') faults.push('healthy stage bytes/count changed');
  const red = read(fixture({ stdout: '  FAIL  ' + name + ': planted\n', result: JSON.stringify({ key, returned: 1 }) }));
  if (red.value !== 1 || red.out !== '  FAIL  ' + name + ': planted') faults.push('stage FAIL was hidden or recounted');
  const planted: Array<WorkerRun | undefined> = [undefined, fixture({ status: 1 }), fixture({ result: null }), fixture({ result: '{' }), fixture({ result: 'null' }), fixture({ key: key + '-other' }), fixture({ result: JSON.stringify({ key: 'other', returned: 0 }) }), fixture({ result: JSON.stringify({ key, crash: 'planted crash' }) }), fixture({ result: JSON.stringify({ key, returned: -1 }) }), fixture({ stdout: '' }), fixture({ stdout: fixture({}).stdout + fixture({}).stdout }), fixture({ stdout: '  PASS  AE02_WRONG[demo]\n' }), fixture({ stdout: '  FAIL  ' + name + ': planted\n' }), fixture({ result: JSON.stringify({ key, returned: 1 }) }), fixture({ stdout: '── unexpected ──\n' + fixture({}).stdout }), fixture({ stdout: fixture({}).stdout + '  SKIP  omitted\n' })];
  for (const run of planted) if (!(typeof read(run).value === 'string' && String(read(run).value).includes('ASSEMBLE_STAGE_ACCOUNTING'))) faults.push('invalid stage record accepted');
  return faults;
}

// ---------------------------------------------------------------------------
// the tally's own controls
// ---------------------------------------------------------------------------

function tallyPrefixCase(say: ReturnType<typeof counter>['say']): void {
  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({ key: 'alpha', ran: true, controls: 3, quiet: 0, headers: 1, fails: 0, returned: 0, names: [], skips: [], ...over });
  const gutter = (...words: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  // RT14 — issue #516: one case prefix, one suite. Planted: beta prints IN01 beside alpha's IN01 and IN02 (#378's
  // collision). Clean: alpha prints IF01 and IF02, beta IN01, and a crash line with no number (SUITE_CRASHED[beta])
  // has no prefix. RT05 holds the live tally of every suite run before this one to the same rule.
  const shared = tallyFaults([block({ names: ['IN01_A', 'IN02_B'] }), block({ key: 'beta', controls: 1, names: ['IN01_C'] })], gutter('PASS', 'PASS', 'PASS', 'PASS'), 4);
  const apart = tallyFaults([block({ names: ['IF01_A', 'IF02_B'] }), block({ key: 'beta', controls: 2, names: ['IN01_C', 'SUITE_CRASHED[beta]'] })], gutter('PASS', 'PASS', 'PASS', 'PASS', 'PASS'), 5);
  say(
    'RT14_A_CASE_PREFIX_TWO_SUITES_PRINT_FAULTS_NAMING_BOTH_AND_PREFIXES_EACH_SUITE_OWNS_DO_NOT',
    shared.length === 1 &&
      shared[0] === 'the case prefix "IN" is printed by 2 suites — alpha (first IN01), beta (first IN01); one prefix belongs to one suite, so rename the cases of every suite but one' &&
      apart.length === 0 &&
      casePrefix('PR525_X') === 'PR' &&
      casePrefix('SUITE_CRASHED[x]') === null,
    `planted: ${shared.join('; ') || 'no fault'}; clean: ${apart.length === 0 ? 'no fault' : apart.join('; ')}`,
    'issue #516: #378\'s suite first printed IN01–IN05 beside the inputs suite\'s IN01–IN10, and only a rename after the full run found it; the tally is the one place that reads every suite\'s case lines, so it refuses a prefix two suites print, by name, with no exception kept by hand',
  );

}

export function runPreTallySuite(live: RunTally): number {
  section('run-tally: pre ownership rule, accounting and memory');
  const { say, bad } = counter();
  const faults = tallyFaults(live.blocks, live.gutter, live.total);
  say('RT05_THE_LIVE_TALLY_ACCOUNTS_FOR_EVERY_SUITE_SO_FAR_AND_REFUSES_AN_UNKNOWN_KEY',
    faults.length === 0 && live.blocks.length > 0,
    faults.join('; ') || 'selected pre forms account for their emitted case lines',
    'the same tally checks worker return counts, prefixes, gutter words and per-member floors');
  tallyPrefixCase(say);
  const peak = selftestPeakVerdict([finishSelftestPeak?.() ?? '']);
  if (peak.status === 'skip') console.log(`  SKIP  RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT: ${peak.detail}`);
  else say('RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT', peak.status === 'pass', peak.detail,
    'sampled test family RSS must fit the same six GiB limit; unavailable is never PASS');
  return bad();
}

export function runMeasurementControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  runUnitMeasurementControls(say);
}

export function runTallySuite(live: RunTally, peakLines: (() => readonly string[]) | null = null): number {
  section('run-tally: the floor, planted');
  // What the run had printed when this suite began: this suite's own cases are
  // not in a block until it returns, so the live check reads the run up to here.
  const before = live.total;
  const gutterBefore = new Map(live.gutter);
  const { say, bad } = counter();
  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({ key: 'alpha', ran: true, controls: 3, quiet: 0, headers: 1, fails: 0, returned: 0, names: [], skips: [], ...over });
  const gutter = (...words: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  const healthy = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS'), 3);
  const empty = tallyFaults([block({ controls: 0 }), block({ key: 'beta' })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT01_A_SUITE_THAT_RAN_AND_PRINTED_NO_CASE_FAULTS_WHILE_A_HEALTHY_ONE_DOES_NOT',
    healthy.length === 0 && empty.length === 1 && empty[0].includes('"alpha"'),
    `healthy: ${healthy.length === 0 ? 'no fault' : healthy.join('; ')}; a suite with no cases beside one with three: ${empty.join('; ')}`,
    'the floor is per suite; a floor on the sum is how a suite that went to zero stays hidden behind the others',
  );

  const outside = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS', 'PASS'), 4);
  const unknownWord = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS', 'WARN'), 3);
  const nothing = tallyFaults([block({ ran: false, controls: 0, quiet: 1 })], gutter('SKIP'), 0);
  say(
    'RT02_UNWRAPPED_LINES_AN_UNKNOWN_GUTTER_WORD_AND_AN_EMPTY_SCAN_EACH_FAULT',
    outside.some((f) => f.includes('outside every tallied suite')) && unknownWord.some((f) => f.includes('"WARN"')) && nothing.some((f) => f.includes('matched nothing')),
    `${outside.join('; ')} | ${unknownWord.join('; ')} | ${nothing.join('; ')}`,
    'a scanner that stops matching goes quiet, not red, unless the run refuses what it cannot account for',
  );

  const lying = tallyFaults([block({ fails: 1, returned: 0 })], gutter('PASS', 'PASS', 'FAIL'), 3);
  const claiming = tallyFaults([block({ fails: 0, returned: 2 })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT03_A_RETURNED_COUNT_THAT_DISAGREES_WITH_THE_FAIL_LINES_FAULTS_BOTH_WAYS',
    lying.length === 1 && lying[0].includes('printed 1 FAIL') && claiming.length === 1 && claiming[0].includes('handed back 2'),
    `${lying[0] ?? 'no fault'} | ${claiming[0] ?? 'no fault'}`,
    'below the lines is the dangerous direction — a FAIL printed and a green exit',
  );

  const skipped = tallyFaults([block({}), block({ key: 'beta', ran: false, controls: 0, quiet: 1 })], gutter('PASS', 'PASS', 'PASS', 'SKIP'), 3);
  const blank = tallyFaults([block({}), block({ key: 'beta', ran: false, controls: 0, headers: 0 })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT04_A_SKIPPED_SUITE_THAT_SAYS_SO_IS_NOT_A_FAULT_AND_ONE_THAT_LEAVES_A_BLANK_IS',
    skipped.length === 0 && blank.length === 1 && blank[0].includes('opened no section'),
    `a suite that opened its section and printed SKIP: ${skipped.length === 0 ? 'no fault' : skipped.join('; ')}; one that printed nothing: ${blank[0] ?? 'no fault'}`,
    'the negative control is the load-bearing half: a floor that refused every skipped suite would refuse the corpus suite on every public run',
  );

  const liveFaults = tallyFaults(live.blocks, gutterBefore, before);
  const asked = threw(() => live.countOf('a-suite-nobody-ran'));
  say(
    'RT05_THE_LIVE_TALLY_ACCOUNTS_FOR_EVERY_SUITE_SO_FAR_AND_REFUSES_AN_UNKNOWN_KEY',
    liveFaults.length === 0 && live.blocks.length > 0 && asked !== null,
    `${live.blocks.length} suite(s) tallied before this one, ${liveFaults.length === 0 ? 'no fault' : liveFaults.join('; ')}; asking for a suite that never ran: ${asked ?? 'answered'}`,
    'the summary asks the tally for its figures, so the tally must refuse a figure no suite produced',
  );

  // Issue #99: the suites run in workers and the parent replays what each printed. A worker that cannot
  // account for its suite has to become a named FAIL rather than a suite that printed nothing and passed.
  const worker = (over: Partial<WorkerRun>): WorkerRun => ({ key: 'alpha', status: 0, stdout: '── alpha ──\n  PASS  A01\n', stderr: '', result: JSON.stringify({ key: 'alpha', returned: 0 }), ...over });
  const replay = (run: WorkerRun | undefined): { lines: string[]; value: number | null | string } => {
    const lines: string[] = [];
    try {
      return { lines, value: replayWorker('alpha', run, (l) => lines.push(l), () => {}) };
    } catch (err) {
      return { lines, value: (err as Error).message };
    }
  };
  const stageFaults = assembleStageControlFaults();
  const fine = replay(worker({}));
  const hole = replay(worker({ result: JSON.stringify({ key: 'alpha', returned: null }), stdout: '── alpha ──\n  SKIP  nothing\n' }));
  const plants: Array<[string, { lines: string[]; value: number | null | string }, string]> = [
    ['no worker ran it', replay(undefined), 'no worker ran the suite "alpha"'],
    ['it wrote no result', replay(worker({ status: 1, result: null, stderr: 'killed\n' })), 'exited 1 without writing its result: killed'],
    ["another suite's result", replay(worker({ result: JSON.stringify({ key: 'beta', returned: 0 }) })), 'wrote the result of the suite "beta"'],
    ['it exited 1 after its result', replay(worker({ status: 1 })), 'wrote its result and exited 1'],
    ['a count that is no count', replay(worker({ result: JSON.stringify({ key: 'alpha', returned: -1 }) })), 'handed back -1'],
    ['the suite threw', replay(worker({ result: JSON.stringify({ key: 'alpha', crash: 'Error: boom' }) })), 'threw in its worker'],
  ];
  const missed = plants.filter(([, r, want]) => !(typeof r.value === 'string' && r.value.includes(want)));
  say(
    'RT06_A_WORKER_THAT_CANNOT_ACCOUNT_FOR_ITS_SUITE_THROWS_AND_A_HEALTHY_ONE_REPLAYS_ITS_LINES_AND_ITS_COUNT',
    stageFaults.length === 0 && fine.value === 0 && fine.lines.join('\n') === '── alpha ──\n  PASS  A01' && hole.value === null && hole.lines.length === 2 && missed.length === 0 && plants[1][1].lines.length === 2,
    `healthy -> ${fine.lines.length} line(s), count ${String(fine.value)}; a skip -> ${String(hole.value)}; ${plants.map(([what, r]) => `${what} -> ${typeof r.value === 'string' ? r.value : `NOT refused (${String(r.value)})`}`).join('; ')}${stageFaults.length === 0 ? '' : '; stage controls: ' + stageFaults.join('; ')}`,
    'issue #99: a suite run in another process is only as good as its accounting, and a throw here is what RunTally.of prints as the suite\'s SUITE_CRASHED FAIL line; the lines printed before the worker failed are still replayed, as an in-process suite\'s are before it throws',
  );

  const keys = SUITES.map(([k]) => k);
  const order = dispatchOrder(keys, STARTED_FIRST);
  const misspelt = dispatchOrder(keys, [...STARTED_FIRST, 'readme_loop']);
  const doubled = dispatchOrder(keys, [STARTED_FIRST[0], STARTED_FIRST[0]]);
  const once = typeof order !== 'string' && order.length === keys.length && keys.every((k) => order.filter((o) => o === k).length === 1);
  say(
    'RT07_THE_DISPATCH_STARTS_EVERY_SUITE_ONCE_AND_REFUSES_A_FIRST_STARTED_NAME_THAT_IS_NO_SUITE',
    once && typeof misspelt === 'string' && misspelt.includes('"readme_loop"') && typeof doubled === 'string' && doubled.includes('twice'),
    `${typeof order === 'string' ? order : `${order.length} suite(s) started for ${keys.length} in the run, each ${once ? 'once' : 'NOT once'}, first ${order.slice(0, STARTED_FIRST.length).join(', ')}`}; a misspelt name -> ${typeof misspelt === 'string' ? misspelt : 'accepted'}; a name twice -> ${typeof doubled === 'string' ? doubled : 'accepted'}`,
    'the order is scheduling only, so a wrong name never fails a control — which is why it must be refused by name: otherwise it costs exactly the time it was written to buy, and says nothing',
  );

  const liveKeys = live.blocks.map((b) => b.key);
  const liveSet = suiteSetFaults(liveKeys, keys);
  const dropped = suiteSetFaults(liveKeys.filter((k) => k !== 'png'), keys);
  const swapped = suiteSetFaults([liveKeys[1], liveKeys[0], ...liveKeys.slice(2)], keys);
  const stray = suiteSetFaults([...liveKeys, 'gamma'], keys);
  say(
    'RT08_THE_TALLIED_SUITES_ARE_EVERY_SUITE_OF_THE_RUN_IN_ORDER_AND_A_DROPPED_ONE_FAULTS',
    liveSet.length === 0 && dropped.length === 1 && dropped[0].includes('"png"') && swapped.length === 1 && swapped[0].includes('not in the order') && stray.length === 1 && stray[0].includes('"gamma"'),
    `the ${liveKeys.length} suite(s) tallied before this one against the run's ${keys.length}: ${liveSet.length === 0 ? 'no fault' : liveSet.join('; ')}; png dropped -> ${dropped.join('; ') || 'no fault'}; the first two swapped -> ${swapped.join('; ') || 'no fault'}; an extra suite -> ${stray.join('; ') || 'no fault'}`,
    'issue #99: the union of what the workers ran must be the whole run; a suite nobody dispatched and nobody replayed leaves no line at all, so its absence is held against the list of suites rather than against what was printed',
  );

  runShardControls(keys, say);
  const named = 'png';
  runArgumentControls(keys, named, say);
  tallyPrefixCase(say);
  runSummaryControls(live, keys, named, say);
  runPeakControls(peakLines, say);

  const preFixture = (kind: 'pass' | 'fail' | 'skip' | 'lie'): RunTally => {
    const t = new RunTally();
    t.of('alpha', () => {
      t.observe('── alpha ──');
      if (kind === 'skip') { t.observe('  SKIP  no input'); return null; }
      t.observe(`  ${kind === 'pass' ? 'PASS' : 'FAIL'}  AA01_CONTROL`);
      return kind === 'fail' ? 1 : 0;
    });
    return t;
  };
  say('RT21_PRE_CHECK_REQUIRES_ACCOUNTED_SELECTED_CASES_WITHOUT_SKIPS_OR_HOLES',
    preRunExit(preFixture('pass'), ['alpha']) === 0 && preRunExit(preFixture('fail'), ['alpha']) === 1 &&
      preRunExit(preFixture('skip'), ['alpha']) === 2 && preRunExit(preFixture('lie'), ['alpha']) === 2 &&
      preRunExit(preFixture('pass'), ['alpha', 'missing']) === 2,
    'positive exit 0; named FAIL exit 1; SKIP, mismatched return count and missing selected member exit 2',
    'issue #842: minimum forms are a separate targeted result, never a promotion of an arbitrary partial exit code');
  const prefixFixture = "function alpha(): void { say('AA01_FIRST', true); helper(); }\n" +
    "function helper(): void { say('HH01_HELPER', true); }\n" +
    "function omitted(): void { /* say('AA02_COMMENT', true) */ say(`BB01_${1}`, true); }\n" +
    "function comfy(): void { say('CF00_THE_HARNESS_RAN', false); }\n";
  const declarations = (source: string): Pick<SuiteBlock, 'key' | 'names'>[] => [...sourceCaseNames(source,
    [['alpha', 'alpha'], ['omitted', 'omitted'], ['comfy', 'comfy']])].map(([key, names]) => ({ key, names }));
  const cleanDeclarations = declarations(prefixFixture);
  const omittedCollision = casePrefixFaults(declarations(prefixFixture.replace('BB01_', 'AA03_')));
  const unexempted = declarations(prefixFixture.replace("'CF00_THE_HARNESS_RAN', false", "'CF00_THE_HARNESS_RAN', true"));
  say('RT22_LITERAL_PREFIX_DECLARATIONS_INCLUDE_OMITTED_SUITES_AND_LOCAL_HELPERS',
    casePrefixFaults(cleanDeclarations).length === 0 && cleanDeclarations[0].names.includes('HH01_HELPER') &&
      omittedCollision.length === 1 && omittedCollision[0].includes('omitted') &&
      cleanDeclarations[2].names.length === 0 && unexempted[2].names.includes('CF00_THE_HARNESS_RAN'),
    `clean: ${casePrefixFaults(cleanDeclarations).length} faults; omitted-suite plant: ${omittedCollision.join('; ')}; harness exception applies only to the existing literal-false reporter`,
    'issue #842: the selected live tally cannot see omitted suites; local literal declarations supplement it, comments do not; imported and computed names remain the full CI tally responsibility');

  // RT23 — issue #977: a line over the limit faults the floor by suite, case and bytes; a line at the limit does not;
  // and the run so far printed none (AL09's 108,398-byte detail was the one that cut the v2.4.0 release log short).
  {
    const plant = new RunTally();
    plant.of('alpha', () => {
      plant.observe('── alpha ──');
      plant.observe('  PASS  A01_AT_THE_LIMIT');
      plant.observe(`          ${'x'.repeat(PRINTED_LINE_LIMIT - 10)}`);
      plant.observe('  PASS  A02_OVER_IT_IN_BYTES_NOT_IN_CHARACTERS');
      plant.observe(`          ${'é'.repeat(PRINTED_LINE_LIMIT / 2 - 4)}`);
      return 0;
    });
    const planted = longLineFaults(plant.longLines);
    const liveLong = longLineFaults(live.longLines);
    const caught = planted.length === 1 && planted[0].includes('"alpha"') && planted[0].includes('after A02_OVER_IT_IN_BYTES_NOT_IN_CHARACTERS') && planted[0].includes(`a ${PRINTED_LINE_LIMIT + 2}-byte line`);
    say(
      'RT23_A_PRINTED_LINE_OVER_THE_LOG_READERS_LIMIT_FAULTS_BY_SUITE_CASE_AND_BYTES_AND_THIS_RUN_PRINTED_NONE',
      caught && liveLong.length === 0,
      `limit ${PRINTED_LINE_LIMIT} bytes; planted: a line of exactly the limit -> ${planted.some((f) => f.includes(`a ${PRINTED_LINE_LIMIT}-byte line`)) ? 'FAULTED' : 'no fault'}, one of ${PRINTED_LINE_LIMIT / 2 + 6} characters and ${PRINTED_LINE_LIMIT + 2} bytes -> ${planted[0]?.split(', over')[0] ?? 'NOT faulted'}; this run so far: ${liveLong.length === 0 ? `no line over the limit in ${live.blocks.length} suite(s)` : liveLong.join(' | ')}`,
      'issue #977: gh run view --log stopped at AL09\'s 108,398-byte line in both v2.4.0 release runs, so the run-tally suite, the peak, the green summary and npm\'s own refusal after it were missing from what gh printed; the job log held them all',
    );
  }

  // RT24 — issue #977: a worker killed by a signal is named by its suite and its signal, its lines before the death are
  // replayed, and RunTally.of turns it into a FAIL line, so the run cannot end green. A real child, killed for real.
  {
    const dir = temp('rt24');
    try {
      const result = join(dir, 'alpha.json');
      const child = spawnSync(process.execPath, ['-e', "console.log('── alpha ──\\n  PASS  A01_BEFORE_THE_KILL'); process.kill(process.pid, 'SIGKILL');"], { encoding: 'buffer' });
      const run = workerRunOf('alpha', child.status, child.signal, [child.stdout], [child.stderr], result);
      const plant = new RunTally();
      const lines: string[] = [];
      const printLine = console.log;
      console.log = (...values: unknown[]): void => {
        const text = values.map(String).join(' ');
        lines.push(text);
        plant.observe(text);
      };
      try {
        plant.of('alpha', () => replayWorker('alpha', run, (line) => console.log(line), () => {}));
      } finally {
        console.log = printLine;
      }
      const crash = lines.find((l) => l.startsWith('  FAIL  SUITE_CRASHED[alpha]')) ?? '';
      const named = crash.includes('the worker for the suite "alpha" exited on SIGKILL without writing its result');
      say(
        'RT24_A_WORKER_KILLED_BY_A_SIGNAL_IS_NAMED_BY_SUITE_AND_SIGNAL_AND_FAILS_THE_RUN',
        child.signal === 'SIGKILL' && named && lines.includes('  PASS  A01_BEFORE_THE_KILL') && plant.failures === 1 && plant.blocks[0]?.fails === 1,
        `child status ${String(child.status)}, signal ${String(child.signal)}; replayed ${lines.length} line(s); ${crash.split('\n')[0] || 'no SUITE_CRASHED line'}; failures ${plant.failures}`,
        'issue #977: a worker that dies without its result must say which suite and how it died, in the run\'s own log, and the run must not end green; "exited on a signal" named neither the signal nor anything to look for',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  runMeasurementControls(say);
  runValidationProducerControls(say);
  return bad();
}

/** Where a `SelftestSummaryJson` disagrees with its `RunTally`, the printed summary/PARTIAL lines, or the exit code (issue #725). */
export function summaryAgreementFaults(
  doc: SelftestSummaryJson,
  tally: RunTally | null,
  printedOut: string,
  printedErr: string,
  expectedExit: number | null,
): string[] {
  return checkSummaryAgreement(doc, tally, printedOut, printedErr, expectedExit);
}
