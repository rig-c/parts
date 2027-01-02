import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assembleConfig, C, FRAMED_HEAD, flatPainting, HEM_BAND, HEM_BOX, HEM_BOX_PX, HEM_FULL, HEM_PLAN,
  hemPainting, writeAssembleFixture, writeRun,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import {
  assemble, DEFAULT_PROJECT_RULE, drawOrder, figureSilhouette, figuresLine, type PlacedPart, sourceInRig,
  cutBand, pixelsInPolygon,
} from '../../src/assemble.ts';
import { type Cut, type Patch } from '../../src/config.ts';
import { type PartRecord } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { checkProposal, type Proposal } from '../../src/propose.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

export function runPolygonCutControls(
  say: FixtureCaseReporter,
  { codes, fixtureInput, readPartSet, refusals, temp }:
    Pick<AssembleSuiteDependencies, 'codes' | 'fixtureInput' | 'readPartSet' | 'refusals' | 'temp'>,
): void {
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
}

export function runHemPatchControls(
  say: FixtureCaseReporter,
  { fixtureInput, refusals, temp }: Pick<AssembleSuiteDependencies, 'fixtureInput' | 'refusals' | 'temp'>,
): void {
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

    // Issue #1903: direct-input boundary controls for exclude mask length, keepUnderOccluders, depth own-keys, negative/sparse cut polygons, negative patch boxes, and short under buffers.
    const shortMaskErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      exclude: [{ part: 'topwear', under: 'bottomwear', mask: { width: 64, height: 64, data: new Uint8Array(10) } }],
    }));
    const badKeepErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      keepUnderOccluders: ['topwear', , 'bottomwear'] as unknown as string[],
    }));
    const inheritedDepth = Object.create({ full: { tag: 'x' } }) as NonNullable<Parameters<typeof assemble>[0]['depth']>;
    const depthOwnErr = refusals(() => assemble({ ...hemIn, seamRule: 'near-white', depth: inheritedDepth }));
    const negPolyErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      cuts: [{ from: 'topwear', into: 't_cut', polygon: [[-1, 0], [10, 0], [10, 10]], draw: 'front', overlap: 0 }],
    }));
    const sparsePoly: Array<[number, number]> = [[0, 0], [10, 0], [10, 10]];
    delete sparsePoly[1];
    const sparsePolyErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      cuts: [{ from: 'topwear', into: 't_cut', polygon: sparsePoly, draw: 'front', overlap: 0 }],
    }));
    const negPatchErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      patches: [{ name: 'bad_neg', box: [-1, 0, 10, 10], alpha: 'box', draw: 'front' }],
    }));
    const shortUnderErr = refusals(() => assemble({
      ...hemIn,
      seamRule: 'near-white',
      cuts: [{ from: 'topwear', into: 't_cut', polygon: [[20, 10], [22, 10], [22, 12], [20, 12]], draw: 'front', overlap: 0, under: 'u.png' }],
      under: [{ width: 2, height: 2, data: new Uint8ClampedArray(4) }],
    }));
    const codeOf = (e: ReturnType<typeof refusals>): string => e?.problems[0]?.code ?? 'none';
    say(
      'AS1903_ASSEMBLE_DIRECT_INPUT_BOUNDARIES_REFUSE_SHORT_MASKS_BAD_POLYGONS_AND_INHERITED_DEPTH',
      codeOf(shortMaskErr) === 'ASSEMBLE_RIG_SIZE' &&
        codeOf(badKeepErr) === 'CONFIG_FIELD_TYPE' &&
        codeOf(depthOwnErr) !== 'DEPTH_SOURCE_BASE' &&
        codeOf(negPolyErr) === 'ASSEMBLE_CUT_INSIDE' &&
        codeOf(sparsePolyErr) === 'ASSEMBLE_CUT_INSIDE' &&
        codeOf(negPatchErr) === 'ASSEMBLE_PATCH_BOX_INSIDE' &&
        codeOf(shortUnderErr) === 'ASSEMBLE_UNDER_SIZE',
      `shortMask=${codeOf(shortMaskErr)} badKeep=${codeOf(badKeepErr)} depthOwn=${codeOf(depthOwnErr)} negPoly=${codeOf(negPolyErr)} sparsePoly=${codeOf(sparsePolyErr)} negPatch=${codeOf(negPatchErr)} shortUnder=${codeOf(shortUnderErr)}`,
      'issue #1903: short exclude/under buffers, sparse/negative cut polygons, negative patch boxes, sparse keep_under_occluders, and inherited depth keys cannot bypass validation or silently erase pixels',
    );
  } finally {
    rmSync(hemDir, { recursive: true, force: true });
  }
}
