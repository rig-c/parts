import { counter, section } from '../support.ts';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { DEFAULT_PACK_MODE, gateGreen, packedBuildArgs } from '../../src/check.ts';
import { parseConfig } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import {
  artMask,
  contourFit,
  type ContourMesh,
  contourMesh,
  FAINT_ALPHA,
  contourOutline,
  type ContourParams,
  type ContourRegion,
  contourTopologyProblems,
  delaunayViolations,
  GRID,
  growSilhouette,
  inCircle,
  interiorCandidates,
  keepPoints,
  marginDisc,
  outlineInRegions,
  withinMarginSquared,
} from '../../src/contour.ts';
import {
  BASE,
  blockOutline,
  blocks,
  BOTTLE,
  BRIDGE_BASE,
  BUILDING,
  CONCAVE,
  type ContourCase,
  CONVEX,
  EMPTY,
  FAINT,
  FAINT_AT_LINE,
  FAR,
  FEATHERED,
  FEATHERED_CORE,
  FULL,
  HOLE,
  ISLANDS,
  NEAR,
  NOTCH,
  NOTCH_CUT,
  NOTCHED,
  PAIR,
  PINCH,
  REGION,
  REGION_FAR_BACKGROUND,
  SPIKE,
  STRAND,
  STRAND_CHAIN,
  STRIP,
} from '../../fixtures/contour.ts';
import {
  checkHullOrder,
  earClip,
  findSelfIntersection,
  offsetPolygon,
  simplifyClosedPolygon,
  traceAlphaOutline,
  traceOutline,
} from '@rig-c/core/mesh';
import { type PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { connectedComponents, encodePngBytes, fillHoles, type Mask, newRaster } from '../../src/raster/index.ts';
import type { ContourSuiteDependencies } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// the contour mesh (issue #84, step 1)
// ---------------------------------------------------------------------------

/** A contour mesh, or the codes and details that refused it, for a case line. */
function contourOf(c: ContourCase, params: ContourParams = c.params): ContourMesh | Problem[] {
  return contourMesh(c.name, c.mask, params);
}

function contourCodes(r: ContourMesh | Problem[]): string {
  return Array.isArray(r) ? r.map((p) => p.code).join(', ') || 'no problem' : 'built';
}

/**
 * A rig spec carrying every mesh of `cases` as an authored mesh on one bone at
 * the origin, every vertex weighted 1 to it — the smallest spec rig-c's
 * gate takes a mesh in — with each mask written as its PNG, and a motion with
 * no animation.
 */
function writeContourRig(dir: string, meshes: ReadonlyArray<readonly [ContourCase, ContourMesh]>): void {
  mkdirSync(join(dir, 'images'), { recursive: true });
  let W = 0;
  let H = 0;
  const skin: Record<string, Record<string, unknown>> = {};
  for (const [c, m] of meshes) {
    const { width: w, height: h, alpha } = c.mask;
    W = Math.max(W, w);
    H = Math.max(H, h);
    const img = newRaster(w, h);
    for (let i = 0; i < w * h; i++) img.data.set([200, 120, 60, alpha[i]], i * 4);
    writeFileSync(join(dir, 'images', `${c.name}.png`), encodePngBytes(img));
    skin[c.name] = {
      [c.name]: {
        type: 'mesh',
        image: `${c.name}.png`,
        width: w,
        height: h,
        uvs: m.vertices.flatMap(([x, y]) => [x / w, y / h]),
        triangles: m.triangles,
        hull: m.hull,
        weights: m.vertices.map(([x, y]) => [{ bone: 'root', x, y: cropToSpineY(y, h), weight: 1 }]),
      },
    };
  }
  const rig = {
    spec: 'rigc-rig/1',
    name: 'contour_probe',
    images: 'images',
    // Twice the largest image, so no mesh spans the stage (rig-play's A14 is about the stage, not the mesh).
    skeleton: { x: 0, y: 0, width: 2 * W, height: 2 * H },
    bones: [{ name: 'root', x: 0, y: 0 }],
    slots: meshes.map(([c]) => ({ name: c.name, bone: 'root', attachment: c.name })),
    skins: { default: skin },
  };
  writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
  const motion = { spec: 'rigc-motion/1', archetype: 'contour_probe', cut: 'contour_probe', easings: {}, groups: {}, animations: {} };
  writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
}

/** Swap vertices 1 and 2 of a mesh — the same triangles over the same points, listed with the outline out of order. */
function swapHullPair(m: ContourMesh): ContourMesh {
  const relabel = (i: number): number => (i === 1 ? 2 : i === 2 ? 1 : i);
  const vertices = m.vertices.map((_, i) => m.vertices[relabel(i)]);
  return { ...m, vertices, triangles: m.triangles.map(relabel) };
}

export function runContourSuite(deps: ContourSuiteDependencies): number {
  const { sameVertices, suiteRigc, temp, vertexText } = deps;
  section('contour: the alpha outline through rigc, declared interior points, a triangulation that never crosses the outline');
  const { say, bad } = counter();
  const built = (r: ContourMesh | Problem[]): ContourMesh | null => (Array.isArray(r) ? null : r);
  const has = (r: ContourMesh | Problem[], code: string, ...words: string[]): boolean =>
    Array.isArray(r) && r.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));

  // CT01 — the convex block, every figure by hand (fixtures/contour.ts).
  const convex = built(contourOf(CONVEX));
  const convexHull = blockOutline(4, 4, 24, 16);
  const convexInside: Array<[number, number]> = [[8, 8], [16, 8], [24, 8], [8, 16], [16, 16], [24, 16]];
  say(
    'CT01_A_CONVEX_BLOCK_MESHES_TO_ITS_HAND_COUNTED_OUTLINE_POINTS_AND_TRIANGLES',
    convex !== null &&
      convex.hull === 12 &&
      sameVertices(convex.vertices, [...convexHull, ...convexInside]) &&
      convex.triangles.length / 3 === 2 * 18 - 12 - 2 &&
      convex.report.artPixels === 24 * 16 &&
      convex.report.coveredArtPixels === 24 * 16 &&
      convex.report.meshArea === 24 * 16 + 2 * 24 + 2 * 16 &&
      convex.report.enclosedTransparentArea === 2 * 24 + 2 * 16 &&
      convex.report.grownPixels === 2 * 24 + 2 * 16 &&
      convex.report.overshoot === 1 &&
      convex.report.overshootBound === 2 &&
      convex.report.filledHolePixels === 0,
    convex === null
      ? `refused: ${contourCodes(contourOf(CONVEX))}`
      : `vertices ${vertexText(convex.vertices)} (hull ${convex.hull}); ${convex.triangles.length / 3} triangles; art ${convex.report.artPixels}, covered ${convex.report.coveredArtPixels}; area ${convex.report.meshArea} px², ${convex.report.enclosedTransparentArea} transparent; overshoot ${convex.report.overshoot} against ${convex.report.overshootBound}`,
    'the outline is the filled silhouette grown by the margin (a pixel joins when its centre is within 1 px of an art centre: the four neighbours), traced by rigc and simplified (tolerance 0 keeps every corner): a 24x16 block becomes the 26x18 rectangle less its four corner pixels, 12 vertices; the six interior points are the spacing-8 grid points at least 4 px from it, and the triangle count is Euler\'s 2V - hull - 2',
  );

  // CT02 — the concave U: the keep tie, the notch, and the triangulation that ignores the outline.
  const concave = built(contourOf(CONCAVE));
  const uHull: Array<[number, number]> = [[4, 3], [12, 3], [12, 4], [13, 4], [13, 19], [27, 19], [27, 4], [28, 4], [28, 3], [36, 3], [36, 4], [37, 4], [37, 28], [36, 28], [36, 29], [4, 29], [4, 28], [3, 28], [3, 4], [4, 4]];
  const uInside: Array<[number, number]> = [[6, 12], [30, 12], [6, 18], [30, 18], [6, 24], [12, 24], [18, 24], [24, 24], [30, 24]];
  const inNotch = (m: ContourMesh): number => {
    let n = 0;
    for (let t = 0; t < m.triangles.length; t += 3) {
      const cx = (m.vertices[m.triangles[t]][0] + m.vertices[m.triangles[t + 1]][0] + m.vertices[m.triangles[t + 2]][0]) / 3;
      const cy = (m.vertices[m.triangles[t]][1] + m.vertices[m.triangles[t + 1]][1] + m.vertices[m.triangles[t + 2]][1]) / 3;
      if (cx > 13 && cx < 27 && cy < 19) n++;
    }
    return n;
  };
  const fan: number[] = [];
  for (let i = 1; i < uHull.length - 1; i++) fan.push(0, i + 1, i); // counter-clockwise in Spine world, the module's form
  const fanProblems = contourTopologyProblems('concave fan', uHull, fan, uHull.length);
  say(
    'CT02_A_CONCAVE_U_KEEPS_ITS_NOTCH_EMPTY_AND_A_FAN_THAT_BRIDGES_IT_IS_REFUSED',
    concave !== null &&
      sameVertices(concave.vertices, [...uHull, ...uInside]) &&
      concave.triangles.length / 3 === 2 * 29 - 20 - 2 &&
      concave.report.artPixels === 512 &&
      concave.report.grownPixels === 142 &&
      concave.report.meshArea === 512 + 142 &&
      inNotch(concave) === 0 &&
      fanProblems.some((p) => p.code === 'CONTOUR_TILING'),
    concave === null
      ? `refused: ${contourCodes(contourOf(CONCAVE))}`
      : `hull ${vertexText(concave.vertices.slice(0, concave.hull))}; interior ${vertexText(concave.vertices.slice(concave.hull))}; ${concave.triangles.length / 3} triangles, ${inNotch(concave)} with a centroid in the notch; area ${concave.report.meshArea} px²; the fan from vertex 0 over the same outline -> ${fanProblems.map((p) => `${p.code}: ${p.detail}`).join('; ') || 'nothing'}`,
    'the triangulation starts from the outline and flips only interior edges, so no triangle spans the notch; (6, y) sits exactly the keep radius 3 from x = 3 and is kept, which is the tie the rule states (>=) — but not (6, 6), √8 from the outline vertex (4, 4) the growth leaves at the arm\'s corner',
  );

  // CT03 — the narrow spike, and the tolerance at which it is lost.
  const spike = built(contourOf(SPIKE));
  const spikeHull: Array<[number, number]> = [[16, 1], [18, 1], [18, 2], [19, 2], [19, 19], [34, 19], [34, 20], [35, 20], [35, 36], [34, 36], [34, 37], [4, 37], [4, 36], [3, 36], [3, 20], [4, 20], [4, 19], [15, 19], [15, 2], [16, 2]];
  const spikeLost = contourOf(SPIKE, { ...SPIKE.params, tolerance: 3, margin: 0 });
  say(
    'CT03_A_SPIKE_TWO_PIXELS_WIDE_IS_MESHED_WHOLE_AND_A_TOLERANCE_THAT_CUTS_IT_IS_REFUSED',
    spike !== null &&
      sameVertices(spike.vertices.slice(0, spike.hull), spikeHull) &&
      spike.report.interiorVertices === 6 &&
      spike.report.artPixels === 516 &&
      spike.report.coveredArtPixels === 516 &&
      spike.report.meshArea === 516 + 126 &&
      spike.report.grownPixels === 126 &&
      has(spikeLost, 'CONTOUR_COVERAGE', 'contour mesh "spike"', 'of 516 art pixel(s)'),
    spike === null
      ? `refused: ${contourCodes(contourOf(SPIKE))}`
      : `hull ${vertexText(spike.vertices.slice(0, spike.hull))}; ${spike.report.interiorVertices} interior; covered ${spike.report.coveredArtPixels} of ${spike.report.artPixels}; at tolerance 3, margin 0: ${Array.isArray(spikeLost) ? spikeLost.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}`,
    'a 2 px feature is held whole at tolerance 0; at tolerance 3 and margin 0 Douglas-Peucker keeps the spike\'s tip (16, 2) and its foot (18, 20) and drops (18, 2) — 1.99 px off that chord — so the spike\'s right column falls outside the chord, which is the coverage refusal, not a clipped mesh',
  );

  // CT04 — feathered alpha: art is alpha ABOVE the threshold.
  const soft = built(contourOf(FEATHERED));
  const core = built(contourOf(FEATHERED_CORE));
  const below = built(contourOf(FEATHERED, { ...FEATHERED.params, threshold: 5 }));
  say(
    'CT04_FEATHERED_ALPHA_IS_ART_ONLY_ABOVE_THE_THRESHOLD',
    soft !== null &&
      core !== null &&
      below !== null &&
      soft.report.artPixels === 400 &&
      sameVertices(soft.vertices.slice(0, soft.hull), blockOutline(6, 6, 20, 20)) &&
      core.report.artPixels === 256 &&
      sameVertices(core.vertices.slice(0, core.hull), blockOutline(8, 8, 16, 16)) &&
      below.report.artPixels === 576,
    `above 8: ${soft === null ? 'refused' : `${soft.report.artPixels} px, outline ${vertexText(soft.vertices.slice(0, soft.hull))}`}; above 100: ${core === null ? 'refused' : `${core.report.artPixels} px, outline ${vertexText(core.vertices.slice(0, core.hull))}`}; planted threshold 5: ${below === null ? 'refused' : `${below.report.artPixels} px`}`,
    'the alpha-6 ring is not art at 8 and the alpha-100 ring is not art at 100 (above, not at); at 5 the whole 24x24 counts, so the threshold is read and not assumed',
  );

  // CT05 — a hole is filled and its area reported.
  const hole = built(contourOf(HOLE));
  say(
    'CT05_A_HOLE_IS_FILLED_AND_ITS_AREA_REPORTED',
    hole !== null &&
      hole.hull === 12 &&
      hole.report.filledHolePixels === 144 &&
      hole.report.grownPixels === 128 &&
      hole.report.grownHolePixels === 0 &&
      hole.report.artPixels === 880 &&
      hole.report.meshArea === 1024 + 128 &&
      hole.report.enclosedTransparentArea === 144 + 128 &&
      convex !== null &&
      convex.report.filledHolePixels === 0,
    hole === null ? `refused: ${contourCodes(contourOf(HOLE))}` : `filled ${hole.report.filledHolePixels} px, grown ${hole.report.grownPixels} px; art ${hole.report.artPixels}; area ${hole.report.meshArea} px², ${hole.report.enclosedTransparentArea} transparent; the convex block's filled area ${convex?.report.filledHolePixels}`,
    'rig-c takes one closed loop and no hole, so a hole is spanned and drawn as nothing (its alpha is 0); the settled policy is to fill it and say how much was filled',
  );

  // CT06, CT07, CT08 — islands, empty, pinch: each refused by name, beside a positive.
  const islands = contourOf(ISLANDS);
  say(
    'CT06_TWO_ISLANDS_ARE_REFUSED_WITH_EACH_ISLANDS_PIXEL_COUNT',
    has(islands, 'CONTOUR_ONE_ISLAND', 'contour mesh "islands"', '2 separate 4-connected islands', '100 px at (2, 2)', '36 px at (20, 2)') && Array.isArray(islands) && islands.length === 1 && convex !== null,
    `${Array.isArray(islands) ? islands.map((p) => `${p.code}: ${p.object} — ${p.detail}`).join('; ') : 'BUILT'}; one island (the convex block): ${convex === null ? 'refused' : 'built'}`,
    'one outline cannot enclose two islands; nothing is discarded and the lattice mode stays available for the part',
  );
  const empty = contourOf(EMPTY);
  // BASE (tolerance 0, margin 1): the pixel grows into a plus of 5, outlined by its 12 corners. Margin 0, tolerance 1:
  // Douglas-Peucker drops two corners of the 1x1 square (each 0.71 px off its diagonal), leaving 2.
  const onePixel = built(contourMesh('one pixel', blocks(10, 10, [[4, 4, 1, 1, 9]]), BASE));
  const collapsed = contourMesh('one pixel', blocks(10, 10, [[4, 4, 1, 1, 9]]), { ...BASE, tolerance: 1, margin: 0 });
  say(
    'CT07_AN_EMPTY_MASK_IS_REFUSED_AND_ONE_PIXEL_ABOVE_THE_THRESHOLD_IS_NOT',
    has(empty, 'CONTOUR_PART_HAS_ART', 'contour mesh "empty"', 'no pixel with alpha above 8') &&
      onePixel !== null &&
      onePixel.report.artPixels === 1 &&
      onePixel.report.grownPixels === 4 &&
      sameVertices(onePixel.vertices.slice(0, onePixel.hull), blockOutline(4, 4, 1, 1)) &&
      has(collapsed, 'CONTOUR_SELF_INTERSECTION', 'its outline has 2 vertices', '3 or more enclosing a positive area are required'),
    `alpha 8 at one pixel: ${Array.isArray(empty) ? empty.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}; alpha 9 at one pixel, margin 1, tolerance 0: ${onePixel === null ? 'refused' : `art ${onePixel.report.artPixels}, hull ${vertexText(onePixel.vertices.slice(0, onePixel.hull))}`}; margin 0, tolerance 1: ${Array.isArray(collapsed) ? collapsed.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}`,
    'a mesh needs an art pixel; "above 8" is the lattice\'s reading, so 8 is not art and 9 is; and an outline simplified below a triangle is refused, not handed to the ear clipper',
  );
  // The island as drawn is refused by rigc's own tracer; the silhouette this module traces is the island with its holes
  // filled, and (3, 3) is in the pocket, so that silhouette has no pinch. The guard for a pinch in the filled
  // silhouette itself is CE10; that none can occur is CE09.
  let rigcOnIsland = '';
  try {
    traceAlphaOutline(PINCH.mask, 9);
    rigcOnIsland = 'traced';
  } catch (err) {
    rigcOnIsland = (err as Error).message;
  }
  const pinch = built(contourOf(PINCH));
  say(
    'CT08_A_PINCH_ONLY_THROUGH_A_HOLE_IS_NO_PINCH_OF_THE_FILLED_SILHOUETTE_AND_THE_PART_BUILDS',
    rigcOnIsland.includes('pinches to a single point at pixel corner (4,4)') && pinch !== null && pinch.report.filledHolePixels === 4 && pinch.report.artPixels === 11,
    `rigc's traceAlphaOutline on the island as drawn: ${rigcOnIsland.slice(0, 120)}; this module: ${pinch === null ? `refused: ${contourCodes(contourOf(PINCH))}` : `built, art ${pinch.report.artPixels} px, ${pinch.report.filledHolePixels} hole px filled, hull ${pinch.hull}`}`,
    'the ruling on issue #106: the silhouette is the kept island with its holes filled (what #84 settled), and that is the mask traced; the pocket (2, 2) 2x2 is enclosed, so (3, 3) is filled and corner (4, 4) has three set pixels round it, not two',
  );

  // CT09 — coverage: a margin below what the tolerance cuts is refused, the same art at a margin that covers is not.
  // A wedge of slope 1/2: pixel (x, y) of [2, 38)² is art when 2(x − 2) <= y − 2, so row y − 2 = k holds floor(k / 2) + 1
  // pixels and the wedge 36 + 2(0 + 1 + … + 17) = 342.
  const wedge = blocks(40, 40, []);
  for (let y = 2; y < 38; y++) for (let x = 2; x < 38; x++) if (2 * (x - 2) <= y - 2) wedge.alpha[y * 40 + x] = 255;
  const wedgeCase: ContourCase = { name: 'wedge', mask: wedge, params: { ...BASE, tolerance: 1, margin: 0 } };
  const cut = contourOf(wedgeCase);
  const covered = built(contourOf(wedgeCase, { ...wedgeCase.params, margin: 1 }));
  const wider1 = contourOf(wedgeCase, { ...wedgeCase.params, margin: 2 });
  say(
    'CT09_AN_ART_PIXEL_OUTSIDE_THE_MESH_IS_REFUSED_AND_A_MARGIN_THAT_COVERS_IT_IS_NOT',
    has(cut, 'CONTOUR_COVERAGE', 'contour mesh "wedge"', 'of 342 art pixel(s)', 'every art pixel inside is required') && covered !== null && covered.report.coveredArtPixels === 342 && covered.report.artPixels === 342,
    `margin 0: ${Array.isArray(cut) ? cut.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}; margin 1: ${covered === null ? 'refused' : `covered ${covered.report.coveredArtPixels} of ${covered.report.artPixels}`}; margin 2 (not a control, reported): ${Array.isArray(wider1) ? wider1.map((p) => `${p.code}: ${p.detail.slice(0, 60)}…`).join('; ') : 'built'}`,
    'Douglas-Peucker at tolerance 1 cuts the staircase up to a pixel inward and the grown silhouette gives it a pixel to cut into; the bar is every art pixel (the lattice covers all of them by construction), not rigc\'s 99.5 %. The module never raises a margin; a margin that leaves art out is refused',
  );

  // CT10 — overshoot past margin + tolerance + 1.
  const window: Array<[number, number]> = [[0, 0], [32, 0], [32, 24], [0, 24]];
  const far = contourFit('convex', CONVEX.mask, 8, { margin: 1, tolerance: 1 }, window, [0, 1, 2, 0, 2, 3]);
  const near = convex === null ? null : contourFit('convex', CONVEX.mask, 8, { margin: 1, tolerance: 1 }, convex.vertices, convex.triangles);
  const fourRoot2 = Math.round(4 * Math.SQRT2 * 1e6) / 1e6;
  say(
    'CT10_A_MESH_REACHING_PAST_MARGIN_PLUS_TOLERANCE_PLUS_ONE_IS_REFUSED',
    far.overshoot === fourRoot2 &&
      far.problems.some((p) => p.code === 'CONTOUR_OVERSHOOT' && p.detail.includes(`reaches ${fourRoot2} px`) && p.detail.includes('= 3 px')) &&
      near !== null &&
      near.problems.length === 0,
    `the whole 32x24 window over the convex block: ${far.problems.map((p) => `${p.code}: ${p.detail}`).join('; ') || 'nothing'}; the module's own mesh: overshoot ${near?.overshoot}, ${near === null ? 'not built' : `${near.problems.length} problem(s)`}`,
    'the bound is the settled one, margin + tolerance + 1 (rigc\'s own contour bound multiplies the margin by its miter clamp, 4); pixel (0, 0)\'s centre is 4√2 from art pixel (4, 4)\'s',
  );

  // CT11 — a budget refuses and thins nothing.
  const over = contourOf(CONVEX, { ...CONVEX.params, budget: 17 });
  const at = built(contourOf(CONVEX, { ...CONVEX.params, budget: 18 }));
  say(
    'CT11_A_DECLARED_VERTEX_BUDGET_IS_REFUSED_AND_NOTHING_IS_THINNED_TO_MEET_IT',
    has(over, 'CONTOUR_BUDGET', 'has 18 vertices', 'the declared budget is 17') && at !== null && convex !== null && JSON.stringify(at) === JSON.stringify(convex),
    `budget 17: ${Array.isArray(over) ? over.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}; budget 18: ${at === null ? 'refused' : `built, ${JSON.stringify(at) === JSON.stringify(convex) ? 'the same bytes as no budget' : 'DIFFERENT bytes from no budget'}`}`,
    'the settled rule: a budget is a ceiling that refuses, never a target the mesh is thinned to',
  );

  // CT12–CT18 — topology, planted on a 4x4 square with its centre (V 5, hull 4, T 2·5 − 4 − 2 = 4).
  const sq: Array<[number, number]> = [[0, 0], [4, 0], [4, 4], [0, 4], [2, 2]];
  const sqTri = [0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]; // counter-clockwise in Spine world (y up), the module's form
  const topo = (label: string, vs: Array<[number, number]>, tri: number[], hull = 4): Problem[] => contourTopologyProblems(label, vs, tri, hull);
  const clean = topo('square', sq, sqTri);
  const plantLine = (ps: Problem[]): string => ps.map((p) => `${p.code}: ${p.detail}`).join('; ') || 'nothing';
  const plants: Array<[string, string, Problem[], string]> = [
    ['CT12_AN_INDEX_OUT_OF_RANGE_IS_REFUSED', 'CONTOUR_INDEX', topo('index', sq, [...sqTri.slice(0, 11), 7]), 'triangle 3 names vertex 7'],
    ['CT13_TWO_COINCIDENT_VERTICES_ARE_REFUSED', 'CONTOUR_COINCIDENT_VERTICES', topo('coincident', [...sq.slice(0, 4), [0, 0]], sqTri), 'vertices 0 and 4 are both at (0, 0)'],
    ['CT14_A_ZERO_AREA_TRIANGLE_IS_REFUSED', 'CONTOUR_ZERO_AREA_TRIANGLE', topo('flat', [...sq.slice(0, 4), [2, 0]], sqTri), 'triangle 0 (0, 4, 1) has zero area'],
    ['CT15_AN_OUTLINE_THAT_CROSSES_ITSELF_IS_REFUSED', 'CONTOUR_SELF_INTERSECTION', topo('bowtie', [[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]], sqTri), 'outline edge 1 meets outline edge 3'],
    ['CT16_TRIANGLES_THAT_DO_NOT_TILE_ONE_LOOP_BY_EULER_ARE_REFUSED_IN_RIGCS_WORDS', 'CONTOUR_ONE_LOOP', topo('euler', [...sq, [1, 3]], sqTri), 'the triangles do not tile the outline'],
    ['CT17_AN_OUTLINE_NOT_LISTED_FIRST_AND_IN_ORDER_IS_REFUSED_IN_RIGCS_WORDS', 'CONTOUR_ONE_LOOP', topo('order', [[2, 2], [0, 0], [4, 0], [4, 4], [0, 4]], [1, 0, 2, 2, 0, 3, 3, 0, 4, 4, 0, 1]), 'hull vertices must come first'],
    ['CT18_A_TRIANGLE_CLOCKWISE_IN_SPINE_WORLD_OR_AN_OVERLAP_RIGC_ACCEPTS_IS_REFUSED', 'CONTOUR_TILING', topo('reversed', sq, [...sqTri.slice(0, 9), 3, 0, 4]), 'triangle 3 (3, 0, 4) is clockwise in Spine world'],
  ];
  // An overlap rig-c's own outline check accepts: two triangles over the square and the same third triangle four
  // times over vertices 1, 4 = (2, 2) and 5 = (1, 1). Every edge of the repeated triangle is used four times, so rigc
  // counts it interior; V 6, hull 4, T 6 = 2·6 − 4 − 2. Its areas sum to 8 + 8 + 4 x 2 = 24 px² over a 16 px² square.
  const overlapVs: Array<[number, number]> = [...sq.slice(0, 4), [2, 2], [1, 1]];
  const overlapTri = [0, 2, 1, 0, 3, 2, 1, 5, 4, 1, 5, 4, 1, 5, 4, 1, 5, 4];
  let rigcTakesOverlap = true;
  try {
    checkHullOrder(traceOutline(6, overlapTri), 6);
  } catch {
    rigcTakesOverlap = false;
  }
  const overlap = topo('overlap', overlapVs, overlapTri);
  for (const [name, code, ps, words] of plants) {
    const last = name.startsWith('CT18');
    say(
      name,
      clean.length === 0 && ps.some((p) => p.code === code && p.detail.includes(words)) && (!last || (rigcTakesOverlap && overlap.some((p) => p.code === 'CONTOUR_TILING' && p.detail.includes('sum to 24 px²') && p.detail.includes('encloses 16 px²')))),
      `the square and its centre: ${plantLine(clean)}; planted: ${plantLine(ps)}${last ? `; the repeated triangle (rigc's traceOutline/checkHullOrder ${rigcTakesOverlap ? 'accept it' : 'REFUSE it'}): ${plantLine(overlap)}` : ''}`,
      last
        ? 'with every triangle wound one way and the boundary the outline, equal areas are what rule out an overlap — and rigc\'s outline check, which counts edge uses, does not'
        : 'the settled topology refusals, each held to a mesh in this module\'s form whatever built it',
    );
  }

  // CT19 — every mesh this module returns passes its own checks and is constrained Delaunay.
  const kite: Array<[number, number]> = [[0, 0], [8, 0], [9, 4], [0, 2]];
  const goodDiagonal = delaunayViolations(kite, [0, 1, 3, 1, 2, 3]);
  const badDiagonal = delaunayViolations(kite, [0, 1, 2, 0, 2, 3]);
  const all = BUILDING.map((c) => [c, built(contourOf(c))] as const);
  const unclean = all.filter(([, m]) => m === null || contourTopologyProblems('x', m.vertices, m.triangles, m.hull).length > 0 || m.report.nonDelaunayEdges !== 0 || m.triangles.length / 3 !== 2 * m.vertices.length - m.hull - 2);
  say(
    'CT19_EVERY_BUILT_MESH_PASSES_ITS_OWN_TOPOLOGY_CHECKS_AND_IS_CONSTRAINED_DELAUNAY',
    unclean.length === 0 && goodDiagonal === 0 && badDiagonal === 1,
    `${all.length} case(s): ${all.map(([c, m]) => `${c.name} ${m === null ? 'REFUSED' : `V ${m.vertices.length}, hull ${m.hull}, T ${m.triangles.length / 3}, non-Delaunay ${m.report.nonDelaunayEdges}`}`).join('; ')}; planted kite (0,0) (8,0) (9,4) (0,2): diagonal 1-3 -> ${goodDiagonal}, diagonal 0-2 -> ${badDiagonal}`,
    'the circle through (0,0) (8,0) (0,2) has centre (4, 1) and radius² 17, and (9, 4) is 34 from it — outside; the circle through (0,0) (8,0) (9,4) has centre (4, 3.125), radius² 25.77, and (0, 2) is 17.27 from it — inside, so only the second diagonal is a violation',
  );

  // CT20 — determinism: two runs, the same bytes.
  const twice = [REGION, CONCAVE].map((c) => [JSON.stringify(contourOf(c)), JSON.stringify(contourOf(c))] as const);
  const nudged = JSON.stringify(contourOf(REGION, { ...REGION.params, spacing: 12.5 }));
  say(
    'CT20_TWO_RUNS_ON_THE_SAME_INPUT_WRITE_THE_SAME_BYTES',
    twice.every(([a, b]) => a === b) && nudged !== twice[0][0],
    `region: ${twice[0][0].length} bytes, ${twice[0][0] === twice[0][1] ? 'identical' : 'DIFFERENT'}; concave: ${twice[1][0].length} bytes, ${twice[1][0] === twice[1][1] ? 'identical' : 'DIFFERENT'}; planted spacing 12.5: ${nudged === twice[0][0] ? 'the SAME bytes' : 'different bytes'}`,
    'a weight is written against a vertex index, so the indices must not move between runs: every topological decision is an exact predicate on grid integers, and every tie has a stated rule',
  );

  // CT21, CT22 — a region whose support reaches no outline edge renumbers no hull vertex, and leaves the far background as it was.
  const plain = built(contourOf(REGION, { ...REGION.params, regions: [] }));
  const refined = built(contourOf(REGION));
  const wider = built(contourOf(REGION, { ...REGION.params, margin: 2 }));
  say(
    'CT21_ADDING_A_REGION_WHOSE_SUPPORT_REACHES_NO_OUTLINE_EDGE_RENUMBERS_NO_HULL_VERTEX',
    plain !== null && refined !== null && wider !== null && plain.hull === refined.hull && sameVertices(refined.vertices.slice(0, refined.hull), plain.vertices.slice(0, plain.hull)) && !sameVertices(wider.vertices.slice(0, wider.hull), plain.vertices.slice(0, plain.hull)),
    plain === null || refined === null || wider === null
      ? 'a case was refused'
      : `without the region: hull ${vertexText(plain.vertices.slice(0, plain.hull))}; with it: ${vertexText(refined.vertices.slice(0, refined.hull))}; planted margin 2: ${vertexText(wider.vertices.slice(0, wider.hull))}`,
    'the outline\'s shape is computed from the mask and the outline parameters alone and the hull is listed first; since issue #110 a region adds outline points only where its support (r + band) reaches an outline edge — REGION\'s reaches 12 px from (40, 24), the outline lies 21 px away — so here the hull indices cannot move (where a support does reach the outline, CE13 states what holds instead)',
  );
  const bg = (m: ContourMesh): Array<readonly [number, number]> => {
    const out: Array<readonly [number, number]> = [];
    let at = m.hull;
    for (const s of m.report.interiorBySource) {
      if (s.source === 'background') out.push(...m.vertices.slice(at, at + s.vertices));
      at += s.vertices;
    }
    return out;
  };
  const regionPts = refined === null ? [] : refined.vertices.slice(refined.hull, refined.hull + (refined.report.interiorBySource[0]?.vertices ?? 0));
  const reach = regionPts.reduce((m, [x, y]) => Math.max(m, Math.hypot(x - 40, y - 24)), 0);
  const plainBg = plain === null ? [] : bg(plain);
  say(
    'CT22_A_REGION_ADDS_POINTS_WITHIN_ITS_BAND_AND_LEAVES_THE_FAR_BACKGROUND_AS_IT_WAS',
    plain !== null &&
      refined !== null &&
      plainBg.length === 12 &&
      sameVertices(bg(refined), REGION_FAR_BACKGROUND) &&
      regionPts.length > 0 &&
      reach <= 12 + 1 / 256 &&
      refined.report.interiorBySource.map((s) => s.source).join(',') === 'region "soft",background',
    refined === null || plain === null
      ? 'a case was refused'
      : `without: ${plainBg.length} background point(s); with: ${regionPts.length} region point(s), furthest ${Math.round(reach * 1e4) / 1e4} px from (40, 24), and background ${vertexText(bg(refined))}`,
    'refinement is local by construction: a region\'s points lie within r + band of it, a background point is dropped only within its own keep radius of a kept point, so every background point further than 18 px from the centre is the one the plain mesh had',
  );

  // CT1868 — the circle's grid is tested before snapping and emitted in row order.
  const circleGrid = (spacing: number) => interiorCandidates(2, 0, {
    ...BASE, spacing: 1, regions: [{ name: 'disc', shape: 'circle', cx: 0, cy: 0, r: 5, spacing, band: 0 }],
  }).slice(32); // Both spacings put ceil(2π × 5 / spacing) = 32 points on the circle first.
  const exactCircleGrid = circleGrid(1);
  const fractionalCircleGrid = circleGrid(1 + 1 / 4096);
  const circleRow = (grid: ReturnType<typeof circleGrid>) => grid.filter(p => p.y === 4 * GRID).map(p => p.x / GRID).join(',');
  const background = fractionalCircleGrid.slice(-3);
  say(
    'CT1868_GRID_TESTS_UNSNAPPED_CIRCLE_MEMBERSHIP_IN_ROW_ORDER',
    circleRow(exactCircleGrid) === '-3,-2,-1,0,1,2,3' &&
      circleRow(fractionalCircleGrid) === '-2,-1,0,1,2' &&
      background.every((p, i) => p.source === 'background' && p.x === i * GRID && p.y === 0 && p.radius === GRID / 2),
    `circle rows at y=4 after snapping: exact [${circleRow(exactCircleGrid)}], fractional [${circleRow(fractionalCircleGrid)}]; background ${JSON.stringify(background)}`,
    'the 3-4-5 tie is inside at spacing 1; at spacing 1 + 1/4096 it is outside even though both coordinates snap to the tie. The 2-by-0 background includes both ends.',
  );

  // CT23 — the keep rule's tie, by hand, in grid units.
  const G = 256;
  const boxX = [0, 20 * G, 20 * G, 0];
  const boxY = [0, 0, 10 * G, 10 * G];
  const keptTie = keepPoints(boxX, boxY, [
    { x: 3 * G, y: 5 * G, radius: 3 * G, source: 'a' },
    { x: 17 * G + 1, y: 5 * G, radius: 3 * G, source: 'b' },
    { x: 6 * G, y: 5 * G, radius: 3 * G, source: 'c' },
    { x: 9 * G - 1, y: 5 * G, radius: 3 * G, source: 'd' },
  ]);
  say(
    'CT23_THE_KEEP_RULE_KEEPS_A_POINT_EXACTLY_ONE_RADIUS_AWAY_AND_DROPS_ONE_UNIT_CLOSER',
    keptTie.map((c) => c.source).join(',') === 'a,c',
    `in a 20x10 px outline, radius 3 px: kept ${keptTie.map((c) => c.source).join(', ') || 'none'} of a (3, 5) — exactly 3 px from the edge x = 0; b (17 + 1/256, 5) — one grid unit under 3 px from x = 20; c (6, 5) — exactly 3 px from a; d (9 − 1/256, 5) — one grid unit under 3 px from c`,
    'KEEP_FRACTION is a de-duplication radius, applied with >= on exact integers: a tie keeps the point, one grid unit under it drops it',
  );

  // CT1849 — the rounded segment products tie on both sides of the exact keep radius.
  const length = 1_000_000;
  const hx = [0, 8 * length, 8 * length, 0];
  const hy = [0, 0, 8 * length, 8 * length];
  const rib: [number, number, number, number] = [3 * length, 2 * length, 4 * length, 2 * length + 1];
  const x = 3 * length - 1;
  const clearOfRib = { x, y: 4 * length, radius: 2 * length, source: 'clear' };
  const nearRib = { x, y: 4 * length + 1, radius: 2 * length + 1, source: 'near' };
  const keptClear = keepPoints(hx, hy, [clearOfRib], [rib]);
  const keptNear = keepPoints(hx, hy, [nearRib], [rib]);
  say(
    'CT1849_THE_KEEP_RULE_RESOLVES_ROUNDED_SEGMENT_TIES_EXACTLY',
    keptClear.length === 1 && keptClear[0] === clearOfRib && keptNear.length === 0,
    `slanted rib: clear kept ${keptClear.length}, near kept ${keptNear.length}`,
    'with rib direction (L, 1), each cross product is rL + 1, so cross² minus r²(L² + 1) is 2rL + 1 − r²: +1 at r = 2L and −2L at r = 2L + 1',
  );

  // CT24 — the in-circle predicate is exact where doubles are not.
  const m = 30001;
  const c1 = 4194303;
  const c2 = 4194301;
  const ring: [number, number, number, number, number, number, number, number] = [c1 + 16 * m, c2 + 63 * m, c1 - 33 * m, c2 + 56 * m, c1 - 63 * m, c2 - 16 * m, c1 + 52 * m, c2 - 39 * m];
  const exact = inCircle(...ring);
  const [ax, ay, bx, by, cx, cy, dx, dy] = ring;
  const [adx, ady, bdx, bdy, cdx, cdy] = [ax - dx, ay - dy, bx - dx, by - dy, cx - dx, cy - dy];
  const float = (adx * adx + ady * ady) * (bdx * cdy - cdx * bdy) + (bdx * bdx + bdy * bdy) * (cdx * ady - adx * cdy) + (cdx * cdx + cdy * cdy) * (adx * bdy - bdx * ady);
  say(
    'CT24_THE_IN_CIRCLE_TEST_IS_EXACT_ON_FOUR_COCIRCULAR_POINTS_WHERE_DOUBLES_ARE_NOT',
    exact === 0n && float !== 0 && Math.max(...ring) < 32768 * 256 && Math.min(...ring) > 0,
    `four points at (16, 63), (-33, 56), (-63, -16), (52, -39) x ${m} about (${c1}, ${c2}) grid units: BigInt ${exact}, the same formula in doubles ${float}`,
    '16² + 63² = 33² + 56² = 63² + 16² = 52² + 39² = 65², so the four are cocircular and the determinant is 0 by hand; a tie decided by rounding noise would flip an edge one run would not, and with it a vertex index',
  );

  // CT25 — parameters, every one refused together.
  const badParams = contourMesh('params', CONVEX.mask, {
    threshold: 255,
    tolerance: -1,
    margin: Number.NaN,
    spacing: 0.001,
    budget: 2,
    regions: [
      { name: 'r', shape: 'circle', cx: 4, cy: 4, r: 0, spacing: 2 ** 20, band: -1 },
      { name: 'r', shape: 'polygon', points: [[0, 0], [4, 4], [4, 0], [0, 4]], spacing: 2, band: 0 },
    ],
  });
  const wantParams = ['threshold', 'tolerance', 'margin', 'spacing', 'budget', 'regions[0].spacing', 'regions[0].band', 'regions[0].r', 'regions[1].name', 'regions[1].points'];
  const named = Array.isArray(badParams) ? badParams.filter((p) => p.code === 'CONTOUR_PARAMETER').map((p) => p.object.replace('contour mesh "params", ', '')) : [];
  say(
    'CT25_EVERY_BAD_PARAMETER_IS_REFUSED_IN_ONE_RUN_BY_NAME',
    wantParams.every((f) => named.includes(f)) && named.length === wantParams.length && convex !== null,
    `${named.length} refused: ${Array.isArray(badParams) ? badParams.map((p) => `${p.object.replace('contour mesh "params", ', '')} — ${p.detail}`).join('; ') : 'BUILT'}`,
    'never invent a value: a threshold of 255 leaves nothing above it, a spacing whose keep radius snaps to 0 grid units keeps nothing apart, one of 2^20 px has a keep radius whose square is not exact in a double, a bow-tie is no region — each is named, all at once',
  );

  const malformed: Array<[string, unknown, unknown]> = [
    ['threshold', Object.create(BASE), CONVEX.mask],
    ['regions', { ...BASE, regions: undefined }, CONVEX.mask],
    ['regions[0]', { ...BASE, regions: Array(1) }, CONVEX.mask],
    ['regions[0]', { ...BASE, regions: [null] }, CONVEX.mask],
    ['regions[0].points[0]', { ...BASE, regions: [{ shape: 'polygon', points: Array(3) }] }, CONVEX.mask],
    ['ribs[0]', { ...BASE, ribs: Array(1) }, CONVEX.mask],
    ['ribs[0].points[0]', { ...BASE, ribs: [{ points: [Array(2), [1, 1]] }] }, CONVEX.mask],
    ['mask.alpha', BASE, { ...CONVEX.mask, alpha: null }],
  ];
  say(
    'CT1825_CONTOUR_REQUIRES_OWN_FIELDS_AND_DENSE_GEOMETRY',
    convex !== null && malformed.every(([field, params, mask]) => {
      const result = contourMesh('shape', mask as typeof CONVEX.mask, params as ContourParams);
      return Array.isArray(result) && result.some(p => p.code === 'CONTOUR_PARAMETER' && p.object === `contour mesh "shape", ${field}`);
    }),
    `checked ${malformed.length} malformed inputs beside the convex mesh`,
    'array iteration skips holes that indexed geometry reads would consume',
  );

  // CT26 — a part with no transparent pixel is outlined by its window.
  const full = built(contourOf(FULL));
  say(
    'CT26_A_FULLY_OPAQUE_PART_IS_OUTLINED_BY_ITS_WINDOW_CLAMPED',
    full !== null && sameVertices(full.vertices, [[0, 0], [10, 0], [10, 8], [0, 8]]) && full.triangles.length === 6 && full.report.overshoot === 0,
    full === null ? `refused: ${contourCodes(contourOf(FULL))}` : `vertices ${vertexText(full.vertices)}, ${full.triangles.length / 3} triangles, overshoot ${full.report.overshoot}`,
    'the silhouette grows only into pixels of the part window, so an all-art part has nothing to grow into and its outline is the window itself (a uv outside 0..1 is a different failure, and there is no art out there)',
  );

  // CT27, CT28 — rig-c's real gate takes every mesh above, and refuses the same mesh listed out of order.
  const dir = temp('contour');
  try {
    // FULL is left out: its PNG has no transparent texel, which rig-play's A19 refuses for the image whatever draws it.
    const meshes = all.filter((p): p is readonly [ContourCase, ContourMesh] => p[1] !== null && p[0] !== FULL);
    const rigc = suiteRigc();
    const gate = (sub: string, list: ReadonlyArray<readonly [ContourCase, ContourMesh]>): { status: number; lines: string[]; out: string } => {
      const d = join(dir, sub);
      writeContourRig(d, list);
      const r = spawnSync(rigc, ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
      return { status: r.status ?? 1, lines: out.split('\n'), out };
    };
    const green = gate('green', meshes);
    const summary = green.lines.filter((l) => l.includes(' assertions: ')).map((l) => l.trim());
    say(
      'CT27_RIG_CS_GATE_BUILDS_EVERY_CONTOUR_MESH_GREEN',
      meshes.length === BUILDING.length - 1 && gateGreen(green.status, green.lines) && existsSync(join(dir, 'green', 'build', 'skeleton.json')),
      `${meshes.length} mesh(es) (${meshes.map(([c, mm]) => `${c.name} V ${mm.vertices.length} hull ${mm.hull}`).join(', ')}) as authored meshes on one bone, weight 1: rigc build ${packedBuildArgs(DEFAULT_PACK_MODE).join(' ')} exit ${green.status}; ${summary.join(' | ') || green.out.split('\n').filter((l) => /FAIL|error/.test(l)).slice(0, 3).join(' | ')}`,
      'the hull-first walk order and the 2V - hull - 2 count are rig-c\'s rules; they are passed on the gate itself, not on a copy of them',
    );
    const planted = meshes.map(([c, mm]) => (c.name === 'concave' ? ([c, swapHullPair(mm)] as const) : ([c, mm] as const)));
    const red = gate('red', planted);
    const refusal = red.lines.find((l) => l.includes('hull vertices must trace the outline in order')) ?? null;
    say(
      'CT28_THE_SAME_GATE_REFUSES_THE_CONCAVE_MESH_WITH_TWO_HULL_VERTICES_SWAPPED',
      red.status !== 0 && refusal !== null && refusal.includes('concave') && !existsSync(join(dir, 'red', 'build', 'skeleton.json')),
      `exit ${red.status}: ${refusal?.trim().slice(0, 300) ?? red.out.split('\n').filter((l) => /FAIL|error/.test(l)).slice(0, 2).join(' | ')}`,
      'the positive control above is only evidence if the gate reads the order: the same triangles over the same points, listed 0, 2, 1, 3, …, must be refused',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // CT29 — a polygon region: its edges, its interior, by hand.
  const square = built(contourOf(REGION, { ...REGION.params, regions: [{ name: 'box', shape: 'polygon', points: [[32, 16], [48, 16], [48, 32], [32, 32]], spacing: 4, band: 0 }] }));
  const boxPts = square === null ? [] : square.vertices.slice(square.hull, square.hull + (square.report.interiorBySource[0]?.vertices ?? 0));
  const lattice5: Array<[number, number]> = [];
  for (let y = 16; y <= 32; y += 4) for (let x = 32; x <= 48; x += 4) lattice5.push([x, y]);
  const asSet = (vs: ReadonlyArray<readonly [number, number]>): string => vs.map(([x, y]) => `${x},${y}`).sort().join(' ');
  say(
    'CT29_A_POLYGON_REGION_PLACES_ITS_EDGE_AND_INTERIOR_POINTS_AT_ITS_OWN_SPACING',
    square !== null && boxPts.length === 25 && asSet(boxPts) === asSet(lattice5),
    square === null ? `refused: ${contourCodes(contourOf(REGION))}` : `${boxPts.length} region point(s): ${vertexText(boxPts)}`,
    'a 16 px square at spacing 4: four points per edge from each corner (16 on the edges) and the 3x3 grid inside — the 5x5 lattice (32..48, 16..32), every point 2 px (its keep radius) or more from every other',
  );

  // CT30 — a vertex off the grid is refused before any predicate runs on it.
  const offGrid = contourTopologyProblems('off grid', [...sq.slice(0, 4), [2, 2.001]], sqTri, 4);
  const onGrid = contourTopologyProblems('on grid', [...sq.slice(0, 4), [2, 2 + 1 / 256]], sqTri, 4);
  say(
    'CT30_A_VERTEX_OFF_THE_1_256_PX_GRID_IS_REFUSED_AND_ONE_ON_IT_IS_NOT',
    offGrid.length === 1 && offGrid[0].code === 'CONTOUR_GRID' && offGrid[0].detail.includes('vertex 4 is at (2, 2.001)') && onGrid.length === 0,
    `(2, 2.001): ${plantLine(offGrid)}; (2, 2 + 1/256): ${plantLine(onGrid)}`,
    'the predicates are exact for multiples of 1/256 px within the size bound and for nothing else, so a vertex elsewhere is named rather than measured inexactly',
  );

  // CT31 — a notch narrower than twice the margin grows shut: no fold, no hole, every pixel counted (fixtures NOTCH).
  // rigc's offset of the same outline (the v0.13.0 method, kept here as the planted negative) crosses itself.
  const notchHull: Array<[number, number]> = [[2, 1], [8, 1], [8, 2], [10, 2], [10, 1], [16, 1], [16, 2], [17, 2], [17, 24], [16, 24], [16, 25], [2, 25], [2, 24], [1, 24], [1, 2], [2, 2]];
  const shut = built(contourOf(NOTCH));
  const openAt0 = built(contourOf(NOTCH, { ...NOTCH.params, margin: 0 }));
  const noFold = [1, 1.5, 2, 3].map((mg) => [mg, contourOf(NOTCH, { ...NOTCH.params, margin: mg })] as const);
  const notchTrace = traceAlphaOutline(NOTCH.mask, 9).outline;
  const offsetFold = findSelfIntersection(offsetPolygon(simplifyClosedPolygon(notchTrace, 0.5), 1.5));
  say(
    'CT31_A_NOTCH_NARROWER_THAN_TWICE_THE_MARGIN_GROWS_SHUT_INSTEAD_OF_FOLDING',
    shut !== null &&
      sameVertices(shut.vertices.slice(0, shut.hull), notchHull) &&
      shut.report.grownPixels === 102 &&
      shut.report.grownHolePixels === 0 &&
      shut.report.meshArea === 276 + 102 &&
      openAt0 !== null &&
      sameVertices(openAt0.vertices.slice(0, openAt0.hull), [[2, 2], [8, 2], [8, 18], [10, 18], [10, 2], [16, 2], [16, 24], [2, 24]]) &&
      noFold.every(([, r]) => !has(r, 'CONTOUR_SELF_INTERSECTION')) &&
      offsetFold !== null,
    `margin 1: ${shut === null ? `refused: ${contourCodes(contourOf(NOTCH))}` : `hull ${vertexText(shut.vertices.slice(0, shut.hull))}, grown ${shut.report.grownPixels} px, grown hole ${shut.report.grownHolePixels} px, area ${shut.report.meshArea} px²`}; margin 0: ${openAt0 === null ? 'refused' : `hull ${vertexText(openAt0.vertices.slice(0, openAt0.hull))}`}; margins 1, 1.5, 2, 3: ${noFold.map(([mg, r]) => `${mg} ${Array.isArray(r) ? contourCodes(r) : 'built'}`).join(', ')}; planted, rigc's offsetPolygon of the same trace at 1.5: ${offsetFold === null ? 'simple' : `edge ${offsetFold[0]} meets edge ${offsetFold[1]}`}`,
    'issue #106: pushing the outline\'s edges out folds it over a notch narrower than twice the margin; growing the silhouette by pixels cannot fold — a notch pixel within the margin of art joins it, so the notch grows shut and is counted as grown',
  );

  // CT32–CT36 — stray islands, by declaration only (issue #84's amendment).
  const mainOnly = built(contourMesh('islands', blocks(40, 20, [[2, 2, 10, 10]]), BASE));
  const strayed = built(contourOf(ISLANDS, { ...ISLANDS.params, stray: 36 }));
  const under = contourOf(ISLANDS, { ...ISLANDS.params, stray: 35 });
  say(
    'CT32_A_DECLARED_STRAY_FIGURE_LEAVES_OUT_AN_ISLAND_AT_OR_UNDER_IT_AND_REFUSES_ONE_ABOVE',
    strayed !== null &&
      mainOnly !== null &&
      sameVertices(strayed.vertices.slice(0, strayed.hull), blockOutline(2, 2, 10, 10)) &&
      JSON.stringify([strayed.vertices, strayed.triangles, strayed.hull]) === JSON.stringify([mainOnly.vertices, mainOnly.triangles, mainOnly.hull]) &&
      strayed.report.strayIslands === 1 &&
      strayed.report.strayPixels === 36 &&
      strayed.report.artPixels === 100 &&
      strayed.report.coveredArtPixels === 100 &&
      has(under, 'CONTOUR_ONE_ISLAND', 'contour mesh "islands"', '100 px at (2, 2), 36 px at (20, 2)', 'With stray 35 px declared', 'hold more than 35 px — 36 px'),
    `stray 36: ${strayed === null ? `refused: ${contourCodes(contourOf(ISLANDS, { ...ISLANDS.params, stray: 36 }))}` : `hull ${vertexText(strayed.vertices.slice(0, strayed.hull))}, left out ${strayed.report.strayIslands} island(s) / ${strayed.report.strayPixels} px, art ${strayed.report.artPixels}, covered ${strayed.report.coveredArtPixels}; the same mesh as the 100 px block alone: ${mainOnly !== null && JSON.stringify(strayed.vertices) === JSON.stringify(mainOnly.vertices)}`}; stray 35: ${Array.isArray(under) ? under.map((p) => `${p.code}: ${p.detail}`).join('; ') : 'BUILT'}`,
    'the figure is "at or under": a 36 px island is left out at 36 and refused at 35; what is left out is taken out of the art before the trace, so the mesh is exactly the 10x10 block\'s, grown by 1 px, and the report says what went',
  );
  const absentDetail = Array.isArray(islands) ? islands[0].detail : '';
  const step1Words = 'its art (alpha above 8) is 2 separate 4-connected islands — 100 px at (2, 2), 36 px at (20, 2); one island is required, because rig-c takes one closed outline per mesh. Nothing was discarded; the lattice mode stays available for this part';
  const zeroSame = all.filter((p) => p[1] !== null).every(([c, m]) => {
    const z = contourOf(c, { ...c.params, stray: 0 });
    return !Array.isArray(z) && m !== null && JSON.stringify(z) === JSON.stringify(m) && m.report.strayIslands === 0 && m.report.strayPixels === 0;
  });
  say(
    'CT33_ABSENT_THE_STRAY_RULE_CHANGES_NOTHING_THE_STEP_1_MODULE_DID',
    absentDetail === step1Words && zeroSame && strayed !== null && mainOnly !== null && JSON.stringify(strayed.report) !== JSON.stringify(mainOnly.report),
    `absent: "${absentDetail}"; every built case with stray 0 gives the bytes it gives with none, and reports 0 islands and 0 px left out: ${zeroSame}; planted: the islands case at stray 36 does not report what the plain block reports (it says 36 px went): ${strayed !== null && mainOnly !== null && JSON.stringify(strayed.report) !== JSON.stringify(mainOnly.report)}`,
    'the amendment opens one door, and only with the figure written: the refusal step 1 printed is printed word for word, and a figure that leaves nothing out writes the mesh and report of no figure (the report gains two fields, 0 and 0)',
  );
  const tie = contourMesh('tie', blocks(30, 10, [[2, 2, 6, 6], [20, 2, 6, 6]]), { ...BASE, stray: 100 });
  const unique = built(contourMesh('tie', blocks(30, 10, [[2, 2, 6, 6], [20, 2, 6, 5]]), { ...BASE, stray: 100 }));
  say(
    'CT34_A_TIE_FOR_THE_LARGEST_ISLAND_LEAVES_NONE_OUT_AND_REFUSES',
    has(tie, 'CONTOUR_ONE_ISLAND', '36 px at (2, 2), 36 px at (20, 2)', '2 islands share the largest count, 36 px') && unique !== null && unique.report.strayPixels === 30 && unique.report.artPixels === 36,
    `two 6x6 islands at stray 100: ${Array.isArray(tie) ? tie.map((p) => p.detail).join('; ') : 'BUILT'}; one of them 6x5: ${unique === null ? 'refused' : `kept ${unique.report.artPixels} px, left out ${unique.report.strayPixels} px`}`,
    'keeping one of two equal pieces would be a choice the declaration does not make, so a tie for the largest is no largest; one pixel row less on one of them makes the other the largest, and the 30 px one goes',
  );
  const badStray = [contourMesh('neg', CONVEX.mask, { ...BASE, stray: -1 }), contourMesh('frac', CONVEX.mask, { ...BASE, stray: 2.5 })];
  const zeroStray = contourMesh('zero', CONVEX.mask, { ...BASE, stray: 0 });
  say(
    'CT35_A_STRAY_FIGURE_THAT_IS_NOT_A_WHOLE_PIXEL_COUNT_IS_REFUSED',
    badStray.every((r) => has(r, 'CONTOUR_PARAMETER', 'stray', 'a whole number of art pixels')) && built(zeroStray) !== null,
    `-1: ${contourCodes(badStray[0])}; 2.5: ${contourCodes(badStray[1])}; 0 on the convex block: ${contourCodes(zeroStray)}`,
    'never invent a value: a count of pixels is a whole number, and one that is not is refused rather than rounded',
  );
  const inHole = built(contourMesh('hole-stray', blocks(40, 40, [[4, 4, 32, 32], [14, 14, 12, 12, 0], [19, 19, 2, 2]]), { ...BASE, stray: 4 }));
  say(
    'CT36_A_STRAY_ISLAND_INSIDE_A_HOLE_IS_LEFT_OUT_AND_ITS_HOLE_FILLED_AS_EVERY_HOLE_IS',
    inHole !== null && inHole.report.strayIslands === 1 && inHole.report.strayPixels === 4 && inHole.report.filledHolePixels === 144 && inHole.report.artPixels === 880 && inHole.hull === 12,
    inHole === null ? 'refused' : `left out ${inHole.report.strayIslands} / ${inHole.report.strayPixels} px; filled ${inHole.report.filledHolePixels} px; art ${inHole.report.artPixels}; hull ${inHole.hull}`,
    'the 2x2 island in the 12x12 hole is not the largest and is under the figure, so it leaves the art; the hole is then the whole 144 px and is filled as every hole is — the island\'s pixels stay inside the mesh, drawn, and are counted as filled hole',
  );

  // CT37–CT41 — issue #188: ribs along a chain.
  const ribbed = (c: ContourCase, chain: ReadonlyArray<readonly [number, number]>, stations: number, over: Partial<ContourParams> = {}): ContourMesh | Problem[] =>
    contourMesh(c.name, c.mask, { ...c.params, ...over, ribs: [{ chain: 'strand', points: chain, stations }] });
  const edgeSet = (m: ContourMesh): Set<string> => {
    const e = new Set<string>();
    for (let t = 0; t < m.triangles.length; t += 3) for (let k = 0; k < 3; k++) e.add([m.triangles[t + k], m.triangles[t + ((k + 1) % 3)]].sort((a, b) => a - b).join(','));
    return e;
  };
  const ribRows = (m: ContourMesh): boolean => {
    const e = edgeSet(m);
    return (m.ribs ?? []).every((r) => r.vertices.every((v, i) => i === 0 || e.has([r.vertices[i - 1], v].sort((a, b) => a - b).join(','))));
  };
  const ribText = (m: ContourMesh): string => (m.ribs ?? []).map((r) => `${r.name}: ${vertexText(r.vertices.map((v) => m.vertices[v]))}`).join('; ');

  // CT37 — absent and empty are the mesh it always was, on every building case and the strand; declared is not.
  const absent37 = [...BUILDING, STRAND].every((c) => JSON.stringify(contourOf(c)) === JSON.stringify(contourOf(c, { ...c.params, ribs: [] })));
  const plain37 = built(contourOf(STRAND));
  const declared37 = built(ribbed(STRAND, STRAND_CHAIN, 0));
  say(
    'CT37_RIBS_ABSENT_OR_EMPTY_LEAVE_EVERY_MESH_BYTE_IDENTICAL_AND_DECLARED_ONES_CHANGE_IT',
    absent37 && plain37 !== null && !('ribs' in plain37) && !('ribs' in plain37.report) && declared37 !== null && JSON.stringify(declared37) !== JSON.stringify(plain37) && declared37.report.ribs?.length === 3,
    `ribs [] against no field, ${BUILDING.length + 1} cases: ${absent37 ? 'every one byte-identical' : 'DIFFERENT'}; no field: ${plain37 === null ? 'refused' : `${plain37.vertices.length} vertices, report keys ${'ribs' in plain37.report ? 'with' : 'without'} ribs`}; planted, the strand's chain at stations 0: ${declared37 === null ? 'refused' : `${declared37.vertices.length} vertices, ${declared37.report.ribs?.length} rib(s)`}`,
    'issue #188: absent means none, and none runs nothing — the outline, the candidates and the triangulation are the ones they were, and neither the mesh nor its report gains a key',
  );

  // CT38 — the strand: every rib, its ends and its middle, by hand (fixtures/contour.ts STRAND).
  const s38 = built(ribbed(STRAND, STRAND_CHAIN, 1));
  const z38 = built(ribbed(STRAND, STRAND_CHAIN, 0));
  const rows38 = [10, 20, 30, 40, 50, 56];
  const want38 = (m: ContourMesh, ys: number[]): boolean =>
    (m.ribs ?? []).length === ys.length &&
    (m.ribs ?? []).every((r, k) => r.name === `rib strand link ${Math.floor(k / (ys.length / 3))} station ${k % (ys.length / 3)}` && sameVertices(r.vertices.map((v) => m.vertices[v]), [[21, ys[k]], [15, ys[k]], [9, ys[k]]]) && r.vertices[0] < m.hull && r.vertices[2] < m.hull && r.vertices[1] >= m.hull);
  say(
    'CT38_A_STRAND_WITH_A_THREE_LINK_CHAIN_CARRIES_ITS_HAND_COUNTED_RIBS_EACH_A_ROW_OF_EDGES',
    s38 !== null &&
      z38 !== null &&
      want38(s38, rows38) &&
      want38(z38, [10, 30, 50]) &&
      s38.hull === 24 &&
      s38.vertices.length === 32 &&
      s38.triangles.length / 3 === 38 &&
      sameVertices(s38.vertices.slice(s38.hull + 6), [[16, 16], [16, 24]]) &&
      z38.hull === 18 &&
      z38.vertices.length === 25 &&
      sameVertices(z38.vertices.slice(z38.hull + 3), [[16, 16], [16, 24], [16, 40], [16, 56]]) &&
      JSON.stringify(s38.report.interiorBySource) === JSON.stringify([{ source: 'background', vertices: 2 }, { source: 'ribs', vertices: 6 }]) &&
      s38.report.nonDelaunayEdges === 0 &&
      ribRows(s38) &&
      ribRows(z38),
    s38 === null || z38 === null
      ? `refused: ${contourCodes(ribbed(STRAND, STRAND_CHAIN, 1))}; ${contourCodes(ribbed(STRAND, STRAND_CHAIN, 0))}`
      : `stations 1: ${ribText(s38)}; hull ${s38.hull}, ${s38.vertices.length} vertices, ${s38.triangles.length / 3} triangles, background ${vertexText(s38.vertices.slice(s38.hull + 6))}, every rib a row of edges ${ribRows(s38)}; stations 0: ${z38.ribs?.length} ribs, hull ${z38.hull}, ${z38.vertices.length} vertices, background ${vertexText(z38.vertices.slice(z38.hull + 3))}`,
    'issue #188: a rib at each link origin and at each station, across the chain to the outline on both sides and cut at the background spacing; its ends join the hull, its middle is an interior vertex, and every consecutive pair is an edge — the row a strand folds along',
  );

  // CT39 — a rib that leaves the art (a joint off the part, a station past its end) and two ribs that meet are refused by name.
  const off39 = contourMesh('strand', STRAND.mask, { ...STRAND.params, ribs: [{ chain: 'off', points: [[25, 10], [25, 30]], stations: 0 }] });
  const past39 = contourMesh('strand', STRAND.mask, { ...STRAND.params, ribs: [{ chain: 'long', points: [[15, 10], [15, 40], [15, 90]], stations: 1 }] });
  const bend39 = contourMesh('bend', blocks(40, 40, [[4, 4, 32, 32]]), { ...BASE, ribs: [{ chain: 'bend', points: [[10, 20], [20, 20], [20, 30]], stations: 0 }] });
  say(
    'CT39_A_RIB_OFF_THE_ART_OR_TWO_RIBS_THAT_MEET_ARE_REFUSED_BY_NAME',
    has(off39, 'CONTOUR_RIB_ART', 'rib off link 0 station 0', "the chain's root is at (25, 10)", 'alpha 0', 'not art (alpha above 8)') &&
      has(past39, 'CONTOUR_RIB_ART', 'rib long link 1 station 1', 'station 1 of the link is at (15, 65)') &&
      Array.isArray(past39) &&
      past39.length === 1 &&
      has(bend39, 'CONTOUR_RIB_CROSSING', 'rib bend link 0 station 0', 'from (10, 3) to (10, 37) meets rib bend link 1 station 0') &&
      s38 !== null,
    `a chain beside the strand: ${Array.isArray(off39) ? off39.map(problemLine).join('; ') : 'BUILT'}; a link past the strand's end: ${Array.isArray(past39) ? past39.map(problemLine).join('; ') : 'BUILT'}; a right-angle bend in a block: ${Array.isArray(bend39) ? bend39.map(problemLine).join('; ') : 'BUILT'}; the strand itself (CT38): ${s38 === null ? 'refused' : 'built'}`,
    "issue #188: a rib is the part's cross-section through its chain, so a point off the art has none to give, and nothing is placed in its stead; the bend's root rib (the column x 10) and its joint rib (the bisector's normal, the diagonal through (20, 20)) meet at (10, 30), inside the block — two rows through one point",
  );

  // CT40 — a link shorter than the outline tolerance, a joint that folds straight back, and a fractional station count.
  const short40 = contourMesh('strand', STRAND.mask, { ...STRAND.params, tolerance: 2, ribs: [{ chain: 'stub', points: [[15, 10], [15, 11], [15, 40]], stations: 0 }] });
  const fold40 = contourMesh('strand', STRAND.mask, { ...STRAND.params, ribs: [{ chain: 'fold', points: [[15, 20], [15, 40], [15, 30]], stations: 0 }] });
  const frac40 = ribbed(STRAND, STRAND_CHAIN, 1.5);
  const ok40 = built(contourMesh('strand', STRAND.mask, { ...STRAND.params, tolerance: 1, ribs: [{ chain: 'stub', points: [[15, 10], [15, 11], [15, 40]], stations: 0 }] }));
  say(
    'CT40_A_LINK_SHORTER_THAN_THE_TOLERANCE_A_FOLD_BACK_AND_A_FRACTIONAL_STATION_COUNT_ARE_REFUSED_BY_NAME',
    has(short40, 'CONTOUR_RIB_LINK', 'chain "stub" link 0', 'runs 1 px', 'outline tolerance 2 px') &&
      has(fold40, 'CONTOUR_RIB_LINK', 'chain "fold" link 1', 'turns straight back') &&
      has(frac40, 'CONTOUR_PARAMETER', 'ribs[0].stations', 'is 1.5') &&
      ok40 !== null &&
      ok40.ribs?.length === 2,
    `link 0 of 1 px at tolerance 2: ${contourCodes(short40)} (${Array.isArray(short40) ? short40[0].detail : ''}); a chain that turns back at its joint: ${contourCodes(fold40)}; stations 1.5: ${contourCodes(frac40)}; the 1 px link at tolerance 1: ${ok40 === null ? 'refused' : `${ok40.ribs?.length} ribs`}`,
    "issue #188: two rows closer than the outline's own simplification error are not two cross-sections the outline can hold, a joint whose links point opposite ways has no across, and a station count is a count — none is mended",
  );

  // CT41 — a rib edge a Delaunay triangulation would flip away is kept: it is locked, and the report does not count it.
  const n41 = built(contourMesh(NOTCHED.name, NOTCHED.mask, { ...NOTCHED.params, ribs: [{ chain: 'strand', points: [[30, 20], [30, 50]], stations: 0 }] }));
  const rib41 = n41?.ribs?.[0];
  say(
    'CT41_A_RIB_EDGE_THAT_IS_NOT_DELAUNAY_IS_KEPT_AS_AN_EDGE_AND_NOT_COUNTED_AGAINST_THE_TRIANGULATION',
    n41 !== null &&
      rib41 !== undefined &&
      rib41.vertices.length === 3 &&
      sameVertices(rib41.vertices.map((v) => n41.vertices[v]), [[51, 20], [30, 20], [9, 20]]) &&
      ribRows(n41) &&
      delaunayViolations(n41.vertices, n41.triangles) === 1 &&
      delaunayViolations(n41.vertices, n41.triangles, [[rib41.vertices[1], rib41.vertices[2]]]) === 0 &&
      n41.report.nonDelaunayEdges === 0 &&
      n41.hull === 18 &&
      n41.vertices.length === 19,
    n41 === null
      ? `refused: ${contourCodes(contourMesh(NOTCHED.name, NOTCHED.mask, { ...NOTCHED.params, ribs: [{ chain: 'strand', points: [[30, 20], [30, 50]], stations: 0 }] }))}`
      : `${ribText(n41)}; a row of edges ${ribRows(n41)}; non-Delaunay edges read with nothing locked ${delaunayViolations(n41.vertices, n41.triangles)}, with the rib's left edge locked ${delaunayViolations(n41.vertices, n41.triangles, rib41 === undefined ? [] : [[rib41.vertices[1], rib41.vertices[2]]])}; report ${n41.report.nonDelaunayEdges}; hull ${n41.hull}, ${n41.vertices.length} vertices`,
    "issue #188: the circle through the rib's left edge and the corner (19, 17) holds the apex (10, 54) on its other side (fixtures/contour.ts NOTCHED, by hand), so a free triangulation flips that edge away and the strand has no row there; the edge is recovered by flipping the edges across it and then locked, as an outline edge is, and the Delaunay count is read with it excused, exactly as the outline's edges are",
  );

  // CT101 — issue #265: maxEdge cuts every simplified edge longer than it into equal pieces; CONVEX by hand.
  const capped = built(contourOf(CONVEX, { ...CONVEX.params, maxEdge: 8 }));
  const cappedHull: Array<[number, number]> = [[4, 3], [12, 3], [20, 3], [28, 3], [28, 4], [29, 4], [29, 12], [29, 20], [28, 20], [28, 21], [20, 21], [12, 21], [4, 21], [4, 20], [3, 20], [3, 12], [3, 4], [4, 4]];
  say(
    'CT101_MAXEDGE_CUTS_EVERY_LONGER_OUTLINE_EDGE_INTO_EQUAL_PIECES_AND_LEAVES_THE_INTERIOR_AS_IT_WAS',
    capped !== null &&
      capped.hull === 18 &&
      sameVertices(capped.vertices, [...cappedHull, ...convexInside]) &&
      capped.triangles.length / 3 === 2 * 24 - 18 - 2 &&
      capped.report.outlineCut === 6 &&
      capped.report.coveredArtPixels === 24 * 16 &&
      capped.report.meshArea === 24 * 16 + 2 * 24 + 2 * 16,
    capped === null ? `refused: ${contourCodes(contourOf(CONVEX, { ...CONVEX.params, maxEdge: 8 }))}` : `vertices ${vertexText(capped.vertices)} (hull ${capped.hull}); ${capped.triangles.length / 3} triangles; outlineCut ${String(capped.report.outlineCut)}`,
    "issue #265 (G′), diagnosis 1: CONVEX's outline (CT01) has two 24-px edges and two 16-px edges; at maxEdge 8 each 24 is cut in ceil(24/8) = 3 (two points each, at 12 and 20) and each 16 in 2 (one point, at 12): 6 points, hull 18; the six interior points are the same (each is held to the edges' distance, which a cut does not move), so V = 24 and T = 2V - hull - 2 = 28; the enclosed area is CT01's",
  );

  // CT102 — the cut on a shape with slanted edges: no edge over maxEdge, every traced vertex kept in order, the interior unmoved.
  const bottleAt = { ...BOTTLE.params, tolerance: 1, margin: 1 };
  const bottle0 = built(contourOf(BOTTLE, bottleAt));
  const bottle3 = built(contourOf(BOTTLE, { ...bottleAt, maxEdge: 3 }));
  const hullOf = (m: ContourMesh): Array<[number, number]> => m.vertices.slice(0, m.hull);
  const subsequence = (small: ReadonlyArray<readonly [number, number]>, big: ReadonlyArray<readonly [number, number]>): boolean => {
    let k = 0;
    for (const v of big) if (k < small.length && v[0] === small[k][0] && v[1] === small[k][1]) k++;
    return k === small.length && big[0][0] === small[0][0] && big[0][1] === small[0][1];
  };
  const longest = (m: ContourMesh): number => Math.max(...hullOf(m).map((a, i) => { const b = m.vertices[(i + 1) % m.hull]; return Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2); }));
  const slanted = bottle0 === null ? 0 : hullOf(bottle0).filter((a, i) => { const b = bottle0.vertices[(i + 1) % bottle0.hull]; return a[0] !== b[0] && a[1] !== b[1]; }).length;
  say(
    'CT102_ON_SLANTED_EDGES_NO_CUT_EDGE_PASSES_MAXEDGE_AND_EVERY_TRACED_VERTEX_IS_KEPT_IN_ITS_PLACE',
    bottle0 !== null &&
      bottle3 !== null &&
      slanted > 0 &&
      longest(bottle3) <= 3 + Math.SQRT2 / GRID &&
      subsequence(hullOf(bottle0), hullOf(bottle3)) &&
      bottle3.report.outlineCut === bottle3.hull - bottle0.hull &&
      sameVertices(bottle3.vertices.slice(bottle3.hull), bottle0.vertices.slice(bottle0.hull)) &&
      bottle3.vertices.every(([x, y]) => Number.isInteger(x * GRID) && Number.isInteger(y * GRID)),
    bottle0 === null || bottle3 === null ? `refused: ${contourCodes(contourOf(BOTTLE, bottleAt))} / ${contourCodes(contourOf(BOTTLE, { ...bottleAt, maxEdge: 3 }))}` : `hull ${bottle0.hull} -> ${bottle3.hull} (${slanted} slanted edge(s) before), longest edge ${longest(bottle0)} -> ${longest(bottle3)}, interior ${bottle0.vertices.length - bottle0.hull} -> ${bottle3.vertices.length - bottle3.hull}`,
    'a cut point is snapped to the 1/256 px grid, so an edge between two snapped points can pass maxEdge by at most the diagonal of a grid unit; the cut adds points between the traced ones and moves none of them, and the interior is decided by the edges, which a cut does not move',
  );

  // CT103 — a maxEdge at or above every edge cuts nothing; undeclared, the report carries no outlineCut.
  const plain103 = built(contourOf(CONVEX));
  const uncut = built(contourOf(CONVEX, { ...CONVEX.params, maxEdge: 24 }));
  say(
    'CT103_A_MAXEDGE_NO_EDGE_PASSES_CUTS_NOTHING_AND_UNDECLARED_THE_REPORT_IS_THE_ONE_IT_WAS',
    plain103 !== null && uncut !== null && sameVertices(uncut.vertices, plain103.vertices) && uncut.triangles.join() === plain103.triangles.join() && uncut.report.outlineCut === 0 && !('outlineCut' in plain103.report),
    plain103 === null || uncut === null ? 'refused' : `vertices ${uncut.vertices.length} vs ${plain103.vertices.length}; outlineCut ${String(uncut.report.outlineCut)}; undeclared report keys end ${Object.keys(plain103.report).slice(-2).join(', ')}`,
    "CONVEX's longest edge is 24 px, so maxEdge 24 cuts none (ceil(24/24) = 1 piece); a mesh that does not declare it is byte for byte the mesh it was before the field existed",
  );

  // CT104 — a maxEdge whose pieces could snap together, or that is no length, is refused by name.
  const bad104 = [1 / GRID, 0, -3, Number.NaN].map((v) => ({ v, r: contourOf(CONVEX, { ...CONVEX.params, maxEdge: v }) }));
  say(
    'CT104_A_MAXEDGE_UNDER_TWO_GRID_UNITS_OR_NOT_A_LENGTH_IS_REFUSED_CONTOUR_PARAMETER_BY_NAME',
    bad104.every(({ r }) => Array.isArray(r) && r.length === 1 && r[0].code === 'CONTOUR_PARAMETER' && r[0].object === 'contour mesh "convex", maxEdge') && built(contourOf(CONVEX, { ...CONVEX.params, maxEdge: 4 })) !== null,
    bad104.map(({ v, r }) => `${v}: ${Array.isArray(r) ? r.map(problemLine).join('; ').slice(0, 160) : 'built'}`).join(' | '),
    `each edge is cut into pieces longer than half of maxEdge, and two cut points one grid unit (1/${GRID} px) apart or less could snap onto each other: so maxEdge must be at least 2/${GRID} px, and a number`,
  );

  // CT105 — issue #326: two islands joined by one bridge, every figure by hand (fixtures/contour.ts PAIR).
  const pair = built(contourOf(PAIR));
  const pairHull: Array<[number, number]> = [[3, 4], [13, 4], [25, 4], [33, 4], [33, 14], [25, 14], [13, 14], [3, 14]];
  const pairWithout = contourOf(PAIR, { ...PAIR.params, bridges: undefined });
  say(
    'CT105_TWO_ISLANDS_ARE_JOINED_BY_ONE_BRIDGE_BETWEEN_THEIR_NEAREST_OUTLINE_VERTICES_EVERY_FIGURE_BY_HAND',
    pair !== null &&
      pair.hull === 8 &&
      sameVertices(pair.vertices, pairHull) &&
      pair.triangles.length / 3 === 2 * 8 - 8 - 2 &&
      contourTopologyProblems('pair', pair.vertices, pair.triangles, pair.hull).length === 0 &&
      JSON.stringify(pair.report.bridges) === JSON.stringify({ islands: [100, 80], units: [[100], [80]], joins: [{ unit: 1, span: [12, 12], area: 120, pair: 1, vertices: [1, 6, 2, 5] }] }) &&
      pair.report.meshArea === 300 &&
      pair.report.coveredArtPixels === 180 &&
      pair.report.overshoot === 0 &&
      pair.report.nonDelaunayEdges === 0 &&
      has(pairWithout, 'CONTOUR_ONE_ISLAND'),
    pair === null
      ? `refused: ${contourCodes(contourOf(PAIR))}`
      : `vertices ${vertexText(pair.vertices)} (hull ${pair.hull}); ${pair.triangles.length / 3} triangles; bridges ${JSON.stringify(pair.report.bridges)}; area ${pair.report.meshArea} px², covered ${pair.report.coveredArtPixels}, overshoot ${pair.report.overshoot}; without bridges: ${contourCodes(pairWithout)}`,
    'by hand (fixtures/contour.ts PAIR): the nearest vertex pairs tie at 12 px and the joined outline\'s earlier position takes it; the outline walks the 100-px block to (13, 4), crosses to (25, 4), walks the 80-px block to (25, 14) and crosses back to (13, 14) — 8 vertices, two triangles per block and two for the 12x10 quad between them (120 px²); the blocks\' triangles hold the art, so the fit reads them alone',
  );

  // CT106 — islands closer than about twice the margin grow into one silhouette, in the trace; one pixel further, two and a bridge.
  const near106 = built(contourOf(NEAR));
  const far106 = built(contourOf(FAR));
  say(
    'CT106_ISLANDS_THE_MARGIN_GROWS_TOGETHER_ARE_TRACED_AS_ONE_SILHOUETTE_AND_A_PIXEL_FURTHER_APART_ARE_BRIDGED',
    near106 !== null &&
      far106 !== null &&
      JSON.stringify(near106.report.bridges) === JSON.stringify({ islands: [100, 80], units: [[100, 80]], joins: [] }) &&
      far106.report.bridges?.units.length === 2 &&
      far106.report.bridges.joins.length === 1 &&
      near106.report.coveredArtPixels === 180 &&
      far106.report.coveredArtPixels === 180 &&
      contourTopologyProblems('far', far106.vertices, far106.triangles, far106.hull).length === 0,
    `2 px apart: ${near106 === null ? contourCodes(contourOf(NEAR)) : JSON.stringify(near106.report.bridges)}; 3 px apart: ${far106 === null ? contourCodes(contourOf(FAR)) : JSON.stringify(far106.report.bridges)}`,
    'HQ\'s ruling on #326 Stage A, item 4: margin 1 grows each block a pixel sideways, so a 2-px gap fills from both sides and the two islands are one grown silhouette (no bridge, nothing painted); a 3-px gap keeps its middle column clear — two silhouettes, one bridge',
  );

  // CT107 — the refusals: a bridge that cannot be made, a value that is not true, ribs beside bridges.
  const cut0 = built(contourOf(NOTCH_CUT, { ...NOTCH_CUT.params, tolerance: 0 }));
  const cut3 = contourOf(NOTCH_CUT, { ...NOTCH_CUT.params, tolerance: 3 });
  const notTrue = contourOf(PAIR, { ...PAIR.params, bridges: false as unknown as true });
  const withRibs = contourOf(PAIR, { ...PAIR.params, ribs: [{ chain: 'c', points: [[8, 4], [8, 14]], stations: 0 }] });
  say(
    'CT107_A_JOIN_NO_BRIDGE_CAN_MAKE_A_BRIDGES_VALUE_THAT_IS_NOT_TRUE_AND_RIBS_BESIDE_BRIDGES_ARE_REFUSED_BY_NAME',
    cut0 !== null &&
      cut0.report.bridges?.joins.length === 1 &&
      has(cut3, 'CONTOUR_BRIDGE', 'contour mesh "notch-cut"', 'of the 16 pairs', '(4 vertices round 99 art px)', '(35 art px)') &&
      (cut3 as Problem[]).length === 1 &&
      has(notTrue, 'CONTOUR_PARAMETER', 'contour mesh "pair", bridges', 'is false; true is required') &&
      has(withRibs, 'CONTOUR_PARAMETER', 'contour mesh "pair", bridges', 'beside ribs on c'),
    `notch-cut at tolerance 0: ${cut0 === null ? contourCodes(contourOf(NOTCH_CUT, { ...NOTCH_CUT.params, tolerance: 0 })) : `${cut0.report.bridges?.joins.length} bridge(s)`}; at tolerance 3: ${Array.isArray(cut3) ? cut3.map(problemLine).join('; ') : 'built'} | false: ${Array.isArray(notTrue) ? notTrue.map(problemLine).join('; ') : 'built'} | ribs: ${Array.isArray(withRibs) ? withRibs.map(problemLine).join('; ') : 'built'}`,
    'by hand (fixtures/contour.ts NOTCH_CUT): at tolerance 3 the bar\'s outline drops its 3-px notch and runs through the block standing in it, so every bridge leaves an outline that crosses itself — the positive beside it is the same mask at tolerance 0; bridges has one value, and a rib is placed across one outline',
  );

  // CT108 — one island under bridges is the mesh it was without them; only the report gains the bridges row.
  const one = built(contourOf(CONVEX));
  const oneBridged = built(contourOf(CONVEX, { ...CONVEX.params, bridges: true }));
  const restOf = (m: ContourMesh): string => JSON.stringify({ ...m.report, bridges: undefined });
  say(
    'CT108_ONE_ISLAND_UNDER_BRIDGES_IS_BYTE_FOR_BYTE_THE_MESH_IT_WAS_AND_UNDECLARED_THE_REPORT_HAS_NO_BRIDGES',
    one !== null &&
      oneBridged !== null &&
      JSON.stringify(oneBridged.vertices) === JSON.stringify(one.vertices) &&
      oneBridged.triangles.join() === one.triangles.join() &&
      oneBridged.hull === one.hull &&
      restOf(oneBridged) === restOf(one) &&
      JSON.stringify(oneBridged.report.bridges) === JSON.stringify({ islands: [384], units: [[384]], joins: [] }) &&
      !('bridges' in one.report),
    one === null || oneBridged === null ? 'refused' : `vertices ${oneBridged.vertices.length} vs ${one.vertices.length}, triangles equal ${oneBridged.triangles.join() === one.triangles.join()}, report but bridges equal ${restOf(oneBridged) === restOf(one)}; bridges ${JSON.stringify(oneBridged.report.bridges)}; undeclared keys end ${Object.keys(one.report).slice(-2).join(', ')}`,
    'issue #326: on one island the bridged path traces the one grown silhouette and triangulates it exactly as the one-island rule does, so the mesh is the same bytes; a mesh that does not declare bridges is the mesh it was before the field existed',
  );

  // CT109 — HQ's ruling on #326, in order: dust first, then a faint island left out and named, then the rest bridged.
  const faint109 = built(contourOf(FAINT));
  const faintHull: Array<[number, number]> = [[3, 4], [13, 4], [25, 4], [33, 4], [33, 14], [25, 14], [13, 14], [3, 14]];
  say(
    'CT109_DUST_GOES_FIRST_THEN_A_FAINT_ISLAND_IS_LEFT_OUT_AND_NAMED_AND_A_VISIBLE_ONE_IS_BRIDGED_WHATEVER_ITS_BRIDGE_COSTS',
    faint109 !== null &&
      faint109.hull === 8 &&
      sameVertices(faint109.vertices, faintHull) &&
      faint109.triangles.length / 3 === 6 &&
      JSON.stringify(faint109.report.bridges) ===
        JSON.stringify({ islands: [100, 80], units: [[100], [80]], joins: [{ unit: 1, span: [12, 12], area: 120, pair: 1, vertices: [1, 6, 2, 5] }], faint: [{ art: 9, maxAlpha: 40, box: [3, 18, 3, 3] }] }) &&
      faint109.report.strayIslands === 1 &&
      faint109.report.strayPixels === 1 &&
      faint109.report.artPixels === 180 &&
      faint109.report.coveredArtPixels === 180 &&
      FAINT_ALPHA === 64,
    faint109 === null ? `refused: ${contourCodes(contourOf(FAINT))}` : `hull ${vertexText(faint109.vertices.slice(0, faint109.hull))}; ${faint109.triangles.length / 3} triangles; bridges ${JSON.stringify(faint109.report.bridges)}; stray ${faint109.report.strayIslands} island(s), ${faint109.report.strayPixels} px; art ${faint109.report.artPixels}, covered ${faint109.report.coveredArtPixels}`,
    `by hand (fixtures/contour.ts FAINT): the 1-px island at stray 1 is dust and goes first (counted as stray, not named faint); the 9-px island whose every pixel is alpha 40 is under ${FAINT_ALPHA}, left out and named with its size, its brightest alpha and its box; the 80-px block 12 px off is visible and bridged although its 120-px² bridge outweighs it — overdraw is reported, never a reason to drop art`,
  );

  // CT110 — the line's other side: an island whose brightest pixel is at 64 is visible, and is bridged.
  const line110 = built(contourOf(FAINT_AT_LINE));
  say(
    'CT110_AN_ISLAND_WITH_A_PIXEL_AT_ALPHA_64_IS_VISIBLE_AND_BRIDGED_AND_NOTHING_IS_NAMED_FAINT',
    line110 !== null &&
      JSON.stringify(line110.report.bridges?.units) === '[[100],[80],[9]]' &&
      line110.report.bridges?.joins.length === 2 &&
      line110.report.bridges.faint === undefined &&
      line110.report.coveredArtPixels === 189 &&
      line110.report.strayIslands === 1 &&
      contourTopologyProblems('faint-at-line', line110.vertices, line110.triangles, line110.hull).length === 0,
    line110 === null ? `refused: ${contourCodes(contourOf(FAINT_AT_LINE))}` : `bridges ${JSON.stringify(line110.report.bridges)}; covered ${line110.report.coveredArtPixels}; stray ${line110.report.strayIslands}`,
    `FAINT with the 3x3 island at alpha 64: "every pixel under ${FAINT_ALPHA}" no longer holds, so it is a third silhouette and is bridged; no faint key is written`,
  );

  // CT1867 — tied distances use unit and vertex order, including a rejected earlier pair.
  const bridgeOrder = (extraLeftGap: number): number[][] | undefined => {
    const mask = blocks(48, 30, [[20, 10, 10, 10], [6 - extraLeftGap, 10, 8, 10], [36, 10, 8, 10]]);
    const mesh = built(contourMesh('three-islands', mask, BRIDGE_BASE));
    return mesh?.report.bridges?.joins.map(({ unit, pair, span }) => [unit, pair, ...span]);
  };
  const tiedBridges = JSON.stringify(bridgeOrder(0));
  const widerLeftGap = JSON.stringify(bridgeOrder(1));
  say(
    'CT1867_BRIDGE_RANK_COUNTS_REJECTED_TIES_AND_DISTANCE_PRECEDES_UNIT_ORDER',
    tiedBridges === '[[1,2,6,6],[2,1,6,6]]' && widerLeftGap === '[[2,1,6,6],[1,2,7,7]]',
    `[unit, pair, ...span]: tied gaps ${tiedBridges}; wider left gap ${widerLeftGap}`,
    'The 100-px centre starts the ring; the left 80-px island comes first among equal areas in raster order. Both gaps are 6 px. Left top to top is collinear and counts as rank 1; left bottom to bottom joins at rank 2. Moving the left island 1 px farther puts the right join first.',
  );

  runContourGrowthControls(say, built, has, deps);
  runOutlineInRegionControls(say, built, deps);

  return bad();
}

/**
 * CE10–CE16 — the outline inside a region's support (issue #110): where an
 * outline edge passes through a region and its band, points are inserted on it
 * at the region's spacing, exactly on the edge, held to the keep rule's radius;
 * nothing moves where no support reaches the outline. Every expected point is
 * computed by hand on {@link STRIP}'s top edge, y = 3 from (4, 3) to (60, 3).
 */
function runOutlineInRegionControls(
  say: (name: string, ok: boolean, detail: string, origin: string) => void,
  built: (r: ContourMesh | Problem[]) => ContourMesh | null,
  { sameVertices, suiteRigc, temp, vertexText }: ContourSuiteDependencies,
): void {
  const plainHull = blockOutline(4, 4, 56, 40);
  const circle = (cx: number, cy: number, r: number, band: number, spacing: number): ContourRegion => ({ name: 'soft', shape: 'circle', cx, cy, r, band, spacing });
  const strip = (...regions: ContourRegion[]): ContourMesh | null => built(contourMesh('strip', STRIP.mask, { ...STRIP.params, regions }));
  const hullOf = (m: ContourMesh | null): Array<readonly [number, number]> => (m === null ? [] : m.vertices.slice(0, m.hull));
  const onTop = (xs: readonly number[]): Array<[number, number]> => [plainHull[0], ...xs.map((x) => [x, 3] as [number, number]), ...plainHull.slice(1)];
  const plain = strip();

  // CE10 — a circle across the top edge: the support (r + band = 8 about (32, 3)) holds x 24..40, 16 px at spacing 4 → 4 parts.
  const at4 = strip(circle(32, 3, 4, 4, 4));
  const at8 = strip(circle(32, 3, 4, 4, 8));
  say(
    'CE10_WHERE_A_CIRCLES_SUPPORT_CROSSES_AN_OUTLINE_EDGE_THE_EDGE_IS_CUT_AT_THE_REGIONS_SPACING',
    plain !== null && at4 !== null && at8 !== null && sameVertices(hullOf(plain), plainHull) && sameVertices(hullOf(at4), onTop([24, 28, 32, 36, 40])) && sameVertices(hullOf(at8), onTop([24, 32, 40])),
    `no region: hull ${vertexText(hullOf(plain))}; circle (32, 3) r 4 band 4, spacing 4: ${vertexText(hullOf(at4))}; planted spacing 8: ${vertexText(hullOf(at8))}`,
    'issue #110: on a real part one 35 px outline edge, one end at g = 1 and the other at g = 0, held the worst local pixel in every pose — so the outline inside a region\'s support is sampled as the region\'s own boundary is: the interval inside the support cut into ceil(length / spacing) equal parts, every cut strictly between the edge\'s ends inserted (16 / 4 = 4 parts: 24, 28, 32, 36, 40; at spacing 8, 2 parts: 24, 32, 40)',
  );

  // CE11 — the keep radius (half the spacing, 2 px) from an edge's end: met exactly is kept, under it is dropped.
  const tie = strip(circle(14, 3, 4, 4, 4));
  const under = strip(circle(13, 3, 4, 4, 4));
  say(
    'CE11_AN_INSERTED_POINT_KEEPS_THE_KEEP_RADIUS_FROM_THE_EDGES_ENDS_AND_A_TIE_IS_KEPT',
    tie !== null && under !== null && sameVertices(hullOf(tie), onTop([6, 10, 14, 18, 22])) && sameVertices(hullOf(under), onTop([9, 13, 17, 21])),
    `circle (14, 3): ${vertexText(hullOf(tie))}; planted circle (13, 3): ${vertexText(hullOf(under))}`,
    'the keep rule\'s own radius, 0.5 x spacing, and its own tie (>= is kept): about (14, 3) the cuts are 6, 10, 14, 18, 22 and (6, 3) is exactly 2 px from the end (4, 3); about (13, 3) they are 5 … 21 and (5, 3) is 1 px from it, so it is dropped and nothing else moves',
  );

  // CE12 — a polygon's support: the polygon itself at band 0, its offset ring at band 2.
  const square: Array<[number, number]> = [[20, 0], [30, 0], [30, 8], [20, 8]];
  const poly = (band: number, pts = square): ContourRegion => ({ name: 'soft', shape: 'polygon', points: pts, band, spacing: 5 });
  const p0 = strip(poly(0));
  const p2 = strip(poly(2));
  const below = strip(poly(0, [[20, 10], [30, 10], [30, 18], [20, 18]]));
  // Band 2: rigc's mitred offset of the square is x 18..32 on y = 3; 14 px at spacing 5 → 3 parts, each cut at the grid point on the edge nearest it.
  const third = (x: number): number => 4 + Math.round((x - 4) * 256) / 256;
  say(
    'CE12_A_POLYGONS_SUPPORT_IS_THE_POLYGON_OR_ITS_BAND_RING_AND_ONE_THAT_MISSES_THE_OUTLINE_INSERTS_NOTHING',
    p0 !== null && p2 !== null && below !== null &&
      sameVertices(hullOf(p0), onTop([20, 25, 30])) &&
      sameVertices(hullOf(p2), onTop([18, third(18 + 14 / 3), third(18 + 28 / 3), 32])) &&
      third(18 + 14 / 3) === 4 + 4779 / 256 &&
      sameVertices(hullOf(below), plainHull),
    `square x 20..30, y 0..8, band 0: ${vertexText(hullOf(p0))}; band 2: ${vertexText(hullOf(p2))}; planted, the square at y 10..18: ${vertexText(hullOf(below))}`,
    'the support is the set interiorCandidates fills: the polygon (band 0) or the inside of rigc\'s offsetPolygon ring (band 2: x 18..32 on the edge); 18 + 14/3 = 22.666… lies 4779.67 grid units from (4, 3), so the point is the grid point 4779 units along, 22.66796875',
  );

  // CE13 — the outline only gains vertices: the plain hull is in it, in order from index 0, and it encloses the same set.
  const subsequence = (big: ReadonlyArray<readonly [number, number]>, small: ReadonlyArray<readonly [number, number]>): boolean => {
    let k = 0;
    for (const v of big) if (k < small.length && v[0] === small[k][0] && v[1] === small[k][1]) k++;
    return k === small.length && big.length > 0 && big[0][0] === small[0][0] && big[0][1] === small[0][1];
  };
  const wider = built(contourMesh('strip', STRIP.mask, { ...STRIP.params, margin: 2, regions: [circle(32, 3, 4, 4, 4)] }));
  say(
    'CE13_A_CROSSING_REGION_KEEPS_EVERY_HULL_VERTEX_IN_ORDER_FROM_INDEX_0_AND_THE_SAME_ENCLOSED_SET',
    plain !== null && at4 !== null && wider !== null &&
      subsequence(hullOf(at4), hullOf(plain)) &&
      at4.report.meshArea === plain.report.meshArea && at4.report.coveredArtPixels === plain.report.coveredArtPixels && at4.report.overshoot === plain.report.overshoot &&
      !subsequence(hullOf(wider), hullOf(plain)),
    plain === null || at4 === null || wider === null
      ? 'a case was refused'
      : `plain hull ${plain.hull} in the region's ${at4.hull} in order: ${subsequence(hullOf(at4), hullOf(plain))}; area ${plain.report.meshArea} / ${at4.report.meshArea} px², covered ${plain.report.coveredArtPixels} / ${at4.report.coveredArtPixels}, overshoot ${plain.report.overshoot} / ${at4.report.overshoot}; planted margin 2: in order ${subsequence(hullOf(wider), hullOf(plain))}`,
    'CT21 said adding a region renumbers no hull vertex; with the outline sampled inside a support that is true only where no support reaches it (CE14). What holds instead: every vertex of the plain outline is in the region\'s, in the same cyclic order and position, index 0 first, and a vertex moves only by the points inserted before it; the points lie on the edges, so the set the outline encloses — area, coverage, overshoot — is the plain one',
  );

  // CE14 — no region, or a support that reaches no outline edge: the same list.
  const ring = plainHull.map(([x, y]) => [x, y] as [number, number]);
  const none = outlineInRegions(ring, []);
  const inside = outlineInRegions(ring, [circle(40, 24, 8, 4, 3)]);
  const crossing = outlineInRegions(ring, [circle(32, 3, 4, 4, 4)]);
  say(
    'CE14_WITH_NO_REGION_OR_A_SUPPORT_THAT_REACHES_NO_OUTLINE_EDGE_THE_OUTLINE_IS_THE_SAME_LIST',
    sameVertices(none, ring) && sameVertices(inside, ring) && !sameVertices(crossing, ring),
    `no region: ${none.length} vertices, same ${sameVertices(none, ring)}; REGION's circle (40, 24) r 8 band 4 (support 12 px, the outline 21 px away): same ${sameVertices(inside, ring)}; planted circle (32, 3): ${crossing.length} vertices, same ${sameVertices(crossing, ring)}`,
    'a mesh with no region is the mesh it was before issue #110, byte for byte; and the index-stability CT21 holds is kept wherever no region\'s support reaches the outline',
  );

  // CE15 — on a diagonal edge, every inserted point is ON the edge exactly; the same cuts snapped coordinate by coordinate are not.
  const tri: Array<[number, number]> = [[0, 0], [30, 10], [0, 20]];
  const reg = circle(15, 5, 2, 2, 2);
  const cut = outlineInRegions(tri, [reg]);
  const ins = cut.filter((v) => !tri.some((w) => w[0] === v[0] && w[1] === v[1]));
  const on = (v: readonly [number, number]): boolean => {
    const [ax, ay, bx, by, px, py] = [0, 0, 30 * GRID, 10 * GRID, v[0] * GRID, v[1] * GRID];
    return (bx - ax) * (py - ay) - (by - ay) * (px - ax) === 0 && px > ax && px < bx;
  };
  // The definition on edge 0: G = gcd(7680, 2560) = 2560 grid steps of (3, 1) units; the support (radius 4 about (15, 5),
  // which is on the edge) is t in 0.5 ± 4 / √1000; its ends go to the nearest steps, the span is cut at spacing 2.
  const L = Math.sqrt(1000);
  const G = 2560;
  const j0 = Math.round((0.5 - 4 / L) * G);
  const j1 = Math.round((0.5 + 4 / L) * G);
  const k = Math.ceil(((j1 - j0) * L) / G / 2);
  const want = Array.from({ length: k + 1 }, (_, m) => j0 + Math.round((m * (j1 - j0)) / k)).map((j) => [(3 * j) / GRID, j / GRID] as [number, number]);
  const naive = Array.from({ length: k + 1 }, (_, m) => (0.5 - 4 / L + (m * (8 / L)) / k)).map((t) => [Math.round(30 * t * GRID) / GRID, Math.round(10 * t * GRID) / GRID] as [number, number]);
  const offEdge = naive.filter((v) => !on(v)).length;
  say(
    'CE15_AN_INSERTED_POINT_LIES_ON_ITS_EDGE_EXACTLY_SO_THE_OUTLINE_IS_UNCHANGED',
    sameVertices(ins, want) && ins.every(on) && cut[0][0] === 0 && cut[0][1] === 0 && sameVertices(cut.filter((v) => tri.some((w) => w[0] === v[0] && w[1] === v[1])), tri) && offEdge > 0,
    `edge (0, 0) -> (30, 10): steps ${j0}..${j1} of ${G}, ${k} part(s); inserted ${vertexText(ins)} (the definition: ${vertexText(want)}), all on the edge: ${ins.every(on)}; planted, the same cuts snapped x and y apart: ${offEdge} of ${naive.length} off the edge`,
    'the grid points on an edge between grid points a and b are a + j (b - a) / G, G the gcd of the two grid differences (here 2560: steps of (3, 1) units), so a cut is placed at the nearest of them and the outline\'s shape, area and coverage cannot change; snapping x and y separately moves a point off the line',
  );

  // CE16 — rig-c's gate takes the strip with its inserted (straight) hull vertices, and refuses it with two hull vertices swapped.
  const dir = temp('contour-outline-regions');
  try {
    const rigc = suiteRigc();
    // The convex block rides along: rig-play's A27 refuses a lone region on a page not named for it.
    const convex = built(contourOf(CONVEX));
    const gate = (sub: string, m: ContourMesh): { status: number; lines: string[] } => {
      const d = join(dir, sub);
      writeContourRig(d, convex === null ? [[STRIP, m]] : [[STRIP, m], [CONVEX, convex]]);
      const r = spawnSync(rigc, ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 });
      return { status: r.status ?? 1, lines: `${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n') };
    };
    const green = at4 === null ? null : gate('green', at4);
    const red = at4 === null ? null : gate('red', swapHullPair(at4));
    say(
      'CE16_RIG_CS_GATE_BUILDS_AN_OUTLINE_WITH_INSERTED_STRAIGHT_VERTICES_AND_REFUSES_IT_REORDERED',
      green !== null && red !== null && gateGreen(green.status, green.lines) && red.status !== 0 && red.lines.some((l) => l.includes('hull vertices must trace the outline in order')),
      green === null || red === null
        ? 'the strip was refused'
        : `hull ${at4?.hull}, ${(at4?.triangles.length ?? 0) / 3} triangles: exit ${green.status}${green.status === 0 ? '' : ` (${green.lines.filter((l) => /FAIL|error/.test(l)).slice(0, 3).join(' | ')})`}; planted, hull vertices 1 and 2 swapped: exit ${red.status} (${red.lines.find((l) => l.includes('hull vertices must trace the outline in order'))?.trim().slice(0, 160) ?? 'no order refusal'})`,
      'an inserted vertex makes a straight angle on the hull; the hull-first order and 2V - hull - 2 are rig-c\'s rules, passed on its gate, and the planted swap shows the gate reads this mesh\'s order',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A 0/1 mask of `w` x `h` with the listed pixels set. */
function pixelMask(w: number, h: number, set: ReadonlyArray<readonly [number, number]>): Mask {
  const data = new Uint8Array(w * h);
  for (const [x, y] of set) data[y * w + x] = 1;
  return { width: w, height: h, data };
}

/** The pixels of a mask, row-major, as [x, y]. */
function maskPixels(m: Mask): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (m.data[y * m.width + x]) out.push([x, y]);
  return out;
}

/** rig-c's diagonal pinch, by its definition: a pixel corner with two set pixels on one diagonal and both others clear. Counted over corners inside the mask. */
function pinchCorners(m: Mask): number {
  const { width: w, height: h, data } = m;
  let n = 0;
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const [tl, tr, bl, br] = [data[y * w + x], data[y * w + x + 1], data[(y + 1) * w + x], data[(y + 1) * w + x + 1]];
      if ((tl && br && !tr && !bl) || (tr && bl && !tl && !br)) n++;
    }
  }
  return n;
}

const transposeMask = (m: Mask): Mask => {
  const data = new Uint8Array(m.width * m.height);
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) data[x * m.height + y] = m.data[y * m.width + x];
  return { width: m.height, height: m.width, data };
};

/**
 * CE01–CE11 — the silhouette growth that replaced rigc's offset (issue #106):
 * the growth's definition and its exactness, the margin below 1 px, the pinch
 * fill (by hand, its order-independence, its termination), the pixel counts
 * the report carries, the guard for a pinch in the filled silhouette itself,
 * and the overshoot the growth gives.
 */
function runContourGrowthControls(
  say: (name: string, ok: boolean, detail: string, origin: string) => void,
  built: (r: ContourMesh | Problem[]) => ContourMesh | null,
  has: (r: ContourMesh | Problem[], code: string, ...words: string[]) => boolean,
  { contourCloth, contourRigConfig, refusals, sameVertices, vertexText }: ContourSuiteDependencies,
): void {
  // CE01 — the disc at margins 1, √2, 1.5 and 2, and one pixel grown by each, by hand.
  const pairs = (vs: ReadonlyArray<readonly [number, number]>): string => vs.map(([x, y]) => `(${x},${y})`).join(' ');
  const discs: Array<[number, string]> = [
    [1, '(0,-1) (-1,0) (0,0) (1,0) (0,1)'],
    [Math.SQRT2, '(-1,-1) (0,-1) (1,-1) (-1,0) (0,0) (1,0) (-1,1) (0,1) (1,1)'],
    [1.5, '(-1,-1) (0,-1) (1,-1) (-1,0) (0,0) (1,0) (-1,1) (0,1) (1,1)'],
    [2, '(0,-2) (-1,-1) (0,-1) (1,-1) (-2,0) (-1,0) (0,0) (1,0) (2,0) (-1,1) (0,1) (1,1) (0,2)'],
  ];
  const dot = blocks(12, 12, [[5, 5, 1, 1]]);
  const dotAt = (mg: number): ContourMesh | null => built(contourMesh('dot', dot, { ...BASE, margin: mg }));
  const d1 = dotAt(1);
  const dRoot2 = dotAt(Math.SQRT2);
  const d2 = dotAt(2);
  const plus2: Array<[number, number]> = [[5, 3], [6, 3], [6, 4], [7, 4], [7, 5], [8, 5], [8, 6], [7, 6], [7, 7], [6, 7], [6, 8], [5, 8], [5, 7], [4, 7], [4, 6], [3, 6], [3, 5], [4, 5], [4, 4], [5, 4]];
  say(
    'CE01_THE_GROWTH_IS_THE_PIXELS_WHOSE_CENTRE_IS_WITHIN_THE_MARGIN_OF_AN_ART_CENTRE',
    discs.every(([mg, want]) => pairs(marginDisc(mg)) === want) &&
      d1 !== null && d1.report.grownPixels === 4 && sameVertices(d1.vertices.slice(0, d1.hull), blockOutline(5, 5, 1, 1)) &&
      dRoot2 !== null && dRoot2.report.grownPixels === 8 && sameVertices(dRoot2.vertices.slice(0, dRoot2.hull), [[4, 4], [7, 4], [7, 7], [4, 7]]) &&
      d2 !== null && d2.report.grownPixels === 12 && sameVertices(d2.vertices.slice(0, d2.hull), plus2),
    `discs: ${discs.map(([mg]) => `${mg}: ${pairs(marginDisc(mg))}`).join('; ')}; one pixel at (5, 5): margin 1 grew ${d1?.report.grownPixels} (hull ${d1 === null ? 'refused' : vertexText(d1.vertices.slice(0, d1.hull))}), √2 grew ${dRoot2?.report.grownPixels} (hull ${dRoot2 === null ? 'refused' : vertexText(dRoot2.vertices.slice(0, dRoot2.hull))}), 2 grew ${d2?.report.grownPixels} (hull ${d2 === null ? 'refused' : vertexText(d2.vertices.slice(0, d2.hull))})`,
    'the ruling on issue #106: a pixel joins when its centre lies within the margin of an art centre — the distance overshoot is measured in; dx² + dy² <= m²: at 1 the four neighbours (a plus, 12 corners), from √2 the 3x3 block (4 corners), at 2 that block and the four pixels two away (20 corners)',
  );

  // CE02 — exact at a margin whose square rounds: Math.sqrt(41) is below √41, and 41 = 4² + 5².
  const m41 = Math.sqrt(41);
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, m41);
  const raw = bits.getBigUint64(0);
  const above41 = (() => {
    bits.setBigUint64(0, raw + 1n);
    return bits.getFloat64(0);
  })();
  // The double's exact value from its bits: (2^52 + mantissa) · 2^(exponent − 1075); squared against 41 in BigInt.
  const mant = (raw & ((1n << 52n) - 1n)) | (1n << 52n);
  const shift = 1075n - ((raw >> 52n) & 0x7ffn);
  const belowByBits = mant * mant < 41n << (2n * shift);
  const has45 = (mg: number): boolean => marginDisc(mg).some(([x, y]) => x === 4 && y === 5);
  const g41 = growSilhouette(pixelMask(16, 16, [[8, 8]]), m41);
  const gAbove = growSilhouette(pixelMask(16, 16, [[8, 8]]), above41);
  say(
    'CE02_THE_MARGIN_IS_COMPARED_EXACTLY_NOT_BY_ITS_ROUNDED_SQUARE',
    belowByBits && m41 * m41 === 41 && !withinMarginSquared(41, m41) && withinMarginSquared(41, above41) && !has45(m41) && has45(above41) && gAbove.grownPixels - g41.grownPixels === 8,
    `Math.sqrt(41) = ${m41}: its square in doubles ${m41 * m41}, by its bits below 41: ${belowByBits}; exact rule at 41: ${withinMarginSquared(41, m41)}, at the next double up (${above41}): ${withinMarginSquared(41, above41)}; (4, 5) in the disc: ${has45(m41)} / ${has45(above41)}; one pixel grown: ${g41.grownPixels} / ${gAbove.grownPixels}`,
    'the squared distance is a whole number and the margin a double; comparing against margin * margin would let the rounding of that product decide a pixel — here it rounds to 41 and would take in the 8 pixels at (±4, ±5), (±5, ±4), which lie 4.4e-16 px outside the margin written',
  );

  // CE03 — a margin above 0 and below 1 is refused by name, by the module and by the config loader; 0 and 1 are not.
  const under = [0.5, 0.999].map((mg) => contourMesh('convex', CONVEX.mask, { ...BASE, margin: mg }));
  const edges = [0, 1].map((mg) => built(contourMesh('convex', CONVEX.mask, { ...BASE, margin: mg })));
  const loadMargin = (mg: number): PartsError | null => refusals(() => parseConfig(contourRigConfig((c) => (contourCloth(c).margin = mg))));
  const cfgHalf = loadMargin(0.5);
  const cfgZero = loadMargin(0);
  const cfgOne = loadMargin(1);
  say(
    'CE03_A_MARGIN_ABOVE_0_AND_BELOW_1_PX_IS_REFUSED_BY_NAME_AND_0_AND_1_ARE_NOT',
    under.every((r) => has(r, 'CONTOUR_PARAMETER', 'contour mesh "convex", margin', 'a margin under 1 px adds nothing')) &&
      edges.every((m) => m !== null) &&
      cfgHalf !== null &&
      cfgHalf.problems.length === 1 &&
      cfgHalf.problems[0].code === 'CONFIG_FIELD_TYPE' &&
      cfgHalf.problems[0].object === 'config.meshes.cloth.contour.margin' &&
      cfgZero === null &&
      cfgOne === null,
    `module: 0.5 -> ${contourCodes(under[0])}, 0.999 -> ${contourCodes(under[1])}, 0 -> ${edges[0] === null ? 'refused' : 'built'}, 1 -> ${edges[1] === null ? 'refused' : 'built'}; loader: 0.5 -> ${cfgHalf === null ? 'loads' : cfgHalf.problems.map((p) => `${p.code} ${p.object}: ${p.detail}`).join('; ')}; 0 -> ${cfgZero === null ? 'loads' : 'refused'}; 1 -> ${cfgOne === null ? 'loads' : 'refused'}`,
    'no pixel centre lies closer than 1 px to another, so a margin in (0, 1) grows nothing; a written value that means nothing is not run in silence (the ruling, item 5) — and 0 stays legal: the trace of the filled silhouette itself',
  );

  // CE04 — the pinch fill by hand: two pixels (2, 2) and (4, 4) grown by 1 meet at two corners.
  const pair = growSilhouette(pixelMask(8, 8, [[2, 2], [4, 4]]), 1);
  const pairWant: Array<[number, number]> = [[2, 1], [1, 2], [2, 2], [3, 2], [4, 2], [2, 3], [3, 3], [4, 3], [2, 4], [3, 4], [4, 4], [5, 4], [4, 5]];
  const unfilled = pixelMask(8, 8, [[2, 1], [1, 2], [2, 2], [3, 2], [2, 3], [4, 3], [3, 4], [4, 4], [5, 4], [4, 5]]);
  say(
    'CE04_THE_PINCH_FILL_ADDS_BOTH_CLEAR_PIXELS_OF_EVERY_PINCH_THE_GROWTH_MADE',
    pair.grownPixels === 8 && pair.pinchFilledPixels === 3 && pair.pinchFillPasses === 1 && sameVertices(maskPixels(pair.mask), pairWant) && pinchCorners(pair.mask) === 0 && pinchCorners(unfilled) === 2,
    `grown ${pair.grownPixels}, pinch-filled ${pair.pinchFilledPixels} in ${pair.pinchFillPasses} pass(es): ${vertexText(maskPixels(pair.mask))}; the grown set before the fill has ${pinchCorners(unfilled)} pinch corner(s), after it ${pinchCorners(pair.mask)}`,
    'each pixel\'s plus leaves (3, 2) and (4, 3) meeting at one corner and (2, 3) and (3, 4) at another; both clear pixels of each — (4, 2), (3, 3) and (3, 3), (2, 4) — are added, 3 pixels, and no pinch is left after one pass',
  );

  // CE05 — order-independence and termination, over every 4x4 mask grown by 1 in an 8x8 frame.
  let pinched = 0;
  let asymmetric = 0;
  let maxPasses = 0;
  let filledCases = 0;
  for (let bitsSet = 0; bitsSet < 1 << 16; bitsSet++) {
    const set: Array<[number, number]> = [];
    for (let k = 0; k < 16; k++) if (bitsSet & (1 << k)) set.push([2 + (k % 4), 2 + Math.floor(k / 4)]);
    const f = pixelMask(8, 8, set);
    const g = growSilhouette(f, 1);
    if (pinchCorners(g.mask) !== 0) pinched++;
    maxPasses = Math.max(maxPasses, g.pinchFillPasses);
    if (g.pinchFilledPixels > 0) filledCases++;
    const gt = growSilhouette(transposeMask(f), 1);
    if (gt.mask.data.some((v, i) => v !== transposeMask(g.mask).data[i])) asymmetric++;
  }
  // The planted mutant: a fill that takes the first pinch in raster order and fills it before looking again.
  const sequentialFill = (m: Mask): Mask => {
    const d = new Uint8Array(m.data);
    for (let y = 0; y + 1 < m.height; y++) {
      for (let x = 0; x + 1 < m.width; x++) {
        const [tl, tr, bl, br] = [y * m.width + x, y * m.width + x + 1, (y + 1) * m.width + x, (y + 1) * m.width + x + 1];
        if (d[tl] && d[br] && !d[tr] && !d[bl]) (d[tr] = 1), (d[bl] = 1);
        else if (d[tr] && d[bl] && !d[tl] && !d[br]) (d[tl] = 1), (d[br] = 1);
      }
    }
    return { width: m.width, height: m.height, data: d };
  };
  const seq = sequentialFill(unfilled);
  const seqSymmetric = seq.data.every((v, i) => v === transposeMask(seq).data[i]);
  say(
    'CE05_THE_PINCH_FILL_IS_ORDER_FREE_AND_ENDS_WITH_NO_PINCH_ON_EVERY_4X4_MASK',
    pinched === 0 && asymmetric === 0 && maxPasses <= 32 && filledCases > 0 && !seqSymmetric && JSON.stringify(growSilhouette(pixelMask(8, 8, [[2, 2], [4, 4]]), 1)) === JSON.stringify(pair),
    `65536 masks: ${pinched} left with a pinch, ${asymmetric} whose transpose grows to a different set than the transposed result, ${filledCases} needed the fill, at most ${maxPasses} pass(es) (bound 8 x 8 / 2 = 32); planted, a first-found sequential fill on CE04's set: ${vertexText(maskPixels(seq))} — ${seqSymmetric ? 'symmetric' : 'not symmetric about the diagonal its input is symmetric about'}`,
    'each pass adds every pinch\'s both clear pixels at once, so no scan order decides a pixel and a set symmetric about the diagonal stays so; a pass that finds a pinch adds 2 or more unset pixels, so passes are at most w·h/2; the loop stops only when a pass finds none',
  );

  // CE06 — the pixel counts the report carries, by hand on BOTTLE, and the pinch fill reported inside a part.
  const bottle = built(contourOf(BOTTLE));
  // CRACK: the CE04 pair at (8, 8) and (10, 10), joined round the outside by a 1 px path — the row y 8 (x 4..8), the
  // column x 4 (y 9..11), the row y 12 (x 4..10) and the column x 10 (y 10..11) — so it is one island whose inside
  // (x 5..9, y 9..11) opens to the outside through the diagonal gap at (9, 9): no hole of the art. Margin 1 grows
  // the inside's rim and leaves the CE04 pinches at the gap; their fill adds (10, 8), (9, 9), (8, 10) and closes it,
  // which encloses (6, 10) and (7, 10), 2 px from art on every side: pinch-filled 3, grown hole 2, overshoot 2.
  const crackSet: Array<[number, number]> = [];
  for (let x = 4; x <= 8; x++) crackSet.push([x, 8]);
  for (let y = 9; y <= 11; y++) crackSet.push([4, y]);
  for (let x = 4; x <= 10; x++) crackSet.push([x, 12]);
  for (let y = 10; y <= 11; y++) crackSet.push([10, y]);
  const crackMask = blocks(16, 16, crackSet.map(([x, y]) => [x, y, 1, 1] as const));
  const crack = built(contourMesh('crack', crackMask, BASE));
  say(
    'CE06_THE_REPORT_COUNTS_EACH_SILHOUETTE_PIXEL_ONCE_GROWN_PINCH_FILLED_OR_ENCLOSED',
    bottle !== null &&
      bottle.report.artPixels === 224 &&
      bottle.report.filledHolePixels === 0 &&
      bottle.report.grownPixels === 84 &&
      bottle.report.pinchFilledPixels === 0 &&
      bottle.report.grownHolePixels === 10 &&
      bottle.report.meshArea === 318 &&
      bottle.report.enclosedTransparentArea === 94 &&
      crack !== null &&
      crack.report.pinchFilledPixels === 3 &&
      crack.report.grownHolePixels === 2 &&
      crack.report.overshoot === 2,
    `bottle: ${bottle === null ? `refused: ${contourCodes(contourOf(BOTTLE))}` : `art ${bottle.report.artPixels}, filled hole ${bottle.report.filledHolePixels}, grown ${bottle.report.grownPixels}, pinch-filled ${bottle.report.pinchFilledPixels}, grown hole ${bottle.report.grownHolePixels}, area ${bottle.report.meshArea} px², enclosed ${bottle.report.enclosedTransparentArea} px²`}; crack: ${crack === null ? `refused: ${contourCodes(contourMesh('crack', crackMask, BASE))}` : `pinch-filled ${crack.report.pinchFilledPixels}, grown ${crack.report.grownPixels}, grown hole ${crack.report.grownHolePixels}, overshoot ${crack.report.overshoot}`}`,
    'the silhouette traced holds art + filled hole + grown + pinch-filled + grown hole, each pixel in one of them: 224 + 0 + 84 + 0 + 10 = 318, the outline\'s area at tolerance 0 (fixtures BOTTLE); the crack\'s two pinches are the growth\'s, and filling them is reported, not done in silence — and what the closed gap encloses is counted and held to the overshoot bound like any other covered pixel',
  );

  // CE07 — the guard: a pinch in the filled silhouette itself is refused in rigc's words at every margin, before growth.
  const island = artMask(PINCH.mask, 8);
  const guarded = [0, 1, Math.SQRT2, 2].map((mg) => [mg, contourOutline('pinched', island, 8, 0, mg)] as const);
  let grownTraces = '';
  try {
    traceAlphaOutline({ width: 6, height: 6, alpha: growSilhouette(island, 1).mask.data }, 1);
    grownTraces = 'traced';
  } catch (err) {
    grownTraces = (err as Error).message.slice(0, 80);
  }
  say(
    'CE07_A_PINCH_IN_THE_SILHOUETTE_ITSELF_IS_REFUSED_IN_RIGCS_WORDS_AT_EVERY_MARGIN',
    guarded.every(([, r]) => Array.isArray(r) && r.length === 1 && r[0].code === 'CONTOUR_TRACE' && r[0].detail.includes('pinches to a single point at pixel corner (4,4)')) && grownTraces === 'traced',
    `PINCH's island handed in unfilled: ${guarded.map(([mg, r]) => `margin ${mg} -> ${Array.isArray(r) ? r.map((p) => p.code).join(', ') : 'BUILT'}`).join('; ')}; planted (the guard removed — its grown silhouette traced alone at margin 1): ${grownTraces}`,
    'the ruling, item 3: a pinch the growth made is filled, a pinch in the silhouette itself stays rig-c\'s refusal (firejune/rigc#1209); growth at margin 1 puts the pocket pixel (3, 3) in and would hide it, so the silhouette is traced before it grows. contourMesh hands in the island with its holes filled, which CE08 shows has no pinch',
  );

  // CE08 — no filled 4-connected island has a pinch: every island of every 4x4 mask, framed and touching the border.
  let drawnPinched = 0;
  let filledPinched = 0;
  let islandsSeen = 0;
  for (const frame of [0, 1]) {
    const side = 4 + 2 * frame;
    for (let bitsSet = 1; bitsSet < 1 << 16; bitsSet++) {
      const data = new Uint8Array(side * side);
      for (let k = 0; k < 16; k++) if (bitsSet & (1 << k)) data[(frame + Math.floor(k / 4)) * side + frame + (k % 4)] = 1;
      const comp = connectedComponents({ width: side, height: side, data }, 4);
      for (let l = 1; l < comp.count; l++) {
        const one = new Uint8Array(side * side);
        for (let i = 0; i < one.length; i++) one[i] = comp.labels[i] === l ? 1 : 0;
        const isl = { width: side, height: side, data: one };
        islandsSeen++;
        if (pinchCorners(isl) > 0) drawnPinched++;
        if (pinchCorners(fillHoles(isl)) > 0) filledPinched++;
      }
    }
  }
  const caseA = pixelMask(4, 4, [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [2, 1], [3, 1], [0, 2], [1, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3]]);
  say(
    'CE08_NO_ISLAND_WITH_ITS_HOLES_FILLED_HAS_A_DIAGONAL_PINCH',
    filledPinched === 0 && drawnPinched > 0 && pinchCorners(caseA) === 1 && pinchCorners(fillHoles(caseA)) === 0,
    `${islandsSeen} islands of the 4x4 masks, bare and in a 1 px frame: ${drawnPinched} pinch as drawn, ${filledPinched} once their holes are filled; firejune/rigc#1209's mask A (####, #.##, ##.#, ####): ${pinchCorners(caseA)} pinch as drawn, ${pinchCorners(fillHoles(caseA))} filled`,
    'two pixels of one 4-connected island meeting at a corner close a loop through that corner, which encloses one of the two clear pixels; 4-connected background cannot cross the corner, so that pixel is a hole and is filled — hence every pinch the trace meets after the fill is the growth\'s',
  );

  // CE09 — before simplification the overshoot is at most the margin: the farthest grown pixel, by hand on CONVEX.
  const atTol0 = [1, 2, 2.5, 3].map((mg) => [mg, built(contourOf(CONVEX, { ...CONVEX.params, margin: mg }))] as const);
  const wantOver = new Map([[1, 1], [2, 2], [2.5, Math.round(Math.sqrt(5) * 1e6) / 1e6], [3, 3]]);
  // Planted: the v0.13.0 outline — rigc's offsetPolygon of the simplified trace — on a crescent's horns at margin 1.
  const crescent = blocks(64, 64, []);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if ((x + 0.5 - 32) ** 2 + (y + 0.5 - 32) ** 2 <= 26 ** 2 && (x + 0.5 - 44) ** 2 + (y + 0.5 - 28) ** 2 > 20 ** 2) crescent.alpha[y * 64 + x] = 255;
  const offsetRing = offsetPolygon(simplifyClosedPolygon(traceAlphaOutline(crescent, 9).outline, 1), 1);
  const offsetFit = contourFit('crescent', crescent, 8, { margin: 1, tolerance: 1 }, offsetRing, earClip(offsetRing));
  const grownCrescent = built(contourMesh('crescent', crescent, { ...BASE, tolerance: 1, margin: 1 }));
  say(
    'CE09_THE_GROWN_OUTLINE_REACHES_NO_FURTHER_THAN_THE_MARGIN_WHERE_THE_OFFSET_REACHED_FOUR_TIMES_IT',
    atTol0.every(([mg, mm]) => mm !== null && mm.report.overshoot === wantOver.get(mg)) && offsetFit.problems.some((p) => p.code === 'CONTOUR_OVERSHOOT') && grownCrescent !== null && grownCrescent.report.overshoot <= 3,
    `convex block at tolerance 0: ${atTol0.map(([mg, mm]) => `margin ${mg} -> ${mm === null ? 'refused' : mm.report.overshoot}`).join(', ')}; crescent at tolerance 1, margin 1: rigc's offset ${offsetFit.problems.map((p) => `${p.code}: ${p.detail}`).join('; ') || `overshoot ${offsetFit.overshoot}, no problem`}; grown ${grownCrescent === null ? `refused: ${contourCodes(contourMesh('crescent', crescent, { ...BASE, tolerance: 1, margin: 1 }))}` : `overshoot ${grownCrescent.report.overshoot}`}`,
    'a grown pixel lies within the margin of art by definition, so at tolerance 0 the overshoot is the farthest grown pixel: (1, 0) at 1, (2, 0) at 2, (2, 1) = √5 at 2.5, (3, 0) at 3; the offset pushes an acute horn\'s vertex up to 4 x the margin (rigc\'s miter clamp) and passes margin + tolerance + 1',
  );

  // On the top-right corner the rows of a radius-2 disc have 3, 2 and 1 pixels after clipping.
  const corner = pixelMask(5, 3, [[4, 0]]);
  const expected: Array<[number, number]> = [[2, 0], [3, 0], [4, 0], [3, 1], [4, 1], [4, 2]];
  const grown = growSilhouette(corner, 2);
  const opposite = growSilhouette(pixelMask(5, 3, [[0, 2]]), 2);
  const oppositeExpected = expected.map(([x, y]): [number, number] => [4 - x, 2 - y]).reverse();
  const column = growSilhouette(pixelMask(1, 5, [[0, 4]]), 8.5);
  const matchesCorner = (m: Mask): boolean => sameVertices(maskPixels(m), expected);
  // Planted: bound the destination row but let its right endpoint spill into the next row.
  const wrapped = pixelMask(5, 3, []);
  for (const [dx, dy] of marginDisc(2)) if (dy >= 0 && dy < wrapped.height) wrapped.data[dy * wrapped.width + 4 + dx] = 1;
  say(
    'CE17_GROWTH_SPANS_CLIP_TO_EACH_ROW_WITHOUT_WRAPPING',
    matchesCorner(grown.mask) && grown.grownPixels === 5 && grown.pinchFilledPixels === 0 && grown.pinchFillPasses === 0 &&
      sameVertices(maskPixels(opposite.mask), oppositeExpected) && opposite.grownPixels === 5 && opposite.pinchFilledPixels === 0 && opposite.pinchFillPasses === 0 &&
      column.mask.data.every((pixel) => pixel === 1) && column.grownPixels === 4 && column.pinchFilledPixels === 0 && column.pinchFillPasses === 0 &&
      !matchesCorner(wrapped) && wrapped.data[wrapped.width] === 1 && grown.mask.data[corner.width] === 0,
    `clipped corners: ${vertexText(maskPixels(grown.mask))} / ${vertexText(maskPixels(opposite.mask))}; single column: ${column.grownPixels} grown; planted wrap: ${vertexText(maskPixels(wrapped))}`,
    'a radius-2 disc centred in either corner of the odd window meets its three rows in spans of lengths 3, 2 and 1; a wide disc fills the single column; omitting horizontal clipping wrongly sets the first pixel of the next row',
  );
}
