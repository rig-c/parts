import type { BoundaryDepths } from './boundarydepth.ts';
import type { PartDepthReference } from './depthsheets.ts';
import type { Raster } from './raster/index.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';
import type { TurnRole } from './turn-model.ts';

export interface Depth25DGroupSpec {
  fieldPrefix: 'config.turn' | 'config.turn.body';
  roles: Record<string, TurnRole>;
  pivot: number;
  counter: number;
  unitDepths?: Record<string, number>;
  boundaryDepths?: BoundaryDepths;
  carrierBone: string;
  rearCarrierBone: string;
  unitGroupName: string;
  useEyeLandmarksForZRef: boolean;
  checkEarBehindCheek: boolean;
  axes: ReadonlyArray<{
    kind: 'yaw' | 'pitch';
    animName: string;
    sliderName: string;
    dialBone: string;
    maxDeg: number;
  }>;
}

export interface TurnGroupMotion {
  groups?: Record<string, string[]>;
  animations: Record<string, unknown>;
}

export type TurnAxisKind = Depth25DGroupSpec['axes'][number]['kind'];
export type TurnAxisKey = { t: number; deg: number };
export type TurnAxis = Depth25DGroupSpec['axes'][number];
export type TurnPart = Depth25DTurnOptions['parts'][number];
export type TurnSurfaceMesh = NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number];

export interface TurnSurfaceSheet {
  rec: TurnPart & { depth: PartDepthReference };
  ext: Raster;
  zRef: number;
}

export type TurnSurfaceSheets = ReadonlyMap<string, TurnSurfaceSheet>;
export type TurnBoundarySamples = ReadonlyMap<string, (x: number, y: number) => number>;
export type TurnCoverDepths = ReadonlyMap<string, ReadonlyMap<string, number>>;

export interface TurnGroupDepths {
  surfaceSheets: TurnSurfaceSheets;
  boundarySamples: TurnBoundarySamples;
  bandCoverDepths: TurnCoverDepths;
  pivot: number;
}

export interface TurnGroupUnits {
  unitBones: string[];
  orderedUnitDepthMap: Record<string, number>;
}

export interface TurnGroupTrack {
  bone?: string;
  group?: string;
  property: string;
  keys: Array<{
    t: number;
    v?: number[] | Record<string, number[]>;
    derive?: {
      kind: TurnAxisKind;
      degrees: number;
      about?: number;
      carried?: number;
      depth?: number | Record<string, number>;
      narrowing?: boolean;
    };
  }>;
}

export interface TurnGroupDeform {
  slot: string;
  attachment: string;
  keys: Array<{
    t: number;
    vertices?: number[];
    transform?: {
      kind: TurnAxisKind;
      degrees: number;
      depth?: boolean;
      narrowing?: boolean;
    };
  }>;
}
