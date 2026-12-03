#!/usr/bin/env bun
/** #356 pure merge + real filesystem/CLI controls; run with Bun, never bundled. */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { configWriteFixture, configWriteProposal } from '../fixtures/configwrite.ts';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe } from '../fixtures/cloth.ts';
import { PROPOSE_PARTS, writeProposeFixture } from '../fixtures/propose.ts';
import { WRAPPER_LAYERS, writeWrapperFixture } from '../fixtures/synthetic.ts';
import { block } from '../fixtures/rig.ts';
import { mergeConfigProposal, type ConfigJson, type ConfigObject, type ConfigWritePatch } from '../src/configwrite.ts';
import { parseConfig } from '../src/config.ts';
import { PartsError } from '../src/errors.ts';
import { KEYPOINTS_SPEC } from '../src/keypoints.ts';
import { splicedEdits } from '../src/meshdraft.ts';
import { DEFAULT_GRID_RULE, propose, PROPOSAL_CONFIG_SECTIONS, readPartSet } from '../src/propose.ts';
import { KEYPOINT_NAMES } from '../src/skeleton.ts';
import { encodePngBytes, readPng } from '../src/raster/png.ts';
import { configWriteLines, readConfigWriteTarget, stageConfigWrite, stageConfigWriteBatch } from './configwrite.ts';

const ROOT = resolve(import.meta.dir, '..');
/** Run the existing controls explicitly; the caller owns this directory and reporting. */
export function runConfigWriteChecks(dir: string, report: (name: string, ok: boolean, detail: string) => void, installedBin: string | null = null): number {
  if (installedBin !== null && !existsSync(installedBin)) throw new Error('--installed-bin must name the actual installed launcher');
  mkdirSync(dir, { recursive: true });
  let failed = 0;
  function check(name: string, ok: boolean, detail: string): void {
    report(name, ok, detail);
    if (!ok) failed++;
  }
  function rejected(fn: () => unknown, code: string, path?: string, detailIncludes?: string): boolean {
    try { fn(); return false; }
    catch (e) { return e instanceof PartsError && e.problems.some(p => p.code === code && (path === undefined || p.object.includes(path)) && (detailIncludes === undefined || p.detail.includes(detailIncludes))); }
  }
  function freeze(value: unknown): void {
    if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
    Object.freeze(value);
    for (const v of Object.values(value)) freeze(v);
  }
  function save(path: string, value: unknown): void { writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`); }
  function read(path: string): ConfigObject { return JSON.parse(readFileSync(path, 'utf8')) as ConfigObject; }
  function cli(args: string[], cwd = ROOT): { status: number | null; stdout: string; stderr: string } {
    const r = installedBin === null ? spawnSync(process.execPath, [join(ROOT, 'cli.ts'), ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }) : spawnSync(installedBin, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  }
  function temporaryCount(): number { return readdirSync(dir, { recursive: true }).filter(n => n.includes('.rig-parts-')).length; }
  const initial = configWriteFixture();
  const baseline = structuredClone(initial);
  freeze(initial);
  const headPatch: ConfigWritePatch = { kind: 'head-box', head_box: [4, 4, 20, 20] };
  const head = mergeConfigProposal(initial, headPatch);
  const expectedHead = structuredClone(baseline);
  (expectedHead.seethrough as Record<string, unknown>).head_box = [4, 4, 20, 20];
  check('CW_HEAD', same(head.config, expectedHead) && same(head.changes, [{ path: 'seethrough.head_box', kind: 'replaced' }]), 'only the nested head box changes; authored siblings stay');
  const planPatch: ConfigWritePatch = { kind: 'assemble-plan', plan: [['changed', 'full', 'topwear']], extend_below_crop: [] };
  const planInput = structuredClone(baseline);
  (planInput.assemble as Record<string, unknown>).extend_below_crop = [{ part: 'old', run: 'head', tag: 'face' }];
  const plan = mergeConfigProposal(planInput, planPatch);
  const expectedPlan = structuredClone(planInput);
  Object.assign(expectedPlan.assemble as object, { plan: [['changed', 'full', 'topwear']], extend_below_crop: [] });
  check('CW_PLAN', same(plan.config, expectedPlan) && same(plan.changes.map(c => c.path), ['assemble.plan', 'assemble.extend_below_crop']), 'plan and extension replaced as whole fields, including clearing extension');
  const proposal = configWriteProposal();
  const inputMotion = structuredClone(baseline);
  (inputMotion.motion as Record<string, unknown>).animations_from = './anims/authored.json';
  const applied = mergeConfigProposal(inputMotion, { kind: 'proposal', proposal, sections: PROPOSAL_CONFIG_SECTIONS });
  const expectedProposal = structuredClone(inputMotion);
  // Independent fixture expectation: these five fields are present; optional constraints are absent and retained.
  expectedProposal.bones = structuredClone(proposal.bones);
  expectedProposal.meshes = structuredClone(proposal.meshes);
  expectedProposal.regions = structuredClone(proposal.regions);
  expectedProposal.motion = structuredClone(proposal.motion);
  expectedProposal.proposed_rig_scale = 0.5;
  check('CW_PROPOSAL', same(applied.config, expectedProposal) && !('notes' in applied.config) && applied.changes.some(c => c.path === 'motion.animations_from' && c.kind === 'removed'), 'whole-section replacement removes unproposed motion subfields; optional absent sections kept; notes excluded; scale saved');
  check('CW_NOOP', mergeConfigProposal(head.config, headPatch).changes.length === 0, 'identical patch has no semantic changes');
  const receiptInput = structuredClone(baseline);
  (receiptInput.assemble as Record<string, unknown>).edited_parts = { dir: '.', receipts: [] };
  const receiptPart = parseConfig(receiptInput).assemble.plan[0][0];
  const receiptPatch: ConfigWritePatch = { kind: 'edited-part-receipt', receipt: {
    part: receiptPart, file: 'edited.png', sha256: '1'.repeat(64), from_sha256: '2'.repeat(64), editor: 'fixture editor',
  } };
  const receiptAdded = mergeConfigProposal(receiptInput, receiptPatch);
  check('CW_EDITED_RECEIPT_SINGLE_ROW', same(receiptAdded.edits, [{ path: ['assemble', 'edited_parts', 'receipts', 0], value: receiptPatch.receipt, insert: true }]) &&
    same(receiptAdded.changes, [{ path: 'assemble.edited_parts.receipts[0]', kind: 'added' }]) &&
    mergeConfigProposal(receiptAdded.config, receiptPatch).changes.length === 0 && typeof parseConfig(receiptAdded.config).key === 'string',
    'receipt patch owns one array element and a repeated semantic value is a byte-preserving no-op');
  const reordered = mergeConfigProposal(initial, { kind: 'head-box', head_box: [0, 0, 8, 8] });
  check('CW_PURE', same(initial, baseline) && reordered.changes.length === 0 && applied.config.constraints !== inputMotion.constraints, 'frozen source untouched; output owns a separate JSON copy');
  check('CW_ROOT', rejected(() => mergeConfigProposal([], headPatch), 'CONFIG_FIELD_TYPE', 'config'), 'non-object destination refused');
  for (const section of ['seethrough', 'assemble']) check(`CW_PARENT_${section}`, rejected(() => mergeConfigProposal({ [section]: null }, section === 'seethrough' ? headPatch : planPatch), 'CONFIG_FIELD_TYPE', section), 'wrong parent refused instead of replaced');
  check('CW_NONJSON', rejected(() => mergeConfigProposal({ x: undefined }, headPatch), 'CONFIG_FIELD_TYPE', 'config.x'), 'undefined is not silently dropped');
  const cycle: Record<string, unknown> = {}; cycle.self = cycle;
  check('CW_CYCLE', rejected(() => mergeConfigProposal(cycle, headPatch), 'CONFIG_FIELD_TYPE', 'config.self'), 'cycle is named');
  check('CW_SCALE', rejected(() => parseConfig({ ...applied.config, assemble: { ...(applied.config.assemble as ConfigObject), rig_scale: 0.25 } }), 'CONFIG_PROPOSED_RIG_SCALE'), 'existing full validator owns incompatible scale; merge does not erase its record');
  const unknownBone = structuredClone(proposal); unknownBone.regions.eye = 'missing';
  const badCoverage = mergeConfigProposal(initial, { kind: 'proposal', proposal: unknownBone, sections: PROPOSAL_CONFIG_SECTIONS });
  check('CW_VALIDATOR', rejected(() => parseConfig(badCoverage.config), 'CONFIG_NAME_RESOLVES'), 'merge does not invent a bone to make invalid proposal pass');

  const targetPath = join(dir, 'config.json'); save(targetPath, configWriteFixture());
  chmodSync(targetPath, 0o640);
  const snap = readConfigWriteTarget(targetPath), staged = stageConfigWrite(snap, headPatch);
  check('CW_STAGED', readFileSync(targetPath, 'utf8') === snap.original, 'stage validation leaves destination untouched');
  staged.commit(); staged.cancel();
  check('CW_COMMIT', same(read(targetPath), expectedHead) && (statSync(targetPath).mode & 0o777) === 0o640 && temporaryCount() === 0, 'commit saves complete merged config, preserves mode and cleans owned temp');
  const noOpSnap = readConfigWriteTarget(targetPath), beforeStat = statSync(targetPath), noOp = stageConfigWrite(noOpSnap, headPatch);
  noOp.commit();
  check('CW_FILE_NOOP', statSync(targetPath).mtimeMs === beforeStat.mtimeMs && readFileSync(targetPath, 'utf8') === noOpSnap.original && noOp.changes.length === 0 && configWriteLines(noOpSnap, noOp.changes)[0].endsWith('unchanged'), 'second run keeps exact bytes and mtime');
  const concurrent = stageConfigWrite(readConfigWriteTarget(targetPath), { kind: 'head-box', head_box: [2, 2, 18, 18] });
  const latest = `${readFileSync(targetPath, 'utf8')} `; writeFileSync(targetPath, latest);
  check('CW_RACE', rejected(() => concurrent.commit(), 'CONFIG_WRITE_CHANGED') && readFileSync(targetPath, 'utf8') === latest && temporaryCount() === 0, 'concurrent content preserved rather than overwritten');
  const badSnap = readConfigWriteTarget(targetPath);
  check('CW_ATOMIC_REFUSAL', rejected(() => stageConfigWrite(badSnap, { kind: 'head-box', head_box: [0, 0, 8, 9] }), 'CONFIG_HEAD_BOX_SQUARE') && readFileSync(targetPath, 'utf8') === latest && temporaryCount() === 0, 'existing stage validator rejects nonsquare box; no target/temp residue');
  const renamePath = join(dir, 'rename.json'); save(renamePath, configWriteFixture());
  const renameBefore = readFileSync(renamePath, 'utf8');
  const renameFailed = stageConfigWrite(readConfigWriteTarget(renamePath), headPatch, { replace: () => { throw new Error('injected replace failure'); } });
  check('CW_RENAME_FAILURE', rejected(() => renameFailed.commit(), 'CONFIG_WRITE_FAILED') && readFileSync(renamePath, 'utf8') === renameBefore && temporaryCount() === 0, 'replace-operation failure keeps original and removes only staged file');
  const batchPaths = [join(dir, 'batch-first.json'), join(dir, 'batch-second.json')];
  const resetBatch = (): void => { for (const path of batchPaths) { save(path, configWriteFixture()); chmodSync(path, 0o640); } };
  const batchRequests = () => batchPaths.map(path => ({ target: readConfigWriteTarget(path), patch: headPatch }));
  resetBatch();
  const batchBefore = batchPaths.map(path => readFileSync(path, 'utf8'));
  const batch = stageConfigWriteBatch(batchRequests());
  check('CW_BATCH_ALL_STAGED', batchPaths.every((path, i) => readFileSync(path, 'utf8') === batchBefore[i]) && temporaryCount() === 2,
    'every config stages through the sole adapter before either destination changes');
  batch.commit();
  check('CW_BATCH_COMMIT', batchPaths.every(path => same(read(path), expectedHead) && (statSync(path).mode & 0o777) === 0o640) && temporaryCount() === 0,
    'shared batch commits both complete configs, preserves modes and removes stages/backups');
  resetBatch();
  let batchReplacements = 0;
  const failingBatch = stageConfigWriteBatch(batchRequests(), { replace: (from, to) => {
    if (++batchReplacements === 2) throw new Error('injected second config commit failure');
    renameSync(from, to);
  } });
  check('CW_BATCH_SECOND_COMMIT_ROLLBACK', rejected(() => failingBatch.commit(), 'CONFIG_WRITE_FAILED', undefined, 'injected second config commit failure') &&
    batchReplacements === 2 && batchPaths.every((path, i) => readFileSync(path, 'utf8') === batchBefore[i] && (statSync(path).mode & 0o777) === 0o640) && temporaryCount() === 0,
    'second rename failure is injected after the first succeeds; shared helper restores first original bytes/mode and cancels all stages');
  const invalidBatchRequests = batchRequests(); invalidBatchRequests[1].patch = { kind: 'head-box', head_box: [0, 0, 8, 9] };
  check('CW_BATCH_INVALID_CANDIDATE', rejected(() => stageConfigWriteBatch(invalidBatchRequests), 'CONFIG_HEAD_BOX_SQUARE') &&
    batchPaths.every((path, i) => readFileSync(path, 'utf8') === batchBefore[i]) && temporaryCount() === 0,
    'invalid second candidate is refused before any destination changes or stage is retained');
  let restoreFailureReplacements = 0;
  const restoreFailure = stageConfigWriteBatch(batchRequests(), {
    replace: (from, to) => { if (++restoreFailureReplacements === 2) throw new Error('second commit failure'); renameSync(from, to); },
    restore: () => { throw new Error('injected restoration failure'); },
  });
  let restoreError: PartsError | null = null;
  try { restoreFailure.commit(); } catch (error) { if (error instanceof PartsError) restoreError = error; else throw error; }
  const retained = readdirSync(dir).filter(name => name.includes('.rig-parts-') && name.endsWith('.bak'));
  check('CW_BATCH_RESTORE_FAILURE_RETAINS_ORIGINAL', restoreError !== null && retained.length === 1 &&
    restoreError.problems.some(p => p.detail.includes('injected restoration failure') && p.detail.includes(join(dir, retained[0]))) &&
    readFileSync(join(dir, retained[0]), 'utf8') === batchBefore[0] && readFileSync(batchPaths[1], 'utf8') === batchBefore[1],
    'failed restoration preserves and names the exact original backup instead of deleting the only recovery bytes');
  for (const name of retained) renameSync(join(dir, name), batchPaths[0]);
  const deniedDir = join(dir, 'cleanup-denied'); mkdirSync(deniedDir);
  const deniedPath = join(deniedDir, 'config.json'); save(deniedPath, configWriteFixture());
  const deniedBefore = readFileSync(deniedPath, 'utf8');
  const denied = stageConfigWrite(readConfigWriteTarget(deniedPath), headPatch, { replace: () => { throw new Error('primary replacement failure'); }, remove: () => { throw new Error('injected cleanup failure'); } });
  let both: PartsError | null = null;
  try { denied.commit(); } catch (error) { if (error instanceof PartsError) both = error; else throw error; }
  const stranded = readdirSync(deniedDir).filter(n => n.includes('.rig-parts-'));
  check('CW_CLEANUP_FAILURE', both !== null && both.problems.some(p => p.detail.includes('primary replacement failure')) && both.problems.some(p => p.object.includes('.rig-parts-') && p.detail.includes('removing the staged config failed')) && readFileSync(deniedPath, 'utf8') === deniedBefore && stranded.length === 1, 'explicit replace/remove failure injection retains primary and exact-temp cleanup errors; independent of runner privilege');
  for (const name of stranded) rmSync(join(deniedDir, name));
  denied.cancel();
  const abortPath = join(dir, 'abort.json'); save(abortPath, configWriteFixture());
  const abortBefore = readFileSync(abortPath, 'utf8');
  const aborted = stageConfigWrite(readConfigWriteTarget(abortPath), headPatch, { remove: () => { throw new Error('injected abort cleanup failure'); } });
  let abortError: PartsError | null = null;
  try { aborted.abort(new Error('artifact emission failed')); } catch (error) { if (error instanceof PartsError) abortError = error; else throw error; }
  check('CW_ARTIFACT_CLEANUP_FAILURE', abortError !== null && abortError.problems.some(p => p.detail.includes('artifact emission failed')) && abortError.problems.some(p => p.detail.includes('injected abort cleanup failure')) && readFileSync(abortPath, 'utf8') === abortBefore, 'CLI-shared abort combines artifact and cleanup failures as named problems');
  for (const name of readdirSync(dir).filter(n => n.includes('.rig-parts-'))) rmSync(join(dir, name));
  aborted.cancel();
  const longPath = join(dir, `${'x'.repeat(240)}.json`); save(longPath, configWriteFixture());
  const longBefore = readFileSync(longPath, 'utf8');
  check('CW_TEMP_FAILURE', rejected(() => stageConfigWrite(readConfigWriteTarget(longPath), headPatch), 'CONFIG_WRITE_FAILED') && readFileSync(longPath, 'utf8') === longBefore && temporaryCount() === 0, 'actual filesystem rejects overlong sibling temporary name; original stays unchanged');
  const relative = join(dir, 'relative'); mkdirSync(join(relative, 'animations'), { recursive: true });
  const animationPath = join(relative, 'animations/extra.json'); save(animationPath, { spec: 'rigc-motion/1', animations: { probe: { duration: 1, tracks: [] } } });
  const relativePath = join(relative, 'config.json'); save(relativePath, configWriteFixture());
  const relativeProposal = configWriteProposal(); Object.assign(relativeProposal.motion, { animations_from: 'animations/extra.json' });
  const relativeStage = stageConfigWrite(readConfigWriteTarget(relativePath), { kind: 'proposal', proposal: relativeProposal, sections: PROPOSAL_CONFIG_SECTIONS });
  relativeStage.commit();
  check('CW_ANIMATION_BESIDE', (read(relativePath).motion as ConfigObject).animations_from === 'animations/extra.json', 'actual full loader resolves animations beside staged destination, not package cwd');
  rmSync(animationPath);
  const relativeBefore = readFileSync(relativePath, 'utf8');
  check('CW_ANIMATION_MISSING', rejected(() => stageConfigWrite(readConfigWriteTarget(relativePath), { kind: 'proposal', proposal: relativeProposal, sections: PROPOSAL_CONFIG_SECTIONS }), 'CONFIG_FILE_PRESENT') && readFileSync(relativePath, 'utf8') === relativeBefore && temporaryCount() === 0, 'same missing beside-config file is refused by actual full loader without replacement');
  const malformed = join(dir, 'malformed.json'); writeFileSync(malformed, '{');
  check('CW_JSON', rejected(() => readConfigWriteTarget(malformed), 'CONFIG_IS_JSON'), 'malformed destination named');
  const duplicate = join(dir, 'duplicate.json'); writeFileSync(duplicate, '{"key":"one","key":"two"}');
  check('CW_DUPLICATE', rejected(() => readConfigWriteTarget(duplicate), 'CONFIG_KEY_UNIQUE'), 'ambiguous duplicate keys refused before rewriting');
  const sym = join(dir, 'symlink.json'); symlinkSync(targetPath, sym);
  check('CW_SYMLINK', rejected(() => readConfigWriteTarget(sym), 'CONFIG_FIELD_TYPE') && lstatSync(sym).isSymbolicLink(), 'symlink remains intact');

  // Actual CLI entry points, driven by independently generated synthetic inputs.
  const layers = join(dir, 'layers'); writeWrapperFixture(layers);
  // The writer CLI fixture uses a square layer canvas; all existing rectangles fit.
  const layerManifest = read(join(layers, 'layers.json')); layerManifest.height = 64; save(join(layers, 'layers.json'), layerManifest);
  const early = { key: 'early', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 }, 'x-kept': { path: '../painting.png' } };
  const headFile = join(dir, 'head.json'); save(headFile, early);
  const headArgs = ['propose', '--head-box', '--full', layers, '--canvas', '64x64'];
  const plainHead = cli(headArgs), savedHead = cli([...headArgs, '--write-config', headFile]);
  if (plainHead.status !== 0 || savedHead.status !== 0) throw new Error(`head-box CLI: ${JSON.stringify({ plainHead, savedHead })}`);
  const last = JSON.parse(plainHead.stdout.trim().split('\n').at(-1) as string) as { head_box: number[] };
  check('CW_CLI_HEAD', plainHead.status === 0 && savedHead.status === 0 && savedHead.stdout === plainHead.stdout && same((read(headFile).seethrough as ConfigObject).head_box, last.head_box) && !('head_box' in read(headFile)), `actual head-box CLI stdout unchanged, nested field saved: ${savedHead.stderr}`);
  const poseDir = join(dir, 'pose-target'); mkdirSync(join(poseDir, 'poses'), { recursive: true });
  const posePath = join(poseDir, 'poses/body.json');
  save(posePath, { width: 64, height: 64, points: Object.fromEntries(KEYPOINT_NAMES.map(k => [k, [32, 32]])) });
  const poseTarget = join(poseDir, 'config.json');
  save(poseTarget, { ...early, generation: { checkpoint: 'fixture.safetensors', loras: [], trigger: '', identity: 'synthetic', sampler: { steps: 1, cfg: 1, sampler: 'euler', scheduler: 'normal' }, costume: 'synthetic', negative_extra: '', pose: 'standing', style: 'synthetic', negative_pose: 'synthetic negative', latent: [64, 64], seed: 0, control: { skeleton: 'poses/body.json', strength: 1, end_percent: 1 } } });
  const otherCwd = join(dir, 'unrelated-cwd'); mkdirSync(otherCwd);
  const beside = cli([...headArgs, '--write-config', poseTarget], otherCwd);
  const besideBefore = readFileSync(poseTarget, 'utf8');
  rmSync(posePath);
  const besideMissing = cli([...headArgs, '--write-config', poseTarget], otherCwd);
  check('CW_CLI_POSE_BESIDE', beside.status === 0 && besideMissing.status === 1 && besideMissing.stdout.includes('CONFIG_FILE_PRESENT') && readFileSync(poseTarget, 'utf8') === besideBefore && temporaryCount() === 0, `actual different-cwd CLI validates beside-config pose: ${besideMissing.stdout}`);
  const painting = join(dir, 'painting.png'); writeFileSync(painting, encodePngBytes(block(64, 64)));
  const planFile = join(dir, 'plan.json'); save(planFile, { ...early, seethrough: { ...early.seethrough, head_box: last.head_box } });
  const planArgs = ['assemble', '--propose-plan', '--source', painting, '--full', layers, '--head', layers, '--config', planFile];
  const plainPlan = cli(planArgs), savedPlan = cli([...planArgs, '--write-config', planFile]);
  const parsedPlan = JSON.parse(plainPlan.stdout) as { plan: unknown; extend_below_crop: unknown };
  check('CW_CLI_PLAN', plainPlan.status === 0 && savedPlan.status === 0 && savedPlan.stdout === plainPlan.stdout && same((read(planFile).assemble as ConfigObject).plan, parsedPlan.plan) && same((read(planFile).assemble as ConfigObject).extend_below_crop, parsedPlan.extend_below_crop), `actual plan CLI saves both fields: ${savedPlan.stderr}`);
  const parts = join(dir, 'parts'); const source = writeProposeFixture(parts);
  const proposalFile = join(dir, 'proposal-config.json');
  const base = { key: 'proposed', assemble: { rig_scale: 1, plan: PROPOSE_PARTS.map(p => [p.name, ...p.from.split(':')]) }, 'x-kept': { path: '../kept.png' } };
  save(proposalFile, base);
  const proposalOut = join(dir, 'out');
  const proposeArgs = ['propose', '--parts', parts, '--source', source, '--out', proposalOut];
  const plainProposal = cli([...proposeArgs, '--no-bust', 'historical fixture: no bust landmarks recorded']), savedProposal = cli([...proposeArgs, '--write-config', proposalFile, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const emitted = read(join(proposalOut, 'proposal.json'));
  const config = read(proposalFile);
  check('CW_CLI_PROPOSAL', plainProposal.status === 0 && savedProposal.status === 0 && plainProposal.stdout === savedProposal.stdout && config.proposed_rig_scale === 1 && same(config.bones, emitted.bones) && same(config['x-kept'], base['x-kept']) && !('notes' in config), `actual proposal CLI saves generated sections and scale: ${savedProposal.stderr}`);
  const unchangedBytes = readFileSync(proposalFile, 'utf8'), unchangedStat = statSync(proposalFile);
  const again = cli([...proposeArgs, '--write-config', proposalFile, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLI_IDEMPOTENT', again.status === 0 && again.stderr.includes('unchanged') && readFileSync(proposalFile, 'utf8') === unchangedBytes && statSync(proposalFile).mtimeMs === unchangedStat.mtimeMs, 'actual repeat does not rewrite config');
  const beforeCompare = read(proposalFile);
  const changedBone = (beforeCompare.bones as ConfigObject[]).find(b => 'name' in b);
  if (changedBone === undefined) throw new Error('fixture proposal has no named bone');
  (changedBone.at as number[])[0] += 10;
  save(proposalFile, beforeCompare);
  const compared = cli([...proposeArgs, '--compare', proposalFile, '--write-config', proposalFile, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const basis = read(join(proposalOut, 'basis.json')) as unknown as { bones: Array<{ bone: string; config: { origin_px: number; status: string } | null }> };
  const delta = basis.bones.find(b => b.bone === changedBone.name)?.config;
  check('CW_COMPARE_BEFORE', compared.status === 0 && delta?.origin_px === 10 && delta.status === 'differs' && same(read(proposalFile).bones, emitted.bones), 'basis comparison records the original 10px delta before config replacement');
  for (const artifact of ['proposal.json', 'basis.json', 'render/landmarks.png', 'render/landmarks_head.png']) {
    const collisionOut = join(dir, `collision-${artifact.replaceAll('/', '-')}`);
    const collisionTarget = join(collisionOut, artifact);
    mkdirSync(resolve(collisionTarget, '..'), { recursive: true }); save(collisionTarget, base);
    const original = readFileSync(collisionTarget, 'utf8');
    const call = cli(['propose', '--parts', parts, '--source', source, '--out', collisionOut, '--write-config', collisionTarget, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    check(`CW_COLLISION_${artifact}`, call.status === 1 && call.stdout.includes('CONFIG_WRITE_TARGET') && readFileSync(collisionTarget, 'utf8') === original, 'owned artifact cannot overwrite its destination config before refusal');
  }
  const realOut = join(dir, 'alias-out'), aliasOut = join(dir, 'alias-parent');
  mkdirSync(realOut); symlinkSync(realOut, aliasOut);
  const aliasTarget = join(realOut, 'proposal.json'); save(aliasTarget, base);
  const aliasBefore = readFileSync(aliasTarget, 'utf8');
  const aliased = cli(['propose', '--parts', parts, '--source', source, '--out', aliasOut, '--write-config', aliasTarget, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_COLLISION_ALIAS', aliased.status === 1 && aliased.stdout.includes('CONFIG_WRITE_TARGET') && readFileSync(aliasTarget, 'utf8') === aliasBefore, 'symlinked output parent cannot hide collision');
  const hardOut = join(dir, 'hard-out'); mkdirSync(hardOut);
  const hardTarget = join(dir, 'hard-config.json'); save(hardTarget, base); linkSync(hardTarget, join(hardOut, 'basis.json'));
  const hardBefore = readFileSync(hardTarget, 'utf8');
  const hard = cli(['propose', '--parts', parts, '--source', source, '--out', hardOut, '--write-config', hardTarget, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_COLLISION_HARDLINK', hard.status === 1 && hard.stdout.includes('CONFIG_WRITE_TARGET') && readFileSync(hardTarget, 'utf8') === hardBefore, 'inode alias cannot hide collision');

  const artifactOut = join(dir, 'artifact-write-fails'); mkdirSync(join(artifactOut, 'render/landmarks.png'), { recursive: true });
  const artifactConfig = join(dir, 'artifact-config.json'); save(artifactConfig, base);
  const artifactBefore = readFileSync(artifactConfig, 'utf8');
  const artifactFailure = cli(['propose', '--parts', parts, '--source', source, '--out', artifactOut, '--write-config', artifactConfig, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLI_ARTIFACT_FAILURE', artifactFailure.status === 1 && artifactFailure.stdout.includes('CONFIG_WRITE_FAILED') && !artifactFailure.stdout.includes('wrote proposal.json') && readFileSync(artifactConfig, 'utf8') === artifactBefore && temporaryCount() === 0, 'real output directory/file collision is formatted, original config preserved and staged temp cleaned');
  const mismatched = join(dir, 'scale.json'); save(mismatched, { ...base, assemble: { ...base.assemble, rig_scale: 0.5 } });
  const mismatchedBefore = readFileSync(mismatched, 'utf8');
  const scaleRefusal = cli([...proposeArgs, '--write-config', mismatched, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLI_SCALE', scaleRefusal.status === 1 && scaleRefusal.stdout.includes('CONFIG_PROPOSED_RIG_SCALE') && readFileSync(mismatched, 'utf8') === mismatchedBefore, 'actual draft scale mismatch refuses before replacing target');
  const fromConfigTakes = 'takes --parts, --source, --out, --from-config and optional --keypoints [--person] only';
  const usageFrom = cli([...proposeArgs, '--from-config', proposalFile, '--write-config', proposalFile]);
  check('CW_USAGE_FROM', usageFrom.status === 2 && usageFrom.stdout.includes(fromConfigTakes), 'writer refused for lint-only --from-config, listing its accepted flags');
  const srcImg = readPng(source);
  const kpFile = join(dir, 'from-config-keypoints.json');
  save(kpFile, {
    spec: KEYPOINTS_SPEC,
    space: { units: 'painting-px', origin: 'top-left', y: 'down' },
    width: srcImg.width,
    height: srcImg.height,
    source: 'check_configwrite fixture',
    people: [{ id: 'p0', joints: Object.fromEntries(KEYPOINT_NAMES.map(k => [k, { state: 'missing' }])) }],
  });
  const fromConfigAcceptedOut = join(dir, 'from-config-accepted');
  const fromConfigAccepted = cli(['propose', '--parts', parts, '--source', source, '--out', fromConfigAcceptedOut, '--from-config', proposalFile, '--keypoints', kpFile, '--person', 'p0']);
  const fromConfigRefusedExtras: ReadonlyArray<readonly [string, string[]]> = [
    ['--compare', ['--compare', proposalFile]],
    ['--full', ['--full', layers]],
    ['--head', ['--head', layers]],
    ['--wrist-snap', ['--keypoints', kpFile, '--wrist-snap', '20']],
    ['--grid-rule', ['--grid-rule', 'part']],
    ['--cloth', ['--cloth', proposalFile]],
    ['--write-config', ['--write-config', proposalFile]],
    ['--only-missing', ['--write-config', proposalFile, '--only-missing']],
  ];
  const fromConfigOtherRefused: ReadonlyArray<readonly [string, string[]]> = [
    ['--canvas', ['--canvas', '64x64']],
    ['--from', ['--from', proposalFile]],
    ['--head-box', ['--head-box']],
    ['--no-back-hair', ['--no-back-hair']],
    ['--person without --keypoints', ['--person', 'p0']],
  ];
  const refusedChecks = fromConfigRefusedExtras.map(([label, extra]) => {
    const r = cli(['propose', '--parts', parts, '--source', source, '--out', join(dir, 'fc-refused'), '--from-config', proposalFile, ...extra]);
    return { label, ok: r.status === 2 && r.stdout.includes('FAIL  USAGE:') && r.stdout.includes(fromConfigTakes) };
  });
  const otherRefusedChecks = fromConfigOtherRefused.map(([label, extra]) => {
    const r = cli(['propose', '--parts', parts, '--source', source, '--out', join(dir, 'fc-refused'), '--from-config', proposalFile, ...extra]);
    return { label, ok: r.status === 2 && r.stdout.includes('FAIL  USAGE:') };
  });
  check(
    'CW_FROM_CONFIG_ACCEPTED_FLAGS',
    fromConfigAccepted.status !== 2 &&
      !fromConfigAccepted.stdout.includes('FAIL  USAGE:') &&
      existsSync(join(fromConfigAcceptedOut, 'render', 'landmarks_config.png')) &&
      refusedChecks.every(c => c.ok) &&
      otherRefusedChecks.every(c => c.ok),
    `accepted 6 flags (--parts, --source, --out, --from-config, --keypoints, --person) ran without USAGE (exit ${fromConfigAccepted.status}); all ${refusedChecks.length + otherRefusedChecks.length} other propose flags refused with USAGE`,
  );
  check('CW_USAGE_ASSEMBLE', cli(['assemble', '--source', painting, '--full', layers, '--config', planFile, '--write-config', planFile, '--out', join(dir, 'unused')]).status === 2, 'plain assemble cannot write config');
  const usageOther = cli([...planArgs, '--write-config', headFile]);
  check('CW_USAGE_OTHER', usageOther.status === 2 && usageOther.stdout.includes('assemble --propose-plan updates --config in place; only propose --cloth --write-config writes to a new file'), 'plan cannot transplant into another config and states both --write-config rules');
  check('CW_USAGE_VALUE', cli([...headArgs, '--write-config']).status === 2, 'missing destination is usage error');
  const missing = join(dir, 'missing.json');
  check('CW_MISSING', rejected(() => readConfigWriteTarget(missing), 'CONFIG_FILE_PRESENT', undefined, 'without --cloth, --write-config updates an existing config in place (only propose --cloth --write-config writes to a new file)') && !existsSync(missing), 'missing destination is not implicitly created and states both --write-config rules');
  // Existing and fresh modes share the writer, but retain different ownership
  // and validation. These checks compare unowned bytes, not a re-serialization.
  const bytePath = join(dir, 'byte-config.json');
  const byteBefore = JSON.stringify(configWriteFixture()).replace('"head_box":[0,0,8,8]', '"head_box" : [ 0, 0, 8, 8 ]');
  writeFileSync(bytePath, byteBefore);
  const byteValue = '[ 0, 0, 8, 8 ]', byteAt = byteBefore.indexOf(byteValue);
  const byteStage = stageConfigWrite(readConfigWriteTarget(bytePath), headPatch);
  byteStage.commit();
  const byteAfter = readFileSync(bytePath, 'utf8');
  check('CW_SPLICE_UNOWNED_BYTES', byteAt >= 0 && byteAfter.startsWith(byteBefore.slice(0, byteAt)) && byteAfter.endsWith(byteBefore.slice(byteAt + byteValue.length)) && same((read(bytePath).seethrough as ConfigObject).head_box, [4, 4, 20, 20]), 'same splice engine replaces the owned head_box value while every surrounding byte stays as authored');
  const equalOwnedPath = join(dir, 'equal-owned.json');
  const equalOwnedBefore = JSON.stringify(configWriteFixture()); writeFileSync(equalOwnedPath, equalOwnedBefore);
  const equalOwned = stageConfigWrite(readConfigWriteTarget(equalOwnedPath), { kind: 'proposal', proposal: configWriteProposal(), sections: PROPOSAL_CONFIG_SECTIONS });
  equalOwned.commit();
  const equalOwnedAfter = readFileSync(equalOwnedPath, 'utf8');
  check('CW_SPLICE_EQUAL_OWNED_BYTES', equalOwnedAfter !== equalOwnedBefore && equalOwnedAfter.includes('"bones":' + JSON.stringify(configWriteFixture().bones)) && equalOwnedAfter.includes('"meshes":' + JSON.stringify(configWriteFixture().meshes)) && equalOwnedAfter.includes('"regions":' + JSON.stringify(configWriteFixture().regions)), 'a changed motion/scale does not reserialize the semantically unchanged owned bones, meshes or regions');
  const freshPath = join(dir, 'fresh-parent', 'config.json');
  const freshText = '{ "key" : "partial", "x-record" : [ 1, 2 ] }\n';
  const freshStage = stageConfigWrite({ kind: 'fresh', path: freshPath, text: freshText });
  check('CW_FRESH_STAGED', !existsSync(freshPath) && temporaryCount() === 1, 'shared writer stages a partial cloth config without publishing or requiring rig sections');
  freshStage.commit(); freshStage.cancel();
  check('CW_FRESH_PUBLISH', readFileSync(freshPath, 'utf8') === freshText && temporaryCount() === 0, 'fresh mode publishes the checked text byte for byte and cleans its sibling temp');
  const freshCrossRule = 'unlike assemble --propose-plan and propose without --cloth, which update an existing --config in place';
  const freshRacePath = join(dir, 'fresh-race.json');
  const freshRace = stageConfigWrite({ kind: 'fresh', path: freshRacePath, text: freshText });
  writeFileSync(freshRacePath, 'concurrent creator');
  check('CW_FRESH_CHANGED', rejected(() => freshRace.commit(), 'PROPOSE_WRITE_CONFIG_FRESH', undefined, freshCrossRule) && readFileSync(freshRacePath, 'utf8') === 'concurrent creator' && temporaryCount() === 0, 'fresh mode rechecks its destination at commit and preserves an intervening creator');
  const freshAtomicPath = join(dir, 'fresh-atomic.json');
  const freshAtomic = stageConfigWrite({ kind: 'fresh', path: freshAtomicPath, text: freshText }, undefined, { publish: (from, to) => { writeFileSync(to, 'after the final check'); linkSync(from, to); } });
  check('CW_FRESH_ATOMIC', rejected(() => freshAtomic.commit(), 'PROPOSE_WRITE_CONFIG_FRESH', undefined, freshCrossRule) && readFileSync(freshAtomicPath, 'utf8') === 'after the final check' && temporaryCount() === 0, 'same-directory publish cannot replace a file created after the final absence check');
  const freshAbortPath = join(dir, 'fresh-abort.json');
  const freshAbort = stageConfigWrite({ kind: 'fresh', path: freshAbortPath, text: freshText });
  check('CW_FRESH_ABORT', rejected(() => freshAbort.abort(new Error('artifact emission failed')), 'CONFIG_WRITE_FAILED') && !existsSync(freshAbortPath) && temporaryCount() === 0, 'shared artifact abort leaves the fresh destination absent and removes its owned temp');
  const freshFailDir = join(dir, 'fresh-cleanup-failure'); mkdirSync(freshFailDir);
  const freshFailPath = join(freshFailDir, 'config.json');
  const freshFail = stageConfigWrite({ kind: 'fresh', path: freshFailPath, text: freshText }, undefined, { publish: () => { throw new Error('fresh publish failure'); }, remove: () => { throw new Error('fresh cleanup failure'); } });
  let freshErrors: PartsError | null = null;
  try { freshFail.commit(); } catch (error) { if (error instanceof PartsError) freshErrors = error; else throw error; }
  check('CW_FRESH_CLEANUP_FAILURE', freshErrors !== null && freshErrors.problems.some(p => p.detail.includes('fresh publish failure')) && freshErrors.problems.some(p => p.detail.includes('fresh cleanup failure') && p.object.includes('.rig-parts-')) && !existsSync(freshFailPath), 'shared fresh writer retains publication and cleanup errors together, with the exact staged path');
  for (const name of readdirSync(freshFailDir)) rmSync(join(freshFailDir, name));
  freshFail.cancel();
  // A single config follows the documented writer steps, not three isolated
  // merge calls: the saved head box feeds inputs/plan, and that plan feeds rig parts.
  const sequenceFull = join(dir, 'sequence-full');
  writeWrapperFixture(sequenceFull, [
    ...WRAPPER_LAYERS,
    { name: 'topwear', left: 20, top: 18, width: 24, height: 10, depth: 0.7, colour: [0, 0, 0], painted: 240, layout: 'flat' },
    { name: 'legwear', left: 28, top: 28, width: 8, height: 36, depth: 0.6, colour: [70, 110, 200], painted: 288, layout: 'flat' },
  ]);
  const sequenceManifest = join(sequenceFull, 'layers.json');
  save(sequenceManifest, { ...read(sequenceManifest), height: 64 });
  const sequenceConfig = join(dir, 'sequence-config.json'); save(sequenceConfig, early);
  const sequenceWork = join(dir, 'sequence-work');
  const sequenceCalls = [
    cli([...headArgs, '--write-config', sequenceConfig]),
    cli(['inputs', '--source', painting, '--config', sequenceConfig, '--out', join(dir, 'sequence-inputs')]),
    cli(['assemble', '--propose-plan', '--source', painting, '--full', sequenceFull, '--head', layers, '--config', sequenceConfig, '--write-config', sequenceConfig]),
    cli(['assemble', '--source', painting, '--full', sequenceFull, '--head', layers, '--config', sequenceConfig, '--out', sequenceWork]),
    cli(['propose', '--parts', join(sequenceWork, 'rig'), '--source', painting, '--out', sequenceWork, '--write-config', sequenceConfig, '--no-bust', 'historical fixture: no bust landmarks recorded']),
  ];
  const sequence = read(sequenceConfig);
  const sequenceProposalPath = join(sequenceWork, 'proposal.json');
  const sequenceProposal = existsSync(sequenceProposalPath) ? read(sequenceProposalPath) : null;
  check('CW_CLI_STEP_SEQUENCE', sequenceCalls.every(r => r.status === 0) && sequenceProposal !== null &&
    PROPOSAL_CONFIG_SECTIONS.every(k => sequenceProposal[k] === undefined || same(sequence[k], sequenceProposal[k])) &&
    existsSync(join(dir, 'sequence-inputs', 'st_input_head.png')) && same(sequence['x-kept'], early['x-kept']) &&
    same((sequence.seethrough as ConfigObject).head_box, last.head_box) && typeof parseConfig(sequence).key === 'string',
    'head-box -> inputs -> plan -> assemble -> proposal on one existing config: ' + sequenceCalls.map((r, i) => i + ': exit ' + r.status + (r.status === 0 ? '' : ' ' + r.stdout + r.stderr)).join(' | '));
  // The cloth mode retains its partial-config splice and fresh-file contract.
  const clothParts = join(dir, 'cloth-parts');
  const clothPainting = writeProposeFixture(clothParts, CLOTH_PARTS, CLOTH_RIG);
  const clothInput = join(dir, 'cloth-partial.json');
  const clothText = JSON.stringify({ key: 'cloth', cloth: clothRecipe(), 'x-kept': 'authored' }, null, 3) + '\n';
  writeFileSync(clothInput, clothText);
  const clothBase = ['propose', '--parts', clothParts, '--source', clothPainting, '--cloth', clothInput];
  const clothOutput = join(dir, 'cloth-written.json');
  const clothRun = cli([...clothBase, '--out', join(dir, 'cloth-out'), '--write-config', clothOutput, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const clothWritten = existsSync(clothOutput) ? read(clothOutput) : null;
  check('CW_CLOTH_PARTIAL', clothRun.status === 0 && clothWritten !== null && clothWritten['x-kept'] === 'authored' && !('assemble' in clothWritten) && readFileSync(clothInput, 'utf8') === clothText, 'cloth still splices a partial config without the in-place full loader');
  const clothBefore = clothWritten === null ? '' : readFileSync(clothOutput, 'utf8');
  const clothExists = cli([...clothBase, '--out', join(dir, 'cloth-refused'), '--write-config', clothOutput, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLOTH_FRESH', clothExists.status === 1 && clothExists.stdout.includes('PROPOSE_WRITE_CONFIG_FRESH') && clothExists.stdout.includes(freshCrossRule) && readFileSync(clothOutput, 'utf8') === clothBefore && !existsSync(join(dir, 'cloth-refused')), 'cloth never replaces an existing output and states both --write-config rules');
  for (const artifact of ['proposal.json', 'basis.json', 'render/landmarks.png', 'render/landmarks_head.png']) {
    const output = join(dir, 'cloth-collision-' + artifact.replaceAll('/', '-'));
    const target = join(output, artifact);
    const collision = cli([...clothBase, '--out', output, '--write-config', target, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    check('CW_CLOTH_COLLISION_' + artifact, collision.status === 1 && collision.stdout.includes('PROPOSE_WRITE_CONFIG_FRESH') && !existsSync(output), 'cloth refuses each owned artifact before creating any output');
  }
  const clothReal = join(dir, 'cloth-real'), clothAlias = join(dir, 'cloth-alias');
  mkdirSync(clothReal); symlinkSync(clothReal, clothAlias);
  const clothAliased = cli([...clothBase, '--out', clothAlias, '--write-config', join(clothReal, 'render', 'landmarks.png'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLOTH_ALIAS', clothAliased.status === 1 && clothAliased.stdout.includes('PROPOSE_WRITE_CONFIG_FRESH') && readdirSync(clothReal).length === 0, 'cloth output parent aliases cannot hide a collision on a not-yet-existing artifact');
  const clothHardOut = join(dir, 'cloth-hard'); mkdirSync(join(clothHardOut, 'render'), { recursive: true });
  const clothHardTarget = join(dir, 'cloth-hard-config.json'); save(clothHardTarget, { key: 'existing' });
  linkSync(clothHardTarget, join(clothHardOut, 'render', 'landmarks.png'));
  const clothHardBefore = readFileSync(clothHardTarget, 'utf8');
  const clothHard = cli([...clothBase, '--out', clothHardOut, '--write-config', clothHardTarget, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  check('CW_CLOTH_HARDLINK', clothHard.status === 1 && clothHard.stdout.includes('PROPOSE_WRITE_CONFIG_FRESH') && readFileSync(clothHardTarget, 'utf8') === clothHardBefore, 'existing inode aliases remain refused by the cloth fresh-file rule');

  // Issue #1428: propose --write-config keeps declared contour.bust shape fields for the same chest carrier part.
  const bustPartsDir = join(dir, 'bust-parts');
  const bustParts = [...PROPOSE_PARTS, { name: 'bodice', from: 'full:topwear', x: 50, y: 100, w: 100, h: 45, colour: [60, 80, 100] as [number, number, number] }];
  const bustPainting = writeProposeFixture(bustPartsDir, bustParts);
  const bustSet = readPartSet(bustPartsDir);
  const oldLandmarks = { apex_r: [75, 125] as [number, number], apex_l: [125, 125] as [number, number], cleavage: [100, 125] as [number, number] };
  const newLandmarks = { apex_r: [76, 124] as [number, number], apex_l: [124, 126] as [number, number], cleavage: [100, 125] as [number, number] };
  const initialBustDraft = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { landmarks: oldLandmarks });
  const redraftedRaw = propose(bustSet, undefined, null, DEFAULT_GRID_RULE, null, true, { landmarks: newLandmarks });
  const newLandmarksPath = join(dir, 'bust-new-landmarks.json');
  save(newLandmarksPath, newLandmarks);
  const bustPlan = bustParts.map((p) => [p.name, ...p.from.split(':')]);
  const makeBustConfig = (bustExtra: Record<string, ConfigJson>): ConfigObject => {
    const meshes = structuredClone(initialBustDraft.meshes) as unknown as ConfigObject;
    ((meshes.bodice as ConfigObject).contour as ConfigObject).bust = { ...oldLandmarks, ...bustExtra };
    return {
      key: 'bust-redraft',
      assemble: { rig_scale: 1, plan: bustPlan },
      bones: structuredClone(initialBustDraft.bones) as unknown as ConfigJson,
      meshes,
      regions: structuredClone(initialBustDraft.regions) as unknown as ConfigJson,
      motion: structuredClone(initialBustDraft.motion) as unknown as ConfigJson,
      motion_seams: structuredClone(initialBustDraft.motion_seams) as unknown as ConfigJson,
      proposed_rig_scale: initialBustDraft.proposed_rig_scale,
      'x-kept': { note: 'untouched' },
    };
  };
  const runBustRedraft = (label: string, cfgObj: ConfigObject, extraArgs: string[] = ['--bust-landmarks', newLandmarksPath]): { path: string; outDir: string; text: string; parsed: ConfigObject; proposal: ConfigObject; run: ReturnType<typeof cli> } => {
    const cfgPath = join(dir, `bust-${label}.json`);
    const outDir = join(dir, `bust-out-${label}`);
    save(cfgPath, cfgObj);
    const run = cli(['propose', '--parts', bustPartsDir, '--source', bustPainting, '--out', outDir, '--write-config', cfgPath, ...extraArgs]);
    return { path: cfgPath, outDir, text: readFileSync(cfgPath, 'utf8'), parsed: read(cfgPath), proposal: read(join(outDir, 'proposal.json')), run };
  };
  const soloCases: ReadonlyArray<readonly [string, string, Record<string, ConfigJson>, string]> = [
    ['BWS01_ALPHA_ALONE_SURVIVES_REDRAFT', 'alpha', { alpha: 0.3 }, '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"alpha":0.3}'],
    ['BWS02_CLEARANCE_ALONE_SURVIVES_REDRAFT', 'clearance', { clearance: 5.5 }, '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"clearance":5.5}'],
    ['BWS03_BONE_R_ALONE_SURVIVES_REDRAFT', 'bone_r', { bone_r: 'chest' }, '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"bone_r":"chest"}'],
    ['BWS04_BONE_L_ALONE_SURVIVES_REDRAFT', 'bone_l', { bone_l: 'hip' }, '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"bone_l":"hip"}'],
    ['BWS05_SPACING_ALONE_SURVIVES_REDRAFT', 'spacing', { spacing: 12 }, '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"spacing":12}'],
  ];
  for (const [id, label, fieldObj, expectedJson] of soloCases) {
    const res = runBustRedraft(label, makeBustConfig(fieldObj));
    const gotBust = JSON.stringify((((res.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust);
    check(id, res.run.status === 0 && gotBust === expectedJson, `exit ${res.run.status}; bust=${gotBust}`);
  }
  const allFiveCfg = makeBustConfig({});
  (((allFiveCfg.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust = {
    spacing: 12,
    bone_l: 'hip',
    bone_r: 'chest',
    clearance: 5.5,
    alpha: 0.3,
    cleavage: oldLandmarks.cleavage,
    apex_l: oldLandmarks.apex_l,
    apex_r: oldLandmarks.apex_r,
  };
  const allFiveRes = runBustRedraft('all-five', allFiveCfg);
  const allFiveWant = '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125],"alpha":0.3,"clearance":5.5,"bone_r":"chest","bone_l":"hip","spacing":12}';
  const allFiveGot = JSON.stringify((((allFiveRes.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust);
  check('BWS06_ALL_FIVE_TOGETHER_KEEP_VALUES_AND_CANONICAL_KEY_ORDER', allFiveRes.run.status === 0 && allFiveGot === allFiveWant, `exit ${allFiveRes.run.status}; bust=${allFiveGot}`);

  const threePointsInitial = makeBustConfig({});
  const threePointsInitialText = `${JSON.stringify(threePointsInitial, null, 2)}\n`;
  const threePointsHandExpected = splicedEdits(
    threePointsInitialText,
    PROPOSAL_CONFIG_SECTIONS.filter((k) => redraftedRaw[k] !== undefined && JSON.stringify(threePointsInitial[k]) !== JSON.stringify(redraftedRaw[k])).map((k) => ({ path: [k], value: redraftedRaw[k] })),
  ).text;
  const threePointsRes = runBustRedraft('three-points', threePointsInitial);
  check(
    'BWS07_THREE_POINTS_ONLY_IS_BYTE_IDENTICAL_TO_MAIN',
    threePointsRes.run.status === 0 && threePointsRes.text === threePointsHandExpected &&
      JSON.stringify((((threePointsRes.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust) === '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125]}',
    `exit ${threePointsRes.run.status}; bytes match hand-derived main expectation (${threePointsRes.text.length} B): ${threePointsRes.text === threePointsHandExpected}`,
  );

  const firstDraftInitial: ConfigObject = {
    key: 'bust-first-draft',
    assemble: { rig_scale: 1, plan: bustPlan },
    'x-kept': { note: 'untouched' },
  };
  const firstDraftInitialText = `${JSON.stringify(firstDraftInitial, null, 2)}\n`;
  const firstDraftHandExpected = splicedEdits(
    firstDraftInitialText,
    PROPOSAL_CONFIG_SECTIONS.filter((k) => redraftedRaw[k] !== undefined).map((k) => ({ path: [k], value: redraftedRaw[k] })),
  ).text;
  const firstDraftRes = runBustRedraft('first-draft', firstDraftInitial);
  check(
    'BWS08_FIRST_DRAFT_WITHOUT_CONTOUR_BUST_IS_BYTE_IDENTICAL_TO_MAIN',
    firstDraftRes.run.status === 0 && firstDraftRes.text === firstDraftHandExpected &&
      JSON.stringify((((firstDraftRes.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust) === '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125]}',
    `exit ${firstDraftRes.run.status}; bytes match hand-derived main expectation (${firstDraftRes.text.length} B): ${firstDraftRes.text === firstDraftHandExpected}`,
  );

  const noBustRes = runBustRedraft('no-bust', allFiveCfg, ['--no-bust', 'rigid breastplate']);
  const noBustContour = (((noBustRes.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject);
  check(
    'BWS09_NO_BUST_DROPS_CHEST_STRUCTURE_AND_SHAPE_FIELDS',
    noBustRes.run.status === 0 && !('bust' in noBustContour) &&
      !(noBustRes.parsed.bones as ConfigObject[]).some((b) => typeof b.name === 'string' && b.name.startsWith('boob_')) &&
      noBustRes.run.stdout.includes('bodice: contour bust omitted for the declared reason: rigid breastplate') &&
      !noBustRes.run.stdout.includes('shape field(s)'),
    `exit ${noBustRes.run.status}; bust present=${'bust' in noBustContour}; omitted note present=${noBustRes.run.stdout.includes('rigid breastplate')}`,
  );

  const changedCarrierCfg = makeBustConfig({});
  const oldBodiceMesh = structuredClone((changedCarrierCfg.meshes as ConfigObject).bodice) as ConfigObject;
  (oldBodiceMesh.contour as ConfigObject).bust = { ...oldLandmarks, alpha: 0.3, clearance: 5.5 };
  delete (changedCarrierCfg.meshes as ConfigObject).bodice;
  (changedCarrierCfg.meshes as ConfigObject).shirt = oldBodiceMesh;
  const changedCarrierRes = runBustRedraft('changed-carrier', changedCarrierCfg);
  const changedCarrierBust = JSON.stringify((((changedCarrierRes.parsed.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust);
  const changedCarrierNote = 'shirt: contour.bust shape field(s) alpha, clearance dropped — chest carrier is now bodice';
  check(
    'BWS10_CHANGED_CARRIER_DROPS_OLD_PART_SHAPE_FIELDS_WITH_PRINTED_NOTE',
    changedCarrierRes.run.status === 0 &&
      changedCarrierBust === '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125]}' &&
      !('shirt' in (changedCarrierRes.parsed.meshes as ConfigObject)) &&
      changedCarrierRes.run.stdout.includes(`note: ${changedCarrierNote}`) &&
      (changedCarrierRes.proposal.notes as string[]).includes(changedCarrierNote),
    `exit ${changedCarrierRes.run.status}; bodice bust=${changedCarrierBust}; note printed=${changedCarrierRes.run.stdout.includes(`note: ${changedCarrierNote}`)}`,
  );

  const plainBustOut = join(dir, 'bust-out-plain');
  const plainBustRun = cli(['propose', '--parts', bustPartsDir, '--source', bustPainting, '--out', plainBustOut, '--bust-landmarks', newLandmarksPath]);
  const plainBustProposal = read(join(plainBustOut, 'proposal.json'));
  const plainBustJson = JSON.stringify((((plainBustProposal.meshes as ConfigObject).bodice as ConfigObject).contour as ConfigObject).bust);
  check(
    'BWS11_PROPOSE_WITHOUT_WRITE_CONFIG_CARRIES_THREE_POINTS_ONLY',
    plainBustRun.status === 0 && plainBustJson === '{"apex_r":[76,124],"apex_l":[124,126],"cleavage":[100,125]}',
    `exit ${plainBustRun.status}; proposal bust=${plainBustJson}`,
  );

  check('CW_CLEAN', temporaryCount() === 0, 'no owned staging files left after positives/refusals');
  return failed;
}

if (import.meta.main) {
  const installed = process.argv.indexOf('--installed-bin');
  const installedBin = installed < 0 ? null : process.argv[installed + 1];
  if (installedBin === undefined || (installedBin !== null && !existsSync(installedBin))) throw new Error('--installed-bin must name the actual installed launcher');
  const keep = process.argv.indexOf('--keep');
  const dir = keep < 0 ? mkdtempSync(join(tmpdir(), 'parts-configwrite-')) : resolve(process.argv[keep + 1]);
  let failed = 0;
  try {
    failed = runConfigWriteChecks(dir, (name, ok, detail) => {
      console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
      if (!ok) failed++;
    }, installedBin);
  } catch (error) { failed++; console.error(error); }
  finally { if (keep < 0) rmSync(dir, { recursive: true, force: true }); }
  console.log(`CONFIGWRITE ${failed === 0 ? 'PASS' : 'FAIL'}: ${failed} failure(s)`);
  process.exitCode = failed === 0 ? 0 : 1;
}
