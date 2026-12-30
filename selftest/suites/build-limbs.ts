import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  assembleConfig, C, HEAD_LAYERS, SOURCE_SIDE, NAVY, writeAssembleFixture, writeRun, type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import { DEFAULT_PROJECT_RULE } from '../../src/assemble.ts';
import { PartsError } from '../../src/errors.ts';
import { readParts } from '../../src/parts.ts';
import { connectedComponents, newMask, newRaster, readPng } from '../../src/raster/index.ts';
import type { BuildContext } from './build-context.ts';
import type { runBuildGestureCases } from './build-gesture.ts';

export function runBuildLimbsCases({
  dir, gestBaseCfg, baseArmFull, runBuildCli, buildArgs, readJsonFile, say, refusals, entries,
  waveArmFull, runCli, noGestRun,
}: Pick<BuildContext,
  'dir' | 'runBuildCli' | 'buildArgs' | 'readJsonFile' | 'say' | 'refusals' | 'entries' | 'runCli'
> & ReturnType<typeof runBuildGestureCases>) {
    // BU174–BU177 — issue #539: an alternate set that gives `skeleton` is cut at the skeleton's own joint positions, not at
    // base-length joints posed to its angles. The fixture is BU172's base with a right leg added: chain `leg_r` (34, 28) ->
    // (34, 40), tip (34, 52), a `foot_r` bone at the ankle (34, 52) under `leg_r1`, and limb `leg_r` = `thigh_r` / `shin_r`
    // from `legwear` [31, 37) x [28, 52), `foot_r` from `author:shoe_r` [31, 41) x [52, 57). The set `run` repaints the
    // leg with the shin at half its length: `legwear` [31, 37) x [28, 46), the foot [31, 42) x [46, 50), and a skeleton
    // whose every point is the base's but the ankle, at (34, 46). The torso it is registered by is r_shoulder on `arm_r0`
    // (15, 26) and r_hip on `leg_r0` (34, 28), both the base's — the identity, offset [0, 0] and scale 1.
    const skDir = join(dir, 'skeleton-lengths-539');
    const skBaseCfg = JSON.parse(JSON.stringify(gestBaseCfg)) as Record<string, unknown>;
    const skAss = skBaseCfg.assemble as Record<string, unknown>;
    skAss.plan = [...(skAss.plan as Array<[string, string, string]>), ['leg', 'full', 'legwear'], ['shoe_r', 'full', 'author:shoe_r']];
    skBaseCfg.bones = [
      ...(skBaseCfg.bones as Array<Record<string, unknown>>),
      { chain: 'leg_r', parent: 'chest', points: [[34, 28], [34, 40]], tip: [34, 52] },
      { name: 'foot_r', parent: 'leg_r1', at: [34, 52] },
    ];
    skBaseCfg.limbs = {
      ...(skBaseCfg.limbs as Record<string, unknown>),
      leg_r: {
        segments: [
          { part: 'thigh_r', from: 'leg', bone: 'leg_r0' },
          { part: 'shin_r', from: 'leg', bone: 'leg_r1', joint: 'knee' },
          { part: 'foot_r', from: 'shoe_r', bone: 'foot_r', joint: 'ankle' },
        ],
      },
    };
    skBaseCfg.regions = { ...(skBaseCfg.regions as Record<string, string>), thigh_r: 'leg_r0', shin_r: 'leg_r1', foot_r: 'foot_r' };
    const skBaseFull: RunLayerSpec[] = [
      ...baseArmFull,
      { name: 'legwear', depth: 0.2, rects: [{ x0: 31, y0: 28, x1: 37, y1: 52, colour: C }] },
      { name: 'author:shoe_r', depth: 0.2, rects: [{ x0: 31, y0: 52, x1: 41, y1: 57, colour: C }] },
    ];
    const runFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.2, rects: [{ x0: 31, y0: 28, x1: 37, y1: 46, colour: C }] },
      { name: 'author:shoe_r', depth: 0.2, rects: [{ x0: 31, y0: 46, x1: 42, y1: 50, colour: C }] },
    ];
    // The base figure's body-18 points on the 64x64 rig (the skeleton file's canvas, so its scale to the rig is 1).
    const basePose: Record<string, [number, number]> = {
      nose: [20, 14], neck: [20, 24], r_shoulder: [15, 26], r_elbow: [15, 34], r_wrist: [15, 42], l_shoulder: [25, 26], l_elbow: [25, 34], l_wrist: [25, 42],
      r_hip: [34, 28], r_knee: [34, 40], r_ankle: [34, 52], l_hip: [40, 28], l_knee: [40, 40], l_ankle: [40, 52], r_eye: [18, 12], l_eye: [22, 12], r_ear: [16, 13], l_ear: [24, 13],
    };
    const poseFile = (over: Record<string, [number, number]>, map: (p: [number, number]) => [number, number] = (p) => p): string =>
      `${JSON.stringify({ width: 64, height: 64, points: Object.fromEntries(Object.entries({ ...basePose, ...over }).map(([k, p]) => [k, map(p)])) }, null, 2)}\n`;
    const runSet = { name: 'run', source: 'painting.png', full: 'full_run', head: 'head', parts: ['thigh_r', 'shin_r', 'foot_r'], skeleton: 'run_pose.json' };
    const writeSkFixture = (at: string, alternates: Array<Record<string, unknown>>, runs: Record<string, RunLayerSpec[]>, files: Record<string, string>): void => {
      const c = JSON.parse(JSON.stringify(skBaseCfg)) as Record<string, unknown>;
      (c.assemble as Record<string, unknown>).alternates = alternates;
      writeAssembleFixture(at, c, undefined, { full: skBaseFull, head: HEAD_LAYERS });
      for (const [name, layers] of Object.entries(runs)) writeRun(join(at, name), layers);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text);
    };

    // Bar 1: the shin at half its base length builds green, and check --all-sets reads the set's seam at setup pose.
    const shinDir = join(skDir, 'shin-half');
    writeSkFixture(shinDir, [runSet], { full_run: runFull }, { 'run_pose.json': poseFile({ r_ankle: [34, 46] }) });
    const shinOut = join(shinDir, 'out');
    const shinRun = runBuildCli([...buildArgs(shinDir, shinOut), '--all-sets']);
    const shinSets = readJsonFile(join(shinOut, 'rig', 'sets.json')) as { sets?: Record<string, { drawnLength?: Record<string, number>; registration?: unknown }> } | null;
    const shinEntry = shinSets?.sets?.run;
    const shinParts = existsSync(join(shinOut, 'parts.json')) ? readParts(join(shinOut, 'parts.json')) : null;
    const shinAlt = shinParts?.alternates?.find((a) => a.name === 'run');
    const shinSeamLine = shinRun.out.split('\n').find((l) => l.startsWith('[check]   seam (run): setup pose at ')) ?? '';
    const shinCheck = readJsonFile(join(shinOut, 'check', 'check.json')) as { sets?: Record<string, { PASS?: boolean; seam_px_over_40?: number; seam_mean?: number }> } | null;
    const shinFoot = shinAlt?.records.find((r) => r.name === 'foot_r');
    say(
      'BU174_SKELETON_SET_WITH_A_HALF_LENGTH_SHIN_CUTS_AT_ITS_OWN_JOINTS_AND_HOLDS_THE_SEAM',
      shinRun.status === 0 &&
        JSON.stringify(shinEntry?.drawnLength) === '{"leg_r0":1,"leg_r1":0.5}' &&
        JSON.stringify(shinEntry?.registration) === '{"offset":[0,0],"scale":1}' &&
        JSON.stringify(shinAlt?.drawnLength) === '{"leg_r0":1,"leg_r1":0.5}' &&
        JSON.stringify(shinAlt?.registration) === '{"offset":[0,0],"scale":1}' &&
        shinSeamLine.includes(' 0 px over 40, 0.00 rig px') &&
        shinCheck?.sets?.run?.PASS === true &&
        shinFoot !== undefined &&
        // The painted foot runs rows 46–49 and the box's bottom holds there; since #557 the ankle cap is filled from the
        // shin's layer above the cut, so the box starts 5 rows higher (41), where it started at 46 before.
        shinFoot.y === 41 &&
        shinFoot.y + shinFoot.h === 50,
      `build --all-sets exit ${shinRun.status}; sets.json run.drawnLength ${JSON.stringify(shinEntry?.drawnLength ?? null)}, registration ${JSON.stringify(shinEntry?.registration ?? null)}; parts.json run.drawnLength ${JSON.stringify(shinAlt?.drawnLength ?? null)}; run_foot_r box ${shinFoot === undefined ? 'absent' : `${shinFoot.w}x${shinFoot.h} @ ${shinFoot.x},${shinFoot.y}`}; ${shinSeamLine.trim() || 'no seam (run) line'}; check.json sets.run.PASS ${String(shinCheck?.sets?.run?.PASS ?? null)}`,
      'issue #539, bar 1: a set whose skeleton draws the shin at 0.5 of its base length is cut at the skeleton\'s knee and ankle, records drawnLength and registration in sets.json and parts.json, and its setup pose matches its own painting within the seam bar',
    );

    // Bar 3: the same fixture through the rule before #539 (angles from the skeleton, lengths from the base) puts the ankle
    // at (34, 52), 2 px below the painted foot's last row: ASSEMBLE_LIMB_JOINT_ON_ART on the foot, nothing written.
    const angOut = join(shinDir, 'out-angles');
    const angStage = (placement: 'skeleton' | 'angles', out: string): PartsError | null =>
      refusals(() =>
        assembleStage(
          { source: join(shinDir, 'painting.png'), full: join(shinDir, 'full'), head: join(shinDir, 'head'), config: join(shinDir, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, altPlacement: placement },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          () => undefined,
        ),
      );
    const angRefusal = angStage('angles', angOut);
    const skInProc = angStage('skeleton', join(shinDir, 'out-skeleton'));
    const angFoot = angRefusal?.problems.find((q) => q.code === 'ASSEMBLE_LIMB_JOINT_ON_ART');
    say(
      'BU175_THE_ANGLE_ONLY_PLACEMENT_REFUSES_THE_HALF_LENGTH_SHIN_AT_THE_ANKLE',
      angFoot !== undefined &&
        angFoot.object.startsWith('config.limbs.leg_r.segments[2] (joint "ankle", part "foot_r")') &&
        angFoot.object.endsWith('(alternate set "run")') &&
        angFoot.detail.includes('origin at [34, 52]') &&
        entries(angOut).length === 0 &&
        skInProc === null &&
        existsSync(join(shinDir, 'out-skeleton', 'parts', 'run_foot_r.png')),
      `altPlacement "angles": ${angRefusal === null ? 'assembles' : angRefusal.problems.map((q) => `${q.code} ${q.object}: ${q.detail.slice(0, 120)}`).join(' | ')}; out entries ${entries(angOut).length}; altPlacement "skeleton" in-process: ${skInProc === null ? 'assembles' : skInProc.problems.map((q) => q.code).join(', ')}`,
      'issue #539, bar 3: the mutant that drops the per-segment length (the placement before #539, a test-only parameter of assembleStage) refuses the same set again at the ankle by ASSEMBLE_LIMB_JOINT_ON_ART and writes nothing',
    );

    // Bar 4: the set's skeleton shifted +20 px in x and scaled 1.2 about the canvas origin (p -> 1.2 (p + [20, 0])) is
    // refused by name before any joint, with what the painting would need: scale 1 / 1.2 = 0.833333 and, onto the base
    // torso's midpoint (24.5, 27), offset [24.5, 27] - (1 / 1.2) * 1.2 * [44.5, 27] = [-20, 0].
    const regDir = join(skDir, 'unregistered');
    writeSkFixture(regDir, [runSet], { full_run: runFull }, { 'run_pose.json': poseFile({ r_ankle: [34, 46] }, (p) => [1.2 * (p[0] + 20), 1.2 * p[1]]) });
    const regRun = runBuildCli(buildArgs(regDir, join(regDir, 'out')));
    const regLine = regRun.out.split('\n').find((l) => l.includes('FAIL  ASSEMBLE_ALT_SKELETON_REGISTERED:')) ?? '';
    say(
      'BU176_A_SKELETON_SET_FRAMED_OFF_THE_BASE_TORSO_IS_REFUSED_WITH_THE_OFFSET_AND_SCALE_IT_NEEDS',
      regRun.status === 1 &&
        regLine.includes('(alternate set "run")') &&
        regLine.includes('offset [-20, 0] rig px and scale 0.833333') &&
        !regRun.out.includes('ASSEMBLE_LIMB_JOINT_ON_ART') &&
        entries(join(regDir, 'out')).length === 0 &&
        shinRun.status === 0,
      `shifted and scaled skeleton exit ${regRun.status}, out entries ${entries(join(regDir, 'out')).length}: ${regLine.replace(/^.*FAIL {2}/, '').replace(regDir, '<dir>').slice(0, 260)}; the registered set (bar 1) exit ${shinRun.status}`,
      'issue #539, bar 4: a painting framed off the base figure is refused by ASSEMBLE_ALT_SKELETON_REGISTERED, naming the offset and scale it would need, before its first joint, writing nothing; the same set registered on the base torso builds green',
    );

    // Bar 2: BU172's wave as a skeleton set whose segment lengths equal the base's — r_elbow at (15 + 8 cos 30°, 30) and
    // r_wrist 8 px on, the hand link (not in the skeleton table) at drawn 30 — cuts the same bytes as the drawn-only set.
    // Measured as equality with the drawn path: the same art and the same joints write the same wave_* PNGs, rig.json
    // and sets.json (less the two keys only a skeleton set writes). A second skeleton set gives drawn for arm_r2 alone:
    // its PNGs are the same, its sets.json drawn reads arm_r0 at -30.000001, the skeleton's 6-place points read back.
    const ex = 15 + 8 * Math.cos(Math.PI / 6);
    const wavePose = poseFile({ r_elbow: [ex, 30], r_wrist: [ex + 8, 30] });
    const waveSetBase = { name: 'wave', source: 'painting.png', full: 'full_wave', head: 'head', parts: ['upperarm_r', 'forearm_r', 'hand_r'] };
    const eqBuild = (label: string, extra: Record<string, unknown>): { run: { status: number; out: string }; out: string } => {
      const at = join(skDir, label);
      writeSkFixture(at, [{ ...waveSetBase, ...extra }], { full_wave: waveArmFull }, { 'wave_pose.json': wavePose });
      const out = join(at, 'out');
      return { run: runBuildCli(buildArgs(at, out)), out };
    };
    const eqDrawn = eqBuild('wave-drawn', { drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 } });
    const eqSkel = eqBuild('wave-skeleton', { skeleton: 'wave_pose.json', drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 } });
    const eqSkelHand = eqBuild('wave-skeleton-hand', { skeleton: 'wave_pose.json', drawn: { arm_r2: 30 } });
    const digest = (path: string): string => (existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12) : 'absent');
    const wavePngs = ['wave_upperarm_r.png', 'wave_forearm_r.png', 'wave_hand_r.png'];
    const pngDigests = (out: string): string[] => wavePngs.map((f) => digest(join(out, 'parts', f)));
    const setsLess = (out: string): string => {
      const doc = readJsonFile(join(out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null;
      for (const e of Object.values(doc?.sets ?? {})) {
        delete e.drawnLength;
        delete e.registration;
      }
      return JSON.stringify(doc);
    };
    const eqSkelEntry = (readJsonFile(join(eqSkel.out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null)?.sets?.wave;
    const eqHandEntry = (readJsonFile(join(eqSkelHand.out, 'rig', 'sets.json')) as { sets?: Record<string, Record<string, unknown>> } | null)?.sets?.wave;
    const dDrawn = pngDigests(eqDrawn.out);
    const dSkel = pngDigests(eqSkel.out);
    const dHand = pngDigests(eqSkelHand.out);
    say(
      'BU177_A_SKELETON_SET_AT_THE_BASE_LENGTHS_CUTS_THE_SAME_BYTES_AS_THE_DRAWN_SET',
      eqDrawn.run.status === 0 &&
        eqSkel.run.status === 0 &&
        eqSkelHand.run.status === 0 &&
        dDrawn.every((d) => d !== 'absent') &&
        JSON.stringify(dSkel) === JSON.stringify(dDrawn) &&
        JSON.stringify(dHand) === JSON.stringify(dDrawn) &&
        digest(join(eqSkel.out, 'rig', 'rig.json')) === digest(join(eqDrawn.out, 'rig', 'rig.json')) &&
        setsLess(eqSkel.out) === setsLess(eqDrawn.out) &&
        JSON.stringify(eqSkelEntry?.drawnLength) === '{"arm_r0":1,"arm_r1":1}' &&
        JSON.stringify(eqHandEntry?.drawnLength) === '{"arm_r0":1,"arm_r1":1}' &&
        (eqHandEntry?.drawn as Record<string, number> | undefined)?.arm_r0 === -30.000001,
      `exits drawn ${eqDrawn.run.status} / skeleton ${eqSkel.run.status} / skeleton+hand ${eqSkelHand.run.status}; wave PNG sha256[:12] drawn ${dDrawn.join(' ')} | skeleton ${dSkel.join(' ')} | skeleton+hand ${dHand.join(' ')}; rig.json drawn ${digest(join(eqDrawn.out, 'rig', 'rig.json'))} skeleton ${digest(join(eqSkel.out, 'rig', 'rig.json'))}; sets.json less drawnLength/registration equal ${setsLess(eqSkel.out) === setsLess(eqDrawn.out)}; drawnLength ${JSON.stringify(eqSkelEntry?.drawnLength ?? null)}; skeleton+hand drawn ${JSON.stringify(eqHandEntry?.drawn ?? null)}`,
      'issue #539, bar 2: a skeleton set whose segment lengths are the base\'s writes the bytes the drawn-only set at the same angles writes — part PNGs, rig.json, and sets.json but for drawnLength (each 1) and registration',
    );
    // Issue #543: BU172's arm-only base has no hip anchor; the declared neck-to-arm origin supplies registration.
    const anchoredBuild = (label: string, anchor: boolean, neck: [number, number]): { run: { status: number; out: string }; out: string } => {
      const at = join(skDir, label);
      const cfg = structuredClone(gestBaseCfg);
      (cfg.assemble as Record<string, unknown>).alternates = [{ ...waveSetBase, skeleton: 'wave_pose.json', drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 }, ...(anchor ? { anchor: { neck: 'arm_r0' } } : {}) }];
      writeAssembleFixture(at, cfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
      writeRun(join(at, 'full_wave'), waveArmFull);
      writeFileSync(join(at, 'wave_pose.json'), poseFile({ neck, r_elbow: [ex, 30], r_wrist: [ex + 8, 30] }));
      const out = join(at, 'out');
      return { run: runCli(buildArgs(at, out)), out };
    };
    const anchored = anchoredBuild('anchor-one', true, [15.5, 26]);
    const unanchored = anchoredBuild('anchor-missing', false, [15.5, 26]);
    const offAnchor = anchoredBuild('anchor-off', true, [17, 26]);
    const anchorRegistration = (readJsonFile(join(anchored.out, 'rig', 'sets.json')) as { sets?: { wave?: { registration?: unknown } } } | null)?.sets?.wave?.registration;
    say('BU698_AN_ARM_ONLY_SKELETON_SET_USES_ITS_DECLARED_ANCHOR_AND_REFUSES_MISSING_OR_OFF_ANCHORS',
      noGestRun.status === 0 && eqSkel.run.status === 0 && anchored.run.status === 0 && JSON.stringify(anchorRegistration) === '{"offset":[-0.5,0],"scale":1}' &&
        unanchored.run.status === 1 && unanchored.run.out.includes('ASSEMBLE_ALT_SKELETON_REGISTERED') && unanchored.run.out.includes("torso's bottom") && entries(unanchored.out).length === 0 &&
        offAnchor.run.status === 1 && offAnchor.run.out.includes('ASSEMBLE_ALT_SKELETON_REGISTERED') && offAnchor.run.out.includes('offset [-2, 0] rig px and scale 1') && entries(offAnchor.out).length === 0,
      `canonical arm-only base ${noGestRun.status}, torso skeleton ${eqSkel.run.status}; anchored ${anchored.run.status}, sets.json registration ${JSON.stringify(anchorRegistration)}; missing ${unanchored.run.status}; displaced ${offAnchor.run.status}: ${offAnchor.run.out.split('\n').find((l) => l.includes('ASSEMBLE_ALT_SKELETON_REGISTERED'))?.trim() ?? 'no registration refusal'}`,
      'issue #543: one declared anchor reads offset and holds scale at 1, an arm-only skeleton set builds through the existing gate; no anchor and an offset over the existing bar refuse before any output; BU174 and BU177 retain the torso controls');

    // BU190–BU192 — issue #587: a subset set's limb part takes no pixel a base part it does not replace covers at
    // setup. The fixture, at scale 1 (a run pixel is a rig pixel): shorts `bottomwear` [20, 44) x [8, 20) (24 x 12 =
    // 288 px), a region on `hip`, drawn after the legs; the base's `legwear` holds the two legs from row 20 down,
    // [22, 30) and [34, 42) x [20, 50), so the base thighs hold none of the shorts' area. Each set's `legwear` holds its
    // one leg from row 10 (See-through's synthesised thigh top), straight, or with the shin folded out sideways
    // (`drawn` leg_l1 0, leg_r1 180), and carries the leg's two parts but not `bottomwear`. Each set thigh's top,
    // [x0, x0 + 8) x [10, 20), lies inside the shorts: 8 x 10 = 80 px, under the rule before #587 and excluded by it.
    const shortsDir = join(dir, 'shorts-sets');
    const NAVY_SHORTS: [number, number, number] = [NAVY[0], NAVY[1], NAVY[2]];
    const shortsLayer: RunLayerSpec = { name: 'bottomwear', depth: 0.4, rects: [{ x0: 20, y0: 8, x1: 44, y1: 20, colour: NAVY_SHORTS }] };
    const shortsSets: Array<{ name: string; parts: string[]; rects: Array<[number, number, number, number]>; drawn?: Record<string, number> }> = [
      { name: 'straight_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 50]] },
      { name: 'fold_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 34], [42, 26, 58, 34]], drawn: { leg_l1: 0 } },
      { name: 'straight_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 50]] },
      { name: 'fold_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 34], [6, 26, 22, 34]], drawn: { leg_r1: 180 } },
    ];
    const SHORTS_THIGH_PX = 8 * 10;
    const shortsPainting = newRaster(SOURCE_SIDE, SOURCE_SIDE);
    for (let y = 0; y < SOURCE_SIDE; y++) {
      for (let x = 0; x < SOURCE_SIDE; x++) {
        // The shorts at source px (2 source px per rig px), the rest the layers' colour.
        const c = x >= 40 && x < 88 && y >= 16 && y < 40 ? NAVY_SHORTS : C;
        shortsPainting.data.set([c[0], c[1], c[2], 255], (y * SOURCE_SIDE + x) * 4);
      }
    }
    const shortsConfig = (carry: boolean, withSets = true): Record<string, unknown> => {
      const c = assembleConfig({ plan: [['legs', 'full', 'legwear'], ['bottomwear', 'full', 'bottomwear']], extend: [] });
      c.bones = [
        { name: 'hip', parent: 'root', at: [32, 20] },
        { chain: 'leg_r', parent: 'hip', points: [[26, 10], [26, 30]], tip: [26, 50] },
        { chain: 'leg_l', parent: 'hip', points: [[38, 10], [38, 30]], tip: [38, 50] },
      ];
      c.limbs = {
        leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'legs', bone: 'leg_r1', joint: 'knee' }] },
        leg_l: { segments: [{ part: 'thigh_l', from: 'legs', bone: 'leg_l0' }, { part: 'shin_l', from: 'legs', bone: 'leg_l1', joint: 'knee' }] },
      };
      c.regions = { bottomwear: 'hip', thigh_r: 'leg_r0', shin_r: 'leg_r1', thigh_l: 'leg_l0', shin_l: 'leg_l1' };
      c.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 2, period: 1, phase: 0 }] };
      // Issue #995: the shorts ride `hip`, which turns with the legs under it, whole: a fitted garment, declared so
      // (`writeFittedShorts` writes the file beside the config), not cloth TIP_OVER_ROOT would read 0 / 0 against `hip`.
      c.requirements = SHORTS_FITTED;
      if (withSets) {
        (c.assemble as Record<string, unknown>).alternates = shortsSets.map((q) => ({
          name: q.name,
          source: 'painting.png',
          full: `full_${q.name}`,
          head: 'head',
          parts: carry ? [...q.parts, 'bottomwear'] : q.parts,
          ...(q.drawn === undefined ? {} : { drawn: q.drawn }),
        }));
      }
      return c;
    };
    const SHORTS_FITTED = 'fitted.json';
    const writeFittedShorts = (d: string): void => writeFileSync(join(d, SHORTS_FITTED), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['bottomwear'] }, null, 2)}\n`);
    const shortsFixture = (name: string, cfg: Record<string, unknown>, carry = false): string => {
      const d = join(shortsDir, name);
      writeAssembleFixture(d, cfg, shortsPainting, { full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer], head: HEAD_LAYERS });
      writeFittedShorts(d);
      // #637: this exclusion control has only the base's cover; a carried cover stays in the set.
      for (const q of shortsSets) writeRun(join(d, `full_${q.name}`), [{ name: 'legwear', depth: 0.6, rects: q.rects.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: C })) }, ...(carry ? [shortsLayer] : [])]);
      return d;
    };
    /** Per part PNG under `out`'s parts.json (base parts and every set's), its pixels above alpha 8 inside the base shorts' pixels above alpha 8. */
    const inShorts = (out: string): Map<string, number> => {
      const got = new Map<string, number>();
      if (!existsSync(join(out, 'parts.json'))) return got;
      const pf = readParts(join(out, 'parts.json'));
      const [rw] = pf.rig_size;
      const sw = pf.parts.find((p) => p.name === 'bottomwear');
      if (sw === undefined) return got;
      const swImg = readPng(join(out, 'parts', 'bottomwear.png'));
      const area = new Set<number>();
      for (let y = 0; y < swImg.height; y++) for (let x = 0; x < swImg.width; x++) if (swImg.data[(y * swImg.width + x) * 4 + 3] > 8) area.add((y + sw.y) * rw + x + sw.x);
      const held = (file: string, rec: { x: number; y: number }): number => {
        const img = readPng(file);
        let n = 0;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 8 && area.has((y + rec.y) * rw + x + rec.x)) n++;
        return n;
      };
      for (const p of pf.parts) if (p.name !== 'bottomwear') got.set(p.name, held(join(out, 'parts', `${p.name}.png`), p));
      for (const a of pf.alternates ?? []) for (const p of a.records) got.set(`${a.name}_${p.name}`, held(join(out, 'parts', `${a.name}_${p.name}.png`), p));
      return got;
    };
    const setThighs = shortsSets.map((q) => `${q.name}_${q.parts[0]}`);
    const shortsLint = (out: string): string[] => out.split('\n').filter((l) => /^\[assemble\] {3}LINT set "/.test(l)).map((l) => l.replace(/^\[assemble\] /, '').trim());
    const expectedLint = shortsSets.map((q) => `LINT set "${q.name}" ${q.parts[0]}: ${SHORTS_THIGH_PX} px under bottomwear excluded`);

    const shortsGreenDir = shortsFixture('green', shortsConfig(false));
    const shortsGreenOut = join(shortsGreenDir, 'out');
    const shortsGreen = runBuildCli([...buildArgs(shortsGreenDir, shortsGreenOut), '--all-sets']);
    const shortsBaseDir = shortsFixture('no-sets', shortsConfig(false, false));
    const shortsBaseOut = join(shortsBaseDir, 'out');
    const shortsBase = runBuildCli(buildArgs(shortsBaseDir, shortsBaseOut));
    const greenHeld = inShorts(shortsGreenOut);
    const greenCheck = existsSync(join(shortsGreenOut, 'check', 'check.json'))
      ? (readJsonFile(join(shortsGreenOut, 'check', 'check.json')) as { PASS?: boolean; sets?: Record<string, { PASS?: boolean }> })
      : null;
    const baseNames = ['thigh_r', 'shin_r', 'thigh_l', 'shin_l', 'bottomwear'];
    const basePngSame = baseNames.every(
      (n) => existsSync(join(shortsGreenOut, 'parts', `${n}.png`)) && existsSync(join(shortsBaseOut, 'parts', `${n}.png`)) && digest(join(shortsGreenOut, 'parts', `${n}.png`)) === digest(join(shortsBaseOut, 'parts', `${n}.png`)),
    );
    const baseRecordsSame =
      existsSync(join(shortsGreenOut, 'parts.json')) &&
      existsSync(join(shortsBaseOut, 'parts.json')) &&
      JSON.stringify(readParts(join(shortsGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(shortsBaseOut, 'parts.json')).parts);
    say(
      'BU190_A_SUBSET_LEG_SET_TAKES_NONE_OF_THE_SHORTS_THE_BASE_DRAWS_OVER_IT_AND_THE_LINT_COUNTS_WHAT_IT_EXCLUDED',
      shortsGreen.status === 0 &&
        shortsBase.status === 0 &&
        setThighs.every((t) => greenHeld.get(t) === 0) &&
        ['thigh_r', 'thigh_l'].every((t) => greenHeld.get(t) === 0) &&
        JSON.stringify(shortsLint(shortsGreen.out)) === JSON.stringify(expectedLint) &&
        greenCheck?.PASS === true &&
        shortsSets.every((q) => greenCheck.sets?.[q.name]?.PASS === true) &&
        basePngSame &&
        baseRecordsSame,
      `exit ${shortsGreen.status} (no-sets ${shortsBase.status}); px in the shorts' area: ${[...greenHeld].map(([k, v]) => `${k} ${v}`).join(', ')}; LINT: ${shortsLint(shortsGreen.out).join(' | ') || 'none'}; check --all-sets PASS ${greenCheck?.PASS} (${shortsSets.map((q) => `${q.name} ${greenCheck?.sets?.[q.name]?.PASS}`).join(', ')}); base PNGs equal to the no-sets build: ${basePngSame}; base records equal: ${baseRecordsSame}`,
      'issue #587, bar 1: the shorts are the base\'s bottomwear, drawn over the set\'s thigh slot, so a set thigh that also holds them draws them twice and moves them with the thigh; every set thigh holds 0 of the shorts\' area where the rule before #587 put 8 x 10 = 80 px, the LINT names the 80 excluded per set, check --all-sets is green, and the base\'s parts are the bytes a build with no set writes',
    );

    // Bar 1's mutant: the rule before #587 (a test-only parameter of assembleStage) puts the 80 px back in every set thigh and prints no LINT.
    const shortsStage = (d: string, out: string, rule: 'base' | 'none'): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setExclusion: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const mutOut = join(shortsGreenDir, 'out-none');
    const mut = shortsStage(shortsGreenDir, mutOut, 'none');
    const mutHeld = inShorts(mutOut);
    say(
      'BU191_THE_MUTANT_THAT_SKIPS_THE_EXCLUSION_PUTS_THE_80_PX_OF_SHORTS_BACK_IN_EVERY_SET_THIGH',
      mut.failed === null && setThighs.every((t) => mutHeld.get(t) === SHORTS_THIGH_PX) && !mut.lines.some((l) => l.includes('LINT set "')),
      `setExclusion "none": ${mut.failed === null ? 'assembles' : mut.failed.problems.map((q) => q.code).join(', ')}; px in the shorts' area: ${setThighs.map((t) => `${t} ${mutHeld.get(t)}`).join(', ')} (${SHORTS_THIGH_PX} each by hand); LINT set lines ${mut.lines.filter((l) => l.includes('LINT set "')).length}`,
      'issue #587, bar 1: the count goes red when the exclusion is skipped — each set thigh holds its 8 x 10 thigh top inside the shorts again, BU190\'s 0 becomes 80',
    );

    // Bar 2: a set that carries bottomwear itself replaces the shorts, so nothing is excluded: its bytes are the rule before #587's.
    const carryDir = shortsFixture('carry', shortsConfig(true), true);
    const carryBase = shortsStage(carryDir, join(carryDir, 'out-base'), 'base');
    const carryNone = shortsStage(carryDir, join(carryDir, 'out-none'), 'none');
    const carryFiles = ['parts.json', 'painting_in_rig.png', ...baseNames.map((n) => join('parts', `${n}.png`)), ...shortsSets.flatMap((q) => [...q.parts, 'bottomwear'].map((n) => join('parts', `${q.name}_${n}.png`)))];
    const carryDiffer = carryFiles.filter((f) => !existsSync(join(carryDir, 'out-base', f)) || !existsSync(join(carryDir, 'out-none', f)) || digest(join(carryDir, 'out-base', f)) !== digest(join(carryDir, 'out-none', f)));
    const carryHeld = inShorts(join(carryDir, 'out-base'));
    say(
      'BU192_A_SET_THAT_CARRIES_THE_SHORTS_ITSELF_EXCLUDES_NOTHING_AND_WRITES_THE_BYTES_IT_WROTE_BEFORE',
      carryBase.failed === null && carryNone.failed === null && carryDiffer.length === 0 && setThighs.every((t) => carryHeld.get(t) === SHORTS_THIGH_PX) && !carryBase.lines.some((l) => l.includes('LINT set "')),
      `exclusion "base" ${carryBase.failed === null ? 'assembles' : carryBase.failed.problems.map((q) => q.code).join(', ')}, "none" ${carryNone.failed === null ? 'assembles' : carryNone.failed.problems.map((q) => q.code).join(', ')}; ${carryFiles.length} file(s) compared, differing: ${carryDiffer.join(', ') || 'none'}; set thighs in the shorts' area: ${setThighs.map((t) => `${t} ${carryHeld.get(t)}`).join(', ')}; LINT set lines ${carryBase.lines.filter((l) => l.includes('LINT set "')).length}`,
      'issue #587, bar 2: the rule is positional — under a base part the set does not carry — so a set that replaces bottomwear keeps its thigh top under its own shorts, byte for byte as before',
    );

    // BU200–BU203 — issue #588: a subset leg set cut from a layer that holds both legs keeps only the island its
    // limb's joints fall on. The fixture is #587's (scale 1, the shorts, the base's two legs from row 20, the same
    // bones and limbs), but every set's `legwear` holds BOTH legs, each from row 10: the set's own leg straight or
    // folded as in #587, and the other leg straight, [22, 30) or [34, 42) x [10, 50). The two legs are 4 px apart, so
    // the layer holds 2 islands (8-connected, alpha above 8). A set names one limb (leg_r or leg_l), so the rule
    // before #588 put every pixel of the layer on that limb: each set part held a piece of both legs.
    const islandDir = join(dir, 'island-sets');
    const islandSets: Array<{ name: string; parts: string[]; rects: Array<[number, number, number, number]>; drawn?: Record<string, number> }> = [
      { name: 'straight_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 50], [22, 10, 30, 50]] },
      { name: 'fold_l', parts: ['thigh_l', 'shin_l'], rects: [[34, 10, 42, 34], [42, 26, 58, 34], [22, 10, 30, 50]], drawn: { leg_l1: 0 } },
      { name: 'straight_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 50], [34, 10, 42, 50]] },
      { name: 'fold_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 34], [6, 26, 22, 34], [34, 10, 42, 50]], drawn: { leg_r1: 180 } },
    ];
    const islandConfig = (sets: typeof islandSets): Record<string, unknown> => {
      const c = shortsConfig(false, false);
      (c.assemble as Record<string, unknown>).alternates = sets.map((q) => ({
        name: q.name,
        source: 'painting.png',
        full: `full_${q.name}`,
        head: 'head',
        parts: q.parts,
        ...(q.drawn === undefined ? {} : { drawn: q.drawn }),
      }));
      return c;
    };
    const islandFixture = (name: string, sets: typeof islandSets): string => {
      const d = join(islandDir, name);
      writeAssembleFixture(d, islandConfig(sets), shortsPainting, { full: [{ name: 'legwear', depth: 0.6, rects: [{ x0: 22, y0: 20, x1: 30, y1: 50, colour: C }, { x0: 34, y0: 20, x1: 42, y1: 50, colour: C }] }, shortsLayer], head: HEAD_LAYERS });
      writeFittedShorts(d);
      // #637's actual set-cover case is UC00; this island control retains #587's base-only footprint.
      for (const q of sets) writeRun(join(d, `full_${q.name}`), [{ name: 'legwear', depth: 0.6, rects: q.rects.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1, colour: C })) }]);
      return d;
    };
    /** Each set part PNG under `out`: its islands' areas (8-connected, alpha above 8), largest first. */
    const setIslands = (out: string, sets: typeof islandSets): Map<string, number[]> => {
      const got = new Map<string, number[]>();
      for (const q of sets) {
        for (const p of q.parts) {
          const f = join(out, 'parts', `${q.name}_${p}.png`);
          if (!existsSync(f)) continue;
          const img = readPng(f);
          const m = newMask(img.width, img.height);
          for (let i = 0; i < img.width * img.height; i++) m.data[i] = img.data[i * 4 + 3] > 8 ? 1 : 0;
          const cc = connectedComponents(m, 8);
          got.set(`${q.name}_${p}`, cc.stats.slice(1).map((s) => s.area).sort((a, b) => b - a));
        }
      }
      return got;
    };
    const islandFigures = (got: Map<string, number[]>): string => [...got].map(([k, v]) => `${k} [${v.join(', ')}]`).join(', ');
    const secondShare = (v: readonly number[]): number => (v.length < 2 ? 0 : v[1] / v[0]);

    const islandGreenDir = islandFixture('green', islandSets);
    const islandGreenOut = join(islandGreenDir, 'out');
    const islandGreen = runBuildCli([...buildArgs(islandGreenDir, islandGreenOut), '--all-sets']);
    const islandHeld = setIslands(islandGreenOut, islandSets);
    const islandGreenCheck = existsSync(join(islandGreenOut, 'check', 'check.json'))
      ? (readJsonFile(join(islandGreenOut, 'check', 'check.json')) as { PASS?: boolean; sets?: Record<string, { PASS?: boolean }> })
      : null;
    // By hand, the straight sets: the knee's joint line is the row y = 30, so a thigh takes rows 10..29 of both legs
    // (8 x 20 = 160 px each) and a shin rows 30..49 (160 each) and the knee's cap, the half-disc of radius 4 (half the
    // leg's 8 px) about the knee on the thigh's side: rows 29, 28, 27, 26 hold 8, 8, 6, 4 pixel centres within 4 of it,
    // 26 px. Each part keeps its own leg's and drops the other's. The folded sets: the other leg, 8 x 40 = 320 px, is
    // dropped between thigh and shin, and the two drops add up to it. Then #587's line: 8 x 10 = 80 px under the shorts.
    const KNEE_CAP_PX = 8 + 8 + 6 + 4;
    const islandLine = (set: string, part: string, joints: string, kept: number, dropped: number): string =>
      `LINT set "${set}" ${part}: legs holds 2 islands (8-connected, alpha above 8), kept the one under ${joints} (${kept} px), dropped 1 (${dropped} px)`;
    const islandLint = shortsLint(islandGreen.out);
    const straightLint = [
      islandLine('straight_l', 'thigh_l', 'leg_l0 [38, 10] and leg_l1 [38, 30]', 160, 160),
      islandLine('straight_l', 'shin_l', 'leg_l1 [38, 30]', 160 + KNEE_CAP_PX, 160),
      `LINT set "straight_l" thigh_l: ${SHORTS_THIGH_PX} px under bottomwear excluded`,
      islandLine('straight_r', 'thigh_r', 'leg_r0 [26, 10] and leg_r1 [26, 30]', 160, 160),
      islandLine('straight_r', 'shin_r', 'leg_r1 [26, 30]', 160 + KNEE_CAP_PX, 160),
      `LINT set "straight_r" thigh_r: ${SHORTS_THIGH_PX} px under bottomwear excluded`,
    ];
    const lintOf = (set: string): string[] => islandLint.filter((l) => l.startsWith(`LINT set "${set}" `));
    const droppedOf = (l: string): number => Number(/dropped 1 \((\d+) px\)$/.exec(l)?.[1] ?? NaN);
    const foldOk = (set: string, side: 'l' | 'r', knee: string, hip: string): boolean => {
      const ls = lintOf(set);
      return (
        ls.length === 3 &&
        ls[0].startsWith(`LINT set "${set}" thigh_${side}: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_${side}0 ${hip} and leg_${side}1 ${knee} (`) &&
        ls[1].startsWith(`LINT set "${set}" shin_${side}: legs holds 2 islands (8-connected, alpha above 8), kept the one under leg_${side}1 ${knee} (`) &&
        droppedOf(ls[0]) + droppedOf(ls[1]) === 8 * 40 &&
        ls[2] === `LINT set "${set}" thigh_${side}: ${SHORTS_THIGH_PX} px under bottomwear excluded`
      );
    };
    const islandBaseSame =
      baseNames.every((n) => existsSync(join(islandGreenOut, 'parts', `${n}.png`)) && digest(join(islandGreenOut, 'parts', `${n}.png`)) === digest(join(shortsBaseOut, 'parts', `${n}.png`))) &&
      existsSync(join(islandGreenOut, 'parts.json')) &&
      JSON.stringify(readParts(join(islandGreenOut, 'parts.json')).parts) === JSON.stringify(readParts(join(shortsBaseOut, 'parts.json')).parts);
    say(
      'BU200_A_LEG_SET_CUT_FROM_A_TWO_LEG_LAYER_KEEPS_THE_ISLAND_UNDER_ITS_JOINTS_ONE_PER_PART_AND_THE_LINT_SAYS_SO_PER_PART',
      islandGreen.status === 0 &&
        islandHeld.size === 8 &&
        [...islandHeld.values()].every((v) => v.length === 1) &&
        JSON.stringify([...lintOf('straight_l'), ...lintOf('straight_r')]) === JSON.stringify(straightLint) &&
        foldOk('fold_l', 'l', '[38, 30]', '[38, 10]') &&
        foldOk('fold_r', 'r', '[26, 30]', '[26, 10]') &&
        islandGreenCheck?.PASS === true &&
        islandSets.every((q) => islandGreenCheck.sets?.[q.name]?.PASS === true) &&
        islandBaseSame,
      `exit ${islandGreen.status}; islands per set part (8-connected, alpha above 8, px): ${islandFigures(islandHeld)}; LINT: ${islandLint.join(' | ') || 'none'}; check --all-sets PASS ${islandGreenCheck?.PASS} (${islandSets.map((q) => `${q.name} ${islandGreenCheck?.sets?.[q.name]?.PASS}`).join(', ')}); base parts and records equal to the no-sets build: ${islandBaseSame}; FAIL lines: ${islandGreen.out.split('\n').filter((l) => l.includes('FAIL ')).map((l) => l.trim()).join(' | ') || 'none'}`,
      'issue #588, bar 1 and 3: with no pre-split of the layer, every leg set part holds one island (its second is 0 % of its largest, the bar is 1 %), the LINT names per part the islands, the joints, and the kept and dropped pixels (by hand on the straight sets), check --all-sets is green, and the base\'s parts are the bytes a build with no set writes',
    );

    // Bar 3's mutant: every island kept (the rule before #588, a test-only parameter of assembleStage).
    const islandStage = (d: string, out: string, rule: 'joints' | 'all'): { lines: string[]; failed: PartsError | null } => {
      const lines: string[] = [];
      const failed = refusals(() =>
        assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE, setIslands: rule },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        ),
      );
      return { lines, failed };
    };
    const islandMut = islandStage(islandGreenDir, join(islandGreenDir, 'out-all'), 'all');
    const islandMutHeld = setIslands(join(islandGreenDir, 'out-all'), islandSets);
    // By hand, under the mutant: a straight_l thigh holds both thighs' rows 20..29 once the shorts are excluded (8 x 10
    // each), and its shin both shins (160 + the knee's 26, and 160): two islands, the second far past 1 % of the first.
    // (The _r sets come out of the mutant with one island each only because the base's thigh_l and shin_l, drawn after
    // the set's slot, cover the other leg from row 20 and #587 excludes it; the _l sets have no base part drawn after them.)
    say(
      'BU201_THE_MUTANT_THAT_KEEPS_EVERY_ISLAND_PUTS_THE_OTHER_LEG_BACK_IN_THE_LEFT_SETS_AND_GOES_RED_ON_THE_COUNT',
      islandMut.failed === null &&
        JSON.stringify(islandMutHeld.get('straight_l_thigh_l')) === JSON.stringify([80, 80]) &&
        JSON.stringify(islandMutHeld.get('straight_l_shin_l')) === JSON.stringify([160 + KNEE_CAP_PX, 160]) &&
        ['fold_l_thigh_l', 'fold_l_shin_l'].every((k) => secondShare(islandMutHeld.get(k) ?? []) > 0.01) &&
        !islandMut.lines.some((l) => l.includes(' islands (8-connected')),
      `setIslands "all": ${islandMut.failed === null ? 'assembles' : islandMut.failed.problems.map((q) => q.code).join(', ')}; islands per set part: ${islandFigures(islandMutHeld)}; island LINT lines ${islandMut.lines.filter((l) => l.includes(' islands (8-connected')).length}`,
      'issue #588, bar 3: the count goes red when every island is kept — each left set part holds a piece of both legs again, its second island 100 % (thigh) and 86 % (shin) of its first where BU200 holds one',
    );

    // Bar 2: a joint on no island, and a segment whose joints fall on two, are refused by name; nothing is written.
    // `off_r`: the right leg starts at row 12, so the hip [26, 10] touches the pixels (25..26, 9..10), all transparent.
    // `gap_r`: the right leg broken at rows 28..29, so the hip is on the thigh's island and the knee [26, 30] on the shin's.
    const ambSets: typeof islandSets = [
      { name: 'off_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 12, 30, 50], [34, 10, 42, 50]] },
      { name: 'gap_r', parts: ['thigh_r', 'shin_r'], rects: [[22, 10, 30, 28], [22, 30, 30, 50], [34, 10, 42, 50]] },
    ];
    const ambDir = islandFixture('ambiguous', ambSets);
    const ambOut = join(ambDir, 'out');
    const amb = runBuildCli([...buildArgs(ambDir, ambOut), '--all-sets']);
    const ambLines = amb.out.split('\n').filter((l) => l.includes('ASSEMBLE_ALT_LIMB_ISLAND'));
    const LEFT_ISLAND = '320 px at 34,10 8x40';
    const offWant = `config.limbs.leg_r.segments[0] (part "thigh_r") (alternate set "off_r") — takes "legs", which holds 2 islands (8-connected, alpha above 8): island 1 (${LEFT_ISLAND}), island 2 (${8 * 38} px at 22,12 8x38); the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and its joint "leg_r0"'s origin at [26, 10] is on none of them`;
    const gapWant = `config.limbs.leg_r.segments[0] (part "thigh_r") (alternate set "gap_r") — takes "legs", which holds 3 islands (8-connected, alpha above 8): island 1 (${LEFT_ISLAND}), island 2 (${8 * 20} px at 22,30 8x20), island 3 (${8 * 18} px at 22,10 8x18); the set names one of the limbs that take "legs", so the segment keeps the island its joints fall on, and they fall on 2: "leg_r0"'s origin at [26, 10] on island 3 (${8 * 18} px at 22,10 8x18), "leg_r1"'s origin at [26, 30] on island 2 (${8 * 20} px at 22,30 8x20)`;
    const ambWritten = existsSync(ambOut) ? readdirSync(ambOut) : [];
    const ambMut = islandStage(ambDir, join(ambDir, 'out-all'), 'all');
    say(
      'BU202_A_JOINT_ON_NO_ISLAND_AND_A_SEGMENT_ON_TWO_ARE_REFUSED_WITH_THE_JOINT_AND_ISLAND_FIGURES_AND_NOTHING_IS_WRITTEN',
      amb.status === 1 &&
        ambLines.length === 2 &&
        ambLines.some((l) => l.includes(offWant)) &&
        ambLines.some((l) => l.includes(gapWant)) &&
        ambWritten.length === 0 &&
        ambMut.failed === null,
      `exit ${amb.status}; ${ambLines.length} ASSEMBLE_ALT_LIMB_ISLAND line(s): ${ambLines.map((l) => l.trim()).join(' | ') || 'none'}; --out holds [${ambWritten.join(', ')}]; under setIslands "all" the same inputs ${ambMut.failed === null ? 'assemble' : `refuse ${ambMut.failed.problems.map((q) => q.code).join(', ')}`}`,
      'issue #588, bar 2: a joint on no island names no island to keep, and a thigh whose hip and knee lie on two names two; either is refused by name with the joint and every island\'s figures (by hand), and the build writes nothing — the refusal is the rule\'s, since the rule before #588 assembles the same inputs',
    );

    // The rule reads a set that names one limb side only: a set carrying both legs is shared by the nearest polyline as
    // the base is, and a set whose layer holds its one leg (BU190's) has one island, so neither prints an island line.
    const bothDir = islandFixture('both', [{ name: 'both', parts: ['thigh_r', 'shin_r', 'thigh_l', 'shin_l'], rects: [[22, 10, 30, 50], [34, 10, 42, 50]] }]);
    const both = islandStage(bothDir, join(bothDir, 'out-joints'), 'joints');
    const bothAll = islandStage(bothDir, join(bothDir, 'out-all'), 'all');
    const bothFiles = ['parts.json', 'painting_in_rig.png', ...['thigh_r', 'shin_r', 'thigh_l', 'shin_l'].map((n) => join('parts', `both_${n}.png`))];
    const bothDiffer = bothFiles.filter((f) => !existsSync(join(bothDir, 'out-joints', f)) || !existsSync(join(bothDir, 'out-all', f)) || digest(join(bothDir, 'out-joints', f)) !== digest(join(bothDir, 'out-all', f)));
    say(
      'BU203_A_SET_THAT_CARRIES_BOTH_LEGS_OF_THE_LAYER_KEEPS_EVERY_ISLAND_AND_WRITES_THE_BYTES_IT_WROTE_BEFORE',
      both.failed === null && bothAll.failed === null && bothDiffer.length === 0 && !both.lines.some((l) => l.includes(' islands (8-connected')) && !shortsGreen.out.includes(' islands (8-connected'),
      `rule "joints" ${both.failed === null ? 'assembles' : both.failed.problems.map((q) => q.code).join(', ')}, "all" ${bothAll.failed === null ? 'assembles' : bothAll.failed.problems.map((q) => q.code).join(', ')}; ${bothFiles.length} file(s) compared, differing: ${bothDiffer.join(', ') || 'none'}; island LINT lines: both ${both.lines.filter((l) => l.includes(' islands (8-connected')).length}, BU190's build ${shortsGreen.out.split('\n').filter((l) => l.includes(' islands (8-connected')).length}`,
      'issue #588: the rule is for a set that names one limb side of a layer more limbs take; a set that carries every limb of the layer is split by the nearest polyline, as the base is, byte for byte as before',
    );

    return { digest, NAVY_SHORTS, shortsLayer, shortsConfig, shortsPainting, writeFittedShorts, baseNames };
}
