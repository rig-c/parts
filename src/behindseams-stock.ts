import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { AttachmentRest, Frame } from '@rig-c/core/render-shared';
import type { SeamCell } from '@rig-c/core/seam';
import type { MotionSeamPair } from './check-motion-cells.ts';
import { record } from './behindseams-declaration.ts';
import type { BehindSeamsStockPair } from './behindseams-types.ts';

function jsonAt(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!record(value)) throw new Error('required sidecar is not an object');
  return value;
}

/** Consume the existing render, including zero-hit pairs. Shape, pose, cadence,
 * world and cell detail are checked before an absent hit can mean zero. */
export function stockOf(dir: string, pairs: readonly MotionSeamPair[], fps: number, setup: Frame, idle: readonly Frame[], rest: readonly AttachmentRest[]): BehindSeamsStockPair[] {
  const sidecar = jsonAt(join(dir, 'frames.json'));
  if (sidecar.spec !== 'rigc-frames/1' || ['skin', 'slots', 'hidden', 'environment', 'preroll', 'physicsMode'].some(k => sidecar[k] !== undefined)) throw new Error('stock full render has an unavailable specification, skin, slot subset, environment, preroll or physics mode');
  const sets = Array.isArray(sidecar.sets) ? sidecar.sets.filter(record).filter(s => s.animation === 'idle') : [];
  if (sets.length !== 1) throw new Error('stock full render requires exactly one idle frame set');
  const set = sets[0];
  if (set.fps !== fps || set.stride !== 1 || set.sampled !== idle.length || set.written !== idle.length || idle.length === 0 || typeof set.dir !== 'string' || isAbsolute(set.dir)) throw new Error('stock idle must have every sampled frame written, stride 1, at the same fps as the official sampled poses');
  const home = resolve(dir, set.dir), rel = relative(resolve(dir), home);
  if (isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel)) throw new Error('stock idle directory leaves its full-render root');
  const geometry = jsonAt(join(home, 'geometry.json'));
  if (geometry.spec !== 'rigc-geometry/1' || geometry.animation !== 'idle' || geometry.fps !== fps || ['skin', 'environment', 'preroll', 'physicsMode'].some(k => geometry[k] !== undefined) || !record(geometry.setup) || !Array.isArray(geometry.frames)) throw new Error('stock whole attachment geometry is unavailable or belongs to a different pose/world');
  const posed = geometry.frames;
  const different = idle.some((f, i) => { const p: unknown = posed[i]; return !record(p) || p.index !== f.index || p.time !== f.time || JSON.stringify(p.attachments) !== JSON.stringify(f.attachments); });
  if (posed.length !== idle.length || JSON.stringify(geometry.setup.attachments) !== JSON.stringify(setup.attachments) || JSON.stringify(geometry.rest) !== JSON.stringify(rest) || different) throw new Error('official setup/rest/idle geometry or draw order differs from the existing full stock seam render');
  const file = jsonAt(join(home, 'seam.json'));
  if (file.spec !== 'rigc-seam/1' || file.animation !== 'idle' || file.fps !== fps || file.skin !== undefined || !Array.isArray(file.pairs) || file.pairs.length !== pairs.length) throw new Error('stock seam pair order, animation, skin or fps is unavailable');
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return pairs.map((want, i) => {
    const p: unknown = (file.pairs as unknown[])[i];
    if (!record(p) || p.a !== want.a || p.b !== want.b || !Number.isSafeInteger(p.drawn) || !Number.isSafeInteger(p.banded) || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || p.banded < 0 || p.drawn < p.banded || p.drawn > idle.length || p.status !== (p.banded > 0 ? 'read' : 'skip') || !record(p.gapCovered) || !Array.isArray(p.gapCovered.frames)) throw new Error(`stock pair "${want.pair}" has unavailable drawn/banded/gapCovered evidence`);
    const seen = new Set<number>();
    const gapCovered = p.gapCovered.frames.map((hit: unknown) => {
      if (!record(hit) || !Number.isSafeInteger(hit.index) || typeof hit.index !== 'number' || hit.index < 0 || hit.index >= idle.length || seen.has(hit.index) || !finite(hit.time) || hit.time !== idle[hit.index].time || !finite(hit.cell) || hit.cell <= 0 || !Number.isSafeInteger(hit.px) || typeof hit.px !== 'number' || hit.px <= 0 || !Array.isArray(hit.cells) || hit.cells.length !== hit.px || !Array.isArray(hit.box) || hit.box.length !== 4 || !hit.box.every(finite)) throw new Error(`stock pair "${want.pair}" requires unique complete gapCovered hits and --seam-cells detail`);
      seen.add(hit.index);
      const cells: SeamCell[] = hit.cells.map((c: unknown) => {
        if (!record(c) || !finite(c.x) || !finite(c.y) || !(c.setupTop === null || typeof c.setupTop === 'string' && c.setupTop.length > 0) || !(c.setupUnder === null || typeof c.setupUnder === 'string' && c.setupUnder.length > 0) || c.setupTop === null && c.setupUnder !== null || c.setupTop !== null && c.setupTop === c.setupUnder) throw new Error(`stock pair "${want.pair}" has unread world cell/setup attribution`);
        return { x: c.x, y: c.y, setupTop: c.setupTop, setupUnder: c.setupUnder };
      });
      return { index: hit.index, time: hit.time, cell: hit.cell, cells };
    });
    return { pair: want.pair, frames: idle.length, drawn: p.drawn, banded: p.banded, gapCovered };
  });
}
