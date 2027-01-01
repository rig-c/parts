import { MAX_SIDE, snap } from './contour-sampling.ts';
import { type BoneTransform, cropToSpineY, toBoneLocal } from './coords.ts';
import type { MeshAttachment, WeightEntry } from './rig.ts';
import { pyRound } from './round.ts';
import type { Influence } from './weights.ts';
import { meshObject, onReplayGrid, OpRefused } from './remeshdelta-common.ts';
import { isNumber, isRecord, isVec, type Vec } from './remeshdelta-document-fields.ts';

export const vertexPartPosition = (att: MeshAttachment, i: number): Vec =>
  [att.uvs[2 * i] * att.width, att.uvs[2 * i + 1] * att.height];

type BindingInput = {
  part: string;
  attachment: MeshAttachment;
  rigSize: Vec;
  world: ReadonlyMap<string, BoneTransform>;
};

export function createReplayVertices(
  input: BindingInput, [ox, oy]: Vec, tolerance: number,
  placed6: (v: number) => number, roundShares: (list: readonly Influence[]) => Influence[],
) {
  const att = input.attachment;
  const { width: w, height: h } = att;
  const object = meshObject(input.part);
  if (!isNumber(w) || !isNumber(h) || w <= 0 || h <= 0) {
    throw new OpRefused('REMESH_DELTA_SOURCE', object, `has image size ${w}x${h}; requires positive finite width and height`);
  }
  if (!isVec(input.rigSize) || input.rigSize[0] <= 0 || input.rigSize[1] <= 0) {
    throw new OpRefused('REMESH_DELTA_SOURCE', 'parts.json rig_size', 'requires two positive finite dimensions');
  }
  if (!Array.isArray(att.uvs) || att.uvs.length % 2 !== 0) {
    throw new OpRefused('REMESH_DELTA_SOURCE', `${object} uvs`, 'requires an array of vertex UV pairs');
  }
  const CX = input.rigSize[0] / 2;
  const H = input.rigSize[1];
  const V0 = att.uvs.length / 2;
  // Exact positions (part px) and their grid snaps, by id; the uv and weights to write, by id.
  const PX: number[] = [];
  const PY: number[] = [];
  const X: number[] = [];
  const Y: number[] = [];
  const uv: Vec[] = [];
  const wt: WeightEntry[][] = [];
  const live: boolean[] = [];
  const moved = new Set<number>();
  const added = new Set<number>();
  const removed = new Set<number>();
  const setPos = (id: number, x: number, y: number): void => {
    PX[id] = x;
    PY[id] = y;
    X[id] = snap(x);
    Y[id] = snap(y);
  };

  const bind = (shares: readonly Influence[], x: number, y: number): WeightEntry[] =>
    shares.map(({ bone, weight }) => {
      const m = input.world.get(bone);
      const at = `${input.part}'s weights`;
      if (m === undefined) throw new OpRefused('REMESH_DELTA_SOURCE', at, `name bone "${bone}", which rig.json does not declare`);
      let bx: number;
      let by: number;
      try {
        [bx, by] = toBoneLocal(m, ox + x - CX, cropToSpineY(oy + y, H));
      } catch (err) {
        if (!(err instanceof Error)) throw err;
        throw new OpRefused('REMESH_DELTA_SOURCE', at, `cannot bind to bone "${bone}": ${err.message}`);
      }
      if (!isNumber(bx) || !isNumber(by)) {
        throw new OpRefused('REMESH_DELTA_SOURCE', at, `bind to bone "${bone}" at (${bx}, ${by}); finite bone-local coordinates are required`);
      }
      return { bone, x: placed6(bx), y: placed6(by), weight };
    });

  // The part's origin is read, not trusted: every input binding must be what its uv states at (ox, oy).
  for (let i = 0; i < V0; i++) {
    const u = att.uvs[2 * i];
    const v = att.uvs[2 * i + 1];
    if (!Object.hasOwn(att.uvs, 2 * i) || !Object.hasOwn(att.uvs, 2 * i + 1) || !isNumber(u) || !isNumber(v)) {
      throw new OpRefused('REMESH_DELTA_SOURCE', `${object} vertex ${i}`, `has UV (${u}, ${v}); two finite UV coordinates are required`);
    }
    const [x, y] = vertexPartPosition(att, i);
    if (!onReplayGrid(x, y)) {
      throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} vertex ${i}`,
        `is at part (${x}, ${y}); replay predicates require snapped coordinates within ±${MAX_SIDE} px`);
    }
    const weights = att.weights?.[i];
    if (!Array.isArray(att.weights) || !Object.hasOwn(att.weights, i) || !Array.isArray(weights) || weights.length === 0) {
      throw new OpRefused('REMESH_DELTA_SOURCE', `${object} weights[${i}]`, 'requires a non-empty array of vertex bindings');
    }
    for (let k = 0; k < weights.length; k++) {
      const e: unknown = Object.hasOwn(weights, k) ? weights[k] : undefined;
      if (!isRecord(e) || typeof e.bone !== 'string' || !isNumber(e.x) || !isNumber(e.y) || !isNumber(e.weight)) {
        throw new OpRefused('REMESH_DELTA_SOURCE', `${object} weights[${i}][${k}]`,
          'requires a binding with a bone name and finite x, y and weight');
      }
    }
    const again = bind(weights, x, y);
    const off = again.findIndex((e, k) => Math.abs(e.x - weights[k].x) > tolerance || Math.abs(e.y - weights[k].y) > tolerance);
    if (off >= 0) {
      const e = weights[off];
      throw new OpRefused('REMESH_DELTA_SOURCE', `${object} vertex ${i}`, `binds to "${e.bone}" at (${e.x}, ${e.y}); its uv at the part's origin (${ox}, ${oy}) binds at (${again[off].x}, ${again[off].y}) — the input's placement is not the one parts.json states, so no position the delta names can be bound`);
    }
    setPos(i, x, y);
    uv.push([u, v]);
    wt.push(weights);
    live.push(true);
  }

  const crop = (id: number): Vec => [PX[id] + ox, PY[id] + oy];
  const inImage = (x: number, y: number): boolean => x >= 0 && x <= w && y >= 0 && y <= h;
  const mustLive = (id: number, what: string): void => {
    if (id >= live.length) throw new OpRefused('REMESH_DELTA_OP', '', `names ${what} ${id}, which is out of range (ids 0..${live.length - 1} exist at this op)`);
    if (!live[id]) throw new OpRefused('REMESH_DELTA_OP', '', `names ${what} ${id}, which an earlier op removed`);
  };
  const blend = (parts: ReadonlyArray<readonly [number, number]>): Influence[] => {
    const by = new Map<string, number>();
    for (const [id, f] of parts) for (const e of wt[id]) by.set(e.bone, (by.get(e.bone) ?? 0) + e.weight * f);
    const sum = [...by.values()].reduce((s, x) => s + x, 0);
    if (sum === 0 || !Number.isFinite(sum)) {
      throw new OpRefused('REMESH_DELTA_OP', '', `blends vertices ${parts.map(([id]) => id).join(', ')} with total weight ${sum}; a finite nonzero blend is required`);
    }
    return roundShares([...by].map(([bone, weight]) => ({ bone, weight: weight / sum })));
  };
  const addVertex = (x: number, y: number, shares: Influence[]): number => {
    const id = live.length;
    setPos(id, x, y);
    live.push(true);
    uv.push([pyRound(x / w, 6), pyRound(y / h, 6)]);
    wt.push(bind(shares, x, y));
    added.add(id);
    return id;
  };

  return { object, X, Y, PX, PY, w, h, ox, oy, V0, uv, wt, live, moved, added, removed,
    tolerance, setPos, bind, crop, inImage, mustLive, blend, addVertex };
}

export type ReplayVertices = ReturnType<typeof createReplayVertices>;
