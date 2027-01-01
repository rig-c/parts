import type { AssemblyLimb } from './assembly-reading.ts';
import type { Problem } from './errors.ts';
import { isLimbPoint } from './limbs-bones.ts';

/** Read the segment fields used by both the band check and the pixel cutter before either uses them. */
export function limbInputProblems(limbs: Readonly<Record<string, AssemblyLimb>>): Problem[] {
  const problems: Problem[] = [];
  const parts = new Map<string, string>();
  const addPart = (name: string, field: string): void => {
    const first = parts.get(name);
    if (first !== undefined) problems.push({ code: 'CONFIG_PART_UNIQUE', object: field, detail: `names the part "${name}" again (first at ${first})` });
    else parts.set(name, field);
  };
  for (const [name, limb] of Object.entries(limbs)) {
    if (!limb || !Object.hasOwn(limb, 'segments') || !Array.isArray(limb.segments) || limb.segments.length === 0) {
      problems.push({ code: 'ASSEMBLE_LIMB_SPEC', object: 'limb.segments', detail: 'missing, inherited or empty; supply an own array of one or more segments' });
      continue;
    }
    for (let k = 0; k < limb.segments.length; k++) {
      const sg = limb.segments[k];
      const field = `config.limbs.${name}.segments[${k}]`;
      if (!Object.hasOwn(limb.segments, k) || !sg || !Object.hasOwn(sg, 'bone') || typeof sg.bone !== 'string') {
        problems.push({ code: 'ASSEMBLE_LIMB_SPEC', object: `limb.segments[${k}].bone`, detail: `missing or unresolved own bone "${sg?.bone}"; supply a placed bone` });
        continue;
      }
      const names = k === 0 ? ['from', 'part'] as const : ['from', 'part', 'joint'] as const;
      for (const key of names) {
        const value = sg[key];
        if (!Object.hasOwn(sg, key) || typeof value !== 'string' || value.length === 0) {
          problems.push({ code: 'ASSEMBLE_LIMB_SPEC', object: `${field}.${key}`, detail: 'requires an own nonempty name' });
        }
      }
      if (Object.hasOwn(sg, 'part') && typeof sg.part === 'string') addPart(sg.part, field);
      for (const key of ['range', 'cut_band', 'cap', 'edge', 'cap_shape', 'hybrid'] as const) {
        if (!Object.hasOwn(sg, key) && key in sg) problems.push({ code: 'ASSEMBLE_LIMB_SPEC', object: `${field}.${key}`, detail: 'is inherited; declare it on the segment to use it' });
      }
      if (sg.range !== undefined) {
        if (!isLimbPoint(sg.range)) {
          problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${field}.range`, detail: 'requires [min, max] with two own finite degree values' });
        } else if (sg.range[0] > 0 || sg.range[1] < 0) {
          problems.push({ code: 'CONFIG_LIMB_RANGE', object: `${field}.range`, detail: `is [${sg.range.join(', ')}]; min <= 0 <= max is required — the range is the bend from rest, and rest (0) is a pose the joint takes` });
        }
      }
      if (sg.cut_band !== undefined && (!Number.isInteger(sg.cut_band) || sg.cut_band < 1)) {
        problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${field}.cut_band`, detail: 'requires a positive whole number of rig pixels' });
      }
      if (sg.hybrid !== undefined) {
        if (sg.hybrid === null || !Object.hasOwn(sg.hybrid, 'part') || typeof sg.hybrid.part !== 'string' || sg.hybrid.part.length === 0) {
          problems.push({ code: 'ASSEMBLE_LIMB_SPEC', object: `${field}.hybrid.part`, detail: 'requires an own nonempty band part name' });
        } else addPart(sg.hybrid.part, `${field}.hybrid`);
      }
    }
  }
  return problems;
}
