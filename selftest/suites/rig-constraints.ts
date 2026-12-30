import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ctlRemedies, rigStage } from '../../src/build.ts';
import { type RigcRunner } from '../../src/check.ts';
import { CONTROL_SUFFIX, IDLE_FPS } from '../../src/motion.ts';
import { type CharacterConfig, parseConfig } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { encodePngBytes } from '../../src/raster/index.ts';
import { constraintConfig, rigConfig, rigImages, rigParts, TURNED_EXPECT, turnedConfig } from '../../fixtures/rig.ts';
import { flattenRig, type MeshAttachment, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { GeometryBone, RigSuiteDependencies } from '../../selftest.ts';
import { setupWorld, worldGaps, turnGap } from './rig-world.ts';

/**
 * Issue #92 at the rig stage: constraints handed to rigc as written, the
 * control bones measured, the detached declaration, and rigc's own words for
 * a field it refuses. The fixture is {@link constraintConfig}: the rig
 * fixture's chain `hem` (two 8-unit links, both keyed and weighted to by
 * `cloth`, so both get a control under `ctl`) and a scene target `tgt` under
 * root that the chain can reach (worked by hand there).
 */
export function runConstraintRigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, constraintRender, POSE_BAR, refusals, runCli, temp, tipGap, writeRigFixture }: Pick<RigSuiteDependencies,
    | 'buildRig' | 'constraintRender' | 'POSE_BAR' | 'refusals' | 'runCli' | 'temp' | 'tipGap'
    | 'writeRigFixture'
  >,
): void {
  const conCfg = (constraints?: unknown[]): CharacterConfig => parseConfig(constraintConfig(constraints));
  const reach = { name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' };
  const aim = { name: 'aim', type: 'ik', bones: ['hem1'], target: 'tgt' };
  const sway = { name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 };
  const follow = { name: 'follow', type: 'transform', bones: ['hem1'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } };

  // RG54 — handed over as written, in order, without the doors.
  const written = [
    { name: 'aim', type: 'ik', 'x-why': { issue: 92 }, bones: ['hem1'], note: 'the hem points at the scene', target: 'tgt', mix: 0.5, mix_note: 'half' },
    { name: 'sway', type: 'physics', bone: 'hem0', rotate: 1, 'x-tuned': [1, 2] },
  ];
  const handed = buildRig(conCfg(written), rigParts(), rigImages()).rig;
  const wantHanded = '[{"name":"aim","type":"ik","bones":["hem1"],"target":"tgt","mix":0.5},{"name":"sway","type":"physics","bone":"hem0","rotate":1}]';
  const emptyText = rigJsonText(buildRig(conCfg([]), rigParts(), rigImages()).rig);
  const absentText = rigJsonText(buildRig(conCfg(), rigParts(), rigImages()).rig);
  const absentDirect = rigJsonText(buildRig(conCfg(), rigParts(), rigImages(), undefined, 'direct').rig);
  say(
    'RG54_CONSTRAINTS_REACH_RIG_JSON_IN_THE_ORDER_AND_KEY_ORDER_WRITTEN_WITHOUT_RECORDS_OR_NOTES_AND_ONLY_WHEN_THE_FIELD_IS_THERE',
    JSON.stringify(handed.constraints) === wantHanded &&
      Object.keys(handed).join(',') === 'spec,name,images,skeleton,bones,slots,skins,constraints,invariants' &&
      emptyText.includes('\n "constraints": []\n') &&
      !absentText.includes('"constraints"') && !absentText.includes('"detached"') && !absentDirect.includes('"constraints"') && !absentDirect.includes('"detached"') &&
      emptyText.replace(',\n "constraints": []', '') === absentText,
    `rig.json constraints ${JSON.stringify(handed.constraints)}; top-level keys ${Object.keys(handed).join(', ')}; [] -> ${emptyText.includes('"constraints": []') ? '"constraints": [] and nothing else changed' : 'NOT written'}${emptyText.replace(',\n "constraints": []', '') === absentText ? '' : ' (OTHER BYTES MOVED)'}; no field -> ${absentText.includes('"constraints"') ? 'WRITTEN' : 'no constraints key and no detached'} under ctl and direct`,
    'issue #92: rigc takes the constraints as rigc\'s own shape, so they go over field for field in the order written — but for the records and annotations, which nothing reads and rigc refuses as keys it does not read; key order is the order written, so the same config writes the same bytes',
  );

  // RG55 — invariants.detached, one rule per (followed, driven) pair.
  const both = buildRig(conCfg([reach, { ...follow, bones: ['eye'] }, sway]), rigParts(), rigImages(), undefined, 'direct').rig;
  const ctlOnly = buildRig(conCfg([aim, sway]), rigParts(), rigImages()).rig;
  const swayOnly = buildRig(conCfg([sway]), rigParts(), rigImages()).rig;
  const pairs = (inv: RigSpec['invariants']): string => (inv?.detached ?? []).map((d) => `${d.bone}/${d.notUnder}`).join(',');
  const why0 = 'rig-parts: "tgt" is the target of ik constraint "reach" (config.constraints[0]), and "hem0" is a bone it drives; under it, driving it would move what it follows';
  say(
    'RG55_EVERY_BONE_A_CONSTRAINT_FOLLOWS_IS_DECLARED_DETACHED_FROM_EACH_BONE_IT_DRIVES_BESIDE_THE_IDLE_DECLARATION',
    Object.keys(both.invariants ?? {}).join(',') === 'idleDrivesMeshes,detached' &&
      pairs(both.invariants) === 'tgt/hem0,tgt/hem1,tgt/eye' &&
      both.invariants?.detached?.[0].why === why0 &&
      both.invariants?.detached?.[2].why.includes('"tgt" is the source of transform constraint "follow" (config.constraints[1])') === true &&
      JSON.stringify(ctlOnly.invariants) !== undefined && Object.keys(ctlOnly.invariants ?? {}).join(',') === 'detached' && pairs(ctlOnly.invariants) === 'tgt/hem1' &&
      swayOnly.invariants === undefined,
    `direct, ik reach + transform follow (over eye) + physics: invariants ${Object.keys(both.invariants ?? {}).join(', ')}, detached ${pairs(both.invariants)}; first why "${both.invariants?.detached?.[0].why ?? ''}"; ctl, ik aim + physics: ${pairs(ctlOnly.invariants)}; physics alone: ${swayOnly.invariants === undefined ? 'no invariants' : JSON.stringify(swayOnly.invariants)}`,
    'rule 5 of issue #92: what rigc can already check about a scene target — that it is not under the chain it drives — is declared for it, as rigc\'s A25 reads it (bone, notUnder); a physics constraint follows nothing, so it declares nothing',
  );

  // RG61 — issue #95: the line names the flag on the command that ran, and only that one (issue #103: now
  // beside rigc's refusal). The lines are rigc's sentence as rig-c 2.15.0 writes it for the rig fixture's
  // pair under ctl (ikShapeFault, src/assertions/bodies/a47.ts), filled in by hand; RG56 holds it on the real rigc.
  const splitLine = 'rigc compile error: …/rig.json: ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between), so the two-bone solve is not of the chain drawn — name "hem1"\'s own parent as the first bone, or make "hem1" a child of "hem0"';
  const byBuild = ctlRemedies([splitLine], ['hem0', 'hem1'], 'build');
  const byRig = ctlRemedies([splitLine], ['hem0', 'hem1'], 'rig');
  const names = (d: string | undefined, cmd: string): boolean => d !== undefined && d.includes(`run \`${cmd} --idle-keys direct\``);
  say(
    'RG61_THE_IK_PAIR_REFUSAL_NAMES_THE_FLAG_ON_THE_COMMAND_THAT_RAN_AND_NOT_THE_OTHER',
    byBuild.length === 1 && byRig.length === 1 &&
      names(byBuild[0], 'build') && !names(byBuild[0], 'rig') &&
      names(byRig[0], 'rig') && !names(byRig[0], 'build') &&
      byBuild[0].replace('`build --idle-keys', '`rig --idle-keys') === byRig[0],
    `run by build -> ${byBuild.join(' / ') || 'nothing'}; run by rig -> …${byRig[0]?.slice(byRig[0].indexOf('run ')) ?? 'nothing'}`,
    'issue #95, ruling 3: build takes --idle-keys, so the line sends the author to the flag on the command they ran — the planted half is the other command, whose name must not appear — and the two lines differ in that word only',
  );

  const dir = temp('constraints-rig');
  try {
    // RG56 — rigc refuses the pair a control splits; the rig stage adds the flag only where the control alone stands between.
    const runRig = (name: string, constraints: unknown[], keys: 'ctl' | 'direct'): { status: number; fails: string[]; written: boolean } => {
      const f = writeRigFixture(join(dir, name), constraintConfig(constraints));
      const out = join(dir, name, 'out');
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', out, '--idle-keys', keys]);
      return { status: r.status, fails: r.out.split('\n').filter((l) => l.includes('FAIL')), written: existsSync(out) };
    };
    const split = runRig('split-ctl', [reach], 'ctl');
    const wide = runRig('wide-ctl', [{ name: 'reach', type: 'ik', bones: ['body', 'hem1'], target: 'tgt' }], 'ctl');
    const kept = runRig('kept-direct', [reach], 'direct');
    const remedy = '"hem1_ctl" is the control this stage keys "hem1" through under --idle-keys ctl, and a config cannot name it: run `rig --idle-keys direct`, which keys "hem1" in place, so no control stands between "hem1" and its parent';
    const pure = {
      multi: ctlRemedies(['ik constraint "reach": "hem1" is not a child of "body" ("hem1_ctl", "hem0", "hem0_ctl" stand between)'], ['hem0', 'hem1'], 'rig').length,
      none: ctlRemedies([splitLine], [], 'rig').length,
    };
    say(
      'RG56_RIGC_REFUSES_A_TWO_BONE_IK_A_CONTROL_SPLITS_AND_THE_RIG_STAGE_ADDS_IDLE_KEYS_DIRECT_ONLY_WHERE_THE_CONTROL_ALONE_STANDS_BETWEEN',
      split.status === 1 && split.fails.length === 1 &&
        split.fails[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') &&
        split.fails[0].includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between), so the two-bone solve is not of the chain drawn') &&
        split.fails[0].includes(`; ${remedy}; exit 0 is required before anything is written`) && !split.written &&
        wide.status === 1 && wide.fails.length === 1 && wide.fails[0].includes('("hem1_ctl", "hem0", "hem0_ctl" stand between)') && !wide.fails[0].includes('--idle-keys direct`') &&
        kept.status === 0 && kept.written && pure.multi === 0 && pure.none === 0,
      `ctl, ik over hem0 and hem1 -> exit ${split.status}, ${split.fails.length} FAIL line(s): …${split.fails[0]?.slice(split.fails[0].indexOf('ik constraint'), split.fails[0].indexOf('ik constraint') + 120) ?? ''}…${split.fails[0]?.includes(remedy) === true ? ' + the --idle-keys direct sentence' : ' WITHOUT the --idle-keys direct sentence'}; planted, ctl, ik over body and hem1 (a control and declared bones between) -> exit ${wide.status}, ${wide.fails[0]?.includes('--idle-keys direct`') === true ? 'the flag ADDED' : 'rigc\'s line alone'}; direct, ik over hem0 and hem1 -> exit ${kept.status}; ctlRemedies on a several-bone between: ${pure.multi}, with no control: ${pure.none}`,
      'issue #103: rig-c 2.15.0 refuses the pair a control splits by name (firejune/rigc#1205), so this package\'s own refusal of #92 is gone; rigc\'s remedy names the control, which a config cannot name, so the stage reads rigc\'s verdict — the control it added, alone between — and adds the flag; with a declared bone between too, --idle-keys direct would not make a parent and its child, so nothing is added',
    );

    // RG62 — the command moves no byte the stage writes, and only the command's name in rigc's refused line.
    const fix62 = writeRigFixture(join(dir, 'cmd'), constraintConfig([reach]));
    const green: RigcRunner = () => ({ status: 0, out: '' });
    const red: RigcRunner = () => ({ status: 1, out: `${splitLine}\n` });
    const quiet62 = (): void => {};
    const scratch62 = join(dir, 'cmd-scratch');
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-rig'), idleKeys: 'direct', command: 'rig' }, green, scratch62, quiet62);
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-build'), idleKeys: 'direct', command: 'build' }, green, scratch62, quiet62);
    rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-ctl'), idleKeys: 'ctl', command: 'build' }, green, scratch62, quiet62);
    const same62 = ['rig.json', 'motion.json', 'mesh_report.json'].every((f) => readFileSync(join(dir, 'cmd-rig', f), 'utf8') === readFileSync(join(dir, 'cmd-build', f), 'utf8'));
    const planted62 = readFileSync(join(dir, 'cmd-rig', 'rig.json'), 'utf8') === readFileSync(join(dir, 'cmd-ctl', 'rig.json'), 'utf8');
    const qb = refusals(() => rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-red-b'), command: 'build' }, red, scratch62, quiet62))?.problems[0] ?? null;
    const qr = refusals(() => rigStage({ config: fix62.config, parts: fix62.parts, out: join(dir, 'cmd-red-r'), command: 'rig' }, red, scratch62, quiet62))?.problems[0] ?? null;
    const sameButWord = qb !== null && qr !== null && qb.code === 'RIG_RIGC_GREEN' && qb.object === qr.object && qb.detail !== qr.detail && qb.detail.replace('run `build --idle-keys direct`', 'run `rig --idle-keys direct`') === qr.detail;
    say(
      'RG62_THE_COMMAND_CHANGES_ONLY_ITS_OWN_NAME_IN_THE_REFUSAL_AND_NO_BYTE_OF_RIG_OR_MOTION',
      same62 && !planted62 && sameButWord,
      `direct, ik over hem0 and hem1, gate answered green: rig.json, motion.json and mesh_report.json under rig and under build ${same62 ? 'byte-identical' : 'DIFFER'}; gate answered with rigc's split-pair line: the refusal under build with the command word swapped back ${sameButWord ? 'equals' : 'does NOT equal'} the one under rig; planted, idle keys ctl against direct on the same config: rig.json ${planted62 ? 'IDENTICAL, so the comparison sees nothing' : 'differs'}`,
      'issue #95, ruling 3\'s "smallest parameter": the stage cannot know which command ran without being told, so it is told, and the comparison holds that the telling reaches the one sentence and nothing build or rig writes',
    );

    // RG57 — the direct ik reaches its target; the ctl shape, planted by hand, does not.
    const reached = constraintRender(join(dir, 'reach-direct'), constraintConfig([reach]), 'direct');
    const linkLength = (reached.rig?.bones.find((b) => b.name === 'hem1')?.length ?? 0) as number;
    const interleave = (rig: RigSpec): RigSpec => {
      const at = rig.bones.findIndex((b) => b.name === 'hem1');
      const link = rig.bones[at];
      const bones = [...rig.bones.slice(0, at), { ...link, name: 'hem1_ctl' }, { name: 'hem1', parent: 'hem1_ctl', length: link.length, rotation: 0, x: 0, y: 0 }, ...rig.bones.slice(at + 1)];
      return { ...rig, bones };
    };
    const planted = constraintRender(join(dir, 'reach-interleaved'), constraintConfig([reach]), 'direct', interleave);
    const got = typeof reached.frames === 'string' ? null : tipGap(reached.frames, 'hem1', linkLength, 'tgt');
    // Planted on the same frames: hem1's origin read as its tip. With the tip on tgt the origin is the link's length, 8, from it.
    const originOff = typeof reached.frames === 'string' ? null : tipGap(reached.frames, 'hem1', 0, 'tgt');
    const frames = typeof reached.frames === 'string' ? 0 : reached.frames.length;
    const interleaveRefused = planted.frames === 'rigc build exit 1' && planted.build.includes('ik constraint "reach": "hem1" is not a child of "hem0" ("hem1_ctl" stands between)');
    say(
      'RG57_A_DIRECT_TWO_BONE_IK_PUTS_THE_TIP_ON_A_ROOT_PARENTED_TARGET_IN_EVERY_FRAME_AND_THE_CONTROL_BETWEEN_THE_PAIR_DOES_NOT',
      reached.status === 0 && linkLength === 8 && frames === 4 * IDLE_FPS + 1 && got !== null && got <= POSE_BAR && originOff !== null && Math.abs(originOff - 8) <= POSE_BAR && interleaveRefused,
      `rig --idle-keys direct exit ${reached.status}, hem1 length ${linkLength} (by hand 8); ${typeof reached.frames === 'string' ? reached.frames : `${frames} idle frame(s) (by hand 4 s x ${IDLE_FPS} + 1)`}; largest |tip(hem1) - tgt| ${got === null ? 'not measured' : got.toExponential(3)} (bar ${POSE_BAR}); planted, hem1's origin read as the tip: ${originOff?.toFixed(6) ?? 'not measured'} (by hand 8); the same rig with hem1_ctl put between the links by hand, as ctl writes it: ${typeof planted.frames === 'string' ? planted.frames : 'gate GREEN'}${interleaveRefused ? ', rigc naming hem1_ctl between the pair' : ''}`,
      'ruling 8 of issue #92, read from geometry.json: the target sits inside the chain\'s reach (fixtures/rig.ts, by hand), so a two-bone ik with no softness puts the tip on it exactly, and the origin read at the same frames is seen to sit a link away, so the bar discriminates; the interleave ctl writes passed rigc 2.10.1\'s gate while missing by 2.58 (#92), and rig-c 2.15.0 refuses it by name (issue #103)',
    );

    // RG58 — physics and transform on a link, under ctl and direct.
    const none = constraintRender(join(dir, 'none-ctl'), constraintConfig(), 'ctl');
    const runs = (['ctl', 'direct'] as const).flatMap((k) => [
      { k, what: 'physics', r: constraintRender(join(dir, `sway-${k}`), constraintConfig([sway]), k) },
      { k, what: 'transform', r: constraintRender(join(dir, `follow-${k}`), constraintConfig([follow]), k) },
    ]);
    const framesOf = (r: ReturnType<typeof constraintRender>): Array<Map<string, GeometryBone>> | null => (typeof r.frames === 'string' ? null : r.frames);
    const baseFrames = framesOf(none);
    const swayCtl = framesOf(runs[0].r);
    const swayDirect = framesOf(runs[2].r);
    const followGaps = runs.filter((x) => x.what === 'transform').map((x) => (framesOf(x.r) === null ? null : turnGap(framesOf(x.r) as Array<Map<string, GeometryBone>>, 'hem1', framesOf(x.r) as Array<Map<string, GeometryBone>>, 'tgt')));
    const swayMoves = baseFrames !== null && swayCtl !== null ? turnGap(swayCtl, 'hem1', baseFrames, 'hem1') : null;
    const swaySame = swayCtl !== null && swayDirect !== null ? turnGap(swayCtl, 'hem1', swayDirect, 'hem1') : null;
    say(
      'RG58_A_PHYSICS_AND_A_TRANSFORM_CONSTRAINT_ON_A_CHAIN_LINK_GATE_GREEN_AND_POSE_THE_SAME_UNDER_CTL_AND_DIRECT',
      none.status === 0 && runs.every((x) => x.r.status === 0 && framesOf(x.r) !== null) &&
        followGaps.every((g) => g !== null && g <= POSE_BAR) &&
        swayMoves !== null && swayMoves > POSE_BAR && swaySame !== null && swaySame <= POSE_BAR,
      `${runs.map((x) => `${x.what} ${x.k}: rig exit ${x.r.status}${typeof x.r.frames === 'string' ? ` (${x.r.frames})` : ''}`).join(', ')}; transform: largest |rot(hem1) - rot(tgt)| ${followGaps.map((g) => (g === null ? 'not measured' : g.toExponential(3))).join(' (ctl), ')} (direct) deg; physics against no constraint: largest |rot(hem1)| change ${swayMoves?.toFixed(6) ?? 'not measured'} deg; physics ctl against direct: ${swaySame?.toExponential(3) ?? 'not measured'} deg (bar ${POSE_BAR})`,
      'ruling 4 of issue #92, measured rather than assumed: a control is a same-origin parent the idle keys instead of the link, so a constraint on the link itself — physics reacting to its motion, a transform copying the target\'s world rotation at mix 1 — poses the link the same under both; only the two-bone ik, which reads the pair as parent and child, cannot (RG56)',
    );

    // RG59 — a field rigc refuses is refused in rigc's words.
    const typo = constraintRender(join(dir, 'typo'), constraintConfig([{ ...aim, mixx: 1 }]), 'ctl');
    const rigcLine = typo.out.split('\n').find((l) => l.includes('RIG_RIGC_GREEN')) ?? null;
    say(
      'RG59_A_FIELD_RIGC_DOES_NOT_READ_PASSES_THE_LOADER_AND_IS_REFUSED_AT_THE_GATE_IN_RIGCS_WORDS_WITH_NOTHING_WRITTEN',
      typo.status === 1 && rigcLine !== null && rigcLine.includes('constraint "aim" (ik) has a key this compiler does not read: "mixx" (did you mean "mix"?)') && !existsSync(join(dir, 'typo', 'out', 'rig.json')),
      `ik "aim" with mixx: exit ${typo.status}; ${rigcLine?.trim().slice(0, 260) ?? 'no RIG_RIGC_GREEN line'}…; rig.json written: ${existsSync(join(dir, 'typo', 'out', 'rig.json'))}`,
      'ruling 1 of issue #92: an unknown field or a bad value is rigc\'s to refuse, and its refusal is printed as it is — the loader keeps no second schema, and emit only after green holds',
    );

    // RG60 — A25 reads the declaration: PASS on the written rig, FAIL with the target re-parented under its chain.
    const a25 = (name: string, edit: (rig: RigSpec) => RigSpec): { status: number; line: string } => {
      const r = constraintRender(join(dir, name), constraintConfig([aim]), 'ctl', edit);
      return { status: typeof r.frames === 'string' ? 1 : 0, line: r.build.split('\n').find((l) => l.includes('A25_DETACHED_BONE_PARENTAGE'))?.trim() ?? 'no A25 line' };
    };
    const asWritten = a25('a25-written', (rig) => rig);
    const reparent = (rig: RigSpec): RigSpec => ({ ...rig, bones: [...rig.bones.filter((b) => b.name !== 'tgt'), { ...(rig.bones.find((b) => b.name === 'tgt') as RigSpec['bones'][number]), parent: 'hem1' }] });
    const under = a25('a25-under', reparent);
    const undeclared = a25('a25-undeclared', (rig) => {
      const { invariants: _gone, ...rest } = reparent(rig);
      return rest;
    });
    say(
      'RG60_RIGCS_A25_PASSES_THE_DECLARED_SCENE_TARGET_AND_FAILS_IT_PARENTED_UNDER_ITS_CHAIN_WHICH_UNDECLARED_IT_ONLY_SKIPS',
      asWritten.status === 0 && asWritten.line === 'PASS  A25_DETACHED_BONE_PARENTAGE' &&
        under.status === 1 && under.line === 'FAIL  A25_DETACHED_BONE_PARENTAGE: "tgt" is a descendant of "hem1"; it must not be dragged by that bone\'s motion (see rigc guide A25_DETACHED_BONE_PARENTAGE)' &&
        undeclared.status === 0 && undeclared.line.startsWith('SKIP  A25_DETACHED_BONE_PARENTAGE'),
      `as written: ${asWritten.line}; tgt moved under hem1 in rig.json by hand: ${under.line}; the same with invariants removed: ${undeclared.line}`,
      'A25 read before it is declared (rig-c 2.10.1, src/assertions/bodies/a25.ts): it fails a declared bone that descends from its notUnder, and a rig that declares nothing is a SKIP — so the declaration is what keeps a scene target measured once the rig leaves this package; from rig-c 2.48.0 every gate FAIL line ends with ` (see rigc guide <RULE>)`, which the line is held to as printed',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #73: a chain link is emitted pointing along its chain, with its
 * length, and nothing it carries moves. Every expected value is derived by
 * hand in `fixtures/rig.ts` (`TURNED_EXPECT`, a 3-4-5 triangle and a link
 * straight down); the sign convention is the rig spec's, measured through
 * rigc: `rotation` is Spine degrees, counter-clockwise in a y-up world, local
 * to the parent (a bone turned 30 with a child at local (10, 0) puts the
 * child at (10 cos 30, 10 sin 30) from it).
 */
export function runTurnedChainCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: Pick<RigSuiteDependencies,
    | 'buildRig' | 'FLAT_FORM_RENDER_CEILING' | 'flatFormLine' | 'flatFormRender' | 'refusals'
    | 'rigCfg' | 'temp' | 'wrapDegrees'
  >,
): void {
  const { buildRig, FLAT_FORM_RENDER_CEILING, flatFormLine, flatFormRender, refusals, rigCfg,
    temp } = dependencies;
  const turnedCfg = (edit: (c: Record<string, unknown>) => void = () => {}): CharacterConfig => {
    const c = turnedConfig();
    edit(c);
    return parseConfig(c);
  };
  const r = buildRig(turnedCfg(), rigParts(), rigImages());
  const flatOf = (rig: RigSpec): RigSpec | null => {
    try {
      return flattenRig(rig);
    } catch (err) {
      if (err instanceof PartsError) return null;
      throw err;
    }
  };
  const flat = flatOf(r.rig);
  const byName = new Map(r.rig.bones.map((b) => [b.name, b]));
  const pick = (n: string): string => {
    const b = byName.get(n);
    return b === undefined ? 'absent' : JSON.stringify({ ...(b.length === undefined ? {} : { length: b.length }), ...(b.rotation === undefined ? {} : { rotation: b.rotation }), x: b.x, y: b.y });
  };
  const turnedOk = Object.entries(TURNED_EXPECT.oriented).every(([n, v]) => pick(n) === JSON.stringify(v));
  const byDefinition = pyRound((-Math.atan(3 / 4) * 180) / Math.PI, 6);
  const keyOrder = Object.keys(byName.get('hem0_ctl') ?? {}).join(',');
  const plainBones = ['root', 'body'].every((n) => byName.get(n)?.rotation === undefined && byName.get(n)?.length === undefined);
  const level = buildRig(rigCfg(), rigParts(), rigImages()).rig.bones.filter((b) => b.name.startsWith('hem'));
  say(
    'RG45_A_TURNED_CHAIN_PUTS_ITS_DIRECTION_AND_LENGTH_ON_EACH_CONTROL_AND_LINK_AND_PLACES_ITS_CHILDREN_IN_THE_TURNED_FRAME',
    r.rig.bones.map((b) => b.name).join(',') === TURNED_EXPECT.bones.join(',') &&
      turnedOk &&
      TURNED_EXPECT.oriented.hem0_ctl.rotation === byDefinition &&
      TURNED_EXPECT.oriented.hem1_ctl.rotation === pyRound(-90 - byDefinition, 6) &&
      keyOrder === 'name,parent,length,rotation,x,y' &&
      plainBones &&
      level.length === 4 &&
      level.every((b) => b.rotation === 0 && b.length === 8),
    `${Object.keys(TURNED_EXPECT.oriented)
      .map((n) => `${n} ${pick(n)}`)
      .join('; ')}; -atan(3/4) in degrees to 6 places ${byDefinition}; hem0_ctl keys ${keyOrder}; root and body carry no turn: ${plainBones}; the level fixture's hem links: ${level.map((b) => `${b.name} ${b.rotation}/${b.length}`).join(', ')}`,
    'issue #73: a physics constraint on a chain link reads bone.data.length as its lever, so every link and the control above it carry the link\'s direction and length; the control (same origin) holds the turn and the link sits at local rotation 0 under it; a child is placed in the turned frame — hem1_ctl lands at (10, 0), the link\'s own length along its axis, and bead, a named bone, is turned back upright (90) at (4, 0); a level chain turns by 0 and still carries its length',
  );

  const cloth = r.rig.skins.default.cloth.cloth as MeshAttachment;
  let vi = -1;
  for (let i = 0; i < cloth.uvs.length / 2; i++) if (cloth.uvs[2 * i] === TURNED_EXPECT.weighed.uv[0] && cloth.uvs[2 * i + 1] === TURNED_EXPECT.weighed.uv[1]) vi = i;
  const got = vi < 0 ? [] : cloth.weights[vi];
  say(
    'RG46_A_WEIGHT_IS_BOUND_IN_EACH_INFLUENCES_TURNED_FRAME',
    JSON.stringify(got) === JSON.stringify(TURNED_EXPECT.weighed.oriented),
    `the vertex at uv ${TURNED_EXPECT.weighed.uv.join(',')} -> ${JSON.stringify(got)}`,
    'by hand (fixtures/rig.ts): the vertex is hem0\'s origin, so (0, 0) under it; under hem1 (world turn -90) the world vector (-8, 6) reads R(90)(-8, 6) = (-6, -8); the weights are 324/388 and 64/388 at 5 places, the last one closing the sum',
  );

  const eye = r.rig.skins.default.eye.eye as RegionAttachment;
  say(
    'RG47_A_REGION_ON_A_TURNED_LINK_IS_PLACED_IN_ITS_FRAME_AND_TURNED_BACK_UPRIGHT',
    JSON.stringify(eye) === JSON.stringify(TURNED_EXPECT.region.oriented),
    `eye on hem1 -> ${JSON.stringify(eye)}`,
    'by hand: the centre is (-4, -7) from hem1 in the world, R(90)(-4, -7) = (7, -4) in its frame, and the image turned by 90 cancels the link\'s -90 so it is drawn as painted; key order image, x, y, rotation, rigc\'s own',
  );

  const flatBones = flat === null ? [] : flat.bones;
  const flatCloth = flat?.skins.default.cloth.cloth as MeshAttachment | undefined;
  const flatOk =
    flat !== null &&
    Object.entries(TURNED_EXPECT.flat).every(([n, [x, y]]) => {
      const b = flatBones.find((q) => q.name === n);
      return b !== undefined && b.x === x && b.y === y && !('rotation' in b) && !('length' in b);
    }) &&
    JSON.stringify(vi < 0 ? [] : flatCloth?.weights[vi]) === JSON.stringify(TURNED_EXPECT.weighed.flat) &&
    JSON.stringify(flat.skins.default.eye.eye) === JSON.stringify(TURNED_EXPECT.region.flat);
  const wrong = flattenRig(r.rig, -1);
  const wrongCtl = wrong.bones.find((b) => b.name === 'hem1_ctl');
  const wrongEye = wrong.skins.default.eye.eye as RegionAttachment;
  const levelRig = buildRig(rigCfg(), rigParts(), rigImages()).rig;
  const levelFlat = flattenRig(levelRig);
  const levelSame = JSON.stringify(levelFlat.bones) === JSON.stringify(levelRig.bones.map(({ length: _l, rotation: _r, ...rest }) => rest)) && JSON.stringify(levelFlat.skins) === JSON.stringify(levelRig.skins);
  say(
    'RG48_FLATTEN_OF_THE_TURNED_BUILD_IS_THE_HAND_FLAT_FORM_AND_ONE_TURNING_THE_WRONG_WAY_IS_NOT',
    flatOk && wrongCtl !== undefined && (wrongCtl.x !== 8 || wrongCtl.y !== -6) && (wrongEye.x !== -4 || wrongEye.y !== -7) && levelSame,
    `flattenRig: ${flatBones.map((b) => `${b.name} ${b.x},${b.y}`).join('; ')}; weights ${JSON.stringify(vi < 0 ? [] : flatCloth?.weights[vi])}; eye ${JSON.stringify(flat?.skins.default.eye.eye)}; planted, read with the opposite sense: hem1_ctl ${wrongCtl?.x},${wrongCtl?.y} (flat is 8,-6), eye ${wrongEye.x},${wrongEye.y} (flat is -4,-7); the level fixture flattened: ${levelSame ? 'its own numbers, length and rotation dropped' : 'DIFFERENT numbers'}`,
    'the chain suite and scripts/rig_oracle.ts hold the reference to flattenRig(built); every flat value is a plain world difference worked out in fixtures/rig.ts, and a flatten that turned the wrong way puts the turned offsets somewhere else',
  );

  const oriented = setupWorld(r.rig, dependencies);
  const reference = flat === null ? null : setupWorld(flat, dependencies);
  const landmarks = Object.entries(TURNED_EXPECT.world).every(([n, [x, y]]) => {
    const at = [oriented.bones.get(n), oriented.bones.get(`${n}${CONTROL_SUFFIX}`)].filter((p) => p !== undefined);
    return at.length > 0 && at.every((p) => Math.hypot(p[0] - x, p[1] - y) <= 1e-6);
  });
  const same = reference === null ? null : worldGaps(oriented, reference, 1e-6, dependencies);
  const plant = (edit: (bones: RigSpec['bones']) => void): { max: number; off: string[] } | null => {
    if (reference === null) return null;
    const bones = r.rig.bones.map((b) => ({ ...b }));
    edit(bones);
    return worldGaps(setupWorld({ ...r.rig, bones }, dependencies), reference, 1e-6, dependencies);
  };
  const ctlFlat = plant((bones) => {
    const c = bones.find((b) => b.name === 'hem1_ctl');
    if (c !== undefined) c.rotation = 0;
  });
  const linkToo = plant((bones) => {
    const l = bones.find((b) => b.name === 'hem1');
    if (l !== undefined) l.rotation = TURNED_EXPECT.oriented.hem1_ctl.rotation;
  });
  const named = (g: { off: string[] } | null): boolean => g !== null && g.off.some((o) => o.startsWith('bone bead ')) && g.off.some((o) => o.startsWith('region eye')) && g.off.some((o) => o.startsWith('cloth vertex '));
  say(
    'RG49_EVERY_SETUP_WORLD_POSITION_IS_THE_FLAT_FORMS_AND_A_CONTROL_OR_LINK_TURNED_WRONG_IS_NAMED',
    landmarks && same !== null && same.off.length === 0 && named(ctlFlat) && named(linkToo),
    `bone origins at their landmarks (controls at their bones'): ${landmarks}; against the flat form: ${same === null ? 'no flat form' : `${same.off.length} object(s) off, largest ${same.max.toExponential(2)}`}; planted, hem1_ctl left at rotation 0: ${ctlFlat?.off.length ?? 0} off (${ctlFlat?.off.slice(0, 3).join(', ') ?? ''}); planted, hem1 turned as well as its control: ${linkToo?.off.length ?? 0} off (${linkToo?.off.slice(0, 3).join(', ') ?? ''})`,
    'the ruling of #73: no bone, weighted vertex or region attachment moves; measured through rigc\'s own setup frames, every object of the turned build is where the flat form puts it to 1e-6, and the two ways of turning a link wrong — the turn left off the control, or put on the link as well — each move the bone under it, the weighted cloth and the region, by name',
  );

  const dir = temp('turned');
  try {
    const images = join(dir, 'images');
    mkdirSync(images, { recursive: true });
    for (const [f, img] of r.images) writeFileSync(join(images, f), encodePngBytes(img));
    const good = flat === null ? 'no flat form' : flatFormRender(join(dir, 'good'), r.rig, flat, r.motion, images);
    const upright = JSON.parse(JSON.stringify(r.rig)) as RigSpec;
    delete (upright.skins.default.eye.eye as RegionAttachment).rotation;
    const bad = flat === null ? 'no flat form' : flatFormRender(join(dir, 'unturned'), upright, flat, r.motion, images);
    say(
      'RG50_THE_TURNED_BUILD_RENDERS_AS_ITS_FLAT_FORM_AND_ONE_WITH_A_REGION_NOT_TURNED_BACK_DOES_NOT',
      typeof good !== 'string' && good.max <= FLAT_FORM_RENDER_CEILING && typeof bad !== 'string' && bad.max > FLAT_FORM_RENDER_CEILING,
      `turned vs flat: ${flatFormLine(good)}; planted, eye without its rotation vs flat: ${flatFormLine(bad)}`,
      `rendering is the instrument: rigc builds both forms as check does (a _ctl carrying a turn trips no rigc rule) and draws the setup pose and every idle frame, so the idle's rotate keys are shown to mean the same on the turned frames; the ceiling is ${FLAT_FORM_RENDER_CEILING} level(s), the one measured on the public examples (FLAT_FORM_RENDER_CEILING)`,
    );

    const refused = refusals(() => flattenRig(upright));
    const first = refused?.problems[0];
    say(
      'RG51_FLATTEN_REFUSES_A_REGION_ITS_ROTATION_DOES_NOT_TURN_UPRIGHT',
      refused !== null && refused.problems.length === 1 && first?.code === 'FLATTEN_REGION_UPRIGHT' && first.object === 'skins.default.eye.eye' && first.detail.includes('turned -90 degrees, with rotation absent'),
      refused === null ? 'flattened, no refusal' : refused.problems.map((p) => `${p.code}: ${p.object} — ${p.detail}`).join(' | '),
      'the flat form draws every region upright, so flattening a region the oriented rig draws turned would hand the oracle a picture the rig does not show; it is refused by name instead',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const track = (bone: string, prop: string): Record<string, unknown> => ({ bone, prop, amp: 0.01, period: 4, phase: 0, ...(prop.startsWith('scale') ? { base: 1 } : {}) });
  const withTrack = (cfg: () => Record<string, unknown>, bone: string, prop: string): CharacterConfig => {
    const c = cfg();
    (c.motion as { tracks: unknown[] }).tracks.push(track(bone, prop));
    return parseConfig(c);
  };
  const beadX = refusals(() => buildRig(withTrack(turnedConfig, 'bead', 'translatex'), rigParts(), rigImages()));
  const hemScale = refusals(() => buildRig(withTrack(turnedConfig, 'hem1', 'scaley'), rigParts(), rigImages()));
  const hemSlide = refusals(() => buildRig(withTrack(turnedConfig, 'hem0', 'translatey'), rigParts(), rigImages()));
  const levelScale = refusals(() => buildRig(withTrack(rigConfig, 'hem1', 'scaley'), rigParts(), rigImages()));
  const line = (e: PartsError | null): string => (e === null ? 'accepted' : e.problems.map((p) => `${p.code}: ${p.object} — ${p.detail.slice(0, 90)}…`).join(' | '));
  say(
    'RG52_A_KEY_A_TURNED_FRAME_WOULD_CHANGE_IS_REFUSED_BY_NAME_AND_ONE_ON_AN_UNTURNED_FRAME_IS_NOT',
    beadX?.problems.length === 1 &&
      beadX.problems[0].code === 'RIG_KEY_FRAME_UNTURNED' &&
      beadX.problems[0].object === 'config.motion.tracks[1] (bone "bead", translatex)' &&
      beadX.problems[0].detail.includes('its parent "hem1", which is turned -90 degrees') &&
      hemScale?.problems.length === 1 &&
      hemScale.problems[0].object === 'config.motion.tracks[1] (bone "hem1", scaley)' &&
      hemScale.problems[0].detail.includes('"hem1" is turned -90 degrees') &&
      hemSlide === null &&
      levelScale === null,
    `turned: translatex on bead -> ${line(beadX)}; scaley on hem1 -> ${line(hemScale)}; translatey on hem0 (its parent body is not turned) -> ${line(hemSlide)}; the level fixture, scaley on hem1 (turned by 0) -> ${line(levelScale)}`,
    'a rotate key turns a bone about its origin in any frame, but a translate key moves a bone along its parent\'s axes and a scale key stretches it along its own; on a turned frame those are directions the config did not write, so the key is refused rather than silently re-aimed — and the rule reads the turn, not the bone\'s kind: a level chain keeps every key',
  );

  const d = buildRig(turnedCfg(), rigParts(), rigImages(), undefined, 'direct');
  const dBy = new Map(d.rig.bones.map((b) => [b.name, b]));
  const dGap = worldGaps(setupWorld(d.rig, dependencies), oriented, 1e-6, dependencies);
  say(
    'RG53_IDLE_KEYS_DIRECT_PUTS_THE_TURN_ON_THE_LINK_AND_MOVES_NOTHING_THE_CTL_BUILD_PLACES',
    !d.rig.bones.some((b) => b.name.endsWith(CONTROL_SUFFIX)) &&
      dBy.get('hem0')?.rotation === TURNED_EXPECT.oriented.hem0_ctl.rotation &&
      dBy.get('hem0')?.length === 10 &&
      dBy.get('hem1')?.rotation === TURNED_EXPECT.oriented.hem1_ctl.rotation &&
      dBy.get('hem1')?.length === 6 &&
      dGap.off.length === 0 &&
      JSON.stringify(d.rig.skins) === JSON.stringify(r.rig.skins),
    `direct: hem0 ${dBy.get('hem0')?.rotation}/${dBy.get('hem0')?.length}, hem1 ${dBy.get('hem1')?.rotation}/${dBy.get('hem1')?.length}, ${d.rig.bones.length} bones; against ctl: ${dGap.off.length} object(s) off, largest ${dGap.max.toExponential(2)}; skins ${JSON.stringify(d.rig.skins) === JSON.stringify(r.rig.skins) ? 'identical' : 'DIFFERENT'}`,
    'under --idle-keys direct there is no control, so the link itself carries the turn and the lever; it stands where the control stood, so every weight and region is bound in the same frames and the skins are the same bytes',
  );
}
