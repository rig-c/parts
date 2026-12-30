import { foreignPaintingReceiver, paintingReceiverAt } from './paintingowner.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { connectedComponents } from './raster/components.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { EDGE_CONTRAST, EDGE_OWNER_ALPHA, type PaintingAllocationReading, type PaintingEdgeOptions, type PaintingEdgeResult } from './paintingedges-contract.ts';
import { type Decision, estimateCoverage } from './paintingedges-coverage.ts';
import { checkEdgeInputs } from './paintingedges-input.ts';

export {
  EDGE_RADIUS, EDGE_OWNER_ALPHA, EDGE_CONTRAST, PAINTING_ALLOCATION_FILE, PAINTING_EDGE_COVERAGE_TRANSFER,
  type PaintingEdgeSkips, type PaintingEdgeResult, type PaintingAllocationReading, type PaintingAllocationEvent, type PaintingEdgeOptions,
} from './paintingedges-contract.ts';

/** See the invariant above {@link EDGE_RADIUS}. Modifies `parts` (full rig canvases, draw order) in place. */
function applyPaintingEdges(
  parts: Raster[], srcr: Raster, options: PaintingEdgeOptions,
  existing?: { parts: Raster[]; defects: Uint8Array },
  readDecision?: (q: Decision, alpha: number) => void,
): PaintingEdgeResult {
  const { owner: allocation, visibility } = options;
  const events: Array<{ p: number; front: number; behind: number; target: number; affected: number[]; status: string; reason: string }> = [];
  const reading: PaintingAllocationReading | undefined = allocation === undefined ? undefined
    : { supplier: allocation.supplier, refused: {}, lineage: allocation.faults, fallbackHeld: 0, coverageTransfers: [] };
  const W = srcr.width;
  const H = srcr.height;
  const n = parts.length;
  const { busy, declaredFigure, preSupport, supports, fill, near, cap, skipped, decisions, locked,
    resolved, unseparated, alphaOf, alphaMaterials } = estimateCoverage(parts, srcr, options);
  // Every write is planned first, per part, so a part's pieces can be held before anything lands.
  type RGBA = readonly [number, number, number, number];
  type Material = readonly [number, number];
  const planned: Array<Map<number, RGBA>> = parts.map(() => new Map());
  const materials: Array<Map<number, Material>> | undefined = visibility === undefined ? undefined : parts.map(() => new Map());
  const write = (i: number, p: number, rgba: RGBA, material: Material = [0, 0]): void => {
    planned[i].set(p, rgba);
    materials?.[i].set(p, material);
  };
  const plan = (i: number, p: number, r: number, g: number, bl: number, al: number, material?: Material): void => {
    const d = parts[i].data;
    const s = p * 4;
    if (d[s] === r && d[s + 1] === g && d[s + 2] === bl && d[s + 3] === al) return;
    if (busy && al > d[s + 3] && !supports(i, p)) {
      skipped.support++;
      return;
    }
    write(i, p, [r, g, bl, al], material);
  };
  /** Per part, the pixels it fills as BEHIND, with the FRONT part over them. */
  const fills: Array<Map<number, number>> = parts.map(() => new Map());
  decisions.forEach((q, k) => {
    const s = q.p * 4;
    const P = [srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]];
    // An existing BEHIND surface keeps its own colour. Unmix FRONT against
    // that same surface so the pair still reconstructs the painting.
    const behind = q.behind >= 0 && parts[q.behind].data[s + 3] >= EDGE_OWNER_ALPHA ? parts[q.behind] : undefined;
    const cb = behind === undefined ? q.cb : [behind.data[s], behind.data[s + 1], behind.data[s + 2]];
    const behindRgb = behind === undefined ? 0 : visibility?.sample(behind, q.p)[0] ?? 0;
    const unmixAt = (c: number, a: number): number => Math.min(255, Math.max(0, Math.round(cb[c] + ((P[c] - cb[c]) * 255) / a)));
    // FRONT's colour is clamped to 0..255, so a pixel the two colours cannot mix at that coverage (a painted line darker or
    // lighter than both) would miss the painting: FRONT's coverage rises to the least that brings the composite within half
    // the contrast floor of it (at full coverage it is the painting).
    const miss = (a: number): number => Math.max(...[0, 1, 2].map((c) => Math.abs(Math.round((unmixAt(c, a) * a + cb[c] * (255 - a)) / 255) - P[c])));
    let alpha = alphaOf[k];
    if (alpha > 0 && alpha < 255) while (alpha < 255 && 2 * miss(alpha) > EDGE_CONTRAST) alpha++;
    if (alpha >= 255 - OPAQUE_ALPHA_ABOVE) alpha = 255;
    const unmix = (c: number): number => unmixAt(c, alpha);
    readDecision?.(q, alpha);
    if (allocation !== undefined && q.behind >= 0) {
      const { target, reason } = paintingReceiverAt(allocation, q.p);
      const affected = target < 0 ? [] : [...new Set([target, q.front, q.behind].filter(i => i >= target))];
      const event = { p: q.p, front: q.front, behind: q.behind, target, affected, status: 'refused', reason };
      events.push(event);
      if (target < 0) return;
      if (affected.some(i => !options.editable[i] || options.keep?.[i]?.data[q.p] === 1 || options.feathered?.[i]?.data[q.p] === 1) ||
        affected.some(i => i !== target && options.movingPair?.(i, target) === true)) {
        event.reason = 'protected-receiver';
        return;
      }
      if (target === q.front) {
        if (alpha === 0) {
          plan(q.front, q.p, P[0], P[1], P[2], 255);
          event.status = 'front-zero';
          return;
        }
        event.status = 'front-unmix';
      } else {
        plan(target, q.p, P[0], P[1], P[2], 255);
        for (const i of affected) if (i !== target) plan(i, q.p, 0, 0, 0, 0);
        event.status = 'assigned';
        return;
      }
    }
    // Busy ground: a BEHIND raise outside BEHIND's own support is refused in `plan`, so FRONT is not lowered there either —
    // FRONT keeps the coverage it had, and a seam whose two supports do not overlap is never left transparent.
    // The refused BEHIND raise below is the one counted in `skipped.support`.
    const behindRefused = busy && q.behind >= 0 && alpha < 255 && parts[q.behind].data[s + 3] < 255 && !supports(q.behind, q.p);
    const keepFront = behindRefused && alpha < parts[q.front].data[s + 3];
    if (keepFront) {
      // FRONT keeps its coverage: nothing is planned for it here.
    } else if (alpha === 0) plan(q.front, q.p, 0, 0, 0, 0);
    else if (alpha === 255) plan(q.front, q.p, P[0], P[1], P[2], 255);
    else plan(q.front, q.p, unmix(0), unmix(1), unmix(2), alpha,
      visibility === undefined ? undefined : [visibility.union(0, behindRgb), alphaMaterials![k]]);
    if (q.behind >= 0 && alpha < 255) {
      if (alpha === 0) plan(q.behind, q.p, P[0], P[1], P[2], 255);
      else plan(q.behind, q.p, cb[0], cb[1], cb[2], 255, [behindRgb, 0]);
      fills[q.behind].set(q.p, q.front);
    }
  });
  // Clean refusals belong to the same plan as allocations, before its one
  // applied piece guard. A scratch legacy evaluation supplies the predicate.
  const fallback: Array<{ p: number; part: number; desired: readonly number[] }> = [];
  for (const event of events) {
    if (event.status !== 'refused' || existing === undefined || existing.defects[event.p] === 1) continue;
    for (let i = 0; i < n; i++) {
      const rgba = existing.parts[i].data.subarray(event.p * 4, event.p * 4 + 4);
      const pre = parts[i].data.subarray(event.p * 4, event.p * 4 + 4);
      if (pre.every((v, c) => v === rgba[c])) planned[i].delete(event.p);
      else {
        write(i, event.p, [rgba[0], rgba[1], rgba[2], rgba[3]], visibility?.sample(existing.parts[i], event.p));
        fallback.push({ p: event.p, part: i, desired: Array.from(rgba) });
      }
    }
  }
  // A part's art (alpha above the floor) keeps its pieces: rigc takes one closed outline per mesh, read 4-connected
  // (`CONTOUR_ONE_ISLAND`). A new piece holding none of the part's art is not written.
  planned.forEach((writes, i) => {
    if (writes.size === 0) return;
    const before = newMask(W, H);
    for (let p = 0; p < W * H; p++) before.data[p] = parts[i].data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    const after = (): Mask => {
      const m = newMask(W, H);
      m.data.set(before.data);
      for (const [p, v] of writes) m.data[p] = v[3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
      return m;
    };
    const was = connectedComponents(before, 4);
    let now = connectedComponents(after(), 4);
    const pieces = new Map<number, Set<number>>();
    for (let p = 0; p < W * H; p++) {
      const o = was.labels[p];
      const l = now.labels[p];
      if (o === 0 || l === 0) continue;
      const set = pieces.get(o) ?? new Set<number>();
      set.add(l);
      pieces.set(o, set);
    }
    // A piece of art the step would split: each cut-off part of it is joined back to its largest part along the path that
    // restores the fewest lowered pixels (a 0-1 search inside the piece as it was) and retains their support.
    for (const [o, set] of pieces) {
      if (set.size < 2) continue;
      const labels = [...set].sort((u, v) => now.stats[v].area - now.stats[u].area || u - v);
      const main = labels[0];
      const cost = new Int32Array(W * H).fill(-1);
      const from = new Int32Array(W * H).fill(-1);
      const deque = new Int32Array(2 * W * H + 2);
      let head = W * H + 1;
      let tail = head;
      const nowOver = after();
      for (let p = 0; p < W * H; p++) {
        if (now.labels[p] === main && was.labels[p] === o) {
          cost[p] = 0;
          deque[tail++] = p;
        }
      }
      while (head < tail) {
        const p = deque[head++];
        const x = p % W;
        for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
          if (q < 0 || q >= W * H || was.labels[q] !== o) continue;
          const step = nowOver.data[q] === 1 ? 0 : 1;
          if (cost[q] !== -1 && cost[q] <= cost[p] + step) continue;
          cost[q] = cost[p] + step;
          from[q] = p;
          if (step === 0) deque[--head] = q;
          else deque[tail++] = q;
        }
      }
      for (const l of labels.slice(1)) {
        let best = -1;
        for (let p = 0; p < W * H; p++) if (now.labels[p] === l && cost[p] >= 0 && (best < 0 || cost[p] < cost[best])) best = p;
        for (let p = best; p >= 0 && cost[p] > 0; p = from[p]) {
          if (nowOver.data[p] === 0 && writes.has(p)) {
            if (allocation === undefined) writes.delete(p);
            else {
              // Keep the original colour at the least alpha that retains this
              // art bridge. Its guarded support is identical to restoring the
              // original pixel, including clean fallbacks and silhouettes.
              const offset = p * 4;
              const original = parts[i].data;
              write(i, p, [original[offset], original[offset + 1], original[offset + 2], OPAQUE_ALPHA_ABOVE + 1], [visibility?.sample(parts[i], p)[0] ?? 0, 0]);
            }
            skipped.pieces++;
          }
        }
      }
    }
    now = connectedComponents(after(), 4);
    const holdsArt = new Uint8Array(now.count);
    for (let p = 0; p < W * H; p++) if (before.data[p] === 1) holdsArt[now.labels[p]] = 1;
    for (const [p] of [...writes]) {
      const l = now.labels[p];
      if (l !== 0 && holdsArt[l] === 0) {
        writes.delete(p);
        skipped.pieces++;
        // A fill BEHIND cannot take: FRONT takes the painting's pixel whole, so the composite there is still the painting
        // (FRONT is later in draw order, so its own pieces are held after this).
        const front = fills[i].get(p);
        if (front !== undefined) {
          if (busy && !supports(front, p)) skipped.support++;
          else write(front, p, [srcr.data[p * 4], srcr.data[p * 4 + 1], srcr.data[p * 4 + 2], 255]);
        }
      }
    }
  });
  const effective = (part: number, p: number): ArrayLike<number> => planned[part].get(p) ?? parts[part].data.subarray(p * 4, p * 4 + 4);
  if (reading !== undefined) {
    for (const row of fallback) {
      const rgba = effective(row.part, row.p);
      if (row.desired.some((v, c) => v !== rgba[c])) reading.fallbackHeld++;
    }
  }
  for (const event of events) {
    const offset = event.p * 4;
    const desired = [srcr.data[offset], srcr.data[offset + 1], srcr.data[offset + 2], 255];
    if (event.status === 'assigned') {
      const held = event.affected.filter(i => {
        const expected = i === event.target ? desired : [0, 0, 0, 0];
        const rgba = effective(i, event.p);
        return expected.some((v, c) => v !== rgba[c]);
      });
      if (held.length > 0) {
        if (!held.includes(event.target) && event.target === event.behind && held.every(i => i === event.front)) {
          // Keep the original FRONT colour at the least coverage that preserves
          // the guarded art bridge. BEHIND already carries its accepted own P.
          const front = parts[event.front].data;
          write(event.front, event.p, [front[offset], front[offset + 1], front[offset + 2], OPAQUE_ALPHA_ABOVE + 1],
            [visibility?.sample(parts[event.front], event.p)[0] ?? 0, 0]);
          event.status = 'retained-front';
        } else {
          for (const i of event.affected) planned[i].delete(event.p);
          event.status = 'refused';
          event.reason = 'piece-guard-allocation-held';
        }
      }
    } else if (event.status === 'front-zero') {
      const rgba = effective(event.front, event.p);
      if (desired.some((v, c) => v !== rgba[c])) {
        planned[event.front].delete(event.p);
        event.status = 'refused';
        event.reason = 'front-owner-zero-coverage-held';
      }
    }
    if (event.status === 'refused' && reading !== undefined) reading.refused[event.reason] = (reading.refused[event.reason] ?? 0) + 1;
  }
  const changed = parts.map(() => newMask(W, H));
  planned.forEach((writes, i) => {
    const d = parts[i].data;
    for (const [p, v] of writes) {
      d.set(v, p * 4);
      if (visibility !== undefined) visibility.write(parts[i], p, materials![i].get(p)!);
      changed[i].data[p] = 1;
    }
  });
  // Complete the existing allocation only where the final stack draws nothing.
  // Read every candidate before writes, retaining a four-connected witness in
  // the receiver's existing art and all authored soft/locked boundaries.
  const restore = fill.filter(([p, front]) => {
    if (options.figure?.data[p] !== 1 || !options.editable[front] || locked[p] === 1 ||
      options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1) ||
      (busy && !supports(front, p)) || parts.some(r => r.data[p * 4 + 3] > 0)) return false;
    const d = parts[front].data, x = p % W;
    return (x > 0 && d[(p - 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (x + 1 < W && d[(p + 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (p >= W && d[(p - W) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (p + W < W * H && d[(p + W) * 4 + 3] > OPAQUE_ALPHA_ABOVE);
  });
  // Freeze the final rest witnesses before filling: a new write cannot supply
  // another pixel's owner. Keep the existing allocation and all soft boundaries.
  // Busy-ground figure/support policy is a separate contract.
  const figure = options.figure;
  if (!busy && figure !== undefined) {
    for (let y = 1; y + 1 < H; y++) {
      for (let x = 1; x + 1 < W; x++) {
        const p = y * W + x;
        if (locked[p] === 1 ||
          options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1)) continue;
        const neighbours = [p - 1, p + 1, p - W, p + W];
        if (![p, ...neighbours].every(q => figure.data[q] === 1 && srcr.data[q * 4 + 3] > 0)) continue;
        // PIL's integer source-over alpha, including divide-by-255 rounding.
        let alpha = 0;
        for (const part of parts) {
          const a = part.data[p * 4 + 3];
          const t = a * 255 + alpha * (255 - a) + 128;
          alpha = ((t >>> 8) + t) >>> 8;
        }
        if (alpha === 0 || alpha >= 128) continue;
        // The gap rule's distances and front-first ties, restricted to owners
        // with a four-connected witness in the assembled rest output.
        let front = -1;
        let distance = cap;
        for (let k = n - 1; k >= 0; k--) {
          if (near[k][p] < distance && neighbours.some(q => parts[k].data[q * 4 + 3] > 0)) {
            front = k;
            distance = near[k][p];
          }
        }
        // Complete an existing surface in front before adding opaque paint
        // beneath it. Without a witnessed holder, retain the gap allocation.
        for (let k = n - 1; k >= 0; k--) {
          if (parts[k].data[p * 4 + 3] > 0 && neighbours.some(q => parts[k].data[q * 4 + 3] > 0)) {
            front = k;
            break;
          }
        }
        if (front < 0 || !options.editable[front]) continue;
        // A covered edge decision can return before setting locked[p].
        if (parts.some((part, k) => k !== front && part.data[p * 4 + 3] > 0 && options.movingPair?.(front, k) === true)) continue;
        restore.push([p, front]);
      }
    }
  }
  // Busy restoration reads frozen pre-step support and pre-restoration art.
  // Neither owner allocation nor a newly restored pixel supplies a witness.
  if (declaredFigure !== undefined && preSupport !== undefined) {
    for (let p = 0; p < W * H; p++) {
      if (declaredFigure.data[p] !== 1 || srcr.data[p * 4 + 3] === 0 || locked[p] === 1 ||
        options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1)) continue;
      const x = p % W;
      const neighbours = [
        ...(x > 0 ? [p - 1] : []), ...(x + 1 < W ? [p + 1] : []),
        ...(p >= W ? [p - W] : []), ...(p + W < W * H ? [p + W] : []),
      ];
      let alpha = 0;
      for (const part of parts) {
        const a = part.data[p * 4 + 3];
        const t = a * 255 + alpha * (255 - a) + 128;
        alpha = ((t >>> 8) + t) >>> 8;
      }
      if (alpha >= 128 || (alpha > 0 && (neighbours.length !== 4 ||
        !neighbours.every(q => declaredFigure.data[q] === 1 && srcr.data[q * 4 + 3] > 0)))) continue;
      const qualifies = (k: number): boolean => options.editable[k] &&
        neighbours.some(q => preSupport[k][q] === 1) && neighbours.some(q => parts[k].data[q * 4 + 3] > 0);
      let front = -1;
      let distance = cap;
      for (let k = n - 1; k >= 0; k--) {
        if (!qualifies(k)) continue;
        if (preSupport[k][p] === 1) { front = k; break; }
        if (near[k][p] < distance) { front = k; distance = near[k][p]; }
      }
      if (front < 0 || parts.some((part, k) => k !== front &&
        (preSupport[k][p] === 1 || part.data[p * 4 + 3] > 0) && options.movingPair?.(front, k) === true)) continue;
      restore.push([p, front]);
    }
  }
  for (const [p, front] of restore) {
    const s = p * 4;
    parts[front].data.set([srcr.data[s], srcr.data[s + 1], srcr.data[s + 2], 255], s);
    visibility?.painting(parts[front], p, 'both');
    changed[front].data[p] = 1;
  }
  planned.forEach((writes, i) => {
    for (const p of writes.keys()) options.written?.(i, p);
  });
  for (const [p, front] of restore) if (!planned[front].has(p)) options.written?.(front, p);
  for (const event of events) options.allocationEvent?.({ ...event, affected: [...event.affected] });
  // The legacy FRONT surface was moved to an accepted BEHIND owner. Read the
  // applied output, including restoration: a held clear is never a transfer.
  if (reading !== undefined && allocation !== undefined && existing !== undefined) {
    const groups = new Map<string, PaintingAllocationReading['coverageTransfers'][number]>();
    for (const event of events) {
      const { p, front, target } = event;
      if (event.status !== 'assigned' || target >= front ||
        existing.parts[front].data[p * 4 + 3] === 0 || parts[front].data[p * 4 + 3] !== 0 ||
        parts[target].data[p * 4 + 3] === 0) continue;
      const key = `${front}/${target}`;
      let row = groups.get(key);
      if (row === undefined) {
        row = { front: allocation.receiverNames[front], receiver: allocation.receiverNames[target],
          owner: allocation.names[allocation.pixels[p]], pixels: { count: 0, spans: [] } };
        groups.set(key, row);
      }
      const x = p % W, y = Math.floor(p / W), previous = row.pixels.spans.at(-1);
      if (previous !== undefined && previous[0] === y && previous[2] === x) previous[2]++;
      else row.pixels.spans.push([y, x, x + 1]);
      row.pixels.count++;
    }
    reading.coverageTransfers = [...groups.values()];
  }
  return { changed, resolved, unseparated, skipped, ...(reading === undefined ? {} : { allocation: reading }) };
}

/** Apply the owner-aware plan after evaluating clean fallback on scratch art. */
export function paintingEdges(parts: Raster[], srcr: Raster, options: PaintingEdgeOptions): PaintingEdgeResult {
  checkEdgeInputs(parts, srcr, options);
  const { owner: allocation, visibility } = options;
  if (allocation === undefined) return applyPaintingEdges(parts, srcr, options);
  const scratch = parts.map(r => {
    const copy = { ...r, data: new Uint8ClampedArray(r.data) };
    visibility?.clone(r, copy);
    return copy;
  });
  const decisions: Array<{ p: number; front: number; behind: number; alpha: number }> = [];
  const old = applyPaintingEdges(scratch, srcr, { ...options, owner: undefined, written: undefined }, undefined,
    (q, alpha) => decisions.push({ p: q.p, front: q.front, behind: q.behind, alpha }));
  const defects = new Uint8Array(srcr.width * srcr.height);
  // Survival is read at this edge pass's post-restoration output. Later
  // assembly stages may replace a writer; they are outside this predicate.
  for (const { p, front, behind, alpha } of decisions) {
    const owner = allocation.pixels[p];
    if (owner < 0) continue;
    const offset = p * 4;
    if (old.changed[front].data[p] === 1 && scratch[front].data[offset + 3] > 0 &&
      allocation.roots[front] !== owner) defects[p] = 1;
    if (behind < 0 || alpha !== 0 || !foreignPaintingReceiver(allocation, p, behind)) continue;
    const pre = parts[behind].data;
    const post = scratch[behind].data;
    if ([0, 1, 2].some(c => pre[offset + c] !== post[offset + c]) &&
      [0, 1, 2].every(c => post[offset + c] === srcr.data[offset + c]) && post[offset + 3] === 255) defects[p] = 1;
  }
  return applyPaintingEdges(parts, srcr, options, { parts: scratch, defects });
}
