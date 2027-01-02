import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validationProducerReceipt, validationScope } from '../../fixtures/validation_cache.ts';
import { DEFAULT_PACK_MODE, IDLE_MAX_PX, packedBuildArgs, withoutPhysics } from '../../src/check.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { readPng } from '../../src/raster/index.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';

/**
 * The flat-form render ceiling in levels (issue #381): matches the 2-level
 * rounding margin measured across the float32 posing path.
 */
export const FLAT_FORM_RENDER_CEILING = 2;

/** (-180, 180], test-side: the angle a region is drawn at. */
export function wrapDegrees(d: number): number {
  const v = ((d % 360) + 360) % 360;
  return v > 180 ? v - 360 : v;
}

export interface FlatFormRender {
  /** What was rendered: `still` (the setup pose) and/or `idle`. */
  anims: readonly string[];
  frames: number;
  /** The largest per-frame max |d|, in levels. */
  max: number;
  /** Pixels at exactly 1 level, and above 1, over every frame. */
  at1: number;
  over1: number;
  /** Each frame above 1 level, as `<set>/<file> <max>/<px above 1>`. */
  overFrames: string[];
}

export interface FlatFormRenderDependencies {
  ROOT: string;
  suiteRigc: () => string;
}

export function flatFormRender(
  deps: FlatFormRenderDependencies,
  dir: string,
  rigA: RigSpec,
  rigB: RigSpec,
  motion: unknown,
  images: string,
  anims: readonly string[] = ['still', 'idle'],
): FlatFormRender | string {
  const plainA = withoutPhysics(rigA as unknown as Record<string, unknown>, motion as Record<string, unknown>);
  const plainB = withoutPhysics(rigB as unknown as Record<string, unknown>, motion as Record<string, unknown>);
  const a = (plainA === null ? rigA : plainA.rig) as unknown as RigSpec;
  const b = (plainB === null ? rigB : plainB.rig) as unknown as RigSpec;
  const m = JSON.parse(JSON.stringify(plainA === null ? motion : plainA.motion)) as { animations: Record<string, unknown> };
  m.animations.still = { duration: 0.1, loop: true, note: 'the setup pose', tracks: [{ bone: a.bones[0].name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }] };
  const rigc = deps.suiteRigc();
  const sets: Record<string, string[]> = {};
  for (const [name, rig] of [['a', a], ['b', b]] as const) {
    const d = join(dir, name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'rig.json'), rigJsonText({ ...rig, images }));
    writeFileSync(join(d, 'motion.json'), rigJsonText(m));
    const buildBegan = performance.now();
    const built = spawnSync(rigc, ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (rigA.name === 'validation_painting') validationProducerReceipt(validationScope(deps.ROOT).cache, 'flat:build:' + name, (performance.now() - buildBegan) / 1000, built.status);
    if (built.status !== 0) {
      const why = `${built.stdout ?? ''}${built.stderr ?? ''}`.split('\n').filter((l) => /FAIL|rror/.test(l)).slice(0, 2);
      return `${name}: rigc build exit ${built.status}: ${why.join(' | ')}`;
    }
    for (const anim of anims) {
      const renderBegan = performance.now();
      const r = spawnSync(rigc, ['render', '--candidate', join(d, 'build'), '--animation', anim, '--fps', String(anim === 'still' ? 10 : IDLE_FPS), '--max', String(IDLE_MAX_PX), '--out', join(d, anim)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      if (rigA.name === 'validation_painting') validationProducerReceipt(validationScope(deps.ROOT).cache, 'flat:render:' + name + ':' + anim, (performance.now() - renderBegan) / 1000, r.status);
      if (r.status !== 0) return `${name}: rigc render ${anim} exit ${r.status}`;
      const sub = readdirSync(join(d, anim)).find((n) => n === anim || n.startsWith(`${anim}@`));
      if (sub === undefined) return `${name}: rigc render ${anim} wrote no frame directory`;
      sets[`${name}/${anim}`] = readdirSync(join(d, anim, sub))
        .filter((f) => /^f\d+\.png$/.test(f))
        .sort()
        .map((f) => join(d, anim, sub, f));
    }
  }
  const out: FlatFormRender = { anims, frames: 0, max: 0, at1: 0, over1: 0, overFrames: [] };
  for (const anim of anims) {
    const fa = sets[`a/${anim}`];
    const fb = sets[`b/${anim}`];
    if (fa.length === 0 || fa.length !== fb.length) return `${anim}: ${fa.length} frame(s) against ${fb.length}`;
    for (let i = 0; i < fa.length; i++) {
      const pa = readPng(fa[i]);
      const pb = readPng(fb[i]);
      // The render fits its grid to what is drawn, so a moved part can change the frame's size: no pixel is then comparable, and the frame counts as 255 levels apart.
      if (pa.width !== pb.width || pa.height !== pb.height) {
        out.frames++;
        out.max = 255;
        out.overFrames.push(`${anim}/${fa[i].split('/').pop()} ${pa.width}x${pa.height} against ${pb.width}x${pb.height}`);
        continue;
      }
      let fmax = 0;
      let fover = 0;
      let firstBad = '';
      for (let p = 0; p < pa.width * pa.height; p++) {
        let d = 0;
        for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(pa.data[p * 4 + c] - pb.data[p * 4 + c]));
        if (d === 1) out.at1++;
        if (d > 1) { fover++; if (firstBad === '') firstBad = ` at ${p % pa.width},${Math.floor(p / pa.width)} rgba ${Array.from(pa.data.subarray(p * 4, p * 4 + 4))} vs ${Array.from(pb.data.subarray(p * 4, p * 4 + 4))}`; }
        fmax = Math.max(fmax, d);
      }
      out.frames++;
      out.over1 += fover;
      out.max = Math.max(out.max, fmax);
      if (fmax > 1) out.overFrames.push(`${anim}/${fa[i].split('/').pop()} ${fmax}/${fover}${firstBad}`);
    }
  }
  return out;
}

export function flatFormLine(r: FlatFormRender | string): string {
  if (typeof r === 'string') return `not compared: ${r}`;
  return `${r.frames} frame(s) (${r.anims.map((a) => (a === 'still' ? 'setup pose' : a)).join(' + ')}), max |d| ${r.max} level(s), ${r.at1} px at 1, ${r.over1} px above 1${r.overFrames.length > 0 ? ` (${r.overFrames.join(', ')})` : ''}`;
}
