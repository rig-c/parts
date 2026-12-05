import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  assemblyConfigChanges, assemblyConfigReading, assemblyProjectionProblems, projectAssemblyConfig,
  refuseStaleAssembly,
} from '../../src/assembly-reading.ts';
import { writePng } from '../../src/raster/png.ts';
import { runPartsCheckChecks } from '../../fixtures/parts_check_checks.ts';
import { runSourceCoverChecks } from '../../fixtures/source_cover_checks.ts';
import { runHiddenExtentChecks } from '../../fixtures/hidden_extent.ts';
import { runOccluderConfigChecks, runOccluderCopyChecks } from '../../tools/check_occluders.ts';
import { runCropEdgeChecks } from '../../fixtures/crop_edge_checks.ts';
import { runDiffComponentChecks } from '../../tools/check_diffcomponents.ts';
import { runDiffDraftChecks } from '../../tools/check_diffdrafts.ts';
import { runPaintingEdgeChecks } from '../../tools/check_painting_edges.ts';
import { runGroundUnitChecks } from '../../tools/check_ground.ts';
import { runPinholeChecks } from '../../tools/check_pinholes.ts';
import { runRegionToleranceBindingChecks } from '../../tools/check_take_region.ts';
import { runRequirementsNamedChecks } from '../../tools/check_requirements_named.ts';
import { runPartVisibilityChecks, runSourceOverlapChecks } from '../../tools/check_part_visibility.ts';
import { counter, section } from '../support.ts';
import { runPaintingExtensionChecks } from '../../tools/check_painting_extension.ts';
import {
  softTrailBounds, cleanedOccluderFixture, softOccluderFixture, softTrailDiff, yieldLimbCoverFixture,
  SOFT_SKIN,
} from '../../fixtures/soft_occluder.ts';
import { runYieldContourChecks } from '../../tools/check_yield_contour.ts';
import { yieldRimFixture, rimCount, rimPixel } from '../../fixtures/yield_rim.ts';
import {
  AUTOMATIC_WRITERS as AW817, EXCLUDED_PIXEL, NOT_OVERRIDDEN_PIXEL, STAGE_MAP_FILE, type PartStageMap,
  type StageMap, compactValueBaseline, pixelProvenance, provenanceAddsUp, provenanceLines,
} from '../../src/provenance.ts';
import { RUN_STAMP_FILE, RUN_STAMP_SPEC, type RunStamp } from '../../src/runstamp.ts';
import {
  assembleConfig, paint, AUTHOR_PART, authorFullLayers, authorPlan, C, EXPECTED_PARTS,
  EXPECTED_HEADWEAR_NOTE, EXPECTED_PROPOSAL, EXPECTED_UNPLANNED_NOTES, FULL_LAYERS, FRAMED_FULL,
  FRAMED_HEAD, FRAMED_PLAN, flatPainting, framedPainting, HEAD_BOX, HEM_BAND, HEM_BOX, HEM_BOX_PX,
  HEM_FULL, HEM_PLAN, hemPainting, HEAD_LAYERS, LANDSCAPE_EXPECTED_PARTS, LANDSCAPE_FULL_LAYERS,
  LANDSCAPE_H, LANDSCAPE_PAD_TOP, landscapePainting, PLAN, RESOLUTION, RIG_SCALE, SOURCE_SIDE,
  STRIP_EXPECTED, STRIP_FULL, STRIP_PLAN, BAND_FULL_LAYERS, BAND_PX, DRIFT_BODY, DRIFT_FULL, DRIFT_HEAD,
  DRIFT_PLAN, DRIFT_SCATTER_FULL, DRIFT_SCATTER_PX, HEADWEAR_BODY, NAVY, OVERLAP_EXPECTED, OVERLAP_FULL,
  OVERLAP_PLAN, OVERLAP_SHARED, TAIL_BODY, TAIL_FULL_LAYERS, TAIL_HEAD_LAYERS, TAIL_UNCOVERED_ERROR_PX,
  writeAssembleFixture, writeRun, Z, LIMB_FULL, LIMB_PLAN, LIMB_BONES, LIMBS, limbConfig,
  MERGED_ARM_EXPECTED_MUTANT_PARTS, MERGED_ARM_EXPECTED_SPLIT_PARTS, MERGED_ARM_KEY_SKELETON,
  MERGED_ARM_REFUSED_FULL, MERGED_ARM_SPLIT_FULL, HOLLOW_HEAD_EXPECTED, HOLLOW_HEAD_FULL,
  HOLLOW_HEAD_LAYERS, MISSING_FACE_HEAD_LAYERS, type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import {
  assignOverlappingHands, capBox, featherWeight, type JointLine, jointLine, limbWidth, nearestLimb,
  pastJoint, segmentOf,
} from '../../src/limbs.ts';
import { assembleStage, driftShare, fringeLines, readRigInputs } from '../../src/build.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import {
  ARTIST_PATCH, ARTIST_PLAN, ARTIST_PORTRAIT_SHIFT, ARTIST_PORTRAIT_W, ARTIST_SIDE, artistCanvas,
  artistConfig, artistLayers, EYE as ARTIST_EYE, writeArtistFixture,
} from '../../fixtures/artist.ts';
import {
  assemble, type AssembleInput, belowCrop, checkGeometry, cleanGhosts, DEFAULT_PROJECT_RULE,
  DEFAULT_SEAM_RULE, drawOrder, driftLine, ERROR_LIMIT as ASSEMBLE_ERROR_LIMIT, FIGURE_MASK_FILE,
  figureMaskLines, figureSilhouette, figuresLine, growRim, holeLines, HOLES_LISTED, layerToRig,
  placeLayer, MAP_MISMATCHED, MAP_UNCOVERED, measureRecomposite, type PlacedPart, PROJECT_RULES,
  planRanks, projectSource, proposeFields, proposePlan, pushBackFringe, runLayers, recomposite,
  recompositeErrorMap, SEAM_LIMIT, SEAM_RULES, scenePhrase, seamCandidates, seamOverride, type SeamRule,
  sourceInRig, cutBand, pixelsInPolygon, stageFields, uncoveredLine, visibilityCounts, proposeSinglePlan,
  SINGLE_RUN_FACE_TAGS, padSingleRun, singleRunHeadBox, softOcclusionLine,
} from '../../src/assemble.ts';
import { holesLine } from '../../src/check.ts';
import {
  ANIMATIONS_FROM_SPEC, type BoneEntry, CONFIG_REQUIRES, type ConfigDoor, type Cut, type Extend,
  type Limb, loadEarlyConfig, type Patch, type PlanEntry, parseConfig, parseEarlyConfig,
  turnMovingPartPair,
} from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import {
  exportLayers, type Layer, type LayerSet, readLayers, readPsdLayers, readWrapperLayers,
} from '../../src/layers.ts';
import { type PartRecord, readParts, serializeParts, tagOf, writeParts } from '../../src/parts.ts';
import {
  connectedComponents, crop, decodePngBytes, dilate, encodePngBytes, type Mask, newMask, newRaster,
  type Raster, readPng,
} from '../../src/raster/index.ts';
import {
  checkProposal, lint, lintLine, PartSet, type Proposal, propose, proposeWithBasis, serializeProposal,
  draftTurn, EYE_GROUP_TAGS, withTurn,
} from '../../src/propose.ts';
import { basisFile, checkBasis, serializeBasis } from '../../src/diagnostics.ts';
import { KEYPOINTS_SPACE, KEYPOINTS_SPEC, parseKeypoints, toRigJoints } from '../../src/keypoints.ts';
import { rigJsonText } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { AUTHOR_NO_ROLE, authorLayerLine, readLayerTag } from '../../src/tags.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

/**
 * Where docs/AUTHORING.md §4's table of loaders disagrees with
 * `CONFIG_REQUIRES`: a loader with no row, a row for no loader, or a row whose
 * "requires" cell is not that loader's fields in order. Empty is agreement.
 */
function doorTableFaults(guide: string): string[] {
  const lines = guide.split('\n');
  const head = lines.findIndex((l) => /^\| loader \| steps \| requires \|/.test(l));
  if (head < 0) return ['docs/AUTHORING.md has no "| loader | steps | requires |" table'];
  const rows = new Map<string, string[]>();
  for (const l of lines.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    rows.set(cells[0].replace(/`/g, ''), [...(cells[2] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  }
  const faults: string[] = [];
  for (const [door, fields] of Object.entries(CONFIG_REQUIRES) as Array<[ConfigDoor, readonly string[]]>) {
    const row = rows.get(door);
    if (row === undefined) faults.push(`no row for the ${door} loader`);
    else if (row.join(',') !== fields.join(',')) faults.push(`the ${door} row requires [${row.join(', ')}]; the loader requires [${fields.join(', ')}]`);
  }
  for (const door of rows.keys()) if (!(door in CONFIG_REQUIRES)) faults.push(`a row for "${door}", which is no loader`);
  return faults;
}

/**
 * Issue #349: limbs cut at their joints, on {@link LIMB_FULL} (fixtures/assemble_fixture.ts). By hand:
 *
 * - The arm (`arm`, 320 px): the elbow line is y = 30 (axis (0, 1): the upper and lower bones both point down), so
 *   y 10..29 is the upper arm, 6 x 20 = 120 px, and y 30..49 the forearm, 200 px. The width: the art within half a
 *   pixel of the line is rows 29 (x 12..17) and 30 (x 10..19), read along x from the joint's 15: -4.5 .. 4.5, so 10 px,
 *   radius 5. The cap's box: x ceil(9.5) = 10 .. floor(19.5) = 19, y ceil(24.5) = 25 .. floor(34.5) = 34, 10x10 at
 *   10,25. Its pixels on the upper side (centre y <= 30, rows 25..29), within 5 of (15, 30): row 25 (dy -4.5) |dx| <=
 *   2.18, 4 px; row 26 (-3.5) |dx| <= 3.57, 8; row 27 (-2.5) <= 4.33, 8; rows 28 and 29 (-1.5, -0.5) <= 4.77 and 4.97,
 *   10 each: 40 px. On the upper arm's art (|dx| <= 2.5): 4 + 6 + 6 + 6 + 6 = 28 from the layer, 12 missing — x 10, 11
 *   and 18, 19, past the upper arm's outline, 1 + 1 + 2 + 2 on each side (rows 26..29; issue #557: `short_px` left 6,
 *   right 6, left being x below the joint's 15, across the downward axis at or above 0).
 * - The legs (`legs`, 640 px): each pixel goes to the nearer polyline (x 34 or x 48), so each leg is 320 px, split at
 *   y = 30: 160 + 160. The knee's width: 8 px, radius 4, box x ceil(29.5) = 30 .. 37, y 26..33: [30, 26, 8, 8]; its
 *   upper-side pixels within 4: rows 26..29 at dy -3.5, -2.5, -1.5, -0.5 hold |dx| <= 1.94, 3.12, 3.71, 3.97: 4 + 6 +
 *   8 + 8 = 26, every one on the thigh's art (|dx| <= 3.5): 26 from the layer, none missing.
 * - The shoes (`shoes`, 100 px): each to the nearer leg, 50 + 50, not cut (a segment of another part than the one
 *   above). The ankle's width reads both parts: row 49 (legwear, -3.5 .. 3.5) and row 50 (footwear, -4.5 .. 4.5), so
 *   10 px, radius 5, box [29, 45, 10, 10] (right) and [43, 45, 10, 10] (left); the 40 upper-side pixels (as the
 *   elbow's) lie on rows 45..49, where the footwear has no pixel: 0 from the layer — the shoe starts below the ankle
 *   line, as on the exam-01 painting. Issue #557: the half-disc takes the upper segment's pixels where the lower's layer
 *   has none, so the shin's art there (|dx| <= 3.5: rows 45..49 give 4 + 8 + 8 + 8 + 8) is 36 from "shin_r", and the 4
 *   past the shin's outline (x 29 and 38 on rows 48, 49) stay missing, 2 on each side.
 * - Draw order: the plan is legs, shoes, arm; the legs' limbs stand at legs' place, lowest segment first (foot, shin,
 *   thigh; right leg then left), shoes leaves the order, and the arm's at arm's place: forearm, then upper arm.
 */
function runLimbCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<AssembleSuiteDependencies, 'buildRig' | 'codes' | 'readPartSet' | 'refusals' | 'temp' | 'withoutAssemblyConfig'>,
): void {
  const { codes, refusals, temp } = dependencies;
  const root = temp('assemble-limbs');
  try {
    const stage = (label: string, cfg: Record<string, unknown>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
      const d = join(root, label);
      writeRun(join(d, 'full'), LIMB_FULL);
      writeRun(join(d, 'head'), FRAMED_HEAD);
      writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
      for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
      writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const lines: string[] = [];
      const out = join(d, 'out');
      const r = assembleStage(
        { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      return { r, lines };
    };
    const refusedBy = (label: string, cfg: Record<string, unknown>, files: Record<string, Uint8Array> = {}): string => {
      try {
        stage(label, cfg, files);
        return 'assembles';
      } catch (err) {
        if (!(err instanceof PartsError)) throw err;
        return err.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      }
    };
    // The geometry by itself, on the numbers above.
    const elbow = jointLine([15, 10], [15, 30], [15, 50]);
    const bent = jointLine([0, 0], [10, 0], [10, 10]);
    const folded = jointLine([0, 0], [10, 0], [0, 0]);
    const armArt = (x: number, y: number): boolean => (y >= 10 && y < 30 && x >= 12 && x < 18) || (y >= 30 && y < 50 && x >= 10 && x < 20);
    const width = elbow === null ? null : limbWidth(elbow, armArt, [0, 0, 63, 63]);
    const offArt = limbWidth({ at: [40, 30], axis: [0, 1] }, armArt, [0, 0, 63, 63]);
    const lines2 = [elbow, jointLine([15, 30], [15, 40], null)];
    const unitOk = (q: JointLine | null, x: number, y: number): boolean => q !== null && Math.abs(q.axis[0] - x) < 1e-12 && Math.abs(q.axis[1] - y) < 1e-12;
    say(
      'AS234_A_JOINT_LINE_IS_THE_BISECTOR_THROUGH_THE_LOWER_BONE_S_ORIGIN_AND_THE_WIDTH_IS_THE_RUN_OF_ART_ALONG_IT',
      unitOk(elbow, 0, 1) &&
        unitOk(bent, Math.SQRT1_2, Math.SQRT1_2) &&
        folded === null &&
        elbow !== null &&
        !pastJoint(elbow, 15, 29) &&
        pastJoint(elbow, 15, 30) &&
        segmentOf([null, ...lines2], 0, 1, 15, 29) === 0 &&
        segmentOf([null, ...lines2], 0, 1, 15, 31) === 1 &&
        nearestLimb([[[34, 10], [34, 50]], [[48, 10], [48, 50]]], 40, 20) === 0 &&
        nearestLimb([[[34, 10], [34, 50]], [[48, 10], [48, 50]]], 41, 20) === 1 &&
        width === 10 &&
        offArt === null &&
        capBox([15, 30], 5).join(',') === '10,25,10,10',
      `straight elbow axis ${JSON.stringify(elbow?.axis)}; a right-angle bend ${JSON.stringify(bent?.axis)} (the bisector); folded back ${JSON.stringify(folded)}; row 29 past the elbow line ${elbow === null ? '?' : pastJoint(elbow, 15, 29)}, row 30 ${elbow === null ? '?' : pastJoint(elbow, 15, 30)}; x 40 (centre 40.5, 6.5 and 7.5 from the two legs) to limb ${nearestLimb([[[34, 10], [34, 50]], [[48, 10], [48, 50]]], 40, 20)}, x 41 (7.5, 6.5) to ${nearestLimb([[[34, 10], [34, 50]], [[48, 10], [48, 50]]], 41, 20)}; the arm's width at the elbow ${width} (by hand 10), off the art ${offArt}; the cap box ${capBox([15, 30], 5).join(',')} (by hand 10,25,10,10)`,
      'issue #349: the cut is arithmetic on the declared bones — the line through the joint across the limb, a pixel on it kept above, each pixel to the nearer limb, and the cap sized by the limb\'s own width there — so each figure is one a hand can check, and a joint off the art has no width rather than a guessed one',
    );

    const green = stage('green', limbConfig());
    const rec = (n: string): PartRecord | undefined => green.r.parts.parts.find((q) => q.name === n);
    say('AS817_REAL_LIMB_SPLIT_AND_CAP_VALUE_LINEAGE',
      rec('upperarm_r')?.provenance?.unchanged_layer_px === 120 && rec('forearm_r')?.provenance?.unchanged_layer_px === 228 &&
      rec('foot_r')?.provenance?.automatic.find(e => e.stage === 'limbCap')?.px === 36 &&
      green.r.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) && !p.provenance.automatic.some(e => e.stage === 'unattributed')),
      JSON.stringify(green.r.parts.parts.map(p => ({ name: p.name, ...p.provenance }))),
      'the real split copies 120 upper-arm and 228 lower-arm/cap pixels unchanged from one layer; the footwear layer has no art in the 36 shin-copy cap pixels, so those values are limbCap, not limbSplit');
    const wantLines = [
      '  limb cut: "arm" opaque 320 = "upperarm_r" 120 + "forearm_r" 200',
      '  limb cap: "arm_r" joint "elbow" at [15, 30], on "forearm_r": a disc of radius 5 px (the limb 10 px across the joint line), box [10, 25, 10, 10] — on the upper side of the line 28 px from the layer, 12 px missing — the layer has no pixel there (hidden in the painting, or past the limb\'s outline), and the tool invents none: paint them into a 10x10 image whose pixel (i, j) is rig pixel (10 + i, 25 + j), and name it in the segment\'s "cap"',
      '  limb cut: "legs" opaque 640 = "thigh_r" 160 + "shin_r" 160 + "thigh_l" 160 + "shin_l" 160',
      '  limb cap: "leg_r" joint "knee" at [34, 30], on "shin_r": a disc of radius 4 px (the limb 8 px across the joint line), box [30, 26, 8, 8] — on the upper side of the line 26 px from the layer, none missing',
      '  limb cap: "leg_l" joint "knee" at [48, 30], on "shin_l": a disc of radius 4 px (the limb 8 px across the joint line), box [44, 26, 8, 8] — on the upper side of the line 26 px from the layer, none missing',
      '  limb cut: "shoes" opaque 100 = "foot_r" 50 + "foot_l" 50',
      '  limb cap: "leg_r" joint "ankle" at [34, 50], on "foot_r": a disc of radius 5 px (the limb 10 px across the joint line), box [29, 45, 10, 10] — on the upper side of the line 0 px from the layer, 36 px from "shin_r", 4 px missing — the layer has no pixel there (hidden in the painting, or past the limb\'s outline), and the tool invents none: paint them into a 10x10 image whose pixel (i, j) is rig pixel (29 + i, 45 + j), and name it in the segment\'s "cap"',
      '  limb cap: "leg_l" joint "ankle" at [48, 50], on "foot_l": a disc of radius 5 px (the limb 10 px across the joint line), box [43, 45, 10, 10] — on the upper side of the line 0 px from the layer, 36 px from "shin_l", 4 px missing — the layer has no pixel there (hidden in the painting, or past the limb\'s outline), and the tool invents none: paint them into a 10x10 image whose pixel (i, j) is rig pixel (43 + i, 45 + j), and name it in the segment\'s "cap"',
    ];
    const gotLines = green.lines.filter((l) => l.startsWith('  limb '));
    const order = green.r.parts.parts.map((q) => q.name).join(',');
    const fore = rec('forearm_r');
    say(
      'AS235_A_DECLARED_LIMB_IS_CUT_AT_ITS_JOINTS_EACH_LOWER_PART_CARRIES_ITS_COUNTED_CAP_AND_THE_UPPER_IS_DRAWN_OVER_IT',
      gotLines.join('\n') === wantLines.join('\n') &&
        order === 'foot_r,shin_r,thigh_r,foot_l,shin_l,thigh_l,forearm_r,upperarm_r' &&
        rec('upperarm_r')?.opaque_px === 120 &&
        fore?.opaque_px === 228 &&
        [fore?.x, fore?.y, fore?.w, fore?.h].join(',') === '10,25,10,25' &&
        JSON.stringify(fore?.limb) === '{"name":"arm_r","segment":1,"of":"arm","bone":"sleeve_r1","joint":"elbow","cap":{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":28,"missing_px":12,"short_px":{"left":6,"right":6}}}' &&
        JSON.stringify(rec('upperarm_r')?.limb) === '{"name":"arm_r","segment":0,"of":"arm","bone":"sleeve_r0"}' &&
        rec('foot_r')?.from === 'full:footwear' &&
        rec('arm') === undefined &&
        rec('legs') === undefined &&
        rec('shoes') === undefined &&
        serializeParts(readParts(join(root, 'green', 'out', 'parts.json'))) === serializeParts(green.r.parts),
      `${gotLines.join(gotLines.join('\n') === wantLines.join('\n') ? ' / ' : ' / ')}; draw order ${order}; upper arm ${rec('upperarm_r')?.opaque_px} px, forearm ${fore?.opaque_px} px (200 + the cap's 28) at ${[fore?.x, fore?.y, fore?.w, fore?.h].join(',')}; forearm record ${JSON.stringify(fore?.limb)}; the taken parts written: ${['arm', 'legs', 'shoes'].filter((n) => rec(n) !== undefined).join(', ') || 'none'}`,
      'issue #349: a limb is separate parts cut at its joints — the two legs in one legwear layer each with its own cap, which a cut piece could not carry (HQ\'s item 1) — and every cap pixel is counted by where it came from, the missing ones named with the box to paint them into; the upper part is drawn over the lower, and the layers the limbs took are not parts',
    );

    // The cap image: UB over the whole 10x10 box gives the 40 cap pixels from the image (the layer's 28 replaced, the 12 missing filled) — read
    // under the upper arm, where the seam pass (which recolours what the painting shows) does not reach; 9x10 is not
    // the box; all transparent gives none; a path to no file and a file that is no PNG are named by the reader.
    const UB: [number, number, number, number] = [0, 0, 255, 255];
    const png = (w: number, h: number, a: number): Uint8Array => {
      const r = newRaster(w, h);
      for (let q = 0; q < w * h; q++) r.data.set([0, 0, 255, a], q * 4);
      return encodePngBytes(r);
    };
    const withCap = (cap: string): Record<string, unknown> => {
      const limbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
      limbs.arm_r.segments[1].cap = cap;
      return limbConfig(limbs);
    };
    const capped = stage('capped', withCap('elbow.png'), { 'elbow.png': png(10, 10, 255) });
    const cappedLine = capped.lines.find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const cappedRec = capped.r.parts.parts.find((q) => q.name === 'forearm_r');
    const capIm = (capped.r.images.find((q) => q.record.name === 'forearm_r') as PlacedPart).image;
    const at = (x: number, y: number): string => Array.from(capIm.data.subarray(((y - 25) * capIm.width + (x - 10)) * 4, ((y - 25) * capIm.width + (x - 10)) * 4 + 4)).join(',');
    const small = refusedBy('cap-small', withCap('elbow.png'), { 'elbow.png': png(9, 10, 255) });
    const clear = refusedBy('cap-clear', withCap('elbow.png'), { 'elbow.png': png(10, 10, 0) });
    const none = refusedBy('cap-none', withCap('nowhere.png'));
    const notPng = refusedBy('cap-text', withCap('elbow.png'), { 'elbow.png': new TextEncoder().encode('not a png') });
    say(
      'AS236_A_CAP_IMAGE_GIVES_THE_CAP_S_PIXELS_WHERE_IT_IS_NOT_TRANSPARENT_AND_ONE_OF_ANOTHER_SIZE_OR_EMPTY_IS_REFUSED_BY_NAME',
      cappedLine.includes('box [10, 25, 10, 10] — on the upper side of the line 40 px from the cap image, 0 px from the layer, none missing') &&
        JSON.stringify(cappedRec?.limb?.cap) === '{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":0,"image_px":40,"missing_px":0}' &&
        at(12, 29) === UB.join(',') &&
        at(15, 25) === UB.join(',') &&
        at(10, 25) === '0,0,0,0' &&
        small.startsWith('ASSEMBLE_LIMB_CAP_SIZE config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cap: elbow.png is 9x10; the cap\'s box is 10x10 at 10,25') &&
        clear.startsWith('ASSEMBLE_LIMB_CAP_EMPTY config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cap: elbow.png is transparent over every one of the cap\'s pixels') &&
        none.startsWith('ASSEMBLE_LIMB_CAP_PRESENT config.limbs.arm_r.segments[1].cap (part "forearm_r"): names ') &&
        notPng.startsWith('ASSEMBLE_LIMB_CAP_DECODES config.limbs.arm_r.segments[1].cap (part "forearm_r"): '),
      `with a 10x10 UB image: ${cappedLine.slice(cappedLine.indexOf('box'))}; rig (12, 29) ${at(12, 29)} and (15, 25) ${at(15, 25)}, under the upper arm, (10, 25) ${at(10, 25)} (outside the disc); 9x10 -> ${small.slice(0, 160)}; transparent -> ${clear.slice(0, 140)}; no file -> ${none.slice(0, 110)}; not a PNG -> ${notPng.slice(0, 100)}`,
      'issue #349 (HQ\'s item 3): the cap is a primitive that takes supplied art — the missing pixels are painted outside the tool and named in the config, and an image painted over the whole cap replaces the layer\'s copy of the limb\'s outline with art that has none. The tool still invents nothing: an image of the wrong size, or one that gives nothing, is refused with the box it must be',
    );

    // AS490 — issue #579: cap_shape "ball" on the fully painted forearm. The UB image over the whole box gives the
    // upper half's 40 pixels, as under "disc"; below the line the forearm paints every pixel of the disc (x 10..19), so
    // the ball writes none and keeps them all, the layer's colour C where the image is UB. An image opaque on the lower
    // rows only (y 30..34) gives no pixel the cap takes, and is refused by name with the ball's reading; the same image
    // under "disc" is the existing refusal's mutant.
    const withBall = (shape: string, cap: string): Record<string, unknown> => {
      const limbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
      Object.assign(limbs.arm_r.segments[1], { cap, cap_shape: shape });
      return limbConfig(limbs);
    };
    const lowerOnly = (): Uint8Array => {
      const r = newRaster(10, 10);
      for (let q = 50; q < 100; q++) r.data.set(UB, q * 4);
      return encodePngBytes(r);
    };
    let ballLower = 0;
    for (let y = 30; y < 35; y++) for (let x = 10; x < 20; x++) if ((x + 0.5 - 15) ** 2 + (y + 0.5 - 30) ** 2 <= 25) ballLower++;
    const balled = stage('ball-full', withBall('ball', 'elbow.png'), { 'elbow.png': png(10, 10, 255) });
    const balledRec = balled.r.parts.parts.find((q) => q.name === 'forearm_r');
    const ballIm = (balled.r.images.find((q) => q.record.name === 'forearm_r') as PlacedPart).image;
    const ballAt = (x: number, y: number): string => Array.from(ballIm.data.subarray(((y - 25) * ballIm.width + (x - 10)) * 4, ((y - 25) * ballIm.width + (x - 10)) * 4 + 4)).join(',');
    const ballLine = balled.lines.find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const ballEmpty = refusedBy('ball-empty', withBall('ball', 'elbow.png'), { 'elbow.png': lowerOnly() });
    const discEmpty = refusedBy('ball-empty-disc', withBall('disc', 'elbow.png'), { 'elbow.png': lowerOnly() });
    say(
      'AS490_A_BALL_KEEPS_EVERY_PIXEL_THE_LOWER_LAYER_PAINTS_AND_AN_IMAGE_THAT_GIVES_THE_CAP_NOTHING_IS_REFUSED_WITH_THE_BALL_S_READING',
      JSON.stringify(balledRec?.limb?.cap) === `{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":0,"image_px":40,"missing_px":0,"shape":"ball","upper_px":0,"lower_px":0,"lower_kept_px":${ballLower},"lower_missing_px":0}` &&
        ballLower === 40 &&
        ballLine.endsWith(`cap_shape "ball": on the lower side of the line 0 px written into "forearm_r" from the cap image where its layer is transparent (alpha 0), ${ballLower} px left as painted, none missing`) &&
        ballAt(15, 29) === UB.join(',') &&
        ballAt(15, 30) === [...C, 255].join(',') &&
        ballAt(12, 33) === [...C, 255].join(',') &&
        ballEmpty.startsWith('ASSEMBLE_LIMB_CAP_EMPTY config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cap: elbow.png gives none of the cap\'s pixels: it is transparent over the disc\'s upper half and over every pixel of its lower half where "forearm_r"\'s layer is transparent (cap_shape "ball", issue #579)') &&
        discEmpty.startsWith('ASSEMBLE_LIMB_CAP_EMPTY config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cap: elbow.png is transparent over every one of the cap\'s pixels'),
      `ball with the UB image: ${JSON.stringify(balledRec?.limb?.cap)} (by hand ${ballLower} lower-half px, all painted); ${ballLine.slice(ballLine.indexOf('cap_shape "ball": on'))}; rig (15, 29) ${ballAt(15, 29)}, (15, 30) ${ballAt(15, 30)}, (12, 33) ${ballAt(12, 33)}; lower rows only -> ${ballEmpty.slice(0, 220)}; the same under disc -> ${discEmpty.slice(0, 140)}`,
      'issue #579: the ball\'s lower half takes the image only where the lower piece is transparent, so over a forearm painted to its outline it writes nothing and every painted pixel keeps the layer\'s colour though the image is opaque there; an image whose pixels all fall on painted pixels gives the cap nothing, and the refusal says why in the ball\'s terms',
    );

    // A joint off the limb's art has no width: the elbow moved to x 30, 10 px right of the forearm. An upper bone of no
    // length has no direction: sleeve_r with both links at (15, 30). Each is refused by name, and neither assembles.
    const bonesWith = (chain: Record<string, unknown>): Array<Record<string, unknown>> => LIMB_BONES.map((b) => (b.chain === 'sleeve_r' ? chain : b));
    const off = refusedBy('joint-off', limbConfig(LIMBS, bonesWith({ chain: 'sleeve_r', parent: 'hip', points: [[15, 10], [30, 30]], tip: [30, 50] })));
    const flat = refusedBy('joint-flat', limbConfig(LIMBS, bonesWith({ chain: 'sleeve_r', parent: 'hip', points: [[15, 30], [15, 30]], tip: [15, 50] })));
    say(
      'AS237_A_JOINT_OFF_THE_LIMB_S_ART_OR_WITH_NO_AXIS_IS_REFUSED_BY_NAME',
      off.startsWith('ASSEMBLE_LIMB_JOINT_ON_ART config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r"): the joint, "sleeve_r1"\'s origin at [30, 30], lies on none of the limb\'s art within 1 px along its joint line') &&
        flat.startsWith('ASSEMBLE_LIMB_JOINT config.limbs.arm_r.segments[1] (joint "elbow"): has no joint line: "sleeve_r0" at [15, 30] and "sleeve_r1" at [15, 30] ending at [15, 50] stand on one point'),
      `elbow at (30, 30): ${off.slice(0, 200)}; both links at (15, 30): ${flat.slice(0, 200)}`,
      'a cap sized by a width the limb does not have there, or a line with no direction, would be a value the tool made up; the joint is the bone\'s origin, so the bone is what moves',
    );

    // AS478 — issue #517: the refusal says how far off the joint is, on its own line. foot_l moved to (48, 60), 10 px
    // straight below its knee (48, 30): the joint line is y = 60 (pixel rows 59 and 60), and the shoes end at row 54,
    // so the line crosses none of the art. leg_l moved to x 56 instead (links (56, 10), (56, 30), foot_l at (56, 50)):
    // the leg_r polyline is x 34, so leg_l owns the pixels whose centre is past x 45 (x 45 on). The knee's line y = 30
    // (rows 29, 30) meets the legwear x 45..51, its nearest the pixel [51, 29], centre 51.5, 4.5 px from x 56; the
    // ankle's y = 50 (rows 49, 50) meets the legwear to x 51 on row 49 and the shoe to x 52 on row 50: [52, 50], 3.5 px.
    const below = refusedBy('ankle-below', limbConfig(LIMBS, LIMB_BONES.map((b) => (b.name === 'foot_l' ? { ...b, at: [48, 60] } : b))));
    const aside = refusedBy(
      'leg-aside',
      limbConfig(
        LIMBS,
        LIMB_BONES.map((b) => (b.chain === 'leg_l' ? { chain: 'leg_l', parent: 'hip', points: [[56, 10], [56, 30]], tip: [56, 50] } : b.name === 'foot_l' ? { ...b, at: [56, 50] } : b)),
      ),
    );
    const onLine = (code: string, seg: string, at: string, figure: string): string =>
      `${code} config.limbs.leg_l.segments[${seg}: the joint, ${at}, lies on none of the limb's art within 1 px along its joint line (${figure}), so the limb has no width there`;
    say(
      'AS478_A_JOINT_OFF_THE_LIMB_S_ART_IS_REFUSED_WITH_THE_NEAREST_ART_ON_ITS_LINE_OR_THAT_THE_LINE_CROSSES_NONE',
      below.startsWith(onLine('ASSEMBLE_LIMB_JOINT_ON_ART', '2] (joint "ankle", part "foot_l")', '"foot_l"\'s origin at [48, 60]', 'the line crosses none of it')) &&
        !below.includes(' | ') &&
        aside.split(' | ').length === 2 &&
        aside.split(' | ')[0].startsWith(onLine('ASSEMBLE_LIMB_JOINT_ON_ART', '1] (joint "knee", part "shin_l")', '"leg_l1"\'s origin at [56, 30]', 'the nearest of it on that line is the pixel [51, 29], 4.5 px from the joint')) &&
        aside.split(' | ')[1].startsWith(onLine('ASSEMBLE_LIMB_JOINT_ON_ART', '2] (joint "ankle", part "foot_l")', '"foot_l"\'s origin at [56, 50]', 'the nearest of it on that line is the pixel [52, 50], 3.5 px from the joint')),
      `foot_l at (48, 60): ${below.slice(0, 260)}; leg_l at x 56: ${aside.slice(0, 600)}`,
      'issue #517: "lies on none of the limb\'s art" names the rule, not how far; an author who wrote the bone by hand needs the distance to move it by, measured on the line the cap reads and in the pixels assemble owns to the limb',
    );

    // AS239 — issue #359: a hidden-art layer is the cap of a limb segment that names none. `handwear-r:hidden` is UB
    // over x 10..19, y 20..29, the forearm painted on up under the sleeve: the elbow's cap box is [10, 25, 10, 10], so
    // every one of its 40 upper-side pixels comes from the hidden art (AS236's figures for a 10x10 UB file) and the
    // record names the layer. With a cap file named as well, the segment is refused by name.
    const hiddenLimb = (label: string, cfg: Record<string, unknown>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
      const d = join(root, label);
      writeRun(join(d, 'full'), [...LIMB_FULL, { name: 'handwear-r:hidden', depth: null, rects: [{ x0: 10, y0: 20, x1: 20, y1: 30, colour: [0, 0, 255] }] }]);
      writeRun(join(d, 'head'), FRAMED_HEAD);
      writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
      for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
      writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const lines: string[] = [];
      const out = join(d, 'out');
      const r = assembleStage(
        { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      return { r, lines };
    };
    const hl = hiddenLimb('hidden-cap', limbConfig());
    const hlLine = hl.lines.find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const hlRec = hl.r.parts.parts.find((q) => q.name === 'forearm_r');
    const hlRead = readParts(join(root, 'hidden-cap', 'out', 'parts.json')).parts.find((q) => q.name === 'forearm_r');
    const hlBoth = refusals(() => hiddenLimb('hidden-cap-both', withCap('elbow.png'), { 'elbow.png': png(10, 10, 255) }));
    say(
      'AS239_A_HIDDEN_ART_LAYER_IS_THE_CAP_OF_A_LIMB_SEGMENT_THAT_NAMES_NONE_AND_ONE_NAMED_AS_WELL_IS_REFUSED',
      hlLine.includes('box [10, 25, 10, 10] — on the upper side of the line 40 px from the hidden-art layer full:handwear-r:hidden, 0 px from the layer, none missing') &&
        JSON.stringify(hlRec?.limb?.cap) === '{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":0,"image_px":40,"image_layer":"full:handwear-r:hidden","missing_px":0}' &&
        JSON.stringify(hlRead?.limb?.cap) === JSON.stringify(hlRec?.limb?.cap) &&
        hl.lines.includes('  hidden art: full:handwear-r:hidden -> config.limbs.arm_r.segments[1].cap (part "forearm_r")') &&
        hlBoth?.problems.length === 1 &&
        hlBoth.problems[0].code === 'ASSEMBLE_HIDDEN_ONE_SOURCE' &&
        hlBoth.problems[0].object === 'config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cap',
      `${hlLine.slice(hlLine.indexOf('box'))}; record cap ${JSON.stringify(hlRec?.limb?.cap)}, read back ${JSON.stringify(hlRead?.limb?.cap) === JSON.stringify(hlRec?.limb?.cap) ? 'equal' : 'DIFFERENT'}; a cap file as well -> ${codes(hlBoth)}`,
      'issue #359: the forearm under the sleeve is exactly the art #349\'s cap primitive takes, and an artist has it; read from the layer, the record says which layer gave it, and a second source is refused rather than chosen',
    );

    // AS440 — issue #360 (unit B): cap_shape "disc" on the limb fixture. The ankle sits between two layers (legwear,
    // footwear): across its line y = 50 the run is x 29..38 (the shoe's row 50), centres -4.5..4.5 about 34, so the
    // half-width about the joint is 5, half the width, and the box is AS235's [29, 45, 10, 10]. Its 40 upper-side
    // pixels, none in the footwear layer, are taken from the shin's art where the shin has any (x 30..37) — counted
    // below from the definition — and the rest stay missing. The elbow (one layer, the upper arm narrower than the forearm) keeps every figure it had, its
    // 12 missing pixels included: the upper arm has no art there either, and nothing is invented.
    const discAt = (limb: string, i: number): Record<string, unknown> => {
      const limbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
      limbs[limb].segments[i].cap_shape = 'disc';
      if (limb === 'leg_r') limbs.arm_r.segments[1].cap_shape = 'disc';
      return limbConfig(limbs);
    };
    const shaped = stage('disc', discAt('leg_r', 2));
    const sRec = (n: string): PartRecord | undefined => shaped.r.parts.parts.find((q) => q.name === n);
    let shinPx = 0;
    let stillMissing = 0;
    for (let y = 45; y <= 49; y++) {
      for (let x = 29; x <= 38; x++) {
        if ((x + 0.5 - 34) ** 2 + (y + 0.5 - 50) ** 2 > 25) continue;
        if (x >= 30 && x <= 37) shinPx++;
        else stillMissing++;
      }
    }
    const ankle = shaped.lines.find((l) => l.startsWith('  limb cap: "leg_r" joint "ankle"')) ?? '';
    const elbowRec = sRec('forearm_r')?.limb?.cap;
    say(
      'AS440_CAP_SHAPE_DISC_FILLS_A_CAP_BETWEEN_TWO_LAYERS_FROM_THE_UPPER_SEGMENT_S_ART_AND_INVENTS_NO_PIXEL_NEITHER_SEGMENT_HAS',
      ankle ===
        `  limb cap: "leg_r" joint "ankle" at [34, 50], on "foot_r": a disc of radius 5 px (cap_shape "disc": the joint's distance to the nearer side of the limb, 10 px across the joint line), box [29, 45, 10, 10] — on the upper side of the line 0 px from the layer, ${shinPx} px from "shin_r", ${stillMissing} px missing — the layer has no pixel there (hidden in the painting, or past the limb's outline), and the tool invents none: paint them into a 10x10 image whose pixel (i, j) is rig pixel (29 + i, 45 + j), and name it in the segment's "cap"` &&
        shinPx + stillMissing === 40 &&
        sRec('foot_r')?.opaque_px === 50 + shinPx &&
        sRec('foot_l')?.opaque_px === 50 + shinPx &&
        JSON.stringify(elbowRec) === '{"at":[15,30],"width":10,"radius":5,"box":[10,25,10,10],"layer_px":28,"missing_px":12,"short_px":{"left":6,"right":6},"shape":"disc","upper_px":0}' &&
        serializeParts(readParts(join(root, 'disc', 'out', 'parts.json'))) === serializeParts(shaped.r.parts),
      `${ankle.slice(ankle.indexOf('—'))}; by hand ${shinPx} from the shin, ${stillMissing} missing; foot_r ${sRec('foot_r')?.opaque_px} px (50 + ${shinPx}), foot_l ${sRec('foot_l')?.opaque_px} (the half-disc fills from the shin too, issue #557); the elbow ${JSON.stringify(elbowRec)}`,
      'issue #360 item 12: the disc is derived and filled from the art — the shin painted down to the ankle is what the shoe\'s cap shows when the foot turns — and where neither segment has art the pixel stays missing and named, as #349\'s cap leaves it',
    );

    // AS441 — the half-width about a joint on the edge of the art: the arm's chain moved to x 10, the forearm's left
    // edge. Across y = 30 the run is x 10..19, its centres 0.5..9.5 from x 10 on one side: 0 px the near way, 10 the far way. The plain cap
    // (half the width) assembles; the disc has no half-width and is refused by name.
    const edgeBones = LIMB_BONES.map((b) => (b.chain === 'sleeve_r' ? { chain: 'sleeve_r', parent: 'hip', points: [[10, 10], [10, 30]], tip: [10, 50] } : b));
    const edgeLimbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
    edgeLimbs.arm_r.segments[1].cap_shape = 'disc';
    const edgePlain = refusedBy('edge-plain', limbConfig(LIMBS, edgeBones));
    const edgeDisc = refusedBy('edge-disc', limbConfig(edgeLimbs, edgeBones));
    say(
      'AS441_CAP_SHAPE_DISC_ON_A_JOINT_AT_THE_EDGE_OF_THE_ART_IS_REFUSED_BY_NAME_WHERE_THE_PLAIN_CAP_ASSEMBLES',
      edgePlain === 'assembles' &&
        edgeDisc ===
          'ASSEMBLE_LIMB_JOINT_ON_ART config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r"): the joint, "sleeve_r1"\'s origin at [10, 30], lies on the edge of the limb\'s art along its joint line — the run of art reaches 0 px from it one way and 10 px the other — so cap_shape "disc" has no half-width about it; a bone origin inside the limb\'s art is required — move the bone onto the joint',
      `plain: ${edgePlain}; disc: ${edgeDisc.slice(0, 240)}`,
      'a disc of no radius would be a cap of no pixel the tool reported as a cap; the half-width is measured, and a measurement of nothing is refused rather than rounded up',
    );

    // AS442 — edge "feather" on the elbow. The forearm holds alpha 255 over its own rows (x 10..19, y 30..49) and the
    // cap's 28 layer pixels (x 12..17, centres within 5 of (15, 30)); the nearest centre it does not hold is (11.5,
    // 29.5) or (18.5, 29.5), sqrt(3.5² + 0.5²) from the joint, so the band is that less sqrt(2), to 3 places. Each
    // upper-arm pixel within it above the line takes alpha floor(255 * -along / sqrt(band² - across²) + 0.5).
    const featherCfg = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
    featherCfg.arm_r.segments[1].edge = 'feather';
    const feathered = stage('feather', limbConfig(featherCfg));
    const fRec = feathered.r.parts.parts.find((q) => q.name === 'forearm_r')?.limb?.cap;
    const bandR = pyRound(Math.sqrt(3.5 ** 2 + 0.5 ** 2) - Math.SQRT2, 3);
    const wantAlpha = new Map<string, number>();
    for (let y = 25; y <= 29; y++) {
      for (let x = 12; x <= 17; x++) {
        const along = y + 0.5 - 30;
        const across = -(x + 0.5 - 15);
        if (across ** 2 + along ** 2 > bandR * bandR) continue;
        const a = Math.floor(255 * Math.max(0, Math.min(1, -along / Math.sqrt(bandR * bandR - across * across))) + 0.5);
        if (a !== 255) wantAlpha.set(`${x},${y}`, a);
      }
    }
    const upperIm = feathered.r.images.find((q) => q.record.name === 'upperarm_r') as PlacedPart;
    const upperRec = upperIm.record;
    const gotAlpha = new Map<string, number>();
    for (let y = 0; y < upperIm.image.height; y++) {
      for (let x = 0; x < upperIm.image.width; x++) {
        const a = upperIm.image.data[(y * upperIm.image.width + x) * 4 + 3];
        if (a !== 255 && a !== 0) gotAlpha.set(`${x + upperRec.x},${y + upperRec.y}`, a);
      }
    }
    const sameAlpha = [...wantAlpha].filter(([, a]) => a > 0).every(([k, a]) => gotAlpha.get(k) === a) && [...gotAlpha].every(([k, a]) => wantAlpha.get(k) === a);
    say('AS817_REAL_LIMB_FEATHER_CHANGES_ONLY_DERIVED_ALPHA_PIXELS',
      upperRec.provenance?.automatic.find(e => e.stage === 'limbFeather')?.px === [...wantAlpha.values()].filter(a => a > 8).length &&
      provenanceAddsUp(upperRec.provenance!, upperRec.opaque_px),
      `value ${JSON.stringify(upperRec.provenance)}; independently derived surviving changed alphas ${[...wantAlpha.values()].filter(a => a > 8).length}`,
      'AS442 derives every changed alpha from the feather formula; actual hook coverage must agree, not a fabricated writer-ID vector');
    const recompositeOf = (label: string): string => readFileSync(join(root, label, 'out', 'recomposite_rig.png')).toString('base64');
    say(
      'AS442_EDGE_FEATHER_FADES_THE_UPPER_PART_ACROSS_THE_DISC_THE_LOWER_COVERS_AT_EVERY_TURN_AND_THE_REST_COMPOSITE_KEEPS_ITS_BYTES',
      fRec?.edge === 'feather' &&
        fRec.feather_radius === bandR &&
        fRec.feathered_px === wantAlpha.size &&
        sameAlpha &&
        feathered.lines.some((l) => l.endsWith(`; edge "feather": ${wantAlpha.size} px of "upperarm_r" faded across the ${bandR} px about the joint that "forearm_r" covers at every turn`)) &&
        recompositeOf('feather') === recompositeOf('green'),
      `band ${fRec?.feather_radius} px (by hand ${bandR}), ${fRec?.feathered_px} px faded (by hand ${wantAlpha.size}: ${[...wantAlpha].map(([k, a]) => `(${k}) ${a}`).join(', ')}); the upper arm's alphas ${sameAlpha ? 'as derived' : `GOT ${[...gotAlpha].map(([k, a]) => `(${k}) ${a}`).join(', ')}`}; the recomposite against the plain build: ${recompositeOf('feather') === recompositeOf('green') ? 'the same bytes' : 'DIFFERENT'}`,
      'issue #360 item 9: the band fades only over art the forearm holds opaque at any angle — here the elbow\'s cap, narrowed by its 12 missing pixels to the disc they leave whole — so the rest pose composites to the hard cut\'s bytes, and the fade is the definition\'s, pixel by pixel',
    );

    // AS443 — neither field set is the plain cut: the green build (AS235's figures, byte for byte), and the two fields
    // on leg_l's knee move no file of any other part — only thigh_l's image (the feathered upper) and shin_l's record;
    // thigh_l's counts stand, every faded alpha being above 8 (OPAQUE_ALPHA_ABOVE), which the control reads too.
    const knee = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
    Object.assign(knee.leg_l.segments[1], { edge: 'feather', cap_shape: 'disc' });
    stage('knee', limbConfig(knee));
    const partFiles = (label: string): Map<string, string> => new Map(readdirSync(join(root, label, 'out', 'parts')).sort().map((f) => [f, readFileSync(join(root, label, 'out', 'parts', f)).toString('base64')]));
    const plainFiles = partFiles('green');
    const kneeFiles = partFiles('knee');
    const movedFiles = [...plainFiles.keys()].filter((f) => kneeFiles.get(f) !== plainFiles.get(f));
    const plainRecs = readParts(join(root, 'green', 'out', 'parts.json')).parts;
    const kneeRecs = readParts(join(root, 'knee', 'out', 'parts.json')).parts;
    // The old fields remain identical except shin_l's declared cap fields.
    // The thigh's new metadata explicitly expects 12 changed alpha samples:
    // the first missing disc sample is (3.5, 2.5) from the knee, so the
    // safe radius is round(sqrt(18.5) - sqrt(2), 3) = 2.887. The three
    // upper rows hold 6 + 4 + 2 sample centres, all surviving alpha > 8.
    const expectedKneeRecs = plainRecs.map(q => q.name === 'thigh_l' ? { ...q, provenance: {
      unchanged_layer_px: q.opaque_px - 12, hand_px: 0, automatic_px: 12,
      edits: [], automatic: [{ stage: 'limbFeather' as const, px: 12 }],
    } } : q);
    const movedRecs = expectedKneeRecs.filter((q) => JSON.stringify(kneeRecs.find(k => k.name === q.name)) !== JSON.stringify(q)).map((q) => q.name);
    const thighL = readPng(join(root, 'knee', 'out', 'parts', 'thigh_l.png'));
    const faded = Array.from({ length: thighL.width * thighL.height }, (_, q) => thighL.data[q * 4 + 3]).filter((a) => a > 0 && a < 255);
    say(
      'AS443_WITHOUT_EDGE_OR_CAP_SHAPE_A_LIMB_CUTS_AS_BEFORE_AND_WITH_THEM_ON_ONE_JOINT_NO_OTHER_PART_MOVES',
      gotLines.join('\n') === wantLines.join('\n') &&
        [...kneeFiles.keys()].join(',') === [...plainFiles.keys()].join(',') &&
        movedFiles.join(',') === 'thigh_l.png' &&
        faded.length > 0 &&
        Math.min(...faded) > 8 &&
        movedRecs.join(',') === 'shin_l',
      `the plain build's limb lines ${gotLines.join('\n') === wantLines.join('\n') ? "are AS235's" : 'DIFFER from AS235\'s'}; with both fields on leg_l's knee, part files moved: ${movedFiles.join(', ') || 'none'} (${faded.length} faded alphas, least ${Math.min(...faded)}); records moved: ${movedRecs.join(', ') || 'none'}`,
      'opt-in by construction: a segment that spells neither field is cut, capped and recorded exactly as #349 did, and the fields act on their own joint only — the knee is centred on the leg, so its disc is the plain one, and what changes is the thigh\'s fade and the shin\'s record of it',
    );

    runCutBandCases(say, root, dependencies);
    runShortCapCases(say, root);
    runOverlappingHandsCases(say, root);
    runCrossedLimbFeatherCases(say, root, dependencies);
    runLimbLayerCutCases(say, root, dependencies);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #564: a cut from a layer a limb takes. The leg on the 64x64 flat painting at scale 1: `legwear` the leg x
 * 30..37, y 10..49 (320 px) and the top of a shoe painted into it, x 30..37, y 50..53 (32 px); `footwear` the shoe x
 * 29..38, y 50..54 (50 px). Limb `leg_r`: `thigh_r` and `shin_r` from `legs` (chain `leg_r` (34, 10) -> (34, 30), tip
 * (34, 50)), cut at the knee, line y = 30; `foot_r` from `shoes` on bone `foot_r` at (34, 50), below the ankle, whose
 * line is y = 50 (axis (0, 1): the shin's own direction, `foot_r` having no end), a pixel past it when its centre
 * y + 0.5 is above 50, rows 50 and on. By hand:
 *
 * - The cut `[[28, 50], [40, 50], [40, 56], [28, 56]]` holds rows 50..55, x 28..39 (centres strictly inside); of
 *   `legs` it takes rows 50..53, x 30..37: 32 px, every one past the ankle line, so it lies outside the limb. The
 *   shin then holds no pixel of rows 50..53 (it held all 32 without the cut), and `shoe_top` holds the 32.
 * - The ankle cap: the width along y = 50 reads rows 49 (the shin's x 30..37) and 50 (the shoe's x 29..38): x 29..38,
 *   10 px, radius 5. Its pixels are the disc's on rows 45..49 (centres not past the line); the shoe's layer has none
 *   there, the shin gives x 30..37, and x 29 or 38 is missing — on both sides, as many each. None of those rows is cut,
 *   so the figure is the same with the cut and without it.
 * - Moved up to y = 46 the polygon takes rows 46..53: 64 px, rows 46..49's 32 between the knee and ankle lines, the
 *   first (scan order) at 30,46, in the shin's band. Across the knee (rows 26..33) all 64 it takes are inside, the
 *   first at 30,26, in the thigh's band.
 */
function runLimbLayerCutCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  { buildRig, readPartSet, refusals }: Pick<AssembleSuiteDependencies, 'buildRig' | 'readPartSet' | 'refusals'>,
): void {
  const leg = (label: string, polygon: Array<[number, number]> | null): { r: ReturnType<typeof assemble> | null; err: PartsError | null; lines: string[]; out: string; cfg: Record<string, unknown> } => {
    const d = join(root, label);
    writeRun(join(d, 'full'), [
      { name: 'legwear', depth: 0.6, rects: [{ x0: 30, y0: 10, x1: 38, y1: 50, colour: C }, { x0: 30, y0: 50, x1: 38, y1: 54, colour: C }] },
      { name: 'footwear', depth: 0.6, rects: [{ x0: 29, y0: 50, x1: 39, y1: 55, colour: C }] },
    ]);
    writeRun(join(d, 'head'), FRAMED_HEAD);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
    const base = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['shoes', 'full', 'footwear']], extend: [] });
    const cfg: Record<string, unknown> = {
      ...base,
      assemble: { ...(base.assemble as Record<string, unknown>), ...(polygon === null ? {} : { cuts: [{ from: 'legs', into: 'shoe_top', polygon, draw: 'front', overlap: 0 }] }) },
      limbs: {
        leg_r: {
          segments: [
            { part: 'thigh_r', from: 'legs', bone: 'leg_r0' },
            { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' },
            { part: 'foot_r', from: 'shoes', bone: 'foot_r', joint: 'ankle' },
          ],
        },
      },
      bones: [{ name: 'anchor', parent: 'root', at: [0, 0] }, ...LIMB_BONES.filter((b) => b.name === 'hip' || b.chain === 'leg_r' || b.name === 'foot_r')],
      regions: { thigh_r: 'leg_r0', shin_r: 'leg_r1', foot_r: 'foot_r', ...(polygon === null ? {} : { shoe_top: 'foot_r' }) },
      motion: { duration: 1, tracks: [{ bone: 'anchor', prop: 'rotate', amp: 2, period: 1, phase: 0 }] },
    };
    writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
    const lines: string[] = [];
    const out = join(d, 'out');
    try {
      const r = assembleStage(
        { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      return { r, err: null, lines, out, cfg };
    } catch (err) {
      if (err instanceof PartsError) return { r: null, err, lines, out, cfg };
      throw err;
    }
  };
  const guarded = (name: string, why: string, run: () => [boolean, string]): void => {
    let got: [boolean, string];
    try {
      got = run();
    } catch (err) {
      got = [false, `the stage threw: ${(err as Error).message.split('\n')[0]}`];
    }
    say(name, got[0], got[1], why);
  };
  /** The opaque pixels of `parts/<name>.png` inside the rig box x 30..37, y 50..53 (the shoe's top), and over the whole PNG. */
  const shoeBox = (out: string, name: string): { box: number; all: number } => {
    const rec = readParts(join(out, 'parts.json')).parts.find((q) => q.name === name);
    if (rec === undefined) return { box: -1, all: -1 };
    const img = readPng(join(out, 'parts', `${name}.png`));
    let box = 0;
    let all = 0;
    for (let j = 0; j < img.height; j++) {
      for (let i = 0; i < img.width; i++) {
        if (img.data[(j * img.width + i) * 4 + 3] <= 8) continue;
        all++;
        const x = rec.x + i;
        const y = rec.y + j;
        if (x >= 30 && x <= 37 && y >= 50 && y <= 53) box++;
      }
    }
    return { box, all };
  };
  // The ankle cap's upper side by hand: the disc of radius 5 about (34, 50), rows 45..49; x 30..37 the shin's, the rest missing.
  const ankle = { upper: 0, left: 0, right: 0 };
  for (let y = 45; y <= 49; y++) {
    for (let x = 29; x <= 38; x++) {
      if ((x + 0.5 - 34) ** 2 + (y + 0.5 - 50) ** 2 > 25) continue;
      if (x >= 30 && x <= 37) ankle.upper++;
      else if (x + 0.5 - 34 <= 0) ankle.left++;
      else ankle.right++;
    }
  }
  const footCap = (b: { r: ReturnType<typeof assemble> | null }): Record<string, unknown> | undefined => b.r?.parts.parts.find((q) => q.name === 'foot_r')?.limb?.cap as Record<string, unknown> | undefined;
  const below: Array<[number, number]> = [[28, 50], [40, 50], [40, 56], [28, 56]];

  guarded(
    'AS482_A_CUT_FROM_A_LIMB_S_LAYER_PAST_ITS_LAST_JOINT_TAKES_THE_PIXELS_FROM_THE_SEGMENT_AND_NAMES_THE_FOOT_S_BONE',
    'issue #564 bar 1: See-through paints the top of the shoe into legwear, so the shin held it and drew it a second time over the foot, and a cut to take it off was refused (PARTS_CUT_FROM_KNOWN: the piece named a part the limb took, which parts.json does not hold). The cut lies past the ankle line, outside every segment of the limb: the 32 px leave the shin and make the piece, the cut line names the joint and the foot\'s bone, parts.json reads back, the rig puts the piece on foot_r, and the ankle cap — read from the parts after the cut — prints the figure it printed without it, since a cap is the disc\'s upper side; the planted negative is the same leg with no cut, whose shin holds all 32',
    () => {
      const cut = leg('limbcut-below', below);
      const plain = leg('limbcut-none', null);
      const want = '  cut: "legs" opaque 352 = "legs" 320 + "shoe_top" 32; band 0 px held by both; "shoe_top" lies past joint "ankle" of limb "leg_r", in the band of "foot_r" on bone "foot_r"';
      const line = cut.lines.find((l) => l.startsWith('  cut: ')) ?? '';
      if (cut.r === null) return [false, `the cut build is refused: ${cut.err?.problems.map((q) => `${q.code}: ${q.detail}`).join('; ')}`];
      const back = readParts(join(cut.out, 'parts.json'));
      const piece = back.parts.find((q) => q.name === 'shoe_top');
      const shin = shoeBox(cut.out, 'shin_r');
      const shinPlain = shoeBox(plain.out, 'shin_r');
      const top = shoeBox(cut.out, 'shoe_top');
      const P = readPartSet(cut.out);
      const rig = buildRig(parseConfig(cut.cfg), back, P.images);
      const slot = rig.rig.slots.find((q) => q.name === 'shoe_top');
      const capCut = footCap(cut);
      const capPlain = footCap(plain);
      const wantCap = `{"at":[34,50],"width":10,"radius":5,"box":[29,45,10,10],"layer_px":0,"missing_px":${ankle.left + ankle.right},"short_px":{"left":${ankle.left},"right":${ankle.right}},"upper_px":${ankle.upper}}`;
      const ok =
        line === want &&
        piece?.cut_from === 'legs' &&
        piece.opaque_px === 32 &&
        top.all === 32 &&
        top.box === 32 &&
        shin.box === 0 &&
        shinPlain.box === 32 &&
        slot?.bone === 'foot_r' &&
        ankle.left === ankle.right &&
        ankle.left > 0 &&
        JSON.stringify(capCut) === wantCap &&
        JSON.stringify(capPlain) === wantCap;
      return [
        ok,
        `${line.trim()}; shoe_top cut_from ${String(piece?.cut_from)}, ${top.all} px (${top.box} in the shoe box), slot bone ${String(slot?.bone)}; shin_r in the shoe box ${shin.box} px with the cut, ${shinPlain.box} without; ankle cap with the cut ${JSON.stringify(capCut)}, without ${JSON.stringify(capPlain)} (by hand ${ankle.upper} from the shin, short left ${ankle.left}, right ${ankle.right})`,
      ];
    },
  );

  guarded(
    'AS483_A_CUT_FROM_A_LIMB_S_LAYER_THAT_TAKES_A_SEGMENT_S_PIXELS_IS_REFUSED_BY_NAME_WITH_THE_BAND_IT_CROSSES_AND_WRITES_NOTHING',
    'issue #564 bar 2: a cut that reaches into the limb would take pixels a segment holds, and the bend would open where the layer was cut. The polygon moved up to y = 46 crosses the ankle line into the shin\'s band, and across the knee it lies in the thigh\'s: each is refused once by name with the limb, the count, the first pixel, the band and the line it must lie past, and no parts.json is written; the planted positive is AS482\'s polygon, below the line',
    () => {
      const shin = leg('limbcut-shin', [[28, 46], [40, 46], [40, 56], [28, 56]]);
      const knee = leg('limbcut-knee', [[28, 26], [40, 26], [40, 34], [28, 34]]);
      const msg = (n: number, of: number, at: string, band: string): string =>
        `ASSEMBLE_CUT_CROSSES_LIMB config.assemble.cuts[0] (part "shoe_top"): takes ${n} of its ${of} pixel(s) of "legs" inside limb "leg_r", the first at ${at}, in the band of ${band}; "legs" is the layer config.limbs.leg_r cuts at its joints, and a cut from it may lie only where no segment of the limb holds it — every pixel it takes past joint "ankle"'s line (through [34, 50], axis [0, 1]) is required: move the polygon, or give the pixels to a segment of the limb instead`;
      const got = (b: { err: PartsError | null }): string => b.err?.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') ?? 'not refused';
      const ok =
        got(shin) === msg(32, 64, '30,46', '"shin_r" below joint "knee" and above joint "ankle"') &&
        got(knee) === msg(64, 64, '30,26', '"thigh_r" above joint "knee"') &&
        !existsSync(join(shin.out, 'parts.json')) &&
        !existsSync(join(knee.out, 'parts.json'));
      return [ok, `${got(shin)} || ${got(knee)}; parts.json written: ${existsSync(join(shin.out, 'parts.json'))}, ${existsSync(join(knee.out, 'parts.json'))}`];
    },
  );

  // AS484 — the upper side. The thigh `legwear` x 30..37, y 10..29; the shin a boot, `footwear` x 30..37, y 30..49,
  // reaching over the knee at x 30..33, rows 26..29 (AS479's boot), with a strap at x 30..37, rows 12..17 (48 px, over
  // the ghost floor, 40, so the run keeps it). The boot's
  // segments are the shin alone: before the knee line (y = 30) nothing of the limb holds the boot but the knee cap,
  // radius 4 about (34, 30) (the width x 30..37 along rows 29 and 30), which the boot's own pixels fill first. The strap
  // (rows 12..17, 48 px) lies before the line and far outside the disc: accepted, and its cut line names no joint (it
  // lies past none). The reach (rows 26..29, x 30..33, 16 px) is before the line too, but the disc holds the centres
  // with (x + 0.5 - 34)^2 + (y + 0.5 - 30)^2 <= 16 — by hand below — the first in scan order at 32,26. A cut past the
  // knee (rows 30..33) is in the shin's band, which runs to the limb's end: no line bounds it below.
  guarded(
    'AS484_A_CUT_BEFORE_A_LIMB_S_FIRST_JOINT_IS_ACCEPTED_OUTSIDE_THE_CAP_AND_REFUSED_INSIDE_IT_OR_PAST_THE_LINE',
    'issue #564 change: a cut may lie before the joint above a run of segments as well as past the one below it, but before that joint the run\'s own layer fills the cap — a cut there would take the overlap the bend needs. The strap far above the knee is accepted; the boot\'s reach over the knee is refused by the cap it lies in, read once the limbs are cut; a polygon past the knee is refused by the shin\'s band, the last segment\'s, which nothing bounds below',
    () => {
      const boot = (label: string, polygon: Array<[number, number]>): { err: PartsError | null; lines: string[] } => {
        const d = join(root, label);
        writeRun(join(d, 'full'), [
          { name: 'legwear', depth: 0.6, rects: [{ x0: 30, y0: 10, x1: 38, y1: 30, colour: C }] },
          { name: 'footwear', depth: 0.6, rects: [{ x0: 30, y0: 30, x1: 38, y1: 50, colour: C }, { x0: 30, y0: 26, x1: 34, y1: 30, colour: C }, { x0: 30, y0: 12, x1: 38, y1: 18, colour: C }] },
        ]);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const base = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['boots', 'full', 'footwear']], extend: [] });
        const cfg = {
          ...base,
          assemble: { ...(base.assemble as Record<string, unknown>), cuts: [{ from: 'boots', into: 'strap', polygon, draw: 'front', overlap: 0 }] },
          limbs: { leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'boots', bone: 'leg_r1', joint: 'knee' }] } },
          bones: [{ name: 'hip', parent: 'root', at: [32, 8] }, { chain: 'leg_r', parent: 'hip', points: [[34, 10], [34, 30]], tip: [34, 50] }],
          regions: { thigh_r: 'leg_r0', shin_r: 'leg_r1', strap: 'leg_r0' },
        };
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        try {
          assembleStage(
            { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
            { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
            (l) => lines.push(l),
          );
          return { err: null, lines };
        } catch (err) {
          if (err instanceof PartsError) return { err, lines };
          throw err;
        }
      };
      let inCap = 0;
      for (let y = 26; y <= 29; y++) for (let x = 30; x <= 33; x++) if ((x + 0.5 - 34) ** 2 + (y + 0.5 - 30) ** 2 <= 16) inCap++;
      const strap = boot('limbcut-strap', [[29, 12], [39, 12], [39, 18], [29, 18]]);
      const reach = boot('limbcut-reach', [[29, 26], [35, 26], [35, 30], [29, 30]]);
      const past = boot('limbcut-past', [[29, 30], [39, 30], [39, 34], [29, 34]]);
      const got = (b: { err: PartsError | null }): string => b.err?.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ') ?? 'not refused';
      const tail = (cap: string): string =>
        `"boots" is the layer config.limbs.leg_r cuts at its joints, and a cut from it may lie only where no segment of the limb holds it — every pixel it takes before joint "knee"'s line (through [34, 30], axis [0, 1])${cap} is required: move the polygon, or give the pixels to a segment of the limb instead`;
      const wantReach = `ASSEMBLE_CUT_CROSSES_LIMB config.assemble.cuts[0] (part "strap"): takes ${inCap} of its 16 pixel(s) of "boots" inside limb "leg_r", the first at 32,26, in the cap of joint "knee" on "shin_r" (radius 4 px about [34, 30]), which "boots"'s pixels fill there; ${tail(" and outside its cap's disc, radius 4 px about [34, 30]")}`;
      const wantPast = `ASSEMBLE_CUT_CROSSES_LIMB config.assemble.cuts[0] (part "strap"): takes 32 of its 32 pixel(s) of "boots" inside limb "leg_r", the first at 30,30, in the band of "shin_r" below joint "knee" to the limb's end; ${tail('')}`;
      const strapLine = strap.lines.find((l) => l.startsWith('  cut: ')) ?? '';
      const ok =
        strap.err === null &&
        strapLine === '  cut: "boots" opaque 224 = "boots" 176 + "strap" 48; band 0 px held by both' &&
        inCap > 0 &&
        inCap < 16 &&
        got(reach) === wantReach &&
        got(past) === wantPast;
      return [ok, `strap: ${strap.err === null ? strapLine.trim() : got(strap)}; reach (by hand ${inCap} of 16 in the disc): ${got(reach)}; past: ${got(past)}`];
    },
  );

  guarded(
    'AS485_PARTS_JSON_READS_A_PIECE_WHOSE_BASE_A_LIMB_TOOK_AND_REFUSES_ONE_NO_SEGMENT_OR_ANOTHER_LAYER_STANDS_FOR',
    'issue #564: a part a limb takes is not written to parts.json, so the piece\'s cut_from names a part only its segments\' limb.of name — the reader takes those segments as the base, held to the base\'s rule: the same layer. AS482\'s file reads (the base found as "shin_r", the first segment record naming it in draw order); the piece moved to another layer and a cut_from no record nor segment names are each refused once',
    () => {
      const cut = leg('limbcut-reader', below);
      if (cut.r === null) return [false, 'the build is refused'];
      const file = JSON.parse(readFileSync(join(cut.out, 'parts.json'), 'utf8')) as { parts: Array<Record<string, unknown>> };
      const planted = (what: string, edit: (q: Record<string, unknown>) => void): string => {
        const f = structuredClone(file);
        edit(f.parts.find((q) => q.name === 'shoe_top') as Record<string, unknown>);
        const path = join(cut.out, `limbcut-reader-${what}.json`);
        writeFileSync(path, JSON.stringify(f));
        const err = refusals(() => readParts(path));
        return err === null ? 'read' : err.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      };
      const asIs = planted('as-is', () => {});
      const layer = planted('layer', (q) => (q.from = 'full:footwear'));
      const none = planted('none', (q) => (q.cut_from = 'hem'));
      const ok =
        asIs === 'read' &&
        layer === 'PARTS_CUT_FROM_KNOWN part "shoe_top" field "cut_from": names "legs", which limb segment "shin_r" was cut from, with from "full:legwear"; this piece\'s is "full:footwear", and a piece shares its base\'s layer' &&
        none === 'PARTS_CUT_FROM_KNOWN part "shoe_top" field "cut_from": names "hem", which is no part of this file and no limb segment\'s "of"; the plan part the cut took this piece from is required';
      return [ok, `as written: ${asIs}; on another layer: ${layer}; a base nothing names: ${none}`];
    },
  );
}

/**
 * Issue #557: a cap short of layer pixels — read, filled from the neighbouring segment, and named by side. A knee
 * between two layers on the 64x64 flat painting at scale 1: the thigh `legwear` x 30..37 (or x 30..35, the narrow
 * thigh), y 10..29; the shin a boot, `footwear` x 30..37, y 30..49, reaching over the knee on the left (x 30..33, rows
 * 26..29) and one row on the right (x 34..37, row 29). Chain `leg_r` (34, 10) -> (34, 30), tip (34, 50): the knee at
 * (34, 30), its line y = 30, axis (0, 1). By hand:
 *
 * - The width: rows 29 and 30 hold x 30..37 either way (the boot's row 29 reaches x 37), centres -3.5..3.5: 8 px,
 *   radius 4, box [30, 26, 8, 8]. The disc's upper side: rows 26..29, |dx| <= 1.94, 3.12, 3.71, 3.97: 4 + 6 + 8 + 8 =
 *   26 px. Left is x <= 33 (across = -dx >= 0 for the downward axis), right x >= 34.
 * - The boot's layer gives the left half's 2 + 3 + 4 + 4 = 13 and row 29's right 4: 17 from the layer. The rule before
 *   this issue (the half-disc takes the layer alone) leaves the right's rows 26..28 short: 2 + 3 + 4 = 9 px.
 * - The full thigh has all 9: 9 from "thigh_r", none missing — no `short_px`, no LINT. The narrow thigh lacks x 36, 37:
 *   of the 9, row 27's x 36 (dx 2.5) and row 28's x 36, 37 (2.5, 3.5) — 3 px, all on the right — no layer gives: 6 from
 *   "thigh_r", `short_px` left 0, right 3, and a LINT naming them. The half-width about the knee is 4 (it is centred),
 *   so cap_shape "disc" keeps all 3.
 */
function runShortCapCases(say: (name: string, ok: boolean, detail: string, why: string) => void, root: string): void {
  const knee = (label: string, thighRight: number, cfgEdit: (segs: Array<Record<string, unknown>>) => void = () => {}): { r: ReturnType<typeof assemble>; lines: string[]; out: string } => {
    const d = join(root, label);
    writeRun(join(d, 'full'), [
      { name: 'legwear', depth: 0.6, rects: [{ x0: 30, y0: 10, x1: thighRight, y1: 30, colour: C }] },
      { name: 'footwear', depth: 0.6, rects: [{ x0: 30, y0: 30, x1: 38, y1: 50, colour: C }, { x0: 30, y0: 26, x1: 34, y1: 30, colour: C }, { x0: 34, y0: 29, x1: 38, y1: 30, colour: C }] },
    ]);
    writeRun(join(d, 'head'), FRAMED_HEAD);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
    const segs: Array<Record<string, unknown>> = [
      { part: 'thigh_r', from: 'legs', bone: 'leg_r0' },
      { part: 'shin_r', from: 'boots', bone: 'leg_r1', joint: 'knee' },
    ];
    cfgEdit(segs);
    const cfg = {
      ...assembleConfig({ plan: [['legs', 'full', 'legwear'], ['boots', 'full', 'footwear']], extend: [] }),
      limbs: { leg_r: { segments: segs } },
      bones: [{ name: 'hip', parent: 'root', at: [32, 8] }, { chain: 'leg_r', parent: 'hip', points: [[34, 10], [34, 30]], tip: [34, 50] }],
      regions: { thigh_r: 'leg_r0', shin_r: 'leg_r1' },
    };
    writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
    const lines: string[] = [];
    const out = join(d, 'out');
    const r = assembleStage(
      { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
      (l) => lines.push(l),
    );
    return { r, lines, out };
  };
  const guarded = (name: string, why: string, run: () => [boolean, string]): void => {
    let got: [boolean, string];
    try {
      got = run();
    } catch (err) {
      got = [false, `the stage threw: ${(err as Error).message.split('\n')[0]}`];
    }
    say(name, got[0], got[1], why);
  };
  // The disc's upper-side pixels by hand, split by where each lies: in the boot's layer, in the thigh's, or in neither.
  const byHand = (thighRight: number): { layer: number; upper: number; left: number; right: number } => {
    const out = { layer: 0, upper: 0, left: 0, right: 0 };
    for (let y = 26; y <= 29; y++) {
      for (let x = 30; x <= 37; x++) {
        if ((x + 0.5 - 34) ** 2 + (y + 0.5 - 30) ** 2 > 16) continue;
        if (x <= 33 || y === 29) out.layer++;
        else if (x < thighRight) out.upper++;
        else out.right++;
      }
    }
    return out;
  };
  const shinCap = (b: { r: ReturnType<typeof assemble> }): Record<string, unknown> | undefined => b.r.parts.parts.find((q) => q.name === 'shin_r')?.limb?.cap as Record<string, unknown> | undefined;
  const lint = (b: { lines: string[] }): string[] => b.lines.filter((l) => l.startsWith('  LINT '));
  const capPx = (out: string, rec: PartRecord | undefined): number => {
    if (rec === undefined) return -1;
    const img = readPng(join(out, 'parts', 'shin_r.png'));
    let n = 0;
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) if (rec.y + j < 30 && img.data[(j * img.width + i) * 4 + 3] > 0) n++;
    return n;
  };

  guarded(
    'AS479_A_CAP_SHORT_OF_LAYER_PIXELS_IS_NAMED_BY_SIDE_IN_A_LINT_AND_IN_ITS_RECORD',
    'issue #557 bar 1: a cap is short where no layer gives a pixel of its disc, and nothing named it — the limb cap line counted a total, and the eye found the step at the bend. The reading splits the shortfall by side of the limb\'s axis, records it on the cap, and prints one LINT per short cap with the limb, the joint, the part, both figures, the radius and what filled the rest; the planted negative is the full thigh, which gives every pixel and so prints and records nothing',
    () => {
      const narrow = knee('short-narrow', 36);
      const h = byHand(36);
      const c = shinCap(narrow);
      const want = `  LINT "shin_r" cap at [34, 30] (limb "leg_r", joint "knee", radius 4 px): short_px left ${h.left}, right ${h.right}: no layer gives them — ${h.left + h.right} px of the disc on the upper side of the cut, where neither the layer of "boots" nor that of "legs" has a pixel of the limb; the rest of the disc is filled, ${h.layer} px from "shin_r"'s layer, ${h.upper} px from "thigh_r"; under cap_shape "disc" the disc is the half-width about the joint, 4 px, and ${h.left + h.right} of them lie within it`;
      const full = knee('short-full', 38);
      const back = readParts(join(narrow.out, 'parts.json')).parts.find((q) => q.name === 'shin_r')?.limb?.cap;
      const ok =
        h.right === 3 &&
        h.layer === 17 &&
        h.upper === 6 &&
        lint(narrow).length === 1 &&
        lint(narrow)[0] === want &&
        JSON.stringify(c) === `{"at":[34,30],"width":8,"radius":4,"box":[30,26,8,8],"layer_px":${h.layer},"missing_px":${h.right},"short_px":{"left":0,"right":${h.right}},"upper_px":${h.upper}}` &&
        JSON.stringify(back) === JSON.stringify(c) &&
        lint(full).length === 0 &&
        shinCap(full)?.short_px === undefined;
      return [ok, `the narrow thigh: ${lint(narrow).join(' | ') || 'no LINT'}; record ${JSON.stringify(c)} (by hand left ${h.left}, right ${h.right}, ${h.layer} from the layer, ${h.upper} from the thigh), read back ${JSON.stringify(back) === JSON.stringify(c) ? 'the same' : 'DIFFERENT'}; the full thigh: ${lint(full).length} LINT line(s), short_px ${JSON.stringify(shinCap(full)?.short_px)}`];
    },
  );

  guarded(
    'AS480_A_CAP_IS_FILLED_FROM_THE_NEIGHBOURING_SEGMENT_S_LAYER_WHERE_ITS_OWN_LAYER_HAS_NO_PIXEL',
    'issue #557 change (2): the half-disc took the lower layer alone, so a knee between two layers whose boot does not reach over it was short on that side though the thigh\'s layer has the pixels — the bend then opened a notch in the outline. The cap takes them from the thigh, as cap_shape "disc" already did; under the rule before this issue the same build reads the 9 right-side pixels as missing (the planted mutant of this control is that rule, run in the pull request against the same fixture)',
    () => {
      const full = knee('fill-full', 38);
      const h = byHand(38);
      const c = shinCap(full);
      const rec = full.r.parts.parts.find((q) => q.name === 'shin_r');
      const line = full.lines.find((l) => l.startsWith('  limb cap: "leg_r" joint "knee"')) ?? '';
      const ok =
        h.upper === 9 &&
        h.left + h.right === 0 &&
        JSON.stringify(c) === `{"at":[34,30],"width":8,"radius":4,"box":[30,26,8,8],"layer_px":${h.layer},"missing_px":0,"upper_px":${h.upper}}` &&
        line.endsWith(`— on the upper side of the line ${h.layer} px from the layer, ${h.upper} px from "thigh_r", none missing`) &&
        capPx(full.out, rec) === 4 * 4 + 4 + h.upper &&
        rec?.opaque_px === 160 + 4 * 4 + 4 + h.upper;
      return [ok, `${line.slice(line.indexOf('—'))}; record ${JSON.stringify(c)}; shin_r.png above the knee line ${capPx(full.out, rec)} px (by hand the boot's 16 + 4 and the thigh's ${h.upper}), opaque ${rec?.opaque_px}`];
    },
  );

  guarded(
    'AS481_A_FULL_CAP_WRITES_WHAT_IT_WROTE_AND_THE_READER_HOLDS_THE_SHORTFALL_TO_ITS_COUNT',
    'issue #557 bar 3: a rig whose caps are full writes the bytes it wrote — no short_px, no upper_px where the neighbour gave none, no LINT — on the limb fixture\'s knees (one layer, centred, every disc pixel the thigh\'s); and parts.json holds the new keys to their meaning: a shortfall that does not add up to the missing pixels, a shortfall of none, and a half-disc\'s upper count of 0 are each refused',
    () => {
      const d = join(root, 'full-knees');
      writeRun(join(d, 'full'), LIMB_FULL);
      writeRun(join(d, 'head'), FRAMED_HEAD);
      writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
      writeFileSync(join(d, 'config.json'), JSON.stringify(limbConfig({ leg_r: { segments: LIMBS.leg_r.segments.slice(0, 2) }, leg_l: { segments: LIMBS.leg_l.segments.slice(0, 2) } })));
      const lines: string[] = [];
      const out = join(d, 'out');
      assembleStage(
        { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      const text = readFileSync(join(out, 'parts.json'), 'utf8');
      const caps = readParts(join(out, 'parts.json')).parts.flatMap((q) => (q.limb?.cap === undefined ? [] : [JSON.stringify(q.limb.cap)]));
      const sha = createHash('sha256').update(text).digest('hex');
      const narrow = knee('reader-narrow', 36);
      const file = JSON.parse(readFileSync(join(narrow.out, 'parts.json'), 'utf8')) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
      const planted = (what: string, edit: (c: Record<string, unknown>) => void): string => {
        const f = structuredClone(file);
        edit(f.parts.find((q) => q.name === 'shin_r')?.limb?.cap as Record<string, unknown>);
        const path = join(root, `reader-${what}.json`);
        writeFileSync(path, JSON.stringify(f));
        try {
          readParts(path);
          return `${what}: read`;
        } catch (err) {
          return `${what}: ${err instanceof PartsError ? err.problems.map((q) => q.code).join(',') : 'threw'}`;
        }
      };
      const seen = [
        planted('sum', (c) => (c.short_px = { left: 1, right: 3 })),
        planted('none', (c) => {
          c.missing_px = 0;
          c.short_px = { left: 0, right: 0 };
        }),
        planted('keys', (c) => (c.short_px = { left: 0, right: 3, up: 0 })),
        planted('upper0', (c) => (c.upper_px = 0)),
      ];
      const ok =
        lines.filter((l) => l.startsWith('  LINT ')).length === 0 &&
        caps.join(' ') === '{"at":[34,30],"width":8,"radius":4,"box":[30,26,8,8],"layer_px":26,"missing_px":0} {"at":[48,30],"width":8,"radius":4,"box":[44,26,8,8],"layer_px":26,"missing_px":0}' &&
        !text.includes('short_px') &&
        !text.includes('upper_px') &&
        seen.every((q) => q.endsWith(': PARTS_FIELD_TYPE'));
      return [ok, `the knees: ${lines.filter((l) => l.startsWith('  LINT ')).length} LINT line(s), caps ${caps.join(' ')}, parts.json sha256 ${sha}; planted records: ${seen.join('; ')}`];
    },
  );
}

/**
 * Issue #360 (unit D, item 14): `cut_band`, the cut placed within a band about the joint line on the line that crosses
 * the fewest stroke pixels. The limb fixture with its arm's layer replaced: the upper arm x 13..16 over rows 10..29 (4
 * px a row), the forearm x 10..19 over rows 30..49 (10 px a row), the elbow at (15, 30), axis (0, 1). The line at
 * offset t runs through the pixels of rows 29 + t and 30 + t — the two rows whose centres lie half a pixel from
 * y = 30 + t — so every figure below is a row count by hand. A stroke is painted NAVY into the arm's layer, the rest of
 * it C, and the painting stays C. The upper arm, 4 px wide, has no core for the stage's `core` projection (the layer's
 * alpha >= 250 pixels eroded by a 5x5 square, src/assemble.ts), and the forearm's starts at row 32 (the square at rows
 * 30..31 reaches the upper arm's rows), so every pixel of rows 10..31 holds its layer's colour and rows 32 on hold C:
 * the band's art has two lumas, 25 (NAVY) and 70 (C) by the integer BT.601 formula, and the Otsu split of two values
 * is the lower one. (The seam pass recolours the written images to the painting afterwards; the placement reads the
 * layer as the cut splits it, as the cap does.)
 */
function runCutBandCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  { codes, refusals, withoutAssemblyConfig }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'withoutAssemblyConfig'>,
): void {
  const luma = (c: readonly [number, number, number]): number => Math.floor((299 * c[0] + 587 * c[1] + 114 * c[2] + 500) / 1000);
  const navy = luma(NAVY);
  /** The limb fixture, its arm as above, with `strokes` (rig px rectangles [x0, y0, x1, y1), NAVY) in the arm's layer and cut_band on the elbow. */
  const banded = (label: string, band: number | null, strokes: Array<[number, number, number, number]>): { r: ReturnType<typeof assemble>; lines: string[]; out: string } => {
    const d = join(root, label);
    const arm = [{ x0: 13, y0: 10, x1: 17, y1: 30, colour: C }, { x0: 10, y0: 30, x1: 20, y1: 50, colour: C }, ...strokes.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: NAVY }))];
    writeRun(join(d, 'full'), LIMB_FULL.map((l) => (l.name === 'handwear-r' ? { ...l, rects: arm } : l)));
    writeRun(join(d, 'head'), FRAMED_HEAD);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
    const limbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
    if (band !== null) limbs.arm_r.segments[1].cut_band = band;
    writeFileSync(join(d, 'config.json'), JSON.stringify(limbConfig(limbs)));
    const lines: string[] = [];
    const out = join(d, 'out');
    const r = assembleStage(
      { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
      (l) => lines.push(l),
    );
    return { r, lines, out };
  };
  const cap = (b: { r: ReturnType<typeof assemble> }): Record<string, unknown> | undefined => b.r.parts.parts.find((q) => q.name === 'forearm_r')?.limb?.cap as Record<string, unknown> | undefined;
  const opaque = (b: { r: ReturnType<typeof assemble> }, n: string): number | undefined => b.r.parts.parts.find((q) => q.name === n)?.opaque_px;
  const capLine = (b: { lines: string[] }): string => b.lines.find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
  const tail = (l: string): string => l.slice(l.indexOf('; cut_band'));
  /** One control: its figures computed inside, so a throw is that control's FAIL, named, and the next still runs. */
  const guarded = (name: string, why: string, run: () => [boolean, string]): void => {
    let got: [boolean, string];
    try {
      got = run();
    } catch (err) {
      got = [false, `the stage threw: ${(err as Error).message.split('\n')[0]}`];
    }
    say(name, got[0], got[1], why);
  };
  // AS470 — a stroke planted across the joint row: NAVY over rows 29 (the upper arm's last, 4 px) and 30 (the
  // forearm's first, 10 px). With cut_band 3 the lines at -3..3 cross rows 26,27 / 27,28 / 28,29 / 29,30 / 30,31 /
  // 31,32 / 32,33: 8, 8, 8, 14, 20, 20, 20 art px — 56 in all (rows 26..29 x 4 + rows 30..33 x 10) — of which stroke
  // 0, 0, 4, 14, 10, 0, 0. The fewest is 0, at -3, -2, 2 and 3; the nearest are -2 and 2, and the upper side wins the
  // tie: the cut runs through (15, 28), between rows 27 and 28, so the upper arm keeps rows 10..27 (18 x 4 = 72) and
  // the forearm takes rows 28..49 (200 + 8), the whole stroke with them, plus its cap: the disc of radius 5 (the
  // elbow's run is still 10 px) above the cut, rows 25..27, on the layer's x 13..16 — 4 + 4 + 4 = 12: 220. With
  // cut_band 1 the lines at -1, 0, 1 cross 4, 14 and 10 stroke px — 28 art px in all — so no line misses it, and the
  // fewest, 4 at -1, is chosen and named: the upper arm keeps rows 10..28 (76), the forearm rows 29..49 (204) plus the
  // disc's layer pixels at rows 25..28 (16): 220. Under edge "feather" the fade runs from the placed line to the arc:
  // on the axis of a disc of radius 5 with the cut 2 px before the joint, weight (-2 - along) / (-2 + 5) — 0 at the
  // cut (along -2), 0.5 at along -3.5, 1 on the arc (along -5); at offset 0 it is #360 unit B's -along / 5.
  const stroke: Array<[number, number, number, number]> = [[13, 29, 17, 30], [10, 30, 20, 31]];
  guarded(
    'AS470_CUT_BAND_PLACES_THE_CUT_OFF_A_STROKE_PLANTED_ACROSS_THE_JOINT_ROW_AND_THE_LINE_NAMES_THE_ROW_AND_WHAT_IT_CROSSED',
    'issue #360 item 14: the cut is placed where the art crosses the fewest strokes, so a fold line drawn across the elbow rides whole on one piece instead of being split at the seam; the line says which line was chosen and what it and the joint line cross, and with no line clear of the stroke it still takes the fewest and says how many',
    () => {
      const three = banded('cut-stroke', 3, stroke);
      const one = banded('cut-stroke-1', 1, stroke);
      const want3 = `; cut_band 3: the cut 2 px before the joint line (toward "upperarm_r"), through [15, 28], crosses 0 stroke px; the joint line crosses 14 (stroke: luma ${navy} or below, the Otsu split of the 56 px of the limb's art the band's lines cross)`;
      const want1 = `; cut_band 1: the cut 1 px before the joint line (toward "upperarm_r"), through [15, 29], crosses 4 stroke px; the joint line crosses 14 (stroke: luma ${navy} or below, the Otsu split of the 28 px of the limb's art the band's lines cross)`;
      const c3 = cap(three);
      const c1 = cap(one);
      return [
        tail(capLine(three)) === want3 &&
          tail(capLine(one)) === want1 &&
          c3?.cut_band === 3 &&
          c3.cut_offset === -2 &&
          JSON.stringify(c3.cut_at) === '[15,28]' &&
          c3.cut_crossed === 0 &&
          c3.joint_crossed === 14 &&
          c3.band_px === 56 &&
          c3.stroke_luma_max === navy &&
          JSON.stringify(c3.at) === '[15,30]' &&
          c3.radius === 5 &&
          c3.layer_px === 12 &&
          c1?.cut_offset === -1 &&
          c1.cut_crossed === 4 &&
          c1.layer_px === 16 &&
          opaque(three, 'upperarm_r') === 72 &&
          opaque(three, 'forearm_r') === 220 &&
          opaque(one, 'upperarm_r') === 76 &&
          opaque(one, 'forearm_r') === 220 &&
          featherWeight(5, -2, 0, -2) === 0 &&
          featherWeight(5, -3.5, 0, -2) === 0.5 &&
          featherWeight(5, -5, 0, -2) === 1 &&
          featherWeight(5, -2.5, 0, 0) === 0.5 &&
          serializeParts(readParts(join(three.out, 'parts.json'))) === serializeParts(three.r.parts),
        `band 3: ${tail(capLine(three))}; band 1: ${tail(capLine(one))}; upper arm / forearm ${opaque(three, 'upperarm_r')} / ${opaque(three, 'forearm_r')} px (by hand 72 / 220), with band 1 ${opaque(one, 'upperarm_r')} / ${opaque(one, 'forearm_r')} (76 / 220); cap layer px ${String(c3?.layer_px)} and ${String(c1?.layer_px)} (12 and 16); the fade from a cut 2 px before the joint at along -2, -3.5, -5: ${[-2, -3.5, -5].map((a) => featherWeight(5, a, 0, -2)).join(', ')} (by hand 0, 0.5, 1); record ${JSON.stringify(c3)}`,
      ];
    },
  );

  // AS471 — no stroke in the band, no drift. The plain arm (C everywhere) with cut_band 3: the 56 px the band's lines
  // cross hold one luma, so nothing splits, every line crosses 0, and the joint line (offset 0) wins — every part
  // image and the recomposite are the build without cut_band's bytes, and parts.json differs by forearm_r's cut
  // keys and the assembly config reading. A stroke outside the band (NAVY over rows 40 and 41) changes nothing: the
  // band's art is still one luma.
  guarded(
    'AS471_WITH_NO_STROKE_IN_THE_BAND_THE_JOINT_ROW_IS_CHOSEN_AND_EVERY_PART_IS_THE_PLAIN_CUT_S_BYTES',
    'a placement that drifts with nothing to avoid is a cut the art did not ask for: with no stroke the band\'s lines tie at 0 and the tie goes to the joint line, so declaring cut_band on art with nothing to avoid builds what the joint line builds, and says so',
    () => {
      const plain = banded('cut-none-plain', null, []);
      const flat = banded('cut-none', 3, []);
      const far = banded('cut-far', 3, [[10, 40, 20, 42]]);
      const farPlain = banded('cut-far-plain', null, [[10, 40, 20, 42]]);
      const files = (b: { out: string }): Map<string, string> =>
        new Map([...readdirSync(join(b.out, 'parts')).sort().map((f) => [f, readFileSync(join(b.out, 'parts', f)).toString('base64')] as [string, string]), ['recomposite', readFileSync(join(b.out, 'recomposite_rig.png')).toString('base64')]]);
      const sameFiles = (a: { out: string }, b: { out: string }): boolean => {
        const fa = files(a);
        const fb = files(b);
        return [...fa.keys()].join() === [...fb.keys()].join() && [...fa].every(([k, v]) => fb.get(k) === v);
      };
      const cutKeys = ['cut_band', 'cut_offset', 'cut_at', 'cut_crossed', 'joint_crossed', 'band_px', 'stroke_luma_max'];
      const stripped = (b: { out: string }): string => {
        const raw = JSON.parse(withoutAssemblyConfig(readFileSync(join(b.out, 'parts.json'), 'utf8'))) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
        for (const q of raw.parts) if (q.limb?.cap !== undefined) for (const k of cutKeys) delete q.limb.cap[k];
        return JSON.stringify(raw);
      };
      const wantFlat = `; cut_band 3: the cut on the joint line, through [15, 30], crosses 0 stroke px; the joint line crosses 0 (no stroke: the 56 px of the limb's art the band's lines cross hold one luma, so nothing splits from it)`;
      const cf = cap(flat);
      return [
        tail(capLine(flat)) === wantFlat &&
          cf?.cut_offset === 0 &&
          !('stroke_luma_max' in cf) &&
          tail(capLine(far)) === wantFlat &&
          sameFiles(flat, plain) &&
          sameFiles(far, farPlain) &&
          stripped(flat) === stripped(plain) &&
          stripped(far) === stripped(farPlain) &&
          withoutAssemblyConfig(readFileSync(join(flat.out, 'parts.json'), 'utf8')) !== withoutAssemblyConfig(readFileSync(join(plain.out, 'parts.json'), 'utf8')),
        `flat arm: ${tail(capLine(flat))}; a stroke 10 rows past the joint: ${tail(capLine(far))}; part images and recomposite against the build without cut_band: ${sameFiles(flat, plain) ? 'the same bytes' : 'DIFFERENT'}, with the far stroke ${sameFiles(far, farPlain) ? 'the same bytes' : 'DIFFERENT'}; parts.json without the cut keys ${stripped(flat) === stripped(plain) && stripped(far) === stripped(farPlain) ? 'the same' : 'DIFFERENT'}`,
      ];
    },
  );

  // AS472 — a band past the limb. The line at -21 runs through rows 8 and 9, above the upper arm (rows 10..29); the
  // one at 21 through rows 50 and 51, below the forearm (rows 30..49): neither crosses any of the arm's art, and the
  // nearer the joint on the upper side is named, with the band that would not reach it (20, whose lines at -20 and 20
  // still cross row 10 and row 49). cut_band 20 assembles.
  guarded(
    'AS472_A_CUT_BAND_THAT_REACHES_PAST_THE_LIMB_S_ART_IS_REFUSED_BY_NAME_WITH_THE_BAND_THAT_WOULD_NOT',
    'a line off the art crosses no stroke, so it would win every band it sat in and cut nothing; it is no candidate, and the band that holds one is refused with the widest that does not',
    () => {
      const past = refusals(() => banded('cut-past', 21, []));
      const edge = refusals(() => banded('cut-edge', 20, []));
      return [
        past !== null &&
          past.problems.length === 1 &&
          past.problems[0].code === 'ASSEMBLE_LIMB_CUT_BAND' &&
          past.problems[0].object === 'config.limbs.arm_r.segments[1] (joint "elbow", part "forearm_r").cut_band' &&
          past.problems[0].detail === "is 21, and the line 21 px before the joint line, through [15, 9], crosses none of the limb's art within 1 px of that point — the band reaches past the limb there, and a cut placed off the art is no cut; a band whose every line crosses the limb is required — cut_band 20 or less" &&
          edge === null,
        `cut_band 21: ${codes(past)}: ${past?.problems[0]?.detail ?? ''}; cut_band 20: ${edge === null ? 'assembles' : codes(edge)}`,
      ];
    },
  );

  // AS473 — parts.json carries the placed cut back as written (AS470's band-3 build), and refuses a record no
  // assemble could write: an offset outside its band, a crossing count above the joint line's (the joint line is a
  // candidate, so the chosen line crosses no more), a luma past 255, and a cut key without cut_band.
  guarded(
    'AS473_PARTS_JSON_READS_A_PLACED_CUT_BACK_AS_WRITTEN_AND_REFUSES_ONE_NO_ASSEMBLE_COULD_WRITE',
    'the placement rides from config.limbs into parts.json beside the cap it shapes; a record whose line lies outside its band, or that claims a worse line than the joint line it was chosen over, is refused by name rather than read',
    () => {
      const pj = join(banded('cut-stroke-read', 3, stroke).out, 'parts.json');
      const edit = (label: string, f: (c: Record<string, unknown>) => void): PartsError | null => {
        const raw = JSON.parse(readFileSync(pj, 'utf8')) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
        f(raw.parts.find((q) => q.name === 'forearm_r')?.limb?.cap as Record<string, unknown>);
        const p = join(root, `${label}.parts.json`);
        writeFileSync(p, JSON.stringify(raw));
        return refusals(() => readParts(p));
      };
      const planted = [
        ['an offset outside the band', edit('cut-off-band', (c) => (c.cut_offset = -4))],
        ['more crossed than the joint line', edit('cut-more', (c) => (c.cut_crossed = 15))],
        ['a luma past 255', edit('cut-luma', (c) => (c.stroke_luma_max = 256))],
        ['an offset without the band', edit('cut-alone', (c) => delete c.cut_band)],
      ] as const;
      const object = 'PARTS_FIELD_TYPE part "forearm_r" field "limb" "cap"';
      const back = serializeParts(readParts(pj)) === readFileSync(pj, 'utf8');
      return [back && planted.every(([, e]) => codes(e).startsWith(object)), `read back byte for byte: ${back ? 'yes' : 'NO'}; planted: ${planted.map(([w, e]) => `${w} -> ${codes(e).slice(0, 70)}`).join('; ')}`];
    },
  );
}

/**
 * Issue #400: when two forearms cut from the same source part (`arm`, `handwear-r`) have overlapping hand keypoint
 * regions (`r = L / 2` around each wrist), `assignOverlappingHands` gives the overlapping hand region and any finger
 * sliver island that leaves `back`'s hand disc to `front`'s forearm whole, and ends `back`'s forearm at its cuff
 * (`L - r = L / 2` from `back`'s elbow).
 *
 * Here `sleeve_r1` runs `[15, 30] -> [27, 46]` (`dx = 12, dy = 16`, so `L0 = 20`, unit axis `(0.6, 0.8)`, wrist disc
 * `r0 = 10` around `[27, 46]`, cuff at `proj0 = 10`) and `sleeve_l1` runs `[45, 30] -> [33, 46]` (`dx = -12, dy = 16`,
 * `L1 = 20`, wrist disc `r1 = 10` around `[33, 46]`). The wrists are 6 px apart (`6 <= 20`), the two hands overlap
 * across `21..39 x 39..52`, and a finger sliver at `15..21 x 41..44` touches the hand block at `x = 21` while reaching
 * `(15, 41)` where `proj0 = 8.8 <= 10` and `(15 - 27)^2 + (41 - 46)^2 = 169 > 100`.
 */
function runOverlappingHandsCases(say: (name: string, ok: boolean, detail: string, why: string) => void, root: string): void {
  const d = join(root, 'overlapping-hands');
  const armRects = [
    { x0: 12, y0: 10, x1: 18, y1: 30, colour: C },
    { x0: 42, y0: 10, x1: 48, y1: 30, colour: C },
    { x0: 13, y0: 30, x1: 20, y1: 39, colour: C },
    { x0: 39, y0: 30, x1: 47, y1: 42, colour: C },
    { x0: 21, y0: 39, x1: 39, y1: 52, colour: C },
    { x0: 15, y0: 41, x1: 21, y1: 44, colour: C },
  ];
  writeRun(join(d, 'full'), LIMB_FULL.map((l) => (l.name === 'handwear-r' ? { ...l, rects: armRects } : l)));
  writeRun(join(d, 'head'), FRAMED_HEAD);
  writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
  const bones: Array<Record<string, unknown>> = [
    { name: 'hip', parent: 'root', at: [32, 8] },
    { chain: 'sleeve_r', parent: 'hip', points: [[15, 10], [15, 30]], tip: [27, 46] },
    { chain: 'sleeve_l', parent: 'hip', points: [[45, 10], [45, 30]], tip: [33, 46] },
    { chain: 'leg_r', parent: 'hip', points: [[34, 10], [34, 30]], tip: [34, 50] },
    { chain: 'leg_l', parent: 'hip', points: [[48, 10], [48, 30]], tip: [48, 50] },
    { name: 'foot_r', parent: 'leg_r1', at: [34, 50], inherit: 'noRotationOrReflection' },
    { name: 'foot_l', parent: 'leg_l1', at: [48, 50], inherit: 'noRotationOrReflection' },
  ];
  const limbs: Record<string, { segments: Array<Record<string, unknown>> }> = {
    ...structuredClone(LIMBS),
    arm_l: {
      segments: [
        { part: 'upperarm_l', from: 'arm', bone: 'sleeve_l0' },
        { part: 'forearm_l', from: 'arm', bone: 'sleeve_l1', joint: 'elbow' },
      ],
    },
  };
  writeFileSync(join(d, 'config.json'), JSON.stringify(limbConfig(limbs, bones)));
  const out = join(d, 'out');
  const stageOut = assembleStage(
    { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
    { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
    () => {},
  );
  const placed = (name: string): PlacedPart => stageOut.images.find((q) => q.record.name === name) as PlacedPart;
  const forearmR = placed('forearm_r');
  const forearmL = placed('forearm_l');
  const maskOf = (p: PlacedPart): Mask => {
    const m = newMask(p.image.width, p.image.height);
    for (let i = 0; i < m.data.length; i++) if (p.image.data[i * 4 + 3] > 0) m.data[i] = 1;
    return m;
  };
  const rComps = connectedComponents(maskOf(forearmR), 4).count - 1;
  const lComps = connectedComponents(maskOf(forearmL), 4).count - 1;

  // Check every opaque rig pixel of forearm_r below the elbow line (y >= 30, i.e. outside its elbow cap):
  // none may exceed cuff0 = 10 along sleeve_r1, and none may lie inside either wrist disc (r = 10 around [27, 46] or [33, 46]).
  let rPastCuff = 0;
  let rInHandDisc = 0;
  for (let y = 0; y < forearmR.image.height; y++) {
    for (let x = 0; x < forearmR.image.width; x++) {
      if (forearmR.image.data[(y * forearmR.image.width + x) * 4 + 3] === 0) continue;
      const rx = forearmR.record.x + x + 0.5;
      const ry = forearmR.record.y + y + 0.5;
      if (ry >= 30 && 0.6 * (rx - 15) + 0.8 * (ry - 30) > 10 + 1e-9) rPastCuff++;
      const d0 = (rx - 27) * (rx - 27) + (ry - 46) * (ry - 46);
      const d1 = (rx - 33) * (rx - 33) + (ry - 46) * (ry - 46);
      if (d0 <= 100 || d1 <= 100) rInHandDisc++;
    }
  }
  // Check that forearm_l holds the entire overlapping hand block (21..39 x 39..52) and finger sliver (15..21 x 41..44).
  const lHas = (rx: number, ry: number): boolean => {
    const lx = rx - forearmL.record.x;
    const ly = ry - forearmL.record.y;
    if (lx < 0 || ly < 0 || lx >= forearmL.image.width || ly >= forearmL.image.height) return false;
    return forearmL.image.data[(ly * forearmL.image.width + lx) * 4 + 3] === 255;
  };
  let lHandMissing = 0;
  for (let y = 39; y < 52; y++) for (let x = 21; x < 39; x++) if (!lHas(x, y)) lHandMissing++;
  for (let y = 41; y < 44; y++) for (let x = 15; x < 21; x++) if (!lHas(x, y)) lHandMissing++;

  // Planted mutant: plain nearestLimb + segmentOf without assignOverlappingHands splits the hand down x = 30, giving
  // forearm_r pixels inside the wrist disc, and clipping only proj0 > 10 without transferring outside-disc islands
  // leaves the finger sliver pixels at x 15..16, y 41..42 (where proj0 <= 10) as a 2nd component on forearm_r.
  const chains: ReadonlyArray<readonly [number, number][]> = [
    [[15, 10], [15, 30], [27, 46]],
    [[45, 10], [45, 30], [33, 46]],
  ];
  const jR = [null, jointLine([15, 10], [15, 30], [27, 46])];
  const jL = [null, jointLine([45, 10], [45, 30], [33, 46])];
  let plainRInHandDisc = 0;
  let cuffOnlyRIslands = 0;
  const cuffOnlyMask = newMask(64, 64);
  for (const q of armRects) {
    for (let y = q.y0; y < q.y1; y++) {
      for (let x = q.x0; x < q.x1; x++) {
        const lb = nearestLimb(chains, x, y);
        const sg = segmentOf(lb === 0 ? jR : jL, 0, 1, x, y);
        if (lb === 0 && sg === 1) {
          if ((x + 0.5 - 27) * (x + 0.5 - 27) + (y + 0.5 - 46) * (y + 0.5 - 46) <= 100) plainRInHandDisc++;
          if (0.6 * (x + 0.5 - 15) + 0.8 * (y + 0.5 - 30) <= 10) cuffOnlyMask.data[y * 64 + x] = 1;
        }
      }
    }
  }
  cuffOnlyRIslands = connectedComponents(cuffOnlyMask, 4).count - 1;

  // Negative control: when the wrists are far apart ([15, 50] and [45, 50], distance 30 > 10 + 10 = 20),
  // assignOverlappingHands leaves own and segOverride untouched.
  const apartOwn = new Int32Array(16).fill(0);
  const apartSeg = new Int32Array(16).fill(-1);
  assignOverlappingHands(
    { limb: 0, seg: 1, elbow: [15, 30], wrist: [15, 50], isSeg: () => true },
    { limb: 1, seg: 1, elbow: [45, 30], wrist: [45, 50], isSeg: () => true },
    4,
    4,
    apartOwn,
    apartSeg,
  );

  say(
    'AS474_OVERLAPPING_HANDS_GO_TO_THE_FRONT_FOREARM_WHOLE_WITH_BACK_ENDING_AT_ITS_CUFF_AND_ZERO_ISLANDS',
    rPastCuff === 0 &&
      rInHandDisc === 0 &&
      rComps === 1 &&
      lHandMissing === 0 &&
      lComps === 1 &&
      plainRInHandDisc > 0 &&
      cuffOnlyRIslands === 2 &&
      apartOwn.every((v) => v === 0) &&
      apartSeg.every((v) => v === -1),
    `with assignOverlappingHands: forearm_r past cuff=${rPastCuff}, in hand disc=${rInHandDisc}, components=${rComps}; forearm_l missing hand/sliver px=${lHandMissing}, components=${lComps}; planted plain nearestLimb forearm_r in hand disc=${plainRInHandDisc}, cuff-only forearm_r components=${cuffOnlyRIslands}; wrists apart untouched=${apartSeg.every((v) => v === -1)}`,
    'issue #400: when two forearms cut from one part have overlapping wrist discs (r = L/2), nearestLimb splits the clasped hands down the middle and leaves finger slivers behind; assignOverlappingHands ends the back forearm at its cuff (L - r) and hands the overlapping hand region and any outside-disc island to the front forearm whole',
  );
}

/**
 * Issue #444: on a wide limb covered by another crossed limb in front, `edge: "feather"` scales the upper piece's
 * pixels closest to the joint line (`along = -0.5`) down to alpha <= `OPAQUE_ALPHA_ABOVE` (8) and lowers the rest of
 * the feather ramp below `CORE_ALPHA` (250). Here `arm_r` (`full:handwear-r`) is 36 px wide (`x 2..38, y 8..52`,
 * elbow at `[20, 30]`, radius 18, `feather_radius` 16.093 px), so row `y = 29` (`along = -0.5`) has pixels faded to
 * alpha 7..8 (`<= 8`), and `arm_l` (`full:author:handwear-l`, drawn after `arm` in the plan) crosses in front over
 * `x 2..18, y 22..52`, covering the left side of `arm_r`'s elbow while leaving `x 18..38, y 14..30` uncrossed.
 */
function runCrossedLimbFeatherCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  { buildRig, codes, readPartSet, refusals }: Pick<AssembleSuiteDependencies, 'buildRig' | 'codes' | 'readPartSet' | 'refusals'>,
): void {
  const armRRects = [{ x0: 2, y0: 8, x1: 38, y1: 52, colour: C }];
  const armLRects = [{ x0: 2, y0: 22, x1: 18, y1: 52, colour: C }];
  const baseLayers = [{ name: 'handwear-r', depth: 0.5, rects: armRRects }];
  const crossedLayers = [...baseLayers, { name: 'author:handwear-l', depth: 0.4, rects: armLRects }];

  const buildCase = (
    label: string,
    crossed: boolean,
    forearmREdge: { edge?: 'feather'; cap_shape?: 'disc' },
  ): { r: ReturnType<typeof assemble>; out: string } => {
    const d = join(root, label);
    writeRun(join(d, 'full'), crossed ? crossedLayers : baseLayers);
    writeRun(join(d, 'head'), FRAMED_HEAD);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
    const plan: Array<[string, 'full' | 'head', string]> = crossed
      ? [['arm', 'full', 'handwear-r'], ['arm_l_src', 'full', 'author:handwear-l']]
      : [['arm', 'full', 'handwear-r']];
    const bones: Array<Record<string, unknown>> = [
      { name: 'hip', parent: 'root', at: [32, 8] },
      { chain: 'sleeve_r', parent: 'hip', points: [[20, 8], [20, 30]], tip: [20, 52] },
      ...(crossed ? [{ chain: 'sleeve_l', parent: 'hip', points: [[10, 22], [10, 38]], tip: [10, 52] }] : []),
    ];
    const limbs: Record<string, { segments: Array<Record<string, unknown>> }> = {
      arm_r: {
        segments: [
          { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
          { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', ...forearmREdge },
        ],
      },
      ...(crossed
        ? {
            arm_l: {
              segments: [
                { part: 'upperarm_l', from: 'arm_l_src', bone: 'sleeve_l0' },
                { part: 'forearm_l', from: 'arm_l_src', bone: 'sleeve_l1', joint: 'elbow' },
              ],
            },
          }
        : {}),
    };
    const cfg = assembleConfig({ plan, extend: [] });
    const regions: Record<string, string> = {};
    for (const l of Object.values(limbs)) for (const s of l.segments) regions[String(s.part)] = String(s.bone);
    writeFileSync(join(d, 'config.json'), JSON.stringify({ ...cfg, limbs, bones, regions }));
    const out = join(d, 'out');
    const r = assembleStage(
      { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
      () => {},
    );
    return { r, out };
  };

  // Bar 1: crossed limb parts with edge: "feather" on the back limb's elbow.
  const crossedFeather = buildCase('crossed-feather', true, { edge: 'feather' });
  const uncrossedFeather = buildCase('uncrossed-feather', false, { edge: 'feather' });
  const upperRec = crossedFeather.r.parts.parts.find((q) => q.name === 'upperarm_r') as PartRecord;
  const foreRec = crossedFeather.r.parts.parts.find((q) => q.name === 'forearm_r') as PartRecord;
  const upperPlaced = crossedFeather.r.images.find((q) => q.record.name === 'upperarm_r') as PlacedPart;

  // Count the pixels on row y = 29 in the uncrossed taken core (x 20..35, outside arm_l's 5x5 rim x < 20 and arm_r's
  // outer 5x5 rim x >= 36) whose feathered alpha was scaled down to <= OPAQUE_ALPHA_ABOVE (8).
  const band = foreRec.limb?.cap?.feather_radius ?? 0;
  let subOpaqueTaken = 0;
  for (let x = 20; x < 36; x++) {
    const along = 29 + 0.5 - 30;
    const across = -(x + 0.5 - 20);
    if (across * across + along * along > band * band) continue;
    const na = Math.floor(255 * featherWeight(band, along, across, 0) + 0.5);
    if (na <= 8) subOpaqueTaken++;
  }

  // Compare the rendered seam across the uncrossed half of the elbow feather (x 18..38, y 14..30) against the uncrossed build.
  let maxSeamDiff = 0;
  for (let y = 14; y < 30; y++) {
    for (let x = 18; x < 38; x++) {
      const p = (y * 64 + x) * 4;
      for (let c = 0; c < 4; c++) {
        maxSeamDiff = Math.max(maxSeamDiff, Math.abs(crossedFeather.r.recomposite.data[p + c] - uncrossedFeather.r.recomposite.data[p + c]));
      }
    }
  }

  // Bar 2: the same crossed-arms fixture with cap_shape: "disc" on forearm_r.
  const crossedDisc = buildCase('crossed-disc', true, { cap_shape: 'disc' });
  const discUpperRec = crossedDisc.r.parts.parts.find((q) => q.name === 'upperarm_r') as PartRecord;
  const discForeRec = crossedDisc.r.parts.parts.find((q) => q.name === 'forearm_r') as PartRecord;

  // Bar 3 (Mutant A): leaving the sub-opaque feathered pixels in `projected` makes visibilityCounts fire ASSEMBLE_COUNTS_ADD_UP.
  const fullUpper = newRaster(64, 64);
  for (let y = 0; y < upperPlaced.record.h; y++) {
    for (let x = 0; x < upperPlaced.record.w; x++) {
      const s = (y * upperPlaced.record.w + x) * 4;
      const d = ((upperPlaced.record.y + y) * 64 + (upperPlaced.record.x + x)) * 4;
      fullUpper.data.set(upperPlaced.image.data.subarray(s, s + 4), d);
    }
  }
  const visMask = newMask(64, 64);
  const badProjMask = newMask(64, 64);
  for (let y = 8; y < 30; y++) {
    for (let x = 2; x < 38; x++) {
      const p = y * 64 + x;
      const clear = !(x >= 2 && x < 18 && y >= 22 && y < 52);
      if (fullUpper.data[p * 4 + 3] > 8 && clear) visMask.data[p] = 1;
      // Pre-fix bug: takenMask on the uncrossed core (x 20..35, y 10..29) stayed in projected even where feather scaled alpha <= 8.
      if (x >= 20 && x < 36 && y >= 10 && y < 30) badProjMask.data[p] = 1;
    }
  }
  const mutantARefusal = refusals(() => visibilityCounts('part "upperarm_r" (full:handwear-r)', fullUpper, visMask, badProjMask));

  // Bar 3 (Mutant B): when a feathered ramp pixel (8 < alpha < 250) has drifted colour [250, 250, 250] over forearm_r's C cap,
  // pushBackFringe with featheredMask preserves the ramp, whereas without featheredMask (null) it zeroes the pixel
  // and makes visibilityCounts fire ASSEMBLE_COUNTS_ADD_UP.
  const makeStack = (): { stack: PlacedPart[]; fMask: Mask; src: Raster } => {
    const src = newRaster(4, 4);
    const low = newRaster(4, 4);
    const up = newRaster(4, 4);
    const fMask = newMask(4, 4);
    for (let p = 0; p < 16; p++) {
      src.data.set([C[0], C[1], C[2], 255], p * 4);
      low.data.set([C[0], C[1], C[2], 255], p * 4);
      up.data.set([250, 250, 250, 120], p * 4);
      fMask.data[p] = 1;
    }
    const rec = (name: string): PartRecord => ({ name, from: 'full:handwear-r', x: 0, y: 0, w: 4, h: 4, opaque_px: 16, projected_core_px: 16, source_px_taken: 16, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 });
    return { stack: [{ record: rec('forearm_r'), image: low }, { record: rec('upperarm_r'), image: up }], fMask, src };
  };
  const guardedStack = makeStack();
  pushBackFringe(guardedStack.stack, guardedStack.src, 'near-white', null, [null, guardedStack.fMask]);
  const guardedAlpha = guardedStack.stack[1].image.data[3];
  const unguardedStack = makeStack();
  pushBackFringe(unguardedStack.stack, unguardedStack.src, 'near-white', null, null);
  const unguardedAlpha = unguardedStack.stack[1].image.data[3];
  const ones = newMask(4, 4);
  ones.data.fill(1);
  const zeros = newMask(4, 4);
  const mutantBRefusal = refusals(() => visibilityCounts('part "upperarm_r" (full:handwear-r)', unguardedStack.stack[1].image, zeros, ones));

  say(
    'AS475_A_FEATHERED_JOINT_ON_A_CROSSED_LIMB_KEEPS_COUNTS_CONSISTENT_AND_MATCHES_THE_UNCROSSED_SEAM',
    subOpaqueTaken > 0 &&
      (upperRec.visible_px ?? 0) + (upperRec.occluded_px ?? 0) === upperRec.opaque_px &&
      (upperRec.visible_not_projected_px ?? -1) === (upperRec.visible_px ?? 0) - upperRec.source_px_taken &&
      maxSeamDiff <= 1 &&
      discUpperRec.opaque_px === 36 * 22 &&
      discForeRec.limb?.cap?.shape === 'disc' &&
      discForeRec.limb?.cap?.feathered_px === undefined &&
      mutantARefusal?.problems[0]?.code === 'ASSEMBLE_COUNTS_ADD_UP' &&
      mutantARefusal.problems[0].detail.startsWith(`${subOpaqueTaken} of `) &&
      guardedAlpha === 120 &&
      unguardedAlpha === 0 &&
      mutantBRefusal?.problems[0]?.code === 'ASSEMBLE_COUNTS_ADD_UP',
    `band=${band} px, sub-opaque taken on y=29: ${subOpaqueTaken} px; upperarm_r opaque=${upperRec.opaque_px} (visible=${upperRec.visible_px} + occluded=${upperRec.occluded_px}), taken=${upperRec.source_px_taken}, visible_not_projected=${upperRec.visible_not_projected_px}; max seam diff vs uncrossed=${maxSeamDiff}; disc opaque=${discUpperRec.opaque_px}, shape=${discForeRec.limb?.cap?.shape}; mutant A -> ${codes(mutantARefusal)} (${mutantARefusal?.problems[0]?.detail.slice(0, 60) ?? ''}); pushBackFringe alpha with/without featheredMask=${guardedAlpha}/${unguardedAlpha}, mutant B -> ${codes(mutantBRefusal)}`,
    'issue #444: when edge "feather" lowers upper-piece pixels to alpha <= OPAQUE_ALPHA_ABOVE (8), they leave the upper piece\'s region (the lower segment\'s cap holds the opacity there), and the rest of the feather ramp is protected in pushBackFringe so crossed limbs do not trip ASSEMBLE_COUNTS_ADD_UP or lose their joint fade',
  );

  // Issue #440: on the limb assemble fixture with a face part, one assemble call with limbs yields the exact same
  // proposal, turn, basis and built rig as the two-run path (assembling without limbs first, proposing, then assembling
  // with limbs), including under cap_shape "disc" across two layers and edge "feather", while a limb part handed to
  // propose on its own still refuses by name with PROPOSE_LIMB_PARTS.
  const draftedLimbs: Record<string, { segments: Array<Record<string, unknown>> }> = {
    leg_r: { segments: LIMBS.leg_r.segments.slice(0, 2) },
    leg_l: { segments: LIMBS.leg_l.segments.slice(0, 2) },
  };
  const run440 = (label: string, limbsBlock: Record<string, unknown> | null): string => {
    const d = join(root, label);
    writeRun(join(d, 'full'), LIMB_FULL);
    writeRun(join(d, 'head'), HEAD_LAYERS);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
    const plan: Array<[string, 'full' | 'head', string]> = [...LIMB_PLAN, ['face', 'head', 'face']];
    const baseCfg = assembleConfig({ plan, extend: [] });
    const bones440 = [...LIMB_BONES, { name: 'head', parent: 'hip', at: [22, 14] }];
    const regions440: Record<string, string> = { face: 'head' };
    if (limbsBlock !== null) {
      const taken = new Set<string>();
      for (const l of Object.values(limbsBlock) as Array<{ segments: Array<Record<string, unknown>> }>) {
        for (const s of l.segments) {
          regions440[String(s.part)] = String(s.bone);
          taken.add(String(s.from));
        }
      }
      for (const [n] of LIMB_PLAN) if (!taken.has(n)) regions440[n] = 'hip';
    } else {
      for (const [n] of LIMB_PLAN) regions440[n] = 'hip';
    }
    writeFileSync(join(d, 'config.json'), JSON.stringify({ ...baseCfg, ...(limbsBlock === null ? {} : { limbs: limbsBlock }), bones: bones440, regions: regions440 }));
    const out = join(d, 'out');
    assembleStage(
      { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
      () => {},
    );
    return out;
  };
  const discFeatherLimbs = structuredClone(LIMBS) as Record<string, { segments: Array<Record<string, unknown>> }>;
  discFeatherLimbs.arm_r.segments[1].edge = 'feather';
  discFeatherLimbs.leg_r.segments[2].cap_shape = 'disc';
  const oneRunOut = run440('one-run-limbs', draftedLimbs);
  const discFeatherOut = run440('one-run-disc-feather', discFeatherLimbs);
  const twoRunUncutOut = run440('two-run-uncut', null);
  const Pone = readPartSet(oneRunOut);
  const Pdisc = readPartSet(discFeatherOut);
  const Ptwo = readPartSet(twoRunUncutOut);
  const kp440 = parseKeypoints(
    {
      spec: KEYPOINTS_SPEC,
      space: KEYPOINTS_SPACE,
      width: 64,
      height: 64,
      source: 'limb-fixture',
      people: [
        {
          id: 'p0',
          joints: {
            r_hip: { state: 'observed', at: [34, 10] },
            r_knee: { state: 'observed', at: [34, 30] },
            r_ankle: { state: 'observed', at: [34, 50] },
            l_hip: { state: 'observed', at: [48, 10] },
            l_knee: { state: 'observed', at: [48, 30] },
            l_ankle: { state: 'observed', at: [48, 50] },
          },
        },
      ],
    },
    'kp440.json',
  );
  const J440 = toRigJoints(kp440, kp440.people[0], 64, 64);
  const runs440 = { full: readLayers(join(root, 'one-run-limbs', 'full')), head: readLayers(join(root, 'one-run-limbs', 'head')) };
  const oneProp = proposeWithBasis(Pone, J440, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const discProp = proposeWithBasis(Pdisc, J440, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const twoProp = proposeWithBasis(Ptwo, J440, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const oneFullProp = withTurn(oneProp.proposal, draftTurn(Pone, runs440));
  const discFullProp = withTurn(discProp.proposal, draftTurn(Pdisc, runs440));
  const twoFullProp = withTurn(twoProp.proposal, draftTurn(Ptwo, runs440));
  const onePropMatch = serializeProposal(oneFullProp) === serializeProposal(twoFullProp) && serializeProposal(discFullProp) === serializeProposal(twoFullProp);
  const oneBasisMatch =
    refusals(() => checkProposal(Pone, oneFullProp)) === null &&
    refusals(() => checkProposal(Pdisc, discFullProp)) === null &&
    refusals(() => checkBasis(Pone, oneProp.proposal, oneProp.basis)) === null &&
    serializeBasis(basisFile(Pone, oneProp.proposal, oneProp.basis, null)) === serializeBasis(basisFile(Ptwo, twoProp.proposal, twoProp.basis, null));
  // Build the rig directly from the single assemble run (oneRunOut) using the proposal drafted on it, vs from the two-run path's second assemble.
  const cfg440 = parseConfig({
    ...assembleConfig({ plan: [...LIMB_PLAN, ['face', 'head', 'face']], extend: [] }),
    bones: oneFullProp.bones,
    meshes: oneFullProp.meshes,
    regions: oneFullProp.regions,
    limbs: oneFullProp.limbs,
    motion: oneFullProp.motion,
  });
  const secondOut = run440('two-run-second', twoFullProp.limbs as Record<string, unknown>);
  const rigOne = buildRig(cfg440, readParts(join(oneRunOut, 'parts.json')), Pone.images);
  const rigTwo = buildRig(cfg440, readParts(join(secondOut, 'parts.json')), readPartSet(secondOut).images);
  const rigMatch = JSON.stringify(rigOne.rig) === JSON.stringify(rigTwo.rig) && JSON.stringify(rigOne.motion) === JSON.stringify(rigTwo.motion);
  const loneForearm = new PartSet(
    { rig_size: [64, 64], scale_rig_per_source: 1, ghost_px: {}, parts: Pdisc.recs.filter((r) => r.name === 'face' || r.name === 'forearm_r') },
    Pdisc.images,
  );
  const loneForearmErr = refusals(() => propose(loneForearm, J440, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  say(
    'AS476_ONE_ASSEMBLE_WITH_LIMBS_YIELDS_THE_TWO_RUN_PROPOSAL_TURN_AND_RIG_AND_REFUSES_A_STANDALONE_LIMB_PART',
    onePropMatch &&
      oneBasisMatch &&
      rigMatch &&
      loneForearmErr !== null &&
      loneForearmErr.problems.length === 1 &&
      loneForearmErr.problems[0].code === 'PROPOSE_LIMB_PARTS' &&
      loneForearmErr.problems[0].object === 'parts "forearm_r"',
    `one-run (and disc+feather) vs two-run proposal+turn identical=${onePropMatch}, basis identical=${oneBasisMatch}, rig from oneRunOut vs two-run identical=${rigMatch}; standalone forearm_r -> ${codes(loneForearmErr)}`,
    'issue #440: one assemble run with config.limbs yields the exact proposal, turn, basis and rig of the two-run path, while handing a limb part to propose on its own still refuses by name with PROPOSE_LIMB_PARTS',
  );

  // Issue #446: two legs painted in one legwear layer that cross in an X at [41, 30] — leg_r from (31, 10) through
  // (36, 20) to (51, 50) (covered) and leg_l from (51, 10) through (46, 20) to (31, 50) (covering).
  // Without split, nearest-bone cuts a vertical bisector x = 41 across the crossing and steals a wedge of leg_l's
  // silhouette into shin_r, and lint emits a crossed-limbs LINT line naming [41, 30]. With split: { line: ... } or
  // split: { edge: "painting" } on leg_l, the seam follows leg_l's edge across the crossing (0 stolen pixels, 0 leaked
  // pixels), leg_l's parts stand after leg_r's in the draw order, recomposite and setup pose match the painting, and
  // lint emits 0 crossed-limbs findings.
  const cxR446 = (y: number): number => 31 + 0.5 * (y + 0.5 - 10);
  const cxL446 = (y: number): number => 51 - 0.5 * (y + 0.5 - 10);
  const inR446 = (x: number, y: number): boolean => y >= 10 && y < 50 && Math.abs(x + 0.5 - cxR446(y)) <= 4.0;
  const inL446 = (x: number, y: number): boolean => y >= 10 && y < 50 && Math.abs(x + 0.5 - cxL446(y)) <= 4.0;
  const crossedLegwearRects: Array<{ x0: number; y0: number; x1: number; y1: number; colour: [number, number, number] }> = [];
  const crossedPaintRas = newRaster(64, 64);
  for (let i = 0; i < 64 * 64; i++) crossedPaintRas.data.set([C[0], C[1], C[2], 255], i * 4);
  for (let y = 10; y < 50; y++) {
    for (let x = 25; x < 58; x++) {
      const p = (y * 64 + x) * 4;
      if (inL446(x, y)) {
        const stroke = Math.abs(x + 0.5 - cxL446(y)) > 2.6;
        const col: [number, number, number] = stroke ? [24, 24, 32] : [210, 190, 205];
        crossedLegwearRects.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, colour: col });
        crossedPaintRas.data.set([col[0], col[1], col[2], 255], p);
      } else if (inR446(x, y)) {
        const stroke = Math.abs(x + 0.5 - cxR446(y)) > 2.6;
        const col: [number, number, number] = stroke ? [24, 24, 32] : [195, 175, 190];
        crossedLegwearRects.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, colour: col });
        crossedPaintRas.data.set([col[0], col[1], col[2], 255], p);
      } else {
        crossedPaintRas.data.set([255, 255, 255, 255], p);
      }
    }
  }
  const crossedFullLayers446 = LIMB_FULL.map((l) => (l.name === 'legwear' ? { ...l, rects: crossedLegwearRects } : l));
  const crossedBones446 = [
    { name: 'hip', parent: 'root', at: [41, 8] },
    { name: 'head', parent: 'hip', at: [22, 14] },
    { chain: 'sleeve_r', parent: 'hip', points: [[15, 10], [15, 30]], tip: [15, 50] },
    { chain: 'leg_r', parent: 'hip', points: [[31, 10], [36, 20]], tip: [51, 50] },
    { chain: 'leg_l', parent: 'hip', points: [[51, 10], [46, 20]], tip: [31, 50] },
  ];
  const makeLimbs446 = (splitL?: Record<string, unknown>, splitR?: Record<string, unknown>): Record<string, unknown> => ({
    leg_r: {
      ...(splitR === undefined ? {} : { split: splitR }),
      segments: [
        { part: 'thigh_r', from: 'legs', bone: 'leg_r0' },
        { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' },
      ],
    },
    leg_l: {
      ...(splitL === undefined ? {} : { split: splitL }),
      segments: [
        { part: 'thigh_l', from: 'legs', bone: 'leg_l0' },
        { part: 'shin_l', from: 'legs', bone: 'leg_l1', joint: 'knee' },
      ],
    },
  });
  const runCrossed446 = (label: string, limbsBlock: Record<string, unknown>): { r: ReturnType<typeof assemble>; out: string } => {
    const d = join(root, label);
    writeRun(join(d, 'full'), crossedFullLayers446);
    writeRun(join(d, 'head'), HEAD_LAYERS);
    writeFileSync(join(d, 'painting.png'), encodePngBytes(crossedPaintRas));
    const plan: Array<[string, 'full' | 'head', string]> = [
      ['legs', 'full', 'legwear'],
      ['arm', 'full', 'handwear-r'],
      ['face', 'head', 'face'],
    ];
    const baseCfg = assembleConfig({ plan, extend: [], rigScale: 1, headBox: [16, 0, 48, 32] });
    const regions446: Record<string, string> = {
      face: 'head',
      arm: 'sleeve_r0',
      thigh_r: 'leg_r0',
      shin_r: 'leg_r1',
      thigh_l: 'leg_l0',
      shin_l: 'leg_l1',
    };
    writeFileSync(join(d, 'config.json'), JSON.stringify({ ...baseCfg, limbs: limbsBlock, bones: crossedBones446, regions: regions446 }));
    const out = join(d, 'out');
    const r = assembleStage(
      { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
      () => {},
    );
    return { r, out };
  };
  const noSplit446 = runCrossed446('crossed-no-split', makeLimbs446());
  const lineSplit446 = runCrossed446('crossed-line-split', makeLimbs446({ line: [[47, 10], [27, 50]] }));
  const edgeSplit446 = runCrossed446('crossed-edge-split', makeLimbs446({ edge: 'painting' }));
  const countLegSeamFaults = (res: ReturnType<typeof assemble>): { stolenFromL: number; leakedIntoL: number } => {
    const hasAlpha = (partName: string, x: number, y: number): boolean => {
      const pl = res.images.find((q) => q.record.name === partName);
      if (pl === undefined) return false;
      const lx = x - pl.record.x;
      const ly = y - pl.record.y;
      if (lx < 0 || ly < 0 || lx >= pl.record.w || ly >= pl.record.h) return false;
      return pl.image.data[(ly * pl.record.w + lx) * 4 + 3] > 0;
    };
    let stolenFromL = 0;
    let leakedIntoL = 0;
    for (let y = 21; y < 49; y++) {
      for (let x = 25; x < 58; x++) {
        const onL = hasAlpha('thigh_l', x, y) || hasAlpha('shin_l', x, y);
        const onR = hasAlpha('thigh_r', x, y) || hasAlpha('shin_r', x, y);
        if (inL446(x, y) && !onL && onR) stolenFromL++;
        if (!inL446(x, y) && inR446(x, y) && onL) leakedIntoL++;
      }
    }
    return { stolenFromL, leakedIntoL };
  };
  const faultsNoSplit = countLegSeamFaults(noSplit446.r);
  const faultsLine = countLegSeamFaults(lineSplit446.r);
  const faultsEdge = countLegSeamFaults(edgeSplit446.r);
  const orderLine446 = lineSplit446.r.parts.parts.map((q) => q.name).join(',');
  const orderEdge446 = edgeSplit446.r.parts.parts.map((q) => q.name).join(',');
  const PnoSplit446 = readPartSet(noSplit446.out);
  const PlineSplit446 = readPartSet(lineSplit446.out);
  const PedgeSplit446 = readPartSet(edgeSplit446.out);
  const lintNoSplit = lint(PnoSplit446, {
    bones: crossedBones446 as BoneEntry[],
    meshes: {},
    regions: { face: 'head', arm: 'sleeve_r0', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' },
    limbs: makeLimbs446() as Record<string, Limb>,
  });
  const lintWithLine = lint(PlineSplit446, {
    bones: crossedBones446 as BoneEntry[],
    meshes: {},
    regions: { face: 'head', arm: 'sleeve_r0', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' },
    limbs: makeLimbs446({ line: [[47, 10], [27, 50]] }) as Record<string, Limb>,
  });
  const lintWithEdge = lint(PedgeSplit446, {
    bones: crossedBones446 as BoneEntry[],
    meshes: {},
    regions: { face: 'head', arm: 'sleeve_r0', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' },
    limbs: makeLimbs446({ edge: 'painting' }) as Record<string, Limb>,
  });
  const maxLegCompositeDiff = (res: ReturnType<typeof assemble>): number => {
    let maxD = 0;
    for (let y = 10; y < 50; y++) {
      for (let x = 25; x < 58; x++) {
        if (!inL446(x, y) && !inR446(x, y)) continue;
        const p = (y * 64 + x) * 4;
        for (let c = 0; c < 3; c++) {
          maxD = Math.max(maxD, Math.abs(res.recomposite.data[p + c] - crossedPaintRas.data[p + c]));
        }
      }
    }
    return maxD;
  };
  const legDiffLine = maxLegCompositeDiff(lineSplit446.r);
  const legDiffEdge = maxLegCompositeDiff(edgeSplit446.r);
  const crossedFindingsNoSplit = lintNoSplit.findings.filter((f) => f.kind === 'crossed-limbs');
  const crossedFindingsLine = lintWithLine.findings.filter((f) => f.kind === 'crossed-limbs');
  const crossedFindingsEdge = lintWithEdge.findings.filter((f) => f.kind === 'crossed-limbs');
  const crossedLintText = crossedFindingsNoSplit.map((f) => lintLine(f)).join(' | ');
  // Negative config refusals for invalid split declarations.
  const badSplitEmpty = refusals(() => parseConfig(limbConfig({ ...LIMBS, leg_l: { ...LIMBS.leg_l, split: {} } })));
  const badSplitBoth = refusals(() => parseConfig(limbConfig({ ...LIMBS, leg_l: { ...LIMBS.leg_l, split: { line: [[40, 10], [40, 50]], edge: 'painting' } } })));
  const badSplitZeroLen = refusals(() => parseConfig(limbConfig({ ...LIMBS, leg_l: { ...LIMBS.leg_l, split: { line: [[40, 10], [40, 10]] } } })));
  const badSplitUnshared = refusals(() => parseConfig(limbConfig({ ...LIMBS, arm_r: { ...LIMBS.arm_r, split: { edge: 'painting' } } })));
  const badSplitTwoCover = refusals(() =>
    parseConfig(
      limbConfig({
        ...LIMBS,
        leg_r: { ...LIMBS.leg_r, split: { edge: 'painting' } },
        leg_l: { ...LIMBS.leg_l, split: { edge: 'painting' } },
      }),
    ),
  );
  say(
    'AS477_CROSSED_LEGS_IN_ONE_LAYER_SPLIT_ALONG_THE_COVERING_LEG_WHEN_DECLARED_AND_EMIT_A_CROSSED_LIMBS_LINT_WHEN_NOT',
    faultsNoSplit.stolenFromL > 0 &&
      faultsLine.stolenFromL === 0 &&
      faultsLine.leakedIntoL === 0 &&
      faultsEdge.stolenFromL === 0 &&
      faultsEdge.leakedIntoL === 0 &&
      orderLine446 === 'shin_r,thigh_r,shin_l,thigh_l,arm,face' &&
      orderEdge446 === 'shin_r,thigh_r,shin_l,thigh_l,arm,face' &&
      legDiffLine === 0 &&
      legDiffEdge === 0 &&
      crossedFindingsNoSplit.length === 1 &&
      crossedLintText ===
        'LINT leg_r and leg_l on legs (full:legwear) cross at [41.0, 30.0] with no per-limb split: nearest-bone splitting cuts a straight line through the crossing; declare config.limbs.<covering>.split (line: [[x, y], ...] or edge: "painting") on the covering limb so the seam follows the limb' &&
      crossedFindingsLine.length === 0 &&
      crossedFindingsEdge.length === 0 &&
      badSplitEmpty?.problems[0]?.code === 'CONFIG_FIELD_TYPE' &&
      badSplitEmpty.problems[0].object === 'config.limbs.leg_l.split' &&
      badSplitBoth?.problems[0]?.code === 'CONFIG_FIELD_TYPE' &&
      badSplitBoth.problems[0].object === 'config.limbs.leg_l.split' &&
      badSplitZeroLen?.problems[0]?.code === 'CONFIG_FIELD_TYPE' &&
      badSplitZeroLen.problems[0].object === 'config.limbs.leg_l.split.line' &&
      badSplitUnshared?.problems[0]?.code === 'CONFIG_FIELD_TYPE' &&
      badSplitUnshared.problems[0].object === 'config.limbs.arm_r.split' &&
      badSplitTwoCover?.problems[0]?.code === 'CONFIG_FIELD_TYPE' &&
      badSplitTwoCover.problems[0].object === 'config.limbs.leg_r.split',
    `without split: ${faultsNoSplit.stolenFromL} px of leg_l stolen by leg_r, lint="${crossedLintText}"; with split.line: stolen=${faultsLine.stolenFromL}, leaked=${faultsLine.leakedIntoL}, maxLegDiff=${legDiffLine}, lint=${crossedFindingsLine.length}; with split.edge="painting": stolen=${faultsEdge.stolenFromL}, leaked=${faultsEdge.leakedIntoL}, maxLegDiff=${legDiffEdge}, lint=${crossedFindingsEdge.length}; order=${orderLine446}; refusals=${[codes(badSplitEmpty), codes(badSplitBoth), codes(badSplitZeroLen), codes(badSplitUnshared), codes(badSplitTwoCover)].join(',')}`,
    'issue #446: crossed legs in one legwear layer split along the covering leg\'s declared line or painted outline edge instead of a nearest-bone bisector, draw the covering leg in front, and emit a crossed-limbs LINT when no split is declared',
  );
}

export function runAssemblyConfigControls(
  dir: string,
  say: FixtureCaseReporter,
  { codes, readOr, refusals, runCli, withoutAssemblyConfig }: Pick<AssembleSuiteDependencies, 'codes' | 'readOr' | 'refusals' | 'runCli' | 'withoutAssemblyConfig'>,
): void {
  // The flat fixture's short bottomwear produces coincident drafted skirt joints at this scale.
  const initial = assembleConfig({ plan: PLAN.filter(([name]) => name !== 'bottomwear') });
  Object.assign(initial.assemble as object, { edited_parts: { dir: '.', receipts: [] } });
  writeAssembleFixture(dir, initial);
  const config = join(dir, 'config.json');
  const out = join(dir, 'out');
  const partsDir = join(out, 'rig');
  const manifest = join(partsDir, 'parts.json');
  const source = join(dir, 'painting.png');
  const runs = ['--full', join(dir, 'full'), '--head', join(dir, 'head')];
  const assembleArgs = ['assemble', '--source', source, ...runs, '--config', config, '--out', out];
  const rig = (label: string) => runCli(['rig', '--parts', partsDir, '--config', config, '--out', join(dir, label)]);
  const refusalLine = (result: { out: string }) => result.out.split('\n').find(line => /^\s*FAIL  /.test(line))?.trim() ?? 'no CLI refusal';
  const assembled = runCli(assembleArgs);
  const before = assembled.status === 0 ? readParts(manifest) : null;
  const reading = before?.assembly_config;
  const beforeText = readOr(manifest);
  const fields = reading?.fields.map(row => row.name) ?? [];
  say('AS1385_ASSEMBLE_WRITES_A_ROUND_TRIPPING_CONFIG_READING',
    assembled.status === 0 && before !== null && reading !== undefined && serializeParts(before) === beforeText &&
      ['assemble.plan', 'assemble.rig_scale', 'seethrough.head_box'].every(name => fields.includes(name)) &&
      !fields.includes('assemble') && !fields.includes('assemble.edited_parts') && !fields.includes('turn'),
    `assemble exit ${assembled.status}; ${fields.join(', ') || refusalLine(assembled)}`,
    'the normal assemble command writes a readable digest and field digests and omits the empty edit ledger');
  if (reading === undefined || before === null) return;

  const proposed = runCli(['propose', '--parts', partsDir, '--source', source, ...runs, '--no-bust', 'synthetic blocks',
    '--write-config', config, '--out', join(dir, 'proposal')]);
  const staleDetail = 'assembly config changed at config.turn; re-run assemble from the current config';
  const notes = proposed.out.split('\n').filter(line => line.startsWith('note: assembly config changed'));
  say('AS1385_PROPOSE_NAMES_THE_STALE_TURN_WITHOUT_REWRITING_PARTS',
    proposed.status === 0 && notes.join('\n') === `note: ${staleDetail}` && readOr(manifest) === beforeText,
    `propose exit ${proposed.status}; ${notes.join(' | ') || refusalLine(proposed)}`,
    'the draft adds turn relationships to a config after the parts have already been written');

  const proposedText = readOr(config);
  const staleRig = rig('stale-rig');
  const from = join(partsDir, 'parts', 'face.png');
  const editedPath = join(dir, 'edited-face.png');
  const editedPart = (): ReturnType<typeof runCli> => {
    const edited = readPng(from);
    edited.data[0] ^= 1;
    writePng(editedPath, edited);
    return runCli(['edited-part', '--config', config, '--part', 'face', '--file', editedPath, '--from', from,
      '--editor', 'synthetic control', '--parts', manifest]);
  };
  const staleEdit = editedPart();
  const namesStaleTurn = (result: ReturnType<typeof runCli>): boolean =>
    result.status === 1 && refusalLine(result).startsWith(`FAIL  ASSEMBLY_CONFIG_STALE: ${config} — ${staleDetail}`);
  say('AS1385_RIG_AND_EDITED_PART_REFUSE_THE_STALE_MANIFEST',
    namesStaleTurn(staleRig) && namesStaleTurn(staleEdit) && !existsSync(join(dir, 'stale-rig', 'rig.json')) &&
      readOr(config) === proposedText && readOr(manifest) === beforeText,
    `rig exit ${staleRig.status}, ${refusalLine(staleRig)}; edited-part exit ${staleEdit.status}, ${refusalLine(staleEdit)}`,
    'either door refuses the existing manifest before emitting a rig or appending a receipt');

  const legacy = join(dir, 'legacy');
  mkdirSync(legacy);
  cpSync(join(partsDir, 'parts'), join(legacy, 'parts'), { recursive: true });
  copyFileSync(join(partsDir, 'painting_in_rig.png'), join(legacy, 'painting_in_rig.png'));
  writeFileSync(join(legacy, 'parts.json'), withoutAssemblyConfig(beforeText));
  const legacyError = refusals(() => readRigInputs(config, legacy));
  const malformed = [
    { ...reading, sha256: 'malformed' },
    { ...reading, sha256: (reading.sha256.startsWith('0') ? '1' : '0') + reading.sha256.slice(1) },
    { ...reading, fields: reading.fields.map((row, i) => i === 0 ? { ...row, sha256: 'malformed' } : row) },
  ].map((assembly_config, i) => {
    const planted = join(dir, `malformed-${i}.json`);
    writeFileSync(planted, JSON.stringify({ ...before, assembly_config }));
    return refusals(() => readParts(planted));
  });
  say('AS1385_LEGACY_MANIFEST_LOADS_AND_INVALID_DIGESTS_ARE_NAMED',
    legacyError === null && readParts(join(legacy, 'parts.json')).assembly_config === undefined &&
      malformed.every(error => error?.problems.length === 1 && error.problems[0].code === 'PARTS_FIELD_TYPE' &&
        error.problems[0].object.endsWith(' field "assembly_config"')),
    `legacy rig inputs: ${codes(legacyError)}; malformed aggregate, mismatched aggregate and malformed field: ${malformed.map(codes).join(' | ')}`,
    'the field may be absent on older manifests; a present digest must be well formed and agree with its field digests');

  const refreshed = runCli(assembleArgs);
  const after = refreshed.status === 0 ? readParts(manifest) : null;
  const greenRig = rig('fresh-rig');
  const refreshNote = 'note: reassembled parts after changes to config.turn';
  say('AS1385_REASSEMBLE_NAMES_CHANGED_KEYS_AND_RIG_ACCEPTS_THE_REFRESHED_PARTS',
    refreshed.status === 0 && refreshed.out.split('\n').includes(refreshNote) && after?.assembly_config !== undefined &&
      after.assembly_config.sha256 !== reading.sha256 && greenRig.status === 0 && existsSync(join(dir, 'fresh-rig', 'rig.json')),
    `assemble exit ${refreshed.status}, ${refreshed.out.includes(refreshNote) ? refreshNote : refusalLine(refreshed)}; rig exit ${greenRig.status}${greenRig.status === 0 ? '' : `, ${refusalLine(greenRig)}`}`,
    'reusing the assembly output replaces its old digest and makes the actual rig command accept the new parts');
  if (after?.assembly_config === undefined) return;

  const cfg = JSON.parse(proposedText) as { motion: Record<string, unknown> };
  writeFileSync(join(dir, 'extra-motion.json'), JSON.stringify({ spec: ANIMATIONS_FROM_SPEC, animations: { settle: { duration: 1, tracks: [] } } }));
  const physics = (bone: string, strength: number) => ({
    type: 'physics', name: `${bone}_physics`, bone, rotate: 1, inertia: 0.5, strength, damping: 0.85, mass: 1, mix: 1,
  });
  const variant = (label: string, fields: Record<string, unknown>): string => {
    const at = join(dir, `${label}.json`);
    writeFileSync(at, JSON.stringify({ ...cfg, ...fields }));
    return at;
  };
  const animation = variant('animation', { motion: { ...cfg.motion, animations_from: 'extra-motion.json' } });
  const hair = variant('hair', { constraints: [physics('hairback_r0', 60)] });
  const tunedHair = variant('tuned-hair', { constraints: [physics('hairback_r0', 40)] });
  const robe = variant('robe', { constraints: [physics('hairback_r0', 40), physics('robe_r0', 60)] });
  const unchanged = [animation, hair, tunedHair].map(at => ({
    name: basename(at), same: assemblyConfigReading(at, after).sha256 === after.assembly_config?.sha256,
    error: refusals(() => readRigInputs(at, partsDir)),
  }));
  const physicsError = refusals(() => readRigInputs(robe, partsDir));
  const physicsChanges = assemblyConfigChanges(robe, after);
  const topwearMoves = (at: string) => turnMovingPartPair(loadEarlyConfig(at, 'assemble'))?.('topwear', 'face');
  say('AS1385_TURNED_RIG_INPUTS_STAY_FRESH_UNLESS_PHYSICS_ADDS_A_MOVING_PAIR',
    unchanged.every(q => q.same && q.error === null) && topwearMoves(tunedHair) === false && topwearMoves(robe) === true &&
      physicsChanges.join(',') === 'constraints.physics' && physicsError?.problems.length === 1 &&
      physicsError.problems[0].code === 'ASSEMBLY_CONFIG_STALE' && physicsError.problems[0].detail.includes('config.constraints.physics'),
    `${unchanged.map(q => `${q.name}: digest ${q.same ? 'same' : 'changed'}, rig inputs ${codes(q.error)}`).join('; ')}; added robe physics: ${physicsChanges.join(', ')}, ${codes(physicsError)}`,
    'hair already moves relative to the other parts; robe physics makes equal-depth topwear and face move relative to each other');

  const freshEdit = editedPart();
  const receipts = loadEarlyConfig(config, 'assemble').assemble.edited_parts?.receipts ?? [];
  const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  say('AS1385_EDITED_PART_WITH_FRESH_PARTS_PATH_RECORDS_THE_RECEIPT',
    freshEdit.status === 0 && freshEdit.out.includes('edited-part: part "face"') && receipts.length === 1 &&
      receipts[0].part === 'face' && receipts[0].sha256 === sha(editedPath) && receipts[0].from_sha256 === sha(from) &&
      receipts[0].sha256 !== receipts[0].from_sha256 && readOr(manifest) === serializeParts(after) &&
      assemblyConfigChanges(config, after).join(',') === 'assemble.edited_parts',
    `edited-part exit ${freshEdit.status}; ${receipts.length} receipt(s)${freshEdit.status === 0 ? '' : `, ${refusalLine(freshEdit)}`}`,
    'an explicit current parts.json allows the edit receipt to be written against the refreshed part PNG');
}

function runScopedYieldCases(
  dir: string,
  say: ReturnType<typeof counter>['say'],
  { codes, refusals, runCli }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'runCli'>,
): void {
  const plan = [['under', 'full', 'neck'], ['middle', 'full', 'topwear'], ['front', 'head', 'face']];
  const names = plan.map(([name]) => name);
  const run = (label: string, independent: boolean, yieldRefused?: boolean | string[], underRed = 100) => {
    const home = join(dir, label);
    const { key, seethrough, assemble: stage } = assembleConfig({ plan, extend: [], headBox: [0, 0, 64, 64], rigScale: 1 });
    const config = { key, seethrough, assemble: { ...(stage as object), yield_refused: yieldRefused } };
    const rect = (lo: number, hi: number, red: number) => ({ x0: lo, y0: lo, x1: hi, y1: hi, colour: [red, 100, 100] as [number, number, number] });
    writeAssembleFixture(home, config, paint(64, 64, [100, 100, 100], []), {
      full: [{ name: 'neck', depth: .6, rects: [rect(0, 64, underRed)] }, { name: 'topwear', depth: .4, rects: [rect(8, independent ? 28 : 56, 200)] }],
      head: [{ name: 'face', depth: .3, rects: [independent ? rect(36, 56, 200) : rect(16, 48, 200)] }],
    });
    const configPath = join(home, 'config.json'), out = join(home, 'out');
    const result = runCli(['assemble', '--source', join(home, 'painting.png'), '--full', join(home, 'full'),
      '--head', join(home, 'head'), '--config', configPath, '--out', out]);
    const png = (name: string) => readFileSync(join(out, 'rig', 'parts', name + '.png'));
    return { result, png, config, configPath, manifest: join(out, 'rig', 'parts.json') };
  };
  const off = run('scope-off', true);
  const all = run('scope-all', true, true);
  const one = run('scope-middle', true, ['middle']);
  const equal = (a: typeof off, b: typeof off, name: string) =>
    a.result.status === 0 && b.result.status === 0 && a.png(name).equals(b.png(name));
  say('AS1384_INDEPENDENT_OVERLAPS_ONLY_CHANGE_THE_SELECTED_PART_PNG',
    [off, all, one].every(r => r.result.status === 0) &&
      names.filter(name => !equal(off, one, name)).join(',') === 'middle' &&
      equal(one, all, 'middle') && !equal(off, all, 'front'),
    `exits ${[off, all, one].map(r => r.result.status).join('/')}; scoped changed: ${names.filter(name => !equal(off, one, name)).join(', ')}`,
    'both separate overlap sites yield globally, so using the global switch for a list would change the unlisted front PNG');
  const dependentOff = run('scope-dependent-off', false);
  const dependent = run('scope-dependent-middle', false, ['middle']);
  const blocked = run('scope-dependent-front', false, ['front']);
  const nothing = 'ASSEMBLE_YIELD_NOTHING: part "front" — no eligible projection refusal to yield in the base or alternate sets';
  say('AS1384_DEPENDENT_OVERLAP_KEEPS_UNLISTED_PNGS_AND_REPORTS_BLOCKED_YIELD',
    [dependentOff, dependent, blocked].every(r => r.result.status === 0) &&
      names.filter(name => !equal(dependentOff, dependent, name)).join(',') === 'middle' &&
      names.every(name => equal(dependentOff, blocked, name)) &&
      blocked.result.out.includes(nothing) && !dependent.result.out.includes('ASSEMBLE_YIELD_NOTHING'),
    `exits ${[dependentOff, dependent, blocked].map(r => r.result.status).join('/')}; ${blocked.result.out.split('\n').find(line => line.includes('ASSEMBLE_YIELD_NOTHING')) ?? 'no named report'}`,
    'selecting front alone leaves the mismatching middle holder in place; selecting middle alone leaves front opaque');
  const seamOff = run('scope-seam-off', false, undefined, 175);
  const seamOn = run('scope-seam-on', false, ['middle'], 175);
  let seamProof = false;
  let seamDetail = `assemble exits ${seamOff.result.status}/${seamOn.result.status}`;
  if (seamOff.result.status === 0 && seamOn.result.status === 0) {
    const middleBefore = decodePngBytes(seamOff.png('middle'), 'middle before');
    const middleAfter = decodePngBytes(seamOn.png('middle'), 'middle after');
    const underBefore = decodePngBytes(seamOff.png('under'), 'under before');
    const underAfter = decodePngBytes(seamOn.png('under'), 'under after');
    const cleared = newMask(64, 64);
    for (let y = 0; y < middleBefore.height; y++) for (let x = 0; x < middleBefore.width; x++) {
      const alpha = 4 * (y * middleBefore.width + x) + 3;
      if (middleBefore.data[alpha] > 0 && middleAfter.data[alpha] === 0) cleared.data[(y + 8) * 64 + x + 8] = 1;
    }
    // The square has the two-pixel seam neighbourhood on each side.
    const band = dilate(cleared, 5);
    const holderChanges = (after: Raster) => {
      let rgb = 0, alpha = 0, inside = 0, outside = 0;
      for (let p = 0; p < band.data.length; p++) {
        const i = p * 4;
        if (underBefore.data[i + 3] !== after.data[i + 3]) alpha++;
        if (![0, 1, 2].some(channel => underBefore.data[i + channel] !== after.data[i + channel])) continue;
        rgb++;
        if (band.data[p] === 1) inside++; else outside++;
      }
      return { rgb, alpha, inside, outside };
    };
    const actual = holderChanges(underAfter);
    const planted = { ...underAfter, data: underAfter.data.slice() };
    planted.data[0] ^= 1;
    const mutant = holderChanges(planted);
    const withinBand = (r: typeof actual) => r.alpha === 0 && r.outside === 0;
    // Eroding 48x48 by 5x5 clears 44x44. The unchanged 32x32 front still covers the centre.
    const exposedPx = 44 * 44 - 32 * 32;
    const frontIdentical = equal(seamOff, seamOn, 'front');
    seamProof = frontIdentical && withinBand(actual) && actual.rgb === exposedPx &&
      !withinBand(mutant) && mutant.outside === 1;
    seamDetail += `; unlisted front PNG ${frontIdentical ? 'identical (0 px changed)' : 'changed'}; holder RGB ${actual.rgb}, alpha ${actual.alpha}, inside footprint plus band ${actual.inside}, outside ${actual.outside}; planted outside ${mutant.outside}`;
  }
  say('AS1384_EXPOSED_HOLDER_RGB_CHANGES_STAY_IN_THE_YIELD_AND_SEAM_FOOTPRINT',
    seamProof, seamDetail, 'the existing seam pass paints only the newly exposed part of the matching holder on this fixture; a pixel outside the band fails the same predicate');

  const noRefusal = run('scope-no-refusal', true, ['under']);
  say('AS1384_SELECTED_PART_WITH_NO_PROJECTION_REFUSAL_IS_REPORTED',
    noRefusal.result.status === 0 && names.every(name => equal(off, noRefusal, name)) &&
      noRefusal.result.out.includes('ASSEMBLE_YIELD_NOTHING: part "under"') && !off.result.out.includes('ASSEMBLE_YIELD_NOTHING'),
    `assemble exit ${noRefusal.result.status}; ${noRefusal.result.out.split('\n').find(line => line.includes('ASSEMBLE_YIELD_NOTHING')) ?? 'no named report'}`,
    'the matching under layer has no projection refusal; the observation is only available once the pixels have been assembled');
  let same: PartsError | null | undefined, changed: PartsError | null | undefined;
  if (one.result.status === 0) {
    const parts = readParts(one.manifest);
    same = refusals(() => refuseStaleAssembly(one.configPath, parts));
    writeFileSync(one.configPath, JSON.stringify({ ...one.config, assemble: { ...one.config.assemble, yield_refused: ['front'] } }));
    changed = refusals(() => refuseStaleAssembly(one.configPath, parts));
  }
  say('AS1384_CHANGED_YIELD_LIST_REFUSES_THE_STALE_ASSEMBLY',
    same === null && changed?.problems.length === 1 && changed.problems[0].code === 'ASSEMBLY_CONFIG_STALE' &&
      changed.problems[0].detail === 'assembly config changed at config.assemble.yield_refused; re-run assemble from the current config',
    `assemble exit ${one.result.status}; unchanged: ${same === undefined ? 'not read' : codes(same)}; changed: ${changed?.problems[0]?.detail ?? 'no stale refusal'}`,
    'an otherwise identical assembled manifest accepts its original list and refuses a different valid list by field');

  const configWithSelection = (value: unknown) => ({ ...one.config, assemble: { ...one.config.assemble, yield_refused: value } });
  const empty = refusals(() => parseEarlyConfig(configWithSelection([]), 'assemble'));
  const mixed = refusals(() => parseEarlyConfig(configWithSelection(['missing', 'middle', 'middle', 'topwear', 'full:topwear']), 'assemble'));
  const failures = mixed?.problems ?? [];
  say('AS1384_SCOPED_YIELD_REFUSES_EMPTY_UNKNOWN_DUPLICATE_TAG_AND_ALIAS',
    refusals(() => parseEarlyConfig(configWithSelection(['middle', 'front']), 'assemble')) === null &&
      empty?.problems.length === 1 && empty.problems[0].object === 'config.assemble.yield_refused' &&
      empty.problems[0].detail.includes('[]; use false or omit the key') && failures.length === 4 &&
      ([['CONFIG_NAME_RESOLVES', 0, 'missing'], ['CONFIG_PART_UNIQUE', 2, 'middle'],
        ['CONFIG_NAME_RESOLVES', 3, 'topwear'], ['CONFIG_NAME_RESOLVES', 4, 'full:topwear']] as const)
        .every(([code, index, value], i) => failures[i].code === code &&
          failures[i].object === `config.assemble.yield_refused[${index}]` && failures[i].detail.includes(JSON.stringify(value))),
    failures.map(problem => `${problem.code} ${problem.object} ${problem.detail}`).join(' | '),
    'only final output names resolve; malformed entries are collected in declaration order');
}

function runAssemblyProjectionControls(say: FixtureCaseReporter): void {
  const config = {
    assemble: { rig_scale: 1, plan: PLAN, stage_map: true },
    seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX },
    constraints: [
      { type: 'physics' as const, name: 'sleeve_sway', bone: 'upper', strength: 50 },
      { type: 'ik' as const, name: 'sleeve_ik', bones: ['upper'], target: 'lower' },
    ],
    motion: {
      duration: 1,
      tracks: [],
      blink: { t: 0.5, eyes: ['eye'], squash: 0.1, still: { lash: { row: 3, bone: 'lash' } } },
    },
    limbs: {
      sleeve: {
        segments: [
          { part: 'upper', from: 'topwear', bone: 'upper' },
          { part: 'lower', from: 'topwear', bone: 'lower', joint: 'elbow', cut_band: 2 },
        ],
        layout: { after: { part: 'topwear' } },
      },
    },
  };
  const projection = projectAssemblyConfig(config);
  const good = assemblyProjectionProblems(projection.rows);
  const { constraints, motion } = projection.config;
  const limbs = Object.values(stageFields(config).limbs ?? {});
  // @ts-expect-error The assembly limb view excludes the rig-only layout field.
  const layouts = limbs.map(({ layout }) => layout);
  say('AS1390_ASSEMBLY_PROJECTION_BINDS_ITS_SELECTED_FIELDS',
    good.length === 0 && limbs.length === 1 && limbs[0].segments[1].cut_band === 2 &&
      !Object.hasOwn(limbs[0], 'layout') && layouts[0] === undefined &&
      JSON.stringify(constraints) === '[{"type":"physics","bone":"upper"}]' &&
      JSON.stringify(motion) === '{"blink":{"still":{"lash":{"bone":"lash"}}}}',
    `${Object.keys(projection.rows).length} entries; ${good.join(' | ') || 'no binding faults'}`,
    'the projection retains joint cut geometry, physics binding and the blink carrier while dropping the other rig fields');

  const unbound = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.unbound_plant': { value: true },
  });
  say('AS1390_UNBOUND_ASSEMBLY_FIELD_IS_NAMED',
    unbound.length === 1 && unbound[0] === 'config.assemble.unbound_plant is projected without a digest binding or exemption',
    unbound.join(' | '), 'adding a projected input requires a binding or an explicit exemption');

  const stageMap = projection.rows['assemble.stage_map'];
  const hashed = assemblyProjectionProblems({
    ...projection.rows,
    'digest_plant': { value: true, bindings: { 'assemble.stage_map': () => undefined } },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_A_DIGEST_BINDS_THE_FIELD',
    hashed.length === 1 && hashed[0] === 'config.assemble.stage_map has an exemption and a digest binding',
    hashed.join(' | '), 'a declared hash binding makes the exemption stale even when the digest value is absent');

  const unprojected = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.stage_map': { exemption: stageMap.exemption },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_THE_FIELD_IS_UNPROJECTED',
    unprojected.length === 1 && unprojected[0] === 'config.assemble.stage_map has an exemption but is not projected',
    unprojected.join(' | '), 'an exemption requires a corresponding selected value');
}

export function runAssembleSuite(dependencies: AssembleSuiteDependencies): number {
  const {
    ROOT, buildArgs, codes, entries, failLine, failLines, filesUnder, fixtureInput, paintedLayer,
    readPartSet, refusals, runCli, temp, withLayer, withoutAssemblyConfig,
  } = dependencies;
  function readWrapperPngStamp(out: string): RunStamp | null {
    const file = join(out, RUN_STAMP_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as RunStamp : null;
  }

  function runWrapperPngStampChecks(dir: string, say: FixtureCaseReporter): void {
    type WrapperPngRow = NonNullable<RunStamp['wrapper_pngs']>[number];
    const { renameSync } = require('node:fs') as typeof import('node:fs');
    const { writeVisibilityRecord } = require('../../src/visibility.ts') as typeof import('../../src/visibility.ts');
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

  section('assemble: the stage, on generated runs');
  const { say, bad } = counter();
  const dir = temp('assemble');
  try {
    runAssemblyProjectionControls(say);
    runWrapperPngStampChecks(join(dir, 'wrapper-png-stamp'), say);
    runAssemblyConfigControls(join(dir, 'assembly-config'), say, dependencies);
    runRegionToleranceBindingChecks(join(dir, 'region-tolerance'), (name, ok, detail) => say(name, ok, detail, 'issue #1393: generated region take; a changed tolerance and a stamp without the new field'));
    runRequirementsNamedChecks(join(dir, 'requirements-named'), (name, ok, detail) => say(name, ok, detail, 'issue #1418: generated region take and busy-visible figure mask; the flag must name the file config.requirements declares'));
    runHiddenExtentChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1047: production assembly refuses declared enclosed source holes'));
    runOccluderConfigChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: config.assemble.occluders at every config door, each plant refused by its code'));
    runOccluderCopyChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: copied occluder colour is named with its count, silent without it, and moves no byte'));
    runDiffComponentChecks((name, ok, detail) => say(name, ok, detail, 'issue #1005: hand-counted whole-error components and planted report mutations'));
    runDiffDraftChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1369: hand-counted draft-to-draft assemble diff controls and planted refusals'));
    runPaintingExtensionChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #848: public generated controls; explicit ownership, bounds and exact painting samples'));
    runPaintingEdgeChecks((name, ok, detail) => say(name, ok, detail, 'issue #953: under visible, a part edge takes the painting\'s line and coverage; every skip reason planted next to a positive strip'));
    runGroundUnitChecks((name, ok, detail) => say(name, ok, detail, 'issue #996: the ring share and its cut-off, and the busy-ground rules on a strip next to the plain mutant that takes the ground'));
    runCropEdgeChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1075: generated two-run crop, exact integer samples, independent outside counts'));
    runPartVisibilityChecks(join(dir, 'part-visibility'), say);
    runSourceOverlapChecks(join(dir, 'source-overlaps'), say);
    runPartsCheckChecks(join(dir, 'parts-check'), (name, ok, detail) => say(name, ok, detail, 'issue #1161: generated input-integrity reports, explicit quality holes and deterministic bindings'));
    runSourceCoverChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1158: direct projection-input cover, planted memberships, empty output and alternate inheritance'));
    writeAssembleFixture(dir);
    const base = fixtureInput(dir);
    const result = assemble({ ...base, seamRule: 'near-white' });
    const got = serializeParts(result.parts);
    const want = serializeParts(EXPECTED_PARTS);
    say(
      'AS01_FIXTURE_PARTS_JSON_IS_THE_HAND_DERIVED_ONE',
      got === want,
      got === want ? `${result.parts.parts.length} parts, every field of every record and all ${Object.keys(EXPECTED_PARTS.ghost_px).length} ghost counts equal` : `got ${got}`,
      'fixtures/assemble_fixture.ts derives every count in its doc comment: exact resamples, a flat painting, rectangles whose erosions and rims are counted by hand',
    );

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
    const covered = EXPECTED_PARTS.parts.reduce((s, p) => s + p.opaque_px, 0);
    const [W, H] = EXPECTED_PARTS.rig_size;
    const f = result.figures;
    const boxes = result.images.every(({ record, image }) => image.width === record.w && image.height === record.h);
    say(
      'AS02_RECOMPOSITE_FIGURES_COUNT_ONLY_THE_UNCOVERED_PAGE',
      boxes && f.errorPx === W * H - covered && f.uncoveredErrorPx === W * H - covered,
      `error px > 40: ${f.errorPx}, uncovered: ${f.uncoveredErrorPx}; the ${W}x${H} rig less the ${covered} opaque px of five disjoint parts is ${W * H - covered}; every PNG is its record's box: ${boxes}`,
      'on a flat painting every covered pixel ends within 1 level of it (the one refused part is recoloured by the seam override), so every error pixel is uncovered white page over the painting colour',
    );

    const ghostIn = newRaster(12, 12);
    const put = (x: number, y: number, a: number): void => ghostIn.data.set([9, 9, 9, a], (y * 12 + x) * 4);
    for (let i = 0; i < 40; i++) put(i % 8, Math.floor(i / 8), 255); // 40 px: kept (the floor is inclusive)
    for (let i = 0; i < 39; i++) put(i % 12, 6 + Math.floor(i / 12), 200); // 39 px, rows 6..9: dropped
    put(11, 0, 8); // alpha 8 is not "above 8": zeroed and not counted
    const cleaned = cleanGhosts(ghostIn);
    const kept = Array.from({ length: 144 }, (_, i) => cleaned.canvas.data[i * 4 + 3]).filter((a) => a > 0).length;
    say(
      'AS03_GHOST_CLEANUP_KEEPS_COMPONENTS_AT_THE_FLOOR_AND_ZEROES_THE_REST',
      cleaned.ghostPx === 39 && kept === 40 && cleaned.canvas.data[(0 * 12 + 11) * 4 + 3] === 0 && cleaned.canvas.data[0] === 9,
      `a 40-px and a 39-px component and one alpha-8 pixel -> ${kept} px kept, ghost ${cleaned.ghostPx}, the alpha-8 pixel's alpha ${cleaned.canvas.data[11 * 4 + 3]}`,
      'the 40-px floor is inclusive, a pixel of alpha 8 or less is cleared without being counted as a ghost, colour is untouched — each is a line of assemble_parts.py clean() that a plausible rewrite gets wrong',
    );

    const framed = temp('assemble-framed');
    try {
      writeRun(join(framed, 'full'), FRAMED_FULL);
      writeRun(join(framed, 'head'), FRAMED_HEAD);
      writeFileSync(join(framed, 'painting.png'), encodePngBytes(framedPainting()));
      writeFileSync(join(framed, 'config.json'), JSON.stringify(assembleConfig({ plan: FRAMED_PLAN, extend: [] })));
      const input = fixtureInput(framed);
      const faithful = assemble({ ...input, seamRule: 'near-white' });
      const sil = assemble({ ...input, seamRule: 'silhouette' });
      const seam = (r: typeof faithful, name: string): number => r.parts.parts.find((p) => p.name === name)?.seam_override_px ?? -1;
      const [hole0, hole1, line0, line1] = [seam(faithful, 'topwear'), seam(sil, 'topwear'), seam(faithful, 'bottomwear'), seam(sil, 'bottomwear')];
      say(
        'AS04_THE_SILHOUETTE_RULE_REPAIRS_A_NEAR_WHITE_PIXEL_INSIDE_THE_FIGURE_AND_KEEPS_THE_REFERENCE_RULE',
        hole0 === 0 && hole1 === 64 && line0 > 0 && line1 >= line0 && faithful.figures.errorPx - sil.figures.errorPx === 64 + (line1 - line0) && faithful.figures.uncoveredErrorPx === sil.figures.uncoveredErrorPx,
        `navy 8x8 over the white hole of a painted frame: recoloured ${hole0} (near-white rule) / ${hole1} (silhouette); Z over a painted line the silhouette's opening removes: ${line0} / ${line1}; error px ${faithful.figures.errorPx} -> ${sil.figures.errorPx}`,
        'the reference skips every near-white painting pixel, so See-through colour over a white garment is never repaired; the silhouette admits the enclosed hole, still admits every painted pixel the reference did (a replacement rule would drop the thin line), and leaves the page round the figure protected',
      );
    } finally {
      rmSync(framed, { recursive: true, force: true });
    }

    // A full run at k = 2 samples run x / 2, so rig column 29 reads run 14.5.
    // Run columns 0..15 hold red 100 and 16.. hold 200, all opaque. cv2's
    // bicubic weights at a 0.5 fraction are (-0.09375, 0.59375, 0.59375,
    // -0.09375): taps 13..16 = 100, 100, 100, 200 give 90.625 -> 90, and column 33
    // (run 16.5, taps 100, 200, 200, 200) gives 209.375 -> 209. Bilinear would
    // give 100 and 200.
    const stepFrame = checkGeometry({ sourceW: 64, sourceH: 64, resolution: 32, headBox: [0, 0, 32, 32], rigScale: 1 });
    const step = newRaster(32, 32);
    for (let i = 0; i < 32 * 32; i++) step.data.set([i % 32 < 16 ? 100 : 200, 0, 0, 255], i * 4);
    const warped = layerToRig(step, stepFrame, 'full');
    const red = (x: number): number => warped.data[(10 * warped.width + x) * 4];
    say(
      'AS10_AN_ENLARGING_RUN_IS_RESAMPLED_BICUBIC',
      red(29) === 90 && red(33) === 209 && red(20) === 100 && red(40) === 200,
      `rig columns 20, 29, 33, 40 read red ${red(20)}, ${red(29)}, ${red(33)}, ${red(40)}`,
      'the fixture above samples only at whole run pixels, where every filter agrees; this is the one place the filter choice (cubic for k >= 1, the reference\'s INTER_AREA, answered bilinear, below) is visible',
    );

    // belowCrop + growRim by hand on a 40x16 rig, crop line row 6 (probe row 4).
    // The head part is opaque on columns 2..3, rows 0..5, so the seed band is
    // columns 0..15. The extra layer has three components below the line:
    // A (columns 4..5, rows 6..9) touches the seed rows inside the band; B
    // (columns 30..31, rows 6..9) touches them outside it; C (columns 8..9,
    // rows 12..15) is inside the band but never reaches rows 6..11. So sel = A,
    // 8 px. Its 3x3 dilation is columns 3..6, rows 5..10 = 24 px, less A (8) and
    // less (3, 5), where the head part is already opaque = 15; a front part over
    // column 6 takes 6 more, so the rim is 9.
    const bw = 40;
    const bh = 16;
    const opaqueAt = (r: Raster, cells: Array<[number, number, number, number]>): void => {
      for (const [x0, y0, x1, y1] of cells) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set([...C, 255], (y * bw + x) * 4);
    };
    const headPart = newRaster(bw, bh);
    opaqueAt(headPart, [[2, 0, 4, 6]]);
    const extra = newRaster(bw, bh);
    opaqueAt(extra, [[4, 6, 6, 10], [30, 6, 32, 10], [8, 12, 10, 16]]);
    const sel = belowCrop(headPart, extra, 6);
    const selPx = Array.from(sel.data).reduce((a, b) => a + b, 0);
    const front = newMask(bw, bh);
    for (let y = 0; y < bh; y++) front.data[y * bw + 6] = 1;
    const painting = newRaster(bw, bh);
    opaqueAt(painting, [[0, 0, bw, bh]]);
    const withSel: Raster = { width: bw, height: bh, data: new Uint8ClampedArray(headPart.data) };
    for (let p = 0; p < bw * bh; p++) if (sel.data[p] === 1) withSel.data.set(extra.data.subarray(p * 4, p * 4 + 4), p * 4);
    const rim = growRim(withSel, sel, painting, front);
    say(
      'AS11_BELOW_CROP_TAKES_WHOLE_SEEDED_COMPONENTS_AND_THE_RIM_STAYS_OFF_FRONT_PARTS',
      selPx === 8 && sel.data[6 * bw + 4] === 1 && sel.data[6 * bw + 30] === 0 && sel.data[12 * bw + 8] === 0 && rim === 9,
      `sel ${selPx} px (component A only: B at column 30 ${sel.data[6 * bw + 30] === 1 ? 'taken' : 'left'}, C below the seed rows ${sel.data[12 * bw + 8] === 1 ? 'taken' : 'left'}); rim ${rim} px`,
      'the flat fixture keeps every later part away from its rim and has one component, so the two rules it cannot see — the seed column band and the front exclusion — are held here',
    );

    // The visibility counts, in both projection rules, on the thin-strip fixture (derived in fixtures/assemble_fixture.ts).
    const strip = temp('assemble-strip');
    try {
      writeRun(join(strip, 'full'), STRIP_FULL);
      writeRun(join(strip, 'head'), FRAMED_HEAD);
      writeFileSync(join(strip, 'painting.png'), encodePngBytes(flatPainting()));
      writeFileSync(join(strip, 'config.json'), JSON.stringify(assembleConfig({ plan: STRIP_PLAN, extend: [] })));
      const input = fixtureInput(strip);
      const seen: string[] = [];
      let exact = true;
      for (const rule of PROJECT_RULES) {
        const res = assemble({ ...input, seamRule: 'near-white', projectRule: rule });
        for (const p of res.parts.parts) {
          const got: [number, number, number, number] = [p.visible_px ?? -1, p.occluded_px ?? -1, p.source_px_taken, p.visible_not_projected_px ?? -1];
          const want = STRIP_EXPECTED[rule][p.name];
          if (want === undefined || got.join(',') !== want.join(',') || (p.visible_px ?? -1) + (p.occluded_px ?? -1) !== p.opaque_px) exact = false;
          seen.push(`${rule} ${p.name} vis/occ/taken/unproj ${got.join('/')}`);
        }
      }
      const fixtureAddsUp = result.parts.parts.every((p) => (p.visible_px ?? -1) + (p.occluded_px ?? -1) === p.opaque_px && (p.visible_not_projected_px ?? Infinity) <= (p.visible_px ?? -1));
      say(
        'AS12_A_THIN_VISIBLE_STRIP_IS_UNPROJECTED_UNDER_CORE_AND_PROJECTED_UNDER_VISIBLE',
        exact && seen.length === 4 && fixtureAddsUp,
        `${seen.join('; ')}; visible + occluded = opaque on every part of both fixtures: ${fixtureAddsUp && exact}`,
        "issue #9: a part a few pixels wide has no eroded core, so under the reference's rule every visible pixel of it counts as synthesis; --project visible keeps the erosion only along a rim with a layer in front (topwear's 120 px beside the strip) and takes the rest",
      );
    } finally {
      rmSync(strip, { recursive: true, force: true });
    }

    // The identity refusals, fired by forged masks: visibilityCounts is the one place the counts are made.
    const forgePart = newRaster(4, 4);
    for (let p = 0; p < 8; p++) forgePart.data[p * 4 + 3] = 255; // rows 0..1 opaque
    const visOk = newMask(4, 4);
    for (let p = 0; p < 8; p++) visOk.data[p] = 1;
    const projOk = newMask(4, 4);
    projOk.data[0] = 1;
    const green = refusals(() => visibilityCounts('forge', forgePart, visOk, projOk));
    const visLeak = newMask(4, 4);
    visLeak.data.set(visOk.data);
    visLeak.data[12] = 1; // a transparent pixel marked visible
    const projHidden = newMask(4, 4);
    projHidden.data[0] = 1;
    projHidden.data[9] = 1; // projected, but not in the visible mask
    const leak = refusals(() => visibilityCounts('forge "leak"', forgePart, visLeak, projOk));
    const hidden = refusals(() => visibilityCounts('forge "hidden"', forgePart, visOk, projHidden));
    const leakLine = leak?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
    const hiddenLine = hidden?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
    say(
      'AS13_A_FORGED_MASK_BREAKS_A_COUNT_IDENTITY_AND_IS_REFUSED_BY_NAME',
      green === null && leakLine !== undefined && leakLine.detail.includes('visible 9 + occluded 0 = 9, opaque (alpha above 8) 8') && hiddenLine !== undefined && hiddenLine.detail.includes('1 of 2 projected pixel(s) are not visible'),
      `true masks -> ${green === null ? 'counted' : codes(green)}; a transparent pixel in the visible mask -> ${leakLine === undefined ? codes(leak) : `${leakLine.code}: ${leakLine.object} — ${leakLine.detail}`}; a projected pixel outside it -> ${hiddenLine === undefined ? codes(hidden) : `${hiddenLine.code}: ${hiddenLine.detail}`}`,
      'visible + occluded = opaque and projected within visible hold by construction; a mask that escaped its definition is a bug, so it stops the stage rather than printing a count nobody can reason about',
    );

    // Issue #25: a planted gap between two parts is listed as a hole with its box and both parts; flush parts list none.
    {
      const G = 32;
      const paint = newRaster(G, G);
      paint.data.fill(255);
      for (let y = 4; y < 28; y++) for (let x = 4; x < 28; x++) paint.data.set([...C, 255], (y * G + x) * 4);
      const part = (name: string, x0: number, y0: number, x1: number, y1: number, rgb: readonly number[], pin: ReadonlyArray<[number, number]> = []): PlacedPart => {
        const image = newRaster(x1 - x0, y1 - y0);
        for (let p = 0; p < image.width * image.height; p++) image.data.set([...rgb, 255], p * 4);
        for (const [x, y] of pin) image.data[((y - y0) * image.width + (x - x0)) * 4 + 3] = 0;
        const record = { name, from: 'full:legwear', x: x0, y: y0, w: x1 - x0, h: y1 - y0, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
        return { record, image };
      };
      const measure = (ps: PlacedPart[]): ReturnType<typeof measureRecomposite> => measureRecomposite(recomposite(ps, G, G), paint, ps);
      // The legs [4, 15) and [17, 28) x [4, 28): the gap is columns 15..16, rows 4..27 = 2 x 24 = 48 px, and each leg's
      // column beside it (14, and 17) touches it on all 24 rows, so each borders it by 24 px; equal counts keep plan order.
      const gap = measure([part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C)]);
      const flush = measure([part('leg_l', 4, 4, 16, 28, C), part('leg_r', 16, 4, 28, 28, C)]);
      // Six single pixels punched out of the left leg at column 6, rows 6, 9, …, 21: seven holes; the largest five are the gap,
      // then the four topmost pinholes, each bordered by the 8 leg pixels round it.
      const pins: Array<[number, number]> = [6, 9, 12, 15, 18, 21].map((y) => [6, y]);
      const pinned = measure([part('leg_l', 4, 4, 15, 28, C, pins), part('leg_r', 17, 4, 28, 28, C)]);
      // A 4x4 patch in a wrong colour over the right leg: covered, and more than 40 off — blue in the map, not a hole.
      const patched = [part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C), part('patch', 20, 8, 24, 12, [250, 250, 250])];
      const withPatch = measure(patched);
      const map = recompositeErrorMap(recomposite(patched, G, G), paint, patched);
      const count = (rgb: readonly number[]): number => {
        let n = 0;
        for (let p = 0; p < G * G; p++) if (map.data[p * 4] === rgb[0] && map.data[p * 4 + 1] === rgb[1] && map.data[p * 4 + 2] === rgb[2]) n++;
        return n;
      };
      // luma of C = trunc((299*100 + 587*60 + 114*40 + 500) / 1000) = 70 -> 192 + 17 = 209; of white 255 -> 192 + 63 = 255.
      const hole = gap.holes[0];
      const listedPins = pinned.holes.slice(1).map((h) => `${h.x},${h.y} ${h.px}:${h.borders.map((b) => `${b.part}${b.px}`).join('')}`);
      const lines = holeLines(gap);
      say(
        'AS14_A_PLANTED_GAP_IS_LISTED_WITH_ITS_BOX_AND_BOTH_PARTS_AND_FLUSH_PARTS_LIST_NONE',
        gap.uncoveredErrorPx === 48 &&
          gap.holeCount === 1 &&
          JSON.stringify(hole) === JSON.stringify({ px: 48, x: 15, y: 4, w: 2, h: 24, borders: [{ part: 'leg_l', px: 24 }, { part: 'leg_r', px: 24 }] }) &&
          lines.join('|') === 'uncovered holes (8-connected): 1|  uncovered hole 1: 48 px at 15,4 2x24 (between "leg_l" 24 px, "leg_r" 24 px)' &&
          flush.uncoveredErrorPx === 0 &&
          flush.holeCount === 0 &&
          flush.holes.length === 0 &&
          pinned.holeCount === 7 &&
          pinned.holes.length === HOLES_LISTED &&
          pinned.uncoveredErrorPx === 54 &&
          pinned.holes[0].px === 48 &&
          listedPins.join(' ') === '6,6 1:leg_l8 6,9 1:leg_l8 6,12 1:leg_l8 6,15 1:leg_l8' &&
          withPatch.errorPx === 48 + 16 &&
          withPatch.uncoveredErrorPx === 48 &&
          withPatch.holeCount === 1 &&
          count(MAP_UNCOVERED) === 48 &&
          count(MAP_MISMATCHED) === 16 &&
          count([209, 209, 209]) === 24 * 24 - 48 - 16 &&
          count([255, 255, 255]) === G * G - 24 * 24 &&
          map.data.every((v, i) => i % 4 !== 3 || v === 255),
        `gap: ${lines.join(' / ')}; flush: ${flush.holeCount} hole(s), ${flush.uncoveredErrorPx} uncovered px; six pinholes: ${pinned.holeCount} holes, ${pinned.holes.length} listed, then ${listedPins.join(', ')}; a wrong-colour patch: error ${withPatch.errorPx}, uncovered ${withPatch.uncoveredErrorPx}; map red ${count(MAP_UNCOVERED)}, blue ${count(MAP_MISMATCHED)}, figure grey 209 ${count([209, 209, 209])}, page 255 ${count([255, 255, 255])}`,
        "issue #25: See-through split a skirt into two legs, and the space between them was in no layer; the count said 7671 and nothing said where. The box, the two parts and the red in the map are the where — and a fixture with no gap must list nothing, or the list is noise",
      );
    }

    // Issue #119: a part's fringe below CORE_ALPHA, in a colour the painting does not hold, over a part beneath that holds
    // the pixel in the painting's colour. The issue's reproduction: two 8x4 parts on an 8x4 rig, the painting beige
    // everywhere; "sleeve" drawn first, beige at alpha 255; "body" drawn second, beige at 255 in columns 0..4 and a red
    // fringe (109, 12, 24) at alpha 235 in column 5. By hand (float composite on white, a = 235/255 = 0.92157): column 5
    // composites to 224 x 0.07843 + 109 x 0.92157 = 118.0, 197 x 0.07843 + 12 x 0.92157 = 26.5, 183 x 0.07843 + 24 x 0.92157
    // = 36.5, so it differs from the painting by 170.5 in green, over SEAM_LIMIT (60); the top cover's alpha 235 is under
    // CORE_ALPHA (250), so the seam override cannot act; the sleeve holds the pixel at 255 in exactly the painting's colour.
    // The rule clears the four column-5 pixels of "body" (one per row), held by "sleeve", and column 5 then composites to
    // the sleeve's beige exactly.
    {
      type RGBA = readonly [number, number, number, number];
      const FW = 8;
      const FH = 4;
      const BEIGE = [224, 197, 183] as const;
      const RED = [109, 12, 24] as const;
      const fill = (f: (x: number) => RGBA): Raster => {
        const r = newRaster(FW, FH);
        for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) r.data.set(f(x), (y * FW + x) * 4);
        return r;
      };
      const rec = (name: string): PartRecord => ({ name, from: 'full:topwear', x: 0, y: 0, w: FW, h: FH, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 });
      const beigePainting = fill(() => [...BEIGE, 255]);
      const everywhere = newMask(FW, FH);
      everywhere.data.fill(1);
      /** The issue's stack: an optional part beneath (`sleeve`), then `body` with `fringe` in column 5. */
      const stack = (sleeve: RGBA | null, fringe: RGBA): PlacedPart[] => {
        const body: PlacedPart = { record: rec('body'), image: fill((x) => (x < 5 ? [...BEIGE, 255] : x === 5 ? fringe : [0, 0, 0, 0])) };
        return sleeve === null ? [body] : [{ record: rec('sleeve'), image: fill(() => sleeve) }, body];
      };
      const col = (r: Raster, x: number): string => Array.from({ length: FH }, (_, y) => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4)).join(',')).join(' ');
      const maxOff = (r: Raster, x: number, want: readonly number[]): number => Math.max(...Array.from({ length: FH }, (_, y) => Math.max(...[0, 1, 2].map((c) => Math.abs(r.data[(y * r.width + x) * 4 + c] - want[c])))));
      const body = (ps: PlacedPart[]): PlacedPart => ps[ps.length - 1];
      const shown = (ps: ReturnType<typeof pushBackFringe>): string => ps.map((l) => JSON.stringify(l)).join(' ');
      const runRule = (rule: SeamRule, ps: PlacedPart[], painting: Raster = beigePainting): { pushed: ReturnType<typeof pushBackFringe>; can: Raster } => {
        const sil = rule === 'silhouette' ? everywhere : null;
        const pushed = pushBackFringe(ps, painting, rule, sil);
        seamOverride(ps, painting, rule, sil);
        return { pushed, can: recomposite(ps, FW, FH) };
      };

      const as40: string[] = [];
      let ok40 = true;
      for (const rule of SEAM_RULES) {
        // The planted defect first: the seam override alone leaves the red line, as the issue measured.
        const before = stack([...BEIGE, 255], [...RED, 235]);
        seamOverride(before, beigePainting, rule, rule === 'silhouette' ? everywhere : null);
        const lineBefore = maxOff(recomposite(before, FW, FH), 5, BEIGE);
        const ps = stack([...BEIGE, 255], [...RED, 235]);
        const { pushed, can } = runRule(rule, ps);
        const off = maxOff(can, 5, BEIGE);
        ok40 &&= lineBefore > SEAM_LIMIT && JSON.stringify(pushed) === '[[],[{"part":"sleeve","px":4}]]' && col(body(ps).image, 5) === '0,0,0,0 0,0,0,0 0,0,0,0 0,0,0,0' && off === 0 && body(ps).record.seam_override_px === 0;
        as40.push(`${rule}: seam override alone leaves column 5 ${lineBefore} off; with the rule pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5)}, recomposite column 5 ${off} off the painting`);
      }
      say(
        'AS40_A_FRINGE_IN_ANOTHER_COLOUR_OVER_A_PART_THAT_HOLDS_THE_PAINTING_IS_PUSHED_BACK',
        ok40,
        as40.join('; '),
        'issue #119: a top part\'s fringe below alpha 250 in another garment\'s colour (a scarf\'s red on the edge of a sweater layer, over the sleeve) survives the seam override, which recolours only at alpha >= 250, and draws as a red line down the sleeve; the painting shows the sleeve there, so the pixel is the sleeve\'s',
      );

      const as41: string[] = [];
      let ok41 = true;
      for (const rule of SEAM_RULES) {
        for (const [what, sleeve] of [
          ['no part beneath', null],
          ['a part beneath at alpha 249', [...BEIGE, 249]],
        ] as const) {
          const ps = stack(sleeve, [...RED, 235]);
          const sil = rule === 'silhouette' ? everywhere : null;
          const isCandidate = seamCandidates(ps, beigePainting, rule, sil).cand[5] === 1;
          const { pushed } = runRule(rule, ps);
          ok41 &&= isCandidate && pushed.every((l) => l.length === 0) && col(body(ps).image, 5) === '109,12,24,235 109,12,24,235 109,12,24,235 109,12,24,235';
          as41.push(`${rule}, ${what}: a seam candidate ${isCandidate}, pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
        }
      }
      say(
        'AS41_THE_SAME_FRINGE_WITH_NO_PART_HOLDING_THE_PIXEL_BENEATH_IS_KEPT',
        ok41,
        as41.join('; '),
        'with nothing at alpha >= 250 beneath (the figure\'s outline over the page, or a part beneath that is itself fringe) clearing the pixel would leave nothing to draw it; the fringe stays, and the pixel is still a seam candidate, so it is the holder test that keeps it',
      );

      const as42: string[] = [];
      let ok42 = true;
      for (const rule of SEAM_RULES) {
        const ps = stack([...BEIGE, 255], [...RED, 250]);
        const { pushed, can } = runRule(rule, ps);
        ok42 &&= pushed.every((l) => l.length === 0) && body(ps).record.seam_override_px === 4 && col(body(ps).image, 5) === '224,197,183,250 224,197,183,250 224,197,183,250 224,197,183,250' && maxOff(can, 5, BEIGE) <= 1;
        as42.push(`${rule}: pushed ${shown(pushed)}, body seam_override_px ${body(ps).record.seam_override_px}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
      }
      say(
        'AS42_A_RED_PIXEL_AT_ALPHA_250_IS_THE_SEAM_OVERRIDE_S_AS_BEFORE',
        ok42,
        as42.join('; '),
        'the rule acts only where the seam override cannot (alpha below CORE_ALPHA); at alpha 250 the pixel is recoloured to the painting in the top part with its alpha kept, which is the reference\'s rule, unchanged',
      );

      const as43: string[] = [];
      let ok43 = true;
      for (const rule of SEAM_RULES) {
        // A navy part beneath, 194 off the beige painting: the painting does not show it there, so nothing is pushed back.
        const ps = stack([30, 40, 90, 255], [...RED, 235]);
        const sil = rule === 'silhouette' ? everywhere : null;
        const isCandidate = seamCandidates(ps, beigePainting, rule, sil).cand[5] === 1;
        const { pushed } = runRule(rule, ps);
        ok43 &&= isCandidate && pushed.every((l) => l.length === 0) && col(body(ps).image, 5).startsWith('109,12,24,235 ');
        as43.push(`${rule}: a navy holder 194 off the painting, a seam candidate ${isCandidate}, pushed ${shown(pushed)}`);
      }
      say(
        'AS43_A_FRINGE_OVER_A_HOLDER_THE_PAINTING_DOES_NOT_SHOW_IS_KEPT',
        ok43,
        as43.join('; '),
        'a fringe that is too faint rather than the wrong colour (an earring\'s edge over hair, where the painting shows the earring) would, if cleared, hand the pixel to a holder in the wrong colour, which the seam override then paints with the front part\'s colour; the holder\'s own colour must be within SEAM_LIMIT of the painting',
      );

      const as44: string[] = [];
      let ok44 = true;
      for (const rule of SEAM_RULES) {
        // Column 5 of the painting is (190, 160, 150); a fringe (180, 150, 140) at 235 over the beige sleeve composites to
        // 183.5, 153.7, 143.4 by hand — within SEAM_LIMIT, so no candidate; the holder is 37 off, within it too.
        const edge = fill((x) => (x === 5 ? [190, 160, 150, 255] : [...BEIGE, 255]));
        const ps = stack([...BEIGE, 255], [180, 150, 140, 235]);
        const { pushed } = runRule(rule, ps, edge);
        ok44 &&= pushed.every((l) => l.length === 0) && col(body(ps).image, 5).startsWith('180,150,140,235 ');
        as44.push(`${rule}: an anti-aliased edge that composites to the painting, pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
      }
      say(
        'AS44_A_FRINGE_THAT_COMPOSITES_TO_THE_PAINTING_IS_KEPT',
        ok44,
        as44.join('; '),
        'an anti-aliased edge whose stack is within SEAM_LIMIT of the painting is the painting\'s own edge: clearing it would harden every outline between two parts',
      );

      // The stage, on generated runs (k = 1, every resample the identity; derivation in the comment): a full-run sleeve
      // "handwear-l" [10, 20) x [10, 40) and a "topwear" [20, 40) x [10, 40), both C on the flat C painting, and topwear
      // carries a fringe column at x = 19 over the sleeve, teal (20, 200, 200) at alpha 235. Column 19 composites to
      // 100 x 0.07843 + 20 x 0.92157 = 26.3 in red, 73.7 off C (40 is the painting's least channel, so near-white admits
      // it); the sleeve holds it at 255 in C. So topwear's 30 fringe pixels are pushed back, held by handwear_l; topwear is
      // left [20, 40) x [10, 40) = 600 px, box 20,10 20x30; the recomposite's error pixels are the uncovered page alone,
      // 64 x 64 - 300 - 600 = 3,196. The twin without the sleeve keeps the fringe: 630 px, box 19,10 21x30, no field.
      const stage = temp('assemble-fringe');
      try {
        const TEAL = [20, 200, 200] as const;
        const full: Parameters<typeof writeRun>[1] = [
          { name: 'handwear-l', depth: 0.6, rects: [{ x0: 10, y0: 10, x1: 20, y1: 40, colour: C }] },
          { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 10, x1: 40, y1: 40, colour: C }, { x0: 19, y0: 10, x1: 20, y1: 40, colour: [...TEAL] }] },
        ];
        const runOf = (plan: Array<[string, 'full' | 'head', string]>, label: string): { r: ReturnType<typeof assemble>; lines: string[] } => {
          const dir = join(stage, label);
          writeRun(join(dir, 'full'), full);
          // writeRun paints opaque rectangles; the fringe column is column 0 of topwear's PNG (its box starts at x 19).
          const png = join(dir, 'full', 'parts', 'topwear.png');
          const t = readPng(png);
          for (let y = 0; y < t.height; y++) t.data[(y * t.width) * 4 + 3] = 235;
          writeFileSync(png, encodePngBytes(t));
          writeRun(join(dir, 'head'), FRAMED_HEAD);
          writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
          writeFileSync(join(dir, 'config.json'), JSON.stringify(assembleConfig({ plan, extend: [] })));
          // The stage as the CLI runs it, so the printed lines are the ones an author reads.
          const lines: string[] = [];
          const out = join(dir, 'out');
          const r = assembleStage(
            { source: join(dir, 'painting.png'), full: join(dir, 'full'), head: join(dir, 'head'), config: join(dir, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
            { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
            (l) => lines.push(l),
          );
          return { r, lines };
        };
        // A refusal or a throw inside the stage is reported on both lines rather than crashing the suite.
        try {
          const sleeveRun = runOf([['handwear_l', 'full', 'handwear-l'], ['topwear', 'full', 'topwear']], 'sleeve');
          const aloneRun = runOf([['topwear', 'full', 'topwear']], 'alone');
          const withSleeve = sleeveRun.r;
          const alone = aloneRun.r;
          // The fringe line sits between the part lines and the pixel totals.
          const legacyLines817 = sleeveRun.lines.filter(l => !l.startsWith('  provenance') && !l.startsWith('  ownership:'));
          const printed = legacyLines817.findIndex((l) => l.startsWith('  fringe pushed back: '));
          const printedAt = printed > 0 && legacyLines817[printed - 1].startsWith('  topwear ') && legacyLines817[printed + 1].startsWith('  pixels: ');
          const tw = (r: ReturnType<typeof assemble>): PartRecord => r.parts.parts.find((p) => p.name === 'topwear') as PartRecord;
          const a = tw(withSleeve);
          const b = tw(alone);
          const lines = fringeLines(withSleeve.parts.parts);
          const text = serializeParts(withSleeve.parts);
          say(
            'AS45_THE_STAGE_PUSHES_A_PLANTED_FRINGE_BACK_RECORDS_IT_AND_PRINTS_IT',
            JSON.stringify(a.fringe_pushed_back) === '[{"part":"handwear_l","px":30}]' &&
              a.opaque_px === 600 &&
              a.visible_px === 600 &&
              [a.x, a.y, a.w, a.h].join(',') === '20,10,20,30' &&
              withSleeve.figures.errorPx === 3196 &&
              withSleeve.figures.uncoveredErrorPx === 3196 &&
              lines.join('|') === '  fringe pushed back: "topwear" 30 px, where the painting shows "handwear_l" 30 px' &&
              text.includes('"fringe_pushed_back": [\n        {\n          "part": "handwear_l",\n          "px": 30\n        }\n      ]') &&
              b.fringe_pushed_back === undefined &&
              b.opaque_px === 630 &&
              [b.x, b.y, b.w, b.h].join(',') === '19,10,21,30' &&
              fringeLines(alone.parts.parts).length === 0 &&
              printedAt &&
              legacyLines817[printed] === lines[0] &&
              !aloneRun.lines.some((l) => l.includes('fringe pushed back')) &&
              !serializeParts(alone.parts).includes('fringe_pushed_back'),
            `with the sleeve: topwear ${JSON.stringify(a.fringe_pushed_back)}, opaque ${a.opaque_px}, visible ${a.visible_px}, box ${a.x},${a.y} ${a.w}x${a.h}, error px ${withSleeve.figures.errorPx}, uncovered ${withSleeve.figures.uncoveredErrorPx}; line ${lines.join(' | ') || 'none'}, printed by the stage ${printed < 0 ? 'NOWHERE' : printedAt ? 'between the part lines and the totals' : `at line ${printed}`}; alone: field ${b.fringe_pushed_back === undefined ? 'absent' : 'WRITTEN'}, opaque ${b.opaque_px}, box ${b.x},${b.y} ${b.w}x${b.h}, ${fringeLines(alone.parts.parts).length} line(s)`,
            'the counts in parts.json are taken after the rule, so opaque_px is the written PNG\'s; the author reads what was cleared, from which part and by which holder, on the assemble line and in the record, and a stack the rule did not touch prints and writes what it did before',
          );

          // The record reads back, and a malformed field is refused by name.
          const pj = join(stage, 'sleeve', 'out', 'roundtrip.json');
          writeParts(pj, withSleeve.parts);
          const back = serializeParts(readParts(pj)) === text;
          const plant = (edit: (p: Record<string, unknown>) => void): string => {
            const raw = JSON.parse(text) as { parts: Array<Record<string, unknown>> };
            edit(raw.parts.find((p) => p.name === 'topwear') as Record<string, unknown>);
            const f = join(stage, 'sleeve', 'out', 'planted.json');
            writeFileSync(f, JSON.stringify(raw));
            const err = refusals(() => readParts(f));
            return err === null ? 'read' : err.problems.map((q) => q.code).join(',');
          };
          const zero = plant((p) => (p.fringe_pushed_back = [{ part: 'handwear_l', px: 0 }]));
          const empty = plant((p) => (p.fringe_pushed_back = []));
          const self = plant((p) => (p.fringe_pushed_back = [{ part: 'topwear', px: 3 }]));
          const ghost = plant((p) => (p.fringe_pushed_back = [{ part: 'wings', px: 3 }]));
          say(
            'AS46_THE_FRINGE_RECORD_READS_BACK_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
            back && zero === 'PARTS_FIELD_TYPE' && empty === 'PARTS_FIELD_TYPE' && self === 'PARTS_FIELD_TYPE' && ghost === 'PARTS_FROM_KNOWN',
            `round trip identical: ${back}; px 0 -> ${zero}; an empty list -> ${empty}; the part itself as holder -> ${self}; a holder no part is -> ${ghost}`,
            'a field absent when empty must still be refused when present and wrong, or a hand-edited record could claim a holder that is not in the file',
          );
        } catch (err) {
          const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
          say('AS45_THE_STAGE_PUSHES_A_PLANTED_FRINGE_BACK_RECORDS_IT_AND_PRINTS_IT', false, why, 'the stage must assemble the planted fringe green');
          say('AS46_THE_FRINGE_RECORD_READS_BACK_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME', false, `not measured: ${why}`, 'the record AS45 writes is the one read back here');
        }
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }

      // keepArtWhole, by hand, on a 10x4 rig, the painting beige, "sleeve" beige at 255 everywhere (the holder). "body":
      // columns 0..3 beige at 255; column 4 the red fringe at 235 (pushed, as in AS40); (5, 0) beige at 100, joined to the
      // body only through (4, 0); (5, 2) and (6, 2) beige at 255, joined only through (4, 2). The clearing of column 4
      // leaves three islands: the body, a crumb (5, 0) — below 250 and held — and an opaque piece (5..6, 2). The crumb is
      // cleared and counted against the sleeve; (4, 2), the cleared pixel beside the opaque piece, is put back red. So
      // body pushes (4, 0), (4, 1), (4, 3) and (5, 0) = 4 px held by "sleeve", keeps (4, 2) at 235, and is one island.
      const KW = 10;
      const kfill = (f: (x: number, y: number) => RGBA): Raster => {
        const r = newRaster(KW, FH);
        for (let y = 0; y < FH; y++) for (let x = 0; x < KW; x++) r.data.set(f(x, y), (y * KW + x) * 4);
        return r;
      };
      const krec = (name: string): PartRecord => ({ ...rec(name), w: KW });
      const islands = (r: Raster): number => {
        const m = newMask(r.width, r.height);
        for (let q = 0; q < r.width * r.height; q++) if (r.data[q * 4 + 3] > 8) m.data[q] = 1;
        return connectedComponents(m, 4).count - 1;
      };
      const kbody = (): Raster =>
        kfill((x, y) => (x < 4 ? [...BEIGE, 255] : x === 4 ? [...RED, 235] : x === 5 && y === 0 ? [...BEIGE, 100] : (x === 5 || x === 6) && y === 2 ? [...BEIGE, 255] : [0, 0, 0, 0]));
      const kstack: PlacedPart[] = [
        { record: krec('sleeve'), image: kfill(() => [...BEIGE, 255]) },
        { record: krec('body'), image: kbody() },
      ];
      const kpaint = kfill(() => [...BEIGE, 255]);
      const islandsBefore = islands(kbody());
      const restored817: number[] = [];
      const kpushed = pushBackFringe(kstack, kpaint, 'near-white', null, null, null, null, (i, p) => { if (i === 1) restored817.push(p); });
      const ki = kstack[1].image;
      const restoreWriters817 = new Int32Array(KW * FH);
      for (const p of restored817) restoreWriters817[p] = AW817.fringeRestore;
      const restoredValue817 = pixelProvenance(ki, 0, 0, KW, restoreWriters817, [], 0, kbody());
      say('AS817_REAL_FRINGE_RESTORE_HOOK_AND_FINAL_VALUE_PRIORITY',
        restored817.join(',') === '24' && restoredValue817.unchanged_layer_px === 19 && restoredValue817.automatic_px === 0,
        `actual restored rig pixels ${restored817.join(',')}; final value ${JSON.stringify(restoredValue817)}`,
        'AS47 restores the bridge (4,2), index 24; it equals the original own layer, so the value partition remains unchanged while the real restore hook is observed');
      const ka = (x: number, y: number): number => ki.data[(y * KW + x) * 4 + 3];
      say(
        'AS47_A_PUSH_BACK_CLEARS_THE_CRUMB_IT_CUTS_OFF_AND_PUTS_BACK_THE_BRIDGE_TO_OPAQUE_ART',
        JSON.stringify(kpushed) === '[[],[{"part":"sleeve","px":4}]]' && islandsBefore === 1 && islands(ki) === 1 && [ka(4, 0), ka(4, 1), ka(4, 2), ka(4, 3), ka(5, 0), ka(5, 2), ka(6, 2)].join(',') === '0,0,235,0,0,255,255',
        `pushed ${shown(kpushed)}; body islands ${islandsBefore} -> ${islands(ki)}; alpha at (4,0) (4,1) (4,2) (4,3) (5,0) (5,2) (6,2): ${[ka(4, 0), ka(4, 1), ka(4, 2), ka(4, 3), ka(5, 0), ka(5, 2), ka(6, 2)].join(', ')}`,
        'a fringe cleared along a long edge strands a crumb wherever the edge was two pixels wide, and the contour mesher refuses a part with a second island (CONTOUR_ONE_ISLAND); on demo the clearing cut a 7 px piece of opaque art off sleeves. A crumb is the same fringe and goes; opaque art is never cut off its part',
      );

      // Issue #791: pairs a turn moves relative to each other — different turn roles or carriers, or a physics chain
      // over another part — keep the upper part's fringe and do not bake the upper part's composite colour onto the
      // lower part, while still pairs (neither in turn, or both "unit" bound to the same bone) keep the current rule.
      const turnStage = temp('assemble-turn-seams');
      try {
        const TEAL = [20, 200, 200] as const;
        const Z791 = [100, 60, 250] as const;
        const painting791 = flatPainting();
        const full791: Parameters<typeof writeRun>[1] = [
          { name: 'handwear-l', depth: 0.6, rects: [{ x0: 10, y0: 35, x1: 20, y1: 55, colour: C }] },
          { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 35, x1: 40, y1: 55, colour: C }, { x0: 19, y0: 35, x1: 20, y1: 55, colour: [...TEAL] }] },
        ];
        const head791: Parameters<typeof writeRun>[1] = [
          ...FRAMED_HEAD.filter((l) => l.name !== 'face' && l.name !== 'front hair' && l.name !== 'eyewhite-r' && l.name !== 'eyelash-r'),
          { name: 'face', depth: 0.4, rects: [{ x0: 10, y0: 10, x1: 30, y1: 30, colour: C }, { x0: 18, y0: 10, x1: 19, y1: 20, colour: [...Z791] }] },
          { name: 'eyewhite-r', depth: 0.35, rects: [{ x0: 32, y0: 10, x1: 42, y1: 20, colour: C }] },
          { name: 'eyelash-r', depth: 0.32, rects: [{ x0: 36, y0: 10, x1: 45, y1: 20, colour: C }, { x0: 35, y0: 10, x1: 36, y1: 20, colour: [...TEAL] }] },
          { name: 'front hair', depth: 0.25, rects: [{ x0: 20, y0: 10, x1: 30, y1: 30, colour: C }, { x0: 19, y0: 10, x1: 20, y1: 20, colour: C }, { x0: 19, y0: 20, x1: 20, y1: 30, colour: [...TEAL] }] },
        ];
        const plan791: Array<[string, 'full' | 'head', string]> = [
          ['handwear_l', 'full', 'handwear-l'],
          ['topwear', 'full', 'topwear'],
          ['face', 'head', 'face'],
          ['eyewhite_r', 'head', 'eyewhite-r'],
          ['lash_r', 'head', 'eyelash-r'],
          ['hair_front', 'head', 'front hair'],
        ];
        const runTurnCase = (label: string, extraCfg: Record<string, unknown>): ReturnType<typeof assemble> => {
          const d = join(turnStage, label);
          writeRun(join(d, 'full'), full791);
          const twPng = join(d, 'full', 'parts', 'topwear.png');
          const twImg = readPng(twPng);
          for (let y = 0; y < twImg.height; y++) twImg.data[y * twImg.width * 4 + 3] = 235;
          writeFileSync(twPng, encodePngBytes(twImg));
          writeRun(join(d, 'head'), head791);
          const lashPng = join(d, 'head', 'parts', 'eyelash-r.png');
          const lashImg = readPng(lashPng);
          for (let y = 0; y < lashImg.height; y++) lashImg.data[y * lashImg.width * 4 + 3] = 235;
          writeFileSync(lashPng, encodePngBytes(lashImg));
          const hfPng = join(d, 'head', 'parts', 'front hair.png');
          const hfImg = readPng(hfPng);
          for (let y = 10; y < hfImg.height; y++) hfImg.data[y * hfImg.width * 4 + 3] = 235;
          writeFileSync(hfPng, encodePngBytes(hfImg));
          writeFileSync(join(d, 'painting.png'), encodePngBytes(painting791));
          const cfg = {
            ...assembleConfig({ plan: plan791, extend: [] }),
            seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: [0, 0, SOURCE_SIDE, SOURCE_SIDE] },
            ...extraCfg,
          };
          writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
          const out = join(d, 'out');
          return assembleStage(
            { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
            { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
            () => {},
          );
        };
        const noTurn791 = runTurnCase('no-turn', {});
        const withTurn791 = runTurnCase('with-turn', {
          bones: [
            { name: 'head', parent: 'root', at: [20, 20] },
            { name: 'eye_r', parent: 'head', at: [38, 15] },
            { chain: 'bang', parent: 'head', points: [[20, 12], [20, 20]], tip: [20, 28] },
          ],
          regions: {
            handwear_l: 'root',
            topwear: 'root',
            face: 'head',
            eyewhite_r: 'eye_r',
            lash_r: 'eye_r',
          },
          meshes: {
            hair_front: { grid: 8, r: 4, segments: ['bang'] },
          },
          constraints: [{ type: 'physics', name: 'bang0_phys', bone: 'bang0', rotate: 1, strength: 50 }],
          turn: {
            pivot: 55,
            roles: {
              face: 'surface',
              eyewhite_r: 'unit',
              lash_r: 'unit',
              hair_front: 'unit',
            },
          },
        });
        const incompleteTurn791 = runTurnCase('incomplete-turn', {
          bones: [
            { name: 'head', parent: 'root', at: [20, 20] },
            { name: 'eye_r', parent: 'head', at: [38, 15] },
          ],
          regions: {
            handwear_l: 'root',
            topwear: 'root',
            face: 'head',
            eyewhite_r: 'eye_r',
            lash_r: 'eye_r',
          },
          meshes: {
            hair_front: {},
          },
          turn: {
            pivot: 55,
            roles: {
              face: 'surface',
              eyewhite_r: 'unit',
              lash_r: 'unit',
              hair_front: 'unit',
            },
          },
        });
        const partRec = (r: ReturnType<typeof assemble>, name: string): PartRecord =>
          r.parts.parts.find((p) => p.name === name) as PartRecord;
        const faceBefore = partRec(noTurn791, 'face');
        const hfBefore = partRec(noTurn791, 'hair_front');
        const lashBefore = partRec(noTurn791, 'lash_r');
        const twBefore = partRec(noTurn791, 'topwear');
        const faceAfter = partRec(withTurn791, 'face');
        const hfAfter = partRec(withTurn791, 'hair_front');
        const lashAfter = partRec(withTurn791, 'lash_r');
        const twAfter = partRec(withTurn791, 'topwear');
        const hfIncomplete = partRec(incompleteTurn791, 'hair_front');
        const faceIncomplete = partRec(incompleteTurn791, 'face');
        const faceImgBefore = noTurn791.images.find((p) => p.record.name === 'face') as PlacedPart;
        const faceImgAfter = withTurn791.images.find((p) => p.record.name === 'face') as PlacedPart;
        const pxAt = (p: PlacedPart, rx: number, ry: number): string => {
          const i = ((ry - p.record.y) * p.record.w + (rx - p.record.x)) * 4;
          return `${p.image.data[i]},${p.image.data[i + 1]},${p.image.data[i + 2]},${p.image.data[i + 3]}`;
        };
        say(
          'AS258_TURN_MOVING_PAIRS_KEEP_FRINGE_AND_UNBAKED_SEAM_WHILE_STILL_PAIRS_ARE_UNCHANGED',
          JSON.stringify(hfBefore.fringe_pushed_back) === '[{"part":"face","px":10}]' &&
            faceBefore.seam_override_px === 10 &&
            pxAt(faceImgBefore, 18, 15) === '100,60,40,255' &&
            hfAfter.fringe_pushed_back === undefined &&
            hfAfter.opaque_px === hfBefore.opaque_px + 10 &&
            faceAfter.seam_override_px === 0 &&
            pxAt(faceImgAfter, 18, 15) === '100,60,250,255' &&
            hfIncomplete.fringe_pushed_back === undefined &&
            faceIncomplete.seam_override_px === 0 &&
            JSON.stringify(lashBefore.fringe_pushed_back) === '[{"part":"eyewhite_r","px":10}]' &&
            JSON.stringify(lashAfter.fringe_pushed_back) === '[{"part":"eyewhite_r","px":10}]' &&
            JSON.stringify(twBefore.fringe_pushed_back) === '[{"part":"handwear_l","px":20}]' &&
            JSON.stringify(twAfter.fringe_pushed_back) === '[{"part":"handwear_l","px":20}]',
          `before turn: hair_front fringe_pushed_back=${JSON.stringify(hfBefore.fringe_pushed_back)}, face seam_override_px=${faceBefore.seam_override_px} (pixel 18,15 ${pxAt(faceImgBefore, 18, 15)}); with turn: hair_front fringe_pushed_back=${JSON.stringify(hfAfter.fringe_pushed_back ?? null)} (opaque_px ${hfBefore.opaque_px} -> ${hfAfter.opaque_px}), face seam_override_px=${faceAfter.seam_override_px} (pixel 18,15 ${pxAt(faceImgAfter, 18, 15)}); incomplete mesh={}: hair_front fringe_pushed_back=${JSON.stringify(hfIncomplete.fringe_pushed_back ?? null)}, face seam_override_px=${faceIncomplete.seam_override_px}; still pairs lash_r=${JSON.stringify(lashAfter.fringe_pushed_back)}, topwear=${JSON.stringify(twAfter.fringe_pushed_back)}`,
          'issue #791: when a turn moves two parts relative to each other (surface vs unit/physics), clearing the upper fringe carves a gap and baking the upper composite colour into the lower part leaves dark streaks when the parts slide apart; still pairs keep the still-stack cleanup',
        );
      } finally {
        rmSync(turnStage, { recursive: true, force: true });
      }
    }

    // Issue #170: assemble.cuts. AS48 holds the polygon rule to hand-counted pixels; AS49–AS52 run the stage on one
    // full-run fixture: "handwear-l" opaque over [2, 12) x [10, 40) and "topwear" over [20, 40) x [10, 40), both colour C
    // at 255 on the flat painting, the head run FRAMED_HEAD; the rig is the 64x64 painting at scale 1, so a rig pixel is
    // a run pixel and topwear is 20 x 30 = 600 opaque px.
    //
    // AS48, by hand. The L [[0,0],[4,0],[4,2],[2,2],[2,4],[0,4]] on a 6x6 grid: rows 0 and 1 cross at 0 and 4, so
    // centres x + 0.5 in (0, 4) = x 0..3; rows 2 and 3 cross at 0 and 2 = x 0..1: 8 + 4 = 12 px. The triangle
    // [[0,0],[4,0],[0,4]] holds a centre where (x + 0.5) + (y + 0.5) < 4, x + y < 3: (0,0) (1,0) (2,0) (0,1) (1,1) (0,2),
    // 6 px; the centres (0.5, 3.5), (1.5, 2.5), (2.5, 1.5), (3.5, 0.5) lie ON the hypotenuse and are outside. A polygon
    // reaching past the grid, [[2,0],[9,0],[9,9],[2,9]] on the 6x6 grid, is clipped to it: x 2..5, every row, 24 px.
    const maskSet = (m: { width: number; data: Uint8Array }): string => {
      const out: string[] = [];
      for (let q = 0; q < m.data.length; q++) if (m.data[q] === 1) out.push(`${q % m.width},${Math.floor(q / m.width)}`);
      return out.join(' ');
    };
    const ell = pixelsInPolygon([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]], 6, 6);
    const tri = pixelsInPolygon([[0, 0], [4, 0], [0, 4]], 6, 6);
    const past = pixelsInPolygon([[2, 0], [9, 0], [9, 9], [2, 9]], 6, 6);
    const ellWant = '0,0 1,0 2,0 3,0 0,1 1,1 2,1 3,1 0,2 1,2 0,3 1,3';
    const triWant = '0,0 1,0 2,0 0,1 1,1 0,2';
    const pastN = past.data.reduce((a, v) => a + v, 0);
    say(
      'AS48_A_CUT_POLYGON_HOLDS_THE_PIXELS_WHOSE_CENTRES_IT_HOLDS_EVEN_ODD_AND_AN_EDGE_THROUGH_A_CENTRE_LEAVES_IT_OUT',
      maskSet(ell) === ellWant && maskSet(tri) === triWant && pastN === 24 && maskSet(past).split(' ').every((p) => Number(p.split(',')[0]) >= 2),
      `L -> ${maskSet(ell)} (by hand ${ellWant}); triangle -> ${maskSet(tri)} (by hand ${triWant}); a polygon past the 6x6 grid -> ${pastN} px (by hand 24)`,
      'the cut is geometry the author states in rig pixels, so which pixel it takes must follow from the numbers alone: the centre rule, the even-odd rule on a concave outline, a centre exactly on an edge (outside) and a polygon past the rig (clipped) are each one line a plausible rasteriser gets wrong',
    );

    const cutStage = temp('assemble-cut');
    try {
      const cutFull: Parameters<typeof writeRun>[1] = [
        { name: 'handwear-l', depth: 0.6, rects: [{ x0: 2, y0: 10, x1: 12, y1: 40, colour: C }] },
        { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 10, x1: 40, y1: 40, colour: C }] },
      ];
      const cutPlan: Array<[string, 'full' | 'head', string]> = [['handwear_l', 'full', 'handwear-l'], ['topwear', 'full', 'topwear']];
      const runCut = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[]; out: string } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), cutFull);
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        if (cuts.length > 0) (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines, out };
      };
      // The triangle [[20,10],[40,10],[20,30]] takes the centres with (x + 0.5) + (y + 0.5) < 50 inside topwear's box:
      // u = x - 20, v = y - 10, u + v < 19, so for u = 0..18 the rows v = 0..18 - u — 19 + 18 + … + 1 = 190 px, box
      // 20,10 19x19. The square [[36,36],[40,36],[40,40],[36,40]] takes x 36..39, y 36..39 = 16 px (u + v >= 32 there,
      // so it shares no pixel with the triangle). topwear keeps 600 - 190 - 16 = 394, its box still 20,10 20x30 ((39, 10)
      // and (20, 39) are kept). "tie" is drawn {before: "handwear_l"}, "knot" "front": tie, handwear_l, topwear, knot.
      const TIE = { from: 'topwear', into: 'tie', polygon: [[20, 10], [40, 10], [20, 30]], draw: { before: 'handwear_l' }, overlap: 0 };
      const KNOT = { from: 'topwear', into: 'knot', polygon: [[36, 36], [40, 36], [40, 40], [36, 40]], draw: 'front', overlap: 0 };
      try {
        const whole = runCut('whole', []);
        const split = runCut('split', [TIE, KNOT]);
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const order = split.r.parts.parts.map((p) => p.name).join(', ');
        const [tw, tie, knot, w] = [rec(split.r, 'topwear'), rec(split.r, 'tie'), rec(split.r, 'knot'), rec(whole.r, 'topwear')];
        // Every count is split by where the pixel lies, so the three pieces add up to the uncut part, field by field.
        const fields = ['opaque_px', 'visible_px', 'occluded_px', 'projected_core_px', 'source_px_taken', 'visible_not_projected_px', 'refused_drift_px', 'merged_px', 'seam_override_px'] as const;
        const unsplit = fields.filter((k) => (tw[k] ?? 0) + (tie[k] ?? 0) + (knot[k] ?? 0) !== (w[k] ?? 0));
        const line = split.lines.find((l) => l.startsWith('  cut: '));
        const lineWant = '  cut: "topwear" opaque 600 = "topwear" 394 + "tie" 190 + "knot" 16; band 0 px held by both';
        const at = split.lines.indexOf(line ?? '');
        const sameHand = JSON.stringify(rec(split.r, 'handwear_l')) === JSON.stringify(rec(whole.r, 'handwear_l'));
        const sameStack = figuresLine(split.r.figures) === figuresLine(whole.r.figures) && split.lines.find((l) => l.startsWith('  pixels: ')) === whole.lines.find((l) => l.startsWith('  pixels: '));
        say(
          'AS49_A_CUT_TAKES_ITS_POLYGON_S_PIXELS_INTO_A_PART_OF_ITS_OWN_WITH_THE_HAND_COUNTED_SPLIT_AND_NOTHING_ELSE_MOVES',
          order === 'tie, handwear_l, topwear, knot' &&
            [tw.opaque_px, tie.opaque_px, knot.opaque_px, w.opaque_px].join(',') === '394,190,16,600' &&
            [tie.x, tie.y, tie.w, tie.h].join(',') === '20,10,19,19' && [knot.x, knot.y, knot.w, knot.h].join(',') === '36,36,4,4' && [tw.x, tw.y, tw.w, tw.h].join(',') === '20,10,20,30' &&
            tie.from === 'full:topwear' && knot.from === 'full:topwear' &&
            unsplit.length === 0 && line === lineWant && at > 0 && split.lines[at + 1].startsWith('  pixels: ') && sameHand && sameStack &&
            JSON.stringify(split.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":394,"taken":190,"band":0},{"from":"topwear","into":"knot","before":600,"kept":394,"taken":16,"band":0}]' &&
            whole.r.cuts.length === 0 && !whole.lines.some((l) => l.includes('cut:')),
          `parts ${order}; opaque topwear ${tw.opaque_px} + tie ${tie.opaque_px} + knot ${knot.opaque_px} vs uncut ${w.opaque_px}; boxes tie ${tie.x},${tie.y} ${tie.w}x${tie.h}, knot ${knot.x},${knot.y} ${knot.w}x${knot.h}, topwear ${tw.x},${tw.y} ${tw.w}x${tw.h}; from ${tie.from}, ${knot.from}; fields not adding up ${unsplit.join(', ') || 'none'}; line ${line ?? 'NONE'} (by hand ${lineWant}), ${at > 0 && split.lines[at + 1].startsWith('  pixels: ') ? 'just above the pixels: line' : 'misplaced'}; handwear_l record unchanged ${sameHand}; recomposite and pixel totals unchanged ${sameStack}; uncut run: ${whole.r.cuts.length} cut(s), ${whole.lines.some((l) => l.includes('cut:')) ? 'a cut line' : 'no cut line'}`,
          'a cut partitions one layer: every pixel goes to exactly one piece, so the counts add up, the stack composites to the same picture, the other parts do not move, and the piece is drawn where its draw says; without the field nothing is printed or recorded that was not before',
        );

        // The piece reads back and is a part like any other downstream: propose's config check takes it as a cut of the
        // part whose layer it shares, holds it to the attachment rule by its own name, and the rig-side readers read it.
        const set = readPartSet(split.out);
        const anchorBones = [{ name: 'anchor', parent: 'root', at: [0, 0] as [number, number] }];
        const proposal = (regions: Record<string, string>): Proposal => ({ bones: anchorBones, meshes: {}, regions, motion: { duration: 1, tracks: [] }, proposed_rig_scale: set.rigScale, notes: [] });
        const takes = refusals(() => checkProposal(set, proposal({ handwear_l: 'anchor', topwear: 'anchor', tie: 'anchor', knot: 'anchor' })));
        const loose = refusals(() => checkProposal(set, proposal({ handwear_l: 'anchor', topwear: 'anchor', tie: 'anchor' })));
        const looseLine = loose === null ? 'loads' : loose.problems.map((q) => `${q.code} ${q.object}`).join('; ');
        say(
          'AS50_THE_PIECE_READS_BACK_AND_PROPOSE_HOLDS_IT_AS_A_CUT_BY_ITS_OWN_NAME',
          set.recs.map((p) => p.name).join(',') === 'tie,handwear_l,topwear,knot' && takes === null && looseLine === 'CONFIG_PART_ATTACHED part "knot"',
          `parts.json read back: ${set.recs.map((p) => `${p.name} <- ${p.from}`).join(', ')}; every piece attached -> ${takes === null ? 'loads' : codes(takes)}; "knot" left out -> ${looseLine}`,
          'propose rebuilds a plan from parts.json to check its proposal against the loader; two parts sharing one layer would read as one layer taken twice (CONFIG_PART_UNIQUE) unless the second goes back as a cut, and then the coverage rule names the piece itself',
        );
        // Issue #230: each piece names the plan part it was cut from; no other record carries the field, and the uncut run's bytes have none.
        const marks = split.r.parts.parts.map((p) => `${p.name}:${p.cut_from ?? '-'}`).join(', ');
        const wantMarks = 'tie:topwear, handwear_l:-, topwear:-, knot:topwear';
        const uncutBytes = readFileSync(join(whole.out, 'parts.json'), 'utf8');
        const splitBytes = readFileSync(join(split.out, 'parts.json'), 'utf8');
        say(
          'AS57_A_CUT_S_PIECE_RECORDS_THE_PART_IT_WAS_CUT_FROM_AND_NO_OTHER_PART_DOES',
          marks === wantMarks && !uncutBytes.includes('cut_from') && (splitBytes.match(/"cut_from": "topwear"/g) ?? []).length === 2,
          `cut_from per part, in parts.json order: ${marks} (by hand ${wantMarks}); the uncut run's parts.json ${uncutBytes.includes('cut_from') ? 'HAS' : 'has no'} cut_from; the split run's has ${(splitBytes.match(/"cut_from": "topwear"/g) ?? []).length} (by hand 2)`,
          'parts.json is in draw order, so "tie" (drawn before handwear_l) comes before its base and nothing but this field says which of tie and topwear the cut made; propose gives a base its tag\'s rule and a piece a trunk region by it',
        );
      } catch (err) {
        const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
        say('AS49_A_CUT_TAKES_ITS_POLYGON_S_PIXELS_INTO_A_PART_OF_ITS_OWN_WITH_THE_HAND_COUNTED_SPLIT_AND_NOTHING_ELSE_MOVES', false, why, 'the stage must assemble the planted cut green');
        say('AS50_THE_PIECE_READS_BACK_AND_PROPOSE_HOLDS_IT_AS_A_CUT_BY_ITS_OWN_NAME', false, `not measured: ${why}`, 'the parts AS49 writes are the ones read back here');
        say('AS57_A_CUT_S_PIECE_RECORDS_THE_PART_IT_WAS_CUT_FROM_AND_NO_OTHER_PART_DOES', false, `not measured: ${why}`, 'the parts AS49 writes are the ones read here');
      }

      // Each refusal planted alone, then two of the first phase in one config: both named in one throw.
      const cutIn = fixtureInput(join(cutStage, 'whole'));
      const cutOf = (cuts: Cut[]): string => {
        const e = refusals(() => assemble({ ...cutIn, cuts, seamRule: 'near-white' }));
        return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      };
      const tieCut = TIE as Cut;
      const empty = cutOf([{ ...tieCut, polygon: [[44, 44], [60, 44], [60, 60]] }]);
      const all = cutOf([{ ...tieCut, polygon: [[20, 10], [40, 10], [40, 40], [20, 40]] }]);
      const overlap = cutOf([tieCut, { ...tieCut, into: 'knot', polygon: [[20, 10], [25, 10], [25, 15], [20, 15]] }]);
      const outside = cutOf([{ ...tieCut, polygon: [[20, 10], [65, 10], [20, 30]] }]);
      const both = cutOf([{ ...tieCut, polygon: [[20, 10], [65, 10], [20, 30]] }, { ...tieCut, into: 'knot', polygon: [[20, 10], [25, 10], [25, 15], [20, 15]] }]);
      const head = (s: string): string => s.split(' | ').map((q) => q.split(': ')[0]).join(' | ');
      say(
        'AS51_A_CUT_THAT_TAKES_NOTHING_OR_EVERYTHING_OVERLAPS_ANOTHER_OR_LIES_PAST_THE_RIG_IS_REFUSED_BY_NAME',
        empty.startsWith('ASSEMBLE_CUT_PIXELS config.assemble.cuts[0] (part "tie"): takes 0 of "topwear"\'s 600 opaque pixel(s)') &&
          all.startsWith('ASSEMBLE_CUT_PIXELS part "topwear" (full:topwear, config.assemble.plan[1]): keeps 0 of its 600 opaque pixel(s): cuts[0] ("tie") takes 600') &&
          // The square's 25 px all have u + v <= 8 < 19, so all 25 are the triangle's; the first in scan order is (20, 10).
          overlap.startsWith('ASSEMBLE_CUT_OVERLAP config.assemble.cuts[1] (part "knot"): shares 25 rig pixel(s) with cuts[0] (part "tie"), the first at 20,10') &&
          outside.startsWith('ASSEMBLE_CUT_INSIDE config.assemble.cuts[0] (part "tie"): polygon point(s) [65, 10] lie past the 64x64 rig') &&
          head(both) === 'ASSEMBLE_CUT_INSIDE config.assemble.cuts[0] (part "tie") | ASSEMBLE_CUT_OVERLAP config.assemble.cuts[1] (part "knot")',
        `over empty pixels -> ${empty}; over the whole part -> ${all}; two cuts sharing a 5x5 corner -> ${overlap}; a point at x 65 -> ${outside}; that point and that overlap together -> ${head(both)}`,
        'a cut that takes no art makes an empty part, one that takes all of it leaves an empty one (the plan part should be renamed instead), two that share a pixel would give it to both pieces, and a polygon past the rig was written in some other space — each is named with the numbers, and the ones found before any pixel work are named together',
      );

      // The band (HQ's ruling on the seam): the rectangle [[30,10],[40,10],[40,40],[30,40]] takes x 30..39, y 10..39 =
      // 300 px. At overlap 2 the band is the rectangle less its erosion by a 5x5 square: the inner pixels are x 32..37,
      // y 12..37 = 6 x 26 = 156, so the band is 300 - 156 = 144 px, all opaque. The base keeps its strict 300 and the
      // band as well: 444 opaque px in its image; the piece is the same 300 px at either overlap. At overlap 0 the
      // band is empty and the base is the strict 300, as a cut wrote before the field existed.
      try {
        const RECT = { from: 'topwear', into: 'tie', polygon: [[30, 10], [40, 10], [40, 40], [30, 40]], draw: 'front' };
        const b0 = runCut('band0', [{ ...RECT, overlap: 0 }]);
        const b2 = runCut('band2', [{ ...RECT, overlap: 2 }]);
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const line0 = b0.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const line2 = b2.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const [t0, t2, p0, p2] = [rec(b0.r, 'topwear'), rec(b2.r, 'topwear'), rec(b0.r, 'tie'), rec(b2.r, 'tie')];
        const bandMask = cutBand(pixelsInPolygon([[30, 10], [40, 10], [40, 40], [30, 40]], 64, 64), 2);
        const bandN = bandMask.data.reduce((a, v) => a + v, 0);
        say(
          'AS53_A_CUT_S_OVERLAP_LEAVES_THE_HAND_COUNTED_BAND_IN_THE_BASE_AS_WELL_AND_0_LEAVES_NONE',
          bandN === 144 &&
            line0 === '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 0 px held by both' &&
            line2 === '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 144 px held by both' &&
            t0.opaque_px === 300 && [t0.x, t0.w].join(',') === '20,10' &&
            t2.opaque_px === 444 && [t2.x, t2.w].join(',') === '20,20' &&
            JSON.stringify(p0) === JSON.stringify(p2) && p0.opaque_px === 300 &&
            figuresLine(b0.r.figures) === figuresLine(b2.r.figures),
          `band mask ${bandN} px (by hand 144); overlap 0: ${line0}, base ${t0.opaque_px} px at x ${t0.x} w ${t0.w}; overlap 2: ${line2}, base ${t2.opaque_px} px at x ${t2.x} w ${t2.w}; piece records equal ${JSON.stringify(p0) === JSON.stringify(p2)}; recomposite unchanged ${figuresLine(b0.r.figures) === figuresLine(b2.r.figures)}`,
          'the partition stays strict for the counts the line states, and the band is the base\'s extra copy under the piece\'s edge: its width is the author\'s, it adds exactly its own pixels to the base, it changes nothing of the piece or of the flat stack, and 0 adds nothing — the two abut, which the seam bar judges',
        );
      } catch (err) {
        say('AS53_A_CUT_S_OVERLAP_LEAVES_THE_HAND_COUNTED_BAND_IN_THE_BASE_AS_WELL_AND_0_LEAVES_NONE', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the planted band green');
      }

      // Issue #193: what lies under a piece. The under image is UB, opaque blue, over the polygon's bounding box; the
      // fixture's art is C at 255, so a base pixel is C (kept), UB (filled) or transparent. By hand:
      // - the triangle [[20,10],[40,10],[20,30]] at overlap 0: its box is x 20..39, y 10..29 = 20x20 at 20,10. The cut
      //   removes its 190 px (AS49), all at alpha 255 and UB's 255 covers each, so 190 px are filled: alone (no knot), the
      //   base keeps 600 - 190 = 410 C and holds 410 C + 190 UB = 600 opaque px. The box's other 210 px are UB in the image too and are base art the cut did
      //   not remove, so they stay C: rig (39, 10) (u + v = 19, outside) is C; (20, 10) is UB.
      // - the rectangle [[30,10],[40,10],[40,40],[30,40]] at overlap 2: box 10x30 at 30,10; the piece takes 300, the band
      //   is 144 (AS53) and stays C in the base, so the cut removed 300 - 144 = 156 px and 156 are filled: 300 + 144 C
      //   + 156 UB = 600 opaque px; rig (30, 10) is band (C), (32, 12) is removed (UB).
      // The piece is drawn "front" and is opaque wherever it took a pixel, so the stack composites to what the cut
      // without under composited: the figures are equal, and the filled pixels are occluded, not visible.
      const UB: [number, number, number, number] = [0, 0, 255, 255];
      const underPng = (w: number, h: number, px: (i: number, j: number) => [number, number, number, number] = () => UB): Raster => {
        const r = newRaster(w, h);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) r.data.set(px(i, j), (j * w + i) * 4);
        return r;
      };
      const TRI_FRONT = { ...TIE, draw: 'front' };
      const RECT2 = { from: 'topwear', into: 'tie', polygon: [[30, 10], [40, 10], [40, 40], [30, 40]], draw: 'front', overlap: 2 };
      try {
        const bare = runCut('under-bare', [TRI_FRONT]);
        const tri = runCut('under-tri', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const rect = runCut('under-rect', [{ ...RECT2, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(10, 30)) });
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const base = (r: ReturnType<typeof assemble>): Raster => (r.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
        const tally = (r: ReturnType<typeof assemble>): string => {
          const im = base(r);
          let c = 0;
          let u = 0;
          for (let q = 0; q < im.width * im.height; q++) {
            const px = Array.from(im.data.subarray(q * 4, q * 4 + 4)).join(',');
            if (px === [...C, 255].join(',')) c++;
            else if (px === UB.join(',')) u++;
          }
          return `${c} C + ${u} UB`;
        };
        const at = (r: ReturnType<typeof assemble>, x: number, y: number): string => {
          const t = rec(r, 'topwear');
          const im = base(r);
          const q = ((y - t.y) * im.width + (x - t.x)) * 4;
          const px = Array.from(im.data.subarray(q, q + 4)).join(',');
          return px === [...C, 255].join(',') ? 'C' : px === UB.join(',') ? 'UB' : px;
        };
        const lineOf = (x: { lines: string[] }): string => x.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const [tb, tt, tr] = [rec(bare.r, 'topwear'), rec(tri.r, 'topwear'), rec(rect.r, 'topwear')];
        const triLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty';
        const rectLine = '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 144 px held by both; under 156 px filled, 0 px left empty';
        const bareLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both';
        say(
          'AS54_A_CUT_S_UNDER_IMAGE_FILLS_THE_BASE_EXACTLY_WHERE_THE_CUT_REMOVED_ITS_PIXELS_AND_NOWHERE_ELSE',
          lineOf(bare) === bareLine && JSON.stringify(bare.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0}]' &&
            lineOf(tri) === triLine && tri.r.cuts[0].under === 190 && tri.r.cuts[0].underEmpty === 0 &&
            tally(tri.r) === '410 C + 190 UB' && tt.opaque_px === 600 && at(tri.r, 39, 10) === 'C' && at(tri.r, 20, 10) === 'UB' &&
            tt.visible_px === tb.visible_px && tt.occluded_px === (tb.occluded_px ?? 0) + 190 && tt.source_px_taken === tb.source_px_taken &&
            JSON.stringify(rec(tri.r, 'tie')) === JSON.stringify(rec(bare.r, 'tie')) && figuresLine(tri.r.figures) === figuresLine(bare.r.figures) &&
            lineOf(rect) === rectLine && tally(rect.r) === '444 C + 156 UB' && tr.opaque_px === 600 && at(rect.r, 30, 10) === 'C' && at(rect.r, 32, 12) === 'UB',
          `no under: ${lineOf(bare)}, base ${tally(bare.r)}; triangle: ${lineOf(tri)}, base ${tally(tri.r)} (by hand 410 C + 190 UB), opaque ${tt.opaque_px}, rig (39,10) ${at(tri.r, 39, 10)}, (20,10) ${at(tri.r, 20, 10)}, visible ${tb.visible_px} -> ${tt.visible_px}, occluded ${tb.occluded_px} -> ${tt.occluded_px}, piece record and recomposite unchanged ${JSON.stringify(rec(tri.r, 'tie')) === JSON.stringify(rec(bare.r, 'tie')) && figuresLine(tri.r.figures) === figuresLine(bare.r.figures)}; rectangle at overlap 2: ${lineOf(rect)}, base ${tally(rect.r)} (by hand 444 C + 156 UB), band pixel (30,10) ${at(rect.r, 30, 10)}, removed pixel (32,12) ${at(rect.r, 32, 12)}`,
          'issue #193: the base is filled from the author\'s image exactly where the cut left it nothing — not over the band it kept, not over its own art in the box outside the polygon — and the fill sits under the piece, so the stack at rest is unchanged; without under the line and the record are #170\'s',
        );
      } catch (err) {
        say('AS54_A_CUT_S_UNDER_IMAGE_FILLS_THE_BASE_EXACTLY_WHERE_THE_CUT_REMOVED_ITS_PIXELS_AND_NOWHERE_ELSE', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the planted fill green');
      }

      // The two counts and the stage's refusals, on the same fixture through assemble() itself. By hand:
      // - a 19x20 image for the 20x20 box is ASSEMBLE_UNDER_SIZE with both sizes;
      // - an image transparent in its column i = 0 and at alpha 254 at (1, 0): the triangle removed the column u = 0 at
      //   v = 0..18 (u + v < 19), 19 px, and (1, 0), whose 255 the 254 does not reach: those 20 are left empty (a
      //   transparent pixel says nothing lies under there) and the other 190 - 20 = 170 are filled; the base's image
      //   holds 410 C + 170 UB and nothing at the 20 (no half-filled alpha-254 pixel);
      // - an all-transparent image fills 0 of the 190: ASSEMBLE_UNDER_EMPTY;
      // - drawn {before: "topwear"}, the piece is behind the base the fill would make opaque over it: ASSEMBLE_UNDER_DRAW;
      // - a cut naming under with no image handed in is ASSEMBLE_UNDER_PRESENT;
      // - the size and the draw together are named in one throw.
      const underCut = (cut: Partial<Cut>, img: Raster | null): string => {
        const e = refusals(() => assemble({ ...cutIn, cuts: [{ ...(TIE as Cut), draw: 'front', under: 'u.png', ...cut }], under: [img], seamRule: 'near-white' }));
        return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      };
      const holed = underPng(20, 20, (i, j) => (i === 0 ? [0, 0, 255, 0] : i === 1 && j === 0 ? [0, 0, 255, 254] : UB));
      const uSize = underCut({}, underPng(19, 20));
      const holedRun = assemble({ ...cutIn, cuts: [{ ...(TIE as Cut), draw: 'front', under: 'u.png' }], under: [holed], seamRule: 'near-white' });
      const holedBase = (holedRun.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
      let hc = 0;
      let hu = 0;
      let hx = 0;
      for (let q = 0; q < holedBase.width * holedBase.height; q++) {
        const px = Array.from(holedBase.data.subarray(q * 4, q * 4 + 4)).join(',');
        if (px === [...C, 255].join(',')) hc++;
        else if (px === UB.join(',')) hu++;
        else if (holedBase.data[q * 4 + 3] !== 0) hx++;
      }
      const holedCounts = `${holedRun.cuts[0].under} filled, ${holedRun.cuts[0].underEmpty} left empty; base ${hc} C + ${hu} UB + ${hx} other`;
      const uEmpty = underCut({}, underPng(20, 20, () => [0, 0, 255, 0]));
      const uDraw = underCut({ draw: { before: 'topwear' } }, underPng(20, 20));
      const uNone = underCut({}, null);
      const uBoth = underCut({ draw: { before: 'topwear' } }, underPng(19, 20));
      const uGood = underCut({}, underPng(20, 20));
      say(
        'AS55_A_TRANSPARENT_UNDER_PIXEL_LEAVES_ITS_PIXEL_EMPTY_AND_COUNTED_AND_AN_IMAGE_OF_THE_WRONG_SIZE_THAT_FILLS_NOTHING_OR_UNDER_A_PIECE_DRAWN_BEHIND_IS_REFUSED_BY_NAME',
        uGood === 'assembles' && holedCounts === '170 filled, 20 left empty; base 410 C + 170 UB + 0 other' &&
          uSize.startsWith('ASSEMBLE_UNDER_SIZE config.assemble.cuts[0].under (part "tie"): u.png is 19x20; the polygon\'s bounding box is 20x20 at 20,10') &&
          uEmpty.startsWith('ASSEMBLE_UNDER_EMPTY config.assemble.cuts[0].under (part "tie"): u.png fills 0 of the 190 pixel(s) the cut removed from "topwear"') &&
          uDraw.startsWith('ASSEMBLE_UNDER_DRAW config.assemble.cuts[0].draw (part "tie")') &&
          uNone.startsWith('ASSEMBLE_UNDER_PRESENT config.assemble.cuts[0].under (part "tie")') &&
          head(uBoth) === 'ASSEMBLE_UNDER_SIZE config.assemble.cuts[0].under (part "tie") | ASSEMBLE_UNDER_DRAW config.assemble.cuts[0].draw (part "tie")',
        `a good image -> ${uGood}; 19x20 -> ${uSize}; a transparent column and one alpha-254 pixel -> ${holedCounts} (by hand 170 filled, 20 left empty; 410 C + 170 UB + 0 other); all transparent -> ${uEmpty}; drawn before "topwear" -> ${head(uDraw)}; no image handed in -> ${head(uNone)}; the size and the draw together -> ${head(uBoth)}`,
        'a transparent pixel is the author saying nothing lies under there, so it is left empty and counted on the line, where an unintended hole shows; an image that fills nothing is the wrong file, an image of another size is in some other place, and a piece drawn behind its filled base vanishes in the setup pose — each is named with its numbers, never assembled',
      );

      // The file, through the stage: a path to nothing and a file that is not a PNG, both named in one throw before any
      // pixel work, and nothing written.
      const fileRun = refusals(() => runCut('under-files', [{ ...TRI_FRONT, under: 'missing.png' }, { ...KNOT, under: 'not-a.png' }], { 'not-a.png': new TextEncoder().encode('not a png') }));
      const fileOut = join(cutStage, 'under-files', 'out');
      const fileLine = fileRun === null ? 'assembles' : fileRun.problems.map((q) => `${q.code} ${q.object}`).join(' | ');
      say(
        'AS56_AN_UNDER_FILE_THAT_IS_MISSING_OR_IS_NOT_A_PNG_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
        fileLine === 'ASSEMBLE_UNDER_PRESENT config.assemble.cuts[0].under (part "tie") | ASSEMBLE_UNDER_DECODES config.assemble.cuts[1].under (part "knot")' && !existsSync(fileOut),
        `a missing file and a text file -> ${fileLine}; out ${existsSync(fileOut) ? 'WRITTEN' : 'not written'}`,
        'the under image is read relative to the config, as the author named it; a name that reads nothing is said once, for every cut, before the stage writes',
      );

      // AS238 — issue #359: a hidden-art layer is the under of a cut that names none. `topwear:hidden` is UB over
      // x 20..39, y 10..29 — the triangle's 20x20 box exactly, in a run that maps 1:1 to the rig — so the cut reads what
      // AS54's 20x20 UB file gave it: 190 px filled, 0 left empty, the base 410 C + 190 UB, and one `hidden art:` line
      // naming the cut. The knot, a second cut of the same part at y 36..39, lies outside the hidden art: it fills 0 of
      // its 16 and is not refused (the layer is the whole part's, not a file made for that cut). A `handwear-l:hidden`
      // nothing reads is said to be read by nothing. A cut that names an under file as well is refused by name.
      const hiddenCut = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), [
          ...cutFull,
          { name: 'topwear:hidden', depth: null, rects: [{ x0: 20, y0: 10, x1: 40, y1: 30, colour: [0, 0, 255] }] },
          { name: 'handwear-l:hidden', depth: null, rects: [{ x0: 2, y0: 10, x1: 4, y1: 12, colour: [0, 0, 255] }] },
        ]);
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines };
      };
      try {
        const viaHidden = hiddenCut('hidden-under', [TRI_FRONT]);
        const knotted = hiddenCut('hidden-knot', [TRI_FRONT, { ...KNOT }]);
        const both = refusals(() => hiddenCut('hidden-both', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) }));
        const hb = (viaHidden.r.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
        let hc = 0;
        let hu = 0;
        for (let q = 0; q < hb.width * hb.height; q++) {
          const px = Array.from(hb.data.subarray(q * 4, q * 4 + 4)).join(',');
          if (px === [...C, 255].join(',')) hc++;
          else if (px === UB.join(',')) hu++;
        }
        const hiddenLinesOf = (x: { lines: string[] }): string[] => x.lines.filter((l) => l.startsWith('  hidden art: '));
        const knotCut = knotted.r.cuts.find((c) => c.into === 'knot');
        say(
          'AS238_A_HIDDEN_ART_LAYER_IS_THE_UNDER_OF_A_CUT_THAT_NAMES_NONE_AND_ONE_NAMED_AS_WELL_IS_REFUSED',
          (viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? '') === '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty' &&
            `${hc} C + ${hu} UB` === '410 C + 190 UB' &&
            hiddenLinesOf(viaHidden).join(' / ') ===
              '  hidden art: full:topwear:hidden -> cuts[0].under (part "tie") /   hidden art: full:handwear-l:hidden -> read by nothing: no cut takes a piece of its layer\'s part and no limb segment below a joint takes that part, so it fills no under and no cap' &&
            knotCut?.under === 0 &&
            knotCut.underEmpty === 16 &&
            both?.problems.length === 1 &&
            both.problems[0].code === 'ASSEMBLE_HIDDEN_ONE_SOURCE' &&
            both.problems[0].object === 'config.assemble.cuts[0].under (part "tie")',
          `${viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? 'no cut line'}; base ${hc} C + ${hu} UB (by hand 410 C + 190 UB); ${hiddenLinesOf(viaHidden).map((l) => l.trim().slice(0, 80)).join(' | ')}; the knot outside it: ${knotCut?.under} filled, ${knotCut?.underEmpty} left empty, not refused; a file named as well -> ${codes(both)}`,
          'issue #359: an artist who paints what a piece covers gives the tool the art a cut\'s under is, read where the cut removed pixels exactly as a file is; with a file too, which to read would be a guess, and a layer nothing reads is said, not dropped in silence',
        );
      } catch (err) {
        say('AS238_A_HIDDEN_ART_LAYER_IS_THE_UNDER_OF_A_CUT_THAT_NAMES_NONE_AND_ONE_NAMED_AS_WELL_IS_REFUSED', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the hidden art green');
      }

      // AS450–AS452 — issue #360 (unit C, item 11): `under_fill: "colour"`, the under's colour at the alpha the cut
      // removed. The fixture is AS54's triangle (drawn "front", overlap 0) with one change to topwear's layer: its first
      // row, rig y 10 (x 20..39), is alpha 128 instead of 255. The run maps one run pixel to one rig pixel, so by hand
      // the triangle removes 190 px (AS49), of which row 10's x 20..38 — 19 px (u = 0..18 at v = 0) — are at alpha 128
      // and the other 171 at 255. The under image is UB (0, 0, 255, 255) over the 20x20 box, at least as opaque as the
      // alpha removed at every one of the 190: all are filled and none left empty, under either fill.
      // - "colour" (AS450): each of the 190 holds (0, 0, 255) at the alpha removed — 19 at 128, 171 at 255 — and the
      //   base's alpha channel, read over the whole rig, is byte for byte the uncut run's: 0 alpha bytes differ.
      // - absent (AS451; issue #193's rule, the planted mix-up — alpha filled too): each of the 190 holds UB at 255, so
      //   the 19 soft pixels read 255 where the uncut base reads 128: 19 alpha bytes differ and AS450's bar is red on
      //   it. Its RGB is the colour run's everywhere and its alpha differs only at those 19, so the field changes no
      //   byte but the alpha it was asked to keep; without the field the stage is #193's, which AS54, AS55 and AS238
      //   hold by hand.
      const softRun = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), cutFull);
        const layer = join(d, 'full', 'parts', 'topwear.png');
        const im = readPng(layer);
        for (let i = 0; i < im.width; i++) im.data[i * 4 + 3] = 128;
        writeFileSync(layer, encodePngBytes(im));
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        if (cuts.length > 0) (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines };
      };
      /** topwear's image laid on the 64x64 rig: its RGBA at each rig pixel, transparent off the part's box. */
      const onRig = (r: ReturnType<typeof assemble>): Uint8Array => {
        const placed = r.images.find((q) => q.record.name === 'topwear') as PlacedPart;
        const out = new Uint8Array(64 * 64 * 4);
        for (let y = 0; y < placed.record.h; y++) for (let x = 0; x < placed.record.w; x++) out.set(placed.image.data.subarray((y * placed.record.w + x) * 4, (y * placed.record.w + x) * 4 + 4), ((placed.record.y + y) * 64 + placed.record.x + x) * 4);
        return out;
      };
      /** The rig pixels whose byte at channel offset `ch` (3 = alpha; [0, 1, 2] = RGB) differs between two images. */
      const differ = (a: Uint8Array, b: Uint8Array, chs: readonly number[]): number[] => {
        const out: number[] = [];
        for (let q = 0; q < 64 * 64; q++) if (chs.some((ch) => a[q * 4 + ch] !== b[q * 4 + ch])) out.push(q);
        return out;
      };
      // The 190 removed pixels by hand: u + v < 19 over the box at 20,10.
      const removed: number[] = [];
      for (let v = 0; v < 19; v++) for (let u = 0; u + v < 19; u++) removed.push((10 + v) * 64 + 20 + u);
      /** The removed pixels' RGBA in a run, tallied: `<count>x<r,g,b,a>` per distinct value, in first-seen order. */
      const removedTally = (img: Uint8Array): string => {
        const n = new Map<string, number>();
        for (const q of removed) {
          const k = Array.from(img.subarray(q * 4, q * 4 + 4)).join(',');
          n.set(k, (n.get(k) ?? 0) + 1);
        }
        return [...n.entries()].map(([k, c]) => `${c}x(${k})`).join(' ');
      };
      try {
        const uncut = softRun('fill-uncut', []);
        const colour = softRun('fill-colour', [{ ...TRI_FRONT, under: 'tie-under.png', under_fill: 'colour' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const both = softRun('fill-absent', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const [u0, c0, b0] = [onRig(uncut.r), onRig(colour.r), onRig(both.r)];
        const softRow = removed.filter((q) => Math.floor(q / 64) === 10);
        // The fixture holds what the comment says: the uncut base is 128 on the 19 removed pixels of row 10 and 255 on the other 171.
        const fixtureOk = softRow.length === 19 && removed.length === 190 && removed.every((q) => u0[q * 4 + 3] === (Math.floor(q / 64) === 10 ? 128 : 255));
        const colourAlphaDiff = differ(c0, u0, [3]);
        const colourLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled (190 colour only, at the alpha the cut removed), 0 px left empty';
        const cl = colour.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        say(
          'AS450_UNDER_FILL_COLOUR_FILLS_THE_REMOVED_PIXELS_WITH_THE_UNDER_S_COLOUR_AND_THE_PART_S_ALPHA_IS_THE_UNCUT_LAYER_S_BYTE_FOR_BYTE',
          fixtureOk && removedTally(c0) === '19x(0,0,255,128) 171x(0,0,255,255)' && colourAlphaDiff.length === 0 && cl === colourLine &&
            JSON.stringify(colour.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0,"under":190,"underOpaque":190,"underEmpty":0,"underFill":"colour"}]',
          `fixture: ${removed.length} removed px, ${softRow.length} at alpha 128 in the uncut base (by hand 190 and 19) ${fixtureOk ? 'as built' : 'NOT as built'}; colour only: the removed pixels hold ${removedTally(c0)} (by hand 19x(0,0,255,128) 171x(0,0,255,255)); alpha bytes differing from the uncut base over the 64x64 rig: ${colourAlphaDiff.length} (by hand 0); ${cl}`,
          'issue #360 item 11: an opaque cap made a soft edge opaque and stepped the contour even at rest; the colour-only fill takes what lies under the piece and keeps the silhouette the layer had, so the part\'s alpha is the uncut layer\'s exactly where the under fills',
        );
        const bothAlphaDiff = differ(b0, u0, [3]);
        const rgbDiff = differ(b0, c0, [0, 1, 2]);
        const alphaVsColour = differ(b0, c0, [3]);
        const bothLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty';
        const bl = both.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        say(
          'AS451_A_PLANTED_MODE_MIX_UP_THE_ALPHA_FILLED_TOO_TURNS_AS450_S_BAR_RED_AND_WITHOUT_UNDER_FILL_ONLY_THAT_ALPHA_MOVES',
          removedTally(b0) === '190x(0,0,255,255)' && bothAlphaDiff.length === 19 && bothAlphaDiff.every((q) => softRow.includes(q)) &&
            rgbDiff.length === 0 && alphaVsColour.join() === softRow.join() && bl === bothLine &&
            JSON.stringify(both.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0,"under":190,"underOpaque":190,"underEmpty":0}]',
          `under_fill absent (colour and alpha, issue #193): the removed pixels hold ${removedTally(b0)} (by hand 190x(0,0,255,255)); alpha bytes differing from the uncut base: ${bothAlphaDiff.length} (by hand 19, row 10's soft pixels: ${bothAlphaDiff.every((q) => softRow.includes(q)) ? 'all of them' : 'NOT those'}) — AS450's bar reads RED on it; against the colour-only run: ${rgbDiff.length} RGB bytes differ, alpha differs at ${alphaVsColour.length} px (by hand 0 and 19, the soft row); ${bl}`,
          'the bar has to see the one mistake it exists for: an under that also fills the alpha grows the silhouette over a soft edge, and here it is 19 bytes the comparison names; the absent field writes #193\'s pixels (AS54–AS55) and its cut record carries no new key',
        );
      } catch (err) {
        const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
        say('AS450_UNDER_FILL_COLOUR_FILLS_THE_REMOVED_PIXELS_WITH_THE_UNDER_S_COLOUR_AND_THE_PART_S_ALPHA_IS_THE_UNCUT_LAYER_S_BYTE_FOR_BYTE', false, why, 'the stage must assemble the colour-only fill green');
        say('AS451_A_PLANTED_MODE_MIX_UP_THE_ALPHA_FILLED_TOO_TURNS_AS450_S_BAR_RED_AND_WITHOUT_UNDER_FILL_ONLY_THAT_ALPHA_MOVES', false, `not measured: ${why}`, 'the runs AS450 reads are the ones compared here');
      }

      // AS452 — under_fill with nothing to fill from: no under file and no hidden-art layer is refused by name, before
      // any pixel work; with the part's hidden-art layer (AS238's, UB over the triangle's box, opaque like the layer) the
      // field applies to it as to a file: 190 filled, all colour only, none left empty.
      try {
        const none = underCut({ under: undefined, under_fill: 'colour' }, null);
        const viaHidden = hiddenCut('hidden-colour', [{ ...TRI_FRONT, under_fill: 'colour' }]);
        const hl = viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const want = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled (190 colour only, at the alpha the cut removed), 0 px left empty';
        say(
          'AS452_UNDER_FILL_ON_A_CUT_WITH_NO_UNDER_IS_REFUSED_BY_NAME_AND_A_HIDDEN_ART_LAYER_IS_FILLED_COLOUR_ONLY_AS_A_FILE_IS',
          none.startsWith('ASSEMBLE_UNDER_FILL_SOURCE config.assemble.cuts[0].under_fill (part "tie"): is "colour", and the cut has no under: it names no under file and "topwear" has no hidden-art layer') &&
            !none.includes(' | ') && hl === want,
          `under_fill "colour" with no under -> ${none}; with topwear:hidden as the under -> ${hl}`,
          'a field nothing reads is a silent no-op the author believes in; the hidden-art layer is an under like a file, so the colour-only fill reads it the same way',
        );
      } catch (err) {
        say('AS452_UNDER_FILL_ON_A_CUT_WITH_NO_UNDER_IS_REFUSED_BY_NAME_AND_A_HIDDEN_ART_LAYER_IS_FILLED_COLOUR_ONLY_AS_A_FILE_IS', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the hidden art colour-only green');
      }
    } finally {
      rmSync(cutStage, { recursive: true, force: true });
    }

    // The draw order of plan parts, patches and cuts, by hand: "back" patches then "back" cuts; each plan part after the
    // patches and then the cuts drawn {before} it; "front" patches then "front" cuts. Without cuts it is what it was.
    const pq = (name: string, draw: Patch['draw']): Patch => ({ name, box: [0, 0, 1, 1], alpha: 'box', draw });
    const cq = (into: string, draw: Cut['draw']): Cut => ({ from: 'a', into, polygon: [[0, 0], [1, 0], [0, 1]], draw, overlap: 0 });
    const ps = [pq('p1', 'back'), pq('p2', { before: 'b' }), pq('p3', 'front')];
    const cs = [cq('c1', 'front'), cq('c2', 'back'), cq('c3', { before: 'b' }), cq('c4', { before: 'a' })];
    const named = (o: ReturnType<typeof drawOrder>): string => o.map((d) => ('plan' in d ? ['a', 'b'][d.plan] : 'patch' in d ? ps[d.patch].name : cs[d.cut].into)).join(',');
    const mixed = named(drawOrder(['a', 'b'], ps, cs));
    const bare = JSON.stringify(drawOrder(['a', 'b'], ps)) === JSON.stringify(drawOrder(['a', 'b'], ps, []));
    say(
      'AS52_A_CUT_PIECE_IS_DRAWN_WHERE_ITS_DRAW_SAYS_BESIDE_THE_PATCHES',
      mixed === 'p1,c2,c4,a,p2,c3,b,p3,c1' && bare,
      `plan a, b; patches back p1, before b p2, front p3; cuts front c1, back c2, before b c3, before a c4 -> ${mixed} (by hand p1,c2,c4,a,p2,c3,b,p3,c1); no cuts = the two-list order: ${bare}`,
      'parts.json order is draw order and the rig\'s slots follow it; a piece needs a place of its own, stated by the author with the vocabulary a patch already has, and a config without cuts must draw what it drew before',
    );

    // Derivation (fixtures/assemble_fixture.ts): full-run tags with >= 150 run px
    // are headwear (192), bottomwear (336) and topwear (600) — back hair (132) and
    // footwear (120 after its speck) fall short; head-run tags: back hair (704) and
    // face (576). back hair first; headwear is a head tag the head run lacks while
    // the full run has 192 rig px (k = 1), so it goes after back hair with a note;
    // then bottomwear and topwear in the full run's draw order; then face. The full
    // run's back hair ends on run row 43, and 44 * 1 = 44 > the crop line 28 + 8.
    const prop = proposePlan(base.full, base.head, { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    say(
      'AS05_PROPOSE_PLAN_IS_THE_HAND_DERIVED_ONE',
      JSON.stringify(prop) === JSON.stringify(EXPECTED_PROPOSAL),
      `plan ${prop.plan.map((p) => p[0]).join(', ')}; extend ${prop.extend_below_crop.map((e) => e.part).join(', ')}; notes: ${prop.notes.join(' | ')}`,
      'the order rules, the 150-px floor, the head-run shortfall note and the extend rule of assemble_parts.py propose_plan, each exercised once',
    );

    const mutants: Array<[string, string, () => unknown]> = [
      ['a plan entry naming a tag its run does not hold', 'ASSEMBLE_PLAN_TAG_IN_RUN', () => assemble({ ...base, plan: [...base.plan, ['wings', 'full', 'wings']], seamRule: 'near-white' })],
      ['an extend entry naming a tag its run does not hold', 'ASSEMBLE_EXTEND_TAG_IN_RUN', () => assemble({ ...base, extend: [{ part: 'hair_back', run: 'full', tag: 'front hair' }], seamRule: 'near-white' })],
      ['a part whose layer is all ghost', 'ASSEMBLE_PART_OPAQUE', () => assemble({ ...base, plan: [...base.plan, ['neck', 'full', 'neck']], seamRule: 'near-white' })],
      ['a head box past the painting', 'ASSEMBLE_HEAD_BOX_INSIDE', () => assemble({ ...base, headBox: [96, 0, 160, 64], seamRule: 'near-white' })],
      ['a resolution the runs were not made at', 'ASSEMBLE_RUN_CANVAS', () => assemble({ ...base, resolution: 32, seamRule: 'near-white' })],
      ['a rig scale that makes no rig', 'ASSEMBLE_RIG_SIZE', () => assemble({ ...base, rigScale: 0.001, seamRule: 'near-white' })],
      ['a patch box past the rig', 'ASSEMBLE_PATCH_BOX_INSIDE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 65, 64], alpha: 'box', draw: 'back' }], seamRule: 'near-white' })],
      ['a silhouette patch where the painting has no figure', 'ASSEMBLE_PATCH_OPAQUE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 4, 64], alpha: 'silhouette', draw: 'back' }], seamRule: 'near-white' })],
      ['a config with no seethrough block', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseConfig(assembleConfig({ seethrough: false })))],
      ['a proposal config with no rig_scale', 'CONFIG_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: {} }, 'layers'))],
      ['a proposal config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 } }, 'layers'))],
      ['an assemble config with no plan yet', 'CONFIG_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: 0.5 } }, 'assemble'))],
      ['an assemble config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5, plan: PLAN } }, 'assemble'))],
    ];
    const outcomes = mutants.map(([what, code, run]) => {
      const err = refusals(run);
      return { what, code, ok: err !== null && err.problems.some((p) => p.code === code), got: codes(err), line: err?.problems.find((p) => p.code === code) };
    });
    const missed = outcomes.filter((o) => !o.ok);
    say(
      'AS06_EVERY_REFUSAL_PATH_FIRES_BY_NAME',
      missed.length === 0,
      missed.length === 0
        ? `${outcomes.length} planted inputs, each refused under its code; e.g. ${outcomes[0].line?.code}: ${outcomes[0].line?.object} — ${outcomes[0].line?.detail}`
        : missed.map((o) => `${o.what}: wanted ${o.code}, got ${o.got}`).join('; '),
      'the reference raised a KeyError, printed EMPTY and went on, read row -1, or assumed 1024 on each of these; here each is a refusal naming the object, the value found and the value required',
    );

    // Issue #78: the landscape twin (fixtures/assemble_fixture.ts, "The landscape twin"). The painting is
    // 128x124, so the full run's map is k = (128 / 64) x 0.5 = 1, tx = 0, ty = -2 x 0.5 = -1: a run
    // rectangle on rows 21..50 lands on rig rows 20..49 of a 64x62 rig. The planted frame has its top pad
    // dropped, which is the map before #78 on a square painting: the same rectangle on rows 21..50.
    const wideFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    const block64 = newRaster(RESOLUTION, RESOLUTION);
    for (let y = 21; y < 51; y++) for (let x = 10; x < 30; x++) block64.data.set([...C, 255], (y * RESOLUTION + x) * 4);
    const rows = (r: Raster): string => {
      let lo = -1;
      let hi = -1;
      for (let y = 0; y < r.height; y++) {
        for (let x = 0; x < r.width; x++) {
          if (r.data[(y * r.width + x) * 4 + 3] > 0) {
            if (lo < 0) lo = y;
            hi = y;
            break;
          }
        }
      }
      return `${lo}..${hi}`;
    };
    const mapped = layerToRig(block64, wideFrame, 'full');
    const dropped = layerToRig(block64, { ...wideFrame, fullPadTop: 0 }, 'full');
    say(
      'AS20_A_LANDSCAPE_FULL_RUN_MAPS_BACK_THROUGH_THE_TOP_PAD',
      wideFrame.fullPad === 0 && wideFrame.fullPadTop === LANDSCAPE_PAD_TOP && mapped.width === 64 && mapped.height === 62 && rows(mapped) === '20..49' && rows(dropped) === '21..50',
      `128x124 -> pads left ${wideFrame.fullPad}, top ${wideFrame.fullPadTop} (0 and 2 by hand); run rows 21..50 -> rig rows ${rows(mapped)} of ${mapped.width}x${mapped.height} (20..49 by hand); with the top pad dropped: ${rows(dropped)}`,
      'the full run is See-through on the padded square; mapping it back without the vertical pad moves every full-run part down by the pad in rig pixels',
    );

    const wideDir = join(dir, 'landscape');
    writeAssembleFixture(wideDir, assembleConfig(), landscapePainting(), { full: LANDSCAPE_FULL_LAYERS, head: HEAD_LAYERS });
    const wideBase = fixtureInput(wideDir);
    const wide = assemble({ ...wideBase, seamRule: 'near-white' });
    const wideGot = serializeParts(wide.parts);
    const sameImages = wide.images.length === result.images.length && wide.images.every((p, i) => p.record.name === result.images[i].record.name && Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(result.images[i].image))) === 0);
    // The planted input: the portrait's full run read against the landscape painting — See-through layers
    // cut from a square the painting was NOT centred on — lands every full-run part one rig row high.
    const highDir = join(dir, 'landscape-unshifted');
    writeAssembleFixture(highDir, assembleConfig(), landscapePainting());
    const high = assemble({ ...fixtureInput(highDir), seamRule: 'near-white' });
    const highTop = high.parts.parts.find((p) => p.name === 'topwear');
    say(
      'AS21_THE_LANDSCAPE_TWIN_ASSEMBLES_TO_THE_PORTRAIT_S_PARTS_IN_PAINTING_PIXELS',
      wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS) && sameImages && highTop?.y === 19 && serializeParts(high.parts) !== wideGot,
      `parts.json equals the hand-derived landscape one (the portrait's parts on a 64x62 rig): ${wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS)}; every part PNG byte-identical to the portrait run's: ${sameImages}; ` +
        `the unmoved full run on the landscape painting puts topwear at y ${highTop?.y} (20 is the figure's)`,
      'the rig stays in painting pixels: the pad is See-through\'s input only, so the same figure is the same parts whichever square it was fed on',
    );

    // --propose-plan's extend rule reads a full-run row as a rig row, so it carries the pad as the warp
    // does: rig row = (row + 1) x 1 - 1. A back hair ending on landscape run row 36 ends on rig row 36,
    // which is not more than 8 below the crop line 28: no extend. Read without the pad (the same run on a
    // square painting), it ends on 37 and is extended.
    const wideG = { sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const wideProp = proposePlan(wideBase.full, wideBase.head, wideG);
    const edgeHair = LANDSCAPE_FULL_LAYERS.map((l) => (l.name === 'back hair' ? { ...l, rects: [{ ...l.rects[0], y0: 15, y1: 37 }] } : l));
    writeRun(join(dir, 'edge-full'), edgeHair);
    const edgeFull = readWrapperLayers(join(dir, 'edge-full'));
    const atEdge = proposePlan(edgeFull, wideBase.head, wideG);
    const atEdgeUnpadded = proposePlan(edgeFull, wideBase.head, { ...wideG, sourceH: SOURCE_SIDE });
    say(
      'AS22_PROPOSE_PLAN_ON_THE_LANDSCAPE_TWIN_READS_FULL_RUN_ROWS_THROUGH_THE_TOP_PAD',
      JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL) && atEdge.extend_below_crop.length === 0 && atEdgeUnpadded.extend_below_crop.length === 1,
      `the twin's proposal equals the portrait's hand-derived one: ${JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL)}; back hair ending on run row 36: extend ${JSON.stringify(atEdge.extend_below_crop)}; the same run read with no pad: extend ${atEdgeUnpadded.extend_below_crop.map((e) => e.part).join(', ') || 'none'}`,
      'the extend rule compares a full-run row with the crop line in rig pixels, so it must map the row exactly as the warp does, or a lock that ends at the crop is pulled below it',
    );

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

    // Issue #233: a full-run body no planned part covers is named, by the proposer and by the assemble summary
    // (fixtures/assemble_fixture.ts, "The uncovered-body twins", derives every figure below).
    const tailDir = join(dir, 'tail');
    writeAssembleFixture(tailDir, assembleConfig({ plan: EXPECTED_PROPOSAL.plan, extend: EXPECTED_PROPOSAL.extend_below_crop }), flatPainting(), { full: TAIL_FULL_LAYERS, head: TAIL_HEAD_LAYERS });
    const tailBase = fixtureInput(tailDir);
    const g0 = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const tailProp = proposePlan(tailBase.full, tailBase.head, g0);
    const tb = TAIL_BODY;
    const tailNote =
      `back hair: the full run's layer holds a body of ${tb.px} rig px at ${tb.x},${tb.y} ${tb.w}x${tb.h} that no planned part covers (a body: at least 150 rig px past a 5x5 opening); ` +
      'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere ' +
      '-> take hair_back from the full run (["hair_back", "full", "back hair"]), or add the full-run layer as a second part drawn just behind hair_back';
    const tailWant = { ...EXPECTED_PROPOSAL, notes: [EXPECTED_HEADWEAR_NOTE, tailNote, ...EXPECTED_UNPLANNED_NOTES] };
    say(
      'AS58_PROPOSE_PLAN_NAMES_A_FULL_RUN_BODY_THE_HEAD_RUN_PART_DOES_NOT_REACH',
      JSON.stringify(tailProp) === JSON.stringify(tailWant),
      `a head-run bob that stops above the crop line and a full-run tail beside it -> notes: ${tailProp.notes.join(' | ')}`,
      'the plan is printed before anything is assembled; a tail extend_below_crop cannot reach is lost whole, and notes: [] told the author nothing — the note names the layer, the body, the rule that skipped it and the continuation',
    );

    const bandDir = join(dir, 'band');
    writeAssembleFixture(bandDir, assembleConfig(), flatPainting(), { full: BAND_FULL_LAYERS, head: HEAD_LAYERS });
    const bandBase = fixtureInput(bandDir);
    const bandProp = proposePlan(bandBase.full, bandBase.head, g0);
    const baseProp = proposePlan(base.full, base.head, g0);
    const quietNotes = (p: { notes: string[] }): boolean => p.notes.every((n) => !n.includes('no planned part covers'));
    say(
      'AS59_HAIR_CONTINUED_BELOW_THE_CROP_AND_A_SEAM_BAND_ARE_NOT_UNCOVERED_BODIES',
      JSON.stringify(baseProp) === JSON.stringify(EXPECTED_PROPOSAL) && JSON.stringify(bandProp) === JSON.stringify(EXPECTED_PROPOSAL) && quietNotes(baseProp) && quietNotes(bandProp),
      `hair reaching the crop line, continued: notes ${JSON.stringify(baseProp.notes)}; the same hair grown by a ${BAND_PX}-px band (over the 150 bar, no 5x5 square inside): notes ${JSON.stringify(bandProp.notes)}`,
      'extend_below_crop covers a lock that reaches the crop line, as today, so nothing is said; and the two runs\' silhouettes of one layer differ by a few pixels all round, a long band that is no hair — the opening is what keeps the note off every outline',
    );

    // Issue #308: every tag a layer of either run holds that no row takes is named once, with why. Derived by hand
    // (fixtures/assemble_fixture.ts, EXPECTED_UNPLANNED_NOTES): the flat fixture leaves out footwear (120 run px, under
    // the 150 floor) and the full run's neck (a head tag, all ghost); the planted twins below move one fact each.
    const px = '(px: run pixels of alpha above 8 after ghost clean-up)';
    const inNoRow = (p: { notes: string[] }): string[] => p.notes.filter((n) => n.includes(': in no plan row — '));
    const namedOnce = (p: { plan: unknown[]; notes: string[] }, full: LayerSet, head: LayerSet): string[] => {
      const rows = new Set((p.plan as PlanEntry[]).map((e) => e[2]));
      const tags = [...new Set([...full.layers, ...head.layers].map((l) => l.name))];
      return tags.filter((t) => (rows.has(t) ? 1 : 0) + p.notes.filter((n) => n.startsWith(`${t}: in no plan row — `)).length !== 1);
    };
    // The footwear grown to 20 x 8 = 160 px, over the floor: proposed as shoes, in the full run's draw order after topwear, and named no more.
    const grownFull = withLayer(base.full, paintedLayer('footwear', [10, 54, 20, 8], () => [100, 60, 40, 255]));
    const grown = proposePlan(grownFull, base.head, g0);
    // A head-run eyewear of 20 x 10 = 200 px: over the floor, but eyewear is no head tag, and the full run holds none.
    const eyeHead = withLayer(base.head, paintedLayer('eyewear', [0, 0, 20, 10], () => [100, 60, 40, 255]));
    const eyed = proposePlan(base.full, eyeHead, g0);
    const eyewearNote = `eyewear: in no plan row — full run: no layer; head run: 200 px, but the proposer takes eyewear from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts) ${px}`;
    say(
      'AS231_PROPOSE_PLAN_NAMES_EVERY_LAYER_IN_NO_ROW_ONCE_WITH_WHY',
      JSON.stringify(inNoRow(baseProp)) === JSON.stringify(EXPECTED_UNPLANNED_NOTES) &&
        namedOnce(baseProp, base.full, base.head).length === 0 &&
        JSON.stringify(grown.plan.map((e) => e[0])) === JSON.stringify(['hair_back', 'bottomwear', 'topwear', 'shoes', 'hairpin', 'face']) &&
        JSON.stringify(inNoRow(grown)) === JSON.stringify([EXPECTED_UNPLANNED_NOTES[1]]) &&
        namedOnce(grown, grownFull, base.head).length === 0 &&
        JSON.stringify(eyed.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
        JSON.stringify(inNoRow(eyed)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, eyewearNote]) &&
        namedOnce(eyed, base.full, eyeHead).length === 0,
      `flat fixture: ${JSON.stringify(inNoRow(baseProp))}; tags named other than once: ${JSON.stringify(namedOnce(baseProp, base.full, base.head))}; footwear grown to 160 px -> plan ${grown.plan.map((e) => e[0]).join(', ')}, in-no-row notes ${JSON.stringify(inNoRow(grown).map((n) => n.split(':')[0]))}; a 200-px head-run eyewear -> ${JSON.stringify(inNoRow(eyed).at(-1) ?? null)}`,
      'issue #308: a run of 29 layers drafted a plan of 22 rows with notes: [] — the reader could not tell an empty layer from one no rule takes from one left out by mistake; each is named once with its count and the line or the rule, and a layer the plan takes is named by none',
    );

    // nose: never planned (the reference's rule) at any size, and the note says what a nose part would buy.
    const noseHead = (n: number): LayerSet => withLayer(base.head, paintedLayer('nose', [30, 30, 8, 8], (i) => (i < n ? [100, 60, 40, 255] : null)));
    const noseNote = (counts: string, how: string): string =>
      `nose: in no plan row — the proposer never plans nose (the reference implementation's rule, which this port keeps); ${counts} ${px}; ${how}`;
    const addRow =
      'propose reads the head\'s pitch (where the nose sits between the eye midpoint and the mouth) only off a part tagged nose, and without one prints "not read: no part tagged nose"; to have it read, add ["nose", "head", "nose"] to assemble.plan after the row that takes "face" (the head run\'s layer holds the more of it) and run assemble and propose again';
    // 48 px (six rows of the 8 x 8 box): under the floor, kept by the ghost rule (one component of at least 40 px); 64 px: the whole box, still under the floor.
    const small = proposePlan(base.full, noseHead(48), g0);
    const whole = proposePlan(base.full, noseHead(64), g0);
    const blank = proposePlan(base.full, noseHead(0), g0);
    const wantSmall = noseNote('full run no layer, head run 48 px', addRow);
    const wantWhole = noseNote('full run no layer, head run 64 px', addRow);
    const wantBlank = noseNote('full run no layer, head run 0 px', "neither run's layer holds a pixel, so there is no nose part to add");
    say(
      'AS232_NOSE_IS_NAMED_AS_NEVER_PLANNED_WITH_THE_ROW_THAT_LETS_PROPOSE_READ_THE_PITCH',
      JSON.stringify(small.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
        JSON.stringify(inNoRow(small)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantSmall]) &&
        JSON.stringify(inNoRow(whole)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantWhole]) &&
        JSON.stringify(inNoRow(blank)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantBlank]),
      `48 px -> ${JSON.stringify(inNoRow(small).at(-1) ?? null)}; 0 px -> ${JSON.stringify(inNoRow(blank).at(-1) ?? null)}`,
      "issue #308: propose said 'the nose sits — (not read: no part tagged nose)' and was the first to mention the layer at all; the plan step is where the author can still add the row, so it says the layer existed, that leaving it out is the rule, and what adding it buys",
    );

    const tailRun = assemble({ ...tailBase, seamRule: 'near-white' });
    const tailLines = tailRun.uncovered.map((d) => uncoveredLine(d));
    const tailLine =
      `uncovered: ${tb.px} of the ${TAIL_UNCOVERED_ERROR_PX} uncovered error px lie on the full run's "back hair", in a body of ${tb.px} px at ${tb.x},${tb.y} ${tb.w}x${tb.h}; ` +
      'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere';
    const hb = HEADWEAR_BODY;
    const headwearLine = `uncovered: ${hb.px} of the 2611 uncovered error px lie on the full run's "headwear", in a body of ${hb.px} px at ${hb.x},${hb.y} ${hb.w}x${hb.h}; the plan takes no part from "headwear"`;
    const proposedRun = assemble({ ...base, plan: EXPECTED_PROPOSAL.plan as PlanEntry[], extend: EXPECTED_PROPOSAL.extend_below_crop as Extend[], seamRule: 'near-white' });
    say(
      'AS60_THE_ASSEMBLE_SUMMARY_NAMES_THE_FULL_RUN_LAYER_ITS_UNCOVERED_ERROR_LIES_ON',
      tailRun.figures.uncoveredErrorPx === TAIL_UNCOVERED_ERROR_PX && tailLines.length === 1 && tailLines[0] === tailLine && r1.out.includes(`\n${headwearLine}\n`) && result.uncovered.length === 1 && proposedRun.uncovered.length === 0,
      `the tail twin on its proposed plan: ${tailLines.join(' | ') || 'no line'}; the flat fixture on its own plan, from the CLI: ${r1.out.includes(headwearLine) ? headwearLine : 'MISSING'}; the flat fixture on its proposed plan (hairpin taken, hair continued): ${proposedRun.uncovered.length} line(s)`,
      'the error map showed the lost tail and the summary said only a count; the line puts the layer, the body and the rule into the text an agent reads, and says nothing when every body is covered',
    );

    // Issue #255: the owner of a painting pixel follows the plan's draw order.
    const overDir = join(dir, 'overlap');
    writeAssembleFixture(overDir, assembleConfig({ plan: OVERLAP_PLAN, extend: [] }), flatPainting(), { full: OVERLAP_FULL, head: FRAMED_HEAD });
    const overBase = fixtureInput(overDir);
    const overRun = assemble({ ...overBase, seamRule: 'near-white' });
    const overFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    const overSrc = sourceInRig(overBase.source, overFrame.W, overFrame.H);
    const [sx0, sy0, sx1, sy1] = OVERLAP_SHARED;
    const rgbOff = (d: Uint8ClampedArray, i: number, rgb: readonly number[]): number => Math.max(Math.abs(d[i] - rgb[0]), Math.abs(d[i + 1] - rgb[1]), Math.abs(d[i + 2] - rgb[2]));
    const navy = (r: Raster, at: (x: number, y: number) => number): number => {
      let n = 0;
      for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (r.data[at(x, y) * 4 + 3] >= 250 && rgbOff(r.data, at(x, y) * 4, NAVY) !== 0) n++;
      return n;
    };
    /** The stage's figures per part, and the shared pixels of bottomwear that are not NAVY, under one owner rule (null rank = See-through's depth). */
    const overRule = (rank: number[] | null): { counts: Record<string, number[]>; stolen: number } => {
      const layers = runLayers(overBase.full, RESOLUTION);
      const rigLayers = layers.map((l) => layerToRig(l.canvas, overFrame, 'full'));
      const st = projectSource(rigLayers, overSrc, overFrame, 'full', 'core', rank);
      const counts: Record<string, number[]> = {};
      layers.forEach((l, i) => {
        let vis = 0;
        let occ = 0;
        for (let p = 0; p < overFrame.W * overFrame.H; p++) if (rigLayers[i].data[p * 4 + 3] > 8) st[i].clear.data[p] === 1 ? vis++ : occ++;
        counts[l.tag] = [st[i].taken, vis, occ];
      });
      const bi = layers.findIndex((l) => l.tag === 'bottomwear');
      return { counts, stolen: navy(rigLayers[bi], (x, y) => y * overFrame.W + x) };
    };
    const ranks = planRanks(runLayers(overBase.full, RESOLUTION).map((l) => l.tag), 'full', OVERLAP_PLAN as PlanEntry[]);
    const byPlan = overRule(ranks);
    const byDepth = overRule(null);
    const wantRule = (e: { legwear: readonly number[]; bottomwear: readonly number[]; stolen: number }): string => JSON.stringify({ counts: { legwear: e.legwear, bottomwear: e.bottomwear }, stolen: e.stolen });
    const gotRule = (g: { counts: Record<string, number[]>; stolen: number }): string => JSON.stringify({ counts: { legwear: g.counts.legwear, bottomwear: g.counts.bottomwear }, stolen: g.stolen });
    const overPart = (n: string): PlacedPart | undefined => overRun.images.find((q) => q.record.name === n);
    const skirt = overPart('bottomwear');
    const thigh = overPart('legwear');
    const stageStolen = skirt === undefined ? -1 : navy(skirt.image, (x, y) => (y - skirt.record.y) * skirt.record.w + (x - skirt.record.x));
    const stageCounts = [thigh, skirt].map((q) => (q === undefined ? null : [q.record.source_px_taken, q.record.visible_px, q.record.occluded_px]));
    let sharedErr = 0;
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (rgbOff(overRun.recomposite.data, (y * overFrame.W + x) * 4, C) > ASSEMBLE_ERROR_LIMIT) sharedErr++;
    say(
      'AS61_WHERE_DEPTH_AND_THE_PLAN_DISAGREE_THE_PART_THE_PLAN_DRAWS_IN_FRONT_TAKES_THE_SHARED_PIXELS',
      gotRule(byPlan) === wantRule(OVERLAP_EXPECTED.plan) &&
        gotRule(byDepth) === wantRule(OVERLAP_EXPECTED.depth) &&
        JSON.stringify(stageCounts) === JSON.stringify([OVERLAP_EXPECTED.plan.legwear, OVERLAP_EXPECTED.plan.bottomwear]) &&
        stageStolen === OVERLAP_EXPECTED.plan.stolen &&
        sharedErr === 0,
      `plan order (the stage): ${gotRule(byPlan)}, the stage's records [taken, visible, occluded] ${JSON.stringify(stageCounts)}, shared bottomwear px off NAVY in parts/bottomwear.png ${stageStolen}; See-through's depth: ${gotRule(byDepth)}; recomposite error px over the ${(sx1 - sx0) * (sy1 - sy0)}-px shared region ${sharedErr}`,
      'a skirt See-through puts in front of the thigh the plan draws over it: by depth the skirt takes 208 thigh pixels from the painting (its colour is inside the drift limit), a patchwork that cracks once the two parts move apart; the recomposite cannot see it (the thigh is drawn over it), so the owner rule is the only place it is decided',
    );

    // Issue #255: refusals that form a body are named, with who holds the body in the draw order.
    const driftDir = join(dir, 'drift');
    writeAssembleFixture(driftDir, assembleConfig({ plan: DRIFT_PLAN, extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
    const driftRun = assemble({ ...fixtureInput(driftDir), seamRule: 'near-white' });
    const db = DRIFT_BODY;
    const driftVerdictFacts = (s: string): boolean =>
      /informational/i.test(s) &&
      /no gate reads/i.test(s) &&
      /can clear/i.test(s) &&
      /or move/i.test(s) &&
      /swap, rebuild and read (?:this line )?again/i.test(s) &&
      /removing.*input layers/i.test(s) &&
      /seam.*repaints.*rule.*painting/i.test(s) &&
      !/only moves it between parts/i.test(s);
    const driftWant =
      `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
      `by the plan's draw order "face" holds ${db.px} px of it (the top-most part at alpha >= 250), "face" drawn in front of "topwear"`;
    const driftLines = driftRun.drift.map(driftLine);
    const driftCli = runCli(['assemble', '--source', join(driftDir, 'painting.png'), '--full', join(driftDir, 'full'), '--head', join(driftDir, 'head'), '--config', join(driftDir, 'config.json'), '--out', join(driftDir, 'out')]);
    say(
      'AS62_A_REFUSED_BODY_ANOTHER_PART_HOLDS_IS_NAMED_WITH_ITS_BOX_AND_THAT_PART',
      driftLines.length === 1 &&
        driftLines[0].startsWith(`${driftWant}; `) &&
        driftVerdictFacts(driftLines[0]) &&
        driftCli.status === 0 &&
        driftCli.out.includes(`\n${driftLines[0]}\n`),
      `a Z block on topwear under the head run's face: ${driftLines.join(' | ') || 'no line'}; from the CLI (exit ${driftCli.status}): ${driftLines.length === 1 && driftCli.out.includes(driftLines[0]) ? 'printed' : 'MISSING'}`,
      'refused pixels in one large body that the plan draws another part over are the signature of "this layer is not the owner here", and the log gave a count; the line names the part, the body and the part the plan puts there',
    );

    const scatterDir = join(dir, 'scatter');
    writeAssembleFixture(scatterDir, assembleConfig({ plan: [['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_SCATTER_FULL, head: FRAMED_HEAD });
    const scatterRun = assemble({ ...fixtureInput(scatterDir), seamRule: 'near-white' });
    const scatterRefused = scatterRun.parts.parts.find((q) => q.name === 'topwear')?.refused_drift_px ?? -1;
    say(
      'AS63_SCATTERED_REFUSALS_AND_A_BODY_NO_OTHER_PART_HOLDS_PRINT_NO_LINE',
      scatterRefused === DRIFT_SCATTER_PX && scatterRun.drift.length === 0 && result.parts.parts.find((q) => q.name === 'bottomwear')?.refused_drift_px === 200 && result.drift.length === 0 && overRun.drift.length === 0,
      `a Z checkerboard over topwear's core: ${scatterRefused} px refused (more than the 150 px bar), ${scatterRun.drift.length} drift line(s); the flat fixture's all-Z bottomwear, a 200-px body nothing is drawn over: ${result.drift.length}; the overlap fixture (NAVY inside the limit): ${overRun.drift.length}`,
      'a See-through layer disagrees with the painting a pixel here and there all over a real figure, and size alone would print on every part — the 5x5 opening keeps the line to a body; a body the part holds itself names no owner, and on four of five public paintings such bodies exist on parts nothing is drawn over',
    );

    // Issue #351 items 3 and 5: when a part holds its own refused body and a part drawn behind it matches the painting
    // within DRIFT_LIMIT, driftBodies names the behind part; and holeKinds partitions uncoveredErrorPx into no-layer
    // and on-a-layer components.
    const behindDir = join(dir, 'drift-behind');
    writeAssembleFixture(behindDir, assembleConfig({ plan: [['face', 'head', 'face'], ['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
    const behindRun = assemble({ ...fixtureInput(behindDir), seamRule: 'near-white' });
    const behindLines = behindRun.drift.map(driftLine);
    const behindWant =
      `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
      `by the plan's draw order "topwear" holds ${db.px} px of it (the top-most part at alpha >= 250); the painting is within 90 of "face" (${db.px} px at alpha >= 250, drawn behind "topwear")`;
    say(
      'AS64_A_REFUSED_BODY_MATCHED_BY_A_PART_DRAWN_BEHIND_IT_IS_NAMED_AND_HOLE_KINDS_PARTITIONS_UNCOVERED_ERROR',
      behindLines.length === 1 &&
        behindLines[0].startsWith(`${behindWant}; `) &&
        driftVerdictFacts(behindLines[0]) &&
        result.holeKinds.noLayer.px + result.holeKinds.betweenLayers.px === result.figures.uncoveredErrorPx &&
        result.holeKinds.noLayer.px === 2443 &&
        result.holeKinds.betweenLayers.px === 168 &&
        r1.out.includes('uncovered error by cause: no layer (alpha <= 8 on every layer; only assemble.patches from the painting can cover): 2443 px in 1 component(s) (largest 2443 px at 0,0 64x64); on a layer (alpha > 8 on a layer, below covered alpha 128 in the parts): 168 px in 1 component(s) (largest 168 px at 4,2 16x12)'),
      `behind drift: ${behindLines[0] ?? 'none'}; holeKinds on flat fixture: noLayer=${result.holeKinds.noLayer.px} + betweenLayers=${result.holeKinds.betweenLayers.px} = ${result.figures.uncoveredErrorPx}`,
      'issue #351: when a part drawn in front refuses a body whose painting colour matches a part drawn behind it, driftLine names that behind part; and holeKindsLine splits uncoveredErrorPx into pixels where no See-through layer has alpha > 8 (only assemble.patches can cover) vs pixels on a layer',
    );

    runYieldContourChecks((name, pass, detail) => say(name, pass, detail, 'issue #841: public synthetic source projection and protected ownership controls'));

    // Issue #819: independent flat-colour controls. A 48x48 front square's 5x5-eroded core is 44x44 = 1936.
    // Moving peers keep the existing seam/fringe passes from repainting the planted source defect.
    const yieldFixture819 = (label: string, opt: { frontDelta?: number; backDelta?: number; frontAlpha?: number; backAlpha?: number; back?: boolean; speck?: boolean } = {}): Omit<AssembleInput, 'seamRule'> => {
      const yd = join(dir, 'yield-' + label);
      const rgb819 = (d: number): [number, number, number] => [100 + d, 100, 100];
      const rectangle819 = (lo: number, hi: number, d: number) => ({ x0: lo, y0: lo, x1: hi, y1: hi, colour: rgb819(d) });
      const yp: Array<[string, 'full', string]> = [...(opt.back === false ? [] : [['under', 'full', 'neck'] as [string, 'full', string]]), ['front', 'full', 'topwear']];
      writeAssembleFixture(yd, assembleConfig({ plan: yp, extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, rgb819(0), []), {
        full: [...(opt.back === false ? [] : [{ name: 'neck', depth: 0.6, rects: [rectangle819(0, 64, opt.backDelta ?? 0)] }]), { name: 'topwear', depth: 0.4, rects: [rectangle819(8, 56, opt.frontDelta ?? 100), ...(opt.speck ? [{ x0: 32, y0: 32, x1: 33, y1: 33, colour: rgb819(100) }] : [])] }], head: FRAMED_HEAD,
      });
      for (const [tag, alpha] of [['neck', opt.backAlpha], ['topwear', opt.frontAlpha]] as const) {
        if (alpha === undefined || (tag === 'neck' && opt.back === false)) continue;
        const path = join(yd, 'full', 'parts', tag + '.png'), image = readPng(path);
        for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 0) image.data[i] = alpha;
        writeFileSync(path, encodePngBytes(image));
      }
      return { ...fixtureInput(yd), turnMovingPair: () => true };
    };
    const yieldRun819 = (label: string, enabled: boolean, opt: Parameters<typeof yieldFixture819>[1] = {}) => {
      const input = { ...yieldFixture819(label, opt), seamRule: 'near-white' as const, yieldRefused: enabled };
      return assemble(input);
    };
    // #825: an independent max-min ROI outside the stationary hem catches
    // source ink travelling on the rotating amodal layer, without rewarding holes.
    const softOff825 = assemble(softOccluderFixture());
    const softOn825 = assemble({ ...softOccluderFixture(), keepUnderOccluders: ['under'] });
    const under825 = (r: ReturnType<typeof assemble>) => r.images.find(p => p.record.name === 'under')!;
    const offDiff825 = softTrailDiff(under825(softOff825));
    // HQ #1073 ruling: #828's alpha 8..128 range overlaps ghost cleanup at 8.
    // Preserve the zero oracle on the first drawn value, alpha 9, separately.
    const drawnFixture833 = softOccluderFixture('soft', 9);
    const drawnOn833 = assemble({ ...drawnFixture833, keepUnderOccluders: ['under'] });
    const drawnOff833 = assemble(softOccluderFixture('soft', 9));
    const drawnDiff833 = softTrailDiff(under825(drawnOn833));
    const bounded833 = softTrailBounds(under825(softOn825), softOccluderFixture().full.layers[1].pixels);
    say('AS825_SOFT_HEM_RED_FIRST_AND_OWN_AMODAL_PIXELS_REMOVE_THE_MAX_MIN_TRAIL_WITHOUT_HOLES',
      offDiff825.count > 0 && bounded833.valid && bounded833.ghosts.length > 0 && bounded833.drawn > 0 &&
        drawnDiff833.count === 0 && drawnDiff833.population > 0 && drawnDiff833.alphaHoles === 0 && under825(drawnOn833).image.data.every((v, i) => v === SOFT_SKIN[i % 4]),
      `off=${JSON.stringify(offDiff825)}; ghost=${JSON.stringify(bounded833)}; alpha9=${JSON.stringify(drawnDiff833)}`,
      'HQ #1073 ruling on #828 alpha 8..128: each ghost residual is bounded by its own raw cover alpha with zero holes; first-drawn alpha 9 retains the original zero-ink oracle');
    say('AS833_LOST_DRAWN_SOFT_RESTORATION_FAILS_THE_ZERO_CONJUNCT',
      softTrailDiff(under825(drawnOff833)).count > 0 && !softTrailBounds(under825(drawnOff833), drawnFixture833.full.layers[1].pixels).valid && drawnDiff833.count === 0,
      `restoration disabled=${JSON.stringify(softTrailDiff(under825(drawnOff833)))}; enabled=${JSON.stringify(drawnDiff833)}`,
      'HQ #1073 ruling on #828 alpha 8..128: a planted loss of restoration under drawn alpha 9 must fail the unchanged zero-ink conjunct');
    const ghostProbe833 = bounded833.ghosts[0];
    const boundMutant833 = { ...under825(softOn825), image: newRaster(under825(softOn825).image.width, under825(softOn825).image.height) };
    boundMutant833.image.data.set(under825(softOn825).image.data);
    const ghostIndex833 = ((ghostProbe833.sourceY - boundMutant833.record.y) * boundMutant833.image.width + ghostProbe833.sourceX - boundMutant833.record.x) * 4;
    boundMutant833.image.data[ghostIndex833] = SOFT_SKIN[0] - ghostProbe833.bound - 1;
    const overBound833 = softTrailBounds(boundMutant833, softOccluderFixture().full.layers[1].pixels);
    boundMutant833.image.data[ghostIndex833 + 3] = 0;
    const holeBound833 = softTrailBounds(boundMutant833, softOccluderFixture().full.layers[1].pixels);
    say('AS833_GHOST_BOUND_AND_ALPHA_HOLE_NEGATIVES_ARE_REFUSED',
      bounded833.valid && !overBound833.valid && overBound833.ghosts.some(p => p.observed > p.bound) && !holeBound833.valid && holeBound833.alphaHoles > 0,
      `positive=${bounded833.valid}; excess=${overBound833.ghosts.filter(p => p.observed > p.bound).length}; holes=${holeBound833.alphaHoles}`,
      'HQ #1073 ruling on #828 alpha 8..128: a residual exceeding its mapped raw alpha and a transparent sample both fail the ghost conjunct');
    const ghostOff833 = assemble(cleanedOccluderFixture());
    const ghostOn833 = assemble({ ...cleanedOccluderFixture(), keepUnderOccluders: ['surface'] });
    const ghostSurface833 = ghostOn833.images.find(p => p.record.name === 'surface')!;
    let layerKept833 = 0, paintingMismatch833 = 0;
    for (let y = 9; y < 55; y++) for (let x = 9; x < 55; x++) {
      const p = ((y - ghostSurface833.record.y) * ghostSurface833.image.width + x - ghostSurface833.record.x) * 4;
      const d = 1 + Math.floor(39 * ((x - 8) + 2 * (y - 8)) / 141);
      if ([210 + d, 160 + d, 140 + d].every((v, c) => ghostSurface833.image.data[p + c] === v)) layerKept833++;
      if ([210, 160, 140, 255].some((v, c) => ghostSurface833.image.data[p + c] !== v)) paintingMismatch833++;
    }
    say('AS833_REMOVED_GHOST_IS_NOT_A_FINAL_FRONT_COVER',
      layerKept833 === 0 && paintingMismatch833 === 0 && JSON.stringify(ghostOff833.parts) === JSON.stringify(ghostOn833.parts) &&
        ghostOff833.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(ghostOn833.images[i].image))) === 0) && (ghostOn833.softOcclusion?.length ?? 0) === 0,
      `layer-kept=${layerKept833}; painting mismatch=${paintingMismatch833}; readings=${ghostOn833.softOcclusion?.length ?? 0}`,
      'the generated alpha-8 diagonal is absent in the final stack; the opt-in must match the omitted option and cannot report kept pixels under removed cover');
    const softKept833 = drawnOn833.softOcclusion?.find(q => q.part === 'under');
    say('AS833_REAL_SOFT_COVER_COUNTS_ONLY_RESTORED_FINAL_SUPPORT',
      softKept833 !== undefined && softKept833.kept > 0 && softKept833.kept === softKept833.front.reduce((n, q) => n + q.px, 0) &&
        softOcclusionLine(softKept833).includes(`kept ${softKept833.kept} original own-layer px`) && drawnDiff833.count === 0,
      JSON.stringify(softKept833), 'HQ #1073 ruling on #828 alpha 8..128: the alpha-9 drawn-cover oracle stays zero and its informational count equals restored final support');
    const edge825 = (['opaque', 'none'] as const).map(edge => {
      const off = assemble(softOccluderFixture(edge)), on = assemble({ ...softOccluderFixture(edge), keepUnderOccluders: ['under'] });
      return { edge, equal: JSON.stringify(off.parts) === JSON.stringify(on.parts) && off.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(on.images[i].image))) === 0) };
    });
    say('AS825_OPAQUE_EDGE_AND_NO_FRONT_OCCLUDER_ARE_BYTE_IDENTICAL', edge825.every(p => p.equal), JSON.stringify(edge825), 'a fully opaque edge and absent front cover both take the old path');
    const reordered825 = (enabled: boolean) => assemble({ ...softOccluderFixture(), keepUnderOccluders: enabled ? ['under'] : [], cuts: [{ from: 'cover', into: 'rear_hem', polygon: [[16, 34], [72, 34], [72, 42], [16, 42]], overlap: 0, draw: 'back' }] });
    const rearOff825 = reordered825(false), rearOn825 = reordered825(true);
    say('AS825_CUT_MOVED_BEHIND_THE_UNDER_PART_IS_NOT_A_FRONT_OCCLUDER',
      JSON.stringify(rearOff825.parts) === JSON.stringify(rearOn825.parts) && rearOff825.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(rearOn825.images[i].image))) === 0) && (rearOn825.softOcclusion?.length ?? 0) === 0,
      `final stack=${rearOn825.images.map(p => p.record.name)}; soft readings=${rearOn825.softOcclusion?.length ?? 0}`, 'the final cut draw order, not its source layer order, determines which part covers the under-part');
    const cutRemedy825 = assemble({ ...softOccluderFixture(), cuts: [{ from: 'under', into: 'piece', polygon: [[32, 34], [44, 34], [44, 42], [32, 42]], overlap: 0, draw: { before: 'cover' } }] });
    const pieceReading825 = cutRemedy825.softOcclusion?.find(q => q.part === 'piece');
    say('AS825_DERIVED_CUT_REMEDY_NAMES_THE_CONFIGURABLE_ORIGINAL_PLAN_PART', pieceReading825?.sourcePart === 'under' && softOcclusionLine(pieceReading825).includes('assemble.keep_under_occluders: ["under"]') && !softOcclusionLine(pieceReading825).includes('assemble.keep_under_occluders: ["piece"]'),
      JSON.stringify(pieceReading825), 'a cut name identifies the output, while the remedy names the original source part accepted by the loader; no guessed or unresolvable config name is suggested');
    const cross825 = softOccluderFixture('soft', 9);
    cross825.head = { ...cross825.head, layers: [cross825.full.layers[1]] };
    cross825.full = { ...cross825.full, layers: [cross825.full.layers[0]] };
    cross825.plan = [['under', 'full', 'neck'], ['cover', 'head', 'topwear']];
    const crossOn825 = assemble({ ...cross825, keepUnderOccluders: ['under'] });
    say('AS825_SOFT_FRONT_IN_THE_OTHER_RUN_RETAINS_THE_SAME_OWN_PIXELS', softTrailDiff(under825(crossOn825)).count === 0 && Array.from({ length: 8 * 24 }, (_, i) => [32 + i % 24, 34 + Math.floor(i / 24)]).every(([x, y]) => { const p = under825(crossOn825); const q = ((y - p.record.y) * p.record.w + x - p.record.x) * 4; return SOFT_SKIN.every((v, c) => p.image.data[q + c] === v); }), JSON.stringify(crossOn825.softOcclusion), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 stays zero across runs; the final stack, not run-local ownership, determines cover');
    say('AS825_DERIVED_RETAKE_READING_NAMES_THE_REMEDY_WITHOUT_CLAIMING_A_DRIFT_REFUSAL',
      softOff825.softOcclusion?.find(q => q.part === 'under')?.changed === 100 && softOff825.softOcclusion.some(q => softOcclusionLine(q).includes('assemble.keep_under_occluders: ["under"]')) && softOn825.softOcclusion?.some(q => q.kept > 0 && softOcclusionLine(q).includes('kept')) === true,
      JSON.stringify({ off: softOff825.softOcclusion, on: softOn825.softOcclusion }), 'source-projection writer plus changed original RGBA plus actual soft front support derives the informational report; no observation of motion or defect is invented');
    try {
      const alt825 = (enabled: boolean) => {
        const d = join(dir, 'soft-alternate825-' + enabled), f = softOccluderFixture('soft', 9);
        mkdirSync(d, { recursive: true });
        writeFileSync(join(d, 'painting.png'), encodePngBytes(f.source));
        exportLayers(f.full, join(d, 'full')); writeRun(join(d, 'head'), FRAMED_HEAD, 96);
        const cfg = assembleConfig({ plan: f.plan, extend: [], resolution: 96, rigScale: 1, headBox: f.headBox });
        const ac = cfg.assemble as Record<string, unknown>; ac.keep_under_occluders = enabled ? ['under'] : [];
        ac.alternates = [{ name: 'mirror', source: 'painting.png', full: 'full', head: 'head' }];
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const o = join(d, 'out'), logs: string[] = [];
        const r = assembleStage({ source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: 'core' }, { partsJson: join(o, 'parts.json'), partsDir: join(o, 'parts'), recomposite: join(o, 'recomposite.png'), errorMap: join(o, 'error.png') }, l => logs.push(l));
        const base = under825(r), alternate = readPng(join(o, 'parts', 'mirror_under.png'));
        return { base: softTrailDiff(base), alternate: softTrailDiff({ ...base, image: alternate }), same: Buffer.compare(Buffer.from(encodePngBytes(base.image)), Buffer.from(encodePngBytes(alternate))) === 0, remedy: logs.some(l => l.includes('assemble.keep_under_occluders')) };
      };
      const off = alt825(false), on = alt825(true);
      say('AS825_REAL_STAGE_AND_FULL_ALTERNATE_FORWARD_THE_HANDLE', off.base.count > 0 && off.alternate.count > 0 && on.base.count === 0 && on.alternate.count === 0 && off.same && on.same && off.remedy && on.remedy,
        JSON.stringify({ off, on }), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 stays zero through both actual build.ts branches; the logged remedy and emitted PNGs are read back');
    } catch (error) { say('AS825_REAL_STAGE_AND_FULL_ALTERNATE_FORWARD_THE_HANDLE', false, String(error), 'fixture/reader refusal is not a completed pixel test'); }
    const pixel825 = (r: ReturnType<typeof assemble>, name: string, x: number, y: number): number[] => {
      const p = r.images.find(q => q.record.name === name)!;
      const at = ((y - p.record.y) * p.record.w + x - p.record.x) * 4;
      return Array.from(p.image.data.subarray(at, at + 4));
    };
    const marker825 = [10, 220, 20, 255];
    const filled825 = (enabled: boolean) => assemble({ ...softOccluderFixture(), keepUnderOccluders: enabled ? ['under'] : [], cuts: [{ from: 'under', into: 'piece', polygon: [[32, 34], [44, 34], [44, 42], [32, 42]], overlap: 0, draw: 'front', under: 'amodal-under.png' }], under: [paint(12, 8, [10, 220, 20], [])] });
    const fillOff825 = filled825(false), fillOn825 = filled825(true);
    say('AS825_AUTHORED_UNDER_FILL_AND_FRONT_CUT_KEEP_THEIR_OWN_PROVENANCE',
      JSON.stringify(pixel825(fillOff825, 'under', 36, 38)) === JSON.stringify(marker825) && JSON.stringify(pixel825(fillOn825, 'under', 36, 38)) === JSON.stringify(marker825) && under825(fillOff825).record.provenance?.hand_px === under825(fillOn825).record.provenance?.hand_px && Buffer.compare(Buffer.from(encodePngBytes(fillOff825.images.find(p => p.record.name === 'piece')!.image)), Buffer.from(encodePngBytes(fillOn825.images.find(p => p.record.name === 'piece')!.image))) === 0,
      `under-fill off=${pixel825(fillOff825, 'under', 36, 38)}, on=${pixel825(fillOn825, 'under', 36, 38)}; hand=${under825(fillOff825).record.provenance?.hand_px}/${under825(fillOn825).record.provenance?.hand_px}`, 'a filled base pixel is outside the original region; a cut drawn in front of the cover has no front occluder; neither may be replaced by the original source layer');
    const merged825 = (enabled: boolean) => {
      const f = softOccluderFixture(), marker = newRaster(96, 96);
      for (let p = 0; p < 96 * 96; p++) if (f.full.layers[0].pixels.data[p * 4 + 3] > 0) marker.data.set(marker825, p * 4);
      return assemble({ ...f, full: { ...f.full, layers: [{ ...f.full.layers[0], pixels: marker }, f.full.layers[1]] }, head: { ...f.head, layers: [f.full.layers[0]] }, headBox: [0, 0, 96, 40], plan: [['under', 'head', 'neck'], ['cover', 'full', 'topwear']], extend: [{ part: 'under', run: 'full', tag: 'neck' }], keepUnderOccluders: enabled ? ['under'] : [] });
    };
    const mergeOff825 = merged825(false), mergeOn825 = merged825(true);
    say('AS825_MERGED_SOURCE_SAMPLES_ARE_NOT_REPLACED_BY_THE_HEAD_LAYER_BASELINE',
      JSON.stringify(pixel825(mergeOff825, 'under', 40, 38)) === JSON.stringify(marker825) && JSON.stringify(pixel825(mergeOn825, 'under', 40, 38)) === JSON.stringify(marker825) && under825(mergeOff825).record.merged_px > 0 && under825(mergeOff825).record.merged_px === under825(mergeOn825).record.merged_px,
      `merged off=${pixel825(mergeOff825, 'under', 40, 38)}, on=${pixel825(mergeOn825, 'under', 40, 38)}; merged px=${under825(mergeOff825).record.merged_px}/${under825(mergeOn825).record.merged_px}`, 'trace.from and ring retain extension provenance; a matching coordinate in the original head layer does not authorize replacing a full-run sample');
    const combinedAbsent825 = assemble(yieldLimbCoverFixture()), combinedEmpty825 = assemble({ ...yieldLimbCoverFixture(), keepUnderOccluders: [] });
    const combinedYields825 = combinedAbsent825.yieldReadings ?? [];
    say('AS825_DEFAULT_OFF_COMBINED_YIELD_AND_LIMB_COVER_KEEP_THE_HISTORICAL_PATH',
      combinedYields825.some(q => q.yielded > 0) && combinedYields825.every(q => q.preserved === undefined) && JSON.stringify(combinedAbsent825.parts) === JSON.stringify(combinedEmpty825.parts) && combinedAbsent825.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(combinedEmpty825.images[i].image))) === 0),
      JSON.stringify(combinedYields825), 'with the new handle absent/empty no new keptRetake pixel may skip a historical yield; the lower cap exercises the existing limb-cover protection independently');
    const rawProv825 = under825(drawnOn833).record.provenance;
    const forcedProjectionWriters825 = new Int32Array(96 * 96).fill(AW817.sourceProjection);
    const independentlyClassified825 = pixelProvenance(under825(drawnOn833).image, under825(drawnOn833).record.x, under825(drawnOn833).record.y, 96, forcedProjectionWriters825, [], 0, drawnFixture833.full.layers[0].pixels);
    say('AS825_RESTORED_VALUES_ARE_CLASSIFIED_AS_OWN_LAYER_DESPITE_RETAINED_PROJECTION_WRITERS',
      rawProv825?.unchanged_layer_px === 24 * 72 && rawProv825.automatic_px === 0 && rawProv825.hand_px === 0 && independentlyClassified825.unchanged_layer_px === 24 * 72 && independentlyClassified825.automatic_px === 0,
      JSON.stringify({ actual: rawProv825, forcedProjectionWriters: independentlyClassified825 }), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 retains all own RGBA; immutable raw equality takes precedence over retained or independently forced projection writer IDs');
    const softConfig825 = (value: unknown) => {
      const cfg = assembleConfig({ plan: [['under', 'full', 'neck'], ['cover', 'full', 'topwear']], extend: [] });
      (cfg.assemble as Record<string, unknown>).keep_under_occluders = value;
      return cfg;
    };
    const values825: unknown[] = [[], ['under'], false, 'under', [1], ['under', 'under'], ['absent']];
    const doors825 = values825.map(value => ({ value, errors: [refusals(() => parseConfig(softConfig825(value))), refusals(() => parseEarlyConfig(softConfig825(value), 'assemble')), refusals(() => parseEarlyConfig(softConfig825(value), 'layers'))] }));
    say('AS825_CONFIG_TYPE_NAMES_AND_DUPLICATES_ARE_CHECKED_AT_THE_REAL_DOORS',
      doors825.every((q, i) => q.errors.every((e, d) => (i < 2 || (i === 6 && d === 2)) ? e === null : e !== null)),
      doors825.map(q => `${JSON.stringify(q.value)}:${q.errors.map(codes).join('/')}`).join('; '),
      'the early layers door checks shape and duplicates without assuming it has a plan; assemble/full resolve each named source part');
    // #832: the four alpha bands contain 40^2 - 32^2 = 576 pixels.
    // The eroded opaque core contains 28^2 = 784 refused seeds; the opaque
    // 2-pixel border is traversed for body connectivity but is never yielded.
    const rimResult832 = (opt: Parameters<typeof yieldRimFixture>[0] = {}, enabled = true) => assemble({ ...yieldRimFixture(opt), yieldRefused: enabled });
    const rimFront832 = (r: ReturnType<typeof assemble>) => r.images.find(p => p.record.name === 'front')!;
    const rimOff832 = rimResult832({}, false), rimOn832 = rimResult832();
    const rimReading832 = rimOn832.yieldReadings?.find(p => p.part === 'front');
    let rimRgbChanges832 = 0, rimAlphaChanges832 = 0, holes832 = 0, croppedRim832 = 0;
    const raw832 = yieldRimFixture().full.layers[1].pixels;
    const back832 = rimOn832.images.find(p => p.record.name === 'under')!;
    for (let y = 12; y < 52; y++) for (let x = 12; x < 52; x++) {
      if (Math.min(x - 12, 51 - x, y - 12, 51 - y) >= 4) continue;
      const got = rimPixel(rimFront832(rimOn832), x, y), q = (y * 64 + x) * 4;
      const box = rimFront832(rimOn832).record;
      if (x < box.x || y < box.y || x >= box.x + box.w || y >= box.y + box.h) croppedRim832++;
      else if (got.slice(0, 3).some((v, c) => v !== raw832.data[q + c])) rimRgbChanges832++;
      if (got[3] !== raw832.data[q + 3]) rimAlphaChanges832++;
      if (rimPixel(back832, x, y)[3] !== 255) holes832++;
    }
    say('AS832_REFUSED_BODY_RIM_RED_CONTROL_AND_ALPHA_ONLY_YIELD_WITHOUT_HOLES',
      rimCount(rimFront832(rimOff832)) === 576 && rimCount(rimFront832(rimOn832)) === 0 && rimReading832?.yieldedRim === 576 && rimReading832.yielded === 784 + 576 && rimRgbChanges832 === 0 && rimAlphaChanges832 === 576 && holes832 === 0,
      `rim off=${rimCount(rimFront832(rimOff832))}, on=${rimCount(rimFront832(rimOn832))}; ${JSON.stringify(rimReading832)}; RGB changes in emitted box=${rimRgbChanges832}, cropped-away rim=${croppedRim832}, alpha changes=${rimAlphaChanges832}, holes=${holes832}`,
      'hand-derived square bands; the off branch plants the defect, every cleared rim pixel retains an opaque back sample; alpha-zero rim outside the new crop has no emitted RGB sample');
    const controlCases832 = [
      { name: 'mismatch', opt: { mismatch: true }, expected: 576 },
      { name: 'nonopaque249', opt: { holderAlpha: 249 }, expected: 576 },
      { name: 'opaque250', opt: { holderAlpha: 250 }, expected: 0 },
      { name: 'topmostMismatch', opt: { blocker: true }, expected: 576 },
    ].map(q => ({ ...q, result: rimResult832(q.opt) }));
    say('AS832_MATCH_AND_OPACITY_ARE_CHECKED_ON_THE_EXPOSED_TOPMOST_HOLDER',
      controlCases832.every(q => rimCount(rimFront832(q.result)) === q.expected),
      controlCases832.map(q => `${q.name}=${rimCount(rimFront832(q.result))}/${q.expected}`).join('; '),
      'the mismatching opaque middle blocks the matching bottom; the existing 249/250 holder boundary and the 100-channel mismatch are independent negatives');
    const diagonal832 = rimResult832({ diagonal: true });
    let isolatedDiff832 = 0;
    for (let y = 54; y < 60; y++) for (let x = 24; x < 40; x++) if (JSON.stringify(rimPixel(rimFront832(rimOff832), x, y)) !== JSON.stringify(rimPixel(rimFront832(rimOn832), x, y))) isolatedDiff832++;
    say('AS832_EIGHT_CONNECTED_RIM_REACHES_A_DIAGONAL_BUT_LEAVES_THE_ISOLATED_ISLAND_AND_OPAQUE_BORDER',
      rimPixel(rimFront832(diagonal832), 11, 11)[3] === 0 && diagonal832.yieldReadings?.find(q => q.part === 'front')?.yieldedRim === 577 && isolatedDiff832 === 0 && rimPixel(rimFront832(rimOn832), 24, 56)[3] === 100 && rimPixel(rimFront832(rimOn832), 16, 24)[3] === 255 && rimPixel(rimFront832(rimOn832), 17, 24)[3] === 255,
      `diagonal alpha=${rimPixel(rimFront832(diagonal832), 11, 11)[3]}, isolated RGBA changes=${isolatedDiff832}, opaque band=${rimPixel(rimFront832(rimOn832), 16, 24)[3]}/${rimPixel(rimFront832(rimOn832), 17, 24)[3]}`,
      'a four-neighbour flood would miss (11,11); an all-fringe clear would destroy the separate 16x6 island; the two-pixel erosion band is connectivity support, not a new refusal');
    const partial832 = yieldRimFixture();
    partial832.keepUnderOccluders = ['under'];
    // Left rim has a mismatching holder, while the interior still seeds yield.
    for (let y = 20; y < 44; y++) for (let x = 12; x < 16; x++) partial832.full.layers[0].pixels.data[(y * 64 + x) * 4] = 0;
    const partialOn832 = assemble(partial832);
    say('AS832_RIM_MATCH_IS_PER_PIXEL_AFTER_THE_CORE_HAS_ALREADY_YIELDED',
      rimReading832?.yielded === 1360 && partialOn832.yieldReadings?.find(q => q.part === 'front')?.yieldedRim === 576 - 96 && rimPixel(rimFront832(partialOn832), 12, 24)[3] === 40 && rimPixel(rimFront832(partialOn832), 51, 24)[3] === 0,
      JSON.stringify(partialOn832.yieldReadings), 'a valid seed cannot authorize a mismatching rim pixel; the opposite rim remains eligible');
    const off819 = yieldRun819('off', false), on819 = yieldRun819('on', true);
    const image819 = (r: ReturnType<typeof assemble>, name: string) => r.images.find(p => p.record.name === name)!;
    const remaining819 = (r: ReturnType<typeof assemble>) => {
      const p = image819(r, 'front'); let n = 0;
      for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) if (p.image.data[((y - p.record.y) * p.record.w + x - p.record.x) * 4 + 3] > 0) n++;
      return n;
    };
    const yielded819 = (r: ReturnType<typeof assemble>) => r.drift.reduce((n, d) => n + (d.yieldedPx ?? 0), 0);
    say('AS819_OFF_IS_THE_PLANTED_VISIBLE_DEFECT_AND_ON_YIELDS_ONLY_ITS_REFUSED_CORE', remaining819(off819) === 44 * 44 && remaining819(on819) === 0 && yielded819(on819) === 44 * 44 && Buffer.compare(Buffer.from(encodePngBytes(image819(off819, 'under').image)), Buffer.from(encodePngBytes(image819(on819, 'under').image))) === 0,
      `off core drawn=${remaining819(off819)}, on=${remaining819(on819)}, yielded=${yielded819(on819)}; expected 1936 -> 0, back byte-identical`, 'the off run is the planted negative; the expected square core is computed independently of the yield implementation');
    const yieldEdges819 = [
      { label: 'mismatch', opt: { backDelta: 91 }, want: 0 }, { label: 'no-holder', opt: { back: false }, want: 0 },
      { label: 'back249', opt: { backAlpha: 249 }, want: 0 }, { label: 'back250', opt: { backAlpha: 250 }, want: 1936 },
      { label: 'back90', opt: { backDelta: 90 }, want: 1936 }, { label: 'front90', opt: { frontDelta: 90 }, want: 0 },
      { label: 'front91', opt: { frontDelta: 91 }, want: 1936 }, { label: 'front249', opt: { frontAlpha: 249 }, want: 0 },
    ].map(q => ({ ...q, got: yielded819(yieldRun819(q.label, true, q.opt)) }));
    say('AS819_MISMATCH_NO_HOLDER_AND_REAL_ALPHA_DRIFT_EDGES', yieldEdges819.every(q => q.got === q.want), yieldEdges819.map(q => `${q.label}=${q.got}/${q.want}`).join('; '), 'the real projection core, behind-holder reading and existing constants determine the threshold edges; no-holder and mismatch are independent negative controls');
    say('AS819_DRIFT_LINE_COUNTS_YIELDS_AND_NAMES_THE_OFF_REMEDY', on819.drift.some(d => driftLine(d).includes('yielded 1936 px')) && off819.drift.some(d => driftLine(d).includes('assemble.yield_refused')),
      `on: ${on819.drift.map(driftLine).join(' | ')}; off: ${off819.drift.map(driftLine).join(' | ')}`, 'the opt-in is discoverable from the observed refused body and says how many original front pixels it cleared');

    const td819 = join(dir, 'three-layer-yield819');
    writeAssembleFixture(td819, assembleConfig({ plan: [['under', 'full', 'neck'], ['middle', 'full', 'topwear'], ['front', 'head', 'face']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, [100, 100, 100], []), {
      full: [{ name: 'neck', depth: .6, rects: [{ x0: 0, y0: 0, x1: 64, y1: 64, colour: [100, 100, 100] }] }, { name: 'topwear', depth: .4, rects: [{ x0: 8, y0: 8, x1: 56, y1: 56, colour: [200, 100, 100] }] }],
      head: [{ name: 'face', depth: .3, rects: [{ x0: 16, y0: 16, x1: 48, y1: 48, colour: [200, 100, 100] }] }],
    });
    const threeInput819 = { ...fixtureInput(td819), seamRule: 'near-white' as const, turnMovingPair: () => true };
    const threeOff819 = assemble({ ...threeInput819, yieldRefused: false }), threeOn819 = assemble({ ...threeInput819, yieldRefused: true });
    const my819 = threeOn819.drift.find(d => d.part === 'middle')?.yieldedPx ?? 0, fy819 = threeOn819.drift.find(d => d.part === 'front')?.yieldedPx ?? 0;
    say('AS819_THREE_LAYERS_YIELD_ORIGINAL_REFUSALS_IN_BOTH_RUNS_WITHOUT_A_FIXED_GLOBAL_HOLDER_GUARD', my819 === 44 * 44 && fy819 === 28 * 28 && threeOn819.recomposite.data[(20 * 64 + 20) * 4] === 100 && threeOff819.recomposite.data[(20 * 64 + 20) * 4] === 200,
      `middle yielded=${my819}/1936, front=${fy819}/784; inner red off=${threeOff819.recomposite.data[(20 * 64 + 20) * 4]}, on=${threeOn819.recomposite.data[(20 * 64 + 20) * 4]}`, 'front is relative to its matching behind holder, not a fixed global holder: the full-run middle and head-run front each have original refused cores; back-to-front reads the unchanged matching base after the middle yields');
    try {
      const closed819 = yieldRun819('closed-refusal', true, { frontDelta: 0, speck: true }), cp819 = image819(closed819, 'front');
      say('AS819_ORIGINAL_REFUSAL_FILLED_BY_PROJECTION_CLOSING_STILL_YIELDS_AND_COUNTS_ONLY_WRITTEN_PROJECTED_PIXELS', yielded819(closed819) === 1 && cp819.record.source_px_taken === 44 * 44 - 1 && cp819.image.data[((32 - cp819.record.y) * cp819.record.w + 32 - cp819.record.x) * 4 + 3] === 0,
        `yielded=${yielded819(closed819)}/1, written projected=${cp819.record.source_px_taken}/1935`, 'one refused speck is filled by the projection closing; eligibility follows the original refusal mask, while the output projected count omits the pixel whose alpha was cleared');
    } catch (error) {
      say('AS819_ORIGINAL_REFUSAL_FILLED_BY_PROJECTION_CLOSING_STILL_YIELDS_AND_COUNTS_ONLY_WRITTEN_PROJECTED_PIXELS', false, String(error), 'the opt-in must account for a yielded pixel also taken by projection closing');
    }

    runScopedYieldCases(dir, say, dependencies);

    const configYield819 = (value: unknown, door: 'full' | 'assemble' | 'layers') => {
      const c = minimalConfig();
      c.seethrough = { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [0, 0, 32, 32] };
      (c.assemble as Record<string, unknown>).yield_refused = value;
      return refusals(() => door === 'full' ? parseConfig(c) : door === 'assemble' ? parseEarlyConfig(c, 'assemble') : parseEarlyConfig(c, 'layers'));
    };
    const configEdges819 = (['full', 'assemble', 'layers'] as const).flatMap(door => [true, false, 'true', 1, null].map(value => ({ door, value, error: configYield819(value, door) })));
    say('AS819_CONFIG_BOOLEAN_IS_READ_AT_EVERY_CONFIG_DOOR', configEdges819.every(q => typeof q.value === 'boolean' ? q.error === null : q.error?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === 'config.assemble.yield_refused')),
      configEdges819.map(q => `${q.door}:${JSON.stringify(q.value)}=${q.error === null ? 'loads' : codes(q.error)}`).join('; '), 'both declared boolean values load; each malformed declaration is a planted named refusal at full and early doors');

    // PR #821: the front and middle share a run. Its owner mask gives the inner refusal only to front.
    // A 32x32 front square eroded by5x5 has28x28=784 original refused pixels, independent of the lookup.
    const exposed819 = (label: string, alpha: number | null) => {
      const d = join(dir, 'exposed-holder819-' + label);
      const plan: Array<[string, 'full', string]> = [['under', 'full', 'neck'], ...(alpha === null ? [] : [['middle', 'full', 'bottomwear'] as [string, 'full', string]]), ['front', 'full', 'topwear']];
      writeAssembleFixture(d, assembleConfig({ plan, extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, [100, 100, 100], []), {
        full: [{ name: 'neck', depth: .8, rects: [{ x0: 0, y0: 0, x1: 64, y1: 64, colour: [100, 100, 100] }] },
          ...(alpha === null ? [] : [{ name: 'bottomwear', depth: .5, rects: [{ x0: 8, y0: 8, x1: 56, y1: 56, colour: [200, 100, 100] as [number, number, number] }] }]),
          { name: 'topwear', depth: .2, rects: [{ x0: 16, y0: 16, x1: 48, y1: 48, colour: [210, 100, 100] }] }], head: FRAMED_HEAD,
      });
      if (alpha !== null && alpha !== 255) {
        const path = join(d, 'full', 'parts', 'bottomwear.png'), im = readPng(path);
        // The loader requires nonempty parts: keep8x8 outside the front in the zero-alpha control.
        for (let k = 3; k < im.data.length; k += 4) im.data[k] = alpha === 0 && ((k - 3) / 4) % im.width < 8 && Math.floor((k - 3) / 4 / im.width) < 8 ? 255 : alpha;
        writeFileSync(path, encodePngBytes(im));
      }
      const r = assemble({ ...fixtureInput(d), seamRule: 'near-white', turnMovingPair: () => true, yieldRefused: true });
      const front = image819(r, 'front'); let retained = 0;
      for (let y = 18; y < 46; y++) for (let x = 18; x < 46; x++) if (front.image.data[((y - front.record.y) * front.record.w + x - front.record.x) * 4 + 3] > 0) retained++;
      return { alpha, retained, yielded: r.yieldReadings?.find(q => q.part === 'front')?.yielded ?? 0, centreRed: r.recomposite.data[(24 * 64 + 24) * 4] };
    };
    const exposedRows819 = [255, 250, 249, 0, null].map((alpha, i) => exposed819(String(i), alpha));
    say('AS819_EXPOSED_OPAQUE_SAME_RUN_MIDDLE_MUST_MATCH_BEFORE_FRONT_YIELDS',
      exposedRows819.every(q => q.alpha !== null && q.alpha >= 250 ? q.retained === 784 && q.yielded === 0 && q.centreRed === 210 : q.retained === 0 && q.yielded === 784),
      exposedRows819.map(q => `middleAlpha=${q.alpha}, front retained=${q.retained}, yielded=${q.yielded}, compositeRed=${q.centreRed}`).join('; '),
      'opaque mismatch must block the matching bottom; absent/zero-alpha middle and the real249/250 core edge are controls; the previous cross-run yielding-middle control remains unchanged');

    // Exercise build.ts's actual alternate assembly door; two identical input sets must agree at every emitted pixel.
    try {
      const altYield819 = (enabled: boolean) => {
        const d = join(dir, 'alternate-yield819-' + enabled), input = yieldFixture819('alternate-input-' + enabled);
        const cfg = assembleConfig({ plan: [['under', 'full', 'neck'], ['front', 'full', 'topwear']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 });
        cfg.turn = { pivot: .5, depths: { under: .6, front: .2 } };
        const ac = cfg.assemble as Record<string, unknown>; ac.yield_refused = enabled;
        ac.alternates = [{ name: 'mirror', source: join(dir, 'yield-alternate-input-' + enabled, 'painting.png'), full: join(dir, 'yield-alternate-input-' + enabled, 'full'), head: join(dir, 'yield-alternate-input-' + enabled, 'head') }];
        mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const o = join(d, 'out'), logs: string[] = [];
        const r = assembleStage({ source: join(dir, 'yield-alternate-input-' + enabled, 'painting.png'), full: join(dir, 'yield-alternate-input-' + enabled, 'full'), head: join(dir, 'yield-alternate-input-' + enabled, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: 'core' },
          { partsJson: join(o, 'parts.json'), partsDir: join(o, 'parts'), recomposite: join(o, 'recomposite.png'), errorMap: join(o, 'error.png') }, l => logs.push(l));
        const base = image819(r, 'front'), alternate = readPng(join(o, 'parts', 'mirror_front.png'));
        const cleared = (im: Raster): number => { let n = 0; for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) if (im.data[((y - base.record.y) * im.width + x - base.record.x) * 4 + 3] === 0) n++; return n; };
        return { base: cleared(base.image), alternate: cleared(alternate), baseYielded: yielded819(r), frontSame: Buffer.compare(Buffer.from(encodePngBytes(base.image)), Buffer.from(encodePngBytes(alternate))) === 0,
          back: readFileSync(join(o, 'parts', 'under.png')), altBack: readFileSync(join(o, 'parts', 'mirror_under.png')), inputs: input.plan.length };
      };
      const offAlt819 = altYield819(false), onAlt819 = altYield819(true);
      say('AS819_REAL_FULL_ALTERNATE_FORWARDS_YIELD_REFUSED_WITH_IDENTICAL_ART_AND_BACK_PIXELS',
        offAlt819.base === 0 && offAlt819.alternate === 0 && offAlt819.frontSame && onAlt819.base === 1936 && onAlt819.alternate === 1936 && onAlt819.baseYielded === 1936 && onAlt819.frontSame &&
        Buffer.compare(offAlt819.back, onAlt819.back) === 0 && Buffer.compare(onAlt819.back, onAlt819.altBack) === 0,
        `actual assembleStage/full alternate: OFF cleared base=${offAlt819.base}, alternate=${offAlt819.alternate}; ON cleared base=${onAlt819.base}, alternate=${onAlt819.alternate}, base yielded=${onAlt819.baseYielded}; identical front=${onAlt819.frontSame}, back=${Buffer.compare(onAlt819.back, onAlt819.altBack) === 0}`,
        'the OFF run is the planted visible defect; ON must clear the independently expected44x44 core through both actual build.ts branches without repainting the back');
    } catch (error) {
      say('AS819_REAL_FULL_ALTERNATE_FORWARDS_YIELD_REFUSED_WITH_IDENTICAL_ART_AND_BACK_PIXELS', false, String(error), 'fixture/reader failure is reported separately from an executed pixel mismatch');
    }

    // Issue #314: the per-part line's drift= carries its scale — refused_drift_px against the part's projection
    // candidates (projected_core_px), which it is a subset of. By hand: 13 of 77 is 16.883 %, one decimal 16.9; a part
    // with no candidate has nothing to refuse. From the CLI, AS62's topwear row prints its record's two counts so.
    const driftRec = driftRun.parts.parts.find((q) => q.name === 'topwear');
    const driftRow = driftCli.out.split('\n').find((l) => l.startsWith('  topwear ')) ?? '';
    const driftCol = driftRec === undefined ? '' : `drift=${String(driftRec.refused_drift_px).padStart(5)} (${((100 * driftRec.refused_drift_px) / driftRec.projected_core_px).toFixed(1)}% of core) merged=`;
    say(
      'AS233_THE_PART_LINE_PRINTS_DRIFT_WITH_ITS_SHARE_OF_THE_PART_S_PROJECTION_CANDIDATES',
      driftShare(13, 77) === '(16.9% of core)' &&
        driftShare(0, 0) === '(no core)' &&
        driftShare(0, 5) === '(0.0% of core)' &&
        driftRec !== undefined &&
        driftRec.projected_core_px > 0 &&
        driftRow.includes(driftCol),
      `13 of 77: ${driftShare(13, 77)}; 0 of 0: ${driftShare(0, 0)}; 0 of 5: ${driftShare(0, 5)}; AS62's topwear row: ${driftRow.trim()}`,
      "issue #314: an examinee read drift=21999 on one part, far above the others, and could not tell whether it mattered — the column gave a count with nothing to read it against; it is now read against the candidates it was taken from (no bar reads it: AUTHORING §5)",
    );

    // Issue #758: when two same-run layers both have opaque inpainted synthesis off the painting by > 90 over pixels
    // where the painting matches the other layer, swapping their order in assemble.plan moves which part driftLine
    // names without removing the drift line; only replacing the input layers removes it, and driftLine and AUTHORING
    // state the verdict and facts (no gate reads it, plan draw order moves it between parts, input layers remove it,
    // seam pass repaints the holder's pixels that pass its rule at rest).
    const [mutualBaseRect, zUpper] = DRIFT_FULL[0].rects;
    const zLower = { ...zUpper, y0: 28, y1: 42 };
    const mutualFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect, zUpper] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
    ];
    const cleanMutualFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect] },
    ];
    const swapDirA = join(dir, 'drift-swap-a');
    const swapDirB = join(dir, 'drift-swap-b');
    const swapDirClean = join(dir, 'drift-swap-clean');
    const planBottomFront: Array<[string, 'full' | 'head', string]> = [
      ['legwear', 'full', 'legwear'],
      ['bottomwear', 'full', 'bottomwear'],
    ];
    const planLegFront: Array<[string, 'full' | 'head', string]> = [
      ['bottomwear', 'full', 'bottomwear'],
      ['legwear', 'full', 'legwear'],
    ];
    writeAssembleFixture(swapDirA, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
    writeAssembleFixture(swapDirB, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
    writeAssembleFixture(swapDirClean, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: cleanMutualFull, head: FRAMED_HEAD });
    const swapRunA = assemble({ ...fixtureInput(swapDirA), seamRule: 'near-white' });
    const swapRunB = assemble({ ...fixtureInput(swapDirB), seamRule: 'near-white' });
    const swapRunClean = assemble({ ...fixtureInput(swapDirClean), seamRule: 'near-white' });
    const swapLineA = swapRunA.drift.length === 1 ? driftLine(swapRunA.drift[0]) : '';
    const swapLineB = swapRunB.drift.length === 1 ? driftLine(swapRunB.drift[0]) : '';
    const swapBottomSeam = swapRunA.parts.parts.find((q) => q.name === 'bottomwear')?.seam_override_px ?? -1;
    const swapLegSeam = swapRunB.parts.parts.find((q) => q.name === 'legwear')?.seam_override_px ?? -1;
    const authoringAssembleRow =
      readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8')
        .split('\n')
        .find((l) => l.startsWith('| `assemble` | one line per part')) ?? '';
    const oldUniversalLine = `${behindWant}; informational: no gate reads this. The plan's draw order only moves it between parts; removing it needs different input layers. At rest, the seam pass repaints the holder's pixels that pass its rule from the painting`;
    say(
      'AS258_SWAPPING_PLAN_ORDER_MOVES_DRIFT_BETWEEN_OVERLAPPING_PARTS_WITHOUT_REMOVING_IT_AND_DRIFT_LINE_STATES_ITS_VERDICT',
      swapRunA.drift.length === 1 &&
        swapRunA.drift[0].part === 'bottomwear' &&
        swapRunA.drift[0].refusedPx === db.px &&
        swapRunA.drift[0].bodies[0]?.y === 28 &&
        swapRunA.drift[0].behind?.[0]?.part === 'legwear' &&
        swapBottomSeam === db.px &&
        swapRunB.drift.length === 1 &&
        swapRunB.drift[0].part === 'legwear' &&
        swapRunB.drift[0].refusedPx === db.px &&
        swapRunB.drift[0].bodies[0]?.y === 12 &&
        swapRunB.drift[0].behind?.[0]?.part === 'bottomwear' &&
        swapLegSeam === db.px &&
        swapRunClean.drift.length === 0 &&
        driftVerdictFacts(swapLineA) &&
        driftVerdictFacts(swapLineB) &&
        driftVerdictFacts(authoringAssembleRow) &&
        !driftVerdictFacts(behindWant) &&
        !driftVerdictFacts(oldUniversalLine) &&
        !driftVerdictFacts('informational: inputs only, no gate reads this'),
      `bottomwear in front -> drift part=${swapRunA.drift[0]?.part ?? 'none'} (${swapRunA.drift[0]?.refusedPx ?? 0} px at y=${swapRunA.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunA.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapBottomSeam}); legwear in front -> drift part=${swapRunB.drift[0]?.part ?? 'none'} (${swapRunB.drift[0]?.refusedPx ?? 0} px at y=${swapRunB.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunB.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapLegSeam}); clean input layers -> ${swapRunClean.drift.length} drift line(s); AUTHORING row facts=${driftVerdictFacts(authoringAssembleRow)}; planted pre-#758=${driftVerdictFacts(behindWant)}, planted old-universal=${driftVerdictFacts(oldUniversalLine)}, planted inputs-only=${driftVerdictFacts('informational: inputs only, no gate reads this')}`,
      'issue #758: reordering assemble.plan over mutually overlapping layers moves which part owns and refuses the shared core without removing the drift line, while clean input layers remove it and the seam pass repaints the holder at rest; driftLine and AUTHORING §5 state those facts and refuse the universal "only moves" claim',
    );

    // Issue #758 (PR #761 review): when two opaque layers in one run overlap and only the front one differs from the
    // painting, swapping their plan order gives ownership to the matching layer and clears the drift count to 0.
    const frontOnlyFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
    ];
    const clearDirBefore = join(dir, 'drift-clear-before');
    const clearDirAfter = join(dir, 'drift-clear-after');
    writeAssembleFixture(clearDirBefore, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
    writeAssembleFixture(clearDirAfter, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
    const clearRunBefore = assemble({ ...fixtureInput(clearDirBefore), seamRule: 'near-white' });
    const clearRunAfter = assemble({ ...fixtureInput(clearDirAfter), seamRule: 'near-white' });
    const clearLineBefore = clearRunBefore.drift.length === 1 ? driftLine(clearRunBefore.drift[0]) : '';
    say(
      'AS259_SWAPPING_PLAN_ORDER_CLEARS_DRIFT_WHEN_ONLY_THE_FRONT_PART_DIFFERS_FROM_THE_PAINTING',
      clearRunBefore.drift.length === 1 &&
        clearRunBefore.drift[0].part === 'bottomwear' &&
        clearRunBefore.drift[0].refusedPx === db.px &&
        clearRunBefore.drift[0].behind?.[0]?.part === 'legwear' &&
        driftVerdictFacts(clearLineBefore) &&
        clearRunAfter.drift.length === 0 &&
        (clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1) === 0,
      `bottomwear (mismatching) in front -> ${clearRunBefore.drift.length} drift entry on "${clearRunBefore.drift[0]?.part ?? 'none'}" (${clearRunBefore.drift[0]?.refusedPx ?? 0} px, behind="${clearRunBefore.drift[0]?.behind?.[0]?.part ?? 'none'}"); swapped so legwear (matching) is in front -> ${clearRunAfter.drift.length} drift entries (legwear refused_drift_px=${clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1})`,
      'issue #758 (PR #761): when only the front layer in the same run differs from the painting, swapping the plan ranks gives pixelOwners to the matching layer and clears the drift to 0',
    );

    runLimbCases(say, dependencies);

    // Issue #242: a scene painting. The flat fixture is one already — the painting is C everywhere and the full run
    // holds only the figure — so it is the scene fixture as it stands. Its figure, by hand: the union of the full
    // run's layers after ghost clean-up (the neck speck and the footwear speck are ghosts, removed in the run), all
    // disjoint — headwear [4, 20) x [2, 14) 192, back hair [38, 44) x [22, 44) 132, bottomwear [48, 62) x [30, 54)
    // 336, topwear [10, 30) x [20, 50) 600, footwear [10, 30) x [54, 60) 120 — 1,380 of 4,096 rig px. Inside it
    // every planned layer is covered by its part (exact C, |d| 0), and the headwear, which no plan entry takes,
    // is covered only where the head run's face [16, 28) x [8, 20) lies over it, [16, 20) x [8, 14) = 24 px: 168
    // uncovered error px, each white page over C (mean channel 565 / 3). So mean |d| = 168 x 565 / 3 / 1,380 =
    // 22.928 -> 22.93; within = 1,212 / 1,380 = 87.8 %; error = uncovered = 168; one hole, its box 4,2 16x12,
    // bordered by the face pixels with a hole pixel 8-adjacent: column 16 at rows 8..14 (the hole holds column 15,
    // rows 2..13) — 7 — and row 8 at columns 17..20 (the hole holds row 7, columns 4..19) — 4: 11 px.
    const sceneIn = fixtureInput(dir);
    const plain = assemble({ ...sceneIn, seamRule: 'near-white' });
    const sceneRun = assemble({ ...sceneIn, seamRule: 'near-white', scene: true });
    const phrase = "inside the figure (config.scene: the union of the full run's layers at alpha above 8, 1380 of 4096 rig px)";
    const sp = sceneRun.parts.scene === undefined ? null : scenePhrase(sceneRun.parts.scene, 64 * 64);
    const sceneHoles = holesLine(sceneRun.parts);
    const plainHoles = holesLine(plain.parts);
    let figureWhite = 0;
    for (let q = 0; q < 64 * 64; q++) if (sceneRun.figure !== null && sceneRun.figure.data[q * 4] === 255) figureWhite++;
    say(
      'AS103_A_SCENE_READS_THE_RECOMPOSITE_HOLES_AND_THE_REPORTED_LINE_INSIDE_THE_FIGURE_AND_SAYS_SO_FIRST',
      serializeParts(plain.parts) === serializeParts(EXPECTED_PARTS) &&
        plain.figure === null &&
        plain.figureMask === undefined &&
        !('declared_scene' in plainHoles) &&
        figuresLine(plain.figures) === 'recomposite vs source: mean |d|=120.05, within 8: 36.3%, error px > 40: 2611, uncovered error px: 2611' &&
        sp === phrase &&
        JSON.stringify(sceneRun.parts.scene) === '{"figure_alpha_above":8,"figure_px":1380,"figure_mask":"figure_rig.png"}' &&
        figureWhite === 1380 &&
        sceneRun.figureMask !== undefined &&
        figureMaskLines(sceneRun.figureMask, sp).join(' | ') ===
          `${phrase}: figure mask (figure_rig.png): core (alpha >= 250) 1380 px; soft rim (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core): union 0 px, far (max channel > 40 from the painting in the rig) 0 px; outside all parts (no part at alpha > 8): 168 px in 1 component(s) (8-connected, largest 168 px at 4,2 16x12) (0 px also in rim, rim or outside 168 px); measurement, no declared limit` &&
        figuresLine(sceneRun.figures, sp) === `${phrase}: recomposite vs source: mean |d|=22.93, within 8: 87.8%, error px > 40: 168, uncovered error px: 168` &&
        holeLines(sceneRun.figures, sp).join(' | ') === `${phrase}: uncovered holes (8-connected): 1 |   uncovered hole 1: 168 px at 4,2 16x12 (between "face" 11 px)` &&
        JSON.stringify(sceneHoles) === JSON.stringify({ status: 'REPORTED', declared_scene: phrase, error_px: 168, uncovered_error_px: 168, hole_count: 1, largest: { px: 168, box: '4,2 16x12', borders: ['face 11 px'] } }),
      `without the declaration: ${figuresLine(plain.figures)}; ${holeLines(plain.figures).join(' | ')}; RECOMPOSITE_HOLES ${JSON.stringify(plainHoles)}; with it: ${figuresLine(sceneRun.figures, sp)}; ${holeLines(sceneRun.figures, sp).join(' | ')}; RECOMPOSITE_HOLES ${JSON.stringify(sceneHoles)}; parts.json scene ${JSON.stringify(sceneRun.parts.scene ?? null)}; figure image ${figureWhite} white px`,
      "issue #242: on a scene painting every background pixel is error the parts fail to cover — 449,673 uncovered px on the consumer's — and the one figure that says a piece is missing is buried; read inside the figure, the fixture's 2,611 become the 168 of the one full-run layer the plan never took, and every line says first where it was read",
    );

    // ... and a real piece dropped on that fixture: the plan without shoes. Inside the figure the footwear layer's
    // 120 px [10, 30) x [54, 60) are uncovered, rows 50..53 and every column round it free, so a second hole, 120 px
    // at 10,54 20x6 bordered by no part, after the headwear's 168: 288 in all.
    const droppedRun = assemble({ ...sceneIn, plan: sceneIn.plan.filter((e) => e[0] !== 'shoes'), seamRule: 'near-white', scene: true });
    const droppedLines = holeLines(droppedRun.figures, droppedRun.parts.scene === undefined ? null : scenePhrase(droppedRun.parts.scene, 64 * 64));
    say(
      'AS104_ON_A_SCENE_A_DROPPED_PIECE_OF_THE_FIGURE_IS_STILL_NAMED_IN_THE_HOLE_LIST',
      droppedRun.figures.uncoveredErrorPx === 288 &&
        droppedLines.join(' | ') === `${phrase}: uncovered holes (8-connected): 2 |   uncovered hole 1: 168 px at 4,2 16x12 (between "face" 11 px) |   uncovered hole 2: 120 px at 10,54 20x6 (borders no part)`,
      `${droppedRun.figures.uncoveredErrorPx} uncovered error px; ${droppedLines.join(' | ')}`,
      'issue #242: reading inside the figure must not hide what the figure is missing — the shoes the plan dropped are inside the full run, so they stay a hole, with their box',
    );

    // ... and the stage: plain `assemble` with config.scene writes the figure beside the recomposite (white = figure,
    // 1,380 px), the parts.json scene block, and prints the declaration first; without it, no figure file.
    const sceneDir = join(dir, 'scene');
    writeAssembleFixture(sceneDir, { ...assembleConfig(), scene: {} });
    const sceneCli = runCli(['assemble', '--source', join(sceneDir, 'painting.png'), '--full', join(sceneDir, 'full'), '--head', join(sceneDir, 'head'), '--config', join(sceneDir, 'config.json'), '--out', join(sceneDir, 'out')]);
    const figureFile = join(sceneDir, 'out', 'render', FIGURE_MASK_FILE);
    const figurePng = existsSync(figureFile) ? readPng(figureFile) : null;
    let filePx = 0;
    if (figurePng !== null) for (let q = 0; q < figurePng.width * figurePng.height; q++) if (figurePng.data[q * 4] === 255 && figurePng.data[q * 4 + 3] === 255) filePx++;
    const sceneParts = existsSync(join(sceneDir, 'out', 'rig', 'parts.json')) ? readParts(join(sceneDir, 'out', 'rig', 'parts.json')) : null;
    const plainOut = join(dir, 'scene-plain');
    const plainCli = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json'), '--out', plainOut]);
    say(
      'AS105_THE_SCENE_STAGE_WRITES_THE_FIGURE_BESIDE_THE_RECOMPOSITE_AND_NOTHING_WITHOUT_THE_DECLARATION',
      sceneCli.status === 0 &&
        figurePng !== null &&
        figurePng.width === 64 &&
        filePx === 1380 &&
        sceneParts?.scene?.figure_px === 1380 &&
        sceneCli.out.includes(`${phrase}: recomposite vs source:`) &&
        sceneCli.out.includes(`${phrase}: figure mask (figure_rig.png): core (alpha >= 250) 1380 px;`) &&
        plainCli.status === 0 &&
        !existsSync(join(plainOut, 'render', FIGURE_MASK_FILE)) &&
        !plainCli.out.includes('inside the figure') &&
        !plainCli.out.includes('figure mask (') &&
        !plainCli.out.includes('figure rim ') &&
        readParts(join(plainOut, 'rig', 'parts.json')).scene === undefined,
      `with scene: exit ${sceneCli.status}, ${figurePng === null ? 'no figure file' : `${FIGURE_MASK_FILE} ${figurePng.width}x${figurePng.height}, ${filePx} white px`}, parts.json scene ${JSON.stringify(sceneParts?.scene ?? null)}; without: exit ${plainCli.status}, figure file ${existsSync(join(plainOut, 'render', FIGURE_MASK_FILE)) ? 'WRITTEN' : 'absent'}`,
      "issue #242: the figure the declaration reads against is inspectable, and the consumer repaints the scene with it as its mask; a painting that is not a scene writes what it wrote",
    );

    // Issue #1297: synthetic figure-mask soft-rim and outside-all-parts fixture, every figure computed by hand:
    // - Painting: 128x128 flat C = [100, 60, 40]; full run 64x64 at rig_scale 0.5 maps 1:1 to the 64x64 rig.
    // - full:bottomwear (taken directly by plan part "bottomwear"): box [47, 63) x [29, 55) = 16 x 26 = 416 px.
    //   Inner core [48, 62) x [30, 54) = 14 x 24 = 336 px at alpha 255, colour Z = [250, 250, 250], less an enclosed
    //   2x2 pocket [50, 52) x [32, 34) = 4 px at alpha 64, colour Z -> 332 core px (alpha >= 250), and fillHoles(core)
    //   fills the 4 enclosed pocket pixels so they are not in the 4-connected exterior.
    //   Outer 1-px soft rim [47, 63) x [29, 55) \ [48, 62) x [30, 54) = 416 - 336 = 80 px at alpha 64 (in 9..127):
    //   top and bottom rows (y = 29 and y = 54, x in [47, 63)) = 2 x 16 = 32 px in colour C (max channel diff 0 <= 40);
    //   left and right columns (x = 47 and x = 62, y in [30, 54)) = 2 x 24 = 48 px in colour Z (max channel diff
    //   |250 - 40| = 210 > 40 from C). So bottomwear (part "bottomwear") has rim 80 px, far 48 px, of 416 layer mask px,
    //   and the emitted "bottomwear" part carries all 416 px at alpha >= 64 > 8 (0 px outside all parts).
    // - full:headwear (in no plan row, so no full-run plan part): box [4, 14) x [2, 12) = 10 x 10 = 100 px, disjoint
    //   from head:face [16, 28) x [8, 20) and every other part. Inner core [5, 13) x [3, 11) = 8 x 8 = 64 px at alpha
    //   255, colour Z; outer 1-px soft rim [4, 14) x [2, 12) \ [5, 13) x [3, 11) = 100 - 64 = 36 px at alpha 64, colour
    //   Z (max channel diff 210 > 40). So headwear (no full-run plan part) has rim 36 px, far 36 px, of 100 layer mask
    //   px, and all 100 px lie outside every emitted part (1 component, 100 px at 4,2 10x10), 36 of them also in the rim.
    // - Other full-run layers (back hair 132 px, topwear 600 px, footwear 120 px after its 4-px ghost): all alpha 255
    //   (rim 0, far 0), all covered by their emitted parts.
    // - Totals by hand: figurePx = 100 + 132 + 416 + 600 + 120 = 1,368; corePx = 64 + 132 + 332 + 600 + 120 = 1,248;
    //   union rimPx = 80 + 36 = 116; union farPx = 48 + 36 = 84; outsideParts = 100 px in 1 component at 4,2 10x10;
    //   alsoInRimPx = 36; rimOrOutsidePx = 116 + 100 - 36 = 180 (overlap counted once).
    const rimBottomwear = (baseLayer: Layer): Layer => {
      const bw = newRaster(16, 26);
      for (let y = 0; y < 26; y++) {
        for (let x = 0; x < 16; x++) {
          const gx = 47 + x;
          const gy = 29 + y;
          const inCoreBox = gx >= 48 && gx < 62 && gy >= 30 && gy < 54;
          const inPocket = gx >= 50 && gx < 52 && gy >= 32 && gy < 34;
          const rgb = !inCoreBox && (gy === 29 || gy === 54) ? C : Z;
          const alpha = inCoreBox && !inPocket ? 255 : 64;
          bw.data.set([...rgb, alpha], (y * 16 + x) * 4);
        }
      }
      return { ...baseLayer, left: 47, top: 29, right: 63, bottom: 55, opaquePx: 416, pixels: bw };
    };
    const rimHeadwear = (baseLayer: Layer): Layer => {
      const hw = newRaster(10, 10);
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const inCore = x >= 1 && x < 9 && y >= 1 && y < 9;
          hw.data.set([...Z, inCore ? 255 : 64], (y * 10 + x) * 4);
        }
      }
      return { ...baseLayer, left: 4, top: 2, right: 14, bottom: 12, opaquePx: 100, pixels: hw };
    };
    const rimFull: LayerSet = {
      ...sceneIn.full,
      layers: sceneIn.full.layers.map((l) => (l.name === 'bottomwear' ? rimBottomwear(l) : l.name === 'headwear' ? rimHeadwear(l) : l)),
    };
    const rimRun = assemble({ ...sceneIn, full: rimFull, seamRule: 'near-white', scene: true });
    const rimPhrase = "inside the figure (config.scene: the union of the full run's layers at alpha above 8, 1368 of 4096 rig px)";
    const rimSp = rimRun.parts.scene === undefined ? null : scenePhrase(rimRun.parts.scene, 64 * 64);
    const rimLines = rimRun.figureMask === undefined ? [] : figureMaskLines(rimRun.figureMask, rimSp);
    const expectedRimLines = [
      `${rimPhrase}: figure mask (figure_rig.png): core (alpha >= 250) 1248 px; soft rim (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core): union 116 px, far (max channel > 40 from the painting in the rig) 84 px; outside all parts (no part at alpha > 8): 100 px in 1 component(s) (8-connected, largest 100 px at 4,2 10x10) (36 px also in rim, rim or outside 180 px); measurement, no declared limit`,
      '  figure rim full:bottomwear (part "bottomwear"): rim 80 px, far 48 px (of 416 layer mask px)',
      '  figure rim full:headwear (no full-run plan part): rim 36 px, far 36 px (of 100 layer mask px)',
    ];
    say(
      'AS106_FIGURE_MASK_REPORT_NAMES_EXTERIOR_SOFT_RIM_FAR_RIM_AND_OUTSIDE_ALL_PARTS_COMPONENTS',
      rimLines.join('\n') === expectedRimLines.join('\n'),
      rimLines.join(' | '),
      'issue #1297: when assemble writes figure_rig.png it reports the union core, the 4-connected exterior alpha 9..127 soft rim and its > ERROR_LIMIT subset per layer (with its direct full-run plan part) and in the union, and the mask pixels outside every emitted part at alpha > 8 with overlap counted once',
    );
    const plantedPocketIncluded = rimRun.figureMask === undefined ? [] : figureMaskLines({ ...rimRun.figureMask, rimPx: 120, farPx: 88 }, rimSp);
    const plantedDoubleOverlap = rimRun.figureMask === undefined ? [] : figureMaskLines({ ...rimRun.figureMask, rimOrOutsidePx: 116 + 100 }, rimSp);
    const guideSceneRow = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8').split('\n').find((l) => l.startsWith('| `scene` |')) ?? '';
    say(
      'AS107_PLANTED_ENCLOSED_POCKET_OR_DOUBLE_COUNTED_OVERLAP_FAILS_THE_FIGURE_MASK_BAR_AND_AUTHORING_NAMES_THE_REMEDIES',
      plantedPocketIncluded.join('\n') !== expectedRimLines.join('\n') &&
        plantedDoubleOverlap.join('\n') !== expectedRimLines.join('\n') &&
        guideSceneRow.includes('figure mask (figure_rig.png):') &&
        guideSceneRow.includes('setup_painting.figure_mask') &&
        guideSceneRow.includes('only inside the `alpha >= 250` core'),
      `planted enclosed-pocket rim 120 != 116; planted double-counted overlap 216 != 180; AUTHORING scene row names figure mask line, setup_painting.figure_mask and alpha >= 250 core`,
      'issue #1297: enclosed non-core pockets inside the 4-connected core are not exterior rim, rim/outside overlap is counted once, and AUTHORING states what the line means and the two remedies',
    );

    const pp = runCli(['assemble', '--propose-plan', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
    let printed: unknown = null;
    try {
      printed = JSON.parse(pp.out);
    } catch {
      printed = null;
    }
    const noOut = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
    const badProjectOut = join(dir, 'bad-project');
    const badProject = runCli([...args(badProjectOut), '--project', 'thin']);
    const badProjectLine = badProject.out.split('\n').find((l) => l.includes('--project')) ?? '';
    say(
      'AS09_PROPOSE_PLAN_PRINTS_THE_PROPOSAL_AND_A_MISSING_FLAG_IS_A_USAGE_ERROR',
      pp.status === 0 &&
        JSON.stringify(printed) === JSON.stringify(EXPECTED_PROPOSAL) &&
        noOut.status === 2 &&
        noOut.out.includes('--out') &&
        badProject.status === 2 &&
        badProjectLine.includes('--project thin; one of core, visible is required') &&
        !existsSync(badProjectOut),
      `--propose-plan -> exit ${pp.status}, ${printed === null ? 'not JSON' : 'JSON equal to the derived proposal'}; no --out -> exit ${noOut.status}; --project thin -> exit ${badProject.status}, "${badProjectLine.trim()}", ${existsSync(badProjectOut) ? 'wrote an out directory' : 'nothing written'}`,
      'the proposal is read by an agent and pasted into the config, so it is printed as the JSON it is and nothing else',
    );

    // AUTHORING §4's table against the loaders' one statement of what they require.
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const tableFaults = doorTableFaults(guide);
    const assembleRow = guide.split('\n').find((l) => l.startsWith('| `assemble` |')) ?? '';
    const plantedFaults = doorTableFaults(guide.replace(assembleRow, assembleRow.replace(', `assemble.plan`', '')));
    say(
      'AS15_AUTHORING_S_TABLE_OF_WHAT_EACH_STEP_REQUIRES_IS_THE_LOADERS',
      tableFaults.length === 0 && plantedFaults.length === 1 && plantedFaults[0].includes('assemble'),
      `${Object.keys(CONFIG_REQUIRES).length} loader row(s) equal CONFIG_REQUIRES: ${tableFaults.length === 0 ? 'yes' : tableFaults.join('; ')}; the assemble row without assemble.plan -> ${plantedFaults.join('; ') || 'not caught'}`,
      'issue #20: the step list said what the config held at each step in prose, twice, and plain assemble required four sections no step before it writes; the loaders now take their required keys from one constant and the guide is held to it',
    );

    // The README's order on the flat fixture, as far as the fixture can go:
    // a fresh config, --propose-plan pasted, then plain assemble. Past this the
    // fixture's 14x24 skirt makes a proposal rig refuses (RIG_CHAIN_POINTS),
    // so the whole loop is run on the fetched examples (RL01).
    const fresh = join(dir, 'fresh');
    const early: Record<string, unknown> = { key: 'fresh', seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: RIG_SCALE } };
    writeAssembleFixture(fresh, early);
    const freshArgs = (config: string, out: string | null): string[] => [
      'assemble', ...(out === null ? ['--propose-plan'] : []), '--source', join(fresh, 'painting.png'), '--full', join(fresh, 'full'), '--head', join(fresh, 'head'), '--config', join(fresh, config), ...(out === null ? [] : ['--out', join(fresh, out)]),
    ];
    const noPlan = runCli(freshArgs('config.json', 'noplan'));
    const noPlanLine = noPlan.out.split('\n').find((l) => l.includes('FAIL  CONFIG_FIELD_PRESENT: config.assemble.plan')) ?? '';
    const proposed = runCli(freshArgs('config.json', null));
    const proposal = proposed.status === 0 ? (JSON.parse(proposed.out) as { plan: unknown; extend_below_crop: unknown }) : null;
    const planned = { ...early, assemble: { rig_scale: RIG_SCALE, plan: proposal?.plan, extend_below_crop: proposal?.extend_below_crop } };
    writeFileSync(join(fresh, 'planned.json'), JSON.stringify(planned));
    const assembled = runCli(freshArgs('planned.json', 'work'));
    const wrote = filesUnder(join(fresh, 'work'));
    const buildEarly = runCli(buildArgs(fresh, join(fresh, 'built'), 'planned.json'));
    const buildLine = buildEarly.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  CONFIG_FIELD_PRESENT: config.bones')) ?? '';
    say(
      'AS16_A_FRESH_CONFIG_WITH_ITS_PLAN_PASTED_ASSEMBLES_AND_BUILD_STILL_ASKS_THE_FULL_LOADER',
      noPlan.status === 1 &&
        noPlanLine.includes('assemble --propose-plan') &&
        !existsSync(join(fresh, 'noplan')) &&
        proposal !== null &&
        assembled.status === 0 &&
        wrote.includes(join('rig', 'parts.json')) &&
        wrote.filter((f) => f.startsWith(join('rig', 'parts'))).length === (proposal.plan as unknown[]).length + 1 &&
        buildEarly.status === 1 &&
        buildLine !== '' &&
        buildEarly.out.includes('build: stopped at assemble; no later stage ran') &&
        entries(join(fresh, 'built')).length === 0,
      `key + seethrough + rig_scale, no plan -> exit ${noPlan.status}, "${noPlanLine.trim()}"; --propose-plan pasted -> assemble exit ${assembled.status}, wrote ${wrote.length} file(s); ` +
        `the same config to build -> exit ${buildEarly.status}, "${buildLine.trim()}", --out holds [${entries(join(fresh, 'built')).join(', ')}]`,
      'issue #20: assemble reads the plan and the See-through block and nothing of the rig, so it reads through the early door; build runs rig next, so it still asks the full loader before its assemble writes anything',
    );

    // assemble.patches over the planted hem hole (issue #28; fixtures/assemble_fixture.ts, *The hem fixture*).
    const hemDir = temp('assemble-hem');
    try {
      writeAssembleFixture(hemDir, assembleConfig({ plan: HEM_PLAN, extend: [] }), hemPainting(), { full: HEM_FULL, head: FRAMED_HEAD });
      const hemIn = fixtureInput(hemDir);
      const before = assemble({ ...hemIn, seamRule: 'near-white' });
      const boxed = assemble({ ...hemIn, patches: [{ name: 'hem', box: HEM_BOX, alpha: 'box', draw: 'back' }], seamRule: 'near-white' });
      const rec = boxed.parts.parts[0];
      const [bx0, by0, bx1, by1] = HEM_BOX;
      const want = { name: 'hem', from: 'painting:hem', x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0, opaque_px: HEM_BOX_PX, visible_px: HEM_BOX_PX, occluded_px: 0, projected_core_px: HEM_BOX_PX, source_px_taken: HEM_BOX_PX, visible_not_projected_px: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, provenance: { unchanged_layer_px: 0, hand_px: HEM_BOX_PX, automatic_px: 0, edits: [{ edit: 'patches[0]', px: HEM_BOX_PX }], automatic: [] } };
      // The part records only: the recomposite block (issue #25) measures the stack, which the patch changes by design.
      const others = JSON.stringify(boxed.parts.parts.slice(1)) === JSON.stringify(before.parts.parts) && JSON.stringify(boxed.parts.ghost_px) === JSON.stringify(before.parts.ghost_px);
      const dropU = before.figures.uncoveredErrorPx - boxed.figures.uncoveredErrorPx;
      const dropE = before.figures.errorPx - boxed.figures.errorPx;
      say(
        'AS17_A_BOX_PATCH_OVER_THE_HEM_HOLE_IS_A_PAINTING_PART_AND_THE_UNCOVERED_ERROR_PX_DROP_BY_ITS_COUNT',
        JSON.stringify(rec) === JSON.stringify(want) && others && dropU === HEM_BOX_PX && dropE === HEM_BOX_PX && before.figures.uncoveredErrorPx >= HEM_BOX_PX,
        `record ${JSON.stringify(rec)}; every other record unchanged: ${others}; holes ${before.parts.recomposite?.hole_count} (largest ${before.parts.recomposite?.holes[0]?.px} px) -> ${boxed.parts.recomposite?.hole_count} (largest ${boxed.parts.recomposite?.holes[0]?.px} px); uncovered error px ${before.figures.uncoveredErrorPx} -> ${boxed.figures.uncoveredErrorPx} (drop ${dropU}), error px ${before.figures.errorPx} -> ${boxed.figures.errorPx} (drop ${dropE}); the hand-derived count is ${HEM_BOX_PX}`,
        'the hole is where no layer holds the figure; a patch cut from the painting over its exactly-C pixels covers each of them with the painting itself, so each stops being an error pixel, and nothing else about the assembly moves',
      );

      const band = assemble({ ...hemIn, patches: [{ name: 'hem', box: HEM_BAND, alpha: 'silhouette', draw: 'back' }], seamRule: 'near-white' });
      const srcr = sourceInRig(hemIn.source, 64, 64);
      const sil = figureSilhouette(srcr);
      const b = band.images[0];
      let mismatch = 0;
      let expectDrop = 0;
      const [ax0, ay0, ax1, ay1] = HEM_BAND;
      for (let y = ay0; y < ay1; y++) {
        for (let x = ax0; x < ax1; x++) {
          const p = y * 64 + x;
          const inside = x >= b.record.x && x < b.record.x + b.record.w && y >= b.record.y && y < b.record.y + b.record.h;
          const a = inside ? b.image.data[((y - b.record.y) * b.record.w + (x - b.record.x)) * 4 + 3] : 0;
          if ((a === 255) !== (sil.data[p] === 1) || (a !== 0 && a !== 255)) mismatch++;
          const off = Math.max(255 - srcr.data[p * 4], 255 - srcr.data[p * 4 + 1], 255 - srcr.data[p * 4 + 2]);
          if (sil.data[p] === 1 && off > 40) expectDrop++;
        }
      }
      const bandPx = (ax1 - ax0) * (ay1 - ay0);
      const dropBand = before.figures.uncoveredErrorPx - band.figures.uncoveredErrorPx;
      say(
        'AS18_A_SILHOUETTE_PATCH_IS_THE_PAINTING_S_FIGURE_INSIDE_ITS_BOX_PIXEL_FOR_PIXEL',
        mismatch === 0 && b.record.from === 'painting:hem' && b.record.opaque_px > HEM_BOX_PX && b.record.opaque_px < bandPx && dropBand === expectDrop,
        `over the ${ax1 - ax0}x${ay1 - ay0} band (${bandPx} px): ${b.record.opaque_px} px taken, ${mismatch} disagreeing with figureSilhouette; uncovered error px drop ${dropBand}, the silhouette's gap pixels more than 40 off white ${expectDrop}`,
        'the silhouette is the painting\'s, not the layers\' union: the pixels a patch exists for are the ones no layer holds, so that union is empty over them by definition; the band runs through the figure\'s edge onto the page, and the page is not taken',
      );

      const order = assemble({
        ...hemIn,
        patches: [
          { name: 'p_front', box: [11, 36, 20, 40], alpha: 'box', draw: 'front' },
          { name: 'p_before', box: [20, 36, 30, 40], alpha: 'box', draw: { before: 'bottomwear' } },
          { name: 'p_back', box: [30, 36, 40, 40], alpha: 'box', draw: 'back' },
          { name: 'p_back2', box: [40, 36, 50, 40], alpha: 'box', draw: 'back' },
        ],
        seamRule: 'near-white',
      });
      const names = order.parts.parts.map((q) => q.name).join(', ');
      const wantOrder = 'p_back, p_back2, topwear, p_before, bottomwear, p_front';
      say(
        'AS19_A_PATCH_IS_DRAWN_WHERE_ITS_DRAW_SAYS',
        names === wantOrder,
        `back, back, before bottomwear and front patches over the plan topwear, bottomwear -> ${names}`,
        '"back" patches in their own order, each "before" patch immediately behind its plan part, "front" patches last: parts.json order is draw order, and the rig\'s slots follow it',
      );
    } finally {
      rmSync(hemDir, { recursive: true, force: true });
    }
    authorLayerControls(say, dependencies);
    artistControls(say, dependencies);
    runPinholeChecks(join(dir, 'pinholes'), (name, ok, detail) => say(name, ok, detail, 'issue #944: the pinhole bar on hand-computable stacks — an enclosed opening whose every pixel is painted, refused by name only when a requirements file declares it, SKIP otherwise'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

/**
 * Issue #359: an artist's own layered file as the one run (`fixtures/artist.ts`, every figure derived there). The
 * stage is run through `assembleStage`, as the commands run it, into a temp directory per case.
 */
function artistControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, refusals, temp }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'temp'>,
): void {
  const root = temp('artist');
  try {
    const run = (label: string, opts: { planted?: boolean; drop?: readonly string[]; config?: Record<string, unknown>; portrait?: boolean; painting?: { portrait?: boolean }; full?: (d: string) => string; head?: (d: string) => string } = {}): { r: ReturnType<typeof assembleStage>; lines: string[]; dir: string } => {
      const d = join(root, label);
      writeArtistFixture(d, opts);
      const lines: string[] = [];
      const out = join(d, 'out');
      const r = assembleStage(
        { source: join(d, 'painting.png'), full: opts.full === undefined ? join(d, 'art.psd') : opts.full(d), head: opts.head === undefined ? null : opts.head(d), config: join(d, 'config.json'), seam: DEFAULT_SEAM_RULE, project: DEFAULT_PROJECT_RULE },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      return { r, lines, dir: d };
    };
    const refusedBy = (label: string, opts: Parameters<typeof run>[1]): string => {
      const e = refusals(() => run(label, opts));
      return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}`).join(' | ');
    };
    const recs = (r: ReturnType<typeof assembleStage>): string => JSON.stringify(r.parts.parts);

    // AS240: one run, green. Every part from the full run, no head-run ghost key, the identity map (each part's box is
    // its layer's box), a recomposite with no error, and the `one run:` line. The same file given as both runs with
    // head_box [0, 0, 128, 128] — the measured way it worked before — assembles the same part records.
    const one = run('one');
    const twoCfg = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [0, 0, 128, 128] } };
    const two = run('two-whole', { config: twoCfg, head: (d) => join(d, 'art.psd') });
    const boxes = one.r.parts.parts.map((q) => `${q.name}@${q.x},${q.y},${q.w}x${q.h}`).join(' ');
    const wantBoxes = ARTIST_PLAN.map(([name, , tag]) => {
      const l = artistLayers().find((x) => x.name === tag) as { box: [number, number, number, number] };
      return `${name}@${l.box[0]},${l.box[1]},${l.box[2] - l.box[0]}x${l.box[3] - l.box[1]}`;
    }).join(' ');
    say(
      'AS240_ONE_RUN_THAT_HOLDS_THE_FACE_ASSEMBLES_GREEN_FROM_THE_FULL_RUN_ALONE_AS_THE_SAME_FILE_GIVEN_TWICE_WITH_A_WHOLE_CANVAS_BOX_DID',
      one.r.parts.parts.every((q) => q.from.startsWith('full:')) &&
        Object.keys(one.r.parts.ghost_px).every((k) => k.startsWith('full:')) &&
        boxes === wantBoxes &&
        one.r.figures.errorPx === 0 &&
        one.lines.some((l) => l.startsWith('  one run: ') && l.includes('holds the face (face, eyewhite-r, eyewhite-l), so no head run is read')) &&
        recs(two.r) === recs(one.r) &&
        Object.keys(two.r.parts.ghost_px).some((k) => k.startsWith('head:')),
      `parts ${boxes} (by hand ${boxes === wantBoxes ? 'the same' : wantBoxes}); from ${[...new Set(one.r.parts.parts.map((q) => q.from.split(':')[0]))].join(',')}; ghost keys ${Object.keys(one.r.parts.ghost_px).length}, all full: ${Object.keys(one.r.parts.ghost_px).every((k) => k.startsWith('full:'))}; error px ${one.r.figures.errorPx}; the file as both runs at head_box [0, 0, 128, 128]: part records ${recs(two.r) === recs(one.r) ? 'identical' : 'DIFFERENT'}`,
      'issue #359: the head run exists because See-through cannot separate eyes at full-figure scale; an artist\'s file already does, so one run carries the figure, mapped by the full run\'s own frame — the same map a whole-canvas head box gives, which the measurement before this change found exact',
    );

    // AS241: the measurement that named the danger. The same file given as both runs with a real head crop
    // [32, 0, 96, 64] is not refused: the head run is mapped into that box at half size, so its parts land at half
    // size inside it — the face, 48x32 at 40,12 in the file, assembles at 24x16 at 52,6 — and only the recomposite says
    // so. A single run derives its box and never reads one from the config.
    const cropCfg: Record<string, unknown> = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [32, 0, 96, 64] } };
    (cropCfg.assemble as Record<string, unknown>).plan = ARTIST_PLAN.map(([n, , t]) => [n, n === 'topwear' ? 'full' : 'head', t]);
    const crop = run('two-crop', { config: cropCfg, head: (d) => join(d, 'art.psd') });
    const cface = crop.r.parts.parts.find((q) => q.name === 'face');
    say(
      'AS241_THE_SAME_FILE_GIVEN_AS_BOTH_RUNS_WITH_A_HEAD_CROP_IS_PLACED_AT_HALF_SIZE_IN_SILENCE_SO_ONE_RUN_DERIVES_ITS_BOX',
      cface !== undefined &&
        [cface.x, cface.y, cface.w, cface.h].join(',') === '52,6,24,16' &&
        crop.r.figures.errorPx > 0 &&
        JSON.stringify(singleRunHeadBox(128, 128)) === '[0,0,128,128]' &&
        JSON.stringify(singleRunHeadBox(128, 120)) === '[0,-4,128,124]',
      `head_box [32, 0, 96, 64] over the same file: face at ${cface === undefined ? 'none' : `${cface.x},${cface.y} ${cface.w}x${cface.h}`} (the file: 40,12 48x32), recomposite error px ${crop.r.figures.errorPx}, no refusal; singleRunHeadBox 128x128 -> ${JSON.stringify(singleRunHeadBox(128, 128))}, 128x120 -> ${JSON.stringify(singleRunHeadBox(128, 120))} (squarePad's frame)`,
      'issue #359 asked what happens today when one PSD is passed as both runs: it is accepted and misplaced unless the head box is the whole canvas, so the single run takes no head box at all — the frame is derived from the painting, and a config that sets one is refused',
    );

    // AS242: what a single run refuses, each by name. No face and no eyewhite-l: one problem per tag missing; a plan
    // row taking "head" and an extend entry; a config that sets head_box.
    const faceless = refusedBy('faceless', { drop: ['face', 'eyewhite-l'], config: { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.filter(([, , t]) => t !== 'face' && t !== 'eyewhite-l') } } });
    const headRow = { ...artistConfig(), assemble: { rig_scale: 1, plan: ARTIST_PLAN.map(([n, r, t]) => [n, n === 'face' ? 'head' : r, t]), extend_below_crop: [{ part: 'hair_back', run: 'full', tag: 'back hair' }] } };
    const planned = refusedBy('head-row', { config: headRow });
    const boxed = refusedBy('boxed', { config: { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), head_box: [0, 0, 64, 64] } } });
    say(
      'AS242_ONE_RUN_WITHOUT_THE_FACE_A_HEAD_ROW_AN_EXTEND_OR_A_HEAD_BOX_IS_REFUSED_BY_NAME',
      faceless === `ASSEMBLE_SINGLE_RUN_FACE the full run (${join(root, 'faceless', 'art.psd')}) | ASSEMBLE_SINGLE_RUN_FACE the full run (${join(root, 'faceless', 'art.psd')})` &&
        planned === 'ASSEMBLE_SINGLE_RUN_PLAN config.assemble.plan[2] (part "face") | ASSEMBLE_SINGLE_RUN_PLAN config.assemble.extend_below_crop[0] (part "hair_back")' &&
        boxed === 'ASSEMBLE_SINGLE_RUN_HEAD_BOX config.seethrough.head_box' &&
        one.r.parts.parts.length === ARTIST_PLAN.length,
      `no face, no eyewhite-l -> ${faceless.replaceAll(join(root, 'faceless', 'art.psd'), '<art.psd>')}; a head row and an extend -> ${planned}; a head_box -> ${boxed}; the positive control is AS240's green run`,
      'issue #359: a file without the face parts is not one See-through\'s head run can be left out of, and a row or a box that names a head run there is not would be read as one — each is said with what to change',
    );

    // AS243: --propose-plan over one run. Every row from the full run, none dropped against the proposal over the same
    // file given twice (whose head rows it rewrites), the first note saying so; the face tags are face and the eye group.
    const set = readPsdLayers(join(one.dir, 'art.psd'));
    const g = { sourceW: 128, sourceH: 128, resolution: 128, headBox: singleRunHeadBox(128, 128), rigScale: 1 };
    const sp = proposeSinglePlan(set, g);
    const twice = proposePlan(set, set, g);
    const noFace = refusals(() => proposeSinglePlan(readPsdLayers(join(root, 'faceless', 'art.psd')), g));
    say(
      'AS243_PROPOSE_PLAN_OVER_ONE_RUN_WRITES_EVERY_ROW_FROM_THE_FULL_RUN_AND_SAYS_SO_AND_REFUSES_A_FILE_WITHOUT_THE_FACE',
      sp.plan.every((r) => r[1] === 'full') &&
        JSON.stringify(sp.plan.map(([n, , t]) => [n, t])) === JSON.stringify(twice.plan.map(([n, , t]) => [n, t])) &&
        twice.plan.some((r) => r[1] === 'head') &&
        sp.extend_below_crop.length === 0 &&
        sp.notes[0].startsWith(`one run: no --head, so ${set.source} is read as both runs`) &&
        noFace?.problems.every((q) => q.code === 'ASSEMBLE_SINGLE_RUN_FACE') === true &&
        noFace.problems.length === 2 &&
        JSON.stringify(SINGLE_RUN_FACE_TAGS) === JSON.stringify(['face', ...EYE_GROUP_TAGS]),
      `rows ${sp.plan.map((r) => r.join(':')).join(', ')}; the same file twice: ${twice.plan.filter((r) => r[1] === 'head').length} head row(s), same names and tags ${JSON.stringify(sp.plan.map(([n, , t]) => [n, t])) === JSON.stringify(twice.plan.map(([n, , t]) => [n, t]))}; first note "${sp.notes[0].slice(0, 60)}…"; no face -> ${codes(noFace)}; face tags ${SINGLE_RUN_FACE_TAGS.join(', ')} = face + EYE_GROUP_TAGS`,
      'issue #359: the proposer is the one that proposes; one run changes only which run each row names, never which rows there are, and the face tags are the ones the rig reads the face box and the eye bones from',
    );

    // AS244: the export is an input. The artist file exported and assembled from the directory gives the PSD's parts
    // byte for byte (from, boxes, counts and the PNGs).
    const viaExport = run('via-export', {
      full: (d) => {
        exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
        return join(d, 'work');
      },
    });
    const pngsSame = one.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(viaExport.r.images[i].image))));
    say(
      'AS244_THE_EXPORT_OF_AN_ARTIST_FILE_ASSEMBLES_TO_THE_FILE_S_OWN_PARTS',
      recs(viaExport.r) === recs(one.r) && pngsSame && viaExport.r.figures.errorPx === 0,
      `parts.json records ${recs(viaExport.r) === recs(one.r) ? 'identical' : 'DIFFERENT'}, part PNGs ${pngsSame ? 'identical' : 'DIFFERENT'}, error px ${viaExport.r.figures.errorPx}`,
      'issue #359: the folder is what an agent corrects and hands back, so assembling it must be assembling the file — anything else and a correction would be measured against a different input',
    );

    // AS245: the correction loop (AUTHORING §4, *The correction loop*). The planted file — the right eye's right half,
    // 80 px, painted into back hair behind the face — exported: 80 covered error px over 40 where the clean file has 0.
    // Fixed in the export's own files — the block cleared from 00_back_hair.png, 03_eyewhite-r.png widened to 16x10
    // with the block in its right half, and that layer's right set to 60 in layers.json — the error is the clean
    // file's, and every part record is the clean file's but hair_back's, which differs by exactly the cleared block:
    // 80 px fewer, all of them occluded (behind the face), the hole where the hair under the eye was never painted.
    const planted = run('planted', { planted: true, full: (d) => {
      exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
      return join(d, 'work');
    } });
    const work = join(root, 'planted', 'work');
    const hairPath = join(work, '00_back_hair.png');
    const eyePath = join(work, '03_eyewhite-r.png');
    const hairPng = readPng(hairPath);
    const [px0, py0, px1, py1] = ARTIST_PATCH;
    for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) hairPng.data.set([0, 0, 0, 0], ((y - 4) * hairPng.width + (x - 32)) * 4);
    writeFileSync(hairPath, encodePngBytes(hairPng));
    const eyePng = newRaster(16, 10);
    for (let q = 0; q < 160; q++) eyePng.data.set([...ARTIST_EYE, 255], q * 4);
    writeFileSync(eyePath, encodePngBytes(eyePng));
    const mp = join(work, 'layers.json');
    const m = JSON.parse(readFileSync(mp, 'utf8')) as { layers: Array<{ name: string; right: number }> };
    (m.layers.find((l) => l.name === 'eyewhite-r') as { right: number }).right = 60;
    writeFileSync(mp, JSON.stringify(m));
    const fixedLines: string[] = [];
    const fixed = assembleStage(
      { source: join(root, 'planted', 'painting.png'), full: work, head: null, config: join(root, 'planted', 'config.json'), seam: DEFAULT_SEAM_RULE, project: DEFAULT_PROJECT_RULE },
      { partsJson: join(root, 'planted', 'fixed', 'parts.json'), partsDir: join(root, 'planted', 'fixed', 'parts'), recomposite: join(root, 'planted', 'fixed', 'recomposite_rig.png'), errorMap: join(root, 'planted', 'fixed', 'recomposite_error_rig.png') },
      (l) => fixedLines.push(l),
    );
    const pline = planted.lines.find((l) => l.startsWith('recomposite vs source')) ?? '';
    const fline = fixedLines.find((l) => l.startsWith('recomposite vs source')) ?? '';
    const pface = planted.r.parts.parts.find((q) => q.name === 'face');
    const others = (r: ReturnType<typeof assembleStage>): string => JSON.stringify(r.parts.parts.filter((q) => q.name !== 'hair_back'));
    const hairOf = (r: ReturnType<typeof assembleStage>): PartRecord => r.parts.parts.find((q) => q.name === 'hair_back') as PartRecord;
    const [fh, ch] = [hairOf(fixed), hairOf(one.r)];
    say(
      'AS245_A_MIS_LAYERED_PATCH_FIXED_IN_THE_EXPORTED_PNGS_BRINGS_THE_RECOMPOSITE_ERROR_TO_THE_CLEAN_FILE_S',
      planted.r.figures.errorPx === 80 &&
        planted.r.figures.uncoveredErrorPx === 0 &&
        pline === 'recomposite vs source: mean |d|=0.40, within 8: 99.5%, error px > 40: 80, uncovered error px: 0' &&
        (pface?.refused_drift_px ?? 0) > 0 &&
        fixed.figures.errorPx === one.r.figures.errorPx &&
        fline === (one.lines.find((l) => l.startsWith('recomposite vs source')) ?? 'none') &&
        others(fixed) === others(one.r) &&
        ch.opaque_px - fh.opaque_px === 80 &&
        (ch.occluded_px ?? 0) - (fh.occluded_px ?? 0) === 80 &&
        fh.visible_px === ch.visible_px,
      `planted: ${pline} (face drift=${pface?.refused_drift_px ?? '?'}); fixed in the PNGs: ${fline}; the clean file: error px ${one.r.figures.errorPx}; every other part ${others(fixed) === others(one.r) ? 'the clean file\'s' : 'DIFFERENT'}; hair_back opaque ${ch.opaque_px} -> ${fh.opaque_px}, occluded ${ch.occluded_px} -> ${fh.occluded_px}, visible ${ch.visible_px} -> ${fh.visible_px}`,
      'issue #359: the export is editable with ordinary file operations, and the recomposite error is the instrument that says the edit worked — a near-white patch behind an opaque part is error the seam override leaves alone, so it shows, and moving it into its layer takes the figure back to the clean file\'s',
    );

    // AS246 — issue #366: a portrait file as the one run. The 75x128 PSD (fixtures/artist.ts, *The portrait file*) is
    // padded to the 128 square, left 26, right 27: it assembles green, each part's box is its layer's box in the
    // portrait file, each part PNG is the square file's byte for byte, each record is the square file's 26 px to the
    // left, parts.json records the pad, and the `padded:` line says it under `one run:`. The square file writes neither.
    const portrait = run('portrait', { portrait: true });
    const pBoxes = portrait.r.parts.parts.map((q) => `${q.name}@${q.x},${q.y},${q.w}x${q.h}`).join(' ');
    const pWant = ARTIST_PLAN.map(([name, , tag]) => {
      const l = artistLayers({ portrait: true }).find((x) => x.name === tag) as { box: [number, number, number, number] };
      return `${name}@${l.box[0]},${l.box[1]},${l.box[2] - l.box[0]}x${l.box[3] - l.box[1]}`;
    }).join(' ');
    const shifted = JSON.stringify(one.r.parts.parts.map((q) => ({ ...q, x: q.x - ARTIST_PORTRAIT_SHIFT })));
    const pPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(one.r.images[i].image))));
    const pPadLine = `  padded: ${join(portrait.dir, 'art.psd')} is 75x128, centred on the 128x128 run square (left 26, right 27, top 0, bottom 0); parts.json single_run_pad records it, and every part's box is in the file's pixels times scale_rig_per_source`;
    const oneText = readFileSync(join(one.dir, 'out', 'parts.json'), 'utf8');
    say(
      'AS246_A_PORTRAIT_FILE_IS_PADDED_TO_THE_RESOLUTION_SQUARE_AND_ASSEMBLES_GREEN_IN_THE_FILE_S_OWN_PIXELS',
      pBoxes === pWant &&
        portrait.r.figures.errorPx === 0 &&
        JSON.stringify(portrait.r.parts.rig_size) === JSON.stringify(artistCanvas({ portrait: true })) &&
        JSON.stringify(portrait.r.parts.single_run_pad) === '{"file_size":[75,128],"side":128,"left":26,"top":0}' &&
        JSON.stringify(portrait.r.parts.parts) === shifted &&
        pPngs &&
        portrait.lines[portrait.lines.findIndex((l) => l.startsWith('  one run: ')) + 1] === pPadLine &&
        one.r.parts.single_run_pad === undefined &&
        !oneText.includes('single_run_pad') &&
        !one.lines.some((l) => l.startsWith('  padded: ')),
      `${ARTIST_PORTRAIT_W}x${ARTIST_SIDE} file: parts ${pBoxes} (by hand ${pBoxes === pWant ? 'the same' : pWant}); rig ${portrait.r.parts.rig_size.join('x')}; error px ${portrait.r.figures.errorPx}; single_run_pad ${JSON.stringify(portrait.r.parts.single_run_pad)}; records ${JSON.stringify(portrait.r.parts.parts) === shifted ? 'the square file\'s 26 px left' : 'DIFFERENT'}, PNGs ${pPngs ? 'identical' : 'DIFFERENT'}; padded line ${portrait.lines.includes(pPadLine) ? 'printed' : 'MISSING'}; the square file: single_run_pad ${oneText.includes('single_run_pad') ? 'WRITTEN' : 'absent'}, padded line ${one.lines.some((l) => l.startsWith('  padded: ')) ? 'PRINTED' : 'absent'}`,
      'issue #366: an artist\'s PSD is rarely square, and padding it is what inputs already does for See-through, so the file is read as its square would be and mapped back — the rig stays in the file\'s pixels, with no pad in it, and a square file at the resolution is read exactly as before',
    );

    // AS247 — issue #366: the recorded pad maps a part's box back to its box in the file, exactly. parts.json is read
    // back from disk; each layer's box in the padded run (padSingleRun at the record's left, top and side), less the
    // record's margins, times scale_rig_per_source, is the part's box; and the part's box over the scale is the
    // layer's box in the 75x128 file. Planted: the same map without the pad lands every part 26 px to the right.
    const onDisk = readParts(join(portrait.dir, 'out', 'parts.json'));
    const pad = onDisk.single_run_pad;
    const fileSet = readPsdLayers(join(portrait.dir, 'art.psd'));
    const padded = pad === undefined ? fileSet : padSingleRun(fileSet, { fullPad: pad.left, fullPadTop: pad.top }, pad.side);
    const S = onDisk.scale_rig_per_source;
    const mapBack = (dx: number, dy: number): string[] =>
      ARTIST_PLAN.map(([name, , tag]) => {
        const l = padded.layers.find((x) => x.name === tag) as Layer;
        const q = onDisk.parts.find((x) => x.name === name) as PartRecord;
        const via = [(l.left - dx) * S, (l.top - dy) * S, (l.right - l.left) * S, (l.bottom - l.top) * S].join(',');
        const f = fileSet.layers.find((x) => x.name === tag) as Layer;
        const inFile = [f.left, f.top, f.right - f.left, f.bottom - f.top].join(',');
        const rec = [q.x, q.y, q.w, q.h].join(',');
        return via === rec && [q.x / S, q.y / S, q.w / S, q.h / S].join(',') === inFile ? 'exact' : `${name} run-${via} rec-${rec} file-${inFile}`;
      });
    const exact = pad === undefined ? ['no pad'] : mapBack(pad.left, pad.top);
    const unpadded = pad === undefined ? [] : mapBack(0, 0);
    say(
      'AS247_THE_RECORDED_PAD_MAPS_EVERY_PART_S_BOX_BACK_TO_ITS_LAYER_S_BOX_IN_THE_FILE_EXACTLY',
      pad !== undefined &&
        padded.canvas.w === 128 &&
        padded.canvas.h === 128 &&
        exact.every((e) => e === 'exact') &&
        unpadded.length === ARTIST_PLAN.length &&
        unpadded.every((e) => e !== 'exact'),
      `parts.json on disk: single_run_pad ${JSON.stringify(pad)}, scale ${S}; run box less the pad, times the scale -> ${exact.every((e) => e === 'exact') ? `all ${exact.length} exact` : exact.join('; ')}; planted, without the pad -> ${unpadded.filter((e) => e !== 'exact').length} of ${unpadded.length} off`,
      'issue #366: the pad is written so that a reader holding only parts.json and the file can say where every part came from in the file — that holds only if the record and the map are the same numbers',
    );

    // AS248 — issue #366: the wrapper form too. The portrait file exported (`layers --export`, a 75x128 layers.json)
    // and assembled from the directory gives the PSD's parts.json bytes and part PNGs.
    const pExport = run('portrait-export', {
      portrait: true,
      full: (d) => {
        exportLayers(readPsdLayers(join(d, 'art.psd')), join(d, 'work'));
        return join(d, 'work');
      },
    });
    const pExportPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(pExport.r.images[i].image))));
    const pJsonSame = readFileSync(join(pExport.dir, 'out', 'parts.json'), 'utf8') === readFileSync(join(portrait.dir, 'out', 'parts.json'), 'utf8');
    say(
      'AS248_THE_EXPORT_OF_A_PORTRAIT_FILE_IS_PADDED_AS_THE_FILE_IS_AND_ASSEMBLES_TO_ITS_PARTS',
      readWrapperLayers(join(pExport.dir, 'work')).canvas.w === ARTIST_PORTRAIT_W && pJsonSame && pExportPngs,
      `the export's canvas ${readWrapperLayers(join(pExport.dir, 'work')).canvas.w}x${readWrapperLayers(join(pExport.dir, 'work')).canvas.h}; parts.json ${pJsonSame ? 'identical' : 'DIFFERENT'}, part PNGs ${pExportPngs ? 'identical' : 'DIFFERENT'}`,
      'issue #366: the correction loop runs on the wrapper form, so a non-square file must be padded the same whichever form it arrives in, or a correction would be measured against another frame',
    );

    // AS249 — issue #366: a file smaller than the square on both sides. The portrait file at resolution 160 is padded
    // left floor(85 / 2) = 42, top floor(32 / 2) = 16 — both margins non-zero — and still maps one run px to one source
    // px, so every part record and PNG is the 128 run's; only the pad record differs. --propose-plan over it writes the
    // square file's rows.
    const res160 = { ...artistConfig({ portrait: true }), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 160 } };
    const small = run('portrait-160', { portrait: true, config: res160 });
    const smallPngs = portrait.r.images.every((im, i) => Buffer.from(encodePngBytes(im.image)).equals(Buffer.from(encodePngBytes(small.r.images[i].image))));
    const pSet = readPsdLayers(join(small.dir, 'art.psd'));
    const sp160 = proposeSinglePlan(pSet, { sourceW: ARTIST_PORTRAIT_W, sourceH: ARTIST_SIDE, resolution: 160, headBox: singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160), rigScale: 1 });
    const spSquare = proposeSinglePlan(readPsdLayers(join(one.dir, 'art.psd')), { sourceW: 128, sourceH: 128, resolution: 128, headBox: singleRunHeadBox(128, 128), rigScale: 1 });
    say(
      'AS249_A_FILE_SMALLER_THAN_THE_SQUARE_ON_BOTH_SIDES_IS_PADDED_ON_BOTH_AND_PROPOSES_AND_ASSEMBLES_AS_THE_SQUARE_FILE',
      JSON.stringify(small.r.parts.single_run_pad) === '{"file_size":[75,128],"side":160,"left":42,"top":16}' &&
        JSON.stringify(small.r.parts.parts) === JSON.stringify(portrait.r.parts.parts) &&
        smallPngs &&
        small.r.figures.errorPx === 0 &&
        JSON.stringify(singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160)) === '[-42,-16,118,144]' &&
        JSON.stringify(sp160.plan) === JSON.stringify(spSquare.plan),
      `resolution 160: single_run_pad ${JSON.stringify(small.r.parts.single_run_pad)}; records ${JSON.stringify(small.r.parts.parts) === JSON.stringify(portrait.r.parts.parts) ? 'the 128 run\'s' : 'DIFFERENT'}, PNGs ${smallPngs ? 'identical' : 'DIFFERENT'}, error px ${small.r.figures.errorPx}; head box ${JSON.stringify(singleRunHeadBox(ARTIST_PORTRAIT_W, ARTIST_SIDE, 160))}; --propose-plan rows ${JSON.stringify(sp160.plan) === JSON.stringify(spSquare.plan) ? 'the square file\'s' : `DIFFERENT: ${JSON.stringify(sp160.plan)}`}`,
      'issue #366: the resolution of one run is only the square it is read on, so a file inside it on both sides is padded on both, and the map stays one to one — the parts cannot depend on how much margin the square had',
    );

    // AS250 — issue #366: what padding cannot fix, each by name, with nothing written. The square file at resolution 120
    // (a side above the square: ASSEMBLE_RUN_CANVAS on the full run); the portrait file with the square file's painting
    // (a painting not the file's size: ASSEMBLE_SINGLE_RUN_SOURCE); both at once, both named. The positive control is
    // AS246.
    const res120 = { ...artistConfig(), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 120 } };
    const refusedFull = (label: string, opts: Parameters<typeof run>[1]): { got: string; detail: string; wrote: boolean } => {
      const e = refusals(() => run(label, opts));
      return { got: e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}`).join(' | '), detail: e?.problems[0]?.detail ?? '', wrote: existsSync(join(root, label, 'out')) };
    };
    const big = refusedFull('over-120', { config: res120 });
    const wrongSrc = refusedFull('square-painting', { portrait: true, painting: {} });
    const both = refusedFull('both', { portrait: true, painting: {}, config: { ...artistConfig({ portrait: true }), seethrough: { ...(artistConfig().seethrough as Record<string, unknown>), resolution: 74 } } });
    say(
      'AS250_A_FILE_WIDER_THAN_THE_SQUARE_OR_A_PAINTING_NOT_THE_FILE_S_SIZE_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
      big.got === `ASSEMBLE_RUN_CANVAS the full run (${join(root, 'over-120', 'art.psd')})` &&
        big.detail.includes('no side above 120 is required — a resolution of at least 128') &&
        wrongSrc.got === 'ASSEMBLE_SINGLE_RUN_SOURCE the painting (--source, 128x128)' &&
        wrongSrc.detail.includes('75x128 painting is required') &&
        both.got === `ASSEMBLE_RUN_CANVAS the full run (${join(root, 'both', 'art.psd')}) | ASSEMBLE_SINGLE_RUN_SOURCE the painting (--source, 128x128)` &&
        !big.wrote &&
        !wrongSrc.wrote &&
        !both.wrote &&
        portrait.r.parts.parts.length === ARTIST_PLAN.length,
      `resolution 120 over the 128 file -> ${big.got.replaceAll(root, '<root>')} ("${big.detail.slice(-90)}"); the portrait file with a 128x128 painting -> ${wrongSrc.got}; resolution 74 and that painting -> ${both.got.replaceAll(root, '<root>')}; out written: ${[big, wrongSrc, both].map((x) => x.wrote).join(', ')}`,
      'issue #366: padding fixes a side short of the square and nothing else — a side past it would have to be shrunk, which is a resample nobody declared, and a painting of another size maps no part back to the file — so each is refused before anything is written, naming what to change',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #256: one layer set holding one author-made layer, `author:hand`, taken through `layers`,
 * `assemble --propose-plan`, `assemble` and `propose` from the CLI — what each prints for it — beside the
 * borrowed-tag workaround it replaces (the same rectangle named `tail`). Every figure is the twin's
 * (`authorFullLayers` in fixtures/assemble_fixture.ts derives the part's box and count).
 */
function authorLayerControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, refusals, runCli, temp }: Pick<AssembleSuiteDependencies, 'codes' | 'refusals' | 'runCli' | 'temp'>,
): void {
  const dir = temp('assemble-author');
  try {
    const twin = (key: string, tag: string, plan: Array<[string, 'full' | 'head', string]> = authorPlan(tag)): string => {
      const d = join(dir, key);
      writeAssembleFixture(d, assembleConfig({ plan, extend: EXPECTED_PROPOSAL.extend_below_crop }), flatPainting(), { full: authorFullLayers(tag), head: HEAD_LAYERS });
      return d;
    };
    const authored = twin('authored', 'author:hand');
    const borrowed = twin('borrowed', 'tail');
    const plain = join(dir, 'plain');
    writeAssembleFixture(plain, assembleConfig({ plan: EXPECTED_PROPOSAL.plan, extend: EXPECTED_PROPOSAL.extend_below_crop }));
    const inputs = (d: string): string[] => ['--source', join(d, 'painting.png'), '--full', join(d, 'full'), '--head', join(d, 'head'), '--config', join(d, 'config.json')];
    const hasLine = (out: string, line: string): boolean => out.split('\n').includes(line);

    // layers
    const lyA = runCli(['layers', join(authored, 'full')]);
    const lyP = runCli(['layers', join(plain, 'full')]);
    const rowA = /^ {2}4 +author:hand +author +31,46 +44,59 +13x13 +169 /m.test(lyA.out);
    const hasAuthorOutput = (out: string): boolean => /^(?: {2}\d+ +.+ +author +| {2}author-made: layer )/m.test(out);
    const plainHasAuthorOutput = hasAuthorOutput(lyP.out);
    const authorRowPlant = `${lyP.out}\n  99  author:plant  author  0,0  1,1  1x1  1\n`;
    const authorLinePlant = `${lyP.out}\n  ${authorLayerLine('author:plant')}\n`;
    say(
      'AS225_LAYERS_PRINTS_AN_AUTHOR_MADE_LAYER_IN_GROUP_AUTHOR_AND_SAYS_IT_HAS_NO_ROLE',
      lyA.status === 0 && rowA && hasLine(lyA.out, `  ${authorLayerLine('author:hand')}`) && lyP.status === 0 && !plainHasAuthorOutput && hasAuthorOutput(authorRowPlant) && hasAuthorOutput(authorLinePlant),
      `exit ${lyA.status}; row "4 author:hand author 31,46 44,59 13x13 169": ${rowA}; the line: ${lyA.out.split('\n').find((l) => l.includes('author-made:'))?.trim() ?? 'absent'}; the plain run (exit ${lyP.status}) prints an author group or provenance line ${plainHasAuthorOutput ? 'SOMEWHERE' : 'nowhere'}; planted row/line detected: ${hasAuthorOutput(authorRowPlant)}/${hasAuthorOutput(authorLinePlant)}`,
      'issue #256: the original row prefix and author-made provenance line still identify the layer; a run with none has neither output, while a generic population exclusion may name author without declaring an author layer',
    );

    // assemble --propose-plan
    const ppA = runCli(['assemble', '--propose-plan', ...inputs(authored)]);
    const ppP = runCli(['assemble', '--propose-plan', ...inputs(plain)]);
    const authorNote = `author:hand: ${AUTHOR_NO_ROLE}; proposed as "hand" from the full run, at its place in that run's draw order`;
    const wantA = { plan: authorPlan(), extend_below_crop: EXPECTED_PROPOSAL.extend_below_crop, notes: [EXPECTED_HEADWEAR_NOTE, authorNote, ...EXPECTED_UNPLANNED_NOTES] };
    const gotA = ppA.status === 0 ? JSON.stringify(JSON.parse(ppA.out)) : '';
    const gotP = ppP.status === 0 ? JSON.stringify(JSON.parse(ppP.out)) : '';
    say(
      'AS226_PROPOSE_PLAN_TAKES_AN_AUTHOR_MADE_LAYER_AT_ITS_RUN_S_DRAW_ORDER_NAMED_BY_ITS_LABEL_WITH_A_NOTE',
      gotA === JSON.stringify(wantA) && gotP === JSON.stringify(EXPECTED_PROPOSAL),
      `exit ${ppA.status}: plan ${ppA.status === 0 ? JSON.stringify((JSON.parse(ppA.out) as { plan: unknown }).plan) : '-'}; equals the hand-derived one (["hand", "full", "author:hand"] after topwear, its fifth place in the full run; the note last): ${gotA === JSON.stringify(wantA)}; the plain twin's proposal is still EXPECTED_PROPOSAL: ${gotP === JSON.stringify(EXPECTED_PROPOSAL)}`,
      'issue #256: the draw position of an author-made part comes from the plan like any part\'s, so the proposer drafts it where its run draws it and says, in the note, that it has no role',
    );

    // assemble
    const asA = runCli(['assemble', ...inputs(authored), '--out', join(authored, 'out')]);
    const asP = runCli(['assemble', ...inputs(plain), '--out', join(plain, 'out')]);
    const recA = asA.status === 0 ? readParts(join(authored, 'out', 'rig', 'parts.json')) : null;
    const handRec = recA?.parts.find((q) => q.name === 'hand');
    const partRow = asA.out.split('\n').find((l) => l.startsWith('  hand ')) ?? '';
    const asLine = `  author-made: part "hand" (full:author:hand) — ${AUTHOR_NO_ROLE}`;
    writeFileSync(join(authored, 'empty-label.json'), JSON.stringify(assembleConfig({ plan: authorPlan('author:'), extend: EXPECTED_PROPOSAL.extend_below_crop })));
    const refused = runCli(['assemble', ...inputs(authored).slice(0, 6), '--config', join(authored, 'empty-label.json'), '--out', join(authored, 'refused')]);
    say(
      'AS227_ASSEMBLE_WRITES_THE_AUTHOR_MADE_PART_WITH_ITS_PROVENANCE_AND_SAYS_IT_HAS_NO_ROLE',
      asA.status === 0 &&
        handRec !== undefined &&
        handRec.from === 'full:author:hand' &&
        handRec.x === AUTHOR_PART.x && handRec.y === AUTHOR_PART.y && handRec.w === AUTHOR_PART.w && handRec.h === AUTHOR_PART.h && handRec.opaque_px === AUTHOR_PART.opaque_px &&
        recA?.ghost_px['full:author:hand'] === 0 &&
        recA?.parts.map((q) => q.name).join(',') === authorPlan().map((e) => e[0]).join(',') &&
        partRow.startsWith('  hand        full:author:hand 13x13     @  31,  46 op=   169 ') &&
        hasLine(asA.out, asLine) &&
        asP.status === 0 && !asP.out.includes('author-made') &&
        refused.status === 1 && /^ {2}FAIL {2}CONFIG_TAG_KNOWN: config\.assemble\.plan\[3\] tag — is "author:"/m.test(refused.out) && !existsSync(join(authored, 'refused')),
      `exit ${asA.status}; ${partRow.trim()}; the line: ${asA.out.split('\n').find((l) => l.includes('author-made:'))?.trim() ?? 'absent'}; parts.json hand ${handRec === undefined ? 'absent' : `${handRec.from} ${handRec.x},${handRec.y} ${handRec.w}x${handRec.h} ${handRec.opaque_px} px`}, ghost full:author:hand ${String(recA?.ghost_px['full:author:hand'])}, draw order ${recA?.parts.map((q) => q.name).join(', ') ?? '-'}; the plain twin prints "author-made" ${asP.out.includes('author-made') ? 'SOMEWHERE' : 'nowhere'}; a plan taking "author:" -> exit ${refused.status}, ${refused.out.split('\n')[0].trim()}`,
      'issue #256: the part records where it came from, author-made, and its draw position is its place in the plan; a label that is no part name is refused before anything is written',
    );

    // propose
    const prA = asA.status === 0 ? runCli(['propose', '--parts', join(authored, 'out', 'rig'), '--source', join(authored, 'painting.png'), '--out', join(authored, 'prop'), '--no-bust', 'historical fixture: no bust landmarks recorded']) : { status: -1, out: '' };
    const proposal = prA.status === 0 ? (JSON.parse(readFileSync(join(authored, 'prop', 'proposal.json'), 'utf8')) as { bones: Array<Record<string, unknown>>; meshes: Record<string, unknown>; regions: Record<string, string> }) : null;
    const prLine = `note: hand (full:author:hand): ${AUTHOR_NO_ROLE}; no rule reads it -> region on hip, the nearest trunk bone, until config.regions.hand names the bone it rides`;
    const boneNames = proposal?.bones.map((b) => String(b.name ?? b.chain)) ?? [];
    say(
      'AS228_PROPOSE_GIVES_AN_AUTHOR_MADE_PART_NO_ROLE_AND_SAYS_THE_BONE_IS_THE_CONFIG_S',
      prA.status === 0 && hasLine(prA.out, prLine) && proposal?.regions.hand === 'hip' && !('hand' in (proposal?.meshes ?? {})) && !boneNames.some((n) => n.includes('hand')),
      `exit ${prA.status}; the note: ${prA.out.split('\n').find((l) => l.startsWith('note: hand '))?.trim() ?? 'absent'}; proposal regions.hand ${proposal?.regions.hand ?? '-'}, a mesh for it ${'hand' in (proposal?.meshes ?? {})}, a bone or chain named for it ${boneNames.filter((n) => n.includes('hand')).join(', ') || 'none'}`,
      'issue #256: propose reads roles from tags, and this layer has none, so no rule reads it and none is guessed: it rides the nearest trunk bone only until the config names its bone, and the note says so',
    );

    // the borrowed-tag workaround, today
    const lyB = runCli(['layers', join(borrowed, 'full')]);
    const asB = runCli(['assemble', ...inputs(borrowed), '--out', join(borrowed, 'out')]);
    const prB = asB.status === 0 ? runCli(['propose', '--parts', join(borrowed, 'out', 'rig'), '--source', join(borrowed, 'painting.png'), '--out', join(borrowed, 'prop'), '--no-bust', 'historical fixture: no bust landmarks recorded']) : { status: -1, out: '' };
    const recB = asB.status === 0 ? readParts(join(borrowed, 'out', 'rig', 'parts.json')).parts.find((q) => q.name === 'hand') : undefined;
    const tagB = recB === undefined ? null : readLayerTag(tagOf(recB.from) ?? '');
    const borrowedRow = /^ {2}4 +tail +body +31,46 /m.test(lyB.out);
    say(
      'AS229_THE_BORROWED_TAG_WORKAROUND_RECORDS_THE_HAND_AS_SEE_THROUGH_S_TAIL',
      borrowedRow &&
        !lyB.out.includes('author-made') &&
        recB?.from === 'full:tail' &&
        tagB !== null && tagB.group === 'body' && 'base' in tagB && tagB.base === 'tail' &&
        hasLine(prB.out, 'note: hand (full:tail): no rule -> region on hip') &&
        !prB.out.includes('author-made'),
      `layers: ${lyB.out.split('\n').find((l) => /^ {2}4 /.test(l))?.trim().replace(/ +/g, ' ') ?? 'absent'}; parts.json hand from ${recB?.from ?? '-'}, read as v3 tag ${tagB !== null && 'base' in tagB ? `${tagB.base} (group ${tagB.group})` : 'none'}; propose: ${prB.out.split('\n').find((l) => l.startsWith('note: hand '))?.trim() ?? 'absent'}`,
      'issue #256: the workaround the issue reports — a hand-made layer named with an unused See-through tag — is printed as a body layer, recorded as See-through\'s tail and read by propose as a tail no rule handles: a role the part does not have. Against it, AS225–AS228 hold the author form',
    );

    // both runs, and the head run alone, in memory
    const geometry = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const runIn = (key: string, layers: Parameters<typeof writeRun>[1]): LayerSet => {
      writeRun(join(dir, key), layers);
      return readWrapperLayers(join(dir, key));
    };
    const fullA = readWrapperLayers(join(authored, 'full'));
    const fullP = readWrapperLayers(join(plain, 'full'));
    const headBoth = runIn('head-both', [...HEAD_LAYERS, { name: 'author:hand', depth: 0.4, rects: [{ x0: 30, y0: 44, x1: 42, y1: 58, colour: C }] }]);
    const headOnly = runIn('head-only', [...HEAD_LAYERS, { name: 'author:lock', depth: 0.3, rects: [{ x0: 30, y0: 0, x1: 40, y1: 16, colour: C }] }]);
    const both = proposePlan(fullA, headBoth, geometry);
    const only = proposePlan(fullP, headOnly, geometry);
    const bothNote = 'author:hand: the head run holds a layer of this name too, and the proposer drafts one part per author-made layer, from the full run; to take the head run\'s as well, add ["<a part name>", "head", "author:hand"] to the plan';
    const lockNote = `author:lock: ${AUTHOR_NO_ROLE}; proposed as "lock" from the head run, at its place in that run's draw order`;
    const wantOnly = [...EXPECTED_PROPOSAL.plan, ['lock', 'head', 'author:lock']];
    say(
      'AS230_AN_AUTHOR_MADE_LAYER_IN_BOTH_RUNS_IS_PROPOSED_ONCE_AND_ONE_IN_THE_HEAD_RUN_ALONE_FROM_THE_HEAD_RUN',
      JSON.stringify(both.plan) === JSON.stringify(authorPlan()) &&
        JSON.stringify(both.notes) === JSON.stringify([EXPECTED_HEADWEAR_NOTE, authorNote, bothNote, ...EXPECTED_UNPLANNED_NOTES]) &&
        JSON.stringify(only.plan) === JSON.stringify(wantOnly) &&
        JSON.stringify(only.notes) === JSON.stringify([EXPECTED_HEADWEAR_NOTE, lockNote, ...EXPECTED_UNPLANNED_NOTES]),
      `both runs: plan ${JSON.stringify(both.plan.map((e) => e[0]))}, notes ${both.notes.length} (last: ${both.notes[both.notes.length - 1] ?? '-'}); the head run alone: plan ${JSON.stringify(only.plan.map((e) => `${e[0]}<-${e[1]}:${e[2]}`))}`,
      'issue #256: one part per layer the proposer drafts, so a name both runs hold would otherwise be proposed twice under one part name; a layer only the head run holds is drafted from it, at its place in that run\'s draw order (here last, depth 0.3 under the face\'s 0.5), as a full-run one is',
    );

    // AS255 — issue #439: seethrough.arm_split separates overlapping arms in a single handwear layer into two layers
    // in the declared draw order, by x or by polyline, and refuses a split that cuts one arm's pixel run into two parts.
    const headP = readWrapperLayers(join(plain, 'head'));
    const fullGathered = runIn('full-gathered', [
      ...FULL_LAYERS,
      {
        name: 'handwear-r',
        depth: 0.35,
        rects: [
          { x0: 10, y0: 4, x1: 34, y1: 12, colour: C },
          { x0: 10, y0: 12, x1: 18, y1: 20, colour: C },
          { x0: 26, y0: 12, x1: 34, y1: 20, colour: C },
        ],
      },
    ]);
    const baseAssemble = {
      source: flatPainting(),
      full: fullGathered,
      head: headP,
      resolution: RESOLUTION,
      headBox: HEAD_BOX,
      rigScale: RIG_SCALE,
      patches: [],
      cuts: [],
      seamRule: DEFAULT_SEAM_RULE,
      projectRule: DEFAULT_PROJECT_RULE,
    };
    const unsplitPlan = proposePlan(fullGathered, headP, geometry);
    const unsplitOut = assemble({ ...baseAssemble, plan: unsplitPlan.plan, extend: unsplitPlan.extend_below_crop });
    const splitXSpec = { x: 22, order: ['handwear-l', 'handwear-r'] as ['handwear-l', 'handwear-r'] };
    const splitXPlan = proposePlan(fullGathered, headP, { ...geometry, armSplit: splitXSpec });
    const splitXOut = assemble({ ...baseAssemble, armSplit: splitXSpec, plan: splitXPlan.plan, extend: splitXPlan.extend_below_crop });
    const splitLineSpec = { line: [[20, 4], [24, 12]] as Array<[number, number]>, order: ['handwear-r', 'handwear-l'] as ['handwear-r', 'handwear-l'] };
    const splitLinePlan = proposePlan(fullGathered, headP, { ...geometry, armSplit: splitLineSpec });
    const splitLineOut = assemble({ ...baseAssemble, armSplit: splitLineSpec, plan: splitLinePlan.plan, extend: splitLinePlan.extend_below_crop });
    const cutArmRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { x: 14, order: ['handwear-r', 'handwear-l'] } }));
    const zigzagRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { line: [[14, 8], [30, 8], [14, 8]], order: ['handwear-r', 'handwear-l'] } }));
    const emptySideRefusal = refusals(() => proposePlan(fullGathered, headP, { ...geometry, armSplit: { x: 5, order: ['handwear-r', 'handwear-l'] } }));
    const xArmParts = splitXOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    say('AS817_REAL_ARM_SPLIT_INHERITS_RAW_CONTRIBUTOR_VALUES',
      splitXOut.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) && !p.provenance.automatic.some(e => e.stage === 'armSplit' || e.stage === 'unattributed')) &&
      xArmParts.every(p => p.provenance?.unchanged_layer_px === p.opaque_px),
      JSON.stringify(xArmParts.map(p => ({ name: p.name, ...p.provenance }))),
      'AS255 copies the original gathered arm at the same rig coordinates; both generated tags compare with the immutable original hand-layer contributors, not a new transparent buffer or prepared tag');
    const lineArmParts = splitLineOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    const unsplitArmParts = unsplitOut.parts.parts.filter((p) => p.from.startsWith('full:handwear-'));
    say(
      'AS255_SEETHROUGH_ARM_SPLIT_SEPARATES_OVERLAPPING_ARMS_INTO_TWO_LAYERS_IN_DECLARED_ORDER_AND_REFUSES_A_CUT_INTO_MORE_THAN_TWO_RUNS',
      unsplitArmParts.length === 1 &&
        unsplitArmParts[0].name === 'sleeves' &&
        unsplitArmParts[0].opaque_px === 320 &&
        JSON.stringify(xArmParts.map((p) => [p.name, p.from, p.opaque_px])) === '[["handwear_l","full:handwear-l",160],["handwear_r","full:handwear-r",160]]' &&
        JSON.stringify(splitXPlan.plan.filter((e) => e[2].startsWith('handwear-'))) === '[["handwear_l","full","handwear-l"],["handwear_r","full","handwear-r"]]' &&
        splitXOut.figures.errorPx === unsplitOut.figures.errorPx &&
        JSON.stringify(lineArmParts.map((p) => [p.name, p.from])) === '[["handwear_r","full:handwear-r"],["handwear_l","full:handwear-l"]]' &&
        lineArmParts[0].opaque_px + lineArmParts[1].opaque_px === 320 &&
        cutArmRefusal !== null &&
        cutArmRefusal.problems.length === 1 &&
        cutArmRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM' &&
        zigzagRefusal !== null &&
        zigzagRefusal.problems.length === 1 &&
        zigzagRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM' &&
        emptySideRefusal !== null &&
        emptySideRefusal.problems.length === 1 &&
        emptySideRefusal.problems[0].code === 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
      `unsplit: ${JSON.stringify(unsplitArmParts.map((p) => `${p.name}:${p.opaque_px}`))}; x=22 order [l,r]: ${JSON.stringify(xArmParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}, errorPx ${splitXOut.figures.errorPx} vs ${unsplitOut.figures.errorPx}; line order [r,l]: ${JSON.stringify(lineArmParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}; planted x=14 cutting right forearm run -> ${codes(cutArmRefusal)}, zigzag -> ${codes(zigzagRefusal)}, empty side -> ${codes(emptySideRefusal)}`,
      'issue #439: without arm_split both overlapping arms land on one sleeves part; with arm_split (x or line) they separate into handwear_r and handwear_l in the declared draw order with every pixel assigned to one side, and a line that cuts one arm\'s pixel run into two parts is refused by ASSEMBLE_ARM_SPLIT_CUTS_ARM',
    );

    // AS256 — issue #490: when generation.control.skeleton is present and a full-run handwear-<s> layer merges
    // sleeve, bare hand (>= 40 skin px within 0.35 forearm lengths of <s>_wrist) and overgarment drape (non-skin
    // reaching > 1.0x the forearm length below <s>_wrist), it splits into drape-<s>, handwear-<s> and hand-<s> when
    // the sleeve-to-drape Euclidean RGB distance is >= 80, or refuses with SEETHROUGH_ARM_RUN_MERGED when < 80;
    // mutant without keySkeleton silently keeps the merged blob on one sleeves part (fixtures/assemble_fixture.ts).
    const keySkeleton = MERGED_ARM_KEY_SKELETON;
    const fullMergedSplit = runIn('full-merged-split', MERGED_ARM_SPLIT_FULL);
    const fullMergedRefused = runIn('full-merged-refused', MERGED_ARM_REFUSED_FULL);
    const mergedSplitPlan = proposePlan(fullMergedSplit, headP, { ...geometry, keySkeleton });
    const mergedSplitOut = assemble({ ...baseAssemble, full: fullMergedSplit, keySkeleton, plan: mergedSplitPlan.plan, extend: mergedSplitPlan.extend_below_crop });
    const mergedSplitParts = mergedSplitOut.parts.parts.filter((p) => p.from.startsWith('full:drape-') || p.from.startsWith('full:handwear-') || p.from.startsWith('full:hand-'));
    const mergedMutantPlan = proposePlan(fullMergedSplit, headP, geometry);
    const mergedMutantOut = assemble({ ...baseAssemble, full: fullMergedSplit, plan: mergedMutantPlan.plan, extend: mergedMutantPlan.extend_below_crop });
    const mergedMutantParts = mergedMutantOut.parts.parts.filter((p) => p.from.startsWith('full:drape-') || p.from.startsWith('full:handwear-') || p.from.startsWith('full:hand-'));
    const mergedRefusedPlan = refusals(() => proposePlan(fullMergedRefused, headP, { ...geometry, keySkeleton }));
    const mergedRefusedAssemble = refusals(() => assemble({ ...baseAssemble, full: fullMergedRefused, keySkeleton, plan: mergedMutantPlan.plan, extend: mergedMutantPlan.extend_below_crop }));
    const splitPartsForPropose = {
      ...mergedSplitOut.parts,
      parts: mergedSplitOut.parts.parts.map((p) => (p.name === 'sleeves' ? { ...p, opaque_px: 600 } : p)),
    };
    const splitProp = propose(new PartSet(splitPartsForPropose, new Map(mergedSplitOut.images.map((im) => [im.record.name, im.image]))), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    say(
      'AS256_SEETHROUGH_MERGED_ARM_RUN_SPLITS_INTO_DRAPE_SLEEVE_AND_HAND_BY_COLOUR_OR_REFUSES_WITH_SEETHROUGH_ARM_RUN_MERGED',
      JSON.stringify(mergedSplitPlan.plan.filter((e) => e[2] === 'drape-r' || e[2] === 'handwear-r' || e[2] === 'hand-r')) ===
        '[["drape_r","full","drape-r"],["sleeves","full","handwear-r"],["hand_r","full","hand-r"]]' &&
        mergedSplitPlan.notes.some((n) => n.startsWith('handwear-r: merged arm layer (60 skin hand px at r_wrist y=20..25, non-skin reaching y=41, 1.42x forearm 12.0 px;') && n.includes('-> split into drape-r (224 px), handwear-r (224 px) and hand-r (60 px)')) &&
        JSON.stringify(mergedSplitParts.map((p) => [p.name, p.from, p.opaque_px])) === JSON.stringify(MERGED_ARM_EXPECTED_SPLIT_PARTS) &&
        splitProp.regions.hand_r === 'sleeve_r2' &&
        splitProp.regions.drape_r === 'hip' &&
        JSON.stringify(mergedMutantParts.map((p) => [p.name, p.from, p.opaque_px])) === JSON.stringify(MERGED_ARM_EXPECTED_MUTANT_PARTS) &&
        mergedRefusedPlan !== null &&
        mergedRefusedPlan.problems.length === 1 &&
        mergedRefusedPlan.problems[0].code === 'SEETHROUGH_ARM_RUN_MERGED' &&
        mergedRefusedPlan.problems[0].detail.includes('60 skin px around r_wrist at (15, 24), rows y=20..25') &&
        mergedRefusedPlan.problems[0].detail.includes('17.0 px (1.42x the forearm length 12.0 px from r_elbow to r_wrist) below r_wrist') &&
        mergedRefusedAssemble !== null &&
        mergedRefusedAssemble.problems.length === 1 &&
        mergedRefusedAssemble.problems[0].code === 'SEETHROUGH_ARM_RUN_MERGED',
      `split plan: ${JSON.stringify(mergedSplitParts.map((p) => `${p.name}(${p.from}):${p.opaque_px}`))}, regions hand_r=${splitProp.regions.hand_r ?? '-'} drape_r=${splitProp.regions.hand_r === undefined ? '-' : splitProp.regions.drape_r ?? '-'}; mutant (no keySkeleton): ${JSON.stringify(mergedMutantParts.map((p) => `${p.name}:${p.opaque_px}`))}; same-colour drape refusal: ${codes(mergedRefusedPlan)} / ${codes(mergedRefusedAssemble)}`,
      'issue #490: a hanging arm layer that merges sleeve, bare hand and overgarment past 1.0x the forearm length below the wrist is split into drape-<s>, handwear-<s> and hand-<s> when the sleeve-to-drape colour distance is >= 80, or refused with SEETHROUGH_ARM_RUN_MERGED when < 80; without the detector the 508-px merged blob lands silently on one sleeves part',
    );

    // AS257 — issue #492: when full:face has >= 150 opaque run px and head:face covers < 75% of fullLayerToHead(full:face),
    // explicit head:face assembly refuses unless headFaceUnderfill: true is set; the proposer falls back (#863);
    // with headFaceUnderfill: true and head:face present, transparent head:face pixels inside full:face's footprint are
    // filled from fullLayerToHead(full:face), restoring the face part from 72 rig px (the un-underfilled mutant) to 168 rig px;
    // when head:face is absent (0 px), explicit head:face still refuses, and the proposer takes full:face;
    // config.assemble.head_face_underfill accepts booleans and refuses non-booleans with CONFIG_FIELD_TYPE.
    const fullHollow = runIn('full-hollow-head', HOLLOW_HEAD_FULL);
    const headHollow = runIn('head-hollow-face', HOLLOW_HEAD_LAYERS);
    const headMissingFace = runIn('head-missing-face', MISSING_FACE_HEAD_LAYERS);
    const hollowFallbackPlan = proposePlan(fullHollow, headHollow, geometry);
    const hollowUnderfillPlan = proposePlan(fullHollow, headHollow, { ...geometry, headFaceUnderfill: true });
    const hollowRefusedAssemble = refusals(() =>
      assemble({ ...baseAssemble, full: fullHollow, head: headHollow, plan: hollowUnderfillPlan.plan, extend: hollowUnderfillPlan.extend_below_crop }),
    );
    const hollowUnderfillOut = assemble({
      ...baseAssemble,
      full: fullHollow,
      head: headHollow,
      headFaceUnderfill: true,
      plan: hollowUnderfillPlan.plan,
      extend: hollowUnderfillPlan.extend_below_crop,
    });
    const hollowFacePart = hollowUnderfillOut.parts.parts.find((p) => p.name === 'face');
    say('AS817_REAL_HEAD_UNDERFILL_CHANGED_VALUES_ONLY',
      hollowFacePart?.provenance?.unchanged_layer_px === HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
      hollowFacePart.provenance.automatic.find(e => e.stage === 'headFaceUnderfill')?.px === HOLLOW_HEAD_EXPECTED.repairedFaceRigPx - HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
      provenanceAddsUp(hollowFacePart.provenance, hollowFacePart.opaque_px),
      JSON.stringify(hollowFacePart?.provenance),
      'AS257 composites every face sample, but existing opaque C stays equal to raw head:face; only the repaired transparent portion has changed values and retains headFaceUnderfill');
    // Mutant: bypass the hollow check and underfill by shrinking full:face below PROPOSE_MIN_PX (150 px) so head:face stays hollow.
    const mutantSmallFull = runIn('full-hollow-mutant', [
      ...FULL_LAYERS,
      { name: 'face', depth: 0.5, rects: [{ x0: 16, y0: 8, x1: 28, y1: 20, colour: C }] },
    ]);
    const hollowMutantOut = assemble({
      ...baseAssemble,
      full: mutantSmallFull,
      head: headHollow,
      plan: hollowUnderfillPlan.plan,
      extend: hollowUnderfillPlan.extend_below_crop,
    });
    const hollowMutantFacePart = hollowMutantOut.parts.parts.find((p) => p.name === 'face');
    const missingFallbackPlan = proposePlan(fullHollow, headMissingFace, { ...geometry, headFaceUnderfill: true });
    const missingRefusedAssemble = refusals(() =>
      assemble({ ...baseAssemble, full: fullHollow, head: headMissingFace, headFaceUnderfill: true, plan: hollowUnderfillPlan.plan, extend: hollowUnderfillPlan.extend_below_crop }),
    );
    const fullFaceFallbackOut = assemble({ ...baseAssemble, full: fullHollow, head: headHollow, plan: hollowFallbackPlan.plan, extend: hollowFallbackPlan.extend_below_crop });
    const missingFaceFallbackOut = assemble({ ...baseAssemble, full: fullHollow, head: headMissingFace, plan: missingFallbackPlan.plan, extend: missingFallbackPlan.extend_below_crop });
    const cfgUnderfillTrue = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = true;
      parseConfig(c);
      parseEarlyConfig(c, 'assemble');
      parseEarlyConfig(c, 'layers');
    });
    const cfgUnderfillBad = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = 'yes';
      parseConfig(c);
    });
    const cfgEarlyBad = refusals(() => {
      const c = assembleConfig();
      (c.assemble as Record<string, unknown>).head_face_underfill = 1;
      parseEarlyConfig(c, 'layers');
    });
    say(
      'AS257_SEETHROUGH_HOLLOW_HEAD_RUN_FACE_REFUSES_WITH_SEETHROUGH_HEAD_RUN_HOLLOW_OR_UNDERFILLS_FROM_FULL_FACE',
      fullFaceFallbackOut.parts.parts.some(p => p.from === 'full:face') && (fullFaceFallbackOut.headFaceUnderfillPx ?? 0) === 0 &&
        missingFaceFallbackOut.parts.parts.some(p => p.from === 'full:face') && (missingFaceFallbackOut.headFaceUnderfillPx ?? 0) === 0 &&
        hollowFallbackPlan.plan.some(([, r, t]) => r === 'full' && t === 'face') &&
        hollowFallbackPlan.notes.some(n => n.includes('SEETHROUGH_HEAD_RUN_HOLLOW') && n.includes(`covers ${HOLLOW_HEAD_EXPECTED.hollowOverlapPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px (41.4%, upper half 0.0%, lower half 85.7%)`)) &&
        hollowRefusedAssemble !== null &&
        hollowRefusedAssemble.problems.length === 1 &&
        hollowRefusedAssemble.problems[0].code === 'SEETHROUGH_HEAD_RUN_HOLLOW' &&
        hollowUnderfillPlan.notes.some(
          (n) =>
            n ===
            `face: head_face_underfill composited full:face under head:face on the head canvas, filling ${HOLLOW_HEAD_EXPECTED.underfillPx} transparent px (${HOLLOW_HEAD_EXPECTED.hollowOverlapPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px, 41.4% -> ${HOLLOW_HEAD_EXPECTED.fullMappedPx} / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px, 100.0%)`,
        ) &&
        hollowUnderfillOut.headFaceUnderfillPx === HOLLOW_HEAD_EXPECTED.underfillPx &&
        hollowFacePart?.opaque_px === HOLLOW_HEAD_EXPECTED.repairedFaceRigPx &&
        hollowMutantFacePart?.opaque_px === HOLLOW_HEAD_EXPECTED.mutantFaceRigPx &&
        hollowUnderfillOut.figures.uncoveredErrorPx === 2563 &&
        hollowMutantOut.figures.uncoveredErrorPx === 2635 &&
        missingFallbackPlan.plan.some(([, r, t]) => r === 'full' && t === 'face') &&
        missingFallbackPlan.notes.some(n => n.includes('SEETHROUGH_HEAD_RUN_HOLLOW') && n.includes(`holds no layer "face", covering 0 / ${HOLLOW_HEAD_EXPECTED.fullMappedPx} px`)) &&
        missingRefusedAssemble !== null &&
        missingRefusedAssemble.problems.length === 1 &&
        missingRefusedAssemble.problems[0].code === 'SEETHROUGH_HEAD_RUN_HOLLOW' &&
        cfgUnderfillTrue === null &&
        cfgUnderfillBad !== null &&
        cfgUnderfillBad.problems.length === 1 &&
        cfgUnderfillBad.problems[0].code === 'CONFIG_FIELD_TYPE' &&
        cfgUnderfillBad.problems[0].object === 'config.assemble.head_face_underfill' &&
        cfgEarlyBad !== null &&
        cfgEarlyBad.problems.length === 1 &&
        cfgEarlyBad.problems[0].code === 'CONFIG_FIELD_TYPE' &&
        cfgEarlyBad.problems[0].object === 'config.assemble.head_face_underfill',
      `hollow head:face (288/696 = 41.4%): default -> ${JSON.stringify(hollowFallbackPlan.plan.find(([, , t]) => t === 'face'))} / ${codes(hollowRefusedAssemble)}; head_face_underfill: true -> underfillPx=${hollowUnderfillOut.headFaceUnderfillPx ?? 0}, face=${hollowFacePart?.opaque_px ?? 0} rig px vs mutant ${hollowMutantFacePart?.opaque_px ?? 0} rig px (uncoveredErrorPx ${hollowUnderfillOut.figures.uncoveredErrorPx} vs ${hollowMutantOut.figures.uncoveredErrorPx}); 0-px head:face with underfill -> ${JSON.stringify(missingFallbackPlan.plan.find(([, , t]) => t === 'face'))} / ${codes(missingRefusedAssemble)}; config type check -> ${codes(cfgUnderfillBad)} / ${codes(cfgEarlyBad)}`,
      'issue #492: explicit head:face plans retain the hollow refusal and underfill opt-in; issue #863: the proposer instead selects a valid full:face after a hollow refusal, including an absent head:face',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
