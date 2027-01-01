import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CAP_FROM_IMAGE, CAP_FROM_LAYER, CAP_FROM_UPPER, excludeCapPixel, readIslands, type CapFrom } from '../../src/assemble-ownership.ts';
import { coveredMask, errorMask, measurePinholes, uncoveredHoles } from '../../src/assemble-recomposite.ts';
import { PartsError } from '../../src/errors.ts';
import { breathHeat, heatField, readSine } from '../../src/instruments.ts';
import { bonePlaces, limbPolyline } from '../../src/limbs.ts';
import {
  assembleConfig, C, EXPECTED_PARTS, FRAMED_FULL, FRAMED_HEAD, FRAMED_PLAN, flatPainting, framedPainting,
  STRIP_EXPECTED, STRIP_FULL, STRIP_PLAN, writeRun,
} from '../../fixtures/assemble_fixture.ts';
import {
  assemble, cutPatch, belowCrop, checkGeometry, cleanGhosts, growRim, holeLines, HOLES_LISTED,
  layerToRig, MAP_MISMATCHED, MAP_UNCOVERED, measureRecomposite, type PlacedPart, PROJECT_RULES,
  recomposite, recompositeErrorMap, visibilityCounts,
} from '../../src/assemble.ts';
import { type Patch } from '../../src/config.ts';
import type { CapRecord, PartRecord } from '../../src/parts.ts';
import { connectedComponents, encodePngBytes, newMask, newRaster, type Raster } from '../../src/raster/index.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

export function runAssemblyInputControls(
  say: FixtureCaseReporter,
  { codes, refusals }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals'>,
): void {
  {
    const cap = (): CapRecord => ({ at: [0, 0], box: [0, 0, 1, 1], width: 2, radius: 1, layer_px: 1, missing_px: 0 });
    const from = (code: number): CapFrom => ({ box: [0, 0, 1, 1], codes: Uint8Array.of(code) });
    const sparse = from(CAP_FROM_LAYER);
    Reflect.deleteProperty(sparse.box, '1');
    const malformed: Array<[CapFrom, number, CapRecord]> = [
      [{ ...from(CAP_FROM_LAYER), codes: new Uint8Array() }, 0, cap()],
      [Object.create(from(CAP_FROM_LAYER)), 0, cap()],
      [sparse, 0, cap()],
      [from(255), 0, cap()],
      [from(CAP_FROM_IMAGE), 0, cap()],
      [from(CAP_FROM_LAYER), 0, { ...cap(), layer_px: 0 }],
      [from(CAP_FROM_LAYER), NaN, cap()],
      [{ ...from(CAP_FROM_LAYER), box: [0, 0, Number.MAX_SAFE_INTEGER, 2] }, 0, cap()],
    ];
    const planted = malformed.map(([ledger, x, record]) => {
      const counters = { ...record };
      const saved = ledger.codes.slice();
      const error = refusals(() => excludeCapPixel(record, ledger, x, 0));
      return { error, unchanged: isDeepStrictEqual(record, counters) && isDeepStrictEqual(ledger.codes, saved) };
    });
    const good = { ...cap(), upper_px: 1 };
    const layer = from(CAP_FROM_LAYER);
    const upper = from(CAP_FROM_UPPER);
    excludeCapPixel(good, layer, 1, 0);
    const clipped = good.layer_px === 1 && layer.codes[0] === CAP_FROM_LAYER;
    excludeCapPixel(good, layer, 0, 0);
    excludeCapPixel(good, layer, 0, 0);
    excludeCapPixel(good, upper, 0, 0);
    say('AS1859_CAP_LEDGER_REFUSES_BEFORE_MUTATING_COUNTS',
      clipped && good.layer_px === 0 && !Object.hasOwn(good, 'upper_px') && good.excluded_px === 2 &&
      layer.codes[0] === 0 && upper.codes[0] === 0 &&
      planted.every(({ error, unchanged }) => unchanged && error?.problems[0].code === 'ASSEMBLE_CAP_LEDGER'),
      planted.map(({ error }) => codes(error)).join(', '), 'Out-of-box and cleared pixels leave the ledger alone. Every malformed input leaves both the codes and the cap counts intact.');
  }
  {
    const cc = connectedComponents({ width: 3, height: 1, data: Uint8Array.of(1, 0, 1) }, 8);
    const read = readIslands(cc, 3, 1, 1);
    const bad = [
      ...[NaN, -0.1, 1.1].map((share) => refusals(() => readIslands(cc, 3, 1, share))),
      refusals(() => readIslands(cc, 2, 1, 1)),
    ];
    say('AS1859_ISLAND_INPUT_REFUSES_BAD_FLOORS_AND_LABEL_GRID',
      read.candidates.join(',') === '1,2' && read.floor === 1 && bad.every((error) => error?.problems[0].code === 'ASSEMBLE_ISLAND_INPUT'),
      bad.map(codes).join(', '), 'Two equal islands both meet the floor at a share of one. A missing label or invalid share cannot establish ownership.');
  }
  {
    const painting = newRaster(2, 2);
    painting.data.fill(255);
    const image = newRaster(1, 1);
    image.data.set([0, 0, 0, 255]);
    const record: PartRecord = { name: 'ink', from: 'full:ink', x: 1, y: 0, w: 1, h: 1, opaque_px: 1,
      projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
    const part = (x: number, y: number): PlacedPart => ({ image, record: { ...record, x, y } });
    const placed = [part(1, 0)];
    const canvas = recomposite(placed, 2, 2);
    const edgeHole = uncoveredHoles(canvas, painting, [part(0, 0), part(2, 0)]);
    const pinPainting = newRaster(5, 5);
    pinPainting.data.fill(255);
    pinPainting.data.set([0, 0, 0, 255], (2 * 5 + 2) * 4);
    const ring = newRaster(3, 3);
    ring.data.fill(255);
    ring.data[4 * 4 + 3] = 0;
    const pinholes = measurePinholes(pinPainting, [
      { image: ring, record: { ...record, x: 1, y: 1, w: 3, h: 3 } },
      part(7, 1), // Linear indexing would incorrectly fill (2,2).
    ]);
    const errors = [
      refusals(() => errorMask({ ...painting, width: 1, height: 4 }, painting)),
      refusals(() => errorMask({ ...painting, data: painting.data.slice(1) }, painting)),
      refusals(() => errorMask(painting, painting, Uint8Array.of(1))),
      refusals(() => errorMask(painting, painting, null, NaN)),
      refusals(() => coveredMask(Array<PlacedPart>(1), 2, 2)),
      refusals(() => recomposite([part(Infinity, 0)], 2, 2)),
      refusals(() => coveredMask([], Number.MAX_SAFE_INTEGER, 2)),
      refusals(() => coveredMask([{ image, record: { ...record, w: 2 } }], 2, 2)),
    ];
    say('AS1859_RECOMPOSITE_CLIPS_AND_REFUSES_BAD_GRIDS',
      coveredMask(placed, 2, 2).join(',') === '0,1,0,0' && errorMask(canvas, painting).join(',') === '0,1,0,0' &&
      coveredMask([part(2, 0), part(-1, 1)], 2, 2).every((covered) => covered === 0) &&
      edgeHole.count === 1 && edgeHole.holes[0].borders.length === 1 && edgeHole.holes[0].borders[0].px === 1 &&
      pinholes.length === 1 && pinholes[0].px === 1 && pinholes[0].x === 2 && pinholes[0].y === 2 &&
      errors.every((error) => error?.problems[0].code === 'ASSEMBLE_RECOMPOSITE_GRID'),
      errors.map(codes).join(', '), 'Coverage and compositing agree on the clipped box. Missing pixels, invalid dimensions and unsafe offsets cannot produce a good score.');
  }
  {
    const patch: Patch = { name: 'ink', box: [0, 0, 1, 1], alpha: 'box', draw: 'front' };
    const image = newRaster(1, 1);
    image.data.set([11, 22, 33, 0]);
    const good = cutPatch(patch, image, null);
    const malformed: unknown[] = [Object.create(patch), { ...patch, alpha: true }, ...[
      undefined, [, 0, 1, 1], [0, 0, 1, 1, 2], [0, 0, 0, 1], [0, 0, 2, 1],
      [NaN, 0, 1, 1], [Infinity, 0, 1, 1], [0, 0, -Infinity, 1],
    ].map(box => ({ ...patch, box }))];
    const errors = malformed.map(q => refusals(() => cutPatch(q as Patch, image, null)));
    const short = refusals(() => cutPatch(patch, { ...image, data: image.data.slice(0, 2) }, null));
    const mask = refusals(() => cutPatch({ ...patch, alpha: 'silhouette' }, image, newMask(2, 1)));
    say('AS1833_PATCH_PIXEL_INPUTS',
      good?.image.data.join(',') === '11,22,33,255' && cutPatch({ ...patch, alpha: 'silhouette' }, image, newMask(1, 1)) === null &&
      errors.every((e, i) => e?.problems[0].code === (i < 2 ? 'CONFIG_FIELD_TYPE' : 'ASSEMBLE_PATCH_BOX_INSIDE')) &&
      [short, mask].every(e => e?.problems[0].code === 'ASSEMBLE_RIG_SIZE'),
      [short, mask, ...errors].map(codes).join('; '), 'A one-pixel patch copies RGB. A valid empty silhouette yields no patch.');
  }
  {
    const refused = (code: string, run: () => unknown): boolean => {
      try { run(); } catch (error) {
        return error instanceof PartsError && error.problems.some(p => p.code === code);
      }
      return false;
    };
    const bones = [{ name: 'arm', parent: 'root', at: [0, 0] as [number, number] }];
    const places = bonePlaces(bones, { arm: [2, 3] });
    const limb = { segments: [{ bone: 'arm', part: 'arm', from: 'arms' }] };
    const sparse: [number, number] = [2, 3];
    Reflect.deleteProperty(sparse, '0');
    const line = limbPolyline(limb, places);
    say('AS1807_LIMB_POINTS', isDeepStrictEqual(line, [[0, 0], [2, 3]]) &&
      refused('ASSEMBLE_ALT_TIP_POINT', () => bonePlaces(bones, { arm: sparse })) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline(Object.create(limb), places)) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline({ segments: [] }, places)) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline({ segments: [Object.create(limb.segments[0])] }, places)),
      JSON.stringify(line), 'A placed bone supplies both endpoints. Inherited segments and holes cannot supply coordinates.');
    const frame = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    const red = { ...frame, data: new Uint8ClampedArray([9, 0, 0, 0]) };
    const heat = heatField([frame, red])[0];
    say('AS1807_HEAT_GRID', heat === 9 && breathHeat([frame, red], [frame, frame])[0] === 9 &&
      refused('CHECK_HEAT_GRID', () => heatField([{ ...frame, width: NaN }])) &&
      refused('CHECK_HEAT_GRID', () => heatField([frame, { ...red, data: new Uint8ClampedArray() }])) &&
      refused('CHECK_HEAT_GRID', () => breathHeat([frame], [frame, red])),
      `red delta ${heat}`, 'One changed channel contributes nine. Missing samples cannot establish zero movement.');
    const keys = [0, 1, 0, -1, 0].map((v, t) => ({ t, v: [v] }));
    const sine = readSine(keys, 4);
    say('AS1807_SINE_SAMPLES', sine?.period === 4 && sine.amp === 1 &&
      readSine(keys.map(k => Object.create(k)), 4) === null &&
      readSine(keys.map(k => k.t === 1 ? { ...k, t: NaN } : k), 4) === null,
      JSON.stringify(sine), 'Four quarter-cycle steps measure one cycle. Inherited or non-finite samples are unreadable.');
  }
}

export function runAssemblyPixelControls(
  say: FixtureCaseReporter,
  result: ReturnType<typeof assemble>,
  { codes, fixtureInput, refusals, temp }: Pick<AssembleSuiteDependencies, 'codes' | 'fixtureInput' | 'refusals' | 'temp'>,
): void {
  const covered = EXPECTED_PARTS.parts.reduce((s, p) => s + p.opaque_px, 0);
  const [W, H] = EXPECTED_PARTS.rig_size;
  const f = result.figures;
  const boxes = result.images.every(({ record, image }) => image.width === record.w && image.height === record.h);
  say(
    'AS02_RECOMPOSITE_FIGURES_COUNT_ONLY_THE_UNCOVERED_PAGE',
    boxes && f.errorPx === W * H - covered && f.uncoveredErrorPx === W * H - covered,
    `error px > 40: ${f.errorPx}, uncovered: ${f.uncoveredErrorPx}; the ${W}x${H} rig less the ${covered} opaque px of five disjoint parts is ${W * H - covered}; every PNG is its record's box: ${boxes}`,
    'on a flat painting every covered pixel ends within 1 level of it (the one refused part is recoloured by the seam override), so every error pixel is uncovered white page over the painting colour',
  );

  const ghostIn = newRaster(12, 12);
  const put = (x: number, y: number, a: number): void => ghostIn.data.set([9, 9, 9, a], (y * 12 + x) * 4);
  for (let i = 0; i < 40; i++) put(i % 8, Math.floor(i / 8), 255); // 40 px: kept (the floor is inclusive)
  for (let i = 0; i < 39; i++) put(i % 12, 6 + Math.floor(i / 12), 200); // 39 px, rows 6..9: dropped
  put(11, 0, 8); // alpha 8 is not "above 8": zeroed and not counted
  const cleaned = cleanGhosts(ghostIn);
  const kept = Array.from({ length: 144 }, (_, i) => cleaned.canvas.data[i * 4 + 3]).filter((a) => a > 0).length;
  say(
    'AS03_GHOST_CLEANUP_KEEPS_COMPONENTS_AT_THE_FLOOR_AND_ZEROES_THE_REST',
    cleaned.ghostPx === 39 && kept === 40 && cleaned.canvas.data[(0 * 12 + 11) * 4 + 3] === 0 && cleaned.canvas.data[0] === 9,
    `a 40-px and a 39-px component and one alpha-8 pixel -> ${kept} px kept, ghost ${cleaned.ghostPx}, the alpha-8 pixel's alpha ${cleaned.canvas.data[11 * 4 + 3]}`,
    'the 40-px floor is inclusive, a pixel of alpha 8 or less is cleared without being counted as a ghost, colour is untouched — each is a line of assemble_parts.py clean() that a plausible rewrite gets wrong',
  );

  const framed = temp('assemble-framed');
  try {
    writeRun(join(framed, 'full'), FRAMED_FULL);
    writeRun(join(framed, 'head'), FRAMED_HEAD);
    writeFileSync(join(framed, 'painting.png'), encodePngBytes(framedPainting()));
    writeFileSync(join(framed, 'config.json'), JSON.stringify(assembleConfig({ plan: FRAMED_PLAN, extend: [] })));
    const input = fixtureInput(framed);
    const faithful = assemble({ ...input, seamRule: 'near-white' });
    const sil = assemble({ ...input, seamRule: 'silhouette' });
    const seam = (r: typeof faithful, name: string): number => r.parts.parts.find((p) => p.name === name)?.seam_override_px ?? -1;
    const [hole0, hole1, line0, line1] = [seam(faithful, 'topwear'), seam(sil, 'topwear'), seam(faithful, 'bottomwear'), seam(sil, 'bottomwear')];
    say(
      'AS04_THE_SILHOUETTE_RULE_REPAIRS_A_NEAR_WHITE_PIXEL_INSIDE_THE_FIGURE_AND_KEEPS_THE_REFERENCE_RULE',
      hole0 === 0 && hole1 === 64 && line0 > 0 && line1 >= line0 && faithful.figures.errorPx - sil.figures.errorPx === 64 + (line1 - line0) && faithful.figures.uncoveredErrorPx === sil.figures.uncoveredErrorPx,
      `navy 8x8 over the white hole of a painted frame: recoloured ${hole0} (near-white rule) / ${hole1} (silhouette); Z over a painted line the silhouette's opening removes: ${line0} / ${line1}; error px ${faithful.figures.errorPx} -> ${sil.figures.errorPx}`,
      'the reference skips every near-white painting pixel, so See-through colour over a white garment is never repaired; the silhouette admits the enclosed hole, still admits every painted pixel the reference did (a replacement rule would drop the thin line), and leaves the page round the figure protected',
    );
  } finally {
    rmSync(framed, { recursive: true, force: true });
  }

  // A full run at k = 2 samples run x / 2, so rig column 29 reads run 14.5.
  // Run columns 0..15 hold red 100 and 16.. hold 200, all opaque. cv2's
  // bicubic weights at a 0.5 fraction are (-0.09375, 0.59375, 0.59375,
  // -0.09375): taps 13..16 = 100, 100, 100, 200 give 90.625 -> 90, and column 33
  // (run 16.5, taps 100, 200, 200, 200) gives 209.375 -> 209. Bilinear would
  // give 100 and 200.
  const stepFrame = checkGeometry({ sourceW: 64, sourceH: 64, resolution: 32, headBox: [0, 0, 32, 32], rigScale: 1 });
  const step = newRaster(32, 32);
  for (let i = 0; i < 32 * 32; i++) step.data.set([i % 32 < 16 ? 100 : 200, 0, 0, 255], i * 4);
  const warped = layerToRig(step, stepFrame, 'full');
  const red = (x: number): number => warped.data[(10 * warped.width + x) * 4];
  say(
    'AS10_AN_ENLARGING_RUN_IS_RESAMPLED_BICUBIC',
    red(29) === 90 && red(33) === 209 && red(20) === 100 && red(40) === 200,
    `rig columns 20, 29, 33, 40 read red ${red(20)}, ${red(29)}, ${red(33)}, ${red(40)}`,
    'the fixture above samples only at whole run pixels, where every filter agrees; this is the one place the filter choice (cubic for k >= 1, the reference\'s INTER_AREA, answered bilinear, below) is visible',
  );

  // belowCrop + growRim by hand on a 40x16 rig, crop line row 6 (probe row 4).
  // The head part is opaque on columns 2..3, rows 0..5, so the seed band is
  // columns 0..15. The extra layer has three components below the line:
  // A (columns 4..5, rows 6..9) touches the seed rows inside the band; B
  // (columns 30..31, rows 6..9) touches them outside it; C (columns 8..9,
  // rows 12..15) is inside the band but never reaches rows 6..11. So sel = A,
  // 8 px. Its 3x3 dilation is columns 3..6, rows 5..10 = 24 px, less A (8) and
  // less (3, 5), where the head part is already opaque = 15; a front part over
  // column 6 takes 6 more, so the rim is 9.
  const bw = 40;
  const bh = 16;
  const opaqueAt = (r: Raster, cells: Array<[number, number, number, number]>): void => {
    for (const [x0, y0, x1, y1] of cells) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set([...C, 255], (y * bw + x) * 4);
  };
  const headPart = newRaster(bw, bh);
  opaqueAt(headPart, [[2, 0, 4, 6]]);
  const extra = newRaster(bw, bh);
  opaqueAt(extra, [[4, 6, 6, 10], [30, 6, 32, 10], [8, 12, 10, 16]]);
  const sel = belowCrop(headPart, extra, 6);
  const selPx = Array.from(sel.data).reduce((a, b) => a + b, 0);
  const front = newMask(bw, bh);
  for (let y = 0; y < bh; y++) front.data[y * bw + 6] = 1;
  const painting = newRaster(bw, bh);
  opaqueAt(painting, [[0, 0, bw, bh]]);
  const withSel: Raster = { width: bw, height: bh, data: new Uint8ClampedArray(headPart.data) };
  for (let p = 0; p < bw * bh; p++) if (sel.data[p] === 1) withSel.data.set(extra.data.subarray(p * 4, p * 4 + 4), p * 4);
  const rim = growRim(withSel, sel, painting, front);
  say(
    'AS11_BELOW_CROP_TAKES_WHOLE_SEEDED_COMPONENTS_AND_THE_RIM_STAYS_OFF_FRONT_PARTS',
    selPx === 8 && sel.data[6 * bw + 4] === 1 && sel.data[6 * bw + 30] === 0 && sel.data[12 * bw + 8] === 0 && rim === 9,
    `sel ${selPx} px (component A only: B at column 30 ${sel.data[6 * bw + 30] === 1 ? 'taken' : 'left'}, C below the seed rows ${sel.data[12 * bw + 8] === 1 ? 'taken' : 'left'}); rim ${rim} px`,
    'the flat fixture keeps every later part away from its rim and has one component, so the two rules it cannot see — the seed column band and the front exclusion — are held here',
  );

  // The visibility counts, in both projection rules, on the thin-strip fixture (derived in fixtures/assemble_fixture.ts).
  const strip = temp('assemble-strip');
  try {
    writeRun(join(strip, 'full'), STRIP_FULL);
    writeRun(join(strip, 'head'), FRAMED_HEAD);
    writeFileSync(join(strip, 'painting.png'), encodePngBytes(flatPainting()));
    writeFileSync(join(strip, 'config.json'), JSON.stringify(assembleConfig({ plan: STRIP_PLAN, extend: [] })));
    const input = fixtureInput(strip);
    const seen: string[] = [];
    let exact = true;
    for (const rule of PROJECT_RULES) {
      const res = assemble({ ...input, seamRule: 'near-white', projectRule: rule });
      for (const p of res.parts.parts) {
        const got: [number, number, number, number] = [p.visible_px ?? -1, p.occluded_px ?? -1, p.source_px_taken, p.visible_not_projected_px ?? -1];
        const want = STRIP_EXPECTED[rule][p.name];
        if (want === undefined || got.join(',') !== want.join(',') || (p.visible_px ?? -1) + (p.occluded_px ?? -1) !== p.opaque_px) exact = false;
        seen.push(`${rule} ${p.name} vis/occ/taken/unproj ${got.join('/')}`);
      }
    }
    const fixtureAddsUp = result.parts.parts.every((p) => (p.visible_px ?? -1) + (p.occluded_px ?? -1) === p.opaque_px && (p.visible_not_projected_px ?? Infinity) <= (p.visible_px ?? -1));
    say(
      'AS12_A_THIN_VISIBLE_STRIP_IS_UNPROJECTED_UNDER_CORE_AND_PROJECTED_UNDER_VISIBLE',
      exact && seen.length === 4 && fixtureAddsUp,
      `${seen.join('; ')}; visible + occluded = opaque on every part of both fixtures: ${fixtureAddsUp && exact}`,
      "issue #9: a part a few pixels wide has no eroded core, so under the reference's rule every visible pixel of it counts as synthesis; --project visible keeps the erosion only along a rim with a layer in front (topwear's 120 px beside the strip) and takes the rest",
    );
  } finally {
    rmSync(strip, { recursive: true, force: true });
  }

  // The identity refusals, fired by forged masks: visibilityCounts is the one place the counts are made.
  const forgePart = newRaster(4, 4);
  for (let p = 0; p < 8; p++) forgePart.data[p * 4 + 3] = 255; // rows 0..1 opaque
  const visOk = newMask(4, 4);
  for (let p = 0; p < 8; p++) visOk.data[p] = 1;
  const projOk = newMask(4, 4);
  projOk.data[0] = 1;
  const green = refusals(() => visibilityCounts('forge', forgePart, visOk, projOk));
  const visLeak = newMask(4, 4);
  visLeak.data.set(visOk.data);
  visLeak.data[12] = 1; // a transparent pixel marked visible
  const projHidden = newMask(4, 4);
  projHidden.data[0] = 1;
  projHidden.data[9] = 1; // projected, but not in the visible mask
  const leak = refusals(() => visibilityCounts('forge "leak"', forgePart, visLeak, projOk));
  const hidden = refusals(() => visibilityCounts('forge "hidden"', forgePart, visOk, projHidden));
  const leakLine = leak?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
  const hiddenLine = hidden?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
  say(
    'AS13_A_FORGED_MASK_BREAKS_A_COUNT_IDENTITY_AND_IS_REFUSED_BY_NAME',
    green === null && leakLine !== undefined && leakLine.detail.includes('visible 9 + occluded 0 = 9, opaque (alpha above 8) 8') && hiddenLine !== undefined && hiddenLine.detail.includes('1 of 2 projected pixel(s) are not visible'),
    `true masks -> ${green === null ? 'counted' : codes(green)}; a transparent pixel in the visible mask -> ${leakLine === undefined ? codes(leak) : `${leakLine.code}: ${leakLine.object} — ${leakLine.detail}`}; a projected pixel outside it -> ${hiddenLine === undefined ? codes(hidden) : `${hiddenLine.code}: ${hiddenLine.detail}`}`,
    'visible + occluded = opaque and projected within visible hold by construction; a mask that escaped its definition is a bug, so it stops the stage rather than printing a count nobody can reason about',
  );

  // Issue #25: a planted gap between two parts is listed as a hole with its box and both parts; flush parts list none.
  {
    const G = 32;
    const paint = newRaster(G, G);
    paint.data.fill(255);
    for (let y = 4; y < 28; y++) for (let x = 4; x < 28; x++) paint.data.set([...C, 255], (y * G + x) * 4);
    const part = (name: string, x0: number, y0: number, x1: number, y1: number, rgb: readonly number[], pin: ReadonlyArray<[number, number]> = []): PlacedPart => {
      const image = newRaster(x1 - x0, y1 - y0);
      for (let p = 0; p < image.width * image.height; p++) image.data.set([...rgb, 255], p * 4);
      for (const [x, y] of pin) image.data[((y - y0) * image.width + (x - x0)) * 4 + 3] = 0;
      const record = { name, from: 'full:legwear', x: x0, y: y0, w: x1 - x0, h: y1 - y0, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
      return { record, image };
    };
    const measure = (ps: PlacedPart[]): ReturnType<typeof measureRecomposite> => measureRecomposite(recomposite(ps, G, G), paint, ps);
    // The legs [4, 15) and [17, 28) x [4, 28): the gap is columns 15..16, rows 4..27 = 2 x 24 = 48 px, and each leg's
    // column beside it (14, and 17) touches it on all 24 rows, so each borders it by 24 px; equal counts keep plan order.
    const gap = measure([part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C)]);
    const flush = measure([part('leg_l', 4, 4, 16, 28, C), part('leg_r', 16, 4, 28, 28, C)]);
    // Six single pixels punched out of the left leg at column 6, rows 6, 9, …, 21: seven holes; the largest five are the gap,
    // then the four topmost pinholes, each bordered by the 8 leg pixels round it.
    const pins: Array<[number, number]> = [6, 9, 12, 15, 18, 21].map((y) => [6, y]);
    const pinned = measure([part('leg_l', 4, 4, 15, 28, C, pins), part('leg_r', 17, 4, 28, 28, C)]);
    // A 4x4 patch in a wrong colour over the right leg: covered, and more than 40 off — blue in the map, not a hole.
    const patched = [part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C), part('patch', 20, 8, 24, 12, [250, 250, 250])];
    const withPatch = measure(patched);
    const map = recompositeErrorMap(recomposite(patched, G, G), paint, patched);
    const count = (rgb: readonly number[]): number => {
      let n = 0;
      for (let p = 0; p < G * G; p++) if (map.data[p * 4] === rgb[0] && map.data[p * 4 + 1] === rgb[1] && map.data[p * 4 + 2] === rgb[2]) n++;
      return n;
    };
    // luma of C = trunc((299*100 + 587*60 + 114*40 + 500) / 1000) = 70 -> 192 + 17 = 209; of white 255 -> 192 + 63 = 255.
    const hole = gap.holes[0];
    const listedPins = pinned.holes.slice(1).map((h) => `${h.x},${h.y} ${h.px}:${h.borders.map((b) => `${b.part}${b.px}`).join('')}`);
    const lines = holeLines(gap);
    say(
      'AS14_A_PLANTED_GAP_IS_LISTED_WITH_ITS_BOX_AND_BOTH_PARTS_AND_FLUSH_PARTS_LIST_NONE',
      gap.uncoveredErrorPx === 48 &&
        gap.holeCount === 1 &&
        JSON.stringify(hole) === JSON.stringify({ px: 48, x: 15, y: 4, w: 2, h: 24, borders: [{ part: 'leg_l', px: 24 }, { part: 'leg_r', px: 24 }] }) &&
        lines.join('|') === 'uncovered holes (8-connected): 1|  uncovered hole 1: 48 px at 15,4 2x24 (between "leg_l" 24 px, "leg_r" 24 px)' &&
        flush.uncoveredErrorPx === 0 &&
        flush.holeCount === 0 &&
        flush.holes.length === 0 &&
        pinned.holeCount === 7 &&
        pinned.holes.length === HOLES_LISTED &&
        pinned.uncoveredErrorPx === 54 &&
        pinned.holes[0].px === 48 &&
        listedPins.join(' ') === '6,6 1:leg_l8 6,9 1:leg_l8 6,12 1:leg_l8 6,15 1:leg_l8' &&
        withPatch.errorPx === 48 + 16 &&
        withPatch.uncoveredErrorPx === 48 &&
        withPatch.holeCount === 1 &&
        count(MAP_UNCOVERED) === 48 &&
        count(MAP_MISMATCHED) === 16 &&
        count([209, 209, 209]) === 24 * 24 - 48 - 16 &&
        count([255, 255, 255]) === G * G - 24 * 24 &&
        map.data.every((v, i) => i % 4 !== 3 || v === 255),
      `gap: ${lines.join(' / ')}; flush: ${flush.holeCount} hole(s), ${flush.uncoveredErrorPx} uncovered px; six pinholes: ${pinned.holeCount} holes, ${pinned.holes.length} listed, then ${listedPins.join(', ')}; a wrong-colour patch: error ${withPatch.errorPx}, uncovered ${withPatch.uncoveredErrorPx}; map red ${count(MAP_UNCOVERED)}, blue ${count(MAP_MISMATCHED)}, figure grey 209 ${count([209, 209, 209])}, page 255 ${count([255, 255, 255])}`,
      "issue #25: See-through split a skirt into two legs, and the space between them was in no layer; the count said 7671 and nothing said where. The box, the two parts and the red in the map are the where — and a fixture with no gap must list nothing, or the list is noise",
    );
  }
}
