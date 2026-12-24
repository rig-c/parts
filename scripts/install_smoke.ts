/**
 * Does the PUBLISHED PACKAGE run on a machine that has never seen this
 * repository?
 *
 *     bun run smoke                      the whole battery, on this tree's tarball
 *     bun run smoke -- --case clean      just the green one
 *     bun run smoke -- --source registry --version 0.1.0 --wait 15
 *     bun run smoke -- --source registry --version 0.1.0 --case clean --alias <name> [--alias <name>…]
 *
 * Five exit codes, because a caller has to be able to tell the outcomes apart
 * without reading prose: **0** every case passed, **1** a case went red —
 * against `--source registry`, the published artifact does not run — or an
 * `--alias` tarball differs, **2** nothing ran at all, **3** the registry never
 * served the main package inside `--wait`, which says nothing about the
 * package, and **4** (`WAIT`) the main package installed and passed and an
 * `--alias` was still not served inside its own wait.
 *
 * Nothing else in this repository asks that question. `prepublishOnly` gates the
 * SOURCE TREE, and
 * `release.yml` gates the packaged build through `@rig-c/play` (`bun run smoke -- --case clean`)
 * before `npm publish`. This is the fact about a program:
 * `npm pack`, `npm install` into an empty directory, and real commands run from
 * the install — `--version`, the same `--version` from every other command
 * the package's `bin` declares (the former name kept for the transition), the
 * installed `rigc --version` (which must name
 * the core entry: an install carries no Spine runtime), `layers` on a wrapper
 * directory, `layers` on a PSD, `sheet`, and `check` on a generated two-part
 * rig, which runs every rigc command a build runs — `build --pack`, `render`,
 * `render --geometry`, `render --slot` — through that entry; `compose` of two
 * copies of a generated character the installed `check` passed, with a plate
 * and an interleaved order (issue #74); and the contour
 * mesh (`src/contour.ts`) on a generated block, which reaches rig-c's
 * outline functions through the named entry `@rig-c/core/mesh`; and the
 * automatic mesh mode (`src/automesh.ts`, issue #126) through the installed
 * `rig` command and rigc's gate; and the installed `build --all-sets` output
 * (`skeleton.model.json` and `sets.json` with `focus`) loaded through a fresh
 * install of `@rig-c/play` (`loadModel` and `readSetupMesh`, issue #741).
 * A Bun consumer applies an in-memory mesh edit to the installed auto rig and
 * reads the resulting revision and act binding from disk.
 * A Bun consumer reads and compares assembly config digests through the named
 * `assembly-reading` subpath (issue #1385).
 * A Bun consumer lists physics-only side clips through the named
 * `physics-clips` subpath (issue #1618).
 * A Bun consumer hashes a parts tree through the named `replace-parts`
 * subpath (issue #1635).
 * A consumer reads the data-only `cloth-targets.json` export from the install
 * (issue #1433).
 *
 * 🔒 **Nothing under this repository is on the fixture's path at run time.** The
 * fixture generator below is authored as text into the install directory and
 * imports the package's `src/raster/png.ts` and `ag-psd` as BARE specifiers, so
 * they resolve inside the install or not at all — and the run refuses a
 * resolution that lands anywhere else. The only thing that crosses from the
 * checkout is the tarball this script packed, which is the subject.
 *
 * 🌱 **The plants are part of the tool.** A smoke nobody has seen fail proves a
 * program ran, not that a program was checked, so the plant cases
 * rebuild the tarball from a PATCHED COPY of the extracted package — a module
 * or dependency removed, or the Spine runtime added — and INVERT the
 * verdict: such a case is green only when the smoke went red at the step it was
 * supposed to, naming what went missing. The worktree is never patched, and a
 * plant that removed nothing is itself a fault.
 *
 * ⏳ **The wait.** A publish returns before the registry serves what it
 * published — npm says so on the way out, with no upper bound — so `--wait
 * <minutes>` keeps asking, 5 s, 10 s, 20 s, then every 30 s, and prints which
 * package it is waiting for, which piece is still propagating (packument or
 * tarball), and how long it has been asking. Both `npm view <spec> version
 * --prefer-online` (the packument) and `npm pack <spec> --prefer-online` (the
 * tarball) are polled inside the wait loop, because the tarball CDN can lag
 * behind the packument. A main package version the registry has not served yet
 * is exit 3 and a message saying the confirmation was NOT taken; only a case
 * going red on an artifact the registry did serve is exit 1.
 *
 * 🪞 **The aliases.** Each `--alias <name>` (registry only) adds one of the
 * package's other names: after the cases, the same version under that name is
 * asked for within its own full `--wait` (default 15 minutes per alias, set
 * from workflow run `40021159671` on `1.60.2` where `@rig-c/parts@1.60.2` was
 * served after `3m 09s` and `rig-parts@1.60.2`'s packument answered `2m 26s`
 * later — `2m 08s` into the alias poll, registry `time` `21:09:40.809Z` vs
 * `21:07:33.120Z` — while its tarball was still propagating), both tarballs are
 * fetched from the registry, and `scripts/alias_tarball.ts`'s `compare` holds
 * the alias to the package — every path, every byte, the `name` line of
 * `package.json` excepted. Compared rather than installed a second time:
 * identical files are the stronger claim, and they take seconds. A difference
 * is exit 1; when the main package passed and an alias is still not served
 * within its wait, the script reports a named `WAIT` naming the alias and its
 * wait and exits 4, distinct from exit 3 for an unserved main package.
 *
 * What it cannot see: the tarball a branch packs is not the tarball npm serves
 * until a publish makes it one (that is `--source registry`), and a green run is
 * one platform's answer, the runner's.
 */
import { compareSceneBytes } from './scene_parity.ts';
import { COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun } from '../src/runstamp.ts';
import { createHash } from 'node:crypto';
import { runWithoutBun } from './smoke_without_bun.ts';
import { checkSmokeWithoutBun } from './check_smoke_without_bun.ts';
import { findSmokeExecutable, isSmokePathInside, runSmokeCommand } from './smoke_process.ts';
import { checkSmokeProcess } from './check_smoke_process.ts';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AliasTarballError, compareTarballs } from './alias_tarball.ts';

/** The repository this script packs — it is the subject, and nothing else reaches the fixture. */
const ROOT = resolve(import.meta.dir, '..');
const ROOT_PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; devDependencies?: Record<string, string> };
/** The package's name, read from the tree's package.json: the directory an install puts it in, the specifier the fixtures import it by, and the registry spec. */
const PACKAGE = ROOT_PKG.name;
const ASSEMBLY_READING_SUBPATH = './assembly-reading';
const ASSEMBLY_READING_PATH = 'src/assembly-reading.ts';
const PHYSICS_CLIPS_SUBPATH = './physics-clips';
const PHYSICS_CLIPS_PATH = 'src/physics-clips.ts';
const REPLACEMENT_SUBPATH = './replace-parts';
const REPLACEMENT_PATH = 'src/replacementrecord.ts';
const CLOTH_TARGETS_SUBPATH = './cloth-targets.json';
const CLOTH_TARGETS_PATH = 'src/cloth-targets.json';
const REMESH_API_PATH = 'src/remesh-api.ts';
const REMESH_API_IMPORT = `${PACKAGE}/${REMESH_API_PATH}`;
const BUILD_PROCESS_PATH = 'tools/build-process.ts';
/**
 * The command the install puts on PATH. A scoped package's name is not a command, so the tool's command is its own
 * `bin` entry; every other command the installed package.json declares is run beside it (SMOKE_EVERY_BIN_RUNS_FROM_THE_INSTALL).
 */
const COMMAND = 'rig-parts';

// ---------------------------------------------------------------------------
// the fixture, authored here because the package carries no art
// ---------------------------------------------------------------------------
//
// Three flat-colour layers with known painted-pixel counts, written twice: as
// the ComfyUI wrapper form (layers.json + PNGs, one flat and two under parts/)
// and as a PSD. Nothing about appearance can be claimed from them, and nothing
// is; what they carry is a draw order and three counts the run can check.

const GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeCanvas, writePsd } from 'ag-psd';
import { encodePngBytes } from '${PACKAGE}/src/raster/png.ts';

// \`fileURLToPath\` and not \`new URL(...).pathname\`: a URL path is
// percent-encoded, so the unusual-path case would write into a directory with
// %20 in its name.
const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = join(HERE, 'wrapper');
mkdirSync(join(OUT, 'parts'), { recursive: true });

const layers = [
  { name: 'face', left: 8, top: 4, w: 16, h: 12, depth: 0.5, painted: 100, rgb: [230, 200, 180], flat: false },
  { name: 'back hair', left: 4, top: 0, w: 24, h: 20, depth: 0.9, painted: 300, rgb: [60, 40, 90], flat: true },
  { name: 'eyebrow-l', left: 16, top: 6, w: 4, h: 2, depth: 0.2, painted: 5, rgb: [40, 30, 30], flat: false },
];
const raster = (l) => {
  const data = new Uint8ClampedArray(l.w * l.h * 4);
  for (let i = 0; i < l.painted; i++) data.set([...l.rgb, 255], i * 4);
  return { width: l.w, height: l.h, data };
};
const fileOf = (l) => 'smoke_' + l.name.replace(' ', '_') + '.png';
writeFileSync(join(OUT, 'layers.json'), JSON.stringify({
  prefix: 'smoke',
  layers: layers.map((l) => ({ name: l.name, filename: fileOf(l), left: l.left, top: l.top, right: l.left + l.w, bottom: l.top + l.h, depth_median: l.depth })),
  width: 32,
  height: 24,
}, null, 2));
for (const l of layers) writeFileSync(l.flat ? join(OUT, fileOf(l)) : join(OUT, 'parts', l.name + '.png'), encodePngBytes(raster(l)));
writeFileSync(join(HERE, 'painting.png'), encodePngBytes(raster({ w: 32, h: 24, painted: 32 * 24, rgb: [250, 250, 250] })));

initializeCanvas(() => { throw new Error('no canvas'); }, (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }));
const bottomFirst = [...layers].sort((a, b) => b.depth - a.depth);
const psd = { width: 32, height: 24, children: bottomFirst.map((l) => ({ name: l.name, left: l.left, top: l.top, right: l.left + l.w, bottom: l.top + l.h, imageData: raster(l) })) };
writeFileSync(join(HERE, 'fixture.psd'), new Uint8Array(writePsd(psd, { noBackground: true })));

console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/src/raster/png.ts'));
console.log('RESOLVED ' + import.meta.resolve('ag-psd'));
`;

// A rig directory as the rig stage writes one, for \`check\`: a 48x80 canvas, one bone, two region parts
// whose alpha ramps to 0 over the outer third of the radius (a hard edge would make the seam a measure of the
// resampler), one idle that moves the root 2 units right and back over a second. Written by the package's own
// modules, so nothing from the checkout reaches it.
const CHECK_RIG_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cropToSpineY } from '${PACKAGE}/src/coords.ts';
import { serializeParts } from '${PACKAGE}/src/parts.ts';
import { encodePngBytes } from '${PACKAGE}/src/raster/png.ts';

const DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'checkrig');
const W = 48;
const H = 80;
const PARTS = [
  { name: 'back', x: 4, y: 0, w: 30, h: 80, rgb: [200, 60, 40] },
  { name: 'front', x: 18, y: 20, w: 26, h: 40, rgb: [40, 90, 200] },
];
const raster = (p) => {
  const data = new Uint8ClampedArray(p.w * p.h * 4);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const u = (2 * x + 1 - p.w) / p.w;
    const v = (2 * y + 1 - p.h) / p.h;
    const a = Math.max(0, Math.min(1, (1 - Math.sqrt(u * u + v * v)) * 3));
    if (a > 0) data.set([p.rgb[0], Math.round(p.rgb[1] + (60 * y) / p.h), p.rgb[2], Math.round(255 * a)], (y * p.w + x) * 4);
  }
  return { width: p.w, height: p.h, data };
};
mkdirSync(join(DIR, 'images'), { recursive: true });
mkdirSync(join(DIR, 'parts'), { recursive: true });
for (const p of PARTS) {
  writeFileSync(join(DIR, 'images', p.name + '.png'), encodePngBytes(raster(p)));
  writeFileSync(join(DIR, 'parts', p.name + '.png'), encodePngBytes(raster(p)));
}
const stage = { x: -W / 2, y: 0, width: W, height: H };
const rig = {
  spec: 'rigc-rig/1',
  name: 'smoke_probe',
  images: 'images',
  skeleton: stage,
  bones: [{ name: 'root', x: 0, y: 0 }],
  slots: PARTS.map((p) => ({ name: p.name, bone: 'root', attachment: p.name })),
  skins: { default: Object.fromEntries(PARTS.map((p) => [p.name, { [p.name]: { image: p.name + '.png', x: stage.x + p.x + p.w / 2, y: stage.y + cropToSpineY(p.y + p.h / 2, H) } }])) },
};
writeFileSync(join(DIR, 'rig.json'), JSON.stringify(rig, null, 2) + '\\n');
const motion = {
  spec: 'rigc-motion/1',
  archetype: 'smoke_probe',
  cut: 'smoke_probe',
  easings: {},
  groups: {},
  animations: { idle: { duration: 1, loop: true, tracks: [{ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: 1, v: [0] }] }] } },
};
writeFileSync(join(DIR, 'motion.json'), JSON.stringify(motion, null, 2) + '\\n');
writeFileSync(join(DIR, 'parts.json'), serializeParts({
  rig_size: [W, H],
  scale_rig_per_source: 1,
  parts: PARTS.map((p) => ({
    name: p.name, from: 'full:topwear', x: p.x, y: p.y, w: p.w, h: p.h,
    opaque_px: Array.from(raster(p).data.filter((_, i) => i % 4 === 3)).filter((a) => a > 8).length,
    projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  })),
  ghost_px: {},
}));
`;


// Installed support proof: same soft back/front construction at 96px. The
// reference-only 8x8 white patch has 64 error cells before any reading. A
// disjoint marker inherits those cells; its cover alternative alone moves
// above that patch. No Spine runtime is installed for either case.
const SEAM_SCOPE_GENERATOR = CHECK_RIG_GENERATOR.replace("'checkrig'", "'seam-scope'").replace('const W = 48;', 'const W = 96;').replace('const H = 80;', 'const H = 96;') + `
const { readFileSync } = await import('node:fs');
const { readParts } = await import('${PACKAGE}/src/parts.ts');
const { decodePngBytes } = await import('${PACKAGE}/src/raster/png.ts');
const r = JSON.parse(readFileSync(join(DIR, 'rig.json'), 'utf8'));
const parts = readParts(join(DIR, 'parts.json'));
const marker = (width, cover = false) => {
  const height = cover ? 10 : 4, data = new Uint8ClampedArray(width * height * 4);
  const end = cover ? 9 : 3;
  for (let y = 1; y < end; y++) for (let x = 1; x < end; x++) data.set([80,160,40,255], (y * width + x) * 4);
  return {width,height,data};
};
const rec = (name, image) => ({...parts.parts[0],name,from:'full:mouth',x:60,y:2,w:image.width,h:image.height,opaque_px:image.data.filter((v,i)=>i%4===3&&v>8).length});
for (const [name, image] of [['marker',marker(4)],['extent_marker',marker(12)],['cover_marker',marker(10,true)]]) {
  for (const d of ['images','parts']) writeFileSync(join(DIR,d,name+'.png'),encodePngBytes(image));
}
r.slots.push({name:'marker',bone:'root',attachment:'marker'});
r.skins.default.marker={
  marker:{image:'marker.png',x:-48+62,y:cropToSpineY(4,96)},
  extent_marker:{image:'extent_marker.png',x:-48+66,y:cropToSpineY(4,96)},
  cover_marker:{image:'cover_marker.png',x:-48+28,y:cropToSpineY(36,96)},
};
parts.parts.push(rec('marker',marker(4)));
const recomposite={mean_abs:0,within_limit:8,within_share:1,error_limit:40,error_px:0,covered_alpha:128,uncovered_error_px:0,hole_count:0,holes_listed:5,holes:[]};
parts.alternates=[
 {name:'extent',slots:{marker:'extent_marker'},records:[rec('marker',marker(12))],ghost_px:{},recomposite},
 {name:'cover',slots:{marker:'cover_marker'},records:[rec('marker',marker(10,true))],ghost_px:{},recomposite},
];
const front=decodePngBytes(readFileSync(join(DIR,'parts/front.png')), 'scope front reference');
const back=decodePngBytes(readFileSync(join(DIR,'parts/back.png')), 'scope back reference');
const image=decodePngBytes(readFileSync(join(DIR,'images/front.png')), 'scope front original');
let known=0;
for(let y=32;y<40;y++)for(let x=24;x<32;x++){
 const i=((y-20)*26+x-18)*4,b=(y*30+x-4)*4;
 if(image.data[i]===40&&image.data[i+3]===255&&back.data[b+3]>0)known++;
 front.data.set([255,255,255,255],i);
}
if(known!==64)throw new Error('SMOKE_SCOPE_64_INPUT_WITNESS '+known);
writeFileSync(join(DIR,'parts/front.png'),encodePngBytes(front));
writeFileSync(join(DIR,'rig.json'),JSON.stringify(r));
writeFileSync(join(DIR,'parts.json'),serializeParts(parts));
console.log('SCOPE_INPUT_PATCH '+known);
`;

// Read actual installed geometry through the current root owner reader. This
// certifies resolved order and named refusals, not an invented GAP/alpha mask.
const RENDER_READ_PROBE = `import { readFileSync,writeFileSync } from 'node:fs';
import {join} from 'node:path';
import {motionRootDrawOrderReader} from '${PACKAGE}/src/check.ts';
import {PartsError} from '${PACKAGE}/src/errors.ts';
const out=process.argv[2],rendered=join(out,'idle_frames');
const side=JSON.parse(readFileSync(join(rendered,'frames.json'),'utf8'));
const set=side.sets[0],geometry=JSON.parse(readFileSync(join(rendered,set.dir,'geometry.json'),'utf8'));
const f=geometry.frames[0],reader=motionRootDrawOrderReader(rendered);
const pair={pair:'back|front',a:'back',b:'front'};
const positive=reader(pair,set.animation,f.index,f.time);
const reversed=reader({pair:'front|back',a:'front',b:'back'},set.animation,f.index,f.time);
const refusal=(read,detail)=>{
 try{read();}catch(error){
  if(error instanceof PartsError&&error.problems.some(p=>p.code==='FRAMES_SIDECAR'&&p.detail.includes(detail)))return true;
  throw error;
 }
 return false;
};
const wrongTime=refusal(()=>reader(pair,set.animation,f.index,f.time+1),'raw and geometry frame time differ');
const missingSlot=refusal(()=>reader({pair:'back|missing',a:'back',b:'missing'},set.animation,f.index,f.time),'both named pair slots required');
const result={scope:'actual resolved draw order, not a measured GAP',positive,reversed,wrongTime,missingSlot};
writeFileSync(join(out,'render-read-proof.json'),JSON.stringify(result,null,2)+'\\n');
if(positive!=='a'||reversed!=='b'||!wrongTime||!missingSlot)throw new Error('SMOKE_ROOT_DRAW_ORDER '+JSON.stringify(result));
console.log('ROOT_DRAW_ORDER_RESOLVED a/b; wrong-time and missing-slot FRAMES_SIDECAR');
`;

// `compose` from the install (issue #74): the check rig's two soft parts as a character laid out where `build --out`
// lays one out (`parts.json`, `parts/`, `rig/`), carried by a `body` bone under root — the scene's root is shared, so a
// character keying root is refused — plus a flat 96x80 plate and a scene placing two copies side by side, ids `a`
// and `b`, with `b`'s back drawn between `a`'s two slots. The character's own check.json is the installed `check`'s.
const SCENE_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cropToSpineY } from '${PACKAGE}/src/coords.ts';
import { serializeParts } from '${PACKAGE}/src/parts.ts';
import { encodePngBytes } from '${PACKAGE}/src/raster/png.ts';

const HOME = fileURLToPath(new URL('.', import.meta.url));
const DIR = join(HOME, 'scene-character');
const W = 48;
const H = 80;
const PARTS = [
  { name: 'back', x: 4, y: 0, w: 30, h: 80, rgb: [200, 60, 40] },
  { name: 'front', x: 18, y: 20, w: 26, h: 40, rgb: [40, 90, 200] },
];
const raster = (p) => {
  const data = new Uint8ClampedArray(p.w * p.h * 4);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const u = (2 * x + 1 - p.w) / p.w;
    const v = (2 * y + 1 - p.h) / p.h;
    const a = Math.max(0, Math.min(1, (1 - Math.sqrt(u * u + v * v)) * 3));
    if (a > 0) data.set([p.rgb[0], Math.round(p.rgb[1] + (60 * y) / p.h), p.rgb[2], Math.round(255 * a)], (y * p.w + x) * 4);
  }
  return { width: p.w, height: p.h, data };
};
mkdirSync(join(DIR, 'rig', 'images'), { recursive: true });
mkdirSync(join(DIR, 'parts'), { recursive: true });
for (const p of PARTS) {
  writeFileSync(join(DIR, 'rig', 'images', p.name + '.png'), encodePngBytes(raster(p)));
  writeFileSync(join(DIR, 'parts', p.name + '.png'), encodePngBytes(raster(p)));
}
const stage = { x: -W / 2, y: 0, width: W, height: H };
const rig = {
  spec: 'rigc-rig/1',
  name: 'smoke_scene',
  images: 'images',
  skeleton: stage,
  bones: [{ name: 'root', x: 0, y: 0 }, { name: 'body', parent: 'root', x: 0, y: 0 }],
  slots: PARTS.map((p) => ({ name: p.name, bone: 'body', attachment: p.name })),
  skins: { default: Object.fromEntries(PARTS.map((p) => [p.name, { [p.name]: { image: p.name + '.png', x: stage.x + p.x + p.w / 2, y: stage.y + cropToSpineY(p.y + p.h / 2, H) } }])) },
};
writeFileSync(join(DIR, 'rig', 'rig.json'), JSON.stringify(rig, null, 1) + '\\n');
const motion = {
  spec: 'rigc-motion/1',
  archetype: 'smoke_scene',
  cut: 'smoke_scene',
  easings: {},
  groups: {},
  animations: { idle: { duration: 1, loop: true, note: 'smoke', tracks: [{ bone: 'body', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: 1, v: [0] }] }] } },
};
writeFileSync(join(DIR, 'rig', 'motion.json'), JSON.stringify(motion, null, 1) + '\\n');
writeFileSync(join(DIR, 'parts.json'), serializeParts({
  rig_size: [W, H],
  scale_rig_per_source: 1,
  parts: PARTS.map((p) => ({
    name: p.name, from: 'full:topwear', x: p.x, y: p.y, w: p.w, h: p.h,
    opaque_px: Array.from(raster(p).data.filter((_, i) => i % 4 === 3)).filter((a) => a > 8).length,
    projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  })),
  ghost_px: {},
}));
const plate = new Uint8ClampedArray(2 * W * H * 4);
for (let i = 0; i < 2 * W * H; i++) plate.set([96, 112, 128, 255], i * 4);
writeFileSync(join(HOME, 'plate.png'), encodePngBytes({ width: 2 * W, height: H, data: plate }));
writeFileSync(join(HOME, 'scene.json'), JSON.stringify({
  spec: 'spine-parts-scene/1',
  canvas: { width: 2 * W, height: H },
  plate: { image: 'plate.png', provenance: 'generated' },
  characters: [{ id: 'a', build: 'scene-character', offset: [0, 0] }, { id: 'b', build: 'scene-character', offset: [W, 0] }],
  order: ['a:back', 'b:back', 'a', 'b'],
}, null, 1) + '\\n');
`;

/** The slot order the composed scene above must compile to: the plate, then `a:back`, `b:back`, `a`'s rest, `b`'s rest. */
const EXPECT_SCENE_SLOTS = ['plate', 'a:back', 'b:back', 'a:front', 'b:front'];

// The contour mesh from the install (issue #84): the package's \`src/contour.ts\` imports rigc's outline functions through
// the named entry \`@rig-c/core/mesh\`, which nothing on the CLI's contour-free paths runs, so this is where a rigc that
// moved or narrowed them shows. A 24x16 block at (4, 4) in 32x24, tolerance 0, margin 1, spacing 8: by hand, the block
// grown by its four neighbours' rows and columns, a 12-vertex outline, 6 interior points and 2·18 − 12 − 2 = 22
// triangles (the selftest's CT01).
const CONTOUR_PROBE = `import { contourMesh } from '${PACKAGE}/src/contour.ts';

const alpha = new Uint8Array(32 * 24);
for (let y = 4; y < 20; y++) for (let x = 4; x < 28; x++) alpha[y * 32 + x] = 255;
const m = contourMesh('probe', { width: 32, height: 24, alpha }, { threshold: 8, tolerance: 0, margin: 1, spacing: 8, regions: [] });
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/src/contour.ts'));
console.log('RESOLVED ' + import.meta.resolve('@rig-c/core/mesh'));
console.log(Array.isArray(m) ? 'REFUSED ' + JSON.stringify(m) : 'CONTOUR ' + m.hull + ' ' + (m.vertices.length - m.hull) + ' ' + m.triangles.length / 3);
`;
const EXPECT_CONTOUR = 'CONTOUR 12 6 22';

// Consumer import of the top-level config section list from the installed package (issues #948, #954).
const SECTIONS_PROBE = `import { CONFIG_SECTIONS } from '${PACKAGE}/src/config.ts';
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/src/config.ts'));
console.log('CONFIG_SECTIONS ' + JSON.stringify(CONFIG_SECTIONS));
`;
const SECTIONS_TYPECHECK_FILE = 'sections_typecheck.ts';
const SECTIONS_TYPECHECK_SOURCE = `import { CONFIG_SECTIONS } from '${PACKAGE}/src/config.ts'; console.log(CONFIG_SECTIONS);\n`;
const SECTIONS_TYPECHECK_DEPS = ['typescript', '@types/bun'] as const;
const SECTIONS_TSCONFIG = {
  compilerOptions: {
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    // TypeScript 7 loads only the `@types` packages named here.
    types: ['bun'],
  },
  files: [SECTIONS_TYPECHECK_FILE],
};
/**
 * The section list the installed `src/config.ts` declares, read from its text: the runner must not import
 * `src/config.ts` itself, since that module loads package dependencies a fresh checkout has not installed.
 */
function declaredSections(source: string): string[] {
  const literal = /export const CONFIG_SECTIONS = \[([^\]]*)\] as const/.exec(source)?.[1] ?? '';
  return [...literal.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/**
 * Type-check a one-line file importing `CONFIG_SECTIONS` from the installed package in `home`, with `typescript`
 * and `@types/bun` added at the versions this repository's `package.json` pins under `devDependencies` and no
 * `@esotericsoftware/*` installed (issue #954).
 */
export function checkInstalledSectionsTypecheck(
  home: string,
  installer: 'npm' | 'bun',
): { fault: string | null; note: string; output: string } {
  const specs: string[] = [];
  for (const dep of SECTIONS_TYPECHECK_DEPS) {
    const pin = ROOT_PKG.devDependencies?.[dep];
    if (typeof pin !== 'string' || pin.trim() === '') {
      return {
        fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: package.json devDependencies has no version for ${dep}`,
        note: '',
        output: '',
      };
    }
    specs.push(`${dep}@${pin}`);
  }
  const addDeps =
    installer === 'npm'
      ? run('npm', ['install', ...specs, '--no-audit', '--no-fund'], home)
      : run('bun', ['add', ...specs, '--backend=copyfile'], home);
  let output = addDeps.out;
  const spineScopeDir = join(home, 'node_modules', '@esotericsoftware');
  if (existsSync(spineScopeDir)) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: ${spineScopeDir} exists in ${home}; the type-check requires no @esotericsoftware/* present`,
      note: '',
      output,
    };
  }
  const tscEntry = join(home, 'node_modules', 'typescript', 'bin', 'tsc');
  if (addDeps.status !== 0 || !existsSync(tscEntry)) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: ${installer} install of ${specs.join(', ')} exited ${addDeps.status} and left no ${tscEntry}. ${addDeps.out.trim().slice(0, 1500)}`,
      note: '',
      output,
    };
  }
  writeFileSync(join(home, SECTIONS_TYPECHECK_FILE), SECTIONS_TYPECHECK_SOURCE);
  writeFileSync(join(home, 'tsconfig.json'), `${JSON.stringify(SECTIONS_TSCONFIG, null, 2)}\n`);
  const tscCheck = run('bun', [tscEntry, '-p', '.', '--pretty', 'false'], home);
  output += tscCheck.out;
  if (tscCheck.status !== 0) {
    return {
      fault: `SMOKE_CONFIG_SECTIONS_TYPECHECK_FROM_THE_INSTALL: \`tsc -p .\` on ${SECTIONS_TYPECHECK_FILE} exited ${tscCheck.status}; exit 0 with no @esotericsoftware/* installed was required. ${tscCheck.out.trim().slice(0, 2000)}`,
      note: '',
      output,
    };
  }
  return {
    fault: null,
    note: `tsc -p . passed on ${SECTIONS_TYPECHECK_FILE} (${specs.join(', ')}, no @esotericsoftware/*)`,
    output,
  };
}

// The automatic mesh mode from the install (issue #126): the rig fixture's two parts — an opaque 16x8 cloth and a 4x2 eye region (one region alone on a page is rigc's A27) — on a 40x40 rig, its
// mesh in \`auto\`, through the installed \`rig-parts rig\` — the contour source, rig-c's \`reduceMesh\` through
// \`@rig-c/core/mesh\`, and the installed rigc's gate, whose launcher runs its core entry in an install with no Spine
// runtime (the rigc-entry step above holds that). Green means the gate passed, the motion gate (rig-c/meshcompare, no runtime) passed, and \`mesh_report.json\` says \`auto\`.
const AUTO_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeParts } from '${PACKAGE}/src/parts.ts';
import { encodePngBytes } from '${PACKAGE}/src/raster/png.ts';

const DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'auto-character');
mkdirSync(join(DIR, 'parts'), { recursive: true });
const data = new Uint8ClampedArray(16 * 8 * 4);
for (let i = 0; i < 16 * 8; i++) data.set([200, 120, 80, 255], i * 4);
writeFileSync(join(DIR, 'parts', 'cloth.png'), encodePngBytes({ width: 16, height: 8, data }));
writeFileSync(join(DIR, 'parts', 'eye.png'), encodePngBytes({ width: 4, height: 2, data: data.slice(0, 4 * 2 * 4) }));
writeFileSync(join(DIR, 'parts.json'), serializeParts({
  rig_size: [40, 40],
  scale_rig_per_source: 0.5,
  parts: [
    { name: 'cloth', from: 'full:topwear', x: 10, y: 10, w: 16, h: 8, opaque_px: 128, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 },
    { name: 'eye', from: 'head:face', x: 16, y: 26, w: 4, h: 2, opaque_px: 8, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 },
  ],
  ghost_px: {},
}));
const fit = { minCoverage: 1, maxOvershoot: 2, maxUndercut: 0 };
writeFileSync(join(DIR, 'config.json'), JSON.stringify({
  key: 'smoke_auto',
  assemble: { rig_scale: 0.5, plan: [['cloth', 'full', 'topwear'], ['eye', 'head', 'face']] },
  bones: [{ name: 'body', parent: 'root', at: [20, 30] }, { chain: 'hem', parent: 'body', points: [[14, 14], [22, 14]], tip: [30, 14] }, { name: 'eye', parent: 'body', at: [17, 28] }],
  meshes: { cloth: { auto: { source: { tolerance: 0, margin: 1, spacing: 4 }, sourceBounds: fit, targets: { artFit: fit, maxBoundaryDeviation: 1 }, influences: { maxInfluences: 4, minWeight: 0 }, budget: { maxCandidates: 200 }, minArtSamples: 1, motion: { maxLocalDeformation: 1 } }, r: 8, segments: ['hem'] } },
  regions: { eye: 'eye' },
  motion: { duration: 4, tracks: [{ chain: 'hem', amps: [1, 2], period: 4, phase: 0, lag: 0.1 }] },
}, null, 1));
`;

// The same static import runs on the clean and planted installs. The clean case
// supplies the existing auto rig and its compiled model. Missing modules must
// refuse before the probe reaches argument or fixture processing.
const REMESH_API_PROBE = `import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMeshEditAct, type ApplyMeshEditActInput } from ${JSON.stringify(REMESH_API_IMPORT)};

assert.equal(typeof applyMeshEditAct, 'function');
const [, , parts, modelPath] = process.argv;
assert.ok(parts && modelPath, 'the auto rig and source model are required');
const part = 'cloth';
const rig = join(parts, 'rig');
const out = join(parts, 'remesh-revision');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== 'object' || value === null) return value;
  const fields = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(fields).sort().map(key => [key, sorted(fields[key])]));
};

const cloth = readJson(join(rig, 'rig.json')).skins.default.cloth.cloth;
const { uvs, triangles, width, height } = cloth;
const manifest = readJson(join(parts, 'parts.json'));
const box = manifest.parts.find((row: { name: string }) => row.name === part);
assert.ok(box, 'the auto fixture must have a cloth part');
const modelEntry = readJson(modelPath).skins.find((skin: { name: string }) => skin.name === 'default')?.attachments.cloth.cloth;
assert.equal(modelEntry?.kind, 'mesh');

// Index the fixture's undirected edges by triangle incidence. An edge shared
// by two triangles is interior. Constraining it avoids moving the weighted mesh.
const edgeUses = new Map<string, { a: number; b: number; triangles: number }>();
for (let i = 0; i < triangles.length; i += 3) {
  for (let j = 0; j < 3; j++) {
    const pair = [triangles[i + j], triangles[i + (j + 1) % 3]];
    const a = Math.min(...pair), b = Math.max(...pair);
    const key = a + ',' + b;
    const edge = edgeUses.get(key) ?? { a, b, triangles: 0 };
    edge.triangles++;
    edgeUses.set(key, edge);
  }
}
const edge = [...edgeUses.values()].find(e => e.triangles === 2);
assert.ok(edge, 'the auto mesh must have an interior edge');
const edit: ApplyMeshEditActInput['edit'] = {
  slot: part, skin: 'default', attachment: part, basis: 'setup',
  source: {
    vertexCount: uvs.length / 2, triangleCount: triangles.length / 3, hullLength: cloth.hull,
    hash: sha256(JSON.stringify(modelEntry)),
    frame: { width: manifest.rig_size[0], height: manifest.rig_size[1] },
    // Parts' setup crop origin is the manifest box less the four-pixel pad.
    positions: Array.from({ length: uvs.length / 2 }, (_, i) => [
      width * uvs[2 * i] + (box.x - 4), height * uvs[2 * i + 1] + (box.y - 4),
    ]),
  },
  ops: [{ op: 'edge', a: edge.a, b: edge.b }],
};
const actId = 'smoke-remesh-cloth';
const actSourceHash = sha256('packed auto fixture mesh edit');
const payloadSha256 = sha256(JSON.stringify(sorted(edit)));
const { written } = applyMeshEditAct({
  rig, config: join(parts, 'config.json'), parts, part, out,
  edit, actId, actSourceHash, payloadSha256,
});

const record = readJson(join(out, 'remesh.json'));
assert.equal(record.spec, 'rig-parts-remesh/1');
const request = record.request;
assert.equal(request.part, part);
assert.equal(request.act_id, actId);
assert.equal(request.act_source_hash, actSourceHash);
assert.equal(request.payload_sha256, payloadSha256);
assert.equal(sha256(JSON.stringify(sorted(request.edit))), payloadSha256);
assert.equal(request.ops, 1);
assert.deepEqual(request.applied, { moved: 0, added: 0, removed: 0, constrained: 1 });
assert.equal(readJson(join(out, 'mesh_report.json'))[0].mode, 'delta');
assert.deepEqual([...written].sort(), ['remesh.json', ...record.revision.map((row: { path: string }) => row.path)].sort());
for (const path of ['rig.json', 'motion.json', 'mesh_report.json', 'images/cloth.png']) {
  const bytes = readFileSync(join(out, path));
  const row = record.revision.find((entry: { path: string }) => entry.path === path);
  assert.deepEqual(row, { path, bytes: bytes.length, sha256: sha256(bytes) });
}
console.log('REMESH_API ' + JSON.stringify({ part, ops: request.ops, constrained: request.applied.constrained, actId, payloadSha256, files: written.length }));
`;

const ASSEMBLY_READING_PROBE = `import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { assemblyConfigReading, assemblyConfigChanges } from '${PACKAGE}/assembly-reading';
import type { PartsFile } from '${PACKAGE}/src/parts.ts';

const path = 'assembly_reading_config.json';
const config = {
  key: 'smoke_assembly_reading',
  seethrough: { resolution: 32, steps: 20, seed: 1, offload: false },
  assemble: { rig_scale: 1, plan: [['face', 'full', 'face']] },
};
const parts: PartsFile = { rig_size: [32, 32], scale_rig_per_source: 1, parts: [], ghost_px: {} };
writeFileSync(path, JSON.stringify(config));
const reading = assemblyConfigReading(path, parts);
assert.match(reading.sha256, /^[a-f0-9]{64}$/);
assert.ok(reading.fields.some(field => field.name === 'assemble.rig_scale'));
const recorded = { ...parts, assembly_config: reading };
assert.deepEqual(assemblyConfigChanges(path, recorded), []);
config.assemble.rig_scale = 0.5;
writeFileSync(path, JSON.stringify(config));
assert.deepEqual(assemblyConfigChanges(path, recorded), ['assemble.rig_scale']);
assert.deepEqual(assemblyConfigChanges(path, parts), []);
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/assembly-reading'));
`;

const PHYSICS_CLIPS_PROBE = `import assert from 'node:assert/strict';
import { physicsOnlyClips } from '${PACKAGE}/physics-clips';

const keys = [{ t: 0, v: [0] }, { t: 1, v: [0] }];
const wind = { physics: 'sway', property: 'wind', keys };
const motion = {
  spec: 'rigc-motion/1',
  archetype: 'smoke_physics_clips',
  cut: 'smoke_physics_clips',
  easings: {},
  groups: {},
  animations: {
    idle: { duration: 1, tracks: [wind] },
    pose: { duration: 1, tracks: [{ bone: 'root', property: 'translatex', keys }] },
    gust: { duration: 1, tracks: [wind, { physics: 'hem', property: 'wind', keys }, { physics: 'sway', property: 'mix', keys }] },
  },
};
assert.deepEqual(physicsOnlyClips(motion), [{ name: 'gust', duration: 1, constraints: ['sway', 'hem'] }]);
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/physics-clips'));
`;

const REPLACEMENT_PROBE = `import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { replacementTreeDigest, REPLACEMENT_RECORD_SPEC, readReplacementRecord } from '${PACKAGE}/replace-parts';

mkdirSync('empty-parts-tree');
assert.equal(replacementTreeDigest('empty-parts-tree'), createHash('sha256').update('[]\\n').digest('hex'));
assert.equal(REPLACEMENT_RECORD_SPEC, 'rig-parts-replacement/1');
assert.equal(typeof readReplacementRecord, 'function');
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/replace-parts'));
`;

const CLOTH_TARGETS_PROBE = `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import clothTargets from '${PACKAGE}/cloth-targets.json' with { type: 'json' };

const resolved = import.meta.resolve('${PACKAGE}/cloth-targets.json');
const raw = JSON.parse(readFileSync(fileURLToPath(resolved), 'utf8'));
assert.deepEqual(clothTargets, raw);
assert.equal(clothTargets.schema, 'rig-parts/cloth-targets@1');
assert.ok(Array.isArray(clothTargets.targets) && clothTargets.targets.length > 0 && clothTargets.targets.every((t: unknown) => typeof t === 'string' && t.length > 0));
console.log('RESOLVED ' + resolved);
`;

// The installed `build --all-sets` output loaded through `@rig-c/play` (issue #741): an 80x80 painting scaled 0.5 to a
// 40x40 rig with a `cloth` mesh (`full:neckwear`) and a `badge` region (`head:headwear`), plus two attachment sets —
// `authored` with `focus: [60, 20]` (crop space -> `[10, 30]` in Spine world on the 40x40 rig) and `absent` without
// `focus`. Built from the installed `rig-parts` CLI, then loaded by a fresh `@rig-c/play` install in `play-consumer`.
const PLAY_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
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
const PLAY_PROBE = `import { existsSync, readFileSync } from 'node:fs';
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

/** The draw order both inputs must read back in, and the opaque count of each layer. */
const EXPECT_ORDER = ['back hair', 'face', 'eyebrow-l'];
const EXPECT_OPAQUE: Record<string, number> = { 'back hair': 300, face: 100, 'eyebrow-l': 5 };

// ---------------------------------------------------------------------------
// running things
// ---------------------------------------------------------------------------

interface Ran {
  status: number;
  out: string;
}

const smokePackages: Record<string, string> = { npm: 'npm', rigc: '@rig-c/core' };

function run(cmd: string, args: string[], cwd: string, env?: Record<string, string | undefined>): Ran {
  return runSmokeCommand(cmd, args, cwd, env, smokePackages);
}

function onPath(cmd: string): string | null {
  return findSmokeExecutable(cmd);
}

/** Inspect actual installed package owners; equal versions under two names are still two cores. */
export function coreInstallFault(home: string): string | null {
  const cores: Array<{ name: unknown; root: string; entry: unknown }> = [];
  const owners: string[] = [];
  const seen = new Set<string>();
  const modules = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue;
      const path = join(directory, item.name);
      if (item.name.startsWith('@')) { modules(path); continue; }
      const manifest = join(path, 'package.json');
      if (!existsSync(manifest)) continue;
      const root = realpathSync.native(path);
      if (seen.has(root)) continue;
      seen.add(root);
      const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown; bin?: Record<string, unknown> };
      const entry = pkg.bin?.rigc;
      if (entry !== undefined) owners.push(root);
      if (pkg.name === 'rig-c' || pkg.name === '@rig-c/core') cores.push({ name: pkg.name, root, entry });
      modules(join(path, 'node_modules'));
    }
  };
  modules(join(home, 'node_modules'));
  if (cores.length !== 1 || cores[0].name !== '@rig-c/core' || owners.length !== 1 || owners[0] !== cores[0].root)
    return 'SMOKE_ONE_CORE: required exactly one @rig-c/core and one rigc package owner; found cores ' + JSON.stringify(cores.map(c => c.name)) + ', rigc owners ' + owners.length;
  const core = cores[0];
  if (typeof core.entry !== 'string' || !isSmokePathInside(core.root, resolve(core.root, core.entry)))
    return 'SMOKE_ONE_CORE: @rig-c/core must declare a rigc entry inside its package';
  // POSIX installers link the selected command directly. Windows script/native launcher shapes
  // remain covered by the existing process and selected-launcher controls plus rigc --version.
  if (process.platform !== 'win32') {
    const bin = join(home, 'node_modules', '.bin', 'rigc');
    if (!existsSync(bin) || realpathSync.native(bin) !== realpathSync.native(resolve(core.root, core.entry)))
      return 'SMOKE_ONE_CORE: selected .bin/rigc does not target the unique @rig-c/core launcher';
  }
  return null;
}

/** Small generated controls; none of these mutations touches the source tree. */
export function checkCoreInstall(): void {
  const root = mkdtempSync(join(tmpdir(), 'parts-core-identity-'));
  const expect = (ok: boolean, name: string): void => {
    if (!ok) throw new Error(name);
    console.log('  PASS  ' + name);
  };
  const add = (home: string, name: string): string => {
    const pkg = join(home, 'node_modules', name);
    mkdirSync(join(pkg, 'bin'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, version: '2.82.0', bin: { rigc: 'bin/rigc.cjs' } }));
    const entry = join(pkg, 'bin', 'rigc.cjs');
    writeFileSync(entry, '#!/usr/bin/env node\n');
    return entry;
  };
  const link = (home: string, entry: string): void => {
    if (process.platform === 'win32') return;
    const bin = join(home, 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    symlinkSync(relative(bin, entry), join(bin, 'rigc'));
  };
  try {
    const positive = join(root, 'scoped'); link(positive, add(positive, '@rig-c/core'));
    expect(coreInstallFault(positive) === null, 'SMOKE_ONE_CORE_SCOPED_CONTROL');
    const legacy = join(root, 'legacy'); link(legacy, add(legacy, 'rig-c'));
    expect(coreInstallFault(legacy)?.includes('SMOKE_ONE_CORE') === true, 'SMOKE_ONE_CORE_LEGACY_REFUSED');
    const both = join(root, 'both'); link(both, add(both, '@rig-c/core')); add(both, 'rig-c');
    expect(coreInstallFault(both)?.includes('SMOKE_ONE_CORE') === true, 'SMOKE_ONE_CORE_BOTH_NAMES_REFUSED');
    if (process.platform !== 'win32') {
      const wrong = join(root, 'wrong-bin'); add(wrong, '@rig-c/core');
      const foreign = join(wrong, 'foreign.cjs'); writeFileSync(foreign, ''); link(wrong, foreign);
      expect(coreInstallFault(wrong)?.includes('does not target') === true, 'SMOKE_ONE_CORE_WRONG_BIN_REFUSED');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}

export const EXIT_GREEN = 0;
export const EXIT_RED = 1;
export const EXIT_NOTHING_RAN = 2;
export const EXIT_NOT_SERVED = 3;
export const EXIT_ALIAS_WAIT = 4;
export const DEFAULT_WAIT_MINUTES = 15;
export const DEFAULT_ALIAS_WAIT_MINUTES = 15;

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function elapsedText(ms: number): string {
  const whole = Math.round(ms / 1000);
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`;
}

function backoffMs(attempt: number): number {
  return Math.min(5000 * 2 ** (attempt - 1), 30000);
}

export interface RegistryWait {
  served: boolean;
  attempts: number;
  ms: number;
  last: string;
  missing: 'none' | 'packument' | 'tarball';
  packument: { attempt: number; ms: number } | null;
  tgz: string;
}

export interface RegistryWaitHooks {
  run?: (cmd: string, args: string[], cwd: string) => Ran;
  sleep?: (ms: number) => void;
  log?: (line: string) => void;
}

export function waitForRegistry(spec: string, minutes: number, cwd: string, into: string, hooks?: RegistryWaitHooks): RegistryWait {
  const runner = hooks?.run ?? run;
  const sleeper = hooks?.sleep ?? sleepMs;
  const logger = hooks?.log ?? ((line: string): void => console.log(line));
  logger(`  waiting up to ${minutes} min for the registry to serve ${spec} (packument and tarball)`);
  const started = Date.now();
  const deadline = started + Math.round(minutes * 60_000);
  let attempts = 0;
  let last = '';
  let missing: 'none' | 'packument' | 'tarball' = 'packument';
  let packument: { attempt: number; ms: number } | null = null;
  for (;;) {
    attempts += 1;
    // `--prefer-online`: npm caches a packument, a negative answer included, and
    // a poll reading its own earlier 404 would wait out the whole ceiling.
    const asked = runner('npm', ['view', spec, 'version', '--prefer-online'], cwd);
    if (asked.status === 0) {
      if (packument === null) packument = { attempt: attempts, ms: Date.now() - started };
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into, { recursive: true });
      const packed = runner('npm', ['pack', spec, '--pack-destination', into, '--silent', '--prefer-online'], into);
      const made = existsSync(into) ? readdirSync(into).filter((f) => f.endsWith('.tgz')) : [];
      const tgz = packed.status === 0 && made.length === 1 ? join(into, made[0]) : '';
      if (tgz !== '' && existsSync(tgz) && statSync(tgz).size > 0) {
        return { served: true, attempts, ms: Date.now() - started, last: asked.out.trim(), missing: 'none', packument, tgz };
      }
      missing = 'tarball';
      const said = packed.out.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !/A complete log of this run/.test(l));
      last = said.find((l) => /\berror code\b/.test(l)) ?? said[0] ?? `npm pack ${spec} exited ${packed.status}`;
    } else {
      missing = 'packument';
      const said = asked.out.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !/A complete log of this run/.test(l));
      last = said.find((l) => /\berror code\b/.test(l)) ?? said[0] ?? `npm view ${spec} exited ${asked.status}`;
    }
    const left = deadline - Date.now();
    if (left <= 0) return { served: false, attempts, ms: Date.now() - started, last, missing, packument, tgz: '' };
    const nap = Math.min(backoffMs(attempts), left);
    const piece =
      packument === null
        ? 'packument not served yet'
        : `packument served on attempt ${packument.attempt} (${elapsedText(packument.ms)}), tarball not served yet`;
    logger(`  the registry is not serving ${spec} yet (${piece}) — attempt ${attempts}, ${elapsedText(Date.now() - started)} into its ${minutes} min wait; asking again in ${Math.round(nap / 1000)}s`);
    sleeper(nap);
  }
}

// ---------------------------------------------------------------------------
// the tarball, and the plants that patch a COPY of it
// ---------------------------------------------------------------------------

type Plant = 'none' | 'drop-src-module' | 'drop-remesh-api' | 'drop-build-process' | 'drop-rigc' | 'drop-psd' | 'add-spine-core';
const REMOVED_MODULES: Partial<Record<Plant, string>> = {
  'drop-src-module': 'src/layers.ts',
  'drop-remesh-api': REMESH_API_PATH,
  'drop-build-process': BUILD_PROCESS_PATH,
};

/** The runtime the add-spine-core plant puts into the packed package.json's dependencies, at the pin rig-c develops against. */
const SPINE_CORE = '@esotericsoftware/spine-core';
const SPINE_CORE_PIN = '4.3.13';

const PLANTED: Record<Exclude<Plant, 'none'>, { names: string[]; steps: string[]; what: string; missingImport?: string }> = {
  'drop-src-module': {
    names: ['layers.ts'],
    steps: ['layers'],
    what: '`src/layers.ts` removed from the packed tree. `files` names the `src` DIRECTORY, so a module leaves the package by leaving the tree, and the install is where `layers` cannot find its reader',
  },
  'drop-remesh-api': {
    names: [REMESH_API_PATH],
    steps: ['remesh-api'],
    missingImport: REMESH_API_IMPORT,
    what: '`src/remesh-api.ts` removed from the packed tree. The installed Bun consumer must fail at the remesh API import',
  },
  'drop-build-process': {
    names: [BUILD_PROCESS_PATH],
    steps: ['remesh-api'],
    missingImport: `../${BUILD_PROCESS_PATH}`,
    what: '`tools/build-process.ts` removed from the packed tree. The installed Bun consumer must fail at the remesh API import',
  },
  'drop-rigc': {
    names: ['@rig-c/core'],
    steps: ['fixture', 'layers', 'contour', 'auto'],
    what: '`@rig-c/core` removed from `dependencies`. A checkout would not notice — it is already in node_modules — and the install is where the PNG codec, the coordinate door and the contour mesh outline functions have nothing to import',
  },
  'drop-psd': {
    names: ['ag-psd'],
    steps: ['fixture', 'layers'],
    what: '`ag-psd` removed from `dependencies`: the PSD reader is imported by every `layers` call, so the whole command goes, not just the PSD half',
  },
  'add-spine-core': {
    names: ['@esotericsoftware/spine-core'],
    steps: ['rigc-entry'],
    what: "`@esotericsoftware/spine-core` ADDED to `dependencies`: the installed rigc's launcher then finds the runtime and runs cli.ts, the round trip — the shape this repository's CI has, not the shape an install has, so a smoke that cannot tell the two apart would certify the wrong one",
  },
};

function tarPaths(tgz: string, cwd: string): string[] {
  const listed = run('tar', ['-tzf', tgz], cwd);
  if (listed.status !== 0) return [];
  return listed.out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.endsWith('/'))
    .map((l) => (l.startsWith('package/') ? l.slice('package/'.length) : l));
}

function tarballFor(work: string, source: { kind: 'tree' } | { kind: 'registry'; spec: string }, plant: Plant, fetchedTgz?: string): { tgz: string; faults: string[]; packedPaths: number; evidence: string } {
  const faults: string[] = [];
  const packDir = join(work, 'pack');
  mkdirSync(packDir, { recursive: true });
  let packed: Ran = { status: 0, out: '' };
  if (source.kind === 'registry' && fetchedTgz !== undefined && fetchedTgz !== '' && existsSync(fetchedTgz)) {
    copyFileSync(fetchedTgz, join(packDir, basename(fetchedTgz)));
  } else {
    packed =
      source.kind === 'tree'
        ? run('npm', ['pack', ROOT, '--pack-destination', packDir, '--silent'], work)
        : run('npm', ['pack', source.spec, '--pack-destination', packDir, '--silent', '--prefer-online'], work);
  }
  const tarballs = existsSync(packDir) ? readdirSync(packDir).filter((f) => f.endsWith('.tgz')) : [];
  if (packed.status !== 0 || tarballs.length !== 1) {
    faults.push(`SMOKE_PACK_WROTE_A_TARBALL: \`npm pack\` exited ${packed.status} and left ${tarballs.length} tarball(s) in ${packDir}; one was required. ${packed.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const first = join(packDir, tarballs[0]);
  const paths = tarPaths(first, work);
  if (plant === 'none') return { tgz: first, faults, packedPaths: paths.length, evidence: '' };

  const patchDir = join(work, 'patched');
  mkdirSync(patchDir, { recursive: true });
  const untar = run('tar', ['-xzf', first, '-C', patchDir], work);
  const pkgDir = join(patchDir, 'package');
  const pkgPath = join(pkgDir, 'package.json');
  if (untar.status !== 0 || !existsSync(pkgPath)) {
    faults.push(`SMOKE_PLANT_APPLIED: extracting ${first} left no package/package.json under ${patchDir}. ${untar.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
  const removedPath = REMOVED_MODULES[plant];
  if (plant === 'drop-rigc' || plant === 'drop-psd') {
    delete (pkg.dependencies ?? {})[plant === 'drop-rigc' ? '@rig-c/core' : 'ag-psd'];
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'add-spine-core') {
    pkg.dependencies = { ...(pkg.dependencies ?? {}), [SPINE_CORE]: SPINE_CORE_PIN };
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (removedPath !== undefined) {
    const victim = join(pkgDir, removedPath);
    if (!paths.includes(removedPath) || !existsSync(victim)) {
      faults.push(`SMOKE_PLANT_APPLIED: ${removedPath} is not in the packed tree, so removing it plants nothing`);
      return { tgz: '', faults, packedPaths: 0, evidence: '' };
    }
    rmSync(victim);
  }
  const repackDir = join(work, 'repack');
  mkdirSync(repackDir, { recursive: true });
  const repacked = run('npm', ['pack', pkgDir, '--pack-destination', repackDir, '--silent'], work);
  const again = readdirSync(repackDir).filter((f) => f.endsWith('.tgz'));
  if (repacked.status !== 0 || again.length !== 1) {
    faults.push(`SMOKE_PLANT_APPLIED: re-packing the patched copy exited ${repacked.status} with ${again.length} tarball(s). ${repacked.out.trim()}`);
    return { tgz: '', faults, packedPaths: 0, evidence: '' };
  }
  const second = join(repackDir, again[0]);
  // 🚨 The control on the plant itself, read out of the tarball that will be
  // installed: a plant that removed nothing would let the inverted verdict
  // report that a correct package fails.
  const after = tarPaths(second, work);
  let evidence = '';
  if (removedPath !== undefined) {
    if (after.length === 0 || after.includes(removedPath)) faults.push(`SMOKE_PLANT_APPLIED: the repacked path list did not establish removal of ${removedPath}`);
    else evidence = `the plant took ${removedPath} out of the pack`;
  } else {
    const dep = plant === 'drop-rigc' ? '@rig-c/core' : plant === 'drop-psd' ? 'ag-psd' : SPINE_CORE;
    const shipped = run('tar', ['-xzOf', second, 'package/package.json'], work);
    const deps = shipped.status === 0 ? ((JSON.parse(shipped.out) as { dependencies?: Record<string, string> }).dependencies ?? {}) : {};
    const applied = plant === 'add-spine-core' ? dep in deps : !(dep in deps);
    if (shipped.status !== 0 || !applied) faults.push(`SMOKE_PLANT_APPLIED: the packed package.json ${plant === 'add-spine-core' ? 'does not declare' : 'still declares'} ${dep}, so nothing was planted`);
    else evidence = `the packed package.json declares ${Object.keys(deps).join(', ') || 'no dependency'}${plant === 'add-spine-core' ? '' : `, without ${dep}`}`;
  }
  return { tgz: second, faults, packedPaths: after.length, evidence };
}

// ---------------------------------------------------------------------------
// one case
// ---------------------------------------------------------------------------

interface CaseSpec {
  name: string;
  source: { kind: 'tree' } | { kind: 'registry'; spec: string };
  installer: 'npm' | 'bun';
  plant: Plant;
  dirName: string;
  playVersion: string;
}

interface CaseResult {
  faults: string[];
  steps: string[];
  notes: string[];
  output: string;
}

/** The rows of a `layers` table: name and opaque count, in the order printed. */
function tableRows(out: string): Array<{ name: string; opaque: number }> {
  const rows: Array<{ name: string; opaque: number }> = [];
  for (const line of out.split('\n')) {
    const m = /^ {2}(\d+) {2}(.+?) {2,}(body|head) {2}/.exec(line);
    if (m === null) continue;
    const cells = line.trim().split(/ {2,}/);
    rows.push({ name: m[2].trim(), opaque: Number(cells[6]) });
  }
  return rows;
}

function runCase(spec: CaseSpec, work: string, keep: boolean, fetchedTgz?: string): CaseResult {
  const faults: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  let output = '';
  const fault = (step: string, message: string): void => {
    faults.push(message);
    steps.push(step);
  };

  const built = tarballFor(work, spec.source, spec.plant, fetchedTgz);
  for (const f of built.faults) fault('pack', f);
  if (built.tgz === '') return { faults, steps, notes, output };
  notes.push(`the tarball carries ${built.packedPaths} path(s)`);
  if (built.evidence !== '') notes.push(built.evidence);

  // An EMPTY directory with a package.json of its own, so npm resolves here and
  // does not walk up. `realpathSync` because a module specifier resolves
  // through the real path (macOS reaches its temp dir as /var and reports /private/var).
  mkdirSync(join(work, spec.dirName), { recursive: true });
  const home = realpathSync(join(work, spec.dirName));
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'rig-parts-install-smoke', private: true, version: '0.0.0', type: 'module' }, null, 2)}\n`);
  const install = spec.installer === 'npm' ? run('npm', ['install', built.tgz, '--no-audit', '--no-fund'], home) : run('bun', ['add', built.tgz, '--backend=copyfile'], home);
  output += install.out;
  const pkgRoot = join(home, 'node_modules', PACKAGE);
  const bin = join(home, 'node_modules', '.bin', COMMAND);
  if (!existsSync(join(pkgRoot, 'package.json')) || onPath(bin) === null) {
    fault('install', `SMOKE_INSTALL_EMPTY_DIR: ${spec.installer} install of ${built.tgz} exited ${install.status} and left ${existsSync(pkgRoot) ? `no .bin/${COMMAND}` : `no node_modules/${PACKAGE}`} under ${home}. ${install.out.trim().slice(0, 3000)}`);
    if (!keep) rmSync(home, { recursive: true, force: true });
    return { faults, steps, notes, output };
  }
  const installedPkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
    version?: string; bin?: Record<string, string>; dependencies?: Record<string, string>; exports?: Record<string, unknown>;
  };
  for (const name of Object.keys(installedPkg.bin ?? {})) smokePackages[name] = PACKAGE;
  const runRemeshApi = (args: string[]): void => {
    const probeFile = join(home, 'remesh_api_probe.ts');
    writeFileSync(probeFile, REMESH_API_PROBE);
    const probe = run('bun', [probeFile, ...args], home);
    output += probe.out;
    const evidence = probe.out.split('\n').find(line => line.startsWith('REMESH_API '));
    if (probe.status !== 0 || evidence === undefined) {
      fault('remesh-api', `SMOKE_REMESH_API_FROM_THE_INSTALL: \`${REMESH_API_IMPORT}\` probe exited ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(evidence);
    }
  };
  if (spec.plant !== 'none' && PLANTED[spec.plant].missingImport !== undefined) {
    runRemeshApi([]);
    return { faults, steps, notes, output };
  }

  const installedVersion = installedPkg.version ?? '';
  const coreFault = coreInstallFault(home);
  if (coreFault !== null) fault('core-identity', coreFault);
  else notes.push('exactly one @rig-c/core owns rigc in the fresh install');
  if (spec.plant === 'none' && coreFault === null) {
    const range = installedPkg.dependencies?.['@rig-c/core'];
    const coreSpec = '@rig-c/core@' + range;
    const beside = typeof range !== 'string' ? null : spec.installer === 'npm'
      ? run('npm', ['install', coreSpec, '--no-audit', '--no-fund'], home)
      : run('bun', ['add', coreSpec, '--backend=copyfile'], home);
    if (beside !== null) output += beside.out;
    const after = coreInstallFault(home);
    if (beside === null || beside.status !== 0 || after !== null)
      fault('core-identity', after ?? 'SMOKE_ONE_CORE: installing the declared canonical core beside parts failed');
    else notes.push('a direct @rig-c/core dependency beside parts still has one core and one rigc owner');
  }


  // Older registry artifacts predate the named export. The tree must always carry it.
  const assemblyReadingPath = join(pkgRoot, ASSEMBLY_READING_PATH);
  const assemblyReadingTarget = installedPkg.exports?.[ASSEMBLY_READING_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || assemblyReadingTarget !== undefined || existsSync(assemblyReadingPath))) {
    const probeFile = join(home, 'assembly_reading_probe.ts');
    writeFileSync(probeFile, ASSEMBLY_READING_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(assemblyReadingPath) && relative(realpathSync.native(assemblyReadingPath), realpathSync.native(resolvedPath)) === '';
    if (assemblyReadingTarget !== `./${ASSEMBLY_READING_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('assembly-reading', `SMOKE_ASSEMBLY_READING_FROM_THE_INSTALL: ${PACKAGE}/assembly-reading must resolve to ${assemblyReadingPath} and pass the digest probe; export ${JSON.stringify(assemblyReadingTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/assembly-reading matched its recorded digest, named the changed assemble.rig_scale field, and accepted a legacy manifest`);
    }
  }

  const physicsClipsPath = join(pkgRoot, PHYSICS_CLIPS_PATH);
  const physicsClipsTarget = installedPkg.exports?.[PHYSICS_CLIPS_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || physicsClipsTarget !== undefined || existsSync(physicsClipsPath))) {
    const probeFile = join(home, 'physics_clips_probe.ts');
    writeFileSync(probeFile, PHYSICS_CLIPS_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(physicsClipsPath) && relative(realpathSync.native(physicsClipsPath), realpathSync.native(resolvedPath)) === '';
    if (physicsClipsTarget !== `./${PHYSICS_CLIPS_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('physics-clips', `SMOKE_PHYSICS_CLIPS_FROM_THE_INSTALL: ${PACKAGE}/physics-clips must resolve to ${physicsClipsPath} and pass the clip probe; export ${JSON.stringify(physicsClipsTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/physics-clips listed the physics-only side clip with distinct constraints in first-keyed order`);
    }
  }

  const replacementPath = join(pkgRoot, REPLACEMENT_PATH);
  const replacementTarget = installedPkg.exports?.[REPLACEMENT_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || replacementTarget !== undefined || existsSync(replacementPath))) {
    const probeFile = join(home, 'replacement_probe.ts');
    writeFileSync(probeFile, REPLACEMENT_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(replacementPath) && relative(realpathSync.native(replacementPath), realpathSync.native(resolvedPath)) === '';
    if (replacementTarget !== `./${REPLACEMENT_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('replace-parts', `SMOKE_REPLACEMENT_FROM_THE_INSTALL: ${PACKAGE}/replace-parts must resolve to ${replacementPath} and pass the digest probe; export ${JSON.stringify(replacementTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/replace-parts imported in Bun and matched the independently computed empty inventory digest`);
    }
  }

  const clothTargetsPath = join(pkgRoot, CLOTH_TARGETS_PATH);
  const clothTargetsTarget = installedPkg.exports?.[CLOTH_TARGETS_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || clothTargetsTarget !== undefined || existsSync(clothTargetsPath))) {
    const probeFile = join(home, 'cloth_targets_probe.ts');
    writeFileSync(probeFile, CLOTH_TARGETS_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(clothTargetsPath) && relative(realpathSync.native(clothTargetsPath), realpathSync.native(resolvedPath)) === '';
    if (clothTargetsTarget !== `./${CLOTH_TARGETS_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('cloth-targets', `SMOKE_CLOTH_TARGETS_FROM_THE_INSTALL: ${PACKAGE}/cloth-targets.json must resolve to ${clothTargetsPath} and carry schema "rig-parts/cloth-targets@1" with a non-empty string targets list; export ${JSON.stringify(clothTargetsTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/cloth-targets.json resolved to ${CLOTH_TARGETS_PATH} with schema rig-parts/cloth-targets@1`);
    }
  }

  // --version, from the install, against the installed package.json.
  const version = run(bin, ['--version'], home);
  output += version.out;
  if (version.status !== 0 || version.out.trim() !== installedVersion) {
    fault('version', `SMOKE_VERSION_FROM_THE_INSTALL: \`${COMMAND} --version\` exited ${version.status} saying ${JSON.stringify(version.out.trim().slice(0, 400))}; the installed package.json says ${installedVersion}`);
  }

  // Every other command the installed package.json's \`bin\` declares — the former
  // name kept for the transition (README, Requirements) — runs too, once, and
  // says the same version. Read off the install, so what is proved is what an
  // upgrade from the former name runs, not what the tree meant to ship.
  const others = Object.keys(installedPkg.bin ?? {}).filter((name) => name !== COMMAND).sort();
  for (const name of others) {
    const other = join(home, 'node_modules', '.bin', name);
    const said = onPath(other) !== null ? run(other, ['--version'], home) : null;
    if (said !== null) output += said.out;
    if (said === null || said.status !== 0 || said.out.trim() !== installedVersion) {
      fault('bin', `SMOKE_EVERY_BIN_RUNS_FROM_THE_INSTALL: the installed package.json declares the command \`${name}\`; ${said === null ? `${spec.installer} left no .bin/${name}` : `\`${name} --version\` exited ${said.status} saying ${JSON.stringify(said.out.trim().slice(0, 400))}`}; exit 0 and ${installedVersion} were required`);
    }
  }
  if (others.length > 0 && !steps.includes('bin')) notes.push(`the command(s) ${others.join(', ')} beside ${COMMAND} ran from the install and said ${installedVersion}`);

  // The installed rigc's entry: neither rig-parts nor rig-c 2.x installs spine-core, so rigc's launcher
  // must find no runtime from its own package root and run cli_core.ts, rigc's own validator.
  const rigcBin = join(home, 'node_modules', '.bin', 'rigc');
  const rigcVersion = onPath(rigcBin) !== null ? run(rigcBin, ['--version'], home) : null;
  if (rigcVersion !== null) output += rigcVersion.out;
  const entryLine = rigcVersion?.out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('entry:')) ?? null;
  if (rigcVersion === null || rigcVersion.status !== 0 || entryLine === null || !/^entry: cli_core\.ts — @esotericsoftware\/spine-core absent — /.test(entryLine)) {
    fault(
      'rigc-entry',
      `SMOKE_RIGC_RUNS_THE_CORE_ENTRY: ${rigcVersion === null ? `no rigc at ${rigcBin}` : `\`rigc --version\` exited ${rigcVersion.status}, entry line ${JSON.stringify(entryLine)}`}; "entry: cli_core.ts — ${SPINE_CORE} absent — …" was required — an install of rig-parts carries no Spine runtime, so its build is gated by rigc's own validator`,
    );
  } else notes.push(`the installed rigc says ${entryLine}`);

  const runAutoAndRemesh = (): void => {
    // The automatic mesh mode, from the install, through the installed rig command and rigc's gate.
    writeFileSync(join(home, 'make_auto.ts'), AUTO_GENERATOR);
    const autoGen = run('bun', [join(home, 'make_auto.ts')], home);
    output += autoGen.out;
    const autoDir = join(home, 'auto-character');
    const autoRig = autoGen.status === 0 ? run(bin, ['rig', '--config', join(autoDir, 'config.json'), '--parts', autoDir, '--out', join(autoDir, 'rig')], home) : null;
    if (autoRig !== null) output += autoRig.out;
    const autoReport = existsSync(join(autoDir, 'rig', 'mesh_report.json')) ? (JSON.parse(readFileSync(join(autoDir, 'rig', 'mesh_report.json'), 'utf8')) as Array<{ mode?: unknown; vertices?: unknown; deformation?: { verdict?: unknown } }>) : null;
    const autoLine = autoRig?.out.split('\n').find((l) => l.includes('mesh cloth')) ?? '';
    // Issue #126 item 3: the motion gate ran from the install too — rig-c/meshcompare with no Spine runtime — and passed.
    if (autoRig === null || autoRig.status !== 0 || autoReport?.[0]?.mode !== 'auto' || autoReport[0].deformation?.verdict !== 'pass' || !/; motion \S+ <= 1 at idle@/.test(autoLine)) {
      fault(
        'auto',
        `SMOKE_AUTO_MESH_FROM_THE_INSTALL: ${
          autoRig === null
            ? `\`bun make_auto.ts\` exited ${autoGen.status}. ${autoGen.out.trim().slice(0, 1500)}`
            : `\`rig-parts rig\` exited ${autoRig.status}; mesh_report.json ${autoReport === null ? 'not written' : `mode ${JSON.stringify(autoReport[0]?.mode)}`}; exit 0, mode "auto", a motion verdict "pass" and a mesh line reading "motion <value> <= 1 at idle@…" were required. ${autoRig.out.trim().split('\n').filter((l) => /FAIL|rror|rigc/.test(l)).slice(0, 4).join(' | ').slice(0, 1500)}`
        }`,
      );
      return;
    }
    notes.push(`an auto mesh built from the install, passed the installed rigc's gate and its motion gate: ${autoLine.trim()}`);

    if (spec.plant === 'none') {
      const rig = join(autoDir, 'rig');
      const sourceBuild = join(autoDir, 'source-build');
      const model = join(sourceBuild, 'skeleton.model.json');
      const source = run(rigcBin, [
        'build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'),
        '--out', sourceBuild, '--profile', 'rig-play', '--pack', '--page-edges', 'free', '--pack-shape', 'polygon',
      ], home);
      output += source.out;
      if (source.status !== 0 || !existsSync(model)) {
        fault('remesh-api-source', `SMOKE_REMESH_API_SOURCE_MODEL: installed rigc build exited ${source.status} and must write skeleton.model.json. ${source.out.trim().slice(0, 1500)}`);
        return;
      }
      runRemeshApi([autoDir, model]);
    }
  };
  if (spec.name === 'remesh-api') {
    runAutoAndRemesh();
    return { faults, steps, notes, output };
  }

  // The fixture: written here, generated by the package's own modules.
  writeFileSync(join(home, 'make_fixture.ts'), GENERATOR);
  const gen = run('bun', [join(home, 'make_fixture.ts')], home);
  output += gen.out;
  if (gen.status !== 0) {
    fault('fixture', `SMOKE_FIXTURE_FROM_THE_PACKAGE: \`bun make_fixture.ts\` exited ${gen.status}. ${gen.out.trim().slice(0, 3000)}`);
  } else {
    const resolved = [...gen.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
    const outsideInstall = resolved.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
    if (resolved.length !== 2 || outsideInstall.length > 0) {
      fault('fixture', `SMOKE_FIXTURE_FROM_THE_PACKAGE: the generator's imports resolved to ${resolved.join(', ') || '(nothing)'}; both were required under ${join(home, 'node_modules')}`);
    } else notes.push(`the fixture's codec and PSD writer resolved inside the install`);
  }

  // `layers`, twice: the wrapper form and the PSD form must read back the same
  // draw order and the same opaque counts.
  for (const [label, input] of [
    ['wrapper', join(home, 'wrapper')],
    ['psd', join(home, 'fixture.psd')],
  ] as const) {
    const table = run(bin, ['layers', input], home);
    output += table.out;
    const rows = tableRows(table.out);
    const order = rows.map((r) => r.name).join(' < ');
    const counts = rows.every((r) => EXPECT_OPAQUE[r.name] === r.opaque);
    if (table.status !== 0 || order !== EXPECT_ORDER.join(' < ') || !counts) {
      fault(
        'layers',
        `SMOKE_LAYERS_READS_THE_FIXTURE: \`rig-parts layers\` on the ${label} input exited ${table.status} with order "${order}"${counts ? '' : ` and counts ${rows.map((r) => `${r.name}=${r.opaque}`).join(', ')}`}; "${EXPECT_ORDER.join(' < ')}" with ${Object.entries(EXPECT_OPAQUE).map(([n, c]) => `${n}=${c}`).join(', ')} was required. ${table.out.trim().slice(0, 2000)}`,
      );
    } else notes.push(`layers read the ${label} input: ${order}`);
  }

  // `sheet`, which exercises the resampler, the compositor, rigc's font and the encoder.
  const sheetOut = join(home, 'sheet.png');
  const sheet = run(bin, ['sheet', '--source', join(home, 'painting.png'), '--layers', join(home, 'wrapper'), '--out', sheetOut, '--cell', '60', '--cols', '2'], home);
  output += sheet.out;
  const header = existsSync(sheetOut) ? readFileSync(sheetOut) : null;
  const w = header !== null && header.length >= 24 ? header.readUInt32BE(16) : 0;
  const h = header !== null && header.length >= 24 ? header.readUInt32BE(20) : 0;
  if (sheet.status !== 0 || w !== 120 || h !== 120) {
    fault('sheet', `SMOKE_SHEET_WRITES_ITS_PNG: \`rig-parts sheet\` exited ${sheet.status} and wrote ${header === null ? 'nothing' : `a ${w}x${h} file`}; 120x120 (4 tiles, 2 columns of 60) was required. ${sheet.out.trim().slice(0, 2000)}`);
  } else notes.push('sheet wrote a 120x120 PNG');

  // `check` on a generated two-part rig: every rigc command a build runs, through the entry above.
  writeFileSync(join(home, 'make_checkrig.ts'), CHECK_RIG_GENERATOR);
  const rigGen = run('bun', [join(home, 'make_checkrig.ts')], home);
  output += rigGen.out;
  const checkOut = join(home, 'check-out');
  const check = rigGen.status === 0 ? run(bin, ['check', '--rig', join(home, 'checkrig'), '--out', checkOut, '--keep-stills'], home) : null;
  if (check !== null) output += check.out;
  const checkJson = existsSync(join(checkOut, 'check.json')) ? (JSON.parse(readFileSync(join(checkOut, 'check.json'), 'utf8')) as { PASS?: unknown; rigc_entry?: { entry?: unknown } }) : null;
  if (check === null || check.status !== 0 || !check.out.includes('check: PASS') || checkJson?.PASS !== true || checkJson.rigc_entry?.entry !== 'cli_core.ts') {
    fault(
      'check',
      `SMOKE_CHECK_FROM_THE_INSTALL: ${check === null ? `\`bun make_checkrig.ts\` exited ${rigGen.status}. ${rigGen.out.trim().slice(0, 2000)}` : `\`rig-parts check\` exited ${check.status}; check.json ${checkJson === null ? 'not written' : `PASS ${String(checkJson.PASS)}, rigc_entry ${JSON.stringify(checkJson.rigc_entry)}`}; exit 0, "check: PASS" and rigc_entry cli_core.ts were required. ${check.out.trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`}`,
    );
  } else notes.push(`check passed on the generated rig, gated by ${checkJson.rigc_entry?.entry as string}`);

  // Registry cuts without the current owner reader cannot run these probes.
  // Every tree run executes them: a missing helper there is a package defect.
  const installedCheckSource = existsSync(join(pkgRoot, 'src', 'check.ts')) ? readFileSync(join(pkgRoot, 'src', 'check.ts'), 'utf8') : '';
  if (spec.source.kind === 'tree' || installedCheckSource.includes('motionRootDrawOrderReader')) {
    writeFileSync(join(home, 'render_read_probe.ts'), RENDER_READ_PROBE);
    const rootOrder = check?.status === 0 ? run('bun', [join(home, 'render_read_probe.ts'), checkOut], home) : null;
    if (rootOrder !== null) output += rootOrder.out;
    if (rootOrder === null || rootOrder.status !== 0 || !rootOrder.out.includes('ROOT_DRAW_ORDER_RESOLVED a/b; wrong-time and missing-slot FRAMES_SIDECAR')) {
      fault('render-read', `SMOKE_RUNTIME_FREE_ROOT_DRAW_ORDER: ${rootOrder === null ? 'the installed check did not pass' : `exit ${rootOrder.status}: ${JSON.stringify(rootOrder.out.slice(0, 3000))}`}`);
    } else notes.push('runtime-free root order resolved actual geometry a/b; wrong-time and missing-slot refused FRAMES_SIDECAR');

    writeFileSync(join(home, 'make_seam_scope.ts'), SEAM_SCOPE_GENERATOR);
    const scopeGen = run('bun', [join(home, 'make_seam_scope.ts')], home);
    output += scopeGen.out;
    const scopeOut = join(home, 'seam-scope-out');
    const scopeCheck = scopeGen.status === 0 ? run(bin, ['check', '--rig', join(home, 'seam-scope'), '--out', scopeOut, '--all-sets', '--seam-pairs'], home) : null;
    if (scopeCheck !== null) output += scopeCheck.out;
    type Scope = { unavailable?: unknown; pairs?: Array<{ parts: string[]; whole_px_over_40: number; affected_px_over_40: number; inherited_px_over_40: number; reasons: Record<string, number> }> };
    type State = { PASS?: boolean; seam_scope?: Scope };
    const scopeJson = existsSync(join(scopeOut, 'check.json')) ? JSON.parse(readFileSync(join(scopeOut, 'check.json'), 'utf8')) as State & { sets?: Record<string, State> } : null;
    const pair = (row: State | undefined) => row?.seam_scope?.pairs?.find(p => p.parts.length === 2 && p.parts.includes('back') && p.parts.includes('front'));
    const inherited = pair(scopeJson?.sets?.extent), affected = pair(scopeJson?.sets?.cover);
    if (scopeCheck?.status !== 1 || scopeJson?.PASS !== false || scopeJson.seam_scope?.unavailable !== undefined ||
      scopeJson.sets?.extent?.PASS !== true || scopeJson.sets.extent.seam_scope?.unavailable !== undefined ||
      inherited?.whole_px_over_40 !== 64 || inherited.affected_px_over_40 !== 0 || inherited.inherited_px_over_40 !== 64 ||
      scopeJson.sets?.cover?.PASS !== false || scopeJson.sets.cover.seam_scope?.unavailable !== undefined ||
      affected === undefined || affected.affected_px_over_40 < 64 || (affected.reasons.posed_changed ?? 0) < 64 ||
      !scopeCheck.out.includes('CHECK_SEAM_WITHIN_BAR')) {
      fault('render-read', `SMOKE_RUNTIME_FREE_AFFECTED_SETS: generator ${scopeGen.status}; check ${scopeCheck?.status ?? 'not run'}; ${JSON.stringify({ inherited, affected, figures: scopeJson, diagnostic: scopeCheck?.out.slice(-3000) }).slice(0, 6000)}`);
    } else notes.push('runtime-free all-sets: base FAIL64 retained; disjoint set PASS inherited64/affected0; third occlusion FAIL affected64');
  } else {
    notes.push(`runtime-free root draw-order and seam_scope skipped on ${spec.source.spec} (installed check.ts does not export motionRootDrawOrderReader)`);
  }

  // `compose` from the install: a generated character checked green by the installed `check`, composed twice.
  writeFileSync(join(home, 'make_scene.ts'), SCENE_GENERATOR);
  const sceneGen = run('bun', [join(home, 'make_scene.ts')], home);
  output += sceneGen.out;
  const character = join(home, 'scene-character');
  const ownCheck = sceneGen.status === 0 ? run(bin, ['check', '--rig', join(character, 'rig'), '--parts', character, '--out', join(character, 'check')], home) : null;
  if (ownCheck !== null) output += ownCheck.out;
  const sceneOut = join(home, 'scene-out');
  const compose = ownCheck !== null && ownCheck.status === 0 ? run(bin, ['compose', '--scene', join(home, 'scene.json'), '--out', sceneOut], home) : null;
  if (compose !== null) output += compose.out;
  const sceneCheck = existsSync(join(sceneOut, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(sceneOut, 'check', 'check.json'), 'utf8')) as { PASS?: unknown; rigc_entry?: { entry?: unknown } }) : null;
  const compiled = existsSync(join(sceneOut, 'check', 'build', 'skeleton.json')) ? ((JSON.parse(readFileSync(join(sceneOut, 'check', 'build', 'skeleton.json'), 'utf8')) as { slots?: Array<{ name: string }> }).slots ?? []).map((s) => s.name) : [];
  if (compose === null || compose.status !== 0 || !existsSync(join(sceneOut, 'scene.json')) || sceneCheck?.PASS !== true || sceneCheck.rigc_entry?.entry !== 'cli_core.ts' || compiled.join(',') !== EXPECT_SCENE_SLOTS.join(',')) {
    fault(
      'compose',
      `SMOKE_COMPOSE_FROM_THE_INSTALL: ${
        compose === null
          ? sceneGen.status !== 0
            ? `\`bun make_scene.ts\` exited ${sceneGen.status}. ${sceneGen.out.trim().slice(0, 2000)}`
            : `the character's own \`rig-parts check\` exited ${ownCheck?.status}. ${(ownCheck?.out ?? '').trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`
          : `\`rig-parts compose\` exited ${compose.status}; scene.json ${existsSync(join(sceneOut, 'scene.json')) ? 'written' : 'not written'}; check.json ${sceneCheck === null ? 'not written' : `PASS ${String(sceneCheck.PASS)}, rigc_entry ${JSON.stringify(sceneCheck.rigc_entry)}`}; compiled slots ${compiled.join(', ') || '(none)'}; exit 0, scene.json, PASS, rigc_entry cli_core.ts and slots ${EXPECT_SCENE_SLOTS.join(', ')} were required. ${compose.out.trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`
      }`,
    );
  } else notes.push(`compose bound two copies of a checked character with a plate, drawing ${compiled.join(', ')}, gated by ${sceneCheck.rigc_entry?.entry as string}`);
  if (compose !== null && compose.status === 0) {
    // #1346: stable bytes at identical paths; retain explicit Core clock-field differences.
    const emitted = (root: string, prefix = ''): string[] => readdirSync(join(root, prefix), { withFileTypes: true })
      .flatMap(e => e.isDirectory() ? emitted(root, join(prefix, e.name)) : [join(prefix, e.name)]).sort();
    const files = emitted(sceneOut).filter(file => file !== COMPOSE_RUN_FILE), bytes = new Map(files.map(file => [file, readFileSync(join(sceneOut, file))]));
    const recordPath = join(sceneOut, COMPOSE_RUN_FILE);
    const recordBefore: ComposeRun | null = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) as ComposeRun : null;
    const refusal = (result: { out: string }) => result.out.split('\n').filter(line => /FAIL|refused|stopped/.test(line)).join(' | ') || 'no refusal line';
    const scenePath = join(home, 'scene.json');
    const declaration = JSON.parse(readFileSync(scenePath, 'utf8')) as Record<string, unknown>;
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: {} }, null, 1) + '\n');
    const parity = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += parity.out;
    const compared = compareSceneBytes(bytes, new Map((existsSync(sceneOut) ? emitted(sceneOut).filter(file => file !== COMPOSE_RUN_FILE) : []).map(file => [file, readFileSync(join(sceneOut, file))])));
    const recordAfter: ComposeRun | null = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) as ComposeRun : null;
    const expectedSceneHash = createHash('sha256').update(readFileSync(scenePath)).digest('hex');
    const recordBinds = recordBefore?.spec === COMPOSE_RUN_SPEC && recordAfter?.spec === COMPOSE_RUN_SPEC &&
      recordAfter.scene.sha256 === expectedSceneHash && recordBefore.scene.sha256 !== recordAfter.scene.sha256 &&
      JSON.stringify({ ...recordBefore, scene: recordAfter.scene }) === JSON.stringify(recordAfter);
    const equal = parity.status === 0 && files.length > 0 && compared.stableEqual && recordBinds;
    if (!equal) fault('compose', `SCENE_CLIP_LEGACY_BYTES: empty declaration exit ${parity.status}; stable parity ${equal}; raw parity ${compared.rawEqual}; differences ${JSON.stringify(compared.differences)}; ${refusal(parity)}`);
    else notes.push(`scene clips: absent versus empty declaration kept ${files.length} stable same-path files; raw equal ${compared.rawEqual}; Core clock differences ${JSON.stringify(compared.differences)}; compose record binds changed scene bytes ${recordBinds}`);
    const clip = { duration: 2, loop: true, tracks: [{ bone: 'plate', property: 'translatex', keys: [{ t: 0, v: [-2] }, { t: 1, v: [2] }, { t: 2, v: [-2] }] }] };
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: { pan: clip } }, null, 1) + '\n');
    const clipped = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += clipped.out;
    const result = existsSync(join(sceneOut, 'rig', 'motion.json')) ? JSON.parse(readFileSync(join(sceneOut, 'rig', 'motion.json'), 'utf8')) as { animations?: { idle?: { duration?: number }; pan?: { duration?: number } } } : null;
    if (clipped.status !== 0 || result?.animations?.pan?.duration !== 2 || result.animations.idle?.duration !== 1) fault('compose', `SCENE_CLIP_INSTALLED: exit ${clipped.status}; idle/pan ${result?.animations?.idle?.duration}/${result?.animations?.pan?.duration}; ${refusal(clipped)}`);
    clip.tracks[0].keys[2].v = [0];
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: { pan: clip } }, null, 1) + '\n');
    const red = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += red.out;
    if (red.status !== 1 || !red.out.includes('SCENE_ANIMATION_LOOP_CLOSES') || existsSync(join(sceneOut, 'rig')) || existsSync(join(sceneOut, 'scene.json')) || existsSync(recordPath)) fault('compose', `SCENE_CLIP_INSTALLED_NONCLOSING: exit ${red.status}; refusal ${red.out.includes('SCENE_ANIMATION_LOOP_CLOSES')}; rig emitted ${existsSync(join(sceneOut, 'rig'))}; ${refusal(red)}`);
    else notes.push('installed scene clip retained its own duration and refused nonclosing posed endpoints before emission');
  }


  // The contour mesh, from the install, through rigc's deep path.
  writeFileSync(join(home, 'contour_probe.ts'), CONTOUR_PROBE);
  const probe = run('bun', [join(home, 'contour_probe.ts')], home);
  output += probe.out;
  const probed = [...probe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
  const strayProbe = probed.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
  if (probe.status !== 0 || !probe.out.split('\n').includes(EXPECT_CONTOUR) || probed.length !== 2 || strayProbe.length > 0) {
    fault(
      'contour',
      `SMOKE_CONTOUR_FROM_THE_INSTALL: \`bun contour_probe.ts\` exited ${probe.status}, printed ${JSON.stringify(probe.out.split('\n').find((l) => l.startsWith('CONTOUR') || l.startsWith('REFUSED')) ?? null)} and resolved ${probed.join(', ') || '(nothing)'}; "${EXPECT_CONTOUR}" with both imports under ${join(home, 'node_modules')} was required. ${probe.out.trim().slice(0, 1500)}`,
    );
  } else notes.push(`the contour mesh ran from the install through rig-c/mesh: ${EXPECT_CONTOUR}`);

  // Consumer import of CONFIG_SECTIONS from the installed package (issue #948).
  const installedConfigSource = existsSync(join(pkgRoot, 'src', 'config.ts')) ? readFileSync(join(pkgRoot, 'src', 'config.ts'), 'utf8') : '';
  const declared = declaredSections(installedConfigSource);
  const EXPECT_SECTIONS = `CONFIG_SECTIONS ${JSON.stringify(declared)}`;
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || declared.length > 0)) {
    writeFileSync(join(home, 'sections_probe.ts'), SECTIONS_PROBE);
    const sectionsProbe = run('bun', [join(home, 'sections_probe.ts')], home);
    output += sectionsProbe.out;
    const resolvedSections = [...sectionsProbe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
    const straySections = resolvedSections.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
    if (declared.length === 0 || sectionsProbe.status !== 0 || !sectionsProbe.out.split('\n').includes(EXPECT_SECTIONS) || resolvedSections.length !== 1 || straySections.length > 0) {
      fault(
        'sections',
        `SMOKE_CONFIG_SECTIONS_FROM_THE_INSTALL: \`bun sections_probe.ts\` exited ${sectionsProbe.status}, printed ${JSON.stringify(sectionsProbe.out.split('\n').find((l) => l.startsWith('CONFIG_SECTIONS')) ?? null)} and resolved ${resolvedSections.join(', ') || '(nothing)'}; "${EXPECT_SECTIONS}" resolved under ${join(home, 'node_modules')} was required. ${sectionsProbe.out.trim().slice(0, 1500)}`,
      );
    } else {
      notes.push(`CONFIG_SECTIONS (${declared.length}) imported from ${PACKAGE}/src/config.ts inside the install`);
      const sectionsTypecheck = checkInstalledSectionsTypecheck(home, spec.installer);
      output += sectionsTypecheck.output;
      if (sectionsTypecheck.fault !== null) fault('sections', sectionsTypecheck.fault);
      else notes.push(sectionsTypecheck.note);
    }
  }

  runAutoAndRemesh();

  // `@rig-c/play` loading the installed `rig-parts build --all-sets` output (`skeleton.model.json` + `sets.json`),
  // on the unplanted cases (`clean` and `unusual-path`). A `play` release can turn `parts` CI red on its own, so the
  // fault line names the `@rig-c/play` version and makes clear the refusal came from `@rig-c/play`.
  if (spec.plant === 'none') {
    writeFileSync(join(home, 'make_play.ts'), PLAY_GENERATOR);
    const playGen = run('bun', [join(home, 'make_play.ts')], home);
    output += playGen.out;
    const playChar = join(home, 'play-character');
    const playOut = join(home, 'play-out');
    const playBuild =
      playGen.status === 0
        ? run(
            bin,
            [
              'build',
              '--config',
              join(playChar, 'config.json'),
              '--source',
              join(playChar, 'painting.png'),
              '--full',
              join(playChar, 'full'),
              '--head',
              join(playChar, 'head'),
              '--out',
              playOut,
              '--all-sets',
            ],
            home,
          )
        : null;
    if (playBuild !== null) output += playBuild.out;
    const modelFile = join(playOut, 'check', 'build', 'skeleton.model.json');
    const setsFile = join(playOut, 'rig', 'sets.json');
    if (playBuild === null || playBuild.status !== 0 || !existsSync(modelFile) || !existsSync(setsFile)) {
      fault(
        'play',
        `SMOKE_PLAY_LOADS_THE_BUILD: ${
          playBuild === null
            ? `\`bun make_play.ts\` exited ${playGen.status}. ${playGen.out.trim().slice(0, 1500)}`
            : `the installed \`rig-parts build --all-sets\` exited ${playBuild.status} (skeleton.model.json ${existsSync(modelFile) ? 'present' : 'absent'}, sets.json ${existsSync(setsFile) ? 'present' : 'absent'}) before @rig-c/play@${spec.playVersion} could load it. ${playBuild.out.trim().slice(-2000)}`
        }`,
      );
    } else {
      copyFileSync(setsFile, join(playOut, 'check', 'build', 'sets.json'));
      const playConsumer = join(home, 'play-consumer');
      mkdirSync(playConsumer, { recursive: true });
      writeFileSync(join(playConsumer, 'package.json'), `${JSON.stringify({ name: 'rig-parts-play-smoke', private: true, version: '0.0.0', type: 'module' }, null, 2)}\n`);
      const playSpec = `@rig-c/play@${spec.playVersion}`;
      const playInstall =
        spec.installer === 'npm'
          ? run('npm', ['install', playSpec, '--no-audit', '--no-fund', '--prefer-online'], playConsumer)
          : run('bun', ['add', playSpec, '--backend=copyfile'], playConsumer);
      output += playInstall.out;
      const playPkgPath = join(playConsumer, 'node_modules', '@rig-c', 'play', 'package.json');
      if (playInstall.status !== 0 || !existsSync(playPkgPath)) {
        fault(
          'play',
          `SMOKE_PLAY_LOADS_THE_BUILD: ${spec.installer} install of ${playSpec} exited ${playInstall.status} and left no node_modules/@rig-c/play/package.json under ${playConsumer}. ${playInstall.out.trim().slice(0, 2000)}`,
        );
      } else {
        const installedPlayVersion = (JSON.parse(readFileSync(playPkgPath, 'utf8')) as { version?: string }).version ?? spec.playVersion;
        writeFileSync(join(playConsumer, 'play_probe.ts'), PLAY_PROBE);
        const playProbe = run('bun', [join(playConsumer, 'play_probe.ts'), join(playOut, 'check', 'build')], playConsumer);
        output += playProbe.out;
        const resolvedPlay = [...playProbe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
        const outsidePlay = resolvedPlay.filter((p) => !isSmokePathInside(join(playConsumer, 'node_modules'), p));
        if (playProbe.status !== 0 || !playProbe.out.includes('PLAY_LOADED spec=rigc-compiled/3 sets=authored,absent focus=[10,30]') || resolvedPlay.length !== 1 || outsidePlay.length > 0) {
          fault(
            'play',
            `SMOKE_PLAY_LOADS_THE_BUILD: @rig-c/play@${installedPlayVersion} (requested ${playSpec}) refused the installed rig-parts build output (skeleton.model.json + sets.json) — this refusal came from @rig-c/play's loader, not rig-parts: ${playProbe.out.trim().slice(0, 2000)}`,
          );
        } else {
          notes.push(`@rig-c/play@${installedPlayVersion} loaded the installed build's skeleton.model.json and sets.json (sets: authored focus [10, 30], absent without focus)`);
        }
      }
    }
  }

  // The shim's own promise: with bun off PATH it says so in one sentence.
  const nodePath = onPath('node');
  const entry = installedPkg.bin?.[COMMAND];
  if (nodePath === null || entry === undefined) {
    fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: the installed command and Node are required for the controlled search');
  } else {
    try {
      const withoutBun = runWithoutBun(nodePath, resolve(pkgRoot, entry), work);
      if (withoutBun.status !== 1 || !/runs on Bun/.test(withoutBun.out) || !/not found on PATH/.test(withoutBun.out)) {
        fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: Node-only search proved bun ENOENT; shim exit ' + withoutBun.status + ' saying ' + JSON.stringify(withoutBun.out.trim().slice(0, 300)));
      } else notes.push('Node-only search proved bun ENOENT; shim exit 1 names Bun and stops');
    } catch (error) {
      fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  if (!keep) rmSync(home, { recursive: true, force: true });
  return { faults, steps, notes, output };
}

// ---------------------------------------------------------------------------
// the battery
// ---------------------------------------------------------------------------

const HELP = `rig-parts install smoke — does the published package run in an empty directory?

usage:
  bun run smoke                          every case below, on a tarball packed from this tree
  bun run smoke -- --case clean          one case by name
  bun run smoke -- --source registry --version 0.1.0 [--wait 15]
  bun run smoke -- --source registry --version 0.1.0 --case clean --alias <name> [--alias <name>…]
  bun run smoke -- --installer bun       install with \`bun add\` instead of \`npm install\`
  bun run smoke -- --play-version <ver>  @rig-c/play version or dist-tag for the play gate (default: latest)
  bun run smoke -- --keep                leave the install directories where they are

--alias <name> is for \`--source registry\` too, once per alias: after the cases,
the same version under each other name the package is published as is asked for
within its own --wait (default 15 min per alias, for both packument and tarball),
and its unpacked files are held to the package's, both fetched from the registry,
byte for byte but for the name line of package.json (scripts/alias_tarball.ts compare).

exit codes:
  0  every case passed
  1  a case went red — against \`--source registry\`, the published artifact does not run —
     or an --alias tarball carries other files or other bytes than the package's
  2  no case ran, so this run measured nothing
  3  the registry did not serve the main package within --wait, so the confirmation was NOT taken
  4  the main package installed and passed, and an --alias was still not served within its own
     --wait (WAIT, naming the alias and how long it waited)

cases:
  clean            a correct package installs; --version, layers (wrapper and PSD), sheet, check, compose, both mesh modes, the remesh API, and the @rig-c/play gate run from it
  unusual-path     the same, installed at an absolute path with spaces and non-ASCII in it
  remesh-api       opt-in: apply a cloth mesh edit to the installed auto rig and verify the revision on disk
  drop-src-module  src/layers.ts out of the packed tree — the smoke has to go RED naming it
  drop-remesh-api  src/remesh-api.ts out of the packed tree — the Bun import has to go RED naming it
  drop-build-process  tools/build-process.ts out of the packed tree — the same Bun import has to go RED naming it
  drop-rigc        @rig-c/core out of \`dependencies\` — the smoke has to go RED naming it
  drop-psd         ag-psd out of \`dependencies\` — the smoke has to go RED naming it
  add-spine-core   @esotericsoftware/spine-core INTO \`dependencies\` — RED at the rigc entry
`;

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return EXIT_GREEN;
  }
  const flag = (name: string): string | null => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 || at === argv.length - 1 ? null : argv[at + 1];
  };
  const keep = argv.includes('--keep');
  const only = flag('case');
  const installer = flag('installer') === 'bun' ? 'bun' : 'npm';
  const sourceKind = flag('source') === 'registry' ? 'registry' : 'tree';
  const pkgVersion = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version?: string }).version ?? '';
  const wanted = flag('version') ?? pkgVersion;
  const source: CaseSpec['source'] = sourceKind === 'registry' ? { kind: 'registry', spec: `${PACKAGE}@${wanted}` } : { kind: 'tree' };

  const playVersionIndices = argv.flatMap((w, i) => (w === '--play-version' ? [i] : []));
  if (playVersionIndices.length > 1) {
    console.log('  FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version is given twice');
    return EXIT_RED;
  }
  const playVersionFlag = playVersionIndices.length === 1 ? argv[playVersionIndices[0] + 1] : undefined;
  if (playVersionIndices.length === 1 && (playVersionFlag === undefined || playVersionFlag.trim() === '' || playVersionFlag.startsWith('--'))) {
    console.log('  FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version needs a version or dist-tag');
    return EXIT_RED;
  }
  const playVersion = (playVersionFlag ?? process.env.RIG_PARTS_SMOKE_PLAY_VERSION ?? 'latest').trim() || 'latest';

  const waitFlag = flag('wait');
  const waitMinutes = waitFlag === null ? DEFAULT_WAIT_MINUTES : Number(waitFlag);
  if (waitFlag !== null && sourceKind !== 'registry') {
    console.log('  FAIL  SMOKE_WAIT_IS_FOR_THE_REGISTRY: --wait is for `--source registry`; a tarball packed from this tree is on disk the moment `npm pack` returns');
    return EXIT_RED;
  }
  if (!Number.isFinite(waitMinutes) || waitMinutes < 0) {
    console.log(`  FAIL  SMOKE_WAIT_IS_FOR_THE_REGISTRY: --wait ${JSON.stringify(waitFlag)} is not a number of minutes`);
    return EXIT_RED;
  }
  // The same rule for the aliases: a tarball this tree packs carries one name, so a
  // run that was given another one and read none would print a confirmation nobody took.
  // `--alias` repeats, once per alias, and each one is confirmed in the order given.
  const aliases: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== '--alias') continue;
    const name = argv[i + 1];
    if (name === undefined || name.startsWith('--')) {
      console.log('  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias needs the other name the package is published as');
      return EXIT_RED;
    }
    aliases.push(name);
  }
  if (aliases.length > 0 && sourceKind !== 'registry') {
    console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias is for \`--source registry\`. A tarball this tree packs carries one name, ${PACKAGE}, so there is no other tarball here to hold to it`);
    return EXIT_RED;
  }
  const own = aliases.find((name) => name === PACKAGE);
  if (own !== undefined) {
    console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias ${own} is the name this tree publishes, not another one`);
    return EXIT_RED;
  }
  const twice = aliases.find((name, i) => aliases.indexOf(name) !== i);
  if (twice !== undefined) {
    console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias ${twice} is given twice, so one confirmation would be printed for two`);
    return EXIT_RED;
  }
  const byHand = `bun run smoke -- --source registry --version ${wanted} --case clean${aliases.map((name) => ` --alias ${name}`).join('')}`;

  console.log(`rig-parts install smoke — ${source.kind === 'tree' ? `a tarball packed from ${ROOT}` : `${source.spec} from the registry`}, installed with ${installer}`);
  for (const tool of ['npm', 'bun', 'tar', 'node']) {
    if (onPath(tool) === null) {
      console.log(`  FAIL  SMOKE_PREREQ_TOOLS_ON_PATH: \`${tool}\` is not on PATH, and this smoke installs and runs a package that needs it`);
      return EXIT_RED;
    }
  }

  checkCoreInstall();
  checkSmokeProcess();
  checkSmokeWithoutBun();

  const aliasWaitMinutes = waitFlag === null ? DEFAULT_ALIAS_WAIT_MINUTES : waitMinutes;
  const registryPackRoot = source.kind === 'registry' ? mkdtempSync(join(tmpdir(), 'rig-parts-smoke-registry-')) : null;
  let served: RegistryWait | null = null;
  try {
    if (source.kind === 'registry' && registryPackRoot !== null) {
      served = waitForRegistry(source.spec, waitMinutes, ROOT, join(registryPackRoot, 'package'));
      if (!served.served) {
        const mainStage =
          served.packument === null
            ? 'its packument never answered'
            : `its packument answered on attempt ${served.packument.attempt} (${elapsedText(served.packument.ms)}) and its tarball did not`;
        console.log(
          `  FAIL  SMOKE_REGISTRY_SERVED_THE_VERSION: the registry did not serve ${source.spec} within its ${waitMinutes} min wait (${served.attempts} attempt(s), ${elapsedText(served.ms)}; ${mainStage}) — the confirmation was NOT taken, and nothing here says the package is broken. ` +
            `Re-run it (Actions -> release -> Run workflow, version ${wanted}) or by hand: ${byHand}` +
            (served.last === '' ? '' : `. The last thing npm said was: ${served.last}`),
        );
        return EXIT_NOT_SERVED;
      }
      const afterPackument =
        served.packument !== null && served.packument.attempt < served.attempts
          ? ` (packument on attempt ${served.packument.attempt} at ${elapsedText(served.packument.ms)}, tarball on attempt ${served.attempts})`
          : '';
      console.log(`  the registry served ${source.spec} on attempt ${served.attempts}, ${elapsedText(served.ms)} into its ${waitMinutes} min wait${afterPackument}`);
    }

    const battery: CaseSpec[] = [
      { name: 'clean', source, installer, plant: 'none', dirName: 'empty', playVersion },
      // A CORRECT package at a path nothing in the tree has seen, so a pass is not
      // a pass about this machine's tidy temp directory.
      { name: 'unusual-path', source, installer, plant: 'none', dirName: 'install smoke ünïcode ñ', playVersion },
      { name: 'remesh-api', source, installer, plant: 'none', dirName: 'remesh-api', playVersion },
      { name: 'drop-src-module', source, installer, plant: 'drop-src-module', dirName: 'planted-src', playVersion },
      { name: 'drop-remesh-api', source, installer, plant: 'drop-remesh-api', dirName: 'planted-remesh-api', playVersion },
      { name: 'drop-build-process', source, installer, plant: 'drop-build-process', dirName: 'planted-build-process', playVersion },
      { name: 'drop-rigc', source, installer, plant: 'drop-rigc', dirName: 'planted-rigc', playVersion },
      { name: 'drop-psd', source, installer, plant: 'drop-psd', dirName: 'planted-psd', playVersion },
      { name: 'add-spine-core', source, installer, plant: 'add-spine-core', dirName: 'planted-spine-core', playVersion },
    ];
    const chosen = battery.filter((c) => only === null ? c.name !== 'remesh-api' : c.name === only);
    if (chosen.length === 0) {
      console.log(`  FAIL  SMOKE_CASE_NAMED: no case is named "${only}" — ${battery.map((c) => c.name).join(', ')}`);
      return EXIT_RED;
    }

    let bad = 0;
    let ran = 0;
    for (const spec of chosen) {
      const work = mkdtempSync(join(tmpdir(), 'rig-parts-smoke-'));
      try {
        const result = runCase(spec, work, keep, served?.tgz);
        ran += 1;
        if (spec.plant === 'none') {
          if (result.faults.length === 0) console.log(`  PASS  SMOKE_CASE[${spec.name}]  ${result.notes.join('; ')}`);
          else {
            bad += 1;
            console.log(`  FAIL  SMOKE_CASE[${spec.name}]`);
            for (const f of result.faults) console.log(`          ${f}`);
          }
          continue;
        }
        // 🌱 Inverted: the plant is green when the smoke went red where it said it would, naming what went missing.
        const planted = PLANTED[spec.plant];
        const missed: string[] = [];
        if (result.faults.length === 0) missed.push('the smoke passed on a package the plant broke');
        for (const step of planted.steps) if (!result.steps.includes(step)) missed.push(`no fault came from the ${step} step, where this plant has to bite`);
        const said = `${result.faults.join('\n')}\n${result.output}`;
        for (const name of planted.names) if (!said.includes(name)) missed.push(`nothing in the run named ${name}, so the failure does not say what is missing`);
        if (planted.missingImport !== undefined) {
          const missing = [...result.output.matchAll(/(?:Cannot find module|Could not resolve)\s+['"]([^'"]+)['"]/gi)];
          if (!missing.some(match => match[1] === planted.missingImport)) {
            missed.push(`the Bun import did not report missing module ${planted.missingImport}`);
          }
        }
        if (result.steps.includes('pack')) missed.push('the plant itself did not apply');
        if (missed.length === 0) {
          console.log(`  PASS  SMOKE_PLANT[${spec.name}]  ${planted.what}`);
          for (const note of result.notes) console.log(`          ${note}`);
          for (const f of result.faults.slice(0, 2)) console.log(`          red: ${f.split('\n')[0].slice(0, 300)}`);
        } else {
          bad += 1;
          console.log(`  FAIL  SMOKE_PLANT[${spec.name}]`);
          for (const m of missed) console.log(`          ${m}`);
        }
      } finally {
        if (!keep) rmSync(work, { recursive: true, force: true });
        else console.log(`          kept: ${work}`);
      }
    }
    if (ran === 0) {
      console.log('  FAIL  SMOKE_CASE_NAMED: no case ran, so this run measured nothing');
      return EXIT_NOTHING_RAN;
    }
    const servedTgz = served !== null ? served.tgz : '';
    const readings =
      served !== null && source.kind === 'registry'
        ? aliases.map((name) => ({ name, reading: confirmAlias(source.spec, servedTgz, `${name}@${wanted}`, aliasWaitMinutes, wanted, byHand) }))
        : [];
    const aliasRed = readings.some((r) => r.reading === 'differs');
    const aliasLate = readings.some((r) => r.reading === 'late');
    const said = { same: 'carries the same files', differs: 'differs', late: 'is still waiting on the registry (WAIT)' } as const;
    const aliasNote = readings.map((r) => `; the alias ${r.name} ${said[r.reading]}`).join('');
    if (bad === 0 && !aliasRed && !aliasLate) {
      console.log(`rig-parts install smoke: green — ${ran} case(s)${aliasNote}`);
      return EXIT_GREEN;
    }
    if (bad === 0 && !aliasRed && aliasLate) {
      console.log(`rig-parts install smoke: WAIT — ${ran} case(s) passed on ${source.kind === 'registry' ? source.spec : PACKAGE}${aliasNote}`);
      return EXIT_ALIAS_WAIT;
    }
    console.log(`rig-parts install smoke: ${bad} of ${ran} case(s) failed${aliasNote}`);
    if (bad === 0) return EXIT_RED;
    if (served !== null) {
      console.log(`the published artifact does not run: the registry served ${source.kind === 'registry' ? source.spec : ''} and ${bad} of ${ran} case(s) above went red on it. This is a fault in what was published, not a wait that was too short`);
    }
    return EXIT_RED;
  } finally {
    if (registryPackRoot !== null) rmSync(registryPackRoot, { recursive: true, force: true });
  }
}

/**
 * The alias's confirmation: ask for `aliasSpec` within its own `aliasWaitMinutes`
 * (polling both packument and tarball), and hold its unpacked files to
 * `packageTgz` (`packageSpec`) with `compareTarballs`. Prints its own PASS,
 * WAIT, or FAIL line. `late` is a named `WAIT` — the main package passed and the
 * registry has not yet served the alias within its wait — and exits 4, distinct
 * from exit 3 for an unserved main package; `differs` is a fact about what was
 * published (exit 1).
 */
export function confirmAlias(packageSpec: string, packageTgz: string, aliasSpec: string, aliasWaitMinutes: number, wanted: string, byHand: string, hooks?: RegistryWaitHooks): 'same' | 'differs' | 'late' {
  const logger = hooks?.log ?? ((line: string): void => console.log(line));
  const fetchDir = mkdtempSync(join(tmpdir(), 'rig-parts-smoke-alias-'));
  try {
    const got = waitForRegistry(aliasSpec, aliasWaitMinutes, fetchDir, join(fetchDir, 'alias'), hooks);
    if (!got.served) {
      const stage =
        got.packument === null
          ? 'its packument never answered'
          : `its packument answered on attempt ${got.packument.attempt} (${elapsedText(got.packument.ms)}) and its tarball did not`;
      logger(
        `  WAIT  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry did not serve ${aliasSpec} within its ${aliasWaitMinutes} min wait ` +
          `(${got.attempts} attempt(s), ${elapsedText(got.ms)}; ${stage}) — ` +
          `${packageSpec} installed and passed, and the alias is still waiting on the registry, not a broken cut. ` +
          `Re-run it (Actions -> release -> Run workflow, version ${wanted}) or by hand: ${byHand}` +
          (got.last === '' ? '' : `. The last thing npm said was: ${got.last}`),
      );
      return 'late';
    }
    const afterAliasPackument =
      got.packument !== null && got.packument.attempt < got.attempts
        ? ` (packument on attempt ${got.packument.attempt} at ${elapsedText(got.packument.ms)}, tarball on attempt ${got.attempts})`
        : '';
    logger(`  the registry served ${aliasSpec} on attempt ${got.attempts}, ${elapsedText(got.ms)} into its ${aliasWaitMinutes} min wait${afterAliasPackument}`);
    try {
      const reading = compareTarballs(packageTgz, got.tgz);
      if (reading.faults.length === 0) {
        logger(`  PASS  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and its ${reading.files} file(s) are ${packageSpec}'s, byte for byte but for the name line of package.json`);
        return 'same';
      }
      logger(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and it is not ${packageSpec} under another name:`);
      for (const fault of reading.faults) logger(`          ${fault}`);
      return 'differs';
    } catch (error) {
      if (!(error instanceof AliasTarballError)) throw error;
      logger(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and it could not be read as a package: ${error.message}`);
      return 'differs';
    }
  } finally {
    rmSync(fetchDir, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exit(main());
