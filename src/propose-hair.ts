import { checkDraftRecipe } from './propose-garments-input.ts';
import { type Point, type Segment } from './config.ts';
import { PartsError } from './errors.ts';
import { dilate } from './raster/morph.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { pyFixed, pyRound } from './pyfmt.ts';
import { backHairMasses, type BackHairMass, backHairMassTrees, RECIPE_BACK_HAIR_CHAINS, clothNote, type ClothRecipe, type ClothTarget, spanCrosses, type Tail, type TailSpan, treeConstraints, type TreeChain, type TreeMassInput } from './cloth.ts';
import { rowsAny, bandX, rnd, isOn, SIDES } from './propose-measure.ts';
import { type DraftContext, type Placement, placement, konst } from './propose-basis.ts';
import { draftFrontHair } from './propose-hair-front.ts';
import { draftAccessories } from './propose-hair-accessories.ts';

interface HairContext extends DraftContext {
  neckY: number;
  eyeY: number;
  head: [number, number];
  fx0: number;
  fw: number;
  clothUsed: Set<ClothTarget>;
  chin: number;
}

export function draftHairAndAccessories(context: HairContext): void {
  const {
    declaredPartsOf, P, axis, neckY, fh, recipeOf, gridR, eyeY, T, clothConstraints,
    head, regions, meshes, clothMeshed, multiPartClaimed, notes, B, tracks, orSaid, C,
  } = context;
  checkDraftRecipe('back hair', recipeOf('back hair'));
  checkDraftRecipe('front hair', recipeOf('front hair'));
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

  draftFrontHair(context);
  draftAccessories(context, tails);
}
