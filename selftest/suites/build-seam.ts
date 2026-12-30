import fs, { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { BUILD_RUN_FILE } from '../../src/runstamp.ts';
import { maxRgbDiff } from '../../src/check.ts';
import { type Raster, readPng } from '../../src/raster/index.ts';
import { rigJsonText } from '../../src/rig.ts';

const LOOP_SEAM_RECEIPT_KEYS = [
  'spec', 'animation', 'render_animation', 'fps', 'period', 'period_frames', 'warmup_periods',
  'metric', 'unit', 'max_channel_delta', 'differing_pixels', 'pixels_over', 'first', 'wrap',
] as const;
const LOOP_SEAM_ENDPOINT_KEYS = ['path', 'source_frame', 'index', 'time', 'sha256'] as const;

function rgbPixelsOver(a: Raster, b: Raster, level: number): number {
  let count = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    const d = Math.max(
      Math.abs(a.data[p * 4] - b.data[p * 4]),
      Math.abs(a.data[p * 4 + 1] - b.data[p * 4 + 1]),
      Math.abs(a.data[p * 4 + 2] - b.data[p * 4 + 2]),
    );
    if (d > level) count++;
  }
  return count;
}

/** Verify the `rig-parts-loop-seam/1` invariants on `<outDir>/loop-seam/` and optional console output. */
function loopSeamProblems(outDir: string, logText?: string): string[] {
  const problems: string[] = [];
  const seamDir = join(outDir, 'loop-seam');
  if (!existsSync(seamDir) || !fs.lstatSync(seamDir).isDirectory()) {
    return ['loop-seam/ directory is absent or not a regular directory'];
  }
  const names = readdirSync(seamDir).sort();
  if (JSON.stringify(names) !== JSON.stringify(['first.png', 'receipt.json', 'wrap.png'])) {
    problems.push(`loop-seam/ holds [${names.join(', ')}]; expected [first.png, receipt.json, wrap.png]`);
    return problems;
  }
  for (const name of names) {
    const st = fs.lstatSync(join(seamDir, name));
    if (st.isSymbolicLink() || !st.isFile()) problems.push(`loop-seam/${name} is not a regular file`);
  }
  if (problems.length > 0) return problems;

  const rawText = readFileSync(join(seamDir, 'receipt.json'), 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return [`receipt.json invalid JSON: ${(err as Error).message}`];
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return ['receipt.json root is not an object'];
  }
  const doc = parsed as Record<string, unknown>;
  if (rigJsonText(doc) !== rawText) problems.push('receipt.json formatting differs from rigJsonText');
  if (JSON.stringify(Object.keys(doc)) !== JSON.stringify(LOOP_SEAM_RECEIPT_KEYS)) {
    problems.push(`receipt.json keys ${JSON.stringify(Object.keys(doc))} !== ${JSON.stringify(LOOP_SEAM_RECEIPT_KEYS)}`);
  }
  if (doc.spec !== 'rig-parts-loop-seam/1') problems.push(`spec is ${JSON.stringify(doc.spec)}`);
  if (doc.animation !== 'idle') problems.push(`animation is ${JSON.stringify(doc.animation)}`);
  if (typeof doc.render_animation !== 'string' || doc.render_animation === '') {
    problems.push(`render_animation is ${JSON.stringify(doc.render_animation)}`);
  }
  if (doc.metric !== 'max_rgb_channel_delta') problems.push(`metric is ${JSON.stringify(doc.metric)}`);
  if (doc.unit !== 'uint8_channel') problems.push(`unit is ${JSON.stringify(doc.unit)}`);

  const fps = doc.fps;
  const period = doc.period;
  const periodFrames = doc.period_frames;
  const warmup = doc.warmup_periods;
  const maxDelta = doc.max_channel_delta;
  const diffPx = doc.differing_pixels;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) problems.push(`invalid fps ${JSON.stringify(fps)}`);
  if (typeof periodFrames !== 'number' || !Number.isSafeInteger(periodFrames) || periodFrames < 1) {
    problems.push(`invalid period_frames ${JSON.stringify(periodFrames)}`);
  }
  if (typeof warmup !== 'number' || !Number.isSafeInteger(warmup) || warmup < 1) {
    problems.push(`invalid warmup_periods ${JSON.stringify(warmup)}`);
  }
  if (typeof fps === 'number' && typeof periodFrames === 'number' && period !== periodFrames / fps) {
    problems.push(`period ${JSON.stringify(period)} !== period_frames / fps (${periodFrames / fps})`);
  }
  if (typeof maxDelta !== 'number' || !Number.isSafeInteger(maxDelta) || maxDelta < 0 || maxDelta > 255) {
    problems.push(`invalid max_channel_delta ${JSON.stringify(maxDelta)}`);
  }
  if (typeof diffPx !== 'number' || !Number.isSafeInteger(diffPx) || diffPx < 0) {
    problems.push(`invalid differing_pixels ${JSON.stringify(diffPx)}`);
  }

  const pixelsOverObj = doc.pixels_over;
  let overCount = -1;
  if (pixelsOverObj === null || typeof pixelsOverObj !== 'object' || Array.isArray(pixelsOverObj)) {
    problems.push('pixels_over is not an object');
  } else {
    const po = pixelsOverObj as Record<string, unknown>;
    if (JSON.stringify(Object.keys(po)) !== JSON.stringify(['delta', 'count'])) {
      problems.push(`pixels_over keys ${JSON.stringify(Object.keys(po))} !== ["delta","count"]`);
    }
    if (po.delta !== 40) problems.push(`pixels_over.delta is ${JSON.stringify(po.delta)}; required 40`);
    if (typeof po.count !== 'number' || !Number.isSafeInteger(po.count) || po.count < 0) {
      problems.push(`invalid pixels_over.count ${JSON.stringify(po.count)}`);
    } else {
      overCount = po.count;
    }
  }

  const firstBytes = readFileSync(join(seamDir, 'first.png'));
  const wrapBytes = readFileSync(join(seamDir, 'wrap.png'));
  const firstSha = createHash('sha256').update(firstBytes).digest('hex');
  const wrapSha = createHash('sha256').update(wrapBytes).digest('hex');
  const receiptSha = createHash('sha256').update(Buffer.from(rawText, 'utf8')).digest('hex');

  const checkEndpoint = (label: 'first' | 'wrap', expectedPath: string, expectedIndex: number, expectedSha: string): string => {
    const ep = doc[label];
    if (ep === null || typeof ep !== 'object' || Array.isArray(ep)) {
      problems.push(`${label} is not an object`);
      return '';
    }
    const rec = ep as Record<string, unknown>;
    if (JSON.stringify(Object.keys(rec)) !== JSON.stringify(LOOP_SEAM_ENDPOINT_KEYS)) {
      problems.push(`${label} keys ${JSON.stringify(Object.keys(rec))} !== ${JSON.stringify(LOOP_SEAM_ENDPOINT_KEYS)}`);
    }
    if (rec.path !== expectedPath) problems.push(`${label}.path is ${JSON.stringify(rec.path)}; expected ${expectedPath}`);
    if (typeof rec.source_frame !== 'string' || !rec.source_frame.endsWith('.png') || rec.source_frame.includes('/')) {
      problems.push(`${label}.source_frame is ${JSON.stringify(rec.source_frame)}`);
    }
    if (rec.index !== expectedIndex) problems.push(`${label}.index is ${JSON.stringify(rec.index)}; expected ${expectedIndex}`);
    if (typeof fps === 'number' && rec.time !== expectedIndex / fps) {
      problems.push(`${label}.time is ${JSON.stringify(rec.time)}; expected ${expectedIndex / fps}`);
    }
    if (typeof rec.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(rec.sha256) || rec.sha256 !== expectedSha) {
      problems.push(`${label}.sha256 ${JSON.stringify(rec.sha256)} !== disk sha256 ${expectedSha}`);
    }
    return typeof rec.source_frame === 'string' ? rec.source_frame : '';
  };
  const expectedFirstIndex = typeof warmup === 'number' && typeof periodFrames === 'number' ? warmup * periodFrames : -1;
  const expectedWrapIndex = typeof warmup === 'number' && typeof periodFrames === 'number' ? (warmup + 1) * periodFrames : -1;
  const firstSource = checkEndpoint('first', 'first.png', expectedFirstIndex, firstSha);
  const wrapSource = checkEndpoint('wrap', 'wrap.png', expectedWrapIndex, wrapSha);

  const runPath = join(outDir, BUILD_RUN_FILE);
  if (existsSync(runPath)) {
    const runDoc = JSON.parse(readFileSync(runPath, 'utf8')) as { outputs?: Array<{ path?: string; sha256?: string }> };
    const byPath = new Map((runDoc.outputs ?? []).map((row) => [row.path ?? '', row.sha256 ?? '']));
    for (const [rel, sha] of [
      ['loop-seam/first.png', firstSha],
      ['loop-seam/receipt.json', receiptSha],
      ['loop-seam/wrap.png', wrapSha],
    ] as const) {
      if (byPath.get(rel) !== sha) {
        problems.push(`${BUILD_RUN_FILE} outputs[${rel}] is ${JSON.stringify(byPath.get(rel))}; expected ${sha}`);
      }
    }
  }

  try {
    const firstImg = readPng(join(seamDir, 'first.png'));
    const wrapImg = readPng(join(seamDir, 'wrap.png'));
    if (firstImg.width !== wrapImg.width || firstImg.height !== wrapImg.height || firstImg.width <= 0 || firstImg.height <= 0) {
      problems.push(`PNG dimensions differ or non-positive: ${firstImg.width}x${firstImg.height} vs ${wrapImg.width}x${wrapImg.height}`);
    } else {
      const total = firstImg.width * firstImg.height;
      const calcMax = maxRgbDiff(firstImg, wrapImg).max;
      const calcDiff = rgbPixelsOver(firstImg, wrapImg, 0);
      const calcOver40 = rgbPixelsOver(firstImg, wrapImg, 40);
      if (maxDelta !== calcMax) problems.push(`max_channel_delta ${String(maxDelta)} !== PNG RGB diff ${calcMax}`);
      if (diffPx !== calcDiff) problems.push(`differing_pixels ${String(diffPx)} !== PNG RGB diff count ${calcDiff}`);
      if (overCount !== calcOver40) problems.push(`pixels_over.count ${overCount} !== PNG RGB >40 count ${calcOver40}`);
      if (typeof maxDelta === 'number' && typeof diffPx === 'number' && (maxDelta > 0) !== (diffPx > 0)) {
        problems.push(`(max_channel_delta > 0) !== (differing_pixels > 0): ${maxDelta} vs ${diffPx}`);
      }
      if (typeof maxDelta === 'number' && overCount >= 0 && (maxDelta > 40) !== (overCount > 0)) {
        problems.push(`(max_channel_delta > 40) !== (pixels_over.count > 0): ${maxDelta} vs ${overCount}`);
      }
      if (typeof diffPx === 'number' && overCount >= 0 && !(overCount <= diffPx && diffPx <= total)) {
        problems.push(`count ordering violated: over40=${overCount}, differing=${diffPx}, total=${total}`);
      }
    }
  } catch (err) {
    problems.push(`PNG decode failed: ${(err as Error).message}`);
  }

  if (logText !== undefined) {
    const leadLines = logText.split('\n').filter((l) => l.includes('lead-in: ') && l.includes(' — the jump at the wrap'));
    if (leadLines.length !== 3) {
      problems.push(`expected 3 [loop] lead-in lines, found ${leadLines.length}`);
    }
    const re = /lead-in: (\d+) period\(s\) of the idle played ahead, physics running; ([^–]+)–([^\s]+) kept \((\d+) frame\(s\), the last period\); ([^,]+), one period after ([^,]+), differs from it by max \|d\| (\d+), (\d+) px over 40 — the jump at the wrap/;
    for (const line of leadLines) {
      const m = re.exec(line);
      if (m === null) {
        problems.push(`unparseable lead-in log line: ${line}`);
        continue;
      }
      if (
        Number(m[1]) !== warmup ||
        `${m[2]}.png` !== firstSource ||
        Number(m[4]) !== periodFrames ||
        `${m[5]}.png` !== wrapSource ||
        m[6] !== m[2] ||
        Number(m[7]) !== maxDelta ||
        Number(m[8]) !== overCount
      ) {
        problems.push(`logged figures mismatch receipt on line: ${line.trim()}`);
      }
    }
  }
  return problems;
}

export { loopSeamProblems, rgbPixelsOver };
