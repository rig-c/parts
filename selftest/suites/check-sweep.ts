import { threw } from '../support.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { ACCEPTABLE_BARS, barsNotMet, type FrameSet, SEAM_PX_BAR, SWEEP_LINE, sweepAngles, type SweepJoint,
  sweepJoints, type SweepLine, sweepLine, type SweepPose, type Viewport,
} from '../../src/check.ts';
import { jsonDifferences } from '../../tools/auto_spacing_survey.ts';
import { type Problem } from '../../src/errors.ts';
import { type PartRecord, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { PAD } from '../../src/rig.ts';
import { checkBarIs, checkBarOutcomes, codes, fixtureChildDiagnostics, onlyFailedCheckBar,
  plantedFeetRecipeFixture, readJsonFile, refusals, runCli, temp, withoutAssemblyConfig,
  type FixtureCaseReporter,
} from '../../selftest.ts';

/**
 * Issue #360 (unit A): SEAM_OVER_RANGE, the seam bar with each limb joint bent to its declared range's ends and
 * middle. One straight arm on the 64x64 flat painting at scale 1 (a run pixel is a rig pixel), colour C (100, 60, 40)
 * over rigc's background (232, 232, 232), so a pixel of the arm against the background differs by 192 in its largest
 * channel — over both levels, 40 and 80. By hand:
 *
 * - `handwear-r` x 12..41, y 4..60, 30 px wide everywhere. Chain `sleeve_r` (27, 4) -> (27, 32), tip (27, 60): the
 *   elbow at (27, 32), its line y = 32, so the upper arm is rows 4..31 and the forearm rows 32..60.
 * - The width across the line: rows 31 and 32 (centres 0.5 from it), x 12..41, centres -14.5..14.5 about 27, plus
 *   one: 30, so the cap's radius is 15. The cap's box is [12, 17, 30, 30], and every pixel of it inside the disc on
 *   the upper side is the layer's (the arm spans x 12..41): the forearm part carries the whole upper half-disc.
 * - The underlay: the pixels whose 3x3 neighbourhood lies inside that disc and on the arm — counted below from the
 *   definition, by a loop of its own, not by the code under test.
 * - Bent by a degrees (a <= 180) about (27, 32), the forearm leaves the sector of angle a between the elbow line and
 *   its own top edge, on the outer side: no part covers it unless the cap does. The underlay is a disc about the
 *   elbow, so that sector holds a / 360 of it, give or take the pixels its two radii and its arc cross: at most
 *   2 * 15 + 15 * a * pi / 180. With the cap, the turned upper half-disc covers the sector.
 */
const SWEEP_AT: [number, number] = [27, 32];
const SWEEP_R = 15;
const SWEEP_FULL: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.5, rects: [{ x0: 12, y0: 4, x1: 42, y1: 61, colour: C }] }];
const SWEEP_LIMBS = (range: [number, number] | null): Record<string, unknown> => ({
  arm_r: {
    segments: [
      { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
      { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', ...(range === null ? {} : { range }) },
    ],
  },
});

function sweepConfig(range: [number, number] | null): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: SWEEP_LIMBS(range),
    bones: [
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

/** The underlay's pixel count from its definition: each pixel whose 3x3 neighbourhood has every centre within SWEEP_R of the elbow and on the arm. */
function sweepUnderPx(): number {
  let n = 0;
  const on = (x: number, y: number): boolean => x >= 12 && x <= 41 && y >= 4 && y <= 60 && (x + 0.5 - SWEEP_AT[0]) ** 2 + (y + 0.5 - SWEEP_AT[1]) ** 2 <= SWEEP_R * SWEEP_R;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      let all = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) all = all && on(x + dx, y + dy);
      if (all) n++;
    }
  }
  return n;
}

function runSweepCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('sweep-check');
  try {
    writeRun(join(dir, 'full'), SWEEP_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, range: [number, number] | null): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(sweepConfig(range)));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const covered = built('covered', [0, 120]);
    const plain = built('plain', null);

    // The planted cut: the covered build with the forearm's cap cleared — every row of it above the elbow line, in
    // parts/ and in rig/images/ (padded by rig.ts's PAD) alike — so its two pieces meet at rest and nothing covers the
    // sector a bend opens. check reads the copy.
    const planted = join(dir, 'planted');
    cpSync(join(dir, 'covered'), planted, { recursive: true });
    rmSync(join(planted, 'check'), { recursive: true, force: true });
    const fore = readParts(join(planted, 'parts.json')).parts.find((p) => p.name === 'forearm_r') as PartRecord;
    const clearAbove = (file: string, top: number): number => {
      const img = readPng(file);
      let n = 0;
      for (let y = 0; y < img.height; y++) {
        if (top + y >= SWEEP_AT[1]) continue;
        for (let x = 0; x < img.width; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
          img.data.fill(0, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
        }
      }
      writeFileSync(file, encodePngBytes(img));
      return n;
    };
    const clearedParts = clearAbove(join(planted, 'parts', 'forearm_r.png'), fore.y);
    const clearedRig = clearAbove(join(planted, 'rig', 'images', 'forearm_r.png'), fore.y - PAD);
    const plantedRun = runCli(['check', '--rig', join(planted, 'rig'), '--parts', planted, '--out', join(planted, 'check')]);
    const plantedFig = readJsonFile(join(planted, 'check', 'check.json'));

    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.joint}[${j.poses.map((p) => `${p.degrees}:${p.status}:${p.rig_px_over_40}`).join(' ')}] under ${j.under_px}`).join('; ')}`;
    };
    const underPx = sweepUnderPx();
    const band = (a: number): [number, number] => {
      const share = (underPx * a) / 360;
      const edge = 2 * SWEEP_R + (SWEEP_R * a * Math.PI) / 180;
      return [share - edge, share + edge];
    };
    const pl = line(plantedFig);
    const at = (l: SweepLine | null, a: number): SweepPose | undefined => l?.joints[0]?.poses.find((p) => p.degrees === a);
    const inBand = (a: number): boolean => {
      const p = at(pl, a);
      const [lo, hi] = band(a);
      return p !== undefined && p.status === 'FAIL' && p.rig_px_over_40 >= lo && p.rig_px_over_40 <= hi && p.rig_px_over_40 > SEAM_PX_BAR;
    };
    const object = (a: number): string => `  FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent ${a}° — mean |d| `;
    const tail = `; mean <= 1.0 and <= 50 rig px over 40 are required, the rest-pose seam's bar — the bend uncovers the joint, and a cap that covers the turn (the limb's art within that radius on the upper side of the joint line, carried by "forearm_r") keeps it covered (see rig-parts guide CHECK_SEAM_OVER_RANGE)`;
    const red = (a: number): string | undefined => plantedRun.out.split('\n').find((l) => l.startsWith(object(a)));
    const row = (out: string, a: number): string | undefined => out.split('\n').find((l) => l.includes(`joint "elbow" (arm_r, "forearm_r" on "sleeve_r1", range [0, 120]) at ${a}°: `));
    say(
      'CK430_A_CUT_WHOSE_PIECES_MEET_AT_REST_AND_PART_WHEN_BENT_PASSES_AT_REST_AND_FAILS_AT_THE_BENT_ANGLE_NAMING_THE_JOINT_AND_THE_ANGLE',
      clearedParts > 0 &&
        clearedRig === clearedParts &&
        plantedRun.status === 1 &&
        onlyFailedCheckBar(plantedFig, SWEEP_LINE) &&
        pl !== null &&
        pl.status === 'FAIL' &&
        pl.joints.length === 1 &&
        pl.joints[0].under_px === underPx &&
        JSON.stringify(pl.joints[0].poses.map((p) => p.degrees)) === '[0,60,120]' &&
        at(pl, 0)?.status === 'PASS' &&
        inBand(60) &&
        inBand(120) &&
        red(0) === undefined &&
        red(60)?.endsWith(tail) === true &&
        red(120)?.endsWith(tail) === true &&
        row(plantedRun.out, 0)?.includes(': PASS — ') === true &&
        row(plantedRun.out, 60)?.includes(': FAIL — ') === true &&
        barsNotMet(plantedFig ?? {}).join(',') === SWEEP_LINE &&
        ACCEPTABLE_BARS.includes(SWEEP_LINE),
      `cleared ${clearedParts} cap px in parts/ and ${clearedRig} in rig/images/; check exit ${plantedRun.status}, ${poses(plantedFig)}; the underlay by its definition ${underPx} px; bands by hand: 60° [${band(60).map((x) => x.toFixed(1)).join(', ')}], 120° [${band(120).map((x) => x.toFixed(1)).join(', ')}]; ${red(60)?.trim().slice(0, 240) ?? 'no FAIL line at 60°'}; barsNotMet ${barsNotMet(plantedFig ?? {}).join(',')}`,
      'issue #360 item 13: the seam is read at the declared range, not only at rest. A cut with no cap meets at rest and opens the sector the forearm leaves when it turns; the rest pose shows nothing, the bend shows the background where the elbow was. The line names the joint and the angle, and its numbers are the rest-pose seam bar\'s',
    );

    const cv = line(covered.fig);
    say(
      'CK431_A_CAP_THAT_COVERS_THE_TURN_PASSES_AT_EVERY_ANGLE_OF_THE_RANGE',
      covered.status === 0 &&
        cv !== null &&
        cv.status === 'PASS' &&
        cv.joints[0]?.under_px === underPx &&
        JSON.stringify(cv.joints[0]?.poses.map((p) => `${p.degrees}:${p.status}`)) === '["0:PASS","60:PASS","120:PASS"]' &&
        row(covered.out, 120)?.includes(': PASS — ') === true &&
        covered.out.includes(`  SEAM_OVER_RANGE: PASS — 1 joint(s) bent to their declared range's ends and middle`),
      `exit ${covered.status}; ${poses(covered.fig)}`,
      "the positive control and the planted cut's mutant: the same arm with the cap assemble takes from the layer, the whole upper half-disc on the forearm, which turns with it over the sector the bend opens; and the planted cut is this control's mutant, the cap gone, red at 60° and 120°",
    );

    const keys = (fig: Record<string, unknown> | null): string => Object.keys(fig ?? {}).join(',');
    // Each build names its own config. The declared range also adds a legacy
    // block and changes one outcome. Hold that outcome separately.
    const withoutSweep = (fig: Record<string, unknown> | null): string => {
      if (fig === null) return '';
      const { [SWEEP_LINE]: _sweep, config: _config, ...rest } = fig;
      const { [SWEEP_LINE]: _sweepOutcome, ...otherOutcomes } = checkBarOutcomes(fig);
      return `${JSON.stringify({ ...rest, bar_outcomes: otherOutcomes }, null, 1)}\n`;
    };
    const sameOtherBytes = withoutSweep(covered.fig) === withoutSweep(plain.fig);
    const plainConfig = (plain.fig?.config ?? null) as Record<string, unknown> | null;
    const plainConfigNamed = plainConfig !== null && plainConfig.path === join(dir, 'plain.json') && plainConfig.sha256 === createHash('sha256').update(readFileSync(join(dir, 'plain.json'))).digest('hex');
    const coveredParts = withoutAssemblyConfig(readFileSync(join(dir, 'covered', 'parts.json'), 'utf8'));
    const plainParts = withoutAssemblyConfig(readFileSync(join(dir, 'plain', 'parts.json'), 'utf8'));
    say(
      'CK432_WITHOUT_A_RANGE_NOTHING_IS_POSED_AND_CHECK_WRITES_WHAT_IT_WROTE',
      plain.status === 0 &&
        plain.fig !== null &&
        !(SWEEP_LINE in plain.fig) &&
        !plain.out.split('\n').some(l => l.replace(/^\[check\] /, '').startsWith(`  ${SWEEP_LINE}:`)) &&
        !plainParts.includes('"range"') &&
        coveredParts.split('\n').filter((l) => l.includes('"range"')).length === 1 &&
        coveredParts.replace(/,\n\s*"range": \[\n?\s*0,\n?\s*120\n?\s*\]/, '') === plainParts &&
        checkBarIs(plain.fig, SWEEP_LINE, 'no-joint-range') &&
        checkBarIs(covered.fig, SWEEP_LINE, 'PASS') &&
        sameOtherBytes &&
        plainConfigNamed &&
        !existsSync(join(dir, 'covered', 'check', '_sweep')),
      `without a range: exit ${plain.status}, keys ${keys(plain.fig)}; range outcome: ${JSON.stringify(checkBarOutcomes(plain.fig)[SWEEP_LINE])} -> ${JSON.stringify(checkBarOutcomes(covered.fig)[SWEEP_LINE])}; other check bytes: ${sameOtherBytes ? 'the same bytes' : 'DIFFERENT'}; parts.json with the range less it: ${coveredParts.replace(/,\n\s*"range": \[\n?\s*0,\n?\s*120\n?\s*\]/, '') === plainParts ? 'the same bytes' : 'DIFFERENT'}`,
      'opt-in by construction: a limb with no declared range is not posed, so it writes no sweep block and prints no sweep diagnostic; its SKIP still belongs in the bar summary; the planted negative is the covered build, which differs from this one by the range in parts.json, the sweep block and its outcome in check.json, and each build\'s own config and assembly config records (issues #607 and #1385)',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FEET_FULL: RunLayerSpec[] = [
  { name: 'legwear', depth: 0.6, rects: [{ x0: 30, y0: 6, x1: 52, y1: 12, colour: C }, { x0: 30, y0: 12, x1: 38, y1: 50, colour: C }, { x0: 44, y0: 12, x1: 52, y1: 50, colour: C }] },
  { name: 'footwear', depth: 0.6, rects: [{ x0: 29, y0: 50, x1: 39, y1: 55, colour: C }, { x0: 43, y0: 50, x1: 53, y1: 55, colour: C }] },
];

function runPlantedFeetCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('planted-feet');
  try {
    const fixture = plantedFeetRecipeFixture();
    const blocks = fixture.map((value, i) => {
      const file = join(dir, `recipe-${i}.json`);
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
      return readFileSync(file, 'utf8');
    });
    const fragment = JSON.parse(blocks[0]) as Record<string, unknown>;
    const readerDrift = jsonDifferences(fixture, blocks.map((block) => JSON.parse(block) as unknown));
    const invalidFragment = threw(() => JSON.parse(blocks[0].trimEnd().slice(0, -1)));
    writeRun(join(dir, 'full'), FEET_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    type Bones = Array<Record<string, unknown>>;
    const built = (label: string, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; wrote: boolean } => {
      const d = join(dir, label);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'dance.json'), `${blocks[1] ?? ''}\n`);
      writeFileSync(join(d, 'feet.json'), `${blocks[2] ?? ''}\n`);
      const c: Record<string, unknown> = { ...assembleConfig({ plan: [['legwear', 'full', 'legwear'], ['shoes', 'full', 'footwear']], extend: [] }), ...(JSON.parse(JSON.stringify(fragment ?? {})) as Record<string, unknown>) };
      edit(c);
      writeFileSync(join(d, 'config.json'), JSON.stringify(c));
      const r = runCli(['build', '--config', join(d, 'config.json'), '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(d, 'out')]);
      return { ...r, wrote: existsSync(join(d, 'out', 'rig')) };
    };
    const clean = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[[a-z]+\] +/, ''));
    const summary = (out: string): string => clean(out).find((l) => l.startsWith('check: ')) ?? 'no summary';
    const contact = (out: string, name: string): { status: string; px: number } | null => {
      const m = new RegExp(`^${name}: (PASS|FAIL) — kind contact; .*; largest_px ([0-9.]+);`).exec(clean(out).find((l) => l.startsWith(`${name}: `)) ?? '');
      return m === null ? null : { status: m[1], px: Number(m[2]) };
    };
    const ankles = (out: string): string => ['RIGHT_ANKLE_STAYS', 'LEFT_ANKLE_STAYS'].map((n) => `${n} ${JSON.stringify(contact(out, n))}`).join(', ');
    const failLines = (out: string, code: string): string[] => clean(out).filter((l) => l.startsWith(`FAIL  ${code}: `));
    const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
    const reach = round6(Math.sqrt(44 * 44 + 3 * 3) - 44);
    const travel = round6(Math.sqrt(1.5 * 1.5 + 3 * 3));
    const bothRead = (out: string, status: string, px: number): boolean =>
      ['RIGHT_ANKLE_STAYS', 'LEFT_ANKLE_STAYS'].every((n) => contact(out, n)?.status === status && contact(out, n)?.px === px);
    const bones = (c: Record<string, unknown>): Bones => c.bones as Bones;

    const recipe = built('recipe');
    say(
      'CK540_AUTHORING_S_PLANTED_FEET_FRAGMENT_BUILDS_GREEN_AS_WRITTEN_AND_EACH_ANKLE_STAYS_WITHIN_THE_REACH_IT_IS_SHORT_BY',
      readerDrift.length === 0 && invalidFragment !== null &&
        recipe.status === 0 &&
        summary(recipe.out).startsWith('check: PASS;') &&
        bothRead(recipe.out, 'PASS', reach) &&
        clean(recipe.out).includes('requirements: 2 declared — 2 measured (2 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: follow, aim, range, stretch, seam'),
      `${blocks.length} generated recipe JSON file(s), round-trip differences ${readerDrift.length}, malformed fragment refused ${invalidFragment !== null}; build exit ${recipe.status}, "${summary(recipe.out)}"; ${ankles(recipe.out)}; by hand sqrt(44^2 + 3^2) - 44 = ${reach}`,
      'issue #570: the fragment, dance and requirements are built by rigc\'s gate and the ankles read the reach by hand; issue #640: these generated payloads stay in check, while TY21 holds the live guide to their exact parsed values',
    );

    const underShin = built('target-under-shin', (c) => {
      for (const b of bones(c)) if (b.name === 'foot_r' || b.name === 'foot_l') b.parent = b.name === 'foot_r' ? 'leg_r1' : 'leg_l1';
    });
    const detached = failLines(underShin.out, 'CONFIG_CONSTRAINT_TARGET_DETACHED');
    say(
      'CK541_THE_FOOT_TARGETS_PARENTED_TO_THE_SHINS_ARE_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
      underShin.status === 1 &&
        !underShin.wrote &&
        detached.length === 2 &&
        detached[0].startsWith('FAIL  CONFIG_CONSTRAINT_TARGET_DETACHED: config.constraints[0].target — is "foot_r", which sits under "leg_r0" (foot_r < leg_r1 < leg_r0)') &&
        detached[1].startsWith('FAIL  CONFIG_CONSTRAINT_TARGET_DETACHED: config.constraints[1].target — is "foot_l", which sits under "leg_l0" (foot_l < leg_l1 < leg_l0)'),
      `exit ${underShin.status}, rig written ${underShin.wrote}; ${detached.map((l) => l.slice(0, 140)).join(' | ') || 'no refusal'}`,
      'issue #570, the recipe\'s first rule: a foot that hangs from the leg moves with it, so an ik aimed at it chases itself — the loader names both legs, the parentage and the remedy, and writes nothing',
    );

    const noIk = built('no-ik', (c) => (c.constraints = []));
    say(
      'CK542_WITHOUT_THE_IK_THE_SHINS_RIDE_THE_HIP_AND_EACH_ANKLE_TRAVELS_THE_HIP_S_LARGEST_OFFSET',
      noIk.status === 1 && bothRead(noIk.out, 'FAIL', travel) && failLines(noIk.out, 'CHECK_REQUIREMENT_MET').length === 2,
      `exit ${noIk.status}, "${summary(noIk.out)}"; ${ankles(noIk.out)}; by hand sqrt(1.5^2 + 3^2) = ${travel}`,
      'issue #570, the negative control: the same figure and dance with the legs on the hip alone is the rig the recipe replaces, and the contact bars name the ankles leaving their points by the hip\'s own travel',
    );

    const knee = (x: number) => (c: Record<string, unknown>): void => {
      const leg = bones(c).find((b) => b.chain === 'leg_r') as Record<string, unknown>;
      leg.points = [[34, 6], [x, 28]];
    };
    const inward = built('knee-inward', knee(35));
    const outward = built('knee-outward', knee(33));
    say(
      'CK543_A_KNEE_OFF_ITS_LINE_ON_THE_SIDE_BENDPOSITIVE_DOES_NOT_BEND_TO_FAILS_THE_SEAM_AND_ON_THE_SIDE_IT_DOES_BUILDS',
      inward.status === 1 && failLines(inward.out, 'CHECK_SEAM_WITHIN_BAR').length === 1 && outward.status === 0 && summary(outward.out).startsWith('check: PASS;'),
      `leg_r's knee at x 35 (inward): exit ${inward.status}, ${failLines(inward.out, 'CHECK_SEAM_WITHIN_BAR')[0]?.slice(0, 160) ?? 'no seam failure'}; at x 33 (outward): exit ${outward.status}, "${summary(outward.out)}"`,
      'issue #570, the recipe\'s knee rule: the solver bends the knee to the side bendPositive names (outward on leg_r, true), so a knee drawn to the other side is turned over at the setup pose and the leg leaves its art; on its line or on the bend\'s side the setup pose stands as drawn',
    );

    const uncut = built('outline-uncut', (c) => {
      const contour = ((c.meshes as Record<string, Record<string, unknown>>).legwear.contour ?? {}) as Record<string, unknown>;
      delete contour.maxEdge;
    });
    const folds = failLines(uncut.out, 'CHECK_ANIMATIONS_DO_NOT_FOLD');
    say(
      'CK544_THE_LEGWEAR_OUTLINE_LEFT_UNCUT_FOLDS_IN_THE_DANCE_AND_MAXEDGE_IS_WHAT_KEEPS_IT_FLAT',
      uncut.status === 1 && folds.length === 1 && folds[0].includes('animation "dance", mesh "legwear" (slot "legwear")') && recipe.status === 0,
      `without maxEdge: exit ${uncut.status}, ${folds[0]?.slice(0, 200) ?? 'no fold'}; with it (CK540): exit ${recipe.status}`,
      'issue #570, the recipe\'s mesh rule: on a narrow leg the traced outline is one long edge a side, and the slivers it leaves fold as the knee bends; where the vertices lie decides what the dance does to the art',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #557: the contour step, read by SEAM_OVER_RANGE on each bent frame (`contourStep`, src/check.ts) — on each line
 * across the upper segment, one frame pixel apart from one cap radius before the joint line to one past it, the
 * silhouette's extent from the axis on each side; the step is the largest change between adjacent lines. Joints bent
 * to their range [-15, 15]. By hand:
 *
 * - The floor N: a straight limb whose outline the bend keeps has no step of its own; a line's extent moves by whole
 *   samples, one frame pixel, 1 / s rig px at the sweep's frame scale s. That is N, and the full caps read it: SWEEP_FULL
 *   (one layer, the cap the whole upper half-disc) and a knee between two layers (`bottomwear` x 12..41 rows 4..31 over
 *   `legwear` x 12..41 rows 32..60, chain `leg_r` (27, 4) -> (27, 32), tip (27, 60)), whose cap assemble now fills
 *   from the thigh (issue #557; before it, the half-disc took the shin's layer alone, which has no pixel above the knee).
 * - The planted cap: the knee build with every pixel of shin_r above its line cleared, in parts/ and rig/images/ —
 *   the cap the rule before this issue wrote. Bent by 15 degrees, the shin's top edge leaves the joint at 15 degrees
 *   on the opening side, so one sample past the line its extent there is at most d / tan 15 + d (d = 1 / s, below 6
 *   px at s >= 0.8) where the thigh's, one sample before, is 15: a step above the radius's half, 7.5.
 * - The short cap: the thigh narrowed to x 12..35, so the disc's right side past x 35 is in no layer — the record
 *   carries short_px, and check.json then carries the step on each pose; a full cap's check.json carries none.
 */
function runContourStepCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('contour-step');
  try {
    const range: [number, number] = [-15, 15];
    const legRun = (thighRight: number): RunLayerSpec[] => [
      { name: 'bottomwear', depth: 0.6, rects: [{ x0: 12, y0: 4, x1: thighRight, y1: 32, colour: C }] },
      { name: 'legwear', depth: 0.6, rects: [{ x0: 12, y0: 32, x1: 42, y1: 61, colour: C }] },
    ];
    const legConfig = (): Record<string, unknown> => ({
      ...assembleConfig({ plan: [['legs', 'full', 'bottomwear'], ['boots', 'full', 'legwear']], extend: [] }),
      limbs: { leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'boots', bone: 'leg_r1', joint: 'knee', range }] } },
      bones: [{ name: 'hip', parent: 'root', at: [27, 2] }, { chain: 'leg_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] }],
      regions: { thigh_r: 'leg_r0', shin_r: 'leg_r1' },
      motion: { duration: 1, tracks: [{ chain: 'leg_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
    });
    const built = (label: string, full: RunLayerSpec[], cfg: Record<string, unknown>): { status: number; out: string; fig: Record<string, unknown> | null; text: string } => {
      const d = join(dir, label);
      writeRun(join(d, 'full'), full);
      writeRun(join(d, 'head'), FRAMED_HEAD);
      writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
      writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const r = runCli(['build', '--config', join(d, 'config.json'), '--source', join(d, 'painting.png'), '--full', join(d, 'full'), '--head', join(d, 'head'), '--out', join(d, 'out')]);
      const p = join(d, 'out', 'check', 'check.json');
      return { ...r, fig: readJsonFile(p), text: existsSync(p) ? readFileSync(p, 'utf8') : '' };
    };
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    /** The step the row prints at each angle: `[left, right]` parsed off "contour step <l> px left, <r> px right". */
    const printed = (out: string, joint: string, a: number): [number, number] | null => {
      const row = out.split('\n').find((l) => l.includes(`joint "${joint}" (`) && l.includes(`) at ${a}°: `));
      const m = row === undefined ? null : /contour step ([0-9.]+) px left, ([0-9.]+) px right \(a reading\)$/.exec(row);
      return m === null ? null : [Number(m[1]), Number(m[2])];
    };
    const N = (fig: Record<string, unknown> | null): number => {
      const s = line(fig)?.frame_scale;
      return typeof s === 'number' && s > 0 ? Math.round(1000 / s) / 1000 : Number.NaN;
    };
    const atBends = (out: string, joint: string): Array<[number, number] | null> => [printed(out, joint, -15), printed(out, joint, 15)];
    const within = (steps: Array<[number, number] | null>, n: number): boolean => steps.every((q) => q !== null && q[0] <= n && q[1] <= n);

    const arm = built('arm', SWEEP_FULL, sweepConfig(range));
    const fill = built('knee', legRun(42), legConfig());
    const armN = N(arm.fig);
    const fillN = N(fill.fig);
    const noKey = (text: string): boolean => text !== '' && !text.includes('step_px');
    say(
      'CK518_A_FULL_CAP_READS_THE_FLOOR_ONE_FRAME_PIXEL_AT_PLUS_AND_MINUS_15_DEGREES_AND_CHECK_JSON_KEEPS_ITS_KEYS',
      arm.status === 0 &&
        fill.status === 0 &&
        Number.isFinite(armN) &&
        within(atBends(arm.out, 'elbow'), armN) &&
        within(atBends(fill.out, 'knee'), fillN) &&
        JSON.stringify(printed(arm.out, 'elbow', 0)) === '[0,0]' &&
        noKey(arm.text) &&
        noKey(fill.text) &&
        line(fill.fig)?.status === 'PASS',
      `N = 1 / frame scale = ${armN} rig px (frame scale ${line(arm.fig)?.frame_scale}); the arm (one layer) at -15/15: ${JSON.stringify(atBends(arm.out, 'elbow'))}, at 0: ${JSON.stringify(printed(arm.out, 'elbow', 0))}; the knee between two layers, its cap filled from the thigh: ${JSON.stringify(atBends(fill.out, 'knee'))} (N ${fillN}), ${SWEEP_LINE} ${line(fill.fig)?.status}; step_px in check.json: arm ${noKey(arm.text) ? 'none' : 'WRITTEN'}, knee ${noKey(fill.text) ? 'none' : 'WRITTEN'}`,
      'issue #557 bar 2: the outline at the cut is read where the eye read it, at the bend — a limb whose cap covers the turn keeps its outline, so its step is the sampling\'s own, one frame pixel; that floor is N, derived from the frame scale and not typed. The step is a reading, not a bar: a full cap\'s check.json writes what it wrote',
    );

    // The planted cap: the knee build with shin_r's cap cleared — the rule before this issue's fill.
    const planted = join(dir, 'planted');
    cpSync(join(dir, 'knee', 'out'), planted, { recursive: true });
    rmSync(join(planted, 'check'), { recursive: true, force: true });
    const shin = readParts(join(planted, 'parts.json')).parts.find((p) => p.name === 'shin_r') as PartRecord;
    const clearAbove = (file: string, top: number): number => {
      const img = readPng(file);
      let n = 0;
      for (let y = 0; y < img.height && top + y < 32; y++) {
        for (let x = 0; x < img.width; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
          img.data.fill(0, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
        }
      }
      writeFileSync(file, encodePngBytes(img));
      return n;
    };
    const clearedParts = clearAbove(join(planted, 'parts', 'shin_r.png'), shin.y);
    const clearedRig = clearAbove(join(planted, 'rig', 'images', 'shin_r.png'), shin.y - PAD);
    const plantedRun = runCli(['check', '--rig', join(planted, 'rig'), '--parts', planted, '--out', join(planted, 'check')]);
    const before = atBends(plantedRun.out, 'knee');
    const after = atBends(fill.out, 'knee');
    const opens = (q: [number, number] | null): number => (q === null ? Number.NaN : Math.max(q[0], q[1]));
    say(
      'CK519_THE_CAP_FILLED_FROM_THE_THIGH_CLOSES_THE_STEP_THE_UNFILLED_CAP_OPENS_AT_PLUS_AND_MINUS_15_DEGREES',
      clearedParts > 0 &&
        clearedRig === clearedParts &&
        before.every((q) => opens(q) > SWEEP_R / 2) &&
        after.every((q) => opens(q) <= fillN) &&
        JSON.stringify(printed(plantedRun.out, 'knee', 0)) === '[0,0]',
      `cleared ${clearedParts} cap px in parts/ and ${clearedRig} in rig/images/; the step at -15/15, [left, right] rig px: before the fill ${JSON.stringify(before)} (by hand above ${SWEEP_R / 2} on the opening side), after it ${JSON.stringify(after)} (<= N ${fillN}); at rest before ${JSON.stringify(printed(plantedRun.out, 'knee', 0))}`,
      'issue #557 bar 2, the proof: the knee\'s boot does not reach over the knee, so the cap the half-disc took from the shin\'s layer alone was empty, and at 15 degrees the outline shows the notch the shin\'s top edge leaves — the step the eye saw at the knees. Filled from the thigh, the cap turns with the shin over that notch and the step is the floor',
    );

    const short = built('short', legRun(36), legConfig());
    const sl = line(short.fig);
    const recorded = sl?.joints[0]?.poses.map((p) => p.step_px) ?? [];
    const rows = [-15, 0, 15].map((a) => printed(short.out, 'knee', a));
    say(
      'CK520_A_SHORT_CAP_S_STEP_IS_WRITTEN_INTO_CHECK_JSON_AT_EVERY_POSE_AS_THE_ROW_PRINTS_IT',
      short.status === 0 &&
        short.out.includes('LINT "shin_r" cap at [27, 32]') &&
        recorded.length === 3 &&
        recorded.every((q, i) => q !== undefined && rows[i] !== null && q.left === (rows[i] as [number, number])[0] && q.right === (rows[i] as [number, number])[1]) &&
        sl?.status === 'PASS',
      `the narrow thigh's knee: check.json step_px ${JSON.stringify(recorded)}; the rows ${JSON.stringify(rows)}; ${SWEEP_LINE} ${sl?.status} (a reading moves no verdict)`,
      'issue #557: where the cap is short the step is the figure a reader of check.json needs beside short_px — recorded at every pose the sweep read, and still never a bar',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #360: the pieces of SEAM_OVER_RANGE that read no render. parts.json's limb `range` is read back as written and
 * refused by name where a config could not have written it; the angles are the range's ends and middle, each once; a
 * joint the line cannot read is a FAIL naming why, never a pass; and two renders not on one grid are refused, naming
 * the render. Every frame set here is two-by-one, made by hand.
 */
function runSweepUnitCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('sweep-unit');
  try {
    const limb = (segment: number, extra: Record<string, unknown>): Record<string, unknown> => ({ name: 'arm_r', segment, of: 'arm', bone: `sleeve_r${segment}`, ...extra });
    const cap = { at: [27, 32], width: 30, radius: 15, box: [12, 17, 30, 30], layer_px: 1, missing_px: 0 };
    const record = (name: string, l: Record<string, unknown>): Record<string, unknown> => ({ name, from: 'full:handwear-r', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, limb: l });
    const file = (upper: Record<string, unknown>, lower: Record<string, unknown>): string => {
      const p = join(dir, `parts-${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(p, JSON.stringify({ rig_size: [64, 64], scale_rig_per_source: 0.5, parts: [record('forearm_r', lower), record('upperarm_r', upper)], ghost_px: {} }));
      return p;
    };
    const good = file(limb(0, {}), limb(1, { joint: 'elbow', range: [-30, 120], cap }));
    const read = readParts(good);
    const back = serializeParts(read);
    const onUpper = refusals(() => readParts(file(limb(0, { range: [0, 90] }), limb(1, { joint: 'elbow', cap }))));
    const noRest = refusals(() => readParts(file(limb(0, {}), limb(1, { joint: 'elbow', range: [5, 30], cap }))));
    const notPair = refusals(() => readParts(file(limb(0, {}), limb(1, { joint: 'elbow', range: [-10], cap }))));
    say(
      'CK433_PARTS_JSON_READS_A_LIMB_RANGE_BACK_AS_WRITTEN_AND_REFUSES_ONE_NO_CONFIG_COULD_WRITE',
      JSON.stringify(read.parts[0].limb?.range) === '[-30,120]' &&
        back.includes('"joint": "elbow",\n        "range": [\n          -30,\n          120\n        ],\n        "cap": {') &&
        read.parts[1].limb?.range === undefined &&
        JSON.stringify(sweepJoints(read)) === JSON.stringify([{ part: 'forearm_r', limb: 'arm_r', segment: 1, joint: 'elbow', bone: 'sleeve_r1', range: [-30, 120], at: [27, 32], radius: 15, upperBone: 'sleeve_r0' }]) &&
        codes(onUpper).startsWith('PARTS_FIELD_PRESENT part "upperarm_r" field "limb" "range"') &&
        codes(noRest).startsWith('PARTS_FIELD_TYPE part "forearm_r" field "limb" "range"') &&
        codes(notPair).startsWith('PARTS_FIELD_TYPE part "forearm_r" field "limb" "range"'),
      `read ${JSON.stringify(read.parts[0].limb?.range)}, joints ${JSON.stringify(sweepJoints(read))}; on the upper segment: ${codes(onUpper)}; [5, 30]: ${codes(noRest)}; [-10]: ${codes(notPair)}`,
      "the range rides from config.limbs into parts.json, where check reads it; the loader's rules hold there too — a range sits below a joint, and rest (0) lies in it — so a parts.json no config could have written is refused by name rather than posed",
    );

    // The angles, the unread joint, and the grid.
    const vp = (scale: number): Viewport => ({ x: 0, y: 0, width: 2, height: 1, scale, pixelWidth: 2, pixelHeight: 1 });
    const set = (scale: number, px: Array<[number, number, number]>): FrameSet => {
      const image = newRaster(2, 1);
      px.forEach((c, i) => image.data.set([...c, 255], i * 4));
      return { dir, animation: null, fps: 10, sampled: 2, written: 1, stride: 1, duration: 0.1, background: [232, 232, 232, 255], viewport: vp(scale), frames: [{ name: 'f0000.png', index: 0, image }] };
    };
    const bg: [number, number, number] = [232, 232, 232];
    const art: [number, number, number] = [100, 60, 40];
    const joint: SweepJoint = { part: 'forearm_r', limb: 'arm_r', segment: 1, joint: 'elbow', bone: 'sleeve_r1', range: [0, 90], at: [1, 0], radius: 1 };
    const pOk: Problem[] = [];
    const same = sweepLine([joint], [2], [null], () => ({ under: set(1, [art, art]), bare: set(1, [art, art]) }), 0, pOk);
    const pGap: Problem[] = [];
    // One pixel of two uncovered at scale 1/8: 1 frame px over 40 is 64 rig px, over the bar of 50; the mean is 192 / 2.
    const gap = sweepLine([joint], [2], [null], (a) => ({ under: set(0.125, [art, art]), bare: set(0.125, a.endsWith(' 0') ? [art, art] : [bg, art]) }), 0, pGap);
    const pUnread: Problem[] = [];
    const unread = sweepLine([joint], [0], ['why'], () => {
      throw new Error('an unread joint is not rendered');
    }, 2, pUnread);
    const offGrid = refusals(() => sweepLine([joint], [2], [null], () => ({ under: set(1, [art, art]), bare: set(0.5, [art, art]) }), 0, []));
    say(
      'CK434_THE_ANGLES_ARE_THE_RANGES_ENDS_AND_MIDDLE_AN_UNREAD_JOINT_FAILS_AND_RENDERS_OFF_ONE_GRID_ARE_REFUSED',
      JSON.stringify(sweepAngles([0, 120])) === '[0,60,120]' &&
        JSON.stringify(sweepAngles([-30, 30])) === '[-30,0,30]' &&
        JSON.stringify(sweepAngles([0, 0])) === '[0]' &&
        same.status === 'PASS' &&
        pOk.length === 0 &&
        same.frame_scale === 1 &&
        JSON.stringify(same.joints[0].poses.map((p) => [p.degrees, p.mean, p.px_over_40])) === '[[0,0,0],[45,0,0],[90,0,0]]' &&
        gap.status === 'FAIL' &&
        JSON.stringify(gap.joints[0].poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}:${p.px_over_80}:${p.rig_px_over_40}`)) === '["0:PASS:0:0:0:0","45:FAIL:96:1:1:64","90:FAIL:96:1:1:64"]' &&
        pGap.map((q) => q.object).join(' | ') === 'joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 45° | joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 90°' &&
        unread.status === 'FAIL' &&
        unread.frame_scale === null &&
        unread.physics_left_out === 2 &&
        unread.joints[0].unread === 'why' &&
        unread.joints[0].poses.length === 0 &&
        pUnread.length === 1 &&
        pUnread[0].detail === 'is not read: why; a joint not read is not a pass' &&
        codes(offGrid).startsWith('CHECK_SEAM_OVER_RANGE the render of "seam over range forearm_r 0" with the underlays hidden'),
      `angles ${JSON.stringify([sweepAngles([0, 120]), sweepAngles([-30, 30]), sweepAngles([0, 0])])}; identical pair: ${same.status}; one pixel uncovered at 1/8: ${JSON.stringify(gap.joints[0].poses)}; unread: ${unread.status}, ${pUnread[0]?.detail}; off one grid: ${codes(offGrid)}`,
      'the pure half of the line, by hand: the range [0, 120] is posed at 0, 60 and 120, a range with no width once; a pair of identical renders reads nothing; one background pixel where the joint\'s art was, at scale 1/8, is 64 rig px, over the rest-pose bar of 50, with mean 192 / 2 = 96 — the same bar the setup pose reads; a joint the line cannot read fails, never passes; and two renders on different grids are refused before a pixel is compared',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { SWEEP_FULL, runContourStepCases, runPlantedFeetCases, runSweepCheckCases, runSweepUnitCases };
