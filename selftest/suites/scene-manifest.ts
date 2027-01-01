import {
  buildRunRecord, COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, isRunRecordFile, readPackageIdentity,
} from '../../src/runstamp.ts';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_REQUEST, readComposeSeamRequest, verifyComposeSeams, writeComposeSeams,
} from '../../src/compose-seams.ts';
import {
  barsNotMet, COMPOSED_CHARACTER_BAR_IDS, DEFAULT_PACK_MODE, MOTION_SEAM_LINE, packedBuildArgs,
  rigcRunnerAt,
} from '../../src/check.ts';
import { parseConfig } from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { serializeParts } from '../../src/parts.ts';
import { decodePngBytes, encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { block, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, rigJsonText } from '../../src/rig.ts';
import { composeStage, SCENE_REPORT_FILE } from '../../src/scene.ts';
import { sceneText, sceneTurnFixture, writeSceneBuild } from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE } from './scene-support.ts';

export function runSceneManifestControls(
  dir: string, bin: string, say: FixtureCaseReporter,
  { ROOT, buildRig, checkBarIs, readJsonFile, runCli, spawnRigc, suiteRigc }: SceneSuiteDependencies,
): void {
  // Issue #1679 controls: (A) two-character manifest check + per-character planted defect,
  // (B) offset + scale mapped seam + standalone check --parts --source, (C) mesh_report.json forwarding for LIMB_ONE_BONE.
  const writeManifestBuild = (buildHome: string, opts: { limbContour?: boolean; corruptCloth?: boolean } = {}): string => {
    const built = writeSceneBuild(buildHome, 'plain', {
      motion: m => {
        const idle = (m.animations as Record<string, { duration: number; tracks: unknown[] }>).idle;
        const d = idle.duration;
        idle.tracks.push({
          bone: 'body',
          property: 'translatex',
          keys: [{ t: 0, v: [0] }, { t: d / 4, v: [5] }, { t: d / 2, v: [0] }, { t: (3 * d) / 4, v: [-5] }, { t: d, v: [0] }],
        });
      },
    });
    mkdirSync(join(built, 'parts'), { recursive: true });
    for (const [name, image] of rigImages()) {
      if (opts.corruptCloth && name === 'cloth') {
        const badImg = newRaster(image.width, image.height);
        badImg.data.set(image.data);
        for (let i = 0; i < badImg.data.length; i += 4) {
          if (badImg.data[i + 3] > 0) {
            badImg.data[i] = 255 - badImg.data[i];
            badImg.data[i + 1] = 255 - badImg.data[i + 1];
            badImg.data[i + 2] = 255 - badImg.data[i + 2];
          }
        }
        writeFileSync(join(built, 'parts', `${name}.png`), encodePngBytes(badImg));
      } else {
        writeFileSync(join(built, 'parts', `${name}.png`), encodePngBytes(image));
      }
    }
    if (opts.limbContour) {
      const p = rigParts();
      const cloth = p.parts.find(r => r.name === 'cloth')!;
      cloth.limb = { name: 'arm_r', segment: 0, of: 'cloth', bone: 'hem0' };
      writeFileSync(join(built, 'parts.json'), serializeParts(p));
      writeFileSync(join(built, 'rig', 'mesh_report.json'), rigJsonText([
        {
          part: 'cloth',
          vertices: 12,
          triangles: 12,
          hull: 10,
          bones: ['hem0', 'hem1'],
          max_influences: 2,
          mean_influences: 1.5,
          art_coverage: 1,
          mode: 'contour',
          params: { tolerance: 1, margin: 0, spacing: 4, budget: null, stray: null },
          contour: { loops: 1, vertices: 10, interior: 2 },
          regions: [{ name: 'lower_tip', bone: 'hem1', reached: 4, whole: 4 }],
        },
      ]));
    }
    return built;
  };

  const dir1679 = join(dir, 'issue-1679');
  const alphaBuild = writeManifestBuild(join(dir1679, 'alpha'));
  writeManifestBuild(join(dir1679, 'beta'));
  const twoScene = join(dir1679, 'two.json');
  writeFileSync(twoScene, sceneText({
    canvas: { width: 120, height: 56 },
    characters: [
      { id: 'alpha', build: 'alpha', offset: [4, 4] },
      { id: 'beta', build: 'beta', offset: [64, 8] },
    ],
    order: ['alpha', 'beta'],
  }));
  const twoOut = join(dir1679, 'two-out');
  const twoBin = suiteRigc();
  const twoRunner = rigcRunnerAt(twoBin, spawnRigc);
  const twoCheckCalls: string[][] = [];
  const twoResult = composeStage(
    { scene: twoScene, out: twoOut, outputProfile: 'no-extremes' },
    {
      rig: twoRunner, checkBin: twoBin, scratch: join(dir1679, 'two-gate'),
      check: args => {
        twoCheckCalls.push([...args]);
        return twoRunner(args);
      },
    },
    () => {},
  );
  const twoExit = twoResult.stoppedAt === null && twoResult.check?.figures.PASS === true ? 0 : 1;
  const twoFig = readJsonFile(join(twoOut, 'check', 'check.json'));
  const twoChars = (twoFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
  const alphaOutcomes = (twoChars?.alpha?.bar_outcomes ?? null) as Record<string, { status?: string; reason?: string }> | null;
  const betaOutcomes = (twoChars?.beta?.bar_outcomes ?? null) as Record<string, { status?: string; reason?: string }> | null;

  // Plant on two-character scene: corrupt only beta's cloth part PNG after pre-compose check; alpha stays clean, beta fails seam.
  const betaCorruptBuild = writeManifestBuild(join(dir1679, 'beta-corrupt'), { corruptCloth: true });
  const twoCorruptScene = join(dir1679, 'two-corrupt.json');
  writeFileSync(twoCorruptScene, sceneText({
    canvas: { width: 120, height: 56 },
    characters: [
      { id: 'alpha', build: 'alpha', offset: [4, 4] },
      { id: 'beta', build: 'beta-corrupt', offset: [64, 8] },
    ],
    order: ['alpha', 'beta'],
  }));
  const twoCorruptOut = join(dir1679, 'two-corrupt-out');
  const twoCorruptRun = runCli(['compose', '--scene', twoCorruptScene, '--out', twoCorruptOut, '--no-extremes']);
  const twoCorruptFig = readJsonFile(join(twoCorruptOut, 'check', 'check.json'));
  const corruptChars = (twoCorruptFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
  const corruptAlphaSeam = (corruptChars?.alpha?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status;
  const corruptBetaSeam = (corruptChars?.beta?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status;

  say(
    'SC1679A_TWO_CHARACTER_COMPOSED_CHECK_MEASURES_PER_CHARACTER_AND_ISOLATES_PLANTED_DEFECT',
    twoExit === 0 &&
      twoFig?.PASS === true &&
      twoChars !== null &&
      Object.keys(twoChars).join(',') === 'alpha,beta' &&
      alphaOutcomes !== null && betaOutcomes !== null &&
      Object.keys(alphaOutcomes).join(',') === COMPOSED_CHARACTER_BAR_IDS.join(',') &&
      Object.values(alphaOutcomes).every(o => o.reason !== 'no-parts') &&
      alphaOutcomes.seam?.status === 'PASS' && betaOutcomes.seam?.status === 'PASS' &&
      alphaOutcomes.BREATH_VISIBLE?.status === 'PASS' && betaOutcomes.BREATH_VISIBLE?.status === 'PASS' &&
      alphaOutcomes.STILL_REGIONS_DARK?.status === 'PASS' && betaOutcomes.STILL_REGIONS_DARK?.status === 'PASS' &&
      alphaOutcomes.TIP_OVER_ROOT?.reason === 'no-swing-parts' &&
      alphaOutcomes.BLINK_NO_HOLE?.reason === 'no-eye-parts' &&
      twoCorruptRun.status === 1 &&
      twoCorruptFig?.PASS === false &&
      corruptAlphaSeam === 'PASS' &&
      corruptBetaSeam === 'FAIL' &&
      twoCorruptRun.out.includes('CHECK_SEAM_WITHIN_BAR') &&
      twoCorruptRun.out.includes('character "beta"'),
    `green exit ${twoExit}, characters=${twoChars === null ? 'none' : Object.keys(twoChars).join(',')}, alpha blink=${alphaOutcomes?.BLINK_NO_HOLE?.reason}; planted beta defect -> exit ${twoCorruptRun.status}, alpha seam=${String(corruptAlphaSeam)}, beta seam=${String(corruptBetaSeam)}`,
    'issue #1679: compose measures parts-backed bars per character in declaration order with no no-parts skips, keeps character-specific skip reasons, and a defect planted in one character fails only that character',
  );
  const idleGeometryCalls = twoCheckCalls.filter(args => args[0] === 'render' && args.includes('--geometry') &&
    args[args.indexOf('--animation') + 1] === 'idle');
  const scopedBuildCalls = twoCheckCalls.filter(args => {
    const out = args[args.indexOf('--out') + 1];
    return args[0] === 'build' && out !== undefined && basename(out) === 'build' &&
      ['_char_alpha', '_char_beta'].includes(basename(dirname(out)));
  });
  say(
    'SC1684_COMPOSE_REUSES_IDLE_GEOMETRY_WITHOUT_CHARACTER_BUILDS',
    twoExit === 0 && idleGeometryCalls.length === 1 && scopedBuildCalls.length === 0 &&
      alphaOutcomes?.STILL_REGIONS_DARK?.status === 'PASS' && betaOutcomes?.STILL_REGIONS_DARK?.status === 'PASS',
    `compose exit ${twoExit}; idle geometry renders=${idleGeometryCalls.length}; scoped builds=${scopedBuildCalls.length}`,
    'issue #1684: both characters read their still regions from the one composed idle geometry export',
  );

  // (B) Scene with offset + scale: seam reads mapped boxes, standalone check --parts binds, planted defect fails seam.
  const scaledScene = join(dir1679, 'scaled.json');
  writeFileSync(scaledScene, sceneText({
    canvas: { width: 96, height: 64 },
    characters: [{ id: 'hero', build: 'alpha', offset: [18, 12], scale: 0.75 }],
    order: ['hero'],
  }));
  const scaledOut = join(dir1679, 'scaled-out');
  const scaledRun = runCli(['compose', '--scene', scaledScene, '--out', scaledOut, '--no-extremes']);
  const scaledFig = readJsonFile(join(scaledOut, 'check', 'check.json'));
  const outcomes = scaledFig?.bar_outcomes as Record<string, { status: string }> | undefined;
  const barIds = Object.keys(outcomes ?? {});
  const skippedIds = barIds.filter(id => outcomes?.[id].status === 'SKIP');
  const measuredBars = barIds.filter(id => ['PASS', 'FAIL'].includes(outcomes?.[id].status ?? '')).length;
  const composeSummary = scaledRun.out.split('\n').find(line => line.startsWith('compose: NO EXTREMES — checks met;')) ?? '';
  const summaryMatches = (line: string): boolean => {
    const tally = /; (\d+) of (\d+) bar\(s\) measured, (\d+) skipped \(([^)]+)\);/.exec(line);
    return tally !== null &&
      Number(tally[1]) === measuredBars && Number(tally[2]) === barIds.length &&
      Number(tally[3]) === skippedIds.length && tally[4] === skippedIds.join(', ');
  };
  const wrongCount = composeSummary.replace(`, ${skippedIds.length} skipped`, `, ${skippedIds.length - 1} skipped`);
  say(
    'SC1687_COMPOSE_SUMMARY_MATCHES_WRITTEN_BAR_OUTCOMES',
    scaledRun.status === 0 && skippedIds.includes('SEAM_OVER_RANGE') &&
      measuredBars + skippedIds.length === barIds.length && summaryMatches(composeSummary) &&
      wrongCount !== composeSummary && !summaryMatches(wrongCount),
    `${measuredBars} measured, ${skippedIds.length} skipped in check.json; "${composeSummary}"; off-by-one skip count rejected: ${!summaryMatches(wrongCount)}`,
    'The composed-check summary uses the top-level composed outcomes. Lowering its skip count while keeping the names fails the comparison.',
  );
  const heroFig = (scaledFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
  const standaloneScaledOut = join(dir1679, 'scaled-standalone-check');
  const standaloneScaledRun = runCli(['check', '--rig', join(scaledOut, 'rig'), '--parts', alphaBuild, '--out', standaloneScaledOut, '--no-extremes']);
  const standaloneScaledFig = readJsonFile(join(standaloneScaledOut, 'check.json'));
  const scaledPlantOut = join(dir1679, 'scaled-plant-check');
  const scaledPlantRun = runCli(['check', '--rig', join(scaledOut, 'rig'), '--parts', betaCorruptBuild, '--out', scaledPlantOut, '--no-extremes']);

  say(
    'SC1679B_OFFSET_AND_SCALE_COMPOSED_SEAM_READS_MAPPED_BOXES_AND_STANDALONE_CHECK_BINDS',
    scaledRun.status === 0 &&
      scaledFig?.PASS === true &&
      JSON.stringify(heroFig?.offset) === '[18,12]' &&
      heroFig?.scale === 0.75 &&
      heroFig?.seam_frame_scale === 0.75 &&
      (heroFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status === 'PASS' &&
      standaloneScaledRun.status === 0 &&
      standaloneScaledFig?.PASS === true &&
      scaledPlantRun.status === 1 &&
      scaledPlantRun.out.includes('CHECK_SEAM_WITHIN_BAR'),
    `scaled compose exit ${scaledRun.status}, hero scale=${String(heroFig?.scale)}, seam_frame_scale=${String(heroFig?.seam_frame_scale)}, seam_mean=${String(heroFig?.seam_mean)}; standalone exit ${standaloneScaledRun.status}; planted mismatched manifest exit ${scaledPlantRun.status}`,
    'issue #1679: offset and scale map part boxes onto the scene canvas for both compose check and standalone check --parts, and a planted colour mismatch in the mapped box fails CHECK_SEAM_WITHIN_BAR',
  );

  // (C) mesh_report.json forwarding for LIMB_ONE_BONE contour region_bones + planted omission.
  const limbBuild = writeManifestBuild(join(dir1679, 'limb-build'), { limbContour: true });
  const limbScene = join(dir1679, 'limb-scene.json');
  writeFileSync(limbScene, sceneText({
    canvas: { width: 64, height: 48 },
    characters: [{ id: 'limbchar', build: 'limb-build', offset: [8, 4] }],
    order: ['limbchar'],
  }));
  const limbOut = join(dir1679, 'limb-out');
  const limbRun = runCli(['compose', '--scene', limbScene, '--out', limbOut, '--no-extremes']);
  const limbFig = readJsonFile(join(limbOut, 'check', 'check.json'));
  const forwardedMeshReport = existsSync(join(limbOut, 'rig', 'mesh_report.json'));
  const limbCharBlock = (limbFig?.characters as Record<string, Record<string, unknown>> | undefined)?.limbchar;
  const limbLineBlock = limbCharBlock?.LIMB_ONE_BONE as { status?: string; parts?: Array<{ part?: string; region_bones?: string[] }> } | undefined;

  const omittedRigDir = join(dir1679, 'limb-omitted-rig', 'rig');
  mkdirSync(join(dir1679, 'limb-omitted-rig'), { recursive: true });
  cpSync(join(limbOut, 'rig'), omittedRigDir, { recursive: true });
  rmSync(join(omittedRigDir, 'mesh_report.json'), { force: true });
  writeFileSync(join(dir1679, 'limb-omitted-rig', 'scene.json'), readFileSync(join(limbOut, 'scene.json')));
  const omittedCheckOut = join(dir1679, 'limb-omitted-check');
  const omittedCheckRun = runCli(['check', '--rig', omittedRigDir, '--parts', limbBuild, '--out', omittedCheckOut, '--no-extremes']);

  say(
    'SC1679C_COMPOSE_FORWARDS_MESH_REPORT_FOR_LIMB_ONE_BONE_AND_OMISSION_PLANT_FAILS',
    limbRun.status === 0 &&
      limbFig?.PASS === true &&
      forwardedMeshReport &&
      limbLineBlock?.status === 'PASS' &&
      JSON.stringify(limbLineBlock.parts?.[0]?.region_bones) === '["limbchar:hem1"]' &&
      omittedCheckRun.status === 1 &&
      omittedCheckRun.out.includes('CHECK_LIMB_ONE_BONE') &&
      omittedCheckRun.out.includes('"limbchar:hem1"'),
    `with mesh_report.json -> exit ${limbRun.status}, forwarded=${forwardedMeshReport}, LIMB_ONE_BONE=${String(limbLineBlock?.status)}, region_bones=${JSON.stringify(limbLineBlock?.parts?.[0]?.region_bones)}; planted omission -> exit ${omittedCheckRun.status}, names "limbchar:hem1"=${omittedCheckRun.out.includes('"limbchar:hem1"')}`,
    'issue #1679: compose forwards prefixed rig/mesh_report.json so LIMB_ONE_BONE admits declared contour region_bones, and omitting mesh_report.json fails CHECK_LIMB_ONE_BONE naming the extra region bone',
  );

  // (D & E) Public reproduction fixture: 2.5D turn build with yaw_dial slider deform on face + rigid sleeve
  // declared not_swinging in hash-bound check/check.json, plus SKIP-not-PASS and source-build attribution plants.
  const writeTurnExceptionBuild = (
    buildHome: string,
    opts: {
      includeSkirt?: boolean;
      includeShoes?: boolean;
      checkFields?: Record<string, unknown>;
      faceHipSlip?: boolean;
    } = {},
  ): string => {
    const f = sceneTurnFixture();
    const motionCfg = f.config.motion as { duration: number; tracks: Array<Record<string, unknown>> };
    motionCfg.tracks.push({ bone: 'chest', prop: 'translatey', amp: 2, period: 2, phase: 0 });
    const makeExtra = (name: string, from: string, x: number, y: number, w: number, h: number) => ({
      ...f.parts.parts[0],
      name,
      from,
      x,
      y,
      w,
      h,
      opaque_px: w * h,
      depth: undefined,
    });
    const sleeve = makeExtra('sleeve', 'full:handwear-l', 8, 38, 6, 12);
    f.parts.parts.push(sleeve);
    f.images.set('sleeve', block(6, 12));
    (f.config.regions as Record<string, unknown>).sleeve = 'chest';
    if (opts.includeSkirt !== false) {
      const skirt = makeExtra('skirt', 'full:bottomwear', 24, 40, 16, 18);
      f.parts.parts.push(skirt);
      f.images.set('skirt', block(16, 18));
      (f.config.meshes as Record<string, unknown>).skirt = { grid: 4, r: 8, segments: ['cloth'] };
      motionCfg.tracks.push({ chain: 'cloth', amps: [0.5, 14], period: 2, phase: 0, lag: 0.1 });
    }
    if (opts.includeShoes !== false) {
      const shoes = makeExtra('shoes', 'full:footwear', 24, 58, 16, 5);
      f.parts.parts.push(shoes);
      f.images.set('shoes', block(16, 5));
      (f.config.regions as Record<string, unknown>).shoes = 'root';
    }
    (f.config.assemble as Record<string, unknown>).plan = f.parts.parts.map(p => [p.name, p.from.split(':')[0], p.from.split(':')[1]]);
    const builtOut = buildRig(parseConfig(f.config), f.parts, f.images);
    const rigObj = JSON.parse(rigJsonText(builtOut.rig)) as Record<string, unknown>;
    const motionObj = JSON.parse(rigJsonText(builtOut.motion)) as Record<string, unknown>;
    if (opts.faceHipSlip === true) {
      const skin = ((rigObj.skins as Record<string, unknown>).default as Record<string, Record<string, MeshAttachment>>);
      const faceAtt = skin.face.face;
      faceAtt.weights[0] = [{ bone: 'hip', x: 0, y: 20, weight: 1 }];
    }
    mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
    mkdirSync(join(buildHome, 'parts'), { recursive: true });
    mkdirSync(join(buildHome, 'check'), { recursive: true });
    for (const [file, img] of builtOut.images) writeFileSync(join(buildHome, 'rig', 'images', file), encodePngBytes(img));
    for (const p of f.parts.parts) {
      const img = f.images.get(p.name)!;
      writeFileSync(join(buildHome, 'parts', `${p.name}.png`), encodePngBytes(img));
    }
    writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(rigObj));
    writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(motionObj));
    writeFileSync(join(buildHome, 'parts.json'), serializeParts(f.parts));
    writeFileSync(
      join(buildHome, 'check', 'check.json'),
      `${JSON.stringify({ gate_spine_html_green: true, ...opts.checkFields, PASS: true }, null, 1)}\n`,
    );
    return buildHome;
  };

  writeTurnExceptionBuild(join(dir1679, 'turn-char'), {
    checkFields: { TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] } },
  });
  const turnScene = join(dir1679, 'turn-scene.json');
  writeFileSync(turnScene, sceneText({
    canvas: { width: 64, height: 64 },
    characters: [{ id: 'hero', build: 'turn-char', offset: [0, 0] }],
    order: ['hero'],
    animations: {
      idle: {
        duration: 2,
        loop: true,
        tracks: [
          {
            bone: 'hero:yaw_dial',
            property: 'rotate',
            keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
          },
        ],
      },
    },
  }));
  const turnOut = join(dir1679, 'turn-out');
  const turnRun = runCli(['compose', '--scene', turnScene, '--out', turnOut, '--no-extremes']);
  const turnFig = readJsonFile(join(turnOut, 'check', 'check.json'));

  // Plant A1: drop declared_not_swinging from check/check.json while leaving a sibling requirements.json on disk.
  const unforwardedDir = writeTurnExceptionBuild(join(dir1679, 'turn-char-unforwarded'), {});
  writeFileSync(
    join(unforwardedDir, 'requirements.json'),
    JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['sleeve'] }),
  );
  const unforwardedScene = join(dir1679, 'turn-unforwarded.json');
  writeFileSync(unforwardedScene, sceneText({
    canvas: { width: 64, height: 64 },
    characters: [{ id: 'hero', build: 'turn-char-unforwarded', offset: [0, 0] }],
    order: ['hero'],
    animations: {
      idle: {
        duration: 2,
        loop: true,
        tracks: [
          {
            bone: 'hero:yaw_dial',
            property: 'rotate',
            keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
          },
        ],
      },
    },
  }));
  const unforwardedRun = runCli(['compose', '--scene', unforwardedScene, '--out', join(dir1679, 'turn-unforwarded-out'), '--no-extremes']);

  // Plant A2: source-build attribution helper + stripped-build-name mutant.
  const forwardedTipAttributionOk = (consoleText: string, fig: Record<string, unknown> | null, part: string, srcBuild: string): boolean => {
    const tipConsole = consoleText.split('\n').find(l => l.includes('TIP_OVER_ROOT:')) ?? '';
    const tipJson = (fig?.TIP_OVER_ROOT ?? null) as Record<string, unknown> | null;
    const fwd = (tipJson?.forwarded_from_build as { not_swinging?: Record<string, string> } | undefined)?.not_swinging;
    return tipConsole.includes(part) && tipConsole.includes(srcBuild) && fwd?.[part] === srcBuild;
  };

  // Plant A3: forwarding leaves zero measurable swinging parts -> TIP_OVER_ROOT must be SKIP (never PASS), still naming part and build.
  writeTurnExceptionBuild(join(dir1679, 'turn-char-only-sleeve'), {
    includeSkirt: false,
    checkFields: { TIP_OVER_ROOT: { status: 'SKIP', reason: "none of \"sleeve\" could be measured: sleeve: declared not swinging by the scene file's not_swinging, so it is not held to the bar", declared_not_swinging: ['sleeve'] } },
  });
  const onlySleeveScene = join(dir1679, 'turn-only-sleeve.json');
  writeFileSync(onlySleeveScene, sceneText({
    canvas: { width: 64, height: 64 },
    characters: [{ id: 'hero', build: 'turn-char-only-sleeve', offset: [0, 0] }],
    order: ['hero'],
  }));
  const onlySleeveOut = join(dir1679, 'turn-only-sleeve-out');
  const onlySleeveRun = runCli(['compose', '--scene', onlySleeveScene, '--out', onlySleeveOut, '--no-extremes']);
  const onlySleeveFig = readJsonFile(join(onlySleeveOut, 'check', 'check.json'));
  const onlySleeveTipOutcome = (onlySleeveFig?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

  say(
    'SC1679D_COMPOSE_FORWARDS_CHECK_JSON_EXCEPTIONS_NAMING_BUILD_AND_SKIP_NOT_PASS',
    turnRun.status === 0 &&
      turnFig?.PASS === true &&
      turnFig?.requirements === undefined &&
      forwardedTipAttributionOk(turnRun.out, turnFig, 'hero:sleeve', 'turn-char') &&
      !forwardedTipAttributionOk(turnRun.out.replaceAll('turn-char', 'other-build'), turnFig, 'hero:sleeve', 'turn-char') &&
      unforwardedRun.status === 1 &&
      unforwardedRun.out.includes('CHECK_TIP_OVER_ROOT') &&
      unforwardedRun.out.includes('"hero:sleeve"') &&
      onlySleeveRun.status === 0 &&
      onlySleeveTipOutcome?.status === 'SKIP' &&
      onlySleeveTipOutcome?.reason === 'no-reading' &&
      forwardedTipAttributionOk(onlySleeveRun.out, onlySleeveFig, 'hero:sleeve', 'turn-char-only-sleeve'),
    `turnRun exit ${turnRun.status}, tipAttr=${forwardedTipAttributionOk(turnRun.out, turnFig, 'hero:sleeve', 'turn-char')}, reqInvented=${String(turnFig?.requirements !== undefined)}; ` +
      `plant unforwarded -> exit ${unforwardedRun.status}, CHECK_TIP_OVER_ROOT=${unforwardedRun.out.includes('CHECK_TIP_OVER_ROOT')}; ` +
      `all-excepted -> exit ${onlySleeveRun.status}, outcome=${JSON.stringify(onlySleeveTipOutcome)}, attr=${forwardedTipAttributionOk(onlySleeveRun.out, onlySleeveFig, 'hero:sleeve', 'turn-char-only-sleeve')}`,
    'issue #1679: compose forwards declared part exceptions exclusively from hash-bound check/check.json without inventing scene requirements, names each forwarded part and source build on the console line and in check.json, and records SKIP (never PASS) when forwarding leaves no measurable swinging part',
  );

  // (E) Slider-driven face exclusion + dial attribution + SKIP-not-PASS when all still slots are excluded.
  const turnStillConsole = turnRun.out.split('\n').find(l => l.includes('STILL_REGIONS_DARK:')) ?? '';
  const turnStillFace = ((turnFig?.STILL_REGIONS_DARK as Record<string, unknown> | undefined)?.face ?? null) as Record<string, unknown> | null;
  const turnSliderMap = turnStillFace?.slider_driven_slots as Record<string, string[]> | undefined;

  // Plant B1: without yaw_dial keyed on idle, a face vertex slipping on hip still fails CHECK_STILL_REGIONS_DARK.
  writeTurnExceptionBuild(join(dir1679, 'turn-char-face-slip'), {
    checkFields: { TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] } },
    faceHipSlip: true,
  });
  const faceSlipScene = join(dir1679, 'turn-face-slip.json');
  writeFileSync(faceSlipScene, sceneText({
    canvas: { width: 64, height: 64 },
    characters: [{ id: 'hero', build: 'turn-char-face-slip', offset: [0, 0] }],
    order: ['hero'],
  }));
  const faceSlipRun = runCli(['compose', '--scene', faceSlipScene, '--out', join(dir1679, 'turn-face-slip-out'), '--no-extremes']);

  // Plant B2: face excluded via yaw_dial AND shoes excluded via forwarded not_planted -> STILL_REGIONS_DARK must be SKIP (never PASS), naming slot, dial, and build.
  writeTurnExceptionBuild(join(dir1679, 'turn-char-no-still'), {
    checkFields: {
      BREATH_VISIBLE: { status: 'PASS', declared_not_planted: ['shoes'] },
      TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] },
    },
  });
  const noStillScene = join(dir1679, 'turn-no-still.json');
  writeFileSync(noStillScene, sceneText({
    canvas: { width: 64, height: 64 },
    characters: [{ id: 'hero', build: 'turn-char-no-still', offset: [0, 0] }],
    order: ['hero'],
    animations: {
      idle: {
        duration: 2,
        loop: true,
        tracks: [
          {
            bone: 'hero:yaw_dial',
            property: 'rotate',
            keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
          },
        ],
      },
    },
  }));
  const noStillOut = join(dir1679, 'turn-no-still-out');
  const noStillRun = runCli(['compose', '--scene', noStillScene, '--out', noStillOut, '--no-extremes']);
  const noStillFig = readJsonFile(join(noStillOut, 'check', 'check.json'));
  const noStillOutcome = (noStillFig?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.STILL_REGIONS_DARK;
  const noStillConsole = noStillRun.out.split('\n').find(l => l.includes('STILL_REGIONS_DARK:')) ?? '';
  const noStillBlock = (noStillFig?.STILL_REGIONS_DARK ?? null) as Record<string, unknown> | null;
  const noStillFaceSlider = ((noStillBlock?.face as Record<string, unknown> | undefined)?.slider_driven_slots ?? null) as Record<string, string[]> | null;

  say(
    'SC1679E_SLIDER_DRIVEN_FACE_EXCLUDED_WITH_DIAL_AND_ALL_EXCLUDED_SKIPS_NOT_PASS',
    turnRun.status === 0 &&
      turnStillConsole.includes('hero:face') &&
      turnStillConsole.includes('hero:yaw_dial') &&
      JSON.stringify(turnStillFace?.driven_slots) === '["hero:face"]' &&
      JSON.stringify(turnSliderMap) === '{"hero:face":["hero:yaw_dial"]}' &&
      faceSlipRun.status === 1 &&
      faceSlipRun.out.includes('CHECK_STILL_REGIONS_DARK') &&
      noStillRun.status === 0 &&
      noStillOutcome?.status === 'SKIP' &&
      noStillOutcome?.reason === 'no-eligible-region' &&
      noStillConsole.includes('"hero:face"') &&
      noStillConsole.includes('"hero:yaw_dial"') &&
      noStillConsole.includes('"hero:shoes"') &&
      noStillConsole.includes('turn-char-no-still') &&
      JSON.stringify(noStillFaceSlider) === '{"hero:face":["hero:yaw_dial"]}',
    `turnStillConsole=${turnStillConsole.trim()}; faceSlip exit=${faceSlipRun.status}; noStill exit=${noStillRun.status}, outcome=${JSON.stringify(noStillOutcome)}, console=${noStillConsole.trim()}`,
    'issue #1679: STILL_REGIONS_DARK excludes slots driven by an idle-keyed slider dial and names both slot and dial on the line and in check.json, keeps catching unkeyed face drift, and records SKIP (never PASS) when every still slot is excluded',
  );

  // (F) Fix C control: scoped character motion keeps empty easings/groups `{}` while planted deletion is refused by rigc with CE_MOTION_FIELD_SHAPE.
  const emptyMetaDir = writeManifestBuild(join(dir1679, 'empty-meta'));
  const emptyMetaMotionPath = join(emptyMetaDir, 'rig', 'motion.json');
  const emptyMetaMotionRaw = JSON.parse(readFileSync(emptyMetaMotionPath, 'utf8')) as Record<string, unknown>;
  emptyMetaMotionRaw.easings = {};
  emptyMetaMotionRaw.groups = {};
  const emptyMetaIdle = (emptyMetaMotionRaw.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).idle;
  emptyMetaIdle.tracks = emptyMetaIdle.tracks.filter(tr => typeof tr.bone === 'string').map(tr => ({
    ...tr,
    keys: (tr.keys as Array<Record<string, unknown>>).map(({ ease: _e, ...k }) => k),
  }));
  writeFileSync(emptyMetaMotionPath, rigJsonText(emptyMetaMotionRaw));
  const emptyMetaScene = join(dir1679, 'empty-meta-scene.json');
  writeFileSync(emptyMetaScene, sceneText({
    canvas: { width: 120, height: 56 },
    characters: [
      { id: 'alpha', build: 'alpha', offset: [4, 4] },
      { id: 'bare', build: 'empty-meta', offset: [64, 8] },
    ],
    order: ['alpha', 'bare'],
  }));
  const emptyMetaRun = runCli(['compose', '--scene', emptyMetaScene, '--out', join(dir1679, 'empty-meta-out'), '--no-extremes']);

  const plantedMissingEasingsDir = join(dir1679, 'plant-missing-easings');
  mkdirSync(plantedMissingEasingsDir, { recursive: true });
  const plantedMotionNoEasings = { ...emptyMetaMotionRaw };
  delete plantedMotionNoEasings.easings;
  writeFileSync(join(plantedMissingEasingsDir, 'motion.json'), JSON.stringify(plantedMotionNoEasings));
  const localRigc = rigcRunnerAt(bin, spawnRigc);
  const missingEasingsBuild = localRigc([
    'build',
    '--rig', join(emptyMetaDir, 'rig', 'rig.json'),
    '--motion', join(plantedMissingEasingsDir, 'motion.json'),
    '--out', join(plantedMissingEasingsDir, 'build'),
    ...packedBuildArgs(DEFAULT_PACK_MODE),
  ]);

  say(
    'SC1679F_SCOPED_CHARACTER_MOTION_KEEPS_EMPTY_EASINGS_AND_GROUPS_FOR_RIGC',
    isDeepStrictEqual(emptyMetaMotionRaw.easings, {}) &&
      isDeepStrictEqual(emptyMetaMotionRaw.groups, {}) &&
      emptyMetaRun.status === 0 &&
      missingEasingsBuild.status !== 0 &&
      missingEasingsBuild.out.includes('CE_MOTION_FIELD_SHAPE') &&
      missingEasingsBuild.out.includes('easings'),
    `bare easings=${JSON.stringify(emptyMetaMotionRaw.easings)}, groups=${JSON.stringify(emptyMetaMotionRaw.groups)}, emptyMetaRun exit=${emptyMetaRun.status}; planted missing easings rigc exit=${missingEasingsBuild.status} (${missingEasingsBuild.out.trim().split('\n')[0] ?? ''})`,
    'issue #1679: multi-character scoped motion retains empty easings and groups objects so rigc accepts the character build, whereas deleting easings is refused with CE_MOTION_FIELD_SHAPE',
  );

  // (G) Fix D2 control: top-level seam_frame_scale comes from worstSeamReport, not characterReports[0].
  const writeTintedClothBuild = (buildHome: string, srcSide: number, delta: number): string => {
    const b = writeManifestBuild(buildHome);
    const clothPngPath = join(b, 'parts', 'cloth.png');
    const img = decodePngBytes(new Uint8Array(readFileSync(clothPngPath)), clothPngPath);
    let changed = 0;
    for (let y = 0; y < img.height && changed < srcSide * srcSide; y++) {
      for (let x = 0; x < img.width && changed < srcSide * srcSide; x++) {
        const idx = (y * img.width + x) * 4;
        if (img.data[idx + 3] === 255) {
          img.data[idx] = Math.min(255, img.data[idx] + delta);
          changed++;
        }
      }
    }
    writeFileSync(clothPngPath, encodePngBytes(img));
    return b;
  };
  // At scale 0.5, 4x4 = 16 source px maps to ~4 frame px over 40 (16 rig px <= 50, PASS), making beta the worst seam character while alpha at scale 1 has 0 diff.
  writeTintedClothBuild(join(dir1679, 'beta-mild'), 4, 48);
  const d2GreenScene = join(dir1679, 'd2-green.json');
  writeFileSync(d2GreenScene, sceneText({
    canvas: { width: 120, height: 56 },
    characters: [
      { id: 'alpha', build: 'alpha', offset: [4, 4], scale: 1 },
      { id: 'beta', build: 'beta-mild', offset: [64, 8], scale: 0.5 },
    ],
    order: ['alpha', 'beta'],
  }));
  const d2GreenOut = join(dir1679, 'd2-green-out');
  const d2GreenRun = runCli(['compose', '--scene', d2GreenScene, '--out', d2GreenOut, '--no-extremes']);
  const d2GreenFig = readJsonFile(join(d2GreenOut, 'check', 'check.json'));
  const d2GreenSeamLine = d2GreenRun.out.split('\n').find(l => l.includes('seam: setup pose at ')) ?? '';

  // Plant D2: ~20 frame px over 40 on beta at scale 0.5 is 80 rig px (> 50 -> FAIL), which would falsely read as 20 rig px (<= 50) if scale 1 from alpha were used.
  writeTintedClothBuild(join(dir1679, 'beta-over-scaled'), 10, 48);
  const d2FailScene = join(dir1679, 'd2-fail.json');
  writeFileSync(d2FailScene, sceneText({
    canvas: { width: 120, height: 56 },
    characters: [
      { id: 'alpha', build: 'alpha', offset: [4, 4], scale: 1 },
      { id: 'beta', build: 'beta-over-scaled', offset: [64, 8], scale: 0.5 },
    ],
    order: ['alpha', 'beta'],
  }));
  const d2FailOut = join(dir1679, 'd2-fail-out');
  const d2FailRun = runCli(['compose', '--scene', d2FailScene, '--out', d2FailOut, '--no-extremes']);
  const d2FailFig = readJsonFile(join(d2FailOut, 'check', 'check.json'));

  say(
    'SC1679G_WORST_CHARACTER_SEAM_FRAME_SCALE_GOVERNS_TOP_LEVEL_SEAM',
    d2GreenRun.status === 0 &&
      d2GreenFig?.seam_frame_scale === 0.5 &&
      d2GreenSeamLine.includes('scale 0.5000') &&
      d2FailRun.status === 1 &&
      d2FailFig?.seam_frame_scale === 0.5 &&
      Number(d2FailFig?.seam_px_over_40 ?? 0) > 12 &&
      Number(d2FailFig?.seam_px_over_40 ?? 0) <= 50 &&
      (d2FailFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status === 'FAIL',
    `d2Green exit=${d2GreenRun.status}, seam_frame_scale=${String(d2GreenFig?.seam_frame_scale)}, line=${d2GreenSeamLine.trim()}; d2Fail exit=${d2FailRun.status}, px_over_40=${String(d2FailFig?.seam_px_over_40)}, seam_frame_scale=${String(d2FailFig?.seam_frame_scale)}`,
    'issue #1679: top-level seam_frame_scale and console seam scale match the selected worstSeamReport character rather than characterReports[0]',
  );

  // (H) Fix D3 control: composed scene with seam_over_motion.required: true passes when closed and fails with seam-cells.json when open.
  const writeMotionSeamPairBuild = (buildHome: string, openGap: boolean, duration = 1, separateAtSetup = false): string => {
    const cfg: Record<string, unknown> = {
      ...rigConfig(),
      assemble: { rig_scale: 0.5, plan: [['upper', 'full', 'topwear'], ['lower', 'full', 'handwear-r']] },
      bones: [
        { name: 'arm0', parent: 'root', at: [20, 14] },
        { name: 'arm1', parent: 'arm0', at: [20, 21] },
      ],
      meshes: {},
      regions: { upper: 'arm0', lower: 'arm1' },
      motion: {
        duration,
        tracks: [
          openGap
            ? { bone: 'arm1', prop: 'translatey', amp: 14, period: 1, phase: 0 }
            : { bone: 'arm1', prop: 'rotate', amp: 4, period: 1, phase: 0 },
        ],
      },
    };
    const p = rigParts();
    p.parts = [
      { ...p.parts[0], name: 'upper', from: 'full:topwear', x: 14, y: 10, w: 12, h: 14, opaque_px: 12 * 14 },
      { ...p.parts[0], name: 'lower', from: 'full:handwear-r', x: separateAtSetup ? 28 : 14, y: 18, w: 12, h: 14, opaque_px: 12 * 14 },
    ];
    const imgs = new Map([['upper', block(12, 14)], ['lower', block(12, 14)]]);
    const builtRig = buildRig(parseConfig(cfg), p, imgs);
    mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
    mkdirSync(join(buildHome, 'parts'), { recursive: true });
    mkdirSync(join(buildHome, 'check'), { recursive: true });
    for (const [file, img] of builtRig.images) writeFileSync(join(buildHome, 'rig', 'images', file), encodePngBytes(img));
    for (const [name, img] of imgs) writeFileSync(join(buildHome, 'parts', `${name}.png`), encodePngBytes(img));
    writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(builtRig.rig));
    writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(builtRig.motion));
    writeFileSync(join(buildHome, 'parts.json'), serializeParts(p));
    writeFileSync(
      join(buildHome, 'check', 'check.json'),
      `${JSON.stringify({ gate_spine_html_green: true, BREATH_VISIBLE: { status: 'PASS' }, PASS: true }, null, 1)}\n`,
    );
    return buildHome;
  };

  writeMotionSeamPairBuild(join(dir1679, 'limb-seam-closed'), false);
  writeMotionSeamPairBuild(join(dir1679, 'limb-seam-open'), true);
  const seamReqPath = join(dir1679, 'seam-required.json');
  writeFileSync(seamReqPath, JSON.stringify({
    spec: 'spine-parts-requirements/1',
    fps: 12,
    requirements: [],
    motion_seams: [{ part: 'limbhero:upper', neighbour: 'limbhero:lower' }],
    seam_over_motion: { required: true },
  }));
  const d3Breath = {
    bone: 'limbhero:arm0', property: 'translatey',
    keys: [{ t: 0, v: [0] }, { t: 0.25, v: [2] }, { t: 0.5, v: [0] }, { t: 0.75, v: [-2] }, { t: 1, v: [0] }],
  };
  const d3ClosedScene = join(dir1679, 'd3-closed.json');
  writeFileSync(d3ClosedScene, sceneText({
    canvas: { width: 48, height: 48 },
    characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
    order: ['limbhero'],
    animations: {
      idle: {
        duration: 1,
        loop: true,
        tracks: [d3Breath],
      },
    },
  }));
  const d3ClosedOut = join(dir1679, 'd3-closed-out');
  const d3ClosedRun = runCli(['compose', '--scene', d3ClosedScene, '--out', d3ClosedOut, '--requirements', seamReqPath, '--no-extremes']);
  const d3ClosedFig = readJsonFile(join(d3ClosedOut, 'check', 'check.json'));
  const d3ClosedReq = ((d3ClosedFig?.[MOTION_SEAM_LINE] as Record<string, unknown> | undefined)?.required ?? null) as Record<string, unknown> | null;

  const d3OpenScene = join(dir1679, 'd3-open.json');
  writeFileSync(d3OpenScene, sceneText({
    canvas: { width: 48, height: 48 },
    characters: [{ id: 'limbhero', build: 'limb-seam-open', offset: [4, 4] }],
    order: ['limbhero'],
    animations: {
      idle: {
        duration: 1,
        loop: true,
        tracks: [d3Breath],
      },
    },
  }));
  const d3OpenOut = join(dir1679, 'd3-open-out');
  const request24 = join(dir1679, 'motion-seams-24.json');
  const request12 = join(dir1679, 'motion-seams-12.json');
  for (const [fps, path] of [[24, request24], [12, request12]] as const) {
    writeFileSync(path, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'idle', fps }));
  }
  const d3OpenRun = runCli(['compose', '--scene', d3OpenScene, '--out', d3OpenOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', request24]);
  const d3OpenFig = readJsonFile(join(d3OpenOut, 'check', 'check.json'));
  const d3CellsPath = join(d3OpenOut, 'check', 'seam-cells.json');
  const d3Cells = existsSync(d3CellsPath) ? readJsonFile(d3CellsPath) : null;
  const d3FirstFrame = Array.isArray(d3Cells?.frames) ? (d3Cells.frames[0] as Record<string, unknown> | undefined) : undefined;

  type SeamDiagnostic = { label: string; run: ReturnType<typeof runCli>; check?: ReturnType<typeof readJsonFile> };
  const saySeamCase = (name: string, ok: boolean, detail: string, why: string, ...diagnostics: SeamDiagnostic[]): void => {
    const failures = ok ? [] : diagnostics.map(({ label, run, check }) => {
      const lines = run.out.split('\n').map(line => line.trim()).filter(Boolean);
      const pertinent = [...new Set([...lines.filter(line => /\bFAIL\b/.test(line)), ...lines.slice(-4)])];
      const legacy = check === undefined ? '' : check === null ? '; legacy check.json absent'
        : `; legacy PASS=${String(check.PASS)}, failing bars=[${barsNotMet(check).join(', ')}]`;
      return `${label} exit=${run.status}${legacy}; CLI: ${pertinent.join(' | ') || '<no output>'}`;
    });
    say(name, ok, [detail, ...failures].join('; '), why);
  };
  const legacySeamGreen = (check: ReturnType<typeof readJsonFile>): boolean => {
    if (check?.PASS !== true || !checkBarIs(check, 'BREATH_VISIBLE', 'PASS') || !checkBarIs(check, MOTION_SEAM_LINE, 'PASS')) return false;
    const seam = check[MOTION_SEAM_LINE] as { required?: { status?: string } } | undefined;
    return seam?.required?.status === 'PASS';
  };

  saySeamCase(
    'SC1679H_COMPOSED_SEAM_OVER_MOTION_REQUIRED_PASSES_CLOSED_AND_FAILS_OPEN',
    d3ClosedRun.status === 0 &&
      d3ClosedFig?.PASS === true &&
      d3ClosedReq?.status === 'PASS' &&
      (d3ClosedFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.[MOTION_SEAM_LINE]?.status === 'PASS' &&
      d3OpenRun.status === 1 &&
      d3OpenFig?.PASS === false &&
      d3OpenRun.out.includes('CHECK_SEAM_OVER_MOTION_REQUIRED') &&
      d3FirstFrame?.pair === 'limbhero:upper|limbhero:lower',
    `closed exit=${d3ClosedRun.status}, required=${String(d3ClosedReq?.status)}; open exit=${d3OpenRun.status}, cellsWritten=${existsSync(d3CellsPath)}, firstPair=${String(d3FirstFrame?.pair)}`,
    'issue #1679: composed check evaluates seam_over_motion.required on per-character seam renders rather than failing on the stock no-parts placeholder, and writes prefixed seam-cells.json evidence when a seam opens to background',
    { label: 'closed compose', run: d3ClosedRun, check: d3ClosedFig },
    { label: 'open compose', run: d3OpenRun, check: d3OpenFig },
  );

  type BoundReport = {
    fps: number; frame_count: number; inventory_sha256: string; binding_sha256: string; unmeasured_roots: unknown[];
    request_sha256: string; sources: { check_sha256: string; model_sha256: string }; required: boolean;
    verdict: { status: string; reason: string; measured: number; skipped: number; warning_frames: number; failing_frames: number };
    pairs: Array<{ a: string; b: string; class: string; frames: Array<{
      index: number; time: number; status: string; finding?: string; reason?: string;
      gap_open?: { px: number; cell: number; box: number[] };
    }> }>;
  };
  const boundReport = (out: string): BoundReport | null =>
    readJsonFile(join(out, COMPOSE_SEAMS_DIR, 'report.json')) as BoundReport | null;
  const verifyBound = (out: string, request: string) => runCli(['compose', '--verify-motion-seams', out, '--motion-seams', request]);
  const openBound = boundReport(d3OpenOut);
  const background = openBound?.pairs[0]?.frames.find(row => row.finding === 'REQUIRED_BACKGROUND');
  const provedFail = verifyBound(d3OpenOut, request24);
  saySeamCase('SC1682A_BOUND_RENDER_REPORTS_REQUIRED_BACKGROUND_WITH_FRAME_AND_CELLS',
    openBound?.verdict.status === 'FAIL' && openBound.frame_count === 25 && (background?.gap_open?.px ?? 0) > 0 &&
      provedFail.status === 1 && provedFail.out.includes('bound motion seams: FAIL — OPENING'),
    `verified exit=${provedFail.status}; first background=${JSON.stringify(background ?? null)}; failing pair/frames=${openBound?.verdict.failing_frames}`,
    'The bound verdict reads Core gapOpen on the full scene and retains the failed frame, cell count, world cell size and box.',
    { label: 'open compose', run: d3OpenRun, check: d3OpenFig }, { label: 'open verifier', run: provedFail });

  const boundDuration = 4;
  writeMotionSeamPairBuild(join(dir1679, 'bound-closed'), false, boundDuration);
  const boundScene = join(dir1679, 'bound-scene.json');
  // Repeat the closed D3 torso translation on its original one-second grid.
  // Both drawings descend from arm0, so this is common motion to the pair.
  const boundBreath = {
    ...d3Breath,
    keys: [
      ...Array.from({ length: boundDuration }, (_, second) =>
        d3Breath.keys.slice(0, -1).map(key => ({ ...key, t: second + key.t }))).flat(),
      { t: boundDuration, v: [0] },
    ],
  };
  const boundIdle = { duration: boundDuration, loop: true, tracks: [boundBreath] };
  const boundSceneBody = {
    canvas: { width: 48, height: 48 },
    characters: [{ id: 'limbhero', build: 'bound-closed', offset: [4, 4] }],
    order: ['limbhero'],
  };
  writeFileSync(boundScene, sceneText({ ...boundSceneBody, animations: { idle: boundIdle } }));
  const boundOut = join(dir1679, 'bound-out');
  const boundDir = join(boundOut, COMPOSE_SEAMS_DIR);
  const boundArgs = ['compose', '--scene', boundScene, '--out', boundOut, '--requirements', seamReqPath, '--no-extremes'];
  mkdirSync(boundDir, { recursive: true });
  writeFileSync(join(boundDir, 'report.json'), 'stale');
  const unbound = runCli(boundArgs);
  const staleCleared = !existsSync(boundDir);
  const checkPath = join(boundOut, 'check', 'check.json');
  const unboundCheck = readJsonFile(checkPath);
  const legacyPaths = [checkPath, join(boundOut, 'scene.json'), join(boundOut, COMPOSE_RUN_FILE)];
  const before = legacyPaths.map(path => existsSync(path) ? readFileSync(path) : null);
  const bound24 = runCli([...boundArgs, '--motion-seams', request24]);
  const bound24Check = readJsonFile(checkPath);
  const read24 = boundReport(boundOut);
  const ok24 = verifyBound(boundOut, request24);
  const inventoryPath = join(boundDir, 'inventory.json');
  const inventory24 = existsSync(inventoryPath) ? readFileSync(inventoryPath) : Buffer.from('');
  const inventoryRows = inventory24.length === 0 ? [] : (JSON.parse(inventory24.toString()) as {
    frames: Array<{ path: string; sha256: string }>;
  }).frames;
  const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  saySeamCase('SC1682B_FOUR_SECONDS_AT_24_FPS_MEASURES_ALL_97_PNG_FRAMES',
    bound24.status === 0 && legacySeamGreen(bound24Check) && ok24.status === 0 && read24?.fps === 24 && read24.frame_count === 97 &&
      read24.verdict.status === 'PASS' && read24.verdict.measured === 97 && read24.verdict.skipped === 0 &&
      read24.pairs.length === 1 && read24.pairs[0].a === 'limbhero:upper' && read24.pairs[0].b === 'limbhero:lower' &&
      read24.pairs[0].frames.every((row, index) => row.status === 'MEASURED' && row.index === index && row.time === index * (1 / 24)) &&
      read24.inventory_sha256 === sha(inventory24) && inventoryRows.length === 97 &&
      inventoryRows.every(row => existsSync(join(boundDir, row.path)) && sha(readFileSync(join(boundDir, row.path))) === row.sha256),
    `compose exit=${bound24.status}; verify exit=${ok24.status}; frame count=${read24?.frame_count}; verdict=${JSON.stringify(read24?.verdict)}; inventory_sha256=${read24?.inventory_sha256}`,
    'Literal prefixed slot names resolve on the actual gated compose build; every endpoint-inclusive sample supplies both geometry and the published PNG.',
    { label: '24 fps compose', run: bound24, check: bound24Check }, { label: '24 fps verifier', run: ok24 });
  saySeamCase('SC1682C_FLAG_OFF_NAMES_UNJUDGED_FRAMES_AND_LEGACY_OUTPUTS_MATCH',
    unbound.status === 0 && legacySeamGreen(unboundCheck) && bound24.status === 0 && legacySeamGreen(bound24Check) && staleCleared &&
      unbound.out.includes('COMPOSE_MOTION_SEAMS_NOT_JUDGED — bound render frames were not judged') &&
      !bound24.out.includes('COMPOSE_MOTION_SEAMS_NOT_JUDGED') &&
      before.every((bytes, i) => bytes !== null && existsSync(legacyPaths[i]) && bytes.equals(readFileSync(legacyPaths[i]))),
    `flag off exit=${unbound.status}; flag on exit=${bound24.status}; stale bundle cleared=${staleCleared}`,
    'Only the compose console carries the flag-off reason. The composed check report, scene report and compose receipt are byte identical.',
    { label: 'flag-off compose', run: unbound, check: unboundCheck }, { label: 'flag-on compose', run: bound24, check: bound24Check });

  const firstPng = join(boundDir, 'frames', 'f0000.png');
  let changedPng = { status: -1, out: '' };
  if (existsSync(firstPng)) {
    const original = readFileSync(firstPng);
    const changed = Buffer.from(original);
    changed[changed.length - 1] ^= 1;
    try {
      writeFileSync(firstPng, changed);
      changedPng = verifyBound(boundOut, request24);
    } finally {
      writeFileSync(firstPng, original);
    }
  }
  const okRestored = verifyBound(boundOut, request24);
  const bound12 = runCli([...boundArgs, '--motion-seams', request12]);
  const bound12Check = readJsonFile(checkPath);
  const read12 = boundReport(boundOut);
  const ok12 = verifyBound(boundOut, request12);
  const wrongFps = verifyBound(boundOut, request24);
  saySeamCase('SC1682D_CONSUMER_REFUSES_12_FOR_24_AND_CHANGED_PNG_WITH_SAME_FPS',
    changedPng.status === 1 && changedPng.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') && changedPng.out.includes('f0000.png') &&
      okRestored.status === 0 && bound12.status === 0 && legacySeamGreen(bound12Check) && ok12.status === 0 && read12?.frame_count === 49 &&
      wrongFps.status === 1 && wrongFps.out.includes('COMPOSE_MOTION_SEAMS_FPS') && wrongFps.out.includes('12 fps; consumer requires 24 fps'),
    `changed PNG exit=${changedPng.status}; restored exit=${okRestored.status}; 12 fps compose exit=${bound12.status}, count=${read12?.frame_count}; 12-for-24 exit=${wrongFps.status}` +
      `; 12 fps verdict=${JSON.stringify(read12?.verdict)}; inventory_sha256=${read12?.inventory_sha256}; binding_sha256=${read12?.binding_sha256}`,
    'The same-fps byte plant holds its report and inventory fixed, while the fps plant substitutes a real, individually verifiable 49-frame bundle.',
    { label: '12 fps compose', run: bound12, check: bound12Check }, { label: '12 fps verifier', run: ok12 },
    { label: 'changed PNG verifier', run: changedPng }, { label: 'restored PNG verifier', run: okRestored },
    { label: '12-for-24 verifier', run: wrongFps });

  const reportPath = join(boundDir, 'report.json');
  const semanticPlants: Array<readonly [string, (report: Omit<BoundReport, 'binding_sha256'>) => void]> = [
    ['aggregate verdict', report => { report.verdict.measured--; }],
    ['disagrees with the composed check class', report => { report.pairs[0].class = 'body-root'; }],
    ['unmeasured roots', report => { report.unmeasured_roots.push({ part: 'limbhero:lower' }); }],
    ['disagrees with the measured cells', report => { report.pairs[0].frames[0].finding = 'REQUIRED_BACKGROUND'; }],
    ['skipped frames require a named reason', report => {
      const { index, time } = report.pairs[0].frames[0];
      report.pairs[0].frames[0] = { index, time, status: 'SKIP', reason: 'UNKNOWN_REASON' };
    }],
  ];
  const semanticRefusals: boolean[] = [];
  const semanticDiagnostics: SeamDiagnostic[] = [];
  if (read12 !== null && read12.pairs[0]?.frames[0] !== undefined) {
    const original = readFileSync(reportPath);
    try {
      for (const [reason, plant] of semanticPlants) {
        const body = { ...structuredClone(read12) } as Omit<BoundReport, 'binding_sha256'> & { binding_sha256?: string };
        delete body.binding_sha256;
        plant(body);
        writeFileSync(reportPath, rigJsonText({ ...body, binding_sha256: sha(Buffer.from(rigJsonText(body))) }));
        const result = verifyBound(boundOut, request12);
        semanticDiagnostics.push({ label: reason, run: result });
        semanticRefusals.push(result.status === 1 && result.out.includes('COMPOSE_MOTION_SEAMS_BINDING') && result.out.includes(reason));
      }
    } finally {
      writeFileSync(reportPath, original);
    }
  }
  const semanticsRestored = verifyBound(boundOut, request12);
  saySeamCase('SC1682H_CONSUMER_REJECTS_SELF_DIGESTED_SEMANTIC_MISMATCHES',
    ok12.status === 0 && semanticRefusals.length === semanticPlants.length && semanticRefusals.every(Boolean) && semanticsRestored.status === 0,
    `before exit=${ok12.status}; rejected=${semanticRefusals.join(', ')}; restored exit=${semanticsRestored.status}`,
    'Each plant recomputes the binding digest while leaving the packed build and frame bytes fixed.',
    { label: '12 fps compose', run: bound12, check: bound12Check }, { label: 'before verifier', run: ok12 },
    ...semanticDiagnostics, { label: 'restored verifier', run: semanticsRestored });

  const boundaryRefusals: Array<Problem | undefined> = [];
  let restoredStatus: string | undefined;
  let invalidWriteCleared = false;
  if (read12?.pairs.length === 1) {
    const originalReport = readFileSync(reportPath), originalCheck = readFileSync(checkPath);
    const check = JSON.parse(originalCheck.toString()) as Record<string, unknown> & {
      [MOTION_SEAM_LINE]: { pairs: Array<{ a: string; b: string }> };
    };
    const request = readComposeSeamRequest(request12);
    const attempt = (fields: Partial<BoundReport>, value = request) => {
      const body: Omit<BoundReport, 'binding_sha256'> & { binding_sha256?: string } = { ...read12, ...fields };
      delete body.binding_sha256;
      writeFileSync(reportPath, rigJsonText({ ...body, binding_sha256: sha(Buffer.from(rigJsonText(body))) }));
      try { verifyComposeSeams(boundOut, value); }
      catch (err) {
        if (err instanceof PartsError) return err.problems[0];
        throw err;
      }
    };
    const setCheckLine = (line: object) => {
      const text = rigJsonText({ ...check, [MOTION_SEAM_LINE]: line });
      writeFileSync(checkPath, text);
      return { ...read12.sources, check_sha256: sha(Buffer.from(text)) };
    };
    const { fps, ...ownRequest } = request;
    const inheritedFps = Object.assign(Object.create({ fps }), ownRequest);
    const sparseViewport = { ...request, viewport: [0, 0, 48, 48] as [number, number, number, number] };
    Reflect.deleteProperty(sparseViewport.viewport, '0');
    const reused = join(dir1679, 'refused-compose-seams');
    const previous = join(reused, COMPOSE_SEAMS_DIR);
    mkdirSync(previous, { recursive: true });
    writeFileSync(join(previous, 'report.json'), originalReport);
    try {
      writeComposeSeams(reused, inheritedFps, { figures: { build: { model_sha256: read12.sources.model_sha256 } }, motionSeam: { pairs: [] } },
        () => { throw new Error('an inherited request reached the renderer'); });
    } catch (error) {
      if (!(error instanceof PartsError)) throw error;
      invalidWriteCleared = error.problems[0]?.code === 'COMPOSE_MOTION_SEAMS_FPS' && !existsSync(previous);
    }
    const hashRequest = (value: typeof request) => sha(Buffer.from(rigJsonText(value)));
    try {
      boundaryRefusals.push(attempt({ request_sha256: hashRequest(inheritedFps) }, inheritedFps));
      boundaryRefusals.push(attempt({ request_sha256: hashRequest(sparseViewport) }, sparseViewport));
      boundaryRefusals.push(attempt({
        sources: setCheckLine({}), pairs: [], required: false, unmeasured_roots: [],
        verdict: { status: 'SKIP', reason: 'NO_DECLARED_PAIRS', measured: 0, skipped: 0, warning_frames: 0, failing_frames: 0 },
      }));
      const line = check[MOTION_SEAM_LINE], [source] = line.pairs, [pair] = read12.pairs;
      const { measured, skipped, warning_frames, failing_frames } = read12.verdict;
      boundaryRefusals.push(attempt({
        sources: setCheckLine({ ...line, pairs: [source, { ...source, a: source.b, b: source.a }] }),
        pairs: [pair, { ...pair, a: pair.b, b: pair.a }],
        verdict: { ...read12.verdict, measured: 2 * measured, skipped: 2 * skipped, warning_frames: 2 * warning_frames, failing_frames: 2 * failing_frames },
      }));
    } finally {
      writeFileSync(checkPath, originalCheck);
      writeFileSync(reportPath, originalReport);
    }
    restoredStatus = verifyComposeSeams(boundOut, request).status;
  }
  const boundaryExpected = [
    ['COMPOSE_MOTION_SEAMS_FPS', 'motion seams request', 'fps is inherited'],
    ['COMPOSE_MOTION_SEAMS_REQUEST', 'motion seams request', 'viewport requires'],
    ['COMPOSE_MOTION_SEAMS_BINDING', 'check.json', 'SEAM_OVER_MOTION.pairs requires an array'],
    ['COMPOSE_MOTION_SEAMS_BINDING', 'check.json', 'duplicates composed check pair'],
  ];
  saySeamCase('SC1858_BOUND_VERDICT_REQUIRES_LITERAL_REQUEST_AND_DISTINCT_CHECK_PAIRS',
    ok12.status === 0 && restoredStatus === 'PASS' && invalidWriteCleared && boundaryExpected.every(([code, object, detail], i) => {
      const problem = boundaryRefusals[i];
      return problem?.code === code && problem.object === object && problem.detail.includes(detail);
    }),
    JSON.stringify({ restoredStatus, invalidWriteCleared, boundaryRefusals }),
    'The original bound verdict passes before and after self-digested plants with inherited FPS, a sparse viewport, missing check pairs, or a reversed duplicate.',
    { label: 'before verifier', run: ok12 });

  writeFileSync(boundScene, sceneText({
    ...boundSceneBody,
    animations: { idle: { ...boundIdle, tracks: [boundBreath, {
      bone: 'limbhero:arm1', property: 'translatey',
      keys: [{ t: 0, v: [0] }, { t: 1 / 24, v: [-14] }, { t: 1 / 12, v: [0] }, { t: boundDuration, v: [0] }],
    }] } },
  }));
  const betweenSamples = runCli([...boundArgs, '--motion-seams', request24]);
  const betweenSamplesCheck = readJsonFile(checkPath);
  const spike = boundReport(boundOut);
  const failedRows = spike?.pairs[0]?.frames.filter(row => row.finding === 'REQUIRED_BACKGROUND');
  saySeamCase('SC1682E_ONLY_THE_CONSUMER_GRID_SEES_A_BETWEEN_SAMPLE_OPENING',
    betweenSamples.status === 0 && legacySeamGreen(betweenSamplesCheck) && spike?.verdict.status === 'FAIL' &&
      failedRows?.length === 1 && failedRows[0].index === 1 && failedRows[0].time === 1 / 24 && (failedRows[0].gap_open?.px ?? 0) > 0,
    `compose exit=${betweenSamples.status}; bound verdict=${spike?.verdict.status}; failures=${JSON.stringify(failedRows ?? [])}`,
    'A scene-authored downstroke at frame 1 of 24 fps is between the existing 12 fps samples. Its bound verdict has its own failure while compose check stays green.',
    { label: 'between-sample compose', run: betweenSamples, check: betweenSamplesCheck });

  writeFileSync(boundScene, sceneText({
    ...boundSceneBody,
    animations: { idle: { ...boundIdle, tracks: [{ ...d3Breath, keys: [{ t: 0, v: [0] }, { t: boundDuration, v: [4] }] }] } },
  }));
  const openLoop = runCli([...boundArgs, '--motion-seams', request24]);
  saySeamCase('SC1682F_BOUND_RENDER_PRESERVES_COMPOSE_LOOP_CLOSURE',
    openLoop.status === 1 && openLoop.out.includes('SCENE_ANIMATION_LOOP_CLOSES') && !existsSync(boundDir) && !existsSync(checkPath),
    `open loop exit=${openLoop.status}; bundle present=${existsSync(boundDir)}; check present=${existsSync(checkPath)}`,
    'An authored open endpoint fails the compose loop gate before a bound render can be published.',
    { label: 'open-loop compose', run: openLoop, check: readJsonFile(checkPath) });

  writeMotionSeamPairBuild(join(dir1679, 'bound-no-band'), false, 1, true);
  writeFileSync(boundScene, sceneText({
    ...boundSceneBody,
    characters: [{ id: 'limbhero', build: 'bound-no-band', offset: [4, 4] }],
  }));
  const noBand = runCli([...boundArgs, '--motion-seams', request12]);
  const skipped = boundReport(boundOut);
  const skipVerified = verifyBound(boundOut, request12);
  saySeamCase('SC1682G_DRAWN_WITHOUT_A_SETUP_BAND_IS_NAMED_AND_CANNOT_PASS_REQUIRED',
    noBand.status === 1 && skipped?.verdict.status === 'FAIL' && skipped.verdict.skipped === 13 && skipped.verdict.measured === 0 &&
      skipped.pairs.length === 1 && skipped.pairs[0].frames.every(row => row.status === 'SKIP' && row.reason === 'NO_SETUP_BAND') &&
      skipVerified.status === 1 && skipVerified.out.includes('bound motion seams: FAIL — INCOMPLETE'),
    `compose exit=${noBand.status}; verified exit=${skipVerified.status}; verdict=${JSON.stringify(skipped?.verdict)}; first row=${JSON.stringify(skipped?.pairs[0]?.frames[0])}`,
    'Both slots draw through the take and Core returns zero banded samples. Every frame is a named skip and required coverage fails.',
    { label: 'no-band compose', run: noBand, check: readJsonFile(checkPath) }, { label: 'no-band verifier', run: skipVerified });

  // Issue #1713: motion-seams inventory carries declared_duration from skeleton.model.json beside packed duration.
  const requestAct12 = join(dir1679, 'motion-seams-act-12.json');
  writeFileSync(requestAct12, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'act', fps: 12 }));
  const writeDigestedInventory = (outDir: string, nextInventory: Record<string, unknown>): void => {
    const seamDir = join(outDir, COMPOSE_SEAMS_DIR);
    const invText = rigJsonText(nextInventory);
    writeFileSync(join(seamDir, 'inventory.json'), invText);
    const repPath = join(seamDir, 'report.json');
    const repRaw = JSON.parse(readFileSync(repPath, 'utf8')) as Record<string, unknown>;
    delete repRaw.binding_sha256;
    repRaw.inventory_sha256 = sha(Buffer.from(invText));
    writeFileSync(repPath, rigJsonText({ ...repRaw, binding_sha256: sha(Buffer.from(rigJsonText(repRaw))) }));
  };

  const declaredThirds = 10 / 3;
  const packedThirds = Math.fround(declaredThirds);
  const thirdsScene = join(dir1679, 'thirds-scene.json');
  writeFileSync(thirdsScene, sceneText({
    canvas: { width: 48, height: 48 },
    characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
    order: ['limbhero'],
    animations: {
      idle: { duration: 1, loop: true, tracks: [d3Breath] },
      act: {
        duration: declaredThirds,
        loop: false,
        tracks: [{
          bone: 'limbhero:arm0',
          property: 'translatey',
          keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }, { t: declaredThirds, v: [0] }],
        }],
      },
    },
  }));
  const thirdsOut = join(dir1679, 'thirds-out');
  const thirdsRun = runCli(['compose', '--scene', thirdsScene, '--out', thirdsOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', requestAct12]);
  const thirdsVerify = verifyBound(thirdsOut, requestAct12);
  const thirdsInvPath = join(thirdsOut, COMPOSE_SEAMS_DIR, 'inventory.json');
  const thirdsRepPath = join(thirdsOut, COMPOSE_SEAMS_DIR, 'report.json');
  const thirdsInv = (existsSync(thirdsInvPath) ? JSON.parse(readFileSync(thirdsInvPath, 'utf8')) : null) as Record<string, unknown> | null;
  const expectedInvKeys = ['spec', 'animation', 'fps', 'duration', 'declared_duration', 'frame_count', 'frames'];
  let thirdsDurationPlant = { status: -1, out: '' };
  if (thirdsInv !== null && existsSync(thirdsRepPath)) {
    const origInvBytes = readFileSync(thirdsInvPath);
    const origRepBytes = readFileSync(thirdsRepPath);
    try {
      writeDigestedInventory(thirdsOut, { ...thirdsInv, duration: declaredThirds });
      thirdsDurationPlant = verifyBound(thirdsOut, requestAct12);
    } finally {
      writeFileSync(thirdsInvPath, origInvBytes);
      writeFileSync(thirdsRepPath, origRepBytes);
    }
  }
  const thirdsDurationRestored = verifyBound(thirdsOut, requestAct12);
  saySeamCase(
    'SC1713A_DECLARED_DURATION_RECONCILES_FLOAT32_THIRD_SECOND_TAKE',
    thirdsRun.status === 0 && thirdsVerify.status === 0 && thirdsInv !== null &&
      isDeepStrictEqual(Object.keys(thirdsInv), expectedInvKeys) &&
      thirdsInv.duration === packedThirds && thirdsInv.declared_duration === declaredThirds &&
      thirdsInv.duration !== thirdsInv.declared_duration && thirdsInv.frame_count === 41 &&
      thirdsDurationPlant.status === 1 && thirdsDurationPlant.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
      thirdsDurationPlant.out.includes(`packed duration ${packedThirds}s`) && thirdsDurationRestored.status === 0,
    `compose exit=${thirdsRun.status}; verify exit=${thirdsVerify.status}; keys=${JSON.stringify(thirdsInv === null ? null : Object.keys(thirdsInv))}; duration=${String(thirdsInv?.duration)}; declared_duration=${String(thirdsInv?.declared_duration)}; plant exit=${thirdsDurationPlant.status}; restored exit=${thirdsDurationRestored.status}`,
    'issue #1713: a 10/3 s take records both packed float32 duration and declared binary64 duration in fixed key order, while substituting the binary64 value into duration fails inventory validation',
    { label: '10/3 compose', run: thirdsRun }, { label: '10/3 verifier', run: thirdsVerify },
    { label: 'binary64-in-duration plant', run: thirdsDurationPlant }, { label: 'restored verifier', run: thirdsDurationRestored },
  );

  const holdDeclared = 1.045;
  const holdLastKey = 1.035;
  const holdScene = join(dir1679, 'hold-scene.json');
  writeFileSync(holdScene, sceneText({
    canvas: { width: 48, height: 48 },
    characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
    order: ['limbhero'],
    animations: {
      idle: { duration: 1, loop: true, tracks: [d3Breath] },
      act: {
        duration: holdDeclared,
        loop: false,
        tracks: [{
          bone: 'limbhero:arm0',
          property: 'translatey',
          keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: holdLastKey, v: [0] }],
        }],
      },
    },
  }));
  const holdOut = join(dir1679, 'hold-out');
  const holdRun = runCli(['compose', '--scene', holdScene, '--out', holdOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', requestAct12]);
  const holdVerify = verifyBound(holdOut, requestAct12);
  const holdInvPath = join(holdOut, COMPOSE_SEAMS_DIR, 'inventory.json');
  const holdRepPath = join(holdOut, COMPOSE_SEAMS_DIR, 'report.json');
  const holdInv = (existsSync(holdInvPath) ? JSON.parse(readFileSync(holdInvPath, 'utf8')) : null) as Record<string, unknown> | null;
  let holdFroundPlant = { status: -1, out: '' };
  if (holdInv !== null && existsSync(holdRepPath)) {
    const origInvBytes = readFileSync(holdInvPath);
    const origRepBytes = readFileSync(holdRepPath);
    try {
      writeDigestedInventory(holdOut, { ...holdInv, duration: Math.fround(holdDeclared) });
      holdFroundPlant = verifyBound(holdOut, requestAct12);
    } finally {
      writeFileSync(holdInvPath, origInvBytes);
      writeFileSync(holdRepPath, origRepBytes);
    }
  }
  const holdRestored = verifyBound(holdOut, requestAct12);
  saySeamCase(
    'SC1713B_HOLD_TAKE_PACKED_DURATION_DIFFERS_FROM_FROUND_DECLARED',
    holdRun.status === 0 && holdVerify.status === 0 && holdInv !== null &&
      holdInv.declared_duration === holdDeclared && holdInv.duration === Math.fround(holdLastKey) &&
      holdInv.duration !== Math.fround(holdDeclared) &&
      holdInv.frame_count === 13 && Math.round(Math.fround(holdDeclared) * 12) + 1 === 14 &&
      holdFroundPlant.status === 1 && holdFroundPlant.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
      holdFroundPlant.out.includes(`packed duration ${Math.fround(holdLastKey)}s`) && holdRestored.status === 0,
    `compose exit=${holdRun.status}; verify exit=${holdVerify.status}; duration=${String(holdInv?.duration)}; fround(declared)=${Math.fround(holdDeclared)}; declared_duration=${String(holdInv?.declared_duration)}; frame_count=${String(holdInv?.frame_count)}; plant exit=${holdFroundPlant.status}`,
    'issue #1713: when the last key sits before declared_duration within A09 hold slack, Core packs the timeline span rather than Math.fround(declared_duration)',
    { label: 'hold compose', run: holdRun }, { label: 'hold verifier', run: holdVerify },
    { label: 'fround(declared) plant', run: holdFroundPlant }, { label: 'restored hold verifier', run: holdRestored },
  );

  let legacyOmittedVerify = { status: -1, out: '' };
  let alteredDeclaredVerify = { status: -1, out: '' };
  let nonNumericDeclaredVerify = { status: -1, out: '' };
  if (thirdsInv !== null && existsSync(thirdsRepPath)) {
    const origInvBytes = readFileSync(thirdsInvPath);
    const origRepBytes = readFileSync(thirdsRepPath);
    try {
      const legacyInv = { ...thirdsInv };
      delete legacyInv.declared_duration;
      writeDigestedInventory(thirdsOut, legacyInv);
      legacyOmittedVerify = verifyBound(thirdsOut, requestAct12);

      writeDigestedInventory(thirdsOut, { ...thirdsInv, declared_duration: packedThirds });
      alteredDeclaredVerify = verifyBound(thirdsOut, requestAct12);

      writeDigestedInventory(thirdsOut, { ...thirdsInv, declared_duration: null });
      nonNumericDeclaredVerify = verifyBound(thirdsOut, requestAct12);
    } finally {
      writeFileSync(thirdsInvPath, origInvBytes);
      writeFileSync(thirdsRepPath, origRepBytes);
    }
  }
  const verifierRestored = verifyBound(thirdsOut, requestAct12);
  saySeamCase(
    'SC1713C_VERIFIER_REFUSES_ALTERED_DECLARED_DURATION_AND_ACCEPTS_LEGACY_OMISSION',
    legacyOmittedVerify.status === 0 &&
      alteredDeclaredVerify.status === 1 && alteredDeclaredVerify.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
      alteredDeclaredVerify.out.includes(`declared_duration is ${packedThirds}; model "act" declares ${declaredThirds}s`) &&
      nonNumericDeclaredVerify.status === 1 && nonNumericDeclaredVerify.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
      nonNumericDeclaredVerify.out.includes(`declared_duration is null; model "act" declares ${declaredThirds}s`) &&
      verifierRestored.status === 0,
    `legacy omitted exit=${legacyOmittedVerify.status}; altered float32 exit=${alteredDeclaredVerify.status}; null exit=${nonNumericDeclaredVerify.status}; restored exit=${verifierRestored.status}`,
    'issue #1713: --verify-motion-seams accepts older inventories without declared_duration and refuses any present declared_duration that differs from skeleton.model.json',
    { label: 'legacy omitted verifier', run: legacyOmittedVerify },
    { label: 'altered declared_duration verifier', run: alteredDeclaredVerify },
    { label: 'null declared_duration verifier', run: nonNumericDeclaredVerify },
    { label: 'restored verifier', run: verifierRestored },
  );

  const thirdsModelPath = join(thirdsOut, 'check', 'build', 'skeleton.model.json');
  const thirdsCheckPath = join(thirdsOut, 'check', 'check.json');
  let missingModelVerify = { status: -1, out: '' };
  let nonNumberModelVerify = { status: -1, out: '' };
  let negativeModelVerify = { status: -1, out: '' };
  let modelDurationRestored = { status: -1, out: '' };
  let missingModelWriteCode = '';
  let missingModelWriteDetail = '';
  if (existsSync(thirdsModelPath) && existsSync(thirdsCheckPath) && existsSync(thirdsRepPath)) {
    const origModelBytes = readFileSync(thirdsModelPath);
    const origCheckBytes = readFileSync(thirdsCheckPath);
    const origInvBytes = readFileSync(thirdsInvPath);
    const origRepBytes = readFileSync(thirdsRepPath);
    const plantModelDuration = (mutate: (entry: Record<string, unknown>) => void): string => {
      const modelObj = JSON.parse(origModelBytes.toString('utf8')) as { animations: Array<Record<string, unknown>> };
      const actEntry = modelObj.animations.find(entry => entry.name === 'act');
      if (actEntry !== undefined) mutate(actEntry);
      const nextModelText = rigJsonText(modelObj);
      writeFileSync(thirdsModelPath, nextModelText);
      const nextModelSha = sha(Buffer.from(nextModelText));
      const checkObj = JSON.parse(origCheckBytes.toString('utf8')) as Record<string, unknown>;
      checkObj.build = { ...(checkObj.build as Record<string, unknown>), model_sha256: nextModelSha };
      const nextCheckText = rigJsonText(checkObj);
      writeFileSync(thirdsCheckPath, nextCheckText);
      const nextCheckSha = sha(Buffer.from(nextCheckText));
      const repObj = JSON.parse(origRepBytes.toString('utf8')) as Record<string, unknown>;
      delete repObj.binding_sha256;
      repObj.sources = {
        ...(repObj.sources as Record<string, unknown>),
        model_sha256: nextModelSha,
        check_sha256: nextCheckSha,
      };
      writeFileSync(thirdsRepPath, rigJsonText({ ...repObj, binding_sha256: sha(Buffer.from(rigJsonText(repObj))) }));
      return nextModelSha;
    };
    try {
      plantModelDuration(entry => { delete entry.duration; });
      missingModelVerify = verifyBound(thirdsOut, requestAct12);
      plantModelDuration(entry => { entry.duration = null; });
      nonNumberModelVerify = verifyBound(thirdsOut, requestAct12);
      plantModelDuration(entry => { entry.duration = -1; });
      negativeModelVerify = verifyBound(thirdsOut, requestAct12);
    } finally {
      writeFileSync(thirdsModelPath, origModelBytes);
      writeFileSync(thirdsCheckPath, origCheckBytes);
      writeFileSync(thirdsInvPath, origInvBytes);
      writeFileSync(thirdsRepPath, origRepBytes);
    }
    modelDurationRestored = verifyBound(thirdsOut, requestAct12);
    try {
      const missingSha = plantModelDuration(entry => { delete entry.duration; });
      try {
        writeComposeSeams(
          thirdsOut,
          { spec: COMPOSE_SEAMS_REQUEST, animation: 'act', fps: 12 },
          { figures: { build: { model_sha256: missingSha } }, motionSeam: { pairs: [] } },
          () => ({ minX: 0, minY: 0, maxX: 48, maxY: 48, scale: 1, width: 48, height: 48 }),
        );
      } catch (err) {
        if (err instanceof PartsError && err.problems[0] !== undefined) {
          missingModelWriteCode = err.problems[0].code;
          missingModelWriteDetail = err.problems[0].detail;
        }
      }
    } finally {
      writeFileSync(thirdsModelPath, origModelBytes);
      writeFileSync(thirdsCheckPath, origCheckBytes);
    }
  }
  saySeamCase(
    'SC1713D_MISSING_OR_INVALID_MODEL_DURATION_IS_REFUSED_BY_NAME',
    missingModelVerify.status === 1 && missingModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
      missingModelVerify.out.includes('animation "act" duration is missing; a finite nonnegative number is required') &&
      missingModelWriteCode === 'COMPOSE_MOTION_SEAMS_BUILD' &&
      missingModelWriteDetail === 'animation "act" duration is missing; a finite nonnegative number is required' &&
      nonNumberModelVerify.status === 1 && nonNumberModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
      nonNumberModelVerify.out.includes('animation "act" duration is null; a finite nonnegative number is required') &&
      negativeModelVerify.status === 1 && negativeModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
      negativeModelVerify.out.includes('animation "act" duration is -1; a finite nonnegative number is required') &&
      modelDurationRestored.status === 0,
    `missing verify exit=${missingModelVerify.status}; write code=${missingModelWriteCode}; null verify exit=${nonNumberModelVerify.status}; negative verify exit=${negativeModelVerify.status}; restored exit=${modelDurationRestored.status}`,
    'issue #1713: both producer and verifier read animations[<name>].duration from skeleton.model.json directly and refuse missing or invalid durations with COMPOSE_MOTION_SEAMS_BUILD instead of falling back to 0',
    { label: 'missing model duration verifier', run: missingModelVerify },
    { label: 'null model duration verifier', run: nonNumberModelVerify },
    { label: 'negative model duration verifier', run: negativeModelVerify },
    { label: 'restored model duration verifier', run: modelDurationRestored },
  );

  const partsPkg1705 = readPackageIdentity(join(ROOT, 'package.json'));
  const holdComposeRunPath = join(holdOut, COMPOSE_RUN_FILE);
  const holdSceneReportPath = join(holdOut, SCENE_REPORT_FILE);
  let origBoundRunHasVersion = false;
  let legacyOmittedHadNoField = false;
  let legacyVerifyRun = { status: -1, out: '' };
  let legacyRunRecordExcludesComposeRun = false;
  let plantedTamperedSceneVerify = { status: -1, out: '' };
  let plantedNonRecordIncluded = false;
  let restoredBoundVerify = { status: -1, out: '' };
  let boundRunBytesRestored = false;
  if (existsSync(holdComposeRunPath) && existsSync(holdSceneReportPath)) {
    const origRunBytes = readFileSync(holdComposeRunPath);
    const origSceneBytes = readFileSync(holdSceneReportPath);
    const origRunObj = JSON.parse(origRunBytes.toString('utf8')) as Record<string, unknown>;
    origBoundRunHasVersion = origRunObj.spec === COMPOSE_RUN_SPEC &&
      origRunObj.parts_version === partsPkg1705.version &&
      Object.keys(origRunObj).join(',') === 'spec,parts_version,scene,characters,plate,plates,output_profile';
    const legacyRunObj = Object.fromEntries(Object.entries(origRunObj).filter(([k]) => k !== 'parts_version'));
    legacyOmittedHadNoField = !Object.hasOwn(legacyRunObj, 'parts_version') &&
      Object.keys(legacyRunObj).join(',') === 'spec,scene,characters,plate,plates,output_profile';
    const plantedNonRecordPath = join(holdOut, 'compose_run.json');
    try {
      const legacyText = rigJsonText(legacyRunObj);
      writeFileSync(holdComposeRunPath, legacyText);
      legacyVerifyRun = verifyBound(holdOut, requestAct12);
      const builtRecord = buildRunRecord({
        command: 'check',
        pkg: partsPkg1705,
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:01.000Z',
        outDir: holdOut,
        outputs: readdirSync(holdOut),
        argv: ['check', '--rig', 'rig', '--out', '.'],
      });
      const recordedPaths = builtRecord.outputs.map(o => o.path);
      legacyRunRecordExcludesComposeRun =
        isRunRecordFile(COMPOSE_RUN_FILE) &&
        isRunRecordFile(`nested/${COMPOSE_RUN_FILE}`) &&
        recordedPaths.includes(SCENE_REPORT_FILE) &&
        recordedPaths.includes('check/check.json') &&
        !recordedPaths.includes(COMPOSE_RUN_FILE) &&
        !recordedPaths.some(isRunRecordFile);

      // Planted red 1: on the same legacy compose-run.json directory, tampering with bound scene.json refuses.
      writeFileSync(holdSceneReportPath, Buffer.concat([origSceneBytes, Buffer.from(' ')]));
      plantedTamperedSceneVerify = verifyBound(holdOut, requestAct12);
      writeFileSync(holdSceneReportPath, origSceneBytes);

      // Planted red 2: non-record filenames (and an underscore-spelled copy of the legacy record) are not filtered out.
      writeFileSync(plantedNonRecordPath, legacyText);
      const plantedBuiltRecord = buildRunRecord({
        command: 'check',
        pkg: partsPkg1705,
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:01.000Z',
        outDir: holdOut,
        outputs: readdirSync(holdOut),
        argv: ['check', '--rig', 'rig', '--out', '.'],
      });
      plantedNonRecordIncluded =
        [SCENE_REPORT_FILE, REFUSAL_FILE, 'motion-seams/report.json', 'compose-run.json.bak', 'compose_run.json'].every(p => !isRunRecordFile(p)) &&
        plantedBuiltRecord.outputs.some(o => o.path === 'compose_run.json');
    } finally {
      rmSync(plantedNonRecordPath, { force: true });
      writeFileSync(holdSceneReportPath, origSceneBytes);
      writeFileSync(holdComposeRunPath, origRunBytes);
    }
    restoredBoundVerify = verifyBound(holdOut, requestAct12);
    boundRunBytesRestored = readFileSync(holdComposeRunPath).equals(origRunBytes);
  }
  saySeamCase(
    'SC1705B_VERIFY_MOTION_SEAMS_AND_RUN_RECORD_FILTER_ACCEPT_LEGACY_COMPOSE_RUN_WITHOUT_PARTS_VERSION',
    origBoundRunHasVersion && legacyOmittedHadNoField &&
      legacyVerifyRun.status === 0 && legacyVerifyRun.out === holdRestored.out &&
      legacyVerifyRun.out.includes('bound motion seams: PASS — COMPLETE, 13 verified frame(s);') &&
      legacyRunRecordExcludesComposeRun &&
      plantedTamperedSceneVerify.status === 1 && plantedTamperedSceneVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
      plantedTamperedSceneVerify.out.includes('the packed build, scene and check bytes must match the report') &&
      plantedNonRecordIncluded && restoredBoundVerify.status === 0 && boundRunBytesRestored,
    `orig versioned=${origBoundRunHasVersion}; legacy omitted exit=${legacyVerifyRun.status}; run-record filter=${legacyRunRecordExcludesComposeRun}; planted scene tamper exit=${plantedTamperedSceneVerify.status}; planted non-record caught=${plantedNonRecordIncluded}; restored exit=${restoredBoundVerify.status}`,
    'issue #1705: compose --verify-motion-seams and isRunRecordFile accept a compose output directory whose compose-run.json lacks parts_version, while still refusing a tampered scene.json and keeping non-record filenames in outputs',
    { label: 'legacy compose-run verifier', run: legacyVerifyRun },
    { label: 'planted tampered scene verifier', run: plantedTamperedSceneVerify },
    { label: 'restored compose-run verifier', run: restoredBoundVerify },
  );

  // (I) Fix D4 control: PHYSICS_CONTRIBUTES residuals at scale !== 1 normalize to the character's source rig units.
  const physCharDir = writeManifestBuild(join(dir1679, 'phys-char'));
  const physRigPath = join(physCharDir, 'rig', 'rig.json');
  const physRigRaw = JSON.parse(readFileSync(physRigPath, 'utf8')) as Record<string, unknown>;
  physRigRaw.constraints = [
    { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 1, strength: 40, damping: 0.85, wind: 0, gravity: 0, mass: 1, mix: 1 },
  ];
  writeFileSync(physRigPath, rigJsonText(physRigRaw));

  const physScale1Scene = join(dir1679, 'phys-s1.json');
  writeFileSync(physScale1Scene, sceneText({
    canvas: { width: 80, height: 60 },
    characters: [{ id: 'phys', build: 'phys-char', offset: [10, 6], scale: 1 }],
    order: ['phys'],
  }));
  const physScale1Out = join(dir1679, 'phys-s1-out');
  const physScale1Run = runCli(['compose', '--scene', physScale1Scene, '--out', physScale1Out, '--no-extremes']);
  const physScale1Fig = readJsonFile(join(physScale1Out, 'check', 'check.json'));

  const physScaleHalfScene = join(dir1679, 'phys-s05.json');
  writeFileSync(physScaleHalfScene, sceneText({
    canvas: { width: 80, height: 60 },
    characters: [{ id: 'phys', build: 'phys-char', offset: [10, 6], scale: 0.5 }],
    order: ['phys'],
  }));
  const physScaleHalfOut = join(dir1679, 'phys-s05-out');
  const physScaleHalfRun = runCli(['compose', '--scene', physScaleHalfScene, '--out', physScaleHalfOut, '--no-extremes']);
  const physScaleHalfFig = readJsonFile(join(physScaleHalfOut, 'check', 'check.json'));

  type PhysRow = { max_rig_px?: number; p95_rig_px?: number; mean_rig_px?: number; max_of_diagonal?: number; moves?: boolean };
  const physRow1 = (((physScale1Fig?.characters as Record<string, Record<string, unknown>> | undefined)?.phys?.PHYSICS_CONTRIBUTES as { rows?: PhysRow[] } | undefined)?.rows?.[0]);
  const physRowHalf = (((physScaleHalfFig?.characters as Record<string, Record<string, unknown>> | undefined)?.phys?.PHYSICS_CONTRIBUTES as { rows?: PhysRow[] } | undefined)?.rows?.[0]);

  say(
    'SC1679I_SCALED_COMPOSED_PHYSICS_RESIDUAL_USES_UNSCALED_CHARACTER_RIG_UNITS',
    physScale1Run.status === 0 &&
      physScaleHalfRun.status === 0 &&
      physRow1?.moves === true &&
      physRowHalf?.moves === true &&
      typeof physRow1?.max_rig_px === 'number' &&
      physRow1.max_rig_px > 0.1 &&
      typeof physRowHalf?.max_rig_px === 'number' &&
      Math.abs(physRowHalf.max_rig_px - physRow1.max_rig_px) <= 0.005 &&
      typeof physRow1.max_of_diagonal === 'number' &&
      typeof physRowHalf.max_of_diagonal === 'number' &&
      Math.abs(physRowHalf.max_of_diagonal - physRow1.max_of_diagonal) <= 1e-3 &&
      Math.abs(physRowHalf.max_rig_px - 0.5 * physRow1.max_rig_px) > 0.04,
    `scale 1 -> max_rig_px=${String(physRow1?.max_rig_px)}, max_of_diagonal=${String(physRow1?.max_of_diagonal)}; scale 0.5 -> max_rig_px=${String(physRowHalf?.max_rig_px)}, max_of_diagonal=${String(physRowHalf?.max_of_diagonal)}`,
    'issue #1679: PHYSICS_CONTRIBUTES normalizes posed displacements by 1/scale so max_rig_px, p95_rig_px, mean_rig_px, and max_of_diagonal stay in the character source rig units rather than shrinking by scale',
  );
}
