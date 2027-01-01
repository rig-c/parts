import type { BoneEntry, ConfigStop, Limb, Point } from './config.ts';
import { computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toWorld } from './coords.ts';
import { bonePlaces, limbCrossing, limbPolyline } from './limbs.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import type { ExpandedBone } from './propose-landmarks.ts';
import type { LintFinding } from './propose-lint.ts';
import { isOn } from './propose-measure.ts';
import { pyRound } from './pyfmt.ts';
import { dilate } from './raster/morph.ts';

export function lintCrossings(P: PartSet, bones: readonly BoneEntry[], limbs: Readonly<Record<string, Limb>> | undefined, findings: LintFinding[], wristOnPartPx: number): void {
  // Issue #446: when two limbs sharing one part cross in an X without a per-limb split declared on the covering limb,
  // nearest-bone splitting cuts a straight line through the crossing.
  {
    const baseP = P.beforeLimbs();
    const places = bonePlaces(bones);
    if (limbs !== undefined) {
      const limbNames = Object.keys(limbs);
      const fromParts = [...new Set(limbNames.flatMap((l) => limbs![l].segments.map((sg) => sg.from)))];
      for (const src of fromParts) {
        const on = limbNames.filter((l) => limbs![l].segments.some((sg) => sg.from === src));
        if (on.length < 2 || on.some((l) => limbs![l].split !== undefined)) continue;
        const valid = on.filter((l) => limbs![l].segments.every((sg) => places.has(sg.bone)));
        if (valid.length < 2) continue;
        const rec = baseP.recs.find((r) => r.name === src);
        for (let i = 0; i < valid.length; i++) {
          const polyA = limbPolyline(limbs[valid[i]], places);
          for (let j = i + 1; j < valid.length; j++) {
            const polyB = limbPolyline(limbs[valid[j]], places);
            const cross = limbCrossing(polyA, polyB);
            if (cross !== null) {
              findings.push({
                kind: 'crossed-limbs',
                part: src,
                from: rec?.from ?? '',
                a: valid[i],
                b: valid[j],
                at: cross,
              });
            }
          }
        }
      }
    } else {
      const legR = bones.find((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain === 'leg_r' && b.points.length >= 2);
      const legL = bones.find((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain === 'leg_l' && b.points.length >= 2);
      if (legR !== undefined && legL !== undefined) {
        const polyR: Array<[number, number]> = [...legR.points.map((p): [number, number] => [p[0], p[1]]), [legR.tip[0], legR.tip[1]]];
        const polyL: Array<[number, number]> = [...legL.points.map((p): [number, number] => [p[0], p[1]]), [legL.tip[0], legL.tip[1]]];
        const cross = limbCrossing(polyR, polyL);
        if (cross !== null) {
          const lwParts = baseP.byTag('legwear');
          const shared = lwParts.find((p: PartRecord) => {
            const near = dilate(baseP.alpha(p), 2 * wristOnPartPx + 1);
            return isOn(near, legR.tip[0], legR.tip[1]) && isOn(near, legL.tip[0], legL.tip[1]);
          });
          if (shared !== undefined) {
            findings.push({
              kind: 'crossed-limbs',
              part: shared.name,
              from: shared.from,
              a: 'leg_r',
              b: 'leg_l',
              at: cross,
            });
          }
        }
      }
    }
  }
}

export function lintStops(P: PartSet, bones: readonly BoneEntry[], stops: readonly ConfigStop[], byName: ReadonlyMap<string, ExpandedBone>, findings: LintFinding[]): void {
  // Issue #447: when a stop's contact point `<chain>_touch` (`at` in `against`'s local frame) lies above the first
  // stopped link's root (`links[0]`) in rig pixels (`ty < y0`, i.e. higher Spine y), `<chain>_rest` aims into the
  // upper half-plane (`|rest| > 90°`) and `|rest| + outward > 180°` wraps past ±180° (`RIG_STOP_BOUNDS`).
  if (stops !== undefined && stops.length > 0) {
    const boneEnds = new Map<string, Point>();
    const chainLinks = new Map<string, string[]>();
    for (const e of bones) {
      if ('chain' in e) {
        const names = e.points.map((_, k) => `${e.chain}${k}`);
        chainLinks.set(e.chain, names);
        e.points.forEach((_, k) => {
          boneEnds.set(names[k], k + 1 < e.points.length ? e.points[k + 1] : e.tip);
        });
      } else if (e.tip !== undefined) {
        boneEnds.set(e.name, e.tip);
      }
    }
    for (const s of stops) {
      const links = s.links ?? chainLinks.get(s.chain) ?? [];
      if (links.length === 0) continue;
      const firstLink = links[0];
      const rootBone = byName.get(firstLink);
      const againstBone = byName.get(s.against);
      if (rootBone === undefined || againstBone === undefined) continue;
      const againstEnd = boneEnds.get(s.against);
      let againstRot = 0;
      if (againstEnd !== undefined) {
        const dx = againstEnd[0] - againstBone.x;
        const dy = cropToSpineY(againstEnd[1], P.H) - cropToSpineY(againstBone.y, P.H);
        if (dx !== 0 || dy !== 0) againstRot = (Math.atan2(dy, dx) * 180) / Math.PI;
      }
      const frame = computeExactFrameTransforms([
        { name: s.against, x: againstBone.x, y: cropToSpineY(againstBone.y, P.H), rotation: againstRot },
      ]).get(s.against)!;
      const [wx, wy] = toWorld(frame, s.at[0], s.at[1]);
      const touchAt: [number, number] = [pyRound(wx * 10) / 10, pyRound(cropToSpineY(wy, P.H) * 10) / 10];
      const aimDx = wx - rootBone.x;
      const aimDy = wy - cropToSpineY(rootBone.y, P.H);
      if (aimDx === 0 && aimDy === 0) continue;
      const rest = pyRound(normaliseDegrees((Math.atan2(aimDy, aimDx) * 180) / Math.PI) * 100) / 100;
      if (touchAt[1] < rootBone.y || Math.abs(rest) + s.outward > 180) {
        findings.push({
          kind: 'stop-touch-above-root',
          chain: s.chain,
          firstLink,
          rootAt: [rootBone.x, rootBone.y],
          against: s.against,
          at: [s.at[0], s.at[1]],
          touchAt,
          rest,
          outward: s.outward,
        });
      }
    }
  }
}
