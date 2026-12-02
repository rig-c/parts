import { type Mask, newRaster, type Raster } from '../src/raster/index.ts';

export function maskOf(rows: string[]): Mask {
  const h = rows.length;
  const w = rows[0].length;
  const data = new Uint8Array(w * h);
  rows.forEach((row, y) => [...row].forEach((ch, x) => (data[y * w + x] = ch === '#' ? 1 : 0)));
  return { width: w, height: h, data };
}

export function rowsOf(m: Mask): string[] {
  const out: string[] = [];
  for (let y = 0; y < m.height; y++) {
    let s = '';
    for (let x = 0; x < m.width; x++) s += m.data[y * m.width + x] ? '#' : '.';
    out.push(s);
  }
  return out;
}

export function sameRows(m: Mask, rows: string[]): boolean {
  return rowsOf(m).join('/') === rows.join('/');
}

export function rgba(w: number, h: number, pixels: number[][]): Raster {
  const r = newRaster(w, h);
  pixels.forEach((p, i) => r.data.set(p, i * 4));
  return r;
}

export function px(r: Raster, x: number, y: number): number[] {
  return Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));
}
