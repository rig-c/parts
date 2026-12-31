/** Head-space displacement fields and the face grid sampled by both sliders. */
import { pyRound } from './round.ts';
import { FACE_DEFORM_FRACTIONS, type FaceDeformFractions, FACE_DEFORM_GRID_US, FACE_DEFORM_GRID_VS, cylinderYawDx } from './turn-model.ts';

export const FACE_DEFORM_MULT = 2.5;
export const unmult = (v: number): number => pyRound(v / FACE_DEFORM_MULT, 8);

/**
 * Evaluate the pitch (`tilt`) surface deformation field `(dx, dy)` in `head`
 * space at `(hx, hy)` for `deg` degrees of pitch.
 */
export function evalPitchFaceSurface(
  hx: number,
  hy: number,
  deg: number,
  W: number,
  H: number,
  X0: number,
  Y0: number,
  f: Readonly<FaceDeformFractions> = FACE_DEFORM_FRACTIONS,
): [number, number] {
  if (deg === 0) return [0, 0];
  const ux = Math.max(-1.35, Math.min(1.35, (hx - X0) / (W / 2)));
  const uy = Math.max(-1.35, Math.min(1.35, (hy - Y0) / (H / 2)));
  const uChin = Math.min(1.2, Math.max(0, -uy));
  const uCrown = Math.min(1.2, Math.max(0, uy));
  const fracYPerDeg = unmult(f.tilt_mid_y) + unmult(f.tilt_chin_squash_y) * Math.pow(uChin, 1.25) + unmult(f.tilt_crown_drop_y) * Math.pow(uCrown, 1.25);
  const fracXPerDeg = unmult(f.tilt_taper_x) * ux * Math.max(-1.1, Math.min(1.1, uy));
  return [FACE_DEFORM_MULT * deg * W * fracXPerDeg, FACE_DEFORM_MULT * deg * H * fracYPerDeg];
}

/**
 * Evaluate the yaw (`turn`) surface deformation field `(dx, dy)` in `head`
 * space at `(hx, hy)` for `deg` degrees of yaw (issue #479: cylinder projection
 * of radius `radius`, default `W / 2`, with lower-face jaw taper so the leading
 * jaw edge holds and the trailing cheek widens; `flatYawTable: true` restores
 * the flat yaw table for the Bar 4 negative control or explicit fraction overrides).
 */
export function evalYawFaceSurface(
  hx: number,
  hy: number,
  deg: number,
  W: number,
  H: number,
  X0: number,
  Y0: number,
  f: Readonly<FaceDeformFractions> = FACE_DEFORM_FRACTIONS,
  radius?: number,
  flatYawTable = false,
): [number, number] {
  if (deg === 0) return [0, 0];
  const s = Math.sign(deg);
  const ux = Math.max(-1.35, Math.min(1.35, (hx - X0) / (W / 2)));
  const uy = Math.max(-1.35, Math.min(1.35, (hy - Y0) / (H / 2)));
  const fracYPerDeg = unmult(f.turn_cheek_arch_y) * (-s * ux) * Math.max(0, 1 - Math.abs(uy));
  const dy = FACE_DEFORM_MULT * deg * H * fracYPerDeg;
  if (flatYawTable) {
    const uLead = Math.min(1.2, Math.max(0, -s * ux));
    const uTrail = Math.min(1.2, Math.max(0, s * ux));
    const fracXPerDeg = unmult(f.turn_mid_x) + unmult(f.turn_lead_compress_x) * Math.pow(uLead, 1.2) + unmult(f.turn_trail_shift_x) * Math.pow(uTrail, 1.2);
    return [FACE_DEFORM_MULT * deg * W * fracXPerDeg, dy];
  }
  const R = radius !== undefined && radius > 0 ? radius : W / 2;
  const rawDx = cylinderYawDx(hx - X0, deg, R);
  const absUx = Math.abs((hx - X0) / (W / 2));
  const tOutline = Math.max(0, Math.min(1, (absUx - 0.7) / (1.0 - 0.7)));
  const wOutline = 1 - tOutline * tOutline * (3 - 2 * tOutline);
  const dx = rawDx * wOutline;
  return [dx, dy];
}

export function buildFaceGrid(width: number, height: number): { points: Array<[number, number]>; uvs: number[]; triangles: number[]; hull: number } {
  const us = FACE_DEFORM_GRID_US;
  const vs = FACE_DEFORM_GRID_VS;
  const cols = us.length - 1;
  const rows = vs.length - 1;
  const ring: Array<[number, number]> = [];
  for (let c = 0; c <= cols; c++) ring.push([c, 0]);
  for (let r = 1; r <= rows; r++) ring.push([cols, r]);
  for (let c = cols - 1; c >= 0; c--) ring.push([c, rows]);
  for (let r = rows - 1; r >= 1; r--) ring.push([0, r]);
  const interior: Array<[number, number]> = [];
  for (let r = 1; r < rows; r++) for (let c = 1; c < cols; c++) interior.push([c, r]);
  const all = [...ring, ...interior];
  const idx = new Map<string, number>();
  all.forEach(([c, r], i) => idx.set(`${c},${r}`, i));
  const points: Array<[number, number]> = [];
  const uvs: number[] = [];
  for (const [c, r] of all) {
    const u = us[c];
    const v = vs[r];
    points.push([u * width, v * height]);
    uvs.push(pyRound(u, 6), pyRound(v, 6));
  }
  const triangles: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = idx.get(`${c},${r}`) as number;
      const tr = idx.get(`${c + 1},${r}`) as number;
      const bl = idx.get(`${c},${r + 1}`) as number;
      const br = idx.get(`${c + 1},${r + 1}`) as number;
      triangles.push(tl, bl, br, tl, br, tr);
    }
  }
  return { points, uvs, triangles, hull: ring.length };
}
