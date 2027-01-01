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
export * from './limbs-geometry.ts';
export * from './limbs-overlap.ts';
export { bonePlaces, limbPolyline, type BonePlace } from './limbs-bones.ts';
export { placeBoneEntriesForSkeleton, poseBoneEntriesForDrawn } from './limbs-pose.ts';
export {
  REGISTER_OFFSET_BAR,
  REGISTER_SCALE_BAR,
  registerSkeleton,
  registeredWithinBar,
  SKELETON_LIMB_BONES,
  SKELETON_TORSO,
  skeletonDrawnLength,
  skeletonLimbJoints,
  type SkeletonRegistration,
} from './limbs-skeleton.ts';
