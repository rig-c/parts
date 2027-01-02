/** Pure TIP_OVER_ROOT geometry controls (CK86–CK89, CK112, CK1858). */
import { counter } from '../support.ts';
import {
              TIP_RATIO_FLOOR,    } from '../../src/check.ts';
import {
    chainToward, crossingOf, halfTravels, stillReading,  } from '../../src/instruments.ts';
import {
             refusals,    } from '../../selftest.ts';


type CheckSay = ReturnType<typeof counter>['say'];

export function runTipGeometryJudgementControls(say: CheckSay): void {
  const tStage = { x: -20, y: 0, width: 40, height: 40 };
  const tBox = { x: 10, y: 10, w: 20, h: 20 };
  const tArt = { x: 10, y: 10, width: 20, height: 20, data: new Uint8Array(400).map((_, i) => (i % 20 >= 4 && i % 20 < 16 ? 1 : 0)) };
  // Mesh A: one quad over the art, two triangles that cross the halves' boundary (the clipping path). Mesh B: the
  // same quad cut at the boundary into two rows, each triangle wholly inside one half (the whole-triangle path).
  const meshA = { rest: [-6, 30, 6, 30, 6, 10, -6, 10], triangles: [0, 1, 2, 2, 3, 0] };
  const meshB = { rest: [-6, 30, 6, 30, -6, 20, 6, 20, -6, 10, 6, 10], triangles: [0, 1, 3, 3, 2, 0, 2, 3, 5, 5, 4, 2] };
  const posedBy = (m: { rest: number[]; triangles: number[] }, f: (x: number, y: number) => [number, number]): { rest: number[]; posed: number[]; triangles: number[] } => ({
    ...m,
    posed: m.rest.flatMap((v, i) => (i % 2 === 0 ? f(v, m.rest[i + 1]) : [])),
  });
  const travelsOf = (m: { rest: number[]; triangles: number[] }, f: (x: number, y: number) => [number, number]) => halfTravels(tArt, tBox, tStage, [posedBy(m, (x, y) => [x, y]), posedBy(m, f)]);
  const near = (got: number | null, want: number): boolean => got !== null && Math.abs(got - want) <= 1e-12 * Math.max(1, want);
  const hemShear = (d: number) => (x: number, y: number): [number, number] => [x + (d * (30 - y)) / 20, y];
  const rootShear = (d: number) => (x: number, y: number): [number, number] => [x + (d * (y - 10)) / 20, y];
  const shears = [0.01, 2].flatMap((d) => [meshA, meshB].map((m, k) => ({ d, mesh: k === 0 ? 'A' : 'B', t: travelsOf(m, hemShear(d)) })));
  say(
    'CK86_A_HEM_SHEARED_BY_A_HUNDREDTH_OF_A_PIXEL_OR_BY_TWO_READS_ITS_HALF_TRAVELS_EXACTLY_RATIO_3',
    shears.every((s) => near(s.t.tip, 0.75 * s.d) && near(s.t.root, 0.25 * s.d) && Math.round(((s.t.tip as number) / (s.t.root as number)) * 1000) / 1000 === 3) && 3 >= TIP_RATIO_FLOOR,
    shears.map((s) => `d ${s.d} mesh ${s.mesh}: tip ${s.t.tip?.toPrecision(15)} (by hand ${0.75 * s.d}), root ${s.t.root?.toPrecision(15)} (by hand ${0.25 * s.d})`).join('; '),
    "issue #118: a binary-coverage centroid of rendered pixels read 0.512 to 13.53 for one rig as --max moved, because the motion was under a frame pixel; the geometric reading has no grid, so the same shape of motion reads the same ratio at d = 0.01 and d = 2, through the clipping path (A) and the whole-triangle path (B) alike, and 3 clears the floor by definition",
  );
  const planted = [
    { what: 'the root sheared instead of the hem', t: travelsOf(meshA, rootShear(2)), tip: 0.5, root: 1.5 },
    { what: 'the whole block slid 2 right', t: travelsOf(meshB, (x, y) => [x + 2, y]), tip: 2, root: 2 },
    { what: 'the root sheared by a hundredth', t: travelsOf(meshB, rootShear(0.01)), tip: 0.0025, root: 0.0075 },
  ];
  say(
    'CK87_A_ROOT_THAT_TRAVELS_AS_FAR_AS_OR_FURTHER_THAN_ITS_TIP_READS_BELOW_THE_FLOOR',
    planted.every((p) => near(p.t.tip, p.tip) && near(p.t.root, p.root) && (p.t.tip as number) / (p.t.root as number) < TIP_RATIO_FLOOR),
    planted.map((p) => `${p.what}: tip ${p.t.tip?.toPrecision(15)} root ${p.t.root?.toPrecision(15)} (by hand ${p.tip}, ${p.root}), ratio ${((p.t.tip as number) / (p.t.root as number)).toFixed(3)} against ${TIP_RATIO_FLOOR}`).join('; '),
    'the planted negatives of CK86: a shear at the root reads 1/3 and a whole slide 1, each by hand, under the floor at any size of motion — the line can fail on geometry for the reason it exists, not only pass',
  );
  // One vertex pulled: mesh B's bottom-right corner (6, 10) moved 2 right, every other vertex still. Its two lower
  // triangles stay wholly inside the lower half (the whole-triangle path); the one (-6,20) (6,20) (8,10) keeps area
  // 60 with its centroid at x 8/3, the one (8,10) (-6,10) (-6,20) grows to 70 with its centroid at (-4/3, 40/3), so
  // the lower half's art centroid moves from (0, 15) to (200/3, 1950 - 50/3) / 130 — a travel of (5/39) sqrt(17) —
  // and the upper half's not at all.
  const pulled = travelsOf(meshB, (x, y) => (x === 6 && y === 10 ? [8, 10] : [x, y]));
  const pulledTip = (5 / 39) * Math.sqrt(17);
  say(
    'CK89_ONE_VERTEX_PULLED_WEIGHS_EACH_TRIANGLE_BY_ITS_POSED_AREA_AND_LEAVES_THE_ROOT_AT_EXACTLY_0',
    near(pulled.tip, pulledTip) && pulled.root === 0,
    `tip ${pulled.tip?.toPrecision(15)} (by hand (5/39) sqrt(17) = ${pulledTip.toPrecision(15)}), root ${pulled.root}`,
    'the shears of CK86 keep every triangle\'s area, so a whole-triangle path that ignored the posed area or the art centroid would pass them; a single pulled corner grows one triangle and not its neighbour, and only the area-weighted centroid gives the hand figure',
  );
  const emptyArt = { ...tArt, data: new Uint8Array(400).map((_, i) => (i < 200 && i % 20 >= 4 && i % 20 < 16 ? 1 : 0)) };
  // Issue #231: a part declared rises has its halves swapped, to the bit; and a chain's direction is the axis it
  // runs further on, none when it runs as far.
  const sheared = [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))];
  const tDown = halfTravels(tArt, tBox, tStage, sheared);
  const tUp = halfTravels(tArt, tBox, tStage, sheared, 'up');
  const towards = [[0, -5], [0, 5], [5, 1], [-5, -1], [3, 3], [-3, 3], [0, 0]].map(([dx, dy]) => chainToward(dx, dy));
  say(
    'CK112_A_RISING_PART_READS_THE_SAME_TWO_HALVES_SWAPPED_AND_A_CHAIN_RUNS_THE_WAY_ITS_LONGER_AXIS_SAYS',
    tDown.root !== null && tUp.root === tDown.tip && tUp.tip === tDown.root && tDown.tip !== null && JSON.stringify(towards) === JSON.stringify(['down', 'up', 'right', 'left', null, null, null]),
    `hem sheared 2: down root ${tDown.root} tip ${tDown.tip}; up root ${tUp.root} tip ${tUp.tip}; (0,-5) (0,5) (5,1) (-5,-1) (3,3) (-3,3) (0,0) -> ${towards.map(String).join(', ')}`,
    'issue #231: a raised forearm has its tip up, so a part declared rises is read with the two bands swapped and nothing else changed; whether its chain does rise is the extent of its last link (issue #322; until then the vector from its first link to its last), read along its longer axis — a vector that runs as far across as along is not up, and a rises declaration on it is refused (CK114, CK283, CK284)',
  );
  const noLower = halfTravels(emptyArt, tBox, tStage, [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))]);
  const noShown = halfTravels(tArt, tBox, tStage, [null, posedBy(meshA, hemShear(2))]);
  const offMesh = halfTravels({ ...tArt, data: new Uint8Array(400).map((_, i) => (i % 20 < 4 ? 1 : 0)) }, tBox, tStage, [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))]);
  say(
    'CK88_A_HALF_WITH_NO_ART_THE_MESH_DRAWS_OR_A_SLOT_SHOWING_NOTHING_ON_FRAME_0_IS_UNMEASURED_NOT_ZERO',
    noLower.tip === null && near(noLower.root, 0.5) && noShown.root === null && noShown.tip === null && offMesh.root === null && offMesh.tip === null,
    `art in the upper half only: root ${noLower.root} (by hand 0.5), tip ${noLower.tip}; frame 0 shows no attachment: ${JSON.stringify(noShown)}; art only left of the mesh: ${JSON.stringify(offMesh)}`,
    'a band with nothing to read is not a band that did not move: null, which the line reports as unmeasured; art outside every rest triangle is not drawn by the runtime, so it is not counted',
  );

  const stage1858 = { x: 0, y: 0, width: 2, height: 2 };
  const art1858 = { ...stage1858, data: new Uint8Array(4).fill(1) };
  const rest1858 = [0, 0, 2, 0, 2, 2, 0, 2];
  const quad1858 = { rest: rest1858, posed: rest1858, triangles: [0, 1, 2, 2, 3, 0] };
  const triangle1858 = { ...quad1858, triangles: [0, 1, 2] };
  const still1858 = stillReading(art1858, stage1858, [quad1858, triangle1858], [null, null]);
  const wide1858 = { ...quad1858, posed: [0, 0, 2 ** 54, 0, 2 ** 54, 2, 0, 2] };
  const cross1858 = crossingOf(art1858, stage1858, [wide1858], [null], art1858);
  say(
    'CK1858_TRAVEL_CUTS_EACH_TOPOLOGY_AND_ONLY_VISITS_PIXELS_IN_THE_CROSSING_REGION',
    still1858.max === 0 && still1858.sumSq === 0 && still1858.weight === 6 && cross1858?.area === 4 && cross1858.frame === 0,
    JSON.stringify({ still: still1858, crossing: cross1858 }),
    'the unmoved quad contributes four square pixels and its half contributes two even when they share rest vertices; the widened quad covers the whole four-pixel region',
  );
  const invalid1858: Array<[string, () => unknown]> = [
    ['frames[0].posed[0]', () => stillReading(art1858, stage1858, [{ ...quad1858, posed: [NaN, ...rest1858.slice(1)] }], [null])],
    ['frames[0]', () => stillReading(art1858, stage1858, [{ ...quad1858, posed: rest1858.map((v, i) => i % 2 === 0 ? v + 1e155 : v) }], [null])],
    ['frames[0]', () => stillReading(art1858, stage1858, new Array<typeof quad1858>(1), [null])],
    ['frames[0].triangles[2]', () => halfTravels(art1858, { x: 0, y: 0, w: 2, h: 2 }, stage1858, [{ ...quad1858, triangles: [0, 1, 4] }])],
    ['maps[0]', () => stillReading(art1858, stage1858, [quad1858], [])],
    ['maps[0]', () => crossingOf(art1858, stage1858, [quad1858], [{ a: 1, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 }], art1858)],
  ];
  const refused1858 = invalid1858.map(([at, run]) => ({ at, problems: refusals(run)?.problems }));
  say(
    'CK1858_TRAVEL_REFUSES_INVALID_FRAME_GEOMETRY_WITH_THE_BAD_INPUT_ADDRESS',
    refused1858.every(({ at, problems }) => problems?.length === 1 && problems[0].code === 'CHECK_GEOMETRY_FILE' && problems[0].object === at),
    JSON.stringify(refused1858),
    'non-finite readings, missing mesh coordinates or indices, and unavailable inverse maps cannot serve as travel evidence',
  );
}
