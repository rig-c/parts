import type { SupportDomain } from './coincide.ts';
import type { Cut, Patch, PlanEntry } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { Mask, Raster } from './raster/types.ts';
import { drawOrder, pixelsInPolygon, underBox } from './assemble-cuts.ts';
import type { Frame } from './assemble-geometry.ts';

export const showCutUnder = (u: Cut['under']): string => typeof u === 'object' && u !== null ? `{"plate": ${JSON.stringify(u.plate)}}` : String(u);

/** Check the resolved cuts together so overlaps, under images and draw order
 * refer to the same masks and slots the stage will consume. */
export function checkCuts(frame: Frame, plan: readonly PlanEntry[], patches: readonly Patch[], cuts: readonly Cut[], unders: readonly (Raster | null)[]) {
  const { W, H } = frame;
  // Patches are checked against the rig before any pixel work, like the plan.
  const patchProblems: Problem[] = [];
  patches.forEach((q, i) => {
    const b = q?.box;
    const validBox = Array.isArray(b) && b.length === 4 && [0, 1, 2, 3].every((k) => Object.hasOwn(b, k) && typeof b[k] === 'number' && Number.isFinite(b[k]));
    if (!validBox) {
      patchProblems.push({
        code: 'ASSEMBLE_PATCH_BOX_INSIDE',
        object: `config.assemble.patches[${i}] (patch "${q?.name ?? ''}")`,
        detail: `box is ${JSON.stringify(b)}; four finite coordinates inside the ${W}x${H} rig are required`,
      });
      return;
    }
    const [bx0, by0, bx1, by1] = b;
    if (bx0 < 0 || by0 < 0 || bx1 <= bx0 || by1 <= by0 || bx1 > W || by1 > H) {
      patchProblems.push({
        code: 'ASSEMBLE_PATCH_BOX_INSIDE',
        object: `config.assemble.patches[${i}] (patch "${q.name}")`,
        detail: `box is [${q.box.join(', ')}]; the rig is ${W}x${H} (the painting times rig_scale ${frame.S}), so x1 <= ${W} and y1 <= ${H} are required — the box is in rig pixels, x1 and y1 exclusive`,
      });
    }
  });
  // Cuts too: a polygon past the rig is in some other space (source pixels,
  // most likely), and two cuts of one part that share a pixel would give it
  // to both. Every pair is named.
  const validPolys = cuts.map((q) => {
    if (!Array.isArray(q.polygon) || q.polygon.length === 0) return false;
    for (let k = 0; k < q.polygon.length; k++) {
      if (!Object.hasOwn(q.polygon, k)) return false;
      const pt = q.polygon[k];
      if (!Array.isArray(pt) || pt.length !== 2 || !Object.hasOwn(pt, 0) || !Object.hasOwn(pt, 1)) return false;
      if (typeof pt[0] !== 'number' || typeof pt[1] !== 'number' || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return false;
    }
    return true;
  });
  const cutMasks = cuts.map((q, i) => (validPolys[i] ? pixelsInPolygon(q.polygon, W, H) : { width: W, height: H, data: new Uint8Array(W * H) }));
  const supportDomains: SupportDomain[] = cuts.map((cut, i) => ({ part: cut.into,
    mask: { width: W, height: H, data: cutMasks[i].data.slice() },
    provenance: { kind: 'cut-polygon', entry: `config.assemble.cuts[${i}].polygon` } }));
  cuts.forEach((q, i) => {
    if (!validPolys[i]) {
      patchProblems.push({
        code: 'ASSEMBLE_CUT_INSIDE',
        object: `config.assemble.cuts[${i}] (part "${q.into}")`,
        detail: `polygon contains a missing, sparse, or non-finite coordinate; finite [x, y] pairs inside the ${W}x${H} rig are required`,
      });
      return;
    }
    const out = q.polygon.filter(([x, y]) => x < 0 || y < 0 || x > W || y > H);
    if (out.length > 0) {
      patchProblems.push({
        code: 'ASSEMBLE_CUT_INSIDE',
        object: `config.assemble.cuts[${i}] (part "${q.into}")`,
        detail: `polygon point(s) ${out.map(([x, y]) => `[${x}, ${y}]`).join(', ')} lie past the ${W}x${H} rig (the painting times rig_scale ${frame.S}); x <= ${W} and y <= ${H} are required — the polygon is in rig pixels, the space of parts.json`,
      });
    }
    for (let j = 0; j < i; j++) {
      if (cuts[j].from !== q.from) continue;
      let shared = 0;
      let first = -1;
      for (let p = 0; p < W * H; p++) {
        if (cutMasks[i].data[p] === 1 && cutMasks[j].data[p] === 1) {
          shared++;
          if (first < 0) first = p;
        }
      }
      if (shared > 0) {
        patchProblems.push({
          code: 'ASSEMBLE_CUT_OVERLAP',
          object: `config.assemble.cuts[${i}] (part "${q.into}")`,
          detail: `shares ${shared} rig pixel(s) with cuts[${j}] (part "${cuts[j].into}"), the first at ${first % W},${Math.floor(first / W)}; both cut "${q.from}", and a pixel goes to one part — polygons of one part that do not overlap are required`,
        });
      }
    }
  });
  // A cut's under image (issue #193), before any pixel work too: it must have
  // been read, be exactly the polygon's bounding box, and the piece must be
  // drawn in front of the part it fills — drawn behind, the fill would hide
  // the piece where it was painted.
  const order0 = drawOrder(
    plan.map((e) => e[0]),
    patches,
    cuts,
  );
  cuts.forEach((q, i) => {
    if (q.under === undefined) {
      // Issue #360: under_fill says how an under fills; a cut with no under (no file, no hidden-art layer) has nothing it could say it of.
      if (q.under_fill !== undefined) {
        patchProblems.push({
          code: 'ASSEMBLE_UNDER_FILL_SOURCE',
          object: `config.assemble.cuts[${i}].under_fill (part "${q.into}")`,
          detail: `is "${q.under_fill}", and the cut has no under: it names no under file and "${q.from}" has no hidden-art layer; under_fill says how an under fills the pixels the cut removed, so one is required — name under, or drop under_fill`,
        });
      }
      return;
    }
    const object = `config.assemble.cuts[${i}].under (part "${q.into}")`;
    const u = unders[i];
    if (u === null) {
      patchProblems.push({ code: 'ASSEMBLE_UNDER_PRESENT', object, detail: `names ${showCutUnder(q.under)}, and no image was handed to the stage for it; the decoded PNG is required (a caller of assemble() reads the file)` });
      return;
    }
    const box = underBox(q.polygon);
    const validData = u.data instanceof Uint8ClampedArray && u.data.length === u.width * u.height * 4;
    if (!Number.isSafeInteger(u.width) || !Number.isSafeInteger(u.height) || u.width !== box.w || u.height !== box.h || !validData) {
      patchProblems.push({
        code: 'ASSEMBLE_UNDER_SIZE',
        object,
        detail: `${showCutUnder(q.under)} is ${u.width}x${u.height}${validData ? '' : ` with ${u.data?.length} bytes`}; the polygon's bounding box is ${box.w}x${box.h} at ${box.x0},${box.y0} (least and greatest polygon x and y, in rig pixels), and an image of exactly that size${validData ? '' : ' with four RGBA bytes per pixel'} is required — its pixel (i, j) is rig pixel (${box.x0} + i, ${box.y0} + j)`,
      });
    }
    const at = order0.findIndex((d) => 'cut' in d && d.cut === i);
    const base = order0.findIndex((d) => 'plan' in d && plan[d.plan][0] === q.from);
    if (at < base) {
      patchProblems.push({
        code: 'ASSEMBLE_UNDER_DRAW',
        object: `config.assemble.cuts[${i}].draw (part "${q.into}")`,
        detail: `is ${JSON.stringify(q.draw)}, which draws "${q.into}" behind "${q.from}"; with under, "${q.from}" is filled where the piece was painted and would hide it, so a draw in front of "${q.from}" is required — "front", or {"before": "<the plan part after ${q.from}>"} to keep the setup pose`,
      });
    }
  });
  refuseIfAny(patchProblems);

  return { cutMasks, supportDomains, order0 };
}

/** Direct callers can bypass the config reader. Validate before walking a
 * box, where an out-of-row x would otherwise read the next scanline. */
export function checkPatchPixels(patch: Patch, source: Raster, silhouette: Mask | null): void {
  if (!patch || !Object.hasOwn(patch, 'name') || typeof patch.name !== 'string' || !patch.name ||
      !Object.hasOwn(patch, 'alpha') || (patch.alpha !== 'box' && patch.alpha !== 'silhouette')) {
    throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: 'patch', detail: `got name ${typeof patch?.name}, alpha ${typeof patch?.alpha}; require own non-empty name and alpha "box" or "silhouette"` }]);
  }
  const object = `patch "${patch.name}"`;
  const { width: w, height: h, data } = source ?? {};
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 ||
      !(data instanceof Uint8ClampedArray) || data.length !== w * h * 4) {
    throw new PartsError([{ code: 'ASSEMBLE_RIG_SIZE', object, detail: `source is ${w}x${h} with ${data?.length} bytes; require positive integer dimensions and four RGBA bytes per pixel` }]);
  }
  const b = patch.box;
  if (!Object.hasOwn(patch, 'box') || !Array.isArray(b) || b.length !== 4 ||
      ![0, 1, 2, 3].every(i => Object.hasOwn(b, i) && Number.isSafeInteger(b[i])) ||
      b[0] < 0 || b[1] < 0 || b[2] <= b[0] || b[3] <= b[1] || b[2] > w || b[3] > h) {
    throw new PartsError([{ code: 'ASSEMBLE_PATCH_BOX_INSIDE', object, detail: `got ${Array.isArray(b) ? '[' + b.slice(0, 5).join(', ') + ']' : typeof b}; require four integers defining a non-empty box inside ${w}x${h}` }]);
  }
  if (patch.alpha === 'silhouette' && silhouette !== null &&
      (silhouette?.width !== w || silhouette.height !== h || !(silhouette.data instanceof Uint8Array) || silhouette.data.length !== w * h)) {
    throw new PartsError([{ code: 'ASSEMBLE_RIG_SIZE', object, detail: `silhouette is ${silhouette?.width}x${silhouette?.height} with ${silhouette?.data?.length} bytes; require ${w}x${h} with one byte per pixel` }]);
  }
}
