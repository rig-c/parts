import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  validationProducerReceipt,
  type ValidationStream,
  validationStreams,
  validationStreamSummary,
} from '../../fixtures/validation_cache.ts';
import {
  type FamilyPeak,
  familyRows,
  measurementPayloadValid,
  phaseRecord,
  unmeasuredFamily,
} from '../../scripts/selftest_measure.ts';
import {
  LEGACY_SHARD_RECORD_SPEC,
  ROOT,
  SELFTEST_FAMILY_LIMIT_BYTES,
  SHARDS,
  SHARD_RECORD_SPEC,
  SUITES,
  defaultSelftestWorkers,
  parseShardRecord,
  recordFaults,
  runUnits,
  selftestFamilyRss,
  selftestPeakFinish,
  selftestPeakVerdict,
  shardFaults,
  startSelftestPeak,
  temp,
  unitMeasurement,
  type FixtureCaseReporter,
  type ShardRecord,
  type UnitMeasurement,
} from '../../selftest.ts';
import { type counter, threw } from '../support.ts';
import { caseGroupClause } from './run-tally-shards.ts';

export function runPeakControls(peakLines: (() => readonly string[]) | null, say: ReturnType<typeof counter>['say']): void {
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
}

export function runUnitMeasurementControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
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
export function runValidationProducerControls(say: FixtureCaseReporter): void {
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
