/**
 * Pure fixture, diff, scan, and independent-reader helpers shared across
 * selftest suites, extracted from selftest.ts.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { type AlphaMask } from '@rig-c/core/mesh';
import { syntheticPolicy } from '../fixtures/automesh.ts';
import { withPolicyMotion } from '../fixtures/automotion.ts';
import { blocks } from '../fixtures/contour.ts';
import { DRAFT_COSTLY_GRID } from '../fixtures/meshdraft.ts';
import { rigConfig } from '../fixtures/rig.ts';
import { blankRigcRunClock, RIGC_RENDER_RUN_FILE } from '../fixtures/rigc_run_clock.ts';
import { drawOrder, type LimbPart, limbOrder } from '../src/assemble.ts';
import { barsNotMet, JUDGEMENT_LINES, REPORTED_LINES } from '../src/check.ts';
import { type Cut, type Limb, type Patch, type PlanEntry } from '../src/config.ts';
import { PartsError } from '../src/errors.ts';
import { type Layer, type LayerSet } from '../src/layers.ts';
import { PAINTING_RUN, type PartsFile } from '../src/parts.ts';
import { type BoneBasis, type Placement } from '../src/propose.ts';
import { newRaster } from '../src/raster/index.ts';
import { type CheckSide, PROVENANCE_FILE } from '../src/remesh.ts';
import { RETUNE_FILE } from '../src/retune.ts';
import { type MeshReport } from '../src/rig.ts';
import { BUILD_RUN_FILE, CHECK_RUN_FILE } from '../src/runstamp.ts';
import { IMAGE_SEP, PREFIX_SEP } from '../src/scene.ts';
import { readTag, type TagReading } from '../src/tags.ts';
import { readJsonFile } from './check-contracts.ts';

export function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** Preserve the original manifest bytes in comparisons predating the optional reading. */
export function withoutAssemblyConfig(text: string): string {
  return text.replace(/^  "assembly_config": \{\n[\s\S]*?^  \},\n/m, '');
}

/**
 * A layer of `w x h` at (`left`, `top`), each pixel given by `fill(i)` in raster
 * order (null = transparent). The plausibility controls build their layers in
 * memory so every count below is the loop bound that made it.
 */
export function paintedLayer(name: string, box: [number, number, number, number], fill: (i: number) => [number, number, number, number] | null, drawOrderValue = 0): Layer {
  const [left, top, w, h] = box;
  const pixels = newRaster(w, h);
  let opaquePx = 0;
  for (let i = 0; i < w * h; i++) {
    const v = fill(i);
    if (v === null) continue;
    pixels.data.set(v, i * 4);
    if (v[3] > 8) opaquePx++;
  }
  return { name, tag: readTag(name) as TagReading, file: null, pixels, left, top, right: left + w, bottom: top + h, depth: null, drawOrder: drawOrderValue, opaquePx };
}

/** `set` with `layer` in place of the layer of the same name, or put furthest back when there is none. */
export function withLayer(set: LayerSet, layer: Layer): LayerSet {
  const at = set.layers.findIndex((l) => l.name === layer.name);
  const layers = at >= 0 ? set.layers.map((l, i) => (i === at ? { ...layer, depth: l.depth, drawOrder: l.drawOrder } : l)) : [layer, ...set.layers.map((l) => ({ ...l, drawOrder: l.drawOrder + 1 }))];
  return { ...set, layers };
}

/**
 * The haze the issue describes, as a planted layer: near-white (245), four in
 * five pixels at alpha 40 and every fifth at alpha 200, over the first `n`
 * pixels of a `side x side` canvas in raster order.
 */
export function hazeLayer(name: string, side: number, n: number): Layer {
  return paintedLayer(name, [0, 0, side, side], (i) => (i >= n ? null : [245, 245, 245, i % 5 === 0 ? 200 : 40]));
}

/** Inventory for byte parity. Render receipts sit beside frames.json under build's check/. */
export function treeProductFiles(dir: string): string[] {
  const files = filesUnder(dir);
  const paths = new Set(files);
  return files.filter(file => {
    // Issue #1541: Parts' stage records measure the run and are checked by tools/check_run_record.ts.
    if (file === BUILD_RUN_FILE || file === CHECK_RUN_FILE) return false;
    return !(file.startsWith(`check${sep}`) && basename(file) === RIGC_RENDER_RUN_FILE &&
      paths.has(join(dirname(file), 'frames.json')));
  });
}

/**
 * Compare the output inventories and bytes, blanking the two clocks in rigc's
 * build run stamp before applying the caller's normaliser. Each difference
 * names the relative path. An empty first inventory is also a difference.
 */
export function treeDiff(a: string, b: string, normalise: (bytes: Buffer, file: string) => Buffer = (bytes) => bytes): string[] {
  const out: string[] = [];
  const fa = treeProductFiles(a);
  const fb = treeProductFiles(b);
  if (fa.length === 0) out.push(`${a} holds nothing`);
  for (const f of [...new Set([...fa, ...fb])].sort()) {
    if (!fa.includes(f) || !fb.includes(f)) {
      out.push(`${f}: only under ${fa.includes(f) ? a : b}`);
      continue;
    }
    const x = normalise(blankRigcRunClock(readFileSync(join(a, f)), f), f);
    const y = normalise(blankRigcRunClock(readFileSync(join(b, f)), f), f);
    if (x.equals(y)) continue;
    let at = 0;
    while (at < x.length && at < y.length && x[at] === y[at]) at++;
    out.push(`${f}: differs from byte ${at} (${JSON.stringify(x.subarray(at, at + 24).toString('latin1'))} vs ${JSON.stringify(y.subarray(at, at + 24).toString('latin1'))})`);
  }
  return out;
}

/** A file's text, or "" when it is absent. */
export function readOr(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/**
 * Where what the readers saw disagrees with what the reference's parts.json
 * records. `seen` is every `<run>:<layer name>` the wrapper reader returned for
 * the example's two runs. The reference assembler writes a `ghost_px` entry for
 * every layer it read, so its keys are the layer set it saw, and every part's
 * `from` must be one of them — but a part cut from the painting
 * (`painting:<name>`, an `assemble.patches` entry), which no layer holds;
 * `planMismatch` places those against the config's patches. Empty means the
 * two agree.
 */
export function layerSetMismatch(seen: ReadonlySet<string>, expected: PartsFile): string[] {
  const out: string[] = [];
  const recorded = new Set(Object.keys(expected.ghost_px));
  const onlySeen = [...seen].filter((k) => !recorded.has(k)).sort();
  const onlyRecorded = [...recorded].filter((k) => !seen.has(k)).sort();
  if (onlySeen.length > 0) out.push(`read here but absent from ghost_px: ${onlySeen.join(', ')}`);
  if (onlyRecorded.length > 0) out.push(`in ghost_px but not read here: ${onlyRecorded.join(', ')}`);
  const unsourced = expected.parts.filter((p) => !seen.has(p.from) && !p.from.startsWith(`${PAINTING_RUN}:`)).map((p) => `${p.name} <- ${p.from}`);
  if (unsourced.length > 0) out.push(`parts whose from is no layer read here: ${unsourced.join(', ')}`);
  return out;
}

/**
 * Where a config's plan, patches and cuts disagree with the expected parts
 * list: same names, same `<run>:<tag>` (a patch's is `painting:<name>`, a
 * cut's piece its from part's), in the order the stage draws them
 * (`drawOrder`: "back" patches and cuts, each plan part after the patches and
 * cuts drawn before it, "front" patches and cuts). With neither that is the plan.
 * With `limbs` (issue #372: wind's), the order is the stage's `limbOrder`: each
 * part a limb takes leaves it, and the limb's segments, each `<run>:<tag>` of
 * the part it takes, stand where its first segment's part stood.
 */
export function planMismatch(plan: ReadonlyArray<readonly [string, string, string]>, expected: PartsFile, patches: readonly Patch[] = [], cuts: readonly Cut[] = [], limbs: Readonly<Record<string, Limb>> = {}): string[] {
  const limbParts: LimbPart[] = Object.entries(limbs).flatMap(([l, limb]) =>
    limb.segments.map((sg, k) => ({ limb: l, segment: k, part: sg.part, of: sg.from, record: { name: l, segment: k, of: sg.from, bone: sg.bone } })),
  );
  const order = limbOrder(drawOrder(plan.map(([name]) => name), patches, cuts), plan as PlanEntry[], cuts, limbParts);
  const want = order.map((d) => {
    if ('limb' in d) {
      const from = plan.find(([name]) => name === limbParts[d.limb].of);
      return `${limbParts[d.limb].part}=${from === undefined ? '?' : `${from[1]}:${from[2]}`}`;
    }
    if ('plan' in d) return `${plan[d.plan][0]}=${plan[d.plan][1]}:${plan[d.plan][2]}`;
    if ('cut' in d) {
      const from = plan.find(([name]) => name === cuts[d.cut].from);
      return `${cuts[d.cut].into}=${from === undefined ? '?' : `${from[1]}:${from[2]}`}`;
    }
    return `${patches[d.patch].name}=${PAINTING_RUN}:${patches[d.patch].name}`;
  });
  const got = expected.parts.map((p) => `${p.name}=${p.from}`);
  if (want.join('|') === got.join('|')) return [];
  const at = want.findIndex((w, i) => w !== got[i]);
  const i = at === -1 ? Math.min(want.length, got.length) : at;
  const what = patches.length === 0 ? `plan has ${want.length} part(s)` : `plan and patches have ${want.length} part(s) (${patches.length} patch(es))`;
  return [`${what}, parts.json ${got.length}; first difference at [${i}]: plan ${want[i] ?? 'ends'}, parts.json ${got[i] ?? 'ends'}`];
}

export function scanText(files: ReadonlyArray<readonly [string, string]>, test: (text: string) => string | null): string[] {
  const hits: string[] = [];
  for (const [name, text] of files) {
    const hit = test(text);
    if (hit !== null) hits.push(`${name}: ${hit}`);
  }
  return hits;
}

/** A placement as one comparable string: kind, the names it reads, its constants and its fallback. */
export function placementRow(p: Placement | null): string {
  if (p === null) return 'none';
  return `${p.kind} parts=${p.parts.join('|')} joints=${p.joints.map((j) => `${j.name}:${j.state}:${j.listed}:${j.score}`).join('|')} bones=${p.bones.join('|')} frame=${p.frame.join('|')} k=${p.constants.map((c) => `${c.name}=${c.value}`).join('|')} fb=${p.fallback ?? '-'}`;
}

/** The rows of a want table that a record set does not match, each saying what it found. */
export function basisMismatch(records: readonly BoneBasis[], want: Record<string, [string, string]>): string[] {
  const wrong: string[] = [];
  for (const [bone, [o, t]] of Object.entries(want)) {
    const r = records.find((b) => b.bone === bone);
    if (r === undefined) wrong.push(`${bone}: no record`);
    else {
      if (!placementRow(r.origin).startsWith(o)) wrong.push(`${bone} origin ${placementRow(r.origin)} (want ${o}…)`);
      if (!placementRow(r.tip).startsWith(t)) wrong.push(`${bone} tip ${placementRow(r.tip)} (want ${t}…)`);
    }
  }
  return wrong;
}

export function sameVertices(got: ReadonlyArray<readonly [number, number]>, want: ReadonlyArray<readonly [number, number]>): boolean {
  return got.length === want.length && got.every((v, i) => v[0] === want[i][0] && v[1] === want[i][1]);
}

export function vertexText(vs: ReadonlyArray<readonly [number, number]>): string {
  return vs.map(([x, y]) => `(${x},${y})`).join(' ');
}

/**
 * The rig fixture (fixtures/rig.ts) with `cloth` as a contour mesh and one
 * circle region on a bone `soft` at rig (18, 14), parent `body`. By hand:
 * `cloth` is 16x8 at rig (10, 10); padded by 4 it is 24x16 with top-left at
 * rig (6, 6), its art at padded x 4..19, y 4..11. Tolerance 0 and margin 1
 * give the outline `blockOutline(4, 4, 16, 8)` padded (fixtures/contour.ts):
 * the block one pixel larger on every side less its four corner pixels, 12
 * vertices from (4, 3) — rig (10, 9) first. The region (rig (18, 14), r 2, band 2) is padded
 * (12, 8): its spacing-1 grid holds the centre itself, and (12, 11), 3 px
 * below it — g = 1 − (3 − 2)/2 = 0.5.
 */
export function contourRigConfig(edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> {
  const c = rigConfig();
  (c.bones as unknown[]).push({ name: 'soft', parent: 'body', at: [18, 14] });
  c.meshes = {
    cloth: {
      contour: { tolerance: 0, margin: 1, spacing: 4, 'x-why': { by: 'selftest' }, regions: [{ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, spacing: 1, band: 2, bone: 'soft', 'x-seen': 1 }] },
      r: 8,
      segments: ['hem'],
    },
  };
  edit(c);
  return c;
}

export function contourCloth(c: Record<string, unknown>): Record<string, unknown> {
  return (c.meshes as Record<string, Record<string, unknown>>).cloth.contour as Record<string, unknown>;
}

export const sortedUnique = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** What `cli.ts` exposes: the commands `main` dispatches and the ones `LATER` registers, and every flag it spells as a quoted literal. */
export function cliSurface(cli: string): { commands: string[]; flags: string[] } {
  const dispatched = [...cli.matchAll(/if \(command === '([a-z][a-z-]*)'\) return cmd/g)].map((m) => m[1]);
  const later = /const LATER\b[^=]*=\s*\[([\s\S]*?)\];/.exec(cli);
  const registered = later === null ? [] : [...later[1].matchAll(/\[\s*'([a-z][a-z-]*)'/g)].map((m) => m[1]);
  return { commands: sortedUnique([...dispatched, ...registered]), flags: sortedUnique([...cli.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1])) };
}

/**
 * A value with one character's composed names taken back to its build's:
 * `<id>:x` and `<id>.x` to `x`, and the rig's name (the id, alone in a
 * one-character scene) to the build's. With `dropPath`, for a compiled
 * skeleton: the `path` Spine writes because an attachment's name (`<id>:x`)
 * and its region's (`<id>.x`) differ is dropped where it names the
 * attachment's own region — the one byte class a one-character composition
 * adds, because a region name cannot hold `:` (see `src/scene.ts`).
 */
export function sceneUnrenamed(v: unknown, id: string, rigName: string, dropPath: boolean, key = ''): unknown {
  if (typeof v === 'string') {
    if (v === id) return rigName;
    if (v.startsWith(`${id}${PREFIX_SEP}`) || v.startsWith(`${id}${IMAGE_SEP}`)) return v.slice(id.length + 1);
    // An image named inside a path (the model document's loose page, `../../rig/images/<id>.<file>`).
    return v.split(`/${id}${IMAGE_SEP}`).join('/');
  }
  if (Array.isArray(v)) return v.map((x) => sceneUnrenamed(x, id, rigName, dropPath));
  if (typeof v === 'object' && v !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const kk = sceneUnrenamed(k, id, rigName, false) as string;
      out[kk] = sceneUnrenamed(x, id, rigName, dropPath, kk);
    }
    if (dropPath && typeof out.path === 'string' && out.path === key) delete out.path;
    return out;
  }
  return v;
}

/** Every bar of a composed rig's check, as its console line and check.json say: measured with its status, or SKIP with the reason. */
export function sceneBarLines(out: string, checkDir: string): string {
  const fig = readJsonFile(join(checkDir, 'check.json'));
  if (fig === null) return 'no check.json';
  const reason = (name: string): string => {
    const l = fig[name] as { status?: string; reason?: string } | undefined;
    if (l?.status === 'SKIP') return `SKIP (${String(l.reason).split(',')[0].split(':')[0]})`;
    return String(l?.status ?? 'absent');
  };
  const summary = out.split('\n').find((l) => l.startsWith('[check] check: ')) ?? 'no summary line';
  return `gate ${fig.gate_spine_html_green === true ? 'green' : 'RED'}; loop max |d| ${fig.loop_max_diff ?? 'SKIP'}; seam ${fig.seam_mean === null ? 'SKIP (no parts.json)' : fig.seam_mean}; ${[...JUDGEMENT_LINES, ...REPORTED_LINES].map((n) => `${n} ${reason(n)}`).join(', ')}; "${summary.replace('[check] ', '')}"`;
}

/** The slot names a compiled skeleton.json draws, in its order. */
export function compiledSlots(buildDir: string): string[] {
  const sk = readJsonFile(join(buildDir, 'skeleton.json'));
  return ((sk?.slots as Array<{ name: string }> | undefined) ?? []).map((s) => s.name);
}

/** One `mesh-stats:` mesh line read back: part, mode, vertices, triangles; null when the line is not one. */
export function meshStatsLineOf(line: string): { part: string; mode: string; vertices: number; triangles: number } | null {
  const m = /^mesh-stats: (\S+) — (\S+) (\d+) vertices, (\d+) triangles/.exec(line.trim());
  return m === null ? null : { part: m[1], mode: m[2], vertices: Number(m[3]), triangles: Number(m[4]) };
}

/** Where `mesh-stats`' printed lines and a mesh report disagree, field by field, in order; the total line too. Empty means they agree. */
export function meshStatsDiffs(out: string, report: ReadonlyArray<{ part: string; vertices: number; triangles: number; mode?: string }>): string[] {
  const lines = out.trim().split('\n').filter((l) => l.startsWith('mesh-stats: '));
  const rows = lines.map(meshStatsLineOf).filter((r) => r !== null);
  const diffs: string[] = [];
  if (rows.length !== report.length) diffs.push(`${rows.length} mesh line(s), the report holds ${report.length} row(s)`);
  report.forEach((r, i) => {
    const got = rows[i];
    if (got === undefined) return;
    for (const [k, want, have] of [
      ['part', r.part, got.part],
      ['mode', r.mode ?? 'lattice', got.mode],
      ['vertices', r.vertices, got.vertices],
      ['triangles', r.triangles, got.triangles],
    ] as const) {
      if (want !== have) diffs.push(`row ${i} ${k}: printed ${have}, report ${want}`);
    }
  });
  const total = report.reduce((n, r) => n + r.triangles, 0);
  const want = `mesh-stats: total ${total} triangles over ${report.length} mesh(es)`;
  if (lines[lines.length - 1] !== want) diffs.push(`last line "${lines[lines.length - 1] ?? ''}", the report's total is "${want}"`);
  return diffs;
}

/** The remesh suite's grid request: the strip's lattice at 12 instead of the fixture's 10 (fixtures/meshdraft.ts). */
export const REMESH_GRID_REQUEST = { grid: DRAFT_COSTLY_GRID, r: 8, segments: ['tail'] };

/** Every file under `root` with its SHA-256, as one string: equal strings are equal trees. */
export function treeDigest(root: string): string {
  if (!existsSync(root)) return 'absent';
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(`${p.slice(root.length + 1)} ${createHash('sha256').update(readFileSync(p)).digest('hex')}`);
    }
  };
  walk(root);
  return out.join('\n');
}

/** Independent reader: only an exact content-addressed copy of an input root record is an allowed new archive. */
export function revisionArchiveMoves(a: Map<string, string>, b: Map<string, string>, replacing: string, moved: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const source of [PROVENANCE_FILE, RETUNE_FILE]) {
    const hash = a.get(source);
    if (hash === undefined) continue;
    const path = `provenance/${source.slice(0, -5)}-${hash}.json`;
    if (b.get(path) !== hash) moved.push(`parent ${source} not recoverable at ${path}`);
    else allowed.add(path);
  }
  if (!b.has(replacing)) moved.push(replacing);
  return allowed;
}

/** Read the written tree independently of the production hash-row and ancestry helpers. */
export function revisionRowsAgree(dir: string, file: string, parentDir: string): boolean {
  if (!existsSync(join(dir, file))) return false;
  const record = readJsonFile(join(dir, file)) as { revision: Array<{ path: string; bytes: number; sha256: string }>; input: { provenance?: Array<{ source: string; path: string; bytes: number; sha256: string }> } };
  const rows = treeDigest(dir).split('\n').map((line) => {
    const [path, sha256] = line.split(' ');
    return { path, bytes: statSync(join(dir, path)).size, sha256 };
  }).filter((row) => row.path !== file);
  const parents = [PROVENANCE_FILE, RETUNE_FILE].filter((source) => existsSync(join(parentDir, source)));
  return JSON.stringify(rows) === JSON.stringify(record.revision) && parents.every((source) => {
    const bytes = readFileSync(join(parentDir, source));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const row = record.input.provenance?.find((p) => p.source === source);
    return row !== undefined && row.sha256 === sha256 && row.bytes === bytes.length && existsSync(join(dir, row.path)) && readFileSync(join(dir, row.path)).equals(bytes);
  });
}

/**
 * Issue #541, read from the far side: what one side of a provenance's check block carries against a separate `check`
 * run on the same revision — the run's printed `check:` line, compared whole, and its `check.json` by the suite's own
 * reading of the file, key by key in the file's order (a block with a `status` key gives that status; the three bars
 * with figures and no status — `gate_spine_html_green`, `loop_max_diff`, `seam_mean` — are read as `barsNotMet` reads
 * the file, a null figure being a SKIP). One sentence per difference: the first differing character of the line, then
 * each key whose status or place differs.
 */
export function checkSideDrift(side: Pick<CheckSide, 'line' | 'status'>, stdout: string, checkJson: unknown): string[] {
  const out: string[] = [];
  const printed = stdout.split('\n').filter((l) => l.startsWith('check: '));
  if (printed.length !== 1) out.push(`the check run printed ${printed.length} "check: " line(s); one is required`);
  else if (side.line !== printed[0]) {
    let i = 0;
    while (i < side.line.length && side.line[i] === printed[0][i]) i++;
    out.push(`line: first difference at character ${i} — carried ${JSON.stringify(side.line.slice(i, i + 40))}, printed ${JSON.stringify(printed[0].slice(i, i + 40))}`);
  }
  if (typeof checkJson !== 'object' || checkJson === null || Array.isArray(checkJson)) return [...out, 'the check run wrote no check.json object'];
  const fig = checkJson as Record<string, unknown>;
  const notMet = barsNotMet(fig);
  const read = (bar: string, v: unknown): string => (v === null ? 'SKIP' : notMet.includes(bar) ? 'FAIL' : 'PASS');
  const loopUnmeasured = (v: unknown): boolean => v === null || (Array.isArray(fig.loop_physics) && fig.loop_physics.length > 0 && !notMet.includes('loop'));
  const want: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(fig)) {
    if (k === 'gate_spine_html_green') want.push(['gate', v === true ? 'PASS' : 'FAIL']);
    else if (k === 'loop_max_diff') want.push(['loop', loopUnmeasured(v) ? 'SKIP' : read('loop', v)]);
    else if (k === 'seam_mean') want.push(['seam', read('seam', v)]);
    else if (typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { status?: unknown }).status === 'string') want.push([k, String((v as { status: string }).status)]);
  }
  const got = Object.entries(side.status);
  for (const [k, s] of want) if (side.status[k] !== s) out.push(`status ${k}: carried ${side.status[k] ?? 'absent'}, check.json ${s}`);
  for (const [k] of got) if (!want.some(([w]) => w === k)) out.push(`status ${k}: carried ${side.status[k]}, check.json has no such block`);
  if (out.length === 0 && got.map(([k]) => k).join() !== want.map(([k]) => k).join()) out.push(`status order: carried ${got.map(([k]) => k).join(',')}, check.json ${want.map(([k]) => k).join(',')}`);
  return out;
}

/** The rig fixture with `cloth` in the automatic mode under the synthetic policy (fixtures/automesh.ts), edited. */
export function autoRigConfig(edit: (c: Record<string, unknown>, auto: Record<string, unknown>) => void = () => {}): Record<string, unknown> {
  const c = rigConfig();
  (c.bones as unknown[]).push({ name: 'soft', parent: 'body', at: [18, 14] });
  const auto = JSON.parse(JSON.stringify(withPolicyMotion(syntheticPolicy(4)))) as Record<string, unknown>;
  auto['x-why'] = { by: 'selftest' };
  c.meshes = { cloth: { auto, r: 8, segments: ['hem'] } };
  edit(c, auto);
  return c;
}

/** The fixture's cloth, padded as the rig stage pads it: a 16x8 opaque block at (4, 4) in 24x16 (fixtures/rig.ts). */
export function clothMask(edit?: (alpha: Uint8Array) => void): AlphaMask {
  const m = blocks(24, 16, [[4, 4, 16, 8]]);
  edit?.(m.alpha);
  return m;
}

/** One rig stage run of the motion suite: the refusal (null on green), the printed lines, what the runner saw, and the out directory. */
export interface MotionStageRun {
  e: PartsError | null;
  log: string[];
  /** Every rigc `build` call in order: its rig.json text and, when green, the model document it wrote (after any plant). */
  builds: Array<{ rig: string; model: string | null }>;
  /** Every rigc call's first argument, in order. */
  calls: string[];
  out: string;
  rows: MeshReport[];
}
