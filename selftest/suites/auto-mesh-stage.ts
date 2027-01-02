/** Auto-mesh stray mask, ribs, and stimulus stage controls (SY01–SY06, AM57–AM64). */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { stimulusTexts, strayClause } from '../../src/build.ts';
import type { MotionSpec } from '../../src/motion.ts';
import { type AutoSpec, parseConfig } from '../../src/config.ts';
import { blocks } from '../../fixtures/contour.ts';
import { type AlphaMask } from '@rig-c/core/mesh';
import {
  autoReductionInput,
  autoSource,
  autoVerdict,
  runReduction,
  legacyArtCoverage,
} from '../../src/automesh.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import {
  type AutoMotionCase,
  explicitFrameId,
  idleSchedule,
  motionStimulus,
  stimulusAnimations,
  withStimulus,
} from '../../src/automotion.ts';
import { maskMd5, strayCleared } from '../../tools/production_trial_stray.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import { pad, type Raster } from '../../src/raster/index.ts';
import { block, rigImages, rigParts } from '../../fixtures/rig.ts';
import {
  type AutoMeshReport,
  type MeshAttachment,
  type MeshReport,
  PAD,
  type RigOutput,
} from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { AutoMeshSuiteDependencies } from '../../selftest.ts';

export interface AutoMeshStageDeps extends Pick<AutoMeshSuiteDependencies, 'autoRigConfig' | 'buildRig' | 'clothMask' | 'motionStage' | 'sameVertices' | 'temp' | 'vertexText'> {
  say: (name: string, ok: boolean, detail: string, why: string) => void;
  has: (e: PartsError | null, code: string, ...words: string[]) => boolean;
  lines: (e: PartsError | null) => string;
}

export function runAutoMeshStageControls({
  say, has, lines, autoRigConfig, buildRig, clothMask, motionStage, sameVertices, temp, vertexText,
}: AutoMeshStageDeps): void {
  // ---------------------------------------------------------------------------
  // Issue #172 unit 1b: one mask for every reader of a part that declares `source.stray` (SY01-SY06).
  // ---------------------------------------------------------------------------

  // The fixture: the rig fixture's cloth (16x8 at (10, 10), fixtures/rig.ts) with only its columns 0..9 opaque — 10 x 8 =
  // 80 px at alpha 255 — and a crumb at (14, 6) at alpha 200, four transparent columns away; a second crumb pixel at
  // (14, 5) makes it 2 px. Padded by 4 as the rig stage pads it: the block at (4, 4) 10x8 in 24x16, the crumb at (18, 10).
  const crumbImagesSy = (crumbPx: 0 | 1 | 2): Map<string, Raster> => {
    const im = rigImages();
    const cl = block(16, 8, [10, 16]);
    if (crumbPx >= 1) cl.data.set([200, 120, 80, 200], (6 * 16 + 14) * 4);
    if (crumbPx === 2) cl.data.set([200, 120, 80, 200], (5 * 16 + 14) * 4);
    im.set('cloth', cl);
    return im;
  };
  const crumbMaskSy = (crumbPx: 0 | 1 | 2): AlphaMask => {
    const rects: Array<readonly [number, number, number, number, number?]> = [[4, 4, 10, 8]];
    if (crumbPx >= 1) rects.push([18, 10, 1, 1, 200]);
    if (crumbPx === 2) rects.push([18, 9, 1, 1, 200]);
    return blocks(24, 16, rects);
  };
  const strayConfigSy = (stray: number | undefined): Record<string, unknown> =>
    autoRigConfig((_c, a) => {
      if (stray !== undefined) (a.source as Record<string, unknown>).stray = stray;
    });
  const builtSy = (stray: number | undefined, crumbPx: 0 | 1 | 2): RigOutput | PartsError => {
    try {
      const p = rigParts();
      p.parts[0].opaque_px = 80 + crumbPx;
      return buildRig(parseConfig(strayConfigSy(stray)), p, crumbImagesSy(crumbPx));
    } catch (err) {
      if (err instanceof PartsError) return err;
      throw err;
    }
  };
  const rowSy = (b: RigOutput | PartsError): AutoMeshReport | undefined => (b instanceof PartsError ? undefined : (b.meshReport.find((m) => m.part === 'cloth') as AutoMeshReport | undefined));
  const errSy = (b: RigOutput | PartsError): PartsError | null => (b instanceof PartsError ? b : null);
  const noStraySy = builtSy(undefined, 1);
  const stray1Sy = builtSy(1, 1);
  const row1Sy = rowSy(stray1Sy);

  // SY01 — the crumb part refuses without stray (CONTOUR_ONE_ISLAND names the 1 px island at (18, 10)) and builds with
  // stray 1; its row names what was cleared: 1 island, 1 px, of 81 art px (80 + 1, by hand), right after `source`, and
  // the printed mesh line says so.
  const keysSy01 = row1Sy === undefined ? [] : Object.keys(row1Sy);
  say(
    'SY01_A_CRUMB_PART_REFUSES_WITHOUT_STRAY_BUILDS_WITH_IT_AND_ITS_ROW_NAMES_THE_CLEARED_ISLAND_AND_PIXELS',
    has(errSy(noStraySy), 'CONTOUR_ONE_ISLAND', '80 px at (4, 4), 1 px at (18, 10)') &&
      row1Sy !== undefined &&
      JSON.stringify(row1Sy.stray_cleared) === JSON.stringify({ islands: 1, pixels: 1, art_pixels: 81 }) &&
      keysSy01.indexOf('stray_cleared') === keysSy01.indexOf('source') + 1 &&
      strayClause(row1Sy.stray_cleared) === '; stray cleared 1 island(s), 1 of 81 art px, from the art every reader of the mesh takes (the image is drawn as assembled)',
    `no stray: ${lines(errSy(noStraySy))}; stray 1: ${row1Sy === undefined ? lines(errSy(stray1Sy)) : `built, stray_cleared ${JSON.stringify(row1Sy.stray_cleared)} after "${keysSy01[keysSy01.indexOf('stray_cleared') - 1]}"; line${strayClause(row1Sy.stray_cleared)}`}`,
    'issue #172 unit 1b: a declared stray now builds the part it was declared for, and what it cleared is a named field and a printed clause, not a silent drop',
  );

  // SY02 — the plant is the whole-mask path, the reading before this unit: the same source handed to reduceMesh with
  // the part's whole alpha ends invalid-input on the source's own coverage, 80 of 81 art pixel centres (the crumb lies 5
  // px past the block's edge, beyond margin 1 + tolerance 0); the cleared mask, the package's, is accepted.
  const specSy: AutoSpec = { ...syntheticPolicy(4), source: { ...syntheticPolicy(4).source, stray: 1 } };
  const wholeSy = crumbMaskSy(1);
  const srcSy = autoSource('cloth', wholeSy, specSy);
  const callSy = (mask: AlphaMask): string => {
    if (Array.isArray(srcSy)) return `source refused: ${srcSy.map(problemLine).join('; ')}`;
    const ran = runReduction('cloth', autoReductionInput({ part: 'cloth', mask, ox: 0, oy: 0, spec: specSy, source: srcSy, weights: null, boneOrder: [] }));
    if ('code' in ran) return problemLine(ran);
    const v = autoVerdict('cloth', ran);
    return v.accepted ? 'accepted' : problemLine(v.problem);
  };
  const clearedCallSy = Array.isArray(srcSy) ? 'no source' : callSy(srcSy.mask);
  const wholeCallSy = callSy(wholeSy);
  say(
    'SY02_THE_WHOLE_MASK_PATH_IS_REFUSED_ON_THE_SOURCES_COVERAGE_AND_THE_CLEARED_MASK_IS_ACCEPTED',
    clearedCallSy === 'accepted' && wholeCallSy.includes('REDUCE_SOURCE_FAILS_ITS_ART_BOUNDS') && wholeCallSy.includes(`MQ_COVERAGE is ${80 / 81} against >= 1`),
    `cleared mask: ${clearedCallSy}; planted whole mask: ${wholeCallSy.slice(0, 400)}`,
    'the measurement of PR #175: the trace and the reduction must read one mask, or the crumb the trace dropped is art no source vertex covers; 80/81 is the hand count, not a figure read off a run',
  );

  // SY03 — no stray, no move: a part with nothing left out reads the very mask it was handed (the same object, the
  // same md5) — no stray on the one-island block, stray 5 on it, and the standard cloth — and its row has no
  // `stray_cleared` key; a declared stray that clears nothing writes zeros and prints nothing. The package's cleared
  // mask is the #175 instrument's (`strayCleared`), md5 for md5. Planted: the crumb under stray 1 — the md5 moves.
  const oneSy = crumbMaskSy(0);
  const sameSy = [autoSource('cloth', oneSy, syntheticPolicy(4)), autoSource('cloth', oneSy, { ...syntheticPolicy(4), source: { ...syntheticPolicy(4).source, stray: 5 } })].map((s) => !Array.isArray(s) && s.mask === oneSy && maskMd5(s.mask) === maskMd5(crumbMaskSy(0)));
  const clothSy = clothMask();
  const clothSrcSy = autoSource('cloth', clothSy, syntheticPolicy(4));
  const plainRowSy = rowSy(builtSy(undefined, 0));
  const zeroRowSy = rowSy(builtSy(5, 0));
  const movedSy = !Array.isArray(srcSy) && srcSy.mask !== wholeSy && maskMd5(srcSy.mask) !== maskMd5(wholeSy);
  const agreeSy = !Array.isArray(srcSy) && maskMd5(srcSy.mask) === strayCleared(crumbMaskSy(1), 1).cleared.md5After;
  say(
    'SY03_WITH_NOTHING_LEFT_OUT_THE_MASK_IS_THE_SAME_OBJECT_AND_MD5_AND_A_CLEARED_CRUMB_MOVES_IT',
    sameSy.every(Boolean) &&
      !Array.isArray(clothSrcSy) &&
      clothSrcSy.mask === clothSy &&
      plainRowSy !== undefined &&
      !('stray_cleared' in plainRowSy) &&
      strayClause(plainRowSy.stray_cleared) === '' &&
      zeroRowSy !== undefined &&
      JSON.stringify(zeroRowSy.stray_cleared) === JSON.stringify({ islands: 0, pixels: 0, art_pixels: 80 }) &&
      strayClause(zeroRowSy.stray_cleared) === '' &&
      movedSy &&
      agreeSy,
    `one island, no stray / stray 5: ${sameSy.map((s) => (s ? 'same object, md5 equal' : 'moved')).join(' / ')}; cloth: ${!Array.isArray(clothSrcSy) && clothSrcSy.mask === clothSy ? 'same object' : 'moved'}; no-stray row: ${plainRowSy === undefined ? 'no row' : 'stray_cleared' in plainRowSy ? 'has stray_cleared' : 'no stray_cleared'}; stray 5 on one island: ${JSON.stringify(zeroRowSy?.stray_cleared)}; planted crumb under stray 1: md5 ${movedSy ? 'moved' : 'equal'}; package vs strayCleared: ${agreeSy ? 'equal' : 'differ'}`,
    'a part without stray, and every lattice and contour part, must reach every reader with the mask it always had — asserted by program on the object and its md5, not read off a row',
  );

  // SY04 — an island larger than stray is still refused by name: the 2 px crumb under stray 1 is CONTOUR_ONE_ISLAND
  // naming both counts; under stray 2 it builds, 1 island and 2 px cleared of 82 art px (80 + 2).
  const two1Sy = builtSy(1, 2);
  const two2Sy = rowSy(builtSy(2, 2));
  say(
    'SY04_AN_ISLAND_ABOVE_STRAY_IS_STILL_CONTOUR_ONE_ISLAND_BY_NAME_AND_AT_THE_FIGURE_IT_IS_CLEARED',
    has(errSy(two1Sy), 'CONTOUR_ONE_ISLAND', 'With stray 1 px declared, besides the largest (80 px) 1 island(s) hold more than 1 px — 2 px') &&
      errSy(two1Sy)?.problems.length === 1 &&
      two2Sy !== undefined &&
      JSON.stringify(two2Sy.stray_cleared) === JSON.stringify({ islands: 1, pixels: 2, art_pixels: 82 }),
    `2 px under stray 1: ${lines(errSy(two1Sy))}; under stray 2: ${JSON.stringify(two2Sy?.stray_cleared)}`,
    'nothing is cleared silently: only an island at or under the declared figure leaves the art, and the refusal above it is the one the contour mode already says',
  );

  // SY05 — the written image is untouched (docs/AUTHORING.md, `stray`): every check reader of a part's alpha reads
  // parts/<part>.png as assembled, through the attachment's rest triangles (CHECK_TIP_OVER_ROOT, CHECK_STILL_REGIONS_DARK)
  // or flat against the render (CHECK_SEAM_WITHIN_BAR), so the rig stage's image keeps the crumb: 81 px at alpha above
  // 0 (by hand 80 + 1), alpha 200 at (18, 10), byte-identical to the part padded. Planted: that image with the
  // package's cleared mask applied — 80 px, and (18, 10) named.
  const imgSy = stray1Sy instanceof PartsError ? undefined : stray1Sy.images.find(([f]) => f === 'cloth.png')?.[1];
  const paddedSy = pad(crumbImagesSy(1).get('cloth') as Raster, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
  const opaqueSy = (r: Raster): number => {
    let n = 0;
    for (let i = 0; i < r.width * r.height; i++) if (r.data[i * 4 + 3] > 0) n++;
    return n;
  };
  const alphaDiffSy = (a: Raster, b: Raster): string[] => {
    const out: string[] = [];
    for (let i = 0; i < a.width * a.height; i++) if (a.data[i * 4 + 3] !== b.data[i * 4 + 3]) out.push(`(${i % a.width}, ${Math.floor(i / a.width)}): alpha ${a.data[i * 4 + 3]} vs ${b.data[i * 4 + 3]}`);
    return out;
  };
  const clearedImgSy = ((): Raster => {
    const r = { width: paddedSy.width, height: paddedSy.height, data: new Uint8ClampedArray(paddedSy.data) };
    if (!Array.isArray(srcSy)) for (let i = 0; i < srcSy.mask.alpha.length; i++) r.data[i * 4 + 3] = srcSy.mask.alpha[i];
    return r;
  })();
  const sameBytesSy = imgSy !== undefined && Buffer.from(imgSy.data).equals(Buffer.from(paddedSy.data));
  say(
    'SY05_THE_WRITTEN_IMAGE_KEEPS_THE_CRUMB_AS_ASSEMBLED_AND_A_CLEARED_IMAGE_IS_NAMED',
    imgSy !== undefined &&
      opaqueSy(imgSy) === 81 &&
      imgSy.data[(10 * 24 + 18) * 4 + 3] === 200 &&
      sameBytesSy &&
      opaqueSy(clearedImgSy) === 80 &&
      JSON.stringify(alphaDiffSy(paddedSy, clearedImgSy)) === JSON.stringify(['(18, 10): alpha 200 vs 0']),
    `written: ${imgSy === undefined ? 'none' : `${opaqueSy(imgSy)} px at alpha above 0, (18, 10) at ${imgSy.data[(10 * 24 + 18) * 4 + 3]}, ${sameBytesSy ? 'byte-identical to the part padded' : 'differs from the part padded'}`}; planted cleared image: ${opaqueSy(clearedImgSy)} px, ${alphaDiffSy(paddedSy, clearedImgSy).join('; ')}`,
    'one answer for every reader of the image: check reads the assembled part and the runtime draws the rig\'s image, each through the mesh; clearing the rig\'s image alone would make check count a crumb the runtime no longer draws',
  );

  // SY06 — the coverage and the motion gate read the cleared mask: the row's art_coverage is 1 (80 of 80 at alpha above
  // 8) and the motion case's mask is the package's cleared mask (alpha 0 at (18, 10), md5 equal). Planted: the
  // written mesh measured against the whole mask — 80 of 81, 0.98765 at five places.
  const caseSy = stray1Sy instanceof PartsError ? undefined : stray1Sy.autoMotion.find((c) => c.part === 'cloth');
  const attSy = stray1Sy instanceof PartsError ? undefined : (stray1Sy.rig.skins.default.cloth?.cloth as MeshAttachment | undefined);
  const ptsSy: Array<[number, number]> = [];
  if (attSy !== undefined) for (let k = 0; k < attSy.uvs.length; k += 2) ptsSy.push([attSy.uvs[k] * attSy.width, attSy.uvs[k + 1] * attSy.height]);
  const wholeCovSy = attSy === undefined ? null : pyRound(legacyArtCoverage(wholeSy, ptsSy, attSy.triangles), 5);
  const caseMd5Sy = caseSy !== undefined && !Array.isArray(srcSy) && maskMd5(caseSy.mask) === maskMd5(srcSy.mask);
  say(
    'SY06_THE_COVERAGE_AND_THE_MOTION_GATE_READ_THE_CLEARED_MASK_AND_THE_WHOLE_MASK_READS_80_OF_81',
    row1Sy?.art_coverage === 1 && caseSy !== undefined && caseSy.mask.alpha[10 * 24 + 18] === 0 && caseMd5Sy && wholeCovSy === pyRound(80 / 81, 5),
    `art_coverage ${row1Sy?.art_coverage}; motion case mask at (18, 10): ${caseSy?.mask.alpha[10 * 24 + 18]}, md5 ${caseMd5Sy ? 'the cleared mask\'s' : 'not the cleared mask\'s'}; planted whole mask: ${wholeCovSy} (by hand 80/81 = ${pyRound(80 / 81, 5)})`,
    'the coverage figure and the motion gate\'s art bounds read the art the mesh was built for; a reader left on the whole mask would report the crumb the declaration accepted as uncovered',
  );

  // AM57–AM59 — issue #188: ribs in the automatic mode. The fixture's cloth (a 16x8 block at (4, 4) in 24x16) with the
  // hem chain carried into it: (8, 8), (16, 8), tip (24, 8); stations 0 places a rib at each link origin.
  const HEM_IN_CLOTH: Array<[number, number]> = [[8, 8], [16, 8], [24, 8]];
  const ribSpec57 = syntheticPolicy(4);
  const src57 = autoSource('cloth', clothMask(), ribSpec57, [{ chain: 'hem', points: HEM_IN_CLOTH, stations: 0 }]);
  const plain57 = autoSource('cloth', clothMask(), ribSpec57);
  const in57 = Array.isArray(src57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [5, 1] } }, source: src57, weights: null, boneOrder: [] });
  const ran57 = in57 === null ? null : runReduction('cloth', in57);
  const res57 = ran57 === null || 'code' in ran57 ? null : ran57.mesh;
  const kept57 = (pts: ReadonlyArray<readonly [number, number]>, at: readonly [number, number]): number => pts.findIndex((q) => q[0] === at[0] && q[1] === at[1]);
  const rows57 =
    res57 !== null && !Array.isArray(src57)
      ? (src57.ribs ?? []).every((r) => {
          const idx = r.vertices.map((v) => kept57(res57.points, src57.vertices[v]));
          const e = new Set<string>();
          for (let t = 0; t < res57.triangles.length; t += 3) for (let k = 0; k < 3; k++) e.add([res57.triangles[t + k], res57.triangles[t + ((k + 1) % 3)]].sort((a, b) => a - b).join(','));
          return idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || e.has([idx[i - 1], v].sort((a, b) => a - b).join(',')));
        })
      : false;
  const want57: Array<[number, number]> = [[8, 3], [8, 5.5], [8, 8], [8, 10.5], [8, 13]];
  // AM57 — the source carries the ribs, every rib vertex is protected (after the author's, as written) and sent as a
  // named line with bound 0, and the reduced mesh keeps every rib vertex and every rib edge.
  say(
    'AM57_THE_AUTO_SOURCE_CARRIES_THE_RIBS_AND_THE_REDUCTION_KEEPS_EVERY_RIB_VERTEX_AND_EDGE_AS_A_NAMED_LINE',
    !Array.isArray(src57) &&
      !Array.isArray(plain57) &&
      src57.ribs?.length === 2 &&
      sameVertices(src57.ribs[0].vertices.map((v) => src57.vertices[v]), want57) &&
      sameVertices(src57.ribs[1].vertices.map((v) => src57.vertices[v]), want57.map(([, y]): [number, number] => [16, y])) &&
      in57 !== null &&
      JSON.stringify(in57.protect.vertices) === JSON.stringify([5, 1, ...[...new Set(src57.ribs.flatMap((r) => r.vertices))].filter((v) => v !== 5 && v !== 1).sort((a, b) => a - b)]) &&
      JSON.stringify(in57.lines) === JSON.stringify(src57.ribs.map((r) => ({ name: r.name, vertices: r.vertices, closed: false, maxDeviation: 0 }))) &&
      res57 !== null &&
      rows57 &&
      res57.points.length < src57.vertices.length,
    Array.isArray(src57)
      ? `source refused: ${src57.map(problemLine).join('; ')}`
      : `source ${src57.vertices.length} vertices (without ribs ${Array.isArray(plain57) ? 'refused' : plain57.vertices.length}); ${(src57.ribs ?? []).map((r) => `${r.name}: ${vertexText(r.vertices.map((v) => src57.vertices[v]))}`).join('; ')}; protect.vertices ${JSON.stringify(in57?.protect.vertices)}; lines ${JSON.stringify(in57?.lines)}; result ${res57 === null ? (ran57 !== null && 'code' in ran57 ? problemLine(ran57) : 'none') : `${res57.points.length} vertices, every rib vertex and edge kept ${rows57}`}`,
    "issue #188: the root rib is the column x 8 from the outline's top edge y 3 through the joint (8, 8) to its bottom edge y 13, each 5 px half cut at spacing 4 into 2 — so (8, 5.5) and (8, 10.5); the reduction removes what its bounds allow and none of these, because each is protected, and rig-c's named line keeps the row's edges from its post-pass",
  );

  // AM58 — absent: the source and the reduction input are the ones they were (no lines key, the author's protect list
  // alone); planted: the author's protect list naming a rib vertex keeps it once, at the author's place.
  const in58 = Array.isArray(plain57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [2] } }, source: plain57, weights: null, boneOrder: [] });
  const empty58 = autoSource('cloth', clothMask(), ribSpec57, []);
  const dup58 = Array.isArray(src57) ? null : autoReductionInput({ part: 'cloth', mask: clothMask(), ox: 0, oy: 0, spec: { ...ribSpec57, protect: { vertices: [src57.ribs?.[1].vertices[2] ?? -1] } }, source: src57, weights: null, boneOrder: [] });
  const ribCount58 = Array.isArray(src57) ? 0 : new Set((src57.ribs ?? []).flatMap((r) => r.vertices)).size;
  say(
    'AM58_WITHOUT_RIBS_THE_SOURCE_AND_THE_CALL_ARE_THE_ONES_THEY_WERE_AND_A_RIB_VERTEX_THE_AUTHOR_PROTECTS_IS_LISTED_ONCE',
    in58 !== null &&
      !('lines' in in58) &&
      JSON.stringify(in58.protect.vertices) === '[2]' &&
      JSON.stringify(empty58) === JSON.stringify(plain57) &&
      !Array.isArray(plain57) &&
      !('ribs' in plain57) &&
      dup58 !== null &&
      dup58.protect.vertices.length === ribCount58 &&
      dup58.protect.vertices[0] === (Array.isArray(src57) ? -1 : src57.ribs?.[1].vertices[2]),
    `no ribs: lines ${in58 === null ? 'n/a' : 'lines' in in58 ? 'SENT' : 'not sent'}, protect.vertices ${JSON.stringify(in58?.protect.vertices)}; ribs [] against none: ${JSON.stringify(empty58) === JSON.stringify(plain57) ? 'byte-identical' : 'DIFFERENT'}; planted, the author protecting a rib vertex: ${JSON.stringify(dup58?.protect.vertices)} (${ribCount58} rib vertices)`,
    'issue #188: the call a part without ribs makes is the call it always made, byte for byte (the key reuseReductions caches by included), and the protected list is a set the author\'s order leads',
  );

  // AM59 — the rig stage: the row of a contour and of an automatic mesh echoes the ribs — what was declared, the ribs
  // placed and their vertices — and a mesh without ribs writes no such key.
  const row59 = (mesh: Record<string, unknown>): MeshReport | string => {
    const c = autoRigConfig();
    c.meshes = { cloth: mesh };
    try {
      return buildRig(parseConfig(c), rigParts(), rigImages()).meshReport.find((m) => m.part === 'cloth') ?? 'no row';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const c59 = row59({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'], ribs: { hem: { stations: 0 } } });
  const a59 = row59({ auto: withPolicyMotion(syntheticPolicy(4)), r: 8, segments: ['hem'], ribs: { hem: { stations: 0 } } });
  const n59 = row59({ contour: { tolerance: 0, margin: 1, spacing: 4 }, r: 8, segments: ['hem'] });
  const echo59 = (r: MeshReport | string): string => (typeof r === 'string' ? r : JSON.stringify('ribs' in r ? r.ribs : null));
  const want59 = JSON.stringify({ chains: { hem: { stations: 0 } }, count: 2, vertices: 10 });
  say(
    'AM59_THE_MESH_ROW_ECHOES_THE_RIBS_IN_THE_CONTOUR_AND_THE_AUTOMATIC_MODE_AND_NOT_WITHOUT_THEM',
    echo59(c59) === want59 && echo59(a59) === want59 && typeof n59 !== 'string' && !('ribs' in n59) && typeof c59 !== 'string' && 'contour' in c59 && c59.contour.ribs?.length === 2,
    `contour: ${echo59(c59)}; auto: ${echo59(a59)}; contour without ribs: ${echo59(n59)}`,
    'issue #188: mesh_report.json is what an agent reads, so it says how many ribs each part carries and how many vertices hold them (two ribs of five on the fixture: two ends, the joint and a cut each side); each rib\'s own vertex list is in the contour report beside it',
  );

  // AM60–AM63 — issue #196: meshes.<part>.auto.stimulus. The fixture is the motion suite's MO05 cloth: the idle keys
  // only `body`, the parent of `hem0`, which carries `hem1` — one map for both bound bones, so no idle frame deforms
  // the part. A declared bend of `hem` turns each link about its joint; `hem1` turned moves `hem1` and not `hem0`.
  const still60 = (stimulus?: unknown): Record<string, unknown> =>
    autoRigConfig((c, a) => {
      (c.motion as Record<string, unknown>).tracks = [{ bone: 'body', prop: 'rotate', amp: 2, period: 4, phase: 0 }];
      if (stimulus !== undefined) a.stimulus = stimulus;
    });
  const case60 = (stimulus: unknown): AutoMotionCase | string => {
    try {
      return buildRig(parseConfig(still60(stimulus)), rigParts(), rigImages()).autoMotion.find((c) => c.part === 'cloth') ?? 'no case';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const rowOf60 = (stimulus: unknown): MeshReport | string => {
    try {
      return buildRig(parseConfig(still60(stimulus)), rigParts(), rigImages()).meshReport.find((m) => m.part === 'cloth') ?? 'no row';
    } catch (e) {
      return e instanceof PartsError ? e.problems.map(problemLine).join('; ') : String(e);
    }
  };
  const texts60: Array<readonly [string, string]> = [['rig.json', '{}'], ['motion.json', '{"animations":{"idle":{}}}\n'], ['mesh_report.json', '[]']];
  const absent60 = case60(undefined);
  const declared60 = case60({ chain: 'hem', degrees: 2 });
  const absentRow60 = rowOf60(undefined);
  const declaredRow60 = rowOf60({ chain: 'hem', degrees: 2 });
  const idle60 = idleSchedule();
  const sameSchedule60 = typeof absent60 !== 'string' && withStimulus(idle60, absent60.stimulus) === idle60;
  const sameTexts60 = typeof absent60 !== 'string' && stimulusTexts(absent60, texts60) === texts60;
  const plantTexts60 = typeof declared60 === 'string' ? null : stimulusTexts(declared60, texts60);
  const plantMotion60 = plantTexts60 === null || 'code' in plantTexts60 ? null : plantTexts60.find(([f]) => f === 'motion.json')?.[1];
  // AM60 — absent: the case carries null, the schedule and the staged texts come back as the very objects handed in, and
  // the row has no stimulus key. Planted: a declared bend changes the staged motion.json and adds the row's key.
  say(
    'AM60_WITHOUT_A_STIMULUS_THE_SCHEDULE_THE_STAGED_TEXTS_AND_THE_ROW_ARE_THE_ONES_THEY_WERE_AND_A_DECLARED_ONE_CHANGES_EACH',
    typeof absent60 !== 'string' &&
      absent60.stimulus === null &&
      sameSchedule60 &&
      sameTexts60 &&
      typeof absentRow60 !== 'string' &&
      !('stimulus' in absentRow60) &&
      typeof declaredRow60 !== 'string' &&
      'stimulus' in declaredRow60 &&
      typeof plantMotion60 === 'string' &&
      plantMotion60 !== texts60[1][1],
    `absent: case stimulus ${typeof absent60 === 'string' ? absent60 : JSON.stringify(absent60.stimulus)}, schedule ${sameSchedule60 ? 'the same object' : 'CHANGED'}, texts ${sameTexts60 ? 'the same object' : 'CHANGED'}, row key ${typeof absentRow60 === 'string' ? absentRow60 : 'stimulus' in absentRow60 ? 'PRESENT' : 'absent'}; planted { hem, 2 }: motion.json ${plantMotion60 === texts60[1][1] ? 'UNCHANGED' : 'changed'}, row key ${typeof declaredRow60 === 'string' ? declaredRow60 : 'stimulus' in declaredRow60 ? 'present' : 'ABSENT'}`,
    'issue #196: the compiler invents no motion — a config that declares none takes the path it always took, object for object (the byte identity of every written file is the pull request\'s cmp on the sample)',
  );

  // AM61 — the poses by hand: { hem, 7 } is two animations of duration 0, one key at t 0 on each link, +7 and -7; the
  // schedule walks each at the explicit time 0, appended after the idle; a schedule with a selection takes their ids into
  // it (rig-c's id for an explicit time is <animation>@explicit@<time>). The declared links read as moving keys:
  // hem1 (under hem0) reaches one of the two bound bones and is a stimulus, hem0 reaches both and is not.
  const pose61 = { chain: 'hem', degrees: 7, links: ['hem0', 'hem1'] };
  const anims61 = stimulusAnimations([pose61]);
  const want61 = {
    'stimulus hem +7': { duration: 0, note: anims61['stimulus hem +7']?.note, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [7] }] }, { bone: 'hem1', property: 'rotate', keys: [{ t: 0, v: [7] }] }] },
    'stimulus hem -7': { duration: 0, note: anims61['stimulus hem +7']?.note, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [-7] }] }, { bone: 'hem1', property: 'rotate', keys: [{ t: 0, v: [-7] }] }] },
  };
  const full61 = withStimulus(idle60, [pose61]);
  const sel61 = withStimulus({ ...idle60, phases: ['grid'], selection: ['idle@grid@0'] }, [pose61]);
  const bones61 = [{ name: 'root', x: 0, y: 0 }, { name: 'body', parent: 'root', x: 0, y: 0 }, { name: 'hem0', parent: 'body', x: 0, y: 0 }, { name: 'hem1', parent: 'hem0', x: 0, y: 0 }];
  const body61: MotionSpec = { spec: 'rigc-motion/1', archetype: 'x', cut: 'x', easings: {}, groups: {}, animations: { idle: { duration: 1, loop: true, note: '', tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }] }] } } };
  const by61 = motionStimulus(bones61, body61, ['hem0', 'hem1'], pose61.links);
  const none61 = motionStimulus(bones61, body61, ['hem0', 'hem1']);
  say(
    'AM61_A_DECLARED_BEND_IS_TWO_ONE_KEY_POSES_WALKED_AT_TIME_0_AND_ITS_INNER_LINK_IS_A_STIMULUS_BY_THE_KEYED_RULE',
    JSON.stringify(anims61) === JSON.stringify(want61) &&
      JSON.stringify(full61.frames) === JSON.stringify([...idle60.frames, { animation: 'stimulus hem +7', times: [0] }, { animation: 'stimulus hem -7', times: [0] }]) &&
      full61.selection.length === 0 &&
      JSON.stringify(sel61.selection) === JSON.stringify(['idle@grid@0', 'stimulus hem +7@explicit@0', 'stimulus hem -7@explicit@0']) &&
      explicitFrameId('a') === 'a@explicit@0' &&
      by61.by.join() === 'hem1' &&
      by61.keyed.join() === 'body' &&
      none61.by.length === 0,
    `animations ${JSON.stringify(anims61).slice(0, 400)}; frames ${JSON.stringify(full61.frames)}; selection with one ${JSON.stringify(sel61.selection)}; by ${JSON.stringify(by61)}; without the declaration ${JSON.stringify(none61)}`,
    'issue #196: each link rotated by +degrees and by -degrees about its joint, both signs measured; at time 0, right after the physics reset, the pose is the declared bend and nothing a constraint does; Spine adds a rotate key to the setup rotation, so the value is the turn',
  );

  // AM62 — the stage: MO05's cloth, refused AUTO_MESH_NO_STIMULUS today, builds with { hem, 2 } declared — three
  // gated builds (the stage's own, the candidate with the stimulus, the reference), the comparison walks the two
  // stimulus frames, and the row echoes the declaration.
  const root62 = temp('auto-stimulus');
  try {
    const run62 = motionStage(join(root62, 'declared'), still60({ chain: 'hem', degrees: 2 }));
    const row62 = run62.rows.find((r) => r.part === 'cloth');
    const echo62 = row62 !== undefined && 'stimulus' in row62 ? JSON.stringify(row62.stimulus) : 'absent';
    const want62 = JSON.stringify([{ chain: 'hem', degrees: 2, links: ['hem0', 'hem1'], animations: ['stimulus hem +2', 'stimulus hem -2'] }]);
    const report62 = row62 !== undefined && 'motion_report' in row62 ? (row62.motion_report as { candidates: Array<{ motion: { schedule: { walked: Array<{ id: string; role: string }> } } }> }) : null;
    const walked62 = report62?.candidates[0]?.motion.schedule.walked.filter((f) => f.id.startsWith('stimulus ')) ?? [];
    const written62 = existsSync(join(run62.out, 'motion.json')) ? readFileSync(join(run62.out, 'motion.json'), 'utf8') : '';
    say(
      'AM62_A_PART_NO_IDLE_KEY_DEFORMS_BUILDS_WITH_A_DECLARED_STIMULUS_WALKED_IN_BOTH_BUILDS_AND_ECHOED_IN_ITS_ROW',
      run62.e === null &&
        run62.builds.length === 3 &&
        run62.builds.every((b) => b.model !== null) &&
        echo62 === want62 &&
        JSON.stringify(walked62.map((f) => [f.id, f.role])) === JSON.stringify([['stimulus hem +2@explicit@0', 'held-out'], ['stimulus hem -2@explicit@0', 'held-out']]) &&
        written62 !== '' &&
        !written62.includes('stimulus'),
      `${run62.e === null ? 'built' : run62.e.problems.map(problemLine).join('; ').slice(0, 1500)}; builds ${run62.builds.length}; row ${echo62}; walked ${JSON.stringify(walked62)}; written motion.json ${written62.includes('stimulus') ? 'CARRIES the stimulus' : 'carries no stimulus'}`,
      'issue #196: the declared poses are measured exactly as keyed ones are — the same comparison, the same bound — in builds that carry them, while the motion the stage writes carries none',
    );

    // AM63 — the refusal: without the declaration the part is refused before any reference is compiled, and the refusal
    // says which bones had no motion against each other and names the field to declare.
    const run63 = motionStage(join(root62, 'absent'), still60());
    const p63 = run63.e?.problems.find((q) => q.code === 'AUTO_MESH_NO_STIMULUS');
    say(
      'AM63_AUTO_MESH_NO_STIMULUS_NAMES_THE_BONES_WITH_NO_MOTION_AND_THE_STIMULUS_FIELD_TO_DECLARE',
      p63 !== undefined &&
        p63.object === 'config.meshes.cloth.auto' &&
        p63.detail.includes('the bones [hem0, hem1] have no motion against each other') &&
        p63.detail.includes('Declare config.meshes.cloth.auto.stimulus ({ "chain", "degrees" }: a chain its segments name: hem;') &&
        run63.builds.length === 1,
      `${p63 === undefined ? 'not refused' : problemLine(p63).slice(0, 1500)}; builds ${run63.builds.length}`,
      'issue #196: a refusal the author can act on names the field that resolves it; missing stimulus is still not a PASS',
    );

    // AM64 — issue #280: a source that inverts under its own declared stimulus. The cloth's hem bent 150 degrees flips
    // a triangle of the unreduced source itself (MQ_INVERSION is an absolute count, so the source against itself reads
    // it), so no replayed step can pass and no search runs. The one FAIL line says so: the source, the stimulus by its
    // animation's name, the row and its value, the remedy; and the replay line names the stimulus, not "the grid
    // frames". At 90 degrees the source holds and the search runs (its refusal is the reduction's, MO23's words).
    const run64 = motionStage(join(root62, 'inverts'), still60({ chain: 'hem', degrees: 150 }));
    const fails64 = (run64.e?.problems ?? []).filter((q) => q.code === 'AUTO_MESH_MOTION');
    const line64 = fails64.length === 1 ? problemLine(fails64[0]) : '';
    const replay64 = run64.log.filter((l) => l.includes('replay "cloth"'));
    const run64b = motionStage(join(root62, 'holds'), still60({ chain: 'hem', degrees: 90 }));
    const line64b = (run64b.e?.problems ?? []).filter((q) => q.code === 'AUTO_MESH_MOTION').map(problemLine).join(' | ');
    say(
      'AM64_A_SOURCE_THAT_FAILS_ITSELF_AT_A_STIMULUS_IS_REFUSED_IN_ONE_LINE_NAMING_THE_SOURCE_THE_STIMULUS_AND_THE_ROW',
      run64.e !== null &&
        run64.e.problems.length === 1 &&
        fails64.length === 1 &&
        fails64[0].object === 'config.meshes.cloth.auto' &&
        fails64[0].detail.startsWith('the unreduced source itself fails at stimulus hem +150 (MQ_INVERSION 1 against <= 0), so no replayed step can pass — change the source (its spacing or its outline) or lower the stimulus. ') &&
        !line64.includes('grid frames') &&
        replay64.length === 1 &&
        replay64[0].trim() === 'replay "cloth": the unreduced source is not accepted against itself at stimulus hem +150; no search runs' &&
        run64b.e !== null &&
        !line64b.includes('the unreduced source itself fails') &&
        line64b.includes('a bisection over the removal steps'),
      `150 degrees: ${run64.e === null ? 'built' : run64.e.problems.map(problemLine).join(' | ').slice(0, 900)}; replay line(s) ${JSON.stringify(replay64.map((l) => l.trim()))}; 90 degrees: ${line64b.slice(0, 300)}`,
      "issue #280: on the trailer's hair_long the source itself flipped 7 triangles at tail_l -10, and the FAIL line pointed at the reduction while the reason sat five lines up, said to be on \"the grid frames\"; the refusal now carries the reason, where it was read and what to change",
    );
  } finally {
    rmSync(root62, { recursive: true, force: true });
  }
}
