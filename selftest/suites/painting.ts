import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANVAS as PAINT_CANVAS, figureJoints as paintJoints, FIGURE as PAINT_FIGURE, keypointFile as paintKeypointFile, mutant as paintMutant, paint as paintFigure } from '../../fixtures/painting.ts';
import { choosePerson, parseKeypoints } from '../../src/keypoints.ts';
import { backgroundMask, checkPainting, DEFAULT_PAINTING_FORM, isPaintingForm, linePixels, PAINTING_FORMS, PAINTING_GAPS, PAINTING_JOINTS, paintingFormOf, pixelOf, readPainting } from '../../src/paintcheck.ts';
import { encodePngBytes, newRaster, type Raster } from '../../src/raster/index.ts';
import { KEYPOINT_NAMES } from '../../src/skeleton.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type RunCli = (args: string[]) => { status: number; out: string };

/**
 * `painting` (issue #350): the check that runs before See-through, on flat-colour figures whose every gap is counted
 * by hand (`fixtures/painting.ts`). One passing figure, and a mutant per rule beside it.
 */
function runPaintingSuite(runCli: RunCli): number {
  section('painting: what a painting must be before See-through runs on it');
  const { say, bad } = counter();
  const dir = temp('painting');
  try {
    const person = (joints: Record<string, unknown>): ReturnType<typeof choosePerson> => {
      const f = parseKeypoints(paintKeypointFile(joints as ReturnType<typeof paintJoints>), 'kp.json');
      return choosePerson(f, undefined, 'kp.json');
    };
    const judge = (blocks: Parameters<typeof paintFigure>[0], joints: Record<string, unknown>, ground?: Parameters<typeof paintFigure>[1]): ReturnType<typeof checkPainting> =>
      checkPainting(paintFigure(blocks, ground), person(joints), 'p.png', 'kp.json');
    const codeList = (r: ReturnType<typeof checkPainting>): string => r.problems.map((p) => `${p.code} ${p.object}`).join('; ') || 'nothing';

    // PG01: the passing figure, on white and on a transparent ground, with a white highlight enclosed by the torso under a joint.
    const pass = judge(PAINT_FIGURE, paintJoints());
    const clear = judge(PAINT_FIGURE, paintJoints(), [0, 0, 0, 0]);
    const bg = backgroundMask(paintFigure(PAINT_FIGURE));
    const highlightIsFigure = bg[95 * PAINT_CANVAS[0] + 52] === 0;
    // By hand: the figure is the blocks' union. head 20x25 = 500, shoulders 70x7 = 490, torso 30x58 = 1740, arms 2 x 8x68 = 1088,
    // legs 2 x 9x85 = 1530 (the highlight lies inside the torso): 5,348 px of the 24,000.
    say(
      'PG01_A_FIGURE_WITH_ARMS_HANDS_AND_LEGS_APART_ON_A_PLAIN_GROUND_PASSES',
      pass.problems.length === 0 && clear.problems.length === 0 && highlightIsFigure &&
        pass.lines[0] === '  painting 120x200: background 18652 px, figure 5348 px; border 636 px, 0 not background-coloured' &&
        pass.lines[1] === '  joints: 16 observed, 16 on the figure' &&
        pass.lines.length === 2 + PAINTING_GAPS.length,
      `${pass.lines.map((l) => l.trim()).join(' | ')}; on alpha 0: ${codeList(clear)}; the white highlight under r_hip is figure: ${highlightIsFigure}`,
      'the positive control: every rule must stay quiet on a figure that holds every requirement, and a white patch the figure encloses (a white blouse inside its line art) is not background, or a joint on it would read as off the figure',
    );

    // #1877: distinguish the border seed from an enclosed highlight and count both exactly when they connect.
    {
      const image = newRaster(3, 3);
      for (let p = 0; p < 9; p++) image.data.set([30, 60, 90, 255], p * 4);
      image.data[3] = 8;
      image.data.set([235, 236, 236, 255], 4);
      image.data.set([236, 236, 236, 255], 16);
      const kp = { ...paintKeypointFile({}), width: 3, height: 3 };
      const pixelPerson = choosePerson(parseKeypoints(kp, 'pixels.json'), undefined, 'pixels.json');
      const closed = readPainting(image, pixelPerson);
      say('PG1877_01_BACKGROUND_TALLY_INCLUDES_PIXEL_ZERO_AND_EXCLUDES_DIAGONAL_GROUND',
        closed.backgroundPx === 1 && closed.figurePx === 8 && closed.opaquePx === 8 &&
          closed.border === 8 && closed.borderNotGround === 7 && JSON.stringify(closed.firstBorderNotGround) === '[1,0]',
        JSON.stringify(closed), 'The transparent corner is background. The near-white centre touches it only diagonally.');
      image.data[4] = 236;
      const open = readPainting(image, pixelPerson, 'illustration');
      say('PG1877_02_OPENING_AXIAL_PATH_CHANGES_BACKGROUND_AND_BORDER_TALLIES',
        open.backgroundPx === 3 && open.figurePx === 6 && open.opaquePx === 8 &&
          open.border === 8 && open.borderNotGround === 6 && JSON.stringify(open.firstBorderNotGround) === '[2,0]',
        JSON.stringify(open), 'One channel crossing the ground threshold connects the corner to the centre without changing opacity.');
    }

    // PG02-PG07: one mutant per rule, each refused by name and nothing else.
    const cases: Array<[string, Parameters<typeof paintMutant>[0], string, string]> = [
      ['PG02_AN_ARM_PAINTED_AGAINST_THE_BODY_IS_REFUSED_BY_THE_WRIST_TO_HIP_GAP', 'armsDown', 'PAINTING_ARM_CLEAR painting p.png right arm (r_wrist to r_hip)', 'an arm against the body is cut by See-through into a sleeve layer that holds the torso, and no bone can swing it clear; the left arm stays clear, so the line between the wrists still crosses its gap'],
      ['PG03_CLASPED_HANDS_ARE_REFUSED_AND_SO_ARE_THE_ARMS_THEY_CLOSE_ON_THE_BODY', 'clasped', 'PAINTING_ARM_CLEAR painting p.png right arm (r_wrist to r_hip); PAINTING_ARM_CLEAR painting p.png left arm (l_wrist to l_hip); PAINTING_HANDS_APART painting p.png hands (r_wrist to l_wrist)', 'hands that meet are one handwear layer and two arms that cannot move apart; meeting, they close a loop of arms round the torso, so each arm-to-body gap is enclosed and both arms are refused beside the hands'],
      ['PG04_LEGS_PAINTED_TOGETHER_ARE_REFUSED_AT_THE_KNEES_AND_THE_ANKLES', 'legsTogether', 'PAINTING_LEGS_APART painting p.png knees (r_knee to l_knee); PAINTING_LEGS_APART painting p.png ankles (r_ankle to l_ankle)', 'the leg chain needs the legs painted apart, and the limb cut (#349) cuts at the knee: two legs that touch are one column See-through cannot split'],
      ['PG05_A_JOINT_OFF_THE_FIGURE_IS_REFUSED_BY_NAME', 'offFigure', 'PAINTING_JOINT_ON_FIGURE kp.json person "a" joint nose', 'a joint on the background is a keypoint file measured on another painting, or a limb that is not where the file says; every later reading of the joints would be wrong'],
      ['PG06_A_BACKGROUND_THAT_IS_NOT_PLAIN_IS_REFUSED', 'busy', 'PAINTING_BACKGROUND_PLAIN painting p.png', 'scenery, a floor or a gradient at the edge is read by See-through as more figure; the border is where a plain light background is measured'],
      ['PG07_A_JOINT_THE_GAP_RULES_READ_THAT_IS_NOT_OBSERVED_IS_REFUSED', 'unstated', 'PAINTING_JOINTS_STATED kp.json person "a" joint r_wrist', 'a wrist the painting does not show is a hand nothing can rig, and a gap rule with no joint would read nothing and pass'],
    ];
    for (const [name, kind, want, why] of cases) {
      const [blocks, joints] = paintMutant(kind);
      const r = judge(blocks, joints);
      say(name, codeList(r) === want && pass.problems.length === 0, `${kind}: ${codeList(r)}${r.problems[0] === undefined ? '' : ` — ${r.problems[0].detail}`}`, why);
    }

    // PG08: the definitions the rules rest on, against hand counts.
    const line = linePixels([0, 0], [3, 1.5], 10, 10);
    const edge = pixelOf([120, 200], 120, 200);
    const flat = linePixels([5, 5], [5, 5], 10, 10);
    say(
      'PG08_THE_LINE_IS_SAMPLED_ONCE_PER_PIXEL_CROSSED_AND_A_POINT_ON_THE_EDGE_IS_THE_LAST_PIXEL',
      JSON.stringify(line) === '[[0,0],[1,0],[2,1],[3,1]]' && JSON.stringify(edge) === '[119,199]' && flat.length === 2 && PAINTING_JOINTS.length === 8,
      `(0, 0) to (3, 1.5): ${JSON.stringify(line)} (n = ceil(3) = 3, four points: 0, 1, 2, 3 in x; 0, 0.5, 1, 1.5 in y, floored); (120, 200) on 120x200 -> ${JSON.stringify(edge)}; a zero-length line -> ${flat.length} samples`,
      'a gap is one background pixel on the line, so the line must visit every pixel it crosses; a joint the keypoint reader accepts on the right or bottom edge must read a pixel of the image',
    );

    // PG09: the command, end to end: the passing figure exits 0, a mutant exits 1 with every FAIL line pointing at its row,
    // the pointer answers, and a usage error and a painting of another size are refused.
    const write = (name: string, blocks: Parameters<typeof paintFigure>[0], joints: Record<string, unknown>): [string, string] => {
      const png = join(dir, `${name}.png`);
      const kp = join(dir, `${name}.json`);
      writeFileSync(png, encodePngBytes(paintFigure(blocks)));
      writeFileSync(kp, JSON.stringify(paintKeypointFile(joints as ReturnType<typeof paintJoints>)));
      return [png, kp];
    };
    const [okPng, okKp] = write('pass', PAINT_FIGURE, paintJoints());
    const ok = runCli(['painting', '--keypoints', okKp, okPng]);
    const again = runCli(['painting', '--keypoints', okKp, okPng]);
    const [legsPng, legsKp] = write('legs', ...paintMutant('legsTogether'));
    const legs = runCli(['painting', '--keypoints', legsKp, legsPng]);
    const fails = legs.out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    const guide = runCli(['guide', 'PAINTING_LEGS_APART']);
    const noKp = runCli(['painting', okPng]);
    const small = newRaster(60, 100);
    small.data.fill(255);
    const smallPng = join(dir, 'small.png');
    writeFileSync(smallPng, encodePngBytes(small));
    const size = runCli(['painting', '--keypoints', okKp, smallPng]);
    say(
      'PG09_THE_COMMAND_PASSES_REFUSES_WITH_THE_POINTER_AND_HOLDS_ITS_INPUTS',
      ok.status === 0 && ok.out === again.out && ok.out.includes('  PASS  the painting holds every requirement') &&
        legs.status === 1 && fails.length === 2 && fails.every((l) => l.startsWith('  FAIL  PAINTING_LEGS_APART: ') && l.endsWith(' (see rig-parts guide PAINTING_LEGS_APART)')) &&
        guide.status === 0 && guide.out.includes('<a id="PAINTING_LEGS_APART"></a>') &&
        noKp.status === 2 && noKp.out.includes('FAIL  USAGE: painting needs --keypoints') &&
        size.status === 1 && size.out.includes('FAIL  KEYPOINTS_IMAGE_SIZE:'),
      `pass -> exit ${ok.status}, same bytes twice: ${ok.out === again.out}; legs together -> exit ${legs.status}, ${fails.length} FAIL line(s): ${fails[0]?.trim() ?? 'none'}; guide PAINTING_LEGS_APART -> exit ${guide.status}; no --keypoints -> exit ${noKp.status}; a 60x100 painting under a 120x200 file -> exit ${size.status}, ${size.out.split('\n').find((l) => l.includes('FAIL'))?.trim() ?? 'no FAIL line'}`,
      'the check is for an agent that cannot see the painting: its answer is the exit code and the named lines, each with the command that prints what to change, and a keypoint file measured on another image is not read against this one',
    );

    // PG10-PG12 (issue #372): a hip under a skirt is `occluded`, the honest state, and is read when the arm's line from it is
    // well defined — the hip carries a position (inside the image, KEYPOINTS_POSITION_INSIDE) and its pixel is figure.
    const occludedHips = { ...paintJoints(), r_hip: { state: 'occluded', at: [52, 95] }, l_hip: { state: 'occluded', at: [68, 95] } };
    const occ = judge(PAINT_FIGURE, occludedHips);
    const strip = (l: string): string => l.replace(/ \((?:r|l)_hip occluded, read at its position\)$/, '');
    say(
      'PG10_OCCLUDED_HIPS_WITH_A_POSITION_ON_THE_FIGURE_ARE_READ_AND_PASS_WITH_THE_SAME_GAPS',
      occ.problems.length === 0 &&
        occ.lines[1] === '  joints: 14 observed, 2 occluded with a position (r_hip, l_hip), 16 on the figure' &&
        occ.lines.length === pass.lines.length &&
        occ.lines[2] === `${pass.lines[2]} (r_hip occluded, read at its position)` &&
        occ.lines[3] === `${pass.lines[3]} (l_hip occluded, read at its position)` &&
        occ.lines.slice(2).map(strip).join('|') === pass.lines.slice(2).join('|'),
      `${occ.lines.map((l) => l.trim()).join(' | ')}; refusals: ${codeList(occ)}`,
      'a skirt hides the hips on most clothed figures (issue #372: every candidate of 24), and the keypoint spec says so with "occluded"; refusing that state taught a writer to call an estimate "observed". The arm gap read from an occluded hip with a position is the same line, so it must count the same pixels as the observed hip did',
    );
    const unplaced = { ...paintJoints(), r_hip: { state: 'occluded' }, l_hip: { state: 'missing' }, l_knee: { state: 'occluded', at: [68, 140] } };
    const un = judge(PAINT_FIGURE, unplaced);
    say(
      'PG11_A_HIP_WITH_NO_POSITION_IS_STILL_REFUSED_AND_ONLY_A_HIP_MAY_BE_OCCLUDED',
      codeList(un) === 'PAINTING_JOINTS_STATED kp.json person "a" joint r_hip; PAINTING_JOINTS_STATED kp.json person "a" joint l_hip; PAINTING_JOINTS_STATED kp.json person "a" joint l_knee' &&
        un.problems[0].detail.startsWith('is occluded with no position; observed or occluded with a position is required') &&
        un.problems[1].detail.startsWith('is missing with no position;') &&
        un.problems[2].detail.startsWith('is occluded at [68, 140]; observed with a position is required') &&
        un.lines.filter((l) => l.startsWith('  gap ')).length === 2,
      `${codeList(un)}; details: ${un.problems.map((p) => p.detail.split(';')[0]).join(' / ')}; ${un.lines.filter((l) => l.startsWith('  gap ')).length} gap line(s) read`,
      'an occluded hip with no position gives the arm rule no line, and a rule with no line reads nothing and passes; a knee is not a hip — an occluded knee is a leg the knee gap cannot be read on, so it stays refused',
    );
    const offHip = { ...paintJoints(), r_hip: { state: 'occluded', at: [40, 95] } };
    const off = judge(PAINT_FIGURE, offHip);
    say(
      'PG12_AN_OCCLUDED_HIP_ON_THE_BACKGROUND_IS_REFUSED_AND_DOES_NOT_MAKE_THE_ARM_GAP',
      codeList(off) === 'PAINTING_JOINT_ON_FIGURE kp.json person "a" joint r_hip' &&
        off.problems[0].detail.startsWith('is occluded at [40, 95], and pixel [40, 95] is background') &&
        off.problems[0].detail.endsWith("an occluded hip is read only from a point on the figure, or the arm's gap would be the hip's own background"),
      `${codeList(off)}${off.problems[0] === undefined ? '' : ` — ${off.problems[0].detail}`}`,
      'an estimated hip placed in the gap between the arm and the torso would put a background pixel at the end of the arm\'s own line: the arm rule would pass on the estimate, not on the painting',
    );

    // PG13-PG16 (issue #931): framed illustrations (`--form illustration`).
    // Build a 120x110 framed illustration cropped above the knees over a painted room ([80, 70, 65, 255]),
    // with the character's white skirt ([250, 250, 250, 255]) touching the bottom crop border at y = 90..110
    // under r_hip [52, 95] and l_hip [68, 95], arms against the torso, hands clasped, and knees/ankles missing.
    const framedW = 120;
    const framedH = 110;
    const makeFramedIllustration = (unpaintedAt?: [number, number]): Raster => {
      const r = newRaster(framedW, framedH);
      for (let i = 0; i < framedW * framedH; i++) {
        r.data[i * 4] = 80;
        r.data[i * 4 + 1] = 70;
        r.data[i * 4 + 2] = 65;
        r.data[i * 4 + 3] = 255;
      }
      const fill = (x0: number, y0: number, w: number, h: number, rgba: readonly [number, number, number, number]): void => {
        for (let y = y0; y < y0 + h; y++) {
          for (let x = x0; x < x0 + w; x++) {
            const o = (y * framedW + x) * 4;
            r.data[o] = rgba[0];
            r.data[o + 1] = rgba[1];
            r.data[o + 2] = rgba[2];
            r.data[o + 3] = rgba[3];
          }
        }
      };
      // Head, torso, arms against the torso, and a white skirt panel on the subject's left touching y = 109 (bottom border).
      fill(50, 12, 20, 25, [40, 50, 70, 255]);
      fill(37, 37, 46, 73, [40, 50, 70, 255]);
      fill(60, 90, 15, 20, [250, 250, 250, 255]);
      if (unpaintedAt !== undefined) {
        const o = (unpaintedAt[1] * framedW + unpaintedAt[0]) * 4;
        r.data[o] = 0;
        r.data[o + 1] = 0;
        r.data[o + 2] = 0;
        r.data[o + 3] = 0;
      }
      return r;
    };
    const framedJoints: Record<string, unknown> = {
      ...paintJoints(),
      r_elbow: { state: 'observed', at: [41, 65] },
      l_elbow: { state: 'observed', at: [79, 65] },
      r_wrist: { state: 'observed', at: [56, 88] },
      l_wrist: { state: 'observed', at: [64, 88] },
      r_hip: { state: 'occluded', at: [52, 95] },
      l_hip: { state: 'occluded', at: [68, 95] },
      r_knee: { state: 'missing' },
      l_knee: { state: 'missing' },
      r_ankle: { state: 'missing' },
      l_ankle: { state: 'missing' },
    };
    const framedKpObj = {
      ...paintKeypointFile(framedJoints as ReturnType<typeof paintJoints>),
      width: framedW,
      height: framedH,
    };
    const framedPerson = choosePerson(parseKeypoints(framedKpObj, 'framed.json'), undefined, 'framed.json');
    const framedRaster = makeFramedIllustration();
    const framedStandee = checkPainting(framedRaster, framedPerson, 'framed.png', 'framed.json', 'standee');
    const framedIllust = checkPainting(framedRaster, framedPerson, 'framed.png', 'framed.json', 'illustration');
    const skipLines = framedIllust.lines.filter((l) => l.startsWith('  SKIP  '));
    const framedPng = join(dir, 'framed.png');
    const framedKp = join(dir, 'framed.json');
    writeFileSync(framedPng, encodePngBytes(framedRaster));
    writeFileSync(framedKp, JSON.stringify(framedKpObj));
    const cliFramedStandee = runCli(['painting', '--keypoints', framedKp, framedPng]);
    const cliFramedIllust = runCli(['painting', '--form', 'illustration', '--keypoints', framedKp, framedPng]);
    say(
      'PG13_FRAMED_ILLUSTRATION_SKIPS_STANDEE_BORDER_GAP_AND_NEAR_WHITE_FLOOD_RULES_WITH_REASONS',
      framedStandee.problems.length > 0 &&
        codeList(framedStandee) ===
          [
            'PAINTING_BACKGROUND_PLAIN painting framed.png',
            'PAINTING_JOINTS_STATED framed.json person "a" joint r_knee',
            'PAINTING_JOINTS_STATED framed.json person "a" joint l_knee',
            'PAINTING_JOINTS_STATED framed.json person "a" joint r_ankle',
            'PAINTING_JOINTS_STATED framed.json person "a" joint l_ankle',
            'PAINTING_JOINT_ON_FIGURE framed.json person "a" joint l_hip',
            'PAINTING_ARM_CLEAR painting framed.png right arm (r_wrist to r_hip)',
            'PAINTING_HANDS_APART painting framed.png hands (r_wrist to l_wrist)',
          ].join('; ') &&
        framedIllust.problems.length === 0 &&
        skipLines.length === 6 &&
        skipLines[0].startsWith('  SKIP  PAINTING_BACKGROUND_PLAIN: framed illustration;') &&
        skipLines[1].startsWith('  SKIP  PAINTING_JOINTS_STATED (standee gap joints): framed illustration;') &&
        skipLines[2].startsWith('  SKIP  PAINTING_JOINT_ON_FIGURE (near-white border flood): framed illustration;') &&
        skipLines[3].startsWith('  SKIP  PAINTING_ARM_CLEAR: framed illustration;') &&
        skipLines[4].startsWith('  SKIP  PAINTING_HANDS_APART: framed illustration;') &&
        skipLines[5].startsWith('  SKIP  PAINTING_LEGS_APART: framed illustration;') &&
        cliFramedStandee.status === 1 &&
        cliFramedIllust.status === 0 &&
        cliFramedIllust.out.includes('rig-parts painting (--form illustration):') &&
        cliFramedIllust.out.includes('standee background and gap rules reported SKIP above, not passed'),
      `standee -> ${framedStandee.problems.length} refusal(s) (${codeList(framedStandee)}); illustration -> ${framedIllust.problems.length} refusal(s), ${skipLines.length} SKIP line(s), CLI exit ${cliFramedIllust.status}`,
      'a framed illustration with a painted room, cropped legs, arms against the torso, and a white skirt panel touching the bottom crop edge fails every standee rule (including false PAINTING_JOINT_ON_FIGURE on l_hip where backgroundMask floods from the crop border into the white skirt); under --form illustration those rules report SKIP with the reason, never PASS',
    );

    // PG14: planted failures for the paintcheck rules that still apply under --form illustration
    // (PAINTING_JOINTS_STATED when 0 joints carry a position; PAINTING_JOINT_ON_FIGURE when a joint lands on an unpainted pixel).
    const emptyJoints: Record<string, unknown> = {};
    for (const n of KEYPOINT_NAMES) emptyJoints[n] = { state: n === 'r_hip' ? 'occluded' : 'missing' };
    const emptyKpObj = {
      ...paintKeypointFile(emptyJoints as ReturnType<typeof paintJoints>),
      width: framedW,
      height: framedH,
    };
    const emptyPerson = choosePerson(parseKeypoints(emptyKpObj, 'empty.json'), undefined, 'empty.json');
    const emptyIllust = checkPainting(framedRaster, emptyPerson, 'framed.png', 'empty.json', 'illustration');
    const emptyKp = join(dir, 'empty.json');
    writeFileSync(emptyKp, JSON.stringify(emptyKpObj));
    const cliEmptyIllust = runCli(['painting', '--form', 'illustration', '--keypoints', emptyKp, framedPng]);

    const unpaintedRaster = makeFramedIllustration([60, 22]); // nose is at [60, 22]
    const unpaintedIllust = checkPainting(unpaintedRaster, framedPerson, 'unpainted.png', 'framed.json', 'illustration');
    const unpaintedPng = join(dir, 'unpainted.png');
    writeFileSync(unpaintedPng, encodePngBytes(unpaintedRaster));
    const cliUnpaintedIllust = runCli(['painting', '--form', 'illustration', '--keypoints', framedKp, unpaintedPng]);
    say(
      'PG14_FRAMED_ILLUSTRATION_STILL_REFUSES_EMPTY_JOINTS_AND_JOINTS_ON_UNPAINTED_PIXELS',
      codeList(emptyIllust) === 'PAINTING_JOINTS_STATED empty.json person "a"' &&
        emptyIllust.problems[0].detail.includes('states 0 joints with a position') &&
        cliEmptyIllust.status === 1 &&
        cliEmptyIllust.out.includes('FAIL  PAINTING_JOINTS_STATED:') &&
        codeList(unpaintedIllust) === 'PAINTING_JOINT_ON_FIGURE framed.json person "a" joint nose' &&
        unpaintedIllust.problems[0].detail.includes('pixel [60, 22] is unpainted (alpha 0 <= 8)') &&
        cliUnpaintedIllust.status === 1 &&
        cliUnpaintedIllust.out.includes('FAIL  PAINTING_JOINT_ON_FIGURE:'),
      `0 stated joints -> ${codeList(emptyIllust)} (CLI exit ${cliEmptyIllust.status}); unpainted nose pixel -> ${codeList(unpaintedIllust)} (CLI exit ${cliUnpaintedIllust.status})`,
      'propose --keypoints places bones only from joints with a position, and inputs refuses a translucent painting (INPUTS_PAINTING_OPAQUE): an empty keypoint person or a joint on an unpainted pixel still predicts a downstream failure on a framed illustration',
    );

    // PG15: planted failures for the source and keypoint contract rules under --form illustration
    // (PAINTING_SOURCE_PRESENT, PAINTING_SOURCE_DECODES, KEYPOINTS_IMAGE_SIZE, KEYPOINTS_POSITION_INSIDE, KEYPOINTS_PERSON_CHOSEN).
    const badPng = join(dir, 'corrupt.png');
    writeFileSync(badPng, 'not a png');
    const outOfCropKp = join(dir, 'out_of_crop.json');
    writeFileSync(
      outOfCropKp,
      JSON.stringify({
        ...framedKpObj,
        people: [{ id: 'a', joints: { ...framedJoints, r_ankle: { state: 'observed', at: [50, 180] } } }],
      }),
    );
    const twoPeopleKp = join(dir, 'two_people.json');
    writeFileSync(
      twoPeopleKp,
      JSON.stringify({
        ...framedKpObj,
        people: [
          { id: 'a', joints: framedJoints },
          { id: 'b', joints: framedJoints },
        ],
      }),
    );
    const missSrc = runCli(['painting', '--form', 'illustration', '--keypoints', framedKp, join(dir, 'no_such.png')]);
    const badDec = runCli(['painting', '--form', 'illustration', '--keypoints', framedKp, badPng]);
    const wrongSize = runCli(['painting', '--form', 'illustration', '--keypoints', okKp, framedPng]); // 120x200 kp vs 120x110 cropped png
    const outOfCrop = runCli(['painting', '--form', 'illustration', '--keypoints', outOfCropKp, framedPng]);
    const twoPeople = runCli(['painting', '--form', 'illustration', '--keypoints', twoPeopleKp, framedPng]);
    say(
      'PG15_FRAMED_ILLUSTRATION_STILL_REFUSES_SOURCE_AND_KEYPOINT_CONTRACT_FAILURES',
      missSrc.status === 1 && missSrc.out.includes('FAIL  PAINTING_SOURCE_PRESENT:') &&
        badDec.status === 1 && badDec.out.includes('FAIL  PAINTING_SOURCE_DECODES:') &&
        wrongSize.status === 1 && wrongSize.out.includes('FAIL  KEYPOINTS_IMAGE_SIZE:') &&
        outOfCrop.status === 1 && outOfCrop.out.includes('FAIL  KEYPOINTS_POSITION_INSIDE:') &&
        twoPeople.status === 1 && twoPeople.out.includes('FAIL  KEYPOINTS_PERSON_CHOSEN:'),
      `missing source -> ${missSrc.status}; corrupt PNG -> ${badDec.status}; 120x200 kp on 120x110 crop -> ${wrongSize.status} (KEYPOINTS_IMAGE_SIZE); ankle at y=180 on h=110 -> ${outOfCrop.status} (KEYPOINTS_POSITION_INSIDE); 2 people without --person -> ${twoPeople.status} (KEYPOINTS_PERSON_CHOSEN)`,
      'every file and coordinate contract that propose --keypoints and inputs rely on — particularly catching an uncropped standee keypoint file or an uncropped lower-body joint handed to a framed illustration — must still fire under --form illustration',
    );

    // PG16: --form flag parsing and default equivalence.
    const explicitStandee = runCli(['painting', '--form', 'standee', '--keypoints', okKp, okPng]);
    const badForm = runCli(['painting', '--form', 'portrait', '--keypoints', okKp, okPng]);
    const dupForm = runCli(['painting', '--form', 'standee', '--form', 'illustration', '--keypoints', okKp, okPng]);
    const bareForm = runCli(['painting', '--keypoints', okKp, okPng, '--form']);
    say(
      'PG16_PAINTING_FORM_FLAG_REFUSES_UNKNOWN_DUPLICATE_AND_MISSING_VALUES',
       DEFAULT_PAINTING_FORM === 'standee' &&
        PAINTING_FORMS.join(',') === 'standee,illustration' &&
        isPaintingForm(paintingFormOf(undefined)) &&
        isPaintingForm(paintingFormOf('illustration')) &&
        !isPaintingForm(paintingFormOf('portrait')) &&
        explicitStandee.status === 0 &&
        explicitStandee.out === ok.out &&
        badForm.status === 2 &&
        badForm.out.includes('FAIL  USAGE: --form portrait; one of standee, illustration is required') &&
        dupForm.status === 2 &&
        dupForm.out.includes('FAIL  USAGE: --form is given twice') &&
        bareForm.status === 2 &&
        bareForm.out.includes('FAIL  USAGE: --form needs a value'),
      `--form standee === default: ${explicitStandee.out === ok.out}; --form portrait -> exit ${badForm.status}; duplicate --form -> exit ${dupForm.status}; bare --form -> exit ${bareForm.status}`,
      'default behaviour is unchanged byte for byte when --form is omitted or set to standee, and an unknown, repeated or valueless --form is a usage error (exit 2)',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runPaintingSuite };
