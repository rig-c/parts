import { pngChunk } from '@rig-c/core/plate';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { assembleConfig } from '../../fixtures/assemble_fixture.ts';
import {
  build as runBuildInProcess, LEAD_IN_ANIMATION, leadInFrames, loopStage, repeatIdle,
} from '../../src/build.ts';
import { GEOMETRY_FILE, maxRgbDiff, readFrameSet, type RigcRunner } from '../../src/check.ts';
import { noLeadInBuildSeamFault } from '../../tools/regenerate_examples.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { PartsError } from '../../src/errors.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import type { GeometryBone } from '../../selftest.ts';
import { loopSeamProblems, rgbPixelsOver } from './build-seam.ts';
import type { BuildContext } from './build-context.ts';
import type { runBuildRequirementsCases } from './build-requirements.ts';

export function runBuildIdleCases({
  skirtBox, torsoTop, moving, dir, runBuildCli, buildArgs, say, readJsonFile, tipGap, POSE_BAR,
  reqFile, treeDiff, treeProductFiles, green, refusals, out, wideOut, expectedTree, entries,
  reportRunner, suiteRigc, hang,
}: Pick<BuildContext,
  'torsoTop' | 'moving' | 'dir' | 'runBuildCli' | 'buildArgs' | 'say' | 'readJsonFile' | 'tipGap' |
  'POSE_BAR' | 'treeDiff' | 'treeProductFiles' | 'green' | 'refusals' | 'out' | 'wideOut' |
  'expectedTree' | 'entries' | 'reportRunner' | 'suiteRigc'
> & ReturnType<typeof runBuildRequirementsCases>): void {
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
}
