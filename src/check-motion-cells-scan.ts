import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { isRecord } from './check-motion-frames.ts';
import type { MotionCellFrame, MotionOpenCell } from './check-motion-cells-model.ts';

interface StreamedSidecarFrameSummary {
  frame: MotionCellFrame;
  cellsLength: number | null;
  cellsValid: boolean;
  classes: { figure: number; background: number; other: number };
}

function summarizeStreamedFrame(path: string, parsed: Record<string, unknown>, startOffset: number, endOffset: number): StreamedSidecarFrameSummary {
  const cells = Array.isArray(parsed.cells) ? parsed.cells : null;
  let cellsValid = cells !== null;
  const classes = { figure: 0, background: 0, other: 0 };
  if (cells !== null) {
    for (const cell of cells) {
      if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
          !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
          !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
          (cell.setupTop === null ? cell.setupUnder !== null || cell.class !== 'background'
            : cell.setupTop === cell.setupUnder || (cell.class !== 'figure' && cell.class !== 'other'))) cellsValid = false;
      else if (cell.class === 'figure' || cell.class === 'background' || cell.class === 'other') classes[cell.class]++;
    }
  }
  const frame = { ...parsed } as unknown as MotionCellFrame;
  Object.defineProperty(frame, 'cells', {
    enumerable: true,
    configurable: true,
    get(): MotionOpenCell[] {
      const slice = Buffer.allocUnsafe(endOffset - startOffset);
      const fd = openSync(path, 'r');
      try { readSync(fd, slice, 0, slice.length, startOffset); }
      finally { closeSync(fd); }
      const loaded = (JSON.parse(slice.toString('utf8')) as { cells: MotionOpenCell[] }).cells;
      Object.defineProperty(frame, 'cells', { value: loaded, enumerable: true, configurable: true, writable: true });
      return loaded;
    },
  });
  return { frame, cellsLength: cells === null ? null : cells.length, cellsValid, classes };
}

/**
 * Single-pass streamed reader for `seam-cells.json`: hashes raw byte chunks without allocating
 * a whole-file string or buffer, verifies the canonical streamed frame layout, and summarizes
 * each frame's cells one frame at a time.
 */
export function scanMotionSeamCellSidecarFile(path: string, expectedSha256: string, bad: (object: string, detail: string) => never, chunkBytes: number): StreamedSidecarFrameSummary[] {
  if (!Number.isSafeInteger(Math.floor(chunkBytes))) return bad(path, 'requires a finite chunk size within the safe integer range');
  // The caller can reduce the chunk size for boundary controls. Keep the normal memory bound for larger requests.
  const step = Math.min(8 * 1024 * 1024, Math.max(1, Math.floor(chunkBytes)));
  let fd: number;
  try { fd = openSync(path, 'r'); }
  catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
  const hash = createHash('sha256');
  let totalBytes = 0;
  let state: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 0;
  let failure: 'json' | 'layout' | null = null;
  let carry: Buffer = Buffer.alloc(0);
  let carryStartOffset = 0;
  let frameChunks: Buffer[] = [];
  let frameStartOffset = 0;
  let frameBytes = 0;
  const summaries: StreamedSidecarFrameSummary[] = [];
  try {
    const buf = Buffer.allocUnsafe(step);
    for (;;) {
      let n: number;
      try { n = readSync(fd, buf, 0, buf.length, totalBytes); }
      catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
      if (n === 0) break;
      const raw = buf.subarray(0, n);
      hash.update(raw);
      const rawStartOffset = totalBytes;
      totalBytes += n;
      if (failure !== null) continue;
      const chunk = carry.length === 0 ? raw : Buffer.concat([carry, raw]);
      const chunkBaseOffset = carry.length === 0 ? rawStartOffset : carryStartOffset;
      let lineStart = 0;
      while (lineStart < chunk.length && failure === null) {
        if (state === 4) {
          const runStart = lineStart;
          let closedFrame = false;
          while (lineStart < chunk.length) {
            const nl = chunk.indexOf(0x0a, lineStart);
            if (nl === -1) break;
            if (nl - lineStart >= 3 && chunk[lineStart] === 0x20 && chunk[lineStart + 1] === 0x20 && chunk[lineStart + 2] === 0x20) {
              if (frameBytes + (nl + 1 - runStart) > 0x7fff_ff00) { failure = 'layout'; closedFrame = true; break; }
              lineStart = nl + 1;
              continue;
            }
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
            }
            const closeLine = chunk.subarray(lineStart, nl).toString('utf8');
            const closeLineFileOffset = chunkBaseOffset + lineStart;
            lineStart = nl + 1;
            if (closeLine !== '  },' && closeLine !== '  }') { failure = 'layout'; closedFrame = true; break; }
            frameChunks.push(Buffer.from('  }'));
            const frameEndOffset = closeLineFileOffset + 3;
            const frameText = Buffer.concat(frameChunks).toString('utf8');
            frameChunks = [];
            frameBytes = 0;
            let parsed: unknown;
            try { parsed = JSON.parse(frameText) as unknown; }
            catch { failure = 'json'; closedFrame = true; break; }
            if (!isRecord(parsed) || `  ${JSON.stringify(parsed, null, 1).replaceAll('\n', '\n  ')}` !== frameText) {
              failure = 'layout';
              closedFrame = true;
              break;
            }
            summaries.push(summarizeStreamedFrame(path, parsed, frameStartOffset, frameEndOffset));
            state = closeLine === '  },' ? 3 : 5;
            closedFrame = true;
            break;
          }
          if (!closedFrame) {
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
              if (frameBytes > 0x7fff_ff00) failure = 'layout';
            }
            break;
          }
        } else {
          const nl = chunk.indexOf(0x0a, lineStart);
          if (nl === -1) break;
          const lineFileOffset = chunkBaseOffset + lineStart;
          const line = chunk.subarray(lineStart, nl).toString('utf8');
          lineStart = nl + 1;
          if (state === 0) {
            if (line === '{') state = 1;
            else failure = 'layout';
          } else if (state === 1) {
            if (line === ' "spec": "rig-parts-seam-cells/1",') state = 2;
            else failure = 'layout';
          } else if (state === 2) {
            if (line === ' "frames": []') state = 6;
            else if (line === ' "frames": [') state = 3;
            else failure = 'layout';
          } else if (state === 3) {
            if (line === '  {') {
              frameChunks = [Buffer.from('  {\n')];
              frameBytes = 4;
              frameStartOffset = lineFileOffset;
              state = 4;
            } else failure = 'layout';
          } else if (state === 5) {
            if (line === ' ]') state = 6;
            else failure = 'layout';
          } else if (state === 6) {
            if (line === '}') state = 7;
            else failure = 'layout';
          } else {
            failure = 'layout';
          }
        }
      }
      if (failure === null) {
        if (lineStart < chunk.length) {
          carry = Buffer.from(chunk.subarray(lineStart));
          carryStartOffset = chunkBaseOffset + lineStart;
          if (carry.length > 4 * 1024 * 1024) failure = 'layout';
        } else {
          carry = Buffer.alloc(0);
          carryStartOffset = totalBytes;
        }
      }
    }
  } finally {
    closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (digest !== expectedSha256) bad(path, `SHA-256 is ${digest}; required ${expectedSha256}`);
  if (failure !== null || state !== 7 || carry.length !== 0) {
    if (totalBytes <= 4 * 1024 * 1024) {
      let value: unknown;
      try { value = JSON.parse(readFileSync(path, 'utf8')) as unknown; }
      catch { return bad(path, 'requires a JSON rig-parts-seam-cells/1 document'); }
      if (!isRecord(value) || value.spec !== 'rig-parts-seam-cells/1' || !Array.isArray(value.frames)) {
        return bad(path, 'requires rig-parts-seam-cells/1 frames');
      }
      return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
    }
    if (failure === 'json') return bad(path, 'requires a JSON rig-parts-seam-cells/1 document');
    return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
  }
  return summaries;
}
