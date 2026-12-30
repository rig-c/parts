import type { TurnRole, TurnSpec } from './turn.ts';
import { isRecordKey, type Json, isPlainObject } from './config-check.ts';
import {
  type RegionSpec,
  type BoneEntry,
  type MeshSpec,
  DEFAULT_BUST_BONE_R,
  DEFAULT_BUST_BONE_L,
  type ConfigConstraint,
  type Limb,
} from './config-model.ts';
import type { CharacterConfig } from './config.ts';

/** The raw reader keeps invalid values intact for their own named refusal. */
export function rawRegionBone(region: Json): Json {
  return isPlainObject(region) ? region.bone : region;
}

/** The three sections a part's bones are read from: a config's, or a proposal's, which has the same shape (issue #535). */
export interface PartBinding {
  bones: readonly BoneEntry[];
  meshes: Readonly<Record<string, MeshSpec>>;
  regions: Readonly<Record<string, RegionSpec>>;
}

/**
 * The bones each part binds (issue #535): a region's `regions.<part>`; for a
 * mesh, every bone its `segments` name (a chain's name standing for each of
 * its links `<chain>0`, `<chain>1`, …; an explicit segment's bone), its
 * `contour` regions' bones (a declared `bust` included) and its `auto`
 * regions' that weight one. The same reading the rig stage makes of the parts
 * an alternate set covers (issue #476). Parts in `meshes` first, then
 * `regions`, each part's bones in the order they are named, once. Pure: a bone
 * that does not resolve is kept by name — the loader and the rig stage refuse
 * it on their own.
 */
export function partBoundBones(b: PartBinding): Map<string, string[]> {
  const chains = new Map<string, string[]>();
  for (const e of Array.isArray(b.bones) ? b.bones : []) {
    if (isPlainObject(e) && 'chain' in e && typeof e.chain === 'string' && Array.isArray(e.points)) {
      chains.set(e.chain, e.points.map((_, k) => `${e.chain}${k}`));
    }
  }
  const out = new Map<string, string[]>();
  const bind = (part: string, bone: string): void => {
    const list = out.get(part) ?? [];
    if (!list.includes(bone)) list.push(bone);
    out.set(part, list);
  };
  if (isPlainObject(b.meshes)) {
    for (const [part, m] of Object.entries(b.meshes)) {
      if (isRecordKey(part) || !isPlainObject(m)) continue;
      if ('explicit' in m && isPlainObject(m.explicit)) {
        const addWeights = (ws: Json): void => {
          if (!Array.isArray(ws)) return;
          for (const row of ws) {
            if (!Array.isArray(row)) continue;
            for (const w of row) {
              if (isPlainObject(w) && typeof w.bone === 'string') bind(part, w.bone);
            }
          }
        };
        if (Array.isArray(m.explicit.islands)) {
          for (const isl of m.explicit.islands) {
            if (isPlainObject(isl)) addWeights(isl.weights);
          }
          const seg0 =
            Array.isArray(m.segments) && m.segments.length > 0
              ? typeof m.segments[0] === 'string'
                ? m.segments[0]
                : Array.isArray(m.segments[0]) && typeof m.segments[0][0] === 'string'
                  ? m.segments[0][0]
                  : undefined
              : undefined;
          for (const isl of m.explicit.islands) {
            if (!isPlainObject(isl)) continue;
            const bName = typeof isl.bone === 'string' ? isl.bone : seg0;
            if (bName !== undefined) bind(part, bName);
          }
        } else {
          addWeights(m.explicit.weights);
        }
        continue;
      }
      if (Array.isArray(m.segments)) {
        for (const sg of m.segments) {
          if (typeof sg === 'string') {
            for (const l of chains.get(sg) ?? [sg]) bind(part, l);
          } else if (Array.isArray(sg) && typeof sg[0] === 'string') {
            bind(part, sg[0]);
          }
        }
      }
      if ('contour' in m && isPlainObject(m.contour)) {
        if (Array.isArray(m.contour.regions)) {
          for (const rg of m.contour.regions) {
            if (isPlainObject(rg) && typeof rg.bone === 'string') bind(part, rg.bone);
          }
        }
        if (isPlainObject(m.contour.bust)) {
          bind(part, typeof m.contour.bust.bone_r === 'string' ? m.contour.bust.bone_r : DEFAULT_BUST_BONE_R);
          bind(part, typeof m.contour.bust.bone_l === 'string' ? m.contour.bust.bone_l : DEFAULT_BUST_BONE_L);
        }
      }
      if ('auto' in m && isPlainObject(m.auto) && Array.isArray(m.auto.regions)) {
        for (const rg of m.auto.regions) {
          if (isPlainObject(rg) && typeof rg.bone === 'string') bind(part, rg.bone);
        }
      }
    }
  }
  if (isPlainObject(b.regions)) {
    for (const [part, region] of Object.entries(b.regions)) {
      if (isRecordKey(part)) continue;
      const bone = rawRegionBone(region);
      if (typeof bone === 'string') bind(part, bone);
    }
  }
  return out;
}

/**
 * Issue #791: whether a turn moves two parts relative to each other — two parts
 * with different turn roles or carriers (`config.turn.roles`,
 * `config.turn.body.roles`, `config.turn.depths`), or a part with a physics
 * chain (`config.constraints` with `type: "physics"`) over another part.
 * Returns null when `config.turn` is absent, so a rig without a turn block is
 * untouched.
 */
export function turnMovingPartPair<C extends Pick<ConfigConstraint, 'type'> & { bone?: unknown }>(
  cfg: {
    assemble?: CharacterConfig['assemble'];
    turn?: TurnSpec;
    bones?: BoneEntry[];
    meshes?: Record<string, MeshSpec>;
    regions?: Record<string, RegionSpec>;
    limbs?: Record<string, Pick<Limb, 'segments'>>;
    constraints?: C[];
  },
): ((a: string, b: string) => boolean) | null {
  const turn = cfg.turn;
  if (!isPlainObject(turn)) return null;

  const sourceOf = new Map<string, string>();
  for (const c of cfg.assemble?.cuts ?? []) {
    if (isPlainObject(c) && typeof c.into === 'string' && typeof c.from === 'string') sourceOf.set(c.into, c.from);
  }
  if (isPlainObject(cfg.limbs)) {
    for (const limb of Object.values(cfg.limbs)) {
      if (!isPlainObject(limb) || !Array.isArray(limb.segments)) continue;
      for (const sg of limb.segments) {
        if (!isPlainObject(sg) || typeof sg.part !== 'string' || typeof sg.from !== 'string') continue;
        sourceOf.set(sg.part, sg.from);
        if (isPlainObject(sg.hybrid) && typeof sg.hybrid.part === 'string') sourceOf.set(sg.hybrid.part, sg.from);
      }
    }
  }
  const baseName = (p: string): string => {
    let cur = p;
    const seen = new Set<string>();
    while (sourceOf.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = sourceOf.get(cur) as string;
    }
    return cur;
  };

  const boneEntries = Array.isArray(cfg.bones) ? cfg.bones.filter(isPlainObject) : [];
  const parentOf = new Map<string, string>();
  for (const e of boneEntries) {
    if ('chain' in e && typeof e.chain === 'string' && Array.isArray(e.points)) {
      e.points.forEach((_, k) => parentOf.set(`${e.chain}${k}`, k === 0 ? e.parent : `${e.chain}${k - 1}`));
    } else if ('name' in e && typeof e.name === 'string' && typeof e.parent === 'string') {
      parentOf.set(e.name, e.parent);
    }
  }
  const physicsBones = new Set<string>();
  if (Array.isArray(cfg.constraints)) {
    for (const c of cfg.constraints) {
      if (isPlainObject(c) && c.type === 'physics' && typeof c.bone === 'string') physicsBones.add(c.bone);
    }
  }
  for (const b of parentOf.keys()) {
    let cur: string | undefined = b;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      if (physicsBones.has(cur)) {
        physicsBones.add(b);
        break;
      }
      seen.add(cur);
      cur = parentOf.get(cur);
    }
  }

  const meshParts = isPlainObject(cfg.meshes)
    ? new Set(Object.keys(cfg.meshes).filter((k) => !isRecordKey(k)))
    : new Set<string>();
  const isMeshPart = (p: string): boolean => meshParts.has(p) || meshParts.has(baseName(p));

  const bound =
    isPlainObject(cfg.meshes) || isPlainObject(cfg.regions)
      ? partBoundBones({
          bones: boneEntries as BoneEntry[],
          meshes: isPlainObject(cfg.meshes) ? (cfg.meshes as Record<string, MeshSpec>) : {},
          regions: isPlainObject(cfg.regions) ? (cfg.regions as Record<string, RegionSpec>) : {},
        })
      : new Map<string, string[]>();
  if (isPlainObject(cfg.limbs)) {
    for (const limb of Object.values(cfg.limbs)) {
      if (!isPlainObject(limb) || !Array.isArray(limb.segments)) continue;
      for (const sg of limb.segments) {
        if (!isPlainObject(sg) || typeof sg.part !== 'string' || typeof sg.bone !== 'string') continue;
        if (!bound.has(sg.part)) bound.set(sg.part, [sg.bone]);
        if (isPlainObject(sg.hybrid) && typeof sg.hybrid.part === 'string' && !bound.has(sg.hybrid.part)) {
          bound.set(sg.hybrid.part, [sg.bone]);
        }
      }
    }
  }
  const bonesOf = (p: string): readonly string[] => bound.get(p) ?? bound.get(baseName(p)) ?? [];
  const sameNonEmptyBones = (a: readonly string[], b: readonly string[]): boolean =>
    a.length > 0 && a.length === b.length && a.every((x, i) => x === b[i]);

  const roleGroups: Array<{ roles: Readonly<Record<string, TurnRole>>; unitDepths?: Readonly<Record<string, number>> }> = [];
  if (isPlainObject(turn.roles)) {
    roleGroups.push({
      roles: turn.roles as Readonly<Record<string, TurnRole>>,
      ...(isPlainObject(turn.unitDepths) ? { unitDepths: turn.unitDepths as Readonly<Record<string, number>> } : {}),
    });
  }
  if (isPlainObject(turn.body) && isPlainObject(turn.body.roles)) {
    roleGroups.push({
      roles: turn.body.roles as Readonly<Record<string, TurnRole>>,
      ...(isPlainObject(turn.body.unitDepths) ? { unitDepths: turn.body.unitDepths as Readonly<Record<string, number>> } : {}),
    });
  }
  const depths = isPlainObject(turn.depths) ? (turn.depths as Readonly<Record<string, number>>) : null;
  const pivot = typeof turn.pivot === 'number' && Number.isFinite(turn.pivot) ? turn.pivot : null;

  return (a: string, b: string): boolean => {
    if (a === b) return false;
    const bA = bonesOf(a);
    const bB = bonesOf(b);
    const hasPhysA = bA.some((x) => physicsBones.has(x));
    const hasPhysB = bB.some((x) => physicsBones.has(x));
    if ((hasPhysA || hasPhysB) && !(bA.length === 1 && sameNonEmptyBones(bA, bB))) return true;

    for (const g of roleGroups) {
      const rA = g.roles[a] ?? g.roles[baseName(a)];
      const rB = g.roles[b] ?? g.roles[baseName(b)];
      if (rA === undefined && rB === undefined) continue;
      if (rA !== rB) return true;
      if (rA === 'surface' || rA === 'counter') return true;
      if (rA === 'unit' && (isMeshPart(a) || isMeshPart(b) || !sameNonEmptyBones(bA, bB))) return true;
      const ud = g.unitDepths;
      if (ud !== undefined) {
        const dA = ud[a] ?? ud[baseName(a)] ?? (bA.length === 1 ? ud[bA[0]] : undefined);
        const dB = ud[b] ?? ud[baseName(b)] ?? (bB.length === 1 ? ud[bB[0]] : undefined);
        if (dA !== dB) return true;
      }
      if ((bA.length > 0 || bB.length > 0) && !sameNonEmptyBones(bA, bB)) return true;
    }

    if (depths !== null) {
      const rawA = depths[a] ?? depths[baseName(a)];
      const rawB = depths[b] ?? depths[baseName(b)];
      const effA = typeof rawA === 'number' && Number.isFinite(rawA) && rawA !== pivot ? rawA : null;
      const effB = typeof rawB === 'number' && Number.isFinite(rawB) && rawB !== pivot ? rawB : null;
      if (effA !== effB) return true;
    }

    return false;
  };
}

/**
 * The bones a part can own (issue #535): every chain link, and every bone no
 * other bone hangs from. A trunk bone — `head`, `chest`, anything with a child —
 * is shared by nature, so binding it is never a rider relation on its own.
 */
export function ownableBones(bones: readonly BoneEntry[]): Set<string> {
  const parents = new Set(bones.map((e) => e.parent));
  const out = new Set<string>();
  for (const e of bones) {
    if ('chain' in e) e.points.forEach((_, k) => out.add(`${e.chain}${k}`));
    else if (!parents.has(e.name)) out.add(e.name);
  }
  return out;
}

/**
 * Issue #535's rider by bone, read off a binding for the carried parts (each
 * with its `opaque_px`, in parts.json's draw order): the host of an ownable
 * bone ({@link ownableBones}) is the carried part binding it with the most
 * opaque pixels, the earlier in draw order on a tie; a part is a rider of `H`
 * when it binds at least one ownable bone, every one of them is hosted by `H`,
 * and it hosts none itself. A part whose ownable bones have two or more hosts
 * rides none of them and is returned in `split` with its hosts. Parts not in
 * `carried` neither host nor ride.
 */
export function turnRidersByBone(b: PartBinding, carried: ReadonlyArray<{ part: string; area: number }>): { riders: Map<string, { host: string; bones: string[] }>; split: Array<{ part: string; hosts: string[] }> } {
  const bound = partBoundBones(b);
  const ownable = ownableBones(b.bones);
  const host = new Map<string, { part: string; area: number }>();
  for (const c of carried) {
    for (const bone of bound.get(c.part) ?? []) {
      if (!ownable.has(bone)) continue;
      const h = host.get(bone);
      if (h === undefined || c.area > h.area) host.set(bone, c);
    }
  }
  const hosts = new Set([...host.values()].map((h) => h.part));
  const riders = new Map<string, { host: string; bones: string[] }>();
  const split: Array<{ part: string; hosts: string[] }> = [];
  for (const c of carried) {
    if (hosts.has(c.part)) continue;
    const own = (bound.get(c.part) ?? []).filter((bone) => host.has(bone));
    if (own.length === 0) continue;
    const of = [...new Set(own.map((bone) => (host.get(bone) as { part: string }).part))];
    if (of.length === 1) riders.set(c.part, { host: of[0], bones: own });
    else split.push({ part: c.part, hosts: of });
  }
  return { riders, split };
}

/** Only drawn names generated by the declared, valid stopped links are additional explicit bindings. */
export function explicitBoneNames(bones: ReadonlySet<string>, chains: ReadonlyMap<string, number>, stops: unknown): Set<string> {
  const out = new Set(bones);
  if (!Array.isArray(stops)) return out;
  for (const stop of stops) {
    if (!isPlainObject(stop) || typeof stop.chain !== 'string') continue;
    const count = chains.get(stop.chain);
    if (count === undefined) continue;
    const links = Array.from({ length: count }, (_, i) => `${stop.chain}${i}`);
    for (const link of Array.isArray(stop.links) ? stop.links : links) if (typeof link === 'string' && links.includes(link)) out.add(`${link}_d`);
  }
  return out;
}
