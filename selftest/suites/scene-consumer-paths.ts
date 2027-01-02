/** Scene consumer-path and byte-identity controls (SC117–SC121). */
import { BOUNDARY_COLOUR_LINE, UNDECLARED_BOUNDARY_COLOUR_REASON } from '../../src/boundarycolour.ts';
import { BEHIND_SEAM_LINE, UNDECLARED_BEHIND_SEAM_REASON } from '../../src/behindseams.ts';
import { UNDECLARED_SETUP_PAINTING_REASON } from '../../src/setuppainting.ts';
import { COMPOSE_RUN_FILE,  } from '../../src/runstamp.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkStage } from '../../src/build.ts';
import {
       type RigcRunner, rigcRunnerAt,
} from '../../src/check.ts';
import { writeRequirements } from '../../fixtures/reqrig.ts';
import { type PartsError } from '../../src/errors.ts';
import { encodePngBytes,  } from '../../src/raster/index.ts';
import {  rigImages,  } from '../../fixtures/rig.ts';
import {
  type ComposedScene,     composeStage,  SCENE_REPORT_FILE,    } from '../../src/scene.ts';
import { compareSceneBytes } from '../../scripts/scene_parity.ts';
import {
    sceneOutputFiles,     writeSceneBuild,  } from '../../fixtures/scene.ts';
import type { SceneSuiteDependencies } from '../../selftest.ts';

type SceneSay = (name: string, ok: boolean, detail: string, why: string) => void;
type SceneCtx = {
  dir: string;
  scene: (body: Record<string, unknown>, name?: string) => string;
  two: (over?: Record<string, unknown>) => Record<string, unknown>;
  compose: (body: Record<string, unknown>) => { ok: ComposedScene | null; err: PartsError | null };
  has: (err: PartsError | null, code: string, piece?: string) => boolean;
  say: SceneSay;
};

export function runSceneConsumerPathControls(
  { dir, bin, scene, two, compose, has, sceneFile, byteMatches, relFiles, say }: SceneCtx & { bin: string; sceneFile: string; byteMatches: boolean; relFiles: string[] },
  { ROOT, codes, failLine, refusals, runCli, spawnRigc }: Pick<SceneSuiteDependencies, 'ROOT' | 'codes' | 'failLine' | 'refusals' | 'runCli' | 'spawnRigc'>,
): void {
      // Issue #1350: consumer path controls (SC117–SC121).
      const req1350 = join(dir, 'req-1350.json');
      writeRequirements(req1350, {
        requirements: [
          { name: 'SWAY', kind: 'range', animation: 'idle', bone: 'body', lo_degrees: -5, hi_degrees: 5 },
        ],
        motion_seams: [{ part: 'cloth', neighbour: 'eye' }],
        boundary_colour: { max_step_excess: 255 },
        behind_seams: { threshold: 255, allowance: 100, pairs: [{ part: 'cloth', neighbour: 'eye' }] },
      });
      const checkBuild1350 = writeSceneBuild(join(dir, 'check-1350-build'), 'plain');
      const incompletePartsErr = refusals(() =>
        checkStage(
          { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: join(dir, 'check-1350-incomplete'), noExtremes: true },
          rigcRunnerAt(bin, spawnRigc),
          bin,
          () => {},
        ),
      );
      mkdirSync(join(checkBuild1350, 'parts'), { recursive: true });
      for (const [name, img] of rigImages()) {
        writeFileSync(join(checkBuild1350, 'parts', `${name}.png`), encodePngBytes(img));
      }
      const noReqLines: string[] = [];
      const noReqOut = join(dir, 'check-1350-no-req');
      const noReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: noReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => noReqLines.push(l),
      );
      const withReqLines: string[] = [];
      const withReqOut = join(dir, 'check-1350-with-req');
      const withReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, requirements: req1350, out: withReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => withReqLines.push(l),
      );
      const authoring1350 = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const stability1350 = readFileSync(join(ROOT, 'docs/STABILITY.md'), 'utf8');
      const canonicalCheckCmd = 'rig-parts check --rig <build>/rig --parts <build> --source <painting.png> --requirements <requirements.json> --out <build>/check';
      const seamMotionSkipLine = 'SEAM_OVER_MOTION: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts';
      const docsMatch1350 =
        authoring1350.includes(canonicalCheckCmd) &&
        !authoring1350.includes('--parts <assembled-inputs>') &&
        authoring1350.includes(UNDECLARED_BOUNDARY_COLOUR_REASON) &&
        authoring1350.includes(UNDECLARED_BEHIND_SEAM_REASON) &&
        authoring1350.includes(UNDECLARED_SETUP_PAINTING_REASON) &&
        authoring1350.includes('no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts') &&
        authoring1350.includes('complete assemble folder') &&
        authoring1350.includes('<out>/check/build/') &&
        authoring1350.includes('the same filename as a typical input `--scene scene.json` file') &&
        authoring1350.includes('Size is the only check on `opaque_backdrop`') &&
        authoring1350.includes('reordering `plates[]` renames the `scene-plate.<index>` atlas regions') &&
        stability1350.includes('<N> named plate(s): <name>, ...');
      say(
        'SC117_PRE_COMPOSE_CHECK_WITHOUT_REQUIREMENTS_SKIPS_DECLARED_REQUIREMENTS_WITH_DOCUMENTED_REASONS',
        has(incompletePartsErr, 'CHECK_PART_PNG_PRESENT', 'cloth.png') &&
          noReqReport.requirements === null &&
          noReqReport.figures.requirements === undefined &&
          noReqReport.boundaryColour === null &&
          noReqReport.behindSeams === null &&
          noReqReport.motionSeam.status === 'SKIP' &&
          noReqLines.includes(`  ${BOUNDARY_COLOUR_LINE}: SKIP — ${UNDECLARED_BOUNDARY_COLOUR_REASON}`) &&
          noReqLines.includes(`  ${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`) &&
          noReqLines.includes(`  ${seamMotionSkipLine}`) &&
          withReqReport.requirements !== null &&
          withReqReport.requirements.lines.SWAY?.status === 'PASS' &&
          withReqReport.boundaryColour !== null &&
          withReqReport.behindSeams !== null &&
          withReqReport.motionSeam.pairs.length === 1 &&
          withReqLines.some((l) => l.startsWith(`  ${BOUNDARY_COLOUR_LINE}: PASS`)) &&
          withReqLines.some((l) => l.startsWith(`  ${BEHIND_SEAM_LINE}: FAIL`)) &&
          docsMatch1350,
        `incomplete folder: ${codes(incompletePartsErr)}; without --requirements: requirements=${String(noReqReport.requirements)}, boundaryColour=${String(noReqReport.boundaryColour)}, behindSeams=${String(noReqReport.behindSeams)}, motionSeam=${noReqReport.motionSeam.status}; with --requirements: requirements=${Object.keys(withReqReport.requirements?.lines ?? {}).join(',')}, boundaryColour=${withReqReport.boundaryColour?.status}, behindSeams=${withReqReport.behindSeams?.status}, motionSeamPairs=${withReqReport.motionSeam.pairs.length}; docsMatch=${docsMatch1350}`,
        'issue #1350 items 1–2: check needs the assemble folder beside parts.json, and without --requirements skips declared requirements and prints the documented SKIP reasons; AUTHORING gives one canonical pre-compose check command',
      );

      const composeHelp = runCli(['compose', '--help']);
      const composeShortHelp = runCli(['compose', '-h']);
      const composeBogus = runCli(['compose', '--bogus']);
      const composeHelpBogus = runCli(['compose', '--help', '--bogus']);
      const bogusFlags = /^  FAIL  USAGE: compose does not take "--bogus"; it takes (.+) \(see rig-parts guide USAGE\)$/.exec(failLine(composeBogus.out, 'USAGE:') ?? '')?.[1];
      const composeFlags = ['--scene', '--out', '--requirements', '--accept', '--page-size', '--loop-seam-bar', '--loop-seam-cap', '--no-extremes', '--output-profile', '--motion-seams', '--verify-motion-seams', '--help'];
      const unpairedOut = join(dir, 'compose-unpaired-loop-seam');
      const unpaired = runCli(['compose', '--scene', sceneFile, '--out', unpairedOut, '--loop-seam-cap', '2']);
      const unpairedLine = failLine(unpaired.out, 'USAGE');
      say(
        'SC118_COMPOSE_HELP_EXITS_ZERO_WITH_USAGE_AND_BOGUS_FLAG_STILL_EXITS_TWO',
        composeHelp.status === 0 &&
          composeShortHelp.status === 0 &&
          composeHelp.out === composeShortHelp.out &&
          composeHelp.out.startsWith('  rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>] [--accept <bar>[,<bar>...]] [--page-size <px>]') &&
          ['--loop-seam-bar <channel-delta,pixels>', '--loop-seam-cap <loops>', '--no-extremes', '--output-profile', 'preview', '--motion-seams <request.json>', '--verify-motion-seams <compose-out>'].every(flag => composeHelp.out.includes(flag)) &&
          composeHelp.out.replace(/\s+/g, ' ').includes('scene.json (spec "spine-parts-scene-report/1" without a camera, "spine-parts-scene-report/2" with a camera)') &&
          composeHelp.out.trimEnd().endsWith('Exit 0 when the check is PASS and nothing was accepted, 1 otherwise.') &&
          composeBogus.status === 2 &&
          bogusFlags?.split(', ').sort().join(', ') === composeFlags.sort().join(', ') &&
          composeHelpBogus.status === 2 &&
          composeHelpBogus.out.includes('FAIL  USAGE: compose does not take "--bogus"') &&
          unpaired.status === 2 && unpairedLine?.includes('--loop-seam-bar and --loop-seam-cap must be given together') === true && !existsSync(unpairedOut),
        `--help exit ${composeHelp.status} (${composeHelp.out.split('\n').length} lines); -h exit ${composeShortHelp.status} (equal=${composeHelp.out === composeShortHelp.out}); ` +
          `--bogus exit ${composeBogus.status} (${bogusFlags ?? 'no flag list'}); unpaired exit ${unpaired.status} ${unpairedLine?.trim() ?? 'no usage line'}`,
        'Compose help advertises output profiles and both loop seam flags, keeps the #1350 help contract and names the report version selected by the camera.',
      );

      const headerOf = (sceneBody: Record<string, unknown>, tag: string): string => {
        const lines: string[] = [];
        const rejectGate: RigcRunner = () => ({ status: 1, out: 'planted header stop' });
        composeStage(
          { scene: scene(sceneBody), out: join(dir, `header-1350-${tag}`) },
          { rig: rejectGate, check: rejectGate, checkBin: bin, scratch: join(dir, `header-1350-scratch-${tag}`) },
          (l) => lines.push(l),
        );
        return lines.find((l) => l.startsWith('[compose] ') && l.includes('character(s) on a')) ?? '';
      };
      const noPlateBody = two();
      delete noPlateBody.plate;
      const namedOnlyBody = {
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
          { name: 'foreground', image: 'front.png', provenance: 'unknown', at: [-30, 4] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach', 'foreground'],
      };
      const bothPlatesBody = two({
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach'],
      });
      const headerNamed = headerOf(namedOnlyBody, 'named');
      const headerNone = headerOf(noPlateBody, 'none');
      const headerLegacy = headerOf(two(), 'legacy');
      const headerBoth = headerOf(bothPlatesBody, 'both');
      const wantHeaderNamed = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", 3 named plate(s): backdrop, middle, foreground';
      const wantHeaderNone = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", no plate';
      const wantHeaderLegacy = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing)';
      const wantHeaderBoth = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing), 2 named plate(s): backdrop, middle';
      say(
        'SC119_COMPOSE_HEADER_NAMES_DECLARED_PLATES_IN_ORDER_AND_PRINTS_NO_PLATE_WHEN_ABSENT',
        headerNamed === wantHeaderNamed &&
          headerNone === wantHeaderNone &&
          headerLegacy === wantHeaderLegacy &&
          headerBoth === wantHeaderBoth,
        `named="${headerNamed}"; none="${headerNone}"; legacy="${headerLegacy}"; both="${headerBoth}"`,
        'issue #1350 item 8: the [compose] header names composed plates[] in declaration order and prints "no plate" only when neither plate nor plates[] is present',
      );

      const collideIdOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const collideIdExplicitSlots = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const collideSlotOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain:cloth', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const duplicatePlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
        ],
        order: ['plain', 'reach'],
      });
      const validPlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const validPlatePresentOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['backdrop', 'plain', 'reach'],
      });
      say(
        'SC120_PLATE_NAMED_LIKE_CHARACTER_ID_YIELDS_EXACTLY_ONE_SCENE_PLATE_NAME_FREE_REFUSAL',
        collideIdOrder.err !== null &&
          collideIdOrder.err.problems.length === 1 &&
          collideIdOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdOrder.err, 'SCENE_ORDER_COMPLETE') &&
          collideIdExplicitSlots.err !== null &&
          collideIdExplicitSlots.err.problems.length === 1 &&
          collideIdExplicitSlots.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdExplicitSlots.err, 'SCENE_ORDER_COMPLETE') &&
          collideSlotOrder.err !== null &&
          collideSlotOrder.err.problems.length === 1 &&
          collideSlotOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideSlotOrder.err, 'SCENE_ORDER_COMPLETE') &&
          has(duplicatePlateOmittedOrder.err, 'SCENE_PLATE_NAME_UNIQUE') &&
          !has(duplicatePlateOmittedOrder.err, 'SCENE_ORDER_COMPLETE') &&
          validPlateOmittedOrder.err !== null &&
          validPlateOmittedOrder.err.problems.length === 1 &&
          validPlateOmittedOrder.err.problems[0].code === 'SCENE_ORDER_COMPLETE' &&
          validPlatePresentOrder.err === null,
        `id collision (order ['plain','reach']): ${codes(collideIdOrder.err)} (${collideIdOrder.err?.problems.length ?? 0}); id collision (explicit slots): ${codes(collideIdExplicitSlots.err)} (${collideIdExplicitSlots.err?.problems.length ?? 0}); slot collision: ${codes(collideSlotOrder.err)} (${collideSlotOrder.err?.problems.length ?? 0}); duplicate plate omitted: ${codes(duplicatePlateOmittedOrder.err)}; valid plate omitted: ${codes(validPlateOmittedOrder.err)}; valid plate present: ${codes(validPlatePresentOrder.err)}`,
        'issue #1350 item 9: a plate name refused by SCENE_PLATE_NAME_FREE or SCENE_PLATE_NAME_UNIQUE suppresses the cascaded SCENE_ORDER_COMPLETE',
      );

      const namedOutDir = join(dir, 'named-plates-out');
      const namedSnapshot = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      composeStage(
        { scene: scene(namedOnlyBody), out: namedOutDir },
        { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'named-plates-rerun-scratch') },
        () => {},
      );
      const namedAfter = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      // scene.json and compose-run.json record the scene file's path; normalise the fresh scene filename before comparing bytes.
      const prevNamedScene = (JSON.parse(namedSnapshot.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      const nextNamedScene = (JSON.parse(namedAfter.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      for (const f of [SCENE_REPORT_FILE, COMPOSE_RUN_FILE]) {
        const buf = namedAfter.get(f);
        if (buf !== undefined) namedAfter.set(f, Buffer.from(buf.toString('utf8').replaceAll(nextNamedScene, prevNamedScene)));
      }
      const namedParity = compareSceneBytes(namedSnapshot, namedAfter);
      say(
        'SC121_EXISTING_COMPOSE_CONTROLS_WRITE_BYTE_IDENTICAL_OUTPUTS',
        byteMatches && namedParity.stableEqual && namedSnapshot.size > 0,
        `SC20 byteMatches=${byteMatches} (${relFiles.length} files); SC64 named-plates files=${namedSnapshot.size}, stableEqual=${namedParity.stableEqual}, differences=${JSON.stringify(namedParity.differences)}`,
        'issue #1350 bar 4: built bytes of existing scenes do not move',
      );
}
