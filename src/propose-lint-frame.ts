import type { BoneEntry, Point } from './config.ts';
import type { RigJoints } from './keypoints.ts';
import { edgeLength } from './length.ts';
import type { PartSet } from './propose.ts';
import { fmtAt, said } from './propose-joints-geometry.ts';
import type { LintBasis, LintFinding } from './propose-lint.ts';
import { figureExtent, HIP_MIN_FRACTION } from './propose-measure.ts';
import type { KeypointName } from './skeleton.ts';

export function lintFrame(P: PartSet, bones: readonly BoneEntry[], joints: RigJoints | undefined, findings: LintFinding[], readBy: (bone: string, check: string) => void) {
  const single = (n: string): [number, number] | null => {
    const e = bones.find((b) => 'name' in b && b.name === n);
    return e !== undefined && 'name' in e ? [e.at[0], e.at[1]] : null;
  };
  const hip = single('hip');
  const chest = single('chest');
  const missingTorsoBones = [hip === null ? 'hip' : null, chest === null ? 'chest' : null].filter((n): n is string => n !== null);
  // Issue #75: with joints, where the torso joints are given, the torso is
  // read along the line they declare and the two screen-y rules do not run.
  const basis = joints === undefined ? undefined : lintBasis(bones, joints);
  const T = basis !== undefined && basis.torso.read ? basis.torso : null;
  if (T !== null) {
    const v: [number, number] = [T.hips[0] - T.neck[0], T.hips[1] - T.neck[1]];
    const L2 = v[0] * v[0] + v[1] * v[1];
    const along = (p: readonly [number, number]): number => ((p[0] - T.neck[0]) * v[0] + (p[1] - T.neck[1]) * v[1]) / L2;
    if (chest !== null) readBy('chest', 'chest-not-between');
    if (hip !== null && chest !== null) for (const n of ['hip', 'chest']) readBy(n, 'hip-not-past-chest');
    if (hip !== null) readBy('hip', 'hip-nearer-neck');
    if (chest !== null && !(along(chest) > 0 && along(chest) < 1)) findings.push({ kind: 'chest-not-between', chest, t: along(chest), neck: T.neck, hips: T.hips });
    if (hip !== null && chest !== null && along(hip) <= along(chest)) findings.push({ kind: 'hip-not-past-chest', hip, chest, tHip: along(hip), tChest: along(chest) });
    if (hip !== null) {
      const dNeck = edgeLength(hip[0] - T.neck[0], hip[1] - T.neck[1]);
      const dHips = edgeLength(hip[0] - T.hips[0], hip[1] - T.hips[1]);
      if (dNeck < dHips) findings.push({ kind: 'hip-nearer-neck', hip, neck: T.neck, hips: T.hips, dNeck, dHips });
    }
  } else {
    if (hip !== null && chest !== null) for (const n of ['hip', 'chest']) readBy(n, 'hip-not-below-chest');
    if (hip !== null) readBy('hip', 'hip-too-high');
    if (hip !== null && chest !== null && hip[1] <= chest[1]) findings.push({ kind: 'hip-not-below-chest', hip, chest });
    if (hip !== null) {
      const figure = figureExtent(P);
      const limit = figure.top + HIP_MIN_FRACTION * (figure.bot - figure.top);
      if (hip[1] < limit) findings.push({ kind: 'hip-too-high', hip, limit, figure });
    }
  }
  if (basis !== undefined) {
    for (const c of basis.chains) {
      if (c.line === null) continue;
      const { from, to } = c.line;
      const len = edgeLength(to[0] - from[0], to[1] - from[1]);
      const e = bones.find((b) => 'chain' in b && b.chain === c.chain);
      if (e === undefined || !('chain' in e)) continue;
      const pts: Array<[string, Point]> = [...e.points.map((q, i): [string, Point] => [`${c.chain}${i}`, q]), [`${c.chain} tip`, e.tip]];
      e.points.forEach((_, i) => readBy(`${c.chain}${i}`, `chain-not-advancing along ${c.joints[0]} -> ${c.joints[1]}`));
      const proj = pts.map(([, q]) => ((q[0] - from[0]) * (to[0] - from[0]) + (q[1] - from[1]) * (to[1] - from[1])) / len);
      for (let i = 1; i < pts.length; i++) {
        if (proj[i] <= proj[i - 1]) findings.push({ kind: 'chain-not-advancing', point: pts[i][0], at: pts[i][1], t: proj[i], previous: pts[i - 1][0], tPrevious: proj[i - 1], fromJoint: c.joints[0], toJoint: c.joints[1] });
      }
    }
  }
  return { missingTorsoBones, basis };
}

/** The sleeve chains a keypoint file can be read against, and the joints each runs between. */
const ARM_CHAINS: ReadonlyArray<readonly [string, KeypointName, KeypointName]> = [
  ['sleeve_r', 'r_shoulder', 'r_wrist'],
  ['sleeve_l', 'l_shoulder', 'l_wrist'],
];

/**
 * What the joints let LINT read: the torso along the line from the neck joint
 * to the midpoint of the hip joints, when all three have a position and the
 * two ends are two points; and each sleeve chain (by its name, as `propose`
 * writes it) along its side's shoulder -> wrist, when both have a position.
 */
function lintBasis(bones: readonly BoneEntry[], joints: RigJoints): LintBasis {
  const J = joints.joints;
  const absent = (['neck', 'r_hip', 'l_hip'] as const).filter((n) => J[n].at === null);
  let torso: LintBasis['torso'];
  if (absent.length > 0) torso = { read: false, why: `${absent.map((n) => said(n, J[n])).join(', ')}` };
  else {
    const neck = J.neck.at as [number, number];
    const r = J.r_hip.at as [number, number];
    const l = J.l_hip.at as [number, number];
    const hips: [number, number] = [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2];
    // Two joints at one point declare no line: every share of the way along it would divide by zero.
    torso = neck[0] === hips[0] && neck[1] === hips[1] ? { read: false, why: `neck and the midpoint of r_hip and l_hip are one point, ${fmtAt(neck)}, so they declare no line` } : { read: true, neck, hips };
  }
  const chains = ARM_CHAINS.map(([chain, a, b]): LintBasis['chains'][number] => {
    if (!bones.some((e) => 'chain' in e && e.chain === chain)) return { chain, joints: [a, b], line: null, why: `no chain named ${chain}` };
    const from = J[a].at;
    const to = J[b].at;
    if (from === null || to === null) return { chain, joints: [a, b], line: null, why: [from === null ? said(a, J[a]) : null, to === null ? said(b, J[b]) : null].filter((s) => s !== null).join(', ') };
    if (from[0] === to[0] && from[1] === to[1]) return { chain, joints: [a, b], line: null, why: `${a} and ${b} are one point, ${fmtAt(from)}, so they declare no line` };
    return { chain, joints: [a, b], line: { from, to }, why: null };
  });
  // Leg joints place a bent chain; projecting all links onto hip -> ankle is
  // not a rule for that bend. Say why that check does not read these chains.
  for (const side of ['r', 'l'] as const) {
    const chain = `leg_${side}`;
    if (bones.some((e) => 'chain' in e && e.chain === chain)) {
      chains.push({ chain, joints: [`${side}_hip`, `${side}_ankle`], line: null, why: 'chain-not-advancing reads sleeve chains only; a bent knee need not advance along hip -> ankle' });
    }
  }
  return { person: joints.person, torso, chains };
}
