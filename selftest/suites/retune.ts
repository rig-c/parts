import { counter, section } from '../support.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DRAFT_COARSE_GRID, DRAFT_COSTLY_GRID, writeDraftFixtureWithContour } from '../../fixtures/meshdraft.ts';
import { block } from '../../fixtures/rig.ts';
import { rigStage } from '../../src/build.ts';
import { CLOTH_LINE, MOTION_SEAM_LINE, type RigcRunner } from '../../src/check.ts';
import { type PartsError, problemLine } from '../../src/errors.ts';
import { PHYSICS_CONTRIBUTES_LINE } from '../../src/physicscontrib.ts';
import { encodePngBytes } from '../../src/raster/index.ts';
import {
  type CheckSide, INPUT_CHECK_FILE, INPUT_CHECK_SPEC, PROVENANCE_FILE, type RemeshProvenance, remeshStage,
} from '../../src/remesh.ts';
import {
  RETUNE_FILE, RETUNE_SPEC, type RetuneInput, type RetunePlant, type RetuneProvenance, type RetuneResult,
  holdProblems, preservedProblems, retuneStage,
} from '../../src/retune.ts';
import { rigJsonText } from '../../src/rig.ts';
import { runRetuneGateCopyChecks } from '../../tools/check_revision_chain.ts';
import type { RetuneSuiteDependencies } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// retune (issue #527)
// ---------------------------------------------------------------------------

/** The retune suite's physics constraint on the fixture's middle tail link: the fixture config declares none, so the input and every request carry it. */
const RETUNE_PHYSICS = { name: 'tail1_physics', type: 'physics', bone: 'tail1', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, mix: 1 };

/** The retune suite's second animation, read through `motion.animations_from`: a one-second nod of `body`, so the hold has an animation besides the idle to keep. */
const RETUNE_NOD = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };

/**
 * The suite's own reading of what a retune revision moved, written apart from `src/retune.ts` so the preserve
 * assertion's mutant has a second reader: every file's SHA-256 but the two spliced, `rig.json` by top-level key and by
 * attachment with `constraints` and `invariants.detached` left out, `motion.json` with `animations.idle` left out.
 */
function retuneMoves(
  revisionArchiveMoves: RetuneSuiteDependencies['revisionArchiveMoves'],
  treeDigest: RetuneSuiteDependencies['treeDigest'],
  inDir: string,
  revDir: string,
): string[] {
  const a = new Map(treeDigest(inDir).split('\n').map((l) => l.split(' ') as [string, string]));
  const b = new Map(treeDigest(revDir).split('\n').map((l) => l.split(' ') as [string, string]));
  const moved: string[] = [];
  const archives = revisionArchiveMoves(a, b, RETUNE_FILE, moved);
  for (const [k, h] of a) if (k !== 'rig.json' && k !== 'motion.json' && k !== RETUNE_FILE && b.get(k) !== h) moved.push(k);
  for (const k of b.keys()) if (!a.has(k) && k !== RETUNE_FILE && !archives.has(k)) moved.push(k);
  if (!b.has('rig.json') || !b.has('motion.json')) return [...moved, 'rig.json or motion.json'];
  type Obj = Record<string, unknown>;
  const read = (d: string, f: string): Obj => JSON.parse(readFileSync(join(d, f), 'utf8')) as Obj;
  const ra = read(inDir, 'rig.json');
  const rb = read(revDir, 'rig.json');
  const inv = (r: Obj): string => JSON.stringify(Object.entries((r.invariants ?? {}) as Obj).filter(([k]) => k !== 'detached'));
  if (inv(ra) !== inv(rb)) moved.push('rig.json invariants');
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) if (k !== 'skins' && k !== 'constraints' && k !== 'invariants' && JSON.stringify(ra[k]) !== JSON.stringify(rb[k])) moved.push(`rig.json ${k}`);
  type Skins = Record<string, Record<string, Record<string, unknown>>>;
  for (const [skin, slots] of Object.entries(ra.skins as Skins)) {
    for (const [slot, atts] of Object.entries(slots)) {
      for (const [name, att] of Object.entries(atts)) if (JSON.stringify(att) !== JSON.stringify((rb.skins as Skins)[skin]?.[slot]?.[name])) moved.push(`skins.${skin}.${slot}.${name}`);
    }
  }
  const ma = read(inDir, 'motion.json');
  const mb = read(revDir, 'motion.json');
  for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) {
    if (k !== 'animations' && JSON.stringify(ma[k]) !== JSON.stringify(mb[k])) moved.push(`motion.json ${k}`);
  }
  const aa = ma.animations as Obj;
  const ab = mb.animations as Obj;
  if (Object.keys(aa).join() !== Object.keys(ab).join()) moved.push('motion.json animations (names)');
  for (const k of Object.keys(aa)) if (k !== 'idle' && JSON.stringify(aa[k]) !== JSON.stringify(ab[k])) moved.push(`motion.json animations.${k}`);
  return moved;
}

function runRetuneCases(
  {
    checkSideDrift, codes, readJsonFile, refusals, REMESH_GRID_REQUEST, revisionRowsAgree, runCli,
    suiteRigc, temp, treeDigest,
  }: RetuneSuiteDependencies,
  retuneMoves: (inDir: string, revDir: string) => string[],
): number {
  section('retune: constraints and the idle spliced onto a gated rig, every other byte kept, a new revision (issue #527)');
  const { say, bad } = counter();
  {
    const path = 'images/held.png';
    const view = (bytes: Uint8Array) => new Map([[path, bytes]]);
    const input = view(Uint8Array.of(7, 3, 4, 5, 6).subarray(1, 4));
    const same = view(Uint8Array.of(8, 9, 3, 4, 5, 2).subarray(2, 5));
    const moved = view(Uint8Array.of(8, 9, 3, 4, 6, 2).subarray(2, 5));
    const files = (images: typeof input) => ({ rig: {}, motion: {}, images });
    const hold = holdProblems(files(input), files(moved));
    const preserve = preservedProblems(input, moved);
    say('RN1873_BYTE_COMPARE_HONOURS_VIEW_AND_LAST_BYTE',
      holdProblems(files(input), files(same)).length === 0 && preservedProblems(input, same).length === 0 &&
      hold.length === 1 && hold[0].code === 'RETUNE_REQUEST_HELD' && hold[0].object === path &&
      preserve.length === 1 && preserve[0].code === 'RETUNE_PRESERVED' && preserve[0].object === path,
      `last-byte change: hold ${hold.map(p => p.code)}, preserve ${preserve.map(p => p.code)}`,
      'the visible bytes are [3, 4, 5] at both offsets, and the plant changes only the final 5 to 6');
  }
  const root = temp('retune');
  const rigc = suiteRigc();
  const runner: RigcRunner = (args) => {
    const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const versions = { parts: 'selftest', rigc: 'selftest' };
  type Obj = Record<string, unknown>;
  try {
    // The input: the mesh-draft fixture with its mark meshed as an outline (two meshes: the strip and the mark), a
    // physics constraint on tail1 and a second animation, built by the rig stage as `rig` writes it.
    const fx = writeDraftFixtureWithContour(join(root, 'fx'), DRAFT_COARSE_GRID);
    const fxDir = join(root, 'fx');
    writeFileSync(join(fxDir, 'anims.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations: { nod: RETUNE_NOD } })}\n`);
    writeFileSync(join(fxDir, 'anims-moved.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations: { nod: { ...RETUNE_NOD, tracks: [{ ...RETUNE_NOD.tracks[0], keys: [{ t: 0, v: [0] }, { t: 1, v: [7] }] }] } } })}\n`);
    const base = JSON.parse(readFileSync(fx.config, 'utf8')) as Obj;
    base.constraints = [RETUNE_PHYSICS];
    (base.motion as Obj).animations_from = 'anims.json';
    writeFileSync(fx.config, `${JSON.stringify(base, null, 2)}\n`);
    // A request is a config beside the fixture's, so its animations_from resolves to the same file.
    const variant = (name: string, edit: (c: Obj) => void): string => {
      const c = JSON.parse(JSON.stringify(base)) as Obj;
      edit(c);
      const p = join(fxDir, `config-${name}.json`);
      writeFileSync(p, `${JSON.stringify(c, null, 2)}\n`);
      return p;
    };
    const physicsOf = (c: Obj): Obj => (c.constraints as Obj[])[0];
    const input = join(root, 'input');
    rigStage({ config: fx.config, parts: fx.parts, out: input }, runner, join(root, 'input-gate'), () => {});
    const stage = (name: string, config: string, over: Partial<RetuneInput> = {}, plant: RetunePlant = {}): { e: PartsError | null; out: string; log: string[]; r: RetuneResult | null } => {
      const out = join(root, `out-${name}`);
      const log: string[] = [];
      let r: RetuneResult | null = null;
      const e = refusals(() => (r = retuneStage({ rig: input, config, parts: fx.parts, out, ...over }, runner, rigc, versions, join(root, `scratch-${name}`), (l) => log.push(l), plant)));
      return { e, out: over.out ?? out, log, r };
    };
    const inputDigest = treeDigest(input);
    const rigOf = (dir: string): Obj => JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as Obj;
    const skinsText = (dir: string): string => JSON.stringify(rigOf(dir).skins);
    const strip = (dir: string): string => JSON.stringify((rigOf(dir).skins as Record<string, Record<string, Record<string, unknown>>>).default.strip.strip);
    const digest = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);
    const damping = variant('damping', (c) => (physicsOf(c).damping = 0.7));

    // RN01 — the positive control, through the CLI: one physics constraint's damping changed, every mesh the input's.
    const out1 = join(root, 'cli-out');
    const run1 = runCli(['retune', '--rig', input, '--config', damping, '--parts', fx.parts, '--out', out1]);
    const moves1 = existsSync(out1) ? retuneMoves(input, out1) : ['nothing written'];
    const prov1 = readJsonFile(join(out1, RETUNE_FILE)) as RetuneProvenance | null;
    const con1 = existsSync(out1) ? (rigOf(out1).constraints as Obj[]) : [];
    const hashLines1 = run1.out.split('\n').filter((l) => /^ {2}\S+ +[0-9a-f]{16} {3}[0-9a-f]{16}/.test(l));
    say(
      'RN01_A_DAMPING_CHANGE_IS_SPLICED_ONTO_THE_INPUT_WITH_EVERY_MESH_BYTE_IDENTICAL',
      run1.status === 0 &&
        moves1.length === 0 &&
        skinsText(out1) === skinsText(input) &&
        con1.length === 1 &&
        con1[0].damping === 0.7 &&
        JSON.stringify(prov1?.changed.constraints) === JSON.stringify([{ name: 'tail1_physics', type: 'physics', fields: ['damping'] }]) &&
        prov1?.changed.added.length === 0 &&
        prov1.changed.removed.length === 0 &&
        prov1.changed.idle.tracks_changed === 0 &&
        prov1.check.revision.pass === true &&
        prov1.check.input.measured.join() === prov1.check.revision.measured.join() &&
        hashLines1.filter((l) => l.endsWith('(spliced)')).length === 1 &&
        run1.out.includes('the revision: exit 0') &&
        treeDigest(input) === inputDigest,
      `exit ${run1.status}; moved outside the constraints and the idle: ${moves1.join(', ') || 'nothing'}; skins ${digest(skinsText(input))} -> ${existsSync(out1) ? digest(skinsText(out1)) : 'absent'}; changed ${JSON.stringify(prov1?.changed ?? null)}; check ${prov1?.check.revision.pass} over ${prov1?.check.revision.measured.length} bar(s) (${prov1?.check.revision.measured.join(', ')}); ${hashLines1.length} hash line(s), ${hashLines1.filter((l) => l.endsWith('(spliced)')).length} spliced`,
      'issue #527: a damping change reaches rig.json\'s constraints and nothing else moves — every attachment, every image and motion.json byte-identical (read here by the suite\'s own hashes), rigc\'s gate green and check holding the input\'s bars, the field that changed named, the input untouched',
    );

    const chainA = stage('chain-a', damping, { rig: out1, recordInputCheck: true });
    const chainB = stage('chain-b', damping, { rig: out1, recordInputCheck: true });
    say('RN698_A_RETUNE_OF_A_REVISION_RECOVERS_THE_PARENT_AND_HASHES_THE_WRITTEN_TREE_DETERMINISTICALLY',
      run1.status === 0 && chainA.e === null && chainB.e === null && revisionRowsAgree(chainA.out, RETUNE_FILE, out1) && treeDigest(chainA.out) === treeDigest(chainB.out),
      `canonical RN01 exit ${run1.status}; second runs ${codes(chainA.e)} / ${codes(chainB.e)}; written rows and parent agree ${revisionRowsAgree(chainA.out, RETUNE_FILE, out1)}; repeat identical ${treeDigest(chainA.out) === treeDigest(chainB.out)}`,
      'issue #531: actual gated retune-of-retune with a recorded input check, independent disk hashes and raw parent bytes, two identical requests');

    // RN02 — bar 1 in miniature: the input is a remesh revision, whose strip the config does not reproduce.
    const gridReq = join(root, 'grid.json');
    writeFileSync(gridReq, `${JSON.stringify(REMESH_GRID_REQUEST)}\n`);
    const remeshed = join(root, 'remeshed');
    const rm = refusals(() => remeshStage({ rig: input, config: fx.config, parts: fx.parts, part: 'strip', mesh: gridReq, out: remeshed }, runner, rigc, versions, join(root, 'scratch-remesh'), () => {}));
    const s2 = stage('on-remesh', damping, { rig: remeshed });
    const rebuilt2 = join(root, 'rig-config');
    const rb2 = refusals(() => rigStage({ config: damping, parts: fx.parts, out: rebuilt2 }, runner, join(root, 'rig-config-gate'), () => {}));
    const [dIn, dRem, dRet, dRig] = [input, remeshed, s2.out, rebuilt2].map((d) => (existsSync(join(d, 'rig.json')) ? digest(strip(d)) : 'absent'));
    say(
      'RN02_ON_A_REMESH_REVISION_THE_RETUNE_KEEPS_THE_STRIP_THE_CONFIG_DOES_NOT_REPRODUCE_AND_RIG_CONFIG_LOSES_IT',
      rm === null && s2.e === null && rb2 === null && dRem !== dIn && dRet === dRem && dRig !== dRem && dRig === dIn && retuneMoves(remeshed, s2.out).length === 0 && revisionRowsAgree(s2.out, RETUNE_FILE, remeshed) && (rigOf(s2.out).constraints as Obj[])[0].damping === 0.7,
      `remesh ${codes(rm)}, retune ${codes(s2.e)}, rig --config ${codes(rb2)}; strip sha256/16: input ${dIn}, remesh revision ${dRem}, retune of it ${dRet}, rig --config on the same request ${dRig}`,
      'issue #527 bar 1: a rig whose config does not reproduce one mesh keeps that mesh byte for byte through a damping retune; the whole rebuild the same request has today rebuilds the mesh from the config and drops it',
    );

    // RN03 — what a request may not move, each refused by name before anything is written; a mesh entry is ignored.
    // bones[0] is root; body (bones[1]) moved one pixel right is a local x of 0 -> 1.
    const moved3 = stage('bone', variant('bone', (c) => ((c.bones as Obj[])[0].at = [21, 10])));
    const mesh3 = stage('mesh', variant('mesh', (c) => ((c.meshes as Record<string, Obj>).strip.grid = DRAFT_COSTLY_GRID)));
    const partsB = join(root, 'parts-redrawn');
    cpSync(fx.parts, partsB, { recursive: true });
    const redrawn = block(16, 400);
    redrawn.data.set([10, 20, 30, 255], 0);
    writeFileSync(join(partsB, 'parts', 'strip.png'), encodePngBytes(redrawn));
    const image3 = stage('image', fx.config, { parts: partsB });
    // A stop holds a link a constraint drives (rigc CE_STOP_LINK_UNDRIVEN), so it is on tail1, the physics link; `at` beside the
    // hanging chain keeps both bounds inside ±180° (rigc refuses one past it), so the config builds and the hold is what refuses.
    const stops3 = stage('stops', variant('stops', (c) => (c.stops = [{ chain: 'tail', links: ['tail1'], against: 'body', at: [30, 200], inward: -5, outward: 5 }])));
    const anims3 = stage('anims', variant('anims', (c) => ((c.motion as Obj).animations_from = 'anims-moved.json')));
    mkdirSync(join(root, 'taken'), { recursive: true });
    const taken3 = stage('taken', damping, { out: join(root, 'taken') });
    const loose = join(root, 'in-loose');
    cpSync(input, loose, { recursive: true });
    writeFileSync(join(loose, 'motion.json'), `${JSON.stringify(JSON.parse(readFileSync(join(input, 'motion.json'), 'utf8')), null, 2)}\n`);
    const loose3 = stage('loose', damping, { rig: loose });
    const first = (s: { e: PartsError | null }): string => (s.e === null ? 'written' : `${s.e.problems[0].code} ${s.e.problems[0].object}`);
    const refused3 = [moved3, image3, stops3, anims3, loose3];
    const quiet3 = refused3.every((s) => !existsSync(s.out)) && readdirSync(join(root, 'taken')).length === 0 && treeDigest(input) === inputDigest;
    const prov3 = mesh3.r === null ? null : (mesh3.r as RetuneResult).provenance;
    say(
      'RN03_A_MOVED_BONE_A_REDRAWN_IMAGE_A_STOPS_OR_ANIMATIONS_CHANGE_A_TAKEN_OUT_AND_A_REFORMATTED_INPUT_ARE_REFUSED_AND_A_MESH_ENTRY_IS_IGNORED',
      first(moved3) === 'RETUNE_REQUEST_HELD rig.json bones' &&
        (moved3.e?.problems[0].detail.includes('bones[1].x: 0 vs 1') ?? false) &&
        first(image3) === 'RETUNE_REQUEST_HELD images/strip.png' &&
        first(stops3) === 'RETUNE_REQUEST_HELD rig.json stops' &&
        first(anims3) === 'RETUNE_REQUEST_HELD motion.json' &&
        (anims3.e?.problems[0].detail.includes('animations.nod') ?? false) &&
        first(taken3) === 'RETUNE_OUT_FRESH ' + join(root, 'taken') &&
        loose3.e?.problems.map((p) => p.code).join() === 'RETUNE_INPUT_WRITTEN' &&
        mesh3.e === null &&
        strip(mesh3.out) === strip(input) &&
        skinsText(mesh3.out) === skinsText(input) &&
        Object.keys(prov3?.changed ?? {}).join() === 'constraints,added,removed,idle' &&
        prov3?.changed.constraints.length === 0 &&
        prov3.held.not_compared.includes('a meshes change in the config is never read into the revision') &&
        quiet3,
      `bone ${first(moved3)} (${moved3.e?.problems.length ?? 0} problem(s): ${moved3.e?.problems.map(problemLine).join(' | ').slice(0, 200) ?? ''}); image ${first(image3)}; stops ${first(stops3)} (${stops3.e?.problems.map((p) => p.object).join(', ') ?? ''}); animations_from ${first(anims3)}; taken ${taken3.e?.problems[0]?.code ?? 'written'}; reformatted motion.json ${codes(loose3.e)}; mesh entry at grid ${DRAFT_COSTLY_GRID}: ${codes(mesh3.e)}, strip ${digest(strip(input))} -> ${mesh3.e === null ? digest(strip(mesh3.out)) : 'absent'}, changed constraints ${prov3?.changed.constraints.length ?? 'none'}; nothing written, the input untouched: ${quiet3}`,
      'issue #527 bar 3, as the tree reads it: a bone, an image, a stops change (which rewires bones, slots and weights) or a change outside the idle is refused by name with nothing written; a mesh is never compared or written — the input carries no config to compare a meshes entry with — so a mesh change is left out and the provenance says so',
    );

    // RN04 — determinism: the same request twice, into two directories.
    const a4 = stage('twice-a', damping);
    const b4 = stage('twice-b', damping);
    const prov4 = a4.r === null ? null : (a4.r as RetuneResult).provenance;
    const inHashes = treeDigest(input).split('\n').map((l) => l.split(' '));
    say(
      'RN04_THE_SAME_REQUEST_TWICE_WRITES_THE_SAME_BYTES_AND_THE_PROVENANCE_NAMES_THE_INPUT_HASHES',
      a4.e === null &&
        b4.e === null &&
        treeDigest(a4.out) === treeDigest(b4.out) &&
        JSON.stringify(prov4?.input.rig.map((r) => [r.path, r.sha256])) === JSON.stringify(inHashes) &&
        prov4?.input.config_sha256 === createHash('sha256').update(readFileSync(damping)).digest('hex') &&
        prov4.spec === RETUNE_SPEC &&
        !readFileSync(join(a4.out, RETUNE_FILE), 'utf8').includes(root),
      `${codes(a4.e)} / ${codes(b4.e)}; trees equal: ${treeDigest(a4.out) === treeDigest(b4.out)} (${treeDigest(a4.out).split('\n').length} file(s)); ${prov4?.input.rig.length ?? 0} input hash(es) against the suite's ${inHashes.length}; a path in the provenance: ${existsSync(join(a4.out, RETUNE_FILE)) && readFileSync(join(a4.out, RETUNE_FILE), 'utf8').includes(root)}`,
      'issue #527 bar 2: no path and no clock in what is written, so two runs of one request write the same bytes; the provenance holds each input file\'s SHA-256, held here to the suite\'s own',
    );

    // RN05 — the idle: a duration change replaces animations.idle and nothing else of motion.json.
    const s5 = stage('duration', variant('duration', (c) => ((c.motion as Obj).duration = 8)));
    const prov5 = s5.r === null ? null : (s5.r as RetuneResult).provenance;
    const m5 = s5.e === null ? (JSON.parse(readFileSync(join(s5.out, 'motion.json'), 'utf8')) as Obj) : {};
    const mIn = JSON.parse(readFileSync(join(input, 'motion.json'), 'utf8')) as Obj;
    const anim5 = (m5.animations ?? {}) as Record<string, Obj>;
    say(
      'RN05_A_DURATION_CHANGE_REPLACES_THE_IDLE_AND_KEEPS_EVERY_OTHER_ANIMATION_AND_THE_GROUPS_AND_EASINGS',
      s5.e === null &&
        anim5.idle?.duration === 8 &&
        JSON.stringify(anim5.nod) === JSON.stringify((mIn.animations as Obj).nod) &&
        JSON.stringify(m5.groups) === JSON.stringify(mIn.groups) &&
        JSON.stringify(m5.easings) === JSON.stringify(mIn.easings) &&
        retuneMoves(input, s5.out).length === 0 &&
        JSON.stringify(prov5?.changed.idle.duration) === '[4,8]' &&
        prov5?.changed.idle.tracks_changed === 3 &&
        prov5.changed.constraints.length === 0,
      `${codes(s5.e)}; idle duration ${String(anim5.idle?.duration)}, ${prov5?.changed.idle.tracks_changed ?? 'no'} track(s) changed of the fixture's 3 chain links; nod, groups, easings the input's: ${JSON.stringify(anim5.nod) === JSON.stringify((mIn.animations as Obj).nod) && JSON.stringify(m5.groups) === JSON.stringify(mIn.groups) && JSON.stringify(m5.easings) === JSON.stringify(mIn.easings)}; changed.idle ${JSON.stringify(prov5?.changed.idle ?? null)}`,
      'issue #527: the idle is the one animation a retune replaces; every other animation, the groups and the easings are held byte for byte, and the provenance names the duration before and after',
    );

    // RN06 — the mutants: a byte planted outside the constraints, and the hold taken out with a bone renamed.
    const on6 = stage('perturb-on', damping, {}, { perturb: 'mark' });
    const off6 = stage('perturb-off', damping, {}, { perturb: 'mark', skipPreserve: true });
    const moves6 = off6.e === null ? retuneMoves(input, off6.out) : ['nothing written'];
    const renamed = variant('renamed', (c) => {
      (c.bones as Obj[])[1].chain = 'tale';
      (c.meshes as Record<string, Obj>).strip.segments = ['tale'];
      (c.motion as { tracks: Obj[] }).tracks[0].chain = 'tale';
      physicsOf(c).bone = 'tale1';
    });
    const held6 = stage('renamed-held', renamed);
    const loose6 = stage('renamed-unheld', renamed, {}, { skipHold: true });
    const stopped6 = loose6.e?.problems[0]?.code ?? 'written';
    say(
      'RN06_A_PLANTED_BYTE_IS_NAMED_BY_THE_ASSERTION_AND_BY_THE_SUITE_AND_WITHOUT_THE_HOLD_A_RENAMED_BONE_IS_STOPPED_BY_THE_GATE',
      on6.e !== null &&
        on6.e.problems.length === 1 &&
        on6.e.problems[0].code === 'RETUNE_PRESERVED' &&
        on6.e.problems[0].object === 'rig.json skins.default.mark.mark' &&
        !existsSync(on6.out) &&
        off6.e === null &&
        moves6.join() === 'skins.default.mark.mark' &&
        first(held6) === 'RETUNE_REQUEST_HELD rig.json bones' &&
        (stopped6 === 'RETUNE_RIGC_GREEN' || stopped6 === 'RETUNE_CHECK_HELD') &&
        !existsSync(held6.out) &&
        !existsSync(loose6.out),
      `assertion on: ${on6.e === null ? 'written' : on6.e.problems.map(problemLine).join(' | ').slice(0, 200)}; assertion off: ${codes(off6.e)}, the suite reads ${moves6.join(', ') || 'nothing'} moved; chain renamed tail -> tale: held ${first(held6)}; hold off: ${stopped6} — ${loose6.e?.problems.map(problemLine).join(' | ').slice(0, 260) ?? 'written'}`,
      'a gate nobody has seen fail is not a gate: the preserve assertion names the planted part and the suite\'s second reader names it with the assertion out; with the hold out, constraints and an idle naming bones the input does not hold reach rigc, which refuses the revision — the hold names it first, by the bones',
    );

    // RN07 — invariants.detached: a transform constraint that follows body is added, and the rule rig.ts derives from it
    // (bone body, notUnder tail2) comes with it, in the place the rig stage writes it; nothing else of rig.json moves.
    const follow = { name: 'follow', type: 'transform', bones: ['tail2'], source: 'body', localSource: true, localTarget: true, additive: true, properties: { rotate: { to: { rotate: {} } } } };
    const s8 = stage('detached', variant('detached', (c) => (c.constraints = [RETUNE_PHYSICS, follow])));
    // The same constraint reading body's world rotation instead (no localSource, localTarget, additive) sets tail2 to it:
    // check's seam bar, met on the input, fails on the revision.
    const full8 = stage('detached-world', variant('detached-world', (c) => (c.constraints = [RETUNE_PHYSICS, { name: follow.name, type: follow.type, bones: follow.bones, source: follow.source, properties: follow.properties }])));
    const direct8 = join(root, 'rig-detached');
    const rb8 = refusals(() => rigStage({ config: join(fxDir, 'config-detached.json'), parts: fx.parts, out: direct8 }, runner, join(root, 'rig-detached-gate'), () => {}));
    const prov8 = s8.r === null ? null : (s8.r as RetuneResult).provenance;
    const inv8 = s8.e === null ? rigOf(s8.out).invariants : undefined;
    const keys8 = (d: string): string => (existsSync(join(d, 'rig.json')) ? Object.keys(rigOf(d)).join(',') : 'absent');
    say(
      'RN07_A_CONSTRAINT_THAT_FOLLOWS_A_BONE_BRINGS_ITS_DETACHED_RULE_AND_NOTHING_ELSE_OF_RIG_JSON_MOVES',
      s8.e === null &&
        rb8 === null &&
        rigOf(input).invariants === undefined &&
        JSON.stringify(inv8) === JSON.stringify(rigOf(direct8).invariants) &&
        JSON.stringify((inv8 as { detached?: Array<{ bone: string; notUnder: string }> } | undefined)?.detached?.map((r) => [r.bone, r.notUnder])) === '[["body","tail2"]]' &&
        readFileSync(join(s8.out, 'rig.json'), 'utf8') === readFileSync(join(direct8, 'rig.json'), 'utf8') &&
        JSON.stringify(prov8?.changed.added) === '["follow"]' &&
        retuneMoves(input, s8.out).length === 0 &&
        first(full8) === 'RETUNE_CHECK_HELD check bar seam' &&
        !existsSync(full8.out),
      `${codes(s8.e)}; input invariants ${JSON.stringify(rigOf(input).invariants ?? null)}, revision ${JSON.stringify(inv8 ?? null).slice(0, 160)}; keys ${keys8(s8.out)} (rig --config: ${keys8(direct8)}); revision rig.json equals rig --config's: ${s8.e === null && rb8 === null && readFileSync(join(s8.out, 'rig.json'), 'utf8') === readFileSync(join(direct8, 'rig.json'), 'utf8')}; added ${JSON.stringify(prov8?.changed.added ?? null)}; reading the world rotation: ${full8.e?.problems.map(problemLine).join(' | ').slice(0, 220) ?? 'written'}`,
      'invariants.detached is derived from the constraints (rig.ts detachedRules), so it is spliced with them; where the config reproduces every attachment, the spliced rig.json is the rebuild\'s byte for byte — the key order of a key the input did not have is the rig stage\'s; and a constraint that fails a bar the input met is refused by check, with nothing written',
    );

    // RN08 — the flags.
    const unknown7 = runCli(['retune', '--rig', input, '--config', damping, '--parts', fx.parts, '--out', join(root, 'usage'), '--part', 'strip']);
    const noOut7 = runCli(['retune', '--rig', input, '--config', damping, '--parts', fx.parts]);
    say(
      'RN08_RETUNE_WITHOUT_OUT_OR_WITH_A_FLAG_IT_DOES_NOT_TAKE_IS_A_USAGE_ERROR',
      noOut7.status === 2 && noOut7.out.includes('USAGE: retune needs --out <value>') && unknown7.status === 2 && unknown7.out.includes('retune does not take "--part"; it takes --rig, --config, --parts, --out, --requirements, --idle-keys, --page-edges, --pack-shape, --page-size') && !existsSync(join(root, 'usage')),
      `${noOut7.out.split('\n')[0].trim()} | ${unknown7.out.split('\n')[0].trim()}`,
      'a retune names no part: what it replaces is the config\'s constraints and idle, so --part (remesh\'s) is not a flag it takes',
    );

    // RN09 — issue #541's bar, two-sided: a retune's retune.json against a separate `check` on the same trees, by CLI —
    // RN01's (its cloth line CLEAR on both sides), and one whose physics constraint moves from tail1 to body, which no
    // idle key drives (on x and y: body has no length, so rigc's A23 refuses a rotate), so the revision's cloth line is a
    // WARN where the input's is CLEAR.
    const check9 = (rig: string, name: string): { status: number; out: string; fig: unknown } => {
      const o = join(root, `check-${name}`);
      const run = runCli(['check', '--rig', rig, '--parts', fx.parts, '--out', o]);
      return { ...run, fig: readJsonFile(join(o, 'check.json')) };
    };
    const rev9 = check9(out1, 'rn09-revision');
    const in9 = check9(input, 'rn09-input');
    const side9 = prov1?.check.revision;
    const driftRev9 = side9 === undefined ? ['no retune.json'] : checkSideDrift(side9, rev9.out, rev9.fig);
    const driftIn9 = prov1 === null ? ['no retune.json'] : checkSideDrift(prov1.check.input, in9.out, in9.fig);
    const warn9 = stage('warn', variant('warn', (c) => (c.constraints = [{ name: 'body_physics', type: 'physics', bone: 'body', x: 1, y: 1, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, mix: 1 }])));
    const warnProv9 = warn9.r === null ? null : (warn9.r as RetuneResult).provenance;
    const warnRun9 = check9(warn9.out, 'rn09-warn');
    const warnSide9 = warnProv9?.check.revision;
    const driftWarn9 = warnSide9 === undefined ? ['no retune.json'] : checkSideDrift(warnSide9, warnRun9.out, warnRun9.fig);
    const keys9 = existsSync(join(out1, RETUNE_FILE)) ? (JSON.parse(readFileSync(join(out1, RETUNE_FILE), 'utf8')) as { check: { input: Obj; revision: Obj } }).check : null;
    const order9 = 'pass,measured,not_met,skipped,physics,line,status';
    // The mutants, on the WARN revision: a side that leaves the warning lines out of its statuses, and one whose line is
    // composed a second way, off the five fields the hold reads.
    const warningLines: string[] = [MOTION_SEAM_LINE, CLOTH_LINE, PHYSICS_CONTRIBUTES_LINE];
    const dropped9 = warnSide9 === undefined ? [] : checkSideDrift({ ...warnSide9, status: Object.fromEntries(Object.entries(warnSide9.status).filter(([k]) => !warningLines.includes(k))) }, warnRun9.out, warnRun9.fig);
    const twice9 = warnSide9 === undefined ? [] : checkSideDrift({ ...warnSide9, line: `check: ${warnSide9.pass ? 'PASS' : 'FAIL'}; ${warnSide9.measured.length} of ${warnSide9.measured.length + warnSide9.skipped.length} bar(s) measured, ${warnSide9.skipped.length} skipped` }, warnRun9.out, warnRun9.fig);
    const statusText9 = (side: CheckSide | undefined): string => (side === undefined ? 'none' : Object.entries(side.status).map(([k, st]) => `${k} ${st}`).join(', '));
    say(
      'RN09_RETUNE_JSON_CARRIES_THE_CHECK_LINE_AND_EVERY_BLOCKS_STATUS_A_SEPARATE_CHECK_ON_THE_SAME_TREE_REPORTS',
      rev9.status === 0 &&
        in9.status === 0 &&
        driftRev9.length === 0 &&
        driftIn9.length === 0 &&
        side9?.status[CLOTH_LINE] === 'CLEAR' &&
        side9.status[PHYSICS_CONTRIBUTES_LINE] === 'CLEAR' &&
        side9.status.RECOMPOSITE_HOLES === 'SKIP' &&
        warn9.e === null &&
        warnRun9.status === 0 &&
        driftWarn9.length === 0 &&
        warnProv9?.check.input.status[CLOTH_LINE] === 'CLEAR' &&
        warnSide9?.status[CLOTH_LINE] === 'WARN' &&
        warnSide9.status[PHYSICS_CONTRIBUTES_LINE] === 'WARN' &&
        warnSide9.line.endsWith(`warning(s) (${CLOTH_LINE}, ${PHYSICS_CONTRIBUTES_LINE}, not a bar)`) &&
        !warnSide9.line.includes('; 0 warning(s)') &&
        Object.keys(keys9?.input ?? {}).join() === order9 &&
        Object.keys(keys9?.revision ?? {}).join() === order9 &&
        JSON.stringify(dropped9) === JSON.stringify([`status ${CLOTH_LINE}: carried absent, check.json WARN`, `status ${PHYSICS_CONTRIBUTES_LINE}: carried absent, check.json WARN`]) &&
        twice9.length === 1 &&
        twice9[0].startsWith('line: first difference at character '),
      `RN01's revision: check exit ${rev9.status}, carried ${JSON.stringify(side9?.line ?? null)}, ${driftRev9.length} difference(s)${driftRev9.length === 0 ? '' : `: ${driftRev9.join(' | ')}`}; statuses ${statusText9(side9)}; its input: check exit ${in9.status}, ${driftIn9.length} difference(s)${driftIn9.length === 0 ? '' : `: ${driftIn9.join(' | ')}`}; key order ${Object.keys(keys9?.revision ?? {}).join(',')}; physics moved to body: retune ${codes(warn9.e)} (input ${warnProv9?.check.input.status[CLOTH_LINE] ?? 'none'}, revision ${warnSide9?.status[CLOTH_LINE] ?? 'none'}), check exit ${warnRun9.status}, carried ${JSON.stringify(warnSide9?.line ?? null)}, ${driftWarn9.length} difference(s)${driftWarn9.length === 0 ? '' : `: ${driftWarn9.join(' | ')}`}; warning statuses dropped: ${dropped9.join(' | ') || 'not caught'}; line composed off the five fields: ${twice9.join(' | ') || 'not caught'}`,
      'issue #541: the retune\'s check block carries check\'s last line as check prints it (one composer, src/check.ts checkSummaryLine) and every block\'s status as check.json writes it, on both sides, so a consumer binds them to the revision by its hash rows instead of running check again; a revision whose cloth line is a WARN against the input\'s CLEAR is written, a warning never being a hold; a side without the warning lines, or a line composed a second way, is named by the key or the character where it parts',
    );

    // ---- issue #617: the recorded input check, through retune ----
    // RN10 — the positive control, through the CLI: RN01's request with --record-input-check, then with that record as
    // --input-check: RN01's files apart from the recorded-check hash row byte for byte, the record beside them, the line in place of every [check-input] line.
    const retuneArgs = ['retune', '--rig', input, '--config', damping, '--parts', fx.parts];
    const rec10 = join(root, 'rec10');
    const runRec10 = runCli([...retuneArgs, '--out', rec10, '--record-input-check']);
    const record10 = join(rec10, INPUT_CHECK_FILE);
    const reuse10 = join(root, 'reuse10');
    const runReuse10 = runCli([...retuneArgs, '--out', reuse10, '--input-check', record10]);
    const filesUnder = (d: string): number => (existsSync(d) ? treeDigest(d).split('\n').length : 0);
    const rows10 = filesUnder(input) + 1 + filesUnder(join(fx.parts, 'parts'));
    const line10 = `  check-input: not run — ${record10} (${INPUT_CHECK_SPEC}) is bound to this input by ${rows10} sha256 row(s) (rig ${filesUnder(input)}, parts ${rows10 - filesUnder(input)}, requirements 0)`;
    const withoutRecord = (d: string): string => {
      const doc = readJsonFile(join(d, RETUNE_FILE)) as { revision: Array<{ path: string }> } | null;
      if (doc === null) return 'absent';
      doc.revision = doc.revision.filter((row) => row.path !== INPUT_CHECK_FILE);
      const hash = createHash('sha256').update(rigJsonText(doc)).digest('hex');
      return treeDigest(d).split('\n').filter((l) => !l.startsWith(`${INPUT_CHECK_FILE} `)).map((l) => l.startsWith(`${RETUNE_FILE} `) ? `${RETUNE_FILE} ${hash}` : l).join('\n');
    };
    const rec10Json = readJsonFile(record10) as { check?: unknown } | null;
    say(
      'RN10_A_RECORDED_INPUT_CHECK_BOUND_TO_THE_INPUT_IS_REUSED_AND_THE_REVISION_IS_THE_ONE_A_MEASURED_RUN_WRITES',
      runRec10.status === 0 &&
        withoutRecord(rec10) === treeDigest(out1) && revisionRowsAgree(rec10, RETUNE_FILE, input) &&
        JSON.stringify(rec10Json?.check) === JSON.stringify(prov1?.check.input) &&
        runReuse10.status === 0 &&
        treeDigest(reuse10) === treeDigest(out1) &&
        runReuse10.out.includes(line10) &&
        !runReuse10.out.includes('[check-input]') &&
        runReuse10.out.includes('[check-revision]') &&
        !run1.out.includes('check-input: not run') &&
        !run1.out.includes(INPUT_CHECK_FILE) &&
        treeDigest(input) === inputDigest,
      `record run: exit ${runRec10.status}, RN01's files apart from the recorded-check hash row ${withoutRecord(rec10) === treeDigest(out1) ? 'byte for byte' : 'NOT byte for byte'}; reuse run: exit ${runReuse10.status}, the line ${runReuse10.out.includes(line10) ? 'printed' : `NOT printed (wanted ${JSON.stringify(line10)})`}, ${runReuse10.out.split('\n').filter((l) => l.startsWith('[check-input]')).length} [check-input] line(s), files ${treeDigest(reuse10) === treeDigest(out1) ? "RN01's byte for byte" : "NOT RN01's"}`,
      'issue #617 bars 3 and 4: retune reads and writes the record as remesh does, and without either flag prints and writes what it did before',
    );

    // RN11 — refused by name under retune's own codes, before the rebuild, nothing written: another page-edges mode, a
    // requirements file the record was not measured with, and a path that is no record.
    const u11 = join(root, 'out11');
    const recorded10 = JSON.parse(readFileSync(record10, 'utf8')) as { options: { page_edges: string } };
    const otherEdges = recorded10.options.page_edges === 'free' ? 'pot' : 'free';
    const edges11 = runCli([...retuneArgs, '--out', u11, '--input-check', record10, '--page-edges', otherEdges]);
    const reqs11 = join(root, 'reqs11.json');
    writeFileSync(reqs11, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [] })}\n`);
    const reqRun11 = runCli([...retuneArgs, '--out', u11, '--input-check', record10, '--requirements', reqs11]);
    const missing11 = join(root, 'no-record.json');
    const file11 = runCli([...retuneArgs, '--out', u11, '--input-check', missing11]);
    const fails = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'RN11_A_RECORD_OF_ANOTHER_PACK_MODE_OR_REQUIREMENTS_AND_A_PATH_THAT_IS_NO_RECORD_ARE_REFUSED_UNDER_RETUNES_CODES',
      edges11.status === 1 &&
        fails(edges11.out).length === 1 &&
        fails(edges11.out)[0].startsWith(`  FAIL  RETUNE_INPUT_CHECK_BOUND: ${record10} options.page_edges — is "${recorded10.options.page_edges}"; this run's input requires "${otherEdges}"`) &&
        reqRun11.status === 1 &&
        fails(reqRun11.out).length === 1 &&
        fails(reqRun11.out)[0].startsWith(`  FAIL  RETUNE_INPUT_CHECK_BOUND: ${record10} options.requirements — is null; `) &&
        file11.status === 1 &&
        fails(file11.out).length === 1 &&
        fails(file11.out)[0].startsWith(`  FAIL  RETUNE_INPUT_CHECK_FILE: ${missing11} — no such file; `) &&
        [edges11, reqRun11, file11].every((r) => !r.out.includes('rebuild')) &&
        !existsSync(u11),
      [edges11, reqRun11, file11].map((r) => `exit ${r.status} ${fails(r.out).map((l) => l.trim().slice(0, 200)).join(' / ')}`).join(' | '),
      'issue #617 bars 2 and 3: retune binds the record as remesh does and names its refusals as its own',
    );

    // RN12 — one record format for both commands: RN10's record, written by retune, reused by a remesh of the same input
    // (the strip re-fitted on remesh's grid request), and --input-check twice is retune's usage error.
    const grid12 = join(root, 'grid12.json');
    writeFileSync(grid12, `${JSON.stringify(REMESH_GRID_REQUEST)}\n`);
    const out12 = join(root, 'out12-remesh');
    const log12: string[] = [];
    const recordedVersion = (JSON.parse(readFileSync(record10, 'utf8')) as { versions: { parts: string } }).versions.parts;
    const e12 = refusals(() => remeshStage({ rig: input, config: fx.config, parts: fx.parts, part: 'strip', mesh: grid12, out: out12, inputCheck: record10 }, runner, rigc, { parts: recordedVersion, rigc: 'selftest' }, join(root, 'scratch12'), (l) => log12.push(l)));
    const remesh12 = readJsonFile(join(out12, PROVENANCE_FILE)) as RemeshProvenance | null;
    const twice12 = runCli([...retuneArgs, '--out', join(root, 'usage12'), '--input-check', record10, '--input-check', record10]);
    say(
      'RN12_A_RECORD_RETUNE_WROTE_SERVES_A_REMESH_OF_THE_SAME_INPUT_AND_THE_FLAG_TWICE_IS_A_USAGE_ERROR',
      e12 === null &&
        log12.some((l) => l.startsWith(`  check-input: not run — ${record10} (${INPUT_CHECK_SPEC}) is bound to this input by ${rows10} sha256 row(s)`)) &&
        !log12.some((l) => l.startsWith('[check-input]')) &&
        JSON.stringify(remesh12?.check.input) === JSON.stringify(rec10Json?.check) &&
        twice12.status === 2 &&
        twice12.out.includes('USAGE: --input-check is given twice') &&
        !existsSync(join(root, 'usage12')),
      `remesh with retune's record: ${e12 === null ? 'written' : e12.problems.map(problemLine).join(' | ').slice(0, 300)}, ${log12.filter((l) => l.startsWith('[check-input]')).length} [check-input] line(s), check.input ${JSON.stringify(remesh12?.check.input) === JSON.stringify(rec10Json?.check) ? 'the record\'s' : 'NOT the record\'s'}; twice: exit ${twice12.status} ${twice12.out.split('\n')[0].trim()}`,
      'issue #617: the input check both commands run is one call over the same files, so its record is one format and one binding',
    );

    // RN13 — RM33 under retune: motion.json gains a trailing newline between the first snapshot and check-input.
    const input13 = join(root, 'input13');
    cpSync(input, input13, { recursive: true });
    const motion13 = join(input13, 'motion.json');
    const before13 = readFileSync(motion13);
    const after13 = Buffer.concat([before13, Buffer.from('\n')]);
    const out13 = join(root, 'out13');
    const e13 = refusals(() => retuneStage({ rig: input13, config: damping, parts: fx.parts, out: out13, recordInputCheck: true }, runner, rigc, versions, join(root, 'scratch13'), () => {}, { beforeInputCheck: () => writeFileSync(motion13, after13) }));
    const sha13 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    const want13 = `RETUNE_INPUT_CHECK_MOVED ${join(resolve(input13), 'motion.json')} — was ${before13.length} bytes sha256 ${sha13(before13)} when the input was first hashed and is ${after13.length} bytes sha256 ${sha13(after13)} after check-input read it`;
    const got13 = e13?.problems.map((p) => `${p.code} ${p.object} — ${p.detail}`) ?? [];
    say(
      'RN13_A_FILE_THAT_MOVES_BETWEEN_THE_FIRST_SNAPSHOT_AND_CHECK_INPUT_IS_REFUSED_UNDER_RETUNES_CODE',
      got13.length === 1 && got13[0].startsWith(want13) && !existsSync(out13) && treeDigest(input) === inputDigest,
      `${got13.map((l) => l.slice(0, 260)).join(' | ') || 'written'}; ${existsSync(out13) ? 'WRITTEN' : 'nothing written'}`,
      'issue #617 (review P2): retune brackets the check with the same two snapshots',
    );
    runRetuneGateCopyChecks(join(root, 'gate-1256'), (name, ok, detail) =>
      say(name, ok, detail, 'issue #1256: retune shares textsOf/pngsOf with remesh; nested files in --rig are preserved byte-for-byte without ENOENT'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}

export function runRetuneSuite(deps: RetuneSuiteDependencies): number {
  return runRetuneCases(deps, retuneMoves.bind(undefined, deps.revisionArchiveMoves, deps.treeDigest));
}
