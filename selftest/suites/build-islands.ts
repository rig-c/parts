import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  assembleConfig, C, flatPainting, HEAD_LAYERS, SOURCE_SIDE, writeAssembleFixture, writeRun,
  type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import {
  assemble, type AssembleInput, DEFAULT_PROJECT_RULE, stageFields,
  ISLAND_FLOOR_SHARE as ISLAND_FLOOR_SHARE_608, islandLines as islandLinesOf608,
  setIslandSources as setIslandSourcesOf608, setExclusions as setExclusionsOf603,
} from '../../src/assemble.ts';
import { type Limb, loadConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { readWrapperLayers } from '../../src/layers.ts';
import { type PartRecord, readParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import type { BuildContext } from './build-context.ts';
import type { runBuildLimbsCases } from './build-limbs.ts';

export function runBuildIslandsCases({
  dir, refusals, digest, say, runBuildCli, buildArgs, NAVY_SHORTS, shortsLayer,
}: Pick<BuildContext,
  'dir' | 'refusals' | 'say' | 'runBuildCli' | 'buildArgs'
> & Pick<ReturnType<typeof runBuildLimbsCases>,
  'digest' | 'NAVY_SHORTS' | 'shortsLayer'
>): void {
    // BU220–BU223 — issue #608: an island under 1 % of its layer's largest is a speck that goes with the island nearest
    // it, and a joint just off the art goes to the one island within the radius of the cap cut at it. The fixture's
    // runs are 128 px on the 128 px painting at rig_scale 0.5, so the run-to-rig map is k = 0.5 with no pad and a rig
    // pixel (X, Y) samples the run pixel (2X, 2Y) exactly; every rect below is in rig px (doubled in the run). The base
    // holds both legs, `legwear` [22, 30) and [34, 42) x [10, 50), and both shoes, `footwear` [22, 30) and [34, 42) x
    // [50, 58); chain leg_r (26, 10) -> (26, 30), tip (26, 52), a `foot_r` bone at the ankle (26, 52), and leg_l the same
    // at x 38. A speck: the run pixel (62, 40) at alpha 20, tied to the right leg in the run by a thread on run row 41
    // (x 60..63), so the ghost clean-up reads one component; the rig samples no odd run row, so in the rig the speck is
    // one pixel at (31, 20), alpha 20, one column clear of the leg — the 1-px low-alpha sliver of the card.
    const spDir = join(dir, 'island-floor-608');
    type SpRect = [number, number, number, number];
    interface SpSet {
      name: string;
      legs: SpRect[];
      feet: SpRect[];
      speck?: boolean;
    }
    const SP_LEG_R: SpRect = [22, 10, 30, 50];
    const SP_LEG_L: SpRect = [34, 10, 42, 50];
    const SP_FOOT_R: SpRect = [22, 50, 30, 58];
    const SP_FOOT_L: SpRect = [34, 50, 42, 58];
    const SP_SPECK: [number, number] = [31, 20];
    const SP_SPECK_ALPHA = 20;
    const spRect = (r: SpRect): { x0: number; y0: number; x1: number; y1: number; colour: [number, number, number] } => ({ x0: r[0] * 2, y0: r[1] * 2, x1: r[2] * 2, y1: r[3] * 2, colour: [C[0], C[1], C[2]] });
    const spConfig = (sets: SpSet[]): Record<string, unknown> => {
      const c = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['shoes', 'full', 'footwear']], extend: [], resolution: 128 });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 10] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 52] },
        { name: 'foot_r', parent: 'leg_r1', at: [26, 52] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 52] },
        { name: 'foot_l', parent: 'leg_l1', at: [38, 52] },
      ];
      const leg = (s: string): Record<string, unknown> => ({
        segments: [
          { part: `thigh_${s}`, from: 'legs', bone: `leg_${s}0` },
          { part: `shin_${s}`, from: 'legs', bone: `leg_${s}1`, joint: 'knee' },
          { part: `foot_${s}`, from: 'shoes', bone: `foot_${s}`, joint: 'ankle' },
        ],
      });
      c.limbs = { leg_r: leg('r'), leg_l: leg('l') };
      c.regions = { thigh_r: 'leg_r0', shin_r: 'leg_r1', foot_r: 'foot_r', thigh_l: 'leg_l0', shin_l: 'leg_l1', foot_l: 'foot_l' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      if (sets.length > 0) (c.assemble as Record<string, unknown>).alternates = sets.map((q) => ({ name: q.name, source: 'painting.png', full: `full_${q.name}`, head: 'head', parts: ['thigh_r', 'shin_r', 'foot_r'] }));
      return c;
    };
    const spLayers = (legs: SpRect[], feet: SpRect[], speck: boolean): RunLayerSpec[] => [
      // The thread: run row 2 * 20 + 1 = 41, from the leg's edge (run x 60) to the speck's column (run x 62) and one past it.
      { name: 'legwear', depth: 0.6, rects: [...legs.map(spRect), ...(speck ? [{ x0: 60, y0: SP_SPECK[1] * 2 + 1, x1: SP_SPECK[0] * 2 + 2, y1: SP_SPECK[1] * 2 + 2, colour: [C[0], C[1], C[2]] as [number, number, number] }] : [])] },
      { name: 'footwear', depth: 0.5, rects: feet.map(spRect) },
    ];
    const spFixture = (name: string, sets: SpSet[]): string => {
      const d = join(spDir, name);
      writeAssembleFixture(d, spConfig(sets), flatPainting(), { full: spLayers([SP_LEG_R, SP_LEG_L], [SP_FOOT_R, SP_FOOT_L], false), head: HEAD_LAYERS });
      // writeAssembleFixture writes 64 px runs; these runs are 128 px.
      writeRun(join(d, 'full'), spLayers([SP_LEG_R, SP_LEG_L], [SP_FOOT_R, SP_FOOT_L], false), 128);
      writeRun(join(d, 'head'), HEAD_LAYERS, 128);
      for (const q of sets) {
        const rd = join(d, `full_${q.name}`);
        writeRun(rd, spLayers(q.legs, q.feet, q.speck === true), 128);
        if (q.speck !== true) continue;
        const lj = JSON.parse(readFileSync(join(rd, 'layers.json'), 'utf8')) as { layers: Array<{ name: string; left: number; top: number }> };
        const leg = lj.layers.find((l) => l.name === 'legwear') as { left: number; top: number };
        const f = join(rd, 'parts', 'legwear.png');
        const img = readPng(f);
        img.data.set([C[0], C[1], C[2], SP_SPECK_ALPHA], ((SP_SPECK[1] * 2 - leg.top) * img.width + SP_SPECK[0] * 2 - leg.left) * 4);
        writeFileSync(f, encodePngBytes(img));
      }
      return d;
    };
    const spStage = (d: string, out: string): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const spLint = (lines: readonly string[]): string[] => lines.filter((l) => / islands \(8-connected/.test(l)).map((l) => l.trim());
    /** The alpha of the rig pixel `at` in a part PNG of `out`, or null when the part or the pixel is outside it. */
    const spAlphaAt = (out: string, part: string, at: [number, number]): number | null => {
      const pf = existsSync(join(out, 'parts.json')) ? readParts(join(out, 'parts.json')) : null;
      const rec = pf === null ? undefined : [...pf.parts, ...(pf.alternates ?? []).flatMap((a) => a.records.map((r) => ({ ...r, name: `${a.name}_${r.name}` })))].find((p) => p.name === part);
      if (rec === undefined || !existsSync(join(out, 'parts', `${part}.png`))) return null;
      const img = readPng(join(out, 'parts', `${part}.png`));
      const [x, y] = [at[0] - rec.x, at[1] - rec.y];
      return x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : img.data[(y * img.width + x) * 4 + 3];
    };

    // The green sets. `split_r`: the hand-split layer — its `legwear` holds the right leg alone and the speck, its
    // `footwear` the right shoe; the ankle (26, 52) is two rows past the legwear's last row (49), on the shoe. `two_r`: both
    // legs, both shoes and the speck.
    const spGreenSets: SpSet[] = [
      { name: 'split_r', legs: [SP_LEG_R], feet: [SP_FOOT_R], speck: true },
      { name: 'two_r', legs: [SP_LEG_R, SP_LEG_L], feet: [SP_FOOT_R, SP_FOOT_L], speck: true },
    ];
    const spGreenDir = spFixture('green', spGreenSets);
    const spGreen = spStage(spGreenDir, join(spGreenDir, 'out'));
    const spBaseDir = spFixture('no-sets', []);
    const spBase = spStage(spBaseDir, join(spBaseDir, 'out'));
    // By hand. The largest island of `legs` in each set is a leg, 8 x 40 = 320 px; 1 % of it is 3.2 px, so the 1-px speck
    // is under the floor. `split_r`: one candidate, so the layer is cut as a layer of one island is — no island line, and
    // the speck (above the knee line y = 30, so the thigh's) stays in the thigh at its alpha. `two_r`: two candidates; the
    // speck's nearest leg pixel centres are (29, 20), 2 columns off, and (34, 20), 3 off, so it goes with the right leg.
    // The thigh keeps the right leg's rows 10..29 (8 x 20 = 160 px) and the speck, 161 px, and drops the left leg's 160.
    // The shin: rows 30..49 (160 px) and the knee's cap (26 px, BU200's by hand), 186; the left leg's 160 dropped. Its
    // ankle is on no `legs` pixel: the nearest pixel centre of the right leg is (25.5, 49.5) or (26.5, 49.5),
    // sqrt(0.5² + 2.5²) = sqrt(6.5) = 2.550 px off, and of the left leg (34.5, 49.5), sqrt(8.5² + 2.5²) = 8.860 px. The
    // cap cut at the ankle: its line, the row y = 52, crosses the shoe on rows 51 and 52, x 22..29, offsets -3.5 .. 3.5
    // from the joint's 26, so the width is 8 and the radius 4 — the right leg alone within it. The foot: the right
    // shoe, 8 x 8 = 64 px, kept; the left shoe's 64 dropped.
    const SP_FLOOR = 0.01 * 320;
    const spLine = (part: string, of: string, specks: boolean, joints: string, kept: number, dropped: string): string =>
      `LINT set "two_r" ${part}: ${of} holds 2 islands (8-connected, alpha above 8)${specks ? `, and 1 speck under 1 % of the largest (${SP_FLOOR} px), each with the island nearest it` : ''}, kept the one under ${joints} (${kept} px), ${dropped}`;
    const spWant = [
      spLine('thigh_r', 'legs', true, 'leg_r0 [26, 10] and leg_r1 [26, 30]', 161, 'dropped 1 (160 px)'),
      spLine('shin_r', 'legs', true, "leg_r1 [26, 30] and foot_r [26, 52] (2.55 px off it, within its cap's radius 4)", 160 + 26, 'dropped 1 (160 px)'),
      spLine('foot_r', 'shoes', false, 'foot_r [26, 52]', 64, 'dropped 1 (64 px)'),
    ];
    const spGreenLint = spLint(spGreen.lines);
    const spBaseFiles = ['parts.json', 'painting_in_rig.png', ...['thigh_r', 'shin_r', 'foot_r', 'thigh_l', 'shin_l', 'foot_l'].map((n) => join('parts', `${n}.png`))];
    const spBaseParts = (out: string): string => (existsSync(join(out, 'parts.json')) ? JSON.stringify(readParts(join(out, 'parts.json')).parts) : 'absent');
    const spBaseDiffer = spBaseFiles.slice(1).filter((f) => digest(join(spGreenDir, 'out', f)) !== digest(join(spBaseDir, 'out', f)));
    const spBaseSame = spBaseDiffer.length === 0 && spBaseParts(join(spGreenDir, 'out')) === spBaseParts(join(spBaseDir, 'out'));
    say(
      'BU220_A_JOINT_JUST_OFF_THE_ART_GOES_TO_THE_ONE_ISLAND_WITHIN_ITS_CAP_RADIUS_AND_A_SPECK_GOES_WITH_THE_NEAREST_LEG',
      spGreen.failed === null && spBase.failed === null && JSON.stringify(spGreenLint) === JSON.stringify(spWant) && spAlphaAt(join(spGreenDir, 'out'), 'two_r_thigh_r', SP_SPECK) === SP_SPECK_ALPHA && spBaseSame,
      `${spGreen.failed === null ? 'assembles' : `refuses ${spGreen.failed.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ')}`} (no-sets ${spBase.failed === null ? 'assembles' : spBase.failed.problems.map((q) => q.code).join(', ')}); island LINT: ${spGreenLint.join(' | ') || 'none'}; two_r_thigh_r alpha at the speck ${spAlphaAt(join(spGreenDir, 'out'), 'two_r_thigh_r', SP_SPECK)}; base files differing from the no-sets build: ${spBaseDiffer.join(', ') || 'none'}, base records equal ${spBaseParts(join(spGreenDir, 'out')) === spBaseParts(join(spBaseDir, 'out'))}`,
      "issue #608, bars 1 and 4: an ankle 2.55 px past the legwear's edge, on the shoe, goes to the right leg — the one island within the 4 px radius of the cap cut there — and the LINT prints the distance and the radius; the 1-px speck at alpha 20 is under 1 % of the largest island, goes with the leg nearest it and is named, not counted as an island; every count by hand; the base's parts are the bytes a build with no set writes",
    );

    // Bar 2: the hand-split set's layer holds one leg and the speck — one candidate — so no island line prints at all,
    // the build is not refused for the ankle off the legwear, and the speck stays in the thigh at alpha 20.
    say(
      'BU221_A_HAND_SPLIT_LAYER_WITH_A_ONE_PIXEL_SPECK_PRINTS_NO_ISLAND_LINE_AND_KEEPS_THE_SPECK',
      spGreen.failed === null && !spGreen.lines.some((l) => l.includes('LINT set "split_r"')) && spAlphaAt(join(spGreenDir, 'out'), 'split_r_thigh_r', SP_SPECK) === SP_SPECK_ALPHA,
      `${spGreen.failed === null ? 'assembles' : spGreen.failed.problems.map((q) => q.code).join(', ')}; split_r LINT lines: ${spGreen.lines.filter((l) => l.includes('LINT set "split_r"')).map((l) => l.trim()).join(' | ') || 'none'}; split_r_thigh_r alpha at the speck ${spAlphaAt(join(spGreenDir, 'out'), 'split_r_thigh_r', SP_SPECK)}`,
      "issue #608, bar 2: a speck makes no layer of one leg a layer of two — it prints no island line (no `dropped 1 (0 px)`), and the ankle off the legwear refuses nothing, as on that layer without the speck",
    );

    // Bar 3: the refusals stay, by name. `far_r`: both legs end at row 43 and the shoes run from row 44, so the ankle is
    // sqrt(0.5² + 8.5²) = 8.515 px off the right leg (more than twice the radius 4) and sqrt(8.5² + 8.5²) = 12.021 px off
    // the left: none within. `near_r`: the right leg ends at row 48, the left leg is [31, 39) x [10, 51), one column clear
    // of it, and the right shoe is [20, 32) x [50, 58), so the ankle's line crosses x 20..31, offsets -5.5 .. 5.5: width
    // 12, radius 6; the right leg is sqrt(0.5² + 3.5²) = 3.536 px off and the left sqrt(5.5² + 1.5²) = 5.701 px: two within.
    const spRefusedSets: SpSet[] = [
      { name: 'far_r', legs: [[22, 10, 30, 44], [34, 10, 42, 44]], feet: [[22, 44, 30, 58], [34, 44, 42, 58]] },
      { name: 'near_r', legs: [[22, 10, 30, 49], [31, 10, 39, 51]], feet: [[20, 50, 32, 58], [34, 51, 42, 58]] },
    ];
    const spRefDir = spFixture('refused', spRefusedSets);
    const spRefOut = join(spRefDir, 'out');
    const spRef = runBuildCli([...buildArgs(spRefDir, spRefOut), '--all-sets']);
    const spRefLines = spRef.out.split('\n').filter((l) => l.includes('ASSEMBLE_ALT_LIMB_ISLAND'));
    const spHead = (set: string, islands: string): string =>
      `config.limbs.leg_r.segments[1] (part "shin_r") (alternate set "${set}") — takes "legs", which holds 2 islands (8-connected, alpha above 8): ${islands}; the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and its joint "foot_r"'s origin at [26, 52] is on none of them — no pixel touching the point has alpha above 8; the nearest pixel centre of each: `;
    const farWant = `${spHead('far_r', `island 1 (${8 * 34} px at 22,10 8x34), island 2 (${8 * 34} px at 34,10 8x34)`)}island 1 at 8.515 px, island 2 at 12.021 px; none lies within the radius of the cap cut at it, 4 px, and exactly one is required to take a joint off the art`;
    const nearWant = `${spHead('near_r', `island 1 (${8 * 41} px at 31,10 8x41), island 2 (${8 * 39} px at 22,10 8x39)`)}island 1 at 5.701 px, island 2 at 3.536 px; 2 lie within the radius of the cap cut at it, 6 px, and exactly one is required to take a joint off the art`;
    const spRefWritten = existsSync(spRefOut) ? readdirSync(spRefOut) : [];
    say(
      'BU222_A_JOINT_TWICE_ITS_CAP_RADIUS_OFF_THE_ART_AND_ONE_WITHIN_IT_OF_TWO_ISLANDS_ARE_REFUSED_BY_NAME',
      spRef.status === 1 && spRefLines.length === 2 && spRefLines.some((l) => l.includes(farWant)) && spRefLines.some((l) => l.includes(nearWant)) && spRefWritten.length === 0,
      `exit ${spRef.status}; ${spRefLines.length} ASSEMBLE_ALT_LIMB_ISLAND line(s): ${spRefLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${spRefWritten.join(', ')}]`,
      "issue #608, bar 3: the margin is the cap's radius, not a licence — a joint more than twice it off the art names every island's distance and the radius and is refused, and so is one two islands lie within; the build writes nothing",
    );

    // Bar 4's mutant: the floor off (assemble's test-only islandFloor 0, every island a candidate — the rule before #608)
    // on the hand-split set, through assemble itself with the set's limbs and its run. The speck becomes a second island:
    // the thigh drops it (1 px) and the shin, which holds none of it, reads `dropped none` where the rule before #608
    // printed `dropped 1 (0 px)`. The same call with the floor on prints no island line.
    const spCfg = loadConfig(join(spGreenDir, 'config.json'));
    const spSetLimbs = { leg_r: (spCfg.limbs as Record<string, Limb>).leg_r };
    const spInput = (floor?: number): AssembleInput => ({
      source: readPng(join(spGreenDir, 'painting.png')),
      full: readWrapperLayers(join(spGreenDir, 'full_split_r')),
      head: readWrapperLayers(join(spGreenDir, 'head')),
      ...stageFields(spCfg),
      limbs: spSetLimbs,
      projectRule: DEFAULT_PROJECT_RULE,
      seamRule: 'near-white',
      limbIslands: setIslandSourcesOf608(spCfg.limbs as Record<string, Limb>, spSetLimbs),
      ...(floor === undefined ? {} : { islandFloor: floor }),
    });
    const spOn = assemble(spInput());
    const spOff = assemble(spInput(0));
    const spOffLines = islandLinesOf608('split_r', spOff.islands).map((l) => l.trim());
    const spOffWant = [
      'LINT set "split_r" thigh_r: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_r0 [26, 10] and leg_r1 [26, 30] (160 px), dropped 1 (1 px)',
      "LINT set \"split_r\" shin_r: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_r1 [26, 30] and foot_r [26, 52] (2.55 px off it, within its cap's radius 4) (186 px), dropped none",
    ];
    say(
      'BU223_THE_MUTANT_WITH_THE_FLOOR_OFF_MAKES_THE_SPECK_AN_ISLAND_AND_THE_HAND_SPLIT_SET_PRINTS_ISLAND_LINES',
      spOn.islands.length === 0 && JSON.stringify(spOffLines) === JSON.stringify(spOffWant) && ISLAND_FLOOR_SHARE_608 === 0.01,
      `floor ${ISLAND_FLOOR_SHARE_608}: ${spOn.islands.length} island count(s); floor 0: ${spOffLines.join(' | ') || 'none'}`,
      'issue #608, bar 4: the floor is what keeps the speck from being an island — with it off, the hand-split layer reads two islands and prints two lines; the shin\'s line, which holds none of the speck, says `dropped none` rather than `dropped 1 (0 px)`',
    );

    // BU240–BU243 — issue #603: a subset set's limb part counts its merged_px and its knee cap after #587's
    // exclusion. The fixture is #587's (scale 1 on the full run, the shorts, the two legs, the same bones and limbs)
    // with two changes. The legs part is the head run's `legwear`, continued below the head crop from the full run's
    // (`extend_below_crop`): HEAD_BOX [32, 0, 96, 64] source px is rig [16, 48) x [0, 32) at half a rig px per head-run
    // px, so the crop's bottom row is 32 - HEAD_BOTTOM_INSET (4) = 28, and every leg pixel on rows 28..49 is a copied
    // one (the painting is white off the figure, so growRim's ring adds none). And a base `kneepad` (`objects`),
    // [34, 42) x [28, 36), drawn after the legs, covers the left knee. One set, `straight_l`, paints the left leg from
    // row 10 in both runs and carries thigh_l and shin_l only. By hand, for the set: thigh_l's copied pixels are its
    // rows 28, 29 (16), every one under the kneepad: merged_px 0. shin_l's region is rows 30..49, 160 copied, of which
    // rows 30..35 (48) lie under the kneepad: merged_px 112. The knee's cap — at [38, 30], radius 4, BU200's 26 px on
    // rows 26..29 (4 + 6 + 8 + 8), all from the layer — loses rows 28 and 29 (8 + 8) to the kneepad: layer_px 10,
    // excluded_px 16, missing_px 0. #587's LINT: thigh_l 80 under bottomwear and 16 under kneepad, shin_l 64 (48 + 16).
    const kneeDir = join(dir, 'knee-sets');
    const KNEE_RED: [number, number, number] = [200, 40, 40];
    const KNEE_HEAD_BOTTOM = 32 - 4;
    const kneeFixture = (name: string, carry: boolean, withSets = true): string => {
      const d = join(kneeDir, name);
      const painting = newRaster(SOURCE_SIDE, SOURCE_SIDE);
      for (let y = 0; y < SOURCE_SIDE; y++) {
        for (let x = 0; x < SOURCE_SIDE; x++) {
          const rx = Math.floor(x / 2);
          const ry = Math.floor(y / 2);
          let c: [number, number, number] = [255, 255, 255];
          if (((rx >= 22 && rx < 30) || (rx >= 34 && rx < 42)) && ry >= 10 && ry < 50) c = [C[0], C[1], C[2]];
          if (rx >= 20 && rx < 44 && ry >= 8 && ry < 20) c = NAVY_SHORTS;
          if (rx >= 34 && rx < 42 && ry >= 28 && ry < 36) c = KNEE_RED;
          painting.data.set([c[0], c[1], c[2], 255], (y * SOURCE_SIDE + x) * 4);
        }
      }
      const kneeLayer: RunLayerSpec = { name: 'objects', depth: 0.3, rects: [{ x0: 34, y0: 28, x1: 42, y1: 36, colour: KNEE_RED }] };
      // A head-run rectangle from rig px: x = 16 + hx / 2, y = hy / 2.
      const headLegs = (rects: Array<[number, number, number, number]>): RunLayerSpec => ({ name: 'legwear', depth: 0.6, rects: rects.map(([x0, y0, x1, y1]) => ({ x0: (x0 - 16) * 2, y0: y0 * 2, x1: (x1 - 16) * 2, y1: y1 * 2, colour: C })) });
      const c = assembleConfig({ plan: [['legs', 'head', 'legwear'], ['bottomwear', 'full', 'bottomwear'], ['kneepad', 'full', 'objects']], extend: [{ part: 'legs', run: 'full', tag: 'legwear' }] });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 20] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 50] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 50] },
      ];
      c.limbs = {
        leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' }] },
        leg_l: { segments: [{ part: 'thigh_l', from: 'legs', bone: 'leg_l0' }, { part: 'shin_l', from: 'legs', bone: 'leg_l1', joint: 'knee' }] },
      };
      c.regions = { bottomwear: 'hip', kneepad: 'hip', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      if (withSets) {
        (c.assemble as Record<string, unknown>).alternates = [
          { name: 'straight_l', source: 'painting.png', full: 'full_straight_l', head: 'head_straight_l', parts: carry ? ['thigh_l', 'shin_l', 'bottomwear', 'kneepad'] : ['thigh_l', 'shin_l'] },
        ];
      }
      writeAssembleFixture(d, c, painting, {
        full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer, kneeLayer],
        head: [headLegs([[22, 20, 30, 32], [34, 20, 42, 32]])],
      });
      writeRun(join(d, 'full_straight_l'), [{ name: 'legwear', depth: 0.6, rects: [{ x0: 34, y0: 10, x1: 42, y1: 50, colour: C }] }, shortsLayer, kneeLayer]);
      writeRun(join(d, 'head_straight_l'), [headLegs([[34, 10, 42, 32]])]);
      // The set's own assemble, for the direct calls below: the base config with the set's one limb and no set.
      const own = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
      delete (own.assemble as Record<string, unknown>).alternates;
      own.limbs = { leg_l: (c.limbs as Record<string, unknown>).leg_l };
      own.regions = { bottomwear: 'hip', kneepad: 'hip', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      writeFileSync(join(d, 'config_set.json'), `${JSON.stringify(own, null, 2)}\n`);
      return d;
    };
    const kneeStage = (d: string, out: string, rule: 'base' | 'none'): { lines: string[]; result: ReturnType<typeof assemble> | null; failed: PartsError | null } => {
      const lines: string[] = [];
      const box: { result: ReturnType<typeof assemble> | null } = { result: null };
      const failed = refusals(() => {
        box.result = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setExclusion: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
      });
      return { lines, result: box.result, failed };
    };
    interface KneeCounts {
      merged: number;
      layer: number;
      excluded: number | null;
      missing: number;
    }
    const countsOf = (rec: PartRecord): KneeCounts => ({ merged: rec.merged_px, layer: rec.limb?.cap?.layer_px ?? 0, excluded: rec.limb?.cap?.excluded_px ?? null, missing: rec.limb?.cap?.missing_px ?? 0 });
    /** A limb part's record counts, and a hand count of its PNG: opaque px on rows >= 28 off the cap's upper half-disc (the merge), and the cap's upper-side disc pixels with alpha above 0 and at 0. */
    const kneeCount = (rec: PartRecord | undefined, png: string): { record: KneeCounts | null; png: { merged: number; capKept: number; capClear: number } | null } => {
      if (rec === undefined || !existsSync(png)) return { record: null, png: null };
      const img = readPng(png);
      const cap = rec.limb?.cap;
      const onCap = (x: number, y: number): boolean => cap !== undefined && (x + 0.5 - cap.at[0]) ** 2 + (y + 0.5 - cap.at[1]) ** 2 <= cap.radius * cap.radius && y + 0.5 - cap.at[1] <= 0;
      const alphaAt = (x: number, y: number): number => {
        const lx = x - rec.x;
        const ly = y - rec.y;
        return lx >= 0 && ly >= 0 && lx < img.width && ly < img.height ? img.data[(ly * img.width + lx) * 4 + 3] : 0;
      };
      let merged = 0;
      let capKept = 0;
      let capClear = 0;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          if (onCap(x, y)) {
            if (alphaAt(x, y) > 0) capKept++;
            else capClear++;
          } else if (y >= KNEE_HEAD_BOTTOM && alphaAt(x, y) > 8) merged++;
        }
      }
      return { record: countsOf(rec), png: { merged, capKept, capClear } };
    };
    const kneeSetRecs = (out: string): Map<string, PartRecord> => {
      const got = new Map<string, PartRecord>();
      if (!existsSync(join(out, 'parts.json'))) return got;
      for (const a of readParts(join(out, 'parts.json')).alternates ?? []) for (const p of a.records) got.set(p.name, p);
      return got;
    };
    const showKnee = (k: ReturnType<typeof kneeCount>): string =>
      k.record === null || k.png === null
        ? 'absent'
        : `record merged_px ${k.record.merged}, cap layer_px ${k.record.layer}, excluded_px ${k.record.excluded ?? 'absent'}, missing_px ${k.record.missing} | PNG merge px ${k.png.merged}, cap px kept ${k.png.capKept}, cleared ${k.png.capClear}`;

    const kneeGreenDir = kneeFixture('green', false);
    const kneeGreenOut = join(kneeGreenDir, 'out');
    const kneeGreen = kneeStage(kneeGreenDir, kneeGreenOut, 'base');
    const kneeRecs = kneeSetRecs(kneeGreenOut);
    const thighK = kneeCount(kneeRecs.get('thigh_l'), join(kneeGreenOut, 'parts', 'straight_l_thigh_l.png'));
    const shinK = kneeCount(kneeRecs.get('shin_l'), join(kneeGreenOut, 'parts', 'straight_l_shin_l.png'));
    const kneeLint = kneeGreen.lines.filter((l) => l.includes('LINT set "')).map((l) => l.trim());
    const kneeLintWant = ['LINT set "straight_l" thigh_l: 80 px under bottomwear excluded', 'LINT set "straight_l" thigh_l: 16 px under kneepad excluded', 'LINT set "straight_l" shin_l: 64 px under kneepad excluded'];
    say(
      'BU240_A_SET_SHIN_UNDER_A_BASE_KNEEPAD_COUNTS_ITS_MERGED_PX_AND_ITS_KNEE_CAP_AFTER_THE_EXCLUSION_AS_ITS_PNG_HOLDS_THEM',
      kneeGreen.failed === null &&
        JSON.stringify(thighK.record) === JSON.stringify({ merged: 0, layer: 0, excluded: null, missing: 0 }) &&
        thighK.png?.merged === 0 &&
        JSON.stringify(shinK.record) === JSON.stringify({ merged: 112, layer: 10, excluded: 16, missing: 0 }) &&
        shinK.png?.merged === 112 &&
        shinK.png.capKept === 10 &&
        shinK.png.capClear === 16 &&
        JSON.stringify(kneeLint) === JSON.stringify(kneeLintWant),
      `${kneeGreen.failed === null ? 'assembles' : kneeGreen.failed.problems.map((q) => q.code).join(', ')}; thigh_l ${showKnee(thighK)}; shin_l ${showKnee(shinK)}; LINT ${kneeLint.join(' | ') || 'none'}`,
      'issue #603: a record\'s counts add up to the part\'s PNG — the set\'s shin holds 112 merged pixels and 10 of its cap\'s 26 once the kneepad\'s are excluded, and its record says 112, layer_px 10 and excluded_px 16 (by hand: 160 - 48, 26 - 16), where the counts before #603 said 160 and 26; the thigh\'s 16 merged pixels all lie under the kneepad, merged_px 0',
    );

    // Bar 3's mutant: the same set assembled directly, with the counts read before the exclusion (a test-only input of assemble()).
    const kneeBase = kneeGreen.result;
    const kneeOwn = (rule: 'after' | 'before'): ReturnType<typeof assemble> | null => {
      if (kneeBase === null) return null;
      const box: { r: ReturnType<typeof assemble> | null } = { r: null };
      refusals(() => {
        box.r = assemble({
          source: readPng(join(kneeGreenDir, 'painting.png')),
          full: readWrapperLayers(join(kneeGreenDir, 'full_straight_l')),
          head: readWrapperLayers(join(kneeGreenDir, 'head_straight_l')),
          ...stageFields(loadConfig(join(kneeGreenDir, 'config_set.json'))),
          projectRule: DEFAULT_PROJECT_RULE,
          seamRule: 'near-white',
          exclude: setExclusionsOf603(kneeBase.images, 64, 64, ['thigh_l', 'shin_l'], new Set(['thigh_l', 'shin_l'])),
          exclusionCounts: rule,
        });
      });
      return box.r;
    };
    const ownCounts = (r: ReturnType<typeof assemble> | null, name: string): KneeCounts | null => {
      const rec = r?.parts.parts.find((p) => p.name === name);
      return rec === undefined ? null : countsOf(rec);
    };
    const ownAfter = kneeOwn('after');
    const ownBefore = kneeOwn('before');
    const pngOf = (r: ReturnType<typeof assemble> | null, name: string): string => {
      const im = r?.images.find((q) => q.record.name === name);
      return im === undefined ? 'absent' : createHash('sha256').update(encodePngBytes(im.image)).digest('hex').slice(0, 12);
    };
    say(
      'BU241_THE_MUTANT_THAT_READS_THE_COUNTS_BEFORE_THE_EXCLUSION_PUTS_160_MERGED_AND_26_CAP_PX_ON_A_PNG_THAT_HOLDS_112_AND_10',
      shinK.record !== null &&
        JSON.stringify(ownCounts(ownAfter, 'shin_l')) === JSON.stringify(shinK.record) &&
        JSON.stringify(ownCounts(ownAfter, 'thigh_l')) === JSON.stringify(thighK.record) &&
        JSON.stringify(ownCounts(ownBefore, 'shin_l')) === JSON.stringify({ merged: 160, layer: 26, excluded: null, missing: 0 }) &&
        ownCounts(ownBefore, 'thigh_l')?.merged === 16 &&
        ['thigh_l', 'shin_l'].every((n) => pngOf(ownBefore, n) !== 'absent' && pngOf(ownBefore, n) === pngOf(ownAfter, n)),
      `direct assemble, counts after: shin_l ${JSON.stringify(ownCounts(ownAfter, 'shin_l'))}, thigh_l ${JSON.stringify(ownCounts(ownAfter, 'thigh_l'))}; before: shin_l ${JSON.stringify(ownCounts(ownBefore, 'shin_l'))}, thigh_l ${JSON.stringify(ownCounts(ownBefore, 'thigh_l'))}; PNG sha256[:12] after ${['thigh_l', 'shin_l'].map((n) => pngOf(ownAfter, n)).join(' ')}, before ${['thigh_l', 'shin_l'].map((n) => pngOf(ownBefore, n)).join(' ')}`,
      'issue #603, bar 3: the same PNGs under both readings, and the counts go red when read before the exclusion — the shin\'s record says 160 merged and 26 from the layer over a PNG that holds 112 and 10, and the thigh\'s 16 merged over none; read after, the direct call writes BU240\'s records',
    );

    // Bar 2: a set that carries the kneepad and the shorts excludes nothing — its bytes are the same under either rule,
    // its cap writes no excluded_px — and the base's parts are the bytes a build with no set writes.
    const kneeCarryDir = kneeFixture('carry', true);
    const kneeCarryBase = kneeStage(kneeCarryDir, join(kneeCarryDir, 'out-base'), 'base');
    const kneeCarryNone = kneeStage(kneeCarryDir, join(kneeCarryDir, 'out-none'), 'none');
    const kneeNoSetsDir = kneeFixture('no-sets', false, false);
    const kneeNoSets = kneeStage(kneeNoSetsDir, join(kneeNoSetsDir, 'out'), 'base');
    const kneeBaseNames = ['thigh_r', 'shin_r', 'thigh_l', 'shin_l', 'bottomwear', 'kneepad'];
    const kneeCarryFiles = ['parts.json', 'painting_in_rig.png', ...kneeBaseNames.map((n) => join('parts', `${n}.png`)), ...['thigh_l', 'shin_l', 'bottomwear', 'kneepad'].map((n) => join('parts', `straight_l_${n}.png`))];
    const kneeCarryDiffer = kneeCarryFiles.filter((f) => !existsSync(join(kneeCarryDir, 'out-base', f)) || !existsSync(join(kneeCarryDir, 'out-none', f)) || digest(join(kneeCarryDir, 'out-base', f)) !== digest(join(kneeCarryDir, 'out-none', f)));
    const kneeCarryJson = existsSync(join(kneeCarryDir, 'out-base', 'parts.json')) ? readFileSync(join(kneeCarryDir, 'out-base', 'parts.json'), 'utf8') : '';
    const kneeBaseDiffer = kneeBaseNames.filter((n) => digest(join(kneeGreenOut, 'parts', `${n}.png`)) === 'absent' || digest(join(kneeGreenOut, 'parts', `${n}.png`)) !== digest(join(kneeNoSetsDir, 'out', 'parts', `${n}.png`)));
    const kneeBaseRecs =
      existsSync(join(kneeGreenOut, 'parts.json')) &&
      existsSync(join(kneeNoSetsDir, 'out', 'parts.json')) &&
      JSON.stringify(readParts(join(kneeGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(kneeNoSetsDir, 'out', 'parts.json')).parts);
    say(
      'BU242_A_SET_THAT_CARRIES_THE_KNEEPAD_EXCLUDES_NOTHING_WRITES_THE_BYTES_IT_WROTE_BEFORE_AND_THE_BASE_IS_THE_NO_SET_BUILD',
      kneeCarryBase.failed === null && kneeCarryNone.failed === null && kneeNoSets.failed === null && kneeCarryDiffer.length === 0 && kneeCarryJson !== '' && !kneeCarryJson.includes('excluded_px') && kneeBaseDiffer.length === 0 && kneeBaseRecs,
      `carry "base" ${kneeCarryBase.failed === null ? 'assembles' : kneeCarryBase.failed.problems.map((q) => q.code).join(', ')}, "none" ${kneeCarryNone.failed === null ? 'assembles' : kneeCarryNone.failed.problems.map((q) => q.code).join(', ')}; ${kneeCarryFiles.length} file(s) compared, differing: ${kneeCarryDiffer.join(', ') || 'none'}; excluded_px in its parts.json: ${kneeCarryJson.includes('excluded_px')}; base PNGs differing from the no-set build: ${kneeBaseDiffer.join(', ') || 'none'}; base records equal: ${kneeBaseRecs}`,
      'issue #603, bar 2: the recount moves only what the exclusion took — a set with nothing excluded, and the base, write the bytes they wrote before',
    );

    // The reader: excluded_px is a count above 0, written only when the exclusion took a cap pixel. readParts holds a
    // `parts` record's cap to its rules (an alternate set's records it reads as written), so the plant is the base
    // shin_l's cap carrying the key.
    const kneeJson = existsSync(join(kneeGreenOut, 'parts.json')) ? readFileSync(join(kneeGreenOut, 'parts.json'), 'utf8') : '';
    const plantExcluded = (label: string, value: number): string => {
      const f = join(kneeGreenOut, `planted-${label}.json`);
      const doc = JSON.parse(kneeJson) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
      const cap = doc.parts.find((q) => q.name === 'shin_l')?.limb?.cap;
      if (cap === undefined) return 'no base shin_l cap';
      cap.excluded_px = value;
      writeFileSync(f, `${JSON.stringify(doc, null, 2)}\n`);
      const e = refusals(() => readParts(f));
      return e === null ? 'reads' : e.problems.map((q) => `${q.code} ${q.object}`).join(', ');
    };
    const planted16 = kneeJson === '' ? 'absent' : plantExcluded('sixteen', 16);
    const planted0 = kneeJson === '' ? 'absent' : plantExcluded('zero', 0);
    const plantedHalf = kneeJson === '' ? 'absent' : plantExcluded('half', 1.5);
    say(
      'BU243_THE_READER_REFUSES_A_CAP_EXCLUDED_PX_OF_0_OR_NOT_A_COUNT_AND_READS_A_COUNT_ABOVE_0',
      kneeJson.includes('"excluded_px": 16') && refusals(() => readParts(join(kneeGreenOut, 'parts.json'))) === null && planted16 === 'reads' && /^PARTS_FIELD_TYPE .*"cap"$/.test(planted0) && /^PARTS_FIELD_TYPE .*"cap"$/.test(plantedHalf),
      `written: excluded_px 16 on the set's shin ${kneeJson.includes('"excluded_px": 16')}; the base shin_l's cap with excluded_px 16: ${planted16}; 0: ${planted0}; 1.5: ${plantedHalf}`,
      'issue #603: excluded_px is a known cap key written only when the exclusion took a cap pixel, so 0 is a record no assemble writes, and a fraction is no pixel count',
    );
}
