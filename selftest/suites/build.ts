import { pngChunk } from '@rig-c/core/plate';
import fs, {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join, relative, sep } from 'node:path';
import { RIGC_RENDER_RUN_FILE } from '../../fixtures/rigc_run_clock.ts';
import { runRigcRunClockChecks } from '../../fixtures/rigc_run_clock_checks.ts';
import { COINCIDE_LINE, type SupportReport } from '../../src/coincide.ts';
import { runRunRecordCliChecks, runRunRecordPureChecks } from '../../tools/check_run_record.ts';
import { readDocument } from '../../tools/fixtures/read_document.ts';
import { counter, section, threw } from '../support.ts';
import { selftestCliArgs } from '../../fixtures/check_options.ts';
import { SETUP_PAINTING_LINE as SETUP_PAINTING_LINE978 } from '../../src/setuppainting.ts';
import {
  encodeCheckReceipt, readBuildReceipt, readBuildChild, selectedRigcCommand,
} from '../../tools/build-process.ts';
import { BUILD_RUN_FILE } from '../../src/runstamp.ts';
import {
  assembleConfig, C, EXPECTED_PARTS, FULL_LAYERS, FRAMED_HEAD, flatPainting, HEM_FULL, HEM_UNDER,
  HEM_UNDER_DROP, HEM_UNDER_PX, HEM_PLAN, hemPainting, HEAD_LAYERS, LANDSCAPE_EXPECTED_PARTS,
  LANDSCAPE_FULL_LAYERS, landscapePainting, PLAN, SOURCE_SIDE, NAVY, writeAssembleFixture, writeRun,
  type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import {
  artifactPaths, assembleStage, build as runBuildInProcess, BUILD_OWNS, checkStage, LEAD_IN_ANIMATION,
  leadInFrames, loopStage, repeatIdle, RIGC_MODEL_DOCUMENT,
} from '../../src/build.ts';
import { ARTIST_PLAN, artistConfig, writeArtistFixture } from '../../fixtures/artist.ts';
import {
  assemble, type AssembleInput, DEFAULT_PROJECT_RULE, sourceInRig, stageFields,
  ISLAND_FLOOR_SHARE as ISLAND_FLOOR_SHARE_608, islandLines as islandLinesOf608,
  setIslandSources as setIslandSourcesOf608, setExclusions as setExclusionsOf603,
} from '../../src/assemble.ts';
import {
  BUILD_REPORT_FILE, findRigc, FOLD_LINE, frameToRigMap, GEOMETRY_FILE, maxRgbDiff, MOTION_SEAM_LINE,
  type MotionSeamLine, packageRigc, parsePackLines, PARTS_HOME_SENTENCE, readFrameSet, type RigcRunner,
  rigcRunnerAt, SEAM_DIR, SOURCE_LINE, STILL_DIR,
} from '../../src/check.ts';
import { buildHeaderProblem } from '../../tools/atlas_population.ts';
import { noLeadInBuildSeamFault } from '../../tools/regenerate_examples.ts';
import { IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { type Limb, loadConfig, parseConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { readWrapperLayers } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, readParts, serializeParts } from '../../src/parts.ts';
import {
  connectedComponents, encodePngBytes, newMask, newRaster, type Raster, readPng,
} from '../../src/raster/index.ts';
import {
  type AttachmentSetsFile, expandSetAttachmentKeys, type RegionAttachment, rigJsonText, type RigSpec,
} from '../../src/rig.ts';
import type { BuildSuiteDependencies, GeometryBone, RiderPose } from '../../selftest.ts';

/** Ordered artifact identity, using the host's canonical filesystem spelling on both sides. */
function sameOutputFiles(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && actual.every((file, i) =>
    existsSync(file) && statSync(file).isFile() && existsSync(expected[i]) && statSync(expected[i]).isFile() &&
    realpathSync.native(file) === realpathSync.native(expected[i]));
}

const LOOP_SEAM_RECEIPT_KEYS = [
  'spec', 'animation', 'render_animation', 'fps', 'period', 'period_frames', 'warmup_periods',
  'metric', 'unit', 'max_channel_delta', 'differing_pixels', 'pixels_over', 'first', 'wrap',
] as const;
const LOOP_SEAM_ENDPOINT_KEYS = ['path', 'source_frame', 'index', 'time', 'sha256'] as const;

function rgbPixelsOver(a: Raster, b: Raster, level: number): number {
  let count = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    const d = Math.max(
      Math.abs(a.data[p * 4] - b.data[p * 4]),
      Math.abs(a.data[p * 4 + 1] - b.data[p * 4 + 1]),
      Math.abs(a.data[p * 4 + 2] - b.data[p * 4 + 2]),
    );
    if (d > level) count++;
  }
  return count;
}

/** Verify the `rig-parts-loop-seam/1` invariants on `<outDir>/loop-seam/` and optional console output. */
function loopSeamProblems(outDir: string, logText?: string): string[] {
  const problems: string[] = [];
  const seamDir = join(outDir, 'loop-seam');
  if (!existsSync(seamDir) || !fs.lstatSync(seamDir).isDirectory()) {
    return ['loop-seam/ directory is absent or not a regular directory'];
  }
  const names = readdirSync(seamDir).sort();
  if (JSON.stringify(names) !== JSON.stringify(['first.png', 'receipt.json', 'wrap.png'])) {
    problems.push(`loop-seam/ holds [${names.join(', ')}]; expected [first.png, receipt.json, wrap.png]`);
    return problems;
  }
  for (const name of names) {
    const st = fs.lstatSync(join(seamDir, name));
    if (st.isSymbolicLink() || !st.isFile()) problems.push(`loop-seam/${name} is not a regular file`);
  }
  if (problems.length > 0) return problems;

  const rawText = readFileSync(join(seamDir, 'receipt.json'), 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return [`receipt.json invalid JSON: ${(err as Error).message}`];
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return ['receipt.json root is not an object'];
  }
  const doc = parsed as Record<string, unknown>;
  if (rigJsonText(doc) !== rawText) problems.push('receipt.json formatting differs from rigJsonText');
  if (JSON.stringify(Object.keys(doc)) !== JSON.stringify(LOOP_SEAM_RECEIPT_KEYS)) {
    problems.push(`receipt.json keys ${JSON.stringify(Object.keys(doc))} !== ${JSON.stringify(LOOP_SEAM_RECEIPT_KEYS)}`);
  }
  if (doc.spec !== 'rig-parts-loop-seam/1') problems.push(`spec is ${JSON.stringify(doc.spec)}`);
  if (doc.animation !== 'idle') problems.push(`animation is ${JSON.stringify(doc.animation)}`);
  if (typeof doc.render_animation !== 'string' || doc.render_animation === '') {
    problems.push(`render_animation is ${JSON.stringify(doc.render_animation)}`);
  }
  if (doc.metric !== 'max_rgb_channel_delta') problems.push(`metric is ${JSON.stringify(doc.metric)}`);
  if (doc.unit !== 'uint8_channel') problems.push(`unit is ${JSON.stringify(doc.unit)}`);

  const fps = doc.fps;
  const period = doc.period;
  const periodFrames = doc.period_frames;
  const warmup = doc.warmup_periods;
  const maxDelta = doc.max_channel_delta;
  const diffPx = doc.differing_pixels;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) problems.push(`invalid fps ${JSON.stringify(fps)}`);
  if (typeof periodFrames !== 'number' || !Number.isSafeInteger(periodFrames) || periodFrames < 1) {
    problems.push(`invalid period_frames ${JSON.stringify(periodFrames)}`);
  }
  if (typeof warmup !== 'number' || !Number.isSafeInteger(warmup) || warmup < 1) {
    problems.push(`invalid warmup_periods ${JSON.stringify(warmup)}`);
  }
  if (typeof fps === 'number' && typeof periodFrames === 'number' && period !== periodFrames / fps) {
    problems.push(`period ${JSON.stringify(period)} !== period_frames / fps (${periodFrames / fps})`);
  }
  if (typeof maxDelta !== 'number' || !Number.isSafeInteger(maxDelta) || maxDelta < 0 || maxDelta > 255) {
    problems.push(`invalid max_channel_delta ${JSON.stringify(maxDelta)}`);
  }
  if (typeof diffPx !== 'number' || !Number.isSafeInteger(diffPx) || diffPx < 0) {
    problems.push(`invalid differing_pixels ${JSON.stringify(diffPx)}`);
  }

  const pixelsOverObj = doc.pixels_over;
  let overCount = -1;
  if (pixelsOverObj === null || typeof pixelsOverObj !== 'object' || Array.isArray(pixelsOverObj)) {
    problems.push('pixels_over is not an object');
  } else {
    const po = pixelsOverObj as Record<string, unknown>;
    if (JSON.stringify(Object.keys(po)) !== JSON.stringify(['delta', 'count'])) {
      problems.push(`pixels_over keys ${JSON.stringify(Object.keys(po))} !== ["delta","count"]`);
    }
    if (po.delta !== 40) problems.push(`pixels_over.delta is ${JSON.stringify(po.delta)}; required 40`);
    if (typeof po.count !== 'number' || !Number.isSafeInteger(po.count) || po.count < 0) {
      problems.push(`invalid pixels_over.count ${JSON.stringify(po.count)}`);
    } else {
      overCount = po.count;
    }
  }

  const firstBytes = readFileSync(join(seamDir, 'first.png'));
  const wrapBytes = readFileSync(join(seamDir, 'wrap.png'));
  const firstSha = createHash('sha256').update(firstBytes).digest('hex');
  const wrapSha = createHash('sha256').update(wrapBytes).digest('hex');
  const receiptSha = createHash('sha256').update(Buffer.from(rawText, 'utf8')).digest('hex');

  const checkEndpoint = (label: 'first' | 'wrap', expectedPath: string, expectedIndex: number, expectedSha: string): string => {
    const ep = doc[label];
    if (ep === null || typeof ep !== 'object' || Array.isArray(ep)) {
      problems.push(`${label} is not an object`);
      return '';
    }
    const rec = ep as Record<string, unknown>;
    if (JSON.stringify(Object.keys(rec)) !== JSON.stringify(LOOP_SEAM_ENDPOINT_KEYS)) {
      problems.push(`${label} keys ${JSON.stringify(Object.keys(rec))} !== ${JSON.stringify(LOOP_SEAM_ENDPOINT_KEYS)}`);
    }
    if (rec.path !== expectedPath) problems.push(`${label}.path is ${JSON.stringify(rec.path)}; expected ${expectedPath}`);
    if (typeof rec.source_frame !== 'string' || !rec.source_frame.endsWith('.png') || rec.source_frame.includes('/')) {
      problems.push(`${label}.source_frame is ${JSON.stringify(rec.source_frame)}`);
    }
    if (rec.index !== expectedIndex) problems.push(`${label}.index is ${JSON.stringify(rec.index)}; expected ${expectedIndex}`);
    if (typeof fps === 'number' && rec.time !== expectedIndex / fps) {
      problems.push(`${label}.time is ${JSON.stringify(rec.time)}; expected ${expectedIndex / fps}`);
    }
    if (typeof rec.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(rec.sha256) || rec.sha256 !== expectedSha) {
      problems.push(`${label}.sha256 ${JSON.stringify(rec.sha256)} !== disk sha256 ${expectedSha}`);
    }
    return typeof rec.source_frame === 'string' ? rec.source_frame : '';
  };
  const expectedFirstIndex = typeof warmup === 'number' && typeof periodFrames === 'number' ? warmup * periodFrames : -1;
  const expectedWrapIndex = typeof warmup === 'number' && typeof periodFrames === 'number' ? (warmup + 1) * periodFrames : -1;
  const firstSource = checkEndpoint('first', 'first.png', expectedFirstIndex, firstSha);
  const wrapSource = checkEndpoint('wrap', 'wrap.png', expectedWrapIndex, wrapSha);

  const runPath = join(outDir, BUILD_RUN_FILE);
  if (existsSync(runPath)) {
    const runDoc = JSON.parse(readFileSync(runPath, 'utf8')) as { outputs?: Array<{ path?: string; sha256?: string }> };
    const byPath = new Map((runDoc.outputs ?? []).map((row) => [row.path ?? '', row.sha256 ?? '']));
    for (const [rel, sha] of [
      ['loop-seam/first.png', firstSha],
      ['loop-seam/receipt.json', receiptSha],
      ['loop-seam/wrap.png', wrapSha],
    ] as const) {
      if (byPath.get(rel) !== sha) {
        problems.push(`${BUILD_RUN_FILE} outputs[${rel}] is ${JSON.stringify(byPath.get(rel))}; expected ${sha}`);
      }
    }
  }

  try {
    const firstImg = readPng(join(seamDir, 'first.png'));
    const wrapImg = readPng(join(seamDir, 'wrap.png'));
    if (firstImg.width !== wrapImg.width || firstImg.height !== wrapImg.height || firstImg.width <= 0 || firstImg.height <= 0) {
      problems.push(`PNG dimensions differ or non-positive: ${firstImg.width}x${firstImg.height} vs ${wrapImg.width}x${wrapImg.height}`);
    } else {
      const total = firstImg.width * firstImg.height;
      const calcMax = maxRgbDiff(firstImg, wrapImg).max;
      const calcDiff = rgbPixelsOver(firstImg, wrapImg, 0);
      const calcOver40 = rgbPixelsOver(firstImg, wrapImg, 40);
      if (maxDelta !== calcMax) problems.push(`max_channel_delta ${String(maxDelta)} !== PNG RGB diff ${calcMax}`);
      if (diffPx !== calcDiff) problems.push(`differing_pixels ${String(diffPx)} !== PNG RGB diff count ${calcDiff}`);
      if (overCount !== calcOver40) problems.push(`pixels_over.count ${overCount} !== PNG RGB >40 count ${calcOver40}`);
      if (typeof maxDelta === 'number' && typeof diffPx === 'number' && (maxDelta > 0) !== (diffPx > 0)) {
        problems.push(`(max_channel_delta > 0) !== (differing_pixels > 0): ${maxDelta} vs ${diffPx}`);
      }
      if (typeof maxDelta === 'number' && overCount >= 0 && (maxDelta > 40) !== (overCount > 0)) {
        problems.push(`(max_channel_delta > 40) !== (pixels_over.count > 0): ${maxDelta} vs ${overCount}`);
      }
      if (typeof diffPx === 'number' && overCount >= 0 && !(overCount <= diffPx && diffPx <= total)) {
        problems.push(`count ordering violated: over40=${overCount}, differing=${diffPx}, total=${total}`);
      }
    }
  } catch (err) {
    problems.push(`PNG decode failed: ${(err as Error).message}`);
  }

  if (logText !== undefined) {
    const leadLines = logText.split('\n').filter((l) => l.includes('lead-in: ') && l.includes(' — the jump at the wrap'));
    if (leadLines.length !== 3) {
      problems.push(`expected 3 [loop] lead-in lines, found ${leadLines.length}`);
    }
    const re = /lead-in: (\d+) period\(s\) of the idle played ahead, physics running; ([^–]+)–([^\s]+) kept \((\d+) frame\(s\), the last period\); ([^,]+), one period after ([^,]+), differs from it by max \|d\| (\d+), (\d+) px over 40 — the jump at the wrap/;
    for (const line of leadLines) {
      const m = re.exec(line);
      if (m === null) {
        problems.push(`unparseable lead-in log line: ${line}`);
        continue;
      }
      if (
        Number(m[1]) !== warmup ||
        `${m[2]}.png` !== firstSource ||
        Number(m[4]) !== periodFrames ||
        `${m[5]}.png` !== wrapSource ||
        m[6] !== m[2] ||
        Number(m[7]) !== maxDelta ||
        Number(m[8]) !== overCount
      ) {
        problems.push(`logged figures mismatch receipt on line: ${line.trim()}`);
      }
    }
  }
  return problems;
}

export function runBuildSuite({
  buildArgs, buildReportForwardProblem, buildRig, checkBarIs, checkBuildMatchesModel, codes, entries,
  failedCheckBars, fixtureInput, lastLines, POSE_BAR, readJsonFile, readPartSet, refusals, ROOT,
  runCli, spawnRigc, suiteRigc, temp, tipGap, treeDiff, treeProductFiles, withoutAssemblyConfig,
  withRecords, wrapDegrees,
}: BuildSuiteDependencies): number {
  section('build: assemble, rig and check in one process, on generated runs');
  const { say: caseSay, bad } = counter();
  runRigcRunClockChecks((name, ok, detail) => caseSay(name, ok, detail,
    'issue #1277: host separators must not bypass clock normalisation; all non-clock bytes remain compared'));
  const captured: Array<{ args: string[]; status: number | null; stdout: string | null; stderr: string | null; error?: string }> = [];
  const runBuildCli = (args: string[]): { status: number; out: string } => {
    const forwarded = selftestCliArgs(args);
    const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...forwarded], { cwd: ROOT, encoding: 'utf8' });
    captured.push({ args: forwarded, status: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error?.message });
    return { status: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') };
  };
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    caseSay(name, ok, detail + (ok ? '' : '\n          raw child streams: ' + JSON.stringify(captured)), why);
    captured.length = 0;
  };
  const dir = temp('build');
  try {
    const pathControl = join(dir, 'artifact-path-control');
    const pathBuild = join(pathControl, 'build');
    const pathOutside = join(pathControl, 'outside');
    mkdirSync(pathBuild, { recursive: true });
    mkdirSync(pathOutside);
    const artifactNames = ['skeleton.json', 'skeleton.atlas', 'skeleton.png'];
    const expectedPaths = artifactNames.map((name) => join(pathBuild, name));
    for (const name of artifactNames) {
      writeFileSync(join(pathBuild, name), name);
      writeFileSync(join(pathOutside, name), name);
    }
    const pathAlias = join(pathControl, 'alias');
    symlinkSync(pathBuild, pathAlias, process.platform === 'win32' ? 'junction' : 'dir');
    const aliasedPaths = artifactNames.map((name) => join(pathAlias, name));
    const wrongArtifactPaths = [
      [...expectedPaths].reverse(), expectedPaths.slice(0, 2), [...expectedPaths, expectedPaths[0]],
      [join(pathOutside, artifactNames[0]), ...expectedPaths.slice(1)],
      [join(pathBuild, 'absent.json'), ...expectedPaths.slice(1)],
      [pathBuild, ...expectedPaths.slice(1)],
    ];
    say('BU271_ARTIFACT_IDENTITIES_KEEP_ORDER_AND_ACCEPT_CANONICAL_ALIASES_BUT_NOT_SIBLINGS_OR_MISSING_FILES',
      sameOutputFiles(expectedPaths, expectedPaths) && sameOutputFiles(aliasedPaths, expectedPaths) &&
      wrongArtifactPaths.every((paths) => !sameOutputFiles(paths, expectedPaths)),
      'direct paths and a real directory alias agree; reversed, missing, extra, sibling, absent and directory entries do not',
      'artifact lines name filesystem objects, so the host separator and canonical spelling cannot replace identity or order');

    // Issue #689: the process boundary must reject a missing, red or malformed child, not invent a stage result.
    const receipt = (stage: string, kind = 'done'): string => JSON.stringify({ version: 1, stage, kind });
    const malformed = ['', '{', receipt('other'), receipt('rig'), receipt('assemble', 'unknown'), JSON.stringify({ version: 2, stage: 'assemble', kind: 'done' })];
    const originalProblem = { code: 'FIXTURE_RULE', object: 'fixture', detail: 'found 2; required 1' };
    const refusal = JSON.stringify({ version: 1, stage: 'rig', kind: 'refused', problems: [originalProblem] });
    let carried: unknown;
    try { readBuildReceipt('rig', 1, null, refusal); } catch (err) { carried = err; }
    say('BU262_A_CHILD_REFUSAL_PRESERVES_THE_ORIGINAL_PROBLEM_AND_REJECTS_EMPTY_OR_MISMATCHED_REFUSALS',
      carried instanceof PartsError && JSON.stringify(carried.problems) === JSON.stringify([originalProblem]) &&
      threw(() => readBuildReceipt('rig', 0, null, refusal))?.includes('BUILD_STAGE_RESULT') === true &&
      threw(() => readBuildReceipt('rig', 1, null, JSON.stringify({ version: 1, stage: 'rig', kind: 'refused', problems: [] })))?.includes('BUILD_STAGE_RESULT') === true,
      'one original problem survives byte-for-byte; false green and empty refusal are rejected',
      'the parent must print the original refusal under its existing stage prefix exactly once');
    say('BU263_NONZERO_SIGNALED_AND_UNREPORTED_CHILDREN_CANNOT_ADVANCE_THE_BUILD',
      threw(() => readBuildReceipt('assemble', 7, null, receipt('assemble')))?.includes('BUILD_STAGE_CHILD') === true &&
      threw(() => readBuildReceipt('assemble', null, 'SIGTERM', receipt('assemble')))?.includes('BUILD_STAGE_CHILD') === true &&
      threw(() => readBuildReceipt('assemble', 1, null, ''))?.includes('BUILD_STAGE_CHILD') === true,
      'exit 7, signal and exit 1 without a refusal stop before another stage',
      'a crashed child is not a green receipt and is not an input refusal it never reported');
    const legacyError = new Error('legacy nonzero metadata');
    let legacyRefusal: unknown;
    try { readBuildChild('rig', { status: 1, signal: null, error: legacyError }, refusal); } catch (error) { legacyRefusal = error; }
    say('BU266_A_STARTED_NONZERO_CHILD_READS_ITS_REFUSAL_DESPITE_LEGACY_ERROR_METADATA',
      legacyRefusal instanceof PartsError && JSON.stringify(legacyRefusal.problems) === JSON.stringify([originalProblem]) &&
      readBuildChild('assemble', { status: 0, signal: null }, receipt('assemble')) === undefined &&
      threw(() => readBuildChild('assemble', { status: null, signal: null, error: new Error('ENOENT fixture') }, ''))?.includes('could not start') === true &&
      threw(() => readBuildChild('assemble', { status: null, signal: 'SIGTERM', error: legacyError }, receipt('assemble')))?.includes('BUILD_STAGE_CHILD') === true &&
      threw(() => readBuildChild('assemble', { status: 1, signal: null, error: legacyError }, ''))?.includes('BUILD_STAGE_CHILD') === true &&
      threw(() => readBuildChild('assemble', { status: 1, signal: null, error: legacyError }, receipt('assemble')))?.includes('BUILD_STAGE_CHILD') === true,
      'a real exit 1 keeps the complete original refusal; absent executable, signal, missing receipt and false completion still stop',
      'minimum Bun attaches error metadata to an already-started nonzero child; that field cannot erase a valid refusal or invent success');

    const identityRoot = join(dir, 'selected package with spaces');
    const identityBin = join(identityRoot, 'node_modules', '.bin', 'rigc');
    const identityPackage = join(identityRoot, 'node_modules', '@rig-c', 'core');
    const declaredEntry = join(identityPackage, 'unusual entry', 'chosen.cjs');
    mkdirSync(dirname(identityBin), { recursive: true });
    mkdirSync(dirname(declaredEntry), { recursive: true });
    writeFileSync(join(identityPackage, 'package.json'), JSON.stringify({ name: '@rig-c/core', bin: { rigc: 'unusual entry/chosen.cjs' } }));
    writeFileSync(declaredEntry, "#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({argv:process.argv.slice(2),root:__dirname}));");
    const relEntry = relative(dirname(identityBin), declaredEntry).split(sep).join('/');
    const shimPrelude = '#!/bin/sh\n' + 'basedir=$(dirname "$(echo "$0" | sed -e \'s,\\\\,/,g\')")\n' +
      '\ncase \x60uname\x60 in\n    *CYGWIN*|*MINGW*|*MSYS*)\n        if command -v cygpath > /dev/null 2>&1; then\n            basedir=\x60cygpath -w "$basedir"\x60\n        fi\n    ;;\nesac\n\n';
    const validShim = shimPrelude + 'if [ -x "$basedir/node" ]; then\n  exec "$basedir/node"  "$basedir/' + relEntry + '" "$@"\nelse \n  exec node  "$basedir/' + relEntry + '" "$@"\nfi\n';
    writeFileSync(identityBin, validShim, { mode: 0o755 });
    const selected = selectedRigcCommand(identityBin, 'win32');
    const literalArgs = ['space here', '& echo must-stay-literal', '%PATH%', 'quote"slash\\', 'line\nbreak'];
    const selectedRan = spawnSync(selected.command, [...selected.prefix, ...literalArgs], { encoding: 'utf8', shell: false });
    captured.push({ args: [selected.command, ...selected.prefix, ...literalArgs], status: selectedRan.status, stdout: selectedRan.stdout, stderr: selectedRan.stderr, error: selectedRan.error?.message });
    const selectedOutput = selectedRan.status === 0 ? JSON.parse(selectedRan.stdout) as { argv?: unknown; root?: unknown } : null;
    say('BU267_WINDOWS_PACKAGE_LAUNCH_USES_THE_SELECTED_METADATA_ENTRY_WITH_LITERAL_ARGV',
      selected.prefix.length === 1 && realpathSync.native(selected.prefix[0]) === realpathSync.native(declaredEntry) &&
      selectedRan.status === 0 && JSON.stringify(selectedOutput?.argv) === JSON.stringify(literalArgs) && typeof selectedOutput?.root === 'string' && realpathSync.native(selectedOutput.root) === realpathSync.native(dirname(declaredEntry)),
      'selected package metadata names a nonstandard entry under a spaced directory; exact argv and launcher location survive; stderr ' + JSON.stringify(selectedRan.stderr),
      'the selected launcher keeps its own module-resolution anchor; entering core directly or shell-interpreting argv would change this control');
    writeFileSync(identityBin, validShim + 'echo custom behavior\n');
    const customRejected = threw(() => selectedRigcCommand(identityBin, 'win32'));
    writeFileSync(identityBin, validShim.replace(relEntry, '../other-package/other.cjs'));
    const wrongTargetRejected = threw(() => selectedRigcCommand(identityBin, 'win32'));
    writeFileSync(identityBin, validShim);
    writeFileSync(join(identityPackage, 'package.json'), JSON.stringify({ name: 'other-package', bin: { rigc: 'unusual entry/chosen.cjs' } }));
    const wrongPackageRejected = threw(() => selectedRigcCommand(identityBin, 'win32'));
    writeFileSync(join(identityPackage, 'package.json'), JSON.stringify({ name: '@rig-c/core', bin: { rigc: 'missing.cjs' } }));
    const missingEntryRejected = threw(() => selectedRigcCommand(identityBin, 'win32'));
    say('BU268_UNKNOWN_CUSTOM_MISMATCHED_AND_MISSING_LAUNCHERS_CANNOT_MAP_TO_ANOTHER_PACKAGE',
      [customRejected, wrongTargetRejected, wrongPackageRejected, missingEntryRejected].every(message => message?.includes('RIGC_LAUNCHER_IDENTITY')) &&
      selectedRigcCommand(identityBin, 'linux').command === identityBin,
      'custom extra behavior, another target/package and missing metadata entry are refused by name; ordinary non-Windows executable identity is unchanged',
      'finding some ambient rig-c is not proof that it owns the selected executable');

    // Windows Bun installs a native rigc.exe with a rigc.bunx companion, not an extensionless file.
    const discoveryRoot = join(dir, 'launcher shapes');
    const discoveryBin = join(discoveryRoot, 'node_modules', '.bin');
    const nestedDiscovery = join(discoveryRoot, 'nested');
    const pathDiscovery = join(dir, 'launcher path');
    mkdirSync(discoveryBin, { recursive: true }); mkdirSync(nestedDiscovery); mkdirSync(pathDiscovery);
    const nativeRigc = join(discoveryBin, 'rigc.exe');
    const companionRigc = join(discoveryBin, 'rigc.bunx');
    writeFileSync(companionRigc, 'companion is not executable');
    const companionPackage = threw(() => packageRigc(discoveryRoot, 'win32'));
    const companionFind = threw(() => findRigc(nestedDiscovery, '', 'win32'));
    writeFileSync(nativeRigc, 'native launcher fixture');
    const ownNative = packageRigc(discoveryRoot, 'win32');
    const walkedNative = findRigc(nestedDiscovery, '', 'win32');
    const pinnedMissing = threw(() => packageRigc(nestedDiscovery, 'win32'));
    const pathNative = join(pathDiscovery, 'rigc.exe');
    writeFileSync(pathNative, 'PATH launcher fixture');
    const emptyDiscovery = join(dir, 'empty discovery'); mkdirSync(emptyDiscovery);
    const foundPathNative = findRigc(emptyDiscovery, pathDiscovery, 'win32');
    writeFileSync(join(discoveryBin, 'rigc'), 'extensionless launcher fixture');
    const preferred = packageRigc(discoveryRoot, 'win32');
    const missingShape = threw(() => findRigc(emptyDiscovery, '', 'win32'));
    say('BU270_WINDOWS_RIGC_DISCOVERY_KEEPS_PACKAGE_AND_PATH_IDENTITY_AND_NAMES_MISSING_SHAPES',
      ownNative === nativeRigc && walkedNative === nativeRigc && foundPathNative === pathNative &&
      selectedRigcCommand(ownNative, 'win32').command === nativeRigc && selectedRigcCommand(ownNative, 'win32').prefix.length === 0 &&
      preferred === join(discoveryBin, 'rigc') && pinnedMissing?.includes('CHECK_RIGC_PACKAGE') === true &&
      [companionPackage, companionFind, missingShape].every(message => message?.includes('rigc.exe') && message.includes('rigc.bunx')) &&
      companionPackage?.includes('CHECK_RIGC_PACKAGE') === true && companionFind?.includes('CHECK_RIGC_PRESENT') === true,
      'rigc.exe is selected unchanged; an extensionless launcher keeps precedence; package lookup never walks upward; PATH follows local lookup; a lone rigc.bunx is refused and both executable shapes are named',
      'a companion file is not an executable, and discovering a Windows launcher must not substitute another package or enter its compiler directly');

    const actualReceipt = join(dir, 'actual-refusal.json');
    const actualChild = join(dir, 'actual-refusal.ts');
    writeFileSync(actualChild, "import {writeFileSync} from 'node:fs';writeFileSync(" + JSON.stringify(actualReceipt) + "," + JSON.stringify(refusal) + ");process.stderr.write('literal refusal stderr');process.exit(1);");
    const actualExit = spawnSync(process.execPath, [actualChild], { encoding: 'utf8' });
    const absentExit = spawnSync(join(dir, 'no-such-executable'), [], { encoding: 'utf8' });
    captured.push({ args: [actualChild], status: actualExit.status, stdout: actualExit.stdout, stderr: actualExit.stderr, error: actualExit.error?.message });
    let actualRefusal: unknown;
    try { readBuildChild('rig', actualExit, readFileSync(actualReceipt, 'utf8')); } catch (error) { actualRefusal = error; }
    say('BU269_REAL_NONZERO_CHILD_AND_REAL_ABSENT_EXECUTABLE_HAVE_DISTINCT_RESULTS',
      actualExit.status === 1 && actualExit.signal === null && actualExit.stderr === 'literal refusal stderr' &&
      actualRefusal instanceof PartsError && JSON.stringify(actualRefusal.problems) === JSON.stringify([originalProblem]) &&
      absentExit.error !== undefined && threw(() => readBuildChild('assemble', absentExit, ''))?.includes('could not start') === true,
      'actual exit 1 preserves its packet and exact stderr; actual ENOENT is a launch failure; legacy error present ' + (actualExit.error !== undefined),
      'this runs the boundary in the current Bun rather than assuming a synthetic Node-shaped spawn result');

    const streamChild = join(dir, 'stream-child.ts');
    const streamOuter = join(dir, 'stream-outer.ts');
    const streamFile = join(dir, 'streams.txt');
    writeFileSync(streamChild, "import { writeSync } from 'node:fs'; writeSync(1,'A'); writeSync(2,'B'); writeSync(1,'C');");
    writeFileSync(streamOuter, 'import { launchBuildChild } from ' + JSON.stringify(join(ROOT, 'tools/build-process.ts')) + '; const r=launchBuildChild([process.execPath,' + JSON.stringify(streamChild) + ']); process.exit(r.status ?? 1);');
    const streamFd = fs.openSync(streamFile, 'w');
    let streamStatus: number | null;
    try { streamStatus = spawnSync(process.execPath, [streamOuter], { stdio: ['ignore', streamFd, streamFd] }).status; } finally { fs.closeSync(streamFd); }
    const streams = readFileSync(streamFile, 'utf8');
    say('BU264_STAGE_CHILD_STDOUT_AND_STDERR_ARE_INHERITED_IN_WRITE_ORDER', streamStatus === 0 && streams === 'ABC',
      'interleaved writes read ' + JSON.stringify(streams) + '; exit ' + streamStatus,
      'buffering stdout and stderr separately would replay ACB and change the CLI stream order');
    const helper = join(ROOT, 'tools/build-process.ts');
    const noRequest = spawnSync(process.execPath, [helper], { encoding: 'utf8' });
    const unknownRequest = join(dir, 'unknown-stage.json');
    writeFileSync(unknownRequest, JSON.stringify({ stage: 'unknown', input: {}, bin: 'not-run' }));
    const unknownChild = spawnSync(process.execPath, [helper, unknownRequest, join(dir, 'unknown-result.json')], { encoding: 'utf8' });
    captured.push({ args: [helper], status: noRequest.status, stdout: noRequest.stdout, stderr: noRequest.stderr, error: noRequest.error?.message });
    captured.push({ args: [helper, unknownRequest], status: unknownChild.status, stdout: unknownChild.stdout, stderr: unknownChild.stderr, error: unknownChild.error?.message });
    say('BU265_INTERNAL_STAGE_SELECTORS_REFUSE_MISSING_OR_UNKNOWN_REQUESTS_BY_NAME',
      noRequest.status === 1 && noRequest.stderr.includes('BUILD_STAGE_REQUEST') && unknownChild.status === 1 && unknownChild.stderr.includes('BUILD_STAGE_REQUEST'),
      'missing and unknown internal requests exit 1 by name before any stage runs',
      'the internal worker is not a public mode and an unknown selector cannot fall through to a default stage');

    // The fixture's own config has an idle with no track, which rigc refuses
    // (a declared duration with no key at it). The green build's idle is the
    // smallest one the judgement lines (issue #11) also accept: the topwear
    // rides a bone that breathes, the bottomwear a bone that swings from the
    // top of its own box, and the face and the shoes stay on the still anchor.
    // One sine on the anchor under everything was the idle here before those
    // lines existed; it swings the shoes and slides the skirt whole, and
    // STILL_REGIONS_DARK and TIP_OVER_ROOT say so.
    const moving = assembleConfig();
    const skirtTop = EXPECTED_PARTS.parts.find((p) => p.name === 'bottomwear') as { x: number; y: number; w: number };
    const torsoTop = EXPECTED_PARTS.parts.find((p) => p.name === 'topwear') as { x: number; y: number; w: number };
    moving.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y] },
      { name: 'skirt', parent: 'root', at: [skirtTop.x + skirtTop.w / 2, skirtTop.y] },
    ];
    moving.regions = { ...(moving.regions as Record<string, string>), topwear: 'chest', bottomwear: 'skirt' };
    moving.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { bone: 'skirt', prop: 'rotate', amp: 2, period: 1, phase: 0 },
      ],
    };
    writeAssembleFixture(dir, moving);
    writeFileSync(join(dir, 'still.json'), `${JSON.stringify(assembleConfig(), null, 2)}\n`);
    writeFileSync(join(dir, 'wrongtag.json'), `${JSON.stringify(assembleConfig({ plan: [...PLAN, ['wings', 'head', 'wings']] }), null, 2)}\n`);

    const out = join(dir, 'out');
    const green = runBuildCli([...buildArgs(dir, out), '--loop']);
    const tail = lastLines(green.out, 4);
    const expectedTree = [...BUILD_OWNS.filter((f) => f !== 'loop-seam'), 'part_support_domains.json'].sort();
    const tree = entries(out);
    const artifacts = tail.slice(1).map((l) => l.trim());
    const expectedArtifacts = ['skeleton.json', 'skeleton.atlas', 'skeleton.png'].map((name) => join(out, 'check', 'build', name));
    const stageOrder = ['[assemble]', '[rig]', '[check]', '[loop]'].map((p) => green.out.indexOf(`\n${p} `));
    const buildPainting = encodePngBytes(sourceInRig(readPng(join(dir, 'painting.png')), ...EXPECTED_PARTS.rig_size));
    const buildExpectedParts: PartsFile = { ...EXPECTED_PARTS, painting_in_rig: {
      path: 'painting_in_rig.png', sha256: createHash('sha256').update(buildPainting).digest('hex'), resample: 'lanczos3-rgb-opaque',
    } };
    const partsSame = existsSync(join(out, 'parts.json')) && withoutAssemblyConfig(serializeParts(readParts(join(out, 'parts.json')))) === serializeParts(buildExpectedParts);
    const idleReceipt = readJsonFile(join(out, 'check', 'idle_frames', RIGC_RENDER_RUN_FILE));
    const buildReceipt = readJsonFile(join(out, BUILD_RUN_FILE));
    const buildOutputs = Array.isArray(buildReceipt?.outputs) ? buildReceipt.outputs : [];
    const listedRenderReceipts = buildOutputs.filter(row => typeof row?.path === 'string' && row.path.split('/').at(-1) === RIGC_RENDER_RUN_FILE).length;
    const listedIdleFrames = buildOutputs.some(row => row?.path === 'check/idle_frames/frames.json');
    say(
      'BU01_A_GREEN_BUILD_WRITES_ITS_TREE_AND_ENDS_WITH_THE_PACK_LINE_AND_THE_THREE_ARTIFACT_PATHS',
      green.status === 0 &&
        tree.join(',') === expectedTree.join(',') &&
        /^pack: skeleton\.png \d+x\d+, \d+ region\(s\), [\d.]+% covered, padding \d+, page edges free, shape polygon; page opaque [\d.]+% \(alpha > 0\) — spineboy yardstick /.test(tail[0]?.trim() ?? '') &&
        sameOutputFiles(artifacts, expectedArtifacts) &&
        stageOrder.every((at, i) => at > 0 && (i === 0 || at > stageOrder[i - 1])) &&
        partsSame && idleReceipt?.spec === 'rigc-run/2' && idleReceipt.command === 'render' &&
        buildReceipt?.spec === 'rig-run/3' && listedRenderReceipts === 0 && listedIdleFrames,
      `exit ${green.status}; --out holds [${tree.join(', ')}]; last lines: ${tail.map((l) => l.trim()).join(' | ')}; stage prefixes at ${stageOrder.join(', ')}; parts.json equals the fixture's hand-derived one: ${partsSame}; ` +
        `check/idle_frames/${RIGC_RENDER_RUN_FILE} on disk: ${idleReceipt?.spec ?? 'absent'} (${idleReceipt?.command ?? 'no command'}); ` +
        `${BUILD_RUN_FILE} ${buildReceipt?.spec ?? 'absent'} outputs: ${listedRenderReceipts} render receipts, idle frames.json listed ${listedIdleFrames}`,
      "issue #2: the packed page is the artifact and the loose parts an intermediate, so the lines a reader stops at are the pack line and the three files; the parts.json equality is what shows build called the assemble stage rather than something like it",
    );

    // Issues #1541, #1556: check and build run records, replayed from beside this green build's --out.
    runRunRecordPureChecks(say);
    runRunRecordCliChecks(dir, out, say);

    const buildForwardProblem = buildReportForwardProblem(join(out, 'check'), join(out, 'rig'));
    const buildDroppedCheck = join(dir, 'build-dropped-report-check');
    cpSync(join(out, 'check'), buildDroppedCheck, { recursive: true });
    rmSync(join(buildDroppedCheck, BUILD_REPORT_FILE), { force: true });
    const buildDroppedProblem = buildReportForwardProblem(buildDroppedCheck, join(out, 'rig'));
    say(
      'BU1394_BUILD_FORWARDS_COMPILE_REPORT_BOUND_TO_RUN_JSON_AND_DROPPING_IT_FAILS_BY_NAME',
      buildForwardProblem === null &&
        (buildDroppedProblem?.startsWith('BUILD_REPORT_FORWARD:') && buildDroppedProblem.includes('file does not exist')) === true,
      `green build check/build-report.json -> ${buildForwardProblem ?? 'bound to check/build/run.json inputs[] and outputs[]'}; planted missing report -> ${buildDroppedProblem ?? 'MISSED'}`,
      'issue #1394: rig-parts build writes check/build-report.json (build-report/1) beside check/build/run.json from the compile it already runs, and dropping it fails by name',
    );

    // Reuse the green generated build above: this is the real check function's report, not a hand-shaped stand-in.
    const reportRunner = rigcRunnerAt(suiteRigc(), spawnRigc);
    const realReport = checkStage({ rig: join(out, 'rig'), parts: out, out: join(dir, 'receipt-check'), noExtremes: true }, reportRunner, suiteRigc(), () => {});
    const noMapReport = { ...realReport };
    delete noMapReport.sweepSteps;
    const withMapReport = { ...realReport, sweepSteps: new Map([['fixture 0', { left: 2, right: 3 }], ['fixture 1', { left: 5, right: 7 }]]) };
    const roundAbsent = readBuildReceipt('check', 0, null, encodeCheckReceipt(noMapReport));
    const roundPresent = readBuildReceipt('check', 0, null, encodeCheckReceipt(withMapReport));
    const reportJson = (report: typeof realReport): string => JSON.stringify({ ...report, sweepSteps: undefined });
    say('BU260_STAGE_RECEIPTS_PRESERVE_A_REAL_CHECK_REPORT_AND_OPTIONAL_MAP_WITHOUT_INVENTING_VOID_OUTPUTS',
      readBuildReceipt('assemble', 0, null, receipt('assemble')) === undefined && readBuildReceipt('rig', 0, null, receipt('rig')) === undefined &&
      realReport.figures.PASS && realReport.pack.length > 0 &&
      reportJson(roundAbsent) === reportJson(noMapReport) && !Object.hasOwn(roundAbsent, 'sweepSteps') &&
      reportJson(roundPresent) === reportJson(withMapReport) && roundPresent.sweepSteps instanceof Map &&
      JSON.stringify([...roundPresent.sweepSteps]) === JSON.stringify([...withMapReport.sweepSteps]) &&
      JSON.stringify(roundPresent.figures) === JSON.stringify(realReport.figures) && JSON.stringify(roundPresent.pack) === JSON.stringify(realReport.pack),
      'the real fixture check report round-trips whole, nested figures/pack unchanged, with no map and with two ordered map entries; void stages return void',
      'a shallow PASS-only stand-in, lost nested pack data or JSON-stringified empty Map would not preserve the driver contract');
    const validCheck = JSON.parse(encodeCheckReceipt(noMapReport)) as Record<string, unknown>;
    const badReports = [null, {}, { ...noMapReport, figures: { PASS: 'true' } }, { ...noMapReport, pack: [{ ...realReport.pack[0], page: null }] }];
    const badSweepEntries = [undefined, {}, [['fixture 0']], [['fixture 0', { left: '2', right: 3 }]], [[0, { left: 2, right: 3 }]], [['fixture 0', { left: 2 }]]];
    const badChecks = [
      ...badReports.map((report) => JSON.stringify({ ...validCheck, report })),
      ...badSweepEntries.map((sweepSteps) => JSON.stringify({ ...validCheck, sweepSteps })),
    ];
    say('BU261_MISSING_MALFORMED_WRONG_STAGE_INCOMPLETE_CHECK_AND_INVALID_MAP_RECEIPTS_ARE_REFUSED',
      malformed.every((text) => threw(() => readBuildReceipt('assemble', 0, null, text))?.includes('BUILD_STAGE_RESULT')) &&
      badChecks.every((text) => threw(() => readBuildReceipt('check', 0, null, text))?.includes('BUILD_STAGE_RESULT')) &&
      threw(() => readBuildReceipt('check', 1, null, encodeCheckReceipt(realReport)))?.includes('BUILD_STAGE_CHILD') === true,
      'bad JSON/stage/version, missing report/nested figures/pack, malformed map entries and nonzero check completion all go red',
      'a successful process is insufficient without its complete check report, and a complete receipt cannot erase a nonzero exit');

    // Issue #257: build forwards check's two switches. The moving config with the topwear cut by a triangle at overlap 0
    // (assemble.cuts, issue #170). At the source grid this cut can have no residual rows: the flag still writes an
    // array, and build/check must agree on both empty and nonempty picture inventories. CK105 separately shifts real
    // reference alpha by two pixels and requires the actual CLI seam refusal, not a color-only or policy-unit plant.
    // One build with both switches, then check on its rig/parts: check.json, pair lines, pictures and kept still agree.
    // The same build without the switches must have none of their optional fields or artifacts.
    const cutDir = join(dir, 'cut-seam');
    const cutConfig = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    cutConfig.regions = { ...(cutConfig.regions as Record<string, string>), tie: 'chest' };
    (cutConfig.assemble as Record<string, unknown>).cuts = [{ from: 'topwear', into: 'tie', polygon: [[12, 22], [29, 30], [12, 47]], draw: { before: 'bottomwear' }, overlap: 0 }];
    writeAssembleFixture(cutDir, cutConfig);
    const fwdOut = join(cutDir, 'out-forwarded');
    const fwd = runBuildCli([...buildArgs(cutDir, fwdOut), '--seam-pairs', '--keep-stills']);
    const cutPlainOut = join(cutDir, 'out-plain');
    const cutPlain = runBuildCli(buildArgs(cutDir, cutPlainOut));
    const byHand = join(dir, 'check-by-hand');
    const hand = runBuildCli(['check', '--rig', join(fwdOut, 'rig'), '--parts', fwdOut, '--out', byHand, '--seam-pairs', '--keep-stills']);
    const fwdCheck = join(fwdOut, 'check');
    const fwdFig = readJsonFile(join(fwdCheck, 'check.json'));
    const handFig = readJsonFile(join(byHand, 'check.json'));
    const plainCheck = join(cutPlainOut, 'check');
    const plainFig = readJsonFile(join(plainCheck, 'check.json'));
    const pairLinesOf = (text: string, prefix: string): string[] => text.split('\n').filter((l) => l.startsWith(`${prefix}  seam pair `)).map((l) => l.slice(prefix.length));
    const filesUnder = (at: string): string[] => (existsSync(at) ? (readdirSync(at, { recursive: true }) as string[]).filter((f) => statSync(join(at, f)).isFile()).sort() : []);
    const sameFiles = (a: string, b: string, inventory = filesUnder): boolean => {
      const files = inventory(a);
      return files.length > 0 && files.join() === inventory(b).join() && files.every(f => readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
    };
    const fwdRows = fwdFig?.seam_pairs;
    const handRows = handFig?.seam_pairs;
    const fwdPictures = filesUnder(join(fwdCheck, SEAM_DIR));
    const handPictures = filesUnder(join(byHand, SEAM_DIR));
    const sameSeamPictures = Array.isArray(fwdRows) && fwdRows.length === 0
      ? fwdFig?.seam_px_over_40 === 0 && fwdPictures.length === 0 && handPictures.length === 0
      : sameFiles(join(fwdCheck, SEAM_DIR), join(byHand, SEAM_DIR));
    const { seam_pairs: _fwdRows, ...fwdRest } = fwdFig ?? {};
    const fwdPairs = pairLinesOf(fwd.out, '[check] ');
    const handPairs = pairLinesOf(hand.out, '');
    const pairsTwice = runBuildCli([...buildArgs(cutDir, join(cutDir, 'out-pairs-twice')), '--seam-pairs', '--seam-pairs']);
    // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside here while both reports' build.model_sha256 are held to their model files.
    const { [COINCIDE_LINE]: forwardedSupport, build: _forwardedBuild, ...forwardedLegacy } = fwdFig ?? {};
    const { [COINCIDE_LINE]: handSupport, build: _handBuild, ...handLegacy } = handFig ?? {};
    const fwdBuildMatches =
      checkBuildMatchesModel(join(fwdCheck, 'check.json'), join(fwdCheck, 'build', 'skeleton.model.json')) &&
      checkBuildMatchesModel(join(byHand, 'check.json'), join(byHand, 'build', 'skeleton.model.json'));
    const fwdSameAsHand = fwdBuildMatches && withoutConfigRecord(Buffer.from(JSON.stringify(forwardedLegacy)), join('check', 'check.json')).equals(Buffer.from(JSON.stringify(handLegacy, null, 1)));
    say('BU981_BUILD_PAINTING_REACHES_ONLY_SUPPORT_REPORT',
      (forwardedSupport as SupportReport | undefined)?.unowned.status === 'measured' &&
      (handSupport as SupportReport | undefined)?.unowned.status === 'unavailable' &&
      fwdFig !== null && !(SOURCE_LINE in fwdFig) && handFig !== null && !(SOURCE_LINE in handFig),
      JSON.stringify({ build: (forwardedSupport as SupportReport | undefined)?.unowned.status, standalone: (handSupport as SupportReport | undefined)?.unowned.status }),
      'default build measures unowned support with its painting; standalone check without --source is the negative control, and the legacy source comparison stays absent');
    say(
      'BU165_BUILD_SEAM_PAIRS_AND_CHECK_SEAM_PAIRS_ON_THE_SAME_RIG_READ_THE_SAME_SEAM_ROWS',
      fwd.status === 0 &&
        hand.status === 0 &&
        Array.isArray(fwdRows) &&
        Array.isArray(handRows) &&
        JSON.stringify(fwdRows) === JSON.stringify(handRows) &&
        // Issue #607: build records its config and check alone reads none, so the build's record and the source-dependent support report are set aside here.
        fwdSameAsHand &&
        handFig !== null &&
        !('config' in handFig) &&
        fwdPairs.length === (fwdRows as unknown[]).length &&
        fwdPairs.join('\n') === handPairs.join('\n') &&
        sameSeamPictures &&
        plainFig !== null &&
        !('seam_pairs' in plainFig) &&
        JSON.stringify(fwdRest) === JSON.stringify(plainFig) &&
        !existsSync(join(plainCheck, SEAM_DIR)) &&
        cutPlain.status === 0 &&
        pairLinesOf(cutPlain.out, '[check] ').length === 0 &&
        pairsTwice.status === 2 &&
        pairsTwice.out.includes('--seam-pairs is given twice') &&
        !existsSync(join(cutDir, 'out-pairs-twice')),
      `build --seam-pairs: exit ${fwd.status}, ${Array.isArray(fwdRows) ? `${(fwdRows as unknown[]).length} seam row(s)` : 'no seam_pairs'}, ${fwdPairs.length} seam pair line(s); check --seam-pairs on its rig and parts: exit ${hand.status}, ${Array.isArray(handRows) ? `${(handRows as unknown[]).length} row(s)` : 'no seam_pairs'}, check.json ${fwdSameAsHand ? 'the same but the build\'s config record' : 'DIFFERENT'} (config ${handFig !== null && 'config' in handFig ? 'WRITTEN by check' : 'absent from check'}), pair lines ${fwdPairs.join('\n') === handPairs.join('\n') ? 'the same' : 'DIFFERENT'}, ${SEAM_DIR}/ ${sameSeamPictures ? `${handPictures.length} picture(s), identical inventories${handPictures.length === 0 ? ' (valid zero-row result)' : ' and bytes'}` : 'DIFFERENT'}; ` +
        `the same build without it: exit ${cutPlain.status}, seam_pairs ${plainFig !== null && 'seam_pairs' in plainFig ? 'WRITTEN' : 'absent'}, ${SEAM_DIR}/ ${existsSync(join(plainCheck, SEAM_DIR)) ? 'WRITTEN' : 'absent'}, the rest of check.json ${JSON.stringify(fwdRest) === JSON.stringify(plainFig) ? 'the same' : 'DIFFERENT'}; given twice: exit ${pairsTwice.status}`,
      'issue #257: build dropped the flag, so a consumer who needed the pairs ran check a second time by hand and the artifact build reported was checked without them; forwarded, the check inside build is the check by hand, row for row and byte for byte, and without the flag build writes what it wrote before',
    );
    const fwdStill = join(fwdCheck, STILL_DIR);
    const stillFiles = (at: string): string[] => filesUnder(at).filter(f => f !== RIGC_RENDER_RUN_FILE);
    const sameStill = sameFiles(fwdStill, join(byHand, STILL_DIR), stillFiles);
    const keepTwice = runBuildCli([...buildArgs(cutDir, join(cutDir, 'out-keep-twice')), '--keep-stills', '--keep-stills']);
    say(
      'BU166_BUILD_KEEP_STILLS_LEAVES_THE_STILL_CHECK_KEEP_STILLS_LEAVES_ON_THE_SAME_RIG',
      filesUnder(fwdStill).includes('frames.json') &&
        sameStill &&
        fwd.out.includes(`[check]   wrote `) &&
        fwd.out.includes(`${fwdStill}/`) &&
        !existsSync(join(plainCheck, STILL_DIR)) &&
        keepTwice.status === 2 &&
        keepTwice.out.includes('--keep-stills is given twice') &&
        !existsSync(join(cutDir, 'out-keep-twice')),
      `build --keep-stills: ${STILL_DIR}/ products [${stillFiles(fwdStill).join(', ')}], ${sameStill ? "byte-identical to check --keep-stills's" : 'DIFFERENT from check --keep-stills\'s, or empty'}, the wrote line ${fwd.out.includes(`${fwdStill}/`) ? 'names it' : 'DOES NOT name it'}; the same build without it: ${existsSync(join(plainCheck, STILL_DIR)) ? 'WROTE it' : 'none'}; given twice: exit ${keepTwice.status}`,
      "issue #257's audit: --keep-stills was the other check switch build dropped; forwarded, the frame the seam read and the viewport it was mapped by are the check's own, and a build not asked leaves check/ as before",
    );

    // Issue #78: the landscape twin through the same driver (fixtures/assemble_fixture.ts, "The landscape
    // twin"): a 128x124 painting, the full run moved down by its top pad in run pixels (1 row), the same
    // config. Its parts are the portrait's, so the green build's parts PNGs are the expectation, byte for byte.
    // No --loop here, so the tree is BUILD_OWNS less the three idle files the loop writes.
    const wideDir = join(dir, 'landscape');
    writeAssembleFixture(wideDir, moving, landscapePainting(), { full: LANDSCAPE_FULL_LAYERS, head: HEAD_LAYERS });
    const wideOut = join(wideDir, 'out');
    const wide = runBuildCli(buildArgs(wideDir, wideOut));
    const widePainting = encodePngBytes(sourceInRig(readPng(join(wideDir, 'painting.png')), ...LANDSCAPE_EXPECTED_PARTS.rig_size));
    const wideExpectedParts: PartsFile = { ...LANDSCAPE_EXPECTED_PARTS, painting_in_rig: {
      path: 'painting_in_rig.png', sha256: createHash('sha256').update(widePainting).digest('hex'), resample: 'lanczos3-rgb-opaque',
    } };
    const wideParts = existsSync(join(wideOut, 'parts.json')) ? withoutAssemblyConfig(serializeParts(readParts(join(wideOut, 'parts.json')))) : 'absent';
    const pngs = entries(join(out, 'parts'));
    const pngSame = pngs.filter((f) => existsSync(join(wideOut, 'parts', f)) && Buffer.compare(readFileSync(join(out, 'parts', f)), readFileSync(join(wideOut, 'parts', f))) === 0);
    say(
      'BU11_A_LANDSCAPE_PAINTING_BUILDS_GREEN_TO_THE_PORTRAIT_S_PARTS_IN_PAINTING_PIXELS',
      wide.status === 0 && wideParts === serializeParts(wideExpectedParts) && pngs.length === EXPECTED_PARTS.parts.length && pngSame.length === pngs.length && entries(wideOut).join(',') === expectedTree.filter((f) => !f.startsWith('idle')).join(','),
      `exit ${wide.status}; parts.json equals the hand-derived landscape one: ${wideParts === serializeParts(wideExpectedParts)}; ${pngSame.length} of ${pngs.length} part PNGs byte-identical to the portrait build's; --out holds [${entries(wideOut).join(', ')}]`,
      'the reporter padded the painting itself to a square, which puts the padding in the rig; here the pad is See-through\'s input only, so assemble, rig and check see the painting and the same figure gives the same parts',
    );

    // The planted input: the portrait's full run beside the landscape painting — a full run whose square
    // the painting was not centred on, which is what a stage dropping the top pad reads. Every full-run
    // part lands one rig row high; build writes it (nothing it measures can know the figure), and the
    // parts.json names the move.
    const highDir = join(dir, 'landscape-unshifted');
    writeAssembleFixture(highDir, moving, landscapePainting());
    const highOut = join(highDir, 'out');
    runBuildCli(buildArgs(highDir, highOut));
    const highParts = existsSync(join(highOut, 'parts.json')) ? readParts(join(highOut, 'parts.json')) : null;
    const highTop = highParts?.parts.find((p) => p.name === 'topwear');
    say(
      'BU12_A_FULL_RUN_READ_WITHOUT_ITS_TOP_PAD_MOVES_THE_BUILD_S_PARTS_BY_THE_PAD',
      highParts !== null && highTop?.y === 19 && withoutAssemblyConfig(serializeParts(highParts)) !== wideParts,
      `the unmoved full run on the 128x124 painting: parts.json ${highParts === null ? 'absent' : `topwear at y ${highTop?.y}`} (20 with the pad, 19 = 20 - 2 x 0.5 without)`,
      'a dropped vertical pad is not a refusal anywhere downstream — the parts are plausible, one pad too high — so the expectation has to be a number derived by hand',
    );

    // The Spine header of a build is the setup-pose box since rig-c 2.2.0 (firejune/rigc#907), and
    // tools/atlas_population.ts reads a build's figure there, held to spine-core's getBounds through rigc's own
    // writing of a bound (headerBoxNumber). The green build above is the positive control; the plants are its
    // header's width moved one float32 step up, and its box removed. Every expectation is the header's own text.
    const builtDir = join(out, 'check', 'build');
    const headerGreen = existsSync(join(builtDir, 'skeleton.json')) ? buildHeaderProblem('green', builtDir) : 'no build';
    const plantHeader = (name: string, edit: (box: Record<string, unknown>) => void): { box: Record<string, unknown>; problem: string | null } => {
      const at = join(dir, name);
      cpSync(builtDir, at, { recursive: true });
      const doc = JSON.parse(readFileSync(join(at, 'skeleton.json'), 'utf8')) as { skeleton: Record<string, unknown> };
      edit(doc.skeleton);
      writeFileSync(join(at, 'skeleton.json'), JSON.stringify(doc));
      return { box: doc.skeleton, problem: buildHeaderProblem(name, at) };
    };
    const ulpUp = (v: number): number => {
      const bits = new Uint32Array(new Float32Array([v]).buffer);
      bits[0] += v >= 0 ? 1 : -1;
      return new Float32Array(bits.buffer)[0];
    };
    const wider = existsSync(builtDir) ? plantHeader('header-wider', (b) => { b.width = ulpUp(Number(b.width)); }) : null;
    const boxless = existsSync(builtDir) ? plantHeader('header-boxless', (b) => { delete b.width; }) : null;
    const box = wider?.box;
    const widerHead = box === undefined ? '' : `BUILD_HEADER_IS_SETUP_BOUNDS: header-wider — the header box is x ${box.x}, y ${box.y}, width ${box.width}, height ${box.height}; spine-core's getBounds at the setup pose is `;
    say(
      'BU07_A_BUILDS_HEADER_IS_HELD_TO_THE_SETUP_POSE_BOUNDS_AND_ONE_FLOAT32_STEP_OFF_IS_REFUSED_WITH_BOTH_BOXES',
      headerGreen === null &&
        wider !== null &&
        (wider.problem?.startsWith(widerHead) ?? false) &&
        (wider.problem?.endsWith('(headerBoxNumber); they differ on width') ?? false) &&
        (boxless?.problem?.startsWith('BUILD_HEADER_BOX: header-boxless — ') ?? false),
      `the green build's header -> ${headerGreen ?? 'agrees'}; width one float32 step up -> ${wider?.problem ?? 'no build'}; no width -> ${boxless?.problem?.slice(0, 60) ?? 'no build'}`,
      "rigc 2.2.0 moved the header from the stage to the setup-pose box, which is what the atlas instrument reads a build's figure from; it holds the four to getBounds at rigc's own rounding and nothing looser, so a header one float32 step off — the smallest change the format can carry — is a named disagreement quoting both boxes, not a figure",
    );

    // A stale file where build writes: it must be gone after a refusal, not left looking current.
    const stale = join(dir, 'stale');
    mkdirSync(join(stale, 'check'), { recursive: true });
    writeFileSync(join(stale, 'check', 'check.json'), '{"PASS": true}\n');
    writeFileSync(join(stale, 'idle.gif'), 'stale');
    writeFileSync(join(stale, 'keep.txt'), 'not build\'s');
    const still = runBuildCli(buildArgs(dir, stale, 'still.json'));
    const stillTree = entries(stale);
    const rigFail = still.out.split('\n').find((l) => l.startsWith('[rig]   FAIL  RIG_RIGC_GREEN: ')) ?? null;
    say(
      'BU02_A_RIG_THAT_RIGC_REFUSES_STOPS_THE_BUILD_AT_RIG_WITH_RIGC_S_OWN_LINE_AND_NOTHING_AFTER_IT',
      still.status === 1 &&
        rigFail !== null &&
        rigFail.includes('declares duration 1s but its last key is at 0s') &&
        still.out.includes('build: stopped at rig; no later stage ran') &&
        !still.out.includes('[check]') &&
        stillTree.join(',') === 'keep.txt,painting_in_rig.png,part_support_domains.json,parts,parts.json,recomposite_error_rig.png,recomposite_rig.png,source_cover.json',
      `exit ${still.status}; ${rigFail ?? 'no [rig] FAIL line'}; --out afterwards [${stillTree.join(', ')}] (a planted check/check.json and idle.gif were there before, and keep.txt, which build does not own)`,
      'emit only after green, across stages: a red stage stops everything after it, its own refusal is what is printed, and a file an earlier run left where build writes is cleared rather than left beside the refusal looking current',
    );

    const early = join(dir, 'early');
    mkdirSync(early, { recursive: true });
    writeFileSync(join(early, 'source_cover.json'), 'stale source cover');
    const wrong = runBuildCli(buildArgs(dir, early, 'wrongtag.json'));
    const planFail = wrong.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  ASSEMBLE_PLAN_TAG_IN_RUN: ')) ?? null;
    const noOut = runBuildCli(buildArgs(dir, early).slice(0, -2));
    const badSeam = runBuildCli([...buildArgs(dir, early), '--seam', 'whiteish']);
    const badProject = runBuildCli([...buildArgs(dir, early), '--project', 'eroded']);
    say(
      'BU03_AN_ASSEMBLE_REFUSAL_STOPS_THE_BUILD_FIRST_AND_A_MALFORMED_CALL_IS_A_USAGE_ERROR',
      wrong.status === 1 &&
        planFail !== null &&
        planFail.includes('no layer "wings"') &&
        wrong.out.includes('build: stopped at assemble; no later stage ran') &&
        !wrong.out.includes('[rig]') &&
        entries(early).length === 0 &&
        noOut.status === 2 &&
        noOut.out.includes('build needs --out') &&
        badSeam.status === 2 &&
        badSeam.out.includes('--seam whiteish') &&
        badProject.status === 2 &&
        badProject.out.includes('--project eroded; one of core, visible is required') &&
        entries(early).length === 0,
      `plan tag absent -> exit ${wrong.status}, ${planFail ?? 'no [assemble] FAIL line'}, --out holds [${entries(early).join(', ')}]; no --out -> exit ${noOut.status}; --seam whiteish -> exit ${badSeam.status}; --project eroded -> exit ${badProject.status}, "${badProject.out.split('\n').find((l) => l.includes('--project')) ?? ''}"`,
      'the first stage refuses by name under its own prefix and writes nothing; exit 2 stays the malformed call, as for every other command',
    );

    // The hem fixture with a patch (issue #28), end to end: the patch survives
    // the build because it is config, its slot is where its draw put it, and
    // the gates and bars see an ordinary region.
    const hemDir = join(dir, 'hem');
    const hemCfg = assembleConfig({ plan: HEM_PLAN, extend: [], patches: [{ name: 'hem', box: HEM_UNDER, alpha: 'box', draw: 'back' }] });
    hemCfg.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [32, 8] },
      { name: 'skirt', parent: 'root', at: [32, 40] },
    ];
    hemCfg.regions = { ...(hemCfg.regions as Record<string, string>), topwear: 'chest', bottomwear: 'skirt' };
    hemCfg.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { bone: 'skirt', prop: 'rotate', amp: 8, period: 1, phase: 0 },
      ],
    };
    writeAssembleFixture(hemDir, hemCfg, hemPainting(), { full: HEM_FULL, head: FRAMED_HEAD });
    const unpatched = assemble({ ...fixtureInput(hemDir), patches: [], seamRule: 'near-white' });
    const hemOut = join(hemDir, 'out');
    const hemBuild = runBuildCli(buildArgs(hemDir, hemOut));
    const hemParts = existsSync(join(hemOut, 'parts.json')) ? readParts(join(hemOut, 'parts.json')) : null;
    const hemRig = readJsonFile(join(hemOut, 'rig', 'rig.json'));
    const hemCheck = readJsonFile(join(hemOut, 'check', 'check.json'));
    const slotNames = Array.isArray(hemRig?.slots) ? (hemRig.slots as Array<{ name: string; bone: string }>).map((q) => q.name) : [];
    const firstSlot = Array.isArray(hemRig?.slots) ? (hemRig.slots as Array<{ name: string; bone: string }>)[0] : undefined;
    const uncoveredLine = hemBuild.out.split('\n').find((l) => l.includes('uncovered error px:')) ?? '';
    const wantUncovered = unpatched.figures.uncoveredErrorPx - HEM_UNDER_DROP;
    say(
      'BU04_A_PATCH_IN_THE_CONFIG_IS_ASSEMBLED_RIGGED_AND_CHECKED_LIKE_ANY_REGION_PART',
      hemBuild.status === 0 &&
        hemParts?.parts[0].name === 'hem' &&
        hemParts.parts[0].from === 'painting:hem' &&
        hemParts.parts[0].opaque_px === HEM_UNDER_PX &&
        slotNames.join(',') === 'hem,topwear,bottomwear' &&
        firstSlot?.bone === 'anchor' &&
        hemCheck?.PASS === true &&
        uncoveredLine.trim().endsWith(`uncovered error px: ${wantUncovered}`),
      `exit ${hemBuild.status}; parts.json first part ${hemParts?.parts[0].name} (${hemParts?.parts[0].from}, ${hemParts?.parts[0].opaque_px} px of ${HEM_UNDER_PX}); rig slots ${slotNames.join(', ')}, the first on ${firstSlot?.bone}; check.json PASS ${String(hemCheck?.PASS)}; "${uncoveredLine.trim()}", and without the patch the stage measures ${unpatched.figures.uncoveredErrorPx}, less the hand-derived ${HEM_UNDER_DROP} (want ${wantUncovered})`,
      'issue #28 fixed the hole by adding a region to rig.json and PNGs by hand after build, which the next build deleted; as config it is rebuilt every time, recorded as what it is, and held to every gate an ordinary part is',
    );

    // Issue #70, the rig side of "read by nothing": the two green builds above
    // (BU01's, with --loop, and the patch build) again from the same configs
    // with x- records written into every object the loader vouches for, and
    // BU01's once more with one real value changed besides, which must differ.
    const records = withRecords(moving);
    const hemRecords = withRecords(hemCfg);
    const plantCfg = withRecords(moving).cfg;
    ((plantCfg.motion as { tracks: Array<Record<string, unknown>> }).tracks[1]).amp = 3;
    writeFileSync(join(dir, 'records.json'), `${JSON.stringify(records.cfg, null, 2)}\n`);
    writeFileSync(join(dir, 'records-plant.json'), `${JSON.stringify(plantCfg, null, 2)}\n`);
    writeFileSync(join(hemDir, 'records.json'), `${JSON.stringify(hemRecords.cfg, null, 2)}\n`);
    const recOut = join(dir, 'out-records');
    const plantOut = join(dir, 'out-records-plant');
    const hemRecOut = join(hemDir, 'out-records');
    const recRun = runBuildCli([...buildArgs(dir, recOut, 'records.json'), '--loop']);
    const plantRun = runBuildCli([...buildArgs(dir, plantOut, 'records-plant.json'), '--loop']);
    const hemRecRun = runBuildCli(buildArgs(hemDir, hemRecOut, 'records.json'));
    // Issue #607: each build records the config it read, so check.json's config record is set aside here (withoutConfigRecord).
    const recDiff = treeDiff(out, recOut, withoutConfigRecord);
    const hemRecDiff = treeDiff(hemOut, hemRecOut, withoutConfigRecord);
    const plantDiff = treeDiff(out, plantOut, withoutConfigRecord);
    const recFiles = treeProductFiles(recOut).length;
    const hemRecFiles = treeProductFiles(hemRecOut).length;
    say(
      'BU08_X_RECORDS_IN_EVERY_VOUCHED_OBJECT_LEAVE_EVERY_FILE_A_BUILD_WRITES_BYTE_IDENTICAL_AND_ONE_TRACK_VALUE_DOES_NOT',
      recRun.status === 0 && hemRecRun.status === 0 && plantRun.status === 0 && recDiff.length === 0 && hemRecDiff.length === 0 && plantDiff.some((d) => d.startsWith(join('rig', 'motion.json'))),
      `records (an object, an array, a number, null, and x-seed_note holding an object) at ${records.at.join(', ')}: build --loop -> exit ${recRun.status}, ${recFiles} file(s), against BU01's ${recDiff.length === 0 ? 'byte-identical' : recDiff.slice(0, 3).join(' | ')}; records at ${hemRecords.at.filter((w) => !records.at.includes(w)).join(', ')} besides, in the patch build -> exit ${hemRecRun.status}, ${hemRecFiles} file(s), against BU04's ${hemRecDiff.length === 0 ? 'byte-identical' : hemRecDiff.slice(0, 3).join(' | ')}; planted, the skirt track's amp 2 -> 3 besides -> exit ${plantRun.status}, ${plantDiff.length === 0 ? 'IDENTICAL, so the comparison sees nothing' : `${plantDiff.length} file(s) differ, e.g. ${plantDiff.find((d) => d.startsWith(join('rig', 'motion.json'))) ?? plantDiff[0]}`}`,
      'issue #70: a record is read by nothing, which is a claim about every output, so it is held to every file the furthest stage writes — parts, the rig, the packed build, check.json and the loop — and the plant is the witness that a real value moving does reach those files',
    );

    const wrongHome = runBuildCli(['check', '--rig', join(hemOut, 'rig'), '--parts', join(hemOut, 'parts'), '--out', join(hemDir, 'check2')]);
    const homeLine = wrongHome.out.split('\n').find((l) => l.includes('CHECK_INPUT_PRESENT')) ?? '';
    const help = runBuildCli(['--help']);
    say(
      'BU05_CHECK_PARTS_GIVEN_THE_PARTS_DIRECTORY_ITSELF_SAYS_WHAT_PARTS_IS_AND_NAMES_THE_PARENT',
      wrongHome.status === 1 && homeLine.includes(PARTS_HOME_SENTENCE) && homeLine.includes(`${hemOut} holds parts.json, so --parts ${hemOut} is the directory meant`) && help.out.includes(PARTS_HOME_SENTENCE) && !existsSync(join(hemDir, 'check2', 'check.json')),
      `check --parts <out>/parts -> exit ${wrongHome.status}: ${homeLine.trim()}; --help carries the sentence: ${help.out.includes(PARTS_HOME_SENTENCE)}`,
      'issue #28 item 3: two attempts passed parts/ itself before the tool said anything useful; the refusal and the help now say the same sentence, and the refusal points at the parent that holds parts.json',
    );

    // The artifact beside rigc's model document (rig-c writes skeleton.model.json since 1.6): three paths, the
    // document not counted as a second skeleton; a second skeleton JSON beside it is still refused naming both.
    const art = join(dir, 'artifact');
    mkdirSync(art, { recursive: true });
    for (const f of ['skeleton.json', 'skeleton.atlas', 'skeleton.png', RIGC_MODEL_DOCUMENT]) writeFileSync(join(art, f), '');
    const artPack = parsePackLines(['  ..    pack: skeleton.png 4x4, 1 region(s), 50.0% covered, padding 2, page edges free']);
    const withModel = artifactPaths(art, artPack).map((a) => relative(art, a));
    writeFileSync(join(art, 'other.json'), '');
    const twoJson = refusals(() => artifactPaths(art, artPack));
    say(
      'BU06_RIGCS_MODEL_DOCUMENT_BESIDE_THE_ARTIFACT_IS_NOT_A_SECOND_SKELETON_AND_A_SECOND_SKELETON_STILL_IS',
      withModel.join(',') === 'skeleton.json,skeleton.atlas,skeleton.png' &&
        twoJson !== null &&
        twoJson.problems.length === 1 &&
        twoJson.problems[0].code === 'BUILD_ARTIFACT_PRESENT' &&
        twoJson.problems[0].detail.startsWith('holds 2 .json file(s) [other.json, skeleton.json]'),
      `with ${RIGC_MODEL_DOCUMENT} beside: ${withModel.join(', ')}; with other.json beside too: ${codes(twoJson)} — ${twoJson?.problems[0]?.detail ?? ''}`,
      `rig-c writes ${RIGC_MODEL_DOCUMENT} after the same gate as the pair, and the artifact stage refused every green build as holding two skeleton JSON files; the document is named and set aside, and nothing else is`,
    );

    // Issue #73 through the whole build: the green build's swinging skirt bone as a one-link chain. The link
    // hangs straight down from the top of the skirt's box, so by hand it is turned -90 with the box's height
    // as its length, and the skirt's region is turned back by 90.
    const hang = assembleConfig();
    const skirtBox = EXPECTED_PARTS.parts.find((p) => p.name === 'bottomwear') as { x: number; y: number; w: number; h: number };
    hang.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y] },
      { chain: 'skirt', parent: 'root', points: [[skirtBox.x + skirtBox.w / 2, skirtBox.y]], tip: [skirtBox.x + skirtBox.w / 2, skirtBox.y + skirtBox.h] },
    ];
    hang.regions = { ...(moving.regions as Record<string, string>), bottomwear: 'skirt0' };
    hang.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { chain: 'skirt', amps: [2], period: 1, phase: 0, lag: 0 },
      ],
    };
    writeFileSync(join(dir, 'hang.json'), `${JSON.stringify(hang, null, 2)}\n`);
    const hangOut = join(dir, 'hang');
    const hung = runBuildCli(buildArgs(dir, hangOut, 'hang.json'));
    const hangRig = existsSync(join(hangOut, 'rig', 'rig.json')) ? (JSON.parse(readFileSync(join(hangOut, 'rig', 'rig.json'), 'utf8')) as RigSpec) : null;
    const link = hangRig?.bones.find((b) => b.name === 'skirt0');
    const skirtRegion = hangRig?.skins.default.bottomwear?.bottomwear as RegionAttachment | undefined;
    const hangCheck = existsSync(join(hangOut, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(hangOut, 'check', 'check.json'), 'utf8')) as Record<string, unknown>) : null;
    say(
      'BU09_A_BUILD_TURNS_A_CHAIN_LINK_ALONG_ITS_CHAIN_TURNS_ITS_REGION_BACK_AND_CHECKS_GREEN',
      hung.status === 0 && link?.rotation === -90 && link.length === skirtBox.h && skirtRegion?.rotation === 90 && hangCheck?.PASS === true && hangCheck.loop_max_diff === 0 && hangCheck.gate_spine_html_green === true,
      `exit ${hung.status}; skirt0 ${JSON.stringify(link ?? null)} (by hand: rotation -90, length ${skirtBox.h}); bottomwear ${JSON.stringify(skirtRegion ?? null)}; check.json PASS ${String(hangCheck?.PASS)}, loop_max_diff ${String(hangCheck?.loop_max_diff)}, gate ${String(hangCheck?.gate_spine_html_green)}`,
      'the turned emitter end to end: assemble, rig, rigc\'s gate on a turned link and a turned-back region, the render, and every line check reads — a chain\'s link straight down is turned -90 and carries the distance to its tip, and its region is drawn upright',
    );

    const keyed = JSON.parse(JSON.stringify(hang)) as typeof hang & { motion: { tracks: unknown[] } };
    keyed.motion.tracks.push({ bone: 'skirt0', prop: 'scalex', amp: 0.01, period: 1, phase: 0, base: 1 });
    writeFileSync(join(dir, 'keyed.json'), `${JSON.stringify(keyed, null, 2)}\n`);
    const keyedOut = join(dir, 'keyed');
    const stretched = runBuildCli(buildArgs(dir, keyedOut, 'keyed.json'));
    const keyFail = stretched.out.split('\n').find((l) => l.startsWith('[rig]   FAIL  RIG_KEY_FRAME_UNTURNED: ')) ?? null;
    say(
      'BU10_A_SCALE_KEY_ON_A_TURNED_LINK_STOPS_THE_BUILD_AT_RIG_BY_NAME_AND_NOTHING_AFTER_IT',
      stretched.status === 1 &&
        keyFail !== null &&
        keyFail.includes('config.motion.tracks[2] (bone "skirt0", scalex)') &&
        keyFail.includes('"skirt0" is turned -90 degrees') &&
        stretched.out.includes('build: stopped at rig; no later stage ran') &&
        !stretched.out.includes('[check]') &&
        !existsSync(join(keyedOut, 'rig', 'rig.json')),
      `exit ${stretched.status}; ${keyFail ?? 'no [rig] FAIL line'}; rig.json written: ${existsSync(join(keyedOut, 'rig', 'rig.json'))}`,
      'a scalex key on a link turned -90 would stretch the skirt along its length, not across it; the rig stage refuses it before rigc runs, and emit-only-after-green holds across stages',
    );

    // Issue #92 through the whole build: BU09's hanging skirt with a scene target under root and a
    // transform constraint holding the chest at the target's world rotation (0, which is the chest's
    // own: the pose does not move), carrying a record and a note; the same without them; and a field
    // rigc does not read. A physics constraint on the swinging link builds green too; check failed it on
    // CHECK_LOOP_CLOSES (75/255 at t = 1 s, measured) until issue #183, which reads the loop with every
    // physics constraint left out (CK511-CK513): physics carries state from one frame to the next.
    const sceneCfg = (constraint: Record<string, unknown>): Record<string, unknown> => {
      const c = JSON.parse(JSON.stringify(hang)) as Record<string, unknown>;
      c.bones = [...(c.bones as unknown[]), { name: 'tgt', parent: 'root', at: [skirtBox.x + skirtBox.w, skirtBox.y + skirtBox.h] }];
      c.constraints = [constraint];
      return c;
    };
    const level = { name: 'level', type: 'transform', bones: ['chest'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } };
    writeFileSync(join(dir, 'scene-noted.json'), `${JSON.stringify(sceneCfg({ ...level, note: 'the chest stays level with the scene', 'x-tuned': { mixRotate: [0.5, 1] } }), null, 2)}\n`);
    writeFileSync(join(dir, 'scene.json'), `${JSON.stringify(sceneCfg(level), null, 2)}\n`);
    writeFileSync(join(dir, 'scene-half.json'), `${JSON.stringify(sceneCfg({ ...level, mixRotate: 0.5 }), null, 2)}\n`);
    const notedOut = join(dir, 'scene-noted');
    const plainOut = join(dir, 'scene');
    const halfOut = join(dir, 'scene-half');
    const noted = runBuildCli(buildArgs(dir, notedOut, 'scene-noted.json'));
    const plain = runBuildCli(buildArgs(dir, plainOut, 'scene.json'));
    const half = runBuildCli(buildArgs(dir, halfOut, 'scene-half.json'));
    const sceneRig = readJsonFile(join(notedOut, 'rig', 'rig.json'));
    const sceneCheck = readJsonFile(join(notedOut, 'check', 'check.json'));
    say(
      'BU13_A_CONFIG_WITH_A_SCENE_TARGET_AND_A_TRANSFORM_CONSTRAINT_BUILDS_AND_CHECKS_GREEN_WITH_THE_CONSTRAINT_AND_ITS_DETACHED_RULE_IN_RIG_JSON',
      noted.status === 0 && JSON.stringify(sceneRig?.constraints) === JSON.stringify([level]) && JSON.stringify(sceneRig?.invariants) === JSON.stringify({ detached: [{ bone: 'tgt', notUnder: 'chest', why: 'rig-parts: "tgt" is the source of transform constraint "level" (config.constraints[0]), and "chest" is a bone it drives; under it, driving it would move what it follows' }] }) && sceneCheck?.PASS === true && sceneCheck.gate_spine_html_green === true,
      `exit ${noted.status}; rig.json constraints ${JSON.stringify(sceneRig?.constraints ?? null)}, invariants ${JSON.stringify(sceneRig?.invariants ?? null)}; check.json PASS ${String(sceneCheck?.PASS)}, gate ${String(sceneCheck?.gate_spine_html_green)}${noted.status === 0 ? '' : `; ${noted.out.split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ')}`}`,
      'issue #92 end to end: the constraint goes to rigc as written but its note and record, the scene target is declared detached from the bone it drives, rigc\'s gate passes both (RG60 shows A25 reading the declaration), and every line check reads stays green',
    );

    // Issue #607: two config files, so each check.json names its own; the record is set aside (withoutConfigRecord).
    const sameTree = treeDiff(notedOut, plainOut, withoutConfigRecord);
    const halfTree = treeDiff(plainOut, halfOut, withoutConfigRecord);
    const plainRigFile = join(plainOut, 'rig', 'rig.json');
    const halfRigFile = join(halfOut, 'rig', 'rig.json');
    const rigFilesPresent = [plainRigFile, halfRigFile].every((file) => existsSync(file) && statSync(file).isFile());
    const rigBytesDiffer = rigFilesPresent && !readFileSync(plainRigFile).equals(readFileSync(halfRigFile));
    const constraintValues = rigFilesPresent &&
      JSON.stringify(readJsonFile(plainRigFile)?.constraints) === JSON.stringify([level]) &&
      JSON.stringify(readJsonFile(halfRigFile)?.constraints) === JSON.stringify([{ ...level, mixRotate: 0.5 }]);
    say(
      'BU14_A_RECORD_AND_A_NOTE_ON_A_CONSTRAINT_LEAVE_EVERY_FILE_THE_BUILD_WRITES_BYTE_IDENTICAL_AND_ONE_VALUE_DOES_NOT',
      plain.status === 0 && half.status === 0 && sameTree.length === 0 && rigBytesDiffer && constraintValues,
      `with the note and record against without: ${sameTree.length === 0 ? `${treeProductFiles(plainOut).length} file(s), byte-identical` : sameTree.slice(0, 3).join('; ')}; mixRotate 0.5 against none written (1): ${halfTree.length} file(s) differ (${halfTree.slice(0, 2).join('; ')}); rig.json file bytes differ: ${rigBytesDiffer}, constraint values preserved: ${constraintValues}`,
      'issue #70\'s door holds on a constraint too: a record and a note are read by nothing, so they move no byte; the planted value is the witness that the comparison sees a change in the constraint',
    );

    writeFileSync(join(dir, 'scene-typo.json'), `${JSON.stringify(sceneCfg({ ...level, mixRotatee: 1 }), null, 2)}\n`);
    const typoOut = join(dir, 'scene-typo');
    const typo = runBuildCli(buildArgs(dir, typoOut, 'scene-typo.json'));
    const typoLine = typo.out.split('\n').find((l) => l.startsWith('[rig]   FAIL  RIG_RIGC_GREEN: ')) ?? null;
    say(
      'BU15_A_CONSTRAINT_FIELD_RIGC_DOES_NOT_READ_STOPS_THE_BUILD_AT_RIG_IN_RIGCS_WORDS',
      typo.status === 1 && typoLine !== null && typoLine.includes('constraint "level" (transform) has a key this compiler does not read: "mixRotatee"') && typo.out.includes('build: stopped at rig; no later stage ran') && !existsSync(join(typoOut, 'rig', 'rig.json')),
      `exit ${typo.status}; ${typoLine?.slice(0, 260) ?? 'no [rig] RIG_RIGC_GREEN line'}…; rig.json written: ${existsSync(join(typoOut, 'rig', 'rig.json'))}`,
      'the loader keeps no second schema: a field rigc does not read is rigc\'s refusal, printed as rigc wrote it, and nothing after the rig stage runs',
    );

    // Issue #93: --requirements through build.
    const reqFile = (name: string, body: Record<string, unknown>): string => {
      const pth = join(dir, `${name}.json`);
      writeFileSync(pth, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 4, ...body }, null, 2)}\n`);
      return pth;
    };
    const badOut = join(dir, 'req-bad');
    const badReq = runBuildCli([...buildArgs(dir, badOut), '--requirements', reqFile('req-bad', { spec: 'spine-parts-requirements/0', requirements: [] })]);
    say(
      'BU17_A_REQUIREMENTS_FILE_CHECK_WOULD_REFUSE_STOPS_BUILD_BEFORE_ASSEMBLE_WRITES_ANYTHING',
      badReq.status === 1 && badReq.out.includes('[assemble]   FAIL  REQUIREMENTS_FIELD: ') && badReq.out.includes('build: stopped at assemble; no later stage ran') && entries(badOut).length === 0,
      `exit ${badReq.status}; ${(badReq.out.split('\n').find((l) => l.includes('REQUIREMENTS_FIELD')) ?? 'no REQUIREMENTS_FIELD line').trim().slice(0, 140)}; --out holds [${entries(badOut).join(', ')}]`,
      "the file's own shape needs no rig, so build reads it with the config, before assemble: a malformed file costs no build, as a config rig would refuse costs none",
    );
    const reqOut = join(dir, 'req-out');
    const swingReq = runBuildCli([...buildArgs(dir, reqOut), '--requirements', reqFile('req-skirt', { requirements: [{ name: 'SKIRT_RANGE', kind: 'range', animation: 'idle', bone: 'skirt', lo_degrees: -3, hi_degrees: 3 }] })]);
    const skirtFig = readJsonFile(join(reqOut, 'check', 'check.json'));
    const skirtLine = ((skirtFig?.requirements as { lines?: Record<string, Record<string, unknown>> } | undefined)?.lines?.SKIRT_RANGE ?? {}) as Record<string, unknown>;
    const lo = Number(skirtLine.least_degrees);
    const hi = Number(skirtLine.greatest_degrees);
    say(
      'BU18_BUILD_FORWARDS_REQUIREMENTS_TO_CHECK_WHICH_MEASURES_AND_PRINTS_THEM_UNDER_ITS_PREFIX',
      swingReq.status === 0 &&
        swingReq.out.includes('[check]   SKIRT_RANGE: PASS — ') &&
        swingReq.out.includes('[check]   requirements: 1 declared — 1 measured (1 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: contact, follow, aim, stretch, seam') &&
        existsSync(join(reqOut, 'check', 'requirements', 'as-declared', 'idle', 'frames.json')) &&
        skirtLine.status === 'PASS' &&
        hi > 0 &&
        lo < 0 &&
        Math.max(Math.abs(lo), Math.abs(hi)) <= 2 + 1e-4,
      `exit ${swingReq.status}; ${(swingReq.out.split('\n').find((l) => l.includes('SKIRT_RANGE:')) ?? 'no SKIRT_RANGE line').trim().slice(0, 200)}`,
      "build runs the same check stage with the same flag: the fixture's idle swings the skirt as a sine of amplitude 2 degrees, so its rotation from setup stays within ±2 by hand and goes both ways",
    );
    const unknownOut = join(dir, 'req-unknown');
    const unknownReq = runBuildCli([...buildArgs(dir, unknownOut), '--requirements', reqFile('req-unknown', { requirements: [{ name: 'TAIL_RANGE', kind: 'range', animation: 'idle', bone: 'tail', lo_degrees: -3, hi_degrees: 3 }] })]);
    say(
      'BU19_A_NAME_THE_BUILT_RIG_DOES_NOT_HAVE_STOPS_BUILD_AT_CHECK_BEFORE_THE_CHECK_BUILDS',
      unknownReq.status === 1 && unknownReq.out.includes('[check]   FAIL  REQUIREMENTS_RESOLVES: requirement "TAIL_RANGE" (range)') && unknownReq.out.includes('build: stopped at check; no later stage ran') && !existsSync(join(unknownOut, 'check', 'build')) && existsSync(join(unknownOut, 'rig', 'rig.json')),
      `exit ${unknownReq.status}; ${(unknownReq.out.split('\n').find((l) => l.includes('REQUIREMENTS_RESOLVES')) ?? 'no REQUIREMENTS_RESOLVES line').trim().slice(0, 160)}; check/build ${existsSync(join(unknownOut, 'check', 'build')) ? 'WRITTEN' : 'not written'}`,
      'names resolve against the rig the rig stage wrote, so a bone it does not hold is refused in the check, by name, before rigc builds there',
    );

    // BU178–BU180 — issue #556: the requirements file a build needed is recorded where a rebuild finds it. The fixture is
    // BU18's skirt range, written as reqs.json beside the config. A is built with the flag typed relative to the run's
    // directory, which is the config's; B from a copy of the config that declares the same relative path, no flag.
    const reqBody = { requirements: [{ name: 'SKIRT_RANGE', kind: 'range', animation: 'idle', bone: 'skirt', lo_degrees: -3, hi_degrees: 3 }] };
    const reqsPath = reqFile('reqs', reqBody);
    const reqsSha = createHash('sha256').update(readFileSync(reqsPath)).digest('hex');
    const declaring = (name: string, declared: string): string => {
      writeFileSync(join(dir, name), `${JSON.stringify({ ...moving, requirements: declared }, null, 2)}\n`);
      return name;
    };
    const runIn = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...selftestCliArgs(args)], { cwd: dir, encoding: 'utf8' });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const flagOut = join(dir, 'req-flag');
    const byFlag = runIn([...buildArgs(dir, flagOut), '--requirements', 'reqs.json']);
    const configOut = join(dir, 'req-config');
    const byConfig = runIn(buildArgs(dir, configOut, declaring('config-reqs.json', 'reqs.json')));
    const recordOf = (out: string): Record<string, unknown> | null => ((readJsonFile(join(out, 'check', 'check.json'))?.requirements as Record<string, unknown> | undefined)?.file ?? null) as Record<string, unknown> | null;
    // Issue #607: the rebuild reads another config file (the one that declares the requirements), and check.json names
    // the config each build read, so that record is set aside here; BU211 holds both records.
    const rebuildDiff = treeDiff(flagOut, configOut, withoutConfigRecord);
    const flagRecord = recordOf(flagOut);
    const showRecord = (r: Record<string, unknown> | null): string => (r === null ? 'none' : `{path ${JSON.stringify(r.path)}, sha256 ${String(r.sha256).slice(0, 16)}, keys ${JSON.stringify(r.keys)}}`);
    say(
      'BU178_A_BUILD_WITH_REQUIREMENTS_REBUILT_FROM_A_CONFIG_THAT_DECLARES_THEM_IS_BYTE_IDENTICAL_AND_RECORDS_THE_FILE',
      byFlag.status === 0 &&
        byConfig.status === 0 &&
        byConfig.out.includes('[check]   SKIRT_RANGE: PASS — ') &&
        rebuildDiff.length === 0 &&
        treeProductFiles(flagOut).length > 0 &&
        JSON.stringify(flagRecord) === JSON.stringify({ path: '../../reqs.json', sha256: reqsSha, keys: ['spec', 'fps', 'requirements'] }),
      `--requirements reqs.json: exit ${byFlag.status}; config.requirements "reqs.json", no flag: exit ${byConfig.status}; ${rebuildDiff.length === 0 ? `${treeProductFiles(flagOut).length} file(s) under out/, byte-identical` : rebuildDiff.slice(0, 3).join('; ')}; check.json requirements.file ${showRecord(flagRecord)} (file sha256 ${reqsSha.slice(0, 16)})`,
      "issue #556, bar 1: a rig built with the flag rebuilds byte for byte from its config alone once the config names the file; the record is the path as the caller wrote it, never resolved, so the two writings of one relative path are the same bytes, and its digest and keys say what the file asked without opening it",
    );

    const otherPath = reqFile('reqs-other', { ...reqBody, not_swinging: ['bottomwear'] });
    const conflictOut = join(dir, 'req-conflict');
    const conflict = runIn([...buildArgs(dir, conflictOut, 'config-reqs.json'), '--requirements', otherPath]);
    const conflictLine = conflict.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  BUILD_REQUIREMENTS_CONFLICT: ')) ?? null;
    say(
      'BU179_A_FLAG_NAMING_OTHER_BYTES_THAN_THE_CONFIG_S_REQUIREMENTS_IS_REFUSED_BY_NAME_BEFORE_ASSEMBLE_WRITES',
      conflict.status === 1 &&
        conflictLine !== null &&
        conflictLine.includes(`--requirements ${otherPath} and config.requirements "reqs.json"`) &&
        conflictLine.includes(`(sha256 ${createHash('sha256').update(readFileSync(otherPath)).digest('hex').slice(0, 16)})`) &&
        conflictLine.includes(`${reqsPath} (sha256 ${reqsSha.slice(0, 16)})`) &&
        conflict.out.includes('build: stopped at assemble; no later stage ran') &&
        entries(conflictOut).length === 0,
      `exit ${conflict.status}; ${conflictLine?.trim().slice(0, 240) ?? 'no BUILD_REQUIREMENTS_CONFLICT line'}; --out holds [${entries(conflictOut).join(', ')}]`,
      'issue #556, bar 2: a build reads one requirements file and records it; a flag and a declaration that disagree leave no way to tell which the author meant, so both are named and nothing is built',
    );

    const copyPath = join(dir, 'reqs-copy.json');
    writeFileSync(copyPath, readFileSync(reqsPath));
    const sameOut = join(dir, 'req-same');
    const same = runIn([...buildArgs(dir, sameOut, 'config-reqs.json'), '--requirements', reqsPath]);
    const copyOut = join(dir, 'req-copy');
    const copy = runIn([...buildArgs(dir, copyOut, 'config-reqs.json'), '--requirements', copyPath]);
    const sameDiff = treeDiff(configOut, sameOut);
    const copyDiff = treeDiff(configOut, copyOut);
    say(
      'BU180_THE_CONFIG_S_REQUIREMENTS_FILE_NAMED_BY_THE_FLAG_TOO_OR_ITS_BYTES_COPIED_BUILDS_THE_CONFIG_S_BYTES_WITH_ONE_RECORD',
      same.status === 0 &&
        copy.status === 0 &&
        sameDiff.length === 0 &&
        copyDiff.length === 0 &&
        JSON.stringify(recordOf(sameOut)) === JSON.stringify(recordOf(configOut)),
      `the same file by its absolute path: exit ${same.status}, ${sameDiff.length === 0 ? 'compared files byte-identical to the config-only build' : sameDiff.slice(0, 2).join('; ')}; a copy of its bytes: exit ${copy.status}, ${copyDiff.length === 0 ? 'byte-identical' : copyDiff.slice(0, 2).join('; ')}; record ${showRecord(recordOf(sameOut))}`,
      "issue #556, bar 2's other half: one file named twice is one input — the declaration is read and recorded, so a build given both writes what the config alone writes; the record names the file once",
    );

    // BU978–BU980 — issue #978: build's --source is the painting assemble reads; a requirements file that declares
    // setup_painting needs that painting in the check, so build hands it on then, and only then. The verdict is held to
    // check --source run by hand on the build's own rig and parts, not to a figure written here.
    const paintReqPath = reqFile('req-setup-painting', { requirements: [], setup_painting: { rgb_tolerance: 60, regions: [{ name: 'corner', box: [0, 0, 1, 1], max_pixels: 0 }] } });
    const paintOut = join(dir, 'req-setup-painting-build');
    const paintBuild = runBuildCli([...buildArgs(dir, paintOut), '--requirements', paintReqPath]);
    const paintFig = readJsonFile(join(paintOut, 'check', 'check.json'));
    const paintByHandOut = join(dir, 'req-setup-painting-check');
    const paintByHand = runBuildCli(['check', '--rig', join(paintOut, 'rig'), '--parts', paintOut, '--source', join(dir, 'painting.png'), '--requirements', paintReqPath, '--out', paintByHandOut]);
    const paintByHandFig = readJsonFile(join(paintByHandOut, 'check.json'));
    const verdictOf = (fig: Record<string, unknown> | null): string => JSON.stringify(fig === null ? null : { PASS: fig.PASS, [SETUP_PAINTING_LINE978]: fig[SETUP_PAINTING_LINE978], [SOURCE_LINE]: fig[SOURCE_LINE] });
    const refusedFor = (text: string): string => text.split('\n').find((l) => l.includes('CHECK_SETUP_PAINTING_SOURCE'))?.trim().slice(0, 160) ?? 'no CHECK_SETUP_PAINTING_SOURCE line';
    say(
      'BU978_A_REQUIREMENTS_FILE_DECLARING_SETUP_PAINTING_READS_THE_SAME_VERDICT_UNDER_BUILD_AS_UNDER_CHECK_SOURCE',
      paintFig !== null &&
        paintByHandFig !== null &&
        paintBuild.status === paintByHand.status &&
        !paintBuild.out.includes('CHECK_SETUP_PAINTING_SOURCE') &&
        (paintFig[SETUP_PAINTING_LINE978] as { status?: string } | undefined)?.status !== undefined &&
        verdictOf(paintFig) === verdictOf(paintByHandFig),
      `build exit ${paintBuild.status}, check --source exit ${paintByHand.status}; build ${verdictOf(paintFig)}; check ${verdictOf(paintByHandFig)}; ${refusedFor(paintBuild.out)}`,
      'issue #978 bar 1: build forwarded --requirements but not the painting, so a declared setup_painting refused CHECK_SETUP_PAINTING_SOURCE under build while check --source on the same output measured it; one painting, one verdict',
    );

    // Without a source: build cannot be run without one (--source is assemble's), so the case is check's on the same
    // output, which keeps its refusal by name; and build without --source still stops at its own usage line.
    const paintNoSource = runBuildCli(['check', '--rig', join(paintOut, 'rig'), '--parts', paintOut, '--requirements', paintReqPath, '--out', join(dir, 'req-setup-painting-nosource')]);
    const paintNoSourceBuild = runBuildCli(['build', '--config', join(dir, 'config.json'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, 'req-setup-painting-nosource-build'), '--requirements', paintReqPath]);
    say(
      'BU979_WITHOUT_A_SOURCE_A_DECLARED_SETUP_PAINTING_IS_STILL_REFUSED_CHECK_SETUP_PAINTING_SOURCE_BY_NAME',
      paintNoSource.status === 1 &&
        paintNoSource.out.includes('FAIL  CHECK_SETUP_PAINTING_SOURCE: requirements.setup_painting') &&
        paintNoSourceBuild.status === 2 &&
        paintNoSourceBuild.out.split('\n')[0] === '  FAIL  USAGE: build needs --source (see rig-parts guide USAGE)',
      `check without --source: exit ${paintNoSource.status}, ${refusedFor(paintNoSource.out)}; build without --source: exit ${paintNoSourceBuild.status}, "${paintNoSourceBuild.out.split('\n')[0]?.trim()}"`,
      'issue #978 bar 2: the forward does not stand in for a painting nobody gave; the refusal keeps its name',
    );

    // No requirements file, or one that does not declare setup_painting: the check is given no painting, as before, so
    // check.json carries neither line. The green build above (BU01) and BU18's are the two cases.
    const noPaintingLines = (fig: Record<string, unknown> | null): boolean => fig !== null && !Object.hasOwn(fig, SOURCE_LINE) && !Object.hasOwn(fig, SETUP_PAINTING_LINE978);
    const greenFig = readJsonFile(join(out, 'check', 'check.json'));
    say(
      'BU980_A_BUILD_WHOSE_REQUIREMENTS_DO_NOT_DECLARE_SETUP_PAINTING_HANDS_THE_CHECK_NO_PAINTING',
      noPaintingLines(greenFig) && noPaintingLines(skirtFig) && paintFig !== null && Object.hasOwn(paintFig, SOURCE_LINE),
      `no requirements: ${noPaintingLines(greenFig) ? 'neither line' : 'A LINE'}; requirements without setup_painting: ${noPaintingLines(skirtFig) ? 'neither line' : 'A LINE'}; with it: ${SOURCE_LINE} ${paintFig !== null && Object.hasOwn(paintFig, SOURCE_LINE) ? 'written' : 'absent'}`,
      'issue #978 bar 3: the painting reaches the check only where a declaration needs it, so a build without one writes the bytes it wrote before',
    );

    // BU210–BU212 — issue #607: build records the config it read in check.json, beside #556's requirements record and
    // in its shape: the path as --config was typed (never resolved) and the sha256 of the bytes the full loader parsed.
    // The expected digests are sha256 of the fixture's own files, taken here; nothing is copied from a run.
    const shaOf = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const configSha = shaOf(join(dir, 'config.json'));
    const configRecordOf = (out: string): Record<string, unknown> | null => (readJsonFile(join(out, 'check', 'check.json'))?.config ?? null) as Record<string, unknown> | null;
    const namesFile = (r: Record<string, unknown> | null, typed: string, file: string): boolean => JSON.stringify(r) === JSON.stringify({ path: typed, sha256: shaOf(file) });
    const keysOf = (out: string): string[] => Object.keys(readJsonFile(join(out, 'check', 'check.json')) ?? {});
    const relOut = join(dir, 'config-relative');
    const relArgs = buildArgs(dir, relOut);
    relArgs[relArgs.indexOf('--config') + 1] = 'config.json';
    const byRel = runIn(relArgs);
    const relRecord = configRecordOf(relOut);
    const showConfig = (r: Record<string, unknown> | null): string => (r === null ? 'none' : `{path ${JSON.stringify(r.path)}, sha256 ${String(r.sha256).slice(0, 16)}}`);
    // The planted negative: the same record held to another file's bytes — the requirements file beside it, and a
    // copy of the config one newline longer, which loads to the same config — must not match.
    const longer = join(dir, 'config-longer.json');
    writeFileSync(longer, `${readFileSync(join(dir, 'config.json'), 'utf8')}\n`);
    const plantedOther = namesFile(relRecord, 'config.json', reqsPath);
    const plantedLonger = namesFile(relRecord, 'config.json', longer);
    say(
      'BU210_BUILD_RECORDS_THE_CONFIG_IT_READ_AS_TYPED_WITH_THE_SHA256_OF_ITS_BYTES_AND_ANOTHER_FILE_S_DIGEST_DOES_NOT_MATCH',
      byRel.status === 0 &&
        namesFile(relRecord, 'config.json', join(dir, 'config.json')) &&
        Object.keys(relRecord ?? {}).join(',') === 'path,sha256' &&
        keysOf(relOut).slice(-2).join(',') === 'config,PASS' &&
        !plantedOther &&
        !plantedLonger,
      `--config config.json typed relative to the run's directory: exit ${byRel.status}; check.json config ${showConfig(relRecord)} (the file's sha256 ${configSha.slice(0, 16)}), keys ending [${keysOf(relOut).slice(-2).join(', ')}]; planted, the record held to reqs.json's bytes: ${plantedOther ? 'MATCHES' : 'refused'}, to a copy one newline longer: ${plantedLonger ? 'MATCHES' : 'refused'}`,
      "issue #607's bar: a consumer ties a build to its config by hash rather than by where the files sit, so the record is the argument as typed — a relative path stays relative, so the bytes do not move with the directory — and the digest of the bytes read, which a file of other bytes, even one that loads to the same config, does not match",
    );

    const flagConfig = configRecordOf(flagOut);
    const declaringConfig = configRecordOf(configOut);
    say(
      'BU211_BESIDE_A_REQUIREMENTS_RECORD_THE_CONFIG_RECORD_COMES_FIRST_AND_EACH_BUILD_NAMES_ITS_OWN_CONFIG',
      namesFile(flagConfig, join(dir, 'config.json'), join(dir, 'config.json')) &&
        namesFile(declaringConfig, join(dir, 'config-reqs.json'), join(dir, 'config-reqs.json')) &&
        keysOf(flagOut).slice(-3).join(',') === 'config,requirements,PASS' &&
        keysOf(configOut).slice(-3).join(',') === 'config,requirements,PASS' &&
        JSON.stringify(recordOf(flagOut)) === JSON.stringify({ path: '../../reqs.json', sha256: reqsSha, keys: ['spec', 'fps', 'requirements'] }),
      `BU178's flag build: config ${showConfig(flagConfig)}, keys ending [${keysOf(flagOut).slice(-3).join(', ')}], requirements.file ${showRecord(recordOf(flagOut))}; its rebuild from config-reqs.json: config ${showConfig(declaringConfig)}, keys ending [${keysOf(configOut).slice(-3).join(', ')}]`,
      'issue #607: the record sits just before #556\'s requirements block, and #556\'s record keeps its path, digest and keys; two builds from two config files are tied each to its own (an absolute --config is recorded absolute, as typed), so BU178 sets this one record aside and compares every other byte',
    );

    const aloneOut = join(dir, 'config-check-alone');
    const alone = runIn(['check', '--rig', join(relOut, 'rig'), '--parts', relOut, '--out', aloneOut]);
    const aloneText = existsSync(join(aloneOut, 'check.json')) ? readFileSync(join(aloneOut, 'check.json')) : Buffer.from('');
    const aloneFig = readJsonFile(join(aloneOut, 'check.json'));
    // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside here while both reports' build.model_sha256 are held to their model files.
    const { [COINCIDE_LINE]: _buildSupport, build: _buildModel, ...buildLegacy } = readJsonFile(join(relOut, 'check', 'check.json')) ?? {};
    const { [COINCIDE_LINE]: _aloneSupport, build: _aloneModel, ...aloneLegacy } = aloneFig ?? {};
    const aloneBuildMatches =
      checkBuildMatchesModel(join(relOut, 'check', 'check.json'), join(relOut, 'check', 'build', 'skeleton.model.json')) &&
      checkBuildMatchesModel(join(aloneOut, 'check.json'), join(aloneOut, 'build', 'skeleton.model.json'));
    const sameAsBuild = aloneText.length > 0 && aloneBuildMatches && withoutConfigRecord(Buffer.from(JSON.stringify(buildLegacy)), join('check', 'check.json')).equals(Buffer.from(JSON.stringify(aloneLegacy, null, 1)));
    say(
      'BU212_CHECK_ALONE_READS_NO_CONFIG_AND_WRITES_NO_CONFIG_RECORD_AND_OTHERWISE_THE_BUILD_S_CHECK_JSON',
      alone.status === 0 && aloneFig !== null && !('config' in aloneFig) && sameAsBuild,
      `check --rig <build>/rig --parts <build>: exit ${alone.status}; config ${aloneFig !== null && 'config' in aloneFig ? 'WRITTEN' : 'absent'}; against the build's check.json without its config record: ${sameAsBuild ? 'identical' : 'DIFFERS'}`,
      'issue #607: check takes no --config, so it has none to record, as #556 records a requirements file only where one was read; the build adds the one key and moves nothing else in the file',
    );

    // Issue #95: build --idle-keys, on a two-bone ik over two keyed chain links. By hand, in rig px (y down):
    // the skirt chain starts at the top centre of the bottomwear box, (55, 30), bends to (49, 38) and ends at
    // (55, 46) — two links of 10 (6-8-10 triangles), so its reach is 20. A mesh over the box is weighted to
    // both links and the idle keys both, so under ctl each gets a control between the links. The scene target
    // `tgt` (under root) rests on the drawn tip, 16 from the chain's origin, inside the reach: the ik solves
    // the triangle as drawn (measured: the mirrored drawing, bent to (61, 38), fails the seam, because the solver
    // bends the other way), so the setup pose is the painting. The idle sways `tgt` along x as a sine of
    // amplitude 2 and period 1 s, so the tip it carries travels and TIP_OVER_ROOT has motion to read; at
    // 12 fps frame 3 is t = 0.25 s, sin = 1, so tgt's world x spans exactly 4 over the frames, and it stays
    // within sqrt(2^2 + 16^2) = 16.12 < 20 of the origin.
    const ikX = skirtBox.x + skirtBox.w / 2;
    const ikCfg = (constraints: boolean): Record<string, unknown> => {
      const c = assembleConfig();
      c.bones = [
        { name: 'anchor', parent: 'root', at: [0, 0] },
        { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y] },
        { chain: 'skirt', parent: 'root', points: [[ikX, skirtBox.y], [ikX - 6, skirtBox.y + 8]], tip: [ikX, skirtBox.y + 16] },
        { name: 'tgt', parent: 'root', at: [ikX, skirtBox.y + 16] },
      ];
      const regions = { ...(moving.regions as Record<string, string>) };
      delete regions.bottomwear;
      c.regions = regions;
      c.meshes = { bottomwear: { grid: 4, r: 8, segments: ['skirt'] } };
      c.motion = {
        duration: 1,
        tracks: [
          { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
          { chain: 'skirt', amps: [2, 2], period: 1, phase: 0, lag: 0.1 },
          { bone: 'tgt', prop: 'translatex', amp: 2, period: 1, phase: 0 },
        ],
      };
      if (constraints) c.constraints = [{ name: 'reach', type: 'ik', bones: ['skirt0', 'skirt1'], target: 'tgt' }];
      return c;
    };
    writeFileSync(join(dir, 'ik.json'), `${JSON.stringify(ikCfg(true), null, 2)}\n`);
    writeFileSync(join(dir, 'ik-free.json'), `${JSON.stringify(ikCfg(false), null, 2)}\n`);

    const ikCtlOut = join(dir, 'ik-ctl');
    const ikCtl = runBuildCli(buildArgs(dir, ikCtlOut, 'ik.json'));
    const ikFail = ikCtl.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'BU21_BUILD_REFUSES_A_TWO_BONE_IK_OVER_KEYED_LINKS_UNDER_THE_DEFAULT_NAMING_BUILD_IDLE_KEYS_DIRECT',
      ikCtl.status === 1 &&
        ikFail.length === 1 &&
        ikFail[0].startsWith('[rig]   FAIL  RIG_RIGC_GREEN: ') &&
        ikFail[0].includes('ik constraint "reach": "skirt1" is not a child of "skirt0" ("skirt1_ctl" stands between)') &&
        ikFail[0].includes('run `build --idle-keys direct`, which keys "skirt1" in place') &&
        !ikFail[0].includes('`rig --idle-keys') &&
        ikCtl.out.includes('build: stopped at rig; no later stage ran') &&
        !existsSync(join(ikCtlOut, 'rig', 'rig.json')),
      `no --idle-keys -> exit ${ikCtl.status}, ${ikFail.length} FAIL line(s): …${ikFail[0]?.slice(ikFail[0].indexOf('ik constraint'), ikFail[0].indexOf('ik constraint') + 100) ?? ''}… …${ikFail[0]?.slice(ikFail[0].indexOf('run `'), ikFail[0].indexOf('run `') + 60) ?? ''}…; rig.json written: ${existsSync(join(ikCtlOut, 'rig', 'rig.json'))}`,
      'issue #95: the refusal that sent the author to the three-stage path names the flag on the command they ran; the default still refuses, because choosing direct for a config that carries an ik would be a silent switch of what the idle keys ride on — from rig-c 2.15.0 the refusal is rigc\'s, and the line adds the flag (issue #103)',
    );

    const ikOut = join(dir, 'ik-direct');
    const ik = runBuildCli([...buildArgs(dir, ikOut, 'ik.json'), '--idle-keys', 'direct']);
    const ikRig = existsSync(join(ikOut, 'rig', 'rig.json')) ? (JSON.parse(readFileSync(join(ikOut, 'rig', 'rig.json'), 'utf8')) as RigSpec) : null;
    const ikCheck = readJsonFile(join(ikOut, 'check', 'check.json'));
    const ikGeo = join(ikOut, 'check', 'idle_frames', 'idle', GEOMETRY_FILE);
    const ikFrames = existsSync(ikGeo) ? (JSON.parse(readFileSync(ikGeo, 'utf8')) as { frames: Array<{ bones: GeometryBone[] }> }).frames.map((fr) => new Map(fr.bones.map((b) => [b.name, b]))) : null;
    const len1 = ikRig?.bones.find((b) => b.name === 'skirt1')?.length ?? 0;
    const tipOn = ikFrames === null ? null : tipGap(ikFrames, 'skirt1', len1, 'tgt');
    const originOff = ikFrames === null ? null : tipGap(ikFrames, 'skirt1', 0, 'tgt');
    const tgtXs = ikFrames === null ? [] : ikFrames.map((fr) => (fr.get('tgt') as GeometryBone).worldX);
    const tgtSpan = tgtXs.length === 0 ? null : Math.max(...tgtXs) - Math.min(...tgtXs);
    const header = ik.out.split('\n')[0] ?? '';
    say(
      'BU22_BUILD_IDLE_KEYS_DIRECT_BUILDS_THE_IK_GREEN_AND_THE_RENDERED_TIP_STAYS_ON_THE_SWAYING_TARGET',
      ik.status === 0 &&
        ikCheck?.PASS === true &&
        header.endsWith(', page edges free, pack shape polygon, idle keys direct') &&
        ik.out.includes('[rig]   idle keys direct: 2 mesh-driving bone(s) keyed in place, invariants.idleDrivesMeshes declared') &&
        JSON.stringify(ikRig?.constraints) === JSON.stringify([{ name: 'reach', type: 'ik', bones: ['skirt0', 'skirt1'], target: 'tgt' }]) &&
        len1 === 10 &&
        ikFrames !== null && ikFrames.length === IDLE_FPS + 1 &&
        tipOn !== null && tipOn <= POSE_BAR &&
        originOff !== null && Math.abs(originOff - 10) <= POSE_BAR &&
        tgtSpan !== null && Math.abs(tgtSpan - 4) <= POSE_BAR,
      `--idle-keys direct -> exit ${ik.status}, check.json PASS ${String(ikCheck?.PASS)}; first line ends "${header.slice(header.indexOf(', page edges'))}"; skirt1 length ${len1} (by hand 10); ${ikFrames === null ? 'no geometry.json' : `${ikFrames.length} idle frame(s) (by hand 1 s x ${IDLE_FPS} + 1)`}; largest |tip(skirt1) - tgt| ${tipOn === null ? 'not measured' : tipOn.toExponential(3)} (bar ${POSE_BAR}); planted, skirt1's origin read as the tip: ${originOff?.toFixed(6) ?? 'not measured'} (by hand 10, the link's length); tgt world x spans ${tgtSpan?.toFixed(6) ?? 'not measured'} (by hand 4)${ik.status === 0 ? '' : `; ${ik.out.split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ')}`}`,
      'issue #95, the row the card exists for: one process builds what took rig --idle-keys direct and check before; the tip is read from the geometry check wrote, as RG57 reads it, and the plant reads the same frames at a point the ik does not hold to the target, so the bar is seen to discriminate',
    );

    const contact = { name: 'TIP_ON_TARGET', kind: 'contact', animation: 'idle', bone: 'skirt1', point: 'tip', target: { bone: 'tgt', point: 'origin' }, within_px: 0.001 };
    const inOut = join(dir, 'ik-req-in');
    const farOut = join(dir, 'ik-req-far');
    const inReq = runBuildCli([...buildArgs(dir, inOut, 'ik.json'), '--idle-keys', 'direct', '--requirements', reqFile('ik-in', { requirements: [contact] })]);
    const farReq = runBuildCli([...buildArgs(dir, farOut, 'ik.json'), '--idle-keys', 'direct', '--requirements', reqFile('ik-far', { targets: [{ bone: 'tgt', animation: 'idle', at: [ikX, skirtBox.y + 24] }], requirements: [contact] })]);
    const lineOf = (o: string): Record<string, unknown> => (((readJsonFile(join(o, 'check', 'check.json'))?.requirements as { lines?: Record<string, Record<string, unknown>> } | undefined)?.lines?.TIP_ON_TARGET ?? {}) as Record<string, unknown>);
    const inLine = lineOf(inOut);
    const farLine = lineOf(farOut);
    say(
      'BU23_BUILD_IDLE_KEYS_DIRECT_HOLDS_A_DECLARED_CONTACT_ON_THE_TARGET_AND_FAILS_IT_BY_THE_HAND_DISTANCE_OUT_OF_REACH',
      inReq.status === 0 &&
        inLine.status === 'PASS' && Number(inLine.largest_px) <= 0.001 &&
        farReq.status === 1 &&
        farLine.status === 'FAIL' && Math.abs(Number(farLine.largest_px) - 4) <= 1e-4 &&
        farReq.out.includes('[check]   FAIL  CHECK_REQUIREMENT_MET: requirement "TIP_ON_TARGET" (contact, animation "idle")') &&
        farReq.out.includes('build: stopped at check;'),
      `contact tip(skirt1) on tgt within 0.001 px: exit ${inReq.status}, ${String(inLine.status)}, largest ${String(inLine.largest_px)} px; tgt placed at (${ikX}, ${skirtBox.y + 24}) by the requirements file: exit ${farReq.status}, ${String(farLine.status)}, largest ${String(farLine.largest_px)} px (by hand 24 from the origin less the reach 20 = 4)`,
      'issue #95 with #93 on main: the scene\'s own bar holds the ik in one build, and the target moved past the reach — the ik straightens toward it, so the tip falls short by exactly the distance less the two links — fails it by that hand-computed figure',
    );

    // Without the flag, with the default and with direct, on the ik-free twin (both links keyed and weighted,
    // so ctl gives each a control): the first two must be the same build, byte for byte and line for line.
    const twin = (flag: string[], name: string): { out: string; lines: string[]; status: number } => {
      const o = join(dir, name);
      const r = runBuildCli([...buildArgs(dir, o, 'ik-free.json'), ...flag]);
      return { out: o, status: r.status, lines: r.out.split(o).join('<out>').split('\n') };
    };
    const bare = twin([], 'twin-bare');
    const ctl = twin(['--idle-keys', 'ctl'], 'twin-ctl');
    const dir2 = twin(['--idle-keys', 'direct'], 'twin-direct');
    const files = treeDiff(bare.out, ctl.out);
    const plantFiles = treeDiff(bare.out, dir2.out);
    const sameLines = bare.lines.join('\n') === ctl.lines.join('\n');
    const plantLines = bare.lines.filter((l, i) => l !== dir2.lines[i]).length;
    say(
      'BU24_NO_IDLE_KEYS_AND_IDLE_KEYS_CTL_WRITE_AND_PRINT_THE_SAME_BUILD_AND_DIRECT_DOES_NOT',
      files.length === 0 && sameLines && !bare.lines[0].includes('idle keys') &&
        plantFiles.some((d) => d.startsWith(join('rig', 'rig.json'))) && plantLines > 0 && dir2.lines[0].endsWith(', idle keys direct'),
      `no flag (exit ${bare.status}) against --idle-keys ctl (exit ${ctl.status}): ${files.length === 0 ? `${treeProductFiles(bare.out).length} file(s) byte-identical` : files.slice(0, 3).join('; ')}, ${bare.lines.length} printed line(s) ${sameLines ? 'identical' : 'DIFFER'} (--out written as <out>); planted, --idle-keys direct (exit ${dir2.status}): ${plantFiles.length} file(s) differ (${plantFiles.slice(0, 2).join('; ')}), ${plantLines} line(s) differ`,
      'issue #95, ruling 2: the flag is new, so where it is not used, or names the default, the build is the one main writes — the first line names the value only when it is not the default — and the plant shows the comparison sees the value when it moves',
    );
    say('BU1623_DEFAULT_BUILD_AND_ITS_CHECK_PRESERVE_PRODUCT_BYTES_WITHOUT_CLIP_STRETCH',
      bare.status === 0 && ctl.status === 0 && files.length === 0 &&
        !bare.lines.some(line => line.includes('CHECK_CLIP_STRETCH') || line.includes('Side clips have not been measured')) &&
        !treeProductFiles(bare.out).some(file => file.includes('clip-stretch')),
      `stock exit ${bare.status}; ${treeProductFiles(bare.out).length} files against the explicit default; ${files.length} differences`,
      'issue #1623: the ordinary build and its stock check stay on the existing default route. BU24 plants an output change the byte comparison must detect');
    const bareSliderReport = readJsonFile(join(bare.out, 'check', 'check.json'));
    const bareCheckBytes = readFileSync(join(bare.out, 'check', 'check.json'), 'utf8');
    say('BU1627_NO_SLIDER_BUILD_AND_ITS_STOCK_CHECK_KEEP_THE_DEFAULT_PRODUCT_BYTES',
      bare.status === 0 && ctl.status === 0 && files.length === 0 && sameLines && bareSliderReport?.PASS === true &&
        !Object.hasOwn(bareSliderReport, 'slider_stretch') &&
        !bare.lines.some(line => line.includes('CHECK_SLIDER_STRETCH') || line.includes('Slider dial ranges')) && plantFiles.length > 0,
      `default build exits ${bare.status}/${ctl.status}, ${files.length} product differences, identical logs ${sameLines}; direct plant ${plantFiles.length} differences`,
      'issue #1627: the existing default build comparison holds both the rig and its stock check to matching bytes, with no empty slider report or notice');
    say('BU1632_NO_SLIDER_BUILD_OMITS_PEAK_FACTS_AND_KEEPS_PRODUCT_BYTES',
      bare.status === 0 && ctl.status === 0 && files.length === 0 && sameLines && plantFiles.length > 0 &&
        !['slider_stretch', 'last_passing_dial', 'area_share', 'on_hull', 'last passing dial'].some(token =>
          bareCheckBytes.includes(token) || bare.lines.some(line => line.includes(token))),
      `no-slider build exits ${bare.status}/${ctl.status}, ${files.length} product differences, identical logs ${sameLines}; direct plant ${plantFiles.length} differences`,
      'issue #1632: a build with no slider binding keeps every emitted file and log line byte-identical and writes none of the slider peak facts');

    // Issue #224's follow-up: --lead-in encodes the loop from the last of n + 1 idle periods. On this fixture, which
    // has no physics, every period is the first, so the wrap reads 0 and the loop holds as many frames as the plain
    // one (BU01's, whose duplicated last frame is dropped). Not byte for byte: a later period's key times are the
    // first's plus the duration in float, which moved single pixels by 1 level where measured (demo with its
    // constraints removed, period 2 against period 1). The plants are the refusals: an idle track that does not end
    // at the duration, the flag without --loop, and a count of 0.
    const leadOut = join(dir, 'lead-in');
    const lead = runBuildCli([...buildArgs(dir, leadOut), '--loop', '--lead-in', '1']);
    const leadLine = lead.out.split('\n').find((l) => l.includes('lead-in: 1 period(s)')) ?? '';
    const encoded = (text: string): string => /(\d+) frame\(s\) encoded/.exec(text)?.[1] ?? 'none';
    const sameLoop = existsSync(join(leadOut, 'idle.png')) && encoded(lead.out) === encoded(green.out) && encoded(green.out) !== 'none';
    const leadIdle = { animations: { idle: { duration: 1, loop: true, tracks: [{ bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0], curve: [0.25, 0, 0.75, 2] }, { t: 0.5, v: [2] }, { t: 1, v: [0] }] }] } } };
    const repeated = repeatIdle(leadIdle, 1).animations as Record<string, { duration: number; tracks: Array<{ keys: Array<{ t: number; curve?: number[] }> }> }>;
    const lk = repeated[LEAD_IN_ANIMATION].tracks[0].keys;
    const repeatOk = repeated[LEAD_IN_ANIMATION].duration === 2 && lk.map((k) => k.t).join(',') === '0,0.5,1,1.5,2' && JSON.stringify(lk[2].curve) === '[1.25,0,1.75,2]';
    const shortIdle = { animations: { idle: { duration: 1, tracks: [{ bone: 'b', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }] }] } } };
    const shortErr = refusals(() => repeatIdle(shortIdle, 1));
    const noLoop = runBuildCli([...buildArgs(dir, join(dir, 'lead-no-loop')), '--lead-in', '1']);
    const zero = runBuildCli([...buildArgs(dir, join(dir, 'lead-zero')), '--loop', '--lead-in', '0']);
    say(
      'BU25_BUILD_LOOP_LEAD_IN_KEEPS_THE_LAST_PERIOD_AND_A_PERIODIC_IDLE_LOOPS_AS_WITHOUT_IT',
      lead.status === 0 && /kept \(\d+ frame\(s\), the last period\); f\d+, one period after f\d+, differs from it by max \|d\| 0, 0 px over 40/.test(leadLine) && sameLoop && repeatOk &&
        shortErr !== null && shortErr.problems.some((p) => p.code === 'LOOP_LEAD_IN_IDLE') && noLoop.status === 2 && zero.status === 2,
      `--lead-in 1 exit ${lead.status}: ${leadLine.trim() || 'no lead-in line'}; ${encoded(lead.out)} frame(s) encoded against the plain --loop build's ${encoded(green.out)}; repeatIdle keys ${lk.map((k) => k.t).join(',')}, the second copy's curve ${JSON.stringify(lk[2].curve)}; planted: a track ending at 0.5 of 1 -> ${shortErr === null ? 'accepted' : shortErr.problems.map((p) => p.code).join(', ')}; --lead-in without --loop exit ${noLoop.status}; --lead-in 0 exit ${zero.status}`,
      "issue #224's follow-up: rigc's render resets physics at frame 0, so a rig with physics does not end its idle where it starts; the lead-in plays the idle on and keeps the last period. On an idle with nothing to settle the last period is the first, so the flag must change nothing there, and an idle the repeat would have to invent a value for is refused by name",
    );

    // Empty tracks isolate the clock from the key endpoint checks.
    const clock = (duration: number, periods: number) => repeatIdle({ animations: { idle: { duration, tracks: [] } } }, periods);
    const twice = clock(1, 1).animations as Record<string, { duration: number }>;
    const badDurations = [NaN, Infinity, -Infinity, 0, -1, Number.MAX_VALUE];
    const badCounts = [NaN, Infinity, -Infinity, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1];
    const rejectedClock = (duration: number, periods: number, object: string): boolean =>
      refusals(() => clock(duration, periods))?.problems.some(p => p.code === 'LOOP_LEAD_IN_IDLE' && p.object === object) === true;
    const missedDurations = badDurations.filter(d => !rejectedClock(d, 1, 'motion.json animations.idle.duration'));
    const missedCounts = badCounts.filter(n => !rejectedClock(1, n, '--lead-in'));
    say(
      'BU1774_LEAD_IN_REQUIRES_A_FINITE_REPEATED_DURATION',
      twice[LEAD_IN_ANIMATION].duration === 2 && missedDurations.length === 0 && missedCounts.length === 0,
      `two copies of 1 s give ${twice[LEAD_IN_ANIMATION].duration} s, missed durations [${missedDurations}], missed counts [${missedCounts}]`,
      'a nonfinite repeated duration serializes as null in motion.json, and an unrepresentable count cannot index each copy',
    );

    // Issue #1699 controls:
    // 1. Non-lead-in builds omit loop-seam/ and stay byte-identical; planted unsolicited loop-seam/ or byte drift fails.
    const plainLoopAgainOut = join(dir, 'out-plain-loop-again');
    const plainLoopAgain = runBuildCli([...buildArgs(dir, plainLoopAgainOut), '--loop']);
    const nonLeadDiff = treeDiff(out, plainLoopAgainOut);
    const nonLeadClean =
      noLeadInBuildSeamFault('out', out) === null &&
      noLeadInBuildSeamFault('wideOut', wideOut) === null &&
      noLeadInBuildSeamFault('plainLoopAgain', plainLoopAgainOut) === null;
    const plantedLeakDir = join(dir, 'out-planted-leak');
    cpSync(plainLoopAgainOut, plantedLeakDir, { recursive: true });
    mkdirSync(join(plantedLeakDir, 'loop-seam'), { recursive: true });
    writeFileSync(join(plantedLeakDir, 'loop-seam', 'receipt.json'), '{}\n');
    const plantedLeakFault = noLeadInBuildSeamFault('plantedLeak', plantedLeakDir);
    const plantedLeakTreeDiff = treeDiff(out, plantedLeakDir);
    say(
      'BU1699A_NON_LEAD_IN_BUILDS_OMIT_LOOP_SEAM_AND_KEEP_OUTPUT_BYTES',
      plainLoopAgain.status === 0 &&
        nonLeadDiff.length === 0 &&
        nonLeadClean &&
        plantedLeakFault?.includes('wrote loop-seam/ without --lead-in') === true &&
        plantedLeakTreeDiff.some((d) => d.includes('loop-seam')),
      `plain --loop replay exit ${plainLoopAgain.status}, ${nonLeadDiff.length} product file difference(s), leak check clean=${nonLeadClean}; planted loop-seam/ -> ${plantedLeakFault ?? 'missed'} (treeDiff: ${plantedLeakTreeDiff.join(', ')})`,
      'issue #1699: builds without --lead-in write no loop-seam/ directory or build-run.json entry and preserve every product byte',
    );

    // 2. A lead-in build followed by a plain build into the same --out leaves no loop-seam/; planted uncleaned dir fails.
    const reuseOut = join(dir, 'lead-then-plain');
    cpSync(leadOut, reuseOut, { recursive: true });
    const hadLeadSeamBefore = existsSync(join(reuseOut, 'loop-seam', 'receipt.json'));
    const uncleanedFault = noLeadInBuildSeamFault('uncleaned', reuseOut);
    const plainOverLead = runBuildCli(buildArgs(dir, reuseOut));
    const expectedPlainTree = expectedTree.filter((f) => !f.startsWith('idle'));
    say(
      'BU1699B_PLAIN_REBUILD_INTO_SAME_OUT_CLEARS_STALE_LOOP_SEAM',
      hadLeadSeamBefore &&
        uncleanedFault !== null &&
        plainOverLead.status === 0 &&
        !existsSync(join(reuseOut, 'loop-seam')) &&
        noLeadInBuildSeamFault('rebuilt', reuseOut) === null &&
        entries(reuseOut).join(',') === expectedPlainTree.join(','),
      `before plain rebuild: receipt present=${hadLeadSeamBefore} (planted uncleaned check -> ${uncleanedFault ?? 'missed'}); after plain rebuild: exit ${plainOverLead.status}, entries=[${entries(reuseOut).join(', ')}]`,
      'issue #1699: loop-seam is in BUILD_OWNS, so a subsequent build without --lead-in into the same --out removes stale loop-seam/ files and omits them from build-run.json',
    );

    // 3. Closed lead-in receipt schema, copied-bytes fidelity against rigc render (with re-encode plant),
    //    decoded RGBA equality with measured rasters, alpha-dropped RGB metric, render_animation refusal, and logged-figure equality.
    const closedSeamProblems = loopSeamProblems(leadOut, lead.out);
    const closedReceipt = readJsonFile(join(leadOut, 'loop-seam', 'receipt.json')) as {
      first?: { source_frame?: string; index?: number; sha256?: string };
      wrap?: { source_frame?: string; index?: number; sha256?: string };
      max_channel_delta?: number;
      differing_pixels?: number;
      pixels_over?: unknown;
    } | null;
    const oracleFramesDir = leadInFrames(join(leadOut, 'rig'), join(dir, 'lead-in-oracle-scratch'), 1, reportRunner, {
      pageEdges: 'free',
      packShape: 'polygon',
    });
    const oracleSet = readFrameSet(oracleFramesDir);
    const oracleFirstName = closedReceipt?.first?.source_frame ?? '';
    const oracleWrapName = closedReceipt?.wrap?.source_frame ?? '';
    const oracleFirstIdx = closedReceipt?.first?.index ?? -1;
    const oracleWrapIdx = closedReceipt?.wrap?.index ?? -1;
    const oracleFirstSha = createHash('sha256').update(readFileSync(join(oracleSet.dir, oracleFirstName))).digest('hex');
    const oracleWrapSha = createHash('sha256').update(readFileSync(join(oracleSet.dir, oracleWrapName))).digest('hex');
    const decFirst = readPng(join(leadOut, 'loop-seam', 'first.png'));
    const decWrap = readPng(join(leadOut, 'loop-seam', 'wrap.png'));
    const measuredFirst = oracleSet.frames[oracleFirstIdx]?.image;
    const measuredWrap = oracleSet.frames[oracleWrapIdx]?.image;
    const sameRasterRgba = (a: Raster, b: Raster): boolean =>
      a.width === b.width && a.height === b.height && a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i]);
    const copiedHashesMatchRender =
      closedReceipt?.first?.sha256 === oracleFirstSha &&
      closedReceipt?.wrap?.sha256 === oracleWrapSha;
    const decodedRgbaMatchesMeasured =
      measuredFirst !== undefined &&
      measuredWrap !== undefined &&
      sameRasterRgba(decFirst, measuredFirst) &&
      sameRasterRgba(decWrap, measuredWrap);

    // Prove bytes are copied without re-encoding: inject an ancillary tEXt chunk into rigc render's lead-in frames.
    // Re-encoding via encodePngBytes strips tEXt while keeping RGBA identical.
    const withAncillaryText = (png: Buffer): Buffer => {
      const iendOffset = png.length - 12;
      const chunk = pngChunk('tEXt', new Uint8Array(Buffer.from('Comment\0rigc-render-bytes', 'latin1')));
      return Buffer.concat([png.subarray(0, iendOffset), Buffer.from(chunk), png.subarray(iendOffset)]);
    };
    const taggedRenderShas = new Map<string, string>();
    const taggedCheckRunner: RigcRunner = (args) => {
      const res = reportRunner(args);
      const outIdx = args.indexOf('--out');
      if (res.status === 0 && args[0] === 'render' && args.includes(LEAD_IN_ANIMATION) && outIdx >= 0) {
        const setDir = join(args[outIdx + 1], LEAD_IN_ANIMATION);
        if (existsSync(setDir)) {
          for (const f of readdirSync(setDir).filter((n) => /^f\d+\.png$/.test(n))) {
            const tagged = withAncillaryText(readFileSync(join(setDir, f)));
            writeFileSync(join(setDir, f), tagged);
            taggedRenderShas.set(f, createHash('sha256').update(tagged).digest('hex'));
          }
        }
      }
      return res;
    };
    const taggedOut = join(dir, 'lead-tagged-bytes');
    const taggedBuild = runBuildInProcess(
      {
        config: join(dir, 'config.json'),
        source: join(dir, 'painting.png'),
        full: join(dir, 'full'),
        head: join(dir, 'head'),
        out: taggedOut,
        loop: true,
        leadIn: 1,
        pageEdges: 'free',
        noExtremes: true,
      },
      { rig: reportRunner, check: taggedCheckRunner, checkBin: suiteRigc(), scratch: join(dir, 'tagged-scratch') },
      () => {},
    );
    const taggedProblems = loopSeamProblems(taggedOut);
    const taggedReceipt = readJsonFile(join(taggedOut, 'loop-seam', 'receipt.json')) as {
      first?: { source_frame?: string; sha256?: string };
      wrap?: { source_frame?: string; sha256?: string };
    } | null;
    const taggedDecFirst = readPng(join(taggedOut, 'loop-seam', 'first.png'));
    const taggedDecWrap = readPng(join(taggedOut, 'loop-seam', 'wrap.png'));
    const taggedCopiedExact =
      taggedBuild.stoppedAt === null &&
      taggedProblems.length === 0 &&
      taggedReceipt?.first?.sha256 !== undefined &&
      taggedReceipt.first.sha256 === taggedRenderShas.get(taggedReceipt.first.source_frame ?? '') &&
      taggedReceipt?.wrap?.sha256 !== undefined &&
      taggedReceipt.wrap.sha256 === taggedRenderShas.get(taggedReceipt.wrap.source_frame ?? '') &&
      measuredFirst !== undefined &&
      measuredWrap !== undefined &&
      sameRasterRgba(taggedDecFirst, measuredFirst) &&
      sameRasterRgba(taggedDecWrap, measuredWrap);
    const reencodedDir = join(dir, 'seam-plant-reencoded');
    cpSync(taggedOut, reencodedDir, { recursive: true });
    const reencodedWrapBytes = encodePngBytes(readPng(join(reencodedDir, 'loop-seam', 'wrap.png')));
    writeFileSync(join(reencodedDir, 'loop-seam', 'wrap.png'), reencodedWrapBytes);
    const reencodedWrapSha = createHash('sha256').update(reencodedWrapBytes).digest('hex');
    const reencodedSameRgba =
      measuredWrap !== undefined && sameRasterRgba(readPng(join(reencodedDir, 'loop-seam', 'wrap.png')), measuredWrap);
    const reencodedProblems = loopSeamProblems(reencodedDir);

    // Refusal when frames.json omits or changes sets[0].animation (no guessed fallback for render_animation).
    const mutateSetAnim = (label: string, edit: (s: Record<string, unknown>) => void): PartsError | null => {
      const copyFrames = join(dir, `lead-anim-${label}`);
      cpSync(oracleFramesDir, copyFrames, { recursive: true });
      const fjPath = join(copyFrames, 'frames.json');
      const fj = JSON.parse(readFileSync(fjPath, 'utf8')) as { sets: Array<Record<string, unknown>> };
      edit(fj.sets[0]);
      writeFileSync(fjPath, `${JSON.stringify(fj, null, 2)}\n`);
      return refusals(() => loopStage(copyFrames, join(dir, `bad-anim-${label}.png`), 'apng', () => {}, { periods: 1 }));
    };
    const absentAnimErr = mutateSetAnim('absent', (s) => { delete s.animation; });
    const wrongAnimErr = mutateSetAnim('wrong', (s) => { s.animation = 'idle'; });
    const animRefusalsOk =
      absentAnimErr?.problems.some((p) => p.code === 'LOOP_LEAD_IN_IDLE' && p.detail.includes('is null; "idle_lead_in" is required')) === true &&
      wrongAnimErr?.problems.some((p) => p.code === 'LOOP_LEAD_IN_IDLE' && p.detail.includes('is "idle"; "idle_lead_in" is required')) === true;

    const alphaA = newRaster(2, 2);
    const alphaB = newRaster(2, 2);
    for (let i = 0; i < alphaA.data.length; i += 4) {
      alphaA.data.set([40, 90, 140, 255], i);
      alphaB.data.set([40, 90, 140, 0], i);
    }
    const alphaOnlyReadsZero = maxRgbDiff(alphaA, alphaB).max === 0 && rgbPixelsOver(alphaA, alphaB, 0) === 0 && rgbPixelsOver(alphaA, alphaB, 40) === 0;

    const tamperCopy = (name: string, mutate: (copyDir: string) => void): string[] => {
      const copyDir = join(dir, `seam-plant-${name}`);
      cpSync(leadOut, copyDir, { recursive: true });
      mutate(copyDir);
      return loopSeamProblems(copyDir, lead.out);
    };
    const tamperedPngProblems = tamperCopy('png', (copyDir) => {
      const p = join(copyDir, 'loop-seam', 'wrap.png');
      const b = Buffer.from(readFileSync(p));
      b[b.length - 5] ^= 0xff;
      writeFileSync(p, b);
    });
    const extraFileProblems = tamperCopy('extra', (copyDir) => {
      writeFileSync(join(copyDir, 'loop-seam', 'extra.txt'), 'x');
    });
    const keyOrderProblems = tamperCopy('key-order', (copyDir) => {
      const p = join(copyDir, 'loop-seam', 'receipt.json');
      const doc = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
      doc.pixels_over = { count: 0, delta: 40 };
      writeFileSync(p, rigJsonText(doc));
    });
    const figureTamperProblems = tamperCopy('figure', (copyDir) => {
      const p = join(copyDir, 'loop-seam', 'receipt.json');
      const doc = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
      doc.max_channel_delta = 5;
      writeFileSync(p, rigJsonText(doc));
    });
    const logMismatchProblems = loopSeamProblems(
      leadOut,
      lead.out.replace('max |d| 0, 0 px over 40', 'max |d| 2, 1 px over 40'),
    );
    say(
      'BU1699C_LOOP_SEAM_RECEIPT_BINDS_PNG_DIGESTS_SCHEMA_ALPHA_DROP_AND_LOGGED_FIGURES',
      closedSeamProblems.length === 0 &&
        closedReceipt?.max_channel_delta === 0 &&
        closedReceipt?.differing_pixels === 0 &&
        JSON.stringify(closedReceipt?.pixels_over) === '{"delta":40,"count":0}' &&
        copiedHashesMatchRender &&
        decodedRgbaMatchesMeasured &&
        taggedCopiedExact &&
        reencodedSameRgba &&
        reencodedWrapSha !== taggedReceipt?.wrap?.sha256 &&
        reencodedProblems.some((p) => p.includes('wrap.sha256')) &&
        animRefusalsOk &&
        alphaOnlyReadsZero &&
        tamperedPngProblems.some((p) => p.includes('wrap.sha256')) &&
        extraFileProblems.some((p) => p.includes('expected [first.png, receipt.json, wrap.png]')) &&
        keyOrderProblems.some((p) => p.includes('pixels_over keys')) &&
        figureTamperProblems.some((p) => p.includes('max_channel_delta')) &&
        logMismatchProblems.some((p) => p.includes('logged figures mismatch')),
      `closed problems=${JSON.stringify(closedSeamProblems)}, copiedMatchRender=${copiedHashesMatchRender}, rgbaMatch=${decodedRgbaMatchesMeasured}, taggedExact=${taggedCopiedExact}, animRefusals=${animRefusalsOk}, alphaZero=${alphaOnlyReadsZero}; planted: re-encoded wrap (sameRGBA=${reencodedSameRgba}) -> ${reencodedProblems[0] ?? 'missed'}; byte flip -> ${tamperedPngProblems[0] ?? 'missed'}; extra -> ${extraFileProblems[0] ?? 'missed'}; key swap -> ${keyOrderProblems[0] ?? 'missed'}; figure -> ${figureTamperProblems[0] ?? 'missed'}; log -> ${logMismatchProblems[0] ?? 'missed'}`,
      'issue #1699: first.png and wrap.png copy rigc render bytes without re-encoding (matching rendered frame sha256 and decoded RGBA), render_animation refuses missing/mismatched sets, and tampered or re-encoded PNGs fail',
    );

    // 4. An open physics-on seam is recorded with exit 0, and a refused lead-in rebuild leaves no loop-seam/.
    const openPhysCfg = JSON.parse(JSON.stringify(hang)) as Record<string, unknown>;
    openPhysCfg.constraints = [
      {
        type: 'physics',
        name: 'skirt_physics',
        bone: 'skirt0',
        rotate: 1,
        inertia: 1,
        strength: 20,
        damping: 0.98,
        mass: 1,
        wind: 2,
        gravity: 0,
        mix: 1,
      },
    ];
    writeFileSync(join(dir, 'hang-open-physics.json'), `${JSON.stringify(openPhysCfg, null, 2)}\n`);
    const openSeamOut = join(dir, 'lead-open-physics');
    const openRun = runBuildCli([...buildArgs(dir, openSeamOut, 'hang-open-physics.json'), '--loop', '--lead-in', '1']);
    const openProblems = loopSeamProblems(openSeamOut, openRun.out);
    const openReceipt = readJsonFile(join(openSeamOut, 'loop-seam', 'receipt.json')) as {
      max_channel_delta?: number;
      differing_pixels?: number;
      pixels_over?: { delta?: number; count?: number };
      first?: { sha256?: string };
      wrap?: { sha256?: string };
    } | null;
    const openCheck = readJsonFile(join(openSeamOut, 'check', 'check.json')) as {
      PASS?: boolean;
      skipped?: { loop?: string };
    } | null;
    const openTamperDir = join(dir, 'lead-open-tampered');
    cpSync(openSeamOut, openTamperDir, { recursive: true });
    copyFileSync(join(openTamperDir, 'loop-seam', 'first.png'), join(openTamperDir, 'loop-seam', 'wrap.png'));
    const openOverwriteProblems = loopSeamProblems(openTamperDir, openRun.out);

    writeFileSync(
      join(dir, 'clash-lead-in.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            [LEAD_IN_ANIMATION]: {
              duration: 1,
              tracks: [{ bone: 'chest', property: 'translatey', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const clashCfg = JSON.parse(JSON.stringify(openPhysCfg)) as Record<string, unknown> & { motion: Record<string, unknown> };
    clashCfg.motion = { ...clashCfg.motion, animations_from: 'clash-lead-in.json' };
    writeFileSync(join(dir, 'hang-lead-clash.json'), `${JSON.stringify(clashCfg, null, 2)}\n`);
    const refusedLeadOut = join(dir, 'lead-refused-after-open');
    cpSync(openSeamOut, refusedLeadOut, { recursive: true });
    const refusedLead = runBuildCli([...buildArgs(dir, refusedLeadOut, 'hang-lead-clash.json'), '--loop', '--lead-in', '1']);
    say(
      'BU1699D_OPEN_PHYSICS_SEAM_RECORDS_WITH_EXIT_ZERO_AND_REFUSED_REBUILD_LEAVES_NONE',
      openRun.status === 0 &&
        openCheck?.PASS === true &&
        openCheck?.skipped?.loop === 'physics-on idle frames not measured; 1 physics constraint(s) omitted' &&
        openProblems.length === 0 &&
        typeof openReceipt?.max_channel_delta === 'number' &&
        openReceipt.max_channel_delta > 0 &&
        typeof openReceipt?.differing_pixels === 'number' &&
        openReceipt.differing_pixels > 0 &&
        openReceipt.first?.sha256 !== undefined &&
        openReceipt.first.sha256 !== openReceipt.wrap?.sha256 &&
        openOverwriteProblems.some((p) => p.includes('wrap.sha256')) &&
        refusedLead.status === 1 &&
        refusedLead.out.includes('LOOP_LEAD_IN_IDLE') &&
        !existsSync(join(refusedLeadOut, 'loop-seam')) &&
        noLeadInBuildSeamFault('refusedLead', refusedLeadOut) === null,
      `open physics exit ${openRun.status}, check PASS=${String(openCheck?.PASS)} (skipped.loop=${String(openCheck?.skipped?.loop)}), max_channel_delta=${String(openReceipt?.max_channel_delta)}, differing_pixels=${String(openReceipt?.differing_pixels)}, over40=${String(openReceipt?.pixels_over?.count)}, problems=${JSON.stringify(openProblems)}; planted wrap overwrite -> ${openOverwriteProblems[0] ?? 'missed'}; refused loop rebuild exit ${refusedLead.status}, loop-seam exists=${existsSync(join(refusedLeadOut, 'loop-seam'))}`,
      'issue #1699: an unsettled physics-on seam is recorded with exit 0 so downstream callers can judge settling from receipt.json + PNGs, while a refused loop stage leaves no loop-seam/ directory',
    );

    // BU167 — issue #359: a single-run build. The artist fixture's PSD as --full and no --head, its config holding no
    // head_box: assemble, rig and check green, the `one run:` line under [assemble]. The same file without its face
    // layer stops at [assemble] with ASSEMBLE_SINGLE_RUN_FACE and writes nothing.
    const artDir = join(dir, 'artist');
    writeArtistFixture(artDir);
    const single = runBuildCli(['build', '--config', join(artDir, 'config.json'), '--source', join(artDir, 'painting.png'), '--full', join(artDir, 'art.psd'), '--out', join(artDir, 'out')]);
    const facelessDir = join(dir, 'artist-faceless');
    writeArtistFixture(facelessDir, { drop: ['face'], config: { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.filter(([, , t]) => t !== 'face') }, regions: Object.fromEntries(ARTIST_PLAN.filter(([, , t]) => t !== 'face').map((p) => [p[0], p[0] === 'topwear' ? 'chest' : 'anchor'])) } });
    const faceless = runBuildCli(['build', '--config', join(facelessDir, 'config.json'), '--source', join(facelessDir, 'painting.png'), '--full', join(facelessDir, 'art.psd'), '--out', join(facelessDir, 'out')]);
    const facelessFail = faceless.out.split('\n').filter((l) => l.includes('FAIL  '));
    say(
      'BU167_A_SINGLE_RUN_BUILD_FROM_AN_ARTIST_PSD_IS_GREEN_AND_ONE_WITHOUT_ITS_FACE_STOPS_AT_ASSEMBLE',
      single.status === 0 &&
        single.out.includes('\n[assemble]   one run: ') &&
        single.out.includes('build: PASS') &&
        existsSync(join(artDir, 'out', 'check', 'build', 'skeleton.json')) &&
        faceless.status === 1 &&
        facelessFail.length === 1 &&
        facelessFail[0].startsWith(`[assemble]   FAIL  ASSEMBLE_SINGLE_RUN_FACE: the full run (${join(facelessDir, 'art.psd')}) — holds no layer "face"`) &&
        entries(join(facelessDir, 'out')).length === 0,
      `no --head: exit ${single.status}, ${single.out.split('\n').find((l) => l.startsWith('build: ')) ?? 'no build line'}; without the face: exit ${faceless.status}, ${facelessFail.map((l) => l.trim().slice(0, 140)).join(' | ')}, --out holds [${entries(join(facelessDir, 'out')).join(', ')}]`,
      'issue #359: the card\'s own test — an artist-style PSD with a separated face builds green as one run, and the refusal when the face is missing names the rule before anything is written',
    );
    const psdBuildRecord = readJsonFile(join(artDir, 'out', BUILD_RUN_FILE));
    const psdInputs = psdBuildRecord?.inputs;
    const routeReportOut = join(artDir, 'route-report');
    const routeCheck = runBuildCli(['check-parts', '--parts', join(artDir, 'out'), '--out', routeReportOut]);
    const routeReport = readJsonFile(join(routeReportOut, 'parts-check.json'));
    say('BU1688_ARTIST_BUILD_REPORT_BINDS_LAYERED_ROUTE_FROM_BUILD_RUN',
      single.status === 0 && psdBuildRecord?.route === 'layered-file' &&
        Object.keys(psdBuildRecord).indexOf('route') === Object.keys(psdBuildRecord).indexOf('command') + 1 &&
        routeCheck.status === 0 && JSON.stringify(routeReport?.route) === '{"value":"layered-file","source":"build-run.json"}' &&
        Array.isArray(routeReport?.not_applicable) && routeReport.not_applicable.length === 4 &&
        !existsSync(join(facelessDir, 'out', BUILD_RUN_FILE)),
      `route ${JSON.stringify(routeReport?.route)}; report exit ${routeCheck.status}; faceless exit ${faceless.status}`,
      'The authored single-run worker sends the route to the build writer and check-parts binds that record. A refused single run leaves no declaration.');
    const expectedPsdInputs = ([['source', 'painting.png'], ['full', 'art.psd']] as const).map(([role, file]) => ({
      role, path: `../${file}`, sha256: createHash('sha256').update(readFileSync(join(artDir, file))).digest('hex'),
    }));
    say('BU1556F_SINGLE_RUN_BUILD_HASHES_THE_PSD_DIRECTLY_AND_OMITS_HEAD',
      single.status === 0 && JSON.stringify(psdInputs) === JSON.stringify(expectedPsdInputs),
      `build exit ${single.status}; recorded inputs ${JSON.stringify(psdInputs ?? null)}`,
      'issue #1556: the single-run build hashes the PSD file itself and emits only the two supplied input roles');

    // BU168 — issue #366: a portrait single-run build. The artist fixture's 75x128 PSD and painting, no --head: padded
    // to the 128 square under [assemble], green through rig and check, its parts.json carrying the pad. The same file
    // with the square file's 128x128 painting stops at [assemble] with ASSEMBLE_SINGLE_RUN_SOURCE and writes nothing.
    const portDir = join(dir, 'artist-portrait');
    writeArtistFixture(portDir, { portrait: true });
    const port = runBuildCli(['build', '--config', join(portDir, 'config.json'), '--source', join(portDir, 'painting.png'), '--full', join(portDir, 'art.psd'), '--out', join(portDir, 'out')]);
    const portParts = join(portDir, 'out', 'parts.json');
    const portPad = existsSync(portParts) ? JSON.stringify(readParts(portParts).single_run_pad) : 'no parts.json';
    const wrongSizeDir = join(dir, 'artist-portrait-square-painting');
    writeArtistFixture(wrongSizeDir, { portrait: true, painting: {} });
    const wrongSize = runBuildCli(['build', '--config', join(wrongSizeDir, 'config.json'), '--source', join(wrongSizeDir, 'painting.png'), '--full', join(wrongSizeDir, 'art.psd'), '--out', join(wrongSizeDir, 'out')]);
    const wrongSizeFail = wrongSize.out.split('\n').filter((l) => l.includes('FAIL  '));
    say(
      'BU168_A_PORTRAIT_SINGLE_RUN_BUILD_IS_PADDED_AND_GREEN_AND_ONE_WITH_ANOTHER_SIZE_OF_PAINTING_STOPS_AT_ASSEMBLE',
      port.status === 0 &&
        port.out.includes(`\n[assemble]   padded: ${join(portDir, 'art.psd')} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0)`) &&
        port.out.includes('build: PASS') &&
        existsSync(join(portDir, 'out', 'check', 'build', 'skeleton.json')) &&
        portPad === '{"file_size":[75,128],"side":128,"left":26,"top":0}' &&
        !single.out.includes('padded: ') &&
        wrongSize.status === 1 &&
        wrongSizeFail.length === 1 &&
        wrongSizeFail[0].startsWith('[assemble]   FAIL  ASSEMBLE_SINGLE_RUN_SOURCE: the painting (--source, 128x128) — is not the size of the full run\'s file') &&
        entries(join(wrongSizeDir, 'out')).length === 0,
      `portrait: exit ${port.status}, ${port.out.split('\n').find((l) => l.startsWith('build: ')) ?? 'no build line'}, padded line ${port.out.includes('[assemble]   padded: ') ? 'printed' : 'MISSING'}, parts.json single_run_pad ${portPad}; the square build prints ${single.out.includes('padded: ') ? 'A PADDED LINE' : 'no padded line'}; a 128x128 painting: exit ${wrongSize.status}, ${wrongSizeFail.map((l) => l.trim().slice(0, 140)).join(' | ')}, --out holds [${entries(join(wrongSizeDir, 'out')).join(', ')}]`,
      'issue #366: the card\'s own test — a portrait PSD builds green through the single-run path, and the one thing padding cannot reconcile, a painting of another size, is named before anything is written',
    );

    // BU169 — issue #454: alternate paintings cut and built as <set>_<part> attachment sets under the same bones, with
    // sets.json emitted beside rig.json; both subset sets (parts + hides in config.assemble.alternates) and full sets
    // (--alt on the CLI) are covered, while a build without alternates writes no sets.json, and a missing input or a
    // mismatched canvas size is refused at [assemble] with ASSEMBLE_ALT_INPUT_PRESENT or ASSEMBLE_ALT_CANVAS_SIZE.
    const altDir = join(dir, 'alt-sets');
    const altCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    (altCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'head_side',
        source: 'painting.png',
        full: 'full',
        head: 'head',
        parts: ['face'],
        hides: ['shoes'],
      },
    ];
    writeAssembleFixture(altDir, altCfg);
    const altOut = join(altDir, 'out');
    const altRun = runBuildCli([...buildArgs(altDir, altOut), '--alt',
      `body_side=${join(altDir, 'painting.png')}:${join(altDir, 'full')}:${join(altDir, 'head')}`,
      '--alt', `head_side=${join(dir, 'painting.png')}:${join(altDir, 'full', 'layers.json')}:${join(altDir, 'head')}`]);
    const altSetsPath = join(altOut, 'rig', 'sets.json');
    const altSets = existsSync(altSetsPath) ? readJsonFile(altSetsPath) : null;
    const altAtlas = existsSync(join(altOut, 'check', 'build', 'skeleton.atlas')) ? readFileSync(join(altOut, 'check', 'build', 'skeleton.atlas'), 'utf8') : '';
    const missingAlt = runBuildCli([...buildArgs(dir, join(dir, 'alt-missing')), '--alt', `side=${join(dir, 'no-such.png')}:${join(dir, 'full')}:${join(dir, 'head')}`]);
    const canvasAlt = runBuildCli([...buildArgs(dir, join(dir, 'alt-canvas')), '--alt', `side=${join(portDir, 'painting.png')}:${join(dir, 'full')}:${join(dir, 'head')}`]);
    say(
      'BU169_ALTERNATE_PAINTINGS_EMIT_SUBSET_AND_FULL_ATTACHMENT_SETS_AND_SETS_JSON_AND_REFUSE_MISSING_OR_MISMATCHED_INPUTS',
      altRun.status === 0 &&
        existsSync(join(altOut, 'parts', 'head_side_face.png')) &&
        !existsSync(join(altOut, 'parts', 'head_side_topwear.png')) &&
        existsSync(join(altOut, 'parts', 'body_side_topwear.png')) &&
        altSets !== null &&
        altSets.spec === 'rig-parts-sets/1' &&
        JSON.stringify(altSets.sets) === '{"head_side":{"slots":{"face":"head_side_face"},"hides":["shoes"]},"body_side":{"slots":{"hair_back":"body_side_hair_back","topwear":"body_side_topwear","bottomwear":"body_side_bottomwear","shoes":"body_side_shoes","face":"body_side_face"}}}' &&
        altAtlas.includes('\nhead_side_face\n') &&
        altAtlas.includes('\nbody_side_topwear\n') &&
        !existsSync(join(out, 'rig', 'sets.json')) &&
        missingAlt.status === 1 &&
        missingAlt.out.includes('FAIL  ASSEMBLE_ALT_INPUT_PRESENT:') &&
        entries(join(dir, 'alt-missing')).length === 0 &&
        canvasAlt.status === 1 &&
        canvasAlt.out.includes('FAIL  ASSEMBLE_ALT_CANVAS_SIZE:') &&
        entries(join(dir, 'alt-canvas')).length === 0,
      `alt build exit ${altRun.status}, sets.json ${JSON.stringify(altSets?.sets ?? null)}, plain build has sets.json: ${existsSync(join(out, 'rig', 'sets.json'))}; missing input exit ${missingAlt.status}; wrong canvas exit ${canvasAlt.status}`,
      'issue #454: a subset alternate set cuts only its declared parts and records its hides, a full alternate set cuts every plan slot, both pack into the single atlas and write sets.json, a build with no alternates is untouched, and missing inputs or mismatched canvas sizes fail before anything is written',
    );
    const altInputs = readJsonFile(join(altOut, BUILD_RUN_FILE))?.inputs;
    const altPaths = ['../painting.png', '../full/layers.json', '../head/layers.json', '../../painting.png', '../full/layers.json', '../head/layers.json'];
    const altRoles = ['source', 'full', 'head'];
    const expectedAltInputs = altPaths.map((path, i) => ({
      role: `alt[${Math.floor(i / altRoles.length)}].${altRoles[i % altRoles.length]}`,
      path, sha256: createHash('sha256').update(readFileSync(join(altOut, path))).digest('hex'),
    }));
    say('BU1556G_BUILD_CLI_RECORDS_REPEATED_ALT_TUPLES_IN_CLI_ORDER',
      altRun.status === 0 && Array.isArray(altInputs) && JSON.stringify(altInputs.slice(3)) === JSON.stringify(expectedAltInputs),
      `build exit ${altRun.status}; recorded alternate inputs ${Array.isArray(altInputs) ? JSON.stringify(altInputs.slice(3)) : 'absent'}`,
      'issue #1556: the CLI gives body_side first and head_side second, while assembly emits configured head_side first');

    // BU170 — issue #465: an alternate painted in a pose carries drawn rest angles (from drawn or skeleton) in
    // parts.json and sets.json, and its <set>_* region and mesh attachments are emitted in the bone-local frame of
    // poseRigBonesForDrawn(bones, drawn), so check --set / --all-sets passes CHECK_SEAM_WITHIN_BAR and an animation
    // posing the bones to drawn has 0 folds on the alternate mesh; a mutant that drops the compensation fails both
    // CHECK_SEAM_WITHIN_BAR and CHECK_ANIMATIONS_DO_NOT_FOLD.
    const posedDir = join(dir, 'alt-posed');
    const posedCfg = assembleConfig();
    posedCfg.bones = [
      { name: 'anchor', parent: 'root', at: [0, 0] },
      { name: 'chest', parent: 'root', at: [torsoTop.x + torsoTop.w / 2, torsoTop.y], tip: [torsoTop.x + torsoTop.w / 2, torsoTop.y + 10] },
      { chain: 'skirt', parent: 'root', points: [[skirtBox.x + skirtBox.w / 2, skirtBox.y], [skirtBox.x + skirtBox.w / 2, skirtBox.y + 12]], tip: [skirtBox.x + skirtBox.w / 2, skirtBox.y + skirtBox.h] },
    ];
    const posedRegs: Record<string, string> = { ...(posedCfg.regions as Record<string, string>), topwear: 'chest' };
    delete posedRegs.bottomwear;
    posedCfg.regions = posedRegs;
    posedCfg.meshes = {
      bottomwear: {
        grid: 6,
        r: 1,
        influences: { maxInfluences: 1 },
        segments: ['skirt'],
      },
    };
    posedCfg.motion = {
      duration: 1,
      tracks: [
        { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
        { chain: 'skirt', amps: [1, 2], period: 1, phase: 0, lag: 0.1 },
      ],
      animations_from: 'pose_set.json',
    };
    (posedCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'posed',
        source: 'painting.png',
        full: 'full',
        head: 'head',
        drawn: { skirt0: -90, skirt1: 80 },
      },
    ];
    writeAssembleFixture(posedDir, posedCfg);
    writeFileSync(
      join(posedDir, 'pose_set.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            pose_set: {
              duration: 1,
              tracks: [
                { slot: 'bottomwear', property: 'attachment', keys: [{ t: 0, v: 'posed_bottomwear' }, { t: 1, v: 'posed_bottomwear' }] },
                { bone: 'skirt1', property: 'rotate', keys: [{ t: 0, v: [170] }, { t: 1, v: [170] }] },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const posedOut = join(posedDir, 'out');
    const posedRun = runBuildCli([...buildArgs(posedDir, posedOut), '--all-sets']);
    const posedSets = existsSync(join(posedOut, 'rig', 'sets.json')) ? readJsonFile(join(posedOut, 'rig', 'sets.json')) : null;
    const posedSetDrawn = (posedSets?.sets as Record<string, Record<string, unknown>> | undefined)?.posed?.drawn;
    const badSetRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'bad-set'), '--set', 'no_such_set']);
    const posedCheck = readJsonFile(join(posedOut, 'check', 'check.json'));
    const posedRigPath = join(posedOut, 'rig', 'rig.json');
    const posedRigDoc = JSON.parse(readFileSync(posedRigPath, 'utf8')) as { skins: { default: Record<string, Record<string, unknown>> } };
    posedRigDoc.skins.default.bottomwear.posed_bottomwear = {
      ...(posedRigDoc.skins.default.bottomwear.bottomwear as Record<string, unknown>),
      image: 'posed_bottomwear.png',
    };
    writeFileSync(posedRigPath, `${JSON.stringify(posedRigDoc, null, 2)}\n`);
    const uncompRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'uncomp-check'), '--set', 'posed']);
    const uncompCheck = readJsonFile(join(posedDir, 'uncomp-check', 'check.json'));
    say(
      'BU170_POSED_ALTERNATE_SET_COMPENSATES_DRAWN_BONE_ANGLES_AND_DROPPING_COMPENSATION_FAILS_SEAM_AND_FOLDS',
      posedRun.status === 0 &&
        checkBarIs(posedCheck, 'seam', 'PASS') &&
        posedRun.out.includes('[check]   seam (posed): setup pose at ') &&
        posedRun.out.includes('0 px over 40, 0.00 rig px') &&
        posedRun.out.includes('ANIMATIONS_DO_NOT_FOLD: PASS') &&
        JSON.stringify(posedSetDrawn) === '{"skirt0":-90,"skirt1":80}' &&
        badSetRun.status === 1 &&
        badSetRun.out.includes('FAIL  CHECK_INPUT_PRESENT:') &&
        uncompRun.status === 1 &&
        failedCheckBars(uncompCheck).join(',') === `seam,${FOLD_LINE}` &&
        uncompRun.out.includes('FAIL  CHECK_SEAM_WITHIN_BAR: the source-grid setup-pose render of set "posed"') &&
        uncompRun.out.includes('FAIL  CHECK_ANIMATIONS_DO_NOT_FOLD: animation "pose_set", mesh "posed_bottomwear"'),
      `compensated build --all-sets exit ${posedRun.status}, sets.json drawn ${JSON.stringify(posedSetDrawn ?? null)}; unknown --set exit ${badSetRun.status}; uncompensated mutant check --set posed exit ${uncompRun.status} (seam fail: ${uncompRun.out.includes('FAIL  CHECK_SEAM_WITHIN_BAR:')}, fold fail: ${uncompRun.out.includes('FAIL  CHECK_ANIMATIONS_DO_NOT_FOLD:')})`,
      'issue #465: an alternate set painted in a pose records its drawn bone angles in sets.json and emits its attachments in the posed bones\' local frame, so check --set / --all-sets and posed animations stay seam-clean and fold-free; dropping the compensation fails both CHECK_SEAM_WITHIN_BAR and CHECK_ANIMATIONS_DO_NOT_FOLD',
    );

    // BU171 — issue #473: subset sets covering one region (mouth visemes a, i, u with parts: ["mouth"]) cut only their
    // covered part from each alternate run, emit slots: { mouth: "<set>_mouth" } in sets.json without drawn or hides,
    // expand {"t": …, "set": "a" | "i" | "u" | null} track keys on the mouth attachment track into "<set>_mouth" / "mouth"
    // so a 12-frame render switches the three mouth shapes while changing 0 pixels outside the mouth region, refuse an
    // uncovered slot with CONFIG_SET_COVERS_SLOT or a missing covered layer with ASSEMBLE_ALT_INPUT_PRESENT, and filter
    // ANIMATIONS_DO_NOT_FOLD under check --set <subset> to the subset set's own covered slots.
    const visDir = join(dir, 'viseme-sets');
    const visCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    const visAss = visCfg.assemble as Record<string, unknown>;
    visAss.plan = [...(visAss.plan as Array<[string, string, string]>), ['mouth', 'head', 'mouth']];
    (visCfg.regions as Record<string, string>).mouth = (visCfg.regions as Record<string, string>).face;
    visAss.alternates = [
      { name: 'a', source: 'painting.png', full: 'full', head: 'head_a', parts: ['mouth'] },
      { name: 'i', source: 'painting.png', full: 'full', head: 'head_i', parts: ['mouth'] },
      { name: 'u', source: 'painting.png', full: 'full', head: 'head_u', parts: ['mouth'] },
    ];
    (visCfg.motion as Record<string, unknown>).animations_from = 'speak.json';
    const baseMouthHead: RunLayerSpec[] = [
      ...HEAD_LAYERS.map((l) => (l.name === 'face' ? { ...l, rects: [{ x0: 0, y0: 16, x1: 24, y1: 28, colour: C }] } : l)),
      { name: 'mouth', depth: 0.4, rects: [{ x0: 6, y0: 28, x1: 18, y1: 32, colour: C }] },
    ];
    writeAssembleFixture(visDir, visCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeRun(join(visDir, 'head_a'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 0, y0: 28, x1: 24, y1: 40, colour: C }] }]);
    writeRun(join(visDir, 'head_i'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 2, y0: 28, x1: 22, y1: 36, colour: C }] }]);
    writeRun(join(visDir, 'head_u'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 4, y0: 28, x1: 20, y1: 38, colour: C }] }]);
    writeFileSync(
      join(visDir, 'speak.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            speak: {
              duration: 1,
              tracks: [
                {
                  slot: 'mouth',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: 'a' },
                    { t: 0.24, set: 'i' },
                    { t: 0.49, set: 'u' },
                    { t: 0.74, set: null },
                    { t: 1, set: null },
                  ],
                },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const visOut = join(visDir, 'out');
    const visRun = runBuildCli([...buildArgs(visDir, visOut), '--all-sets', '--alt', `body_side=${join(visDir, 'painting.png')}:${join(visDir, 'full')}:${join(visDir, 'head')}`]);
    const visRig = existsSync(join(visOut, 'rig', 'rig.json')) ? readJsonFile(join(visOut, 'rig', 'rig.json')) : null;
    const visSets = existsSync(join(visOut, 'rig', 'sets.json')) ? readJsonFile(join(visOut, 'rig', 'sets.json')) : null;
    const visSetsMap = (visSets?.sets ?? {}) as Record<string, unknown>;
    const visMotion = existsSync(join(visOut, 'rig', 'motion.json')) ? readJsonFile(join(visOut, 'rig', 'motion.json')) : null;
    const speakKeys = (((visMotion?.animations as Record<string, Record<string, unknown>> | undefined)?.speak?.tracks as Array<Record<string, unknown>> | undefined)?.[0]?.keys ?? null);
    const speakRenderDir = join(visDir, 'speak_render');
    const liveRigc = rigcRunnerAt(suiteRigc(), spawnRigc);
    const speakRender = liveRigc(['render', '--candidate', join(visOut, 'check', 'build'), '--animation', 'speak', '--fps', '12', '--max', '64', '--out', speakRenderDir]);
    const speakSet = speakRender.status === 0 ? readFrameSet(speakRenderDir) : null;
    let mouthBoxDiffs = [0, 0, 0];
    let outsideMouthDiffMax = -1;
    if (speakSet !== null && speakSet.frames.length >= 12 && visRig !== null) {
      outsideMouthDiffMax = 0;
      const stageBox = visRig.skeleton as { x: number; y: number; width: number; height: number };
      const toRig = frameToRigMap(stageBox, stageBox.height, speakSet.viewport);
      const f0 = speakSet.frames[0].image;
      const f3 = speakSet.frames[3].image;
      const f6 = speakSet.frames[6].image;
      const f9 = speakSet.frames[9].image;
      // In rig space (64x64) the mouth visemes sit in [16, 28) x [14, 20); outside [15, 29] x [13, 21] no pixel may move across the 12 viseme frames.
      const countDiffInMouth = (aImg: typeof f0, bImg: typeof f0): number => {
        let diffPx = 0;
        for (let y = 0; y < aImg.height; y++) {
          const ry = toRig.sy * y + toRig.ty;
          for (let x = 0; x < aImg.width; x++) {
            const rx = toRig.sx * x + toRig.tx;
            const idx = (y * aImg.width + x) * 4;
            const d = Math.max(
              Math.abs(aImg.data[idx] - bImg.data[idx]),
              Math.abs(aImg.data[idx + 1] - bImg.data[idx + 1]),
              Math.abs(aImg.data[idx + 2] - bImg.data[idx + 2]),
            );
            if (rx >= 15 && rx <= 29 && ry >= 13 && ry <= 21) {
              if (d > 0) diffPx++;
            } else if (d > outsideMouthDiffMax) {
              outsideMouthDiffMax = d;
            }
          }
        }
        return diffPx;
      };
      mouthBoxDiffs = [countDiffInMouth(f0, f3), countDiffInMouth(f3, f6), countDiffInMouth(f6, f9)];
      for (let fi = 1; fi < 12; fi++) countDiffInMouth(f0, speakSet.frames[fi].image);
    }

    // Bar 3: uncovered slot on a track "set" key fails with CONFIG_SET_COVERS_SLOT; missing covered layer in a subset set fails with ASSEMBLE_ALT_INPUT_PRESENT.
    const uncovDir = join(dir, 'viseme-uncovered');
    const uncovCfg = JSON.parse(JSON.stringify(visCfg)) as Record<string, unknown>;
    (uncovCfg.motion as Record<string, unknown>).animations_from = 'uncov.json';
    writeAssembleFixture(uncovDir, uncovCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeFileSync(
      join(uncovDir, 'uncov.json'),
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'topwear', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const uncovRun = runBuildCli(buildArgs(uncovDir, join(uncovDir, 'out')));

    const missLayerDir = join(dir, 'viseme-missing-layer');
    const missLayerCfg = JSON.parse(JSON.stringify(visCfg)) as Record<string, unknown>;
    delete (missLayerCfg.motion as Record<string, unknown>).animations_from;
    (missLayerCfg.assemble as Record<string, unknown>).alternates = [
      { name: 'e', source: 'painting.png', full: 'full', head: 'head_no_mouth', parts: ['mouth'] },
    ];
    writeAssembleFixture(missLayerDir, missLayerCfg, undefined, { full: FULL_LAYERS, head: baseMouthHead });
    writeRun(join(missLayerDir, 'head_no_mouth'), HEAD_LAYERS);
    const missLayerRun = runBuildCli(buildArgs(missLayerDir, join(missLayerDir, 'out')));

    // Bar 4: on the posed rig where bottomwear folds in pose_set, a subset set covering only ["face"] passes check --set
    // because ANIMATIONS_DO_NOT_FOLD counts folds only on the subset set's own slots.
    const posedPartsPath = join(posedOut, 'parts.json');
    const posedPartsDoc = JSON.parse(readFileSync(posedPartsPath, 'utf8')) as {
      parts: Array<Record<string, unknown>>;
      alternates: Array<Record<string, unknown>>;
      recomposite: Record<string, unknown>;
    };
    const faceRec = posedPartsDoc.parts.find((p) => p.name === 'face') as Record<string, unknown>;
    copyFileSync(join(posedOut, 'parts', 'face.png'), join(posedOut, 'parts', 'a_face.png'));
    copyFileSync(join(posedOut, 'rig', 'images', 'face.png'), join(posedOut, 'rig', 'images', 'a_face.png'));
    posedPartsDoc.alternates.push({
      name: 'a',
      parts: ['face'],
      slots: { face: 'a_face' },
      records: [{ ...faceRec }],
      ghost_px: {},
      recomposite: posedPartsDoc.recomposite,
    });
    writeFileSync(posedPartsPath, `${JSON.stringify(posedPartsDoc, null, 2)}\n`);
    posedRigDoc.skins.default.face.a_face = {
      ...(posedRigDoc.skins.default.face.face as Record<string, unknown>),
      image: 'a_face.png',
    };
    writeFileSync(posedRigPath, `${JSON.stringify(posedRigDoc, null, 2)}\n`);
    const posedSetsPath = join(posedOut, 'rig', 'sets.json');
    const posedSetsDoc = JSON.parse(readFileSync(posedSetsPath, 'utf8')) as { sets: Record<string, unknown> };
    posedSetsDoc.sets.a = { slots: { face: 'a_face' } };
    writeFileSync(posedSetsPath, `${JSON.stringify(posedSetsDoc, null, 2)}\n`);
    const subsetFoldRun = runBuildCli(['check', '--rig', join(posedOut, 'rig'), '--parts', posedOut, '--out', join(posedDir, 'subset-check'), '--set', 'a']);
    say(
      'BU171_SUBSET_SETS_COVER_ONE_REGION_AND_TRACK_SET_KEYS_SWITCH_IT_WITH_ZERO_OUTSIDE_DIFF_AND_REFUSE_UNCOVERED_OR_MISSING_LAYERS',
      visRun.status === 0 &&
        existsSync(join(visOut, 'parts', 'a_mouth.png')) &&
        existsSync(join(visOut, 'parts', 'i_mouth.png')) &&
        existsSync(join(visOut, 'parts', 'u_mouth.png')) &&
        !existsSync(join(visOut, 'parts', 'a_face.png')) &&
        JSON.stringify(visSetsMap.a) === '{"slots":{"mouth":"a_mouth"}}' &&
        JSON.stringify(visSetsMap.i) === '{"slots":{"mouth":"i_mouth"}}' &&
        JSON.stringify(visSetsMap.u) === '{"slots":{"mouth":"u_mouth"}}' &&
        JSON.stringify(speakKeys) === '[{"t":0,"v":"a_mouth"},{"t":0.24,"v":"i_mouth"},{"t":0.49,"v":"u_mouth"},{"t":0.74,"v":"mouth"},{"t":1,"v":"mouth"}]' &&
        speakRender.status === 0 &&
        mouthBoxDiffs.every((d) => d > 0) &&
        outsideMouthDiffMax === 0 &&
        uncovRun.status === 1 &&
        uncovRun.out.includes('FAIL  CONFIG_SET_COVERS_SLOT:') &&
        uncovRun.out.includes('names alternate set "a" on slot "topwear", which set "a" does not cover (set "a" covers: "mouth")') &&
        entries(join(uncovDir, 'out')).length === 0 &&
        missLayerRun.status === 1 &&
        missLayerRun.out.includes('FAIL  ASSEMBLE_ALT_INPUT_PRESENT:') &&
        entries(join(missLayerDir, 'out')).length === 0 &&
        subsetFoldRun.status === 0 &&
        subsetFoldRun.out.includes('ANIMATIONS_DO_NOT_FOLD: PASS'),
      `viseme build exit ${visRun.status}, sets a/i/u ${JSON.stringify([visSetsMap.a, visSetsMap.i, visSetsMap.u])}, speak keys ${JSON.stringify(speakKeys)}, mouth diffs [a->i, i->u, u->null]=${JSON.stringify(mouthBoxDiffs)}, outside diff max=${outsideMouthDiffMax}; uncovered slot exit ${uncovRun.status}; missing layer exit ${missLayerRun.status}; subset check --set a on folding rig exit ${subsetFoldRun.status}`,
      'issue #473: subset sets in assemble.alternates cut only their covered parts, emit slots: {<part>: "<set>_<part>"} in sets.json, expand {"set": "<name>" | null} attachment track keys in motion.animations_from with 0 pixel diff outside the region, refuse uncovered slots (CONFIG_SET_COVERS_SLOT) and missing layers (ASSEMBLE_ALT_INPUT_PRESENT), and filter ANIMATIONS_DO_NOT_FOLD under check --set to the subset\'s own slots',
    );

    // BU172 — issue #476: a gesture subset set over a 3-bone limb chain (`arm_r0`, `arm_r1`, `arm_r2` with `upperarm_r`,
    // `forearm_r`, `hand_r`) cuts the alternate arm at the base's joints along its `drawn` angles, emits `slots` and
    // `drawn` for the three covered bones in `sets.json`, synthesizes stepped `rotate` keys alongside slot `attachment`
    // keys so `set: "wave"` shows the raised hand at the right place and `set: null` restores the base figure
    // byte-identically, leaves a base rig with no gesture set byte-identical, refuses `drawn` on an uncovered bone
    // (`CONFIG_SET_COVERS_BONE` / `RIG_SET_COVERS_BONE`) and non-base limb cuts (`CONFIG_LIMB_SET_JOINTS` /
    // `ASSEMBLE_LIMB_JOINT_ON_ART`), and under a +30° mutant on forearm `drawn` rotates the rendered forearm by 30°
    // and nothing else.
    const gestDir = join(dir, 'gesture-limb');
    const gestBaseCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    const gestAss = gestBaseCfg.assemble as Record<string, unknown>;
    gestAss.plan = [...(gestAss.plan as Array<[string, string, string]>), ['arm', 'full', 'handwear-r']];
    gestBaseCfg.bones = [
      ...(gestBaseCfg.bones as Array<Record<string, unknown>>),
      { chain: 'arm_r', parent: 'chest', points: [[15, 26], [15, 34], [15, 42]], tip: [15, 48] },
    ];
    gestBaseCfg.limbs = {
      arm_r: {
        segments: [
          { part: 'upperarm_r', from: 'arm', bone: 'arm_r0' },
          { part: 'forearm_r', from: 'arm', bone: 'arm_r1', joint: 'elbow' },
          { part: 'hand_r', from: 'arm', bone: 'arm_r2', joint: 'wrist' },
        ],
      },
    };
    gestBaseCfg.regions = {
      ...(gestBaseCfg.regions as Record<string, string>),
      upperarm_r: 'arm_r0',
      forearm_r: 'arm_r1',
      hand_r: 'arm_r2',
    };
    const baseArmFull: RunLayerSpec[] = [
      ...FULL_LAYERS,
      { name: 'handwear-r', depth: 0.15, rects: [{ x0: 12, y0: 22, x1: 18, y1: 50, colour: C }] },
    ];
    // For drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 }, the posed chain runs:
    // arm_r0: [15, 26] -> [21.928, 30], arm_r1: [21.928, 30] -> [29.928, 30], arm_r2: [29.928, 30] -> [35.124, 27].
    const waveRects: Array<{ x0: number; y0: number; x1: number; y1: number; colour: [number, number, number] }> = [];
    for (let x = 13; x <= 36; x++) {
      const yc =
        x < 22
          ? Math.round(26 + ((x - 15) / 6.9282) * 4)
          : x <= 30
            ? 30
            : Math.round(30 - ((x - 29.9282) / 5.1962) * 3);
      waveRects.push({ x0: x, y0: yc - 3, x1: x + 1, y1: yc + 3, colour: C });
    }
    const waveArmFull: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.15, rects: waveRects }];

    // Bar 3: Base rig with no gesture set vs base files before adding the gesture set.
    const noGestDir = join(gestDir, 'no-gesture');
    writeAssembleFixture(noGestDir, gestBaseCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const noGestOut = join(noGestDir, 'out');
    const noGestRun = runBuildCli(buildArgs(noGestDir, noGestOut));

    const withGestCfg = JSON.parse(JSON.stringify(gestBaseCfg)) as Record<string, unknown>;
    (withGestCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'wave',
        source: 'painting.png',
        full: 'full_wave',
        head: 'head',
        parts: ['upperarm_r', 'forearm_r', 'hand_r'],
        drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 },
      },
    ];
    // Build once without animations_from to verify base rig.json & base part PNGs are byte-identical to noGestOut.
    const withGestStaticDir = join(gestDir, 'with-gesture-static');
    writeAssembleFixture(withGestStaticDir, withGestCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    writeRun(join(withGestStaticDir, 'full_wave'), waveArmFull);
    const withGestStaticOut = join(withGestStaticDir, 'out');
    const withGestStaticRun = runBuildCli(buildArgs(withGestStaticDir, withGestStaticOut));
    const noGestRigDoc = existsSync(join(noGestOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(noGestOut, 'rig', 'rig.json')) as Record<string, unknown>)
      : null;
    const withGestStaticRigDoc = existsSync(join(withGestStaticOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(withGestStaticOut, 'rig', 'rig.json')) as Record<string, unknown>)
      : null;
    // Strip the 3 wave_* alternate attachments from withGestStaticRigDoc's default skin to compare the base rig byte-for-byte.
    let baseRigIdentical = false;
    if (noGestRigDoc !== null && withGestStaticRigDoc !== null) {
      const stripped = JSON.parse(JSON.stringify(withGestStaticRigDoc)) as {
        skins: { default: Record<string, Record<string, unknown>> };
      };
      delete stripped.skins.default.upperarm_r?.wave_upperarm_r;
      delete stripped.skins.default.forearm_r?.wave_forearm_r;
      delete stripped.skins.default.hand_r?.wave_hand_r;
      baseRigIdentical =
        JSON.stringify(stripped) === JSON.stringify(noGestRigDoc) &&
        readFileSync(join(withGestStaticOut, 'rig', 'motion.json'), 'utf8') ===
          readFileSync(join(noGestOut, 'rig', 'motion.json'), 'utf8') &&
        ['upperarm_r.png', 'forearm_r.png', 'hand_r.png', 'topwear.png', 'face.png'].every((f) =>
          readFileSync(join(withGestStaticOut, 'parts', f)).equals(readFileSync(join(noGestOut, 'parts', f))),
        );
    }

    // Bar 1: Gesture set with track switching (`set: null` -> `set: "wave"` -> `set: null`).
    const waveDir = join(gestDir, 'wave');
    const waveCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (waveCfg.motion as Record<string, unknown>).animations_from = 'gesture.json';
    writeAssembleFixture(waveDir, waveCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    writeRun(join(waveDir, 'full_wave'), waveArmFull);
    writeFileSync(
      join(waveDir, 'gesture.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            gesture: {
              duration: 1,
              tracks: [
                {
                  slot: 'upperarm_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
                {
                  slot: 'forearm_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
                {
                  slot: 'hand_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const waveOut = join(waveDir, 'out');
    const waveRun = runBuildCli([
      ...buildArgs(waveDir, waveOut),
      '--all-sets',
      '--keep-stills',
    ]);
    const waveSets = existsSync(join(waveOut, 'rig', 'sets.json'))
      ? (readJsonFile(join(waveOut, 'rig', 'sets.json')) as { sets?: Record<string, unknown> })
      : null;
    const waveEntry = waveSets?.sets?.wave ?? null;
    const waveCheck = existsSync(join(waveOut, 'check', 'check.json'))
      ? (readJsonFile(join(waveOut, 'check', 'check.json')) as {
          PASS?: boolean;
          sets?: Record<string, { PASS?: boolean; seam_mean?: number; seam_px_over_40?: number }>;
          [MOTION_SEAM_LINE]?: MotionSeamLine;
        })
      : null;
    // #711: this gesture exposes the UNDER body's root. Preserve the gesture
    // and restoration oracles, but require the actual named bar refusal too.
    const waveRoot = waveCheck?.[MOTION_SEAM_LINE];
    const waveRootRow = waveRoot?.rows.find(row => row.pair === 'topwear|upperarm_r' && row.animation === 'gesture');
    const waveRootRefused = waveCheck?.PASS === false && waveRoot?.roots?.status === 'FAIL' &&
      (waveRootRow?.opens.length ?? 0) > 0 && waveRootRow?.cells?.some(cell =>
        cell.gapOpen === 0 && cell.under === 'a' && cell.underGhost === cell.counted &&
        cell.floor !== undefined && cell.counted > cell.floor) === true &&
      waveRun.out.includes('FAIL  CHECK_SEAM_OVER_MOTION: body-root seam "topwear|upperarm_r" in "gesture" — underGhost') &&
      waveRun.out.includes('check: FAIL — 1 bar(s) not met;');
    const waveRenderDir = join(waveDir, 'render');
    const waveRender = liveRigc([
      'render',
      '--candidate',
      join(waveOut, 'check', 'build'),
      '--animation',
      'gesture',
      '--fps',
      '4',
      '--max',
      '64',
      '--geometry',
      '--out',
      waveRenderDir,
    ]);
    const waveFrames = waveRender.status === 0 ? readFrameSet(waveRenderDir) : null;
    let baseToWaveDiffPx = 0;
    let baseToRestoredMaxDiff = -1;
    let waveSetStillMatchMaxDiff = -1;
    if (waveFrames !== null && waveFrames.frames.length >= 3) {
      const fBase = waveFrames.frames[0].image;
      const fWave = waveFrames.frames[1].image;
      const fRestored = waveFrames.frames[2].image;
      baseToRestoredMaxDiff = 0;
      for (let i = 0; i < fBase.data.length; i += 4) {
        const dWave = Math.max(
          Math.abs(fBase.data[i] - fWave.data[i]),
          Math.abs(fBase.data[i + 1] - fWave.data[i + 1]),
          Math.abs(fBase.data[i + 2] - fWave.data[i + 2]),
          Math.abs(fBase.data[i + 3] - fWave.data[i + 3]),
        );
        if (dWave > 0) baseToWaveDiffPx++;
        const dRest = Math.max(
          Math.abs(fBase.data[i] - fRestored.data[i]),
          Math.abs(fBase.data[i + 1] - fRestored.data[i + 1]),
          Math.abs(fBase.data[i + 2] - fRestored.data[i + 2]),
          Math.abs(fBase.data[i + 3] - fRestored.data[i + 3]),
        );
        if (dRest > baseToRestoredMaxDiff) baseToRestoredMaxDiff = dRest;
      }
      if (
        waveCheck?.sets?.wave?.PASS === true &&
        waveCheck.sets.wave.seam_px_over_40 === 0
      ) {
        waveSetStillMatchMaxDiff = 0;
      }
    }

    // Bar 4: Mutant — moving forearm `drawn` (`arm_r1`) in sets.json by +30° moves the rendered forearm by 30° and nothing else.
    const mutDir = join(gestDir, 'mutant-forearm-30');
    const mutRigOut = join(mutDir, 'rig');
    cpSync(join(waveOut, 'rig'), mutRigOut, { recursive: true });
    const mutRigDoc = readJsonFile(join(mutRigOut, 'rig.json')) as unknown as RigSpec;
    const mutSetsDoc = readJsonFile(join(mutRigOut, 'sets.json')) as unknown as AttachmentSetsFile;
    mutSetsDoc.sets.wave.drawn = { arm_r0: -30, arm_r1: 30, arm_r2: 30 };
    writeFileSync(join(mutRigOut, 'sets.json'), `${JSON.stringify(mutSetsDoc, null, 2)}\n`);
    const rawGestureFile = readJsonFile(join(waveDir, 'gesture.json')) as { animations: Record<string, unknown> };
    const baseMotionDoc = readJsonFile(join(noGestOut, 'rig', 'motion.json')) as unknown as MotionSpec;
    const mutExpandedMotion: MotionSpec = {
      ...baseMotionDoc,
      animations: JSON.parse(JSON.stringify({ ...baseMotionDoc.animations, ...rawGestureFile.animations })) as MotionSpec['animations'],
    };
    expandSetAttachmentKeys(mutRigDoc, mutSetsDoc, mutExpandedMotion);
    writeFileSync(join(mutRigOut, 'motion.json'), `${JSON.stringify(mutExpandedMotion, null, 2)}\n`);
    const mutBuildOut = join(mutDir, 'build');
    const mutRigcBuild = liveRigc([
      'build',
      '--rig',
      join(mutRigOut, 'rig.json'),
      '--motion',
      join(mutRigOut, 'motion.json'),
      '--out',
      mutBuildOut,
      '--profile',
      'rig-play',
      '--pack',
      '--page-edges',
      'free',
      '--pack-shape',
      'polygon',
    ]);
    const mutRenderDir = join(mutDir, 'render');
    const mutRender =
      mutRigcBuild.status === 0
        ? liveRigc([
            'render',
            '--candidate',
            mutBuildOut,
            '--animation',
            'gesture',
            '--fps',
            '4',
            '--max',
            '64',
            '--geometry',
            '--out',
            mutRenderDir,
          ])
        : { status: 1, out: '' };
    const mutFrames = mutRender.status === 0 ? readFrameSet(mutRenderDir) : null;
    let forearmTurnDeg = -1;
    let nonArmMaxVertexDiff = -1;
    let forearmMutPixelDiffPx = 0;
    let outsideForearmHandPixelDiffMax = -1;
    if (
      waveFrames !== null &&
      mutFrames !== null &&
      existsSync(join(waveFrames.dir, 'geometry.json')) &&
      existsSync(join(mutFrames.dir, 'geometry.json'))
    ) {
      const gWave = readJsonFile(join(waveFrames.dir, 'geometry.json')) as { frames: RiderPose[] };
      const gMut = readJsonFile(join(mutFrames.dir, 'geometry.json')) as { frames: RiderPose[] };
      const f1Wave = gWave.frames[1];
      const f1Mut = gMut.frames[1];
      const bWave = f1Wave?.bones.find((b) => b.name === 'arm_r1');
      const bMut = f1Mut?.bones.find((b) => b.name === 'arm_r1');
      const vForeWave = f1Wave?.attachments.find((a) => a.slot === 'forearm_r')?.vertices;
      const vForeMut = f1Mut?.attachments.find((a) => a.slot === 'forearm_r')?.vertices;
      if (bWave !== undefined && bMut !== undefined && vForeWave !== undefined && vForeMut !== undefined) {
        const angWave = (Math.atan2(vForeWave[3] - vForeWave[1], vForeWave[2] - vForeWave[0]) * 180) / Math.PI;
        const angMut = (Math.atan2(vForeMut[3] - vForeMut[1], vForeMut[2] - vForeMut[0]) * 180) / Math.PI;
        forearmTurnDeg = wrapDegrees(angMut - angWave);
      }
      nonArmMaxVertexDiff = 0;
      for (const attWave of f1Wave?.attachments ?? []) {
        if (attWave.slot === 'forearm_r' || attWave.slot === 'hand_r') continue;
        const attMut = f1Mut?.attachments.find((a) => a.slot === attWave.slot);
        const vw = attWave.vertices ?? [];
        const vm = attMut?.vertices ?? [];
        for (let i = 0; i < vw.length; i++) {
          const d = Math.abs(vw[i] - (vm[i] ?? 0));
          if (d > nonArmMaxVertexDiff) nonArmMaxVertexDiff = d;
        }
      }
      const waveRigDoc = readJsonFile(join(waveOut, 'rig', 'rig.json')) as {
        skeleton: { x: number; y: number; width: number; height: number };
      };
      if (mutFrames.frames.length >= 2 && JSON.stringify(waveFrames.viewport) === JSON.stringify(mutFrames.viewport)) {
        outsideForearmHandPixelDiffMax = 0;
        const H = waveRigDoc.skeleton.height;
        let minRx = Infinity;
        let maxRx = -Infinity;
        let minRy = Infinity;
        let maxRy = -Infinity;
        for (const pose of [f1Wave, f1Mut]) {
          for (const slotName of ['forearm_r', 'hand_r']) {
            const verts = pose?.attachments.find((a) => a.slot === slotName)?.vertices ?? [];
            for (let i = 0; i + 1 < verts.length; i += 2) {
              const vx = verts[i] - waveRigDoc.skeleton.x;
              const vy = H - verts[i + 1];
              if (vx < minRx) minRx = vx;
              if (vx > maxRx) maxRx = vx;
              if (vy < minRy) minRy = vy;
              if (vy > maxRy) maxRy = vy;
            }
          }
        }
        const toRig = frameToRigMap(waveRigDoc.skeleton, H, waveFrames.viewport);
        const imgW = waveFrames.frames[1].image;
        const imgM = mutFrames.frames[1].image;
        for (let y = 0; y < imgW.height; y++) {
          const ry = toRig.sy * y + toRig.ty;
          for (let x = 0; x < imgW.width; x++) {
            const rx = toRig.sx * x + toRig.tx;
            const idx = (y * imgW.width + x) * 4;
            const d = Math.max(
              Math.abs(imgW.data[idx] - imgM.data[idx]),
              Math.abs(imgW.data[idx + 1] - imgM.data[idx + 1]),
              Math.abs(imgW.data[idx + 2] - imgM.data[idx + 2]),
              Math.abs(imgW.data[idx + 3] - imgM.data[idx + 3]),
            );
            if (rx >= minRx - 1.5 && rx <= maxRx + 1.5 && ry >= minRy - 1.5 && ry <= maxRy + 1.5) {
              if (d > 0) forearmMutPixelDiffPx++;
            } else if (d > outsideForearmHandPixelDiffMax) {
              outsideForearmHandPixelDiffMax = d;
            }
          }
        }
      }
    }

    // Bar 2: Refusals — CONFIG_SET_COVERS_BONE, RIG_SET_COVERS_BONE, CONFIG_LIMB_SET_JOINTS, ASSEMBLE_LIMB_JOINT_ON_ART.
    const badBoneDir = join(gestDir, 'bad-bone');
    const badBoneCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    ((badBoneCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].drawn as Record<string, number>).chest = 15;
    writeAssembleFixture(badBoneDir, badBoneCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const badBoneRun = runBuildCli(buildArgs(badBoneDir, join(badBoneDir, 'out')));

    const forgedParts = readParts(join(waveOut, 'parts.json'));
    const forgedPartSet = readPartSet(waveOut);
    const forgedPartsWithUncoveredBone: PartsFile = {
      ...forgedParts,
      alternates: forgedParts.alternates?.map((a) => ({
        ...a,
        drawn: { ...(a.drawn ?? {}), chest: 15 },
      })),
    };
    // A direct caller that skips the config loader (which refuses `chest` as CONFIG_SET_COVERS_BONE) carries the
    // uncovered bone on both sides; a record-only forgery is a stale record, RIG_ALT_DRAWN_MATCH_CONFIG (issue #950).
    const cfgWithUncoveredBone = parseConfig(structuredClone(withGestCfg)); // the parsed config shares objects with its input
    for (const a of cfgWithUncoveredBone.assemble.alternates ?? []) a.drawn = { ...(a.drawn ?? {}), chest: 15 };
    const rigSetCoversBoneRefusal = refusals(() =>
      buildRig(cfgWithUncoveredBone, forgedPartsWithUncoveredBone, forgedPartSet.images),
    );
    const recordOnlyRefusal = refusals(() =>
      buildRig(parseConfig(withGestCfg), forgedPartsWithUncoveredBone, forgedPartSet.images),
    );

    const badLimbPartsDir = join(gestDir, 'bad-limb-parts');
    const badLimbPartsCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (badLimbPartsCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].parts = ['upperarm_r', 'forearm_r'];
    writeAssembleFixture(badLimbPartsDir, badLimbPartsCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const badLimbPartsRun = runBuildCli(buildArgs(badLimbPartsDir, join(badLimbPartsDir, 'out')));

    const badJointArtDir = join(gestDir, 'bad-joint-art');
    const badJointArtCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (badJointArtCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].drawn = {
      arm_r0: 0,
      arm_r1: 0,
      arm_r2: 0,
    };
    writeAssembleFixture(badJointArtDir, badJointArtCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    // Paint the wave arm across all 3 segments (x < 23, 23 <= x < 31, x >= 31) with a gap across the wrist joint at [31, 26].
    writeRun(join(badJointArtDir, 'full_wave'), [
      {
        name: 'handwear-r',
        depth: 0.15,
        rects: [
          { x0: 12, y0: 23, x1: 29, y1: 29, colour: C },
          { x0: 33, y0: 23, x1: 40, y1: 29, colour: C },
        ],
      },
    ]);
    const badJointArtRun = runBuildCli(buildArgs(badJointArtDir, join(badJointArtDir, 'out')));

    say(
      'BU172_GESTURE_LIMB_SUBSET_SET_CUTS_AT_BASE_JOINTS_EMITS_DRAWN_SWITCHES_AND_RESTORES_BYTE_IDENTICALLY_AND_ROTATES_FOREARM_BY_30_DEG',
      noGestRun.status === 0 &&
        withGestStaticRun.status === 0 &&
        baseRigIdentical &&
        waveRun.status === 1 && waveRootRefused &&
        JSON.stringify(waveEntry) ===
          '{"slots":{"hand_r":"wave_hand_r","forearm_r":"wave_forearm_r","upperarm_r":"wave_upperarm_r"},"drawn":{"arm_r0":-30,"arm_r1":0,"arm_r2":30}}' &&
        waveRender.status === 0 &&
        baseToWaveDiffPx > 0 &&
        baseToRestoredMaxDiff === 0 &&
        waveSetStillMatchMaxDiff === 0 &&
        Math.abs(forearmTurnDeg - 30) < 1e-3 &&
        nonArmMaxVertexDiff < 1e-6 &&
        forearmMutPixelDiffPx > 0 &&
        outsideForearmHandPixelDiffMax === 0 &&
        badBoneRun.status === 1 &&
        badBoneRun.out.includes('FAIL  CONFIG_SET_COVERS_BONE:') &&
        entries(join(badBoneDir, 'out')).length === 0 &&
        rigSetCoversBoneRefusal?.problems[0]?.code === 'RIG_SET_COVERS_BONE' &&
        recordOnlyRefusal?.problems.some((p) => p.code === 'RIG_ALT_DRAWN_MATCH_CONFIG') === true &&
        badLimbPartsRun.status === 1 &&
        badLimbPartsRun.out.includes('FAIL  CONFIG_LIMB_SET_JOINTS:') &&
        entries(join(badLimbPartsDir, 'out')).length === 0 &&
        badJointArtRun.status === 1 &&
        badJointArtRun.out.includes('FAIL  ASSEMBLE_LIMB_JOINT_ON_ART:') &&
        badJointArtRun.out.includes('(alternate set "wave")') &&
        entries(join(badJointArtDir, 'out')).length === 0,
      `wave build exit ${waveRun.status}, body-root named refusal=${waveRootRefused}, root cells=${JSON.stringify(waveRootRow?.cells)}, sets.wave=${JSON.stringify(waveEntry)}, base->wave diff px=${baseToWaveDiffPx}, base->restored maxDiff=${baseToRestoredMaxDiff}, wave vs check --set wave maxDiff=${waveSetStillMatchMaxDiff}, baseRigIdentical=${baseRigIdentical}; +30° forearm mutant turn=${forearmTurnDeg.toFixed(4)}°, non-forearm/hand vertex maxDiff=${nonArmMaxVertexDiff}, forearm diff px=${forearmMutPixelDiffPx}, outside diff max=${outsideForearmHandPixelDiffMax}; refusals: CONFIG_SET_COVERS_BONE exit ${badBoneRun.status}, RIG_SET_COVERS_BONE=${rigSetCoversBoneRefusal?.problems[0]?.code ?? 'none'}, record-only forgery=${recordOnlyRefusal?.problems.map((p) => p.code).join('+') ?? 'none'}, CONFIG_LIMB_SET_JOINTS exit ${badLimbPartsRun.status}, ASSEMBLE_LIMB_JOINT_ON_ART exit ${badJointArtRun.status}`,
      'issue #476: a gesture subset set over a limb chain cuts at the base\'s joints along its drawn bone angles, emits slots and drawn for the covered chain bones in sets.json, poses the chain on set activation and restores the base byte-identically on set: null, leaves the base rig byte-identical, moves only the forearm by 30° when forearm drawn moves 30°, and refuses uncovered drawn bones or off-joint cuts by name; issue #711: the unchanged gesture also exposes UNDER body ghost over its raw-box floor, so the real build must refuse CHECK_SEAM_OVER_MOTION rather than report a green artifact',
    );

    // BU173 — issue #474: the outfit transaction in docs/AUTHORING.md — when a second painting changes only the clothes
    // (`outfit_b` replacing `topwear`, `bottomwear`, `shoes`, `upperarm_r`, `forearm_r` and hiding `hairpin`, alongside
    // viseme subset sets `a`, `i`, `u` on `mouth`), `.bones` (including base `drawn` rest rotations), `.invariants.axes`
    // (`faceAxis`), `.animations.idle`, and the base `bottomwear` mesh stay byte-for-byte identical to the base-only
    // build (`out_base`) with the exact sha256 digests in Outfit alternates; `outfit_b_bottomwear` re-triangulates
    // (`30` vertices, `40` triangles vs `24` vertices, `30` triangles) on the kept `skirt0`/`skirt1` bones; `outfit_b`
    // composes with `a`/`i`/`u` and obeys later-set precedence on overlapping slots; and the wide-sleeve / overgarment
    // traps (`CONFIG_LIMB_SET_JOINTS`, `ASSEMBLE_LIMB_JOINT_ON_ART`, `ASSEMBLE_ALT_INPUT_PRESENT`,
    // `ASSEMBLE_ALT_CANVAS_SIZE`) are refused by name. Hiding both arm segments is refused, and omitting them
    // from both parts and hides builds cleanly.
    const outfitDir = join(dir, 'outfit-tx-474');
    const authoringPath = join(ROOT, 'docs', 'AUTHORING.md');
    const outfitDocText = existsSync(authoringPath)
      ? readDocument(authoringPath).split('### Outfit alternates\n')[1]?.split('\n### ')[0] ?? ''
      : '';
    const outfitCAlt: [number, number, number] = [70, 80, 60];
    const makeFlatPainting = (w: number, h: number, rgb: [number, number, number]): Raster => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = rgb[0];
        data[i + 1] = rgb[1];
        data[i + 2] = rgb[2];
        data[i + 3] = 255;
      }
      return { width: w, height: h, data };
    };
    const outfitBaseFull: RunLayerSpec[] = [
      ...FULL_LAYERS,
      { name: 'handwear-r', depth: 0.15, rects: [{ x0: 12, y0: 22, x1: 18, y1: 46, colour: C }] },
    ];
    const outfitBaseHead: RunLayerSpec[] = [
      ...HEAD_LAYERS.map((l) =>
        l.name === 'face' ? { ...l, rects: [{ x0: 0, y0: 16, x1: 24, y1: 28, colour: C }] } : l,
      ),
      { name: 'eyewhite-r', depth: 0.45, rects: [{ x0: 2, y0: 18, x1: 10, y1: 24, colour: C }] },
      { name: 'eyewhite-l', depth: 0.45, rects: [{ x0: 14, y0: 18, x1: 22, y1: 24, colour: C }] },
      { name: 'mouth', depth: 0.4, rects: [{ x0: 6, y0: 28, x1: 18, y1: 32, colour: C }] },
    ];
    const outfitBFull: RunLayerSpec[] = [
      ...FULL_LAYERS.filter((l) => l.name !== 'headwear').map((l) => {
        if (l.name === 'topwear') return { ...l, rects: [{ x0: 10, y0: 20, x1: 30, y1: 50, colour: outfitCAlt }] };
        if (l.name === 'bottomwear') return { ...l, rects: [{ x0: 46, y0: 30, x1: 62, y1: 54, colour: outfitCAlt }] };
        if (l.name === 'footwear')
          return {
            ...l,
            rects: [
              { x0: 10, y0: 54, x1: 30, y1: 60, colour: outfitCAlt },
              { x0: 60, y0: 60, x1: 62, y1: 62, colour: outfitCAlt },
            ],
          };
        return l;
      }),
      { name: 'handwear-r', depth: 0.15, rects: [{ x0: 12, y0: 22, x1: 18, y1: 46, colour: outfitCAlt }] },
    ];
    const outfitBaseCfg: Record<string, unknown> = {
      key: 'outfit-fixture',
      seethrough: {
        resolution: 64,
        steps: 1,
        seed: 0,
        offload: false,
        head_box: [32, 0, 96, 64],
      },
      assemble: {
        rig_scale: 0.5,
        plan: [
          ['hair_back', 'head', 'back hair'],
          ['hairpin', 'full', 'headwear'],
          ['topwear', 'full', 'topwear'],
          ['bottomwear', 'full', 'bottomwear'],
          ['shoes', 'full', 'footwear'],
          ['arm_r', 'full', 'handwear-r'],
          ['face', 'head', 'face'],
          ['eyewhite_r', 'head', 'eyewhite-r'],
          ['eyewhite_l', 'head', 'eyewhite-l'],
          ['mouth', 'head', 'mouth'],
        ],
        extend_below_crop: [{ part: 'hair_back', run: 'full', tag: 'back hair' }],
      },
      bones: [
        { name: 'anchor', parent: 'root', at: [0, 0] },
        { name: 'chest', parent: 'root', at: [20, 20] },
        { name: 'head', parent: 'chest', at: [22, 16] },
        { name: 'eye_r', parent: 'head', at: [19, 11] },
        { name: 'eye_l', parent: 'head', at: [25, 11] },
        { name: 'mouth', parent: 'head', at: [22, 15] },
        { chain: 'arm_r', parent: 'chest', points: [[15, 24], [15, 34]], tip: [15, 44] },
        { chain: 'skirt', parent: 'root', points: [[55, 30], [55, 42]], tip: [55, 54] },
      ],
      limbs: {
        arm_r: {
          segments: [
            { part: 'upperarm_r', from: 'arm_r', bone: 'arm_r0' },
            { part: 'forearm_r', from: 'arm_r', bone: 'arm_r1', joint: 'elbow' },
          ],
        },
      },
      meshes: {
        bottomwear: {
          grid: 6,
          r: 1,
          influences: { maxInfluences: 1 },
          segments: ['skirt'],
        },
      },
      regions: {
        hair_back: 'head',
        hairpin: 'head',
        topwear: 'chest',
        shoes: 'anchor',
        upperarm_r: 'arm_r0',
        forearm_r: 'arm_r1',
        face: 'head',
        eyewhite_r: 'eye_r',
        eyewhite_l: 'eye_l',
        mouth: 'mouth',
      },
      motion: {
        duration: 1,
        tracks: [
          { bone: 'chest', prop: 'translatey', amp: 1, period: 1, phase: 0 },
          { chain: 'arm_r', amps: [0.5, 1], period: 1, phase: 0, lag: 0.1 },
          { chain: 'skirt', amps: [1, 2], period: 1, phase: 0, lag: 0.1 },
        ],
        blink: { t: 0.5, eyes: ['eye_r', 'eye_l'], squash: 0.1 },
      },
    };
    writeAssembleFixture(outfitDir, outfitBaseCfg, undefined, { full: outfitBaseFull, head: outfitBaseHead });
    writeFileSync(join(outfitDir, 'base_config.json'), `${JSON.stringify(outfitBaseCfg, null, 2)}\n`);
    writeFileSync(join(outfitDir, 'painting_b.png'), encodePngBytes(makeFlatPainting(128, 128, outfitCAlt)));
    writeRun(join(outfitDir, 'full_b'), outfitBFull);
    writeRun(join(outfitDir, 'head_a'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 0, y0: 28, x1: 24, y1: 40, colour: C }] }]);
    writeRun(join(outfitDir, 'head_i'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 2, y0: 28, x1: 22, y1: 36, colour: C }] }]);
    writeRun(join(outfitDir, 'head_u'), [{ name: 'mouth', depth: 0.4, rects: [{ x0: 4, y0: 28, x1: 20, y1: 38, colour: C }] }]);
    writeFileSync(
      join(outfitDir, 'speak.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            speak: {
              duration: 1,
              tracks: [
                {
                  slot: 'mouth',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: 'a' },
                    { t: 0.24, set: 'i' },
                    { t: 0.49, set: 'u' },
                    { t: 0.74, set: null },
                    { t: 1, set: null },
                  ],
                },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const outfitCombinedCfg = JSON.parse(JSON.stringify(outfitBaseCfg)) as Record<string, unknown>;
    (outfitCombinedCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'outfit_b',
        source: 'painting_b.png',
        full: 'full_b',
        head: 'head',
        parts: ['topwear', 'bottomwear', 'shoes', 'upperarm_r', 'forearm_r'],
        hides: ['hairpin'],
      },
      { name: 'a', source: 'painting.png', full: 'full', head: 'head_a', parts: ['mouth'] },
      { name: 'i', source: 'painting.png', full: 'full', head: 'head_i', parts: ['mouth'] },
      { name: 'u', source: 'painting.png', full: 'full', head: 'head_u', parts: ['mouth'] },
    ];
    (outfitCombinedCfg.motion as Record<string, unknown>).animations_from = 'speak.json';
    writeFileSync(join(outfitDir, 'config.json'), `${JSON.stringify(outfitCombinedCfg, null, 2)}\n`);

    const outfitBaseOut = join(outfitDir, 'out_base');
    const outfitBaseRun = runBuildCli(buildArgs(outfitDir, outfitBaseOut, 'base_config.json'));
    const outfitCombinedOut = join(outfitDir, 'out');
    const outfitCombinedRun = runBuildCli([...buildArgs(outfitDir, outfitCombinedOut), '--all-sets']);
    const outfitCheckSetRun = runBuildCli([
      'check',
      '--rig',
      join(outfitCombinedOut, 'rig'),
      '--parts',
      outfitCombinedOut,
      '--out',
      join(outfitDir, 'check_outfit_b'),
      '--set',
      'outfit_b',
    ]);
    const shaJson = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');
    const baseRigJson = existsSync(join(outfitBaseOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(outfitBaseOut, 'rig', 'rig.json')) as {
          bones: unknown;
          invariants?: { axes?: unknown };
          skins: { default: Record<string, Record<string, { uvs?: number[]; triangles?: number[] }>> };
        })
      : null;
    const combRigJson = existsSync(join(outfitCombinedOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(outfitCombinedOut, 'rig', 'rig.json')) as {
          bones: unknown;
          invariants?: { axes?: unknown };
          skins: { default: Record<string, Record<string, { uvs?: number[]; triangles?: number[] }>> };
        })
      : null;
    const baseMotJson = existsSync(join(outfitBaseOut, 'rig', 'motion.json'))
      ? (readJsonFile(join(outfitBaseOut, 'rig', 'motion.json')) as { animations: { idle: unknown } })
      : null;
    const combMotJson = existsSync(join(outfitCombinedOut, 'rig', 'motion.json'))
      ? (readJsonFile(join(outfitCombinedOut, 'rig', 'motion.json')) as {
          animations: { idle: unknown; speak?: { tracks?: Array<{ slot?: string; keys?: unknown[] }> } };
        })
      : null;
    const combSetsJson = existsSync(join(outfitCombinedOut, 'rig', 'sets.json'))
      ? (readJsonFile(join(outfitCombinedOut, 'rig', 'sets.json')) as {
          sets: Record<string, { slots: Record<string, string | null>; hides?: string[] }>;
        })
      : null;

    const shaBonesBase = baseRigJson !== null ? shaJson(baseRigJson.bones) : '';
    const shaBonesComb = combRigJson !== null ? shaJson(combRigJson.bones) : '';
    const shaAxesBase = baseRigJson !== null ? shaJson(baseRigJson.invariants?.axes) : '';
    const shaAxesComb = combRigJson !== null ? shaJson(combRigJson.invariants?.axes) : '';
    const shaIdleBase = baseMotJson !== null ? shaJson(baseMotJson.animations.idle) : '';
    const shaIdleComb = combMotJson !== null ? shaJson(combMotJson.animations.idle) : '';
    const shaSkirtBase = baseRigJson !== null ? shaJson(baseRigJson.skins.default.bottomwear?.bottomwear) : '';
    const shaSkirtComb = combRigJson !== null ? shaJson(combRigJson.skins.default.bottomwear?.bottomwear) : '';
    const shaSkirtOutfitB = combRigJson !== null ? shaJson(combRigJson.skins.default.bottomwear?.outfit_b_bottomwear) : '';
    const baseSkirtV = (baseRigJson?.skins.default.bottomwear?.bottomwear?.uvs?.length ?? 0) / 2;
    const baseSkirtT = (baseRigJson?.skins.default.bottomwear?.bottomwear?.triangles?.length ?? 0) / 3;
    const altSkirtV = (combRigJson?.skins.default.bottomwear?.outfit_b_bottomwear?.uvs?.length ?? 0) / 2;
    const altSkirtT = (combRigJson?.skins.default.bottomwear?.outfit_b_bottomwear?.triangles?.length ?? 0) / 3;

    // Composition & precedence: disjoint sets (outfit_b + a) commute; overlapping sets obey later-set precedence.
    const outfitSlots: Record<string, string | null> = combSetsJson?.sets.outfit_b?.slots ?? {};
    const outfitHides: string[] = combSetsJson?.sets.outfit_b?.hides ?? [];
    const visASlots: Record<string, string | null> = combSetsJson?.sets.a?.slots ?? {};
    const mergedOutfitThenA: Record<string, string | null> = { ...outfitSlots, ...visASlots };
    const mergedAThenOutfit: Record<string, string | null> = { ...visASlots, ...outfitSlots };
    const disjointCommutes =
      mergedOutfitThenA.topwear === 'outfit_b_topwear' &&
      JSON.stringify(outfitHides) === '["hairpin"]' &&
      mergedOutfitThenA.mouth === 'a_mouth' &&
      Object.keys(mergedOutfitThenA).every((k) => mergedOutfitThenA[k] === mergedAThenOutfit[k]);
    const sleeveOverrideSlots: Record<string, string | null> = {
      forearm_r: 'wave_forearm_r',
      upperarm_r: 'wave_upperarm_r',
    };
    const mergedOutfitThenWave: Record<string, string | null> = { ...outfitSlots, ...sleeveOverrideSlots };
    const mergedWaveThenOutfit: Record<string, string | null> = { ...sleeveOverrideSlots, ...outfitSlots };
    const overlapPrecedenceHolds =
      mergedOutfitThenWave.forearm_r === 'wave_forearm_r' &&
      mergedWaveThenOutfit.forearm_r === 'outfit_b_forearm_r' &&
      mergedOutfitThenWave.topwear === 'outfit_b_topwear';

    // Trap 1: partial limb coverage or hiding limb segments (`CONFIG_LIMB_SET_JOINTS`).
    const trap1Cfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap1Cfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).parts = [
      'topwear',
      'bottomwear',
      'shoes',
      'upperarm_r',
    ];
    writeFileSync(join(outfitDir, 'trap_partial_limb.json'), `${JSON.stringify(trap1Cfg, null, 2)}\n`);
    const trap1Run = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t1'), 'trap_partial_limb.json'));

    const trap1HidesCfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap1HidesCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).parts = [
      'topwear',
      'bottomwear',
      'shoes',
    ];
    ((trap1HidesCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).hides = [
      'hairpin',
      'upperarm_r',
      'forearm_r',
    ];
    writeFileSync(join(outfitDir, 'trap_hides_limb.json'), `${JSON.stringify(trap1HidesCfg, null, 2)}\n`);
    const trap1HidesRun = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t1_hides'), 'trap_hides_limb.json'));

    // Trap 2: wide sleeve swallowed into topwear (`ASSEMBLE_PART_OPAQUE`, `ASSEMBLE_LIMB_PIXELS`, `ASSEMBLE_LIMB_JOINT_ON_ART`).
    writeRun(
      join(outfitDir, 'full_b_speck'),
      outfitBFull.map((l) => (l.name === 'handwear-r' ? { ...l, rects: [{ x0: 0, y0: 0, x1: 2, y1: 2, colour: outfitCAlt }] } : l)),
    );
    const trap2OpaqueCfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap2OpaqueCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).full = 'full_b_speck';
    writeFileSync(join(outfitDir, 'trap_wide_opaque.json'), `${JSON.stringify(trap2OpaqueCfg, null, 2)}\n`);
    const trap2OpaqueRun = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t2_opaque'), 'trap_wide_opaque.json'));

    writeRun(
      join(outfitDir, 'full_b_wrist_only'),
      outfitBFull.map((l) =>
        l.name === 'handwear-r' ? { ...l, rects: [{ x0: 12, y0: 38, x1: 18, y1: 46, colour: outfitCAlt }] } : l,
      ),
    );
    const trap2PixelsCfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap2PixelsCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).full = 'full_b_wrist_only';
    writeFileSync(join(outfitDir, 'trap_wide_pixels.json'), `${JSON.stringify(trap2PixelsCfg, null, 2)}\n`);
    const trap2PixelsRun = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t2_pixels'), 'trap_wide_pixels.json'));

    writeRun(
      join(outfitDir, 'full_b_wide'),
      outfitBFull.map((l) =>
        l.name === 'handwear-r'
          ? {
              ...l,
              rects: [
                { x0: 12, y0: 22, x1: 18, y1: 30, colour: outfitCAlt },
                { x0: 12, y0: 38, x1: 18, y1: 46, colour: outfitCAlt },
              ],
            }
          : l,
      ),
    );
    const trap2Cfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap2Cfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).full = 'full_b_wide';
    writeFileSync(join(outfitDir, 'trap_wide_sleeve.json'), `${JSON.stringify(trap2Cfg, null, 2)}\n`);
    const trap2Run = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t2'), 'trap_wide_sleeve.json'));

    // Trap 2 resolution B: omitting unchanged arm segments from both `parts` and `hides` keeps the base arm and builds green.
    const keepBaseArmCfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((keepBaseArmCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).full = 'full_b_wide';
    ((keepBaseArmCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).parts = [
      'topwear',
      'bottomwear',
      'shoes',
    ];
    ((keepBaseArmCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).hides = ['hairpin'];
    writeFileSync(join(outfitDir, 'keep_base_arm_config.json'), `${JSON.stringify(keepBaseArmCfg, null, 2)}\n`);
    const keepBaseArmRun = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_keep_arm'), 'keep_base_arm_config.json'));

    // Trap 3: missing layer (`ASSEMBLE_ALT_INPUT_PRESENT`) and wrong canvas (`ASSEMBLE_ALT_CANVAS_SIZE`).
    writeRun(
      join(outfitDir, 'full_b_missing'),
      outfitBFull.filter((l) => l.name !== 'footwear'),
    );
    const trap3Cfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap3Cfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).full = 'full_b_missing';
    writeFileSync(join(outfitDir, 'trap_missing_layer.json'), `${JSON.stringify(trap3Cfg, null, 2)}\n`);
    const trap3Run = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t3'), 'trap_missing_layer.json'));

    writeFileSync(
      join(outfitDir, 'painting_b_64.png'),
      encodePngBytes(makeFlatPainting(64, 64, outfitCAlt)),
    );
    const trap4Cfg = JSON.parse(JSON.stringify(outfitCombinedCfg)) as Record<string, unknown>;
    ((trap4Cfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0]).source = 'painting_b_64.png';
    writeFileSync(join(outfitDir, 'trap_canvas_size.json'), `${JSON.stringify(trap4Cfg, null, 2)}\n`);
    const trap4Run = runBuildCli(buildArgs(outfitDir, join(outfitDir, 'out_t4'), 'trap_canvas_size.json'));

    say(
      'BU173_OUTFIT_TRANSACTION_KEEPS_BONES_DRAWN_FACE_AXIS_IDLE_RE_RUNS_CLOTHING_MESH_COMPOSES_VISEMES_AND_REFUSES_SLEEVE_TRAPS',
      outfitBaseRun.status === 0 &&
        outfitCombinedRun.status === 0 &&
        outfitCheckSetRun.status === 0 &&
        shaBonesBase.length === 64 &&
        shaBonesBase === shaBonesComb &&
        shaAxesBase === shaAxesComb &&
        shaIdleBase === shaIdleComb &&
        shaSkirtBase === shaSkirtComb &&
        shaSkirtOutfitB !== shaSkirtBase &&
        baseSkirtV === 24 &&
        baseSkirtT === 30 &&
        altSkirtV === 30 &&
        altSkirtT === 40 &&
        outfitDocText.includes(shaBonesBase) &&
        outfitDocText.includes(shaAxesBase) &&
        outfitDocText.includes(shaIdleBase) &&
        outfitDocText.includes(shaSkirtBase) &&
        outfitDocText.includes(shaSkirtOutfitB) &&
        outfitDocText.includes('CONFIG_LIMB_SET_JOINTS') &&
        outfitDocText.includes('ASSEMBLE_PART_OPAQUE') &&
        outfitDocText.includes('ASSEMBLE_LIMB_PIXELS') &&
        outfitDocText.includes('ASSEMBLE_LIMB_JOINT_ON_ART') &&
        outfitDocText.includes('ASSEMBLE_ALT_INPUT_PRESENT') &&
        outfitDocText.includes('ASSEMBLE_ALT_CANVAS_SIZE') &&
        disjointCommutes &&
        overlapPrecedenceHolds &&
        trap1Run.status === 1 &&
        trap1Run.out.includes('FAIL  CONFIG_LIMB_SET_JOINTS:') &&
        trap1HidesRun.status === 1 &&
        trap1HidesRun.out.includes('FAIL  CONFIG_LIMB_SET_JOINTS:') &&
        trap2OpaqueRun.status === 1 &&
        trap2OpaqueRun.out.includes('FAIL  ASSEMBLE_PART_OPAQUE:') &&
        trap2PixelsRun.status === 1 &&
        trap2PixelsRun.out.includes('FAIL  ASSEMBLE_LIMB_PIXELS:') &&
        trap2Run.status === 1 &&
        trap2Run.out.includes('FAIL  ASSEMBLE_LIMB_JOINT_ON_ART:') &&
        keepBaseArmRun.status === 0 &&
        trap3Run.status === 1 &&
        trap3Run.out.includes('FAIL  ASSEMBLE_ALT_INPUT_PRESENT:') &&
        trap4Run.status === 1 &&
        trap4Run.out.includes('FAIL  ASSEMBLE_ALT_CANVAS_SIZE:'),
      `base exit ${outfitBaseRun.status}, combined exit ${outfitCombinedRun.status}, check --set outfit_b exit ${outfitCheckSetRun.status}; kept sha256 match (bones=${shaBonesBase.slice(0, 12)}, axes=${shaAxesBase.slice(0, 12)}, idle=${shaIdleBase.slice(0, 12)}, baseSkirt=${shaSkirtBase.slice(0, 12)} ${baseSkirtV}v/${baseSkirtT}t vs outfit_b_bottomwear=${shaSkirtOutfitB.slice(0, 12)} ${altSkirtV}v/${altSkirtT}t); disjointCommutes=${disjointCommutes}, overlapPrecedence=${overlapPrecedenceHolds}; traps: partial limb exit ${trap1Run.status}, hides limb exit ${trap1HidesRun.status}, speck sleeve exit ${trap2OpaqueRun.status}, wrist-only sleeve exit ${trap2PixelsRun.status}, elbow-gap sleeve exit ${trap2Run.status} (keep base arm exit ${keepBaseArmRun.status}), missing layer exit ${trap3Run.status}, canvas size exit ${trap4Run.status}`,
      'issue #474: the Outfit alternates section of docs/AUTHORING.md records the outfit transaction — base bones, drawn rest rotations, faceAxis, idle motion and base attachments stay byte-identical while clothing regions, limb cuts and skirt meshes re-run on the second painting, compose with viseme/gesture sets, and refuse partial/hidden limb coverage or swallowed wide sleeves by name',
    );

    // BU174–BU177 — issue #539: an alternate set that gives `skeleton` is cut at the skeleton's own joint positions, not at
    // base-length joints posed to its angles. The fixture is BU172's base with a right leg added: chain `leg_r` (34, 28) ->
    // (34, 40), tip (34, 52), a `foot_r` bone at the ankle (34, 52) under `leg_r1`, and limb `leg_r` = `thigh_r` / `shin_r`
    // from `legwear` [31, 37) x [28, 52), `foot_r` from `author:shoe_r` [31, 41) x [52, 57). The set `run` repaints the
    // leg with the shin at half its length: `legwear` [31, 37) x [28, 46), the foot [31, 42) x [46, 50), and a skeleton
    // whose every point is the base's but the ankle, at (34, 46). The torso it is registered by is r_shoulder on `arm_r0`
    // (15, 26) and r_hip on `leg_r0` (34, 28), both the base's — the identity, offset [0, 0] and scale 1.
    const skDir = join(dir, 'skeleton-lengths-539');
    const skBaseCfg = JSON.parse(JSON.stringify(gestBaseCfg)) as Record<string, unknown>;
    const skAss = skBaseCfg.assemble as Record<string, unknown>;
    skAss.plan = [...(skAss.plan as Array<[string, string, string]>), ['leg', 'full', 'legwear'], ['shoe_r', 'full', 'author:shoe_r']];
    skBaseCfg.bones = [
      ...(skBaseCfg.bones as Array<Record<string, unknown>>),
      { chain: 'leg_r', parent: 'chest', points: [[34, 28], [34, 40]], tip: [34, 52] },
      { name: 'foot_r', parent: 'leg_r1', at: [34, 52] },
    ];
    skBaseCfg.limbs = {
      ...(skBaseCfg.limbs as Record<string, unknown>),
      leg_r: {
        segments: [
          { part: 'thigh_r', from: 'leg', bone: 'leg_r0' },
          { part: 'shin_r', from: 'leg', bone: 'leg_r1', joint: 'knee' },
          { part: 'foot_r', from: 'shoe_r', bone: 'foot_r', joint: 'ankle' },
        ],
      },
    };
    skBaseCfg.regions = { ...(skBaseCfg.regions as Record<string, string>), thigh_r: 'leg_r0', shin_r: 'leg_r1', foot_r: 'foot_r' };
    const skBaseFull: RunLayerSpec[] = [
      ...baseArmFull,
      { name: 'legwear', depth: 0.2, rects: [{ x0: 31, y0: 28, x1: 37, y1: 52, colour: C }] },
      { name: 'author:shoe_r', depth: 0.2, rects: [{ x0: 31, y0: 52, x1: 41, y1: 57, colour: C }] },
    ];
    const runFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.2, rects: [{ x0: 31, y0: 28, x1: 37, y1: 46, colour: C }] },
      { name: 'author:shoe_r', depth: 0.2, rects: [{ x0: 31, y0: 46, x1: 42, y1: 50, colour: C }] },
    ];
    // The base figure's body-18 points on the 64x64 rig (the skeleton file's canvas, so its scale to the rig is 1).
    const basePose: Record<string, [number, number]> = {
      nose: [20, 14], neck: [20, 24], r_shoulder: [15, 26], r_elbow: [15, 34], r_wrist: [15, 42], l_shoulder: [25, 26], l_elbow: [25, 34], l_wrist: [25, 42],
      r_hip: [34, 28], r_knee: [34, 40], r_ankle: [34, 52], l_hip: [40, 28], l_knee: [40, 40], l_ankle: [40, 52], r_eye: [18, 12], l_eye: [22, 12], r_ear: [16, 13], l_ear: [24, 13],
    };
    const poseFile = (over: Record<string, [number, number]>, map: (p: [number, number]) => [number, number] = (p) => p): string =>
      `${JSON.stringify({ width: 64, height: 64, points: Object.fromEntries(Object.entries({ ...basePose, ...over }).map(([k, p]) => [k, map(p)])) }, null, 2)}\n`;
    const runSet = { name: 'run', source: 'painting.png', full: 'full_run', head: 'head', parts: ['thigh_r', 'shin_r', 'foot_r'], skeleton: 'run_pose.json' };
    const writeSkFixture = (at: string, alternates: Array<Record<string, unknown>>, runs: Record<string, RunLayerSpec[]>, files: Record<string, string>): void => {
      const c = JSON.parse(JSON.stringify(skBaseCfg)) as Record<string, unknown>;
      (c.assemble as Record<string, unknown>).alternates = alternates;
      writeAssembleFixture(at, c, undefined, { full: skBaseFull, head: HEAD_LAYERS });
      for (const [name, layers] of Object.entries(runs)) writeRun(join(at, name), layers);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text);
    };

    // Bar 1: the shin at half its base length builds green, and check --all-sets reads the set's seam at setup pose.
    const shinDir = join(skDir, 'shin-half');
    writeSkFixture(shinDir, [runSet], { full_run: runFull }, { 'run_pose.json': poseFile({ r_ankle: [34, 46] }) });
    const shinOut = join(shinDir, 'out');
    const shinRun = runBuildCli([...buildArgs(shinDir, shinOut), '--all-sets']);
    const shinSets = readJsonFile(join(shinOut, 'rig', 'sets.json')) as { sets?: Record<string, { drawnLength?: Record<string, number>; registration?: unknown }> } | null;
    const shinEntry = shinSets?.sets?.run;
    const shinParts = existsSync(join(shinOut, 'parts.json')) ? readParts(join(shinOut, 'parts.json')) : null;
    const shinAlt = shinParts?.alternates?.find((a) => a.name === 'run');
    const shinSeamLine = shinRun.out.split('\n').find((l) => l.startsWith('[check]   seam (run): setup pose at ')) ?? '';
    const shinCheck = readJsonFile(join(shinOut, 'check', 'check.json')) as { sets?: Record<string, { PASS?: boolean; seam_px_over_40?: number; seam_mean?: number }> } | null;
    const shinFoot = shinAlt?.records.find((r) => r.name === 'foot_r');
    say(
      'BU174_SKELETON_SET_WITH_A_HALF_LENGTH_SHIN_CUTS_AT_ITS_OWN_JOINTS_AND_HOLDS_THE_SEAM',
      shinRun.status === 0 &&
        JSON.stringify(shinEntry?.drawnLength) === '{"leg_r0":1,"leg_r1":0.5}' &&
        JSON.stringify(shinEntry?.registration) === '{"offset":[0,0],"scale":1}' &&
        JSON.stringify(shinAlt?.drawnLength) === '{"leg_r0":1,"leg_r1":0.5}' &&
        JSON.stringify(shinAlt?.registration) === '{"offset":[0,0],"scale":1}' &&
        shinSeamLine.includes(' 0 px over 40, 0.00 rig px') &&
        shinCheck?.sets?.run?.PASS === true &&
        shinFoot !== undefined &&
        // The painted foot runs rows 46–49 and the box's bottom holds there; since #557 the ankle cap is filled from the
        // shin's layer above the cut, so the box starts 5 rows higher (41), where it started at 46 before.
        shinFoot.y === 41 &&
        shinFoot.y + shinFoot.h === 50,
      `build --all-sets exit ${shinRun.status}; sets.json run.drawnLength ${JSON.stringify(shinEntry?.drawnLength ?? null)}, registration ${JSON.stringify(shinEntry?.registration ?? null)}; parts.json run.drawnLength ${JSON.stringify(shinAlt?.drawnLength ?? null)}; run_foot_r box ${shinFoot === undefined ? 'absent' : `${shinFoot.w}x${shinFoot.h} @ ${shinFoot.x},${shinFoot.y}`}; ${shinSeamLine.trim() || 'no seam (run) line'}; check.json sets.run.PASS ${String(shinCheck?.sets?.run?.PASS ?? null)}`,
      'issue #539, bar 1: a set whose skeleton draws the shin at 0.5 of its base length is cut at the skeleton\'s knee and ankle, records drawnLength and registration in sets.json and parts.json, and its setup pose matches its own painting within the seam bar',
    );

    // Bar 3: the same fixture through the rule before #539 (angles from the skeleton, lengths from the base) puts the ankle
    // at (34, 52), 2 px below the painted foot's last row: ASSEMBLE_LIMB_JOINT_ON_ART on the foot, nothing written.
    const angOut = join(shinDir, 'out-angles');
    const angStage = (placement: 'skeleton' | 'angles', out: string): PartsError | null =>
      refusals(() =>
        assembleStage(
          { source: join(shinDir, 'painting.png'), full: join(shinDir, 'full'), head: join(shinDir, 'head'), config: join(shinDir, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, altPlacement: placement },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          () => undefined,
        ),
      );
    const angRefusal = angStage('angles', angOut);
    const skInProc = angStage('skeleton', join(shinDir, 'out-skeleton'));
    const angFoot = angRefusal?.problems.find((q) => q.code === 'ASSEMBLE_LIMB_JOINT_ON_ART');
    say(
      'BU175_THE_ANGLE_ONLY_PLACEMENT_REFUSES_THE_HALF_LENGTH_SHIN_AT_THE_ANKLE',
      angFoot !== undefined &&
        angFoot.object.startsWith('config.limbs.leg_r.segments[2] (joint "ankle", part "foot_r")') &&
        angFoot.object.endsWith('(alternate set "run")') &&
        angFoot.detail.includes('origin at [34, 52]') &&
        entries(angOut).length === 0 &&
        skInProc === null &&
        existsSync(join(shinDir, 'out-skeleton', 'parts', 'run_foot_r.png')),
      `altPlacement "angles": ${angRefusal === null ? 'assembles' : angRefusal.problems.map((q) => `${q.code} ${q.object}: ${q.detail.slice(0, 120)}`).join(' | ')}; out entries ${entries(angOut).length}; altPlacement "skeleton" in-process: ${skInProc === null ? 'assembles' : skInProc.problems.map((q) => q.code).join(', ')}`,
      'issue #539, bar 3: the mutant that drops the per-segment length (the placement before #539, a test-only parameter of assembleStage) refuses the same set again at the ankle by ASSEMBLE_LIMB_JOINT_ON_ART and writes nothing',
    );

    // Bar 4: the set's skeleton shifted +20 px in x and scaled 1.2 about the canvas origin (p -> 1.2 (p + [20, 0])) is
    // refused by name before any joint, with what the painting would need: scale 1 / 1.2 = 0.833333 and, onto the base
    // torso's midpoint (24.5, 27), offset [24.5, 27] - (1 / 1.2) * 1.2 * [44.5, 27] = [-20, 0].
    const regDir = join(skDir, 'unregistered');
    writeSkFixture(regDir, [runSet], { full_run: runFull }, { 'run_pose.json': poseFile({ r_ankle: [34, 46] }, (p) => [1.2 * (p[0] + 20), 1.2 * p[1]]) });
    const regRun = runBuildCli(buildArgs(regDir, join(regDir, 'out')));
    const regLine = regRun.out.split('\n').find((l) => l.includes('FAIL  ASSEMBLE_ALT_SKELETON_REGISTERED:')) ?? '';
    say(
      'BU176_A_SKELETON_SET_FRAMED_OFF_THE_BASE_TORSO_IS_REFUSED_WITH_THE_OFFSET_AND_SCALE_IT_NEEDS',
      regRun.status === 1 &&
        regLine.includes('(alternate set "run")') &&
        regLine.includes('offset [-20, 0] rig px and scale 0.833333') &&
        !regRun.out.includes('ASSEMBLE_LIMB_JOINT_ON_ART') &&
        entries(join(regDir, 'out')).length === 0 &&
        shinRun.status === 0,
      `shifted and scaled skeleton exit ${regRun.status}, out entries ${entries(join(regDir, 'out')).length}: ${regLine.replace(/^.*FAIL {2}/, '').replace(regDir, '<dir>').slice(0, 260)}; the registered set (bar 1) exit ${shinRun.status}`,
      'issue #539, bar 4: a painting framed off the base figure is refused by ASSEMBLE_ALT_SKELETON_REGISTERED, naming the offset and scale it would need, before its first joint, writing nothing; the same set registered on the base torso builds green',
    );

    // Bar 2: BU172's wave as a skeleton set whose segment lengths equal the base's — r_elbow at (15 + 8 cos 30°, 30) and
    // r_wrist 8 px on, the hand link (not in the skeleton table) at drawn 30 — cuts the same bytes as the drawn-only set.
    // Measured as equality with the drawn path: the same art and the same joints write the same wave_* PNGs, rig.json
    // and sets.json (less the two keys only a skeleton set writes). A second skeleton set gives drawn for arm_r2 alone:
    // its PNGs are the same, its sets.json drawn reads arm_r0 at -30.000001, the skeleton's 6-place points read back.
    const ex = 15 + 8 * Math.cos(Math.PI / 6);
    const wavePose = poseFile({ r_elbow: [ex, 30], r_wrist: [ex + 8, 30] });
    const waveSetBase = { name: 'wave', source: 'painting.png', full: 'full_wave', head: 'head', parts: ['upperarm_r', 'forearm_r', 'hand_r'] };
    const eqBuild = (label: string, extra: Record<string, unknown>): { run: { status: number; out: string }; out: string } => {
      const at = join(skDir, label);
      writeSkFixture(at, [{ ...waveSetBase, ...extra }], { full_wave: waveArmFull }, { 'wave_pose.json': wavePose });
      const out = join(at, 'out');
      return { run: runBuildCli(buildArgs(at, out)), out };
    };
    const eqDrawn = eqBuild('wave-drawn', { drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 } });
    const eqSkel = eqBuild('wave-skeleton', { skeleton: 'wave_pose.json', drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 } });
    const eqSkelHand = eqBuild('wave-skeleton-hand', { skeleton: 'wave_pose.json', drawn: { arm_r2: 30 } });
    const digest = (path: string): string => (existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12) : 'absent');
    const wavePngs = ['wave_upperarm_r.png', 'wave_forearm_r.png', 'wave_hand_r.png'];
    const pngDigests = (out: string): string[] => wavePngs.map((f) => digest(join(out, 'parts', f)));
    const setsLess = (out: string): string => {
      const doc = readJsonFile(join(out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null;
      for (const e of Object.values(doc?.sets ?? {})) {
        delete e.drawnLength;
        delete e.registration;
      }
      return JSON.stringify(doc);
    };
    const eqSkelEntry = (readJsonFile(join(eqSkel.out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null)?.sets?.wave;
    const eqHandEntry = (readJsonFile(join(eqSkelHand.out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null)?.sets?.wave;
    const dDrawn = pngDigests(eqDrawn.out);
    const dSkel = pngDigests(eqSkel.out);
    const dHand = pngDigests(eqSkelHand.out);
    say(
      'BU177_A_SKELETON_SET_AT_THE_BASE_LENGTHS_CUTS_THE_SAME_BYTES_AS_THE_DRAWN_SET',
      eqDrawn.run.status === 0 &&
        eqSkel.run.status === 0 &&
        eqSkelHand.run.status === 0 &&
        dDrawn.every((d) => d !== 'absent') &&
        JSON.stringify(dSkel) === JSON.stringify(dDrawn) &&
        JSON.stringify(dHand) === JSON.stringify(dDrawn) &&
        digest(join(eqSkel.out, 'rig', 'rig.json')) === digest(join(eqDrawn.out, 'rig', 'rig.json')) &&
        setsLess(eqSkel.out) === setsLess(eqDrawn.out) &&
        JSON.stringify(eqSkelEntry?.drawnLength) === '{"arm_r0":1,"arm_r1":1}' &&
        JSON.stringify(eqHandEntry?.drawnLength) === '{"arm_r0":1,"arm_r1":1}' &&
        (eqHandEntry?.drawn as Record<string, number> | undefined)?.arm_r0 === -30.000001,
      `exits drawn ${eqDrawn.run.status} / skeleton ${eqSkel.run.status} / skeleton+hand ${eqSkelHand.run.status}; wave PNG sha256[:12] drawn ${dDrawn.join(' ')} | skeleton ${dSkel.join(' ')} | skeleton+hand ${dHand.join(' ')}; rig.json drawn ${digest(join(eqDrawn.out, 'rig', 'rig.json'))} skeleton ${digest(join(eqSkel.out, 'rig', 'rig.json'))}; sets.json less drawnLength/registration equal ${setsLess(eqSkel.out) === setsLess(eqDrawn.out)}; drawnLength ${JSON.stringify(eqSkelEntry?.drawnLength ?? null)}; skeleton+hand drawn ${JSON.stringify(eqHandEntry?.drawn ?? null)}`,
      'issue #539, bar 2: a skeleton set whose segment lengths are the base\'s writes the bytes the drawn-only set at the same angles writes — part PNGs, rig.json, and sets.json but for drawnLength (each 1) and registration',
    );
    // Issue #543: BU172's arm-only base has no hip anchor; the declared neck-to-arm origin supplies registration.
    const anchoredBuild = (label: string, anchor: boolean, neck: [number, number]): { run: { status: number; out: string }; out: string } => {
      const at = join(skDir, label);
      const cfg = structuredClone(gestBaseCfg);
      (cfg.assemble as Record<string, unknown>).alternates = [{ ...waveSetBase, skeleton: 'wave_pose.json', drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 }, ...(anchor ? { anchor: { neck: 'arm_r0' } } : {}) }];
      writeAssembleFixture(at, cfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
      writeRun(join(at, 'full_wave'), waveArmFull);
      writeFileSync(join(at, 'wave_pose.json'), poseFile({ neck, r_elbow: [ex, 30], r_wrist: [ex + 8, 30] }));
      const out = join(at, 'out');
      return { run: runCli(buildArgs(at, out)), out };
    };
    const anchored = anchoredBuild('anchor-one', true, [15.5, 26]);
    const unanchored = anchoredBuild('anchor-missing', false, [15.5, 26]);
    const offAnchor = anchoredBuild('anchor-off', true, [17, 26]);
    const anchorRegistration = (readJsonFile(join(anchored.out, 'rig', 'sets.json')) as { sets?: { wave?: { registration?: unknown } } } | null)?.sets?.wave?.registration;
    say('BU698_AN_ARM_ONLY_SKELETON_SET_USES_ITS_DECLARED_ANCHOR_AND_REFUSES_MISSING_OR_OFF_ANCHORS',
      noGestRun.status === 0 && eqSkel.run.status === 0 && anchored.run.status === 0 && JSON.stringify(anchorRegistration) === '{"offset":[-0.5,0],"scale":1}' &&
        unanchored.run.status === 1 && unanchored.run.out.includes('ASSEMBLE_ALT_SKELETON_REGISTERED') && unanchored.run.out.includes("torso's bottom") && entries(unanchored.out).length === 0 &&
        offAnchor.run.status === 1 && offAnchor.run.out.includes('ASSEMBLE_ALT_SKELETON_REGISTERED') && offAnchor.run.out.includes('offset [-2, 0] rig px and scale 1') && entries(offAnchor.out).length === 0,
      `canonical arm-only base ${noGestRun.status}, torso skeleton ${eqSkel.run.status}; anchored ${anchored.run.status}, sets.json registration ${JSON.stringify(anchorRegistration)}; missing ${unanchored.run.status}; displaced ${offAnchor.run.status}: ${offAnchor.run.out.split('\n').find((l) => l.includes('ASSEMBLE_ALT_SKELETON_REGISTERED'))?.trim() ?? 'no registration refusal'}`,
      'issue #543: one declared anchor reads offset and holds scale at 1, an arm-only skeleton set builds through the existing gate; no anchor and an offset over the existing bar refuse before any output; BU174 and BU177 retain the torso controls');

    // BU190–BU192 — issue #587: a subset set's limb part takes no pixel a base part it does not replace covers at
    // setup. The fixture, at scale 1 (a run pixel is a rig pixel): shorts `bottomwear` [20, 44) x [8, 20) (24 x 12 =
    // 288 px), a region on `hip`, drawn after the legs; the base's `legwear` holds the two legs from row 20 down,
    // [22, 30) and [34, 42) x [20, 50), so the base thighs hold none of the shorts' area. Each set's `legwear` holds its
    // one leg from row 10 (See-through's synthesised thigh top), straight, or with the shin folded out sideways
    // (`drawn` leg_l1 0, leg_r1 180), and carries the leg's two parts but not `bottomwear`. Each set thigh's top,
    // [x0, x0 + 8) x [10, 20), lies inside the shorts: 8 x 10 = 80 px, under the rule before #587 and excluded by it.
    const shortsDir = join(dir, 'shorts-sets');
    const NAVY_SHORTS: [number, number, number] = [NAVY[0], NAVY[1], NAVY[2]];
    const shortsLayer: RunLayerSpec = { name: 'bottomwear', depth: 0.4, rects: [{ x0: 20, y0: 8, x1: 44, y1: 20, colour: NAVY_SHORTS }] };
    const shortsSets: Array<{ name: string; parts: string[]; rects: Array<[number, number, number, number]>; drawn?: Record<string, number> }> = [
      { name: 'straight_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 50]] },
      { name: 'fold_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 34], [42, 26, 58, 34]], drawn: { leg_l1: 0 } },
      { name: 'straight_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 50]] },
      { name: 'fold_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 34], [6, 26, 22, 34]], drawn: { leg_r1: 180 } },
    ];
    const SHORTS_THIGH_PX = 8 * 10;
    const shortsPainting = newRaster(SOURCE_SIDE, SOURCE_SIDE);
    for (let y = 0; y < SOURCE_SIDE; y++) {
      for (let x = 0; x < SOURCE_SIDE; x++) {
        // The shorts at source px (2 source px per rig px), the rest the layers' colour.
        const c = x >= 40 && x < 88 && y >= 16 && y < 40 ? NAVY_SHORTS : C;
        shortsPainting.data.set([c[0], c[1], c[2], 255], (y * SOURCE_SIDE + x) * 4);
      }
    }
    const shortsConfig = (carry: boolean, withSets = true): Record<string, unknown> => {
      const c = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['bottomwear', 'full', 'bottomwear']], extend: [] });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 20] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 50] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 50] },
      ];
      c.limbs = {
        leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' }] },
        leg_l: { segments: [{ part: 'thigh_l', from: 'legs', bone: 'leg_l0' }, { part: 'shin_l', from: 'legs', bone: 'leg_l1', joint: 'knee' }] },
      };
      c.regions = { bottomwear: 'hip', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      // Issue #995: the shorts ride `hip`, which turns with the legs under it, whole: a fitted garment, declared so
      // (`writeFittedShorts` writes the file beside the config), not cloth TIP_OVER_ROOT would read 0 / 0 against `hip`.
      c.requirements = SHORTS_FITTED;
      if (withSets) {
        (c.assemble as Record<string, unknown>).alternates = shortsSets.map((q) => ({
          name: q.name,
          source: 'painting.png',
          full: `full_${q.name}`,
          head: 'head',
          parts: carry ? [...q.parts, 'bottomwear'] : q.parts,
          ...(q.drawn === undefined ? {} : { drawn: q.drawn }),
        }));
      }
      return c;
    };
    const SHORTS_FITTED = 'fitted.json';
    const writeFittedShorts = (d: string): void => writeFileSync(join(d, SHORTS_FITTED), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['bottomwear'] }, null, 2)}\n`);
    const shortsFixture = (name: string, cfg: Record<string, unknown>, carry = false): string => {
      const d = join(shortsDir, name);
      writeAssembleFixture(d, cfg, shortsPainting, { full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer], head: HEAD_LAYERS });
      writeFittedShorts(d);
      // #637: this exclusion control has only the base's cover; a carried cover stays in the set.
      for (const q of shortsSets) writeRun(join(d, `full_${q.name}`), [{ name: 'legwear', depth: 0.6, rects: q.rects.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: C })) }, ...(carry ? [shortsLayer] : [])]);
      return d;
    };
    /** Per part PNG under `out`'s parts.json (base parts and every set's), its pixels above alpha 8 inside the base shorts' pixels above alpha 8. */
    const inShorts = (out: string): Map<string, number> => {
      const got = new Map<string, number>();
      if (!existsSync(join(out, 'parts.json'))) return got;
      const pf = readParts(join(out, 'parts.json'));
      const [rw] = pf.rig_size;
      const sw = pf.parts.find((p) => p.name === 'bottomwear');
      if (sw === undefined) return got;
      const swImg = readPng(join(out, 'parts', 'bottomwear.png'));
      const area = new Set<number>();
      for (let y = 0; y < swImg.height; y++) for (let x = 0; x < swImg.width; x++) if (swImg.data[(y * swImg.width + x) * 4 + 3] > 8) area.add((y + sw.y) * rw + x + sw.x);
      const held = (file: string, rec: { x: number; y: number }): number => {
        const img = readPng(file);
        let n = 0;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 8 && area.has((y + rec.y) * rw + x + rec.x)) n++;
        return n;
      };
      for (const p of pf.parts) if (p.name !== 'bottomwear') got.set(p.name, held(join(out, 'parts', `${p.name}.png`), p));
      for (const a of pf.alternates ?? []) for (const p of a.records) got.set(`${a.name}_${p.name}`, held(join(out, 'parts', `${a.name}_${p.name}.png`), p));
      return got;
    };
    const setThighs = shortsSets.map((q) => `${q.name}_${q.parts[0]}`);
    const shortsLint = (out: string): string[] => out.split('\n').filter((l) => /^\[assemble\] {3}LINT set "/.test(l)).map((l) => l.replace(/^\[assemble\] /, '').trim());
    const expectedLint = shortsSets.map((q) => `LINT set "${q.name}" ${q.parts[0]}: ${SHORTS_THIGH_PX} px under bottomwear excluded`);

    const shortsGreenDir = shortsFixture('green', shortsConfig(false));
    const shortsGreenOut = join(shortsGreenDir, 'out');
    const shortsGreen = runBuildCli([...buildArgs(shortsGreenDir, shortsGreenOut), '--all-sets']);
    const shortsBaseDir = shortsFixture('no-sets', shortsConfig(false, false));
    const shortsBaseOut = join(shortsBaseDir, 'out');
    const shortsBase = runBuildCli(buildArgs(shortsBaseDir, shortsBaseOut));
    const greenHeld = inShorts(shortsGreenOut);
    const greenCheck = existsSync(join(shortsGreenOut, 'check', 'check.json'))
      ? (readJsonFile(join(shortsGreenOut, 'check', 'check.json')) as { PASS?: boolean; sets?: Record<string, { PASS?: boolean }> })
      : null;
    const baseNames = ['thigh_r', 'shin_r', 'thigh_l', 'shin_l', 'bottomwear'];
    const basePngSame = baseNames.every(
      (n) => existsSync(join(shortsGreenOut, 'parts', `${n}.png`)) && existsSync(join(shortsBaseOut, 'parts', `${n}.png`)) && digest(join(shortsGreenOut, 'parts', `${n}.png`)) === digest(join(shortsBaseOut, 'parts', `${n}.png`)),
    );
    const baseRecordsSame =
      existsSync(join(shortsGreenOut, 'parts.json')) &&
      existsSync(join(shortsBaseOut, 'parts.json')) &&
      JSON.stringify(readParts(join(shortsGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(shortsBaseOut, 'parts.json')).parts);
    say(
      'BU190_A_SUBSET_LEG_SET_TAKES_NONE_OF_THE_SHORTS_THE_BASE_DRAWS_OVER_IT_AND_THE_LINT_COUNTS_WHAT_IT_EXCLUDED',
      shortsGreen.status === 0 &&
        shortsBase.status === 0 &&
        setThighs.every((t) => greenHeld.get(t) === 0) &&
        ['thigh_r', 'thigh_l'].every((t) => greenHeld.get(t) === 0) &&
        JSON.stringify(shortsLint(shortsGreen.out)) === JSON.stringify(expectedLint) &&
        greenCheck?.PASS === true &&
        shortsSets.every((q) => greenCheck.sets?.[q.name]?.PASS === true) &&
        basePngSame &&
        baseRecordsSame,
      `exit ${shortsGreen.status} (no-sets ${shortsBase.status}); px in the shorts' area: ${[...greenHeld].map(([k, v]) => `${k} ${v}`).join(', ')}; LINT: ${shortsLint(shortsGreen.out).join(' | ') || 'none'}; check --all-sets PASS ${greenCheck?.PASS} (${shortsSets.map((q) => `${q.name} ${greenCheck?.sets?.[q.name]?.PASS}`).join(', ')}); base PNGs equal to the no-sets build: ${basePngSame}; base records equal: ${baseRecordsSame}`,
      'issue #587, bar 1: the shorts are the base\'s bottomwear, drawn over the set\'s thigh slot, so a set thigh that also holds them draws them twice and moves them with the thigh; every set thigh holds 0 of the shorts\' area where the rule before #587 put 8 x 10 = 80 px, the LINT names the 80 excluded per set, check --all-sets is green, and the base\'s parts are the bytes a build with no set writes',
    );

    // Bar 1's mutant: the rule before #587 (a test-only parameter of assembleStage) puts the 80 px back in every set thigh and prints no LINT.
    const shortsStage = (d: string, out: string, rule: 'base' | 'none'): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setExclusion: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const mutOut = join(shortsGreenDir, 'out-none');
    const mut = shortsStage(shortsGreenDir, mutOut, 'none');
    const mutHeld = inShorts(mutOut);
    say(
      'BU191_THE_MUTANT_THAT_SKIPS_THE_EXCLUSION_PUTS_THE_80_PX_OF_SHORTS_BACK_IN_EVERY_SET_THIGH',
      mut.failed === null && setThighs.every((t) => mutHeld.get(t) === SHORTS_THIGH_PX) && !mut.lines.some((l) => l.includes('LINT set "')),
      `setExclusion "none": ${mut.failed === null ? 'assembles' : mut.failed.problems.map((q) => q.code).join(', ')}; px in the shorts' area: ${setThighs.map((t) => `${t} ${mutHeld.get(t)}`).join(', ')} (${SHORTS_THIGH_PX} each by hand); LINT set lines ${mut.lines.filter((l) => l.includes('LINT set "')).length}`,
      'issue #587, bar 1: the count goes red when the exclusion is skipped — each set thigh holds its 8 x 10 thigh top inside the shorts again, BU190\'s 0 becomes 80',
    );

    // Bar 2: a set that carries bottomwear itself replaces the shorts, so nothing is excluded: its bytes are the rule before #587's.
    const carryDir = shortsFixture('carry', shortsConfig(true), true);
    const carryBase = shortsStage(carryDir, join(carryDir, 'out-base'), 'base');
    const carryNone = shortsStage(carryDir, join(carryDir, 'out-none'), 'none');
    const carryFiles = ['parts.json', 'painting_in_rig.png', ...baseNames.map((n) => join('parts', `${n}.png`)), ...shortsSets.flatMap((q) => [...q.parts, 'bottomwear'].map((n) => join('parts', `${q.name}_${n}.png`)))];
    const carryDiffer = carryFiles.filter((f) => !existsSync(join(carryDir, 'out-base', f)) || !existsSync(join(carryDir, 'out-none', f)) || digest(join(carryDir, 'out-base', f)) !== digest(join(carryDir, 'out-none', f)));
    const carryHeld = inShorts(join(carryDir, 'out-base'));
    say(
      'BU192_A_SET_THAT_CARRIES_THE_SHORTS_ITSELF_EXCLUDES_NOTHING_AND_WRITES_THE_BYTES_IT_WROTE_BEFORE',
      carryBase.failed === null && carryNone.failed === null && carryDiffer.length === 0 && setThighs.every((t) => carryHeld.get(t) === SHORTS_THIGH_PX) && !carryBase.lines.some((l) => l.includes('LINT set "')),
      `exclusion "base" ${carryBase.failed === null ? 'assembles' : carryBase.failed.problems.map((q) => q.code).join(', ')}, "none" ${carryNone.failed === null ? 'assembles' : carryNone.failed.problems.map((q) => q.code).join(', ')}; ${carryFiles.length} file(s) compared, differing: ${carryDiffer.join(', ') || 'none'}; set thighs in the shorts' area: ${setThighs.map((t) => `${t} ${carryHeld.get(t)}`).join(', ')}; LINT set lines ${carryBase.lines.filter((l) => l.includes('LINT set "')).length}`,
      'issue #587, bar 2: the rule is positional — under a base part the set does not carry — so a set that replaces bottomwear keeps its thigh top under its own shorts, byte for byte as before',
    );

    // BU200–BU203 — issue #588: a subset leg set cut from a layer that holds both legs keeps only the island its
    // limb's joints fall on. The fixture is #587's (scale 1, the shorts, the base's two legs from row 20, the same
    // bones and limbs), but every set's `legwear` holds BOTH legs, each from row 10: the set's own leg straight or
    // folded as in #587, and the other leg straight, [22, 30) or [34, 42) x [10, 50). The two legs are 4 px apart, so
    // the layer holds 2 islands (8-connected, alpha above 8). A set names one limb (leg_r or leg_l), so the rule
    // before #588 put every pixel of the layer on that limb: each set part held a piece of both legs.
    const islandDir = join(dir, 'island-sets');
    const islandSets: Array<{ name: string; parts: string[]; rects: Array<[number, number, number, number]>; drawn?: Record<string, number> }> = [
      { name: 'straight_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 50], [22, 10, 30, 50]] },
      { name: 'fold_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 34], [42, 26, 58, 34], [22, 10, 30, 50]], drawn: { leg_l1: 0 } },
      { name: 'straight_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 50], [34, 10, 42, 50]] },
      { name: 'fold_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 34], [6, 26, 22, 34], [34, 10, 42, 50]], drawn: { leg_r1: 180 } },
    ];
    const islandConfig = (sets: typeof islandSets): Record<string, unknown> => {
      const c = shortsConfig(false, false);
      (c.assemble as Record<string, unknown>).alternates = sets.map((q) => ({
        name: q.name,
        source: 'painting.png',
        full: `full_${q.name}`,
        head: 'head',
        parts: q.parts,
        ...(q.drawn === undefined ? {} : { drawn: q.drawn }),
      }));
      return c;
    };
    const islandFixture = (name: string, sets: typeof islandSets): string => {
      const d = join(islandDir, name);
      writeAssembleFixture(d, islandConfig(sets), shortsPainting, { full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer], head: HEAD_LAYERS });
      writeFittedShorts(d);
      // #637's actual set-cover case is UC00; this island control retains #587's base-only footprint.
      for (const q of sets) writeRun(join(d, `full_${q.name}`), [{ name: 'legwear', depth: 0.6, rects: q.rects.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: C })) }]);
      return d;
    };
    /** Each set part PNG under `out`: its islands' areas (8-connected, alpha above 8), largest first. */
    const setIslands = (out: string, sets: typeof islandSets): Map<string, number[]> => {
      const got = new Map<string, number[]>();
      for (const q of sets) {
        for (const p of q.parts) {
          const f = join(out, 'parts', `${q.name}_${p}.png`);
          if (!existsSync(f)) continue;
          const img = readPng(f);
          const m = newMask(img.width, img.height);
          for (let i = 0; i < img.width * img.height; i++) m.data[i] = img.data[i * 4 + 3] > 8 ? 1 : 0;
          const cc = connectedComponents(m, 8);
          got.set(`${q.name}_${p}`, cc.stats.slice(1).map((s) => s.area).sort((a, b) => b - a));
        }
      }
      return got;
    };
    const islandFigures = (got: Map<string, number[]>): string => [...got].map(([k, v]) => `${k} [${v.join(', ')}]`).join(', ');
    const secondShare = (v: readonly number[]): number => (v.length < 2 ? 0 : v[1] / v[0]);

    const islandGreenDir = islandFixture('green', islandSets);
    const islandGreenOut = join(islandGreenDir, 'out');
    const islandGreen = runBuildCli([...buildArgs(islandGreenDir, islandGreenOut), '--all-sets']);
    const islandHeld = setIslands(islandGreenOut, islandSets);
    const islandGreenCheck = existsSync(join(islandGreenOut, 'check', 'check.json'))
      ? (readJsonFile(join(islandGreenOut, 'check', 'check.json')) as { PASS?: boolean; sets?: Record<string, { PASS?: boolean }> })
      : null;
    // By hand, the straight sets: the knee's joint line is the row y = 30, so a thigh takes rows 10..29 of both legs
    // (8 x 20 = 160 px each) and a shin rows 30..49 (160 each) and the knee's cap, the half-disc of radius 4 (half the
    // leg's 8 px) about the knee on the thigh's side: rows 29, 28, 27, 26 hold 8, 8, 6, 4 pixel centres within 4 of it,
    // 26 px. Each part keeps its own leg's and drops the other's. The folded sets: the other leg, 8 x 40 = 320 px, is
    // dropped between thigh and shin, and the two drops add up to it. Then #587's line: 8 x 10 = 80 px under the shorts.
    const KNEE_CAP_PX = 8 + 8 + 6 + 4;
    const islandLine = (set: string, part: string, joints: string, kept: number, dropped: number): string =>
      `LINT set "${set}" ${part}: legs holds 2 islands (8-connected, alpha above 8), kept the one under ${joints} (${kept} px), dropped 1 (${dropped} px)`;
    const islandLint = shortsLint(islandGreen.out);
    const straightLint = [
      islandLine('straight_l', 'thigh_l', 'leg_l0 [38, 10] and leg_l1 [38, 30]', 160, 160),
      islandLine('straight_l', 'shin_l', 'leg_l1 [38, 30]', 160 + KNEE_CAP_PX, 160),
      `LINT set "straight_l" thigh_l: ${SHORTS_THIGH_PX} px under bottomwear excluded`,
      islandLine('straight_r', 'thigh_r', 'leg_r0 [26, 10] and leg_r1 [26, 30]', 160, 160),
      islandLine('straight_r', 'shin_r', 'leg_r1 [26, 30]', 160 + KNEE_CAP_PX, 160),
      `LINT set "straight_r" thigh_r: ${SHORTS_THIGH_PX} px under bottomwear excluded`,
    ];
    const lintOf = (set: string): string[] => islandLint.filter((l) => l.startsWith(`LINT set "${set}" `));
    const droppedOf = (l: string): number => Number(/dropped 1 \((\d+) px\)$/.exec(l)?.[1] ?? NaN);
    const foldOk = (set: string, side: 'l' | 'r', knee: string, hip: string): boolean => {
      const ls = lintOf(set);
      return (
        ls.length === 3 &&
        ls[0].startsWith(`LINT set "${set}" thigh_${side}: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_${side}0 ${hip} and leg_${side}1 ${knee} (`) &&
        ls[1].startsWith(`LINT set "${set}" shin_${side}: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_${side}1 ${knee} (`) &&
        droppedOf(ls[0]) + droppedOf(ls[1]) === 8 * 40 &&
        ls[2] === `LINT set "${set}" thigh_${side}: ${SHORTS_THIGH_PX} px under bottomwear excluded`
      );
    };
    const islandBaseSame =
      baseNames.every((n) => existsSync(join(islandGreenOut, 'parts', `${n}.png`)) && digest(join(islandGreenOut, 'parts', `${n}.png`)) === digest(join(shortsBaseOut, 'parts', `${n}.png`))) &&
      existsSync(join(islandGreenOut, 'parts.json')) &&
      JSON.stringify(readParts(join(islandGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(shortsBaseOut, 'parts.json')).parts);
    say(
      'BU200_A_LEG_SET_CUT_FROM_A_TWO_LEG_LAYER_KEEPS_THE_ISLAND_UNDER_ITS_JOINTS_ONE_PER_PART_AND_THE_LINT_SAYS_SO_PER_PART',
      islandGreen.status === 0 &&
        islandHeld.size === 8 &&
        [...islandHeld.values()].every((v) => v.length === 1) &&
        JSON.stringify([...lintOf('straight_l'), ...lintOf('straight_r')]) === JSON.stringify(straightLint) &&
        foldOk('fold_l', 'l', '[38, 30]', '[38, 10]') &&
        foldOk('fold_r', 'r', '[26, 30]', '[26, 10]') &&
        islandGreenCheck?.PASS === true &&
        islandSets.every((q) => islandGreenCheck.sets?.[q.name]?.PASS === true) &&
        islandBaseSame,
      `exit ${islandGreen.status}; islands per set part (8-connected, alpha above 8, px): ${islandFigures(islandHeld)}; LINT: ${islandLint.join(' | ') || 'none'}; check --all-sets PASS ${islandGreenCheck?.PASS} (${islandSets.map((q) => `${q.name} ${islandGreenCheck?.sets?.[q.name]?.PASS}`).join(', ')}); base parts and records equal to the no-sets build: ${islandBaseSame}; FAIL lines: ${islandGreen.out.split('\n').filter((l) => l.includes('FAIL ')).map((l) => l.trim()).join(' | ') || 'none'}`,
      'issue #588, bar 1 and 3: with no pre-split of the layer, every leg set part holds one island (its second is 0 % of its largest, the bar is 1 %), the LINT names per part the islands, the joints, and the kept and dropped pixels (by hand on the straight sets), check --all-sets is green, and the base\'s parts are the bytes a build with no set writes',
    );

    // Bar 3's mutant: every island kept (the rule before #588, a test-only parameter of assembleStage).
    const islandStage = (d: string, out: string, rule: 'joints' | 'all'): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setIslands: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const islandMut = islandStage(islandGreenDir, join(islandGreenDir, 'out-all'), 'all');
    const islandMutHeld = setIslands(join(islandGreenDir, 'out-all'), islandSets);
    // By hand, under the mutant: a straight_l thigh holds both thighs' rows 20..29 once the shorts are excluded (8 x 10
    // each), and its shin both shins (160 + the knee's 26, and 160): two islands, the second far past 1 % of the first.
    // (The _r sets come out of the mutant with one island each only because the base's thigh_l and shin_l, drawn after
    // the set's slot, cover the other leg from row 20 and #587 excludes it; the _l sets have no base part drawn after them.)
    say(
      'BU201_THE_MUTANT_THAT_KEEPS_EVERY_ISLAND_PUTS_THE_OTHER_LEG_BACK_IN_THE_LEFT_SETS_AND_GOES_RED_ON_THE_COUNT',
      islandMut.failed === null &&
        JSON.stringify(islandMutHeld.get('straight_l_thigh_l')) === JSON.stringify([80, 80]) &&
        JSON.stringify(islandMutHeld.get('straight_l_shin_l')) === JSON.stringify([160 + KNEE_CAP_PX, 160]) &&
        ['fold_l_thigh_l', 'fold_l_shin_l'].every((k) => secondShare(islandMutHeld.get(k) ?? []) > 0.01) &&
        !islandMut.lines.some((l) => l.includes(' islands (8-connected')),
      `setIslands "all": ${islandMut.failed === null ? 'assembles' : islandMut.failed.problems.map((q) => q.code).join(', ')}; islands per set part: ${islandFigures(islandMutHeld)}; island LINT lines ${islandMut.lines.filter((l) => l.includes(' islands (8-connected')).length}`,
      'issue #588, bar 3: the count goes red when every island is kept — each left set part holds a piece of both legs again, its second island 100 % (thigh) and 86 % (shin) of its first where BU200 holds one',
    );

    // Bar 2: a joint on no island, and a segment whose joints fall on two, are refused by name; nothing is written.
    // `off_r`: the right leg starts at row 12, so the hip [26, 10] touches the pixels (25..26, 9..10), all transparent.
    // `gap_r`: the right leg broken at rows 28..29, so the hip is on the thigh's island and the knee [26, 30] on the shin's.
    const ambSets: typeof islandSets = [
      { name: 'off_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 12, 30, 50], [34, 10, 42, 50]] },
      { name: 'gap_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 28], [22, 30, 30, 50], [34, 10, 42, 50]] },
    ];
    const ambDir = islandFixture('ambiguous', ambSets);
    const ambOut = join(ambDir, 'out');
    const amb = runBuildCli([...buildArgs(ambDir, ambOut), '--all-sets']);
    const ambLines = amb.out.split('\n').filter((l) => l.includes('ASSEMBLE_ALT_LIMB_ISLAND'));
    const LEFT_ISLAND = '320 px at 34,10 8x40';
    const offWant = `config.limbs.leg_r.segments[0] (part "thigh_r") (alternate set "off_r") — takes "legs", which holds 2 islands (8-connected, alpha above 8): island 1 (${LEFT_ISLAND}), island 2 (${8 * 38} px at 22,12 8x38); the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and its joint "leg_r0"'s origin at [26, 10] is on none of them`;
    const gapWant = `config.limbs.leg_r.segments[0] (part "thigh_r") (alternate set "gap_r") — takes "legs", which holds 3 islands (8-connected, alpha above 8): island 1 (${LEFT_ISLAND}), island 2 (${8 * 20} px at 22,30 8x20), island 3 (${8 * 18} px at 22,10 8x18); the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and they fall on 2: "leg_r0"'s origin at [26, 10] on island 3 (${8 * 18} px at 22,10 8x18), "leg_r1"'s origin at [26, 30] on island 2 (${8 * 20} px at 22,30 8x20)`;
    const ambWritten = existsSync(ambOut) ? readdirSync(ambOut) : [];
    const ambMut = islandStage(ambDir, join(ambDir, 'out-all'), 'all');
    say(
      'BU202_A_JOINT_ON_NO_ISLAND_AND_A_SEGMENT_ON_TWO_ARE_REFUSED_WITH_THE_JOINT_AND_ISLAND_FIGURES_AND_NOTHING_IS_WRITTEN',
      amb.status === 1 &&
        ambLines.length === 2 &&
        ambLines.some((l) => l.includes(offWant)) &&
        ambLines.some((l) => l.includes(gapWant)) &&
        ambWritten.length === 0 &&
        ambMut.failed === null,
      `exit ${amb.status}; ${ambLines.length} ASSEMBLE_ALT_LIMB_ISLAND line(s): ${ambLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${ambWritten.join(', ')}]; under setIslands "all" the same inputs ${ambMut.failed === null ? 'assemble' : `refuse ${ambMut.failed.problems.map((q) => q.code).join(', ')}`}`,
      'issue #588, bar 2: a joint on no island names no island to keep, and a thigh whose hip and knee lie on two names two; either is refused by name with the joint and every island\'s figures (by hand), and the build writes nothing — the refusal is the rule\'s, since the rule before #588 assembles the same inputs',
    );

    // The rule reads a set that names one limb side only: a set carrying both legs is shared by the nearest polyline as
    // the base is, and a set whose layer holds its one leg (BU190's) has one island, so neither prints an island line.
    const bothDir = islandFixture('both', [{ name: 'both', parts: ['thigh_r', 'shin_r', 'thigh_l', 'shin_l'], rects: [[22, 10, 30, 50], [34, 10, 42, 50]] }]);
    const both = islandStage(bothDir, join(bothDir, 'out-joints'), 'joints');
    const bothAll = islandStage(bothDir, join(bothDir, 'out-all'), 'all');
    const bothFiles = ['parts.json', 'painting_in_rig.png', ...['thigh_r', 'shin_r', 'thigh_l', 'shin_l'].map((n) => join('parts', `both_${n}.png`))];
    const bothDiffer = bothFiles.filter((f) => !existsSync(join(bothDir, 'out-joints', f)) || !existsSync(join(bothDir, 'out-all', f)) || digest(join(bothDir, 'out-joints', f)) !== digest(join(bothDir, 'out-all', f)));
    say(
      'BU203_A_SET_THAT_CARRIES_BOTH_LEGS_OF_THE_LAYER_KEEPS_EVERY_ISLAND_AND_WRITES_THE_BYTES_IT_WROTE_BEFORE',
      both.failed === null && bothAll.failed === null && bothDiffer.length === 0 && !both.lines.some((l) => l.includes(' islands (8-connected')) && !shortsGreen.out.includes(' islands (8-connected'),
      `rule "joints" ${both.failed === null ? 'assembles' : both.failed.problems.map((q) => q.code).join(', ')}, "all" ${bothAll.failed === null ? 'assembles' : bothAll.failed.problems.map((q) => q.code).join(', ')}; ${bothFiles.length} file(s) compared, differing: ${bothDiffer.join(', ') || 'none'}; island LINT lines: both ${both.lines.filter((l) => l.includes(' islands (8-connected')).length}, BU190's build ${shortsGreen.out.split('\n').filter((l) => l.includes(' islands (8-connected')).length}`,
      'issue #588: the rule is for a set that names one limb side of a layer more limbs take; a set that carries every limb of the layer is split by the nearest polyline, as the base is, byte for byte as before',
    );

    // BU220–BU223 — issue #608: an island under 1 % of its layer's largest is a speck that goes with the island nearest
    // it, and a joint just off the art goes to the one island within the radius of the cap cut at it. The fixture's
    // runs are 128 px on the 128 px painting at rig_scale 0.5, so the run-to-rig map is k = 0.5 with no pad and a rig
    // pixel (X, Y) samples the run pixel (2X, 2Y) exactly; every rect below is in rig px (doubled in the run). The base
    // holds both legs, `legwear` [22, 30) and [34, 42) x [10, 50), and both shoes, `footwear` [22, 30) and [34, 42) x
    // [50, 58); chain leg_r (26, 10) -> (26, 30), tip (26, 52), a `foot_r` bone at the ankle (26, 52), and leg_l the same
    // at x 38. A speck: the run pixel (62, 40) at alpha 20, tied to the right leg in the run by a thread on run row 41
    // (x 60..63), so the ghost clean-up reads one component; the rig samples no odd run row, so in the rig the speck is
    // one pixel at (31, 20), alpha 20, one column clear of the leg — the 1-px low-alpha sliver of the card.
    const spDir = join(dir, 'island-floor-608');
    type SpRect = [number, number, number, number];
    interface SpSet {
      name: string;
      legs: SpRect[];
      feet: SpRect[];
      speck?: boolean;
    }
    const SP_LEG_R: SpRect = [22, 10, 30, 50];
    const SP_LEG_L: SpRect = [34, 10, 42, 50];
    const SP_FOOT_R: SpRect = [22, 50, 30, 58];
    const SP_FOOT_L: SpRect = [34, 50, 42, 58];
    const SP_SPECK: [number, number] = [31, 20];
    const SP_SPECK_ALPHA = 20;
    const spRect = (r: SpRect): { x0: number; y0: number; x1: number; y1: number; colour: [number, number, number] } => ({ x0: r[0] * 2, y0: r[1] * 2, x1: r[2] * 2, y1: r[3] * 2, colour: [C[0], C[1], C[2]] });
    const spConfig = (sets: SpSet[]): Record<string, unknown> => {
      const c = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['shoes', 'full', 'footwear']], extend: [], resolution: 128 });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 10] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 52] },
        { name: 'foot_r', parent: 'leg_r1', at: [26, 52] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 52] },
        { name: 'foot_l', parent: 'leg_l1', at: [38, 52] },
      ];
      const leg = (s: string): Record<string, unknown> => ({
        segments: [
          { part: `thigh_${s}`, from: 'legs', bone: `leg_${s}0` },
          { part: `shin_${s}`, from: 'legs', bone: `leg_${s}1`, joint: 'knee' },
          { part: `foot_${s}`, from: 'shoes', bone: `foot_${s}`, joint: 'ankle' },
        ],
      });
      c.limbs = { leg_r: leg('r'), leg_l: leg('l') };
      c.regions = { thigh_r: 'leg_r0', shin_r: 'leg_r1', foot_r: 'foot_r', thigh_l: 'leg_l0', shin_l: 'leg_l1', foot_l: 'foot_l' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      if (sets.length > 0) (c.assemble as Record<string, unknown>).alternates = sets.map((q) => ({ name: q.name, source: 'painting.png', full: `full_${q.name}`, head: 'head', parts: ['thigh_r', 'shin_r', 'foot_r'] }));
      return c;
    };
    const spLayers = (legs: SpRect[], feet: SpRect[], speck: boolean): RunLayerSpec[] => [
      // The thread: run row 2 * 20 + 1 = 41, from the leg's edge (run x 60) to the speck's column (run x 62) and one past it.
      { name: 'legwear', depth: 0.6, rects: [...legs.map(spRect), ...(speck ? [{ x0: 60, y0: SP_SPECK[1] * 2 + 1, x1: SP_SPECK[0] * 2 + 2, y1: SP_SPECK[1] * 2 + 2, colour: [C[0], C[1], C[2]] as [number, number, number] }] : [])] },
      { name: 'footwear', depth: 0.5, rects: feet.map(spRect) },
    ];
    const spFixture = (name: string, sets: SpSet[]): string => {
      const d = join(spDir, name);
      writeAssembleFixture(d, spConfig(sets), flatPainting(), { full: spLayers([SP_LEG_R, SP_LEG_L], [SP_FOOT_R, SP_FOOT_L], false), head: HEAD_LAYERS });
      // writeAssembleFixture writes 64 px runs; these runs are 128 px.
      writeRun(join(d, 'full'), spLayers([SP_LEG_R, SP_LEG_L], [SP_FOOT_R, SP_FOOT_L], false), 128);
      writeRun(join(d, 'head'), HEAD_LAYERS, 128);
      for (const q of sets) {
        const rd = join(d, `full_${q.name}`);
        writeRun(rd, spLayers(q.legs, q.feet, q.speck === true), 128);
        if (q.speck !== true) continue;
        const lj = JSON.parse(readFileSync(join(rd, 'layers.json'), 'utf8')) as { layers: Array<{ name: string; left: number; top: number }> };
        const leg = lj.layers.find((l) => l.name === 'legwear') as { left: number; top: number };
        const f = join(rd, 'parts', 'legwear.png');
        const img = readPng(f);
        img.data.set([C[0], C[1], C[2], SP_SPECK_ALPHA], ((SP_SPECK[1] * 2 - leg.top) * img.width + SP_SPECK[0] * 2 - leg.left) * 4);
        writeFileSync(f, encodePngBytes(img));
      }
      return d;
    };
    const spStage = (d: string, out: string): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const spLint = (lines: readonly string[]): string[] => lines.filter((l) => / islands \(8-connected/.test(l)).map((l) => l.trim());
    /** The alpha of the rig pixel `at` in a part PNG of `out`, or null when the part or the pixel is outside it. */
    const spAlphaAt = (out: string, part: string, at: [number, number]): number | null => {
      const pf = existsSync(join(out, 'parts.json')) ? readParts(join(out, 'parts.json')) : null;
      const rec = pf === null ? undefined : [...pf.parts, ...(pf.alternates ?? []).flatMap((a) => a.records.map((r) => ({ ...r, name: `${a.name}_${r.name}` })))].find((p) => p.name === part);
      if (rec === undefined || !existsSync(join(out, 'parts', `${part}.png`))) return null;
      const img = readPng(join(out, 'parts', `${part}.png`));
      const [x, y] = [at[0] - rec.x, at[1] - rec.y];
      return x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : img.data[(y * img.width + x) * 4 + 3];
    };

    // The green sets. `split_r`: the hand-split layer — its `legwear` holds the right leg alone and the speck, its
    // `footwear` the right shoe; the ankle (26, 52) is two rows past the legwear's last row (49), on the shoe. `two_r`: both
    // legs, both shoes and the speck.
    const spGreenSets: SpSet[] = [
      { name: 'split_r', legs: [SP_LEG_R], feet: [SP_FOOT_R], speck: true },
      { name: 'two_r', legs: [SP_LEG_R, SP_LEG_L], feet: [SP_FOOT_R, SP_FOOT_L], speck: true },
    ];
    const spGreenDir = spFixture('green', spGreenSets);
    const spGreen = spStage(spGreenDir, join(spGreenDir, 'out'));
    const spBaseDir = spFixture('no-sets', []);
    const spBase = spStage(spBaseDir, join(spBaseDir, 'out'));
    // By hand. The largest island of `legs` in each set is a leg, 8 x 40 = 320 px; 1 % of it is 3.2 px, so the 1-px speck
    // is under the floor. `split_r`: one candidate, so the layer is cut as a layer of one island is — no island line, and
    // the speck (above the knee line y = 30, so the thigh's) stays in the thigh at its alpha. `two_r`: two candidates; the
    // speck's nearest leg pixel centres are (29, 20), 2 columns off, and (34, 20), 3 off, so it goes with the right leg.
    // The thigh keeps the right leg's rows 10..29 (8 x 20 = 160 px) and the speck, 161 px, and drops the left leg's 160.
    // The shin: rows 30..49 (160 px) and the knee's cap (26 px, BU200's by hand), 186; the left leg's 160 dropped. Its
    // ankle is on no `legs` pixel: the nearest pixel centre of the right leg is (25.5, 49.5) or (26.5, 49.5),
    // sqrt(0.5² + 2.5²) = sqrt(6.5) = 2.550 px off, and of the left leg (34.5, 49.5), sqrt(8.5² + 2.5²) = 8.860 px. The
    // cap cut at the ankle: its line, the row y = 52, crosses the shoe on rows 51 and 52, x 22..29, offsets -3.5 .. 3.5
    // from the joint's 26, so the width is 8 and the radius 4 — the right leg alone within it. The foot: the right
    // shoe, 8 x 8 = 64 px, kept; the left shoe's 64 dropped.
    const SP_FLOOR = 0.01 * 320;
    const spLine = (part: string, of: string, specks: boolean, joints: string, kept: number, dropped: string): string =>
      `LINT set "two_r" ${part}: ${of} holds 2 islands (8-connected, alpha above 8)${specks ? `, and 1 speck under 1 % of the largest (${SP_FLOOR} px), each with the island nearest it` : ''}, kept the one under ${joints} (${kept} px), ${dropped}`;
    const spWant = [
      spLine('thigh_r', 'legs', true, 'leg_r0 [26, 10] and leg_r1 [26, 30]', 161, 'dropped 1 (160 px)'),
      spLine('shin_r', 'legs', true, "leg_r1 [26, 30] and foot_r [26, 52] (2.55 px off it, within its cap's radius 4)", 160 + 26, 'dropped 1 (160 px)'),
      spLine('foot_r', 'shoes', false, 'foot_r [26, 52]', 64, 'dropped 1 (64 px)'),
    ];
    const spGreenLint = spLint(spGreen.lines);
    const spBaseFiles = ['parts.json', 'painting_in_rig.png', ...['thigh_r', 'shin_r', 'foot_r', 'thigh_l', 'shin_l', 'foot_l'].map((n) => join('parts', `${n}.png`))];
    const spBaseParts = (out: string): string => (existsSync(join(out, 'parts.json')) ? JSON.stringify(readParts(join(out, 'parts.json')).parts) : 'absent');
    const spBaseDiffer = spBaseFiles.slice(1).filter((f) => digest(join(spGreenDir, 'out', f)) !== digest(join(spBaseDir, 'out', f)));
    const spBaseSame = spBaseDiffer.length === 0 && spBaseParts(join(spGreenDir, 'out')) === spBaseParts(join(spBaseDir, 'out'));
    say(
      'BU220_A_JOINT_JUST_OFF_THE_ART_GOES_TO_THE_ONE_ISLAND_WITHIN_ITS_CAP_RADIUS_AND_A_SPECK_GOES_WITH_THE_NEAREST_LEG',
      spGreen.failed === null && spBase.failed === null && JSON.stringify(spGreenLint) === JSON.stringify(spWant) && spAlphaAt(join(spGreenDir, 'out'), 'two_r_thigh_r', SP_SPECK) === SP_SPECK_ALPHA && spBaseSame,
      `${spGreen.failed === null ? 'assembles' : `refuses ${spGreen.failed.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ')}`} (no-sets ${spBase.failed === null ? 'assembles' : spBase.failed.problems.map((q) => q.code).join(', ')}); island LINT: ${spGreenLint.join(' | ') || 'none'}; two_r_thigh_r alpha at the speck ${spAlphaAt(join(spGreenDir, 'out'), 'two_r_thigh_r', SP_SPECK)}; base files differing from the no-sets build: ${spBaseDiffer.join(', ') || 'none'}, base records equal ${spBaseParts(join(spGreenDir, 'out')) === spBaseParts(join(spBaseDir, 'out'))}`,
      "issue #608, bars 1 and 4: an ankle 2.55 px past the legwear's edge, on the shoe, goes to the right leg — the one island within the 4 px radius of the cap cut there — and the LINT prints the distance and the radius; the 1-px speck at alpha 20 is under 1 % of the largest island, goes with the leg nearest it and is named, not counted as an island; every count by hand; the base's parts are the bytes a build with no set writes",
    );

    // Bar 2: the hand-split set's layer holds one leg and the speck — one candidate — so no island line prints at all,
    // the build is not refused for the ankle off the legwear, and the speck stays in the thigh at alpha 20.
    say(
      'BU221_A_HAND_SPLIT_LAYER_WITH_A_ONE_PIXEL_SPECK_PRINTS_NO_ISLAND_LINE_AND_KEEPS_THE_SPECK',
      spGreen.failed === null && !spGreen.lines.some((l) => l.includes('LINT set "split_r"')) && spAlphaAt(join(spGreenDir, 'out'), 'split_r_thigh_r', SP_SPECK) === SP_SPECK_ALPHA,
      `${spGreen.failed === null ? 'assembles' : spGreen.failed.problems.map((q) => q.code).join(', ')}; split_r LINT lines: ${spGreen.lines.filter((l) => l.includes('LINT set "split_r"')).map((l) => l.trim()).join(' | ') || 'none'}; split_r_thigh_r alpha at the speck ${spAlphaAt(join(spGreenDir, 'out'), 'split_r_thigh_r', SP_SPECK)}`,
      "issue #608, bar 2: a speck makes no layer of one leg a layer of two — it prints no island line (no `dropped 1 (0 px)`), and the ankle off the legwear refuses nothing, as on that layer without the speck",
    );

    // Bar 3: the refusals stay, by name. `far_r`: both legs end at row 43 and the shoes run from row 44, so the ankle is
    // sqrt(0.5² + 8.5²) = 8.515 px off the right leg (more than twice the radius 4) and sqrt(8.5² + 8.5²) = 12.021 px off
    // the left: none within. `near_r`: the right leg ends at row 48, the left leg is [31, 39) x [10, 51), one column clear
    // of it, and the right shoe is [20, 32) x [50, 58), so the ankle's line crosses x 20..31, offsets -5.5 .. 5.5: width
    // 12, radius 6; the right leg is sqrt(0.5² + 3.5²) = 3.536 px off and the left sqrt(5.5² + 1.5²) = 5.701 px: two within.
    const spRefusedSets: SpSet[] = [
      { name: 'far_r', legs: [[22, 10, 30, 44], [34, 10, 42, 44]], feet: [[22, 44, 30, 58], [34, 44, 42, 58]] },
      { name: 'near_r', legs: [[22, 10, 30, 49], [31, 10, 39, 51]], feet: [[20, 50, 32, 58], [34, 51, 42, 58]] },
    ];
    const spRefDir = spFixture('refused', spRefusedSets);
    const spRefOut = join(spRefDir, 'out');
    const spRef = runBuildCli([...buildArgs(spRefDir, spRefOut), '--all-sets']);
    const spRefLines = spRef.out.split('\n').filter((l) => l.includes('ASSEMBLE_ALT_LIMB_ISLAND'));
    const spHead = (set: string, islands: string): string =>
      `config.limbs.leg_r.segments[1] (part "shin_r") (alternate set "${set}") — takes "legs", which holds 2 islands (8-connected, alpha above 8): ${islands}; the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and its joint "foot_r"'s origin at [26, 52] is on none of them — no pixel touching the point has alpha above 8; the nearest pixel centre of each: `;
    const farWant = `${spHead('far_r', `island 1 (${8 * 34} px at 22,10 8x34), island 2 (${8 * 34} px at 34,10 8x34)`)}island 1 at 8.515 px, island 2 at 12.021 px; none lies within the radius of the cap cut at it, 4 px, and exactly one is required to take a joint off the art`;
    const nearWant = `${spHead('near_r', `island 1 (${8 * 41} px at 31,10 8x41), island 2 (${8 * 39} px at 22,10 8x39)`)}island 1 at 5.701 px, island 2 at 3.536 px; 2 lie within the radius of the cap cut at it, 6 px, and exactly one is required to take a joint off the art`;
    const spRefWritten = existsSync(spRefOut) ? readdirSync(spRefOut) : [];
    say(
      'BU222_A_JOINT_TWICE_ITS_CAP_RADIUS_OFF_THE_ART_AND_ONE_WITHIN_IT_OF_TWO_ISLANDS_ARE_REFUSED_BY_NAME',
      spRef.status === 1 && spRefLines.length === 2 && spRefLines.some((l) => l.includes(farWant)) && spRefLines.some((l) => l.includes(nearWant)) && spRefWritten.length === 0,
      `exit ${spRef.status}; ${spRefLines.length} ASSEMBLE_ALT_LIMB_ISLAND line(s): ${spRefLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${spRefWritten.join(', ')}]`,
      "issue #608, bar 3: the margin is the cap's radius, not a licence — a joint more than twice it off the art names every island's distance and the radius and is refused, and so is one two islands lie within; the build writes nothing",
    );

    // Bar 4's mutant: the floor off (assemble's test-only islandFloor 0, every island a candidate — the rule before #608)
    // on the hand-split set, through assemble itself with the set's limbs and its run. The speck becomes a second island:
    // the thigh drops it (1 px) and the shin, which holds none of it, reads `dropped none` where the rule before #608
    // printed `dropped 1 (0 px)`. The same call with the floor on prints no island line.
    const spCfg = loadConfig(join(spGreenDir, 'config.json'));
    const spSetLimbs = { leg_r: (spCfg.limbs as Record<string, Limb>).leg_r };
    const spInput = (floor?: number): AssembleInput => ({
      source: readPng(join(spGreenDir, 'painting.png')),
      full: readWrapperLayers(join(spGreenDir, 'full_split_r')),
      head: readWrapperLayers(join(spGreenDir, 'head')),
      ...stageFields(spCfg),
      limbs: spSetLimbs,
      projectRule: DEFAULT_PROJECT_RULE,
      seamRule: 'near-white',
      limbIslands: setIslandSourcesOf608(spCfg.limbs as Record<string, Limb>, spSetLimbs),
      ...(floor === undefined ? {} : { islandFloor: floor }),
    });
    const spOn = assemble(spInput());
    const spOff = assemble(spInput(0));
    const spOffLines = islandLinesOf608('split_r', spOff.islands).map((l) => l.trim());
    const spOffWant = [
      'LINT set "split_r" thigh_r: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_r0 [26, 10] and leg_r1 [26, 30] (160 px), dropped 1 (1 px)',
      "LINT set \"split_r\" shin_r: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_r1 [26, 30] and foot_r [26, 52] (2.55 px off it, within its cap's radius 4) (186 px), dropped none",
    ];
    say(
      'BU223_THE_MUTANT_WITH_THE_FLOOR_OFF_MAKES_THE_SPECK_AN_ISLAND_AND_THE_HAND_SPLIT_SET_PRINTS_ISLAND_LINES',
      spOn.islands.length === 0 && JSON.stringify(spOffLines) === JSON.stringify(spOffWant) && ISLAND_FLOOR_SHARE_608 === 0.01,
      `floor ${ISLAND_FLOOR_SHARE_608}: ${spOn.islands.length} island count(s); floor 0: ${spOffLines.join(' | ') || 'none'}`,
      'issue #608, bar 4: the floor is what keeps the speck from being an island — with it off, the hand-split layer reads two islands and prints two lines; the shin\'s line, which holds none of the speck, says `dropped none` rather than `dropped 1 (0 px)`',
    );

    // BU240–BU243 — issue #603: a subset set's limb part counts its merged_px and its knee cap after #587's
    // exclusion. The fixture is #587's (scale 1 on the full run, the shorts, the two legs, the same bones and limbs)
    // with two changes. The legs part is the head run's `legwear`, continued below the head crop from the full run's
    // (`extend_below_crop`): HEAD_BOX [32, 0, 96, 64] source px is rig [16, 48) x [0, 32) at half a rig px per head-run
    // px, so the crop's bottom row is 32 - HEAD_BOTTOM_INSET (4) = 28, and every leg pixel on rows 28..49 is a copied
    // one (the painting is white off the figure, so growRim's ring adds none). And a base `kneepad` (`objects`),
    // [34, 42) x [28, 36), drawn after the legs, covers the left knee. One set, `straight_l`, paints the left leg from
    // row 10 in both runs and carries thigh_l and shin_l only. By hand, for the set: thigh_l's copied pixels are its
    // rows 28, 29 (16), every one under the kneepad: merged_px 0. shin_l's region is rows 30..49, 160 copied, of which
    // rows 30..35 (48) lie under the kneepad: merged_px 112. The knee's cap — at [38, 30], radius 4, BU200's 26 px on
    // rows 26..29 (4 + 6 + 8 + 8), all from the layer — loses rows 28 and 29 (8 + 8) to the kneepad: layer_px 10,
    // excluded_px 16, missing_px 0. #587's LINT: thigh_l 80 under bottomwear and 16 under kneepad, shin_l 64 (48 + 16).
    const kneeDir = join(dir, 'knee-sets');
    const KNEE_RED: [number, number, number] = [200, 40, 40];
    const KNEE_HEAD_BOTTOM = 32 - 4;
    const kneeFixture = (name: string, carry: boolean, withSets = true): string => {
      const d = join(kneeDir, name);
      const painting = newRaster(SOURCE_SIDE, SOURCE_SIDE);
      for (let y = 0; y < SOURCE_SIDE; y++) {
        for (let x = 0; x < SOURCE_SIDE; x++) {
          const rx = Math.floor(x / 2);
          const ry = Math.floor(y / 2);
          let c: [number, number, number] = [255, 255, 255];
          if (((rx >= 22 && rx < 30) || (rx >= 34 && rx < 42)) && ry >= 10 && ry < 50) c = [C[0], C[1], C[2]];
          if (rx >= 20 && rx < 44 && ry >= 8 && ry < 20) c = NAVY_SHORTS;
          if (rx >= 34 && rx < 42 && ry >= 28 && ry < 36) c = KNEE_RED;
          painting.data.set([c[0], c[1], c[2], 255], (y * SOURCE_SIDE + x) * 4);
        }
      }
      const kneeLayer: RunLayerSpec = { name: 'objects', depth: 0.3, rects: [{ x0: 34, y0: 28, x1: 42, y1: 36, colour: KNEE_RED }] };
      // A head-run rectangle from rig px: x = 16 + hx / 2, y = hy / 2.
      const headLegs = (rects: Array<[number, number, number, number]>): RunLayerSpec => ({ name: 'legwear', depth: 0.6, rects: rects.map(([x0, y0, x1, y1]) => ({ x0: (x0 - 16) * 2, y0: y0 * 2, x1: (x1 - 16) * 2, y1: y1 * 2, colour: C })) });
      const c = assembleConfig({ plan: [['legs', 'head', 'legwear'], ['bottomwear', 'full', 'bottomwear'], ['kneepad', 'full', 'objects']], extend: [{ part: 'legs', run: 'full', tag: 'legwear' }] });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 20] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 50] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 50] },
      ];
      c.limbs = {
        leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' }] },
        leg_l: { segments: [{ part: 'thigh_l', from: 'legs', bone: 'leg_l0' }, { part: 'shin_l', from: 'legs', bone: 'leg_l1', joint: 'knee' }] },
      };
      c.regions = { bottomwear: 'hip', kneepad: 'hip', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      if (withSets) {
        (c.assemble as Record<string, unknown>).alternates = [
          { name: 'straight_l', source: 'painting.png', full: 'full_straight_l', head: 'head_straight_l', parts: carry ? ['thigh_l', 'shin_l', 'bottomwear', 'kneepad'] : ['thigh_l', 'shin_l'] },
        ];
      }
      writeAssembleFixture(d, c, painting, {
        full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer, kneeLayer],
        head: [headLegs([[22, 20, 30, 32], [34, 20, 42, 32]])],
      });
      writeRun(join(d, 'full_straight_l'), [{ name: 'legwear', depth: 0.6, rects: [{ x0: 34, y0: 10, x1: 42, y1: 50, colour: C }] }, shortsLayer, kneeLayer]);
      writeRun(join(d, 'head_straight_l'), [headLegs([[34, 10, 42, 32]])]);
      // The set's own assemble, for the direct calls below: the base config with the set's one limb and no set.
      const own = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
      delete (own.assemble as Record<string, unknown>).alternates;
      own.limbs = { leg_l: (c.limbs as Record<string, unknown>).leg_l };
      own.regions = { bottomwear: 'hip', kneepad: 'hip', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      writeFileSync(join(d, 'config_set.json'), `${JSON.stringify(own, null, 2)}\n`);
      return d;
    };
    const kneeStage = (d: string, out: string, rule: 'base' | 'none'): { lines: string[]; result: ReturnType<typeof assemble> | null; failed: PartsError | null } => {
      const lines: string[] = [];
      const box: { result: ReturnType<typeof assemble> | null } = { result: null };
      const failed = refusals(() => {
        box.result = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setExclusion: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
      });
      return { lines, result: box.result, failed };
    };
    interface KneeCounts {
      merged: number;
      layer: number;
      excluded: number | null;
      missing: number;
    }
    const countsOf = (rec: PartRecord): KneeCounts => ({ merged: rec.merged_px, layer: rec.limb?.cap?.layer_px ?? 0, excluded: rec.limb?.cap?.excluded_px ?? null, missing: rec.limb?.cap?.missing_px ?? 0 });
    /** A limb part's record counts, and a hand count of its PNG: opaque px on rows >= 28 off the cap's upper half-disc (the merge), and the cap's upper-side disc pixels with alpha above 0 and at 0. */
    const kneeCount = (rec: PartRecord | undefined, png: string): { record: KneeCounts | null; png: { merged: number; capKept: number; capClear: number } | null } => {
      if (rec === undefined || !existsSync(png)) return { record: null, png: null };
      const img = readPng(png);
      const cap = rec.limb?.cap;
      const onCap = (x: number, y: number): boolean => cap !== undefined && (x + 0.5 - cap.at[0]) ** 2 + (y + 0.5 - cap.at[1]) ** 2 <= cap.radius * cap.radius && y + 0.5 - cap.at[1] <= 0;
      const alphaAt = (x: number, y: number): number => {
        const lx = x - rec.x;
        const ly = y - rec.y;
        return lx >= 0 && ly >= 0 && lx < img.width && ly < img.height ? img.data[(ly * img.width + lx) * 4 + 3] : 0;
      };
      let merged = 0;
      let capKept = 0;
      let capClear = 0;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          if (onCap(x, y)) {
            if (alphaAt(x, y) > 0) capKept++;
            else capClear++;
          } else if (y >= KNEE_HEAD_BOTTOM && alphaAt(x, y) > 8) merged++;
        }
      }
      return { record: countsOf(rec), png: { merged, capKept, capClear } };
    };
    const kneeSetRecs = (out: string): Map<string, PartRecord> => {
      const got = new Map<string, PartRecord>();
      if (!existsSync(join(out, 'parts.json'))) return got;
      for (const a of readParts(join(out, 'parts.json')).alternates ?? []) for (const p of a.records) got.set(p.name, p);
      return got;
    };
    const showKnee = (k: ReturnType<typeof kneeCount>): string =>
      k.record === null || k.png === null
        ? 'absent'
        : `record merged_px ${k.record.merged}, cap layer_px ${k.record.layer}, excluded_px ${k.record.excluded ?? 'absent'}, missing_px ${k.record.missing} | PNG merge px ${k.png.merged}, cap px kept ${k.png.capKept}, cleared ${k.png.capClear}`;

    const kneeGreenDir = kneeFixture('green', false);
    const kneeGreenOut = join(kneeGreenDir, 'out');
    const kneeGreen = kneeStage(kneeGreenDir, kneeGreenOut, 'base');
    const kneeRecs = kneeSetRecs(kneeGreenOut);
    const thighK = kneeCount(kneeRecs.get('thigh_l'), join(kneeGreenOut, 'parts', 'straight_l_thigh_l.png'));
    const shinK = kneeCount(kneeRecs.get('shin_l'), join(kneeGreenOut, 'parts', 'straight_l_shin_l.png'));
    const kneeLint = kneeGreen.lines.filter((l) => l.includes('LINT set "')).map((l) => l.trim());
    const kneeLintWant = ['LINT set "straight_l" thigh_l: 80 px under bottomwear excluded', 'LINT set "straight_l" thigh_l: 16 px under kneepad excluded', 'LINT set "straight_l" shin_l: 64 px under kneepad excluded'];
    say(
      'BU240_A_SET_SHIN_UNDER_A_BASE_KNEEPAD_COUNTS_ITS_MERGED_PX_AND_ITS_KNEE_CAP_AFTER_THE_EXCLUSION_AS_ITS_PNG_HOLDS_THEM',
      kneeGreen.failed === null &&
        JSON.stringify(thighK.record) === JSON.stringify({ merged: 0, layer: 0, excluded: null, missing: 0 }) &&
        thighK.png?.merged === 0 &&
        JSON.stringify(shinK.record) === JSON.stringify({ merged: 112, layer: 10, excluded: 16, missing: 0 }) &&
        shinK.png?.merged === 112 &&
        shinK.png.capKept === 10 &&
        shinK.png.capClear === 16 &&
        JSON.stringify(kneeLint) === JSON.stringify(kneeLintWant),
      `${kneeGreen.failed === null ? 'assembles' : kneeGreen.failed.problems.map((q) => q.code).join(', ')}; thigh_l ${showKnee(thighK)}; shin_l ${showKnee(shinK)}; LINT ${kneeLint.join(' | ') || 'none'}`,
      'issue #603: a record\'s counts add up to the part\'s PNG — the set\'s shin holds 112 merged pixels and 10 of its cap\'s 26 once the kneepad\'s are excluded, and its record says 112, layer_px 10 and excluded_px 16 (by hand: 160 - 48, 26 - 16), where the counts before #603 said 160 and 26; the thigh\'s 16 merged pixels all lie under the kneepad, merged_px 0',
    );

    // Bar 3's mutant: the same set assembled directly, with the counts read before the exclusion (a test-only input of assemble()).
    const kneeBase = kneeGreen.result;
    const kneeOwn = (rule: 'after' | 'before'): ReturnType<typeof assemble> | null => {
      if (kneeBase === null) return null;
      const box: { r: ReturnType<typeof assemble> | null } = { r: null };
      refusals(() => {
        box.r = assemble({
          source: readPng(join(kneeGreenDir, 'painting.png')),
          full: readWrapperLayers(join(kneeGreenDir, 'full_straight_l')),
          head: readWrapperLayers(join(kneeGreenDir, 'head_straight_l')),
          ...stageFields(loadConfig(join(kneeGreenDir, 'config_set.json'))),
          projectRule: DEFAULT_PROJECT_RULE,
          seamRule: 'near-white',
          exclude: setExclusionsOf603(kneeBase.images, 64, 64, ['thigh_l', 'shin_l'], new Set(['thigh_l', 'shin_l'])),
          exclusionCounts: rule,
        });
      });
      return box.r;
    };
    const ownCounts = (r: ReturnType<typeof assemble> | null, name: string): KneeCounts | null => {
      const rec = r?.parts.parts.find((p) => p.name === name);
      return rec === undefined ? null : countsOf(rec);
    };
    const ownAfter = kneeOwn('after');
    const ownBefore = kneeOwn('before');
    const pngOf = (r: ReturnType<typeof assemble> | null, name: string): string => {
      const im = r?.images.find((q) => q.record.name === name);
      return im === undefined ? 'absent' : createHash('sha256').update(encodePngBytes(im.image)).digest('hex').slice(0, 12);
    };
    say(
      'BU241_THE_MUTANT_THAT_READS_THE_COUNTS_BEFORE_THE_EXCLUSION_PUTS_160_MERGED_AND_26_CAP_PX_ON_A_PNG_THAT_HOLDS_112_AND_10',
      shinK.record !== null &&
        JSON.stringify(ownCounts(ownAfter, 'shin_l')) === JSON.stringify(shinK.record) &&
        JSON.stringify(ownCounts(ownAfter, 'thigh_l')) === JSON.stringify(thighK.record) &&
        JSON.stringify(ownCounts(ownBefore, 'shin_l')) === JSON.stringify({ merged: 160, layer: 26, excluded: null, missing: 0 }) &&
        ownCounts(ownBefore, 'thigh_l')?.merged === 16 &&
        ['thigh_l', 'shin_l'].every((n) => pngOf(ownBefore, n) !== 'absent' && pngOf(ownBefore, n) === pngOf(ownAfter, n)),
      `direct assemble, counts after: shin_l ${JSON.stringify(ownCounts(ownAfter, 'shin_l'))}, thigh_l ${JSON.stringify(ownCounts(ownAfter, 'thigh_l'))}; before: shin_l ${JSON.stringify(ownCounts(ownBefore, 'shin_l'))}, thigh_l ${JSON.stringify(ownCounts(ownBefore, 'thigh_l'))}; PNG sha256[:12] after ${['thigh_l', 'shin_l'].map((n) => pngOf(ownAfter, n)).join(' ')}, before ${['thigh_l', 'shin_l'].map((n) => pngOf(ownBefore, n)).join(' ')}`,
      'issue #603, bar 3: the same PNGs under both readings, and the counts go red when read before the exclusion — the shin\'s record says 160 merged and 26 from the layer over a PNG that holds 112 and 10, and the thigh\'s 16 merged over none; read after, the direct call writes BU240\'s records',
    );

    // Bar 2: a set that carries the kneepad and the shorts excludes nothing — its bytes are the same under either rule,
    // its cap writes no excluded_px — and the base's parts are the bytes a build with no set writes.
    const kneeCarryDir = kneeFixture('carry', true);
    const kneeCarryBase = kneeStage(kneeCarryDir, join(kneeCarryDir, 'out-base'), 'base');
    const kneeCarryNone = kneeStage(kneeCarryDir, join(kneeCarryDir, 'out-none'), 'none');
    const kneeNoSetsDir = kneeFixture('no-sets', false, false);
    const kneeNoSets = kneeStage(kneeNoSetsDir, join(kneeNoSetsDir, 'out'), 'base');
    const kneeBaseNames = ['thigh_r', 'shin_r', 'thigh_l', 'shin_l', 'bottomwear', 'kneepad'];
    const kneeCarryFiles = ['parts.json', 'painting_in_rig.png', ...kneeBaseNames.map((n) => join('parts', `${n}.png`)), ...['thigh_l', 'shin_l', 'bottomwear', 'kneepad'].map((n) => join('parts', `straight_l_${n}.png`))];
    const kneeCarryDiffer = kneeCarryFiles.filter((f) => !existsSync(join(kneeCarryDir, 'out-base', f)) || !existsSync(join(kneeCarryDir, 'out-none', f)) || digest(join(kneeCarryDir, 'out-base', f)) !== digest(join(kneeCarryDir, 'out-none', f)));
    const kneeCarryJson = existsSync(join(kneeCarryDir, 'out-base', 'parts.json')) ? readFileSync(join(kneeCarryDir, 'out-base', 'parts.json'), 'utf8') : '';
    const kneeBaseDiffer = kneeBaseNames.filter((n) => digest(join(kneeGreenOut, 'parts', `${n}.png`)) === 'absent' || digest(join(kneeGreenOut, 'parts', `${n}.png`)) !== digest(join(kneeNoSetsDir, 'out', 'parts', `${n}.png`)));
    const kneeBaseRecs =
      existsSync(join(kneeGreenOut, 'parts.json')) &&
      existsSync(join(kneeNoSetsDir, 'out', 'parts.json')) &&
      JSON.stringify(readParts(join(kneeGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(kneeNoSetsDir, 'out', 'parts.json')).parts);
    say(
      'BU242_A_SET_THAT_CARRIES_THE_KNEEPAD_EXCLUDES_NOTHING_WRITES_THE_BYTES_IT_WROTE_BEFORE_AND_THE_BASE_IS_THE_NO_SET_BUILD',
      kneeCarryBase.failed === null && kneeCarryNone.failed === null && kneeNoSets.failed === null && kneeCarryDiffer.length === 0 && kneeCarryJson !== '' && !kneeCarryJson.includes('excluded_px') && kneeBaseDiffer.length === 0 && kneeBaseRecs,
      `carry "base" ${kneeCarryBase.failed === null ? 'assembles' : kneeCarryBase.failed.problems.map((q) => q.code).join(', ')}, "none" ${kneeCarryNone.failed === null ? 'assembles' : kneeCarryNone.failed.problems.map((q) => q.code).join(', ')}; ${kneeCarryFiles.length} file(s) compared, differing: ${kneeCarryDiffer.join(', ') || 'none'}; excluded_px in its parts.json: ${kneeCarryJson.includes('excluded_px')}; base PNGs differing from the no-set build: ${kneeBaseDiffer.join(', ') || 'none'}; base records equal: ${kneeBaseRecs}`,
      'issue #603, bar 2: the recount moves only what the exclusion took — a set with nothing excluded, and the base, write the bytes they wrote before',
    );

    // The reader: excluded_px is a count above 0, written only when the exclusion took a cap pixel. readParts holds a
    // `parts` record's cap to its rules (an alternate set's records it reads as written), so the plant is the base
    // shin_l's cap carrying the key.
    const kneeJson = existsSync(join(kneeGreenOut, 'parts.json')) ? readFileSync(join(kneeGreenOut, 'parts.json'), 'utf8') : '';
    const plantExcluded = (label: string, value: number): string => {
      const f = join(kneeGreenOut, `planted-${label}.json`);
      const doc = JSON.parse(kneeJson) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
      const cap = doc.parts.find((q) => q.name === 'shin_l')?.limb?.cap;
      if (cap === undefined) return 'no base shin_l cap';
      cap.excluded_px = value;
      writeFileSync(f, `${JSON.stringify(doc, null, 2)}\n`);
      const e = refusals(() => readParts(f));
      return e === null ? 'reads' : e.problems.map((q) => `${q.code} ${q.object}`).join(', ');
    };
    const planted16 = kneeJson === '' ? 'absent' : plantExcluded('sixteen', 16);
    const planted0 = kneeJson === '' ? 'absent' : plantExcluded('zero', 0);
    const plantedHalf = kneeJson === '' ? 'absent' : plantExcluded('half', 1.5);
    say(
      'BU243_THE_READER_REFUSES_A_CAP_EXCLUDED_PX_OF_0_OR_NOT_A_COUNT_AND_READS_A_COUNT_ABOVE_0',
      kneeJson.includes('"excluded_px": 16') && refusals(() => readParts(join(kneeGreenOut, 'parts.json'))) === null && planted16 === 'reads' && /^PARTS_FIELD_TYPE .*"cap"$/.test(planted0) && /^PARTS_FIELD_TYPE .*"cap"$/.test(plantedHalf),
      `written: excluded_px 16 on the set's shin ${kneeJson.includes('"excluded_px": 16')}; the base shin_l's cap with excluded_px 16: ${planted16}; 0: ${planted0}; 1.5: ${plantedHalf}`,
      'issue #603: excluded_px is a known cap key written only when the exclusion took a cap pixel, so 0 is a record no assemble writes, and a fraction is no pixel count',
    );
    // BU250–BU253 — issue #609: a subset leg set whose `legwear` holds both legs in ONE island (the folded shin crosses
    // the standing leg, so #588's island rule has nothing to part) gives each pixel to the leg whose segment line is
    // nearest it in the set's pose. #587's fixture (scale 1, the shorts, the base's two legs from row 20, the same bones
    // and limbs) with a bone `arm_r0` at (20, 2), so a skeleton set registers on the base's torso (r_shoulder on
    // arm_r0, the hips on leg_r0 / leg_l0, every one at its base place: offset [0, 0], scale 1). `cross_r`: the right
    // shin folded right, [30, 46) x [26, 34), across the standing left leg [34, 42) x [10, 50); `cross_l`: the left shin
    // folded left, [18, 34) x [26, 34), across the standing right leg [22, 30) x [10, 50); each thigh [x0, x0 + 8) x
    // [10, 34). The skeleton places both legs: its own folded, the other straight at its base keypoints.
    type Seg609 = [[number, number], [number, number]];
    const STAND_R: Seg609[] = [[[26, 10], [26, 30]], [[26, 30], [26, 50]]];
    const STAND_L: Seg609[] = [[[38, 10], [38, 30]], [[38, 30], [38, 50]]];
    const torso609: Record<string, [number, number]> = {
      nose: [32, 1], neck: [32, 2], r_shoulder: [20, 2], r_elbow: [16, 6], r_wrist: [14, 9], l_shoulder: [44, 2], l_elbow: [48, 6], l_wrist: [50, 9],
      r_eye: [31, 1], l_eye: [33, 1], r_ear: [30, 1], l_ear: [34, 1],
    };
    interface Set609 {
      name: string;
      parts: string[];
      rects: Array<[number, number, number, number]>;
      drawn: Record<string, number>;
      pose: Record<string, [number, number]>;
      own: Seg609[];
      other: Seg609[];
    }
    const crossSets: Set609[] = [
      {
        name: 'cross_r',
        parts: ['thigh_r', 'shin_r'],
        rects: [[22, 10, 30, 34], [30, 26, 46, 34], [34, 10, 42, 50]],
        drawn: { leg_r1: 0 },
        pose: { ...torso609, r_hip: [26, 10], r_knee: [26, 30], r_ankle: [46, 30], l_hip: [38, 10], l_knee: [38, 30], l_ankle: [38, 50] },
        own: [[[26, 10], [26, 30]], [[26, 30], [46, 30]]],
        other: STAND_L,
      },
      {
        name: 'cross_l',
        parts: ['thigh_l', 'shin_l'],
        rects: [[34, 10, 42, 34], [18, 26, 34, 34], [22, 10, 30, 50]],
        drawn: { leg_l1: 180 },
        pose: { ...torso609, r_hip: [26, 10], r_knee: [26, 30], r_ankle: [26, 50], l_hip: [38, 10], l_knee: [38, 30], l_ankle: [18, 30] },
        own: [[[38, 10], [38, 30]], [[38, 30], [18, 30]]],
        other: STAND_R,
      },
    ];
    const crossDir = join(dir, 'overlap-609');
    const crossFixture = (name: string, sets: Set609[], by: 'skeleton' | 'drawn'): string => {
      const d = join(crossDir, name);
      const c = shortsConfig(false, false);
      c.bones = [{ name: 'hip', parent: 'root', at: [32, 20] }, { name: 'arm_r0', parent: 'hip', at: [20, 2] }, ...(c.bones as Array<Record<string, unknown>>).slice(1)];
      if (sets.length > 0) (c.assemble as Record<string, unknown>).alternates = sets.map((q) => ({
        name: q.name,
        source: 'painting.png',
        full: `full_${q.name}`,
        head: 'head',
        parts: q.parts,
        ...(by === 'drawn' ? { drawn: q.drawn } : { skeleton: `${q.name}_pose.json` }),
      }));
      writeAssembleFixture(d, c, shortsPainting, { full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer], head: HEAD_LAYERS });
      writeFittedShorts(d);
      for (const q of sets) {
        // #637's covered overlap is UC10; retain the base-only exclusion in this #609 control.
        writeRun(join(d, `full_${q.name}`), [{ name: 'legwear', depth: 0.6, rects: q.rects.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: C })) }]);
        writeFileSync(join(d, `${q.name}_pose.json`), `${JSON.stringify({ width: 64, height: 64, points: q.pose }, null, 2)}\n`);
      }
      return d;
    };
    /**
     * The card's share, from its definition: of a set part's pixels (alpha above 8), those whose centre is strictly
     * nearer the other leg's segment line than its own leg's, both in the set's pose (the skeleton's segments above).
     */
    const secondLimbShare = (out: string, q: Set609, part: string): { px: number; nearer: number; share: number } | null => {
      const f = join(out, 'parts', `${q.name}_${part}.png`);
      const rec = existsSync(join(out, 'parts.json')) ? readParts(join(out, 'parts.json')).alternates?.find((a) => a.name === q.name)?.records.find((r) => r.name === part) : undefined;
      if (rec === undefined || !existsSync(f)) return null;
      const segD2 = (px: number, py: number, [[ax, ay], [bx, by]]: Seg609): number => {
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
        return (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      };
      const near = (px: number, py: number, segs: Seg609[]): number => Math.min(...segs.map((s) => segD2(px, py, s)));
      const img = readPng(f);
      let px = 0;
      let nearer = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] <= 8) continue;
          px++;
          if (near(rec.x + x + 0.5, rec.y + y + 0.5, q.other) < near(rec.x + x + 0.5, rec.y + y + 0.5, q.own)) nearer++;
        }
      }
      return { px, nearer, share: px === 0 ? 0 : nearer / px };
    };
    const shareFigures = (out: string, sets: Set609[]): string =>
      sets
        .flatMap((q) =>
          q.parts.map((p) => {
            const s = secondLimbShare(out, q, p);
            return `${q.name}_${p} ${s === null ? 'absent' : `${s.nearer}/${s.px} = ${s.share.toFixed(3)}`}`;
          }),
        )
        .join(', ');
    const splitLint = (out: string): string[] => out.split('\n').filter((l) => l.includes(' in one island (8-connected, alpha above 8), split by the nearest segment line')).map((l) => l.replace(/^\[assemble\] /, '').trim());

    // By hand, the overlap band: each set's shin crosses the other leg's line at a right angle, at (38, 30) and (26, 30),
    // inside the 8 x 8 square where the two legs' art meets. A pixel centre there is (dx, dy) off the crossing, each of
    // ±0.5, ±1.5, ±2.5, ±3.5, so its two distances are |dy| and |dx| and differ by a whole pixel or not at all: the band
    // (within 0.5 px) is the pixels with |dx| = |dy|, 4 x 4 = 16, and no other pixel of either layer is in it (every other
    // pair of distances differs by 1 or more, both lines being axis-aligned). The knee's joint line puts all 16 on the
    // shin. leg_l's parts are drawn after leg_r's (config.limbs order), so cross_l keeps its 16 and cross_r gives them.
    const crossGreenDir = crossFixture('green', crossSets, 'skeleton');
    const crossGreenOut = join(crossGreenDir, 'out');
    const crossGreen = runBuildCli([...buildArgs(crossGreenDir, crossGreenOut), '--all-sets']);
    const crossNoSetsDir = crossFixture('no-sets', [], 'skeleton');
    const crossNoSets = runBuildCli(buildArgs(crossNoSetsDir, join(crossNoSetsDir, 'out')));
    const crossLint = splitLint(crossGreen.out);
    const bandOf = (set: string, part: string): string => /; (\d+) px in the overlap band \(nearer one line than the other by 0\.5 px or less\) went to the limb drawn in front, (\d+) kept and (\d+) given$/.exec(crossLint.find((l) => l.startsWith(`LINT set "${set}" ${part}: `)) ?? '')?.slice(1).join('/') ?? 'none';
    const crossCheck = existsSync(join(crossGreenOut, 'check', 'check.json')) ? (readJsonFile(join(crossGreenOut, 'check', 'check.json')) as { PASS?: boolean; sets?: Record<string, { PASS?: boolean }> }) : null;
    const crossBaseFiles = ['parts.json', 'painting_in_rig.png', ...baseNames.map((n) => join('parts', `${n}.png`))];
    const crossBaseDiffer = crossBaseFiles.slice(1).filter((f) => !existsSync(join(crossGreenOut, f)) || !existsSync(join(crossNoSetsDir, 'out', f)) || digest(join(crossGreenOut, f)) !== digest(join(crossNoSetsDir, 'out', f)));
    const crossBaseRecords = existsSync(join(crossGreenOut, 'parts.json')) && existsSync(join(crossNoSetsDir, 'out', 'parts.json')) && JSON.stringify(readParts(join(crossGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(crossNoSetsDir, 'out', 'parts.json')).parts);
    const crossShares = crossSets.flatMap((q) => q.parts.map((p) => secondLimbShare(crossGreenOut, q, p)));
    say(
      'BU250_A_LEG_SET_WHOSE_LAYER_HOLDS_BOTH_LEGS_IN_ONE_ISLAND_SPLITS_BY_THE_NEAREST_SEGMENT_LINE_AND_EVERY_PART_HOLDS_UNDER_1_PERCENT_OF_THE_OTHER',
      crossGreen.status === 0 &&
        crossNoSets.status === 0 &&
        crossShares.every((s) => s !== null && s.px > 0 && s.share <= 0.01) &&
        crossLint.length === 4 &&
        bandOf('cross_r', 'thigh_r') === '0/0/0' &&
        bandOf('cross_r', 'shin_r') === '16/0/16' &&
        bandOf('cross_l', 'thigh_l') === '0/0/0' &&
        bandOf('cross_l', 'shin_l') === '16/16/0' &&
        !crossGreen.out.includes(' islands (8-connected') &&
        crossCheck?.PASS === true &&
        crossSets.every((q) => crossCheck.sets?.[q.name]?.PASS === true) &&
        crossBaseDiffer.length === 0 &&
        crossBaseRecords,
      `exit ${crossGreen.status} (no-sets ${crossNoSets.status}); second-limb share per set part (nearer the other leg's line / px, alpha above 8): ${shareFigures(crossGreenOut, crossSets)}; band px/kept/given: cross_r thigh_r ${bandOf('cross_r', 'thigh_r')}, shin_r ${bandOf('cross_r', 'shin_r')}, cross_l thigh_l ${bandOf('cross_l', 'thigh_l')}, shin_l ${bandOf('cross_l', 'shin_l')}; split LINT: ${crossLint.join(' | ') || 'none'}; check --all-sets PASS ${crossCheck?.PASS}; base files differing from the no-sets build: ${crossBaseDiffer.join(', ') || 'none'}, base records equal ${crossBaseRecords}; FAIL lines: ${crossGreen.out.split('\n').filter((l) => l.includes('FAIL ')).map((l) => l.trim().slice(0, 300)).join(' | ') || 'none'}`,
      'issue #609, bars 1 and 6: with no pre-split of the one-island layer, every leg set part holds at most 1 % of pixels nearer the other leg\'s segment line (the card\'s share, from its definition), the LINT names per part what was kept and given and the 16 band pixels (by hand) going to the leg drawn in front, check --all-sets is green, and the base\'s parts are the bytes a build with no set writes',
    );

    // Bar 3's mutant: every pixel of the island on the set's leg (the rule before #609, a test-only parameter of
    // assembleStage). By hand, cross_l's shin then holds the right leg's column [22, 30) x [10, 50) outside its own
    // shin's rows, nearer the right leg's line: far past 1 %.
    const crossStage = (d: string, out: string, rule: 'nearest' | 'connectivity'): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setSplit: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const crossMutOut = join(crossGreenDir, 'out-connectivity');
    const crossMut = crossStage(crossGreenDir, crossMutOut, 'connectivity');
    const mutShin = secondLimbShare(crossMutOut, crossSets[1], 'shin_l');
    say(
      'BU251_THE_MUTANT_THAT_SPLITS_BY_CONNECTIVITY_ONLY_PUTS_THE_OTHER_SHIN_BACK_IN_THE_SET_AND_GOES_RED_ON_THE_SHARE',
      crossMut.failed === null && mutShin !== null && mutShin.share > 0.01 && !crossMut.lines.some((l) => l.includes('split by the nearest segment line')),
      `setSplit "connectivity": ${crossMut.failed === null ? 'assembles' : crossMut.failed.problems.map((q) => q.code).join(', ')}; second-limb share ${shareFigures(crossMutOut, crossSets)}; split LINT lines ${crossMut.lines.filter((l) => l.includes('split by the nearest segment line')).length}`,
      'issue #609, bar 3: the share goes red when the island is kept whole — cross_l\'s shin holds the right leg\'s column again, where BU250 holds none of it',
    );

    // Bar 4: the same sets stated by `drawn` (the folded shin's angle) pose only their own leg; the other leg's place
    // would be the base's, so the layer is refused by name. By hand: each set's layer holds the other leg's whole
    // column, so all of the base's other-leg art, [22, 30) or [34, 42) x [20, 50) = 8 x 30 = 240 px, lies under it.
    const crossDrawnDir = crossFixture('drawn', crossSets, 'drawn');
    const crossDrawnOut = join(crossDrawnDir, 'out');
    const crossDrawn = runBuildCli([...buildArgs(crossDrawnDir, crossDrawnOut), '--all-sets']);
    const poseLines = crossDrawn.out.split('\n').filter((l) => l.includes('FAIL  ASSEMBLE_ALT_LIMB_POSE: '));
    const poseWant = (set: string, own: string, other: string, side: string): string =>
      `part "legs" (config.limbs.${own}, and config.limbs.${other}) (alternate set "${set}") — holds one island (8-connected, alpha above 8), and ${8 * 30} of its px lie where the base build draws ${other} ("thigh_${side}", "shin_${side}") at setup, so the layer holds both ${own} and ${other}; the set carries ${own} alone, so each pixel goes to the limb whose segment line is nearest it in the set's pose, and the set does not pose ${other}: its drawn names none of "${other}0", "${other}1", nor an ancestor of one; its place in the set is never taken from the base's — drawn would need "${other}0", "${other}1", which a subset set may not state for a bone it does not cover (CONFIG_SET_COVERS_BONE)`;
    const crossDrawnWritten = existsSync(crossDrawnOut) ? readdirSync(crossDrawnOut) : [];
    say(
      'BU252_A_DRAWN_SET_WHOSE_ONE_ISLAND_HOLDS_A_LEG_IT_DOES_NOT_POSE_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
      crossDrawn.status === 1 &&
        poseLines.length === 2 &&
        poseLines.some((l) => l.includes(poseWant('cross_r', 'leg_r', 'leg_l', 'l'))) &&
        poseLines.some((l) => l.includes(poseWant('cross_l', 'leg_l', 'leg_r', 'r'))) &&
        crossDrawnWritten.length === 0,
      `exit ${crossDrawn.status}; ${poseLines.length} ASSEMBLE_ALT_LIMB_POSE line(s): ${poseLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${crossDrawnWritten.join(', ')}]`,
      'issue #609, bar 4: a set that states only its own leg\'s angles cannot say where the other leg of its one-island layer stands, and the base\'s place is never taken for it — the layer, both limbs, the 240 px by hand and what drawn would need are named, and the build writes nothing',
    );

    // Bar 5: two legs drawn over each other. `side_l`'s skeleton stands both legs straight and 2 px apart, the right at
    // x 31 and the left at x 33 (the hips' mean stays (32, 10), so the set registers as before), its layer the two legs
    // [27, 35) and [29, 37) x [10, 50), one island. By hand: the knee's joint line, the row y = 30, crosses the layer at
    // x 27..36, offsets -5.5 .. 3.5 from the joint's 33, so the width is 10 and the half-width (the knee cap's radius) 5.
    // The left leg's line is read every 1 px down each of its two 20 px pieces, 21 readings each, 42; the right leg's
    // line is 2 px off every one (under 2 x 5 = 10, so all 42 are in the overlap) and crosses each reading's normal 2 px
    // away (under 5, so all 42 are close): 42 of 42, more than half, refused.
    const sideSets: Set609[] = [
      {
        name: 'side_l',
        parts: ['thigh_l', 'shin_l'],
        rects: [[29, 10, 37, 50], [27, 10, 35, 50]],
        drawn: {},
        pose: { ...torso609, r_hip: [31, 10], r_knee: [31, 30], r_ankle: [31, 50], l_hip: [33, 10], l_knee: [33, 30], l_ankle: [33, 50] },
        own: [[[33, 10], [33, 30]], [[33, 30], [33, 50]]],
        other: [[[31, 10], [31, 30]], [[31, 30], [31, 50]]],
      },
    ];
    const sideDir = crossFixture('side', sideSets, 'skeleton');
    const sideOut = join(sideDir, 'out');
    const side = runBuildCli([...buildArgs(sideDir, sideOut), '--all-sets']);
    const overlapLines = side.out.split('\n').filter((l) => l.includes('FAIL  ASSEMBLE_ALT_LIMB_OVERLAP: '));
    const overlapWant =
      'config.limbs.leg_l (part "legs", and config.limbs.leg_r) (alternate set "side_l") — takes "legs", which holds leg_l and leg_r in one island, and in the set\'s pose leg_r\'s segment line runs within 5 px (leg_l\'s half-width, the least cap radius of its joints) of leg_l\'s, across leg_l, at 42 of the 42 readings 1 px apart along leg_l\'s line where leg_r\'s passes within 10 px (1; more than 0.5 is most)';
    const sideWritten = existsSync(sideOut) ? readdirSync(sideOut) : [];
    // The positive control beside it: the crossing sets are not refused (a crossing at angle θ reads cos θ / 2 of its overlap, under half).
    say(
      'BU253_TWO_LEGS_WHOSE_LINES_RUN_CLOSER_THAN_THE_HALF_WIDTH_OVER_MOST_OF_THE_OVERLAP_ARE_REFUSED_WITH_THE_FIGURES',
      side.status === 1 && overlapLines.length === 1 && overlapLines[0].includes(overlapWant) && sideWritten.length === 0 && crossGreen.status === 0 && !crossGreen.out.includes('ASSEMBLE_ALT_LIMB_OVERLAP'),
      `exit ${side.status}; ${overlapLines.length} ASSEMBLE_ALT_LIMB_OVERLAP line(s): ${overlapLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${sideWritten.join(', ')}]; the crossing sets: exit ${crossGreen.status}`,
      'issue #609, bar 5: two leg lines 2 px apart under a half-width of 5 lie over each other along all 42 readings, so no line between them says whose a pixel is, and the set is refused with the figures (by hand) rather than cut down the middle; the right-angle crossings of BU250 are split, not refused',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

/**
 * A {@link treeDiff} normaliser for two builds from two config files (issue #607): `check/check.json`'s `config`
 * record names the config each build read, by path and digest, so it differs by construction. The config record
 * itself is held where it is the claim (BU210–BU212).
 */
function withoutConfigRecord(bytes: Buffer, file: string): Buffer {
  if (file !== join('check', 'check.json')) return bytes;
  const { config: _record, ...rest } = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  return Buffer.from(JSON.stringify(rest, null, 1));
}
