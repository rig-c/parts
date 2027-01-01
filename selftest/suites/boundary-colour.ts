import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOUNDARY_COLOUR_CODE, BOUNDARY_COLOUR_LINE, measureBoundaryColour } from '../../src/boundarycolour.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import type { Problem } from '../../src/errors.ts';
import type { PartsFile } from '../../src/parts.ts';
import { writePng } from '../../src/raster/png.ts';
import { runBoundaryColourChecks } from '../../tools/check_boundary_colour.ts';
import { runSourceExposureChecks } from '../../tools/check_source_exposure.ts';
import { counter, section } from '../support.ts';

type BoundaryColourSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'],
    name: string,
    id: typeof BOUNDARY_COLOUR_LINE,
    failed: string,
    control: string,
    expected: 'PASS' | 'undeclared',
  ) => void;
};

function runBoundaryScanControls(dir: string, say: ReturnType<typeof counter>['say']): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'skeleton.json'), '{}');
  writeFileSync(join(dir, 'skeleton.atlas'), '');
  const inputFor = (width: number) => {
    const names = ['zulu', 'alpha', 'beta'];
    for (const name of names) writePng(join(dir, `${name}.png`), {
      width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]),
    });
    const pieces = names.map(slot => ({ kind: 'region', slot, page: slot, texture: { artUvs: [] } }));
    const frame = { pieces, attachments: names.map(slot => ({ slot, attachment: slot })) };
    const isReference = (piece: { page: string }) => piece.page.startsWith('boundary-colour:');
    const pixels = (reference: boolean) => ({ data: new Uint8Array([false, true, true, false].flatMap(light =>
      reference ? [0, 0, light ? 10 : 0, 255] : [light ? 40 : 0, light ? 150 : 100, 0, 255])) });
    const api = {
      loadCandidate: () => ({ choice: null, pages: new Map() }),
      throughPoser: (_choice: unknown, read: () => unknown) => ({ value: read() }),
      sampleSetupPose: () => [frame],
      sampleAnimation: () => [],
      projector: () => null,
      renderFrame: (drawn: typeof frame) => pixels(isReference(drawn.pieces[0])),
      pageFor: () => null,
      rasterisePiece: (_page: unknown, piece: typeof pieces[number], _project: unknown, _vp: unknown,
        paint: (x: number, y: number, r: number, g: number, b: number, a: number) => void) => {
        const owners = isReference(piece) ? [0, 0, 2, 0] : [0, 1, 0, 0];
        for (let p = 0; p < width * 2; p++) {
          if (names[owners[p]] === piece.slot) paint(p % width, Math.floor(p / width), 0, 0, 0, 255);
        }
      },
    } as unknown as Parameters<typeof measureBoundaryColour>[0];
    const partRecords = names.map(name => ({ name, x: 0, y: 0, w: 1, h: 1 }));
    const input = {
      build: dir, partsDir: dir, imagesDir: dir, fps: 12,
      stage: { x: 0, y: 0, width, height: 2 },
      parts: { parts: partRecords } as PartsFile,
      rig: { skins: { default: Object.fromEntries(names.map(name => [name, { [name]: { image: `${name}.png` } }])) } },
    };
    return (max_step_excess: number) => {
      const problems: Problem[] = [];
      const report = measureBoundaryColour(api, input, { max_step_excess }, problems);
      return { report, problems };
    };
  };

  const square = inputFor(2);
  const accepted = square(40), refused = square(39), column = inputFor(1)(0);
  const first = { parts: ['alpha', 'zulu'], frame: 'setup', at: [0, 0], excess: 40, rendered_step: 50, reference_step: 10 };
  const origin = 'issue #1865: hand-counted right and below neighbours in two 2x2 owner grids';
  say('BK1865_BOUNDARY_SCAN_KEEPS_RIGHT_BEFORE_BELOW_ON_TIES', accepted.report.status === 'PASS' &&
    accepted.report.boundary_pairs === 4 && accepted.problems.length === 0 && JSON.stringify(accepted.report.worst) === JSON.stringify(first),
  JSON.stringify(accepted), origin);
  say('BK1865_REFERENCE_ONLY_BOUNDARY_IS_REFUSED_BELOW_THE_ALLOWANCE', refused.report.status === 'FAIL' &&
    refused.report.over.map(r => r.parts.join('|')).join(',') === 'alpha|zulu,beta|zulu' &&
    refused.report.over.every(r => r.excess === 40 && r.at[0] === 0 && r.at[1] === 0) &&
    refused.problems.map(p => `${p.code} ${p.object}`).join(',') ===
      `${BOUNDARY_COLOUR_CODE} part pair "alpha|zulu",${BOUNDARY_COLOUR_CODE} part pair "beta|zulu"`,
  JSON.stringify(refused), origin);
  say('BK1865_SINGLE_COLUMN_HAS_NO_BOUNDARY_READINGS', column.report.status === 'PASS' &&
    column.report.boundary_pairs === 0 && column.report.worst === null && column.problems.length === 0,
  JSON.stringify(column), 'issue #1865: both offsets equal one on a one-column stage and the right-edge guard historically skips both');
}

function runBoundaryColourSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: BoundaryColourSuiteDependencies): number {
  section('boundary-colour: part-boundary colour step against the rig\'s own pieces, and the source texels a pose exposes');
  const { say, bad } = counter();
  const dir = temp('boundary-colour');
  try {
    runBoundaryScanControls(join(dir, 'scan'), say);
    runBoundaryColourChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #942: the step at every part boundary of the setup and every idle frame against the rig\'s own flat pieces and their rest colours, under a declared allowance only; the stretch and notch plants refused by name'), rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'BK1372_BOUNDARY_COLOUR_NOTCH_FAILS_ITS_OWN_BAR', BOUNDARY_COLOUR_LINE,
      join(dir, 'cli-notch', 'cli', 'check.json'), join(dir, 'declared-clean', 'out', 'check.json'), 'PASS');
    runSourceExposureChecks(join(dir, 'source-exposure'), (name, pass, detail) => say(name, pass, detail,
      'issue #1473: recorded-hidden and undecided source texels a pose shows, read through the renderer on a hand-counted rig; tampered and miscounted maps refused; no map writes nothing'), rigcRunnerAt(suiteRigc(), spawnRigc));
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runBoundaryColourSuite };
