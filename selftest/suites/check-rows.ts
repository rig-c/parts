import { checkRowFaults, checkRowCombinations } from '../../tools/check_row_scope.ts';
import { counter } from '../support.ts';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { FRAMED_HEAD, flatPainting, writeRun } from '../../fixtures/assemble_fixture.ts';
import { WIND_BAND_LINE, WIND_BAND_SPEC, type WindBandLine } from '../../src/check.ts';
import { composedFrameDirectory, readComposedStill } from '../../src/check-composed-frames.ts';
import { writeRequirements } from '../../fixtures/reqrig.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, type RecompositeRecord, readParts, serializeParts } from '../../src/parts.ts';
import { crop, encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { clothBuild, codes, isDriveRecord, readJsonFile, refusals, runCli, writeCheckRig } from '../../selftest.ts';
import { SO_BEND, SO_FULL, soConfig } from './check-motion-seam.ts';

// CK705_TINY_FIXTURE_CONSTRUCTOR_BEGIN
/** Constructor only: the exact same body is extracted and executed by the
 * private reader preflight; it cannot run a CLI, build, renderer or suite. */
function writeSeamScope705Fixtures(dir: string) {
  // Actual stock producer/reader integration, with no new public art. All
  // marker alpha lives in the same disjoint 2x2 square; only its transparent
  // extent changes (4,40,52), on one 96x96 source canvas.
  // At source x=60 the checked sets reach x=100 and112, beyond the base
  // edge attachment at x=98. They MUST drive common U growth themselves.
  const scopeHome705 = join(dir, 'source-grid-sets');
  writeCheckRig(scopeHome705, { canvas: { w: 96, h: 96 } });
  const scopeRig705 = JSON.parse(readFileSync(join(scopeHome705, 'rig.json'), 'utf8')) as {
    skeleton: { x: number; y: number; width: number; height: number };
    slots: Array<{ name: string; bone: string; attachment: string }>;
    skins: { default: Record<string, Record<string, Record<string, unknown>>> };
  };
  const scopeParts705 = readParts(join(scopeHome705, 'parts.json'));
  const marker705 = (width: number): Raster => {
    const image = newRaster(width, 4);
    for (let y = 1; y < 3; y++) for (let x = 1; x < 3; x++) image.data.set([80, 160, 40, 255], (y * width + x) * 4);
    return image;
  };
  // The rig keeps original full-size images; reference parts are exact source
  // crops inside D. This is the same original/cropped distinction as FS09,
  // not a change to rig geometry or removal of outside opaque error.
  const sourceCrops705: Array<{ fixture: string; original: string; reference: string; original_size: [number, number]; crop: [number, number, number, number]; authored_box: [number, number, number, number]; original_sha256: string; reference_sha256: string }> = [];
  const writeDrawing705 = (name: string, original: Raster, x: number, y: number, home = scopeHome705): Raster => {
    const w = Math.min(original.width, 96 - x), h = Math.min(original.height, 96 - y);
    if (w < 1 || h < 1) throw new Error('CK705_REFERENCE_CROP_EMPTY');
    const reference = crop(original, 0, 0, w, h);
    const originalBytes = encodePngBytes(original), referenceBytes = encodePngBytes(reference);
    writeFileSync(join(home, 'images', `${name}.png`), originalBytes);
    writeFileSync(join(home, 'parts', `${name}.png`), referenceBytes);
    sourceCrops705.push({ fixture: home === scopeHome705 ? 'normal' : 'defect', original: `images/${name}.png`, reference: `parts/${name}.png`, original_size: [original.width, original.height], crop: [0, 0, w, h], authored_box: [x, y, w, h], original_sha256: createHash('sha256').update(originalBytes).digest('hex'), reference_sha256: createHash('sha256').update(referenceBytes).digest('hex') });
    return reference;
  };
  const record705 = (image: Raster): PartRecord => ({ ...scopeParts705.parts[0], name: 'marker', from: 'full:mouth', x: 60, y: 2, w: image.width, h: image.height, opaque_px: image.data.filter((value, index) => index % 4 === 3 && value > OPAQUE_ALPHA_ABOVE).length });
  scopeParts705.parts.push(record705(writeDrawing705('marker', marker705(4), 60, 2)));
  scopeRig705.slots.unshift({ name: 'marker', bone: 'root', attachment: 'marker' });
  const attachment705 = (w: number, image: string): Record<string, unknown> => ({ image, x: scopeRig705.skeleton.x + 60 + w / 2, y: scopeRig705.skeleton.y + cropToSpineY(4, 96) });
  scopeRig705.skins.default.marker = { marker: attachment705(4, 'marker.png') };
  for (const width of [40, 52]) {
    const name = `extent${width}_marker`;
    const reference = writeDrawing705(name, marker705(width), 60, 2);
    scopeRig705.skins.default.marker[name] = attachment705(width, `${name}.png`);
    const recomposite705: RecompositeRecord = { mean_abs: 0, within_limit: 8, within_share: 1, error_limit: 40, error_px: 0, covered_alpha: 128, uncovered_error_px: 0, hole_count: 0, holes_listed: 5, holes: [] };
    (scopeParts705.alternates ??= []).push({ name: `extent${width}`, slots: { marker: name }, records: [record705(reference)], ghost_px: {}, recomposite: recomposite705 });
  }
  // One opaque texel at source x=95, the last column: a5x3 original
  // attachment, a3x3 reference crop, and two transparent original columns
  // extending outside the authored canvas.
  // A19 still reads transparent texels; the edge witness itself
  // is alpha 255, not a transparent marker's nominal extent.
  const edge705 = newRaster(5, 3);
  const edgeRgba705 = [250, 0, 180, 255];
  edge705.data.set(edgeRgba705, (1 * 5 + 2) * 4);
  const edgeReference705 = writeDrawing705('edge', edge705, 93, 45);
  scopeParts705.parts.push({ ...record705(edgeReference705), name: 'edge', x: 93, y: 45 });
  scopeRig705.slots.push({ name: 'edge', bone: 'root', attachment: 'edge' });
  scopeRig705.skins.default.edge = { edge: { image: 'edge.png', x: -48 + 93 + 2.5, y: cropToSpineY(45 + 1.5, 96) } };
  writeFileSync(join(scopeHome705, 'rig.json'), JSON.stringify(scopeRig705));
  writeFileSync(join(scopeHome705, 'parts.json'), serializeParts(scopeParts705));
  // Independent defect before the stock reading: front is fully opaque at
  // crop [24,32)x[32,40), while back has nonzero alpha there. Whitening only
  // parts/front.png therefore plants 8*8=64 cells with max-channel error 215
  // against the unchanged blue rig image. Both reference contributors remain
  // known on this patch; disjoint marker repacking cannot own that base error.
  const failHome705 = join(dir, 'source-grid-failure-scope');
  mkdirSync(failHome705);
  for (const name of ['rig.json', 'motion.json', 'parts.json', 'images', 'parts']) cpSync(join(scopeHome705, name), join(failHome705, name), { recursive: true });
  const failParts705 = readParts(join(failHome705, 'parts.json'));
  const failRig705 = JSON.parse(readFileSync(join(failHome705, 'rig.json'), 'utf8')) as typeof scopeRig705;
  const frontReference705 = readPng(join(failHome705, 'parts', 'front.png'));
  const frontImage705 = readPng(join(failHome705, 'images', 'front.png'));
  const backReference705 = readPng(join(failHome705, 'parts', 'back.png'));
  let knownPatch705 = 0;
  for (let y = 32; y < 40; y++) for (let x = 24; x < 32; x++) {
    const f = ((y - 20) * 26 + x - 18) * 4, b = (y * 30 + x - 4) * 4;
    if (frontImage705.data[f + 3] === 255 && backReference705.data[b + 3] > 0 && frontImage705.data[f] === 40) knownPatch705++;
    frontReference705.data.set([255, 255, 255, 255], f);
  }
  writeFileSync(join(failHome705, 'parts', 'front.png'), encodePngBytes(frontReference705));
  // The third drawing is last in the actual stack, but disjoint for base and
  // both extent alternatives. The new alternative alone moves its actual
  // 8x8 opaque square onto that same patch; its reference remains at (60,2).
  // This planted posed/third-occlusion defect keeps the counted pair names
  // back/front: no reference marker is present at the original pair's patch.
  failRig705.slots = [...failRig705.slots.filter(slot => slot.name !== 'marker'), failRig705.slots.find(slot => slot.name === 'marker')!];
  const cover705 = newRaster(10, 10);
  for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) cover705.data.set([80, 160, 40, 255], (y * 10 + x) * 4);
  const coverReference705 = writeDrawing705('cover_marker', cover705, 60, 2, failHome705);
  failRig705.skins.default.marker.cover_marker = { image: 'cover_marker.png', x: -48 + 23 + 5, y: cropToSpineY(31 + 5, 96) };
  failParts705.alternates!.push({ name: 'cover', slots: { marker: 'cover_marker' },
    records: [record705(coverReference705)], ghost_px: {}, recomposite: { ...failParts705.alternates![0].recomposite! } });
  // Exactly one additional opaque source sample, outside authored D but
  // inside the already declared extent52 quad: crop (60+40,2+1)=(100,3).
  // The other four marker samples, original back/front geometry and art,
  // and both disjoint transparent-extent alternatives remain byte-identical.
  // Background is read from the actual stock frame below, not guessed RGB.
  const outsideMarker705 = marker705(52);
  const outsideRgba705 = [80, 160, 40, 255];
  outsideMarker705.data.set(outsideRgba705, (1 * 52 + 40) * 4);
  const outsideReference705 = writeDrawing705('outside_marker', outsideMarker705, 60, 2, failHome705);
  failRig705.skins.default.marker.outside_marker = attachment705(52, 'outside_marker.png');
  failParts705.alternates!.push({ name: 'outside', slots: { marker: 'outside_marker' },
    records: [record705(outsideReference705)], ghost_px: {}, recomposite: { ...failParts705.alternates![0].recomposite! } });
  writeFileSync(join(failHome705, 'rig.json'), JSON.stringify(failRig705));
  writeFileSync(join(failHome705, 'parts.json'), serializeParts(failParts705));
  const normalCrops705 = sourceCrops705.filter(row => row.fixture === 'normal');
  const defectCrops705 = [...normalCrops705.map(row => ({ ...row, fixture: 'defect' })), ...sourceCrops705.filter(row => row.fixture === 'defect')];
  writeFileSync(join(scopeHome705, 'SOURCE-CROPS.json'), JSON.stringify(normalCrops705));
  writeFileSync(join(failHome705, 'SOURCE-CROPS.json'), JSON.stringify(defectCrops705));
  return { scopeHome705, failHome705, knownPatch705, edgeRgba705, outsideRgba705, sourceCrops705: [...normalCrops705, ...defectCrops705] };
}
// CK705_TINY_FIXTURE_CONSTRUCTOR_END

/** One generated CLI check exposes every scope/kind, without changing art. */
export function runRowScopeFixture1089(dir: string): { status: number; figures: Record<string, unknown> | null; combinations: string[]; faults: string[]; omissionCaught: boolean } {
  mkdirSync(dir, { recursive: true });
  writeRun(join(dir, 'full'), SO_FULL);
  writeRun(join(dir, 'head'), FRAMED_HEAD);
  writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
  writeFileSync(join(dir, 'animations.json'), JSON.stringify(SO_BEND));
  const config = join(dir, 'config.json');
  writeFileSync(config, JSON.stringify(soConfig(true)));
  const stage = join(dir, 'built');
  const built = runCli(['build', '--config', config, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', stage]);
  if (built.status !== 0) throw new Error(`row fixture baseline refused: ${built.out}`);
  // A false binding declaration is the part finding; pixels and rig stay fixed.
  const partsPath = join(stage, 'parts.json');
  const parts = JSON.parse(readFileSync(partsPath, 'utf8')) as PartsFile;
  const lower = parts.parts.find(p => p.name === 'forearm_r');
  if (lower?.limb === undefined) throw new Error('row fixture has no lower limb');
  lower.limb.bone = 'root';
  writeFileSync(partsPath, JSON.stringify(parts));
  // The old support digest belongs to the unplanted manifest, not this fixture.
  rmSync(join(stage, 'part_support_domains.json'), { force: true });
  const rig = JSON.parse(readFileSync(join(stage, 'rig', 'rig.json'), 'utf8')) as { skeleton: { x: number; y: number; height: number }; bones: Array<{ name: string; x?: number; y?: number }> };
  const root = rig.bones[0], at = [(root.x ?? 0) - rig.skeleton.x, rig.skeleton.height - ((root.y ?? 0) - rig.skeleton.y)];
  const req = join(dir, 'requirements.json');
  writeRequirements(req, { requirements: [], fixed_skeleton: { source: 'generated root origin and a planted displaced observation', within_px: 0,
    joints: [{ name: 'aligned', bone: root.name, at }, { name: 'displaced', bone: root.name, at: [at[0] + 10, at[1]] }] } });
  const checked = runCli(['check', '--rig', join(stage, 'rig'), '--parts', stage, '--requirements', req, '--out', join(dir, 'check'), '--no-extremes', '--json']);
  const figures = readJsonFile(join(dir, 'check', 'check.json'));
  const faults = checkRowFaults(figures);
  const omitted = structuredClone(figures);
  let planted = false;
  const omit = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(omit);
    else if (isDriveRecord(v)) {
      if (!planted && v.row_scope !== undefined) { delete v.row_kind; planted = true; }
      Object.values(v).forEach(omit);
    }
  };
  omit(omitted);
  return { status: checked.status, figures, combinations: checkRowCombinations(figures), faults,
    omissionCaught: planted && checkRowFaults(omitted).some(f => f.includes('row_kind')) };
}

/** Review controls: declared wind bars and a changed alternate's console. */
export function runRowReviewFixture1089(dir: string) {
  mkdirSync(dir, { recursive: true });
  const clothRoot = join(dir, 'cloth');
  mkdirSync(clothRoot);
  const cloth = clothBuild(clothRoot, 'rows');
  if (cloth.rig.status !== 0 || cloth.check?.status !== 0) throw new Error('wind-row fixture baseline did not pass');
  const spec = join(dir, 'wind-band.json');
  writeFileSync(spec, JSON.stringify({ spec: WIND_BAND_SPEC, min: 0, max: 8, step: 4, fps: 12, max_gap: 50, max_ghost: 20,
    pairs: ['hair_back:face', 'hair_back:skirt'] }));
  const windOut = join(dir, 'wind-check');
  const wind = runCli(['check', '--rig', cloth.out, '--parts', cloth.parts, '--out', windOut, '--wind-band', spec, '--no-extremes']);
  const windFigures = readJsonFile(join(windOut, 'check.json'));
  const band = windFigures?.[WIND_BAND_LINE] as WindBandLine | undefined;
  const kind = (row: unknown): unknown => (row as Record<string, unknown>).row_kind;
  const pairKinds = band?.pairs.map(row => ({ pair: row.pair, holds: row.holds_all, kind: kind(row), steps: row.steps.map(step => ({ holds: step.holds, kind: kind(step) })) })) ?? [];
  const windPass = wind.status === 0 && pairKinds.some(row => row.holds) && pairKinds.some(row => !row.holds) &&
    pairKinds.every(row => row.kind === (row.holds ? 'evidence' : 'finding') && row.steps.every(step => step.kind === (step.holds ? 'evidence' : 'finding'))) &&
    pairKinds.flatMap(row => row.steps).some(step => !step.holds);
  const scopeRoot = join(dir, 'scope');
  mkdirSync(scopeRoot);
  const { scopeHome705 } = writeSeamScope705Fixtures(scopeRoot);
  const scopeOut = join(dir, 'scope-check');
  const scope = runCli(['check', '--rig', scopeHome705, '--out', scopeOut, '--all-sets', '--no-extremes']);
  const figures = readJsonFile(join(scopeOut, 'check.json'));
  const sets = figures?.sets as Record<string, { seam_scope?: { changes?: unknown[] } }> | undefined;
  const changes = Object.values(sets ?? {}).flatMap(set => set.seam_scope?.changes ?? []);
  const consoleRows = scope.out.split('\n').filter(line => line.startsWith('  seam scope ('));
  const consolePass = scope.status === 0 && changes.length > 0 && consoleRows.length > 0 &&
    changes.some(row => kind(row) === 'evidence') && consoleRows.every(line => !/row_scope|row_kind|row_subjects/.test(line));
  return { windPass, consolePass, pairKinds, consoleRows, changes: changes.length, windStatus: wind.status, scopeStatus: scope.status,
    windOut, scopeOut, scopeHome: scopeHome705, clothRig: cloth.out, clothParts: cloth.parts, spec };
}

function runComposedFrameBoundaryCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  mkdirSync(dir, { recursive: true });
  const sidecar = join(dir, 'frames.json');
  const roster = [{ animation: 'step', dir: 'gait' }, { animation: 'turn', dir: 'pivot' }];
  writeFileSync(sidecar, JSON.stringify({ sets: roster }));
  const resolve = composedFrameDirectory(dir);
  const resolved = [resolve('step'), resolve('turn')];
  const plants = [
    [roster[1]],
    [...roster, { animation: 'step', dir: 'second' }],
    [roster[0], { ...roster[1], dir: 'GAIT' }],
    [roster[0], { ...roster[1], dir: '' }],
  ];
  const refusalsByRoster = plants.map(sets => {
    writeFileSync(sidecar, JSON.stringify({ sets }));
    return refusals(() => composedFrameDirectory(dir)('step'));
  });
  say('CK1861_VISUAL_COMPOSED_FRAME_ROSTER_RESOLVES_UNAMBIGUOUS_DIRECTORIES',
    resolved[0] === join(dir, 'gait') && resolved[1] === join(dir, 'pivot') &&
    refusalsByRoster.every(error => error?.problems.length === 1 && error.problems[0].code === 'FRAMES_SIDECAR'),
    refusalsByRoster.map(codes).join(' | '), 'the renderer supplies the directory names; missing, duplicate, case-folded and empty references cannot choose a frame set');

  const setDir = join(dir, 'still');
  mkdirSync(setDir);
  const viewport = { x: -0.5, y: 0, width: 1, height: 1, scale: 1, pixelWidth: 1, pixelHeight: 1 };
  const still = (written: number) => writeFileSync(sidecar, JSON.stringify({
    spec: 'rigc-frames/1', viewport, background: [0, 0, 0, 255],
    sets: [{ dir: 'still', animation: 'still', fps: 10, sampled: written, written, stride: 1, duration: 0 }],
  }));
  const frame = join(setDir, 'f0.png');
  writeFileSync(frame, encodePngBytes(newRaster(1, 1)));
  still(1);
  const valid = readComposedStill(dir);
  rmSync(frame);
  still(0);
  const empty = refusals(() => readComposedStill(dir));
  say('CK1861_VISUAL_COMPOSED_STILL_REQUIRES_A_RENDERED_FRAME',
    valid.frames.length === 1 && valid.frames[0].index === 0 && empty?.problems.length === 1 && empty.problems[0].code === 'FRAMES_SIDECAR',
    codes(empty), 'the one-frame twin reads at frame zero and a count-consistent empty render refuses before pixel measurement');
}

function runRowScopeCases1089(dir: string, say: ReturnType<typeof counter>['say']): void {
  runComposedFrameBoundaryCases(join(dir, 'visual-boundaries'), say);
  const result = runRowScopeFixture1089(dir);
  const wanted = ['pair/evidence', 'pair/finding', 'part/evidence', 'part/finding', 'rig/evidence', 'rig/finding'];
  say('CK1060_CHECK_JSON_ROWS_CARRY_EVERY_SCOPE_AND_KIND', result.status === 1 && result.figures?.PASS === false && JSON.stringify(result.combinations) === JSON.stringify(wanted) && result.faults.length === 0,
    JSON.stringify({ exit: result.status, combinations: result.combinations, faults: result.faults }), 'generated limb seam warning, false binding and displaced art observation cover all six combinations through check --json');
  say('CK1061_A_PLANTED_ROW_METADATA_OMISSION_IS_REFUSED', result.omissionCaught,
    `missing row_kind ${result.omissionCaught ? 'caught' : 'MISSED'}`, 'every emitted object-array row and named requirement row is checked, including nested raw evidence');
  const review = runRowReviewFixture1089(join(dir, 'review'));
  say('CK1062_WIND_BAND_BREAKS_ARE_FINDINGS_AND_HOLDING_ROWS_ARE_EVIDENCE', review.windPass,
    JSON.stringify(review.pairKinds), 'pair and step kinds follow their declared gap/ghost holding predicates, including positive and negative controls');
  say('CK1063_ALTERNATE_SEAM_SCOPE_CONSOLE_KEEPS_LEGACY_CHANGES', review.consolePass,
    JSON.stringify({ status: review.scopeStatus, changes: review.changes, lines: review.consoleRows }), 'actual changed alternate rows keep JSON metadata while the per-set human-readable line excludes it');
}

export { runRowScopeCases1089, writeSeamScope705Fixtures };
