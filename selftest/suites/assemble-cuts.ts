import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assembleConfig, C, FRAMED_HEAD, flatPainting, HEAD_LAYERS, NAVY, writeRun, LIMB_FULL, LIMB_PLAN,
  LIMB_BONES, LIMBS, limbConfig,
} from '../../fixtures/assemble_fixture.ts';
import { assignOverlappingHands, featherWeight, jointLine, nearestLimb, segmentOf } from '../../src/limbs.ts';
import { assembleStage } from '../../src/build.ts';
import {
  assemble, DEFAULT_PROJECT_RULE, type PlacedPart, pushBackFringe, visibilityCounts,
} from '../../src/assemble.ts';
import { type BoneEntry, type Limb, parseConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { readLayers } from '../../src/layers.ts';
import { type PartRecord, readParts, serializeParts } from '../../src/parts.ts';
import {
  connectedComponents, encodePngBytes, type Mask, newMask, newRaster, type Raster,
} from '../../src/raster/index.ts';
import {
  checkProposal, lint, lintLine, PartSet, propose, proposeWithBasis, serializeProposal, draftTurn,
  withTurn,
} from '../../src/propose.ts';
import { basisFile, checkBasis, serializeBasis } from '../../src/diagnostics.ts';
import { KEYPOINTS_SPACE, KEYPOINTS_SPEC, parseKeypoints, toRigJoints } from '../../src/keypoints.ts';
import type { AssembleSuiteDependencies } from '../../selftest.ts';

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
export function runCutBandCases(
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
export function runOverlappingHandsCases(say: (name: string, ok: boolean, detail: string, why: string) => void, root: string): void {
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
export function runCrossedLimbFeatherCases(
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
