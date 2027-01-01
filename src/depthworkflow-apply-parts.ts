import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { depthReading, type PartDepthReference } from './depthsheets.ts';
import { depthMapFail as fail, mapToSheet, readNumericMap } from './depthmaps.ts';
import { foldName, PartsError } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { partsSha256 as hash } from './partsfiles.ts';
import { decodePngBytes, encodePngBytes } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import { readDepthJson } from './depthworkflow-io.ts';
import { mapBinding } from './depthworkflow-map-binding.ts';
import { sampleRegisteredMap } from './depthworkflow-map-registration.ts';
import type { PreparedPart } from './depthworkflow-prepare.ts';
import { object, type DepthRecipe, type Obj } from './depthworkflow-recipe.ts';

/** The next binary64 value above a finite, nonnegative depth bound. */
function aboveDepthBound(bound: number): number {
  if (bound === 0) return Number.MIN_VALUE;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, bound);
  bits.setBigUint64(0, bits.getBigUint64(0) + 1n);
  return bits.getFloat64(0);
}

interface DepthPartReaders {
  art(part: PartRecord): Uint8Array;
  retainedDepth(depth: PartDepthReference, art: Raster): Uint8Array | undefined;
  depthPath(depth: PartDepthReference): string;
}

function refuseSheetCollisions(sheets: ReadonlyMap<string, string>, retainedPaths: Iterable<string>): void {
  for (const path of retainedPaths) {
    // A generated file can alias a retained file or an ancestor directory of one.
    const key = foldName(path.split('/').slice(0, 2).join('/'));
    const part = sheets.get(key);
    if (part !== undefined) fail('DEPTH_GROUP_BINDING', part, `generated sheet "${part}_depth.png" collides with retained path "${path}"; use noncolliding part and file names`);
  }
}

export function applyPartDepth(
  fileParts: readonly PartRecord[], config: string, recipe: DepthRecipe, selected: (group: string) => boolean,
  turn: Obj, preparedParts: readonly PreparedPart[], recs: Obj[], retained: Map<string, Uint8Array> | undefined,
  readers: DepthPartReaders,
) {
  const warnings: string[] = [], rows: Obj[] = [], writes = new Map<string, Uint8Array>();
  const removed = new Set<string>(), partGroups = new Map<string, string | null>();
  const sheets = new Map<string, string>(), survivingDepths = new Set<string>();
  const groupMaxZ = new Map<string, number>();
  const clipped: { name: string; group: string; fraction: number; clipsHigh: boolean; median: number; minMedian?: number }[] = [];

  const legacy = retained !== undefined;
  const artwork = legacy ? new Set(fileParts.map(p => foldName(`${p.name}.png`))) : undefined;
  const records = new Map(recs.map(rec => [rec.name, rec]));
  const preparedByPart = new Map(preparedParts.map(row => [row.part, row]));

  for (const p of fileParts) {
    const name = p.name, bytes = readers.art(p);
    const art = decodePngBytes(bytes, name), rec = records.get(name)!;
    if (legacy) writes.set(`${name}.png`, bytes);
    const declaration = Object.hasOwn(recipe.parts, name) ? recipe.parts[name] : undefined;
    const removeDepth = (group: string | null): void => {
      if (p.depth !== undefined) {
        const path = readers.depthPath(p.depth);
        if (retained !== undefined) retained.delete(path);
        else removed.add(path);
      }
      if (!legacy && (p.depth !== undefined || group !== null)) partGroups.set(name, group);
    };
    // A left-out group's part gets no new sheet, and any sheet it carried is dropped, never retained stale.
    if (declaration !== undefined && !selected(declaration.group)) { removeDepth(null); delete rec.depth; continue; }
    if (declaration === undefined) {
      if (recipe.clear.includes(name)) { removeDepth(null); delete rec.depth; }
      else if (p.depth !== undefined) {
        const bytes = readers.retainedDepth(p.depth, art);
        if (bytes !== undefined) {
          writes.set(p.depth.image, bytes);
          survivingDepths.add(readers.depthPath(p.depth));
        }
      }
      continue;
    }
    const g = recipe.groups[declaration.group], target = declaration.group === 'head' ? turn : object(turn.body, 'config.turn.body');
    if (!Object.hasOwn(object(target.roles, `config.turn.${declaration.group}.roles`), name)) fail('DEPTH_GROUP_BINDING', name, `declared group ${declaration.group} does not name this part in its roles; register it explicitly`);

    const prepared = preparedByPart.get(name)!;
    const mapPath = resolve(dirname(config), declaration.map);
    const numeric = readNumericMap(readDepthJson(mapPath), name), mapBytes = readFileSync(mapPath);
    const warning = mapBinding(mapPath, mapBytes, prepared);
    if (warning !== undefined) warnings.push(warning);
    const { values, normal } = sampleRegisteredMap(numeric, prepared, declaration, art, name);
    const { sheet, reading, maxZ, minOffset, clipsLow } = mapToSheet(values, art, declaration.median, declaration.relief, g.near, g.zScale, name);
    groupMaxZ.set(declaration.group, Math.max(groupMaxZ.get(declaration.group) ?? -Infinity, maxZ));
    if (reading.clipFraction > 0) {
      clipped.push({ name, group: declaration.group, fraction: reading.clipFraction, clipsHigh: maxZ >= g.zScale, median: declaration.median,
        ...(clipsLow ? { minMedian: aboveDepthBound(-minOffset) } : {}) });
      continue;
    }
    const image = `${name}_depth.png`, sheetBytes = encodePngBytes(sheet);
    if (artwork?.has(foldName(image))) fail('DEPTH_GROUP_BINDING', name, `sheet filename ${image} collides with artwork; use noncolliding part names`);
    if (legacy) sheets.set(foldName(`parts/${image}`), name);
    writes.set(image, sheetBytes);
    removeDepth(declaration.group);
    rec.depth = { image, near: g.near, zScale: g.zScale, sources: [{ from: p.from, image: basename(declaration.map), sha256: hash(mapBytes), crop: [0, 0, art.width, art.height], reading: depthReading(sheet, art, null) }] };
    rows.push({ part: name, group: declaration.group, source: declaration.source, frame: declaration.frame, sourceSha256: prepared.sourceSha256, mapSha256: hash(mapBytes), inputSha256: prepared.inputSha256, sheetSha256: hash(sheetBytes), median: declaration.median, relief: declaration.relief, near: g.near, zScale: g.zScale, pivot: g.pivot, ...reading, sign: normal?.sign ?? 1, ...(normal === undefined ? {} : { integration: { stride: 2, iterations: normal.iterations, residual: normal.residual, coreMinusRim: normal.coreMinusRim, maxIterations: 3000, atol: 1e-6, btol: 1e-6 } }) });
  }
  if (clipped.length) throw new PartsError(clipped.map(({ name, group, fraction, clipsHigh, median, minMedian }) => {
    const details = [`clip=${fraction} in group "${group}"`];
    if (clipsHigh) {
      const maxZ = groupMaxZ.get(group)!;
      const required = aboveDepthBound(maxZ);
      details.push(Number.isFinite(required) ? `required zScale=${required} (group max z=${maxZ})` : `no finite zScale exceeds group max z=${maxZ}; revise median or relief`);
    }
    if (minMedian !== undefined) {
      details.push(Number.isFinite(minMedian) ? `required median=${minMedian} (rise ${minMedian - median} rig px)` : 'no finite median clears z<=0; reduce relief');
    }
    return { code: 'DEPTH_APPLY_CLIPPED', object: `part "${name}"`, detail: details.join('; ') };
  }));

  if (retained !== undefined) {
    refuseSheetCollisions(sheets, retained.keys());
    refuseSheetCollisions(sheets, survivingDepths);
  }
  return { warnings, writes, rows, removed, partGroups };
}
