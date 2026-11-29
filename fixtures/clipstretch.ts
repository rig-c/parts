import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePngBytes } from '../src/raster/png.ts';
import type { RigBone } from '../src/rig.ts';
import { rigImages } from './rig.ts';
import { sceneText, writeSceneBuild } from './scene.ts';

/**
 * The flat two-link cloth case from #1622, with its original wind, carrier and eye tracks.
 * Pass `{ max: 12 }` or `{ max: 4 }` as the fifth argument for the
 * two #1627 Phase 1 ranges. An empty object authors the slider with no `max`.
 */
export function writeClipStretchScene(
  dir: string,
  peak: number,
  withIdle: number | false = 5,
  extraActor = false,
  slider?: { max?: number },
) {
  const idlePeriod = 40 / 12;
  const windPeriod = 6;
  const scalar = (t: number, v: number) => ({ t, v: [v] });
  const clip = (duration: number, tracks: readonly unknown[]) => ({ duration, loop: true, tracks });
  const source = writeSceneBuild(join(dir, 'figure'), 'plain', {
    noCheck: true,
    rig: rig => {
      const constraints: Record<string, unknown>[] = [{ type: 'physics', name: 'hem_spring', bone: 'hem1', x: 1,
        inertia: 0.8, strength: 50, damping: 0.85, wind: 0, gravity: 0, mass: 1, mix: 1, limit: 5000 }];
      if (slider !== undefined) {
        (rig.bones as RigBone[]).push({ name: 'squeeze_input', parent: 'root', rotation: 0, x: 0, y: 0 });
        constraints.push({
          type: 'slider', name: 'squeeze_dial', animation: 'squeeze', bone: 'squeeze_input',
          local: true, property: 'rotate', from: 0, to: 0, max: slider.max, scale: 1 / 8,
          additive: true, loop: false, mix: 1,
        });
      }
      rig.constraints = constraints;
    },
    motion: motion => {
      motion.animations = {
        idle: clip(idlePeriod, [{ bone: 'body', property: 'translatex', keys: [
          scalar(0, 0), scalar(idlePeriod / 4, 5), scalar(idlePeriod / 2, 0),
          scalar(idlePeriod * 3 / 4, -5), scalar(idlePeriod, 0),
        ] }]),
        wind: clip(windPeriod, [{ physics: 'hem_spring', property: 'wind', keys: [scalar(0, 0), scalar(3, peak), scalar(6, 0)] }]),
        // #1627 Phase 1 probe. A horizontal cloth edge inherits body.scaleX.
        ...(slider === undefined ? {} : {
          squeeze: {
            duration: 2, loop: false,
            tracks: [{ bone: 'body', property: 'scalex', keys: [scalar(0, 1), scalar(1, 1 / 2), scalar(2, 1 / 4)] }],
          },
        }),
      };
    },
  });
  mkdirSync(join(source, 'parts'), { recursive: true });
  for (const [name, image] of rigImages()) writeFileSync(join(source, 'parts', `${name}.png`), encodePngBytes(image));
  const character = { id: 'figure', build: 'figure', offset: [12, 4], scale: 1, idle_repeats: 9, with_idle: { wind: withIdle } };
  const actors = extraActor ? [character, { ...character, id: 'other', offset: [56, 4], with_idle: { wind: false } }] : [character];
  const scene = join(dir, 'scene.json');
  writeFileSync(scene, sceneText({
    canvas: { width: extraActor ? 108 : 64, height: 48 },
    characters: actors,
    order: actors.map(actor => actor.id),
    repeats: { idle: 9 },
    animations: { idle: clip(30, [{ bone: 'figure:eye', property: 'rotate', keys: [
      scalar(0, 0), scalar(idlePeriod / 2, 1), scalar(idlePeriod, 0),
    ] }]) },
  }));
  return { scene, source };
}
