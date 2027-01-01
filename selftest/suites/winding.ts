import { counter, section } from '../support.ts';
import { parseConfig } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { contourMesh, contourTopologyProblems, delaunayViolations } from '../../src/contour.ts';
import { blocks, BUILDING, CONVEX } from '../../fixtures/contour.ts';
import { ART_ALPHA, counterClockwiseInSpineWorld, latticeMesh, oneLoop } from '../../src/mesh.ts';
import { type AlphaMask, measureMeshQuality } from '@rig-c/core/mesh';
import { autoReductionInput, autoSource } from '../../src/automesh.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import type { Mask } from '../../src/raster/index.ts';
import { rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import type { MeshAttachment } from '../../src/rig.ts';
import type { WindingSuiteDependencies } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// winding (issue #126): every emitter writes its triangles counter-clockwise in Spine world
// ---------------------------------------------------------------------------

/**
 * rig-c's own reading of a mesh's winding: the `MQ_ORIENTATION` row of
 * `measureMeshQuality` (triangles with a negative area in Spine world, y up
 * through `cropToSpineY`, outside its degeneracy band) and the triangle it names
 * first, or the text of what refused the reading. Geometry only, unweighted.
 */
function rigcWinding(mask: AlphaMask, points: ReadonlyArray<readonly [number, number]>, triangles: readonly number[], hull: number): { flipped: number; at: number | null } | string {
  const w = mask.width;
  const h = mask.height;
  try {
    const rep = measureMeshQuality({
      id: 'winding',
      attachment: { skin: null, slot: 'w', attachment: 'w' },
      art: { mask, threshold: 1, frame: { space: 'part-local-drawing-px-y-down', width: w, height: h, pageScale: 1, conversion: 'texels = px * pageScale' } },
      source: { points: points.map(([x, y]) => [x, y] as [number, number]), uvs: points.flatMap(([x, y]) => [x / w, y / h]), triangles: [...triangles], hull, weights: null },
      targets: { artFit: null, maxBoundaryDeviation: null, regions: [] },
      referenceHull: null,
      minArtSamples: 1,
      regionArtSamples: [],
      protect: null,
      influences: null,
      boneOrder: null,
      preset: null,
    });
    const row = rep.candidates[0]?.geometry?.rows.find((r) => r.code === 'MQ_ORIENTATION');
    if (row === undefined || row.value === null) return `no MQ_ORIENTATION value (${row?.state ?? 'no row'})`;
    const at = row.worst !== null && 'triangle' in row.worst.at ? (row.worst.at.triangle as number) : null;
    return { flipped: row.value, at };
  } catch (err) {
    return `measureMeshQuality threw: ${(err as Error).message.slice(0, 200)}`;
  }
}

/** The triangles a written mesh attachment holds that are not counter-clockwise in Spine world: its UVs on its image, y up through `cropToSpineY`. */
function clockwiseInWrittenMesh(att: MeshAttachment): number[] {
  const p: Array<[number, number]> = [];
  for (let k = 0; k < att.uvs.length; k += 2) p.push([att.uvs[k] * att.width, cropToSpineY(att.uvs[k + 1] * att.height, att.height)]);
  const out: number[] = [];
  for (let t = 0; t < att.triangles.length; t += 3) {
    const [a, b, c] = [p[att.triangles[t]], p[att.triangles[t + 1]], p[att.triangles[t + 2]]];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) out.push(t / 3);
  }
  return out;
}

/** Triangle `t` of a list turned the other way round — the plant every control below uses. */
function turnOne(triangles: readonly number[], t: number): number[] {
  const out = [...triangles];
  [out[3 * t + 1], out[3 * t + 2]] = [out[3 * t + 2], out[3 * t + 1]];
  return out;
}

/** Every path in a JSON value whose key is `deform` (a Spine deform timeline or the reduction input's list). */
function deformKeys(v: unknown, path = '$'): string[] {
  if (Array.isArray(v)) return v.flatMap((e, i) => deformKeys(e, `${path}[${i}]`));
  if (v !== null && typeof v === 'object') return Object.entries(v as Record<string, unknown>).flatMap(([k, e]) => [...(k === 'deform' ? [`${path}.${k}`] : []), ...deformKeys(e, `${path}.${k}`)]);
  return [];
}

export function runWindingSuite({ autoRigConfig, buildRig }: WindingSuiteDependencies): number {
  section('winding: every emitter writes its triangles counter-clockwise in Spine world (issue #126)');
  const { say, bad } = counter();
  const cloth = blocks(24, 16, [[4, 4, 16, 8]]);
  const artOf = (m: AlphaMask): Mask => ({ width: m.width, height: m.height, data: Uint8Array.from(m.alpha, (a) => (a > ART_ALPHA ? 1 : 0)) });
  const read = (r: { flipped: number; at: number | null } | string): string => (typeof r === 'string' ? r : `${r.flipped} flipped${r.at === null ? '' : ` (first: triangle ${r.at})`}`);

  // WD01 — the lattice.
  const latticeCases: Array<[string, AlphaMask]> = [['cloth (fixtures/rig.ts)', cloth], ...BUILDING.map((c) => [c.name, c.mask] as [string, AlphaMask])];
  const lat = latticeCases.map(([name, m]) => {
    const lm = latticeMesh(name, artOf(m), 8);
    return { name, m, lm: 'code' in lm ? null : lm };
  });
  const latReads = lat.map((x) => ({ name: x.name, T: x.lm === null ? -1 : x.lm.triangles.length / 3, r: x.lm === null ? 'refused' : rigcWinding(x.m, x.lm.vertices, x.lm.triangles, x.lm.hull) }));
  const lat0 = lat[0].lm;
  const latPlant = lat0 === null ? 'refused' : rigcWinding(cloth, lat0.vertices, turnOne(lat0.triangles, 5), lat0.hull);
  say(
    'WD01_EVERY_LATTICE_TRIANGLE_IS_COUNTER_CLOCKWISE_IN_SPINE_WORLD_AND_ONE_TURNED_BACK_IS_NAMED',
    latReads.every((x) => typeof x.r !== 'string' && x.r.flipped === 0) && latReads[0].T === 12 && typeof latPlant !== 'string' && latPlant.flipped === 1 && latPlant.at === 5,
    `rig-c's MQ_ORIENTATION, lattice at grid 8: ${latReads.map((x) => `${x.name} T ${x.T}: ${read(x.r)}`).join('; ')}; cloth with triangle 5 turned back (planted): ${read(latPlant)}`,
    'the cloth block, 16x8 padded to 24x16, is 3x2 cells of grid 8 and two triangles each: 12, every one counter-clockwise (0 flipped) by the winding\'s definition; turning one back is exactly one flipped triangle, named by its index',
  );

  // Equal-length bridges between the two columns must choose the top row.
  const bridge1870 = (data: Uint8Array) => oneLoop({ width: 3, height: 2, data }, 1);
  const upper1870 = bridge1870(Uint8Array.of(1, 0, 1, 1, 0, 1));
  const topOnly1870 = bridge1870(Uint8Array.of(1, 0, 1, 0, 0, 0));
  say(
    'WD_LOOP_BRIDGE_PRESERVES_FIRST_ROW_MAJOR_PAIR_1870MESHES',
    upper1870.passes === 1 && !upper1870.settled && upper1870.cells.data.join('') === '111101' &&
      topOnly1870.cells.data.join('') === '111000',
    `parallel columns: ${upper1870.cells.data.join('')}; top row only: ${topOnly1870.cells.data.join('')}`,
    'the parallel columns tie at the top and bottom rows; row-major order chooses the top endpoints, and a one-pass limit exposes exactly which row received the bridge',
  );

  const joined1870 = latticeMesh('joined cells', { width: 2, height: 1, data: Uint8Array.of(1, 1) }, 1);
  say(
    'WD_LATTICE_SHARED_EDGE_PRESERVES_HULL_AND_TRIANGLE_ORDER_1870MESHES',
    !('code' in joined1870) && joined1870.hull === 6 && joined1870.loops === 1 && joined1870.pinchedVertices === 0 &&
      JSON.stringify(joined1870.vertices) === '[[0,0],[1,0],[2,0],[2,1],[1,1],[0,1]]' &&
      joined1870.triangles.join(',') === '0,4,1,0,5,4,1,4,2,2,4,3',
    JSON.stringify(joined1870),
    'two horizontal cells share the internal edge; the outline starts at the first top-left vertex and the two cells use opposite diagonals',
  );

  // WD02 — the contour mesh.
  const con = BUILDING.map((c) => ({ c, m: contourMesh(c.name, c.mask, c.params) }));
  const conReads = con.map(({ c, m }) => ({ name: c.name, T: Array.isArray(m) ? -1 : m.triangles.length / 3, r: Array.isArray(m) ? 'refused' : rigcWinding(c.mask, m.vertices, m.triangles, m.hull) }));
  const convex = con[0].m;
  const conPlant = Array.isArray(convex) ? null : turnOne(convex.triangles, 0);
  const conPlantRead = Array.isArray(convex) || conPlant === null ? 'refused' : rigcWinding(CONVEX.mask, convex.vertices, conPlant, convex.hull);
  const conPlantTopo = Array.isArray(convex) || conPlant === null ? [] : contourTopologyProblems('convex', convex.vertices, conPlant, convex.hull);
  const t0 = conPlant === null ? '' : `triangle 0 (${conPlant[0]}, ${conPlant[1]}, ${conPlant[2]}) is clockwise in Spine world`;
  say(
    'WD02_EVERY_CONTOUR_TRIANGLE_IS_COUNTER_CLOCKWISE_AND_ONE_TURNED_BACK_IS_REFUSED_BY_THE_MESHS_OWN_TILING_CHECK',
    conReads.every((x) => typeof x.r !== 'string' && x.r.flipped === 0) &&
      conReads[0].T === 22 &&
      typeof conPlantRead !== 'string' &&
      conPlantRead.flipped === 1 &&
      conPlantRead.at === 0 &&
      conPlantTopo.length === 1 &&
      conPlantTopo[0].code === 'CONTOUR_TILING' &&
      conPlantTopo[0].detail.startsWith(t0),
    `rig-c's MQ_ORIENTATION: ${conReads.map((x) => `${x.name} T ${x.T}: ${read(x.r)}`).join('; ')}; convex with triangle 0 turned back (planted): ${read(conPlantRead)}; contourTopologyProblems -> ${conPlantTopo.map(problemLine).join('; ') || 'nothing'}`,
    'the contour mesh is triangulated wound as its outline (clockwise on screen, so clockwise in Spine world too) and written with each triple\'s last two corners swapped; the convex block is 22 triangles (CT01); a triangle turned back is one flipped by rigc and CONTOUR_TILING by the module, which gates every mesh it returns',
  );

  // WD03 — Delaunay does not depend on winding: the module's output and a list wound as the outline read alike.
  const kite: Array<[number, number]> = [[0, 0], [8, 0], [9, 4], [0, 2]];
  const kiteRows: Array<[string, number[], number]> = [
    ['diagonal 1-3, clockwise on screen', [0, 1, 3, 1, 2, 3], 0],
    ['diagonal 1-3, counter-clockwise in Spine world', counterClockwiseInSpineWorld([0, 1, 3, 1, 2, 3]), 0],
    ['diagonal 0-2, clockwise on screen', [0, 1, 2, 0, 2, 3], 1],
    ['diagonal 0-2, counter-clockwise in Spine world', counterClockwiseInSpineWorld([0, 1, 2, 0, 2, 3]), 1],
  ];
  const kiteGot = kiteRows.map(([label, tri, want]) => ({ label, got: delaunayViolations(kite, tri), want }));
  say(
    'WD03_THE_DELAUNAY_COUNT_READS_EITHER_WINDING_ALIKE_AND_STILL_NAMES_THE_BAD_DIAGONAL',
    kiteGot.every((k) => k.got === k.want),
    kiteGot.map((k) => `${k.label}: ${k.got} (by hand ${k.want})`).join('; '),
    'CT19\'s kite: only the 0-2 diagonal puts the far vertex inside a circumcircle; the count is a property of the triangle set, so turning every triangle must not move it — CT19 reads the built meshes, which are now counter-clockwise in Spine world',
  );

  // WD04 — the rig stage writes what each emitter built: lattice, contour and auto, read off the written attachment.
  const contourRig = rigConfig();
  contourRig.meshes = { cloth: { contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'] } };
  const modes: Array<[string, Record<string, unknown>]> = [
    ['lattice', rigConfig()],
    ['contour', contourRig],
    ['auto', autoRigConfig()],
  ];
  const builtModes = modes.map(([mode, c]) => {
    try {
      return { mode, out: buildRig(parseConfig(c), rigParts(), rigImages()), why: '' };
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      return { mode, out: null, why: err.problems.map(problemLine).join('; ').slice(0, 300) };
    }
  });
  const written = builtModes.map((b) => {
    const att = b.out === null ? null : (b.out.rig.skins.default.cloth.cloth as MeshAttachment);
    return { mode: b.mode, att, why: b.why, cw: att === null ? null : clockwiseInWrittenMesh(att) };
  });
  const latticeAtt = written[0].att;
  const plantedAtt = latticeAtt === null ? null : clockwiseInWrittenMesh({ ...latticeAtt, triangles: turnOne(latticeAtt.triangles, 3) });
  say(
    'WD04_THE_RIG_STAGE_WRITES_EVERY_MESH_COUNTER_CLOCKWISE_IN_SPINE_WORLD_IN_ALL_THREE_MODES',
    written.every((w) => w.cw !== null && w.cw.length === 0 && (w.att?.triangles.length ?? 0) > 0) && plantedAtt !== null && plantedAtt.length === 1 && plantedAtt[0] === 3,
    `${written.map((w) => `${w.mode}: ${w.att === null ? `refused ${w.why}` : `${w.att.triangles.length / 3} triangles, clockwise ${JSON.stringify(w.cw)}`}`).join('; ')}; the lattice attachment with triangle 3 turned back (planted): clockwise ${JSON.stringify(plantedAtt)}`,
    'read off rig.json as written — each attachment\'s UVs on its image, y up through cropToSpineY — so a turn anywhere between an emitter and the file, or a second one, shows here by mode and triangle',
  );

  // WD05 — deform: no emitter writes a deform key, and the automatic mode hands rig-c deform [] and no linked mesh.
  const scanned = builtModes.flatMap((b) => (b.out === null ? [`${b.mode}: not built`] : [...deformKeys(b.out.rig, `${b.mode} rig`), ...deformKeys(b.out.motion, `${b.mode} motion`)]));
  const conv = autoSource('convex', CONVEX.mask, syntheticPolicy(8));
  const input = Array.isArray(conv) ? null : autoReductionInput({ part: 'convex', mask: CONVEX.mask, ox: 0, oy: 0, spec: syntheticPolicy(8), source: conv, weights: null, boneOrder: [] });
  const motion0 = builtModes[0].out?.motion ?? null;
  const motionPlant = motion0 === null ? [] : deformKeys({ ...motion0, animations: { idle: { deform: { default: { cloth: { cloth: [{ time: 0, vertices: [0, 0] }] } } } } } }, 'planted motion');
  say(
    'WD05_NO_EMITTER_WRITES_A_DEFORM_KEY_AND_THE_AUTOMATIC_MODE_HANDS_OVER_DEFORM_EMPTY',
    scanned.length === 0 && input !== null && JSON.stringify(input.deform) === '[]' && JSON.stringify(input.linkedMeshes) === '[]' && motionPlant.length === 1 && motionPlant[0] === 'planted motion.animations.idle.deform',
    `deform keys in the three rigs and motions: ${scanned.join(', ') || 'none'}; reduction input deform ${JSON.stringify(input?.deform)}, linkedMeshes ${JSON.stringify(input?.linkedMeshes)}; a motion with a deform timeline (planted): ${motionPlant.join(', ') || 'nothing found'}`,
    'a vertices deform key is indexed by vertex and would not move with a winding change; there is none to move, and the scan that says so finds one when it is there',
  );

  return bad();
}
