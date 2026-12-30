import { type BoneEntry, type Limb, type Point, type Segment } from './config.ts';
import { PartsError } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { dilate } from './raster/morph.ts';
import { type Mask, newMask } from './raster/types.ts';
import { pyFixed, pyInt, pyRound } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { pyRound as roundTo } from './round.ts';
import { type KeypointName } from './skeleton.ts';
import { RECIPE_BACK_HAIR_CHAINS, clothNote, type ClothRecipe, type ClothRecipes, type ClothTarget, CLOTH_TARGETS, draftTrees, isSleeveCloth, type SleeveClothTarget, spanCrosses, swingName, type Tail, tailOverlap, type TailOverlap, type TailSpan, treeConstraints, type TreeChain, type TreeInput } from './cloth.ts';
import { splitFrom, colsAny, rowsAny, sideOf, bandX, or, center, rnd, isOn, union, TOPWEAR_HANGS_FACE_HEIGHTS, skirtInsideNote, shoulderOf, claspedOf, SIDES } from './propose-measure.ts';
import { trunkLineOf, along, artExtent, armsFromJoints, figureLayerOf, usedAs } from './propose-joints.ts';
import { type DraftContext, type Placement, type BasisJoint, placement, konst } from './propose-basis.ts';

interface GarmentsContext extends DraftContext {
  /** Supplied by the parts reader so this pass never loads the manifest dependency graph. */
  PAINTING_RUN: typeof import('./parts.ts').PAINTING_RUN;
  sleevePartProblem: (tag: SleeveClothTarget, detail: string) => never;
  cloth: ClothRecipes | null;
  joints: RigJoints | undefined;
  hip: [number, number];
  chest: [number, number];
  neckAt: [number, number];
  limbs: Record<string, Limb>;
  consumed: Set<string>;
  shoulders: ReturnType<typeof shoulderOf>;
  wristSnap: number | null;
  chainRule: boolean;
  at: (n: KeypointName) => [number, number] | null;
  clothHeld: Map<string, { tag: ClothTarget; trunks: TreeChain[] }>;
  jointRef: (n: KeypointName) => BasisJoint;
  bw: PartRecord[];
  tw: PartRecord[];
  trunk: ReturnType<typeof trunkLineOf>;
}

export function draftGarments({
  PAINTING_RUN, recipeOf, P, sleevePartProblem, cloth, joints, hip, chest, neckAt, notes, limbs, regions, consumed, axis,
  shoulders, wristSnap, chainRule, at, T, gridR, clothConstraints, clothMeshed, clothHeld, meshes, jointRef, C,
  tracks, orSaid, bones, declaredPartsOf, bw, fh, tw, multiPartClaimed, trunk, B,
}: GarmentsContext) {
  // ---- sleeves
  // A cut's piece counts here (issue #230): the sleeve rule names its chains by side, not once per part, so a piece
  // never repeats one, and cutting one sleeve out of a both-arms part is how #199's note says to separate them.
  const sleeveParts = new Map<PartRecord, SleeveClothTarget>();
  const sleeveSides = new Set<'r' | 'l'>();
  for (const tag of CLOTH_TARGETS.filter(isSleeveCloth)) {
    const recipe = recipeOf(tag);
    if (recipe === null) continue;
    const name = recipe.part;
    const part = typeof name === 'string' ? P.recs.find((record) => record.name === name) : undefined;
    if (part === undefined || splitFrom(part.from)[1] !== tag || part.cut_from !== undefined) {
      sleevePartProblem(tag, `names ${JSON.stringify(name) ?? 'no part'}; an uncut part in parts.json tagged "${tag}" is required`);
    }
    const carrier = part as PartRecord;
    const side = tag === 'handwear-r' ? 'r' : 'l';
    sleeveParts.set(carrier, tag);
    sleeveSides.add(side);
  }
  const hw = [...P.byTag('handwear-r', undefined, true), ...P.byTag('handwear-l', undefined, true)].filter((p) => p.opaque_px > 500);
  // Issue #577: a figure of one material (a mannequin, a statue) reaches See-through as one garment, so no handwear or
  // legwear part carries its limbs. With joints, when the tagged route has no part for a complete limb, the one topwear
  // part that holds every such limb's joints is the figure layer: the trunk and those limbs split it by the cut.
  const lwTagged = P.byTag('legwear', undefined, true).filter((p) => p.opaque_px > 500);
  // Issue #631: a part a cloth recipe names is that recipe's mesh, so it is never the figure layer.
  const clothNamed = new Map<string, string>();
  for (const t of CLOTH_TARGETS) {
    const r = cloth?.[t];
    if (r === undefined) continue;
    for (const [field, v] of [['part', r.part], ['parts', r.parts]] as const) {
      if (v === undefined) continue;
      for (const n of typeof v === 'string' ? [v] : v) if (!clothNamed.has(n)) clothNamed.set(n, `config.cloth.${JSON.stringify(t)}.${field}`);
    }
  }
  const figure = joints === undefined ? null : figureLayerOf(P, hw, lwTagged, joints, { hip, chest, neck: neckAt }, clothNamed);
  if (figure !== null) notes.push(...figure.cloth);
  if (figure !== null && figure.part === null) notes.push(figure.note);
  const figPart = figure === null ? null : figure.part;
  if (figure !== null && figPart !== null) {
    // The trunk is a limb too: a limb takes every pixel of its part, so without one the torso and the neck would go
    // to the nearest arm or leg. Three segments on the three trunk bones, cut at the chest's and the neck's origins.
    limbs.trunk = {
      segments: [
        { part: 'trunk_hip', from: figPart.name, bone: 'hip' },
        { part: 'trunk_chest', from: figPart.name, bone: 'chest', joint: 'chest' },
        { part: 'trunk_neck', from: figPart.name, bone: 'neck', joint: 'neck' },
      ],
    };
    regions.trunk_hip = 'hip';
    regions.trunk_chest = 'chest';
    regions.trunk_neck = 'neck';
    consumed.add(figPart.name);
    notes.push(figure.note);
  }
  const sides = new Map<'r' | 'l', PartRecord[]>();
  for (const p of hw) {
    const s = center(p)[0] < axis ? 'r' : 'l';
    if (!sides.has(s)) sides.set(s, []);
    (sides.get(s) as PartRecord[]).push(p);
  }
  const clasped = hw.length > 0 && !(hw.length === 2 && sides.size === 2) ? claspedOf(P, hw, shoulders, axis) : null;
  // Issue #75: arms from joints, when every handwear part carries the wrist of
  // an arm whose shoulder, elbow and wrist are all given; otherwise the rule
  // below places every sleeve chain, and the notes say why.
  const armPlan =
    joints !== undefined && clasped === null && hw.length > 0
      ? armsFromJoints(P, hw, joints, wristSnap, chainRule)
      : figPart !== null && figure !== null && figure.arms
        ? armsFromJoints(P, [figPart], joints as RigJoints, null, false)
        : null;
  if (sleeveParts.size > 0 && (clasped !== null || (armPlan?.arms == null && !(hw.length === 2 && sides.size === 2) && hw.some((p) => !sleeveParts.has(p))))) {
    const [part, tag] = [...sleeveParts][0];
    sleevePartProblem(tag, `names "${part.name}" in a mixed handwear draft; a separately resolved sleeve carrier is required`);
  }
  for (const [part, tag] of sleeveParts) {
    const side = tag === 'handwear-r' ? 'r' : 'l';
    const other = side === 'r' ? 'l' : 'r';
    const elbow = at(`${side}_elbow`);
    if (elbow === null) sleevePartProblem(tag, `names "${part.name}", but ${side}_elbow has no resolved position; supply it with --keypoints`);
    const rootY = (elbow as Point)[1];
    const mask = P.alpha(part);
    const mixed = [at(`${other}_elbow`), at(`${other}_wrist`)].some((point) => point !== null && isOn(mask, point[0], point[1]));
    if (mixed || connectedComponents(mask, 8).count !== 2 || !isOn(mask, (elbow as Point)[0], rootY)) {
      sleevePartProblem(tag, `names "${part.name}", whose alpha does not resolve to one sleeve on ${side}_elbow, or also covers the opposite arm; a separate sleeve carrier is required`);
    }
    const recipe = recipeOf(tag) as ClothRecipe;
    const cellCount = recipe.chains ?? 0;
    const xAt = (y: number, f: number, lo = part.x, hi = part.x + part.w): number | null => {
      const row = pyRound(y);
      const opaque: number[] = [];
      for (let x = lo; x < hi; x++) if (isOn(mask, x, row)) opaque.push(x);
      return opaque.length === 0 ? null : opaque[pyRound(f * (opaque.length - 1))];
    };
    const trees = T(part, tag, recipe, {
      prefix: `sleeve_${side}_`,
      parent: 'chest',
      rootY,
      tipY: part.y + part.h - 1,
      xAt,
      fallbackX: (f) => part.x + f * (part.w - 1),
      frame: `the opaque row on "${part.name}" below ${side}_elbow`,
      edges: 'both',
      columnTip: (k) => {
        const lo = Math.floor(part.x + k * part.w / cellCount);
        const hi = Math.ceil(part.x + (k + 1) * part.w / cellCount);
        for (let y = part.y + part.h - 1; y > rootY; y--) {
          if (xAt(y, 0.5, lo, hi) === null) continue;
          return { tipY: y, xAt: (row, f) => xAt(row, f * cellCount - k, lo, hi) ?? xAt(row, f) };
        }
        return null;
      },
    }, `${side}_elbow`);
    const trunks = trees.filter((tree) => tree.parent === 'chest');
    if (trunks.length !== cellCount || trunks.length === 0 || trees.some((tree) => [...tree.points, tree.tip].some(([x, y]) => !isOn(mask, x, y)))) {
      sleevePartProblem(tag, `names "${part.name}", which has no opaque root-to-free-end path for every declared tree under ${side}_elbow`);
    }
    const [g, r] = gridR(part);
    const constraints = treeConstraints(trees, recipe, null);
    clothConstraints.push(...constraints);
    clothMeshed.set(part.name, tag);
    clothHeld.set(part.name, { tag, trunks });
    meshes[part.name] = {
      grid: g,
      r: recipe.split?.hold_tip === true ? Math.max(r, g) : r,
      segments: [['chest', [xAt(rootY, 0) ?? (elbow as Point)[0], rootY], [xAt(rootY, 1) ?? (elbow as Point)[0], rootY]], ...trees.map((tree) => tree.chain)],
      fixed_above: { row: Math.min(...trunks.map((tree) => tree.points[0][1])), bones: ['chest'] },
    };
    notes.push(clothNote(part.name, tag, trees, recipe, constraints.length, ` from ${side}_elbow row ${rootY} to the last opaque row in each sleeve column`, part.from));
  }
  let sleeveRule = '';
  if (clasped !== null) {
    sleeveRule = 'the clasped-hands rule (the handwear is a region on hip, with no sleeve chain)';
    // One blob at the midline, narrower than the shoulders: the hands, clasped
    // in front. The sleeves are inside another layer and move with it; two
    // sleeve chains on this blob would stand on one vertical line.
    for (const p of hw) regions[p.name] = 'hip';
    notes.push(clasped);
  } else if (armPlan !== null && armPlan.arms !== null) {
    // Each chain runs shoulder -> elbow with its tip at the wrist (or, when
    // the wrist fell outside the arm layer onto a skirt or top layer, at the
    // arm layer's bottom extent, issue #491): two links,
    // the upper arm and the forearm, each with the amplitude the two-blob rule
    // gives its link of the same index. Its part's mesh takes the chain alone,
    // as the two-blob rule's does since issue #347 (no chest stub: a stub on
    // chest pinned the puff, and the arm stretched it when it turned).
    for (const a of armPlan.arms) {
      if (sleeveParts.has(a.part)) continue;
      const sgn = a.side === 'r' ? 1 : -1;
      const used = (n: KeypointName): Placement => placement('joint', `the ${n} joint, ${usedAs((joints as RigJoints).joints[n])}`, { joints: [jointRef(n)] });
      const tipWhy =
        a.offLayer === null
          ? used(`${a.side}_wrist`)
          : placement('mask', `3 px above ${a.part.name}'s bottom row, at its centroid x in the band 6 px above that row`, {
              parts: [a.part.name],
              fallback: a.tipFallback,
            });
      C(`sleeve_${a.side}`, 'chest', [a.shoulder, a.elbow], a.tip, [used(`${a.side}_shoulder`), used(`${a.side}_elbow`)], tipWhy);
      tracks.push({ chain: `sleeve_${a.side}`, amps: [sgn * 0.2, sgn * 0.6], period: 4.0, phase: 0.22 + (a.side === 'l' ? 0.05 : 0), lag: 0.08 });
    }
    // Issue #349: each arm is a limb — the upper arm on link 0 and the forearm (with the hand) on link 1, each rigid on
    // its link, cut at the elbow — not a mesh blended along the chain. Its handwear part is the layer the limb takes.
    for (const a of armPlan.arms) {
      if (sleeveParts.has(a.part)) continue;
      limbs[`arm_${a.side}`] = {
        segments: [
          { part: `upperarm_${a.side}`, from: a.part.name, bone: `sleeve_${a.side}0` },
          { part: `forearm_${a.side}`, from: a.part.name, bone: `sleeve_${a.side}1`, joint: 'elbow' },
        ],
      };
      regions[`upperarm_${a.side}`] = `sleeve_${a.side}0`;
      regions[`forearm_${a.side}`] = `sleeve_${a.side}1`;
      consumed.add(a.part.name);
      notes.push(
        `limb arm_${a.side}: ${a.part.name} (${a.part.from}) is cut at the ${a.side}_elbow joint into upperarm_${a.side} on sleeve_${a.side}0 and forearm_${a.side} (with the hand) on sleeve_${a.side}1, each rigid on its link with weight 1 — a bend is a rotation at the joint; assemble with this limbs block cuts the layer, and the forearm carries a cap past the elbow (its line counts the cap's pixels, and names any the layer does not hold)`,
      );
    }
  } else if (hw.length === 2 && sides.size === 2) {
    sleeveRule = 'the two-blob sleeve rule (one chain per handwear blob, down its rows)';
    // Arms apart: two blobs. Each mesh gets ONLY its own sleeve chain; the
    // one-blob recipe made hanging hands breathe with the sternum, and the short
    // chest segment at the shoulder this rule drafted until issue #347 pinned the
    // puff to the torso, so the sleeve stretched when its chain turned.
    for (const [s, sgn] of SIDES) {
      const p = (sides.get(s) as PartRecord[])[0];
      if (sleeveParts.has(p)) continue;
      const mask = P.alpha(p);
      const ys = rowsAny(mask);
      const top = ys[0];
      const bot = ys[ys.length - 1];
      const y0 = top + 15;
      const span = bot - 6 - y0;
      const why: Placement[] = [];
      const pts: Array<[number, number]> = [0, 1, 2].map((k) => {
        const w = placement('mask', `link ${k}: the centroid x of ${p.name}'s art in the 24-row band at ${k}/3 of the way from 15 px below its top row to 6 px above its bottom row`, {
          parts: [p.name],
          constants: [konst('share_of_span', k / 3)],
        });
        why.push(w);
        return [orSaid(bandX(mask, y0 + (k * span) / 3), center(p)[0], 'no art in the band: the centre x of its box', w), y0 + (k * span) / 3];
      });
      const tipWhy = placement('mask', `3 px above ${p.name}'s bottom row, at its centroid x in the band 6 px above that row`, { parts: [p.name] });
      C(`sleeve_${s}`, 'chest', pts, [orSaid(bandX(mask, bot - 6), pts[pts.length - 1][0], "no art in the band: the last link's x", tipWhy), bot - 3], why, tipWhy);
      tracks.push({ chain: `sleeve_${s}`, amps: [sgn * 0.2, sgn * 0.6, sgn * 1.2], period: 4.0, phase: 0.22 + (s === 'l' ? 0.05 : 0), lag: 0.08 });
      const [g, r] = gridR(p);
      meshes[p.name] = { grid: g, r, segments: [`sleeve_${s}`] };
    }
    notes.push('handwear is two blobs: one sleeve chain per mesh, and nothing on chest');
  } else if (hw.length > 0 && sleeveParts.size === 0) {
    sleeveRule = `the one-blob sleeve rule (both chains in one mesh, split at the eye axis x=${pyFixed(axis, 0)})`;
    const segs: Segment[] = [['chest', rnd([chest[0], chest[1] - 40]), rnd([chest[0], hip[1]])]];
    let mask = newMask(P.W, P.H);
    for (const p of hw) mask = union(mask, P.alpha(p));
    const ys = rowsAny(mask);
    const bot = ys[ys.length - 1];
    for (const [s, sgn] of SIDES) {
      const span = bot - chest[1];
      // The outer half of the sleeve on that side, away from the axis.
      const pts: Array<[number, number]> = [];
      const why: Placement[] = [];
      const hwNames = hw.map((q) => q.name);
      for (let k = 0; k < 3; k++) {
        const y = chest[1] + (k * span) / 3;
        const xs = sideOf(colsAny(mask, pyInt(y) - 12, pyInt(y) + 12), s, axis);
        const share = k === 0 ? 0.22 : 0.5 * (1 - 0.35 * k);
        why.push(
          placement('mask', `link ${k}: ${share} of the way from the outer to the inner edge of the handwear on the ${s} side of the eye axis, in the 24-row band at ${k}/3 of the way from chest's y down to the handwear's bottom row`, {
            parts: hwNames,
            bones: ['chest'],
            frame: ['eye_axis'],
            constants: [konst('share_outer_to_inner', share), konst('share_of_span', k / 3)],
            fallback: xs.length === 0 ? 'no handwear on that side in the band: the eye axis x' : null,
          }),
        );
        if (xs.length === 0) {
          pts.push([axis, y]);
          continue;
        }
        const outer = s === 'r' ? xs[0] : xs[xs.length - 1];
        const inner = s === 'r' ? xs[xs.length - 1] : xs[0];
        // k = 0 is the shoulder, not the clasped hands.
        pts.push([outer + (k === 0 ? 0.22 : 0.5 * (1 - 0.35 * k)) * (inner - outer), y]);
      }
      const xs = sideOf(colsAny(mask, bot - 12, bot), s, axis);
      const tipx = xs.length > 0 ? (xs[0] + xs[xs.length - 1]) / 2 : pts[pts.length - 1][0];
      C(
        `sleeve_${s}`,
        'chest',
        pts,
        [tipx, bot - 3],
        why,
        placement('mask', `3 px above the handwear's bottom row, half way across its art on the ${s} side of the eye axis in the bottom 12 rows`, {
          parts: hwNames,
          frame: ['eye_axis'],
          fallback: xs.length > 0 ? null : "no handwear on that side in those rows: the last link's x",
        }),
      );
      segs.push(`sleeve_${s}`);
      tracks.push({ chain: `sleeve_${s}`, amps: [sgn * 0.25, sgn * 0.9, sgn * 1.8], period: 4.0, phase: 0.22 + (s === 'l' ? 0.05 : 0), lag: 0.08 });
    }
    for (const p of hw) {
      const [g, r] = gridR(p);
      meshes[p.name] = { grid: g, r, segments: segs };
    }
    if (hw.length === 1) notes.push(`handwear is one blob (${hw[0].name}): both sleeves in one mesh, split at the eye axis x=${pyFixed(axis, 0)}`);
  }
  for (const [s] of SIDES) {
    if (sleeveSides.has(s)) {
      for (const hand of P.byTag(`hand-${s}`)) {
        regions[hand.name] = 'chest';
        notes.push(`${hand.name} (${hand.from}): split hand -> region on chest, the sleeve recipe's fixed frame`);
      }
      continue;
    }
    const sc = bones.find((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain === `sleeve_${s}`);
    if (sc === undefined) continue;
    const bone = `sleeve_${s}${sc.points.length - 1}`;
    for (const hp of P.byTag(`hand-${s}`)) {
      regions[hp.name] = bone;
      notes.push(`${hp.name} (${hp.from}): split hand -> region on ${bone}, the tip link of sleeve_${s}`);
    }
  }

  // Issue #402: the topwear part config.cloth.bottomwear.part names takes the skirt's rule and recipe below; every
  // other topwear shaped like a skirt is named in a note when a recipe is in play, never drafted on by its shape.
  const bottomwearParts = declaredPartsOf('bottomwear');
  const bottomwearSingleSame =
    bottomwearParts !== null &&
    bottomwearParts.list.length === 1 &&
    bw.length === 1 &&
    bottomwearParts.list[0] === bw[0];
  const namedSkirt = ((): PartRecord | null => {
    const rawPart = recipeOf('bottomwear')?.part;
    if (typeof rawPart === 'string') {
      const name = rawPart;
      const refuse = (detail: string): never => {
        throw new PartsError([{ code: 'PROPOSE_CLOTH_PART', object: 'config.cloth."bottomwear".part', detail }]);
      };
      const q = P.recs.find((x) => x.name === name);
      if (q === undefined) return refuse(`names "${name}", which is no part in parts.json; a topwear part or its cut skirt piece whose art hangs below the hip (a dress) is required`);
      // An explicit name may select a topwear cut piece; automatic tag rules still exclude pieces.
      const [run, tag] = splitFrom(q.from);
      if (run === PAINTING_RUN || tag !== 'topwear') {
        return refuse(
          `names "${name}", from ${q.from}; ${splitFrom(q.from)[1] === 'bottomwear' ? 'a bottomwear part takes the recipe by its tag already — leave part out' : "only a topwear part takes the skirt's recipe by name (a skirt See-through returned inside topwear, a dress)"}`,
        );
      }
      const line = hip[1] + TOPWEAR_HANGS_FACE_HEIGHTS * fh;
      if (q.y + q.h < line) {
        return refuse(`names "${name}", whose box ends at y=${q.y + q.h}, above hip + ${TOPWEAR_HANGS_FACE_HEIGHTS} face heights (y=${pyFixed(line, 1)}), where the topwear rule reads a bodice that stops at the waist: no skirt hangs below the hip to hang trees on`);
      }
      return q;
    }
    if (bottomwearParts !== null && bottomwearParts.list.length === 1 && !bottomwearSingleSame) {
      const q = bottomwearParts.list[0];
      const object = `config.cloth."bottomwear".${bottomwearParts.field}`;
      const [run, tag] = splitFrom(q.from);
      if (run === PAINTING_RUN || tag !== 'topwear') {
        throw new PartsError([
          {
            code: 'PROPOSE_CLOTH_PART',
            object,
            detail: `names "${q.name}" (${q.from}, box x=${q.x}..${q.x + q.w}, y=${q.y}..${q.y + q.h}), which no link of the skirt's trees crosses`,
          },
        ]);
      }
      const line = hip[1] + TOPWEAR_HANGS_FACE_HEIGHTS * fh;
      if (q.y + q.h < line) {
        throw new PartsError([
          {
            code: 'PROPOSE_CLOTH_PART',
            object,
            detail: `names "${q.name}", whose box ends at y=${q.y + q.h}, above hip + ${TOPWEAR_HANGS_FACE_HEIGHTS} face heights (y=${pyFixed(line, 1)}), where the topwear rule reads a bodice that stops at the waist: no skirt hangs below the hip to hang trees on`,
          },
        ]);
      }
      return q;
    }
    return null;
  })();
  const skirtHints = new Map<string, string>();
  if (cloth !== null) {
    for (const p of tw) {
      if (p === namedSkirt || multiPartClaimed.has(p.name)) continue;
      const hint = skirtInsideNote(p, P.alpha(p), hip[1], fh);
      if (hint !== null) skirtHints.set(p.name, hint);
    }
  }

  // ---- outer robe (topwear)
  for (const p of tw) {
    if (p === namedSkirt || multiPartClaimed.has(p.name) || p === figPart) continue;
    const hint = skirtHints.get(p.name);
    if (hint !== undefined) notes.push(hint);
    const [g, r] = gridR(p);
    const mask = P.alpha(p);
    const top = chest[1] - 0.3 * fh;
    const bot = p.y + p.h;
    const segs: Segment[] =
      trunk === null
        ? [
            ['chest', rnd([chest[0], p.y]), rnd([chest[0], hip[1] - 20])],
            ['hip', rnd([chest[0], hip[1] - 20]), rnd([chest[0], hip[1] + 100])],
          ]
        : [
            // The part's top read along the trunk: the nearest its art comes to the neck end of the line.
            ['chest', rnd(along(hip, trunk.u, artExtent(mask, p, hip, trunk.u)[0])), rnd(along(hip, trunk.u, -20))],
            ['hip', rnd(along(hip, trunk.u, -20)), rnd(along(hip, trunk.u, 100))],
          ];
    if ((bw.length > 0 || namedSkirt?.cut_from === p.name) && bot < hip[1] + TOPWEAR_HANGS_FACE_HEIGHTS * fh) {
      // A bodice above bottomwear, including its explicitly named cut skirt: robe chains would fall off the art.
      meshes[p.name] = { grid: g, r, segments: segs };
      notes.push(`${p.name} ends at y=${bot} (hip ${pyFixed(hip[1], 0)}): no robe chains -- add a sash chain by hand if one hangs`);
      continue;
    }
    // The LINT tolerance; the reference dilated it once per side, to the same mask.
    const near = dilate(mask, 31);
    for (const [s, sgn] of SIDES) {
      const pts: Array<[number, number]> = [];
      const why: Placement[] = [];
      for (let k = 0; k < 4; k++) {
        const y = top + (k * (bot - 0.1 * (bot - top) - top)) / 3.3;
        const xs = sideOf(colsAny(mask, pyInt(y) - 12, pyInt(y) + 12), s, axis);
        const outer = xs.length > 0 ? (s === 'r' ? xs[0] : xs[xs.length - 1]) : axis;
        pts.push([outer + 0.2 * (axis - outer), y]);
        why.push(
          placement('mask', `link ${k}: 0.2 of the way from ${p.name}'s outer edge on the ${s} side to the eye axis, in the 24-row band ${k}/3.3 of the way from 0.3 face heights above chest's y to 0.1 of that span above its bottom`, {
            parts: [p.name],
            bones: ['chest'],
            frame: ['face_box', 'eye_axis'],
            constants: [konst('share_edge_to_axis', 0.2), konst('face_heights_above_chest', 0.3), konst('step_divisor', 3.3), konst('share_of_span_above_bottom', 0.1)],
            fallback: xs.length > 0 ? null : 'no art on that side in the band: the eye axis x',
          }),
        );
      }
      // The flare just above the hem.
      const xs2 = sideOf(colsAny(mask, bot - 60, bot - 20), s, axis);
      const o2 = xs2.length > 0 ? (s === 'r' ? xs2[0] : xs2[xs2.length - 1]) : pts[pts.length - 1][0];
      const tip: [number, number] = [o2 + 0.15 * (axis - o2), bot - 5];
      const tipWhy = placement('mask', `5 px above ${p.name}'s bottom, 0.15 of the way from its outer edge on the ${s} side (rows 60 to 20 px above its bottom) to the eye axis`, {
        parts: [p.name],
        frame: ['eye_axis'],
        constants: [konst('share_edge_to_axis', 0.15)],
        fallback: xs2.length > 0 ? null : "no art on that side in those rows: the last link's x as the edge",
      });
      if (!pts.every((q) => isOn(near, q[0], q[1]))) {
        notes.push(`robe_${s}: a link falls off ${p.name} (the layer narrows above its hem) -> dropped`);
        continue;
      }
      C(`robe_${s}`, 'chest', pts, tip, why, tipWhy);
      segs.push(`robe_${s}`);
      tracks.push({ chain: `robe_${s}`, amps: [sgn * 0.12, sgn * 0.3, sgn * 0.6, sgn * 1.1], period: 4.0, phase: 0.25 + (s === 'l' ? 0.04 : 0), lag: 0.07 });
    }
    meshes[p.name] = { grid: g, r, segments: segs };
  }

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
    const traceLastOpaqueY = (f: number): number => {
      let lastY = -1;
      for (let y = y0Int; y < botInt; y++) {
        const bx = bandX(mask, y, { frac: f }) ?? p.x + f * p.w;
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
      const txBot = Math.max(0, Math.min(mask.width - 1, pyRound(bandX(mask, bot - 4, { frac: f }) ?? p.x + f * p.w)));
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
      let x0 = mask.width;
      let x1 = -1;
      for (let yy = a; yy < b; yy++) {
        for (let x = 0; x < mask.width; x++) {
          if (mask.data[yy * mask.width + x] !== 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
          }
        }
      }
      const raw = x1 < x0 ? (bandX(mask, yi, { frac: f }) ?? p.x + f * p.w) : x0 + f * (x1 - x0);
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
      xAt: (y, f) => bandX(mask, y, { frac: f }),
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
  return { lwTagged, figPart, figure, sleeveRule, armPlan, sleeveSides, skirtHints };
}
