/**
 * Limbs cut at their joints (issue #349): the geometry `assemble` cuts a
 * declared limb's layer by, and the cap each lower segment carries past its
 * joint. Pure arithmetic on rig pixels (y down, origin top-left, the space of
 * `parts.json` and of `config.bones`); no clock, no randomness.
 *
 * - **Where a bone is.** A single bone sits at its `at` and ends at its `tip`
 *   (no tip: no end); a chain's link `k` sits at `points[k]` and ends at
 *   `points[k + 1]`, the last link at `tip` ({@link bonePlaces}).
 * - **Which limb a pixel belongs to.** Every pixel of a part a limb takes
 *   goes to one limb: the one whose polyline — its segments' bone origins in
 *   order, then the last bone's end when it has one — passes nearest the
 *   pixel's centre, by squared Euclidean distance to the polyline's pieces; a
 *   tie goes to the limb `config.limbs` declares first ({@link nearestLimb}).
 *   Two legs in one `legwear` layer are split this way, with no polygon.
 * - **The joint line.** The joint between segments `k − 1` and `k` is the
 *   origin of segment `k`'s bone. Its line runs through that point,
 *   perpendicular to the limb's axis there: the sum of the unit directions of
 *   the upper bone (its origin to the joint) and the lower bone (the joint to
 *   its end, when it has one; the upper's alone when it has none) — on a
 *   straight limb the plain perpendicular, on a bent one the bisector
 *   ({@link jointLine}). A pixel is past the line when its centre's dot
 *   product with the axis, from the joint, is above 0; a centre on the line
 *   stays on the upper side.
 * - **Which segment a pixel belongs to.** Among the consecutive segments of a
 *   limb that take one part, a pixel starts on the first and moves down one
 *   segment for each joint line it is past, in order, stopping at the first it
 *   is not past ({@link segmentOf}). A segment whose part is not the previous
 *   segment's takes its limb's share of its own part whole: no line is cut
 *   between two layers (the shin's legwear and the foot's footwear).
 * - **The limb's width at a joint.** The pixels of the limb's art (alpha above
 *   8, both segments' parts) whose centre lies within half a pixel of the
 *   joint line, read along the line: the run of them through the joint — the
 *   pixel nearest the joint must lie within 1 px of it, and the run grows while
 *   neighbours along the line are at most 1.5 px apart (a diagonal line's
 *   centres are up to sqrt(2) apart) — from its first to its last, plus one
 *   pixel ({@link limbWidth}). The cap's radius is half of it.
 * - **The cap.** The pixels whose centre lies within the radius of the joint
 *   and on the upper side of its line, inside the box
 *   {@link capBox} prints: the overlap the lower segment carries so a bend
 *   shows no gap. The tool invents none of them: each is the config's cap
 *   image's where that image is not transparent, else the layer's where the
 *   limb has art there, else missing — counted, and named in the limb line.
 * - **`cap_shape: "disc"`** (issue #360, items 10 and 12; opt-in on the
 *   segment below the joint). The radius is the limb's half-width about the
 *   joint, not half its width: the distance from the joint to the nearer end
 *   of the same run along the joint line, each end half a pixel past its
 *   centre ({@link halfWidthAbout}) — so the disc lies on the limb's art
 *   across the line however far off the run's middle the bone sits. The cap
 *   takes, after the image's and the layer's, the upper segment's art at a
 *   pixel the lower's layer has none of: the whole half-disc comes from the
 *   art. The upper piece's corner at the cut is kept where it is: on a joint
 *   off the limb's middle, a corner trimmed to the disc leaves a notch at
 *   rest when nothing takes it, or a stub out of the bent lower piece's
 *   outline when the lower takes it (issue #360, unit B's sheets).
 * - **`cap_shape: "ball"`** (issue #579; opt-in on the segment below the
 *   joint). The disc of `"disc"` — the same radius, its upper half filled as
 *   `"disc"` fills it — and its half past the cut as well: a pixel there
 *   whose centre lies within the radius is written into the lower piece from
 *   the cap image only where the piece's own pixel is transparent (alpha 0,
 *   the reading the upper half gives a layer's pixel and the image's), kept
 *   where the piece paints one, and missing where the image gives none. A
 *   hinge whose painting shows a notch beside the joint turns on a whole disc
 *   about its pivot, which a turn maps onto itself; no pixel the lower layer
 *   paints changes.
 * - **`edge: "feather"`** (issue #360, item 9; opt-in on the segment below the
 *   joint). The overlap band is the disc about the joint that the lower
 *   piece covers at every turn ({@link coveredRadius}: the cap's disc, less
 *   any pixel the cap is missing and a bilinear sample's reach). Inside it,
 *   on the upper side of the line, the upper piece's alpha is scaled by
 *   {@link featherWeight}: 0 on the line, 1 on the band's arc. The band fades
 *   out across its width over art that stays opaque under it at any angle,
 *   so at rest the two pieces composite to what they did and a bend never
 *   shows through it what lies behind the limb.
 * - **`cut_band: N`** (issue #360, item 14; opt-in on the segment below a
 *   joint between two segments that take one part). The cut is placed, not
 *   moved by hand: of the lines parallel to the joint line at whole-pixel
 *   offsets `-N .. N` along the axis, the one that crosses the fewest stroke
 *   pixels ({@link placeCut}). A line crosses the pixels a joint line runs
 *   through, as {@link limbRun} reads them: the limb's art whose centre lies
 *   within half a pixel of it, across the run of art through its point. A
 *   **stroke pixel** is one of those, over the whole band, whose luma (the
 *   integer BT.601 `(299 R + 587 G + 114 B + 500) / 1000` truncated, the
 *   luma `recompositeErrorMap` in `src/assemble.ts` reads) is at or below the
 *   Otsu split of their luma histogram ({@link otsuDarkMax}: the dark class
 *   of the two that maximise the between-class variance). The split is
 *   derived from the band's own art and no number is typed: art of one luma
 *   has no split and so no stroke. A tie goes to the line nearer the joint,
 *   then to the one on the upper side, so with no stroke in the band the
 *   joint line itself is chosen. The bone does not move: the joint, the
 *   cap's disc and the limb's width stay where the bone's origin puts them;
 *   only the line that splits the pixels between the two pieces moves, and
 *   the cap takes the disc's pixels on the upper side of that line.
 * - **Overlapping hands** (issue #400, {@link assignOverlappingHands}). When
 *   two forearm segments (`joint: "elbow"`, with a wrist end) share a part,
 *   each hand's keypoint region is the disc of radius half its forearm's
 *   length (`L / 2`) about its wrist, and its cuff is the line across the
 *   forearm at `L - L / 2 = L / 2` from the elbow, where that disc meets the
 *   bone's axis. When the two hand discs overlap, the overlapping hand region
 *   goes to the front piece (the limb `config.limbs` declares later, which
 *   `limbOrder` draws in front) in one piece, and the back piece ends at its
 *   cuff; any 4-connected island on a forearm piece that leaves its own hand's
 *   keypoint region is transferred to the other forearm piece, so no slivers
 *   are cut out of the front hand for the back arm.
 * - **Crossed limbs** (issue #446, {@link limbCrossing},
 *   {@link assignCrossedLimbs}). When two limbs share a part and cross in an X,
 *   the covering limb may declare `split` (`line` or `edge: "painting"`):
 *   under `line`, rays from the covering limb's bone polyline split pixels at
 *   the declared polyline (and its matching half-width on the opposite side
 *   when one edge is given); under `edge: "painting"`, each ray from the
 *   covering limb's bone polyline walks outward through the covering limb's
 *   interior fill and stops at the outer edge of its dark stroke (`luma <=` the
 *   part's Otsu split) or transparent silhouette. Without `split`,
 *   {@link nearestLimb} stays as it was and `propose`'s `LINT` names the
 *   crossing.
 */
import type { BoneEntry, Limb } from './config.ts';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import { edgeLength } from './length.ts';
import { pyRound } from './round.ts';
import { KEYPOINT_NAMES, type KeypointName, type PosePoints } from './skeleton.ts';
import type { Pt } from './limbs-geometry.ts';

export * from './limbs-geometry.ts';
export * from './limbs-overlap.ts';

/** A bone's origin and, when it has one, its end, in rig px. */
export interface BonePlace {
  at: Pt;
  end: Pt | null;
}

/** Where every bone `bones` declares sits and ends (module comment). */
export function bonePlaces(bones: readonly BoneEntry[], tips?: Readonly<Record<string, readonly [number, number]>>): Map<string, BonePlace> {
  const out = new Map<string, BonePlace>();
  for (const b of bones) {
    if ('chain' in b) {
      b.points.forEach((p, k) => out.set(`${b.chain}${k}`, { at: [p[0], p[1]], end: k + 1 < b.points.length ? [b.points[k + 1][0], b.points[k + 1][1]] : [b.tip[0], b.tip[1]] }));
    } else out.set(b.name, { at: [b.at[0], b.at[1]], end: b.tip === undefined ? null : [b.tip[0], b.tip[1]] });
  }
  // Explicit alternate endpoints overlay the already placed bones. Origins and
  // following chain-link joints stay where the existing pose put them.
  const problems: Problem[] = [];
  for (const [bone, tip] of Object.entries(tips ?? {})) {
    const place = out.get(bone);
    const validPoint = Array.isArray(tip) && tip.length === 2 && Object.hasOwn(tip, 0) && Object.hasOwn(tip, 1) && Number.isFinite(tip[0]) && Number.isFinite(tip[1]);
    if (place === undefined) problems.push({ code: 'ASSEMBLE_ALT_TIP_NAME', object: `alternate tips.${bone}`, detail: `names "${bone}", which the supplied bones do not declare` });
    if (!validPoint) problems.push({ code: 'ASSEMBLE_ALT_TIP_POINT', object: `alternate tips.${bone}`, detail: 'requires a finite [x, y] endpoint in rig-crop pixels' });
    if (place !== undefined && validPoint) out.set(bone, { at: place.at, end: [tip[0], tip[1]] });
  }
  refuseIfAny(problems);
  return out;
}

/**
 * Issue #476: pose `bones` (in rig pixels, y down) so every bone named in
 * `drawn` takes that world angle (in Spine degrees, CCW, y up) while keeping
 * its base length and parent-to-child joint offsets. Used by `assemble` when
 * an alternate set covers a limb chain at its own `drawn` angles, so `cutLimbs`
 * cuts the set's painting at the base's joints posed to `drawn`.
 */
export function poseBoneEntriesForDrawn(bones: readonly BoneEntry[], drawn: Readonly<Record<string, number>>): BoneEntry[] {
  if (Object.keys(drawn).length === 0) return [...bones];
  interface FlatNode {
    name: string;
    parent: string;
    at0: Pt;
    end0: Pt | null;
    theta0: number;
    length: number;
    inherit?: string;
  }
  const flat = new Map<string, FlatNode>();
  for (const b of bones) {
    if ('chain' in b) {
      b.points.forEach((p, k) => {
        const name = `${b.chain}${k}`;
        const parent = k === 0 ? b.parent : `${b.chain}${k - 1}`;
        const at0: Pt = [p[0], p[1]];
        const end0: Pt = k + 1 < b.points.length ? [b.points[k + 1][0], b.points[k + 1][1]] : [b.tip[0], b.tip[1]];
        const dx = end0[0] - at0[0];
        const dy = end0[1] - at0[1];
        const theta0 = (Math.atan2(-dy, dx) * 180) / Math.PI;
        const length = Math.sqrt(dx * dx + dy * dy);
        flat.set(name, { name, parent, at0, end0, theta0, length, inherit: b.link_inherit?.[name] });
      });
    } else {
      const at0: Pt = [b.at[0], b.at[1]];
      const end0: Pt | null = b.tip === undefined ? null : [b.tip[0], b.tip[1]];
      const dx = end0 === null ? 0 : end0[0] - at0[0];
      const dy = end0 === null ? 0 : end0[1] - at0[1];
      const theta0 = end0 === null ? 0 : (Math.atan2(-dy, dx) * 180) / Math.PI;
      const length = end0 === null ? 0 : Math.sqrt(dx * dx + dy * dy);
      flat.set(b.name, { name: b.name, parent: b.parent, at0, end0, theta0, length, inherit: b.inherit });
    }
  }
  const posed = new Map<string, { at: Pt; end: Pt | null; theta: number }>();
  const solve = (name: string): { at: Pt; end: Pt | null; theta: number } => {
    const cached = posed.get(name);
    if (cached !== undefined) return cached;
    const node = flat.get(name);
    if (node === undefined) return { at: [0, 0], end: null, theta: 0 };
    let at: Pt = [node.at0[0], node.at0[1]];
    let dParent = 0;
    const pNode = flat.get(node.parent);
    if (pNode !== undefined) {
      const pPosed = solve(node.parent);
      dParent = pPosed.theta - pNode.theta0;
      const rad = (dParent * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx0 = node.at0[0] - pNode.at0[0];
      const dy0 = node.at0[1] - pNode.at0[1];
      at = [pPosed.at[0] + dx0 * cos + dy0 * sin, pPosed.at[1] - dx0 * sin + dy0 * cos];
    }
    const inheritsRot = node.inherit !== 'noRotationOrReflection' && node.inherit !== 'onlyTranslation';
    const theta = drawn[name] !== undefined ? drawn[name] : node.theta0 + (inheritsRot ? dParent : 0);
    let end: Pt | null = null;
    if (node.end0 !== null) {
      const rad = (theta * Math.PI) / 180;
      end = [at[0] + node.length * Math.cos(rad), at[1] - node.length * Math.sin(rad)];
    }
    const res = { at, end, theta };
    posed.set(name, res);
    return res;
  };
  for (const name of flat.keys()) solve(name);
  return bones.map((b): BoneEntry => {
    if ('chain' in b) {
      const points = b.points.map((_, k): Pt => {
        const s = solve(`${b.chain}${k}`);
        return [s.at[0], s.at[1]];
      });
      const last = solve(`${b.chain}${b.points.length - 1}`);
      const tip: Pt = last.end === null ? [b.tip[0], b.tip[1]] : [last.end[0], last.end[1]];
      return { ...b, points, tip };
    }
    const s = solve(b.name);
    return {
      ...b,
      at: [s.at[0], s.at[1]],
      ...(b.tip === undefined || s.end === null ? {} : { tip: [s.end[0], s.end[1]] }),
    };
  });
}

/**
 * The limb bones a body-18 skeleton places (issues #465, #539): each bone's
 * origin keypoint and end keypoint. The one table `assemble` cuts an
 * alternate set at and the `rig` stage derives and weights from; a bone not
 * named here (a hand link `arm_r2`, a single `foot_r`) is placed from its
 * parent ({@link placeBoneEntriesForSkeleton}).
 */
export const SKELETON_LIMB_BONES: ReadonlyArray<readonly [string, KeypointName, KeypointName]> = [
  ['sleeve_r0', 'r_shoulder', 'r_elbow'],
  ['sleeve_r1', 'r_elbow', 'r_wrist'],
  ['arm_r0', 'r_shoulder', 'r_elbow'],
  ['arm_r1', 'r_elbow', 'r_wrist'],
  ['sleeve_l0', 'l_shoulder', 'l_elbow'],
  ['sleeve_l1', 'l_elbow', 'l_wrist'],
  ['arm_l0', 'l_shoulder', 'l_elbow'],
  ['arm_l1', 'l_elbow', 'l_wrist'],
  ['leg_r0', 'r_hip', 'r_knee'],
  ['leg_r1', 'r_knee', 'r_ankle'],
  ['leg_l0', 'l_hip', 'l_knee'],
  ['leg_l1', 'l_knee', 'l_ankle'],
];

/** {@link SKELETON_LIMB_BONES} read off `pts`: each bone's origin and end, in `pts`' space, in the table's order. */
export function skeletonLimbJoints(pts: PosePoints): Array<readonly [string, Pt, Pt]> {
  return SKELETON_LIMB_BONES.map(([bone, a, b]): readonly [string, Pt, Pt] => [bone, [pts[a][0], pts[a][1]], [pts[b][0], pts[b][1]]]);
}

/**
 * Issue #539: the torso a set's skeleton is registered by — the keypoints at
 * the root of the limbs, each paired with the base bones that root there in
 * {@link SKELETON_LIMB_BONES} (the first the base declares is read). The
 * shoulders are the torso's top, the hips its bottom.
 */
export const SKELETON_TORSO: ReadonlyArray<{ keypoint: KeypointName; end: 'top' | 'bottom'; bones: readonly string[] }> = [
  { keypoint: 'r_shoulder', end: 'top', bones: ['sleeve_r0', 'arm_r0'] },
  { keypoint: 'l_shoulder', end: 'top', bones: ['sleeve_l0', 'arm_l0'] },
  { keypoint: 'r_hip', end: 'bottom', bones: ['leg_r0'] },
  { keypoint: 'l_hip', end: 'bottom', bones: ['leg_l0'] },
];

/** Issue #539: the most a registered skeleton's torso may sit off the base's, in rig px (the offset's length). */
export const REGISTER_OFFSET_BAR = 1;
/** Issue #539: the most a registered skeleton's torso may differ from the base's in scale, as a share (`|s - 1|`). */
export const REGISTER_SCALE_BAR = 0.01;

/** Issue #539: how a set's skeleton sits on the base's torso, or which torso ends the base declares no bone for. */
export type SkeletonRegistration =
  | { ok: true; offset: Pt; scale: number; anchors: Array<{ keypoint: KeypointName; bone: string }> }
  | { ok: false; missing: Array<'top' | 'bottom'>; anchors: Array<{ keypoint: KeypointName; bone: string }> };

/**
 * Issue #539: the similarity without rotation that maps a set's skeleton
 * torso onto the base's, both in rig px — `p -> scale * p + offset`, about the
 * canvas origin, the transform the set's painting would need to sit where the
 * base figure sits. Each end of the torso is the mean of its
 * {@link SKELETON_TORSO} keypoints whose base bone `bones` declares, the
 * base's the mean of those bones' origins; `scale` is the base torso's length
 * over the skeleton's, and `offset` takes the skeleton torso's midpoint, so
 * scaled, onto the base's. Both to 6 places. Not ok when the base declares no
 * bone at one end, or the skeleton's torso has no length. An explicit anchor
 * (issue #543) replaces torso discovery: one pair holds scale at 1; two pairs
 * read scale from their distance and offset from their midpoint.
 */
export function registerSkeleton(bones: readonly BoneEntry[], pts: PosePoints, anchor?: Partial<Record<KeypointName, string>>): SkeletonRegistration {
  const places = bonePlaces(bones);
  if (anchor !== undefined) {
    const named = KEYPOINT_NAMES.flatMap((keypoint) => typeof anchor[keypoint] === 'string' ? [{ keypoint, bone: anchor[keypoint] as string }] : []);
    if (named.length < 1 || named.length > 2 || named.some((a) => !places.has(a.bone))) return { ok: false, missing: [], anchors: named };
    const source = named.map((a) => pts[a.keypoint]);
    const target = named.map((a) => (places.get(a.bone) as BonePlace).at);
    const length = source.length === 1 ? 1 : edgeLength(source[1][0] - source[0][0], source[1][1] - source[0][1]);
    if (length === 0) return { ok: false, missing: [], anchors: named };
    const scale = source.length === 1 ? 1 : edgeLength(target[1][0] - target[0][0], target[1][1] - target[0][1]) / length;
    const offset: Pt = [0, 0];
    for (let i = 0; i < source.length; i++) for (const axis of [0, 1] as const) offset[axis] += (target[i][axis] - scale * source[i][axis]) / source.length;
    const rounded = (v: number): number => { const n = pyRound(v, 6); return n === 0 ? 0 : n; };
    return { ok: true, offset: [rounded(offset[0]), rounded(offset[1])], scale: rounded(scale), anchors: named };
  }
  const anchors: Array<{ keypoint: KeypointName; bone: string; end: 'top' | 'bottom' }> = [];
  for (const t of SKELETON_TORSO) {
    const bone = t.bones.find((b) => places.has(b));
    if (bone !== undefined) anchors.push({ keypoint: t.keypoint, bone, end: t.end });
  }
  const named = anchors.map((a) => ({ keypoint: a.keypoint, bone: a.bone }));
  const missing = (['top', 'bottom'] as const).filter((e) => !anchors.some((a) => a.end === e));
  const mean = (end: 'top' | 'bottom', of: (a: { keypoint: KeypointName; bone: string }) => Pt): Pt => {
    const at = anchors.filter((a) => a.end === end).map(of);
    return [at.reduce((s, p) => s + p[0], 0) / at.length, at.reduce((s, p) => s + p[1], 0) / at.length];
  };
  if (missing.length > 0) return { ok: false, missing, anchors: named };
  const base = (a: { bone: string }): Pt => (places.get(a.bone) as BonePlace).at;
  const skel = (a: { keypoint: KeypointName }): Pt => [pts[a.keypoint][0], pts[a.keypoint][1]];
  const bTop = mean('top', base);
  const bBot = mean('bottom', base);
  const kTop = mean('top', skel);
  const kBot = mean('bottom', skel);
  const kLen = edgeLength(kTop[0] - kBot[0], kTop[1] - kBot[1]);
  if (kLen === 0) return { ok: false, missing: [], anchors: named };
  const scale = edgeLength(bTop[0] - bBot[0], bTop[1] - bBot[1]) / kLen;
  const offset: Pt = [(bTop[0] + bBot[0]) / 2 - (scale * (kTop[0] + kBot[0])) / 2, (bTop[1] + bBot[1]) / 2 - (scale * (kTop[1] + kBot[1])) / 2];
  const zero = (v: number): number => (v === 0 ? 0 : v);
  return { ok: true, offset: [zero(pyRound(offset[0], 6)), zero(pyRound(offset[1], 6))], scale: pyRound(scale, 6), anchors: named };
}

/** Whether a registration is the identity within {@link REGISTER_OFFSET_BAR} and {@link REGISTER_SCALE_BAR}. */
export function registeredWithinBar(r: { offset: Pt; scale: number }): boolean {
  return edgeLength(r.offset[0], r.offset[1]) <= REGISTER_OFFSET_BAR && Math.abs(r.scale - 1) <= REGISTER_SCALE_BAR;
}

/**
 * Issue #539: place `bones` (rig px, y down) where a set's skeleton draws
 * them, so `cutLimbs` cuts the set's painting at the painting's own joints.
 * Every bone in `covered` that `joints` names sits at its skeleton origin and
 * takes the skeleton segment's own length and direction ({@link
 * poseBoneEntriesForDrawn} keeps the base's length, which puts the next joint
 * past a foreshortened segment's painted end); `drawn` overrides the
 * direction of any bone it names, the length staying the skeleton's. Every
 * other bone keeps its base entry unless an ancestor moved: then it is placed
 * from its parent's new place — its base offset from the parent's origin,
 * the part along the parent stretched by the parent's length change and the
 * whole turned by the parent's turn (a chain's next link, or a `foot_r` at
 * the ankle, lands on the parent's new end) — with its base length, and the
 * parent's turn added to its direction unless it inherits no rotation, or
 * `drawn`'s direction when named. With no length change this is
 * {@link poseBoneEntriesForDrawn}'s rule for those bones.
 */
export function placeBoneEntriesForSkeleton(
  bones: readonly BoneEntry[],
  covered: ReadonlySet<string>,
  joints: ReadonlyArray<readonly [string, Pt, Pt]>,
  drawn: Readonly<Record<string, number>>,
): BoneEntry[] {
  const fromSkeleton = new Map<string, readonly [Pt, Pt]>();
  for (const [bone, a, b] of joints) if (covered.has(bone) && !fromSkeleton.has(bone)) fromSkeleton.set(bone, [a, b]);
  if (fromSkeleton.size === 0) return poseBoneEntriesForDrawn(bones, drawn);
  const flat = flatBones(bones);
  const deg = (dx: number, dy: number): number => (Math.atan2(-dy, dx) * 180) / Math.PI;
  const posed = new Map<string, { at: Pt; end: Pt | null; theta: number; length: number }>();
  const solve = (name: string): { at: Pt; end: Pt | null; theta: number; length: number } => {
    const cached = posed.get(name);
    if (cached !== undefined) return cached;
    const node = flat.get(name);
    if (node === undefined) return { at: [0, 0], end: null, theta: 0, length: 0 };
    let at: Pt = [node.at0[0], node.at0[1]];
    let theta = node.theta0;
    let length = node.length;
    const sk = fromSkeleton.get(name);
    if (sk !== undefined) {
      at = [sk[0][0], sk[0][1]];
      length = edgeLength(sk[1][0] - sk[0][0], sk[1][1] - sk[0][1]);
      theta = drawn[name] !== undefined ? drawn[name] : deg(sk[1][0] - sk[0][0], sk[1][1] - sk[0][1]);
    } else {
      let dParent = 0;
      const pNode = flat.get(node.parent);
      if (pNode !== undefined) {
        const pPosed = solve(node.parent);
        dParent = pPosed.theta - pNode.theta0;
        const stretch = pNode.length > 0 ? pPosed.length / pNode.length : 1;
        const t0 = (pNode.theta0 * Math.PI) / 180;
        const ux = Math.cos(t0);
        const uy = -Math.sin(t0);
        const dx0 = node.at0[0] - pNode.at0[0];
        const dy0 = node.at0[1] - pNode.at0[1];
        const along = (dx0 * ux + dy0 * uy) * (stretch - 1);
        const ox = dx0 + along * ux;
        const oy = dy0 + along * uy;
        const rad = (dParent * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        at = [pPosed.at[0] + ox * cos + oy * sin, pPosed.at[1] - ox * sin + oy * cos];
      }
      const inheritsRot = node.inherit !== 'noRotationOrReflection' && node.inherit !== 'onlyTranslation';
      theta = drawn[name] !== undefined ? drawn[name] : node.theta0 + (inheritsRot ? dParent : 0);
    }
    let end: Pt | null = null;
    if (node.end0 !== null) {
      const rad = (theta * Math.PI) / 180;
      end = sk !== undefined && drawn[name] === undefined ? [sk[1][0], sk[1][1]] : [at[0] + length * Math.cos(rad), at[1] - length * Math.sin(rad)];
    }
    const res = { at, end, theta, length };
    posed.set(name, res);
    return res;
  };
  for (const name of flat.keys()) solve(name);
  return bones.map((b): BoneEntry => {
    if ('chain' in b) {
      const points = b.points.map((_, k): Pt => {
        const s = solve(`${b.chain}${k}`);
        return [s.at[0], s.at[1]];
      });
      const last = solve(`${b.chain}${b.points.length - 1}`);
      const tip: Pt = last.end === null ? [b.tip[0], b.tip[1]] : [last.end[0], last.end[1]];
      return { ...b, points, tip };
    }
    const s = solve(b.name);
    return {
      ...b,
      at: [s.at[0], s.at[1]],
      ...(b.tip === undefined || s.end === null ? {} : { tip: [s.end[0], s.end[1]] }),
    };
  });
}

/**
 * Issue #539: each covered bone's skeleton segment length over its base
 * length (`sets.json` `drawnLength`), to 6 places, in {@link
 * SKELETON_LIMB_BONES}' order; a bone the base gives no length is left out.
 */
export function skeletonDrawnLength(bones: readonly BoneEntry[], covered: ReadonlySet<string>, joints: ReadonlyArray<readonly [string, Pt, Pt]>): Record<string, number> {
  const places = bonePlaces(bones);
  const out: Record<string, number> = {};
  for (const [bone, a, b] of joints) {
    if (!covered.has(bone) || bone in out) continue;
    const p = places.get(bone);
    if (p === undefined || p.end === null) continue;
    const base = edgeLength(p.end[0] - p.at[0], p.end[1] - p.at[1]);
    if (base === 0) continue;
    out[bone] = pyRound(edgeLength(b[0] - a[0], b[1] - a[1]) / base, 6);
  }
  return out;
}

interface FlatNode {
  name: string;
  parent: string;
  at0: Pt;
  end0: Pt | null;
  theta0: number;
  length: number;
  inherit?: string;
}

/** Every bone `bones` declares, chains flattened to their links: origin, end, world direction (Spine degrees) and length. */
function flatBones(bones: readonly BoneEntry[]): Map<string, FlatNode> {
  const flat = new Map<string, FlatNode>();
  for (const b of bones) {
    if ('chain' in b) {
      b.points.forEach((p, k) => {
        const name = `${b.chain}${k}`;
        const parent = k === 0 ? b.parent : `${b.chain}${k - 1}`;
        const at0: Pt = [p[0], p[1]];
        const end0: Pt = k + 1 < b.points.length ? [b.points[k + 1][0], b.points[k + 1][1]] : [b.tip[0], b.tip[1]];
        const dx = end0[0] - at0[0];
        const dy = end0[1] - at0[1];
        flat.set(name, { name, parent, at0, end0, theta0: (Math.atan2(-dy, dx) * 180) / Math.PI, length: Math.sqrt(dx * dx + dy * dy), inherit: b.link_inherit?.[name] });
      });
    } else {
      const at0: Pt = [b.at[0], b.at[1]];
      const end0: Pt | null = b.tip === undefined ? null : [b.tip[0], b.tip[1]];
      const dx = end0 === null ? 0 : end0[0] - at0[0];
      const dy = end0 === null ? 0 : end0[1] - at0[1];
      flat.set(b.name, { name: b.name, parent: b.parent, at0, end0, theta0: end0 === null ? 0 : (Math.atan2(-dy, dx) * 180) / Math.PI, length: end0 === null ? 0 : Math.sqrt(dx * dx + dy * dy), inherit: b.inherit });
    }
  }
  return flat;
}

/** A limb's polyline: its segments' bone origins in order, then the last bone's end when it has one. */
export function limbPolyline(limb: Limb, places: ReadonlyMap<string, BonePlace>): Pt[] {
  if (!limb || !Object.hasOwn(limb, 'segments') || !Array.isArray(limb.segments) || limb.segments.length === 0) {
    throw new PartsError([{ code: 'ASSEMBLE_LIMB_SPEC', object: 'limb.segments', detail: 'missing, inherited or empty; supply an own array of one or more segments' }]);
  }
  const pts: Pt[] = [];
  let end: Pt | null = null;
  for (let i = 0; i < limb.segments.length; i++) {
    const segment = limb.segments[i];
    const place = Object.hasOwn(limb.segments, i) && segment && Object.hasOwn(segment, 'bone') ? places.get(segment.bone) : undefined;
    if (!place) {
      throw new PartsError([{ code: 'ASSEMBLE_LIMB_SPEC', object: `limb.segments[${i}].bone`, detail: `missing or unresolved own bone "${segment?.bone}"; supply a placed bone` }]);
    }
    pts.push(place.at);
    end = place.end;
  }
  if (end !== null) pts.push(end);
  return pts;
}
