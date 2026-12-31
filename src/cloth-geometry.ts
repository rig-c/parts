import { PartsError } from './errors.ts';

export function geometryError(object: string, detail: string): never {
  throw new PartsError([{ code: 'PROPOSE_CLOTH_GEOMETRY', object, detail }]);
}

/** The rows the n links of a path start at, then its tip's: lengths in the ratio q^j, from root row to tip row. */
export function linkRows(rootY: number, tipY: number, links: number, ratio: number): number[] {
  if (!Number.isFinite(rootY) || !Number.isFinite(tipY) || !Number.isFinite(tipY - rootY)) {
    geometryError('link rows', 'root, tip and their difference must be finite');
  }
  if (!Number.isSafeInteger(links) || links < 1 || links >= 0xffffffff) {
    geometryError('links', 'a positive integer with room for the tip in the row array is required');
  }
  if (!Number.isFinite(ratio) || ratio <= 0) geometryError('length_ratio', 'a finite positive ratio is required');
  const q = links === 1 ? 1 : ratio ** (1 / (links - 1));
  const w: number[] = [];
  for (let j = 0; j < links; j++) w.push(q ** j);
  const total = w.reduce((a, b) => a + b, 0);
  const rows = [rootY];
  let acc = 0;
  for (let j = 0; j < links; j++) {
    acc += w[j];
    rows.push(j === links - 1 ? tipY : rootY + ((tipY - rootY) * acc) / total);
  }
  if (!Number.isFinite(total) || !rows.every(Number.isFinite)) geometryError('link rows', 'weights or positions overflow; reduce the span or length ratio');
  return rows;
}
