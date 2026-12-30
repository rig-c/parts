import { COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC } from '../../src/runstamp.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readFrameSet } from '../../src/check.ts';
import { failLine as printedFailLine, type Problem, problemLine } from '../../src/errors.ts';
import { serializeParts } from '../../src/parts.ts';
import { rigParts } from '../../fixtures/rig.ts';
import { type ComposedScene, composeFromFiles, SCENE_REPORT_FILE } from '../../src/scene.ts';
import { queryScenePlacement } from '../../src/scene-placement.ts';
import { sceneOutputFiles, sceneText, writeCanvasClipSceneFixture } from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, readComposeRefusal, composeFail } from './scene-support.ts';

/** Compare the public placement query with compose on the small canvas_clip build. */
function runScenePlacementQueryControls(
  dir: string, say: FixtureCaseReporter, refusals: SceneSuiteDependencies['refusals'],
): void {
  const canvas = { width: 24, height: 24 };
  const build = 'figure';
  const scale = 0.50000001;
  // The small fixture's cloth [10, 10, 26, 18] and eye [16, 26, 20, 28] span [10, 10, 26, 28].
  const cases = [
    { name: 'SC1725A_STRICTLY_INSIDE_IS_UNUSED', id: 'inside', offset: [-6, -6], bounds: [4, 4, 20, 22], clipped: undefined },
    { name: 'SC1725B_EXACT_EDGE_CONTACT_IS_UNUSED', id: 'edge', offset: [-2, -4], bounds: [8, 6, 24, 24], clipped: undefined },
    { name: 'SC1725O_EXACT_ORIGIN_CONTACT_IS_UNUSED', id: 'origin', offset: [-10, -10], bounds: [0, 0, 16, 18], clipped: undefined },
    { name: 'SC1725D_LEFT_OVERFLOW_CLIPS', id: 'left', offset: [-11, -6], bounds: [-1, 4, 15, 22], clipped: [0, 4, 15, 22] },
    { name: 'SC1725E_TOP_OVERFLOW_CLIPS', id: 'top', offset: [-6, -11], bounds: [4, -1, 20, 17], clipped: [4, 0, 20, 17] },
    { name: 'SC1725F_RIGHT_OVERFLOW_CLIPS', id: 'right', offset: [-1, -6], bounds: [9, 4, 25, 22], clipped: [9, 4, 24, 22] },
    { name: 'SC1725G_BOTTOM_OVERFLOW_CLIPS', id: 'bottom', offset: [-6, -3], bounds: [4, 7, 20, 25], clipped: [4, 7, 20, 24] },
    // 26 × 0.50000001 = 13.00000026, rounded to 13 before the 11 px translation.
    { name: 'SC1725H_NON_UNIT_SCALE_ROUNDS_TO_THE_CANVAS_EDGE', id: 'rounded', offset: [11, -3], scale, bounds: [16, 2, 24, 11], clipped: undefined },
  ];
  const characters = cases.map(row => ({
    id: row.id, build, offset: row.offset,
    ...(row.scale === undefined ? {} : { scale: row.scale }),
    ...(row.clipped === undefined ? {} : { canvas_clip: true }),
  }));
  const expected = cases.map(({ id, bounds, clipped }) => ({
    id, bounds, overflow: clipped !== undefined, clip: clipped === undefined ? 'unused' : 'ok',
  }));
  const order = characters.map(({ id }) => id).reverse();
  const scene = (tag: string, cast: typeof characters, drawOrder = order, home = dir): string => {
    const source = join(home, `placement-${tag}.json`);
    writeFileSync(source, sceneText({ canvas, characters: cast, order: drawOrder }));
    return source;
  };
  const source = scene('query', characters);
  let rows: ReturnType<typeof queryScenePlacement> = [];
  const queryRefusal = refusals(() => { rows = queryScenePlacement(source); });
  let composed: ComposedScene['report']['characters'] = [];
  const composeRefusal = refusals(() => { composed = composeFromFiles(source).report.characters; });
  const why = 'issue #1725: the query reads the placed part union and predicts the compose placement verdict';
  const refusalNames = (problems: readonly Problem[]) => problems.map(({ code, object }) => `${code} ${object}`).join(' | ');
  for (const [i, control] of cases.entries()) {
    const row = rows[i];
    const report = composed[i];
    say(control.name,
      isDeepStrictEqual(row, expected[i]) && report?.id === control.id && isDeepStrictEqual(report.bounds, control.bounds) &&
        isDeepStrictEqual(report.clipped_bounds, control.clipped) && report.canvas_clip === (control.clipped === undefined ? undefined : true),
      `query ${queryRefusal === null ? JSON.stringify(row) : refusalNames(queryRefusal.problems)}; ` +
        `compose ${composeRefusal === null ? JSON.stringify([report?.bounds, report?.clipped_bounds]) : refusalNames(composeRefusal.problems)}`, why);
  }

  const edge = expected[1];
  // Plant the inclusive comparisons that would turn exact contact into overflow.
  const contactIsOverflow = ([x0, y0, x1, y1]: number[]) => x0 <= 0 || y0 <= 0 || x1 >= canvas.width || y1 >= canvas.height;
  const plantedEdge = { ...edge, overflow: contactIsOverflow(edge.bounds) };
  say('SC1725C_INCLUSIVE_OVERFLOW_COMPARATOR_FAILS_AT_EDGE_CONTACT',
    plantedEdge.overflow && !isDeepStrictEqual(plantedEdge, edge),
    `on ${JSON.stringify(edge.bounds)} exclusive overflow is false; planted inclusive overflow is ${plantedEdge.overflow}`, why);

  const onlyHome = join(dir, 'placement-manifest-only');
  const onlyBuild = join(onlyHome, build);
  mkdirSync(onlyBuild, { recursive: true });
  cpSync(join(dir, build, 'parts.json'), join(onlyBuild, 'parts.json'));
  const onlySource = scene('query', characters, order, onlyHome);
  const onlyRows = queryScenePlacement(onlySource);
  say('SC1725I_PARTS_JSON_ALONE_RETURNS_ROWS_IN_DECLARATION_ORDER',
    isDeepStrictEqual(onlyRows, expected) && isDeepStrictEqual(rows, expected),
    `declared ${expected.map(row => row.id).join(', ')}; draw order ${order.join(', ')}; manifest-only query ${onlyRows.map(row => row.id).join(', ')}`, why);

  const forcedClip = characters.filter(row => row.canvas_clip === undefined).map(row => ({ ...row, canvas_clip: true }));
  const forcedSource = scene('unused', forcedClip, forcedClip.map(row => row.id));
  const unused = refusals(() => composeFromFiles(forcedSource))?.problems ?? [];
  say('SC1725J_COMPOSE_REFUSES_UNUSED_CLIP_FOR_INSIDE_CONTACT_AND_ROUNDED_BOXES',
    isDeepStrictEqual(queryScenePlacement(forcedSource), expected.filter(row => !row.overflow)) &&
      unused.length === forcedClip.length && forcedClip.every(({ id }, i) =>
        unused[i]?.code === 'SCENE_CHARACTER_CLIP_UNUSED' && unused[i]?.object === `scene.characters[${i}] "${id}"`),
    `explicit clip on ${forcedClip.map(row => row.id).join(', ')}: ${refusalNames(unused)}`, why);

  const bare = scene('undeclared', characters.map(({ canvas_clip: _clip, ...row }) => row));
  const required = refusals(() => composeFromFiles(bare))?.problems ?? [];
  const overflowing = expected.flatMap((row, index) => row.overflow ? [{ row, index }] : []);
  say('SC1725K_COMPOSE_REFUSES_UNDECLARED_OVERFLOW_ON_ALL_FOUR_EDGES',
    isDeepStrictEqual(queryScenePlacement(bare), expected) && required.length === overflowing.length &&
      overflowing.every(({ row, index }, i) => required[i]?.code === 'SCENE_CHARACTER_INSIDE_CANVAS' &&
        required[i]?.object === `scene.characters[${index}] "${row.id}"` && required[i]?.detail.includes(`canvas px [${row.bounds.join(', ')}]`)),
    `no clip declaration: ${refusalNames(required)}`, why);

  const emptySource = scene('empty', [{ id: 'empty', build, offset: [-26, -6], canvas_clip: true }], ['empty']);
  const empty = queryScenePlacement(emptySource);
  const emptyProblems = refusals(() => composeFromFiles(emptySource))?.problems ?? [];
  say('SC1725L_ZERO_WIDTH_INTERSECTION_IS_EMPTY_AND_COMPOSE_REFUSES',
    isDeepStrictEqual(empty, [{ id: 'empty', bounds: [-16, 4, 0, 22], overflow: true, clip: 'empty' }]) &&
      emptyProblems.length === 1 && emptyProblems[0]?.code === 'SCENE_CHARACTER_CLIP_EMPTY' &&
      emptyProblems[0]?.object === 'scene.characters[0] "empty"' && emptyProblems[0]?.detail.includes('canvas px [-16, 4, 0, 22]'),
    `query ${JSON.stringify(empty)}; compose ${emptyProblems.map(problemLine).join(' | ')}`, why);

  const absentBuild = 'placement-missing-manifest';
  cpSync(join(dir, build), join(dir, absentBuild), { recursive: true, filter: path => basename(path) !== 'parts.json' });
  const missingManifestSource = scene('missing-manifest', [{ ...characters[0], build: absentBuild }], ['inside']);
  const missingScene = join(dir, 'placement-missing-scene.json');
  for (const { name, path, code, object } of [
    { name: 'SC1725M_MISSING_MANIFEST_REFUSAL_MATCHES_COMPOSE', path: missingManifestSource,
      code: 'SCENE_BUILD_PRESENT', object: join(dir, absentBuild, 'parts.json') },
    { name: 'SC1725N_MISSING_SCENE_REFUSAL_MATCHES_COMPOSE', path: missingScene, code: 'SCENE_FILE', object: missingScene },
  ]) {
    const queryProblems = refusals(() => queryScenePlacement(path))?.problems ?? [];
    const composeProblems = refusals(() => composeFromFiles(path))?.problems ?? [];
    say(name, queryProblems.length === 1 && queryProblems[0]?.code === code && queryProblems[0]?.object === object &&
      isDeepStrictEqual(queryProblems, composeProblems),
    `query ${queryProblems.map(problemLine).join(' | ')}; compose ${composeProblems.map(problemLine).join(' | ')}`, why);
  }
}

/** Setup placement is reported and receipted, with native art kept for animation. */
export function runCanvasClipSceneControls(
  dir: string, legacyReceiptOut: string, say: FixtureCaseReporter,
  { entries, lastLines, readJsonFile, refusals, runCli }: Pick<
    SceneSuiteDependencies,
    'entries' | 'lastLines' | 'readJsonFile' | 'refusals' | 'runCli'
  >,
): void {
  const smallDir = join(dir, 'clip-small');
  const exactDir = join(dir, 'clip-exact');
  const small = writeCanvasClipSceneFixture(smallDir, 'small');
  const exact = writeCanvasClipSceneFixture(exactDir, 'exact');
  runScenePlacementQueryControls(smallDir, say, refusals);
  const compose = (source: string, out: string) => runCli(['compose', '--scene', source, '--out', out]);
  const green = (home: string, source: string, name: string, bounds: number[], clipped: number[], backdrop = false, outputName = 'green'): string => {
    const out = join(home, outputName);
    const sourceImages = join(home, 'figure', 'rig', 'images');
    const imagePairs = sceneOutputFiles(sourceImages).filter(file => file.endsWith('.png'))
      .map(file => ({ source: join(sourceImages, file), emitted: `figure.${file}` }));
    if (backdrop) imagePairs.push({ source: join(home, 'backdrop.png'), emitted: 'scene-plate.0.png' });
    const originals = imagePairs.map(pair => readFileSync(pair.source));
    const sceneSha = createHash('sha256').update(readFileSync(source)).digest('hex');
    const run = compose(source, out);
    const check = readJsonFile(join(out, 'check', 'check.json'));
    const report = readJsonFile(join(out, SCENE_REPORT_FILE));
    const receipt = readJsonFile(join(out, COMPOSE_RUN_FILE));
    const row = (report?.characters as Array<Record<string, unknown>> | undefined)?.[0];
    const receiptRow = (receipt?.characters as Array<{ id: string; placement?: Record<string, unknown> }> | undefined)?.[0];
    const binding = receipt?.scene as { path?: string; sha256?: string } | undefined;
    const placement = receiptRow?.placement;
    const correctPlacement = (value: Record<string, unknown> | undefined) =>
      value?.canvas_clip === true && JSON.stringify(value.bounds) === JSON.stringify(bounds) &&
      JSON.stringify(value.clipped_bounds) === JSON.stringify(clipped);
    const reportMatches = row?.id === 'figure' && correctPlacement(row);
    const receiptMatches = receipt?.spec === COMPOSE_RUN_SPEC && receiptRow?.id === 'figure' && placement !== undefined &&
      correctPlacement(placement) && Object.keys(placement).length === 3 &&
      binding?.path === source && binding.sha256 === sceneSha;
    const consoleRow = run.out.split('\n').find(line => line.startsWith('[compose]   figure:'));
    const clippedAt = consoleRow?.search(/\bclipped\b/) ?? -1;
    const consoleMatches = clippedAt >= 0 && consoleRow?.slice(0, clippedAt).includes(`bounds [${bounds.join(', ')}]`) === true &&
      consoleRow?.endsWith(`[${clipped.join(', ')}]`) === true;
    const outputImages = join(out, 'rig', 'images');
    const imagesMatch = originals.length > 0 && sceneOutputFiles(outputImages).length === originals.length &&
      imagePairs.every((pair, i) => {
        const emitted = join(outputImages, pair.emitted);
        return existsSync(emitted) && readFileSync(emitted).equals(originals[i]) && readFileSync(pair.source).equals(originals[i]);
      });
    const gate = run.out.split('\n').some(line => line.startsWith('[compose]   rigc build --profile rig-play --pack') && line.endsWith('exit 0')) &&
      check?.gate_spine_html_green === true && check.PASS === true &&
      existsSync(join(out, 'check', 'build', 'skeleton.json'));
    const diagnostic = run.status === 0 ? '' : `; ${lastLines(run.out, 4).join(' | ').slice(0, 400)}`;
    say(name, run.status === 0 && gate && reportMatches && receiptMatches && consoleMatches && imagesMatch,
      `exit ${run.status}; gate and check ${gate}; scene row ${reportMatches}; receipt ${receiptMatches}; console ${consoleMatches}; ${originals.length} PNGs equal ${imagesMatch}${diagnostic}`,
      'issue #1491: explicit clipping records the placed box and canvas intersection through the real gate and check, and preserves every consumed PNG byte');
    return out;
  };
  const smallOut = green(smallDir, small.source, 'SC141_SMALL_CANVAS_CLIP_COMPOSES_WITH_PLACEMENT_AND_NATIVE_ART', [-2, -2, 14, 16], [0, 0, 12, 14]);
  const exactOut = green(exactDir, exact.source, 'SC142_EXACT_CANVAS_CLIP_COMPOSES_WITH_PLACEMENT_AND_NATIVE_ART',
    [-88, -99, 1832, 981], [0, 0, 1744, 981], true);

  type ReceiptRow = Record<string, unknown> & { placement?: Record<string, unknown> };
  const receiptRows = (out: string): ReceiptRow[] =>
    (readJsonFile(join(out, COMPOSE_RUN_FILE))?.characters as ReceiptRow[] | undefined) ?? [];
  const [clippedRow] = receiptRows(exactOut);
  const placement = clippedRow?.placement;
  const characterKeys = (row: ReceiptRow | undefined): string => JSON.stringify(Object.keys(row ?? {}));
  const placementKeys = (row: ReceiptRow | undefined): string => JSON.stringify(Object.keys(row?.placement ?? {}));
  const hasPlacementOrder = (row: ReceiptRow | undefined): boolean =>
    characterKeys(row) === '["id","build","files","placement"]' && placementKeys(row) === '["canvas_clip","bounds","clipped_bounds"]';
  const reverseKeys = (row: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(row).reverse());
  const rejectsCharacterReorder = clippedRow !== undefined && !hasPlacementOrder(reverseKeys(clippedRow));
  const rejectsPlacementReorder = placement !== undefined && !hasPlacementOrder({ ...clippedRow, placement: reverseKeys(placement) });
  const legacyRows = receiptRows(legacyReceiptOut);
  const legacyOmitsPlacement = legacyRows.length > 0 && legacyRows.every(row => !Object.hasOwn(row, 'placement'));
  say('SC150_COMPOSE_RUN_PLACEMENT_KEYS_KEEP_WIRE_ORDER',
    hasPlacementOrder(clippedRow) && rejectsCharacterReorder && rejectsPlacementReorder && legacyOmitsPlacement,
    `character ${characterKeys(clippedRow)}; placement ${placementKeys(clippedRow)}; ` +
      `default ${legacyRows.length} row(s) omit placement ${legacyOmitsPlacement}; reordered character/placement refused ${rejectsCharacterReorder}/${rejectsPlacementReorder}`,
    'issue #1491: read the written compose receipts and reject either key order changing independently');

  const frameDir = join(exactOut, 'check', 'idle_frames');
  const idle = existsSync(join(frameDir, 'frames.json')) ? readFrameSet(frameDir) : null;
  const vp = idle?.viewport;
  // A 16:9 canvas at the existing 640 px preview limit measures 640 by 360.
  const stageBox = vp?.x === -872 && vp.y === 0 && vp.width === 1744 && vp.height === 981;
  const raster = vp?.pixelWidth === 640 && vp.pixelHeight === 360 && idle?.frames.every(f => f.image.width === 640 && f.image.height === 360) === true;
  say('SC148_CANVAS_CLIP_IDLE_PREVIEWS_USE_THE_STAGE_VIEWPORT',
    stageBox && raster && idle?.fps === 12 && idle.sampled === 13 && idle.written === 13,
    `viewport ${JSON.stringify(vp)}; frames ${idle?.written ?? 0} at ${idle?.fps ?? 'unknown'} fps; PNG sizes match ${raster}`,
    'issue #1491: the stage clips the retained preview raster at the existing size and frame rate while the compiled rig retains the full art');

  const refuse = (source: string, out: string, code: string, name: string, matches: (line: string) => boolean): void => {
    const run = compose(source, out);
    const line = composeFail(run.out, code);
    const failures = run.out.split('\n').filter(l => l.startsWith('[compose]   FAIL  '));
    const emitted = entries(out);
    say(name, run.status === 1 && failures.length === 1 && line !== null && matches(line) && isDeepStrictEqual(emitted, [REFUSAL_FILE]),
      `exit ${run.status}; ${failures.length} refusal(s); ${emitted.length} output entries; ${(line ?? lastLines(run.out, 3).join(' | ')).slice(0, 420)}`,
      'issue #1491: a refused placement names the offending declaration before gate or output');
  };
  const legacyLine = '[compose]   FAIL  SCENE_CHARACTER_INSIDE_CANVAS: scene.characters[0] "figure" — ' +
    "its parts' boxes (rig px [0, 0, 1920, 1080]) at offset [-88, -99] cover canvas px [-88, -99, 1832, 981], " +
    'which leaves the 1744x981 canvas; 0 <= x0, 0 <= y0, x1 <= 1744 and y1 <= 981 are required (see rig-parts guide SCENE_CHARACTER_INSIDE_CANVAS)';
  refuse(exact.legacy, join(exactDir, 'legacy-red'), 'SCENE_CHARACTER_INSIDE_CANVAS', 'SC143_EXACT_OVERFLOW_WITHOUT_OPT_IN_KEEPS_ITS_LEGACY_REFUSAL',
    line => line === legacyLine);

  const body = readJsonFile(small.source)!;
  const character = (body.characters as Array<Record<string, unknown>>)[0];
  const plant = (tag: string, code: string, name: string, edit: Record<string, unknown>, sceneEdit: Record<string, unknown> = {}, field = 'scene.characters[0]'): void => {
    const source = join(smallDir, `${tag}.json`);
    writeFileSync(source, sceneText({ ...body, ...sceneEdit, characters: [{ ...character, ...edit }] }));
    refuse(source, join(smallDir, tag), code, name, line => line.includes(field));
  };
  const brokenBuild = join(smallDir, 'nonfinite-build');
  cpSync(join(smallDir, 'figure'), brokenBuild, { recursive: true });
  const parts = rigParts();
  // Both numbers are finite in JSON. Their sum in the manifest union overflows.
  Object.assign(parts.parts[0], { x: 1e308, w: 1e308 });
  writeFileSync(join(brokenBuild, 'parts.json'), serializeParts(parts));
  plant('nonfinite', 'SCENE_CHARACTER_CLIP_BOUNDS', 'SC144_CANVAS_CLIP_REFUSES_NONFINITE_BOUNDS', { build: 'nonfinite-build' });
  plant('contained', 'SCENE_CHARACTER_CLIP_UNUSED', 'SC145_CANVAS_CLIP_REFUSES_FULL_CONTAINMENT_AT_THE_EDGE',
    { offset: [-10, -10] }, { canvas: { width: 16, height: 18 } });
  const contained = join(smallDir, 'contained.json');
  const readOutput = (file: string) => existsSync(file) ? readFileSync(file) : null;
  const greenPath = join(smallOut, COMPOSE_RUN_FILE);
  const redPath = join(smallOut, REFUSAL_FILE);
  const initialGreen = readOutput(greenPath);
  const initiallyExclusive = !existsSync(redPath);
  const red = compose(contained, smallOut);
  const refusal = readComposeRefusal(smallOut);
  const [finding] = refusal?.findings ?? [];
  const redBytes = readOutput(redPath);
  const refusedOnly = isDeepStrictEqual(entries(smallOut), [REFUSAL_FILE]);
  const matchingConsole = finding !== undefined && red.out.includes(`[compose] ${printedFailLine(finding)}\n`) &&
    red.out.includes('[compose] refused: 1 problem(s)');
  const sceneHash = createHash('sha256').update(readFileSync(contained)).digest('hex');
  const keyOrder = (row: object | undefined) => Object.keys(row ?? {}).join(',');
  say('SC1690_CONTAINED_CLIP_REFUSAL_BINDS_ONE_FINDING_AND_THE_SCENE_BYTES',
    red.status === 1 && refusal?.spec === 'rig-compose-refusal/1' && refusal.stage === 'compose' &&
      refusal.scene.path === contained && refusal.scene.sha256 === sceneHash && refusal.count === 1 &&
      refusal.findings.length === 1 && finding?.code === 'SCENE_CHARACTER_CLIP_UNUSED' &&
      finding.object.startsWith('scene.characters[0]') && finding.data === null && matchingConsole &&
      keyOrder(refusal) === 'spec,parts_version,scene,stage,count,findings' &&
      keyOrder(refusal.scene) === 'path,sha256' && keyOrder(finding) === 'code,object,detail,data',
    `exit ${red.status}; stage ${refusal?.stage}; count ${refusal?.count}; finding ${finding?.code}; console agrees ${matchingConsole}; SHA-256 ${sceneHash}`,
    'issue #1690: the report records the single canvas-clip decision in fixed order from the attempted scene');
  const replay = compose(contained, smallOut);
  const replayBytes = readOutput(redPath);
  const replayMatches = redBytes !== null && replayBytes !== null && redBytes.equals(replayBytes);
  say('SC1690_EXACT_REFUSAL_REPLAY_PRESERVES_BYTES',
    red.status === 1 && replay.status === 1 && replayMatches,
    `exit ${red.status}/${replay.status}; ${redBytes?.length ?? 0} bytes; equal ${replayMatches}`,
    'issue #1690: exact replay leaves identical refusal bytes');
  const restored = compose(small.source, smallOut);
  const restoredGreen = readOutput(greenPath);
  const greenMatches = initialGreen !== null && restoredGreen !== null && initialGreen.equals(restoredGreen);
  say('SC1690_REFUSAL_AND_GREEN_RECORDS_REPLACE_EACH_OTHER',
    initiallyExclusive && red.status === 1 && refusedOnly && restored.status === 0 && !existsSync(redPath) && greenMatches,
    `green to red to green exits 0/${red.status}/${restored.status}; refused output exclusive ${refusedOnly}; green bytes match ${greenMatches}`,
    'issue #1690: reusing one output directory clears the prior verdict in both directions');
  plant('edge-only', 'SCENE_CHARACTER_CLIP_EMPTY', 'SC146_CANVAS_CLIP_REFUSES_EDGE_ONLY_INTERSECTION', { offset: [-26, -12] });
  plant('false', 'SCENE_FIELD_TYPE', 'SC147_CANVAS_CLIP_REQUIRES_LITERAL_TRUE', { canvas_clip: false }, {}, 'scene.characters[0].canvas_clip');

  const bottomSource = join(exactDir, 'canvas-clip-bottom.json');
  const exactBody = readJsonFile(exact.source)!;
  const [exactCharacter, ...otherCharacters] = exactBody.characters as Array<Record<string, unknown>>;
  writeFileSync(bottomSource, sceneText({ ...exactBody, characters: [{ ...exactCharacter, offset: [-88, 0] }, ...otherCharacters] }));
  green(exactDir, bottomSource, 'SC149_EXACT_CANVAS_CLIP_COMPOSES_WITH_BOTTOM_OVERFLOW',
    [-88, 0, 1832, 1080], [0, 0, 1744, 981], true, 'green-bottom');
}
