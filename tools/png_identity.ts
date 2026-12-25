/**
 * What a frozen PNG is held to: its decoded pixels, not its file bytes (issue #1740).
 *
 * A PNG's bytes are the pixels as one deflate implementation packed them. Bun 1.5.0's
 * zlib packs the same scanlines into other bytes than Bun 1.4.5's (#1739), so a frozen
 * file hash fails on a change of deflate with no pixel moved. The writers use the deflate
 * core carries (#1747); a file from another writer need not. The decoder is the package's
 * one PNG reader, `src/raster/png.ts`. Emitted `sha256` fields stay file hashes;
 * only a comparison against a frozen value reads through here.
 */
import { createHash } from 'node:crypto';
import { decodePngBytes } from '../src/raster/png.ts';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** sha256 over the size, the IHDR's bit depth and colour type, and the straight RGBA the reader decodes. */
export function pngPixelIdentity(bytes: Uint8Array, label: string): string {
  const { width, height, data } = decodePngBytes(bytes, label);
  // decodePngBytes has accepted the file, so its IHDR is the first chunk: depth at byte 24, colour type at 25.
  return createHash('sha256').update(`${width}x${height} depth ${bytes[24]} colour ${bytes[25]}\n`).update(data).digest('hex');
}

/**
 * A recorded file hash as the pixel identity of the file it names. A hash that is not
 * that file's is returned as recorded, so a comparison still fails on it.
 */
export function recordedPixelIdentity(recorded: string, bytes: Uint8Array, label: string): string {
  return sha256(bytes) === recorded ? pngPixelIdentity(bytes, label) : recorded;
}

interface PaintedManifest { json: string; painting: Uint8Array }

/**
 * The built parts.json text to compare with the expected one: `painting_in_rig.sha256`
 * reads as the expected value when each manifest records its own painting's file hash and
 * the two paintings hold the same pixels. Every other byte, and every other case, is the
 * built text unchanged.
 */
export function builtPartsOverPixels(expected: PaintedManifest, built: PaintedManifest): string {
  const recorded = (json: string): string | undefined => (JSON.parse(json) as { painting_in_rig?: { sha256?: string } }).painting_in_rig?.sha256;
  const want = recorded(expected.json), got = recorded(built.json);
  if (want === undefined || got === undefined || want === got) return built.json;
  if (sha256(expected.painting) !== want || sha256(built.painting) !== got) return built.json;
  if (pngPixelIdentity(expected.painting, 'expected painting') !== pngPixelIdentity(built.painting, 'built painting')) return built.json;
  return built.json.replace(got, want);
}
