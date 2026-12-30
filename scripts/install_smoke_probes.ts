import { PACKAGE, REMESH_API_IMPORT } from './install_smoke_runtime.ts';

// The contour mesh from the install (issue #84): the package's \`src/contour.ts\` imports rigc's outline functions through
// the named entry \`@rig-c/core/mesh\`, which nothing on the CLI's contour-free paths runs, so this is where a rigc that
// moved or narrowed them shows. A 24x16 block at (4, 4) in 32x24, tolerance 0, margin 1, spacing 8: by hand, the block
// grown by its four neighbours' rows and columns, a 12-vertex outline, 6 interior points and 2·18 − 12 − 2 = 22
// triangles (the selftest's CT01).
export const CONTOUR_PROBE = `import { contourMesh } from '${PACKAGE}/src/contour.ts';

const alpha = new Uint8Array(32 * 24);
for (let y = 4; y < 20; y++) for (let x = 4; x < 28; x++) alpha[y * 32 + x] = 255;
const m = contourMesh('probe', { width: 32, height: 24, alpha }, { threshold: 8, tolerance: 0, margin: 1, spacing: 8, regions: [] });
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/src/contour.ts'));
console.log('RESOLVED ' + import.meta.resolve('@rig-c/core/mesh'));
console.log(Array.isArray(m) ? 'REFUSED ' + JSON.stringify(m) : 'CONTOUR ' + m.hull + ' ' + (m.vertices.length - m.hull) + ' ' + m.triangles.length / 3);
`;
export const EXPECT_CONTOUR = 'CONTOUR 12 6 22';

// The automatic mesh mode from the install (issue #126): the rig fixture's two parts — an opaque 16x8 cloth and a 4x2 eye region (one region alone on a page is rigc's A27) — on a 40x40 rig, its
// mesh in \`auto\`, through the installed \`rig-parts rig\` — the contour source, rig-c's \`reduceMesh\` through
// \`@rig-c/core/mesh\`, and the installed rigc's gate, whose launcher runs its core entry in an install with no Spine
// runtime (the rigc-entry step above holds that). Green means the gate passed, the motion gate (rig-c/meshcompare, no runtime) passed, and \`mesh_report.json\` says \`auto\`.
export const AUTO_GENERATOR = `import { mkdirSync, writeFileSync } from 'node:fs';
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
export const REMESH_API_PROBE = `import assert from 'node:assert/strict';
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

export const ASSEMBLY_READING_SUBPATH = './assembly-reading';
export const ASSEMBLY_READING_PATH = 'src/assembly-reading.ts';
export const PHYSICS_CLIPS_SUBPATH = './physics-clips';
export const PHYSICS_CLIPS_PATH = 'src/physics-clips.ts';
export const REPLACEMENT_SUBPATH = './replace-parts';
export const REPLACEMENT_PATH = 'src/replacementrecord.ts';
export const CLOTH_TARGETS_SUBPATH = './cloth-targets.json';
export const CLOTH_TARGETS_PATH = 'src/cloth-targets.json';

export const ASSEMBLY_READING_PROBE = `import assert from 'node:assert/strict';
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

export const PHYSICS_CLIPS_PROBE = `import assert from 'node:assert/strict';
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

export const REPLACEMENT_PROBE = `import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { replacementTreeDigest, REPLACEMENT_RECORD_SPEC, readReplacementRecord } from '${PACKAGE}/replace-parts';

mkdirSync('empty-parts-tree');
assert.equal(replacementTreeDigest('empty-parts-tree'), createHash('sha256').update('[]\\n').digest('hex'));
assert.equal(REPLACEMENT_RECORD_SPEC, 'rig-parts-replacement/1');
assert.equal(typeof readReplacementRecord, 'function');
console.log('RESOLVED ' + import.meta.resolve('${PACKAGE}/replace-parts'));
`;

export const CLOTH_TARGETS_PROBE = `import assert from 'node:assert/strict';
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
