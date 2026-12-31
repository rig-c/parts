import { partBoxProblems } from './check-judgements-boxes.ts';
import { refuseIfAny } from './errors.ts';
import { type LevelFoot, PLACEMENT_BONE_NAME, isRecord } from './check-motion.ts';
import type { PartRecord, PartsFile } from './parts.ts';

/** Qualify manifest names and isolate one character's rig and motion. */
export function bindCharacterScope(ROOT_BONE: typeof import('./config.ts').ROOT_BONE, levelFeet: typeof import('./check.ts').levelFeet) {
  function prefixCharacterParts(parts: PartsFile, id: string, rig: Readonly<Record<string, unknown>>): PartsFile {
    refuseIfAny(partBoxProblems(parts, `character "${id}"`));
    const bones = new Set((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map(b => String(b.name)));
    const rootTarget = bones.has(`${id}:${ROOT_BONE}`) ? `${id}:${ROOT_BONE}` : ROOT_BONE;
    const mapBone = (b: string): string => b === ROOT_BONE ? rootTarget : `${id}:${b}`;
    const mapPart = (n: string): string => `${id}:${n}`;
    const mapRecord = (p: PartRecord): PartRecord => ({
      ...p,
      name: mapPart(p.name),
      ...(p.limb === undefined
        ? {}
        : {
            limb: {
              ...p.limb,
              bone: mapBone(p.limb.bone),
              ...(p.limb.band === undefined ? {} : { band: { ...p.limb.band, upper: mapBone(p.limb.band.upper) } }),
            },
          }),
    });
    return {
      ...parts,
      parts: parts.parts.map(mapRecord),
      ...(parts.motion_seams === undefined
        ? {}
        : { motion_seams: parts.motion_seams.map(s => ({ ...s, part: mapPart(s.part), neighbour: mapPart(s.neighbour) })) }),
      ...(parts.alternates === undefined
        ? {}
        : {
            alternates: parts.alternates.map(alt => ({
              ...alt,
              slots: Object.fromEntries(Object.entries(alt.slots).map(([k, v]) => [mapPart(k), mapPart(v)])),
              ...(alt.hides === undefined ? {} : { hides: alt.hides.map(mapPart) }),
              ...(alt.front === undefined ? {} : { front: alt.front.map(mapPart) }),
              ...(alt.parts === undefined ? {} : { parts: alt.parts.map(mapPart) }),
              ...(alt.drawn === undefined ? {} : { drawn: Object.fromEntries(Object.entries(alt.drawn).map(([b, deg]) => [mapBone(b), deg])) }),
              records: alt.records.map(mapRecord),
            })),
          }),
    };
  }

  function scopeCharacterRig(
    rig: Record<string, unknown>,
    motion: Record<string, unknown>,
    id: string,
  ): { rig: Record<string, unknown>; motion: Record<string, unknown>; onlyCharacterInRig: boolean } {
    const prefix = `${id}:`;
    const allSlots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
    const onlyCharacterInRig = allSlots.length > 0 && allSlots.every(s => typeof s.name === 'string' && s.name.startsWith(prefix));
    if (onlyCharacterInRig) return { rig, motion, onlyCharacterInRig: true };

    const slots = allSlots.filter(s => typeof s.name === 'string' && s.name.startsWith(prefix));
    const slotNames = new Set(slots.map(s => String(s.name)));
    const skins = isRecord(rig.skins) ? rig.skins : {};
    const defaultSkin = isRecord(skins.default) ? skins.default : {};
    const scopedSkin = Object.fromEntries(Object.entries(defaultSkin).filter(([k]) => slotNames.has(k)));
    const hasMesh = Object.values(scopedSkin).some(drawings =>
      isRecord(drawings) && Object.values(drawings).some(att => isRecord(att) && att.type === 'mesh'));
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)
      .filter(b => b.name === ROOT_BONE || (typeof b.name === 'string' && b.name.startsWith(prefix)));
    const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
      .filter(c => typeof c.name === 'string' && c.name.startsWith(prefix));
    const stops = (Array.isArray(rig.stops) ? rig.stops : []).filter(isRecord)
      .filter(st => typeof st.chain === 'string' && st.chain.startsWith(prefix));

    let scopedInvariants: Record<string, unknown> | undefined;
    if (isRecord(rig.invariants)) {
      const inv: Record<string, unknown> = {};
      if (Array.isArray(rig.invariants.detached)) {
        const det = rig.invariants.detached.filter(d => isRecord(d) && typeof d.bone === 'string' && d.bone.startsWith(prefix));
        if (det.length > 0) inv.detached = det;
      }
      if ((rig.invariants.idleDrivesMeshes === true || isRecord(rig.invariants.idleDrivesMeshes)) && hasMesh) {
        inv.idleDrivesMeshes = rig.invariants.idleDrivesMeshes;
      }
      if (Array.isArray(rig.invariants.deformMayFold)) {
        const dmf = rig.invariants.deformMayFold.filter(e => isRecord(e) && typeof e.slot === 'string' && slotNames.has(e.slot));
        if (dmf.length > 0) inv.deformMayFold = dmf;
      } else if (isRecord(rig.invariants.deformMayFold)) {
        const dmf = Object.fromEntries(Object.entries(rig.invariants.deformMayFold).filter(([sl]) => slotNames.has(sl)));
        if (Object.keys(dmf).length > 0) inv.deformMayFold = dmf;
      }
      if (Array.isArray(rig.invariants.axes)) {
        const ax = rig.invariants.axes.filter(a => isRecord(a) && typeof a.name === 'string' && a.name.startsWith(prefix));
        if (ax.length > 0) inv.axes = ax;
      }
      if (Array.isArray(rig.invariants.deformSliderCombinations)) {
        const comb = rig.invariants.deformSliderCombinations.filter(cb =>
          isRecord(cb) && Array.isArray(cb.inputs) && cb.inputs.length > 0 &&
          cb.inputs.every(inp => isRecord(inp) && typeof inp.slider === 'string' && inp.slider.startsWith(prefix)));
        if (comb.length > 0) inv.deformSliderCombinations = comb;
      }
      if (rig.invariants.meshSlots !== undefined || rig.invariants.meshTriangles !== undefined) {
        let meshSlots = 0;
        let meshTriangles = 0;
        for (const drawings of Object.values(scopedSkin)) {
          if (!isRecord(drawings)) continue;
          let slotHasMesh = false;
          for (const att of Object.values(drawings)) {
            if (isRecord(att) && att.type === 'mesh') {
              slotHasMesh = true;
              const gen = isRecord(att.generator) ? att.generator : null;
              const tris = gen !== null && gen.kind === 'grid' && typeof gen.cols === 'number' && typeof gen.rows === 'number'
                ? 2 * (gen.cols - 1) * (gen.rows - 1)
                : Array.isArray(att.triangles) ? att.triangles.length / 3 : 0;
              if (tris > meshTriangles) meshTriangles = tris;
            }
          }
          if (slotHasMesh) meshSlots++;
        }
        if (rig.invariants.meshSlots !== undefined) inv.meshSlots = meshSlots;
        if (rig.invariants.meshTriangles !== undefined) inv.meshTriangles = meshTriangles;
      }
      if (Object.keys(inv).length > 0) scopedInvariants = inv;
    }

    const scopedRig: Record<string, unknown> = {
      ...rig,
      bones,
      slots,
      skins: { ...skins, default: scopedSkin },
      ...(constraints.length === 0 ? {} : { constraints }),
      ...(stops.length === 0 ? {} : { stops }),
    };
    if (constraints.length === 0) delete scopedRig.constraints;
    if (stops.length === 0) delete scopedRig.stops;
    if (scopedInvariants === undefined) delete scopedRig.invariants;
    else scopedRig.invariants = scopedInvariants;

    const rawGroups = isRecord(motion.groups) ? motion.groups : undefined;
    const scopedGroups: Record<string, string[]> = {};
    if (rawGroups !== undefined) {
      for (const [k, v] of Object.entries(rawGroups)) {
        if (!Array.isArray(v)) continue;
        if (k.startsWith(prefix)) {
          scopedGroups[k] = v.filter((m): m is string => typeof m === 'string');
        } else {
          const kept = v.filter((m): m is string => typeof m === 'string' && (m === ROOT_BONE || m.startsWith(prefix)));
          if (kept.length > 0) scopedGroups[k] = kept;
        }
      }
    }
    const keptGroupSet = new Map(Object.entries(scopedGroups).map(([k, v]) => [k, new Set(v)]));
    const easings = isRecord(motion.easings)
      ? Object.fromEntries(Object.entries(motion.easings).filter(([k]) => !k.includes(':') || k.startsWith(prefix)))
      : undefined;
    const rawAnims = isRecord(motion.animations) ? motion.animations : {};
    const scopeTrack = (t: unknown): Record<string, unknown> | null => {
      if (!isRecord(t)) return null;
      if (typeof t.bone === 'string') return t.bone === ROOT_BONE || t.bone.startsWith(prefix) ? t : null;
      if (typeof t.group === 'string') {
        const members = keptGroupSet.get(t.group);
        if (members === undefined) return null;
        if (t.group.startsWith(prefix) || !Array.isArray(t.keys)) return t;
        const filterMap = (rec: Record<string, unknown>): Record<string, unknown> =>
          Object.fromEntries(Object.entries(rec).filter(([m]) => members.has(m)));
        return {
          ...t,
          keys: t.keys.map(k => !isRecord(k) ? k : {
            ...k,
            ...(isRecord(k.v) ? { v: filterMap(k.v) } : {}),
            ...(isRecord(k.derive) && isRecord(k.derive.depth) ? { derive: { ...k.derive, depth: filterMap(k.derive.depth) } } : {}),
          }),
        };
      }
      for (const k of ['slot', 'physics', 'ik', 'transform', 'path', 'slider']) {
        if (typeof t[k] === 'string') return (t[k] as string).startsWith(prefix) ? t : null;
      }
      return null;
    };
    const scopedAnims: Record<string, unknown> = {};
    for (const [animName, anim] of Object.entries(rawAnims)) {
      if (!isRecord(anim)) continue;
      if (animName !== 'idle' && animName.includes(':') && !animName.startsWith(prefix)) continue;
      const tracks = Array.isArray(anim.tracks) ? anim.tracks.map(scopeTrack).filter((tr): tr is Record<string, unknown> => tr !== null) : [];
      const deform = Array.isArray(anim.deform) ? anim.deform.filter(d => isRecord(d) && typeof d.slot === 'string' && slotNames.has(d.slot)) : undefined;
      const sequence = Array.isArray(anim.sequence) ? anim.sequence.filter(sq => isRecord(sq) && typeof sq.slot === 'string' && slotNames.has(sq.slot)) : undefined;
      const hasContent = tracks.length > 0 || (deform !== undefined && deform.length > 0) || (sequence !== undefined && sequence.length > 0);
      if (animName !== 'idle' && !animName.startsWith(prefix) && !hasContent) continue;
      const nextAnim: Record<string, unknown> = { ...anim, tracks };
      if (deform !== undefined) {
        if (deform.length > 0) nextAnim.deform = deform;
        else delete nextAnim.deform;
      }
      if (sequence !== undefined) {
        if (sequence.length > 0) nextAnim.sequence = sequence;
        else delete nextAnim.sequence;
      }
      scopedAnims[animName] = nextAnim;
    }

    const scopedMotion: Record<string, unknown> = {
      ...motion,
      animations: scopedAnims,
    };
    if (rawGroups !== undefined) scopedMotion.groups = scopedGroups;
    if (easings !== undefined) scopedMotion.easings = easings;
    return { rig: scopedRig, motion: scopedMotion, onlyCharacterInRig: false };
  }

  function unplaceCharacterRig(
    rig: Record<string, unknown>,
    id: string,
    shiftX: number,
    shiftY: number,
    scale: number,
  ): Record<string, unknown> {
    if (shiftX === 0 && shiftY === 0 && scale === 1) return rig;
    const pivotName = `${id}:${PLACEMENT_BONE_NAME}`;
    const bones = (Array.isArray(rig.bones) ? rig.bones : []).map(b => {
      if (!isRecord(b) || typeof b.name !== 'string' || b.name === ROOT_BONE || b.name === pivotName || b.name === `${id}:${ROOT_BONE}`) return b;
      const first = b.parent === ROOT_BONE || b.parent === pivotName;
      const rawX = typeof b.x === 'number' ? b.x : 0;
      const rawY = typeof b.y === 'number' ? b.y : 0;
      return {
        ...b,
        x: (first ? rawX - shiftX : rawX) / scale,
        y: (first ? rawY - shiftY : rawY) / scale,
        ...(typeof b.length === 'number' ? { length: b.length / scale } : {}),
      };
    });
    return { ...rig, bones };
  }

  function levelFeetForCharacter(parts: PartsFile, rig: Record<string, unknown>, id: string): LevelFoot[] {
    const carriers = new Set([ROOT_BONE, `${id}:${ROOT_BONE}`, `${id}:${PLACEMENT_BONE_NAME}`]);
    return levelFeet(parts, rig).filter(f => !carriers.has(f.bone));
  }

  return { prefixCharacterParts, scopeCharacterRig, unplaceCharacterRig, levelFeetForCharacter };
}
