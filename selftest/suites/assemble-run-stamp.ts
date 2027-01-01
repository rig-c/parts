import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, join, posix, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PartsError } from '../../src/errors.ts';
import { writePng } from '../../src/raster/png.ts';
import {
  argvReplayProblems, bindAssembleWrapperInputs, bindBuildWrapperInputs, buildRunRecord, effectiveArgv, recordArgv,
  RUN_STAMP_FILE, RUN_STAMP_SPEC, type RunStamp, type RunStampInput, writeRunStamp,
} from '../../src/runstamp.ts';
import {
  assembleConfig, paint, EXPECTED_PARTS, FULL_LAYERS, flatPainting, HEAD_LAYERS, PLAN,
  writeAssembleFixture,
} from '../../fixtures/assemble_fixture.ts';
import { writeArtistFixture } from '../../fixtures/artist.ts';
import { assemble, FIGURE_MASK_FILE } from '../../src/assemble.ts';
import { exportLayers, readPsdLayers } from '../../src/layers.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { rigJsonText } from '../../src/rig.ts';
import { writeVisibilityRecord } from '../../src/visibility.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

function readWrapperPngStamp(out: string): RunStamp | null {
  const file = join(out, RUN_STAMP_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as RunStamp : null;
}

function refusedBy(run: () => unknown): string {
  try {
    run();
    return 'accepted';
  } catch (err) {
    if (!(err instanceof PartsError)) throw err;
    return err.problems.map(({ code }) => code).join(',');
  }
}

function runStampBoundaryChecks(dir: string, say: FixtureCaseReporter): void {
  const root = join(dir, 'stamp-boundary');
  const outDir = join(root, 'out');
  const configPath = join(root, 'config.json');
  mkdirSync(join(outDir, 'report'), { recursive: true });
  writeFileSync(configPath, '{}\n');
  writeFileSync(join(outDir, 'report', 'data.json'), '{"rows":[]}\n');
  writeFileSync(join(outDir, 'report', RUN_STAMP_FILE), '{}\n');
  symlinkSync(configPath, join(outDir, 'escaped.json'), 'file');
  symlinkSync(join(outDir, 'report'), join(outDir, 'report', 'again'), 'junction');
  const time = '2026-01-01T00:00:00.000Z';
  const base = { pkg: { name: '@rig-c/parts', version: '0.0.0' }, startedAt: time, finishedAt: time, outDir };
  const input: RunStampInput = { ...base, command: 'assemble', configPath, outputPaths: ['report/data.json'] };
  const check = { ...base, command: 'check' as const, argv: ['check'] };
  const outputRule = 'RUN_STAMP_OUTPUT_PATH';
  const pathRefusals = ['../config.json', '/report/data.json', 'report/./data.json', 'escaped.json', 'missing.json']
    .map(path => refusedBy(() => writeRunStamp({ ...input, outputPaths: [path] })));
  const cycle = refusedBy(() => buildRunRecord({ ...check, outputs: ['report/'] }));
  const unrecorded = !existsSync(join(outDir, RUN_STAMP_FILE));
  rmSync(join(outDir, 'report', 'again'));
  const record = buildRunRecord({ ...check, outputs: ['optional/', 'report/', 'report/data.json'] });
  const stamp = writeRunStamp({ ...input, outputPaths: ['report/data.json', 'report/data.json'] });
  const goodPaths = stamp.config.path === '../config.json' && stamp.outputs.length === 1 &&
    stamp.outputs[0].path === 'report/data.json' && isDeepStrictEqual(stamp.outputs, record.outputs);
  say('AS1859A_RUN_OUTPUTS_STAY_UNDER_OUT_AND_OPTIONAL_REPORTS_MAY_BE_ABSENT',
    pathRefusals.every(code => code === outputRule) && cycle === outputRule && unrecorded && goodPaths,
    `path refusals ${pathRefusals.join(',')}; directory cycle ${cycle}; refused stamp absent ${unrecorded}; matching output hashes ${goodPaths}`,
    'Output filenames must resolve under the output root. Config replay may still point outside it, and check may omit an optional report.');

  const full = join(root, 'full');
  const manifest = { path: join(full, 'layers.json'), sha256: 'a'.repeat(64), givenAsDirectory: true };
  const row = { path: join(full, 'x.png'), sha256: 'b'.repeat(64) };
  const readings = (pngs: Array<typeof row>) => ({ full: { manifest, pngs }, head: { pngs: [] } });
  const invalidDigest = { ...row, sha256: '' };
  const goodWrapper = bindAssembleWrapperInputs(readings([row, row]))?.pngs;
  const badDigest = refusedBy(() => bindAssembleWrapperInputs(readings([invalidDigest])));
  const sparsePng = refusedBy(() => bindAssembleWrapperInputs(readings(new Array<typeof row>(1))));
  const pathFirst = refusedBy(() => bindBuildWrapperInputs({
    ...readings([invalidDigest]),
    alts: [readings([{ ...row, path: join(root, 'outside.png') }])],
  }));
  const conflictFirst = refusedBy(() => bindBuildWrapperInputs({
    ...readings([invalidDigest]),
    alts: [readings([row, { ...row, sha256: 'c'.repeat(64) }])],
  }));
  say('AS1859B_WRAPPER_PATH_AND_CONFLICT_REFUSALS_PRECEDE_MALFORMED_DIGESTS',
    goodWrapper?.length === 1 && goodWrapper[0].path === 'x.png' && goodWrapper[0].sha256 === row.sha256 &&
      badDigest === 'ASSEMBLE_WRAPPER_PNG_DIGEST' && sparsePng === 'ASSEMBLE_WRAPPER_PNG_PATH' &&
      pathFirst === 'ASSEMBLE_WRAPPER_PNG_PATH' && conflictFirst === 'ASSEMBLE_WRAPPER_PNG_CONFLICT',
    `good rows ${goodWrapper?.length}; malformed digest ${badDigest}; sparse row ${sparsePng}; alternate path ${pathFirst}; alternate conflict ${conflictFirst}`,
    'Identical reads collapse to one digest. Incomplete rows refuse by name, and existing alternate refusals retain precedence.');

  const table = { valued: ['--source', '--out', '--label'], switches: ['--all'], paths: ['--source', '--out'] };
  const args = ['--label', 'a', '--out', 'out', '--source', 'art.png', '--label', 'b', '--all'];
  const argv = recordArgv('check', args, table, 'out', '/work', posix, path => path);
  const sparseArgv = ['--label', 'hole'];
  Reflect.deleteProperty(sparseArgv, 1);
  const sparseValue = refusedBy(() => effectiveArgv(sparseArgv, table, '/work', posix));
  const inherited = Object.create({ '--label': () => 'inherited' }) as Record<string, (value: string) => string>;
  const ownValue = effectiveArgv(['--label', 'literal'], { ...table, compound: inherited }, '/work', posix).get('--label');
  say('AS1859C_ARGV_REPLAY_REQUIRES_EXPLICIT_TOKENS_AND_COMPOUND_HANDLERS',
    argv.join(' ') === 'check --source ../art.png --out . --label a --label b --all' &&
      argvReplayProblems('check', args, argv, table, 'out', '/work', posix).length === 0 &&
      sparseValue === 'RUN_RECORD_ARGV' && ownValue?.[0] === 'literal',
    `recorded ${argv.join(' ')}; sparse value ${sparseValue}; inherited compound result ${ownValue?.[0]}`,
    'Replay keeps flag-table order, path rebasing and repeated values. A hole is refused and a prototype handler does not rewrite a value.');
}

function runVisibilityTieControl(dir: string, say: FixtureCaseReporter): void {
  const parts = join(dir, 'parts');
  mkdirSync(parts, { recursive: true });
  const inputs = [
    { name: 'back hair', left: 1, levels: [255, 12, 12, 0, 0, 3], alphas: [255, 128, 128, 127, 255, 254] },
    { name: 'face', left: 2, levels: [11, 11, 255, 0, 4], alphas: [255, 255, 255, 128, 255] },
    { name: 'topwear', left: 2, levels: [10, 9, 253, 255, 8], alphas: [128, 255, 128, 255, 127] },
  ];
  const layers = inputs.map(({ name, left, levels, alphas }, i) => {
    const art = newRaster(levels.length, 1), depth = newRaster(levels.length, 1);
    for (const [x, level] of levels.entries()) {
      art.data.set([40, 50, 60, alphas[x]], x * 4);
      depth.data.set([level, level, level, 255], x * 4);
    }
    writePng(join(parts, name + '.png'), art);
    writePng(join(parts, name + '_depth.png'), depth);
    return { name, left, top: 1, right: left + levels.length, bottom: 2, depth_median: i,
      filename: `art-${i}.png`, depth_filename: `depth-${i}.png` };
  });
  writeFileSync(join(dir, 'layers.json'), JSON.stringify({ width: 7, height: 2, layers }));
  const manifest = writeVisibilityRecord(dir, { prompt_id: 'tie-fixture', input_sha256: 'a'.repeat(64), graph_sha256: 'b'.repeat(64) });
  const masks = manifest.layers.map(({ record }) => [...readFileSync(join(dir, record.path))]);
  const expected = [[1, 4, 2, 0, 4, 4], [4, 2, 3, 4, 4], [4, 1, 3, 4, 0]];
  say('AS1876B_VISIBILITY_TIES_FOLLOW_THE_FINAL_NEAREST_DEPTH',
    isDeepStrictEqual(masks, expected), JSON.stringify(masks),
    'Offset crops cover a lone maximum-depth sample, tie chains, stale tie and partial flags, the alpha floor, and equal-depth ties.');
}

export function runWrapperPngStampChecks(
  dir: string,
  say: FixtureCaseReporter,
  { ROOT, failLine, failLines, filesUnder, runCli }: Pick<AssembleSuiteDependencies, 'ROOT' | 'failLine' | 'failLines' | 'filesUnder' | 'runCli'>,
): void {
  runStampBoundaryChecks(dir, say);
  runVisibilityTieControl(join(dir, 'visibility-ties'), say);
  type WrapperPngRow = NonNullable<RunStamp['wrapper_pngs']>[number];
  const { renameSync } = require('node:fs') as typeof import('node:fs');
  const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
  const full = join(dir, 'full');
  const head = join(dir, 'head');
  const manifest = join(full, 'layers.json');
  const config = join(dir, 'config.json');
  const inactiveConfig = join(dir, 'inactive.json');
  const source = join(dir, 'painting.png');
  const baseConfig = assembleConfig();
  writeAssembleFixture(dir, { ...baseConfig, depth: {
    zScale: 24, full: { layers: { 'front hair': { image: 'full/author-depth.png', near: 'black', zScale: 24 } } },
  } });
  writeFileSync(inactiveConfig, JSON.stringify(baseConfig));
  type LayerRow = { name: string; filename: string; depth_filename?: string; depth_median: number | null; left: number; top: number; right: number; bottom: number };
  const readManifest = (file: string): { width: number; height: number; layers: LayerRow[] } => JSON.parse(readFileSync(file, 'utf8'));
  const fullManifest = readManifest(manifest);
  const topwear = fullManifest.layers.find(l => l.name === 'topwear')!;
  const headwear = fullManifest.layers.find(l => l.name === 'headwear')!;
  const neck = fullManifest.layers.find(l => l.name === 'neck')!;
  topwear.filename = 'Z-topwear.png';
  headwear.filename = 'a-headwear.png';
  headwear.depth_filename = 'raw-headwear-depth.png';
  neck.filename = neck.depth_filename = 'neck-scalar.png';
  fullManifest.layers.push(
    { ...headwear, name: 'headwear:hidden', filename: 'hidden-headwear.png', depth_filename: undefined, depth_median: null },
    { ...neck, name: 'front hair', filename: 'front-hair.png', depth_filename: undefined },
  );
  const editedPng = join(full, topwear.filename);
  const duplicatePng = join(full, neck.filename);
  renameSync(join(full, 'parts', 'topwear.png'), editedPng);
  renameSync(join(full, 'parts', 'headwear.png'), join(full, headwear.filename));
  rmSync(join(full, 'parts', 'neck.png'));
  const scalar = (w: number, h: number, level: number): Uint8Array => encodePngBytes(paint(w, h, [level, level, level], []));
  writeFileSync(duplicatePng, scalar(3, 3, 70));
  copyFileSync(duplicatePng, join(full, 'front-hair.png'));
  copyFileSync(duplicatePng, join(full, 'author-depth.png'));
  copyFileSync(join(full, headwear.filename), join(full, 'hidden-headwear.png'));
  copyFileSync(editedPng, join(full, 'unlisted.png'));
  const depthFallback = 'parts/headwear_depth.png';
  writeFileSync(join(full, depthFallback), scalar(16, 12, 100));
  const manifestText = JSON.stringify(fullManifest, null, 2) + '\n';
  writeFileSync(manifest, manifestText);

  const rows = (role: WrapperPngRow['role'], directory: string, paths: readonly string[]): WrapperPngRow[] =>
    paths.map(path => ({ role, path, sha256: sha(readFileSync(join(directory, path))) }));
  const fullArtPaths = ['Z-topwear.png', 'a-headwear.png', 'front-hair.png', 'hidden-headwear.png', 'neck-scalar.png',
    'parts/back hair.png', 'parts/bottomwear.png', 'parts/footwear.png'];
  const expectedHead = rows('head', head, ['parts/back hair.png', 'parts/face.png']);
  const expectedWithoutDepth = [...rows('full', full, fullArtPaths), ...expectedHead];
  const expected = [...rows('full', full, [...fullArtPaths, depthFallback]), ...expectedHead];
  const run = (out: string, configPath = config, preload?: string, inputs = { source, full: manifest, head }) => {
    const args = ['assemble', '--source', inputs.source, '--full', inputs.full, '--head', inputs.head, '--config', configPath, '--out', out];
    if (preload === undefined) return runCli(args);
    const result = spawnSync('bun', ['--preload', preload, join(ROOT, 'cli.ts'), ...args], { cwd: ROOT, encoding: 'utf8' });
    return { status: result.status ?? 1, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
  };
  const outputHashes = (out: string) => filesUnder(out).filter(p => p !== RUN_STAMP_FILE).map(p => p.split(sep).join('/')).sort()
    .map(path => ({ path, sha256: sha(readFileSync(join(out, path))) }));
  const runDetail = (result: ReturnType<typeof run>): string =>
    result.status === 0 ? 'exit 0' : `exit ${result.status}: ${result.out.trim().split(/\r?\n/).map(line => line.trim()).join(' | ').slice(0, 600)}`;
  const configBytes = readFileSync(config);
  const headManifest = join(head, 'layers.json');
  const headManifestBytes = readFileSync(headManifest);
  const beforeOut = join(dir, 'before');
  const before = run(beforeOut);
  const beforeStamp = readWrapperPngStamp(beforeOut);
  const beforeOutputs = outputHashes(beforeOut);
  const changedPng = join(dir, 'changed.png');
  const originalPng = readFileSync(editedPng);
  const changedLayer = readPng(editedPng);
  for (let i = 0; i < changedLayer.data.length; i += 4) changedLayer.data.set([8, 36, 212], i);
  writePng(changedPng, changedLayer);
  const newPngSha = sha(readFileSync(changedPng));
  const oldManifestSha = sha(Buffer.from(manifestText));
  copyFileSync(changedPng, editedPng);
  const editedOut = join(dir, 'edited');
  const edited = run(editedOut);
  const editedStamp = readWrapperPngStamp(editedOut);
  const expectedEdited = [{ ...expected[0], sha256: newPngSha }, ...expected.slice(1)];
  const faults: string[] = [];
  if (before.status !== 0 || edited.status !== 0) faults.push(`CLI exits: baseline ${runDetail(before)}, edited ${runDetail(edited)}`);
  if (newPngSha === expected[0].sha256) faults.push(`source PNG digest must change: ${expected[0].sha256} -> ${newPngSha}`);
  for (const [file, oldBytes] of [[config, configBytes], [manifest, Buffer.from(manifestText)], [headManifest, headManifestBytes]] as const) {
    const newBytes = readFileSync(file);
    if (!oldBytes.equals(newBytes)) faults.push(`unchanged input bytes ${relative(dir, file)}: ${sha(oldBytes)} -> ${sha(newBytes)}`);
  }
  for (const [label, wanted, baseline, revised] of [
    ['config', sha(configBytes), beforeStamp?.config, editedStamp?.config],
    ['full manifest', oldManifestSha, beforeStamp?.inputs?.find(row => row.role === 'full'), editedStamp?.inputs?.find(row => row.role === 'full')],
    ['head manifest', sha(headManifestBytes), beforeStamp?.inputs?.find(row => row.role === 'head'), editedStamp?.inputs?.find(row => row.role === 'head')],
  ] as const) {
    if (baseline?.sha256 !== wanted || !isDeepStrictEqual(baseline, revised)) {
      faults.push(`unchanged stamp ${label}, expected digest ${wanted}: ${JSON.stringify(baseline ?? null)} -> ${JSON.stringify(revised ?? null)}`);
    }
  }
  if (!isDeepStrictEqual(beforeStamp?.inputs, editedStamp?.inputs)) {
    faults.push(`unchanged inputs array: ${JSON.stringify(beforeStamp?.inputs ?? null)} -> ${JSON.stringify(editedStamp?.inputs ?? null)}`);
  }
  for (const [label, wanted, actual] of [
    ['baseline', expected, beforeStamp?.wrapper_pngs], ['edited', expectedEdited, editedStamp?.wrapper_pngs],
  ] as const) {
    if (JSON.stringify(actual) === JSON.stringify(wanted)) continue;
    const mismatch = wanted.findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(actual?.[i]));
    const i = mismatch === -1 ? wanted.length : mismatch;
    faults.push(`${label} wrapper_pngs: expected ${wanted.length} rows, got ${actual?.length ?? 'absent'}; row ${i} expected ${JSON.stringify(wanted[i] ?? null)}, got ${JSON.stringify(actual?.[i] ?? null)}`);
  }
  say('AS1645_ASSEMBLE_STAMP_CHANGES_EXACTLY_ONE_WRAPPER_PNG_DIGEST_AFTER_PNG_EDIT', faults.length === 0,
    faults.length === 0 ? `both exits 0; identical manifest and config bytes; one of ${expected.length} rows changed, full/${topwear.filename}: ${expected[0].sha256} -> ${newPngSha}` : faults.join(' | '),
    'Exact row JSON holds role, path, SHA-256, code-unit order, selected fallback, hidden and drawn art, and the same relative path in both roles.');

  writeFileSync(editedPng, originalPng);
  const editedManifest = join(dir, 'changed-manifest.json');
  // Valid JSON with different bytes even though its wrapper declarations are unchanged.
  writeFileSync(editedManifest, manifestText + '\n');

  const latePreload = join(dir, 'before-stamp.ts');
  writeFileSync(latePreload, `import { mock } from 'bun:test';
  import { copyFileSync } from 'node:fs';
  import * as stamp from ${JSON.stringify(join(ROOT, 'src', 'runstamp.ts'))};
  const original = { ...stamp };
  mock.module(${JSON.stringify(join(ROOT, 'src', 'runstamp.ts'))}, () => ({
    ...original,
    writeRunStamp(input: Parameters<typeof original.writeRunStamp>[0]) {
      if (input.command !== 'assemble') throw new Error('expected the assemble stamp');
      copyFileSync(${JSON.stringify(changedPng)}, ${JSON.stringify(editedPng)});
      copyFileSync(${JSON.stringify(editedManifest)}, ${JSON.stringify(manifest)});
      return original.writeRunStamp(input);
    },
  }));
  `);
  const lateOut = join(dir, 'late');
  const late = run(lateOut, config, latePreload);
  const lateStamp = readWrapperPngStamp(lateOut);
  const newManifestSha = sha(readFileSync(editedManifest));
  const editsReachedDisk = sha(readFileSync(editedPng)) === newPngSha && sha(readFileSync(manifest)) === newManifestSha;
  const lateFullDigest = lateStamp?.inputs?.find(row => row.role === 'full')?.sha256;
  const lateOutputsMatch = beforeOutputs.length > 0 && isDeepStrictEqual(outputHashes(lateOut), beforeOutputs)
    && isDeepStrictEqual(lateStamp?.outputs, beforeOutputs);
  say('AS1646_ASSEMBLE_STAMP_KEEPS_DECODED_PNG_AND_MANIFEST_BYTES_AFTER_LATE_EDITS',
    before.status === 0 && late.status === 0 && editsReachedDisk && oldManifestSha !== newManifestSha
      && newPngSha !== expected[0].sha256 && lateFullDigest === oldManifestSha
      && isDeepStrictEqual(lateStamp?.inputs, beforeStamp?.inputs)
      && isDeepStrictEqual(lateStamp?.wrapper_pngs, expected) && lateOutputsMatch,
    `baseline ${runDetail(before)}, late ${runDetail(late)}; edits on disk ${editsReachedDisk}; old manifest ${lateFullDigest === oldManifestSha}; ${beforeOutputs.length} old outputs equal ${lateOutputsMatch}`,
    'The Bun preload edits both real input files after the real stage returned and immediately before delegating to the real stamp writer.');

  // Restore the manifest before the inactive and refusal controls reuse this wrapper.
  writeFileSync(manifest, manifestText);
  copyFileSync(changedPng, editedPng);

  const inactiveOut = join(dir, 'inactive');
  const inactive = run(inactiveOut, inactiveConfig);
  const inactiveStamp = readWrapperPngStamp(inactiveOut);
  const expectedInactive = [{ ...expectedWithoutDepth[0], sha256: newPngSha }, ...expectedWithoutDepth.slice(1)];
  say('AS1647_ASSEMBLE_STAMP_INCLUDES_ONLY_ACTIVE_WRAPPER_DEPTH_AND_DEDUPES_MATCHING_READS',
    before.status === 0 && inactive.status === 0 && isDeepStrictEqual(beforeStamp?.wrapper_pngs, expected)
      && isDeepStrictEqual(inactiveStamp?.wrapper_pngs, expectedInactive),
    `active ${runDetail(before)}, inactive ${runDetail(inactive)}; wrapper rows ${beforeStamp?.wrapper_pngs?.length ?? 0}/${inactiveStamp?.wrapper_pngs?.length ?? 0}`,
    'One file serves as both drawn art and active scalar depth and keeps one row. The wrapper depth fallback appears when active; the authored config sheet and unlisted PNG stay out.');

  const conflictBytes = scalar(3, 3, 120);
  const conflictReplacement = join(dir, 'conflict-replacement.png');
  writeFileSync(conflictReplacement, conflictBytes);
  const conflictPreload = join(dir, 'between-decodes.ts');
  writeFileSync(conflictPreload, `import { mock } from 'bun:test';
  import { copyFileSync } from 'node:fs';
  import * as png from ${JSON.stringify(join(ROOT, 'src', 'raster', 'png.ts'))};
  const original = { ...png };
  let changed = false;
  mock.module(${JSON.stringify(join(ROOT, 'src', 'raster', 'png.ts'))}, () => ({
    ...original,
    decodePngBytes(bytes: Uint8Array, label: string) {
      const pixels = original.decodePngBytes(bytes, label);
      if (!changed && label === ${JSON.stringify(duplicatePng)}) {
        copyFileSync(${JSON.stringify(conflictReplacement)}, label);
        changed = true;
      }
      return pixels;
    },
  }));
  `);
  const conflictOut = join(dir, 'conflict');
  const firstConflictSha = sha(readFileSync(duplicatePng));
  const secondConflictSha = sha(conflictBytes);
  const conflict = run(conflictOut, config, conflictPreload);
  const conflictLine = failLine(conflict.out, 'ASSEMBLE_WRAPPER_PNG_CONFLICT:');
  say('AS1648_ASSEMBLE_REFUSES_CONFLICTING_WRAPPER_PNG_DIGESTS_AT_ONE_ROLE_AND_PATH',
    conflict.status === 1 && conflictLine !== null && failLines(conflict.out).length === 1
      && conflictLine.includes('full wrapper PNG "neck-scalar.png"') && conflictLine.includes(firstConflictSha)
      && conflictLine.includes(secondConflictSha) && firstConflictSha !== secondConflictSha
      && sha(readFileSync(duplicatePng)) === secondConflictSha && !existsSync(conflictOut),
    conflictLine?.trim() ?? runDetail(conflict),
    'The real decoder reads the old grayscale PNG as art; the preload replaces it with a valid same-size grayscale PNG for the subsequent depth decode.');

  const outsideOut = join(dir, 'outside');
  renameSync(editedPng, join(dir, 'outside.png'));
  topwear.filename = '../outside.png';
  writeFileSync(manifest, JSON.stringify(fullManifest));
  const outside = run(outsideOut);
  const outsideLine = failLine(outside.out, 'ASSEMBLE_WRAPPER_PNG_PATH:');
  say('AS1649_ASSEMBLE_REFUSES_A_SELECTED_PNG_OUTSIDE_THE_WRAPPER_DIRECTORY',
    outside.status === 1 && outsideLine !== null && outsideLine.includes('"../outside.png"')
      && failLines(outside.out).length === 1 && !existsSync(outsideOut),
    outsideLine?.trim() ?? runDetail(outside),
    'The existing PNG at the leading parent path is the only candidate for the manifest row; no parts/tag.png fallback can hide it.');

  const sealed = join(dir, 'sealed');
  const sealedFull = join(sealed, 'full');
  const sealedSource = join(sealed, 'painting.png');
  const sealedConfig = join(sealed, 'config.json');
  const sealedManifest = join(sealedFull, 'layers.json');
  const sealedBase = assembleConfig({ plan: [['topwear', 'full', 'topwear']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 });
  const sealedLayers = FULL_LAYERS.filter(l => l.name === 'topwear');
  writeAssembleFixture(sealed, { ...sealedBase, depth: { zScale: 24 } }, flatPainting(64), { full: sealedLayers, head: HEAD_LAYERS });
  const sealedDeclaration = readManifest(sealedManifest);
  sealedDeclaration.layers[0].depth_filename = 'raw-topwear-depth.png';
  writeFileSync(sealedManifest, JSON.stringify(sealedDeclaration));
  const sealedDepth = 'parts/topwear_depth.png';
  writeFileSync(join(sealedFull, sealedDepth), scalar(20, 30, 90));
  const identity = { prompt_id: 'wrapper-png-seal', input_sha256: sha(readFileSync(sealedSource)), graph_sha256: sha(Buffer.from('fixture graph')) };
  writeVisibilityRecord(sealedFull, identity);
  writeFileSync(join(sealedFull, 'meta.json'), JSON.stringify({
    prompt_id: identity.prompt_id, uploaded_image_sha256: identity.input_sha256, graph_sha256: identity.graph_sha256,
  }));
  const sealedInputs = { source: sealedSource, full: sealedFull, head: join(sealed, 'head') };
  const sealedOut = join(sealed, 'active');
  const sealedActive = run(sealedOut, sealedConfig, undefined, sealedInputs);
  const sealedStamp = readWrapperPngStamp(sealedOut);
  const sealedRows = [...rows('full', sealedFull, ['parts/topwear.png', sealedDepth]),
    ...rows('head', sealedInputs.head, ['parts/back hair.png', 'parts/face.png'])];
  say('AS1650_ASSEMBLE_STAMP_RECORDS_ACTIVE_WRAPPER_DEPTH_WITH_SEALED_VISIBILITY',
    sealedActive.status === 0 && sealedStamp !== null && isDeepStrictEqual(sealedStamp.wrapper_pngs, sealedRows)
      && isDeepStrictEqual(sealedStamp.inputs?.find(r => r.role === 'full'), {
        role: 'full', path: '../full/layers.json', sha256: sha(readFileSync(sealedManifest)),
      }) && sealedStamp.outputs.some(o => o.path === 'rig/parts/topwear_depth.png')
      && sealedStamp.outputs.some(o => o.path === 'rig/parts/topwear_source_states.png'),
    `visibility-sealed active ${runDetail(sealedActive)}; wrapper rows ${sealedStamp?.wrapper_pngs?.length ?? 0}; depth and state PNGs in outputs ${sealedStamp?.outputs.filter(o => /topwear_(depth|source_states)\.png$/.test(o.path)).length ?? 0}`,
    'The real visibility receipt drives sealed reads. The active scalar PNG is stamped once and state masks never enter wrapper_pngs.');
}

export function runAssemblyCliStampControls(
  dir: string,
  say: FixtureCaseReporter,
  result: ReturnType<typeof assemble>,
  { ROOT, filesUnder, runCli, withoutAssemblyConfig }:
    Pick<AssembleSuiteDependencies, 'ROOT' | 'filesUnder' | 'runCli' | 'withoutAssemblyConfig'>,
) {
  const out1 = join(dir, 'out1');
  const out2 = join(dir, 'out2');
  const args = (out: string): string[] => ['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json'), '--out', out];
  const r1 = runCli(args(out1));
  const r2 = runCli(args(out2));
  const files = filesUnder(out1).filter((f) => f !== RUN_STAMP_FILE);
  const same = files.length > 0 && files.join(',') === filesUnder(out2).filter((f) => f !== RUN_STAMP_FILE).join(',') && files.every((f) => Buffer.compare(readFileSync(join(out1, f)), readFileSync(join(out2, f))) === 0);
  const readBack = r1.status === 0 ? withoutAssemblyConfig(serializeParts(readParts(join(out1, 'rig', 'parts.json')))) : '';
  const paintingBytes = encodePngBytes(result.paintingInRig);
  const cliWant = serializeParts({ ...EXPECTED_PARTS, painting_in_rig: {
    path: 'painting_in_rig.png', sha256: createHash('sha256').update(paintingBytes).digest('hex'), resample: 'lanczos3-rgb-opaque',
  } });
  const paintingSame = r1.status === 0 && Buffer.compare(readFileSync(join(out1, 'rig', 'painting_in_rig.png')), paintingBytes) === 0;
  say(
    'AS07_THE_CLI_WRITES_THE_SAME_BYTES_TWICE_AND_THE_RECORD_READS_BACK',
    r1.status === 0 && r2.status === 0 && same && paintingSame && readBack === cliWant && files.length === EXPECTED_PARTS.parts.length + 6 && files.includes('rig/source_cover.json') && files.includes('rig/part_support_domains.json') && files.includes('render/recomposite_error_rig.png') && r1.out.includes('recomposite vs source: mean |d|=') && r1.out.includes('  uncovered hole 1: 2611 px at 0,0 64x64 (between "topwear" 86 px, "hair_back" 84 px, "bottomwear" 72 px, "shoes" 48 px, "face" 34 px)'),
    `exit ${r1.status}/${r2.status}; ${files.length} file(s) (${files.join(', ')}), byte-identical across two runs: ${same}; parts.json including painting_in_rig reads back equal: ${readBack === cliWant}; painting PNG equals in-memory raster: ${paintingSame}`,
    'determinism is a contract — the error map included — and the parts.json the CLI writes is the one the in-memory control checked; its one hole is printed with the box and the borders the fixture derives',
  );

  const refusedOut = join(dir, 'refused');
  writeFileSync(join(dir, 'bad.json'), JSON.stringify(assembleConfig({ plan: [...PLAN, ['neck', 'full', 'neck']] })));
  const rr = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'bad.json'), '--out', refusedOut]);
  say(
    'AS08_A_REFUSED_ASSEMBLY_WRITES_NOTHING',
    rr.status === 1 && /^ {2}FAIL {2}ASSEMBLE_PART_OPAQUE: part "neck"/m.test(rr.out) && !existsSync(refusedOut),
    `exit ${rr.status}, "${rr.out.split('\n')[0].trim()}"; ${existsSync(refusedOut) ? `wrote ${filesUnder(refusedOut).join(', ')}` : 'the out directory was never created'}`,
    'emit only after green: a wrong file on disk outlives the console that warned about it',
  );

  const asPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; version: string };
  const asSha256 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
  const asIsoUtcMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const asStampFileSetFaults = (label: string, outDir: string, stamp: RunStamp | null): string[] => {
    if (stamp === null) return [`${label}: missing ${RUN_STAMP_FILE}`];
    const disk = filesUnder(outDir).filter((f) => f !== RUN_STAMP_FILE);
    const listed = stamp.outputs.map((o) => o.path);
    const missing = disk.filter((f) => !listed.includes(f));
    const extra = listed.filter((f) => !disk.includes(f));
    const faults: string[] = [];
    if (missing.length > 0) faults.push(`${label}: on disk but missing from outputs[].path: ${missing.join(', ')}`);
    if (extra.length > 0) faults.push(`${label}: in outputs[].path but not on disk: ${extra.join(', ')}`);
    return faults;
  };
  const asParentA = join(dir, 'parent-a', 'out');
  const asParentB = join(dir, 'parent-b', 'out');
  mkdirSync(join(asParentA, 'rig', 'parts'), { recursive: true });
  writeFileSync(join(asParentA, 'stray.txt'), 'stray');
  writeFileSync(join(asParentA, 'rig', 'parts', 'old.png'), 'old');
  const rParentA = runCli(args(asParentA));
  const rParentB = runCli(args(asParentB));
  const asSceneCfgPath = join(dir, 'scene-stamp.json');
  writeFileSync(asSceneCfgPath, JSON.stringify({ ...assembleConfig(), scene: {} }));
  const asSceneOut = join(dir, 'scene-stamp', 'out');
  const rSceneStamp = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', asSceneCfgPath, '--out', asSceneOut]);
  const asSceneStampRaw = existsSync(join(asSceneOut, RUN_STAMP_FILE)) ? readFileSync(join(asSceneOut, RUN_STAMP_FILE), 'utf8') : '';
  const asSceneStamp = asSceneStampRaw !== '' ? (JSON.parse(asSceneStampRaw) as RunStamp) : null;
  const asAltOut = join(dir, 'alt-stamp', 'out');
  const rAltStamp = runCli([
    'assemble',
    '--source',
    join(dir, 'painting.png'),
    '--full',
    join(dir, 'full'),
    '--head',
    join(dir, 'head'),
    '--config',
    asSceneCfgPath,
    '--out',
    asAltOut,
    '--alt',
    `alt1=${join(dir, 'painting.png')}:${join(dir, 'full')}:${join(dir, 'head')}`,
  ]);
  const asAltStampRaw = existsSync(join(asAltOut, RUN_STAMP_FILE)) ? readFileSync(join(asAltOut, RUN_STAMP_FILE), 'utf8') : '';
  const asAltStamp = asAltStampRaw !== '' ? (JSON.parse(asAltStampRaw) as RunStamp) : null;
  const asReusedOut = join(dir, 'reused-assemble', 'out');
  const rReusedGreen = runCli(args(asReusedOut));
  const asReusedHadStamp = rReusedGreen.status === 0 && existsSync(join(asReusedOut, RUN_STAMP_FILE));
  const rReusedRed = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'bad.json'), '--out', asReusedOut]);
  const asStamp1Raw = existsSync(join(out1, RUN_STAMP_FILE)) ? readFileSync(join(out1, RUN_STAMP_FILE), 'utf8') : '';
  const asStamp2Raw = existsSync(join(out2, RUN_STAMP_FILE)) ? readFileSync(join(out2, RUN_STAMP_FILE), 'utf8') : '';
  const asStampARaw = existsSync(join(asParentA, RUN_STAMP_FILE)) ? readFileSync(join(asParentA, RUN_STAMP_FILE), 'utf8') : '';
  const asStampBRaw = existsSync(join(asParentB, RUN_STAMP_FILE)) ? readFileSync(join(asParentB, RUN_STAMP_FILE), 'utf8') : '';
  const asStamp1 = asStamp1Raw !== '' ? (JSON.parse(asStamp1Raw) as RunStamp) : null;
  const asStamp2 = asStamp2Raw !== '' ? (JSON.parse(asStamp2Raw) as RunStamp) : null;
  const asStampA = asStampARaw !== '' ? (JSON.parse(asStampARaw) as RunStamp) : null;
  const asStampB = asStampBRaw !== '' ? (JSON.parse(asStampBRaw) as RunStamp) : null;
  const stripAsTimes = (s: RunStamp): RunStamp => ({ ...s, started_at: 'T0', finished_at: 'T1' });
  const expectedAsOutputs = [...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((p) => ({ path: p, sha256: asSha256(join(out1, p)) }));
  const asEqFaults = [
    ...asStampFileSetFaults('plain', out1, asStamp1),
    ...asStampFileSetFaults('scene', asSceneOut, asSceneStamp),
    ...asStampFileSetFaults('scene+alt', asAltOut, asAltStamp),
  ];
  const asPlantedMissing =
    asSceneStamp === null
      ? []
      : asStampFileSetFaults('planted-missing', asSceneOut, {
          ...asSceneStamp,
          outputs: asSceneStamp.outputs.filter((o) => o.path !== `render/${FIGURE_MASK_FILE}`),
        });
  const asPlantedExtra =
    asSceneStamp === null
      ? []
      : asStampFileSetFaults('planted-extra', asSceneOut, {
          ...asSceneStamp,
          outputs: [...asSceneStamp.outputs, { path: 'rig/ghost.json', sha256: '0'.repeat(64) }],
        });
  const asEqualityOk =
    rSceneStamp.status === 0 &&
    rAltStamp.status === 0 &&
    asSceneStamp !== null &&
    asAltStamp !== null &&
    asSceneStamp.outputs.some((o) => o.path === `render/${FIGURE_MASK_FILE}`) &&
    asAltStamp.outputs.some((o) => o.path === 'rig/parts/alt1_face.png') &&
    asEqFaults.length === 0 &&
    asPlantedMissing.join(';') === `planted-missing: on disk but missing from outputs[].path: render/${FIGURE_MASK_FILE}` &&
    asPlantedExtra.join(';') === 'planted-extra: in outputs[].path but not on disk: rig/ghost.json';
  const asStamp1Valid =
    asStamp1 !== null &&
    Object.keys(asStamp1).join(',') === 'spec,package,command,route,started_at,finished_at,config,inputs,wrapper_pngs,outputs' &&
    asStamp1.route === 'see-through' &&
    Object.keys(asStamp1.package).join(',') === 'name,version' &&
    Object.keys(asStamp1.config).join(',') === 'path,sha256' &&
    asStamp1.spec === RUN_STAMP_SPEC &&
    asStamp1.package.name === asPkg.name &&
    asStamp1.package.version === asPkg.version &&
    asStamp1.command === 'assemble' &&
    asIsoUtcMs.test(asStamp1.started_at) &&
    asIsoUtcMs.test(asStamp1.finished_at) &&
    Date.parse(asStamp1.started_at) <= Date.parse(asStamp1.finished_at) &&
    asStamp1.config.path === '../config.json' &&
    asStamp1.config.sha256 === asSha256(join(dir, 'config.json')) &&
    JSON.stringify(asStamp1.outputs) === JSON.stringify(expectedAsOutputs) &&
    asStamp1.outputs.every((o) => Object.keys(o).join(',') === 'path,sha256' && !o.path.startsWith('/') && !o.path.startsWith('~') && o.path !== RUN_STAMP_FILE);
  const asStrayExcluded =
    asStampA !== null &&
    existsSync(join(asParentA, 'stray.txt')) &&
    existsSync(join(asParentA, 'rig', 'parts', 'old.png')) &&
    JSON.stringify(asStampA.outputs) === JSON.stringify(expectedAsOutputs);
  const asParentsMatch =
    rParentA.status === 0 &&
    rParentB.status === 0 &&
    asStampA !== null &&
    asStampB !== null &&
    asStampA.config.path === '../../config.json' &&
    asStampB.config.path === '../../config.json' &&
    asStampARaw !== asStampBRaw &&
    rigJsonText(stripAsTimes(asStampA)) === rigJsonText(stripAsTimes(asStampB)) &&
    asStamp1 !== null &&
    asStamp2 !== null &&
    asStamp1Raw !== asStamp2Raw &&
    rigJsonText(stripAsTimes(asStamp1)) === rigJsonText(stripAsTimes(asStamp2));
  const asRefusedNoStamp =
    !existsSync(join(refusedOut, RUN_STAMP_FILE)) &&
    asReusedHadStamp &&
    rReusedRed.status === 1 &&
    !existsSync(join(asReusedOut, RUN_STAMP_FILE));
  const asPlantedBadSha = asStamp1 !== null && JSON.stringify({ ...asStamp1, config: { ...asStamp1.config, sha256: 'f'.repeat(64) } }) !== JSON.stringify(asStamp1);
  say(
    'AS1165_ASSEMBLE_WRITES_RUN_STAMP_WITH_RELATIVE_PATHS_AND_DISK_HASHES_AND_NONE_WHEN_REFUSED',
    asStamp1Valid && same && asStrayExcluded && asParentsMatch && asRefusedNoStamp && asPlantedBadSha && asEqualityOk,
    `spec ${asStamp1?.spec ?? 'none'}, package ${asStamp1?.package.name ?? 'none'}@${asStamp1?.package.version ?? 'none'}, command ${asStamp1?.command ?? 'none'}, config.path ${asStamp1?.config.path ?? 'none'} (under parent-a/parent-b: ${asStampA?.config.path ?? 'none'}/${asStampB?.config.path ?? 'none'}), ${asStamp1?.outputs.length ?? 0} output hash(es) match disk (stray.txt & rig/parts/old.png excluded: ${asStrayExcluded}): ${asStamp1Valid}; fresh-dir file-set equality (plain ${asStamp1?.outputs.length ?? 0}, scene ${asSceneStamp?.outputs.length ?? 0}, scene+alt ${asAltStamp?.outputs.length ?? 0} files): ${asEqFaults.length === 0 ? 'exact' : asEqFaults.join(' | ')} (planted drop -> "${asPlantedMissing.join(';')}"); two runs differ only in started_at/finished_at: ${asParentsMatch}; green->refused clears ${RUN_STAMP_FILE}: ${asRefusedNoStamp}`,
    'issue #1165: assemble writes run.json (spec rig-run/1) beside its outputs only after green, clears any prior run.json before starting, lists the exact stage outputs on disk, and reads timestamps in cli.ts',
  );

  const runCliInCwd = (cwdDir: string, cliArgs: string[]): { status: number; out: string } => {
    const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...cliArgs], {
      cwd: cwdDir,
      encoding: 'utf8',
      env: { ...process.env, SOURCE_DATE_EPOCH: '1762560000' },
    });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const asStampInputFaults = (outDir: string, stamp: RunStamp | null, expectedRoles: readonly string[]): string[] => {
    if (stamp === null) return ['missing run.json'];
    if (!Array.isArray(stamp.inputs)) return ['missing inputs array'];
    const faults: string[] = [];
    const roles = stamp.inputs.map((e) => (e !== null && typeof e === 'object' && 'role' in e ? String(e.role) : 'null')).join(',');
    if (roles !== expectedRoles.join(',')) faults.push(`inputs roles are ${roles}; expected ${expectedRoles.join(',')}`);
    stamp.inputs.forEach((entry, idx) => {
      if (entry === null || typeof entry !== 'object') {
        faults.push(`inputs[${idx}] is not an object`);
        return;
      }
      const keys = Object.keys(entry).join(',');
      if (keys !== 'role,path,sha256') faults.push(`inputs[${idx}] keys are ${keys}; expected role,path,sha256`);
      if (entry.path.startsWith('/') || entry.path.startsWith('~') || entry.path.includes('\\')) {
        faults.push(`inputs[${idx}] (${entry.role}): path "${entry.path}" is not a clean --out-relative path`);
        return;
      }
      const resolved = join(outDir, ...entry.path.split('/'));
      if (!existsSync(resolved)) {
        faults.push(`inputs[${idx}] (${entry.role}): "${entry.path}" does not exist from --out`);
        return;
      }
      if (statSync(resolved).isDirectory()) {
        faults.push(`inputs[${idx}] (${entry.role}): "${entry.path}" names a directory rather than the hashed file`);
        return;
      }
      const actualSha = asSha256(resolved);
      if (entry.sha256 !== actualSha) {
        faults.push(`inputs[${idx}] (${entry.role}): sha256 is ${entry.sha256}; disk has ${actualSha}`);
      }
    });
    return faults;
  };
  const asInputsOut = join(dir, 'stamp-inputs', 'out');
  const rInputsThree = runCliInCwd(dir, ['assemble', '--source', 'painting.png', '--full', 'full', '--head', 'head', '--config', 'config.json', '--out', 'stamp-inputs/out']);
  const asInputsStamp = existsSync(join(asInputsOut, RUN_STAMP_FILE))
    ? (JSON.parse(readFileSync(join(asInputsOut, RUN_STAMP_FILE), 'utf8')) as RunStamp)
    : null;
  const expectedThreeInputs = [
    { role: 'source', path: '../../painting.png', sha256: asSha256(join(dir, 'painting.png')) },
    { role: 'full', path: '../../full/layers.json', sha256: asSha256(join(dir, 'full', 'layers.json')) },
    { role: 'head', path: '../../head/layers.json', sha256: asSha256(join(dir, 'head', 'layers.json')) },
  ];
  const asInputsRebuildOut = join(dir, 'stamp-inputs', 'rebuilt');
  mkdirSync(asInputsRebuildOut, { recursive: true });
  const rebuildArgs =
    asInputsStamp?.inputs === undefined
      ? []
      : [
          'assemble',
          ...asInputsStamp.inputs.flatMap((entry) => [`--${entry.role}`, entry.path]),
          '--config',
          asInputsStamp.config.path,
          '--out',
          '.',
        ];
  const rInputsRebuild = rebuildArgs.length === 0 ? { status: 1, out: 'no inputs' } : runCliInCwd(asInputsRebuildOut, rebuildArgs);
  const asInputsFiles = existsSync(asInputsOut) ? filesUnder(asInputsOut) : [];
  const asRebuildFiles = existsSync(asInputsRebuildOut) ? filesUnder(asInputsRebuildOut) : [];
  const asRebuildIdentical =
    rInputsThree.status === 0 &&
    rInputsRebuild.status === 0 &&
    asInputsFiles.length > 0 &&
    asInputsFiles.join(',') === asRebuildFiles.join(',') &&
    asInputsFiles.every((f) => Buffer.compare(readFileSync(join(asInputsOut, f)), readFileSync(join(asInputsRebuildOut, f))) === 0);
  const asSingleDir = join(dir, 'stamp-single');
  writeArtistFixture(asSingleDir);
  const rInputsSingle = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'art.psd', '--config', 'config.json', '--out', 'out']);
  const asSingleStamp = existsSync(join(asSingleDir, 'out', RUN_STAMP_FILE))
    ? (JSON.parse(readFileSync(join(asSingleDir, 'out', RUN_STAMP_FILE), 'utf8')) as RunStamp)
    : null;
  const expectedSingleInputs = [
    { role: 'source', path: '../painting.png', sha256: asSha256(join(asSingleDir, 'painting.png')) },
    { role: 'full', path: '../art.psd', sha256: asSha256(join(asSingleDir, 'art.psd')) },
  ];
  const asSingleWrapper = exportLayers(readPsdLayers(join(asSingleDir, 'art.psd')), join(asSingleDir, 'wrapper'));
  const asSingleWrapperOut = join(asSingleDir, 'wrapper-out');
  const rSingleWrapper = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'wrapper', '--config', 'config.json', '--out', 'wrapper-out']);
  const asSingleWrapperStamp = readWrapperPngStamp(asSingleWrapperOut);
  const exportFromPsd = runCliInCwd(asSingleDir, ['layers', '--export', 'psd-export', 'art.psd']);
  const assemblePsdExport = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'psd-export', '--config', 'config.json', '--out', 'psd-export-out']);
  const psdExportStamp = readWrapperPngStamp(join(asSingleDir, 'psd-export-out'));
  const authoredRoute = (stamp: RunStamp | null | undefined): boolean =>
    stamp?.route === 'layered-file' && Object.keys(stamp)[3] === 'route';
  say('AS1688_ASSEMBLE_ROUTE_IS_BOUND_TO_THE_INPUT_FORM',
    rInputsSingle.status === 0 && authoredRoute(asSingleStamp) &&
      exportFromPsd.status === 0 && assemblePsdExport.status === 0 && authoredRoute(psdExportStamp) &&
      rSingleWrapper.status === 0 && asSingleWrapperStamp != null && !Object.hasOwn(asSingleWrapperStamp, 'route') &&
      asStamp1?.route === 'see-through' && !authoredRoute(asStamp1) &&
      !existsSync(join(asSingleDir, 'out', 'rig', RUN_STAMP_FILE)),
    `PSD ${asSingleStamp?.route}; immediate PSD export ${psdExportStamp?.route}; undeclared wrapper ${asSingleWrapperStamp?.route}; two-run wrapper ${asStamp1?.route}`,
    'The same single-run layers without an export declaration do not prove an authored route. The two-run wrapper cannot enter the layered-file branch.');
  const expectedSingleWrapperPngs = asSingleWrapper.files.map(file => ({
    role: 'full', path: basename(file), sha256: asSha256(file),
  })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  say('AS1651_ASSEMBLE_STAMP_RECORDS_ONLY_FULL_FOR_A_SINGLE_WRAPPER_AND_OMITS_PNGS_FOR_PSD',
    rSingleWrapper.status === 0 && rInputsSingle.status === 0 && expectedSingleWrapperPngs.length > 0
      && JSON.stringify(asSingleWrapperStamp?.wrapper_pngs) === JSON.stringify(expectedSingleWrapperPngs)
      && asSingleWrapperStamp?.inputs?.map(row => row.role).join(',') === 'source,full'
      && asSingleStamp !== null && !Object.hasOwn(asSingleStamp, 'wrapper_pngs'),
    `wrapper/PSD exits ${rSingleWrapper.status}/${rInputsSingle.status}; wrapper rows ${asSingleWrapperStamp?.wrapper_pngs?.length ?? 0}; PSD field present ${asSingleStamp !== null && Object.hasOwn(asSingleStamp, 'wrapper_pngs')}`,
    'The same artist layers enter as one wrapper or one PSD. Omitted head adds no role; an all-PSD run has no wrapper_pngs property.');
  const threeInputFaults = asStampInputFaults(asInputsOut, asInputsStamp, ['source', 'full', 'head']);
  const singleInputFaults = asStampInputFaults(join(asSingleDir, 'out'), asSingleStamp, ['source', 'full']);
  const plantedWrongInputHash =
    asInputsStamp?.inputs === undefined
      ? []
      : asStampInputFaults(
          asInputsOut,
          {
            ...asInputsStamp,
            inputs: asInputsStamp.inputs.map((e, i) => (i === 1 ? { ...e, sha256: '0'.repeat(64) } : e)),
          },
          ['source', 'full', 'head'],
        );
  const plantedMissingInput =
    asInputsStamp?.inputs === undefined
      ? []
      : asStampInputFaults(asInputsOut, { ...asInputsStamp, inputs: asInputsStamp.inputs.slice(0, 2) }, ['source', 'full', 'head']);
  const plantedSwappedInputOrder =
    asInputsStamp?.inputs === undefined
      ? []
      : asStampInputFaults(
          asInputsOut,
          { ...asInputsStamp, inputs: [asInputsStamp.inputs[1], asInputsStamp.inputs[0], asInputsStamp.inputs[2]] },
          ['source', 'full', 'head'],
        );
  const plantedGuessedHead =
    asSingleStamp?.inputs === undefined
      ? []
      : asStampInputFaults(
          join(asSingleDir, 'out'),
          { ...asSingleStamp, inputs: [...asSingleStamp.inputs, { role: 'head', path: '../art.psd', sha256: expectedSingleInputs[1].sha256 }] },
          ['source', 'full'],
        );
  const asSharedManifestDir = join(dir, 'shared');
  const asSymlinkFullDir = join(dir, 'symlink-full');
  mkdirSync(asSharedManifestDir, { recursive: true });
  mkdirSync(asSymlinkFullDir, { recursive: true });
  copyFileSync(join(dir, 'full', 'layers.json'), join(asSharedManifestDir, 'manifest.json'));
  for (const entry of readdirSync(join(dir, 'full'))) {
    if (entry !== 'layers.json') cpSync(join(dir, 'full', entry), join(asSymlinkFullDir, entry), { recursive: true });
  }
  symlinkSync('../shared/manifest.json', join(asSymlinkFullDir, 'layers.json'));
  const asSymlinkOut = join(dir, 'stamp-symlink', 'out');
  const rInputsSymlink = runCliInCwd(dir, ['assemble', '--source', 'painting.png', '--full', 'symlink-full/layers.json', '--head', 'head', '--config', 'config.json', '--out', 'stamp-symlink/out']);
  const asSymlinkStamp = existsSync(join(asSymlinkOut, RUN_STAMP_FILE))
    ? (JSON.parse(readFileSync(join(asSymlinkOut, RUN_STAMP_FILE), 'utf8')) as RunStamp)
    : null;
  const expectedSymlinkInputs = [
    { role: 'source', path: '../../painting.png', sha256: asSha256(join(dir, 'painting.png')) },
    { role: 'full', path: '../../symlink-full/layers.json', sha256: asSha256(join(asSharedManifestDir, 'manifest.json')) },
    { role: 'head', path: '../../head/layers.json', sha256: asSha256(join(dir, 'head', 'layers.json')) },
  ];
  const asSymlinkRebuildOut = join(dir, 'stamp-symlink', 'rebuilt');
  mkdirSync(asSymlinkRebuildOut, { recursive: true });
  const symlinkRebuildArgs =
    asSymlinkStamp?.inputs === undefined
      ? []
      : [
          'assemble',
          ...asSymlinkStamp.inputs.flatMap((entry) => [`--${entry.role}`, entry.path]),
          '--config',
          asSymlinkStamp.config.path,
          '--out',
          '.',
        ];
  const rSymlinkRebuild = symlinkRebuildArgs.length === 0 ? { status: 1, out: 'no inputs' } : runCliInCwd(asSymlinkRebuildOut, symlinkRebuildArgs);
  const asSymlinkFiles = existsSync(asSymlinkOut) ? filesUnder(asSymlinkOut) : [];
  const asSymlinkRebuildFiles = existsSync(asSymlinkRebuildOut) ? filesUnder(asSymlinkRebuildOut) : [];
  const asSymlinkRebuildIdentical =
    rInputsSymlink.status === 0 &&
    rSymlinkRebuild.status === 0 &&
    asSymlinkFiles.length > 0 &&
    asSymlinkFiles.join(',') === asSymlinkRebuildFiles.join(',') &&
    asSymlinkFiles.every((f) => Buffer.compare(readFileSync(join(asSymlinkOut, f)), readFileSync(join(asSymlinkRebuildOut, f))) === 0);
  const symlinkInputFaults = asStampInputFaults(asSymlinkOut, asSymlinkStamp, ['source', 'full', 'head']);
  const realpathMutantFullPath = relative(realpathSync(resolve(asSymlinkOut)), realpathSync(resolve(dir, 'symlink-full/layers.json'))).split(sep).join('/');
  const rRealpathMutantRebuild = runCliInCwd(asSymlinkOut, ['assemble', '--source', '../../painting.png', '--full', realpathMutantFullPath, '--head', '../../head/layers.json', '--config', '../../config.json', '--out', '../mutant-out']);
  const realpathMutantFails =
    realpathMutantFullPath === '../../shared/manifest.json' &&
    realpathMutantFullPath !== asSymlinkStamp?.inputs?.[1]?.path &&
    rRealpathMutantRebuild.status === 1 &&
    rRealpathMutantRebuild.out.includes('LAYERS_INPUT_KIND:') &&
    !existsSync(join(dir, 'stamp-symlink', 'mutant-out'));
  say(
    'AS1316_ASSEMBLE_RUN_STAMP_RECORDS_CWD_RELATIVE_INPUTS_OMITS_ABSENT_HEAD_AND_REPRODUCES_OUTPUTS_ON_RERUN',
    threeInputFaults.length === 0 &&
      singleInputFaults.length === 0 &&
      symlinkInputFaults.length === 0 &&
      JSON.stringify(asInputsStamp?.inputs) === JSON.stringify(expectedThreeInputs) &&
      JSON.stringify(asSingleStamp?.inputs) === JSON.stringify(expectedSingleInputs) &&
      JSON.stringify(asSymlinkStamp?.inputs) === JSON.stringify(expectedSymlinkInputs) &&
      asRebuildIdentical &&
      asSymlinkRebuildIdentical &&
      realpathMutantFails &&
      plantedWrongInputHash.length === 1 &&
      plantedWrongInputHash[0].startsWith('inputs[1] (full): sha256 is 0000000000000000000000000000000000000000000000000000000000000000; disk has ') &&
      plantedMissingInput.join(';') === 'inputs roles are source,full; expected source,full,head' &&
      plantedSwappedInputOrder.join(';') === 'inputs roles are full,source,head; expected source,full,head' &&
      plantedGuessedHead.join(';') === 'inputs roles are source,full,head; expected source,full',
    `3-input stamp inputs=${JSON.stringify(asInputsStamp?.inputs ?? null)} (faults: ${threeInputFaults.join('; ') || 'none'}); 2-input (no --head) inputs=${JSON.stringify(asSingleStamp?.inputs ?? null)} (faults: ${singleInputFaults.join('; ') || 'none'}); symlinked layers.json inputs[1]=${JSON.stringify(asSymlinkStamp?.inputs?.[1] ?? null)} (rebuild byte-identical across ${asSymlinkFiles.length} file(s): ${asSymlinkRebuildIdentical}; realpath mutant "${realpathMutantFullPath}" fails LAYERS_INPUT_KIND exit ${rRealpathMutantRebuild.status}: ${realpathMutantFails}); rebuild from recorded inputs byte-identical across ${asInputsFiles.length} file(s) (incl. ${RUN_STAMP_FILE}): ${asRebuildIdentical}; planted wrong full hash -> "${plantedWrongInputHash.join(';')}", planted missing head -> "${plantedMissingInput.join(';')}", planted swapped order -> "${plantedSwappedInputOrder.join(';')}", planted guessed head -> "${plantedGuessedHead.join(';')}"`,
    'issues #1316, #1554: assemble run.json records inputs (source, full, and head when given) in fixed order with --out-relative paths by the per-platform link rule (naming layers.json for directories and preserving symlinked file spellings) and matching file sha256 hashes, omits an ungiven input, and rerunning assemble from --out reproduces every output byte for byte',
  );
  return { args, r1 };
}
