import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type BoneSnapshot, type Frame, loadPosable, type Mesh, sampleAnimation, sampleSetupPose,
} from '@rig-c/core/render';
import { type PoseName, POSES } from '../../fixtures/poses.ts';
import { type ProposeFixturePart } from '../../fixtures/propose.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { type LayerSet } from '../../src/layers.ts';
import { type Proposal } from '../../src/propose.ts';
import { newRaster } from '../../src/raster/index.ts';
import { readTag, type TagReading } from '../../src/tags.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';

/** A full-run layer set built in memory: one opaque rectangle per layer on a square canvas. */
function headRun(side: number, rects: Array<[string, number, number, number, number]>): LayerSet {
  return {
    form: 'wrapper',
    hidden: [],
    source: 'fixture layers.json',
    canvas: { w: side, h: side },
    layers: rects.map(([name, left, top, w, h], i) => {
      const pixels = newRaster(w, h);
      for (let j = 0; j < w * h; j++) pixels.data.set([200, 180, 170, 255], j * 4);
      return { name, tag: readTag(name) as TagReading, file: null, pixels, left, top, right: left + w, bottom: top + h, depth: null, drawOrder: i, opaquePx: w * h };
    }),
  };
}

/**
 * How far a mesh part's pixels leave the rigid motion of one bone over the
 * idle, posed by spine-core through rig-c's sampler: per pixel centre in
 * `groups`, its setup-pose triangle's barycentric weights carried to every
 * frame (60 fps), against the same point carried by `bone`'s world transform.
 * Returns the largest offset per group, in world units (= rig px at scale 1).
 */
function offBone(buildDir: string, slot: string, bone: string, at: readonly [number, number], H: number, groups: Record<string, Array<[number, number]>>): Record<string, number> {
  const { data } = loadPosable(join(buildDir, 'skeleton.json'), join(buildDir, 'skeleton.atlas'), buildDir);
  const setup = sampleSetupPose(data, { bones: true })[0];
  const frames = sampleAnimation(data, 'idle', 60, { bones: true });
  const mesh = (f: Frame): Mesh => f.pieces.find((q) => q.slot === slot && q.kind === 'mesh') as Mesh;
  const boneOf = (f: Frame): BoneSnapshot => (f.bones ?? []).find((b) => b.name === bone) as BoneSnapshot;
  const b0 = boneOf(setup);
  // The crop-to-world offset, read off the bone rather than assumed: its crop origin is `at`.
  const ox = b0.worldX - at[0];
  const oy = b0.worldY - cropToSpineY(at[1], H);
  const s0 = mesh(setup).world;
  const tri = mesh(setup).triangles;
  const out: Record<string, number> = {};
  const located = Object.entries(groups).map(([g, pts]) => [
    g,
    pts.map(([cx, cy]) => {
      const X = cx + ox;
      const Y = cropToSpineY(cy, H) + oy;
      for (let t = 0; t < tri.length; t += 3) {
        const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
        const det = (s0[2 * j + 1] - s0[2 * l + 1]) * (s0[2 * i] - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (s0[2 * i + 1] - s0[2 * l + 1]);
        const u = ((s0[2 * j + 1] - s0[2 * l + 1]) * (X - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (Y - s0[2 * l + 1])) / det;
        const v = ((s0[2 * l + 1] - s0[2 * i + 1]) * (X - s0[2 * l]) + (s0[2 * i] - s0[2 * l]) * (Y - s0[2 * l + 1])) / det;
        if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) return { X, Y, i, j, l, u, v };
      }
      return null;
    }),
  ] as const);
  for (const [g, pts] of located) {
    let worst = pts.some((q) => q === null) ? Number.POSITIVE_INFINITY : 0;
    for (const f of frames) {
      const w = mesh(f).world;
      const b = boneOf(f);
      for (const q of pts) {
        if (q === null) continue;
        const x = q.u * w[2 * q.i] + q.v * w[2 * q.j] + (1 - q.u - q.v) * w[2 * q.l];
        const y = q.u * w[2 * q.i + 1] + q.v * w[2 * q.j + 1] + (1 - q.u - q.v) * w[2 * q.l + 1];
        const dx = q.X - b0.worldX;
        const dy = q.Y - b0.worldY;
        const det = b0.a * b0.d - b0.b * b0.c;
        const lx = (b0.d * dx - b0.b * dy) / det;
        const ly = (-b0.c * dx + b0.a * dy) / det;
        worst = Math.max(worst, Math.hypot(x - (b.worldX + b.a * lx + b.b * ly), y - (b.worldY + b.c * lx + b.d * ly)));
      }
    }
    out[g] = worst;
  }
  return out;
}

/** Pixel centres of a part's rectangle `[x, y, w, h]` (rig px, as `rects` holds them); `row` keeps one rig row only. */
function rectPixels(p: ProposeFixturePart, k: number, row?: number): Array<[number, number]> {
  const [x0, y0, w, h] = (p.rects ?? [[p.x, p.y, p.w, p.h]])[k];
  const out: Array<[number, number]> = [];
  for (let y = y0; y < y0 + h; y++) if (row === undefined || y === row) for (let x = x0; x < x0 + w; x++) out.push([x + 0.5, y + 0.5]);
  return out;
}

/** A pose's parts and painting on disk (soft edges, so a build can be checked), and its keypoint file beside them. */
function poseDir(
  dir: string,
  name: PoseName,
  { writeProposeFixture }: ProposeSuiteDependencies,
): string {
  const d = join(dir, `pose-${name}`);
  writeProposeFixture(d, POSES[name].parts, POSES[name].rig, true);
  writeFileSync(join(d, 'keypoints.json'), JSON.stringify(POSES[name].keypoints));
  return d;
}

/** A drafted limb (issue #349) as one line: `<part> <from> <bone>[ <joint>]` per segment, or `none`. */
function limbText(p: Proposal, name: string): string {
  const l = p.limbs?.[name];
  return l === undefined ? 'none' : l.segments.map((sg) => [sg.part, sg.from, sg.bone, ...(sg.joint === undefined ? [] : [sg.joint])].join(' ')).join(' | ');
}

export { headRun, rectPixels, offBone, poseDir, limbText };
