import { Check } from './config-check.ts';
import { refuseIfAny } from './errors.ts';
import { edgeLength } from './length.ts';
import type { Point } from './config-model-skeleton.ts';

/**
 * `meshes.<part>.contour`. Lengths and positions are RIG pixels, like every
 * other length in the config; the rig stage carries a position into the part
 * image by a translation only (the part's box less the pad), so a length means
 * the same number of pixels in both. Art is `ART_ALPHA`, the lattice's and
 * `check`'s; it is not a field.
 */
export interface ContourSpec {
  /** rig-c's Douglas–Peucker tolerance on the traced outline, px, 0 or more. */
  tolerance: number;
  /** rig-c's outward offset of the simplified outline, px, 0 or more. */
  margin: number;
  /** The background interior spacing, px, above 0. */
  spacing: number;
  /** The longest outline edge, px (issue #265): a longer simplified edge is cut into equal pieces; absent cuts nothing. */
  maxEdge?: number;
  /** The most vertices the mesh may have; absent is no budget. */
  budget?: number;
  /** The largest island, in art pixels, that may be left out of the mesh; absent leaves none out. */
  stray?: number;
  /**
   * Issue #326: `true` meshes every island past those `stray` leaves out and joins them into one outline by bridges
   * (`src/contour.ts`); absent, a second island refuses as it always has. There is no `false`.
   */
  bridges?: true;
  /** Local deformation regions; absent is none. */
  regions?: ContourRegionSpec[];
  /**
   * Issue #475: derives the `bust_r` and `bust_l` circle regions from three required landmarks (`apex_r`, `apex_l`,
   * `cleavage`) and two constants (`alpha`, `clearance`). Mutually exclusive with hand-written `bust_r` or `bust_l`
   * in `regions`.
   */
  bust?: ContourBustSpec;
}

/** Default solid-core ratio `α = r / (r + band)` fitted across the five calibrated example characters (issue #475). */
export const DEFAULT_BUST_ALPHA = 0.22;
/** Default cleavage clearance `ε` (rig px) fitted across the five calibrated example characters (issue #475). */
export const DEFAULT_BUST_CLEARANCE = 3.8;
/** Default interior refinement spacing (rig px) for derived `bust_r` and `bust_l` regions (issue #475). */
export const DEFAULT_BUST_SPACING = 14;
/** Default control bone names for derived `bust_r` and `bust_l` regions (issue #475). */
export const DEFAULT_BUST_BONE_R = 'boob_r';
export const DEFAULT_BUST_BONE_L = 'boob_l';

/**
 * Landmark shorthand for the `bust_r` and `bust_l` contour regions (issue #475):
 * `R_s = round(|apex_s - cleavage| - clearance)`, `r_s = round(alpha * R_s)`, `band_s = R_s - r_s`.
 */
export interface ContourBustSpec {
  apex_r: Point;
  apex_l: Point;
  cleavage: Point;
  /** Core-to-outer radius ratio `r / (r + band)` in `(0, 1)`; absent is {@link DEFAULT_BUST_ALPHA} (`0.22`). */
  alpha?: number;
  /** Cleavage clearance `ε` in rig px (`> 0`, with `R_r + R_l < D`); absent is {@link DEFAULT_BUST_CLEARANCE} (`3.8`). */
  clearance?: number;
  /** Control bone for `bust_r`; absent is {@link DEFAULT_BUST_BONE_R} (`"boob_r"`). */
  bone_r?: string;
  /** Control bone for `bust_l`; absent is {@link DEFAULT_BUST_BONE_L} (`"boob_l"`). */
  bone_l?: string;
  /** Region refinement spacing in rig px (`> 0`); absent is {@link DEFAULT_BUST_SPACING} (`14`). */
  spacing?: number;
}

/**
 * Derive the `[bust_r, bust_l]` circle contour regions from {@link ContourBustSpec} (issue #475).
 * Read by both `propose` and `rig` through {@link contourRegionsOf}.
 */
export function deriveBustRegions(bust: ContourBustSpec): [ContourRegionSpec, ContourRegionSpec] {
  const alpha = bust.alpha ?? DEFAULT_BUST_ALPHA;
  const clearance = bust.clearance ?? DEFAULT_BUST_CLEARANCE;
  const spacing = bust.spacing ?? DEFAULT_BUST_SPACING;
  const boneR = bust.bone_r ?? DEFAULT_BUST_BONE_R;
  const boneL = bust.bone_l ?? DEFAULT_BUST_BONE_L;
  // The config reader owns clearance and overlap policy. The projection also
  // supports callers measuring finite inputs at zero clearance.
  const c = new Check();
  const at = 'config.meshes.<part>.contour.bust';
  for (const key of ['apex_r', 'apex_l', 'cleavage'] as const) {
    if (!Object.hasOwn(bust, key)) c.fail('CONFIG_FIELD_PRESENT', `${at}.${key}`, 'is absent and required');
    else c.point(`${at}.${key}`, bust[key]);
  }
  c.number(`${at}.alpha`, alpha);
  c.number(`${at}.clearance`, clearance);
  c.number(`${at}.spacing`, spacing);
  refuseIfAny(c.problems);
  const [rx, ry] = bust.apex_r;
  const [lx, ly] = bust.apex_l;
  const [kx, ky] = bust.cleavage;
  const dR = edgeLength(kx - rx, ky - ry);
  const dL = edgeLength(kx - lx, ky - ly);
  const RR = Math.round(dR - clearance);
  const RL = Math.round(dL - clearance);
  const rR = Math.round(alpha * RR);
  const rL = Math.round(alpha * RL);
  if (![RR, RL, rR, rL, RR - rR, RL - rL].every(Number.isFinite)) {
    c.fail('CONFIG_BUST_CLEARANCE', `${at}.clearance`,
      `is ${clearance} with rounded outer radii ${RR}, ${RL} and core radii ${rR}, ${rL}; landmarks, clearance and alpha must yield finite radii and bands`);
    refuseIfAny(c.problems);
  }
  return [
    { name: 'bust_r', shape: 'circle', cx: rx, cy: ry, r: rR, spacing, band: RR - rR, bone: boneR },
    { name: 'bust_l', shape: 'circle', cx: lx, cy: ly, r: rL, spacing, band: RL - rL, bone: boneL },
  ];
}

/**
 * Every contour region on `spec`: its hand-given `regions` (in declared order) followed by `deriveBustRegions(spec.bust)`
 * when `spec.bust` is declared (issue #475). When `spec.bust` is absent, returns `spec.regions ?? []`.
 */
export function contourRegionsOf(spec: ContourSpec): ContourRegionSpec[] {
  if (spec.bust === undefined) return spec.regions ?? [];
  return [...(spec.regions ?? []), ...deriveBustRegions(spec.bust)];
}

/**
 * A local deformation region: a shape in rig px, a control bone, the spacing
 * the mesh is refined at inside it and its band, and the band the bone's
 * weight falls across. `falloff: 'linear'` keeps the nominal linear share
 * throughout the band. By default contour weighting eases its outer half.
 * Every coordinate and length is a multiple of 1/256 px: the nominal share's
 * 0 and 1 are decided exactly on that grid.
 */
export type ContourRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; spacing: number; band: number; bone: string; cover?: string; falloff?: 'linear' }
  | { name: string; shape: 'polygon'; points: Point[]; spacing: number; band: number; bone: string; cover?: string; falloff?: 'linear' };
