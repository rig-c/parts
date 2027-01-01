import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { singleRunPadRecord, sourceInRig } from '../../src/assemble.ts';
import { PartsError } from '../../src/errors.ts';
import { baseTagOf, topmostIndex } from '../../src/instruments.ts';
import { PAINTING_REFERENCE_FILE, PAINTING_REFERENCE_SCHEMA, parsePaintingReference, type PaintingReferenceInput, writePaintingReference } from '../../src/painting-reference.ts';
import { declaredPartsFiles, depthImageReference, partImageReference, partsFileReferences, type PartRecord, type PartsFile, type readFrom as originalReadFrom, readParts, readPartsManifest, type RecompositeRecord, serializeParts, sourceStateMapReference, tagOf, writeParts } from '../../src/parts.ts';
import type { readPartSet as originalReadPartSet } from '../../src/propose.ts';
import { decodePngBytes, encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { loadScene, SCENE_SPEC } from '../../src/scene-input.ts';
import { tilesFrom } from '../../src/sheet.ts';
import { readTag } from '../../src/tags.ts';
import { runPartsFileReferenceChecks } from '../../tools/parts_file_references.ts';
import { rgba } from '../raster-fixtures.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function checkPartsBoundaries(dir: string, say: (name: string, pass: boolean, detail: string) => void): void {
  const home = join(dir, 'parts-boundaries');
  mkdirSync(home, { recursive: true });
  const path = join(home, 'parts.json');
  const part: PartRecord = { name: 'face', from: 'head:face', x: 0, y: 0, w: 2, h: 2, opaque_px: 4,
    projected_core_px: 4, source_px_taken: 4, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
  const sha256 = '0'.repeat(64);
  const depth: NonNullable<PartRecord['depth']> = { image: 'depth.png', near: 'black', zScale: 1, sources: [
    { from: part.from, image: 'source.png', sha256, crop: [0, 0, 2, 2],
      reading: { orderingMedian: null, sheetMedian: null, relation: 'indeterminate' } },
  ] };
  const alternate: NonNullable<PartsFile['alternates']>[number] = { name: 'side', slots: {}, records: [part], ghost_px: {},
    recomposite: { mean_abs: 0, within_limit: 0, within_share: 1, error_limit: 0, error_px: 0,
      covered_alpha: 0, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] } };
  const stateMap = { image: 'state.png', sha256 };
  const file: PartsFile = {
    rig_size: [2, 2], scale_rig_per_source: 1, ghost_px: {}, alternates: [alternate],
    parts: [{ ...part, depth, source_state_map: stateMap,
      source_visibility: { source_layers: [part.from], visible_px: 4, occluded_px: 0, unrecorded_px: 0,
        undecided_px: { 'partial-top': 0, 'depth-tie': 0, 'mixed-source-states': 0 } } }],
  };
  const problems = (run: () => unknown) => {
    try { run(); return []; }
    catch (error) { if (error instanceof PartsError) return error.problems; throw error; }
  };
  const matches = (run: () => unknown, code: string, objectTail: string, detail = ''): boolean =>
    problems(run).some(problem => problem.code === code && problem.object.endsWith(objectTail) && problem.detail.includes(detail));
  const manifest = (raw: unknown): void => writeFileSync(path, JSON.stringify(raw));
  const inventory = (): string => partsFileReferences(home).map(row => row.path).join(',');
  const expected = 'parts/depth.png,parts/face.png,parts/side_face.png,parts/state.png';
  manifest(file);
  const positive = inventory() === expected;
  const names = ['a\0b', 'a\ud800b'];
  const unsafe = names.flatMap(name => {
    const fixtures: Array<[PartsFile, string, string]> = [
      [{ ...file, parts: [{ ...file.parts[0], name }] }, 'PARTS_FIELD_TYPE', 'field "name"'],
      [{ ...file, alternates: [{ ...alternate, name }] }, 'PARTS_FIELD_TYPE', 'field "name"'],
      [{ ...file, alternates: [{ ...alternate, records: [{ ...part, name }] }] }, 'PARTS_FIELD_TYPE', 'records[0] field "name"'],
      [{ ...file, parts: [{ ...file.parts[0], depth: { ...depth, image: name + '.png' } }] }, 'PARTS_DEPTH_REFERENCE', 'part depth.image'],
      [{ ...file, parts: [{ ...file.parts[0], source_state_map: { ...stateMap, image: name + '.png' } }] }, 'PARTS_FIELD_TYPE', 'source_state_map.image'],
    ];
    return fixtures.map(([raw, code, object]) => {
      manifest(raw);
      return matches(inventory, code, object) && matches(() => readParts(path), code, object);
    });
  });
  manifest({ ...file, parts: [{ ...file.parts[0], name: '\u00e9' }] });
  say('PT1886_PARTS_PNG_FILENAMES', positive && unsafe.every(Boolean) && inventory().includes('parts/\u00e9.png'),
    `valid inventory and Unicode name; ${unsafe.filter(Boolean).length}/${unsafe.length} bad declarations refused by both readers`);

  const geometry: Array<[unknown, string, string]> = [
    [{ ...part, w: 0 }, 'PARTS_BOX_INSIDE_RIG', 'records[0]'],
    [{ ...part, x: 1 }, 'PARTS_BOX_INSIDE_RIG', 'records[0]'],
    [{ ...part, y: -1 }, 'PARTS_FIELD_TYPE', 'field "y"'],
    [{ ...part, h: undefined }, 'PARTS_FIELD_PRESENT', 'field "h"'],
  ];
  const boxes = geometry.map(([record, code, object]) => {
    manifest({ ...file, alternates: [{ ...alternate, records: [record] }] });
    return matches(() => readPartsManifest(path), code, object);
  });
  const overflow = JSON.stringify({ ...file, alternates: [{ ...alternate, records: [{ ...part, x: 'overflow' }] }] })
    .replace('"overflow"', '1e999');
  writeFileSync(path, overflow);
  const rejectedOverflow = matches(() => readPartsManifest(path), 'PARTS_FIELD_TYPE', 'field "x"', 'Infinity');
  manifest(file);
  say('PT1886_PARTS_ALTERNATE_BOXES', boxes.every(Boolean) && rejectedOverflow && inventory() === expected,
    `valid box and ${boxes.filter(Boolean).length + Number(rejectedOverflow)}/${boxes.length + 1} malformed boxes refused`);

  manifest({ ...file, alternates: [{ ...alternate, name: undefined }] });
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'name');
  let inherited = false;
  try {
    Object.defineProperty(Object.prototype, 'name', { value: 'inherited', configurable: true });
    inherited = matches(inventory, 'PARTS_FIELD_PRESENT', 'field "name"', 'inherited');
  } finally {
    if (previous === undefined) Reflect.deleteProperty(Object.prototype, 'name');
    else Object.defineProperty(Object.prototype, 'name', previous);
  }
  writeParts(path, file);
  const before = readFileSync(path, 'utf8');
  const inheritedPart: PartRecord = Object.create(part);
  const sparse: PartRecord[] = Array(1);
  const inheritedIndex: PartRecord[] = Array(1);
  Object.setPrototypeOf(inheritedIndex, Object.create(Array.prototype, { 0: { value: part } }));
  const badFigure = { ...file, scene: { figure_alpha_above: 8, figure_px: 4, figure_mask: '../figure.png' } };
  const badPainting = { ...file, painting_in_rig: { sha256, path: '../painting.png', resample: 'lanczos3-rgb-opaque' } };
  const unnamed = structuredClone(alternate);
  Reflect.deleteProperty(unnamed, 'name');
  const direct = [
    matches(() => declaredPartsFiles({ ...file, alternates: [unnamed] }), 'PARTS_FIELD_TYPE', 'alternates[0] field "name"'),
    matches(() => declaredPartsFiles({ ...file, alternates: [{ ...alternate, name: '../side', records: [] }] }), 'PARTS_FIELD_TYPE', 'alternates[0] field "name"'),
    matches(() => partImageReference({ ...part, name: '../face' }), 'PARTS_FIELD_TYPE', 'field "name"'),
    matches(() => partImageReference(part, '../side'), 'PARTS_FIELD_TYPE', 'field "name"'),
    matches(() => depthImageReference({ ...depth, image: 'depth\0.png' }), 'PARTS_DEPTH_REFERENCE', 'depth.image'),
    matches(() => sourceStateMapReference({ ...stateMap, image: '../state.png' }), 'PARTS_FIELD_TYPE', 'source_state_map.image'),
    matches(() => declaredPartsFiles(badFigure as PartsFile), 'PARTS_FIELD_TYPE', 'field "figure_mask"'),
    matches(() => declaredPartsFiles(badPainting as PartsFile), 'PARTS_FIELD_TYPE', 'painting_in_rig.path'),
    matches(() => declaredPartsFiles({ ...file, parts: sparse }), 'PARTS_FIELD_TYPE', 'parts[0]'),
    matches(() => declaredPartsFiles({ ...file, parts: inheritedIndex }), 'PARTS_FIELD_TYPE', 'parts[0]'),
    matches(() => writeParts(path, { ...file, parts: sparse }), 'PARTS_FIELD_TYPE', 'parts[0]'),
    matches(() => writeParts(path, { ...file, parts: [inheritedPart] }), 'PARTS_FIELD_PRESENT', 'field "name"', 'inherited'),
  ];
  say('PT1886_PARTS_DIRECT_DECLARATIONS', inherited && direct.every(Boolean) && readFileSync(path, 'utf8') === before &&
    declaredPartsFiles(file).map(row => row.path).join(',') === expected,
  `inherited manifest name refused; ${direct.filter(Boolean).length}/${direct.length} bad direct inputs refused; valid bytes and inventory retained`);
}

function runPartsSuite(
  ROOT: string,
  refusals: (run: () => unknown) => PartsError | null,
  codes: (err: PartsError | null) => string,
  readPartSet: typeof originalReadPartSet,
  readFrom: typeof originalReadFrom,
): number {
  section('parts: the parts.json contract');
  const { say, bad } = counter();
  const dir = temp('parts');
  try {
    checkPartsBoundaries(dir, (name, pass, detail) => say(name, pass, detail, 'issue #1886: parts manifest and direct input boundaries'));
    const file: PartsFile = {
      rig_size: [32, 24],
      scale_rig_per_source: 0.5,
      parts: [
        { name: 'face', from: 'head:face', x: 10, y: 4, w: 12, h: 10, opaque_px: 100, projected_core_px: 80, source_px_taken: 75, refused_drift_px: 5, merged_px: 0, seam_override_px: 3 },
      ],
      ghost_px: { 'head:face': 2, 'full:topwear': 0 },
    };
    {
      const part = file.parts[0];
      const image = newRaster(part.w, part.h);
      image.data[3] = 255;
      const top = topmostIndex(file, () => image);
      const malformed: unknown[] = [[Object.create(part)], Array(1), [part, { ...part, name: 'FACE' }],
        ...[undefined, '1', -1, 32, NaN, Infinity, -Infinity].map(x => [{ ...part, x }]), [{ ...part, w: 0 }]];
      const errors = malformed.map(parts => refusals(() => topmostIndex({ ...file, parts } as PartsFile, () => image)));
      const short = refusals(() => topmostIndex(file, () => ({ ...image, data: image.data.slice(1) })));
      say('PT1833_TOPMOST_PIXEL_INPUTS',
        top[4 * 32 + 10] === 0 && top.filter(i => i === -1).length === 32 * 24 - 1 &&
        errors.every((e, i) => e?.problems[0].code === (i < 2 ? 'PARTS_FIELD_TYPE' : i === 2 ? 'PARTS_NAME_UNIQUE' : 'PARTS_BOX_INSIDE_RIG')) &&
        short?.problems[0].code === 'PARTS_FIELD_TYPE',
        [short, ...errors].map(codes).join('; '), 'One opaque pixel at the part origin owns exactly one rig index.');
    }
    const referenceDir = join(dir, 'references');
    mkdirSync(referenceDir);
    runPartsFileReferenceChecks(referenceDir, file, minimalConfig(), (name, pass, detail) => say(name, pass, detail, 'issue #1163: manifest references against real PNG reads'));
    const path = join(dir, 'parts.json');
    writeParts(path, file);
    const first = readFileSync(path, 'utf8');
    const back = readParts(path);
    writeParts(path, back);
    const second = readFileSync(path, 'utf8');
    say(
      'PT01_PARTS_JSON_ROUND_TRIPS_TO_THE_SAME_BYTES',
      first === second && serializeParts(back) === first,
      `write, read, write gives ${first === second ? 'identical' : 'DIFFERENT'} files of ${first.length} bytes; ghost_px keys are written sorted`,
      'the record is the measurement; if it cannot be read back byte for byte it cannot be compared between runs',
    );

    // JSON has no inherited declarations. Run each reader synchronously and
    // restore the prototype before reporting either outcome.
    const scene = { spec: SCENE_SPEC, canvas: { width: 32, height: 24 }, characters: [{ id: 'actor', build: 'out', offset: [0, 0] }], order: ['actor'] };
    const checkInherited = (name: string, reader: (path: string) => unknown, valid: Record<string, unknown>, key: string, code: string, suffix: string): void => {
      const probe = join(dir, name + '.json');
      writeFileSync(probe, JSON.stringify(valid));
      const own = refusals(() => reader(probe));
      const { [key]: value, ...missing } = valid;
      writeFileSync(probe, JSON.stringify(missing));
      const absent = refusals(() => reader(probe));
      const previous = Object.getOwnPropertyDescriptor(Object.prototype, key);
      let inherited: PartsError | null;
      try {
        Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
        inherited = refusals(() => reader(probe));
      } finally {
        if (previous) Object.defineProperty(Object.prototype, key, previous);
        else Reflect.deleteProperty(Object.prototype, key);
      }
      const named = (err: PartsError | null) => err?.problems.some(p => p.code === code && p.object.endsWith(suffix));
      say(name, own === null && !!named(absent) && !!named(inherited),
        `own: ${codes(own)}, absent: ${codes(absent)}, inherited: ${codes(inherited)}`,
        'issue #1801: a required field must come from the file itself');
    };
    checkInherited('PT1801_PARTS_OWN_GHOST', readParts, { ...file }, 'ghost_px', 'PARTS_FIELD_PRESENT', 'field "ghost_px"');
    checkInherited('PT1801_SCENE_OWN_CANVAS', loadScene, scene, 'canvas', 'SCENE_FIELD_PRESENT', 'scene.canvas');

    // Issue #1270: a source-bound additive declaration keeps the legacy bytes.
    const referenceFixture = (name: string): PaintingReferenceInput => {
      const home = join(dir, `reference-${name}`);
      mkdirSync(join(home, 'parts'), { recursive: true });
      writeParts(join(home, 'parts.json'), file);
      writeFileSync(join(home, 'parts', 'face.png'), encodePngBytes(newRaster(12, 10)));
      const source = newRaster(64, 48);
      for (let i = 0; i < source.data.length; i += 4) source.data.set([17, 29, 41, 0], i);
      writeFileSync(join(home, 'source.png'), encodePngBytes(source));
      writeFileSync(join(home, 'config.json'), JSON.stringify({ ...minimalConfig(),
        seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [16, 0, 48, 32] } }));
      const seal = (name: string) => ({ path: join(home, name), sha256: createHash('sha256').update(readFileSync(join(home, name))).digest('hex') });
      return { manifest: seal('parts.json'), source: seal('source.png'), config: seal('config.json') };
    };
    const snapshotReference = (input: PaintingReferenceInput): string => {
      const home = dirname(input.manifest.path);
      return JSON.stringify([input.manifest.path, input.source.path, input.config.path, join(home, 'parts', 'face.png')]
        .map(path => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]));
    };
    const reference = referenceFixture('positive');
    const originalReferenceFiles = snapshotReference(reference);
    const referenceReceipt = writePaintingReference(reference);
    const referenceAgain = writePaintingReference(reference);
    const referenceImage = decodePngBytes(readFileSync(referenceReceipt.outputs.image.path), 'reference');
    const referenceDoc = JSON.parse(readFileSync(referenceReceipt.outputs.declaration.path, 'utf8'));
    say('PT1270_REFERENCE_WRITER_USES_ORIGINAL_RGB_AND_EXACT_SIX_KEYS',
      referenceDoc.schema === PAINTING_REFERENCE_SCHEMA &&
      Object.keys(referenceDoc).join(',') === 'schema,manifest_sha256,path,sha256,resample,rig_size' &&
      referenceDoc.manifest_sha256 === reference.manifest.sha256 && referenceDoc.path === 'painting_in_rig.png' &&
      referenceDoc.sha256 === referenceReceipt.outputs.image.sha256 && referenceDoc.resample === 'lanczos3-rgb-opaque' &&
      JSON.stringify(referenceDoc.rig_size) === '[32,24]' && referenceImage.width === 32 && referenceImage.height === 24 &&
      referenceImage.data.every((n, i) => n === [17, 29, 41, 255][i % 4]) && snapshotReference(reference) === originalReferenceFiles,
      '64x48 transparent RGB becomes opaque 32x24 RGB; six keys bind the original manifest; original input/part files keep their hashes',
      'the declaration-only writer cannot flatten the original RGB over white or regenerate accepted parts');
    say('PT1271_REFERENCE_EXACT_RETRY_RETURNS_THE_SAME_EXTERNAL_RECEIPT',
      JSON.stringify(referenceReceipt) === JSON.stringify(referenceAgain) &&
      JSON.stringify(referenceReceipt.inputs) === JSON.stringify(reference) &&
      referenceReceipt.outputs.declaration.sha256 === createHash('sha256').update(readFileSync(referenceReceipt.outputs.declaration.path)).digest('hex') &&
      readdirSync(dirname(reference.manifest.path)).every(name => !name.startsWith('.painting-reference-')),
      'exact retry returns the same input/output seals and removes its own staging directory',
      'the execution trace is returned separately from the six-key consumer declaration');
    for (const [i, field] of (['manifest', 'source', 'config'] as const).entries()) {
      const input = referenceFixture(`hash-${field}`), before = snapshotReference(input);
      const badSeal = { ...input, [field]: { ...input[field], sha256: '0'.repeat(64) } };
      const error = refusals(() => writePaintingReference(badSeal));
      say(`PT${1272 + i}_REFERENCE_${field.toUpperCase()}_HASH_REFUSES_BEFORE_WRITING`,
        error?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_HASH' && snapshotReference(input) === before &&
        !existsSync(join(dirname(input.manifest.path), PAINTING_REFERENCE_FILE)) &&
        !existsSync(join(dirname(input.manifest.path), 'painting_in_rig.png')),
        codes(error), 'each expected input hash is authoritative before the first output');
    }
    const missingSeal = referenceFixture('missing-seal');
    const missingSealError = refusals(() => writePaintingReference({ ...missingSeal, source: { path: missingSeal.source.path, sha256: '' } }));
    const brokenPng = referenceFixture('broken-png');
    writeFileSync(brokenPng.source.path, 'not a PNG');
    brokenPng.source.sha256 = createHash('sha256').update(readFileSync(brokenPng.source.path)).digest('hex');
    const brokenPngError = refusals(() => writePaintingReference(brokenPng));
    say('PT1275_REFERENCE_REQUIRES_EXPECTED_SEALS_AND_DECODABLE_SOURCE',
      missingSealError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_INPUT' &&
      brokenPngError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_INPUT' &&
      [missingSeal, brokenPng].every(input => !existsSync(join(dirname(input.manifest.path), 'painting_in_rig.png'))),
      `${codes(missingSealError)}; ${codes(brokenPngError)}`, 'an absent expected hash or unusable painting cannot create a declaration');
    const wrongFrame = referenceFixture('wrong-frame');
    const wrongFrameManifest = JSON.parse(readFileSync(wrongFrame.manifest.path, 'utf8'));
    wrongFrameManifest.rig_size[0] = 31;
    writeFileSync(wrongFrame.manifest.path, JSON.stringify(wrongFrameManifest));
    wrongFrame.manifest.sha256 = createHash('sha256').update(readFileSync(wrongFrame.manifest.path)).digest('hex');
    const frameError = refusals(() => writePaintingReference(wrongFrame));
    const wrongScale = referenceFixture('wrong-scale');
    const wrongScaleManifest = JSON.parse(readFileSync(wrongScale.manifest.path, 'utf8'));
    wrongScaleManifest.scale_rig_per_source = 0.6;
    writeFileSync(wrongScale.manifest.path, JSON.stringify(wrongScaleManifest));
    wrongScale.manifest.sha256 = createHash('sha256').update(readFileSync(wrongScale.manifest.path)).digest('hex');
    const scaleError = refusals(() => writePaintingReference(wrongScale));
    say('PT1276_REFERENCE_RECORDED_FRAME_AND_SCALE_MUST_MATCH_SOURCE_CONFIG',
      frameError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_FRAME' &&
      scaleError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_FRAME' &&
      [wrongFrame, wrongScale].every(input => !existsSync(join(dirname(input.manifest.path), PAINTING_REFERENCE_FILE))),
      `${codes(frameError)}; ${codes(scaleError)}`, 'recorded integer dimensions and scale are checked using the producer frame helper');
    const grammarPlants: unknown[] = [
      { ...referenceDoc, spec: referenceDoc.schema }, { ...referenceDoc, schema: 'rig-parts-painting-reference/2' },
      { ...referenceDoc, manifest_sha256: 'A'.repeat(64) }, { ...referenceDoc, sha256: 'no' },
      { ...referenceDoc, resample: 'nearest' },
      ...['../painting.png', '/painting.png', 'a/../painting.png', 'a\\painting.png', '%2e.png', 'a?b.png', 'a#b.png']
        .map(path => ({ ...referenceDoc, path })),
      ...[[0, 24], [32, -1], [32.5, 24], [32, Number.MAX_SAFE_INTEGER + 1], [32], [32, 24, 1], null]
        .map(rig_size => ({ ...referenceDoc, rig_size })),
    ];
    const grammarErrors = grammarPlants.map(value => refusals(() => parsePaintingReference(value)));
    say('PT1277_REFERENCE_SCHEMA_REJECTS_EXTRA_KEYS_PATHS_HASHES_AND_UNSAFE_TUPLES',
      JSON.stringify(parsePaintingReference(referenceDoc)) === JSON.stringify(referenceDoc) &&
      grammarErrors.every(error => error?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_SCHEMA'),
      `${grammarErrors.length} planted schema faults each refuse by code`, 'the public declaration stays closed at its six agreed keys');
    const absentWidth = new Array<number>(2), absentHeight = new Array<number>(2), absentBoth = new Array<number>(2);
    absentWidth[1] = 24;
    absentHeight[0] = 32;
    const sparseErrors = [absentWidth, absentHeight, absentBoth]
      .map(rig_size => refusals(() => parsePaintingReference({ ...referenceDoc, rig_size })));
    say('PT1284_REFERENCE_SCHEMA_REJECTS_EACH_SPARSE_JAVASCRIPT_TUPLE_SLOT',
      sparseErrors.every(error => error?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_SCHEMA') &&
      JSON.stringify(parsePaintingReference(referenceDoc).rig_size) === '[32,24]',
      sparseErrors.map(codes).join('; '), 'each slot must contain a positive safe integer even for direct JavaScript API calls');
    for (const [i, name] of ['painting_in_rig.png', PAINTING_REFERENCE_FILE].entries()) {
      const input = referenceFixture(`collision-${i}`), home = dirname(input.manifest.path);
      writeFileSync(join(home, name), 'existing owner bytes');
      const before = snapshotReference(input), error = refusals(() => writePaintingReference(input));
      say(`PT${1278 + i}_REFERENCE_${i === 0 ? 'PNG' : 'SIDECAR'}_COLLISION_PRESERVES_OLD_BYTES`,
        error?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_OUTPUT' && snapshotReference(input) === before &&
        readFileSync(join(home, name), 'utf8') === 'existing owner bytes' &&
        !existsSync(join(home, i === 0 ? PAINTING_REFERENCE_FILE : 'painting_in_rig.png')),
        codes(error), 'a conflicting destination is refused before any counterpart output is written');
    }
    const symlinkInput = referenceFixture('symlink-input');
    const sourceLink = join(dirname(symlinkInput.source.path), 'alias.png');
    symlinkSync(symlinkInput.source.path, sourceLink);
    const linkedInputError = refusals(() => writePaintingReference({ ...symlinkInput, source: { ...symlinkInput.source, path: sourceLink } }));
    const symlinkOutput = referenceFixture('symlink-output');
    const outputLink = join(dirname(symlinkOutput.manifest.path), 'painting_in_rig.png');
    symlinkSync(symlinkOutput.source.path, outputLink);
    const linkedOutputError = refusals(() => writePaintingReference(symlinkOutput));
    say('PT1280_REFERENCE_SYMLINK_INPUT_AND_OUTPUT_ARE_NAMED_REFUSALS',
      linkedInputError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_INPUT' &&
      linkedOutputError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_OUTPUT' &&
      !existsSync(join(dirname(symlinkOutput.manifest.path), PAINTING_REFERENCE_FILE)),
      `${codes(linkedInputError)}; ${codes(linkedOutputError)}`, 'source seals and output publication operate on regular files');
    const interrupted = referenceFixture('interrupted');
    const oldLink = fs.linkSync;
    let interruptedError: PartsError | null;
    fs.linkSync = (source, target) => {
      if (basename(String(target)) === PAINTING_REFERENCE_FILE) throw Object.assign(new Error('planted declaration publication failure'), { code: 'EIO' });
      oldLink(source, target);
    };
    try { interruptedError = refusals(() => writePaintingReference(interrupted)); }
    finally { fs.linkSync = oldLink; }
    const interruptedHome = dirname(interrupted.manifest.path);
    const partialPng = existsSync(join(interruptedHome, 'painting_in_rig.png'));
    const partialSidecarAbsent = !existsSync(join(interruptedHome, PAINTING_REFERENCE_FILE));
    const recovered = writePaintingReference(interrupted);
    say('PT1281_REFERENCE_PARTIAL_PUBLICATION_RETRIES_WITH_THE_SAME_COMPLETE_PNG',
      interruptedError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_WRITE' && partialPng && partialSidecarAbsent &&
      existsSync(recovered.outputs.declaration.path) && readdirSync(interruptedHome).every(name => !name.startsWith('.painting-reference-')),
      `${codes(interruptedError)}; complete PNG retained, sidecar absent until exact retry`,
      'a failed declaration installation exposes no successful declaration and recovery never rewrites accepted inputs');
    const concurrent = referenceFixture('concurrent');
    const concurrentScript = join(dirname(concurrent.manifest.path), 'concurrent.ts');
    writeFileSync(concurrentScript, `
const input = JSON.parse(process.argv[2]);
const modulePath = process.argv[3];
const { writePaintingReference } = await import(modulePath);
if (process.argv[4] === 'child') {
  writePaintingReference(input);
} else {
  const children = input.map(value => Bun.spawn(
    [process.execPath, process.argv[1], JSON.stringify(value), modulePath, 'child'],
    { stdout: 'pipe', stderr: 'pipe' },
  ));
  const statuses = await Promise.all(children.map(async child => {
    const code = await child.exited;
    process.stderr.write(await new Response(child.stderr).text());
    return code;
  }));
  console.log(JSON.stringify(statuses));
}
`);
    const concurrentRun = spawnSync(process.execPath, [concurrentScript, JSON.stringify([concurrent, concurrent]), join(ROOT, 'src', 'painting-reference.ts')], { encoding: 'utf8', timeout: 60000 });
    const concurrentRead = writePaintingReference(concurrent);
    say('PT1282_REFERENCE_CONCURRENT_EXACT_WRITERS_KEEP_ONE_VERIFIED_PAIR',
      concurrentRun.status === 0 && concurrentRun.stdout.trim() === '[0,0]' &&
      parsePaintingReference(JSON.parse(readFileSync(concurrentRead.outputs.declaration.path, 'utf8'))).sha256 === concurrentRead.outputs.image.sha256,
      `concurrent child exit ${concurrentRun.status}, statuses ${concurrentRun.stdout.trim()}, stderr ${concurrentRun.stderr.trim()}`,
      'no-replace publication admits concurrent exact retries without truncating or replacing a destination');
    const competing = referenceFixture('competing');
    const competingSource = join(dirname(competing.source.path), 'other-source.png');
    const differentSource = newRaster(64, 48);
    for (let i = 0; i < differentSource.data.length; i += 4) differentSource.data.set([71, 83, 97, 255], i);
    writeFileSync(competingSource, encodePngBytes(differentSource));
    const competitor: PaintingReferenceInput = { ...competing,
      source: { path: competingSource, sha256: createHash('sha256').update(readFileSync(competingSource)).digest('hex') } };
    const competingRun = spawnSync(process.execPath, [concurrentScript, JSON.stringify([competing, competitor]), join(ROOT, 'src', 'painting-reference.ts')], { encoding: 'utf8', timeout: 60000 });
    const competingStatuses = JSON.parse(competingRun.stdout.trim() || '[]') as number[];
    const winner = parsePaintingReference(JSON.parse(readFileSync(join(dirname(competing.manifest.path), PAINTING_REFERENCE_FILE), 'utf8')));
    say('PT1283_REFERENCE_CONCURRENT_CONFLICTING_WRITERS_PRESERVE_THE_WINNING_PAIR',
      competingRun.status === 0 && competingStatuses.sort().join(',') === '0,1' &&
      winner.sha256 === createHash('sha256').update(readFileSync(join(dirname(competing.manifest.path), winner.path))).digest('hex'),
      `statuses ${competingStatuses.join(',')}; sidecar/PNG seals agree`,
      'a losing writer cannot replace the winning reference image or publish a declaration for different bytes');
    const publicReference = referenceFixture('public-package-entry');
    const publicConsumer = join(dirname(publicReference.manifest.path), 'consumer');
    mkdirSync(join(publicConsumer, 'node_modules', '@rig-c'), { recursive: true });
    symlinkSync(ROOT, join(publicConsumer, 'node_modules', '@rig-c', 'parts'), 'dir');
    const publicEntry = join(publicConsumer, 'write-reference.ts');
    writeFileSync(publicEntry, `
import { writePaintingReference } from '@rig-c/parts/src/painting-reference.ts';
const receipt = writePaintingReference(JSON.parse(process.argv[2]));
console.log(JSON.stringify(receipt));
`);
    const publicRun = spawnSync(process.execPath, [publicEntry, JSON.stringify(publicReference)],
      { cwd: publicConsumer, encoding: 'utf8', timeout: 60000 });
    const publicReceipt = publicRun.status === 0 ? JSON.parse(publicRun.stdout.trim()) : null;
    say('PT1285_REFERENCE_WRITER_IS_CALLABLE_THROUGH_THE_PUBLIC_PACKAGE_SUBPATH',
      publicRun.status === 0 && publicReceipt?.schema === 'rig-parts-painting-reference-write/1' &&
      publicReceipt.inputs.manifest.sha256 === publicReference.manifest.sha256 &&
      existsSync(publicReceipt.outputs.declaration.path) &&
      parsePaintingReference(JSON.parse(readFileSync(publicReceipt.outputs.declaration.path, 'utf8'))).manifest_sha256 === publicReference.manifest.sha256,
      `normal package import exit ${publicRun.status}; stderr ${publicRun.stderr.trim()}`,
      'an isolated consumer resolves the shipped src subpath and calls the producer writer without a project-record edit');
    const runReferenceFixture = (name: string, single: boolean, padded: boolean): PaintingReferenceInput => {
      const input = referenceFixture(name);
      const height = padded ? 48 : 64;
      const source = newRaster(64, height);
      for (let i = 0; i < source.data.length; i += 4) source.data.set([17, 29, 41, 255], i);
      writeFileSync(input.source.path, encodePngBytes(source));
      const pad = singleRunPadRecord(single, 64, height, 64, { fullPad: 0, fullPadTop: 8 });
      writeParts(input.manifest.path, { ...file, rig_size: [32, height / 2],
        parts: [{ ...file.parts[0], from: 'full:face' }],
        ghost_px: { 'full:face': 0, 'full:eyewhite-r': 0, 'full:eyewhite-l': 0, ...(single ? {} : { 'head:face': 0 }) },
        ...(pad === null ? {} : { single_run_pad: pad }) });
      writeFileSync(input.config.path, JSON.stringify({ key: 'run-mode-fixture',
        seethrough: { resolution: 64, steps: 1, seed: 0, offload: false },
        assemble: { rig_scale: 0.5, plan: [['face', 'full', 'face']] } }));
      for (const seal of Object.values(input)) seal.sha256 = createHash('sha256').update(readFileSync(seal.path)).digest('hex');
      return input;
    };
    const squareSingle = runReferenceFixture('square-single', true, false);
    const squareBefore = snapshotReference(squareSingle);
    const squareError = refusals(() => writePaintingReference(squareSingle));
    const squareSidecar = join(dirname(squareSingle.manifest.path), PAINTING_REFERENCE_FILE);
    const squareDeclaration = existsSync(squareSidecar) ? parsePaintingReference(JSON.parse(readFileSync(squareSidecar, 'utf8'))) : null;
    say('PT1286_REFERENCE_SQUARE_SINGLE_RUN_NEEDS_NO_PAD_RECORD_OR_HEAD_BOX',
      squareError === null && JSON.stringify(squareDeclaration?.rig_size) === '[32,32]' &&
      readParts(squareSingle.manifest.path).single_run_pad === undefined && snapshotReference(squareSingle) === squareBefore,
      `resolution-square source, full-only census, omitted pad/head_box -> ${codes(squareError)}`,
      'singleRunPadRecord intentionally omits the pad on the resolution square; the recorded full-only run census still proves the mode');
    const twoMissingBox = runReferenceFixture('two-missing-box', false, false);
    const twoBefore = snapshotReference(twoMissingBox);
    const twoError = refusals(() => writePaintingReference(twoMissingBox));
    say('PT1287_REFERENCE_TWO_RUN_CENSUS_STILL_REQUIRES_ITS_HEAD_BOX',
      twoError?.problems[0]?.code === 'ASSEMBLE_FIELD_PRESENT' && twoError.problems[0].object === 'config.seethrough.head_box' &&
      !existsSync(join(dirname(twoMissingBox.manifest.path), PAINTING_REFERENCE_FILE)) && snapshotReference(twoMissingBox) === twoBefore,
      codes(twoError), 'even an all-full plan and all-full emitted parts do not erase the recorded head-run census');
    const paddedSingle = runReferenceFixture('padded-single', true, true);
    const paddedBefore = snapshotReference(paddedSingle);
    const paddedError = refusals(() => writePaintingReference(paddedSingle));
    const paddedSidecar = join(dirname(paddedSingle.manifest.path), PAINTING_REFERENCE_FILE);
    const paddedDeclaration = existsSync(paddedSidecar) ? parsePaintingReference(JSON.parse(readFileSync(paddedSidecar, 'utf8'))) : null;
    say('PT1288_REFERENCE_NON_SQUARE_SINGLE_RUN_PRESERVES_ITS_RECORDED_PADDING',
      paddedError === null && JSON.stringify(paddedDeclaration?.rig_size) === '[32,24]' &&
      JSON.stringify(readParts(paddedSingle.manifest.path).single_run_pad) === '{"file_size":[64,48],"side":64,"left":0,"top":8}' &&
      snapshotReference(paddedSingle) === paddedBefore,
      codes(paddedError), 'the existing padded single-run frame and all sealed input bytes remain valid');
    const unboundMode = runReferenceFixture('unbound-mode', true, false);
    const unboundManifest = readParts(unboundMode.manifest.path);
    writeParts(unboundMode.manifest.path, { ...unboundManifest, ghost_px: {} });
    unboundMode.manifest.sha256 = createHash('sha256').update(readFileSync(unboundMode.manifest.path)).digest('hex');
    const unboundError = refusals(() => writePaintingReference(unboundMode));
    say('PT1289_REFERENCE_ABSENT_RUN_CENSUS_REFUSES_WITHOUT_GUESSING_A_MODE',
      unboundError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_FRAME' &&
      !existsSync(join(dirname(unboundMode.manifest.path), PAINTING_REFERENCE_FILE)),
      codes(unboundError), 'a source frame without recorded run-mode authority does not acquire a guessed default');
    const conflictMode = runReferenceFixture('conflicting-mode', true, true);
    const conflictManifest = readParts(conflictMode.manifest.path);
    writeParts(conflictMode.manifest.path, { ...conflictManifest, ghost_px: { ...conflictManifest.ghost_px, 'head:face': 0 } });
    conflictMode.manifest.sha256 = createHash('sha256').update(readFileSync(conflictMode.manifest.path)).digest('hex');
    const conflictError = refusals(() => writePaintingReference(conflictMode));
    say('PT1290_REFERENCE_HEAD_CENSUS_AND_SINGLE_PAD_CONFLICT_REFUSES',
      conflictError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_FRAME' &&
      !existsSync(join(dirname(conflictMode.manifest.path), PAINTING_REFERENCE_FILE)),
      codes(conflictError), 'recorded positive evidence of two different run modes is inconsistent');
    const mismatchedPad = runReferenceFixture('mismatched-pad', true, true);
    const mismatchConfig = JSON.parse(readFileSync(mismatchedPad.config.path, 'utf8'));
    mismatchConfig.seethrough.resolution = 80;
    writeFileSync(mismatchedPad.config.path, JSON.stringify(mismatchConfig));
    mismatchedPad.config.sha256 = createHash('sha256').update(readFileSync(mismatchedPad.config.path)).digest('hex');
    const mismatchError = refusals(() => writePaintingReference(mismatchedPad));
    say('PT1291_REFERENCE_SINGLE_PAD_SIDE_MUST_MATCH_THE_SEALED_CONFIG',
      mismatchError?.problems[0]?.code === 'PARTS_PAINTING_REFERENCE_FRAME' &&
      !existsSync(join(dirname(mismatchedPad.manifest.path), PAINTING_REFERENCE_FILE)),
      codes(mismatchError), 'equal output rig_size alone cannot replace the recorded source padding contract');

    // The legacy omission above remains valid; declared packages bind the file itself.
    const imagePath = join(dir, 'painting_in_rig.png');
    const paint = newRaster(32, 24);
    for (let i = 3; i < paint.data.length; i += 4) paint.data[i] = 255;
    const paintBytes = encodePngBytes(paint);
    mkdirSync(join(dir, 'parts'));
    writeFileSync(join(dir, 'parts', 'face.png'), encodePngBytes(newRaster(12, 10)));
    const legacyReaders = readPartSet(dir).recs.length === 1 && tilesFrom(path).length === 1;
    const bind = (bytes: Uint8Array): PartsFile => ({ ...file, painting_in_rig: {
      path: 'painting_in_rig.png', sha256: createHash('sha256').update(bytes).digest('hex'), resample: 'lanczos3-rgb-opaque',
    } });
    writeFileSync(imagePath, paintBytes);
    writeParts(path, bind(paintBytes));
    say('PT818_DECLARED_PAINTING_ROUNDTRIPS_AND_LEGACY_OMISSION_READS',
      serializeParts(readParts(path)) === serializeParts(bind(paintBytes)) && back.painting_in_rig === undefined &&
      legacyReaders && readPartSet(dir).recs.length === 1 && tilesFrom(path).length === 1,
      'declared opaque 32x24 PNG reads; the omitted declaration reads through PT01', 'new packages bind their raster without breaking legacy manifests');
    const probePainting = (id: string, bytes: Uint8Array | null, manifest: PartsFile, code: string): void => {
      if (bytes === null) rmSync(imagePath, { force: true }); else writeFileSync(imagePath, bytes);
      writeFileSync(path, serializeParts(manifest));
      const readers = [() => readParts(path), () => readPartSet(dir), () => tilesFrom(path)];
      const errors = readers.map(read => refusals(read));
      say(id, errors.every(e => e?.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === imagePath),
        errors.map(codes).join(', '), 'the common package reader refuses the named broken declaration before downstream stages');
    };
    probePainting('PT819_PAINTING_HASH_MISMATCH_IS_NAMED', paintBytes,
      { ...bind(paintBytes), painting_in_rig: { ...bind(paintBytes).painting_in_rig!, sha256: '0'.repeat(64) } }, 'PARTS_PAINTING_SHA256');
    const wrongSize = newRaster(1, 1); wrongSize.data[3] = 255;
    const smallBytes = encodePngBytes(wrongSize);
    probePainting('PT820_PAINTING_SIZE_MISMATCH_IS_NAMED', smallBytes, bind(smallBytes), 'PARTS_PAINTING_SIZE');
    probePainting('PT821_MISSING_PAINTING_IS_NAMED', null, bind(paintBytes), 'PARTS_PAINTING_PRESENT');
    const junk = new Uint8Array([0, 1, 2]);
    probePainting('PT822_INVALID_PAINTING_PNG_IS_NAMED', junk, bind(junk), 'PARTS_PAINTING_PNG');
    paint.data[3] = 254;
    const alphaBytes = encodePngBytes(paint);
    probePainting('PT823_TRANSLUCENT_PAINTING_IS_NAMED', alphaBytes, bind(alphaBytes), 'PARTS_PAINTING_OPAQUE');
    for (const [key, value] of [['path', '../painting_in_rig.png'], ['resample', 'nearest'], ['sha256', 'no'], ['extra', 1]] as const) {
      const invalid = bind(paintBytes);
      Object.assign(invalid.painting_in_rig!, { [key]: value });
      writeFileSync(path, JSON.stringify(invalid));
      const e = refusals(() => readParts(path));
      say(`PT824_MALFORMED_PAINTING_DECLARATION_IS_NAMED[${key}]`,
        e?.problems.length === 1 && e.problems[0].code === 'PARTS_FIELD_TYPE', codes(e), 'unknown operators and paths cannot silently select another raster');
    }
    const hidden = rgba(1, 1, [[17, 29, 41, 0]]);
    const opaqueRGB = sourceInRig(hidden, 2, 2);
    const flattened = sourceInRig(rgba(1, 1, [[255, 255, 255, 255]]), 2, 2);
    say('PT825_OPAQUE_RGB_AND_SOURCE_OVER_WHITE_KEEP_THEIR_DISTINCT_OPERANDS',
      [...opaqueRGB.data].every((v, i) => v === [17, 29, 41, 255][i % 4]) &&
      [...flattened.data].every(v => v === 255) && hidden.data[3] === 0,
      'hidden RGB 17,29,41 survives the opaque RGB path; source-over-white is 255,255,255; source alpha remains 0',
      'assemble and check intentionally use different operands for non-opaque paintings');
    writeFileSync(path, first);

    const planted = JSON.parse(first) as { parts: Array<Record<string, unknown>> } & Record<string, unknown>;
    delete planted.parts[0].seam_override_px;
    planted.parts[0].from = 'head:hair';
    planted.parts[0].x = 30;
    planted.extra = 1;
    writeFileSync(path, JSON.stringify(planted));
    const e = refusals(() => readParts(path));
    const got = new Set(e?.problems.map((p) => p.code) ?? []);
    say(
      'PT02_FOUR_PLANTED_FAULTS_ARE_FOUR_NAMED_REFUSALS',
      e !== null && e.problems.length === 4 && ['PARTS_FIELD_PRESENT', 'PARTS_FROM_KNOWN', 'PARTS_BOX_INSIDE_RIG', 'PARTS_KEY_KNOWN'].every((c) => got.has(c)),
      `a missing count, a v2 tag in "from", a box past the rig edge and an unknown key -> ${codes(e)}`,
      'downstream stages classify a part by `from` and place it by its box; either wrong is a rig built on the wrong layer',
    );

    // The three visibility counts: all or none, and adding up when present.
    const counted = JSON.parse(first) as { parts: Array<Record<string, unknown>> } & Record<string, unknown>;
    Object.assign(counted.parts[0], { visible_px: 90, occluded_px: 10, visible_not_projected_px: 15 });
    writeFileSync(path, JSON.stringify(counted));
    const countedOk = refusals(() => readParts(path));
    const countedBytes = countedOk === null ? serializeParts(readParts(path)) : '';
    const inOrder = countedBytes.indexOf('"opaque_px"') < countedBytes.indexOf('"visible_px"') && countedBytes.indexOf('"source_px_taken"') < countedBytes.indexOf('"visible_not_projected_px"');
    const broken = JSON.parse(JSON.stringify(counted)) as typeof counted;
    Object.assign(broken.parts[0], { occluded_px: 11, visible_not_projected_px: 91 });
    writeFileSync(path, JSON.stringify(broken));
    const eAdd = refusals(() => readParts(path));
    const partial = JSON.parse(JSON.stringify(counted)) as typeof counted;
    delete partial.parts[0].occluded_px;
    writeFileSync(path, JSON.stringify(partial));
    const ePart = refusals(() => readParts(path));
    const adds = eAdd?.problems.filter((p) => p.code === 'PARTS_COUNTS_ADD_UP') ?? [];
    say(
      'PT03_THE_VISIBILITY_COUNTS_ARE_ALL_OR_NONE_AND_MUST_ADD_UP',
      countedOk === null && inOrder && adds.length === 2 && adds[0].detail.includes('visible_px 90 + occluded_px 11 = 101; opaque_px 100 is required') && ePart !== null && ePart.problems.length === 1 && ePart.problems[0].code === 'PARTS_FIELD_PRESENT' && ePart.problems[0].detail.includes('only visible_px, visible_not_projected_px present'),
      `90 + 10 of 100 opaque -> ${countedOk === null ? 'read' : codes(countedOk)}, written after opaque_px and source_px_taken: ${inOrder}; 90 + 11 and 91 unprojected of 90 visible -> ${adds.map((p) => p.detail).join(' | ') || codes(eAdd)}; occluded_px dropped -> ${ePart === null ? 'read' : `${ePart.problems[0].code}: ${ePart.problems[0].detail}`}; PT01's record carries none and reads, as a reference-written parts.json must`,
      "issue #9's counts are this port's: the reference's files have none of them and must keep reading, but a record carrying some is not one either stage wrote",
    );

    // The recomposite block (issue #25): optional, as the reference wrote none; when present, every figure consistent.
    const block: RecompositeRecord = {
      mean_abs: 2.5,
      within_limit: 8,
      within_share: 0.95,
      error_limit: 40,
      error_px: 50,
      covered_alpha: 128,
      uncovered_error_px: 30,
      hole_count: 3,
      holes_listed: 2,
      holes: [
        { px: 20, x: 0, y: 0, w: 5, h: 4, borders: [{ part: 'face', px: 6 }] },
        { px: 7, x: 25, y: 20, w: 7, h: 4, borders: [] },
      ],
    };
    writeParts(path, { ...file, recomposite: block });
    const withBlock = readFileSync(path, 'utf8');
    const blockBack = readParts(path);
    const blockSame = serializeParts(blockBack) === withBlock && JSON.stringify(blockBack.recomposite) === JSON.stringify(block) && withBlock.indexOf('"ghost_px"') < withBlock.indexOf('"recomposite"');
    type Forge = (b: Record<string, unknown> & { holes: Array<Record<string, unknown>> }) => void;
    const forged: Array<[string, string, Forge]> = [
      ['an unknown key in the block', 'PARTS_KEY_KNOWN', (b) => (b.largest = 1)],
      ['hole_count dropped', 'PARTS_FIELD_PRESENT', (b) => delete b.hole_count],
      ['mean_abs 300', 'PARTS_FIELD_TYPE', (b) => (b.mean_abs = 300)],
      ['holes not an array', 'PARTS_FIELD_TYPE', (b) => (b.holes = {} as unknown as Array<Record<string, unknown>>)],
      ['uncovered 60 of 50 error px', 'PARTS_COUNTS_ADD_UP', (b) => (b.uncovered_error_px = 60)],
      ['holes_listed 3 with two listed of three', 'PARTS_COUNTS_ADD_UP', (b) => (b.holes_listed = 3)],
      ['a 21 px hole in a 5x4 box', 'PARTS_COUNTS_ADD_UP', (b) => (b.holes[0].px = 21)],
      ['both holes listed, holding 27 of 30 px', 'PARTS_COUNTS_ADD_UP', (b) => (b.hole_count = 2)],
      ['the smaller hole first', 'PARTS_HOLES_LARGEST_FIRST', (b) => b.holes.reverse()],
      ['a box past the rig edge', 'PARTS_BOX_INSIDE_RIG', (b) => (b.holes[1].x = 26)],
      ['a border naming no part', 'PARTS_HOLE_PART_KNOWN', (b) => ((b.holes[0].borders as Array<Record<string, unknown>>)[0].part = 'hair')],
    ];
    const forgeries = forged.map(([what, code, forge]) => {
      const raw = JSON.parse(withBlock) as { recomposite: Record<string, unknown> & { holes: Array<Record<string, unknown>> } };
      forge(raw.recomposite);
      writeFileSync(path, JSON.stringify(raw));
      const err = refusals(() => readParts(path));
      return { what, code, ok: err !== null && err.problems.length === 1 && err.problems[0].code === code, got: codes(err), line: err?.problems[0] };
    });
    const unmet = forgeries.filter((f) => !f.ok);
    say(
      'PT04_THE_RECOMPOSITE_BLOCK_ROUND_TRIPS_AND_EACH_FORGED_FIGURE_IS_ONE_NAMED_REFUSAL',
      blockSame && unmet.length === 0,
      `a block with two of three holes listed reads back equal and is written after ghost_px: ${blockSame}; ` +
        (unmet.length === 0
          ? `${forgeries.length} forged blocks, each exactly one refusal under its code; e.g. ${forgeries[7].line?.code}: ${forgeries[7].line?.object} — ${forgeries[7].line?.detail}`
          : unmet.map((f) => `${f.what}: wanted ${f.code} alone, got ${f.got}`).join('; ')),
      "a reader is only a gate on the fields it refuses: check copies this block into check.json, so a block that does not add up would be reported as a measurement",
    );


    // A painting patch (issue #28): its provenance names itself, and it is 100 % source.
    const patchRec = { name: 'hem', from: 'painting:hem', x: 2, y: 20, w: 10, h: 2, opaque_px: 20, visible_px: 20, occluded_px: 0, projected_core_px: 20, source_px_taken: 20, visible_not_projected_px: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
    const withPatch = (rec: Record<string, unknown>, ghost: Record<string, number> = file.ghost_px): string => {
      writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, rec], ghost_px: ghost }));
      return path;
    };
    const patchOk = refusals(() => readParts(withPatch(patchRec)));
    const patchFaults: Array<[string, Record<string, unknown>, Record<string, number> | undefined, string, string]> = [
      ['a provenance naming another patch', { ...patchRec, from: 'painting:skirt' }, undefined, 'PARTS_FROM_KNOWN', '"painting:hem" is required'],
      ['a patch that took less than its opaque pixels', { ...patchRec, source_px_taken: 19, visible_not_projected_px: 1 }, undefined, 'PARTS_COUNTS_ADD_UP', 'source_px_taken 19 (opaque_px 20 required), visible_not_projected_px 1 (0 required)'],
      ['a patch with occluded pixels', { ...patchRec, visible_px: 18, occluded_px: 2 }, undefined, 'PARTS_COUNTS_ADD_UP', 'visible_px 18 (opaque_px 20 required), occluded_px 2 (0 required)'],
      ['a ghost count for a patch', patchRec, { ...file.ghost_px, 'painting:hem': 0 }, 'PARTS_FROM_KNOWN', 'a patch has no See-through layer'],
    ];
    const patchSeen = patchFaults.map(([what, rec, ghost, code, text]) => {
      const err = refusals(() => readParts(withPatch(rec, ghost)));
      const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
      return { what, ok: one !== null && one.code === code && one.detail.includes(text), got: err === null ? 'reads' : err.problems.map((q) => `${q.code}: ${q.detail}`).join('; ') };
    });
    const patchMissed = patchSeen.filter((o) => !o.ok);
    say(
      'PT05_A_PAINTING_PATCH_NAMES_ITSELF_AND_IS_100_PERCENT_SOURCE',
      patchOk === null && patchMissed.length === 0,
      patchOk !== null ? `a correct painting:hem record is refused: ${codes(patchOk)}` : patchMissed.length === 0 ? `painting:hem with every count 20 or 0 reads; ${patchSeen.length} planted records, each refused once: ${patchSeen.map((o) => o.got).join(' | ')}` : patchMissed.map((o) => `${o.what}: ${o.got}`).join(' | '),
      'a patch is cut from the painting, so its record can only say one thing about where its pixels came from; a "painting:" record that says anything else is a record assemble did not write',
    );

    // A cut's piece (issue #230) names its base in cut_from: a part of the file, with the same from, that is no piece itself.
    const baseRec = { name: 'skirt', from: 'full:bottomwear', x: 2, y: 14, w: 10, h: 8, opaque_px: 80, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
    const pieceRec = { ...baseRec, name: 'lining', cut_from: 'skirt', x: 4, w: 4, opaque_px: 32 };
    const withCut = (recs: Array<Record<string, unknown>>): string => {
      writeFileSync(path, JSON.stringify({ ...file, parts: [...recs, ...file.parts] }));
      return path;
    };
    const cutOk = refusals(() => readParts(withCut([pieceRec, baseRec])));
    const cutBytes = cutOk === null ? serializeParts(readParts(path)) : '';
    const cutOrder = cutBytes.indexOf('"from": "full:bottomwear",\n      "cut_from": "skirt",\n      "x"') > 0 && (cutBytes.match(/"cut_from"/g) ?? []).length === 1;
    const legacyOk = refusals(() => readParts(withCut([{ ...baseRec, name: 'lining', x: 4, w: 4, opaque_px: 32 }, baseRec]))) === null;
    const cutFaults: Array<[string, Array<Record<string, unknown>>, string, string]> = [
      ['a base no part has', [{ ...pieceRec, cut_from: 'hem' }, baseRec], 'PARTS_CUT_FROM_KNOWN', 'names "hem", which is no part of this file'],
      ['the piece itself', [{ ...pieceRec, cut_from: 'lining' }, baseRec], 'PARTS_CUT_FROM_KNOWN', 'names the piece itself'],
      ['a base that is a piece', [pieceRec, { ...pieceRec, name: 'tuck', cut_from: 'lining' }, baseRec], 'PARTS_CUT_FROM_KNOWN', 'which is itself a piece (cut from "skirt")'],
      ['a base on another layer', [{ ...pieceRec, from: 'full:topwear' }, baseRec], 'PARTS_CUT_FROM_KNOWN', 'whose from is "full:bottomwear"'],
      ['a cut_from that is not a name', [{ ...pieceRec, cut_from: 3 }, baseRec], 'PARTS_FIELD_TYPE', 'is 3; the name of the part the cut took it from is required'],
    ];
    const cutSeen = cutFaults.map(([what, recs, code, text]) => {
      const err = refusals(() => readParts(withCut(recs)));
      const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
      return { what, ok: one !== null && one.code === code && one.detail.includes(text), got: err === null ? 'reads' : err.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join('; ') };
    });
    const cutMissed = cutSeen.filter((o) => !o.ok);
    say(
      'PT06_A_CUT_PIECE_NAMES_ITS_BASE_AND_A_NAME_THAT_IS_NOT_ITS_BASE_IS_REFUSED',
      cutOk === null && cutOrder && legacyOk && cutMissed.length === 0,
      cutOk !== null
        ? `a piece naming its base is refused: ${codes(cutOk)}`
        : `lining (cut_from skirt, written after from: ${cutOrder}) reads; the same pair with no cut_from ${legacyOk ? 'reads' : 'is REFUSED'}; ` +
            (cutMissed.length === 0 ? `${cutSeen.length} planted records, each refused once: ${cutSeen.map((o) => o.got).join(' | ')}` : cutMissed.map((o) => `${o.what}: ${o.got}`).join(' | ')),
      'parts.json is in draw order, so a piece drawn "back" comes before its base and only the field says which is which; a field naming the wrong part would hand the base\'s rule to the piece, and a file from before the field must still read for check and rig',
    );

    // PT126 — issue #256: a part from an author-made layer is recorded `<run>:author:<label>`, with its ghost count
    // under the same key, and reads back; its tag is no v3 tag, so the role readers (baseTagOf) see none. An
    // `author:` with no label, and a word that is neither, are refused by name.
    const authorRec = { ...baseRec, name: 'hand', from: 'full:author:hand' };
    writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, authorRec], ghost_px: { ...file.ghost_px, 'full:author:hand': 0 } }));
    const authorOk = refusals(() => readParts(path));
    const authorBack = authorOk === null ? readParts(path).parts.find((q) => q.name === 'hand') : undefined;
    const authorFaults: Array<[string, string]> = [
      ['full:author:', 'PARTS_FROM_KNOWN'],
      ['full:hand', 'PARTS_FROM_KNOWN'],
    ];
    const authorSeen = authorFaults.map(([from, code]) => {
      writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, { ...authorRec, from }] }));
      const err = refusals(() => readParts(path));
      const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
      return { from, ok: one !== null && one.code === code && one.detail.includes('"<full|head>:author:<label>" for a layer the author made'), got: codes(err) };
    });
    const authorTag = tagOf('full:author:hand');
    say(
      'PT126_A_PART_FROM_AN_AUTHOR_MADE_LAYER_READS_BACK_AND_NO_ROLE_READER_SEES_A_TAG_IN_IT',
      authorOk === null &&
        authorBack?.from === 'full:author:hand' &&
        JSON.stringify(readFrom('full:author:hand')) === JSON.stringify({ run: 'full', tag: 'author:hand' }) &&
        authorTag === 'author:hand' &&
        readTag(authorTag) === null &&
        baseTagOf(authorRec as PartRecord) === null &&
        baseTagOf({ ...authorRec, from: 'full:tail' } as PartRecord) === 'tail' &&
        authorSeen.every((o) => o.ok),
      `full:author:hand with ghost key full:author:hand -> ${authorOk === null ? 'reads' : codes(authorOk)}; tagOf ${authorTag ?? 'null'}, baseTagOf ${String(baseTagOf(authorRec as PartRecord))} (the borrowed full:tail -> ${String(baseTagOf({ ...authorRec, from: 'full:tail' } as PartRecord))}); ${authorSeen.map((o) => `${o.from} -> ${o.got}`).join('; ')}`,
      'issue #256: the provenance is the only thing a role is read from, so a hand-made layer is recorded as one and never as a See-through tag; the borrowed tag beside it is the negative control a role reader does see',
    );

    // PT127 — issue #349: a limb segment's record. The upper segment names its limb, index, source part and bone; the
    // lower adds its joint and its cap. Written in the fixed key order whatever order the record was built in, read
    // back; a lower segment without its joint, an upper with a cap, an unknown key and a cap missing a count are each
    // refused once.
    const cap = { at: [15, 30], width: 10, radius: 5, box: [10, 25, 10, 10], layer_px: 28, missing_px: 12 };
    const upper = { ...baseRec, name: 'upperarm_r', limb: { name: 'arm_r', segment: 0, of: 'arm', bone: 'sleeve_r0' } };
    const lower = { ...baseRec, name: 'forearm_r', limb: { cap: { missing_px: 12, layer_px: 28, box: [10, 25, 10, 10], radius: 5, width: 10, at: [15, 30] }, joint: 'elbow', bone: 'sleeve_r1', of: 'arm', segment: 1, name: 'arm_r' } };
    const limbFile = { ...file, parts: [...file.parts, upper, lower] } as PartsFile;
    const limbText127 = serializeParts(limbFile);
    writeFileSync(path, limbText127);
    const limbOk = refusals(() => readParts(path));
    const limbBack = limbOk === null ? readParts(path).parts.find((q) => q.name === 'forearm_r')?.limb : undefined;
    const limbFaults: Array<[string, Record<string, unknown>, string]> = [
      ['a lower segment without its joint', { ...lower, limb: { name: 'arm_r', segment: 1, of: 'arm', bone: 'sleeve_r1', cap } }, 'PARTS_FIELD_PRESENT'],
      ['an upper segment with a cap', { ...upper, limb: { ...upper.limb, cap } }, 'PARTS_FIELD_PRESENT'],
      ['an unknown limb key', { ...upper, limb: { ...upper.limb, weight: 1 } }, 'PARTS_KEY_KNOWN'],
      ['a cap with no missing count', { ...lower, limb: { name: 'arm_r', segment: 1, of: 'arm', bone: 'sleeve_r1', joint: 'elbow', cap: { ...cap, missing_px: undefined } } }, 'PARTS_FIELD_TYPE'],
    ];
    const limbSeen = limbFaults.map(([what, rec, code]) => {
      writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, rec] }));
      const err = refusals(() => readParts(path));
      return { what, ok: err !== null && err.problems.length === 1 && err.problems[0].code === code, got: codes(err) };
    });
    say(
      'PT127_A_LIMB_SEGMENT_S_RECORD_READS_BACK_IN_ITS_FIXED_ORDER_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
      limbOk === null &&
        JSON.stringify(limbBack) === '{"name":"arm_r","segment":1,"of":"arm","bone":"sleeve_r1","joint":"elbow","cap":{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":28,"missing_px":12}}' &&
        limbSeen.every((o) => o.ok),
      `the two records ${limbOk === null ? 'read back' : codes(limbOk)}, the lower as ${JSON.stringify(limbBack)}; ${limbSeen.map((o) => `${o.what} -> ${o.got}`).join('; ')}`,
      'issue #349: check holds a limb part to its bone by this record, and HQ paints the missing cap pixels from its box, so the record is read as strictly as any count: the fields a segment has follow from its place below a joint or not, and the bytes are the same whatever order the stage built it in',
    );

    // PT130 — issue #579: a ball cap's record. Built in another order, it is written with its lower half's three counts
    // right after upper_px and reads back; a ball without one of them, a disc carrying one, and more lower pixels
    // missing than the cap's missing_px are each refused once.
    const ballCap = { lower_missing_px: 4, lower_kept_px: 30, lower_px: 6, upper_px: 0, shape: 'ball', short_px: { left: 2, right: 2 }, missing_px: 4, layer_px: 40, box: [10, 25, 10, 10], radius: 5, width: 10, at: [15, 30] };
    const ballLower = { ...lower, limb: { ...lower.limb, cap: ballCap } };
    writeFileSync(path, serializeParts({ ...file, parts: [...file.parts, upper, ballLower] } as PartsFile));
    const ballOk = refusals(() => readParts(path));
    const ballBack = ballOk === null ? readParts(path).parts.find((q) => q.name === 'forearm_r')?.limb?.cap : undefined;
    const ballFaults: Array<[string, Record<string, unknown>]> = [
      ['a ball without lower_kept_px', { ...ballCap, lower_kept_px: undefined }],
      ['a disc carrying lower_px', { ...ballCap, shape: 'disc', lower_kept_px: undefined, lower_missing_px: undefined }],
      ['more lower pixels missing than missing_px', { ...ballCap, lower_missing_px: 5 }],
    ];
    const ballSeen = ballFaults.map(([what, c]) => {
      writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, upper, { ...lower, limb: { ...lower.limb, cap: c } }] }));
      const err = refusals(() => readParts(path));
      return { what, ok: err !== null && err.problems.length === 1 && err.problems[0].code === 'PARTS_FIELD_TYPE' && err.problems[0].detail.includes('"ball" with lower_px, lower_kept_px and lower_missing_px, at most missing_px'), got: codes(err) };
    });
    say(
      'PT130_A_BALL_CAP_S_RECORD_READS_BACK_WITH_ITS_LOWER_HALF_AFTER_UPPER_PX_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
      ballOk === null &&
        JSON.stringify(ballBack) === '{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":40,"missing_px":4,"short_px":{"left":2,"right":2},"shape":"ball","upper_px":0,"lower_px":6,"lower_kept_px":30,"lower_missing_px":4}' &&
        ballSeen.every((o) => o.ok),
      `the ball record ${ballOk === null ? 'reads back' : codes(ballOk)} as ${JSON.stringify(ballBack)}; ${ballSeen.map((o) => `${o.what} -> ${o.got}`).join('; ')}`,
      'issue #579: the lower half is counted apart, and its missing pixels are among the cap\'s — so a ball record carries all three counts, no other cap carries any, and the part cannot count more missing below the line than the whole cap',
    );

    // PT128 — issue #366: a single run's pad. The rig is 32x24 at 0.5, so the file is 64x48; on the 64 square it is
    // padded left floor(0 / 2) = 0, top floor(16 / 2) = 8. Written last, in its fixed key order whatever order it was
    // built in, read back as written; a file without it reads as before.
    const padRec = { top: 8, left: 0, side: 64, file_size: [64, 48] as [number, number] };
    const padText = serializeParts({ ...file, single_run_pad: padRec });
    writeFileSync(path, padText);
    const padOk = refusals(() => readParts(path));
    const padBack = padOk === null ? readParts(path).single_run_pad : undefined;
    const padKeys = Object.keys(JSON.parse(padText) as Record<string, unknown>);
    say(
      'PT128_A_SINGLE_RUN_PAD_READS_BACK_IN_ITS_FIXED_ORDER_AFTER_EVERY_OTHER_BLOCK',
      padOk === null &&
        JSON.stringify(padBack) === '{"file_size":[64,48],"side":64,"left":0,"top":8}' &&
        padKeys[padKeys.length - 1] === 'single_run_pad' &&
        !serializeParts(file).includes('single_run_pad'),
      `${padOk === null ? 'reads' : codes(padOk)} as ${JSON.stringify(padBack)}; top-level keys ${padKeys.join(', ')}; without it the bytes name it ${serializeParts(file).includes('single_run_pad') ? 'SOMEWHERE' : 'nowhere'}`,
      'issue #366: the pad is what maps a run pixel back to the artist\'s file, so it is read as strictly as any count, written in one order, and absent wherever there was no pad — a square file\'s and every two-run parts.json keep their bytes',
    );

    // PT129 — issue #366: a pad record that would map a part somewhere else in the file is refused, once each: a margin
    // that is not the centring (top 7), a file wider than its square, a file that is the square (no pad to record), a
    // rig that is not the file at the scale (file 60x48 at 0.5 is 30x24, not 32x24), an unknown key, a missing key, and a
    // side that is not a positive integer.
    const padFaults: Array<[string, unknown, string]> = [
      ['a top margin that is not the centring', { ...padRec, top: 7 }, 'PARTS_SINGLE_RUN_PAD'],
      ['a file wider than its square', { ...padRec, file_size: [66, 48] }, 'PARTS_SINGLE_RUN_PAD'],
      ['a file that is the square', { file_size: [64, 64], side: 64, left: 0, top: 0 }, 'PARTS_SINGLE_RUN_PAD'],
      ['a rig that is not the file at the scale', { file_size: [60, 48], side: 64, left: 2, top: 8 }, 'PARTS_SINGLE_RUN_PAD'],
      ['an unknown key', { ...padRec, right: 0 }, 'PARTS_KEY_KNOWN'],
      ['a missing key', { file_size: [64, 48], side: 64, left: 0 }, 'PARTS_FIELD_PRESENT'],
      ['a side of 0', { ...padRec, side: 0 }, 'PARTS_FIELD_TYPE'],
    ];
    const padSeen = padFaults.map(([what, rec, code]) => {
      writeFileSync(path, JSON.stringify({ ...file, single_run_pad: rec }));
      const err = refusals(() => readParts(path));
      return { what, ok: err !== null && err.problems.length === 1 && err.problems[0].code === code, got: codes(err) };
    });
    say(
      'PT129_A_SINGLE_RUN_PAD_THAT_DISAGREES_WITH_ITS_DEFINITION_OR_THE_RIG_IS_REFUSED_BY_NAME',
      padOk === null && padSeen.every((o) => o.ok),
      `the positive control is PT128's record (${padOk === null ? 'reads' : codes(padOk)}); ${padSeen.map((o) => `${o.what} -> ${o.got}`).join('; ')}`,
      'issue #366: a reader maps a part back to the file through this block, so a block that disagrees with the centring the stage pads by, or with the rig beside it, would send the part somewhere it never was — each is said rather than read',
    );

    // PT131 — issue #620: a set record's cap. A set "three_quarter" whose record "forearm_r" carries PT127's cap, built
    // in another key order, is written in the fixed order and reads back as written; a set record with no limb and an
    // upper segment's record (no cap) read as before, and a file without alternates keeps its bytes.
    const altRecomposite: RecompositeRecord = { mean_abs: 0, within_limit: 0, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 0, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] };
    const altSet = (records: unknown[], name = 'three_quarter'): Record<string, unknown> => ({ name, slots: { forearm_r: `${name}_forearm_r` }, records, ghost_px: {}, recomposite: altRecomposite });
    // #817: exercise the actual reader/serializer on base and alternate records.
    const provenance817: NonNullable<PartRecord['provenance']> = {
      unchanged_layer_px: 20, hand_px: 30, automatic_px: 50,
      edits: [{ edit: 'cuts[0]', px: 10 }, { edit: 'patches[1]', px: 10 }, { edit: 'full:author:structure', px: 10 }],
      automatic: [{ stage: 'sourceProjection', px: 20 }, { stage: 'seamOverride', px: 30 }],
    };
    const measured817: PartsFile = { ...file, parts: file.parts.map(p => ({ ...p, provenance: structuredClone(provenance817) })),
      alternates: [{ name: 'census', slots: { face: 'census_face' }, records: file.parts.map(p => ({ ...p, provenance: structuredClone(provenance817) })), ghost_px: {}, recomposite: altRecomposite }] };
    writeParts(path, measured817);
    const measuredText817 = readFileSync(path, 'utf8');
    const measuredBack817 = readParts(path);
    const legacy817 = structuredClone(measured817);
    for (const p of [...legacy817.parts, ...(legacy817.alternates?.flatMap(a => a.records) ?? [])]) delete p.provenance;
    writeParts(path, legacy817);
    const legacyBack817 = readParts(path);
    say('PT817_BASE_AND_ALTERNATE_PROVENANCE_ROUNDTRIP_AND_LEGACY_OMISSION',
      serializeParts(measuredBack817) === measuredText817 && serializeParts(legacyBack817) === serializeParts(legacy817) &&
      !serializeParts(legacyBack817).includes('"provenance"') && measuredBack817.alternates?.[0].records[0].provenance?.automatic_px === 50,
      `base and alternate exact roundtrip: ${serializeParts(measuredBack817) === measuredText817}; legacy metadata absent; legacy record exact full-field roundtrip: ${serializeParts(legacyBack817) === serializeParts(legacy817)}`,
      'optional metadata must roundtrip in both record populations; legacy omission and current full-field records each roundtrip without suppressing a field from either expected record');
    type ProvenanceForge817 = (p: Record<string, unknown>) => void;
    const readerPlants817: Array<[string, string, ProvenanceForge817]> = [
      ['null record', 'PARTS_FIELD_TYPE', p => { p.provenance = null; }],
      ['missing stage list', 'PARTS_FIELD_TYPE', p => { delete (p.provenance as Record<string, unknown>).automatic; }],
      ['unknown record field', 'PARTS_FIELD_TYPE', p => { (p.provenance as Record<string, unknown>).invented = 1; }],
      ['negative count', 'PARTS_FIELD_TYPE', p => { (p.provenance as Record<string, unknown>).hand_px = -1; }],
      ['unknown stage', 'PARTS_FIELD_TYPE', p => { ((p.provenance as Record<string, unknown>).automatic as Array<Record<string, unknown>>)[0].stage = 'invented'; }],
      ['duplicate stage', 'PARTS_FIELD_TYPE', p => { ((p.provenance as Record<string, unknown>).automatic as Array<Record<string, unknown>>)[1].stage = 'sourceProjection'; }],
      ['malformed cut index', 'PARTS_FIELD_TYPE', p => { ((p.provenance as Record<string, unknown>).edits as Array<Record<string, unknown>>)[0].edit = 'cuts[-1]'; }],
      ['malformed author label', 'PARTS_FIELD_TYPE', p => { ((p.provenance as Record<string, unknown>).edits as Array<Record<string, unknown>>)[2].edit = 'full:author: bad'; }],
      ['duplicate edit', 'PARTS_FIELD_TYPE', p => { ((p.provenance as Record<string, unknown>).edits as Array<Record<string, unknown>>)[1].edit = 'cuts[0]'; }],
      ['edit subtotal +1', 'PARTS_COUNTS_ADD_UP', p => { ((p.provenance as Record<string, unknown>).edits as Array<{ px: number }>)[0].px++; }],
      ['automatic subtotal +1', 'PARTS_COUNTS_ADD_UP', p => { ((p.provenance as Record<string, unknown>).automatic as Array<{ px: number }>)[0].px++; }],
      ['opaque total +1', 'PARTS_COUNTS_ADD_UP', p => { (p.provenance as { unchanged_layer_px: number }).unchanged_layer_px++; }],
    ];
    const readerResults817 = readerPlants817.flatMap(([what, code, forge]) => ['base', 'alternate'].map(population => {
      const raw = structuredClone(measured817);
      const record = population === 'base' ? raw.parts[0] : raw.alternates![0].records[0];
      forge(record as unknown as Record<string, unknown>);
      writeFileSync(path, JSON.stringify(raw));
      const err = refusals(() => readParts(path));
      const problem = err?.problems[0];
      return { what, population, ok: err?.problems.length === 1 && problem?.code === code && problem.object.includes(population === 'base' ? 'part "face"' : 'alternates[0] (set "census") part "face"') &&
        problem.detail.includes('required') && (problem.detail.startsWith('is ') || problem.detail.includes(' = ')),
        problems: err?.problems ?? [] };
    }));
    say('PT817_MALFORMED_DUPLICATE_AND_MISCOUNT_REFUSALS_NAME_FOUND_AND_REQUIRED',
      readerResults817.every(r => r.ok), JSON.stringify(readerResults817),
      'each fault is planted separately in a base record and an alternate record; refusal must name the population, part, observed value and required shape or sums');

    const cutOwnership817 = { edit: 'cuts[0]', from: 'parent', into: 'face', moved_in_opaque_px: 100, retained_band_opaque_px: 10, cleared_opaque_px: 90, under_filled_px: 55, under_filled_opaque_px: 50, net_cleared_opaque_px: 40 };
    const ownFile817 = { ...measured817, cut_ownership: [{ ...cutOwnership817 }], alternates: measured817.alternates?.map(a => ({ ...a, cut_ownership: [{ ...cutOwnership817 }] })) };
    writeParts(path, ownFile817);
    const ownText817 = readFileSync(path, 'utf8');
    const ownGood817 = serializeParts(readParts(path)) === ownText817 && readParts(path).alternates?.[0].cut_ownership?.[0].net_cleared_opaque_px === 40;
    const ownPlants817 = ['duplicate', 'moved +1', 'fill +1', 'net +1'].flatMap(what => ['base', 'alternate'].map(population => {
      const raw = structuredClone(ownFile817), rows = population === 'base' ? raw.cut_ownership : raw.alternates![0].cut_ownership;
      if (what === 'duplicate') rows.push({ ...rows[0] });
      else if (what === 'moved +1') rows[0].moved_in_opaque_px++;
      else if (what === 'fill +1') rows[0].under_filled_opaque_px++;
      else rows[0].net_cleared_opaque_px++;
      writeFileSync(path, JSON.stringify(raw));
      const err = refusals(() => readParts(path));
      return { what, population, ok: err?.problems.length === 1 && err.problems[0].code === (what === 'duplicate' ? 'PARTS_FIELD_TYPE' : 'PARTS_COUNTS_ADD_UP') && err.problems[0].detail.includes('required'), problems: err?.problems ?? [] };
    }));
    say('PT817_CUT_OWNERSHIP_ROUNDTRIP_AND_PLANTED_MOVE_FILL_NET_MUTANTS',
      ownGood817 && ownPlants817.every(p => p.ok), JSON.stringify({ ownGood817, plants: ownPlants817 }),
      'ownership is independent of colour equality; base and alternate records share the same indexed move/gross/fill/net arithmetic; legacy oracle stripping removes only the two new report fields');

    const altText131 = serializeParts({ ...file, alternates: [altSet([baseRec, upper, lower])] } as unknown as PartsFile);
    writeFileSync(path, altText131);
    const altOk = refusals(() => readParts(path));
    const altBack = altOk === null ? readParts(path) : null;
    const altCapBack = altBack?.alternates?.[0].records.find((q) => q.name === 'forearm_r')?.limb?.cap;
    say(
      'PT131_A_SET_RECORD_S_WELL_FORMED_CAP_READS_BACK_IN_ITS_FIXED_ORDER',
      altOk === null &&
        JSON.stringify(altCapBack) === '{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":28,"missing_px":12}' &&
        altBack !== null &&
        serializeParts(altBack) === altText131 &&
        !serializeParts(file).includes('alternates'),
      `the set's three records ${altOk === null ? 'read back' : codes(altOk)}, the cap as ${JSON.stringify(altCapBack)}; write, read, write gives ${altBack !== null && serializeParts(altBack) === altText131 ? 'identical' : 'DIFFERENT'} bytes; without alternates the bytes name them ${serializeParts(file).includes('alternates') ? 'SOMEWHERE' : 'nowhere'}`,
      'issue #620: the rule is the base records\' one, so a cap the base would read is read in a set too, and nothing about a well-formed set\'s bytes moves',
    );

    // PT132 — issue #620: a malformed cap in a set record is refused by name, once per planted fault, with the base
    // records' detail: a cap with no missing_px, a short_px whose sides (6 + 5 = 11) do not add up to missing_px 12, and
    // an unknown cap key. Two faulted sets in one file are two refusals, each naming its own set.
    const setFaults: Array<[string, Record<string, unknown>]> = [
      ['a set cap with no missing_px', { ...cap, missing_px: undefined }],
      ['a set cap whose short_px does not add up to missing_px', { ...cap, short_px: { left: 6, right: 5 } }],
      ['a set cap with an unknown key', { ...cap, weight: 1 }],
    ];
    const setObject = `${path} alternates[0] (set "three_quarter") part "forearm_r" field "limb" "cap"`;
    const setSeen = setFaults.map(([what, c]) => {
      const faulted = { ...lower, limb: { ...lower.limb, cap: c } };
      writeFileSync(path, JSON.stringify({ ...file, parts: [...file.parts, upper, faulted] }));
      const baseErr = refusals(() => readParts(path));
      writeFileSync(path, JSON.stringify({ ...file, alternates: [altSet([upper, faulted])] }));
      const err = refusals(() => readParts(path));
      const p0 = err?.problems[0];
      const b0 = baseErr?.problems[0];
      return {
        what,
        ok: err !== null && err.problems.length === 1 && p0?.code === 'PARTS_FIELD_TYPE' && p0.object === setObject && b0 !== undefined && b0.object === 'part "forearm_r" field "limb" "cap"' && p0.detail === b0.detail,
        got: `${codes(err)} at ${p0?.object === setObject ? 'the set\'s part' : JSON.stringify(p0?.object)}`,
      };
    });
    const twoSets = { ...file, alternates: [altSet([upper, { ...lower, limb: { ...lower.limb, cap: { ...cap, missing_px: undefined } } }]), altSet([{ ...lower, limb: { ...lower.limb, cap: { ...cap, weight: 1 } } }], 'profile')] };
    writeFileSync(path, JSON.stringify(twoSets));
    const twoErr = refusals(() => readParts(path));
    const twoObjects = twoErr?.problems.map((q) => q.object) ?? [];
    const twoOk =
      twoErr !== null &&
      twoErr.problems.length === 2 &&
      twoObjects[0] === setObject &&
      twoObjects[1] === `${path} alternates[1] (set "profile") part "forearm_r" field "limb" "cap"`;
    say(
      'PT132_A_MALFORMED_CAP_IN_A_SET_RECORD_IS_REFUSED_BY_NAME_ONCE_PER_FAULT',
      setSeen.every((o) => o.ok) && twoOk,
      `the positive control is PT131's set (${altOk === null ? 'reads' : codes(altOk)}); ${setSeen.map((o) => `${o.what} -> ${o.got}`).join('; ')}; two faulted sets -> ${twoErr === null ? 'reads clean' : `${twoErr.problems.length} refusal(s), ${twoObjects.map((q) => (q.startsWith(path) ? q.slice(path.length + 1) : q)).join(' | ')}`}`,
      'issue #620: a set record is cut and packed like a base part, and its cap is read by check as the base\'s is; a set cap read as written would let a malformed record through the one reader every stage trusts',
    );

    writeFileSync(path, JSON.stringify({ ...file, parts: [{ ...file.parts[0], name: 'Face' }, { ...file.parts[0], name: 'face' }] }));
    const ptCaseErr = refusals(() => readParts(path));
    writeFileSync(path, JSON.stringify({ ...file, parts: [{ ...file.parts[0], name: '\u00e9' }, { ...file.parts[0], name: 'e\u0301' }] }));
    const ptNfdErr = refusals(() => readParts(path));
    writeFileSync(path, JSON.stringify({ ...file, parts: [{ ...file.parts[0], name: '\u00e9' }, { ...file.parts[0], name: '\u00e9_side', from: 'full:topwear' }] }));
    const ptNearMissErr = refusals(() => readParts(path));
    say(
      'PT133_CASE_AND_UNICODE_COLLIDING_PART_NAMES_ARE_REFUSED_WITH_BOTH_NAMES',
      ptCaseErr?.problems.some((q) => q.code === 'PARTS_NAME_UNIQUE' && q.detail.includes('"Face"') && q.detail.includes('"face"')) === true &&
        ptNfdErr?.problems.some((q) => q.code === 'PARTS_NAME_UNIQUE' && q.detail.includes('"\u00e9"') && q.detail.includes('"e\u0301"')) === true &&
        ptNearMissErr === null,
      `Face + face -> ${codes(ptCaseErr)} (${ptCaseErr?.problems[0]?.detail ?? ''}); NFC é + NFD e\\u0301 -> ${codes(ptNfdErr)} (${ptNfdErr?.problems[0]?.detail ?? ''}); é + é_side -> ${codes(ptNearMissErr)}`,
      'issue #1172: readParts folds part names with NFC + lower-case in memory so both case and NFC/NFD part collisions are refused with both names',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runPartsSuite };
