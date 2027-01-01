/** Explicit opt-in commands for provider maps on already assembled parts (#897).
 * No existing assembly/build path calls these stages. All inputs validate before
 * the first output is emitted. A signed application publishes to an absent directory.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { refuseStaleAssembly } from './assembly-reading.ts';
import { PartsError, type Problem } from './errors.ts';
import { loadConfigAndAnimations, parseConfig } from './config.ts';
import { relocateConfigReferences } from './configrelocation.ts';
import { readSourceDepth } from './depthsheets.ts';
import { readEditorReceipts } from './editreceipt.ts';
import { depthMapFail as fail, readNumericMap } from './depthmaps.ts';
import { depthImageReference, partImageReference, readParts } from './parts.ts';
import { partsSha256 as hash } from './partsfiles.ts';
import { readPartSet } from './propose.ts';
import { decodePngBytes } from './raster/png.ts';
import { verifyReplacementRecord } from './replaceparts.ts';
import { captureReplacementTree, createDepthReplacementRecord, digestReplacementInventory, readBoundReplacementFile, replacementRecordPath } from './replacementrecord.ts';
import { applyDepthGroups, requireCompatibleSheets } from './depthworkflow-apply-config.ts';
import { applyDeclaredPartDepth, createDepthPartApplyState, finishPartDepth } from './depthworkflow-apply-parts.ts';
import { emptyOutput, readDepthJson as readJson, readPreparedBytes, text } from './depthworkflow-io.ts';
import { collectDepthFiles, writeLegacyDepth } from './depthworkflow-legacy.ts';
import { bindDepthMap as writeDepthBinding } from './depthworkflow-map-binding.ts';
import type { PlacementSample } from './depthworkflow-placement.ts';
import { placeDepthParts } from './depthworkflow-place-stage.ts';
import { prepareDepthImage, type Prepared, type PreparedPart } from './depthworkflow-prepare.ts';
import { type DepthRecipe, groupSelection, type Obj, object, parseDepthRecipe, type Placement, readDepthRecipe } from './depthworkflow-recipe.ts';
import { recordedDepthSource, writeDepthBundle } from './depthworkflow-recorded.ts';

export { type DepthRecipe, parseDepthRecipe };

function preparedParts(partsDir: string, recipe: DepthRecipe): { manifest: Prepared; images: Map<string, Uint8Array> } {
  const set = readPartSet(partsDir), images = new Map<string, Uint8Array>(), parts: PreparedPart[] = [];
  for (const name of [...Object.keys(recipe.parts), ...recipe.clear]) if (!set.recs.some(p => p.name === name)) fail('DEPTH_PART_RESOLVES', name, 'names no assembled part; use exact parts.json names');
  for (const part of set.recs.filter(p => Object.hasOwn(recipe.parts, p.name))) {
    const { bytes, ...geometry } = prepareDepthImage(set.images.get(part.name)!, recipe.prepare, part.name);
    const file = `${part.name}.png`;
    images.set(file, bytes);
    parts.push({ part: part.name, crop: [part.x, part.y, part.w, part.h], sourceSha256: hash(readFileSync(join(partsDir, partImageReference(part).path))), input: file, inputSha256: hash(bytes), ...geometry });
  }
  return { manifest: { spec: 'rig-parts-depth-inputs/1', partsSha256: hash(readFileSync(join(partsDir, 'parts.json'))), recipeSha256: hash(text(recipe)), background: 128, alpha: 128, parts }, images };
}
export function prepareDepth(input: { parts: string; config: string; out: string }): Prepared {
  const recipe = parseDepthRecipe(readJson(input.config));
  emptyOutput(input.out, [input.parts, input.config]);
  const { manifest, images } = preparedParts(input.parts, recipe);
  mkdirSync(input.out, { recursive: true });
  for (const [file, bytes] of images) writeFileSync(join(input.out, file), bytes);
  writeFileSync(join(input.out, 'manifest.json'), text(manifest));
  return manifest;
}

export type DepthPlacementTurnCheck = { status: 'built' } | {
  status: 'refused';
  stage: 'prepare' | 'apply' | 'rig';
  problems: readonly Problem[];
  winding: readonly {
    rule: string; animation: string; part: string; attachment: string; key: number;
    endKey?: number; reversedTriangles: number; triangles: number; frame?: string;
  }[];
};
export interface DepthPlacementReport {
  spec: 'rig-parts-depth-place-report/1';
  near: Placement['near'];
  scale: number;
  anchor: string;
  pivot: number;
  parts: Array<PlacementSample & { rigMedian: number; impliedRelief: number | null }>;
  turnCheck?: DepthPlacementTurnCheck;
}
type DepthPlacementInput = { parts: string; config: string; rigConfig: string; out: string };

/** Validate once, then write paths relative to each chosen destination. */
export function stageDepthPlacement(input: DepthPlacementInput): {
  report: DepthPlacementReport;
  write(out: string, turnCheck?: DepthPlacementTurnCheck): { recipe: string; config: string };
} {
  const recipeDir = dirname(resolve(input.config)), configDir = dirname(resolve(input.rigConfig));
  const { recipe, place } = readDepthRecipe(readJson(input.config));
  if (place === undefined) return fail('DEPTH_RECIPE', 'place', 'is absent; declare the painting map, near, scale and anchor');
  const mapFile = resolve(recipeDir, place.map);
  const maps = Object.values(recipe.parts).flatMap(p => { const file = resolve(recipeDir, p.map); return [file, file + '.binding.json']; });
  const sources = [resolve(input.parts), resolve(input.config), resolve(input.rigConfig), mapFile, ...maps];
  emptyOutput(input.out, sources);
  const set = readPartSet(input.parts), names = new Set(set.recs.map(p => p.name));
  const missing = [...Object.keys(recipe.parts), ...recipe.clear].filter(name => !names.has(name));
  if (missing.length) throw new PartsError(missing.map(name => ({ code: 'DEPTH_PART_RESOLVES', object: name, detail: 'names no assembled part; use exact parts.json names' })));
  const map = readNumericMap(readJson(mapFile), 'place.map');
  if (map.channels !== 1) return fail('DEPTH_MAP_FORMAT', 'place.map', 'requires a single scalar depth channel');
  if (map.width !== set.W || map.height !== set.H) {
    return fail('DEPTH_MAP_SIZE', 'place.map', `is ${map.width}x${map.height}; painting frame (parts.json rig_size) requires ${set.W}x${set.H}`);
  }
  const raw = object(readJson(input.rigConfig), 'rig config');
  const { scale, pivot, parts } = placeDepthParts(set, names, map, raw, parseConfig(raw), recipe, place);
  parseConfig(raw);
  const report: DepthPlacementReport = { spec: 'rig-parts-depth-place-report/1', near: place.near, scale, anchor: place.anchor, pivot, parts };
  return { report, write(out, turnCheck) {
    const dir = resolve(out);
    emptyOutput(dir, sources);
    const relocated = structuredClone(raw), placedRecipe = structuredClone(recipe);
    relocateConfigReferences(relocated, configDir, dir, 'relative');
    const mapAt = (path: string): string => isAbsolute(path) ? path : relative(dir, resolve(recipeDir, path));
    for (const p of Object.values(placedRecipe.parts)) p.map = mapAt(p.map);
    placedRecipe.place!.map = mapAt(place.map);
    const paths = { recipe: join(dir, 'recipe.json'), config: join(dir, 'config.json') };
    const reportJson = text(turnCheck === undefined ? report : { ...report, turnCheck });
    mkdirSync(dir, { recursive: true });
    writeFileSync(paths.recipe, text(placedRecipe), { flag: 'wx' });
    writeFileSync(paths.config, text(relocated), { flag: 'wx' });
    writeFileSync(join(dir, 'depth-place-report.json'), reportJson, { flag: 'wx' });
    return paths;
  } };
}

export function bindDepthMap(input: { map: string; input: string; part: string }): Obj {
  return writeDepthBinding(input);
}

// Keep replacement and parts readers at the entry so helpers cannot reach assembly.
const replacementIO = {
  captureReplacementTree, createDepthReplacementRecord, digestReplacementInventory, readBoundReplacementFile,
  readParts, replacementRecordPath, verifyReplacementRecord,
};

/** `depth-apply --groups` (#1449): the recipe's groups the run applies, in the recipe's declaration order.
 * Every problem in the list is collected and refused at once; absent, every group applies. */
interface ApplyDepthInput {
  parts: string;
  manifest: string;
  config: string;
  rigConfig: string;
  out: string;
  groups?: readonly string[];
  sourceSha256?: string;
}

export function applyDepth(input: ApplyDepthInput, log: (line: string) => void = console.warn): Obj {
  const recipe = parseDepthRecipe(readJson(input.config)), selection = groupSelection(recipe, input.groups), applied = (group: string): boolean => selection === undefined || selection.includes(group);
  const inputPaths = [input.config, input.manifest, input.rigConfig, ...Object.values(recipe.parts).flatMap(p => { const map = resolve(dirname(input.config), p.map); return [map, map + '.binding.json']; })];
  const recorded = input.sourceSha256 === undefined ? undefined : recordedDepthSource(input, input.sourceSha256, [
    ...inputPaths, ...Object.keys(recipe.parts).map(name => join(dirname(input.manifest), `${name}.png`)),
  ], replacementIO);
  const source = recorded?.root ?? input.parts;
  const expected = preparedParts(source, recipe);
  if (recorded !== undefined && (expected.manifest.partsSha256 !== recorded.inventory.get('parts.json')?.sha256 ||
    expected.manifest.parts.some(p => p.sourceSha256 !== recorded.inventory.get(`parts/${p.part}.png`)?.sha256))) {
    fail('REPLACE_PART_INPUT', '--parts', 'manifest or art changed after capture of the source inventory');
  }
  const supplied = readJson(input.manifest);
  if (text(supplied) !== text(expected.manifest)) fail('DEPTH_INPUT_BINDING', input.manifest, 'does not match the recipe, parts.json, art hashes, crop or padding; run depth-prepare again for these exact inputs');
  for (const p of expected.manifest.parts) {
    const file = join(dirname(input.manifest), p.input);
    if (hash(readPreparedBytes(file, p.part)) !== p.inputSha256) fail('DEPTH_INPUT_BINDING', p.part, 'prepared inference PNG is missing or changed; restore its exact bytes or prepare again');
  }
  if (recorded === undefined) emptyOutput(input.out, [source, ...inputPaths]);
  const rawParts = recorded?.manifest ?? object(readJson(join(source, 'parts.json')), 'parts.json');
  const file = recorded?.file ?? readParts(join(source, 'parts.json'));
  for (const p of file.parts) if (Object.hasOwn(recipe.parts, p.name) && applied(recipe.parts[p.name].group) && p.provenance?.depth?.kind === 'authored-unit') fail('DEPTH_AUTHORED_UNIT_CONFLICT', `part "${p.name}"`, 'has provenance.depth.kind "authored-unit"; a transported scalar reference cannot coexist with authored unit depth — retain the unit declaration or supply an explicitly reassembled scalar-compatible input; no automatic transition is made');
  const { config } = loadConfigAndAnimations(input.rigConfig);
  const receiptProblems = readEditorReceipts(config.assemble.editor_receipts, input.rigConfig).problems;
  if (receiptProblems.length) throw new PartsError(receiptProblems);
  refuseStaleAssembly(input.rigConfig, file, config);
  const raw = object(readJson(input.rigConfig), 'rig config'), turn = applyDepthGroups(raw, recipe, selection, applied);
  // Keep relative paths portable when relocating the output directory with its inputs.
  const configDir = recorded?.out ?? input.out;
  relocateConfigReferences(raw, dirname(input.rigConfig), configDir, 'relative');
  const relocatedConfig = parseConfig(raw), outConfig = join(configDir, 'config.json');
  const relocatedReceiptProblems = readEditorReceipts(relocatedConfig.assemble.editor_receipts, outConfig).problems;
  if (relocatedReceiptProblems.length) throw new PartsError(relocatedReceiptProblems);
  refuseStaleAssembly(outConfig, file, relocatedConfig);

  const retained = recorded === undefined ? collectDepthFiles(source) : undefined;
  const recs = rawParts.parts as Obj[];
  const state = createDepthPartApplyState(file.parts, expected.manifest.parts, recs, retained !== undefined);
  // Keep PNG readFileSync calls directly in this entry so parts-file-reference stack attribution cannot inline them away.
  for (const p of file.parts) {
    const name = p.name;
    const artPath = partImageReference(p).path;
    const bytes = recorded === undefined ? readFileSync(join(source, artPath)) : readBoundReplacementFile(source, recorded.inventory, artPath);
    const art = decodePngBytes(bytes, name), rec = state.records.get(name)!;
    if (state.legacy) state.writes.set(`${name}.png`, bytes);
    const declaration = Object.hasOwn(recipe.parts, name) ? recipe.parts[name] : undefined;
    const removeDepth = (group: string | null): void => {
      if (p.depth !== undefined) {
        const path = depthImageReference(p.depth).path;
        if (retained !== undefined) retained.delete(path);
        else state.removed.add(path);
      }
      if (!state.legacy && (p.depth !== undefined || group !== null)) state.partGroups.set(name, group);
    };
    // A left-out group's part gets no new sheet, and any sheet it carried is dropped, never retained stale.
    if (declaration !== undefined && !applied(declaration.group)) { removeDepth(null); delete rec.depth; continue; }
    if (declaration === undefined) {
      if (recipe.clear.includes(name)) { removeDepth(null); delete rec.depth; }
      else if (p.depth !== undefined) {
        const depthPath = join(source, depthImageReference(p.depth).path);
        readSourceDepth(depthPath, art, null);
        const depthBytes = recorded === undefined ? readFileSync(depthPath) : undefined;
        if (depthBytes !== undefined) {
          state.writes.set(p.depth.image, depthBytes);
          state.survivingDepths.add(depthImageReference(p.depth).path);
        }
      }
      continue;
    }
    applyDeclaredPartDepth(state, p, art, rec, input.config, recipe, declaration, turn, removeDepth);
  }
  const { rows, writes, removed, partGroups, warnings } = finishPartDepth(state, retained);
  requireCompatibleSheets(turn, recipe, applied, recs);
  const report = { spec: 'rig-parts-depth-report/1', partsSha256: expected.manifest.partsSha256, recipeSha256: expected.manifest.recipeSha256, manifestSha256: hash(readFileSync(input.manifest)), rigConfigSha256: hash(readFileSync(input.rigConfig)), alpha: 128, normalization: 'median, linear p5..p95', extension: 'nearest alpha>=128, row-major ties', cleared: recipe.clear,
    ...(selection === undefined ? {} : { selection: { groups: selection, leftOut: file.parts.filter(p => Object.hasOwn(recipe.parts, p.name) && !applied(recipe.parts[p.name].group)).map(p => p.name) } }), parts: rows };
  if (recorded !== undefined) {
    const groups = new Map(Object.entries(recipe.groups).filter(([name]) => applied(name)));
    writeDepthBundle(recorded, rawParts, raw, report, writes, removed, groups, partGroups, replacementIO);
  } else {
    writeLegacyDepth(input.out, retained!, writes, rawParts, raw, report);
  }
  for (const warning of warnings) log(warning);
  return report;
}
