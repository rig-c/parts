import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import { makeInputs, squarePad } from '../../src/inputs.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { px } from '../raster-fixtures.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;
type RunCli = (args: string[]) => { status: number; out: string };

function runInputsSuite(refusals: Refusals, codes: Codes, runCli: RunCli): number {
  section('inputs: the two images See-through is fed');
  const { say, bad } = counter();
  // a 6x10 painting whose every pixel is distinct, so any shift or crop is visible
  const painting = newRaster(6, 10);
  for (let i = 0; i < 60; i++) painting.data.set([i * 4, 255 - i * 4, (i * 7) % 256, 255], i * 4);
  const cfg = (box?: [number, number, number, number]): Pick<CharacterConfig, 'seethrough'> => ({ seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, ...(box ? { head_box: box } : {}) } });
  const r = makeInputs(painting, cfg([1, 2, 5, 6]), 'painting');
  let placed = r.full.width === 10 && r.full.height === 10 && r.padLeft === 2;
  for (let y = 0; y < 10 && placed; y++) {
    for (let x = 0; x < 10; x++) {
      const want = x < 2 || x >= 8 ? [255, 255, 255, 255] : px(painting, x - 2, y);
      if (px(r.full, x, y).join(',') !== want.join(',')) placed = false;
    }
  }
  say(
    'IN01_THE_FULL_INPUT_IS_THE_PAINTING_CENTRED_ON_WHITE',
    placed,
    `6x10 -> ${r.full.width}x${r.full.height}, painting at x ${r.padLeft} (2 by hand), columns 0-1 and 8-9 white, every painting pixel where it was put`,
    "See-through pads with black, which reads as figure; the reference fed a white square with the painting at ((side - w) // 2, 0)",
  );
  const seven = newRaster(7, 10);
  seven.data.fill(255);
  const odd = makeInputs(seven, cfg(), 'odd');
  say(
    'IN02_AN_ODD_PAD_PUTS_THE_EXTRA_COLUMN_ON_THE_RIGHT',
    odd.padLeft === 1 && odd.full.width === 10 && odd.head === null,
    `7x10 -> pad ${odd.padLeft} left, ${odd.full.width - 7 - odd.padLeft} right; no head box, so no head input (${odd.head === null ? 'none' : 'one'})`,
    "the reference's `(side - w) // 2` floors, so a one-pixel disagreement here would shift the whole full run against proposeHeadBox's mapping",
  );
  let cropped = r.head !== null && r.head.width === 4 && r.head.height === 4;
  for (let y = 0; y < 4 && cropped; y++) for (let x = 0; x < 4; x++) if (px(r.head!, x, y).join(',') !== px(painting, 1 + x, 2 + y).join(',')) cropped = false;
  say(
    'IN03_THE_HEAD_INPUT_IS_THE_HEAD_BOX_AT_ITS_EXACT_SIZE',
    cropped,
    `head_box [1, 2, 5, 6] -> ${r.head?.width}x${r.head?.height}, every pixel the painting's at (1 + x, 2 + y)`,
    'the head run is See-through at a higher resolution on this crop; a resampled or shifted crop would move every head part',
  );
  const glass = newRaster(6, 10);
  glass.data.fill(255);
  glass.data[4 * 13 + 3] = 128;
  const translucent = refusals(() => makeInputs(glass, cfg(), 'glass.png'));
  const outside = refusals(() => makeInputs(painting, cfg([3, 4, 9, 10]), 'painting'));
  const square = refusals(() => parseConfig({ ...minimalConfig(), seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, head_box: [0, 0, 4, 5] } }));
  say(
    'IN04_A_TRANSLUCENT_PAINTING_AND_A_BOX_OUTSIDE_OR_NOT_SQUARE_ARE_REFUSED',
    translucent?.problems[0]?.code === 'INPUTS_PAINTING_OPAQUE' &&
      translucent.problems[0].detail.includes('1 pixel(s)') &&
      outside?.problems[0]?.code === 'INPUTS_HEAD_BOX_INSIDE' &&
      square?.problems.some((p) => p.code === 'CONFIG_HEAD_BOX_SQUARE') === true,
    `one alpha-128 pixel -> ${translucent?.problems[0]?.detail ?? 'nothing'}; [3, 4, 9, 10] on 6x10 -> ${codes(outside)}; 4x5 box -> ${codes(square)}`,
    'the reference dropped alpha and scaled a non-square box by its width, each silently (a landscape painting, which it top-aligned, is padded vertically now: IN07)',
  );

  // Issue #78: a landscape painting is padded top and bottom, as a portrait one is left and right.
  // 10x6, every pixel distinct: side max(10, 6) = 10, top floor((10 - 6) / 2) = 2, bottom 10 - 6 - 2 = 2, left 0.
  const wide = newRaster(10, 6);
  for (let i = 0; i < 60; i++) wide.data.set([i * 4, 255 - i * 4, (i * 7) % 256, 255], i * 4);
  /** Whether `full` is white everywhere except `src`, placed whole at (left, top). */
  const placedAt = (full: Raster, src: Raster, left: number, top: number): boolean => {
    for (let y = 0; y < full.height; y++) {
      for (let x = 0; x < full.width; x++) {
        const inside = x >= left && x < left + src.width && y >= top && y < top + src.height;
        if (px(full, x, y).join(',') !== (inside ? px(src, x - left, y - top) : [255, 255, 255, 255]).join(',')) return false;
      }
    }
    return true;
  };
  const l = makeInputs(wide, cfg([3, 1, 7, 5]), 'wide.png');
  // The planted input: the reference's paste at ((side - w) // 2, 0), the painting on the square's top rows.
  const topAligned = newRaster(10, 10);
  topAligned.data.fill(255);
  topAligned.data.set(wide.data, 0);
  let wideHead = l.head !== null && l.head.width === 4 && l.head.height === 4;
  for (let y = 0; y < 4 && wideHead; y++) for (let x = 0; x < 4; x++) if (px(l.head!, x, y).join(',') !== px(wide, 3 + x, 1 + y).join(',')) wideHead = false;
  say(
    'IN07_A_LANDSCAPE_PAINTING_IS_CENTRED_ON_WHITE_VERTICALLY',
    l.full.width === 10 && l.full.height === 10 && l.padTop === 2 && l.padLeft === 0 && placedAt(l.full, wide, 0, 2) && !placedAt(topAligned, wide, 0, 2) && wideHead,
    `10x6 -> ${l.full.width}x${l.full.height}, painting at x ${l.padLeft}, y ${l.padTop} (0 and 2 by hand), rows 0-1 and 8-9 white: ${placedAt(l.full, wide, 0, 2)}; ` +
      `the reference's top-aligned paste read the same way: ${placedAt(topAligned, wide, 0, 2)}; head_box [3, 1, 7, 5] is the painting's own pixels at (3 + x, 1 + y): ${wideHead}`,
    'the full run is centred on the square either way, so See-through sees white on both sides of the figure; the head crop is cut from the painting, never from the square',
  );
  const tall7 = newRaster(10, 7);
  for (let i = 0; i < 70; i++) tall7.data.set([i * 3, 255 - i * 3, (i * 5) % 256, 255], i * 4);
  const oddTop = makeInputs(tall7, cfg(), 'odd-wide');
  say(
    'IN08_AN_ODD_VERTICAL_PAD_PUTS_THE_EXTRA_ROW_AT_THE_BOTTOM',
    oddTop.padTop === 1 && oddTop.padLeft === 0 && oddTop.full.height === 10 && placedAt(oddTop.full, tall7, 0, 1) && !placedAt(oddTop.full, tall7, 0, 2),
    `10x7 -> pad ${oddTop.padTop} top, ${oddTop.full.height - 7 - oddTop.padTop} bottom (floor(3 / 2) = 1 and 2 by hand); the painting read one row lower: ${placedAt(oddTop.full, tall7, 0, 2)}`,
    "the vertical margin floors as the horizontal one does, so proposeHeadBox and assemble, which take it from the same squarePad, agree with the image to the pixel",
  );
  // squarePad over every size 1..12 x 1..12, against its definition: side max(w, h), one margin 0,
  // the other floor((side - dim) / 2). The planted mutant is the derivation with w and h swapped.
  const sizes: Array<[number, number]> = [];
  for (let w = 1; w <= 12; w++) for (let h = 1; h <= 12; h++) sizes.push([w, h]);
  const byDefinition = (pad: { side: number; left: number; top: number }, w: number, h: number): boolean =>
    pad.side === Math.max(w, h) && pad.left === Math.floor((pad.side - w) / 2) && pad.top === Math.floor((pad.side - h) / 2) && (pad.left === 0 || pad.top === 0);
  const wrongPads = sizes.filter(([w, h]) => !byDefinition(squarePad(w, h), w, h));
  const swappedWrong = sizes.filter(([w, h]) => !byDefinition(squarePad(h, w), w, h));
  // A portrait painting's margins are the pre-#78 derivation's: top 0, left floor((h - w) / 2) on a square of side h.
  const portraitMoved = sizes.filter(([w, h]) => w <= h).filter(([w, h]) => {
    const q = squarePad(w, h);
    return q.side !== h || q.top !== 0 || q.left !== Math.floor((h - w) / 2);
  });
  say(
    'IN09_SQUARE_PAD_IS_ITS_DEFINITION_AND_A_PORTRAIT_PAINTING_S_IS_UNCHANGED',
    wrongPads.length === 0 && swappedWrong.length > 0 && portraitMoved.length === 0,
    `${sizes.length} sizes: ${wrongPads.length} off the definition; ${sizes.filter(([w, h]) => w <= h).length} portrait or square ones whose margins differ from the pre-#78 ones: ${portraitMoved.length}; ` +
      `the planted mutant (w and h swapped) is off on ${swappedWrong.length}`,
    'one derivation is read by inputs, proposeHeadBox and assemble; a portrait painting must keep the margins the reference measured against (the inputs-examples suite holds the bytes)',
  );

  const dir = temp('inputs');
  try {
    const src = join(dir, 'painting.png');
    writeFileSync(src, encodePngBytes(painting));
    const c = { ...minimalConfig(), seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, head_box: [1, 2, 5, 6] } };
    writeFileSync(join(dir, 'config.json'), JSON.stringify(c));
    const run = runCli(['inputs', '--source', src, '--config', join(dir, 'config.json'), '--out', join(dir, 'out')]);
    const full = existsSync(join(dir, 'out', 'st_input_full.png')) ? readPng(join(dir, 'out', 'st_input_full.png')) : null;
    const head = existsSync(join(dir, 'out', 'st_input_head.png')) ? readPng(join(dir, 'out', 'st_input_head.png')) : null;
    const same = (a: Raster | null, b: Raster | null): boolean => a !== null && b !== null && a.width === b.width && a.data.every((v, i) => v === b.data[i]);
    const wideSrc = join(dir, 'wide.png');
    writeFileSync(wideSrc, encodePngBytes(wide));
    const wideRun = runCli(['inputs', '--source', wideSrc, '--config', join(dir, 'config.json'), '--out', join(dir, 'wide')]);
    const wideFull = existsSync(join(dir, 'wide', 'st_input_full.png')) ? readPng(join(dir, 'wide', 'st_input_full.png')) : null;
    const wideLine = 'st_input_full.png 10x10: the painting at y 2, white above and below (2 + 2 px)';
    const portraitLine = 'st_input_full.png 10x10: the painting at x 2, white either side (2 + 2 px)';
    say(
      'IN10_THE_CLI_CUTS_A_LANDSCAPE_PAINTING_AND_SAYS_WHERE_IT_SITS',
      wideRun.status === 0 && same(wideFull, makeInputs(wide, cfg([1, 2, 5, 6]), 'wide.png').full) && wideRun.out.includes(wideLine) && !wideRun.out.includes('at x ') && run.out.includes(portraitLine),
      `10x6 -> exit ${wideRun.status}, st_input_full ${wideFull === null ? 'absent' : `${wideFull.width}x${wideFull.height}`}; says "${wideLine}": ${wideRun.out.includes(wideLine)}; the 6x10 run still says "${portraitLine}": ${run.out.includes(portraitLine)}`,
      'the line is how an agent learns where the painting sits on the square it hands See-through; a landscape painting was refused here before issue #78',
    );
    say(
      'IN05_THE_CLI_WRITES_BOTH_INPUTS_AND_SAYS_WHAT_IT_WROTE',
      run.status === 0 && same(full, r.full) && same(head, r.head) && run.out.includes('st_input_full.png 10x10') && run.out.includes('st_input_head.png 4x4'),
      `exit ${run.status}; st_input_full ${full === null ? 'absent' : `${full.width}x${full.height}`}, st_input_head ${head === null ? 'absent' : `${head.width}x${head.height}`}, both equal to makeInputs'`,
      'the command is what an agent runs; the file it writes is the one the See-through run is fed',
    );

    // A new character's config at the first `inputs` call: no plan, bones, meshes, regions or motion, and no head box yet.
    const seethrough = { resolution: 1024, steps: 30, seed: 42, offload: true };
    const fresh = { key: 'fresh', seethrough, assemble: { rig_scale: 0.5 } };
    const write = (name: string, cfgObj: unknown): string => {
      const at = join(dir, name);
      writeFileSync(at, JSON.stringify(cfgObj));
      return at;
    };
    const first = runCli(['inputs', '--source', src, '--config', write('fresh.json', fresh), '--out', join(dir, 'fresh1')]);
    const firstFiles = existsSync(join(dir, 'fresh1')) ? readdirSync(join(dir, 'fresh1')).sort() : [];
    const second = runCli(['inputs', '--source', src, '--config', write('fresh_box.json', { ...fresh, seethrough: { ...seethrough, head_box: [1, 2, 5, 6] } }), '--out', join(dir, 'fresh2')]);
    const secondFiles = existsSync(join(dir, 'fresh2')) ? readdirSync(join(dir, 'fresh2')).sort() : [];
    const rigRun = runCli(['rig', '--config', join(dir, 'fresh_box.json'), '--parts', dir, '--out', join(dir, 'fresh_rig')]);
    const rigNamed = ['config.bones', 'config.meshes', 'config.regions', 'config.motion', 'config.assemble.plan'].every((f) => rigRun.out.includes(`FAIL  CONFIG_FIELD_PRESENT: ${f} `));
    const retired = runCli(['inputs', '--source', src, '--config', write('retired.json', { ...fresh, generation: { character_file: 'elsewhere.json' } }), '--out', join(dir, 'fresh3')]);
    const unknown = runCli(['inputs', '--source', src, '--config', write('unknown.json', { ...fresh, status: 'draft' }), '--out', join(dir, 'fresh4')]);
    say(
      'IN06_A_NEW_CHARACTER_CONFIG_PASSES_INPUTS_HEAD_BOX_OPTIONAL_AND_THE_FULL_LOADER_STILL_REFUSES_IT_FOR_RIG',
      first.status === 0 &&
        firstFiles.join(',') === 'st_input_full.png' &&
        second.status === 0 &&
        secondFiles.join(',') === 'st_input_full.png,st_input_head.png' &&
        rigRun.status === 1 &&
        rigNamed &&
        !existsSync(join(dir, 'fresh_rig')) &&
        retired.status === 1 &&
        retired.out.includes('FAIL  CONFIG_KEY_RETIRED: config.generation.character_file') &&
        unknown.status === 1 &&
        unknown.out.includes('FAIL  CONFIG_KEY_KNOWN: config.status'),
      `key + seethrough + assemble.rig_scale -> exit ${first.status}, wrote [${firstFiles.join(', ')}]; with head_box -> exit ${second.status}, wrote [${secondFiles.join(', ')}]; ` +
        `the same config to rig -> exit ${rigRun.status}, all five sections named: ${rigNamed}; generation.character_file -> exit ${retired.status}; an unknown "status" -> exit ${unknown.status}`,
      'inputs runs before the plan and the bones exist, so it reads through the partial entry point; that door narrows what is required, never what is known — the full loader still stands in front of rig',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runInputsSuite };
