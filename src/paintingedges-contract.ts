import type { PaintingReceivers } from './paintingowner.ts';
import type { PartVisibility } from './partvisibility.ts';
import type { Ground } from './projectrule.ts';
import type { Mask } from './raster/types.ts';

/**
 * Issue #953, under `projectRule: 'visible'` only: the parts' visible edges are
 * resolved from the painting, at the rig's own density, and See-through keeps
 * what lies under another part (its hidden surface) and the partition into
 * parts. Not in the reference.
 *
 * Why: a See-through run is capped at its resolution (1024 on the public
 * examples, over the padded square of the painting), so every run layer is
 * enlarged into the rig and its alpha edge is a soft ramp the painting does not
 * have; where two parts meet along a painted line each layer repaints the line
 * on its own side of its own ramp, which reads as a doubled line, a stair-step
 * and, where neither layer is opaque, the background through a gap. Projection
 * (`projectSource`) recolours only a layer's opaque area, so it cannot reach
 * either.
 *
 * The step reads the final stack (every part on the full rig canvas, in draw
 * order) and the painting resampled into the rig, and writes alpha and colour
 * at the pixels near a visible outline. Everything else is unchanged.
 *
 * ⚖️ Invariant. Let OWNER(p) be the top-most part with alpha above
 * {@link EDGE_OWNER_ALPHA} at p, or the background (-1): See-through's own
 * half-coverage line, which says which parts meet and roughly where. A pixel
 * is an EDGE pixel when another owner lies within {@link EDGE_RADIUS}
 * (Chebyshev) — the nearest one, ties to the part drawn in front. Of the pair
 * (p's owner, that nearest other), FRONT is the one drawn in front and BEHIND
 * the other (the background is behind every part). Inside the
 * `(2 * EDGE_RADIUS + 1)²` window around p:
 *
 * - the behind colour `Cb` is the per-channel median of the painting over the
 *   window's BEHIND-owned pixels farthest from FRONT (the window pixels least
 *   likely to be the edge), so a painted line between the two never sets it;
 * - the front reference `Cf` is the painting at the window's FRONT-owned pixel
 *   farthest from `Cb` (max channel, the distance every other assemble limit
 *   is in; first in scan order on a tie) — a painted line along FRONT's
 *   outline counts as FRONT, which gives the line to the part drawn in front,
 *   the part whose outline it is in the rig;
 * - FRONT's coverage at p is P's position along `Cb -> Cf` (integer dot
 *   products), normalised by a trimap: 0 at the highest position among the
 *   BEHIND-side pixels above, 1 at the lowest among FRONT's window pixels
 *   farthest from BEHIND. Where those two sides do not separate along the axis
 *   (a side is all edge, or the textures overlap) — counted as `unseparated` —
 *   the ends are `Cb` and `Cf` themselves. On a mix of the two colours it is
 *   the mixing weight, and a texture of BEHIND across that axis reads as 0
 *   rather than as FRONT (measured: a distance-only weight left a 10–27 % halo
 *   of the face over the hair at 3–4 rig px from the face's edge on
 *   reference-sample);
 * - on FRONT's side of See-through's line, a pixel whose colour FRONT itself
 *   holds deeper in (within half of {@link EDGE_CONTRAST}, and nearer that
 *   than any BEHIND-side pixel) is FRONT's interior — a lining, a highlight —
 *   and reads 1, however it falls along the axis. On the silhouette (BEHIND is
 *   background), raw integer coverage 16..239 is graded and keeps its estimate:
 *   proximity to an interior colour does not establish opaque coverage (#1068).
 *
 * A painted pixel no part covers above the owner floor — the gap between two
 * soft rims — is owned by the nearest part (within `2 * EDGE_RADIUS + 2`), so
 * the gap is never read as the background's colour.
 *
 * The ring rule. Rings are counted in Chebyshev distance from the other owner.
 * FRONT's coverage never rises going away from FRONT and never falls going
 * into it: on the inner ring (FRONT-owned, next to the line) it is at least
 * that of its resolved outer-ring neighbours (a painted line just outside
 * See-through's line is FRONT's outline, so what lies between is FRONT's too);
 * on a busy-ground silhouette it also keeps the first inner ring's own alpha;
 * deeper inside it is the greater of See-through's own alpha and the
 * painting's (the ramp past the half line is filled; a light interior is never
 * holed); farther out it is no more than its neighbour one ring nearer.
 * Resolved ring by ring, outer before inner.
 *
 * FRONT's alpha becomes that coverage (as 0..255, rounded; within
 * {@link OPAQUE_ALPHA_ABOVE} of 0 or 255 it is snapped there), and its colour
 * the painting unmixed from `Cb` (`Cb + (P - Cb) / a`, clamped); at `a = 1` that
 * is the painting's pixel. Where that colour clamps so the composite would
 * miss the painting by more than half of {@link EDGE_CONTRAST} (a painted line
 * darker or lighter than both colours), FRONT's alpha rises to the least that
 * brings it within. Where FRONT does not cover p fully and BEHIND is a
 * part, BEHIND is made opaque there in `Cb` (in the painting's own colour
 * where FRONT's alpha is 0), so the flat composite at p is the painting, the
 * rim stays FRONT's, and BEHIND's hidden surface past the window is untouched.
 * Where BEHIND already has alpha at least {@link EDGE_OWNER_ALPHA}, its own
 * pre-step RGB is the fill colour. FRONT is unmixed against that same colour,
 * including the clamping error calculation, to preserve the pair's composite.
 *
 * A pixel is left as it was — and counted, by reason — when a part drawn in
 * front of FRONT, or between BEHIND and FRONT, has alpha above
 * {@link OPAQUE_ALPHA_ABOVE} there (its coverage is not modelled: a
 * translucent part is never erased; at or below that floor a part is not
 * opaque anywhere in this package, and it is left as it was); when
 * `|Cf - Cb|` (max channel) is below {@link EDGE_CONTRAST} (the painting draws
 * no edge between the two: a pair under the recomposite's error limit cannot
 * hold an error pixel); when
 * either part may not be edited (`editable`: a painting patch is the painting
 * already); when either part keeps the pixel (`keep`, issue #637), feathers it
 * (`feathered`, a limb's authored soft edge) or the two are a turn's moving
 * pair; or when the window holds no BEHIND-owned pixel.
 *
 * A part's art (alpha above {@link OPAQUE_ALPHA_ABOVE}) keeps its pieces,
 * read 4-connected as `CONTOUR_ONE_ISLAND` reads them: where the step would
 * split a piece, each cut-off part is joined back to the piece's largest part
 * along the path that restores the fewest lowered pixels, and those are not
 * written; a new piece
 * holding none of the part's art is not written (`pieces`, counted per part
 * and pixel). Where that leaves out BEHIND's fill under FRONT, FRONT takes the
 * painting's pixel at full alpha instead, under the same rule.
 *
 * ⚖️ A busy ground (`ground: 'busy'`, issue #996). The two premises above —
 * `painted` separates figure from ground, and BEHIND is one colour `Cb` across
 * the window — hold only where the ground is one colour. On an opaque ground of
 * many colours `paintedFigure` marks the ground as figure, so the gap rule hands
 * ground pixels to the nearest part, and a ground pixel that is not `Cb`
 * projects along `Cb -> Cf` as FRONT. Under a busy ground three rules bound what
 * a part may take:
 *
 * - a part's alpha rises at a pixel only where its own alpha before the step is
 *   above 0 (its support, the reach of See-through's layer through the
 *   resampling into the rig) — FRONT's coverage, BEHIND's fill and the
 *   painting's pixel FRONT takes where BEHIND's fill is held back alike;
 *   a write that would raise one is not made (counted as `support`);
 * - the gap rule takes a pixel only where the supports of at least two parts
 *   meet (a gap between two soft rims, which is what it is for), and gives it
 *   to the nearest of those parts;
 * - a pixel on BEHIND's side of See-through's line is read only where it is a
 *   mix of `Cb` and `Cf`: the painting differs from the nearest point of the
 *   segment `Cb..Cf` by at most half of {@link EDGE_CONTRAST} (max channel, the
 *   tolerance the composite is held to above); otherwise it is left as it was
 *   (counted as `mix`).
 *
 * Under a plain ground (the default) none of the three applies, and the step is
 * the one described above, byte for byte.
 *
 * With a named `owner` input, allocation follows that supplier's explicit
 * receiver relation after coverage estimation. FRONT-owned positive coverage
 * keeps this unmix; zero coverage receives P at alpha 255. BEHIND receives its
 * own P with FRONT cleared, retaining BEHIND if only the clear is held. Clean
 * refusal fallbacks join the allocation before the applied piece guard.
 *
 * Every decision is read off the stack as it stood before the step, then
 * applied, so the result does not depend on the order pixels are visited.
 * Deterministic: integer rig arithmetic, medians by sort, no float reduction
 * whose order varies.
 */
export const EDGE_RADIUS = 3;
/** The owner's alpha floor: above it a part covers a pixel. Equal to `COVERED_ALPHA` in `src/assemble.ts` (held by the selftest). */
export const EDGE_OWNER_ALPHA = 128;
/** The least front contrast resolved, max channel. Equal to `ERROR_LIMIT` in `src/assemble.ts` (held by the selftest). */
export const EDGE_CONTRAST = 40;
export const PAINTING_ALLOCATION_FILE = 'painting_allocation.json';
export const PAINTING_EDGE_COVERAGE_TRANSFER = 'PAINTING_EDGE_COVERAGE_TRANSFER';

/** Why an edge pixel was left as it was; see {@link paintingEdges}. */
export interface PaintingEdgeSkips {
  cover: number;
  contrast: number;
  locked: number;
  noBehind: number;
  /** Part writes left out so a part's art keeps its 4-connected pieces (counted per part and pixel, not per edge pixel). */
  pieces: number;
  /** Busy ground only (issue #996): BEHIND-side pixels that are not a mix of the two reference colours. */
  mix: number;
  /** Busy ground only (issue #996): part writes left out because they would raise a part's alpha outside its own support (per part and pixel). */
  support: number;
}

export interface PaintingEdgeResult {
  /** Per part (stack index), the pixels whose RGBA the step changed. */
  changed: Mask[];
  /** Named owner/receiver refusals and held clean-fallback writes. */
  allocation?: PaintingAllocationReading;
  /** Edge pixels resolved (whether or not a value changed), and the ones left. */
  resolved: number;
  /** Of `resolved`, the pixels whose two far sides did not separate along the axis, read against `Cb` and `Cf` themselves. */
  unseparated: number;
  skipped: PaintingEdgeSkips;
}

export interface PaintingAllocationReading {
  supplier: string;
  refused: Record<string, number>;
  lineage: PaintingReceivers['faults'];
  fallbackHeld: number;
  /** Accepted transfers after piece guarding and restoration. These observe
   * allocation, without inferring painted order or motion-space coverage. */
  coverageTransfers: Array<{
    front: string;
    receiver: string;
    owner: string;
    /** Native rig pixels, sorted [y, left, right-exclusive] spans. */
    pixels: { count: number; spans: Array<[number, number, number]> };
  }>;
}

/** Allocation status after piece guarding, before transfer membership is collected. */
export interface PaintingAllocationEvent {
  readonly p: number;
  readonly front: number;
  readonly behind: number;
  readonly target: number;
  readonly affected: readonly number[];
  readonly status: string;
  readonly reason: string;
}

export interface PaintingEdgeOptions {
  /** Observes detached event values after restoration, without changing allocation. */
  allocationEvent?: (event: PaintingAllocationEvent) => void;
  /** Named supplier and explicit receiver contract, frozen before the edge pass. */
  owner?: PaintingReceivers;
  /**
   * Per rig pixel, 1 where the painting shows figure (`paintedFigure` in
   * `src/assemble.ts`). A figure pixel no part covers above
   * {@link EDGE_OWNER_ALPHA} — a gap between two parts' soft rims — is owned by
   * the nearest part within the cap, not the background: the painting holds
   * figure there, and taking the behind colour from it would take a painted line.
   */
  painted: Uint8Array;
  /** Canonical painted figure domain for completing allocated gaps and interior translucency. */
  figure?: Mask;
  /** Independently declared support, consumed only on busy ground. */
  declaredFigure?: Mask;
  /** Per part: whether the step may write it (false for a painting patch). */
  editable: readonly boolean[];
  keep?: ReadonlyArray<Mask | null>;
  feathered?: ReadonlyArray<Mask | null>;
  /** Two parts a turn moves against each other; their shared edge is left alone. */
  movingPair?: ((a: number, b: number) => boolean) | null;
  /** Called once per part and pixel whose RGBA changed. */
  written?: (part: number, pixel: number) => void;
  visibility?: PartVisibility;
  /** Issue #996: the painting's ground; absent, `plain` (see the invariant above {@link EDGE_RADIUS}). */
  ground?: Ground;
}
