import { type PartDepthReference } from './depthsheets.ts';
import { type Problem } from './errors.ts';
import type { Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { type CoupledTurnBandReport } from './turnband.ts';
import { type TurnSpec } from './turn-model.ts';

/** Convert an 8-bit grey level `0..255` to a scalar depth in `[0, zScale]` using `ref.near` and `ref.zScale`. */
export function levelToDepthZ(level: number, ref: PartDepthReference): number {
  const u = ref.near === 'white' ? level / 255 : (255 - level) / 255;
  return u * ref.zScale;
}

/**
 * Sample a `'unit'` part's single scalar depth from its unpadded depth sheet
 * (`scalar`) over opaque art texels (`alpha >= 128`, falling back to `alpha > 0`).
 */
export function sampleUnitPartDepth(scalar: Raster, art: Raster, ref: PartDepthReference): number {
  const levels: number[] = [];
  const total = scalar.width * scalar.height;
  for (let i = 0; i < total; i++) {
    if (art.data[i * 4 + 3] >= 128) levels.push(scalar.data[i * 4]);
  }
  if (levels.length === 0) {
    for (let i = 0; i < total; i++) {
      if (art.data[i * 4 + 3] > 0) levels.push(scalar.data[i * 4]);
    }
  }
  if (levels.length === 0) return 0;
  levels.sort((a, b) => a - b);
  const mid = Math.floor(levels.length / 2);
  const medLevel = levels.length % 2 === 1 ? levels[mid] : 0.5 * (levels[mid - 1] + levels[mid]);
  return pyRound(levelToDepthZ(medLevel, ref), 4);
}

export interface Depth25DTurnOptions {
  /** Report-only diagnostics; never serialized into the rig or motion. */
  warnings?: Problem[];
  coupledTurnBands?: Map<string, CoupledTurnBandReport[]>;
  turn: TurnSpec;
  parts: ReadonlyArray<{ name: string; x: number; y: number; w: number; h: number; depth?: PartDepthReference }>;
  images: ReadonlyMap<string, Raster>;
  regions: Readonly<Record<string, string | { bone: string; gather?: false }>>;
  stills: Readonly<Record<string, { row: number; bone: string }>>;
  boneLandmarks: ReadonlyMap<string, readonly [number, number]>;
  hasAlternateFaceSet: boolean;
  /** Each part's declared contour regions in config order; a vertex a region weights keeps its blended field (#1543, #1548). */
  contourBands?: Readonly<Record<string, ReadonlyArray<{ name: string; bone: string; cover?: string }>>>;
  /** Existing weighted attachments; offsets are emitted per binding, never per UV. */
  surfaceMeshes?: ReadonlyArray<{
    part: string;
    slot: string;
    attachment: string;
    weights: ReadonlyArray<ReadonlyArray<{ bone: string; x: number; y: number; weight: number }>>;
    canvas: readonly [number, number];
    /** Existing setup topology resolves neighbour islands without a part-wide bbox. */
    triangles?: readonly number[];
    /** Core-generated grid sample positions, support only; never authored bindings. */
    gridSamples?: ReadonlyArray<readonly [number, number]>;
    /** Derived only from existing setup alpha overlap; never an authored switch. */
    overlapOwners?: ReadonlyArray<{ group: 'head' | 'body'; neighbours: readonly string[] } | undefined>;
    /** Every attachment of a part containing a blended mesh carries its own group mask. */
    groups?: ReadonlyMap<string, 'head' | 'body'>;
    /** The declared region index that supplied each contour vertex's band. */
    contourBandVertices?: ReadonlyArray<number | undefined>;
    /** Declared contour regions on this part, to refuse an other-group band that weights no vertex (#1543, #1548). */
    contourRegions?: ReadonlyArray<{
      index: number;
      name: string;
      shape: 'circle' | 'polygon';
      bone: string;
      weightedVertices: number;
      cover?: string;
    }>;
  }>;
  /** Final weighted unit/rear drawings are support only, never surface targets. */
  neighbourMeshes?: Depth25DTurnOptions['surfaceMeshes'];
  /** Shown setup geometry for coverage diagnostics only; never a role opt-in. */
  coverageMeshes?: Depth25DTurnOptions['surfaceMeshes'];
}
