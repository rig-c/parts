/**
 * Behind-seams gated turn-copy build and measurement stage extracted from
 * src/check.ts. Strictly acyclic leaf: imports nothing from check.ts.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { behindTurnAnimations, type BehindSeams, type BehindSeamsMeasured, measureBehindSeams } from './behindseams.ts';
import type { MotionSeamPair } from './check-motion-cells-model.ts';
import type { Problem } from './errors.ts';
import type { PartsFile } from './parts.ts';
import type { Raster } from './raster/index.ts';
import type { OfficialRenderer } from './check-pixels.ts';
import { isRecord } from './check-motion-frames.ts';
import { buildGateLines, packedBuildArgs, type RigcRunner } from './check-gate.ts';
import type { StageBox } from './check-inputs.ts';

export interface BehindSeamsStageInput {
  out: string;
  buildDir: string;
  rigDir: string;
  rig: Record<string, unknown>;
  motion: Record<string, unknown>;
  parts: PartsFile | null;
  partsDir: string;
  stage: StageBox;
  env: unknown;
  set: string | undefined;
  allSets: boolean;
  mode: Parameters<typeof packedBuildArgs>[0];
  fps: number;
  behindDeclared: BehindSeams | undefined;
  behindPairs: readonly MotionSeamPair[];
  behindStockDir: string | null;
  rigc: RigcRunner;
  renderer: () => OfficialRenderer;
  flatComposite: (parts: PartsFile, partsDir: string, bg: readonly [number, number, number, number], slotOrder: readonly string[]) => Raster;
  problems: Problem[];
}

export function runBehindSeamsStage(input: BehindSeamsStageInput): BehindSeamsMeasured | null {
  const {
    out, buildDir, rigDir, rig, motion, parts, partsDir, stage, env, set, allSets,
    mode, fps, behindDeclared, behindPairs, behindStockDir, rigc, renderer, flatComposite, problems,
  } = input;
  if (behindDeclared === undefined) return null;
  const behindUnsupported = [
    ...(env === null ? [] : ['--environment active-world pose binding is not measured']),
    ...(set === undefined ? [] : ['--set skin binding is not measured']),
    ...(allSets ? ['--all-sets skin binding is not measured'] : []),
  ];
  const turnDir = join(out, '_behind_seams_turn');
  let turnScratch = false;
  let turnBuild: { build?: string; reason?: string } | undefined;
  try {
    const active = behindDeclared.threshold !== undefined || behindDeclared.pairs?.some(p => p.threshold !== undefined) === true;
    if (behindDeclared.turn === true && active && behindUnsupported.length === 0) {
      const animations = behindTurnAnimations(rig);
      if (Object.keys(animations).length > 0) {
        const original = motion.animations;
        if (original === null || typeof original !== 'object' || Array.isArray(original)) turnBuild = { reason: 'turn copy requires the accepted motion animation record' };
        else if (Object.keys(animations).some(name => Object.hasOwn(original, name))) turnBuild = { reason: 'turn sample animation name collides with an accepted animation; no animation is replaced' };
        else {
          try {
            turnScratch = true;
            rmSync(turnDir, { recursive: true, force: true });
            mkdirSync(turnDir, { recursive: true });
            const images = typeof rig.images === 'string' ? resolve(rigDir, rig.images) : rig.images;
            writeFileSync(join(turnDir, 'rig.json'), JSON.stringify({ ...rig, images }));
            writeFileSync(join(turnDir, 'motion.json'), JSON.stringify({ ...motion, animations: { ...original, ...animations } }));
            const build = join(turnDir, 'build');
            const built = rigc(['build', '--rig', join(turnDir, 'rig.json'), '--motion', join(turnDir, 'motion.json'), '--out', build, ...packedBuildArgs(mode)]);
            const errors = buildGateLines(built.out).filter(line => line.includes('FAIL') || line.includes('compile error'));
            const detail = (errors.length > 0 ? errors.join('; ') : built.out.trim() || 'no gate diagnostic returned').slice(0, 1200);
            turnBuild = built.status === 0 ? { build } : { reason: `gated turn copy build refused (exit ${built.status}): ${detail}; no turn sample is available` };
          } catch (e) { turnBuild = { reason: `gated turn copy unavailable: ${e instanceof Error ? e.message : String(e)}` }; }
        }
      }
    }
    const behindSlotOrder = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map((sl) => String(sl.name));
    return measureBehindSeams(renderer(), {
      build: buildDir, rig, pairs: [...behindPairs], stockDir: behindStockDir, fps,
      recomposite: parts === null ? null : { stage, raster: flatComposite(parts, partsDir, [255, 255, 255, 255], behindSlotOrder) },
      ...(turnBuild === undefined ? {} : { turnBuild }),
      ...(behindUnsupported.length === 0 ? {} : { unsupported: behindUnsupported.join('; ') }),
    }, behindDeclared, problems);
  } finally {
    if (turnScratch) rmSync(turnDir, { recursive: true, force: true });
  }
}
