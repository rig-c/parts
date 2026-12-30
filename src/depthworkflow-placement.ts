import { alphaSupport, depthMapFail as fail, mapQuantile, type NumericMap } from './depthmaps.ts';
import { isPlacementScale, type Placement, placementScaleProblem } from './depthworkflow-recipe.ts';
import { PartsError, type Problem } from './errors.ts';
import type { PartSet } from './propose.ts';

type RoundPlacement = {
  sections: number;
  invertedSections: number;
  scale: number | null;
  iqr: [number, number] | null;
};
export interface PlacementSample {
  part: string;
  group: 'body';
  visibleCount: number;
  visibleFraction: number;
  rawMedian: number;
  rawP5: number;
  rawP95: number;
  reliefRatio: number | null;
  round?: RoundPlacement;
}

/** The projection uses the full silhouette for its axis and section widths,
 * and only pixels owned by this part for its regression ordinates. */
function roundPlacement(support: readonly number[], artWidth: number, valueAt: (i: number) => number | undefined, near: Placement['near']): RoundPlacement {
  let sx = 0, sy = 0;
  for (const i of support) { sx += i % artWidth; sy += Math.floor(i / artWidth); }
  const cx = sx / support.length, cy = sy / support.length;
  let xx = 0, xy = 0, yy = 0;
  for (const i of support) {
    const x = i % artWidth - cx, y = Math.floor(i / artWidth) - cy;
    xx += x * x; xy += x * y; yy += y * y;
  }
  if (xx === yy && xy === 0) return { sections: 0, invertedSections: 0, scale: null, iqr: null };
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const [c, s] = xy === 0 ? (xx > yy ? [1, 0] : [0, 1]) : [Math.cos(angle), Math.sin(angle)];
  const points = support.map(i => {
    const x = i % artWidth - cx, y = Math.floor(i / artWidth) - cy;
    return { i, along: x * c + y * s, across: -x * s + y * c };
  });
  const start = points.reduce((min, p) => Math.min(min, p.along), Infinity);
  const bands = new Map<number, { lo: number; hi: number; visible: Array<{ across: number; value: number }> }>();
  for (const { i, along, across } of points) {
    const k = Math.floor((along - start) / 4);
    let band = bands.get(k);
    if (band === undefined) { band = { lo: across, hi: across, visible: [] }; bands.set(k, band); }
    band.lo = Math.min(band.lo, across);
    band.hi = Math.max(band.hi, across);
    const value = valueAt(i);
    if (value !== undefined) band.visible.push({ across, value: near === 'black' ? value : -value });
  }
  const scales: number[] = [];
  let invertedSections = 0;
  for (const { lo, hi, visible } of bands.values()) {
    const r = (hi - lo) / 2, center = (hi + lo) / 2;
    if (r === 0) continue;
    const samples = visible.flatMap(({ across, value }) => {
      const v = Math.abs(across - center);
      if (v > 0.8 * r) return [];
      // Rationalized r - sqrt(r*r - v*v) keeps shallow sagitta samples distinct.
      return [{ g: v * v / (r + Math.sqrt(r * r - v * v)), value }];
    });
    if (samples.length < 2 || samples.every(({ g }) => g === samples[0].g)) continue;
    const baseline = samples[0].value;
    let sumG = 0, sumZ = 0;
    for (const { g, value } of samples) { sumG += g; sumZ += value - baseline; }
    const meanG = sumG / samples.length, meanZ = sumZ / samples.length;
    let variance = 0, covariance = 0;
    for (const { g, value } of samples) {
      variance += (g - meanG) ** 2;
      covariance += (g - meanG) * (value - baseline - meanZ);
    }
    if (variance === 0) continue;
    const slope = covariance / variance, scale = 1 / slope;
    if (!Number.isFinite(slope) || (slope > 0 && !Number.isFinite(scale))) {
      return fail('DEPTH_MAP_FORMAT', 'place.map', 'round-section regression overflows; provide representable raw depths');
    }
    if (slope <= 0) invertedSections++;
    else scales.push(scale);
  }
  scales.sort((a, b) => a - b);
  return { sections: scales.length + invertedSections, invertedSections,
    scale: scales.length === 0 ? null : mapQuantile(scales, 0.5),
    iqr: scales.length === 0 ? null : [mapQuantile(scales, 0.25), mapQuantile(scales, 0.75)] };
}

export function placementSamples(set: PartSet, map: NumericMap, reliefs: ReadonlyMap<string, number>, place: Omit<Placement, 'scale'>, selected: ReadonlySet<string>): PlacementSample[] {
  const roundNames = new Set(place.round);
  // Iterate front-to-back so a pixel can be claimed only once, including by
  // layers not selected for placement. Scan the stored crop, in rig pixels.
  const claimed = new Uint8Array(map.data.length);
  const rows: PlacementSample[] = [], problems: Problem[] = [];
  for (const p of [...set.recs].reverse()) {
    const art = set.images.get(p.name)!;
    const support = alphaSupport(art), values: number[] = [], roundSupport: number[] = [];
    const roundValues = roundNames.has(p.name) ? new Map<number, number>() : undefined;
    const measure = selected.has(p.name);
    let supportCount = 0;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const local = y * p.w + x;
      if (!support[local]) continue;
      if (roundValues !== undefined) roundSupport.push(local);
      if (measure) supportCount++;
      const pixel = (p.y + y) * map.width + p.x + x;
      if (claimed[pixel]) continue;
      claimed[pixel] = 1;
      if (measure) values.push(map.data[pixel]);
      roundValues?.set(local, map.data[pixel]);
    }
    if (!measure) continue;
    if (values.length === 0) {
      problems.push({ code: 'DEPTH_PLACE_OCCLUDED', object: `part "${p.name}"`,
        detail: `has no visible pixels (0 of ${supportCount} with alpha>=128); at least one topmost pixel is required for a median` });
      continue;
    }
    values.sort((a, b) => a - b);
    const constant = values[0] === values[values.length - 1] ? values[0] : undefined;
    const rawMedian = constant ?? mapQuantile(values, 0.5);
    const rawP5 = constant ?? mapQuantile(values, 0.05), rawP95 = constant ?? mapQuantile(values, 0.95);
    const span = rawP95 - rawP5, relief = reliefs.get(p.name);
    const ratio = relief === undefined || span <= 0 ? null : relief / span;
    if (!Number.isFinite(span)) return fail('DEPTH_MAP_FORMAT', `part "${p.name}"`, 'visible p5-p95 span overflows; provide representable raw depths');
    rows.push({ part: p.name, group: 'body', visibleCount: values.length,
      visibleFraction: values.length / supportCount, rawMedian, rawP5, rawP95, reliefRatio: Number.isFinite(ratio) ? ratio : null,
      ...(roundValues === undefined ? {} : { round: roundPlacement(roundSupport, p.w, i => roundValues.get(i), place.near) }) });
  }
  if (problems.length) throw new PartsError(problems);
  return rows.reverse();
}

export function checkPlacementScale(scale: unknown, samples: readonly PlacementSample[], reliefs: ReadonlyMap<string, number>): number {
  const problems: Problem[] = [];
  const validScale = isPlacementScale(scale) ? scale : undefined;
  if (validScale === undefined) {
    problems.push(placementScaleProblem(scale));
    for (const { part, reliefRatio, rawP5, rawP95, round } of samples) {
      const relief = !reliefs.has(part) ? 'unavailable (no body recipe relief)'
        : reliefRatio === null ? `unavailable (p5=${rawP5}, p95=${rawP95})` : String(reliefRatio);
      const fit = round === undefined ? '' : `; implied round scale for "${part}" = ${round.scale ?? 'unavailable'}, IQR=${round.iqr?.join('..') ?? 'unavailable'}, sections=${round.sections}`;
      problems.push({ code: 'DEPTH_PLACE_SCALE', object: 'place.scale', detail: `implied relief ratio for "${part}" = ${relief}${fit}` });
    }
  }
  for (const { part, round } of samples) {
    if (round === undefined) continue;
    if (round.sections === 0) problems.push({ code: 'DEPTH_PLACE_ROUND', object: `part "${part}"`, detail: 'has 0 measurable round sections; visible samples at distinct sagittae are required on a resolved principal axis' });
    else if (round.invertedSections > 0) problems.push({ code: 'DEPTH_PLACE_ROUND', object: `part "${part}"`,
      detail: `${round.invertedSections} of ${round.sections} fitted sections (fraction ${round.invertedSections / round.sections}) have a non-positive slope; required edges farther than the centre under place.near` });
  }
  if (validScale === undefined || problems.length) throw new PartsError(problems);
  return validScale;
}
