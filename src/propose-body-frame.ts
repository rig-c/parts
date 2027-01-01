import { refuseIfAny } from './errors.ts';
import type { RigJoints } from './keypoints.ts';
import type { PartRecord } from './parts.ts';
import { npMean, pyFixed } from './pyfmt.ts';
import type { KeypointName } from './skeleton.ts';
import { type BasisJoint, type FrameBasis, type FrameKey, type Placement, konst, placement } from './propose-basis.ts';
import { fmtAt, trunkLineOf, usedAs } from './propose-joints.ts';
import { center, faceBoxOf, figureExtent, HIP_MIN_FRACTION, rnd, shoulderOf, splitFrom, TORSO_TAGS, torsoRows, WAIST_MAX_OF_SHOULDERS, waistOf } from './propose-measure.ts';
import type { PartSet } from './propose.ts';

/** Measure the frame and place the torso, keeping the inputs for each basis record. */
export function draftBodyFrame(P: PartSet, joints: RigJoints | undefined, notes: string[]) {
  // The face part's box, or with none one derived from the head run's hair
  // and neck (issue #76), said in the first note.
  const faceBox = faceBoxOf(P);
  const [fx0, fy0, fw, fh] = faceBox.box;
  if (faceBox.note !== null) notes.push(faceBox.note);
  const ew: Record<'r' | 'l', PartRecord | null> = { r: P.byTag('eyewhite-r')[0] ?? null, l: P.byTag('eyewhite-l')[0] ?? null };
  const eyes = new Map<'r' | 'l', [number, number]>();
  for (const s of ['r', 'l'] as const) {
    const p = ew[s];
    if (p !== null) eyes.set(s, center(p));
  }
  const axis = eyes.size === 2 ? ((eyes.get('r') as [number, number])[0] + (eyes.get('l') as [number, number])[0]) / 2 : fx0 + fw / 2;
  const eyeY = eyes.size > 0 ? npMean([...eyes.values()].map((e) => e[1])) : fy0 + 0.5 * fh;
  const eyeParts = (['r', 'l'] as const).flatMap((s) => (ew[s] === null ? [] : [(ew[s] as PartRecord).name]));
  const torsoParts = P.layered().filter((p) => (TORSO_TAGS as readonly string[]).includes(splitFrom(p.from)[1]));
  const frame: Record<FrameKey, FrameBasis> = {
    face_box: { rule: faceBox.note === null ? `the box of ${faceBox.parts[0]}, the face part` : "derived from the head run's hair and neck by the measured ratios (the first note)", parts: faceBox.parts },
    eye_axis: eyes.size === 2 ? { rule: "half way between the centres of the two eyewhites' boxes", parts: eyeParts } : { rule: 'the centre x of the face box (there are not two eyewhites)', parts: faceBox.parts },
    eye_line: eyes.size > 0 ? { rule: "the mean y of the eyewhites' box centres", parts: eyeParts } : { rule: 'half way down the face box (no eyewhite)', parts: faceBox.parts },
    figure: { rule: "the first and last rows holding any layered part's pixel", parts: P.layered().map((p) => p.name) },
    torso: { rule: `per row, the leftmost and rightmost pixel of the layers tagged ${TORSO_TAGS.join(', ')}`, parts: torsoParts.map((p) => p.name) },
  };
  // A joint as the file declared it, for the record.
  const jointRef = (n: KeypointName): BasisJoint => {
    const j = (joints as RigJoints).joints[n];
    return { name: n, state: j.state, listed: j.listed, score: j.score, at: j.at as [number, number] };
  };
  const chin = fy0 + fh;
  const head: [number, number] = [axis, fy0 + 0.88 * fh];
  const neckp = P.headFirst('neck');
  let neckY = neckp.length > 0 ? (chin + neckp[0].y + neckp[0].h) / 2 : chin + 0.12 * fh;
  // Issue #75: an observed neck joint is the neck bone, used as given; the
  // rule's y is replaced by the joint's everywhere the rules read the neck.
  const at = (n: KeypointName): [number, number] | null => (joints === undefined ? null : joints.joints[n].at);
  const neckRule = neckp.length > 0 ? `half way from the chin to the bottom of ${neckp[0].name}, on the eye axis` : '0.12 face heights below the chin, on the eye axis';
  const neckJ = at('neck');
  let neckAt: [number, number] = [axis, neckY];
  let neckWhy =
    neckp.length > 0
      ? placement('ratio', `half way from the chin (the face box's bottom) to the bottom of ${neckp[0].name}, on the eye axis`, { parts: [neckp[0].name], frame: ['face_box', 'eye_axis'], constants: [konst('share_chin_to_neck_bottom', 0.5)] })
      : placement('ratio', "0.12 face heights below the chin (the face box's bottom), on the eye axis", { frame: ['face_box', 'eye_axis'], constants: [konst('face_heights_below_chin', 0.12)], fallback: 'no neck part' });
  if (neckJ !== null) {
    neckAt = neckJ;
    neckY = neckJ[1];
    neckWhy = placement('joint', `the neck joint, ${usedAs((joints as RigJoints).joints.neck)}`, { joints: [jointRef('neck')] });
  }
  const bw = P.byTag('bottomwear');
  const tw = P.byTag('topwear');
  const { top: ftop, bot: fbot } = figureExtent(P);
  if (ftop === undefined || fbot === undefined) {
    refuseIfAny([{
      code: 'PARTS_FIELD_TYPE', object: 'layered figure',
      detail: 'has no opaque pixels in the layered part rasters; figure placement requires at least one opaque pixel',
    }]);
  }
  const torso = torsoRows(P);
  const shoulders = shoulderOf(torso, neckY, fh);
  let hip: [number, number];
  let hipRule = '';
  let hipWhy: Placement;
  const rHipJ = at('r_hip');
  const lHipJ = at('l_hip');
  const hipFromJoints = rHipJ !== null && lHipJ !== null;
  if (rHipJ !== null && lHipJ !== null) {
    hip = [(rHipJ[0] + lHipJ[0]) / 2, (rHipJ[1] + lHipJ[1]) / 2];
    hipWhy = placement('joint', 'the midpoint of the r_hip and l_hip joints — a point between two joints, not a joint', { joints: [jointRef('r_hip'), jointRef('l_hip')] });
  } else if (bw.length > 0 && bw[0].y + 0.14 * fh >= ftop + HIP_MIN_FRACTION * (fbot - ftop)) {
    hip = [bw[0].x + bw[0].w / 2, bw[0].y + 0.14 * fh];
    hipRule = `the top of ${bw[0].name} (bottomwear) + 0.14 face heights`;
    hipWhy = placement('ratio', `the top of ${bw[0].name} (bottomwear) + 0.14 face heights, at the centre x of its box`, { parts: [bw[0].name], frame: ['face_box'], constants: [konst('face_heights_below_top', 0.14)] });
  } else {
    if (bw.length > 0) {
      // A long under-robe starts at the collar: its top edge is not the waist.
      const limit = ftop + HIP_MIN_FRACTION * (fbot - ftop);
      notes.push(
        `hip: ${bw[0].name} (${bw[0].from}) starts at y=${bw[0].y}, so its top + 0.14 face heights (y=${pyFixed(bw[0].y + 0.14 * fh, 0)}) is above ${HIP_MIN_FRACTION} of the figure height (y=${pyFixed(limit, 0)}, figure y ${ftop}..${fbot}): its top edge is not the waist`,
      );
    }
    const waist = shoulders === null ? null : waistOf(torso, shoulders, ftop + 0.5 * (fbot - ftop));
    if (shoulders !== null && waist !== null) {
      hip = [waist.cx, waist.y + 0.14 * fh];
      hipRule = 'the waist (the narrowest torso row) + 0.14 face heights';
      hipWhy = placement('ratio', "the waist — the narrowest torso row from the shoulder line (the widest torso row within one face height below the neck) down to the figure's middle — + 0.14 face heights, at that row's centre x", {
        bones: ['neck'],
        frame: ['torso', 'figure', 'face_box'],
        constants: [konst('face_heights_below_waist', 0.14), konst('waist_max_of_shoulders', WAIST_MAX_OF_SHOULDERS)],
      });
      notes.push(`hip from the waist: silhouette narrowest at y=${waist.y} (width ${waist.width} px, shoulders ${shoulders.width} px at y=${shoulders.y}), hip 0.14 face heights below it`);
    } else if (bw.length === 0) {
      hip = [axis, ftop + 0.32 * (fbot - ftop)];
      hipRule = '0.32 of the figure height, on the eye axis (no bottomwear; no waist found)';
      hipWhy = placement('ratio', '0.32 of the figure height below its top row, on the eye axis', { frame: ['figure', 'eye_axis'], constants: [konst('of_figure_height', 0.32)], fallback: 'no bottomwear part' });
      notes.push('no bottomwear: hip from 0.32 of figure height');
    } else {
      hip = [axis, ftop + 0.32 * (fbot - ftop)];
      hipRule = '0.32 of the figure height, on the eye axis (no waist found)';
      hipWhy = placement('ratio', '0.32 of the figure height below its top row, on the eye axis', { frame: ['figure', 'eye_axis'], constants: [konst('of_figure_height', 0.32)], fallback: 'no waist found' });
      const why =
        shoulders === null
          ? `no torso layer (${TORSO_TAGS.join(', ')}) in the shoulder band y ${pyFixed(neckY, 0)}..${pyFixed(neckY + fh, 0)}`
          : `the silhouette never narrows to ${WAIST_MAX_OF_SHOULDERS} of the shoulders (${shoulders.width} px at y=${shoulders.y}) above the figure's middle, y=${pyFixed(ftop + 0.5 * (fbot - ftop), 0)}`;
      notes.push(`hip from 0.32 of figure height (no waist found: ${why})`);
    }
  }
  // The chest keeps its rule, half way from the neck to the hip; when either
  // end is a joint the half way is taken along the line between them, not
  // down the screen, because the torso need not be upright.
  const chestAlong = neckJ !== null || hipFromJoints;
  const chest: [number, number] = chestAlong ? [(neckAt[0] + hip[0]) / 2, (neckAt[1] + hip[1]) / 2] : [hip[0], neckY + 0.5 * (hip[1] - neckY)];
  if (!hipFromJoints && bw.length === 0) {
    // Lint reads the rounded bone origins in the draft.
    const hipRow = rnd(hip)[1];
    const chestRow = rnd(chest)[1];
    const limit = ftop + HIP_MIN_FRACTION * (fbot - ftop);
    if (hip[1] <= neckY || hipRow <= chestRow || hipRow < limit) {
      refuseIfAny([{
        code: 'PROPOSE_HIP_PLACEMENT',
        object: 'bone "hip"',
        detail: `${hipRule} put hip at y=${hip[1]} and neck is at y=${neckY}; the draft rounds hip to y=${hipRow} and chest to y=${chestRow}. The hip must be below the neck and draft chest, with a draft y of at least ${limit} (${HIP_MIN_FRACTION} of the figure height). Give --keypoints with hip joints, or a bottomwear part`,
      }]);
    }
  }
  // Issue #243: on that same line, neck -> hip, the trunk parts' fixed segments are laid too (neck, topwear,
  // bottomwear; {@link trunkSegments}), not down the screen through the bones' x. Without a joint at either end,
  // today's verticals; with the two ends on one point the line has no direction, and a note says the verticals stay.
  const trunk = chestAlong ? trunkLineOf(neckAt, hip) : null;
  if (chestAlong && trunk === null) {
    notes.push(`trunk segments: neck and hip are one point, ${fmtAt(hip)}, so neck -> hip declares no line; the trunk parts' segments are drafted down the screen, as without keypoints`);
  }
  return {
    fx0, fw, fh, ew, eyes, axis, eyeY, frame, jointRef, at, chin, head, neckY, neckAt, neckRule, neckWhy,
    bw, tw, shoulders, hip, hipRule, hipWhy, chestAlong, chest, trunk,
  };
}
