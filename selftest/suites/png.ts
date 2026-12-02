import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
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
  return bad();
}
