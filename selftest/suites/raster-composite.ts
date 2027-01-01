import { alphaComposite, crop, newRaster, pad } from '../../src/raster/index.ts';
import { px, rgba } from '../raster-fixtures.ts';
import { counter, section, threw } from '../support.ts';

export function runCompositeSuite(): number {
  section('raster: alphaComposite, crop, pad');
  const { say, bad } = counter();
  const blue = rgba(1, 1, [[0, 0, 255, 255]]);
  const over = px(alphaComposite(blue, rgba(1, 1, [[255, 0, 0, 128]])), 0, 0);
  say(
    'AC01_HALF_RED_OVER_BLUE_IS_PILS_INTEGER_ANSWER',
    over.join(',') === '128,0,127,255',
    `alpha 128 red over opaque blue -> ${over.join(',')}; by hand in PIL's arithmetic coef1 = 128*255*255*128/65025 = 16384, red = ((255*16384 + 16384) through the /255 shift) >> 7 = 128, blue 127`,
    "Image.alpha_composite is what the reference recomposes and seam-checks with, so the port's composite has to be PIL's to the level",
  );

  const kept = px(alphaComposite(blue, rgba(1, 1, [[9, 9, 9, 0]])), 0, 0);
  const small = rgba(2, 2, [
    [1, 1, 1, 255],
    [2, 2, 2, 255],
    [3, 3, 3, 255],
    [4, 4, 4, 255],
  ]);
  const offside = alphaComposite(newRaster(2, 2), small, 1, 1);
  say(
    'AC02_A_TRANSPARENT_SOURCE_LEAVES_THE_DESTINATION_AND_AN_OFFSET_IS_CLIPPED',
    kept.join(',') === '0,0,255,255' && px(offside, 1, 1).join(',') === '1,1,1,255' && px(offside, 0, 0)[3] === 0,
    `transparent over blue -> ${kept.join(',')}; a 2x2 placed at (1,1) on a 2x2 puts its first pixel at (1,1) and nothing at (0,0)`,
    'a composite that wrote the transparent source colour would tint every seam',
  );

  const out = threw(() => crop(small, 1, 1, 2, 2));
  const padded = pad(crop(small, 1, 0, 1, 2), 1, 0, 0, 1, [7, 7, 7, 7]);
  say(
    'AC03_CROP_REFUSES_A_WINDOW_OUTSIDE_AND_PAD_PLACES_THE_SOURCE',
    out !== null && out.includes('outside') && padded.width === 2 && padded.height === 3 && px(padded, 1, 0).join(',') === '2,2,2,255' && px(padded, 0, 0).join(',') === '7,7,7,7',
    `crop 1,1 2x2 of a 2x2: ${out ?? 'accepted'}; the right column padded left 1 and bottom 1 is ${padded.width}x${padded.height} with the source at (1,0)`,
    'PIL pads an out-of-range crop with zeros; the port refuses, because a part box outside its layer is a measurement error, not an edge',
  );

  const clippedSource = rgba(5, 4, Array.from({ length: 20 }, () => [201, 202, 203, 255]));
  clippedSource.data.set([91, 92, 93, 0, 90, 80, 70, 255, 200, 220, 240, 102], (5 + 1) * 4);
  clippedSource.data.set([11, 12, 13, 0, 41, 42, 43, 77, 71, 72, 73, 0], (10 + 1) * 4);
  const clippedDest = rgba(3, 2, [
    [7, 8, 9, 0],
    [10, 20, 30, 255],
    [100, 120, 140, 85],
    [21, 22, 23, 180],
    [1, 2, 3, 0],
    [61, 62, 63, 0],
  ]);
  // At alpha 102 over 85, the colour weights are 2/3 source and 1/3 destination.
  const clippedExpected = [
    7, 8, 9, 0, 90, 80, 70, 255, 167, 187, 207, 153,
    21, 22, 23, 180, 41, 42, 43, 77, 61, 62, 63, 0,
  ].join(',');
  const clipped = alphaComposite(clippedDest, clippedSource, -1, -1);
  const shifted = alphaComposite(clippedDest, clippedSource, 0, -1);
  say(
    'AC04_CLIPPED_OVER_USES_THE_OVERLAP_AND_PIL_WEIGHTS',
    clipped.width === 3 && clipped.height === 2
      && clipped.data.join(',') === clippedExpected && shifted.data.join(',') !== clippedExpected,
    `over at (-1,-1): ${clipped.data.join(',')}; planted offset (0,-1): ${shifted.data.join(',')}`,
    'clipping on all four sides keeps the original row stride and all straight-alpha cases',
  );

  const a = [31, 32, 33, 34];
  const b = [41, 42, 43, 44];
  const c = [51, 52, 53, 54];
  const d = [61, 62, 63, 64];
  const padSource = rgba(2, 2, [a, b, c, d]);
  const padFill = [-9, 2.5, 3.5, 300] as const;
  const f = [0, 2, 4, 255]; // Clamp both extremes and round half values to even.
  const padExpected = [
    f, f, f, f, f,
    f, a, b, f, f,
    f, c, d, f, f,
    f, f, f, f, f,
  ].flat().join(',');
  const frame = pad(padSource, 1, 1, 2, 1, padFill);
  const shiftedFrame = pad(padSource, 2, 1, 1, 1, padFill);
  say(
    'AC05_PAD_REPEATS_ONE_CLAMPED_RGBA_PIXEL_ON_ALL_BORDERS',
    frame.width === 5 && frame.height === 4
      && frame.data.join(',') === padExpected && shiftedFrame.data.join(',') !== padExpected,
    `pad makes ${frame.width}x${frame.height}; first border pixel ${px(frame, 0, 0).join(',')}; planted margins shift the source right`,
    'every border pixel gets the same clamped RGBA bytes and each source row starts at the left margin',
  );
  return bad();
}
