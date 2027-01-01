import { withoutCheckRows } from '../../src/checkrow.ts';
import { failText } from '../support.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { foldsLines, rigStage } from '../../src/build.ts';
import { CLOTH_PARTS, CLOTH_RIG } from '../../fixtures/cloth.ts';
import { foldBonesTextWith } from '../../src/check-motion-folds.ts';
import { ACCEPTABLE_BARS, BARS, barsNotMet, drawingTurn, findRigc, FOLD_GROUPS_SHOWN, FOLD_LINE,
  FOLD_TRIANGLES_SHOWN, foldBonesText, type FoldsLine, foldsLine, LEVEL_BAR_DEGREES, LEVEL_LINE,
  packageRigc, preflightCheckPaths, gateGreen, readFoldSets, RIGC_GEOMETRY_VERSION, rigcRunnerAt, runCheck, STRESS_LINE, STRESS_RIGID,
  STRESS_TURNS,
} from '../../src/check.ts';
import { readMotionSeams, readMotionSeamBackground, motionSeamRequired, type MotionSeamPair, type MotionSeamLine } from '../../src/check-motion.ts';
import { type Problem } from '../../src/errors.ts';
import { type PartsFile } from '../../src/parts.ts';
import { propose, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { rigConfig, rigImages, rigParts, shoeConfig, shoeImages, shoeKick, shoeParts } from '../../fixtures/rig.ts';
import { ROOT, checkBarIs, codes, failLine, foldDocLineFaults, onlyFailedCheckBar, readJsonFile, readPartSet,
  refusals, runCli, spawnRigc, suiteRigc, temp, writeCheckRig, writeProposeFixture, writeRigFixture,
} from '../../selftest.ts';
import { summaryMatchesBarOutcomes } from './check-shared.ts';

function motionSidecarControls(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const home = join(dir, 'motion-boundaries');
  const set = { animation: 'idle', dir: 'idle', fps: 12, stride: 1, sampled: 1, written: 1 };
  const pair: MotionSeamPair = { pair: 'body|arm', a: 'body', b: 'arm', declared: ['test seam'] };
  const hit = { index: 0, time: 0, px: 3, cell: 1, box: [0, 0, 2, 2] };
  mkdirSync(join(home, 'idle'), { recursive: true });
  const writeSets = (sets: readonly typeof set[]): void => writeFileSync(join(home, 'frames.json'), JSON.stringify({ sets }));
  const writeHits = (frames: readonly unknown[]): void => writeFileSync(join(home, 'idle', 'seam.json'), JSON.stringify({
    spec: 'rigc-seam/1', animation: 'idle', fps: 12, pairs: [{ a: pair.a, b: pair.b, status: 'read', drawn: 1, banded: 1,
      opens: [0], gap: { frames }, ghost: { frames: [] }, gapOpen: { frames } }],
  }).replaceAll('"OVERFLOW_CELL"', '1e309'));
  const motion = (pairs: readonly MotionSeamPair[] = [pair]) => readMotionSeams(home, ['idle'], 12, pairs);
  const background = () => readMotionSeamBackground(home, ['idle'], 12, [pair]);
  writeSets([set]);
  writeHits([hit]);
  const observed = motion();
  const raw = background();
  const good = observed.length === 1 && observed[0].opens.join(',') === '0' && observed[0].max_px === 3 &&
    raw.length === 1 && raw[0].frames === 1 && raw[0].hits[0]?.px === 3;
  const check = (name: string, calls: ReadonlyArray<() => unknown>, detail: string, why: string): void => {
    const planted = calls.map(run => refusals(run));
    say(`CK1861_MOTION_${name}`, good && planted.every(error => error?.problems.some(p => p.code === 'FRAMES_SIDECAR' && p.detail.includes(detail))),
      `valid gap 3 / floor 2: ${good}; planted: ${planted.map(codes).join(' | ')}`, why);
  };
  writeSets([set, set]);
  check('DUPLICATE_ANIMATION_SET', [motion, background], 'one frame set', 'A sole animation set is read. Its duplicate makes the sidecar ambiguous for both readers.');
  writeSets([set]);
  check('SPARSE_REQUESTED_PAIR', [() => motion(new Array<MotionSeamPair>(1))], 'both slot names', 'Each requested position must name both slots. A hole cannot stand in for the requested pair.');
  writeHits([{ ...hit, cell: 'OVERFLOW_CELL' }]);
  check('NONFINITE_CELL', [motion, background], 'rigc-seam/1', 'JSON numeric overflow makes the cell size nonfinite. Both readers must refuse it.');
  writeHits([{ ...hit, box: [-Number.MAX_VALUE, 0, Number.MAX_VALUE, 2] }]);
  check('EXTREME_CELL_FLOOR', [motion], 'rigc-seam/1', 'Even finite endpoints can overflow the box length used by the one-cell floor.');
  writeHits([hit, hit]);
  check('DUPLICATE_RAW_FRAME', [motion, background], 'rigc-seam/1', 'One stock hit is read per kind and frame. A duplicate cannot be counted or silently reduced to a maximum.');

  const line: MotionSeamLine = { status: 'CLEAR', fps: 12, floor: '', pairs: [pair], animations: ['idle'], warnings: 0, rows: [] };
  const closed = { ...raw[0], hits: [] };
  const cleanProblems: Problem[] = [], duplicateProblems: Problem[] = [];
  const clean = motionSeamRequired(line, [closed], 'fixture requirements', cleanProblems);
  const duplicate = motionSeamRequired(line, [closed, raw[0]], 'fixture requirements', duplicateProblems);
  say('CK1861_MOTION_DUPLICATE_BACKGROUND_ROW', good && clean.status === 'PASS' && cleanProblems.length === 0 &&
    duplicate.status === 'FAIL' && duplicateProblems.some(p => p.code === 'CHECK_SEAM_OVER_MOTION_REQUIRED' && p.detail.includes('2 returned readings')),
    `single ${clean.status}; duplicate ${duplicate.status}`, 'One closed pair-animation reading passes. It cannot hide an opening in an ambiguous duplicate row.');
}

/**
 * Issue #337: which rigc ran. Six face-axis controls once failed on `"invariants" has a key this compiler does not
 * read: "axes"`, the refusal a rigc older than rig-c 2.40.0 (A51) gives, and no line said which rigc had run. A fake
 * rigc — a shell script in this case's own temp directory that says it is 2.33.0 and refuses every build with that
 * line — is put where {@link findRigc} reaches it from a tree with no install of its own beneath it, and every
 * refusal it causes is held to naming its path and version; the suites' own rigc is held to this package's.
 */
function runRigcIdentityCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const valid = refusals(() => preflightCheckPaths(['idle', 'turn'], ['front'], null));
  const pathCases: Array<[string, string[], string[], boolean, string]> = [
    ['EMPTY', [''], [], false, 'is empty'],
    ['DUPLICATE', ['idle', 'idle'], [], false, 'sibling scope "extremes"'],
    ['RETAINED', ['Idle', 'idle'], [], true, 'sibling scope "retained render sets"'],
    ['ALTERNATE', [], ['Side', 'side'], false, 'sibling scope "alternate set folders"'],
    ['LENGTH', [], ['a'.repeat(256)], false, 'encodes to 256 characters'],
  ];
  for (const [name, animations, sets, noExtremes, detail] of pathCases) {
    const error = refusals(() => preflightCheckPaths(animations, sets, null, noExtremes));
    const problem = error?.problems[0];
    say(`CK1775_PATH_${name}`, valid === null && error?.problems.length === 1 &&
      problem?.code === 'DIAGNOSTIC_PATH_SEGMENT' && problem.detail.includes(detail),
      JSON.stringify({ valid: valid?.problems ?? [], planted: error?.problems ?? [] }),
      'Distinct animation and alternate names pass. Each invalid sibling scope must refuse before rendering.');
  }
  const green = '  ..    49 assertions: 14 measured (14 passed, 0 failed)';
  const red = '  ..    49 assertions: 14 measured (13 passed, 1 failed)';
  const mixed = [[green, red], [red, green], [green, '  ..    49 assertions: truncated']];
  const readings = mixed.map(lines => gateGreen(0, lines));
  say('CK1775_ALL_GATE_SUMMARIES_REQUIRED', gateGreen(0, [green, green]) && readings.every(value => !value),
    JSON.stringify(readings), 'Every gate summary must parse and be green, including the first and the last.');

  const dir = temp('rigc-identity');
  try {
    const AXES = 'rigc compile error: "invariants" has a key this compiler does not read: "axes"';
    const fake = (at: string, version: string): string => {
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(
        at,
        `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${version}; echo "entry: cli.ts — @esotericsoftware/spine-core 4.3.13 present" >&2; exit 0; fi\necho '${AXES}' >&2\nexit 1\n`,
        { mode: 0o755 },
      );
      return at;
    };
    // The old rigc sits in <dir>/node_modules/.bin, above <dir>/nested, which has no install of its own: the shape of a
    // harness worktree under the main checkout's .claude/worktrees/ whose own `bun install` is missing or unfinished.
    const old = fake(join(dir, 'node_modules', '.bin', 'rigc'), '2.33.0');
    const older = fake(join(dir, 'older', 'rigc'), '1.3.0');
    const nested = join(dir, 'nested');
    const rig = join(nested, 'rig');
    writeCheckRig(rig);
    const walked = findRigc(nested, '');
    const pinned = refusals(() => packageRigc(nested));
    const oldCheck = refusals(() => runCheck(rig, join(dir, 'out-old'), rigcRunnerAt(old, spawnRigc), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const olderCheck = refusals(() => runCheck(rig, join(dir, 'out-older'), rigcRunnerAt(older, spawnRigc), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const own = packageRigc(ROOT);
    // TY10 holds this actual CLI version to the installed manifest; check reads generated data only.
    const ownVersionCall = spawnRigc(own, ['--version']);
    const ownVersion = ownVersionCall.out.trim().split('\n')[0];
    const live = rigcRunnerAt(suiteRigc(), spawnRigc);
    const liveVersion = live(['--version']);
    const liveFailed = live(['build', '--rig', join(dir, 'missing', 'rig.json'), '--motion', join(dir, 'missing', 'motion.json'), '--out', join(dir, 'missing', 'build')]);
    const liveHelp = live(['--help']);
    const oldClause = `; rigc 2.33.0 at ${old} ran it`;
    const ownAt = `rigc ${ownVersion} at ${own}`;
    say(
      'CK307_A_REFUSAL_FROM_AN_OLD_RIGC_NAMES_ITS_PATH_AND_VERSION_AND_THE_SUITES_RUN_THE_PACKAGES_OWN',
      walked === old &&
        pinned?.problems.length === 1 &&
        pinned.problems[0].code === 'CHECK_RIGC_PACKAGE' &&
        pinned.problems[0].object === join(nested, 'node_modules', '.bin', 'rigc') &&
        (oldCheck?.problems.length ?? 0) > 0 &&
        (oldCheck?.problems ?? []).every((q) => q.code === 'CHECK_RIGC_GREEN' && q.detail.endsWith(oldClause)) &&
        (oldCheck?.problems.some((q) => q.detail.includes(AXES)) ?? false) &&
        olderCheck?.problems.length === 1 &&
        olderCheck.problems[0].code === 'CHECK_RIGC_VERSION' &&
        olderCheck.problems[0].detail.startsWith(`is 1.3.0; rigc 1.3.0 at ${older} ran it; rig-c ${RIGC_GEOMETRY_VERSION} or later is required`) &&
        ownVersionCall.status === 0 && ownVersion.length > 0 &&
        suiteRigc() === own &&
        packageRigc(ROOT) === own &&
        liveVersion.ran === ownAt &&
        liveFailed.status !== 0 &&
        liveFailed.ran === ownAt &&
        liveHelp.status === 0 &&
        liveHelp.ran === undefined &&
        failText('X', 'd', ownAt) === `  FAIL  X: d [this suite ran ${ownAt}]` &&
        failText('X', 'd', null) === '  FAIL  X: d',
      `planted, a rigc in a directory above a tree with no install: findRigc from the tree finds ${relative(dir, walked)}, packageRigc refuses ${codes(pinned)}; check through the 2.33.0 fake: ${(oldCheck?.problems ?? []).map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ') || 'accepted'}; through a 1.3.0 fake: ${(olderCheck?.problems ?? []).map((q) => `${q.code}: ${q.detail.slice(0, 120)}`).join(' | ') || 'accepted'} | the positive: the suites' rigc ${relative(ROOT, suiteRigc())}; --version ran "${liveVersion.ran ?? 'unsaid'}"; a build of a missing rig, exit ${liveFailed.status}, ran "${liveFailed.ran ?? 'unsaid'}"; a green --help, exit ${liveHelp.status}, carries ${liveHelp.ran === undefined ? 'no identity' : `"${liveHelp.ran}"`}`,
      "issue #337: the face-axis controls failed once on the refusal a rigc older than rig-c 2.40.0 gives, and nothing said which rigc it was. Every refusal quoting a rigc call now ends with the rigc that ran it, path and version (the `rigc <version> at <path>` line check prints), read once per runner and only when a call fails; the suites run this package's own node_modules/.bin/rigc, resolved from the package root and nowhere above it, where findRigc — which a user's install needs — walks up to whatever sits above a tree that has none. The fake's refusal line is the issue's wording; no rig-c 2.33.0 output was captured",
    );

    const fx = writeRigFixture(join(dir, 'stage'), rigConfig());
    const stage = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out: join(dir, 'stage', 'out') }, rigcRunnerAt(old, spawnRigc), join(dir, 'stage', 'scratch'), () => {}));
    say(
      'CK308_THE_RIG_STAGES_GATE_REFUSAL_FROM_AN_OLD_RIGC_NAMES_ITS_PATH_AND_VERSION',
      (stage?.problems.length ?? 0) > 0 &&
        (stage?.problems ?? []).every((q) => q.code === 'RIG_RIGC_GREEN' && q.detail.includes(AXES) && q.detail.includes(oldClause)) &&
        !existsSync(join(dir, 'stage', 'out', 'rig.json')),
      `rig stage through the 2.33.0 fake: ${(stage?.problems ?? []).map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ') || 'accepted'}; rig.json written: ${existsSync(join(dir, 'stage', 'out', 'rig.json'))}`,
      "issue #337: the rig stage's gate is rigc's build, and its refusal is where the face-axis rig's `axes` would be refused by an older rigc; it names that rigc beside rigc's own line, and nothing is written",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #348: FEET_STAY_LEVEL, through the CLI on the shoe-on-a-shin fixture (fixtures/rig.ts, every figure derived
 * there): `kick` turns `shin` and back over 1 s, so at 12 fps 13 frames are read, of which the 11 between t = 0 and
 * t = 1 have `shin` turned. Inheriting normally the shoe turns with the shin; with `inherit: "noRotationOrReflection"`
 * on `foot` it does not. The skeleton stores its numbers as float32, so a turn of 30 reads 30.000001 [observed]; the
 * controls hold the figure within 0.001 of the hand value for that reason alone.
 */
function runFeetLevelCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('feet-level');
  try {
    const checked = (label: string, inherit: string | undefined, degrees: number | null, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const c = shoeConfig(inherit, degrees !== null);
      edit(c);
      const f = writeRigFixture(join(dir, label), c, shoeImages(), shoeParts());
      if (degrees !== null) {
        mkdirSync(join(dir, label, 'anims'), { recursive: true });
        writeFileSync(join(dir, label, 'anims', 'extra.json'), `${JSON.stringify(shoeKick(degrees), null, 2)}\n`);
      }
      const rr = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, label, 'rig')]);
      if (rr.status !== 0) return { status: rr.status, out: rr.out, fig: null };
      const r = runCli(['check', '--rig', join(dir, label, 'rig'), '--parts', f.parts, '--out', join(dir, label, 'out')]);
      return { ...r, fig: readJsonFile(join(dir, label, 'out', 'check.json')) };
    };
    const lineOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[LEVEL_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const footOf = (fig: Record<string, unknown> | null): Record<string, unknown> => ((lineOf(fig)?.feet as Array<Record<string, unknown>> | undefined)?.[0] ?? {});
    const worstOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (footOf(fig).worst as Record<string, unknown> | null) ?? {};
    const near = (v: unknown, want: number): boolean => typeof v === 'number' && Math.abs(v - want) < 0.001;
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';
    const show = (r: { status: number; out: string; fig: Record<string, unknown> | null }): string =>
      `exit ${r.status}, ${String(lineOf(r.fig)?.status ?? 'absent')}, foot ${JSON.stringify(footOf(r.fig))}, "${summary(r.out)}"`;

    // CK405 — the planted tilt (the shoe rides the shin) and the positive (inherit declared).
    const tilted = checked('tilted', undefined, 30);
    const level = checked('level', 'noRotationOrReflection', 30);
    const tiltFail = failLine(tilted.out, `CHECK_${LEVEL_LINE}`);
    const keys = level.fig === null ? [] : Object.keys(level.fig);
    say(
      'CK405_A_SHOE_THAT_TURNS_WITH_ITS_SHIN_FAILS_NAMING_THE_BONE_AND_WITH_INHERIT_DECLARED_IT_PASSES',
      tilted.status === 1 &&
        onlyFailedCheckBar(tilted.fig, LEVEL_LINE) &&
        lineOf(tilted.fig)?.status === 'FAIL' &&
        footOf(tilted.fig).bone === 'foot' &&
        footOf(tilted.fig).hangs_from === 'shin' &&
        footOf(tilted.fig).frames_posed === 11 &&
        near(worstOf(tilted.fig).degrees, 30) &&
        worstOf(tilted.fig).frame === 6 &&
        worstOf(tilted.fig).turned === 'shin' &&
        tiltFail !== null &&
        tiltFail.includes('footwear part "shoe" on bone "foot" (hangs from "shin")') &&
        tiltFail.includes('"shin" is turned 30 degrees from its setup pose') &&
        tiltFail.includes(`within ±${LEVEL_BAR_DEGREES} degrees of level (its setup pose) is required`) &&
        tiltFail.includes("HQ's line (rig-c/parts#347 ruling 4)") &&
        tiltFail.includes('through "foot" (inherit normal)') &&
        tiltFail.endsWith(`(see rig-parts guide CHECK_${LEVEL_LINE})`) &&
        level.status === 0 &&
        lineOf(level.fig)?.status === 'PASS' &&
        footOf(level.fig).frames_posed === 11 &&
        near(worstOf(level.fig).degrees, 0) &&
        JSON.stringify(withoutCheckRows(worstOf(level.fig).through)) === '[{"bone":"foot","inherit":"noRotationOrReflection"}]' &&
        keys.indexOf(LEVEL_LINE) === keys.indexOf(FOLD_LINE) + 1 &&
        summary(level.out).startsWith('check: PASS; 7 of ') &&
        summaryMatchesBarOutcomes(summary(level.out), level.fig),
      `tilted: ${show(tilted)}; ${tiltFail?.trim().slice(0, 400) ?? 'no FAIL line'}… | level: ${show(level)}; key after ${keys[keys.indexOf(LEVEL_LINE) - 1] ?? 'nothing'}`,
      "issue #348: a foot bone inheriting its shin's rotation tilts the shoe exactly as far as the shin turns (#347's measurement), which no bar saw; read off rig-c's posed geometry, the planted 30-degree kick fails naming the part, the foot bone, the shin and the inherit the turn came through, and the same kick with the foot declared noRotationOrReflection holds the shoe at its setup angle. The bar is HQ's ±10 degrees and is printed as HQ's",
    );

    // CK406 — the bar reads the angle, not the declaration: an 8-degree kick inheriting normally passes.
    const small = checked('small', undefined, 8);
    say(
      'CK406_A_SHOE_THAT_TURNS_WITH_ITS_SHIN_BY_LESS_THAN_THE_BAR_PASSES_WITH_THE_TURN_WRITTEN',
      small.status === 0 && lineOf(small.fig)?.status === 'PASS' && near(worstOf(small.fig).degrees, 8) && worstOf(small.fig).turned === 'shin',
      `8-degree kick, inherit absent: ${show(small)}`,
      "issue #348: the check holds the drawing's angle, not a mode — a shoe that rides its shin by 8 degrees is within HQ's ±10, and the turn is written so the margin can be read",
    );

    // CK407 — no frame turns the shin (the idle alone): SKIP with the reason, not counted as measured.
    const still = checked('still', undefined, null);
    say(
      'CK407_WITH_NO_FRAME_TURNING_A_BONE_ABOVE_THE_FOOT_THE_LINE_SAYS_SKIP_AND_IS_NOT_COUNTED',
      still.status === 0 &&
        lineOf(still.fig)?.status === 'SKIP' &&
        String(lineOf(still.fig)?.reason).startsWith('no frame of "idle" turns a bone above "foot" (which "shoe" rides)') &&
        footOf(still.fig).frames_posed === 0 &&
        summary(still.out).includes(`skipped (`) &&
        summary(still.out).includes(LEVEL_LINE),
      `the idle alone: ${show(still)}; reason ${String(lineOf(still.fig)?.reason)}`,
      'a foot no frame poses was never seen while its leg moved; that is an absence, said by name, never a pass',
    );

    // CK408 — a shoe on root hangs from nothing: no line, and the beside-the-idle sentence is the one before #348.
    const rooted = checked('rooted', undefined, 30, (c) => {
      c.regions = { leg: 'shin', shoe: 'root' };
    });
    const beside = rooted.out.split('\n').find((l) => l.includes('beside the idle:')) ?? '';
    say(
      'CK408_A_SHOE_ON_ROOT_HANGS_FROM_NOTHING_SO_NO_LINE_IS_WRITTEN_AND_NOTHING_ELSE_MOVES',
      rooted.status === 0 && rooted.fig !== null && !(LEVEL_LINE in rooted.fig) && !rooted.out.includes(`${LEVEL_LINE}:`) && beside.endsWith(`${FOLD_LINE} reads each for folds, every other bar here reads the idle`) && summary(rooted.out).startsWith('check: PASS; 6 of ') &&
        summaryMatchesBarOutcomes(summary(rooted.out), rooted.fig),
      `shoe on root: ${show(rooted)}; ${beside.trim()}`,
      'every public example carries its shoes on root; a rig with no foot under another bone writes the check.json keys and the lines it wrote before (the chain suite holds the examples\' check.json)',
    );

    // CK409 — the instrument by hand, and the bar's place among the bars.
    const sq = [-1, -1, 1, -1, 1, 1, -1, 1];
    const turnBy = (deg: number): number[] => {
      const a = (deg * Math.PI) / 180;
      const out: number[] = [];
      for (let i = 0; i < sq.length; i += 2) out.push(sq[i] * Math.cos(a) - sq[i + 1] * Math.sin(a) + 5, sq[i] * Math.sin(a) + sq[i + 1] * Math.cos(a) - 3);
      return out;
    };
    const t30 = drawingTurn(sq, turnBy(30));
    const tm12 = drawingTurn(sq, turnBy(-12));
    const point = drawingTurn([2, 2], [3, 3]);
    const notMet = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0, [LEVEL_LINE]: { status: 'FAIL' } });
    say(
      'CK409_THE_DRAWINGS_TURN_IS_THE_LEAST_SQUARES_ROTATION_AND_A_FAILED_LEVEL_LINE_IS_A_BAR_NOT_MET',
      t30 !== null && Math.abs(t30 - 30) < 1e-9 && tm12 !== null && Math.abs(tm12 + 12) < 1e-9 && point === null && JSON.stringify(notMet) === JSON.stringify([LEVEL_LINE]) && ACCEPTABLE_BARS.includes(LEVEL_LINE),
      `a unit square turned 30 and moved: ${String(t30)}; turned -12: ${String(tm12)}; one point: ${String(point)}; barsNotMet of a FAIL line: ${JSON.stringify(notMet)}; compose may accept it: ${ACCEPTABLE_BARS.includes(LEVEL_LINE)}`,
      'by definition: a rigid turn of a centred set by a reads back a (atan2 of sin a and cos a times the same sum), whatever it was moved by; one point has no direction. A FAIL is a bar not met, which compose --accept may take as it takes the fold bar',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function checkSharedFoldVertices(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const rigWith = (weights: unknown[]) => ({
    bones: [{ name: 'a' }, { name: 'b' }, { name: 'z' }],
    skins: { default: { cloth: { cloth: { triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4], weights } } } },
  });
  const shared = [{ bone: 'a', weight: 0.5 }, { bone: 'z', weight: 0.5 }];
  const other = [{ bone: 'b', weight: 1 }];
  const read = (weights: unknown[]) => foldBonesTextWith(() => 'edges', () => '', rigWith(weights), {}, 'cloth', 'cloth', 4, [0, 1, 2]);
  const control = read([shared, other, other, other, other]);
  const unmapped = read([shared, other, other, other, [{ bone: 'z', weight: null }]]);
  const nextMesh = read([[{ bone: 'z', weight: 1 }], other, other, other, other]);
  const head = 'at worst frame 4 the 3 folded triangle(s) hang on, by the bone each vertex weighs most: ';
  say('CK1877_SHARED_FOLD_VERTICES_KEEP_WEIGHT_ORDER_AND_MESH_SCOPE',
    control === head + 'triangles 0, 1, 2 dominated by "a", "b" (triangle 0, vertices 0 1 2: edges)' &&
      unmapped === head + 'triangles 0, 1 dominated by "a", "b" (triangle 0, vertices 0 1 2: edges); triangle 2 (vertices 0 3 4: edges)' &&
      nextMesh === head + 'triangles 0, 1, 2 dominated by "b", "z" (triangle 0, vertices 0 1 2: edges)',
    JSON.stringify({ control, unmapped, nextMesh }),
    'The first of two equal weights wins on the shared vertex. A vertex with no valid weight leaves its own group, and the next mesh resolves its own weights.');
}

/**
 * Issue #320: ANIMATIONS_DO_NOT_FOLD, through the CLI on the rig stage's own
 * fixture (fixtures/rig.ts). `cloth` is a 12-triangle mesh weighted to the
 * chain `hem`; `nod` turns `body` 6 degrees and back, which carries the whole
 * cloth rigidly, so no triangle turns over. The planted `bend` translates
 * `hem1` 40 px to the left at its peak: the cloth's vertices move by their
 * `hem1` weight times that, so a column weighted more to `hem1` passes one
 * weighted less (fixtures/rig.ts: 0.2 at `hem0`'s origin, more toward the tip)
 * and the triangles between them turn over. Which triangles and frames is
 * rigc's reading and is not asserted; that `bend` folds `cloth` and `nod`
 * folds nothing is.
 */
function runAnimationFoldCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  checkSharedFoldVertices(say);
  const dir = temp('animation-folds');
  try {
    motionSidecarControls(dir, say);
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [6] }, { t: 1, v: [0] }] }] };
    const bend = { duration: 1, tracks: [{ bone: 'hem1', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.5, v: [-40, 0] }, { t: 1, v: [0, 0] }] }] };
    const rigged = (name: string, animations: Record<string, unknown>, shape?: (c: Record<string, unknown>) => void): { rig: string; parts: string; status: number } => {
      const c = rigConfig();
      if (shape !== undefined) shape(c);
      // An empty table is the idle alone (CK364): the config names no animations_from at all.
      if (Object.keys(animations).length > 0) (c.motion as Record<string, unknown>).animations_from = 'anims/extra.json';
      // Issue #323: the fixture's one torso part, `cloth` (full:topwear), is read by BREATH_VISIBLE now that a figure with no
      // footwear has its torso half measured; rigConfig's idle sways only the hem (heat mean 3.678 < 3.809), so these cases
      // give the torso the breath a figure has — `body` translatey, amplitude 1 over the idle's 4 s (35.068) — and the fold
      // bar is the only one a case here fails (but CK364's planted idle, whose collapsed edges fail TEXTURE_STRETCH too).
      ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'body', prop: 'translatey', amp: 1, period: 4, phase: 0 });
      const f = writeRigFixture(join(dir, name), c);
      if (Object.keys(animations).length > 0) {
        mkdirSync(join(dir, name, 'anims'), { recursive: true });
        writeFileSync(join(dir, name, 'anims', 'extra.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations }, null, 2)}\n`);
      }
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, name, 'rig')]);
      return { rig: join(dir, name, 'rig'), parts: f.parts, status: r.status };
    };
    const checked = (label: string, rig: { rig: string; parts: string }, extra: string[] = []): { status: number; out: string; fig: Record<string, unknown> | null; outDir: string } => {
      const outDir = join(dir, `${label}-out`);
      const r = runCli(['check', '--rig', rig.rig, '--parts', rig.parts, '--out', outDir, ...extra]);
      return { ...r, fig: readJsonFile(join(outDir, 'check.json')), outDir };
    };
    const foldOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[FOLD_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const rows = (fig: Record<string, unknown> | null): Array<Record<string, unknown>> => (Array.isArray(foldOf(fig)?.folding) ? (foldOf(fig)?.folding as Array<Record<string, unknown>>) : []);
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';
    const foldPrinted = (out: string): string[] => out.split('\n').filter((l) => l.startsWith(`  ${FOLD_LINE}: `) || l.startsWith('    folds  '));

    // CK243 — the positive control (nod alone) and the planted fold (nod and bend).
    const calm = rigged('calm', { nod });
    const folded = rigged('folded', { nod, bend });
    const ok = checked('calm', calm);
    const red = checked('folded', folded);
    const okKeys = ok.fig === null ? [] : Object.keys(ok.fig);
    const redRows = rows(red.fig);
    const redFail = failLine(red.out, `CHECK_${FOLD_LINE}`);
    const rigcLine = String(redRows[0]?.line ?? '');
    say(
      'CK243_AN_ANIMATION_BESIDE_THE_IDLE_THAT_FOLDS_A_MESH_FAILS_CHECK_IN_RIGCS_WORDS_AND_ONE_THAT_DOES_NOT_PASSES',
      calm.status === 0 &&
        folded.status === 0 &&
        ok.status === 0 &&
        foldOf(ok.fig)?.status === 'PASS' &&
        rows(ok.fig).length === 0 &&
        JSON.stringify(foldOf(ok.fig)?.animations) === '["idle","nod"]' &&
        foldOf(ok.fig)?.fps === 12 &&
        okKeys.indexOf(FOLD_LINE) === okKeys.indexOf('TEXTURE_STRETCH') + 1 &&
        summary(ok.out).startsWith('check: PASS; ') &&
        summaryMatchesBarOutcomes(summary(ok.out), ok.fig) &&
        !existsSync(join(ok.outDir, '_folds')) &&
        red.status === 1 &&
        red.fig?.PASS === false &&
        foldOf(red.fig)?.status === 'FAIL' &&
        onlyFailedCheckBar(red.fig, FOLD_LINE) &&
        JSON.stringify(foldOf(red.fig)?.animations) === '["idle","nod","bend"]' &&
        redRows.length === 1 &&
        redRows[0].animation === 'bend' &&
        redRows[0].slot === 'cloth' &&
        redRows[0].declared === null &&
        rigcLine.startsWith('"bend": mesh "cloth" (slot "cloth") folds on ') &&
        rigcLine.includes(' at 12 fps; worst frame ') &&
        foldOf(red.fig)?.folding_undeclared === 1 &&
        redFail !== null &&
        redFail.includes('animation "bend", mesh "cloth" (slot "cloth")') &&
        redFail.includes(rigcLine) &&
        redFail.includes('may_fold') &&
        foldPrinted(red.out).some((l) => l === `    folds  ${rigcLine}`) &&
        summary(red.out).startsWith('check: FAIL — 1 bar(s) not met; ') &&
        !existsSync(join(red.outDir, '_folds')),
      `nod alone: exit ${ok.status}, ${String(foldOf(ok.fig)?.status)}, key after ${okKeys[okKeys.indexOf(FOLD_LINE) - 1] ?? 'nothing'}, "${summary(ok.out)}"; planted bend: exit ${red.status}, ${String(foldOf(red.fig)?.status)}, ${redRows.length} row(s) ${redRows.map((r) => `${String(r.animation)}/${String(r.slot)}`).join(', ')}; ${redFail?.trim().slice(0, 200) ?? 'no FAIL line'}…; "${summary(red.out)}"; scratch ${existsSync(join(red.outDir, '_folds')) ? 'LEFT' : 'removed'}`,
      "issue #320: check read the animations beside the idle for nothing, so a gesture that turned a garment's triangles over passed with PASS printed; rigc render --folds over every animation is the reading, its line is quoted verbatim in the FAIL, check.json and the console, and the bar counts once in the summary where it is written (since issue #333 on every rig whose motion holds an animation, the idle read first — CK01's keys, CK364, and the examples' check.json in the chain suite)",
    );

    // CK244 — a fold the art means, declared in the requirements file, is named with its why and not held; a declaration that excepts nothing fails.
    const reqFile = (name: string, mayFold: unknown[]): string => {
      const p = join(dir, `${name}.json`);
      writeFileSync(p, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], may_fold: mayFold }, null, 2)}\n`);
      return p;
    };
    const why = 'the hem is meant to tuck under itself on the bend';
    const declared = checked('declared', folded, ['--requirements', reqFile('declared', [{ slot: 'cloth', animation: 'bend', why }])]);
    const stale = checked('stale', folded, ['--requirements', reqFile('stale', [{ slot: 'cloth', animation: 'bend', why }, { slot: 'cloth', animation: 'nod', why: 'no reason' }])]);
    const declaredRows = rows(declared.fig);
    const staleFail = failLine(stale.out, `CHECK_${FOLD_LINE}`);
    say(
      'CK244_A_FOLD_DECLARED_IN_MAY_FOLD_IS_NAMED_WITH_ITS_WHY_AND_NOT_HELD_AND_A_DECLARATION_THAT_EXCEPTS_NOTHING_FAILS',
      declared.status === 0 &&
        foldOf(declared.fig)?.status === 'PASS' &&
        declaredRows.length === 1 &&
        declaredRows[0].declared === why &&
        foldOf(declared.fig)?.folding_undeclared === 0 &&
        foldPrinted(declared.out).some((l) => l.startsWith('    folds  "bend": mesh "cloth"') && l.endsWith(` — declared in may_fold: ${why}`)) &&
        stale.status === 1 &&
        foldOf(stale.fig)?.status === 'FAIL' &&
        JSON.stringify(withoutCheckRows(foldOf(stale.fig)?.declared_not_folding)) === '[{"slot":"cloth","animation":"nod"}]' &&
        staleFail !== null &&
        staleFail.includes('may_fold (slot "cloth", animation "nod")') &&
        staleFail.includes('reads no folded triangle on slot "cloth" in animation "nod"'),
      `declared: exit ${declared.status}, ${String(foldOf(declared.fig)?.status)}, row declared ${JSON.stringify(declaredRows[0]?.declared ?? null)}; planted, nod declared too: exit ${stale.status}, ${staleFail?.trim().slice(0, 220) ?? 'no FAIL line'}`,
      "issue #320, HQ's reading: a fold the art means (a sleeve hidden behind the body) is the author's to accept, by slot and animation with a reason, as rig-c's invariants.deformMayFold is — and, as rig-c refuses an exemption that exempts nothing, an entry that matches no fold fails rather than sitting in the file after the fold it excused is gone",
    );

    // CK521 — issues #556, #1554: check --requirements, no config in play, records the file it read first in the requirements block —
    // the path relative to --out, the sha256 of its bytes and its top-level keys; check without the flag writes no requirements block.
    const declaredPath = join(dir, 'declared.json');
    const reqBlock = (declared.fig?.requirements ?? null) as Record<string, unknown> | null;
    const fileRecord = (reqBlock?.file ?? null) as Record<string, unknown> | null;
    const declaredSha = createHash('sha256').update(readFileSync(declaredPath)).digest('hex');
    say(
      'CK521_CHECK_REQUIREMENTS_RECORDS_THE_FILE_AS_TYPED_WITH_ITS_SHA256_AND_KEYS_AND_NO_FLAG_WRITES_NO_REQUIREMENTS_BLOCK',
      declared.status === 0 &&
        reqBlock !== null &&
        Object.keys(reqBlock)[0] === 'file' &&
        JSON.stringify(fileRecord) === JSON.stringify({ path: '../declared.json', sha256: declaredSha, keys: ['spec', 'fps', 'requirements', 'may_fold'] }) &&
        resolve(declared.outDir, String(fileRecord?.path ?? '')) === resolve(declaredPath) &&
        ok.status === 0 &&
        ok.fig !== null &&
        !('requirements' in ok.fig) &&
        red.fig !== null &&
        !('requirements' in red.fig),
      `with --requirements: requirements block keys [${reqBlock === null ? '' : Object.keys(reqBlock).join(', ')}], file ${JSON.stringify(fileRecord === null ? null : { ...fileRecord, sha256: String(fileRecord.sha256).slice(0, 16) })} (file sha256 ${declaredSha.slice(0, 16)}); without the flag: requirements ${ok.fig !== null && 'requirements' in ok.fig ? 'WRITTEN' : 'absent'} (calm), ${red.fig !== null && 'requirements' in red.fig ? 'WRITTEN' : 'absent'} (folded)`,
      'issues #556, #1554: a check that measured against a requirements file says which, by its path relative to --out and the digest of the bytes read, so a reader can resolve the file from --out alone; a check given none writes what it wrote before',
    );

    // CK245 — with a physics constraint the folds are read with physics on and off side by side, and the keys' fold still fails.
    const physical = join(dir, 'folded', 'rig');
    const rigText = readFileSync(join(physical, 'rig.json'), 'utf8');
    const withPhys = JSON.parse(rigText) as { constraints?: unknown[] };
    withPhys.constraints = [...(withPhys.constraints ?? []), { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 }];
    writeFileSync(join(physical, 'rig.json'), `${JSON.stringify(withPhys, null, 2)}\n`);
    const phys = checked('physics', folded);
    writeFileSync(join(physical, 'rig.json'), rigText);
    const physFail = failLine(phys.out, `CHECK_${FOLD_LINE}`);
    const physRow = rows(phys.fig)[0];
    say(
      'CK245_WITH_A_PHYSICS_CONSTRAINT_THE_FOLDS_ARE_READ_WITH_PHYSICS_ON_AND_OFF_SIDE_BY_SIDE_AND_THE_KEYS_FOLD_STILL_FAILS',
      phys.status === 1 &&
        foldOf(phys.fig)?.physics_left_out === 1 &&
        rows(phys.fig).length === 1 &&
        physRow?.animation === 'bend' &&
        physRow?.physics_on !== null &&
        physRow?.physics_off !== null &&
        Array.isArray(physRow?.physics_constraints) &&
        physRow.physics_constraints.length === 0 &&
        physFail !== null &&
        physFail.includes('rigc render --folds at 12 fps, with its 1 physics constraint(s) on and off (physics on: ') &&
        physFail.includes('; physics off: ') &&
        physFail.includes('): "bend": mesh "cloth"') &&
        Array.isArray(phys.fig?.loop_physics) &&
        !existsSync(join(phys.outDir, '_loop')) &&
        !existsSync(join(phys.outDir, '_folds')),
      `exit ${phys.status}; physics_left_out ${String(foldOf(phys.fig)?.physics_left_out)}; ${physFail?.trim().slice(0, 220) ?? 'no FAIL line'}…; loop_physics ${JSON.stringify(phys.fig?.loop_physics ?? null)}; scratch _loop ${existsSync(join(phys.outDir, '_loop')) ? 'LEFT' : 'removed'}`,
      'issue #320, #363: when the rig declares a physics constraint, check poses the animations with physics on and off side by side, reporting both in check.json and the console, and a fold present with physics on and off alike still fails',
    );

    // CK505 — issue #363: a physics constraint tuned to flip a skirt (inertia 0.75, strength 100, damping 0.975 on all
    // nine links) fails ANIMATIONS_DO_NOT_FOLD naming the mesh, the physics constraints on its bones, and the worst
    // frame, with physics_on and physics_off reported side by side; the demo's skirt physics (inertia 0.2, strength
    // 180 / 148.5 / 117, damping 0.85 on all nine links) passes on the same hop.
    const skirtDir = join(dir, 'skirt-phys');
    mkdirSync(skirtDir, { recursive: true });
    const skirtParts = join(skirtDir, 'parts');
    writeProposeFixture(skirtParts, CLOTH_PARTS, CLOTH_RIG);
    const skirtProp = propose(readPartSet(skirtParts), undefined, null, DEFAULT_GRID_RULE, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const skirtHop = {
      duration: 1.0,
      tracks: [{ bone: 'root', property: 'translatey', keys: [{ t: 0, v: [0] }, { t: 0.25, v: [48] }, { t: 0.5, v: [0] }, { t: 1.0, v: [0] }] }],
    };
    writeFileSync(join(skirtDir, 'animations.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations: { hop: skirtHop } }, null, 2)}\n`);
    const skirtLinks = ['skirt_r0', 'skirt_r1', 'skirt_r2', 'skirt_c0', 'skirt_c1', 'skirt_c2', 'skirt_l0', 'skirt_l1', 'skirt_l2'];
    const skirtRig = (label: string, inertia: number, strength: number | readonly number[], damping: number): { rig: string; parts: string; status: number } => {
      const constraints = skirtLinks.map((b, i) => ({
        type: 'physics',
        name: `${b}_phys`,
        bone: b,
        rotate: 1,
        inertia,
        strength: typeof strength === 'number' ? strength : strength[i % 3],
        damping,
        mass: 1,
        mix: 1,
      }));
      const cfg = {
        key: label,
        assemble: { rig_scale: 0.5, plan: CLOTH_PARTS.map((p) => { const [r, t] = p.from.split(':'); return [p.name, r, t]; }) },
        bones: skirtProp.bones,
        meshes: skirtProp.meshes,
        regions: skirtProp.regions,
        constraints,
        motion: { ...skirtProp.motion, animations_from: 'animations.json' },
      };
      const cfgPath = join(skirtDir, `${label}.json`);
      writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
      const outRig = join(skirtDir, `rig-${label}`);
      const r = runCli(['rig', '--config', cfgPath, '--parts', skirtParts, '--out', outRig]);
      return { rig: outRig, parts: skirtParts, status: r.status };
    };
    const demoSkirt = skirtRig('demo-skirt', 0.2, [180, 148.5, 117], 0.85);
    const flipSkirt = skirtRig('flip-skirt', 0.75, 100, 0.975);
    const demoChk = checked('demo-skirt', demoSkirt);
    const flipChk = checked('flip-skirt', flipSkirt);
    const flipRow = rows(flipChk.fig)[0] as {
      animation?: string;
      slot?: string;
      attachment?: string;
      frames?: number;
      worst_frame?: number;
      worst_triangles?: number;
      triangles?: number;
      physics_on?: { frames?: number; worst_frame?: number; worst_triangles?: number; line?: string } | null;
      physics_off?: unknown;
      physics_constraints?: string[];
    } | undefined;
    const flipFail = failLine(flipChk.out, `CHECK_${FOLD_LINE}`);
    const expectedPhysNames = skirtLinks.map((b) => `${b}_phys on ${b}`);
    say(
      'CK505_A_PHYSICS_CONSTRAINT_THAT_FLIPS_A_SKIRT_FAILS_ANIMATIONS_DO_NOT_FOLD_WITH_ON_AND_OFF_SIDE_BY_SIDE_AND_THE_DEMOS_PHYSICS_PASSES',
      demoSkirt.status === 0 &&
        flipSkirt.status === 0 &&
        demoChk.status === 0 &&
        foldOf(demoChk.fig)?.status === 'PASS' &&
        foldOf(demoChk.fig)?.physics_left_out === 9 &&
        rows(demoChk.fig).length === 0 &&
        flipChk.status === 1 &&
        foldOf(flipChk.fig)?.status === 'FAIL' &&
        foldOf(flipChk.fig)?.physics_left_out === 9 &&
        rows(flipChk.fig).length === 1 &&
        flipRow?.animation === 'hop' &&
        flipRow?.slot === 'skirt' &&
        flipRow?.attachment === 'skirt' &&
        flipRow?.physics_on !== null &&
        flipRow?.physics_on !== undefined &&
        (flipRow.physics_on.frames ?? 0) > 0 &&
        flipRow?.physics_off === null &&
        JSON.stringify(flipRow?.physics_constraints) === JSON.stringify(expectedPhysNames) &&
        flipFail !== null &&
        flipFail.includes('animation "hop", mesh "skirt" (slot "skirt")') &&
        flipFail.includes(`physics on: ${String(flipRow?.frames)} frame(s), worst frame ${String(flipRow?.worst_frame)} (${String(flipRow?.worst_triangles)}/${String(flipRow?.triangles)} triangle(s)); physics off: 0 frame(s); physics constraint(s) on mesh "skirt": ${expectedPhysNames.join(', ')}`) &&
        foldPrinted(flipChk.out).some((l) => l.includes('physics on:') && l.includes('physics off: 0 frame(s)') && l.includes(`physics constraint(s): ${expectedPhysNames.join(', ')}`)),
      `demo skirt physics (inertia 0.2, strength 180/148.5/117, damping 0.85): exit ${demoChk.status}, ${String(foldOf(demoChk.fig)?.status)}, ${rows(demoChk.fig).length} folding row(s); planted skirt-flipping physics (inertia 0.75, strength 100, damping 0.975 on all 9 links): exit ${flipChk.status}, ${String(foldOf(flipChk.fig)?.status)}, physics_on ${JSON.stringify(flipRow?.physics_on ?? null)}, physics_off ${JSON.stringify(flipRow?.physics_off ?? null)}, constraints ${JSON.stringify(flipRow?.physics_constraints ?? null)}; ${flipFail?.trim().slice(0, 260) ?? 'no FAIL line'}…`,
      'issue #363: ANIMATIONS_DO_NOT_FOLD poses the animations with physics stepping on the render clock, reports physics_on and physics_off side by side, and fails a fold that appears only with physics on naming the mesh, the physics constraints on its bones and the worst frame',
    );

    // CK560 — issue #568: the fold line a document quotes is the line the console prints. The console's head line is
    // foldsLines over check.json's record (the demo skirt and the flip skirt above, 9 physics constraints each), and the
    // document reader takes that printed line apart and rebuilds it; planted: the demo skirt's printed line reworded to
    // the wording before #363 ("its 9 physics constraint(s) left out"). Issue #627: this suite reads no file outside its
    // temp directory, so the lines tracked Markdown quotes are read by the tree suite (TY20), not here.
    const headOf = (out: string): string => foldPrinted(out)[0]?.trim() ?? '';
    const demoHead = headOf(demoChk.out);
    const flipHead = headOf(flipChk.out);
    const asFolds = (fig: Record<string, unknown> | null): FoldsLine | null => {
      const l = foldOf(fig);
      return l === null ? null : (l as unknown as FoldsLine);
    };
    const demoRecord = asFolds(demoChk.fig);
    const flipRecord = asFolds(flipChk.fig);
    const demoAsDoc = foldDocLineFaults([['docs/plant.md', `[check]   ${demoHead}\n`]]);
    const leftOut = demoHead.replace(', with its 9 physics constraint(s) on and off', ', its 9 physics constraint(s) left out');
    const plantLeftOut560 = foldDocLineFaults([['docs/plant.md', `[check]   ${leftOut}\n`]]);
    say(
      'CK560_A_FOLD_LINE_A_DOCUMENT_QUOTES_IS_THE_LINE_THE_CONSOLE_PRINTS_WITH_ITS_PHYSICS_ON_AND_OFF',
      demoRecord !== null &&
        flipRecord !== null &&
        demoHead !== '' &&
        foldsLines(demoRecord)[0] === demoHead &&
        foldsLines(flipRecord)[0] === flipHead &&
        demoHead.includes(', with its 9 physics constraint(s) on and off (') &&
        demoAsDoc.read === 1 &&
        demoAsDoc.faults.length === 0 &&
        leftOut !== demoHead &&
        plantLeftOut560.faults.length === 1 &&
        plantLeftOut560.faults[0].startsWith('docs/plant.md:1 ') &&
        plantLeftOut560.faults[0].includes('"its 9 physics constraint(s) left out"'),
      `console head = foldsLines(check.json): demo ${demoRecord !== null && foldsLines(demoRecord)[0] === demoHead}, flip ${flipRecord !== null && foldsLines(flipRecord)[0] === flipHead}; the demo skirt's printed line quoted -> ${demoAsDoc.faults.length === 0 ? 'held' : demoAsDoc.faults.join('; ')}; reworded "left out" -> ${plantLeftOut560.faults.join('; ') || 'not caught'}`,
      'issue #568: an examinee read "physics constraint(s) left out" as the fold bar\'s and concluded it was silent where cloth folds; since #363 the bar reads physics on and off and the console says so, and a document that quotes the line in other words is the one that misleads, so the reader that rebuilds every quoted line is held here to the line the console prints; issue #627: the quotes themselves are read by TY20 in the tree suite',
    );

    // CK246 — the reader: a set rigc did not write, or a folding mesh rigc printed no line for, is refused by name.
    const setDir = join(dir, 'reading');
    mkdirSync(join(setDir, 'wave'), { recursive: true });
    writeFileSync(join(setDir, 'frames.json'), `${JSON.stringify({ spec: 'rigc-frames/1', sets: [{ dir: 'wave', animation: 'wave', fps: 12 }] })}\n`);
    const mesh = (slot: string, worst: unknown): Record<string, unknown> => ({ slot, attachment: slot, triangleCount: 4, frames: worst === null ? [] : [{ index: 2 }], worst });
    writeFileSync(join(setDir, 'wave', 'folds.json'), `${JSON.stringify({ spec: 'rigc-folds/1', animation: 'wave', fps: 12, meshes: [mesh('sleeve', { index: 2, triangles: [0, 1] }), mesh('skirt', null)] })}\n`);
    const printedLine = '"wave": mesh "sleeve" (slot "sleeve") folds on 1 frame(s) [2] at 12 fps; worst frame 2';
    const read = refusals(() => readFoldSets(setDir, ['wave'], 12, `  ..    folds    ${printedLine}\n`));
    const good = readFoldSets(setDir, ['wave'], 12, `  ..    folds    ${printedLine}\n`);
    const unprinted = refusals(() => readFoldSets(setDir, ['wave'], 12, ''));
    const unset = refusals(() => readFoldSets(setDir, ['wave', 'hop'], 12, `  ..    folds    ${printedLine}\n`));
    const offRate = refusals(() => readFoldSets(setDir, ['wave'], 24, `  ..    folds    ${printedLine}\n`));
    const probs: Problem[] = [];
    const line = foldsLine(['wave'], 12, 0, good, [], null, probs);
    say(
      'CK246_THE_FOLD_READER_TAKES_RIGCS_FILE_AND_LINE_AND_REFUSES_A_MISSING_SET_AN_UNPRINTED_FOLD_OR_ANOTHER_RATE_BY_NAME',
      read === null &&
        JSON.stringify(good.get('wave')?.map((m) => [m.slot, m.frames, m.worstFrame, m.worstTriangles, m.triangleCount, m.line])) === JSON.stringify([['sleeve', 1, 2, 2, 4, printedLine]]) &&
        line.status === 'FAIL' &&
        probs.length === 1 &&
        unprinted !== null &&
        unprinted.problems.length === 1 &&
        unprinted.problems[0].code === 'CHECK_FOLDS_READ' &&
        unprinted.problems[0].detail.includes('rigc printed no line beginning "wave": mesh "sleeve" (slot "sleeve") folds on') &&
        unset !== null &&
        unset.problems.length === 1 &&
        unset.problems[0].detail.startsWith('names no frame set for animation "hop"') &&
        offRate !== null &&
        offRate.problems.length === 1 &&
        offRate.problems[0].detail === 'fps is 12; 24, the rate asked for, is required',
      `read: ${read === null ? 'taken' : codes(read)}, ${JSON.stringify(good.get('wave')?.map((m) => m.slot))} (skirt never folds, so no row), line ${line.status} with ${probs.length} problem(s); planted: unprinted ${codes(unprinted)} — ${unprinted?.problems[0]?.detail.slice(0, 120) ?? ''}; a set not written ${codes(unset)} — ${unset?.problems[0]?.detail.slice(0, 80) ?? ''}; another rate ${codes(offRate)} — ${offRate?.problems[0]?.detail ?? ''}`,
      "the fold line quotes rigc rather than re-wording it, so a folding mesh with no printed line is a reading that does not add up and is refused, never a row with an empty line; a set or rate the run did not write is the same — the bar is read off the files rigc wrote for the animations asked, or not at all",
    );

    // CK550 — issue #567: two knees that converge fold the legwear between them, and the FAIL names both knee bones and
    // the worst frame. The rig stage's fixture with `cloth` weighted to two single bones instead of the hem chain: `knee_r`
    // at (10, 10) with its tip at (10, 22) and `knee_l` at (26, 10) to (26, 22), r = 1, grid 8. A lattice vertex at x = 14
    // is 4 px from knee_r's segment and 12 px from knee_l's, so w = 1/(4+1)^2 against 1/(12+1)^2: shares 169/194 = 0.87113
    // and 25/194 = 0.12887 (5 places, as rig.json writes them); one at x = 22 is the mirror. `kneel` turns knee_r +60 and
    // knee_l -60 degrees at its middle — each tip toward the other — so the middle column's lower vertices pass each
    // other. Which triangle and frame fold is rigc's reading and is read off the row; that the line names the two knees
    // with those shares, at the row's worst frame, is asserted. The mutant is the pre-#567 detail, rigc's line alone,
    // which names no bone: the same assertions fail on it. The negative beside it is CK243's bend, whose cloth hangs on
    // the hem chain — its line names the hem links and no knee.
    const kneel = {
      duration: 1,
      tracks: [
        { bone: 'knee_r', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [60] }, { t: 1, v: [0] }] },
        { bone: 'knee_l', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [-60] }, { t: 1, v: [0] }] },
      ],
    };
    const knees = rigged('knees', { kneel }, (c) => {
      (c.bones as unknown[]).push({ name: 'knee_r', parent: 'body', at: [10, 10], tip: [10, 22] }, { name: 'knee_l', parent: 'body', at: [26, 10], tip: [26, 22] });
      c.meshes = { cloth: { grid: 8, r: 1, segments: ['knee_r', 'knee_l'] } };
    });
    const kneesChk = checked('knees', knees);
    const kneesRow = rows(kneesChk.fig)[0];
    const kneesFail = failLine(kneesChk.out, `CHECK_${FOLD_LINE}`);
    const namesKnees = (text: string | null, row: Record<string, unknown> | undefined): boolean =>
      text !== null &&
      row !== undefined &&
      text.includes(`; at worst frame ${String(row.worst_frame)} the ${String(row.worst_triangles)} folded triangle(s) hang on, by the bone each vertex weighs most: `) &&
      text.includes(' dominated by "knee_r", "knee_l" (') &&
      text.includes('"knee_r" 0.87113, "knee_l" 0.12887') &&
      text.includes('"knee_l" 0.87113, "knee_r" 0.12887');
    const preLine = kneesFail === null || kneesRow === undefined ? null : kneesFail.replace(/; at worst frame [^]*?; no triangle turned over/, '; no triangle turned over');
    say(
      'CK550_TWO_KNEES_THAT_CONVERGE_AND_FOLD_THE_LEGWEAR_ARE_BOTH_NAMED_IN_THE_FOLD_FAIL_WITH_THEIR_SHARES_AND_THE_WORST_FRAME',
      knees.status === 0 &&
        kneesChk.status === 1 &&
        rows(kneesChk.fig).length === 1 &&
        kneesRow?.animation === 'kneel' &&
        kneesRow?.slot === 'cloth' &&
        kneesFail !== null &&
        kneesFail.includes(`: ${String(kneesRow.line)}; at worst frame `) &&
        String(kneesRow.line).includes(`; worst frame ${String(kneesRow.worst_frame)} `) &&
        namesKnees(kneesFail, kneesRow) &&
        preLine !== null &&
        preLine !== kneesFail &&
        !namesKnees(preLine, kneesRow) &&
        redFail !== null &&
        redFail.includes(`: ${rigcLine}; at worst frame ${String(redRows[0]?.worst_frame)} the `) &&
        redFail.includes('"hem') &&
        !redFail.includes('knee'),
      `kneel: rig exit ${knees.status}, check exit ${kneesChk.status}, ${rows(kneesChk.fig).length} row(s), worst frame ${String(kneesRow?.worst_frame)}; ${kneesFail?.trim().slice(0, 900) ?? 'no FAIL line'}; the pre-#567 detail names the knees: ${namesKnees(preLine, kneesRow)}; bend: ${redFail?.slice(redFail.indexOf('; at worst frame'), redFail.indexOf('; at worst frame') + 260) ?? 'no FAIL line'}`,
      "issue #567: the fold FAIL named the triangles only, so a reader had to dump rig.json's weights to find that two knees converging inverted the lattice between them; it now names, for the worst frame's folded triangles, the bones their vertices weigh most — in the stretch line's shape (issue #314) — beside rigc's line, which still carries the frames",
    );

    // CK551 — issue #567, by hand: foldBonesText over a hand-written rig. `legs` has six vertices and three triangles
    // [0 1 2], [1 3 2], [3 4 5]; the weights put each vertex's largest share on knee_r (0, 2), knee_l (1, 3, 4) or hip (5).
    // Triangles 0 and 1 are dominated by {knee_r, knee_l} and are one group, triangle 2 by {hip, knee_l}; each set in
    // rig.json's bone order (hip, knee_r, knee_l). The second rig caps: 8 copies of [0 1 2] on b0 and one triangle each on
    // b1..b4, so the first group lists 6 triangles and counts 2, and 3 groups are written and 2 counted. Through
    // foldsLine the text sits between rigc's line and the requirement, and a declared fold takes no problem.
    const w = (bone: string, weight: number): Record<string, unknown> => ({ bone, x: 0, y: 0, weight });
    const handRig = {
      bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }, { name: 'knee_r', parent: 'hip' }, { name: 'knee_l', parent: 'hip' }],
      skins: {
        default: {
          legs: {
            legs: {
              type: 'mesh',
              triangles: [0, 1, 2, 1, 3, 2, 3, 4, 5],
              weights: [[w('knee_r', 0.9), w('knee_l', 0.1)], [w('knee_l', 0.7), w('knee_r', 0.3)], [w('knee_r', 0.6), w('hip', 0.4)], [w('knee_l', 1)], [w('knee_l', 1)], [w('hip', 1)]],
            },
          },
        },
      },
    };
    const none = 'none of these bones hangs on a chain of the idle';
    const handText = foldBonesText(handRig, {}, 'legs', 'legs', 6, [0, 1, 2]);
    const handWant =
      'at worst frame 6 the 3 folded triangle(s) hang on, by the bone each vertex weighs most: ' +
      `triangles 0, 1 dominated by "knee_r", "knee_l" (triangle 0, vertices 0 1 2: vertex 0 is weighted to "knee_r" 0.9, "knee_l" 0.1 and vertex 1 to "knee_l" 0.7, "knee_r" 0.3 and vertex 2 to "knee_r" 0.6, "hip" 0.4; ${none}; weight step edge 0-2 bone "knee_l": vertex 0 share 0.1, vertex 2 share 0; edge 1-2 bone "knee_l": vertex 1 share 0.7, vertex 2 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.legs.influences {"maxInfluences": null, "floor": "continuous"}); ` +
      `triangle 2 dominated by "hip", "knee_l" (vertices 3 4 5: vertex 3 is weighted to "knee_l" 1 and vertex 4 to "knee_l" 1 and vertex 5 to "hip" 1; ${none}; weight step edge 3-5 bone "knee_l": vertex 3 share 1, vertex 5 share 0; edge 4-5 bone "knee_l": vertex 4 share 1, vertex 5 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.legs.influences {"maxInfluences": null, "floor": "continuous"})`;
    const capVerts = Array.from({ length: 15 }, (_, v) => [w(`b${Math.floor(v / 3)}`, 1)]);
    const capRig = {
      bones: [{ name: 'root' }, ...[0, 1, 2, 3, 4].map((i) => ({ name: `b${i}`, parent: 'root' }))],
      skins: { default: { m: { m: { type: 'mesh', triangles: [...Array.from({ length: 8 }, () => [0, 1, 2]).flat(), 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], weights: capVerts } } } },
    };
    const capText = foldBonesText(capRig, {}, 'm', 'm', 3, Array.from({ length: 12 }, (_, t) => t));
    const one = (b: string, vs: number[]): string => `vertex ${vs[0]} is weighted to "${b}" 1 and vertex ${vs[1]} to "${b}" 1 and vertex ${vs[2]} to "${b}" 1; ${none}`;
    const capWant =
      'at worst frame 3 the 12 folded triangle(s) hang on, by the bone each vertex weighs most: ' +
      `triangles 0, 1, 2, 3, 4, 5 and 2 more dominated by "b0" (triangle 0, vertices 0 1 2: ${one('b0', [0, 1, 2])}); ` +
      `triangle 8 dominated by "b1" (vertices 3 4 5: ${one('b1', [3, 4, 5])}); ` +
      `triangle 9 dominated by "b2" (vertices 6 7 8: ${one('b2', [6, 7, 8])}); … and 2 more group(s), 2 triangle(s)`;
    const handMesh = { slot: 'legs', attachment: 'legs', triangleCount: 3, frames: 2, worstFrame: 6, worstTriangles: 3, worstTriangleList: [0, 1, 2], line: '"walk": mesh "legs" (slot "legs") folds on 2 frame(s) [5-6] at 12 fps; worst frame 6' };
    const handProbs: Problem[] = [];
    foldsLine(['walk'], 12, 0, new Map([['walk', [handMesh]]]), [], null, handProbs, undefined, handRig, [], {});
    const declaredProbs: Problem[] = [];
    foldsLine(['walk'], 12, 0, new Map([['walk', [handMesh]]]), [{ slot: 'legs', animation: 'walk', why: 'w' }], null, declaredProbs, undefined, handRig, [], {});
    say(
      'CK551_THE_FOLD_BONES_TEXT_GROUPS_TRIANGLES_BY_THEIR_DOMINANT_BONES_IN_RIG_ORDER_AND_CAPS_GROUPS_AND_TRIANGLES_BY_HAND',
      FOLD_GROUPS_SHOWN === 3 &&
        FOLD_TRIANGLES_SHOWN === 6 &&
        handText === handWant &&
        capText === capWant &&
        handProbs.length === 1 &&
        handProbs[0].detail === `rigc render --folds at 12 fps: ${handMesh.line}; ${handWant}; no triangle turned over against the setup pose is required — a fold the art means is declared in the --requirements file's may_fold, { "slot": "legs", "animation": "walk", "why": … }` &&
        declaredProbs.length === 0,
      `hand: ${handText === handWant ? 'as computed' : handText}; cap: ${capText === capWant ? 'as computed' : capText}; through foldsLine: ${handProbs.length} problem(s), ${handProbs[0]?.detail.slice(0, 160) ?? ''}…; declared: ${declaredProbs.length} problem(s)`,
      "issue #567: a mesh folding on many triangles keeps a readable line — triangles that hang on the same bones are one group, spelled out once by its first triangle in the stretch line's words, and past the caps the rest are counted, never dropped silently",
    );

    // CK552 — issue #567: what is not read is said, never guessed, and the reader holds rigc's triangle list to indices.
    const noAtt = foldBonesText(handRig, {}, 'legs', 'socks', 6, [0]);
    const beyond = foldBonesText(handRig, {}, 'legs', 'legs', 6, [1, 3]);
    const unweighted = foldBonesText({ bones: [{ name: 'root' }], slots: [{ name: 'legs', bone: 'root' }], skins: { default: { legs: { legs: { type: 'mesh', triangles: [0, 1, 2] } } } } }, {}, 'legs', 'legs', 2, [0]);
    const badSet = join(dir, 'reading-bad');
    mkdirSync(join(badSet, 'wave'), { recursive: true });
    writeFileSync(join(badSet, 'frames.json'), `${JSON.stringify({ spec: 'rigc-frames/1', sets: [{ dir: 'wave', animation: 'wave', fps: 12 }] })}\n`);
    writeFileSync(join(badSet, 'wave', 'folds.json'), `${JSON.stringify({ spec: 'rigc-folds/1', animation: 'wave', fps: 12, meshes: [{ slot: 'sleeve', attachment: 'sleeve', triangleCount: 4, frames: [{ index: 2 }], worst: { index: 2, triangles: [0, 1.5] } }] })}\n`);
    const badRead = refusals(() => readFoldSets(badSet, ['wave'], 12, '  ..    folds    "wave": mesh "sleeve" (slot "sleeve") folds on 1 frame(s) [2] at 12 fps; worst frame 2\n'));
    say(
      'CK552_A_FOLD_WHOSE_ATTACHMENT_TRIANGLES_OR_WEIGHTS_ARE_NOT_READ_IS_SAID_AND_A_NON_INDEX_TRIANGLE_FROM_RIGC_IS_REFUSED',
      noAtt === 'at worst frame 6 the folded triangles\' bones are not read: rig.json\'s default skin holds no attachment "socks" on slot "legs"' &&
        beyond === 'at worst frame 6 the folded triangles\' bones are not read: rig.json\'s mesh "legs" lists 3 triangle(s), and rigc names triangle 3' &&
        unweighted === 'at worst frame 2, triangle 0 (vertices 0 1 2): the mesh carries no weights, so vertex 0 and vertex 1 and vertex 2 ride slot "legs"\'s bone "root"' &&
        badRead !== null &&
        badRead.problems.length === 1 &&
        badRead.problems[0].code === 'CHECK_FOLDS_READ' &&
        badRead.problems[0].detail === 'worst.triangles[1] is 1.5; a triangle index, a whole number from 0, is required',
      `no attachment: ${noAtt}; beyond the table: ${beyond}; unweighted: ${unweighted}; planted 1.5 in worst.triangles: ${codes(badRead)} — ${badRead?.problems[0]?.detail ?? ''}`,
      'issue #567, the doctrine: never invent a value — a triangle the table does not reach, or an attachment the skin does not hold, is named as unread rather than mapped to a nearby one',
    );

    // CK247 — a check.json whose fold line failed names that bar to compose, and compose may accept it like any bar but the gate.
    const notMet = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0, [FOLD_LINE]: { status: 'FAIL' } });
    const absent = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0 });
    say(
      'CK247_A_FAILED_FOLD_LINE_IS_A_BAR_NOT_MET_COMPOSE_MAY_ACCEPT_AND_AN_ABSENT_ONE_IS_NONE',
      JSON.stringify(notMet) === JSON.stringify([FOLD_LINE]) && absent.length === 0 && ACCEPTABLE_BARS.includes(FOLD_LINE) && !ACCEPTABLE_BARS.includes('gate') && !BARS.includes(FOLD_LINE as (typeof BARS)[number]),
      `FAIL: ${JSON.stringify(notMet)}; absent: ${JSON.stringify(absent)}; acceptable ${ACCEPTABLE_BARS.join(', ')}`,
      "issue #203's accept list takes every bar check holds a character to but rig-c's gate; the fold bar is one where it is written, and BARS — the bars every check counts — does not list it, so a rig whose motion holds no animation counts what it counted",
    );

    // CK364 — issue #333: the idle is read for folds like any other animation. The positive control is the rig stage's
    // own idle alone (no animations_from); the mutant is the same idle with CK243's bend laid into it — on hem1's
    // control, hem1_ctl, which the idle already keys (rigc's A15 refuses an idle keying hem1 itself, a mesh bone),
    // translated 40 px to the left at its middle and back, so the loop still closes.
    const idleOnly = rigged('idle-only', {});
    const idleCalm = checked('idle-calm', idleOnly);
    const idleBent = join(dir, 'idle-bent');
    cpSync(idleOnly.rig, join(idleBent, 'rig'), { recursive: true });
    const bentMotion = JSON.parse(readFileSync(join(idleBent, 'rig', 'motion.json'), 'utf8')) as { animations: Record<string, { duration: number; tracks: unknown[] }> };
    const idleClip = bentMotion.animations.idle;
    idleClip.tracks.push({ bone: 'hem1_ctl', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: idleClip.duration / 2, v: [-40, 0] }, { t: idleClip.duration, v: [0, 0] }] });
    writeFileSync(join(idleBent, 'rig', 'motion.json'), `${JSON.stringify(bentMotion, null, 2)}\n`);
    const idleRed = checked('idle-bent', { rig: join(idleBent, 'rig'), parts: idleOnly.parts });
    const idleRedRows = rows(idleRed.fig);
    const idleRedFail = failLine(idleRed.out, `CHECK_${FOLD_LINE}`);
    const idleRigcLine = String(idleRedRows[0]?.line ?? '');
    const calmKeys = idleCalm.fig === null ? [] : Object.keys(idleCalm.fig);
    say(
      'CK364_AN_IDLE_THAT_FOLDS_A_MESH_FAILS_THE_FOLD_BAR_IN_RIGCS_WORDS_AND_AN_IDLE_ALONE_THAT_DOES_NOT_IS_READ_AND_PASSES',
      idleOnly.status === 0 &&
        idleCalm.status === 0 &&
        foldOf(idleCalm.fig)?.status === 'PASS' &&
        JSON.stringify(foldOf(idleCalm.fig)?.animations) === '["idle"]' &&
        rows(idleCalm.fig).length === 0 &&
        calmKeys.indexOf(FOLD_LINE) === calmKeys.indexOf('TEXTURE_STRETCH') + 1 &&
        foldPrinted(idleCalm.out).some((l) => l.startsWith(`  ${FOLD_LINE}: PASS — 1 animation(s) read by rigc render --folds at 12 fps (idle): 0 folding mesh(es)`)) &&
        summaryMatchesBarOutcomes(summary(idleCalm.out), idleCalm.fig) &&
        !idleCalm.out.includes('beside the idle: ') &&
        idleRed.status === 1 &&
        foldOf(idleRed.fig)?.status === 'FAIL' &&
        JSON.stringify(foldOf(idleRed.fig)?.animations) === '["idle"]' &&
        idleRedRows.length === 1 &&
        idleRedRows[0].animation === 'idle' &&
        idleRedRows[0].slot === 'cloth' &&
        idleRedRows[0].declared === null &&
        idleRigcLine.startsWith('"idle": mesh "cloth" (slot "cloth") folds on ') &&
        idleRedFail !== null &&
        idleRedFail.includes('animation "idle", mesh "cloth" (slot "cloth")') &&
        idleRedFail.includes(idleRigcLine) &&
        idleRedFail.includes('{ "slot": "cloth", "animation": "idle", "why": … }') &&
        !existsSync(join(idleRed.outDir, '_folds')),
      `idle alone: exit ${idleCalm.status}, ${String(foldOf(idleCalm.fig)?.status)}, animations ${JSON.stringify(foldOf(idleCalm.fig)?.animations ?? null)}, key after ${calmKeys[calmKeys.indexOf(FOLD_LINE) - 1] ?? 'nothing'}, "${summary(idleCalm.out)}"; planted bend in the idle: exit ${idleRed.status}, ${String(foldOf(idleRed.fig)?.status)}, ${idleRedRows.length} row(s) ${idleRedRows.map((r) => `${String(r.animation)}/${String(r.slot)}`).join(', ')}; ${idleRedFail?.trim().slice(0, 220) ?? 'no FAIL line'}…`,
      "issue #333: TEXTURE_STRETCH reads how far the idle's triangles stretch, and a triangle that turns inside out is a different defect — the one ANIMATIONS_DO_NOT_FOLD names, which until now read every animation but the one every rig has. The idle is read in the same rigc run, at the same rate, from the same keyed build, so a rig of the idle alone writes the key too; the planted fold is CK243's bend moved into the idle, and the FAIL names the idle as it names any animation",
    );

    // CK365 — issue #333: may_fold takes the idle by name, as any animation; a declaration of an idle that does not fold fails.
    const idleWhy = 'the hem is meant to tuck under itself at the bottom of the breath';
    const idleDeclared = checked('idle-declared', { rig: join(idleBent, 'rig'), parts: idleOnly.parts }, ['--requirements', reqFile('idle-declared', [{ slot: 'cloth', animation: 'idle', why: idleWhy }])]);
    const idleStale = checked('idle-stale', idleOnly, ['--requirements', reqFile('idle-stale', [{ slot: 'cloth', animation: 'idle', why: idleWhy }])]);
    const idleDeclaredRows = rows(idleDeclared.fig);
    const idleStaleFail = failLine(idleStale.out, `CHECK_${FOLD_LINE}`);
    say(
      'CK365_MAY_FOLD_TAKES_THE_IDLE_BY_NAME_WITH_ITS_WHY_AND_A_DECLARED_IDLE_THAT_DOES_NOT_FOLD_FAILS',
      foldOf(idleDeclared.fig)?.status === 'PASS' &&
        idleDeclaredRows.length === 1 &&
        idleDeclaredRows[0].animation === 'idle' &&
        idleDeclaredRows[0].declared === idleWhy &&
        foldOf(idleDeclared.fig)?.folding_undeclared === 0 &&
        failLine(idleDeclared.out, `CHECK_${FOLD_LINE}`) === null &&
        foldPrinted(idleDeclared.out).some((l) => l.startsWith('    folds  "idle": mesh "cloth"') && l.endsWith(` — declared in may_fold: ${idleWhy}`)) &&
        idleStale.status === 1 &&
        foldOf(idleStale.fig)?.status === 'FAIL' &&
        JSON.stringify(withoutCheckRows(foldOf(idleStale.fig)?.declared_not_folding)) === '[{"slot":"cloth","animation":"idle"}]' &&
        idleStaleFail !== null &&
        idleStaleFail.includes('may_fold (slot "cloth", animation "idle")') &&
        idleStaleFail.includes('reads no folded triangle on slot "cloth" in animation "idle"'),
      `declared on the bent idle: exit ${idleDeclared.status}, ${String(foldOf(idleDeclared.fig)?.status)}, row ${JSON.stringify(idleDeclaredRows.map((r) => [r.animation, r.declared]))}; declared on the calm idle: exit ${idleStale.status}, ${idleStaleFail?.trim().slice(0, 220) ?? 'no FAIL line'}`,
      "issue #333: idle is an animation name in may_fold like any other — before it, the requirements file refused it (REQUIREMENTS_MAY_FOLD, the bar did not read it); a fold the art means in the idle is named with its why and not held, and an idle declaration that excepts nothing fails as CK244's does",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #347: STRESS_OFF_CHAIN, through the CLI on the rig stage's own fixture
 * (fixtures/rig.ts) with `cloth` declared a sleeve — from a `handwear-r` layer.
 * The positive control is the fixture as written: `cloth` weighted to the chain
 * `hem` alone, so turning `hem0` (its control, `hem0_ctl`, the bone the idle
 * keys) carries every vertex rigidly and the worst edge reads 1.0000 at every
 * turn. The planted puff adds an explicit segment on `body`, a bone off the
 * chain, along the part's left edge ([10, 10] to [10, 18], rig px): the
 * vertices near it keep part of their weight on `body`, which the turn does not
 * move, so the part is pulled between the two and the line names `body`. How
 * far it stretches is rigc's posing and is not asserted; that it reads above
 * 1.0000 at every turn, names the bone and passes without it, is.
 */
function runStressCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('stress-off-chain');
  try {
    const sleeveParts = (): PartsFile => {
      const p = rigParts();
      return { ...p, parts: p.parts.map((x) => (x.name === 'cloth' ? { ...x, from: 'full:handwear-r' } : x)) };
    };
    const rigged = (name: string, segments: unknown[] | null): { rig: string; parts: string; status: number; out: string } => {
      const c = rigConfig();
      (c.assemble as { plan: string[][] }).plan[0] = ['cloth', 'full', 'handwear-r'];
      if (segments === null) {
        // Not a mesh: cloth rides `body` whole, a region.
        delete (c.meshes as Record<string, unknown>).cloth;
        (c.regions as Record<string, unknown>).cloth = 'body';
      } else (c.meshes as Record<string, { segments: unknown[] }>).cloth.segments = segments;
      const f = writeRigFixture(join(dir, name), c, rigImages(), sleeveParts());
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, name, 'rig')]);
      return { rig: join(dir, name, 'rig'), parts: f.parts, status: r.status, out: r.out };
    };
    const checked = (label: string, rig: { rig: string; parts: string }): { status: number; out: string; fig: Record<string, unknown> | null; outDir: string } => {
      const outDir = join(dir, `${label}-out`);
      const r = runCli(['check', '--rig', rig.rig, '--parts', rig.parts, '--out', outDir]);
      return { ...r, fig: readJsonFile(join(outDir, 'check.json')), outDir };
    };
    const lineOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[STRESS_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const readings = (fig: Record<string, unknown> | null): number[] => {
      const rows = lineOf(fig)?.per_part;
      if (!Array.isArray(rows) || rows.length !== 1) return [];
      const poses = (rows[0] as { poses?: unknown }).poses;
      return Array.isArray(poses) ? poses.map((p) => Number((p as { reading?: unknown }).reading)) : [];
    };
    const offChain = (fig: Record<string, unknown> | null): string => {
      const rows = lineOf(fig)?.per_part;
      return Array.isArray(rows) && rows.length === 1 ? JSON.stringify(((rows[0] as { off_chain?: unknown[] }).off_chain ?? []).map((o) => (o as { bone?: unknown }).bone)) : 'no row';
    };
    const fails = (out: string): string[] => out.split('\n').filter((l) => l.startsWith(`  FAIL  CHECK_${STRESS_LINE}: `));
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';

    // CK366 — the positive control: the sleeve on its chain alone.
    const calm = rigged('calm', ['hem']);
    const ok = checked('calm', calm);
    const okKeys = ok.fig === null ? [] : Object.keys(ok.fig);
    const okPrinted = ok.out.split('\n').find((l) => l.startsWith(`  ${STRESS_LINE}: `)) ?? '';
    say(
      'CK366_A_SLEEVE_ON_ITS_CHAIN_ALONE_TURNS_RIGIDLY_AND_READS_ONE_AT_EVERY_STRESS_TURN',
      calm.status === 0 &&
        lineOf(ok.fig)?.status === 'PASS' &&
        lineOf(ok.fig)?.parts_read === 1 &&
        JSON.stringify(lineOf(ok.fig)?.turns) === JSON.stringify(STRESS_TURNS) &&
        readings(ok.fig).length === STRESS_TURNS.length &&
        readings(ok.fig).every((r) => r === STRESS_RIGID) &&
        offChain(ok.fig) === '[]' &&
        fails(ok.out).length === 0 &&
        okKeys.indexOf(STRESS_LINE) === okKeys.indexOf(FOLD_LINE) + 1 &&
        okKeys.indexOf('RECOMPOSITE_HOLES') === okKeys.indexOf(STRESS_LINE) + 1 &&
        okPrinted.startsWith(`  ${STRESS_LINE}: PASS — `) &&
        !existsSync(join(ok.outDir, '_stress')),
      `rig exit ${calm.status}; check exit ${ok.status}; ${STRESS_LINE} ${String(lineOf(ok.fig)?.status)}, parts read ${String(lineOf(ok.fig)?.parts_read)}, readings ${JSON.stringify(readings(ok.fig))} at turns ${JSON.stringify(lineOf(ok.fig)?.turns)}, off the chain ${offChain(ok.fig)}; key after ${okKeys[okKeys.indexOf(STRESS_LINE) - 1] ?? 'nothing'}, before ${okKeys[okKeys.indexOf(STRESS_LINE) + 1] ?? 'nothing'}; "${summary(ok.out)}"; scratch ${existsSync(join(ok.outDir, '_stress')) ? 'LEFT' : 'removed'}`,
      "issue #347's positive control: a part weighted to its chain alone turns with the chain's first link as one piece, so every edge keeps its rest length and the reading is the rigid one, 1.0000 — the bar is that reading, not a margin, and a part that meets it must not fail",
    );

    // CK367 — the planted puff: a segment on `body`, off the chain, pins the part's left edge.
    const pinned = rigged('pinned', ['hem', ['body', [10, 10], [10, 18]]]);
    const red = checked('pinned', pinned);
    const redFails = fails(red.out);
    const want = STRESS_TURNS.map((t) => `mesh "cloth" with chain link "hem0_ctl" turned ${t}°`);
    say(
      'CK367_A_SLEEVE_PINNED_BY_A_SEGMENT_ON_A_BONE_OFF_ITS_CHAIN_FAILS_AT_EVERY_TURN_NAMING_THAT_BONE',
      pinned.status === 0 &&
        red.status === 1 &&
        onlyFailedCheckBar(red.fig, STRESS_LINE) &&
        lineOf(red.fig)?.status === 'FAIL' &&
        readings(red.fig).length === STRESS_TURNS.length &&
        readings(red.fig).every((r) => r > STRESS_RIGID) &&
        offChain(red.fig) === '["body"]' &&
        redFails.length === STRESS_TURNS.length &&
        want.every((w, i) => redFails[i].startsWith(`  FAIL  CHECK_${STRESS_LINE}: ${w} — its worst edge, triangle `)) &&
        redFails.every((l) => l.includes('1.0000, the part turning rigidly with its chain, is required') && l.includes('it is weighted off the chain to "body" (') && l.includes('a segment on "body" in meshes.cloth.segments pins the part') && l.endsWith(`(see rig-parts guide CHECK_${STRESS_LINE})`)) &&
        barsNotMet(red.fig ?? {}).includes(STRESS_LINE) &&
        ACCEPTABLE_BARS.includes(STRESS_LINE),
      `rig exit ${pinned.status}; check exit ${red.status}; ${STRESS_LINE} ${String(lineOf(red.fig)?.status)}, readings ${JSON.stringify(readings(red.fig))}, off the chain ${offChain(red.fig)}; ${redFails.length} FAIL line(s), the first: ${redFails[0]?.trim().slice(0, 400) ?? 'none'}; bars not met ${JSON.stringify(barsNotMet(red.fig ?? {}))}`,
      "issue #347: the exam-01 test rig's sleeve puff was pinned to the chest by a 16 px chest segment in its handwear mesh, as the public demo's and scarf's were, and nothing posed the rig far enough to show it; the planted segment on another bone is that shape, and the line must name the bone so the author knows which segment to drop",
    );

    // CK368 — what the line does not read: a sleeve that is a region (SKIP, the reason), and the fixture as the rig stage
    // writes it, cloth from a topwear layer (no handwear part: the key is not written).
    const region = rigged('region', null);
    const reg = checked('region', region);
    const plain = writeRigFixture(join(dir, 'plain'), rigConfig());
    const plainRig = runCli(['rig', '--config', plain.config, '--parts', plain.parts, '--out', join(dir, 'plain', 'rig')]);
    const pl = checked('plain', { rig: join(dir, 'plain', 'rig'), parts: plain.parts });
    const regLine = lineOf(reg.fig);
    say(
      'CK368_A_SLEEVE_THAT_IS_NOT_A_MESH_IS_NOT_READ_AND_SAYS_WHY_AND_A_RIG_WITHOUT_A_SLEEVE_WRITES_NO_STRESS_KEY',
      region.status === 0 &&
        regLine?.status === 'SKIP' &&
        String(regLine?.reason) === '"cloth": it is not a weighted mesh, so it rides one bone whole and cannot stretch' &&
        fails(reg.out).length === 0 &&
        checkBarIs(reg.fig, STRESS_LINE, 'no-readable-binding') &&
        summaryMatchesBarOutcomes(summary(reg.out), reg.fig) &&
        plainRig.status === 0 &&
        pl.fig !== null &&
        !(STRESS_LINE in pl.fig) &&
        !pl.out.includes(`${STRESS_LINE}:`),
      `a region sleeve: ${String(regLine?.status)} — ${String(regLine?.reason ?? '')}; "${summary(reg.out)}"; no handwear part: key ${pl.fig !== null && STRESS_LINE in pl.fig ? 'WRITTEN' : 'absent'}, "${summary(pl.out)}"`,
      'a part that is not read is not a pass: the line says SKIP with each part\'s reason and the summary counts it skipped; a rig with no sleeve has nothing for the line to read, and a check.json that never had the key keeps the keys it always wrote',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { runAnimationFoldCases, runFeetLevelCases, runRigcIdentityCases, runStressCases };
