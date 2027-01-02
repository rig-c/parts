import { availableParallelism } from 'node:os';
import { validValidationStreams, type ValidationStream } from '../../fixtures/validation_cache.ts';
import { measurementPayloadValid, type FamilyPeak, type PhaseRecord } from '../../scripts/selftest_measure.ts';

/** Shape of one unit's measurement payload as recorded in a shard JSON. */
export interface ShardUnitMeasurement {
  spec: 'rig-parts-selftest-unit/1';
  suite: string;
  unit: string;
  caseIds: string[];
  profile: { platform: string; arch: string; runtime: string; jobs: number; cores: number; intervalMs: number } | { status: 'UNMEASURED' };
  family: FamilyPeak;
  phases: PhaseRecord | { status: 'UNMEASURED' };
  error?: string;
}

/** A finished worker child as recorded in a shard JSON. */
export interface ShardWorkerRun {
  key: string;
  status: number | null;
  /** The signal that ended the worker, when one did (issue #977); a record written before #977 has none. */
  signal?: string | null;
  stdout: string;
  stderr: string;
  result: string | null;
  measurement?: ShardUnitMeasurement;
}

/** One unit's worker as a shard recorded it: the run, and when its worker started and ended, in ms from the shard's start. */
export interface RecordedUnit extends ShardWorkerRun {
  began: number;
  ended: number;
}

/** One shard's record, as `--record` writes it and `--merge` reads it. */
export interface ShardRecord {
  spec: string;
  shard: string;
  jobs: number;
  cores: number;
  peakLine?: string;
  producerStreams?: ValidationStream[];
  units: RecordedUnit[];
}

export const SHARD_RECORD_SPEC = 'rig-parts-selftest-shard/2';
export const LEGACY_SHARD_RECORD_SPEC = 'rig-parts-selftest-shard/1';

/**
 * Each worker's wall time, for the run's log (issue #395: the CI log carried no per-suite time, so which suites hold
 * the job's minutes could not be read off it). Written to stderr only: the tally observes stdout, nothing compares
 * stderr, and a time is the one thing two runs of the same tree never agree on.
 */
export function workerClockText(keys: readonly string[], clock: ReadonlyMap<string, readonly [number, number]>, jobs: number, wallMs: number): string {
  const s = (ms: number): string => (ms / 1000).toFixed(1);
  const lines = [`selftest clock (stderr, never tallied): ${jobs} worker(s) at once on ${availableParallelism()} available core(s); every worker done at ${s(wallMs)} s`];
  for (const key of keys) {
    const at = clock.get(key);
    lines.push(at === undefined ? `  clock  ${key}  no worker finished` : `  clock  ${key}  ${s(at[1] - at[0])} s  (+${s(at[0])} .. +${s(at[1])})`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Where a partition of the run's units into shards is not every unit once (issue #395): a unit in no shard, a unit
 * placed twice, a name that is no unit, a shard named twice, a shard with no unit. Empty is agreement.
 */
export function shardFaults(shards: ReadonlyArray<readonly [string, readonly string[]]>, units: readonly string[]): string[] {
  const faults: string[] = [];
  const names = shards.map(([n]) => n);
  const twiceNamed = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  if (twiceNamed.length > 0) faults.push(`the shard(s) ${twiceNamed.map((n) => `"${n}"`).join(', ')} are named twice`);
  for (const [n, us] of shards) if (us.length === 0) faults.push(`the shard "${n}" holds no unit`);
  const placed = shards.flatMap(([n, us]) => us.map((u) => [n, u] as const));
  for (const u of units) {
    const at = placed.filter(([, x]) => x === u).map(([n]) => `"${n}"`);
    if (at.length === 0) faults.push(`the unit "${u}" is in no shard, so a sharded run would never run it`);
    if (at.length > 1) faults.push(`the unit "${u}" is placed ${at.length} times (shard ${at.join(', ')}), so a sharded run would run it ${at.length} times`);
  }
  const unknown = placed.filter(([, u]) => !units.includes(u));
  if (unknown.length > 0) faults.push(`the shard entr(ies) ${unknown.map(([n, u]) => `"${u}" in shard "${n}"`).join(', ')} are no unit of this run`);
  return faults;
}

export function validMeasurementProfile(profile: ShardUnitMeasurement['profile']): boolean {
  if (typeof profile !== 'object' || profile === null) return false;
  if ('status' in profile) return profile.status === 'UNMEASURED';
  return typeof profile.platform === 'string' && typeof profile.arch === 'string' && typeof profile.runtime === 'string' &&
    Number.isSafeInteger(profile.jobs) && profile.jobs > 0 && Number.isSafeInteger(profile.cores) && profile.cores > 0 &&
    profile.intervalMs === 200;
}

/** A shard record read from its text, or what is wrong with it. */
export function parseShardRecord(
  text: string,
  unitMark: string,
  unitMeasurement: (run: ShardWorkerRun) => ShardUnitMeasurement,
): ShardRecord | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return 'not JSON';
  }
  if (typeof raw !== 'object' || raw === null) return 'not a JSON object';
  const r = raw as Partial<ShardRecord>;
  if (r.spec !== SHARD_RECORD_SPEC && r.spec !== LEGACY_SHARD_RECORD_SPEC) return `spec ${JSON.stringify(r.spec ?? null)}; one of "${LEGACY_SHARD_RECORD_SPEC}" or "${SHARD_RECORD_SPEC}" is required`;
  if (typeof r.shard !== 'string' || typeof r.jobs !== 'number' || typeof r.cores !== 'number' || !Array.isArray(r.units)) return 'shard, jobs, cores or units is absent or of the wrong type';
  if (r.peakLine !== undefined && typeof r.peakLine !== 'string') return 'peakLine is not a string';
  if (r.producerStreams !== undefined && !validValidationStreams(r.producerStreams)) return 'producerStreams does not account for its producer rows';
  if (r.producerStreams?.some(stream => stream.shard !== 'shard-' + r.shard)) return 'producerStreams names another shard';
  for (const u of r.units as unknown[]) {
    const x = (typeof u === 'object' && u !== null ? u : {}) as Partial<RecordedUnit>;
    const ok =
      typeof x.key === 'string' &&
      (x.status === null || typeof x.status === 'number') &&
      (x.signal === undefined || x.signal === null || typeof x.signal === 'string') &&
      typeof x.stdout === 'string' &&
      typeof x.stderr === 'string' &&
      (x.result === null || typeof x.result === 'string') &&
      typeof x.began === 'number' &&
      typeof x.ended === 'number';
    if (!ok) return `the unit entry ${JSON.stringify(x.key ?? null)} lacks one of key, status, stdout, stderr, result, began and ended, or holds one of the wrong type`;
    if (x.measurement === undefined && r.spec === SHARD_RECORD_SPEC) return `the unit entry ${JSON.stringify(x.key)} lacks its required measurement`;
    if (x.measurement === undefined) x.measurement = unitMeasurement(x as RecordedUnit);
    if (typeof x.measurement !== 'object' || x.measurement === null ||
      x.measurement.spec !== 'rig-parts-selftest-unit/1' || x.measurement.unit !== x.key ||
      x.measurement.suite !== x.key?.split(unitMark)[0] ||
      !Array.isArray(x.measurement.caseIds) || !x.measurement.caseIds.every(id => typeof id === 'string') ||
      x.measurement.caseIds.join('\n') !== unitMeasurement(x as RecordedUnit).caseIds.join('\n') ||
      !validMeasurementProfile(x.measurement.profile) ||
      !measurementPayloadValid(x.measurement.family, x.measurement.phases)) return `the unit entry ${JSON.stringify(x.key)} has an invalid measurement payload or unit identity`;
  }
  return r as ShardRecord;
}

/**
 * Where a set of shard records is not one run of every unit once (issue #395): a shard with no record or with two, a
 * record for no shard, a record whose units are not its shard's, and — across every record — a unit recorded by no
 * shard or by two, and a recorded unit that is no unit of this run. Empty is agreement, and only then does the merge
 * replay anything.
 */
export function recordFaults(records: readonly ShardRecord[], shards: ReadonlyArray<readonly [string, readonly string[]]>, units: readonly string[]): string[] {
  const faults: string[] = [];
  for (const [n] of shards) {
    const count = records.filter((r) => r.shard === n).length;
    if (count === 0) faults.push(`the shard "${n}" left no record`);
    if (count > 1) faults.push(`the shard "${n}" left ${count} records`);
  }
  for (const r of records) {
    const def = shards.find(([n]) => n === r.shard);
    if (def === undefined) {
      faults.push(`a record names the shard "${r.shard}", which is no shard of this run`);
      continue;
    }
    const ran = r.units.map((u) => u.key);
    if ([...ran].sort().join('\n') !== [...def[1]].sort().join('\n')) faults.push(`the shard "${r.shard}" recorded ${ran.join(', ') || 'no unit'}, not its units ${def[1].join(', ')}`);
  }
  const recorded = records.flatMap((r) => r.units.map((u) => [r.shard, u.key] as const));
  for (const u of units) {
    const by = recorded.filter(([, k]) => k === u).map(([s]) => `"${s}"`);
    if (by.length === 0) faults.push(`the unit "${u}" was recorded by no shard, so nothing it would have printed was read`);
    if (by.length > 1) faults.push(`the unit "${u}" was recorded ${by.length} times (shard ${by.join(', ')}), so its lines would be counted ${by.length} times`);
  }
  const strangers = [...new Set(recorded.map(([, k]) => k).filter((k) => !units.includes(k)))];
  if (strangers.length > 0) faults.push(`the record(s) hold ${strangers.map((k) => `"${k}"`).join(', ')}, which are no unit of this run`);
  return faults;
}
