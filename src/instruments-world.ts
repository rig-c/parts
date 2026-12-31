import type { StageBox } from './check.ts';
import { cropToSpineY } from './coords.ts';
import type { PartRecord } from './parts.ts';

// ---------------------------------------------------------------------------
// the face in the head's own frame (issue #33)
// ---------------------------------------------------------------------------

/** A bone's world transform as rigc's `geometry.json` records it: world = [a b; c d] local + (worldX, worldY), Spine's y-up world units. */
export interface BoneWorld {
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
}

/** One bone's world transform at the setup pose and on every frame of a render, in frame order, with each frame's time in seconds. */
export interface BoneTrack {
  bone: string;
  setup: BoneWorld;
  frames: BoneWorld[];
  times: number[];
}

/**
 * The world -> world map that carries the bone from its setup pose to a
 * frame: `frame * setup^-1`, as a {@link BoneWorld} (matrix and translation).
 * Null when the setup transform is singular.
 */
export function setupToFrame(setup: BoneWorld, frame: BoneWorld): BoneWorld | null {
  const det = setup.a * setup.d - setup.b * setup.c;
  if (!(Math.abs(det) > 1e-12)) return null;
  const ia = setup.d / det;
  const ib = -setup.b / det;
  const ic = -setup.c / det;
  const id = setup.a / det;
  const a = frame.a * ia + frame.b * ic;
  const b = frame.a * ib + frame.b * id;
  const c = frame.c * ia + frame.d * ic;
  const d = frame.c * ib + frame.d * id;
  return { a, b, c, d, worldX: frame.worldX - (a * setup.worldX + b * setup.worldY), worldY: frame.worldY - (c * setup.worldX + d * setup.worldY) };
}

/** A box in Spine world units at the setup pose (y up): x0 <= x <= x1, y0 <= y <= y1. */
export interface WorldBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Where a part's art can be, in the head's frame, over the frames: the part's
 * setup-pose box carried by the bone its slot rides to each frame and back
 * through the head's transform, as the bounding box of every corner on every
 * frame (the setup box included). For a feature the head carries rigidly it is
 * the setup box; for one its own bone moves on the face — a brow the blink
 * drops — it is the whole of where it goes. Null when a transform is singular.
 */
export function sweptBox(box: WorldBox, part: BoneTrack, head: BoneTrack): WorldBox | null {
  const corners: Array<[number, number]> = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
  let out: WorldBox = { ...box };
  for (let k = 0; k < part.frames.length; k++) {
    const f = setupToFrame(part.setup, part.frames[k]);
    const g = setupToFrame(head.setup, head.frames[k]);
    if (f === null || g === null) return null;
    const det = g.a * g.d - g.b * g.c;
    if (!(Math.abs(det) > 1e-12)) return null;
    for (const [x, y] of corners) {
      // world at frame k, then back through the head's setup -> frame map
      const wx = f.a * x + f.b * y + f.worldX - g.worldX;
      const wy = f.c * x + f.d * y + f.worldY - g.worldY;
      const hx = (g.d * wx - g.b * wy) / det;
      const hy = (-g.c * wx + g.a * wy) / det;
      out = { x0: Math.min(out.x0, hx), y0: Math.min(out.y0, hy), x1: Math.max(out.x1, hx), y1: Math.max(out.y1, hy) };
    }
  }
  return out;
}

/** A part's rig box (crop pixels, y down) as a world box at the setup pose, through the stage box and `cropToSpineY`. */
export function partWorldBox(p: PartRecord, rigH: number, stage: StageBox): WorldBox {
  return { x0: stage.x + p.x, x1: stage.x + p.x + p.w, y0: stage.y + cropToSpineY(p.y + p.h, rigH), y1: stage.y + cropToSpineY(p.y, rigH) };
}
