/** TIP_OVER_ROOT unmeasured_reason and composed parity controls (CK1696). */
import { counter } from '../support.ts';
import { cpSync,  mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { assembleStage,  readRigInputs } from '../../src/build.ts';
import {  CHECK_RIG, } from '../../fixtures/checkrig.ts';
import {
  type CheckReport,
  DEFAULT_PACK_MODE,
  type RigcRunner,
  runCheck,
  type TipUnmeasuredReason,
} from '../../src/check.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import {  readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { rigJsonText } from '../../src/rig.ts';
import {
   buildRig, checkBarIs, checkBarOutcomes, checkOutcomeFaults,      readJsonFile,  runCli,   writeCheckRig,
} from '../../selftest.ts';


type CheckSay = ReturnType<typeof counter>['say'];

export function runTipUnmeasuredJudgementControls(
  dir: string,
  live1308: RigcRunner,
  underGrid: { out: string; fig: Record<string, unknown> | null; row: Record<string, unknown> | undefined },
  overGrid: { out: string; fig: Record<string, unknown> | null; row: Record<string, unknown> | undefined },
  stiffGrid: { out: string; fig: Record<string, unknown> | null; row: Record<string, unknown> | undefined },
  incompleteGridRow1308: Record<string, unknown> | undefined,
  incompleteGridReport1308: CheckReport,
  translatedRow: Record<string, unknown> | undefined,
  say: CheckSay,
): void {
  // Issue #1696: typed unmeasured_reason per tipLine site, below-travel-floor skip code when every unmeasured row is
  // below_travel_floor, no-reading on any other reason or mix, and parity through composed characters.
  {
    const dir1696 = join(dir, 'issue-1696');
    const hybridHome = join(dir1696, 'hybrid-src');
    const hybridPartsOut = join(dir1696, 'hybrid-parts');
    const hybridRigDir = join(dir1696, 'hybrid-rig');
    mkdirSync(hybridPartsOut, { recursive: true });
    mkdirSync(join(hybridRigDir, 'images'), { recursive: true });
    writeHybridFixture(hybridHome, true);
    assembleStage(
      { source: join(hybridHome, 'painting.png'), full: join(hybridHome, 'full'), head: join(hybridHome, 'head'), config: join(hybridHome, 'config.json'), seam: 'near-white', project: 'core' },
      { partsJson: join(hybridPartsOut, 'parts.json'), partsDir: join(hybridPartsOut, 'parts'), recomposite: join(hybridPartsOut, 'recomposite.png'), errorMap: join(hybridPartsOut, 'error.png') },
      () => {},
    );
    const hybridLoaded = readRigInputs(join(hybridHome, 'config.json'), hybridPartsOut);
    const hybridBuilt = buildRig(hybridLoaded.cfg, hybridLoaded.parts, hybridLoaded.images, undefined, 'direct');
    for (const [file, img] of hybridBuilt.images) writeFileSync(join(hybridRigDir, 'images', file), encodePngBytes(img));
    writeFileSync(join(hybridRigDir, 'rig.json'), rigJsonText(hybridBuilt.rig));
    writeFileSync(join(hybridRigDir, 'motion.json'), rigJsonText(hybridBuilt.motion));
    const hybridReport = runCheck(hybridRigDir, join(dir1696, 'hybrid-check-out'), live1308, hybridPartsOut,
      DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const hybridFig = hybridReport.figures as unknown as Record<string, unknown>;
    const hybridTipRows = ((hybridFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []);
    const proximalRow = hybridTipRows.find((r) => r.part === 'proximal');
    const distalRow = hybridTipRows.find((r) => r.part === 'distal');
    const bandRow = hybridTipRows.find((r) => r.part === 'joint_band');

    // Isolated single-part controls for declared_not_swinging, no_attachment and empty_half off tip-grid-under.
    const notSwingingReq = join(dir1696, 'not-swinging-req.json');
    writeFileSync(notSwingingReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['front'] }));
    const notSwingingReport = runCheck(join(dir, 'tip-grid-under'), join(dir1696, 'not-swinging-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, notSwingingReq, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const notSwingingFig = notSwingingReport.figures as unknown as Record<string, unknown>;
    const notSwingingRow = ((notSwingingFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const noAttHome = join(dir1696, 'no-attachment-rig');
    cpSync(join(dir, 'tip-grid-under'), noAttHome, { recursive: true });
    const noAttMotion = JSON.parse(readFileSync(join(noAttHome, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
    noAttMotion.animations.idle.tracks.push({ slot: 'front', property: 'attachment', keys: [{ t: 0, v: null }, { t: 1, v: null }] });
    writeFileSync(join(noAttHome, 'motion.json'), JSON.stringify(noAttMotion));
    const noAttReport = runCheck(noAttHome, join(dir1696, 'no-attachment-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const noAttFig = noAttReport.figures as unknown as Record<string, unknown>;
    const noAttRow = ((noAttFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const emptyHalfHome = join(dir1696, 'empty-half-rig');
    cpSync(join(dir, 'tip-grid-under'), emptyHalfHome, { recursive: true });
    const emptyHalfImg = readPng(join(emptyHalfHome, 'parts', 'front.png'));
    for (let y = Math.floor(emptyHalfImg.height / 2); y < emptyHalfImg.height; y++) {
      for (let x = 0; x < emptyHalfImg.width; x++) emptyHalfImg.data[(y * emptyHalfImg.width + x) * 4 + 3] = 0;
    }
    const emptyHalfBytes = encodePngBytes(emptyHalfImg);
    writeFileSync(join(emptyHalfHome, 'parts', 'front.png'), emptyHalfBytes);
    writeFileSync(join(emptyHalfHome, 'images', 'front.png'), emptyHalfBytes);
    const emptyHalfParts = readParts(join(emptyHalfHome, 'parts.json'));
    emptyHalfParts.parts.find((p) => p.name === 'front')!.opaque_px = emptyHalfImg.data.filter((v, idx) => idx % 4 === 3 && v > OPAQUE_ALPHA_ABOVE).length;
    writeFileSync(join(emptyHalfHome, 'parts.json'), serializeParts(emptyHalfParts));
    const emptyHalfReport = runCheck(emptyHalfHome, join(dir1696, 'empty-half-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const emptyHalfFig = emptyHalfReport.figures as unknown as Record<string, unknown>;
    const emptyHalfRow = ((emptyHalfFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const allSixReasons: readonly TipUnmeasuredReason[] = [
      'declared_not_swinging',
      'limb_segment',
      'hybrid_band',
      'no_attachment',
      'empty_half',
      'below_travel_floor',
    ];
    const observedRows: Array<readonly [TipUnmeasuredReason, Record<string, unknown> | undefined, string]> = [
      ['declared_not_swinging', notSwingingRow, "declared not swinging by the scene file's not_swinging, so it is not held to the bar"],
      ['limb_segment', proximalRow, 'a limb segment (config.limbs.arm), rigid on its one bone "upper": it turns at its joint and does not hang, so it is not held to the bar'],
      ['hybrid_band', bandRow, 'a hybrid joint band (config.limbs.arm): it bends between adjacent carriers, does not hang, and is not held to the tip-over-root bar'],
      ['no_attachment', noAttRow, 'its slot shows no attachment on idle frame 0'],
      ['empty_half', emptyHalfRow, 'on idle frame 0 the lower half of its box holds no art its attachment draws'],
      ['below_travel_floor', underGrid.row, "below half a rig pixel: the motion does not show on the art's own grid"],
    ];

    say(
      'CK1696_EACH_TIP_UNMEASURED_SITE_EMITS_ITS_TYPED_REASON',
      observedRows.length === allSixReasons.length &&
        observedRows.every(([want, row, prose], i) =>
          want === allSixReasons[i] &&
          row !== undefined &&
          row.unmeasured === prose &&
          row.unmeasured_reason === want &&
          Object.keys(row).at(-1) === 'unmeasured_reason') &&
        distalRow?.unmeasured_reason === 'limb_segment' &&
        stiffGrid.row?.unmeasured_reason === 'below_travel_floor' &&
        incompleteGridRow1308?.unmeasured_reason === 'below_travel_floor' &&
        !('unmeasured_reason' in (overGrid.row ?? {})) &&
        !('unmeasured_reason' in (translatedRow ?? {})),
      JSON.stringify(Object.fromEntries(observedRows.map(([k, r]) => [k, r ?? null]))),
      'issue #1696: every unmeasured TIP_OVER_ROOT row carries its site-specific typed unmeasured_reason after unmeasured without altering the prose, while measured rows omit it',
    );

    // Mixed control: below_travel_floor + limb_segment on one rig -> SKIP reason stays no-reading.
    const mixedHome = join(dir1696, 'mixed-subfloor-limb');
    cpSync(join(dir, 'tip-grid-under'), mixedHome, { recursive: true });
    const mixedParts = readParts(join(mixedHome, 'parts.json'));
    const cuffRaster = newRaster(4, 4);
    for (let y = 1; y < 3; y++) {
      for (let x = 1; x < 3; x++) cuffRaster.data.set([80, 120, 200, 255], (y * 4 + x) * 4);
    }
    const cuffBytes = encodePngBytes(cuffRaster);
    writeFileSync(join(mixedHome, 'parts', 'cuff_seg.png'), cuffBytes);
    writeFileSync(join(mixedHome, 'images', 'cuff_seg.png'), cuffBytes);
    mixedParts.parts.push({
      ...mixedParts.parts[1],
      name: 'cuff_seg',
      from: 'full:handwear-l',
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      opaque_px: 4,
      limb: { name: 'arm_l', segment: 0, of: 'cuff_seg', bone: 'arm_l0' },
    });
    writeFileSync(join(mixedHome, 'parts.json'), serializeParts(mixedParts));
    const mixedRig = JSON.parse(readFileSync(join(mixedHome, 'rig.json'), 'utf8')) as {
      bones: Array<Record<string, unknown>>;
      slots: Array<Record<string, unknown>>;
      skins: { default: Record<string, unknown> };
    };
    mixedRig.bones.push({ name: 'arm_l0', parent: 'root', x: 0, y: 0 });
    mixedRig.slots.push({ name: 'cuff_seg', bone: 'arm_l0', attachment: 'cuff_seg' });
    mixedRig.skins.default.cuff_seg = {
      cuff_seg: {
        image: 'cuff_seg.png',
        x: -CHECK_RIG.w / 2 + 2,
        y: cropToSpineY(2, CHECK_RIG.h),
        width: 4,
        height: 4,
      },
    };
    writeFileSync(join(mixedHome, 'rig.json'), JSON.stringify(mixedRig));
    const mixedReport = runCheck(mixedHome, join(dir1696, 'mixed-subfloor-limb-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const mixedFig = mixedReport.figures as unknown as Record<string, unknown>;
    const mixedTipRows = ((mixedFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []);
    const mixedSubRow = mixedTipRows.find((r) => r.part === 'front');
    const mixedLimbRow = mixedTipRows.find((r) => r.part === 'cuff_seg');
    const plantedBadSkip = checkOutcomeFaults({
      ...mixedFig,
      bar_outcomes: { ...checkBarOutcomes(mixedFig), TIP_OVER_ROOT: { status: 'SKIP', reason: 'unknown-skip' } },
    });

    say(
      'CK1696_SUB_FLOOR_ONLY_SKIPS_AS_BELOW_TRAVEL_FLOOR_AND_MIX_WITH_LIMB_SEGMENT_KEEPS_NO_READING',
      checkBarIs(underGrid.fig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkOutcomeFaults(underGrid.fig).length === 0 &&
        checkBarIs(stiffGrid.fig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        stiffGrid.row?.measured_driver === 'chest' &&
        checkOutcomeFaults(stiffGrid.fig).length === 0 &&
        checkBarIs(incompleteGridReport1308.figures as unknown as Record<string, unknown>, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkBarIs(notSwingingFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(hybridFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(noAttFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(emptyHalfFig, 'TIP_OVER_ROOT', 'no-reading') &&
        mixedSubRow?.unmeasured_reason === 'below_travel_floor' &&
        mixedLimbRow?.unmeasured_reason === 'limb_segment' &&
        checkBarIs(mixedFig, 'TIP_OVER_ROOT', 'no-reading') &&
        !checkBarIs(mixedFig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkOutcomeFaults(mixedFig).length === 0 &&
        plantedBadSkip.some((f) => f.startsWith('TIP_OVER_ROOT:')),
      JSON.stringify({
        underOutcome: checkBarOutcomes(underGrid.fig).TIP_OVER_ROOT,
        stiffOutcome: checkBarOutcomes(stiffGrid.fig).TIP_OVER_ROOT,
        stiffDriver: stiffGrid.row?.measured_driver,
        mixedOutcome: checkBarOutcomes(mixedFig).TIP_OVER_ROOT,
        mixedReasons: mixedTipRows.map((r) => [r.part, r.unmeasured_reason]),
        plantedBadSkip,
      }),
      'issue #1696: TIP_OVER_ROOT records SKIP reason below-travel-floor iff every unmeasured row is below_travel_floor (with driver chest, none, or unavailable), and keeps no-reading on any other reason or a sub-floor + limb_segment mix',
    );

    // Composed path: single-character sub-floor-only, forwarded not_swinging, and two-character sub-floor + limb_segment mix.
    const writeComposeTipBuild = (
      buildHome: string,
      kind: 'subfloor' | 'limb',
      checkFields: Record<string, unknown> = {},
    ): string => {
      const rawDir = join(buildHome, '_raw');
      writeCheckRig(rawDir, { from: ['full:topwear', 'full:handwear-r'], peak: 2 });
      const img = readPng(join(rawDir, 'parts', 'front.png'));
      for (let y = 0; y < img.height; y++) {
        for (const x of [0, 1, img.width - 2, img.width - 1]) img.data[(y * img.width + x) * 4 + 3] = 0;
      }
      const pngBytes = encodePngBytes(img);
      writeFileSync(join(rawDir, 'parts', 'front.png'), pngBytes);
      writeFileSync(join(rawDir, 'images', 'front.png'), pngBytes);
      const parts = readParts(join(rawDir, 'parts.json'));
      const frontRec = parts.parts.find((p) => p.name === 'front')!;
      frontRec.opaque_px = img.data.filter((v, idx) => idx % 4 === 3 && v > OPAQUE_ALPHA_ABOVE).length;
      const rig = JSON.parse(readFileSync(join(rawDir, 'rig.json'), 'utf8')) as {
        bones: Array<Record<string, unknown>>;
        slots: Array<{ name: string; bone: string }>;
      };
      const motion = JSON.parse(readFileSync(join(rawDir, 'motion.json'), 'utf8')) as {
        animations: { idle: { tracks: Array<Record<string, unknown>> } };
      };
      // Move the root breath key onto a dedicated `chest` carrier so `compose` accepts the character animation
      // (`SCENE_ROOT_SHARED` refuses character keys on `root`).
      rig.bones.push({ name: 'chest', parent: 'root', x: 0, y: 0 });
      rig.slots.find((s) => s.name === 'back')!.bone = 'chest';
      motion.animations.idle.tracks = [
        { bone: 'chest', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: 1, v: [0] }] },
      ];
      if (kind === 'subfloor') {
        rig.bones.push({ name: 'swing', parent: 'chest', x: 0, y: 0 });
        rig.slots.find((s) => s.name === 'front')!.bone = 'swing';
        motion.animations.idle.tracks.push(
          { bone: 'swing', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [0.49] }, { t: 1, v: [0] }] },
          { bone: 'swing', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] },
        );
      } else {
        rig.bones.push({ name: 'arm_r0', parent: 'chest', x: 0, y: 0 });
        rig.slots.find((s) => s.name === 'front')!.bone = 'arm_r0';
        frontRec.limb = { name: 'arm_r', segment: 0, of: 'front', bone: 'arm_r0' };
      }
      mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
      mkdirSync(join(buildHome, 'parts'), { recursive: true });
      mkdirSync(join(buildHome, 'check'), { recursive: true });
      cpSync(join(rawDir, 'images'), join(buildHome, 'rig', 'images'), { recursive: true });
      cpSync(join(rawDir, 'parts'), join(buildHome, 'parts'), { recursive: true });
      writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(rig));
      writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(motion));
      writeFileSync(join(buildHome, 'parts.json'), serializeParts(parts));
      writeFileSync(join(buildHome, 'check', 'check.json'), `${JSON.stringify({ gate_spine_html_green: true, ...checkFields, PASS: true }, null, 1)}\n`);
      rmSync(rawDir, { recursive: true, force: true });
      return buildHome;
    };

    writeComposeTipBuild(join(dir1696, 'char-subfloor'), 'subfloor');
    writeComposeTipBuild(join(dir1696, 'char-forwarded'), 'subfloor', {
      TIP_OVER_ROOT: {
        status: 'SKIP',
        reason: 'none of "front" could be measured: front: declared not swinging by the scene file\'s not_swinging, so it is not held to the bar',
        declared_not_swinging: ['front'],
      },
    });
    writeComposeTipBuild(join(dir1696, 'char-limb'), 'limb');

    const oneSubScene = join(dir1696, 'scene-subfloor.json');
    writeFileSync(oneSubScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w, height: CHECK_RIG.h },
      characters: [{ id: 'hero', build: 'char-subfloor', offset: [0, 0] }],
      order: ['hero'],
    }, null, 2)}\n`);
    const oneSubOut = join(dir1696, 'scene-subfloor-out');
    const oneSubRun = runCli(['compose', '--scene', oneSubScene, '--out', oneSubOut, '--no-extremes']);
    const oneSubFig = readJsonFile(join(oneSubOut, 'check', 'check.json'));
    const oneSubHero = (oneSubFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
    const oneSubHeroRow = ((oneSubHero?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];
    const oneSubHeroOutcome = (oneSubHero?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

    const fwdScene = join(dir1696, 'scene-forwarded.json');
    writeFileSync(fwdScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w, height: CHECK_RIG.h },
      characters: [{ id: 'hero', build: 'char-forwarded', offset: [0, 0] }],
      order: ['hero'],
    }, null, 2)}\n`);
    const fwdOut = join(dir1696, 'scene-forwarded-out');
    const fwdRun = runCli(['compose', '--scene', fwdScene, '--out', fwdOut, '--no-extremes']);
    const fwdFig = readJsonFile(join(fwdOut, 'check', 'check.json'));
    const fwdHero = (fwdFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
    const fwdHeroRow = ((fwdHero?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];
    const fwdHeroOutcome = (fwdHero?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

    const twoMixScene = join(dir1696, 'scene-two-mix.json');
    writeFileSync(twoMixScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w * 2 + 16, height: CHECK_RIG.h },
      characters: [
        { id: 'alpha', build: 'char-subfloor', offset: [0, 0] },
        { id: 'beta', build: 'char-limb', offset: [CHECK_RIG.w + 16, 0] },
      ],
      order: ['alpha', 'beta'],
    }, null, 2)}\n`);
    const twoMixOut = join(dir1696, 'scene-two-mix-out');
    const twoMixRun = runCli(['compose', '--scene', twoMixScene, '--out', twoMixOut, '--no-extremes']);
    const twoMixFig = readJsonFile(join(twoMixOut, 'check', 'check.json'));
    const twoMixChars = (twoMixFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
    const alphaOut = (twoMixChars?.alpha?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;
    const betaOut = (twoMixChars?.beta?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;
    const betaRow = ((twoMixChars?.beta?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];

    say(
      'CK1696_COMPOSED_CHARACTER_TIP_OVER_ROOT_CARRIES_UNMEASURED_REASON_AND_BELOW_TRAVEL_FLOOR_SKIP',
      oneSubRun.status === 0 &&
        oneSubFig?.PASS === true &&
        checkBarIs(oneSubFig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        oneSubHeroOutcome?.status === 'SKIP' &&
        oneSubHeroOutcome.reason === 'below-travel-floor' &&
        oneSubHeroRow?.part === 'hero:front' &&
        oneSubHeroRow.measured_driver === 'hero:chest' &&
        oneSubHeroRow.unmeasured_reason === 'below_travel_floor' &&
        fwdRun.status === 0 &&
        fwdFig?.PASS === true &&
        checkBarIs(fwdFig, 'TIP_OVER_ROOT', 'no-reading') &&
        fwdHeroOutcome?.status === 'SKIP' &&
        fwdHeroOutcome.reason === 'no-reading' &&
        fwdHeroRow?.unmeasured_reason === 'declared_not_swinging' &&
        fwdHeroRow.forwarded_from_build === 'char-forwarded' &&
        twoMixRun.status === 0 &&
        twoMixFig?.PASS === true &&
        alphaOut?.status === 'SKIP' &&
        alphaOut.reason === 'below-travel-floor' &&
        betaOut?.status === 'SKIP' &&
        betaOut.reason === 'no-reading' &&
        betaRow?.unmeasured_reason === 'limb_segment' &&
        checkBarIs(twoMixFig, 'TIP_OVER_ROOT', 'no-reading'),
      JSON.stringify({
        oneSub: { exit: oneSubRun.status, top: checkBarOutcomes(oneSubFig).TIP_OVER_ROOT, char: oneSubHeroOutcome, row: oneSubHeroRow },
        forwarded: { exit: fwdRun.status, top: checkBarOutcomes(fwdFig).TIP_OVER_ROOT, char: fwdHeroOutcome, row: fwdHeroRow },
        twoMix: { exit: twoMixRun.status, top: checkBarOutcomes(twoMixFig).TIP_OVER_ROOT, alpha: alphaOut, beta: betaOut, betaReason: betaRow?.unmeasured_reason },
      }),
      'issue #1696: compose check records unmeasured_reason on character and top-level TIP_OVER_ROOT rows, emits below-travel-floor when a composed scene has only below_travel_floor rows, and keeps no-reading for forwarded not_swinging or a multi-character mix',
    );
  }

}
