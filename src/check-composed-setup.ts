import { basename, join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type Problem, refuseIfAny } from './errors.ts';
import { buildGateLines, rigcFailed } from './check-gate.ts';
import {
  SEAM_MEAN_BAR, SEAM_PX_BAR, SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, STILL_DURATION, isRecord,
  retainCheckRender, round3, round6, seamFails, seamFigures, seamRigPxText, skip,
} from './check-motion-frames.ts';
import { writePng } from './raster/png.ts';
import { readComposedStill } from './check-composed-frames.ts';
import type { PartsFile } from './parts.ts';
import type { FrameSet, FullInputs, StageBox, Viewport } from './check-inputs.ts';
import type { JudgementLine, ReportedLine } from './check.ts';
import type { ReadingSkip } from './check-idle.ts';
import type { MeasureCharacter } from './check-composed-reports.ts';
import type { SeamPairRow, SeamScope, SeamStateBounds } from './check-pixels.ts';

type SetupReaders = {
  BLACK_RIG: typeof import('./check-pixels.ts').BLACK_RIG;
  SEAM_DIR: typeof import('./check-pixels.ts').SEAM_DIR;
  STILL_DIR: typeof import('./check-pixels.ts').STILL_DIR;
  BLINK_ANIMATION: typeof import('./check-idle.ts').BLINK_ANIMATION;
  STILL_FPS: typeof import('./check-inputs.ts').STILL_FPS;
  EYE_TAGS: typeof import('./instruments.ts').EYE_TAGS;
} & Pick<typeof import('./check-pixels.ts'),
  'blackRig' | 'canonicalDenominator' | 'createSeamPopulation' |
  'placedFrameToRigMap' | 'placedRigToFrameMap' | 'resolvePlacedAlpha' | 'seamCanonicalViewport' |
  'seamPairText' | 'seamPicture' | 'seamReading' | 'seamUnionViewport'> &
  Pick<typeof import('./check.ts'), 'basePlacements' | 'flatComposite' | 'seamStateBounds' | 'sourceFigures' | 'sourceLine'> &
  Pick<typeof import('./check-idle.ts'), 'quoteParts' | 'tagWords'> &
  Pick<typeof import('./check-inputs.ts'), 'withoutSliders'> &
  Pick<typeof import('./check-motion.ts'), 'sameViewport'> &
  Pick<typeof import('./instruments.ts'), 'blinkTracks' | 'eyeBones' | 'partsTagged'> &
  Pick<ReturnType<typeof import('./check-judgements.ts').bindJudgements>, 'blinkLine'> &
  Pick<typeof import('./assemble.ts'), 'sourceInRig'>;

/** Measure the character's setup seam, source match and closed-eye reference. */
export function bindComposedSetup({
  BLACK_RIG, SEAM_DIR, STILL_DIR, blackRig, canonicalDenominator, createSeamPopulation, placedFrameToRigMap,
  placedRigToFrameMap, resolvePlacedAlpha, seamCanonicalViewport, seamPairText, seamPicture, seamReading,
  seamUnionViewport, basePlacements, flatComposite, seamStateBounds, sourceFigures, sourceLine, BLINK_ANIMATION,
  quoteParts, tagWords, STILL_FPS, withoutSliders, sameViewport, EYE_TAGS, blinkTracks, eyeBones, partsTagged,
  blinkLine, sourceInRig,
}: SetupReaders) {
  return (
    c: Parameters<MeasureCharacter>[0],
    ctx: Parameters<MeasureCharacter>[1],
    stage: { charStage: StageBox; origStage: StageBox; charW: number; charH: number },
    charRig: Record<string, unknown>,
    charMotion: Record<string, unknown>,
    prefParts: PartsFile,
    charInputsScaled: FullInputs | null,
    images: unknown,
    scratchDir: string,
    seg: string,
    problems: Problem[],
    lacking: string,
    blinkSkip: ReadingSkip<'BLINK_NO_HOLE'>,
  ) => {
    const { inp, out, rigc, keepStills, multiCharacter, seamPairsAsked, idle: charIdle } = ctx;
    const { charStage, origStage, charW, charH } = stage;
    const s = c.scale;
    const [ox, oy] = c.offset;
    const stillDir = join(scratchDir, 'still');
    mkdirSync(stillDir, { recursive: true });
    const eyes = partsTagged(prefParts, EYE_TAGS);
    const slotBone = new Map((Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => [String(sl.name), String(sl.bone)]));
    const shut = blinkTracks(charMotion, eyeBones(charRig, eyes.map(p => slotBone.get(p.name) ?? '')));
    const animations: Record<string, unknown> = {
      still: { duration: STILL_DURATION, loop: false, tracks: [{ bone: inp.rootBone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: STILL_DURATION, v: [0] }] }] },
    };
    if (eyes.length > 0 && shut.length > 0) {
      animations[BLINK_ANIMATION] = {
        duration: STILL_DURATION,
        loop: false,
        tracks: shut.filter((b, i) => shut.findIndex(a => JSON.stringify(a.target) === JSON.stringify(b.target)) === i).map(b => ({ ...b.target, property: 'scaley', keys: [{ t: 0, v: [b.closed] }, { t: STILL_DURATION, v: [b.closed] }] })),
      };
    }
    const stillRig = { ...withoutSliders(charRig, animations), images };
    writeFileSync(join(stillDir, 'rig.json'), JSON.stringify(stillRig));
    writeFileSync(join(stillDir, 'motion.json'), JSON.stringify({ ...charMotion, animations }));
    const sb = rigc(['build', '--rig', join(stillDir, 'rig.json'), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'build'), '--profile', 'spine']);
    if (sb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, character "${c.id}")`, sb, buildGateLines(sb.out)));
    const maxSide = Math.ceil(Math.max(1, Math.max(charStage.width, charStage.height)));
    const sr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'render')]);
    if (sr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, character "${c.id}")`, sr, sr.out.split('\n').filter(l => l.includes('FAIL'))));
    const stillSet = readComposedStill(join(stillDir, 'render'));
    if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'render'), join(out, 'setup_still_auto'));

    const states: SeamStateBounds[] = [seamStateBounds(join(stillDir, 'build'), 'base')];
    const exactSourceGrid = s === 1 && Number.isSafeInteger(ox) && Number.isSafeInteger(oy) && Number.isSafeInteger(charStage.width) && Number.isSafeInteger(charStage.height);
    let union: Viewport;
    let canonicalSet: FrameSet;
    if (exactSourceGrid) {
      union = seamUnionViewport(charStage, states);
      const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(union.width, union.height)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
      if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the source-grid setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
      canonicalSet = readComposedStill(join(stillDir, 'seam'));
      seamCanonicalViewport(charStage, canonicalSet.viewport, JSON.parse(readFileSync(join(stillDir, 'seam', 'frames.json'), 'utf8')) as unknown, union);
    } else {
      const b = states[0].bounds;
      const minX = Math.min(charStage.x, b?.minX ?? charStage.x);
      const minY = Math.min(charStage.y, b?.minY ?? charStage.y);
      const maxX = Math.max(charStage.x + charStage.width, b?.maxX ?? charStage.x + charStage.width);
      const maxY = Math.max(charStage.y + charStage.height, b?.maxY ?? charStage.y + charStage.height);
      const left = Math.floor(minX - charStage.x);
      const bottom = Math.floor(minY - charStage.y);
      const right = Math.max(left + 1, Math.ceil(maxX - charStage.x));
      const top = Math.max(bottom + 1, Math.ceil(maxY - charStage.y));
      const uw = right - left;
      const uh = top - bottom;
      union = { x: charStage.x + left, y: charStage.y + bottom, width: uw, height: uh, scale: 1, pixelWidth: uw, pixelHeight: uh };
      const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(uw, uh)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
      if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the scaled setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
      canonicalSet = readComposedStill(join(stillDir, 'seam'));
    }
    if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'seam'), join(out, STILL_DIR));

    const domain = {
      viewport: canonicalSet.viewport,
      authored: charStage,
      numerator: prefParts.scene === undefined ? 'whole-union' as const : 'authored-scene-interior' as const,
      states,
    };
    const rigSlotOrder = (Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => String(sl.name));
    const composite = flatComposite(prefParts, c.partsDir, stillSet.background, rigSlotOrder);
    const autoMap = placedRigToFrameMap(charStage, charH, stillSet.viewport, s);
    const autoSeam = seamFigures(composite, stillSet.frames[0].image, charStage, stillSet.viewport, stillSet.background, autoMap, prefParts.scene !== undefined);
    const placed = resolvePlacedAlpha(basePlacements(prefParts, rigSlotOrder), c.partsDir);
    const basePopulation = createSeamPopulation(placed, prefParts.rig_size, canonicalSet.viewport);
    const canonicalMap = placedRigToFrameMap(charStage, charH, canonicalSet.viewport, s);
    const seam = seamFigures(composite, canonicalSet.frames[0].image, charStage, canonicalSet.viewport, canonicalSet.background, canonicalMap, prefParts.scene !== undefined, undefined, exactSourceGrid, basePopulation.observe);
    const seamFrameScale = round6(s * canonicalSet.viewport.scale);
    const wholeReading = seamReading(seam, canonicalSet.viewport, s);
    const seamScope: SeamScope = {
      mode: 'source-grid/base',
      domain,
      denominator_px: exactSourceGrid ? canonicalDenominator(seam) : wholeReading.denominator_px,
      auto_frame_raw: seamReading(autoSeam, stillSet.viewport, s),
      whole: wholeReading,
      population: basePopulation.finish(),
    };
    const baseRows = basePopulation.rows(seam);
    seamScope.whole_pairs = baseRows.map(({ row: { picture: _picture, ...raw } }) => raw);
    const seamMean = round3(seam.mean);
    const charSeamFailed = seamFails(seamMean, seam.over40, seamFrameScale);
    let seamPairs: SeamPairRow[] | null = null;
    if (seamPairsAsked || charSeamFailed) {
      const pairOutDir = multiCharacter ? join(out, SEAM_DIR, seg) : join(out, SEAM_DIR);
      mkdirSync(pairOutDir, { recursive: true });
      seamPairs = baseRows.map(({ row, pixels }) => {
        const picture = multiCharacter ? `${SEAM_DIR}/${seg}/${basename(row.picture)}` : row.picture;
        const mappedRow = { ...row, picture };
        writePng(join(out, picture), seamPicture(canonicalSet.frames[0].image, mappedRow, pixels));
        return mappedRow;
      });
    }
    if (charSeamFailed) {
      const worst = seamPairs === null || seamPairs.length === 0 ? null : seamPairs[0];
      problems.unshift({
        code: 'CHECK_SEAM_WITHIN_BAR',
        object: `character "${c.id}" setup-pose render vs the flat composite of parts/ (offset [${ox}, ${oy}], scale ${s})`,
        detail:
          `mean |d| ${seamMean}/255 and ${seam.over40} frame px over ${SEAM_PX_LEVEL} (${seam.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${seamFrameScale}, ${seamRigPxText(seam.over40, seamFrameScale)} rig px (the count / s²); mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required` +
          (worst === null
            ? `; no pixel is over ${SEAM_PX_LEVEL}, so the mean alone fails and there is no pair to name`
            : `; worst of ${(seamPairs as SeamPairRow[]).length} pair(s): ${seamPairText(worst)}`),
      });
    }

    let sourceRead: ReportedLine | null = null;
    if (c.source !== null) {
      writeFileSync(join(stillDir, BLACK_RIG), JSON.stringify(blackRig(stillRig)));
      const kb = rigc(['build', '--rig', join(stillDir, BLACK_RIG), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'black_build'), '--profile', 'spine']);
      if (kb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, black-tinted, character "${c.id}")`, kb, buildGateLines(kb.out)));
      const kr = rigc(['render', '--candidate', join(stillDir, 'black_build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'black')]);
      if (kr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, black-tinted, character "${c.id}")`, kr, kr.out.split('\n').filter(l => l.includes('FAIL'))));
      const blackSet = readComposedStill(join(stillDir, 'black'));
      if (!sameViewport(stillSet.viewport, blackSet.viewport) || stillSet.background.join(',') !== blackSet.background.join(',')) {
        refuseIfAny([{ code: 'CHECK_SOURCE_GRID', object: `character "${c.id}" black-tinted setup-pose still`, detail: `is on ${JSON.stringify(blackSet.viewport)} over ${JSON.stringify(blackSet.background)}; the setup-pose still is on ${JSON.stringify(stillSet.viewport)} over ${JSON.stringify(stillSet.background)}` }]);
      }
      const srcr = sourceInRig(c.source.painting, charW, charH);
      const invMap = placedFrameToRigMap(charStage, charH, stillSet.viewport, s);
      const fig = sourceFigures(stillSet.frames[0].image, blackSet.frames[0].image, stillSet.viewport, stillSet.background, origStage, srcr, invMap);
      sourceRead = sourceLine(fig, c.source.painting, origStage, stillSet.viewport);
    }

    let blink: JudgementLine = skip(lacking);
    if (charInputsScaled !== null && charIdle !== null) {
      const scaledEyes = eyes.map(p => ({ ...p, x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s }));
      if (scaledEyes.length === 0) blink = blinkSkip(`no part comes from a See-through ${tagWords(EYE_TAGS)} layer, so there is no eye to look behind`, 'no-eye-parts');
      else if (shut.length === 0) blink = blinkSkip(`no idle "scaley" track on the bones of ${quoteParts(scaledEyes)} goes below its first key, so the idle has no blink`, 'no-blink-track');
      else {
        const br = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', BLINK_ANIMATION, '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'blink')]);
        if (br.status !== 0) refuseIfAny(rigcFailed(`render (the setup pose with the eyes shut, "${BLINK_ANIMATION}", character "${c.id}")`, br, br.out.split('\n').filter(l => l.includes('FAIL'))));
        blink = blinkLine(charInputsScaled, scaledEyes, shut, stillSet, readComposedStill(join(stillDir, 'blink')), charIdle, charStage.height, problems);
        if (blink.status === 'SKIP') blinkSkip(blink.reason, 'no-reading');
      }
    }
    return { seam, seamMean, seamFrameScale, seamScope, seamPairs, sourceRead, blink, seamViewport: canonicalSet.viewport };
  };
}
