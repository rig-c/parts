import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANVAS, flatName, layerRaster, WRAPPER_LAYERS, type writePsdFixture as writePsd, type writeWrapperFixture as writeWrapper } from '../../fixtures/synthetic.ts';
import type { PartsError } from '../../src/errors.ts';
import { exportLayers, layerSetDiff, readPsdLayers, readWrapperLayers } from '../../src/layers.ts';
import { encodePngBytes, readPng } from '../../src/raster/index.ts';
import { AUTHOR_LABEL_RULE, HIDDEN_NAME_RULE } from '../../src/tags.ts';
import { runAuthoredUnitDepthChecks } from '../../tools/check_authored_unit_depth.ts';
import { runDepthSheetChecks } from '../../tools/check_depthsheets.ts';
import { runLayerBoundsChecks } from '../../tools/check_layer_bounds.ts';
import { runNeckDraftChecks } from '../../tools/check_neck_draft.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;

function runWrapperSuite(
  writeWrapperFixture: typeof writeWrapper,
  writePsdFixture: typeof writePsd,
  refusals: Refusals,
  codes: Codes,
): number {
  section('layers: the ComfyUI wrapper form');
  const { say, bad } = counter();
  const dirs: string[] = [];
  const fresh = (label: string): string => {
    const d = temp(label);
    dirs.push(d);
    return d;
  };
  try {
    runNeckDraftChecks(fresh('neck-draft'), (name, ok, detail) => say(name, ok, detail, 'public registered collar strip, explicit body-turn context and real config/source readers'));
    runDepthSheetChecks(fresh('depth-sheets'), (name, ok, detail) => say(name, ok, detail, 'independent authored scalar grids; #773 input/ref contract, no production geometry claim'));
    runAuthoredUnitDepthChecks(fresh('authored-unit-depth'), (name, ok, detail) => say(name, ok, detail, 'explicit unit declarations only; actual under-art assembly and scalar refusal controls'));
    runLayerBoundsChecks(fresh('layer-bounds'), (name, ok, detail) => say(name, ok, detail, 'original alpha > 8, input-canvas offsets and the existing body group; analytical controls before acceptance measurements'));
    const dir = fresh('wrapper');
    writeWrapperFixture(dir);
    const set = readWrapperLayers(dir);
    {
      const nested = join(fresh('wrapper-input'), 'nested');
      writeWrapperFixture(nested);
      const manifestFile = join(nested, 'layers.json');
      const original = readFileSync(manifestFile, 'utf8');
      const manifest = JSON.parse(original) as { width?: number; layers: { filename: string }[] };
      const normal = readWrapperLayers(nested);
      const missingWidth = JSON.parse(original) as { width?: number };
      delete missingWidth.width;
      writeFileSync(manifestFile, JSON.stringify(missingWidth));
      const priorWidth = Object.getOwnPropertyDescriptor(Object.prototype, 'width');
      let inheritedWidth: PartsError | null;
      try {
        Object.defineProperty(Object.prototype, 'width', { configurable: true, writable: true, value: normal.canvas.w });
        inheritedWidth = refusals(() => readWrapperLayers(nested));
      } finally {
        if (priorWidth) Object.defineProperty(Object.prototype, 'width', priorWidth);
        else Reflect.deleteProperty(Object.prototype, 'width');
      }
      const missingFilename = JSON.parse(original) as { layers: { filename?: string }[] };
      delete missingFilename.layers[0].filename;
      writeFileSync(manifestFile, JSON.stringify(missingFilename));
      const priorFilename = Object.getOwnPropertyDescriptor(Object.prototype, 'filename');
      let inheritedFilename: PartsError | null;
      try {
        Object.defineProperty(Object.prototype, 'filename', { configurable: true, writable: true, value: manifest.layers[0].filename });
        inheritedFilename = refusals(() => readWrapperLayers(nested));
      } finally {
        if (priorFilename) Object.defineProperty(Object.prototype, 'filename', priorFilename);
        else Reflect.deleteProperty(Object.prototype, 'filename');
      }
      say('LW1811_WRAPPER_OWNS_WIDTH_AND_FILENAME',
        normal.layers.length === WRAPPER_LAYERS.length &&
          inheritedWidth?.problems.some(p => p.code === 'LAYERS_FIELD_PRESENT' && p.object.endsWith('field "width"')) === true &&
          inheritedFilename?.problems.some(p => p.code === 'LAYERS_FIELD_PRESENT' && p.object.endsWith('field "filename"')) === true,
        `valid ${normal.layers.length}, inherited width ${codes(inheritedWidth)}, inherited filename ${codes(inheritedFilename)}`,
        'same width or filename on Object.prototype cannot supply missing manifest fields');
    }
    {
      const input = fresh('wrapper-bounds');
      writeWrapperFixture(input);
      const path = join(input, 'layers.json');
      const original = readFileSync(path, 'utf8');
      const manifest = JSON.parse(original) as { width: number; height: number; layers: { filename: string }[] };
      const good = readWrapperLayers(input);
      writeFileSync(path, JSON.stringify({ ...manifest, width: 2 ** 53, height: 2 ** 53 }));
      const unsafe = refusals(() => readWrapperLayers(input));
      writeFileSync(path, JSON.stringify({ ...manifest, width: 'overflow' }).replace('"overflow"', '1e999'));
      const overflow = refusals(() => readWrapperLayers(input));
      say('LW1839_CANVAS_DIMENSIONS_ARE_EXACT',
        good.canvas.w === manifest.width && good.canvas.h === manifest.height &&
          ['width', 'height'].every(key => unsafe?.problems.some(p => p.code === 'LAYERS_FIELD_PRESENT' && p.object.endsWith(`field "${key}"`) && p.detail.includes(String(Number.MAX_SAFE_INTEGER)))) &&
          overflow?.problems.some(p => p.code === 'LAYERS_FIELD_PRESENT' && p.object.endsWith('field "width"')) === true,
        `unsafe ${codes(unsafe)}, overflow ${codes(overflow)}`,
        'adjacent integers above the safe range can read as the same dimension; JSON numeric overflow is not a dimension');
      manifest.layers[0].filename = '.';
      writeFileSync(path, JSON.stringify(manifest));
      const directory = refusals(() => readWrapperLayers(input));
      say('LW1839_UNREADABLE_PNG_NAMES_THE_LAYER',
        good.layers.length === WRAPPER_LAYERS.length &&
          directory?.problems.some(p => p.code === 'LAYERS_PNG_DECODES' && p.object === `layer "${WRAPPER_LAYERS[0].name}"` && p.detail.includes(input)) === true,
        codes(directory), 'a directory exists but cannot supply PNG bytes');
    }
    const order = set.layers.map((l) => l.name).join(' < ');
    const opaque = set.layers.map((l) => `${l.name}=${l.opaquePx}`).join(', ');
    const counts = WRAPPER_LAYERS.every((f) => set.layers.find((l) => l.name === f.name)?.opaquePx === f.painted);
    const boxes = WRAPPER_LAYERS.every((f) => {
      const l = set.layers.find((x) => x.name === f.name);
      return l !== undefined && l.left === f.left && l.top === f.top && l.right === f.left + f.width && l.bottom === f.top + f.height;
    });
    say(
      'LW01_A_WRAPPER_DIRECTORY_READS_IN_DRAW_ORDER_WITH_ITS_OWN_COUNTS',
      set.canvas.w === CANVAS.w && set.canvas.h === CANVAS.h && order === 'neckwear < back hair < face < eyebrow-l < eyebrow-r' && counts && boxes,
      `canvas ${set.canvas.w}x${set.canvas.h}; ${order}; opaque ${opaque}`,
      'draw order is descending depth_median with ties kept in manifest order (the brows tie, and eyebrow-l is listed first); both PNG layouts — flat and parts/<name>.png — are read',
    );

    const missing = fresh('wrapper-missing');
    writeWrapperFixture(missing);
    rmSync(join(missing, flatName('eyebrow-r')));
    const e1 = refusals(() => readWrapperLayers(missing));
    const p1 = e1?.problems[0];
    say(
      'LW02_A_MISSING_PNG_IS_REFUSED_NAMING_THE_LAYER_AND_BOTH_PLACES_LOOKED',
      e1 !== null && e1.problems.length === 1 && p1?.code === 'LAYERS_PNG_PRESENT' && p1.object === 'layer "eyebrow-r"' && p1.detail.includes(join('parts', 'eyebrow-r.png')),
      `one PNG deleted -> ${codes(e1)}: ${p1?.detail ?? ''}`,
      'the reference sheet skipped a missing PNG in silence; here a missing layer is a named refusal before any stage reads it',
    );

    const unknown = fresh('wrapper-tag');
    writeWrapperFixture(unknown, [
      { ...WRAPPER_LAYERS[0], name: 'hair' },
      { ...WRAPPER_LAYERS[1], name: 'topwear-l' },
      { ...WRAPPER_LAYERS[3], name: 'eyebrow-r' },
    ]);
    const e2 = refusals(() => readWrapperLayers(unknown));
    const tagged = e2?.problems.filter((p) => p.code === 'LAYERS_TAG_KNOWN').map((p) => p.object) ?? [];
    say(
      'LW03_AN_UNKNOWN_TAG_AND_A_SIDE_ON_AN_UNSPLIT_TAG_ARE_REFUSED_BY_NAME',
      tagged.join(',') === 'layer "hair",layer "topwear-l"' && e2?.problems.length === 2,
      `"hair" (the older v2 vocabulary's single hair tag), "topwear-l" and "eyebrow-r" -> ${codes(e2)}`,
      'v3 splits hair into front and back, and upstream splits only six tags into sides; mapping either would be a guess, while eyebrow-r is the negative control that a real split tag passes',
    );

    const wrong = fresh('wrapper-faults');
    writeWrapperFixture(wrong);
    const manifestPath = join(wrong, 'layers.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { layers: Array<Record<string, unknown>> };
    manifest.layers[0].right = (manifest.layers[0].right as number) + 1;
    manifest.layers[1].surprise = true;
    delete manifest.layers[2].depth_median;
    manifest.layers[3].name = 'eyebrow-l';
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const e3 = refusals(() => readWrapperLayers(wrong));
    const got = new Set(e3?.problems.map((p) => p.code) ?? []);
    say(
      'LW04_FOUR_PLANTED_FAULTS_ARE_FOUR_NAMED_REFUSALS_IN_ONE_RUN',
      e3 !== null && e3.problems.length === 4 && ['LAYERS_PNG_MATCHES_BBOX', 'LAYERS_KEY_KNOWN', 'LAYERS_FIELD_PRESENT', 'LAYERS_NAME_UNIQUE'].every((c) => got.has(c)),
      `a box one pixel wider than its PNG, an unknown key, a missing depth_median and a duplicate name -> ${e3?.problems.length ?? 0} refusal(s): ${codes(e3)}`,
      'a reader that stopped at the first problem would make an agent fix one thing per run; one run names all four',
    );

    const both = fresh('wrapper-both');
    writeWrapperFixture(both);
    writeFileSync(join(both, 'parts', 'eyebrow-l.png'), encodePngBytes(layerRaster({ ...WRAPPER_LAYERS[1], painted: 1 })));
    const e4 = refusals(() => readWrapperLayers(both));
    say(
      'LW05_TWO_DIFFERENT_PNGS_FOR_ONE_LAYER_ARE_REFUSED_NOT_PICKED',
      e4 !== null && e4.problems.length === 1 && e4.problems[0].code === 'LAYERS_PNG_UNAMBIGUOUS',
      `eyebrow-l present flat AND under parts/ with different bytes -> ${codes(e4)}`,
      'two layouts are supported; when both answer differently, choosing one would be a guess',
    );

    // LW125 — issue #256: a layer the author made is named `author:<label>` and read with group "author" and
    // no v3 base, at its place in the depth order like any layer; an `author:` name whose label could not be a
    // part name, and a bare word, are refused by name — the first saying what the label must be, the second
    // naming the author form beside the v3 tags.
    const authored = fresh('wrapper-author');
    writeWrapperFixture(authored, [...WRAPPER_LAYERS, { ...WRAPPER_LAYERS[1], name: 'author:hand', depth: 0.3, layout: 'flat' }]);
    const aset = readWrapperLayers(authored);
    const hand = aset.layers.find((l) => l.name === 'author:hand');
    const aorder = aset.layers.map((l) => l.name).join(' < ');
    const badAuthor = fresh('wrapper-author-bad');
    writeWrapperFixture(badAuthor, [
      { ...WRAPPER_LAYERS[0], name: 'author:', layout: 'flat' },
      { ...WRAPPER_LAYERS[1], name: 'author: hand', layout: 'flat' },
      { ...WRAPPER_LAYERS[3], name: 'hand', layout: 'flat' },
    ]);
    const e125 = refusals(() => readWrapperLayers(badAuthor));
    const d125 = (object: string): string => e125?.problems.find((p) => p.code === 'LAYERS_TAG_KNOWN' && p.object === object)?.detail ?? '';
    say(
      'LW125_AN_AUTHOR_MADE_LAYER_READS_WITH_GROUP_AUTHOR_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
      hand !== undefined &&
        hand.tag.group === 'author' &&
        !('base' in hand.tag) &&
        aorder === 'neckwear < back hair < face < author:hand < eyebrow-l < eyebrow-r' &&
        e125 !== null &&
        e125.problems.length === 3 &&
        d125('layer "author:"') === `is an author-made layer's name with the label ""; ${AUTHOR_LABEL_RULE} is required after "author:"` &&
        d125('layer "author: hand"').startsWith('is an author-made layer\'s name with the label " hand"') &&
        d125('layer "hand"').endsWith(', or "author:<label>" for a layer the author made'),
      `author:hand at depth 0.3 -> group ${hand?.tag.group ?? 'not read'}, order ${aorder}; "author:", "author: hand", "hand" -> ${codes(e125)}`,
      'issue #256: an author who splits a layer by hand had no tag to give it, so a consumer borrowed tail and wings; the author form is read as what it is, and a label that is no part name is refused, not trimmed into one',
    );

    // LW126 — issue #359: a wrapper manifest with depth_median null on every drawn layer reads in the manifest's own
    // order (no depth invented, every depth null); a mix of numbers and null is refused once, naming the null ones; a
    // hidden-art layer reads apart from the drawn ones, and one carrying a number, one whose layer the manifest does not
    // hold, and one whose name before ":hidden" is no layer name are each refused by name.
    const nulled = (dir: string, edit: (layers: Array<Record<string, unknown>>) => void): void => {
      const mp = join(dir, 'layers.json');
      const m = JSON.parse(readFileSync(mp, 'utf8')) as { layers: Array<Record<string, unknown>> };
      edit(m.layers);
      writeFileSync(mp, JSON.stringify(m));
    };
    const noDepth = fresh('wrapper-no-depth');
    writeWrapperFixture(noDepth, [...WRAPPER_LAYERS, { ...WRAPPER_LAYERS[0], name: 'face:hidden', layout: 'flat', painted: 40 }]);
    nulled(noDepth, (ls) => {
      for (const l of ls) l.depth_median = null;
    });
    const nset = readWrapperLayers(noDepth);
    const norder = nset.layers.map((l) => l.name).join(' < ');
    const mixed = fresh('wrapper-mixed-depth');
    writeWrapperFixture(mixed);
    nulled(mixed, (ls) => {
      ls[1].depth_median = null;
      ls[3].depth_median = null;
    });
    const eMixed = refusals(() => readWrapperLayers(mixed));
    const badHidden = fresh('wrapper-hidden-bad');
    writeWrapperFixture(badHidden, [
      ...WRAPPER_LAYERS,
      { ...WRAPPER_LAYERS[0], name: 'face:hidden', layout: 'flat' },
      { ...WRAPPER_LAYERS[0], name: 'topwear:hidden', layout: 'flat' },
      { ...WRAPPER_LAYERS[0], name: 'hair:hidden', layout: 'flat' },
    ]);
    nulled(badHidden, (ls) => {
      ls[6].depth_median = null;
    });
    const eHidden = refusals(() => readWrapperLayers(badHidden));
    const hp = (code: string): string => eHidden?.problems.filter((q) => q.code === code).map((q) => `${q.object}: ${q.detail}`).join(' | ') ?? '';
    say(
      'LW126_NULL_DEPTH_ON_EVERY_LAYER_READS_IN_MANIFEST_ORDER_A_MIX_IS_REFUSED_AND_HIDDEN_ART_READS_APART',
      norder === 'face < eyebrow-l < back hair < eyebrow-r < neckwear' &&
        nset.layers.every((l) => l.depth === null) &&
        nset.hidden.length === 1 &&
        nset.hidden[0].of === 'face' &&
        nset.hidden[0].opaquePx === 40 &&
        eMixed?.problems.length === 1 &&
        eMixed.problems[0].code === 'LAYERS_DEPTH_ALL_OR_NONE' &&
        eMixed.problems[0].detail.startsWith('3 drawn layer(s) carry a depth_median and 2 carry null ("eyebrow-l", "eyebrow-r")') &&
        eHidden?.problems.length === 3 &&
        hp('LAYERS_HIDDEN_NO_DEPTH').startsWith('layer "face:hidden" field "depth_median": is 0.5; a hidden-art layer is never drawn') &&
        hp('LAYERS_HIDDEN_OF_PRESENT').startsWith('layer "topwear:hidden": is the hidden art of "topwear", and the input holds no drawn layer of that name') &&
        hp('LAYERS_TAG_KNOWN').startsWith(`layer "hair:hidden": is a hidden-art layer's name (issue #359) for "hair", which is no layer name; ${HIDDEN_NAME_RULE}`),
      `all null -> ${norder}, depth ${[...new Set(nset.layers.map((l) => String(l.depth)))].join(',')}, hidden ${nset.hidden.map((h) => `${h.name} of ${h.of} ${h.opaquePx} px`).join(', ')}; two of five null -> ${codes(eMixed)}: ${eMixed?.problems[0]?.detail.slice(0, 90) ?? ''}; a hidden layer with a depth, one of an absent layer, one of a name no tag -> ${codes(eHidden)}`,
      'issue #359: an export of a PSD has no depth, and the manifest\'s order is then its draw order exactly as a PSD\'s stacking is; a mix has no one order, so it is refused rather than ordered by a guess, and a hidden-art layer is never drawn, so it has no depth and must belong to a drawn layer',
    );

    // LW127 — issue #359: the export's round trip. A PSD with a group, an author-made layer and a hidden-art layer
    // switched off is exported; reading the directory back is the PSD's reading (canvas, every drawn layer's name, box,
    // depth and pixels in draw order, the hidden-art layer's), every depth null. Planted: one pixel changed in one
    // exported PNG is named by the diff; exporting into a directory that is not empty is refused and writes nothing.
    const psdDir = fresh('wrapper-export');
    const psdPath = join(psdDir, 'in.psd');
    writePsdFixture(psdPath, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: layerRaster(WRAPPER_LAYERS[2]) },
      { name: 'head parts', left: 0, top: 0, pixels: layerRaster(WRAPPER_LAYERS[0]), children: [{ name: 'face', left: 20, top: 8, pixels: layerRaster(WRAPPER_LAYERS[0]) }, { name: 'eyebrow-l', left: 34, top: 12, pixels: layerRaster(WRAPPER_LAYERS[1]) }] },
      { name: 'author:lock', left: 24, top: 12, pixels: layerRaster(WRAPPER_LAYERS[3]) },
      { name: 'face:hidden', left: 20, top: 30, pixels: layerRaster({ ...WRAPPER_LAYERS[1], painted: 9 }), hidden: true },
    ]);
    const psdSet = readPsdLayers(psdPath);
    const exp = join(psdDir, 'export');
    const written = exportLayers(psdSet, exp);
    const back = readWrapperLayers(exp);
    const roundTrip = layerSetDiff(psdSet, back);
    const xmanifest = JSON.parse(readFileSync(written.manifest, 'utf8')) as { layers: Array<{ name: string; filename: string; depth_median: unknown }> };
    const oldManifest = readFileSync(written.manifest);
    const source = { path: 'missing.psd', sha256: 'a'.repeat(64), format: 'psd', parts_version: '1.0.0', command: 'rig-parts layers --export' };
    const readSource = (block: unknown) => {
      writeFileSync(written.manifest, JSON.stringify({ ...xmanifest, source: block }));
      return readWrapperLayers(exp);
    };
    const unchanged = JSON.stringify(back) === JSON.stringify(readSource(source));
    const plants: Array<[unknown, string[]]> = [
      [null, ['source']],
      [[], ['source']],
      [{ ...source, path: 2, sha256: 'g'.repeat(64), extra: true }, ['source.path', 'source.sha256', 'source.extra']],
      [{ ...source, sha256: 'A'.repeat(64), format: 'png', parts_version: null, command: 'layers' }, ['source.sha256', 'source.format', 'source.parts_version', 'source.command']],
      [{ path: source.path, format: source.format, parts_version: source.parts_version, command: source.command }, ['source.sha256']],
    ];
    const rejected = plants.map(([block, fields]) => {
      const problems = refusals(() => readSource(block))?.problems ?? [];
      return problems.length === fields.length && fields.every((field) =>
        problems.some((p) => p.code === 'LAYERS_EXPORT_SOURCE' && p.object.endsWith(`field "${field}"`)));
    });
    writeFileSync(written.manifest, oldManifest);
    say(
      'LW1689_OPTIONAL_EXPORT_SOURCE_PRESERVES_THE_WRAPPER_READING_AND_REFUSES_BAD_FIELDS',
      !('source' in xmanifest) && roundTrip === null && unchanged && rejected.every(Boolean),
      `old manifest round trip ${roundTrip ?? 'equal'}; valid block yields the same reading ${unchanged}; named refusals ${rejected.filter(Boolean).length}/${plants.length}`,
      'issue #1689: the provenance is optional, is checked by field, and the recorded path need not exist to read the wrapper',
    );
    const brow = join(exp, xmanifest.layers.find((l) => l.name === 'eyebrow-l')?.filename ?? 'none');
    const browPx = readPng(brow);
    browPx.data[0] = browPx.data[0] === 0 ? 1 : 0;
    writeFileSync(brow, encodePngBytes(browPx));
    const planted = layerSetDiff(psdSet, readWrapperLayers(exp));
    const again = refusals(() => exportLayers(psdSet, exp));
    const files = readdirSync(exp).sort().join(',');
    say(
      'LW127_A_PSD_EXPORTED_AS_THE_WRAPPER_FORM_READS_BACK_EXACTLY_AND_A_CHANGED_PIXEL_OR_A_USED_DIRECTORY_IS_NAMED',
      roundTrip === null &&
        psdSet.layers.length === 4 &&
        psdSet.hidden.length === 1 &&
        xmanifest.layers.map((l) => l.filename).join(',') === '00_back_hair.png,01_face.png,02_eyebrow-l.png,03_author_lock.png,04_face_hidden.png' &&
        xmanifest.layers.every((l) => l.depth_median === null) &&
        planted === 'layer "eyebrow-l" pixels differ' &&
        again?.problems.length === 1 &&
        again.problems[0].code === 'LAYERS_EXPORT_DIR_EMPTY' &&
        files === '00_back_hair.png,01_face.png,02_eyebrow-l.png,03_author_lock.png,04_face_hidden.png,layers.json',
      `read back -> ${roundTrip ?? 'the same layers, boxes, depths and pixels'}; files ${xmanifest.layers.map((l) => l.filename).join(', ')}, depth ${[...new Set(xmanifest.layers.map((l) => String(l.depth_median)))].join(',')}; one pixel changed -> ${planted ?? 'NOT SEEN'}; exported again into it -> ${codes(again)}, files ${files}`,
      'issue #359: the folder of PNGs is the form an agent edits, so it must hold exactly what the PSD held — a reader of the export that saw anything else would correct a parse that never happened — and a directory left by an earlier export could hand the reader a stale file',
    );
  } finally {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
  return bad();
}

export { runWrapperSuite };
