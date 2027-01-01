import type { Point } from './config-model-skeleton.ts';

export interface AutoSpec {
  /** The source mesh: the contour mode's own parameters, px. */
  source: { tolerance: number; margin: number; spacing: number; stray?: number };
  /** What the source must already satisfy (correction 3). */
  sourceBounds: ArtFitBoundsSpec;
  /** What the result must satisfy. */
  targets: { artFit: ArtFitBoundsSpec; maxBoundaryDeviation: number; minAngle?: number };
  protect?: {
    hull?: boolean;
    vertices?: number[];
    edges?: Array<[number, number]>;
    regionBoundaries?: string[];
    weightJump?: number | null;
    influences?: string[];
  };
  influences: { maxInfluences: number; minWeight: number };
  budget: { maxCandidates: number };
  minArtSamples: number;
  regions?: AutoRegionSpec[];
  /**
   * The motion gate's bounds (issue #126, item 3; `src/automotion.ts`). The
   * loader requires it on every auto mesh (`CONFIG_FIELD_PRESENT`): the mode is
   * accepted into a build only when its motion is measured and passes. It is
   * optional in the type only because `buildRig`, which measures geometry
   * alone, does not read it; the rig stage refuses a spec without it by the
   * same code.
   */
  motion?: AutoMotionSpec;
  /**
   * Stage B of rigc#1271 (rig-c 2.25.0–2.27.0), each opt-in and each the
   * author's: absent, the field is not sent to `reduceMesh` and the call is the
   * one it was before the field existed. `boundaryRuns.maxVertices` (a whole
   * number, 2 or more; no default) lets each removal pass replace a run of 2 to
   * that many consecutive source-hull vertices with one chord, as one step held
   * to every declared row; `retriangulate: 'delaunay'` re-triangulates the kept
   * vertices by Delaunay flips once the reduction ends, taken whole only when
   * every declared row still passes; `removalOrder: 'deformation-load'` tries the
   * single removals in ascending predicted load instead of ascending source
   * index. What each promises and does not is rig-c's (docs/MESH_REDUCTION.md
   * §8, the three *Stage B* subsections).
   */
  boundaryRuns?: { maxVertices: number };
  retriangulate?: 'delaunay';
  removalOrder?: 'deformation-load';
  /**
   * The declared stimulus of a part no idle key deforms (issue #196): each
   * link of the named chain rotated by +`degrees` and by −`degrees` about its
   * joint, poses the motion gate measures against beside the idle's
   * (`src/automotion.ts`). A list for a part bound to several chains. Absent:
   * none, and the stage is byte for byte the one it was before the field
   * existed — nothing here derives a motion.
   */
  stimulus?: StimulusSpec | StimulusSpec[];
}

/** `meshes.<part>.auto.stimulus` (issue #196): a chain this mesh's segments name, and the bend, degrees above 0. */
export interface StimulusSpec {
  chain: string;
  degrees: number;
}

/**
 * `meshes.<part>.auto.motion` — what rig-c's `compareMeshesInMotion`
 * holds the reduced mesh to against its unreduced source on the idle:
 * `maxLocalDeformation` in rig px (the rig's world units: its bones carry no
 * scale), required; `maxStretch` / `minStretch` (ratios) gate only when
 * written — absent, the rows are reported and not gated, the contract's own
 * rule; `deformMayFold` lets the part's folds be listed instead of refused,
 * false when absent — the one non-numeric default, echoed in the row.
 * `gradation` (px per px, 0 or more, or null) is the author's G for rig-c's
 * `MQ_ALLOCATION_CONTRAST` (docs/MESH_REDUCTION.md §8, *G — what it derives
 * from*): how fast the mesh may coarsen away from something that needs
 * density — at d px from a need of size h, edges up to h + G · d, the form of
 * a region's `grade`. Nothing a rig declares fixes it (rigc#1291), so it is
 * never derived: left out (or null) it is sent as null, and the row reads
 * `not-measurable` naming it while `MQ_DEFORM_LOAD` is measured.
 */
export interface AutoMotionSpec {
  maxLocalDeformation: number;
  maxStretch?: number;
  minStretch?: number;
  deformMayFold?: boolean;
  gradation?: number | null;
  /**
   * How the acceptance loop (`src/autoreplay.ts`) chooses a replayed step when
   * the full result fails the gate (issue #148). Absent: the bisection, and the
   * stage is byte for byte the one it was before the field existed.
   * `{ policy: 'multi-interval', maxProbes }` probes up to `maxProbes` distinct
   * removal steps (a whole number, 1 or more; the author's, never derived) in
   * a fixed order and keeps the fewest-vertex candidate among those that
   * passed — the best among tested candidates, never the last, the minimal
   * or a complete walk.
   */
  selection?: AutoSelectionSpec;
  /**
   * The skinning residual as a per-step veto (issue #126, rig-c 2.31.0's
   * `targets.skinning`, rigc#1295; `src/autoenvelope.ts`). Absent: nothing is
   * sent and the stage is byte for byte the one it was before the field
   * existed. `{ maxResidual }` (drawing px, 0 or more; the author's, never
   * derived) asks rig-c to refuse every removal, boundary run and post-pass
   * whose `MQ_SKINNING_RESIDUAL` against the original source exceeds it, under
   * the envelope derived from the declared idle. The residual is a pose-free
   * bound, not the motion verdict: the motion comparison still runs and still
   * decides.
   */
  residual?: AutoResidualSpec;
}

/** `meshes.<part>.auto.motion.residual` (issue #126, rigc#1295): the author's bound on the skinning residual, drawing px. */
export interface AutoResidualSpec {
  maxResidual: number;
}

/** `meshes.<part>.auto.motion.selection` (issue #148): the one policy besides the bisection, and its probe budget. */
export interface AutoSelectionSpec {
  policy: 'multi-interval';
  maxProbes: number;
}

/**
 * An art-fit bound set. `maxOvershoot` and `maxUndercut` are a number (px) or
 * `null`, "declared absent": rig-c measures the residual, reports its row
 * `undeclared` and gates nothing on it. Left out, either is refused by name —
 * absence is never read as "not bounded". `minCoverage` is always a number.
 */
export interface ArtFitBoundsSpec {
  minCoverage: number;
  maxOvershoot: number | null;
  maxUndercut: number | null;
}

/**
 * A region of the automatic mode, in one of two forms (issue #155).
 *
 * - **Weight and density** ({@link AutoWeightRegionSpec}): a shape and a
 *   control bone as a contour region has them, the bone's linear weight
 *   `band` (`src/localweights.ts`), and the density rig-c holds the
 *   mesh to (§5 of its contract): every edge meeting the region at most
 *   `maxEdgeLength` px (L0), relaxing as `L0 + grade·d` across `transition` px
 *   outside it, and the region's art sample floor (P9).
 * - **Density only** ({@link AutoDensityRegionSpec}): the same shape and
 *   density with no `bone` and no `band`. It is handed to rig-c exactly as the
 *   first form's density is, and it takes no part in the weights: no vertex's
 *   `g` comes from it, it adds no bone to `protect.influences`, and a source
 *   vertex inside it is weighted as one no region reaches. A vertex rig-c
 *   inserts there carries rig-c's interpolation of its source triangle (§6),
 *   as every inserted vertex does in either form.
 *
 * The two are told apart by `bone`: the loader takes `bone` and `band`
 * together or neither, and refuses either alone by name. Coordinates and
 * `band` are multiples of 1/256 px, as a contour region's.
 */
export type AutoRegionSpec = AutoWeightRegionSpec | AutoDensityRegionSpec;

/** An automatic-mode region that weights its bone and asks for density (the one form before issue #155). */
export type AutoWeightRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; band: number; bone: string; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number }
  | { name: string; shape: 'polygon'; points: Point[]; band: number; bone: string; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number };

/** An automatic-mode region that asks for density and weights nothing (issue #155): no `bone`, no `band`. */
export type AutoDensityRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number }
  | { name: string; shape: 'polygon'; points: Point[]; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number };

/** Whether an automatic-mode region weights a bone: the loader admits `bone` and `band` together or neither (issue #155). */
export function weightsABone(rg: AutoRegionSpec): rg is AutoWeightRegionSpec {
  return 'bone' in rg;
}
