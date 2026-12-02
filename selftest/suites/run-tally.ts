import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validationProducerReceipt, type ValidationStream, validationStreams, validationStreamSummary } from '../../fixtures/validation_cache.ts';
import { type FamilyPeak, familyRows, measurementPayloadValid, phaseRecord, unmeasuredFamily } from '../../scripts/selftest_measure.ts';
import { sourceCaseNames } from '../../scripts/selftest_prefixes.ts';
import {
  ASSEMBLE_STAGES,
  ASSEMBLE_STAGE_FLAG,
  CASE_GROUP_UNITS,
  CORPUS_FLAG,
  END_UNIT,
  LEGACY_SHARD_RECORD_SPEC,
  MERGE_FLAG,
  ONLY_FLAG,
  PRINTED_LINE_LIMIT,
  RECORD_FLAG,
  ROOT,
  RUN_FLAGS,
  RunTally,
  SELFTEST_FAMILY_LIMIT_BYTES,
  SELFTEST_USAGE_EXIT,
  SHARDS,
  SHARD_FLAG,
  SHARD_RECORD_SPEC,
  SPLIT_SUITES,
  STARTED_FIRST,
  SUITES,
  SUMMARY_JSON_FLAG,
  SUMMARY_JSON_SPEC,
  SUMMARY_JSON_TOOL,
  TALLY_SUITE,
  UNIT_MARK,
  VERDICT_GUTTER,
  buildSummaryJson,
  casePrefix,
  casePrefixFaults,
  defaultSelftestWorkers,
  dispatchOrder,
  finishSelftestPeak,
  gutterWord,
  isSectionHeader,
  longLineFaults,
  parseShardRecord,
  partialVerdict,
  preRunExit,
  printGreenSummary,
  readAssembleStageArgs,
  readRunArgs,
  recordFaults,
  replayAssembleStage,
  replayUnits,
  replayWorker,
  runUnits,
  selftestFamilyRss,
  selftestPeakFinish,
  selftestPeakVerdict,
  shardFaults,
  startSelftestPeak,
  suiteSetFaults,
  tallyFaults,
  temp,
  unitMeasurement,
  workerRunOf,
  type FixtureCaseReporter,
  type SelftestSummaryJson,
  type ShardRecord,
  type SuiteBlock,
  type UnitMeasurement,
  type WorkerRun,
} from '../../selftest.ts';
import { counter, section, threw } from '../support.ts';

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
  const why = 'issue #1045: private unit measurements preserve the case replay; missing coverage is explicit.';
  const nested = phaseRecord([
    { phase: 'fixture', label: 'outer', began: 1, ended: 9 },
    { phase: 'producer', label: 'inner', began: 3, ended: 7 },
    { phase: 'assertion', label: 'overlap', began: 6, ended: 10 },
  ], 12);
  say('RT25_PHASE_OVERLAPS_HAVE_ONE_OWNER_AND_KEEP_UNCLASSIFIED_TIME',
    nested.exclusiveMs.fixture === 2 && nested.exclusiveMs.producer === 3 && nested.exclusiveMs.assertion === 4 &&
    nested.exclusiveMs.unclassified === 3 && Object.values(nested.exclusiveMs).reduce((a, b) => a + b, 0) === 12,
    JSON.stringify(nested.exclusiveMs), why);
  const empty = phaseRecord([], 12);
  const legacy = unitMeasurement({ key: 'png', status: 0, stdout: '', stderr: '', result: null });
  say('RT26_MISSING_PHASE_AND_FAMILY_COVERAGE_IS_UNMEASURED',
    Object.values(empty.coverage).every(x => x === 'UNMEASURED') && empty.exclusiveMs.unclassified === 12 &&
    legacy.family.status === 'UNMEASURED' && legacy.family.bytes === null && 'status' in legacy.phases && legacy.phases.status === 'UNMEASURED',
    JSON.stringify({ coverage: empty.coverage, family: legacy.family.status, phases: legacy.phases }), why);
  const units = runUnits(SUITES.map(([key]) => key), []);
  if (typeof units === 'string') throw new Error(units);
  const records: ShardRecord[] = SHARDS.map(([shard, keys]) => ({ spec: SHARD_RECORD_SPEC, shard, jobs: 1, cores: 1,
    units: keys.map(key => ({ key, status: 0, stdout: '', stderr: '', result: null, began: 0, ended: 1,
      measurement: unitMeasurement({ key, status: 0, stdout: '', stderr: '', result: null }) })) }));
  const missing = structuredClone(records); missing[0].units.pop();
  const twice = structuredClone(records); twice[0].units.push(twice[0].units[0]);
  const attachDir = temp('measurement-attach');
  let attached: ShardRecord | string;
  try {
    const fixture = `import {launchWorker} from ${JSON.stringify(join(ROOT, 'selftest.ts'))};
const run=await launchWorker('png',null,${JSON.stringify(attachDir)});
console.log(JSON.stringify({spec:${JSON.stringify(SHARD_RECORD_SPEC)},shard:'1',jobs:1,cores:1,units:[{...run,began:0,ended:1}]}));`;
    const child = spawnSync(process.execPath, ['-e', fixture], { encoding: 'utf8', timeout: 10000 });
    attached = child.status === 0 ? parseShardRecord(child.stdout) : 'attachment fixture did not complete';
  } finally { rmSync(attachDir, { recursive: true, force: true }); }
  const droppedAttach = structuredClone(records[0]);
  delete droppedAttach.units[0].measurement;
  const droppedAttachVerdict = parseShardRecord(JSON.stringify(droppedAttach));
  say('RT27_UNIT_MEASUREMENT_INVENTORY_REQUIRES_EVERY_REGISTERED_UNIT_ONCE',
    typeof attached !== 'string' && attached.units[0]?.status === 0 && attached.units[0]?.measurement !== undefined &&
    typeof droppedAttachVerdict === 'string' && droppedAttachVerdict.includes('lacks its required measurement') &&
    shardFaults(SHARDS, units).length === 0 && recordFaults(records, SHARDS, units).length === 0 &&
    recordFaults(missing, SHARDS, units).length > 0 && recordFaults(twice, SHARDS, units).length > 0 &&
    records.flatMap(r => r.units).every(u => u.measurement?.unit === u.key && u.measurement.suite === u.key.split('@')[0]),
    `${units.length} registered units, ${caseGroupClause()}; actual attach ${typeof attached === 'string' ? attached : 'present'}; dropped attach ${typeof droppedAttachVerdict === 'string' ? droppedAttachVerdict : 'ACCEPTED'}; missing and duplicate records refused`, why);
  const legacyRecord = parseShardRecord(JSON.stringify({ spec: LEGACY_SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: records[0].units.map(({ measurement: _measurement, ...unit }) => unit) }));
  const corrupt = structuredClone(records[0]);
  corrupt.units[0].measurement!.family.bytes = 0;
  const invalidRecord = parseShardRecord(JSON.stringify(corrupt));
  const forged = { ...nested, exclusiveMs: { ...nested.exclusiveMs, fixture: 8 } };
  const variants = unitMeasurement({ key: 'png', status: 0, stdout: '  PASS  PN01_CASE[a]\n  PASS  PN01_CASE[b]\n  FAIL  PN02_OTHER: error\n', stderr: '', result: null });
  say('RT29_MEASUREMENT_READER_REJECTS_FORGED_TOTALS_AND_PRESERVES_LEGACY_COVERAGE',
    variants.caseIds.join(',') === 'PN01_CASE[a],PN01_CASE[b],PN02_OTHER' &&
    measurementPayloadValid(unmeasuredFamily(), nested) && !measurementPayloadValid(unmeasuredFamily(), forged) &&
    typeof legacyRecord !== 'string' && legacyRecord.units.every(u => u.measurement?.family.status === 'UNMEASURED') &&
    typeof invalidRecord === 'string' && invalidRecord.includes('invalid measurement payload'),
    `case identities ${variants.caseIds.join(",")}; legacy missing coverage retained; forged overlap totals and zero-valued unmeasured memory refused: ${typeof invalidRecord === 'string'}`, why);
  const dir = temp('unit-measurement');
  try {
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT28_CHILD_HELD_ALLOCATION_RAISES_THE_UNIT_FAMILY_PEAK: UNMEASURED; Linux /proc is required');
    } else {
      const control = spawnSync(process.execPath, [join(ROOT, 'scripts/selftest_measure.ts'), '--allocation-control', dir], { encoding: 'utf8', timeout: 15000 });
      const [low, high] = JSON.parse(control.stdout || '[]') as FamilyPeak[];
      say('RT28_CHILD_HELD_ALLOCATION_RAISES_THE_UNIT_FAMILY_PEAK',
        control.status === 0 && low?.status === 'MEASURED' && high?.status === 'MEASURED' &&
        high.holders.length >= 2 && (high.bytes ?? 0) - (low.bytes ?? 0) > 64 * 1024 ** 2 &&
        high.holders.some(h => h.bytes > 96 * 1024 ** 2),
        JSON.stringify({ exit: control.status, low, high }), why);
    }
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT30_MEASUREMENT_THROWS_SETTLE_THE_WORKER_WITH_NAMED_UNMEASURED_COVERAGE: UNMEASURED; Linux /proc is required for the stop-write plant');
    } else {
      const finishFixture = `import {mkdirSync} from 'node:fs';
  import {launchWorker} from ${JSON.stringify(join(ROOT, 'selftest.ts'))};
  import {observeFamily,observerPids} from ${JSON.stringify(join(ROOT, 'scripts/selftest_measure.ts'))};
  const rows=[];
  const deadline=setTimeout(()=>process.exit(9),5000);
  for (const kind of ['stop','builder']) {
   const path=${JSON.stringify(dir)}+'/'+kind; mkdirSync(path);
   const measure=kind==='builder'?()=>{throw new Error('PLANTED_UNIT_MEASUREMENT');}:undefined;
   const observe=kind==='stop'?(pid,file)=>{const finish=observeFamily(pid,file);mkdirSync(file+'.stop');return finish;}:undefined;
   const run=await launchWorker('png',null,path,false,measure,observe);
   rows.push({kind,returned:JSON.parse(run.result??'null')?.returned,measurement:run.measurement});
  }
  clearTimeout(deadline); console.log(JSON.stringify({rows,observers:observerPids.size}));`;
      const completed = spawnSync(process.execPath, ['-e', finishFixture], { encoding: 'utf8', timeout: 10000 });
      const finished = JSON.parse(completed.stdout || '{}') as { rows?: Array<{ kind: string; returned: number; measurement: UnitMeasurement }>; observers?: number };
      say('RT30_MEASUREMENT_THROWS_SETTLE_THE_WORKER_WITH_NAMED_UNMEASURED_COVERAGE',
        completed.status === 0 && finished.observers === 0 && finished.rows?.length === 2 &&
        finished.rows.every(row => row.returned === 0 && row.measurement.family.status === 'UNMEASURED' &&
          'status' in row.measurement.phases && row.measurement.phases.status === 'UNMEASURED' &&
          row.measurement.error?.includes(row.kind === 'stop' ? 'EISDIR' : 'PLANTED_UNIT_MEASUREMENT')),
        JSON.stringify({ exit: completed.status, ...finished }), why);
    }
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT31_OBSERVERS_ARE_EXCLUDED_FROM_THE_SHARD_PEAK: UNMEASURED; Linux /proc is required');
    } else {
      // Fixed before the control's first measurement. Four real observers make an inclusion mutant exceed this band.
      const noiseBand = 16 * 1024 ** 2;
      const observerFixture = `import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {familyRows,observerPids,observeFamily} from ${JSON.stringify(join(ROOT, 'scripts/selftest_measure.ts'))};
${selftestFamilyRss.toString()}
${selftestPeakFinish.toString()}
${startSelftestPeak.toString()}
const baseline=startSelftestPeak(observerPids); await Bun.sleep(450); baseline();
const observers=Array.from({length:4},(_,i)=>observeFamily(process.pid,${JSON.stringify(dir)}+'/observer-'+i));
await Bun.sleep(250);
const observed=startSelftestPeak(observerPids); await Bun.sleep(650); observed();
console.log(JSON.stringify({registered:observerPids.size}));
await Promise.all(observers.map(finish=>finish()));
if(observerPids.size!==0)process.exit(3);`;
      const observed = spawnSync(process.execPath, ['-e', observerFixture], { encoding: 'utf8', timeout: 15000 });
      const peaks = [...observed.stderr.matchAll(/family_rss_bytes=(\d+)/g)].map(m => Number(m[1]));
      const registration = JSON.parse(observed.stdout || '{}') as { registered?: number };
      say('RT31_OBSERVERS_ARE_EXCLUDED_FROM_THE_SHARD_PEAK',
        observed.status === 0 && registration.registered === 4 && peaks.length === 2 && Math.abs(peaks[1] - peaks[0]) <= noiseBand,
        JSON.stringify({ exit: observed.status, registered: registration.registered, peaks, noiseBand }), why);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Synthetic receipt times exercise reporting and refusal without a timed producer. */
function runValidationProducerControls(say: FixtureCaseReporter): void {
  const dir = temp('producer-stream-controls');
  const errors: string[] = [];
  const printError = console.error;
  let over: string | null = null;
  let continued: string | null = null;
  let streams: ValidationStream[] = [];
  try {
    console.error = (...values: unknown[]): void => { errors.push(values.map(String).join(' ')); };
    const limit = join(dir, 'individual');
    validationProducerReceipt(limit, 'boundary', 60, 0);
    over = threw(() => validationProducerReceipt(limit, 'planted-slow', 60.001, 0));
    continued = threw(() => validationProducerReceipt(limit, 'after-slow', 1, 0));
    for (const shard of ['1', '2', '3', '4']) {
      const cache = join(dir, 'shard-' + shard);
      mkdirSync(cache, { recursive: true });
      // Recorded sample rows retain the legacy receipt shape as well.
      writeFileSync(join(cache, 'build-times.jsonl'), JSON.stringify({ variant: 'standard', seconds: 50, exit: 0 }) + '\n');
      for (const label of ['a', 'b', 'c']) validationProducerReceipt(cache, label, 50, 0);
    }
    streams = validationStreams(dir);
  } finally {
    console.error = printError;
    rmSync(dir, { recursive: true, force: true });
  }
  say('RT32_ONLY_AN_INDIVIDUAL_PRODUCER_OVER_SIXTY_SECONDS_FAILS_BY_IDENTITY',
    over?.includes('label planted-slow, variant planted-slow, kind feature-producer, seconds 60.001') === true && continued === null && errors.length === 15,
    `sixty-second boundary accepted; over-limit refusal ${over}; next receipt ${continued ?? 'accepted'}`,
    'synthetic receipt durations, with the same individual guard used by sample builds and feature producers');
  const text = validationStreamSummary(streams);
  const records = streams.map(stream => parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC,
    shard: stream.shard.slice('shard-'.length), jobs: 1, cores: 1, units: [], producerStreams: [stream] })));
  const replayed = records.flatMap(record => typeof record === 'string' ? [] : record.producerStreams ?? []);
  const damaged = structuredClone(streams);
  damaged[0].sample_seconds++;
  const forged = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: [], producerStreams: [damaged[0]] }));
  const wrongShard = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: 'other', jobs: 1, cores: 1, units: [], producerStreams: [streams[0]] }));
  say('RT33_LONG_STREAMS_REMAIN_MEASURED_AND_SURVIVE_SHARD_RECORD_REPLAY',
    streams.length === 4 && streams.every(stream => stream.sample_count === 1 && stream.feature_count === 3 &&
      stream.sample_seconds === 50 && stream.feature_seconds === 150 && stream.total_seconds === 200) &&
      records.every(record => typeof record !== 'string') && validationStreamSummary(replayed) === text &&
      forged === 'producerStreams does not account for its producer rows' &&
      wrongShard === 'producerStreams names another shard' && !text.includes('shard_limit'),
    text,
    'four recorded synthetic shards each sum past the former stream budget while every producer stays below sixty seconds; changed totals are refused');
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

  // Issue #395: CI runs the units in three shard jobs and `test` merges their records. The partition is held to every
  // unit of this tree once; the plants take one example unit out of every shard, put it in a second, and name a unit
  // that does not exist.
  const units = runUnits(keys, []);
  const unitList = typeof units === 'string' ? [] : units;
  const placed = typeof units === 'string' ? [units] : shardFaults(SHARDS, unitList);
  const plantUnit = unitList.filter((u) => u.includes(UNIT_MARK) && !u.endsWith(`${UNIT_MARK}${END_UNIT}`)).at(-1) ?? unitList.at(-1) ?? 'tree';
  const home = SHARDS.findIndex(([, us]) => us.includes(plantUnit));
  const second = SHARDS.findIndex((_, i) => i !== home);
  const unplaced = shardFaults(SHARDS.map(([n, us]) => [n, us.filter((u) => u !== plantUnit)] as const), unitList);
  const twicePlaced = shardFaults(SHARDS.map(([n, us], i) => [n, i === second ? [...us, plantUnit] : us] as const), unitList);
  const noUnit = shardFaults(SHARDS.map(([n, us], i) => [n, i === 0 ? [...us, 'readme_loop@demo'] : us] as const), unitList);
  // Issue #1456: every case-group suite's first group, taken out of every shard, is named as unplaced.
  const groupPlants = Object.entries(CASE_GROUP_UNITS).map(([key, groups]) => {
    const unit = `${key}${UNIT_MARK}${groups[0]}`;
    const faults = shardFaults(SHARDS.map(([n, us]) => [n, us.filter((u) => u !== unit)] as const), unitList);
    return { unit, fired: unitList.includes(unit) && faults.length === 1 && faults[0].includes(`"${unit}" is in no shard`) };
  });
  say(
    'RT09_EVERY_UNIT_OF_THE_RUN_IS_IN_EXACTLY_ONE_SHARD_AND_ONE_IN_NONE_OR_IN_TWO_FAULTS',
    placed.length === 0 &&
      groupPlants.length === Object.keys(CASE_GROUP_UNITS).length &&
      groupPlants.every((g) => g.fired) &&
      unitList.length >= keys.length &&
      unplaced.length === 1 &&
      unplaced[0].includes(`"${plantUnit}" is in no shard`) &&
      twicePlaced.length === 1 &&
      twicePlaced[0].includes(`"${plantUnit}" is placed 2 times`) &&
      noUnit.length === 1 &&
      noUnit[0].includes('"readme_loop@demo"'),
    `${unitList.length} unit(s) for ${keys.length} suite(s) (${SPLIT_SUITES.filter((key) => CASE_GROUP_UNITS[key] === undefined).join(', ')} split by sample; ${caseGroupClause()}) over ${SHARDS.length} shard(s): ${placed.length === 0 ? 'every unit once' : placed.join('; ')}; ${plantUnit} taken out of every shard -> ${unplaced.join('; ') || 'no fault'}; placed in a second shard -> ${twicePlaced.join('; ') || 'no fault'}; a unit that does not exist -> ${noUnit.join('; ') || 'no fault'}; a case group taken out -> ${groupPlants.map((g) => `${g.unit} ${g.fired ? 'named' : 'NOT NAMED'}`).join(', ')}`,
    "issue #395: a unit added to the run — a new example adds one to each split suite — and to no shard would be run by no CI job and leave no line; one in two shards would be counted twice. Every run, whole or sharded, holds the partition to the tree's units",
  );

  // The merge: the shards' records together must be every unit once. The healthy set is the partition itself; the
  // plants drop the same unit from its record and record it a second time, at the function and through a real
  // `--merge` run in a child process, which must exit 2 naming the unit before it replays anything.
  const recorded = (shard: string, us: readonly string[]): ShardRecord => ({
    spec: LEGACY_SHARD_RECORD_SPEC,
    shard,
    jobs: 1,
    cores: 1,
    units: us.map((u) => ({ key: u, status: 0, stdout: '', stderr: '', result: JSON.stringify({ key: u, returned: 0 }), began: 0, ended: 0 })),
  });
  const healthyRecords = SHARDS.map(([n, us]) => recorded(n, us));
  const dropRecord = healthyRecords.map((r) => ({ ...r, units: r.units.filter((u) => u.key !== plantUnit) }));
  const dupRecord = healthyRecords.map((r, i) => (i === second ? { ...r, units: [...r.units, ...recorded(r.shard, [plantUnit]).units] } : r));
  const healthyMerge = recordFaults(healthyRecords, SHARDS, unitList);
  const missingAt = recordFaults(dropRecord, SHARDS, unitList);
  const twiceAt = recordFaults(dupRecord, SHARDS, unitList);
  const shardGone = recordFaults(healthyRecords.slice(1), SHARDS, unitList);
  const unreadable = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: [{ key: plantUnit }] }));
  const mergeDir = temp('merge-plant');
  const mergeChild = (label: string, set: readonly ShardRecord[]): { status: number | null; err: string } => {
    const d = join(mergeDir, label);
    mkdirSync(d, { recursive: true });
    for (const r of set) writeFileSync(join(d, `shard-${r.shard}.json`), `${JSON.stringify(r)}\n`);
    const c = spawnSync(process.execPath, [join(ROOT, 'selftest.ts'), MERGE_FLAG, d], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return { status: c.status, err: `${c.stdout ?? ''}${c.stderr ?? ''}` };
  };
  let childMissing: { status: number | null; err: string };
  let childTwice: { status: number | null; err: string };
  try {
    childMissing = mergeChild('missing', dropRecord);
    childTwice = mergeChild('twice', dupRecord);
  } finally {
    rmSync(mergeDir, { recursive: true, force: true });
  }
  const wantMissing = `the unit "${plantUnit}" was recorded by no shard`;
  const wantTwice = `the unit "${plantUnit}" was recorded 2 times`;
  say(
    'RT10_THE_MERGE_REFUSES_A_UNIT_NO_SHARD_RECORDED_AND_ONE_RECORDED_TWICE',
    healthyMerge.length === 0 &&
      missingAt.some((f) => f.includes(wantMissing)) &&
      twiceAt.some((f) => f.includes(wantTwice)) &&
      shardGone.some((f) => f.includes(`the shard "${SHARDS[0][0]}" left no record`)) &&
      typeof unreadable === 'string' &&
      childMissing.status === 2 &&
      childMissing.err.includes(wantMissing) &&
      !childMissing.err.includes('── ') &&
      childTwice.status === 2 &&
      childTwice.err.includes(wantTwice) &&
      !childTwice.err.includes('── '),
    `the partition recorded as it stands -> ${healthyMerge.length === 0 ? 'no fault' : healthyMerge.join('; ')}; ${plantUnit} recorded by no shard -> ${missingAt.find((f) => f.includes(wantMissing)) ?? `NOT refused (${missingAt.join('; ') || 'no fault'})`}; recorded twice -> ${twiceAt.find((f) => f.includes(wantTwice)) ?? `NOT refused (${twiceAt.join('; ') || 'no fault'})`}; shard ${SHARDS[0][0]}'s record gone -> ${shardGone.find((f) => f.includes('left no record')) ?? 'NOT refused'}; a unit entry with no lines -> ${typeof unreadable === 'string' ? unreadable : 'read'}; ${MERGE_FLAG} in a child process: the unit missing -> exit ${childMissing.status}${childMissing.err.includes(wantMissing) ? ', named' : ', NOT named'}${childMissing.err.includes('── ') ? ', and it replayed a section' : ', nothing replayed'}; the unit twice -> exit ${childTwice.status}${childTwice.err.includes(wantTwice) ? ', named' : ', NOT named'}${childTwice.err.includes('── ') ? ', and it replayed a section' : ', nothing replayed'}`,
    "issue #395: `test` is the merge of the shard jobs' records, so the merge is where a unit nobody ran and a unit run twice must each go red — before a line is replayed, since a missing unit's lines would otherwise just be absent and a twice-run unit's counted twice",
  );

  // The replay of a split suite: its units' lines end to end in unit order, their failure counts summed; units that
  // all had nothing to read are a suite that did not run; units that disagree, or a unit with no worker, throw.
  const unitRun = (key: string, stdout: string, returned: number | null): WorkerRun => ({ key, status: 0, stdout, stderr: '', result: JSON.stringify({ key, returned }) });
  const twoUnits = ['alpha@a', 'alpha@end'];
  const joined: string[] = [];
  const sum = replayUnits('alpha', twoUnits, [unitRun('alpha@a', '── alpha ──\n  FAIL  A01: x\n', 1), unitRun('alpha@end', '  PASS  A02\n', 0)], (l) => joined.push(l), () => {});
  const none = replayUnits('alpha', twoUnits, [unitRun('alpha@a', '── alpha ──\n  SKIP  nothing\n', null), unitRun('alpha@end', '', null)], () => {}, () => {});
  const split = threw(() => replayUnits('alpha', twoUnits, [unitRun('alpha@a', '', 0), unitRun('alpha@end', '', null)], () => {}, () => {}));
  const gone = threw(() => replayUnits('alpha', twoUnits, [unitRun('alpha@a', '', 0), undefined], () => {}, () => {}));
  say(
    'RT11_A_SPLIT_SUITE_REPLAYS_ITS_UNITS_IN_ORDER_AND_SUMS_THEM_AND_UNITS_THAT_DISAGREE_THROW',
    sum === 1 && joined.join('\n') === '── alpha ──\n  FAIL  A01: x\n  PASS  A02' && none === null && split !== null && split.includes('disagree') && gone !== null && gone.includes('no worker ran the suite "alpha@end"'),
    `two units -> ${joined.length} line(s) in unit order, count ${String(sum)}; both with nothing to read -> ${String(none)}; one null beside one count -> ${split ?? 'accepted'}; the closing unit's worker absent -> ${gone ?? 'accepted'}`,
    "issue #395: a split suite is one block of the tally, so its units' lines are put end to end in the order a whole run prints them and its count is theirs; a unit that did not run beside one that did is not a skipped suite",
  );

  // Issue #500: the parent read the flags it knew and ignored every other word, so `--suite assemble` and `--only tree`
  // each ran every suite. Each command line below is run in a child process, which must refuse it by name and exit EX_USAGE
  // before a single section opens; the judges are held to forged runs of the old behaviour, which they must refuse.
  const child = (args: readonly string[], timeout: number): ChildRun => {
    const c = spawnSync(process.execPath, [join(ROOT, 'selftest.ts'), ...args], { encoding: 'utf8', maxBuffer: 1 << 26, timeout, killSignal: 'SIGKILL' });
    return { status: c.status, stdout: c.stdout ?? '', stderr: c.stderr ?? '' };
  };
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
  const named = 'png';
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

  tallyPrefixCase(say);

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
  const greenAgree = summaryAgreementFaults(greenDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);

  const holeTally = buildSyntheticFullTally(true);
  const holePrinted: string[] = [];
  printGreenSummary(holeTally, (l) => holePrinted.push(l));
  const holeDoc = buildSummaryJson(holeTally, null, [], 0);
  const holeAgree = summaryAgreementFaults(holeDoc, holeTally, holePrinted.join('\n'), '', 0);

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
      partialJsonAgree = summaryAgreementFaults(partialDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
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
  const blinkAgree = summaryAgreementFaults(blinkDoc, blinkTally, '', '', 0);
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
  const plantSuiteFaults = summaryAgreementFaults(plantSuiteDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantTotalsDoc: SelftestSummaryJson = {
    ...greenDoc,
    totals: { ...greenDoc.totals, controls: greenDoc.totals.controls + 1, failed: 1 },
  };
  const plantTotalsFaults = summaryAgreementFaults(plantTotalsDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantMissingHoleDoc: SelftestSummaryJson = {
    ...holeDoc,
    totals: { ...holeDoc.totals, holes: 0 },
    holes: [],
  };
  const plantMissingHoleFaults = summaryAgreementFaults(plantMissingHoleDoc, holeTally, holePrinted.join('\n'), '', 0);
  const plantForgedBlinkHoleDoc: SelftestSummaryJson = {
    ...blinkDoc,
    totals: { ...blinkDoc.totals, holes: 1 },
    holes: [{ suite: 'rig', name: 'RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK', reason: 'BLINK_NO_HOLE: PASS' }],
  };
  const plantForgedBlinkHoleFaults = summaryAgreementFaults(plantForgedBlinkHoleDoc, blinkTally, '', '', 0);
  const plantPartialExitDoc: SelftestSummaryJson | null =
    partialDoc === null ? null : { ...partialDoc, exit: 0, partial: false, only: null };
  const plantPartialExitFaults =
    plantPartialExitDoc === null ? [] : summaryAgreementFaults(plantPartialExitDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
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
  const peakLine = (bytes: number): string => `selftest peak (stderr, never tallied): self_max_rss_kib=1; family_rss_bytes=${bytes}; interval_ms=200; samples=2; unreadable_proc_entries=0; method=linux-proc-status-summed-rss`;
  const unavailablePeak = 'selftest peak (stderr, never tallied): self_max_rss_kib=1; family RSS unavailable; Linux /proc is required';
  say('RT18_THE_FAMILY_PEAK_BOUNDARY_IS_INCLUSIVE_AND_UNAVAILABLE_IS_NEVER_PASS',
    selftestPeakVerdict([peakLine(SELFTEST_FAMILY_LIMIT_BYTES)]).status === 'pass' &&
      selftestPeakVerdict([peakLine(SELFTEST_FAMILY_LIMIT_BYTES + 1)]).status === 'fail' &&
      selftestPeakVerdict([unavailablePeak]).status === 'skip' &&
      selftestPeakVerdict([]).status === 'skip' &&
      selftestPeakVerdict(['family_rss_bytes=1']).status === 'fail' &&
      selftestPeakVerdict([unavailablePeak, peakLine(SELFTEST_FAMILY_LIMIT_BYTES + 1)]).status === 'fail' &&
      defaultSelftestWorkers(1) === 1 && defaultSelftestWorkers(20) === 2,
    '6 GiB equality PASS; +1 B FAIL; missing /proc SKIP; malformed FAIL; one over-limit shard stays red even beside an unavailable shard; default min(cores,2)',
    'issue #762: the run reads its family receipt, including every shard, rather than treating parent-only RSS or an unavailable measurement as green');

  if (process.platform !== 'linux' || !existsSync('/proc/self/stat')) {
    console.log('  SKIP  RT19_A_TOUCHED_CHILD_MAKES_THE_FIXTURE_PEAK_VERDICT_RED: Linux /proc is required');
  } else {
    // Fixture-only ceiling: this tests the production verdict path, not the machine's 6 GiB limit.
    const fixtureCeiling = 64 * 1024 ** 2;
    const fixtureAllocation = 128 * 1024 ** 2;
    // An isolated small sampler avoids this large file's own resident code dominating the fixture.
    const fixture = `import {existsSync,readFileSync,readdirSync} from 'node:fs';\n` +
      `import {spawn} from 'node:child_process';\n` +
      familyRows.toString() + '\n' + selftestFamilyRss.toString() + '\n' + selftestPeakFinish.toString() + '\n' + startSelftestPeak.toString() + '\n' +
      `const healthy=startSelftestPeak(); await new Promise(r=>setTimeout(r,450)); healthy();\n` +
      `const planted=startSelftestPeak(); const child=spawn(process.execPath,['-e',${JSON.stringify(`const held=new Uint8Array(${fixtureAllocation}); held.fill(7); console.log('TOUCHED_128_MIB'); setTimeout(()=>console.log(held[0]+held[held.length-1]),650);`)}],{stdio:['ignore','pipe','inherit']});\n` +
      `let touched=''; child.stdout.on('data',b=>touched+=b); const code=await new Promise(r=>child.on('close',r)); planted(); if(code!==0||!touched.includes('TOUCHED_128_MIB'))process.exit(1);\n`;
    const plantedRun = spawnSync(process.execPath, ['-e', fixture], { encoding: 'utf8', timeout: 15000 });
    const receipts = plantedRun.stderr.split('\n').filter((line) => line.startsWith('selftest peak (stderr, never tallied):'));
    const healthyVerdict = selftestPeakVerdict(receipts.slice(0, 1), fixtureCeiling);
    const plantedVerdict = selftestPeakVerdict(receipts.slice(1), fixtureCeiling);
    say('RT19_A_TOUCHED_CHILD_MAKES_THE_FIXTURE_PEAK_VERDICT_RED',
      plantedRun.status === 0 && receipts.length === 2 && healthyVerdict.status === 'pass' && plantedVerdict.status === 'fail',
      `fixture-only ceiling ${fixtureCeiling} B, touched child ${fixtureAllocation} B held 650 ms; healthy: ${healthyVerdict.status} ${healthyVerdict.detail}; plant: ${plantedVerdict.status} ${plantedVerdict.detail}; child exit ${plantedRun.status}`,
      'same sampler, emitted peak-line reader and verdict as the real run; a real child allocation crosses a fixture-only ceiling without consuming the 6 GiB slot; this is not a >6 GiB allocation test');
  }
  const verdict = selftestPeakVerdict(peakLines?.() ?? []);
  if (verdict.status === 'skip') console.log(`  SKIP  RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT: ${verdict.detail}`);
  else say('RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT', verdict.status === 'pass', verdict.detail,
    'the sampled family peak belongs to this run or every recorded shard; above 6 GiB is red; no Linux /proc measurement is SKIP, never PASS');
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

/** What a child run of this file left: its exit, and everything it printed. */
interface ChildRun {
  status: number | null;
  stdout: string;
  stderr: string;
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

/** How many case groups each case-group suite registers, for a control's detail. */
function caseGroupClause(): string {
  return Object.entries(CASE_GROUP_UNITS).map(([key, groups]) => `${key} uses ${groups.length} case groups`).join(', ');
}

const SUMMARY_CLAUSE_SUITES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['raster-op', ['raster-components', 'raster-morph', 'raster-blur', 'raster-resize', 'raster-warp', 'raster-poly', 'raster-composite']],
  ['codec', ['png']],
  ['wrapper-reader', ['layers-wrapper']],
  ['PSD-reader', ['layers-psd']],
  ['config', ['config']],
  ['parts.json', ['parts']],
  ['sheet', ['sheet']],
  ['CLI', ['cli']],
  ['assemble', ['assemble']],
  ['plausibility', ['plausibility']],
  ['propose', ['propose']],
  ['keypoints', ['keypoints']],
  ['painting', ['painting']],
  ['structure', ['structure']],
  ['diagnostics', ['diagnostics']],
  ['rig', ['rig']],
  ['chain-inherit', ['chain-inherit']],
  ['contour-mesh', ['contour']],
  ['contour-wiring', ['contour-wiring']],
  ['auto-mesh', ['auto-mesh']],
  ['check', ['check']],
  ['requirements', ['requirements']],
  ['fixed-skeleton', ['fixed-skeleton']],
  ['setup-painting', ['setup-painting']],
  ['boundary-colour', ['boundary-colour']],
  ['behind-seams', ['behind-seams']],
  ['loop-encoder', ['loop']],
  ['skeleton', ['skeleton']],
  ['inputs', ['inputs']],
  ['fetch-examples', ['fetch-examples']],
  ['prompt', ['prompt']],
  ['comfy-adapter', ['comfy']],
  ['build', ['build']],
  ['scene', ['scene']],
  ['tree', ['tree']],
  ['tally', ['run-tally']],
  ['corpus', ['corpus']],
  ['example-propose', ['propose-corpus']],
  ['assemble-example', ['assemble-examples']],
  ['example-inputs', ['inputs-examples']],
  ['example-auto-mesh', ['auto-mesh-examples']],
  ['example-chain', ['chain']],
  ['readme-loop', ['readme-loop']],
];

/** Where a `SelftestSummaryJson` disagrees with its `RunTally`, the printed summary/PARTIAL lines, or the exit code (issue #725). */
export function summaryAgreementFaults(
  doc: SelftestSummaryJson,
  tally: RunTally | null,
  printedOut: string,
  printedErr: string,
  expectedExit: number | null,
): string[] {
  const faults: string[] = [];
  if (doc.spec !== SUMMARY_JSON_SPEC) faults.push(`summary JSON spec=${JSON.stringify(doc.spec)}, required ${JSON.stringify(SUMMARY_JSON_SPEC)}`);
  if (doc.tool !== SUMMARY_JSON_TOOL) faults.push(`summary JSON tool=${JSON.stringify(doc.tool)}, required ${JSON.stringify(SUMMARY_JSON_TOOL)}`);
  if (expectedExit !== null && doc.exit !== expectedExit) {
    faults.push(`summary JSON exit=${doc.exit} disagrees with process exit ${expectedExit}`);
  }
  const bySuite = new Map(doc.suites.map((s) => [s.suite, s]));
  const sumControls = doc.suites.reduce((sum, s) => sum + s.controls, 0);
  const sumPassed = doc.suites.reduce((sum, s) => sum + s.passed, 0);
  const sumFailed = doc.suites.reduce((sum, s) => sum + s.failed, 0);
  const sumSkipped = doc.suites.reduce((sum, s) => sum + s.skipped, 0);
  const ranSuites = doc.suites.filter((s) => s.ran).map((s) => s.suite);
  const unranSuites = doc.suites.filter((s) => !s.ran).map((s) => s.suite);
  if (doc.totals.suites !== doc.suites.length) faults.push(`summary JSON totals.suites=${doc.totals.suites} disagrees with suites.length=${doc.suites.length}`);
  if (doc.totals.ran !== ranSuites.length) faults.push(`summary JSON totals.ran=${doc.totals.ran} disagrees with ran suite count ${ranSuites.length}`);
  if (doc.totals.skipped_suites !== unranSuites.length) faults.push(`summary JSON totals.skipped_suites=${doc.totals.skipped_suites} disagrees with unran suite count ${unranSuites.length}`);
  if (doc.totals.controls !== sumControls) faults.push(`summary JSON totals.controls=${doc.totals.controls} disagrees with summed suite controls ${sumControls}`);
  if (doc.totals.passed !== sumPassed) faults.push(`summary JSON totals.passed=${doc.totals.passed} disagrees with summed suite passed ${sumPassed}`);
  if (doc.totals.failed !== sumFailed) faults.push(`summary JSON totals.failed=${doc.totals.failed} disagrees with summed suite failures ${sumFailed}`);
  if (doc.totals.skipped !== sumSkipped || doc.totals.skipped !== doc.skips.length) {
    faults.push(`summary JSON totals.skipped=${doc.totals.skipped} disagrees with summed suite skips ${sumSkipped} and skips.length=${doc.skips.length}`);
  }
  if (doc.totals.holes !== doc.holes.length) faults.push(`summary JSON totals.holes=${doc.totals.holes} disagrees with holes.length=${doc.holes.length}`);

  if (tally !== null) {
    if (doc.totals.controls !== tally.total) {
      faults.push(`summary JSON totals.controls=${doc.totals.controls} disagrees with tally.total=${tally.total}`);
    }
    if (doc.suites.length !== tally.blocks.length) {
      faults.push(`summary JSON has ${doc.suites.length} suite(s); tally has ${tally.blocks.length}`);
    }
    for (let i = 0; i < Math.min(doc.suites.length, tally.blocks.length); i++) {
      const s = doc.suites[i];
      const b = tally.blocks[i];
      const bPassed = b.controls - b.fails;
      if (s.suite !== b.key || s.ran !== b.ran || s.controls !== b.controls || s.passed !== bPassed || s.failed !== b.fails || s.skipped !== b.skips.length) {
        faults.push(
          `suite "${b.key}" summary JSON has ran=${s.ran}, controls=${s.controls}, passed=${s.passed}, failed=${s.failed}, skipped=${s.skipped}; ` +
            `tally has ran=${b.ran}, controls=${b.controls}, passed=${bPassed}, failed=${b.fails}, skipped=${b.skips.length}`,
        );
      }
    }
    const tallyHoles = tally.blocks.flatMap((b) => b.skips.filter((sk) => sk.hole).map((sk) => `${b.key}:${sk.name}`));
    const jsonHoles = doc.holes.map((h) => `${h.suite}:${h.name}`);
    const missingHoles = tallyHoles.filter((h) => !jsonHoles.includes(h));
    const extraHoles = jsonHoles.filter((h) => !tallyHoles.includes(h));
    if (missingHoles.length > 0) faults.push(`summary JSON holes is missing ${missingHoles.length} hole(s) recorded by the tally: ${missingHoles.join(', ')}`);
    if (extraHoles.length > 0) faults.push(`summary JSON holes holds unexpected hole(s) not in the tally: ${extraHoles.join(', ')}`);
  }

  const outLines = printedOut.split('\n').filter((l) => l.trim() !== '');
  const greenLine = outLines.find((l) => l.startsWith('rig-parts selftest: green — ')) ?? null;
  const partialLine = outLines.find((l) => l.startsWith('rig-parts selftest: PARTIAL run ')) ?? null;
  const holeLine = outLines.find((l) => l.startsWith('  ⚠️ HOLE: ')) ?? null;

  if (greenLine !== null) {
    if (doc.partial || doc.only !== null) faults.push(`printed whole-run green summary, but summary JSON has partial=${doc.partial}, only=${JSON.stringify(doc.only)}`);
    const m = /^rig-parts selftest: green — (\d+) control\(s\) over (\d+) suite\(s\): (.+)$/.exec(greenLine);
    if (m === null) {
      faults.push(`printed green summary line did not match expected format: ${JSON.stringify(greenLine)}`);
    } else {
      const printedTotal = Number(m[1]);
      const printedRan = Number(m[2]);
      if (doc.totals.controls !== printedTotal) {
        faults.push(`printed summary total ${printedTotal} control(s) disagrees with summary JSON totals.controls=${doc.totals.controls}`);
      }
      if (doc.totals.ran !== printedRan) {
        faults.push(`printed summary ran ${printedRan} suite(s) disagrees with summary JSON totals.ran=${doc.totals.ran}`);
      }
      const clauseMap = new Map(SUMMARY_CLAUSE_SUITES);
      for (const rawClause of m[3].split(', ')) {
        const cm = /^(?:\+ )?(\d+) (\S+)$/.exec(rawClause);
        if (cm === null) {
          faults.push(`printed summary clause ${JSON.stringify(rawClause)} is not "<count> <label>"`);
          continue;
        }
        const count = Number(cm[1]);
        const label = cm[2];
        const suiteKeys = clauseMap.get(label);
        if (suiteKeys === undefined) {
          faults.push(`printed summary clause ${JSON.stringify(rawClause)} names unknown label ${JSON.stringify(label)}`);
          continue;
        }
        const jsonSum = suiteKeys.reduce((sum, k) => sum + (bySuite.get(k)?.controls ?? 0), 0);
        if (jsonSum !== count) {
          faults.push(`printed summary clause "${rawClause}" (${suiteKeys.join('+')}) disagrees with summary JSON controls=${jsonSum}`);
        }
      }
    }
    const printedHoleSuites =
      holeLine === null
        ? []
        : (/^  ⚠️ HOLE: (.+) did not run, so this run does not cover (?:it|them)\.$/.exec(holeLine)?.[1].split(', ') ?? []);
    if (printedHoleSuites.join(',') !== unranSuites.join(',')) {
      faults.push(`printed HOLE suites [${printedHoleSuites.join(', ')}] disagree with summary JSON unran suites [${unranSuites.join(', ')}]`);
    }
    for (const hs of printedHoleSuites) {
      if (!doc.holes.some((h) => h.suite === hs)) {
        faults.push(`printed HOLE line names "${hs}", which is absent from summary JSON holes`);
      }
    }
  }

  if (partialLine !== null) {
    if (!doc.partial || doc.only === null || doc.only.length === 0) {
      faults.push(`printed PARTIAL line was emitted, but summary JSON has partial=${doc.partial}, only=${JSON.stringify(doc.only)}`);
    }
    const pm = /^rig-parts selftest: PARTIAL run \(--only\) — not a verdict on the tree\. (\d+) suite\(s\) ran \[([^\]]*)\] over (\d+) case line\(s\); (\d+) suite\(s\) were not run \[([^\]]*)\]\./.exec(partialLine);
    if (pm === null) {
      faults.push(`printed PARTIAL line did not match expected format: ${JSON.stringify(partialLine)}`);
    } else {
      const pRanCount = Number(pm[1]);
      const pRanList = pm[2] === '' ? [] : pm[2].split(', ');
      const pCases = Number(pm[3]);
      const pSkipCount = Number(pm[4]);
      const pSkipList = pm[5] === '' ? [] : pm[5].split(', ');
      if (doc.totals.ran !== pRanCount || ranSuites.join(',') !== pRanList.join(',')) {
        faults.push(`printed PARTIAL ran suites (${pRanCount}: [${pRanList.join(', ')}]) disagree with summary JSON (${doc.totals.ran}: [${ranSuites.join(', ')}])`);
      }
      if (doc.totals.controls !== pCases) {
        faults.push(`printed PARTIAL case count ${pCases} disagrees with summary JSON totals.controls=${doc.totals.controls}`);
      }
      if (doc.totals.skipped_suites !== pSkipCount || unranSuites.join(',') !== pSkipList.join(',')) {
        faults.push(`printed PARTIAL skipped suites (${pSkipCount}) disagree with summary JSON (${doc.totals.skipped_suites})`);
      }
    }
  }

  if (printedErr.includes('control(s) failed') && doc.totals.failed === 0) {
    faults.push('stderr reported failed controls, but summary JSON totals.failed=0');
  }
  return faults;
}
