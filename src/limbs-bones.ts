import type { BoneEntry, Limb } from './config.ts';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import type { Pt } from './limbs-geometry.ts';

/** A bone's origin and, when it has one, its end, in rig px. */
export interface BonePlace {
  at: Pt;
  end: Pt | null;
}

/** Where every bone `bones` declares sits and ends (module comment). */
export function bonePlaces(bones: readonly BoneEntry[], tips?: Readonly<Record<string, readonly [number, number]>>): Map<string, BonePlace> {
  const out = new Map<string, BonePlace>();
  for (const [name, { at, end }] of declaredBonePlaces(bones)) out.set(name, { at, end: end === null ? null : [end[0], end[1]] });
  // Explicit alternate endpoints overlay the already placed bones. Origins and
  // following chain-link joints stay where the existing pose put them.
  const problems: Problem[] = [];
  for (const [bone, tip] of Object.entries(tips ?? {})) {
    const place = out.get(bone);
    const validPoint = isLimbPoint(tip);
    if (place === undefined) problems.push({ code: 'ASSEMBLE_ALT_TIP_NAME', object: `alternate tips.${bone}`, detail: `names "${bone}", which the supplied bones do not declare` });
    if (!validPoint) problems.push({ code: 'ASSEMBLE_ALT_TIP_POINT', object: `alternate tips.${bone}`, detail: 'requires a finite [x, y] endpoint in rig-crop pixels' });
    if (place !== undefined && validPoint) out.set(bone, { at: place.at, end: [tip[0], tip[1]] });
  }
  refuseIfAny(problems);
  return out;
}

/** A limb's polyline: its segments' bone origins in order, then the last bone's end when it has one. */
export function limbPolyline(limb: Limb, places: ReadonlyMap<string, BonePlace>): Pt[] {
  if (!limb || !Object.hasOwn(limb, 'segments') || !Array.isArray(limb.segments) || limb.segments.length === 0) {
    throw new PartsError([{ code: 'ASSEMBLE_LIMB_SPEC', object: 'limb.segments', detail: 'missing, inherited or empty; supply an own array of one or more segments' }]);
  }
  const pts: Pt[] = [];
  let end: Pt | null = null;
  for (let i = 0; i < limb.segments.length; i++) {
    const segment = limb.segments[i];
    const place = Object.hasOwn(limb.segments, i) && segment && Object.hasOwn(segment, 'bone') ? places.get(segment.bone) : undefined;
    if (!place) {
      throw new PartsError([{ code: 'ASSEMBLE_LIMB_SPEC', object: `limb.segments[${i}].bone`, detail: `missing or unresolved own bone "${segment?.bone}"; supply a placed bone` }]);
    }
    pts.push(place.at);
    end = place.end;
  }
  if (end !== null) pts.push(end);
  return pts;
}

interface DeclaredBonePlace extends BonePlace {
  parent: string;
  inherit?: string;
}

export function isLimbPoint(p: unknown): p is readonly [number, number] {
  return Array.isArray(p) && p.length === 2 && Object.hasOwn(p, 0) && Object.hasOwn(p, 1) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** Expand chain links and read only coordinates and names the caller declared. */
export function declaredBonePlaces(bones: readonly BoneEntry[]): Map<string, DeclaredBonePlace> {
  const out = new Map<string, DeclaredBonePlace>();
  const problems: Problem[] = [];
  const point = (value: unknown, object: string): Pt | null => {
    if (isLimbPoint(value)) return [value[0], value[1]];
    problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: 'requires an own finite [x, y] point in rig pixels' });
    return null;
  };
  const add = (name: string, place: DeclaredBonePlace, object: string): void => {
    if (out.has(name)) problems.push({ code: 'CONFIG_BONE_UNIQUE', object, detail: `declares the bone "${name}" a second time` });
    else out.set(name, place);
  };

  for (let i = 0; i < bones.length; i++) {
    const field = `config.bones[${i}]`;
    const b = Object.hasOwn(bones, i) ? bones[i] : undefined;
    if (typeof b !== 'object' || b === null) {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object: field, detail: 'requires an own bone or chain entry' });
      continue;
    }
    const parent = Object.hasOwn(b, 'parent') ? b.parent : undefined;
    if (typeof parent !== 'string' || parent.length === 0) {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${field}.parent`, detail: 'requires an own parent bone name' });
      continue;
    }
    if (Object.hasOwn(b, 'chain') && 'chain' in b) {
      if (typeof b.chain !== 'string' || b.chain.length === 0 || !Object.hasOwn(b, 'points') || !Array.isArray(b.points) || b.points.length === 0) {
        problems.push({ code: 'CONFIG_FIELD_TYPE', object: field, detail: 'requires an own chain name and a nonempty points array' });
        continue;
      }
      const points = Array.from({ length: b.points.length }, (_, k) => point(Object.hasOwn(b.points, k) ? b.points[k] : undefined, `${field}.points[${k}]`));
      const tip = point(Object.hasOwn(b, 'tip') ? b.tip : undefined, `${field}.tip`);
      const inheritance = Object.hasOwn(b, 'link_inherit') ? b.link_inherit : undefined;
      for (let k = 0; k < points.length; k++) {
        const at = points[k];
        if (at === null) continue;
        const name = `${b.chain}${k}`;
        const end = k + 1 < points.length ? points[k + 1] : tip;
        const inherit = inheritance != null && Object.hasOwn(inheritance, name) ? inheritance[name] : undefined;
        add(name, { at, end, parent: k === 0 ? parent : `${b.chain}${k - 1}`, inherit }, `${field} link ${k}`);
      }
    } else if (Object.hasOwn(b, 'name') && 'name' in b && typeof b.name === 'string' && b.name.length > 0) {
      const at = point(Object.hasOwn(b, 'at') ? b.at : undefined, `${field}.at`);
      const end = !Object.hasOwn(b, 'tip') || b.tip === undefined ? null : point(b.tip, `${field}.tip`);
      if (at !== null) add(b.name, { at, end, parent, inherit: Object.hasOwn(b, 'inherit') ? b.inherit : undefined }, `${field}.name`);
    } else {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object: field, detail: 'requires an own bone or chain name' });
    }
  }
  refuseIfAny(problems);
  return out;
}
