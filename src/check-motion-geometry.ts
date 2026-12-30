import { existsSync, readFileSync } from 'node:fs';
import { refuseIfAny } from './errors.ts';
import type { GeometryPose, MeshRest, BoneTrack, BoneWorld } from './instruments.ts';
import type { PosedAttachment } from './requirements.ts';
import type { Viewport, FrameSet, IdleGeometry } from './check.ts';
import { GEOMETRY_SPEC, isRecord } from './check-motion-frames.ts';

/**
 * The bones a part's attachments are bound to in the default skin (issue #231): a mesh's weights, or its slot's
 * bone for an attachment that carries no weights.
 */
export function boundBones(rig: Record<string, unknown>, part: string, attachmentKey?: string): Set<string> {
  const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((sl) => sl.name === part);
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = skin[part];
  const atts = !isRecord(onSlot) ? [] : attachmentKey !== undefined ? [onSlot[attachmentKey]]
    : isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot);
  const bound = new Set<string>();
  for (const a of atts) {
    if (isRecord(a) && Array.isArray(a.weights)) for (const v of a.weights) for (const w of Array.isArray(v) ? v : []) if (isRecord(w) && typeof w.bone === 'string') bound.add(w.bone);
    if (!(isRecord(a) && Array.isArray(a.weights)) && slot !== undefined && typeof slot.bone === 'string') bound.add(slot.bone);
  }
  return bound;
}

/**
 * The chains that carry a part (issues #231, #245): the bones its attachments
 * are bound to in the default skin ({@link boundBones}); the leaves among them
 * — those with no other of them below — each walked up the bone tree to the
 * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
 * rotate-keyed links, each under the one before at one period). Each chain is
 * its links' names from the root, once, in the order the leaves find them.
 */
export function chainsCarryingWith(
  chainFigures: typeof import('./instruments.ts').chainFigures,
  rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): { found: string[][]; bound: Set<string> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const bound = boundBones(rig, part);
  const under = (b: string, anc: string): boolean => {
    const seen = new Set<string>();
    for (let x = parent.get(b) ?? null; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      if (x === anc) return true;
      seen.add(x);
    }
    return false;
  };
  const leaves = [...bound].filter((b) => ![...bound].some((o) => o !== b && under(o, b)));
  const chains = chainFigures(rig, motion).chains.filter((c) => c.length >= 2);
  const chainOf = new Map<string, string[]>();
  for (const c of chains) for (const l of c) chainOf.set(l.bone, c.map((x) => x.bone));
  const found: string[][] = [];
  for (const leaf of leaves) {
    const seen = new Set<string>();
    for (let b: string | null = leaf; b !== null && !seen.has(b); b = parent.get(b) ?? null) {
      seen.add(b);
      const c = chainOf.get(b);
      if (c !== undefined) {
        if (!found.some((f) => f[0] === c[0])) found.push(c);
        break;
      }
    }
  }
  return { found, bound };
}

/**
 * One bone's world transform at the setup pose and on every frame of a set,
 * off the geometry {@link readGeometry} read beside those frames. A string
 * (the reason) when the set has no geometry file; a `CHECK_GEOMETRY_FILE`
 * refusal when the file disagrees with the frames it sits beside in what the
 * face half needs and the stretch does not read: the viewport (the transforms
 * would be carried onto another grid), the frame indices, the bone on the
 * setup pose and on every frame with six finite numbers, and each frame's time.
 */
export function boneTrackOf(geo: IdleGeometry | null, path: string, set: FrameSet, bone: string): BoneTrack | string {
  if (geo === null) return `${path} does not exist, so no bone's per-frame transform is known (rigc render writes it with --geometry)`;
  const gv = geo.viewport;
  const vp = set.viewport;
  const keys: Array<keyof Viewport> = ['x', 'y', 'width', 'height', 'scale', 'pixelWidth', 'pixelHeight'];
  const off = keys.filter((k) => gv?.[k] !== vp[k]);
  if (off.length > 0) return geometryProblem(path, `viewport ${off.map((k) => `${k} ${JSON.stringify(gv?.[k])}`).join(', ')}; the frames.json beside it says ${off.map((k) => `${k} ${vp[k]}`).join(', ')} — the transforms would be carried onto another grid`);
  const world = (bones: unknown, at: string): BoneWorld => {
    const b = Array.isArray(bones) ? bones.filter(isRecord).find((x) => x.name === bone) : undefined;
    if (b === undefined) return geometryProblem(path, `${at} has no bone "${bone}"`);
    const f = ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const;
    const bad = f.filter((k) => typeof b[k] !== 'number' || !Number.isFinite(b[k]));
    if (bad.length > 0) return geometryProblem(path, `${at} bone "${bone}" field(s) ${bad.map((k) => `"${k}" ${JSON.stringify(b[k])}`).join(', ')}; finite numbers are required`);
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  if (geo.frames.length !== set.frames.length || geo.frames.some((f, i) => f.index !== set.frames[i].index)) {
    return geometryProblem(path, `holds frame(s) [${geo.frames.map((f) => String(f.index)).join(', ')}]; the set holds [${set.frames.map((f) => f.index).join(', ')}]`);
  }
  const badTime = geo.times.findIndex((t) => typeof t !== 'number' || !Number.isFinite(t));
  if (badTime >= 0) return geometryProblem(path, `frame ${String(geo.frames[badTime].index)} field "time" is ${JSON.stringify(geo.times[badTime])}; a number of seconds is required`);
  return { bone, setup: world(geo.setupBones, 'setup'), frames: geo.frameBones.map((bs, i) => world(bs, `frame ${String(geo.frames[i].index)}`)), times: geo.times as number[] };
}

export function sameViewport(a: Viewport, b: Viewport): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.scale === b.scale && a.pixelWidth === b.pixelWidth && a.pixelHeight === b.pixelHeight;
}

export function geometryProblem(object: string, detail: string): never {
  refuseIfAny([{ code: 'CHECK_GEOMETRY_FILE', object, detail }]);
  throw new Error('unreachable');
}

export function numberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

/**
 * The mesh half of a `rigc-geometry/1` file: every `rest` entry of kind
 * `mesh`, and each frame's attachments. Null when the file does not exist
 * (the line then says SKIP, naming it); a file that exists and does not hold
 * `frames` frames of well-formed vertices is refused naming what is wrong,
 * because a figure read off a half-written export would be a wrong number
 * printed as a measurement.
 */
export function readGeometry(path: string, frames: number): IdleGeometry | null {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || raw.spec !== GEOMETRY_SPEC) return geometryProblem(path, `"spec" is ${JSON.stringify(isRecord(raw) ? raw.spec : raw)?.slice(0, 40)}; ${JSON.stringify(GEOMETRY_SPEC)} is required`);
  if (!Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const meshes: MeshRest[] = [];
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || r.kind !== 'mesh') continue;
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `${at} has no string "slot" and "attachment"`);
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    meshes.push({ slot: r.slot, attachment: r.attachment, vertices: r.vertices, triangles: tri });
  }
  const want = new Map(meshes.map((m) => [`${m.slot}\u0000${m.attachment}`, m.vertices.length]));
  const poses: GeometryPose[] = [];
  for (const [i, f] of raw.frames.entries()) {
    if (!isRecord(f) || typeof f.index !== 'number' || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "index" or "attachments"`);
    const attachments: GeometryPose['attachments'][number][] = [];
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') continue;
      const n = want.get(`${a.slot}\u0000${a.attachment}`);
      if (n === undefined) continue;
      if (!numberArray(a.vertices) || a.vertices.length !== n) {
        return geometryProblem(path, `frame ${f.index} mesh "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${n}`);
      }
      attachments.push({ slot: a.slot, attachment: a.attachment, vertices: a.vertices });
    }
    poses.push({ index: f.index, attachments });
  }
  return {
    meshes,
    frames: poses,
    viewport: isRecord(raw.viewport) ? raw.viewport : null,
    setupBones: isRecord(raw.setup) ? raw.setup.bones : undefined,
    frameBones: raw.frames.map((f) => (isRecord(f) ? f.bones : undefined)),
    times: raw.frames.map((f) => (isRecord(f) ? f.time : undefined)),
  };
}

/**
 * Every attachment a `rigc-geometry/1` file shows, frame by frame, keyed by
 * its slot: the posed vertices with the rest vertices and triangles of the
 * same slot and attachment — regions and meshes alike, which a seam
 * requirement reads (issue #111). Read only for a `seam` requirement, so a
 * run without one reads the file exactly as before ({@link readGeometry}).
 * A file that is not a whole export of `frames` frames — a rest entry without
 * well-formed vertices and triangles, a frame showing an attachment with no
 * rest entry or another vertex count — is refused naming what is wrong.
 */
export function attachmentPoses(path: string, frames: number): Array<Map<string, PosedAttachment>> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not read as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const rest = new Map<string, { vertices: number[]; triangles: number[] }>();
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `rest[${i}] has no string "slot" and "attachment"`);
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    rest.set(`${r.slot}\u0000${r.attachment}`, { vertices: r.vertices, triangles: tri });
  }
  return raw.frames.map((f, i) => {
    if (!isRecord(f) || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "attachments"`);
    const shown = new Map<string, PosedAttachment>();
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') return geometryProblem(path, `frames[${i}] holds an attachment with no string "slot" and "attachment"`);
      const r = rest.get(`${a.slot}\u0000${a.attachment}`);
      if (r === undefined) return geometryProblem(path, `frames[${i}] shows slot "${a.slot}" attachment "${a.attachment}", which "rest" has no entry for`);
      if (!numberArray(a.vertices) || a.vertices.length !== r.vertices.length) return geometryProblem(path, `frames[${i}] slot "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${r.vertices.length}`);
      shown.set(a.slot, { rest: r.vertices, posed: a.vertices, triangles: r.triangles });
    }
    return shown;
  });
}
