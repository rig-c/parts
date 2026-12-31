import { checkDraftBoxes, checkDraftRecipe } from './propose-garments-input.ts';
import { type Limb, type Segment } from './config.ts';
import { PartsError } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { dilate } from './raster/morph.ts';
import { pyFixed, pyInt } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { type KeypointName } from './skeleton.ts';
import { type ClothRecipes, type ClothTarget, type SleeveClothTarget, type TreeChain } from './cloth.ts';
import { splitFrom, colsAny, sideOf, rnd, isOn, TOPWEAR_HANGS_FACE_HEIGHTS, skirtInsideNote, shoulderOf, SIDES } from './propose-measure.ts';
import { trunkLineOf, along, artExtent } from './propose-joints.ts';
import { type DraftContext, type Placement, type BasisJoint, placement, konst } from './propose-basis.ts';
import { draftSleeves } from './propose-garments-sleeves.ts';
import { draftSkirt } from './propose-garments-skirt.ts';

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

export function draftGarments(context: GarmentsContext) {
  const {
    PAINTING_RUN, recipeOf, P, cloth, hip, chest, notes, axis, gridR, meshes,
    C, tracks, declaredPartsOf, bw, fh, tw, multiPartClaimed, trunk,
  } = context;
  checkDraftBoxes(P);
  checkDraftRecipe('bottomwear', recipeOf('bottomwear'));
  checkDraftRecipe('handwear-r', recipeOf('handwear-r'));
  checkDraftRecipe('handwear-l', recipeOf('handwear-l'));
  const { lwTagged, figPart, figure, sleeveRule, armPlan, sleeveSides } = draftSleeves(context);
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

  draftSkirt(context, bottomwearParts, namedSkirt);
  return { lwTagged, figPart, figure, sleeveRule, armPlan, sleeveSides, skirtHints };
}
