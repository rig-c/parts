import { rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  BEHIND_SEAM_LINE, BEHIND_SEAM_UNMEASURED_CODE, behindSeamsProblems, behindTurnPlan, measureBehindSeamFrames,
  type BehindSeamsFramesInput,
} from '../../src/behindseams.ts';
import { readBehindFrame } from '../../src/behindseams-frame.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import type { Problem } from '../../src/errors.ts';
import { runBehindSeamChecks } from '../../tools/check_behind_seams.ts';
import {
  API, FRONT, REAR, asFrame, behindFixtureGrid, behindMotionFixture, fixture, inputOf, plate, rectangle, stockOf,
} from '../../tools/check_behind_seams_fixtures.ts';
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

function checkMotionSetupBinding(say: ReturnType<typeof counter>['say']): void {
  const fx = behindMotionFixture();
  const input = inputOf(fx), pair = input.pairs[0], frame = input.idle[1];
  const setup = asFrame(fx.setup);
  const swapped = { ...setup, attachments: fx.setup.attachments.map(a => a.slot === pair.b ? { ...a, attachment: 'other' } : a) };
  const rearInFront = { ...setup, attachments: [fx.setup.attachments[1], fx.setup.attachments[0], fx.setup.attachments[2]] };
  const read = (ref: typeof setup) => {
    const unread: string[] = [];
    const { motion_opened: got } = readBehindFrame(API, { ...input, setup: ref }, pair, frame, false, input.stock?.[0], 0, 0,
      (_, reason) => unread.push(reason), new Map());
    return { px: got.px, status: got.status, unread };
  };
  const good = read(setup), wrongAttachment = read(swapped), wrongOrder = read(rearInFront);
  const reason = 'stock transported setup-overlap support cannot be bound to the actually drawn setup pair strictly in front of the complete rear set';
  say('BHS1877_MOTION_CELLS_BIND_TO_THE_DRAWN_SETUP_PAIR_AND_REAR_ORDER',
    good.status === 'FAIL' && good.px === 12 && good.unread.length === 0 &&
      [wrongAttachment, wrongOrder].every(result => result.status === 'SKIP' && result.px === 0 &&
        result.unread.length === good.px && result.unread.every(detail => detail === reason)),
    JSON.stringify({ good, wrongAttachment, wrongOrder }),
    'The peak opens two rows across six columns. Swapping the setup drawing or moving a rear slot in front keeps a refusal for every candidate cell.');
}

function checkSeamInputBoundaries(say: ReturnType<typeof counter>['say']): void {
  const shared = behindMotionFixture(true);
  const input = inputOf(shared);
  const pair = input.pairs[0];
  const turn = {
    poses: [{ name: 'endpoint', values: { dial: -1 } }],
    frames: [input.idle[0]], setup: input.setup, rest: input.rest,
    stock: stockOf({ ...shared, frames: [shared.frames[0]] }),
  };
  const controlInput = { ...input, turn };
  const sparseIdle = [...input.idle], sparsePoses = [...turn.poses];
  Reflect.deleteProperty(sparseIdle, '0');
  Reflect.deleteProperty(sparsePoses, '0');
  const plants: Array<[BehindSeamsFramesInput, string, string]> = [
    [{ ...controlInput, pairs: [pair, { ...pair, a: pair.b, b: pair.a, pair: 'b|a' }] }, 'b|a (selection)', 'pairs[1] duplicates selected motion seam pair at pairs[0]'],
    [{ ...controlInput, idle: sparseIdle }, 'a|b (idle)', 'idle[0] has no own frame'],
    [{ ...controlInput, turn: { ...turn, poses: sparsePoses } }, `${BEHIND_SEAM_LINE} (turn)`, 'turn.poses[0] has no own pose'],
  ];
  // JSON round-trips turn holes into explicit nulls. Both must be refused before dereferencing the sample.
  const nullAtStart = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    Reflect.set(copy, 0, null);
    return copy;
  };
  plants.push(
    [{ ...controlInput, pairs: nullAtStart(input.pairs) }, `${BEHIND_SEAM_LINE} (selection)`, 'pairs[0] has no own selected motion seam pair'],
    [{ ...controlInput, idle: nullAtStart(input.idle) }, 'a|b (idle)', 'idle[0] has no own frame'],
    [{ ...controlInput, turn: { ...turn, poses: nullAtStart(turn.poses) } }, `${BEHIND_SEAM_LINE} (turn)`, 'turn.poses[0] has no own pose'],
  );
  const read = (samples: BehindSeamsFramesInput) => {
    const problems: Problem[] = [];
    const result = measureBehindSeamFrames(API, samples, { threshold: 0, turn: true }, problems);
    return { status: result.status, turn: result.turn?.status, problems };
  };
  const control = read(controlInput);
  const refusals = plants.map(([samples]) => read(samples));
  say('BHS1858_PAIR_AND_POSE_POPULATIONS_ARE_COMPLETE_AND_UNIQUE',
    control.status === 'PASS' && control.turn === 'PASS' && control.problems.length === 0 &&
      plants.every(([, object, detail], i) => refusals[i].status === 'FAIL' && refusals[i].problems.some(problem =>
        problem.code === BEHIND_SEAM_UNMEASURED_CODE && problem.object === object && problem.detail.includes(detail))),
    JSON.stringify({ control, refusals }), 'A complete shared-translation fixture reads green. Reversed selection duplicates and sparse idle or turn inputs leave named holes.');

  const bone = { name: 'dial', x: 0.5 };
  const slider = { name: 'yaw', type: 'slider', animation: 'turn', bone: bone.name, property: 'x', local: true, from: -1, max: 1 };
  const authored = behindTurnPlan({ bones: [bone], constraints: [slider] });
  const inherited = behindTurnPlan({ bones: [Object.assign(Object.create({ x: bone.x }), { name: bone.name })], constraints: [slider] });
  say('BHS1858_TURN_DIAL_SETUP_IS_OWN_DATA', authored.dials[0]?.setup === bone.x &&
    authored.poses.map(pose => pose.values.dial).join(',') === '-1,1' &&
    inherited.poses.length === 0 && inherited.reason === 'turn dial "dial" field x is inherited; an own declaration is required',
  JSON.stringify({ authored, inherited }), 'The same setup value is read when authored and refused when supplied by the bone prototype.');
}

function runBehindSeamSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: BehindSeamSuiteDependencies): number {
  section('behind-seams: synthetic rear visibility on the official seam grid');
  const { say, bad } = counter();
  checkCountedRuns(say);
  checkMotionSetupBinding(say);
  checkSeamInputBoundaries(say);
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
