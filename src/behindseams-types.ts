import type { Plate } from '@rig-c/core/plate';
import type { AttachmentRest, Frame } from '@rig-c/core/render-shared';
import type { SeamCell, SeamGrid } from '@rig-c/core/seam';
import type { MotionSeamPair } from './check.ts';

export const BEHIND_SEAM_LINE = 'BEHIND_PART_SEAMS';
export const UNDECLARED_BEHIND_SEAM_REASON = 'HOLE: no requirements.behind_seams declares an authored threshold T; not measured, never a pass';
export const BEHIND_SEAM_CODE = 'CHECK_BEHIND_PART_SEAMS';
export const BEHIND_SEAM_UNMEASURED_CODE = 'CHECK_BEHIND_PART_SEAMS_UNMEASURED';
export const NO_PARTS_SETUP_STANDING_REASON = "no --parts manifest was supplied; setup standing compares the setup render with the parts' flat recomposite";
export const IDLE_STANDING_MOTION_READ_REASON = 'not applicable: motion_opened reads the pair';
export const IDLE_STANDING_NO_ORACLE_REASON = "idle standing is not measured: idle frames have no recomposite oracle, and the pair's idle reading is motion_opened";
export const TURN_STANDING_MOTION_READ_REASON = IDLE_STANDING_MOTION_READ_REASON;
export const TURN_STANDING_NO_ORACLE_REASON = "turn standing is not measured: turn poses have no recomposite oracle, and the pair's turn reading is motion_opened";
/** Issue #1409: the marker on a pair, frame or turn row whose motion_opened is read from transported setup contact edges. */
export const CONTACT_MOTION_SUPPORT = 'setup-contact';
export const CONTACT_LIMITATIONS = '; contact-only pairs (no setup overlap band) read motion from transported setup contact edges, and a frame or pose with lower_bound_cells counts a lower bound';

export interface BehindSeams {
  /** Opt in to the rig's declared ranges; never supplies or guesses a range. */
  turn?: true;
  threshold?: number;
  allowance?: number;
  pairs?: Array<{ part: string; neighbour: string; threshold?: number; allowance?: number }>;
}
export type { BehindSeamsApi } from './behindseams-contact.ts';
export interface BehindSeamsStockPair {
  pair: string;
  frames: number;
  drawn: number;
  banded: number;
  gapCovered: Array<{ index: number; time: number; cell: number; cells: readonly SeamCell[] }>;
}
export interface BehindSeamsFramesInput {
  pairs: readonly MotionSeamPair[];
  setup: Frame | null;
  idle: readonly Frame[];
  rest: readonly AttachmentRest[];
  pages: Map<string, Plate>;
  stock: readonly BehindSeamsStockPair[] | null;
  fps: number;
  /** Setup recomposite frame rendered onto the pair's seam grid; absent or null when --parts was not supplied. */
  recomposite?: Frame | null;
  turn?: BehindSeamsTurnInput;
  /** Issue #1403 plant only: the samples[] cap; production never sets it ({@link BEHIND_SAMPLE_CAP}). */
  sampleCap?: number;
  /** Issue #1408 plant only: skip the setup recomposite comparison; production never sets it. */
  plantSkipRecomposite?: true;
  /** Issue #1408 plant only: measure standing on idle frames without an oracle; production never sets it. */
  plantMeasureIdleStanding?: true;
  /** Issue #1412 plant only: measure standing on turn poses without an oracle; production never sets it. */
  plantMeasureTurnStanding?: true;
  /** Issue #1409 plant only: withhold transported setup contact-edge support; production never sets it. */
  plantNoContact?: true;
}
export interface BehindSeamsTurnPose {
  name: string;
  values: Record<string, number>;
  observed_values?: Record<string, number>;
  slider_times?: Record<string, number>;
}
export interface BehindSeamsTurnInput {
  poses: BehindSeamsTurnPose[];
  frames: Array<Frame | null>;
  setup: Frame | null;
  rest: readonly AttachmentRest[];
  stock: readonly BehindSeamsStockPair[] | null;
  reason?: string;
  sourceSkeletonSha256?: string;
  poser?: string;
}
export interface BehindSeamsTurnPair {
  pair: string;
  parts: [string, string];
  threshold: number | null;
  allowance: number;
  frames: BehindSeamsFrame[];
  sampled_poses: number;
  read_poses: number;
  unmeasured_poses: number;
  motion_opened: { status: BehindSeamsCount['status']; max_px: number; lower_bound_poses?: number };
  standing: { status: BehindSeamsCount['status']; reason?: string; max_px: number };
  /** Issue #1409: present only when motion_opened is read from transported setup contact edges. */
  motion_support?: typeof CONTACT_MOTION_SUPPORT;
}
export interface BehindSeamsTurnMeasured {
  status: BehindSeamsCount['status'];
  poses: string[];
  pairs: BehindSeamsTurnPair[];
  unmeasured: BehindSeamsMeasured['unmeasured'];
  limitations: string;
}
export interface BehindSeamsSample {
  x: number;
  y: number;
  rear_rgb: [number, number, number];
  rear_weight: number;
  contributors: Array<{ slot: string; weight: number }>;
  distances: [number, number] | null;
  counted: boolean;
}
export interface BehindSeamsCount {
  status: 'PASS' | 'FAIL' | 'SKIP';
  boundary_cells: number;
  geometric_px: number;
  raw_px: number;
  px: number;
  box: [number, number, number, number] | null;
  max_spatial_run_cells: number;
  samples: BehindSeamsSample[];
  /** Issue #1403: present only when the list held more than {@link BEHIND_SAMPLE_CAP} rows; the rows left out. */
  samples_omitted?: number;
  /** Issue #1409, contact-edge motion only: rear-visible cells inside a transported contact-edge sweep, drawn by neither
   * member, that neither member's map carries back onto setup material of the pair. Present only when positive; px is
   * then a lower bound. */
  lower_bound_cells?: number;
}
export type BehindSeamsEndpoint = [grid_x: number, grid_y: number, world_x: number, world_y: number, owner: number];
export interface BehindSeamsUnreadCorridor {
  axis: 'horizontal' | 'vertical';
  /** Spatial order: left/right on a row, top/bottom on a column; owners are not inferred. */
  endpoints: [BehindSeamsEndpoint, BehindSeamsEndpoint];
  cells: Array<[number, number]>;
  cell_count: number;
  /** Issue #1406: present only when the corridor held more than {@link BEHIND_SAMPLE_CAP} cells; the cells left out. */
  cells_omitted?: number;
}
export interface BehindSeamsStanding extends BehindSeamsCount {
  /** Present when standing is SKIP: at setup without --parts, or on every idle frame and turn pose. */
  reason?: string;
  /** Distinct grid cells across all unread corridors, including cross-axis intersections. */
  unread_cells?: number;
  /** Omitted, together with unread_cells, when every corridor's endpoints are readable. */
  unread_corridors?: BehindSeamsUnreadCorridor[];
}
export interface BehindSeamsFrame {
  animation: 'idle' | 'turn' | null;
  pose?: string;
  values?: Record<string, number>;
  observed_values?: Record<string, number>;
  slider_times?: Record<string, number>;
  index: number;
  time: number;
  behind_slots: string[];
  grid: SeamGrid | null;
  motion_opened: BehindSeamsCount;
  standing: BehindSeamsStanding;
  /** Issue #1409: present only when this frame's motion_opened is read from transported setup contact edges. */
  motion_support?: typeof CONTACT_MOTION_SUPPORT;
}
export interface BehindSeamsHit {
  index: number;
  time: number;
  px: number;
  cell: number;
  area: number;
  box: [number, number, number, number];
}
export interface BehindSeamsReading {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Present on the idle standing summary, which is never measured on idle frames. */
  reason?: string;
  frames: BehindSeamsHit[];
  hit_frames: number;
  max_px: number;
  worst: BehindSeamsHit | null;
  spans: Array<{ first: number; last: number; frames: number; seconds: number }>;
  max_run: { frames: number; seconds: number };
  max_spatial_run_cells: number;
  max_spatial_run_world: number;
  /** Issue #1409, motion_opened of a contact-edge pair only: frames whose count is a lower bound; present only when positive. */
  lower_bound_frames?: number;
}
export interface BehindSeamsPair {
  animation: 'idle';
  pair: string;
  parts: [string, string];
  declared: string[];
  threshold: number | null;
  allowance: number;
  setup: BehindSeamsFrame | null;
  frames: BehindSeamsFrame[];
  motion_opened: BehindSeamsReading;
  standing: BehindSeamsReading;
  /** Idle counts only; a read frame has both halves available, even when failing. */
  sampled_frames?: number;
  read_frames?: number;
  unmeasured_frames?: number;
  /** Issue #1409: present only when motion_opened is read from transported setup contact edges. */
  motion_support?: typeof CONTACT_MOTION_SUPPORT;
}
export interface BehindSeamsMeasured {
  status: 'PASS' | 'FAIL' | 'SKIP';
  fps: number;
  pairs: BehindSeamsPair[];
  unmeasured: Array<{ pair: string | null; frame: string; reason: string }>;
  limitations: string;
  turn?: BehindSeamsTurnMeasured;
}

/** The orchestration input: only an already gated build and its full stock seam
 * render. Unsupported active worlds/sets must be named, never silently defaulted. */
export interface BehindSeamsInput {
  build: string;
  rig: Record<string, unknown>;
  pairs: readonly MotionSeamPair[];
  stockDir: string | null;
  fps: number;
  /** Flat recomposite of parts at their painted positions from --parts, or null/undefined when --parts was not supplied. */
  recomposite?: { stage: { x: number; y: number; width: number; height: number }; raster: { width: number; height: number; data: ArrayLike<number> } } | null;
  unsupported?: string;
  turnBuild?: { build?: string; reason?: string };
}
