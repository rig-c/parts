import { type FloatImage, warpAffine } from '../../src/raster/index.ts';
import { counter, section, threw } from '../support.ts';

export function runWarpSuite(): number {
  section('raster: warpAffine');
  const { say, bad } = counter();
  const src: FloatImage = { width: 6, height: 1, channels: 1, data: Float32Array.from([0, 10, 20, 30, 40, 50]) };
  const half = Array.from(warpAffine(src, { sx: 1, sy: 1, tx: 0.5, ty: 0 }, 8, 1, 'bilinear').data).join(',');
  say(
    'WA01_A_HALF_PIXEL_SHIFT_AVERAGES_NEIGHBOURS_AND_READS_ZERO_OUTSIDE',
    half === '0,5,15,25,35,45,25,0',
    `[0..50 step 10] moved right by half a pixel -> ${half}; x=0 mixes the border 0 with 0, x=6 mixes 50 with the border`,
    'cv2 samples dst x at src (x - tx) / sx with no half-pixel offset, and a tap outside the image reads the border value and still carries weight',
  );

  const doubled = Array.from(warpAffine(src, { sx: 2, sy: 1, tx: 0, ty: 0 }, 8, 1, 'bilinear').data).join(',');
  say(
    'WA02_SCALE_TWO_SAMPLES_EVERY_HALF_PIXEL',
    doubled === '0,5,10,15,20,25,30,35',
    `scale 2 -> ${doubled}`,
    'the rig-space warp of every layer is a scale and a translation, so this is the op the assembler stands on',
  );

  const tiny = Array.from(warpAffine(src, { sx: 1, sy: 1, tx: 0.01, ty: 0 }, 6, 1, 'bilinear').data).join(',');
  say(
    'WA03_POSITIONS_ARE_ROUNDED_TO_ONE_32ND_OF_A_PIXEL_LIKE_CV2',
    tiny === '0,10,20,30,40,50',
    `a shift of a hundredth of a pixel -> ${tiny}; it rounds to 0 of cv2's 32 sub-pixel steps, so cv2 returns the input where exact bilinear would print 9.9 at x=1`,
    "the 1/32 quantisation is cv2's, and reproducing it is what makes the port agree with cv2 to 3.1e-5 rather than to a tenth of a level",
  );

  // The same map on both axes: step 15.4/1024 px per output pixel, offset
  // 0.4/1024 px. Along x cv2 rounds the two to fixed point SEPARATELY (0 + 15
  // = 15 units, +16 = 31, under one 1/32 step), along y it rounds their SUM
  // once (round(15.8) = 16, +16 = 32, exactly one step). So on a ramp of 32
  // per pixel output 1 reads 0 along x and 1 along y.
  const step = 15.4 / 1024;
  const scale = 1 / step;
  const shift = -(0.4 / 1024) * scale;
  const rampX: FloatImage = { width: 3, height: 1, channels: 1, data: Float32Array.from([0, 32, 64]) };
  const rampY: FloatImage = { width: 1, height: 3, channels: 1, data: Float32Array.from([0, 32, 64]) };
  const alongX = warpAffine(rampX, { sx: scale, sy: 1, tx: shift, ty: 0 }, 2, 1, 'bilinear').data[1];
  const alongY = warpAffine(rampY, { sx: 1, sy: scale, tx: 0, ty: shift }, 1, 2, 'bilinear').data[1];
  say(
    'WA05_X_ROUNDS_OFFSET_AND_STEP_APART_AND_Y_ROUNDS_THEIR_SUM_LIKE_CV2',
    alongX === 0 && alongY === 1,
    `the same map read along x -> ${alongX}, along y -> ${alongY}; cv2's arithmetic gives 0 and 1`,
    'measured while porting: using one rule for both axes moved samples by up to 6.3 levels over 84,508 samples against cv2 4.13; this is the smallest input that tells the two rules apart',
  );

  const singular = threw(() => warpAffine(src, { sx: 0, sy: 1, tx: 0, ty: 0 }, 2, 1, 'bilinear'));
  say(
    'WA04_A_SINGULAR_SCALE_IS_REFUSED',
    singular !== null && singular.includes('singular'),
    `scale 0: ${singular ?? 'accepted'}`,
    'a zero scale has no inverse; cv2 would hand back the border everywhere',
  );

  // The 1/4 and 3/4 phases have reversed taps: [-27,225,67,-9]/256
  // and [-9,67,225,-27]/256. The half phase is [-3,19,19,-3]/32.
  // An impulse of 8192 leaves just the product of the tap numerators.
  const impulses: FloatImage = { width: 4, height: 4, channels: 2, data: new Float32Array(32) };
  impulses.data[0] = 8192;
  impulses.data[(2 * 4 + 2) * 2 + 1] = 8192;
  const phases = warpAffine(impulses, { sx: 2, sy: 1, tx: -2.5, ty: -0.5 }, 3, 5, 'bicubic').data;
  const expected = [
    -513, -201, -171, -675, 0, -675,
    81, 1273, 27, 4275, 0, 4275,
    0, 1273, 0, 4275, 0, 4275,
    0, -201, 0, -675, 0, -675,
    0, 0, 0, 0, 0, 0,
  ];
  say(
    'WA06_BICUBIC_PHASES_PRESERVE_BORDER_TAPS_AND_CHANNELS',
    phases.length === expected.length && expected.every((v, i) => Object.is(phases[i], v)),
    `paired impulses at x=1.25,1.75,2.25 and y=0.5 through 4.5 give ${phases}; expected ${expected}`,
    'quarter, three-quarter and half cubic tap products, with zero outside the image',
  );

  // The inverse y scale overflows. At y=0 the phase is NaN, so even a
  // zero horizontal sum times its weight is NaN. From y=1 all y taps are skipped.
  const overflow = warpAffine(src, { sx: 1, sy: Number.MIN_VALUE, tx: 5, ty: 0 }, 1, 5, 'bicubic').data;
  say(
    'WA07_BICUBIC_OVERFLOWED_PHASE_PROPAGATES_NAN',
    overflow.length === 5 && Number.isNaN(overflow[0]) && overflow.subarray(1).every(v => Object.is(v, 0)),
    `finite subnormal y scale with all horizontal taps outside gives ${overflow}; expected NaN,0,0,0,0`,
    'an indeterminate cubic phase retains NaN weights, even when every horizontal tap is outside the image',
  );

  // The middle horizontal taps give 19 and -19 + 19 * 2^-25. Both middle
  // vertical taps weigh 19/32, so the result after cancellation is 361 * 2^-30.
  const cancellation: FloatImage = { width: 4, height: 4, channels: 1, data: new Float32Array(16) };
  cancellation.data[5] = 32;
  cancellation.data[9] = -32;
  cancellation.data[10] = 2 ** -20;
  const residual = warpAffine(cancellation, { sx: 1, sy: 1, tx: -1.5, ty: -1.5 }, 1, 5, 'bicubic').data[0];
  const expectedResidual = 361 * 2 ** -30;
  say(
    'WA08_BICUBIC_CACHED_ROWS_RETAIN_CANCELLATION_RESIDUAL',
    residual === expectedResidual,
    `opposing horizontal sums leave ${residual}; expected ${expectedResidual}`,
    'rounding the cached horizontal sums to float32 before the vertical taps would erase the residual',
  );
  return bad();
}
