import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gateThroughRigc } from '../src/build.ts';
import {
  DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, officialRenderer, packageRigc,
  readSliderStretch, sliderStretchBindings, sliderStretchLine, type RigcRunner,
} from '../src/check.ts';
import { clipStretchReading } from '../src/clipstretch.ts';
import { IDLE_FPS } from '../src/motion.ts';
import { encodePngBytes } from '../src/raster/png.ts';
import { rigJsonText, type RigBone } from '../src/rig.ts';
import { readSceneForClipStretch } from '../src/scene.ts';
import { processRigcRunner } from '../tools/build-process.ts';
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

// #1627 / #1632 reproduction measured on the flat cloth fixture with Core 3.12.0.
const REPRODUCTION = [
  { name: 'red', max: 12, dialPeak: 2.666667, dialStatus: 'FAIL', dialFrame: 18, dialTime: 1.5, dialLower: 0, dialUpper: 7 },
  { name: 'green', max: 4, dialPeak: 1.333333, dialStatus: 'PASS', dialFrame: 6, dialTime: 0.5, dialLower: 0, dialUpper: 4 },
] as const;
const PLAYED_PEAK = '4.018586x';
const PLAYED_AT = 'frame 24 at 2.000000 s';
const DIAL_SAMPLE = 12;
const DIAL_MESH = 'figure:cloth';
const DIAL_TRIANGLE = 7;
const DIAL_EDGE = [8, 7] as const;
const DIAL_AREA_SHARE = 0.083333;
const DIAL_ON_HULL = true;

function generateReproduction(dir: string) {
  mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir).isDirectory() || readdirSync(dir).length !== 0) {
    throw new Error(`CLIP_STRETCH_FIXTURE_OUTPUT: ${dir} must be a new or empty directory`);
  }
  for (const { name } of REPRODUCTION) mkdirSync(join(dir, name));
  return REPRODUCTION.map(variant => ({
    ...variant,
    ...writeClipStretchScene(join(dir, variant.name), -5, 5, false, { max: variant.max }),
  }));
}

/** Compare directory entries and regular file bytes without following symlinks. */
function checkReproduction(expected: string, actual: string, relative = ''): void {
  const generated = readdirSync(join(expected, relative), { withFileTypes: true });
  const saved = readdirSync(join(actual, relative), { withFileTypes: true });
  const byName = new Map(saved.map(entry => [entry.name, entry]));
  for (const entry of generated) {
    const path = join(relative, entry.name);
    const prior = byName.get(entry.name);
    if (prior === undefined) throw new Error(`CLIP_STRETCH_FIXTURE_CHECK: missing ${path}`);
    byName.delete(entry.name);
    if (entry.isDirectory() && prior.isDirectory()) checkReproduction(expected, actual, path);
    else if (!entry.isFile() || !prior.isFile()) throw new Error(`CLIP_STRETCH_FIXTURE_CHECK: different entry type at ${path}`);
    else if (!readFileSync(join(expected, path)).equals(readFileSync(join(actual, path)))) {
      throw new Error(`CLIP_STRETCH_FIXTURE_CHECK: different bytes at ${path}`);
    }
  }
  if (byName.size !== 0) {
    throw new Error(`CLIP_STRETCH_FIXTURE_CHECK: unexpected entries in ${relative || '.'}: ${[...byName.keys()].sort().join(', ')}`);
  }
}

type Reproduction = ReturnType<typeof generateReproduction>[number];

function checkFigures(variant: Reproduction, rigc: RigcRunner, scratch: string): boolean {
  const { name, scene, max, dialPeak, dialStatus, dialFrame, dialTime, dialLower, dialUpper } = variant;
  const mode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE };
  const { rig, motion, images } = readSceneForClipStretch(scene, mode);
  const clip = 'figure:squeeze';
  const slider = 'figure:squeeze_dial';
  const take = `side clip ${JSON.stringify(clip)}`;
  let figuresMatch = false;
  const [gate] = gateThroughRigc(images, [['rig.json', rigJsonText(rig)], ['motion.json', rigJsonText(motion)]], rigc, scratch, mode, build => {
    const api = officialRenderer();
    const skeleton = join(build, 'skeleton.json');
    const atlas = join(build, 'skeleton.atlas');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'),
      atlasDir: build, label: name }, { skeleton, atlas }, undefined);
    // Select the retained squeeze animation by name for the direct-play reading.
    const { value: playedLines } = api.throughPoser(candidate.choice, poser => {
      const setup = api.sampleSetupPose(poser, { geometry: true })[0];
      const frames = api.sampleAnimation(poser, clip, IDLE_FPS, { geometry: true });
      const rest = poser.rest(undefined, [setup, ...frames].map(frame => frame.attachments ?? []));
      const lines: string[] = [];
      clipStretchReading(take, rest, frames, { ...rig }, { ...motion }, line => lines.push(line));
      return lines;
    });
    for (const line of playedLines) console.log(line);
    const playedMatches = playedLines.some(line =>
      line.startsWith(`  FAIL  CHECK_CLIP_STRETCH: ${take} — peak ${PLAYED_PEAK} (`) && line.includes(`, ${PLAYED_AT};`));
    if (playedMatches) console.log(`${name}: verified played peak ${PLAYED_PEAK}, ${PLAYED_AT}`);
    else console.error(`${name}: CHECK_CLIP_STRETCH expected FAIL at exactly ${PLAYED_PEAK}, ${PLAYED_AT}`);

    const row = readSliderStretch(build, sliderStretchBindings({ ...rig }))?.rows.find(row => row.slider === slider && row.clip === clip);
    if (row !== undefined) console.log(sliderStretchLine(row));
    const peak = row?.peak;
    const reach = row?.last_passing_dial;
    const dialMatches = row?.status === dialStatus && row.reason === undefined && row.range?.[0] === 0 && row.range[1] === max &&
      reach?.lower === dialLower && reach.upper === dialUpper &&
      peak?.severity === dialPeak && peak.dial_value === max && peak.sample === DIAL_SAMPLE &&
      peak.clip_frame === dialFrame && peak.clip_time_s === dialTime && peak.slot === DIAL_MESH && peak.attachment === DIAL_MESH &&
      peak.triangle === DIAL_TRIANGLE && peak.edge[0] === DIAL_EDGE[0] && peak.edge[1] === DIAL_EDGE[1] &&
      peak.area_share === DIAL_AREA_SHARE && peak.on_hull === DIAL_ON_HULL;
    if (!dialMatches) {
      console.error(`${name}: CHECK_SLIDER_STRETCH expected ${dialStatus} at exactly ${dialPeak.toFixed(6)}x for ${slider} in [0, ${max}], ` +
        `dial ${max}, sample ${DIAL_SAMPLE}, clip frame ${dialFrame} at ${dialTime.toFixed(6)} s, ` +
        `slot ${DIAL_MESH}, attachment ${DIAL_MESH}, triangle ${DIAL_TRIANGLE}, edge ${DIAL_EDGE.join('-')}, ` +
        `area share ${DIAL_AREA_SHARE.toFixed(6)}, on_hull ${DIAL_ON_HULL}, last passing dial [${dialLower}, ${dialUpper}]`);
    }
    figuresMatch = playedMatches && dialMatches;
  });
  if (gate.status !== 0) {
    throw new Error(`CHECK_CLIP_STRETCH: ${name} rigc ${gate.label} exited ${gate.status}\n${gate.lines.join('\n')}`);
  }
  return figuresMatch;
}

const USAGE = `Usage:
  bun fixtures/clipstretch.ts <directory>          Generate inputs in a new or empty directory.
  bun fixtures/clipstretch.ts --check <directory>  Compare all entries and file bytes with fresh inputs.
  bun fixtures/clipstretch.ts --figures            Generate and gate fresh inputs in scratch, then assert all three figures.`;

function main(args: string[]): number {
  const [first, second] = args;
  const isDirectoryArg = (arg: string | undefined): arg is string => arg !== undefined && arg !== '' && !arg.startsWith('-');
  if (args.length === 1 && first === '--help') {
    console.log(USAGE);
    return 0;
  }
  if (args.length === 1 && isDirectoryArg(first)) {
    const dir = resolve(first);
    generateReproduction(dir);
    console.log(`Generated red and green inputs in ${dir}`);
    return 0;
  }
  const prior = args.length === 2 && first === '--check' && isDirectoryArg(second) ? resolve(second) : undefined;
  const figures = args.length === 1 && first === '--figures';
  if (prior === undefined && !figures) {
    console.error(USAGE);
    return 64;
  }
  const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-clip-stretch-repro-'));
  try {
    const dir = join(scratch, 'inputs');
    const variants = generateReproduction(dir);
    if (prior !== undefined) {
      if (!lstatSync(prior).isDirectory()) throw new Error(`CLIP_STRETCH_FIXTURE_CHECK: ${prior} must be a directory`);
      checkReproduction(dir, prior);
      console.log(`Fixture inventories and file bytes match in ${prior}`);
      return 0;
    }
    const rigc = processRigcRunner(packageRigc(resolve(import.meta.dir, '..')));
    const results = variants.map(variant => checkFigures(variant, rigc, join(scratch, `${variant.name}-gate`)));
    return results.every(Boolean) ? 0 : 1;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
