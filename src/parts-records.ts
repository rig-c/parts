import { edgeLength } from './length.ts';

export function show(v: unknown): string {
  return v === undefined ? 'absent' : JSON.stringify(v);
}

/** The one part field that is a record of its own: a limb segment's provenance (issue #349), written only on one. */
export const LIMB_KEY = 'limb';
export const LIMB_KEYS = ['name', 'segment', 'of', 'bone', 'joint', 'range', 'cap', 'hybrid', 'band'] as const;
export const CAP_KEYS = [
  'at',
  'width',
  'radius',
  'box',
  'layer_px',
  'image_px',
  'image_layer',
  'missing_px',
  'short_px',
  'excluded_px',
  'shape',
  'upper_px',
  'lower_px',
  'lower_kept_px',
  'lower_missing_px',
  'edge',
  'feather_radius',
  'feathered_px',
  'cut_band',
  'cut_offset',
  'cut_at',
  'cut_crossed',
  'joint_crossed',
  'band_px',
  'stroke_luma_max',
] as const;
/** The cap keys only `cap_shape: "ball"` writes (issue #579). */
const BALL_KEYS = ['lower_px', 'lower_kept_px', 'lower_missing_px'] as const;
/** The cap keys only `cut_band` writes (issue #360, item 14). */
const CUT_KEYS = ['cut_offset', 'cut_at', 'cut_crossed', 'joint_crossed', 'band_px', 'stroke_luma_max'] as const;

export const SINGLE_RUN_PAD_KEYS = ['file_size', 'side', 'left', 'top'] as const;
export const RECOMPOSITE_KEYS = ['mean_abs', 'within_limit', 'within_share', 'error_limit', 'error_px', 'covered_alpha', 'uncovered_error_px', 'hole_count', 'holes_listed', 'holes'] as const;
const RECOMPOSITE_COUNTS = ['within_limit', 'error_limit', 'error_px', 'covered_alpha', 'uncovered_error_px', 'hole_count', 'holes_listed'] as const;
export const HOLE_KEYS = ['px', 'x', 'y', 'w', 'h', 'borders'] as const;
const BORDER_KEYS = ['part', 'px'] as const;

/** Same opt-in provenance rules on the base and a set; caps are already checked by the legacy set reader. */
export function checkLimbRecords(recordsRaw: unknown[], prefix: string, fail: (code: string, object: string, detail: string) => void, caps = true): void {
  {
    // A limb segment (issue #349) names its limb, its index, the part it was cut from, its bone, and below a joint the joint and its cap.
    for (const p of recordsRaw) {
      if (typeof p !== 'object' || p === null || Array.isArray(p) || !(LIMB_KEY in p)) continue;
      const r = p as Record<string, unknown>;
      const object = `${prefix}part "${String(r.name)}" field "${LIMB_KEY}"`;
      const l = r[LIMB_KEY];
      if (typeof l !== 'object' || l === null || Array.isArray(l)) {
        fail('PARTS_FIELD_TYPE', object, `is ${show(l)}; an object {name, segment, of, bone, joint?, cap?} is required`);
        continue;
      }
      const q = l as Record<string, unknown>;
      for (const k of Object.keys(q)) if (!(LIMB_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${object} key "${k}"`, `is not a limb field; known: ${LIMB_KEYS.join(', ')}`);
      for (const k of ['name', 'of', 'bone'] as const) if (!(typeof q[k] === 'string' && q[k] !== '')) fail('PARTS_FIELD_TYPE', `${object} "${k}"`, `is ${show(q[k])}; a non-empty string is required`);
      if (!isCount(q.segment)) fail('PARTS_FIELD_TYPE', `${object} "segment"`, `is ${show(q.segment)}; the segment's index, a non-negative integer, is required`);
      const below = isCount(q.segment) && q.segment > 0;
      if (below !== ('joint' in q) || below !== ('cap' in q || 'hybrid' in q || 'band' in q) || ['cap', 'hybrid', 'band'].filter((k) => k in q).length > 1) fail('PARTS_FIELD_PRESENT', object, `segment ${show(q.segment)} with${'joint' in q ? '' : 'out'} a joint and with${'cap' in q ? '' : 'out'} a cap; a segment below a joint requires its joint and exactly one of cap, hybrid, or band; the upper segment has neither`);
      if ('joint' in q && !(typeof q.joint === 'string' && q.joint !== '')) fail('PARTS_FIELD_TYPE', `${object} "joint"`, `is ${show(q.joint)}; the joint's name is required`);
      // Issue #360: a declared range rides below a joint only, and holds the loader's rule — two degrees, rest in it.
      if ('range' in q) {
        const r = q.range;
        if (!below) fail('PARTS_FIELD_PRESENT', `${object} "range"`, `is on segment ${show(q.segment)}; a range is the bend of a joint, so only a segment below one (index above 0) carries it`);
        else if (!(Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === 'number' && Number.isFinite(n)) && (r[0] as number) <= 0 && 0 <= (r[1] as number))) {
          fail('PARTS_FIELD_TYPE', `${object} "range"`, `is ${show(r)}; [min, max], two finite degrees from rest with min <= 0 <= max, is required — config.limbs' rule (CONFIG_LIMB_RANGE)`);
        }
      }
      for (const field of ['hybrid', 'band']) if (field in q) {
        const h = q[field];
        if (!below || typeof h !== 'object' || h === null || Array.isArray(h)) fail('PARTS_FIELD_TYPE', `${object} ${field}`, 'a band below a joint with {upper, width, at, axis} is required');
        else {
          const b = h as Record<string, unknown>;
          const pair = (v: unknown): v is number[] => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
          const keys = Object.keys(b).filter((k) => k !== 'measured_width').sort().join(',');
          if (keys !== (field === 'hybrid' ? 'at,axis,part,radius,upper,width' : 'at,axis,radius,upper,width') || (field === 'hybrid' && (typeof b.part !== 'string' || b.part === '')) || !(typeof b.radius === 'number' && Number.isFinite(b.radius) && b.radius > 0) || typeof b.upper !== 'string' || b.upper === '' || b.upper === q.bone || !(typeof b.width === 'number' && Number.isFinite(b.width) && b.width > 0) || !pair(b.at) || !pair(b.axis) || Math.abs(edgeLength(b.axis[0], b.axis[1]) - 1) > 1e-6 || (field === 'band' && 'range' in q)) fail('PARTS_FIELD_TYPE', `${object} ${field}`, `is ${show(h)}; distinct upper carrier, positive width, finite at, unit axis and no duplicate range are required`);
          if (Object.hasOwn(b, 'measured_width') && !(typeof b.measured_width === 'number' && Number.isFinite(b.measured_width))) {
            fail('PARTS_FIELD_TYPE', `${object} ${field}.measured_width`, `is ${show(b.measured_width)}; a finite centered source-run width is required`);
          }
        }
      }
      if (caps && 'cap' in q) checkCap(q.cap, `${object} "cap"`, fail);
    }
  }
  {
    const records = recordsRaw.filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p));
    for (const r of records) {
      const limb = r.limb;
      if (typeof limb !== 'object' || limb === null || Array.isArray(limb)) continue;
      const l = limb as Record<string, unknown>, h = l.hybrid;
      if (typeof l.band === 'object' && l.band !== null && !Array.isArray(l.band)) {
        const referring = records.filter((q) => {
          const ql = q.limb;
          if (typeof ql !== 'object' || ql === null || Array.isArray(ql)) return false;
          const qh = (ql as Record<string, unknown>).hybrid;
          return typeof qh === 'object' && qh !== null && !Array.isArray(qh) && (qh as Record<string, unknown>).part === r.name;
        });
        if (referring.length !== 1) fail('PARTS_HYBRID_PAIR', `${prefix}band "${String(r.name)}"`, `has ${referring.length} referring joints; exactly one matching rigid joint record is required — re-run assemble`);
      }
      if (typeof h !== 'object' || h === null || Array.isArray(h)) continue;
      const joint = h as Record<string, unknown>;
      const target = records.find((q) => q.name === joint.part);
      const record = (v: unknown): Record<string, unknown> | undefined => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
      const bl = record(target?.limb);
      const b = record(bl?.band);
      const same = b !== undefined && b.measured_width === joint.measured_width && ['upper', 'width', 'radius', 'at', 'axis'].every((k) => JSON.stringify(b[k]) === JSON.stringify(joint[k]));
      if (bl === undefined || bl.name !== l.name || bl.segment !== l.segment || bl.bone !== l.bone || bl.of !== l.of || bl.joint !== l.joint || !same) fail('PARTS_HYBRID_PAIR', `${prefix}part "${String(r.name)}" hybrid "${String(joint.part)}"`, 'requires its matching band on the same source, joint, carriers and measured geometry');
    }
  }

}

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * A limb segment's `cap` record (issue #349, with #360's disc, edge and band, #557's short_px and #579's ball): every key
 * a cap key, its fields of their kinds, and its counts consistent — one refusal naming `object` when any is not. A base
 * part's cap and a set record's cap (issue #620) are held to this one rule.
 */
export function checkCap(c: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  const co = typeof c === 'object' && c !== null && !Array.isArray(c) ? (c as Record<string, unknown>) : null;
  const pt = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  const ok =
    co !== null &&
    Object.keys(co).every((k) => (CAP_KEYS as readonly string[]).includes(k)) &&
    pt(co.at, 2) &&
    typeof co.width === 'number' &&
    typeof co.radius === 'number' &&
    pt(co.box, 4) &&
    isCount(co.layer_px) &&
    isCount(co.missing_px) &&
    (!('image_px' in co) || isCount(co.image_px)) &&
    (!('image_layer' in co) || ('image_px' in co && typeof co.image_layer === 'string' && co.image_layer !== '')) &&
    // Issue #360: a disc cap carries its count, a feathered edge its band and count, and neither carries them alone.
    ('shape' in co ? (co.shape === 'disc' || co.shape === 'ball') && isCount(co.upper_px) : !('upper_px' in co) || (isCount(co.upper_px) && co.upper_px > 0)) &&
    // Issue #579: a ball cap carries its lower half's three counts, its missing ones inside missing_px; no other cap carries them.
    (co.shape === 'ball'
      ? isCount(co.lower_px) && isCount(co.lower_kept_px) && isCount(co.lower_missing_px) && isCount(co.missing_px) && co.lower_missing_px <= co.missing_px
      : BALL_KEYS.every((k) => !(k in co))) &&
    // Issue #557: the shortfall by side, when written, adds up to the missing pixels, and is never written for none.
    (!('short_px' in co) || shortSides(co.short_px, co.missing_px)) &&
          // Issue #603: the pixels a set's exclusion took from the cap, written only when it took one.
          (!('excluded_px' in co) || (isCount(co.excluded_px) && co.excluded_px > 0)) &&
    ('edge' in co ? co.edge === 'feather' && typeof co.feather_radius === 'number' && Number.isFinite(co.feather_radius) && co.feather_radius >= 0 && isCount(co.feathered_px) : !('feather_radius' in co) && !('feathered_px' in co)) &&
    // Issue #360 (item 14): a placed cut carries its band, line and counts, the line inside the band; none of them rides alone.
    ('cut_band' in co
      ? isCount(co.cut_band) &&
        co.cut_band >= 1 &&
        Number.isInteger(co.cut_offset) &&
        Math.abs(co.cut_offset as number) <= co.cut_band &&
        pt(co.cut_at, 2) &&
        isCount(co.cut_crossed) &&
        isCount(co.joint_crossed) &&
        isCount(co.band_px) &&
        (co.cut_crossed as number) <= (co.joint_crossed as number) &&
        (!('stroke_luma_max' in co) || (isCount(co.stroke_luma_max) && co.stroke_luma_max <= 255))
      : CUT_KEYS.every((k) => !(k in co)));
  if (!ok) {
    fail(
      'PARTS_FIELD_TYPE',
      object,
      `is ${show(c)}; {at: [x, y], width, radius, box: [x, y, w, h], layer_px, image_px?, image_layer? (with image_px), missing_px, short_px? ({left, right}, adding up to missing_px, above 0), excluded_px? (above 0), shape? ("disc" or "ball", with upper_px; "ball" with lower_px, lower_kept_px and lower_missing_px, at most missing_px; without it upper_px? above 0), edge? ("feather", with feather_radius and feathered_px), cut_band? (with cut_offset inside the band, cut_at, cut_crossed at most joint_crossed, band_px, stroke_luma_max? 0..255)} is required`,
    );
  }
}
/** Issue #557: a cap's `short_px` — `{left, right}`, two counts and no other key, adding up to `missing`, above 0. */
function shortSides(v: unknown, missing: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).sort().join(',') === 'left,right' && isCount(o.left) && isCount(o.right) && o.left + o.right === missing && o.left + o.right > 0;
}

/**
 * The `single_run_pad` block (issue #366): every key known and present, each
 * an integer of its kind, and the block consistent with its definition and
 * with the rig — the margins are the centring of `file_size` on `side`
 * (`PARTS_SINGLE_RUN_PAD`, with the margins that centring gives), no side of
 * the file above `side`, and `rig_size` the file times `scale_rig_per_source`,
 * truncated, as `assemble` makes it. A record that disagrees would map a part
 * back to somewhere else in the file.
 */
export function checkSingleRunPad(r: unknown, path: string, size: [number, number] | null, scale: number | null, fail: (code: string, object: string, detail: string) => void): void {
  const at = `${path} field "single_run_pad"`;
  if (typeof r !== 'object' || r === null || Array.isArray(r)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(r)}; an object is required`);
    return;
  }
  const o = r as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(SINGLE_RUN_PAD_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${path} single_run_pad key "${k}"`, `is not a single_run_pad field; known: ${SINGLE_RUN_PAD_KEYS.join(', ')}`);
  for (const k of SINGLE_RUN_PAD_KEYS) if (!(k in o)) fail('PARTS_FIELD_PRESENT', `${path} single_run_pad field "${k}"`, 'is absent and required');
  const fs = o.file_size;
  const fsOk = Array.isArray(fs) && fs.length === 2 && fs.every((n) => Number.isInteger(n) && (n as number) > 0);
  if ('file_size' in o && !fsOk) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "file_size"`, `is ${show(fs)}; [width, height] in positive integers is required`);
  const sideOk = Number.isInteger(o.side) && (o.side as number) > 0;
  if ('side' in o && !sideOk) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "side"`, `is ${show(o.side)}; a positive integer is required`);
  for (const k of ['left', 'top'] as const) if (k in o && !isCount(o[k])) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "${k}"`, `is ${show(o[k])}; a non-negative integer is required`);
  if (!fsOk || !sideOk || !isCount(o.left) || !isCount(o.top)) return;
  const [w, h] = fs as [number, number];
  const side = o.side as number;
  if (w > side || h > side) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size is ${w}x${h} and side ${side}; a file no side of which is above the square it was padded to is required`);
    return;
  }
  if (w === side && h === side) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size is ${w}x${h}, the ${side} square itself; a file that is the square has no pad, and no single_run_pad is written for it`);
    return;
  }
  const left = Math.floor((side - w) / 2);
  const top = Math.floor((side - h) / 2);
  if (o.left !== left || o.top !== top) {
    fail('PARTS_SINGLE_RUN_PAD', at, `has left ${String(o.left)}, top ${String(o.top)}; a ${w}x${h} file centred on a ${side} square is padded left ${left}, top ${top} (each margin floors, the right and the bottom take the remainder), and those are required`);
  }
  if (size !== null && scale !== null && (Math.trunc(w * scale) !== size[0] || Math.trunc(h * scale) !== size[1])) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size ${w}x${h} times scale_rig_per_source ${scale} makes a ${Math.trunc(w * scale)}x${Math.trunc(h * scale)} rig, and rig_size is ${size[0]}x${size[1]}; the rig is the file at that scale, so they must agree`);
  }
}

/**
 * The `recomposite` block: every key known and present, every figure its
 * type, and the counts consistent with one another — the listed holes are the
 * largest `holes_listed` of `hole_count` (so there are `min` of the two),
 * largest first, their areas sum to at most `uncovered_error_px` (to exactly
 * it when every hole is listed), each area fits its box, each box is inside
 * the rig, and each bordering part is a part of this file.
 */
export function checkRecomposite(r: unknown, path: string, [W, H]: [number, number], names: ReadonlySet<string>, fail: (code: string, object: string, detail: string) => void): void {
  const at = `${path} field "recomposite"`;
  if (typeof r !== 'object' || r === null || Array.isArray(r)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(r)}; an object is required`);
    return;
  }
  const b = r as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!(RECOMPOSITE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${at} key "${k}"`, `is not a recomposite field; known: ${RECOMPOSITE_KEYS.join(', ')}`);
  for (const k of RECOMPOSITE_KEYS) if (!(k in b)) fail('PARTS_FIELD_PRESENT', `${at} field "${k}"`, 'is absent and required');
  for (const k of RECOMPOSITE_COUNTS) if (k in b && !isCount(b[k])) fail('PARTS_FIELD_TYPE', `${at} field "${k}"`, `is ${show(b[k])}; a non-negative integer is required`);
  if ('mean_abs' in b && !(typeof b.mean_abs === 'number' && b.mean_abs >= 0 && b.mean_abs <= 255)) fail('PARTS_FIELD_TYPE', `${at} field "mean_abs"`, `is ${show(b.mean_abs)}; a number from 0 to 255 is required`);
  if ('within_share' in b && !(typeof b.within_share === 'number' && b.within_share >= 0 && b.within_share <= 1)) fail('PARTS_FIELD_TYPE', `${at} field "within_share"`, `is ${show(b.within_share)}; a number from 0 to 1 is required`);
  const [err, unc, count, listed] = [b.error_px, b.uncovered_error_px, b.hole_count, b.holes_listed].map((v) => (isCount(v) ? v : null));
  if (err !== null && err > W * H) fail('PARTS_COUNTS_ADD_UP', at, `error_px ${err} is above the ${W}x${H} rig's ${W * H} pixels`);
  if (err !== null && unc !== null && unc > err) fail('PARTS_COUNTS_ADD_UP', at, `uncovered_error_px ${unc} is above error_px ${err}; at most error_px is required`);
  if (unc !== null && count !== null && (count > unc || (count === 0) !== (unc === 0))) {
    fail('PARTS_COUNTS_ADD_UP', at, `hole_count ${count} with uncovered_error_px ${unc}; at least one pixel per hole, and no hole exactly when no uncovered pixel, is required`);
  }
  if (!('holes' in b)) return;
  if (!Array.isArray(b.holes)) {
    fail('PARTS_FIELD_TYPE', `${at} field "holes"`, `is ${show(b.holes)}; an array is required`);
    return;
  }
  if (count !== null && listed !== null && b.holes.length !== Math.min(count, listed)) {
    fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `lists ${b.holes.length} hole(s); the largest min(hole_count ${count}, holes_listed ${listed}) = ${Math.min(count, listed)} is required`);
  }
  let sum = 0;
  let prev: number | null = null;
  b.holes.forEach((h, i) => {
    const hat = `${at} holes[${i}]`;
    if (typeof h !== 'object' || h === null || Array.isArray(h)) {
      fail('PARTS_FIELD_TYPE', hat, `is ${show(h)}; an object is required`);
      return;
    }
    const o = h as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!(HOLE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${hat} key "${k}"`, `is not a hole field; known: ${HOLE_KEYS.join(', ')}`);
    for (const k of HOLE_KEYS) if (!(k in o)) fail('PARTS_FIELD_PRESENT', `${hat} field "${k}"`, 'is absent and required');
    for (const k of ['px', 'x', 'y', 'w', 'h'] as const) if (k in o && !isCount(o[k])) fail('PARTS_FIELD_TYPE', `${hat} field "${k}"`, `is ${show(o[k])}; a non-negative integer is required`);
    const [px, x, y, w, hh] = [o.px, o.x, o.y, o.w, o.h].map((v) => (isCount(v) ? v : null));
    if (px !== null) {
      sum += px;
      if (px < 1) fail('PARTS_COUNTS_ADD_UP', hat, 'px 0; a hole has at least one pixel');
      if (prev !== null && px > prev) fail('PARTS_HOLES_LARGEST_FIRST', hat, `px ${px} is above holes[${i - 1}]'s ${prev}; the holes are listed largest first`);
      prev = px;
    }
    if (x !== null && y !== null && w !== null && hh !== null) {
      if (w < 1 || hh < 1 || x + w > W || y + hh > H) fail('PARTS_BOX_INSIDE_RIG', hat, `box ${x},${y} ${w}x${hh}; a non-empty box inside the ${W}x${H} rig is required`);
      else if (px !== null && px > w * hh) fail('PARTS_COUNTS_ADD_UP', hat, `px ${px} is above its ${w}x${hh} box's ${w * hh} pixels`);
    }
    if (!('borders' in o)) return;
    if (!Array.isArray(o.borders)) {
      fail('PARTS_FIELD_TYPE', `${hat} field "borders"`, `is ${show(o.borders)}; an array of {part, px} is required`);
      return;
    }
    o.borders.forEach((bd, j) => {
      const bat = `${hat} borders[${j}]`;
      if (typeof bd !== 'object' || bd === null || Array.isArray(bd)) {
        fail('PARTS_FIELD_TYPE', bat, `is ${show(bd)}; an object {part, px} is required`);
        return;
      }
      const q = bd as Record<string, unknown>;
      for (const k of Object.keys(q)) if (!(BORDER_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${bat} key "${k}"`, `is not a border field; known: ${BORDER_KEYS.join(', ')}`);
      for (const k of BORDER_KEYS) if (!(k in q)) fail('PARTS_FIELD_PRESENT', `${bat} field "${k}"`, 'is absent and required');
      if ('px' in q && !(isCount(q.px) && q.px >= 1)) fail('PARTS_FIELD_TYPE', `${bat} field "px"`, `is ${show(q.px)}; a pixel count of at least 1 is required`);
      if ('part' in q && !(typeof q.part === 'string' && names.has(q.part))) fail('PARTS_HOLE_PART_KNOWN', `${bat} field "part"`, `is ${show(q.part)}; a part this file lists is required`);
    });
  });
  if (unc !== null && sum > unc) fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `the listed holes hold ${sum} px, above uncovered_error_px ${unc}`);
  if (unc !== null && count !== null && b.holes.length === count && sum !== unc && sum <= unc) {
    fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `every one of the ${count} hole(s) is listed and they hold ${sum} px; uncovered_error_px ${unc} is required`);
  }
}
