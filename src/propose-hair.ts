import { type Point, type Segment } from './config.ts';
import { PartsError, refuseIfAny } from './errors.ts';
import { headAxes } from './headframe.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { dilate } from './raster/morph.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { npMean, pyFixed, pyInt, pyRound } from './pyfmt.ts';
import { backHairMasses, type BackHairMass, backHairMassTrees, RECIPE_BACK_HAIR_CHAINS, chainConstraints, clothNote, type ClothRecipe, type ClothTarget, spanCrosses, type Tail, tailOverlap, type TailSpan, treeConstraints, type TreeChain, type TreeMassInput } from './cloth.ts';
import { pySlice, rowsAny, bandX, rnd, isOn, type Strand, PENDANT_MIN_ROWS, STRAND_LINK_AT, STRAND_AMPS, pendantRows, hangingStrands, strandNote, SIDES } from './propose-measure.ts';
import { headRollOf, FRINGE_STEP_PX, columnRuns, boxEntry } from './propose-head.ts';
import { type DraftContext, type Placement, placement, konst } from './propose-basis.ts';

interface HairContext extends DraftContext {
  neckY: number;
  eyeY: number;
  head: [number, number];
  fx0: number;
  fw: number;
  clothUsed: Set<ClothTarget>;
  chin: number;
}

export function draftHairAndAccessories({
  declaredPartsOf, P, axis, neckY, fh, recipeOf, gridR, eyeY, T, clothConstraints, head, regions, meshes,
  clothMeshed, multiPartClaimed, notes, B, tracks, orSaid, C, bones, fx0, fw, clothUsed, chin,
}: HairContext): void {
  // Issue #391: the tails the back hair recipe drafts, each with its mesh's spans, which an accessory wrapped round one rides.
  const tails: Tail[] = [];
  // ---- back hair
  const backHairParts = declaredPartsOf('back hair');
  const backHairSingleSame =
    backHairParts !== null &&
    backHairParts.list.length === 1 &&
    P.headFirst('back hair').length === 1 &&
    backHairParts.list[0] === P.headFirst('back hair')[0] &&
    SIDES.every(([s]) => {
      const m = P.alpha(backHairParts.list[0]);
      for (let y = 0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
          if ((s === 'r' ? x < axis : x >= axis) && m.data[y * m.width + x] !== 0) return true;
        }
      }
      return false;
    });
  if (backHairSingleSame) {
    const p0 = backHairParts.list[0];
    if (p0.y + p0.h < neckY + 0.5 * fh) {
      throw new PartsError([
        {
          code: 'PROPOSE_CLOTH_PART',
          object: `config.cloth."back hair".${backHairParts.field}`,
          detail: `names "${p0.name}" (${p0.from}, box y=${p0.y}..${p0.y + p0.h}), which ends above the shoulders (y=${pyFixed(neckY + 0.5 * fh, 1)}), where the proposer drafts a bun bone with no tree links — no tree link crosses "${p0.name}"`,
        },
      ]);
    }
  } else if (backHairParts !== null) {
    const { field, list } = backHairParts;
    const object = `config.cloth."back hair".${field}`;
    const rawRcp = recipeOf('back hair') as ClothRecipe;
    const p0 = list[0];
    const m0 = P.alpha(p0);
    const shoulderLine = neckY + 0.5 * fh;
    const sideHasBelow = (m: Mask, s: 'r' | 'l', yMin: number): boolean => {
      const r0 = Math.max(0, Math.ceil(yMin));
      for (let y = r0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
          if ((s === 'r' ? x < axis : x >= axis) && m.data[y * m.width + x] !== 0) return true;
        }
      }
      return false;
    };
    const activeSides = SIDES.filter(([s]) => list.some((q) => sideHasBelow(P.alpha(q), s, shoulderLine)));
    if (activeSides.length === 0) {
      throw new PartsError([
        {
          code: 'PROPOSE_CLOTH_PART',
          object,
          detail: `names "${p0.name}" (${p0.from}, box y=${p0.y}..${p0.y + p0.h}), which has no art below the shoulders (y=${pyFixed(shoulderLine, 1)}) — no back hair tree link crosses "${p0.name}"`,
        },
      ]);
    }
    const unionMask = newMask(P.W, P.H);
    unionMask.data.set(m0.data);
    for (let idx = 1; idx < list.length; idx++) {
      const mq = P.alpha(list[idx]);
      for (const [s] of activeSides) {
        for (let y = 0; y < P.H; y++) {
          let p0HasRow = false;
          for (let x = 0; x < P.W; x++) {
            if ((s === 'r' ? x < axis : x >= axis) && m0.data[y * P.W + x] !== 0) {
              p0HasRow = true;
              break;
            }
          }
          if (p0HasRow) continue;
          for (let x = 0; x < P.W; x++) {
            if ((s === 'r' ? x < axis : x >= axis) && mq.data[y * P.W + x] !== 0) {
              unionMask.data[y * P.W + x] = 1;
            }
          }
        }
      }
    }
    const uRows = rowsAny(unionMask);
    const top = uRows.length > 0 ? uRows[0] : p0.y;
    const bot = uRows.length > 0 ? uRows[uRows.length - 1] + 1 : p0.y + p0.h;
    const [g, r] = gridR(p0);
    const dilated = dilate(unionMask, 31);
    const y0 = pyRound(eyeY);
    const sideOpaqueWidth = (s: 'r' | 'l'): number => {
      if (y0 < 0 || y0 >= unionMask.height) return 0;
      let w = 0;
      for (let x = 0; x < unionMask.width; x++) {
        if ((s === 'r' ? x < axis : x >= axis) && unionMask.data[y0 * unionMask.width + x]) w++;
      }
      return w;
    };
    const prefixOf = (s: 'r' | 'l'): string => `hairback_${s}`;
    const offRootsAt = (cnt: number, s: 'r' | 'l'): Array<{ bone: string; at: Point; alpha: number }> => {
      const pref = prefixOf(s);
      const im = P.images.get(p0.name) as Raster;
      const off: Array<{ bone: string; at: Point; alpha: number }> = [];
      for (let k = 0; k < cnt; k++) {
        const fc = (k + 0.5) / cnt;
        const rx = pyRound(bandX(unionMask, eyeY, { frac: fc, side: s, axis }) ?? axis);
        if (!isOn(dilated, rx, y0)) {
          const lx = rx - p0.x;
          const ly = y0 - p0.y;
          const alpha = lx >= 0 && lx < p0.w && ly >= 0 && ly < p0.h ? im.data[(ly * p0.w + lx) * 4 + 3] : 0;
          off.push({ bone: `${pref}${k}_0`, at: [rx, y0], alpha });
        }
      }
      return off;
    };
    const sideWidths = activeSides.map(([s]) => sideOpaqueWidth(s));
    const widthCap = Math.max(1, Math.min(...sideWidths.map((w) => Math.floor(w / g))));
    let maxFit = 1;
    for (let cnt = widthCap; cnt >= 1; cnt--) {
      if (activeSides.every(([s]) => offRootsAt(cnt, s).length === 0)) {
        maxFit = cnt;
        break;
      }
    }
    if (rawRcp.chains !== undefined) {
      const offRoots = activeSides.flatMap(([s]) => offRootsAt(rawRcp.chains as number, s));
      if (rawRcp.chains > widthCap || offRoots.length > 0) {
        const wR = sideOpaqueWidth('r');
        const wL = sideOpaqueWidth('l');
        throw new PartsError([
          {
            code: 'PROPOSE_CLOTH_BACK_HAIR_CHAINS',
            object: 'config.cloth."back hair".chains',
            detail:
              `declares ${rawRcp.chains} tree(s) per side on "${p0.name}", and at the root row y=${y0} the tail is ${wR} px wide on the r side and ${wL} px on the l side on a ${g} px mesh grid (at most ${maxFit} tree(s) per side fit inside the art` +
              (offRoots.length > 0 ? `; off the art: ${offRoots.map((o) => `${o.bone} at [${o.at[0]}, ${o.at[1]}] (alpha ${o.alpha})`).join(', ')}` : '') +
              `) — set chains to at most ${maxFit}, or leave chains out to derive it from the tail's width`,
          },
        ]);
      }
    }
    const massesBySide = new Map<'r' | 'l', BackHairMass[]>(activeSides.map(([s]) => [s, backHairMasses(unionMask, s, axis, y0, shoulderLine, g)]));
    const useMasses = rawRcp.chains === undefined;
    const all: TreeChain[] = [];
    let n = 0;
    const partNamesLabel = list.map((q) => q.name).join(' -> ');
    const sideTreeCounts: number[] = [];
    for (const [side] of activeSides) {
      const prefix = prefixOf(side);
      const sideMasses = massesBySide.get(side) ?? [];
      if (useMasses && sideMasses.length === 0) continue;
      const frame = `${partNamesLabel}'s art on the ${side} side of the eye axis (no art there in the band: the eye axis x)`;
      const sideMassInputs: TreeMassInput[] | undefined = useMasses
        ? sideMasses.flatMap((m): TreeMassInput[] => {
            const count = backHairMassTrees(m, g);
            return Array.from({ length: count }, (_, t): TreeMassInput => ({
              rootY: m.minY <= y0 ? eyeY : m.minY,
              tipY: m.maxY >= bot - 12 ? bot - 4 : Math.max(m.minY + 4, m.maxY - 3),
              xAt: (y, f) => bandX(m.mask, y, { frac: f, side, axis }),
              fallbackX: m.minY <= y0 && sideMasses.length === 1 && count === 1 ? () => axis : (f) => pyRound(m.minX + f * (m.maxX - m.minX)),
              frame,
              treeInMass: t,
              treesInMass: count,
            }));
          })
        : undefined;
      const sideCount = sideMassInputs !== undefined ? sideMassInputs.length : (rawRcp.chains ?? Math.min(RECIPE_BACK_HAIR_CHAINS, maxFit));
      sideTreeCounts.push(sideCount);
      const sideRcp: ClothRecipe = { ...rawRcp, chains: sideCount };
      const trees = T(list, 'back hair', sideRcp, {
        prefix,
        parent: 'head',
        rootY: eyeY,
        tipY: bot - 4,
        xAt: (y, f) => bandX(unionMask, y, { frac: f, side, axis }),
        fallbackX: () => axis,
        frame,
        edges: side,
        masses: sideMassInputs,
      });
      const made = treeConstraints(trees, sideRcp, null);
      clothConstraints.push(...made);
      n += made.length;
      all.push(...trees);
    }
    const rcp: ClothRecipe = {
      ...rawRcp,
      chains: useMasses ? Math.max(1, ...sideTreeCounts) : (rawRcp.chains ?? Math.min(RECIPE_BACK_HAIR_CHAINS, maxFit)),
    };
    const spans: Array<TailSpan & { depth: number }> = [{ bone: 'head', a: rnd(head), b: rnd([axis, top + 13]), link: false, depth: -1 }];
    for (const t of all) {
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
      const qSegs: Segment[] = [];
      const crossedDesc: string[] = [];
      for (const sp of spans) {
        const px = spanCrosses(sp, mq);
        if (px > 0) {
          qSegs.push(sp.link ? sp.bone : [sp.bone, sp.a, sp.b]);
          if (sp.link) crossedDesc.push(`${sp.bone} (${px} px)`);
        }
      }
      linkSummary.push(`${q.name}: ${crossedDesc.join(', ')}`);
      delete regions[q.name];
      meshes[q.name] = { grid: gq, r: rcp.split?.hold_tip === true ? Math.max(rq, gq) : rq, segments: qSegs };
      clothMeshed.set(q.name, 'back hair');
      multiPartClaimed.add(q.name);
    }
    notes.push(
      clothNote(
        partNamesLabel,
        'back hair',
        all,
        rcp,
        n,
        ` across ${list.length} parts in root-to-tip order (${linkSummary.join('; ')}), from head, rooted on the eye line and tipped 4 px above ${list[list.length - 1].name}'s bottom`,
      ),
    );
    tails.push({ part: p0.name, mask: unionMask, spans });
  }
  for (const p of P.headFirst('back hair')) {
    if (multiPartClaimed.has(p.name)) continue;
    const [g, r] = gridR(p);
    const top = p.y;
    const bot = p.y + p.h;
    if (bot < neckY + 0.5 * fh && isOn(dilate(P.alpha(p), 31), pyRound(axis), pyRound(bot - 0.1 * p.h))) {
      B(
        'bun',
        'head',
        [axis, top + 0.36 * p.h],
        placement('ratio', `0.36 of ${p.name}'s height below its top, on the eye axis`, { parts: [p.name], frame: ['eye_axis'], constants: [konst('of_part_height_below_top', 0.36)] }),
        [axis, bot - 0.1 * p.h],
        placement('ratio', `0.1 of ${p.name}'s height above its bottom, on the eye axis`, { parts: [p.name], frame: ['eye_axis'], constants: [konst('of_part_height_above_bottom', 0.1)] }),
      );
      meshes[p.name] = { grid: g, r, segments: [['head', rnd(head), rnd([axis, top + 13])], 'bun'] };
      tracks.push({ bone: 'bun', prop: 'rotate', amp: 0.8, period: 4.0, phase: 0.2 });
    } else if (recipeOf('back hair') !== null && (backHairParts === null || backHairSingleSame)) {
      // Issue #364: the recipe's trees, per side of the eye axis (twin tails are a side each), from the eye line to
      // 4 px above the part's bottom, in place of the two keyed chains.
      // Issue #390: an explicit tree count per side that exceeds `floor(width / grid)` at the root row or roots a tree
      // outside the 15 px dilated art is refused by name (`PROPOSE_CLOTH_BACK_HAIR_CHAINS`).
      // Issue #445: when `chains` is omitted, the tree count on each side is the number of visible hair masses on that
      // side (connected components below the root row, merged within one grid cell), one tree per mass, rooted at that
      // mass's top row and inside its columns.
      const rawRcp = recipeOf('back hair') as ClothRecipe;
      const mask = P.alpha(p);
      const dilated = dilate(mask, 31);
      const y0 = pyRound(eyeY);
      const sideOpaqueWidth = (s: 'r' | 'l'): number => {
        if (y0 < 0 || y0 >= mask.height) return 0;
        let w = 0;
        for (let x = 0; x < mask.width; x++) {
          if ((s === 'r' ? x < axis : x >= axis) && mask.data[y0 * mask.width + x]) w++;
        }
        return w;
      };
      const prefixOf = (s: 'r' | 'l'): string => (P.headFirst('back hair').length === 1 ? `hairback_${s}` : `hairback_${p.name}_${s}`);
      const offRootsAt = (cnt: number, s: 'r' | 'l'): Array<{ bone: string; at: Point; alpha: number }> => {
        const pref = prefixOf(s);
        const im = P.images.get(p.name) as Raster;
        const off: Array<{ bone: string; at: Point; alpha: number }> = [];
        for (let k = 0; k < cnt; k++) {
          const fc = (k + 0.5) / cnt;
          const rx = pyRound(bandX(mask, eyeY, { frac: fc, side: s, axis }) ?? axis);
          if (!isOn(dilated, rx, y0)) {
            const lx = rx - p.x;
            const ly = y0 - p.y;
            const alpha = lx >= 0 && lx < p.w && ly >= 0 && ly < p.h ? im.data[(ly * p.w + lx) * 4 + 3] : 0;
            off.push({ bone: `${pref}${k}_0`, at: [rx, y0], alpha });
          }
        }
        return off;
      };
      const wR = sideOpaqueWidth('r');
      const wL = sideOpaqueWidth('l');
      const widthCap = Math.max(1, Math.min(Math.floor(wR / g), Math.floor(wL / g)));
      let maxFit = 1;
      for (let cnt = widthCap; cnt >= 1; cnt--) {
        if (offRootsAt(cnt, 'r').length === 0 && offRootsAt(cnt, 'l').length === 0) {
          maxFit = cnt;
          break;
        }
      }
      if (rawRcp.chains !== undefined) {
        const offRoots = [...offRootsAt(rawRcp.chains, 'r'), ...offRootsAt(rawRcp.chains, 'l')];
        if (rawRcp.chains > widthCap || offRoots.length > 0) {
          throw new PartsError([
            {
              code: 'PROPOSE_CLOTH_BACK_HAIR_CHAINS',
              object: 'config.cloth."back hair".chains',
              detail:
                `declares ${rawRcp.chains} tree(s) per side on "${p.name}", and at the root row y=${y0} the tail is ${wR} px wide on the r side and ${wL} px on the l side on a ${g} px mesh grid (at most ${maxFit} tree(s) per side fit inside the art` +
                (offRoots.length > 0 ? `; off the art: ${offRoots.map((o) => `${o.bone} at [${o.at[0]}, ${o.at[1]}] (alpha ${o.alpha})`).join(', ')}` : '') +
                `) — set chains to at most ${maxFit}, or leave chains out to derive it from the tail's width`,
            },
          ]);
        }
      }
      const shoulderLine = neckY + 0.5 * fh;
      const rMasses = backHairMasses(mask, 'r', axis, y0, shoulderLine, g);
      const lMasses = backHairMasses(mask, 'l', axis, y0, shoulderLine, g);
      const massesBySide = new Map<'r' | 'l', BackHairMass[]>([
        ['r', rMasses],
        ['l', lMasses],
      ]);
      const useMasses = rawRcp.chains === undefined;
      const segs: Segment[] = [['head', rnd(head), rnd([axis, top + 13])]];
      const all: TreeChain[] = [];
      let n = 0;
      const treeCountBySide = new Map<'r' | 'l', number>([
        ['r', 0],
        ['l', 0],
      ]);
      for (const [side] of SIDES) {
        const prefix = prefixOf(side);
        const sideMasses = massesBySide.get(side) ?? [];
        if (useMasses && sideMasses.length === 0) continue;
        const frame = `${p.name}'s art on the ${side} side of the eye axis (no art there in the band: the eye axis x)`;
        const sideMassInputs: TreeMassInput[] | undefined = useMasses
          ? sideMasses.flatMap((m): TreeMassInput[] => {
              const count = backHairMassTrees(m, g);
              return Array.from({ length: count }, (_, t): TreeMassInput => ({
                rootY: m.minY <= y0 ? eyeY : m.minY,
                tipY: m.maxY >= bot - 12 ? bot - 4 : Math.max(m.minY + 4, m.maxY - 3),
                xAt: (y, f) => bandX(m.mask, y, { frac: f, side, axis }),
                fallbackX: m.minY <= y0 && sideMasses.length === 1 && count === 1 ? () => axis : (f) => pyRound(m.minX + f * (m.maxX - m.minX)),
                frame,
                treeInMass: t,
                treesInMass: count,
              }));
            })
          : undefined;
        const sideCount = sideMassInputs !== undefined ? sideMassInputs.length : (rawRcp.chains ?? Math.min(RECIPE_BACK_HAIR_CHAINS, maxFit));
        treeCountBySide.set(side, sideCount);
        const sideRcp: ClothRecipe = { ...rawRcp, chains: sideCount };
        const trees = T(p, 'back hair', sideRcp, {
          prefix,
          parent: 'head',
          rootY: eyeY,
          tipY: bot - 4,
          xAt: (y, f) => bandX(mask, y, { frac: f, side, axis }),
          fallbackX: () => axis,
          frame,
          edges: side,
          masses: sideMassInputs,
        });
        for (const t of trees) segs.push(t.chain);
        const made = treeConstraints(trees, sideRcp, null);
        clothConstraints.push(...made);
        n += made.length;
        all.push(...trees);
      }
      const rTreeCount = treeCountBySide.get('r') ?? 0;
      const lTreeCount = treeCountBySide.get('l') ?? 0;
      const sameSideCounts = !useMasses || rTreeCount === lTreeCount;
      const noteRcp: ClothRecipe = {
        ...rawRcp,
        chains: useMasses ? (sameSideCounts ? rTreeCount : rTreeCount + lTreeCount) : (rawRcp.chains ?? Math.min(RECIPE_BACK_HAIR_CHAINS, maxFit)),
      };
      const massReason = rTreeCount === rMasses.length && lTreeCount === lMasses.length ? 'one per visible hair mass' : 'across the visible hair masses by root-row width';
      notes.push(
        clothNote(
          p.name,
          'back hair',
          all,
          noteRcp,
          n,
          sameSideCounts
            ? ' per side of the eye axis, from head, rooted on the eye line and tipped 4 px above its bottom'
            : ` (${rTreeCount} on the r side and ${lTreeCount} on the l side of the eye axis, ${massReason}), from head, rooted on each mass's top row and tipped 4 px above its bottom`,
        ),
      );
      meshes[p.name] = { grid: g, r: rawRcp.split?.hold_tip === true ? Math.max(r, g) : r, segments: segs };
      clothMeshed.set(p.name, 'back hair');
      // Issue #391: the spans are this mesh's segments, the head's fixed one and every tree link, in segment order.
      const spans: TailSpan[] = [{ bone: 'head', a: rnd(head), b: rnd([axis, top + 13]), link: false }];
      for (const t of all) {
        const line = [...t.points, t.tip];
        t.points.forEach((q, i) => spans.push({ bone: `${t.chain}${i}`, a: q, b: line[i + 1], link: true }));
      }
      tails.push({ part: p.name, mask, spans });
    } else {
      const mask = P.alpha(p);
      const segs: Segment[] = [['head', rnd(head), rnd([axis, top + 13])]];
      for (const [s, sgn] of SIDES) {
        const y0 = eyeY;
        const why: Placement[] = [];
        const pts: Array<[number, number]> = [0, 1, 2].map((k) => {
          const w = placement('mask', `link ${k}: the centroid x of ${p.name}'s art on the ${s} side of the eye axis, in the 24-row band at ${k}/4 of the way from the eye line to its bottom`, {
            parts: [p.name],
            frame: ['eye_axis', 'eye_line'],
            constants: [konst('share_eye_line_to_bottom', k / 4)],
          });
          why.push(w);
          return [orSaid(bandX(mask, y0 + (k * (bot - y0)) / 4, { side: s, axis }), axis, 'no art on that side in the band: the eye axis x', w), y0 + (k * (bot - y0)) / 4];
        });
        C(`hairback_${s}`, 'head', pts, [pts[pts.length - 1][0], bot - 4], why, placement('mask', `4 px above the bottom of ${p.name}, at the last link's x`, { parts: [p.name], bones: [`hairback_${s}2`] }));
        segs.push(`hairback_${s}`);
        tracks.push({ chain: `hairback_${s}`, amps: [sgn * 0.6, sgn * 1.4, sgn * 2.4], period: 4.0, phase: 0.2, lag: 0.08 });
      }
      meshes[p.name] = { grid: g, r, segments: segs };
    }
  }

  // ---- front hair: fringe + locks
  // Issue #249: the fringe's columns stand in the head's frame — the roll read once, off the eye bones as written
  // (headRollOf, the one derivation) — and each column's root sits on the part's own art. With no eye pair the
  // frame is the page's, said in a note.
  const roll = headRollOf(bones, P.H);
  const ax = headAxes('none' in roll ? 0 : roll.degrees, P.H);
  const eyeMid: [number, number] = [axis, eyeY];
  const turned = 'none' in roll ? 'on the page' : `along the head's down axis (the eye line's perpendicular, roll ${pyFixed(roll.degrees, 3)} degrees)`;
  const rollBones = 'none' in roll ? [] : ['eye_r', 'eye_l'];
  for (const p of P.headFirst('front hair')) {
    if (multiPartClaimed.has(p.name)) continue;
    const [g, r] = gridR(p);
    const mask = P.alpha(p);
    const top = p.y;
    const segs: Segment[] = [['head', rnd(head), rnd([axis, top])]];
    // Depths along the face's down axis from the eye line (through the eye midpoint): the brow line and the tip's.
    const browD = -0.18 * fh;
    const tipD = browD + 19;
    const columns: string[] = [];
    for (const [tag, f, dx] of [
      ['bang_r', 0.25, -FRINGE_STEP_PX],
      ['bang_c', 0.5, 0],
      ['bang_l', 0.75, FRINGE_STEP_PX],
    ] as const) {
      const foot = ax.at(eyeMid, fx0 + f * fw - axis, 0);
      // The root is 13 px into a run of the column's art and above the brow line: the lowest run that holds such a
      // point. A strand's end under the fringe (demo's centre column has one, 7 px below it) or a lock that starts
      // at the brow line is not where the fringe's lock starts.
      const runs = columnRuns(mask, p, ax, foot);
      const held = runs.filter(([s0, s1]) => s0 + 13 < browD && s0 + 13 <= s1);
      const artD = held.length === 0 ? null : held[held.length - 1][0];
      const d0 = (artD ?? boxEntry(p, ax, foot)) + 13;
      const d1 = (d0 + browD) / 2 + 6;
      const rootWhy = placement(
        'mask',
        `link 0: on the column at ${f} of the face box's width from its left, ${turned}, 13 px below where ${p.name}'s art starts on that column — the lowest run of its art there that holds a point 13 px in and above the brow line (0.18 face heights above the eye line)`,
        {
          parts: [p.name],
          bones: rollBones,
          frame: ['face_box', 'eye_axis', 'eye_line'],
          constants: [konst('of_face_width', f), konst('px_below_art_start', 13)],
          fallback: artD === null ? `no run of ${p.name}'s art on the column holds a point 13 px in above the brow line: 13 px below the top of its box along the column` : null,
        },
      );
      C(
        tag,
        'head',
        [ax.at(foot, 0, d0), ax.at(foot, dx, d1)],
        ax.at(foot, dx * 1.8, tipD),
        [
          rootWhy,
          placement('ratio', `link 1: ${dx} px across the column from link 0, 6 px below half way from link 0 to the brow line (0.18 face heights above the eye line), ${turned}`, {
            parts: [p.name],
            bones: rollBones,
            frame: ['face_box', 'eye_line'],
            constants: [konst('px_across', dx), konst('px_below_half_way', 6), konst('brow_line_face_heights_above_eye_line', 0.18)],
          }),
        ],
        placement('ratio', `${dx * 1.8} px across the column (1.8 times link 1's step), 19 px below the brow line (0.18 face heights above the eye line), ${turned}`, {
          bones: rollBones,
          frame: ['face_box', 'eye_line'],
          constants: [konst('times_link_1_offset', 1.8), konst('px_below_brow_line', 19), konst('brow_line_face_heights_above_eye_line', 0.18)],
        }),
      );
      segs.push(tag);
      columns.push(tag);
      const fringeRecipe = recipeOf('front hair');
      if (fringeRecipe !== null) {
        // Issue #364: under the recipe the fringe's two links carry physics, an outer column the edge's, and no key.
        clothConstraints.push(...chainConstraints(tag, 2, columns.length - 1, tag !== 'bang_c', fringeRecipe));
        clothUsed.add('front hair');
        continue;
      }
      const a = tag === 'bang_c' ? 0.8 : 1.0;
      tracks.push({ chain: tag, amps: [a, Number((a * 2.2).toFixed(4))], period: 4.0, phase: 0.18, lag: 0.1 });
    }
    notes.push(
      `${p.name} (${p.from}): ${columns.join(', ')} are a template, not its locks — columns at 0.25, 0.5 and 0.75 of the face box's width, ${turned}, each rooted on the part's art; ` +
        `the opaque shape does not separate the locks painted inside one mass of hair, so a lock that runs elsewhere is not followed — move the chains onto the locks` +
        ('none' in roll ? `; no head frame to turn the columns to: ${roll.none}` : ''),
    );
    if (recipeOf('front hair') !== null) {
      notes.push(
        `${p.name} (${p.from}): config.cloth."front hair" -> ${columns.join(', ')} carry physics on both links (bang_r and bang_l the edge's strength, bang_c the trunk's; wind and gravity on the recipe's root-to-tip ramp over their two links) and no idle key; the recipe's chains, links and split shape the hanging strands, not the fringe`,
      );
    }
    const below = newMask(P.W, P.H);
    below.data.set(mask.data);
    const [c0, c1] = pySlice(0, pyInt(chin) + 4, P.H);
    below.data.fill(0, c0 * P.W, c1 * P.W);
    const cc = connectedComponents(below, 8);
    let k = 0;
    for (let i = 1; i < cc.count; i++) {
      const st = cc.stats[i];
      if (st.height < 0.3 * fh) continue;
      const comp = newMask(P.W, P.H);
      for (let j = 0; j < comp.data.length; j++) comp.data[j] = cc.labels[j] === i ? 1 : 0;
      const bot = st.top + st.height;
      const y0 = eyeY - 0.22 * fh;
      const span = bot + 5 - y0;
      const cm = newMask(P.W, P.H);
      for (let y = 0; y < P.H; y++) {
        for (let x = 0; x < P.W; x++) {
          const j = y * P.W + x;
          cm.data[j] = comp.data[j] | (mask.data[j] & (Math.abs(x - st.cx) < 25 ? 1 : 0));
        }
      }
      const name = k === 0 ? 'lock' : `lock${k}_`;
      const lockRecipe = recipeOf('front hair');
      if (lockRecipe !== null) {
        // Issue #364: the strand hangs as the recipe's trees, across its own art, from the same root row to 5 px below it.
        const trees = T(p, 'front hair', lockRecipe, {
          prefix: `${name.replace(/_$/, '')}t`,
          parent: 'head',
          rootY: y0,
          tipY: bot + 5,
          xAt: (y, f) => bandX(cm, y, { frac: f }),
          fallbackX: () => st.cx,
          frame: `the strand of ${p.name} that hangs below the chin (with ${p.name}'s art within 25 px of its centre x; no art in the band: the strand's centre x)`,
          edges: 'both',
        });
        for (const t of trees) segs.push(t.chain);
        const made = treeConstraints(trees, lockRecipe, null);
        clothConstraints.push(...made);
        notes.push(clothNote(p.name, 'front hair', trees, lockRecipe, made.length, ` on the strand at x ${pyFixed(st.cx, 0)}, from head, rooted 0.22 face heights above the eye line and tipped 5 px below the strand`));
        k++;
        continue;
      }
      const why: Placement[] = [];
      const pts: Array<[number, number]> = [0, 1, 2, 3].map((j) => {
        const w = placement(
          'mask',
          `link ${j}: the centroid x of the strand of ${p.name} that hangs below the chin (with ${p.name}'s art within 25 px of the strand's centre x), in the 24-row band at ${j}/4 of the way from 0.22 face heights above the eye line to 5 px below the strand's bottom`,
          { parts: [p.name], frame: ['face_box', 'eye_line'], constants: [konst('share_of_span', j / 4), konst('face_heights_above_eye_line', 0.22)] },
        );
        why.push(w);
        return [orSaid(bandX(cm, y0 + (j * span) / 4), st.cx, "no art in the band: the strand's centre x", w), y0 + (j * span) / 4];
      });
      const lockTip = placement('mask', `5 px below the strand's bottom, at the strand's centroid x in the band 6 px above its bottom`, { parts: [p.name] });
      C(name, 'head', pts, [orSaid(bandX(comp, bot - 6), pts[pts.length - 1][0], "no art in the band: the last link's x", lockTip), bot + 5], why, lockTip);
      segs.push(name);
      tracks.push({ chain: name, amps: [0.8, 1.6, 2.6, 3.6], period: 4.0, phase: 0.16, lag: 0.07 });
      k++;
    }
    const frontRcp = recipeOf('front hair');
    meshes[p.name] = { grid: g, r: frontRcp?.split?.hold_tip === true && k > 0 ? Math.max(r, g) : r, segments: segs };
    if (frontRcp !== null && clothUsed.has('front hair')) clothMeshed.set(p.name, 'front hair');
  }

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
