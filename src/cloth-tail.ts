import { geometryError } from './cloth-geometry.ts';
import type { Point } from './config.ts';
import type { Mask } from './raster/types.ts';
import { segmentDistance } from './weights.ts';

/**
 * Issue #391: a part wrapped round a tail the recipe drafted rides that tail's links. One span of the tail: a segment
 * of the back hair's mesh as the recipe drafts it — the head's fixed segment, or one tree link from its origin to the
 * next link (the last to the chain's tip), named by the link's bone.
 */
export interface TailSpan {
  bone: string;
  a: Point;
  b: Point;
  /** Whether the span is a tree link (false: the head's fixed segment). */
  link: boolean;
}

/** A tail the recipe drafted: the back hair part, its opaque mask on the rig canvas, and its mesh's spans in segment order. */
export interface Tail {
  part: string;
  mask: Mask;
  spans: TailSpan[];
}

/** Where a part's opaque pixels lie against a drafted tail. */
export interface TailOverlap {
  /** Per span, in the tail's order: the part's pixels over the tail's art whose nearest span it is. */
  counts: number[];
  /** The part's pixels over the tail's art (the sum of `counts`). */
  over: number;
  /** The part's opaque pixels in all. */
  total: number;
}

function checkSpan(span: Pick<TailSpan, 'a' | 'b'>, at: string): void {
  for (const key of ['a', 'b'] as const) {
    const point = span?.[key];
    if (!Array.isArray(point) || !Object.hasOwn(span, key) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      geometryError(at + '.' + key, 'missing or malformed endpoint; supply two finite coordinates');
    }
  }
  const dx = span.b[0] - span.a[0], dy = span.b[1] - span.a[1];
  if (!Number.isSafeInteger(Math.ceil(Math.sqrt(dx * dx + dy * dy)))) geometryError(at, 'span length exceeds the safe pixel step range');
}

/**
 * Which span of the tail each of the part's pixels over the tail's art belongs to: every pixel where both masks are
 * set is given to the span nearest it — the distance the weights read (`segmentDistance`, `src/weights.ts`), so a
 * span here is the art the tail's own weights give mostly to that bone — the first in the tail's order on a tie. No
 * threshold: a span the part touches by one pixel is one the part overlaps, and the counts are said in the note.
 * Pure; the part's mask and the tail's are on the same canvas.
 */
export function tailOverlap(tail: Tail, part: Mask, box: { x: number; y: number; w: number; h: number }): TailOverlap {
  if (!Array.isArray(tail.spans) || !tail.spans.length) geometryError('tail.spans', 'at least one segment is required to assign overlap pixels');
  for (let i = 0; i < tail.spans.length; i++) {
    if (!Object.hasOwn(tail.spans, i)) geometryError(`tail.spans[${i}]`, 'missing segment; supply a dense span array');
    checkSpan(tail.spans[i], `tail.spans[${i}]`);
  }
  const counts = tail.spans.map(() => 0);
  let over = 0;
  let total = 0;
  const W = part.width;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = y * W + x;
      if (part.data[i] === 0) continue;
      total++;
      if (tail.mask.data[i] === 0) continue;
      over++;
      let best = 0;
      let bd = Infinity;
      tail.spans.forEach((s, k) => {
        const d = segmentDistance([x, y], s.a, s.b);
        if (d < bd) {
          bd = d;
          best = k;
        }
      });
      counts[best]++;
    }
  }
  return { counts, over, total };
}

/**
 * Issue #437: how many interior pixel steps along `span` (`a -> b`, sampled at
 * `(s + 0.5) / ceil(|b - a|)` for `s = 0 .. ceil(|b - a|) - 1`) land on an
 * opaque pixel of `mask`. Consecutive vertical links `[y0, y1]`, `[y1, y2]`
 * sample half-open row intervals `[y0, y1)`, `[y1, y2)` with no shared boundary
 * pixel at the joint `y1`, so a link strictly on one side of a horizontal seam
 * takes 0 pixels on the other part.
 */
export function spanCrosses(span: Pick<TailSpan, 'a' | 'b'>, mask: Mask): number {
  checkSpan(span, 'span');
  const [x0, y0] = span.a;
  const [x1, y1] = span.b;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy)));
  let count = 0;
  for (let s = 0; s < steps; s++) {
    const t = (s + 0.5) / steps;
    const x = Math.floor(x0 + t * dx);
    const y = Math.floor(y0 + t * dy);
    if (x >= 0 && x < mask.width && y >= 0 && y < mask.height && mask.data[y * mask.width + x] !== 0) count++;
  }
  return count;
}
