import { type FloatImage, gaussianBlur, gaussianKernel, gaussianKernelSize, newFloatImage } from '../../src/raster/index.ts';
import { counter, section, threw } from '../support.ts';

export function runBlurSuite(): number {
  section('raster: gaussianBlur');
  const { say, bad } = counter();
  const size = gaussianKernelSize(1);
  const k = gaussianKernel(size, 1);
  const sum = k.reduce((a, b) => a + b, 0);
  const expectCentre = 1 / Array.from({ length: size }, (_, i) => Math.exp(-((i - (size - 1) / 2) ** 2) / 2)).reduce((a, b) => a + b, 0);
  say(
    'BL01_SIGMA_ONE_IS_A_NINE_TAP_KERNEL_SUMMING_TO_ONE',
    size === 9 && Math.abs(sum - 1) < 1e-12 && Math.abs(k[(size - 1) / 2] - expectCentre) < 1e-15,
    `ksize ${size}, sum ${sum}, centre ${k[(size - 1) / 2]} against 1/sum(exp(-i^2/2)) = ${expectCentre}`,
    'cv2 derives ksize = round(8 sigma + 1) | 1 for a float image asked for (0, 0), which is how the reference feathers its projection mask',
  );

  const row: FloatImage = { width: 21, height: 1, channels: 1, data: new Float32Array(21) };
  row.data[10] = 1;
  const b = gaussianBlur(row, 1);
  const inner = k.every((w, i) => Math.abs(b.data[6 + i] - w) < 1e-7);
  const edge: FloatImage = { width: 21, height: 1, channels: 1, data: new Float32Array(21) };
  edge.data[0] = 1;
  const e = gaussianBlur(edge, 1);
  const c = (size - 1) / 2;
  say(
    'BL02_AN_IMPULSE_BLURS_TO_THE_KERNEL_AND_THE_EDGE_REFLECTS_WITHOUT_REPEATING',
    inner && Math.abs(e.data[0] - k[c]) < 1e-7 && Math.abs(e.data[1] - k[c - 1]) < 1e-7,
    `an impulse mid-row returns the kernel tap for tap; an impulse at x=0 returns ${e.data[0]} at x=0 (the centre tap ${k[c]}) and ${e.data[1]} at x=1 (${k[c - 1]})`,
    `BORDER_REFLECT_101 does not repeat the edge sample; plain REFLECT would read x=0 twice and put centre + neighbour (${k[c] + k[c - 1]}) at x=0, which is the mutant this separates`,
  );

  const zero = threw(() => gaussianBlur(row, 0));
  say(
    'BL03_A_NON_POSITIVE_SIGMA_IS_REFUSED',
    zero !== null && zero.includes('sigma 0'),
    `sigma 0: ${zero ?? 'accepted'}`,
    'cv2 derives sigma from ksize when sigma is 0; the port has no such call site, so it refuses rather than guess',
  );

  const corners = newFloatImage(11, 13, 2);
  const last = corners.data.length - 1;
  corners.data[0] = 1;
  corners.data[last] = -2;
  const blurred = gaussianBlur(corners, 1).data;
  const matchesCorners = (values: Float32Array): boolean => values.every((value, i) => {
    const channel = i % corners.channels;
    const pixel = Math.floor(i / corners.channels);
    const x = pixel % corners.width;
    const y = Math.floor(pixel / corners.width);
    const dx = channel === 0 ? x : corners.width - 1 - x;
    const dy = channel === 0 ? y : corners.height - 1 - y;
    const amplitude = channel === 0 ? 1 : -2;
    const expected = dx <= c && dy <= c ? Math.fround(k[c - dx] * amplitude * k[c - dy]) : 0;
    return Object.is(value, expected);
  });
  const repeatedEdge = blurred.slice();
  const edgeWeight = k[c] + k[c + 1];
  repeatedEdge[last] = -2 * edgeWeight * edgeWeight;
  say(
    'BL04_CORNER_IMPULSES_MATCH_EACH_CHANNEL_AND_REJECT_A_REPEATED_EDGE',
    matchesCorners(blurred) && !matchesCorners(repeatedEdge),
    `opposite corners -> ${blurred[0]}, ${blurred[last]}; planted repeated far edge -> ${repeatedEdge[last]}`,
    'each corner impulse contributes one tap per axis within its radius; an edge-repeating border contributes a second tap at the corner',
  );

  const thin = newFloatImage(2, 1, 1);
  thin.data[0] = 1;
  const wideKernel = gaussianKernel(gaussianKernelSize(3), 3);
  const thinBlurred = gaussianBlur(thin, 3).data;
  const alternatingTaps = [0, 1].map((phase) => {
    const horizontal = wideKernel.reduce((s, tap, i) => s + tap * (i % 2 === phase ? 1 : 0), 0);
    return Math.fround(wideKernel.reduce((s, tap) => s + tap * horizontal, 0));
  });
  say(
    'BL05_A_WIDE_KERNEL_REPEATEDLY_REFLECTS_TWO_COLUMNS_AND_REUSES_THE_SINGLE_ROW',
    thinBlurred.every((value, i) => Object.is(value, alternatingTaps[i])),
    `2x1 with sigma 3 -> ${thinBlurred.join(', ')}; alternating horizontal taps -> ${alternatingTaps.join(', ')}`,
    'the horizontal radius is even, so the impulse occupies even taps at x=0 and odd taps at x=1; every vertical tap reads y=0',
  );
  return bad();
}
