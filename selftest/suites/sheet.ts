import { rmSync } from 'node:fs';
import { join } from 'node:path';
import type { PartsError } from '../../src/errors.ts';
import { type PartsFile, writeParts } from '../../src/parts.ts';
import { buildSheet, tileImage, tilesFrom } from '../../src/sheet.ts';
import { px, rgba } from '../raster-fixtures.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;

function runSheetSuite(refusals: Refusals, codes: Codes): number {
  section('sheet: the contact sheet');
  const { say, bad } = counter();
  const red = rgba(1, 1, [[255, 0, 0, 255]]);
  // cell 40: scale = min(36/1, 10/1) = 10, so a 10x10 image at ((40-10)/2, 2 + (40-30-10)/2) = (15, 2).
  const t = tileImage({ name: 'a', image: red, caption: 'b' }, 40);
  say(
    'SH01_A_ONE_PIXEL_LAYER_IS_ENLARGED_AND_PLACED_WHERE_THE_LAYOUT_SAYS',
    px(t, 15, 2).join(',') === '255,0,0,255' && px(t, 24, 11).join(',') === '255,0,0,255' && px(t, 14, 2).join(',') === '230,230,230,255' && px(t, 11, 2).join(',') === '200,200,200,255' && px(t, 25, 11)[0] !== 255,
    `in a 40 px cell the 1x1 red layer covers (15,2) to (24,11): ${px(t, 15, 2).join(',')} at (15,2); the checker beside it is ${px(t, 14, 2).join(',')} at (14,2), square (1,0) of 12 px, and ${px(t, 11, 2).join(',')} at (11,2), square (0,0)`,
    'the reference tile scales by min((cell-4)/w, (cell-30)/h), enlarging small layers; the image region of real layer tiles was measured identical to the reference tile() over 167,200 samples each',
  );

  const sheet = buildSheet(
    [
      { name: 'a', image: red },
      { name: 'b', image: red },
      { name: 'c', image: red },
    ],
    2,
    40,
  );
  say(
    'SH02_THREE_TILES_IN_TWO_COLUMNS_MAKE_A_TWO_BY_TWO_SHEET_WITH_A_WHITE_CELL',
    sheet.width === 80 && sheet.height === 80 && px(sheet, 60, 60).join(',') === '255,255,255,255',
    `${sheet.width}x${sheet.height}, the fourth cell ${px(sheet, 60, 60).join(',')}`,
    'the grid is ceil(tiles / cols) rows on a white sheet',
  );

  const dir = temp('sheet');
  try {
    const file: PartsFile = {
      rig_size: [8, 8],
      scale_rig_per_source: 1,
      parts: [{ name: 'face', from: 'head:face', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 }],
      ghost_px: {},
    };
    writeParts(join(dir, 'parts.json'), file);
    const e = refusals(() => tilesFrom(join(dir, 'parts.json')));
    say(
      'SH03_A_PART_WHOSE_PNG_IS_MISSING_IS_REFUSED_NOT_SKIPPED',
      e !== null && e.problems.length === 1 && e.problems[0].code === 'SHEET_PNG_PRESENT' && e.problems[0].object === 'part "face"',
      `parts.json naming a part with no parts/face.png -> ${codes(e)}`,
      'the reference sheet stepped past a missing PNG, which is a sheet that looks complete and is not',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runSheetSuite };
