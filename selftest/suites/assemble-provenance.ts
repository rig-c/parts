import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AUTOMATIC_WRITERS as AW817, EXCLUDED_PIXEL, NOT_OVERRIDDEN_PIXEL, STAGE_MAP_FILE, type PartStageMap,
  type StageMap, compactValueBaseline, pixelProvenance, provenanceAddsUp, provenanceLines,
} from '../../src/provenance.ts';
import {
  assembleConfig, C, FULL_LAYERS, flatPainting, HEAD_BOX, HEAD_LAYERS, writeAssembleFixture,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import {
  assemble, type AssembleInput, checkGeometry, layerToRig, placeLayer, type PlacedPart,
} from '../../src/assemble.ts';
import { parseConfig, parseEarlyConfig } from '../../src/config.ts';
import { type Layer } from '../../src/layers.ts';
import { type PartRecord, serializeParts } from '../../src/parts.ts';
import { crop, newRaster } from '../../src/raster/index.ts';
import { readLayerTag } from '../../src/tags.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

export function runAssemblyProvenanceControls(
  dir: string,
  say: FixtureCaseReporter,
  base: ReturnType<AssembleSuiteDependencies['fixtureInput']>,
  result: ReturnType<typeof assemble>,
  got: string,
  dependencies: AssembleSuiteDependencies,
): void {
  const { filesUnder, refusals, withLayer } = dependencies;
  // #817 lifetime controls: keep exact raw equality without retaining a full
  // source grid or a narrow view backed by that grid.
  const sparse817 = newRaster(6, 5);
  sparse817.data.set([10, 20, 30, 255], (1 * 6 + 2) * 4);
  sparse817.data.set([40, 50, 60, 9], (3 * 6 + 4) * 4);
  sparse817.data.set([200, 100, 50, 8], (4 * 6) * 4);
  const dense817 = { ...sparse817, data: new Uint8ClampedArray(sparse817.data) };
  const compact817 = compactValueBaseline(sparse817);
  const opaqueEdge817 = { ...dense817, data: new Uint8ClampedArray(dense817.data) };
  opaqueEdge817.data[(4 * 6) * 4 + 3] = 9;
  const denseValue817 = pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, dense817);
  const compactValue817 = pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, compact817);
  sparse817.data.fill(0);
  const cutEdge817 = { ...compact817, image: crop(compact817.image, 0, 0, compact817.image.width - 1, compact817.image.height) };
  const emptyBaseline817 = compactValueBaseline(newRaster(6, 5));
  say('AS817_COMPACT_BASELINE_OWNS_ONLY_ITS_OPAQUE_BBOX_AND_PRESERVES_RGBA_EQUALITY',
    compact817.x === 2 && compact817.y === 1 && compact817.image.width === 3 && compact817.image.height === 3 &&
    compact817.image.data.byteLength === 36 && compact817.image.data.buffer.byteLength === 36 &&
    denseValue817.unchanged_layer_px === 2 && denseValue817.automatic_px === 1 &&
    JSON.stringify(denseValue817) === JSON.stringify(compactValue817) &&
    JSON.stringify(pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, compact817)) === JSON.stringify(denseValue817) &&
    pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, cutEdge817).unchanged_layer_px === 1 &&
    emptyBaseline817.image.data.byteLength === 0,
    `raw grid 120 B -> independent bbox ${compact817.image.data.byteLength} B; two unchanged pixels incl alpha 9 edge, alpha 8 -> 9 outside cannot match; clearing original changes nothing; planted dropped edge changes unchanged count to 1`,
    'a compact baseline stores exact copied RGBA only where it can equal final alpha above 8; buffer.byteLength catches a subarray retaining the whole grid, a source mutation catches aliasing, and a truncated-edge mutant catches lost equality');
  const dirty817 = newRaster(64, 64);
  for (let p = 0; p < 64 * 64; p++) dirty817.data.set([237, 91, 53, 0], p * 4);
  dirty817.data.set([10, 20, 30, 255], (20 * 64 + 20) * 4);
  dirty817.data.set([40, 50, 60, 9], (21 * 64 + 21) * 4);
  const zero817 = { ...dirty817, data: new Uint8ClampedArray(dirty817.data) };
  for (let p = 0; p < 64 * 64; p++) if (zero817.data[p * 4 + 3] === 0) zero817.data.fill(0, p * 4, p * 4 + 3);
  const mapping817 = checkGeometry({ sourceW: 128, sourceH: 128, resolution: 64, headBox: HEAD_BOX, rigScale: 0.75 });
  say('AS817_SOLE_SOURCE_NORMALIZATION_REUSE_PRESERVES_PREMULTIPLIED_FLOAT32_INPUT',
    (['full', 'head'] as const).every(run => Buffer.compare(Buffer.from(layerToRig(dirty817, mapping817, run).data), Buffer.from(layerToRig(zero817, mapping817, run).data)) === 0),
    'dirty RGB at alpha 0 vs zeroed RGB: exact mapped RGBA under 1.5x bicubic full and 0.75x bilinear head maps',
    'the old single-source composite discarded only zero-alpha RGB, which premultiplication makes exactly zero; reuse requires the same pixels object and offsets, never layer-wrapper identity or a prepared projection baseline');

  // #817 controls use the final images and the actual source-projection write mask.
  const counts817 = result.parts.parts.map(p => p.provenance);
  const final817 = result.parts.parts.find(p => p.name === 'bottomwear');
  const top817 = result.parts.parts.find(p => p.name === 'topwear');
  say('AS817_FINAL_VALUE_PARTITION_AND_NO_HAND_POSITIVE',
    result.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px)) &&
    counts817.every(v => v?.hand_px === 0) && final817?.provenance?.automatic.find(e => e.stage === 'seamOverride')?.px === 336 &&
    top817?.provenance?.automatic_px === 0 && top817.provenance.unchanged_layer_px === 600 &&
    provenanceLines(result.parts.parts).length === result.parts.parts.length + 1,
    JSON.stringify(result.parts.parts.map(p => ({ name: p.name, ...p.provenance }))),
    'bottomwear has 14*24=336 Z pixels changed to C; topwear has 600 C pixels equal to its raw mapped layer even where projection assigned identical C. Historical assignment-only accounting called 416 of these automatic; value equality wins now');
  const cut817 = { from: 'topwear', into: 'piece817', polygon: [[10, 20], [20, 20], [20, 50], [10, 50]] as Array<[number, number]>, overlap: 1, draw: 'front' as const };
  const cutResult817 = assemble({ ...base, cuts: [cut817], seamRule: 'near-white' });
  const piece817 = cutResult817.parts.parts.find(p => p.name === 'piece817');
  const kept817 = cutResult817.parts.parts.find(p => p.name === 'topwear');
  const v817 = piece817?.provenance;
  const mutant817 = v817 === undefined ? null : { ...v817, edits: [{ edit: 'cuts[0]', px: 1 }] };
  say('AS817_CUT_INDEX_RETAINED_BAND_AND_PLANTED_MISCOUNT',
    v817?.unchanged_layer_px === 300 && v817.hand_px === 0 && cutResult817.parts.cut_ownership?.[0].edit === 'cuts[0]' && cutResult817.parts.cut_ownership[0].moved_in_opaque_px === 300 && cutResult817.parts.cut_ownership[0].cleared_opaque_px === 224 &&
    kept817?.opaque_px === 376 && kept817.provenance?.hand_px === 0 &&
    cutResult817.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px)) && mutant817 !== null && !provenanceAddsUp(mutant817, 300),
    `piece ${JSON.stringify(v817)}, ownership ${JSON.stringify(cutResult817.parts.cut_ownership)}, base ${JSON.stringify(kept817?.provenance)}; +1 edit mutant adds up: ${mutant817 === null ? 'unavailable' : provenanceAddsUp(mutant817, 300)}`,
    'ownership counts 300 pixels moved by cuts[0], 76 retained-band pixels and 224 gross cleared before refill; all copied RGBA equals the raw layer, so the separate VALUE partition reports 300 unchanged; +1 hand-changed pixel still breaks the value subtotal');
  const under817 = newRaster(10, 30);
  for (let p = 0; p < 300; p++) under817.data.set([...C, 255], p * 4);
  const filled817 = assemble({ ...base, cuts: [{ ...cut817, under: 'under.png' }], under: [under817], seamRule: 'near-white' });
  const filledBase817 = filled817.parts.parts.find(p => p.name === 'topwear');
  const patched817 = assemble({ ...base, patches: [{ name: 'patch817', box: [0, 40, 8, 48], alpha: 'box', draw: 'front' }], seamRule: 'near-white' });
  const patch817 = patched817.parts.parts.find(p => p.name === 'patch817');
  const layer817 = base.full.layers.find(l => l.name === 'topwear') as Layer;
  const author817 = assemble({ ...base, full: withLayer({ ...base.full, layers: base.full.layers.filter(l => l.name !== 'topwear') }, { ...layer817, name: 'author:structure', tag: readLayerTag('author:structure') as NonNullable<ReturnType<typeof readLayerTag>> }),
    plan: base.plan.map(([name, run, tag]) => [name, run, name === 'topwear' ? 'author:structure' : tag]), seamRule: 'near-white' });
  const authored817 = author817.parts.parts.find(p => p.name === 'topwear');
  say('AS817_UNDER_PATCH_AUTHOR_AND_LATER_AUTOMATION',
    filledBase817?.provenance?.unchanged_layer_px === 600 && filledBase817.provenance.hand_px === 0 && filled817.parts.cut_ownership?.[0].under_filled_px === 224 && filled817.parts.cut_ownership[0].net_cleared_opaque_px === 0 && patch817?.provenance?.hand_px === 64 && patch817.provenance.edits[0].edit === 'patches[0]' &&
    authored817?.provenance?.hand_px === 600 && authored817.provenance.edits[0].edit === 'full:author:structure' && authored817.provenance.automatic_px === 0 &&
    [filled817, patched817, author817].every(r => r.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px))),
    `filled base ${JSON.stringify(filledBase817?.provenance)}; patch ${JSON.stringify(patch817?.provenance)}; author ${JSON.stringify(authored817?.provenance)}`,
    'the under fills 224 pixels, restoring raw-layer C: VALUE unchanged, OWNERSHIP refill 224, net clear 0. Patch 8*8 and author 20*30 have no See-through baseline; same-value projection cannot steal their IDs');
  const seamCut817 = assemble({ ...base, cuts: [{ ...cut817, from: 'bottomwear', polygon: [[48, 30], [55, 30], [55, 54], [48, 54]] }], seamRule: 'near-white' });
  const seamPiece817 = seamCut817.parts.parts.find(p => p.name === 'piece817');
  say('AS817_LATER_SEAM_WRITE_SUPERSEDES_REAL_CUT',
    seamPiece817?.provenance?.hand_px === 0 && seamPiece817.provenance.automatic.find(e => e.stage === 'seamOverride')?.px === 168,
    JSON.stringify(seamPiece817?.provenance),
    'the bottomwear half is 7*24=168 Z pixels copied by cuts[0], then all recoloured C by seamOverride: the last automatic stage owns them, not the earlier edit');
  const projectedFull817 = { ...base.full, layers: base.full.layers.map(l => {
    if (l.name !== 'topwear') return l;
    const pixels = { ...l.pixels, data: new Uint8ClampedArray(l.pixels.data) };
    for (let p = 0; p < pixels.width * pixels.height; p++) if (pixels.data[p * 4 + 3] > 0) pixels.data[p * 4] += 10;
    return { ...l, pixels };
  }) };
  const projectedCut817 = assemble({ ...base, full: projectedFull817, cuts: [cut817], seamRule: 'near-white' });
  const projectedPiece817 = projectedCut817.parts.parts.find(p => p.name === 'piece817');
  say('AS817_PROJECTED_SOURCE_TO_CUT_INHERITS_VALUE_LINEAGE_AND_REPORTS_MOVE',
    projectedPiece817?.provenance?.automatic.find(e => e.stage === 'sourceProjection')?.px === 208 && projectedPiece817.provenance.unchanged_layer_px === 92 && projectedPiece817.provenance.hand_px === 0 &&
    projectedCut817.parts.cut_ownership?.[0].moved_in_opaque_px === 300,
    `piece value ${JSON.stringify(projectedPiece817?.provenance)}; ownership ${JSON.stringify(projectedCut817.parts.cut_ownership)}`,
    'the original generated rectangle is shifted +10 red, within projection drift. Its half contains 8*26=208 genuinely recoloured core pixels and 92 unchanged edge pixels. Cutting copies their existing lineage; it moves 300 pixels on the independent ownership axis');

  // #1131: derive coordinate attribution through production assembly, then
  // reconcile an independent RLE histogram with every aggregate population.
  const mapped1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true });
  const mapAgrees1131 = (map: PartStageMap, record: PartRecord, edits: readonly string[]): boolean => {
    const counts = new Map<number, number>();
    for (const [id, length] of map.runs) {
      if (!Number.isInteger(length) || length <= 0) return false;
      counts.set(id, (counts.get(id) ?? 0) + length);
    }
    const value = record.provenance;
    const automatic = Object.values(AW817);
    return value !== undefined && map.x === record.x && map.y === record.y && map.w === record.w && map.h === record.h &&
      map.runs.reduce((n, r) => n + r[1], 0) === record.w * record.h &&
      (counts.get(EXCLUDED_PIXEL) ?? 0) === map.excluded_px && record.w * record.h - map.excluded_px === record.opaque_px &&
      (counts.get(0) ?? 0) === value.unchanged_layer_px &&
      [...counts].filter(([id]) => id > 0).reduce((n, [, px]) => n + px, 0) === value.hand_px &&
      [...counts].filter(([id]) => id < 0 && id !== EXCLUDED_PIXEL).reduce((n, [, px]) => n + px, 0) === value.automatic_px &&
      edits.every((edit, i) => (counts.get(i + 1) ?? 0) === (value.edits.find(e => e.edit === edit)?.px ?? 0)) &&
      Object.entries(AW817).every(([stage, id]) => (counts.get(id) ?? 0) === (value.automatic.find(e => e.stage === stage)?.px ?? 0)) &&
      [...counts.keys()].every(id => id === 0 || id === EXCLUDED_PIXEL || (id > 0 ? id <= edits.length : automatic.includes(id as typeof automatic[number])));
  };
  const hairMap1131 = mapped1131.stageMap!.parts.find(p => p.name === 'hair_back')!;
  const decode1131 = (map: PartStageMap): number[] => map.runs.flatMap(([id, length]) => Array<number>(length).fill(id));
  const at1131 = (map: PartStageMap, x: number, y: number): number => decode1131(map)[(y - map.y) * map.w + x - map.x];
  const wrongWriter1131 = structuredClone(hairMap1131);
  wrongWriter1131.runs = wrongWriter1131.runs.map(([id, n]) => [id === AW817.extend ? AW817.growRim : id, n]);
  const wrongDomain1131 = { ...hairMap1131, excluded_px: hairMap1131.excluded_px + 1 };
  say('AS1131_PRODUCTION_COORDINATES_RECONCILE_EVERY_POPULATION',
    mapped1131.stageMap!.parts.every(map => mapAgrees1131(map, mapped1131.parts.parts.find(p => p.name === map.name)!, mapped1131.stageMap!.edits)) &&
    at1131(hairMap1131, 38, 33) === AW817.extend && at1131(hairMap1131, 37, 33) === AW817.growRim &&
    at1131(hairMap1131, 38, 10) === 0 && at1131(hairMap1131, 37, 10) === EXCLUDED_PIXEL &&
    !mapAgrees1131(wrongWriter1131, mapped1131.parts.parts[0], mapped1131.stageMap!.edits) &&
    !mapAgrees1131(wrongDomain1131, mapped1131.parts.parts[0], mapped1131.stageMap!.edits) &&
    result.stageMap === undefined && assemble({ ...base, seamRule: 'near-white', stageMap: false }).stageMap === undefined &&
    serializeParts(mapped1131.parts) === got && mapped1131.images.every((p, i) => Buffer.compare(Buffer.from(p.image.data), Buffer.from(result.images[i].image.data)) === 0),
    'hair (38,33)=extend, (37,33)=growRim, (38,10)=unchanged, (37,10)=excluded. Wrong stage and excluded-count plants rejected',
    'production runs write the IDs; independent decoding and all histogram bins catch label swaps hidden by automatic totals, while the observer leaves records and artwork identical');
  const mappedPatch1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true,
    patches: [{ name: 'map_patch', box: [0, 40, 8, 48], alpha: 'box', draw: 'front' }] });
  const sequential1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true,
    full: withLayer({ ...base.full, layers: base.full.layers.filter(l => l.name !== 'bottomwear') }, {
      ...base.full.layers.find(l => l.name === 'bottomwear')!, name: 'author:surface',
      tag: readLayerTag('author:surface') as NonNullable<ReturnType<typeof readLayerTag>>,
    }), plan: base.plan.map(([name, run, tag]) => [name, run, name === 'bottomwear' ? 'author:surface' : tag]) });
  const sequentialMap1131 = sequential1131.stageMap!.parts.find(p => p.name === 'bottomwear')!;
  say('AS1131_HAND_EDITS_AND_LAST_VALUE_CHANGING_WRITER',
    mappedPatch1131.stageMap!.parts.every(map => mapAgrees1131(map, mappedPatch1131.parts.parts.find(p => p.name === map.name)!, mappedPatch1131.stageMap!.edits)) &&
    mappedPatch1131.stageMap!.parts.find(p => p.name === 'map_patch')!.runs.some(([id]) => id > 0) &&
    at1131(sequentialMap1131, 50, 32) === AW817.seamOverride && sequential1131.stageMap!.edits.includes('full:author:surface') &&
    mapAgrees1131(sequentialMap1131, sequential1131.parts.parts.find(p => p.name === 'bottomwear')!, sequential1131.stageMap!.edits),
    'patch pixels resolve through the positive edit dictionary. author:surface writes Z then seamOverride writes C at (50,32)',
    'the last RGBA-changing production stage supersedes authored input at the same coordinate; unchanged raw equality still wins over assignment-only writes');
  const regionOriginal1131: AssembleInput = { ...base, seamRule: 'near-white', stageMap: true,
    full: { ...base.full, layers: base.full.layers.map(layer => {
      const label = layer.name === 'topwear' ? 'author:upper' : layer.name === 'bottomwear' ? 'author:lower' : layer.name;
      return { ...layer, name: label, tag: readLayerTag(label) as NonNullable<ReturnType<typeof readLayerTag>> };
    }) }, plan: base.plan.map(([name, run, tag]) => [name, run, name === 'topwear' ? 'author:upper' : name === 'bottomwear' ? 'author:lower' : tag]) };
  const regionBefore1131 = assemble(regionOriginal1131);
  const regionAfter1131 = assemble({ ...regionOriginal1131,
    full: { ...regionOriginal1131.full, layers: [...regionOriginal1131.full.layers].reverse() },
    regionTake: { full: regionOriginal1131.full, head: regionOriginal1131.head, targets: ['bottomwear'] } });
  const restoredMap1131 = regionAfter1131.stageMap!.parts.find(p => p.name === 'topwear')!;
  const restoredRecord1131 = regionAfter1131.parts.parts.find(p => p.name === 'topwear')!;
  say('AS1131_REGION_TAKE_RESTORES_NEIGHBOUR_MAP_AND_EDIT_DICTIONARY',
    regionBefore1131.stageMap!.edits.join() !== regionAfter1131.stageMap!.edits.join() &&
    regionAfter1131.stageMap!.parts.every(map => mapAgrees1131(map, regionAfter1131.parts.parts.find(p => p.name === map.name)!, regionAfter1131.stageMap!.edits)) &&
    regionAfter1131.stageMap!.edits[at1131(restoredMap1131, 10, 20) - 1] === 'full:author:upper' &&
    !mapAgrees1131(regionBefore1131.stageMap!.parts.find(p => p.name === 'topwear')!, restoredRecord1131, regionAfter1131.stageMap!.edits),
    'reversed source enumeration changes positive IDs. Restored non-target map resolves author:upper by name. Unremapped plant fails',
    'region-take restores neighbour artwork and records from its counterfactual, so the observer restores that same map and translates the counterfactual edit namespace');
  const priorSeam1131 = (map: PartStageMap): number[] => decode1131({ ...map, runs: map.pre_seam_writer_runs });
  const seamMap1131 = mapped1131.stageMap!.parts.find(p => p.name === 'bottomwear')!;
  const sequentialPrior1131 = priorSeam1131(sequentialMap1131);
  const priorAgrees1131 = (map: PartStageMap): boolean => {
    const last = decode1131(map), prior = priorSeam1131(map);
    return last.length === prior.length && prior.every((id, i) => last[i] === EXCLUDED_PIXEL ? id === EXCLUDED_PIXEL
      : id === NOT_OVERRIDDEN_PIXEL || last[i] === AW817.seamOverride);
  };
  const badPrior1131 = structuredClone(hairMap1131);
  badPrior1131.pre_seam_writer_runs = [[AW817.paintingEdge, badPrior1131.w * badPrior1131.h]];
  say('AS1131_PRE_SEAM_WRITER_IS_SPARSE_AND_DISTINCT_FROM_ALPHA_HISTORY',
    mapped1131.stageMap!.parts.every(priorAgrees1131) && sequential1131.stageMap!.parts.every(priorAgrees1131) &&
    priorSeam1131(seamMap1131).every(id => id === 0) &&
    sequentialPrior1131.every(id => sequential1131.stageMap!.edits[id - 1] === 'full:author:surface') &&
    !priorAgrees1131(badPrior1131) && priorSeam1131(hairMap1131).includes(NOT_OVERRIDDEN_PIXEL),
    'final seam pixels retain the previous buffer ID, including an authored ID, and other pixels carry a dedicated code',
    'the production seam callback records its prior ID in sparse overrides, while a planted prior writer outside a final seam classification is rejected');
  // The eight-neighbour ring rule reaches a diagonal purple sample,
  // while four-connected piece preservation refuses its new FRONT island.
  // BEHIND's soft blue is made opaque, then the final seam writes purple.
  const edgePainting1131 = newRaster(64, 64), edgeBehind1131 = newRaster(64, 64), edgeFront1131 = newRaster(64, 64);
  for (let q = 0; q < 64 * 64; q++) edgePainting1131.data.set([255, 255, 255, 255], q * 4);
  for (let y = 4; y < 60; y++) for (let x = 4; x < 60; x++) {
    const q = (y * 64 + x) * 4;
    edgeBehind1131.data.set([0, 0, 200, 200], q);
    edgePainting1131.data.set(x < 32 ? [0, 0, 200, 255] : [200, 0, 0, 255], q);
    if (x >= 32) edgeFront1131.data.set([200, 0, 0, 255], q);
  }
  edgePainting1131.data.set([100, 0, 100, 255], (31 * 64 + 31) * 4);
  edgePainting1131.data.set([100, 0, 100, 255], (32 * 64 + 30) * 4);
  // Neither witness has a raw owner at the >=128 floor. This plants the
  // clean legacy fallback whose surviving edge write the seam replaces.
  // An owned BEHIND now receives its own P directly (#1038).
  edgeBehind1131.data[(31 * 64 + 31) * 4 + 3] = 127;
  edgeBehind1131.data[(32 * 64 + 30) * 4 + 3] = 127;
  const edgeLayers1131: Layer[] = [
    { ...base.full.layers.find(p => p.name === 'topwear')!, pixels: edgeBehind1131, left: 0, top: 0, right: 64, bottom: 64, opaquePx: 56 * 56 },
    { ...base.full.layers.find(p => p.name === 'bottomwear')!, pixels: edgeFront1131, left: 0, top: 0, right: 64, bottom: 64, opaquePx: 28 * 56 },
  ];
  const edgeOverlap1131 = assemble({ ...base, source: edgePainting1131, full: { ...base.full, layers: edgeLayers1131 },
    head: { ...base.head, layers: [] }, resolution: 64, headBox: [0, 0, 64, 64], rigScale: 1,
    plan: [['behind', 'full', 'topwear'], ['front', 'full', 'bottomwear']], extend: [],
    seamRule: 'near-white', projectRule: 'visible', stageMap: true });
  const edgeMap1131 = edgeOverlap1131.stageMap!.parts.find(p => p.name === 'behind')!;
  const edgeAt1131 = (32 - edgeMap1131.y) * edgeMap1131.w + 30 - edgeMap1131.x;
  say('AS1131_GENERATED_PAINTING_EDGE_THEN_SEAM_NAMES_BOTH_PRODUCTION_WRITERS',
    decode1131(edgeMap1131)[edgeAt1131] === AW817.seamOverride && priorSeam1131(edgeMap1131)[edgeAt1131] === AW817.paintingEdge &&
    mapAgrees1131(edgeMap1131, edgeOverlap1131.parts.parts.find(p => p.name === 'behind')!, edgeOverlap1131.stageMap!.edits),
    `generated purple at (30,32): last ${decode1131(edgeMap1131)[edgeAt1131]}, prior ${priorSeam1131(edgeMap1131)[edgeAt1131]}`,
    'the production edge pass raises a soft BEHIND sample while piece preservation refuses a disconnected FRONT island, then the RGB-only seam corrects the surviving blue to the purple painting');
  const cfg1131 = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as Record<string, unknown>;
  const assembly1131 = cfg1131.assemble as Record<string, unknown>;
  assembly1131.stage_map = true;
  const valid1131 = [refusals(() => parseConfig(cfg1131)), refusals(() => parseEarlyConfig(cfg1131, 'assemble')), refusals(() => parseEarlyConfig(cfg1131, 'layers'))];
  assembly1131.stage_map = 'true';
  const invalid1131 = [refusals(() => parseConfig(cfg1131)), refusals(() => parseEarlyConfig(cfg1131, 'assemble')), refusals(() => parseEarlyConfig(cfg1131, 'layers'))];
  say('AS1131_CONFIG_BOOLEAN_AT_EVERY_LOADER_DOOR', valid1131.every(e => e === null) &&
    invalid1131.every(e => e?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === 'config.assemble.stage_map')),
    'true accepted by full/assemble/layers. String true refused at config.assemble.stage_map',
    'the production full and early config readers must accept the declared observer and refuse a mistyped switch by name');
  const stageDir1131 = join(dir, 'map-stage');
  const stageOut1131 = { partsJson: join(stageDir1131, 'parts.json'), partsDir: join(stageDir1131, 'parts'), recomposite: join(stageDir1131, 'recomposite.png'), errorMap: join(stageDir1131, 'error.png') };
  const stageInput1131 = { source: join(dir, 'painting.png'), full: join(dir, 'full'), head: join(dir, 'head'), config: join(dir, 'config.json') };
  const snapshot1131 = (): string => JSON.stringify(filesUnder(stageDir1131).filter(p => p !== STAGE_MAP_FILE).map(p => [p, readFileSync(join(stageDir1131, p)).toString('base64')]));
  const beforeFiles1131 = assembleStage(stageInput1131, stageOut1131, () => {});
  const offFiles1131 = snapshot1131();
  assembly1131.stage_map = true;
  writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
  const onStage1131 = assembleStage(stageInput1131, stageOut1131, () => {});
  const sidecar1131 = readFileSync(join(stageDir1131, STAGE_MAP_FILE), 'utf8');
  const emitted1131 = JSON.parse(sidecar1131) as StageMap;
  const onFiles1131 = snapshot1131();
  assembleStage(stageInput1131, stageOut1131, () => {});
  const deterministic1131 = sidecar1131 === readFileSync(join(stageDir1131, STAGE_MAP_FILE), 'utf8');
  assembly1131.stage_map = false;
  writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
  assembleStage(stageInput1131, stageOut1131, () => {});
  say('AS1131_SIDECAR_EMISSION_NEUTRALITY_DETERMINISM_AND_STALE_REMOVAL',
    beforeFiles1131.stageMap === undefined && emitted1131.schema === 'rig-parts-stage-map/1' &&
    JSON.stringify(emitted1131) === JSON.stringify(onStage1131.stageMap) &&
    offFiles1131 === onFiles1131 && offFiles1131 === snapshot1131() && deterministic1131 && !existsSync(join(stageDir1131, STAGE_MAP_FILE)),
    'complete generated output tree unchanged off/on/off. Deterministic sidecar only when enabled. Reuse removes stale sidecar',
    'the production stage loads config, emits the compressed map beside parts.json only after green, and clears the observer artifact when the next build disables it');
  assembly1131.stage_map = true;
  assembly1131.alternates = [{ name: 'map_alt', source: 'painting.png', full: 'full', head: 'head', parts: ['topwear'] }];
  writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
  const alternate1131 = assembleStage(stageInput1131, stageOut1131, () => {});
  const alternateMap1131 = alternate1131.stageMap?.alternates?.[0];
  const alternateRecords1131 = alternate1131.parts.alternates?.[0];
  say('AS1131_ALTERNATE_MAPS_COVER_ONLY_EMITTED_RECORDS',
    alternateMap1131?.name === 'map_alt' && alternateRecords1131 !== undefined && alternateMap1131.map.parts.length === alternateRecords1131.records.length &&
    alternateMap1131.map.parts.every(map => mapAgrees1131(map, alternateRecords1131.records.find(p => p.name === map.name)!, alternateMap1131.map.edits)) &&
    alternateMap1131.map.parts.length === 1 && alternateMap1131.map.parts[0].name === 'topwear',
    'one alternate topwear record with one reconciled map. Non-emitted parts omitted',
    'alternate assembly uses its own writer dictionary and crops, while the sidecar retains only records the production stage emits');
  delete assembly1131.alternates;
  delete assembly1131.stage_map;
  writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));

  runGhostProvenanceCases(say, dependencies);
}

function runGhostProvenanceCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { fixtureInput, temp }: Pick<AssembleSuiteDependencies, 'fixtureInput' | 'temp'>,
): void {
  const dir = temp('ghost-value-provenance');
  try {
    const runs = FULL_LAYERS.map(l => l.name === 'footwear' ? { ...l, rects: [...l.rects, { x0: 31, y0: 55, x1: 32, y1: 56, colour: C }] } : l);
    const cfg = assembleConfig(); (cfg.assemble as Record<string, unknown>).rig_scale = 1;
    writeAssembleFixture(dir, cfg, flatPainting(), { full: runs, head: HEAD_LAYERS });
    const input = fixtureInput(dir), r = assemble({ ...input, seamRule: 'near-white' });
    const frame = checkGeometry({ sourceW: input.source.width, sourceH: input.source.height, ...input });
    const original = layerToRig(placeLayer(input.full.layers.find(l => l.name === 'footwear') as Layer, input.resolution), frame, 'full');
    const shoes = r.images.find(p => p.record.name === 'shoes') as PlacedPart;
    let changed = 0;
    for (let y = 0; y < shoes.image.height; y++) for (let x = 0; x < shoes.image.width; x++) {
      const p = (y * shoes.image.width + x) * 4, q = ((y + shoes.record.y) * original.width + x + shoes.record.x) * 4;
      if (shoes.image.data[p + 3] > 8 && [0, 1, 2, 3].some(c => shoes.image.data[p + c] !== original.data[q + c])) changed++;
    }
    say('AS817_REAL_GHOST_CLEANUP_RETAINED_RESAMPLE_VALUES',
      changed > 0 && shoes.record.provenance?.automatic.find(e => e.stage === 'ghostCleanup')?.px === changed && provenanceAddsUp(shoes.record.provenance, shoes.record.opaque_px),
      `independent raw-to-final changed sample census ${changed}; ${JSON.stringify(shoes.record.provenance)}`,
      'a one-pixel ghost beside the existing footwear rectangle is removed before a 2x cubic map; its filter footprint changes retained alpha values at the real edge. Count raw-normalized versus final RGBA independently, without fabricated writer IDs');
    const plain = fixtureInput(dir);
    const wrapper = { ...plain, full: { ...plain.full, layers: plain.full.layers.map(l => ({ ...l })) }, head: { ...plain.head, layers: plain.head.layers.map(l => ({ ...l })) } };
    const copied = assemble({ ...wrapper, seamRule: 'near-white' });
    say('AS817_LAYER_WRAPPER_IDENTITY_DOES_NOT_RELABEL_VALUES',
      JSON.stringify(copied.parts.parts.map(p => p.provenance)) === JSON.stringify(r.parts.parts.map(p => p.provenance)),
      `${r.parts.parts.length} provenance records identical after recreating layer/set wrappers`,
      'wrapper identities do not establish an RGB operation; normalization compares actual raw/prepared sample values');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
