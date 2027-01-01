import { PartsError } from './errors.ts';
import type { RigJoints } from './keypoints.ts';
import { jointLine, limbRun, nearestLimb, nearestOnLine, offLineFigure, type JointLine, type Pt } from './limbs.ts';
import { linePixels } from './paintcheck.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import { fmtAt } from './propose-joints-geometry.ts';
import { armsFromJoints, legsFromJoints } from './propose-joints-limbs.ts';
import { isOn, rnd } from './propose-measure.ts';
import { pyInt } from './pyfmt.ts';
import { dilate } from './raster/morph.ts';
import type { KeypointName } from './skeleton.ts';

export function figureLayerOf(
  P: PartSet,
  hw: readonly PartRecord[],
  lw: readonly PartRecord[],
  joints: RigJoints,
  trunk: { hip: [number, number]; chest: [number, number]; neck: [number, number] },
  clothNamed: ReadonlyMap<string, string>,
  wristOnPartPx: number,
): { part: PartRecord | null; arms: boolean; legs: boolean; note: string; cloth: string[] } | null {
  const J = joints.joints;
  const given = (a: KeypointName, b: KeypointName, c: KeypointName): boolean => {
    const p = J[a].at;
    const q = J[b].at;
    return p !== null && q !== null && J[c].at !== null && !(p[0] === q[0] && p[1] === q[1]);
  };
  const armSides = hw.length > 0 ? [] : (['r', 'l'] as const).filter((s) => given(`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`));
  const legSides = lw.length > 0 ? [] : (['r', 'l'] as const).filter((s) => given(`${s}_hip`, `${s}_knee`, `${s}_ankle`));
  if (armSides.length === 0 && legSides.length === 0) return null;
  const tw = P.byTag('topwear').filter((p) => p.opaque_px > 500);
  if (tw.length === 0) return null;
  const limbNames = [...armSides.map((s) => `arm_${s}`), ...legSides.map((s) => `leg_${s}`)];
  const points: Array<[string, [number, number]]> = [
    ['the hip bone', trunk.hip],
    ['the chest bone', trunk.chest],
    ['the neck bone', trunk.neck],
    ...armSides.flatMap((s) => ([`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`] as const).map((n): [string, [number, number]] => [n, J[n].at as [number, number]])),
    ...legSides.flatMap((s) => ([`${s}_hip`, `${s}_knee`, `${s}_ankle`] as const).map((n): [string, [number, number]] => [n, J[n].at as [number, number]])),
  ];
  const lack = legSides.length > 0 ? [armSides.length > 0 ? 'no handwear part' : null, 'no legwear part'] : ['no handwear part'];
  const why = `${lack.filter((x): x is string => x !== null).join(' and ')} ${lack.filter((x) => x !== null).length === 1 ? 'is' : 'are'} over 500 px`;
  const pairs: Array<[KeypointName, KeypointName]> = legSides.length === 2 ? [['r_knee', 'l_knee'], ['r_ankle', 'l_ankle']] : [];
  const misses = (p: PartRecord): string | null => {
    const m = P.alpha(p);
    const near = dilate(m, 2 * wristOnPartPx + 1);
    const off = points.find(([, q]) => !isOn(near, q[0], q[1]));
    if (off !== undefined) return `${p.name} holds no art within ${wristOnPartPx} px of ${off[0]} at ${fmtAt(off[1])}`;
    for (const [a, b] of pairs) {
      if (linePixels(J[a].at as [number, number], J[b].at as [number, number], P.W, P.H).every(([x, y]) => m.data[y * P.W + x] === 1)) {
        return `${p.name}'s art does not break on the line from ${a} to ${b}: the legs are one column there, as a garment over both legs is`;
      }
    }
    return cutOffArt(p);
  };
  // Issue #629: each cut the draft would make on the layer — the trunk's at chest and neck, each arm's at its elbow,
  // each leg's at its knee — read as assemble's cap reads it (`cutLimbs`, src/assemble.ts): the joint line through the
  // lower bone's origin ({@link jointLine}), and the run of the limb's own art along it within 1 px ({@link limbRun}),
  // each pixel the limb's whose polyline passes nearest it ({@link nearestLimb}), the limbs in the order the draft
  // writes them. The points above lying within 15 px of the art does not put the joint line on it.
  const cutOffArt = (p: PartRecord): string | null => {
    const m = P.alpha(p);
    const box = [0, 0, P.W - 1, P.H - 1] as const;
    const arms = armSides.length > 0 ? (armsFromJoints(P, [p], joints, null, false, wristOnPartPx).arms ?? []) : [];
    const legs = legSides.length > 0 ? (legsFromJoints(P, [p], joints, wristOnPartPx).chains ?? []) : [];
    const [h, c, n] = [rnd(trunk.hip), rnd(trunk.chest), rnd(trunk.neck)];
    const limbs: Array<{ limb: string; poly: Pt[]; cuts: Array<{ joint: string; line: JointLine | null }> }> = [
      { limb: 'trunk', poly: [h, c, n], cuts: [{ joint: 'chest', line: jointLine(h, c, n) }, { joint: 'neck', line: jointLine(c, n, null) }] },
      ...arms.map((a) => {
        const [s, e, t] = [rnd(a.shoulder), rnd(a.elbow), rnd(a.tip)];
        return { limb: `arm_${a.side}`, poly: [s, e, t], cuts: [{ joint: `${a.side}_elbow`, line: jointLine(s, e, t) }] };
      }),
      ...legs.map((g) => {
        const [hp, k, an] = [rnd(g.hip), rnd(g.knee), rnd(g.ankle)];
        return { limb: `leg_${g.side}`, poly: [hp, k, an], cuts: [{ joint: `${g.side}_knee`, line: jointLine(hp, k, an) }] };
      }),
    ];
    const polys = limbs.map((l) => l.poly);
    for (const [i, l] of limbs.entries()) {
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < P.W && y < P.H && m.data[y * P.W + x] === 1 && nearestLimb(polys, x, y) === i;
      for (const { joint, line } of l.cuts) {
        // A cut with no joint line is assemble's ASSEMBLE_LIMB_JOINT, named there; this reads only where the line is.
        if (line === null || limbRun(line, art, box) !== null) continue;
        return `${p.name}'s art is not on the ${joint} cut of ${l.limb}: the joint at [${line.at.join(', ')}] lies on none of ${l.limb}'s art within 1 px along its joint line (${offLineFigure(nearestOnLine(line, art, box))}), where assemble refuses the cut (ASSEMBLE_LIMB_JOINT_ON_ART)`;
      }
    }
    return null;
  };
  const read = tw.map((p) => ({ p, miss: misses(p) }));
  const what = `every joint of ${limbNames.join(', ')} and the origins of hip, chest and neck`;
  // Issue #631: a part a cloth recipe names explicitly is that recipe's mesh; a limb takes every pixel of its part, so as
  // the figure layer its mesh would be dropped and the recipe's trees would control no artwork. It is no candidate.
  const named = read.filter((r) => r.miss === null && clothNamed.has(r.p.name)).map((r) => r.p);
  const holds = read.filter((r) => r.miss === null && !clothNamed.has(r.p.name)).map((r) => r.p);
  const recipeOf = (p: PartRecord): string => clothNamed.get(p.name) as string;
  if (named.length > 0 && holds.length === 0) {
    throw new PartsError([
      {
        code: 'PROPOSE_FIGURE_LAYER',
        object: `${named.length === 1 ? 'part' : 'parts'} ${named.map((p) => `"${p.name}"`).join(', ')} (topwear)`,
        detail: `${why}, and only ${named.length === 1 ? 'it holds' : 'they hold'} within ${wristOnPartPx} px ${what}, but ${named.map((p) => `${recipeOf(p)} names "${p.name}"`).join(' and ')}: a cloth recipe's part keeps the recipe's mesh, and a limb takes every pixel of its part, so cut into limbs the recipe's trees would control no artwork (issue #631); a figure layer no cloth recipe names is required — give the arms and legs their own handwear and legwear layers, or take the part out of the recipe`,
      },
    ]);
  }
  const cloth = named.map(
    (p) =>
      `${p.name} (${p.from}): not the figure layer, though its art holds within ${wristOnPartPx} px ${what} — ${recipeOf(p)} names it, so it keeps the cloth recipe's mesh: a limb takes every pixel of its part, and cut into limbs the recipe's trees would control no artwork (issue #631)`,
  );
  if (holds.length === 0) {
    return {
      cloth,
      part: null,
      arms: false,
      legs: false,
      note: `figure layer: ${why}, and no topwear part over 500 px holds within ${wristOnPartPx} px ${what} (${read.map((r) => r.miss as string).join('; ')}), so ${limbNames.join(', ')} ${limbNames.length === 1 ? 'is' : 'are'} not drafted from one layer (issue #577)`,
    };
  }
  const half = wristOnPartPx;
  const held = (p: PartRecord): number => {
    const m = P.alpha(p);
    let n = 0;
    for (const [, q] of points) {
      const cx = pyInt(q[0]);
      const cy = pyInt(q[1]);
      for (let y = Math.max(0, cy - half); y <= Math.min(P.H - 1, cy + half); y++) for (let x = Math.max(0, cx - half); x <= Math.min(P.W - 1, cx + half); x++) n += m.data[y * P.W + x];
    }
    return n;
  };
  const scored = holds.map((p) => ({ p, n: held(p) })).sort((a, b) => b.n - a.n);
  const top = scored.filter((c) => c.n === scored[0].n);
  if (top.length > 1) {
    throw new PartsError([
      {
        code: 'PROPOSE_FIGURE_LAYER',
        object: `parts ${top.map((c) => `"${c.p.name}"`).join(', ')} (topwear)`,
        detail: `${why}, and each of these holds within ${wristOnPartPx} px ${what}, with ${top[0].n} opaque px in the ${2 * half + 1}x${2 * half + 1} squares about those points; one figure layer is required — nothing says which of them is the figure, so leave the others out of assemble.plan, or give the arms and legs their own handwear and legwear layers`,
      },
    ]);
  }
  const fig = scored[0].p;
  const over = scored.length > 1 ? `; of the ${scored.length} topwear parts that hold them it has the most opaque px in the ${2 * half + 1}x${2 * half + 1} squares about those points, ${scored.map((c) => `${c.p.name} ${c.n}`).join(', ')}` : '';
  return {
    cloth,
    part: fig,
    arms: armSides.length > 0,
    legs: legSides.length > 0,
    note: `${fig.name} (${fig.from}): the figure layer — ${why}, and its art holds within ${wristOnPartPx} px ${what}${over}; limbs trunk (trunk_hip on hip, trunk_chest on chest, trunk_neck on neck, cut at the chest's and the neck's origins) and ${limbNames.join(', ')} split it between them by the cut, each pixel to the limb whose bones pass nearest it — the rule one legwear part holding both legs is split by (issue #577)`,
  };
}
