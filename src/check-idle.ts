import { SEAM_PX_LEVEL, GEOMETRY_FILE, isRecord, round3, skip, boneTrackOf, sameViewport, readGeometry } from './check-motion.ts';
import { FORCE_PHYSICS_TRACK_PROPERTIES, isSceneBoneProperty, UNSCALED_PHYSICS_TRACK_PROPERTIES } from './sceneclips.ts';
import type { Viewport as RootCoverageViewport } from '@rig-c/core/render-shared';
import { join } from 'node:path';
import { PartsError, type Problem } from './errors.ts';
import type { BoneTrack, BoneWorld, PixelBox, tipRootBands, ChainEdge } from './instruments.ts';
import type { PartRecord } from './parts.ts';
import type { VisibleSwayRequest } from './requirements.ts';
import type { BaseTag } from './tags.ts';
import { edgeLength } from './length.ts';
import type { CheckBarSkipReasons } from './check.ts';
import type { Viewport, FrameSet } from './check-inputs.ts';
import type { IdleGeometry } from './check-stretch.ts';

/**
 * The judgement lines' bars (issue #11). Each is derived from the two public
 * examples by one stated rule, and AUTHORING §7 quotes what each example
 * measures beside it: a floor is half the weaker example's figure, a ceiling
 * twice the worse one's, so the weaker example clears every bar by a factor of
 * two; a bar the model itself fixes (a still part does not move, a lag is
 * above 0, a hole is 0 pixels) is that value, not a margin. The still regions'
 * bar is the model's too — nothing moves — read up to the arithmetic's own
 * rounding (`stillTolerance` in `src/instruments.ts`, issue #123).
 */
export const BREATH_TORSO_MEAN_FLOOR = 3.809;
export const BREATH_FEET_MAX_CEILING = 0;
export const BLINK_HOLE_BAR = 0;
/** The reported colour-patch level: the seam's own "differs by more than 40". */
export const BLINK_PATCH_LEVEL = SEAM_PX_LEVEL;
/** The smallest lag the reading resolves, in cycles: phases are written to three places. */
export const CHAIN_LAG_MIN_STEP = 0.001;
export const TIP_RATIO_FLOOR = 1.4725;
/** Issue #994 sets half a rig pixel as the floor on the larger half travel. */
export const TIP_TRAVEL_FLOOR = 0.5;
/**
 * Issue #245: the bar a part the scene declares `rests` is held to — its tip
 * half travels no further than its root half, tip / root <= 1, read at the
 * line's precision (three places), and with a root that does not move, a tip
 * that does not either. The declaration's own relation fixes it ("the tip's
 * motion no greater than the root's"), a value the model fixes and not a
 * margin: no example declares `rests`, so the floor-and-ceiling rule above
 * has no figure to halve or double.
 */
export const TIP_REST_RATIO_CEILING = 1;

/** The throwaway animation that holds the blink tracks at their closed value, rendered beside the setup-pose still. */
export const BLINK_ANIMATION = 'blink_shut';

export type ReadingSkip<Id extends keyof CheckBarSkipReasons> = (reason: string, code: NonNullable<CheckBarSkipReasons[Id]>) => ReturnType<typeof skip>;

export function tagWords(tags: readonly BaseTag[]): string {
  return tags.map((t) => `"${t}"`).join(' or ');
}

export function quoteParts(ps: readonly PartRecord[]): string {
  return ps.map((p) => `"${p.name}"`).join(', ');
}

export type Isolate = (label: string, ps: readonly PartRecord[]) => FrameSet;

export function breathForwardedBlock(declared: readonly string[], forwardedNotPlanted?: Readonly<Record<string, string>>): Record<string, unknown> {
  const entries = declared
    .filter((n) => forwardedNotPlanted?.[n] !== undefined)
    .map((n) => [n, forwardedNotPlanted![n]] as const);
  return entries.length === 0 ? {} : { forwarded_from_build: { not_planted: Object.fromEntries(entries) } };
}

/** The throwaway animation BREATH_VISIBLE adds beside the idle (issue #411): the idle with its breath tracks held at rest; a trailing `_` is added while the rig already has an animation of the name. */
export const BREATH_ANIMATION = 'idle_without_breath';
/** Where BREATH_VISIBLE's copy is built and rendered, under the stage's scratch; removed before the stage returns. */
export const BREATH_SCRATCH = 'breath';

/** The idle track properties that make up the breath on a breath bone (issue #411): it moves and it swells; the drafted breath is `chest` `translatey` and `scalex` (src/propose.ts). */
const BREATH_TRACK_PROPS: readonly string[] = ['translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley'];

/**
 * The breath's tracks (issue #411), in the idle's order: the breath bones are
 * every bone an idle track translates ({@link BREATH_PROPS}, issue #262), and
 * their breath tracks every idle track that translates or scales one of them
 * ({@link BREATH_TRACK_PROPS}). A track that turns a breath bone, a group's
 * track and every track on another bone are not the breath. Empty when no
 * idle track translates a bone.
 */
export function breathTracks(motion: Record<string, unknown>): Array<{ bone: string; property: string }> {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const tracks = (Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord).filter((t) => typeof t.bone === 'string' && typeof t.property === 'string');
  const bones = new Set(tracks.filter((t) => BREATH_PROPS.includes(String(t.property))).map((t) => String(t.bone)));
  return tracks.filter((t) => bones.has(String(t.bone)) && BREATH_TRACK_PROPS.includes(String(t.property))).map((t) => ({ bone: String(t.bone), property: String(t.property) }));
}

/**
 * A breath track held at rest (issue #411): the setup pose's value — 0 for a translate, 1 for a scale, one per axis
 * the track's first key gives — at its first and last key times, no curve. That is the track removed, as the bone
 * stands without it, while the idle stays keyed to its end: a dropped track could leave the idle's last key before
 * its duration, which rigc refuses. (Held at its first key instead, the bone would stand offset from frame 0 on and
 * the physics under it would answer that start, which is not the idle without its breath.)
 */
export function heldTrack(t: Record<string, unknown>): Record<string, unknown> {
  const keys = (Array.isArray(t.keys) ? t.keys : []).filter(isRecord);
  if (keys.length === 0) return t;
  const first = keys[0];
  const last = keys[keys.length - 1];
  const rest = String(t.property).startsWith('scale') ? 1 : 0;
  const v = (Array.isArray(first.v) ? first.v : [first.v]).map(() => rest);
  return { ...t, keys: keys.length === 1 ? [{ t: first.t, v }] : [{ t: first.t, v }, { t: last.t, v }] };
}

export function isBreathTrack(t: Record<string, unknown>, tracks: ReadonlyArray<{ bone: string; property: string }>): boolean {
  return tracks.some((b) => b.bone === t.bone && b.property === t.property);
}

/** The torso rendered alone twice from one build (issue #411): the idle (`with`) and the idle less its breath tracks (`without`), and those tracks as `bone property`. */
export interface BreathPair {
  with: FrameSet;
  without: FrameSet;
  tracks: string[];
}

/** Renders {@link BreathPair} for the torso parts; null when the idle has no breath track. */
export type BreathPairRender = (ps: readonly PartRecord[]) => BreathPair | null;

/**
 * Why the two renders of a {@link BreathPair} cannot be compared pixel for
 * pixel, or null when they can: one grid (the viewport), one background, the
 * same number of frames, each of one size. Both come from one build, so a
 * difference is rigc's, refused by name (`CHECK_BREATH_VISIBLE`) rather than
 * read.
 */
export function breathPairProblem(pair: BreathPair): Problem | null {
  const a = pair.with;
  const b = pair.without;
  const size = (s: FrameSet): string => [...new Set(s.frames.map((f) => `${f.image.width}x${f.image.height}`))].join(',');
  if (sameViewport(a.viewport, b.viewport) && a.background.join(',') === b.background.join(',') && a.frames.length === b.frames.length && size(a) === size(b) && !size(a).includes(',')) return null;
  return {
    code: 'CHECK_BREATH_VISIBLE',
    object: `the torso's two idle renders (with and without the breath tracks ${pair.tracks.join(', ')})`,
    detail: `are ${a.frames.length} frame(s) of ${size(a)} on ${JSON.stringify(a.viewport)} over ${JSON.stringify(a.background)} and ${b.frames.length} frame(s) of ${size(b)} on ${JSON.stringify(b.viewport)} over ${JSON.stringify(b.background)}; the breath is read pixel for pixel between them, which needs one grid, one background and one frame count`,
  };
}

/** The torso half's reading (issue #411): the breath's heat mean over the box, the whole idle's beside it, and the breath tracks; `none` when the idle has no breath track. */
export type TorsoBreath = { box: PixelBox; mean: number; whole: number; tracks: string[] } | { none: string; mean: number } | { skip: true };

/** Typed per-row reason recorded alongside `unmeasured` in `TIP_OVER_ROOT.parts[]` (issue #1696). */
export type TipUnmeasuredReason =
  | 'declared_not_swinging'
  | 'limb_segment'
  | 'hybrid_band'
  | 'no_attachment'
  | 'empty_half'
  | 'below_travel_floor';

/** The scene file's exceptions to `TIP_OVER_ROOT` (issues #231, #245), and the file they were read from, which a refusal names. */
export interface TipExceptions {
  path: string;
  not_swinging: readonly string[];
  rises: readonly string[];
  rests: readonly string[];
  forwardedFrom?: {
    not_swinging?: Readonly<Record<string, string>>;
    rises?: Readonly<Record<string, string>>;
    rests?: Readonly<Record<string, string>>;
  };
}

export const NO_TIP_EXCEPTIONS: TipExceptions = { path: '', not_swinging: [], rises: [], rests: [] };

/**
 * What `TIP_OVER_ROOT` is measured with, written into its line (issue #118):
 * the idle's posed geometry, not a render of the part. Until #118 the line
 * read rendered pixels — figures in frame px under `root_px`/`tip_px` — so an
 * old and a new check.json are told apart by this key and by the units in
 * the field names. Issue #987: the halves are read in the frame of the bone
 * the part hangs from ({@link hangBone}), the world reading beside them
 * (`world_*`), so the key names the frame too.
 */
export const TIP_INSTRUMENT = 'geometry, carrier frame';

/**
 * Each idle frame's posed vertices mapped into the setup place of `bone` (issue #987): world point p on frame i
 * goes to setup(bone) · frame_i(bone)⁻¹ · p, so what the bone's own motion carries is taken out and what moves
 * against it is left. Identity when `bone` is null; null when the geometry does not record the bone on every frame.
 */
export function carrierFrame(geo: IdleGeometry | null, bone: string | null): ((i: number, posed: readonly number[]) => number[]) | null {
  if (bone === null) return (_i, posed) => posed.slice();
  if (geo === null) return null;
  const world = (bs: unknown): BoneWorld | null => {
    const b = Array.isArray(bs) ? bs.filter(isRecord).find((x) => x.name === bone) : undefined;
    if (b === undefined) return null;
    const f = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
    if (!f.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  const s = world(geo.setupBones);
  const fs = geo.frameBones.map(world);
  if (s === null || fs.some((f) => f === null || f.a * f.d - f.b * f.c === 0)) return null;
  return (i, posed) => {
    const m = fs[i] as BoneWorld;
    const det = m.a * m.d - m.b * m.c;
    const out = posed.slice();
    for (let j = 0; j + 1 < out.length; j += 2) {
      const dx = posed[j] - m.worldX;
      const dy = posed[j + 1] - m.worldY;
      const lx = (m.d * dx - m.b * dy) / det;
      const ly = (-m.c * dx + m.a * dy) / det;
      out[j] = s.a * lx + s.b * ly + s.worldX;
      out[j + 1] = s.c * lx + s.d * ly + s.worldY;
    }
    return out;
  };
}

/**
 * Root-to-carrier excitation measured from the idle's world transforms, never
 * from keys: inherited and physics motion count too. Origin travel and both
 * affine basis columns use the travel reading's round3 zeroing. A stationary
 * origin alone does not prove a stationary carrier. Null means incomplete or
 * unusable transforms or ancestry, not a static chain. The driver is the
 * nearest measured moving bone to the carrier, not an attribution to a key.
 */
export function carrierExcitation(rig: Record<string, unknown>, geo: IdleGeometry | null, bone: string | null): { chain: string[]; driver: string | null } | null {
  if (bone === null || geo === null || geo.frames.length < 2 || geo.frameBones.length !== geo.frames.length) return null;
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const chain: string[] = [];
  for (let at: string | null = bone; at !== null;) {
    if (chain.includes(at)) return null;
    const matches = bones.filter(b => b.name === at);
    if (matches.length !== 1) return null;
    const parent: unknown = matches[0].parent;
    if (parent !== undefined && typeof parent !== 'string') return null;
    chain.push(at);
    at = typeof parent === 'string' ? parent : null;
  }
  chain.reverse();
  const fields = ['worldX', 'worldY', 'a', 'c', 'b', 'd'] as const;
  const world = (rows: unknown, name: string): BoneWorld | null => {
    if (!Array.isArray(rows)) return null;
    let b: Record<string, unknown> | undefined;
    for (const row of rows) {
      if (!isRecord(row) || row.name !== name) continue;
      if (b !== undefined) return null;
      b = row;
    }
    if (b === undefined) return null;
    if (!fields.every(key => typeof b[key] === 'number' && Number.isFinite(b[key]))) return null;
    const m = b as unknown as BoneWorld;
    const det = m.a * m.d - m.b * m.c;
    return Number.isFinite(det) && det !== 0 ? m : null;
  };
  let driver: string | null = null;
  for (const name of chain) {
    if (world(geo.setupBones, name) === null) return null;
    const frames = geo.frameBones.map(rows => world(rows, name));
    if (frames.some(m => m === null)) return null;
    const span = (key: typeof fields[number]): number => {
      const values = frames.map(m => (m as BoneWorld)[key]);
      return Math.max(...values) - Math.min(...values);
    };
    if ([edgeLength(span('worldX'), span('worldY')), edgeLength(span('a'), span('c')), edgeLength(span('b'), span('d'))].some(travel => round3(travel) !== 0)) driver = name;
  }
  return { chain, driver };
}

type VisibleSwaySubject = Pick<VisibleSwayRequest, 'character' | 'part' | 'slot' | 'attachment'>;
type SwayBands = ReturnType<typeof tipRootBands>;
type SwayAlpha = { data: ArrayLike<number> };
type SwaySkip = 'missing_idle' | 'missing_link' | 'attachment_not_drawn' | 'no_visible_regions';
export type VisibleSwayReading = {
  spec: 'rig-parts-visible-sway/1';
  metric: 'peak_to_peak_tip_minus_root_x';
  unit: 'output_px';
  comparator: 'gte';
  subject: VisibleSwaySubject;
  model_sha256: string;
  clip: 'idle';
  threshold_px: number;
  sampling: {
    start_s: number; end_s: number; fps: number; viewport: Viewport;
    physics: 'on' | 'off'; preroll: number; frames_sha256: string;
  } | null;
  frames_measured: number;
  frames_excluded: number;
} & ({ status: 'PASS' | 'FAIL'; excursion_px: number } | { status: 'SKIP'; reason: SwaySkip });

/** Read source-over visible alpha on Core's fixed output grid. The rigid two-band
 * control moves one opaque mesh by 0, 0.5 and 1 output px. Its relative centroid
 * reads 0.5, 1 and 0.5 px respectively (Core 3.13.0, VS02): sampling alone can
 * move the last reading at subpixel offsets. The integer control is exactly 0.
 */
export function visibleSwayCentroidDelta(alone: SwayAlpha, front: SwayAlpha, bands: SwayBands, viewport: RootCoverageViewport, project: (x: number, y: number) => [number, number]): number | null {
  const centroid = ([left, bottom, right, top]: SwayBands['root']): number | null => {
    const [x0, y0] = project(left, top);
    const [x1, y1] = project(right, bottom);
    let mass = 0, moment = 0;
    // Pixel centres in half-open projected bands. The shared row at the midpoint
    // can vote only once. The +0.5 in each centroid cancels in their difference.
    for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y < Math.min(viewport.height, Math.ceil(y1 - 0.5)); y++) {
      for (let x = Math.max(0, Math.ceil(x0 - 0.5)); x < Math.min(viewport.width, Math.ceil(x1 - 0.5)); x++) {
        const i = 4 * (y * viewport.width + x) + 3;
        const alpha = alone.data[i] * (255 - front.data[i]);
        mass += alpha;
        moment += x * alpha;
      }
    }
    return mass === 0 ? null : moment / mass;
  };
  const tip = centroid(bands.tip);
  const root = centroid(bands.root);
  return tip === null || root === null ? null : tip - root;
}

export function finishVisibleSway(values: readonly (number | null)[], threshold: number, reason: SwaySkip): Pick<VisibleSwayReading, 'frames_measured' | 'frames_excluded'>
  & ({ status: 'PASS' | 'FAIL'; excursion_px: number } | { status: 'SKIP'; reason: SwaySkip }) {
  const samples = values.filter((x): x is number => x !== null);
  const counts = { frames_measured: samples.length, frames_excluded: values.length - samples.length };
  if (samples.length === 0) return { ...counts, status: 'SKIP', reason };
  let min = samples[0], max = min;
  for (const value of samples) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const excursion_px = max - min;
  return { ...counts, status: excursion_px >= threshold ? 'PASS' : 'FAIL', excursion_px };
}

export function swayRefusal(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

/** VS02 measured this rigid subpixel excursion on Core 3.13.0, in output pixels. */
const VISIBLE_SWAY_RASTER_RESIDUAL_PX = 0.5;

export function requireVisibleSwayThreshold(threshold: number): void {
  if (threshold <= VISIBLE_SWAY_RASTER_RESIDUAL_PX) {
    swayRefusal('CHECK_VISIBLE_SWAY_THRESHOLD', 'requirements.visible_sway.threshold_px',
      `found ${threshold} output px; required > ${VISIBLE_SWAY_RASTER_RESIDUAL_PX} output px (VS02 rigid raster control)`);
  }
}

export function requireVisibleSwayModel(expected: string, actual: string): void {
  if (expected !== actual) swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'packed idle', `model SHA-256 is ${actual}; expected ${expected} from the exact check build`);
}

/** The idle track properties that move a bone without turning it: the breath is one of these (issue #262). */
export const BREATH_PROPS: readonly string[] = ['translate', 'translatex', 'translatey'];

/** A bone at the setup pose off the idle's geometry: its world origin, and its world x axis (a, c) when the file gives it. */
export interface SetupBone {
  x: number;
  y: number;
  a?: number;
  c?: number;
}

/**
 * The bone the face is measured in the frame of (issue #33): the bone every
 * `face`-tagged part's slot rides in rig.json — which is the bone the config's
 * `regions.<part>` (or, for a mesh, its first segment) names for it, carried
 * into the rig spec by the rig stage. Never a bone found by its name.
 */
export type HeadBone = { bone: string } | { none: string };

/** {@link readGeometry} then {@link boneTrackOf}, for a frame set's own `geometry.json`. */
export function readBoneTrack(set: FrameSet, bone: string): BoneTrack | string {
  const path = join(set.dir, GEOMETRY_FILE);
  return boneTrackOf(readGeometry(path, set.written), path, set, bone);
}

/**
 * What `STILL_REGIONS_DARK` is measured with, written into each half (issue
 * #123): the idle's posed geometry, not its frames. Until #123 the face half
 * compared a heat mean in the head's frame with twice the resampler's own and
 * the feet half a screen-space heat mean with a ceiling, both read off the
 * idle's pixels, so an old and a new check.json are told apart by this key.
 */
export const STILL_INSTRUMENT = 'geometry';

/**
 * The slots the idle moves on purpose, by slot rather than by bone: every slot
 * a `deform` or `sequence` entry or a slot-targeted track of the idle names.
 * A still-set candidate rides the head bone alone, so a bone track cannot move
 * it relative to that bone; what can is a key on the slot itself.
 */
export function idleDrivenSlots(motion: Record<string, unknown>): Set<string> {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const named = new Set<string>();
  for (const key of ['deform', 'sequence', 'tracks']) {
    const list = idle[key];
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      if (!isRecord(t)) continue;
      if (typeof t.slot === 'string') named.add(t.slot);
      else if (key === 'tracks' && typeof t.group === 'string' && typeof t.property === 'string' &&
               !isSceneBoneProperty(t.property) && !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(t.property) &&
               !FORCE_PHYSICS_TRACK_PROPERTIES.includes(t.property) && Array.isArray(groups[t.group])) {
        for (const m of groups[t.group] as unknown[]) if (typeof m === 'string') named.add(m);
      }
    }
  }
  return named;
}

function sliderChannelsForProperty(prop: string): ReadonlyArray<{ prop: string; idx: number; rest: number }> {
  switch (prop) {
    case 'rotate': return [{ prop: 'rotate', idx: 0, rest: 0 }];
    case 'x': return [{ prop: 'translatex', idx: 0, rest: 0 }, { prop: 'translate', idx: 0, rest: 0 }];
    case 'y': return [{ prop: 'translatey', idx: 0, rest: 0 }, { prop: 'translate', idx: 1, rest: 0 }];
    case 'scaleX':
    case 'scalex': return [{ prop: 'scalex', idx: 0, rest: 1 }, { prop: 'scale', idx: 0, rest: 1 }];
    case 'scaleY':
    case 'scaley': return [{ prop: 'scaley', idx: 0, rest: 1 }, { prop: 'scale', idx: 1, rest: 1 }];
    case 'shearX':
    case 'shearx': return [{ prop: 'shearx', idx: 0, rest: 0 }, { prop: 'shear', idx: 0, rest: 0 }];
    case 'shearY':
    case 'sheary': return [{ prop: 'sheary', idx: 0, rest: 0 }, { prop: 'shear', idx: 1, rest: 0 }];
    default: return [];
  }
}

function animKeysBoneChannelAwayFromRest(
  anim: Record<string, unknown>,
  groups: Record<string, unknown>,
  bone: string,
  sliderProp: string,
): boolean {
  const channels = sliderChannelsForProperty(sliderProp);
  if (channels.length === 0 || !Array.isArray(anim.tracks)) return false;
  for (const rawTrack of anim.tracks) {
    if (!isRecord(rawTrack) || typeof rawTrack.property !== 'string' || !Array.isArray(rawTrack.keys)) continue;
    const direct = rawTrack.bone === bone;
    const viaGroup = !direct && typeof rawTrack.group === 'string' && Array.isArray(groups[rawTrack.group]) &&
      (groups[rawTrack.group] as unknown[]).includes(bone);
    if (!direct && !viaGroup) continue;
    for (const ch of channels) {
      if (rawTrack.property !== ch.prop) continue;
      for (const k of rawTrack.keys) {
        if (!isRecord(k)) continue;
        if (direct) {
          if (Array.isArray(k.v) && typeof k.v[ch.idx] === 'number' && k.v[ch.idx] !== ch.rest) return true;
          if (typeof k.v === 'number' && ch.idx === 0 && k.v !== ch.rest) return true;
          if (isRecord(k.derive) && typeof k.derive.degrees === 'number' && k.derive.degrees !== 0) return true;
        } else {
          if (Array.isArray(k.v) && typeof k.v[ch.idx] === 'number' && k.v[ch.idx] !== ch.rest) return true;
          if (isRecord(k.v)) {
            const mv = k.v[bone];
            if (Array.isArray(mv) && typeof mv[ch.idx] === 'number' && mv[ch.idx] !== ch.rest) return true;
            if (typeof mv === 'number' && ch.idx === 0 && mv !== ch.rest) return true;
          }
          if (isRecord(k.derive) && typeof k.derive.degrees === 'number' && k.derive.degrees !== 0) {
            if (typeof k.derive.depth === 'number' || (isRecord(k.derive.depth) && typeof k.derive.depth[bone] === 'number')) return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Slots driven on the idle through a slider constraint whose input bone channel
 * the idle keys away from rest (issue #1679), mapped to the dial bone(s) that drive each.
 */
export function idleSliderDrivenSlots(rig: Record<string, unknown>, motion: Record<string, unknown>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const idle = isRecord(anims.idle) ? anims.idle : null;
  if (idle === null) return out;
  const sliders = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord).filter(
    (c) => c.type === 'slider' && typeof c.bone === 'string' && typeof c.animation === 'string' && c.mix !== 0 && c.scale !== 0,
  );
  for (const c of sliders) {
    const dialBone = c.bone as string;
    const animName = c.animation as string;
    const sliderProp = typeof c.property === 'string' ? c.property : 'rotate';
    if (!animKeysBoneChannelAwayFromRest(idle, groups, dialBone, sliderProp)) continue;
    const target = isRecord(anims[animName]) ? anims[animName] : null;
    if (target === null) continue;
    const addSlot = (slot: string): void => {
      const list = out.get(slot);
      if (list === undefined) out.set(slot, [dialBone]);
      else if (!list.includes(dialBone)) list.push(dialBone);
    };
    for (const key of ['deform', 'sequence', 'tracks'] as const) {
      const list = target[key];
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (!isRecord(entry)) continue;
        if (typeof entry.slot === 'string') addSlot(entry.slot);
        else if (key === 'tracks' && typeof entry.group === 'string' && typeof entry.property === 'string' &&
                 !isSceneBoneProperty(entry.property) && !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(entry.property) &&
                 !FORCE_PHYSICS_TRACK_PROPERTIES.includes(entry.property) && Array.isArray(groups[entry.group])) {
          for (const m of groups[entry.group] as unknown[]) if (typeof m === 'string') addSlot(m);
        }
      }
    }
  }
  return out;
}

/**
 * Whether every attachment the default skin gives a slot is carried by one
 * bone alone: a region or an unweighted mesh on a slot of that bone, or a mesh
 * whose every weight names it.
 */
export function ridesOnly(rig: Record<string, unknown>, slot: string, slotBone: string | undefined, bone: string): boolean {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const atts = isRecord(skin[slot]) ? Object.values(skin[slot]) : [];
  if (atts.length === 0) return false;
  return atts.every((a) => {
    if (!isRecord(a)) return false;
    const type = a.type ?? 'region';
    if (type === 'region') return slotBone === bone;
    if (type !== 'mesh') return false;
    if (!Array.isArray(a.weights)) return slotBone === bone;
    return a.weights.every((v) => Array.isArray(v) && v.length > 0 && v.every((w) => isRecord(w) && w.bone === bone));
  });
}

/** One half's figures (issue #123): the still set's displacement in the reference frame, its tolerance, and the reported crossings. */
export interface StillHalf {
  figures: Record<string, unknown>;
  over: Array<{ slot: string; max: number; frame: number }>;
  rms: number;
  tolerance: number;
}

export function fmt3(x: number): string {
  return x.toFixed(3);
}

/** A phase in cycles carried into [0, 1) at three decimals, so 0.9995 prints 0.000 and not 1.000. */
function phase3(x: number): number {
  const r = round3((((x % 1) + 1) % 1));
  return r >= 1 ? 0 : r;
}

/**
 * The child phases whose step from `parent` passes the floor: a step from {@link CHAIN_LAG_MIN_STEP} to 1/4 inclusive,
 * which, the step being read modulo half a cycle, is two windows a half cycle apart. Each is carried into [0, 1) and
 * split where it crosses the cycle's end, so every window printed is one an author can type.
 */
export function chainLagWindows(parent: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const half of [0, 0.5]) {
    const lo = phase3(parent + half + CHAIN_LAG_MIN_STEP);
    const hi = phase3(parent + half + 0.25);
    if (lo <= hi) out.push([lo, hi]);
    else out.push([lo, 1], [0, hi]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * Issue #580: the detail of a step refusal. The step alone ("-0.230") read as advice to raise the phase or flip the
 * amplitude's sign, neither of which moves it until the phase has gone half a cycle; so the line says the raw phases
 * it read, that the step is their difference folded into (-1/4, 1/4] (a sine's sign is half a cycle, so a sign flip
 * does not change it), and the child phases that would pass for this parent.
 */
export function chainStepDetail(e: Pick<ChainEdge, 'parent' | 'child' | 'step' | 'parentPhase' | 'childPhase'>): string {
  const windows = chainLagWindows(e.parentPhase)
    .map(([lo, hi]) => (hi === 1 ? `[${fmt3(lo)}, 1)` : `[${fmt3(lo)}, ${fmt3(hi)}]`))
    .join(' or ');
  return (
    `phase step ${fmt3(e.step)} cycle(s); >= ${CHAIN_LAG_MIN_STEP} is required — a link must lag the one above it. ` +
    `Phases read: "${e.parent}" ${fmt3(phase3(e.parentPhase))}, "${e.child}" ${fmt3(phase3(e.childPhase))} (a negative amplitude is read as amplitude > 0 at phase + 0.5); ` +
    `the step is their difference, ${fmt3(phase3(e.childPhase - e.parentPhase))}, folded into (-1/4, 1/4] cycle, since a sine's sign is half a cycle — so flipping an amplitude's sign does not change it. ` +
    `To pass, the child's phase is the parent's + ${CHAIN_LAG_MIN_STEP} to + 0.25, modulo 0.5: here a "${e.child}" phase in ${windows} (its "phase", or the "lag" on the chain track)`
  );
}

/** The scene file's `rests` parts as `CHAIN_LAG` reads them (issue #245), and the file they were read from. */
export interface ChainRests {
  path: string;
  rests: readonly string[];
}

export const NO_CHAIN_RESTS: ChainRests = { path: '', rests: [] };
