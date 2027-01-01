import type { ContourRegionSpec } from '../../src/config.ts';
import {
  apply as applyAffine,
  type ComparedMesh,
  contourAtBudget,
  cost,
  errors,
  fieldAt,
  fieldContour,
  fieldLattice,
  locator,
  pixelErrors,
  pixelsOver,
} from '../../tools/local_compare.ts';
import { FIELD_LATTICE_GRID, FIELD_POSES, fieldRegion, REGION_SPACINGS } from '../../fixtures/localfield.ts';
import { describeWorst, pickAtBudget, SWEEP_TOLERANCES } from '../../tools/real_compare.ts';
import type { ContourContext } from './contour-wiring-config.ts';

export function checkContourField(say: ContourContext['say']): void {
  // CW23 — the comparison's poses, by hand.
  const [rot, tr, sc] = FIELD_POSES;
  const p23 = applyAffine(rot.map, [72, 30]);
  const t23 = applyAffine(tr.map, [10, 10]);
  const s23 = applyAffine(sc.map, [72, 30]);
  const th23 = (20 * Math.PI) / 180;
  say(
    'CW23_THE_DECLARED_POSES_MOVE_IMAGE_PX_AS_THEIR_SPINE_KEYS_DO',
    Math.abs(p23[0] - (64 + 8 * Math.cos(th23))) < 1e-12 && Math.abs(p23[1] - (30 - 8 * Math.sin(th23))) < 1e-12 && t23[0] === 14 && t23[1] === 7 && s23[0] === 74 && s23[1] === 30 && Math.hypot(applyAffine(rot.map, [64, 30])[0] - 64, applyAffine(rot.map, [64, 30])[1] - 30) < 1e-12,
    `rotate 20° about (64, 30): (72, 30) -> (${p23.join(', ')}); translate: (10, 10) -> (${t23.join(', ')}); scale 1.25: (72, 30) -> (${s23.join(', ')})`,
    'a positive Spine rotation is counter-clockwise with y up, so on the y-down image a point to the right of the centre rises: y falls by 8 sin 20°; Spine\'s translate (4, 3) is (4, −3) on the image',
  );

  // CW24 — the field, by hand.
  const reg24 = fieldRegion(1);
  const f24 = [fieldAt([64, 30], reg24, tr.map), fieldAt([76, 30], reg24, tr.map), fieldAt([90, 30], reg24, tr.map)];
  say(
    'CW24_THE_FIELD_IS_THE_POINT_PLUS_G_TIMES_THE_CONTROLS_MOTION_AT_THE_POINT',
    JSON.stringify(f24) === '[[68,27],[78,28.5],[90,30]]',
    `translate (4, −3): the centre -> (${f24[0].join(', ')}); (76, 30), 12 px out, g 0.5 -> (${f24[1].join(', ')}); (90, 30), past the band -> (${f24[2].join(', ')})`,
    'the field is what the declaration defines everywhere: g at the point (1, 1 − (12 − 8)/8 = 0.5, 0) times the control\'s displacement',
  );

  // CW25 — the locator: the triangle holding a pixel centre and its barycentric weights.
  const sqV: Array<[number, number]> = [[0, 0], [8, 0], [8, 8], [0, 8]];
  const sqT = [0, 1, 2, 0, 2, 3];
  const find25 = locator(sqV, sqT);
  const a25 = find25([6, 2]);
  const b25 = find25([4, 4]);
  const c25 = find25([9, 4]);
  say(
    'CW25_A_PIXEL_IS_READ_IN_THE_FIRST_TRIANGLE_HOLDING_IT_BY_ITS_BARYCENTRIC_WEIGHTS',
    a25?.t === 0 && JSON.stringify(a25.l) === '[0.25,0.5,0.25]' && b25?.t === 0 && JSON.stringify(b25.l) === '[0.5,0,0.5]' && c25 === null,
    `(6, 2): ${JSON.stringify(a25)}; (4, 4), on the diagonal: ${JSON.stringify(b25)}; (9, 4), outside: ${JSON.stringify(c25)}`,
    'in (0,0) (8,0) (8,8): λ = (1 − x/8, (x − y)/8, y/8); a point on the shared diagonal belongs to the first triangle in index order, a point off the mesh to none',
  );

  // CW26 — the errors: an affine motion is exact on any mesh whose vertices all carry weight 1; zero one vertex and the error is λ times the motion.
  const mask26 = { width: 8, height: 8, alpha: new Uint8Array(64).fill(255) };
  const big = { name: 'all', shape: 'circle', cx: 4, cy: 4, r: 64, spacing: 1, band: 0, bone: 'c' } as const;
  const ones = { label: 'ones', vertices: sqV, triangles: sqT, hull: 4, weights: sqV.map(() => [{ bone: 'c', weight: 1 }]) };
  const holed = { ...ones, weights: sqV.map((_, i) => [{ bone: i === 0 ? 'other' : 'c', weight: 1 }]) };
  const e26 = errors(ones, mask26, 8, big, tr.map);
  const h26 = errors(holed, mask26, 8, big, tr.map);
  say(
    'CW26_THE_LOCAL_ERROR_IS_ZERO_FOR_AN_EXACT_MESH_AND_LAMBDA_TIMES_THE_MOTION_WITH_ONE_VERTEX_LEFT_STILL',
    e26.localMax < 1e-12 && e26.pixels.local === 64 && e26.uncovered === 0 && Math.abs(h26.localMax - 0.9375 * 5) < 1e-12 && h26.worstLocal !== null && h26.worstLocal.pixel.join(',') === '0.5,0.5',
    `all weights 1: local max ${e26.localMax} over ${e26.pixels.local} px; vertex 0 on another bone: local max ${h26.localMax} at (${h26.worstLocal?.pixel.join(', ')}) (by hand λ0 = 1 − 0.5/8 = 0.9375 at (0.5, 0.5), times |(4, −3)| = 5)`,
    'the mesh reproduces the field at its vertices and linearly between them; the error at a pixel is the barycentric share of the vertex that did not move, times the motion',
  );

  // CW27 — the cost: bindings, and the surround density over the pixels g leaves still.
  const small = { name: 'small', shape: 'circle', cx: 2, cy: 2, r: 1, spacing: 1, band: 0, bone: 'c' } as const;
  const c27 = cost({ ...ones, weights: sqV.map((_, i) => (i === 2 ? [{ bone: 'c', weight: 0.5 }, { bone: 'd', weight: 0.5 }] : [{ bone: 'c', weight: 1 }])) }, mask26, 8, small);
  say(
    'CW27_THE_COST_COUNTS_BINDINGS_AND_VERTICES_PER_STILL_PIXEL',
    c27.vertices === 4 && c27.triangles === 2 && c27.bindings === 5 && c27.surroundVertices === 4 && c27.surroundDensity === (1000 * 4) / 60,
    `V ${c27.vertices}, T ${c27.triangles}, bindings ${c27.bindings}, surround ${c27.surroundVertices} vertices over the still pixels, density ${c27.surroundDensity} per 1000 px`,
    'by hand: a circle of radius 1 at (2, 2) holds the 4 pixel centres (1.5..2.5, 1.5..2.5), so 60 of the 64 are still; no corner of the square is inside it; one vertex with two entries makes 5 bindings',
  );

  // CW28 — table 1's contour mesh: the finest declared region spacing whose mesh fits the lattice's vertex count.
  const lattice28 = fieldLattice(FIELD_LATTICE_GRID, fieldRegion(1));
  const picked28 = contourAtBudget(lattice28.vertices.length);
  const idx28 = picked28 === null ? -1 : REGION_SPACINGS.indexOf(picked28.spacing);
  const finer = idx28 > 0 ? fieldContour(REGION_SPACINGS[idx28 - 1]) : null;
  const tooSmall = contourAtBudget(3);
  say(
    'CW28_TABLE_1S_CONTOUR_MESH_IS_THE_FINEST_DECLARED_SPACING_THAT_FITS_THE_LATTICES_VERTEX_COUNT',
    picked28 !== null && picked28.mesh.vertices.length <= lattice28.vertices.length && (idx28 === 0 || (finer !== null && typeof finer !== 'string' && finer.vertices.length > lattice28.vertices.length)) && tooSmall === null,
    `the lattice ${lattice28.vertices.length} V; tried ${picked28?.tried.join('; ') ?? 'none'}; picked spacing ${picked28?.spacing}; planted budget 3: ${tooSmall === null ? 'none fits' : `spacing ${tooSmall.spacing}`}`,
    'the rule picks by vertex count and never by error, so the comparison cannot be tuned toward a pass: the next finer spacing is over the lattice\'s count',
  );
}

export function checkContourPixelErrors(say: ContourContext['say']): void {
  // CV14–CV17 — the diagnosis issue #110 asked for (tools/local_compare.ts, tools/real_compare.ts): every pixel's error,
  // the distribution behind a maximum, the count-only pick, and where a worst pixel sits. One hand-computed case: a 4x4
  // all-art mask, the square (0,0) (4,0) (4,4) (0,4) as triangles 0 = (0,1,2) (y <= x) and 1 = (0,2,3), only vertex 0
  // weighted to the control "c" (weight 1), the region a circle about (0, 0), r 2, band 1, the pose a translation by
  // (1, 0). Then a pixel moves by λ0 = 1 - max(x, y) / 4 on the mesh and by g on the field, and its error is |λ0 - g|.
  const sq14: ComparedMesh = { label: 'square', vertices: [[0, 0], [4, 0], [4, 4], [0, 4]], triangles: [0, 1, 2, 0, 2, 3], hull: 4, weights: [[{ bone: 'c', weight: 1 }], [], [], []] };
  const mask14 = { width: 4, height: 4, alpha: new Uint8Array(16).fill(255) };
  const reg14: ContourRegionSpec = { name: 'c', shape: 'circle', cx: 0, cy: 0, r: 2, band: 1, spacing: 1, bone: 'c' };
  const move14: [number, number, number, number, number, number] = [1, 0, 0, 1, 1, 0];
  const e14 = errors(sq14, mask14, 8, reg14, move14);
  const read14 = pixelErrors(sq14, mask14, 8, reg14, move14);
  const holed14 = errors({ ...sq14, triangles: [0, 1, 2] }, mask14, 8, reg14, move14);
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-12;
  // By hand: local (d <= 2) (0.5,0.5) (1.5,0.5) (0.5,1.5): errors 1/8, 3/8, 3/8. Band: (1.5,1.5) |5/8 - (3 - √4.5)|,
  // (2.5,0.5) and (0.5,2.5) |3/8 - (3 - √6.5)|, (2.5,1.5) and (1.5,2.5) |3/8 - (3 - √8.5)|. Outside (d >= 3): λ0, largest 3/8 at (2.5,2.5).
  const tMax = Math.abs(3 / 8 - (3 - Math.sqrt(8.5)));
  say(
    'CV14_EVERY_PIXELS_ERROR_IS_READ_ONCE_AND_THE_WORST_LOCAL_AND_TRANSITION_PIXELS_NAME_THEIR_TRIANGLE',
    read14.length === 16 && read14.every((x) => x !== null) &&
      e14.pixels.local === 3 && e14.pixels.transition === 5 && e14.pixels.outside === 8 &&
      near(e14.localMax, 3 / 8) && near(e14.localRms, Math.sqrt((1 / 64 + 9 / 64 + 9 / 64) / 3)) && near(e14.outsideMax, 3 / 8) && near(e14.transitionMax, tMax) &&
      e14.worstLocal?.pixel.join() === '1.5,0.5' && e14.worstLocal.corners.join() === '0,1,2' &&
      e14.worstTransition?.pixel.join() === '2.5,1.5' && e14.worstTransition.triangle === 0 &&
      holed14.uncovered === 6,
    `pixels ${e14.pixels.local} / ${e14.pixels.transition} / ${e14.pixels.outside}; local max ${e14.localMax} at (${e14.worstLocal?.pixel.join(', ')}) corners ${e14.worstLocal?.corners.join(', ')}; transition max ${e14.transitionMax} (by hand ${tMax}) at (${e14.worstTransition?.pixel.join(', ')}) in triangle ${e14.worstTransition?.triangle}; outside max ${e14.outsideMax}; planted, triangle 1 removed: ${holed14.uncovered} uncovered`,
    'issue #110 asks where the worst pixel sits and what triangle holds it; the error of every pixel is the one §3 defines, and the maxima are folds over the same per-pixel reading, first in row-major order at a tie; the six pixels above the diagonal lie in triangle 1 alone',
  );

  // CV15 — the distribution: strictly above a bar, per class, by triangle, most pixels first.
  const over14 = pixelsOver(read14, 'local', 0.2);
  const overT14 = pixelsOver(read14, 'transition', 0.2);
  const atMax14 = pixelsOver(read14, 'local', 3 / 8);
  say(
    'CV15_THE_PIXELS_ABOVE_A_BAR_ARE_COUNTED_PER_CLASS_AND_TRIANGLE_AND_THE_BAR_ITSELF_IS_NOT_ABOVE',
    over14.pixels === 2 && over14.of === 3 && over14.triangles.map((x) => `${x.triangle}:${x.pixels}`).join() === '0:1,1:1' &&
      overT14.pixels === 3 && overT14.of === 5 && overT14.triangles.map((x) => `${x.triangle}:${x.pixels}`).join() === '0:2,1:1' &&
      atMax14.pixels === 0,
    `local above 0.2: ${over14.pixels} of ${over14.of} (${over14.triangles.map((x) => `${x.triangle}: ${x.pixels}`).join(', ')}); transition above 0.2: ${overT14.pixels} of ${overT14.of} (${overT14.triangles.map((x) => `${x.triangle}: ${x.pixels}`).join(', ')}); planted bar 3/8, the local maximum: ${atMax14.pixels}`,
    'by hand: local errors 1/8, 3/8, 3/8 (one in each triangle above 0.2); transition 0.0755 twice, 0.2537 (triangle 0), 0.2905 in triangle 0 and in 1 — a maximum is one pixel, the distribution says whether a few triangles or the whole region hold it',
  );

  // CV16 — the count-only pick: the first spacing whose mesh fits, a refusal passed over, none when nothing fits.
  const sizes16 = new Map<number, number>([[2, 10], [3, 6], [4, 4]]);
  const make16 = (s: number): { vertices: number[] } | string => (sizes16.has(s) ? { vertices: new Array<number>(sizes16.get(s) as number).fill(0) } : 'CONTOUR_COVERAGE');
  const fits16 = pickAtBudget([1, 2, 3, 4], 6, make16);
  const none16 = pickAtBudget([1, 2, 3, 4], 3, make16);
  say(
    'CV16_THE_COUNT_ONLY_RULE_PICKS_THE_FINEST_SPACING_THAT_FITS_AND_NONE_WHEN_NONE_DOES',
    fits16.spacing === 3 && fits16.tried.join('; ') === '1: CONTOUR_COVERAGE; 2: 10 V; 3: 6 V' && none16.mesh === null && none16.tried.length === 4 &&
      SWEEP_TOLERANCES.includes(1) && SWEEP_TOLERANCES.every((v, i) => i === 0 || v > SWEEP_TOLERANCES[i - 1]),
    `budget 6: spacing ${fits16.spacing}, tried ${fits16.tried.join('; ')}; planted budget 3: ${none16.mesh === null ? 'none' : `spacing ${none16.spacing}`} after ${none16.tried.length}; sweep tolerances ${SWEEP_TOLERANCES.join(', ')}`,
    'the region spacing is chosen by vertex count and never by error, at every tolerance the sweep reads; a spacing the settled refusals refuse is passed over and named; the sweep includes the shipped tolerance 1',
  );

  // CV17 — where a worst pixel sits, in words: corners by kind, g, the distances, the triangle's shape.
  const wl14 = e14.worstLocal;
  const said = wl14 === null ? '' : describeWorst(sq14, wl14, reg14, [10, 20], true);
  const saidLattice = wl14 === null ? '' : describeWorst(sq14, wl14, reg14, [10, 20], false);
  say(
    'CV17_A_WORST_PIXEL_IS_DESCRIBED_BY_ITS_TRIANGLES_CORNERS_THEIR_G_AND_ITS_DISTANCE_TO_THE_OUTLINE',
    said.startsWith('0.375 at (11.5, 20.5) rig px, g 1.000, 0.500 px from the outline, -0.419 px from the region\'s edge; triangle 0 [outline v0 (10, 20) g 1.000; outline v1 (14, 20) g 0.000; outline v2 (14, 24) g 0.000], smallest angle 45°, longest edge 5.657 px') &&
      !saidLattice.includes('from the outline'),
    `${said} | planted, as a lattice: ${saidLattice}`,
    'by hand: (1.5, 0.5) is 0.5 px from the edge y = 0, √2.5 - 2 = -0.419 px from the circle, in triangle 0 whose corners are hull vertices 0, 1, 2 at g 1, 0, 0 and whose longest edge is the diagonal 4√2; a lattice\'s hull is not the art\'s outline, so no distance to it is printed',
  );
}
