import { poseRawAnimation } from '@rig-c/core/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenePoseState, sceneKeyedModel } from '../../src/sceneclips.ts';
import { writeTurnSceneBuild } from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';

export function runSceneDialControls(
  { scene, dir, say }: {
    scene: (body: Record<string, unknown>) => string;
    dir: string;
    say: FixtureCaseReporter;
  },
  { ROOT, runCli }: SceneSuiteDependencies,
): void {
    // SC137..SC139: measured dial-sign controls (#1358).
    {
      const why = 'issue #1358: measure actual synthetic posed-world coordinates, including reversed authored keys, not dial angles';
      writeTurnSceneBuild(join(dir, 'dial-sign-character'));
      const dialNames = ['yaw_dial', 'body_yaw_dial', 'pitch_dial'] as const;
      const clips = Object.fromEntries(dialNames.flatMap(dial => [1, -1].map(sign => [
        `${dial}_${sign > 0 ? 'positive' : 'negative'}`,
        { duration: 2, loop: true, tracks: [{ bone: `a:${dial}`, property: 'rotate',
          keys: [{ t: 0, v: [0] }, { t: 1, v: [sign * 4] }, { t: 2, v: [0] }] }] },
      ])));
      const source = scene({ canvas: { width: 64, height: 64 },
        characters: [{ id: 'a', build: 'dial-sign-character', offset: [0, 0] }], order: ['a'], animations: clips });
      const out = join(dir, 'dial-sign-out');
      const gate = runCli(['compose', '--scene', source, '--out', out]);
      const model = join(out, 'check', 'build', 'skeleton.model.json');
      const doc = existsSync(model) ? sceneKeyedModel(readFileSync(model, 'utf8')).doc : null;
      const readings = dialNames.flatMap(dial => [1, -1].map(sign => {
        const name = `${dial}_${sign > 0 ? 'positive' : 'negative'}`;
        const poses = doc === null ? [] : poseRawAnimation(doc, name, [1, 1]);
        const carrier = dial === 'body_yaw_dial' ? 'a:bodyshift' : 'a:faceshift';
        const other = dial === 'body_yaw_dial' ? 'a:faceshift' : 'a:bodyshift';
        const bones = poses.map(p => p.bones.find(b => b.name === carrier));
        const otherBones = poses.map(p => p.bones.find(b => b.name === other));
        const coordinate = (i: number): number => dial === 'pitch_dial'
          ? bones[i]?.worldY ?? NaN : bones[i]?.worldX ?? NaN;
        const slot = dial === 'body_yaw_dial' ? 'a:topwear' : 'a:face';
        const channel = dial === 'pitch_dial' ? 1 : 0;
        const vertices = poses.map(p => p.drawn.find(piece => piece.slot === slot)?.vertices);
        const meshDelta = vertices[0] === undefined || vertices[1] === undefined ? NaN : vertices[1][channel] - vertices[0][channel];
        return { dial, sign, poses, delta: coordinate(1) - coordinate(0), meshDelta,
          unchangedOther: otherBones.length === 3 && otherBones.every(b => b !== undefined && JSON.stringify(b) === JSON.stringify(otherBones[0])),
          closed: poses.length === 3 && scenePoseState(poses[0]) === scenePoseState(poses[2]) };
      }));
      // Hand-computable oracle: sign of a forward carrier's screen displacement is opposite
      // the dial sign; y-up makes negative y screen-down. No measured magnitude is an expectation.
      const positiveConvention = (delta: number): boolean => Number.isFinite(delta) && delta < 0;
      say('SC137_POSITIVE_HEAD_BODY_YAW_AND_PITCH_MOVE_FORWARD_CARRIERS_LEFT_OR_DOWN',
        gate.status === 0 && readings.length === 6 && readings.every(r =>
          positiveConvention(r.delta * r.sign) && positiveConvention(r.meshDelta * r.sign)),
        `gate ${gate.status}; ${readings.map(r => `${r.dial}/${r.sign}: carrier ${r.delta}, mesh ${r.meshDelta}`).join('; ')}`, why);
      say('SC138_SIGN_READING_REFUSES_REVERSED_AND_ZERO_DISPLACEMENT_WITH_INDEPENDENT_CLOSED_DIALS',
        readings.length === 6 && readings.every(r => positiveConvention(r.delta * r.sign) &&
          !positiveConvention(-r.delta * r.sign) && !positiveConvention(0) && r.unchangedOther && r.closed),
        readings.map(r => `${r.dial}/${r.sign}: other fixed ${r.unchangedOther}, closed ${r.closed}`).join('; '), why);
      const documentation = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const documentsSigns = (text: string): boolean =>
        /positive `rotate` keys on `<id>:yaw_dial` turn toward \*\*screen left\*\*/.test(text) &&
        /negative keys turn toward screen right/.test(text) &&
        /body_yaw_dial`\) has the\nsame sign/.test(text) &&
        /Positive `<id>:pitch_dial` turns downward/.test(text) &&
        text.includes('writeTurnSceneBuild') && text.includes('world x at +4°');
      const reversedDocumentation = documentation.replace('**screen left**', '**screen right**');
      say('SC139_AUTHORING_STATES_MEASURED_TURN_DIAL_SIGNS_WITH_REVERSED_TEXT_NEGATIVE_CONTROL',
        documentsSigns(documentation) && !documentsSigns(reversedDocumentation),
        'measured head/body/pitch convention documented; reversed sign sentence refused', why);
    }
}
