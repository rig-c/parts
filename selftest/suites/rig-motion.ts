import { RUN_STAMP_FILE } from '../../src/runstamp.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { rigStage } from '../../src/build.ts';
import {
  besideIdleLine, DEFAULT_PACK_MODE, DEFAULT_PAGE_EDGES, FOLD_LINE, type FrameSet, GATE_PROFILE,
  GEOMETRY_FILE, packedBuildArgs, readFrameSet, type RigcRunner,
} from '../../src/check.ts';
import { blinkFigures, frameBox } from '../../src/instruments.ts';
import { CONTROL_SUFFIX } from '../../src/motion.ts';
import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type PartsFile } from '../../src/parts.ts';
import { type Raster } from '../../src/raster/index.ts';
import {
  constraintConfig, LASH_CREASE, LASH_RIG, lashConfig, lashImages, lashParts, rigConfig, rigImages,
  rigParts, SCENE_TARGET,
} from '../../fixtures/rig.ts';
import { DEFAULT_IDLE_KEYS, IDLE_DRIVES_MESHES_WHY, type RegionAttachment, rigJsonText } from '../../src/rig.ts';
import type { GeometryBone, RigSuiteDependencies } from '../../selftest.ts';

/**
 * Issue #183: `config.motion.animations_from` names a file of rig-c motion-spec
 * animations, written into `motion.json` beside the idle as read. The fixture
 * rig's `body` is a declared bone the idle does not key, so an animation
 * turning it is one rigc can build; `tail` is a bone no config declares.
 */
export function runAnimationsFromCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, codes, lastLines, POSE_BAR, refusals, rigCfg, runCli, suiteRigc, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'lastLines' | 'POSE_BAR' | 'refusals' | 'rigCfg' | 'runCli' | 'suiteRigc'
    | 'temp' | 'writeRigFixture'
  >,
): void {
  const dir = temp('animations-from');
  try {
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'shut' }, { t: 0.5, v: [6] }, { t: 1, v: [0] }] }] };
    const fixture = (name: string, animations: Record<string, unknown> | null): { config: string; parts: string; out: string } => {
      const c = rigConfig();
      if (animations !== null) (c.motion as Record<string, unknown>).animations_from = 'anims/extra.json';
      const f = writeRigFixture(join(dir, name), c);
      if (animations !== null) {
        mkdirSync(join(dir, name, 'anims'), { recursive: true });
        writeFileSync(join(dir, name, 'anims', 'extra.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations }, null, 2)}\n`);
      }
      return { ...f, out: join(dir, name, 'out') };
    };
    const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : 'absent');

    // RG72 — absent writes the idle's motion byte for byte; present changes motion.json alone, and only by the animations after the idle.
    const green: RigcRunner = () => ({ status: 0, out: '' });
    const scratch = join(dir, 'scratch');
    const absent = fixture('absent', null);
    const present = fixture('present', { nod, wink: { duration: 0.5, tracks: [] } });
    const absentLog: string[] = [];
    rigStage({ config: absent.config, parts: absent.parts, out: absent.out }, green, scratch, line => absentLog.push(line));
    rigStage({ config: present.config, parts: present.parts, out: present.out }, green, scratch, () => {});
    const idleOnly = rigJsonText(buildRig(rigCfg(), rigParts(), rigImages(), undefined, DEFAULT_IDLE_KEYS).motion);
    const absentSame = read(join(absent.out, 'motion.json')) === idleOnly;
    const othersSame = ['rig.json', 'mesh_report.json'].every((f) => read(join(absent.out, f)) === read(join(present.out, f)));
    const written = JSON.parse(read(join(present.out, 'motion.json'))) as { animations: Record<string, unknown> } & Record<string, unknown>;
    const idleParsed = JSON.parse(idleOnly) as { animations: Record<string, unknown> } & Record<string, unknown>;
    const { animations: wa, ...wrest } = written;
    const { animations: ia, ...irest } = idleParsed;
    const merged = Object.keys(wa).join() === 'idle,nod,wink' && JSON.stringify(wa.idle) === JSON.stringify(ia.idle) && JSON.stringify(wa.nod) === JSON.stringify(nod) && JSON.stringify(wrest) === JSON.stringify(irest);
    const presentDiffers = read(join(present.out, 'motion.json')) !== idleOnly;
    say(
      'RG72_NO_ANIMATIONS_FROM_WRITES_THE_IDLE_BYTE_FOR_BYTE_AND_A_FILE_ADDS_ITS_ANIMATIONS_AFTER_IT_AS_WRITTEN',
      absentSame && othersSame && merged && presentDiffers,
      `absent: motion.json ${absentSame ? 'byte-identical to' : 'DIFFERS from'} buildRig's own idle motion; present (nod, wink): rig.json and mesh_report.json ${othersSame ? 'byte-identical to absent' : 'DIFFER'}, motion.json ${presentDiffers ? 'differs' : 'IDENTICAL, so the merge wrote nothing'}, animations ${Object.keys(wa).join(', ')}, idle ${JSON.stringify(wa.idle) === JSON.stringify(ia.idle) ? 'unchanged' : 'CHANGED'}, nod ${JSON.stringify(wa.nod) === JSON.stringify(nod) ? 'as written' : 'CHANGED'}, every other key ${JSON.stringify(wrest) === JSON.stringify(irest) ? 'unchanged' : 'CHANGED'}`,
      'issue #183: a config that names no file writes what it wrote before the field existed, so no build changes; a file adds its animations after the idle and touches nothing else — the gate, not this package, judges them',
    );

    // RG73 — through rigc: the merged animation builds green; one keying a bone the rig lacks is rigc's refusal, and nothing is written.
    const gated = fixture('gated', { nod });
    const ok = runCli(['rig', '--config', gated.config, '--parts', gated.parts, '--out', gated.out]);
    const okAnims = Object.keys((JSON.parse(read(join(gated.out, 'motion.json')) === 'absent' ? '{"animations":{}}' : read(join(gated.out, 'motion.json'))) as { animations: Record<string, unknown> }).animations).join();
    const beside = ok.out.split('\n').find((l) => l.includes('animations beside the idle')) ?? 'no line';
    const stray = fixture('stray', { nod: { ...nod, tracks: [{ ...nod.tracks[0], bone: 'tail' }] } });
    const red = runCli(['rig', '--config', stray.config, '--parts', stray.parts, '--out', stray.out]);
    const redLine = red.out.split('\n').find((l) => l.includes('RIG_RIGC_GREEN')) ?? 'no RIG_RIGC_GREEN line';
    say(
      'RG73_A_MERGED_ANIMATION_GATES_GREEN_THROUGH_RIGC_AND_ONE_ON_A_BONE_THE_RIG_LACKS_IS_RIGCS_REFUSAL',
      ok.status === 0 && okAnims === 'idle,nod' && beside.trim().endsWith(': nod') &&
        red.status !== 0 && redLine.includes('"tail"') && !existsSync(join(stray.out, 'motion.json')),
      `nod on body -> rig exit ${ok.status}, motion.json animations ${okAnims || 'none'}; "${beside.trim().replace(dir, '<dir>')}"; planted, nod on "tail" -> exit ${red.status}, ${redLine.trim().slice(0, 240)}…; motion.json written: ${existsSync(join(stray.out, 'motion.json'))}`,
      'issue #183: the merge is not a bypass — the animations go through the one gate the idle goes through, so a key on a bone the rig does not have is refused in rigc\'s words and emit-only-after-green holds',
    );
    const notice = '  Side clips have not been measured for texture stretch. Run rig-parts check --clip-stretch <scene.json> to measure them.';
    const tail = lastLines(ok.out, 2);
    const wrote = `rig-parts rig: wrote ${join(gated.out, 'rig.json')}, motion.json, mesh_report.json and ${rigImages().size} image(s) under ${join(gated.out, 'images')}`;
    say('RG1623_SIDE_CLIP_NOTICE_IS_ON_GREEN_RIG_IMMEDIATELY_BEFORE_THE_EXISTING_WROTE_LINE',
      ok.status === 0 && tail[0] === notice && tail[1] === wrote && ok.out.split('\n').filter(line => line === notice).length === 1 &&
        !absentLog.includes(notice) && red.status === 1 && !red.out.includes(notice),
      `clips exit ${ok.status}, final lines ${JSON.stringify(tail)}; no clips notice ${absentLog.includes(notice)}; refused exit ${red.status}, notice ${red.out.includes(notice)}`,
      'issue #1623: the existing producer line stays terminal, with a single preceding notice when side clips were written');

    const sliderNotice = '  Slider dial ranges have not been measured for texture stretch. Run rig-parts check on this rig or rig-parts check --clip-stretch <scene.json>.';
    const dial = writeRigFixture(join(dir, 'dial-notice'), constraintConfig([
      { type: 'slider', name: 'idle_dial', animation: 'idle', bone: SCENE_TARGET.name, property: 'rotate', local: true, from: 0, max: 12 },
    ]));
    const dialInput = { ...dial, out: join(dir, 'dial-notice', 'out') };
    const dialLog: string[] = [];
    rigStage(dialInput, green, scratch, line => dialLog.push(line));
    const refusedDialLog: string[] = [];
    const refusedDial = refusals(() => rigStage({ ...dialInput, out: join(dir, 'dial-notice', 'refused') },
      () => ({ status: 1, out: '  FAIL  CORE_PLANT: test gate refusal' }), scratch, line => refusedDialLog.push(line)));
    say('RG1627_ONLY_A_GREEN_RIG_WITH_A_SLIDER_PRINTS_THE_DIAL_NOTICE',
      dialLog.at(-2) === sliderNotice && dialLog.at(-1)?.startsWith('rig-parts rig: wrote ') === true &&
        dialLog.filter(line => line === sliderNotice).length === 1 && !dialLog.includes(notice) &&
        !absentLog.includes(sliderNotice) && !ok.out.includes(sliderNotice) &&
        refusedDial?.problems.some(({ code }) => code === 'RIG_RIGC_GREEN') === true && !refusedDialLog.includes(sliderNotice),
      `green slider tail ${JSON.stringify(dialLog.slice(-2))}; plain and side-only notice ${absentLog.includes(sliderNotice) || ok.out.includes(sliderNotice)}; refused slider ${codes(refusedDial)}`,
      'issue #1627: a slider declaration triggers the notice on the emitting route even when it binds the idle');

    // RG74 — check names the others on one line, which says the fold bar reads them and every other bar the idle; a rig of the idle alone prints no such line.
    const chk = runCli(['check', '--rig', gated.out, '--parts', gated.parts, '--out', join(dir, 'gated', 'check')]);
    const lines = chk.out.split('\n');
    const besideLines = lines.filter((l) => l.trim().startsWith('beside the idle:'));
    const loopLine = lines.find((l) => l.trim().startsWith('loop:'))?.trim() ?? 'no loop line';
    const none = besideIdleLine([]);
    // rigc's own count of the skeleton it built from the packed pages: the idle and nod.
    const built = lines.filter((l) => l.includes(' animations=2 '));
    say(
      'RG74_CHECK_NAMES_THE_ANIMATIONS_BESIDE_THE_IDLE_ON_ONE_LINE_AND_WHICH_BAR_READS_THEM',
      besideLines.length === 1 && besideLines[0].includes('1 animation(s), nod') && besideLines[0].includes(`${FOLD_LINE} reads each for folds, every other bar here reads the idle`) && loopLine.startsWith('loop: idle ') && built.length > 0 && none === null,
      `check on the rig with nod -> exit ${chk.status}; ${besideLines.length} beside line(s): "${besideLines[0]?.trim() ?? ''}"; ${loopLine}; rigc's gate lines naming animations=2: ${built.length}; planted, no animation beside the idle -> ${none === null ? 'no line' : `"${none}"`}`,
      'issue #183: every bar but one reads the idle (the loop, the seam, the frames rigc renders with --animation idle); the others were built and gated, which the gate line says, and since issue #320 read for folds (CK243), and the line says which bar reads them rather than leaving a reader to infer it',
    );

    // RG75 — a file the loader refuses stops the rig stage before rigc runs, and nothing is written.
    const idled = fixture('idled', { idle: { duration: 1, tracks: [] } });
    const refused = runCli(['rig', '--config', idled.config, '--parts', idled.parts, '--out', idled.out]);
    const fail = refused.out.split('\n').filter((l) => l.includes('FAIL'));
    say(
      'RG75_A_FILE_THE_LOADER_REFUSES_STOPS_RIG_BEFORE_RIGC_AND_WRITES_NOTHING',
      refused.status !== 0 && fail.length === 1 && fail[0].includes('CONFIG_ANIMATION_NAME_FREE') && !refused.out.includes('rigc build') && !existsSync(idled.out),
      `an animation named idle -> exit ${refused.status}, ${fail.length} FAIL line(s): ${fail[0]?.trim().replace(dir, '<dir>').slice(0, 200) ?? 'none'}; rigc ran: ${refused.out.includes('rigc build')}; --out exists: ${existsSync(idled.out)}`,
      'issue #183: the idle is the config\'s, so a second one would replace it or be replaced without a word; the loader refuses it before anything runs',
    );

    // RG99 — issue #317: the sign the recipe states, read off rigc's posed geometry. By hand (fixtures/rig.ts): `hem0`
    // at world (-6, 26) with `hem1` 8 along its unturned x axis, at (2, 26); `eye` at (-3, 12) under the unturned
    // `body`. A `rotate` key of +90 on `hem0` turns that (8, 0) counter-clockwise in y-up space to (0, 8), so `hem1`
    // poses at (-6, 34) — up and to the left on the image; -90 puts it at (-6, 18), down and to the left, the planted
    // sign that must land elsewhere. A `translatey` key of +2 on `eye` moves it to (-3, 14): up, in its parent's axes.
    const signs = fixture('signs', {
      sign_plus: { duration: 0, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [90] }] }] },
      sign_minus: { duration: 0, tracks: [{ bone: 'hem0', property: 'rotate', keys: [{ t: 0, v: [-90] }] }] },
      sign_up: { duration: 0, tracks: [{ bone: 'eye', property: 'translatey', keys: [{ t: 0, v: [2] }] }] },
    });
    const signRig = runCli(['rig', '--config', signs.config, '--parts', signs.parts, '--out', signs.out]);
    const rigc = suiteRigc();
    const signBuild = signRig.status === 0 ? spawnSync(rigc, ['build', '--rig', join(signs.out, 'rig.json'), '--motion', join(signs.out, 'motion.json'), '--out', join(dir, 'signs', 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 }).status : null;
    const posed = (animation: string, bone: string): [number, number] | string => {
      if (signBuild !== 0) return `not built (rig exit ${signRig.status}, rigc build exit ${signBuild})`;
      const out = join(dir, 'signs', `render-${animation}`);
      const r = spawnSync(rigc, ['render', '--candidate', join(dir, 'signs', 'build'), '--animation', animation, '--geometry', '--out', out], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const at = join(out, animation, GEOMETRY_FILE);
      if (r.status !== 0 || !existsSync(at)) return `rigc render exit ${r.status}`;
      const b = (JSON.parse(readFileSync(at, 'utf8')) as { frames: Array<{ bones: GeometryBone[] }> }).frames[0]?.bones.find((x) => x.name === bone);
      return b === undefined ? `no bone ${bone} in frame 0` : [b.worldX, b.worldY];
    };
    const near = (got: [number, number] | string, want: [number, number]): boolean => typeof got !== 'string' && Math.abs(got[0] - want[0]) <= POSE_BAR && Math.abs(got[1] - want[1]) <= POSE_BAR;
    const shown = (got: [number, number] | string): string => (typeof got === 'string' ? got : `(${got[0].toFixed(4)}, ${got[1].toFixed(4)})`);
    const plus = posed('sign_plus', 'hem1');
    const minus = posed('sign_minus', 'hem1');
    const up = posed('sign_up', 'eye');
    say(
      'RG99_A_POSITIVE_ROTATE_TURNS_COUNTER_CLOCKWISE_Y_UP_AND_A_POSITIVE_TRANSLATEY_RAISES',
      near(plus, [-6, 34]) && near(minus, [-6, 18]) && near(up, [-3, 14]),
      `hem1 under hem0 rotate +90 -> ${shown(plus)} (by hand (-6, 34)); planted, -90 -> ${shown(minus)} (by hand (-6, 18)); eye under translatey +2 -> ${shown(up)} (by hand (-3, 14)); world units, y up, bar ${POSE_BAR}`,
      "issue #317: the named-animation recipe states that a rotate key turns a bone counter-clockwise in the rig's y-up space and that translatey is y up in the parent's axes; this holds the statement to rigc's own poser, and the opposite sign lands a link's length away",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * `rig --idle-keys ctl|direct` (rig-parts #13). `ctl` is the default and
 * writes what the stage always wrote; `direct` keys the mesh-driving bones in
 * place and declares `invariants.idleDrivesMeshes`, which rigc 1.3.0's A15
 * reads. The static counts are derived from the ctl build rather than typed:
 * the fixture's chain `hem` (two links) is keyed and weighted to by `cloth`,
 * so exactly those two bones get a control.
 */
export function runIdleKeysCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, filesUnder, rigCfg, runCli, suiteRigc, temp, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'filesUnder' | 'rigCfg' | 'runCli' | 'suiteRigc' | 'temp' | 'writeRigFixture'
  >,
): void {
  const a = buildRig(rigCfg(), rigParts(), rigImages());
  const b = buildRig(rigCfg(), rigParts(), rigImages(), undefined, 'direct');
  const strip = (n: string): string => (n.endsWith(CONTROL_SUFFIX) ? n.slice(0, -CONTROL_SUFFIX.length) : n);
  const aNames = a.rig.bones.map((x) => x.name);
  const bNames = b.rig.bones.map((x) => x.name);
  const keysOf = (m: typeof a.motion, rename: (n: string) => string): string =>
    JSON.stringify({ groups: Object.fromEntries(Object.entries(m.groups).map(([g, ms]) => [g, ms.map(rename)])), tracks: m.animations.idle.tracks.map((t) => ({ ...t, ...(t.bone === undefined ? {} : { bone: rename(t.bone) }) })) });
  const sameKeys = keysOf(a.motion, strip) === keysOf(b.motion, (n) => n);
  const sameSkins = JSON.stringify(a.rig.skins) === JSON.stringify(b.rig.skins) && JSON.stringify(a.rig.slots) === JSON.stringify(b.rig.slots);
  const aKeys = a.motion.animations.idle.tracks.reduce((n, t) => n + t.keys.length, 0);
  const bKeys = b.motion.animations.idle.tracks.reduce((n, t) => n + t.keys.length, 0);
  const lashDirect = buildRig(lashCfg(), lashParts(), lashImages(), undefined, 'direct');
  const lashCtl = buildRig(lashCfg(), lashParts(), lashImages());
  say(
    'RG18_IDLE_KEYS_DIRECT_DROPS_EXACTLY_THE_CONTROLS_AND_MOVES_NO_KEY_OR_VERTEX',
    a.controls.join(',') === a.meshKeyed.join(',') &&
      b.controls.length === 0 &&
      b.meshKeyed.join(',') === a.meshKeyed.join(',') &&
      aNames.length - bNames.length === a.controls.length &&
      aNames.filter((n) => !n.endsWith(CONTROL_SUFFIX)).join(',') === bNames.join(',') &&
      sameSkins &&
      sameKeys &&
      aKeys === bKeys &&
      a.rig.invariants === undefined &&
      b.rig.invariants?.idleDrivesMeshes?.why === IDLE_DRIVES_MESHES_WHY &&
      lashDirect.meshKeyed.length === 0 &&
      lashDirect.rig.invariants === undefined &&
      rigJsonText(lashDirect.rig) === rigJsonText(lashCtl.rig),
    `ctl: ${aNames.length} bones (${a.controls.length} control: ${a.controls.join(', ')}), ${a.motion.animations.idle.tracks.length} track(s), ${aKeys} key(s); direct: ${bNames.length} bones, ${b.motion.animations.idle.tracks.length} track(s), ${bKeys} key(s), mesh-keyed ${b.meshKeyed.join(', ')}; slots and skins ${sameSkins ? 'identical' : 'DIFFERENT'}; keys ${sameKeys ? 'identical once _ctl is stripped' : 'DIFFERENT'}; invariants ctl ${JSON.stringify(a.rig.invariants ?? null)}, direct ${JSON.stringify(b.rig.invariants ?? null)}; a rig whose idle keys no mesh bone (the lash fixture) under direct: ${lashDirect.rig.invariants === undefined ? 'no declaration' : 'DECLARED'}, rig.json ${rigJsonText(lashDirect.rig) === rigJsonText(lashCtl.rig) ? 'identical to ctl' : 'DIFFERENT from ctl'}`,
    "the static-count half of #13: a same-origin control changes the bone count by one per keyed mesh bone and nothing else — no weight offset, no key — which is why the pose is the same; and a declaration is written only when some mesh-driving bone is keyed, because rigc refuses one that switches nothing off",
  );

  const dir = temp('idle-keys');
  try {
    const fx = writeRigFixture(join(dir, 'fx'));
    const run = (keys: string | null, out: string): { status: number; out: string } =>
      runCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(dir, out), ...(keys === null ? [] : ['--idle-keys', keys])]);
    const none = run(null, 'none');
    const ctl = run('ctl', 'ctl');
    const direct = run('direct', 'direct');
    const bogus = run('bones', 'bogus');
    const files = filesUnder(join(dir, 'none')).filter((f) => f !== RUN_STAMP_FILE);
    const ctlSame = files.length > 0 && files.join() === filesUnder(join(dir, 'ctl')).filter((f) => f !== RUN_STAMP_FILE).join() && files.every((f) => readFileSync(join(dir, 'none', f)).equals(readFileSync(join(dir, 'ctl', f))));
    const green = (r: { out: string }): boolean => /rigc build --profile rig-play --pack --page-edges free --pack-shape polygon: exit 0/.test(r.out) && !r.out.includes('rigc validate');
    const skipLine = direct.out.split('\n').find((l) => l.includes('SKIP  A15_IDLE_NO_MESH_BONE_KEYS')) ?? '';
    const directRig = existsSync(join(dir, 'direct', 'rig.json')) ? (JSON.parse(readFileSync(join(dir, 'direct', 'rig.json'), 'utf8')) as { bones: Array<{ name: string }>; invariants?: unknown }) : null;
    // The planted half: the direct rig with its declaration taken out, built
    // by the installed rigc as the stage builds it. A15 must go red, once per
    // keyed mesh bone — the declaration is what keeps direct green, not luck.
    let undeclared = 'not run (no direct rig.json)';
    let undeclaredRed = false;
    if (directRig !== null) {
      const plant = join(dir, 'undeclared');
      mkdirSync(plant, { recursive: true });
      const raw = JSON.parse(readFileSync(join(dir, 'direct', 'rig.json'), 'utf8')) as Record<string, unknown>;
      delete raw.invariants;
      writeFileSync(join(plant, 'rig.json'), JSON.stringify({ ...raw, images: join(dir, 'direct', 'images') }));
      const r = spawnSync(suiteRigc(), ['build', '--rig', join(plant, 'rig.json'), '--motion', join(dir, 'direct', 'motion.json'), '--out', join(plant, 'build'), '--profile', GATE_PROFILE, '--pack', '--page-edges', DEFAULT_PAGE_EDGES], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const fails = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /^ {2}FAIL {2}A15_IDLE_NO_MESH_BONE_KEYS: idle keys bone "/.test(l));
      const distinct = [...new Set(fails)];
      undeclaredRed = r.status !== 0 && distinct.length === a.meshKeyed.length;
      undeclared = `exit ${r.status}, ${distinct.length} distinct A15 FAIL line(s) for ${a.meshKeyed.length} keyed mesh bone(s)`;
    }
    say(
      'RG19_BOTH_IDLE_KEYS_VALUES_BUILD_GREEN_AND_AN_UNKNOWN_ONE_IS_REFUSED_BY_NAME',
      none.status === 0 &&
        ctl.status === 0 &&
        direct.status === 0 &&
        green(ctl) &&
        green(direct) &&
        ctlSame &&
        skipLine.includes(`declared by the rig ("${IDLE_DRIVES_MESHES_WHY}")`) &&
        directRig !== null &&
        directRig.invariants !== undefined &&
        !directRig.bones.some((x) => x.name.endsWith(CONTROL_SUFFIX)) &&
        bogus.status === 2 &&
        bogus.out.includes('FAIL  USAGE: --idle-keys bones; one of ctl, direct is required') &&
        !existsSync(join(dir, 'bogus')) &&
        undeclaredRed,
      `no flag exit ${none.status}; --idle-keys ctl exit ${ctl.status}, ${ctlSame ? `${files.length} file(s) byte-identical to no flag` : 'DIFFERENT from no flag'}; --idle-keys direct exit ${direct.status}, gates ${green(direct) ? 'green' : 'NOT green'}, rigc says "${skipLine.trim().slice(0, 120)}…"; --idle-keys bones -> exit ${bogus.status}, ${(bogus.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}; --out written: ${existsSync(join(dir, 'bogus'))}; the direct rig with invariants.idleDrivesMeshes removed -> ${undeclared}`,
      "the switch's two values both pass rig-c's round trip on the synthetic fixture, the default is the old output byte for byte (so the examples' expected files do not move), and a value the stage does not know is a usage error naming the two it does",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function lashCfg(edit: (c: Record<string, unknown>) => void = () => {}): CharacterConfig {
  const c = lashConfig();
  edit(c);
  return parseConfig(c);
}

function stillOf(c: Record<string, unknown>): Record<string, Record<string, unknown>> {
  return ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).still as Record<string, Record<string, unknown>>;
}

/**
 * The setup pose and the setup pose with the blink held shut, rendered by the
 * installed rigc from a rig directory the rig stage wrote — the same two
 * throwaway animations `check` renders for BLINK_NO_HOLE, at the rig's size.
 */
function stillAndShut(
  rigDir: string,
  dest: string,
  squash: number,
  { suiteRigc }: Pick<RigSuiteDependencies, 'suiteRigc'>,
): { open: FrameSet; shut: FrameSet } | string {
  mkdirSync(dest, { recursive: true });
  const rig = JSON.parse(readFileSync(join(rigDir, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const motion = JSON.parse(readFileSync(join(rigDir, 'motion.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(dest, 'rig.json'), JSON.stringify({ ...rig, images: join(rigDir, 'images') }));
  const hold = (tracks: unknown[]): Record<string, unknown> => ({ duration: 0.1, loop: false, tracks });
  const animations = {
    open: hold([{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }]),
    shut: hold([{ group: 'eyes', property: 'scaley', keys: [{ t: 0, v: [squash] }, { t: 0.1, v: [squash] }] }]),
  };
  writeFileSync(join(dest, 'motion.json'), JSON.stringify({ ...motion, animations }));
  const rigc = suiteRigc();
  const run = (args: string[]): string | null => {
    const r = spawnSync(rigc, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
    return r.status === 0 ? null : `rigc ${args[0]} exit ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  };
  const max = String(Math.max(...LASH_RIG));
  const err =
    run(['build', '--rig', join(dest, 'rig.json'), '--motion', join(dest, 'motion.json'), '--out', join(dest, 'build'), '--profile', 'spine']) ??
    run(['render', '--candidate', join(dest, 'build'), '--animation', 'open', '--fps', '10', '--max', max, '--out', join(dest, 'open')]) ??
    run(['render', '--candidate', join(dest, 'build'), '--animation', 'shut', '--fps', '10', '--max', max, '--out', join(dest, 'shut')]);
  return err ?? { open: readFrameSet(join(dest, 'open')), shut: readFrameSet(join(dest, 'shut')) };
}

/** Pixels of `a` and `b` that differ in any channel, inside `box` when one is given. */
function differingPx(a: Raster, b: Raster, box?: { x0: number; y0: number; x1: number; y1: number }): number {
  const bx = box ?? { x0: 0, y0: 0, x1: a.width, y1: a.height };
  let n = 0;
  for (let y = bx.y0; y < bx.y1; y++) {
    for (let x = bx.x0; x < bx.x1; x++) {
      const i = (y * a.width + x) * 4;
      if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
    }
  }
  return n;
}

/** issue #26: `motion.blink.still` — the loader, the rig stage's cut, and the rendered proof that the rest pose holds and the crease does not squash. */
export function runBlinkStillCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'codes' | 'refusals' | 'runCli' | 'suiteRigc' | 'temp' | 'writeRigFixture'
  >,
): void {
  const { buildRig, codes, refusals, runCli, temp, writeRigFixture } = dependencies;
  const r = buildRig(lashCfg(), lashParts(), lashImages());
  const low = r.rig.skins.default.lash?.lash as RegionAttachment | undefined;
  const up = r.rig.skins.default.lash_still?.lash_still as RegionAttachment | undefined;
  const img = new Map(r.images);
  const lowImg = img.get('lash.png');
  const upImg = img.get('lash_still.png');
  const whole = buildRig(lashCfg((c) => delete ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).still), lashParts(), lashImages());
  // By hand (fixtures/rig.ts): the lash 14,17 16x9 cut at row 20 -> lower rows 20..25 (6 rows), upper 17..19 (3 rows), each padded by 4.
  // Lower centre (14 + 8, 20 + 3) = (22, 23) on eye (22, 27): (0, (64 - 23) - (64 - 27)) = (0, 4).
  // Upper centre (22, 17 + 1.5) = (22, 18.5) on head (24, 40): (-2, (64 - 18.5) - (64 - 40)) = (-2, 21.5).
  say(
    'RG13_A_BLINK_STILL_CUTS_THE_REGION_AT_ITS_ROW_INTO_A_BLINKING_AND_A_STILL_PIECE',
    r.rig.slots.map((sl) => `${sl.name}@${sl.bone}`).join(',') === 'face@head,eyewhite@eye,lash@eye,lash_still@head' &&
      low?.x === 0 &&
      low.y === 4 &&
      up?.x === -2 &&
      up.y === 21.5 &&
      lowImg?.width === 24 &&
      lowImg.height === 14 &&
      upImg?.width === 24 &&
      upImg.height === 11 &&
      JSON.stringify(r.motion) === JSON.stringify(whole.motion) &&
      JSON.stringify(r.rig.bones) === JSON.stringify(whole.rig.bones),
    `slots ${r.rig.slots.map((sl) => `${sl.name}@${sl.bone}`).join(', ')}; lash at ${low?.x},${low?.y} (${lowImg?.width}x${lowImg?.height}), lash_still at ${up?.x},${up?.y} (${upImg?.width}x${upImg?.height}); motion and bones ${JSON.stringify(r.motion) === JSON.stringify(whole.motion) && JSON.stringify(r.rig.bones) === JSON.stringify(whole.rig.bones) ? 'identical to' : 'DIFFERENT from'} the uncut rig's`,
    'the positive control, every figure derived in fixtures/rig.ts: the rows above the cut are drawn right after the part by <part>_still on the named bone, which no blink group names; the lower piece keeps the part\'s slot, so the blink keys nothing new',
  );

  const multiStill1304 = (badRow: boolean): CharacterConfig => lashCfg(c => {
    ((c.motion as Record<string, unknown>).blink as Record<string, unknown>).more = [2];
    if (badRow) stillOf(c).lash.row = 22;
  });
  const multiStillGood1304 = buildRig(multiStill1304(false), lashParts(), lashImages());
  const multiStillBad1304 = refusals(() => buildRig(multiStill1304(true), lashParts(), lashImages()));
  say('RG1304_STILL_SPLIT_IS_SHARED_AND_FAILURE_NAMES_EVERY_BLINK',
    isDeepStrictEqual(multiStillGood1304.images, r.images) &&
      multiStillBad1304?.problems.length === 2 && multiStillBad1304.problems.every(p => p.code === 'RIG_STILL_ROW_CLEAR') &&
      multiStillBad1304.problems[0].object.endsWith('(config.motion.blink.t)') &&
      multiStillBad1304.problems[1].object.endsWith('(config.motion.blink.more[0])'),
    JSON.stringify(multiStillBad1304?.problems),
    'issue #1304: repeated blinks retain the same split images; a cut through art names each owning blink');

  const through = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 22)), lashParts(), lashImages()));
  const edge = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 17)), lashParts(), lashImages()));
  const bare = lashImages();
  const noCrease = bare.get('lash') as Raster;
  for (let i = 0; i < 16 * 2 * 4; i++) noCrease.data[i] = 0;
  const bareParts = lashParts();
  bareParts.parts.find((p) => p.name === 'lash')!.opaque_px = 80;
  const empty = refusals(() => buildRig(lashCfg((c) => (stillOf(c).lash.row = 18)), bareParts, bare));
  const takenParts = lashParts();
  takenParts.parts.push({ ...takenParts.parts[1], name: 'lash_still' });
  // Past the loader, whose plan does not make lash_still: the rig stage's own check, for a caller that skipped it.
  const takenCfg = lashConfig();
  (takenCfg.regions as Record<string, string>).lash_still = 'head';
  const taken = refusals(() => buildRig(takenCfg as unknown as CharacterConfig, takenParts, new Map([...lashImages(), ['lash_still', lashImages().get('eyewhite') as Raster]])));
  say(
    'RG14_A_CUT_THROUGH_ART_ON_THE_EDGE_WITH_AN_EMPTY_PIECE_OR_ONTO_A_TAKEN_NAME_IS_REFUSED',
    codes(through) === 'RIG_STILL_ROW_CLEAR config.motion.blink.still.lash.row' &&
      (through?.problems[0].detail.includes('16 pixel(s)') ?? false) &&
      codes(edge) === 'RIG_STILL_ROW_INSIDE_PART config.motion.blink.still.lash.row' &&
      codes(empty) === 'RIG_STILL_PIECES_HAVE_ART config.motion.blink.still.lash.row' &&
      codes(taken) === 'RIG_STILL_NAME_FREE config.motion.blink.still.lash',
    `row 22 (lash line) -> ${codes(through)}: ${through?.problems[0]?.detail.slice(0, 90) ?? ''}…; row 17 (the part's top) -> ${codes(edge)}; the crease erased, row 18 -> ${codes(empty)}; a part already named lash_still -> ${codes(taken)}`,
    'a cut through art is not exact even at rest — measured on the demo example cut through its lash line: the setup-pose render moved 36 px (max 7 levels) at render scale 0.942 — so only a clear row is accepted; a piece with no art holds nothing still, and a taken slot name would draw one part twice',
  );

  const off = refusals(() => parseConfig(((): Record<string, unknown> => {
    const c = lashConfig();
    stillOf(c).lash.bone = 'eye';
    stillOf(c).face = { row: 20, bone: 'head' };
    stillOf(c).cloth = { row: 20, bone: 'nowhere' };
    stillOf(c).eyewhite = { row: 20.5, bone: 'head' };
    return c;
  })()));
  const got = off?.problems.map((p) => `${p.code} ${p.object}`) ?? [];
  const want = [
    'CONFIG_STILL_OFF_THE_BLINK config.motion.blink.still.lash.bone',
    'CONFIG_STILL_OFF_THE_BLINK config.motion.blink.still.face',
    'CONFIG_NAME_RESOLVES config.motion.blink.still.cloth.bone',
    'CONFIG_NAME_RESOLVES config.motion.blink.still.cloth',
    'CONFIG_FIELD_TYPE config.motion.blink.still.eyewhite.row',
  ];
  say(
    'RG15_THE_LOADER_REFUSES_A_STILL_PIECE_THAT_WOULD_BLINK_OR_HOLDS_NOTHING_STILL_BY_NAME',
    refusals(() => lashCfg()) === null && got.length === want.length && want.every((w) => got.includes(w)),
    `the fixture's still loads: ${codes(refusals(() => lashCfg()))}; planted -> ${got.join('; ')}`,
    'a still piece on an eye bone blinks anyway, a cut of a part the blink never moves holds nothing still, and a bone or part that resolves to nothing is the silence the loader exists to name',
  );

  const dir = temp('blink-still');
  try {
    const cut = writeRigFixture(join(dir, 'cut'), lashConfig(true), lashImages(), lashParts());
    const uncut = writeRigFixture(join(dir, 'uncut'), lashConfig(false), lashImages(), lashParts());
    const a = runCli(['rig', '--config', cut.config, '--parts', cut.parts, '--out', join(dir, 'cut', 'rig')]);
    const b = runCli(['rig', '--config', uncut.config, '--parts', uncut.parts, '--out', join(dir, 'uncut', 'rig')]);
    const ra = a.status === 0 ? stillAndShut(join(dir, 'cut', 'rig'), join(dir, 'cut', 'r'), 0.12, dependencies) : `rig exit ${a.status}`;
    const rb = b.status === 0 ? stillAndShut(join(dir, 'uncut', 'rig'), join(dir, 'uncut', 'r'), 0.12, dependencies) : `rig exit ${b.status}`;
    let detail: string;
    let ok = false;
    if (typeof ra === 'string' || typeof rb === 'string') detail = `cut: ${typeof ra === 'string' ? ra : 'rendered'}; uncut: ${typeof rb === 'string' ? rb : 'rendered'}`;
    else {
      const H = LASH_RIG[1];
      const stage = { x: -LASH_RIG[0] / 2, y: 0, width: LASH_RIG[0], height: H };
      const crease = frameBox([{ ...lashParts().parts[2], x: LASH_CREASE.x0, y: LASH_CREASE.y0, w: LASH_CREASE.x1 - LASH_CREASE.x0, h: LASH_CREASE.y1 - LASH_CREASE.y0 }], H, stage, ra.open.viewport);
      const eyeBox = frameBox([lashParts().parts[1]], H, stage, ra.open.viewport);
      const restSame = differingPx(ra.open.frames[0].image, rb.open.frames[0].image);
      const creaseCut = crease === null ? -1 : differingPx(ra.open.frames[0].image, ra.shut.frames[0].image, crease);
      const creaseUncut = crease === null ? -1 : differingPx(rb.open.frames[0].image, rb.shut.frames[0].image, crease);
      const hole = eyeBox === null ? null : blinkFigures(ra.open.frames[0].image, ra.shut.frames[0].image, ra.open.background, eyeBox, 40);
      ok = restSame === 0 && creaseCut === 0 && creaseUncut > 0 && hole !== null && hole.holePx === 0 && hole.px > 0;
      detail = `setup pose, cut vs uncut: ${restSame} differing px of ${ra.open.frames[0].image.width}x${ra.open.frames[0].image.height}; the crease box ${crease === null ? 'off the frame' : boxLabelOf(crease)} with the eyes shut vs open: cut ${creaseCut} px, uncut ${creaseUncut} px; the eyewhite box shut: ${hole === null ? 'off the frame' : `${hole.holePx} hole px of ${hole.px}`}`;
    }
    say(
      'RG16_THE_CUT_RIG_IS_THE_UNCUT_ONE_AT_REST_AND_ITS_CREASE_DOES_NOT_MOVE_WHEN_THE_EYE_SHUTS',
      ok,
      detail,
      "issue #26's proof, rendered by the installed rigc: the cut changes no pixel of the setup pose, the crease rows are the same pixels with the blink held shut, the same crease in the uncut rig moves, and the shut eye opens no hole — the face is under it",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const runStillCollision = (baseName: string, collidingName: string): PartsError | null => {
    const raw = lashConfig();
    (raw.assemble as Record<string, unknown>).plan = [
      [baseName, 'head', 'eyelash-r'],
      [collidingName, 'head', 'eyewhite-r'],
    ];
    raw.regions = { [baseName]: 'eye', [collidingName]: 'head' };
    ((raw.motion as Record<string, unknown>).blink as Record<string, unknown>).still = {
      [baseName]: { row: 20, bone: 'head' },
    };
    const baseParts = lashParts();
    const p: PartsFile = {
      ...baseParts,
      parts: [
        { ...baseParts.parts[2], name: baseName },
        { ...baseParts.parts[1], name: collidingName },
      ],
    };
    const baseImgs = lashImages();
    const imgs = new Map<string, Raster>([
      [baseName, baseImgs.get('lash') as Raster],
      [collidingName, baseImgs.get('eyewhite') as Raster],
    ]);
    return refusals(() => buildRig(parseConfig(raw), p, imgs));
  };
  const runAltCollision = (basePartName: string, setName: string): PartsError | null => {
    const raw = lashConfig(false);
    (raw.assemble as Record<string, unknown>).plan = [
      ['face', 'head', 'face'],
      [basePartName, 'head', 'eyelash-r'],
      ['lash', 'head', 'eyewhite-r'],
    ];
    raw.regions = { face: 'head', [basePartName]: 'eye', lash: 'eye' };
    const baseParts = lashParts();
    const altRecord = { ...baseParts.parts[1], name: 'lash' };
    const p: PartsFile = {
      ...baseParts,
      parts: [
        baseParts.parts[0],
        { ...baseParts.parts[2], name: basePartName },
        altRecord,
      ],
      alternates: [
        {
          name: setName,
          parts: ['lash'],
          slots: { lash: `${setName}_lash` },
          records: [altRecord],
          ghost_px: {},
          recomposite: { mean_abs: 0, within_limit: 0, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 8, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] },
        },
      ],
    };
    const baseImgs = lashImages();
    const imgs = new Map<string, Raster>([
      ['face', baseImgs.get('face') as Raster],
      [basePartName, baseImgs.get('lash') as Raster],
      ['lash', baseImgs.get('eyewhite') as Raster],
      [`${setName}_lash`, baseImgs.get('eyewhite') as Raster],
    ]);
    return refusals(() => buildRig(parseConfig(raw), p, imgs));
  };
  const stillCase = runStillCollision('face', 'Face_still');
  const stillNfd = runStillCollision('\u00e9', 'e\u0301_still');
  const stillNearMiss = runStillCollision('face', 'face_upper_still');
  const altCase = runAltCollision('Warm_lash', 'warm');
  const altNfd = runAltCollision('\u00e9_lash', 'e\u0301');
  const altNearMiss = runAltCollision('Warm_lash', 'cool');
  say(
    'RG17_CASE_AND_UNICODE_COLLIDING_STILL_AND_ALTERNATE_IMAGES_ARE_REFUSED_WITH_BOTH_NAMES',
    stillCase?.problems.some((q) => q.code === 'RIG_STILL_NAME_FREE' && q.detail.includes('"face_still"') && q.detail.includes('"Face_still"')) === true &&
      stillNfd?.problems.some((q) => q.code === 'RIG_STILL_NAME_FREE' && q.detail.includes('"\u00e9_still"') && q.detail.includes('"e\u0301_still"')) === true &&
      stillNearMiss === null &&
      altCase?.problems.some((q) => q.code === 'DEPTH_SHEET_UNAMBIGUOUS' && q.detail.includes('"Warm_lash.png"') && q.detail.includes('"warm_lash.png"')) === true &&
      altNfd?.problems.some((q) => q.code === 'DEPTH_SHEET_UNAMBIGUOUS' && q.detail.includes('"\u00e9_lash.png"') && q.detail.includes('"e\u0301_lash.png"')) === true &&
      altNearMiss === null,
    `face + Face_still -> ${codes(stillCase)} (${stillCase?.problems[0]?.detail ?? ''}); NFC é + NFD e\\u0301_still -> ${codes(stillNfd)} (${stillNfd?.problems[0]?.detail ?? ''}); face + face_upper_still -> ${codes(stillNearMiss)}; Warm_lash + warm:lash -> ${codes(altCase)} (${altCase?.problems[0]?.detail ?? ''}); NFC é_lash + NFD e\\u0301:lash -> ${codes(altNfd)} (${altNfd?.problems[0]?.detail ?? ''}); Warm_lash + cool:lash -> ${codes(altNearMiss)}`,
    'issue #1172: buildRig folds still and output image names with NFC + lower-case in memory so both case and NFC/NFD collisions are refused with both names before any file is written',
  );
}

function boxLabelOf(b: { x0: number; y0: number; x1: number; y1: number }): string {
  return `${b.x0},${b.y0} ${b.x1 - b.x0}x${b.y1 - b.y0}`;
}
