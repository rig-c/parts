import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { faceAxisLine } from '../../src/build.ts';
import { DEFAULT_PACK_MODE, IDLE_MAX_PX, packedBuildArgs } from '../../src/check.ts';
import { BLINK, IDLE_FPS } from '../../src/motion.ts';
import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import { type PartsFile } from '../../src/parts.ts';
import { connectedComponents, encodePngBytes, newMask, type Raster, readPng } from '../../src/raster/index.ts';
import { FACE_EXPECT, faceConfig, faceImages, faceParts, rigImages, rigParts } from '../../fixtures/rig.ts';
import {
  eyeLine, FACE_TIPS_AXIS_NAME, flattenRig, HEAD_UP_BONE, type RegionAttachment, rigJsonText, type RigOutput,
  type RigSpec, tipRoundingBound,
} from '../../src/rig.ts';
import { collectBones, setupFrames } from '../../src/rig-frames.ts';
import { pyRound } from '../../src/round.ts';
import type { RigSuiteDependencies } from '../../selftest.ts';
import { setupWorld, worldGaps } from './rig-world.ts';

/**
 * One frame of one animation of a rig, rendered by rigc as check renders the idle (`--max` IDLE_MAX_PX), or why not.
 * `still` is the setup pose, as {@link flatFormRender} adds it.
 */
function renderFrame(
  dir: string,
  rig: RigSpec,
  motion: unknown,
  images: string,
  anim: string,
  index: number,
  { suiteRigc }: Pick<RigSuiteDependencies, 'suiteRigc'>,
): Raster | string {
  const m = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, unknown> };
  m.animations.still = { duration: 0.1, loop: true, note: 'the setup pose', tracks: [{ bone: rig.bones[0].name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }] };
  const rigc = suiteRigc();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rig.json'), rigJsonText({ ...rig, images }));
  writeFileSync(join(dir, 'motion.json'), rigJsonText(m));
  const built = spawnSync(rigc, ['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (built.status !== 0) return `rigc build exit ${built.status}`;
  const r = spawnSync(rigc, ['render', '--candidate', join(dir, 'build'), '--animation', anim, '--fps', String(anim === 'still' ? 10 : IDLE_FPS), '--max', String(IDLE_MAX_PX), '--out', join(dir, anim)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) return `rigc render ${anim} exit ${r.status}`;
  const sub = readdirSync(join(dir, anim)).find((n) => n === anim || n.startsWith(`${anim}@`));
  if (sub === undefined) return `rigc render ${anim} wrote no frame directory`;
  const frames = readdirSync(join(dir, anim, sub)).filter((f) => /^f\d+\.png$/.test(f)).sort();
  if (index >= frames.length) return `${frames.length} frame(s), no frame ${index}`;
  return readPng(join(dir, anim, sub, frames[index]));
}

/**
 * The direction of each of the two largest dark blobs of a frame (r, g and b all below 128, alpha above 128), by its
 * second moments, in degrees counter-clockwise with y up, inside (−90, 90]; the blobs left to right.
 */
function strokeAngles(img: Raster): number[] {
  const mask = newMask(img.width, img.height);
  for (let i = 0; i < img.width * img.height; i++) {
    const d = img.data.subarray(i * 4, i * 4 + 4);
    if (d[0] < 128 && d[1] < 128 && d[2] < 128 && d[3] > 128) mask.data[i] = 1;
  }
  const cc = connectedComponents(mask, 8);
  const big = cc.stats.slice(1).sort((a, b) => b.area - a.area).slice(0, 2).sort((a, b) => a.cx - b.cx);
  return big.map((st) => {
    let xx = 0;
    let yy = 0;
    let xy = 0;
    for (let i = 0; i < cc.labels.length; i++) {
      if (cc.labels[i] !== st.label) continue;
      const dx = (i % img.width) - st.cx;
      const dy = -(Math.floor(i / img.width) - st.cy);
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
    }
    return (0.5 * Math.atan2(2 * xy, xx - yy) * 180) / Math.PI;
  });
}

function runSetupInheritBranchesCase(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const cfg: CharacterConfig = {
    key: 'frame_branches',
    assemble: { plan: [], rig_scale: 1 },
    bones: [
      { name: 'upright', parent: 'root', at: [20, 20], tip: [20, 16] },
      { name: 'first', parent: 'upright', at: [20, 17], inherit: 'onlyTranslation' },
      { name: 'second', parent: 'upright', at: [22, 20], inherit: 'noScaleOrReflection' },
      { name: 'leaf', parent: 'first', at: [21, 17] },
    ],
    meshes: {}, regions: {}, motion: { duration: 4, tracks: [] },
  };
  const parts = rigParts();
  const [width, height] = parts.rig_size;
  const table = collectBones(cfg, width / 2, height, (code, object, detail) => {
    throw new Error(`${code}: ${object} — ${detail}`);
  });
  const { bones, world } = setupFrames(cfg, parts, table, [], eyeLine);
  const offsets = bones.slice(2).map(({ name, x, y }) => [name, x, y]);
  const first = world.get('first');
  const leaf = world.get('leaf');
  say(
    'RG1871_SETUP_BRANCHES_KEEP_THEIR_EXACT_PARENT_FRAMES',
    JSON.stringify(offsets) === JSON.stringify([['first', 3, 0], ['second', 0, -2], ['leaf', 1, 0]]) &&
      first?.a === 1 && first.c === 0 && leaf !== undefined && Math.abs(leaf.worldX - 1) < 1e-12 && leaf.worldY === 23,
    `${JSON.stringify(offsets)}; first axis (${first?.a}, ${first?.c}), leaf origin (${leaf?.worldX}, ${leaf?.worldY})`,
    'the shared parent points up, while the leaf uses its translation-only parent frame',
  );
}

/**
 * Issue #239: the five face bones stand on the eye line read off the eyewhites, the setup pose is the same picture,
 * one eye is a note, a single bone's tip turns it, and the closed blink lies along the eye line. Every expected value
 * is worked out by hand in fixtures/rig.ts (the tilted-face fixture).
 */
export function runFaceAxisCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'FLAT_FORM_RENDER_CEILING' | 'flatFormLine' | 'flatFormRender'
    | 'readJsonAt' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp' | 'wrapDegrees'
    | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, FLAT_FORM_RENDER_CEILING, flatFormLine, flatFormRender, readJsonAt,
    refusals, rigCfg, runCli, suiteRigc, temp, writeRigFixture } = dependencies;
  runSetupInheritBranchesCase(say);
  const FACE = ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'mouth'];
  const r = buildRig(parseConfig(faceConfig()), faceParts(), faceImages());
  const byName = new Map(r.rig.bones.map((b) => [b.name, b]));
  const byHand = (Math.atan2(12, 16) * 180) / Math.PI;
  const regionOf = (rig: RigSpec, part: string): RegionAttachment => rig.skins.default[part][part] as RegionAttachment;
  const moved = (dy: number): { parts: PartsFile; cfg: CharacterConfig } => {
    const parts = faceParts();
    const l = parts.parts.find((p) => p.name === 'eyewhite_l') as PartsFile['parts'][number];
    l.y += dy;
    const c = faceConfig();
    const eyeL = (c.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l') as { at: [number, number] };
    eyeL.at = [eyeL.at[0], eyeL.at[1] + dy];
    return { parts, cfg: parseConfig(c) };
  };
  const level = moved(12);
  const levelRig = buildRig(level.cfg, level.parts, faceImages());
  const down = moved(24);
  const downRig = buildRig(down.cfg, down.parts, faceImages());
  const swapped = faceParts();
  for (const p of swapped.parts) p.from = p.from === 'head:eyewhite-r' ? 'head:eyewhite-l' : p.from === 'head:eyewhite-l' ? 'head:eyewhite-r' : p.from;
  const swappedRig = buildRig(parseConfig(faceConfig()), swapped, faceImages());
  // The line follows the eye bones, not the eyewhites' centres: eye_l's bone alone moved onto eye_r's row (its part
  // left where it is) levels the line.
  const boneOnly = faceConfig();
  (boneOnly.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l')!.at = [36, 28];
  const boneOnlyRig = buildRig(parseConfig(boneOnly), faceParts(), faceImages());
  const rots = (rig: RigSpec): string => FACE.map((n) => `${n} ${rig.bones.find((b) => b.name === n)?.rotation ?? 'none'}`).join(', ');
  say(
    'RG76_THE_FIVE_FACE_BONES_TAKE_THE_ANGLE_OF_THE_LINE_THROUGH_THE_EYE_BONES',
    FACE.every((n) => byName.get(n)?.rotation === FACE_EXPECT.degrees && Math.abs((byName.get(n)?.rotation ?? 0) - byHand) <= 0.5) &&
      byName.get('head')?.rotation === undefined &&
      ['eyewhite_r', 'eyewhite_l', 'mouth'].every((p) => regionOf(r.rig, p).rotation === -FACE_EXPECT.degrees && regionOf(r.rig, p).x === 0 && regionOf(r.rig, p).y === 0) &&
      JSON.stringify(r.faceAxis.parts) === JSON.stringify(['eyewhite_r', 'eyewhite_l']) &&
      FACE.every((n) => !('rotation' in (levelRig.rig.bones.find((b) => b.name === n) ?? { rotation: 1 }))) &&
      FACE.every((n) => downRig.rig.bones.find((b) => b.name === n)?.rotation === -FACE_EXPECT.degrees) &&
      rots(swappedRig.rig) === rots(r.rig) &&
      FACE.every((n) => !('rotation' in (boneOnlyRig.rig.bones.find((b) => b.name === n) ?? { rotation: 1 }))),
    `tilted: ${rots(r.rig)} (by hand atan2(12, 16) = ${pyRound(byHand, 6)}); regions ${['eyewhite_r', 'eyewhite_l', 'mouth'].map((p) => JSON.stringify(regionOf(r.rig, p))).join(' ')}; ${faceAxisLine(r.faceAxis).trim()}; planted, eyewhite_l moved down 12 px onto eyewhite_r's row: ${rots(levelRig.rig)}; moved down 24 px: ${rots(downRig.rig)}; the two eyewhite tags swapped: ${rots(swappedRig.rig) === rots(r.rig) ? 'the same rotations' : rots(swappedRig.rig)}; eye_l's bone alone moved to (36, 28), its part left: ${rots(boneOnlyRig.rig)}`,
    "issue #239: the blink and the expressions scale the face bones along their own axes, so the axes are the face's — the line through the eye bones eye_r (20, 28) and eye_l (36, 16), (16, 12) in Spine's axes, a 3-4-5 triangle, 36.869898 degrees, the line rigc's A51 draws; a level line measures 0 and writes no rotation, the mirrored one -36.869898, and the line is read image-left to image-right, so which tag is which side does not enter it; the line follows the bones, so an eye bone moved off its eyewhite's centre moves it",
  );

  const flat = flattenRig(r.rig);
  const flatBones = new Map(flat.bones.map((b) => [b.name, b]));
  const handFlat: Record<string, [number, number]> = { eye_r: [-12, 22], eye_l: [4, 34], brow_r: [-15, 28], brow_l: [1, 40], mouth: [2, 12] };
  const flatOk = Object.entries(handFlat).every(([n, [x, y]]) => flatBones.get(n)?.x === x && flatBones.get(n)?.y === y) && ['eyewhite_r', 'eyewhite_l', 'mouth'].every((p) => JSON.stringify(regionOf(flat, p)) === JSON.stringify({ image: `${p}.png`, x: 0, y: 0 }));
  // flattenRig drops head_up by name (issue #250: a slotless bone carrying only a direction, nothing hangs from it), so
  // the built side is compared without it, by that name alone.
  const gap = worldGaps(setupWorld({ ...r.rig, bones: r.rig.bones.filter((b) => b.name !== HEAD_UP_BONE) }, dependencies), setupWorld(flat, dependencies), 1e-6, dependencies);
  const dir = temp('face-axis');
  try {
    const images = join(dir, 'images');
    mkdirSync(images, { recursive: true });
    for (const [f, img] of r.images) writeFileSync(join(images, f), encodePngBytes(img));
    const same = flatFormRender(join(dir, 'setup'), r.rig, flat, r.motion, images, ['still']);
    const unturned = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    delete (unturned.skins.default.eyewhite_r.eyewhite_r as RegionAttachment).rotation;
    const bad = flatFormRender(join(dir, 'planted'), unturned, flat, r.motion, images, ['still']);
    say(
      'RG77_THE_SETUP_POSE_IS_THE_PICTURE_THE_UNTURNED_BUILD_DRAWS_AND_A_REGION_NOT_TURNED_BACK_IS_NOT',
      flatOk && gap.off.length === 0 && typeof same !== 'string' && same.max === 0 && typeof bad !== 'string' && bad.max > FLAT_FORM_RENDER_CEILING,
      `the flat form (what 1.6.0 wrote: every bone unturned): ${Object.keys(handFlat).map((n) => `${n} ${flatBones.get(n)?.x},${flatBones.get(n)?.y}`).join('; ')}, regions at 0,0 unturned: ${flatOk}; setup world against it: ${gap.off.length} object(s) off, largest ${gap.max.toExponential(2)}; setup pose rendered: ${flatFormLine(same)}; planted, eyewhite_r without its rotation: ${flatFormLine(bad)}`,
      "issue #239's condition: the turn moves no pixel of the setup pose. Every flat value is a landmark difference worked out in fixtures/rig.ts; the setup pose is rendered through rigc for both forms and compared pixel by pixel, and a region left unturned on its turned bone is drawn 36.87 degrees off",
    );

    const oneR = buildRig(parseConfig(faceConfig(['r'])), faceParts(['r']), faceImages());
    const none = buildRig(parseConfig({ ...faceConfig([]), motion: { duration: 4, tracks: [] } }), faceParts([]), faceImages());
    const lineOne = faceAxisLine(oneR.faceAxis);
    const lineNone = faceAxisLine(none.faceAxis);
    say(
      'RG78_ONE_EYEWHITE_OR_NONE_IS_A_NOTE_AND_THE_FACE_BONES_KEEP_THE_PAGES_AXES',
      oneR.rig.bones.every((b) => b.rotation === undefined) &&
        none.rig.bones.every((b) => b.rotation === undefined) &&
        oneR.faceAxis.degrees === null &&
        lineOne === "  face axis: none — parts.json holds no part tagged eyewhite-l (a cut's piece is not counted), so there is no eye line; the face bones keep the page's axes" &&
        lineNone.includes('no part tagged eyewhite-r or eyewhite-l') &&
        r.rig.bones.some((b) => b.rotation !== undefined),
      `one eyewhite: rotations ${rots(oneR.rig)}; "${lineOne.trim()}" | none: "${lineNone.trim()}" | the positive, two eyewhites: ${rots(r.rig)}`,
      'issue #239: with one eye there is no line to derive, and an angle that is not derived is not written; the rig stage says so in its face-axis line and leaves every bone at world rotation 0, as 1.6.0 wrote it',
    );

    // A single bone with a tip (fixtures/rig.ts' rig fixture, by hand here): pin at rig (20, 20), Spine (0, 20), under
    // body at Spine (0, 10); its tip at rig (23, 16), Spine (3, 24): (3, 4), length 5, atan2(4, 3) = 53.130102 degrees.
    // The region eye on pin: its centre (18, 27), Spine (-2, 13), is (-2, -7) from pin; in pin's frame
    // R(-53.130102)(-2, -7) = (-2*0.6 - 7*0.8, 2*0.8 - 7*0.6) = (-6.8, -2.6), turned back by -53.130102.
    const tipCfg = (tip: [number, number]): CharacterConfig =>
      rigCfg((c) => {
        (c.bones as unknown[]).push({ name: 'pin', parent: 'body', at: [20, 20], tip });
        c.regions = { eye: 'pin' };
      });
    const tipped = buildRig(tipCfg([23, 16]), rigParts(), rigImages());
    const pin = tipped.rig.bones.find((b) => b.name === 'pin');
    const pinEye = tipped.rig.skins.default.eye.eye as RegionAttachment;
    const pinGap = worldGaps(setupWorld(tipped.rig, dependencies), setupWorld(flattenRig(tipped.rig), dependencies), 1e-6, dependencies);
    const onOrigin = refusals(() => buildRig(tipCfg([20, 20]), rigParts(), rigImages()));
    const faceTip = faceConfig();
    (faceTip.bones as Array<{ name?: string; tip?: [number, number] }>).find((b) => b.name === 'eye_r')!.tip = [20, 18];
    const faceTipped = buildRig(parseConfig(faceTip), faceParts(), faceImages());
    say(
      'RG79_A_SINGLE_BONES_TIP_TURNS_IT_TOWARDS_THE_TIP_AND_A_TIP_ON_ITS_OWN_ORIGIN_IS_REFUSED',
      JSON.stringify(pin) === JSON.stringify({ name: 'pin', parent: 'body', length: 5, rotation: 53.130102, x: 0, y: 10 }) &&
        JSON.stringify(pinEye) === JSON.stringify({ image: 'eye.png', x: -6.8, y: -2.6, rotation: -53.130102 }) &&
        pinGap.off.length === 0 &&
        onOrigin?.problems.length === 1 &&
        onOrigin.problems[0].code === 'RIG_TIP_DISTINCT' &&
        onOrigin.problems[0].object === 'config.bones[3] "pin".tip' &&
        faceTipped.rig.bones.find((b) => b.name === 'eye_r')?.rotation === 90 &&
        faceTipped.rig.bones.find((b) => b.name === 'eye_l')?.rotation === FACE_EXPECT.degrees &&
        JSON.stringify(faceTipped.faceAxis.ownTip) === JSON.stringify(['eye_r']),
      `pin ${JSON.stringify(pin)}; eye on pin ${JSON.stringify(pinEye)}; setup world against the flat form: ${pinGap.off.length} off; planted, the tip on the origin: ${onOrigin === null ? 'accepted' : onOrigin.problems.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ')}; eye_r given its own tip (20, 18), straight up: eye_r ${faceTipped.rig.bones.find((b) => b.name === 'eye_r')?.rotation}, eye_l ${faceTipped.rig.bones.find((b) => b.name === 'eye_l')?.rotation}; ${faceAxisLine(faceTipped.faceAxis).trim()}`,
      "issue #239: a tip the config states was accepted and changed nothing; it is now the bone's axis — the segment its weights already run along — and a tip with no direction is refused by name rather than read as 0. A face bone's own tip is the author's statement of its axis and wins over the eye line",
    );

    const irisCfg = faceConfig();
    (irisCfg.bones as unknown[]).push({ name: 'iris_r', parent: 'eye_r', at: [21, 28] });
    (irisCfg.motion as { tracks: unknown[] }).tracks.push({ bone: 'iris_r', prop: 'translatex', amp: 0.5, period: 4, phase: 0 });
    const iris = refusals(() => buildRig(parseConfig(irisCfg), faceParts(), faceImages()));
    const irisRig = iris === null ? buildRig(parseConfig(irisCfg), faceParts(), faceImages()) : null;
    const irisBone = irisRig?.rig.bones.find((b) => b.name === 'iris_r');
    say(
      'RG80_A_BONE_UNDER_A_FACE_BONE_KEEPS_THE_FACES_AXIS_AND_ITS_TRANSLATE_KEY_IS_NOT_REFUSED',
      iris === null && JSON.stringify(irisBone) === JSON.stringify({ name: 'iris_r', parent: 'eye_r', x: 0.8, y: -0.6 }),
      iris === null ? `iris_r ${JSON.stringify(irisBone)}, its translatex track accepted` : iris.problems.map((q) => `${q.code}: ${q.object}`).join(' | '),
      "issue #239 (the consumer's iris translatex): a bone under eye_r sits at local rotation 0, so its world axis is the eye line and a translate key moves it along the eye line — the key RIG_KEY_FRAME_UNTURNED refuses under a turned chain link (RG52) means the face's axis here and is kept. By hand: iris_r is (1, 0) from eye_r in Spine's axes, R(-36.869898)(1, 0) = (0.8, -0.6)",
    );

    const shut = Math.ceil((1 + BLINK.shut) * IDLE_FPS);
    const after = renderFrame(join(dir, 'after'), r.rig, r.motion, images, 'idle', shut, dependencies);
    const before = renderFrame(join(dir, 'before'), flat, r.motion, images, 'idle', shut, dependencies);
    const aa = typeof after === 'string' ? [] : strokeAngles(after);
    const ba = typeof before === 'string' ? [] : strokeAngles(before);
    const nearer = (a: number, to: number, other: number): boolean => Math.abs(a - to) < Math.abs(a - other);
    say(
      'RG81_THE_CLOSED_BLINK_LIES_ALONG_THE_EYE_LINE_AND_THE_UNTURNED_ONES_ACROSS_THE_PAGE',
      aa.length === 2 && ba.length === 2 && aa.every((a) => nearer(a, FACE_EXPECT.degrees, FACE_EXPECT.flatClosed)) && ba.every((a) => nearer(a, FACE_EXPECT.flatClosed, FACE_EXPECT.degrees)),
      `idle frame ${shut} (t = ${pyRound(shut / IDLE_FPS, 6)} s, inside the closed hold from ${pyRound(1 + BLINK.shut, 6)} s): the turned build's closed strokes at ${typeof after === 'string' ? after : aa.map((a) => pyRound(a, 2)).join(', ')} degrees; the flat form's (1.6.0's), the planted negative, at ${typeof before === 'string' ? before : ba.map((a) => pyRound(a, 2)).join(', ')}`,
      `issue #239's defect, measured on the render: each eye is a stroke on the eye line, and the squash to ${0.12} along the eye bones' y keeps it at ${FACE_EXPECT.degrees} degrees on the face's axis, while on the page's it becomes (4, 0.36), ${FACE_EXPECT.flatClosed} degrees (fixtures/rig.ts); each stroke's direction is its pixels' second moments, judged by which of the two hand values it is nearer`,
    );

    // BLINK_NO_HOLE on the face's axes (HQ's comment on #239): the consumer's hand-stood build sat outside `check`, so
    // the line had only been measured on unturned eye bones. The tilted fixture goes through `rig` and `check` as a
    // user runs them; the same check on the flat form (1.6.0's bones, the rig.json swapped in) is the line beside it.
    const fx = writeRigFixture(join(dir, 'cli'), faceConfig(), faceImages(), faceParts());
    const rigRun = runCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(dir, 'cli', 'rig')]);
    const chkRun = runCli(['check', '--rig', join(dir, 'cli', 'rig'), '--parts', fx.parts, '--out', join(dir, 'cli', 'check')]);
    const flatDir = join(dir, 'cli', 'rig-flat');
    mkdirSync(flatDir, { recursive: true });
    let flatChk = { status: -1, out: 'the rig stage did not write rig.json' };
    if (rigRun.status === 0) {
      const built = readJsonAt(join(dir, 'cli', 'rig', 'rig.json')) as RigSpec;
      writeFileSync(join(flatDir, 'rig.json'), rigJsonText({ ...flattenRig(built), images: join(dir, 'cli', 'rig', 'images') }));
      cpSync(join(dir, 'cli', 'rig', 'motion.json'), join(flatDir, 'motion.json'));
      flatChk = runCli(['check', '--rig', flatDir, '--parts', fx.parts, '--out', join(dir, 'cli', 'check-flat')]);
    }
    const holeOf = (out: string): string => (out.split('\n').find((l) => l.includes('BLINK_NO_HOLE:')) ?? 'no BLINK_NO_HOLE line').trim();
    const turnedRig = rigRun.status === 0 ? (readJsonAt(join(dir, 'cli', 'rig', 'rig.json')) as RigSpec) : null;
    say(
      'RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK',
      rigRun.status === 0 &&
        rigRun.out.includes('face axis: 36.869898 degrees') &&
        turnedRig?.bones.find((b) => b.name === 'eye_r')?.rotation === FACE_EXPECT.degrees &&
        chkRun.status === 0 &&
        holeOf(chkRun.out).startsWith('BLINK_NO_HOLE: PASS'),
      `rig exit ${rigRun.status}, eye_r at ${turnedRig?.bones.find((b) => b.name === 'eye_r')?.rotation ?? 'not built'}; check exit ${chkRun.status}: "${holeOf(chkRun.out)}" | the flat form (1.6.0's unturned bones), check exit ${flatChk.status}: "${holeOf(flatChk.out)}"`,
      "the blink's hole line had been measured only on unturned eye bones; here it reads the closed eye squashed across a 36.87-degree eye line, the build as `rig` writes it, so a shut eye that opened a hole on the face's axes would be named here",
    );

    // rig-c 2.40.0's A51 (issue #239, rig-c/core#1351): the tilted build declares its axis and rigc's gate holds it.
    const gate = (sub: string, rig: RigSpec, motion: unknown): string => {
      const d = join(dir, 'gate', sub);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'rig.json'), rigJsonText({ ...rig, images }));
      writeFileSync(join(d, 'motion.json'), rigJsonText(motion));
      const g = spawnSync(suiteRigc(), ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      return `${g.stdout ?? ''}${g.stderr ?? ''}`;
    };
    // rigc gates the compile and the packed pages, so each A51 line can print twice: the distinct lines are read.
    const a51 = (out: string): string[] => [...new Set(out.split('\n').filter((l) => l.includes('A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS')).map((l) => l.trim()))];
    const axis = r.rig.invariants?.axes ?? [];
    const green = a51(gate('tilted', r.rig, r.motion));
    const offLine = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    const browL = offLine.bones.find((b) => b.name === 'brow_l') as RigSpec['bones'][number];
    browL.rotation = pyRound((browL.rotation ?? 0) + 5, 6);
    const turnedOff = a51(gate('brow-off', offLine, r.motion));
    const tight = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    const tightAxis = (tight.invariants?.axes ?? [])[0];
    if (tightAxis !== undefined) tightAxis.tolerance = pyRound(tightAxis.tolerance / 4, 7);
    const tightLines = a51(gate('tight', tight, r.motion));
    say(
      'RG83_THE_TILTED_BUILD_DECLARES_ITS_FACE_AXIS_AND_RIGC_HOLDS_IT_A_BONE_TURNED_OFF_IT_FAILS_A51_BY_NAME',
      axis.length === 1 &&
        axis[0].name === 'face' &&
        JSON.stringify(axis[0].through) === JSON.stringify(['eye_r', 'eye_l']) &&
        JSON.stringify(axis[0].bones) === JSON.stringify(FACE) &&
        axis[0].tolerance > 0 &&
        axis[0].tolerance < 90 &&
        green.length === 1 &&
        green[0] === 'PASS  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS' &&
        turnedOff.length === 1 &&
        turnedOff[0].startsWith('FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: axis "face" (through "eye_r"→"eye_l", 36.8699°): bone "brow_l" world x axis at 41.8699°, 5.0000° off') &&
        tightLines.some((l) => l.startsWith('FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS')),
      `invariants.axes ${JSON.stringify(axis)}; rigc: ${green.join(' | ') || 'no A51 line'}; planted, brow_l turned 5 degrees off: ${turnedOff.join(' | ') || 'no A51 line'}; planted, the tolerance a quarter of the derived one: ${tightLines.length} line(s), the first "${tightLines[0] ?? ''}"`,
      "rig-c 2.40.0 holds a declared axis with A51: the line through eye_r and eye_l's setup origins, and each listed bone's world x axis within the tolerance as a line. The rig stage writes the entry whenever it turned the face bones; its tolerance is the largest gap the emitted bones (x, y, rotation through rig-c's f32) have to that line, rounded up to 6 places, plus one 6-place unit — so a bone turned 5 degrees off is refused by name, and a quarter of the derived tolerance is too tight for the build's own floats",
    );

    const oneEye = buildRig(parseConfig(faceConfig(['r'])), faceParts(['r']), faceImages());
    const skipLines = a51(gate('one-eye', oneEye.rig, oneEye.motion));
    say(
      'RG84_WITHOUT_AN_EYE_LINE_NO_AXES_ENTRY_IS_WRITTEN_AND_A51_SKIPS',
      oneEye.rig.invariants?.axes === undefined && oneEye.faceAxis.axis === null && skipLines.length === 1 && /^SKIP {2}A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: the rig "[^"]+" declares no axes \(invariants\.axes\)$/.test(skipLines[0]),
      `one eyewhite: invariants ${JSON.stringify(oneEye.rig.invariants ?? null)}; rigc: ${skipLines.join(' | ') || 'no A51 line'}; ${faceAxisLine(oneEye.faceAxis).trim()}`,
      'issue #239: with no line the face bones keep the page\'s axes and there is nothing to hold them to; an entry written anyway would hold them to a line nobody derived, so none is written and rigc reports A51 as SKIP — never a pass',
    );

    // Issue #258: every face bone carries its own tip. On the fixture's eye line, (4, -3) as drawn (36.869898 degrees),
    // four tips lie exactly along it, (8, -6) from their origins; mouth's is (7, -5), atan2(5, 7) = 35.537678 degrees,
    // 1.332220 off, at sqrt(74) = 8.602 px, where whole-pixel rounding allows asin((sqrt(2)/2) / 8.602) = 4.715 degrees:
    // all five are held. Planted: mouth's tip straight up, (0, -8), 90 - 36.869898 = 53.130102 degrees off, past the
    // 5.07 degrees rounding allows at 8 px: not held, and the line says so by name.
    const tipAll = (mouthTip: [number, number]): Record<string, unknown> => {
      const c = faceConfig();
      const tips: Record<string, [number, number]> = { eye_r: [28, 22], eye_l: [44, 10], brow_r: [25, 16], brow_l: [41, 4], mouth: mouthTip };
      for (const b of c.bones as Array<{ name?: string; tip?: [number, number] }>) if (b.name !== undefined && b.name in tips) b.tip = tips[b.name];
      return c;
    };
    const allTipped = buildRig(parseConfig(tipAll([41, 33])), faceParts(), faceImages());
    const offTipped = buildRig(parseConfig(tipAll([34, 30])), faceParts(), faceImages());
    const tipEntry = allTipped.rig.invariants?.axes ?? [];
    const mouthGap = FACE_EXPECT.degrees - (Math.atan2(5, 7) * 180) / Math.PI;
    const tipsGreen = a51(gate('tips', allTipped.rig, allTipped.motion));
    const tipTurned = JSON.parse(JSON.stringify(allTipped.rig)) as RigSpec;
    const eyeR = tipTurned.bones.find((b) => b.name === 'eye_r') as RigSpec['bones'][number];
    eyeR.rotation = pyRound((eyeR.rotation ?? 0) + 5, 6);
    const tipsOff = a51(gate('tips-off', tipTurned, allTipped.motion));
    const offLineText = faceAxisLine(offTipped.faceAxis);
    say(
      'RG85_FACE_BONES_WITH_THEIR_OWN_TIPS_ON_THE_EYE_LINE_ARE_HELD_AND_A_TIP_OFF_IT_IS_NAMED',
      allTipped.faceAxis.turned.length === 0 &&
        allTipped.faceAxis.axis === null &&
        tipEntry.length === 1 &&
        tipEntry[0].name === FACE_TIPS_AXIS_NAME &&
        JSON.stringify(tipEntry[0].through) === JSON.stringify(['eye_r', 'eye_l']) &&
        JSON.stringify([...tipEntry[0].bones].sort()) === JSON.stringify([...FACE].sort()) &&
        tipEntry[0].tolerance > mouthGap &&
        tipEntry[0].tolerance < mouthGap + 3e-6 &&
        Math.abs((tipRoundingBound(Math.sqrt(74)) as number) - 4.715) < 5e-4 &&
        tipsGreen.length === 1 &&
        tipsGreen[0] === 'PASS  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS' &&
        tipsOff.some((l) => l.startsWith(`FAIL  A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS: axis "${FACE_TIPS_AXIS_NAME}"`) && l.includes('bone "eye_r"')) &&
        JSON.stringify(offTipped.rig.invariants?.axes?.[0]?.bones ?? []) === JSON.stringify(['eye_r', 'eye_l', 'brow_r', 'brow_l']) &&
        offTipped.faceAxis.tipOff.length === 1 &&
        offTipped.faceAxis.tipOff[0].startsWith("mouth's tip points 53.130102 degrees off the line through eye_r and eye_l") &&
        offLineText.includes(offTipped.faceAxis.tipOff[0]),
      `all five tipped: ${JSON.stringify(tipEntry)} (mouth by hand ${pyRound(mouthGap, 6)} off); rigc: ${tipsGreen.join(' | ') || 'no A51 line'}; planted, eye_r turned 5 degrees off its tip: ${tipsOff.join(' | ') || 'no A51 line'}; mouth's tip straight up: ${offLineText.trim()}`,
      "issue #258: when every face bone carried its own tip (the 1.6.0 workaround) no axes entry was written and nothing said so — a green build with the face unguarded. A tip written in whole pixels can sit at most asin((sqrt(2)/2) / length) off the line it stands for, so a tip within that is held in an entry of its own with a measured tolerance, and one further off is the author's own axis, named with its gap and the bound",
    );

    // Issue #250: head_up. On the fixture head stands at (32, 50) and the eye midpoint at (28, 22); in Spine's axes
    // the midpoint is (-4, 28) from head. The up axis is 36.869898 + 90 = 126.869898 degrees, unit (-0.6, 0.8), so the
    // midpoint lies -4 * -0.6 + 28 * 0.8 = 24.8 px along it. head is unturned, so head_up's local rotation is its world
    // one. Planted: head moved to (32, 10), above the eyes, (-4, -12) from head, 2.4 - 9.6 = -7.2 px of reach: no head_up, and the line says why; a config
    // bone named head_up is refused by name.
    const upOf = (rr: RigOutput): RigSpec['bones'][number] | undefined => rr.rig.bones.find((b) => b.name === HEAD_UP_BONE);
    const headUp = upOf(r);
    const headAbove = faceConfig();
    (headAbove.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'head')!.at = [32, 10];
    const above = buildRig(parseConfig(headAbove), faceParts(), faceImages());
    const named = faceConfig();
    (named.bones as unknown[]).push({ name: HEAD_UP_BONE, parent: 'head', at: [32, 40] });
    const clash = refusals(() => buildRig(parseConfig(named), faceParts(), faceImages()));
    say(
      'RG86_HEAD_UP_POINTS_ALONG_THE_FACES_UP_AXIS_AS_FAR_AS_THE_EYE_MIDPOINT_AND_HEAD_KEEPS_ITS_FRAME',
      headUp !== undefined &&
        headUp.parent === 'head' &&
        headUp.x === 0 &&
        headUp.y === 0 &&
        Math.abs((headUp.rotation ?? 0) - (FACE_EXPECT.degrees + 90)) <= 1e-6 &&
        headUp.length === 24.8 &&
        r.rig.bones.find((b) => b.name === 'head')?.rotation === undefined &&
        r.rig.bones[r.rig.bones.length - 1].name === HEAD_UP_BONE &&
        !r.rig.slots.some((sl) => sl.bone === HEAD_UP_BONE) &&
        upOf(above) === undefined &&
        (above.faceAxis.headUpNone ?? '').includes('lies 7.2 px below head') &&
        faceAxisLine(above.faceAxis).includes('no head_up:') &&
        clash?.problems.some((q) => q.code === 'RIG_HEAD_UP_NAME_FREE') === true,
      `head_up ${JSON.stringify(headUp ?? null)} (by hand rotation 126.869898, length 24.8); head ${JSON.stringify(r.rig.bones.find((b) => b.name === 'head'))}; head above the eyes: ${above.faceAxis.headUpNone ?? 'written'}; a config head_up: ${codes(clash)}`,
      "issue #250: the face's frame rides a slotless bone under head, at head's origin, along the eye line + 90 and as long as the eye midpoint lies along it, so head keeps its frame and no key on or under it changes meaning; a head above the eyes has no length toward the crown and is said, not guessed",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
