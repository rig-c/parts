

/**
 * The bar over every animation, the idle included (issues #320, #333): no mesh
 * triangle turned over against the setup pose on any frame, on rig-c's own
 * reading —
 * `rigc render --folds`, one run over every animation the build holds — and
 * not a reading of this package's. A fold the art means is declared in the
 * requirements file's `may_fold`, by slot and animation with its why, and is
 * named and not held to the bar.
 *
 * ⭐ **Judged with physics on, and read again with the physics constraints left
 * out** (issue #363; before it, only the latter, from the same build as the loop,
 * {@link withoutPhysics}). rig-c's render steps physics by 1/fps
 * from frame 0, so a fold a physics constraint makes is the sampling rate's:
 * on the public `scarf` example `hop` folds `bottomwear` (3 of 308 triangles,
 * frames 7-8) at 12 fps, and at none of 10, 15, 24, 30, 36, 48 and 60 fps;
 * `hair_front` at 6 fps; and nothing at 6, 12 or 24 fps with its 30 physics
 * constraints left out [measured for issue #320, rigc 2.47.1, a scratch run,
 * not tracked]. The keys and weights fold at every rate or at none that the
 * sampling resolves; the rate a consumer steps physics at is the scene's.
 *
 * The idle is read like any other animation (issue #333): `TEXTURE_STRETCH`
 * reads how far the idle's triangles stretch, and a triangle that turns inside
 * out is this bar's. Written whenever the motion holds an animation, so a rig
 * of the idle alone writes it too; on the public examples and the trailer no
 * idle folds, keys only [measured for issue #333, rigc 2.47.1, a scratch run,
 * not tracked].
 */
export const FOLD_LINE = 'ANIMATIONS_DO_NOT_FOLD';

/**
 * The bar over every animation, the idle included, for a `footwear` part that
 * rides a bone hanging from another (issue #348): while a bone above the
 * part's bone is turned, the part's drawing stays within
 * {@link LEVEL_BAR_DEGREES} of its setup pose.
 *
 * ⭐ **What the rig declares, and nothing else.** The feet are the parts
 * parts.json says come from a See-through `footwear` layer (the feet
 * `BREATH_VISIBLE` and `STILL_REGIONS_DARK` read); each one's bone is the bone
 * rig.json's slot of the same name sits on, and "the shin" is whatever bone
 * that bone hangs from, read off rig.json's `parent` — nothing here knows a
 * foot or a shin by name. A part on a bone with no parent (`root`, as on every
 * public example) hangs from nothing, so it is not read; a rig with no such
 * part, or no animation, writes no line, and its check.json keeps the keys it
 * always had.
 *
 * - **Posed**: a frame on which some bone above the part's bone — its parent,
 *   or any bone over that up to the root — has a world rotation other than
 *   its setup pose's, read off the `geometry.json` rig-c's render writes. The
 *   nearest such bone is named, with its turn. No threshold: a frame is posed
 *   or it is not.
 * - **The sole's angle**: the part's drawing has no sole a program can find,
 *   so what is held is the drawing itself — the turn of the least-squares
 *   rotation carrying its setup-pose vertices onto the frame's, both centred,
 *   from the same `geometry.json` ({@link drawingTurn}). For a region, its four
 *   corners turn rigidly with its bone and this is the bone's turn exactly;
 *   for a mesh it is the best rotation the skinned vertices admit. Level is
 *   the setup pose, the painting's own: the check cannot see where the sole is
 *   drawn, and the setup pose is the art as painted.
 * - **The bar** is {@link LEVEL_BAR_DEGREES}, HQ's line — not a figure measured
 *   here, and stated as HQ's wherever it is printed.
 *
 * Read off the fold render ({@link FOLD_LINE}), which then also writes
 * `--geometry`: the same build, with its physics constraints left out, at the
 * same rate. A part no frame poses says SKIP in its row; a line every row of
 * which says SKIP says SKIP and is not counted as measured.
 */
export const LEVEL_LINE = 'FEET_STAY_LEVEL';

/** Issue #349: every limb part rides its one bone ({@link limbLine}). */
export const LIMB_LINE = 'LIMB_ONE_BONE';

/**
 * `SEAM_OVER_RANGE` (issue #360, item 13): the seam bar read with each limb
 * joint bent, not only at rest. Every lower segment `parts.json` records with
 * a `range` — its config segment's, `[min, max]` degrees from rest — is posed
 * at `min`, at the middle `(min + max) / 2` and at `max`, each angle once in
 * that order ({@link sweepAngles}), by a `rotate` key on its bone (rigc's
 * sense: counter-clockwise on screen), one joint per animation, on a throwaway
 * copy of the rig with its physics constraints left out.
 *
 * - **What is compared.** At each pose, two renders of one build on one grid:
 *   the copy as it is, and the copy with the joint's own art drawn under the
 *   limb ({@link sweepUnderlay}) — the limb's parts composited at rest,
 *   inside the cap's disc (`limb.cap.at` and `radius`), one pixel in from
 *   every edge of what is opaque there — as a region on the bone the joint's
 *   bone hangs from, so it does not turn, in a slot just before the limb's
 *   first. Where the bent limb still covers the disc the two are the same
 *   picture; where the bend uncovers it, the second shows the joint's art and
 *   the first what lies behind the limb. At rest the limb's parts cover every
 *   one of those pixels opaquely, and the one-pixel margin is the reach of a
 *   bilinear sample, so the underlay never half-shows at an edge the limb
 *   draws.
 * - **The bar is the rest-pose seam's, unchanged.** {@link seamFigures} on the
 *   pair — the second render as the reference, on the first's own grid, so the
 *   map is the identity — and {@link seamFails}: mean |d| at most
 *   {@link SEAM_MEAN_BAR}, at most {@link SEAM_PX_BAR} rig px over
 *   {@link SEAM_PX_LEVEL}, the count divided by the frame scale squared. No
 *   threshold is new.
 * - **A disc cap is held to its promise** (issue #360, unit B). A joint whose
 *   cap record says `shape: "disc"` (`cap_shape: "disc"` in the config) is
 *   also a FAIL at a pose where any frame pixel of the comparison is over
 *   {@link SEAM_PX_LEVEL}: the disc is the cap's whole claim, so one uncovered
 *   pixel of it is one too many. The level is the seam's; the count's bar is
 *   the card's ("the joint disc holds no background pixel"), not a figure
 *   measured here. Its row says `shape: "disc"`.
 * - **So is a ball** (issue #598). A joint whose cap record says
 *   `shape: "ball"` (`cap_shape: "ball"`, issue #579) is held to the same
 *   rule over the same comparison, and its row says `shape: "ball"`. The
 *   comparison already reads the whole disc — the underlay is the limb's art
 *   at rest inside the disc on both sides of the joint line — and the whole
 *   disc is what a ball writes (its lower half into the lower piece), so the
 *   rule reads both halves: a ball whose lower half the art does not give
 *   shows it at a bend. No row of a rig without `"disc"` or `"ball"` changes.
 * - **Opt-in by construction.** Written only when `parts.json` holds a limb
 *   record with a `range`; a rig without one renders nothing more and writes
 *   what it wrote.
 */
export const SWEEP_LINE = 'SEAM_OVER_RANGE';

/** HQ's line (rig-c/parts#347 ruling 4, issue #348): the sole within ±10 degrees of level while the shin is posed. Not measured here. */
export const LEVEL_BAR_DEGREES = 10;

/** Where the bar comes from, as the line and check.json state it. */
export const LEVEL_BAR_SOURCE = "HQ's line (rig-c/parts#347 ruling 4), not a figure measured here";

/**
 * The bar on a sleeve whose mesh is weighted to a bone off its chain (issue
 * #347). The chain's first link is turned through {@link STRESS_TURNS} on a
 * throwaway copy of the rig; rigc poses each turn and writes its
 * `geometry.json`; the part's worst edge, max(ratio, 1/ratio) against the
 * setup pose ({@link stretchFigures}, the quantity `TEXTURE_STRETCH` reads),
 * must read {@link STRESS_RIGID} at {@link STRESS_PLACES} places. A part
 * weighted to its chain alone turns rigidly with the link, so it reads exactly
 * that; a vertex weighted to a bone the turn does not move is pulled between
 * the two, and the line names that bone — the segment on it in the config's
 * `meshes.<part>.segments`.
 *
 * - **The bar is the rigid reading, not a margin.** Measured for issue #347
 *   (rigc 2.47.1, scratch runs, not tracked): the `handwear_*` parts of
 *   `demo` and of the exam-01 test rig, their chest segment dropped, read
 *   1.0000038 to 1.0000090 over the three turns of each sleeve — float32 bone
 *   arithmetic — and 1.0000 at four places; with the segment, 2.41 to 1498.
 * - **The turns are interim** (issue #347, HQ's ruling 1): ±90° and 180° on
 *   the first link, the card's arm raised, arm across and arm behind the head,
 *   until a config block names each limb and its joint's declared range — the
 *   stress check then poses each limb at its range's ends.
 * - **Which parts: those from a See-through `handwear` layer**
 *   ({@link STRESS_TAGS}) whose weights ride exactly one chain the idle keys
 *   ({@link chainsCarrying}). A part riding two chains (one mesh for both
 *   sleeves) stretches between them by construction when one turns, and is
 *   listed as not read with that reason. The scope is the tag and not every
 *   one-chain part: `reference-demo`'s `hairpin` rides its tassel's chain and
 *   the pin's bone, a pendant the idle swings a few degrees, and reads 23.7
 *   with its tassel turned 180° (issue #347, scratch run) — a figure for the
 *   limbs block to scope, not a defect this line was asked to name.
 */
export const STRESS_LINE = 'STRESS_OFF_CHAIN';

/**
 * `SEAM_OVER_MOTION` (issue #493): every declared neighbour pair read in every
 * animation `motion.json` holds, the idle included, by rig-c's seam reading
 * (`rigc render --seam`, rig-c 2.60.0). Existing internal-joint and explicit-seam pairs remain **warnings, never bars**. Proven body-root pairs are the exception (issue #686): an active-reading tear fails a counted bar. The
 * owner's ruling (2026-10-18): a seam opening in motion may be intentional, so
 * the line names the pair, the animation, the frames and the cells, and moves
 * neither the exit status nor `check: PASS` for those existing pairs; the summary counts their warnings apart from the bars.
 *
 * The pairs are the ones the inputs declare and nothing else: each limb's
 * consecutive segments in `parts.json` (`config.limbs`, the upper and the
 * segment below each joint) and, under `--requirements`, each `seam`
 * requirement's part and neighbour, then proven body-to-segment-zero pairs resolved from hierarchy, slots and provenance. None declared, the line is a SKIP naming
 * why, never a pass, and `check.json` carries no key for it.
 *
 * **The floor** ({@link openingOverFloor}): a frame's gap or ghost is reported
 * when it holds more cells than its box is long — when it is thicker than one
 * cell. rigc counts a cell drawn when the renderer paints its centre at half
 * opacity or more, so a boundary that moves by less than a cell flips the
 * cells along it in or out: a line of cells one deep, scattered or joined,
 * holds at most as many cells as its box's longer side. A hole of any area
 * holds more. The rule types no number; it is read off rigc's own cell and
 * box, and measured, not chosen: on `examples/wind`'s idle rigc names 43
 * openings over its six limb pairs (28 and 15 frames of the two elbows, 1 to
 * 5 cells, boxes up to 17 cells long) and every one is one cell thick; on
 * rig-c's `gallery/walk` its 13 joint cracks of 1 to 3 cells are too; the
 * ghost rig-c's own reading names on a skirt swung clear of a leg (1564 cells
 * in a box 92 long) is far over it.
 */
export const MOTION_SEAM_LINE = 'SEAM_OVER_MOTION';
