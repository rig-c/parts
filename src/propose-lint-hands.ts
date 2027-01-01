import type { RigJoints } from './keypoints.ts';
import { edgeLength } from './length.ts';
import { limbWidth } from './limbs.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import type { LintFinding } from './propose-lint.ts';
import { pyInt } from './pyfmt.ts';
import { connectedComponents } from './raster/components.ts';
import type { KeypointName } from './skeleton.ts';

export function lintHands(P: PartSet, joints: RigJoints, findings: LintFinding[], handMinOfOther: number, wristOnPartPx: number): void {
  // Issue #400: when a hand layer holds fewer opaque pixels than the bar derived from the other hand layer, or from the
  // forearm's width when the other side has no hand layer, while the wrist keypoint says a hand is there.
  if (joints !== undefined) {
    const handOf = (s: 'r' | 'l'): PartRecord | null => {
      const ps = P.byTag(`handwear-${s}`).filter((p) => p.limb === undefined);
      return ps.length === 1 ? ps[0] : null;
    };
    for (const s of ['r', 'l'] as const) {
      const wrist: KeypointName = `${s}_wrist`;
      const wristAt = joints.joints[wrist].at;
      const part = handOf(s);
      if (wristAt === null || part === null) continue;
      const other = handOf(s === 'r' ? 'l' : 'r');
      if (other !== null) {
        const bar = Math.ceil(handMinOfOther * other.opaque_px);
        if (part.opaque_px < bar) {
          findings.push({
            kind: 'near-empty-hand',
            part: part.name,
            from: part.from,
            side: s,
            wrist,
            wristAt: [wristAt[0], wristAt[1]],
            opaquePx: part.opaque_px,
            bar,
            basis: { kind: 'other-hand', otherPart: other.name, otherFrom: other.from, otherPx: other.opaque_px, share: handMinOfOther },
          });
        }
        continue;
      }
      const elAt = joints.joints[`${s}_elbow`].at;
      if (elAt === null) continue;
      const dx = wristAt[0] - elAt[0];
      const dy = wristAt[1] - elAt[1];
      const len = edgeLength(dx, dy);
      if (len === 0) continue;
      const armMasks = [...P.byTag('topwear'), part].map((p) => P.alpha(p));
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < P.W && y < P.H && armMasks.some((m) => m.data[y * P.W + x] === 1);
      const mid: [number, number] = [(elAt[0] + wristAt[0]) / 2, (elAt[1] + wristAt[1]) / 2];
      const axis: [number, number] = [dx / len, dy / len];
      const w = limbWidth({ at: mid, axis }, art, [0, 0, P.W - 1, P.H - 1]) ?? limbWidth({ at: elAt, axis }, art, [0, 0, P.W - 1, P.H - 1]);
      if (w === null) continue;
      const bar = Math.ceil(w * w);
      if (part.opaque_px < bar) {
        findings.push({
          kind: 'near-empty-hand',
          part: part.name,
          from: part.from,
          side: s,
          wrist,
          wristAt: [wristAt[0], wristAt[1]],
          opaquePx: part.opaque_px,
          bar,
          basis: { kind: 'forearm-width', width: w },
        });
      }
    }
  }
  // Issue #439: when both arms overlap in one 8-connected component of a single handwear layer, name the overlap and
  // the config.seethrough.arm_split declaration that separates them into two layers.
  if (joints !== undefined && joints.joints.r_wrist.at !== null && joints.joints.l_wrist.at !== null) {
    const hwParts = [...P.byTag('handwear-r', undefined, true), ...P.byTag('handwear-l', undefined, true)].filter((p) => p.limb === undefined);
    if (hwParts.length === 1) {
      const part = hwParts[0];
      const rAt: [number, number] = [joints.joints.r_wrist.at[0], joints.joints.r_wrist.at[1]];
      const lAt: [number, number] = [joints.joints.l_wrist.at[0], joints.joints.l_wrist.at[1]];
      {
        const cc = connectedComponents(P.alpha(part), 8);
        const compsNear = (pt: readonly [number, number]): Set<number> => {
          const hit = new Set<number>();
          const px = pyInt(pt[0]);
          const py = pyInt(pt[1]);
          const x0 = Math.max(0, px - wristOnPartPx);
          const x1 = Math.min(P.W - 1, px + wristOnPartPx);
          const y0 = Math.max(0, py - wristOnPartPx);
          const y1 = Math.min(P.H - 1, py + wristOnPartPx);
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const l = cc.labels[y * P.W + x];
              if (l > 0) hit.add(l);
            }
          }
          return hit;
        };
        const rComps = compsNear(rAt);
        const lComps = compsNear(lAt);
        const shared = [...rComps].find((l) => lComps.has(l));
        if (shared !== undefined) {
          findings.push({
            kind: 'overlapping-arms',
            part: part.name,
            from: part.from,
            rAt,
            lAt,
            opaquePx: cc.stats[shared].area,
          });
        }
      }
    }
  }
}
