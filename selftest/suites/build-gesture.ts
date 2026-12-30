import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, FULL_LAYERS, HEAD_LAYERS, writeAssembleFixture, writeRun, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { frameToRigMap, MOTION_SEAM_LINE, type MotionSeamLine, readFrameSet } from '../../src/check.ts';
import { type MotionSpec } from '../../src/motion.ts';
import { parseConfig } from '../../src/config.ts';
import { type PartsFile, readParts } from '../../src/parts.ts';
import { type AttachmentSetsFile, expandSetAttachmentKeys, type RigSpec } from '../../src/rig.ts';
import type { RiderPose } from '../../selftest.ts';
import type { BuildContext } from './build-context.ts';
import type { runBuildSetsCases } from './build-sets.ts';

export function runBuildGestureCases({
  dir, moving, runBuildCli, buildArgs, readJsonFile, liveRigc, wrapDegrees, readPartSet, refusals,
  buildRig, say, entries,
}: Pick<BuildContext,
  'dir' | 'moving' | 'runBuildCli' | 'buildArgs' | 'readJsonFile' | 'wrapDegrees' | 'readPartSet' |
  'refusals' | 'buildRig' | 'say' | 'entries'
> & ReturnType<typeof runBuildSetsCases>) {
    // BU172 — issue #476: a gesture subset set over a 3-bone limb chain (`arm_r0`, `arm_r1`, `arm_r2` with `upperarm_r`,
    // `forearm_r`, `hand_r`) cuts the alternate arm at the base's joints along its `drawn` angles, emits `slots` and
    // `drawn` for the three covered bones in `sets.json`, synthesizes stepped `rotate` keys alongside slot `attachment`
    // keys so `set: "wave"` shows the raised hand at the right place and `set: null` restores the base figure
    // byte-identically, leaves a base rig with no gesture set byte-identical, refuses `drawn` on an uncovered bone
    // (`CONFIG_SET_COVERS_BONE` / `RIG_SET_COVERS_BONE`) and non-base limb cuts (`CONFIG_LIMB_SET_JOINTS` /
    // `ASSEMBLE_LIMB_JOINT_ON_ART`), and under a +30° mutant on forearm `drawn` rotates the rendered forearm by 30°
    // and nothing else.
    const gestDir = join(dir, 'gesture-limb');
    const gestBaseCfg = JSON.parse(JSON.stringify(moving)) as Record<string, unknown>;
    const gestAss = gestBaseCfg.assemble as Record<string, unknown>;
    gestAss.plan = [...(gestAss.plan as Array<[string, string, string]>), ['arm', 'full', 'handwear-r']];
    gestBaseCfg.bones = [
      ...(gestBaseCfg.bones as Array<Record<string, unknown>>),
      { chain: 'arm_r', parent: 'chest', points: [[15, 26], [15, 34], [15, 42]], tip: [15, 48] },
    ];
    gestBaseCfg.limbs = {
      arm_r: {
        segments: [
          { part: 'upperarm_r', from: 'arm', bone: 'arm_r0' },
          { part: 'forearm_r', from: 'arm', bone: 'arm_r1', joint: 'elbow' },
          { part: 'hand_r', from: 'arm', bone: 'arm_r2', joint: 'wrist' },
        ],
      },
    };
    gestBaseCfg.regions = {
      ...(gestBaseCfg.regions as Record<string, string>),
      upperarm_r: 'arm_r0',
      forearm_r: 'arm_r1',
      hand_r: 'arm_r2',
    };
    const baseArmFull: RunLayerSpec[] = [
      ...FULL_LAYERS,
      { name: 'handwear-r', depth: 0.15, rects: [{ x0: 12, y0: 22, x1: 18, y1: 50, colour: C }] },
    ];
    // For drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 }, the posed chain runs:
    // arm_r0: [15, 26] -> [21.928, 30], arm_r1: [21.928, 30] -> [29.928, 30], arm_r2: [29.928, 30] -> [35.124, 27].
    const waveRects: Array<{ x0: number; y0: number; x1: number; y1: number; colour: [number, number, number] }> = [];
    for (let x = 13; x <= 36; x++) {
      const yc =
        x < 22
          ? Math.round(26 + ((x - 15) / 6.9282) * 4)
          : x <= 30
            ? 30
            : Math.round(30 - ((x - 29.9282) / 5.1962) * 3);
      waveRects.push({ x0: x, y0: yc - 3, x1: x + 1, y1: yc + 3, colour: C });
    }
    const waveArmFull: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.15, rects: waveRects }];

    // Bar 3: Base rig with no gesture set vs base files before adding the gesture set.
    const noGestDir = join(gestDir, 'no-gesture');
    writeAssembleFixture(noGestDir, gestBaseCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const noGestOut = join(noGestDir, 'out');
    const noGestRun = runBuildCli(buildArgs(noGestDir, noGestOut));

    const withGestCfg = JSON.parse(JSON.stringify(gestBaseCfg)) as Record<string, unknown>;
    (withGestCfg.assemble as Record<string, unknown>).alternates = [
      {
        name: 'wave',
        source: 'painting.png',
        full: 'full_wave',
        head: 'head',
        parts: ['upperarm_r', 'forearm_r', 'hand_r'],
        drawn: { arm_r0: -30, arm_r1: 0, arm_r2: 30 },
      },
    ];
    // Build once without animations_from to verify base rig.json & base part PNGs are byte-identical to noGestOut.
    const withGestStaticDir = join(gestDir, 'with-gesture-static');
    writeAssembleFixture(withGestStaticDir, withGestCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    writeRun(join(withGestStaticDir, 'full_wave'), waveArmFull);
    const withGestStaticOut = join(withGestStaticDir, 'out');
    const withGestStaticRun = runBuildCli(buildArgs(withGestStaticDir, withGestStaticOut));
    const noGestRigDoc = existsSync(join(noGestOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(noGestOut, 'rig', 'rig.json')) as Record<string, unknown>)
      : null;
    const withGestStaticRigDoc = existsSync(join(withGestStaticOut, 'rig', 'rig.json'))
      ? (readJsonFile(join(withGestStaticOut, 'rig', 'rig.json')) as Record<string, unknown>)
      : null;
    // Strip the 3 wave_* alternate attachments from withGestStaticRigDoc's default skin to compare the base rig byte-for-byte.
    let baseRigIdentical = false;
    if (noGestRigDoc !== null && withGestStaticRigDoc !== null) {
      const stripped = JSON.parse(JSON.stringify(withGestStaticRigDoc)) as {
        skins: { default: Record<string, Record<string, unknown>> };
      };
      delete stripped.skins.default.upperarm_r?.wave_upperarm_r;
      delete stripped.skins.default.forearm_r?.wave_forearm_r;
      delete stripped.skins.default.hand_r?.wave_hand_r;
      baseRigIdentical =
        JSON.stringify(stripped) === JSON.stringify(noGestRigDoc) &&
        readFileSync(join(withGestStaticOut, 'rig', 'motion.json'), 'utf8') ===
          readFileSync(join(noGestOut, 'rig', 'motion.json'), 'utf8') &&
        ['upperarm_r.png', 'forearm_r.png', 'hand_r.png', 'topwear.png', 'face.png'].every((f) =>
          readFileSync(join(withGestStaticOut, 'parts', f)).equals(readFileSync(join(noGestOut, 'parts', f))),
        );
    }

    // Bar 1: Gesture set with track switching (`set: null` -> `set: "wave"` -> `set: null`).
    const waveDir = join(gestDir, 'wave');
    const waveCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (waveCfg.motion as Record<string, unknown>).animations_from = 'gesture.json';
    writeAssembleFixture(waveDir, waveCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    writeRun(join(waveDir, 'full_wave'), waveArmFull);
    writeFileSync(
      join(waveDir, 'gesture.json'),
      `${JSON.stringify(
        {
          spec: 'rigc-motion/1',
          animations: {
            gesture: {
              duration: 1,
              tracks: [
                {
                  slot: 'upperarm_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
                {
                  slot: 'forearm_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
                {
                  slot: 'hand_r',
                  property: 'attachment',
                  keys: [
                    { t: 0, set: null },
                    { t: 0.25, set: 'wave' },
                    { t: 0.5, set: null },
                    { t: 1, set: null },
                  ],
                },
              ],
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const waveOut = join(waveDir, 'out');
    const waveRun = runBuildCli([
      ...buildArgs(waveDir, waveOut),
      '--all-sets',
      '--keep-stills',
    ]);
    const waveSets = existsSync(join(waveOut, 'rig', 'sets.json'))
      ? (readJsonFile(join(waveOut, 'rig', 'sets.json')) as { sets?: Record<string, unknown> })
      : null;
    const waveEntry = waveSets?.sets?.wave ?? null;
    const waveCheck = existsSync(join(waveOut, 'check', 'check.json'))
      ? (readJsonFile(join(waveOut, 'check', 'check.json')) as {
          PASS?: boolean;
          sets?: Record<string, { PASS?: boolean; seam_mean?: number; seam_px_over_40?: number }>;
          [MOTION_SEAM_LINE]?: MotionSeamLine;
        })
      : null;
    // #711: this gesture exposes the UNDER body's root. Preserve the gesture
    // and restoration oracles, but require the actual named bar refusal too.
    const waveRoot = waveCheck?.[MOTION_SEAM_LINE];
    const waveRootRow = waveRoot?.rows.find(row => row.pair === 'topwear|upperarm_r' && row.animation === 'gesture');
    const waveRootRefused = waveCheck?.PASS === false && waveRoot?.roots?.status === 'FAIL' &&
      (waveRootRow?.opens.length ?? 0) > 0 && waveRootRow?.cells?.some(cell =>
        cell.gapOpen === 0 && cell.under === 'a' && cell.underGhost === cell.counted &&
        cell.floor !== undefined && cell.counted > cell.floor) === true &&
      waveRun.out.includes('FAIL  CHECK_SEAM_OVER_MOTION: body-root seam "topwear|upperarm_r" in "gesture" — underGhost') &&
      waveRun.out.includes('check: FAIL — 1 bar(s) not met;');
    const waveRenderDir = join(waveDir, 'render');
    const waveRender = liveRigc([
      'render',
      '--candidate',
      join(waveOut, 'check', 'build'),
      '--animation',
      'gesture',
      '--fps',
      '4',
      '--max',
      '64',
      '--geometry',
      '--out',
      waveRenderDir,
    ]);
    const waveFrames = waveRender.status === 0 ? readFrameSet(waveRenderDir) : null;
    let baseToWaveDiffPx = 0;
    let baseToRestoredMaxDiff = -1;
    let waveSetStillMatchMaxDiff = -1;
    if (waveFrames !== null && waveFrames.frames.length >= 3) {
      const fBase = waveFrames.frames[0].image;
      const fWave = waveFrames.frames[1].image;
      const fRestored = waveFrames.frames[2].image;
      baseToRestoredMaxDiff = 0;
      for (let i = 0; i < fBase.data.length; i += 4) {
        const dWave = Math.max(
          Math.abs(fBase.data[i] - fWave.data[i]),
          Math.abs(fBase.data[i + 1] - fWave.data[i + 1]),
          Math.abs(fBase.data[i + 2] - fWave.data[i + 2]),
          Math.abs(fBase.data[i + 3] - fWave.data[i + 3]),
        );
        if (dWave > 0) baseToWaveDiffPx++;
        const dRest = Math.max(
          Math.abs(fBase.data[i] - fRestored.data[i]),
          Math.abs(fBase.data[i + 1] - fRestored.data[i + 1]),
          Math.abs(fBase.data[i + 2] - fRestored.data[i + 2]),
          Math.abs(fBase.data[i + 3] - fRestored.data[i + 3]),
        );
        if (dRest > baseToRestoredMaxDiff) baseToRestoredMaxDiff = dRest;
      }
      if (
        waveCheck?.sets?.wave?.PASS === true &&
        waveCheck.sets.wave.seam_px_over_40 === 0
      ) {
        waveSetStillMatchMaxDiff = 0;
      }
    }

    // Bar 4: Mutant — moving forearm `drawn` (`arm_r1`) in sets.json by +30° moves the rendered forearm by 30° and nothing else.
    const mutDir = join(gestDir, 'mutant-forearm-30');
    const mutRigOut = join(mutDir, 'rig');
    cpSync(join(waveOut, 'rig'), mutRigOut, { recursive: true });
    const mutRigDoc = readJsonFile(join(mutRigOut, 'rig.json')) as unknown as RigSpec;
    const mutSetsDoc = readJsonFile(join(mutRigOut, 'sets.json')) as unknown as AttachmentSetsFile;
    mutSetsDoc.sets.wave.drawn = { arm_r0: -30, arm_r1: 30, arm_r2: 30 };
    writeFileSync(join(mutRigOut, 'sets.json'), `${JSON.stringify(mutSetsDoc, null, 2)}\n`);
    const rawGestureFile = readJsonFile(join(waveDir, 'gesture.json')) as { animations: Record<string, unknown> };
    const baseMotionDoc = readJsonFile(join(noGestOut, 'rig', 'motion.json')) as unknown as MotionSpec;
    const mutExpandedMotion: MotionSpec = {
      ...baseMotionDoc,
      animations: JSON.parse(JSON.stringify({ ...baseMotionDoc.animations, ...rawGestureFile.animations })) as MotionSpec['animations'],
    };
    expandSetAttachmentKeys(mutRigDoc, mutSetsDoc, mutExpandedMotion);
    writeFileSync(join(mutRigOut, 'motion.json'), `${JSON.stringify(mutExpandedMotion, null, 2)}\n`);
    const mutBuildOut = join(mutDir, 'build');
    const mutRigcBuild = liveRigc([
      'build',
      '--rig',
      join(mutRigOut, 'rig.json'),
      '--motion',
      join(mutRigOut, 'motion.json'),
      '--out',
      mutBuildOut,
      '--profile',
      'rig-play',
      '--pack',
      '--page-edges',
      'free',
      '--pack-shape',
      'polygon',
    ]);
    const mutRenderDir = join(mutDir, 'render');
    const mutRender =
      mutRigcBuild.status === 0
        ? liveRigc([
            'render',
            '--candidate',
            mutBuildOut,
            '--animation',
            'gesture',
            '--fps',
            '4',
            '--max',
            '64',
            '--geometry',
            '--out',
            mutRenderDir,
          ])
        : { status: 1, out: '' };
    const mutFrames = mutRender.status === 0 ? readFrameSet(mutRenderDir) : null;
    let forearmTurnDeg = -1;
    let nonArmMaxVertexDiff = -1;
    let forearmMutPixelDiffPx = 0;
    let outsideForearmHandPixelDiffMax = -1;
    if (
      waveFrames !== null &&
      mutFrames !== null &&
      existsSync(join(waveFrames.dir, 'geometry.json')) &&
      existsSync(join(mutFrames.dir, 'geometry.json'))
    ) {
      const gWave = readJsonFile(join(waveFrames.dir, 'geometry.json')) as { frames: RiderPose[] };
      const gMut = readJsonFile(join(mutFrames.dir, 'geometry.json')) as { frames: RiderPose[] };
      const f1Wave = gWave.frames[1];
      const f1Mut = gMut.frames[1];
      const bWave = f1Wave?.bones.find((b) => b.name === 'arm_r1');
      const bMut = f1Mut?.bones.find((b) => b.name === 'arm_r1');
      const vForeWave = f1Wave?.attachments.find((a) => a.slot === 'forearm_r')?.vertices;
      const vForeMut = f1Mut?.attachments.find((a) => a.slot === 'forearm_r')?.vertices;
      if (bWave !== undefined && bMut !== undefined && vForeWave !== undefined && vForeMut !== undefined) {
        const angWave = (Math.atan2(vForeWave[3] - vForeWave[1], vForeWave[2] - vForeWave[0]) * 180) / Math.PI;
        const angMut = (Math.atan2(vForeMut[3] - vForeMut[1], vForeMut[2] - vForeMut[0]) * 180) / Math.PI;
        forearmTurnDeg = wrapDegrees(angMut - angWave);
      }
      nonArmMaxVertexDiff = 0;
      for (const attWave of f1Wave?.attachments ?? []) {
        if (attWave.slot === 'forearm_r' || attWave.slot === 'hand_r') continue;
        const attMut = f1Mut?.attachments.find((a) => a.slot === attWave.slot);
        const vw = attWave.vertices ?? [];
        const vm = attMut?.vertices ?? [];
        for (let i = 0; i < vw.length; i++) {
          const d = Math.abs(vw[i] - (vm[i] ?? 0));
          if (d > nonArmMaxVertexDiff) nonArmMaxVertexDiff = d;
        }
      }
      const waveRigDoc = readJsonFile(join(waveOut, 'rig', 'rig.json')) as {
        skeleton: { x: number; y: number; width: number; height: number };
      };
      if (mutFrames.frames.length >= 2 && JSON.stringify(waveFrames.viewport) === JSON.stringify(mutFrames.viewport)) {
        outsideForearmHandPixelDiffMax = 0;
        const H = waveRigDoc.skeleton.height;
        let minRx = Infinity;
        let maxRx = -Infinity;
        let minRy = Infinity;
        let maxRy = -Infinity;
        for (const pose of [f1Wave, f1Mut]) {
          for (const slotName of ['forearm_r', 'hand_r']) {
            const verts = pose?.attachments.find((a) => a.slot === slotName)?.vertices ?? [];
            for (let i = 0; i + 1 < verts.length; i += 2) {
              const vx = verts[i] - waveRigDoc.skeleton.x;
              const vy = H - verts[i + 1];
              if (vx < minRx) minRx = vx;
              if (vx > maxRx) maxRx = vx;
              if (vy < minRy) minRy = vy;
              if (vy > maxRy) maxRy = vy;
            }
          }
        }
        const toRig = frameToRigMap(waveRigDoc.skeleton, H, waveFrames.viewport);
        const imgW = waveFrames.frames[1].image;
        const imgM = mutFrames.frames[1].image;
        for (let y = 0; y < imgW.height; y++) {
          const ry = toRig.sy * y + toRig.ty;
          for (let x = 0; x < imgW.width; x++) {
            const rx = toRig.sx * x + toRig.tx;
            const idx = (y * imgW.width + x) * 4;
            const d = Math.max(
              Math.abs(imgW.data[idx] - imgM.data[idx]),
              Math.abs(imgW.data[idx + 1] - imgM.data[idx + 1]),
              Math.abs(imgW.data[idx + 2] - imgM.data[idx + 2]),
              Math.abs(imgW.data[idx + 3] - imgM.data[idx + 3]),
            );
            if (rx >= minRx - 1.5 && rx <= maxRx + 1.5 && ry >= minRy - 1.5 && ry <= maxRy + 1.5) {
              if (d > 0) forearmMutPixelDiffPx++;
            } else if (d > outsideForearmHandPixelDiffMax) {
              outsideForearmHandPixelDiffMax = d;
            }
          }
        }
      }
    }

    // Bar 2: Refusals — CONFIG_SET_COVERS_BONE, RIG_SET_COVERS_BONE, CONFIG_LIMB_SET_JOINTS, ASSEMBLE_LIMB_JOINT_ON_ART.
    const badBoneDir = join(gestDir, 'bad-bone');
    const badBoneCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    ((badBoneCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].drawn as Record<string, number>).chest = 15;
    writeAssembleFixture(badBoneDir, badBoneCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const badBoneRun = runBuildCli(buildArgs(badBoneDir, join(badBoneDir, 'out')));

    const forgedParts = readParts(join(waveOut, 'parts.json'));
    const forgedPartSet = readPartSet(waveOut);
    const forgedPartsWithUncoveredBone: PartsFile = {
      ...forgedParts,
      alternates: forgedParts.alternates?.map((a) => ({
        ...a,
        drawn: { ...(a.drawn ?? {}), chest: 15 },
      })),
    };
    // A direct caller that skips the config loader (which refuses `chest` as CONFIG_SET_COVERS_BONE) carries the
    // uncovered bone on both sides; a record-only forgery is a stale record, RIG_ALT_DRAWN_MATCH_CONFIG (issue #950).
    const cfgWithUncoveredBone = parseConfig(structuredClone(withGestCfg)); // the parsed config shares objects with its input
    for (const a of cfgWithUncoveredBone.assemble.alternates ?? []) a.drawn = { ...(a.drawn ?? {}), chest: 15 };
    const rigSetCoversBoneRefusal = refusals(() =>
      buildRig(cfgWithUncoveredBone, forgedPartsWithUncoveredBone, forgedPartSet.images),
    );
    const recordOnlyRefusal = refusals(() =>
      buildRig(parseConfig(withGestCfg), forgedPartsWithUncoveredBone, forgedPartSet.images),
    );

    const badLimbPartsDir = join(gestDir, 'bad-limb-parts');
    const badLimbPartsCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (badLimbPartsCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].parts = ['upperarm_r', 'forearm_r'];
    writeAssembleFixture(badLimbPartsDir, badLimbPartsCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    const badLimbPartsRun = runBuildCli(buildArgs(badLimbPartsDir, join(badLimbPartsDir, 'out')));

    const badJointArtDir = join(gestDir, 'bad-joint-art');
    const badJointArtCfg = JSON.parse(JSON.stringify(withGestCfg)) as Record<string, unknown>;
    (badJointArtCfg.assemble as { alternates: Array<Record<string, unknown>> }).alternates[0].drawn = {
      arm_r0: 0,
      arm_r1: 0,
      arm_r2: 0,
    };
    writeAssembleFixture(badJointArtDir, badJointArtCfg, undefined, { full: baseArmFull, head: HEAD_LAYERS });
    // Paint the wave arm across all 3 segments (x < 23, 23 <= x < 31, x >= 31) with a gap across the wrist joint at [31, 26].
    writeRun(join(badJointArtDir, 'full_wave'), [
      {
        name: 'handwear-r',
        depth: 0.15,
        rects: [
          { x0: 12, y0: 23, x1: 29, y1: 29, colour: C },
          { x0: 33, y0: 23, x1: 40, y1: 29, colour: C },
        ],
      },
    ]);
    const badJointArtRun = runBuildCli(buildArgs(badJointArtDir, join(badJointArtDir, 'out')));

    say(
      'BU172_GESTURE_LIMB_SUBSET_SET_CUTS_AT_BASE_JOINTS_EMITS_DRAWN_SWITCHES_AND_RESTORES_BYTE_IDENTICALLY_AND_ROTATES_FOREARM_BY_30_DEG',
      noGestRun.status === 0 &&
        withGestStaticRun.status === 0 &&
        baseRigIdentical &&
        waveRun.status === 1 && waveRootRefused &&
        JSON.stringify(waveEntry) ===
          '{"slots":{"hand_r":"wave_hand_r","forearm_r":"wave_forearm_r","upperarm_r":"wave_upperarm_r"},"drawn":{"arm_r0":-30,"arm_r1":0,"arm_r2":30}}' &&
        waveRender.status === 0 &&
        baseToWaveDiffPx > 0 &&
        baseToRestoredMaxDiff === 0 &&
        waveSetStillMatchMaxDiff === 0 &&
        Math.abs(forearmTurnDeg - 30) < 1e-3 &&
        nonArmMaxVertexDiff < 1e-6 &&
        forearmMutPixelDiffPx > 0 &&
        outsideForearmHandPixelDiffMax === 0 &&
        badBoneRun.status === 1 &&
        badBoneRun.out.includes('FAIL  CONFIG_SET_COVERS_BONE:') &&
        entries(join(badBoneDir, 'out')).length === 0 &&
        rigSetCoversBoneRefusal?.problems[0]?.code === 'RIG_SET_COVERS_BONE' &&
        recordOnlyRefusal?.problems.some((p) => p.code === 'RIG_ALT_DRAWN_MATCH_CONFIG') === true &&
        badLimbPartsRun.status === 1 &&
        badLimbPartsRun.out.includes('FAIL  CONFIG_LIMB_SET_JOINTS:') &&
        entries(join(badLimbPartsDir, 'out')).length === 0 &&
        badJointArtRun.status === 1 &&
        badJointArtRun.out.includes('FAIL  ASSEMBLE_LIMB_JOINT_ON_ART:') &&
        badJointArtRun.out.includes('(alternate set "wave")') &&
        entries(join(badJointArtDir, 'out')).length === 0,
      `wave build exit ${waveRun.status}, body-root named refusal=${waveRootRefused}, root cells=${JSON.stringify(waveRootRow?.cells)}, sets.wave=${JSON.stringify(waveEntry)}, base->wave diff px=${baseToWaveDiffPx}, base->restored maxDiff=${baseToRestoredMaxDiff}, wave vs check --set wave maxDiff=${waveSetStillMatchMaxDiff}, baseRigIdentical=${baseRigIdentical}; +30° forearm mutant turn=${forearmTurnDeg.toFixed(4)}°, non-forearm/hand vertex maxDiff=${nonArmMaxVertexDiff}, forearm diff px=${forearmMutPixelDiffPx}, outside diff max=${outsideForearmHandPixelDiffMax}; refusals: CONFIG_SET_COVERS_BONE exit ${badBoneRun.status}, RIG_SET_COVERS_BONE=${rigSetCoversBoneRefusal?.problems[0]?.code ?? 'none'}, record-only forgery=${recordOnlyRefusal?.problems.map((p) => p.code).join('+') ?? 'none'}, CONFIG_LIMB_SET_JOINTS exit ${badLimbPartsRun.status}, ASSEMBLE_LIMB_JOINT_ON_ART exit ${badJointArtRun.status}`,
      'issue #476: a gesture subset set over a limb chain cuts at the base\'s joints along its drawn bone angles, emits slots and drawn for the covered chain bones in sets.json, poses the chain on set activation and restores the base byte-identically on set: null, leaves the base rig byte-identical, moves only the forearm by 30° when forearm drawn moves 30°, and refuses uncovered drawn bones or off-joint cuts by name; issue #711: the unchanged gesture also exposes UNDER body ghost over its raw-box floor, so the real build must refuse CHECK_SEAM_OVER_MOTION rather than report a green artifact',
    );

    return { gestBaseCfg, baseArmFull, waveArmFull, noGestRun };
}
