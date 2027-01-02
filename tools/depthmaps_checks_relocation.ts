/** Depth relocation controls extracted from tools/check_depthmaps.ts. */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync,    writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { RECEIPT_AUTHOR_FILE, writeEditorReceiptFixture } from '../fixtures/editor_receipts.ts';
import {  PartsError } from '../src/errors.ts';
import { configFileReferences } from '../src/config.ts';
import {    mapToSheet, } from '../src/depthmaps.ts';
import { applyDepth,  parseDepthRecipe, prepareDepth,  } from '../src/depthworkflow.ts';
import { depthImageReference,  readParts,  } from '../src/parts.ts';
import { assemblyConfigChanges, assemblyConfigReading } from '../src/assembly-reading.ts';
import { assembleStage, readRigInputs,  } from '../src/build.ts';
import { depthReading } from '../src/depthsheets.ts';
import { type EditedPartReceipt } from '../src/editedparts.ts';
import { type EditorReceipt, readEditorReceipts } from '../src/editreceipt.ts';
import { relocateConfigReferences } from '../src/configrelocation.ts';
import { scratchConfig } from '../src/meshdraft.ts';
import { isSkeletonName, KEYPOINT_NAMES } from '../src/skeleton.ts';
import { encodePngBytes, readPng, writePng } from '../src/raster/png.ts';
import { newRaster } from '../src/raster/types.ts';
import { editedPartPngBytes } from './check_edited_parts.ts';
import { type EditedBlock, type Obj, type Say, codes, files, json, pretty, sha256 } from './depthmaps_checks_shared.ts';

/** #1311: file identity is authored; only the shared directory may move. */
function canonicalEditedBlock(block: EditedBlock, original: EditedBlock, expectedDir: string): boolean {
  return block.dir === expectedDir && block.receipts.length === original.receipts.length &&
    block.receipts.every((receipt, i) => Object.entries(original.receipts[i]).every(([key, value]) =>
      receipt[key as keyof EditedPartReceipt] === value));
}

/** The pre-#1283 private list, retained as an independent output oracle and bug plant. */
function legacyDepthConfig(raw: Obj, rigConfig: string, out: string, pivot: number): Obj {
  const result = structuredClone(raw);
  (result.turn as Obj).pivot = pivot;
  const motion = result.motion as Obj | undefined;
  if (typeof motion?.animations_from === 'string') motion.animations_from = relative(resolve(out), resolve(dirname(rigConfig), motion.animations_from));
  const control = (result.generation as Obj | undefined)?.control as Obj | undefined;
  if (typeof control?.skeleton === 'string' && !isSkeletonName(control.skeleton)) control.skeleton = relative(resolve(out), resolve(dirname(rigConfig), control.skeleton));
  if (typeof result.requirements === 'string') result.requirements = relative(resolve(out), resolve(dirname(rigConfig), result.requirements));
  return result;
}

/** Narrow #1283 proof: real core-gated build, two receipts, and default/legacy output bytes. */
export function runDepthRelocationChecks(dir: string, say: Say): void {
  const input = join(dir, 'input'), config = writeEditorReceiptFixture(input, { author: false });
  config.bones = [...(config.bones as Obj[]), { name: 'head', parent: 'anchor', at: [32, 32] }];
  config.regions = { ...(config.regions as Obj), face: 'head' };
  config.turn = { pivot: 30, roles: { face: 'surface' } };
  // Match the flat-block breath track in fixtures/alternate_cut_layers.ts.
  config.motion = { duration: 1, tracks: [{ bone: 'anchor', prop: 'translatey', amp: 2, period: 1, phase: 0 }] };
  // Supply the surface's authored scalar input so the initial full build can run its real gate.
  const initialDepth = newRaster(48, 24);
  for (let i = 0; i < 48 * 24; i++) initialDepth.data.set([128, 128, 128, 255], i * 4);
  const initialDepthPath = resolve(input, 'face-depth.png'); writePng(initialDepthPath, initialDepth);
  config.depth = { full: { layers: { face: { image: initialDepthPath, near: 'white', zScale: 100 } } } };
  const configPath = join(input, 'config.json'); json(configPath, config);
  const assemble = (cfg: string, out: string): void => {
    assembleStage({ source: join(input, 'painting.png'), full: join(input, 'full'), head: null, config: cfg }, {
      partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'),
      recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png'),
    }, () => {});
  };
  const baseline = join(dir, 'baseline'); assemble(configPath, baseline);
  const baselineParts = readParts(join(baseline, 'parts.json'));
  const face = baselineParts.parts.find(p => p.name === 'face')!;
  const art = readPng(join(baseline, 'parts/face.png'));
  const data = Array.from({ length: face.w * face.h }, (_, i) => i % face.w + 2 * Math.floor(i / face.w));
  const recipe = parseDepthRecipe({ spec: 'rig-parts-depth/1', prepare: { longSide: 48, paddingFraction: 0, padding: 0 },
    groups: { head: { near: 'white', zScale: 100, pivot: 31 } },
    parts: { face: { map: 'map.json', source: 'depth', frame: 'part', group: 'head', median: 50, relief: 10 } }, clear: [] });
  const recipePath = join(dir, 'depth.json'), mapPath = join(dir, 'map.json'); json(recipePath, recipe);
  json(mapPath, { spec: 'rig-parts-map/1', width: face.w, height: face.h, channels: 1, data });
  const { sheet, reading } = mapToSheet(data, art, 50, 10, 'white', 100, 'face');
  const sheetBytes = encodePngBytes(sheet), mapSha256 = sha256(readFileSync(mapPath));
  const generation = { checkpoint: 'fixture', loras: [], trigger: '', identity: 'fixture',
    sampler: { steps: 1, cfg: 1, sampler: 'fixture', scheduler: 'fixture' }, costume: 'fixture', negative_extra: '',
    style: 'fixture', negative_pose: 'fixture', latent: [64, 64], seed: 0, pose: 'standing',
    control: { skeleton: 'pose.json', strength: 1, end_percent: 1 } };
  json(join(input, 'pose.json'), { width: 64, height: 64, points: Object.fromEntries(KEYPOINT_NAMES.map(name => [name, [32, 32]])) });
  json(join(input, 'animations.json'), { spec: 'rigc-motion/1', animations: { extra: { duration: 1, tracks: [] } } });
  json(join(input, 'requirements.json'), { spec: 'spine-parts-requirements/1', fps: 12, requirements: [] });
  const legacy = { ...config, requirements: 'requirements.json', motion: { ...(config.motion as Obj), animations_from: 'animations.json' }, generation };
  const relativeDepth = { full: { layers: { face: { image: 'face-depth.png', near: 'white', zScale: 100 } } } };
  const absolute = { ...legacy, requirements: resolve(input, 'requirements.json'),
    motion: { ...legacy.motion, animations_from: resolve(input, 'animations.json') },
    generation: { ...generation, control: { ...generation.control, skeleton: resolve(input, 'pose.json') } } };
  const builtin = { ...legacy, generation: { ...generation, control: { ...generation.control, skeleton: 'stand_clasp' } } };
  const digests = new Map<string, string | undefined>();
  for (const [name, raw] of [['DEFAULT', config], ['RELATIVE', { ...legacy, depth: relativeDepth }], ['ABSOLUTE', absolute], ['BUILTIN', builtin]] as const) {
    const cfg = join(input, name.toLowerCase() + '.json'), out = join(dir, 'legacy-' + name.toLowerCase()); json(cfg, raw);
    const caseBaseline = name === 'DEFAULT' ? baseline : join(dir, 'baseline-' + name.toLowerCase());
    if (name !== 'DEFAULT') assemble(cfg, caseBaseline);
    const caseParts = readParts(join(caseBaseline, 'parts.json'));
    digests.set(name, caseParts.assembly_config?.sha256);
    const prepared = join(dir, 'prepared-' + name.toLowerCase());
    const manifest = prepareDepth({ parts: caseBaseline, config: recipePath, out: prepared });
    const manifestPath = join(prepared, 'manifest.json'), preparedFace = manifest.parts[0];
    const expectedParts = JSON.parse(readFileSync(join(caseBaseline, 'parts.json'), 'utf8')) as { parts: Obj[] };
    expectedParts.parts.find(p => p.name === 'face')!.depth = { image: 'face_depth.png', near: 'white', zScale: 100,
      sources: [{ from: face.from, image: 'map.json', sha256: mapSha256, crop: [0, 0, face.w, face.h], reading: depthReading(sheet, art, null) }] };
    const expectedReport = (cfg: string): unknown => ({ spec: 'rig-parts-depth-report/1', partsSha256: sha256(readFileSync(join(caseBaseline, 'parts.json'))),
      recipeSha256: sha256(pretty(recipe)), manifestSha256: sha256(readFileSync(manifestPath)), rigConfigSha256: sha256(readFileSync(cfg)),
      alpha: 128, normalization: 'median, linear p5..p95', extension: 'nearest alpha>=128, row-major ties', cleared: [],
      parts: [{ part: 'face', group: 'head', source: 'depth', frame: 'part', sourceSha256: preparedFace.sourceSha256,
        mapSha256, inputSha256: preparedFace.inputSha256, sheetSha256: sha256(sheetBytes), median: 50, relief: 10,
        near: 'white', zScale: 100, pivot: 31, ...reading, sign: 1 }] });
    applyDepth({ parts: caseBaseline, manifest: manifestPath, config: recipePath, rigConfig: cfg, out });
    // No expected byte is read from applyDepth's output. The old function owns config text;
    // analytic map/manifest inputs own the new sheet, manifest and report; source bytes own retained files.
    const expectedConfig = legacyDepthConfig(raw, cfg, out, 31) as Obj;
    if (name === 'RELATIVE') expectedConfig.depth = { full: { layers: {
      face: { ...relativeDepth.full.layers.face, image: relative(out, initialDepthPath) },
    } } };
    const expected: Record<string, string> = { ...files(caseBaseline), 'parts/face_depth.png': Buffer.from(sheetBytes).toString('hex'),
      'parts.json': Buffer.from(pretty(expectedParts)).toString('hex'),
      'config.json': Buffer.from(pretty(expectedConfig)).toString('hex'),
      'depth-report.json': Buffer.from(pretty(expectedReport(cfg))).toString('hex') };
    if (face.depth !== undefined && depthImageReference(face.depth).path !== 'parts/face_depth.png') delete expected[depthImageReference(face.depth).path];
    const actual = files(out), names = Object.keys(expected).sort();
    const mismatches = [...new Set([...names, ...Object.keys(actual)])].filter(key => actual[key] !== expected[key]);
    say('DMP1283_' + name + '_LEGACY_OUTPUT_BYTES', mismatches.length === 0,
      JSON.stringify({ expectedFiles: names, actualFiles: Object.keys(actual).sort(), mismatches }));
    const read = readRigInputs(join(out, 'config.json'), out);
    say('DMP1283_' + name + '_OUTPUT_READER', caseParts.assembly_config !== undefined &&
      read.parts.assembly_config?.sha256 === caseParts.assembly_config.sha256 &&
      read.cfg.turn?.pivot === 31 && read.images.has('face_depth.png') &&
      (name === 'DEFAULT' || (read.cfg.requirements !== undefined && read.from !== null)),
      'actual output reader retains the assembly stamp and resolves the legacy inputs and generated depth sheet');
  }

  const relativeParts = readParts(join(dir, 'baseline-relative/parts.json'));
  const builtinParts = readParts(join(dir, 'baseline-builtin/parts.json'));
  const builtinName = join(input, 'changed-builtin.json'), missing = join(input, 'missing-pose.json');
  json(builtinName, { ...builtin, generation: { ...generation, control: { ...generation.control, skeleton: 'stand_sides' } } });
  json(missing, { ...legacy, generation: { ...generation, control: { ...generation.control, skeleton: 'missing.json' } } });
  const skeletonField = 'generation.control.skeleton';
  const relativeDigest = digests.get('RELATIVE'), absoluteDigest = digests.get('ABSOLUTE');
  const relocatedParts = readParts(join(dir, 'legacy-relative/parts.json'));
  const relocatedDigest = assemblyConfigReading(join(dir, 'legacy-relative/config.json'), relocatedParts).sha256;
  say('DMP1385_RELOCATED_SKELETON_CONTENT',
    relativeDigest !== undefined && relativeDigest === absoluteDigest && relativeDigest === relocatedDigest,
    JSON.stringify({ relativeDigest, absoluteDigest, relocatedDigest }));
  const pose = join(input, 'pose.json'), poseBytes = readFileSync(pose);
  writeFileSync(pose, Buffer.concat([poseBytes, Buffer.from('\n')]));
  try {
    const changed = assemblyConfigChanges(join(input, 'relative.json'), relativeParts);
    say('DMP1385_SKELETON_FILE_BYTES_STALE', changed.join(',') === skeletonField, JSON.stringify(changed));
  } finally {
    writeFileSync(pose, poseBytes);
  }
  const sheetBefore = readFileSync(initialDepthPath);
  initialDepth.data.set([133, 133, 133, 255], 0);
  writePng(initialDepthPath, initialDepth);
  try {
    const changed = assemblyConfigChanges(join(input, 'relative.json'), relativeParts);
    say('DMP1385_DEPTH_FILE_BYTES_STALE', changed.join(',') === 'depth', JSON.stringify(changed));
  } finally {
    writeFileSync(initialDepthPath, sheetBefore);
  }
  const builtinChanged = assemblyConfigChanges(builtinName, builtinParts);
  say('DMP1385_BUILTIN_NAME_STALE', builtinChanged.join(',') === skeletonField, JSON.stringify(builtinChanged));
  const missingFaults = codes(() => assemblyConfigReading(missing, relativeParts));
  say('DMP1385_MISSING_SKELETON_REFUSED', missingFaults.includes('CONFIG_FILE_PRESENT: config.' + skeletonField), JSON.stringify(missingFaults));

  const edits = join(input, 'edits'), receipts: EditedPartReceipt[] = [];
  for (const [i, part] of ['face', 'body'].entries()) {
    const before = readFileSync(join(baseline, 'parts', part + '.png')), image = readPng(join(baseline, 'parts', part + '.png'));
    image.data[(Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2)) * 4] += i + 1;
    const bytes = editedPartPngBytes(image), file = part + '/paint.png';
    mkdirSync(join(edits, part), { recursive: true }); writeFileSync(join(edits, file), bytes);
    receipts.push({ part, file, sha256: sha256(bytes), from_sha256: sha256(before), editor: 'synthetic depth relocation fixture' });
  }
  const edited = { ...config, assemble: { ...(config.assemble as Obj), edited_parts: { dir: 'edits', receipts } } };
  const editedPath = join(input, 'edited.json'); json(editedPath, edited);
  const built = join(dir, 'build'), cli = join(import.meta.dir, '../cli.ts');
  const run = spawnSync(process.execPath, [cli, 'build', '--source', join(input, 'painting.png'), '--full', join(input, 'full'),
    '--config', editedPath, '--out', built, '--no-extremes'], { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 23 });
  writeFileSync(join(dir, 'build.stdout.txt'), run.stdout ?? ''); writeFileSync(join(dir, 'build.stderr.txt'), run.stderr ?? '');
  const checkPath = join(built, 'check/check.json');
  const check = existsSync(checkPath) ? JSON.parse(readFileSync(checkPath, 'utf8')) as { PASS: boolean; gate_spine_html_green: boolean; rigc_entry: { entry: string; spine_core: string | null } } : null;
  const builtGreen = run.status === 0 && check?.PASS === true && check.gate_spine_html_green === true;
  say('DMP1283_EDITED_FULL_BUILD_REAL_CORE_GATE', builtGreen,
    JSON.stringify({ exit: run.status, signal: run.signal, error: run.error?.message, gate: check?.gate_spine_html_green,
      entry: check?.rigc_entry, logs: ['build.stdout.txt', 'build.stderr.txt'],
      ...(builtGreen ? {} : { outputTail: ((run.stdout ?? '') + (run.stderr ?? '')).slice(-4000) }) }));
  if (!builtGreen) return;

  const cliRun = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 23,
  });
  const cliOutput = (run: ReturnType<typeof cliRun>): string => run.stdout + run.stderr;
  const boundHandoff = (name: string, parts: string, cfg: string, expectStamp = true): string => {
    const prepared = join(dir, name + '-inference'), bound = join(dir, name + '-bound');
    const rig = join(dir, name + '-rig'), map = join(dir, name + '-map.json');
    const bindingRecipe = join(dir, name + '-recipe.json');
    writeFileSync(map, readFileSync(mapPath));
    json(bindingRecipe, { ...recipe, parts: { face: { ...recipe.parts.face, map: relative(dir, map) } } });
    const prepare = cliRun('depth-prepare', '--parts', parts, '--config', bindingRecipe, '--out', prepared);
    const bind = cliRun('depth-bind', '--map', map, '--input', join(prepared, 'face.png'), '--part', 'face');
    const apply = (config: string, out: string) => cliRun('depth-apply', '--parts', parts, '--manifest',
      join(prepared, 'manifest.json'), '--config', bindingRecipe, '--rig-config', config, '--out', out);
    const applied = apply(cfg, bound);
    const boundConfig = join(bound, 'config.json');
    const rigged = cliRun('rig', '--parts', bound, '--config', boundConfig, '--out', rig);
    const before = readParts(join(parts, 'parts.json')).assembly_config;
    const afterPath = join(bound, 'parts.json');
    const after = existsSync(afterPath) ? readParts(afterPath).assembly_config : undefined;
    const runs = [prepare, bind, applied, rigged];
    const rigSheets = join(rig, 'depth_sheets.json');
    say('DMP1388_' + name + '_BOUND_RIG',
      runs.every(run => run.status === 0) && !cliOutput(applied).includes('DEPTH_MAP_BINDING_ABSENT') &&
      (before !== undefined) === expectStamp && JSON.stringify(before) === JSON.stringify(after) &&
      existsSync(rigSheets) && JSON.parse(readFileSync(rigSheets, 'utf8')).spec === 'rig-parts-depth-sheets/1',
      JSON.stringify(runs.map(run => ({ exit: run.status, stderr: run.stderr, error: run.error?.message }))));
    if (name === 'ASSEMBLED') {
      const stale = join(dirname(cfg), 'stale-resolution.json');
      const raw = JSON.parse(readFileSync(cfg, 'utf8'));
      raw.seethrough.resolution += 1;
      json(stale, raw);
      const rejected = join(dir, 'stale-depth-out'), attempt = apply(stale, rejected);
      const staleField = 'assembly config changed at config.seethrough.resolution; re-run assemble';
      const refusal = (run: ReturnType<typeof cliRun>): boolean =>
        run.status === 1 && cliOutput(run).includes('ASSEMBLY_CONFIG_STALE:') && cliOutput(run).includes(staleField);
      say('DMP1388_STALE_DEPTH_INPUT_NO_OUTPUT', refusal(attempt) && !existsSync(rejected),
        JSON.stringify({ exit: attempt.status, output: cliOutput(attempt), outputExists: existsSync(rejected) }));
      if (applied.status === 0) {
        const staleBound = join(bound, 'stale-resolution.json'), out = join(dir, 'stale-rig-out');
        const relocated = JSON.parse(readFileSync(boundConfig, 'utf8'));
        relocated.seethrough.resolution += 1;
        json(staleBound, relocated);
        const rejectedRig = cliRun('rig', '--parts', bound, '--config', staleBound, '--out', out);
        say('DMP1388_STALE_BOUND_CONFIG_REFUSED', refusal(rejectedRig),
          JSON.stringify({ exit: rejectedRig.status, output: cliOutput(rejectedRig) }));
      }
    }
    return bound;
  };
  const cliAssembly = join(dir, 'cli-assembly');
  const assembled = cliRun('assemble', '--source', join(input, 'painting.png'), '--full', join(input, 'full'),
    '--config', configPath, '--out', cliAssembly);
  say('DMP1388_ASSEMBLE_CLI', assembled.status === 0 && existsSync(join(cliAssembly, 'rig/parts.json')),
    JSON.stringify({ exit: assembled.status, stderr: assembled.stderr }));
  if (assembled.status === 0) boundHandoff('ASSEMBLED', join(cliAssembly, 'rig'), configPath);
  const boundEdited = boundHandoff('EDITED', built, editedPath);
  say('DMP1388_BOUND_EDITED_ART_BYTES', receipts.every(receipt => {
    const output = join(boundEdited, 'parts', receipt.part + '.png');
    return existsSync(output) && readFileSync(output).equals(readFileSync(join(edits, receipt.file)));
  }), 'both bound edited PNGs retain the authored bytes');
  const legacyParts = join(dir, 'unstamped');
  cpSync(baseline, legacyParts, { recursive: true });
  const legacyManifest = join(legacyParts, 'parts.json'), unstamped = JSON.parse(readFileSync(legacyManifest, 'utf8'));
  delete unstamped.assembly_config;
  json(legacyManifest, unstamped);
  const legacyRigConfig = join(input, 'legacy-rig.json');
  const legacyRaw = { ...config };
  delete legacyRaw.seethrough;
  json(legacyRigConfig, legacyRaw);
  boundHandoff('LEGACY', legacyParts, legacyRigConfig, false);

  const editedPrepared = join(dir, 'edited-prepared'); prepareDepth({ parts: built, config: recipePath, out: editedPrepared });
  const depthOut = join(dir, 'edited-depth');
  applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: editedPath, out: depthOut });
  const emitted = JSON.parse(readFileSync(join(depthOut, 'config.json'), 'utf8')) as typeof edited;
  const relocated = emitted.assemble.edited_parts;
  say('DMP1283_TWO_RECEIPTS_RELATIVE_POSIX_AND_SAME_FILES', canonicalEditedBlock(relocated, edited.assemble.edited_parts, '../input/edits') &&
    relocated.receipts.every((r, i) => !isAbsolute(r.file) && !r.file.includes('\\') &&
      readFileSync(resolve(depthOut, relocated.dir, r.file)).equals(readFileSync(join(edits, receipts[i].file)))),
    JSON.stringify(relocated));
  const reassembled = join(dir, 'reassembled'); assemble(join(depthOut, 'config.json'), reassembled);
  const exact = (out: string): boolean => receipts.every(r => readFileSync(join(out, 'parts', r.part + '.png')).equals(readFileSync(join(edits, r.file))));
  say('DMP1283_EDITED_BUILD_DEPTH_REASSEMBLE_RECEIPT_BYTES', exact(built) && exact(depthOut) && exact(reassembled),
    'two distinct edited PNGs, including ancillary encoding, survive full build, depth-prepare, depth-apply and real reassembly');

  // Reuse the same core-gated build, edited PNGs and prepare manifest. No new full build.
  const base = join(dir, 'nested-base'), configDir = join(base, 'configs/a/b'), receiptDir = join(base, 'inputs/set');
  mkdirSync(configDir, { recursive: true }); mkdirSync(receiptDir, { recursive: true });
  const nestedBlock: EditedBlock = { dir: '../../../inputs/set', receipts: receipts.map((r, i) => {
    const file = i === 0 ? 'hair_back.png' : 'body.png';
    writeFileSync(join(receiptDir, file), readFileSync(join(edits, r.file)));
    return { ...r, file };
  }) };
  const nestedRaw = { ...config, assemble: { ...(config.assemble as Obj), edited_parts: nestedBlock } };
  const nestedConfig = join(configDir, 'config.json'); json(nestedConfig, nestedRaw);
  const sourceConfigBytes = readFileSync(nestedConfig);
  const sourceBytes = nestedBlock.receipts.map(r => readFileSync(join(receiptDir, r.file)));
  const nestedOut = join(configDir, 'mapped'), expectedDir = '../../../../inputs/set';
  applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: nestedConfig, out: nestedOut });
  const readBlock = (file: string): EditedBlock =>
    (JSON.parse(readFileSync(file, 'utf8')) as { assemble: { edited_parts: EditedBlock } }).assemble.edited_parts;
  const nestedEmitted = readBlock(join(nestedOut, 'config.json'));
  const canonicalName = 'DMP1311_INSIDE_CONFIG_CANONICAL_RECEIPTS';
  const checkCanonical = (block: EditedBlock, report: Say): void =>
    report(canonicalName, canonicalEditedBlock(block, nestedBlock, expectedDir),
      'dir ../../../../inputs/set; original hair_back.png and body.png receipts unchanged');
  checkCanonical(nestedEmitted, say);
  const nestedReassembled = join(dir, 'nested-reassembled'); assemble(join(nestedOut, 'config.json'), nestedReassembled);
  const receiptBytesMatch = (block: EditedBlock, configAt: string, assembled: string): boolean =>
    block.receipts.length === sourceBytes.length && block.receipts.every((r, i) => {
      const resolved = resolve(configAt, block.dir, r.file), emittedPart = join(assembled, 'parts', r.part + '.png');
      const hash = sha256(sourceBytes[i]);
      return hash === nestedBlock.receipts[i].sha256 && sha256(readFileSync(join(receiptDir, nestedBlock.receipts[i].file))) === hash &&
        existsSync(resolved) && sha256(readFileSync(resolved)) === hash &&
        existsSync(emittedPart) && sha256(readFileSync(emittedPart)) === hash;
    });
  say('DMP1311_INSIDE_CONFIG_SOURCE_RESOLVED_REASSEMBLED_HASHES',
    receiptBytesMatch(nestedEmitted, nestedOut, nestedReassembled) &&
    receiptBytesMatch(nestedEmitted, nestedOut, nestedOut),
    'both source, resolved receipt, depth output and reassembled PNG SHA-256 equal the authored receipt');
  const rigImageHashesMatch = (out: string): boolean => {
    const rig = readRigInputs(join(out, 'config.json'), out);
    return nestedBlock.receipts.every(r => {
      const image = rig.images.get(r.part);
      return image !== undefined && sha256(Buffer.from(image.data)) ===
        sha256(Buffer.from(readPng(join(receiptDir, r.file)).data));
    });
  };
  say('DMP1311_INSIDE_CONFIG_RIG_READER_IMAGE_HASHES', rigImageHashesMatch(nestedOut),
    'actual rig reader has both part images; decoded pixel SHA-256 equals each source receipt PNG');

  const otherOut = join(base, 'output/deeper');
  applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: nestedConfig, out: otherOut });
  const otherEmitted = readBlock(join(otherOut, 'config.json'));
  say('DMP1311_OTHER_DEPTH_CANONICAL_RECEIPTS', canonicalEditedBlock(otherEmitted, nestedBlock, '../../inputs/set'),
    'same configs/a/b input, output/deeper destination; dir ../../inputs/set and original receipt files unchanged');
  const otherReassembled = join(dir, 'other-depth-reassembled'); assemble(join(otherOut, 'config.json'), otherReassembled);
  say('DMP1311_OTHER_DEPTH_SOURCE_RESOLVED_REASSEMBLED_HASHES',
    receiptBytesMatch(otherEmitted, otherOut, otherReassembled) && receiptBytesMatch(otherEmitted, otherOut, otherOut),
    'both source, resolved receipt, other-depth output and reassembled PNG SHA-256 equal the authored receipt');
  say('DMP1311_OTHER_DEPTH_RIG_READER_IMAGE_HASHES', rigImageHashesMatch(otherOut),
    'actual rig reader has both part images; decoded pixel SHA-256 equals each source receipt PNG');

  // Restore the old caller's folding using the unchanged public setter on a clone.
  // Enumerate once: every reference retains its pre-rewrite value and setter closure.
  const plantedRaw = structuredClone(nestedRaw), refs = configFileReferences(plantedRaw);
  for (const ref of refs) ref.set(relative(resolve(nestedOut), resolve(configDir, ref.value)));
  const planted = plantedRaw.assemble.edited_parts;
  const plantResults: { name: string; ok: boolean }[] = [];
  const plantSay: Say = (name, ok) => { plantResults.push({ name, ok }); };
  checkCanonical(planted, plantSay);
  say('DMP1311_OLD_CALLER_FOLDING_NAMED_FAIL_NOT_CRASH', plantResults.length === 1 &&
    plantResults[0].name === canonicalName && !plantResults[0].ok && planted.dir === nestedBlock.dir &&
    planted.receipts[0].file === '../../../inputs/set/hair_back.png' &&
    receiptBytesMatch(planted, nestedOut, nestedReassembled),
    'captured FAIL DMP1311_INSIDE_CONFIG_CANONICAL_RECEIPTS; old caller folding still resolves the same PNG hashes');

  const scratchDir = join(configDir, 'mesh-draft');
  const scratchFile = scratchConfig(nestedConfig, sourceConfigBytes.toString('utf8'), scratchDir, new Map());
  const scratchBlock = readBlock(scratchFile), scratchAssembled = join(dir, 'scratch-reassembled');
  say('DMP1311_MESH_DRAFT_INSIDE_CONFIG_CANONICAL_RECEIPTS', canonicalEditedBlock(scratchBlock, nestedBlock, expectedDir),
    'production scratchConfig rebases the shared dir and retains both original receipt files');
  assemble(scratchFile, scratchAssembled);
  say('DMP1311_MESH_DRAFT_SOURCE_RESOLVED_REASSEMBLED_HASHES', receiptBytesMatch(scratchBlock, scratchDir, scratchAssembled),
    'both scratch receipt targets and reassembled PNG SHA-256 equal the original source receipts');
  say('DMP1311_SOURCE_CONFIG_AND_RECEIPTS_UNCHANGED', readFileSync(nestedConfig).equals(sourceConfigBytes) &&
    nestedBlock.receipts.every((r, i) => readFileSync(join(receiptDir, r.file)).equals(sourceBytes[i])),
    'inside/other-depth apply, rig readers, cloned setter plant and mesh scratch leave source config and PNG bytes untouched');
  const plantedConfig = join(depthOut, 'legacy-config.json');
  json(plantedConfig, legacyDepthConfig(edited, editedPath, depthOut, 31));
  const refusedOut = join(dir, 'legacy-refused'), refused = codes(() => assemble(plantedConfig, refusedOut));
  say('DMP1283_OLD_PRIVATE_LIST_REFUSES_BOTH_RECEIPTS', refused.length === 2 &&
    receipts.every((r, i) => refused.includes(`ASSEMBLE_EDITED_PART_FILE: config.assemble.edited_parts.receipts[${i}] (part "${r.part}")`)) &&
    !existsSync(refusedOut), JSON.stringify({ refusals: refused, outputExists: existsSync(refusedOut) }));

  // #1533: rig-config one directory above --out with editor_receipts.receipts[].file; rebase + skip-rebase plant + missing-file refusal.
  const authorSourcePath = join(receiptDir, 'author_hand.png');
  writeFileSync(authorSourcePath, sourceBytes[0]);
  const authorSourceSha = sha256(sourceBytes[0]);
  const editorReceipt: EditorReceipt = {
    file: '../../../inputs/set/author_hand.png',
    sha256: authorSourceSha,
    from_sha256: '0'.repeat(64),
    editor: 'synthetic editor receipt fixture',
  };
  const editorReceiptsBlock = { required: true, receipts: [editorReceipt] };
  const nestedWithEditorReceipts = {
    ...nestedRaw,
    assemble: { ...(nestedRaw.assemble as Obj), editor_receipts: editorReceiptsBlock },
  };
  const editorReceiptConfig = join(configDir, 'editor-receipt-config.json');
  json(editorReceiptConfig, nestedWithEditorReceipts);
  const editorReceiptConfigBytes = readFileSync(editorReceiptConfig);
  const editorReceiptOut = join(configDir, 'mapped-editor-receipts');
  const expectedEditorReceiptFile = '../../../../inputs/set/author_hand.png';
  applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: editorReceiptConfig, out: editorReceiptOut });
  const emittedEditorReceiptCfg = JSON.parse(readFileSync(join(editorReceiptOut, 'config.json'), 'utf8')) as {
    assemble: { edited_parts: EditedBlock; editor_receipts: { required?: boolean; receipts: EditorReceipt[] } };
  };
  const emittedEditorReceipt = emittedEditorReceiptCfg.assemble.editor_receipts.receipts[0];
  const resolvedFromSource = resolve(configDir, editorReceipt.file);
  const resolvedFromOut = resolve(editorReceiptOut, emittedEditorReceipt.file);
  const checkEditorReceiptRebased = (block: { required?: boolean; receipts: EditorReceipt[] }, report: Say): void => {
    const r = block.receipts[0];
    const target = resolve(editorReceiptOut, r.file);
    const ledger = readEditorReceipts(block, join(editorReceiptOut, 'config.json'));
    const ok = block.required === true && block.receipts.length === 1 &&
      r.file === expectedEditorReceiptFile && r.sha256 === authorSourceSha &&
      r.from_sha256 === editorReceipt.from_sha256 && r.editor === editorReceipt.editor &&
      target === resolvedFromSource && existsSync(target) && sha256(readFileSync(target)) === authorSourceSha &&
      ledger.problems.length === 0 && ledger.bySha.get(authorSourceSha)?.path === resolvedFromSource;
    report('DMP1533_EDITOR_RECEIPTS_REBASED_ONE_DIR_BELOW_RIG_CONFIG', ok,
      JSON.stringify({ file: r.file, expected: expectedEditorReceiptFile, resolvedFromSource, target, problems: ledger.problems }));
  };
  checkEditorReceiptRebased(emittedEditorReceiptCfg.assemble.editor_receipts, say);
  const editorReceiptReassembled = join(dir, 'editor-receipt-reassembled');
  assemble(join(editorReceiptOut, 'config.json'), editorReceiptReassembled);
  say('DMP1533_EDITOR_RECEIPTS_AND_EDITED_PARTS_REASSEMBLE_FROM_MAPPED_OUT',
    canonicalEditedBlock(emittedEditorReceiptCfg.assemble.edited_parts, nestedBlock, expectedDir) &&
    resolvedFromOut === resolvedFromSource &&
    receiptBytesMatch(emittedEditorReceiptCfg.assemble.edited_parts, editorReceiptOut, editorReceiptReassembled) &&
    readFileSync(editorReceiptConfig).equals(editorReceiptConfigBytes),
    JSON.stringify({ editedDir: emittedEditorReceiptCfg.assemble.edited_parts.dir, receiptFile: emittedEditorReceipt.file }));

  // Plant that skips rebasing editor_receipts.receipts[].file turns the control red and fails downstream assembly.
  const skippedEditorReceiptBlock = { ...editorReceiptsBlock, receipts: [{ ...editorReceipt }] };
  const skippedPlantResults: { name: string; ok: boolean; detail: string }[] = [];
  checkEditorReceiptRebased(skippedEditorReceiptBlock, (name, ok, detail) => { skippedPlantResults.push({ name, ok, detail }); });
  const skippedPlantCfg = join(editorReceiptOut, 'skipped-editor-receipt-config.json');
  json(skippedPlantCfg, { ...emittedEditorReceiptCfg, assemble: { ...emittedEditorReceiptCfg.assemble, editor_receipts: skippedEditorReceiptBlock } });
  const skippedRefusedOut = join(dir, 'skipped-editor-receipt-refused');
  const skippedRefusals = codes(() => assemble(skippedPlantCfg, skippedRefusedOut));
  say('DMP1533_PLANT_SKIPPING_EDITOR_RECEIPT_REBASE_TURNS_CONTROL_RED',
    skippedPlantResults.length === 1 && !skippedPlantResults[0].ok &&
    skippedRefusals.includes(`ASSEMBLE_EDITOR_RECEIPT_FILE: config.assemble.editor_receipts.receipts[0] (file "${editorReceipt.file}")`) &&
    !existsSync(skippedRefusedOut),
    JSON.stringify({ controlPassed: skippedPlantResults[0]?.ok, refusals: skippedRefusals, outputExists: existsSync(skippedRefusedOut) }));

  // Any editor_receipts path that cannot resolve is refused by name (field, value, where it would resolve) before anything is written.
  const missingReceiptFile = '../../../inputs/set/missing_receipt.png';
  const missingReceiptResolved = resolve(configDir, missingReceiptFile);
  const missingEditorReceiptCfg = join(configDir, 'missing-editor-receipt-config.json');
  json(missingEditorReceiptCfg, {
    ...nestedRaw,
    assemble: {
      ...(nestedRaw.assemble as Obj),
      editor_receipts: { receipts: [{ ...editorReceipt, file: missingReceiptFile }] },
    },
  });
  const missingReceiptOut = join(configDir, 'mapped-missing-receipt');
  let missingReceiptError = '';
  try {
    applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: missingEditorReceiptCfg, out: missingReceiptOut });
  } catch (e) {
    if (!(e instanceof PartsError)) throw e;
    missingReceiptError = e.problems.map(p => `${p.code}: ${p.object} — ${p.detail}`).join(' | ');
  }
  say('DMP1533_UNRESOLVABLE_EDITOR_RECEIPT_REFUSED_BEFORE_EMIT',
    missingReceiptError.includes(`ASSEMBLE_EDITOR_RECEIPT_FILE: config.assemble.editor_receipts.receipts[0] (file "${missingReceiptFile}")`) &&
    missingReceiptError.includes(`names ${missingReceiptResolved}, which is no such file`) &&
    !existsSync(missingReceiptOut),
    missingReceiptError);

  // Same-depth --out (sibling directory of configDir) leaves relative paths starting without ../ or at same depth unchanged when --out is at the same depth.
  const sameDepthOut = join(dirname(configDir), 'mapped-same-depth');
  applyDepth({ parts: built, manifest: join(editedPrepared, 'manifest.json'), config: recipePath, rigConfig: editorReceiptConfig, out: sameDepthOut });
  const sameDepthEmitted = JSON.parse(readFileSync(join(sameDepthOut, 'config.json'), 'utf8')) as typeof emittedEditorReceiptCfg;
  say('DMP1533_SAME_DEPTH_OUT_PRESERVES_DEPTH_RELATIVE_BYTES',
    sameDepthEmitted.assemble.edited_parts.dir === nestedBlock.dir &&
    sameDepthEmitted.assemble.editor_receipts.receipts[0].file === editorReceipt.file &&
    readEditorReceipts(sameDepthEmitted.assemble.editor_receipts, join(sameDepthOut, 'config.json')).problems.length === 0,
    JSON.stringify({ dir: sameDepthEmitted.assemble.edited_parts.dir, file: sameDepthEmitted.assemble.editor_receipts.receipts[0].file }));

  // Full census of every relative-path field depth-apply copies through relocateConfigReferences:
  // 1. requirements, 2. motion.animations_from, 3. generation.control.skeleton,
  // 4. assemble.occluders[i].image, 5. assemble.occluders[i].plate,
  // 6. assemble.edited_parts.dir (with assemble.edited_parts.receipts[i].file kept dir-relative),
  // 7. assemble.editor_receipts.receipts[i].file,
  // 8. assemble.cuts[i].under (string and {plate}),
  // 9. assemble.alternates[i].{source,full,head,skeleton} and cuts[j].under (string and {plate}),
  // 10. assemble.take[i].{run_dir,st_input,reference.painting},
  // 11. limbs.<limb>.segments[i].cap,
  // 12. depth.{full,head}.{atlas.image,layers.<layer>.image}.
  const censusConfigDir = join(base, 'census/sub'), censusOutDir = join(censusConfigDir, 'mapped');
  const censusAssetsDir = join(base, 'census/assets');
  mkdirSync(censusConfigDir, { recursive: true }); mkdirSync(censusAssetsDir, { recursive: true });
  const censusFiles = [
    'req.json', 'anim.json', 'pose.json', 'occ.png', 'plate-dir', 'cut-under.png', 'cut-plate',
    'alt-src.png', 'alt-full', 'alt-head', 'alt-skel.json', 'alt-under.png', 'alt-plate',
    'take-run', 'take-input.png', 'take-ref.png', 'limb-cap.png',
    'full-atlas.png', 'full-layer.png', 'head-atlas.png', 'head-layer.png', 'receipt-art.png',
  ] as const;
  for (const f of censusFiles) writeFileSync(join(censusAssetsDir, f), f);
  writeFileSync(join(censusAssetsDir, 'edits-dir', 'part.png'), (() => { mkdirSync(join(censusAssetsDir, 'edits-dir'), { recursive: true }); return 'part'; })());
  const relFromConfig = (f: string): string => `../assets/${f}`;
  const relFromOut = (f: string): string => `../../assets/${f}`;
  const censusRaw = {
    requirements: relFromConfig('req.json'),
    motion: { animations_from: relFromConfig('anim.json') },
    generation: { control: { skeleton: relFromConfig('pose.json') } },
    assemble: {
      occluders: [{ image: relFromConfig('occ.png'), plate: relFromConfig('plate-dir') }],
      edited_parts: { dir: relFromConfig('edits-dir'), receipts: [{ part: 'face', file: 'part.png', sha256: 'a'.repeat(64), from_sha256: 'b'.repeat(64), editor: 'fixture' }] },
      editor_receipts: { receipts: [{ file: relFromConfig('receipt-art.png'), sha256: 'c'.repeat(64), from_sha256: 'd'.repeat(64), editor: 'fixture' }, { file: RECEIPT_AUTHOR_FILE, sha256: 'e'.repeat(64), from_sha256: 'f'.repeat(64), editor: 'fixture' }] },
      cuts: [{ under: relFromConfig('cut-under.png') }, { under: { plate: relFromConfig('cut-plate') } }],
      alternates: [{
        name: 'alt',
        source: relFromConfig('alt-src.png'),
        full: relFromConfig('alt-full'),
        head: relFromConfig('alt-head'),
        skeleton: relFromConfig('alt-skel.json'),
        cuts: [{ under: relFromConfig('alt-under.png') }, { under: { plate: relFromConfig('alt-plate') } }],
      }],
      take: [{
        run_dir: relFromConfig('take-run'),
        st_input: relFromConfig('take-input.png'),
        reference: { painting: relFromConfig('take-ref.png') },
      }],
    },
    limbs: { arm: { segments: [{ cap: relFromConfig('limb-cap.png') }] } },
    depth: {
      full: { atlas: { image: relFromConfig('full-atlas.png') }, layers: { face: { image: relFromConfig('full-layer.png') } } },
      head: { atlas: { image: relFromConfig('head-atlas.png') }, layers: { face: { image: relFromConfig('head-layer.png') } } },
    },
  };
  const relocatedCensus = structuredClone(censusRaw);
  relocateConfigReferences(relocatedCensus, censusConfigDir, censusOutDir, 'relative');
  const expectedCensus = {
    requirements: relFromOut('req.json'),
    motion: { animations_from: relFromOut('anim.json') },
    generation: { control: { skeleton: relFromOut('pose.json') } },
    assemble: {
      occluders: [{ image: relFromOut('occ.png'), plate: relFromOut('plate-dir') }],
      edited_parts: { dir: relFromOut('edits-dir'), receipts: [{ part: 'face', file: 'part.png', sha256: 'a'.repeat(64), from_sha256: 'b'.repeat(64), editor: 'fixture' }] },
      editor_receipts: { receipts: [{ file: relFromOut('receipt-art.png'), sha256: 'c'.repeat(64), from_sha256: 'd'.repeat(64), editor: 'fixture' }, { file: `../${RECEIPT_AUTHOR_FILE}`, sha256: 'e'.repeat(64), from_sha256: 'f'.repeat(64), editor: 'fixture' }] },
      cuts: [{ under: relFromOut('cut-under.png') }, { under: { plate: relFromOut('cut-plate') } }],
      alternates: [{
        name: 'alt',
        source: relFromOut('alt-src.png'),
        full: relFromOut('alt-full'),
        head: relFromOut('alt-head'),
        skeleton: relFromOut('alt-skel.json'),
        cuts: [{ under: relFromOut('alt-under.png') }, { under: { plate: relFromOut('alt-plate') } }],
      }],
      take: [{
        run_dir: relFromOut('take-run'),
        st_input: relFromOut('take-input.png'),
        reference: { painting: relFromOut('take-ref.png') },
      }],
    },
    limbs: { arm: { segments: [{ cap: relFromOut('limb-cap.png') }] } },
    depth: {
      full: { atlas: { image: relFromOut('full-atlas.png') }, layers: { face: { image: relFromOut('full-layer.png') } } },
      head: { atlas: { image: relFromOut('head-atlas.png') }, layers: { face: { image: relFromOut('head-layer.png') } } },
    },
  };
  say('DMP1533_EVERY_COPIED_RELATIVE_PATH_FIELD_REBASES_TO_OUT',
    JSON.stringify(relocatedCensus) === JSON.stringify(expectedCensus),
    JSON.stringify(relocatedCensus));
}
