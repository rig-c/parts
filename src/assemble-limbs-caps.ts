import type { AssemblyLimb } from './assembly-reading.ts';
import { shiftedAt } from './assemble-limbs-bands.ts';
import type { SplitLimbSegments } from './assemble-limbs-segments.ts';
import { CAP_FROM_IMAGE, CAP_FROM_LAYER, CAP_FROM_LOWER, CAP_FROM_LOWER_KEPT, CAP_FROM_UPPER, type CapFrom } from './assemble-ownership-cap-ledger.ts';
import type { Built, LimbPart } from './assemble-ownership-model.ts';
import { refuseIfAny, type Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import { capBox, coveredRadius, featherWeight, halfWidthAbout, inDisc, jointOffsets, limbRun, nearestOnLine, offLineFigure, pastJoint, type JointLine } from './limbs-geometry.ts';
import type { CapRecord } from './parts.ts';
import type { PartVisibility } from './partvisibility.ts';
import { AUTOMATIC_WRITERS as AW, rgbaEqual } from './provenance.ts';
import { newMask, newRaster, type Raster } from './raster/types.ts';
import { pyRound } from './round.ts';

export function fillLimbCaps(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  names: readonly string[],
  parts: LimbPart[],
  { lines, cutLines, placements, owners, rasters, regions, pieces, counts }: SplitLimbSegments,
  caps: ReadonlyMap<string, Raster>,
  W: number,
  H: number,
  builtOf: (name: string) => Built | null,
  hiddenOf: (part: string) => HiddenArt | null,
  readHidden: (layer: string, by: string) => void,
  emptyTargets?: ReadonlySet<string>,
  visibility?: PartVisibility,
): Array<CapFrom | null> {
  const problems: Problem[] = [];
  // One provenance ledger per cap for later ownership and set exclusion (issue #603).
  const capFrom: Array<CapFrom | null> = parts.map(() => null);
  // The caps, after every part is split, so a cap reads the limb's art in the layer as the painting has it.
  for (const l of names) {
    const segs = limbs[l].segments;
    segs.forEach((sg, k) => {
      if (k === 0) return;
      const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const li = names.indexOf(l);
      const upFrom = segs[k - 1].from;
      const art = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && owners.get(src)?.[p] === li && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const sharedArt = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const hasCoverSplit = names.some((other) => other !== l && limbs[other].split !== undefined && limbs[other].segments.some((osg) => osg.from === upFrom || osg.from === sg.from));
      const object = `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}", part "${sg.part}")`;
      const run = limbRun(line, art, [0, 0, W - 1, H - 1]) ?? (hasCoverSplit ? limbRun(line, sharedArt, [0, 0, W - 1, H - 1]) : null);
      if (run === null && emptyTargets?.has(sg.part)) return;
      if (run === null) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on none of the limb's art within 1 px along its joint line (${offLineFigure(nearestOnLine(line, art, [0, 0, W - 1, H - 1]))}), so the limb has no width there to size the cap by; a bone origin on the limb's art (alpha above ${OPAQUE_ALPHA_ABOVE}) is required — move the bone onto the joint`,
        });
        return;
      }
      // The width to 3 places (src/round.ts): a measured length, and a radius the line and the record print as read.
      const w3 = pyRound(run[1] - run[0] + 1, 3);
      // Issue #360: under cap_shape "disc" the radius is the half-width about the joint (src/limbs.ts), to 3 places as well.
      // Issue #579: cap_shape "ball" is that disc and its upper half, and its lower half too (below).
      const ball = sg.cap_shape === 'ball';
      const disc = sg.cap_shape === 'disc' || ball;
      const half = halfWidthAbout(run);
      if (disc && half <= 0) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on the edge of the limb's art along its joint line — the run of art reaches ${pyRound(run[1] + 0.5, 3)} px from it one way and ${pyRound(0.5 - run[0], 3)} px the other — so cap_shape "${String(sg.cap_shape)}" has no half-width about it; a bone origin inside the limb's art is required — move the bone onto the joint`,
        });
        return;
      }
      const radius = disc ? pyRound(half, 3) : w3 / 2;
      const box = capBox(line.at, radius);
      const at = parts.findIndex((q) => q.limb === l && q.segment === k);
      const upAt = parts.findIndex((q) => q.limb === l && q.segment === k - 1);
      const upper = rasters[upAt];
      if (sg.hybrid !== undefined) {
        // Geometry only: the band replaces the cap, and never reads hidden fill.
        parts[at].record.cap = { at: [...line.at], width: w3, radius, box, layer_px: 0, missing_px: 0 };
        return;
      }
      // Issue #359: the lower segment's part's hidden-art layer is its cap when the segment names no cap image; with one named, a refusal.
      const hidden = hiddenOf(sg.from);
      if (hidden !== null && sg.cap !== undefined) {
        problems.push({ code: 'ASSEMBLE_HIDDEN_ONE_SOURCE', object: `${object}.cap`, detail: `names ${sg.cap}, and "${sg.from}" also has the hidden-art layer ${hidden.layer}; one source of the cap's art is required — remove cap, or the hidden-art layer` });
        return;
      }
      const img = sg.cap === undefined ? (hidden === null ? null : boxOf(hidden.raster, box[0], box[1], box[2], box[3], visibility)) : (caps.get(`${l}/${k}`) ?? null);
      if (sg.cap !== undefined && img === null) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_PRESENT', object: `${object}.cap`, detail: `names ${sg.cap}, and no image was handed to the stage for it; the decoded PNG is required (a caller of assemble() reads the file)` });
        return;
      }
      if (img !== null && (img.width !== box[2] || img.height !== box[3])) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_SIZE',
          object: `${object}.cap`,
          detail: `${String(sg.cap)} is ${img.width}x${img.height}; the cap's box is ${box[2]}x${box[3]} at ${box[0]},${box[1]} (the pixels within ${radius} px of the joint, in rig pixels), and an image of exactly that size is required — its pixel (i, j) is rig pixel (${box[0]} + i, ${box[1]} + j)`,
        });
        return;
      }
      const lower = rasters[at];
      const capWrite = (p: number, data: Uint8ClampedArray, offset: number): void => {
        const ids = pieces[at].writers;
        if (ids !== undefined && !rgbaEqual(lower.data, p * 4, data, offset)) ids[p] = AW.limbCap;
      };
      const lowerSrc = builtOf(sg.from) as Built;
      // Issue #360 (cut_band): the cap's pixels are the disc's on the upper side of the cut, wherever it was placed.
      const cut = (cutLines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const placed = placements.get(`${l}/${k}`);
      const ownLower = owners.get(sg.from) as Int32Array;
      let layerPx = 0;
      let imagePx = 0;
      let upperPx = 0;
      let missing = 0;
      // Issue #557: the cap's shortfall by side of the limb's axis (left: across >= 0), and how much of it lies within
      // the half-width about the joint, the disc cap_shape "disc" would keep.
      let shortLeft = 0;
      let shortRight = 0;
      let shortInHalf = 0;
      // Issue #579: the ball's lower half — written from the image where the lower piece's pixel is transparent, kept
      // where the piece has a pixel, missing where neither gives one.
      let lowerPx = 0;
      let lowerKept = 0;
      let lowerMissing = 0;
      const from: CapFrom = { box, codes: new Uint8Array(Math.max(0, box[2]) * Math.max(0, box[3])) };
      const mark = (x: number, y: number, code: number): void => {
        from.codes[(y - box[1]) * box[2] + (x - box[0])] = code;
      };
      for (let y = Math.max(0, box[1]); y < Math.min(H, box[1] + box[3]); y++) {
        for (let x = Math.max(0, box[0]); x < Math.min(W, box[0] + box[2]); x++) {
          if (!inDisc(line.at, radius, x, y)) continue;
          const p = y * W + x;
          const u = img === null ? -1 : ((y - box[1]) * img.width + (x - box[0])) * 4;
          if (pastJoint(cut, x, y)) {
            if (!ball) continue;
            // Transparent is alpha 0, the reading the upper half's fill gives a layer's and the image's pixel: no pixel the
            // lower piece paints, however faint, changes.
            if (lower.data[p * 4 + 3] > 0) {
              lowerKept++;
              mark(x, y, CAP_FROM_LOWER_KEPT);
            } else if (img !== null && img.data[u + 3] > 0) {
              capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
              lowerPx++;
              mark(x, y, CAP_FROM_LOWER);
            } else {
              lowerMissing++;
              missing++;
              if (jointOffsets(line, x, y).across >= 0) shortLeft++;
              else shortRight++;
            }
            continue;
          }
          if (img !== null && img.data[u + 3] > 0) {
            capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
            imagePx++;
            mark(x, y, CAP_FROM_IMAGE);
          } else if (ownLower[p] === li && lowerSrc.r.data[p * 4 + 3] > 0) {
            capWrite(p, lowerSrc.r.data, p * 4);
            lower.data.set(lowerSrc.r.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, lowerSrc.r);
            layerPx++;
            mark(x, y, CAP_FROM_LAYER);
          } else if (upper.data[p * 4 + 3] > 0) {
            // Issue #360: the disc is filled from the art — the upper segment's, where the lower's layer has none.
            // Issue #557: under either shape — the half-disc too takes the neighbouring segment's pixels, so a cap is
            // short only where no layer of the limb gives a pixel.
            capWrite(p, upper.data, p * 4);
            lower.data.set(upper.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, upper);
            upperPx++;
            mark(x, y, CAP_FROM_UPPER);
          } else {
            missing++;
            if (jointOffsets(line, x, y).across >= 0) shortLeft++;
            else shortRight++;
            if (inDisc(line.at, half, x, y)) shortInHalf++;
          }
        }
      }
      if (img !== null && imagePx + lowerPx === 0 && hidden === null && !emptyTargets?.has(sg.part)) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_EMPTY',
          object: `${object}.cap`,
          detail: ball
            ? `${String(sg.cap)} gives none of the cap's pixels: it is transparent over the disc's upper half and over every pixel of its lower half where "${sg.part}"'s layer is transparent (cap_shape "ball", issue #579); an image that gives at least one is required — to keep the layer's cap, drop cap`
            : `${String(sg.cap)} is transparent over every one of the cap's pixels; an image that gives at least one is required — to keep the layer's cap, drop cap`,
        });
        return;
      }
      // Issue #360: under edge "feather", the upper piece fades out across the cap, over the lower's opaque pixels only.
      let featheredPx = 0;
      let band = 0;
      if (sg.edge === 'feather') {
        const upperRegion = regions[upAt];
        const upPiece = pieces[upAt];
        const featheredMask = (upPiece.feathered ??= newMask(W, H));
        band = pyRound(Math.max(0, coveredRadius(line.at, radius, (x, y) => x >= 0 && y >= 0 && x < W && y < H && lower.data[(y * W + x) * 4 + 3] === 255)), 3);
        const fb = capBox(line.at, band);
        for (let y = Math.max(0, fb[1]); y < Math.min(H, fb[1] + fb[3]); y++) {
          for (let x = Math.max(0, fb[0]); x < Math.min(W, fb[0] + fb[2]); x++) {
            if (band === 0 || !inDisc(line.at, band, x, y) || pastJoint(cut, x, y)) continue;
            const p = y * W + x;
            const ua = upper.data[p * 4 + 3];
            if (ua === 0) continue;
            const o = jointOffsets(line, x, y);
            const na = Math.floor(ua * featherWeight(band, o.along, o.across, placed?.offset ?? 0) + 0.5);
            if (na === ua) continue;
            if (na === 0) upper.data.fill(0, p * 4, p * 4 + 4);
            else upper.data[p * 4 + 3] = na;
            visibility?.forgetNative(upper, p);
            // Issue #444: a pixel the feather ramp fades to alpha <= OPAQUE_ALPHA_ABOVE is no longer opaque on the
            // upper piece (its opacity is carried by the lower segment's opaque cap beneath), so it leaves the upper
            // piece's region and its remaining ramp is marked feathered so pushBackFringe does not clear the fade.
            if (na <= OPAQUE_ALPHA_ABOVE) upperRegion.data[p] = 0;
            else featheredMask.data[p] = 1;
            if (upPiece.writers !== undefined) upPiece.writers[p] = AW.limbFeather;
            featheredPx++;
          }
        }
      }
      const cap: CapRecord = {
        at: [line.at[0], line.at[1]],
        width: w3,
        radius,
        box,
        layer_px: layerPx,
        ...(img === null ? {} : { image_px: imagePx }),
        ...(hidden === null ? {} : { image_layer: hidden.layer }),
        missing_px: missing,
        ...(missing === 0 ? {} : { short_px: { left: shortLeft, right: shortRight } }),
        ...(ball
          ? { shape: 'ball' as const, upper_px: upperPx, lower_px: lowerPx, lower_kept_px: lowerKept, lower_missing_px: lowerMissing }
          : disc
            ? { shape: 'disc' as const, upper_px: upperPx }
            : upperPx === 0
              ? {}
              : { upper_px: upperPx }),
        ...(sg.edge === 'feather' ? { edge: 'feather' as const, feather_radius: band, feathered_px: featheredPx } : {}),
        ...(placed === undefined
          ? {}
          : {
              cut_band: sg.cut_band as number,
              cut_offset: placed.offset,
              cut_at: shiftedAt(line, placed.offset),
              cut_crossed: placed.crossed,
              joint_crossed: placed.jointCrossed,
              band_px: placed.bandPx,
              ...(placed.strokeLumaMax === null ? {} : { stroke_luma_max: placed.strokeLumaMax }),
            }),
      };
      if (hidden !== null) readHidden(hidden.layer, `config.limbs.${l}.segments[${k}].cap (part "${sg.part}")`);
      parts[at].record.cap = cap;
      capFrom[at] = from;
      const c = counts.find((q) => q.of === sg.from);
      if (c !== undefined) c.joints.push({ limb: l, joint: String(sg.joint), part: sg.part, upper: segs[k - 1].part, cap, from: sg.from, upperFrom: upFrom, half: pyRound(half, 3), shortInHalf });
    });
  }
  refuseIfAny(problems);
  return capFrom;
}

/** A part's hidden art in rig space (issue #359): the layer's `<run>:<name>`, and the layer warped as its run's layers are. */
export interface HiddenArt {
  layer: string;
  raster: Raster;
}

/** Pixels over the box, transparent where the box reaches past the image. */
export function boxOf(r: Raster, x0: number, y0: number, w: number, h: number, visibility?: PartVisibility): Raster {
  const out = newRaster(w, h);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= r.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= r.width) continue;
      out.data.set(r.data.subarray((sy * r.width + sx) * 4, (sy * r.width + sx) * 4 + 4), (y * w + x) * 4);
      visibility?.copy(out, y * w + x, r, sy * r.width + sx);
    }
  }
  return out;
}
