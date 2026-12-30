import {
  poseRawAnimation as boundaryAnimation, poseRawSetup as boundarySetup, readModel as readBoundaryModel,
} from '@rig-c/core/core';
import { CONTOUR_TURN_STAGE_A_HASHES, writeContourFalloffTurnFixture, writeContourTurnFixture } from '../../fixtures/contour-turn.ts';
import { pngPixelIdentity } from '../../tools/png_identity.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  contourBodyTurnRemedies, RIG_CONTOUR_BODY_TURN_WINDING, RIGC_MODEL_DOCUMENT, readRigInputs, rigStage,
} from '../../src/build.ts';
import { writeTurnWindingFixture } from '../../fixtures/synthetic.ts';
import { type RigcRunner, rigcRunnerAt } from '../../src/check.ts';
import { type MotionSpec } from '../../src/motion.ts';
import { problemLine } from '../../src/errors.ts';
import { readParts, writeParts } from '../../src/parts.ts';
import { encodePngBytes } from '../../src/raster/index.ts';
import { type MeshAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { FixtureCaseReporter, RigSuiteDependencies } from '../../selftest.ts';

/** Actual rig-stage caller and byte controls for the synthetic contour/body turn. */
export function runContourBodyTurnRigCases(
  say: FixtureCaseReporter,
  { buildRig, codes, fixtureChildDiagnostics, refusals, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'fixtureChildDiagnostics' | 'refusals' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('contour-body-turn');
  const fixture = fixtureChildDiagnostics(say);
  try {
    const f = writeContourTurnFixture(dir);
    const out = join(dir, 'refused-rig');
    const red = fixture.runCli(['rig', '--parts', f.parts, '--config', f.config, '--out', out]);
    const remedy = red.out.split('\n').filter(line => /^ {2}FAIL {2}RIG_RIGC_GREEN:/.test(line) && line.includes('RIG_CONTOUR_BODY_TURN_WINDING:'));
    fixture.say(
      'RG1306_CONTOUR_BODY_TURN_A39_GETS_A_NAMED_RIG_REMEDY_WITHOUT_EMISSION',
      red.status === 1 && red.out.includes('A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        red.out.includes('RIG_RIGC_GREEN') && remedy.length === 1 &&
        !/^ {2}FAIL {2}RIG_CONTOUR_BODY_TURN_WINDING:/m.test(red.out) &&
        remedy[0].includes('bodice') && remedy[0].includes('body_turn') &&
        remedy[0].includes('key 4') && remedy[0].includes('1.875') &&
        remedy[0].includes('69') && remedy[0].includes('81.467') && remedy[0].includes('-4.649') &&
        remedy[0].includes('maxEdge') && remedy[0].includes('margin') && remedy[0].includes('tolerance') &&
        remedy[0].includes('bodice_depth.png') && !existsSync(out),
      `canonical rig exit ${red.status}; output exists ${existsSync(out)}; ${remedy[0]?.trim() ?? 'no contour/body-turn remedy'}`,
      'The actual default-propose contour and applied scalar sheet reach rigc; the original A39 still refuses, the diagnostic identifies its measured key and triangle, and --out receives nothing.',
    );

    const digest = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
    const control = (config: string, name: string) => {
      const input = readRigInputs(config, f.parts);
      const built = buildRig(input.cfg, input.parts, input.images);
      const home = join(dir, name);
      mkdirSync(join(home, 'images'), { recursive: true });
      const rig = rigJsonText(built.rig), motion = rigJsonText(built.motion);
      writeFileSync(join(home, 'rig.json'), rig);
      writeFileSync(join(home, 'motion.json'), motion);
      const images = built.images.map(([file, image]) => {
        const bytes = encodePngBytes(image);
        writeFileSync(join(home, 'images', file), bytes);
        return { file, pixels: pngPixelIdentity(bytes, file) };
      });
      // The manifest with one channel of one pixel of one image a level off: it must not be the frozen one (#1740).
      const [moved, original] = built.images[0];
      const off = { ...original, data: new Uint8ClampedArray(original.data) };
      off.data[0] ^= 1;
      const planted = images.map(row => row.file === moved ? { file: moved, pixels: pngPixelIdentity(encodePngBytes(off), moved) } : row);
      const gate = spawnRigc(suiteRigc(), ['build', '--rig', join(home, 'rig.json'), '--motion', join(home, 'motion.json'), '--profile', 'rig-play', '--out', join(home, 'build')]);
      return { gate, rig: digest(rig), motion: digest(motion), images: digest(JSON.stringify(images)), planted: digest(JSON.stringify(planted)), count: images.length, input, built };
    };
    const noTurn = control(f.noTurn, 'no-turn');
    say(
      'RG1307_NO_TURN_CONTOUR_BUILDS_GREEN_AND_PRESERVES_THE_STAGE_A_BYTES',
      noTurn.gate.status === 0 && noTurn.gate.out.includes('SKIP  A39_DEFORM_KEEPS_TRIANGLE_WINDING: no animation carries a deform timeline') &&
        !noTurn.gate.out.includes('RIG_CONTOUR_BODY_TURN_WINDING') &&
        noTurn.rig === CONTOUR_TURN_STAGE_A_HASHES.noTurn.rig && noTurn.motion === CONTOUR_TURN_STAGE_A_HASHES.noTurn.motion &&
        noTurn.images === CONTOUR_TURN_STAGE_A_HASHES.images && noTurn.planted !== CONTOUR_TURN_STAGE_A_HASHES.images && noTurn.count === 6,
      `actual rigc exit ${noTurn.gate.status}; no-turn rig ${noTurn.rig}; motion ${noTurn.motion}; ${noTurn.count} PNG pixel manifest ${noTurn.images}; one pixel off ${noTurn.planted}`,
      'The no-turn drawing is a positive build control with A39 correctly SKIP, and its synthetic Stage A rig/motion bytes and image pixels remain exact; no rendered-appearance claim is made.',
    );
    const lattice = control(f.lattice, 'lattice');
    say(
      'RG1308_LATTICE_BODY_TURN_BUILDS_GREEN_AND_PRESERVES_THE_STAGE_A_BYTES',
      lattice.gate.status === 0 && lattice.gate.out.includes('PASS  A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        !lattice.gate.out.includes('RIG_CONTOUR_BODY_TURN_WINDING') &&
        lattice.rig === CONTOUR_TURN_STAGE_A_HASHES.lattice.rig && lattice.motion === CONTOUR_TURN_STAGE_A_HASHES.lattice.motion &&
        lattice.images === CONTOUR_TURN_STAGE_A_HASHES.images && lattice.planted !== CONTOUR_TURN_STAGE_A_HASHES.images && lattice.count === 6,
      `actual rigc exit ${lattice.gate.status}; lattice rig ${lattice.rig}; motion ${lattice.motion}; ${lattice.count} PNG pixel manifest ${lattice.images}; one pixel off ${lattice.planted}`,
      'The same synthetic source and depth recipe on its existing lattice path stays green at the actual gate and retains the Stage A baseline: rig and motion bytes, image pixels.',
    );

    const input = readRigInputs(f.config, f.parts);
    const built = buildRig(input.cfg, input.parts, input.images);
    const a39 = red.out.split('\n').filter(line => /^\s*FAIL\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING:/.test(line));
    const words = contourBodyTurnRemedies(a39, input.cfg, built);
    const message = words[0] ?? '';
    say(
      'RG1309_THE_PURE_REMEDY_READS_THE_REAL_A39_KEY_AND_RECIPE_NOT_A_LOCAL_ANGLE_ORACLE',
      RIG_CONTOUR_BODY_TURN_WINDING === 'RIG_CONTOUR_BODY_TURN_WINDING' && a39.length === 1 && words.length === 1 &&
        message.includes(RIG_CONTOUR_BODY_TURN_WINDING) && message.includes('bodice') && message.includes('body_turn') &&
        message.includes('key 4') && message.includes('1.875') && message.includes('69') &&
        message.includes('81.467') && message.includes('-4.649') && /1 of 148|1\/148/.test(message) &&
        message.includes('meshes.bodice.contour.maxEdge') && message.includes('meshes.bodice.contour.margin') && message.includes('meshes.bodice.contour.tolerance') &&
        message.includes('bodice_depth.png') && /non.?monoton|not monotone|no single/i.test(message) && !message.includes('\n'),
      `actual core failure ${a39.length} line(s); helper ${words.length} line(s): ${message || 'absent'}`,
      'The helper annotates an actual core refusal and preserves its measured count, key, time, triangle and signed areas, with the authored recipe and sheet; no geometry or safety verdict is reimplemented.',
    );
    const measured = a39[0] ?? '';
    const unrelated = [
      [],
      [measured.replace('FAIL', 'PASS')],
      [measured.replace('A39_DEFORM_KEEPS_TRIANGLE_WINDING', 'A14_NO_FULL_FRAME_MESH')],
      [measured.replace('"body_turn"', '"turn"')],
      [measured.replace('"body_turn"', '"body_turn_extra"')],
      ['FAIL  A39_DEFORM_KEEPS_TRIANGLE_WINDING: no measured key or triangle'],
      [measured.replaceAll('bodice', 'missing_part')],
      [measured.replace('deform bodice/bodice', 'deform bodice/missing_attachment')],
      [measured.replace('"body_yaw_dial"', '"missing_slider"')],
      [measured.replace('key 4 (t=1.875s)', 'key 9 (t=1.875s)')],
      [measured.replace('key 4 (t=1.875s)', 'key 4 (t=1.5s)')],
    ];
    const other = unrelated.map(lines => contourBodyTurnRemedies(lines, input.cfg, built));
    say(
      'RG1310_OTHER_RULES_ANIMATIONS_PASSES_AND_UNRESOLVED_PARTS_GET_NO_CONTOUR_BODY_REMEDY',
      a39.length === 1 && other.every(lines => lines.length === 0),
      `empty/pass/other-rule/head-turn/other-animation/malformed/unknown-part/unknown-attachment/unknown-slider/key-index/key-time diagnostic counts ${other.map(lines => lines.length).join(',')}`,
      'The gate wording alone is not permission to diagnose an unrelated animation, part, rule or unmeasured failure.',
    );
    const noField = [
      contourBodyTurnRemedies(a39, noTurn.input.cfg, noTurn.built),
      contourBodyTurnRemedies(a39, lattice.input.cfg, lattice.built),
      contourBodyTurnRemedies(a39, input.cfg, { ...built, meshReport: built.meshReport.filter(row => row.part !== 'bodice') }),
    ];
    say(
      'RG1311_NO_TURN_LATTICE_AND_ABSENT_CONTOUR_REPORT_ARE_NOT_THIS_REMEDY',
      a39.length === 1 && noField.every(lines => lines.length === 0),
      `no body turn / lattice / no emitted contour report diagnostic counts ${noField.map(lines => lines.length).join(',')}`,
      'Even an authentic A39 line must resolve to this rig stage\'s actual contour body surface before this recipe-specific annotation is appropriate.',
    );
    const span = measured.replace('key 4 (t=1.875s): ', 'BETWEEN key 3 (t=1.40625s) and key 4 (t=1.875s), at t=1.640625s — 50.0% of the way from one to the other: ');
    const spanWords = contourBodyTurnRemedies([span, span], input.cfg, built);
    const repeated = contourBodyTurnRemedies([...a39, ...a39], input.cfg, built);
    const badSpan = contourBodyTurnRemedies([span.replace('key 3 (t=1.40625s)', 'key 3 (t=1.4s)')], input.cfg, built);
    say(
      'RG1312_KEY_AND_SPAN_FRAME_CONTEXT_IS_RETAINED_ONCE_AND_BAD_BOUNDING_TIME_IS_IGNORED',
      a39.length === 1 && repeated.length === 1 && repeated[0] === message && spanWords.length === 1 &&
        spanWords[0].includes('BETWEEN key 3 (t=1.40625s) and key 4 (t=1.875s), at t=1.640625s') &&
        spanWords[0].includes('triangle 69 [37,40,39] 81.467 -> -4.649px²') && badSpan.length === 0,
      `repeated key ${repeated.length}; planted syntax-only span ${spanWords.length}; wrong bounding key time ${badSpan.length}`,
      'The span is a parser control carrying the planted witness, not a measured interpolated-pose claim; both bounding key times must exist in the actual generated timeline.',
    );
    const unnamedSheet = contourBodyTurnRemedies(a39, input.cfg, { ...built, depthReferences: [] });
    say(
      'RG1313_AN_ABSENT_OPTIONAL_DEPTH_REFERENCE_NAMES_NO_INVENTED_SHEET',
      a39.length === 1 && unnamedSheet.length === 1 && unnamedSheet[0].includes('depth sheet') && !unnamedSheet[0].includes('bodice_depth.png'),
      `optional reference absent: ${unnamedSheet.length} annotation(s), declared sheet filename ${unnamedSheet[0]?.includes('bodice_depth.png') === true ? 'invented' : 'not invented'}`,
      'The measured contour refusal remains actionable without an optional depth filename; absence never invents a source name.',
    );
    const imported = JSON.parse(readFileSync(f.config, 'utf8')) as Record<string, unknown>;
    (imported.motion as Record<string, unknown>).animations_from = 'imported-body-turn.json';
    writeFileSync(join(dir, 'imported-body-turn.json'), JSON.stringify({ spec: 'rigc-motion/1', animations: { body_turn: built.motion.animations.body_turn } }));
    const importedConfig = join(dir, 'imported-config.json');
    writeFileSync(importedConfig, JSON.stringify(imported));
    const importedScratch = join(dir, 'imported-scratch');
    mkdirSync(importedScratch, { recursive: true });
    let importedGateCalls = 0;
    const plantedGate: RigcRunner = () => { importedGateCalls++; return { status: 1, out: measured }; };
    const importedOut = join(dir, 'imported-out');
    const importedError = refusals(() => rigStage({ config: importedConfig, parts: f.parts, out: importedOut }, plantedGate, importedScratch, () => {}));
    say(
      'RG1314_IMPORTED_BODY_TURN_KEEPS_THE_GATE_REFUSAL_WITHOUT_A_GENERATED_FIELD_REMEDY',
      a39.length === 1 && importedGateCalls === 1 && importedError?.problems.length === 1 &&
        importedError.problems[0].code === 'RIG_RIGC_GREEN' && importedError.problems[0].detail.includes('A39_DEFORM_KEEPS_TRIANGLE_WINDING') &&
        !importedError.problems[0].detail.includes(RIG_CONTOUR_BODY_TURN_WINDING) && !existsSync(importedOut),
      `injected refusal calls ${importedGateCalls}; ${codes(importedError)}; generated-field annotation ${importedError?.problems.some(problem => problem.detail.includes(RIG_CONTOUR_BODY_TURN_WINDING)) === true}; output exists ${existsSync(importedOut)}`,
      'This is a caller-ownership control using an injected real refusal string, not another core measurement: an imported body_turn is not the generated field the recipe annotation describes.',
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Issue #1578: the stock gate and its staged topology on each side of the falloff change. */
export function runContourFalloffTurnRigCases(
  say: FixtureCaseReporter,
  { refusals, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'refusals' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('contour-falloff-turn');
  try {
    const runner = rigcRunnerAt(suiteRigc(), spawnRigc);
    const run = (name: string, parts: string, config: string) => {
      const out = join(dir, name);
      const scratch = join(dir, `${name}-scratch`);
      const calls: Array<{
        status: number; out: string; mesh: MeshAttachment; times: number[]; model: string | null;
        peakBodyDepth: number; unitDepth: number | undefined;
      }> = [];
      const error = refusals(() => rigStage({ parts, config, out }, (args) => {
        const rig = JSON.parse(readFileSync(join(scratch, 'rig.json'), 'utf8')) as RigSpec;
        const motion = JSON.parse(readFileSync(join(scratch, 'motion.json'), 'utf8')) as MotionSpec;
        const body = motion.animations.body_turn as {
          deform?: Array<{ slot: string; keys: Array<{ t: number; vertices?: number[] }> }>;
          tracks?: Array<{ group?: string; keys: Array<{ derive?: { depth?: Record<string, number> } }> }>;
        } | undefined;
        const keys = body?.deform?.find(d => d.slot === 'topwear')?.keys ?? [];
        const offsets = keys[4]?.vertices ?? [];
        let peakBodyTravel = 0;
        for (let i = 0; i < offsets.length; i += 2) peakBodyTravel = Math.max(peakBodyTravel, Math.hypot(offsets[i], offsets[i + 1]));
        const peakBodyDepth = peakBodyTravel / Math.sin(Math.PI / 12);
        const unitDepth = body?.tracks?.find(track => track.group === 'body_turn_units')?.keys[4]?.derive?.depth?.tab_bone;
        const call = runner(args);
        const modelPath = join(scratch, 'build', RIGC_MODEL_DOCUMENT);
        const model = call.status === 0 && existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : null;
        calls.push({ ...call, mesh: rig.skins.default.topwear.topwear as MeshAttachment, times: keys.map(key => key.t), model, peakBodyDepth, unitDepth });
        return call;
      }, scratch, () => {}));
      return { count: calls.length, gate: calls[0], error, emitted: existsSync(out) };
    };
    const windingFailure = (out: string): string => out.split('\n').find(line =>
      /^\s*FAIL\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING: animation "body_turn" .*deform topwear\/topwear key 4 \(t=1\.875s\)/.test(line),
    )?.trim() ?? '';
    const shape = ({ hull, uvs, triangles }: MeshAttachment): string => JSON.stringify({ hull, uvs, triangles });
    const minimumArea = (model: string, time: number): number => {
      const doc = readBoundaryModel(model);
      const rest = boundarySetup(doc).drawn.find(d => d.slot === 'topwear' && d.kind === 'mesh');
      const posed = boundaryAnimation(doc, 'body_turn', [time], {}, 'setup').at(-1)?.drawn.find(d => d.slot === 'topwear' && d.kind === 'mesh');
      if (rest === undefined || posed === undefined || rest.triangles.length === 0 || !isDeepStrictEqual(rest.triangles, posed.triangles)) return NaN;
      const area = (v: readonly number[], a: number, b: number, c: number): number => (
        (v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * c] - v[2 * a]) * (v[2 * b + 1] - v[2 * a + 1])
      ) / 2;
      let min = Infinity;
      for (let i = 0; i < rest.triangles.length; i += 3) {
        const [a, b, c] = rest.triangles.slice(i, i + 3);
        min = Math.min(min, Math.sign(area(rest.vertices, a, b, c)) * area(posed.vertices, a, b, c));
      }
      return min;
    };

    const fixtures = ([250, 400] as const).map(depthScale => ({
      depthScale, f: writeContourFalloffTurnFixture(join(dir, `scale-${depthScale}`), depthScale),
    }));
    let referenceTopology: string | undefined;
    for (const { depthScale, f } of fixtures) {
      const red = run(`linear-${depthScale}`, f.parts, f.config('linear'));
      const green = run(`default-${depthScale}`, f.parts, f.config('default'));
      const witness = windingFailure(red.gate?.out ?? '');
      const redArea = Number(/triangle \d+ \[[\d,]+\] [0-9.]+ -> (-[0-9.]+)px²/.exec(witness)?.[1]);
      const g = green.gate;
      const topology = g === undefined ? undefined : shape(g.mesh);
      referenceTopology ??= topology;
      const sameTopology = red.gate !== undefined && g !== undefined &&
        g.mesh.triangles.length === 70 * 3 && topology === shape(red.gate.mesh) && topology === referenceTopology;
      const sameKeys = red.gate !== undefined && g !== undefined && g.times[4] === 1.875 && isDeepStrictEqual(g.times, red.gate.times);
      const area = g?.model === undefined || g.model === null || !sameKeys ? NaN : minimumArea(g.model, g.times[4]);
      // The authored planes quantize to body/plateau levels 10/85 or 16/97.
      const [medianLevel, plateauLevel, unitZ] = depthScale === 250 ? [10, 85, 30] : [16, 97, 48];
      const zRef = pyRound(medianLevel * 250 / 255, 4);
      const expectedPeak = plateauLevel * 250 / 255 - zRef;
      const expectedUnit = pyRound(unitZ - zRef, 4);
      const placed = [red.gate, g].every(gate => gate !== undefined &&
        Math.abs(gate.peakBodyDepth - expectedPeak) < 1e-4 && gate.unitDepth === expectedUnit);
      say(
        `RG1578_LINEAR_REFUSES_AND_DEFAULT_PASSES_A39_ON_THE_SAME_CONTOUR_${depthScale}`,
        red.count === 1 && red.gate?.status === 1 && red.error?.problems.length === 1 && red.error.problems[0].code === 'RIG_RIGC_GREEN' &&
          witness.includes('4 of 70 triangle(s) reverse winding') && redArea < 0 && !red.emitted &&
          green.count === 1 && g?.status === 0 && green.error === null && green.emitted &&
          /^\s*PASS\s+A39_DEFORM_KEEPS_TRIANGLE_WINDING\s*$/m.test(g.out) && sameTopology && sameKeys && placed &&
          Number.isFinite(area) && area > 0,
        `depth placement scale ${depthScale}, pivot 0; generated surface/unit depth ${g?.peakBodyDepth}/${g?.unitDepth}px; linear exit ${red.gate?.status}, output ${red.emitted}, witness area ${redArea}px²; default exit ${g?.status}, output ${green.emitted}, minimum area ${area}px² at t=1.875s; shared topology ${sameTopology}, same keys ${sameKeys}`,
        'A39 measures the body slider at both depth placements. Generated surface offsets and the independent unit track verify the placements on the shared contour topology.',
      );
    }
    const { f: widePlacement } = fixtures[1];
    const doubled = run('doubled', widePlacement.parts, widePlacement.config('doubled'));
    const overlap = doubled.error?.problems[0];
    say(
      'RG1578_DOUBLED_CONTOUR_SUPPORT_REFUSES_UPSTREAM_WITH_NOMINAL_WEIGHTS',
      doubled.count === 0 && !doubled.emitted && doubled.error?.problems.length === 1 && overlap?.code === 'RIG_CONTOUR_REGIONS_OVERLAP' &&
        overlap.object === 'config.meshes.topwear.contour.regions' &&
        overlap.detail.includes('takes weight 0.25 from region "collar" and 1 from region "seam"'),
      `Core calls ${doubled.count}; output ${doubled.emitted}; ${overlap === undefined ? 'no refusal' : problemLine(overlap)}`,
      'The original band ends before the seam witness. Doubling it conflicts at a generated vertex and reports the original shares before easing.',
    );
    const stronger = writeContourFalloffTurnFixture(join(dir, 'stronger'), 400, true);
    const strong = run('stronger-default', stronger.parts, stronger.config('default'));
    const strongWitness = windingFailure(strong.gate?.out ?? '');
    say(
      'RG1578_A_STRONGER_GENERATED_FOLD_STILL_REFUSES_WITH_DEFAULT_FALLOFF',
      strong.count === 1 && strong.gate?.status === 1 && strong.error?.problems.length === 1 && strong.error.problems[0].code === 'RIG_RIGC_GREEN' &&
        strongWitness.includes('reverse winding') && !strong.emitted,
      `Core exit ${strong.gate?.status}; output ${strong.emitted}; ${strongWitness.split('. The mesh')[0]}`,
      'An independently generated stronger scalar ramp on the eased contour still reverses visible triangles at the body key.',
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Issues #1581 and #1582: generated tuples and coupled-band verdicts through the Parts rig stage. */
export function runTurnWindingRigCases(
  say: FixtureCaseReporter,
  { refusals, resolveRigImport, spawnRigc, suiteRigc, temp }: Pick<RigSuiteDependencies,
    | 'refusals' | 'resolveRigImport' | 'spawnRigc' | 'suiteRigc' | 'temp'
  >,
): void {
  const dir = temp('turn-winding');
  try {
    const modelCli = join(dirname(fileURLToPath(resolveRigImport('@rig-c/core/package.json'))), 'cli_core.ts');
    const suppliers = [
      ['ROUND_TRIP', rigcRunnerAt(suiteRigc(), spawnRigc), 'validate (spine-core round trip +'],
      ['MODEL', rigcRunnerAt(modelCli, (bin, args) => spawnRigc(process.execPath, [bin, ...args])), 'validate (the model side over the document +'],
    ] as const;
    const fixtures = {
      shared: writeTurnWindingFixture(join(dir, 'shared'), 'shared'),
      stronger: writeTurnWindingFixture(join(dir, 'stronger'), 'shared'),
      separate: writeTurnWindingFixture(join(dir, 'separate'), 'separate'),
      'head-only': writeTurnWindingFixture(join(dir, 'head-only'), 'head-only'),
    };
    const strongerManifestPath = join(fixtures.stronger.parts, 'parts.json');
    const strongerManifest = readParts(strongerManifestPath);
    const exact = (got: string[], expected: string[]) => JSON.stringify([...got].sort()) === JSON.stringify([...expected].sort());
    if (!exact(strongerManifest.parts.map(p => p.name), ['topwear', 'face']) ||
      strongerManifest.parts.some(p => p.depth?.zScale !== 110)) {
      throw new Error('The stronger winding control requires topwear and face with zScale 110');
    }
    writeParts(strongerManifestPath, {
      ...strongerManifest,
      parts: strongerManifest.parts.map(p => ({ ...p, depth: { ...p.depth!, zScale: 165 } })),
    });
    const a39 = 'A39_DEFORM_KEEPS_TRIANGLE_WINDING';
    const a53 = 'A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING';
    const headDials = ['yaw', 'pitch'];
    const bodyDials = [...headDials, 'body_yaw_dial'];
    const headPairs = ['-15,-12', '-15,12', '15,-12', '15,12'];
    // Columns are head yaw, pitch, body yaw. The neutral axis stays in each pair.
    const bodyTuples = [
      '-15,-12,-15', '-15,-12,15', '-15,12,-15', '-15,12,15',
      '15,-12,-15', '15,-12,15', '15,12,-15', '15,12,15',
      '-15,-12,0', '-15,12,0', '15,-12,0', '15,12,0',
      '-15,0,-15', '-15,0,15', '15,0,-15', '15,0,15',
      '0,-12,-15', '0,-12,15', '0,12,-15', '0,12,15',
    ];
    type TurnInput = { slider: string; value: number };
    type BandDiagnostic = {
      region: string;
      vertices_adjusted: number;
      largest_share_change: number;
      triggering_tuples: TurnInput[][];
      outcome: 'adjusted' | 'fallback';
    };
    type ReportRow = { part: string; coupled_turn_bands?: BandDiagnostic[] };
    const reportFile = 'mesh_report.json';
    const readReport = (path: string): ReportRow[] => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as ReportRow[] : [];
    const diagnosticRows = (rows: ReportRow[]) => rows.filter(row => Object.hasOwn(row, 'coupled_turn_bands'));
    const tupleValue = (inputs: readonly TurnInput[], dials: string[]) => {
      const values = new Map(inputs.map(({ slider, value }) => [slider, value]));
      return inputs.length === dials.length && dials.every(dial => values.has(dial))
        ? dials.map(dial => values.get(dial)).join(',') : JSON.stringify(inputs);
    };
    const tupleValues = (rig: RigSpec, dials: string[]) => (rig.invariants?.deformSliderCombinations ?? [])
      .map(({ inputs }) => tupleValue(inputs, dials));
    const readDeformTargets = (motion: MotionSpec, animation: string) => {
      const anim = motion.animations[animation] as { deform?: Array<{ slot: string; attachment: string }> } | undefined;
      return anim?.deform?.map(({ slot, attachment }) => `${slot}/${attachment}`) ?? [];
    };

    for (const [supplier, core, heading] of suppliers) {
      for (const variant of ['shared', 'stronger', 'separate', 'head-only'] as const) {
        const label = `${supplier}-${variant}`;
        const scratch = join(dir, `${label}-scratch`), out = join(dir, label);
        const calls: Array<{ status: number; out: string; rig: RigSpec; motion: MotionSpec; report: ReportRow[] }> = [];
        const log: string[] = [];
        const error = refusals(() => rigStage({ ...fixtures[variant], out }, args => {
          const rig = JSON.parse(readFileSync(join(scratch, 'rig.json'), 'utf8')) as RigSpec;
          const motion = JSON.parse(readFileSync(join(scratch, 'motion.json'), 'utf8')) as MotionSpec;
          const report = readReport(join(scratch, reportFile));
          const call = core(args);
          calls.push({ ...call, rig, motion, report });
          return call;
        }, scratch, line => log.push(line)));
        const gate = calls[0];
        const lines = gate?.out.split('\n') ?? [];
        const measured = lines.flatMap(line => {
          const counts = line.match(/\bdeformSliderCombinationsMeasured=(\d+)\b.*\bdeformSliderCombinationsUnmeasured=(\d+)\b/);
          return counts === null ? [] : [`${counts[1]}/${counts[2]}`];
        });
        const rigFile = join(out, 'rig.json'), motionFile = join(out, 'motion.json');
        const a39Green = lines.filter(line => line === `  PASS  ${a39}`).length === 2;
        const a53Green = lines.filter(line => line === `  PASS  ${a53}`).length === 2;
        const correctSupplier = calls.length === 1 && gate.out.includes(heading);
        const stagedRows = diagnosticRows(gate?.report ?? []);
        const bands = stagedRows[0]?.coupled_turn_bands;
        const band = bands?.[0];
        const triggers = band?.triggering_tuples?.map(inputs => tupleValue(inputs, bodyDials)) ?? [];
        const namedBand = stagedRows.length === 1 && stagedRows[0].part === 'topwear' && bands?.length === 1 &&
          band?.region === 'collar' && triggers.length > 0 && triggers.every(value => bodyTuples.includes(value)) &&
          Number.isInteger(band.vertices_adjusted) && band.vertices_adjusted >= 0 &&
          Number.isFinite(band.largest_share_change) && band.largest_share_change >= 0 && band.largest_share_change <= 1;
        const headOnly = variant === 'head-only';
        const expected = headOnly ? headPairs : bodyTuples;
        const dials = headOnly ? headDials : bodyDials;
        const head = gate === undefined ? [] : readDeformTargets(gate.motion, 'turn');
        const pitch = gate === undefined ? [] : readDeformTargets(gate.motion, 'tilt');
        const body = gate === undefined ? [] : readDeformTargets(gate.motion, 'body_turn');
        const headTargets = variant === 'shared' || variant === 'stronger' ? ['face/face', 'topwear/topwear'] : ['face/face'];
        const stagedMembership = gate !== undefined && exact(tupleValues(gate.rig, dials), expected) &&
          exact(head, headTargets) && exact(pitch, headTargets) && exact(body, headOnly ? [] : ['topwear/topwear']);

        if (variant === 'stronger') {
          const failures = lines.filter(line => line.startsWith('  FAIL  ')).map(line => line.trim());
          const single = failures.find(line => line.startsWith(`FAIL  ${a39}:`) &&
            line.includes('deform topwear/topwear key ') && line.includes('reverse winding'));
          const combined = failures.find(line => line.startsWith(`FAIL  ${a53}:`) &&
            line.includes('"yaw"=-15 ("turn", t=0.000000s, key 0 at 0.000000s)') &&
            line.includes('"body_yaw_dial"=-15 ("body_turn", t=0.000000s, key 0 at 0.000000s)') &&
            line.includes('"pitch"=0 ("tilt", t=0.750000s, key 2 at 0.750000s)') &&
            /topwear\/topwear: [12] of 2 triangle\(s\) reverse winding/.test(line));
          const mesh = gate?.rig.skins.default.topwear.topwear as MeshAttachment | undefined;
          const collarShares = mesh?.weights.map(row => row.find(influence => influence.bone === 'collar')?.weight ?? 0);
          const problem = error?.problems[0];
          const fallbackLog = log.find(line => line.includes('topwear') && line.includes('collar') && /fallback|fall back|fell back/i.test(line));
          // The fallback line must carry its triggering tuples, so it explains Core's A53 line beside it.
          const tupleLines = (band?.triggering_tuples ?? []).map(tuple => `    mesh triggering tuple: ${tuple.map(({ slider, value }) => `${slider}=${value}`).join(', ')}`);
          const fallbackAt = fallbackLog === undefined ? -1 : log.indexOf(fallbackLog);
          const fallbackTuples = fallbackAt < 0 ? [] : log.slice(fallbackAt + 1, fallbackAt + 1 + tupleLines.length);
          const tuplesNamed = tupleLines.length > 0 && JSON.stringify(fallbackTuples) === JSON.stringify(tupleLines) &&
            tupleLines.includes('    mesh triggering tuple: yaw=-15, pitch=0, body_yaw_dial=-15');
          say(
            `RG1582_${supplier}_STRONGER_SHARED_CELL_FALLS_BACK_AND_REFUSES_BEFORE_EMISSION`,
            correctSupplier && gate.status === 1 && stagedMembership && single !== undefined && combined !== undefined &&
              failures.every(line => line.startsWith(`FAIL  ${a39}:`) || line.startsWith(`FAIL  ${a53}:`)) &&
              JSON.stringify(collarShares) === '[0.8,0.21543,0,0]' &&
              error?.problems.length === 1 && problem?.code === 'RIG_RIGC_GREEN' &&
              problem.detail.includes(single) && problem.detail.includes(combined) &&
              namedBand && band?.outcome === 'fallback' && fallbackLog !== undefined && tuplesNamed && !existsSync(out),
            `exit ${gate?.status}; collar shares ${collarShares}; output exists ${existsSync(out)}; staged band ${JSON.stringify(bands)}; ` +
              `fallback log ${fallbackLog ?? 'absent'}; fallback tuples ${JSON.stringify(fallbackTuples)}; ${single ?? 'no named A39 witness'}; ${combined ?? 'no named A53 witness'}`,
            'Both scalar placements rise from zScale 110 to 165. The restored collar shares still fold under individual and combined deforms, so the stock gate refuses before emission.',
          );
          continue;
        }

        const writtenRig = existsSync(rigFile) ? JSON.parse(readFileSync(rigFile, 'utf8')) as RigSpec : null;
        const tuples = writtenRig === null ? [] : tupleValues(writtenRig, dials);
        const report = readReport(join(out, reportFile));
        const emittedRows = diagnosticRows(report);
        const green = correctSupplier && gate.status === 0 && error === null && a39Green && a53Green &&
          measured.length === 2 && measured.every(count => count === `${expected.length}/0`) &&
          stagedMembership && exact(tuples, expected) && existsSync(motionFile) && report.some(row => row.part === 'topwear');
        const detail = `exit ${gate?.status}; A39 PASS twice ${a39Green}; A53 PASS twice ${a53Green}; measured/unmeasured ${measured.join(' and ')}; ` +
          `draw targets ${head}/${pitch}/${body}; tuples [${tuples.join('; ')}]` +
          (error === null ? '' : `; ${error.problems.map(p => p.detail).join(' | ')}`);
        if (variant === 'shared') {
          say(
            `RG1582_${supplier}_SHARED_EASED_CELL_ADJUSTED_AND_MEASURED`,
            green && namedBand && band?.outcome === 'adjusted' && band.vertices_adjusted > 0 && band.largest_share_change > 0 &&
              triggers.includes('-15,0,-15') && isDeepStrictEqual(stagedRows, emittedRows),
            `${detail}; staged band ${JSON.stringify(bands)}; emitted band ${JSON.stringify(emittedRows[0]?.coupled_turn_bands)}`,
            'The generated spacing-400 torso cell shares both yaw deforms. The collar adjustment records the yaw −15 pair at neutral pitch, and Core measures the exact tuple set before and after packing.',
          );
          continue;
        }
        say(
          `RG1581_${supplier}_${headOnly ? 'HEAD_ONLY_PAIRS' : 'SEPARATE_HEAD_BODY_TUPLES'}_MEASURED`,
          green && gate.report.some(row => row.part === 'topwear') && stagedRows.length === 0 && emittedRows.length === 0,
          `${detail}; coupled-band report rows staged/emitted ${stagedRows.length}/${emittedRows.length}`,
          'Each expected tuple is present in the generated and emitted spec and measured before and after packing. With no shared targets, the coupled-band diagnostic field is absent.',
        );
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
