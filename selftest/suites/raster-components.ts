import { type Mask, connectedComponents } from '../../src/raster/index.ts';
import { maskOf } from '../raster-fixtures.ts';
import { counter, section, threw } from '../support.ts';

export function runComponentsSuite(): number {
  section('raster: connectedComponents');
  const { say, bad } = counter();

  const two = maskOf(['##....', '##....', '......', '...###', '...###']);
  const cc = connectedComponents(two, 8);
  const areas = cc.stats.slice(1).map((s) => s.area);
  say(
    'CC01_TWO_PLANTED_BLOBS_ARE_TWO_COMPONENTS',
    cc.count - 1 === 2 && areas.join(',') === '4,6',
    `${cc.count - 1} component(s) with areas ${areas.join(', ')} on a 6x5 mask holding a 2x2 and a 3x2 block`,
    'the ghost clean-up and the blob finders select by component, so a labeller that merged or split blobs moves every part',
  );

  const diagonal = maskOf(['#.', '.#']);
  const d8 = connectedComponents(diagonal, 8).count - 1;
  const d4 = connectedComponents(diagonal, 4).count - 1;
  say(
    'CC02_A_DIAGONAL_PAIR_IS_ONE_UNDER_8_AND_TWO_UNDER_4',
    d8 === 1 && d4 === 2,
    `the diagonal pair is ${d8} component(s) at connectivity 8 and ${d4} at connectivity 4`,
    'cv2.connectedComponentsWithStats(m, 8) is the reference call and ndimage.label the 4-connected one; a labeller that ignored the argument passes one of these and fails the other',
  );

  const ell = maskOf(['#...', '#...', '###.']);
  const s = connectedComponents(ell, 8).stats[1];
  say(
    'CC03_THE_STATISTICS_OF_AN_L_ARE_THE_HAND_COMPUTED_ONES',
    s.left === 0 && s.top === 0 && s.width === 3 && s.height === 3 && s.area === 5 && s.cx === 0.6 && s.cy === 1.4,
    `left ${s.left} top ${s.top} ${s.width}x${s.height} area ${s.area} centroid ${s.cx},${s.cy}; required 0 0 3x3 5 and (0+0+0+1+2)/5, (0+1+2+2+2)/5`,
    'area, box and centroid are what the proposer reads a blob by',
  );

  // Component A's first pixel is (0,1), in 2x2 block (0,0); B's is (3,0), in
  // block (1,0) but on an EARLIER row. cv2's 8-connected labeller numbers by
  // block (A first), its 4-connected one by pixel (B first).
  const order = maskOf(['...#', '#...']);
  const o8 = connectedComponents(order, 8).labels;
  const o4 = connectedComponents(order, 4).labels;
  say(
    'CC04_8_CONNECTED_NUMBERING_IS_BY_BLOCK_AND_4_CONNECTED_BY_PIXEL',
    o8[4] === 1 && o8[3] === 2 && o4[3] === 1 && o4[4] === 2,
    `at 8 the pixel (0,1) is label ${o8[4]} and (3,0) is ${o8[3]}; at 4 they are ${o4[4]} and ${o4[3]}`,
    'measured against cv2 4.13 on 40 random masks, where a pixel-order numbering disagreed with cv2 on 31; the 4-connected half is the negative control that shows the two orders differ on this mask',
  );

  const refusedConn = threw(() => connectedComponents(two, 6 as 4));
  const nonBinary: Mask = { width: 2, height: 1, data: Uint8Array.from([0, 2]) };
  const refusedBinary = threw(() => connectedComponents(nonBinary, 8));
  say(
    'CC05_A_BAD_CONNECTIVITY_AND_A_NON_BINARY_MASK_ARE_REFUSED_BY_NAME',
    refusedConn !== null && refusedConn.includes('connectivity 6') && refusedBinary !== null && refusedBinary.includes('holds 2'),
    `connectivity 6: ${refusedConn ?? 'accepted'}; a pixel of 2: ${refusedBinary ?? 'accepted'}`,
    'a threshold is a decision the caller makes visibly; a mask op that quietly treated 2 as 1 would hide one',
  );

  // The middle row joins three provisional labels through diagonal neighbors.
  const bridge8 = connectedComponents(maskOf(['#.#.#', '.#.#.', '....#']), 8);
  const gap8 = connectedComponents(maskOf(['#.#.#', '.#...', '....#']), 8);
  const joined8 = bridge8.stats[1];
  say(
    'CC06_DIAGONAL_BRIDGES_MERGE_EARLIER_LABELS',
    bridge8.count === 2 && bridge8.labels.join('') === '101010101000001' &&
      joined8.area === 6 && joined8.cx === 14 / 6 && joined8.cy === 4 / 6 &&
      gap8.count === 4 && gap8.labels.join('') === '101020100000003',
    `diagonal bridge labels ${bridge8.labels.join('')}, area ${joined8.area}, centroid ${joined8.cx},${joined8.cy}; gap labels ${gap8.labels.join('')}`,
    'the two middle-row pixels join the three top pixels, and the bottom-right pixel touches the second bridge; removing that bridge leaves the two rightmost pixels isolated',
  );

  // The final two pixels straddle a row boundary in the flat array.
  const bridge4 = connectedComponents(maskOf(['#.#.#', '###..', '....#', '#....']), 4);
  const gap4 = connectedComponents(maskOf(['#.#.#', '#.#..', '....#', '#....']), 4);
  say(
    'CC07_ORTHOGONAL_BRIDGE_MERGES_WITHOUT_WRAPPING_ROWS',
    bridge4.count === 5 && bridge4.labels.join('') === '10102111000000340000' &&
      gap4.count === 6 && gap4.labels.join('') === '10203102000000450000',
    `orthogonal bridge labels ${bridge4.labels.join('')}; gap labels ${gap4.labels.join('')}`,
    'the center pixel on the second row joins the left two top pixels; removing it splits them, and the row boundary keeps the last two pixels separate in both masks',
  );
  return bad();
}
