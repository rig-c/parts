import { type InfluenceMeshSpec, type Point, type RibsSpec } from './config.ts';
import { type ExplicitMeshReport } from './explicitmesh.ts';
import { type Problem } from './errors.ts';
import { buildSegmentsLattice, type EntrySegment, type MeshCounts, type MotionAmplitude, segmentDistance as rigcSegmentDistance, type SegmentsLattice, type SegmentsLatticeReport, type Termination } from '@rig-c/core/mesh';
import { type AmplitudeRow } from './autoamplitude.ts';
import { type ResidualRow } from './autoenvelope.ts';
import { type MotionDeformation } from './automotion.ts';
import { type MultiIntervalRow, type ReplayRow } from './autoreplay.ts';
import { type Residual, type StageBOptIns, type StageBResult } from './automesh.ts';
import { type ContourReport, type ContourRib } from './contour.ts';
import { type LocalInfluence } from './localweights.ts';
import { ART_ALPHA } from './mesh.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type PartRecord } from './parts.ts';
import { pad, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { type HeatRow } from './heat.ts';
import { type CoupledTurnBandReport } from './turnband.ts';
import { type FloorForm, type Influence, type MeshInfluences, type Segment } from './weights.ts';
import { PAD, type MeshAttachment } from './rig-model.ts';

/**
 * The weights a contour vertex is written with: a vertex no region reaches is
 * rounded as the lattice rounds ({@link latticeShares}), one a region reaches
 * by {@link roundShares} — and so is every vertex of a mesh that declares the
 * continuous floor (issue #284), whose shares, like a region's ramp, reach
 * below 0.03 and may round to 0.
 */
export function writtenShares(li: LocalInfluence, floor?: FloorForm): Influence[] {
  if (li.region >= 0 || floor === 'continuous') return roundShares(li.influences);
  return latticeShares(li.influences);
}

/**
 * The refusal for a mesh some of whose vertices the cut leaves with no bone (issue #284): the first such vertex, with
 * its capped shares before the floor, and how many more there are.
 *
 * When it can happen, by arithmetic: the capped shares of a vertex are normalised, so over k kept bones they sum to 1
 * and the largest is at least 1/k. The cut keeps a share of at least 0.03 and the continuous floor one above 0.03, so a
 * vertex keeps no bone only if 1/k ≤ 0.03, that is k ≥ 34 (1/33 = 0.0303… keeps its largest under both forms). At the
 * default cap of 4 the largest share is at least 0.25, so a mesh that declares nothing never reaches this; only a
 * declared cap of 34 or more, or `null`, over 34 or more bones whose shares are all at or below the floor does — and a
 * share that is not a number (raw values summing to 0) lands here too rather than in the file. Rare, so refused by
 * name rather than left to a crash in the rounding.
 */
export function nothingKeptProblem(part: string, floor: FloorForm | undefined, first: { vertex: number; at: Point; capped: readonly Influence[] }, more: number): Problem {
  const largest = first.capped.length === 0 ? null : Math.max(...first.capped.map((e) => e.weight));
  const form = floor === 'continuous' ? 'the continuous floor (0.03 subtracted from every share) keeps none at or below 0.03' : 'the cut drops every share below 0.03';
  return {
    code: 'RIG_INFLUENCES_KEPT',
    object: `config.meshes.${part}.influences`,
    detail: `vertex ${first.vertex} at rig (${first.at[0]}, ${first.at[1]})${more > 0 ? ` and ${more} more` : ''} keeps no bone: its ${first.capped.length} capped share(s) have the largest ${largest === null || !Number.isFinite(largest) ? String(largest) : pyRound(largest, 6)}, and ${form}; a largest share above 0.03 is required, which every vertex has when 33 or fewer bones are kept (the largest of k shares is at least 1/k) — declare maxInfluences 33 or less, or name fewer bones in segments`,
  };
}

/**
 * The lattice's rounding: each weight to 5 places, the last entry written as
 * `1 − sum(others)`. Safe because under the cut every kept entry is at least
 * `MIN_WEIGHT`, so the last cannot be taken negative; a mesh that declares the
 * continuous floor is rounded by {@link roundShares} instead (issue #284, as
 * Stage E wrote it: `docs/evidence/weight-cap.md`).
 */
export function latticeShares(list: readonly Influence[]): Influence[] {
  const shares = list.map(({ bone, weight }) => ({ bone, weight: pyRound(weight, 5) }));
  let others = 0;
  for (let k = 0; k < shares.length - 1; k++) others += shares[k].weight;
  shares[shares.length - 1].weight = pyRound(1 - others, 5);
  return shares;
}

/**
 * A region-weighted vertex's weights at 5 places (issue #84): each rounded
 * with `pyRound`; an entry that rounds to 0 is dropped (a bone at weight 0
 * pulls nothing); and the rounding remainder goes to the heaviest entry, the
 * first of equals, written as `1 − sum(others)`, so the vertex sums to exactly
 * 1. The lattice writes the remainder into its LAST entry, which is safe only
 * because `influences()` floors every entry at `MIN_WEIGHT`; a region's ramp
 * reaches the shares below that floor (`src/localweights.ts`), and a share
 * near 0 must not absorb a remainder that could take it negative. A vertex no
 * region reaches is rounded exactly as the lattice rounds, not by this.
 */
export function roundShares(list: readonly Influence[]): Influence[] {
  const kept = list.map((e) => ({ bone: e.bone, weight: pyRound(e.weight, 5) })).filter((e) => e.weight > 0);
  let heavy = 0;
  for (let k = 1; k < kept.length; k++) if (kept[k].weight > kept[heavy].weight) heavy = k;
  let others = 0;
  for (let k = 0; k < kept.length; k++) if (k !== heavy) others += kept[k].weight;
  kept[heavy].weight = pyRound(1 - others, 5);
  return kept;
}

/**
 * Issue #392: on a lattice mesh whose segments include sibling branch chains
 * forked from the same chain link with `r >= grid` (`split.hold_tip: true`),
 * the distance rule still concentrates weights along the fork row where the
 * trunk splits into branches and across adjacent trees' ruffled hem steps.
 * Four Laplacian passes (`FORK_SMOOTH_PASSES`, self share 0.5, floor 0.005, cap
 * 8 influences) diffuse each vertex's shares across its triangle neighbours
 * before rounding with {@link roundShares}. Every share is diffused alike —
 * trunk, branch and fixed bones — none is held in place.
 *
 * Issue #615: an influence mesh that declares `influence.hold_tip: true` is
 * smoothed by the same passes with `cap` its declared `influence.max`, so a
 * vertex never binds more bones than the config states; the lattice's call
 * passes no cap and keeps `FORK_SMOOTH_MAX_INFLUENCES`, byte for byte.
 */
export const FORK_SMOOTH_PASSES = 4;
export const FORK_SMOOTH_SELF = 0.5;
export const FORK_SMOOTH_FLOOR = 0.005;
export const FORK_SMOOTH_MAX_INFLUENCES = 8;

export function smoothForkShares(raw: ReadonlyArray<readonly Influence[]>, triangles: readonly number[], cap: number = FORK_SMOOTH_MAX_INFLUENCES): Influence[][] {
  const adj: number[][] = raw.map(() => []);
  const addEdge = (u: number, v: number): void => {
    if (!adj[u].includes(v)) adj[u].push(v);
    if (!adj[v].includes(u)) adj[v].push(u);
  };
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const a = triangles[i];
    const b = triangles[i + 1];
    const c = triangles[i + 2];
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }
  let cur: Influence[][] = raw.map((s) => [...s]);
  for (let p = 0; p < FORK_SMOOTH_PASSES; p++) {
    cur = cur.map((own, vi) => {
      const nb = adj[vi];
      if (nb.length === 0) return own;
      const m = new Map<string, number>();
      for (const { bone, weight } of own) m.set(bone, weight * FORK_SMOOTH_SELF);
      const nbShare = (1 - FORK_SMOOTH_SELF) / nb.length;
      for (const u of nb) {
        for (const { bone, weight } of cur[u]) m.set(bone, (m.get(bone) ?? 0) + weight * nbShare);
      }
      const kept = [...m.entries()]
        .filter(([, w]) => w >= FORK_SMOOTH_FLOOR)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, cap);
      const sum = kept.reduce((s, [, w]) => s + w, 0);
      return roundShares(kept.map(([bone, w]) => ({ bone, weight: w / sum })));
    });
  }
  return cur;
}
/**
 * The bones a mesh attachment binds: the sorted set of bone names its weights name (issue #536). Every
 * `mesh_report.json` row's `bones` is this reading of the attachment the written `rig.json` holds — after the turn's
 * twins and the stops' drawn links have taken their bones' places — so the row names what the emitted model binds in
 * every mode; `remesh --delta`'s row (`deltaRow`, `src/remesh.ts`) takes the same function.
 */
export function meshBoundBones(att: Pick<MeshAttachment, 'weights'>): string[] {
  const bones = new Set<string>();
  att.weights?.forEach((weights) => {
    weights.forEach((entry) => bones.add(entry.bone));
  });
  return [...bones].sort();
}

/** One row of `mesh_report.json`: a lattice mesh's row is as it always was; a contour mesh's says so. */
export type MeshReport = (LatticeMeshReport | ContourMeshReport | AutoMeshReport | InfluenceMeshReport | ExplicitMeshReport) & {
  coupled_turn_bands?: CoupledTurnBandReport[];
};

/**
 * An influence mesh's row (issue #378): the lattice's counts and coverage as every row has them, the block as declared,
 * rig-c's lattice report, and the reach — the farthest vertex's distance to its nearest link and where, the vertices
 * the cap dropped a link from (`capped`, more links in reach than `max`) and the most links in reach at one vertex
 * (`widest`, the `max` that would drop none): the two figures rig-c's own `reach` line prints for its generator.
 */
export interface InfluenceMeshReport {
  part: string;
  vertices: number;
  triangles: number;
  hull: number;
  bones: string[];
  max_influences: number;
  mean_influences: number;
  art_coverage: number;
  mode: 'influence';
  influence: InfluenceMeshSpec['influence'];
  reach: { farthest: number; at: [number, number]; nearest: string; capped: number; widest: number };
  lattice: SegmentsLatticeReport;
}

/**
 * The alpha a pixel must reach to hold a cell of an influence mesh's lattice: this package's art, alpha above
 * {@link ART_ALPHA} (`src/mesh.ts`), which the lattice's own cells and every coverage figure read — so the two
 * modes' coverage is measured over the same art (issue #378, bar 1).
 */
export const INFLUENCE_THRESHOLD = ART_ALPHA + 1;

/** The farthest lattice vertex from its nearest link, part px (issue #378, bar 4): `segmentDistance`, rig-c's. */
export function influenceReach(points: ReadonlyArray<readonly [number, number]>, segs: readonly EntrySegment[], names: readonly string[]): { distance: number; vertex: number; at: [number, number]; bone: string } {
  let best = { distance: -1, vertex: -1, at: [0, 0] as [number, number], bone: '' };
  points.forEach(([x, y], vi) => {
    let d = Infinity;
    let bone = 0;
    for (const s of segs) {
      const e = rigcSegmentDistance([x, y], s.a, s.b);
      if (e < d) {
        d = e;
        bone = s.bone;
      }
    }
    if (d > best.distance) best = { distance: d, vertex: vi, at: [x, y], bone: names[bone] };
  });
  return best;
}

/** Hold the complete triangle wherever its interior crosses the cloth root row. */
export function fixedTriangleRow(
  row: number,
  oy: number,
  vertices: ReadonlyArray<readonly [number, number]>,
  triangles: readonly number[],
): number {
  let held = row;
  for (let i = 0; i < triangles.length; i += 3) {
    const a = vertices[triangles[i]][1] + oy;
    const b = vertices[triangles[i + 1]][1] + oy;
    const c = vertices[triangles[i + 2]][1] + oy;
    if (Math.min(a, b, c) < row) held = Math.max(held, a, b, c);
  }
  return held;
}

export function rasterAlpha(img: Raster): Uint8Array {
  const alpha = new Uint8Array(img.width * img.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
  return alpha;
}

export function influenceLattice(img: Raster, alpha: Uint8Array, cell: number): SegmentsLattice {
  return buildSegmentsLattice({ mask: { width: img.width, height: img.height, alpha }, threshold: INFLUENCE_THRESHOLD, cell });
}
/**
 * Issue #518: the figure {@link influenceReach} holds an influence mesh's radius above, measured as the rig stage
 * measures it — rig-c's segments lattice at `cell` over the part padded by {@link PAD} (alpha above
 * {@link INFLUENCE_THRESHOLD}), and each vertex's distance to its nearest of `segs` (rig px, as the bones place them)
 * — for `propose` to draft a radius from before any rig is built. Null when rig-c's lattice refuses the part, which
 * the rig stage then names (`RIG_INFLUENCE_LATTICE`).
 */
export function influenceFarthest(img: Raster, x: number, y: number, segs: readonly Segment[], cell: number): number | null {
  const padded = pad(img, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
  let lattice: SegmentsLattice;
  try {
    lattice = influenceLattice(padded, rasterAlpha(padded), cell);
  } catch {
    return null;
  }
  const ox = x - PAD;
  const oy = y - PAD;
  const names = [...new Set(segs.map((s) => s.bone))];
  const local: EntrySegment[] = segs.map((s) => ({ bone: names.indexOf(s.bone), entry: 0, a: [s.a[0] - ox, s.a[1] - oy], b: [s.b[0] - ox, s.b[1] - oy] }));
  return influenceReach(lattice.points, local, names).distance;
}

/**
 * Whether a declared radius reaches a vertex `distance` px from its nearest link: a link pulls only when it is NEARER
 * than radius (rig-c's `d < radius`; the pull is 0 at d = radius), so a radius equal to the distance does not.
 */
export function influenceReachHolds(radius: number, distance: number): boolean {
  return radius > distance;
}

/** `RIG_INFLUENCE_REACH`: the radius does not exceed the farthest vertex's distance to its nearest link. */
export function influenceReachProblem(part: string, radius: number, reach: { distance: number; vertex: number; at: [number, number]; bone: string }, ox: number, oy: number): Problem {
  return {
    code: 'RIG_INFLUENCE_REACH',
    object: `config.meshes.${part}.influence.radius`,
    detail: `is ${radius}; vertex ${reach.vertex} of the part's lattice, at (${pyRound(reach.at[0] + ox, 4)}, ${pyRound(reach.at[1] + oy, 4)}) in rig px, is ${pyRound(reach.distance, 4)} px from its nearest link ("${reach.bone}"), and a link pulls a vertex only when it is nearer than radius — a radius above ${pyRound(reach.distance, 4)} is required, or a segment nearer that part of the art`,
  };
}

export interface LatticeMeshReport {
  part: string;
  vertices: number;
  triangles: number;
  hull: number;
  bones: string[];
  max_influences: number;
  mean_influences: number;
  art_coverage: number;
  grid: number;
  /** The distance rule's exponent the mesh declared (issue #161); absent when it declared none and ran at 2. */
  exponent?: number;
  /** The cap and floor form the mesh declared, as declared (issue #284); absent when it declared none and ran at 4 and the cut. */
  influences?: MeshInfluences;
  /** The `stray` the mesh declared (issue #303); absent when it declared none. */
  stray?: number;
  /** Only beside a declared `stray` (issue #303): the islands it left out of the lattice, their art px, and the part's art px. */
  stray_cleared?: StrayCleared;
  /** Only under `rule: "heat"` (issue #161): the rule and the solve it ran. Absent otherwise, so a distance mesh writes the row it always wrote. */
  heat?: HeatRow;
}

/**
 * A contour mesh's row (issue #84): the lattice row's figures, then the mode,
 * the parameters it ran at, `src/contour.ts`'s report whole, and per region
 * the vertices its bone reaches (g > 0) and holds alone (g = 1).
 * `art_coverage` is over ALL the part's art, stray islands left out included,
 * so a mesh that leaves pixels undrawn does not read 1.
 */
export interface ContourMeshReport {
  part: string;
  vertices: number;
  triangles: number;
  hull: number;
  bones: string[];
  max_influences: number;
  mean_influences: number;
  art_coverage: number;
  mode: 'contour';
  /** The distance rule's exponent the mesh declared (issue #161); absent when it declared none and ran at 2. */
  exponent?: number;
  /** As the lattice row's (issue #284). */
  influences?: MeshInfluences;
  /** Only when the mesh declared ribs (issue #188): what it declared and what was placed. Absent otherwise, so a mesh without ribs writes the row it always wrote. */
  ribs?: RibsRow;
  /** `maxEdge` only when the mesh declared it (issue #265), so a mesh without it writes the row it always wrote. */
  params: { tolerance: number; margin: number; spacing: number; maxEdge?: number; budget: number | null; stray: number | null; bridges?: true };
  contour: ContourReport;
  regions: Array<{ name: string; bone: string; reached: number; whole: number }>;
  /** Only under `rule: "heat"` (issue #161), as the lattice row's. */
  heat?: HeatRow;
}

/**
 * A mesh's ribs as its row echoes them (issue #188): the stations each chain declared, the ribs placed (one per link
 * joint and station, chain by chain) and the vertices they hold, ends included. Each rib's own vertex list is in the
 * contour report's `ribs` (the source's, in the automatic mode).
 */
export interface RibsRow {
  chains: RibsSpec;
  count: number;
  vertices: number;
}

/** The row's echo of a mesh's ribs (issue #188). */
export function ribsRow(spec: RibsSpec, placed: readonly ContourRib[]): RibsRow {
  return { chains: spec, count: placed.length, vertices: placed.reduce((n, r) => n + r.vertices.length, 0) };
}

/** What a declared `source.stray` cleared from an automatic part's art (issue #172): islands, their pixels, and the art they were part of. */
export interface StrayCleared {
  islands: number;
  pixels: number;
  art_pixels: number;
}

/**
 * An automatic mesh's row (issue #126, item 2): the lattice row's figures,
 * then the mode; `settings`, every number the call saw (the effective
 * settings, as rig-c echoes them, are also in the document); the source
 * — the contour mesh's own report and rig-c's counts of it — and the
 * result's counts; every residual, the worst one and the worst region; the
 * termination; what the weights lost to the 5-place rounding; per region the
 * source vertices its bone reaches and holds alone and the result vertices
 * bound to it; `deformation` (below); and the whole
 * `mesh-quality-report/1` document rig-c wrote — inside the row rather
 * than beside it, so the rig stage stays pure and one file holds every part's
 * evidence, as it does for the other modes. `art_coverage` is over alpha above
 * 8, the other modes' reading, of the art every reader of the mesh takes (under
 * a declared `source.stray`, the islands the trace left out are not in it —
 * `stray_cleared`); the threshold-1 coverage is a residual.
 */
export interface AutoMeshReport {
  part: string;
  vertices: number;
  triangles: number;
  hull: number;
  bones: string[];
  max_influences: number;
  mean_influences: number;
  art_coverage: number;
  mode: 'auto';
  /** The distance rule's exponent the mesh declared (issue #161); absent when it declared none and ran at 2. */
  exponent?: number;
  /** Only when the mesh declared ribs (issue #188), as the contour row's; `vertices` counts the source's, which the reduction keeps. */
  ribs?: RibsRow;
  settings: {
    threshold: number;
    source: { tolerance: number; margin: number; spacing: number; stray: number | null };
    sourceBounds: { minCoverage: number; maxOvershoot: number | null; maxUndercut: number | null };
    targets: { artFit: { minCoverage: number; maxOvershoot: number | null; maxUndercut: number | null }; maxBoundaryDeviation: number; minAngle: number | null };
    protect: { hull: boolean; vertices: number[]; edges: Array<[number, number]>; regionBoundaries: string[]; weightJump: number | null; influences: string[] };
    influences: { maxInfluences: number; minWeight: number };
    budget: { maxCandidates: number };
    minArtSamples: number;
    /** A density-only region (issue #155) echoes `bone` and `band` as null: it declares neither. */
    regions: Array<{ name: string; bone: string | null; band: number | null; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number; approximation: { from: string; policy: string; maxError: number } | null }>;
    preset: null;
    /** The amplitude rig-c read and echoed (`effective.motionAmplitude`), after the opt-ins; absent when none was sent. */
    motionAmplitude?: MotionAmplitude;
  } & StageBOptIns;
  source: { contour: ContourReport; counts: MeshCounts | null };
  /**
   * Only on a part whose author declared `source.stray` (issue #172): the islands the trace left out and their pixels,
   * cleared from the art every reader of the mesh takes (the reduction, its source bounds, `art_coverage`, the motion
   * gate), against `art_pixels` — the part's art at alpha 1 and above with those islands counted in. Zero islands
   * when the declaration left nothing out. Absent without the declaration, so such a part writes the row it always wrote.
   */
  stray_cleared?: StrayCleared;
  /** The counts; with a Stage B opt-in set, `boundary_runs` and `retriangulation` after them (`stageBResult`), each only when its opt-in is. */
  result: { counts: MeshCounts; removedVertices: number; insertedVertices: number } & StageBResult;
  residuals: Residual[];
  worst_residual: (Residual & { used: number }) | null;
  worst_region: string | null;
  /**
   * The motion amplitude rig-c's `MQ_ALLOCATION_CONTRAST` and `MQ_DEFORM_LOAD`
   * read (issue #126 Q2; `src/autoamplitude.ts`): `sent` when every track term
   * was derived from the idle and the amplitude — with the author's
   * `motion.gradation`, or null — handed to `reduceMesh` and to the motion
   * gate's comparison, and otherwise each term that stopped it, by path — so a
   * reader of the two rows' `not-measurable` learns which number is missing.
   */
  motion_amplitude: AmplitudeRow;
  /**
   * Only on a part whose author declared `auto.stimulus` (issue #196): each declared bend as the motion gate walked it —
   * the chain, the degrees, the links turned and the two animations (+ and −) its comparison builds carry. Absent
   * otherwise, so a part without the field writes the row it always wrote.
   */
  stimulus?: Array<{ chain: string; degrees: number; links: string[]; animations: [string, string] }>;
  /**
   * Only on a part whose author set `motion.residual` (issue #126, rig-c 2.31.0, rigc#1295; `src/autoenvelope.ts`):
   * the envelope sent and the written mesh's `MQ_SKINNING_RESIDUAL` against its bound, or every stop that left the
   * residual not measurable — the veto then not applied. A pose-free bound, not the motion verdict. Absent otherwise,
   * so a part without the field writes the row it always wrote.
   */
  skinning_residual?: ResidualRow;
  termination: Termination;
  weights: { sharesDroppedOnGrid: number; sharesPruned: number; droppedAtFivePlaces: number };
  /** A density-only region (issue #155): `bone` null, and 0 vertices reached, whole and bound — it weights nothing. */
  regions: Array<{ name: string; bone: string | null; reached: number; whole: number; bound_in_result: number }>;
  /**
   * Only on a part whose full reduction the motion gate refused and whose
   * acceptance loop wrote a replayed step instead (`src/autoreplay.ts`): the
   * search — N, I, the step chosen, the replays and the candidates they tried,
   * every probe, and the chosen step's selection and held-out readings. The
   * row's other fields are then that step's (its `termination` is
   * `replayed-to-accepted-step`). Absent on every other row, so a part the
   * gate accepted outright writes the row it always wrote. With the author's
   * `motion.selection` (issue #148) it is the multi-interval search's row,
   * which says `policy` and carries the tested set, the passing and untested
   * intervals, the chosen counts, the termination and the roles.
   */
  replay?: ReplayRow | MultiIntervalRow;
  /**
   * {@link DEFORMATION_UNMEASURED} as `buildRig` writes the row — it measures
   * geometry alone; the rig stage replaces it with the motion gate's rows
   * (`src/automotion.ts`) before anything is written, and adds
   * `motion_report`, rig-c's whole `compare` document, after
   * `quality_report`. A written row never says unmeasured: a part whose motion
   * was not measured and passed is refused.
   */
  deformation: string | MotionDeformation;
  /** Only under `rule: "heat"` (issue #161): the rule and the solve the source's weights came from. */
  heat?: HeatRow;
  quality_report: unknown;
  motion_report?: unknown;
}
/** Pixels with alpha above 0 in rows [y0, y1) of `img`. */
export function alphaCount(img: Raster, y0: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
  return n;
}

/** Pixels with alpha strictly above `OPAQUE_ALPHA_ABOVE` (8) in `img`, the count `parts.json` records as `opaque_px`. */
export function opaqueCount(img: Raster): number {
  let n = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > OPAQUE_ALPHA_ABOVE) n++;
  return n;
}
/** Issue #399: source-axis shares, used by base and alternate band attachments alike. */
export function limbBandShares(p: PartRecord, point: Point): Influence[] | null {
  const h = p.limb?.band;
  if (h === undefined) return null;
  const axial = (point[0] - h.at[0]) * h.axis[0] + (point[1] - h.at[1]) * h.axis[1];
  const lower = Math.max(0, Math.min(1, axial / h.width + 0.5));
  return [{ bone: h.upper, weight: 1 - lower }, { bone: (p.limb as NonNullable<typeof p.limb>).bone, weight: lower }].filter((q) => q.weight > 0);
}
