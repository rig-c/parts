import { type BoneEntry, type Limb, type Point, type Segment } from './config.ts';
import type { PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { newMask } from './raster/types.ts';
import { pyFixed, pyInt, pyRound } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { type KeypointName } from './skeleton.ts';
import { clothNote, type ClothRecipe, type ClothRecipes, type ClothTarget, CLOTH_TARGETS, isSleeveCloth, type SleeveClothTarget, treeConstraints, type TreeChain } from './cloth.ts';
import { splitFrom, colsAny, rowsAny, sideOf, bandX, center, rnd, isOn, union, shoulderOf, claspedOf, SIDES } from './propose-measure.ts';
import { armsFromJoints, figureLayerOf, usedAs } from './propose-joints.ts';
import { type DraftContext, type Placement, type BasisJoint, placement, konst } from './propose-basis.ts';

interface SleevesContext extends DraftContext {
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
}

export function draftSleeves(context: SleevesContext) {
  const {
    recipeOf, P, sleevePartProblem, cloth, joints, hip, chest, neckAt, notes, limbs,
    regions, consumed, axis, shoulders, wristSnap, chainRule, at, T, gridR, clothConstraints,
    clothMeshed, clothHeld, meshes, jointRef, C, tracks, orSaid, bones,
  } = context;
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
  return { lwTagged, figPart, figure, sleeveRule, armPlan, sleeveSides };
}
