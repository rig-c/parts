import { newRaster, resize } from '../../src/raster/index.ts';
import { px, rgba } from '../raster-fixtures.ts';
import { counter, section, threw } from '../support.ts';

/** Lanczos-3 weights for one output sample, straight from the definition in float64 — the hand computation. */
function lanczosByHand(inSize: number, outSize: number, o: number): Array<[number, number]> {
  const scale = inSize / outSize;
  const fs = Math.max(scale, 1);
  const centre = (o + 0.5) * scale;
  const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  const taps: Array<[number, number]> = [];
  for (let i = 0; i < inSize; i++) {
    const x = (i + 0.5 - centre) / fs;
    if (x >= -3 && x < 3) taps.push([i, sinc(x) * sinc(x / 3)]);
  }
  const total = taps.reduce((a, [, w]) => a + w, 0);
  return taps.map(([i, w]) => [i, w / total]);
}

export function runResizeSuite(): number {
  section('raster: resize');
  const { say, bad } = counter();

  const checker = rgba(2, 2, [
    [0, 0, 0, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    [0, 0, 0, 255],
  ]);
  const one = resize(checker, 1, 1, 'area');
  const faint = resize(
    rgba(2, 2, [
      [0, 0, 0, 255],
      [1, 1, 1, 255],
      [1, 1, 1, 255],
      [0, 0, 0, 255],
    ]),
    1,
    1,
    'area',
  );
  say(
    'RS01_AREA_ON_A_2X2_CHECKER_IS_THE_MEAN_ROUNDED_THE_WAY_CV2_ROUNDS_IT',
    px(one, 0, 0).join(',') === '128,128,128,255' && px(faint, 0, 0)[0] === 1,
    `1x1 of a 0/255 checker -> ${px(one, 0, 0).join(',')} (mean 127.5); of a 0/1 checker -> ${px(faint, 0, 0)[0]} (mean 0.5). cv2's 2x2 path computes (sum + 2) >> 2, which rounds both halves UP — round-half-to-even would print 128 and 0`,
    'the exact mean of a checker is the one value every area filter must reproduce, and the .5 is where rounding rules part; the 0/1 checker is the case where they disagree, measured against cv2 4.13',
  );

  const three = rgba(3, 1, [
    [0, 0, 0, 255],
    [90, 90, 90, 255],
    [180, 180, 180, 255],
  ]);
  const two = resize(three, 2, 1, 'area');
  say(
    'RS02_AREA_AT_A_FRACTIONAL_FACTOR_WEIGHTS_BY_COVERAGE',
    px(two, 0, 0)[0] === 30 && px(two, 1, 0)[0] === 150,
    `[0, 90, 180] -> 2 px = [${px(two, 0, 0)[0]}, ${px(two, 1, 0)[0]}]; by hand (0*1 + 90*0.5)/1.5 = 30 and (90*0.5 + 180*1)/1.5 = 150`,
    'a reduction by 1.5 splits the middle pixel between both outputs; a box filter that snapped to whole pixels would print 45 and 180',
  );

  const up = threw(() => resize(three, 6, 1, 'area'));
  say(
    'RS03_AREA_REFUSES_AN_ENLARGEMENT_BY_NAME',
    up !== null && up.includes('reduction only'),
    `3x1 -> 6x1 with area: ${up ?? 'accepted'}`,
    'cv2 answers an enlarging INTER_AREA with a different filter; the port refuses rather than hand back one nobody asked for',
  );

  const flat = newRaster(3, 3);
  for (let i = 0; i < 9; i++) flat.data.set([77, 77, 77, 255], i * 4);
  const big = resize(flat, 7, 5, 'bicubic');
  const flatCount = Array.from({ length: 35 }, (_, i) => px(big, i % 7, Math.floor(i / 7)).join(',')).filter((v) => v === '77,77,77,255').length;
  say(
    'RS04_BICUBIC_KEEPS_A_FLAT_IMAGE_FLAT',
    flatCount === 35,
    `a flat 77 grey, 3x3 -> 7x5 with bicubic: ${flatCount} of 35 pixels are 77,77,77,255`,
    'cv2 quantises its cubic weights to 11 bits; weights that did not sum to 2048 would drift a flat image, which is the defect this catches',
  );

  const row = rgba(6, 1, [0, 40, 255, 255, 90, 0].map((v) => [v, v, v, 255]));
  let worst = 0;
  let samples = 0;
  for (const outSize of [3, 10]) {
    const r = resize(row, outSize, 1, 'lanczos3');
    for (let o = 0; o < outSize; o++) {
      const expect = lanczosByHand(6, outSize, o).reduce((a, [i, w]) => a + w * row.data[i * 4], 0);
      const clamped = Math.min(255, Math.max(0, Math.round(expect)));
      worst = Math.max(worst, Math.abs(r.data[o * 4] - clamped));
      samples++;
    }
  }
  say(
    'RS05_LANCZOS_AGREES_WITH_THE_DEFINITION_COMPUTED_BY_HAND',
    worst <= 1,
    `${samples} samples of a 6x1 row resized to 3 and to 10: largest difference from the rounded float64 definition ${worst} level(s); the tolerance is 1, for PIL's 22-bit fixed-point weights`,
    'the port reproduces PIL bit for bit (measured over 140,568 samples against Pillow 12.2.0); this is the check that needs no Pillow to run',
  );

  const bleed = rgba(2, 1, [
    [255, 0, 0, 0],
    [0, 0, 255, 255],
  ]);
  const m = px(resize(bleed, 1, 1, 'lanczos3'), 0, 0);
  say(
    'RS06_LANCZOS_PREMULTIPLIES_SO_A_TRANSPARENT_PIXELS_COLOUR_DOES_NOT_BLEED',
    m[0] === 0 && m[2] === 255 && m[3] === 128,
    `[transparent red, opaque blue] -> 1 px = ${m.join(',')}; premultiplied, the red carries no weight and the result is blue at half alpha`,
    'PIL premultiplies RGBA before resampling; a straight-alpha resample would print about 128,0,128 — a purple fringe on every part edge',
  );

  const same = px(resize(rgba(1, 1, [[200, 100, 50, 77]]), 1, 1, 'lanczos3'), 0, 0);
  say(
    'RS07_A_SAME_SIZE_LANCZOS_IS_A_COPY',
    same.join(',') === '200,100,50,77',
    `a translucent pixel resized to its own size -> ${same.join(',')}`,
    'PIL hands back a copy at the same size; running the premultiply round trip anyway quantises every translucent pixel (measured: 5,224 samples of one 45x53 raster moved)',
  );

  {
    const patch = rgba(2, 2, [
      [32, 0, 96, 7],
      [160, 255, 16, 88],
      [64, 255, 240, 129],
      [240, 0, 49, 250],
    ]);
    // The centre of 3x3 puts half the weight on each source pixel per axis.
    const centre = px(resize(patch, 3, 3, 'bicubic'), 1, 1).join(',');
    // At the top-left of 4x4, each source coordinate is -1/4. Keys' four
    // weights are [-9, 67, 225, -27] / 256. Clamping folds the first three
    // onto source index 0, giving [283, -27] / 256 on both axes.
    const corner = px(resize(patch, 4, 4, 'bicubic'), 0, 0).join(',');
    say(
      'RS08_BICUBIC_COMBINES_SIGNED_TAPS_BEFORE_ROUNDING_RGBA',
      centre === '124,128,100,119' && corner === '16,0,88,0',
      `centre ${centre} (rounded channel means 124,128,100,119); corner ${corner} (edge-replicated 16,0,88,0)`,
      'the centre checks half-step rounding; the asymmetric corner exposes a lost negative tap and clips the negative green and alpha sums',
    );
  }
  return bad();
}
