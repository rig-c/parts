import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord, sidecarProblem } from './check-motion-frames.ts';
import { MOTION_CELLS_FILE, type MotionCellSidecar, type MotionSeamRequired } from './check-motion-cells-model.ts';
import { scanMotionSeamCellSidecarFile } from './check-motion-cells-scan.ts';

/** Refuse broken evidence links and partitions rather than silently consuming partial evidence. */
export function readMotionSeamCellSidecar(dir: string, required: MotionSeamRequired, chunkBytes = 8 * 1024 * 1024): MotionCellSidecar | null {
  if (required.cells === undefined) return null;
  const bad = sidecarProblem;
  const reference = required.cells;
  if (!Object.hasOwn(required, 'cells') || !isRecord(reference) || reference.path !== MOTION_CELLS_FILE ||
      typeof reference.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(reference.sha256)) {
    bad('SEAM_OVER_MOTION.required.cells', 'requires relative seam-cells.json path and a SHA-256 digest');
  }
  const path = join(dir, reference.path);
  // Streamed frame-by-frame scan: hashes file chunks without building one whole-file
  // string, verifies the canonical rig-parts-seam-cells/1 frame layout, and summarizes
  // each frame's cells as it streams through the file.
  const summaries = scanMotionSeamCellSidecarFile(path, reference.sha256, bad, chunkBytes);
  const seen = new Set<number>();
  if (!Array.isArray(required.pairs)) bad('SEAM_OVER_MOTION.required.pairs', 'requires an array of declared pair rows');
  for (const [pairIndex, pair] of required.pairs.entries()) {
    const pairAt = `SEAM_OVER_MOTION.required.pairs[${pairIndex}]`;
    if (!Object.hasOwn(required.pairs, pairIndex) || !isRecord(pair)) bad(pairAt, 'requires a declared pair row');
    const openFrames = pair.open_frames;
    if (openFrames === undefined) continue;
    if (!Array.isArray(openFrames)) bad(pairAt, 'requires an array of open frame references when supplied');
    for (const [index, frame] of openFrames.entries()) {
      if (!Object.hasOwn(openFrames, index) || !isRecord(frame)) bad(`${pairAt}.open_frames[${index}]`, 'requires an open frame reference');
      const at = `${path} frames[${frame.cells_index}]`;
      const summary = Number.isSafeInteger(frame.cells_index) && frame.cells_index >= 0 ? summaries[frame.cells_index] : undefined;
      const read = summary?.frame;
      if (summary === undefined || read === undefined || seen.has(frame.cells_index) ||
          read.pair !== pair.pair || read.animation !== frame.animation || read.index !== frame.index || read.time !== frame.time || read.px !== frame.px || read.cell !== frame.cell ||
          JSON.stringify(read.box) !== JSON.stringify(frame.box) || summary.cellsLength !== frame.px) {
        bad(at, 'requires one matching pair-frame with cells.length === gapOpen px; unavailable is not zero');
        continue;
      }
      seen.add(frame.cells_index);
      if (!summary.cellsValid) {
        bad(at, 'requires finite world centres, setup names and figure/background/other classes');
      }
      const classes = summary.classes;
      // Every cell in the sidecar frame was checked and tallied during the streamed
      // scan before its cell array was replaced by an on-demand slice reader, so
      // peak string length and retained heap stay bounded by a single frame.
      if (!isRecord(frame.classes) || !Object.values(frame.classes).every(n => Number.isSafeInteger(n) && n >= 0) ||
          !(['figure', 'background', 'other'] as const).every(key => Object.hasOwn(frame.classes, key)) ||
          frame.classes.figure + frame.classes.background + frame.classes.other !== frame.px ||
          frame.classes.figure !== classes.figure || frame.classes.background !== classes.background || frame.classes.other !== classes.other) {
        bad(at, `inline figure/background/other counts ${JSON.stringify(frame.classes)} must sum to gapOpen px ${frame.px} and match sidecar ${JSON.stringify(classes)}`);
      }
    }
  }
  if (seen.size !== summaries.length) {
    bad(path, `has ${summaries.length} frame(s); inline rows reference ${seen.size} distinct frame(s)`);
  }
  // Every cell and its pair/frame identity was checked above after the digest matched.
  return {
    spec: 'rig-parts-seam-cells/1',
    frames: summaries.map(s => s.frame),
  };
}

/** Publish check.json and its cell evidence together, restoring previous bytes on refusal. */
export function publishMotionSeamCells(dir: string, required: MotionSeamRequired | undefined, evidence: MotionCellSidecar, publish: () => void, onChunk?: (chunk: string, index: number) => void): void {
  const path = join(dir, MOTION_CELLS_FILE), check = join(dir, 'check.json');
  const previous = existsSync(path) ? readFileSync(path) : null;
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  try {
    if (required?.cells !== undefined) {
      writeMotionSeamCellSidecar(path, evidence, onChunk);
      readMotionSeamCellSidecar(dir, required);
    }
    publish();
    if (required?.cells === undefined) rmSync(path, { force: true });
  } catch (error) {
    if (previous === null) rmSync(path, { force: true });
    else writeFileSync(path, previous);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw error;
  }
}

/**
 * Issue #1406: stream `seam-cells.json` (`rig-parts-seam-cells/1`) frame by frame so peak
 * JS string length is a single frame while emitting the exact bytes `serializeCheckRows` writes.
 */
export function streamMotionSeamCellSidecar(evidence: MotionCellSidecar, sink: (chunk: string) => void): void {
  if (evidence.frames.length === 0) {
    sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [`);
    sink(']\n}\n');
    return;
  }
  sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [\n`);
  for (let i = 0; i < evidence.frames.length; i++) {
    const suffix = i + 1 < evidence.frames.length ? ',\n' : '\n';
    const frame = evidence.frames[i];
    if (!Object.hasOwn(evidence.frames, i) || !isRecord(frame)) sidecarProblem(`${MOTION_CELLS_FILE} frames[${i}]`, 'requires a cell evidence frame');
    const json = JSON.stringify(frame, null, 1);
    if (typeof json !== 'string') sidecarProblem(`${MOTION_CELLS_FILE} frames[${i}]`, 'requires a serializable cell evidence frame');
    sink(`  ${json.replaceAll('\n', '\n  ')}${suffix}`);
  }
  sink(' ]\n}\n');
}

/** Compute the SHA-256 of the streamed `seam-cells.json` chunks without building a whole-document string. */
export function hashMotionSeamCellSidecar(evidence: MotionCellSidecar): string {
  const hash = createHash('sha256');
  streamMotionSeamCellSidecar(evidence, (chunk) => { hash.update(chunk); });
  return hash.digest('hex');
}

/** Write `seam-cells.json` chunk by chunk through one file descriptor; `onChunk` supports mid-stream failure controls. */
export function writeMotionSeamCellSidecar(path: string, evidence: MotionCellSidecar, onChunk?: (chunk: string, index: number) => void): void {
  const fd = openSync(path, 'w');
  let index = 0;
  try {
    streamMotionSeamCellSidecar(evidence, (chunk) => {
      writeSync(fd, chunk);
      onChunk?.(chunk, index++);
    });
  } finally {
    closeSync(fd);
  }
}
