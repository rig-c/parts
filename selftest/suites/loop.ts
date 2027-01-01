import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { PNG_SIGNATURE, pngChunk } from '@rig-c/core/plate';
import type { writeCheckRig as originalWriteCheckRig } from '../../fixtures/checkrig.ts';
import { type AnimFrame, chunkTypes, deflateScanlines, encodeApng, encodeIndexedApng } from '../../src/apng.ts';
import { loopCheckLine, loopStage } from '../../src/build.ts';
import { readFrameSet } from '../../src/check.ts';
import { encodeGif } from '../../src/gif.ts';
import { decodePngBytes, encodePngBytes, newRaster, type Raster } from '../../src/raster/index.ts';
import { counter, section, threw } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

// ---------------------------------------------------------------------------
// loop: the APNG and GIF encoders, read back by decoders written here
// ---------------------------------------------------------------------------

interface DecodedFrame {
  image: Raster;
  /** Display time in the file's own unit: APNG delay_num over delay_den as seconds, GIF centiseconds. */
  delay: number;
}

function be32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
}

function unfilter(raw: Uint8Array, w: number, h: number): Uint8Array {
  const stride = w * 4;
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const type = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= 4 ? out[y * stride + i - 4] : 0;
      const b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = i >= 4 && y > 0 ? out[(y - 1) * stride + i - 4] : 0;
      const p = a + b - c;
      const pr = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >>> 1 : pr;
      out[y * stride + i] = (x + pred) & 255;
    }
  }
  return out;
}

/** A minimal APNG reader: 8-bit RGBA only, dispose NONE, blend SOURCE or OVER on opaque-or-cleared pixels. */
function decodeApng(bytes: Uint8Array): { frames: DecodedFrame[]; numFrames: number; plays: number } {
  let at = 8;
  let w = 0;
  let h = 0;
  let numFrames = -1;
  let plays = -1;
  let canvas = new Uint8Array(0);
  let pending: { x: number; y: number; w: number; h: number; delay: number; blend: number; data: Uint8Array[] } | null = null;
  const frames: DecodedFrame[] = [];
  const flush = (): void => {
    if (pending === null) return;
    const px = unfilter(new Uint8Array(inflateSync(Buffer.concat(pending.data))), pending.w, pending.h);
    for (let y = 0; y < pending.h; y++) {
      for (let x = 0; x < pending.w; x++) {
        const s = (y * pending.w + x) * 4;
        const d = ((pending.y + y) * w + pending.x + x) * 4;
        if (pending.blend === 1 && px[s + 3] === 0) continue;
        canvas.set(px.subarray(s, s + 4), d);
      }
    }
    frames.push({ image: { width: w, height: h, data: new Uint8ClampedArray(canvas) }, delay: pending.delay });
    pending = null;
  };
  while (at < bytes.length) {
    const len = be32(bytes, at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      w = be32(body, 0);
      h = be32(body, 4);
      canvas = new Uint8Array(w * h * 4);
    } else if (type === 'acTL') {
      numFrames = be32(body, 0);
      plays = be32(body, 4);
    } else if (type === 'fcTL') {
      flush();
      pending = { w: be32(body, 4), h: be32(body, 8), x: be32(body, 12), y: be32(body, 16), delay: ((body[20] << 8) | body[21]) / ((body[22] << 8) | body[23]), blend: body[25], data: [] };
    } else if (type === 'IDAT' || type === 'fdAT') pending?.data.push(type === 'IDAT' ? body : body.subarray(4));
    else if (type === 'IEND') flush();
    at += 12 + len;
  }
  return { frames, numFrames, plays };
}

/** The same APNG with each frame's data repacked by the runtime's zlib at level 0: other bytes, the same pixels (LP13's plant). */
function redeflated(bytes: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [PNG_SIGNATURE];
  for (let at = 8; at < bytes.length; at += 12 + be32(bytes, at)) {
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + be32(bytes, at));
    const head = type === 'IDAT' ? 0 : type === 'fdAT' ? 4 : body.length;
    out.push(pngChunk(type, head === body.length ? body : Buffer.concat([body.subarray(0, head), deflateSync(inflateSync(body.subarray(head)), { level: 0 })])));
  }
  return new Uint8Array(Buffer.concat(out));
}

/** A minimal GIF LZW decoder, written independently of `src/gif.ts`'s encoder. */
function lzwDecode(data: Uint8Array, minCode: number, count: number): Uint8Array {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out = new Uint8Array(count);
  let n = 0;
  let size = minCode + 1;
  let dict: number[][] = [];
  const reset = (): void => {
    dict = [];
    for (let i = 0; i < clear; i++) dict.push([i]);
    dict.push([], []);
    size = minCode + 1;
  };
  reset();
  let prev: number[] | null = null;
  let bitPos = 0;
  const total = data.length * 8;
  while (bitPos + size <= total) {
    let code = 0;
    for (let i = 0; i < size; i++) code |= ((data[(bitPos + i) >> 3] >> ((bitPos + i) & 7)) & 1) << i;
    bitPos += size;
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code];
    else if (code === dict.length && prev !== null) entry = [...prev, prev[0]];
    else throw new Error(`LZW code ${code} with a table of ${dict.length}`);
    for (const v of entry) if (n < count) out[n++] = v;
    if (prev !== null && dict.length < 4096) dict.push([...prev, entry[0]]);
    if (dict.length === 1 << size && size < 12) size++;
    prev = entry;
  }
  if (n !== count) throw new Error(`LZW decoded ${n} index(es); the frame needs ${count}`);
  return out;
}

/** A minimal GIF89a reader: global palette, GCE transparency and delay, disposal "do not dispose". */
function decodeGif(b: Uint8Array): { frames: DecodedFrame[]; loops: number | null } {
  const w = b[6] | (b[7] << 8);
  const h = b[8] | (b[9] << 8);
  const gct = b[10] & 0x80 ? 3 * (1 << ((b[10] & 7) + 1)) : 0;
  const palette = b.subarray(13, 13 + gct);
  let at = 13 + gct;
  const canvas = new Uint8ClampedArray(w * h * 4);
  const frames: DecodedFrame[] = [];
  let delay = 0;
  let transparent = -1;
  let loops: number | null = null;
  const blocks = (): Uint8Array => {
    const parts: number[] = [];
    while (b[at] !== 0) {
      const n = b[at];
      for (let i = 1; i <= n; i++) parts.push(b[at + i]);
      at += n + 1;
    }
    at++;
    return new Uint8Array(parts);
  };
  while (at < b.length && b[at] !== 0x3b) {
    if (b[at] === 0x21 && b[at + 1] === 0xf9) {
      transparent = b[at + 3] & 1 ? b[at + 6] : -1;
      delay = b[at + 4] | (b[at + 5] << 8);
      at += 8;
    } else if (b[at] === 0x21) {
      const label = b[at + 1];
      at += 2;
      const body = blocks();
      if (label === 0xff && body.length >= 14) loops = body[12] | (body[13] << 8);
    } else if (b[at] === 0x2c) {
      const x0 = b[at + 1] | (b[at + 2] << 8);
      const y0 = b[at + 3] | (b[at + 4] << 8);
      const fw = b[at + 5] | (b[at + 6] << 8);
      const fh = b[at + 7] | (b[at + 8] << 8);
      at += 10;
      const minCode = b[at++];
      const ix = lzwDecode(blocks(), minCode, fw * fh);
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const v = ix[y * fw + x];
          if (v === transparent) continue;
          canvas.set([palette[v * 3], palette[v * 3 + 1], palette[v * 3 + 2], 255], ((y0 + y) * w + x0 + x) * 4);
        }
      }
      frames.push({ image: { width: w, height: h, data: new Uint8ClampedArray(canvas) }, delay });
    } else throw new Error(`GIF byte ${at} is 0x${b[at].toString(16)}; a block introducer is required`);
  }
  return { frames, loops };
}

function channelError(a: Raster, b: Raster): { max: number; mean: number } {
  let max = 0;
  let sum = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    for (let c = 0; c < 3; c++) {
      const e = Math.abs(a.data[p * 4 + c] - b.data[p * 4 + c]);
      if (e > max) max = e;
      sum += e;
    }
  }
  return { max, mean: sum / (a.width * a.height * 3) };
}

/** A deterministic pseudo-random sequence (a 32-bit LCG) — the selftest reads no randomness either. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };
}

/** Undo PNG scanline filters over `height` rows of `stride` bytes, `bpp` bytes to the left neighbour. */
function unfilterRows(raw: Uint8Array, stride: number, height: number, bpp: number): Uint8Array {
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= bpp ? out[y * stride + i - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? out[(y - 1) * stride + i - bpp] : 0;
      const p = a + b - c;
      const pr = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >>> 1 : pr;
      out[y * stride + i] = (x + pred) & 255;
    }
  }
  return out;
}

interface IndexedApngRead {
  /** Every structural fact the controls name, as text, so a failing detail quotes it. */
  faults: string[];
  colourType: number;
  bitDepth: number;
  entries: number;
  trns: number[] | null;
  numFrames: number;
  plays: number;
  frames: DecodedFrame[];
}

/**
 * A minimal indexed APNG reader written independently of `encodeIndexedApng`:
 * a chunk walker (signature, CRC-free lengths, IHDR, PLTE, tRNS, acTL, the
 * fcTL/fdAT sequence) and a decoder for colour type 3 at any bit depth,
 * dispose NONE, blend SOURCE or OVER (OVER skipping alpha-0 entries, which is
 * exact only when every other written entry is opaque — the reader checks that
 * too, as a fault).
 */
function readIndexedApng(bytes: Uint8Array): IndexedApngRead {
  const faults: string[] = [];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!sig.every((v, i) => bytes[i] === v)) faults.push('no PNG signature');
  let at = 8;
  let w = 0;
  let h = 0;
  let colourType = -1;
  let bitDepth = -1;
  let palette = new Uint8Array(0);
  let trns: number[] | null = null;
  let numFrames = -1;
  let plays = -1;
  let expectSeq = 0;
  let canvas = new Uint8ClampedArray(0);
  let pending: { x: number; y: number; w: number; h: number; delay: number; blend: number; data: Uint8Array[] } | null = null;
  const frames: DecodedFrame[] = [];
  const seq = (n: number, type: string): void => {
    if (n !== expectSeq) faults.push(`${type} sequence ${n} where ${expectSeq} is next`);
    expectSeq = n + 1;
  };
  const flush = (): void => {
    if (pending === null) return;
    const stride = Math.ceil((pending.w * bitDepth) / 8);
    const rows = unfilterRows(new Uint8Array(inflateSync(Buffer.concat(pending.data))), stride, pending.h, 1);
    const perByte = 8 / bitDepth;
    for (let y = 0; y < pending.h; y++) {
      for (let x = 0; x < pending.w; x++) {
        const byte = rows[y * stride + Math.floor(x / perByte)];
        const ix = (byte >> (8 - bitDepth * ((x % perByte) + 1))) & ((1 << bitDepth) - 1);
        if (ix * 3 >= palette.length) faults.push(`index ${ix} past a palette of ${palette.length / 3}`);
        const alpha = trns !== null && ix < trns.length ? trns[ix] : 255;
        if (pending.blend === 1 && alpha === 0) continue;
        if (pending.blend === 1 && alpha !== 255) faults.push(`OVER frame writes translucent entry ${ix}`);
        canvas.set([palette[ix * 3], palette[ix * 3 + 1], palette[ix * 3 + 2], alpha], ((pending.y + y) * w + pending.x + x) * 4);
      }
    }
    frames.push({ image: { width: w, height: h, data: new Uint8ClampedArray(canvas) }, delay: pending.delay });
    pending = null;
  };
  while (at + 8 <= bytes.length) {
    const len = be32(bytes, at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      w = be32(body, 0);
      h = be32(body, 4);
      bitDepth = body[8];
      colourType = body[9];
      canvas = new Uint8ClampedArray(w * h * 4);
    } else if (type === 'PLTE') {
      palette = body.slice();
      if (len % 3 !== 0 || len / 3 > 256 || len === 0) faults.push(`PLTE of ${len} bytes`);
    } else if (type === 'tRNS') {
      trns = [...body];
      if (trns.length > palette.length / 3) faults.push(`tRNS of ${trns.length} entries for a palette of ${palette.length / 3}`);
    } else if (type === 'acTL') {
      numFrames = be32(body, 0);
      plays = be32(body, 4);
    } else if (type === 'fcTL') {
      flush();
      seq(be32(body, 0), 'fcTL');
      pending = { w: be32(body, 4), h: be32(body, 8), x: be32(body, 12), y: be32(body, 16), delay: ((body[20] << 8) | body[21]) / ((body[22] << 8) | body[23]), blend: body[25], data: [] };
    } else if (type === 'IDAT') pending?.data.push(body);
    else if (type === 'fdAT') {
      seq(be32(body, 0), 'fdAT');
      pending?.data.push(body.subarray(4));
    } else if (type === 'IEND') flush();
    at += 12 + len;
  }
  if (colourType !== 3) faults.push(`IHDR colour type ${colourType}`);
  if (trns === null) faults.push('no tRNS');
  if (numFrames !== frames.length) faults.push(`acTL says ${numFrames} frame(s), ${frames.length} decoded`);
  return { faults, colourType, bitDepth, entries: palette.length / 3, trns, numFrames, plays, frames };
}

/** Per-channel R, G, B error over a whole frame list, and alpha's max, the way `loop` states it. */
function framesError(got: readonly DecodedFrame[], want: readonly Raster[]): { max: number; mean: number; alphaMax: number } {
  let max = 0;
  let alphaMax = 0;
  let sum = 0;
  let count = 0;
  want.forEach((im, f) => {
    const d = got[f]?.image.data;
    for (let p = 0; p < im.width * im.height; p++) {
      for (let c = 0; c < 4; c++) {
        const e = Math.abs(im.data[p * 4 + c] - (d === undefined ? -999 : d[p * 4 + c]));
        if (c === 3) alphaMax = Math.max(alphaMax, e);
        else {
          max = Math.max(max, e);
          sum += e;
          count++;
        }
      }
    }
  });
  return { max, mean: count === 0 ? 0 : sum / count, alphaMax };
}

function runLoopSuite(
  writeCheckRig: typeof originalWriteCheckRig,
  runCli: (args: string[]) => { status: number; out: string },
): number {
  section('loop: the APNG and GIF encoders, read back');
  const { say, bad } = counter();
  const dir = temp('loop');
  try {
    // A real frame set: the check fixture's idle, rendered by the installed rigc.
    const rig = join(dir, 'rig');
    writeCheckRig(rig);
    const checked = runCli(['check', '--rig', rig, '--out', join(dir, 'out')]);
    const set = readFrameSet(join(dir, 'out', 'idle_frames'));
    const src = set.frames.map((f) => f.image);

    const apngPath = join(dir, 'idle.png');
    const apng = runCli(['loop', '--frames', join(dir, 'out', 'idle_frames'), '--out', apngPath]);
    const bytes = existsSync(apngPath) ? new Uint8Array(readFileSync(apngPath)) : new Uint8Array(0);
    const types = bytes.length > 0 ? chunkTypes(bytes) : [];
    const shape = types.join(',').replace(/(,fcTL,fdAT)+/, ',(fcTL,fdAT)*');
    const plain = bytes.length > 0 ? decodePngBytes(bytes, apngPath) : null;
    const f0 = plain !== null && Buffer.compare(Buffer.from(plain.data), Buffer.from(src[0].data)) === 0;
    say(
      'LP01_THE_APNG_IS_ACTL_FCTL_IDAT_THEN_FCTL_FDAT_AND_RIGCS_PNG_READER_SEES_FRAME_ZERO',
      checked.status === 0 && apng.status === 0 && shape === 'IHDR,acTL,fcTL,IDAT,(fcTL,fdAT)*,IEND' && f0,
      `check exit ${checked.status}, loop exit ${apng.status}; chunks ${shape}; rig-c's decodePng on the APNG ${plain === null ? 'read nothing' : `reads ${plain.width}x${plain.height}, ${f0 ? 'equal to' : 'NOT equal to'} f0000.png`}`,
      'a decoder that knows nothing of APNG shows the default image, so frame 0 has to be the IDAT — and the one PNG reader in this package has to read the file at all',
    );

    const dec = bytes.length > 0 ? decodeApng(bytes) : { frames: [], numFrames: -1, plays: -1 };
    const closes = src.length > 1 && Buffer.compare(Buffer.from(src[0].data), Buffer.from(src[src.length - 1].data)) === 0;
    const expected = closes ? src.slice(0, -1) : src;
    const lossless = dec.frames.length === expected.length && dec.frames.every((f, i) => Buffer.compare(Buffer.from(f.image.data), Buffer.from(expected[i].data)) === 0);
    const totalTime = dec.frames.reduce((s, f) => s + f.delay, 0);
    say(
      'LP02_EVERY_APNG_FRAME_DECODES_EXACT_AND_THE_DUPLICATED_LAST_FRAME_IS_DROPPED_SAYING_SO',
      closes && lossless && dec.numFrames === dec.frames.length && dec.plays === 0 && Math.abs(totalTime - expected.length / set.fps) < 1e-9 && apng.out.includes('is dropped'),
      `${src.length} rendered frame(s), last ${closes ? 'equals' : 'differs from'} frame 0; decoded ${dec.frames.length} (acTL says ${dec.numFrames}, plays ${dec.plays}), ${lossless ? 'all byte-exact' : 'NOT exact'}, ${totalTime.toFixed(4)}s per loop`,
      'the rendered idle ends on the pose it starts with (that is what check measured), so a loop that also showed the last frame would hold that pose for two ticks; the reader here is independent of the writer',
    );

    const gifPath = join(dir, 'idle.gif');
    const gif = runCli(['loop', '--frames', join(dir, 'out', 'idle_frames', 'idle'), '--out', gifPath]);
    const g = existsSync(gifPath) ? decodeGif(new Uint8Array(readFileSync(gifPath))) : { frames: [], loops: null };
    const stated = /frame 0 max (\d+), mean ([\d.]+); all frames max (\d+), mean ([\d.]+)/.exec(gif.out);
    const e0 = g.frames.length > 0 ? channelError(g.frames[0].image, src[0]) : { max: -1, mean: -1 };
    const eAll = g.frames.map((f, i) => channelError(f.image, expected[i]));
    const worst = Math.max(...eAll.map((e) => e.max));
    say(
      'LP03_THE_GIF_DECODES_BACK_WITHIN_THE_PALETTE_ERROR_IT_STATES',
      gif.status === 0 && stated !== null && g.loops === 0 && g.frames.length === expected.length && e0.max === Number(stated[1]) && e0.mean.toFixed(3) === stated[2] && worst <= Number(stated[3]),
      `exit ${gif.status}; stated ${stated === null ? 'nothing' : stated[0]}; decoded ${g.frames.length} frame(s), loop count ${g.loops}; frame 0 measured max ${e0.max}, mean ${e0.mean.toFixed(3)}; worst frame max ${worst}`,
      'a GIF is 255 colours, so it is lossy by construction; what is checkable is that the error printed is the error in the file, read back by a decoder that shares nothing with the encoder',
    );

    const idxPath = join(dir, 'idle-indexed.png');
    const idx = runCli(['loop', '--frames', join(dir, 'out', 'idle_frames'), '--out', idxPath, '--palette']);
    const ib = existsSync(idxPath) ? new Uint8Array(readFileSync(idxPath)) : new Uint8Array(0);
    const ir = ib.length > 0 ? readIndexedApng(ib) : null;
    const iStated = /all frames\): max (\d+), mean ([\d.]+); alpha max (\d+)/.exec(idx.out);
    const iErr = ir === null ? null : framesError(ir.frames, expected);
    const iPlain = ib.length > 0 ? decodePngBytes(ib, idxPath) : null;
    const iF0 = iPlain !== null && ir !== null && ir.frames.length > 0 && Buffer.compare(Buffer.from(iPlain.data), Buffer.from(ir.frames[0].image.data)) === 0;
    const iTime = ir === null ? -1 : ir.frames.reduce((t, f) => t + f.delay, 0);
    say(
      'LP07_THE_INDEXED_APNG_OF_A_RENDERED_IDLE_DECODES_BACK_TO_THE_ERROR_IT_STATES_OVER_EVERY_FRAME',
      idx.status === 0 &&
        ir !== null &&
        ir.faults.length === 0 &&
        iStated !== null &&
        iErr !== null &&
        ir.frames.length === expected.length &&
        ir.plays === 0 &&
        iErr.max === Number(iStated[1]) &&
        iErr.mean.toFixed(3) === iStated[2] &&
        iErr.alphaMax === Number(iStated[3]) &&
        iF0 &&
        Math.abs(iTime - expected.length / set.fps) < 1e-9 &&
        idx.out.includes('is dropped'),
      `exit ${idx.status}; stated ${iStated === null ? 'nothing' : iStated[0]}; read ${ir === null ? 'nothing' : `colour type ${ir.colourType}, ${ir.bitDepth}-bit, ${ir.entries} entries, ${ir.frames.length} frame(s), plays ${ir.plays}, faults [${ir.faults.slice(0, 3).join('; ')}]`}; measured over every frame max ${iErr?.max}, mean ${iErr?.mean.toFixed(3)}, alpha max ${iErr?.alphaMax}; rig-c's decodePng frame 0 ${iF0 ? 'equals' : 'does NOT equal'} the reader's; ${iTime.toFixed(4)}s per loop`,
      'the indexed file is the README artifact and is lossy by construction, so the one checkable claim is that the error it prints is the error in the file — over all frames, not frame 0 — read back by a reader that shares nothing with the writer',
    );

    // Hand-computable: four colours, a repeated frame, and a noise frame long enough to reset the LZW table.
    const W = 40;
    const H = 30;
    const flat = (rgb: [number, number, number], mark: number): Raster => {
      const r = newRaster(W, H);
      for (let p = 0; p < W * H; p++) r.data.set(p % W < mark ? [250, 250, 250, 255] : [...rgb, 255], p * 4);
      return r;
    };
    const next = lcg(7);
    const noise = newRaster(W * 5, H * 5);
    for (let p = 0; p < noise.width * noise.height; p++) {
      const v = next() % 200;
      noise.data.set([v, (v * 3) % 256, 255 - v, 255], p * 4);
    }
    const a = flat([200, 30, 30], 10);
    const b2 = flat([30, 30, 200], 20);
    const seq: AnimFrame[] = [a, a, b2, flat([30, 200, 30], 5)].map((image) => ({ image, ticks: 1 }));
    const small = encodeGif(seq, 12);
    const sd = decodeGif(small.bytes);
    const exact = sd.frames.length === 3 && [a, b2, seq[3].image].every((im, i) => channelError(sd.frames[i].image, im).max === 0);
    const delays = sd.frames.map((f) => f.delay);
    const big = encodeGif([{ image: noise, ticks: 1 }], 12);
    const bd = decodeGif(big.bytes);
    const noiseExact = bd.frames.length === 1 && channelError(bd.frames[0].image, noise).max === 0;
    say(
      'LP04_FRAMES_OF_AT_MOST_255_COLOURS_DECODE_EXACT_THE_REPEAT_IS_MERGED_AND_THE_LZW_TABLE_RESETS',
      exact && delays.join(',') === '17,8,8' && small.stats.all.max === 0 && noiseExact && big.stats.distinct === 200 && big.bytes.length > 4096,
      `4 frames of 4 colours -> ${sd.frames.length} decoded, ${exact ? 'exact' : 'NOT exact'}, delays ${delays.join(',')} cs (the repeat merged: round(200/12) - 0, then 8, 8); a ${noise.width}x${noise.height} frame of ${big.stats.distinct} colours -> ${big.bytes.length} bytes, ${noiseExact ? 'exact' : 'NOT exact'}`,
      'with no more colours than the palette holds a GIF has no excuse for error, so any is an encoder defect; 30,000 noise pixels outrun the 4096-code table, which is the path a small fixture never takes',
    );

    const open = [a, b2, flat([30, 200, 30], 5)];
    const openDir = join(dir, 'open', 'idle');
    mkdirSync(openDir, { recursive: true });
    open.forEach((im, i) => writeFileSync(join(openDir, `f${String(i).padStart(4, '0')}.png`), encodePngBytes(im)));
    writeFileSync(
      join(dir, 'open', 'frames.json'),
      JSON.stringify({ spec: 'rigc-frames/1', background: [232, 232, 232, 255], viewport: { x: 0, y: 0, width: W, height: H, scale: 1, pixelWidth: W, pixelHeight: H }, sets: [{ dir: 'idle', animation: 'idle', fps: 12, sampled: 3, written: 3, stride: 1, duration: 2 / 12 }] }),
    );
    const kept = runCli(['loop', '--frames', join(dir, 'open'), '--out', join(dir, 'open.png')]);
    const keptFrames = existsSync(join(dir, 'open.png')) ? decodeApng(new Uint8Array(readFileSync(join(dir, 'open.png')))).frames.length : -1;
    say(
      'LP05_A_LOOP_THAT_DOES_NOT_CLOSE_KEEPS_EVERY_FRAME_AND_SAYS_SO',
      kept.status === 0 && keptFrames === 3 && kept.out.includes('differs from f0000.png') && !kept.out.includes('is dropped'),
      `exit ${kept.status}; ${keptFrames} frame(s) in the APNG for 3 rendered`,
      'the drop is a consequence of a measured equality, not a habit: when the last frame is not frame 0, dropping it would cut a real pose',
    );

    // Issue #325: the jump line names its cause and its figures. The open set by hand: f0000 is white in columns 0-9 and
    // (200,30,30) after, f0002 white in 0-4 and (30,200,30) after, so columns 5-9 differ by 220 (250 vs 30) and 10-39 by
    // 170; max |d| 220, and 35 columns x 30 rows = 1050 px over 40. The planted negative is a set that closes ([a, b2, a]):
    // told the rig holds physics, it must still drop its end frame and print no jump and no remedy.
    const jumpWith = (frames: string, physics: number | undefined): string[] => {
      const lines: string[] = [];
      loopStage(frames, join(dir, 'jump.png'), 'apng', (l) => lines.push(l), undefined, physics);
      return lines.filter((l) => l.includes('f0000.png'));
    };
    const closedDir = join(dir, 'closed', 'idle');
    mkdirSync(closedDir, { recursive: true });
    [a, b2, a].forEach((im, i) => writeFileSync(join(closedDir, `f${String(i).padStart(4, '0')}.png`), encodePngBytes(im)));
    writeFileSync(join(dir, 'closed', 'frames.json'), readFileSync(join(dir, 'open', 'frames.json')));
    const figures = 'f0002.png differs from f0000.png by max |d| 220, 1050 px over 40, so every frame is kept and the loop will jump at the wrap';
    const phys = jumpWith(join(dir, 'open'), 2);
    const none = jumpWith(join(dir, 'open'), 0);
    const unknown = jumpWith(join(dir, 'open'), undefined);
    const closedPhys = jumpWith(join(dir, 'closed'), 2);
    const remedy = '`build --loop --lead-in <n>`';
    say(
      'LP11_THE_JUMP_AT_THE_WRAP_NAMES_ITS_FIGURES_ITS_CAUSE_AND_WITH_PHYSICS_THE_LEAD_IN',
      phys.length === 1 &&
        phys[0].startsWith(`  ${figures}: the rig holds 2 physics constraint(s), and rigc's render starts every one at rest at frame 0`) &&
        phys[0].includes(remedy) &&
        phys[0].includes('docs/AUTHORING.md §5') &&
        none.length === 1 &&
        none[0].startsWith(`  ${figures}: the rig holds no physics constraint`) &&
        none[0].includes('CHECK_LOOP_CLOSES') &&
        !none[0].includes(remedy) &&
        unknown.length === 1 &&
        unknown[0].startsWith(`  ${figures}; the frames alone do not say why`) &&
        unknown[0].includes(remedy) &&
        unknown[0].includes('CHECK_LOOP_CLOSES') &&
        closedPhys.length === 1 &&
        closedPhys[0].includes('equals f0000.png byte for byte, so it is dropped') &&
        !closedPhys[0].includes('jump') &&
        !closedPhys[0].includes(remedy),
      `physics 2: ${phys.join(' | ') || 'no line'}; physics 0: ${none.join(' | ') || 'no line'}; not known (loop --frames): ${unknown.join(' | ') || 'no line'}; planted closed set told physics 2: ${closedPhys.join(' | ') || 'no line'}`,
      "a consumer that has just read check's `max |d| 0` and then 'the loop will jump' needs the cause and the flag on the line that reports the jump; with no physics the lead-in settles nothing, so it is not offered, and a set that closes has no jump to explain whatever the rig holds",
    );

    // Issue #325, #1590: check's loop line says SKIP — physics-on frames not measured when physics constraints were
    // omitted and the physics-off reading closed, and FAIL when the physics-off reading itself did not close.
    const idle41 = { frames: 41, fps: 12, duration: 40 * (1 / 12), lastIndex: 40 };
    const checkPlain = loopCheckLine(idle41, 0, 0);
    const withPhys = loopCheckLine(idle41, 0, 29);
    const openWithPhys = loopCheckLine(idle41, 7, 29);
    say(
      'LP12_CHECKS_LOOP_LINE_STATES_SKIP_NOT_MEASURED_AND_LABELS_THE_PHYSICS_OFF_FIGURE',
      checkPlain === `loop: idle 41 frame(s) at 12 fps, f0000 vs f0040 (t = ${40 * (1 / 12)}s): max |d| 0 (0 required)` &&
        withPhys === `loop: SKIP — physics-on frames not measured (29 physics constraint(s) omitted, named on the \`loop physics:\` line; rendered with them, the ends need not meet — \`build --loop --lead-in <n>\`); physics-off idle 41 frame(s) at 12 fps, f0000 vs f0040 (t = ${40 * (1 / 12)}s): max |d| 0 (0 required)` &&
        withPhys.includes(remedy) &&
        openWithPhys === `loop: FAIL — physics-on frames not measured (29 physics constraint(s) omitted, named on the \`loop physics:\` line); physics-off idle 41 frame(s) at 12 fps, f0000 vs f0040 (t = ${40 * (1 / 12)}s): max |d| 7 (0 required)`,
      `no physics: ${checkPlain}; 29 constraints closed: ${withPhys}; 29 constraints open: ${openWithPhys}`,
      'issue #1590: with physics constraints omitted, a closed physics-off reading prints SKIP — physics-on frames not measured with the physics-off figure labelled as physics-off, an open physics-off reading prints FAIL, and a 0-physics rig keeps its exact line',
    );

    const openIdx = join(dir, 'open-indexed.png');
    const once = runCli(['loop', '--frames', join(dir, 'open'), '--out', openIdx, '--palette']);
    const first = existsSync(openIdx) ? new Uint8Array(readFileSync(openIdx)) : new Uint8Array(0);
    const twice = runCli(['loop', '--frames', join(dir, 'open'), '--out', openIdx, '--palette']);
    const second = existsSync(openIdx) ? new Uint8Array(readFileSync(openIdx)) : new Uint8Array(0);
    const or = first.length > 0 ? readIndexedApng(first) : null;
    const oPlain = first.length > 0 ? decodePngBytes(first, openIdx) : null;
    const oErr = or === null ? null : framesError(or.frames, open);
    const oStated = /all frames\): max (\d+), mean ([\d.]+); alpha max (\d+)/.exec(once.out);
    const oF0 = oPlain === null ? null : channelError(oPlain, open[0]);
    say(
      'LP08_A_THREE_FRAME_INDEXED_APNG_WALKS_AS_TYPE_3_WITH_ONE_PALETTE_TRNS_ACTL_3_AND_IN_ORDER_SEQUENCES_AND_TWO_RUNS_ARE_ONE_FILE',
      once.status === 0 &&
        twice.status === 0 &&
        or !== null &&
        or.faults.length === 0 &&
        or.colourType === 3 &&
        or.entries <= 256 &&
        or.trns !== null &&
        or.numFrames === 3 &&
        or.bitDepth === 4 &&
        oErr !== null &&
        oStated !== null &&
        oErr.max === Number(oStated[1]) &&
        oF0 !== null &&
        oF0.max <= Number(oStated[1]) &&
        oF0.max === 0 &&
        first.length > 0 &&
        Buffer.compare(Buffer.from(first), Buffer.from(second)) === 0,
      `exits ${once.status}, ${twice.status}; ${or === null ? 'nothing read' : `colour type ${or.colourType}, ${or.bitDepth}-bit, ${or.entries} PLTE entries, tRNS ${or.trns === null ? 'absent' : `[${or.trns.join(',')}]`}, acTL ${or.numFrames}, faults [${or.faults.join('; ')}]`}; stated ${oStated === null ? 'nothing' : oStated[0]}; rig-c's decodePng frame 0 max ${oF0?.max}; every frame max ${oErr?.max}; two runs ${Buffer.compare(Buffer.from(first), Buffer.from(second)) === 0 ? 'byte-identical' : 'DIFFERENT'} (${first.length} bytes)`,
      'four colours and the transparent entry are five, so the fewest bits that hold them are 4 and the palette has no excuse for error; the default image must be readable by the one PNG decoder in this package, which knows nothing of APNG',
    );

    const many = newRaster(30, 10);
    for (let p = 0; p < 300; p++) many.data.set([p % 256, Math.floor(p / 256) * 97 + ((p * 7) % 50), (p * 13) % 256, 255], p * 4);
    const manyDistinct = new Set(Array.from({ length: 300 }, (_, p) => many.data.slice(p * 4, p * 4 + 4).join(','))).size;
    const moved = newRaster(30, 10);
    moved.data.set(many.data);
    moved.data.set([255, 255, 255, 255], 0);
    const q = encodeIndexedApng(
      [
        { image: many, ticks: 1 },
        { image: moved, ticks: 1 },
      ],
      12,
    );
    const qr = readIndexedApng(q.bytes);
    const qErr = framesError(qr.frames, [many, moved]);
    say(
      'LP09_THREE_HUNDRED_DISTINCT_COLOURS_QUANTISE_TO_AT_MOST_256_ENTRIES_AND_THE_ERROR_REPORTED_IS_ABOVE_ZERO_AND_IS_THE_FILES',
      manyDistinct === 300 && qr.faults.length === 0 && qr.frames.length === 2 && q.stats.overFrames === 1 && qr.entries <= 256 && q.stats.entries === qr.entries && q.stats.all.max > 0 && qErr.max === q.stats.all.max && qErr.mean.toFixed(6) === q.stats.all.mean.toFixed(6) && qr.bitDepth === 8,
      `${manyDistinct} distinct colours -> ${qr.entries} entries (${q.stats.entries} stated), ${qr.bitDepth}-bit, ${qr.frames.length} frame(s), ${q.stats.overFrames} OVER; stated max ${q.stats.all.max}, mean ${q.stats.all.mean.toFixed(6)}; decoded max ${qErr.max}, mean ${qErr.mean.toFixed(6)}; faults [${qr.faults.join('; ')}]`,
      'a palette of 256 entries cannot hold 300 colours, so an error of 0 here would be a figure the encoder did not measure; the frame that moves one pixel exercises the OVER path on a lossy palette',
    );

    // Recorded from the encoder on `node:zlib` under Bun 1.4.5; the same encoder under Bun 1.5.0 wrote 308 bytes, e638ae01....
    const pinnedSha = 'cad1cd4971bebf0db44621a8829f4d7eef6aff7600668f9fc6c3b2116de73a86';
    const pinVerdict = (b: Uint8Array): { ok: boolean; line: string } => {
      const sha = createHash('sha256').update(b).digest('hex');
      return { ok: b.length === 274 && sha === pinnedSha, line: `${b.length} bytes, sha256 ${sha}` };
    };
    const pinned = encodeApng(
      [
        { image: many, ticks: 1 },
        { image: moved, ticks: 1 },
      ],
      12,
    ).bytes;
    const planted = redeflated(pinned);
    const pinnedFrames = decodeApng(pinned).frames, plantedFrames = decodeApng(planted).frames;
    const samePixels = pinnedFrames.length === 2 && plantedFrames.length === 2 && pinnedFrames.every((f, i) => Buffer.from(f.image.data).equals(Buffer.from(plantedFrames[i].image.data)));
    const asWritten = pinVerdict(pinned), stored = pinVerdict(planted);
    say(
      'LP13_THE_LOSSLESS_APNGS_BYTES_ARE_THE_ONES_THE_CARRIED_DEFLATE_WRITES_ON_ANY_RUNTIME',
      asWritten.ok && samePixels && !stored.ok,
      `encoder: ${asWritten.line} -> ${asWritten.ok ? 'accepted' : 'refused'}; planted, the same frames stored by the runtime's zlib (pixels ${samePixels ? 'equal' : 'DIFFER'}): ${stored.line} -> ${stored.ok ? 'accepted' : 'refused'}; 274 and ${pinnedSha} required`,
      "issue #1747: frame data deflated by the runtime's own zlib changes with a Bun release while every pixel stays the same",
    );

    const scanlines = new Uint8Array([1, 0, 1, 1, 1, 1]);
    const chosenFilters = inflateSync(deflateScanlines(2, 3, 1, scanlines, true));
    const expectedFilters = Buffer.from([0, 1, 0, 1, 1, 0, 2, 0, 0]);
    // Both plants encode the same pixels with a different filter choice.
    const earlyStop = Buffer.from([0, 1, 0, 1, 1, 0, 1, 1, 0]);
    const lateTie = Buffer.from([0, 1, 0, 1, 1, 0, 4, 0, 0]);
    const filtersMatch = (raw: Uint8Array): boolean => expectedFilters.equals(raw);
    say(
      'LP14_ADAPTIVE_PNG_FILTERING_KEEPS_THE_FIRST_ZERO_SCORE_AND_STILL_SEARCHES_AT_SCORE_ONE',
      filtersMatch(chosenFilters) && !filtersMatch(earlyStop) && !filtersMatch(lateTie),
      `scanlines [${chosenFilters.join(',')}]; premature stop [${earlyStop.join(',')}]; late tie [${lateTie.join(',')}]`,
      'on the repeated row, Up improves on Sub at score one and stays selected when Paeth ties it at zero',
    );

    const edge = newRaster(8, 4);
    for (let p = 0; p < 32; p++) edge.data.set([200, 40, 40, [0, 64, 128, 255][p % 4]], p * 4);
    const edge2 = newRaster(8, 4);
    edge2.data.set(edge.data);
    edge2.data.set([200, 40, 40, 32], 5 * 4);
    const t = encodeIndexedApng(
      [
        { image: edge, ticks: 1 },
        { image: edge2, ticks: 2 },
      ],
      12,
    );
    const tr = readIndexedApng(t.bytes);
    const tErr = framesError(tr.frames, [edge, edge2]);
    const palettesOnly = runCli(['loop', '--frames', join(dir, 'open'), '--out', join(dir, 'x.gif'), '--palette']);
    say(
      'LP10_GRADED_ALPHA_IS_KEPT_PER_ENTRY_A_TRANSLUCENT_CHANGE_BLENDS_SOURCE_AND_PALETTE_WITH_A_GIF_IS_REFUSED',
      tr.faults.length === 0 && tErr.max === 0 && tErr.alphaMax === 0 && t.stats.overFrames === 0 && tr.trns !== null && tr.trns.length > 1 && palettesOnly.status === 2 && palettesOnly.out.includes('--palette selects the indexed APNG'),
      `alpha 0/64/128/255 and 32 -> tRNS [${tr.trns?.join(',')}], decoded max ${tErr.max}, alpha max ${tErr.alphaMax}, OVER frames ${t.stats.overFrames}; faults [${tr.faults.join('; ')}]; --palette with .gif -> exit ${palettesOnly.status}`,
      'a translucent edge that went through a binary-alpha palette would print an alpha error the rendered idle never has; OVER would mix a translucent entry with what is under it, so that frame must be SOURCE',
    );

    const webp = runCli(['loop', '--frames', join(dir, 'open'), '--out', join(dir, 'x.webp')]);
    const translucent = flat([200, 30, 30], 0);
    translucent.data[3] = 128;
    const alphaRefused = threw(() => encodeGif([{ image: translucent, ticks: 1 }], 12));
    const sizeRefused = threw(() => encodeApng([{ image: a, ticks: 1 }, { image: noise, ticks: 1 }], 12));
    say(
      'LP06_WEBP_A_TRANSLUCENT_GIF_FRAME_AND_A_SIZE_CHANGE_ARE_REFUSED_BY_NAME',
      webp.status === 2 && webp.out.includes('VP8') && alphaRefused !== null && alphaRefused.includes('pixel 0,0 has alpha 128') && sizeRefused !== null && sizeRefused.includes(`frame 1 is ${noise.width}x${noise.height}`),
      `.webp -> exit ${webp.status}; translucent: ${alphaRefused ?? 'accepted'}; size change: ${sizeRefused ?? 'accepted'}`,
      'animated WebP is out of scope and says why; GIF has one bit of alpha, so a translucent pixel is refused rather than thresholded in silence',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runLoopSuite };
