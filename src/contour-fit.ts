import type { Problem } from './errors.ts';
import type { TriangleFigure } from './contour-sampling.ts';
import { type AlphaMask, measureAuthoredMeshFit } from '@rig-c/core/mesh';

/**
 * Coverage and overshoot, the two fit refusals, measured by rig-c's
 * `measureAuthoredMeshFit` (the settled comment names it): a pixel is covered
 * when its centre is in or on a triangle, and overshoot is the furthest a
 * covered pixel's centre sits from the nearest pixel of the filled silhouette
 * (all art plus what it encloses), centre to centre. That is the convention
 * the bound's `+ 1` is for — a pixel whose centre lands inside can sit up to a
 * pixel from the true edge (rigc's `contourOvershootBound`, whose `margin`
 * term is `margin × 4`, its offset's miter clamp; the settled bound here is
 * `margin`, and this module's grown silhouette keeps it before simplification).
 * The refusal on coverage is any art pixel uncovered, not rigc's 99.5 %.
 *
 * `connectivity` is how the background is flooded to find that silhouette
 * (rig-c 2.23.0's argument): 4 — the default, every reading this function
 * made before — or 8, the fill rig-c's `MQ_OVERSHOOT` reads, where a pocket
 * of background joined to the outside only at a corner is outside, so a mesh
 * spanning it overshoots. The two agree on every mask without such a pocket.
 * Only the overshoot depends on it; coverage counts art pixels, which no fill
 * moves.
 */
export function contourFit(
  part: string,
  mask: AlphaMask,
  threshold: number,
  bound: { margin: number; tolerance: number },
  vertices: ReadonlyArray<readonly [number, number]>,
  triangles: readonly number[],
  connectivity: 4 | 8 = 4,
): { problems: Problem[]; artPixels: number; coveredArt: number; coverage: number; overshoot: number; overshootBound: number } {
  const fit = measureAuthoredMeshFit(
    mask,
    threshold + 1,
    vertices.map(([x, y]) => [x, y] as [number, number]),
    [...triangles],
    connectivity,
  );
  const overshootBound = bound.margin + bound.tolerance + 1;
  const problems: Problem[] = [];
  const object = `contour mesh "${part}"`;
  if (fit.coveredArt < fit.artPixels) {
    problems.push({
      code: 'CONTOUR_COVERAGE',
      object,
      detail: `${fit.artPixels - fit.coveredArt} of ${fit.artPixels} art pixel(s) (alpha above ${threshold}) lie outside the mesh at tolerance ${bound.tolerance} px and margin ${bound.margin} px; every art pixel inside is required — art is never clipped, so raise the margin or lower the tolerance`,
    });
  }
  if (fit.overshoot > overshootBound) {
    problems.push({
      code: 'CONTOUR_OVERSHOOT',
      object,
      detail: `the mesh reaches ${fit.overshoot} px past the art${connectivity === 8 ? " (the background flooded 8-connected, as rig-c's MQ_OVERSHOOT reads it)" : ''}; at most margin ${bound.margin} + tolerance ${bound.tolerance} + 1 = ${overshootBound} px is required`,
    });
  }
  return { problems, artPixels: fit.artPixels, coveredArt: fit.coveredArt, coverage: fit.artPixels === 0 ? 0 : fit.coveredArt / fit.artPixels, overshoot: fit.overshoot, overshootBound };
}

export const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** The smallest angle and the largest edge ratio over the triangles, each with the first triangle that has it. */
export function triangleQuality(vertices: ReadonlyArray<readonly [number, number]>, triangles: readonly number[]): { smallestAngle: TriangleFigure; largestEdgeRatio: TriangleFigure } {
  let minAngle = Infinity;
  let minAt = -1;
  let maxRatio = -Infinity;
  let maxAt = -1;
  for (let t = 0; t < triangles.length; t += 3) {
    const p = [vertices[triangles[t]], vertices[triangles[t + 1]], vertices[triangles[t + 2]]];
    const len2 = [0, 1, 2].map((k) => {
      const a = p[(k + 1) % 3];
      const b = p[(k + 2) % 3];
      return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]);
    });
    const len = len2.map(Math.sqrt);
    for (let k = 0; k < 3; k++) {
      // The angle at corner k, opposite side k, by the law of cosines.
      const cos = (len2[(k + 1) % 3] + len2[(k + 2) % 3] - len2[k]) / (2 * len[(k + 1) % 3] * len[(k + 2) % 3]);
      const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
      if (deg < minAngle) {
        minAngle = deg;
        minAt = t / 3;
      }
    }
    const ratio = Math.max(...len) / Math.min(...len);
    if (ratio > maxRatio) {
      maxRatio = ratio;
      maxAt = t / 3;
    }
  }
  return { smallestAngle: { triangle: minAt, value: r6(minAngle) }, largestEdgeRatio: { triangle: maxAt, value: r6(maxRatio) } };
}
