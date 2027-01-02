/** Depth clipping controls extracted from tools/check_depthmaps.ts. */
import {   mkdirSync,      } from 'node:fs';
import {   join,   } from 'node:path';
import {  rigParts } from '../fixtures/rig.ts';
import {    prepareDepth,  } from '../src/depthworkflow.ts';
import {    writeParts } from '../src/parts.ts';
import {   writePng } from '../src/raster/png.ts';
import { newRaster } from '../src/raster/types.ts';
import { type Say, clippedLine,  depthClipRows, json, refusedDepthApply, runDepthApplyCli } from './depthmaps_checks_shared.ts';

export function runDepthClippingChecks(dir: string, say: Say): void {
  const source = join(dir, 'source'); mkdirSync(join(source, 'parts'), { recursive: true });
  const art = newRaster(3, 1);
  art.data.set([200, 120, 80, 128, 200, 120, 80, 255, 200, 120, 80, 127]);
  const pf = rigParts(); pf.rig_size = [100, 100];
  const face = { ...pf.parts[0], name: 'face', from: 'full:face', x: 10, y: 10, w: 3, h: 1, opaque_px: 3 };
  pf.parts = [face, { ...face, name: 'badge', from: 'full:headwear', y: 12 }];
  writeParts(join(source, 'parts.json'), pf);
  for (const part of pf.parts) writePng(join(source, 'parts', `${part.name}.png`), art);
  const rigConfig = join(dir, 'rig-config.json');
  json(rigConfig, { key: 'fixture', assemble: { rig_scale: .5, plan: [['face', 'full', 'face'], ['badge', 'full', 'headwear']] },
    bones: [{ name: 'head', parent: 'root', at: [40, 40] }], meshes: {}, regions: { face: 'head', badge: 'head' },
    motion: { duration: 1, tracks: [] }, turn: { pivot: 30, roles: { face: 'surface', badge: 'unit' } } });
  // Alpha 127 excludes the outlier. Raw 0 and 10 have median 5 and p5..p95
  // spread 9, so relief 9 places the supported samples at median +/- 5.
  json(join(dir, 'raw.json'), { spec: 'rig-parts-map/1', width: 3, height: 1, channels: 1, data: [0, 10, 1000] });
  const part = { map: 'raw.json', source: 'depth', frame: 'part', group: 'head', relief: 9 };
  const run = (name: string, zScale: number, parts: Record<string, typeof part & { median: number }>) => {
    const config = join(dir, `${name}.json`), prepared = join(dir, `${name}-prepared`), out = join(dir, name);
    json(config, { spec: 'rig-parts-depth/1', prepare: { longSide: 3, paddingFraction: 0, padding: 0 },
      groups: { head: { near: 'white', zScale, pivot: 30 } }, parts, clear: [] });
    prepareDepth({ parts: source, config, out: prepared });
    return { ...runDepthApplyCli({ parts: source, manifest: join(prepared, 'manifest.json'), config, rigConfig, out }), out };
  };
  const twoParts = { face: { ...part, median: 10 }, badge: { ...part, median: 12 } };
  // The two maxima are 15 and 17. The next binary64 value above 17 is 17 + 2^-48.
  const requiredScale = 17.000000000000004;
  const highDetail = `clip=0.5 in group "head"; required zScale=${requiredScale} (group max z=17)`;
  const high = run('high', 14, twoParts);
  say('DMP38_HIGH_CLIPPED_PARTS_SHARE_THE_GROUP_MAXIMUM',
    refusedDepthApply(high, [clippedLine('face', highDetail), clippedLine('badge', highDetail)]), high.evidence);
  const equal = run('high-equal', 17, twoParts);
  say('DMP39_HIGH_EQUALITY_COUNTS_AS_CLIPPED', refusedDepthApply(equal, [clippedLine('badge', highDetail)]), equal.evidence);
  const repairedHigh = run('high-repaired', requiredScale, twoParts), highRows = depthClipRows(repairedHigh.out);
  say('DMP40_NEXT_ZSCALE_ABOVE_GROUP_MAXIMUM_CLEARS_CLIPPING',
    repairedHigh.status === 0 && JSON.stringify(highRows) === '[["face",0],["badge",0]]',
    `${repairedHigh.evidence}; report part/clip=${JSON.stringify(highRows)}`);

  // For Z = 0 and 10, the first median above 5 is 5 + 2^-50.
  const requiredMedian = 5.000000000000001;
  const lowDetail = `clip=0.5 in group "head"; required median=${requiredMedian} (rise 8.881784197001252e-16 rig px)`;
  const low = run('low', 20, { face: { ...part, median: 5 } });
  const repairedLow = run('low-repaired', 20, { face: { ...part, median: requiredMedian } });
  const lowRows = depthClipRows(repairedLow.out);
  say('DMP41_ZERO_COUNTS_AS_CLIPPED_AND_NEXT_MEDIAN_CLEARS_IT',
    refusedDepthApply(low, [clippedLine('face', lowDetail)]) &&
    repairedLow.status === 0 && JSON.stringify(lowRows) === '[["face",0]]',
    `${low.evidence}; repaired=${repairedLow.evidence}; report part/clip=${JSON.stringify(lowRows)}`);
  // Median 4 puts the samples at -1 and 9, outside the interval (0, 8).
  const both = run('both', 8, { face: { ...part, median: 4 } });
  const bothDetail = 'clip=1 in group "head"; required zScale=9.000000000000002 (group max z=9); ' +
    `required median=${requiredMedian} (rise 1.0000000000000009 rig px)`;
  say('DMP42_ONE_PART_REPORTS_BOTH_CLIPPING_DIRECTIONS',
    refusedDepthApply(both, [clippedLine('face', bothDetail)]), both.evidence);
  const overflow = run('max-float', Number.MAX_VALUE, { face: { ...part, median: Number.MAX_VALUE, relief: 0 } });
  say('DMP43_NO_FINITE_ZSCALE_EXCEEDS_MAX_FLOAT', refusedDepthApply(overflow, [clippedLine('face',
    'clip=1 in group "head"; no finite zScale exceeds group max z=1.7976931348623157e+308; revise median or relief')]), overflow.evidence);
}
