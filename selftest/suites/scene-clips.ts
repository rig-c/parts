import { poseRawAnimation } from '@rig-c/core/core';
import { COMPOSE_RUN_FILE } from '../../src/runstamp.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rigcRunnerAt } from '../../src/check.ts';
import { PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { rigJsonText } from '../../src/rig.ts';
import { composeFromFiles, SCENE_REPORT_FILE, unprefixedNames } from '../../src/scene.ts';
import {
  mergeSceneAnimations, readSceneAnimations, sceneClipLoopProblems, scenePoseState, sceneKeyedModel,
} from '../../src/sceneclips.ts';
import { compareSceneBytes } from '../../scripts/scene_parity.ts';
import { sceneClip, sceneOutputFiles, sceneText, writeSceneBuild, writeSceneClipBuild } from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';

export function runSceneClipControls(
  { scene, two, compose, has, dir, legacyOut, say }: {
    scene: (body: Record<string, unknown>) => string;
    two: (over?: Record<string, unknown>) => Record<string, unknown>;
    compose: (body: Record<string, unknown>, req?: string) => { ok: ReturnType<typeof composeFromFiles> | null; err: PartsError | null };
    has: (err: PartsError | null, code: string, text?: string) => boolean;
    dir: string;
    legacyOut: string;
    say: FixtureCaseReporter;
  },
  { ROOT, checkBarIs, checkBarOutcomes, codes, isDriveRecord, readJsonFile, refusals, runCli, spawnRigc, suiteRigc }: SceneSuiteDependencies,
): void {
    {
      const rig: Parameters<typeof mergeSceneAnimations>[0] = {
        spec: 'rigc-rig/1', name: 'slider-order', images: 'images', skeleton: { x: 0, y: 0, width: 1, height: 1 },
        bones: [], slots: [], skins: { default: {} },
        constraints: [
          { type: 'slider', name: 'wide', bone: 'dial', property: 'rotate', max: 2 },
          { type: 'slider', name: 'unrelated', bone: 'other', property: 'rotate', max: 0 },
          { type: 'slider', name: 'narrow', bone: 'dial', property: 'rotate', max: 1 },
        ],
      };
      const check = (v: number) => {
        const motion: Parameters<typeof mergeSceneAnimations>[1] = {
          spec: 'rigc-motion/1', archetype: 'scene', cut: 'scene', easings: {}, groups: { dials: ['dial'] },
          animations: { idle: { duration: 2, loop: true, note: 'fixture', tracks: [] } },
        };
        const clips = readSceneAnimations({ take: { duration: 2, tracks: [
          { group: 'dials', property: 'rotate', keys: [{ t: 0, v: { dial: [v] } }] },
        ] } }, 'synthetic slider order');
        return refusals(() => mergeSceneAnimations(rig, motion, clips));
      };
      const green = check(1), red = check(3);
      const expected = [
        'SCENE_DIAL_KEY_RANGE: scene.animations.take bone "dial" slider "wide" key t=0 — value 3 is outside declared range [0, 2]',
        'SCENE_DIAL_KEY_RANGE: scene.animations.take bone "dial" slider "narrow" key t=0 — value 3 is outside declared range [0, 1]',
      ];
      const found = red?.problems.map(problemLine);
      say('SC1874_SLIDERS_ON_ONE_BONE_REFUSE_IN_CONSTRAINT_ORDER',
        green === null && JSON.stringify(found) === JSON.stringify(expected),
        `at shared bound ${codes(green)}; beyond both bounds ${found?.join(' | ')}`,
        'a grouped key is checked against every matching slider in authored order and skips unrelated inputs');
    }
    {
      const why = 'issue #1346: declared final names, additive idle, Core refusals and posed endpoint closure before emission';
      writeSceneClipBuild(join(dir, 'clip-character'));
      writeSceneClipBuild(join(dir, 'custom-clip-character'), 'torso_control');
      const body = (animations?: Record<string, unknown>, build = 'clip-character') => two({
        canvas: { width: 100, height: 60 },
        characters: [{ id: 'a', build, offset: [0, 0] }], order: ['a'],
        ...(animations === undefined ? {} : { animations }),
      });
      const authored = sceneClip(2);
      const baselineResult = compose(body());
      const extendedResult = compose(body({ idle: authored }));
      const separateResult = compose(body({ take: sceneClip(4) }));
      const baseline = baselineResult.ok, extended = extendedResult.ok, separate = separateResult.ok;
      const diagnosis = (result: ReturnType<typeof compose>): string => result.err === null ? `composed=${result.ok !== null}` : result.err.problems.map(problemLine).join(' | ');
      const cliDiagnosis = (result: { status: number; out: string }): string => `exit ${result.status}; ${result.out.split('\n').filter(line => /FAIL|refused|stopped/.test(line)).join(' | ') || 'no refusal line'}`;
      const out = join(dir, 'scene-clips-out');
      // Real Core gate and packed model; keep both the idle extension and separate-duration clip.
      const green = runCli(['compose', '--scene', scene(body({ idle: authored, take: sceneClip(4) })), '--out', out]);
      const modelFile = join(out, 'check', 'build', 'skeleton.model.json');
      const modelText = existsSync(modelFile) ? readFileSync(modelFile, 'utf8') : null;
      const posed = modelText === null ? [] : poseRawAnimation(sceneKeyedModel(modelText).doc, 'take', [2, 2]);
      const bone = (i: number, name: string) => posed[i]?.bones.find(b => b.name === name);
      const angle = (i: number, name: string) => {
        const b = bone(i, name); return b === undefined ? NaN : Math.atan2(b.c, b.a) * 180 / Math.PI;
      };
      const close = (a: number, b: number) => Math.abs(a - b) < 0.00001;
      say('SC76_SCENE_KEYS_POSE_PLATE_AND_GENERATED_DIALS_AT_START_TURNAROUND_RETURN',
        green.status === 0 && posed.length === 3 && [0, 1, 2].every(i =>
          close(bone(i, 'plate')?.worldX ?? NaN, [-3, 3, -3][i]) &&
          close(angle(i, 'a:yaw_dial'), [-4, 4, -4][i]) && close(angle(i, 'a:body_yaw_dial'), [-2, 2, -2][i])) &&
          posed.map(p => p.animationTime).join(',') === '0,2,4',
        `compose ${cliDiagnosis(green)}; baseline ${diagnosis(baselineResult)}; extended ${diagnosis(extendedResult)}; separate ${diagnosis(separateResult)}; samples ${posed.map(p => p.animationTime)}; plate ${posed.map((_, i) => bone(i, 'plate')?.worldX)}; yaw ${posed.map((_, i) => angle(i, 'a:yaw_dial'))}; body ${posed.map((_, i) => angle(i, 'a:body_yaw_dial'))}`, why);
      const baseIdle = baseline?.motion.animations.idle as unknown as { tracks: unknown[]; deform?: unknown } | undefined;
      const addedIdle = extended?.motion.animations.idle as unknown as { tracks: unknown[]; deform?: unknown } | undefined;
      say('SC77_IDLE_APPENDS_WITHOUT_CHANGING_CHARACTER_TRACKS_DEFORMS_OR_PHYSICS',
        baseline !== null && extended !== null && baseIdle !== undefined && addedIdle !== undefined &&
          JSON.stringify(addedIdle.tracks.slice(0, baseIdle.tracks.length)) === JSON.stringify(baseIdle.tracks) &&
          addedIdle.tracks.length === baseIdle.tracks.length + authored.tracks.length &&
          JSON.stringify(addedIdle.deform) === JSON.stringify(baseIdle.deform) && baseIdle.deform !== undefined &&
          rigJsonText(baseline.rig) === rigJsonText(extended.rig) && (extended.rig.constraints ?? []).some(c => c.type === 'physics'),
        `original tracks ${baseIdle?.tracks.length}; extended ${addedIdle?.tracks.length}; deforms ${baseIdle?.deform !== undefined}; physics ${(extended?.rig.constraints ?? []).filter(c => c.type === 'physics').length}; baseline ${diagnosis(baselineResult)}; extended ${diagnosis(extendedResult)}`, why);
      say('SC78_NEW_SCENE_CLIP_KEEPS_ITS_OWN_DURATION_AND_CHARACTER_IDLE',
        baseline !== null && separate !== null && rigJsonText(separate.motion.animations.idle) === rigJsonText(baseline.motion.animations.idle) &&
          (separate.motion.animations.take as { duration: number }).duration === 4 && separate.motion.animations.idle.duration === 2 &&
          modelText !== null && sceneClipLoopProblems(modelText, { take: sceneClip(4) }).length === 0 &&
          posed.length === 3 && scenePoseState(posed[0]) === scenePoseState(posed[2]),
        `idle ${separate?.motion.animations.idle.duration}; take ${(separate?.motion.animations.take as { duration?: number } | undefined)?.duration}; posed endpoints ${posed.length === 3 && scenePoseState(posed[0]) === scenePoseState(posed[2])}`, why);
      const runRed = (key: string, animations: Record<string, unknown>, build?: string, flags: string[] = []) => {
        const target = join(dir, `clip-red-${key}`);
        const run = runCli(['compose', '--scene', scene(body(animations, build)), '--out', target, ...flags]);
        return { ...run, empty: !existsSync(join(target, 'rig')) && !existsSync(join(target, SCENE_REPORT_FILE)) };
      };
      const nonclosing = sceneClip(2); nonclosing.tracks[0].keys[2].v = [1, 0];
      const badIdle = runRed('idle-loop', { idle: nonclosing }, undefined, ['--loop-seam-bar', '255,0', '--loop-seam-cap', '2']);
      const badTake = runRed('take-loop', { take: nonclosing });
      say('SC79_BOTH_SCENE_CLIP_FORMS_REFUSE_NONCLOSING_POSED_ENDPOINTS_BEFORE_EMIT',
        [badIdle, badTake].every(r => r.status === 1 && r.empty && r.out.includes('SCENE_ANIMATION_LOOP_CLOSES')) && green.status === 0,
        `idle ${cliDiagnosis(badIdle)}/${badIdle.empty}; take ${cliDiagnosis(badTake)}/${badTake.empty}; positive ${green.status}`, why);
      const absentDials = ['a:yaw_dial', 'a:pitch_dial', 'a:body_yaw_dial'].map((bone, i) => ({ bone,
        run: runRed(`absent-dial-${i}`, { take: { duration: 2, tracks: [{ bone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }] }] } }, 'plain'),
      }));
      const custom = compose(body({ take: sceneClip(2, 'a:torso_control') }, 'custom-clip-character'));
      const customOut = join(dir, 'custom-clip-out');
      const customRun = runCli(['compose', '--scene', scene(body({ take: sceneClip(2, 'a:torso_control') }, 'custom-clip-character')), '--out', customOut]);
      say('SC80_ABSENT_DIAL_USES_CORE_UNKNOWN_BONE_AND_NAMES_CHARACTER_CUSTOM_DIAL_RESOLVES',
        absentDials.every(({ bone, run }) => run.status === 1 && run.empty && run.out.includes('CE_COMPILE_ANIMATION_BONE_UNKNOWN') && run.out.includes(bone) && run.out.includes('character "a"')) && custom.err === null && customRun.status === 0,
        `absent ${absentDials.map(({ bone, run }) => `${bone}:${cliDiagnosis(run)}/${run.empty}`).join(', ')}; custom ${cliDiagnosis(customRun)}/${diagnosis(custom)}`, why);
      const limits = baseline?.rig.constraints?.filter(c => c.type === 'slider' && ['a:yaw_dial', 'a:pitch_dial', 'a:body_yaw_dial'].includes(String(c.bone))) ?? [];
      const rangePlants = limits.map(c => {
        const track = (v: number) => ({ duration: 2, tracks: [{ bone: c.bone, property: c.property, keys: [{ t: 0, v: [v] }, { t: 2, v: [v] }] }] });
        const low = compose(body({ take: track(c.from as number) })), high = compose(body({ take: track(c.max as number) }));
        const red = compose(body({ take: track((c.max as number) + 1) }));
        return low.err === null && high.err === null && has(red.err, 'SCENE_DIAL_KEY_RANGE', `value ${(c.max as number) + 1} is outside declared range [${String(c.from)}, ${String(c.max)}]`) && has(red.err, 'SCENE_DIAL_KEY_RANGE', String(c.bone));
      });
      say('SC81_EACH_GENERATED_DIAL_ACCEPTS_OWN_DECLARED_BOUNDS_AND_REFUSES_OUTSIDE_VALUES',
        limits.length === 3 && rangePlants.every(Boolean), `sliders ${limits.map(c => `${String(c.bone)}=[${String(c.from)},${String(c.max)}]`).join('; ')}; paired controls ${rangePlants}`, why);
      const missingRangeBuild = writeSceneBuild(join(dir, 'missing-range'), 'plain', { rig: r => {
        (r.bones as Array<Record<string, unknown>>).push({ name: 'dial', parent: 'root' });
        r.constraints = [{ type: 'slider', name: 'unbounded', bone: 'dial', property: 'rotate', animation: 'idle', from: -1 }];
      } });
      const missingRange = compose(body({ take: { duration: 2, tracks: [{ bone: 'a:dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }] }] } }, missingRangeBuild));
      say('SC82_UNREADABLE_SLIDER_RANGE_REFUSES_WITHOUT_INVENTING_LIMITS', has(missingRange.err, 'SCENE_DIAL_RANGE_DECLARED', 'max undefined') && rangePlants.every(Boolean), codes(missingRange.err), why);
      const defaultedRangeBuild = writeSceneBuild(join(dir, 'defaulted-dial-range'), 'plain', { rig: r => {
        (r.bones as Array<Record<string, unknown>>).push({ name: 'dial', parent: 'root' });
        r.constraints = [{ type: 'slider', name: 'bounded', bone: 'dial', property: 'rotate', animation: 'idle', max: 1 }];
      } });
      const keyedRange = (middle: number) => compose(body({ take: { duration: 2, tracks: [{ bone: 'a:dial', property: 'rotate',
        keys: [{ t: 0, v: [0] }, { t: 1, v: [middle] }, { t: 2, v: [0] }] }] } }, defaultedRangeBuild));
      const atBounds = keyedRange(1), belowDefault = keyedRange(-1);
      say('SC1627_SCENE_DIAL_KEYS_ACCEPT_DEFAULTED_FROM_AND_EXPLICIT_MAX',
        atBounds.ok !== null && has(belowDefault.err, 'SCENE_DIAL_KEY_RANGE', 'value -1 is outside declared range [0, 1]'),
        `endpoint keys ${diagnosis(atBounds)}; below zero ${diagnosis(belowDefault)}`, 'issue #1627');
      const duplicate = sceneClip(2); duplicate.tracks.push(structuredClone(duplicate.tracks[0]));
      const duplicateRun = runRed('duplicate', { take: duplicate });
      // The producer may key a control parent rather than the mesh bone itself.
      // Duplicate its actual imported property claim, including the final target name.
      const collision = { duration: authored.duration, tracks: baseIdle === undefined ? [] : structuredClone(baseIdle.tracks.slice(0, 1)) };
      const idleCollision = runRed('idle-collision', { idle: collision });
      say('SC83_DUPLICATE_AND_IMPORTED_IDLE_PROPERTY_COLLISIONS_KEEP_CORE_CODE',
        collision.tracks.length === 1 && [duplicateRun, idleCollision].every(r => r.status === 1 && r.empty && r.out.includes('CE_COMPILE_ANIMATION_TRACK_DUPLICATE')) && green.status === 0,
        `duplicate ${cliDiagnosis(duplicateRun)}; imported track ${JSON.stringify(collision.tracks[0])}; idle collision ${cliDiagnosis(idleCollision)}; green ${green.status}`, why);
      const badTime = sceneClip(2); badTime.tracks[0].keys[1].t = 3;
      const timeRun = runRed('bad-time', { take: badTime });
      const duration = compose(body({ idle: sceneClip(4) }));
      say('SC84_BAD_TIMES_USE_CORE_REFUSAL_IDLE_DURATION_MISMATCH_NEVER_RETIMES',
        timeRun.status === 1 && timeRun.empty && timeRun.out.includes('CE_COMPILE_KEY_AFTER_DURATION') && has(duration.err, 'SCENE_DURATION_AGREES', 'is 4; composed idle declares 2') && extended !== null,
        `bad time ${cliDiagnosis(timeRun)}; mismatch ${diagnosis(duration)}; positive idle ${extended !== null}`, why);
      writeSceneBuild(join(dir, 'unknown-animation'), 'plain', { rig: r => {
        r.constraints = [{ type: 'slider', name: 'test_slider', animation: 'ghost_animation', bone: 'body', property: 'rotate', from: -1, max: 1 }];
      } });
      // The existing character admission also resolves this reference; Core's code is tested on the final rig below.
      const referenceRig = baseline === null ? null : structuredClone(baseline.rig);
      if (referenceRig !== null) (referenceRig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'ghost_animation';
      const referenceLines: string[] = [];
      if (baseline !== null && referenceRig !== null) {
        const ref = join(dir, 'reference-gate');
        mkdirSync(join(ref, 'images'), { recursive: true });
        for (const [name, bytes] of baseline.images) writeFileSync(join(ref, 'images', name), bytes);
        writeFileSync(join(ref, 'rig.json'), rigJsonText(referenceRig)); writeFileSync(join(ref, 'motion.json'), rigJsonText(baseline.motion));
        referenceLines.push(rigcRunnerAt(suiteRigc(), spawnRigc)(['build', '--rig', join(ref, 'rig.json'), '--motion', join(ref, 'motion.json'), '--out', join(ref, 'build'), '--profile', 'rig-play']).out);
      }
      const unknownReference = compose(body({ take: sceneClip(2) }, 'unknown-animation'));
      say('SC85_UNKNOWN_ANIMATION_REFERENCES_ARE_NAMED_WITH_POSITIVE_COMPANION',
        has(unknownReference.err, 'SCENE_NAME_RESOLVES', 'ghost_animation') && referenceLines.some(l => l.includes('CE_COMPILE_SLIDER_ANIMATION_UNKNOWN') && l.includes('ghost_animation')) && green.status === 0,
        `reader ${codes(unknownReference.err)}; Core ${referenceLines.some(l => l.includes('CE_COMPILE_SLIDER_ANIMATION_UNKNOWN'))}; green ${green.status}`, why);
      const invalid = [
        { take: { tracks: [] } }, { take: { duration: 2 } },
        { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate' }] } },
        { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate', keys: [{ v: [0, 0] }] }] } },
      ].map(animations => compose(body(animations)));
      const invalidFields = ['animations."take".duration', 'animations."take".tracks', 'animations."take".tracks[0].keys', 'animations."take".tracks[0].keys[0].t'];
      const missingValue = runRed('missing-value', { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate', keys: [{ t: 0 }, { t: 2, v: [0, 0] }] }] } });
      say('SC86_MISSING_DURATION_KEYS_VALUES_AND_TIMES_ARE_CORE_NAMED_REFUSALS',
        invalid.every((r, i) => r.err !== null && r.err.problems.some(p => p.code === 'CE_MOTION_FIELD_SHAPE' && p.detail.includes(invalidFields[i]))) && missingValue.status === 1 && missingValue.empty && missingValue.out.includes('CE_COMPILE_TIMELINE_VALUE_CHANNEL_COUNT') && separate !== null,
        invalid.map(diagnosis).join('; ') + `; missing value ${cliDiagnosis(missingValue)}; positive separate ${separate !== null}`, why);
      const legacyPath = scene(body());
      const first = runCli(['compose', '--scene', legacyPath, '--out', legacyOut]);

      const files = sceneOutputFiles(legacyOut).filter(p => p !== COMPOSE_RUN_FILE);
      const firstBytes = new Map(files.map(p => [p, readFileSync(join(legacyOut, p))]));
      writeFileSync(legacyPath, sceneText(body({})));
      const again = runCli(['compose', '--scene', legacyPath, '--out', legacyOut]);
      const parity = compareSceneBytes(firstBytes, new Map(sceneOutputFiles(legacyOut).filter(p => p !== COMPOSE_RUN_FILE).map(p => [p, readFileSync(join(legacyOut, p))])));
      say('SC87_ABSENT_DECLARATION_RETAINS_SAME_PATH_OUTPUT_BYTES_AND_PREFIX_AUDIT',
        first.status === 0 && again.status === 0 && files.length > 0 && parity.stableEqual && extended !== null &&
          unprefixedNames(extended.rig, extended.motion, ['a'], true, [], ['idle']).length === 0 &&
          separate !== null && unprefixedNames(separate.rig, separate.motion, ['a'], true, [], ['take']).length === 0,
        `legacy ${cliDiagnosis(first)} / ${cliDiagnosis(again)}; baseline ${diagnosis(baselineResult)}; files ${files.length}; raw equal ${parity.rawEqual}; stable equal ${parity.stableEqual}; differences ${JSON.stringify(parity.differences)}`, why);
      const importedCollision = compose(body({ 'a:turn': sceneClip(2) }));
      say('SC88_SCENE_CLIP_CANNOT_REPLACE_IMPORTED_ANIMATION',
        has(importedCollision.err, 'SCENE_ANIMATION_NAME_FREE', 'a:turn') && separate !== null,
        `imported collision ${diagnosis(importedCollision)}; separate companion ${diagnosis(separateResult)}`, why);
      const delayed = { duration: 2, loop: false, tracks: [{ bone: 'plate', property: 'translatex', keys: [{ t: 0.5, v: [3] }, { t: 2, v: [3] }] }] };
      const delayedRun = runRed('delayed-start', { take: delayed });
      say('SC89_CLOSURE_READS_POSES_BEFORE_FIRST_KEY_AND_LOOP_FALSE_DOES_NOT_BYPASS',
        delayedRun.status === 1 && delayedRun.empty && delayedRun.out.includes('SCENE_ANIMATION_LOOP_CLOSES') && green.status === 0,
        `equal raw key values; delayed-start ${cliDiagnosis(delayedRun)}; no emission ${delayedRun.empty}; positive ${green.status}`, why);
      const authoringClips = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const stabilityClips = readFileSync(join(ROOT, 'docs/STABILITY.md'), 'utf8');
      say('SC90_AUTHORING_AND_STABILITY_PROMISE_GENERATED_NAMES_WITH_MAJOR_RENAME',
        [authoringClips, stabilityClips].every(text => ['<id>:yaw_dial', '<id>:pitch_dial', '<id>:<turn.body.slider>', '<id>:body_yaw_dial', 'SCENE_DIAL_KEY_RANGE', 'SCENE_ANIMATION_LOOP_CLOSES'].every(token => text.includes(token)) && /renaming[\s\S]{0,60}major/.test(text)),
        'both feature rows describe final names, declared bounds and posed closure', why);
      const unreadable = modelText === null ? [] : sceneClipLoopProblems(modelText, { absent_animation: sceneClip(2) });
      say('SC91_UNREADABLE_CORE_POSE_REFUSES_BY_NAME_WITH_READABLE_COMPANION',
        unreadable.some(p => p.code === 'SCENE_ANIMATION_POSE_READABLE' && p.detail.includes('absent_animation')) &&
          modelText !== null && sceneClipLoopProblems(modelText, { take: sceneClip(4) }).length === 0,
        `unreadable ${unreadable.map(p => p.code).join(',')}; readable model ${modelText !== null}`, why);
      const idlePoses = modelText === null ? [] : poseRawAnimation(sceneKeyedModel(modelText).doc, 'idle', [1, 1]);
      const idleBone = (i: number, name: string) => idlePoses[i]?.bones.find(b => b.name === name);
      const idleAngle = (i: number, name: string) => {
        const b = idleBone(i, name); return b === undefined ? NaN : Math.atan2(b.c, b.a) * 180 / Math.PI;
      };
      say('SC92_EXTENDED_IDLE_POSES_MATCH_AUTHORED_PLATE_AND_DIAL_KEYS',
        idlePoses.length === 3 && [0, 1, 2].every(i =>
          close(idleBone(i, 'plate')?.worldX ?? NaN, [-3, 3, -3][i]) &&
          close(idleAngle(i, 'a:yaw_dial'), [-4, 4, -4][i]) && close(idleAngle(i, 'a:body_yaw_dial'), [-2, 2, -2][i])) &&
          idlePoses.map(p => p.animationTime).join(',') === '0,1,2',
        `idle samples ${idlePoses.map(p => p.animationTime)}; authored duration ${authored.duration}`, why);
      const deriveDial = (withValue: boolean) => ({ duration: 2, tracks: [{ bone: 'a:yaw_dial', property: 'rotate', keys: [0, 2].map(t => ({
        t, ...(withValue ? { v: [0] } : {}), derive: { kind: 'yaw', degrees: 90, depth: 100 },
      })) }] });
      const derivedDials = [false, true].map(withValue => compose(body({ take: deriveDial(withValue) })));
      say('SC93_DIAL_DERIVE_IS_NAMED_UNSUPPORTED_EVEN_WITH_IN_RANGE_RAW_VALUE',
        derivedDials.every(r => has(r.err, 'SCENE_DIAL_KEY_DECLARED', 'a:yaw_dial') && has(r.err, 'SCENE_DIAL_KEY_DECLARED', 'explicit numeric v')) && separate !== null,
        `derive alone / derive plus v: ${derivedDials.map(r => codes(r.err)).join('; ')}; numeric companion ${separate !== null}`, why);
      const groupedDial = (value: number, derive = false) => {
        if (baseline === null) return null;
        const candidate = structuredClone(baseline);
        candidate.motion.groups['a:scene_dials'] = ['a:yaw_dial'];
        return refusals(() => mergeSceneAnimations(candidate.rig, candidate.motion, readSceneAnimations({ take: { duration: 2, tracks: [{
          group: 'a:scene_dials', property: 'rotate', keys: [0, 2].map(t => ({ t, v: { 'a:yaw_dial': [value] },
            ...(derive ? { derive: { kind: 'yaw', degrees: 90, depth: { 'a:yaw_dial': 100 } } } : {}),
          })),
        }] } }, 'synthetic scene')));
      };
      const yawBounds = limits.find(c => c.bone === 'a:yaw_dial');
      const groupRed = yawBounds === undefined ? null : groupedDial((yawBounds.max as number) + 1);
      const groupGreen = yawBounds === undefined ? null : groupedDial(yawBounds.max as number);
      say('SC94_KNOWN_DIAL_GROUP_CHECKS_MEMBER_RANGE_AND_REFUSES_DERIVE_WITH_POSITIVE',
        baseline !== null && yawBounds !== undefined && groupGreen === null && has(groupRed, 'SCENE_DIAL_KEY_RANGE', 'a:yaw_dial') &&
          has(groupedDial(0, true), 'SCENE_DIAL_KEY_DECLARED', 'a:yaw_dial'),
        `group range ${codes(groupRed)}; numeric ${codes(groupGreen)}; derived ${codes(groupedDial(0, true))}`, why);

      const groupMisses = ['constructor', 'toString', '__proto__', 'absent_group'].map(group => ({ group, result: compose(body({ take: { duration: 2, tracks: [{
        group, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }],
      }] } })) }));
      say('SC95_INHERITED_AND_UNKNOWN_GROUP_NAMES_REFUSE_WITH_CORE_CODE',
        groupMisses.every(({ group, result }) => group === 'absent_group'
          ? has(result.err, 'CE_COMPILE_ANIMATION_GROUP_UNKNOWN', `unknown group "${group}"`)
          : has(result.err, 'CE_MOTION_FIELD_SHAPE')) &&
          baseline !== null && groupGreen === null,
        `misses ${groupMisses.map(({ group, result }) => `${group}:${codes(result.err)}`).join('; ')}; own group numeric ${codes(groupGreen)}`, why);
      const channels = [
        ['rotate', 'rotate', 0, 1], ['x', 'translatex', 0, 1], ['x', 'translate', 0, 2],
        ['y', 'translatey', 0, 1], ['y', 'translate', 1, 2],
        ['scaleX', 'scalex', 0, 1], ['scaleX', 'scale', 0, 2],
        ['scaleY', 'scaley', 0, 1], ['scaleY', 'scale', 1, 2],
        ['shearY', 'sheary', 0, 1], ['shearY', 'shear', 1, 2],
      ] as const;
      const channelReadings = channels.map(([source, property, channel, width]) => {
        const probe = (value: number, derive = false) => {
          if (baseline === null) return null;
          const candidate = structuredClone(baseline);
          candidate.rig.constraints ??= [];
          candidate.rig.constraints.push({ type: 'slider', name: 'a:range_probe', bone: 'a:yaw_dial', property: source, from: -2, max: 2, animation: 'a:turn', local: true });
          const values = Array.from({ length: width }, (_, i) => i === channel ? value : 99);
          return refusals(() => mergeSceneAnimations(candidate.rig, candidate.motion, readSceneAnimations({ take: { duration: 2, tracks: [{
            bone: 'a:yaw_dial', property, keys: [0, 2].map(t => ({ t, v: values, ...(derive ? { derive: { kind: 'yaw', degrees: 90, depth: 100 } } : {}) })),
          }] } }, 'synthetic scene')));
        };
        const low = probe(-2), high = probe(2), below = probe(-3), above = probe(3), derived = probe(0, true);
        return { source, property, channel, ok: baseline !== null && low === null && high === null &&
          has(below, 'SCENE_DIAL_KEY_RANGE', 'value -3 is outside declared range [-2, 2]') &&
          has(above, 'SCENE_DIAL_KEY_RANGE', 'value 3 is outside declared range [-2, 2]') &&
          has(derived, 'SCENE_DIAL_KEY_DECLARED', 'a:range_probe') };
      });
      say('SC96_ALL_SLIDER_INPUT_CHANNELS_CHECK_OWN_BOUNDS_AND_REFUSE_DERIVE',
        channelReadings.every(r => r.ok), channelReadings.map(r => `${r.source}/${r.property}[${r.channel}]:${r.ok}`).join('; '), why);
      let emptyClips: ReturnType<typeof readSceneAnimations> | undefined;
      let numericClips: ReturnType<typeof readSceneAnimations> | undefined;
      const emptyWrapper = refusals(() => { emptyClips = readSceneAnimations({}, 'empty scene'); });
      const numericWrapper = refusals(() => { numericClips = readSceneAnimations({ take: sceneClip(2) }, 'numeric scene'); });
      const missingDurationWrapper = refusals(() => readSceneAnimations({ take: { tracks: [] } }, 'missing-duration scene'));
      say('SC101_SCENE_WRAPPER_SUPPLIES_CORE_TABLES_AND_MISSING_DURATION_NAMES_ITS_OWN_FIELD',
        emptyWrapper === null && emptyClips !== undefined && Object.keys(emptyClips).length === 0 && numericWrapper === null && numericClips?.take.duration === 2 &&
          missingDurationWrapper !== null && missingDurationWrapper.problems.some(p => p.code === 'CE_MOTION_FIELD_SHAPE' && p.detail.includes('animations."take".duration') && !p.detail.includes('`easings`')),
        `empty ${codes(emptyWrapper)}; numeric ${codes(numericWrapper)}; missing duration ${missingDurationWrapper?.problems.map(problemLine).join(' | ')}`, why);
      const badNarrowDir = writeSceneClipBuild(join(dir, 'bad-narrowing'));
      const badNarrowMotionPath = join(badNarrowDir, 'rig', 'motion.json');
      const badNarrowMotion = JSON.parse(readFileSync(badNarrowMotionPath, 'utf8')) as { animations: Record<string, { deform: Array<{ keys: Array<{ t: number; vertices?: number[]; transform?: { kind: string; degrees: number; depth: boolean; narrowing: unknown } }> }> }> };
      const idleDeform = badNarrowMotion.animations.idle.deform[0];
      const originalDeform = badNarrowMotion.animations.turn.deform[0];
      const retainedOffsets = idleDeform.keys[1].vertices;
      const authoredDeform = retainedOffsets !== undefined && retainedOffsets.some(value => value !== 0) &&
        originalDeform.keys.some(key => JSON.stringify(key.vertices) === JSON.stringify(retainedOffsets)) &&
        [idleDeform.keys[0], idleDeform.keys[2]].every(key => Object.keys(key).length === 1 && key.transform === undefined);
      idleDeform.keys[0].transform = { kind: 'yaw', degrees: 0, depth: true, narrowing: 0 };
      writeFileSync(badNarrowMotionPath, rigJsonText(badNarrowMotion));
      const badNarrow = compose(body(undefined, badNarrowDir));
      say('SC102_CLIP_FIXTURE_RETAINS_AUTHORED_OFFSETS_AND_PLANTED_NARROWING_NUMBER_IS_FULLY_NAMED',
        authoredDeform && baselineResult.err === null && baseline !== null && green.status === 0 && has(badNarrow.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json animations.idle.deform[0].keys[0].transform.narrowing') &&
          has(badNarrow.err, 'SCENE_BUILD_FIELD_KNOWN', 'is 0; a boolean is required'),
        `authored offsets ${authoredDeform}; positive baseline ${diagnosis(baselineResult)}; positive gate ${cliDiagnosis(green)}; numeric plant ${diagnosis(badNarrow)}`, why);
      const parityBytes = (start: string, finish: string, digest = 'synthetic') => new Map([
        ['rig/rig.json', new TextEncoder().encode('{"stable":true}')],
        ['check/build/run.json', new TextEncoder().encode(JSON.stringify({ started_at: start, finished_at: finish, inputs: [{ sha256: digest }] }))],
      ]);
      const firstClock = parityBytes('2000-01-01T00:00:00.000Z', '2000-01-01T00:00:01.000Z');
      const nextClock = parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z');
      const clockComparison = compareSceneBytes(firstClock, nextClock);
      const changedDigest = compareSceneBytes(firstClock, parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z', 'changed'));
      const changedRig = new Map(nextClock); changedRig.set('rig/rig.json', new TextEncoder().encode('{"stable":false}'));
      const missingRig = new Map(nextClock); missingRig.delete('rig/rig.json');
      // The same field names in another run.json remain ordinary output bytes.
      const otherClockBefore = new Map(firstClock), otherClockAfter = new Map(firstClock);
      otherClockBefore.set('check/run.json', new TextEncoder().encode(JSON.stringify({ started_at: '2000-01-01T00:00:00.000Z', finished_at: '2000-01-01T00:00:01.000Z' })));
      otherClockAfter.set('check/run.json', new TextEncoder().encode(JSON.stringify({ started_at: '2000-01-01T00:00:02.000Z', finished_at: '2000-01-01T00:00:03.000Z' })));
      const otherFileClock = compareSceneBytes(otherClockBefore, otherClockAfter);
      const windowsPaths = (files: ReadonlyMap<string, Uint8Array>) => new Map([...files].map(([path, bytes]) => [path.replaceAll('/', '\\'), bytes]));
      const windowsClock = compareSceneBytes(windowsPaths(firstClock), windowsPaths(nextClock));
      const windowsDigest = compareSceneBytes(windowsPaths(firstClock), windowsPaths(parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z', 'changed')));
      const windowsRig = compareSceneBytes(windowsPaths(firstClock), windowsPaths(changedRig));
      const windowsMissing = compareSceneBytes(windowsPaths(firstClock), windowsPaths(missingRig));
      const idleRenderPath = 'check/idle_frames/render-run.json';
      const renderBytes = (path: string, started_at: string, sha256 = 'synthetic', spec = 'rigc-run/2') => new Map([
        [path, Buffer.from(JSON.stringify({ spec, started_at, finished_at: started_at, outputs: [{ path: 'frames.json', sha256 }] }))],
      ]);
      const firstRender = renderBytes(idleRenderPath, '2000-01-01T00:00:00.000Z');
      const nextRender = renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z');
      const renderClock = compareSceneBytes(windowsPaths(firstRender), windowsPaths(nextRender));
      const renderPlants = [
        compareSceneBytes(firstRender, new Map()),
        compareSceneBytes(firstRender, renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z', 'changed')),
        compareSceneBytes(firstRender, renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z', 'synthetic', 'foreign/1')),
        compareSceneBytes(renderBytes('rig/render-run.json', '2000-01-01T00:00:00.000Z'), renderBytes('rig/render-run.json', '2000-01-01T00:00:01.000Z')),
      ];
      const outsideReceipt = ['check\\run.json', 'other\\check\\build\\run.json', '/check/build/run.json', 'check/build/../build/run.json'].map(path => {
        const before = new Map([[path, firstClock.get('check/build/run.json')!]]);
        const after = new Map([[path, nextClock.get('check/build/run.json')!]]);
        const comparison = compareSceneBytes(before, after);
        return !comparison.rawEqual && !comparison.stableEqual && comparison.differences.length === 1 && comparison.differences[0].path === path && !comparison.differences[0].clockOnly;
      });
      say('SC103_STABLE_PARITY_REPORTS_RAW_CLOCK_DIFFERENCES_AND_REFUSES_OTHER_CHANGES',
        !clockComparison.rawEqual && clockComparison.stableEqual && clockComparison.differences.length === 1 && clockComparison.differences[0].fields.join(',') === 'finished_at,started_at' &&
          !changedDigest.stableEqual && !compareSceneBytes(firstClock, changedRig).stableEqual && !compareSceneBytes(firstClock, missingRig).stableEqual &&
          !otherFileClock.rawEqual && !otherFileClock.stableEqual && otherFileClock.differences.length === 1 &&
          otherFileClock.differences[0].path === 'check/run.json' && !otherFileClock.differences[0].clockOnly &&
          !windowsClock.rawEqual && windowsClock.stableEqual && windowsClock.differences.length === 1 && windowsClock.differences[0].clockOnly &&
          windowsClock.differences[0].path === 'check\\build\\run.json' && windowsClock.differences[0].fields.join(',') === 'finished_at,started_at' &&
          !windowsDigest.rawEqual && !windowsDigest.stableEqual && !windowsRig.rawEqual && !windowsRig.stableEqual &&
          !windowsMissing.rawEqual && !windowsMissing.stableEqual && outsideReceipt.every(Boolean) &&
          !renderClock.rawEqual && renderClock.stableEqual && renderClock.differences[0]?.fields.join(',') === 'finished_at,started_at' &&
          renderPlants.every(result => !result.rawEqual && !result.stableEqual),
        `clock-only ${JSON.stringify(clockComparison)}; changed inputs accepted ${changedDigest.stableEqual}; other-file timestamps ${JSON.stringify(otherFileClock)}; Windows clocks ${JSON.stringify(windowsClock)}; Windows digest/rig/missing accepted ${[windowsDigest, windowsRig, windowsMissing].map(result => result.stableEqual)}; outside receipt refused ${outsideReceipt}; ` +
        `idle render clocks ${JSON.stringify(renderClock)}; missing, digest, spec and out-of-scope render plants accepted ${renderPlants.map(result => result.stableEqual)}`, why);


      // SC130..SC136: #1358 loop diagnostics; SC137..SC139 belong to the dial controls.
      {
        const why = 'issue #1358: exact endpoint equality, first differing object/channel, hand-computed values and geometry fallback';
        // Reuse the already gated synthetic scene. Only its throwaway take timeline changes;
        // With keyed y fixed at zero, plate world x equals its keyed x; no trigonometric cross-term enters.
        const probe = (patch: Record<string, unknown>) => {
          if (modelText === null) return { problems: [] as Problem[], poses: [] as ReturnType<typeof poseRawAnimation>, text: '' };
          const raw = JSON.parse(modelText) as { animations: Array<Record<string, unknown>> };
          const take = raw.animations.find(a => a.name === 'take');
          if (take === undefined) throw new Error('loop control requires the gated take animation');
          Object.assign(take, { duration: 2, bones: [], slots: [], attachments: [], drawOrder: [], events: [],
            constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, ...patch });
          const text = JSON.stringify(raw);
          return { problems: sceneClipLoopProblems(text, { take: sceneClip(2) }),
            poses: poseRawAnimation(sceneKeyedModel(text).doc, 'take', [2]), text };
        };
        const boneTrack = (name: string, x0: number, x1: number, y0 = 0, y1 = 0) => ({ name, timelines: [{ name: 'translate',
          keys: [{ time: 0, x: x0, y: y0 }, { time: 2, x: x1, y: y1 }] }] });
        const expected = (object: string, channel: string, start: string, end: string) =>
          `${object} channel ${channel}: start ${start} at t=0; end ${end} at t=2; tolerance 0 (exact equality)`;
        const names = (result: ReturnType<typeof probe>, detail: string): boolean => result.problems.length === 1 &&
          result.problems[0].code === 'SCENE_ANIMATION_LOOP_CLOSES' && result.problems[0].object === 'scene.animations.take' &&
          result.problems[0].detail.startsWith(`${detail}; identical posed endpoint values with physics omitted are required (physics omitted: `) &&
          result.problems[0].detail.endsWith('; physics-on frames not measured)');
        const summary = (result: ReturnType<typeof probe>) => result.problems.map(problemLine).join(' | ') || 'no refusal';
        const sameBonesAndSlots = (result: ReturnType<typeof probe>): boolean => result.poses.length === 2 &&
          JSON.stringify(result.poses[0].bones) === JSON.stringify(result.poses[1].bones) &&
          JSON.stringify(result.poses[0].slots) === JSON.stringify(result.poses[1].slots);
        const closed = probe({ bones: [boneTrack('plate', 2, 2)] });
        const x = probe({ bones: [boneTrack('plate', 2, 5)] });
        say('SC130_LOOP_NAMES_BONE_WORLD_X_START_END_AND_EXACT_TOLERANCE',
          names(x, expected('bone "plate"', 'worldX', '2', '5')) && closed.poses.length === 2 && closed.problems.length === 0,
          `${summary(x)}; equal endpoint companion ${summary(closed)}`, why);
        const negativeX = probe({ bones: [boneTrack('plate', -2, 7)] });
        say('SC131_LOOP_NAMES_WORLD_X_WITH_HAND_COMPUTED_NEGATIVE_START',
          names(negativeX, expected('bone "plate"', 'worldX', '-2', '7')) && closed.problems.length === 0,
          summary(negativeX), why);
        const alpha = probe({ slots: [{ name: 'plate', timelines: [{ name: 'alpha',
          keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }] });
        say('SC132_LOOP_NAMES_SLOT_ALPHA_WITH_HAND_COMPUTED_FRACTION',
          names(alpha, expected('slot "plate"', 'a', '1', '0.25')) && closed.poses.length === 2 && closed.problems.length === 0,
          summary(alpha), why);
        const attachment = probe({ slots: [{ name: 'plate', timelines: [{ name: 'attachment',
          keys: [{ time: 0, name: 'plate' }, { time: 2, name: null }] }] }] });
        say('SC133_LOOP_NAMES_SLOT_ATTACHMENT_AND_NULL_WITH_EXACT_EQUALITY',
          names(attachment, expected('slot "plate"', 'attachment', '"plate"', 'null')) && closed.poses.length === 2 && closed.problems.length === 0,
          summary(attachment), why);
        // Move the first slot one place: [plate, a:hair_back, ...] -> [a:hair_back, plate, ...].
        // No bone or slot channel changes; drawOrder must still refuse with its actual first cell.
        const order = probe({ drawOrder: [{ time: 0 }, { time: 2, offsets: [{ slot: 'plate', offset: 1 }] }] });
        say('SC134_LOOP_FALLBACK_NAMES_DRAW_ORDER_WHEN_BONES_AND_SLOTS_MATCH',
          sameBonesAndSlots(order) && names(order, expected('slot "plate"', 'drawOrder[0]', '"plate"', '"a:hair_back"')) &&
            closed.poses.length === 2 && closed.problems.length === 0,
          `${summary(order)}; bones and slots equal ${sameBonesAndSlots(order)}`, why);
        const both = [
          probe({ bones: [boneTrack('plate', 2, 5)], slots: [{ name: 'plate', timelines: [{ name: 'alpha', keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }] }),
          probe({ slots: [{ name: 'plate', timelines: [{ name: 'alpha', keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }], bones: [boneTrack('plate', 2, 5)] }),
        ];
        say('SC135_LOOP_FIRST_DIFFERENCE_IS_DETERMINISTIC_ACROSS_TIMELINE_FIELD_ORDER',
          both.every(r => names(r, expected('bone "plate"', 'worldX', '2', '5'))) &&
            JSON.stringify(both[0].problems) === JSON.stringify(both[1].problems) &&
            JSON.stringify(sceneClipLoopProblems(x.text, { take: sceneClip(2) })) === JSON.stringify(x.problems),
          both.map(summary).join(' | '), why);
        // 2^-20 is exactly representable in float32 and float64; it must never become an epsilon pass.
        const tiny = probe({ bones: [boneTrack('plate', 0, 2 ** -20)] });
        const note = 'numeric tolerance 0 (exact equality)';
        const stableLoopMessage = (text: string) => text.includes('Issue #1358') && text.includes('first differing bone or slot') && text.includes(note) && text.includes('physics-on frames');
        say('SC136_LOOP_REJECTS_EXACT_BINARY_TINY_DELTA_AND_DOCUMENTS_UNCHANGED_GATE',
          names(tiny, expected('bone "plate"', 'worldX', '0', JSON.stringify(2 ** -20))) &&
            closed.poses.length === 2 && closed.problems.length === 0 &&
            stableLoopMessage(stabilityClips) && !stableLoopMessage(stabilityClips.replace(note, 'numeric tolerance 1')) &&
            green.status === 0 && modelText !== null && readFileSync(modelFile, 'utf8') === modelText,
          `${summary(tiny)}; equal endpoint companion ${summary(closed)}; gated model file unchanged; tolerance note and planted relaxation checked`, why);
        const greenCheck = readJsonFile(join(out, 'check', 'check.json'));
        const greenPhys = Array.isArray(greenCheck?.loop_physics) ? greenCheck.loop_physics : [];
        const greenSkipped = isDriveRecord(greenCheck?.skipped) ? greenCheck.skipped : null;
        say('SC1590_COMPOSED_PHYSICS_SCENE_SKIPS_LOOP_BAR_AND_NAMES_UNMEASURED_FRAMES',
          green.status === 0 &&
            greenCheck?.PASS === true &&
            !('loop_seam' in greenCheck) &&
            !checkBarIs(greenCheck, 'loop', 'PASS') &&
            checkBarIs(greenCheck, 'loop', 'physics-omitted') &&
            greenCheck?.loop_max_diff === 0 &&
            greenPhys.length > 0 &&
            typeof greenSkipped?.loop === 'string' &&
            greenSkipped.loop.includes('physics-on idle frames not measured') &&
            green.out.includes('[check]   loop: SKIP — physics-on frames not measured'),
          JSON.stringify({ outcome: checkBarOutcomes(greenCheck).loop ?? null, skipped: greenSkipped?.loop ?? null, physics: greenPhys.length }),
          'issue #1590: compose on a physics character whose posed loop closes keeps PASS true while check reports loop SKIP (physics-omitted) and states that physics-on frames were not measured');
      }

    }
}
