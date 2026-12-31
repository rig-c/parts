import { type Segment } from './config.ts';
import { refuseIfAny } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type PartRecord } from './parts.ts';
import { dilate } from './raster/morph.ts';
import { type Raster } from './raster/types.ts';
import { npMean } from './pyfmt.ts';
import { type Tail, tailOverlap } from './cloth.ts';
import { bandX, rnd, isOn, type Strand, PENDANT_MIN_ROWS, STRAND_LINK_AT, STRAND_AMPS, pendantRows, hangingStrands, strandNote } from './propose-measure.ts';
import { type DraftContext, type Placement, placement, konst } from './propose-basis.ts';

export function draftAccessories(context: DraftContext, tails: readonly Tail[]): void {
  const {
    P, gridR, regions, meshes, multiPartClaimed, notes, B, tracks, orSaid, C,
  } = context;
  // ---- accessories: rigid body + pendant chain where the part narrows, or one pendulum chain per hanging strand
  for (const [tag, bname, par] of [
    ['headwear', 'hairpin', 'head'],
    ['earwear', 'earring', 'head'],
  ] as const) {
    // Every part with the tag (a plan may take both runs' layers): the biggest
    // gets the bone and chain, the rest ride the head rigidly. A stable sort,
    // as Python's `sorted` is.
    const cands = [...P.byTag(tag)].filter((q) => !multiPartClaimed.has(q.name)).sort((a, b) => b.opaque_px - a.opaque_px);
    // Issue #391: a layer of the tag lying on a tail the back hair recipe drafted rides the links it overlaps — the
    // spans of the tail its pixels over the tail's art fall nearest — and not head: its mesh names those bones and no
    // others, so every vertex weights by the rule the tail's own art does. The links are read off the overlap, never
    // off the part's name. A layer over no link keeps its rule below. Only with the recipe: without it no tail moves
    // by the world, and nothing here runs.
    const rides = (q: PartRecord): boolean => {
      const segments: Segment[] = [];
      const links: string[] = [];
      const said: string[] = [];
      for (const tail of tails) {
        const o = tailOverlap(tail, P.alpha(q), q);
        if (!tail.spans.some((sp, k) => sp.link && o.counts[k] > 0)) continue;
        const on: string[] = [];
        tail.spans.forEach((sp, k) => {
          if (o.counts[k] === 0) return;
          on.push(`${sp.link ? sp.bone : `${sp.bone}'s fixed segment`} ${o.counts[k]}`);
          // A link is named, so its segment is the link as the bones declare it; the head's span is written out, as the tail's mesh writes it.
          segments.push(sp.link ? sp.bone : [sp.bone, sp.a, sp.b]);
          if (sp.link) links.push(sp.bone);
        });
        said.push(`${o.over} of its ${o.total} px lie over ${tail.part}'s art, nearest ${tail.part}'s spans ${on.join(', ')} px`);
      }
      if (links.length === 0) return false;
      const [g, r] = gridR(q);
      delete regions[q.name];
      meshes[q.name] = { grid: g, r, segments };
      notes.push(
        `${q.name} (${q.from}): wraps a tail config.cloth."back hair" drafts — ${said.join('; ')} — so its mesh's segments are those spans and it rides the links ${links.join(', ')} with the tail, not head; no ${tag} bone, pendant or strand chain is drafted for it (issue #391)`,
      );
      return true;
    };
    for (const q of cands.slice(1)) {
      if (rides(q)) continue;
      regions[q.name] = 'head';
      notes.push(`${q.name} (${q.from}): second ${tag} layer, rigid on head`);
      // A region cannot swing, so strands found on it are only said.
      const pr = pendantRows(P, q);
      const strands = hangingStrands(P, q, tag === 'earwear' || pr.pendH > 0.8 * q.h ? 0 : pr.j);
      if (strands.length > 0) notes.push(strandNote(q, strands, [], strands, 'it rides the head as a region'));
    }
    for (const p of cands.slice(0, 1)) {
      if (rides(p)) continue;
      const [g, r] = gridR(p);
      const fullMask = dilate(P.alpha(p), 7);
      const onArt = (pts: ReadonlyArray<readonly [number, number]>): boolean => pts.every((q) => isOn(fullMask, q[0], q[1]));
      const im = P.images.get(p.name) as Raster;
      const own = (x: number, y: number): number => (im.data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0);
      const { rows, j, pendH } = pendantRows(P, p);
      const bodyRows = j > 0 ? j : rows.length;
      const colsIn = (r0: number, r1: number): number[] => {
        const out: number[] = [];
        for (let x = 0; x < p.w; x++) {
          for (let y = r0; y < r1; y++) {
            if (own(x, y)) {
              out.push(x);
              break;
            }
          }
        }
        return out;
      };
      const byx = colsIn(0, bodyRows);
      const allPendant = tag === 'earwear' || pendH > 0.8 * rows.length;
      // Strands: searched below the body, or over the whole part when it is all pendant.
      const strands = hangingStrands(P, p, allPendant ? 0 : j);
      // One pendulum chain per strand, in place of the part's single pendant
      // chain: a chain at the mean x of several strands hangs between them.
      const strandChains = (parent: string): { segs: Segment[]; chained: string[]; dropped: Strand[] } => {
        const segs: Segment[] = [];
        const chained: string[] = [];
        const dropped: Strand[] = [];
        strands.forEach((st, k) => {
          const h = st.bottom - st.top + 1;
          const why: Placement[] = [];
          const pts: Array<[number, number]> = [st.top, st.top + h * STRAND_LINK_AT].map((y, i) => {
            const w = placement('mask', i === 0 ? `link 0: the strand's centroid x in the band at its top row` : `link 1: the strand's centroid x in the band ${STRAND_LINK_AT} of its height below its top row`, {
              parts: [p.name],
              constants: i === 0 ? [] : [konst('of_strand_height', STRAND_LINK_AT)],
            });
            why.push(w);
            return [orSaid(bandX(st.mask, y), st.x, "no art in the band: the strand's centre x", w), y];
          });
          const tipWhy = placement('mask', "the strand's bottom row, at its centroid x in the band there", { parts: [p.name] });
          const tip: [number, number] = [orSaid(bandX(st.mask, st.bottom), pts[pts.length - 1][0], "no art in the band: the last link's x", tipWhy), st.bottom];
          if (!onArt([...pts, tip])) {
            dropped.push(st);
            return;
          }
          const name = `${bname}_strand${k}_`;
          C(name, parent, pts, tip, why, tipWhy);
          // The head stub at the strand's top is what an all-pendant part hangs from, as the single pendant chain's mesh does.
          if (parent === par) segs.push(['head', rnd([pts[0][0], st.top - 7]), rnd([pts[0][0], st.top + 1])]);
          segs.push(name);
          chained.push(name);
          tracks.push({ chain: name, amps: [...STRAND_AMPS], period: 2.0, phase: 0.2, lag: 0.12 });
        });
        return { segs, chained, dropped };
      };
      if (allPendant && strands.length > 0) {
        const sc = strandChains(par);
        notes.push(strandNote(p, strands, sc.chained, sc.dropped, 'a chain down it would run off the art'));
        if (sc.chained.length > 0) {
          delete regions[p.name];
          meshes[p.name] = { grid: g, r, segments: sc.segs };
          continue;
        }
      }
      if (allPendant) {
        // All pendant: a chain from the part's own top.
        const topRows = Math.min(p.h, Math.max(4, Math.floor(rows.length / 5)));
        const cols = colsIn(0, topRows);
        const x = p.x + (cols.length > 0 ? npMean(cols) : p.w / 2);
        const topWhy = placement('mask', `the mean opaque column of ${p.name}'s top ${topRows} rows, 3 px below its top`, {
          parts: [p.name],
          constants: [konst('px_below_top', 3)],
          fallback: cols.length > 0 ? null : 'no opaque column in those rows: the centre x of its box',
        });
        if (!onArt([[x, p.y + 3]])) {
          B(bname, par, [x, p.y + 3], topWhy);
          delete regions[p.name];
          meshes[p.name] = { grid: g, r, segments: [[bname, rnd([x, p.y]), rnd([x, p.y + p.h])]] };
          notes.push(`${p.name}: pendant top is off the art -> rigid bone, no chain`);
          continue;
        }
        C(bname, par, [[x, p.y + 3]], [x, p.y + p.h - 1], [topWhy], placement('mask', `the bottom row of ${p.name}, at link 0's x`, { parts: [p.name] }));
        meshes[p.name] = { grid: g, r, segments: [['head', rnd([x, p.y - 7]), rnd([x, p.y + 1])], bname] };
        tracks.push({ chain: bname, amps: [5.0], period: 2.0, phase: 0.25, lag: 0.0 });
        continue;
      }
      if (byx.length === 0) {
        // The reference's `byx.min()` raises here; a refusal names what it could not measure.
        refuseIfAny([
          {
            code: 'PROPOSE_ACCESSORY_BODY',
            object: `part "${p.name}" (${p.from})`,
            detail: `has no opaque pixel above its pendant rows (${pendH} of ${rows.length} rows from the bottom); a body to hang the ${bname} bone on is required`,
          },
        ]);
      }
      const by: number[] = [];
      for (let y = 0; y < bodyRows; y++) if (rows[y] > 0) by.push(y);
      const cy = p.y + npMean(by);
      const xl = p.x + byx[0];
      const xr = p.x + byx[byx.length - 1];
      // The pendant's lower half: clear of the body's fringe.
      const lowFrom = pendH > 0 ? j + Math.floor(pendH / 2) : 0;
      const lowCols: number[] = [];
      for (let y = lowFrom; y < p.h; y++) for (let x = 0; x < p.w; x++) if (own(x, y)) lowCols.push(x);
      const px = p.x + (lowCols.length > 0 ? npMean(lowCols) : p.w / 2);
      const near = Math.abs(px - xl) < Math.abs(px - xr) ? xl : xr;
      const far = near === xl ? xr : xl;
      const start: [number, number] = [near + (px - near) * 0.6 + (near === xl ? 47 : -47), cy];
      B(
        bname,
        par,
        start,
        placement('mask', `0.6 of the way from the near edge of ${p.name}'s body to its pendant's mean opaque column, 47 px further in, at the body's mean opaque row`, {
          parts: [p.name],
          constants: [konst('share_near_edge_to_pendant', 0.6), konst('px_further_in', 47)],
          fallback: lowCols.length > 0 ? null : "no opaque pixel in the pendant's lower half: the centre x of its box as the pendant's column",
        }),
        [far, cy],
        placement('mask', `the far edge of ${p.name}'s body, at its mean opaque row`, { parts: [p.name] }),
      );
      // The body's two fixed segments come first and stay: they are what holds the body still while a strand swings.
      const segs: Segment[] = [
        [bname, rnd(start), rnd([far, cy])],
        [bname, rnd([near, cy - 12]), rnd([start[0], cy + 18])],
      ];
      if (strands.length > 0) {
        // The body's full width at its mean row: without it the body's near side
        // is held only by the reference's two segments, and a strand's pull
        // reaches it (measured on the synthetic crown: 1.07 px off its bone
        // without this segment, 0.55 px with it).
        segs.push([bname, rnd([xl, cy]), rnd([xr, cy])]);
        const sc = strandChains(bname);
        segs.push(...sc.segs);
        notes.push(strandNote(p, strands, sc.chained, sc.dropped, 'a chain down it would run off the art'));
        meshes[p.name] = { grid: g, r, segments: segs };
        continue;
      }
      const tpts: Array<[number, number]> = [
        [px, p.y + j],
        [px, p.y + j + pendH * 0.45],
        [px, p.y + p.h - 1],
      ];
      if (pendH >= PENDANT_MIN_ROWS && !onArt(tpts)) {
        notes.push(`${p.name}: pendant chain would run off the art -> no tassel chain (add one by hand if it swings)`);
      } else if (pendH >= PENDANT_MIN_ROWS) {
        const y0 = p.y + j;
        const lowFallback = lowCols.length > 0 ? null : "no opaque pixel in the pendant's lower half: the centre x of its box";
        C(
          `${bname}_tassel`,
          bname,
          [
            [px, y0],
            [px, y0 + pendH * 0.45],
          ],
          [px, p.y + p.h - 1],
          [
            placement('mask', `link 0: the mean opaque column of the lower half of ${p.name}'s pendant, at the pendant's top row`, { parts: [p.name], fallback: lowFallback }),
            placement('mask', `link 1: the same column, 0.45 of the pendant's height below its top row`, { parts: [p.name], constants: [konst('of_pendant_height', 0.45)], fallback: lowFallback }),
          ],
          placement('mask', `the bottom row of ${p.name}, at the same column`, { parts: [p.name], fallback: lowFallback }),
        );
        segs.push(`${bname}_tassel`);
        tracks.push({ chain: `${bname}_tassel`, amps: [...STRAND_AMPS], period: 2.0, phase: 0.2, lag: 0.12 });
      }
      meshes[p.name] = { grid: g, r, segments: segs };
    }
  }
}
