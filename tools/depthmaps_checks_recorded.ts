/** Recorded depth replacement controls extracted from tools/check_depthmaps.ts. */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync,   writeFileSync } from 'node:fs';
import { dirname,  join,   } from 'node:path';
import { readReplacementRecord, replacementTreeDigest, verifyDepthReplacementDelta } from '@rig-c/parts/replace-parts';
import { readMaterialSources, writeMaterialSources } from '../src/cutmaterialio.ts';
import {  bindDepthMap,  prepareDepth,  } from '../src/depthworkflow.ts';
import {  partImageReference, readParts,  } from '../src/parts.ts';
import { relocateConfigReferences } from '../src/configrelocation.ts';
import {  readPng, writePng } from '../src/raster/png.ts';
import { editedPartPngBytes } from './check_edited_parts.ts';
import { type Obj, type RunCli, type Say, checkDepthPlacementCase, codes, depthApplyArgs, equalJson, json, runDepthApplyCli, sha256 } from './depthmaps_checks_shared.ts';

type DepthInventoryRow = { path: string; bytes: number; sha256: string };

function depthInventory(root: string): DepthInventoryRow[] {
  const collect = (dir: string, prefix: string): DepthInventoryRow[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = `${prefix}${entry.name}`, full = join(dir, entry.name);
      if (entry.isDirectory()) return collect(full, `${path}/`);
      const bytes = readFileSync(full);
      return [{ path, bytes: bytes.length, sha256: sha256(bytes) }];
    });
  return collect(root, '').sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

const inventoryHash = (rows: DepthInventoryRow[]): string => sha256(JSON.stringify(rows) + '\n');

function runRecordedDepthCli(args: string[]): ReturnType<RunCli> {
  const child = spawnSync(process.execPath, [join(import.meta.dir, '../cli.ts'), ...args], {
    encoding: 'utf8', maxBuffer: 1 << 24,
  });
  if (child.error) throw child.error;
  return { status: child.status, out: `${child.stdout ?? ''}${child.stderr ?? ''}` };
}

function depthCliEvidence(run: ReturnType<RunCli>, code?: string): string {
  const lines = run.out.trim().split('\n').map(line => line.trim());
  const evidence = code === undefined ? lines.find(line => line.startsWith('FAIL  ')) ?? lines.at(-1) :
    lines.find(line => line.startsWith(`FAIL  ${code}:`));
  return `exit ${run.status}; ${evidence ?? 'no matching line'}`;
}

function replaceRecordedColour(dir: string, source: string, name: string, run: RunCli): string {
  const manifest = readParts(join(source, 'parts.json'));
  const part = manifest.parts.find(row => row.name === name);
  if (part === undefined) throw new Error(`source has no ${name} part`);
  const imagePath = join(source, partImageReference(part).path), art = readPng(imagePath);
  const neighbours = manifest.parts.filter(row => row.name !== name);
  let at = -1;
  for (let i = 0; i < art.width * art.height && at < 0; i++) {
    if (art.data[i * 4 + 3] !== 255) continue;
    const x = part.x + i % art.width, y = part.y + Math.floor(i / art.width);
    if (neighbours.every(row => x < row.x || x >= row.x + row.w || y < row.y || y >= row.y + row.h)) at = i;
  }
  if (at < 0) throw new Error(`${name} has no opaque pixel outside its neighbours' boxes`);
  art.data[at * 4] ^= 1;
  const bytes = editedPartPngBytes(art), file = 'edited.png';
  const edits = join(dir, 'edits.json'), recorded = join(dir, 'recorded');
  writeFileSync(join(dir, file), bytes);
  json(edits, { rig_size: manifest.rig_size, dir: '.', edits: [{
    box: [part.x, part.y, part.w, part.h],
    receipt: { part: name, file, sha256: sha256(bytes), from_sha256: sha256(readFileSync(imagePath)), editor: 'fixture-retouch' },
  }] });
  const replaced = run(['replace-parts', '--parts', source, '--edits', edits, '--out', recorded]);
  if (replaced.status !== 0) throw new Error(depthCliEvidence(replaced));
  return recorded;
}

function recordedDepthInputs(dir: string, parts: string, rigConfig: string, scaleFactor = 1, clear: string[] = []): Parameters<typeof runDepthApplyCli>[0] {
  mkdirSync(dir, { recursive: true });
  const face = readParts(join(parts, 'parts.json')).parts.find(row => row.name === 'face');
  if (face === undefined) throw new Error('source has no face part');
  const config = join(dir, 'depth.json'), prepared = join(dir, 'inference'), map = join(dir, 'face-map.json');
  json(config, { spec: 'rig-parts-depth/1', prepare: { longSide: 1, paddingFraction: 0, padding: 0 },
    groups: { head: { near: 'white', zScale: 100 * scaleFactor, pivot: 30 } },
    parts: { face: { map: 'face-map.json', source: 'depth', frame: 'part', group: 'head', median: 50 * scaleFactor, relief: 10 * scaleFactor } }, clear });
  json(map, { spec: 'rig-parts-map/1', width: face.w, height: face.h, channels: 1,
    data: Array.from({ length: face.w * face.h }, (_, i) => i) });
  prepareDepth({ parts, config, out: prepared });
  bindDepthMap({ map, input: join(prepared, 'face.png'), part: 'face' });
  return { parts, config, manifest: join(prepared, 'manifest.json'), rigConfig, out: join(dir, 'applied') };
}

function checkRecordedDepthChain(args: Parameters<typeof runDepthApplyCli>[0], run: RunCli, say: Say, sourceKind: 'assembled' | 'replaced'): void {
  const sourceRows = depthInventory(args.parts), sourceHash = inventoryHash(sourceRows);
  const pointer = `.parts-replacements/${sourceHash}.json`, result = join(args.out, 'set');
  const prefix = sourceKind === 'assembled' ? 'DR1642_PUBLIC_ASSEMBLED' : 'DR1642';
  const apply = run(depthApplyArgs(args, sourceHash));
  say(`${prefix}_APPLY_BUNDLE`, apply.status === 0 && equalJson(readdirSync(args.out).sort(), ['config.json', 'depth-report.json', 'set']), depthCliEvidence(apply));
  if (apply.status !== 0) return;
  const before = readParts(join(args.parts, 'parts.json')), after = readParts(join(result, 'parts.json'));
  const prior = before.replacement_record;
  const resultRows = depthInventory(result).filter(row => row.path !== pointer);
  const resultHash = inventoryHash(resultRows), changed = ['parts.json', 'parts/face_depth.png'];
  const copied = sourceRows.filter(row => !changed.includes(row.path));
  const sheet = resultRows.find(row => row.path === 'parts/face_depth.png');
  const receipt = readReplacementRecord(readFileSync(join(result, pointer)));
  const verified = verifyDepthReplacementDelta(args.parts, result);
  const withoutFaceDepth = ({ replacement_record: _pointer, parts, ...rest }: typeof before) => ({ ...rest, parts: parts.map(part => {
    if (part.name !== 'face') return part;
    const { depth: _depth, ...fields } = part;
    return fields;
  }) });
  const lineage = sourceKind === 'assembled' ? prior === undefined : prior !== undefined && copied.some(row => row.path === prior);
  say(`${prefix}_EXACT_INVENTORY_AND_DIGESTS`, lineage && after.replacement_record === pointer &&
    receipt.change === 'depth' && !Object.hasOwn(receipt, 'replaced') && equalJson(verified, receipt) &&
    receipt.source_sha256 === sourceHash && receipt.result_sha256 === resultHash &&
    replacementTreeDigest(args.parts) === sourceHash && replacementTreeDigest(result, { result: true }) === resultHash &&
    equalJson(sourceRows, depthInventory(args.parts)) &&
    equalJson(resultRows.filter(row => !changed.includes(row.path)), copied) &&
    equalJson(withoutFaceDepth(before), withoutFaceDepth(after)) &&
    equalJson(receipt.copied, copied.map(row => row.path)) && equalJson(receipt.rederived, changed) && equalJson(receipt.omitted, []) &&
    sheet !== undefined &&
    equalJson(receipt.depth_changes, [{ part: 'face', group: 'head', before: null, after: { ...sheet, near: 'white', zScale: 100 } }]) &&
    equalJson(receipt.groups, [{ group: 'head', near: 'white', zScale: 100 }]),
  `${copied.length} identical non-depth files; prior receipt ${prior === undefined ? 'absent' : 'recorded'}; source ${sourceHash}; result ${resultHash}`);
  if (sourceKind === 'assembled') return;
  const rig = join(dirname(args.out), 'rig'), check = join(dirname(args.out), 'check');
  const rigRun = run(['rig', '--parts', result, '--config', join(args.out, 'config.json'), '--out', rig]);
  say('DR1642_RIG_GREEN', rigRun.status === 0 && existsSync(join(rig, 'rig.json')), depthCliEvidence(rigRun));
  if (rigRun.status !== 0) return;
  const checkRun = run(['check', '--parts', result, '--rig', rig, '--out', check]);
  const reportPath = join(check, 'check.json');
  const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) as Obj : {};
  say('DR1642_CHECK_GREEN', checkRun.status === 0 && report.PASS === true && report.gate_spine_html_green === true,
    `${depthCliEvidence(checkRun)}; PASS ${String(report.PASS)}; core gate ${String(report.gate_spine_html_green)}`);
}

/** The expected-files caller checks the public input pin before this control reads it. */
export function runPublicDepthReplacementChecks(dir: string, example: string, run: RunCli, say: Say): void {
  checkDepthPlacementCase(say, 'DR1642_PUBLIC_FIXTURE', () => {
    mkdirSync(dir, { recursive: true });
    const raw = JSON.parse(readFileSync(join(example, 'config.json'), 'utf8')) as Obj;
    raw.turn = { pivot: 20, roles: { face: 'surface' } };
    relocateConfigReferences(raw, example, dir, 'relative');
    const config = join(dir, 'rig-config.json');
    json(config, raw);
    const inputs = join(example, 'inputs'), assembled = join(dir, 'assembled');
    const assembly = run(['assemble', '--config', config, '--source', join(inputs, 'painting.png'),
      '--full', join(inputs, 'layers/full'), '--head', join(inputs, 'layers/head'), '--out', assembled]);
    say('DR1642_PUBLIC_ASSEMBLE', assembly.status === 0, depthCliEvidence(assembly));
    if (assembly.status !== 0) return [false, 'public turn assembly did not produce parts'];
    const source = join(assembled, 'rig'), derived = join(dir, 'derived');
    checkRecordedDepthChain(recordedDepthInputs(join(dir, 'plain'), source, config), run, say, 'assembled');
    mkdirSync(derived);
    const recorded = replaceRecordedColour(derived, source, 'shoes', run);
    checkRecordedDepthChain(recordedDepthInputs(derived, recorded, config), run, say, 'replaced');
    return [true, 'pinned public demo with plain assembly and an opaque RGB edit in shoes, both with a generated scalar map for face'];
  });
}

export function runRecordedDepthChecks(dir: string, rawSource: string, rigConfig: string, say: Say): void {
  checkDepthPlacementCase(say, 'DR1642_SYNTHETIC_FIXTURE', () => {
    mkdirSync(dir, { recursive: true });
    const run = runRecordedDepthCli;
    const recorded = replaceRecordedColour(dir, rawSource, 'face', run);
    const config = JSON.parse(readFileSync(rigConfig, 'utf8')) as Obj;
    config.motion = { duration: 1, tracks: [{ bone: 'chest', prop: 'translatey', amp: 6, period: 1, phase: 0 }] };
    const activeConfig = join(dir, 'rig-config.json');
    json(activeConfig, config);
    const args = recordedDepthInputs(dir, recorded, activeConfig);
    const sourceRows = depthInventory(recorded), sourceHash = inventoryHash(sourceRows);
    const wrongHash = (sourceHash[0] === '0' ? '1' : '0') + sourceHash.slice(1);
    const refusal = (name: string, code: string, out: string, parts: string, hash: string, words: RegExp): void => {
      const result = run(depthApplyArgs({ ...args, parts, out }, hash));
      const evidence = depthCliEvidence(result, code);
      say(`DR1642_${name}`, result.status === 1 && !existsSync(out) && words.test(evidence), evidence);
    };
    refusal('WRONG_SOURCE_HASH', 'REPLACE_PART_SOURCE_HASH', join(dir, 'wrong-hash'), recorded, wrongHash,
      new RegExp(`REPLACE_PART_SOURCE_HASH:.*${sourceHash}.*${wrongHash}`));
    refusal('OVERLAPPING_OUTPUT', 'DEPTH_RECORD_OUTPUT', join(recorded, 'nested'), recorded, sourceHash, /DEPTH_RECORD_OUTPUT:.*--out/);

    const wrongReceipt = join(dir, 'wrong-receipt');
    cpSync(recorded, wrongReceipt, { recursive: true });
    const prior = readParts(join(recorded, 'parts.json')).replacement_record;
    if (prior === undefined) throw new Error('replaced fixture has no active receipt');
    const priorReceipt = readReplacementRecord(readFileSync(join(wrongReceipt, prior)));
    json(join(wrongReceipt, prior), { ...priorReceipt, result_sha256: wrongHash });
    refusal('WRONG_SOURCE_RECEIPT', 'REPLACE_PART_RECORD', join(dir, 'wrong-receipt-out'), wrongReceipt,
      inventoryHash(depthInventory(wrongReceipt)), /REPLACE_PART_RECORD:.*result sha256/);

    const material = join(dir, 'material');
    cpSync(rawSource, material, { recursive: true });
    const materialManifest = join(material, 'parts.json'), materialParts = readParts(materialManifest);
    writeMaterialSources(materialManifest, join(material, 'parts'), materialParts, []);
    const materialSources = readMaterialSources(material, materialParts);
    const materialArgs = recordedDepthInputs(join(dir, 'material-inputs'), material, activeConfig);
    const blocked = run(depthApplyArgs(materialArgs, inventoryHash(depthInventory(material))));
    const materialEvidence = depthCliEvidence(blocked, 'DEPTH_RECORD_MANIFEST_BOUND');
    say('DR1642_MANIFEST_BOUND_SOURCE', materialSources.length === 0 && blocked.status === 1 && !existsSync(materialArgs.out) &&
      /DEPTH_RECORD_MANIFEST_BOUND:\s+cut_material_sources\.json.*found.*required/i.test(materialEvidence),
    `reader verified a sidecar with ${materialSources.length} source rows; ${materialEvidence}`);

    checkRecordedDepthChain(args, run, say, 'replaced');
    const result = join(args.out, 'set'), pointer = `.parts-replacements/${sourceHash}.json`;
    if (!existsSync(join(result, pointer))) return [false, 'no signed result for the planted delta'];

    const update = recordedDepthInputs(join(dir, 'update'), result, activeConfig, 2, ['torso']);
    const updateHash = inventoryHash(depthInventory(result));
    const updateRun = run(depthApplyArgs(update, updateHash));
    checkDepthPlacementCase(say, 'DR1642_METADATA_ONLY_AND_EXPLICIT_CLEAR', () => {
      if (updateRun.status !== 0) return [false, depthCliEvidence(updateRun)];
      const delta = verifyDepthReplacementDelta(result, join(update.out, 'set'));
      const [face, torso] = delta.depth_changes;
      return [delta.depth_changes.length === 2 && face?.part === 'face' && face.group === 'head' &&
        face.before?.zScale === 100 && equalJson(face.after, { ...face.before, zScale: 200 }) &&
        torso?.part === 'torso' && torso.group === null && torso.before?.path === 'parts/torso_depth.png' && torso.after === null &&
        delta.copied.includes(pointer) && delta.copied.includes(prior) && delta.copied.includes('parts/face_depth.png') &&
        equalJson(delta.rederived, ['parts.json']) && equalJson(delta.omitted, ['parts/torso_depth.png']),
      `${depthCliEvidence(updateRun)}; same sheet hash ${face?.before?.sha256 === face?.after?.sha256}; rederived ${delta.rederived}; omitted ${delta.omitted}`];
    });

    const tampered = join(dir, 'tampered');
    cpSync(result, tampered, { recursive: true });
    const record = readReplacementRecord(readFileSync(join(tampered, pointer)));
    const colour = 'parts/torso.png', art = readPng(join(tampered, colour));
    const at = art.data.findIndex((value, index) => index % 4 === 3 && value === 255) - 3;
    if (at < 0) throw new Error('torso fixture has no opaque pixel');
    art.data[at] ^= 1;
    writePng(join(tampered, colour), art);
    const recomputed = inventoryHash(depthInventory(tampered).filter(row => row.path !== pointer));
    json(join(tampered, pointer), { ...record, result_sha256: recomputed,
      copied: record.copied.filter(path => path !== colour), rederived: [...record.rederived, colour].sort() });
    const deltaCodes = codes(() => verifyDepthReplacementDelta(recorded, tampered));
    say('DR1642_NON_DEPTH_CHANGE_WITH_RECOMPUTED_DIGEST_AND_CLASSES', record.copied.includes(colour) &&
      recomputed !== record.result_sha256 && replacementTreeDigest(tampered, { result: true }) === recomputed &&
      deltaCodes.some(code => code.startsWith('DEPTH_RECORD_DELTA:') && code.includes(colour)), deltaCodes.join(' | '));
    return [equalJson(depthInventory(recorded), sourceRows), `${sourceRows.length} source inventory rows unchanged after positive and planted runs`];
  });
}
