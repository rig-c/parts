import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measureBoundaryColour } from '../../src/boundarycolour.ts';
import { MOTION_SEAM_LINE, type MotionSeamLine, motionSeamRequired, officialRenderer, readMotionSeamBackground, rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { type Cut, type Limb, loadConfig, type Patch } from '../../src/config.ts';
import { type PartsError, type Problem } from '../../src/errors.ts';
import { readWrapperLayers } from '../../src/layers.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { PAINTING_RUN, type PartsFile, readParts } from '../../src/parts.ts';
import { encodePngBytes, readPng } from '../../src/raster/index.ts';
import { readRequirements } from '../../src/requirements.ts';
import { type RigSpec } from '../../src/rig.ts';

export interface ValidationProbeDependencies {
  readJsonAt: (path: string) => unknown;
  refusals: (run: () => unknown) => PartsError | null;
  codes: (err: PartsError | null) => string;
  layerSetMismatch: (seen: ReadonlySet<string>, expected: PartsFile) => string[];
  planMismatch: (plan: ReadonlyArray<readonly [string, string, string]>, expected: PartsFile, patches?: readonly Patch[], cuts?: readonly Cut[], limbs?: Readonly<Record<string, Limb>>) => string[];
  runCli: (args: string[]) => { status: number; out: string };
  sampleScratchConfig: (file: string, destinationDir?: string) => Record<string, unknown>;
  meshStatsDiffs: (out: string, report: ReadonlyArray<{ part: string; vertices: number; triangles: number; mode?: string }>) => string[];
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
}

export function runValidationReaderProbe(
  deps: ValidationProbeDependencies,
  input: string,
  out: string,
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const { readJsonAt, refusals, codes, layerSetMismatch, planMismatch } = deps;
  mkdirSync(dir, { recursive: true });
  const parts = readParts(join(out, 'parts.json'));
  const cfg = loadConfig(join(input, 'config.json'));
  const seen = new Set<string>();
  let layers = 0;
  for (const run of ['full', 'head']) for (const layer of readWrapperLayers(join(input, 'inputs', 'layers', run)).layers) { seen.add(`${run}:${layer.name}`); layers++; }
  const broken = join(dir, 'missing-png'); cpSync(join(input, 'inputs', 'layers', 'full'), broken, { recursive: true });
  const manifest = readJsonAt(join(broken, 'layers.json')) as { layers: Array<{ name: string }> };
  rmSync(join(broken, 'parts', `${manifest.layers[0].name}.png`));
  const missing = refusals(() => readWrapperLayers(broken));
  say('CO03_SAMPLE_INPUTS_READ_GREEN_AND_A_MISSING_PNG_IS_NAMED', layers > 0 && missing?.problems.some(p => p.code === 'LAYERS_PNG_PRESENT') === true,
    `${layers} layers over two complete runs; missing-PNG defect ${codes(missing)}`, 'the real wrapper reader, with a missing-file defect on an independent input copy');
  const dropped = new Set(seen); dropped.delete('full:topwear');
  const extra = new Set([...seen, 'head:earwear']);
  say('CO04_SAMPLE_LAYER_SET_MATCHES_PARTS_AND_DROPPED_OR_EXTRA_LAYERS_ARE_NAMED',
    layerSetMismatch(seen, parts).length === 0 && layerSetMismatch(dropped, parts).length > 0 && layerSetMismatch(extra, parts).length > 0,
    `${seen.size} layer identities; actual ghost/from comparison ${layerSetMismatch(seen, parts).join('; ') || 'equal'}; dropped and extra defects refused`, 'input readers and the gated producer independently account for every input layer');
  const plan = cfg.assemble.plan;
  const wrong = plan.map(row => row[0] === 'face' ? [row[0], row[1], 'nose'] as const : row);
  const planOf = (entries: ReadonlyArray<readonly [string, string, string]>, wanted: PartsFile = parts, patches: readonly Patch[] = cfg.assemble.patches ?? [], limbs = cfg.limbs ?? {}): string[] => planMismatch(entries, wanted, patches, cfg.assemble.cuts ?? [], limbs);
  say('CO05_SAMPLE_PLAN_MATCHES_PARTS_AND_WRONG_TAG_OR_MISSING_LIMBS_ARE_NAMED',
    planOf(plan).length === 0 && planOf(wrong).length > 0 && planOf(plan, parts, [], {}).length > 0,
    `actual plan ${planOf(plan).join('; ') || 'equal'}; wrong tag ${planOf(wrong).join('; ')}; omitted limbs ${planOf(plan, parts, [], {}).join('; ')}`, 'the plan reader uses the stage draw order and derives the limb pieces from the declared limbs');
  const face = parts.parts.find(part => part.name === 'face');
  if (face === undefined) throw new Error('validation patch control needs its face record');
  const at = parts.parts.indexOf(face);
  const patched: PartsFile = { ...parts, parts: [...parts.parts.slice(0, at), { ...face, name: 'gap', from: `${PAINTING_RUN}:gap` }, ...parts.parts.slice(at)] };
  const patch: Patch = { name: 'gap', box: [face.x, face.y, face.x + face.w, face.y + face.h], alpha: 'box', draw: { before: 'face' } };
  const unknown: PartsFile = { ...patched, parts: [...patched.parts, { ...face, name: 'earwear', from: 'head:earwear' }] };
  say('EX01_SAMPLE_PAINTING_PATCH_HAS_ITS_DRAW_POSITION_AND_IS_NOT_A_LAYER',
    planOf(plan, patched, [patch]).length === 0 && planOf(plan, patched, [{ ...patch, draw: 'front' }]).length > 0 &&
      planOf(plan, patched, []).length > 0 && planOf(plan, patched, [{ ...patch, name: 'other' }]).length > 0 &&
      layerSetMismatch(seen, patched).length === 0 && layerSetMismatch(seen, unknown).some(line => line.includes('earwear <- head:earwear')),
    'face-record-derived painting patch: before-face agrees; front/absent/wrong-name defects refused; painting is no layer, an unseen source still is', 'the comparator controls use the sample records; no patch image is generated and no art is cut');
}

export function runValidationStatsProbe(
  deps: ValidationProbeDependencies,
  input: string,
  out: string,
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const { readJsonAt, runCli, sampleScratchConfig, meshStatsDiffs } = deps;
  mkdirSync(dir, { recursive: true });
  const expected = readJsonAt(join(out, 'rig', 'mesh_report.json')) as Array<{ part: string; vertices: number; triangles: number; mode?: string }>;
  const started = performance.now();
  const stats = runCli(['mesh-stats', '--config', join(input, 'config.json'), '--parts', out]);
  const ms = performance.now() - started;
  const raw = sampleScratchConfig(join(input, 'config.json'), dir);
  const torso = (raw.meshes as Record<string, Record<string, unknown>>).topwear;
  const contour = torso.contour as { spacing: number }; delete torso.contour; torso.grid = contour.spacing / 2;
  const config = join(dir, 'lattice.json'); writeFileSync(config, JSON.stringify(raw));
  const lattice = runCli(['mesh-stats', '--config', config, '--parts', out]);
  const wrongStats = meshStatsDiffs(lattice.out, expected);
  say('MS05_SAMPLE_GRID_AND_CONTOUR_COUNTS_MATCH_THE_GATED_REPORT_AND_WRONG_MODE_IS_NAMED',
    stats.status === 0 && meshStatsDiffs(stats.out, expected).length === 0 && lattice.status === 0 && wrongStats.some(line => line.includes('mode')) && wrongStats.some(line => line.includes('triangles')),
    `${stats.out.trim().replaceAll('\n', ' | ')}; planted lattice: ${wrongStats.join('; ')}`, 'the real CLI counts every configured mesh; its mode/count/total comparator rejects the wrong mode');
  const quick = (elapsed: number): boolean => elapsed < 5000;
  say('MS06_SAMPLE_MESH_STATS_RUNS_UNDER_5_S', stats.status === 0 && quick(ms) && !quick(5001), `${ms.toFixed(3)} ms including Bun; bound 5000 ms; planted 5001 ms refused by the same predicate`, 'ordinary-pool CLI wall clock, unchanged five-second bar');
}

export function runValidationBoundaryProbe(
  deps: ValidationProbeDependencies,
  input: string,
  out: string,
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const { readJsonAt, suiteRigc, spawnRigc } = deps;
  mkdirSync(dir, { recursive: true });
  const parts = readParts(join(out, 'parts.json'));
  const rig = readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec;
  const declaration = readRequirements(join(input, 'requirements.json')).boundary_colour;
  if (declaration === undefined) throw new Error('validation has no boundary declaration');
  const boundaryInput = { build: join(out, 'check', 'build'), stage: rig.skeleton, parts, partsDir: join(out, 'parts'), imagesDir: join(out, 'rig', 'images'), rig: rig as unknown as Record<string, unknown>, fps: IDLE_FPS };
  const problems: Problem[] = [];
  const boundary = measureBoundaryColour(officialRenderer(), boundaryInput, declaration, problems);
  const reference = join(dir, 'wrong-flat-reference'); cpSync(join(out, 'parts'), reference, { recursive: true });
  for (const file of readdirSync(reference).filter(file => file.endsWith('.png'))) {
    const path = join(reference, file), image = readPng(path);
    for (let p = 0; p < image.width * image.height; p++) image.data.set([128, 128, 128], p * 4);
    writeFileSync(path, encodePngBytes(image));
  }
  const wrongProblems: Problem[] = [];
  const wrongBoundary = measureBoundaryColour(officialRenderer(), { ...boundaryInput, partsDir: reference }, declaration, wrongProblems);
  say('CH942_SAMPLE_BOUNDARY_COLOUR_PASSES_AND_WRONG_FLAT_COLOUR_IS_NAMED',
    boundary.status === 'PASS' && boundary.unmeasured.length === 0 && boundary.boundary_pairs > 0 && boundary.frames > 1 && problems.length === 0 &&
      wrongBoundary.status === 'FAIL' && wrongProblems.some(problem => problem.code === 'CHECK_BOUNDARY_COLOUR_STEP'),
    `positive ${boundary.status}, ${boundary.boundary_pairs} readings, worst ${boundary.worst?.excess}; monochrome-reference defect ${wrongBoundary.status}, worst ${wrongBoundary.worst?.excess}, ${wrongProblems.map(p => p.code).join(', ')}`, 'The actual gated candidate passes the declared boundary allowance. An independent wrong-reference RGB copy is rejected in CH945.');
  const check = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
  const seams = check[MOTION_SEAM_LINE] as MotionSeamLine;
  const dest = join(dir, 'seams');
  const rendered = rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--seam', seams.pairs.map(pair => `${pair.a}:${pair.b}`).join(','), '--fps', String(IDLE_FPS), '--max', '16', '--out', dest]);
  const rows = rendered.status === 0 ? readMotionSeamBackground(dest, seams.animations, IDLE_FPS, seams.pairs) : [];
  const failures: Problem[] = [], defectFailures: Problem[] = [];
  const required = motionSeamRequired(seams, rows, 'validation requirements', failures);
  const badRows = structuredClone(rows);
  if (badRows[0] !== undefined) badRows[0].hits.push({ index: 0, time: 0, px: 1, cell: 1, box: [0, 0, 1, 1] });
  const rejected = motionSeamRequired(seams, badRows, 'validation requirements', defectFailures);
  say('CH913_SAMPLE_EVERY_DECLARED_SEAM_PAIR_HAS_ZERO_BACKGROUND_AND_ONE_CELL_IS_REFUSED',
    required.status === 'PASS' && failures.length === 0 && required.pairs.filter(pair => pair.class === 'body-root').length === 1 && required.pairs.filter(pair => pair.class === 'internal-joint').length === 1 &&
      rows.length === required.pairs.length * seams.animations.length && rows.every(row => row.status === 'read' && row.hits.length === 0 && row.frames === row.banded) &&
      rejected.status === 'FAIL' && defectFailures.some(problem => problem.code === 'CHECK_SEAM_OVER_MOTION_REQUIRED'),
    `${rows.length} stock rows across ${seams.animations.join(',')}; positive ${required.status}; planted single gapOpen cell ${rejected.status}: ${defectFailures.map(p => p.code + ' ' + p.object).join('; ')}`, 'Stock rendered seam readings cover every declared sample pair and frame with zero background cells. The single-cell defect is exercised in CH945.');
}

export function runValidationMeasurementsProbe(
  deps: ValidationProbeDependencies,
  input: string,
  out: string,
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  runValidationReaderProbe(deps, input, out, join(dir, 'readers'), say);
  runValidationStatsProbe(deps, input, out, join(dir, 'stats'), say);
  runValidationBoundaryProbe(deps, input, out, join(dir, 'boundary'), say);
}
