import { dilate, erode, fillHoles, morphClose, morphGradient } from '../../src/raster/index.ts';
import { maskOf, rowsOf, sameRows } from '../raster-fixtures.ts';
import { counter, section } from '../support.ts';

export function runMorphSuite(): number {
  section('raster: morphology');
  const { say, bad } = counter();

  const dot = maskOf(['.....', '.....', '..#..', '.....', '.....']);
  const corner = maskOf(['#....', '.....', '.....']);
  const d = dilate(dot, 3);
  const dc = dilate(corner, 3);
  say(
    'MP01_DILATE_3X3_GROWS_A_DOT_TO_NINE_AND_A_CORNER_DOT_TO_FOUR',
    sameRows(d, ['.....', '.###.', '.###.', '.###.', '.....']) && sameRows(dc, ['##...', '##...', '.....']),
    `dot -> ${rowsOf(d).join('/')}; corner dot -> ${rowsOf(dc).join('/')}`,
    "the corner case is cv2's border: outside the image is not in the window, so it neither adds pixels nor wraps",
  );

  const full = maskOf(['###', '###', '###']);
  const holed = maskOf(['###', '#.#', '###']);
  const ef = erode(full, 3);
  const eh = erode(holed, 3);
  say(
    'MP02_ERODE_KEEPS_A_FULL_IMAGE_AND_ONE_HOLE_CLEARS_ITS_WINDOW',
    sameRows(ef, ['###', '###', '###']) && sameRows(eh, ['...', '...', '...']),
    `a full 3x3 eroded by 3x3 -> ${rowsOf(ef).join('/')}; the same with its centre cleared -> ${rowsOf(eh).join('/')}`,
    'the first half is the border rule again, on erosion: an eroder that treated outside as empty would clear the whole image',
  );

  const one = maskOf(['.....', '..#..']);
  const even = dilate(one, 2, 1);
  say(
    'MP03_AN_EVEN_KERNEL_IS_ANCHORED_AT_HALF_ITS_WIDTH',
    sameRows(even, ['.....', '..##.']),
    `a dot at x=2 dilated by a 2x1 kernel -> ${rowsOf(even).join('/')}; cv2 anchors at floor(k/2), so the window is [x-1, x] and x=2 and x=3 light`,
    'the reference uses odd kernels, but a centred-looking assumption on an even one shifts a mask by a pixel with nothing going red',
  );

  const gap = maskOf(['.........', '.........', '..##.##..', '.........', '.........']);
  const closed = morphClose(gap, 3);
  const block = maskOf(['.....', '.###.', '.###.', '.###.', '.....']);
  const grad = morphGradient(block, 3);
  say(
    'MP04_CLOSE_BRIDGES_A_ONE_PIXEL_GAP_AND_GRADIENT_IS_THE_RING',
    sameRows(closed, ['.........', '.........', '..#####..', '.........', '.........']) && sameRows(grad, ['#####', '#####', '##.##', '#####', '#####']),
    `close -> ${rowsOf(closed).join('/')}; gradient of a 3x3 block -> ${rowsOf(grad).join('/')}`,
    'MORPH_CLOSE fills the isolated refusals inside an accepted area in the reference assembler, and MORPH_GRADIENT draws the outlines the proposer checks',
  );

  const ring = maskOf(['#####', '#...#', '#...#', '#...#', '#####']);
  const diag = maskOf(['####.', '#..#.', '#..#.', '###..', '.....']);
  const open = maskOf(['#####', '#...#', '#....', '#...#', '#####']);
  const fr = fillHoles(ring);
  const fd = fillHoles(diag);
  const fo = fillHoles(open);
  say(
    'MP05_FILL_HOLES_FILLS_A_RING_AND_A_DIAGONAL_POCKET_BUT_NOT_A_SIDE_GAP',
    sameRows(fr, ['#####', '#####', '#####', '#####', '#####']) && sameRows(fd, ['####.', '####.', '####.', '###..', '.....']) && sameRows(fo, rowsOf(open)),
    `ring -> ${rowsOf(fr).join('/')}; a pocket open only diagonally -> ${rowsOf(fd).join('/')}; a ring open on a side -> ${rowsOf(fo).join('/')}`,
    'scipy.ndimage.binary_fill_holes floods the background through 4-connected neighbours, so a diagonal leak is still a hole; the side gap is the negative control',
  );
  return bad();
}
