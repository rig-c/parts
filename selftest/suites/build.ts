import fs, {
  cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join, relative, sep } from 'node:path';
import type { MeshQualityReport } from '@rig-c/core/mesh';
import { RIGC_RENDER_RUN_FILE } from '../../fixtures/rigc_run_clock.ts';
import { runRigcRunClockChecks } from '../../fixtures/rigc_run_clock_checks.ts';
import { COINCIDE_LINE, type SupportReport } from '../../src/coincide.ts';
import { runRunRecordCliChecks, runRunRecordPureChecks } from '../../tools/check_run_record.ts';
import { counter, section, threw } from '../support.ts';
import { selftestCliArgs } from '../../fixtures/check_options.ts';
import { encodeCheckReceipt, readBuildReceipt, readBuildChild, selectedRigcCommand } from '../../tools/build-process.ts';
import { BUILD_RUN_FILE } from '../../src/runstamp.ts';
import {
  assembleConfig, EXPECTED_PARTS, FRAMED_HEAD, HEM_FULL, HEM_UNDER, HEM_UNDER_DROP, HEM_UNDER_PX,
  HEM_PLAN, hemPainting, HEAD_LAYERS, LANDSCAPE_EXPECTED_PARTS, LANDSCAPE_FULL_LAYERS,
  landscapePainting, PLAN, writeAssembleFixture,
} from '../../fixtures/assemble_fixture.ts';
import { scaleAlternateSkeleton } from '../../src/build-alternate-pose.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import type { AutoMotionCase } from '../../src/automotion.ts';
import { artifactPaths, assembleStage, build, readUnders, type AlternateCliInput, BUILD_OWNS, checkStage, RIGC_MODEL_DOCUMENT, RIGC_RUN_STAMP, withMotion, type MotionGateRun } from '../../src/build.ts';
import type { AutoMeshReport } from '../../src/rig.ts';
import { assemble, sourceInRig } from '../../src/assemble.ts';
import {
  BUILD_REPORT_FILE, findRigc, type PackLine, packageRigc, parsePackLines, PARTS_HOME_SENTENCE, rigcRunnerAt,
  SEAM_DIR, SOURCE_LINE, STILL_DIR,
} from '../../src/check.ts';
import { buildHeaderProblem } from '../../tools/atlas_population.ts';
import type { Cut } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type PartsFile, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, readPng } from '../../src/raster/index.ts';
import type { BuildSuiteDependencies } from '../../selftest.ts';
import { withoutConfigRecord } from './build-records.ts';
import { runBuildRequirementsCases } from './build-requirements.ts';
import { runBuildIdleCases } from './build-idle.ts';
import { runBuildSetsCases } from './build-sets.ts';
import { runBuildGestureCases } from './build-gesture.ts';
import { runBuildOutfitCases } from './build-outfit.ts';
import { runBuildLimbsCases } from './build-limbs.ts';
import { runBuildIslandsCases } from './build-islands.ts';
import { runBuildOverlapCases } from './build-overlap.ts';

/** Ordered artifact identity, using the host's canonical filesystem spelling on both sides. */
function sameOutputFiles(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && actual.every((file, i) =>
    existsSync(file) && statSync(file).isFile() && existsSync(expected[i]) && statSync(expected[i]).isFile() &&
    realpathSync.native(file) === realpathSync.native(expected[i]));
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
    {
      const part = 'cloth';
      const report: MeshQualityReport = {
        spec: 'mesh-quality-report/1', operation: 'compare',
        effective: {
          preset: null, attachments: [], sourceBounds: null, referenceArtFit: null, candidateArtFit: null,
          targets: null, referenceHull: null, motionBounds: null, protect: null, influences: null,
          boneOrder: null, schedule: null, budget: null,
        },
        poser: null, motionRequired: true, sourceCounts: null, reference: null, candidates: [], termination: null,
      };
      const row = { part, mode: 'auto', deformation: 'unmeasured', quality_report: report } as AutoMeshReport;
      const refused: MotionGateRun = { part, report: null, reference: null, problems: [], notCompared: null, referenceModel: null };
      const measured = { ...refused, report };
      const bounds = [0.25, 0.75].map(maxLocalDeformation => ({ part, motion: { maxLocalDeformation } }) as AutoMotionCase);
      const [untouched] = withMotion([row], [refused, measured], bounds);
      const [written] = withMotion([row], [measured, refused], bounds);
      const boundsWritten = 'mode' in written && written.mode === 'auto' && typeof written.deformation !== 'string'
        ? written.deformation.bounds.maxLocalDeformation
        : undefined;
      say('BU1874_MOTION_REPORT_USES_FIRST_RUN_AND_FIRST_CASE_FOR_EACH_PART',
        untouched === row && boundsWritten === 0.25,
        `first run without a report preserved the row: ${untouched === row}; first case wrote bound ${boundsWritten}`,
        'a later same-part run or case cannot replace the first entry, including a run without a report');
    }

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
    {
      const config = join(dir, 'config.json');
      const source = join(dir, 'painting.png'), full = join(dir, 'full'), head = join(dir, 'head');
      const alt = { name: 'spare', source, full, head };
      const run = (folder: string, alts: readonly AlternateCliInput[]) => assembleStage(
        { config, source, full, head, seam: 'near-white', alts },
        { partsDir: join(folder, 'parts'), partsJson: join(folder, 'parts.json'), recomposite: join(folder, 'flat.png'), errorMap: join(folder, 'error.png') },
        () => {},
      );
      const green = run(join(dir, 'alternate-ok'), [alt]);
      const refusedDir = join(dir, 'alternate-refused');
      const overrides = [alt, alt, Object.create(alt), { ...alt, name: '../outside' }, { ...alt, name: 'bad\0name' },
        { ...alt, name: Infinity }, { name: 'missing' }, { ...alt, name: '\ud800' }] as unknown as AlternateCliInput[];
      overrides.length++;
      const refused = refusals(() => run(refusedDir, overrides));
      const objects = refused?.problems.map(p => p.object);
      const required = ['[1].name', '[2].name', '[2].source', '[2].full', '[2].head', '[3].name', '[4].name',
        '[5].name', '[6].source', '[6].full', '[7].name', '[8]'].map(suffix => `assemble.alts${suffix}`);
      say('BU1884A_ALTERNATE_OVERRIDES_ARE_CHECKED_BEFORE_MERGING_OR_WRITING',
        green.parts.alternates?.[0]?.name === alt.name && !existsSync(refusedDir) &&
          refused?.problems.every(p => p.code === 'ASSEMBLE_ALT_INPUT') === true &&
          JSON.stringify(objects) === JSON.stringify(required),
        codes(refused), 'an override must neither replace a previous override silently nor reach an output path with an unsafe prefix');

      const cut: Cut = { from: 'topwear', into: 'piece', draw: 'front', overlap: 0, polygon: [[0, 0], [2, 0], [0, 2]] };
      const pair = readUnders(config, [cut, { ...cut, under: 'painting.png' }]);
      const cuts = [Object.assign(Object.create({ under: 'painting.png' }), cut), { ...cut, under: null },
        { ...cut, under: Object.create({ plate: 'plate' }) }, { ...cut, under: Infinity }] as unknown as Cut[];
      cuts.length++;
      const badCuts = refusals(() => readUnders(config, cuts));
      say('BU1884B_CUT_UNDERS_REQUIRE_OWN_PATHS_AND_DENSE_CUTS',
        pair[0] === null && pair[1]?.width === readPng(source).width && badCuts?.problems.length === cuts.length &&
          badCuts.problems.every((p, i) => p.code === 'ASSEMBLE_UNDER_INPUT' && p.object.startsWith(`config.assemble.cuts[${i}]`)),
        codes(badCuts), 'missing cut rows and malformed plate references must be named at each cut before path resolution');
    }
    {
      const frame = { ...fixtureInput(dir), seamRule: 'near-white' as const };
      const valid = assemble(frame);
      for (const key of ['rigScale', 'headBox'] as const) {
        for (const inherited of [false, true]) {
          const plant = { ...frame };
          Reflect.deleteProperty(plant, key);
          if (inherited) Object.setPrototypeOf(plant, { [key]: frame[key] });
          const error = refusals(() => assemble(plant));
          say(`BU1817_FRAME_${key}_${inherited ? 'INHERITED' : 'ABSENT'}`,
            valid.parts.parts.length > 0 && error?.problems.some(p => p.code === 'ASSEMBLE_FIELD_PRESENT' && p.object === `assemble.${key}`) === true,
            `${key} -> ${codes(error)}`, 'Direct assembly needs its own frame before any crop or resize.');
        }
      }
    }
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

    const points = Object.fromEntries(KEYPOINT_NAMES.map(key => [key, [1, 2]]));
    const skeleton = { width: 4, height: 4, points };
    const key = KEYPOINT_NAMES[0];
    const scaled = scaleAlternateSkeleton(skeleton, [8, 12]);
    const badSkeletons = [
      { ...skeleton, width: JSON.parse('1e999') },
      { ...skeleton, height: Number.MIN_VALUE },
      { ...skeleton, points: Object.create(points) },
      ...[null, '1', NaN, Infinity, -Infinity, Number.MAX_VALUE].map(x => ({ ...skeleton, points: { ...points, [key]: [x, 2] } })),
    ];
    say(
      'BU1829_ALTERNATE_SKELETON_FINITE_COORDINATES',
      scaled?.[key][0] === 2 && scaled[key][1] === 6 && badSkeletons.every(raw => scaleAlternateSkeleton(raw, [8, 12]) === null),
      `scaled first point ${JSON.stringify(scaled?.[key])}, ${badSkeletons.length} invalid skeletons`,
      'alternate points must be declared finite numbers and remain finite when scaled to the rig',
    );

    // The artifact beside rigc's model document (rig-c writes skeleton.model.json since 1.6): three paths, the
    // document not counted as a second skeleton; a second skeleton JSON beside it is still refused naming both.
    const art = join(dir, 'artifact');
    mkdirSync(art, { recursive: true });
    for (const f of ['skeleton.json', 'skeleton.atlas', 'skeleton.png', RIGC_MODEL_DOCUMENT]) writeFileSync(join(art, f), '');
    const artPack = parsePackLines(['  ..    pack: skeleton.png 4x4, 1 region(s), 50.0% covered, padding 2, page edges free']);
    const withModel = artifactPaths(art, artPack).map((a) => relative(art, a));
    for (const [file, role, detail] of [
      ['skeleton.json', 'skeleton JSON', `holds 0 .json file(s) []; the packed build writes exactly one besides rigc's ${RIGC_MODEL_DOCUMENT} and ${RIGC_RUN_STAMP}`],
      ['skeleton.atlas', 'atlas', 'holds 0 .atlas file(s) []; the packed build writes exactly one'],
      ['skeleton.png', 'packed page', 'the pack line names skeleton.png, which is not on disk'],
    ]) {
      const path = join(art, file);
      rmSync(path);
      mkdirSync(path);
      const refused = refusals(() => artifactPaths(art, artPack));
      rmSync(path, { recursive: true });
      writeFileSync(path, '');
      const restored = artifactPaths(art, artPack).map(a => relative(art, a));
      say(
        `BU1799_DIRECTORY_CANNOT_REPLACE_${file.split('.')[1].toUpperCase()}`,
        refused?.problems.length === 1 && refused.problems[0].code === 'BUILD_ARTIFACT_PRESENT' &&
          refused.problems[0].object === `${art} ${role}` && refused.problems[0].detail === detail &&
          restored.join(',') === 'skeleton.json,skeleton.atlas,skeleton.png',
        `${file} as a directory -> ${codes(refused)}; restored files -> ${restored.join(', ')}`,
        'an entry with the expected spelling must also be a file before build reports the packed artifact',
      );
    }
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
    rmSync(join(art, 'other.json'));
    const firstPage = artPack[0];
    const secondPage = { ...firstPage, page: 'z-page.png' };
    writeFileSync(join(art, secondPage.page), '');
    const multiPage = artifactPaths(art, [secondPage, firstPage]).map(path => relative(art, path));
    const sparsePack = [firstPage];
    sparsePack.length = 2;
    const inheritedIndex = [firstPage];
    inheritedIndex.length = 2;
    Object.setPrototypeOf(inheritedIndex, Object.assign(Object.create(Array.prototype), { 1: secondPage }));
    const inheritedPage: unknown = Object.create({ page: secondPage.page });
    const malformedPacks: ReadonlyArray<readonly [string, readonly unknown[], number]> = [
      ['SPARSE_ROW', sparsePack, 1],
      ['NULL_ROW', [firstPage, null], 1],
      ['NULL_PAGE', [{ ...firstPage, page: null }], 0],
      ['INHERITED_ROW', inheritedIndex, 1],
      ['INHERITED_PAGE', [inheritedPage], 0],
    ];
    for (const [kind, pack, index] of malformedPacks) {
      const refused = refusals(() => artifactPaths(art, pack as readonly PackLine[]));
      const problem = refused?.problems[0];
      say(
        `BU1829_PACK_${kind}_IS_REFUSED`,
        refused?.problems.length === 1 && problem?.code === 'BUILD_ARTIFACT_PRESENT' &&
          problem.object === `${art} packed page` && problem.detail.includes(`pack[${index}].page`),
        `${kind}: ${codes(refused)} — ${problem?.detail ?? ''}`,
        'every row must exist in the pack array itself and carry its own page filename',
      );
    }
    const missingPage = refusals(() => artifactPaths(art, [{ ...firstPage, page: 'missing.png' }]));
    say(
      'BU1829_PACK_PAGE_ORDER_AND_MISSING_FILE_DETAIL',
      multiPage.join(',') === 'skeleton.json,skeleton.atlas,z-page.png,skeleton.png' &&
        missingPage?.problems.length === 1 && missingPage.problems[0].code === 'BUILD_ARTIFACT_PRESENT' &&
        missingPage.problems[0].object === `${art} packed page` &&
        missingPage.problems[0].detail === 'the pack line names missing.png, which is not on disk',
      `two pages: ${multiPage.join(', ')}; missing page: ${missingPage?.problems[0]?.detail ?? ''}`,
      'distinct pages keep pack order and an absent filename keeps its artifact refusal detail',
    );
    const pageAlias = 'page-alias.png';
    const atlasAlias = 'atlas-alias.png';
    linkSync(join(art, firstPage.page), join(art, pageAlias));
    linkSync(join(art, 'skeleton.atlas'), join(art, atlasAlias));
    const aliasedPacks: ReadonlyArray<readonly [string, readonly PackLine[], string]> = [
      ['REPEATED_PAGE', [firstPage, firstPage], `pack[0] "${firstPage.page}"`],
      ['SKELETON_AS_PAGE', [{ ...firstPage, page: 'skeleton.json' }], 'the skeleton JSON "skeleton.json"'],
      ['ATLAS_AS_PAGE', [{ ...firstPage, page: 'skeleton.atlas' }], 'the atlas "skeleton.atlas"'],
      ['LINK_TO_PAGE', [firstPage, { ...firstPage, page: pageAlias }], `pack[0] "${firstPage.page}"`],
      ['LINK_TO_ATLAS', [{ ...firstPage, page: atlasAlias }], 'the atlas "skeleton.atlas"'],
    ];
    for (const [kind, pack, owner] of aliasedPacks) {
      const refused = refusals(() => artifactPaths(art, pack));
      const problem = refused?.problems[0];
      say(
        `BU1829_PACK_${kind}_IS_REFUSED`,
        refused?.problems.length === 1 && problem?.code === 'BUILD_ARTIFACT_PRESENT' &&
          problem.object === `${art} packed page` && problem.detail.includes(`shares the same file as ${owner}`),
        `${kind}: ${codes(refused)} — ${problem?.detail ?? ''}`,
        'each reported artifact must identify a different file on disk',
      );
    }
    rmSync(join(art, 'skeleton.atlas'));
    linkSync(join(art, 'skeleton.json'), join(art, 'skeleton.atlas'));
    const sharedAtlas = refusals(() => artifactPaths(art, artPack));
    const sharedAtlasProblem = sharedAtlas?.problems[0];
    say(
      'BU1829_PACK_ATLAS_SHARING_SKELETON_FILE_IS_REFUSED',
      sharedAtlas?.problems.length === 1 && sharedAtlasProblem?.code === 'BUILD_ARTIFACT_PRESENT' &&
        sharedAtlasProblem.object === `${art} atlas` &&
        sharedAtlasProblem.detail.includes('shares the same file as the skeleton JSON "skeleton.json"'),
      `linked atlas: ${codes(sharedAtlas)} — ${sharedAtlasProblem?.detail ?? ''}`,
      'the atlas and skeleton are separate artifacts even when their names use different extensions',
    );

    const { skirtBox, reqFile, hang } = runBuildRequirementsCases({
      torsoTop, moving, dir, runBuildCli, buildArgs, say, readJsonFile, treeDiff, treeProductFiles,
      entries, ROOT, out, checkBuildMatchesModel,
    });
    runBuildIdleCases({
      skirtBox, torsoTop, moving, dir, runBuildCli, buildArgs, say, readJsonFile, tipGap, POSE_BAR,
      reqFile, treeDiff, treeProductFiles, green, refusals, out, wideOut, expectedTree, entries,
      reportRunner, suiteRigc, hang,
    });
    const { liveRigc } = runBuildSetsCases({
      dir, runBuildCli, say, entries, readJsonFile, moving, buildArgs, out, torsoTop, skirtBox, checkBarIs,
      failedCheckBars, suiteRigc, spawnRigc,
    });
    const { gestBaseCfg, baseArmFull, waveArmFull, noGestRun } = runBuildGestureCases({
      dir, moving, runBuildCli, buildArgs, readJsonFile, liveRigc, wrapDegrees, readPartSet, refusals,
      buildRig, say, entries,
    });
    runBuildOutfitCases({
      dir, ROOT, runBuildCli, buildArgs, readJsonFile, say,
    });
    const { digest, NAVY_SHORTS, shortsLayer, shortsConfig, shortsPainting, writeFittedShorts, baseNames } = runBuildLimbsCases({
      dir, gestBaseCfg, baseArmFull, runBuildCli, buildArgs, readJsonFile, say, refusals, entries,
      waveArmFull, runCli, noGestRun,
    });
    runBuildIslandsCases({
      dir, refusals, digest, say, runBuildCli, buildArgs, NAVY_SHORTS, shortsLayer,
    });
    runBuildOverlapCases({
      dir, shortsConfig, shortsPainting, shortsLayer, writeFittedShorts, runBuildCli, buildArgs,
      readJsonFile, baseNames, digest, say, refusals,
    });
    const emptyArtErr = refusals(() => artifactPaths('', []));
    const nulArtErr = refusals(() => artifactPaths('bad\0dir', []));
    const noRun = { rig: () => ({ status: 1, out: '' }), check: () => ({ status: 1, out: '' }), checkBin: 'rigc', scratch: join(dir, 'unused-scratch') };
    const emptyOutRes = build({ source: '', full: '', head: null, config: '', out: '', pageEdges: 'free', loop: false }, noRun, () => {});
    const nulOutRes = build({ source: '', full: '', head: null, config: '', out: 'bad\0out', pageEdges: 'free', loop: false }, noRun, () => {});
    say('BU1907_EMPTY_OR_NUL_BUILD_PATHS_REFUSED_CLEANLY',
      (emptyArtErr?.problems.some(p => p.code === 'BUILD_ARTIFACT_PRESENT') ?? false) &&
        (nulArtErr?.problems.some(p => p.code === 'BUILD_ARTIFACT_PRESENT') ?? false) &&
        emptyOutRes.stoppedAt === 'assemble' && nulOutRes.stoppedAt === 'assemble',
      `artifact empty=${emptyArtErr?.problems.map(p => p.code).join(',')} nul=${nulArtErr?.problems.map(p => p.code).join(',')}; build empty=${emptyOutRes.stoppedAt} nul=${nulOutRes.stoppedAt}`,
      'empty or NUL buildDir/out paths must be refused as PartsError rather than reaching fs syscalls');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
