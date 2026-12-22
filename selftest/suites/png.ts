import { deflateSync, inflateSync } from 'node:zlib';
import { pngChunk } from '@rig-c/core/plate';
import { createHash } from 'node:crypto';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { builtPartsOverPixels, pngPixelIdentity, recordedPixelIdentity } from '../../tools/png_identity.ts';
import { rgba } from '../raster-fixtures.ts';
import { counter, section, threw } from '../support.ts';

export function runPngSuite(): number {
  section('png: the rig-c codec');
  const { say, bad } = counter();
  const r = rgba(3, 2, [
    [255, 0, 0, 255],
    [0, 255, 0, 128],
    [0, 0, 255, 0],
    [1, 2, 3, 4],
    [250, 251, 252, 253],
    [0, 0, 0, 0],
  ]);
  const bytes = encodePngBytes(r);
  const again = encodePngBytes(r);
  const back = decodePngBytes(bytes, 'in-memory');
  say(
    'PN01_ENCODE_THEN_DECODE_IS_THE_SAME_PIXELS_AND_THE_SAME_BYTES_TWICE',
    back.width === 3 && back.height === 2 && Buffer.from(back.data).equals(Buffer.from(r.data)) && Buffer.from(bytes).equals(Buffer.from(again)),
    `a 3x2 RGBA raster with translucent and fully transparent pixels round-trips exactly, and two encodes are the same ${bytes.length} bytes`,
    'straight alpha must survive the codec untouched, and an output written twice must be the same file (determinism is a contract)',
  );

  const notPng = threw(() => decodePngBytes(new TextEncoder().encode('GIF89a not a png at all'), 'fake.png'));
  say(
    'PN02_A_FILE_THAT_IS_NOT_A_PNG_IS_REFUSED_NAMING_IT',
    notPng !== null && notPng.includes('fake.png'),
    `GIF bytes labelled fake.png: ${notPng ?? 'accepted'}`,
    "rig-c's assertPng names what a file is when it is not a PNG; without it the refusal is an inflate error about a file that was never one",
  );

  // Issue #1740. The same file with its one IDAT stored instead of compressed: other bytes, the same pixels.
  const chunkAt = (type: string): number => Buffer.from(bytes).indexOf(type, 0, 'latin1') - 4;
  const idatAt = chunkAt('IDAT'), iendAt = chunkAt('IEND');
  const scanlines = inflateSync(bytes.subarray(idatAt + 8, iendAt - 4));
  const stored = new Uint8Array(Buffer.concat([bytes.subarray(0, idatAt), pngChunk('IDAT', new Uint8Array(deflateSync(scanlines, { level: 0 }))), bytes.subarray(iendAt)]));
  const onePixelOff = encodePngBytes({ ...r, data: r.data.map((v, i) => (i === 0 ? v ^ 1 : v)) });
  const identity = pngPixelIdentity(bytes, 'png');
  // One opaque black pixel row as colour type 6 and as greyscale (type 0): the reader expands both to the same RGBA.
  const rgbaBlack = encodePngBytes(rgba(2, 1, [[0, 0, 0, 255], [0, 0, 0, 255]]));
  const ihdrAt = 8;
  const greyIhdr = new Uint8Array(rgbaBlack.subarray(ihdrAt + 8, ihdrAt + 21));
  greyIhdr[9] = 0;
  const greyBlack = new Uint8Array(Buffer.concat([rgbaBlack.subarray(0, ihdrAt), pngChunk('IHDR', greyIhdr), pngChunk('IDAT', new Uint8Array(deflateSync(new Uint8Array(3)))), pngChunk('IEND', new Uint8Array(0))]));
  const wide = encodePngBytes(rgba(2, 1, [[9, 9, 9, 255], [9, 9, 9, 255]])), tall = encodePngBytes(rgba(1, 2, [[9, 9, 9, 255], [9, 9, 9, 255]]));
  say(
    'PN03_PIXEL_IDENTITY_IGNORES_THE_DEFLATE_BYTES_AND_MOVES_WITH_A_PIXEL_THE_SIZE_OR_THE_COLOUR_TYPE',
    !Buffer.from(stored).equals(Buffer.from(bytes)) && pngPixelIdentity(stored, 'png') === identity &&
      pngPixelIdentity(onePixelOff, 'png') !== identity &&
      pngPixelIdentity(wide, 'png') !== pngPixelIdentity(tall, 'png') &&
      Buffer.from(decodePngBytes(greyBlack, 'grey').data).equals(Buffer.from(decodePngBytes(rgbaBlack, 'rgba').data)) &&
      pngPixelIdentity(greyBlack, 'grey') !== pngPixelIdentity(rgbaBlack, 'rgba'),
    `${bytes.length} and ${stored.length} bytes of the same pixels -> ${identity} and ${pngPixelIdentity(stored, 'png')}; one level off -> ${pngPixelIdentity(onePixelOff, 'png')}; 2x1 against 1x2 and RGBA against greyscale of the same decoded values part`,
    'issue #1740: a frozen PNG is held to its pixels, so a runtime that deflates them otherwise moves nothing and one changed pixel still does',
  );

  const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
  const manifest = (painting: Uint8Array, recorded = sha(painting)): { json: string; painting: Uint8Array } =>
    ({ json: JSON.stringify({ painting_in_rig: { sha256: recorded }, rig_size: [3, 2] }), painting });
  const expected = manifest(bytes), pixelOff = manifest(onePixelOff), unbound = manifest(stored, '0'.repeat(64));
  say(
    'PN04_A_RECORDED_HASH_IS_READ_AS_PIXELS_ONLY_WHEN_IT_IS_THAT_FILES_HASH',
    recordedPixelIdentity(sha(stored), stored, 'png') === identity && recordedPixelIdentity('0'.repeat(64), stored, 'png') === '0'.repeat(64) &&
      builtPartsOverPixels(expected, manifest(stored)) === expected.json &&
      builtPartsOverPixels(expected, pixelOff) === pixelOff.json && builtPartsOverPixels(expected, unbound) === unbound.json,
    'other deflate bytes read as the expected manifest; one pixel off, and a hash that is not the painting beside it, stay as built',
    'issue #1740: the emitted sha256 stays a file hash, so the comparison may forgive only a hash bound to its own file over the same pixels',
  );
  return bad();
}
