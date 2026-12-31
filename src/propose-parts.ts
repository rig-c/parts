/** Reassemble complete limb segments in source draw order, dropping shared caps. */
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import { newRaster, type Raster } from './raster/types.ts';

export function reconstructLimbSources(parts: PartSet): { recs: PartRecord[]; images: Map<string, Raster> } {
  const segsByOf = new Map<string, PartRecord[]>();
  const segByLimb = new Map<string, PartRecord>();
  for (const r of parts.recs) {
    if (r.limb === undefined) continue;
    segsByOf.set(r.limb.of, [...(segsByOf.get(r.limb.of) ?? []), r]);
    segByLimb.set(`${r.limb.name}:${r.limb.segment}`, r);
  }
  const buildOf = (ofName: string): { rec: PartRecord; raster: Raster } => {
    const segs = segsByOf.get(ofName) as PartRecord[];
    const union = new Uint8Array(parts.W * parts.H);
    for (const s of segs) {
      const m = parts.alpha(s);
      const l = s.limb as NonNullable<PartRecord['limb']>;
      const up = l.segment > 0 ? segByLimb.get(`${l.name}:${l.segment - 1}`) : undefined;
      const dropUpperCap = up !== undefined && up.limb?.of !== ofName && (l.cap?.upper_px ?? 0) > 0 && (l.cap?.layer_px ?? 0) === 0 ? parts.alpha(up) : null;
      const box = l.cap?.box;
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const p = y * parts.W + x;
          if (!m.data[p]) continue;
          if (dropUpperCap !== null && box !== undefined && x >= box[0] && x < box[0] + box[2] && y >= box[1] && y < box[1] + box[3] && dropUpperCap.data[p]) continue;
          union[p] = 1;
        }
      }
    }
    let x0 = parts.W;
    let y0 = parts.H;
    let x1 = -1;
    let y1 = -1;
    let opaquePx = 0;
    for (let y = 0; y < parts.H; y++) {
      for (let x = 0; x < parts.W; x++) {
        if (!union[y * parts.W + x]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        opaquePx++;
      }
    }
    const first = segs[0];
    if (x1 < x0) {
      x0 = first.x;
      y0 = first.y;
      x1 = first.x + first.w - 1;
      y1 = first.y + first.h - 1;
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const raster = newRaster(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (union[(y0 + y) * parts.W + x0 + x]) raster.data[(y * w + x) * 4 + 3] = 255;
      }
    }
    const sum = (f: (r: PartRecord) => number): number => segs.reduce((acc, r) => acc + f(r), 0);
    const hasVis = segs.every((r) => r.visible_px !== undefined && r.occluded_px !== undefined);
    const rec: PartRecord = {
      name: ofName,
      from: first.from,
      ...(first.cut_from === undefined ? {} : { cut_from: first.cut_from }),
      x: x0,
      y: y0,
      w,
      h,
      opaque_px: opaquePx,
      ...(hasVis ? { visible_px: sum((r) => r.visible_px as number), occluded_px: sum((r) => r.occluded_px as number) } : {}),
      projected_core_px: sum((r) => r.projected_core_px),
      source_px_taken: sum((r) => r.source_px_taken),
      ...(segs.some((r) => r.visible_not_projected_px !== undefined) ? { visible_not_projected_px: sum((r) => r.visible_not_projected_px ?? 0) } : {}),
      refused_drift_px: sum((r) => r.refused_drift_px),
      merged_px: sum((r) => r.merged_px),
      seam_override_px: sum((r) => r.seam_override_px),
    };
    return { rec, raster };
  };
  const recs: PartRecord[] = [];
  const images = new Map<string, Raster>();
  const emittedOf = new Set<string>();
  for (const r of parts.recs) {
    if (r.limb === undefined) {
      recs.push(r);
      const im = parts.images.get(r.name);
      if (im !== undefined) images.set(r.name, im);
      continue;
    }
    const seg0 = segByLimb.get(`${r.limb.name}:0`) as PartRecord;
    const rootOf = (seg0.limb as NonNullable<PartRecord['limb']>).of;
    if (emittedOf.has(rootOf)) continue;
    const groupLimbs = new Set(
      parts.recs.filter((q) => q.limb !== undefined && q.limb.segment === 0 && q.limb.of === rootOf).map((q) => (q.limb as NonNullable<PartRecord['limb']>).name),
    );
    const minSegByOf = new Map<string, number>();
    for (const q of parts.recs) {
      if (q.limb === undefined || !groupLimbs.has(q.limb.name)) continue;
      const prev = minSegByOf.get(q.limb.of);
      if (prev === undefined || q.limb.segment < prev) minSegByOf.set(q.limb.of, q.limb.segment);
    }
    const orderedOfs = [...minSegByOf.entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
    for (const ofName of orderedOfs) {
      if (emittedOf.has(ofName)) continue;
      emittedOf.add(ofName);
      const built = buildOf(ofName);
      recs.push(built.rec);
      images.set(ofName, built.raster);
    }
  }
  return { recs, images };
}
