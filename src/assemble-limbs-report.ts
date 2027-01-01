import type { CapRecord } from './parts.ts';

/** What the limbs did to one part they took: its opaque pixels and each segment's share (`limbLines`). */
export interface LimbCount {
  of: string;
  before: number;
  shares: Array<{ part: string; px: number }>;
  /** The joints whose cap this part's segments carry, in `config.limbs` order. */
  joints: Array<{
    limb: string;
    joint: string;
    part: string;
    upper: string;
    cap: CapRecord;
    /** Issue #557: the parts the lower and the upper segment take, the half-width about the joint, and the short pixels within it. */
    from?: string;
    upperFrom?: string;
    half?: number;
    shortInHalf?: number;
  }>;
}

/**
 * What `cut_band` did at a joint (issue #360, item 14), for the `limb cap:`
 * line: the line chosen — its offset from the joint line and a point it
 * passes through — the stroke pixels it crosses, those the joint line
 * crosses, and the split that made a pixel a stroke.
 */
function cutPhrase(k: CapRecord, upper: string, lower: string): string {
  const off = k.cut_offset ?? 0;
  const where = off === 0 ? 'on the joint line' : `${Math.abs(off)} px ${off < 0 ? `before the joint line (toward "${upper}")` : `past the joint line (toward "${lower}")`}`;
  const stroke =
    k.stroke_luma_max === undefined
      ? `no stroke: the ${k.band_px ?? 0} px of the limb's art the band's lines cross hold one luma, so nothing splits from it`
      : `stroke: luma ${k.stroke_luma_max} or below, the Otsu split of the ${k.band_px ?? 0} px of the limb's art the band's lines cross`;
  return `cut_band ${k.cut_band ?? 0}: the cut ${where}, through [${(k.cut_at ?? k.at).join(', ')}], crosses ${k.cut_crossed ?? 0} stroke px; the joint line crosses ${k.joint_crossed ?? 0} (${stroke})`;
}

/**
 * Issue #557: the `LINT` line of a short cap — one whose disc, on the upper
 * side of the cut, holds pixels no layer of the limb gives (`short_px`, by
 * side of the limb's axis: `left` where a pixel centre's offset across the
 * axis is 0 or above, the side toward smaller x when the limb hangs down the
 * rig, `right` the other) — naming the limb, the joint, the part, both
 * figures, the radius and what filled the rest; with the half-disc, how many
 * of them `cap_shape: "disc"` would keep. Null for a cap that is not short.
 */
export function shortCapLint(j: LimbCount['joints'][number]): string | null {
  const k = j.cap;
  if (k.short_px === undefined) return null;
  const n = k.short_px.left + k.short_px.right;
  const where =
    j.from === undefined || j.upperFrom === undefined || j.upperFrom === j.from
      ? `the layer of "${j.from ?? j.part}" has no pixel of the limb`
      : `neither the layer of "${j.from}" nor that of "${j.upperFrom}" has a pixel of the limb`;
  const filled = [
    ...(k.image_px === undefined ? [] : [`${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}`]),
    `${k.layer_px} px from "${j.part}"'s layer`,
    `${k.upper_px ?? 0} px from "${j.upper}"`,
    // Issue #579: under cap_shape "ball", the lower half's written and kept pixels.
    ...(k.shape === 'ball' ? [`on the lower side ${k.lower_px ?? 0} px written, ${k.lower_kept_px ?? 0} px left as painted`] : []),
  ].join(', ');
  const lowerMiss = k.lower_missing_px ?? 0;
  const which =
    lowerMiss === 0
      ? `${n} px of the disc on the upper side of the cut, where ${where}`
      : lowerMiss === n
        ? `${n} px of the disc on the lower side of the cut (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`
        : `${n} px of the disc, ${n - lowerMiss} on the upper side of the cut, where ${where}, and ${lowerMiss} on the lower side (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`;
  const half = j.half ?? 0;
  const disc =
    k.shape !== undefined || j.shortInHalf === undefined
      ? ''
      : j.shortInHalf === 0
        ? `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and none of them lies within it`
        : `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and ${j.shortInHalf} of them lie within it`;
  return (
    `  LINT "${j.part}" cap at [${k.at[0]}, ${k.at[1]}] (limb "${j.limb}", joint "${j.joint}", radius ${k.radius} px): short_px left ${k.short_px.left}, right ${k.short_px.right}: ` +
    `no layer gives them — ${which}; the rest of the disc is filled, ${filled}${disc}`
  );
}

/**
 * The lines `assemble` prints for the limbs (issue #349), one per part a limb
 * took — `  limb cut: "<of>" opaque <n> = "<part>" <px> + …` — and one per
 * joint, its cap's pixels by where they came from. Empty without limbs.
 */
export function limbLines(counts: readonly LimbCount[]): string[] {
  const out: string[] = [];
  for (const c of counts) {
    out.push(`  limb cut: "${c.of}" opaque ${c.before} = ${c.shares.map((q) => `"${q.part}" ${q.px}`).join(' + ')}`);
    for (const j of c.joints) {
      const k = j.cap;
      const base = k.image_px === undefined ? `${k.layer_px} px from the layer` : `${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}, ${k.layer_px} px from the layer`;
      // Issue #360: what cap_shape "disc" and edge "feather" did, said only when declared, so a limb without them prints what it did.
      // Issue #557: the half-disc says it only when the neighbouring segment gave a pixel, so a full cap prints what it printed.
      const from = k.upper_px === undefined ? base : `${base}, ${k.upper_px} px from "${j.upper}"`;
      const radius =
        k.shape === undefined
          ? `a disc of radius ${k.radius} px (the limb ${k.width} px across the joint line)`
          : `a disc of radius ${k.radius} px (cap_shape "${k.shape}": the joint's distance to the nearer side of the limb, ${k.width} px across the joint line)`;
      // Issue #579: the ball's lower half, counted apart; the missing pixels the line names on the upper side are that side's.
      const lowerMiss = k.lower_missing_px ?? 0;
      const upperMiss = k.missing_px - lowerMiss;
      const paintThem = `paint them into a ${k.box[2]}x${k.box[3]} image whose pixel (i, j) is rig pixel (${k.box[0]} + i, ${k.box[1]} + j), and name it in the segment's "cap"`;
      const shaped = [
        ...(k.shape === 'ball'
          ? [
              `cap_shape "ball": on the lower side of the line ${k.lower_px ?? 0} px written into "${j.part}" from ${k.image_px === undefined ? 'a cap image (none is named)' : k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`} where its layer is transparent (alpha 0), ${k.lower_kept_px ?? 0} px left as painted, ${lowerMiss === 0 ? 'none missing' : `${lowerMiss} px missing — the layer is transparent there and no cap image gives a pixel, and the tool invents none: ${paintThem}`}`,
            ]
          : []),
        ...(k.edge === undefined ? [] : [`edge "feather": ${k.feathered_px ?? 0} px of "${j.upper}" faded across the ${k.feather_radius ?? 0} px about the joint that "${j.part}" covers at every turn`]),
        ...(k.cut_band === undefined ? [] : [cutPhrase(k, j.upper, j.part)]),
      ];
      const miss = upperMiss === 0 ? 'none missing' : `${upperMiss} px missing — the layer has no pixel there (hidden in the painting, or past the limb's outline), and the tool invents none: ${paintThem}`;
      out.push(
        `  limb cap: "${j.limb}" joint "${j.joint}" at [${k.at[0]}, ${k.at[1]}], on "${j.part}": ${radius}, box [${k.box.join(', ')}] — on the upper side of the line ${from}, ${miss}${shaped.map((q) => `; ${q}`).join('')}`,
      );
      const lint = shortCapLint(j);
      if (lint !== null) out.push(lint);
    }
  }
  return out;
}
