import { alphaSupport, depthMapFail as fail, floatBox, integrateNormals, type NumericMap } from './depthmaps.ts';
import { connectedComponents } from './raster/components.ts';
import { resize } from './raster/resize.ts';
import type { Raster } from './raster/types.ts';
import type { PreparedPart } from './depthworkflow-prepare.ts';
import type { PartMap } from './depthworkflow-recipe.ts';

function registeredMap(map: NumericMap, p: PreparedPart, frame: PartMap['frame'], at: string): NumericMap {
  const [w, h] = frame === 'part' ? p.size : frame === 'input' ? p.inputSize : p.upscaled;
  if (map.width !== w || map.height !== h) return fail('DEPTH_MAP_SIZE', at, `is ${map.width}x${map.height}; declared ${frame} frame is ${w}x${h}`);
  if (frame !== 'input') return map;
  const data: number[] = [];
  for (let y = 0; y < p.upscaled[1]; y++) for (let x = 0; x < p.upscaled[0]; x++) for (let c = 0; c < map.channels; c++) data.push(map.data[((y + p.padding) * map.width + x + p.padding) * map.channels + c]);
  return { ...map, width: p.upscaled[0], height: p.upscaled[1], data };
}

/** Keep the four-neighbour solver domain and exclude corner-only single pixels
 * before resampling can turn them into nodes. The original art still defines
 * the output support for normalization and sheet encoding.
 */
function normalIntegrationArt(art: Raster, at: string): Raster {
  const { width, height } = art, support = alphaSupport(art);
  const { count, labels, stats } = connectedComponents({ width, height, data: support }, 4);
  const islands = count - 1;
  if (islands === 1) return art;

  const specks = stats.slice(1).filter(s => s.area === 1);
  const touchesBody = (x: number, y: number): boolean => {
    for (const dy of [-1, 1]) for (const dx of [-1, 1]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const label = labels[ny * width + nx];
      if (label !== 0 && stats[label].area > 1) return true;
    }
    return false;
  };
  if (specks.length !== islands - 1 || !specks.every(s => touchesBody(s.left, s.top))) {
    return fail('DEPTH_NORMAL_ISLANDS', at, `native part has ${islands} alpha>=128 islands; exactly one closed convex part is required`);
  }
  const data = art.data.slice();
  for (const { left, top } of specks) data[(top * width + left) * 4 + 3] = 0;
  return { ...art, data };
}

/** Extend the float field from its OWN stride2 integration support before BOX.
 * Keep every supported height unchanged; Euclidean nearest seeds use row-major
 * ties. A nearest seed must be on the four-neighbour boundary: an interior
 * seed always has a strictly closer axis neighbour toward an unsupported point.
 * No gray encoding or native-art mask is used on this integration grid.
 */
function extendIntegratedHeight(data: Float64Array, art: Raster): Float64Array {
  const w = Math.ceil(art.width / 2), h = Math.ceil(art.height / 2);
  const support = Uint8Array.from({ length: w * h }, (_, i) => art.data[((2 * Math.floor(i / w)) * art.width + 2 * (i % w)) * 4 + 3] >= 128 ? 1 : 0);
  const boundary: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (support[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !support[i - 1] || !support[i + 1] || !support[i - w] || !support[i + w])) boundary.push(i);
  }
  // integrateNormals already refused empty/disconnected support before this call.
  const filled = data.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (support[i]) continue;
    let distance = Infinity, seed = -1;
    for (const j of boundary) {
      const dx = x - j % w, dy = y - Math.floor(j / w), d = dx * dx + dy * dy;
      if (d < distance) { distance = d; seed = j; }
    }
    filled[i] = data[seed];
  }
  return filled;
}

/** Reduce the registered provider grid to the native artwork grid. */
export function sampleRegisteredMap(numeric: NumericMap, prepared: PreparedPart, declaration: PartMap, art: Raster, name: string): {
  values: ArrayLike<number>; normal?: ReturnType<typeof integrateNormals>;
} {
  const map = registeredMap(numeric, prepared, declaration.frame, name);
  if (declaration.source === 'normals') {
    if (map.channels !== 3) fail('DEPTH_MAP_FORMAT', name, 'normals require three signed XYZ channels');
    const normalArt = normalIntegrationArt(art, name);
    const maskArt = map.width === art.width && map.height === art.height ? normalArt : resize(normalArt, map.width, map.height, 'lanczos3');
    const normal = integrateNormals(map, maskArt, name);
    const values = floatBox(extendIntegratedHeight(normal.data, maskArt), Math.ceil(map.width / 2), Math.ceil(map.height / 2), art.width, art.height);
    return { values, normal };
  }
  if (map.channels !== 1) fail('DEPTH_MAP_FORMAT', name, 'depth requires one floating-point channel');
  return { values: floatBox(map.data, map.width, map.height, art.width, art.height) };
}
