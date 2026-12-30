import { PACKAGE } from './install_smoke_runtime.ts';

// ---------------------------------------------------------------------------
// the fixture, authored here because the package carries no art
// ---------------------------------------------------------------------------
//
// Three flat-colour layers with known painted-pixel counts, written twice: as
// the ComfyUI wrapper form (layers.json + PNGs, one flat and two under parts/)
// and as a PSD. Nothing about appearance can be claimed from them, and nothing
// is; what they carry is a draw order and three counts the run can check.

export const GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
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

/** The draw order both inputs must read back in, and the opaque count of each layer. */
export const EXPECT_ORDER = ['back hair', 'face', 'eyebrow-l'];
export const EXPECT_OPAQUE: Record<string, number> = { 'back hair': 300, face: 100, 'eyebrow-l': 5 };

/** The rows of a `layers` table: name and opaque count, in the order printed. */
export function tableRows(out: string): Array<{ name: string; opaque: number }> {
  const rows: Array<{ name: string; opaque: number }> = [];
  for (const line of out.split('\n')) {
    const m = /^ {2}(\d+) {2}(.+?) {2,}(body|head) {2}/.exec(line);
    if (m === null) continue;
    const cells = line.trim().split(/ {2,}/);
    rows.push({ name: m[2].trim(), opaque: Number(cells[6]) });
  }
  return rows;
}

// A rig directory as the rig stage writes one, for \`check\`: a 48x80 canvas, one bone, two region parts
// whose alpha ramps to 0 over the outer third of the radius (a hard edge would make the seam a measure of the
// resampler), one idle that moves the root 2 units right and back over a second. Written by the package's own
// modules, so nothing from the checkout reaches it.
export const CHECK_RIG_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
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
export const SEAM_SCOPE_GENERATOR = CHECK_RIG_GENERATOR.replace("'checkrig'", "'seam-scope'").replace('const W = 48;', 'const W = 96;').replace('const H = 80;', 'const H = 96;') + `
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
export const RENDER_READ_PROBE = `import { readFileSync,writeFileSync } from 'node:fs';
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
export const SCENE_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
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
export const EXPECT_SCENE_SLOTS = ['plate', 'a:back', 'b:back', 'a:front', 'b:front'];
