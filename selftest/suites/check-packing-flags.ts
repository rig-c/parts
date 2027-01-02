/** Check seated, packing, flag, and exit controls (CK05–CK54, CK1273, CK1394, CK1884B/C). */
import fs, { copyFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { renderPackedIdle } from '../../src/check-idle-render.ts';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { checkStage, rigStage } from '../../src/build.ts';
import { CHECK_PARTS } from '../../fixtures/checkrig.ts';
import {
  BUILD_REPORT_FILE,
  checkBarOutcomes,
  checkStatuses,
  DEFAULT_PACK_MODE,
  DEFAULT_PAGE_EDGES,
  findRigc,
  GATE_PROFILE,
  GEOMETRY_FILE,
  packageRigc,
  PACK_PAGE_SIZE,
  parsePackLines,
  parsePageSize,
  readCheckInputs,
  readGeometry,
  requirementsFileRecord,
  requireRigcVersion,
  RIGC_GEOMETRY_VERSION,
  type RigcRunner,
  rigcRunnerAt,
  runCheck,
  stretchLine,
  warningsClause,
} from '../../src/check.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { requirementsNotPass } from '../../src/check-bars.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster } from '../../src/raster/index.ts';
import {
  ROOT,
  buildReportForwardProblem,
  codes,
  failLine,
  isDriveRecord,
  readJsonFile,
  refusals,
  runCli,
  spawnRigc,
  suiteRigc,
  writeCheckRig,
  writeRigFixture,
} from '../../selftest.ts';

type CheckSay = (name: string, pass: boolean, detail: string, why: string) => void;
type CheckCliResult = ReturnType<typeof runCli>;
type CheckJson = ReturnType<typeof readJsonFile>;
type CheckPack = ReturnType<typeof parsePackLines>;
type CheckStock = ReturnType<typeof rigcRunnerAt>;

export function runCheckPackingFlagControls(
  dir: string,
  rig: string,
  out: string,
  ok: CheckCliResult,
  fig: CheckJson,
  pack: CheckPack,
  stock: CheckStock,
  say: CheckSay,
): void {
    // Issue #231: the seated figure — legs that swing, a raised forearm on its own chain, a still cut piece. Without a
    // declaration every bar reads it as main does and four fail; with the scene file's not_planted, not_swinging and
    // rises the run passes, and each line it relaxes names the exception first.
    const redRig = join(dir, 'red');
    writeCheckRig(redRig, { opaqueFront: true });
    const red = runCli(['check', '--rig', redRig, '--out', join(dir, 'red-out')]);
    const rl = failLine(red.out, 'CHECK_RIGC_GREEN');
    const gateFile = existsSync(join(dir, 'red-out', 'gate_spine-html.txt')) ? readFileSync(join(dir, 'red-out', 'gate_spine-html.txt'), 'utf8') : '';
    say(
      'CK05_A_RIG_RIGC_REFUSES_SURFACES_RIGCS_ASSERTION_BY_NAME_AND_WRITES_NO_VERDICT',
      red.status === 1 && rl !== null && rl.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') && gateFile.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') && !existsSync(join(dir, 'red-out', 'check.json')),
      `exit ${red.status}; ${rl === null ? 'no CHECK_RIGC_GREEN line' : rl.trim().slice(0, 140)}…; gate file ${gateFile.includes('A19_') ? 'quotes A19' : 'does not quote A19'}; check.json ${existsSync(join(dir, 'red-out', 'check.json')) ? 'WRITTEN' : 'not written'}`,
      "an opaque part is refused by rigc's own A19 under rig-play; the refusal an agent reads has to be rigc's line, not a paraphrase of it, and a red build leaves no check.json that could be mistaken for a verdict",
    );

    const greenForwardProblem = buildReportForwardProblem(out, rig);
    const sameReportBytes = existsSync(join(out, BUILD_REPORT_FILE)) && existsSync(join(dir, 'out2', BUILD_REPORT_FILE)) && readFileSync(join(out, BUILD_REPORT_FILE)).equals(readFileSync(join(dir, 'out2', BUILD_REPORT_FILE)));
    const droppedForwardOut = join(dir, 'dropped-report-forward-out');
    runCheck(rig, droppedForwardOut, (args) => {
      if (args[0] === 'build' && args.includes('--report')) {
        const idx = args.indexOf('--report');
        return stock([...args.slice(0, idx), ...args.slice(idx + 2)]);
      }
      return stock(args);
    }, undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const droppedForwardMissingProblem = buildReportForwardProblem(droppedForwardOut, rig);
    if (existsSync(join(out, BUILD_REPORT_FILE))) cpSync(join(out, BUILD_REPORT_FILE), join(droppedForwardOut, BUILD_REPORT_FILE));
    const droppedForwardUnboundProblem = buildReportForwardProblem(droppedForwardOut, rig);
    const tamperedForwardOut = join(dir, 'tampered-report-forward-out');
    cpSync(out, tamperedForwardOut, { recursive: true });
    writeFileSync(join(tamperedForwardOut, BUILD_REPORT_FILE), `${readFileSync(join(tamperedForwardOut, BUILD_REPORT_FILE), 'utf8').trimEnd()}\n\n`);
    const tamperedForwardProblem = buildReportForwardProblem(tamperedForwardOut, rig);
    const redReport = readJsonFile(join(dir, 'red-out', BUILD_REPORT_FILE));
    const redReportGates = Array.isArray(redReport?.gates) ? redReport.gates.filter(isDriveRecord) : [];
    const redReportHasA19 =
      redReport?.spec === 'build-report/1' &&
      redReport.command === 'build' &&
      redReportGates.length > 0 &&
      redReportGates.some((g) => Array.isArray(g.failures) && g.failures.some((f) => isDriveRecord(f) && f.code === 'A19_OVERLAY_PNGS_HAVE_ALPHA'));
    say(
      'CK1394_PRIMARY_COMPILE_FORWARDS_BUILD_REPORT_BOUND_TO_RUN_JSON_AND_DROPPING_THE_FORWARD_OR_FAILING_COMPILE_IS_CAUGHT',
      greenForwardProblem === null &&
        sameReportBytes &&
        (droppedForwardMissingProblem?.startsWith('BUILD_REPORT_FORWARD:') && droppedForwardMissingProblem.includes('file does not exist')) === true &&
        (droppedForwardUnboundProblem?.startsWith('BUILD_REPORT_FORWARD:') && droppedForwardUnboundProblem.includes(`outputs[] — lacks ../${BUILD_REPORT_FILE}`)) === true &&
        (tamperedForwardProblem?.startsWith('BUILD_REPORT_FORWARD:') && tamperedForwardProblem.includes(`outputs[../${BUILD_REPORT_FILE}].sha256`)) === true &&
        red.status === 1 &&
        redReportHasA19,
      `green -> ${greenForwardProblem ?? 'ok'}, deterministic bytes=${sameReportBytes}; planted dropped --report -> ${droppedForwardMissingProblem ?? 'MISSED'}; planted stale report without --report -> ${droppedForwardUnboundProblem ?? 'MISSED'}; planted tampered report -> ${tamperedForwardProblem ?? 'MISSED'}; failing compile (exit ${red.status}) report -> spec=${JSON.stringify(redReport?.spec)} A19=${redReportHasA19}`,
      'issue #1394: runCheck passes --report <out>/build-report.json on the primary packed compile that writes build/run.json, binding the report sha256 in run.json outputs[] alongside rig/motion inputs[], leaving the failing report on a red compile, and failing by name if --report is dropped',
    );

    const holeRig = join(dir, 'hole');
    writeCheckRig(holeRig);
    rmSync(join(holeRig, 'motion.json'));
    rmSync(join(holeRig, 'parts', `${CHECK_PARTS[1].name}.png`));
    const hole = refusals(() => readCheckInputs(holeRig));
    say(
      'CK06_A_RIG_DIRECTORY_MISSING_TWO_INPUTS_IS_REFUSED_NAMING_BOTH',
      codes(hole).includes('CHECK_INPUT_PRESENT') && codes(hole).includes('CHECK_PART_PNG_PRESENT') && (hole?.problems.length ?? 0) === 2,
      `refused: ${codes(hole)}`,
      'readers collect every problem and throw once, so one run names everything that is missing',
    );

    const alternatePngTwin = join(dir, 'check-part-png-twin');
    writeCheckRig(alternatePngTwin);
    const twinPartsPath = join(alternatePngTwin, 'parts.json');
    const twinParts = readParts(twinPartsPath);
    const basePng = 'parts/back.png';
    const alternatePng = 'parts/side_back.png';
    twinParts.alternates = [{
      name: 'side', slots: { back: 'side_back' }, records: [twinParts.parts[0]], ghost_px: {},
      recomposite: { mean_abs: 0, within_limit: 1, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 1, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] },
    }];
    writeFileSync(twinPartsPath, serializeParts(twinParts));
    copyFileSync(join(alternatePngTwin, basePng), join(alternatePngTwin, alternatePng));
    const badPngRig = join(dir, 'check-part-png-plants');
    cpSync(alternatePngTwin, badPngRig, { recursive: true });
    writeFileSync(join(badPngRig, basePng), 'not a png');
    writeFileSync(join(badPngRig, alternatePng), readFileSync(join(alternatePngTwin, alternatePng)).subarray(0, 8));
    const absentMotion = join(badPngRig, 'motion.json');
    rmSync(absentMotion);
    const badPngOut = join(dir, 'check-part-png-out');
    let badPngCalls = 0;
    const badPngs = refusals(() => runCheck(badPngRig, badPngOut, () => {
      badPngCalls++;
      return { status: 1, out: 'unexpected rigc call' };
    }));
    const pngProblems = badPngs?.problems.slice(1) ?? [];
    say(
      'CK1884B_CORRUPT_PART_PNGS_ARE_COLLECTED_WITH_INPUT_REFUSALS',
      readCheckInputs(alternatePngTwin).parts?.alternates?.[0].name === 'side' &&
        codes(badPngs) === `CHECK_INPUT_PRESENT ${absentMotion}; CHECK_PART_PNG_DECODES part "back"; CHECK_PART_PNG_DECODES set "side" part "back"` &&
        [basePng, alternatePng].every((png, i) => pngProblems[i]?.detail.includes(`${join(badPngRig, png)} does not read as a PNG`)) &&
        badPngCalls === 0 && !existsSync(badPngOut),
      `refused: ${codes(badPngs)}; rigc calls: ${badPngCalls}`,
      'the valid base and alternate PNGs read; a non-PNG base and a truncated alternate are both named after the missing motion input, before any runner call or output',
    );

    const idleTick = 1 / IDLE_FPS;
    const idleSidecar = (name: string, frames: readonly string[]): string => {
      const home = join(dir, name);
      fs.mkdirSync(join(home, 'idle'), { recursive: true });
      const pixel = encodePngBytes(newRaster(1, 1));
      for (const frame of frames) writeFileSync(join(home, 'idle', frame), pixel);
      writeFileSync(join(home, 'frames.json'), JSON.stringify({
        spec: 'rigc-frames/1',
        sets: [{ dir: 'idle', animation: 'idle', fps: IDLE_FPS, stride: 1, duration: idleTick, sampled: frames.length, written: frames.length }],
        viewport: { x: 0, y: 0, width: 1, height: 1, scale: 1, pixelWidth: 1, pixelHeight: 1 },
        background: [0, 0, 0, 255],
      }));
      return home;
    };
    const completeIdle = idleSidecar('check-complete-idle', ['f0000.png', 'f0001.png']);
    const emptyIdle = idleSidecar('check-empty-idle', []);
    const zeroExitRender: RigcRunner = () => ({ status: 0, out: '' });
    const complete = renderPackedIdle(zeroExitRender, join(out, 'build'), completeIdle, idleTick, undefined);
    const emptyRenderProblem = refusals(() => renderPackedIdle(zeroExitRender, join(out, 'build'), emptyIdle, idleTick, undefined));
    say(
      'CK1884C_EMPTY_IDLE_RENDER_REFUSES_WITH_NO_LAST_FRAME',
      complete.idle.frames.map(frame => frame.name).join(',') === 'f0000.png,f0001.png' &&
        codes(emptyRenderProblem) === 'CHECK_LOOP_LAST_FRAME_AT_DURATION idle frame (none)' &&
        emptyRenderProblem?.problems[0].detail.includes('sampled 0 frame(s), wrote 0 at stride 1, no last frame') === true,
      `complete: ${complete.idle.frames.length} frames; empty: ${codes(emptyRenderProblem)}`,
      'a successful render exit and a sidecar with zero frames cannot supply loop endpoints',
    );

    const holed = join(dir, 'holed');
    const holeBlock = {
      mean_abs: 3.5,
      within_limit: 8,
      within_share: 0.9,
      error_limit: 40,
      error_px: 900,
      covered_alpha: 128,
      uncovered_error_px: 700,
      hole_count: 2,
      holes_listed: 5,
      holes: [
        { px: 600, x: 30, y: 40, w: 18, h: 40, borders: [{ part: 'back', px: 40 }] },
        { px: 100, x: 0, y: 0, w: 4, h: 25, borders: [] },
      ],
    };
    writeCheckRig(holed, { recomposite: holeBlock });
    const hr = runCli(['check', '--rig', holed, '--out', join(dir, 'holed-out')]);
    const hf = readJsonFile(join(dir, 'holed-out', 'check.json'));
    const hl = hf?.RECOMPOSITE_HOLES as Record<string, unknown> | undefined;
    const printed = hr.out.split('\n').find((l) => l.startsWith('  RECOMPOSITE_HOLES: ')) ?? null;
    say(
      'CK15_A_RECORDED_HOLE_IS_REPORTED_IN_CHECK_JSON_AND_DOES_NOT_FAIL_THE_CHECK',
      hr.status === 0 &&
        hf?.PASS === true &&
        hr.out.includes('check: PASS') &&
        !hr.out.includes('FAIL  CHECK_RECOMPOSITE') &&
        hl !== undefined &&
        JSON.stringify(hl) === JSON.stringify({ status: 'REPORTED', error_px: 900, uncovered_error_px: 700, hole_count: 2, largest: { px: 600, box: '30,40 18x40', borders: ['back 40 px'] } }) &&
        printed === '  RECOMPOSITE_HOLES: REPORTED — error_px 900; uncovered_error_px 700; hole_count 2; largest px 600, box 30,40 18x40, borders back 40 px',
      `exit ${hr.status}, PASS ${String(hf?.PASS)}; check.json RECOMPOSITE_HOLES ${JSON.stringify(hl)}; console ${printed?.trim() ?? 'no RECOMPOSITE_HOLES line'}`,
      "the hole class the seam cannot see — a pixel no part holds is missing from the setup pose and from the flat stack alike — reaches check.json from parts.json's recomposite block, figure for figure, as a line with no bar: 600 px of hole leaves a green rig green",
    );

    // TEXTURE_STRETCH (issue #31): a mesh the idle stretches by a hand-computed ratio, the same geometry forged, the no-mesh and no-file SKIPs, the version gate.
    const noMesh = fig?.TEXTURE_STRETCH as { status?: string; reason?: string } | undefined;
    const absentPath = join(dir, 'no-such-dir', GEOMETRY_FILE);
    const absent = stretchLine(readGeometry(absentPath, 1), absentPath, []);
    say(
      'CK34_TEXTURE_STRETCH_SKIPS_BY_NAME_ON_A_RIG_WITH_NO_MESH_AND_ON_A_MISSING_GEOMETRY_FILE',
      noMesh?.status === 'SKIP' &&
        noMesh.reason === 'the rig draws no mesh attachment (every slot is a region), so there is no triangle to stretch' &&
        ok.out.includes('  TEXTURE_STRETCH: SKIP — the rig draws no mesh attachment') &&
        absent.status === 'SKIP' &&
        absent.reason.startsWith(`${absentPath} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it`),
      `CK01's two-region fixture: ${noMesh?.status} — ${noMesh?.reason}; no file: ${absent.status} — ${'reason' in absent ? String(absent.reason).slice(0, 120) : ''}`,
      'a rig with nothing to stretch is unmeasured, not certified, and says which of the two reasons it is',
    );

    const calls: string[] = [];
    const oldRigc: RigcRunner = (args) => {
      calls.push(args.join(' '));
      return args[0] === '--version' ? { status: 0, out: '1.3.0\n' } : { status: 1, out: 'this stub builds nothing' };
    };
    const old = refusals(() => runCheck(rig, join(dir, 'old-rigc-out'), oldRigc, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const accepts = (out: string): boolean => refusals(() => requireRigcVersion(() => ({ status: 0, out }))) === null;
    say(
      'CK35_A_RIGC_BELOW_THE_GEOMETRY_VERSION_IS_REFUSED_BY_VERSION_BEFORE_ANYTHING_IS_BUILT',
      old !== null &&
        old.problems.length === 1 &&
        old.problems[0].code === 'CHECK_RIGC_VERSION' &&
        old.problems[0].detail.startsWith(`is 1.3.0; rig-c ${RIGC_GEOMETRY_VERSION} or later is required`) &&
        calls.join('|') === '--version' &&
        !existsSync(join(dir, 'old-rigc-out', 'build')) &&
        accepts(`${RIGC_GEOMETRY_VERSION}\n`) &&
        accepts('1.10.0\n') &&
        accepts('2.0.0\n') &&
        !accepts('1.3.9\n') &&
        !accepts('not a version\n'),
      `a stub printing 1.3.0: ${codes(old)} — ${old?.problems[0].detail.slice(0, 90) ?? ''}…; rigc calls ${JSON.stringify(calls)}; accepted 1.4.0 ${accepts('1.4.0\n')}, 1.10.0 ${accepts('1.10.0\n')}, 2.0.0 ${accepts('2.0.0\n')}; refused 1.3.9 ${!accepts('1.3.9\n')}, no version ${!accepts('not a version\n')}`,
      'an old rigc would fail on --geometry only after the build and validate had run, naming a flag; the version is asked first and compared as numbers (1.10.0 is after 1.4.0, which a string comparison gets backwards)',
    );

    const slotless = join(dir, 'slotless');
    writeCheckRig(slotless);
    const sr = JSON.parse(readFileSync(join(slotless, 'rig.json'), 'utf8')) as { slots: Array<{ name: string }> };
    sr.slots = sr.slots.filter((sl) => sl.name !== CHECK_PARTS[1].name);
    writeFileSync(join(slotless, 'rig.json'), JSON.stringify(sr));
    const noSlot = refusals(() => readCheckInputs(slotless));
    say(
      'CK14_A_PART_WITH_NO_SLOT_OF_ITS_NAME_IS_REFUSED_BEFORE_ANYTHING_IS_RENDERED',
      noSlot !== null && noSlot.problems.length === 1 && noSlot.problems[0].code === 'CHECK_PART_SLOT_PRESENT' && noSlot.problems[0].object === `part "${CHECK_PARTS[1].name}"`,
      `refused: ${codes(noSlot)}; ${noSlot?.problems[0].detail.slice(0, 120) ?? ''}`,
      'the judgement lines render a part alone by the slot of its own name; a rig that broke that contract would make them measure another part, or nothing, in silence',
    );

    const found = findRigc(ROOT, '');
    const nowhere = refusals(() => findRigc(dir, ''));
    say(
      'CK07_RIGC_IS_FOUND_BESIDE_THE_PACKAGE_AND_A_MISS_IS_REFUSED_NAMING_WHERE_IT_LOOKED',
      found === packageRigc(ROOT) && codes(nowhere).startsWith('CHECK_RIGC_PRESENT') && (nowhere?.problems[0].detail.includes(join(dir, 'node_modules', '.bin', 'rigc')) ?? false),
      `from the package: ${relative(ROOT, found)}; from ${relative(tmpdir(), dir)} with an empty PATH: ${nowhere?.problems[0].detail.slice(0, 120) ?? 'found one'}…`,
      'a missing rigc must say which binary and where it looked, not surface as a spawn error',
    );

    // --page-edges and --pack-shape: the default run above packed under free and polygon, and pot and rect are rigc's
    // own defaults, so each value is held to a direct rigc build of the same rig with the same flags — the page bytes
    // are rigc's, never a typed figure.
    // At the depth check's own build/ sits (<dir>/<name>/build), so skeleton.json's relative images path is the same text.
    const direct = (name: string, extra: readonly string[]): string => {
      const d = join(dir, name, 'build');
      spawnSync(suiteRigc(), ['build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'), '--out', d, '--profile', GATE_PROFILE, '--pack', ...extra], { encoding: 'utf8', maxBuffer: 1 << 26 });
      return d;
    };
    const ARTIFACT = ['skeleton.atlas', 'skeleton.json', 'skeleton.png'];
    const sameArtifact = (a: string, b: string): boolean => ARTIFACT.every((f) => existsSync(join(a, f)) && existsSync(join(b, f)) && readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
    const freeDirect = direct('direct-free', ['--page-edges', 'free', '--pack-shape', 'polygon']);
    const freeSame = sameArtifact(join(out, 'build'), freeDirect);
    const defaultMode = JSON.stringify(fig?.pack_mode ?? null);
    say(
      'CK46_THE_DEFAULT_CHECK_PACKS_WITH_FREE_PAGE_EDGES_AND_POLYGON_SHAPE_AND_ITS_PAGE_IS_RIGCS_OWN_BYTE_FOR_BYTE',
      DEFAULT_PAGE_EDGES === 'free' &&
        DEFAULT_PACK_MODE.packShape === 'polygon' &&
        pack.length === 1 &&
        pack[0].pageEdges === 'free' &&
        pack[0].packShape === 'polygon' &&
        pack[0].line.endsWith(', page edges free, shape polygon') &&
        ok.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges free --pack-shape polygon), verbatim:') &&
        defaultMode === '{"page_edges":"free","pack_shape":"polygon"}' &&
        freeSame,
      `no --page-edges, no --pack-shape: ${pack[0]?.line ?? 'no pack line'}; the console names "--page-edges free --pack-shape polygon": ${ok.out.includes('--page-edges free --pack-shape polygon), verbatim:')}; check.json pack_mode ${defaultMode}; build/ vs a direct \`rigc build --pack --page-edges free --pack-shape polygon\` of the same rig: ${freeSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      "the packed page is the artifact, and free with polygon is the least-area page rigc can write for it; both values reach rigc verbatim, so check's page must be rigc's own page for those flags and nothing this package re-derived, and check.json says which flags made it",
    );

    const potOut = join(dir, 'out-pot');
    const potRun = runCli(['check', '--rig', rig, '--out', potOut, '--page-edges', 'pot', '--pack-shape', 'rect']);
    const potPack = parsePackLines(existsSync(join(potOut, 'gate_spine-html.txt')) ? readFileSync(join(potOut, 'gate_spine-html.txt'), 'utf8').split('\n') : []);
    const rigcDefault = direct('direct-default', []);
    const potSame = sameArtifact(join(potOut, 'build'), rigcDefault);
    const pow2 = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
    say(
      'CK47_PAGE_EDGES_POT_WITH_PACK_SHAPE_RECT_IS_RIGCS_OWN_DEFAULT_PAGE_BYTE_FOR_BYTE',
      potRun.status === 0 &&
        potRun.out.includes('check: PASS') &&
        potPack.length === 1 &&
        potPack[0].pageEdges === 'pot' &&
        potPack[0].packShape === 'rect' &&
        !potPack[0].line.includes('page edges') &&
        potPack[0].line.endsWith(', padding 2, shape rect') &&
        pow2(potPack[0].width) &&
        pow2(potPack[0].height) &&
        potRun.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges pot --pack-shape rect), verbatim:') &&
        potSame,
      `--page-edges pot --pack-shape rect: exit ${potRun.status}, ${potPack[0]?.line ?? 'no pack line'}; build/ vs a direct \`rigc build --pack\` with neither flag (rigc's defaults, the page every build wrote before the flags): ${potSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      'pot and rect are the opt-outs, so together they must give back exactly the page an earlier build wrote: rigc with neither flag is that build, and pot is a power of two on both edges by rigc\'s own definition',
    );

    const rectOut = join(dir, 'out-rect');
    const rectRun = runCli(['check', '--rig', rig, '--out', rectOut, '--pack-shape', 'rect']);
    const rectPack = parsePackLines(existsSync(join(rectOut, 'gate_spine-html.txt')) ? readFileSync(join(rectOut, 'gate_spine-html.txt'), 'utf8').split('\n') : []);
    const rectDirect = direct('direct-rect', ['--page-edges', 'free']);
    const rectSame = sameArtifact(join(rectOut, 'build'), rectDirect);
    const rectMode = JSON.stringify(readJsonFile(join(rectOut, 'check.json'))?.pack_mode ?? null);
    say(
      'CK53_PACK_SHAPE_RECT_IS_RIGCS_RECT_PAGE_BYTE_FOR_BYTE_THE_PAGE_EARLIER_RELEASES_WROTE',
      rectRun.status === 0 &&
        rectPack.length === 1 &&
        rectPack[0].pageEdges === 'free' &&
        rectPack[0].packShape === 'rect' &&
        rectPack[0].line.endsWith(', page edges free, shape rect') &&
        rectRun.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges free --pack-shape rect), verbatim:') &&
        rectMode === '{"page_edges":"free","pack_shape":"rect"}' &&
        rectSame,
      `--pack-shape rect: exit ${rectRun.status}, ${rectPack[0]?.line ?? 'no pack line'}; check.json pack_mode ${rectMode}; build/ vs a direct \`rigc build --pack --page-edges free\` with no --pack-shape (rigc's default shape, the only one before 2.1): ${rectSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      'rect is the opt-out from the polygon default, so it must give back the page a build wrote before the flag: rigc with no --pack-shape packs by rectangles, as every rigc before 2.1.0 did (on the two public examples this page and atlas were measured byte-identical to rigc 2.0.3\'s)',
    );

    const bogus = [
      ['check', '--rig', rig, '--out', join(dir, 'bogus-check'), '--page-edges', 'square'],
      ['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, 'bogus-rig'), '--page-edges', 'square'],
      ['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, 'bogus-build'), '--page-edges', 'square'],
    ].map((args) => ({ command: args[0], r: runCli(args), out: join(dir, `bogus-${args[0]}`) }));
    const usageLine = '  FAIL  USAGE: --page-edges square; one of pot, free is required (see rig-parts guide USAGE)';
    say(
      'CK48_AN_UNKNOWN_PAGE_EDGES_VALUE_IS_A_USAGE_ERROR_ON_EVERY_COMMAND_THAT_PACKS',
      bogus.every((b) => b.r.status === 2 && b.r.out.split('\n').includes(usageLine) && !existsSync(b.out)),
      bogus.map((b) => `${b.command} --page-edges square -> exit ${b.r.status}, ${(b.r.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; --out written: ${existsSync(b.out)}`).join(' | '),
      'rig, check and build all pack, so all three take the flag, and a value rigc does not take is refused before any stage runs — naming the flag, the value and the two accepted — rather than handed to rigc to fail in the middle of a build',
    );

    const hull = [
      ['check', '--rig', rig, '--out', join(dir, 'hull-check'), '--pack-shape', 'hull'],
      ['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, 'hull-rig'), '--pack-shape', 'hull'],
      ['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, 'hull-build'), '--pack-shape', 'hull'],
    ].map((args) => ({ command: args[0], r: runCli(args), out: join(dir, `hull-${args[0]}`) }));
    const shapeUsage = '  FAIL  USAGE: --pack-shape hull; one of rect, polygon is required (see rig-parts guide USAGE)';
    say(
      'CK54_AN_UNKNOWN_PACK_SHAPE_VALUE_IS_A_USAGE_ERROR_ON_EVERY_COMMAND_THAT_PACKS',
      hull.every((b) => b.r.status === 2 && b.r.out.split('\n').includes(shapeUsage) && !existsSync(b.out)),
      hull.map((b) => `${b.command} --pack-shape hull -> exit ${b.r.status}, ${(b.r.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; --out written: ${existsSync(b.out)}`).join(' | '),
      'as for --page-edges: rig, check and build all pack, so all three take --pack-shape, and a value rigc does not take is refused before any stage runs, naming the flag, the value and the two accepted',
    );

    // Issue #1273: --page-size passes through to every packed rigc build argv when given, omits when absent, and records check.json pack_mode.page_size only when given.
    const recordPacked = (pageSize?: number): { rigArgv: string[][]; checkArgv: string[][]; report: ReturnType<typeof checkStage> } => {
      const bin = suiteRigc();
      const rigArgv: string[][] = [];
      const checkArgv: string[][] = [];
      const recRunner = (sink: string[][]): RigcRunner =>
        rigcRunnerAt(bin, (b, a) => {
          if (a[0] === 'build' && a.includes('--pack')) sink.push([...a]);
          return spawnRigc(b, a);
        });
      const rfx = writeRigFixture(join(dir, `ps-rig-fx-${pageSize ?? 'default'}`));
      rigStage(
        { config: rfx.config, parts: rfx.parts, out: join(dir, `ps-rig-out-${pageSize ?? 'default'}`), ...(pageSize === undefined ? {} : { pageSize }) },
        recRunner(rigArgv),
        join(dir, `ps-rig-scratch-${pageSize ?? 'default'}`),
        () => {},
      );
      const report = checkStage(
        { rig, out: join(dir, `ps-check-out-${pageSize ?? 'default'}`), noExtremes: true, ...(pageSize === undefined ? {} : { pageSize }) },
        recRunner(checkArgv),
        bin,
        () => {},
      );
      return { rigArgv, checkArgv, report };
    };
    const withoutSize = recordPacked(undefined);
    const withSize1024 = recordPacked(1024);
    const tailWithout = ['--profile', GATE_PROFILE, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon'];
    const tailWith = [...tailWithout, '--page-size', '1024'];
    const stripOut = (a: readonly string[]): string[] => a.map((x, i) => (a[i - 1] === '--out' || a[i - 1] === '--rig' || a[i - 1] === '--motion' || a[i - 1] === '--report' ? '<path>' : x));
    const sizeCliOut = join(dir, 'out-page-size-1024');
    const sizeCliRun = runCli(['check', '--rig', rig, '--out', sizeCliOut, '--page-size', '1024']);
    const sizeCliFig = readJsonFile(join(sizeCliOut, 'check.json'));
    const sizeDirect = direct('direct-size-1024', ['--page-edges', 'free', '--pack-shape', 'polygon', '--page-size', '1024']);
    const withoutCheckJsonBytes = readFileSync(join(dir, 'ps-check-out-default', 'check.json'));
    const okCheckJsonBytes = readFileSync(join(out, 'check.json'));
    say(
      'CK1273_PAGE_SIZE_PASSES_THROUGH_TO_EVERY_PACKED_RIGC_BUILD_ARGV_AND_OMITS_WHEN_ABSENT_LEAVING_OUTPUTS_BYTE_IDENTICAL',
      withoutSize.rigArgv.length === 1 &&
        withoutSize.checkArgv.length === 2 &&
        withoutSize.checkArgv[0].includes('--report') &&
        [...withoutSize.rigArgv, ...withoutSize.checkArgv].every((a) => !a.includes('--page-size') && JSON.stringify(a.slice(-tailWithout.length)) === JSON.stringify(tailWithout)) &&
        withSize1024.rigArgv.length === 1 &&
        withSize1024.checkArgv.length === 2 &&
        withSize1024.checkArgv[0].includes('--report') &&
        [...withSize1024.rigArgv, ...withSize1024.checkArgv].every((a) => JSON.stringify(a.slice(-tailWith.length)) === JSON.stringify(tailWith)) &&
        withoutSize.checkArgv.every((a, i) => JSON.stringify([...stripOut(a), '--page-size', '1024']) === JSON.stringify(stripOut(withSize1024.checkArgv[i]))) &&
        JSON.stringify(withoutSize.report.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
        !('page_size' in withoutSize.report.figures.pack_mode) &&
        JSON.stringify(withSize1024.report.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":1024}' &&
        sizeCliRun.status === 0 &&
        JSON.stringify(sizeCliFig?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":1024}' &&
        sameArtifact(join(sizeCliOut, 'build'), sizeDirect) &&
        withoutCheckJsonBytes.equals(okCheckJsonBytes) &&
        sameArtifact(join(dir, 'ps-check-out-default', 'build'), join(out, 'build')),
      `recorded packed argv without flag (rig ${withoutSize.rigArgv.length}, check ${withoutSize.checkArgv.length}): tail ${JSON.stringify(withoutSize.checkArgv[0]?.slice(-tailWithout.length))}; with --page-size 1024 (rig ${withSize1024.rigArgv.length}, check ${withSize1024.checkArgv.length}): tail ${JSON.stringify(withSize1024.checkArgv[0]?.slice(-tailWith.length))}; check.json pack_mode without=${JSON.stringify(withoutSize.report.figures.pack_mode)}, with=${JSON.stringify(withSize1024.report.figures.pack_mode)}; check.json and build/ without flag byte-identical to baseline: ${withoutCheckJsonBytes.equals(okCheckJsonBytes) && sameArtifact(join(dir, 'ps-check-out-default', 'build'), join(out, 'build'))}`,
      'issue #1273: packedBuildArgs appends --page-size <n> only when pageSize is set, so every packed rigc invocation carries it when given and equals the existing argv when omitted, and check.json records pack_mode.page_size only when given',
    );

    const badSizes = ['0', '-1', '1.5', 'abc', ''] as const;
    const badSizeCommands = (val: string, idx: number): Array<{ label: string; r: { status: number; out: string }; out: string }> => [
      { label: `check(${JSON.stringify(val)})`, out: join(dir, `bad-ps-check-${idx}`), r: runCli(['check', '--rig', rig, '--out', join(dir, `bad-ps-check-${idx}`), '--page-size', val]) },
      { label: `rig(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rig-${idx}`), r: runCli(['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-rig-${idx}`), '--page-size', val]) },
      { label: `build(${JSON.stringify(val)})`, out: join(dir, `bad-ps-build-${idx}`), r: runCli(['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, `bad-ps-build-${idx}`), '--page-size', val]) },
      { label: `mesh-draft(${JSON.stringify(val)})`, out: join(dir, `bad-ps-md-${idx}`), r: runCli(['mesh-draft', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-md-${idx}`), '--page-size', val]) },
      { label: `remesh(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rm-${idx}`), r: runCli(['remesh', '--rig', rig, '--config', join(dir, 'absent.json'), '--parts', dir, '--part', 'back', '--mesh', join(dir, 'absent-mesh.json'), '--out', join(dir, `bad-ps-rm-${idx}`), '--page-size', val]) },
      { label: `retune(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rn-${idx}`), r: runCli(['retune', '--rig', rig, '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-rn-${idx}`), '--page-size', val]) },
    ];
    const badSizeRuns = badSizes.map((val, idx) => {
      const wantLine = `  FAIL  ${PACK_PAGE_SIZE}: --page-size — ${JSON.stringify(val)} found; a positive integer is required (see rig-parts guide ${PACK_PAGE_SIZE})`;
      const runs = badSizeCommands(val, idx);
      const directErr = refusals(() => parsePageSize(val));
      return {
        val,
        wantLine,
        ok:
          runs.every((c) => c.r.status === 1 && c.r.out.split('\n').includes(wantLine) && !existsSync(c.out)) &&
          directErr !== null &&
          directErr.problems.length === 1 &&
          directErr.problems[0].code === PACK_PAGE_SIZE,
        summary: `${JSON.stringify(val)} -> ${runs.map((c) => `${c.label.split('(')[0]}:${c.r.status}`).join(',')}`,
      };
    });
    say(
      'CK1273_NON_POSITIVE_OR_NON_INTEGER_PAGE_SIZE_IS_REFUSED_AS_PACK_PAGE_SIZE_ON_EVERY_PACKING_COMMAND',
      badSizeRuns.every((b) => b.ok) && parsePageSize('1024') === 1024 && parsePageSize(1024) === 1024 && parsePageSize(undefined) === undefined,
      badSizeRuns.map((b) => `${b.summary} (${b.wantLine.trim()})`).join(' | '),
      'issue #1273: 0, -1, 1.5, "abc" and "" are each refused by name under PACK_PAGE_SIZE with the value found and the value required before any stage runs or writes',
    );

    // Issue #1903: own-key & malformed direct-input boundary controls for check-bars, check-outcomes, warningsClause, checkStatuses, and requirementsFileRecord.
    const inheritedFig = Object.assign(Object.create({
      loop_physics: [{ name: 'p' }],
      loop_max_diff: 0,
      seam_mean: 0,
      ANIMATIONS_DO_NOT_FOLD: { status: 'PASS' },
      requirements: { lines: { r: { status: 'FAIL' } } },
    }), { gate_spine_html_green: true }) as Record<string, unknown>;
    const outcomes1903 = checkBarOutcomes(inheritedFig, {});
    const reqs1903 = requirementsNotPass(inheritedFig);
    const reqArr1903 = requirementsNotPass({ requirements: { lines: [{ status: 'FAIL' }] } });
    const badStatusFig = Object.assign(Object.create({ BREATH_VISIBLE: { status: 'PASS' } }), { gate_spine_html_green: true });
    const statuses1903 = checkStatuses(badStatusFig as Parameters<typeof checkStatuses>[0]);
    const sparseRows = new Array<{ status: 'PASS' | 'FAIL' | 'SKIP' }>(2);
    sparseRows[0] = { status: 'PASS' };
    const warn1903 = warningsClause({
      motionSeam: { status: 'SKIP' } as Parameters<typeof warningsClause>[0]['motionSeam'],
      cloth: { status: 'SKIP' } as Parameters<typeof warningsClause>[0]['cloth'],
      figures: { slider_stretch: { rows: sparseRows } } as Parameters<typeof warningsClause>[0]['figures'],
    });
    const reqDir1903 = join(tmpdir(), `rig-parts-ck1903-${process.pid}`);
    fs.mkdirSync(reqDir1903, { recursive: true });
    let reqArrErr: ReturnType<typeof refusals> = null;
    try {
      const reqArrPath = join(reqDir1903, 'req-array.json');
      writeFileSync(reqArrPath, '[]');
      reqArrErr = refusals(() => requirementsFileRecord(reqArrPath, 'req-array.json'));
    } finally {
      rmSync(reqDir1903, { recursive: true, force: true });
    }
    say(
      'CK1903_CHECK_BARS_STATUSES_AND_REQUIREMENTS_FILE_REJECT_INHERITED_OR_MALFORMED_INPUTS',
      outcomes1903.loop.status === 'SKIP' &&
        outcomes1903.loop.reason === 'no-idle' &&
        outcomes1903.seam.status === 'SKIP' &&
        outcomes1903.seam.reason === 'no-parts' &&
        reqs1903.length === 0 &&
        reqArr1903.length === 0 &&
        statuses1903.BREATH_VISIBLE === undefined &&
        warn1903.includes('1 PASS, 0 FAIL, 0 SKIP') &&
        reqArrErr !== null &&
        reqArrErr.problems[0]?.code === 'CHECK_INPUT_IS_JSON',
      `loop=${JSON.stringify(outcomes1903.loop)} seam=${JSON.stringify(outcomes1903.seam)} reqs=${reqs1903.length}/${reqArr1903.length} status=${String(statuses1903.BREATH_VISIBLE)} warn="${warn1903}" reqArr=${reqArrErr?.problems[0]?.code ?? 'none'}`,
      'issue #1903: own-key guards prevent inherited fields from fabricating check evidence, and malformed requirements/slider rows fail cleanly',
    );

}
