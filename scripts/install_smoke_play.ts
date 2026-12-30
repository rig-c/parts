import { PACKAGE } from './install_smoke_runtime.ts';

// The installed `build --all-sets` output loaded through `@rig-c/play` (issue #741): an 80x80 painting scaled 0.5 to a
// 40x40 rig with a `cloth` mesh (`full:neckwear`) and a `badge` region (`head:headwear`), plus two attachment sets —
// `authored` with `focus: [60, 20]` (crop space -> `[10, 30]` in Spine world on the 40x40 rig) and `absent` without
// `focus`. Built from the installed `rig-parts` CLI, then loaded by a fresh `@rig-c/play` install in `play-consumer`.
export const PLAY_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePngBytes } from '${PACKAGE}/src/raster/png.ts';

const DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'play-character');
mkdirSync(join(DIR, 'full', 'parts'), { recursive: true });
mkdirSync(join(DIR, 'head', 'parts'), { recursive: true });

const W = 80;
const H = 80;
const solid = (w, h, rgb) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4);
  return { width: w, height: h, data };
};

const painting = solid(W, H, [240, 240, 240]);
const put = (dst, src, ox, oy) => {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + x) * 4;
      const di = ((oy + y) * dst.width + (ox + x)) * 4;
      dst.data.set(src.data.subarray(si, si + 4), di);
    }
  }
};

const neckwear = solid(32, 16, [200, 120, 80]);
const headwear = solid(8, 8, [40, 90, 200]);
put(painting, neckwear, 20, 20);
put(painting, headwear, 32, 52);

writeFileSync(join(DIR, 'painting.png'), encodePngBytes(painting));
writeFileSync(join(DIR, 'full', 'parts', 'neckwear.png'), encodePngBytes(neckwear));
writeFileSync(join(DIR, 'full', 'layers.json'), JSON.stringify({
  prefix: 'full',
  width: W,
  height: H,
  layers: [{ name: 'neckwear', filename: 'full_neckwear.png', left: 20, top: 20, right: 52, bottom: 36, depth_median: 0.5 }],
}, null, 2));
writeFileSync(join(DIR, 'head', 'parts', 'headwear.png'), encodePngBytes(headwear));
writeFileSync(join(DIR, 'head', 'layers.json'), JSON.stringify({
  prefix: 'head',
  width: W,
  height: H,
  layers: [{ name: 'headwear', filename: 'head_headwear.png', left: 32, top: 52, right: 40, bottom: 60, depth_median: 0.2 }],
}, null, 2));

writeFileSync(join(DIR, 'config.json'), JSON.stringify({
  key: 'smoke_play',
  seethrough: { resolution: 80, steps: 20, seed: 1, offload: false, head_box: [0, 0, 80, 80] },
  assemble: {
    rig_scale: 0.5,
    plan: [['cloth', 'full', 'neckwear'], ['badge', 'head', 'headwear']],
    alternates: [
      { name: 'authored', source: 'painting.png', full: 'full', head: 'head', focus: [60, 20], parts: ['cloth', 'badge'] },
      { name: 'absent', source: 'painting.png', full: 'full', head: 'head', parts: ['cloth', 'badge'] },
    ],
  },
  bones: [
    { name: 'body', parent: 'root', at: [20, 30] },
    { chain: 'hem', parent: 'body', points: [[14, 14], [22, 14]], tip: [30, 14] },
    { name: 'badge', parent: 'body', at: [18, 12] },
  ],
  meshes: {
    cloth: {
      grid: 8,
      r: 8,
      segments: ['hem'],
    },
  },
  regions: { badge: 'badge' },
  motion: { duration: 4, tracks: [{ chain: 'hem', amps: [1, 2], period: 4, phase: 0, lag: 0.1 }] },
}, null, 1));
`;

// Runs inside `play-consumer`, where `@rig-c/play` is installed into an isolated node_modules. Loads the installed
// `rig-parts build --all-sets` output (`skeleton.model.json`, `sets.json`, and page PNGs) through `@rig-c/play`'s
// `loadModel` and `readSetupMesh`, and verifies a negative control (`planted_unknown` set key refused by `loadModel`).
export const PLAY_PROBE = `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadModel, readSetupMesh } from '@rig-c/play';

const buildDir = process.argv[2];
console.log('RESOLVED ' + import.meta.resolve('@rig-c/play'));

const setsRaw = JSON.parse(readFileSync(join(buildDir, 'sets.json'), 'utf8'));
const authoredFocus = setsRaw?.sets?.authored?.focus;
const absentHasFocus = setsRaw?.sets?.absent !== undefined && 'focus' in setsRaw.sets.absent;
if (!Array.isArray(authoredFocus) || authoredFocus.length !== 2 || authoredFocus[0] !== 10 || authoredFocus[1] !== 30 || absentHasFocus) {
  throw new Error('sets.json written by rig-parts build did not carry sets.authored.focus=[10,30] and sets.absent without focus: ' + JSON.stringify(setsRaw?.sets));
}

globalThis.document = { baseURI: 'https://rig.local/' };
globalThis.Image = class {
  crossOrigin;
  onload = null;
  onerror = null;
  width = 64;
  height = 64;
  naturalWidth = 64;
  naturalHeight = 64;
  set src(u) {
    const file = join(buildDir, new URL(u).pathname.replace(/^\\//, ''));
    queueMicrotask(() => {
      if (existsSync(file)) this.onload?.();
      else this.onerror?.();
    });
  }
};

const serveFrom = (overrideSetsText = null) => async (url) => {
  const name = new URL(String(url)).pathname.replace(/^\\//, '');
  if (name === 'sets.json' && overrideSetsText !== null) {
    return new Response(overrideSetsText, { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const file = join(buildDir, name);
  if (!existsSync(file)) return new Response('not found', { status: 404 });
  return new Response(readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
};

const assets = await loadModel({
  modelUrl: 'https://rig.local/skeleton.model.json',
  regions: 'none',
  fetch: serveFrom(),
});

const loadedSetNames = assets.sets.map((s) => s.name);
const loadedAuthored = assets.sets.find((s) => s.name === 'authored');
const loadedAbsent = assets.sets.find((s) => s.name === 'absent');
if (loadedSetNames.join(',') !== 'authored,absent' || loadedAuthored === undefined || loadedAbsent === undefined) {
  throw new Error('expected @rig-c/play to load sets [authored, absent], got ' + JSON.stringify(loadedSetNames));
}
const baseMesh = readSetupMesh(assets, { slot: 'cloth', attachment: 'cloth' });
const altMesh = readSetupMesh(assets, { slot: 'cloth', attachment: 'authored_cloth' });
if (baseMesh.vertices.length === 0 || altMesh.vertices.length === 0) {
  throw new Error('readSetupMesh returned empty vertices');
}
assets.dispose();

// Negative control: a planted unknown set key must be refused by @rig-c/play's loadModel.
const plantedSets = JSON.stringify({
  ...setsRaw,
  sets: {
    ...setsRaw.sets,
    authored: { ...setsRaw.sets.authored, planted_unknown: true },
  },
});
let plantedRefused = false;
try {
  await loadModel({
    modelUrl: 'https://rig.local/skeleton.model.json',
    regions: 'none',
    fetch: serveFrom(plantedSets),
  });
} catch (error) {
  if (error instanceof Error && error.message.includes('unknown key "planted_unknown"')) {
    plantedRefused = true;
  } else {
    throw error;
  }
}
if (!plantedRefused) {
  throw new Error('@rig-c/play loadModel accepted a planted unknown key "planted_unknown" in sets.json');
}

console.log('PLAY_LOADED spec=' + assets.spec + ' sets=' + loadedSetNames.join(',') + ' focus=' + JSON.stringify(authoredFocus) + ' vertices=' + baseMesh.vertices.length);
`;
