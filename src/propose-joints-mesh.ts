import type { BoneEntry, Segment } from './config.ts';
import type { Segment as WeightSegment } from './weights.ts';

export function meshSegmentsOf(bones: readonly BoneEntry[], segments: readonly Segment[]): WeightSegment[] {
  const out: WeightSegment[] = [];
  for (const sp of segments) {
    if (typeof sp !== 'string') {
      out.push({ bone: sp[0], a: [sp[1][0], sp[1][1]], b: [sp[2][0], sp[2][1]] });
      continue;
    }
    const chain = bones.find((e) => 'chain' in e && e.chain === sp);
    if (chain !== undefined && 'chain' in chain) {
      chain.points.forEach((q, k) => {
        const end = k + 1 < chain.points.length ? chain.points[k + 1] : chain.tip;
        out.push({ bone: `${sp}${k}`, a: [q[0], q[1]], b: [end[0], end[1]] });
      });
      continue;
    }
    const link = bones.flatMap((e) => ('chain' in e ? e.points.map((q, k) => ({ name: `${e.chain}${k}`, a: q, b: k + 1 < e.points.length ? e.points[k + 1] : e.tip })) : []));
    const l = link.find((x) => x.name === sp);
    if (l !== undefined) {
      out.push({ bone: sp, a: [l.a[0], l.a[1]], b: [l.b[0], l.b[1]] });
      continue;
    }
    const single = bones.find((e) => !('chain' in e) && e.name === sp);
    if (single !== undefined && !('chain' in single) && single.tip !== undefined) out.push({ bone: sp, a: [single.at[0], single.at[1]], b: [single.tip[0], single.tip[1]] });
  }
  return out;
}
