import { backHairMasses, backHairMassTrees } from './cloth.ts';
import type { BoneEntry, MeshSpec } from './config.ts';
import { PartsError } from './errors.ts';
import type { RigJoints } from './keypoints.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import type { LintFinding } from './propose-lint.ts';
import { center, faceBoxOf, partGrid } from './propose-measure.ts';
import { npMean, pyInt, pyRound } from './pyfmt.ts';
import { newMask } from './raster/types.ts';

export function lintBackHair(P: PartSet, bones: readonly BoneEntry[], meshes: Readonly<Record<string, MeshSpec>>, joints: RigJoints | undefined, findings: LintFinding[]): void {
  // Issue #445: back-hair cloth trees (trunks `hairback_..._<r|l><k>_` hung from head) are held to the visible hair
  // masses on each side of the eye axis — one tree per mass, every link and tip inside that mass's column range.
  const bhParts = P.headFirst('back hair').filter((p) => Object.hasOwn(meshes, p.name) && meshes[p.name] !== undefined);
  if (bhParts.length > 0) {
    try {
      const [fx0, fy0, fw, fh] = faceBoxOf(P).box;
      const ewR = P.byTag('eyewhite-r')[0] ?? null;
      const ewL = P.byTag('eyewhite-l')[0] ?? null;
      const axis = ewR !== null && ewL !== null ? (center(ewR)[0] + center(ewL)[0]) / 2 : fx0 + fw / 2;
      const eyeYs = [ewR, ewL].filter((x): x is PartRecord => x !== null).map((x) => center(x)[1]);
      const eyeY = eyeYs.length > 0 ? npMean(eyeYs) : fy0 + 0.5 * fh;
      const chin = fy0 + fh;
      const neckp = P.headFirst('neck');
      const neckY = joints?.joints.neck.at?.[1] ?? (neckp.length > 0 ? (chin + neckp[0].y + neckp[0].h) / 2 : chin + 0.12 * fh);
      const shoulderLine = neckY + 0.5 * fh;
      const y0 = pyRound(eyeY);
      const seenGroups = new Set<string>();
      for (const part of bhParts) {
        const m = meshes[part.name];
        const segStrings = m.segments.filter((sp): sp is string => typeof sp === 'string');
        const trunkMatch = segStrings.map((sp) => /^(hairback_(?:.+_)?)(r|l)(\d+)_$/.exec(sp)).find((x) => x !== null) ?? null;
        if (trunkMatch === null) continue;
        const basePrefix = trunkMatch[1];
        if (seenGroups.has(basePrefix)) continue;
        seenGroups.add(basePrefix);
        const groupParts = bhParts.filter((q) =>
          meshes[q.name].segments.some((sp) => typeof sp === 'string' && sp.startsWith(basePrefix) && /^(r|l)\d+_$/.test(sp.slice(basePrefix.length))),
        );
        const mask = groupParts.length === 1 ? P.alpha(part) : newMask(P.W, P.H);
        if (groupParts.length > 1) {
          for (const q of groupParts) {
            const mq = P.alpha(q);
            for (let i = 0; i < mask.data.length; i++) if (mq.data[i]) mask.data[i] = 1;
          }
        }
        const m0 = meshes[groupParts[0].name];
        const g = 'grid' in m0 ? m0.grid : partGrid(groupParts[0])[0];
        for (const side of ['r', 'l'] as const) {
          const trunkRe = new RegExp(`^${basePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${side}(\\d+)_$`);
          const sideTrunks = bones
            .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.parent === 'head' && trunkRe.test(b.chain) && groupParts.some((q) => meshes[q.name].segments.includes(b.chain)))
            .sort((a, b) => Number(trunkRe.exec(a.chain)![1]) - Number(trunkRe.exec(b.chain)![1]));
          if (sideTrunks.length === 0) continue;
          const masses = backHairMasses(mask, side, axis, y0, shoulderLine, g);
          const massSlots = masses.flatMap((x) => Array.from({ length: backHairMassTrees(x, g) }, () => x));
          const outside: Array<{ point: string; at: [number, number]; minX: number; maxX: number }> = [];
          const sideMinX = masses.length > 0 ? Math.min(...masses.map((x) => x.minX)) : 0;
          const sideMaxX = masses.length > 0 ? Math.max(...masses.map((x) => x.maxX)) : P.W - 1;
          sideTrunks.forEach((tr, k) => {
            const target = k < massSlots.length ? massSlots[k] : null;
            const minX = target !== null ? target.minX : sideMinX;
            const maxX = target !== null ? target.maxX : sideMaxX;
            const treeBase = tr.chain.slice(0, -1);
            const treeRe = new RegExp(`^${treeBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*_$`);
            const treeChains = bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && treeRe.test(b.chain));
            for (const c of treeChains) {
              c.points.forEach((pt, idx) => {
                const px = pyInt(pt[0]);
                const py = pyInt(pt[1]);
                if (px < minX || px > maxX) outside.push({ point: `${c.chain}${idx}`, at: [px, py], minX, maxX });
              });
              const tx = pyInt(c.tip[0]);
              const ty = pyInt(c.tip[1]);
              if (tx < minX || tx > maxX) outside.push({ point: `${c.chain} tip`, at: [tx, ty], minX, maxX });
            }
          });
          if (sideTrunks.length !== massSlots.length || outside.length > 0) {
            findings.push({
              kind: 'back-hair-masses',
              mesh: groupParts.map((q) => q.name).join(' -> '),
              side,
              trunks: sideTrunks.map((t) => t.chain),
              masses: masses.map((x) => ({ minX: x.minX, maxX: x.maxX, minY: x.minY, maxY: x.maxY })),
              outside,
            });
          }
        }
      }
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
    }
  }
}
