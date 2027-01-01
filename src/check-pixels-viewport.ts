import type { StageBox, Viewport } from './check-inputs.ts';
import { refuseIfAny } from './errors.ts';

/** Public state evidence excludes raw candidate bytes: compiler image paths vary with output location. */
export interface SeamStateBounds {
  state: string;
  frames: number;
  pieces: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  pose_sha256: string;
}

/** Source-relative integer lattice: odd-width canvases keep their half-integer world origin. */
export function seamUnionViewport(stage: StageBox, states: readonly Pick<SeamStateBounds, 'state' | 'bounds'>[]): Viewport {
  const bad = (detail: string): never => { refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the common setup-seam union', detail }]); throw new Error('unreachable'); };
  if (![stage.x, stage.y, stage.width, stage.height].every(Number.isFinite) ||
    !Number.isSafeInteger(stage.width) || !Number.isSafeInteger(stage.height) || stage.width <= 0 || stage.height <= 0 || states.length === 0) return bad('requires finite authored bounds and actual state readings');
  let minX = stage.x, minY = stage.y, maxX = stage.x + stage.width, maxY = stage.y + stage.height;
  if (![maxX, maxY].every(Number.isFinite)) return bad('authored endpoints are not finite');
  for (const [i, state] of states.entries()) {
    if (!Object.hasOwn(states, i) || state == null || !Object.hasOwn(state, 'bounds')) {
      return bad(`state at index ${i} has unavailable finite bounds`);
    }
    const b = state.bounds;
    if (b === null) continue; // Actual empty drawn roster; the authored stage remains in U.
    if (b === undefined || !(['minX', 'minY', 'maxX', 'maxY'] as const).every(key => Object.hasOwn(b, key) && Number.isFinite(b[key])) ||
      b.maxX < b.minX || b.maxY < b.minY) return bad('state ' + JSON.stringify(state.state) + ' has unavailable finite bounds');
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY); maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  }
  const left = Math.floor(minX - stage.x), bottom = Math.floor(minY - stage.y);
  const right = Math.ceil(maxX - stage.x), top = Math.ceil(maxY - stage.y);
  const width = right - left, height = top - bottom;
  const x = stage.x + left, y = stage.y + bottom;
  if (![left, bottom, right, top, width, height, -left, top - stage.height].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    width <= 0 || height <= 0 || x > minX || y > minY || x + width < maxX || y + height < maxY ||
    x - stage.x !== left || y - stage.y !== bottom || x + width - stage.x !== right || y + height - stage.y !== top) return bad('union endpoints/offsets cannot preserve the exact finite source-relative float32 sample map');
  const cells = width * height, authored = stage.width * stage.height;
  // Known live lower bound: two RGBA still frames (8U), RGB Float32 warp (12U),
  // RGB Float32 source (12D). Refuse before these alone exceed the existing 6 GiB
  // execution guard (#677/#705); this is not a claim that other heap/atlas work fits that guard.
  const knownBytes = 20 * cells + 12 * authored;
  if (!Number.isSafeInteger(cells) || !Number.isSafeInteger(knownBytes) || knownBytes > 6 * 1024 ** 3) return bad('union ' + width + 'x' + height + ' requires at least ' + knownBytes + ' known raster bytes, beyond the existing 6 GiB execution budget');
  return { x, y, width, height, scale: 1, pixelWidth: width, pixelHeight: height };
}
