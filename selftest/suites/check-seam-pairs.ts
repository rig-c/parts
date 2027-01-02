/** Check seam-pair, alignment, scale, and cut-copy controls (CK04, CK97–CK106, CK157, CK1064). */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRowSchemaFaults } from '../../tools/check_row_scope.ts';
import { join } from 'node:path';
import { CHECK_PARTS, checkPartRaster, shiftRight } from '../../fixtures/checkrig.ts';
import {
  barsNotMet,
  flatComposite,
  frameToRigMap,
  readFrameSet,
  rigToFrameMap,
  SEAM_BOX,
  SEAM_DIR,
  SEAM_MARK,
  SEAM_MEAN_BAR,
  SEAM_NO_ART,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
  type SeamFigures,
  seamFigures,
  seamPairRows,
  seamPairText,
  seamRigPx,
  seamRigPxText,
  STILL_DIR,
} from '../../src/check.ts';
import { type RecompositeRecord, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import {
  failLine,
  onlyFailedCheckBar,
  readJsonFile,
  runCli,
  seamDocBullet,
  seamDocFaults,
  seamExampleFaults,
  writeCheckRig,
} from '../../selftest.ts';

type CheckSay = (name: string, pass: boolean, detail: string, why: string) => void;
type CheckCliResult = ReturnType<typeof runCli>;
type CheckJson = ReturnType<typeof readJsonFile>;

export function runCheckSeamPairControls(
  dir: string,
  rig: string,
  out: string,
  ok: CheckCliResult,
  fig: CheckJson,
  say: CheckSay,
): { guideFaults: string[]; staleGuideFaults: string[] } {
    const seamRig = join(dir, 'seam');
    writeCheckRig(seamRig);
    writeFileSync(join(seamRig, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(shiftRight(checkPartRaster(CHECK_PARTS[0]), 3)));
    const seam = runCli(['check', '--rig', seamRig, '--out', join(dir, 'seam-out')]);
    const sf = readJsonFile(join(dir, 'seam-out', 'check.json'));
    const sl = failLine(seam.out, 'CHECK_SEAM_WITHIN_BAR');
    say(
      'CK04_A_PART_SHIFTED_THREE_PIXELS_FAILS_THE_SEAM_WITH_THE_NUMBERS',
      seam.status === 1 && onlyFailedCheckBar(sf, 'seam') && sl !== null && sf !== null && sl.includes(`mean |d| ${String(sf.seam_mean)}/255`) && sl.includes(`${String(sf.seam_px_over_40)} frame px over`) && typeof sf.seam_frame_scale === 'number' && sl.includes(`${seamRigPxText(sf.seam_px_over_40 as number, sf.seam_frame_scale)} rig px`) && sf.loop_max_diff === 0 && sf.gate_spine_html_green === true,
      `exit ${seam.status}; ${sl?.trim() ?? 'no CHECK_SEAM_WITHIN_BAR line'}`,
      'parts/ is what the seam composites and images/ is what rigc draws; a part moved 3 px in one and not the other is the drift an assembler bug produces, and the gate passes it',
    );

    // CK157 — issue #242: on a scene the painting's border rows and columns are not seams. The fixture's back part
    // runs the canvas's full height (rows 0..79). Planted in parts/ only (the copy the seam composites, not the one
    // rigc draws): red over the part's top row, columns 5..24 — on the painting's border — and over row 40, columns
    // 10..19 — inside. Without a scene block both are counted; with one, the frame pixels whose composite sample
    // reaches row 0 or 79 or column 0 or 47 are left out, and the line says how many and how many of them were over
    // 40. By definition the two runs' over-40 counts differ by exactly the left-out ones, and the inside plant stays.
    const borderRec: RecompositeRecord = { mean_abs: 0, within_limit: 8, within_share: 1, error_limit: 40, error_px: 0, covered_alpha: 128, uncovered_error_px: 0, hole_count: 0, holes_listed: 5, holes: [] };
    const borderRun = (scene: boolean): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const d = join(dir, scene ? 'border-scene' : 'border-plain');
      writeCheckRig(d, { recomposite: borderRec });
      const back = checkPartRaster(CHECK_PARTS[0]);
      for (let x = 5; x < 25; x++) back.data.set([255, 0, 0, 255], x * 4);
      for (let x = 10; x < 20; x++) back.data.set([255, 0, 0, 255], (40 * back.width + x) * 4);
      writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(back));
      if (scene) writeFileSync(join(d, 'parts.json'), serializeParts({ ...readParts(join(d, 'parts.json')), scene: { figure_alpha_above: 8, figure_px: 1, figure_mask: 'figure_rig.png' } }));
      const r = runCli(['check', '--rig', d, '--out', join(d, 'out')]);
      return { ...r, fig: readJsonFile(join(d, 'out', 'check.json')) };
    };
    const bPlain = borderRun(false);
    const bScene = borderRun(true);
    const bLeft = bScene.fig?.seam_border as { frame_px_left_out?: number; px_over_40_left_out?: number } | undefined;
    const bLine = bScene.out.split('\n').find((l) => l.trim().startsWith('seam (config.scene: ')) ?? '';
    say(
      'CK157_ON_A_SCENE_THE_PAINTINGS_BORDER_IS_NOT_A_SEAM_AND_THE_LINE_SAYS_HOW_MANY_WERE_LEFT_OUT',
      bPlain.fig !== null &&
        !('seam_border' in bPlain.fig) &&
        typeof bPlain.fig.seam_px_over_40 === 'number' &&
        bLeft !== undefined &&
        typeof bLeft.frame_px_left_out === 'number' &&
        typeof bLeft.px_over_40_left_out === 'number' &&
        bLeft.px_over_40_left_out > 0 &&
        typeof bScene.fig?.seam_px_over_40 === 'number' &&
        (bScene.fig.seam_px_over_40 as number) > 0 &&
        (bScene.fig.seam_px_over_40 as number) + bLeft.px_over_40_left_out === bPlain.fig.seam_px_over_40 &&
        bLine.includes(`(config.scene: ${bLeft.frame_px_left_out} frame px on the painting's border rows and columns left out, ${bLeft.px_over_40_left_out} of them over 40)`) &&
        !bPlain.out.includes('config.scene'),
      `without a scene: ${String(bPlain.fig?.seam_px_over_40)} px over 40, mean ${String(bPlain.fig?.seam_mean)}; with one: ${String(bScene.fig?.seam_px_over_40)} px over 40, mean ${String(bScene.fig?.seam_mean)}, left out ${JSON.stringify(bLeft ?? null)}; "${bLine.trim()}"`,
      "issue #242: a scene's figure is cut by the painting's frame, so a part reaching the border meets no part there — the consumer's seam bar tripped on 35 px at the last rows (read as 50.7 rig px) and was cleared by hand; the border is left out, said and counted, and a seam inside the painting is still a seam",
    );

    // Issue #202: the failing seam says where — every pair, its counts, its boxes and its picture, read back off the files.
    const rows = Array.isArray(sf?.seam_pairs) ? (sf?.seam_pairs as Array<Record<string, unknown>>) : [];
    const rowOf = (r: Record<string, unknown>): { parts: [string, string]; px_over_40: number; px_over_80: number; frame_box: [number, number, number, number]; rig_box: [number, number, number, number]; picture: string } =>
      r as unknown as { parts: [string, string]; px_over_40: number; px_over_80: number; frame_box: [number, number, number, number]; rig_box: [number, number, number, number]; picture: string };
    const pictureCheck = rows.map((r) => {
      const row = rowOf(r);
      const file = join(dir, 'seam-out', row.picture);
      if (!existsSync(file)) return `${row.picture} MISSING`;
      const img = readPng(file);
      let marked = 0;
      let outside = 0;
      let boxed = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const o = (y * img.width + x) * 4;
          const rgb = [img.data[o], img.data[o + 1], img.data[o + 2]];
          if (rgb.every((c, i) => c === SEAM_MARK[i])) {
            marked++;
            if (x < row.frame_box[0] || x > row.frame_box[2] || y < row.frame_box[1] || y > row.frame_box[3]) outside++;
          }
          if (rgb.every((c, i) => c === SEAM_BOX[i])) boxed++;
        }
      }
      return marked === row.px_over_40 && outside === 0 && boxed > 0 ? 'ok' : `${row.picture}: ${marked} marked of ${row.px_over_40}, ${outside} outside its box, ${boxed} box px`;
    });
    const sum = rows.reduce((t, r) => t + rowOf(r).px_over_40, 0);
    const worstFirst = rows.every((r, i) => i === 0 || rowOf(rows[i - 1]).px_over_40 >= rowOf(r).px_over_40);
    const named = new Set([...CHECK_PARTS.map((p) => p.name), SEAM_NO_ART]);
    const pairLines = seam.out.split('\n').filter((l) => l.startsWith('  seam pair '));
    say(
      'CK97_A_FAILING_SEAM_NAMES_EVERY_PAIR_WORST_FIRST_WITH_ITS_FRAME_BOXES_AND_A_PICTURE_OF_THE_PIXELS_IT_COUNTED',
      sf !== null &&
        rows.length > 0 &&
        sum === sf.seam_px_over_40 &&
        worstFirst &&
        rows.every((r) => rowOf(r).parts.every((n) => named.has(n)) && rowOf(r).picture.startsWith(`${SEAM_DIR}/`)) &&
        rows.some((r) => rowOf(r).parts.includes(CHECK_PARTS[0].name)) &&
        pictureCheck.every((c) => c === 'ok') &&
        sl !== null &&
        sl.includes(seamPairText(rowOf(rows[0]) as Parameters<typeof seamPairText>[0])) &&
        pairLines.length === rows.length &&
        pairLines.every((l, i) => l === `  seam pair ${i + 1} of ${rows.length}: ${seamPairText(rowOf(rows[i]) as Parameters<typeof seamPairText>[0])}`),
      `${rows.length} row(s), ${sum} px against seam_px_over_40 ${String(sf?.seam_px_over_40)}; worst first ${worstFirst}; pictures ${pictureCheck.join(', ') || 'none'}; ${pairLines.length} seam pair line(s): ${pairLines[0]?.trim() ?? 'none'}`,
      "CK04's planted seam (the back part moved 3 px in parts/ only): a count with no part, no place and no picture left the author nothing to act on (issue #202). Every counted pixel belongs to exactly one row, so the rows sum to the bar's count; the moved part is named; each picture paints exactly its row's pixels, inside its row's box, over the frame the bar read; the FAIL line quotes the worst row and the console prints every row in check.json's order",
    );

    // A passing rig: no key, no directory, no line — and --seam-pairs adds the key and nothing else to check.json.
    const asked = runCli(['check', '--rig', rig, '--out', join(dir, 'out-pairs'), '--seam-pairs']);
    const askedFig = readJsonFile(join(dir, 'out-pairs', 'check.json'));
    const plainBytes = existsSync(join(out, 'check.json')) ? readFileSync(join(out, 'check.json'), 'utf8') : '';
    const { seam_pairs: askedRows, ...askedRest } = askedFig ?? {};
    const twice = runCli(['check', '--rig', rig, '--out', join(dir, 'out-twice'), '--seam-pairs', '--seam-pairs']);
    say(
      'CK98_A_PASSING_SEAM_WRITES_WHAT_IT_ALWAYS_WROTE_AND_SEAM_PAIRS_ON_REQUEST_ADDS_ONLY_ITS_KEY',
      ok.status === 0 &&
        fig !== null &&
        !('seam_pairs' in fig) &&
        !existsSync(join(out, SEAM_DIR)) &&
        !ok.out.includes('seam pair ') &&
        asked.status === 0 &&
        Array.isArray(askedRows) &&
        (askedRows as Array<{ px_over_40: number }>).reduce((t, r) => t + r.px_over_40, 0) === fig.seam_px_over_40 &&
        `${JSON.stringify(askedRest, null, 1)}\n` === plainBytes &&
        existsSync(join(dir, 'out-pairs', SEAM_DIR)) &&
        twice.status === 2 &&
        twice.out.includes('--seam-pairs is given twice'),
      `plain run: exit ${ok.status}, seam_pairs ${fig !== null && 'seam_pairs' in fig ? 'WRITTEN' : 'absent'}, ${SEAM_DIR}/ ${existsSync(join(out, SEAM_DIR)) ? 'WRITTEN' : 'absent'}; --seam-pairs: exit ${asked.status}, ${Array.isArray(askedRows) ? `${(askedRows as unknown[]).length} row(s)` : 'no seam_pairs'}, the rest ${`${JSON.stringify(askedRest, null, 1)}\n` === plainBytes ? 'byte-identical to the plain run' : 'DIFFERS'}; given twice: exit ${twice.status}`,
      'the positive control of CK97 and the byte contract: a seam that passes writes the keys and files it wrote before issue #202 (CK01 holds the key list, CK02 the bytes), and the request is the only door to the rows on a pass — it adds the key and the directory and moves no other byte; a doubled switch is a usage error, not a silent second meaning',
    );

    // The cut reading by hand: a 6x2 rig, identity map. "b" (full:x) holds columns 0-3, (100, 0, 0); its piece "p" (full:x)
    // columns 2-5, (100, 0, 0) in column 2 and (200, 0, 0) in columns 3-5; "o" (full:y) column 5, drawn last.
    // Counted frame pixels and the 2x2 rig pixels each samples (floor(u)..+1, floor(v)..+1, inside the rig):
    //   (0,0): cols 0-1 rows 0-1 -> b only               -> ["b", "(no art)"]
    //   (2,0): cols 2-3 rows 0-1 -> b, p; col 3 differs -> ["b", "p"], a differing copy, |d| 90 (over 80)
    //   (1,1): cols 1-2 row 1    -> b, p; col 2 agrees  -> ["b", "p"], no differing copy
    //   (5,0): col 5 rows 0-1    -> p, o                 -> ["p", "o"] (two layers: no cut)
    //   (4,1): cols 4-5 row 1    -> p, o                 -> ["p", "o"]
    // So: ["b","p"] 2 px (1 over 80), frame box 1..2 x 0..1, rig box 1..3 x 0..1, cut full:x with 1 differing;
    // ["p","o"] 2 px, frame 4..5 x 0..1, rig 4..5 x 0..1; ["b","(no art)"] 1 px, frame 0,0, rig 0..1 x 0..1.
    // The tie at 2 px goes to the pair whose upper part is drawn first ("p" before "o").
    const block = (w: number, cols: Array<[number, number, number]>): Raster => {
      const r = newRaster(w, 2);
      for (let y = 0; y < 2; y++) for (let x = 0; x < w; x++) r.data.set([...cols[x], 255], (y * w + x) * 4);
      return r;
    };
    const redOf = (v: number): [number, number, number] => [v, 0, 0];
    const cutParts = (pieceCol3: number) => [
      { name: 'b', from: 'full:x', x: 0, y: 0, image: block(4, [redOf(100), redOf(100), redOf(100), redOf(100)]) },
      { name: 'p', from: 'full:x', x: 2, y: 0, image: block(4, [redOf(100), redOf(pieceCol3), redOf(200), redOf(200)]) },
      { name: 'o', from: 'full:y', x: 5, y: 0, image: block(1, [redOf(50)]) },
    ];
    const counted = [[0, 0], [2, 0], [1, 1], [5, 0], [4, 1]].map(([x, y]) => y * 6 + x).sort((a, b) => a - b);
    const diffs = counted.map((p) => (p === 2 ? 90 : 50));
    const fixtureSeam: SeamFigures = { mean: 0, over40: 5, over80: 1, border: null, counted, countedDiff: diffs, map: { sx: 1, sy: 1, tx: 0, ty: 0 } };
    const vp6 = { x: 0, y: 0, width: 6, height: 2, scale: 1, pixelWidth: 6, pixelHeight: 2 };
    const got = seamPairRows(fixtureSeam, cutParts(200), [6, 2], vp6).map((x) => x.row);
    const agreeing = seamPairRows(fixtureSeam, cutParts(100), [6, 2], vp6).map((x) => x.row);
    const wantRows = [
      { row_scope: 'pair', row_kind: 'evidence', row_subjects: ['b', 'p'], parts: ['b', 'p'], px_over_40: 2, px_over_80: 1, frame_box: [1, 0, 2, 1], rig_box: [1, 0, 3, 1], cut: { from: 'full:x', differing_copies_px: 1 }, picture: `${SEAM_DIR}/01_b_p.png` },
      { row_scope: 'pair', row_kind: 'evidence', row_subjects: ['p', 'o'], parts: ['p', 'o'], px_over_40: 2, px_over_80: 0, frame_box: [4, 0, 5, 1], rig_box: [4, 0, 5, 1], picture: `${SEAM_DIR}/02_p_o.png` },
      { row_scope: 'part', row_kind: 'evidence', row_subjects: ['b'], parts: ['b', SEAM_NO_ART], px_over_40: 1, px_over_80: 0, frame_box: [0, 0, 0, 0], rig_box: [0, 0, 1, 1], picture: `${SEAM_DIR}/03_b_no-art.png` },
    ];
    const noArtRows = seamPairRows(fixtureSeam, [], [6, 2], vp6).map(x => x.row);
    const noArtExpected = [{ row_scope: 'rig', row_kind: 'evidence', row_subjects: [], parts: [SEAM_NO_ART, SEAM_NO_ART], px_over_40: 5, px_over_80: 1, frame_box: [0, 0, 5, 1], rig_box: [0, 0, 5, 1], picture: `${SEAM_DIR}/01_no-art_no-art.png` }];
    const noArtDocument = { seam_pairs: noArtRows, seam_scope: { whole_pairs: noArtRows } };
    const noArtMutant = { seam_pairs: noArtRows.map(row => ({ ...row, row_scope: 'part' })) };
    say('CK1064_NO_REFERENCE_ART_SEAM_ROWS_HAVE_RIG_SCOPE_AND_THE_PART_SCOPE_MUTANT_IS_REFUSED',
      JSON.stringify(noArtRows) === JSON.stringify(noArtExpected) && checkRowSchemaFaults(noArtDocument).length === 0 && checkRowSchemaFaults(noArtMutant).some(f => f.includes('invalid row_subjects')),
      'five counted samples, zero reference contributors: rig/evidence/[]; pair and singleton controls remain beside it; part/[] mutant refused',
      'the no-art branch is reachable on drift and posed residuals; a counted seam pixel need not have any reference part to name');
    const text = got.length > 0 ? seamPairText(got[0]) : '';

    const guidePath = join(dir, 'generated-guide.md');
    const generatedGuide = [
      '# Generated seam contract', '',
      '- **seam**: the setup-pose render against the flat composite',
      `  setup-pose still; at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}; divide by seam_frame_scale.`,
      '  --seam-pairs writes seam_pairs and check/seam/; differing_copies_px is counted, **not** excluded.',
      '- **loop**: generated fixture.', '',
      'Each pair is a console line `seam pair`; the picture is beside it.',
      '**magenta = a counted pixel**', '',
    ].join('\n').replace('divide by seam_frame_scale', 'divide by `seam_frame_scale`');
    writeFileSync(guidePath, generatedGuide);
    const guide = readFileSync(guidePath, 'utf8');
    const before202 = '- **seam**: the setup-pose render against the flat composite of `parts/`: mean\n  max-channel |d| ≤ 1.0 of 255, and at most 50 pixels over 40;\n';
    const staleGuide = guide.replace(seamDocBullet(guide).text, before202);
    const guideFaults = seamDocFaults('docs/generated.md', guide), staleGuideFaults = seamDocFaults('docs/generated.md', staleGuide);
    const staleGuideLine = staleGuide.split('\n').findIndex((line) => line.includes('at most 50 pixels over 40')) + 1;
    say(
      'CK99_A_CUT_PAIR_COUNTS_BY_HAND_THE_PIXELS_THAT_READ_ITS_BAND_IN_TWO_DIFFERENT_COLOURS',
      guideFaults.length === 0 && staleGuideFaults.length === 1 && staleGuideFaults[0].startsWith(`docs/generated.md:${staleGuideLine} `) &&
      JSON.stringify(got) === JSON.stringify(wantRows) &&
        agreeing[0]?.cut?.differing_copies_px === 0 &&
        text.includes('one layer cut in two (both from full:x): 1 of these px read a pixel both parts hold in different colours') &&
        text.includes('a wider cuts[].overlap moves neither'),
      `generated guide faults ${guideFaults.length}; stale guide -> ${staleGuideFaults.join('; ')}; rows ${JSON.stringify(got)}; with the piece's column 3 agreeing with the base: differing ${String(agreeing[0]?.cut?.differing_copies_px)}; text ${text}`,
      "the reading that answers issue #202's question: on the public scarf the count did not move with the band's width (26 px over 40 at overlap 1, 8 and 16), and 16 of the cut line's 24 counted pixels read a band pixel the two parts hold in different colours [observed, outside this suite]. Here the attribution, the boxes, the ranking and that count are computed by hand on six columns, and the planted negative — the same copies made to agree — reads 0, so the count is the colours and not the band's mere presence",
    );

    // Issue #209: a figure that fills less of its canvas renders at a frame scale above 1, where the map's centre term
    // 0.5 (s - 1) is not 0. The fixture's two parts on a 72x130 canvas: rig-c fits the figure (the same 80-row stack as
    // CK01's) and check asks for the canvas's longest side, so the still renders at s = 130 / (the fitted height) ~ 1.5.
    const PAD = { w: 72, h: 130 };
    const padRig = join(dir, 'padded');
    writeCheckRig(padRig, { canvas: PAD });
    const padOut = join(dir, 'padded-out');
    const pad = runCli(['check', '--rig', padRig, '--out', padOut, '--keep-stills']);
    const padFig = readJsonFile(join(padOut, 'check.json'));
    const canonicalKept = existsSync(join(padOut, STILL_DIR, 'frames.json')) ? readFrameSet(join(padOut, STILL_DIR)) : null;
    const kept = existsSync(join(padOut, 'setup_still_auto', 'frames.json')) ? readFrameSet(join(padOut, 'setup_still_auto')) : null;
    const padScope = padFig?.seam_scope as { auto_frame_raw?: { mean: number; px_over_40: number; px_over_80: number } } | undefined;
    const padStage = { x: -PAD.w / 2, y: 0, width: PAD.w, height: PAD.h };
    const padParts = readParts(join(padRig, 'parts.json'));
    const padComposite = kept === null ? null : flatComposite(padParts, join(padRig, 'parts'), kept.background);
    const seamAt = (map?: Parameters<typeof seamFigures>[5]): SeamFigures | null =>
      kept === null || padComposite === null ? null : seamFigures(padComposite, kept.frames[0].image, padStage, kept.viewport, kept.background, map);
    const centred = seamAt();
    const sPad = kept?.viewport.scale ?? 1;
    // The registration read off the figure itself: the corrected map moved a tenth of a frame px either way on either axis.
    const nudged = kept === null ? [] : [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].map(([dx, dy]) => {
      const m = rigToFrameMap(padStage, PAD.h, kept.viewport);
      return seamAt({ ...m, tx: m.tx + dx, ty: m.ty + dy })?.mean ?? -1;
    });
    const ck01Mean = typeof fig?.seam_mean === 'number' ? fig.seam_mean : NaN;
    say(
      'CK101_THE_FITTED_DIAGNOSTIC_RETAINS_ITS_MAP_AND_CANONICAL_COUNTS_STAY_AT_SCALE_ONE',
      pad.status === 0 &&
        padFig !== null &&
        kept !== null &&
        sPad > 1.4 &&
        centred !== null &&
        typeof padFig.seam_mean === 'number' &&
        Math.abs(centred.mean - (padScope?.auto_frame_raw?.mean ?? NaN)) <= 0.0005 &&
        centred.over40 === padScope?.auto_frame_raw?.px_over_40 &&
        centred.over80 === padScope?.auto_frame_raw?.px_over_80 &&
        padFig.seam_frame_scale === 1 && canonicalKept?.viewport.scale === 1 &&
        padFig.seam_px_over_40 === fig?.seam_px_over_40 &&
        typeof padFig.seam_mean === 'number' &&
        padFig.seam_mean <= 2 * ck01Mean &&
        nudged.length === 4 &&
        nudged.every((m) => m > centred.mean),
      `exit ${pad.status}; frame scale ${sPad}; seam mean ${String(padFig?.seam_mean)}, ${String(padFig?.seam_px_over_40)} px over 40 (CK01's rig, near scale 1: mean ${ck01Mean}, ${String(fig?.seam_px_over_40)} px); recomputed off the kept still: mean ${centred?.mean.toFixed(4)}, ${String(centred?.over40)} px; the map nudged 0.1 frame px: means ${nudged.map((m) => m.toFixed(4)).join(', ')}`,
      "issue #209's consumer reading: two rigs at s = 1.59 and 1.35 failed the seam bar with nothing that reads as a seam, because the composite was laid 0.5 (s - 1) frame px off the render on each axis. The fixture's own stack, rendered at s ~ 1.5, must keep the pixel count CK01's run has and a mean no larger than twice CK01's (the order of the s ~ 1 figure, not a measured number), check.json's auto_frame_raw must be the ones the fitted diagnostic still and rigToFrameMap give, while acceptance uses the separately kept canonical scale-one frame, and the map must sit at the mean's minimum: a tenth of a frame px off it on either axis reads worse",
    );

    // The mutant: the same kept still against the reference's map, the term removed. Its offset is 0.5 (s - 1) frame px
    // on each axis by hand; at s ~ 1.5 that is a quarter of a frame px, and the soft edges' |d| over the whole figure
    // lifts the mean over the bar.
    const reference = kept === null ? null : seamAt(rigToFrameMap(padStage, PAD.h, kept.viewport, false));
    const termX = kept === null ? NaN : rigToFrameMap(padStage, PAD.h, kept.viewport).tx - rigToFrameMap(padStage, PAD.h, kept.viewport, false).tx;
    say(
      'CK102_THE_MAP_WITHOUT_THE_CENTRE_TERM_FAILS_THE_SEAM_BAR_ON_THE_SAME_STILL',
      reference !== null &&
        Math.abs(termX - 0.5 * (sPad - 1)) < 1e-5 &&
        reference.mean > SEAM_MEAN_BAR &&
        centred !== null &&
        centred.mean <= SEAM_MEAN_BAR,
      `the term ${termX.toFixed(6)} frame px (0.5 (s - 1) = ${(0.5 * (sPad - 1)).toFixed(6)} by hand); the reference's map: mean ${reference?.mean.toFixed(4)}, ${String(reference?.over40)} px over 40; the corrected map: mean ${centred?.mean.toFixed(4)}; the bar ${SEAM_MEAN_BAR}`,
      "the planted negative of CK101, planted through rigToFrameMap's centres flag rather than by editing src: the map issue #209 replaced must fail CHECK_SEAM_WITHIN_BAR on the still CK101 passes, so the term is what holds the bar, not the fixture's softness",
    );

    // At s = 1 the term is 0 and both maps are the reference's to the bit. By hand, stage x -24, y 0, 48x80; viewport x
    // -30, y -5, 64x90: forward t = ((-24 + 30) s, (-5 + 90 - (0 + 80)) s) = (6, 5) at s = 1 and (9 + 0.25, 7.5 + 0.25)
    // at s = 1.5; the inverse at s = 1.5 is (-6 - 0.25 / 1.5, -5 - 0.25 / 1.5) at scale 1 / 1.5.
    const handStage = { x: -24, y: 0, width: 48, height: 80 };
    const handVp = (scale: number) => ({ x: -30, y: -5, width: 64, height: 90, scale, pixelWidth: 96, pixelHeight: 135 });
    const f32 = Math.fround;
    const at1 = rigToFrameMap(handStage, 80, handVp(1));
    const at1Ref = rigToFrameMap(handStage, 80, handVp(1), false);
    const inv1 = frameToRigMap(handStage, 80, handVp(1));
    const at15 = rigToFrameMap(handStage, 80, handVp(1.5));
    const inv15 = frameToRigMap(handStage, 80, handVp(1.5));
    // forward then inverse at a few frame indices: u = inv(x), x' = fwd(u) must be x within float32.
    const back = [0, 17.5, 95].map((x) => at15.sx * (inv15.sx * x + inv15.tx) + at15.tx - x);
    say(
      'CK103_AT_FRAME_SCALE_ONE_THE_MAPS_ARE_THE_REFERENCE_S_TO_THE_BIT_AND_ABOVE_IT_CARRY_THE_HAND_COMPUTED_TERM',
      JSON.stringify(at1) === JSON.stringify(at1Ref) &&
        JSON.stringify(at1) === JSON.stringify({ sx: 1, sy: 1, tx: 6, ty: 5 }) &&
        JSON.stringify(inv1) === JSON.stringify({ sx: 1, sy: 1, tx: -6, ty: -5 }) &&
        JSON.stringify(at15) === JSON.stringify({ sx: 1.5, sy: 1.5, tx: 9.25, ty: 7.75 }) &&
        JSON.stringify(inv15) === JSON.stringify({ sx: f32(1 / 1.5), sy: f32(1 / 1.5), tx: f32(-6 - 0.25 / 1.5), ty: f32(-5 - 0.25 / 1.5) }) &&
        back.every((d) => Math.abs(d) < 1e-5),
      `s = 1: ${JSON.stringify(at1)} (the reference's ${JSON.stringify(at1Ref)}), inverse ${JSON.stringify(inv1)}; s = 1.5: ${JSON.stringify(at15)}, inverse ${JSON.stringify(inv15)}; forward after inverse at frame x 0, 17.5, 95 off by ${back.map((d) => d.toExponential(2)).join(', ')}`,
      "issue #209 item 3: the reference implementation, and ORACLE_check.md's figures, are matched at s = 1 only, so at s = 1 the new map must be the old one bit for bit — the positive control of the byte contract wherever a still renders at exactly 1 — and above it each map must carry the term computed by hand, the inverse the source line warps by undoing the forward one the seam warps by",
    );

    // --keep-stills: the files with the flag, none without (CK01's plain run), and the kept frames.json is the grid the seam read.
    const keptFiles = existsSync(join(padOut, STILL_DIR)) ? readdirSync(join(padOut, STILL_DIR)) : [];
    const twiceKeep = runCli(['check', '--rig', rig, '--out', join(dir, 'out-keep-twice'), '--keep-stills', '--keep-stills']);
    say(
      'CK104_KEEP_STILLS_LEAVES_THE_SETUP_POSE_STILL_AND_ITS_FRAMES_JSON_AND_A_PLAIN_RUN_LEAVES_NOTHING',
      kept !== null &&
        keptFiles.includes('frames.json') &&
        kept.frames.length > 0 &&
        kept.viewport.pixelWidth === kept.frames[0].image.width &&
        pad.out.includes(join(padOut, STILL_DIR)) &&
        !existsSync(join(out, STILL_DIR)) &&
        !ok.out.includes(STILL_DIR) &&
        !existsSync(join(padOut, '_still')) &&
        twiceKeep.status === 2 &&
        twiceKeep.out.includes('--keep-stills is given twice'),
      `with the flag: ${STILL_DIR}/ holds ${keptFiles.join(', ') || 'nothing'}; ${kept === null ? 'no frame set' : `${kept.frames.length} frame(s) on ${kept.viewport.pixelWidth}x${kept.viewport.pixelHeight}, scale ${kept.viewport.scale}`}; the wrote line ${pad.out.includes(join(padOut, STILL_DIR)) ? 'names it' : 'DOES NOT name it'}; CK01's plain run: ${existsSync(join(out, STILL_DIR)) ? 'WROTE it' : 'none'}; given twice: exit ${twiceKeep.status}`,
      "issue #209 item 4: a reader comparing against the tool's own frame needs that frame and the viewport it was mapped by, not a reconstruction from the seam pictures; the request is the only door to them, so a run not asked leaves its out directory as before, and a doubled switch is a usage error",
    );

    // Issue #216: the seam bar's count is in rig pixels, the frame count over s², so it reads one rig the same at every
    // frame scale. The fixture's stack on a 72-wide canvas 87, 130 and 173 tall: rig-c fits the same figure (CK101's)
    // and check asks for the canvas's longest side, so the still renders at s ~ 1.0, 1.5 and 2.0.
    const SCALED = [87, 130, 173] as const;
    interface ScaledRun { h: number; status: number; out: string; fig: Record<string, unknown> | null }
    const scaledRun = (tag: string, h: number, plant: (rigDir: string) => void): ScaledRun => {
      const d = join(dir, `${tag}-${h}`);
      writeCheckRig(d, { canvas: { w: PAD.w, h } });
      plant(d);
      const r = runCli(['check', '--rig', d, '--out', join(d, 'out')]);
      return { h, status: r.status, out: r.out, fig: readJsonFile(join(d, 'out', 'check.json')) };
    };
    const num = (fig: Record<string, unknown> | null, k: string): number => (typeof fig?.[k] === 'number' ? (fig[k] as number) : NaN);
    const rigPxOf = (r: ScaledRun): number => seamRigPx(num(r.fig, 'seam_px_over_40'), num(r.fig, 'seam_frame_scale'));
    const showRun = (r: ScaledRun): string =>
      `canvas h ${r.h}: exit ${r.status}, s ${String(r.fig?.seam_frame_scale)}, mean ${String(r.fig?.seam_mean)}, ${String(r.fig?.seam_px_over_40)} frame px over 40 = ${rigPxOf(r).toFixed(2)} rig px`;
    // The planted seam: parts/'s copy of the back part moved 2 px right inside its box (CK04 moves it 3), images/ as drawn.
    const seamed = SCALED.map((h) =>
      scaledRun('seam2', h, (d) => writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(shiftRight(checkPartRaster(CHECK_PARTS[0]), 2)))),
    );
    const seamedRig = seamed.map(rigPxOf);
    const seamedFrame = seamed.map((r) => num(r.fig, 'seam_px_over_40'));
    say(
      'CK105_A_PLANTED_TWO_PIXEL_SEAM_IS_CANONICALLY_IDENTICAL_WHILE_FITTED_DIAGNOSTIC_SCALES_CHANGE',
      seamed.every((r) => r.status === 1 && failLine(r.out, 'CHECK_SEAM_WITHIN_BAR') !== null && barsNotMet(r.fig ?? {}).includes('seam')) &&
        seamed.every((r) => (failLine(r.out, 'CHECK_SEAM_WITHIN_BAR') ?? '').includes(`${seamRigPxText(num(r.fig, 'seam_px_over_40'), num(r.fig, 'seam_frame_scale'))} rig px (the count / s²)`)) &&
        seamedRig.every((x) => x > SEAM_PX_BAR) &&
        seamed.every(r => num(r.fig, 'seam_frame_scale') === 1) &&
        seamedRig.every(x => x === seamedRig[0]) && seamedFrame.every(x => x === seamedFrame[0]) &&
        seamed.every((r, i) => Math.abs(((r.fig?.seam_scope as { auto_frame_raw?: { frame_scale: number } })?.auto_frame_raw?.frame_scale ?? NaN) - [1, 1.5, 2][i]) < 0.05),
      seamed.map(showRun).join('; '),
      "issue #216 item 2: a real seam has an area on the rig, so the frame counts it s² times over — the bar in rig pixels must read it red at every scale and read it as the same seam (the three rig-pixel figures within a quarter of each other, while the frame count grows by more than three from s ~ 1 to s ~ 2, the s² the form divides out). On the public sample a part moved 2 rig px read 400, 891 and 1,560 frame px over 40 at s = 1.0, 1.5 and 2.0 and 400, 396 and 390 rig px [measured for issue #216, a scratch run]",
    );

    // The aligned stack (CK01's, CK101's at s ~ 1.5) and a 6x6 colour patch planted in parts/'s back part: both green at
    // all three scales. The patch is the consumer's case — at s ~ 2 its frame count passes the reference's bar of 50
    // frame px, while what it covers on the rig is the 6x6 block and the one rig pixel round it a bilinear sample
    // reaches, 7x7 = 49 rig px at most, under 50 whatever the scale.
    const aligned = SCALED.map((h) => scaledRun('aligned', h, () => undefined));
    const patched = SCALED.map((h) =>
      scaledRun('patch6', h, (d) => {
        const r0 = checkPartRaster(CHECK_PARTS[0]);
        // local (6..11, 8..13): opaque, left of the front part (which starts at rig x 18), red lowered by 100
        for (let y = 8; y < 14; y++) for (let x = 6; x < 12; x++) r0.data[(y * r0.width + x) * 4] -= 100;
        writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(r0));
      }),
    );
    const generatedCheckPath = join(dir, 'aligned-87', 'out', 'check.json');
    const generatedCheck = readFileSync(generatedCheckPath, 'utf8');
    const generatedVerdict = seamExampleFaults('examples/generated/expected/check.json', generatedCheck);
    const staleVerdict = seamExampleFaults('examples/generated/expected/check.json', generatedCheck.replace('"seam_frame_scale"', '"seam_frame_scale_before"'));
    say(
      'CK106_ALIGNED_AND_PATCH_COUNTS_ARE_CANONICALLY_IDENTICAL_AND_THE_FITTED_FRAME_MUTANT_STILL_FAILS',
      generatedVerdict.length === 0 && staleVerdict.length === 1 && /^examples\/generated\/expected\/check\.json:\d+ /.test(staleVerdict[0]) &&
      [...aligned, ...patched].every((r) => r.status === 0 && r.fig?.PASS === true && barsNotMet(r.fig).length === 0) &&
        aligned.every((r) => num(r.fig, 'seam_px_over_40') === 0) &&
        patched.every((r) => rigPxOf(r) > 0 && rigPxOf(r) <= 49) &&
        patched.every(r => num(r.fig, 'seam_frame_scale') === 1) &&
        patched.every(r => num(r.fig, 'seam_px_over_40') === num(patched[0].fig, 'seam_px_over_40')) &&
        barsNotMet({ ...(patched[2].fig ?? {}), seam_mean: 0, seam_px_over_40: (patched[2].fig?.seam_scope as { auto_frame_raw?: { px_over_40: number } })?.auto_frame_raw?.px_over_40, seam_frame_scale: undefined }).includes('seam'),
      `canonical scale1/count equality; generated check faults ${generatedVerdict.length}; stale scale field -> ${staleVerdict.join('; ')}; aligned: ${aligned.map(showRun).join('; ')} | patch: ${patched.map(showRun).join('; ')}; the patch at s ~ 2 read by the frame count (check.json without seam_frame_scale): bars not met ${JSON.stringify(barsNotMet({ ...(patched[2].fig ?? {}), seam_frame_scale: undefined }))}`,
      "issue #216's consumer reading: a correct rig drawn small on its stage (s = 1.59) passed with a margin of 0 — 50 frame px against the bar of 50 — because the frame holds s² pixels per rig pixel. The patch is the planted negative of the frame count: green under the bar in rig pixels at every scale, red at s ~ 2 when the same check.json is read the way a file written before this field is (barsNotMet without seam_frame_scale, the frame count). On the fixture the patch read 19, 52 and 86 frame px at s ~ 1.0, 1.5 and 2.0, about 19 to 23 rig px [observed, the prototype of this control]",
    );
    return { guideFaults, staleGuideFaults };
}
