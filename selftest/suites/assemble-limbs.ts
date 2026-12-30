import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { provenanceAddsUp } from '../../src/provenance.ts';
import {
  assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, LIMB_FULL, LIMB_BONES, LIMBS, limbConfig,
} from '../../fixtures/assemble_fixture.ts';
import { capBox, type JointLine, jointLine, limbWidth, nearestLimb, pastJoint, segmentOf } from '../../src/limbs.ts';
import { assembleStage } from '../../src/build.ts';
import { assemble, DEFAULT_PROJECT_RULE, type PlacedPart } from '../../src/assemble.ts';
import { parseConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type PartRecord, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { pyRound } from '../../src/round.ts';
import type { AssembleSuiteDependencies } from '../../selftest.ts';
import { runCutBandCases, runOverlappingHandsCases, runCrossedLimbFeatherCases } from './assemble-cuts.ts';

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
export function runLimbCases(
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
