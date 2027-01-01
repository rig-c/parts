import type { MeshInfluences } from './weights.ts';
import type { AutoSpec } from './config-model-auto.ts';
import type { ContourSpec } from './config-model-contour.ts';
import type { ExplicitMeshSpec } from './config-model-explicit.ts';
import type { Segment } from './config-model-skeleton.ts';

/**
 * One mesh: exactly one of three modes (issue #84, issue #126). `r` and
 * `segments` mean the same in all three. Which mode is the author's choice on
 * every entry; nothing picks one, and `propose` still writes `grid`.
 *
 * - `grid`: the lattice (`src/mesh.ts`), as it has always been — every byte it
 *   writes is unchanged by the second mode existing.
 * - `contour`: the part's alpha outline through rig-c's tracer, with
 *   interior vertices placed where they are declared (`src/contour.ts`), and
 *   local deformation regions weighted to their own bones
 *   (`src/localweights.ts`).
 * - `auto`: the contour mesh at alpha 1 and above as the source, reduced and
 *   locally refined by rig-c's `reduceMesh` under the author's declared
 *   bounds (`src/automesh.ts`).
 */
export type MeshSpec = (LatticeMeshSpec | ContourMeshSpec | AutoMeshSpec | InfluenceMeshSpec | ExplicitMeshSpec) & { gather?: false; fixed_above?: FixedAbove };

/** Candidate bones for vertices at or above the cloth root, in rig pixels. */
export interface FixedAbove {
  row: number;
  bones: string[];
}

/**
 * One mesh in the influence mode (issue #378): rig-c's `segments` lattice over the part at `cell` px, every vertex
 * pulled by every chain link within `radius` px of it, falling to zero there (`shape`), the strongest `max` kept —
 * `buildSegmentsLattice` and `influenceShares` from `@rig-c/core/mesh`, promised for this call (rig-c/core#1450), so the
 * rule is core's and the mesh is written with explicit weights like every other mode (`src/rig.ts`). `segments`
 * names the links as in every mode; each entry is one of rig-c's `bones` entries, which `across: false` keeps apart.
 * `hold_tip: true` (issue #615, optional, written by `propose --cloth` from the recipe's `split.hold_tip`) smooths the
 * pulled shares by the lattice's held-fork passes, capped at `max`; absent, the shares are rig-c's as pulled.
 */
export interface InfluenceMeshSpec {
  influence: { cell: number; radius: number; across: boolean; max: number; shape: 'linear' | 'smooth'; hold_tip?: true };
  segments: Segment[];
}

/**
 * `meshes.<part>.rule` (issue #161): how a mesh's vertices are weighted. `"distance"` is `influences()`
 * (`src/weights.ts`), and what an absent field means; `"heat"` is bone heat over the part's silhouette
 * (`src/heat.ts`), in every mode. Nothing else is a rule.
 */
export type WeightRule = 'distance' | 'heat';

export const WEIGHT_RULES: readonly WeightRule[] = ['distance', 'heat'];

export interface LatticeMeshSpec {
  grid: number;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** The cap and the floor's form (issue #284); absent is 4 and the cut at 0.03, the rule as it always was. */
  influences?: MeshInfluences;
  /**
   * The largest island, in art pixels, that may be left out of the lattice (issue #303) — the contour mode's
   * `contour.stray`, with the same meaning (`latticeStray`, `src/mesh.ts`); absent leaves none out.
   */
  stray?: number;
}

export interface ContourMeshSpec {
  contour: ContourSpec;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** As the lattice's (issue #284). */
  influences?: MeshInfluences;
  /** Rows of vertices across the part along the chains named here (issue #188); absent places none. */
  ribs?: RibsSpec;
}

/**
 * `meshes.<part>.ribs` (issue #188): per chain the mesh's `segments` name, how
 * many ribs each link carries between its origin and its end (`stations`, a
 * whole number, 0 or more; required — a rib at each joint is always placed).
 * The contour and automatic modes only; a lattice's vertices are its grid's
 * corners, and a lattice mesh that declares ribs is refused.
 */
export type RibsSpec = Record<string, { stations: number }>;

/**
 * One mesh in the automatic mode (issue #126, item 2): the contour mesh over
 * the part at alpha 1 and above is the source, and rig-c's `reduceMesh`
 * (`@rig-c/core/mesh`, 2.28.x) refines it inside the declared regions and
 * removes what the declared bounds allow (`src/automesh.ts`); the result is
 * kept only when its motion passes `motion` (`src/automotion.ts`). Every quality
 * input is a number the author wrote, named as rig-c's contract
 * (docs/MESH_REDUCTION.md) names it; none has a default inside this package
 * but the two the agreement fixed for parts's policy — `protect.hull` is false
 * when absent (P20) — and the lists of `protect`, which are empty when absent,
 * as an absent `regions` is "none" everywhere in this config.
 */
export interface AutoMeshSpec {
  auto: AutoSpec;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** As the contour mode's (issue #188): rows across the source along the chains named, kept by the reduction; absent places none. */
  ribs?: RibsSpec;
}
