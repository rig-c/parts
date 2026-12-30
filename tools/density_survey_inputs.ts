import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type LatticeMeshSpec } from '../src/config.ts';
import { type ChainLine, draftContourMesh, outlineTolerance } from './contourdraft.ts';
import { ART_ALPHA } from '../src/mesh.ts';
import { alphaAbove, readPng } from '../src/raster/index.ts';
import { pyRound } from '../src/round.ts';
import { influences } from '../src/weights.ts';

export const ROOT = resolve(import.meta.dir, '..');
const RIGC = join(ROOT, 'node_modules', '.bin', 'rigc');

/**
 * The divisors c of arm 1, B = round(H / c). The middle one is the trailer's
 * coarsest grid today read as a divisor of its figure height (1108 px / grid 30
 * = 36.9, rounded to 37); the other two are one step of √2 either side (26, 52),
 * so a step moves the spacing by √2 and a lattice's triangle count by about 2 —
 * the factor the card's first judgment line is stated in. Fixed before the run.
 */
export const FIGURE_DIVISORS = [26, 37, 52] as const;

/** The stations k of arm 2 (the card's k = 1, 2, 3). */
export const ROW_STATIONS = [1, 2, 3] as const;

/**
 * The spacing a row is cut at in arm 2: the figure's middle spacing, H / 37 —
 * the same B arm 1 runs at its middle divisor — so a row's vertices sit as far
 * apart along it as arm 1's lattice corners. Fixed before the run.
 */
export const ROW_SPACING_DIVISOR = 37;

/** Arm 3's outline tolerances T, rig px (issue #265 Stage A2; HQ's T ∈ {2, 4, 8}). The margin is T too: see {@link armThreeConfig}. */
export const ARM3_TOLERANCES = [2, 4, 8] as const;

/** Arm 3's rib stations per link (Stage A2: a row at each link origin, `stations` 0 and 1). */
export const ARM3_STATIONS = [0, 1] as const;

/**
 * Arm 3's background `spacing`, px: above every part image's longer side (the rig is 1216 px tall), so the
 * background grid's only candidate is the image's corner (0, 0), and with a keep radius of half of it no candidate
 * survives beside a rib — the interior is the ribs' and nothing else (`interiorCandidates`, `keepPoints`,
 * `src/contour.ts`). A rib's halves are cut at the same spacing, so each rib is its two ends and its own point.
 */
export const ARM3_SPACING = 4096;

// ---------------------------------------------------------------------------
// small readers
// ---------------------------------------------------------------------------

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };

export function obj(v: Json | undefined, what: string): Obj {
  if (v === null || v === undefined || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what}: an object is required`);
  return v;
}
export function arr(v: Json | undefined, what: string): Json[] {
  if (!Array.isArray(v)) throw new Error(`${what}: an array is required`);
  return v;
}
export function num(v: Json | undefined, what: string): number {
  if (typeof v !== 'number') throw new Error(`${what}: a number is required`);
  if (!Number.isFinite(v)) throw new Error(`DENSITY_FINITE_NUMBER: ${what} is ${v}; a finite number is required`);
  return v;
}
export function str(v: Json | undefined, what: string): string {
  if (typeof v !== 'string') throw new Error(`${what}: a string is required`);
  return v;
}
export function readJson(path: string): Json {
  return JSON.parse(readFileSync(path, 'utf8')) as Json;
}
export function nums(v: Json | undefined, what: string): number[] {
  return arr(v, what).map((x, i) => num(x, `${what}[${i}]`));
}

// ---------------------------------------------------------------------------
// the figure
// ---------------------------------------------------------------------------

export interface PartBox { name: string; x: number; y: number; w: number; h: number }

export function partBoxes(partsJson: string): PartBox[] {
  const p = obj(readJson(partsJson), partsJson);
  return arr(p.parts, 'parts').map((q, i) => {
    const o = obj(q, `parts[${i}]`);
    return { name: str(o.name, 'name'), x: num(o.x, 'x'), y: num(o.y, 'y'), w: num(o.w, 'w'), h: num(o.h, 'h') };
  });
}

/** The figure's height, rig px: the union of every assembled part's box. */
export function figureHeight(parts: readonly PartBox[]): { height: number; top: number; bottom: number } {
  const top = Math.min(...parts.map((p) => p.y));
  const bottom = Math.max(...parts.map((p) => p.y + p.h));
  return { height: bottom - top, top, bottom };
}

/** Arm 1's config: every lattice at grid B, every contour's background spacing B, regions as declared. */
export function armOneConfig(config: Obj, B: number): { config: Obj; moved: string[] } {
  const out = JSON.parse(JSON.stringify(config)) as Obj;
  const meshes = obj(out.meshes, 'meshes');
  const moved: string[] = [];
  for (const [name, m0] of Object.entries(meshes)) {
    const m = obj(m0, `meshes.${name}`);
    if ('grid' in m) {
      moved.push(`${name} grid ${num(m.grid, 'grid')} -> ${B}`);
      m.grid = B;
    } else if ('contour' in m) {
      const c = obj(m.contour, `meshes.${name}.contour`);
      moved.push(`${name} contour spacing ${num(c.spacing, 'spacing')} -> ${B} (regions kept)`);
      c.spacing = B;
    } else moved.push(`${name} not moved (mode ${Object.keys(m).join('/')})`);
  }
  return { config: out, moved };
}

/**
 * Arm 3's config (Stage A2): each named `grid` mesh becomes a contour mesh at tolerance T and margin T — the
 * margin chosen to match the tolerance, not a guarantee of coverage: measured, T 8 fails `CONTOUR_COVERAGE` on
 * scarf `handwear_r` (1 of 21,404 art px outside) while T 2 and T 4 cover; the stage's own coverage check holds
 * every cell — with background spacing {@link ARM3_SPACING} and, for every chain its segments name, `ribs` at
 * `stations`. Its `r`, `segments`, `exponent` and `rule` stay as written; nothing else in the config moves, no
 * `stray` is added. A mesh whose segments name no chain gets no ribs — `ribs` keys must be chains (issue #188) —
 * and is listed in `gaps` with where its bones' weights cross ({@link weightCrossing}).
 */
export function armThreeConfig(config: Obj, names: readonly string[], T: number, stations: number): { config: Obj; moved: string[]; gaps: string[] } {
  const out = JSON.parse(JSON.stringify(config)) as Obj;
  const meshes = obj(out.meshes, 'meshes');
  const bones = arr(config.bones, 'bones').map((b, i) => obj(b, `bones[${i}]`));
  const chainNames = new Set(bones.filter((b) => typeof b.chain === 'string').map((b) => str(b.chain, 'chain')));
  const moved: string[] = [];
  const gaps: string[] = [];
  for (const name of names) {
    const m = obj(meshes[name], `meshes.${name}`);
    if (!('grid' in m)) {
      moved.push(`${name} not moved (not a grid mesh)`);
      continue;
    }
    const chains = arr(m.segments, `meshes.${name}.segments`).filter((x): x is string => typeof x === 'string' && chainNames.has(x));
    const next: Obj = { contour: { tolerance: T, margin: T, spacing: ARM3_SPACING, regions: [] }, r: m.r as Json, segments: m.segments as Json };
    if (chains.length > 0) next.ribs = Object.fromEntries(chains.map((c) => [c, { stations }])) as Json;
    for (const k of ['exponent', 'rule']) if (k in m) next[k] = m[k] as Json;
    meshes[name] = next;
    const others = resolveSegments(config, name).filter((sg) => !chains.some((c) => sg.bone.startsWith(c) && /^\d+$/.test(sg.bone.slice(c.length))));
    moved.push(`${name} grid ${num(m.grid, 'grid')} -> contour T ${T} margin ${T} spacing ${ARM3_SPACING}${chains.length > 0 ? `, ribs ${chains.map((c) => `${c} stations ${stations}`).join(', ')}` : ', no ribs'}`);
    if (others.length > 0) {
      const cross = chains.length === 0 ? weightCrossing(config, name) : null;
      gaps.push(`${name}: segment(s) ${others.map((o) => o.bone).join(', ')} are bone segments, not chains; ribs take chains only, so no row is placed across them${cross === null ? '' : ` — ${cross}`}`);
    }
  }
  return { config: out, moved, gaps };
}

/**
 * Where the weights of a chainless mesh's two heaviest bones cross, read off the rig stage's own rule
 * (`influences`) along the vertical through the mean x of its segments' ends, at every 1/4 rig px of the part's
 * box: the first y where the leading bone changes. Reported only — `ribs` cannot place a row there.
 */
function weightCrossing(config: Obj, name: string): string | null {
  const segs = resolveSegments(config, name);
  const mesh = obj(obj(config.meshes, 'meshes')[name], `meshes.${name}`);
  const r = num(mesh.r, 'r');
  const x = segs.reduce((a, sg) => a + sg.a[0] + sg.b[0], 0) / (2 * segs.length);
  const ys = segs.flatMap((sg) => [sg.a[1], sg.b[1]]);
  let lead: string | null = null;
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.25) {
    const inf = influences([x, y], segs.map((sg) => ({ bone: sg.bone, a: sg.a, b: sg.b })), r);
    const top = [...inf].sort((p, q) => q.weight - p.weight)[0].bone;
    if (lead !== null && top !== lead) return `the weights of ${lead} and ${top} cross at (${pyRound(x, 2)}, ${pyRound(y, 2)}) rig px, along x = ${pyRound(x, 2)}`;
    lead = top;
  }
  return null;
}

/**
 * Stage B's config: every `grid` mesh run through `draftContourMesh` (`tools/contourdraft.ts`, the rule `propose` would
 * draft by) on arm 0's own part images, at T = `outlineTolerance(H)`. A part the draft keeps on the lattice keeps
 * its entry as written; `rows` says, per part, what was drafted and why.
 */
export function draftConfig(config: Obj, partsDir: string, parts: readonly PartBox[], H: number): { config: Obj; rows: Array<{ part: string; mode: string; chains: number; ribbed: number; stations: string; note: string }>; T: number } {
  const out = JSON.parse(JSON.stringify(config)) as Obj;
  const meshes = obj(out.meshes, 'meshes');
  const chains = new Map<string, ChainLine>();
  for (const b0 of arr(config.bones, 'bones')) {
    const b = obj(b0, 'bone');
    if (typeof b.chain === 'string') chains.set(b.chain, { name: b.chain, points: [...arr(b.points, 'points').map((q) => nums(q, 'point') as P2), nums(b.tip, 'tip') as P2] });
  }
  const T = outlineTolerance(H);
  const rows: Array<{ part: string; mode: string; chains: number; ribbed: number; stations: string; note: string }> = [];
  for (const [name, m0] of Object.entries(meshes)) {
    const m = obj(m0, `meshes.${name}`);
    if (!('grid' in m)) continue;
    const box = parts.find((q) => q.name === name);
    if (box === undefined) throw new Error(`draftConfig: no part "${name}"`);
    const d = draftContourMesh(name, readPng(join(partsDir, `${name}.png`)), [box.x, box.y], m as unknown as LatticeMeshSpec, chains, T);
    if (d.mode === 'grid') {
      rows.push({ part: name, mode: 'grid', chains: 0, ribbed: 0, stations: '—', note: d.note });
      continue;
    }
    meshes[name] = d.mesh as unknown as Json;
    const st = [...new Set(Object.values(d.mesh.ribs ?? {}).map((r) => r.stations))].sort();
    rows.push({ part: name, mode: 'contour', chains: d.chains, ribbed: d.ribbed, stations: st.length === 0 ? '—' : st.join('/'), note: d.note });
  }
  return { config: out, rows, T };
}

// ---------------------------------------------------------------------------
// running the package
// ---------------------------------------------------------------------------

export interface RunResult { exit: number; log: string }

export function run(cmd: string, args: string[]): RunResult {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { exit: r.status ?? -1, log: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** A stage run into `dir`, its log and exit kept beside it; under `--reuse` a kept one is read back instead of run again. */
export function stage(dir: string, reuse: boolean, cmd: string, args: string[]): RunResult {
  const logAt = `${dir}.log`;
  const exitAt = `${dir}.exit`;
  if (reuse && existsSync(logAt) && existsSync(exitAt) && existsSync(dir)) return { exit: Number(readFileSync(exitAt, 'utf8')), log: readFileSync(logAt, 'utf8') };
  rmSync(dir, { recursive: true, force: true });
  const r = run(cmd, args);
  writeFileSync(logAt, r.log);
  writeFileSync(exitAt, String(r.exit));
  return r;
}

/** The config's sibling JSON files (animations, pose, keypoints) copied beside a rewritten config, which reads them by relative path. */
export function stageConfig(original: string, config: Obj, dir: string): string {
  mkdirSync(dir, { recursive: true });
  const from = dirname(original);
  for (const f of readdirSync(from)) {
    const p = join(from, f);
    if (f.endsWith('.json') && statSync(p).isFile()) copyFileSync(p, join(dir, f));
  }
  const at = join(dir, 'config.json');
  writeFileSync(at, `${JSON.stringify(config, null, 2)}\n`);
  return at;
}

export function buildArgs(config: string, inputs: string, requirements: string | null, out: string): string[] {
  const a = [join(ROOT, 'cli.ts'), 'build', '--config', config, '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--out', out];
  if (requirements !== null) a.push('--requirements', requirements);
  return a;
}

/** The refusal lines of a log: every line naming an upper-case rule code with a colon, as the package writes them. */
export function refusals(log: string): string[] {
  return log
    .split('\n')
    .filter((l) => /\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+:/.test(l) && !/: (PASS|REPORTED|SKIP)\b/.test(l))
    .map((l) => l.trim().slice(0, 600));
}

// ---------------------------------------------------------------------------
// geometry: rigc render --geometry
// ---------------------------------------------------------------------------

export interface BoneMatrix { a: number; b: number; c: number; d: number; x: number; y: number }
export interface RestMesh { slot: string; triangles: number[]; hull: number }
export interface Geometry {
  rest: Map<string, RestMesh>;
  setupBones: Map<string, BoneMatrix>;
  setup: Map<string, number[]>;
  frames: Array<Map<string, number[]>>;
  /** Every bone's world transform at each idle frame. */
  frameBones: Array<Map<string, BoneMatrix>>;
}

export function readGeometry(path: string): Geometry {
  const g = obj(readJson(path), path);
  const rest = new Map<string, RestMesh>();
  for (const r0 of arr(g.rest, 'rest')) {
    const r = obj(r0, 'rest[]');
    if (str(r.kind, 'kind') !== 'mesh') continue;
    rest.set(str(r.slot, 'slot'), { slot: str(r.slot, 'slot'), triangles: nums(r.triangles, 'triangles'), hull: num(r.hull, 'hull') });
  }
  const verts = (list: Json | undefined): Map<string, number[]> => {
    const m = new Map<string, number[]>();
    for (const a0 of arr(list, 'attachments')) {
      const a = obj(a0, 'attachment');
      if (rest.has(str(a.slot, 'slot'))) m.set(str(a.slot, 'slot'), nums(a.vertices, 'vertices'));
    }
    return m;
  };
  const setup = obj(g.setup, 'setup');
  const boneMap = (list: Json | undefined): Map<string, BoneMatrix> => {
    const m = new Map<string, BoneMatrix>();
    for (const b0 of arr(list, 'bones')) {
      const b = obj(b0, 'bone');
      m.set(str(b.name, 'name'), { a: num(b.a, 'a'), b: num(b.b, 'b'), c: num(b.c, 'c'), d: num(b.d, 'd'), x: num(b.worldX, 'worldX'), y: num(b.worldY, 'worldY') });
    }
    return m;
  };
  const frames = arr(g.frames, 'frames').map((f) => obj(f, 'frame'));
  return { rest, setupBones: boneMap(setup.bones), setup: verts(setup.attachments), frames: frames.map((f) => verts(f.attachments)), frameBones: frames.map((f) => boneMap(f.bones)) };
}

export function renderGeometry(candidate: string, out: string): Geometry | string {
  rmSync(out, { recursive: true, force: true });
  const r = run(RIGC, ['render', '--candidate', candidate, '--animation', 'idle', '--fps', '12', '--geometry', '--out', out]);
  if (r.exit !== 0) return `rigc render exit ${r.exit}: ${r.log.slice(-400)}`;
  return readGeometry(join(out, 'idle', 'geometry.json'));
}

function triArea(v: readonly number[], tri: readonly number[]): number {
  let s = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const [i, j, k] = [tri[t] * 2, tri[t + 1] * 2, tri[t + 2] * 2];
    s += Math.abs((v[j] - v[i]) * (v[k + 1] - v[i + 1]) - (v[j + 1] - v[i + 1]) * (v[k] - v[i])) / 2;
  }
  return s;
}

/** Each mesh's triangles and setup-pose area. */
export function meshFigures(g: Geometry, images: string | null): Array<{ slot: string; triangles: number; vertices: number; hull: number; area: number; art?: number }> {
  return [...g.rest.values()].map((m) => {
    const v = g.setup.get(m.slot) as number[];
    const row = { slot: m.slot, triangles: m.triangles.length / 3, vertices: v.length / 2, hull: m.hull, area: triArea(v, m.triangles) };
    const png = images === null ? null : join(images, `${m.slot}.png`);
    return png === null || !existsSync(png) ? row : { ...row, art: artPixels(png) };
  });
}

/** The art's area, px²: the pixels of the part's image with alpha above the mesh's art threshold (`ART_ALPHA`). */
function artPixels(png: string): number {
  const m = alphaAbove(readPng(png), ART_ALPHA);
  let n = 0;
  for (let i = 0; i < m.data.length; i++) n += m.data[i];
  return n;
}

// ---------------------------------------------------------------------------
// the displacement against arm 0
// ---------------------------------------------------------------------------

interface Located { tri: number; u: number; v: number; w: number }

/** The triangle of a mesh (setup pose) holding a point, with its barycentric weights; null outside. */
export function locate(v: readonly number[], tri: readonly number[], px: number, py: number): Located | null {
  const eps = 1e-9;
  for (let t = 0; t < tri.length; t += 3) {
    const [i, j, k] = [tri[t] * 2, tri[t + 1] * 2, tri[t + 2] * 2];
    const det = (v[j + 1] - v[k + 1]) * (v[i] - v[k]) + (v[k] - v[j]) * (v[i + 1] - v[k + 1]);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((v[j + 1] - v[k + 1]) * (px - v[k]) + (v[k] - v[j]) * (py - v[k + 1])) / det;
    const w2 = ((v[k + 1] - v[i + 1]) * (px - v[k]) + (v[i] - v[k]) * (py - v[k + 1])) / det;
    const w3 = 1 - u - w2;
    if (u >= -eps && w2 >= -eps && w3 >= -eps) return { tri: t, u, v: w2, w: w3 };
  }
  return null;
}

export function at(v: readonly number[], tri: readonly number[], l: Located): [number, number] {
  const [i, j, k] = [tri[l.tri] * 2, tri[l.tri + 1] * 2, tri[l.tri + 2] * 2];
  return [l.u * v[i] + l.v * v[j] + l.w * v[k], l.u * v[i + 1] + l.v * v[j + 1] + l.w * v[k + 1]];
}

export interface DisplacementRow { slot: string; max: number; frame: number; samples: number; outside: number }

/**
 * The largest posed displacement of one mesh against arm 0's over the idle: the
 * sample points are every setup vertex and triangle centroid of both meshes; a
 * point inside both is carried through each mesh's skinning (its setup
 * triangle's barycentric weights, applied to that triangle's posed vertices) at
 * every idle frame, and the largest distance between the two is the row. A
 * point inside only one mesh is counted as outside, not measured.
 */
export function displacement(base: Geometry, arm: Geometry): DisplacementRow[] {
  const rows: DisplacementRow[] = [];
  for (const [slot, m0] of base.rest) {
    const m1 = arm.rest.get(slot);
    if (m1 === undefined) continue;
    const v0 = base.setup.get(slot) as number[];
    const v1 = arm.setup.get(slot) as number[];
    const pts: Array<[number, number]> = [];
    for (const [v, tri] of [[v0, m0.triangles], [v1, m1.triangles]] as const) {
      for (let i = 0; i < v.length; i += 2) pts.push([v[i], v[i + 1]]);
      for (let t = 0; t < tri.length; t += 3) pts.push([(v[tri[t] * 2] + v[tri[t + 1] * 2] + v[tri[t + 2] * 2]) / 3, (v[tri[t] * 2 + 1] + v[tri[t + 1] * 2 + 1] + v[tri[t + 2] * 2 + 1]) / 3]);
    }
    const pairs: Array<[Located, Located]> = [];
    let outside = 0;
    for (const [x, y] of pts) {
      const a = locate(v0, m0.triangles, x, y);
      const b = locate(v1, m1.triangles, x, y);
      if (a === null || b === null) outside++;
      else pairs.push([a, b]);
    }
    let max = 0;
    let frame = -1;
    const n = Math.min(base.frames.length, arm.frames.length);
    for (let f = 0; f < n; f++) {
      const p0 = base.frames[f].get(slot) as number[];
      const p1 = arm.frames[f].get(slot) as number[];
      for (const [a, b] of pairs) {
        const [x0, y0] = at(p0, m0.triangles, a);
        const [x1, y1] = at(p1, m1.triangles, b);
        const d = Math.hypot(x1 - x0, y1 - y0);
        if (d > max) [max, frame] = [d, f];
      }
    }
    rows.push({ slot, max, frame, samples: pairs.length, outside });
  }
  return rows;
}

export type P2 = [number, number];

/** The mesh's bound segments as the rig stage resolves them (`buildRig`'s `meshSegments`), in rig px, each chain link with the joint before it. */
export function resolveSegments(config: Obj, part: string): Array<{ bone: string; a: P2; b: P2; chainJoint: P2 | null }> {
  const bones = arr(config.bones, 'bones').map((b, i) => obj(b, `bones[${i}]`));
  const mesh = obj(obj(config.meshes, 'meshes')[part], `meshes.${part}`);
  const out: Array<{ bone: string; a: P2; b: P2; chainJoint: P2 | null }> = [];
  for (const s of arr(mesh.segments, `meshes.${part}.segments`)) {
    if (typeof s === 'string') {
      const chain = bones.find((b) => b.chain === s);
      if (chain !== undefined) {
        const pts = arr(chain.points, 'points').map((p) => nums(p, 'point') as P2);
        pts.push(nums(chain.tip, 'tip') as P2);
        for (let i = 0; i + 1 < pts.length; i++) out.push({ bone: `${s}${i}`, a: pts[i], b: pts[i + 1], chainJoint: i === 0 ? null : pts[i - 1] });
      } else {
        const b = bones.find((x) => x.name === s);
        if (b === undefined || b.tip === undefined) throw new Error(`meshes.${part}: segment "${s}" is neither a chain nor a bone with a tip`);
        out.push({ bone: s, a: nums(b.at, 'at') as P2, b: nums(b.tip, 'tip') as P2, chainJoint: null });
      }
    } else {
      const t = arr(s, 'segment');
      out.push({ bone: str(t[0], 'bone'), a: nums(t[1], 'a') as P2, b: nums(t[2], 'b') as P2, chainJoint: null });
    }
  }
  return out;
}
