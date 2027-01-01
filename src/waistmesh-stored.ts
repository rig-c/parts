import { add, binary, checkTriangleIndices, clip, cross, fail, lineOf, mul, type P, q, type Q, sub, twiceArea } from './waistmesh-geometry.ts';

/** Metadata needed to invert a native page UV into the original drawing, in texels. */
export interface StoredWaistAtlas {
  pageWidth: number; pageHeight: number; scale: number | null | undefined;
  x: number; y: number; width: number; height: number;
  offsetX: number; offsetY: number; originalWidth: number; originalHeight: number; degrees: number;
}


/**
 * Whole last-row pixel cells, using ACTUAL native page UVs, never nominal row positions.
 * Exact clipping and coverage leave no epsilon that could swallow a positive mixed-support sliver.
 * The caller supplies stored H-only support from the gated compiled bindings in the same vertex order.
 */
export function storedWaistHem(
  uvs: readonly number[], triangles: readonly number[], onlyLower: readonly boolean[],
  art: { width: number; height: number; data: ArrayLike<number> }, atlas: StoredWaistAtlas,
): { pass: boolean; hem: number; pixels: number; uncovered: number[]; mixed: number[] } {
  const ints = [atlas.pageWidth, atlas.pageHeight, atlas.x, atlas.y, atlas.width, atlas.height, atlas.offsetX, atlas.offsetY, atlas.originalWidth, atlas.originalHeight, atlas.degrees];
  if (ints.some((n) => !Number.isSafeInteger(n)) || atlas.pageWidth < 1 || atlas.pageHeight < 1 || atlas.pageWidth > 2048 || atlas.pageHeight > 2048 || atlas.width < 1 || atlas.height < 1 || atlas.originalWidth !== art.width || atlas.originalHeight !== art.height || art.width < 1 || art.height < 1 || art.width > 2048 || art.height > 2048 || (atlas.scale !== null && atlas.scale !== 1) || ![0, 90, 180, 270].includes(atlas.degrees)) {
    fail('RIG_WAIST_STORED_METADATA', 'native waist atlas', 'requires integral unscaled metadata, positive original/page dimensions at most 2048, matching source drawing dimensions, and a right-angle rotation');
  }
  if (art.data.length !== art.width * art.height || uvs.length !== 2 * onlyLower.length || uvs.length === 0 || triangles.length === 0) fail('RIG_WAIST_STORED_UV', 'native waist mesh', 'requires nonempty native float32 page UVs, matching support and valid complete triangles');
  checkTriangleIndices(triangles, onlyLower.length, 'RIG_WAIST_STORED_UV', 'native waist mesh');
  for (let i = 0; i < onlyLower.length; i++) {
    if (!Object.hasOwn(onlyLower, i) || typeof onlyLower[i] !== 'boolean') fail('RIG_WAIST_STORED_UV', `native waist mesh support[${i}]`, 'requires an own boolean for this vertex');
  }
  for (let i = 0; i < uvs.length; i++) {
    const uv = Object.hasOwn(uvs, i) ? uvs[i] : undefined;
    if (uv === undefined || !Number.isFinite(uv) || Math.fround(uv) !== uv) fail('RIG_WAIST_STORED_UV', `native waist mesh uvs[${i}]`, `found ${String(uv)}; requires an own native float32 value`);
  }
  let hem = -1;
  for (let y = 0; y < art.height; y++) for (let x = 0; x < art.width; x++) if (art.data[y * art.width + x] !== 0) hem = y;
  if (hem < 0) fail('RIG_WAIST_STORED_EMPTY', 'native waist hem', 'no painted row; an empty read cannot pass');
  const integer = (n: number): Q => q(BigInt(n));
  const vertices: P[] = [];
  for (let i = 0; i < uvs.length; i += 2) {
    const u = sub(mul(binary(uvs[i]), integer(atlas.pageWidth)), integer(atlas.x));
    const v = sub(mul(binary(uvs[i + 1]), integer(atlas.pageHeight)), integer(atlas.y));
    const ow = integer(atlas.originalWidth), oh = integer(atlas.originalHeight);
    switch (atlas.degrees) {
      case 90: vertices.push([sub(ow, add(v, integer(atlas.originalWidth - atlas.offsetX - atlas.width))), add(u, integer(atlas.originalHeight - atlas.offsetY - atlas.height))]); break;
      case 180: vertices.push([sub(ow, add(u, integer(atlas.originalWidth - atlas.offsetX - atlas.width))), sub(oh, add(v, integer(atlas.offsetY)))]); break;
      case 270: vertices.push([add(v, integer(atlas.offsetX)), sub(oh, add(u, integer(atlas.offsetY)))]); break;
      default: vertices.push([add(u, integer(atlas.offsetX)), add(v, integer(atlas.originalHeight - atlas.offsetY - atlas.height))]);
    }
  }
  const uncovered: number[] = [], mixed: number[] = [];
  let pixels = 0;
  for (let x = 0; x < art.width; x++) {
    if (art.data[hem * art.width + x] === 0) continue;
    pixels++;
    let covered = q(0n), hasMixed = false, overlap = false;
    const pieces: P[][] = [];
    for (let t = 0; t < triangles.length; t += 3) {
      const ids = triangles.slice(t, t + 3);
      let poly = ids.map((v) => vertices[v]);
      for (const [axis, low, high] of [[0, x, x + 1], [1, hem, hem + 1]]) {
        const a = axis === 0 ? q(1n) : q(0n), b = axis === 1 ? q(1n) : q(0n);
        poly = clip(poly, [a, b, integer(-low)], 1n);
        poly = clip(poly, [a, b, integer(-high)], -1n);
      }
      const area = twiceArea(poly);
      if (area[0] === 0n) continue;
      for (const previous of pieces) {
        let intersection = poly;
        const orientation = previous.map((a, i) => cross(a, previous[(i + 1) % previous.length], previous[(i + 2) % previous.length])[0]).find((n) => n !== 0n);
        if (orientation === undefined) continue;
        for (let k = 0; k < previous.length; k++) intersection = clip(intersection, lineOf(previous[k], previous[(k + 1) % previous.length]), orientation > 0n ? 1n : -1n);
        if (twiceArea(intersection)[0] !== 0n) overlap = true;
      }
      pieces.push(poly);
      covered = add(covered, area);
      if (ids.some((v) => !onlyLower[v])) hasMixed = true;
    }
    if (overlap || covered[0] !== 2n * covered[1]) uncovered.push(x);
    if (hasMixed) mixed.push(x);
  }
  return { pass: pixels > 0 && uncovered.length === 0 && mixed.length === 0, hem, pixels, uncovered, mixed };
}
