import { diffComponentsCommand } from './diffcomponents.ts';
import { diffDraftsCommand } from './diffdrafts.ts';
import { externalReceipt } from './externalreceipt.ts';
import { writeEditedPart } from '../tools/edited-part-cli.ts';
import { replaceParts } from './replaceparts.ts';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { headGarmentOverlaps, headGarmentWarning, proposeFields } from './assemble.ts';
import { readSource } from './build.ts';
import { loadEarlyConfig } from './config.ts';
import { configWriteLines } from '../tools/configwrite.ts';
import { failLine, PartsError } from './errors.ts';
import { type Box } from './headbox.ts';
import { headCropPreflight, headCropPreflightLines } from './headcroppreflight.ts';
import { makeInputs } from './inputs.ts';
import { bodyCoreBox, bodyOpaqueBox, CORE_ALPHA, depthSkipLine, exportLayers, figuresPhrase, hiddenLayerLine, implausibleRules, layerCoreBox, layerFigures, layerOpaqueBox, type LayerSet, layerSetDiff, type OpaqueBox, OPAQUE_ALPHA_ABOVE, pct, readLayers, readLayersForExport, readWrapperLayers, ruleSummary, templateLayerNames, templatePsdBytes, times } from './layers.ts';
import { checkImageSize, choosePerson, loadKeypoints } from './keypoints.ts';
import { checkPainting, isPaintingForm, paintingFormOf } from './paintcheck.ts';
import { readPng, writePng } from './raster/png.ts';
import { buildSheet, defaultCaption, type Tile, tilesFrom } from './sheet.ts';
import { loadComparison, requiredProblems, structureLines } from './structure.ts';
import { authorLayerLine } from './tags.ts';
import { type CliArguments, parseCanvas } from './cli-arguments.ts';
import { EXIT_OK, EXIT_REFUSED, printRefusal, usage } from './cli-output.ts';

export function assetCommands(parsing: CliArguments, version: () => string) {
  const { TAKES, takesValued, notTaken, flags } = parsing;

  function cmdDiffComponents(args: string[]): number {
    const switches: readonly string[] = TAKES['diff-components'].switches;
    const seen = new Set<string>();
    for (let i = 0; i < args.length; i += 2) {
      if (switches.includes(args[i])) {
        if (seen.has(args[i])) return usage(`${args[i]} is given twice`);
        seen.add(args[i]);
        i--;
        continue;
      }
      if (!takesValued('diff-components', args[i])) return usage(notTaken('diff-components', args[i]));
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`diff-components ${args[i]} requires a value`);
    }
    try { diffComponentsCommand(args); return EXIT_OK; } catch (err) { return printRefusal(err); }
  }

  function cmdDiffDrafts(args: string[]): number {
    for (let i = 0; i < args.length; i += 2) {
      if (!takesValued('diff-drafts', args[i])) return usage(notTaken('diff-drafts', args[i]));
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`diff-drafts ${args[i]} requires a value`);
    }
    try { diffDraftsCommand(args); return EXIT_OK; } catch (err) { return printRefusal(err); }
  }

  /** `guide`: one argument, a rule name or a section; the slice printed, or the refusal. */

  function fixed(v: number | null): string {
    return v === null ? '-' : v.toFixed(4);
  }

  function printLayerTable(set: LayerSet): void {
    console.log(`rig-parts layers: ${set.form === 'wrapper' ? 'ComfyUI wrapper form' : 'PSD'}, ${set.source}`);
    console.log(`  canvas ${set.canvas.w}x${set.canvas.h}, ${set.layers.length} layer(s), back to front`);
    const figures = layerFigures(set);
    const rows = set.layers.map((l, i) => [
      String(l.drawOrder),
      l.name,
      l.tag.group,
      `${l.left},${l.top}`,
      `${l.right},${l.bottom}`,
      `${l.pixels.width}x${l.pixels.height}`,
      String(l.opaquePx),
      fixed(l.depth),
      pct(figures[i].translucent),
      pct(figures[i].background),
      times(figures[i].areaRatio),
    ]);
    const head = ['order', 'name', 'group', 'left,top', 'right,bottom', 'size', 'opaque_px', 'depth', 'translucent', 'background', 'area'];
    const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
    const line = (cells: string[]): string => `  ${cells.map((c, i) => c.padEnd(widths[i])).join('  ')}`.trimEnd();
    // Keep every legacy line byte-for-byte as a prefix; size the trailing fields separately.
    const legacy = [line(head), ...rows.map(line)];
    const legacyWidth = Math.max(...legacy.map(l => l.length));
    const drawn = `drawn(a>${OPAQUE_ALPHA_ABOVE})`;
    const opaque = `opaque(a>=${CORE_ALPHA})`;
    const boxes = set.layers.map(l => [layerOpaqueBox(l), layerCoreBox(l)] as const);
    const opaqueHead = [drawn, opaque].flatMap(label => [`${label}_left,top`, `${label}_right,bottom`, `${label}_size`]);
    const opaqueRows = boxes.map(pair => pair.flatMap(b => b === null ? ['none', 'none', 'none'] : [`${b.left},${b.top}`, `${b.right},${b.bottom}`, `${b.right - b.left}x${b.bottom - b.top}`]));
    const opaqueWidths = opaqueHead.map((h, i) => Math.max(h.length, ...opaqueRows.map(r => r[i].length)));
    for (const [i, cells] of [opaqueHead, ...opaqueRows].entries()) {
      console.log(`${legacy[i].padEnd(legacyWidth)}  ${cells.map((c, j) => c.padEnd(opaqueWidths[j])).join('  ')}`.trimEnd());
    }
    const painted = set.layers.filter((l) => l.opaquePx > 0).length;
    console.log(`  ${set.layers.length} layer(s): ${painted} with opaque pixels, ${set.layers.length - painted} with none`);
    console.log(`  source-alpha boxes: ${drawn}, ${opaque}; legacy opaque_px remains alpha > ${OPAQUE_ALPHA_ABOVE}; INPUT-CANVAS px; right/bottom exclusive`);
    for (const [i, [drawnBox, coreBox]] of boxes.entries()) {
      if (drawnBox === null) console.log(`  layer "${set.layers[i].name}": no ${drawn} box (no pixels with alpha > ${OPAQUE_ALPHA_ABOVE})`);
      if (coreBox === null) console.log(`  layer "${set.layers[i].name}": no ${opaque} box (no pixels with alpha >= ${CORE_ALPHA})${drawnBox === null ? '' : `; ${drawn} box is present`}`);
    }
    const bodyBounds = (body: OpaqueBox | null): string => body === null ? 'none; height unavailable INPUT-CANVAS px' : `${body.left},${body.top} to ${body.right},${body.bottom}; size ${body.right - body.left}x${body.bottom - body.top}; height ${body.bottom - body.top} INPUT-CANVAS px`;
    console.log(`  body-group union [${opaque}]: ${bodyBounds(bodyCoreBox(set))}; source alpha >= ${CORE_ALPHA} only, not an owned/eroded core or anatomical height`);
    console.log(`  body-group union [${drawn}]: ${bodyBounds(bodyOpaqueBox(set))}; source alpha > ${OPAQUE_ALPHA_ABOVE} only; not an anatomical height`);
    console.log('  body-group population: drawn group=body (includes hair/head/wings/objects; excludes face/headwear, author and hidden art); before cleanup, resampling or painting registration');
    // Issue #256: a layer the author made is said to be one, so it never reads as See-through's. None, no line.
    for (const l of set.layers) if (l.tag.group === 'author') console.log(`  ${authorLayerLine(l.name)}`);
    // Issue #359: a hidden-art layer is listed apart, never in the drawn table. None, no line.
    for (const h of set.hidden) console.log(`  ${hiddenLayerLine(h)}`);
    // Issue #359: an input with no depth is said once, with what reads depth and that it is skipped, never passed.
    if (set.layers.length > 0 && set.layers.every((l) => l.depth === null)) console.log(`  ${depthSkipLine(set)}`);
    // A reader refuses nothing on plausibility: it says what --propose-plan will leave out, and why.
    let warned = 0;
    for (const f of figures) {
      for (const rule of implausibleRules(f)) {
        console.log(`  WARN  ${rule}: layer "${f.name}" — ${figuresPhrase(f)}; ${ruleSummary(rule)} is required, so --propose-plan leaves it out`);
        warned++;
      }
    }
    console.log(`  ${warned} WARN line(s)`);
  }

  /**
   * `layers <path>` prints the table; `layers --export <dir> <path>` writes the
   * set as the wrapper form and reads it back (issue #359); `layers --template
   * <out.psd> --canvas <W>x<H>` writes the artist's template. One positional
   * path, except with --template, which reads nothing.
   */
  function cmdLayers(args: string[]): number {
    const flags = new Map<string, string>();
    const paths: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.startsWith('--')) {
        paths.push(a);
        continue;
      }
      if (!takesValued('layers', a)) return usage(notTaken('layers', a));
      const value = args[i + 1];
      if (value === undefined) return usage(`${a} needs a value`);
      if (flags.has(a)) return usage(`${a} is given twice`);
      flags.set(a, value);
      i++;
    }
    const template = flags.get('--template');
    if (template !== undefined) {
      if (flags.has('--export') || paths.length > 0 || ['--full', '--source', '--config'].some(f => flags.has(f))) return usage(`--template writes a PSD and reads nothing; it takes --canvas only, and got ${[...[...flags.keys()].filter((f) => f !== '--template' && f !== '--canvas'), ...paths].join(', ')}`);
      const canvasArg = flags.get('--canvas');
      if (canvasArg === undefined) return usage('--template needs --canvas <W>x<H>, the canvas size in px (with one run, a square of seethrough.resolution)');
      const canvas = parseCanvas(canvasArg);
      if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
      if (extname(template).toLowerCase() !== '.psd') return usage(`--template ${template} is not a .psd path`);
      const names = templateLayerNames();
      mkdirSync(dirname(template), { recursive: true });
      writeFileSync(template, templatePsdBytes(canvas.w, canvas.h));
      console.log(`rig-parts layers --template: wrote ${template}, ${canvas.w}x${canvas.h}, ${names.length} empty layer(s), bottom first: ${names.join(', ')}`);
      console.log('  paint into the layers the figure has and delete the rest: an empty layer is refused by name (PSD_LAYER_HAS_PIXELS)');
      return EXIT_OK;
    }
    if (flags.has('--canvas')) return usage('--canvas belongs to --template');
    if (paths.length !== 1) return usage(`layers takes one path; got ${paths.length}`);
    try {
      const dir = flags.get('--export');
      const { set, source } = dir === undefined
        ? { set: readLayers(paths[0]), source: undefined }
        : readLayersForExport(paths[0], version());
      printLayerTable(set);
      const context = ['--full', '--source', '--config'];
      if (context.some(f => flags.has(f))) {
        if (!context.every(f => flags.has(f))) return usage('layers crop overlap inspection requires --full, --source and --config together; the positional path is the head run');
        const full = readLayers(flags.get('--full')!), source = readSource(flags.get('--source')!);
        const cfg = loadEarlyConfig(flags.get('--config')!, 'assemble');
        const g = { sourceW: source.width, sourceH: source.height, ...proposeFields(cfg) };
        for (const w of headGarmentOverlaps(full, set, g, cfg.assemble.plan)) console.log(`  ${headGarmentWarning(w)}`);
      }
      if (dir !== undefined) {
        const w = exportLayers(set, dir, undefined, source);
        // The round trip, read now: what was written must read back as what was read.
        const back = readWrapperLayers(dir);
        const diff = layerSetDiff(set, back);
        if (diff !== null) throw new PartsError([{ code: 'LAYERS_EXPORT_ROUND_TRIP', object: w.manifest, detail: `reads back unlike ${paths[0]}: ${diff}; the same layers, boxes, pixels and order are required (a bug in the exporter, not in the input)` }]);
        console.log(`rig-parts layers --export: wrote ${w.manifest} and ${w.files.length} PNG(s) in ${dir}; read back: ${back.layers.length} drawn and ${back.hidden.length} hidden-art layer(s), boxes, pixels and order as read`);
        console.log(`  correct it there — move pixels between PNGs, change a box in layers.json with its PNG — and hand ${dir} to any command that reads layers (docs/AUTHORING.md, *The correction loop*)`);
      }
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  function cmdSheet(args: string[]): number {
    const layers: string[] = [];
    let source: string | null = null;
    let out: string | null = null;
    let cell = 220;
    let cols = 8;
    const seen = new Set<string>();
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      const value = args[i + 1];
      if (!takesValued('sheet', flag)) return usage(notTaken('sheet', flag));
      if (value === undefined) return usage(`${flag} needs a value`);
      if (flag !== '--layers' && seen.has(flag)) return usage(`${flag} is given twice`);
      seen.add(flag);
      i++;
      if (flag === '--source') source = value;
      else if (flag === '--layers') layers.push(value);
      else if (flag === '--out') out = value;
      else {
        const n = Number(value);
        if (!Number.isInteger(n) || n < (flag === '--cell' ? 40 : 1)) {
          return usage(`${flag} ${value} is not an integer of at least ${flag === '--cell' ? 40 : 1}`);
        }
        if (flag === '--cell') cell = n;
        else cols = n;
      }
    }
    if (source === null) return usage('sheet needs --source <painting.png>');
    if (layers.length === 0) return usage('sheet needs at least one --layers <path>');
    if (out === null) return usage('sheet needs --out <sheet.png>');
    if (extname(out).toLowerCase() !== '.png') return usage(`--out ${out} is not a .png; the sheet is written as PNG only`);
    try {
      if (!existsSync(source)) {
        throw new PartsError([{ code: 'SHEET_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is the first tile' }]);
      }
      const src = readPng(source);
      const tiles: Tile[] = [{ name: 'source', image: src, caption: basename(source) }];
      for (const path of layers) tiles.push(...tilesFrom(path));
      const sheet = buildSheet(tiles, cols, cell);
      // The README's loop writes sheets/layers.png into a folder nothing made yet;
      // every other command creates its --out, so this one does too.
      mkdirSync(dirname(out), { recursive: true });
      writePng(out, sheet);
      console.log(`rig-parts sheet: ${out}`);
      console.log(`  ${tiles.length} tile(s) in ${cols} column(s) of ${cell} px, sheet ${sheet.width}x${sheet.height}`);
      tiles.forEach((t, i) => console.log(`  tile ${String(i).padStart(3)}  ${t.name}  ${t.caption ?? defaultCaption(t.image)}`));
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  /** A separate command preserves all existing command parsers and their output bytes. */
  function cmdHeadCropPreflight(args: string[]): number {
    const flags = new Map<string, string>();
    for (let i = 0; i < args.length; i += 2) {
      const flag = args[i];
      if (!takesValued('head-crop-preflight', flag)) return usage(notTaken('head-crop-preflight', flag));
      if (flags.has(flag)) return usage(`${flag} is given twice`);
      if (args[i + 1] === undefined || args[i + 1].startsWith('--')) return usage(`${flag} needs a value`);
      flags.set(flag, args[i + 1]);
    }
    const full = flags.get('--full'), canvasArg = flags.get('--canvas'), boxArg = flags.get('--head-box');
    if (full === undefined || canvasArg === undefined || boxArg === undefined) return usage("head-crop-preflight needs --full <run>, --canvas <W>x<H> and --head-box '[left,top,right,bottom]'");
    const canvas = parseCanvas(canvasArg);
    if (canvas === null) return usage(`--canvas ${canvasArg} is not <W>x<H> in integer px`);
    let box: unknown;
    try { box = JSON.parse(boxArg); } catch { return usage('--head-box needs a JSON array of four finite coordinates'); }
    if (!Array.isArray(box) || box.length !== 4 || !box.every(n => typeof n === 'number' && Number.isFinite(n))) return usage('--head-box needs a JSON array of four finite coordinates');
    try {
      const report = headCropPreflight(readLayers(full), canvas, box as Box);
      console.log(JSON.stringify(report));
      for (const line of headCropPreflightLines(report)) console.error(line);
      return EXIT_OK;
    } catch (err) { return printRefusal(err); }
  }

  function cmdCompare(args: string[]): number {
    const flags = new Map<string, string>();
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (!takesValued('compare', flag)) return usage(notTaken('compare', flag));
      const value = args[i + 1];
      if (value === undefined) return usage(`${flag} needs a value`);
      if (flags.has(flag)) return usage(`${flag} is given twice`);
      flags.set(flag, value);
      i++;
    }
    const left = flags.get('--left');
    const right = flags.get('--right');
    if (left === undefined) return usage('compare needs --left <config.json | proposal.json | rig.json>');
    if (right === undefined) return usage('compare needs --right <config.json | proposal.json | rig.json>');
    const map = flags.get('--map') ?? null;
    try {
      const c = loadComparison(left, right, map);
      console.log(`rig-parts compare: left ${left}, right ${right}${map === null ? ', no map' : `, map ${map}`}`);
      for (const l of structureLines(c)) console.log(l);
      const missing = requiredProblems(c, map ?? 'the map');
      for (const p of missing) console.log(failLine(p));
      return missing.length > 0 ? EXIT_REFUSED : EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  function cmdInputs(args: string[]): number {
    const f = flags(args, 'inputs', ['--source', '--config', '--out']);
    if (typeof f === 'string') return usage(f);
    const source = f.get('--source') as string;
    const out = f.get('--out') as string;
    try {
      if (!existsSync(source)) throw new PartsError([{ code: 'INPUTS_SOURCE_PRESENT', object: source, detail: 'no such file; the painting is required' }]);
      const cfg = loadEarlyConfig(f.get('--config') as string, 'layers');
      const painting = readPng(source);
      const r = makeInputs(painting, cfg, source);
      mkdirSync(out, { recursive: true });
      writePng(join(out, 'st_input_full.png'), r.full);
      console.log(`rig-parts inputs: ${source} (${painting.width}x${painting.height}) -> ${out}`);
      console.log(
        r.padTop > 0
          ? `  st_input_full.png ${r.full.width}x${r.full.height}: the painting at y ${r.padTop}, white above and below (${r.padTop} + ${r.full.height - painting.height - r.padTop} px)`
          : `  st_input_full.png ${r.full.width}x${r.full.height}: the painting at x ${r.padLeft}, white either side (${r.padLeft} + ${r.full.width - painting.width - r.padLeft} px)`,
      );
      if (r.head !== null && r.headBox !== null) {
        writePng(join(out, 'st_input_head.png'), r.head);
        console.log(`  st_input_head.png ${r.head.width}x${r.head.height}: seethrough.head_box [${r.headBox.join(', ')}]`);
      } else {
        console.log('  no seethrough.head_box in the config, so no st_input_head.png: run the full See-through pass, then `propose --head-box`, then this again');
      }
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  /**
   * `painting --keypoints <k.json> [--person <id>] [--form standee|illustration] <painting.png>` (issues #350, #931):
   * what the painting must be before See-through runs on it, read off its pixels and the body-18 joints
   * `propose --keypoints` reads. Writes nothing.
   */
  function cmdPainting(args: string[]): number {
    const flags = new Map<string, string>();
    const paths: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.startsWith('--')) {
        paths.push(a);
        continue;
      }
      if (!takesValued('painting', a)) return usage(notTaken('painting', a));
      const value = args[i + 1];
      if (value === undefined) return usage(`${a} needs a value`);
      if (flags.has(a)) return usage(`${a} is given twice`);
      flags.set(a, value);
      i++;
    }
    const kpPath = flags.get('--keypoints');
    if (kpPath === undefined) return usage('painting needs --keypoints <file>, the body-18 joints of the figure in painting px (the file propose --keypoints reads)');
    const form = paintingFormOf(flags.get('--form'));
    if (!isPaintingForm(form)) return usage(form);
    if (paths.length !== 1) return usage(`painting takes one painting path; got ${paths.length}`);
    const source = paths[0];
    try {
      if (!existsSync(source)) throw new PartsError([{ code: 'PAINTING_SOURCE_PRESENT', object: source, detail: 'no such file; the painting to check is required' }]);
      let painting: ReturnType<typeof readPng>;
      try {
        painting = readPng(source);
      } catch (err) {
        throw new PartsError([{ code: 'PAINTING_SOURCE_DECODES', object: source, detail: `${(err as Error).message}; a PNG is required` }]);
      }
      const kp = loadKeypoints(kpPath);
      checkImageSize(kp, painting.width, painting.height, kpPath, source);
      const person = choosePerson(kp, flags.get('--person'), kpPath);
      console.log(`rig-parts painting${form === 'illustration' ? ' (--form illustration)' : ''}: ${source}, joints from ${kpPath} person "${person.id}" (source: ${kp.source})`);
      const r = checkPainting(painting, person, source, kpPath, form);
      for (const l of r.lines) console.log(l);
      if (r.problems.length > 0) throw new PartsError(r.problems);
      console.log(
        form === 'illustration'
          ? '  PASS  the painting holds the framed-illustration checks that apply (source, keypoint canvas and bounds, stated joints on painted pixels); standee background and gap rules reported SKIP above, not passed (docs/PAINTING.md)'
          : '  PASS  the painting holds every requirement this check reads (docs/PAINTING.md); what only an eye reads is listed there',
      );
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  function cmdEditedPart(args: string[]): number {
    const f = flags(args, 'edited-part', ['--config', '--part', '--file', '--from']);
    if (typeof f === 'string') return usage(f);
    if (!f.has('--editor') && !f.has('--producer')) return usage('edited-part needs --producer <json> or --editor <text>');
    try {
      const { receipt, writes } = writeEditedPart({ config: f.get('--config')!, part: f.get('--part')!, file: f.get('--file')!, from: f.get('--from')!, editor: f.get('--editor'), producer: f.get('--producer'), rigConfig: f.get('--rig-config'), parts: f.get('--parts') });
      for (const { target, changes } of writes) for (const line of configWriteLines(target, changes)) console.error(line);
      if (!f.has('--parts')) console.log('note: no assembly config check ran; pass --parts <parts.json> to check the assembled inputs');
      console.log(`edited-part: part ${JSON.stringify(receipt.part)} sha256=${receipt.sha256} from_sha256=${receipt.from_sha256} ${receipt.editor === undefined ? 'producer' : 'editor'}=${JSON.stringify(receipt.editor ?? receipt.producer)}`);
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function cmdReplaceParts(args: string[]): number {
    const values = flags(args, 'replace-parts', ['--parts', '--edits', '--out']);
    if (typeof values === 'string') return usage(values);
    try {
      replaceParts({
        parts: values.get('--parts')!,
        edits: values.get('--edits')!,
        out: values.get('--out')!,
        sourceSha256: values.get('--source-sha256'),
      });
      console.log('replace-parts: wrote the derived parts set and its replacement record');
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function cmdExternalReceipt(args: string[]): number {
    const f = flags(args, 'external-receipt', []);
    if (typeof f === 'string') return usage(f);
    try {
      externalReceipt(f);
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  return {
    cmdDiffComponents,
    cmdDiffDrafts,
    cmdLayers,
    cmdSheet,
    cmdHeadCropPreflight,
    cmdCompare,
    cmdInputs,
    cmdPainting,
    cmdEditedPart,
    cmdReplaceParts,
    cmdExternalReceipt,
  };
}
