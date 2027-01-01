import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { BEHIND_SEAM_LINE, behindSeamsProblems } from '../../src/behindseams.ts';
import { readBehindFrame } from '../../src/behindseams-frame.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runBehindSeamChecks } from '../../tools/check_behind_seams.ts';
import { API, FRONT, REAR, asFrame, behindFixtureGrid, fixture, plate, rectangle } from '../../tools/check_behind_seams_fixtures.ts';
import { counter, section } from '../support.ts';

type BehindSeamSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'],
    name: string,
    id: typeof BEHIND_SEAM_LINE,
    failed: string,
    control: string,
    expected: 'PASS' | 'undeclared',
  ) => void;
};

function checkCountedRuns(say: ReturnType<typeof counter>['say']): void {
  // Both front pieces have one opaque centre texel. The rear covers the whole padded grid.
  const front = plate(3, 3, FRONT, 0);
  front.set(1, 1, [...FRONT, 255]);
  const pieces = [rectangle('rear', -1, -1, 5, 5), rectangle('a', 0, 0, 3, 3), rectangle('b', 0, 0, 3, 3)];
  const fx = fixture(new Map([['rear', plate(5, 5, REAR)], ['a', front], ['b', front]]), pieces, [pieces]);
  const grid = behindFixtureGrid(fx, fx.setup), { minX, maxY, width, height } = grid.viewport;
  const setup = asFrame(fx.setup), frame = asFrame(fx.frames[0]);
  const pair = { ...fx.pair, pair: 'a|b', declared: [] };
  const input = { pairs: [pair], setup, idle: [frame], rest: fx.rest, pages: fx.pages, stock: null, fps: 12 };
  const cases = [
    { name: 'empty', hits: [], run: 0, status: 'PASS' },
    { name: 'last row', hits: [[4, 4], [2, 4], [1, 4], [3, 4]], run: 4, status: 'PASS' },
    { name: 'last column', hits: [[4, 4], [4, 2], [4, 1], [4, 3]], run: 4, status: 'PASS' },
    { name: 'row wrap plant', hits: [[0, 1], [4, 0], [1, 1], [3, 0], [2, 1]], run: 3, status: 'FAIL' },
  ];
  for (const { name, hits, run, status } of cases) {
    // Plant exact native-grid hit positions in the stock input and tally them with the official raster callbacks.
    const cells = hits.map(([x, y]) => ({ x: minX + (x + 0.5) * grid.cell, y: maxY - (y + 0.5) * grid.cell, setupTop: null, setupUnder: null }));
    const stock = { pair: pair.pair, frames: 1, drawn: 1, banded: 1, gapCovered: [{ index: frame.index, time: frame.time, cell: grid.cell, cells }] };
    const unread: string[] = [];
    const { motion_opened: got } = readBehindFrame(API, input, pair, frame, false, stock, 0, 4, (_, reason) => unread.push(reason), new Map());
    say(`BHS1844_COUNTED_RUN[${name}]`, width === 5 && height === 5 && unread.length === 0 &&
      got.px === hits.length && got.status === status && got.max_spatial_run_cells === run,
    JSON.stringify({ width, height, px: got.px, run: got.max_spatial_run_cells, status: got.status, unread }),
    'Hand-counted native-grid cells. The row-wrap plant has five hits (over allowance four) in two runs of two and three.');
  }
}

function runBehindSeamSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: BehindSeamSuiteDependencies): number {
  section('behind-seams: synthetic rear visibility on the official seam grid');
  const { say, bad } = counter();
  checkCountedRuns(say);
  const dir = temp('behind-seams');
  try {
    const pair = { part: 'a', neighbour: 'b' };
    const valid = behindSeamsProblems({ threshold: 0, pairs: [pair] }, 'spec');
    const plants: Array<[unknown, string]> = [
      [Object.create({ threshold: 0 }), 'spec.threshold'],
      [{ pairs: [Object.create(pair)] }, 'spec.pairs[0].part'],
      [{ pairs: new Array<unknown>(1) }, 'spec.pairs[0]'],
    ];
    const refusals = plants.map(([value]) => behindSeamsProblems(value, 'spec'));
    say('BHS1809_OWN_FIELDS_AND_DENSE_PAIRS', valid.length === 0 && plants.every(([, path], i) =>
      refusals[i].some(p => p.code === 'REQUIREMENTS_FIELD' && p.object === path)),
    JSON.stringify({ valid, refusals }), 'An authored threshold and an explicit pair are valid. Inherited values and missing indices supply no declaration.');
    runBehindSeamChecks(dir, (name, ok, detail) => say(name, ok, detail,
      'Hand-computable blocks; official grid, raster callbacks, attachment transport and declared checkStage wiring.'),
    rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'BHS1372_BEHIND_PART_SEAM_FAILURE_HAS_ITS_OWN_BAR_ID', BEHIND_SEAM_LINE,
      join(dir, 'pipeline', 'declared-mutant', 'check.json'), join(dir, 'pipeline', 'undeclared', 'check.json'), 'undeclared');
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runBehindSeamSuite };
