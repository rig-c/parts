import { type Mask, fillPoly } from '../../src/raster/index.ts';
import { rowsOf, sameRows } from '../raster-fixtures.ts';
import { counter, section, threw } from '../support.ts';

export function runPolySuite(): number {
  section('raster: fillPoly');
  const { say, bad } = counter();
  const m: Mask = { width: 6, height: 6, data: new Uint8Array(36) };
  fillPoly(m, [
    [0, 0],
    [4, 0],
    [0, 4],
  ]);
  say(
    'PL01_A_RIGHT_TRIANGLE_FILLS_THE_HAND_COMPUTED_PIXELS',
    sameRows(m, ['#####.', '####..', '###...', '##....', '#.....', '......']),
    `(0,0) (4,0) (0,4) -> ${rowsOf(m).join('/')}; rows 0 to 3 span x from 0 to 4-y, row 4 is the vertex alone`,
    'the reference rasterises every mesh triangle to measure art coverage; the edge pixels are part of what cv2 sets',
  );

  const clipped: Mask = { width: 4, height: 4, data: new Uint8Array(16) };
  fillPoly(clipped, [
    [-2, -2],
    [5, -2],
    [5, 5],
    [-2, 5],
  ]);
  const frac = threw(() =>
    fillPoly({ width: 2, height: 2, data: new Uint8Array(4) }, [
      [0.5, 0],
      [1, 1],
      [0, 1],
    ]),
  );
  say(
    'PL02_A_POLYGON_COVERING_THE_IMAGE_FILLS_IT_AND_A_FRACTIONAL_VERTEX_IS_REFUSED',
    clipped.data.every((v) => v === 1) && frac !== null && frac.includes('not integral'),
    `a square around a 4x4 mask -> ${rowsOf(clipped).join('/')}; a vertex at 0.5: ${frac ?? 'accepted'}`,
    'clipped edges start from their clipped endpoints in cv2, and the reference rounds its vertices at the call site — rounding here would hide it',
  );

  // Left edge from (3,0) to (0,4): x = 3 - 3y/4, so at row 3 it is 0.75. cv2
  // rounds a span's LEFT end up (to 1) and its right end down, and the edge's
  // own 8-connected line lights (1,3) — so (0,3) stays empty. A fill that
  // floored the left end as well would light it.
  const slant: Mask = { width: 8, height: 5, data: new Uint8Array(40) };
  fillPoly(slant, [
    [3, 0],
    [7, 4],
    [0, 4],
  ]);
  const expectSlant = ['...#....', '..###...', '.#####..', '.######.', '########'];
  say(
    'PL03_A_SPANS_LEFT_END_IS_ROUNDED_UP_AS_CV2_ROUNDS_IT',
    sameRows(slant, expectSlant),
    `(3,0) (7,4) (0,4) -> ${rowsOf(slant).join('/')}; required ${expectSlant.join('/')} (row 3: the edge is at x = 0.75, the span starts at 1)`,
    'the rows were also measured against cv2.fillPoly on this triangle; the left-end rounding is the one detail that decides whether a mesh edge pixel counts as covered',
  );
  // The outline at x = 11 lies outside the image. Only the span can set x = 8
  // on rows 3 to 5. Below the bridge at y = 2, the notch splits each row.
  const storage = new Uint8Array(74);
  const notch: Mask = { width: 9, height: 8, data: storage.subarray(1, -1) };
  notch.data[4 * notch.width + 4] = 1; // An existing pixel inside the notch.
  notch.data[7 * notch.width + 8] = 1; // An existing pixel below the polygon.
  const filled = fillPoly(notch, [
    [-2, -1], [11, -1], [11, 6], [6, 6], [6, 2], [2, 2], [2, 6], [-2, 6],
  ]);
  const expectNotch = [
    '#########', '#########', '#########', '###...###',
    '###.#.###', '###...###', '###...###', '........#',
  ];
  const missingEnd = { ...notch, data: notch.data.slice() };
  missingEnd.data[3 * notch.width + 8] = 0;
  say(
    'PL04_CLIPPED_SPANS_INCLUDE_THE_LAST_PIXEL_AND_KEEP_THE_NOTCH',
    filled === notch && storage[0] === 0 && storage[storage.length - 1] === 0 &&
      sameRows(notch, expectNotch) && !sameRows(missingEnd, expectNotch),
    `clipped notch -> ${rowsOf(notch).join('/')}; required ${expectNotch.join('/')}; planted miss at (8,3)`,
    'span ends are inclusive, and separate spans leave the pixels between them alone',
  );

  // The vertical edge at x = 4 is collected before the diagonal at x = 4 - y.
  // Row 2 includes x = 3, which is painted only by the span.
  const reversed: Mask = { width: 5, height: 5, data: new Uint8Array(25) };
  fillPoly(reversed, [[4, 4], [4, 0], [0, 4]]);
  const expectReversed = ['....#', '...##', '..###', '.####', '#####'];
  const missingInterior = { ...reversed, data: reversed.data.slice() };
  missingInterior.data[2 * reversed.width + 3] = 0;
  say(
    'PL05_TWO_CROSSINGS_ARE_PAIRED_LEFT_TO_RIGHT',
    sameRows(reversed, expectReversed) && !sameRows(missingInterior, expectReversed),
    `right edge first -> ${rowsOf(reversed).join('/')}; required ${expectReversed.join('/')}; planted miss at (3,2)`,
    'the two crossings must be ordered before rounding the left and right ends',
  );
  return bad();
}
