import { ERROR_LIMIT, WITHIN_LIMIT } from './assemble-pixels.ts';
import { comparisonPixels, coveredMask } from './assemble-recomposite-grid.ts';
import { uncoveredHoles, type RecompositeFigures } from './assemble-recomposite-holes.ts';
import type { PlacedPart } from './assemble-seam.ts';
import type { Raster } from './raster/index.ts';

export { figureImage, measureFigureMask, sceneFigure, type FigureMaskReading, type FigureRimLayer } from './assemble-recomposite-figure.ts';
export { coveredMask, errorMask, MAP_MISMATCHED, MAP_UNCOVERED, recomposite, recompositeErrorMap } from './assemble-recomposite-grid.ts';
export {
  holeBorders, holeKinds, HOLES_LISTED, measurePinholes, uncoveredHoles,
  type HoleBorder, type HoleKindSummary, type HoleKinds, type RecompositeFigures, type RecompositeHole,
} from './assemble-recomposite-holes.ts';
export { figuresLine, holeBox, holeKindsLine, holeLines, PINHOLES_RULE, pinholeProblems, pinholesLine, recompositeRecord, scenePhrase } from './assemble-recomposite-report.ts';

/**
 * The recomposite's four figures and its holes. With `inside` (a scene, issue
 * #242; {@link sceneFigure}) every one is read over the figure's pixels alone:
 * the mean and the within share are over them, and a pixel outside is neither an
 * error pixel nor a hole's. Without it, over the whole rig, as always.
 */
export function measureRecomposite(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): RecompositeFigures {
  const n = comparisonPixels(can, srcr, inside);
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  let sum = 0;
  let within = 0;
  let errorPx = 0;
  let uncoveredErrorPx = 0;
  let read = 0;
  for (let p = 0; p < n; p++) {
    if (inside !== null && inside[p] === 0) continue;
    read++;
    let s = 0;
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]);
      s += d;
      m = Math.max(m, d);
    }
    const mean = s / 3;
    sum += mean;
    if (mean <= WITHIN_LIMIT) within++;
    if (m > ERROR_LIMIT) {
      errorPx++;
      if (covered[p] === 0) uncoveredErrorPx++;
    }
  }
  const { count, holes } = uncoveredHoles(can, srcr, parts, inside);
  // Over the whole rig `read` is W * H, and the two quotients are the ones they always were.
  return { meanAbs: inside === null ? sum / (W * H) : read === 0 ? 0 : sum / read, within: inside === null ? within / (W * H) : read === 0 ? 0 : within / read, errorPx, uncoveredErrorPx, holeCount: count, holes };
}
