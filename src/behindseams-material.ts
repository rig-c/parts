type RGB = [number, number, number];
interface Material { alpha: Float64Array; base: Float64Array; delta: Float64Array }
export const material = (n: number): Material => ({ alpha: new Float64Array(n), base: new Float64Array(n * 3), delta: new Float64Array(n * 3) });

/** The official callback supplies straight RGB, after tint, before composite byte rounding.
 * Accumulate deviations from the first colour: a constant colour has exactly zero
 * deviation at every alpha, including T=0. There is no epsilon or unpremultiplication
 * of the callback's already straight colour. */
export function add(m: Material, k: number, rgb: RGB, a: number): void {
  if (m.alpha[k] === 0) for (let c = 0; c < 3; c++) { m.base[3 * k + c] = rgb[c]; m.delta[3 * k + c] = 0; }
  for (let c = 0; c < 3; c++) m.delta[3 * k + c] = m.delta[3 * k + c] * (1 - a) + (rgb[c] - m.base[3 * k + c]) * a;
  m.alpha[k] = a + m.alpha[k] * (1 - a);
}
export function colour(m: Material, k: number): RGB {
  return [0, 1, 2].map(c => m.base[k * 3 + c] + m.delta[k * 3 + c] / m.alpha[k]) as RGB;
}
export function distance(m: Material, k: number, to: RGB): number {
  return Math.max(...[0, 1, 2].map(c => Math.abs((m.base[k * 3 + c] - to[c]) + m.delta[k * 3 + c] / m.alpha[k])));
}

export function overWhite(data: Uint8Array, q: number, c: number): number {
  return Math.round((data[q + c] * data[q + 3]) / 255 + 255 * (1 - data[q + 3] / 255));
}
