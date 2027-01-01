import type { RigJoints } from './keypoints.ts';
import { edgeLength } from './length.ts';
import type { PartRecord } from './parts.ts';
import { fmtAt, said, usedAs } from './propose-joints-geometry.ts';
import type { JointArm, LegChain } from './propose-joints-limbs.ts';
import { pyFixed, pyRound } from './pyfmt.ts';
import { KEYPOINT_NAMES, type KeypointName } from './skeleton.ts';

export interface JointNoteFacts {
  neckRule: string;
  hipRule: string;
  /** The ends the chest was placed half way between, when either is a joint. */
  chest: { neck: [number, number]; hip: [number, number] } | null;
  sleeveRule: string;
  armWhy: string | null;
  clothSleeves: ReadonlySet<'r' | 'l'>;
  arms: JointArm[] | null;
  /** Issue #577: the figure layer the arms and legs were split from, or `null`: then every arm is on a handwear part. */
  figure: PartRecord | null;
  /** The leg chains drafted (issue #241), or `null` when none was: then no line here names a leg joint. */
  legs: LegChain[] | null;
  /** `propose --wrist-snap`, or `null` without it. */
  wristSnap: number | null;
  eyes: ReadonlyArray<{ bone: string; part: string; at: [number, number] } | null>;
}

export function jointNotes(joints: RigJoints, f: JointNoteFacts, wristOnPartPx: number): string[] {
  const J = joints.joints;
  const out: string[] = [];
  const [w, h] = joints.painting;
  const [W, H] = joints.rig;
  out.push(
    `keypoints: person "${joints.person}" from ${JSON.stringify(joints.source)}, painting ${w}x${h} px to the ${W}x${H} rig by the overlay's map (x * ${W}/${w}, y * ${H}/${h}); ` +
      'a joint with a position places its bone in place of the rule, a joint without one leaves the bone to its rule, and no bone is authored from a joint that no rule places',
  );
  const told = new Set<KeypointName>();
  const tell = (n: KeypointName, line: string): void => {
    told.add(n);
    out.push(line);
  };
  tell('neck', J.neck.at !== null ? `${said('neck', J.neck)}: ${usedAs(J.neck)} for bone neck` : `${said('neck', J.neck)}: the rule "${f.neckRule}" placed bone neck instead`);
  const hipsGiven = J.r_hip.at !== null && J.l_hip.at !== null;
  for (const [n, other] of [
    ['r_hip', 'l_hip'],
    ['l_hip', 'r_hip'],
  ] as const) {
    if (hipsGiven) tell(n, `${said(n, J[n])}: ${usedAs(J[n])} for bone hip, the midpoint of r_hip and l_hip — a point between two joints, not a joint`);
    else if (J[n].at !== null) tell(n, `${said(n, J[n])}: not used — bone hip is the midpoint of r_hip and l_hip, and ${other} has no position; the rule "${f.hipRule}" placed bone hip instead`);
    else tell(n, `${said(n, J[n])}: the rule "${f.hipRule}" placed bone hip instead`);
  }
  if (f.chest !== null) out.push(`chest: its rule, half way from neck to hip, taken along the line from neck ${fmtAt(f.chest.neck)} to hip ${fmtAt(f.chest.hip)} rather than down the screen`);
  const standIn = f.sleeveRule === '' ? 'no handwear part is over 500 px, so no sleeve chain is placed' : `${f.sleeveRule} stands in`;
  for (const s of ['r', 'l'] as const) {
    if (f.clothSleeves.has(s)) {
      const elbow = `${s}_elbow` as const;
      tell(elbow, `${said(elbow, J[elbow])}: ${usedAs(J[elbow])} for the sleeve recipe's original root row`);
      for (const joint of [`${s}_shoulder`, `${s}_wrist`] as const) {
        tell(joint, `${said(joint, J[joint])}: the sleeve recipe reads the elbow and the carrier's opaque rows`);
      }
      continue;
    }
    const arm = f.arms?.find((a) => a.side === s) ?? null;
    for (const [joint, role] of [
      [`${s}_shoulder`, 'link 0'],
      [`${s}_elbow`, 'link 1'],
      [`${s}_wrist`, 'the tip'],
    ] as const) {
      const j = J[joint];
      if (arm !== null && arm.offLayer !== null && joint === `${s}_wrist`) {
        const landed =
          arm.offLayer.landedOn.length > 0
            ? `, on ${arm.offLayer.landedOn.map((p) => `${p.name} (${p.from})`).join(', ')}`
            : '';
        tell(
          joint,
          `${said(joint, j)}: not used — ${s}_wrist at ${fmtAt(arm.wrist)} lies outside ${arm.part.name} (${arm.part.from})'s mask (${arm.offLayer.distance} px from its art by the larger of the x and y gaps${landed}); chain sleeve_${s}'s tip is placed at ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}] instead`,
        );
        continue;
      }
      const on =
        arm === null
          ? ''
          : arm.offLayer !== null
            ? `the elbow lies on ${arm.part.name}; ${s}_wrist lies outside ${arm.part.name}'s mask, so sleeve_${s}'s tip is ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}]`
            : arm.snap === null
              ? `the wrist lies on ${arm.part.name}`
              : `the wrist is bound to ${arm.part.name} by --wrist-snap`;
      if (arm !== null) tell(joint, `${said(joint, j)}: ${usedAs(j)} for chain sleeve_${s}, ${role} (${on})`);
      else if (j.at !== null && f.armWhy !== null) tell(joint, `${said(joint, j)}: not used — ${f.armWhy}; ${standIn}`);
      else if (j.at !== null) tell(joint, `${said(joint, j)}: not used — ${standIn}`);
      else tell(joint, `${said(joint, j)}: ${standIn}`);
    }
    // Issue #199: which wrist the declared tolerance bound, to which part, and how far.
    if (arm !== null && arm.snap !== null) {
      out.push(
        `wrist snap: ${s}_wrist at ${fmtAt(arm.wrist)} lies on no handwear part within ${wristOnPartPx} px; --wrist-snap ${f.wristSnap} bound it to ${arm.part.name}, the nearest, ${arm.snap} px from its art by the larger of the x and y gaps`,
      );
    }
    // Issue #491: when the wrist keypoint lies outside the arm layer's mask, name the wrist, the arm layer, where it
    // landed, the chain tip at the layer's bottom extent, and the chain-derived elbow cut position.
    if (arm !== null && arm.offLayer !== null) {
      const landed =
        arm.offLayer.landedOn.length > 0
          ? `, on ${arm.offLayer.landedOn.map((p) => `${p.name} (${p.from})`).join(', ')}`
          : '';
      out.push(
        `PROPOSE_WRIST_OFF_LAYER: ${s}_wrist at ${fmtAt(arm.wrist)} lies outside ${arm.part.name} (${arm.part.from})'s mask (${arm.offLayer.distance} px from its art by the larger of the x and y gaps${landed}); chain sleeve_${s} places its tip at ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}] instead of ${s}_wrist, and limb arm_${s} places the elbow cut at [${pyRound(arm.elbow[0])}, ${pyRound(arm.elbow[1])}] (${fmtAt(arm.elbow)}) from the limb chain (${s}_shoulder [${pyRound(arm.shoulder[0])}, ${pyRound(arm.shoulder[1])}] -> ${s}_elbow [${pyRound(arm.elbow[0])}, ${pyRound(arm.elbow[1])}] -> [${arm.tip[0]}, ${arm.tip[1]}])`,
      );
    }
  }
  // Issue #199: two chains on one part are said, not left to share its mesh unremarked.
  const both = f.arms !== null && f.arms.length === 2 && f.arms[0].part === f.arms[1].part && f.arms[0].part !== f.figure ? f.arms[0].part.name : null;
  if (both !== null) {
    out.push(
      `one handwear part holds both wrists: r_wrist and l_wrist both end on ${both}, so limbs arm_r and arm_l both take it, and the cut gives each pixel to the arm whose bones pass nearest it; ` +
        `where the arms touch or cross in its art that split is a line no painting draws — to draw it yourself, cut one sleeve out of ${both} with an assemble.cuts entry (a polygon round it) and name the piece as that arm's from`,
    );
  }
  // Issue #241: the knees and ankles a leg chain was drafted from, and the hips as its first link.
  for (const c of f.legs ?? []) {
    const on = `the ankle lies on ${c.part.name}`;
    out.push(`chain leg_${c.side}: link 0 is the ${c.side}_hip joint, ${fmtAt(c.hip)}`);
    for (const [joint, role] of [
      [`${c.side}_knee`, 'link 1'],
      [`${c.side}_ankle`, 'the tip'],
    ] as const) {
      tell(joint, `${said(joint, J[joint])}: ${usedAs(J[joint])} for chain leg_${c.side}, ${role} (${on})`);
    }
  }
  (['r', 'l'] as const).forEach((s, i) => {
    const n = `${s}_eye` as const;
    const j = J[n];
    if (j.at === null) return;
    const e = f.eyes[i];
    if (e === null) tell(n, `${said(n, j)}: no bone takes it — an eye bone comes only from an eyewhite part`);
    else tell(n, `${said(n, j)}: bone ${e.bone} is measured off ${e.part} (its box centre ${fmtAt(e.at)}) and is not moved; the joint is ${pyFixed(edgeLength(j.at[0] - e.at[0], j.at[1] - e.at[1]), 1)} px from it`);
  });
  const rest = KEYPOINT_NAMES.filter((n) => !told.has(n));
  if (rest.length > 0) out.push(`no rule reads ${rest.map((n) => said(n, J[n])).join(', ')} — no bone is authored from them`);
  return out;
}
