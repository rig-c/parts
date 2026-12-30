/**
 * The turn control (issue #251): one bone nothing keys, and each part carried
 * sideways a fraction of that bone's offset, the fraction ordered by the part's
 * See-through depth — nearest furthest, the pivot depth staying put.
 *
 * 🧭 **The law is a turn's, not a chosen curve.** A figure turned by a small
 * angle θ about a vertical axis standing at depth `pivot`, seen without
 * perspective, moves each point sideways by `sin θ · (pivot − depth)` in depth
 * units: linear in depth, zero at the pivot, opposite signs on either side of
 * it. The depth unit's size in pixels is nothing See-through states, so the
 * dial is normalised by the nearest part instead:
 *
 *     fraction(part) = (pivot − depth(part)) / (pivot − depth(nearest))
 *
 * The nearest part (the smallest `depth_median`, larger being further back)
 * travels exactly the control's offset, the pivot depth 0, a part behind the
 * pivot the other way. The dial's unit is therefore the nearest part's travel
 * in rig px, and how far a consumer turns it is the consumer's.
 *
 * ⚖️ **The pivot `propose` drafts** ({@link turnPivot}) is the mean of the
 * carried parts' depths weighted by their `opaque_px`: the one depth at which
 * `Σ opaque_px · fraction = 0`, so the painted pixels' centroid does not slide
 * under the dial — the figure turns about its own middle rather than drifting
 * with it. It is a config field (`turn.pivot`), so a person corrects it there;
 * the rig stage recomputes every fraction from it.
 *
 * Depths are See-through's per-layer `depth_median` only. Issue #250 measured
 * that the depth maps do not carry relief inside a layer, so a part moves as
 * one piece. Pure: no file, no clock.
 */
import { type BoundaryDepths } from './boundarydepth.ts';
import { pyRound } from './round.ts';

/**
 * The layers that ride on the face (issue #271): See-through makes no depth
 * of their own for them, so `propose` does not read theirs. The eye group —
 * eyewhite, irides, eyelash, eyebrow — is cut from one depth map predicted for
 * the combined eyes layer (`compose_list` in See-through's
 * `common/utils/inference_utils.py`, commit df019de), which is why
 * `eyewhite-r` and `eyewhite-l` read the same median in every run measured
 * for #251; nose and mouth are clamped by See-through to the face's median
 * minus {@link TURN_RIDER_OFFSET} when they read behind it (the same file,
 * lines 528-531). Their own medians disagreed across the two runs by up to
 * 0.474 (demo `eyebrow-r`, #251's table), and the disagreement swapped their
 * order against the face. Matched on the layer's base tag, either side.
 */
export const TURN_RIDER_TAGS: readonly string[] = ['eyewhite', 'irides', 'eyelash', 'eyebrow', 'nose', 'mouth'];

/** The tag of the part the riders take their depth from. */
export const TURN_CARRIER_TAG = 'face';

/** See-through's own offset between a clamped face feature and the face (`face − 0.001`, the file named at {@link TURN_RIDER_TAGS}). */
export const TURN_RIDER_OFFSET = 0.001;

/**
 * A rider's depth: its carrier's, {@link TURN_RIDER_OFFSET} nearer when the
 * rider is drawn after the carrier (above it) and as much further when it is
 * drawn before (under it), so the draw order the depths imply is the one
 * parts.json holds.
 */
export function turnRiderDepth(carrier: number, above: boolean): number {
  return above ? carrier - TURN_RIDER_OFFSET : carrier + TURN_RIDER_OFFSET;
}

/**
 * The share of the span (`pivot − nearest`) past which a rider by bone's
 * fraction (issue #535: a part whose every ownable bone another carried part
 * hosts, `turnRidersByBone` in `src/config.ts`) is refused for differing from
 * its host's (`CONFIG_TURN_RIDER_DEPTH`, the rig stage). #535's judgment line,
 * set before it was measured: the same bar as `propose`'s `TURN_RUN_APART`.
 */
export const TURN_RIDER_APART = 0.1;

/** The control bone the rig stage adds under `root` when the config has `turn`: nothing keys it, and its local x is the dial. */
export const TURN_BONE = 'turn';

/** The places a pivot and a fraction are written to. */
export const TURN_PLACES = 6;

/**
 * The Set B ×2.5 face surface deformation table (issue #436): per-degree
 * fractions of the face plate's opaque width `W` and height `H` (and the
 * dimensionless coupling shares of the hair, ear and topknot parts that sample
 * the same head field), with the sheet's measurements on a `106×128` plate at
 * `+15°` beside each entry.
 */
export const FACE_DEFORM_FRACTIONS = {
  /** Mid-face vertical shift per degree of pitch (`H/deg`; `-9.02 px` at `+15°` on `H = 128`). */
  tilt_mid_y: -0.0047,
  /** Lower-face chin vertical squash per degree of pitch (`H/deg`; `+5.04 px` squash, chin tip `-3.98 px` at `+15°` on `H = 128`). */
  tilt_chin_squash_y: 0.002625,
  /** Forehead/crown extra drop per degree of pitch (`H/deg`; crown `-11.28 px` at `+15°` on `H = 128`). */
  tilt_crown_drop_y: -0.001175,
  /** Forehead/jaw perspective horizontal taper per degree of pitch (`W/deg`; `±4.77 px` at `+15°` on `W = 106`). */
  tilt_taper_x: 0.003,
  /** Mid-face and chin horizontal shift per degree of yaw (`W/deg`; `-9.54 px` at `+15°` on `W = 106`). */
  turn_mid_x: -0.006,
  /** Far (leading) cheek inward compression per degree of yaw (`W/deg`; far cheek `+3.75 px` inward at `+15°` on `W = 106`). */
  turn_lead_compress_x: 0.00835,
  /** Near (trailing) cheek shift beyond mid-face per degree of yaw (`W/deg`; near cheek `-10.50 px` at `+15°` on `W = 106`, total narrowing `-14.25 px` = `-13.4% W`). */
  turn_trail_shift_x: -0.0006,
  /** Cheek-arch vertical lift/drop per degree of yaw (`H/deg`; `±1.20 px` at `+15°` on `H = 128`). */
  turn_cheek_arch_y: 0.000625,
  /** Forehead bang base vertical travel per degree of pitch (`H/deg`; `-3.00 px` at `+15°` on `H = 128`). */
  tilt_bang_base_y: -0.0015625,
  /** Share of the pitch vertical surface field carried by `hair_front` (`0.95×` of `dySurf`). */
  tilt_hair_front_y: 0.95,
  /** Share of the pitch vertical surface field carried by lower `hair_back` (`0.85×` of `dySurf`). */
  tilt_hair_back_lower_y: 0.85,
  /** Share of the pitch vertical surface field carried by upper `hair_back` (`0.45×` of `dySurf`). */
  tilt_hair_back_bun_y: 0.45,
  /** Share of the pitch horizontal taper carried at the top of `hair_back` (`0.60×` of `dxSurf`). */
  tilt_hair_back_bun_x: 0.6,
  /** Share of the pitch vertical surface field carried by `ears` (`0.55×` of `dySurf`, `-4.31 px` at `+15°`). */
  tilt_ear_y: 0.55,
  /** Share of the crown pitch vertical field carried by `topknot` (`0.50×` of crown `dySurf`, `-5.64 px` at `+15°`). */
  tilt_topknot_y: 0.5,
  /** Forehead bang forward parallax per degree of yaw (`W/deg`; `-3.50 px` at `+15°` on `W = 106`). */
  turn_bang_parallax_x: -(3.5 / 15) / 106,
  /** Rear bun counter-parallax per degree of yaw (`W/deg`; `+8.00 px` at `+15°` on `W = 106`). */
  turn_bun_counter_x: 8.0 / 15 / 106,
  /** Rear hairpin counter-parallax per degree of yaw (`W/deg`; `+6.00 px` at `+15°` on `W = 106`). */
  turn_hairpin_counter_x: 6.0 / 15 / 106,
  /** Share of the cheek-edge yaw horizontal field carried by `ear_r` and `ear_l` (`0.85×` of `dxCheekEdge`, `-8.92 px` / `+3.14 px` at `+15°`). */
  turn_ear_x: 0.85,
} as const;

export type FaceDeformKey = keyof typeof FACE_DEFORM_FRACTIONS;
export type FaceDeformFractions = Record<FaceDeformKey, number>;

/**
 * Allowed `[min, max]` range for each key of {@link FACE_DEFORM_FRACTIONS}; an
 * override in `config.turn.deform` outside its stated interval is refused by
 * name (`CONFIG_TURN_DEFORM_RANGE`).
 */
export const FACE_DEFORM_RANGES: Readonly<Record<FaceDeformKey, readonly [number, number]>> = {
  tilt_mid_y: [-0.02, 0],
  tilt_chin_squash_y: [0, 0.015],
  tilt_crown_drop_y: [-0.01, 0],
  tilt_taper_x: [0, 0.015],
  turn_mid_x: [-0.02, 0],
  turn_lead_compress_x: [0, 0.025],
  turn_trail_shift_x: [-0.01, 0.01],
  turn_cheek_arch_y: [0, 0.01],
  tilt_bang_base_y: [-0.01, 0],
  tilt_hair_front_y: [0, 1.5],
  tilt_hair_back_lower_y: [0, 1.5],
  tilt_hair_back_bun_y: [0, 1.5],
  tilt_hair_back_bun_x: [0, 1.5],
  tilt_ear_y: [0, 1.5],
  tilt_topknot_y: [0, 1.5],
  turn_bang_parallax_x: [-0.015, 0],
  turn_bun_counter_x: [0, 0.02],
  turn_hairpin_counter_x: [0, 0.02],
  turn_ear_x: [0, 1.5],
};

/** Uneven 5×5 grid columns and rows for the `face` plate mesh (issue #436). */
export const FACE_DEFORM_GRID_US: readonly number[] = [0, 0.18, 0.5, 0.82, 1];
export const FACE_DEFORM_GRID_VS: readonly number[] = [0, 0.22, 0.5, 0.78, 1];

/** Resolve {@link FACE_DEFORM_FRACTIONS} with optional recipe overrides. */
export function resolveFaceDeformFractions(overrides?: Readonly<Partial<FaceDeformFractions>> | null): FaceDeformFractions {
  const out: FaceDeformFractions = { ...FACE_DEFORM_FRACTIONS };
  if (overrides !== undefined && overrides !== null) {
    for (const k of Object.keys(FACE_DEFORM_FRACTIONS) as FaceDeformKey[]) {
      const v = overrides[k];
      if (typeof v === 'number') out[k] = v;
    }
  }
  return out;
}

/**
 * Issue #472: the rated band of a single face plate — yaw `±15°`, pitch `±12°`.
 * Beyond this band on one plate, the foreshortened far eye runs out of cheek to
 * sit on; going further takes an alternate face set (`assemble.alternates`),
 * whose swap threshold is this band edge.
 */
export const FACE_RATED_YAW_BAND = 15;
export const FACE_RATED_PITCH_BAND = 12;
export const FACE_RATED_BAND = { yaw: FACE_RATED_YAW_BAND, pitch: FACE_RATED_PITCH_BAND } as const;

/**
 * Issue #477: allowed `[min, max]` range (in rig px) for an authored ear
 * `derive.depth` in `turn` or `tilt`. Ears sit at or behind the head pivot
 * (`depth <= 0`, where `-14` moves the ears slightly against the face turn); a
 * depth outside `[-50, 0]` is refused by `CONFIG_TURN_EAR_DEPTH_RANGE`.
 */
export const EAR_DEPTH_RANGE: readonly [number, number] = [-50, 0];

/** Default part names belonging to the `head` subtree when computing the head-only turn pivot (issue #478). */
export const DEFAULT_HEAD_TURN_PARTS: readonly string[] = [
  'face',
  'nose',
  'mouth',
  'eyewhite_r',
  'eyewhite_l',
  'iris_r',
  'iris_l',
  'irides_r',
  'irides_l',
  'lash_r',
  'lash_l',
  'eyelash_r',
  'eyelash_l',
  'brow_r',
  'brow_l',
  'eyebrow_r',
  'eyebrow_l',
  'ear_r',
  'ear_l',
  'ears',
  'hair_front',
  'hair_back',
  'hairpin',
  'headwear',
  'bun',
  'topknot',
];

export const BODY_TURN_ROLES = ['surface', 'unit', 'rear'] as const;
export const TURN_ROLES = [...BODY_TURN_ROLES, 'counter'] as const;
export type TurnRole = (typeof TURN_ROLES)[number];

export const DEFAULT_TURN_PIVOT_25D = 55;
export const DEFAULT_TURN_COUNTER_25D = 0.1;
export const DEFAULT_TURN_GRID_25D: readonly [number, number] = [13, 16];
export const FACESHIFT_BONE = 'faceshift';
export const REAR_SHIFT_BONE = 'rear_shift';
export const YAW_DIAL_BONE = 'yaw_dial';
export const PITCH_DIAL_BONE = 'pitch_dial';
export const BODYSHIFT_BONE = 'bodyshift';
export const BODY_REAR_SHIFT_BONE = 'body_rear_shift';
export const BODY_YAW_DIAL_BONE = 'body_yaw_dial';
export const BODY_TURN_ANIM = 'body_turn';
export const TURN_DIAL_SCALE = 0.0625;
export const TURN_GRID_MAX_TRIANGLES_PER_SLOT = 2400;
export const TURN_GRID_MAX_TRIANGLES_TOTAL = 4000;

/** The slot bone that carries a 2.5D `'surface'` grid mesh (`<part>_surface`), centred on the part's window at world rotation 0. */
export function turnSurfaceBone(part: string): string {
  return `${part}_surface`;
}

/** The carrier bone that carries a 2.5D `'unit'` mesh part (`<part>_unit`) under `faceshift` / `bodyshift` (#790). */
export function turnUnitBone(part: string): string {
  return `${part}_unit`;
}

/** Optional 2.5D body-yaw turn block under `config.turn.body` (#787). */
export interface TurnBodySpec {
  pivot?: number;
  roles: Record<string, (typeof BODY_TURN_ROLES)[number]>;
  bone?: string;
  slider?: string;
  counter?: number;
  grid?: [number, number] | Record<string, [number, number]>;
  unitDepths?: Record<string, number>;
  boundaryDepths?: BoundaryDepths;
}

/** `config.turn`: either the legacy `{ pivot, depths }` turn spec or the 2.5D depth-sampled `{ roles, body?, pivot?, counter?, grid?, unitDepths?, band? }` spec (#763, #787). */
export interface TurnSpec {
  pivot?: number;
  depths?: Record<string, number>;
  roles?: Record<string, TurnRole>;
  body?: TurnBodySpec;
  counter?: number;
  grid?: [number, number] | Record<string, [number, number]>;
  unitDepths?: Record<string, number>;
  boundaryDepths?: BoundaryDepths;
  head?: { pivot?: number; radius?: number };
  surface?: { radius?: number };
  radius?: number;
  band?: number | { yaw?: number; pitch?: number };
  deform?: Partial<FaceDeformFractions>;
}

/** Resolve `[cols, rows]` for a `'surface'` part under `config.turn` or `config.turn.body`. */
export function resolveTurnGrid(
  spec: { grid?: [number, number] | Record<string, [number, number]> } | null | undefined,
  part: string,
  fallback?: { grid?: [number, number] | Record<string, [number, number]> } | null,
): [number, number] {
  for (const s of [spec, fallback]) {
    const g = s?.grid;
    if (Array.isArray(g) && g.length === 2) return [g[0], g[1]];
    if (g !== undefined && !Array.isArray(g) && Object.hasOwn(g, part)) {
      const entry = g[part];
      return [entry[0], entry[1]];
    }
  }
  return [DEFAULT_TURN_GRID_25D[0], DEFAULT_TURN_GRID_25D[1]];
}

/** Resolve `[yawBand, pitchBand]` from `config.turn.band`, defaulting to `[FACE_RATED_YAW_BAND, FACE_RATED_PITCH_BAND]`. */
export function resolveTurnBands(spec: TurnSpec | null | undefined): { yaw: number; pitch: number } {
  const b = spec?.band;
  if (typeof b === 'number' && Number.isFinite(b) && b > 0) {
    return { yaw: b, pitch: FACE_RATED_PITCH_BAND };
  }
  if (b !== undefined && typeof b === 'object' && b !== null) {
    return {
      yaw: typeof b.yaw === 'number' && Number.isFinite(b.yaw) && b.yaw > 0 ? b.yaw : FACE_RATED_YAW_BAND,
      pitch: typeof b.pitch === 'number' && Number.isFinite(b.pitch) && b.pitch > 0 ? b.pitch : FACE_RATED_PITCH_BAND,
    };
  }
  return { yaw: FACE_RATED_YAW_BAND, pitch: FACE_RATED_PITCH_BAND };
}

/**
 * Issue #479: the cylinder radius `R` (in rig px) for the curved-surface face
 * yaw projection — `spec.surface.radius`, `spec.radius`, or `spec.head.radius`
 * when declared, defaulting to half the face plate's opaque width (`W / 2`).
 */
export function turnSurfaceRadius(spec: TurnSpec | null | undefined, W: number): number {
  const r = spec?.surface?.radius ?? spec?.radius ?? spec?.head?.radius;
  return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : W / 2;
}

/**
 * Issue #479: horizontal displacement `Δx` of a point at rest offset `x`
 * (`hx - X0`) on a vertical cylinder of radius `radius` turned by `deg`
 * degrees of yaw (`θ = deg · π / 180`), with the rotated surface angle clamped
 * to the visible limb `[-π/2, π/2]`. At the leading limb (`u = -sign(deg)`),
 * `Δx = 0` so the leading outline holds fixed; across the interior (`|u| < 1`),
 * points slide toward the leading side (`-radius · sin θ` at `x = 0`), widening
 * the trailing cheek and foreshortening the leading cheek.
 */
export function cylinderYawDx(x: number, deg: number, radius: number): number {
  if (deg === 0 || !(radius > 0)) return 0;
  const theta = (deg * Math.PI) / 180;
  const u = Math.max(-1, Math.min(1, x / radius));
  const phi0 = Math.asin(u);
  const phi1 = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, phi0 - theta));
  return radius * (Math.sin(phi1) - u);
}

/** One carried part: its depth and the fraction of the control's offset it travels. */
export interface TurnFraction {
  part: string;
  depth: number;
  fraction: number;
}

/** The nearest part of a turn: the smallest depth, the first such part in `depths`' key order. */
export function turnNearest(depths: Readonly<Record<string, number>>): { part: string; depth: number } | null {
  let best: { part: string; depth: number } | null = null;
  for (const [part, depth] of Object.entries(depths)) if (best === null || depth < best.depth) best = { part, depth };
  return best;
}

/**
 * `(pivot − depth) / (pivot − nearest)`, to {@link TURN_PLACES} places, with a
 * negative zero written as 0. The caller holds `pivot > nearest` (the loader
 * refuses anything else, `CONFIG_TURN_PIVOT_BEHIND_NEAREST`).
 */
export function turnFraction(pivot: number, nearest: number, depth: number): number {
  const f = pyRound((pivot - depth) / (pivot - nearest), TURN_PLACES);
  return f === 0 ? 0 : f;
}

/** Every carried part's fraction, in `order` (parts.json's draw order); a name in `order` the spec does not list is not carried. */
export function turnFractions(spec: TurnSpec, order: readonly string[]): TurnFraction[] {
  if (spec.depths === undefined || spec.pivot === undefined) return [];
  const depths = spec.depths;
  const pivot = spec.pivot;
  const nearest = turnNearest(depths);
  if (nearest === null) return [];
  return order.filter((p) => Object.hasOwn(depths, p)).map((part) => ({ part, depth: depths[part], fraction: turnFraction(pivot, nearest.depth, depths[part]) }));
}

/**
 * The pivot `propose` drafts: `Σ area · depth / Σ area` over the carried
 * parts, to {@link TURN_PLACES} places — the depth at which the painted
 * pixels' centroid does not move under the dial. Null with no area.
 */
export function turnPivot(rows: ReadonlyArray<{ depth: number; area: number }>): number | null {
  let a = 0;
  let ad = 0;
  for (const r of rows) {
    a += r.area;
    ad += r.area * r.depth;
  }
  return a > 0 ? pyRound(ad / a, TURN_PLACES) : null;
}

/**
 * Issue #478: the head-only turn pivot — either `spec.head.pivot` when
 * declared, or the `opaque_px`-weighted mean of `spec.depths` restricted to the
 * `head` subtree parts (`headParts`). Neck and torso parts are excluded so a
 * front-heavy body does not pull the head's rotation axis forward of the skull.
 */
export function headTurnPivot(
  spec: TurnSpec,
  headParts: ReadonlySet<string> = new Set(DEFAULT_HEAD_TURN_PARTS),
  partAreas?: Readonly<Record<string, number>>,
): number | null {
  if (typeof spec.head?.pivot === 'number' && Number.isFinite(spec.head.pivot)) {
    return pyRound(spec.head.pivot, TURN_PLACES);
  }
  if (spec.depths === undefined) return null;
  const headEntries = Object.entries(spec.depths).filter(([part, d]) => headParts.has(part) && typeof d === 'number' && Number.isFinite(d));
  const entries = headEntries.length > 0 ? headEntries : Object.entries(spec.depths).filter(([, d]) => typeof d === 'number' && Number.isFinite(d));
  return turnPivot(entries.map(([part, depth]) => ({ depth, area: partAreas?.[part] ?? 1 })));
}

/**
 * Issue #478: a head-mounted part's turn fraction `(headPivot − depth) / (headPivot − headNearest)`
 * about the head-only pivot. Parts behind `headPivot` (`hair_back`, rear `hairpin`)
 * receive a negative fraction and move opposite to the face and irises.
 */
export function headTurnFraction(
  spec: TurnSpec,
  part: string,
  headParts: ReadonlySet<string> = new Set(DEFAULT_HEAD_TURN_PARTS),
  partAreas?: Readonly<Record<string, number>>,
): number | null {
  if (spec.depths === undefined) return null;
  const depth = spec.depths[part];
  if (typeof depth !== 'number' || !Number.isFinite(depth)) return null;
  const pivot = headTurnPivot(spec, headParts, partAreas);
  const headDepths: Record<string, number> = {};
  for (const [p, d] of Object.entries(spec.depths)) {
    if (headParts.has(p) && typeof d === 'number' && Number.isFinite(d)) headDepths[p] = d;
  }
  const nearest = turnNearest(Object.keys(headDepths).length > 0 ? headDepths : spec.depths);
  if (pivot === null || nearest === null || !(pivot > nearest.depth)) return null;
  return turnFraction(pivot, nearest.depth, depth);
}

/** The leaf bone that carries `part`'s share of `bone` under the turn: an identity child of `bone`, so it follows everything `bone` does. */
export function turnTwin(part: string, bone: string): string {
  return `${TURN_BONE}_${part}_${bone}`;
}

/** The transform constraint that carries `part`. */
export function turnConstraintName(part: string): string {
  return `${TURN_BONE}_${part}`;
}
