import { fail } from './waistmesh-geometry.ts';

/** Source-derived stations for an explicit, single-pivot waist candidate. */
export interface WaistPivotProfile {
  columns: number[];
  topRows: number[];
  centre: [number, number];
  lower: number;
  hem: number;
}
export interface WaistPivotRequest {
  top: string; bottom: string; upper: string; lower: string;
  bone: string; constraint: string;
  topOrigin: readonly [number, number]; bottomOrigin: readonly [number, number];
  canvas: readonly [number, number];
}
export interface PivotArt { width: number; height: number; data: ArrayLike<number> }
export function waistPivotProfile(top: PivotArt, bottom: PivotArt, topOrigin: readonly [number, number], bottomOrigin: readonly [number, number]): WaistPivotProfile {
  for (const [name, art] of [['top', top], ['bottom', bottom]] as const) if (!Number.isSafeInteger(art.width) || !Number.isSafeInteger(art.height) || art.width < 1 || art.height < 1 || art.data.length !== art.width * art.height) fail('RIG_WAIST_PIVOT_SOURCE', name, 'requires the original nonempty alpha mask and integral dimensions');
  const columns: number[] = [], topRows: number[] = [];
  const painted = (a: PivotArt, origin: readonly [number, number], x: number, y: number): boolean => x >= origin[0] && x < origin[0] + a.width && y >= origin[1] && y < origin[1] + a.height && a.data[(y - origin[1]) * a.width + x - origin[0]] !== 0;
  let hem = -1;
  for (let y = 0; y < bottom.height; y++) for (let x = 0; x < bottom.width; x++) if (bottom.data[y * bottom.width + x] !== 0) hem = Math.max(hem, y + bottomOrigin[1]);
  for (let x = Math.max(topOrigin[0], bottomOrigin[0]); x < Math.min(topOrigin[0] + top.width, bottomOrigin[0] + bottom.width); x++) {
    let contact = false, first = -1;
    for (let y = bottomOrigin[1]; y < bottomOrigin[1] + bottom.height; y++) if (painted(bottom, bottomOrigin, x, y)) { if (first < 0) first = y; if (painted(top, topOrigin, x, y)) contact = true; }
    if (contact) { columns.push(x); topRows.push(first); }
  }
  if (columns.length === 0 || columns.some((x, i) => i > 0 && x !== columns[i - 1] + 1)) fail('RIG_WAIST_PIVOT_SOURCE', 'waist contact', `requires one contiguous original shared-alpha column run; found [${columns.join(',')}]`);
  const left = columns[0], right = columns.at(-1) as number, full = Math.max(...topRows);
  let lower = -1;
  for (let y = full + 1; y < hem; y++) {
    const xs: number[] = [];
    for (let x = bottomOrigin[0]; x < bottomOrigin[0] + bottom.width; x++) if (painted(bottom, bottomOrigin, x, y)) xs.push(x);
    if (xs.length > 0 && xs[0] < left && xs[xs.length - 1] > right) { lower = y; break; }
  }
  if (lower <= full || hem <= lower) fail('RIG_WAIST_PIVOT_SOURCE', 'waist lower span', `first full top row ${full}, first bilateral source expansion ${lower}, last painted hem ${hem}; require full < lower < hem, without a guessed band height`);
  const cx = (left + right + 1) / 2, centreColumn = Math.floor(cx), cy = topRows[columns.indexOf(centreColumn)];
  return { columns, topRows, centre: [cx, cy], lower, hem };
}
