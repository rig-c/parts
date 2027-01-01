import { type Check, type Json, isPlainObject } from './config-check.ts';
import { DEFAULT_BUST_BONE_R, DEFAULT_BUST_BONE_L } from './config-model-contour.ts';

type TurnBindingInputs = {
  c: Check;
  bones: ReadonlySet<string>;
  rawMeshes: Json;
  chains: ReadonlyMap<string, number>;
  parents: ReadonlyMap<string, string>;
};

export function turnBindingChecks({ c, bones, rawMeshes, chains, parents }: TurnBindingInputs) {
  // The auto motion gate swaps in the unreduced source but retains the motion.
  // A depth surface's numeric deform belongs to the emitted topology and its
  // influence order; it cannot also describe that reference attachment.
  const checkSurfaceMeshMode = (part: string, roleAt: string, role: 'surface' | 'counter'): void => {
    if (isPlainObject(rawMeshes) && isPlainObject(rawMeshes[part]) && 'auto' in rawMeshes[part]) {
      c.fail(
        'CONFIG_TURN_SURFACE_AUTO',
        roleAt,
        `declares "${part}" as "${role}", but config.meshes.${part} uses auto; depth-turn deform keys target the emitted mesh, while auto's motion gate also builds its unreduced source with the same motion; use grid or contour for config.meshes.${part} to keep the depth turn`,
      );
    }
  };
  const meshBoundBones = (part: string): string[] => {
    if (!isPlainObject(rawMeshes) || !isPlainObject(rawMeshes[part])) return [];
    const m = rawMeshes[part] as Record<string, Json>;
    const out: string[] = [];
    const add = (rawBone: string): void => {
      const b = rawBone.endsWith('_d') && bones.has(rawBone.slice(0, -2)) ? rawBone.slice(0, -2) : rawBone;
      if (bones.has(b) && !out.includes(b)) out.push(b);
    };
    if (Array.isArray(m.segments)) {
      for (const s of m.segments) {
        if (typeof s === 'string') {
          const linkCount = chains.get(s);
          if (linkCount !== undefined) {
            for (let lk = 0; lk < linkCount; lk++) add(`${s}${lk}`);
          } else {
            add(s);
          }
        } else if (Array.isArray(s) && typeof s[0] === 'string') {
          add(s[0]);
        }
      }
    }
    if (isPlainObject(m.contour)) {
      if (Array.isArray(m.contour.regions)) {
        for (const rg of m.contour.regions) {
          if (isPlainObject(rg) && typeof rg.bone === 'string') add(rg.bone);
        }
      }
      if (isPlainObject(m.contour.bust)) {
        add(typeof m.contour.bust.bone_r === 'string' ? m.contour.bust.bone_r : DEFAULT_BUST_BONE_R);
        add(typeof m.contour.bust.bone_l === 'string' ? m.contour.bust.bone_l : DEFAULT_BUST_BONE_L);
      }
    }
    if (isPlainObject(m.auto) && Array.isArray(m.auto.regions)) {
      for (const rg of m.auto.regions) {
        if (isPlainObject(rg) && typeof rg.bone === 'string') add(rg.bone);
      }
    }
    if (isPlainObject(m.explicit)) {
      const addWeights = (ws: Json): void => {
        if (!Array.isArray(ws)) return;
        for (const row of ws) {
          if (!Array.isArray(row)) continue;
          for (const w of row) {
            if (isPlainObject(w) && typeof w.bone === 'string') add(w.bone);
          }
        }
      };
      addWeights(m.explicit.weights);
      if (Array.isArray(m.explicit.islands)) {
        for (const isl of m.explicit.islands) {
          if (isPlainObject(isl)) addWeights(isl.weights);
        }
      }
    }
    return out;
  };
  const headSubtreeRoot = (boneName: string): string | null => {
    if (boneName === 'head') return 'head';
    let cur: string | undefined = boneName;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const p = parents.get(cur);
      if (p === 'head') return cur;
      cur = p;
    }
    return null;
  };
  const canCarryHeadUnitBone = (boneName: string): boolean => headSubtreeRoot(boneName) !== null;
  const bodySubtreeRoot = (boneName: string, torsoRoots: ReadonlySet<string>, headExclusion: ReadonlySet<string>): string | null => {
    if (headExclusion.has(boneName)) return null;
    if (torsoRoots.has(boneName)) return boneName;
    let cur: string | undefined = boneName;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const p = parents.get(cur);
      if (p === undefined || headExclusion.has(p)) return null;
      if (torsoRoots.has(p)) return !torsoRoots.has(cur) && !headExclusion.has(cur) ? cur : null;
      cur = p;
    }
    return null;
  };
  const canCarryBodyUnitBone = (boneName: string, torsoRoots: ReadonlySet<string>, headExclusion: ReadonlySet<string>): boolean =>
    bodySubtreeRoot(boneName, torsoRoots, headExclusion) !== null;
  return { checkSurfaceMeshMode, meshBoundBones, headSubtreeRoot, canCarryHeadUnitBone, bodySubtreeRoot, canCarryBodyUnitBone };
}
