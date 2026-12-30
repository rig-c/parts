import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { counterClockwiseInSpineWorld } from '../src/mesh.ts';
import { PAD, rigJsonText } from '../src/rig.ts';
import { pyRound } from '../src/round.ts';
import { type Segment } from '../src/weights.ts';
import {
  type Json,
  type Obj,
  obj,
  arr,
  num,
  str,
  readJson,
  nums,
  type PartBox,
  type RestMesh,
  type Geometry,
  locate,
  at,
  type P2,
  resolveSegments,
} from './density_survey_inputs.ts';
import { orient, delaunay, snap, fitAffine, type WeightEntry, weightsAt, skin } from './density_survey_rows.ts';

// ---------------------------------------------------------------------------
// arm 5 (Stage C): insertion where the motion says
// ---------------------------------------------------------------------------

/** Arm 5's bound on the idle's posed displacement against the lattice, rig px (Stage C: 1.0). */
export const INSERT_BOUNDS = [1.0] as const;

/**
 * The most vertices arm 5 inserts into one part. Reaching it with the bound still exceeded is the part's refusal,
 * not a result. 64 is about a quarter of the smallest arm-0 lattice it replaces on these examples (the trailer neck's
 * 170 vertices sit far above it; demo's neck has 159): an insertion count that met it would leave the draft no
 * cheaper than the lattice on a small part. Fixed before the run.
 */
export const INSERT_CAP = 64;

/** A sample this close (rig px) to a vertex of the candidate mesh is not an insertion site: the vertex is already there. */
const NEAR_VERTEX_PX = 0.5;

/** A sample this close (rig px) to a bound segment's end is "at a joint". */
export const JOINT_PX = 8;

export interface Insertion { at: [number, number]; displacement: number; frame: number; bones: string; where: string }
export interface InsertPart { part: string; inserted: number; capped: boolean; stopped?: 'bound' | 'cap' | 'attempts' | 'no site'; rejected?: number; before: number; after: number; extraBefore?: number | null; extraAfter?: number | null; triangles: number; vertices: number; ms: number; skinControl: number; weightControl: number; insertions: Insertion[] }

/**
 * Arm 5 on one part: the draft's mesh (outline and ribs kept and locked) against arm 0's lattice as the dense
 * reference, both posed over the idle — the candidate by its own weights and each frame's bone transforms, the
 * reference by `rigc render --geometry`. Samples are every vertex and triangle centroid of both meshes lying in both
 * (the Stage A rule); while the largest displacement over the samples is above the bound and fewer than
 * {@link INSERT_CAP} vertices were inserted, one vertex goes in at the largest-displacement sample that is no vertex
 * already (farther than {@link NEAR_VERTEX_PX}), weighted by the part's own rule (`influences` at its `r`, segments
 * and exponent), and the mesh is re-triangulated: the holding triangle split, then flipped to the constrained
 * Delaunay triangulation with every outline and rib edge locked.
 *
 * Two controls run first and fail by name: the draft's own weights recomputed (≤ 1e-3) and its posed vertices
 * re-skinned from the frames' bone transforms (≤ 1e-3 rig px, every frame).
 */
/**
 * A second insertion criterion beside the idle bound (Stage C on idle ∪ bend, `tools/bend_survey.ts`): read on the
 * candidate as it stands — its vertices in setup world, weights and triangles — it says whether the part still
 * violates it, and the sample (setup world) to insert at; `near` says whether a point is already a vertex.
 */
export type ExtraCriterion = (worldV: readonly P2[], W: readonly WeightEntry[][], tri: readonly number[], near: (p: P2) => boolean) => { violated: boolean; site: P2 | null; value: number; flipped: number };

function insertPart(part: string, att: Obj, ribEdges: ReadonlyArray<readonly [number, number]>, config: Obj, box: PartBox, cand: Geometry, ref: Geometry, bound: number, extra: ExtraCriterion | null = null): { attachment: Obj; row: InsertPart } {
  const t0 = performance.now();
  const w = num(att.width, 'width');
  const h = num(att.height, 'height');
  const uvs = nums(att.uvs, 'uvs');
  const V: P2[] = [];
  // a contour vertex sits on the 1/256 px grid and its uv is rounded to 6 places (under 1/512 px on any part here), so snapping recovers it exactly
  for (let i = 0; i < uvs.length; i += 2) V.push(snap([uvs[i] * w, uvs[i + 1] * h]));
  const H = num(att.hull, 'hull');
  const setup = cand.setup.get(part) as number[];
  const worldOf: P2[] = V.map((_, i) => [setup[2 * i], setup[2 * i + 1]]);
  const toWorld = fitAffine(V, worldOf);
  const toPart = fitAffine(worldOf, V);
  const mesh = obj(obj(config.meshes, 'meshes')[part], `meshes.${part}`);
  const r = num(mesh.r, 'r');
  const exponent = typeof mesh.exponent === 'number' ? mesh.exponent : undefined;
  const segs = resolveSegments(config, part);
  const wsegs: Segment[] = segs.map((sg) => ({ bone: sg.bone, a: sg.a, b: sg.b }));
  const offset: P2 = [box.x - PAD, box.y - PAD];
  const W: WeightEntry[][] = arr(att.weights, 'weights').map((row) => arr(row, 'row').map((e0) => {
    const e = obj(e0, 'entry');
    return { bone: str(e.bone, 'bone'), x: num(e.x, 'x'), y: num(e.y, 'y'), weight: num(e.weight, 'weight') };
  }));
  // controls
  let weightControl = 0;
  V.forEach((v, i) => {
    const mine = weightsAt(v, offset, wsegs, r, toWorld, cand.setupBones, exponent);
    if (mine.length !== W[i].length || mine.some((m, j) => m.bone !== W[i][j].bone)) throw new Error(`insertPart: control — vertex ${i} of "${part}" is weighted to other bones here than in the draft`);
    mine.forEach((m, j) => (weightControl = Math.max(weightControl, Math.abs(m.weight - W[i][j].weight), Math.abs(m.x - W[i][j].x), Math.abs(m.y - W[i][j].y))));
  });
  if (weightControl > 1e-3) throw new Error(`insertPart: control — the draft's weights of "${part}" recomputed differ by ${weightControl}`);
  let skinControl = 0;
  cand.frames.forEach((f, fi) => {
    const posed = f.get(part) as number[];
    W.forEach((ws, i) => {
      const [x, y] = skin(ws, cand.frameBones[fi]);
      skinControl = Math.max(skinControl, Math.hypot(x - posed[2 * i], y - posed[2 * i + 1]));
    });
  });
  if (skinControl > 1e-3) throw new Error(`insertPart: control — the draft's posed vertices of "${part}" re-skinned differ by ${skinControl} rig px`);

  const refRest = ref.rest.get(part) as RestMesh;
  const refV = ref.setup.get(part) as number[];
  const frames = Math.min(cand.frames.length, ref.frames.length);
  let tri = nums(att.triangles, 'triangles');
  const locked = new Set<string>();
  for (let i = 0; i < H; i++) locked.add(`${i},${(i + 1) % H}`);
  for (const [a, b] of ribEdges) locked.add(`${a},${b}`);
  const insertions: Insertion[] = [];
  const chainNames = arr(config.bones, 'bones').map((b) => obj(b, 'bone').chain).filter((c): c is string => typeof c === 'string');
  const chainOf = (bone: string): string | null => chainNames.find((c) => bone.startsWith(c) && /^\d+$/.test(bone.slice(c.length))) ?? null;
  const skipped: P2[] = [];

  const measure = (): { max: number; frame: number; site: P2 | null; siteD: number; siteFrame: number } => {
    const cw = V.map((v) => toWorld(v));
    const flat = cw.flat();
    const posed = Array.from({ length: frames }, (_, fi) => W.map((ws) => skin(ws, cand.frameBones[fi])).flat());
    const pts: P2[] = [];
    for (let i = 0; i < refV.length; i += 2) pts.push([refV[i], refV[i + 1]]);
    for (let t = 0; t < refRest.triangles.length; t += 3) pts.push([(refV[refRest.triangles[t] * 2] + refV[refRest.triangles[t + 1] * 2] + refV[refRest.triangles[t + 2] * 2]) / 3, (refV[refRest.triangles[t] * 2 + 1] + refV[refRest.triangles[t + 1] * 2 + 1] + refV[refRest.triangles[t + 2] * 2 + 1]) / 3]);
    for (const p of cw) pts.push(p);
    for (let t = 0; t < tri.length; t += 3) pts.push([(flat[tri[t] * 2] + flat[tri[t + 1] * 2] + flat[tri[t + 2] * 2]) / 3, (flat[tri[t] * 2 + 1] + flat[tri[t + 1] * 2 + 1] + flat[tri[t + 2] * 2 + 1]) / 3]);
    let max = 0;
    let frame = -1;
    let site: P2 | null = null;
    let siteD = 0;
    let siteFrame = -1;
    for (const p of pts) {
      const a = locate(refV, refRest.triangles, p[0], p[1]);
      const b = locate(flat, tri, p[0], p[1]);
      if (a === null || b === null) continue;
      let d = 0;
      let df = -1;
      for (let fi = 0; fi < frames; fi++) {
        const [x0, y0] = at(ref.frames[fi].get(part) as number[], refRest.triangles, a);
        const [x1, y1] = at(posed[fi], tri, b);
        const dd = Math.hypot(x1 - x0, y1 - y0);
        if (dd > d) [d, df] = [dd, fi];
      }
      if (d > max) [max, frame] = [d, df];
      const near = cw.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= NEAR_VERTEX_PX) || skipped.some((q) => q[0] === p[0] && q[1] === p[1]);
      if (!near && d > siteD) [site, siteD, siteFrame] = [p, d, df];
    }
    return { max, frame, site, siteD, siteFrame };
  };

  const nearVertex = (p: P2): boolean => V.some((v) => {
    const q = toWorld(v);
    return Math.hypot(q[0] - p[0], q[1] - p[1]) <= NEAR_VERTEX_PX;
  }) || skipped.some((q) => q[0] === p[0] && q[1] === p[1]);
  const extraNow = (): ReturnType<ExtraCriterion> | null => (extra === null ? null : extra(V.map((v) => toWorld(v)), W, tri, nearVertex));
  let m = measure();
  let e = extraNow();
  const before = m.max;
  const extraBefore = e?.value ?? null;
  let capped = false;
  let attempts = 0;
  let stopped: InsertPart['stopped'] = 'bound';
  while (m.max > bound || e?.violated === true) {
    const byIdle = m.max > bound;
    const site = byIdle ? m.site : (e as ReturnType<ExtraCriterion>).site;
    if (insertions.length >= INSERT_CAP || site === null) {
      stopped = site === null ? 'no site' : 'cap';
      capped = site !== null;
      break;
    }
    const pw = site;
    const pp = toPart(pw);
    // split the triangle holding the point
    let held = -1;
    for (let t = 0; t < tri.length && held < 0; t += 3) {
      const [a, b, c] = [V[tri[t]], V[tri[t + 1]], V[tri[t + 2]]];
      const o1 = orient(a, b, pp);
      const o2 = orient(b, c, pp);
      const o3 = orient(c, a, pp);
      if ((o1 > 1e-9 && o2 > 1e-9 && o3 > 1e-9) || (o1 < -1e-9 && o2 < -1e-9 && o3 < -1e-9)) held = t;
    }
    if (held < 0) {
      // on an edge (or the outline) to within rounding: not a site; the next largest is taken instead
      skipped.push(pw);
      m = measure();
      e = extraNow();
      continue;
    }
    const was = tri;
    const k = V.length;
    V.push(pp);
    const ws = weightsAt(pp, offset, wsegs, r, toWorld, cand.setupBones, exponent);
    W.push(ws);
    const [a, b, c] = [tri[held], tri[held + 1], tri[held + 2]];
    tri = [...tri.slice(0, held), ...tri.slice(held + 3), a, b, k, b, c, k, c, a, k];
    tri = delaunay(tri, V, locked);
    // an insertion that leaves the idle worse above the bound, flips more triangles at the bend, or (a bend site)
    // leaves the bend reading larger, is undone and its site skipped; 4 x the cap undone stops the part ('attempts')
    const m2 = measure();
    const e2 = extraNow();
    if ((m2.max > bound && m2.max > m.max) || (e !== null && e2 !== null && (e2.flipped > e.flipped || (!byIdle && e2.value > e.value)))) {
      V.pop();
      W.pop();
      tri = was;
      skipped.push(pw);
      attempts++;
      if (attempts > 4 * INSERT_CAP) {
        stopped = 'attempts';
        break;
      }
      continue;
    }
    const rp: P2 = [pp[0] + offset[0], pp[1] + offset[1]];
    const top = [...ws].sort((x, y) => y.weight - x.weight);
    const joint = segs.some((sg) => Math.hypot(sg.a[0] - rp[0], sg.a[1] - rp[1]) <= JOINT_PX || Math.hypot(sg.b[0] - rp[0], sg.b[1] - rp[1]) <= JOINT_PX);
    const [c1, c2] = [chainOf(top[0].bone), top.length > 1 ? chainOf(top[1].bone) : null];
    const second = top.length > 1 && top[1].weight >= 0.25;
    const where = joint
      ? 'at a joint'
      : !second
        ? `inside ${top[0].bone}`
        : c1 !== null && c2 !== null && c1 !== c2
          ? `between chains ${c1} / ${c2}`
          : c1 === null && c2 === null
            ? `segment crossing ${top[0].bone} / ${top[1].bone}`
            : c1 !== null && c1 === c2
              ? `along chain ${c1}`
              : `chain and segment ${top[0].bone} / ${top[1].bone}`;
    insertions.push({ at: [pyRound(rp[0], 2), pyRound(rp[1], 2)], displacement: pyRound(byIdle ? m.siteD : (e as ReturnType<ExtraCriterion>).value, 3), frame: byIdle ? m.siteFrame : -1, bones: top.slice(0, 2).map((x) => `${x.bone} ${x.weight}`).join(', '), where: `${byIdle ? 'idle' : 'bend'}: ${where}` });
    m = m2;
    e = e2;
  }
  // the triangles back to the lattice's winding, then Spine's
  const oriented: number[] = [];
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    if (orient(V[a], V[b], V[c]) > 0) oriented.push(a, b, c);
    else oriented.push(a, c, b);
  }
  const triangles = counterClockwiseInSpineWorld(oriented);
  const attachment: Obj = {
    ...att,
    uvs: V.flatMap(([x, y]) => [pyRound(x / w, 6), pyRound(y / h, 6)]),
    triangles,
    hull: H,
    weights: W.map((ws) => ws.map((e) => ({ bone: e.bone, x: e.x, y: e.y, weight: e.weight }))) as unknown as Json,
  };
  return { attachment, row: { part, inserted: insertions.length, capped, stopped, rejected: attempts, before: pyRound(before, 3), after: pyRound(m.max, 3), extraBefore: extraBefore === null ? null : pyRound(extraBefore, 3), extraAfter: e === null ? null : pyRound(e.value, 3), triangles: triangles.length / 3, vertices: V.length, ms: Math.round(performance.now() - t0), skinControl, weightControl, insertions } };
}

/** Arm 5's rig: the draft's rig directory copied, every mesh the draft turned to contour (`drafted`) run through {@link insertPart}; an author's own contour mesh (a soft region's) is left as it was. */
export function insertRig(draftDir: string, out: string, config: Obj, parts: readonly PartBox[], cand: Geometry, ref: Geometry, bound: number, drafted: ReadonlySet<string>, extraFor: ((part: string, cand: Geometry) => ExtraCriterion | null) | null = null): InsertPart[] {
  rmSync(out, { recursive: true, force: true });
  cpSync(join(draftDir, 'rig'), out, { recursive: true });
  const rigPath = join(out, 'rig.json');
  const rig = obj(readJson(rigPath), rigPath);
  const skin0 = obj(obj(rig.skins, 'skins').default, 'skins.default');
  const report = arr(readJson(join(draftDir, 'rig', 'mesh_report.json')), 'mesh_report').map((x) => obj(x, 'row'));
  const rows: InsertPart[] = [];
  for (const row of report) {
    const part = str(row.part, 'part');
    if (row.mode !== 'contour' || !drafted.has(part)) continue;
    const box = parts.find((q) => q.name === part);
    if (box === undefined || !ref.rest.has(part)) continue;
    const contour = obj(row.contour, 'contour');
    const ribEdges: Array<[number, number]> = [];
    for (const rb of arr(contour.ribs ?? [], 'ribs')) {
      const vs = nums(obj(rb, 'rib').vertices, 'vertices');
      for (let i = 0; i + 1 < vs.length; i++) ribEdges.push([vs[i], vs[i + 1]]);
    }
    const att = obj(obj(skin0[part], `skin ${part}`)[part], `attachment ${part}`);
    const r = insertPart(part, att, ribEdges, config, box, cand, ref, bound, extraFor === null ? null : extraFor(part, cand));
    skin0[part] = { [part]: r.attachment };
    rows.push(r.row);
  }
  writeFileSync(rigPath, rigJsonText(rig));
  return rows;
}
