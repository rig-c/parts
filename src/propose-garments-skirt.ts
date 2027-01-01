import { type Segment } from './config.ts';
import { PartsError } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { type Mask, newMask } from './raster/types.ts';
import { pyFixed, pyInt, pyRound } from './pyfmt.ts';
import { pyRound as roundTo } from './round.ts';
import { RECIPE_BACK_HAIR_CHAINS, clothNote, type ClothRecipe, type ClothTarget, draftTrees, spanCrosses, swingName, type Tail, tailOverlap, type TailOverlap, type TailSpan, treeConstraints, type TreeChain, type TreeInput } from './cloth.ts';
import { rowsAny, bandX, or, pySlice, rnd } from './propose-measure.ts';
import { trunkLineOf, along, artExtent } from './propose-joints.ts';
import { type DraftContext, type Placement, placement, konst } from './propose-basis.ts';

interface SkirtContext extends DraftContext {
  hip: [number, number];
  chest: [number, number];
  clothHeld: Map<string, { tag: ClothTarget; trunks: TreeChain[] }>;
  bw: PartRecord[];
  trunk: ReturnType<typeof trunkLineOf>;
}

export function draftSkirt(context: SkirtContext, bottomwearParts: ReturnType<DraftContext['declaredPartsOf']>, namedSkirt: PartRecord | null): void {
  const {
    recipeOf, P, hip, chest, notes, regions, T, gridR, clothConstraints, clothMeshed,
    clothHeld, meshes, C, tracks, orSaid, bw, multiPartClaimed, trunk, B,
  } = context;
  // ---- skirt (bottomwear, and the topwear part config.cloth.bottomwear.part names: issue #402)
  // The fixed segments of a skirt's mesh, and the note when it hangs from the waist (pushed by the drafting loop only).
  const skirtFrame = (p: PartRecord, mask: Mask): { segs: Segment[]; hangs: string | null } => {
    let segs: Segment[] = [
      ['chest', rnd([chest[0], chest[1] - 30]), rnd([chest[0], hip[1] - 20])],
      ['hip', rnd([p.x + 0.09 * p.w, hip[1] + 5]), rnd([p.x + 0.91 * p.w, hip[1] + 5])],
    ];
    if (trunk !== null) {
      // The waist line runs across the trunk, 5 px down it from the hip, over 0.09 to 0.91 of the art's width across it.
      const [s0, s1] = artExtent(mask, p, hip, trunk.v);
      const waist = along(hip, trunk.u, 5);
      segs = [
        ['chest', rnd(along(chest, trunk.u, -30)), rnd(along(hip, trunk.u, -20))],
        ['hip', rnd(along(waist, trunk.v, s0 + 0.09 * (s1 - s0))), rnd(along(waist, trunk.v, s0 + 0.91 * (s1 - s0)))],
      ];
    }
    // Issue #262: a skirt whose art starts below the chest bone hangs from the waist. Its root is the hip line's,
    // and the chest segment goes: with it the breath carries the waistband (a vertex near the chest segment's
    // lower end takes chest weight), so the root travels with the breath while the hem, on the skirt's chains,
    // does not. A bottomwear reaching up past the chest (the long robe the hip rule above reads the waist for) has
    // art on the chest and keeps the segment. Read along the trunk where there is one, down the screen otherwise.
    const down: readonly [number, number] = trunk === null ? [0, 1] : trunk.u;
    const artTop = artExtent(mask, p, hip, down)[0];
    const chestAt = (chest[0] - hip[0]) * down[0] + (chest[1] - hip[1]) * down[1];
    if (artTop < chestAt) return { segs, hangs: null };
    return {
      segs: segs.filter((s) => typeof s === 'string' || s[0] !== 'chest'),
      hangs: `${p.name} (${p.from}): its art starts ${pyFixed(artTop - chestAt, 1)} px below chest's origin, so it hangs from the waist — its mesh takes the hip line and its skirt chains, no chest segment, and the breath does not carry its root`,
    };
  };
  // Where the recipe's trees hang on a skirt: from 20 px below the hip to 4 px above the cloth's bottom under each column, across its art.
  const skirtInput = (p: PartRecord, mask: Mask, prefix: string, r: ClothRecipe, bot = p.y + p.h, emitNotes = true): TreeInput => {
    const y0 = hip[1] + 20;
    const y0Int = Math.max(0, pyInt(y0));
    const botInt = Math.min(mask.height, pyInt(bot));
    const n = r.chains ?? RECIPE_BACK_HAIR_CHAINS;
    const into = r.split === undefined ? 1 : r.split.into;
    // All shares read the same mask. Index each visited row once, then combine only its opaque endpoints.
    const rowBounds: Array<[number, number]> = [];
    const bandBounds = (a: number, b: number): [number, number] => {
      let x0 = mask.width;
      let x1 = -1;
      for (let row = a; row < b; row++) {
        let extent = rowBounds[row];
        if (extent === undefined) {
          const offset = row * mask.width;
          let first = 0;
          while (first < mask.width && !mask.data[offset + first]) first++;
          let last = mask.width - 1;
          while (last >= first && !mask.data[offset + last]) last--;
          extent = rowBounds[row] = [first, last >= first ? last : -1];
        }
        if (extent[0] < x0) x0 = extent[0];
        if (extent[1] > x1) x1 = extent[1];
      }
      return [x0, x1];
    };
    const shareX = (y: number, f: number): number | null => {
      const [a, b] = pySlice(Math.max(0, pyInt(y - 12)), pyInt(y + 12), mask.height);
      const [x0, x1] = bandBounds(a, b);
      return x1 < x0 ? null : x0 + f * (x1 - x0);
    };
    const traceLastOpaqueY = (f: number): number => {
      let lastY = -1;
      for (let y = y0Int; y < botInt; y++) {
        const bx = shareX(y, f) ?? p.x + f * p.w;
        const rx = Math.max(0, Math.min(mask.width - 1, pyRound(bx)));
        if (mask.data[y * mask.width + rx] !== 0) {
          lastY = y;
        } else if (lastY >= y0Int) {
          let gapContinues = false;
          for (let yy = y + 1; yy <= Math.min(botInt - 1, y + 12); yy++) {
            if (mask.data[yy * mask.width + rx] !== 0) {
              gapContinues = true;
              break;
            }
          }
          if (!gapContinues) break;
        }
      }
      return lastY;
    };
    const shares: number[] = [];
    for (let k = 0; k < n; k++) {
      shares.push((k + 0.5) / n);
      if (into > 1) {
        for (let b = 0; b < into; b++) shares.push((k + (b + 0.5) / into) / n);
      }
    }
    const uniformBottom = shares.every((f) => {
      const lastY = traceLastOpaqueY(f);
      if (lastY >= botInt - 4) return true;
      if (lastY < botInt - 36 || lastY < y0Int + 4) return false;
      const txBot = Math.max(0, Math.min(mask.width - 1, pyRound(shareX(bot - 4, f) ?? p.x + f * p.w)));
      for (let yy = Math.max(y0Int, botInt - 16); yy < botInt; yy++) {
        if (mask.data[yy * mask.width + txBot] !== 0) return true;
      }
      return false;
    });
    const notedEmpty = new Set<number>();
    const cappedXAt = (maxY: number) => (y: number, f: number): number | null => {
      const yi = Math.min(maxY, Math.max(0, pyRound(y)));
      const a = Math.max(0, pyInt(y - 12));
      const b = Math.min(maxY + 1, pyInt(y + 12));
      const [x0, x1] = bandBounds(a, b);
      const raw = x1 < x0 ? (shareX(yi, f) ?? p.x + f * p.w) : x0 + f * (x1 - x0);
      const rx = Math.max(0, Math.min(mask.width - 1, pyRound(raw)));
      if (mask.data[yi * mask.width + rx] !== 0) return raw;
      let bestX: number | null = null;
      let bestDist = mask.width + 1;
      for (let x = 0; x < mask.width; x++) {
        if (mask.data[yi * mask.width + x] !== 0) {
          const d = Math.abs(x - rx);
          if (d < bestDist) {
            bestDist = d;
            bestX = x;
          }
        }
      }
      return bestX ?? raw;
    };
    return {
      prefix,
      parent: 'hip',
      rootY: y0,
      tipY: bot - 4,
      xAt: shareX,
      fallbackX: (f) => p.x + f * p.w,
      frame: `${p.name}'s art (no art in the band: that share of its box's width)`,
      edges: 'both',
      columnTip: (k, f) => {
        const col0 = Math.floor(p.x + (k / n) * p.w);
        const col1 = Math.max(col0, Math.ceil(p.x + ((k + 1) / n) * p.w) - 1);
        let colMaxY = -1;
        for (let y = y0Int; y < botInt; y++) {
          for (let x = col0; x <= col1; x++) {
            if (mask.data[y * mask.width + x] !== 0) colMaxY = y;
          }
        }
        const fc = (k + 0.5) / n;
        const trunkLastY = traceLastOpaqueY(fc);
        if (colMaxY < y0Int + 4 || trunkLastY < y0Int + 4) {
          if (emitNotes && !notedEmpty.has(k)) {
            notedEmpty.add(k);
            notes.push(
              `${p.name} (${p === namedSkirt ? p.from : 'bottomwear'}): column ${k} of ${n} (x=${col0}..${col1}, share ${roundTo(fc, 6)}) holds no cloth below the root row y=${y0Int} — no tree drafted there`,
            );
          }
          return null;
        }
        if (uniformBottom) return { tipY: bot - 4 };
        const rawLastY = traceLastOpaqueY(f);
        const lastY = rawLastY >= y0Int + 4 ? rawLastY : trunkLastY;
        const tipY = Math.min(bot - 4, Math.max(y0Int + 4, lastY - 3));
        return { tipY, xAt: cappedXAt(lastY) };
      },
    };
  };
  // Issue #416: a bottomwear part lying on the trees of the dress config.cloth.bottomwear.part names (a ruffle hem
  // See-through returned on its own) rides the links it overlaps, as a layer wrapped round a tail does (issue #391),
  // and gets no trees of its own: one skirt carries one set of trees. The dress's mesh is the tail — its fixed
  // segments and every tree link, in segment order — and the links are read off the overlap, never off the part's
  // name. Which parts ride is read here, before any bone is named, off the trees as the recipe places them (a tree's
  // points do not depend on its prefix); a part over no link keeps its own trees below. Only with the field.
  const dressTail = (p: PartRecord, segs: readonly Segment[], trees: readonly TreeChain[]): Tail => {
    const spans: TailSpan[] = [];
    for (const s of segs) if (typeof s !== 'string') spans.push({ bone: s[0], a: s[1], b: s[2], link: false });
    for (const t of trees) {
      const line = [...t.points, t.tip];
      t.points.forEach((q, i) => spans.push({ bone: `${t.chain}${i}`, a: q, b: line[i + 1], link: true }));
    }
    return { part: p.name, mask: P.alpha(p), spans };
  };
  const overLinks = (tail: Tail, q: PartRecord): { o: TailOverlap; rides: boolean } => {
    const o = tailOverlap(tail, P.alpha(q), q);
    return { o, rides: tail.spans.some((sp, k) => sp.link && o.counts[k] > 0) };
  };
  const dressRecipe = recipeOf('bottomwear');
  if (bottomwearParts !== null && bottomwearParts.list.length >= 2 && dressRecipe !== null) {
    const { field, list } = bottomwearParts;
    const object = `config.cloth."bottomwear".${field}`;
    const p0 = list[0];
    const m0 = P.alpha(p0);
    const y0 = hip[1] + 20;
    const unionMask = newMask(P.W, P.H);
    unionMask.data.set(m0.data);
    for (let idx = 1; idx < list.length; idx++) {
      const mq = P.alpha(list[idx]);
      for (let y = p0.y; y < P.H; y++) {
        let p0HasRow = false;
        for (let x = 0; x < P.W; x++) {
          if (m0.data[y * P.W + x] !== 0) {
            p0HasRow = true;
            break;
          }
        }
        if (p0HasRow) continue;
        for (let x = 0; x < P.W; x++) {
          if (mq.data[y * P.W + x] !== 0) unionMask.data[y * P.W + x] = 1;
        }
      }
    }
    const uRows = rowsAny(unionMask);
    const bot = uRows.length > 0 ? uRows[uRows.length - 1] + 1 : p0.y + p0.h;
    if (bot - 4 <= y0) {
      throw new PartsError([
        {
          code: 'PROPOSE_CLOTH_PART',
          object,
          detail: `names "${p0.name}" (${p0.from}, box y=${p0.y}..${p0.y + p0.h}), which ends above the skirt root row (y=${pyFixed(y0, 1)}) — no skirt tree link crosses "${p0.name}"`,
        },
      ]);
    }
    const [g, r] = gridR(p0);
    const { segs: fixedSegs, hangs } = skirtFrame(p0, m0);
    if (hangs !== null) notes.push(hangs);
    const prefix = 'skirt';
    const partNamesLabel = list.map((q) => q.name).join(' -> ');
    const trees = T(list, 'bottomwear', dressRecipe, {
      ...skirtInput(p0, unionMask, prefix, dressRecipe, bot),
      tipY: bot - 4,
      frame: `${partNamesLabel}'s art (no art in the band: that share of ${p0.name}'s box width)`,
    });
    let swing: { bone: string; rest: number } | null = null;
    if (dressRecipe.swing !== undefined && trees.length > 0) {
      const cx = or(bandX(unionMask, y0, { frac: 0.5 }), p0.x + 0.5 * p0.w);
      const first = trees[0].points.length > 1 ? trees[0].points[1][1] : trees[0].tip[1];
      const at: [number, number] = [cx, y0];
      const tipAt: [number, number] = [cx, first];
      B(
        swingName(prefix),
        'hip',
        at,
        placement('mask', `the centre of ${partNamesLabel}'s art in the 24-row band at the root row (20 px below hip's y)`, { parts: list.map((q) => q.name), bones: ['hip'], constants: [konst('share_across', 0.5)] }),
        tipAt,
        placement('derived', `straight down from the swing's origin to the row of the first tree's second link (one link long)`, { bones: [`${trees[0].chain}0`] }),
      );
      swing = { bone: swingName(prefix), rest: roundTo((Math.atan2(-(rnd(tipAt)[1] - rnd(at)[1]), rnd(tipAt)[0] - rnd(at)[0]) * 180) / Math.PI, 6) };
    }
    const made = treeConstraints(trees, dressRecipe, swing);
    clothConstraints.push(...made);
    const spans: Array<TailSpan & { depth: number }> = [];
    for (const s of fixedSegs) if (typeof s !== 'string') spans.push({ bone: s[0], a: s[1], b: s[2], link: false, depth: -1 });
    for (const t of trees) {
      const line = [...t.points, t.tip];
      t.points.forEach((q, i) => spans.push({ bone: `${t.chain}${i}`, a: q, b: line[i + 1], link: true, depth: t.depths[i] }));
    }
    let prevMinD = -1;
    let prevMaxD = -1;
    const linkSummary: string[] = [];
    for (let idx = 0; idx < list.length; idx++) {
      const q = list[idx];
      const mq = P.alpha(q);
      const crossedLinks = spans.filter((sp) => sp.link && spanCrosses(sp, mq) > 0);
      if (crossedLinks.length === 0) {
        const linkDesc = spans
          .filter((sp) => sp.link)
          .map((sp) => `${sp.bone} [${sp.a[0]}, ${sp.a[1]}]->[${sp.b[0]}, ${sp.b[1]}]`)
          .join(', ');
        throw new PartsError([
          {
            code: 'PROPOSE_CLOTH_PART',
            object,
            detail: `names "${q.name}" (${q.from}, box x=${q.x}..${q.x + q.w}, y=${q.y}..${q.y + q.h}), which no link of the drafted tree crosses (${linkDesc}: 0 px on "${q.name}") — every part in ${field} must be crossed by at least one link of the tree`,
          },
        ]);
      }
      const minD = Math.min(...crossedLinks.map((sp) => sp.depth));
      const maxD = Math.max(...crossedLinks.map((sp) => sp.depth));
      if (idx > 0 && (minD < prevMinD || maxD < prevMaxD)) {
        throw new PartsError([
          {
            code: 'PROPOSE_CLOTH_PART',
            object,
            detail: `names "${q.name}" after "${list[idx - 1].name}", and "${q.name}" is crossed at link depth ${minD}..${maxD} while "${list[idx - 1].name}" is crossed at depth ${prevMinD}..${prevMaxD} — list parts in order from root to tip`,
          },
        ]);
      }
      prevMinD = minD;
      prevMaxD = maxD;
      const [gq, rq] = q === p0 ? [g, r] : gridR(q);
      const qSegs: Segment[] = idx === 0 ? [...fixedSegs] : [];
      const crossedDesc: string[] = [];
      for (const sp of spans) {
        if (!sp.link) continue;
        const px = spanCrosses(sp, mq);
        if (px > 0) {
          qSegs.push(sp.bone);
          crossedDesc.push(`${sp.bone} (${px} px)`);
        }
      }
      linkSummary.push(`${q.name}: ${crossedDesc.join(', ')}`);
      delete regions[q.name];
      meshes[q.name] = { grid: gq, r: dressRecipe.split?.hold_tip === true ? Math.max(rq, gq) : rq, segments: qSegs };
      clothMeshed.set(q.name, 'bottomwear');
      multiPartClaimed.add(q.name);
    }
    notes.push(
      clothNote(
        partNamesLabel,
        'bottomwear',
        trees,
        dressRecipe,
        made.length,
        `${swing === null ? '' : ` on one shared swing, ${swing.bone} (each tree's first link takes its rotation times ${dressRecipe.swing?.scales.join('/')}, its setup rotation ${swing.rest} degrees subtracted)`} across ${list.length} parts in root-to-tip order (${linkSummary.join('; ')}) from hip, rooted 20 px below its y and tipped 4 px above ${list[list.length - 1].name}'s bottom, laid down the screen`,
      ),
    );
  }
  const riders: PartRecord[] =
    namedSkirt === null || dressRecipe === null
      ? []
      : ((): PartRecord[] => {
          const mask = P.alpha(namedSkirt);
          const tail = dressTail(namedSkirt, skirtFrame(namedSkirt, mask).segs, draftTrees(skirtInput(namedSkirt, mask, 'skirt', dressRecipe, namedSkirt.y + namedSkirt.h, false), dressRecipe));
          return bw.filter((q) => !multiPartClaimed.has(q.name) && overLinks(tail, q).rides);
        })();
  let dressDrafted: Tail | null = null;
  const skirts = (namedSkirt === null ? bw : [...bw.filter((q) => !riders.includes(q)), namedSkirt]).filter((q) => !multiPartClaimed.has(q.name));
  for (const p of skirts) {
    const [g, r] = gridR(p);
    const mask = P.alpha(p);
    const bot = p.y + p.h;
    const y0 = hip[1] + 20;
    const { segs, hangs } = skirtFrame(p, mask);
    if (hangs !== null) notes.push(hangs);
    // Issue #364: with config.cloth.bottomwear, the recipe's trees hang from the hip in place of the three keyed chains.
    const skirtRecipe = recipeOf('bottomwear');
    if (skirtRecipe !== null) {
      const prefix = skirts.length === 1 ? 'skirt' : `skirt_${p.name}`;
      const fixed = [...segs];
      const trees = T(p, 'bottomwear', skirtRecipe, skirtInput(p, mask, prefix, skirtRecipe));
      if (p === namedSkirt) dressDrafted = dressTail(p, fixed, trees);
      for (const t of trees) segs.push(t.chain);
      let swing: { bone: string; rest: number } | null = null;
      if (skirtRecipe.swing !== undefined && trees.length > 0) {
        // One link long, straight down from the centre of the root row: the hip is drafted with no tip, so it is
        // unturned and the swing's setup rotation in its frame is its own direction, -90 degrees (Spine, y up).
        const cx = or(bandX(mask, y0, { frac: 0.5 }), p.x + 0.5 * p.w);
        const first = trees[0].points.length > 1 ? trees[0].points[1][1] : trees[0].tip[1];
        const at: [number, number] = [cx, y0];
        const tipAt: [number, number] = [cx, skirtRecipe.extent === undefined ? first : y0 + first - trees[0].points[0][1]];
        B(
          swingName(prefix),
          'hip',
          at,
          placement('mask', `the centre of ${p.name}'s art in the 24-row band at the root row (20 px below hip's y)`, { parts: [p.name], bones: ['hip'], constants: [konst('share_across', 0.5)] }),
          tipAt,
          placement('derived', `straight down from the swing's origin to the row of the first tree's second link (one link long)`, { bones: [`${trees[0].chain}0`] }),
        );
        swing = { bone: swingName(prefix), rest: roundTo((Math.atan2(-(rnd(tipAt)[1] - rnd(at)[1]), rnd(tipAt)[0] - rnd(at)[0]) * 180) / Math.PI, 6) };
      }
      const made = treeConstraints(trees, skirtRecipe, swing);
      clothConstraints.push(...made);
      notes.push(
        clothNote(
          p.name,
          'bottomwear',
          trees,
          skirtRecipe,
          made.length,
          `${swing === null ? '' : ` on one shared swing, ${swing.bone} (each tree's first link takes its rotation times ${skirtRecipe.swing?.scales.join('/')}, its setup rotation ${swing.rest} degrees subtracted)`} from hip, rooted 20 px below its y and tipped 4 px above ${p.name}'s bottom, laid down the screen`,
          p === namedSkirt ? p.from : undefined,
        ),
      );
      const trunks = trees.filter((tree) => tree.parent === 'hip');
      if (skirtRecipe.extent !== undefined && trunks.length > 0) clothHeld.set(p.name, { tag: 'bottomwear', trunks });
      const fixedAbove = skirtRecipe.extent === undefined || trees.length === 0 ? {} : {
        fixed_above: {
          row: Math.min(...trunks.map((tree) => tree.points[0][1])),
          bones: fixed.map((segment) => typeof segment === 'string' ? segment : segment[0]),
        },
      };
      meshes[p.name] = { grid: g, r: skirtRecipe.split?.hold_tip === true ? Math.max(r, g) : r, segments: segs, ...fixedAbove };
      clothMeshed.set(p.name, 'bottomwear');
      continue;
    }
    for (const [tag, f, ph] of [
      ['skirt_r', 0.3, 0.3],
      ['skirt_c', 0.5, 0.34],
      ['skirt_l', 0.7, 0.38],
    ] as const) {
      const why: Placement[] = [];
      const pts: Array<[number, number]> = [0, 1, 2].map((k) => {
        const w = placement('mask', `link ${k}: ${f} of the way across ${p.name}'s art in the 24-row band at ${k}/3 of the way from 20 px below hip's y to 4 px above its bottom`, {
          parts: [p.name],
          bones: ['hip'],
          constants: [konst('share_across', f), konst('share_of_span', k / 3)],
        });
        why.push(w);
        return [orSaid(bandX(mask, y0 + (k * (bot - 4 - y0)) / 3, { frac: f }), p.x + f * p.w, `no art in the band: ${f} of its box's width`, w), y0 + (k * (bot - 4 - y0)) / 3];
      });
      const tipWhy = placement('mask', `4 px above ${p.name}'s bottom, ${f} of the way across its art in the band 10 px above its bottom`, { parts: [p.name], constants: [konst('share_across', f)] });
      C(tag, 'hip', pts, [orSaid(bandX(mask, bot - 10, { frac: f }), pts[pts.length - 1][0], "no art in the band: the last link's x", tipWhy), bot - 4], why, tipWhy);
      segs.push(tag);
      tracks.push({ chain: tag, amps: [0.15, 0.35, 0.7], period: 4.0, phase: ph, lag: 0.07 });
    }
    meshes[p.name] = { grid: g, r, segments: segs };
  }
  // Issue #416: each rider's mesh takes the dress's spans its pixels over the dress's art fall nearest — a link by its
  // bone, a fixed segment written out as the dress's mesh writes it — so every vertex weights by the rule the dress's
  // own art does, and the note names each span with its pixel count.
  for (const q of riders) {
    const tail = dressDrafted as Tail | null;
    if (tail === null) break;
    const { o } = overLinks(tail, q);
    const segments: Segment[] = [];
    const links: string[] = [];
    const on: string[] = [];
    tail.spans.forEach((sp, k) => {
      if (o.counts[k] === 0) return;
      on.push(`${sp.link ? sp.bone : `${sp.bone}'s fixed segment`} ${o.counts[k]}`);
      segments.push(sp.link ? sp.bone : [sp.bone, sp.a, sp.b]);
      if (sp.link) links.push(sp.bone);
    });
    const [g, r] = gridR(q);
    meshes[q.name] = { grid: g, r, segments };
    notes.push(
      `${q.name} (${q.from}): lies on the trees of ${tail.part}, which config.cloth."bottomwear".part names — ${o.over} of its ${o.total} px lie over ${tail.part}'s art, nearest its spans ${on.join(', ')} px — so its mesh's segments are those spans and it rides the links ${links.join(', ')} with the dress; no trees of its own are drafted for it, so the skirt carries one set (issue #416)`,
    );
  }
}
