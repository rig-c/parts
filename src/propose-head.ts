import { type BoneEntry, type Point } from './config.ts';
import { eyeLineDegrees, type FrameFeature, type HeadAxes, headFrame, type HeadFrame } from './headframe.ts';
import { type PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { type Mask, type Raster } from './raster/types.ts';
import { pyFixed } from './pyfmt.ts';
import { fmtAt } from './propose-joints.ts';
import type { PartSet } from './propose.ts';

// ---------------------------------------------------------------------------
// the lash that carries the crease (issue #26)
// ---------------------------------------------------------------------------

/**
 * A lash reaching more than this share of its own height above its eyewhite's
 * top is noted. Measured on the two public examples: their four lashes reach
 * 4-6 px above the eyewhite, 17-26 % of their height (demo 26 % / 17 %,
 * sample 18 % / 23 %), which is the lash line itself. The bar sits above that
 * with a 9-point margin; the character issue #26 reported is not in this tree,
 * so no figure of its crease is quoted here.
 */
export const LASH_ABOVE_SHARE_BAR = 0.35;

/**
 * A lash more than this many times the height of its pair is noted. The two
 * public examples' pairs are 24 / 23 px (1.04) and 22 / 22 px (1.00); the
 * pair issue #26 reported, 36x24 against 30x17, is 24 / 17 px (1.41).
 */
export const LASH_PAIR_RATIO_BAR = 1.2;

function pct(v: number): string {
  return `${Math.round(v * 100)} %`;
}

/**
 * The frontal reference the pitch proportions are written beside (issue #250):
 * each figure's range, `[min, max]`, over three drawn faces that face front —
 * `demo` and `scarf` as built here, and the seated character of
 * https://github.com/rig-c/trailer (its `inputs/`, assembled by this port at
 * the same plan) — read by {@link headFrame} with a `nose` part added to each
 * plan, which `assemble --propose-plan` never proposes (the reference's rule):
 * where the nose sits along eye midpoint -> mouth, demo 0.474, scarf 0.564,
 * trailer 0.630; the stem against the bar, demo 0.629, scarf 0.675, trailer
 * 0.510 (each on the eye bones `propose` writes). A drawn face does not carry a human face's ratios (the eyes are
 * larger and lower, the nose a dot), so no published human model's are used.
 *
 * The turn is not written (issue #250): on a face painted three-quarter
 * toward image left, the stem via the nose (skew −45.9 degrees, frontal
 * −8.2 to 0.8) and via the mouth (−11.1, frontal −5.3 to 3.6) and the face's
 * halves (image-left over image-right 0.681, frontal 0.839 to 1.032) all read
 * it beyond the frontal range on the turned side, but the eyewhites' widths
 * (0.913) read it inside the frontal range (0.898 to 1.000) — the trailer
 * character, facing front, reads more turned by that figure than the turned
 * face. Three readings that do not agree in order are not reported as one.
 */
export const FRONTAL_REFERENCE = {
  faces: ['demo', 'scarf', 'the rig-c/trailer character'],
  noseAlongStem: [0.474, 0.63],
  stemOverBar: [0.51, 0.675],
} as const;

/** The centroid of a part's biggest 8-connected blob — the mouth bone's rule — or why it has none. */
function blobPoint(P: PartSet, tag: string): FrameFeature {
  const ps = P.headFirst(tag);
  if (ps.length === 0) return { missing: `no part tagged ${tag}` };
  const cc = connectedComponents(P.alpha(ps[0]), 8);
  if (cc.count < 2) return { missing: `${ps[0].name} (${tag}) has no opaque pixel` };
  let best = 1;
  for (let i = 2; i < cc.count; i++) if (cc.stats[i].area > cc.stats[best].area) best = i;
  return { part: ps[0].name, at: [cc.stats[best].cx, cc.stats[best].cy] };
}

/**
 * The head's roll as the hair chains and their lint read it (issue #249):
 * {@link eyeLineDegrees} on the origins of the single bones `eye_r` and
 * `eye_l` as `bones` writes them — the one derivation of the roll, the one
 * {@link headFrameNotes} prints and the rig turns the face bones to. With no
 * such pair, or a pair in one column, why there is none.
 */
export function headRollOf(bones: readonly BoneEntry[], H: number): { degrees: number; eyes: [Point, Point] } | { none: string } {
  const at = (n: string): Point | null => {
    const e = bones.find((b) => 'name' in b && b.name === n);
    return e === undefined || 'chain' in e ? null : e.at;
  };
  const r = at('eye_r');
  const l = at('eye_l');
  if (r === null || l === null) return { none: `no single bone ${[r === null ? 'eye_r' : null, l === null ? 'eye_l' : null].filter((n) => n !== null).join(' or ')}, so there is no eye line to turn to` };
  if (r[0] === l[0]) return { none: `eye_r ${fmtAt(r)} and eye_l ${fmtAt(l)} share the column x = ${r[0]}, so the eye line has no left-to-right direction` };
  return { degrees: eyeLineDegrees(r, l, H), eyes: [r, l] };
}

/**
 * The px a fringe link of the template steps across its column, image-outward
 * (issue #249 keeps it; the reference's `dx`): `bang_r`'s first link 10 px
 * toward image-left, `bang_l`'s toward image-right, each tip 1.8 times that
 * from its root. It is the widest step across the column the fringe rule
 * writes in one link (the second steps 0.8 of it), so the off-lock LINT
 * ({@link lint}) allows a link this much drift across the head's down axis.
 */
export const FRINGE_STEP_PX = 10;

/**
 * The runs of `mask`'s art along a column of the head's frame (issue #249):
 * the column is the line through `foot` along the face's down axis, and the
 * pixels it reads are those inside the part's box whose centre lies within
 * half a pixel of that line. Ordered by the depth of their centre along the
 * down axis, two pixels whose centres are within sqrt(2) px in depth
 * (8-connected neighbours at most) are one run. Each run is `[start, end]`:
 * its first centre's depth less half a pixel and its last's plus half a
 * pixel — on the page's axes, exactly the top edge of its first row and the
 * bottom edge of its last. Shallowest first.
 */
export function columnRuns(mask: Mask, box: PartRecord, ax: HeadAxes, foot: readonly [number, number]): Array<[number, number]> {
  const ds: number[] = [];
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      if (mask.data[y * mask.width + x] !== 1) continue;
      const [a, d] = ax.of(foot, [x + 0.5, y + 0.5]);
      if (Math.abs(a) <= 0.5) ds.push(d);
    }
  }
  ds.sort((p, q) => p - q);
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < ds.length; i++) {
    if (i === 0 || ds[i] - ds[i - 1] > Math.SQRT2) runs.push([ds[i] - 0.5, ds[i] + 0.5]);
    else runs[runs.length - 1][1] = ds[i] + 0.5;
  }
  return runs;
}

/**
 * The depth along the face's down axis at which the column through `foot`
 * enters the part's box (issue #249): on the page's axes, the box's top row
 * less the foot's y, which is where the reference rooted the fringe. A column
 * that misses the box enters it nowhere, and its corners' least depth stands
 * in.
 */
export function boxEntry(box: PartRecord, ax: HeadAxes, foot: readonly [number, number]): number {
  const o = ax.at(foot, 0, 0);
  const one = ax.at(foot, 0, 1);
  const n: [number, number] = [one[0] - o[0], one[1] - o[1]];
  const corners = (): number => Math.min(...[[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map((c) => ax.of(foot, [c[0], c[1]])[1]));
  let lo = -Infinity;
  let hi = Infinity;
  for (const [k, a, b] of [
    [0, box.x, box.x + box.w],
    [1, box.y, box.y + box.h],
  ] as const) {
    if (n[k] === 0) {
      if (o[k] < a || o[k] > b) return corners();
      continue;
    }
    const t0 = (a - o[k]) / n[k];
    const t1 = (b - o[k]) / n[k];
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo <= hi ? lo : corners();
}

/** `[min, max]` as `a..b` at 3 places. */
function refRange(r: readonly [number, number] | readonly number[]): string {
  return `${pyFixed(r[0], 3)}..${pyFixed(r[1], 3)}`;
}

/**
 * The head frame's notes (issue #250): the bar through the eye bones'
 * origins as `bones` writes them, its roll, the eye midpoint and the
 * inter-eye distance; then the pitch proportions beside their frontal
 * reference ({@link FRONTAL_REFERENCE}). The turn is read by
 * {@link headFrame} but not written (the reference says why). A figure whose
 * part is missing is named, never estimated.
 * With no pair of eye bones there is no bar, and one note says why.
 */
export function headFrameNotes(P: PartSet, bones: readonly BoneEntry[]): string[] {
  const at = (n: string): Point | null => {
    const e = bones.find((b) => 'name' in b && b.name === n);
    return e === undefined || 'chain' in e ? null : e.at;
  };
  const r = at('eye_r');
  const l = at('eye_l');
  if (r === null || l === null) {
    const missing = [r === null ? 'eye_r' : null, l === null ? 'eye_l' : null].filter((n) => n !== null).join(' and ');
    return [`head frame: not read — no ${missing} bone (an eye bone comes only from an eyewhite), so there is no bar to read the roll, the turn or the pitch against`];
  }
  if (r[0] === l[0]) return [`head frame: not read — eye_r ${fmtAt(r)} and eye_l ${fmtAt(l)} share the column x = ${r[0]}, so the bar has no left-to-right direction`];
  const ew = (['eyewhite-r', 'eyewhite-l'] as const).map((t, i) => {
    const p = P.byTag(t)[0];
    return { part: p.name, mask: P.alpha(p), eye: i === 0 ? r : l };
  });
  const facePart = P.headFirst('face')[0];
  const hf: HeadFrame = headFrame([r, l], P.H, { nose: blobPoint(P, 'nose'), mouth: blobPoint(P, 'mouth') }, ew, facePart === undefined ? { missing: 'no part tagged face' } : { part: facePart.name, mask: P.alpha(facePart) });
  const f3 = (v: number): string => pyFixed(v, 3);
  const [el, er] = hf.eyes;
  const bar =
    `head frame: the bar runs through ${el === l ? 'eye_l' : 'eye_r'} ${fmtAt(el)} and ${er === l ? 'eye_l' : 'eye_r'} ${fmtAt(er)}, the eye bones' origins, ${f3(hf.bar)} px; ` +
    `roll ${f3(hf.roll)} degrees (Spine's, counter-clockwise) — the line the rig turns the face bones to and declares as invariants.axes; eye midpoint ${fmtAt(hf.mid)}`;
  const ref = FRONTAL_REFERENCE;
  const nose = hf.nose;
  const mouth = hf.mouth;
  const pitch =
    `head pitch: the nose sits ${hf.noseAlongStem === null ? `— (not read: ${'missing' in nose ? nose.missing : 'missing' in mouth ? mouth.missing : 'the mouth sits on the bar'})` : f3(hf.noseAlongStem)} of the way from the eye midpoint to the mouth (frontal ${refRange(ref.noseAlongStem)}); ` +
    `the stem, eye midpoint -> mouth, is ${'missing' in mouth ? `— (not read: ${mouth.missing})` : `${f3(mouth.down)} of the bar`} (frontal ${refRange(ref.stemOverBar)}); frontal ranges read on ${ref.faces.join(', ')}; the turn is not reported (src/propose.ts FRONTAL_REFERENCE says why)`;
  return [bar, pitch];
}

/**
 * The blink squashes each eye's parts about the eye bone, so anything painted
 * into the eyelash layer above the lid — a double-eyelid crease — is squashed
 * with it. A lash that reaches far above its eyewhite, or is much taller than
 * its pair, is noted; when some row between its top and the eyewhite's top
 * carries no art across the lash's whole width, the rows above the lowest such
 * row are proposed as a still piece (`motion.blink.still`) on the eye bone's
 * parent, `head`. The cut must be a clear row because the rig stage refuses
 * any other (`RIG_STILL_ROW_CLEAR`).
 */
export function lashStills(P: PartSet, ew: Record<'r' | 'l', PartRecord | null>, notes: string[]): Record<string, { row: number; bone: string }> {
  const out: Record<string, { row: number; bone: string }> = {};
  const lash: Record<'r' | 'l', PartRecord | null> = { r: P.byTag('eyelash-r')[0] ?? null, l: P.byTag('eyelash-l')[0] ?? null };
  for (const s of ['r', 'l'] as const) {
    const la = lash[s];
    const eye = ew[s];
    if (la === null || eye === null) continue;
    const pair = lash[s === 'r' ? 'l' : 'r'];
    const above = eye.y - la.y;
    const share = above / la.h;
    const ratio = pair === null ? null : la.h / pair.h;
    const tall = share > LASH_ABOVE_SHARE_BAR;
    const odd = ratio !== null && ratio > LASH_PAIR_RATIO_BAR;
    if (!tall && !odd) continue;
    const im = P.images.get(la.name) as Raster;
    let row: number | null = null;
    for (let y = eye.y - 1; y > la.y && row === null; y--) {
      const r = y - la.y;
      if (r >= la.h) continue;
      let clear = true;
      for (let x = 0; x < la.w && clear; x++) if (im.data[(r * la.w + x) * 4 + 3] > 0) clear = false;
      if (clear) row = y;
    }
    const why = [
      `reaches ${above} px above ${eye.name}'s top, ${pct(share)} of its ${la.h} px height (noted above ${pct(LASH_ABOVE_SHARE_BAR)})`,
      ...(pair === null || ratio === null ? [] : [`is ${pyFixed(ratio, 2)}x the height of ${pair.name}, ${pair.h} px (noted above ${pyFixed(LASH_PAIR_RATIO_BAR, 2)}x)`]),
    ].join(' and ');
    if (row !== null) {
      out[la.name] = { row, bone: 'head' };
      notes.push(`${la.name} (${la.from}) ${why}: the blink would squash whatever is painted there, a crease included — rows above ${row} (a row with no art) split off as ${la.name}_still on head (motion.blink.still), which the blink does not move`);
    } else {
      notes.push(
        `${la.name} (${la.from}) ${why}: the blink squashes whatever is painted there, a crease included — no row between its top and the lid is clear across its width, so it is not split; if a crease is painted in, clear a row between it and the lash line and set motion.blink.still by hand`,
      );
    }
  }
  return out;
}
