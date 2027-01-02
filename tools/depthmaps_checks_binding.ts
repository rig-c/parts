/** Depth binding controls extracted from tools/check_depthmaps.ts. */
import { spawnSync } from 'node:child_process';
import {  existsSync, mkdirSync, readFileSync,  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import {   join,   } from 'node:path';
import {  rigParts } from '../fixtures/rig.ts';
import {  PartsError } from '../src/errors.ts';
import { applyDepth, bindDepthMap,  prepareDepth,  } from '../src/depthworkflow.ts';
import {    writeParts } from '../src/parts.ts';
import {  readPng, writePng } from '../src/raster/png.ts';
import { newRaster } from '../src/raster/types.ts';
import { type Say, codes, files, json, sha256 } from './depthmaps_checks_shared.ts';

/** Narrow identity proof: synthetic file readers and CLI only; no renderer or inference. */
export function runDepthBindingChecks(dir: string, say: Say): void {
  const source = join(dir, 'source'); mkdirSync(join(source, 'parts'), { recursive: true });
  const art = newRaster(4, 4);
  for (let i = 0; i < 16; i++) art.data.set([200, 120, 80, 255], i * 4);
  const pf = rigParts(); pf.rig_size = [100, 100];
  pf.parts = [{ ...pf.parts[0], name: 'face', from: 'full:face', x: 10, y: 10, w: 4, h: 4, opaque_px: 16 }];
  writeParts(join(source, 'parts.json'), pf); writePng(join(source, 'parts/face.png'), art);
  const rigConfig = join(dir, 'rig-config.json');
  json(rigConfig, { key: 'fixture', assemble: { rig_scale: .5, plan: [['face', 'full', 'face']] }, bones: [{ name: 'head', parent: 'root', at: [40, 40] }], meshes: {}, regions: { face: 'head' }, motion: { duration: 1, tracks: [] }, turn: { pivot: 30, roles: { face: 'surface' } } });
  const configPath = join(dir, 'depth.json');
  json(configPath, { spec: 'rig-parts-depth/1', prepare: { longSide: 4, paddingFraction: 0, padding: 0 }, groups: { head: { near: 'white', zScale: 100, pivot: 30 } }, parts: { face: { map: 'raw.json', source: 'depth', frame: 'part', group: 'head', median: 50, relief: 10 } }, clear: [] });
  json(join(dir, 'raw.json'), { spec: 'rig-parts-map/1', width: 4, height: 4, channels: 1, data: Array.from({ length: 16 }, (_, i) => i) });
  const prepared = join(dir, 'prepared'), out = join(dir, 'applied');
  const manifest = prepareDepth({ parts: source, config: configPath, out: prepared });
  const args = { parts: source, config: configPath, manifest: join(prepared, 'manifest.json'), rigConfig, out };
  applyDepth(args, () => {});
  // #1284: receipts belong to maps, not the mutable prepare manifest or recipe.
  const cli1284 = (out: string) => spawnSync(process.execPath, [join(import.meta.dir, '../cli.ts'), 'depth-apply', '--parts', source,
    '--config', configPath, '--manifest', args.manifest, '--rig-config', rigConfig, '--out', out], { encoding: 'utf8' });
  const legacyCli1284 = cli1284(join(dir, 'legacy-cli'));
  say('DMP1284_LEGACY_CLI_WARN_IS_STDERR_SUCCESS', legacyCli1284.status === 0 && legacyCli1284.stderr.includes('DEPTH_MAP_BINDING_ABSENT: part "face"') && legacyCli1284.stderr.includes('2026-11-16'), `exit=${legacyCli1284.status}; ${legacyCli1284.stderr.trim()}`);
  const mapPath1284 = join(dir, 'raw.json'), receipt1284 = mapPath1284 + '.binding.json';
  const binding1284 = { spec: 'rig-parts-depth-map-binding/1', part: 'face', mapSha256: sha256(readFileSync(mapPath1284)), inputSha256: manifest.parts[0].inputSha256 };
  const legacyWarnings1284: string[] = [], legacy1284 = join(dir, 'binding-legacy');
  applyDepth({ ...args, out: legacy1284 }, line => legacyWarnings1284.push(line));
  say('DMP1284_ABSENT_BINDING_DATED_WARN_AND_LEGACY_BYTES', legacyWarnings1284.length === 1 &&
    legacyWarnings1284[0].startsWith('WARN  DEPTH_MAP_BINDING_ABSENT: part "face"') &&
    legacyWarnings1284[0].includes('2026-11-16') && legacyWarnings1284[0].includes('rig-parts depth-bind --map <numeric-map.json> --input <prepared.png> --part <name>') && JSON.stringify(files(legacy1284)) === JSON.stringify(files(out)), legacyWarnings1284.join(' | '));
  const writer1284 = spawnSync(process.execPath, [join(import.meta.dir, '../cli.ts'), 'depth-bind', '--map', mapPath1284,
    '--input', join(prepared, 'face.png'), '--part', 'face'], { encoding: 'utf8' });
  const written1284 = JSON.parse(readFileSync(receipt1284, 'utf8')) as unknown;
  say('DMP1284_WRITER_CLI_COMPUTES_BOTH_HASHES_AND_NAMES_LIMIT', writer1284.status === 0 &&
    JSON.stringify(written1284) === JSON.stringify(binding1284) && writer1284.stdout.includes('does not prove the map was inferred from this input'), writer1284.stdout.trim());
  const bindingDetails1284 = (fn: () => unknown): string => {
    try { fn(); return ''; } catch (e) {
      if (!(e instanceof PartsError)) throw e;
      return e.problems.map(p => `${p.code}: ${p.object} — ${p.detail}`).join(' | ');
    }
  };
  const savedReceipt1284 = readFileSync(receipt1284);
  const overwriteMessage1284 = bindingDetails1284(() => bindDepthMap({ map: mapPath1284, input: join(prepared, 'face.png'), part: 'face' }));
  say('DMP1284_WRITER_PRESERVES_EXISTING_RECEIPT', overwriteMessage1284.includes(`receipt ${JSON.stringify(receipt1284)} already exists (EEXIST)`) &&
    overwriteMessage1284.includes('required an absent receipt in a writable directory') && overwriteMessage1284.includes('rig-parts depth-bind --map') && readFileSync(receipt1284).equals(savedReceipt1284), overwriteMessage1284);
  const longMap1284 = join(dir, 'm'.repeat(240) + '.json'); writeFileSync(longMap1284, readFileSync(mapPath1284));
  const writeError1284 = bindingDetails1284(() => bindDepthMap({ map: longMap1284, input: join(prepared, 'face.png'), part: 'face' }));
  say('DMP1284_WRITER_OTHER_ERROR_NAMES_PATH_AND_CODE', writeError1284.includes(JSON.stringify(longMap1284 + '.binding.json')) &&
    writeError1284.includes('write failed (ENAMETOOLONG)') && writeError1284.includes('required an absent receipt'), writeError1284);
  const badPart1284 = bindingDetails1284(() => bindDepthMap({ map: mapPath1284, input: join(prepared, 'face.png'), part: '../bad' }));
  say('DMP1284_WRITER_BAD_PART_IS_BINDING_INPUT_REFUSAL', badPart1284.includes('DEPTH_MAP_BINDING: depth-bind --part') &&
    badPart1284.includes('found "../bad"; required a nonempty plain part filename') && badPart1284.includes('rig-parts depth-bind --map'), badPart1284);
  const invalidWriterMap1284 = join(dir, 'binding-invalid-map.json'); json(invalidWriterMap1284, {});
  say('DMP1284_WRITER_INVALID_MAP_EMITS_NOTHING', codes(() => bindDepthMap({ map: invalidWriterMap1284, input: join(prepared, 'face.png'), part: 'face' })).some(c => c.startsWith('DEPTH_MAP_FORMAT:')) && !existsSync(invalidWriterMap1284 + '.binding.json'), 'numeric map validation precedes receipt publication');
  const badPng1284 = join(dir, 'binding-invalid.png'); writeFileSync(badPng1284, 'not png');
  rmSync(receipt1284);
  let badPngRefused1284 = false;
  try { bindDepthMap({ map: mapPath1284, input: badPng1284, part: 'face' }); } catch (error) { badPngRefused1284 = error instanceof Error && (error instanceof PartsError || /png/i.test(error.message)); if (!badPngRefused1284) throw error; }
  say('DMP1284_WRITER_INVALID_INPUT_EMITS_NOTHING', badPngRefused1284 && !existsSync(receipt1284), 'prepared PNG validation precedes receipt publication');
  bindDepthMap({ map: mapPath1284, input: join(prepared, 'face.png'), part: 'face' });
  const bound1284 = join(dir, 'binding-match'), boundWarnings1284: string[] = [];
  applyDepth({ ...args, out: bound1284 }, line => boundWarnings1284.push(line));
  const boundCli1284 = cli1284(join(dir, 'bound-cli'));
  say('DMP1284_BOUND_CLI_NO_LEGACY_WARNING', boundCli1284.status === 0 && !boundCli1284.stderr.includes('DEPTH_MAP_BINDING_ABSENT'), `exit=${boundCli1284.status}; stderr=${boundCli1284.stderr.trim()}`);
  const fileHashes1284 = (path: string): Record<string, string> => Object.fromEntries(Object.entries(files(path)).map(([name, hex]) => [name, sha256(Buffer.from(hex, 'hex'))]));
  const before1284 = fileHashes1284(out), after1284 = fileHashes1284(bound1284);
  say('DMP1284_MATCHING_BINDING_IDENTICAL_OUTPUT_HASHES', boundWarnings1284.length === 0 && JSON.stringify(before1284) === JSON.stringify(after1284), JSON.stringify({ before: before1284, after: after1284 }));
  const failed1284 = join(dir, 'binding-refused');
  const refusal1284 = (binding: unknown): string => {
    json(receipt1284, binding);
    try { applyDepth({ ...args, out: failed1284 }); return ''; }
    catch (e) { if (!(e instanceof PartsError)) throw e; return e.problems.map(p => `${p.code}: ${p.object} — ${p.detail}`).join(' | '); }
  };
  const wrongMap1284 = { ...binding1284, mapSha256: '0'.repeat(64) }, wrongMapMessage1284 = refusal1284(wrongMap1284);
  say('DMP1284_WRONG_MAP_HASH_REFUSES_WITHOUT_OUTPUT', wrongMapMessage1284.includes('DEPTH_MAP_BINDING: part "face"') && wrongMapMessage1284.includes(`found ${wrongMap1284.mapSha256}; required ${binding1284.mapSha256}`) && !existsSync(failed1284), wrongMapMessage1284);
  const malformed1284: Array<[unknown, string]> = [
    [null, 'receipt found null; required an object'], [[], 'receipt found array; required an object'],
    [{ ...binding1284, extra: true }, 'receipt found unknown key "extra"; required only'],
    [{ ...binding1284, part: 'badge' }, 'receipt part found "badge"; required "face"'],
    [{ ...binding1284, inputSha256: 'bad' }, 'receipt inputSha256 found "bad"; required 64 lowercase hexadecimal digits'],
    [{ ...binding1284, mapSha256: null }, 'receipt mapSha256 found null; required 64 lowercase hexadecimal digits'],
    [{ ...binding1284, spec: 'wrong' }, 'receipt spec found "wrong"; required "rig-parts-depth-map-binding/1"'],
  ];
  const malformedMessages1284 = malformed1284.map(([value, expected]) => ({ message: refusal1284(value), expected }));
  say('DMP1284_MALFORMED_RECEIPTS_REFUSE_WITHOUT_OUTPUT', malformedMessages1284.every(({ message, expected }) => message.startsWith('DEPTH_MAP_BINDING:') && message.includes(expected) && message.includes('rig-parts depth-bind --map')) && !existsSync(failed1284), JSON.stringify(malformedMessages1284));
  writeFileSync(receipt1284, '{');
  say('DMP1284_INVALID_RECEIPT_JSON_REFUSES', bindingDetails1284(() => applyDepth({ ...args, out: failed1284 })).includes('receipt found unreadable or invalid JSON; required a readable JSON object') && !existsSync(failed1284), 'present invalid JSON never falls back to legacy');
  rmSync(receipt1284); symlinkSync(join(dir, 'missing-binding.json'), receipt1284);
  say('DMP1284_DANGLING_RECEIPT_REFUSES_NOT_LEGACY', bindingDetails1284(() => applyDepth({ ...args, out: failed1284 })).includes('receipt found a symlink or nonregular file; required a regular file') && !existsSync(failed1284), 'dangling receipt symlink is present malformed evidence');
  rmSync(receipt1284); mkdirSync(receipt1284);
  say('DMP1284_DIRECTORY_RECEIPT_REFUSES', bindingDetails1284(() => applyDepth({ ...args, out: failed1284 })).includes('receipt found a symlink or nonregular file; required a regular file') && !existsSync(failed1284), 'receipt must be a regular file');
  rmSync(receipt1284, { recursive: true });
  json(receipt1284, binding1284);
  const originalArt1284 = readFileSync(join(source, 'parts/face.png'));
  const changedArt1284 = readPng(join(source, 'parts/face.png'));
  changedArt1284.data[(2 * 4 + 2) * 4]++;
  writePng(join(source, 'parts/face.png'), changedArt1284);
  const changedPrepared1284 = join(dir, 'binding-changed-prepared');
  const changedManifest1284 = prepareDepth({ parts: source, config: configPath, out: changedPrepared1284 });
  let mismatch1284 = '';
  try { applyDepth({ ...args, manifest: join(changedPrepared1284, 'manifest.json'), out: failed1284 }); }
  catch (e) { if (!(e instanceof PartsError)) throw e; mismatch1284 = e.problems.map(p => `${p.code}: ${p.object} — ${p.detail}`).join(' | '); }
  say('DMP1284_CHANGED_SAME_SIZE_INPUT_OLD_MAP_REFUSES_BEFORE_EMIT',
    JSON.stringify(changedManifest1284.parts[0].inputSize) === JSON.stringify(manifest.parts[0].inputSize) &&
    changedManifest1284.parts[0].inputSha256 !== binding1284.inputSha256 && mismatch1284.includes('DEPTH_MAP_BINDING: part "face"') &&
    mismatch1284.includes(`found ${binding1284.inputSha256}; required ${changedManifest1284.parts[0].inputSha256}`) &&
    mismatch1284.includes('re-run depth for these inputs, then rig-parts depth-bind --map <numeric-map.json> --input <prepared.png> --part <name>') && !existsSync(failed1284), mismatch1284);
  writeFileSync(join(source, 'parts/face.png'), originalArt1284);
  // Restore both fixture inputs before existing planted map/manifest controls run.
  rmSync(receipt1284);
}
