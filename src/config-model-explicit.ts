import { PartsError } from './errors.ts';
import { show } from './config-check.ts';
import type { Segment } from './config-model-skeleton.ts';

/** One island slot of a multi-island explicit mesh payload (issue #734). */
export interface ExplicitMeshIslandSpec {
  slot: string;
  bone?: string;
  before?: string;
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>>;
}

/** An accepted mesh transferred without regenerating topology or bone-local bind positions (issue #658, #734). */
export interface ExplicitMeshSpec {
  /** Direct bone names: the first is the default slot bone; all weighted and island slot bones must be declared here. No segment geometry is regenerated. */
  segments: Segment[];
  explicit: {
    /** SHA-256 over the unpadded part's decoded RGBA bytes. */
    image_sha256: string;
    /** SHA-256 of JSON.stringify([rig width, rig height, x, y, w, h]). */
    region_sha256: string;
    /** Normalized UVs over the ordinary PAD-padded rig image, as rig-c reads them (single-slot payload). */
    uvs?: number[];
    triangles?: number[];
    hull?: number;
    /** rig-c by-name weights, in bone-local Spine pixels, copied without rounding (single-slot payload). */
    weights?: Array<Array<{ bone: string; x: number; y: number; weight: number }>>;
    /** Per-island payloads when a part splits across <part> and <part>__island2..<part>__island<N> (issue #734). */
    islands?: ExplicitMeshIslandSpec[];
  };
}

/** Every vertex weight row of an explicit mesh, across either its single-slot payload or its `islands` (issue #734). */
export function explicitWeightRows(m: ExplicitMeshSpec): Array<Array<{ bone: string; x: number; y: number; weight: number }>> {
  if (m.explicit.islands !== undefined) return m.explicit.islands.flatMap((isl) => isl.weights);
  return m.explicit.weights ?? [];
}

/** Every slot bone an explicit mesh attaches to: `segments[0]` when single-slot, or each island's `bone ?? segments[0]` (issue #734). */
export function explicitSlotBones(m: ExplicitMeshSpec): string[] {
  const at = 'config.meshes.<part>.segments[0]';
  if (!Array.isArray(m.segments) || !Object.hasOwn(m.segments, 0)) {
    throw new PartsError([{ code: 'CONFIG_FIELD_PRESENT', object: at, detail: 'is absent and required as the default explicit slot bone' }]);
  }
  const segment = m.segments[0];
  const seg0 = Array.isArray(segment) && Object.hasOwn(segment, 0) ? segment[0] : segment;
  if (typeof seg0 !== 'string' || seg0 === '') {
    throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: at, detail: `is ${show(segment)}; a non-empty explicit slot bone name is required` }]);
  }
  if (m.explicit.islands === undefined) return [seg0];
  const out: string[] = [];
  for (const isl of m.explicit.islands) {
    const b = isl.bone ?? seg0;
    if (!out.includes(b)) out.push(b);
  }
  return out;
}
