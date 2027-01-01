import { counter } from '../support.ts';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, LIMB_FULL, limbConfig, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { checkStage } from '../../src/build.ts';
import { CHECK_PARTS, checkPartRaster } from '../../fixtures/checkrig.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { ACCEPTABLE_BARS, barsNotMet, foldBonesText, LIMB_LINE, limbLine, rigcRunnerAt, inputFileRecord,
  weightStepText, SEAM_MEAN_BAR, SEAM_PX_BAR, STRESS_LINE, stressPlan, SWEEP_LINE, type SweepLine,
  sweepUnderlay, type SweepPose, type SweepJoint,
} from '../../src/check.ts';
import { motionSeamSelectionWith, type MotionRootSetupRow, type MotionSeamPair } from '../../src/check-motion.ts';
import { MOTION_CELLS_FILE, hashMotionSeamCellSidecar, readMotionSeamCellSidecar, writeMotionSeamCellSidecar,
  type MotionCellSidecar, type MotionSeamRequired,
} from '../../src/check-motion-cells.ts';
import { ROOT_BONE, type Point } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { partsTagged } from '../../src/instruments.ts';
import { influences, meshLimits } from '../../src/weights.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { type MeshAttachment, PAD, type RigSpec, writtenShares } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import { PRINTED_LINE_LIMIT, codes, fixtureChildDiagnostics, onlyFailedCheckBar, readJsonAt, readJsonFile,
  refusals, runCli, spawnRigc, suiteRigc, temp, writeCheckRig, type FixtureCaseReporter,
} from '../../selftest.ts';
import { summaryMatchesBarOutcomes } from './check-shared.ts';
import { SWEEP_FULL } from './check-sweep.ts';

function motionRootAndCellControls(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const pixel = { x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
  const parts: PartsFile = { rig_size: [1, 1], scale_rig_per_source: 1, ghost_px: {}, parts: [
    { ...pixel, name: 'body', from: 'full:topwear' },
    { ...pixel, name: 'arm', from: 'full:handwear-r', limb: { name: 'arm', of: 'arm', bone: 'arm_bone', segment: 0 } },
  ] };
  const bindings = { body: { body: { type: 'region' } }, arm: { arm: { type: 'region' } } };
  const rig = { bones: [{ name: ROOT_BONE }, { name: 'arm_bone', parent: ROOT_BONE }], skins: { default: bindings },
    slots: [{ name: 'body', bone: ROOT_BONE, attachment: 'body' }, { name: 'arm', bone: 'arm_bone', attachment: 'arm' }] };
  const setup = (pairs: readonly MotionSeamPair[]): MotionRootSetupRow[] => pairs.map(p => ({ pair: p.pair, drawn: 1, banded: 1, status: 'read' }));
  const select = (input: Record<string, unknown>, readSetup = setup) => motionSeamSelectionWith(() => [], partsTagged, ROOT_BONE, parts, [], input, readSetup);
  const own = select(rig);
  const inherited = refusals(() => select({ ...rig, skins: { default: { ...bindings, body: Object.create(bindings.body) as object } } }));
  const badRow = refusals(() => select(rig, () => [null as unknown as MotionRootSetupRow]));
  const validRoot = own.pairs.length === 1 && own.pairs[0].root?.parent === ROOT_BONE;
  say('CK1861_MOTION_INHERITED_SETUP_DRAWING', validRoot && inherited?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT' && p.detail.includes('named setup attachment')) === true,
    `own root ${validRoot}; ${codes(inherited)}`, 'An own default-skin attachment proves the named drawing. A prototype property cannot supply that drawing.');
  say('CK1861_MOTION_INVALID_SETUP_ROW', validRoot && badRow?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT' && p.detail.includes('unreadable')) === true,
    `own root ${validRoot}; ${codes(badRow)}`, 'A stock setup row can prove overlap. A null in the row array must refuse by the root rule.');

  const identity = { animation: 'idle', index: 0, time: 0, px: 1, cell: 1, box: [0, 0, 1, 1] as [number, number, number, number] };
  const cell = { x: 0.5, y: 0.5, setupTop: null, setupUnder: null, class: 'background' as const };
  const evidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [{ ...identity, pair: 'body|arm', cells: [cell] }] };
  const frame = { ...identity, cells_index: 0, classes: { figure: 0, background: 1, other: 0 } };
  const pair: MotionSeamRequired['pairs'][number] = { pair: 'body|arm', class: 'body-root', frames: 1, background_frames: 1, max_px: 1, open_frames: [frame] };
  const path = join(dir, MOTION_CELLS_FILE);
  const write = (doc: MotionCellSidecar): MotionSeamRequired => {
    writeMotionSeamCellSidecar(path, doc);
    return { status: 'FAIL', mode: 'gap-open', bar_px: 0, pairs: [pair], failed: 1, cells: { path: MOTION_CELLS_FILE, sha256: hashMotionSeamCellSidecar(doc) } };
  };
  const required = write(evidence);
  const read = readMotionSeamCellSidecar(dir, required, 7);
  const linked = read?.frames.length === 1 && read.frames[0].cells[0]?.class === 'background';
  const controls: ReadonlyArray<readonly [string, () => unknown, string]> = [
    ['SPARSE_INLINE_PAIRS', () => readMotionSeamCellSidecar(dir, { ...required, pairs: new Array<MotionSeamRequired['pairs'][number]>(1) }), 'requires a declared pair row'],
    ['INHERITED_CLASS_COUNTS', () => readMotionSeamCellSidecar(dir, { ...required, pairs: [{ ...pair,
      open_frames: [{ ...frame, classes: Object.create(frame.classes) as typeof frame.classes }] }] }), 'must sum to gapOpen px'],
    ['EXTREME_CHUNK_SIZE', () => readMotionSeamCellSidecar(dir, required, Number.MAX_VALUE), 'safe integer range'],
    ['SPARSE_EVIDENCE_FRAME', () => hashMotionSeamCellSidecar({ ...evidence, frames: new Array<MotionCellSidecar['frames'][number]>(1) }), 'requires a cell evidence frame'],
    ['CONTRADICTORY_CELL_CLASS', () => readMotionSeamCellSidecar(dir, write({ ...evidence,
      frames: [{ ...evidence.frames[0], cells: [{ ...cell, setupTop: 'body' }] }] })), 'requires finite world centres'],
  ];
  for (const [name, run, detail] of controls) {
    const planted = refusals(run);
    say(`CK1861_MOTION_${name}`, linked && planted?.problems.some(p => p.code === 'FRAMES_SIDECAR' && p.detail.includes(detail)) === true,
      `linked background cell ${linked}; ${codes(planted)}`, 'A valid digest and linked frame read one background cell. The planted boundary must refuse by name.');
  }
}

/**
 * Issue #360 (unit B): the cut's geometry at a joint, read by SEAM_OVER_RANGE. SEAM_OVER_RANGE's arm (x 12..41,
 * y 4..60, colour C) with its joint off the arm's middle: chain `sleeve_r` (24, 4) -> (24, 32), tip (24, 60), range
 * [-60, 120]. By hand:
 *
 * - Across the elbow line y = 32 the arm's run is x 12..41, centres -11.5..17.5 about 24: width 30, so the plain cap
 *   has radius 15 and box [9, 17, 30, 30], and its pixels at x 9..11 are past the arm — missing.
 * - `cap_shape: "disc"`: the run's ends lie 11.5 + 0.5 = 12 px from the joint on the near side (x 12) and 17.5 + 0.5
 *   = 18 on the far side (x 41), so the half-width about the joint is the nearer, 12; the cap's box is
 *   [12, 20, 24, 24], every pixel of its upper half-disc on the arm. The upper arm's corner at the cut stays on
 *   the upper arm: it keeps its 28 x 30 = 840 px, and the forearm is its 29 x 30 = 870 plus the cap.
 * - `edge: "feather"`: the band is the disc the forearm holds opaque at every turn, the distance to the nearest
 *   pixel centre it does not hold at alpha 255, less sqrt(2); found below by a loop of its own over the forearm as
 *   the definition says it is, not read off the code under test.
 */
const DISC_AT: [number, number] = [24, 32];
const DISC_LIMBS = (extra: Record<string, unknown>): Record<string, unknown> => ({
  arm_r: {
    segments: [
      { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
      { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', range: [-60, 120], ...extra },
    ],
  },
});

function discConfig(extra: Record<string, unknown>): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: DISC_LIMBS(extra),
    bones: [
      { name: 'hip', parent: 'root', at: [24, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[24, 4], DISC_AT], tip: [24, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

function runDiscCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('disc-check');
  try {
    writeRun(join(dir, 'full'), SWEEP_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, extra: Record<string, unknown>): { status: number; out: string; fig: Record<string, unknown> | null; parts: PartsFile | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(discConfig(extra)));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      const pj = join(dir, label, 'parts.json');
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')), parts: existsSync(pj) ? readParts(pj) : null };
    };
    const hard = built('hard', {});
    const disc = built('disc', { cap_shape: 'disc' });
    const feather = built('feather', { edge: 'feather' });
    const both = built('both', { edge: 'feather', cap_shape: 'disc' });
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const pose = (fig: Record<string, unknown> | null, a: number): SweepPose | undefined => line(fig)?.joints[0]?.poses.find((p) => p.degrees === a);
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.shape ?? 'plain'} [${j.poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}`).join(' ')}]`).join('; ')}`;
    };
    const rec = (b: { parts: PartsFile | null }, n: string): PartRecord | undefined => b.parts?.parts.find((q) => q.name === n);
    // By hand, from the definitions: the upper half-disc's pixels (centres within r of the joint, rows above the line).
    const halfDisc = (r: number, keep: (x: number) => boolean): number => {
      let n = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) if (keep(x) && (x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2 <= r * r) n++;
      return n;
    };
    const onArm = (x: number): boolean => x >= 12 && x <= 41;
    const discLayer = halfDisc(12, onArm);
    const hardLayer = halfDisc(15, onArm);
    const hardMissing = halfDisc(15, (x) => !onArm(x));
    const dc = rec(disc, 'forearm_r')?.limb?.cap;
    const discLine = disc.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const wantDiscLine = `  limb cap: "arm_r" joint "elbow" at [24, 32], on "forearm_r": a disc of radius 12 px (cap_shape "disc": the joint's distance to the nearer side of the limb, 30 px across the joint line), box [12, 20, 24, 24] — on the upper side of the line ${discLayer} px from the layer, 0 px from "upperarm_r", none missing`;
    const zero = (fig: Record<string, unknown> | null): boolean => [-60, 30, 120].every((a) => pose(fig, a)?.status === 'PASS' && pose(fig, a)?.px_over_40 === 0);
    say(
      'CK440_CAP_SHAPE_DISC_SIZES_THE_CAP_BY_THE_HALF_WIDTH_ABOUT_THE_JOINT_KEEPS_THE_UPPER_S_CORNER_AND_LEAVES_NO_PIXEL_OF_THE_DISC_UNCOVERED_AT_ANY_ANGLE',
      hard.status === 0 &&
        disc.status === 0 &&
        JSON.stringify(rec(hard, 'forearm_r')?.limb?.cap) === `{"at":[24,32],"width":30,"radius":15,"box":[9,17,30,30],"layer_px":${hardLayer},"missing_px":${hardMissing},"short_px":{"left":${halfDisc(15, (x) => x < 12)},"right":${halfDisc(15, (x) => x > 41)}}}` &&
        JSON.stringify(dc) === `{"at":[24,32],"width":30,"radius":12,"box":[12,20,24,24],"layer_px":${discLayer},"missing_px":0,"shape":"disc","upper_px":0}` &&
        rec(disc, 'upperarm_r')?.opaque_px === 840 &&
        rec(disc, 'forearm_r')?.opaque_px === 29 * 30 + discLayer &&
        discLine === wantDiscLine &&
        line(disc.fig)?.joints[0]?.shape === 'disc' &&
        line(hard.fig)?.joints[0]?.shape === undefined &&
        zero(disc.fig) &&
        (pose(hard.fig, 120)?.px_over_40 ?? 0) > 0 &&
        disc.out.includes(`joint "elbow" (arm_r, "forearm_r" on "sleeve_r1", range [-60, 120], cap_shape "disc": no pixel over 40 in the disc) at 120°: PASS — `),
      `plain cap ${JSON.stringify(rec(hard, 'forearm_r')?.limb?.cap)} (by hand ${hardLayer} from the layer, ${hardMissing} missing); disc cap ${JSON.stringify(dc)} (by hand ${discLayer} from the layer); upper arm ${rec(disc, 'upperarm_r')?.opaque_px} px (by hand 840, its corner kept), forearm ${rec(disc, 'forearm_r')?.opaque_px} (by hand ${29 * 30 + discLayer}); line ${discLine === wantDiscLine ? 'as derived' : `GOT ${discLine}`}; SEAM_OVER_RANGE plain ${poses(hard.fig)}, disc ${poses(disc.fig)}`,
      'issue #360 items 10 and 12: with the bone off the arm\'s middle the plain cap\'s disc, half the width, runs past the arm on the near side — 19 cap pixels the layer has not got — and the turned forearm uncovers the joint; the disc sized by the half-width about the joint lies on the arm, every pixel of it comes from the art, and the turned forearm covers it at both ends of the range and its middle',
    );

    // The planted cap: the disc build with 8 cap pixels cleared — rig x 22..25, y 24..25, about 7 px above the joint,
    // in parts/ and rig/images/ (padded by rig.ts's PAD) — which the upper arm covers at rest, at -60 and at 30 (turned
    // by 60 degrees or less they stay above the line) and which turn to below the line at 120. 8 rig px is under the
    // rest-pose seam's 50, so only the disc's bar can see them; the same plant on the plain build is the mutant.
    const plant = (from: string, to: string): { status: number; out: string; fig: Record<string, unknown> | null; cleared: number } => {
      const d = join(dir, to);
      cpSync(join(dir, from), d, { recursive: true });
      rmSync(join(d, 'check'), { recursive: true, force: true });
      const fore = readParts(join(d, 'parts.json')).parts.find((p) => p.name === 'forearm_r') as PartRecord;
      let cleared = 0;
      for (const [file, x0, y0] of [[join(d, 'parts', 'forearm_r.png'), fore.x, fore.y], [join(d, 'rig', 'images', 'forearm_r.png'), fore.x - PAD, fore.y - PAD]] as const) {
        const img = readPng(file);
        for (let y = 24; y <= 25; y++) {
          for (let x = 22; x <= 25; x++) {
            const o = ((y - y0) * img.width + (x - x0)) * 4;
            if (img.data[o + 3] === 255 && file.endsWith(join('parts', 'forearm_r.png'))) cleared++;
            img.data.fill(0, o, o + 4);
          }
        }
        writeFileSync(file, encodePngBytes(img));
      }
      const r = runCli(['check', '--rig', join(d, 'rig'), '--parts', d, '--out', join(d, 'check')]);
      return { ...r, fig: readJsonFile(join(d, 'check', 'check.json')), cleared };
    };
    const holed = plant('disc', 'disc-holed');
    const plainHoled = plant('hard', 'hard-holed');
    const red = holed.out.split('\n').map((l) => l.replace(/^\[check\] /, '')).filter((l) => l.startsWith('  FAIL  CHECK_SEAM_OVER_RANGE: '));
    const hp = pose(holed.fig, 120);
    say(
      'CK441_A_DISC_CAP_WITH_A_HOLE_TOO_SMALL_FOR_THE_SEAM_BAR_FAILS_AT_THE_ANGLE_THAT_UNCOVERS_IT_AND_THE_SAME_HOLE_IN_A_PLAIN_CAP_PASSES',
      holed.cleared === 8 &&
        plainHoled.cleared === 8 &&
        holed.status === 1 &&
        pose(holed.fig, -60)?.status === 'PASS' &&
        pose(holed.fig, 30)?.status === 'PASS' &&
        hp?.status === 'FAIL' &&
        hp.px_over_40 > 0 &&
        hp.rig_px_over_40 <= SEAM_PX_BAR &&
        hp.mean <= SEAM_MEAN_BAR &&
        red.length === 1 &&
        red[0].startsWith('  FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 120° — ') &&
        red[0].includes(`the cap is cap_shape "disc", which promises the disc covered at every pose — no pixel of it over 40, under the rest-pose seam's bar as well — and the bend shows what lies behind the limb there`) &&
        barsNotMet(holed.fig ?? {}).join(',') === SWEEP_LINE &&
        plainHoled.status === 0 &&
        pose(plainHoled.fig, 120)?.status === 'PASS',
      `cleared ${holed.cleared} px of the disc cap; check exit ${holed.status}, ${poses(holed.fig)}; ${red[0]?.trim().slice(0, 260) ?? 'no FAIL line'}; the same hole in the plain cap: exit ${plainHoled.status}, ${poses(plainHoled.fig)}`,
      'the card\'s bar for the disc: no pixel of it uncovered at the range\'s ends. A hole of 8 rig px is under the rest-pose seam\'s 50, so the seam alone would pass it — the plain cap\'s twin, the mutant, does — and the disc\'s own bar names the joint and the angle the hole turns into view at',
    );

    // The feathered edge: its band by hand, the opaque forearm as the definitions above make it.
    const band = (opaque: (x: number, y: number) => boolean, r: number): number => {
      let near = r + 2;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (!opaque(x, y)) near = Math.min(near, Math.sqrt((x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2));
      return pyRound(Math.min(r, near - Math.SQRT2), 3);
    };
    const inR = (x: number, y: number, r: number): boolean => (x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2 <= r * r;
    const plainFore = (x: number, y: number): boolean => onArm(x) && y <= 60 && (y >= 32 || (y >= 4 && inR(x, y, 15)));
    const discFore = (x: number, y: number): boolean => onArm(x) && y <= 60 && (y >= 32 || (y >= 4 && inR(x, y, 12)));
    const fc = rec(feather, 'forearm_r')?.limb?.cap;
    const bc = rec(both, 'forearm_r')?.limb?.cap;
    const means = (b: { fig: Record<string, unknown> | null }): number[] => [-60, 120].map((a) => pose(b.fig, a)?.mean ?? Number.NaN);
    const notAbove = (a: number[], b: number[]): boolean => a.every((m, i) => m <= b[i]);
    const recomposite = (label: string): string => readFileSync(join(dir, label, 'recomposite_rig.png')).toString('base64');
    say(
      'CK442_A_FEATHERED_EDGE_FADES_OVER_THE_DISC_THE_FOREARM_COVERS_AT_EVERY_TURN_AND_ITS_SEAM_AT_THE_RANGE_S_ENDS_IS_NOT_ABOVE_THE_HARD_CUT_S',
      feather.status === 0 &&
        both.status === 0 &&
        fc?.edge === 'feather' &&
        fc.feather_radius === band(plainFore, 15) &&
        (fc.feathered_px ?? 0) > 0 &&
        bc?.edge === 'feather' &&
        bc.shape === 'disc' &&
        bc.feather_radius === band(discFore, 12) &&
        notAbove(means(feather), means(hard)) &&
        notAbove(means(both), means(disc)) &&
        zero(both.fig) &&
        recomposite('feather') === recomposite('hard') &&
        recomposite('both') === recomposite('hard'),
      `feathered over ${fc?.feather_radius} px (by hand ${band(plainFore, 15)}), ${fc?.feathered_px} px faded; with the disc over ${bc?.feather_radius} (by hand ${band(discFore, 12)}); seam mean at -60 and 120: hard ${means(hard).join(', ')}, feather ${means(feather).join(', ')}, disc ${means(disc).join(', ')}, both ${means(both).join(', ')}; the recomposite, feather and both against hard: ${recomposite('feather') === recomposite('hard') && recomposite('both') === recomposite('hard') ? 'the same bytes' : 'DIFFERENT'}`,
      'issue #360 item 9: the upper arm fades out across the overlap band instead of stopping at the line, but only over the disc the forearm holds opaque at every turn, less a bilinear sample\'s reach — so at rest the two composite to what they did, byte for byte, and no bend shows through the fade what lies behind the limb: the seam at the range\'s ends is the hard cut\'s or below',
    );

    // parts.json carries the two fields' records back as written, and refuses one no assemble could write.
    const pj = (label: string): string => join(dir, label, 'parts.json');
    const back = (label: string): boolean => serializeParts(readParts(pj(label))) === readFileSync(pj(label), 'utf8');
    const edit = (label: string, f: (cap: Record<string, unknown>) => void): PartsError | null => {
      const raw = JSON.parse(readFileSync(pj('both'), 'utf8')) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
      f(raw.parts.find((p) => p.name === 'forearm_r')?.limb?.cap as Record<string, unknown>);
      const p = join(dir, `${label}.parts.json`);
      writeFileSync(p, JSON.stringify(raw));
      return refusals(() => readParts(p));
    };
    const planted = [
      ['a shape that is not "disc"', edit('round', (c) => (c.shape = 'round'))],
      ['a disc without its upper count', edit('noupper', (c) => delete c.upper_px)],
      ['an upper count without the shape', edit('noshape', (c) => delete c.shape)],
      ['an edge without its band', edit('noband', (c) => delete c.feather_radius)],
      ['a feathered count without the edge', edit('noedge', (c) => delete c.edge)],
    ] as const;
    const object = 'PARTS_FIELD_TYPE part "forearm_r" field "limb" "cap"';
    say(
      'CK443_PARTS_JSON_READS_A_DISC_AND_FEATHER_CAP_BACK_AS_WRITTEN_AND_REFUSES_ONE_NO_ASSEMBLE_COULD_WRITE',
      ['hard', 'disc', 'feather', 'both'].every(back) && planted.every(([, e]) => codes(e).startsWith(object)),
      `read back byte for byte: ${['hard', 'disc', 'feather', 'both'].map((l) => `${l} ${back(l) ? 'yes' : 'NO'}`).join(', ')}; planted: ${planted.map(([w, e]) => `${w} -> ${codes(e).slice(0, 70)}`).join('; ')}`,
      'the two fields ride from config.limbs into parts.json, where check reads the disc\'s; a record whose counts and shape disagree is refused by name rather than read as either',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #349: LIMB_ONE_BONE. The limb fixture (fixtures/assemble_fixture.ts, limbConfig) built through the CLI, its
 * idle a swing of the arm's chain: every limb part is a region on its segment's bone, and the line passes over all
 * eight. The mutant gives the forearm a mesh weighted to its link and to `hip` (a pin, the puff-pin family), and the
 * line fails naming the part and `hip`; the same mesh on the link alone passes — a mesh on one bone is as rigid as a
 * region. Without a limb part the line is not written (every example's check.json, held by the chain suite).
 */
function runLimbCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const pixel = [43, 45, 55, 255];
  const full = newRaster(5, 5);
  for (let i = 0; i < full.data.length; i += 4) full.data.set(pixel, i);
  const partial = { ...full, data: full.data.slice() };
  partial.data[(1 * full.width + 1) * 4 + 3] = 254;
  const joint: SweepJoint = { part: 'lead', limb: 'arm', segment: 1, joint: 'bend', bone: 'link', range: [0, 45], at: [2.5, 2.5], radius: 2 };
  const underParts: PartsFile = {
    rig_size: [5, 5], scale_rig_per_source: 1, ghost_px: {}, parts: [{
      name: 'lead', from: 'lead', x: 0, y: 0, w: 5, h: 5, opaque_px: 25, projected_core_px: 0,
      source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
      limb: { name: 'arm', segment: 1, of: 'lead', bone: 'link' },
    }],
  };
  const intact = sweepUnderlay(underParts, () => full, joint);
  const punctured = sweepUnderlay(underParts, () => partial, joint);
  const center = (6 * 13 + 6) * 4;
  say(
    'CK187301_SWEEP_UNDERLAY_KEEPS_ONLY_THE_OPAQUE_NEIGHBOURHOOD_INSIDE_THE_DISC',
    intact.box.join() === '-4,-4,13,13' && intact.px === 1 && intact.image.data.slice(center, center + 4).join() === pixel.join() &&
      punctured.px === 0 && punctured.image.data.every(v => v === 0),
    `intact ${intact.px} px, one neighbour at alpha 254 gives ${punctured.px} px`,
    'the centre and its eight neighbours must lie inside the disc and have alpha 255',
  );
  const dir = temp('limb-check');
  try {
    motionRootAndCellControls(dir, say);
    writeRun(join(dir, 'full'), LIMB_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const c = limbConfig();
      c.motion = { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] };
      edit(c);
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(c));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const forearmMesh = (segments: unknown[]) => (c: Record<string, unknown>): void => {
      delete (c.regions as Record<string, string>).forearm_r;
      c.meshes = { forearm_r: { grid: 5, r: 3, segments } };
    };
    const rows = (fig: Record<string, unknown> | null): string => {
      const l = fig?.[LIMB_LINE] as { status?: string; parts?: Array<{ part: string; status: string; others: string[] }> } | undefined;
      return l === undefined ? 'absent' : `${String(l.status)} ${(l.parts ?? []).map((q) => `${q.part}:${q.status}${q.others.length === 0 ? '' : `+${q.others.join('+')}`}`).join(' ')}`;
    };
    const summary = (out: string): string => out.split('\n').map((l) => l.replace(/^\[check\] /, '')).find((l) => l.startsWith('check: ')) ?? 'no summary';
    const regions = built('regions');
    const pinned = built('pinned', forearmMesh([['sleeve_r1', [15, 30], [15, 50]], ['hip', [32, 8], [32, 20]]]));
    const alone = built('alone', forearmMesh([['sleeve_r1', [15, 30], [15, 50]]]));
    const wantFail =
      'FAIL  CHECK_LIMB_ONE_BONE: limb part "forearm_r" (config.limbs.arm_r segment 1, bone "sleeve_r1") — is weighted to "hip" besides "sleeve_r1"; a limb part rides its one bone with weight 1 — a bend is a rotation at the joint, never a deformed mesh — so a region on "sleeve_r1" (config.regions.forearm_r), or a mesh whose segments name "sleeve_r1" alone, is required (see rig-parts guide CHECK_LIMB_ONE_BONE)';
    const failed = (pinned.out.split('\n').find((l) => l.includes('FAIL  CHECK_LIMB_ONE_BONE')) ?? '').replace(/^\[check\] /, '');
    const all = 'foot_r:PASS shin_r:PASS thigh_r:PASS foot_l:PASS shin_l:PASS thigh_l:PASS forearm_r:PASS upperarm_r:PASS';
    say(
      'CK410_A_LIMB_PART_WEIGHTED_TO_A_SECOND_BONE_FAILS_NAMING_THE_PART_AND_THE_BONE_AND_ON_ITS_ONE_BONE_IT_PASSES',
      regions.status === 0 &&
        rows(regions.fig) === `PASS ${all}` &&
        summary(regions.out).startsWith('check: PASS') &&
        pinned.status === 1 &&
        onlyFailedCheckBar(pinned.fig, LIMB_LINE) &&
        rows(pinned.fig) === `FAIL ${all.replace('forearm_r:PASS', 'forearm_r:FAIL+hip')}` &&
        failed.trim() === wantFail &&
        summary(pinned.out).startsWith('check: FAIL — 1 bar(s) not met; 9 of ') &&
        summaryMatchesBarOutcomes(summary(pinned.out), pinned.fig) &&
        summary(pinned.out).endsWith('; 0 warning(s) (SEAM_OVER_MOTION, not a bar)') &&
        alone.status === 0 &&
        rows(alone.fig) === `PASS ${all}` &&
        barsNotMet(pinned.fig ?? {}).join(',') === LIMB_LINE &&
        ACCEPTABLE_BARS.includes(LIMB_LINE),
      `regions: exit ${regions.status}, ${rows(regions.fig)}, "${summary(regions.out)}"; the forearm pinned to hip: exit ${pinned.status}, ${rows(pinned.fig)}, ${failed.trim() || 'no FAIL line'}; "${summary(pinned.out)}"; a mesh on the link alone: exit ${alone.status}, ${rows(alone.fig)}; barsNotMet of the pinned: ${barsNotMet(pinned.fig ?? {}).join(',')}`,
      'issue #349: a limb part is rigid on its one bone, so a bend is a rotation and a pin or a noodle cannot happen; the check reads what rig.json binds each limb part to, and a second bone is named with the part — the mutant is the chest stub that pinned a sleeve puff, on a cut limb',
    );

    // STRESS_OFF_CHAIN (issue #347) does not read a limb part: LIMB_ONE_BONE holds it to its one bone. The pinned build's
    // forearm is a handwear mesh on sleeve_r1 and hip, the one chain the idle keys — the stress line would read it and
    // fail; it is listed not read, with the reason, and the line says SKIP. The same rig and parts with the limb records
    // stripped: the forearm is read (the negative control, the reading the skip leaves out).
    const pinnedParts = readParts(join(dir, 'pinned', 'parts.json'));
    const pinnedRig = readJsonFile(join(dir, 'pinned', 'rig', 'rig.json')) ?? {};
    const pinnedMotion = readJsonFile(join(dir, 'pinned', 'rig', 'motion.json')) ?? {};
    const hand = pinnedParts.parts.filter((q) => q.from === 'full:handwear-r');
    const skipped = stressPlan(pinnedRig, pinnedMotion, hand);
    const stripped = stressPlan(pinnedRig, pinnedMotion, hand.map((q) => ({ ...q, limb: undefined })));
    const stressFig = pinned.fig?.[STRESS_LINE] as { status?: string; reason?: string } | undefined;
    const forearmWhy = skipped.notRead.find((q) => q.part === 'forearm_r')?.reason ?? '';
    say(
      'CK412_STRESS_OFF_CHAIN_DOES_NOT_READ_A_LIMB_PART_AND_THE_SAME_PART_WITHOUT_ITS_LIMB_RECORD_IS_READ',
      skipped.read.length === 0 &&
        forearmWhy === 'a limb segment (config.limbs.arm_r), held to its one bone "sleeve_r1" by LIMB_ONE_BONE, so it turns rigidly by construction' &&
        stressFig?.status === 'SKIP' &&
        String(stressFig.reason).includes('"forearm_r": a limb segment (config.limbs.arm_r)') &&
        stripped.read.map((q) => q.part).join(',') === 'forearm_r' &&
        JSON.stringify(stripped.read[0]?.off_chain.map((o) => o.bone)) === '["hip"]',
      `with the limb records: read ${skipped.read.map((q) => q.part).join(',') || 'none'}, forearm_r not read because ${forearmWhy}; check.json ${stressFig?.status}; stripped of them: read ${stripped.read.map((q) => `${q.part} off ${q.off_chain.map((o) => o.bone).join('+')}`).join(', ')}`,
      'issue #349: a limb part is held to its one bone by LIMB_ONE_BONE, read statically off rig.json, so the interim stress turn would only read a second bar for one fact; the stripped run is the reading the skip leaves out, a forearm pinned to hip that the limb bar already fails',
    );

    // The line by itself: under config.turn a part rides its bone's leaf twin, which counts as the bone; a part with no
    // slot is bound to nothing; a parts.json with no limb part writes no line.
    const parts = { rig_size: [64, 64], scale_rig_per_source: 0.5, ghost_px: {}, parts: [{ name: 'forearm_r', from: 'full:handwear-r', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, limb: { name: 'arm_r', segment: 1, of: 'arm', bone: 'sleeve_r1', joint: 'elbow' } }] } as unknown as PartsFile;
    const rigWith = (slotBone: string | null): Record<string, unknown> => ({ slots: slotBone === null ? [] : [{ name: 'forearm_r', bone: slotBone, attachment: 'forearm_r' }], skins: { default: slotBone === null ? {} : { forearm_r: { forearm_r: { image: 'forearm_r.png' } } } } });
    const p1: Problem[] = [];
    const twin = limbLine(parts, rigWith('turn_forearm_r_sleeve_r1'), p1);
    const p2: Problem[] = [];
    const noSlot = limbLine(parts, rigWith(null), p2);
    const p3: Problem[] = [];
    const other = limbLine(parts, rigWith('sleeve_r0'), p3);
    const none = limbLine({ ...parts, parts: [{ ...parts.parts[0], limb: undefined }] } as PartsFile, rigWith('sleeve_r1'), []);
    const contourReport = [{ part: 'forearm_r', mode: 'contour', regions: [{ name: 'bust_r', bone: 'declared_r' }, { name: 'bust_l', bone: 'declared_l' }] }];
    const declared = limbLine(parts, rigWith('declared_r'), [], contourReport);
    const declaredTwin = limbLine(parts, rigWith('turn_forearm_r_declared_r'), [], contourReport);
    const undeclaredProblems: Problem[] = [];
    const undeclared = limbLine(parts, rigWith('hip'), undeclaredProblems, contourReport);
    const wrongPart = limbLine(parts, rigWith('declared_r'), [], [{ ...contourReport[0], part: 'upperarm_r' }]);
    const latticeReport = limbLine(parts, rigWith('declared_r'), [], [{ ...contourReport[0], mode: 'lattice' }]);
    const noReport = limbLine(parts, rigWith('declared_r'), []);
    say('CK414_ONLY_CONTOUR_REGION_BONES_DECLARED_FOR_THIS_LIMB_PART_ARE_ACCEPTED_AND_NAMED',
      declared?.status === 'PASS' && declaredTwin?.status === 'PASS' && JSON.stringify(declared.parts[0].region_bones) === '["declared_r","declared_l"]' &&
      undeclared?.status === 'FAIL' && undeclaredProblems[0]?.code === 'CHECK_LIMB_ONE_BONE' && undeclared?.parts[0].others.join() === 'hip' &&
      wrongPart?.status === 'FAIL' && latticeReport?.status === 'FAIL' && noReport?.status === 'FAIL',
      `declared ${JSON.stringify(declared)}; undeclared ${undeclared?.status}; other part ${wrongPart?.status}; lattice ${latticeReport?.status}; absent ${noReport?.status}`,
      'a contour region carrier is declared for one exact part, and every other bone still fires the existing limb gate');

    say(
      'CK411_A_LIMB_PART_ON_ITS_BONE_S_TURN_TWIN_PASSES_ON_NO_BONE_OR_ANOTHER_FAILS_AND_WITHOUT_LIMBS_NO_LINE_IS_WRITTEN',
      twin?.status === 'PASS' &&
        p1.length === 0 &&
        noSlot?.status === 'FAIL' &&
        p2.length === 1 &&
        p2[0].detail.startsWith('is bound to no bone in rig.json') &&
        other?.status === 'FAIL' &&
        JSON.stringify(other.parts[0].others) === '["sleeve_r0"]' &&
        p3[0]?.detail.startsWith('is weighted to "sleeve_r0" besides "sleeve_r1"') === true &&
        none === null,
      `on turn_forearm_r_sleeve_r1: ${twin?.status}; no slot: ${noSlot?.status}, ${p2[0]?.detail.slice(0, 60)}; on sleeve_r0: ${other?.status} ${JSON.stringify(other?.parts[0].others)}; no limb part: ${JSON.stringify(none)}`,
      'the turn control carries a part on an identity twin of its bone, which is the bone; a part bound to nothing or to the wrong bone is not riding its limb bone, and a check with no limb writes what it wrote before',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #579: `cap_shape: "ball"` on a notched hinge. The arm of SEAM_OVER_RANGE's controls (x 12..41, y 4..60,
 * colour C) with its elbow at (27, 32), the middle of the arm, and a V-notch below the elbow line: on row 32 + d
 * (d 0..7), 8 - d px cut from each edge, 72 px in all, transparent in the layer. By hand:
 *
 * - The run across the line is x 12..41, centres -14.5..14.5 about 27, so the half-width about the joint is 15 on
 *   either side: the disc's radius, box [12, 17, 30, 30]. Its upper half (centre above the line, rows <= 31) lies on
 *   the arm; its lower half (rows >= 32) is the arm's but for the notch's pixels inside the disc — counted below by
 *   loops of their own over the definitions, not read off the code under test.
 * - The cap image is the 30 x 30 box, the disc in colour BALL_RGB (80, 50, 30) and transparent outside it — the
 *   author's ball, both halves. Under "disc" the image gives the upper half and the notch stays; under "ball" it
 *   gives the upper half and the notch's pixels in the disc, and every pixel the layer paints below the line stays.
 * - Bent about the joint, the forearm under "ball" carries a whole disc about the pivot, which a turn maps onto
 *   itself, so no pixel of the joint's art is uncovered; under "disc" the turned notch uncovers it, and the disc's
 *   own bar (no pixel over 40) names the angle.
 * - Without the image, the ball's notch pixels are missing — left of the axis (x <= 26) and right of it alike.
 */
const BALL_AT: [number, number] = [27, 32];
const BALL_RGB: [number, number, number] = [80, 50, 30];
const notchCut = (x: number, y: number): boolean => y >= 32 && y <= 39 && (x < 12 + 8 - (y - 32) || x >= 42 - (8 - (y - 32)));
const NOTCH_FULL: RunLayerSpec[] = [
  {
    name: 'handwear-r',
    depth: 0.5,
    rects: [
      { x0: 12, y0: 4, x1: 42, y1: 32, colour: C },
      ...Array.from({ length: 8 }, (_, d) => ({ x0: 12 + 8 - d, y0: 32 + d, x1: 42 - (8 - d), y1: 33 + d, colour: C })),
      { x0: 12, y0: 40, x1: 42, y1: 61, colour: C },
    ],
  },
];

function ballConfig(extra: Record<string, unknown>): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: {
      arm_r: {
        segments: [
          { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
          { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', range: [-45, 45], ...extra },
        ],
      },
    },
    bones: [
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], BALL_AT], tip: [27, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

function runBallCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('ball-check');
  try {
    writeRun(join(dir, 'full'), NOTCH_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const R = 15;
    const inBall = (x: number, y: number): boolean => (x + 0.5 - BALL_AT[0]) ** 2 + (y + 0.5 - BALL_AT[1]) ** 2 <= R * R;
    const img = newRaster(30, 30);
    for (let j = 0; j < 30; j++) for (let i = 0; i < 30; i++) if (inBall(12 + i, 17 + j)) img.data.set([...BALL_RGB, 255], (j * 30 + i) * 4);
    writeFileSync(join(dir, 'ball.png'), encodePngBytes(img));
    // Issue #598's mutant: the same ball with its lower half (rows >= 32, the joint line's lower side) left unpainted.
    const upperOnly = newRaster(30, 30);
    for (let j = 0; j < 30; j++) for (let i = 0; i < 30; i++) if (inBall(12 + i, 17 + j) && 17 + j <= 31) upperOnly.data.set([...BALL_RGB, 255], (j * 30 + i) * 4);
    writeFileSync(join(dir, 'ball_upper.png'), encodePngBytes(upperOnly));
    const built = (label: string, extra: Record<string, unknown>, cmd: 'build' | 'assemble' = 'build'): { status: number; out: string; fig: Record<string, unknown> | null; parts: PartsFile | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(ballConfig(extra)));
      const r = runCli([cmd, '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      // assemble alone writes under <out>/rig; build writes parts.json at <out>.
      const pj = cmd === 'build' ? join(dir, label, 'parts.json') : join(dir, label, 'rig', 'parts.json');
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')), parts: existsSync(pj) ? readParts(pj) : null };
    };
    const disc = built('disc', { cap_shape: 'disc', cap: 'ball.png' });
    const ball = built('ball', { cap_shape: 'ball', cap: 'ball.png' });
    const bare = built('bare', { cap_shape: 'ball' }, 'assemble');
    const halfBall = built('halfball', { cap_shape: 'ball', cap: 'ball_upper.png' });
    // By hand, from the definitions above.
    let upperHalf = 0;
    let lowerNotch = 0;
    let lowerArt = 0;
    let notchLeft = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 12; x <= 41; x++) {
        if (!inBall(x, y)) continue;
        if (y <= 31) upperHalf++;
        else if (notchCut(x, y)) {
          lowerNotch++;
          if (x <= 26) notchLeft++;
        } else lowerArt++;
      }
    }
    const notchAll = Array.from({ length: 8 }, (_, d) => 2 * (8 - d)).reduce((a, b) => a + b, 0);
    const cap = (b: { parts: PartsFile | null }): NonNullable<PartRecord["limb"]>["cap"] => b.parts?.parts.find((q) => q.name === 'forearm_r')?.limb?.cap;
    const capLine = (b: { out: string }): string => b.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const head = `  limb cap: "arm_r" joint "elbow" at [27, 32], on "forearm_r": a disc of radius 15 px (cap_shape "ball": the joint's distance to the nearer side of the limb, 30 px across the joint line), box [12, 17, 30, 30] — on the upper side of the line`;
    const wantBall = `${head} ${upperHalf} px from the cap image, 0 px from the layer, 0 px from "upperarm_r", none missing; cap_shape "ball": on the lower side of the line ${lowerNotch} px written into "forearm_r" from the cap image where its layer is transparent (alpha 0), ${lowerArt} px left as painted, none missing`;
    const wantBare = `${head} ${upperHalf} px from the layer, 0 px from "upperarm_r", none missing; cap_shape "ball": on the lower side of the line 0 px written into "forearm_r" from a cap image (none is named) where its layer is transparent (alpha 0), ${lowerArt} px left as painted, ${lowerNotch} px missing — the layer is transparent there and no cap image gives a pixel, and the tool invents none: paint them into a 30x30 image whose pixel (i, j) is rig pixel (12 + i, 17 + j), and name it in the segment's "cap"`;
    const bareLint = bare.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  LINT "forearm_r" cap')) ?? '';
    // Bar 1: the lower part's PNG under "ball" against "disc", inside the art "disc" wrote (alpha above 0).
    const png = (label: string): Raster => readPng(join(dir, label, 'parts', 'forearm_r.png'));
    const pd = png('disc');
    const pb = png('ball');
    const rd = disc.parts?.parts.find((q) => q.name === 'forearm_r');
    const rb = ball.parts?.parts.find((q) => q.name === 'forearm_r');
    let artPx = 0;
    let artChanged = 0;
    let written = 0;
    let writtenAsImage = 0;
    let otherChanged = 0;
    if (pd.width === pb.width && pd.height === pb.height && rd !== undefined) {
      for (let y = 0; y < pd.height; y++) {
        for (let x = 0; x < pd.width; x++) {
          const o = (y * pd.width + x) * 4;
          const same = [0, 1, 2, 3].every((c) => pd.data[o + c] === pb.data[o + c]);
          if (pd.data[o + 3] > 0) {
            artPx++;
            if (!same) artChanged++;
          } else if (pb.data[o + 3] > 0) {
            written++;
            const gx = rd.x + x;
            const gy = rd.y + y;
            if (notchCut(gx, gy) && inBall(gx, gy) && [0, 1, 2].every((c) => pb.data[o + c] === BALL_RGB[c]) && pb.data[o + 3] === 255) writtenAsImage++;
          } else if (!same) otherChanged++;
        }
      }
    }
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const pose = (fig: Record<string, unknown> | null, a: number): SweepPose | undefined => line(fig)?.joints[0]?.poses.find((p) => p.degrees === a);
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.shape ?? 'plain'} [${j.poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}`).join(' ')}]`).join('; ')}`;
    };
    const rows = (b: { out: string }): string[] => b.out.split('\n').map((l) => l.replace(/^\[check\] /, '')).filter((l) => l.startsWith('    joint "elbow" (arm_r, "forearm_r"'));
    say(
      'CK570_CAP_SHAPE_BALL_WRITES_THE_LOWER_HALF_ONLY_WHERE_THE_LOWER_LAYER_IS_TRANSPARENT_COUNTS_IT_APART_AND_CHANGES_NO_PAINTED_PIXEL',
      ball.status === 0 &&
        notchAll === 72 &&
        JSON.stringify(cap(ball)) ===
          `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":0,"image_px":${upperHalf},"missing_px":0,"shape":"ball","upper_px":0,"lower_px":${lowerNotch},"lower_kept_px":${lowerArt},"lower_missing_px":0}` &&
        JSON.stringify(cap(disc)) === `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":0,"image_px":${upperHalf},"missing_px":0,"shape":"disc","upper_px":0}` &&
        capLine(ball) === wantBall &&
        rd !== undefined &&
        rb !== undefined &&
        [rd.x, rd.y, rd.w, rd.h].join() === [rb.x, rb.y, rb.w, rb.h].join() &&
        rb.opaque_px === rd.opaque_px + lowerNotch &&
        artPx === rd.opaque_px &&
        artChanged === 0 &&
        written === lowerNotch &&
        writtenAsImage === lowerNotch &&
        otherChanged === 0,
      `ball cap ${JSON.stringify(cap(ball))} (by hand upper ${upperHalf}, lower written ${lowerNotch} of the notch's ${notchAll}, ${lowerArt} left as painted); line ${capLine(ball) === wantBall ? 'as derived' : `GOT ${capLine(ball)}`}; forearm PNG ${pb.width}x${pb.height} against disc's ${pd.width}x${pd.height}: ${artPx} px of disc's art (alpha > 0), ${artChanged} changed; ${written} px written where disc's is transparent, ${writtenAsImage} of them notch pixels in the disc in the image's colour; ${otherChanged} other differences`,
      'issue #579 bars 1 and the line: the ball\'s lower half is the author\'s image, written only where the lower piece is transparent (alpha 0, the reading the upper half gives a layer\'s pixel), so the lower layer\'s painted pixels are the disc build\'s byte for byte and the only pixels that move are the notch\'s inside the disc; the line counts the lower half apart from the upper',
    );
    say(
      'CK571_A_BALL_ON_A_NOTCHED_HINGE_PASSES_SEAM_OVER_RANGE_AT_ITS_RANGE_AND_THE_DISC_ON_THE_SAME_HINGE_FAILS_ITS_OWN_BAR',
      ball.status === 0 &&
        line(ball.fig)?.status === 'PASS' &&
        [-45, 0, 45].every((a) => pose(ball.fig, a)?.status === 'PASS' && pose(ball.fig, a)?.px_over_40 === 0) &&
        disc.status === 1 &&
        line(disc.fig)?.status === 'FAIL' &&
        pose(disc.fig, 0)?.status === 'PASS' &&
        [-45, 45].every((a) => pose(disc.fig, a)?.status === 'FAIL' && (pose(disc.fig, a)?.px_over_40 ?? 0) > 0),
      `SEAM_OVER_RANGE ball ${poses(ball.fig)}, disc ${poses(disc.fig)}; ball rows: ${rows(ball).map((r) => r.trim().slice(0, 160)).join(' | ')}; disc rows: ${rows(disc).map((r) => r.trim().slice(0, 160)).join(' | ')}`,
      'issue #579 bar 2: the notch beside a hinge leaves the disc cap\'s turned forearm short where the notch turns into the joint, and the disc\'s own bar — no pixel over 40 — names both ends of the range; the ball fills the notch inside the disc, a whole disc about the pivot that a turn maps onto itself, so the same range reads no pixel over 40 with no hand edit of the layer',
    );
    say(
      'CK572_A_BALL_WITHOUT_AN_IMAGE_COUNTS_ITS_TRANSPARENT_LOWER_HALF_MISSING_AS_THE_UPPER_HALF_S_ARE_AND_NAMES_THEM_IN_THE_LINT',
      bare.status === 0 &&
        lowerNotch === 2 * notchLeft &&
        JSON.stringify(cap(bare)) ===
          `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":${upperHalf},"missing_px":${lowerNotch},"short_px":{"left":${notchLeft},"right":${lowerNotch - notchLeft}},"shape":"ball","upper_px":0,"lower_px":0,"lower_kept_px":${lowerArt},"lower_missing_px":${lowerNotch}}` &&
        capLine(bare) === wantBare &&
        bareLint ===
          `  LINT "forearm_r" cap at [27, 32] (limb "arm_r", joint "elbow", radius 15 px): short_px left ${notchLeft}, right ${lowerNotch - notchLeft}: no layer gives them — ${lowerNotch} px of the disc on the lower side of the cut (cap_shape "ball"), where "forearm_r"'s layer is transparent and no cap image gives a pixel; the rest of the disc is filled, ${upperHalf} px from "forearm_r"'s layer, 0 px from "upperarm_r", on the lower side 0 px written, ${lowerArt} px left as painted`,
      `bare ball cap ${JSON.stringify(cap(bare))}; line ${capLine(bare) === wantBare ? 'as derived' : `GOT ${capLine(bare)}`}; LINT ${bareLint === '' ? 'absent' : bareLint}`,
      'issue #579: the tool invents no pixel of the ball — where the lower piece is transparent and no image gives one, the pixel is missing, in missing_px and short_px by side and in the LINT, exactly as the upper half\'s missing pixels are counted; the planted mutant is the build without the image, so the notch is named rather than filled',
    );
    // Issue #598: the ball is held to the disc's rule, over the whole disc.
    const discRule = (b: { out: string }): string[] => b.out.split('\n').filter((l) => l.includes('FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow"'));
    const ballWords = 'the cap is cap_shape "ball", which promises the disc covered at every pose, on both sides of the joint line — no pixel of it over 40, under the rest-pose seam\'s bar as well';
    const discWords = 'the cap is cap_shape "disc", which promises the disc covered at every pose — no pixel of it over 40, under the rest-pose seam\'s bar as well';
    say(
      'CK590_A_BALL_JOINT_S_ROW_SAYS_SHAPE_BALL_IS_HELD_TO_THE_DISC_RULE_AND_ITS_WHOLE_DISC_READS_NO_PIXEL_OVER_40',
      ball.status === 0 &&
        line(ball.fig)?.status === 'PASS' &&
        line(ball.fig)?.joints[0]?.shape === 'ball' &&
        line(disc.fig)?.joints[0]?.shape === 'disc' &&
        [-45, 0, 45].every((a) => pose(ball.fig, a)?.status === 'PASS' && pose(ball.fig, a)?.px_over_40 === 0) &&
        discRule(ball).length === 0 &&
        discRule(disc).length === 2 &&
        discRule(disc).every((l) => l.includes(discWords)) &&
        // Issue #609 (from #598): the console row names the shape that held it, a ball as a disc, at every pose.
        rows(ball).length === 3 &&
        rows(ball).every((r) => r.includes(', cap_shape "ball": no pixel over 40 in the disc) at ')) &&
        rows(disc).length === 3 &&
        rows(disc).every((r) => r.includes(', cap_shape "disc": no pixel over 40 in the disc) at ')),
      `SEAM_OVER_RANGE ball ${poses(ball.fig)}, disc ${poses(disc.fig)}; disc-rule lines ball ${discRule(ball).length}, disc ${discRule(disc).length}; console rows ball: ${rows(ball).map((r) => r.trim().slice(0, 140)).join(' | ') || 'none'}`,
      'issue #598: a ball is held to the disc rule as a disc is, and the row says which shape held it — check.json\'s shape and the console row\'s cap_shape label alike (issue #609); a whole disc about the pivot maps onto itself at every turn, so by construction no pixel of the joint\'s art is uncovered and the rule reads 0 frame px over 40 at every pose; the disc\'s message keeps its words',
    );
    const hb = line(halfBall.fig);
    say(
      'CK591_A_BALL_WITH_NO_LOWER_HALF_FAILS_THE_DISC_RULE_BY_NAME_UNDER_THE_SEAM_S_BAR',
      halfBall.status === 1 &&
        cap(halfBall)?.lower_missing_px === lowerNotch &&
        hb?.status === 'FAIL' &&
        hb.joints[0]?.shape === 'ball' &&
        pose(halfBall.fig, 0)?.status === 'PASS' &&
        [-45, 45].every((a) => {
          const p = pose(halfBall.fig, a);
          return p !== undefined && p.status === 'FAIL' && p.px_over_40 > 0 && p.mean <= SEAM_MEAN_BAR && p.rig_px_over_40 <= SEAM_PX_BAR;
        }) &&
        discRule(halfBall).length === 2 &&
        discRule(halfBall).every((l) => l.includes(ballWords)),
      `SEAM_OVER_RANGE half ball ${poses(halfBall.fig)}; lower_missing_px ${cap(halfBall)?.lower_missing_px} (by hand ${lowerNotch}); disc-rule lines: ${discRule(halfBall).map((l) => l.trim().slice(0, 400)).join(' | ')}`,
      'issue #598\'s planted mutant: the cap image paints only the upper half, so the notch inside the disc is missing on the lower side; bent, the turned notch uncovers the joint\'s art — under the rest-pose seam\'s bar, which alone passed the joint before this rule held a ball — and the disc rule names the joint, both ends of the range and cap_shape "ball"',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Issue #991 uses the production weight rule on a synthetic strip with a short hull edge. */
function runWeightStepChecks991(dir: string, say: ReturnType<typeof counter>['say']): void {
  const cases = new Map<string, { report: ReturnType<typeof checkStage>; rig: RigSpec; config: { path: string; sha256: string } }>();
  const bin = suiteRigc();
  const runner = rigcRunnerAt(bin, spawnRigc);
  for (const kind of ['cap', 'floor']) {
    for (const [form, width] of [['cut', 3], ['continuous', 3], ['cut', 30]] as const) {
      const label = `${kind}-${form}-${width}`;
      const home = join(dir, label);
      writeCheckRig(home);
      const rig = readJsonAt(join(home, 'rig.json')) as RigSpec;
      const motion = readJsonAt(join(home, 'motion.json')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
      const points: Array<[string, number, number]> = kind === 'cap'
        ? [['a', 1.5, 10], ['b', 1.5, 11], ['c', 1.5, 12], ['d', -10, 0], ['e', 13, 0]]
        : [['a', 1.5, 3], ['b', 1.5, 4], ['c', 1.5, 5], ['d', -15, 0]];
      const part = { ...CHECK_PARTS[0], w: width };
      const stage = rig.skeleton;
      const origins = new Map(points.map(([bone, x, y]) => [bone, { x: stage.x + part.x + x, y: stage.y + cropToSpineY(part.y + y, stage.height) }]));
      for (const [name] of points) {
        if (name === 'd') rig.bones.push({ name: 'd_ctl', parent: 'root', ...origins.get(name)! }, { name: 'd', parent: 'd_ctl', x: 0, y: 0 });
        else rig.bones.push({ name, parent: 'root', ...origins.get(name)! });
      }
      const segments = points.map(([bone, x, y]) => ({ bone, a: [x, y] as Point, b: [x, y] as Point }));
      const corners = [[0, 0], [width, 0], [width, part.h], [0, part.h]];
      const declared = form === 'continuous' ? { maxInfluences: null, floor: 'continuous' as const } : undefined;
      const weights = corners.map(([x, y]) => {
        const shares = writtenShares({ region: -1, g: 0, influences: influences([x, y], segments, 1, meshLimits(declared)) }, declared?.floor);
        const world = { x: stage.x + part.x + x, y: stage.y + cropToSpineY(part.y + y, stage.height) };
        return shares.map(({ bone, weight }) => ({ bone, x: world.x - origins.get(bone)!.x, y: world.y - origins.get(bone)!.y, weight }));
      });
      rig.slots.find((slot) => slot.name === 'back')!.bone = 'a';
      rig.skins.default.back.back = { type: 'mesh', image: 'back.png', width, height: part.h, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], hull: 4, weights };
      motion.animations.idle.tracks.push({ bone: 'd_ctl', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [kind === 'cap' ? 11 : 100] }, { t: 1, v: [0] }] });
      const image = checkPartRaster(part);
      const bytes = encodePngBytes(image);
      writeFileSync(join(home, 'images', 'back.png'), bytes);
      writeFileSync(join(home, 'parts', 'back.png'), bytes);
      const parts = readParts(join(home, 'parts.json'));
      Object.assign(parts.parts[0], { w: width, opaque_px: image.data.filter((value, index) => index % 4 === 3 && value > OPAQUE_ALPHA_ABOVE).length });
      writeFileSync(join(home, 'parts.json'), serializeParts(parts));
      writeFileSync(join(home, 'rig.json'), JSON.stringify(rig));
      writeFileSync(join(home, 'motion.json'), JSON.stringify(motion));
      const configPath = join(home, 'config.json');
      const configBytes = Buffer.from(JSON.stringify({
        ...minimalConfig(),
        assemble: { rig_scale: 1, plan: [['back', 'full', 'topwear'], ['front', 'head', 'face']] },
        bones: points.map(([name, x, y]) => ({ name, parent: 'root', at: [part.x + x, part.y + y] })),
        meshes: { back: { grid: width, r: 1, segments: points.map(([bone, x, y]) => [bone, [part.x + x, part.y + y], [part.x + x, part.y + y]]), ...(declared === undefined ? {} : { influences: declared }) } },
        regions: { front: 'root' },
        motion: { duration: 1, tracks: [{ bone: 'd', prop: 'translatex', amp: kind === 'cap' ? 11 : 100, period: 1, phase: 0 }] },
      }));
      writeFileSync(configPath, configBytes);
      const config = inputFileRecord(configBytes, configPath);
      const report = checkStage({ rig: home, out: join(home, 'check'), config, noExtremes: true }, runner, bin, () => {});
      cases.set(label, { report, rig, config });
    }
  }
  const cap = cases.get('cap-cut-3')!;
  const floor = cases.get('floor-cut-3')!;
  const targets = (item: typeof cap): Problem[] => item.report.problems.filter((problem) => ['CHECK_TEXTURE_STRETCH', 'CHECK_ANIMATIONS_DO_NOT_FOLD'].includes(problem.code));
  const fix = 'meshes.back.influences {"maxInfluences": null, "floor": "continuous"}';
  // Independent fixture oracle from the point distances at (0, 0), including the written five-place remainder.
  const capOthers = [10, 11, 12].map((y) => 1 / (Math.sqrt(1.5 * 1.5 + y * y) + 1) ** 2);
  const capShare = Math.round((1 / 121) / (1 / 121 + capOthers.reduce((sum, weight) => sum + weight, 0)) * 1e5) / 1e5;
  const floorOthers = [3, 4, 5].map((y) => 1 / (Math.sqrt(1.5 * 1.5 + y * y) + 1) ** 2);
  const floorTotal = 1 / 256 + floorOthers.reduce((sum, weight) => sum + weight, 0);
  const floorShare = Math.round((1 - floorOthers.reduce((sum, weight) => sum + Math.round(weight / floorTotal * 1e5) / 1e5, 0)) * 1e5) / 1e5;
  for (const [id, item, share, cause] of [
    ['CK1053_CAP_SWAP_ON_A_SHORT_HULL_EDGE_NAMES_BOTH_SHARES_AND_THE_PROVEN_CUT', cap, capShare, 'maxInfluences 4'],
    ['CK1054_FLOOR_DROP_ON_A_SHORT_HULL_EDGE_NAMES_BOTH_SHARES_AND_THE_PROVEN_CUT', floor, floorShare, 'floor 0.03'],
  ] as const) {
    const found = targets(item);
    say(id, found.length === 2 && found.every((problem) => problem.detail.includes(`edge 0-1 bone "d": vertex 0 share ${share}, vertex 1 share 0`) &&
      problem.detail.includes(`made by the influence cut (${cause};`) && problem.detail.includes(fix)),
    JSON.stringify(found), 'issue #991 uses a 3 px hull edge whose cut removes d on the neighbour, and requires both failure lines to name the step and its proved remedy');
  }
  const continuous = ['cap-continuous-3', 'floor-continuous-3'].map((key) => cases.get(key)!);
  say('CK1055_THE_IDENTICAL_STRIPS_WITH_THE_CONTINUOUS_UNCAPPED_RULE_PASS', continuous.every((item) => item.report.figures.PASS && targets(item).length === 0),
    JSON.stringify(continuous.map((item) => ({ stretch: item.report.figures.TEXTURE_STRETCH, folds: item.report.figures.ANIMATIONS_DO_NOT_FOLD }))),
    'issue #991 keeps the same four vertices, triangles, segments and driver amplitude and changes only the influence declaration');
  const long = ['cap-cut-30', 'floor-cut-30'].map((key) => cases.get(key)!);
  const longMesh = long[0].rig.skins.default.back.back as MeshAttachment;
  say('CK1056_A_LONG_HULL_EDGE_WITH_THE_CUT_KEEPS_ITS_EXISTING_PASS', long.every((item) => item.report.figures.PASS && targets(item).length === 0) &&
    longMesh.weights[0].some((binding) => binding.bone === 'd' && binding.weight === capShare) &&
    !longMesh.weights[1].some((binding) => binding.bone === 'd' && binding.weight > 0),
    JSON.stringify(long.map((item) => item.report.figures.TEXTURE_STRETCH)), 'issue #991 adds diagnostic evidence without adding a weight-step bar');
  const missing = weightStepText({ ...cap.rig }, 'back', 'back', [0, 1]);
  const stale = weightStepText({ ...cap.rig }, 'back', 'back', [0, 1], { stage: cap.rig.skeleton, config: { ...cap.config, sha256: '0'.repeat(64) } });
  say('CK1057_MISSING_OR_STALE_CONFIG_PROVENANCE_MAKES_THE_REMEDY_CONDITIONAL', [missing, stale].every((text) => text.includes(`vertex 0 share ${capShare}, vertex 1 share 0`) &&
    text.includes('pre-cut shares unavailable; if the influence cut made this step: ' + fix) && !text.includes('made by the influence cut (')),
    `missing ${missing}; stale ${stale}`, 'issue #991 refuses to infer a cut cause from emitted weights alone');
  const changed = JSON.parse(JSON.stringify(cap.rig)) as RigSpec;
  const changedMesh = changed.skins.default.back.back as MeshAttachment;
  changedMesh.weights[0].find((binding) => binding.bone === 'd')!.weight = 0.25;
  changedMesh.weights[0].find((binding) => binding.bone === 'a')!.weight += capShare - 0.25;
  const mismatch = weightStepText({ ...changed }, 'back', 'back', [0, 1], { stage: cap.rig.skeleton, config: cap.config });
  const smooth = cases.get('floor-continuous-3')!;
  const faded = weightStepText({ ...smooth.rig }, 'back', 'back', [0, 1], { stage: smooth.rig.skeleton, config: smooth.config });
  say('CK1058_REPLAY_REJECTS_CHANGED_WEIGHTS_AND_DISTINGUISHES_A_CONTINUOUS_ZERO', mismatch.includes('pre-cut shares unavailable') &&
    !mismatch.includes('made by the influence cut (') && faded.includes('replayed floor "continuous"') && !faded.includes('made by the influence cut ('),
    `changed ${mismatch}; continuous ${faded}`, 'issue #991 needs exact written-share agreement and distinguishes a continuous fade from a discontinuous cut');
  const manyBones = [{ name: 'root', x: 0, y: 0 }];
  const manyWeights = Array.from({ length: 9 }, (_, vertex) => Array.from({ length: 31 }, (_, binding) => {
    const bone = `v${vertex}b${binding}`;
    manyBones.push({ name: bone, x: vertex % 3 === 0 ? 0 : 3, y: vertex % 3 === 2 ? 80 : 0 });
    return { bone, x: 0, y: 0, weight: 1 / 31 };
  }));
  const manyRig = { bones: manyBones, skins: { default: { cloth: { cloth: { type: 'mesh', weights: manyWeights, triangles: [0, 1, 2, 3, 4, 5, 6, 7, 8] } } } } };
  const bounded = foldBonesText(manyRig, {}, 'cloth', 'cloth', 0, [0, 1, 2]);
  const boundedBytes = Buffer.byteLength(bounded);
  say('CK1059_WEIGHT_STEP_DETAIL_STAYS_WITHIN_THE_EXISTING_PRINTED_LINE_LIMIT', boundedBytes < PRINTED_LINE_LIMIT &&
    (bounded.match(/weight step /g) ?? []).length === 3 && (bounded.match(/edge \d-\d bone /g) ?? []).length === 9,
    `${boundedBytes} bytes for three fold groups with 31 disjoint bindings per vertex; limit ${PRINTED_LINE_LIMIT}`,
    'issue #991 shows one differing bone per edge in written-share order so uncapped weights cannot multiply every fold detail by the binding count');
}

export { runBallCheckCases, runDiscCheckCases, runLimbCheckCases, runWeightStepChecks991 };
