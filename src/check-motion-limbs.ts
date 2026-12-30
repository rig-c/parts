import { checkRow } from './checkrow.ts';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toBoneLocal } from './coords.ts';
import { capBox, inDisc } from './limbs.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { PartRecord, PartsFile } from './parts.ts';
import { turnTwin } from './turn.ts';
import { alphaComposite } from './raster/composite.ts';
import { newRaster, type Raster } from './raster/types.ts';
import { type ScaleTranslate } from './raster/warp.ts';
import { edgeLength } from './length.ts';
import type { StageBox, FrameSet } from './check.ts';
import { SEAM_MEAN_BAR, SEAM_PX_BAR, SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, STILL_DURATION, isRecord, seamFigures, round3, round6, seamRigPxText, seamFails } from './check-motion-frames.ts';
import { LIMB_LINE, SWEEP_LINE } from './check-motion-bars.ts';
import { boundBones, sameViewport } from './check-motion-geometry.ts';

// ---------------------------------------------------------------------------
// a limb segment rides one bone (issue #349)
// ---------------------------------------------------------------------------

/**
 * `LIMB_ONE_BONE` (issue #349): every part a `config.limbs` segment made —
 * `parts.json`'s records that carry `limb` — is bound in `rig.json` to its
 * limb bone alone, with weight 1: a region on a slot whose bone is that bone,
 * or a mesh whose every weight names it. An explicit hybrid band instead
 * requires both recorded adjacent carriers and no third bone (issue #399). A bend is a rotation at the joint,
 * never a deformed mesh, and a second bone is the pin (a puff held by the
 * chest) or the noodle (a forearm blended along a chain) the cut retires.
 * Under `config.turn` a part rides the leaf twin of its bone
 * (`turnTwin`), an identity child, and the twin counts as the bone. Read off
 * `rig.json` and `parts.json` alone: nothing is rendered. Written only when
 * `parts.json` holds a limb part, so a check with none writes what it wrote.
 * The name is {@link LIMB_LINE}.
 */

/** One limb part's row of the line. */
export interface LimbRow {
  part: string;
  limb: string;
  bone: string;
  status: 'PASS' | 'FAIL';
  /** The bones outside the permitted carriers, in rig.json's order; empty on a PASS. */
  others: string[];
  /** Additional carriers declared by this part's contour regions in mesh_report.json. */
  region_bones?: string[];
}

/** `check.json`'s `LIMB_ONE_BONE`. */
export interface LimbLine {
  status: 'PASS' | 'FAIL';
  parts: LimbRow[];
}

export function rigTurnTwin(part: string, bone: string): string {
  const colon = part.indexOf(':');
  if (colon < 0) return turnTwin(part, bone);
  const prefix = part.slice(0, colon + 1);
  const stem = part.slice(colon + 1);
  const boneStem = bone.startsWith(prefix) ? bone.slice(prefix.length) : bone;
  return `${prefix}${turnTwin(stem, boneStem)}`;
}

/** The line from parts.json's limb records and rig.json's slots and skins; each FAIL row adds one `CHECK_LIMB_ONE_BONE` problem naming the part and every second bone. Null when no part is a limb's. */
export function limbLine(parts: PartsFile, rig: Record<string, unknown>, problems: Problem[], meshReport: unknown = []): LimbLine | null {
  const limbParts = parts.parts.filter((p) => p.limb !== undefined);
  if (limbParts.length === 0) return null;
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const rows: LimbRow[] = limbParts.map((p) => {
    const l = p.limb as NonNullable<PartRecord['limb']>;
    const regionBones = l.band === undefined && Array.isArray(meshReport)
      ? [...new Set(meshReport.filter(isRecord).filter(row => row.part === p.name && row.mode === 'contour')
        .flatMap(row => Array.isArray(row.regions) ? row.regions.filter(isRecord) : [])
        .flatMap(region => typeof region.bone === 'string' && region.bone.length > 0 ? [region.bone] : []))]
      : [];
    const own = new Set([l.bone, rigTurnTwin(p.name, l.bone), ...regionBones.flatMap(bone => [bone, rigTurnTwin(p.name, bone)]), ...(l.band === undefined ? [] : [l.band.upper, rigTurnTwin(p.name, l.band.upper)])]);
    const slot = slots.find((sl) => sl.name === p.name);
    const bound = slot === undefined ? new Set<string>() : boundBones(rig, p.name);
    const others = [...bound].filter((b) => !own.has(b));
    const fail = others.length > 0 || bound.size === 0 || (l.band !== undefined && (![l.bone, rigTurnTwin(p.name, l.bone)].some((b) => bound.has(b)) || ![l.band.upper, rigTurnTwin(p.name, l.band.upper)].some((b) => bound.has(b))));
    if (fail) {
      problems.push({
        code: `CHECK_${LIMB_LINE}`,
        object: `limb part "${p.name}" (config.limbs.${l.name} segment ${l.segment}, bone "${l.bone}")`,
        detail:
          l.band !== undefined
            ? `binds [${[...bound].join(', ')}]; the band requires both "${l.band.upper}" and "${l.bone}" and no other carrier — re-run rig with the recorded joint band`
            : bound.size === 0
            ? `is bound to no bone in rig.json (no slot of its name, or no attachment); its one bone "${l.bone}", with weight 1, is required`
            : regionBones.length > 0
            ? `is weighted to ${others.map(b => `"${b}"`).join(', ')}; only segment bone "${l.bone}" (or its turn twin) and this part's declared contour region bones [${regionBones.join(', ')}] are permitted`
            : `is weighted to ${others.map((b) => `"${b}"`).join(', ')} besides "${l.bone}"; a limb part rides its one bone with weight 1 — a bend is a rotation at the joint, never a deformed mesh — so a region on "${l.bone}" (config.regions.${p.name}), or a mesh whose segments name "${l.bone}" alone, is required`,
      });
    }
    return { ...checkRow('LIMB_ONE_BONE.parts', 'part', fail, [p.name]), part: p.name, limb: l.name, bone: l.bone, status: fail ? 'FAIL' : 'PASS', others, ...(regionBones.length === 0 ? {} : { region_bones: regionBones }) };
  });
  return { status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS', parts: rows };
}

// ---------------------------------------------------------------------------
// the seam over a joint's declared range (issue #360; the rule is {@link SWEEP_LINE}'s)
// ---------------------------------------------------------------------------

/** The sweep's copy, builds and renders, under `--out`; removed before the stage returns. */
export const SWEEP_SCRATCH = '_sweep';

/** The transparent margin round an underlay image, as `src/rig.ts` gives every part image (its `PAD`), so its edge is sampled against transparency. */
const UNDER_PAD = 4;

/** One joint the line poses: the lower segment's part and its limb record. */
export interface SweepJoint {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  /** The lower segment's bone: the one the bend turns. */
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: the cap's record says `shape: "disc"` or `"ball"` — the disc is held to no pixel uncovered ({@link sweepLine}). */
  shape?: 'disc' | 'ball';
  /** Issue #557: the upper segment's bone (the limb record one segment up), whose direction the contour step is read across; null when parts.json has none. */
  upperBone?: string | null;
  /** Issue #557: the cap's record carries `short_px` — the step is then written into check.json ({@link SweepPose}). */
  short?: { left: number; right: number };
}

/** Every limb record in `parts.json` that declares a `range`, in `parts.json`'s order. */
export function sweepJoints(parts: PartsFile): SweepJoint[] {
  const out: SweepJoint[] = [];
  for (const p of parts.parts) {
    const l = p.limb;
    if (l === undefined || l.range === undefined || (l.cap === undefined && l.hybrid === undefined) || l.joint === undefined) continue;
    const up = parts.parts.find((q) => q.limb?.name === l.name && q.limb.segment === l.segment - 1)?.limb?.bone ?? null;
    const geometry = l.cap ?? l.hybrid as NonNullable<typeof l.hybrid>;
    out.push({
      part: p.name,
      limb: l.name,
      segment: l.segment,
      joint: l.joint,
      bone: l.bone,
      range: [l.range[0], l.range[1]],
      at: [...geometry.at],
      radius: geometry.radius,
      ...(l.cap?.shape === undefined ? {} : { shape: l.cap.shape }),
      upperBone: up,
      ...(l.cap?.short_px === undefined ? {} : { short: { left: l.cap.short_px.left, right: l.cap.short_px.right } }),
    });
  }
  return out;
}

/** The angles a joint is posed at: the range's two ends and its middle, `[min, (min + max) / 2, max]`, each once, in that order. */
export function sweepAngles(range: readonly [number, number]): number[] {
  const out: number[] = [];
  for (const a of [range[0], (range[0] + range[1]) / 2, range[1]]) if (!out.includes(a)) out.push(a);
  return out;
}

/** The animation one joint at one angle is posed by on the copy. */
export function sweepAnimationName(part: string, degrees: number): string {
  return `seam over range ${part} ${degrees}`;
}

/** The underlay slot of a joint's lower part: `<part>_under`, with one more `_` for each name the rig already holds. */
export function underlaySlotName(part: string, taken: ReadonlySet<string>): string {
  let n = `${part}_under`;
  while (taken.has(n)) n += '_';
  return n;
}

/**
 * The joint's own art at rest (see {@link SWEEP_LINE}): the limb's parts —
 * every `parts.json` record whose `limb.name` is the joint's limb — composited
 * at their boxes in `parts.json`'s order over a transparent canvas, and of that
 * each pixel that, with its eight neighbours, lies inside the cap's disc
 * ({@link inDisc}) at alpha 255, cropped to the cap's box ({@link capBox})
 * and padded by {@link UNDER_PAD}. `box` is the padded image's place in rig
 * px, `px` the pixels it holds.
 */
export function sweepUnderlay(parts: PartsFile, image: (name: string) => Raster, j: SweepJoint): { box: [number, number, number, number]; image: Raster; px: number } {
  const [W, H] = parts.rig_size;
  let canvas = newRaster(W, H);
  for (const p of parts.parts) if (p.limb?.name === j.limb) canvas = alphaComposite(canvas, image(p.name), p.x, p.y);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && inDisc(j.at, j.radius, x, y) && canvas.data[(y * W + x) * 4 + 3] === 255;
  const [bx, by, bw, bh] = capBox(j.at, j.radius);
  const out = newRaster(bw + 2 * UNDER_PAD, bh + 2 * UNDER_PAD);
  let px = 0;
  for (let y = by; y < by + bh; y++) {
    for (let x = bx; x < bx + bw; x++) {
      let inner = true;
      for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1 && inner; dx++) inner = solid(x + dx, y + dy);
      if (!inner) continue;
      const s = (y * W + x) * 4;
      out.data.set(canvas.data.subarray(s, s + 4), ((y - by + UNDER_PAD) * out.width + (x - bx + UNDER_PAD)) * 4);
      px++;
    }
  }
  return { box: [bx - UNDER_PAD, by - UNDER_PAD, out.width, out.height], image: out, px };
}

/** Why a joint is not read, or null when it is: its bone is not in rig.json with a parent, no slot of rig.json shows one of its limb's parts, or its disc holds no opaque art. */
export function sweepUnread(j: SweepJoint, rig: Record<string, unknown>, limbSlots: readonly string[], underPx: number): string | null {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const own = bones.find((b) => b.name === j.bone);
  if (own === undefined || typeof own.parent !== 'string' || own.parent === '') return `"${j.bone}" is not a bone of rig.json with a parent, so there is no bone the joint's art can stay on while it turns`;
  if (limbSlots.length === 0) return `no slot of rig.json shows a part of limb "${j.limb}", so there is no limb to draw the joint's art under`;
  if (underPx === 0) return `the disc of radius ${j.radius} px about [${j.at.join(', ')}] holds no pixel of limb "${j.limb}"'s parts at rest that is opaque (alpha 255) with its eight neighbours, so a gap the bend opens cannot be seen against the joint's art`;
  return null;
}

/** The setup pose's world transform of every bone `rig.json` declares (rigc's `computeExactFrameTransforms`, through `src/coords.ts`). */
export function setupWorld(rig: Record<string, unknown>): Map<string, BoneTransform> {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const posable: Parameters<typeof computeExactFrameTransforms>[0][number][] = bones.map((b) => ({
    name: String(b.name),
    ...(typeof b.parent === 'string' && b.parent !== '' ? { parent: b.parent } : {}),
    ...Object.fromEntries((['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const).filter((k) => typeof b[k] === 'number').map((k) => [k, b[k] as number])),
    ...(typeof b.inherit === 'string' ? { inherit: b.inherit } : {}),
  }));
  return computeExactFrameTransforms(posable);
}

/**
 * Issue #557: the direction the contour step is read across — the upper
 * segment's, from its bone's origin to the joint's bone's origin at the setup
 * pose (the first of the two directions `src/limbs.ts` `jointLine` sums), as a
 * unit vector in rig px, y down: the Spine world's difference with its y
 * turned. The upper segment does not move while the joint bends, so lines
 * across it are the same lines at every pose. Null when either bone is not in
 * `rig.json` or the two origins coincide.
 */
export function sweepAxis(rig: Record<string, unknown>, j: Pick<SweepJoint, 'bone' | 'upperBone'>): [number, number] | null {
  if (j.upperBone === undefined || j.upperBone === null) return null;
  const world = setupWorld(rig);
  const up = world.get(j.upperBone);
  const me = world.get(j.bone);
  if (up === undefined || me === undefined) return null;
  const dx = me.worldX - up.worldX;
  const dy = up.worldY - me.worldY;
  const l = edgeLength(dx, dy);
  return l === 0 ? null : [dx / l, dy / l];
}

/** Issue #557: how far the contour step's lines run out from the axis, in cap radii — past the limb's edge on either side, which lies at one radius. */
export const STEP_REACH_RADII = 2;

/**
 * Issue #557: the contour step at a bent pose — the step the eye sees in the
 * limb's outline where the cut meets it. On the frame `image` (rigc's render,
 * over `background`), lines across the limb perpendicular to `axis` (rig px,
 * unit, y down) at every frame pixel along it from one cap radius before the
 * joint line to one radius past it; on each, from the axis outward on each
 * side, the silhouette's extent: the distance, in rig px, of the first sample
 * whose largest channel lies within {@link SEAM_PX_LEVEL} of the background
 * (samples one frame pixel apart, out to {@link STEP_REACH_RADII} radii; a
 * sample is the frame pixel `map` carries the rig point onto, nearest). The
 * step on a side is the largest change in that extent between two adjacent
 * lines, to 3 places. `left` is the side the cap's `short_px` calls left
 * (across the axis at or above 0, `src/limbs.ts` `jointOffsets`), `right` the
 * other. A straight full limb reads about one frame pixel — the sampling's
 * own; a notch the bend opens in the outline reads its depth.
 */
export function contourStep(image: Raster, background: readonly number[], map: ScaleTranslate, at: readonly [number, number], axis: readonly [number, number], radius: number): { left: number; right: number } {
  const d = 1 / map.sx;
  const across: [number, number] = [-axis[1], axis[0]];
  const solid = (px: number, py: number): boolean => {
    const fx = Math.round(map.sx * (px - 0.5) + map.tx);
    const fy = Math.round(map.sy * (py - 0.5) + map.ty);
    if (fx < 0 || fy < 0 || fx >= image.width || fy >= image.height) return false;
    const o = (fy * image.width + fx) * 4;
    return Math.max(Math.abs(image.data[o] - background[0]), Math.abs(image.data[o + 1] - background[1]), Math.abs(image.data[o + 2] - background[2])) > SEAM_PX_LEVEL;
  };
  const along = Math.floor(radius * map.sx);
  const out = Math.ceil(STEP_REACH_RADII * radius * map.sx);
  const extent = (k: number, side: 1 | -1): number => {
    const cx = at[0] + k * d * axis[0];
    const cy = at[1] + k * d * axis[1];
    let m = 0;
    while (m <= out && solid(cx + side * m * d * across[0], cy + side * m * d * across[1])) m++;
    return m * d;
  };
  const step = (side: 1 | -1): number => {
    let best = 0;
    let prev = extent(-along, side);
    for (let k = -along + 1; k <= along; k++) {
      const e = extent(k, side);
      best = Math.max(best, Math.abs(e - prev));
      prev = e;
    }
    return round3(best);
  };
  return { left: step(1), right: step(-1) };
}

/**
 * The throwaway copy (see {@link SWEEP_LINE}): `rig` with one underlay slot per
 * read joint — a region on the parent of the joint's bone, centred on its box
 * and turned back by that bone's world rotation so it is drawn upright, as
 * `src/rig.ts` places a region (rig-c's frames, through `src/coords.ts`) —
 * just before the first slot of the joint's limb; `motion` with its
 * animations replaced by one per read joint and angle, a `rotate` key on the
 * joint's bone held from 0 to the still's duration. `read[i]` is joint `i`'s
 * underlay, or null when it is not read; `files` the names, less `.png`, the
 * images directory already holds, which a slot's name avoids as it avoids the
 * slots ({@link underlaySlotName}). Returns the copy, the underlay slots (for
 * `--hide`) and their images, each named `<slot>.png`.
 */
export function sweepCopy(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  joints: readonly SweepJoint[],
  read: ReadonlyArray<{ box: [number, number, number, number]; image: Raster } | null>,
  limbSlots: (limb: string) => string[],
  stage: StageBox,
  rigH: number,
  files: ReadonlySet<string> = new Set(),
  charScale = 1,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; slots: string[]; images: Array<[string, Raster]> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const world = setupWorld(rig);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map((s) => ({ ...s }));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin: Record<string, unknown> = { ...(isRecord(skins.default) ? skins.default : {}) };
  const taken = new Set([...slots.map((s) => String(s.name)), ...files]);
  const added: string[] = [];
  const images: Array<[string, Raster]> = [];
  const animations: Record<string, unknown> = {};
  joints.forEach((j, i) => {
    const u = read[i];
    if (u === null) return;
    const parent = String((bones.find((b) => b.name === j.bone) as Record<string, unknown>).parent);
    const m = world.get(parent) as BoneTransform;
    const name = underlaySlotName(j.part, taken);
    taken.add(name);
    const [x, y] = toBoneLocal(m, stage.x + charScale * (u.box[0] + u.box[2] / 2), stage.y + charScale * cropToSpineY(u.box[1] + u.box[3] / 2, rigH));
    const turn = normaliseDegrees(-m.worldRotation);
    const scaled = charScale === 1 ? {} : { scaleX: charScale, scaleY: charScale };
    const safeFile = `${name.replaceAll(':', '.')}.png`;
    skin[name] = { [name]: turn === 0 ? { image: safeFile, x, y, ...scaled } : { image: safeFile, x, y, rotation: turn, ...scaled } };
    const mine = new Set(limbSlots(j.limb));
    slots.splice(slots.findIndex((s) => mine.has(String(s.name))), 0, { name, bone: parent, attachment: name });
    added.push(name);
    images.push([safeFile, u.image]);
    for (const a of sweepAngles(j.range)) {
      animations[sweepAnimationName(j.part, a)] = { duration: STILL_DURATION, loop: false, tracks: [{ bone: j.bone, property: 'rotate', keys: [{ t: 0, v: [a] }, { t: STILL_DURATION, v: [a] }] }] };
    }
  });
  return { rig: { ...rig, slots, skins: { ...skins, default: skin } }, motion: { ...motion, animations }, slots: added, images };
}

/** One pose of a joint: the angle from rest and the rest-pose seam's figures read there ({@link SWEEP_LINE}). */
export interface SweepPose {
  degrees: number;
  status: 'PASS' | 'FAIL';
  mean: number;
  px_over_40: number;
  px_over_80: number;
  rig_px_over_40: number;
  /**
   * Issue #557, written only for a joint whose cap record carries `short_px`:
   * the contour step at this pose ({@link contourStep}), rig px, per side of
   * the limb. A reading, never a bar; a full cap's row prints it and writes
   * what it wrote.
   */
  step_px?: { left: number; right: number };
}

/** One joint's row: its limb record, its disc, how many of the joint's own art pixels the disc holds, and each pose — or, not read, why. */
export interface SweepRow {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: written only for a joint whose cap is `cap_shape: "disc"` or `"ball"`, held to no pixel over the level in its disc. */
  shape?: 'disc' | 'ball';
  under_px: number;
  status: 'PASS' | 'FAIL';
  poses: SweepPose[];
  unread?: string;
}

/** `check.json`'s `SEAM_OVER_RANGE`: the frame scale the counts are divided by (null when no joint was read), the physics constraints left out, the bar, and one row per joint. */
export interface SweepLine {
  status: 'PASS' | 'FAIL';
  frame_scale: number | null;
  physics_left_out: number;
  bar: { mean: number; rig_px_over_40: number; level: number };
  joints: SweepRow[];
}

/**
 * The line from the renders: `frames(animation)` gives the pose's two frame
 * sets, with the joints' art under the limb (`under`) and without it (`bare`).
 * Every set is on one grid over one background, or the line is refused
 * (`CHECK_SEAM_OVER_RANGE`): the figures compare them pixel for pixel. Each
 * pose that fails {@link seamFails}, and each joint not read, adds one
 * `CHECK_SEAM_OVER_RANGE` problem naming the joint and the angle.
 */
export function sweepLine(
  joints: readonly SweepJoint[],
  underPx: readonly number[],
  unread: ReadonlyArray<string | null>,
  frames: (animation: string) => { under: FrameSet; bare: FrameSet },
  physicsLeftOut: number,
  problems: Problem[],
  step: (j: SweepJoint, bare: FrameSet) => { left: number; right: number } | null = () => null,
  printed: Map<string, { left: number; right: number }> = new Map(),
  charScale = 1,
): SweepLine {
  const seen: { grid: FrameSet | null } = { grid: null };
  const rows: SweepRow[] = joints.map((j, i) => {
    const object = (at: string): string => `joint "${j.joint}" (config.limbs.${j.limb} segment ${j.segment}, part "${j.part}", bone "${j.bone}") ${at}`;
    const head = { part: j.part, limb: j.limb, segment: j.segment, joint: j.joint, bone: j.bone, range: j.range, at: j.at, radius: j.radius, ...(j.shape === undefined ? {} : { shape: j.shape }), under_px: underPx[i] };
    const why = unread[i];
    if (why !== null) {
      problems.push({ code: `CHECK_${SWEEP_LINE}`, object: object(`over its range [${j.range.join(', ')}]`), detail: `is not read: ${why}; a joint not read is not a pass` });
      return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', false, [j.part]), status: 'FAIL', poses: [], unread: why };
    }
    const poses: SweepPose[] = sweepAngles(j.range).map((a) => {
      const { under, bare } = frames(sweepAnimationName(j.part, a));
      for (const s of [under, bare]) {
        const first: FrameSet = seen.grid ?? s;
        if (!sameViewport(first.viewport, s.viewport) || first.background.join(',') !== s.background.join(',')) {
          refuseIfAny([
            {
              code: `CHECK_${SWEEP_LINE}`,
              object: `the render of "${sweepAnimationName(j.part, a)}"${s === under ? '' : ' with the underlays hidden'}`,
              detail: `is on ${JSON.stringify(s.viewport)} over ${JSON.stringify(s.background)}; the sweep's first render is on ${JSON.stringify(first.viewport)} over ${JSON.stringify(first.background)}, and the two renders of a pose are compared pixel for pixel`,
            },
          ]);
        }
        seen.grid = first;
      }
      const vp = bare.viewport;
      const f = seamFigures(under.frames[0].image, bare.frames[0].image, { x: 0, y: 0, width: vp.pixelWidth, height: vp.pixelHeight }, vp, bare.background, { sx: 1, sy: 1, tx: 0, ty: 0 });
      const mean = round3(f.mean);
      const scale = round6(charScale * vp.scale);
      // Issues #360 and #598: a disc or ball cap promises the disc covered at every pose, so one pixel over the level there is a FAIL of its own.
      const discFail = j.shape !== undefined && f.over40 > 0 && !seamFails(mean, f.over40, scale);
      const fail = seamFails(mean, f.over40, scale) || discFail;
      if (discFail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, mean |d| ${mean}/255, against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `the cap is cap_shape "${j.shape}", which promises the disc covered at every pose${j.shape === 'ball' ? ', on both sides of the joint line' : ''} — no pixel of it over ${SEAM_PX_LEVEL}, under the rest-pose seam's bar as well — and the bend shows what lies behind the limb there: a cap pixel the art did not give ("limb cap:" counts them as missing), or a pixel cleared from "${j.part}" after assemble wrote it`,
        });
      } else if (fail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `mean |d| ${mean}/255 and ${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, ${seamRigPxText(f.over40, scale)} rig px (the count / s²), against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required, the rest-pose seam's bar — the bend uncovers the joint, and a cap that covers the turn (the limb's art within that radius on the upper side of the joint line, carried by "${j.part}") keeps it covered`,
        });
      }
      // Issue #557: the contour step on the bent frame — a reading, recorded only where the cap is short.
      const st = step(j, bare);
      if (st !== null) printed.set(`${j.part} ${a}`, st);
      return { ...checkRow('SEAM_OVER_RANGE.joints[].poses', 'part', fail, [j.part]), degrees: a, status: fail ? 'FAIL' : 'PASS', mean, px_over_40: f.over40, px_over_80: f.over80, rig_px_over_40: Number(seamRigPxText(f.over40, scale)), ...(st === null || j.short === undefined ? {} : { step_px: st }) };
    });
    return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', poses.some(p => p.status === 'FAIL'), [j.part]), status: poses.some((p) => p.status === 'FAIL') ? 'FAIL' : 'PASS', poses };
  });
  const g = seen.grid;
  return {
    status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS',
    frame_scale: g === null ? null : round6(charScale * g.viewport.scale),
    physics_left_out: physicsLeftOut,
    bar: { mean: SEAM_MEAN_BAR, rig_px_over_40: SEAM_PX_BAR, level: SEAM_PX_LEVEL },
    joints: rows,
  };
}
