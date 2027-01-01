import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { CONTROL_SUFFIX, IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { readParts } from '../../src/parts.ts';
import { type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { IMAGE_SEP, PLATE, SCENE_REPORT_FILE, unprefixedNames } from '../../src/scene.ts';
import { sceneText, writeFlatPlate } from '../../fixtures/scene.ts';
import {
  ROOT,
  compiledSlots,
  firstLineDiff,
  lastLines,
  readJsonAt,
  readJsonFile,
  runCli,
  sceneBarLines,
  sceneUnrenamed,
} from '../../selftest.ts';

/**
 * Every `animations` table (an object) or list (of names) in a compiled skeleton, in name order. rigc writes a
 * skeleton's animations in name order, and composing renames an animation beside the idle `hop` to `<id>:hop`,
 * which sorts after `idle` where `hop` sorted before it (issue #183): the same animations, listed in another order.
 */
function animationsByName(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(animationsByName);
  if (typeof v !== 'object' || v === null) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'animations' && Array.isArray(x) && x.every((n) => typeof n === 'string')) out[k] = [...x].sort();
    else if (k === 'animations' && typeof x === 'object' && x !== null && !Array.isArray(x)) out[k] = Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([n, a]) => [n, animationsByName(a)]));
    else out[k] = animationsByName(x);
  }
  return out;
}

/**
 * Every way a one-character composition at its own stage differs from that
 * character's build once the names are taken back: rig.json and motion.json
 * as text, every image's bytes, the atlas as text, every packed page's bytes,
 * skeleton.json and skeleton.model.json as values (Spine's `path` aside, see
 * {@link sceneUnrenamed}; and the order of the animations, see
 * {@link animationsByName}), and every idle frame's bytes. Empty when identical.
 */
function sceneIdentityDiffs(build: string, composed: string, id: string): string[] {
  const diffs: string[] = [];
  const rigName = (readJsonAt(join(build, 'rig', 'rig.json')) as { name: string }).name;
  for (const f of ['rig.json', 'motion.json']) {
    const want = readFileSync(join(build, 'rig', f), 'utf8');
    const got = rigJsonText(sceneUnrenamed(readJsonAt(join(composed, 'rig', f)), id, rigName, false));
    if (want !== got) diffs.push(`rig/${f} ${firstLineDiff(want, got) ?? 'differs'}`);
  }
  const imgs = readdirSync(join(build, 'rig', 'images')).sort();
  const cimgs = readdirSync(join(composed, 'rig', 'images')).sort();
  if (cimgs.join(',') !== imgs.map((f) => `${id}${IMAGE_SEP}${f}`).join(',')) diffs.push(`rig/images lists ${cimgs.length} file(s) against ${imgs.length}`);
  for (const f of imgs) {
    const c = join(composed, 'rig', 'images', `${id}${IMAGE_SEP}${f}`);
    if (!existsSync(c) || !readFileSync(c).equals(readFileSync(join(build, 'rig', 'images', f)))) diffs.push(`rig/images/${f} bytes`);
  }
  const bb = join(build, 'check', 'build');
  const cb = join(composed, 'check', 'build');
  const atlas = (d: string): string => readdirSync(d).find((f) => f.endsWith('.atlas')) ?? '';
  const atlasText = readFileSync(join(cb, atlas(cb)), 'utf8').split('\n').map((l) => (l.startsWith(`${id}${IMAGE_SEP}`) ? l.slice(id.length + 1) : l)).join('\n');
  if (atlas(bb) !== atlas(cb) || readFileSync(join(bb, atlas(bb)), 'utf8') !== atlasText) diffs.push(`atlas ${firstLineDiff(readFileSync(join(bb, atlas(bb)), 'utf8'), atlasText) ?? 'file name'}`);
  const pages = readdirSync(bb).filter((f) => f.endsWith('.png')).sort();
  if (readdirSync(cb).filter((f) => f.endsWith('.png')).sort().join(',') !== pages.join(',')) diffs.push('packed pages listed differently');
  for (const p of pages) if (!existsSync(join(cb, p)) || !readFileSync(join(cb, p)).equals(readFileSync(join(bb, p)))) diffs.push(`page ${p} bytes`);
  // The model document's spine.sha256 is the sha256 of the skeleton.json beside it, which a rename changes: each side's
  // is held to its own file's bytes, and then set aside so the rest of the document is compared as values.
  const ownHash = (dirPath: string, doc: unknown): unknown => {
    const d = doc as { spine?: { sha256?: string } };
    const hash = createHash('sha256').update(readFileSync(join(dirPath, 'skeleton.json'))).digest('hex');
    if (d.spine?.sha256 !== hash) diffs.push(`${RIGC_MODEL_DOCUMENT} in ${dirPath} carries spine.sha256 ${String(d.spine?.sha256)}, not its skeleton.json's ${hash}`);
    else d.spine.sha256 = '<sha256 of the skeleton.json beside it>';
    return d;
  };
  for (const f of ['skeleton.json', RIGC_MODEL_DOCUMENT]) {
    const model = f === RIGC_MODEL_DOCUMENT;
    const want = JSON.stringify(animationsByName(model ? ownHash(bb, readJsonAt(join(bb, f))) : readJsonAt(join(bb, f))));
    const got = JSON.stringify(animationsByName(sceneUnrenamed(model ? ownHash(cb, readJsonAt(join(cb, f))) : readJsonAt(join(cb, f)), id, rigName, true)));
    if (want !== got) {
      let i = 0;
      while (i < want.length && want[i] === got[i]) i++;
      diffs.push(`${f} at char ${i}: ${want.slice(Math.max(0, i - 40), i + 40)} | ${got.slice(Math.max(0, i - 40), i + 40)}`);
    }
  }
  const frames = (d: string): string[] => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.png')).sort() : []);
  const bf = frames(join(build, 'check', 'idle_frames', 'idle'));
  const cf = frames(join(composed, 'check', 'idle_frames', 'idle'));
  if (bf.length === 0 || bf.join(',') !== cf.join(',')) diffs.push(`idle frames ${cf.length} against ${bf.length}`);
  else for (const f of bf) if (!readFileSync(join(composed, 'check', 'idle_frames', 'idle', f)).equals(readFileSync(join(build, 'check', 'idle_frames', 'idle', f)))) diffs.push(`idle frame ${f} bytes`);
  return diffs;
}

/**
 * The two reference fixtures the public scenes compose (issue #227 took them off display as examples/reference-demo
 * and reference-sample); the scenes keep calling them demo and sample, the ids every name is prefixed with. The chain's
 * closing unit builds these two when the suite is split (issue #395).
 */
export const PUBLIC_SCENE_FOLDERS: Readonly<Record<string, string>> = { demo: 'standard', sample: 'standard' };

/**
 * Issue #74 §4 on the public examples, from the chain suite's own green
 * builds (none is built twice): the two reference fixtures (examples/reference-demo
 * and reference-sample, composed under the ids demo and sample) side by side on one canvas
 * with a generated flat plate and a requirements file naming both characters'
 * bones; sample's first mesh slot drawn between demo's first two slots; and
 * each example alone at its own stage, which must compose to its build
 * renamed only. Every compose runs the real gate and the real check.
 */
export function sampleScenes(green: ReadonlyMap<string, string>, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const FOLDER = PUBLIC_SCENE_FOLDERS;
  const demo = green.get(FOLDER.demo);
  const sample = green.get(FOLDER.sample);
  if (demo === undefined || sample === undefined) {
    say('CH907_DEMO_AND_SAMPLE_SIDE_BY_SIDE_WITH_A_GENERATED_PLATE_GATE_GREEN_AND_CHECK', false, `green builds: ${Object.values(FOLDER).map((f) => `${f} ${green.has(f) ? 'green' : 'NOT green'}`).join(', ')}; reference-demo and reference-sample are both required`, "Two instances of the same original sample compose under the real gate and check. Namespace defects are exercised by CH946.");
    return;
  }
  const sd = join(dir, 'scenes');
  mkdirSync(sd, { recursive: true });
  const [W, H] = readParts(join(demo, 'parts.json')).rig_size;
  const [W2, H2] = readParts(join(sample, 'parts.json')).rig_size;
  writeFlatPlate(join(sd, 'plate.png'), W + W2, Math.max(H, H2), [96, 112, 128]);
  const sceneAt = (name: string, body: Record<string, unknown>): string => {
    writeFileSync(join(sd, `${name}.json`), sceneText(body));
    return join(sd, `${name}.json`);
  };
  // The requirement bars are each example config's own first chain amplitude (degrees), widened by 0.5 degrees for
  // the bezier between keys: read from config.json, the input, never from a run.
  const firstChain = (_key: string): { chain: string; amp: number } => {
    const cfg = readJsonAt(join(ROOT, 'fixtures', 'validation-inputs', 'config.json')) as { motion: { tracks: Array<{ chain?: string; amps?: number[] }> } };
    const t = cfg.motion.tracks.find((x) => x.chain !== undefined && x.amps !== undefined) as { chain: string; amps: number[] };
    return { chain: t.chain, amp: Math.abs(t.amps[0]) };
  };
  const keyed = (build: string, chain: string): string => ((readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec).bones.some((b) => b.name === `${chain}0${CONTROL_SUFFIX}`) ? `${chain}0${CONTROL_SUFFIX}` : `${chain}0`);
  const reqs = [['demo', demo], ['sample', sample]].map(([key, build]) => {
    const { chain, amp } = firstChain(key);
    return { name: `${key.toUpperCase()}_SWAY`, kind: 'range', animation: 'idle', bone: `${key}:${keyed(build, chain)}`, lo_degrees: -(amp + 0.5), hi_degrees: amp + 0.5 };
  });
  const reqFile = join(sd, 'requirements.json');
  writeFileSync(reqFile, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: IDLE_FPS, requirements: reqs }, null, 1)}\n`);

  const sideOut = join(sd, 'side');
  const side = runCli(['compose', '--scene', sceneAt('side', { canvas: { width: W + W2, height: Math.max(H, H2) }, plate: { image: 'plate.png', provenance: 'generated', note: 'a flat colour generated by the selftest' }, characters: [{ id: 'demo', build: demo, offset: [0, 0] }, { id: 'sample', build: sample, offset: [W, 0] }], order: ['demo', 'sample'] }), '--out', sideOut, '--requirements', reqFile]);
  const sideRig = existsSync(join(sideOut, 'rig', 'rig.json')) ? (readJsonAt(join(sideOut, 'rig', 'rig.json')) as RigSpec) : null;
  const sideLeft = sideRig === null ? ['no rig.json'] : unprefixedNames(sideRig, readJsonAt(join(sideOut, 'rig', 'motion.json')) as MotionSpec, ['demo', 'sample'], true);
  const sideSlots = compiledSlots(join(sideOut, 'check', 'build'));
  // By hand: the canvas is W + W2 wide, so its Spine origin is at canvas x (W + W2) / 2. demo's root (its stage's bottom
  // centre, canvas x W / 2) lands W2 / 2 left of it, sample's (canvas x W + W2 / 2) W / 2 right of it; both stages are
  // the canvas's height, so y does not move. A region on root moves by that much and nothing else does.
  const handShift: Record<string, [number, number]> = { demo: [-W2 / 2, 0], sample: [W / 2, 0] };
  const rootRegions: string[] = [];
  const rootMiss: string[] = [];
  for (const [key, build] of [['demo', demo], ['sample', sample]] as const) {
    const own = readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec;
    for (const sl of own.slots.filter((x) => x.bone === 'root')) {
      const a = own.skins.default[sl.name]?.[sl.attachment ?? ''] as RegionAttachment | undefined;
      const c = sideRig?.skins.default[`${key}:${sl.name}`]?.[`${key}:${sl.attachment}`] as RegionAttachment | undefined;
      if (a === undefined || 'weights' in a) continue;
      rootRegions.push(`${key}:${sl.name}`);
      if (c?.x !== a.x + handShift[key][0] || c.y !== a.y + handShift[key][1]) rootMiss.push(`${key}:${sl.name} (${c?.x}, ${c?.y}) for (${a.x + handShift[key][0]}, ${a.y + handShift[key][1]})`);
    }
  }
  const demoSlots = (readJsonAt(join(demo, 'rig', 'rig.json')) as RigSpec).slots.map((s) => `demo:${s.name}`);
  const sampleSlots = (readJsonAt(join(sample, 'rig', 'rig.json')) as RigSpec).slots.map((s) => `sample:${s.name}`);
  say(
    'CH907_DEMO_AND_SAMPLE_SIDE_BY_SIDE_WITH_A_GENERATED_PLATE_GATE_GREEN_AND_CHECK',
    side.status === 0 && sideLeft.length === 0 && sideSlots.join(',') === [PLATE, ...demoSlots, ...sampleSlots].join(',') && rootMiss.length === 0 && rootRegions.length > 0,
    `canvas ${W + W2}x${Math.max(H, H2)}, sample at [${W}, 0]: exit ${side.status}; regions on root ${rootRegions.join(', ') || 'none'} moved by the hand shift ${rootMiss.length === 0 ? '(demo -W2/2 = ' + String(-W2 / 2) + ', sample W/2 = ' + String(W / 2) + ')' : rootMiss.join('; ')}; ${side.out.split('\n').filter((l) => /rigc build --profile|assertions: /.test(l) && l.startsWith('[compose]')).map((l) => l.replace('[compose]', '').trim()).join(' | ')}; ${sideSlots.length} slot(s), the plate first; unprefixed ${sideLeft.length === 0 ? 'none' : sideLeft.slice(0, 3).join('; ')}; ${sceneBarLines(side.out, join(sideOut, 'check'))}`,
    "Two instances of the same original sample compose under the real gate and check. Namespace defects are exercised by CH946.",
  );
  const reqLines = side.out.split('\n').filter((l) => /^\[check\] {3}(DEMO|SAMPLE)_SWAY: /.test(l)).map((l) => l.replace('[check]', '').trim().slice(0, 200));
  say(
    'CH908_A_REQUIREMENTS_FILE_NAMING_BOTH_CHARACTERS_BONES_IS_MEASURED_THROUGH_THE_COMPOSED_RIG',
    reqLines.length === 2 && reqLines.every((l) => / PASS — /.test(l)) && !reqLines.map((line, i) => i === 0 ? line.replace('PASS —', 'FAIL —') : line).every(line => / PASS — /.test(line)),
    `${reqs.map((r) => `${r.name} on ${r.bone} within [${r.lo_degrees}, ${r.hi_degrees}]`).join('; ')} -> ${reqLines.join(' | ') || 'no requirement lines'}`,
    "Both namespaced range requirements are actually measured. A named FAIL status cannot satisfy the same PASS predicate.",
  );

  const meshSlot = (build: string): string => {
    const r = readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec;
    return r.slots.find((s) => 'type' in (r.skins.default[s.name]?.[s.attachment ?? ''] ?? {}))?.name ?? '';
  };
  const firstMesh = meshSlot(sample);
  const demoFirst = demoSlots[0].slice('demo:'.length);
  const interOut = join(sd, 'interleaved');
  const inter = runCli(['compose', '--scene', sceneAt('interleaved', { canvas: { width: W + W2 / 2, height: Math.max(H, H2) }, characters: [{ id: 'demo', build: demo, offset: [0, 0] }, { id: 'sample', build: sample, offset: [W2 / 2, 0] }], order: [`demo:${demoFirst}`, `sample:${firstMesh}`, 'demo', 'sample'] }), '--out', interOut]);
  const interSlots = compiledSlots(join(interOut, 'check', 'build'));
  const at = interSlots.indexOf(`sample:${firstMesh}`);
  say(
    'CH909_SAMPLES_FIRST_MESH_SLOT_DRAWN_BETWEEN_DEMOS_FIRST_TWO_SLOTS_GATES_GREEN',
    inter.status === 0 && at === 1 && interSlots[0] === demoSlots[0] && interSlots[2] === demoSlots[1] && interSlots.length === demoSlots.length + sampleSlots.length,
    `the rule: sample's first mesh slot ("${firstMesh}") between demo's first two ("${demoSlots[0]}", "${demoSlots[1]}"), overlapping by ${W2 / 2} px; exit ${inter.status}; compiled slots 0..3: ${interSlots.slice(0, 4).join(', ')} (of ${interSlots.length}); ${sceneBarLines(inter.out, join(interOut, 'check'))}`,
    "The composed sample mesh occupies the declared interleaved order. A missing slot is refused by SCENE_ORDER_RESOLVES in CH946.",
  );

  const identities: Array<[string, string[]]> = [];
  for (const [key, build] of [['demo', demo], ['sample', sample]] as const) {
    const [w, h] = readParts(join(build, 'parts.json')).rig_size;
    const o = join(sd, `${key}-alone`);
    const r = runCli(['compose', '--scene', sceneAt(`${key}-alone`, { canvas: { width: w, height: h }, characters: [{ id: key, build, offset: [0, 0] }], order: [key] }), '--out', o]);
    const diffs = r.status === 0 ? sceneIdentityDiffs(build, o, key) : [`exit ${r.status}: ${lastLines(r.out, 2).join(' | ')}`];
    identities.push([key, diffs]);
    say(
      `CH910_ONE_EXAMPLE_AT_ITS_OWN_STAGE_COMPOSES_TO_ITS_BUILD_RENAMED_ONLY[${key}]`,
      r.status === 0 && diffs.length === 0,
      diffs.length === 0
        ? `exit 0; rig.json, motion.json, ${readdirSync(join(build, 'rig', 'images')).length} image(s), the atlas, the packed page and every idle frame byte-identical once ${key}: and ${key}. are taken off; skeleton.json and ${RIGC_MODEL_DOCUMENT} equal as values but for the "path" Spine writes where an attachment's name ("${key}:x") is not its region's ("${key}.x"), and the model's spine.sha256, each side's the sha256 of its own skeleton.json`
        : diffs.slice(0, 4).join(' | '),
      "One instance composes to its own gated build with namespace changes alone; CH911 plants weight, packed-page and divergent-build defects.",
    );
  }
  // The comparator, planted: a composed copy with one weight nudged and one page byte flipped is named twice; another example's build is named.
  const demoAlone = join(sd, 'demo-alone');
  const nudged = join(sd, 'demo-alone-nudged');
  let plantedDiffs: string[] = [];
  let crossDiffs: string[] = [];
  if (existsSync(join(demoAlone, 'rig', 'rig.json'))) {
    cpSync(demoAlone, nudged, { recursive: true });
    const rigText = readFileSync(join(nudged, 'rig', 'rig.json'), 'utf8');
    writeFileSync(join(nudged, 'rig', 'rig.json'), rigText.replace(/"weight": 0\.(\d)/, (_, d: string) => `"weight": 0.${(Number(d) + 1) % 10}`));
    const page = readdirSync(join(nudged, 'check', 'build')).find((f) => f.endsWith('.png')) as string;
    const bytes = readFileSync(join(nudged, 'check', 'build', page));
    bytes[bytes.length - 20] ^= 1;
    writeFileSync(join(nudged, 'check', 'build', page), bytes);
    plantedDiffs = sceneIdentityDiffs(demo, nudged, 'demo');
    const divergent = join(sd, 'divergent-source');
    cpSync(demo, divergent, { recursive: true });
    const raw = readJsonAt(join(divergent, 'rig', 'rig.json')) as RigSpec;
    raw.bones[0].x = (raw.bones[0].x ?? 0) + 1;
    writeFileSync(join(divergent, 'rig', 'rig.json'), JSON.stringify(raw));
    crossDiffs = sceneIdentityDiffs(divergent, demoAlone, 'demo');
  }
  say(
    'CH911_THE_IDENTITY_COMPARATOR_NAMES_A_NUDGED_WEIGHT_A_FLIPPED_PAGE_BYTE_AND_ANOTHER_BUILD',
    plantedDiffs.some((d) => d.startsWith('rig/rig.json')) && plantedDiffs.some((d) => d.startsWith('page ')) && crossDiffs.length > 0,
    `nudged copy -> ${plantedDiffs.map((d) => d.slice(0, 60)).join(' | ') || 'nothing named'}; demo alone against sample's build -> ${crossDiffs.length} difference(s)`,
    "The actual identity comparator must reject a changed weight, a changed packed byte and a different source build.",
  );
  const legacyReportKeys = ['spec', 'scene', 'canvas', 'rig_name', 'pack_mode', 'plate', 'characters', 'order', 'idle_duration', 'scene_driven'];
  const reports = [sideOut, interOut, demoAlone, join(sd, 'sample-alone')].map(out => {
    const path = join(out, SCENE_REPORT_FILE);
    const row = readJsonFile(path);
    const expected = row === null ? '' : `${JSON.stringify(Object.fromEntries(legacyReportKeys.map(key => [key, row[key]])), null, 1)}\n`;
    return {
      name: basename(out),
      ok: row !== null && row.spec === 'spine-parts-scene-report/1' &&
        legacyReportKeys.every(key => Object.hasOwn(row, key)) && !Object.hasOwn(row, 'repeats') &&
        readFileSync(path, 'utf8') === expected,
    };
  });
  say('CH1618_PUBLIC_SCENE_REPORT_KEEPS_LEGACY_LAYOUT_WITHOUT_REPEATS',
    reports.every(row => row.ok), reports.map(row => `${row.name} ${row.ok ? 'matches' : 'differs'}`).join(', '),
    'issue #1618: hold the generated public scene report keys, order and bytes without repeats, including scene_driven after idle_duration from #1621');
  rmSync(sd, { recursive: true, force: true });
}
