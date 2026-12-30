import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { provenanceAddsUp } from '../../src/provenance.ts';
import {
  assembleConfig, AUTHOR_PART, authorFullLayers, authorPlan, C, EXPECTED_HEADWEAR_NOTE, EXPECTED_PROPOSAL,
  EXPECTED_UNPLANNED_NOTES, FULL_LAYERS, flatPainting, HEAD_BOX, HEAD_LAYERS, RESOLUTION, RIG_SCALE,
  SOURCE_SIDE, writeAssembleFixture, writeRun, MERGED_ARM_EXPECTED_MUTANT_PARTS,
  MERGED_ARM_EXPECTED_SPLIT_PARTS, MERGED_ARM_KEY_SKELETON, MERGED_ARM_REFUSED_FULL, MERGED_ARM_SPLIT_FULL,
  HOLLOW_HEAD_EXPECTED, HOLLOW_HEAD_FULL, HOLLOW_HEAD_LAYERS, MISSING_FACE_HEAD_LAYERS,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import {
  ARTIST_PATCH, ARTIST_PLAN, ARTIST_PORTRAIT_SHIFT, ARTIST_PORTRAIT_W, ARTIST_SIDE, artistCanvas,
  artistConfig, artistLayers, EYE as ARTIST_EYE, writeArtistFixture,
} from '../../fixtures/artist.ts';
import {
  assemble, DEFAULT_PROJECT_RULE, DEFAULT_SEAM_RULE, proposePlan, proposeSinglePlan, SINGLE_RUN_FACE_TAGS,
  padSingleRun, singleRunHeadBox,
} from '../../src/assemble.ts';
import { parseConfig, parseEarlyConfig } from '../../src/config.ts';
import { exportLayers, type Layer, type LayerSet, readPsdLayers, readWrapperLayers } from '../../src/layers.ts';
import { type PartRecord, readParts, tagOf } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { PartSet, propose, EYE_GROUP_TAGS } from '../../src/propose.ts';
import { AUTHOR_NO_ROLE, authorLayerLine, readLayerTag } from '../../src/tags.ts';
import type { AssembleSuiteDependencies } from '../../selftest.ts';

/**
 * Issue #359: an artist's own layered file as the one run (`fixtures/artist.ts`, every figure derived there). The
 * stage is run through `assembleStage`, as the commands run it, into a temp directory per case.
 */
export function artistControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, refusals, temp }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'temp'>,
): void {
  const root = temp('artist');
  try {
    const run = (label: string, opts: { planted?: boolean; drop?: readonly string[]; config?: Record<string, unknown>; portrait?: boolean; painting?: { portrait?: boolean }; full?: (d: string) => string; head?: (d: string) => string } = {}): { r: ReturnType<typeof assembleStage>; lines: string[]; dir: string } => {
      const d = join(root, label);
      writeArtistFixture(d, opts);
      const lines: string[] = [];
      const out = join(d, 'out');
      const r = assembleStage(
        { source: join(d, 'painting.png'), full: opts.full === undefined ? join(d, 'art.psd') : opts.full(d), head: opts.head === undefined ? null : opts.head(d), config: join(d, 'config.json'), seam: DEFAULT_SEAM_RULE, project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      return { r, lines, dir: d };
    };
    const refusedBy = (label: string, opts: Parameters<typeof run>[1]): string => {
      const e = refusals(() => run(label, opts));
      return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}`).join(' | ');
    };
    const recs = (r: ReturnType<typeof assembleStage>): string => JSON.stringify(r.parts.parts);

    // AS240: one run, green. Every part from the full run, no head-run ghost key, the identity map (each part's box is
    // its layer's box), a recomposite with no error, and the `one run:` line. The same file given as both runs with
    // head_box [0, 0, 128, 128] — the measured way it worked before — assembles the same part records.
    const one = run('one');
    const twoCfg = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [0, 0, 128, 128] } };
    const two = run('two-whole', { config: twoCfg, head: (d) => join(d, 'art.psd') });
    const boxes = one.r.parts.parts.map((q) => `${q.name}@${q.x},${q.y},${q.w}x${q.h}`).join(' ');
    const wantBoxes = ARTIST_PLAN.map(([name, , tag]) => {
      const l = artistLayers().find((x) => x.name === tag) as { box: [number, number, number, number] };
      return `${name}@${l.box[0]},${l.box[1]},${l.box[2] - l.box[0]}x${l.box[3] - l.box[1]}`;
    }).join(' ');
    say(
      'AS240_ONE_RUN_THAT_HOLDS_THE_FACE_ASSEMBLES_GREEN_FROM_THE_FULL_RUN_ALONE_AS_THE_SAME_FILE_GIVEN_TWICE_WITH_A_WHOLE_CANVAS_BOX_DID',
      one.r.parts.parts.every((q) => q.from.startsWith('full:')) &&
        Object.keys(one.r.parts.ghost_px).every((k) => k.startsWith('full:')) &&
        boxes === wantBoxes &&
        one.r.figures.errorPx === 0 &&
        one.lines.some((l) => l.startsWith('  one run: ') && l.includes('holds the face (face, eyewhite-r, eyewhite-l), so no head run is read')) &&
        recs(two.r) === recs(one.r) &&
        Object.keys(two.r.parts.ghost_px).some((k) => k.startsWith('head:')),
      `parts ${boxes} (by hand ${boxes === wantBoxes ? 'the same' : wantBoxes}); from ${[...new Set(one.r.parts.parts.map((q) => q.from.split(':')[0]))].join(',')}; ghost keys ${Object.keys(one.r.parts.ghost_px).length}, all full: ${Object.keys(one.r.parts.ghost_px).every((k) => k.startsWith('full:'))}; error px ${one.r.figures.errorPx}; the file as both runs at head_box [0, 0, 128, 128]: part records ${recs(two.r) === recs(one.r) ? 'identical' : 'DIFFERENT'}`,
      'issue #359: the head run exists because See-through cannot separate eyes at full-figure scale; an artist\'s file already does, so one run carries the figure, mapped by the full run\'s own frame — the same map a whole-canvas head box gives, which the measurement before this change found exact',
    );

    // AS241: the measurement that named the danger. The same file given as both runs with a real head crop
    // [32, 0, 96, 64] is not refused: the head run is mapped into that box at half size, so its parts land at half
    // size inside it — the face, 48x32 at 40,12 in the file, assembles at 24x16 at 52,6 — and only the recomposite says
    // so. A single run derives its box and never reads one from the config.
    const cropCfg: Record<string, unknown> = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [32, 0, 96, 64] } };
    (cropCfg.assemble as Record<string, unknown>).plan = ARTIST_PLAN.map(([n, , t]) => [n, n === 'topwear' ? 'full' : 'head', t]);
    const crop = run('two-crop', { config: cropCfg, head: (d) => join(d, 'art.psd') });
    const cface = crop.r.parts.parts.find((q) => q.name === 'face');
    say(
      'AS241_THE_SAME_FILE_GIVEN_AS_BOTH_RUNS_WITH_A_HEAD_CROP_IS_PLACED_AT_HALF_SIZE_IN_SILENCE_SO_ONE_RUN_DERIVES_ITS_BOX',
      cface !== undefined &&
        [cface.x, cface.y, cface.w, cface.h].join(',') === '52,6,24,16' &&
        crop.r.figures.errorPx > 0 &&
        JSON.stringify(singleRunHeadBox(128, 128)) === '[0,0,128,128]' &&
        JSON.stringify(singleRunHeadBox(128, 120)) === '[0,-4,128,124]',
      `head_box [32, 0, 96, 64] over the same file: face at ${cface === undefined ? 'none' : `${cface.x},${cface.y} ${cface.w}x${cface.h}`} (the file: 40,12 48x32), recomposite error px ${crop.r.figures.errorPx}, no refusal; singleRunHeadBox 128x128 -> ${JSON.stringify(singleRunHeadBox(128, 128))}, 128x120 -> ${JSON.stringify(singleRunHeadBox(128, 120))} (squarePad's frame)`,
      'issue #359 asked what happens today when one PSD is passed as both runs: it is accepted and misplaced unless the head box is the whole canvas, so the single run takes no head box at all — the frame is derived from the painting, and a config that sets one is refused',
    );

    // AS242: what a single run refuses, each by name. No face and no eyewhite-l: one problem per tag missing; a plan
    // row taking "head" and an extend entry; a config that sets head_box.
    const faceless = refusedBy('faceless', { drop: ['face', 'eyewhite-l'], config: { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.filter(([, , t]) => t !== 'face' && t !== 'eyewhite-l') } } });
    const headRow = { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.map(([n, r, t]) => [n, n === 'face' ? 'head' : r, t]), extend_below_crop: [{ part: 'hair_back', run: 'full', tag: 'back hair' }] } };
    const planned = refusedBy('head-row', { config: headRow });
    const boxed = refusedBy('boxed', { config: { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [0, 0, 64, 64] } } });
    say(
      'AS242_ONE_RUN_WITHOUT_THE_FACE_A_HEAD_ROW_AN_EXTEND_OR_A_HEAD_BOX_IS_REFUSED_BY_NAME',
      faceless === `ASSEMBLE_SINGLE_RUN_FACE the full run (${join(root, 'faceless', 'art.psd')}) | ASSEMBLE_SINGLE_RUN_FACE the full run (${join(root, 'faceless', 'art.psd')})` &&
        planned === 'ASSEMBLE_SINGLE_RUN_PLAN config.assemble.plan[2] (part "face") | ASSEMBLE_SINGLE_RUN_PLAN config.assemble.extend_below_crop[0] (part "hair_back")' &&
        boxed === 'ASSEMBLE_SINGLE_RUN_HEAD_BOX config.seethrough.head_box' &&
        one.r.parts.parts.length === ARTIST_PLAN.length,
      `no face, no eyewhite-l -> ${faceless.replaceAll(join(root, 'faceless', 'art.psd'), '<art.psd>')}; a head row and an extend -> ${planned}; a head_box -> ${boxed}; the positive control is AS240's green run`,
      'issue #359: a file without the face parts is not one See-through\'s head run can be left out of, and a row or a box that names a head run there is not would be read as one — each is said with what to change',
    );

    // AS243: --propose-plan over one run. Every row from the full run, none dropped against the proposal over the same
    // file given twice (whose head rows it rewrites), the first note saying so; the face tags are face and the eye group.
    const set = readPsdLayers(join(one.dir, 'art.psd'));
    const g = { sourceW: 128, sourceH: 128, resolution: 128, headBox: singleRunHeadBox(128, 128), rigScale: 1 };
    const sp = proposeSinglePlan(set, g);
    const twice = proposePlan(set, set, g);
    const noFace = refusals(() => proposeSinglePlan(readPsdLayers(join(root, 'faceless', 'art.psd')), g));
    say(
      'AS243_PROPOSE_PLAN_OVER_ONE_RUN_WRITES_EVERY_ROW_FROM_THE_FULL_RUN_AND_SAYS_SO_AND_REFUSES_A_FILE_WITHOUT_THE_FACE',
      sp.plan.every((r) => r[1] === 'full') &&
        JSON.stringify(sp.plan.map(([n, , t]) => [n, t])) === JSON.stringify(twice.plan.map(([n, , t]) => [n, t])) &&
        twice.plan.some((r) => r[1] === 'head') &&
        sp.extend_below_crop.length === 0 &&
        sp.notes[0].startsWith(`one run: no --head, so ${set.source} is read as both runs`) &&
        noFace?.problems.every((q) => q.code === 'ASSEMBLE_SINGLE_RUN_FACE') === true &&
        noFace.problems.length === 2 &&
        JSON.stringify(SINGLE_RUN_FACE_TAGS) === JSON.stringify(['face', ...EYE_GROUP_TAGS]),
      `rows ${sp.plan.map((r) => r.join(':')).join(', ')}; the same file twice: ${twice.plan.filter((r) => r[1] === 'head').length} head row(s), same names and tags ${JSON.stringify(sp.plan.map(([n, , t]) => [n, t])) === JSON.stringify(twice.plan.map(([n, , t]) => [n, t]))}; first note "${sp.notes[0].slice(0, 60)}…"; no face -> ${codes(noFace)}; face tags ${SINGLE_RUN_FACE_TAGS.join(', ')} = face + EYE_GROUP_TAGS`,
      'issue #359: the proposer is the one that proposes; one run changes only which run each row names, never which rows there are, and the face tags are the ones the rig reads the face box and the eye bones from',
    );

    // AS244: the export is an input. The artist file exported and assembled from the directory gives the PSD's parts
    // byte for byte (from, boxes, counts and the PNGs).
    const viaExport = run('via-export', {
      full: (d) => {
        exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
        return join(d, 'work');
      },
    });
    const pngsSame = one.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(viaExport.r.images[i].image))));
    say(
      'AS244_THE_EXPORT_OF_AN_ARTIST_FILE_ASSEMBLES_TO_THE_FILE_S_OWN_PARTS',
      recs(viaExport.r) === recs(one.r) && pngsSame && viaExport.r.figures.errorPx === 0,
      `parts.json records ${recs(viaExport.r) === recs(one.r) ? 'identical' : 'DIFFERENT'}, part PNGs ${pngsSame ? 'identical' : 'DIFFERENT'}, error px ${viaExport.r.figures.errorPx}`,
      'issue #359: the folder is what an agent corrects and hands back, so assembling it must be assembling the file — anything else and a correction would be measured against a different input',
    );

    // AS245: the correction loop (AUTHORING §4, *The correction loop*). The planted file — the right eye's right half,
    // 80 px, painted into back hair behind the face — exported: 80 covered error px over 40 where the clean file has 0.
    // Fixed in the export's own files — the block cleared from 00_back_hair.png, 03_eyewhite-r.png widened to 16x10
    // with the block in its right half, and that layer's right set to 60 in layers.json — the error is the clean
    // file's, and every part record is the clean file's but hair_back's, which differs by exactly the cleared block:
    // 80 px fewer, all of them occluded (behind the face), the hole where the hair under the eye was never painted.
    const planted = run('planted', { planted: true, full: (d) => {
      exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
      return join(d, 'work');
    } });
    const work = join(root, 'planted', 'work');
    const hairPath = join(work, '00_back_hair.png');
    const eyePath = join(work, '03_eyewhite-r.png');
    const hairPng = readPng(hairPath);
    const [px0, py0, px1, py1] = ARTIST_PATCH;
    for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) hairPng.data.set([0, 0, 0, 0], ((y - 4) * hairPng.width + (x - 32)) * 4);
    writeFileSync(hairPath, encodePngBytes(hairPng));
    const eyePng = newRaster(16, 10);
    for (let q = 0; q < 160; q++) eyePng.data.set([...ARTIST_EYE, 255], q * 4);
    writeFileSync(eyePath, encodePngBytes(eyePng));
    const mp = join(work, 'layers.json');
    const m = JSON.parse(readFileSync(mp, 'utf8')) as { layers: Array<{ name: string; right: number }> };
    (m.layers.find((l) => l.name === 'eyewhite-r') as { right: number }).right = 60;
    writeFileSync(mp, JSON.stringify(m));
    const fixedLines: string[] = [];
    const fixed = assembleStage(
      { source: join(root, 'planted', 'painting.png'), full: work, head: null, config: join(root, 'planted', 'config.json'), seam: DEFAULT_SEAM_RULE, project: DEFAULT_PROJECT_RULE },
      { partsJson: join(root, 'planted', 'fixed', 'parts.json'), partsDir: join(root, 'planted', 'fixed', 'parts'), recomposite: join(root, 'planted', 'fixed', 'recomposite_rig.png'), errorMap: join(root, 'planted', 'fixed', 'recomposite_error_rig.png') },
      (l) => fixedLines.push(l),
    );
    const pline = planted.lines.find((l) => l.startsWith('recomposite vs source')) ?? '';
    const fline = fixedLines.find((l) => l.startsWith('recomposite vs source')) ?? '';
    const pface = planted.r.parts.parts.find((q) => q.name === 'face');
    const others = (r: ReturnType<typeof assembleStage>): string => JSON.stringify(r.parts.parts.filter((q) => q.name !== 'hair_back'));
    const hairOf = (r: ReturnType<typeof assembleStage>): PartRecord => r.parts.parts.find((q) => q.name === 'hair_back') as PartRecord;
    const [fh, ch] = [hairOf(fixed), hairOf(one.r)];
    say(
      'AS245_A_MIS_LAYERED_PATCH_FIXED_IN_THE_EXPORTED_PNGS_BRINGS_THE_RECOMPOSITE_ERROR_TO_THE_CLEAN_FILE_S',
      planted.r.figures.errorPx === 80 &&
        planted.r.figures.uncoveredErrorPx === 0 &&
        pline === 'recomposite vs source: mean |d|=0.40, within 8: 99.5%, error px > 40: 80, uncovered error px: 0' &&
        (pface?.refused_drift_px ?? 0) > 0 &&
        fixed.figures.errorPx === one.r.figures.errorPx &&
        fline === (one.lines.find((l) => l.startsWith('recomposite vs source')) ?? 'none') &&
        others(fixed) === others(one.r) &&
        ch.opaque_px - fh.opaque_px === 80 &&
        (ch.occluded_px ?? 0) - (fh.occluded_px ?? 0) === 80 &&
        fh.visible_px === ch.visible_px,
      `planted: ${pline} (face drift=${pface?.refused_drift_px ?? '?'}); fixed in the PNGs: ${fline}; the clean file: error px ${one.r.figures.errorPx}; every other part ${others(fixed) === others(one.r) ? 'the clean file\'s' : 'DIFFERENT'}; hair_back opaque ${ch.opaque_px} -> ${fh.opaque_px}, occluded ${ch.occluded_px} -> ${fh.occluded_px}, visible ${ch.visible_px} -> ${fh.visible_px}`,
      'issue #359: the export is editable with ordinary file operations, and the recomposite error is the instrument that says the edit worked — a near-white patch behind an opaque part is error the seam override leaves alone, so it shows, and moving it into its layer takes the figure back to the clean file\'s',
    );

    // AS246 — issue #366: a portrait file as the one run. The 75x128 PSD (fixtures/artist.ts, *The portrait file*) is
    // padded to the 128 square, left 26, right 27: it assembles green, each part's box is its layer's box in the
    // portrait file, each part PNG is the square file's byte for byte, each record is the square file's 26 px to the
    // left, parts.json records the pad, and the `padded:` line says it under `one run:`. The square file writes neither.
    const portrait = run('portrait', { portrait: true });
    const pBoxes = portrait.r.parts.parts.map((q) => `${q.name}@${q.x},${q.y},${q.w}x${q.h}`).join(' ');
    const pWant = ARTIST_PLAN.map(([name, , tag]) => {
      const l = artistLayers({ portrait: true }).find((x) => x.name === tag) as { box: [number, number, number, number] };
      return `${name}@${l.box[0]},${l.box[1]},${l.box[2] - l.box[0]}x${l.box[3] - l.box[1]}`;
    }).join(' ');
    const shifted = JSON.stringify(one.r.parts.parts.map((q) => ({ ...q, x: q.x - ARTIST_PORTRAIT_SHIFT })));
    const pPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(one.r.images[i].image))));
    const pPadLine = `  padded: ${join(portrait.dir, 'art.psd')} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0); parts.json single_run_pad records it, and every part's box is in the file's pixels times scale_rig_per_source`;
    const oneText = readFileSync(join(one.dir, 'out', 'parts.json'), 'utf8');
    say(
      'AS246_A_PORTRAIT_FILE_IS_PADDED_TO_THE_RESOLUTION_SQUARE_AND_ASSEMBLES_GREEN_IN_THE_FILE_S_OWN_PIXELS',
      pBoxes === pWant &&
        portrait.r.figures.errorPx === 0 &&
        JSON.stringify(portrait.r.parts.rig_size) === JSON.stringify(artistCanvas({ portrait: true })) &&
        JSON.stringify(portrait.r.parts.single_run_pad) === '{"file_size":[75,128],"side":128,"left":26,"top":0}' &&
        JSON.stringify(portrait.r.parts.parts) === shifted &&
        pPngs &&
        portrait.lines[portrait.lines.findIndex((l) => l.startsWith('  one run: ')) + 1] === pPadLine &&
        one.r.parts.single_run_pad === undefined &&
        !oneText.includes('single_run_pad') &&
        !one.lines.some((l) => l.startsWith('  padded: ')),
      `${ARTIST_PORTRAIT_W}x${ARTIST_SIDE} file: parts ${pBoxes} (by hand ${pBoxes === pWant ? 'the same' : pWant}); rig ${portrait.r.parts.rig_size.join('x')}; error px ${portrait.r.figures.errorPx}; single_run_pad ${JSON.stringify(portrait.r.parts.single_run_pad)}; records ${JSON.stringify(portrait.r.parts.parts) === shifted ? 'the square file\'s 26 px left' : 'DIFFERENT'}, PNGs ${pPngs ? 'identical' : 'DIFFERENT'}; padded line ${portrait.lines.includes(pPadLine) ? 'printed' : 'MISSING'}; the square file: single_run_pad ${oneText.includes('single_run_pad') ? 'WRITTEN' : 'absent'}, padded line ${one.lines.some((l) => l.startsWith('  padded: ')) ? 'PRINTED' : 'absent'}`,
      'issue #366: an artist\'s PSD is rarely square, and padding it is what inputs already does for See-through, so the file is read as its square would be and mapped back — the rig stays in the file\'s pixels, with no pad in it, and a square file at the resolution is read exactly as before',
    );

    // AS247 — issue #366: the recorded pad maps a part's box back to its box in the file, exactly. parts.json is read
    // back from disk; each layer's box in the padded run (padSingleRun at the record's left, top and side), less the
    // record's margins, times scale_rig_per_source, is the part's box; and the part's box over the scale is the
    // layer's box in the 75x128 file. Planted: the same map without the pad lands every part 26 px to the right.
    const onDisk = readParts(join(portrait.dir, 'out', 'parts.json'));
    const pad = onDisk.single_run_pad;
    const fileSet = readPsdLayers(join(portrait.dir, 'art.psd'));
    const padded = pad === undefined ? fileSet : padSingleRun(fileSet, { fullPad: pad.left, fullPadTop: pad.top }, pad.side);
    const S = onDisk.scale_rig_per_source;
    const mapBack = (dx: number, dy: number): string[] =>
      ARTIST_PLAN.map(([name, , tag]) => {
        const l = padded.layers.find((x) => x.name === tag) as Layer;
        const q = onDisk.parts.find((x) => x.name === name) as PartRecord;
        const via = [(l.left - dx) * S, (l.top - dy) * S, (l.right - l.left) * S, (l.bottom - l.top) * S].join(',');
        const f = fileSet.layers.find((x) => x.name === tag) as Layer;
        const inFile = [f.left, f.top, f.right - f.left, f.bottom - f.top].join(',');
        const rec = [q.x, q.y, q.w, q.h].join(',');
        return via === rec && [q.x / S, q.y / S, q.w / S, q.h / S].join(',') === inFile ? 'exact' : `${name} run-${via} rec-${rec} file-${inFile}`;
      });
    const exact = pad === undefined ? ['no pad'] : mapBack(pad.left, pad.top);
    const unpadded = pad === undefined ? [] : mapBack(0, 0);
    say(
      'AS247_THE_RECORDED_PAD_MAPS_EVERY_PART_S_BOX_BACK_TO_ITS_LAYER_S_BOX_IN_THE_FILE_EXACTLY',
      pad !== undefined &&
        padded.canvas.w === 128 &&
        padded.canvas.h === 128 &&
        exact.every((e) => e === 'exact') &&
        unpadded.length === ARTIST_PLAN.length &&
        unpadded.every((e) => e !== 'exact'),
      `parts.json on disk: single_run_pad ${JSON.stringify(pad)}, scale ${S}; run box less the pad, times the scale -> ${exact.every((e) => e === 'exact') ? `all ${exact.length} exact` : exact.join('; ')}; planted, without the pad -> ${unpadded.filter((e) => e !== 'exact').length} of ${unpadded.length} off`,
      'issue #366: the pad is written so that a reader holding only parts.json and the file can say where every part came from in the file — that holds only if the record and the map are the same numbers',
    );

    // AS248 — issue #366: the wrapper form too. The portrait file exported (`layers --export`, a 75x128 layers.json)
    // and assembled from the directory gives the PSD's parts.json bytes and part PNGs.
    const pExport = run('portrait-export', {
      portrait: true,
      full: (d) => {
        exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
        return join(d, 'work');
      },
    });
    const pExportPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(pExport.r.images[i].image))));
    const pJsonSame = readFileSync(join(pExport.dir, 'out', 'parts.json'), 'utf8') === readFileSync(join(portrait.dir, 'out', 'parts.json'), 'utf8');
    say(
      'AS248_THE_EXPORT_OF_A_PORTRAIT_FILE_IS_PADDED_AS_THE_FILE_IS_AND_ASSEMBLES_TO_ITS_PARTS',
      readWrapperLayers(join(pExport.dir, 'work')).canvas.w === ARTIST_PORTRAIT_W && pJsonSame && pExportPngs,
      `the export's canvas ${readWrapperLayers(join(pExport.dir, 'work')).canvas.w}x${readWrapperLayers(join(pExport.dir, 'work')).canvas.h}; parts.json ${pJsonSame ? 'identical' : 'DIFFERENT'}, part PNGs ${pExportPngs ? 'identical' : 'DIFFERENT'}`,
      'issue #366: the correction loop runs on the wrapper form, so a non-square file must be padded the same whichever form it arrives in, or a correction would be measured against another frame',
    );

    // AS249 — issue #366: a file smaller than the square on both sides. The portrait file at resolution 160 is padded
    // left floor(85 / 2) = 42, top floor(32 / 2) = 16 — both margins non-zero — and still maps one run px to one source
    // px, so every part record and PNG is the 128 run's; only the pad record differs. --propose-plan over it writes the
    // square file's rows.
    const res160 = { ...artistConfig({ portrait: true }), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 160 } };
    const small = run('portrait-160', { portrait: true, config: res160 });
    const smallPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(small.r.images[i].image))));
    const pSet = readPsdLayers(join(small.dir, 'art.psd'));
    const sp160 = proposeSinglePlan(pSet, { sourceW: ARTIST_PORTRAIT_W, sourceH: ARTIST_SIDE, resolution: 160, headBox: singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160), rigScale: 1 });
    const spSquare = proposeSinglePlan(readPsdLayers(join(one.dir, 'art.psd')), { sourceW: 128, sourceH: 128, resolution: 128, headBox: singleRunHeadBox(128, 128), rigScale: 1 });
    say(
      'AS249_A_FILE_SMALLER_THAN_THE_SQUARE_ON_BOTH_SIDES_IS_PADDED_ON_BOTH_AND_PROPOSES_AND_ASSEMBLES_AS_THE_SQUARE_FILE',
      JSON.stringify(small.r.parts.single_run_pad) === '{"file_size":[75,128],"side":160,"left":42,"top":16}' &&
        JSON.stringify(small.r.parts.parts) === JSON.stringify(portrait.r.parts.parts) &&
        smallPngs &&
        small.r.figures.errorPx === 0 &&
        JSON.stringify(singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160)) === '[-42,-16,118,144]' &&
        JSON.stringify(sp160.plan) === JSON.stringify(spSquare.plan),
      `resolution 160: single_run_pad ${JSON.stringify(small.r.parts.single_run_pad)}; records ${JSON.stringify(small.r.parts.parts) === JSON.stringify(portrait.r.parts.parts) ? 'the 128 run\'s' : 'DIFFERENT'}, PNGs ${smallPngs ? 'identical' : 'DIFFERENT'}, error px ${small.r.figures.errorPx}; head box ${JSON.stringify(singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160))}; --propose-plan rows ${JSON.stringify(sp160.plan) === JSON.stringify(spSquare.plan) ? 'the square file\'s' : `DIFFERENT: ${JSON.stringify(sp160.plan)}`}`,
      'issue #366: the resolution of one run is only the square it is read on, so a file inside it on both sides is padded on both, and the map stays one to one — the parts cannot depend on how much margin the square had',
    );

    // AS250 — issue #366: what padding cannot fix, each by name, with nothing written. The square file at resolution 120
    // (a side above the square: ASSEMBLE_RUN_CANVAS on the full run); the portrait file with the square file's painting
    // (a painting not the file's size: ASSEMBLE_SINGLE_RUN_SOURCE); both at once, both named. The positive control is
    // AS246.
    const res120 = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 120 } };
    const refusedFull = (label: string, opts: Parameters<typeof run>[1]): { got: string; detail: string; wrote: boolean } => {
      const e = refusals(() => run(label, opts));
      return { got: e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}`).join(' | '), detail: e?.problems[0]?.detail ?? '', wrote: existsSync(join(root, label, 'out')) };
    };
    const big = refusedFull('over-120', { config: res120 });
    const wrongSrc = refusedFull('square-painting', { portrait: true, painting: {} });
    const both = refusedFull('both', { portrait: true, painting: {}, config: { ...artistConfig({ portrait: true }), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 74 } } });
    say(
      'AS250_A_FILE_WIDER_THAN_THE_SQUARE_OR_A_PAINTING_NOT_THE_FILE_S_SIZE_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
      big.got === `ASSEMBLE_RUN_CANVAS the full run (${join(root, 'over-120', 'art.psd')})` &&
        big.detail.includes('no side above 120 is required — a resolution of at least 128') &&
        wrongSrc.got === 'ASSEMBLE_SINGLE_RUN_SOURCE the painting (--source, 128x128)' &&
        wrongSrc.detail.includes('75x128 painting is required') &&
        both.got === `ASSEMBLE_RUN_CANVAS the full run (${join(root, 'both', 'art.psd')}) | ASSEMBLE_SINGLE_RUN_SOURCE the painting (--source, 128x128)` &&
        !big.wrote &&
        !wrongSrc.wrote &&
        !both.wrote &&
        portrait.r.parts.parts.length === ARTIST_PLAN.length,
      `resolution 120 over the 128 file -> ${big.got.replaceAll(root, '<root>')} ("${big.detail.slice(-90)}"); the portrait file with a 128x128 painting -> ${wrongSrc.got}; resolution 74 and that painting -> ${both.got.replaceAll(root, '<root>')}; out written: ${[big, wrongSrc, both].map((x) => x.wrote).join(', ')}`,
      'issue #366: padding fixes a side short of the square and nothing else — a side past it would have to be shrunk, which is a resample nobody declared, and a painting of another size maps no part back to the file — so each is refused before anything is written, naming what to change',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #256: one layer set holding one author-made layer, `author:hand`, taken through `layers`,
 * `assemble --propose-plan`, `assemble` and `propose` from the CLI — what each prints for it — beside the
 * borrowed-tag workaround it replaces (the same rectangle named `tail`). Every figure is the twin's
 * (`authorFullLayers` in fixtures/assemble_fixture.ts derives the part's box and count).
 */
export function authorLayerControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, refusals, runCli, temp }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'runCli' | 'temp'>,
): void {
  const dir = temp('assemble-author');
  try {
    const twin = (key: string, tag: string, plan: Array<[string, 'full' | 'head', string]> = authorPlan(tag)): string => {
      const d = join(dir, key);
      writeAssembleFixture(d, assembleConfig({ plan, extend: EXPECTED_PROPOSAL.extend_below_crop }), flatPainting(), { full: authorFullLayers(tag), head: HEAD_LAYERS });
      return d;
    };
    const authored = twin('authored', 'author:hand');
    const borrowed = twin('borrowed', 'tail');
    const plain = join(dir, 'plain');
    writeAssembleFixture(plain, assembleConfig({ plan: EXPECTED_PROPOSAL.plan, extend: EXPECTED_PROPOSAL.extend_below_crop }));
    const inputs = (d: string): string[] => ['--source', join(d, 'painting.png'), '--full', join(d, 'full'), '--head', join(d, 'head'), '--config', join(d, 'config.json')];
    const hasLine = (out: string, line: string): boolean => out.split('\n').includes(line);

    // layers
    const lyA = runCli(['layers', join(authored, 'full')]);
    const lyP = runCli(['layers', join(plain, 'full')]);
    const rowA = /^ {2}4 +author:hand +author +31,46 +44,59 +13x13 +169 /m.test(lyA.out);
    const hasAuthorOutput = (out: string): boolean => /^(?: {2}\d+ +.+ +author +| {2}author-made: layer )/m.test(out);
    const plainHasAuthorOutput = hasAuthorOutput(lyP.out);
    const authorRowPlant = `${lyP.out}\n  99  author:plant  author  0,0  1,1  1x1  1\n`;
    const authorLinePlant = `${lyP.out}\n  ${authorLayerLine('author:plant')}\n`;
    say(
      'AS225_LAYERS_PRINTS_AN_AUTHOR_MADE_LAYER_IN_GROUP_AUTHOR_AND_SAYS_IT_HAS_NO_ROLE',
      lyA.status === 0 && rowA && hasLine(lyA.out, `  ${authorLayerLine('author:hand')}`) && lyP.status === 0 && !plainHasAuthorOutput && hasAuthorOutput(authorRowPlant) && hasAuthorOutput(authorLinePlant),
      `exit ${lyA.status}; row "4 author:hand author 31,46 44,59 13x13 169": ${rowA}; the line: ${lyA.out.split('\n').find((l) => l.includes('author-made:'))?.trim() ?? 'absent'}; the plain run (exit ${lyP.status}) prints an author group or provenance line ${plainHasAuthorOutput ? 'SOMEWHERE' : 'nowhere'}; planted row/line detected: ${hasAuthorOutput(authorRowPlant)}/${hasAuthorOutput(authorLinePlant)}`,
      'issue #256: the original row prefix and author-made provenance line still identify the layer; a run with none has neither output, while a generic population exclusion may name author without declaring an author layer',
    );

    // assemble --propose-plan
    const ppA = runCli(['assemble', '--propose-plan', ...inputs(authored)]);
    const ppP = runCli(['assemble', '--propose-plan', ...inputs(plain)]);
    const authorNote = `author:hand: ${AUTHOR_NO_ROLE}; proposed as "hand" from the full run, at its place in that run's draw order`;
    const wantA = { plan: authorPlan(), extend_below_crop: EXPECTED_PROPOSAL.extend_below_crop, notes: [EXPECTED_HEADWEAR_NOTE, authorNote, ...EXPECTED_UNPLANNED_NOTES] };
    const gotA = ppA.status === 0 ? JSON.stringify(JSON.parse(ppA.out)) : '';
    const gotP = ppP.status === 0 ? JSON.stringify(JSON.parse(ppP.out)) : '';
    say(
      'AS226_PROPOSE_PLAN_TAKES_AN_AUTHOR_MADE_LAYER_AT_ITS_RUN_S_DRAW_ORDER_NAMED_BY_ITS_LABEL_WITH_A_NOTE',
      gotA === JSON.stringify(wantA) && gotP === JSON.stringify(EXPECTED_PROPOSAL),
      `exit ${ppA.status}: plan ${ppA.status === 0 ? JSON.stringify((JSON.parse(ppA.out) as { plan: unknown }).plan) : '-'}; equals the hand-derived one (["hand", "full", "author:hand"] after topwear, its fifth place in the full run; the note last): ${gotA === JSON.stringify(wantA)}; the plain twin's proposal is still EXPECTED_PROPOSAL: ${gotP === JSON.stringify(EXPECTED_PROPOSAL)}`,
      'issue #256: the draw position of an author-made part comes from the plan like any part\'s, so the proposer drafts it where its run draws it and says, in the note, that it has no role',
    );

    // assemble
    const asA = runCli(['assemble', ...inputs(authored), '--out', join(authored, 'out')]);
    const asP = runCli(['assemble', ...inputs(plain), '--out', join(plain, 'out')]);
    const recA = asA.status === 0 ? readParts(join(authored, 'out', 'rig', 'parts.json')) : null;
    const handRec = recA?.parts.find((q) => q.name === 'hand');
    const partRow = asA.out.split('\n').find((l) => l.startsWith('  hand ')) ?? '';
    const asLine = `  author-made: part "hand" (full:author:hand) — ${AUTHOR_NO_ROLE}`;
    writeFileSync(join(authored, 'empty-label.json'), JSON.stringify(assembleConfig({ plan: authorPlan('author:'), extend: EXPECTED_PROPOSAL.extend_below_crop })));
    const refused = runCli(['assemble', ...inputs(authored).slice(0, 6), '--config', join(authored, 'empty-label.json'), '--out', join(authored, 'refused')]);
    say(
      'AS227_ASSEMBLE_WRITES_THE_AUTHOR_MADE_PART_WITH_ITS_PROVENANCE_AND_SAYS_IT_HAS_NO_ROLE',
      asA.status === 0 &&
        handRec !== undefined &&
        handRec.from === 'full:author:hand' &&
        handRec.x === AUTHOR_PART.x && handRec.y === AUTHOR_PART.y && handRec.w === AUTHOR_PART.w && handRec.h === AUTHOR_PART.h && handRec.opaque_px === AUTHOR_PART.opaque_px &&
        recA?.ghost_px['full:author:hand'] === 0 &&
        recA?.parts.map((q) => q.name).join(',') === authorPlan().map((e) => e[0]).join(',') &&
        partRow.startsWith('  hand        full:author:hand 13x13     @  31,  46 op=   169 ') &&
        hasLine(asA.out, asLine) &&
        asP.status === 0 && !asP.out.includes('author-made') &&
        refused.status === 1 && /^ {2}FAIL {2}CONFIG_TAG_KNOWN: config\.assemble\.plan\[3\] tag — is "author:"/m.test(refused.out) && !existsSync(join(authored, 'refused')),
      `exit ${asA.status}; ${partRow.trim()}; the line: ${asA.out.split('\n').find((l) => l.includes('author-made:'))?.trim() ?? 'absent'}; parts.json hand ${handRec === undefined ? 'absent' : `${handRec.from} ${handRec.x},${handRec.y} ${handRec.w}x${handRec.h} ${handRec.opaque_px} px`}, ghost full:author:hand ${String(recA?.ghost_px['full:author:hand'])}, draw order ${recA?.parts.map((q) => q.name).join(', ') ?? '-'}; the plain twin prints "author-made" ${asP.out.includes('author-made') ? 'SOMEWHERE' : 'nowhere'}; a plan taking "author:" -> exit ${refused.status}, ${refused.out.split('\n')[0].trim()}`,
      'issue #256: the part records where it came from, author-made, and its draw position is its place in the plan; a label that is no part name is refused before anything is written',
    );

    // propose
    const prA = asA.status === 0 ? runCli(['propose', '--parts', join(authored, 'out', 'rig'), '--source', join(authored, 'painting.png'), '--out', join(authored, 'prop'), '--no-bust', 'historical fixture: no bust landmarks recorded']) : { status: -1, out: '' };
    const proposal = prA.status === 0 ? (JSON.parse(readFileSync(join(authored, 'prop', 'proposal.json'), 'utf8')) as { bones: Array<Record<string, unknown>>; meshes: Record<string, unknown>; regions: Record<string, string> }) : null;
    const prLine = `note: hand (full:author:hand): ${AUTHOR_NO_ROLE}; no rule reads it -> region on hip, the nearest trunk bone, until config.regions.hand names the bone it rides`;
    const boneNames = proposal?.bones.map((b) => String(b.name ?? b.chain)) ?? [];
    say(
      'AS228_PROPOSE_GIVES_AN_AUTHOR_MADE_PART_NO_ROLE_AND_SAYS_THE_BONE_IS_THE_CONFIG_S',
      prA.status === 0 && hasLine(prA.out, prLine) && proposal?.regions.hand === 'hip' && !('hand' in (proposal?.meshes ?? {})) && !boneNames.some((n) => n.includes('hand')),
      `exit ${prA.status}; the note: ${prA.out.split('\n').find((l) => l.startsWith('note: hand '))?.trim() ?? 'absent'}; proposal regions.hand ${proposal?.regions.hand ?? '-'}, a mesh for it ${'hand' in (proposal?.meshes ?? {})}, a bone or chain named for it ${boneNames.filter((n) => n.includes('hand')).join(', ') || 'none'}`,
      'issue #256: propose reads roles from tags, and this layer has none, so no rule reads it and none is guessed: it rides the nearest trunk bone only until the config names its bone, and the note says so',
    );

    // the borrowed-tag workaround, today
    const lyB = runCli(['layers', join(borrowed, 'full')]);
    const asB = runCli(['assemble', ...inputs(borrowed), '--out', join(borrowed, 'out')]);
    const prB = asB.status === 0 ? runCli(['propose', '--parts', join(borrowed, 'out', 'rig'), '--source', join(borrowed, 'painting.png'), '--out', join(borrowed, 'prop'), '--no-bust', 'historical fixture: no bust landmarks recorded']) : { status: -1, out: '' };
    const recB = asB.status === 0 ? readParts(join(borrowed, 'out', 'rig', 'parts.json')).parts.find((q) => q.name === 'hand') : undefined;
    const tagB = recB === undefined ? null : readLayerTag(tagOf(recB.from) ?? '');
    const borrowedRow = /^ {2}4 +tail +body +31,46 /m.test(lyB.out);
    say(
      'AS229_THE_BORROWED_TAG_WORKAROUND_RECORDS_THE_HAND_AS_SEE_THROUGH_S_TAIL',
      borrowedRow &&
        !lyB.out.includes('author-made') &&
        recB?.from === 'full:tail' &&
        tagB !== null && tagB.group === 'body' && 'base' in tagB && tagB.base === 'tail' &&
        hasLine(prB.out, 'note: hand (full:tail): no rule -> region on hip') &&
        !prB.out.includes('author-made'),
      `layers: ${lyB.out.split('\n').find((l) => /^ {2}4 /.test(l))?.trim().replace(/ +/g, ' ') ?? 'absent'}; parts.json hand from ${recB?.from ?? '-'}, read as v3 tag ${tagB !== null && 'base' in tagB ? `${tagB.base} (group ${tagB.group})` : 'none'}; propose: ${prB.out.split('\n').find((l) => l.startsWith('note: hand '))?.trim() ?? 'absent'}`,
      'issue #256: the workaround the issue reports — a hand-made layer named with an unused See-through tag — is printed as a body layer, recorded as See-through\'s tail and read by propose as a tail no rule handles: a role the part does not have. Against it, AS225–AS228 hold the author form',
    );

    // both runs, and the head run alone, in memory
    const geometry = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const runIn = (key: string, layers: Parameters<typeof writeRun>[1]): LayerSet => {
      writeRun(join(dir, key), layers);
      return readWrapperLayers(join(dir, key));
    };
    const fullA = readWrapperLayers(join(authored, 'full'));
    const fullP = readWrapperLayers(join(plain, 'full'));
    const headBoth = runIn('head-both', [...HEAD_LAYERS, { name: 'author:hand', depth: 0.4, rects: [{ x0: 30, y0: 44, x1: 42, y1: 58, colour: C }] }]);
    const headOnly = runIn('head-only', [...HEAD_LAYERS, { name: 'author:lock', depth: 0.3, rects: [{ x0: 30, y0: 0, x1: 40, y1: 16, colour: C }] }]);
    const both = proposePlan(fullA, headBoth, geometry);
    const only = proposePlan(fullP, headOnly, geometry);
    const bothNote = 'author:hand: the head run holds a layer of this name too, and the proposer drafts one part per author-made layer, from the full run; to take the head run\'s as well, add ["<a part name>", "head", "author:hand"] to the plan';
    const lockNote = `author:lock: ${AUTHOR_NO_ROLE}; proposed as "lock" from the head run, at its place in that run's draw order`;
    const wantOnly = [...EXPECTED_PROPOSAL.plan, ['lock', 'head', 'author:lock']];
    say(
      'AS230_AN_AUTHOR_MADE_LAYER_IN_BOTH_RUNS_IS_PROPOSED_ONCE_AND_ONE_IN_THE_HEAD_RUN_ALONE_FROM_THE_HEAD_RUN',
      JSON.stringify(both.plan) === JSON.stringify(authorPlan()) &&
        JSON.stringify(both.notes) === JSON.stringify([EXPECTED_HEADWEAR_NOTE, authorNote, bothNote, ...EXPECTED_UNPLANNED_NOTES]) &&
        JSON.stringify(only.plan) === JSON.stringify(wantOnly) &&
        JSON.stringify(only.notes) === JSON.stringify([EXPECTED_HEADWEAR_NOTE, lockNote, ...EXPECTED_UNPLANNED_NOTES]),
      `both runs: plan ${JSON.stringify(both.plan.map((e) => e[0]))}, notes ${both.notes.length} (last: ${both.notes[both.notes.length - 1] ?? '-'}); the head run alone: plan ${JSON.stringify(only.plan.map((e) => `${e[0]}<-${e[1]}:${e[2]}`))}`,
      'issue #256: one part per layer the proposer drafts, so a name both runs hold would otherwise be proposed twice under one part name; a layer only the head run holds is drafted from it, at its place in that run\'s draw order (here last, depth 0.3 under the face\'s 0.5), as a full-run one is',
    );

    // AS255 — issue #439: seethrough.arm_split separates overlapping arms in a single handwear layer into two layers
    // in the declared draw order, by x or by polyline, and refuses a split that cuts one arm's pixel run into two parts.
    const headP = readWrapperLayers(join(plain, 'head'));
    const fullGathered = runIn('full-gathered', [
      ...FULL_LAYERS,
      {
        name: 'handwear-r',
        depth: 0.35,
        rects: [
          { x0: 10, y0: 4, x1: 34, y1: 12, colour: C },
          { x0: 10, y0: 12, x1: 18, y1: 20, colour: C },
          { x0: 26, y0: 12, x1: 34, y1: 20, colour: C },
        ],
      },
    ]);
    const baseAssemble = {
      source: flatPainting(),
      full: fullGathered,
      head: headP,
      resolution: RESOLUTION,
      headBox: HEAD_BOX,
      rigScale: RIG_SCALE,
      patches: [],
      cuts: [],
      seamRule: DEFAULT_SEAM_RULE,
      projectRule: DEFAULT_PROJECT_RULE,
    };
    const unsplitPlan = proposePlan(fullGathered, headP, geometry);
    const unsplitOut = assemble({ ...baseAssemble, plan: unsplitPlan.plan, extend: unsplitPlan.extend_below_crop });
    const splitXSpec = { x: 22, order: ['handwear-l', 'handwear-r'] as ['handwear-l', 'handwear-r'] };
    const splitXPlan = proposePlan(fullGathered, headP, { ...geometry, armSplit: splitXSpec });
    const splitXOut = assemble({ ...baseAssemble, armSplit: splitXSpec, plan: splitXPlan.plan, extend: splitXPlan.extend_below_crop });
    const splitLineSpec = { line: [[20, 4], [24, 12]] as Array<[number, number]>, order: ['handwear-r', 'handwear-l'] as ['handwear-r', 'handwear-l'] };
    const splitLinePlan = proposePlan(fullGathered, headP, { ...geometry, armSplit: splitLineSpec });
    const splitLineOut = assemble({ ...baseAssemble, armSplit: splitLineSpec, plan: splitLinePlan.plan, extend: splitLinePlan.extend_below_crop });
    const cutArmRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { x: 14, order: ['handwear-r', 'handwear-l'] } }));
    const zigzagRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { line: [[14, 8], [30, 8], [14, 8]], order: ['handwear-r', 'handwear-l'] } }));
    const emptySideRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { x: 5, order: ['handwear-r', 'handwear-l'] } }));
    const xArmParts = splitXOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    say('AS817_REAL_ARM_SPLIT_INHERITS_RAW_CONTRIBUTOR_VALUES',
      splitXOut.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) && !p.provenance.automatic.some(e => e.stage === 'armSplit' || e.stage === 'unattributed')) &&
      xArmParts.every(p => p.provenance?.unchanged_layer_px === p.opaque_px),
      JSON.stringify(xArmParts.map(p => ({ name: p.name, ...p.provenance }))),
      'AS255 copies the original gathered arm at the same rig coordinates; both generated tags compare with the immutable original hand-layer contributors, not a new transparent buffer or prepared tag');
    const lineArmParts = splitLineOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    const unsplitArmParts = unsplitOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    say(
      'AS255_SEETHROUGH_ARM_SPLIT_SEPARATES_OVERLAPPING_ARMS_INTO_TWO_LAYERS_IN_DECLARED_ORDER_AND_REFUSES_A_CUT_INTO_MORE_THAN_TWO_RUNS',
      unsplitArmParts.length === 1 &&
        unsplitArmParts[0].name === 'sleeves' &&
        unsplitArmParts[0].opaque_px === 320 &&
        JSON.stringify(xArmParts.map((p) => [p.name, p.from, p.opaque_px])) === '[["handwear_l","full:handwear-l",160],["handwear_r","full:handwear-r",160]]' &&
        JSON.stringify(splitXPlan.plan.filter((e) => e[2].startsWith('handwear-'))) === '[["handwear_l","full","handwear-l"],["handwear_r","full","handwear-r"]]' &&
        splitXOut.figures.errorPx === unsplitOut.figures.errorPx &&
        JSON.stringify(lineArmParts.map((p) => [p.name, p.from])) === '[["handwear_r","full:handwear-r"],["handwear_l","full:handwear-l"]]' &&
        lineArmParts[0].opaque_px + lineArmParts[1].opaque_px === 320 &&
        cutArmRefusal !== null &&
        cutArmRefusal.problems.length === 1 &&
        cutArmRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM' &&
        zigzagRefusal !== null &&
        zigzagRefusal.problems.length === 1 &&
        zigzagRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM' &&
        emptySideRefusal !== null &&
        emptySideRefusal.problems.length === 1 &&
        emptySideRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
      `unsplit: ${JSON.stringify(unsplitArmParts.map((p) => `${p.name}:${p.opaque_px}`))}; x=22 order [l,r]: ${JSON.stringify(xArmParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}, errorPx ${splitXOut.figures.errorPx} vs ${unsplitOut.figures.errorPx}; line order [r,l]: ${JSON.stringify(lineArmParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}; planted x=14 cutting right forearm run -> ${codes(cutArmRefusal)}, zigzag -> ${codes(zigzagRefusal)}, empty side -> ${codes(emptySideRefusal)}`,
      'issue #439: without arm_split both overlapping arms land on one sleeves part; with arm_split (x or line) they separate into handwear_r and handwear_l in the declared draw order with every pixel assigned to one side, and a line that cuts one arm\'s pixel run into two parts is refused by ASSEMBLE_ARM_SPLIT_CUTS_ARM',
    );

    // AS256 — issue #490: when generation.control.skeleton is present and a full-run handwear-<s> layer merges
    // sleeve, bare hand (>= 40 skin px within 0.35 forearm lengths of <s>_wrist) and overgarment drape (non-skin
    // reaching > 1.0x the forearm length below <s>_wrist), it splits into drape-<s>, handwear-<s> and hand-<s> when
    // the sleeve-to-drape Euclidean RGB distance is >= 80, or refuses with SEETHROUGH_ARM_RUN_MERGED when < 80;
    // mutant without keySkeleton silently keeps the merged blob on one sleeves part (fixtures/assemble_fixture.ts).
    const keySkeleton = MERGED_ARM_KEY_SKELETON;
    const fullMergedSplit = runIn('full-merged-split', MERGED_ARM_SPLIT_FULL);
    const fullMergedRefused = runIn('full-merged-refused', MERGED_ARM_REFUSED_FULL);
    const mergedSplitPlan = proposePlan(fullMergedSplit, headP, { ...geometry, keySkeleton });
    const mergedSplitOut = assemble({ ...baseAssemble, full: fullMergedSplit, keySkeleton, plan: mergedSplitPlan.plan, extend: mergedSplitPlan.extend_below_crop });
    const mergedSplitParts = mergedSplitOut.parts.parts.filter((p) => p.from.startsWith('full:drape-') || p.from.startsWith('full:handwear-') || p.from.startsWith('full:hand-'));
    const mergedMutantPlan = proposePlan(fullMergedSplit, headP, geometry);
    const mergedMutantOut = assemble({ ...baseAssemble, full: fullMergedSplit, plan: mergedMutantPlan.plan, extend: mergedMutantPlan.extend_below_crop });
    const mergedMutantParts = mergedMutantOut.parts.parts.filter((p) => p.from.startsWith('full:drape-') || p.from.startsWith('full:handwear-') || p.from.startsWith('full:hand-'));
    const mergedRefusedPlan = refusals(() => proposePlan(fullMergedRefused, headP, { ...geometry, keySkeleton }));
    const mergedRefusedAssemble = refusals(() => assemble({ ...baseAssemble, full: fullMergedRefused, keySkeleton, plan: mergedMutantPlan.plan, extend: mergedMutantPlan.extend_below_crop }));
    const splitPartsForPropose = {
      ...mergedSplitOut.parts,
      parts: mergedSplitOut.parts.parts.map((p) => (p.name === 'sleeves' ? { ...p, opaque_px: 600 } : p)),
    };
    const splitProp = propose(new PartSet(splitPartsForPropose, new Map(mergedSplitOut.images.map((im) => [im.record.name, im.image]))), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    say(
      'AS256_SEETHROUGH_MERGED_ARM_RUN_SPLITS_INTO_DRAPE_SLEEVE_AND_HAND_BY_COLOUR_OR_REFUSES_WITH_SEETHROUGH_ARM_RUN_MERGED',
      JSON.stringify(mergedSplitPlan.plan.filter((e) => e[2] === 'drape-r' || e[2] === 'handwear-r' || e[2] === 'hand-r')) ===
        '[["drape_r","full","drape-r"],["sleeves","full","handwear-r"],["hand_r","full","hand-r"]]' &&
        mergedSplitPlan.notes.some((n) => n.startsWith('handwear-r: merged arm layer (60 skin hand px at r_wrist y=20..25, non-skin reaching y=41, 1.42x forearm 12.0 px;') && n.includes('-> split into drape-r (224 px), handwear-r (224 px) and hand-r (60 px)')) &&
        JSON.stringify(mergedSplitParts.map((p) => [p.name, p.from, p.opaque_px])) === JSON.stringify(MERGED_ARM_EXPECTED_SPLIT_PARTS) &&
        splitProp.regions.hand_r === 'sleeve_r2' &&
        splitProp.regions.drape_r === 'hip' &&
        JSON.stringify(mergedMutantParts.map((p) => [p.name, p.from, p.opaque_px])) === JSON.stringify(MERGED_ARM_EXPECTED_MUTANT_PARTS) &&
        mergedRefusedPlan !== null &&
        mergedRefusedPlan.problems.length === 1 &&
        mergedRefusedPlan.problems[0].code === 'SEETHROUGH_ARM_RUN_MERGED' &&
        mergedRefusedPlan.problems[0].detail.includes('60 skin px around r_wrist at (15, 24), rows y=20..25') &&
        mergedRefusedPlan.problems[0].detail.includes('17.0 px (1.42x the forearm length 12.0 px from r_elbow to r_wrist) below r_wrist') &&
        mergedRefusedAssemble !== null &&
        mergedRefusedAssemble.problems.length === 1 &&
        mergedRefusedAssemble.problems[0].code === 'SEETHROUGH_ARM_RUN_MERGED',
      `split plan: ${JSON.stringify(mergedSplitParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}, regions hand_r=${splitProp.regions.hand_r ?? '-'} drape_r=${splitProp.regions.hand_r === undefined ? '-' : splitProp.regions.drape_r ?? '-'}; mutant (no keySkeleton): ${JSON.stringify(mergedMutantParts.map((p) => `${p.name}:${p.opaque_px}`))}; same-colour drape refusal: ${codes(mergedRefusedPlan)} / ${codes(mergedRefusedAssemble)}`,
      'issue #490: a hanging arm layer that merges sleeve, bare hand and overgarment past 1.0x the forearm length below the wrist is split into drape-<s>, handwear-<s> and hand-<s> when the sleeve-to-drape colour distance is >= 80, or refused with SEETHROUGH_ARM_RUN_MERGED when < 80; without the detector the 508-px merged blob lands silently on one sleeves part',
    );

    // AS257 — issue #492: when full:face has >= 150 opaque run px and head:face covers < 75% of fullLayerToHead(full:face),
    // explicit head:face assembly refuses unless headFaceUnderfill: true is set; the proposer falls back (#863);
    // with headFaceUnderfill: true and head:face present, transparent head:face pixels inside full:face's footprint are
    // filled from fullLayerToHead(full:face), restoring the face part from 72 rig px (the un-underfilled mutant) to 168 rig px;
    // when head:face is absent (0 px), explicit head:face still refuses, and the proposer takes full:face;
    // config.assemble.head_face_underfill accepts booleans and refuses non-booleans with CONFIG_FIELD_TYPE.
    const fullHollow = runIn('full-hollow-head', HOLLOW_HEAD_FULL);
    const headHollow = runIn('head-hollow-face', HOLLOW_HEAD_LAYERS);
    const headMissingFace = runIn('head-missing-face', MISSING_FACE_HEAD_LAYERS);
    const hollowFallbackPlan = proposePlan(fullHollow, headHollow, geometry);
    const hollowUnderfillPlan = proposePlan(fullHollow, headHollow, { ...geometry, headFaceUnderfill: true });
    const hollowRefusedAssemble = refusals(() =>
      assemble({ ...baseAssemble, full: fullHollow, head: headHollow, plan: hollowUnderfillPlan.plan, extend: hollowUnderfillPlan.extend_below_crop }),
    );
    const hollowUnderfillOut = assemble({
      ...baseAssemble,
      full: fullHollow,
      head: headHollow,
      headFaceUnderfill: true,
      plan: hollowUnderfillPlan.plan,
      extend: hollowUnderfillPlan.extend_below_crop,
    });
    const hollowFacePart = hollowUnderfillOut.parts.parts.find((p) => p.name === 'face');
    say('AS817_REAL_HEAD_UNDERFILL_CHANGED_VALUES_ONLY',
      hollowFacePart?.provenance?.unchanged_layer_px === HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
      hollowFacePart.provenance.automatic.find(e => e.stage === 'headFaceUnderfill')?.px === HOLLOW_HEAD_EXPECTED.repairedFaceRigPx - HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
      provenanceAddsUp(hollowFacePart.provenance, hollowFacePart.opaque_px),
      JSON.stringify(hollowFacePart?.provenance),
      'AS257 composites every face sample, but existing opaque C stays equal to raw head:face; only the repaired transparent portion has changed values and retains headFaceUnderfill');
    // Mutant: bypass the hollow check and underfill by shrinking full:face below PROPOSE_MIN_PX (150 px) so head:face stays hollow.
    const mutantSmallFull = runIn('full-hollow-mutant', [
      ...FULL_LAYERS,
      { name: 'face', depth: 0.5, rects: [{ x0: 16, y0: 8, x1: 28, y1: 20, colour: C }] },
    ]);
    const hollowMutantOut = assemble({
      ...baseAssemble,
      full: mutantSmallFull,
      head: headHollow,
      plan: hollowUnderfillPlan.plan,
      extend: hollowUnderfillPlan.extend_below_crop,
    });
    const hollowMutantFacePart = hollowMutantOut.parts.parts.find((p) => p.name === 'face');
    const missingFallbackPlan = proposePlan(fullHollow, headMissingFace, { ...geometry, headFaceUnderfill: true });
    const missingRefusedAssemble = refusals(() =>
      assemble({ ...baseAssemble, full: fullHollow, head: headMissingFace, headFaceUnderfill: true, plan: hollowUnderfillPlan.plan, extend: hollowUnderfillPlan.extend_below_crop }),
    );
    const fullFaceFallbackOut = assemble({ ...baseAssemble, full: fullHollow, head: headHollow, plan: hollowFallbackPlan.plan, extend: hollowFallbackPlan.extend_below_crop });
    const missingFaceFallbackOut = assemble({ ...baseAssemble, full: fullHollow, head: headMissingFace, plan: missingFallbackPlan.plan, extend: missingFallbackPlan.extend_below_crop });
    const cfgUnderfillTrue = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = true;
      parseConfig(c);
      parseEarlyConfig(c, 'assemble');
      parseEarlyConfig(c, 'layers');
    });
    const cfgUnderfillBad = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = 'yes';
      parseConfig(c);
    });
    const cfgEarlyBad = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = 1;
      parseEarlyConfig(c, 'layers');
    });
    say(
      'AS257_SEETHROUGH_HOLLOW_HEAD_RUN_FACE_REFUSES_WITH_SEETHROUGH_HEAD_RUN_HOLLOW_OR_UNDERFILLS_FROM_FULL_FACE',
      fullFaceFallbackOut.parts.parts.some(p => p.from === 'full:face') && (fullFaceFallbackOut.headFaceUnderfillPx ?? 0) === 0 &&
        missingFaceFallbackOut.parts.parts.some(p => p.from === 'full:face') && (missingFaceFallbackOut.headFaceUnderfillPx ?? 0) === 0 &&
        hollowFallbackPlan.plan.some(([, r, t]) => r === 'full' && t === 'face') &&
        hollowFallbackPlan.notes.some(n => n.includes('SEETHROUGH_HEAD_RUN_HOLLOW') && n.includes(`covers ${HOLLOW_HEAD_EXPECTED.hollowOverlapPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px (41.4%, upper half 0.0%, lower half 85.7%)`)) &&
        hollowRefusedAssemble !== null &&
        hollowRefusedAssemble.problems.length === 1 &&
        hollowRefusedAssemble.problems[0].code === 'SEETHROUGH_HEAD_RUN_HOLLOW' &&
        hollowUnderfillPlan.notes.some(
          (n) =>
            n ===
            `face: head_face_underfill composited full:face under head:face on the head canvas, filling ${HOLLOW_HEAD_EXPECTED.underfillPx} transparent px (${HOLLOW_HEAD_EXPECTED.hollowOverlapPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px, 41.4% -> ${HOLLOW_HEAD_EXPECTED.fullMappedPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px, 100.0%)`,
        ) &&
        hollowUnderfillOut.headFaceUnderfillPx === HOLLOW_HEAD_EXPECTED.underfillPx &&
        hollowFacePart?.opaque_px === HOLLOW_HEAD_EXPECTED.repairedFaceRigPx &&
        hollowMutantFacePart?.opaque_px === HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
        hollowUnderfillOut.figures.uncoveredErrorPx === 2563 &&
        hollowMutantOut.figures.uncoveredErrorPx === 2635 &&
        missingFallbackPlan.plan.some(([, r, t]) => r === 'full' && t === 'face') &&
        missingFallbackPlan.notes.some(n => n.includes('SEETHROUGH_HEAD_RUN_HOLLOW') && n.includes(`holds no layer "face", covering 0 / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px`)) &&
        missingRefusedAssemble !== null &&
        missingRefusedAssemble.problems.length === 1 &&
        missingRefusedAssemble.problems[0].code === 'SEETHROUGH_HEAD_RUN_HOLLOW' &&
        cfgUnderfillTrue === null &&
        cfgUnderfillBad !== null &&
        cfgUnderfillBad.problems.length === 1 &&
        cfgUnderfillBad.problems[0].code === 'CONFIG_FIELD_TYPE' &&
        cfgUnderfillBad.problems[0].object === 'config.assemble.head_face_underfill' &&
        cfgEarlyBad !== null &&
        cfgEarlyBad.problems.length === 1 &&
        cfgEarlyBad.problems[0].code === 'CONFIG_FIELD_TYPE' &&
        cfgEarlyBad.problems[0].object === 'config.assemble.head_face_underfill',
      `hollow head:face (288/696 = 41.4%): default -> ${JSON.stringify(hollowFallbackPlan.plan.find(([, , t]) => t === 'face'))} / ${codes(hollowRefusedAssemble)}; head_face_underfill: true -> underfillPx=${hollowUnderfillOut.headFaceUnderfillPx ?? 0}, face=${hollowFacePart?.opaque_px ?? 0} rig px vs mutant ${hollowMutantFacePart?.opaque_px ?? 0} rig px (uncoveredErrorPx ${hollowUnderfillOut.figures.uncoveredErrorPx} vs ${hollowMutantOut.figures.uncoveredErrorPx}); 0-px head:face with underfill -> ${JSON.stringify(missingFallbackPlan.plan.find(([, , t]) => t === 'face'))} / ${codes(missingRefusedAssemble)}; config type check -> ${codes(cfgUnderfillBad)} / ${codes(cfgEarlyBad)}`,
      'issue #492: explicit head:face plans retain the hollow refusal and underfill opt-in; issue #863: the proposer instead selects a valid full:face after a hollow refusal, including an absent head:face',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
