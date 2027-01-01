import type { PartRecord } from './parts.ts';
import type { Raster } from './raster/types.ts';

export const DIFF_DRAFTS_SPEC = 'rig-parts-draft-diff/1';

export interface DiffDraftSideSummary {
  parts_sha256: string;
  part_count: number;
  composite_sha256: string;
}

export interface DiffDraftBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiffDraftBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiffDraftPixels {
  changed_px: number;
  colour_px: number;
  alpha_px: number;
  bounds: DiffDraftBounds | null;
}

export interface DiffDraftPartSide {
  sha256: string;
  box: DiffDraftBox;
  index: number;
}

export type DiffDraftPartStatus = 'same' | 'changed' | 'added' | 'removed';

export interface DiffDraftPart {
  name: string;
  status: DiffDraftPartStatus;
  left?: DiffDraftPartSide;
  right?: DiffDraftPartSide;
  pixels_equal?: boolean;
  pixels?: DiffDraftPixels;
}

export interface DiffDraftsSummary {
  same: number;
  changed: number;
  added: number;
  removed: number;
}

export interface DiffDraftsReport {
  spec: typeof DIFF_DRAFTS_SPEC;
  left: DiffDraftSideSummary;
  right: DiffDraftSideSummary;
  canvas: { width: number; height: number };
  order: 'same' | 'changed';
  parts: DiffDraftPart[];
  composite: DiffDraftPixels;
  summary: DiffDraftsSummary;
}

export interface DiffDraftPartInput {
  record: Pick<PartRecord, 'name' | 'x' | 'y' | 'w' | 'h'>;
  sha256: string;
  image: Raster;
}

export interface DiffDraftSideInput {
  partsSha256: string;
  compositeSha256: string;
  rigSize: readonly [number, number];
  parts: readonly DiffDraftPartInput[];
  recomposite: Raster;
}
