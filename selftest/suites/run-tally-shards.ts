import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CASE_GROUP_UNITS,
  END_UNIT,
  LEGACY_SHARD_RECORD_SPEC,
  MERGE_FLAG,
  ROOT,
  SHARDS,
  SHARD_RECORD_SPEC,
  SPLIT_SUITES,
  UNIT_MARK,
  parseShardRecord,
  recordFaults,
  replayUnits,
  runUnits,
  shardFaults,
  temp,
  type ShardRecord,
  type WorkerRun,
} from '../../selftest.ts';
import { type counter, threw } from '../support.ts';

/** How many case groups each case-group suite registers, for a control's detail. */
export function caseGroupClause(): string {
  return Object.entries(CASE_GROUP_UNITS).map(([key, groups]) => `${key} uses ${groups.length} case groups`).join(', ');
}

export function runShardControls(keys: string[], say: ReturnType<typeof counter>['say']): void {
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
}
