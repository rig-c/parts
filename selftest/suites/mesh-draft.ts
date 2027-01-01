import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  DRAFT_COARSE_GRID, DRAFT_COSTLY_GRID, DRAFT_FIGURE, DRAFT_FINE_GRID, DRAFT_LINKS, DRAFT_SPECK_ALPHA,
  draftConfig, draftParts, writeDraftFixture, writeDraftFixtureWithContour, writeDraftIslandsFixture,
} from '../../fixtures/meshdraft.ts';
import { rigParts } from '../../fixtures/rig.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { GEOMETRY_FILE, type RigcRunner } from '../../src/check.ts';
import { type LatticeMeshSpec, loadConfig, parseConfig, type Segment } from '../../src/config.ts';
import { FAINT_ALPHA } from '../../src/contour.ts';
import { type PartsError, problemLine } from '../../src/errors.ts';
import {
  BEND_DEGREES, BEND_WORST_SHARE, type BendFigure, bendAnimationNames, bendAnimations, bendLinks, bendReading,
  CALIBRATED_SENTENCE, candidateMesh, carriedBy, DUST_MAX_PX, DUST_MAX_SHARE, dustOf, figureRules,
  type GateLine, gateVerdict, IDLE_BOUND_PX, islandsJoin, jsonValueSpan, MEASURED_SENTENCE,
  MESH_DRAFT_REPORT, MORE_TRIANGLES_FLAG, NOT_COMPARED_SENTENCE, notCompared, type PartReadings,
  type Reading, READINGS, RELATIVE_SENTENCE, meshDraftStage, overdrawOf, partsNamed, scratchConfig, splicedConfig,
  TOLERANCE_FIGURE_DIVISOR,
} from '../../src/meshdraft.ts';
import { FIGURE_GRID_DIVISOR } from '../../src/propose.ts';
import { newRaster, type Raster } from '../../src/raster/index.ts';
import type { MeshAttachment } from '../../src/rig.ts';
import type { MeshDraftSuiteDependencies } from '../../selftest.ts';
import { counter, section } from '../support.ts';

// ---------------------------------------------------------------------------
// mesh-draft: the traced outline around a coarse grid, gated per part against its lattice (issue #265)
// ---------------------------------------------------------------------------

/** One `meshDraftStage` run over the strip fixture through the installed rigc, with what the controls plant on its calls. */
function meshDraftRunWithDependencies(
  { refusals, suiteRigc }: Pick<MeshDraftSuiteDependencies, 'refusals' | 'suiteRigc'>,
  dir: string,
  grid: number,
  plant: {
    candidateModel?: (doc: Record<string, unknown>) => void;
    failFirstBuild?: boolean;
    finalGeometry?: (geometry: Record<string, unknown>) => void;
    unanchoredPathMatch?: boolean;
  } = {},
  fixture: { config: string; parts: string } = writeDraftFixture(join(dir, 'fx'), grid),
): { e: PartsError | null; log: string[]; out: string; fx: { config: string; parts: string }; calls: string[] } {
  const rigc = suiteRigc();
  const calls: string[] = [];
  const scratch = join(dir, 'scratch');
  const underScratch = (p: string): string => relative(scratch, p).replaceAll('\\', '/');
  const runner: RigcRunner = (args) => {
    calls.push(args.join(' '));
    if (plant.failFirstBuild === true && args[0] === 'build' && calls.filter((c) => c.startsWith('build ')).length === 1) {
      return { status: 1, out: '  FAIL  A00_PLANTED: the first build, failed by the control\n..    1 assertions: 1 measured (0 passed, 1 failed), 0 skipped\n' };
    }
    const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const outDir = args[0] === 'build' ? args[args.indexOf('--out') + 1] : '';
    const isCandidateBuild = plant.unanchoredPathMatch === true ? outDir.includes('compare-candidate') : underScratch(outDir).startsWith('compare-candidate/');
    if (plant.candidateModel !== undefined && r.status === 0 && isCandidateBuild) {
      const path = join(outDir, RIGC_MODEL_DOCUMENT);
      const doc = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
      plant.candidateModel(doc);
      writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
    }
    // The drafted config's own check: its idle geometry, as rigc's render wrote it, edited before check reads it.
    const renderOut = args[0] === 'render' ? args[args.indexOf('--out') + 1] : '';
    const isFinalRender = plant.unanchoredPathMatch === true ? renderOut.includes('final-') : underScratch(renderOut).startsWith('final-');
    if (plant.finalGeometry !== undefined && r.status === 0 && isFinalRender && args.includes('--geometry')) {
      for (const set of readdirSync(renderOut)) {
        const path = join(renderOut, set, GEOMETRY_FILE);
        if (!existsSync(path)) continue;
        const geometry = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
        plant.finalGeometry(geometry);
        writeFileSync(path, `${JSON.stringify(geometry)}\n`);
      }
    }
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const log: string[] = [];
  const out = join(dir, 'out');
  const e = refusals(() => meshDraftStage({ config: fixture.config, parts: fixture.parts, out }, runner, rigc, scratch, (l) => log.push(l)));
  return { e, log, out, fx: fixture, calls };
}

/** MD15's readings: every motion line passing, exactly at its line. */
const MD15_BASE: PartReadings = { bars: [], idle: 1, bend: { links: ['l0'], lattice: { worst: 10, inverted: 0 }, candidate: { worst: 10, inverted: 0 } }, triangles: { lattice: 100, candidate: 100 } };

/** The mesh-draft report as written, or null. */
function draftReport(out: string): { parts: Array<{ part: string; mode: string; gate: GateLine[]; note: string }>; draft_check: { PASS: boolean } } | null {
  const p = join(out, MESH_DRAFT_REPORT);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as ReturnType<typeof draftReport>) : null;
}

export function runMeshDraftSuite(
  {
    codes, draftPathFixture, lastLines, readJsonFile, refusals, ROOT, runCli, suiteRigc,
    temp, validationHole, writeRigFixture,
  }: MeshDraftSuiteDependencies,
  meshDraftRun = meshDraftRunWithDependencies.bind(undefined, { refusals, suiteRigc }),
): number {
  section('mesh-draft: the traced outline around a coarse grid, held per part to its lattice through rig-c (issue #265)');
  const { say, bad } = counter();
  const root = temp('mesh-draft');
  const gateText = (lines: readonly GateLine[]): string => lines.map((l) => `${l.reading} ${l.pass ? 'pass' : 'FAIL'}: ${l.text}`).join(' | ');
  try {
    // MD01 — the positive control, through the CLI: the strip on a lattice coarser than the figure's spacing is drafted.
    const fx1 = writeDraftFixture(join(root, 'pos'), DRAFT_COARSE_GRID);
    const run1 = runCli(['mesh-draft', '--config', fx1.config, '--parts', fx1.parts, '--out', join(root, 'pos', 'out')]);
    const cfg1 = readJsonFile(join(root, 'pos', 'out', 'config.json'));
    const strip1 = ((cfg1?.meshes ?? {}) as Record<string, Record<string, unknown>>).strip ?? {};
    const rep1 = draftReport(join(root, 'pos', 'out'));
    const row1 = rep1?.parts.find((p) => p.part === 'strip');
    const rest1 = (c: Record<string, unknown> | null): string => JSON.stringify({ ...c, meshes: { ...((c?.meshes ?? {}) as Record<string, unknown>), strip: null } });
    say(
      'MD01_A_CANDIDATE_THAT_HOLDS_EVERY_READING_IS_DRAFTED_AT_THE_FIGURES_NUMBERS_AND_THE_REST_OF_THE_CONFIG_IS_AS_READ',
      run1.status === 0 &&
        JSON.stringify(strip1.contour) === JSON.stringify({ tolerance: DRAFT_FIGURE.tolerance, margin: DRAFT_FIGURE.tolerance, spacing: DRAFT_FIGURE.spacing, maxEdge: DRAFT_FIGURE.spacing }) &&
        strip1.r === 8 &&
        JSON.stringify(strip1.segments) === '["tail"]' &&
        !('grid' in strip1) &&
        typeof strip1.note === 'string' &&
        strip1.note.includes(MEASURED_SENTENCE) &&
        strip1.note.includes(CALIBRATED_SENTENCE) &&
        strip1.note.includes(RELATIVE_SENTENCE) &&
        rest1(cfg1) === rest1(JSON.parse(readFileSync(fx1.config, 'utf8')) as Record<string, unknown>) &&
        row1?.mode === 'contour' &&
        row1.gate.length === READINGS.length &&
        row1.gate.every((g, i) => g.pass && g.reading === READINGS[i]) &&
        row1.gate.filter((g) => g.margin !== null).map((g) => g.reading).join() === 'idle,bend inverted,bend worst,triangles' &&
        row1.gate.every((g) => g.margin === null || g.margin.percent === null || g.margin.percent >= 0) &&
        rep1?.draft_check.PASS === true &&
        readdirSync(join(root, 'pos', 'out')).sort().join() === ['config.json', MESH_DRAFT_REPORT].sort().join(),
      `exit ${run1.status}; strip ${JSON.stringify(strip1.contour ?? null)} r ${String(strip1.r)}; gate ${row1 === undefined ? 'no row' : gateText(row1.gate)}; ${lastLines(run1.out, 1).join('')}`,
      'issue #265, the ruling of 2026-10-12: by hand (fixtures/meshdraft.ts) H = 408, so T = 1 and S = 11; the candidate is contour {T, T, S, maxEdge S} with the lattice\'s r and segments, it passes every reading against a lattice of 10 (164 triangles to its 148), every reading with a number carries its margin to its line inside the line, and nothing but its entry moves in the written config',
    );

    const paths21 = draftPathFixture(join(root, 'paths21'));
    const pathRun21 = meshDraftRun(join(root, 'path-run21'), DRAFT_COARSE_GRID, {}, paths21);
    say(
      'MD21_RELATIVE_CONFIG_FILES_SURVIVE_EVERY_SCRATCH_BUILD',
      pathRun21.e === null && draftReport(pathRun21.out)?.draft_check.PASS === true,
      `stage ${pathRun21.e?.problems.map(problemLine).join(' | ') ?? 'green'}; ${pathRun21.log.slice(-3).join(' | ')}`,
      'issue #997: requirements, imported animations and a control pose resolve beside the source config through the mesh-draft stage',
    );

    const absolute22 = JSON.parse(readFileSync(paths21.config, 'utf8')) as Record<string, unknown>;
    absolute22.requirements = join(dirname(paths21.config), 'requirements.json');
    (absolute22.motion as Record<string, unknown>).animations_from = join(dirname(paths21.config), 'animations.json');
    const generation22 = absolute22.generation as { control: { skeleton: string } };
    generation22.control.skeleton = join(dirname(paths21.config), 'pose.json');
    const text22 = JSON.stringify(absolute22);
    const written22 = scratchConfig(paths21.config, text22, join(root, 'absolute22'), new Map());
    const absoluteExact22 = JSON.stringify(JSON.parse(readFileSync(written22, 'utf8'))) === text22;
    const builtins22 = ['stand_sides', 'stand_clasp'].map((name) => {
      generation22.control.skeleton = name;
      writeFileSync(join(dirname(paths21.config), name), 'a file whose name is also a built-in');
      const text = JSON.stringify(absolute22);
      const written = scratchConfig(paths21.config, text, join(root, name), new Map());
      return JSON.stringify(JSON.parse(readFileSync(written, 'utf8'))) === text && refusals(() => loadConfig(written)) === null;
    });
    say(
      'MD22_ABSOLUTE_PATHS_AND_BUILTIN_SKELETON_NAMES_ARE_PRESERVED',
      absoluteExact22 && builtins22.every(Boolean),
      `absolute config unchanged ${absoluteExact22}; built-in names unchanged and loadable ${builtins22.join(', ')}`,
      'issue #997: absolute file paths keep their text, and built-ins keep their meaning even beside a file with the same name',
    );

    // MD02 — the natural negative: on a lattice finer than S, the candidate's worst bend sample reads more than a tenth above the lattice's.
    const fine = meshDraftRun(join(root, 'fine'), DRAFT_FINE_GRID);
    const rep2 = draftReport(fine.out);
    const row2 = rep2?.parts.find((p) => p.part === 'strip');
    const failed2 = row2?.gate.filter((g) => !g.pass) ?? [];
    const bytes2 = existsSync(join(fine.out, 'config.json')) && readFileSync(join(fine.out, 'config.json'), 'utf8') === readFileSync(fine.fx.config, 'utf8');
    say(
      'MD02_A_PART_THAT_FAILS_A_READING_KEEPS_ITS_LATTICE_AND_THE_WRITTEN_CONFIG_IS_THE_INPUT_BYTE_FOR_BYTE',
      fine.e === null && row2?.mode === 'grid' && failed2.length === 1 && failed2[0].reading === 'bend worst' && /\(\+[0-9.]+ %\); at most/.test(failed2[0].text) && bytes2 && row2.note.startsWith('keeps its lattice at grid 8: bend worst — ') && rep2?.draft_check.PASS === true,
      `${fine.e === null ? 'written' : codes(fine.e)}; gate ${row2 === undefined ? 'no row' : gateText(row2.gate)}; config bytes as read: ${bytes2}`,
      'a failing part ends as today\'s mesh: its entry is not touched, so a config with nothing drafted is written as it was read, and the report names the reading and by how much',
    );

    // MD03 — the idle reading, planted on the comparison: the candidate build's first vertex moved 5 world units.
    const movedDir = join(root, 'compare-candidate-parent', 'moved');
    const moved = meshDraftRun(movedDir, DRAFT_COARSE_GRID, {
      candidateModel: (doc) => {
        const skins = doc.skins as Array<{ attachments: Record<string, Record<string, { vertices: { bindings: Array<Array<{ x: number }>> } }>> }>;
        for (const b of skins[0].attachments.strip.strip.vertices.bindings[0]) b.x += 50;
      },
    });
    const latticeBuild3 = join(movedDir, 'scratch', 'lattice', 'rig', 'build');
    const row3 = draftReport(moved.out)?.parts.find((p) => p.part === 'strip');
    const idle3 = row3?.gate.find((g) => g.reading === 'idle');
    const idleValue3 = Number(/^([0-9.]+) rig px from the lattice/.exec(idle3?.text ?? '')?.[1] ?? NaN);
    const bytes3 = existsSync(join(moved.out, 'config.json')) && readFileSync(join(moved.out, 'config.json'), 'utf8') === readFileSync(moved.fx.config, 'utf8');
    say(
      'MD03_A_CANDIDATE_PLANTED_TO_MOVE_A_VERTEX_50_UNITS_FAILS_THE_IDLE_READING_BY_NAME_AND_KEEPS_THE_LATTICE',
      moved.e === null &&
        row3?.mode === 'grid' &&
        idle3 !== undefined &&
        !idle3.pass &&
        idleValue3 > IDLE_BOUND_PX &&
        idle3.text.endsWith(`; at most ${IDLE_BOUND_PX} is required`) &&
        bytes3 &&
        latticeBuild3.includes('compare-candidate') &&
        !relative(join(movedDir, 'scratch'), latticeBuild3).replaceAll('\\', '/').startsWith('compare-candidate/'),
      `${moved.e === null ? 'written' : codes(moved.e)}; ${row3 === undefined ? 'no row' : gateText(row3.gate)}; config bytes as read: ${bytes3}`,
      'the plant rig-c\'s own comparison controls use (an edit inside the allowlist), on the candidate\'s comparison build only: its first hull vertex moved 50 units along each binding\'s bone axis, so every art sample in the triangles round it is carried away from where the lattice carries it — the idle reading names the move, and the part ends on its lattice',
    );

    // MD12 — reading 1 through the stage: the drafted config's check planted to fail TEXTURE_STRETCH on the strip,
    // under a parent directory naming "final-1" so an unanchored substring match hits the lattice baseline (issue #766).
    const stretchVertex = (g: Record<string, unknown>): void => {
      const frame = (g.frames as Array<{ attachments: Array<{ slot: string; vertices: number[] }> }>)[1];
      const strip = frame.attachments.find((a) => a.slot === 'strip');
      if (strip !== undefined) strip.vertices[0] += 40;
    };
    const stretchedDir = join(root, 'final-1-parent', 'stretched');
    const stretched = meshDraftRun(stretchedDir, DRAFT_COARSE_GRID, { finalGeometry: stretchVertex });
    const unanchored12 = meshDraftRun(join(root, 'final-1-parent', 'unanchored'), DRAFT_COARSE_GRID, { finalGeometry: stretchVertex, unanchoredPathMatch: true }, stretched.fx);
    const finalCall12 = (round: number, c: string): boolean => c.startsWith('render ') && c.includes(join(stretchedDir, 'scratch', `final-${round}`));
    const unanchoredCalls12 = stretched.calls.some((c) => c.startsWith('render ') && c.includes('final-0')) && !stretched.calls.some((c) => c.includes('final-1'));
    const row12 = draftReport(stretched.out)?.parts.find((p) => p.part === 'strip');
    const failed12 = row12?.gate.filter((g) => !g.pass) ?? [];
    const bytes12 = existsSync(join(stretched.out, 'config.json')) && readFileSync(join(stretched.out, 'config.json'), 'utf8') === readFileSync(stretched.fx.config, 'utf8');
    say(
      'MD12_A_DRAFTED_RIG_WHOSE_CHECK_FAILS_A_BAR_NAMING_THE_PART_KEEPS_THAT_PARTS_LATTICE',
      stretched.e === null &&
        row12?.mode === 'grid' &&
        failed12.length === 1 &&
        failed12[0].reading === 'bars' &&
        failed12[0].text.includes('CHECK_TEXTURE_STRETCH: mesh "strip"') &&
        bytes12 &&
        stretched.calls.some((c) => finalCall12(0, c)) &&
        !stretched.calls.some((c) => finalCall12(1, c)) &&
        unanchored12.e !== null &&
        unanchored12.e.problems.length === 1 &&
        unanchored12.e.problems[0].code === 'MESH_DRAFT_LATTICE_GREEN' &&
        unanchored12.e.problems[0].detail.includes('CHECK_TEXTURE_STRETCH: mesh "strip"') &&
        !existsSync(unanchored12.out) &&
        !unanchoredCalls12,
      `${stretched.e === null ? 'written' : codes(stretched.e)}; ${row12 === undefined ? 'no row' : gateText(row12.gate).slice(0, 600)}; config bytes as read: ${bytes12}; planted unanchored match under final-1-parent -> ${codes(unanchored12.e)}, unanchored call check ${unanchoredCalls12}`,
      'reading 1 is check\'s own bars on the config as it would be written: one vertex of the strip moved 40 rig px in one idle frame stretches its edges past TEXTURE_STRETCH\'s ceiling, the problem names mesh "strip", and the part ends on its lattice with no further check needed (nothing is left to draft); under an ancestor directory containing "final-1" (issue #766), the planted unanchored .includes("final-") hits the lattice baseline check and fails MESH_DRAFT_LATTICE_GREEN',
    );

    // MD13 — reading 5 through the stage: on a lattice with fewer triangles than the candidate, the part keeps it.
    const costly = meshDraftRun(join(root, 'costly'), DRAFT_COSTLY_GRID);
    const row13 = draftReport(costly.out)?.parts.find((p) => p.part === 'strip');
    const failed13 = row13?.gate.filter((g) => !g.pass) ?? [];
    const bytes13 = existsSync(join(costly.out, 'config.json')) && readFileSync(join(costly.out, 'config.json'), 'utf8') === readFileSync(costly.fx.config, 'utf8');
    say(
      'MD13_A_CANDIDATE_WITH_MORE_TRIANGLES_THAN_ITS_LATTICE_FAILS_THE_TRIANGLE_READING_BY_NAME_AND_KEEPS_THE_LATTICE',
      costly.e === null && row13?.mode === 'grid' && failed13.length === 1 && failed13[0].reading === 'triangles' && (failed13[0].margin?.percent ?? 0) < 0 && bytes13 && row13.note.startsWith('keeps its lattice at grid 12: triangles — '),
      `${costly.e === null ? 'written' : codes(costly.e)}; ${row13 === undefined ? 'no row' : gateText(row13.gate)}; margin ${JSON.stringify(failed13[0]?.margin ?? null)}; config bytes as read: ${bytes13}`,
      "HQ's fifth reading (#295): a candidate that holds every motion line but costs more triangles than the lattice it would replace is not drafted — at grid 12 the strip's lattice is the cheaper mesh, so it stays, byte for byte",
    );

    // MD14 — --more-triangles, the positive control through the CLI: the same costlier candidate is drafted, its trade recorded.
    const fx14 = writeDraftFixture(join(root, 'more'), DRAFT_COSTLY_GRID);
    const run14 = runCli(['mesh-draft', '--config', fx14.config, '--parts', fx14.parts, '--out', join(root, 'more', 'out'), MORE_TRIANGLES_FLAG]);
    const rep14 = draftReport(join(root, 'more', 'out')) as unknown as { rules: { gate: { more_triangles: boolean } }; parts: Array<{ part: string; mode: string; gate: GateLine[]; delta?: { triangles: number; overdraw: number }; lattice: { triangles: number; overdraw: number }; candidate: { triangles: number; overdraw: number } | null }> } | null;
    const row14 = rep14?.parts.find((p) => p.part === 'strip');
    const tri14 = row14?.gate.find((g) => g.reading === 'triangles');
    say(
      'MD14_UNDER_MORE_TRIANGLES_A_CANDIDATE_HOLDING_THE_FOUR_MOTION_READINGS_IS_DRAFTED_WITH_ITS_TRIANGLE_AND_OVERDRAW_DELTA',
      run14.status === 0 &&
        rep14?.rules.gate.more_triangles === true &&
        row14?.mode === 'contour' &&
        row14.gate.every((g) => g.pass) &&
        tri14 !== undefined &&
        tri14.text.includes(`not a line under ${MORE_TRIANGLES_FLAG}`) &&
        (tri14.margin?.percent ?? 0) < 0 &&
        row14.candidate !== null &&
        row14.delta !== undefined &&
        row14.delta.triangles === row14.candidate.triangles - row14.lattice.triangles &&
        row14.delta.triangles > 0 &&
        row14.delta.overdraw < 0,
      `exit ${run14.status}; ${row14 === undefined ? 'no row' : gateText(row14.gate)}; delta ${JSON.stringify(row14?.delta ?? null)}`,
      `HQ's ruling on #295: ${MORE_TRIANGLES_FLAG} is the author's to pass, and under it the triangle count is reported with the overdraw it buys rather than held as a line; the strip at grid 12 is MD13's lattice, which the default keeps`,
    );

    // MD15 — --more-triangles lifts the triangle line and nothing else, planted: each motion reading still fails alone.
    const plain15 = gateVerdict({ ...MD15_BASE, triangles: { lattice: 100, candidate: 140 } });
    const lifted15 = gateVerdict({ ...MD15_BASE, triangles: { lattice: 100, candidate: 140 } }, true);
    const motion15 = [gateVerdict({ ...MD15_BASE, idle: 1.5, triangles: { lattice: 100, candidate: 140 } }, true), gateVerdict({ ...MD15_BASE, bend: { links: ['l0'], lattice: { worst: 10, inverted: 0 }, candidate: { worst: 12, inverted: 1 } }, triangles: { lattice: 100, candidate: 140 } }, true)];
    say(
      'MD15_MORE_TRIANGLES_LIFTS_THE_TRIANGLE_LINE_ONLY_AND_A_PLANTED_MOTION_FAILURE_STILL_REFUSES',
      !plain15.pass && plain15.lines.filter((l) => !l.pass).map((l) => l.reading).join() === 'triangles' && lifted15.pass && motion15[0].lines.filter((l) => !l.pass).map((l) => l.reading).join() === 'idle' && motion15[1].lines.filter((l) => !l.pass).map((l) => l.reading).join() === 'bend inverted,bend worst',
      `default: ${gateText(plain15.lines.filter((l) => !l.pass))} | under the flag: ${lifted15.pass ? 'pass' : 'FAIL'} | idle 1.5 under the flag: ${gateText(motion15[0].lines.filter((l) => !l.pass))} | a folding bend under the flag: ${gateText(motion15[1].lines.filter((l) => !l.pass))}`,
      'the flag answers one question (may the outline cost more triangles?) and no motion question: a candidate that moves wrong is refused with it as without it',
    );

    // MD16 — issue #307: an entry that is not a lattice is named as not compared, and the lattice part's outputs do not move.
    const fx16 = writeDraftFixtureWithContour(join(root, 'other'), DRAFT_COARSE_GRID);
    const run16 = runCli(['mesh-draft', '--config', fx16.config, '--parts', fx16.parts, '--out', join(root, 'other', 'out')]);
    const raw16 = readJsonFile(join(root, 'other', 'out', MESH_DRAFT_REPORT));
    const raw1 = readJsonFile(join(root, 'pos', 'out', MESH_DRAFT_REPORT));
    const note16 = `its entry is "contour", not a lattice: ${NOT_COMPARED_SENTENCE}`;
    const strip16 = ((readJsonFile(join(root, 'other', 'out', 'config.json'))?.meshes ?? {}) as Record<string, unknown>).strip;
    const pure16 = notCompared({ a: { grid: 9, r: 1, segments: ['x'] }, b: { auto: {} as never, r: 1, segments: ['x'] }, c: { contour: { tolerance: 1, margin: 1, spacing: 2 }, r: 1, segments: ['x'] } });
    const keys = (o: Record<string, unknown> | null): string => Object.keys(o ?? {}).join();
    say(
      'MD16_AN_AUTO_OR_CONTOUR_ENTRY_IS_NAMED_AS_NOT_COMPARED_AND_A_CONFIG_OF_LATTICES_WRITES_WHAT_IT_WROTE_BEFORE',
      run16.status === 0 &&
        JSON.stringify(raw16?.not_compared) === JSON.stringify([{ part: 'mark', mode: 'contour', note: note16 }]) &&
        run16.out.includes(`  NOT COMPARED  mark: ${note16}`) &&
        run16.out.includes('; 1 part(s) not a lattice, not drafted and not compared: mark (contour); the drafted config\'s check: PASS') &&
        keys(raw16) === 'spec,rules,lattice_check,draft_check,figure_overdraw,parts,not_compared' &&
        JSON.stringify(raw16?.parts) === JSON.stringify(raw1?.parts) &&
        JSON.stringify(raw16?.figure_overdraw) === JSON.stringify(raw1?.figure_overdraw) &&
        JSON.stringify(strip16) === JSON.stringify(strip1) &&
        keys(raw1) === 'spec,rules,lattice_check,draft_check,figure_overdraw,parts' &&
        !run1.out.includes('NOT COMPARED') &&
        !run1.out.includes('not a lattice') &&
        pure16.map((o) => `${o.part}:${o.mode}`).join() === 'b:auto,c:contour',
      `exit ${run16.status}; not_compared ${JSON.stringify(raw16?.not_compared ?? null).slice(0, 160)}; keys ${keys(raw16)} against MD01's ${keys(raw1)}; strip row as MD01's: ${JSON.stringify(raw16?.parts) === JSON.stringify(raw1?.parts)}; pure ${pure16.map((o) => `${o.part}:${o.mode}`).join()}`,
      'issue #307: mesh-draft drafts lattice entries only, and a part outside it was silent; the fixture is MD01\'s with the mark meshed in the outline mode instead of drawn as a region, so the strip\'s row, the figure\'s overdraw and its written entry must equal MD01\'s byte for byte, and MD01\'s report — a config of lattices alone — must hold no not_compared key and its console no such line (the key is written only when it has an entry)',
    );

    // MD17–MD18 — issue #326 Stage B, one run over the islands fixture: two blocks on one bone, two blocks on two.
    const fx17 = writeDraftIslandsFixture(join(root, 'islands'), DRAFT_COARSE_GRID);
    const run17 = runCli(['mesh-draft', '--config', fx17.config, '--parts', fx17.parts, '--out', join(root, 'islands', 'out')]);
    const raw17 = readJsonFile(join(root, 'islands', 'out', MESH_DRAFT_REPORT));
    const rows17 = (raw17?.parts ?? []) as Array<{ part: string; mode: string; candidate: { triangles: number; bridges?: { units: number[][]; joins: unknown[] } } | null; gate: GateLine[]; note: string }>;
    const cfg17 = readJsonFile(join(root, 'islands', 'out', 'config.json'));
    const meshes17 = (cfg17?.meshes ?? {}) as Record<string, Record<string, unknown>>;
    const pins17 = rows17.find((r) => r.part === 'pins');
    const studs17 = rows17.find((r) => r.part === 'studs');
    const strip17 = rows17.find((r) => r.part === 'strip');
    const strip1row = ((raw1?.parts ?? []) as Array<{ part: string }>).find((r) => r.part === 'strip');
    const inText17 = readFileSync(fx17.config, 'utf8');
    const outText17 = existsSync(join(root, 'islands', 'out', 'config.json')) ? readFileSync(join(root, 'islands', 'out', 'config.json'), 'utf8') : '';
    say(
      'MD17_A_PART_WHOSE_ISLANDS_ARE_CARRIED_BY_ONE_BONE_IS_DRAFTED_AS_THE_ISLANDS_JOINED_BY_A_BRIDGE',
      run17.status === 0 &&
        pins17?.mode === 'contour' &&
        pins17.gate.length === READINGS.length &&
        pins17.gate.every((l) => l.pass) &&
        JSON.stringify(pins17.candidate?.bridges?.units) === '[[64],[48]]' &&
        pins17.candidate?.bridges?.joins.length === 1 &&
        JSON.stringify(meshes17.pins?.contour) === JSON.stringify({ tolerance: DRAFT_FIGURE.tolerance, margin: DRAFT_FIGURE.tolerance, spacing: DRAFT_FIGURE.spacing, maxEdge: DRAFT_FIGURE.spacing, bridges: true }) &&
        pins17.note.includes('its 2 real islands (64, 48 px) traced as 2 grown silhouette(s) and joined into one outline by 1 bridge(s)') &&
        pins17.note.includes('every vertex bound to the one bone "pin" (issue #326)') &&
        run17.out.includes('  DRAFTED  pins: ') &&
        JSON.stringify(strip17) === JSON.stringify(strip1row),
      `exit ${run17.status}; pins ${pins17?.mode ?? 'no row'}: ${gateText(pins17?.gate ?? [])}; bridges ${JSON.stringify(pins17?.candidate?.bridges ?? null)}; entry ${JSON.stringify(meshes17.pins ?? null).slice(0, 160)}; strip row as MD01's: ${JSON.stringify(strip17) === JSON.stringify(strip1row)}`,
      "HQ's ruling on #326 Stage A, item 1: the islands of a part carried by one bone cannot move against each other, so mesh-draft drafts them per island joined by a bridge and reads the candidate through its five readings unchanged (fixtures/meshdraft.ts: an 8x8 and a 6x8 block 16 px apart, every lattice vertex on \"pin\"); the strip beside them, one island, writes MD01's row byte for byte",
    );
    say(
      'MD18_A_PART_WHOSE_ISLANDS_ARE_CARRIED_BY_DIFFERENT_BONES_KEEPS_ITS_LATTICE_AND_ITS_NOTE_NAMES_THE_BONES',
      run17.status === 0 &&
        studs17?.mode === 'grid' &&
        studs17.candidate === null &&
        studs17.gate.length === 0 &&
        studs17.note.includes('its 2 real islands are carried by different bones') &&
        studs17.note.includes('bound to "stud_a", "stud_b"') &&
        studs17.note.includes('joins islands by bridges only when every vertex is bound to one and the same bone') &&
        outText17.slice(jsonValueSpan(outText17, ['meshes', 'studs']).start, jsonValueSpan(outText17, ['meshes', 'studs']).end) === inText17.slice(jsonValueSpan(inText17, ['meshes', 'studs']).start, jsonValueSpan(inText17, ['meshes', 'studs']).end),
      `studs ${studs17?.mode ?? 'no row'}: ${studs17?.note ?? ''}`,
      "HQ's ruling on #326 Stage A, item 2: no two-bone join is drafted, not even on a fixture — the line says why, naming the bones; the studs are the pins' image with one segment on each block's own bone, so the lattice's vertices are bound to both, and the written entry is the input's text",
    );

    // MD20 — HQ's ruling on #326, same run: a faint island is left out of the draft and named; a visible far one is bridged.
    type Faint20 = { art_px: number; max_alpha: number; box: [number, number, number, number] };
    const specks20 = rows17.find((r) => r.part === 'specks');
    const faint20 = ((specks20?.candidate?.bridges as { faint?: Faint20[] } | undefined)?.faint ?? []) as Faint20[];
    const pinsBridge20 = pins17?.candidate?.bridges as { joins: unknown[]; area_px2?: number; faint?: unknown } | undefined;
    say(
      'MD20_A_FAINT_ISLAND_IS_LEFT_OUT_OF_THE_DRAFT_AND_NAMED_AND_A_VISIBLE_FAR_ONE_IS_BRIDGED_WHATEVER_ITS_BRIDGE_COSTS',
      run17.status === 0 &&
        specks20?.mode === 'contour' &&
        specks20.gate.every((l) => l.pass) &&
        JSON.stringify(faint20) === JSON.stringify([{ art_px: 6, max_alpha: DRAFT_SPECK_ALPHA, box: [30, 6, 2, 3] }]) &&
        specks20.note.includes(`LEFT OUT as faint, every pixel under alpha ${FAINT_ALPHA}: 6 px (brightest alpha ${DRAFT_SPECK_ALPHA}, at part-image px 30,6 2x3) — not meshed, so not drawn; if those pixels matter to you, keep the lattice for this part`) &&
        run17.out.includes(`LEFT OUT faint 6 px, brightest alpha ${DRAFT_SPECK_ALPHA} < ${FAINT_ALPHA}`) &&
        pins17?.mode === 'contour' &&
        pinsBridge20 !== undefined &&
        pinsBridge20.joins.length === 1 &&
        (pinsBridge20.area_px2 ?? 0) > 48 &&
        pinsBridge20.faint === undefined,
      `specks ${specks20?.mode ?? 'no row'}: faint ${JSON.stringify(faint20)}; console ${run17.out.split('\n').find((l) => l.includes('  specks: ')) ?? 'no line'}; pins: ${pinsBridge20?.joins.length ?? 0} bridge(s), ${pinsBridge20?.area_px2 ?? '?'} px² to a 48-px block`,
      `HQ's ruling on #326: dust first, then faint islands — every pixel under alpha ${FAINT_ALPHA} — left out and named, then every visible island bridged whatever the bridge costs; the specks part's 6-px speck at alpha ${DRAFT_SPECK_ALPHA} (fixtures/meshdraft.ts) is named at its box in the padded part image (pad 4), and the pins' 48-px block, 16 px off, keeps a bridge larger than itself`,
    );

    // MD19 — the same-bones test and the islands it joins, pure (islandsJoin, carriedBy).
    const one19 = [[{ bone: 'pin', x: 0, y: 0, weight: 1 }], [{ bone: 'pin', x: 1, y: 0, weight: 1 }]];
    const apart19 = [[{ bone: 'a', x: 0, y: 0, weight: 1 }], [{ bone: 'b', x: 1, y: 0, weight: 1 }]];
    const blend19 = [[{ bone: 'a', x: 0, y: 0, weight: 0.5 }, { bone: 'b', x: 0, y: 0, weight: 0.5 }]];
    const j19 = {
      pieces: islandsJoin([10000, 50, 4, 1], { weights: one19 }),
      specks: islandsJoin([406, 342, 8, 2, 1], { weights: one19 }),
      tie: islandsJoin([64, 64], { weights: one19 }),
      dustOnly: islandsJoin([10000, 4, 1], { weights: one19 }),
      single: islandsJoin([100], { weights: one19 }),
      apart: islandsJoin([64, 48], { weights: apart19 }),
      blend: islandsJoin([64, 48], { weights: blend19 }),
    };
    const keepOf = (r: ReturnType<typeof islandsJoin>): string => (r !== null && 'keep' in r ? r.keep : '');
    say(
      'MD19_THE_SAME_BONES_TEST_IS_EVERY_LATTICE_VERTEX_BOUND_TO_ONE_AND_THE_SAME_BONE_AND_DUST_STAYS_STRAY',
      JSON.stringify(j19.pieces) === JSON.stringify({ stray: 4, real: [10000, 50], bone: 'pin' }) &&
        JSON.stringify(j19.specks) === JSON.stringify({ stray: undefined, real: [406, 342, 8, 2, 1], bone: 'pin' }) &&
        JSON.stringify(j19.tie) === JSON.stringify({ stray: undefined, real: [64, 64], bone: 'pin' }) &&
        j19.dustOnly === null &&
        j19.single === null &&
        keepOf(j19.apart).includes('bound to "a", "b" —') &&
        keepOf(j19.blend).includes('bound to "a", "b", 1 of them to more than one') &&
        JSON.stringify(carriedBy({ weights: blend19 })) === JSON.stringify({ bones: ['a', 'b'], vertices: 1, blended: 1 }),
      JSON.stringify(j19).slice(0, 700),
      `by hand: on 10054 art px a 50-px island is a real piece and the 4- and 1-px ones dust (${DUST_MAX_PX} px, ${DUST_MAX_SHARE * 100} %), so stray is 4; Stage A's earring specks (8, 2, 1 px on 759) are real, since a thousandth of 759 is under a pixel; a tie for the largest is two real islands; one bone on every vertex joins, two bones — whether each vertex holds one or several — keep the lattice, naming them`,
    );

    // MD04 — the gate's five lines, pure: each reading planted past its line fails that reading alone, by name and amount.
    const at: PartReadings = { bars: [], idle: IDLE_BOUND_PX, bend: { links: [...DRAFT_LINKS], lattice: { worst: 10, inverted: 2 }, candidate: { worst: 10 * (1 + BEND_WORST_SHARE), inverted: 2 } }, triangles: { lattice: 100, candidate: 100 } };
    const bendOf = (c: Partial<BendFigure>): PartReadings['bend'] => ({ links: [...DRAFT_LINKS], lattice: { worst: 10, inverted: 2 }, candidate: { worst: 10 * (1 + BEND_WORST_SHARE), inverted: 2, ...c } });
    const plants4: Array<[Reading, PartReadings, string]> = [
      ['bars', { ...at, bars: ['CHECK_TEXTURE_STRETCH: mesh "strip" planted'] }, 'CHECK_TEXTURE_STRETCH: mesh "strip" planted'],
      ['idle', { ...at, idle: 1.001 }, '1.001 rig px'],
      ['bend inverted', { ...at, bend: bendOf({ inverted: 3 }) }, "3 inverted triangle(s) at the bend set against the lattice's 2"],
      ['bend worst', { ...at, bend: bendOf({ worst: 11.01 }) }, "worst sample 11.01 rig px from the dense reference at the bend set against the lattice's 10 (+10.1 %)"],
      ['triangles', { ...at, triangles: { lattice: 100, candidate: 101 } }, "101 triangle(s) against the lattice's 100; no more than the lattice's is required"],
    ];
    const got4 = plants4.map(([reading, r, words]) => {
      const v = gateVerdict(r);
      const failed = v.lines.filter((l) => !l.pass);
      const m = failed[0]?.margin ?? null;
      return { reading, ok: !v.pass && failed.length === 1 && failed[0].reading === reading && failed[0].text.includes(words) && (reading === 'bars' ? m === null : m !== null && m.percent !== null && m.percent < 0), text: `${gateText(failed)} margin ${JSON.stringify(m)}` };
    });
    const atLine = gateVerdict(at);
    const unread = [gateVerdict({ ...at, idle: 'no row' }), gateVerdict({ ...at, bend: 'no table' }), gateVerdict({ ...at, bars: null }), gateVerdict({ ...at, triangles: 'not built' })];
    const noChain = gateVerdict({ ...at, bend: null });
    say(
      'MD04_EACH_OF_THE_FIVE_READINGS_PLANTED_PAST_ITS_LINE_FAILS_THAT_READING_ALONE_AND_EXACTLY_AT_THE_LINE_PASSES_WITH_MARGIN_0',
      got4.every((g) => g.ok) &&
        atLine.pass &&
        atLine.lines.filter((l) => l.margin !== null).length === 4 &&
        atLine.lines.every((l) => l.margin === null || l.margin.percent === 0) &&
        unread.every((v) => !v.pass) &&
        unread[1].lines.filter((l) => !l.pass).map((l) => l.reading).join() === 'bend inverted,bend worst' &&
        noChain.pass &&
        noChain.lines.filter((l) => l.reading.startsWith('bend')).every((l) => l.text.includes('no chain link')),
      `${got4.map((g) => `${g.reading}: ${g.text}`).join(' || ')}; at the lines ${atLine.pass ? 'pass' : gateText(atLine.lines)}; unmeasured ${unread.map((v) => (v.pass ? 'PASS' : 'FAIL')).join(', ')}; no chain ${noChain.pass ? 'pass' : 'FAIL'}`,
      `the ruling's four readings and HQ's fifth (#295), each held alone: a bar naming the part, idle above ${IDLE_BOUND_PX} rig px, more inverted triangles than the lattice, the worst bend sample above the lattice's + ${BEND_WORST_SHARE * 100} %, more triangles than the lattice; each number's margin is 100 (line - value) / line, 0 exactly at the line and negative past it; a reading not measured is not a pass; a part whose segments name no chain link has an empty bend set (Stage C's definition) and its note says the idle was all it was measured on`,
    );

    // MD05 — laying a check problem on the parts it names.
    const among = ['strip', 'neck'];
    const lay = (code: string, object: string, detail = '', seams: Parameters<typeof partsNamed>[2] = null): string => partsNamed({ code, object, detail }, among, seams).join(',');
    const named5 = {
      stretch: lay('CHECK_TEXTURE_STRETCH', 'mesh "strip" triangle 3'),
      still: lay('CHECK_STILL_REGIONS_DARK', 'slot "neck" of the face\'s still set ("strip", "neck"), in the frame of its head bone "head"'),
      seamGrew: lay('CHECK_SEAM_WITHIN_BAR', 'the setup-pose render', '', { draft: [{ parts: ['mark', 'strip'], px_over_40: 30 }], lattice: [{ parts: ['strip', 'mark'], px_over_40: 10 }] }),
      seamSame: lay('CHECK_SEAM_WITHIN_BAR', 'the setup-pose render', '', { draft: [{ parts: ['mark', 'strip'], px_over_40: 10 }], lattice: [{ parts: ['strip', 'mark'], px_over_40: 10 }] }),
      config: lay('CONTOUR_COVERAGE', 'config.meshes.strip.contour'),
      detail: lay('RIG_RIGC_GREEN', 'rigc build', 'FAIL  A39: slot "neck" folds'),
      none: lay('CHECK_LOOP_CLOSES', 'idle frame f0000.png vs f0048.png'),
    };
    say(
      'MD05_A_FAILING_CHECK_PROBLEM_IS_LAID_ON_THE_PARTS_IT_NAMES_AND_ON_NO_OTHER',
      named5.stretch === 'strip' && named5.still === 'neck' && named5.seamGrew === 'strip' && named5.seamSame === '' && named5.config === 'strip' && named5.detail === 'neck' && named5.none === '',
      JSON.stringify(named5),
      'reading 1 is "every bar that reads the part": a problem names the parts it reads by its own words — the still set\'s slot, the seam pairs whose count grew over the lattice\'s, a quoted part or its config path — and one naming none is laid on every candidate by the stage, never on none',
    );

    // MD06 — the dust rule on flat blocks.
    const withDots = (dots: Array<[number, number, number]>): Raster => {
      const r = newRaster(120, 100);
      for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) r.data.set([9, 9, 9, 255], (y * 120 + x) * 4);
      for (const [x0, y0, n] of dots) for (let k = 0; k < n; k++) r.data.set([9, 9, 9, 255], (y0 * 120 + x0 + k) * 4);
      return r;
    };
    const two = newRaster(30, 10);
    for (let y = 0; y < 10; y++) for (const x0 of [0, 20]) for (let x = x0; x < x0 + 10; x++) two.data.set([9, 9, 9, 255], (y * 30 + x) * 4);
    const d6 = { one: dustOf(withDots([])), dot: dustOf(withDots([[110, 5, 1], [110, 50, 4]])), piece: dustOf(withDots([[110, 5, 5]])), tie: dustOf(two) };
    say(
      'MD06_DUST_IS_AN_EXTRA_ISLAND_OF_AT_MOST_4_PX_AND_A_THOUSANDTH_OF_THE_ART_ANYTHING_ELSE_KEEPS_THE_LATTICE',
      !('keep' in d6.one) && d6.one.stray === undefined && !('keep' in d6.dot) && d6.dot.stray === 4 && d6.dot.dust.join() === '4,1' && 'keep' in d6.piece && d6.piece.keep.includes('real piece') && 'keep' in d6.tie && d6.tie.keep.includes('share the largest count'),
      JSON.stringify(d6),
      `Stage B's rule (${DUST_MAX_PX} px, ${DUST_MAX_SHARE * 100} %): a 100x100 block (10000 art px) with a 4-px and a 1-px run drafts stray 4 (the larger dust island); a 5-px run is a real piece; two 10x10 blocks have no largest island, which the contour mode refuses`,
    );

    // MD07 — the figure's rules by hand, and the candidate's fields.
    const rules7 = figureRules(draftParts());
    const box = draftParts().parts[0];
    const malformed = [
      new Array<typeof box>(1), [Object.create(box) as typeof box],
      [Object.assign({}, box, { y: '0' }) as unknown as typeof box], [box, { ...box, h: 0 }],
    ].map(parts => figureRules({ parts }));
    const missingParts = figureRules({} as ReturnType<typeof draftParts>);
    say('MD1835_BOX_FIELDS', !('code' in rules7) && 'code' in missingParts && missingParts.code === 'MESH_DRAFT_FIGURE' && malformed.every(r =>
      'code' in r && r.code === 'MESH_DRAFT_FIGURE' && r.object.startsWith('parts.json')),
    JSON.stringify(malformed), 'The figure union requires a dense list of boxes with their own numeric extents.');

    const invalid = [{ ...box, y: NaN }, { ...box, h: Infinity }].map(part => figureRules({ parts: [part] }));
    say('MD1809_FINITE_FIGURE', !('code' in rules7) && invalid.every(r => 'code' in r && r.code === 'MESH_DRAFT_FIGURE' && r.detail.includes('finite height')),
      JSON.stringify(invalid), 'A non-finite extent cannot define a figure grid or a tolerance.');

    const finite: PartReadings = { bars: [], idle: 1, bend: null, triangles: { lattice: 1, candidate: 1 } };
    const plants: Array<[Reading, PartReadings]> = [
      ['idle', { ...finite, idle: -Infinity }],
      ['triangles', { ...finite, triangles: { lattice: Infinity, candidate: 1 } }],
      ['bend inverted', { ...finite, bend: { links: ['a'], lattice: { inverted: Infinity, worst: 0 }, candidate: { inverted: 0, worst: 0 } } }],
      ['bend worst', { ...finite, bend: { links: ['a'], lattice: { inverted: 0, worst: Infinity }, candidate: { inverted: 0, worst: 0 } } }],
    ];
    const failures = plants.map(([reading, input]) => gateVerdict(input, true).lines.find(line => line.reading === reading));
    say('MD1809_FINITE_COMPARISONS', gateVerdict(finite).pass && failures.every(line =>
      line?.pass === false && line.margin === null && line.text.includes('finite')),
    JSON.stringify(failures), 'An infinite comparison operand cannot justify a pass, even when the triangle limit is lifted.');
    const small7 = figureRules(rigParts());
    const lat7: LatticeMeshSpec = { grid: 9, r: 4, segments: ['tail', ['body', [0, 0], [0, 9]]], exponent: 3, rule: 'distance', influences: { maxInfluences: null, floor: 'continuous' } };
    const cand7 = candidateMesh(lat7, { tolerance: 2, spacing: 30 }, 7);
    say(
      'MD07_THE_FIGURES_RULES_ARE_READ_OFF_THE_BOXES_A_FIGURE_WITH_SPACING_0_IS_REFUSED_AND_THE_CANDIDATE_KEEPS_THE_WEIGHT_FIELDS',
      !('code' in rules7) &&
        rules7.height === DRAFT_FIGURE.height &&
        rules7.tolerance === DRAFT_FIGURE.tolerance &&
        rules7.spacing === DRAFT_FIGURE.spacing &&
        'code' in small7 &&
        small7.code === 'MESH_DRAFT_FIGURE' &&
        small7.detail.startsWith('is 18 px tall, so the spacing rule round(H / 37) gives 0') &&
        JSON.stringify(cand7) === JSON.stringify({ contour: { tolerance: 2, margin: 2, spacing: 30, maxEdge: 30, stray: 7 }, r: 4, segments: ['tail', ['body', [0, 0], [0, 9]]], exponent: 3, rule: 'distance', influences: { maxInfluences: null, floor: 'continuous' } }),
      `${JSON.stringify(rules7)}; the rig fixture -> ${'code' in small7 ? problemLine(small7) : JSON.stringify(small7)}; candidate ${JSON.stringify(cand7)}`,
      `by hand (fixtures/meshdraft.ts and fixtures/rig.ts): H 408 gives T max(1, round(408/${TOLERANCE_FIGURE_DIVISOR})) = 1 and S round(408/${FIGURE_GRID_DIVISOR}) = 11; the rig fixture's 18 px gives S 0, which no rule raises; the weight fields — exponent, rule and the declared cut (issue #284) — are the lattice's, or the candidate would be weighted by a rule nobody wrote`,
    );

    // MD08 — the written config: the input's own text with the drafted entries spliced in.
    const input8 = validationInput(ROOT);
    if (input8 === null) { validationHole('mesh-draft sample text'); return bad(); }
    const text8 = readFileSync(join(input8, 'config.json'), 'utf8');
    const entry8 = { contour: { tolerance: 2, margin: 2, spacing: 32, maxEdge: 32 }, r: 3, segments: ['x'], note: 'n' };
    const spliced8 = splicedConfig(text8, new Map([['topwear', entry8]]));
    const span8 = jsonValueSpan(text8, ['meshes', 'topwear']);
    const span8b = jsonValueSpan(spliced8, ['meshes', 'topwear']);
    say(
      'MD08_THE_WRITTEN_CONFIG_IS_THE_INPUTS_TEXT_WITH_ONLY_THE_DRAFTED_ENTRIES_REPLACED',
      splicedConfig(text8, new Map()) === text8 &&
        spliced8.slice(0, span8b.start) === text8.slice(0, span8.start) &&
        spliced8.slice(span8b.end) === text8.slice(span8.end) &&
        JSON.stringify((JSON.parse(spliced8) as { meshes: Record<string, unknown> }).meshes.topwear) === JSON.stringify(entry8),
      `nothing drafted: ${splicedConfig(text8, new Map()) === text8 ? 'the same bytes' : 'different bytes'}; topwear's span ${span8.start}..${span8.end} -> ${span8b.start}..${span8b.end}`,
      'the command reads a config and writes one: every byte outside a drafted entry is the author\'s, so a part that keeps its lattice keeps its text',
    );

    // MD09 — the bend set's links and animations.
    const cfg9 = parseConfig(draftConfig(DRAFT_COARSE_GRID));
    const explicit9: Segment = ['tail1', [0, 0], [0, 1]];
    const links9 = { chain: bendLinks(cfg9, ['tail']), link: bendLinks(cfg9, [explicit9]), bone: bendLinks(cfg9, ['body']) };
    const anims9 = bendAnimations([{ part: 'strip', links: links9.chain }, { part: 'mark', links: [] }]);
    const names9 = bendAnimationNames('strip');
    say(
      'MD09_THE_BEND_SET_TURNS_EVERY_CHAIN_LINK_THE_SEGMENTS_NAME_BY_15_DEGREES_BOTH_WAYS_AND_NOTHING_ELSE',
      links9.chain.join() === DRAFT_LINKS.join() &&
        links9.link.join() === 'tail1' &&
        links9.bone.length === 0 &&
        Object.keys(anims9).join() === names9.join() &&
        names9.every((n, i) => anims9[n].duration === 0 && anims9[n].tracks.length === 3 && anims9[n].tracks.every((t) => t.property === 'rotate' && t.keys.length === 1 && t.keys[0].t === 0 && t.keys[0].v[0] === (i === 0 ? BEND_DEGREES : -BEND_DEGREES))),
      `${JSON.stringify(links9)}; ${JSON.stringify(Object.keys(anims9))}`,
      `Stage C's bend set: every link of every chain a part's segments name turned by ±${BEND_DEGREES}° about its joint, each on its parent's; a bone segment is not a chain and turns nothing`,
    );

    // MD10 — what refuses the command before anything is written.
    let calls10 = 0;
    const small = refusals(() => meshDraftStage({ config: writeRigFixture(join(root, 'small')).config, parts: join(root, 'small', 'parts-in'), out: join(root, 'small', 'out') }, () => ((calls10 += 1), { status: 0, out: '' }), 'rigc', join(root, 'small', 'scratch'), () => {}));
    const red = meshDraftRun(join(root, 'red'), DRAFT_COARSE_GRID, { failFirstBuild: true });
    say(
      'MD10_A_FIGURE_WITH_NO_SPACING_AND_A_RED_LATTICE_BASELINE_ARE_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
      small !== null && small.problems.length === 1 && small.problems[0].code === 'MESH_DRAFT_FIGURE' && calls10 === 0 && !existsSync(join(root, 'small', 'out')) && red.e !== null && red.e.problems.length >= 1 && red.e.problems.every((p) => p.code === 'MESH_DRAFT_LATTICE_GREEN') && red.e.problems[0].detail.includes('A00_PLANTED') && !existsSync(red.out),
      `the rig fixture: ${codes(small)}, ${calls10} rigc call(s); a red baseline: ${red.e === null ? 'nothing refused' : red.e.problems.map(problemLine).join('; ').slice(0, 300)}`,
      'a gate held against a red baseline is no gate, and a spacing the rule does not give is not raised; both refuse before anything is written',
    );

    // MD11 — the flags.
    const noParts = runCli(['mesh-draft', '--config', 'c.json', '--out', join(root, 'usage')]);
    const unknown = runCli(['mesh-draft', '--config', 'c.json', '--parts', 'p', '--out', join(root, 'usage'), '--grid', '9']);
    say(
      'MD11_MESH_DRAFT_WITHOUT_PARTS_OR_WITH_A_FLAG_IT_DOES_NOT_TAKE_IS_A_USAGE_ERROR',
      noParts.status === 2 && noParts.out.includes('USAGE: mesh-draft needs --parts <value>') && unknown.status === 2 && unknown.out.includes('mesh-draft does not take "--grid"; it takes --config, --parts, --out, --requirements, --idle-keys, --page-edges, --pack-shape, --page-size, --more-triangles') && !existsSync(join(root, 'usage')),
      `${noParts.out.split('\n')[0].trim()} | ${unknown.out.split('\n')[0].trim()}`,
      'the command takes the flags its TAKES row names and no other: no spacing, tolerance or grid is an input, because every number is the figure\'s',
    );

    // MD1868 — a bend reads the first matching row for each attachment, code and pose.
    const plus = 'mesh-draft strip +15@explicit@0';
    const minus = 'mesh-draft strip -15@explicit@0';
    const local = 'MQ_LOCAL_DEFORMATION[(no skin)/strip/strip]';
    const inversion = 'MQ_INVERSION[(no skin)/strip/strip]';
    const bendRows = [
      { code: 'MQ_LOCAL_DEFORMATION', frame: plus, value: 88 },
      { code: local, frame: plus, value: 2 },
      { code: local, frame: plus, value: 99 },
      { code: inversion, frame: minus, value: 3 },
      { code: local, frame: minus, value: 4 },
      { code: inversion, frame: plus, value: 1 },
    ];
    const readBend = (first: Array<{ code: string; frame: string; value: number | null }>) => bendReading({
      candidates: [{ perFrame: first }, { perFrame: bendRows.slice(1).map((row) => ({ ...row, value: row.value * 2 })) }],
    } as Parameters<typeof bendReading>[0], 'strip', 2);
    const firstBend = readBend(bendRows);
    const missingBend = readBend([{ code: local, frame: plus, value: null }, ...bendRows]);
    say(
      'MD1868_BEND_READING_KEEPS_THE_FIRST_SCOPED_VALUE_FOR_EACH_POSE',
      JSON.stringify(firstBend) === JSON.stringify({ lattice: { worst: 4, inverted: 4 }, candidate: { worst: 8, inverted: 8 } }) &&
        missingBend === `rig-c's per-frame table has no reading of "strip" at ${plus} or ${minus}`,
      `${JSON.stringify(firstBend)}; first row missing: ${missingBend}`,
      'The largest local reading is 4 and inversion is 1 + 3. The candidate doubles both. A first match with a null value leaves the reading missing.',
    );

    // MD1849 — two equal triangles of opposite winding cover a 4x2 rectangle.
    const rectangle: MeshAttachment = {
      type: 'mesh', image: 'rectangle', width: 8, height: 4, hull: 4, weights: [[], [], [], []],
      uvs: [0.25, 0.25, 0.75, 0.25, 0.25, 0.75, 0.75, 0.75], triangles: [0, 1, 2, 1, 2, 3],
    };
    const first = overdrawOf({ ...rectangle, triangles: [0, 1, 2] }, 6);
    const mixedWinding = overdrawOf(rectangle, 6);
    const noArt = overdrawOf(rectangle, 0);
    say(
      'MD1849_OVERDRAW_COUNTS_BOTH_WINDINGS_AND_ZERO_ART',
      first === 0.6667 && mixedWinding === 1.3333 && noArt === 0,
      `one triangle ${first}, opposite windings ${mixedWinding}, zero art ${noArt}`,
      'Each triangle has area 4 px squared, so one and two triangles over 6 art pixels round to 0.6667 and 1.3333. Zero art returns 0.',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}
