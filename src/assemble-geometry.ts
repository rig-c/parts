import { headBoxInside } from './headbox.ts';
import type { OccluderDeclaration } from './occluders.ts';
import type { ArmSplit, ControlSkeleton, Run } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { Layer, LayerSet } from './layers.ts';
import { padToSquare, squarePad } from './inputs.ts';
import type { SingleRunPad } from './parts.ts';
import { HEAD_BOTTOM_INSET, CROP_PROBE_ROWS } from './assemble-pixels.ts';

// ---------------------------------------------------------------------------
// inputs
// ---------------------------------------------------------------------------

export interface Geometry {
  /** The painting's size in source pixels. */
  sourceW: number;
  sourceH: number;
  /** `seethrough.resolution`: both runs' canvas side. */
  resolution: number;
  /** `seethrough.head_box`, source pixels. */
  headBox: [number, number, number, number];
  /** `assemble.rig_scale`: rig pixels per source pixel. */
  rigScale: number;
  /**
   * One run, no head crop (issue #359): `headBox` is {@link singleRunHeadBox},
   * the full run's own frame, and is not held inside the painting (on a
   * non-square painting the frame reaches past it). Absent: two runs.
   *
   * Issue #366: the run is the artist's file itself, so its frame is the file
   * centred on the `resolution` square ({@link padToSquare}) at one run pixel
   * per source pixel, and the painting must be the file's size.
   */
  single?: boolean;
  /** `seethrough.arm_split` (issue #439): separates overlapping arms on the full run into `handwear-r` and `handwear-l` in the declared order. */
  armSplit?: ArmSplit;
  /** `generation.control.skeleton` (issue #490): the pose keypoints on the `latent` canvas, read for merged arm layers (`splitMergedArmRuns`). */
  keySkeleton?: ControlSkeleton;
  /** `assemble.head_face_underfill` (issue #492): composite `full:face` under `head:face` on the head canvas to fill transparent bare-skin holes. */
  headFaceUnderfill?: boolean;
  /** `assemble.yield_refused`, default false; transfer of refused cores/rims, finishing nearby accepted projection RGB. */
  yieldRefused?: boolean | readonly string[];
  /** Plan parts whose own samples survive source re-take beneath soft front cover. */
  keepUnderOccluders?: readonly string[];
  /** `assemble.occluders` as declared (issue #1247; `AssembleInput.occluders` carries the decoded images): declared occluder entries whose `over` parts sit after their `under` parts in a proposed plan. */
  occluderDeclarations?: readonly OccluderDeclaration[];
  /** Declared part/tag name -> taken layer See-through tag for `orderPlanForOccluders` (issue #1251). */
  occluderTakenTags?: Readonly<Record<string, string>>;
  /** Occluder-split takes (issue #1251, Codex review): the proposed row for `tag` on `run` keeps the take's declared `part` name, so the proposal assembles. */
  occluderSplitParts?: ReadonlyArray<{ run: Run; part: string; tag: string }>;
}

/**
 * Issue #492: minimum share of the full run's hole-filled `face` silhouette
 * (mapped onto the head canvas) that the head run's `face` layer must cover
 * (`alpha > OPAQUE_ALPHA_ABOVE = 8`). Across the 5 public examples the ratio is
 * `0.804..0.986` and across the 6 non-hollow standees `0.816..0.974`, whereas
 * the 3 hollow standee runs sit at `0.000..0.486` — a `0.486 ↔ 0.804` gap of
 * `31.8` percentage points.
 */
export const HEAD_FACE_COVERAGE_FLOOR = 0.75;

/**
 * The tags a single run must hold, each as a layer with an opaque pixel
 * (issue #359): `face`, which places the face box, and the eye group
 * (`EYE_GROUP_TAGS` in `src/propose.ts`, held equal to this list's tail by
 * the selftest), from which the eye bones, the eye line and the blink come.
 * The head run exists because See-through cannot separate these at
 * full-figure scale; a file that already separates them needs no second run.
 */
export const SINGLE_RUN_FACE_TAGS: readonly string[] = ['face', 'eyewhite-r', 'eyewhite-l'];

/**
 * The head box of a single run (issue #359): the full run's own frame on the
 * painting, `[-left, -top, side - left, side - top]` from {@link padToSquare},
 * so the head run's map is the full run's, pixel for pixel. On a square
 * painting it is `[0, 0, w, h]`. Derived, never read from the config: a
 * single run has no crop.
 *
 * `side` is the square the file is padded to, `seethrough.resolution` (issue
 * #366); left out, it is the longer side, {@link squarePad}'s square — the two
 * agree whenever the longer side is the resolution.
 */
export function singleRunHeadBox(w: number, h: number, side: number = Math.max(w, h)): [number, number, number, number] {
  const { left, top } = padToSquare(w, h, side);
  return [-left, -top, side - left, side - top];
}

/**
 * A single run's file padded to the `resolution` square (issue #366): every
 * drawn and hidden-art layer moved by the frame's pad, the canvas the square.
 * No pixel changes; the pad holds none, so it is transparent. The same set
 * comes back when there is no pad, so a square file at the resolution is read
 * exactly as it was.
 */
export function padSingleRun(set: LayerSet, frame: Pick<Frame, 'fullPad' | 'fullPadTop'>, resolution: number): LayerSet {
  const dx = frame.fullPad;
  const dy = frame.fullPadTop;
  if (dx === 0 && dy === 0 && set.canvas.w === resolution && set.canvas.h === resolution) return set;
  const shiftLayer = (l: Layer): Layer => ({
    ...l,
    left: l.left + dx,
    top: l.top + dy,
    right: l.right + dx,
    bottom: l.bottom + dy,
    ...(l.occluderSplit === undefined
      ? {}
      : { occluderSplit: { occluder: l.occluderSplit.occluder, base: shiftLayer(l.occluderSplit.base), donor: shiftLayer(l.occluderSplit.donor), merged: l.occluderSplit.merged } }),
  });
  return {
    ...set,
    canvas: { w: resolution, h: resolution },
    layers: set.layers.map(shiftLayer),
    hidden: set.hidden.map((l) => ({ ...l, left: l.left + dx, top: l.top + dy, right: l.right + dx, bottom: l.bottom + dy })),
  };
}

/**
 * What `parts.json` records of a single run's pad (issue #366), or null when
 * there is none — two runs, or a file that is the resolution square — so that
 * every such `parts.json` keeps its bytes. Run pixel `(x, y)` is file pixel
 * `(x - left, y - top)`; the rig is the file times `scale_rig_per_source`.
 */
export function singleRunPadRecord(single: boolean, sourceW: number, sourceH: number, resolution: number, frame: Pick<Frame, 'fullPad' | 'fullPadTop'>): SingleRunPad | null {
  if (!single || (sourceW === resolution && sourceH === resolution)) return null;
  return { file_size: [sourceW, sourceH], side: resolution, left: frame.fullPad, top: frame.fullPadTop };
}

/** The derived numbers of the two runs' geometry. */
export interface Frame {
  W: number;
  H: number;
  S: number;
  /** Full run: the painting was centred on a white `side x side` square (`squarePad`), padded this much on the left… */
  fullPad: number;
  /** …and this much on top, in source px. At most one of the two is non-zero. */
  fullPadTop: number;
  fullK: number;
  headBox: [number, number, number, number];
  headK: number;
  /** The crop line in rig pixels. */
  headBottom: number;
}

/**
 * Check the geometry and derive the frame, refusing by name what the
 * reference would have mis-read. Every problem is collected.
 */
export function checkGeometry(g: Geometry, runs?: { full: LayerSet; head: LayerSet }): Frame {
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const { sourceW: w, sourceH: h, resolution, headBox, rigScale: S } = g;
  // Issue #366: one run is the file itself, centred on the resolution square at one run px per source px.
  const pad = g.single === true ? padToSquare(w, h, resolution) : squarePad(w, h);
  const W = Math.trunc(w * S);
  const H = Math.trunc(h * S);
  if (W < 1 || H < 1) fail('ASSEMBLE_RIG_SIZE', 'config.assemble.rig_scale', `${S} makes a ${W}x${H} rig from a ${w}x${h} painting; at least 1x1 is required`);
  const [x0, y0, x1, y1] = headBox;
  // A single run (issue #359) has no crop: its box is the full run's frame, derived, and may reach past the painting.
  if (g.single !== true && !headBoxInside(headBox, w, h)) {
    fail('ASSEMBLE_HEAD_BOX_INSIDE', 'config.seethrough.head_box', `is [${headBox.join(', ')}]; a non-empty box inside the ${w}x${h} painting is required`);
  }
  const headBottom = Math.trunc(y1 * S) - HEAD_BOTTOM_INSET;
  if (g.single !== true && headBottom - CROP_PROBE_ROWS < 0 && y1 > y0) {
    fail(
      'ASSEMBLE_HEAD_BOX_INSIDE',
      'config.seethrough.head_box',
      `bottom ${y1} is rig row ${Math.trunc(y1 * S)}; the crop line (that row - ${HEAD_BOTTOM_INSET}) probes ${CROP_PROBE_ROWS} rows above itself, so a bottom at rig row ${HEAD_BOTTOM_INSET + CROP_PROBE_ROWS} or further down is required`,
    );
  }
  if (runs !== undefined && g.single === true) {
    // Issue #366: a single run's file is padded to the resolution square, so a side below it is fixed; a side above it
    // is not, and a painting of another size would map no part back to the file.
    const c = runs.full.canvas;
    if (c.w > resolution || c.h > resolution) {
      fail(
        'ASSEMBLE_RUN_CANVAS',
        `the full run (${runs.full.source})`,
        `has a ${c.w}x${c.h} canvas; with one run the file is padded to the ${resolution}x${resolution} square config.seethrough.resolution ${resolution} makes, and padding cannot shrink a canvas, so no side above ${resolution} is required — a resolution of at least ${Math.max(c.w, c.h)}, the file's longer side`,
      );
    }
    if (c.w !== w || c.h !== h) {
      fail(
        'ASSEMBLE_SINGLE_RUN_SOURCE',
        `the painting (--source, ${w}x${h})`,
        `is not the size of the full run's file (${runs.full.source}), ${c.w}x${c.h}; with one run the painting is that file flattened, and every part's box maps back to the file through it, so a ${c.w}x${c.h} painting is required`,
      );
    }
  } else if (runs !== undefined) {
    for (const run of ['full', 'head'] as const) {
      const c = runs[run].canvas;
      if (c.w !== resolution || c.h !== resolution) {
        fail('ASSEMBLE_RUN_CANVAS', `the ${run} run (${runs[run].source})`, `has a ${c.w}x${c.h} canvas; config.seethrough.resolution ${resolution} makes ${resolution}x${resolution} required`);
      }
    }
  }
  refuseIfAny(problems);
  return {
    W,
    H,
    S,
    fullPad: pad.left,
    fullPadTop: pad.top,
    fullK: pad.side / resolution,
    headBox,
    headK: (x1 - x0) / resolution,
    headBottom,
  };
}
