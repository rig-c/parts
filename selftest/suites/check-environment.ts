import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { clothLines } from '../../src/build.ts';
import { clothRecipe, DRESS, DRESS_RIG, dressParts } from '../../fixtures/cloth.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import { BREATH_ANIMATION, BREATH_TORSO_MEAN_FLOOR, type BreathPair, breathPairProblem, breathTracks,
  CLOTH_FLOOR_TEXT, CLOTH_LEVERS_TEXT, CLOTH_LINE, CLOTH_SETTLE_FLOOR, clothChains, type ClothLine,
  clothLine, clothRow, clothWarnText, ENVIRONMENT_RULE, environmentLine, FOLD_LINE, type FrameSet,
  GEOMETRY_FILE, MOTION_SEAM_LINE, type MotionSeamLine, readBoneTrack, readCheckEnvironment,
  readFrameSet, readWindBand, resolveWindBand, measureWindBand, WIND_BAND_LINE, WIND_BAND_MAX_STEPS,
  WIND_BAND_RULE, WIND_BAND_SPEC, type WindBandLine, windBandLines, type RigcRunner, withoutPhysics,
} from '../../src/check.ts';
import { EnvironmentError, readEnvironmentSchedule } from '@rig-c/core/environment';
import { breathHeat, heatField, type BoneTrack, type BoneWorld } from '../../src/instruments.ts';
import { type ConfigConstraint } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { newRaster, type Raster } from '../../src/raster/index.ts';
import { propose, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { checkBuildMatchesModel, clothBuild, failLine, proposalConfig, readJsonFile, readPartSet, runCli,
  suiteRigc, temp, writeCheckRig, writeProposeFixture,
} from '../../selftest.ts';
import { barLine } from './check-shared.ts';

function refusesWindProbe(run: () => unknown, code: string): boolean {
  try {
    run();
    return false;
  } catch (err) {
    if (err instanceof PartsError) return err.problems.length > 0 && err.problems.every(p => p.code === code);
    throw err;
  }
}

/**
 * Issue #538: `check --environment <file>` on the cloth fixture (fixtures/cloth.ts, the CLOTH_SETTLES fixture).
 * CK514 bar 1: a schedule stating rigc's initial world, wind [1, 0] and gravity [0, 1], reads the idle frames and
 * `check.json` of a run without the flag, byte for byte, but for the `environment` key — and the run without the flag
 * writes no such key; wind [0, 0] is a calm, not that world, and moves the readings; two runs under one schedule are
 * byte-identical. CK515 bar 2: a gust changes the fold and stretch bars and the settle warnings, and the line and
 * `check.json` name the schedule's digest. CK516 bar 3: every malformed schedule, and a path with nothing at it, is
 * `CHECK_ENVIRONMENT` with rig-c's own sentence, exit 1, `--out` not written. CK517: what rigc render refuses of a
 * well-formed schedule on this rig — no physics constraint, a step after the idle — is `CHECK_ENVIRONMENT` with rigc's
 * line; `build --environment` refuses a malformed one under [assemble], before it assembles.
 */
function runEnvironmentCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('check-environment');
  try {
    const bare = clothBuild(root, 'bare');
    const schedule = (name: string, text: string): string => {
      const path = join(root, `${name}.json`);
      writeFileSync(path, text);
      return path;
    };
    const steps = (list: unknown[]): string => JSON.stringify({ spec: 'rigc-environment/1', steps: list });
    const run = (label: string, env: string | null): { status: number; out: string; dir: string; text: string | null } => {
      const dir = join(root, `check-${label}`);
      const r = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', dir, ...(env === null ? [] : ['--environment', env])]);
      return { ...r, dir, text: existsSync(join(dir, 'check.json')) ? readFileSync(join(dir, 'check.json'), 'utf8') : null };
    };
    const idleHashes = (dir: string): string[] => {
      const d = join(dir, 'idle_frames', 'idle');
      return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.png')).sort().map((f) => createHash('sha256').update(readFileSync(join(d, f))).digest('hex')) : [];
    };
    const withoutEnv = (text: string | null): string | null => {
      if (text === null) return null;
      const parsed = JSON.parse(text) as Record<string, unknown>;
      delete parsed.environment;
      return `${JSON.stringify(parsed, null, 1)}\n`;
    };
    const fig = (text: string | null): Record<string, unknown> => (text === null ? {} : (JSON.parse(text) as Record<string, unknown>));
    const none = { status: bare.check?.status ?? -1, out: bare.check?.out ?? '', dir: bare.checkOut, text: existsSync(join(bare.checkOut, 'check.json')) ? readFileSync(join(bare.checkOut, 'check.json'), 'utf8') : null };
    const initialPath = schedule('initial', steps([{ t: 0, wind: [1, 0], gravity: [0, 1] }]));
    const calmPath = schedule('calm', steps([{ t: 0, wind: [0, 0], gravity: [0, 1] }]));
    const gustPath = schedule('gust', steps([{ t: 0, wind: [1, 0] }, { t: 0.5, wind: [40, 0] }]));
    const initial = run('initial', initialPath);
    const calm = run('calm', calmPath);
    const gust = run('gust', gustPath);
    const gust2 = run('gust-again', gustPath);
    const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const stretchOf = (text: string | null): number => Number((fig(text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.severity);
    const tipOf = (text: string | null): number => Number(((fig(text).TIP_OVER_ROOT as Record<string, unknown> | undefined)?.parts as Array<Record<string, unknown>> | undefined)?.[0]?.ratio);
    const foldingOf = (text: string | null): number => (((fig(text)[FOLD_LINE] as Record<string, unknown> | undefined)?.folding as unknown[] | undefined) ?? []).length;
    const warnOf = (text: string | null): number => Number((fig(text)[CLOTH_LINE] as Record<string, unknown> | undefined)?.warnings);
    const envLine = (out: string): string => out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('environment: ')) ?? '';
    const initialRecord = fig(initial.text).environment as Record<string, unknown> | undefined;
    const noneHashes = idleHashes(none.dir);
    say(
      'CK514_A_SCHEDULE_STATING_RIGCS_INITIAL_WORLD_READS_WHAT_NO_FLAG_READS_AND_A_CALM_DOES_NOT',
      none.status === 0 &&
        none.text !== null &&
        !('environment' in fig(none.text)) &&
        initial.status === 0 &&
        withoutEnv(initial.text) === none.text &&
        noneHashes.length > 0 &&
        JSON.stringify(idleHashes(initial.dir)) === JSON.stringify(noneHashes) &&
        Object.keys(fig(initial.text)).slice(0, 8).join(',') === 'spec,bar_outcomes,build,gate_spine_html_green,rigc_entry,pack_mode,environment,loop_max_diff' &&
        JSON.stringify(initialRecord) === JSON.stringify({ path: '../initial.json', sha256: sha(initialPath), steps: 1 }) &&
        resolve(initial.dir, String(initialRecord?.path ?? '')) === resolve(initialPath) &&
        calm.status === 0 &&
        withoutEnv(calm.text) !== none.text &&
        stretchOf(calm.text) !== stretchOf(none.text) &&
        gust.text !== null &&
        gust.text === gust2.text,
      `no flag: exit ${none.status}, environment key ${'environment' in fig(none.text)}; initial world [1, 0] / [0, 1]: exit ${initial.status}, check.json minus environment ${withoutEnv(initial.text) === none.text ? 'byte-identical' : 'DIFFERS'}, ${idleHashes(initial.dir).length} idle PNG(s) ${JSON.stringify(idleHashes(initial.dir)) === JSON.stringify(noneHashes) ? 'identical' : 'DIFFER'}, record ${JSON.stringify(initialRecord === undefined ? null : { ...initialRecord, path: '<schedule>' })}; calm wind [0, 0]: TEXTURE_STRETCH ${stretchOf(none.text)} -> ${stretchOf(calm.text)}, TIP_OVER_ROOT ratio ${tipOf(none.text)} -> ${tipOf(calm.text)}; the gust twice: check.json ${gust.text !== null && gust.text === gust2.text ? 'byte-identical' : 'DIFFERS'}`,
      "issue #538 bar 1, as the card's own world says it: rigc's initial world is wind [1, 0] and gravity [0, 1] (@rig-c/core/environment), so the still schedule is the one stating it — wind [0, 0] is a calm the chains answer; the schedule reaches the renders and moves no byte the readings did not read, and without the flag no key is written",
    );
    say(
      'CK515_A_GUST_CHANGES_THE_FOLD_AND_STRETCH_READINGS_AND_THE_LINE_AND_CHECK_JSON_NAME_ITS_DIGEST',
      gust.status === 1 &&
        stretchOf(gust.text) !== stretchOf(none.text) &&
        foldingOf(gust.text) !== foldingOf(none.text) &&
        JSON.stringify(fig(gust.text).environment) === JSON.stringify({ path: '../gust.json', sha256: sha(gustPath), steps: 2 }) &&
        envLine(gust.out) === environmentLine({ path: '../gust.json', sha256: sha(gustPath), steps: 2 }) &&
        envLine(gust.out).includes(`sha256 ${sha(gustPath).slice(0, 16)}`),
      `wind [1, 0] then [40, 0] from 0.5 s: exit ${none.status} -> ${gust.status}; TEXTURE_STRETCH severity ${stretchOf(none.text)} -> ${stretchOf(gust.text)} (${String((fig(none.text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.status)} -> ${String((fig(gust.text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.status)}); ${FOLD_LINE} folding meshes ${foldingOf(none.text)} -> ${foldingOf(gust.text)}; TIP_OVER_ROOT ratio ${tipOf(none.text)} -> ${tipOf(gust.text)}; ${CLOTH_LINE} warnings ${warnOf(none.text)} -> ${warnOf(gust.text)}; line: ${envLine(gust.out).replace(gustPath, '<schedule>').slice(0, 90)}…; check.json sha256 ${String((fig(gust.text).environment as Record<string, unknown> | undefined)?.sha256)}`,
      "issue #538 bar 2 and the card's \"PR carries\": a schedule that moves a physics chain moves the readings taken under it, and the report names which schedule by its digest",
    );

    // CK516: the mutants, each read by rig-c's reader here too, so the detail is held to rigc's own sentence.
    const mutants: Array<[string, string]> = [
      ['spec', JSON.stringify({ spec: 'rigc-environment/2', steps: [{ t: 0, wind: [1, 0] }] })],
      ['unordered', steps([{ t: 0.5, wind: [1, 0] }, { t: 0.25, wind: [2, 0] }])],
      ['negative-t', steps([{ t: -1, wind: [1, 0] }])],
      ['null-in-pair', steps([{ t: 0, wind: [1, null] }])],
      ['not-finite', '{"spec":"rigc-environment/1","steps":[{"t":0,"wind":[1e999,0]}]}'],
      ['changes-nothing', steps([{ t: 0 }])],
      ['unknown-key', steps([{ t: 0, wind: [1, 0], gust: [2, 0] }])],
    ];
    const mutantRows = mutants.map(([label, text]) => {
      const path = schedule(`m-${label}`, text);
      let want = '';
      try {
        readEnvironmentSchedule(text, path);
      } catch (err) {
        if (err instanceof EnvironmentError) want = err.message;
      }
      return { label, path, want, r: run(`m-${label}`, path) };
    });
    const missingPath = join(root, 'no-such-schedule.json');
    const missing = { label: 'missing', path: missingPath, want: `--environment ${missingPath}: nothing at ${missingPath} — it takes a schedule file { "spec": "rigc-environment/1", "steps": [...] }`, r: run('m-missing', missingPath) };
    const failOf = (out: string): string => out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('FAIL')) ?? '';
    const refusedRight = (row: { path: string; want: string; r: { status: number; out: string; dir: string } }): boolean =>
      row.want !== '' && row.r.status === 1 && !existsSync(row.r.dir) && failOf(row.r.out) === `FAIL  ${ENVIRONMENT_RULE}: ${row.path} — ${row.want} (see rig-parts guide ${ENVIRONMENT_RULE})`;
    const all = [...mutantRows, missing];
    let direct = '';
    try {
      readCheckEnvironment(missingPath);
    } catch (err) {
      direct = err instanceof PartsError ? err.problems.map((q) => q.code).join(',') : String(err);
    }
    say(
      'CK516_EVERY_MALFORMED_SCHEDULE_AND_A_MISSING_FILE_IS_CHECK_ENVIRONMENT_WITH_RIGCS_SENTENCE_AND_NOTHING_WRITTEN',
      all.every(refusedRight) && direct === ENVIRONMENT_RULE,
      all.map((row) => `${row.label}: exit ${row.r.status}, --out ${existsSync(row.r.dir) ? 'WRITTEN' : 'absent'}, ${refusedRight(row) ? 'rigc\'s sentence' : `WRONG: ${failOf(row.r.out).slice(0, 160)}`}`).join('; ') + `; readCheckEnvironment on the missing path -> ${direct}`,
      "issue #538 bar 3: the schedule is read once, by rig-c's own reader, before rigc --version or a build — a wrong spec, an unordered or negative t, a pair holding null or Infinity (JSON's 1e999), a step changing nothing, a key rigc does not read, and a path with nothing at it each refuse by name with rigc's words, and --out is never created",
    );

    // CK517: rigc render's own refusals of a well-formed schedule, and build's pre-read.
    const nophysics = clothBuild(root, 'nophysics', (cs) => cs.filter((c) => c.type !== 'physics'));
    const npDir = join(root, 'check-nophysics-env');
    const np = nophysics.rig.status === 0 ? runCli(['check', '--rig', nophysics.out, '--parts', nophysics.parts, '--out', npDir, '--environment', gustPath]) : { status: -1, out: nophysics.rig.out };
    const latePath = schedule('late', steps([{ t: 0, wind: [1, 0] }, { t: 9, wind: [2, 0] }]));
    const late = run('late', latePath);
    const rigcSaid = (out: string, path: string, sentence: string): boolean => failOf(out).startsWith(`FAIL  ${ENVIRONMENT_RULE}: ${path} — --environment ${path}: ${sentence}`);
    const buildOut = join(root, 'build-env');
    const built = runCli(['build', '--config', join(root, 'bare.json'), '--source', join(root, 'none.png'), '--full', join(root, 'none'), '--out', buildOut, '--environment', mutantRows[0].path]);
    const builtFail = built.out.split('\n').find((l) => l.includes(`FAIL  ${ENVIRONMENT_RULE}`)) ?? '';
    say(
      'CK517_RIGC_RENDERS_REFUSAL_OF_A_SCHEDULE_ON_THIS_RIG_IS_CHECK_ENVIRONMENT_AND_BUILD_REFUSES_BEFORE_IT_ASSEMBLES',
      np.status === 1 &&
        rigcSaid(np.out, gustPath, 'the skeleton declares no physics constraint, so no environment moves anything in it') &&
        late.status === 1 &&
        rigcSaid(late.out, latePath, "entry 1's t 9 falls after the last frame of every set drawn") &&
        built.status === 1 &&
        builtFail.startsWith(`[assemble]   FAIL  ${ENVIRONMENT_RULE}: ${mutantRows[0].path} — ${mutantRows[0].want}`) &&
        !existsSync(join(buildOut, 'parts.json')),
      `no physics constraint: exit ${np.status}, ${failOf(np.out).replace(new RegExp(gustPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<schedule>').slice(0, 170)}; a step at 9 s of a 3.333 s idle: exit ${late.status}, ${failOf(late.out).replace(new RegExp(latePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<schedule>').slice(0, 170)}; build with a wrong spec: exit ${built.status}, ${builtFail.replace(mutantRows[0].path, '<schedule>').slice(0, 90)}…, parts.json ${existsSync(join(buildOut, 'parts.json')) ? 'WRITTEN' : 'absent'}`,
      "issue #538: what a well-formed schedule cannot do to this rig is rigc render's to refuse, not this package's to re-derive — its --environment line is carried by name; build reads the schedule by the same reader before assemble, as it reads --requirements",
    );
    runWindBandCases(root, bare, nophysics, say);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #590: `check --wind-band <spec.json>` and `build --wind-band <spec.json>` (`rig-parts-wind-band/1`).
 * WB01: a steady-wind sweep across `min..max` by `step` on the cloth fixture reports `WIND_BAND` (`mode: "steady"`,
 * `band`, `pairs_holding_all_steps`, and per-pair `band`, `breaks`, `readings`), prints one `WIND_BAND:` line per
 * pair that breaks inside the swept range plus the summary line, leaves `PASS: true`, and removes its `_wind_band`
 * scratch directory. WB02: the planted mutants (`ignoreBreaks` and `silentPairs`) fail WB01's predicate. WB03: the
 * `--max 16` seam optimization is byte-exact against `--max 640` (`idle/seam.json` identical byte for byte). WB04:
 * every missing/malformed field, unknown key, >64 step range, unknown slot, unbanded pair (`face:skirt`), non-physics
 * rig, or zero-wind physics rig is refused as `CHECK_WIND_BAND` with `--out` absent, and `build --wind-band` refuses
 * before `parts.json` is written. WB05: `check` without `--wind-band` writes no `WIND_BAND` key or console line and
 * is byte-identical to the `--wind-band` run minus `WIND_BAND`, and `rig-parts guide` resolves `CHECK_WIND_BAND` and
 * `WIND_BAND`.
 */
function runWindBandCases(
  root: string,
  bare: ReturnType<typeof clothBuild>,
  nophysics: ReturnType<typeof clothBuild>,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const wbDir = join(root, 'wind-band');
  mkdirSync(wbDir, { recursive: true });
  const writeSpec = (name: string, doc: unknown): string => {
    const p = join(wbDir, `${name}.json`);
    writeFileSync(p, typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
    return p;
  };
  // In CLOTH_PARTS, hair_back's crown (y 20..72) and face (y 44..94) sit on `head` with 0 relative motion under wind,
  // while hair_back's physics tails (x 50..76, 164..190, y 72..300) and skirt's physics tiers (x 68..172, y 160..280)
  // overlap at the hem and open under strong steady wind.
  const specPath = writeSpec('good', {
    spec: WIND_BAND_SPEC,
    min: 0,
    max: 8,
    step: 4,
    fps: 12,
    max_gap: 50,
    max_ghost: 20,
    pairs: ['hair_back:face', 'hair_back:skirt'],
  });
  const checkOut = join(wbDir, 'check-good');
  const goodRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', checkOut, '--wind-band', specPath]);
  const goodText = existsSync(join(checkOut, 'check.json')) ? readFileSync(join(checkOut, 'check.json'), 'utf8') : null;
  const goodJson = goodText === null ? null : (JSON.parse(goodText) as Record<string, unknown>);
  const wb = (goodJson?.[WIND_BAND_LINE] as WindBandLine | undefined) ?? null;
  const pairHold = wb?.pairs.find((p) => p.pair === 'hair_back|face') ?? null;
  const pairBreak = wb?.pairs.find((p) => p.pair === 'hair_back|skirt') ?? null;
  const printedWbLines = goodRun.out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${WIND_BAND_LINE}:`));
  const expectedWbLines = wb === null ? [] : windBandLines(wb).map((l) => l.trim());
  const scratchGone = !existsSync(join(checkOut, '_wind_band'));
  say(
    'WB01_STEADY_WIND_SWEEP_REPORTS_THE_BAND_EACH_PAIR_HOLDS_AND_THE_BREAKING_PAIR_LINE',
    goodRun.status === 0 &&
      goodJson?.PASS === true &&
      wb !== null &&
      wb.status === 'REPORTED' &&
      wb.spec === WIND_BAND_SPEC &&
      wb.path === '../good.json' &&
      resolve(checkOut, wb.path) === resolve(specPath) &&
      wb.sha256 === createHash('sha256').update(readFileSync(specPath)).digest('hex') &&
      wb.steady_wind_only === true &&
      JSON.stringify(wb.steps) === '[0,4,8]' &&
      JSON.stringify(wb.gravity) === '[0,1]' &&
      wb.fps === 12 &&
      wb.max_gap === 50 &&
      wb.max_ghost === 20 &&
      wb.holds_from === 0 &&
      wb.holds_to === 0 &&
      wb.pairs_holding_all === 1 &&
      pairHold !== null &&
      pairHold.holds_all === true &&
      pairHold.holds_from === 0 &&
      pairHold.holds_to === 8 &&
      pairHold.first_break_below === null &&
      pairHold.first_break_above === null &&
      pairHold.steps.length === 3 &&
      pairBreak !== null &&
      pairBreak.holds_all === false &&
      pairBreak.holds_from === 0 &&
      pairBreak.holds_to === 0 &&
      pairBreak.first_break_below === null &&
      pairBreak.first_break_above?.x === 4 &&
      pairBreak.steps.length === 3 &&
      printedWbLines.length === 2 &&
      JSON.stringify(printedWbLines) === JSON.stringify(expectedWbLines) &&
      printedWbLines[0].includes('band [0, 0] of [0, 8]; 1/2 pair(s) hold throughout') &&
      printedWbLines[1].startsWith('WIND_BAND: pair "hair_back|skirt" — holds [0, 0]; first break above at x = 4') &&
      scratchGone,
    `exit ${goodRun.status}, PASS=${String(goodJson?.PASS)}, band=[${String(wb?.holds_from)}, ${String(wb?.holds_to)}], holdingAll=${String(wb?.pairs_holding_all)}; hair_back|face holds=[${String(pairHold?.holds_from)}, ${String(pairHold?.holds_to)}]; hair_back|skirt holds=[${String(pairBreak?.holds_from)}, ${String(pairBreak?.holds_to)}] steps=${JSON.stringify(pairBreak?.steps ?? [])}; console=${JSON.stringify(printedWbLines)}; scratchGone=${scratchGone}`,
    'issue #590: check --wind-band sweeps steady wind [x, 0] with gravity [0, 1] across min..max by step, records each pair\'s steps, breaks and steady-wind band in check.json\'s WIND_BAND without flipping PASS, and prints the summary line plus one WIND_BAND line per breaking pair',
  );

  // WB02: planted mutants — ignoring breaks or silencing per-pair console lines fails WB01's check.
  const rigDoc = JSON.parse(readFileSync(join(bare.out, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const motionDoc = JSON.parse(readFileSync(join(bare.out, 'motion.json'), 'utf8')) as Record<string, unknown>;
  const parsedWb = readWindBand(specPath);
  resolveWindBand(parsedWb, {
    rig: rigDoc,
    rigPath: join(bare.out, 'rig.json'),
    motion: motionDoc,
    motionPath: join(bare.out, 'motion.json'),
  });
  const runRigc: RigcRunner = (args) => {
    const r = spawnSync(suiteRigc(), [...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const mutWb = measureWindBand(
    parsedWb,
    join(checkOut, 'build'),
    join(wbDir, 'scratch-mut'),
    ['idle'],
    runRigc,
    { ignoreBreaks: true },
  );
  const mutSilentLines = wb === null ? [] : windBandLines(wb, { silentPairs: true });
  say(
    'WB02_PLANTED_MUTANTS_IGNORING_BREAKS_OR_SILENCING_PAIR_LINES_FAIL_THE_READING',
    mutWb.pairs_holding_all === 2 &&
      mutWb.holds_from === 0 &&
      mutWb.holds_to === 8 &&
      mutWb.pairs.every((p) => p.holds_all && p.holds_from === 0 && p.holds_to === 8 && p.first_break_below === null && p.first_break_above === null) &&
      mutSilentLines.length === 1 &&
      !mutSilentLines.some((l) => l.includes('pair "hair_back|skirt"')),
    `ignoreBreaks: holdingAll=${String(mutWb.pairs_holding_all)}, band=[${String(mutWb.holds_from)}, ${String(mutWb.holds_to)}]; silentPairs lines=${JSON.stringify(mutSilentLines)}`,
    'issue #590: a mutant that ignores max_gap/max_ghost breaks reports every pair as holding [0, 8], and a mutant that omits per-pair console lines prints only the summary line; both fail WB01',
  );

  // WB03: ruling 5 — seam.json is byte-identical at --max 16 and --max 640 under steady wind.
  const envStepPath = writeSpec('env-step-4', {
    spec: 'rigc-environment/1',
    steps: [{ t: 0, wind: [4, 0], gravity: [0, 1] }],
  });
  const seam16Dir = join(wbDir, 'seam-16');
  const seam640Dir = join(wbDir, 'seam-640');
  const r16 = runRigc([
    'render',
    '--candidate',
    join(checkOut, 'build'),
    '--seam',
    'hair_back:skirt',
    '--fps',
    '12',
    '--max',
    '16',
    '--environment',
    envStepPath,
    '--out',
    seam16Dir,
  ]);
  const r640 = runRigc([
    'render',
    '--candidate',
    join(checkOut, 'build'),
    '--seam',
    'hair_back:skirt',
    '--fps',
    '12',
    '--max',
    '640',
    '--environment',
    envStepPath,
    '--out',
    seam640Dir,
  ]);
  const seam16Bytes = existsSync(join(seam16Dir, 'idle', 'seam.json')) ? readFileSync(join(seam16Dir, 'idle', 'seam.json'), 'utf8') : '';
  const seam640Bytes = existsSync(join(seam640Dir, 'idle', 'seam.json')) ? readFileSync(join(seam640Dir, 'idle', 'seam.json'), 'utf8') : '';
  const f16 = existsSync(join(seam16Dir, 'frames.json')) ? readFrameSet(seam16Dir) : null;
  const f640 = existsSync(join(seam640Dir, 'frames.json')) ? readFrameSet(seam640Dir) : null;
  say(
    'WB03_SEAM_JSON_IS_BYTE_IDENTICAL_AT_MAX_16_AND_MAX_640',
    r16.status === 0 &&
      r640.status === 0 &&
      seam16Bytes.length > 0 &&
      seam16Bytes === seam640Bytes &&
      f16 !== null &&
      f640 !== null &&
      Math.max(f16.viewport.pixelWidth, f16.viewport.pixelHeight) <= 16 &&
      Math.max(f640.viewport.pixelWidth, f640.viewport.pixelHeight) > 16,
    `r16=${r16.status} (${f16?.viewport.pixelWidth ?? 0}x${f16?.viewport.pixelHeight ?? 0}), r640=${r640.status} (${f640?.viewport.pixelWidth ?? 0}x${f640?.viewport.pixelHeight ?? 0}), seam.json bytes=${seam16Bytes.length}, identical=${seam16Bytes === seam640Bytes}`,
    'issue #590 ruling 5: rigc render --seam computes seam cells on the canonical drawing grid independent of the frame raster size (--max), so --max 16 and --max 640 produce byte-identical seam.json',
  );

  // WB04: every malformed or inapplicable wind-band spec is refused as CHECK_WIND_BAND with nothing written.
  const baseSpec = {
    spec: WIND_BAND_SPEC,
    min: 0,
    max: 4,
    step: 2,
    fps: 12,
    max_gap: 0,
    max_ghost: 5,
    pairs: ['hair_back:face'],
  };
  const finer = readWindBand(writeSpec('sub-micro-grid', { ...baseSpec, max: 2e-7, step: 1e-7 }));
  const commaPair = writeSpec('comma-pair', { ...baseSpec, pairs: ['hair_back,skirt:face'] });
  say(
    'CK1861_WIND_GRID_KEEPS_DISTINCT_POINTS_AND_REFUSES_AMBIGUOUS_SEAM_ARGUMENTS',
    JSON.stringify(finer.steps) === '[0,1e-7,2e-7]' && refusesWindProbe(() => readWindBand(commaPair), WIND_BAND_RULE),
    `wind points [${finer.steps.join(', ')}]`,
    'a valid sub-micro grid keeps its samples distinct; the rigc seam flag reserves commas for separating pairs',
  );

  const resolved = readWindBand(writeSpec('boundary-good', baseSpec));
  const slots = [{ name: 'hair_back' }, { name: 'face' }];
  const physics = { type: 'physics', name: 'tail', bone: 'hair_back', wind: 1 };
  const windInputs = {
    rigPath: 'rig.json',
    motionPath: 'motion.json',
    rig: { slots, constraints: [physics] },
    motion: { animations: { idle: { tracks: [] } } },
  };
  resolveWindBand(resolved, windInputs);
  const badRigs = [
    { slots: [Object.create({ name: 'hair_back' }), slots[1]], constraints: [physics] },
    { slots: [...slots, slots[0]], constraints: [physics] },
    { slots, constraints: [{ ...physics, wind: Infinity }] },
  ];
  const badTracks = [
    { physics: 'absent', property: 'wind', keys: [{ t: 0, v: 1 }] },
    { physics: 'tail', property: 'wind', keys: new Array<unknown>(1) },
  ];
  const rejectedRigs = badRigs.filter(rig => refusesWindProbe(() => resolveWindBand(resolved, { ...windInputs, rig }), WIND_BAND_RULE));
  const rejectedTracks = badTracks.filter(track => refusesWindProbe(() => resolveWindBand(resolved, {
    ...windInputs,
    rig: { slots, constraints: [{ ...physics, wind: 0 }] },
    motion: { animations: { idle: { tracks: [track] } } },
  }), WIND_BAND_RULE));
  say(
    'CK1861_WIND_RESOLUTION_REQUIRES_OWN_UNIQUE_SLOTS_AND_REAL_WIND_RESPONSE',
    rejectedRigs.length === badRigs.length && rejectedTracks.length === badTracks.length,
    `refused ${rejectedRigs.length}/${badRigs.length} rigs and ${rejectedTracks.length}/${badTracks.length} tracks`,
    'a rig with declared slot names and finite wind resolves; inherited slots, duplicated slots and invalid wind declarations refuse by name',
  );

  const boundarySweep = join(wbDir, 'invalid-boundary-sweep');
  let renderCalls = 0;
  const unexpectedRender: RigcRunner = () => {
    renderCalls++;
    return { status: 1, out: 'unexpected render with invalid wind input' };
  };
  const badSweeps = [
    { ...resolved, steps: [] },
    { ...resolved, steps: new Array<number>(3) },
    { ...resolved, steps: [0, Infinity] },
    { ...resolved, max_gap: NaN },
    { ...resolved, pairs: [...resolved.pairs, { pair: 'face|hair_back', a: 'face', b: 'hair_back' }] },
  ];
  const rejectedSweeps = badSweeps.filter(wb => refusesWindProbe(
    () => measureWindBand(wb, 'candidate', boundarySweep, ['idle'], unexpectedRender), WIND_BAND_RULE,
  ));
  say(
    'CK1861_WIND_INVALID_SWEEPS_REFUSE_BEFORE_TOUCHING_THE_RENDERER',
    rejectedSweeps.length === badSweeps.length && renderCalls === 0 && !existsSync(boundarySweep) && wb?.status === 'REPORTED',
    `refused ${rejectedSweeps.length}/${badSweeps.length}, render calls ${renderCalls}, valid sweep ${wb?.status}`,
    'invalid schedules and repeated pairs fail before scratch output or a rigc call; the real sweep above reports its readings',
  );

  const badSpecs: Array<[string, unknown, string]> = [
    ['not-json', '{not json', 'does not parse as JSON'],
    ['not-obj', '[]', `is an array; a ${WIND_BAND_SPEC} JSON object is required`],
    ['unknown-key', { ...baseSpec, extra: 1 }, 'unknown key;'],
    ['no-spec', { ...baseSpec, spec: undefined }, 'is missing;'],
    ['bad-spec', { ...baseSpec, spec: 'rig-parts-wind-band/2' }, `is "rig-parts-wind-band/2"; "${WIND_BAND_SPEC}" is required`],
    ['no-min', { ...baseSpec, min: undefined }, 'is missing;'],
    ['no-max', { ...baseSpec, max: undefined }, 'is missing;'],
    ['no-step', { ...baseSpec, step: undefined }, 'is missing;'],
    ['no-fps', { ...baseSpec, fps: undefined }, 'is missing;'],
    ['no-gap', { ...baseSpec, max_gap: undefined }, 'is missing;'],
    ['no-ghost', { ...baseSpec, max_ghost: undefined }, 'is missing;'],
    ['no-pairs', { ...baseSpec, pairs: undefined }, 'is missing;'],
    ['min-ge-max', { ...baseSpec, min: 4, max: 4 }, 'min is 4 and max is 4; min < max is required'],
    ['step-le-0', { ...baseSpec, step: 0 }, 'is 0; a positive number (> 0) is required'],
    ['non-int-steps', { ...baseSpec, min: 0, max: 1, step: 0.3 }, 'an integer number of steps (within 1e-6) is required'],
    ['too-many-steps', { ...baseSpec, min: 0, max: WIND_BAND_MAX_STEPS + 1, step: 1 }, `between 1 and ${WIND_BAND_MAX_STEPS} steps is required`],
    ['bad-fps', { ...baseSpec, fps: 0 }, 'is 0; a positive integer (>= 1) is required'],
    ['neg-gap', { ...baseSpec, max_gap: -1 }, 'is -1; a non-negative integer (>= 0) is required'],
    ['frac-ghost', { ...baseSpec, max_ghost: 1.5 }, 'is 1.5; a non-negative integer (>= 0) is required'],
    ['empty-pairs', { ...baseSpec, pairs: [] }, 'a non-empty array of "<a>|<b>" or "<a>:<b>" slot pairs is required'],
    ['same-slot', { ...baseSpec, pairs: ['face:face'] }, 'naming two distinct non-empty slots is required'],
    ['dup-pair', { ...baseSpec, pairs: ['hair_back:face', 'face|hair_back'] }, 'duplicates an earlier pair in pairs'],
  ];
  const badReaderOk = badSpecs.every(([label, doc, needle]) => {
    const p = writeSpec(`bad-${label}`, doc);
    try {
      readWindBand(p);
      return false;
    } catch (err) {
      return err instanceof PartsError && err.problems.every((q) => q.code === WIND_BAND_RULE) && err.problems.some((q) => q.detail.includes(needle));
    }
  });
  const missingWbPath = join(wbDir, 'no-such-wind-band.json');
  const missingWbRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', join(wbDir, 'out-missing'), '--wind-band', missingWbPath]);
  const unknownSlotPath = writeSpec('unknown-slot', { ...baseSpec, pairs: ['face:no_such_slot'] });
  const unknownSlotRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', join(wbDir, 'out-unknown-slot'), '--wind-band', unknownSlotPath]);
  const unbandedPath = writeSpec('unbanded', { ...baseSpec, pairs: ['face:skirt'] });
  const unbandedOut = join(wbDir, 'out-unbanded');
  const unbandedRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', unbandedOut, '--wind-band', unbandedPath]);
  const npWbOut = join(wbDir, 'out-nophysics');
  const npWbRun = runCli(['check', '--rig', nophysics.out, '--parts', nophysics.parts, '--out', npWbOut, '--wind-band', specPath]);
  const zeroWindRigDoc: Record<string, unknown> = {
    ...rigDoc,
    constraints: ((rigDoc.constraints as Array<Record<string, unknown>> | undefined) ?? []).map((c) => (c.type === 'physics' ? { ...c, wind: 0 } : c)),
  };
  let zeroWindDetail = '';
  try {
    resolveWindBand(readWindBand(specPath), {
      rig: zeroWindRigDoc,
      rigPath: join(bare.out, 'rig.json'),
      motion: motionDoc,
      motionPath: join(bare.out, 'motion.json'),
    });
  } catch (err) {
    zeroWindDetail = err instanceof PartsError ? err.problems.map((q) => `${q.code}:${q.detail}`).join(' | ') : String(err);
  }
  const buildWbOut = join(wbDir, 'build-bad-wb');
  const badSpecFile = writeSpec('bad-for-build', { ...baseSpec, spec: 'rig-parts-wind-band/2' });
  const buildWbRun = runCli([
    'build',
    '--config',
    join(root, 'bare.json'),
    '--source',
    join(root, 'none.png'),
    '--full',
    join(root, 'none'),
    '--out',
    buildWbOut,
    '--wind-band',
    badSpecFile,
  ]);
  say(
    'WB04_EVERY_MALFORMED_OR_UNAPPLICABLE_WIND_BAND_IS_REFUSED_AS_CHECK_WIND_BAND_WITH_NOTHING_WRITTEN',
    badReaderOk &&
      missingWbRun.status === 1 &&
      missingWbRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      !existsSync(join(wbDir, 'out-missing')) &&
      unknownSlotRun.status === 1 &&
      unknownSlotRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      unknownSlotRun.out.includes('names slot "no_such_slot"') &&
      !existsSync(join(wbDir, 'out-unknown-slot')) &&
      unbandedRun.status === 1 &&
      unbandedRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      unbandedRun.out.includes('rigc read no seam band on any frame of idle') &&
      !existsSync(unbandedOut) &&
      npWbRun.status === 1 &&
      npWbRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      npWbRun.out.includes('declares no physics constraint') &&
      !existsSync(npWbOut) &&
      zeroWindDetail.startsWith(`${WIND_BAND_RULE}:`) &&
      zeroWindDetail.includes('answers wind (every constraint has wind 0)') &&
      buildWbRun.status === 1 &&
      buildWbRun.out.includes(`[assemble]   FAIL  ${WIND_BAND_RULE}:`) &&
      !existsSync(join(buildWbOut, 'parts.json')),
    `badReaderOk=${badReaderOk}; missing=${missingWbRun.status}; unknownSlot=${unknownSlotRun.status}; unbanded=${unbandedRun.status} (outExists=${existsSync(unbandedOut)}); nophysics=${npWbRun.status}; zeroWind=${zeroWindDetail.slice(0, 80)}; build=${buildWbRun.status}`,
    'issue #590 ruling 2: every field of rig-parts-wind-band/1 is required with no fallback to SEAM_OVER_MOTION, and malformed specs, >64 steps, unknown slots, unbanded pairs, and rigs without wind-answering physics constraints refuse as CHECK_WIND_BAND with --out absent',
  );

  // WB05: check without --wind-band is byte-identical to check with --wind-band minus WIND_BAND, and guide resolves both names.
  // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside while both reports' build.model_sha256 are held to their model files.
  const bareText = existsSync(join(bare.checkOut, 'check.json')) ? readFileSync(join(bare.checkOut, 'check.json'), 'utf8') : null;
  const bareJson = bareText === null ? null : (JSON.parse(bareText) as Record<string, unknown>);
  const strippedBareText = (() => {
    if (bareJson === null) return null;
    const copy = { ...bareJson };
    delete copy.build;
    return `${JSON.stringify(copy, null, 1)}\n`;
  })();
  const strippedGoodText = (() => {
    if (goodJson === null) return null;
    const copy = { ...goodJson };
    delete copy[WIND_BAND_LINE];
    delete copy.build;
    return `${JSON.stringify(copy, null, 1)}\n`;
  })();
  const wbBuildMatches =
    checkBuildMatchesModel(join(bare.checkOut, 'check.json'), join(bare.checkOut, 'build', 'skeleton.model.json')) &&
    checkBuildMatchesModel(join(checkOut, 'check.json'), join(checkOut, 'build', 'skeleton.model.json'));
  const guideRuleRun = runCli(['guide', WIND_BAND_RULE]);
  const guideLineRun = runCli(['guide', WIND_BAND_LINE]);
  say(
    'WB05_CHECK_WITHOUT_WIND_BAND_IS_BYTE_IDENTICAL_AND_GUIDE_RESOLVES_THE_NEW_NAMES',
    bareText !== null &&
      bareJson !== null &&
      !(WIND_BAND_LINE in bareJson) &&
      !(bare.check?.out ?? '').includes(`${WIND_BAND_LINE}:`) &&
      strippedGoodText === strippedBareText &&
      wbBuildMatches &&
      guideRuleRun.status === 0 &&
      guideRuleRun.out.includes(WIND_BAND_RULE) &&
      guideLineRun.status === 0 &&
      guideLineRun.out.includes(WIND_BAND_LINE),
    `bare has WIND_BAND=${bareJson !== null && WIND_BAND_LINE in bareJson}; strippedGood===bare=${strippedGoodText === strippedBareText}; buildMatch=${wbBuildMatches}; guide ${WIND_BAND_RULE}=${guideRuleRun.status}, guide ${WIND_BAND_LINE}=${guideLineRun.status}`,
    'issue #590: check without --wind-band writes no WIND_BAND key or console line and is byte-for-byte identical to the --wind-band check.json minus WIND_BAND; rig-parts guide resolves both CHECK_WIND_BAND and WIND_BAND',
  );
}

/**
 * Issue #501: CLOTH_SETTLES, every physics chain read by its tip on the idle as `check` renders it — a warning, never
 * a bar. CS01 the reading by hand (a point that moves then stops, a speed at the floor, the chains of a small tree);
 * CS02 the cloth fixture as drafted, whose idle keys no bone above the skirt, warns on the skirt with the times the
 * definition gives off check's own geometry, and check still passes with exit 0; CS03 the same fixture with a hip
 * turn in the idle keeps every chain alive (the positive control); CS04 the mutants: the reading's lines removed
 * print nothing, which CS02's predicate refuses, and the floor at 0 never settles; CS05 the fixture with its physics
 * constraints left out is a SKIP by name with no key in check.json.
 */
function runClothSettlesCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // CS01 — by hand. A point at x 0, 1, 2, 3, 3, 3 at t 0 .. 2.5 every 0.5 s: speeds 2, 2, 2, 0, 0 rig px/s, so it
  // settles at the frame at t 1.5. A point at 0, F, 2F (F the floor) at t 0, 1, 2 moves at exactly the floor and never
  // settles (under is strict; 2F - F is F exactly).
  const world = (x: number): BoneWorld => ({ a: 1, b: 0, c: 0, d: 1, worldX: x, worldY: 0 });
  const steps: BoneTrack = { bone: 'p', setup: world(0), frames: [0, 1, 2, 3, 3, 3].map(world), times: [0, 0.5, 1, 1.5, 2, 2.5] };
  const atFloor: BoneTrack = { bone: 'p', setup: world(0), frames: [0, CLOTH_SETTLE_FLOOR, 2 * CLOTH_SETTLE_FLOOR].map(world), times: [0, 1, 2] };
  const one = { tip: 'p', root: 'p', links: 1, length: 0 };
  const stops = clothRow(one, steps);
  const badTracks = [
    { ...steps, frames: new Array<BoneWorld>(steps.frames.length) },
    { ...steps, times: [0] },
    { ...steps, times: steps.times.map(() => 0) },
    { ...steps, frames: steps.frames.map((_, i) => world(i === 0 ? 0 : 1e200)) },
  ];
  const rejectedTracks = badTracks.filter(track => refusesWindProbe(() => clothRow(one, track), 'CHECK_GEOMETRY_FILE'));
  say(
    'CK1861_WIND_CLOTH_TRACK_REFUSES_UNMEASURABLE_TIP_SPEEDS',
    rejectedTracks.length === badTracks.length && stops.settles_at === 1.5 && stops.max_rig_px_per_s === 2,
    `refused ${rejectedTracks.length}/${badTracks.length}; valid settle ${stops.settles_at}, speed ${stops.max_rig_px_per_s}`,
    'sparse transforms, mismatched or repeated times and overflowing tip speed are missing measurements, with a finite track as the control',
  );
  const testPhysics = [{ name: 'hold', bone: 'p', in: 'rig.json' as const }];
  const properChain = clothChains({ bones: [{ name: 'p' }] }, testPhysics);
  const selfParent = { bones: [{ name: 'p', parent: 'p' }] };
  say(
    'CK1861_WIND_CLOTH_CHAIN_REFUSES_A_SELF_PARENT',
    properChain.length === 1 && properChain[0].root === 'p' &&
      refusesWindProbe(() => clothChains(selfParent, testPhysics), 'CHECK_CLOTH_CHAIN'),
    `valid chain count ${properChain.length}`,
    'a physics leaf reaches its own chain root; a self-parent refuses by name instead of trapping the parent walk',
  );
  const ends = clothRow({ ...one, length: 10 }, steps);
  const never = clothRow(one, atFloor);
  const tree = {
    bones: [
      { name: 'root' },
      { name: 'hip', parent: 'root' },
      { name: 'a0', parent: 'hip', length: 10 },
      { name: 'a1', parent: 'a0', length: 10 },
      { name: 'b0', parent: 'a1', length: 5 },
      { name: 'b1', parent: 'a1', length: 6 },
      { name: 'c', parent: 'hip' },
      { name: 'd', parent: 'c' },
    ],
  };
  const held = ['a0', 'a1', 'b0', 'b1', 'b1', 'd'].map((bone, i) => ({ name: `k${i}`, bone, in: 'rig.json' as const }));
  const chains = clothChains(tree, held);
  say(
    'CS01_A_TIP_SETTLES_AT_THE_FIRST_FRAME_FROM_WHICH_IT_STAYS_UNDER_THE_FLOOR_AND_A_CHAIN_IS_A_PHYSICS_LEAF_AND_THE_RUN_ABOVE_IT',
    stops.settles_at === 1.5 &&
      stops.point === 'origin' &&
      stops.max_rig_px_per_s === 2 &&
      stops.min_rig_px_per_s === 0 &&
      ends.settles_at === 1.5 &&
      ends.point === 'end' &&
      never.settles_at === null &&
      JSON.stringify(chains) === JSON.stringify([
        { tip: 'b0', root: 'a0', links: 3, length: 5 },
        { tip: 'b1', root: 'a0', links: 3, length: 6 },
        { tip: 'd', root: 'd', links: 1, length: 0 },
      ]) &&
      clothLine([stops, never], 2, 6, 2.5).status === 'WARN' &&
      clothLine([never], 2, 6, 2.5).status === 'CLEAR' &&
      clothLine([], 2, 6, 2.5, 'why').status === 'SKIP',
    `moves then stops: settles_at ${String(stops.settles_at)} (${stops.point}), speeds ${stops.max_rig_px_per_s}..${stops.min_rig_px_per_s}; its end at length 10: ${String(ends.settles_at)} (${ends.point}); one step at the floor ${CLOTH_SETTLE_FLOOR}: ${String(never.settles_at)}; chains ${JSON.stringify(chains)}`,
    'issue #501: the definition, every figure by hand — speeds are distance over time between frames, a chain settles at the first frame from which every speed to the last is under the floor (strictly), a leaf is a physics bone with no physics bone under it, and its root is the top of the run of physics bones above it (c carries none, so d is a chain of one); a translate leaf of no length is tracked at its origin',
  );

  const root = temp('cloth-settles');
  try {
    const bare = clothBuild(root, 'bare');
    const motion = bare.config.motion as { duration: number; tracks: unknown[] };
    const hipped = clothBuild(root, 'hipped', (cs) => cs, { motion: { ...motion, tracks: [...motion.tracks, { bone: 'hip', prop: 'rotate', amp: 0.2, period: motion.duration, phase: 0 }] } });
    const lines = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, '').trim());
    const clothOf = (checkOut: string): ClothLine | null => (readJsonFile(join(checkOut, 'check.json'))?.[CLOTH_LINE] as ClothLine | undefined) ?? null;
    const bareLine = clothOf(bare.checkOut);
    const hipLine = clothOf(hipped.checkOut);
    const bareOut = bare.check?.out ?? bare.rig.out;
    // The definition again, off check's own idle geometry and the built rig.json: each chain's leaf, its end, its speeds.
    const byHand = (line: ClothLine | null, checkOut: string, rigDir: string): string[] => {
      if (line === null) return ['no CLOTH_SETTLES in check.json'];
      const geo = readJsonFile(join(checkOut, 'idle_frames', 'idle', GEOMETRY_FILE)) as { frames: Array<{ time: number; bones: Array<{ name: string; a: number; c: number; worldX: number; worldY: number }> }> } | null;
      const rigBones = ((readJsonFile(join(rigDir, 'rig.json'))?.bones ?? []) as Array<{ name: string; length?: number }>);
      if (geo === null) return ['no idle geometry.json'];
      return line.rows.flatMap((row) => {
        const L = rigBones.find((b) => b.name === row.tip)?.length ?? 0;
        const p = geo.frames.map((f) => {
          const b = f.bones.find((x) => x.name === row.tip);
          return b === undefined ? [NaN, NaN] : [b.worldX + L * b.a, b.worldY + L * b.c];
        });
        let s = p.length - 1;
        while (s > 0 && Math.hypot(p[s][0] - p[s - 1][0], p[s][1] - p[s - 1][1]) / (geo.frames[s].time - geo.frames[s - 1].time) < CLOTH_SETTLE_FLOOR) s--;
        const want = s < p.length - 1 ? Math.round(geo.frames[s].time * 1000) / 1000 : null;
        return want === row.settles_at ? [] : [`${row.tip}: check ${String(row.settles_at)}, by hand ${String(want)}`];
      });
    };
    const bareMiss = byHand(bareLine, bare.checkOut, bare.out);
    const warnLines = lines(bareOut).filter((l) => l.startsWith('WARN chain '));
    const settled = bareLine?.rows.filter((r) => r.settles_at !== null) ?? [];
    const summaryLine = lines(bareOut).find((l) => l.startsWith('check: ')) ?? '';
    const sees = (out: string, line: ClothLine | null): boolean =>
      line !== null && line.status === 'WARN' && lines(out).some((l) => l.startsWith(`${CLOTH_LINE}: WARN — `) && l.includes(CLOTH_FLOOR_TEXT) && l.includes(CLOTH_LEVERS_TEXT)) && lines(out).filter((l) => l.startsWith('WARN chain ')).length === line.warnings;
    say(
      'CS02_A_SKIRT_NO_IDLE_KEY_DRIVES_SETTLES_AND_WARNS_WITH_ITS_CHAIN_SECONDS_AND_FLOOR_AND_CHECK_STILL_PASSES',
      bare.check !== null &&
        bare.check.status === 0 &&
        summaryLine.startsWith('check: PASS; ') &&
        summaryLine.endsWith(`; ${(bareLine?.warnings ?? -1) + (((readJsonFile(join(bare.checkOut, 'check.json'))?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined)?.warnings) ?? 0)} warning(s) (${MOTION_SEAM_LINE in (readJsonFile(join(bare.checkOut, 'check.json')) ?? {}) ? `${MOTION_SEAM_LINE}, ` : ''}${CLOTH_LINE}, not a bar)`) &&
        readJsonFile(join(bare.checkOut, 'check.json'))?.PASS === true &&
        sees(bareOut, bareLine) &&
        settled.length > 0 &&
        settled.some((r) => r.tip.startsWith('skirt')) &&
        settled.every((r) => (r.settles_at as number) < (bareLine as ClothLine).duration) &&
        warnLines.every((l, i) => l === clothWarnText(settled[i], (bareLine as ClothLine).duration)) &&
        bareMiss.length === 0,
      `exit ${bare.check?.status ?? 'not run'}; ${summaryLine}; ${lines(bareOut).find((l) => l.startsWith(`${CLOTH_LINE}:`))?.slice(0, 170) ?? 'no line'}…; ${warnLines.slice(0, 3).join(' | ')}; by hand: ${bareMiss.length === 0 ? `every one of ${bareLine?.rows.length ?? 0} chain(s) the same` : bareMiss.slice(0, 3).join('; ')}`,
      "issue #501 bar 1 and 2, from the consumer's measurement: the drafted idle keys the breath and the head, never hip, so the skirt's trees move only by rigc's physics reset and come to rest inside the loop — every bar passes, and only this line says so. The times are the definition's, recomputed here from check's idle geometry.json; the exit status and check: PASS do not move, and the summary counts the warnings apart from the bars",
    );
    const hipMiss = byHand(hipLine, hipped.checkOut, hipped.out);
    say(
      'CS03_THE_SAME_SKIRT_UNDER_A_HIP_KEY_IN_THE_IDLE_STAYS_ALIVE_AND_THE_LINE_IS_CLEAR',
      hipped.check !== null &&
        hipped.check.status === 0 &&
        hipLine !== null &&
        hipLine.status === 'CLEAR' &&
        hipLine.warnings === 0 &&
        hipLine.rows.length === (bareLine?.rows.length ?? -1) &&
        hipLine.rows.every((r) => r.settles_at === null) &&
        !lines(hipped.check.out).some((l) => l.startsWith('WARN chain ')) &&
        hipMiss.length === 0,
      `exit ${hipped.check?.status ?? 'not run'}; ${hipLine === null ? 'no line' : `${hipLine.status}, ${hipLine.rows.length} chain(s), slowest tip ${Math.min(...hipLine.rows.map((r) => r.min_rig_px_per_s))} rig px/s`}; ${lines(hipped.check?.out ?? '').find((l) => l.startsWith('check: ')) ?? ''}`,
      "issue #501's positive control: a hip turn of 0.2 degrees over the idle's period drives every tree, so no tip stays under the floor to the idle's end and nothing warns — a tip may pass under it on a frame where the sine turns (measured here at 0.001088 rig px/s on one frame), which is why settling is read to the last frame and not off the slowest one; the turn is that small because the bars hold it — a hip translate of 2 px fails TIP_OVER_ROOT (the root carried as far as the hem) and a turn of 1 degree CHAIN_LAG (neck's 0.35 under hip's 1); on the public examples no hip turn at the idle's period passes every bar, which is why the drafted idle keeps no hip key (issue #502, CH20)",
    );
    const silent = bareLine === null ? [] : clothLines(bareLine, { silent: true });
    const noFloor = bareLine === null ? null : clothLine(bareLine.rows.map((r) => ({ ...r, settles_at: null })), bareLine.fps, bareLine.frames, bareLine.duration);
    const geo = readJsonFile(join(bare.checkOut, 'idle_frames', 'idle', GEOMETRY_FILE));
    const skirtTip = settled[0]?.tip ?? '';
    const zeroFloor = (() => {
      if (geo === null || skirtTip === '') return null;
      const set = readFrameSet(join(bare.checkOut, 'idle_frames', 'idle'));
      const track = readBoneTrack(set, skirtTip);
      const c = clothChains(readJsonFile(join(bare.out, 'rig.json')) ?? {}, withoutPhysics(readJsonFile(join(bare.out, 'rig.json')) ?? {}, readJsonFile(join(bare.out, 'motion.json')) ?? {})?.physics ?? []).find((x) => x.tip === skirtTip);
      return typeof track === 'string' || c === undefined ? null : clothRow(c, track, 0);
    })();
    say(
      'CS04_THE_READING_REMOVED_PRINTS_NOTHING_AND_A_FLOOR_OF_ZERO_NEVER_SETTLES',
      silent.length === 0 &&
        !sees(silent.join('\n'), bareLine) &&
        noFloor !== null &&
        noFloor.status === 'CLEAR' &&
        clothLines(noFloor).every((l) => !l.startsWith('WARN chain ')) &&
        zeroFloor !== null &&
        zeroFloor.settles_at === null &&
        settled[0]?.settles_at !== null,
      `the lines removed: ${silent.length} line(s), CS02's predicate ${sees(silent.join('\n'), bareLine) ? 'STILL SEES IT' : 'refuses it'}; no chain settling: ${noFloor?.status ?? 'none'}; "${skirtTip}" at floor 0: settles_at ${String(zeroFloor?.settles_at)} (at ${CLOTH_SETTLE_FLOOR}: ${String(settled[0]?.settles_at)})`,
      "issue #501 bar 1's mutant: a reading that prints nothing is what a dropped warning looks like, and CS02 must refuse it; and the floor is seen to move something — the same tip that settles under it never settles under 0",
    );
    const bare0 = clothBuild(root, 'nophysics', (cs) => cs.filter((c) => c.type !== 'physics'));
    const noPhysFig = readJsonFile(join(bare0.checkOut, 'check.json'));
    const skipLine = lines(bare0.check?.out ?? '').filter((l) => l.startsWith(`${CLOTH_LINE}:`));
    say(
      'CS05_WITH_NO_PHYSICS_CONSTRAINT_THE_LINE_IS_A_SKIP_NAMING_WHY_AND_CHECK_JSON_HAS_NO_KEY',
      bare0.check !== null &&
        noPhysFig !== null &&
        !(CLOTH_LINE in noPhysFig) &&
        skipLine.length === 1 &&
        skipLine[0] === `${CLOTH_LINE}: SKIP — the rig declares no physics constraint (rig.json's constraints, motion.json's physics), so there is no chain to read` &&
        !lines(bare0.check.out).some((l) => l.startsWith('check: ') && l.includes(CLOTH_LINE)),
      `exit ${bare0.check?.status ?? 'not run'}; check.json ${noPhysFig !== null && CLOTH_LINE in noPhysFig ? 'HAS' : 'has no'} ${CLOTH_LINE}; printed ${JSON.stringify(skipLine)}`,
      'issue #501: a rig with nothing to read is unmeasured, not clear — SKIP by name, never a pass, and the summary does not count it (this copy fails TIP_OVER_ROOT, the skirt left with nothing to move it, which is that bar\'s and not this line\'s)',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #364: the cloth recipe's trees, built and checked with their physics on. CK420 the fixture's build passes
 * every bar check measures (TEXTURE_STRETCH, TIP_OVER_ROOT, CHAIN_LAG, ANIMATIONS_DO_NOT_FOLD, the seam) and rigc's
 * own fold reading WITH the physics reads no fold at 12 fps; CK421 the flutter given the links' response stretches
 * the texture past the bar, which is why the draft gives it none; CK422 a swing whose setup rotation is not
 * subtracted turns every tree off its art at the setup pose, and the seam says so.
 */
function runClothCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('cloth-check');
  try {
    const good = clothBuild(root, 'good');
    const out = good.check?.out ?? good.rig.out;
    const folds = good.check === null ? null : spawnSync(suiteRigc(), ['render', '--candidate', join(good.checkOut, 'build'), '--folds', '--fps', '12', '--max', '360', '--out', join(root, 'folds')], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const foldLine = folds === null ? 'not run' : (`${folds.stdout}${folds.stderr}`.split('\n').find((l) => l.includes('folds.json')) ?? 'no folds line').trim();
    const physics = ((good.config.constraints as ConfigConstraint[]) ?? []).filter((c) => c.type === 'physics').length;
    say(
      'CK420_THE_CLOTH_TREES_BUILD_AND_CHECK_GREEN_AND_FOLD_NOWHERE_WITH_THEIR_PHYSICS_ON',
      good.rig.status === 0 &&
        good.check !== null &&
        good.check.status === 0 &&
        out.includes('check: PASS') &&
        ['TEXTURE_STRETCH', 'TIP_OVER_ROOT', 'CHAIN_LAG', 'ANIMATIONS_DO_NOT_FOLD'].every((b) => barLine(out, b).includes(': PASS')) &&
        folds !== null && folds.status === 0 && foldLine.includes('(0 of 3 mesh(es) fold)'),
      `rig exit ${good.rig.status}, check exit ${good.check?.status ?? 'not run'}; ${['TEXTURE_STRETCH', 'TIP_OVER_ROOT', 'CHAIN_LAG', 'ANIMATIONS_DO_NOT_FOLD'].map((b) => barLine(out, b, 150)).join(' | ')}; rigc render --folds at 12 fps on check's build with its ${physics} physics constraint(s): ${foldLine.replace(/->.*/, '')}`,
      'issue #364: physics must run fold-free. ANIMATIONS_DO_NOT_FOLD leaves physics out (issue #320), so the build with physics is read by rigc directly beside it; TEXTURE_STRETCH and TIP_OVER_ROOT read the idle frames as rendered, physics on',
    );

    // The flutter at mix 0.5, once as drafted (no response) and once given its link's own wind and gravity.
    const mixed = (withResponse: boolean) => (cs: ConfigConstraint[]): ConfigConstraint[] =>
      cs.map((c) => {
        if (!c.name.endsWith('_translate')) return c;
        const rot = cs.find((r) => r.name === `${String(c.bone)}_physics`);
        return { ...c, x: 0.5, y: 0.5, ...(withResponse && rot !== undefined ? { wind: rot.wind, gravity: rot.gravity } : {}) };
      });
    const split = clothBuild(root, 'split', mixed(false));
    const flutter = clothBuild(root, 'flutter', mixed(true));
    const sOut = split.check?.out ?? split.rig.out;
    const fOut = flutter.check?.out ?? flutter.rig.out;
    say(
      'CK421_A_FLUTTER_GIVEN_THE_LINKS_RESPONSE_STRETCHES_THE_TEXTURE_PAST_THE_BAR',
      split.check !== null && barLine(sOut, 'TEXTURE_STRETCH').includes(': PASS') && flutter.rig.status === 0 && flutter.check !== null && barLine(fOut, 'TEXTURE_STRETCH').includes(': FAIL') && fOut.includes('FAIL  CHECK_TEXTURE_STRETCH'),
      `translate mix 0.5 as drafted, no response: ${barLine(sOut, 'TEXTURE_STRETCH', 110)}; the same with each link's wind and gravity on its translate: ${barLine(fOut, 'TEXTURE_STRETCH', 200)}`,
      'the planted negative for the draft\'s split: spine-core scales a translate spring\'s response by the reference scale (100) and a rotation\'s by length/100, so the same response on the translate throws the ends far further than it turns them; the bar has to be seen to catch it',
    );

    const unrested = clothBuild(root, 'unrested', (cs) => cs.map((c) => (c.type === 'transform' ? { ...c, properties: { rotate: { offset: 0, to: { rotate: { scale: 1 } } } } } : c)));
    const uOut = unrested.check?.out ?? unrested.rig.out;
    const seamGood = (good.check?.out ?? '').split('\n').find((l) => l.trim().startsWith('seam:'))?.trim().slice(0, 140) ?? 'no seam line';
    say(
      'CK422_A_SWING_WHOSE_SETUP_ROTATION_IS_NOT_SUBTRACTED_TURNS_THE_TREES_OFF_THEIR_ART_AND_THE_SEAM_SAYS_SO',
      unrested.rig.status === 0 && unrested.check !== null && uOut.includes('FAIL  CHECK_SEAM_WITHIN_BAR') && !(good.check?.out ?? '').includes('CHECK_SEAM_WITHIN_BAR'),
      `the swing transforms with offset 0: ${(uOut.split('\n').find((l) => l.includes('FAIL  CHECK_SEAM_WITHIN_BAR')) ?? 'no seam FAIL').trim().slice(0, 220)}; the drafted -90: ${seamGood}`,
      'the transform adds the swing\'s local rotation, which at rest is its own direction (-90 under an unturned hip); unsubtracted, each first link turns by it times its scale before any physics, and the setup render leaves the art',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #411: BREATH_VISIBLE reads the breath alone. CK500 the instrument by hand; CK501 which idle tracks are the
 * breath; CK502 the robe-chained dress, which the whole idle passes, is refused for its breath, naming both figures;
 * CK503 the declared dress is refused for its breath, not its skirt; CK504 an idle with no breath track fails by
 * name and renders nothing.
 */
function runBreathAloneCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // CK500 — three pixels, two frames, every value by hand. Pixel 0: the breath adds 10 over motion of 10 the other
  // tracks make (with 10 -> 30, without 10 -> 20): |20 - 10| = 10. Pixel 1: the breath holds a constant 40 from frame 0
  // on (with 50 -> 50, without 10 -> 10): 0. Pixel 2: motion that is not the breath's (10 -> 40 in both): 0, where the
  // whole idle's heat reads 30.
  const ras = (vals: number[]): Raster => {
    const r = newRaster(vals.length, 1);
    vals.forEach((v, i) => r.data.set([v, v, v, 255], i * 4));
    return r;
  };
  const withB = [ras([10, 50, 10]), ras([30, 50, 40])];
  const withoutB = [ras([10, 10, 10]), ras([20, 10, 40])];
  const alone = [...breathHeat(withB, withoutB)];
  const whole = [...heatField(withB)];
  const none = [...breathHeat(withB, withB)];
  const vp = { x: 0, y: 0, width: 3, height: 1, scale: 1, pixelWidth: 3, pixelHeight: 1 };
  const set = (frames: Raster[], v: typeof vp = vp): FrameSet => ({ dir: 'x', animation: 'idle', fps: 12, sampled: frames.length, written: frames.length, stride: 1, duration: 1, background: [0, 0, 0, 0], viewport: v, frames: frames.map((image, index) => ({ name: `f${index}.png`, index, image })) });
  const pairOf = (a: FrameSet, b: FrameSet): BreathPair => ({ with: a, without: b, tracks: ['chest_ctl translatey'] });
  const sameGrid = breathPairProblem(pairOf(set(withB), set(withoutB)));
  const offGrid = breathPairProblem(pairOf(set(withB), set(withoutB, { ...vp, scale: 2 })));
  const shortSet = breathPairProblem(pairOf(set(withB), set(withoutB.slice(0, 1))));
  say(
    'CK500_THE_BREATH_IS_READ_AS_THE_CHANGE_WITH_IT_LESS_THE_CHANGE_WITHOUT_IT_ON_ONE_GRID',
    JSON.stringify(alone) === '[10,0,0]' && JSON.stringify(whole) === '[20,0,30]' && JSON.stringify(none) === '[0,0,0]' && sameGrid === null && offGrid !== null && offGrid.code === 'CHECK_BREATH_VISIBLE' && offGrid.detail.includes('one grid') && shortSet !== null && shortSet.detail.startsWith('are 2 frame(s)'),
    `breath alone [${alone.join(', ')}], the whole idle [${whole.join(', ')}], the same idle twice [${none.join(', ')}]; one grid: ${sameGrid === null ? 'compared' : 'REFUSED'}; another scale: ${offGrid?.code ?? 'NOT refused'}; one frame against two: ${shortSet === null ? 'NOT refused' : shortSet.detail.slice(0, 40)}`,
    'issue #411: the breath\'s change is what the idle changes with its breath tracks less what it changes without them, frame by frame from each one\'s frame 0 — so motion in both cancels, a constant offset cancels, and two renders off one grid are refused rather than subtracted',
  );

  // CK501 — the breath bones are every bone an idle track translates; the breath tracks those bones' translate and
  // scale tracks, in the idle's order. A turn of a breath bone, a group's track and a turn elsewhere are not.
  const motionOf = (tracks: Array<Record<string, unknown>>): Record<string, unknown> => ({ animations: { idle: { tracks }, wave: { tracks: [{ bone: 'arm', property: 'translatex' }] } } });
  const drafted = breathTracks(motionOf([
    { bone: 'chest_ctl', property: 'translatey' },
    { bone: 'chest_ctl', property: 'scalex' },
    { bone: 'chest_ctl', property: 'rotate' },
    { bone: 'head_ctl', property: 'rotate' },
    { group: 'brows', property: 'translatey' },
    { bone: 'hem_ctl', property: 'translatex' },
    { bone: 'head_ctl', property: 'scaley' },
  ])).map((t) => `${t.bone} ${t.property}`);
  const turnsOnly = breathTracks(motionOf([{ bone: 'robe0_ctl', property: 'rotate' }, { bone: 'chest_ctl', property: 'scalex' }]));
  say(
    'CK501_THE_BREATH_TRACKS_ARE_THE_TRANSLATE_AND_SCALE_TRACKS_OF_EVERY_BONE_AN_IDLE_TRACK_TRANSLATES',
    JSON.stringify(drafted) === JSON.stringify(['chest_ctl translatey', 'chest_ctl scalex', 'hem_ctl translatex']) && turnsOnly.length === 0,
    `drafted idle: [${drafted.join(', ')}]; an idle that turns a chain and scales the chest but translates nothing: ${turnsOnly.length} track(s)`,
    "issue #262's breath bone (every bone an idle track translates) with the drafted breath's two tracks (translatey and scalex on chest); another animation's tracks are not the idle's, and a scale with no translate beside it on its bone is no breath bone",
  );

  // CK502, CK503 — the dress fixture (fixtures/cloth.ts) proposed without the field (robe chains, keyed rotate swing)
  // and with cloth.bottomwear.part: "dress" (the skirt's trees), each built by rig and read by check.
  const root = temp('breath-alone');
  try {
    const parts = join(root, 'parts');
    const fixture = dressParts(DRESS);
    writeProposeFixture(parts, fixture, DRESS_RIG);
    const P = readPartSet(parts);
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const checked = (label: string, cloth: ClothRecipes): { rig: number; status: number; out: string; fig: Record<string, unknown> | null } => {
      const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, cloth, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const cfg = join(root, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] }));
      const dir = join(root, `rig-${label}`);
      const r = runCli(['rig', '--config', cfg, '--parts', parts, '--out', dir]);
      if (r.status !== 0) return { rig: r.status, status: -1, out: r.out, fig: null };
      const c = runCli(['check', '--rig', dir, '--parts', parts, '--out', join(root, `check-${label}`)]);
      return { rig: 0, ...c, fig: readJsonFile(join(root, `check-${label}`, 'check.json')) };
    };
    const figures = (out: string): { breath: number; whole: number; tracks: string } | null => {
      const m = /breath heat mean ([0-9.]+)\/255 over the idle — the idle with and without its breath tracks \(([^)]*)\), on one grid; the whole idle reads ([0-9.]+) over the box/.exec(failLine(out, 'CHECK_BREATH_VISIBLE') ?? '');
      return m === null ? null : { breath: Number(m[1]), whole: Number(m[3]), tracks: m[2] };
    };
    const breathOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
    const robe = checked('robe', hair);
    const rf = figures(robe.out);
    const rb = breathOf(robe.fig);
    say(
      'CK502_A_TORSO_THE_WHOLE_IDLE_PASSES_ON_ITS_KEYED_ROBE_SWING_IS_REFUSED_FOR_ITS_BREATH_NAMING_BOTH_FIGURES',
      robe.rig === 0 && robe.status === 1 && rf !== null && rf.whole >= BREATH_TORSO_MEAN_FLOOR && rf.breath < BREATH_TORSO_MEAN_FLOOR && rf.tracks === 'chest_ctl translatey, chest_ctl scalex' && rb.torso_status === 'FAIL' && rb.torso_heat_mean === rf.breath,
      `rig exit ${robe.rig}, check exit ${robe.status}; ${rf === null ? `no breath figures in "${(failLine(robe.out, 'CHECK_BREATH_VISIBLE') ?? 'no CHECK_BREATH_VISIBLE line').trim().slice(0, 160)}"` : `the breath alone ${rf.breath}, the whole idle ${rf.whole}, against the floor ${BREATH_TORSO_MEAN_FLOOR}; tracks ${rf.tracks}`}; check.json torso_heat_mean ${String(rb.torso_heat_mean)}, torso_status ${String(rb.torso_status)}`,
      "issue #411: the robe's chains are keyed rotate tracks, the swing below the hip; the whole idle's heat over the box cleared the floor on them while the bodice above the hip barely moved, so the bar counted keyed cloth motion as breath. Read alone, the breath is under the floor and the refusal says what the whole idle read, so the author sees why it changed",
    );
    const named = checked('dress', { ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], part: 'dress' } });
    const nf = figures(named.out);
    const nb = breathOf(named.fig);
    say(
      'CK503_THE_DECLARED_DRESS_IS_REFUSED_FOR_ITS_BREATH_NOT_FOR_ITS_SKIRT',
      named.rig === 0 && named.status === 1 && nf !== null && rf !== null && nf.breath < BREATH_TORSO_MEAN_FLOOR && nf.breath < nf.whole && nb.torso_heat_mean === nf.breath && nb.torso_status === 'FAIL' && nf.breath < rf.breath,
      `rig exit ${named.rig}, check exit ${named.status}; ${nf === null ? `no breath figures in "${(failLine(named.out, 'CHECK_BREATH_VISIBLE') ?? 'no CHECK_BREATH_VISIBLE line').trim().slice(0, 160)}"` : `the breath alone ${nf.breath}, the whole idle ${nf.whole} (the skirt's trees answering the world, in both renders); the robe-chained dress's breath ${rf?.breath ?? 'not read'}`}; check.json torso_heat_mean ${String(nb.torso_heat_mean)}`,
      "issue #411: the declared dress's whole-idle figure was mostly its skirt's physics, which moves with the breath and without it alike; the figure that fails it is the breath's own, under the robe dress's, because its bodice hangs part of its weight on the trees and the hip",
    );

    // CK504 — the check fixture's idle with its one translate track (root translatex) turned into a rotate: no breath
    // track. The bar fails naming why with figure 0, nothing is rendered for it; the untouched fixture reads its slide.
    const bare = join(root, 'no-breath');
    writeCheckRig(bare, { from: ['full:topwear', 'full:topwear'] });
    const m = JSON.parse(readFileSync(join(bare, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
    m.animations.idle.tracks = m.animations.idle.tracks.map((t) => (t.property === 'translatex' ? { ...t, property: 'rotate' } : t));
    writeFileSync(join(bare, 'motion.json'), JSON.stringify(m));
    const nb2 = runCli(['check', '--rig', bare, '--out', join(root, 'no-breath-out')]);
    const nfig = breathOf(readJsonFile(join(root, 'no-breath-out', 'check.json')));
    const nline = failLine(nb2.out, 'CHECK_BREATH_VISIBLE') ?? '';
    const slid = join(root, 'slide');
    writeCheckRig(slid, { from: ['full:topwear', 'full:topwear'] });
    const sl = runCli(['check', '--rig', slid, '--out', join(root, 'slide-out')]);
    const sfig = breathOf(readJsonFile(join(root, 'slide-out', 'check.json')));
    say(
      'CK504_AN_IDLE_WITH_NO_BREATH_TRACK_FAILS_BREATH_VISIBLE_BY_NAME_AND_RENDERS_NOTHING_FOR_IT',
      nb2.status === 1 && nfig.torso_status === 'FAIL' && nfig.torso_heat_mean === 0 && nline.includes('no idle track translates a bone') && !existsSync(join(root, 'no-breath-out', '_isolated')) && sl.status === 0 && sfig.torso_status === 'PASS' && typeof sfig.torso_heat_mean === 'number' && sfig.torso_heat_mean >= BREATH_TORSO_MEAN_FLOOR && !existsSync(join(root, 'slide-out', '_isolated')),
      `no breath track: exit ${nb2.status}, torso ${String(nfig.torso_status)} ${String(nfig.torso_heat_mean)}; "${nline.trim().slice(0, 150)}"; the fixture as written (root translatex, the breath bone): exit ${sl.status}, torso ${String(sfig.torso_status)} ${String(sfig.torso_heat_mean)}; scratch left: ${existsSync(join(root, 'no-breath-out', '_isolated')) || existsSync(join(root, 'slide-out', '_isolated'))}`,
      `issue #411: with no idle track that translates a bone there is no breath, and a torso that does not breathe is what the bar finds — a FAIL naming why, at 0 by the definition (the idle with and without its breath is one idle), never a SKIP that would let it through; the throwaway animation (${BREATH_ANIMATION}) and its build are made only when there is a breath, and removed with the stage's scratch`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export { runBreathAloneCases, runClothCheckCases, runClothSettlesCases, runEnvironmentCheckCases };
