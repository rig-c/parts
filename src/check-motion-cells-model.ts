import type { JointContactReading } from './jointcontact.ts';
import type { SeamPoseAtWorst } from './motionseampose.ts';

/** The seam reading's scratch build and renders, under `--out`; removed before the stage returns. */
export const MOTION_SEAM_SCRATCH = '_seam_motion';
export const MOTION_SEAM_DIR = 'seam_motion';

/** rig-c's seam reading: the file it writes in each set's directory, and its format tag. */
export const SEAM_READING_FILE = 'seam.json';
export const SEAM_READING_SPEC = 'rigc-seam/1';

/** The floor as the console and `check.json` state it. */
export const MOTION_SEAM_FLOOR = "a frame opens when its gap or its ghost holds more cells than its box is long (rig-c's cell, its box's longer side) — thicker than one cell; a crack one cell deep is the half-opacity cut moving by less than a cell, and is not reported";

/** One declared pair: the two slots, and every declaration that names it. */
export interface MotionSeamPair {
  /** `"<a>|<b>"`, the two slots in the order declared first. */
  pair: string;
  a: string;
  b: string;
  declared: string[];
  /** Explicit limb joint labels or a proven body root's bone; never inferred for arbitrary seams. */
  joints?: string[];
  /** Why the pair is not read: a slot `rig.json` does not have. */
  unread?: string;
  /** Issue #686: segment-zero provenance and its immediate named body carrier. */
  root?: { limb: string; bone: string; parent: string };
}

/** Stock setup-only seam rows: banded > 0, not distance or mesh influence, proves alpha overlap. */
export interface MotionRootSetupRow {
  pair: string;
  drawn: number;
  banded: number;
  status: 'read' | 'skip';
}

/** Eligible, readable setup drawings with no overlap band: not a measured root. */
export interface MotionUnmeasuredRoot {
  limb: string;
  bone: string;
  parent: string;
  part: string;
  candidates: string[];
  reason: string;
}

export interface MotionSeamSelection {
  pairs: MotionSeamPair[];
  unmeasuredRoots: MotionUnmeasuredRoot[];
}

/** One pair in one animation, as the floor reads rigc's file. */
export interface MotionSeamRow {
  pair: string;
  animation: string;
  /** Report-only core connectivity, independent of raw counts and verdicts. */
  joint_contact?: JointContactReading;
  /** rigc's: `skip` when no frame has a band to read — nothing measured, not a seam that held. */
  status: 'read' | 'skip';
  /** Frames both slots draw, and of those the frames read (rigc's `drawn`, `banded`). */
  drawn: number;
  banded: number;
  /** The frames over the floor, ascending: the warning's frames. */
  opens: number[];
  /** Beside `opens`: gapOpen plus UNDER-owned ghost on roots; legacy maximum elsewhere. */
  px: number[];
  /** Maximum gated/warned count over the unchanged one-cell floor. */
  max_px: number;
  /** The frames rigc names open whose every opening is one cell thick: under the floor, not reported. */
  under_floor: number[];
  /** New roots only: the worst above-floor hit, retaining rigc's cell and world box. */
  worst?: MotionSeamHit & { kind: 'gap' | 'ghost' | 'gapOpen' | 'underGhost' | 'gapOpen+underGhost' };
  /** Exact stock partitions and the resolved UNDER owner, retained even below the floor. */
  cells?: MotionRootCells[];
  /** Same-render posed evidence on every played non-root WARN. */
  pose_at_worst?: SeamPoseAtWorst;
}

/** Existing pairs warn; new body roots alone can FAIL. Unavailable readings are named SKIP, never measured zero. */
export interface MotionSeamLine {
  status: 'WARN' | 'CLEAR' | 'SKIP' | 'FAIL';
  reason?: string;
  fps: number;
  floor: string;
  pairs: MotionSeamPair[];
  animations: string[];
  /** Existing non-root rows with a frame over the floor: the WARN lines. */
  warnings: number;
  rows: MotionSeamRow[];
  /** Physics-only reference worlds (issue #591); do not participate in warnings or bars. */
  worlds?: MotionSeamWorlds;
  /** Selected body-root pairs and named zero-band roots; existing internal seams remain warnings. */
  roots?: { status: 'PASS' | 'FAIL' | 'SKIP'; mode: 'gap-open+under-ghost'; ghost_owner: 'resolved-draw-order'; pairs: string[]; failed: number; reason?: string; unmeasured?: MotionUnmeasuredRoot[] };
  /** Issue #941: written by `motionSeamRequired` under the requirements file's `seam_over_motion.required: true`. */
  required?: MotionSeamRequired;
}

/** Issue #941: the refusal's code — background on a frame of a declared pair, or a pair or line not measured, under `seam_over_motion.required`. */
export const MOTION_SEAM_REQUIRED_CODE = 'CHECK_SEAM_OVER_MOTION_REQUIRED';

/** The class a declared pair is named by in the required bar: a proven body root, a limb joint below segment 0, or a declaration (`seam` requirement, `motion_seams`). */
export type MotionSeamClass = 'body-root' | 'internal-joint' | 'explicit';

/** Issue #941: one pair in one animation as the background bar read it — every frame of the set, by rigc's `gapOpen`. */
export interface MotionBackgroundRow {
  pair: string;
  animation: string;
  /** Frames in the set: every frame `i / fps`, `i = 0..round(duration * fps)` (frames.json `sampled`, stride 1). */
  frames: number;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  /** rigc's `gapOpen` hits with a cell: background inside the carried setup-overlap band, alpha 0 in the whole skeleton composite. */
  hits: Array<MotionSeamHit & { time: number; cells?: MotionOpenCell[] }>;
}

/** Setup slot names are retained verbatim; classification uses the manifest's witnessed slot mapping. */
export interface MotionOpenCell {
  x: number;
  y: number;
  setupTop: string | null;
  setupUnder: string | null;
  class: 'figure' | 'background' | 'other';
}

export interface MotionOpenFrame extends MotionSeamHit {
  animation: string;
  time: number;
  classes: { figure: number; background: number; other: number };
  cells_index: number;
}

export interface MotionCellFrame extends MotionSeamHit {
  pair: string;
  animation: string;
  time: number;
  cells: MotionOpenCell[];
}

export const MOTION_CELLS_FILE = 'seam-cells.json';
export interface MotionCellSidecar {
  spec: 'rig-parts-seam-cells/1';
  frames: MotionCellFrame[];
}

/** Issue #941: `SEAM_OVER_MOTION`'s `required` block. The bar is 0 background cells on every frame read; it never SKIPs. */
export interface MotionSeamRequired {
  status: 'PASS' | 'FAIL';
  mode: 'gap-open';
  bar_px: 0;
  /** Every declared pair, its class, and the frames read over every animation. */
  pairs: Array<{ pair: string; class: MotionSeamClass; frames: number; background_frames: number; max_px: number; open_frames?: MotionOpenFrame[] }>;
  /** How many refusals the bar added. */
  failed: number;
  cells?: { path: string; sha256: string };
}

/** One raw opening in rigc cells; actual raw frame time is read separately for coverage. */
export interface MotionSeamHit {
  index: number;
  px: number;
  cell: number;
  box: [number, number, number, number];
}

/** Per-frame body-root metric, using only stock partition counts. */
export interface MotionRootCells {
  index: number;
  gap: number;
  gapOpen: number;
  gapCovered: number;
  ghostA: number;
  ghostB: number;
  under: 'a' | 'b' | null;
  underGhost: number;
  overGhost: number;
  counted: number;
  /** Original raw-kind box floor, never the narrowed partition box. */
  floor?: number;
  floor_box?: MotionSeamHit['box'];
}

export interface MotionSeamWorldKind {
  max_px: number;
  worst: MotionSeamHit | null;
}
/** Raw gap and ghost readings, including cells under the warning floor. */
export interface MotionSeamWorldRow {
  pair: string;
  animation: string;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  gap: MotionSeamWorldKind;
  ghost: MotionSeamWorldKind;
}
export interface MotionSeamWorld {
  wind: [number, number];
  gravity: [number, number];
  status: 'REPORTED' | 'SKIP';
  reason?: string;
  /** Complete rigc render directory, relative to check.json; absent when not rendered. */
  dir?: string;
  rows: MotionSeamWorldRow[];
}
export interface MotionSeamWorlds {
  default: MotionSeamWorld;
  still: MotionSeamWorld;
}
