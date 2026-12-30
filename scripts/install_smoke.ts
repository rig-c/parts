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
 * fixture generator in `install_smoke_fixtures.ts` is authored as text into the install directory and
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
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CaseSpec, runCase } from './install_smoke_case.ts';
import { checkSmokeWithoutBun } from './check_smoke_without_bun.ts';
import { checkSmokeProcess } from './check_smoke_process.ts';
import { AliasTarballError, compareTarballs } from './alias_tarball.ts';
import { PACKAGE, ROOT, type Ran, onPath, run } from './install_smoke_runtime.ts';
import { PLANTED } from './install_smoke_tarball.ts';
import { checkCoreInstall, checkInstalledSectionsTypecheck, coreInstallFault } from './install_smoke_checks.ts';

export { checkInstalledSectionsTypecheck, coreInstallFault, checkCoreInstall };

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
  // Only an omitted option may select a default. A typo here can test a
  // different artifact or installer and still report a green smoke.
  const values = new Map<string, string>();
  for (const name of ['case', 'installer', 'source', 'version', 'wait']) {
    const option = `--${name}`;
    const at = argv.indexOf(option);
    if (at === -1) continue;
    const value = argv[at + 1];
    const choices = name === 'installer' ? ['npm', 'bun'] : name === 'source' ? ['tree', 'registry'] : null;
    if (argv.lastIndexOf(option) !== at) {
      console.log(`  FAIL  SMOKE_OPTION_VALUE: ${option} is given twice; supply it once`);
      return EXIT_RED;
    }
    if (value === undefined || value.trim() === '' || value.startsWith('--') || (choices && !choices.includes(value))) {
      const found = value === undefined ? 'no value' : JSON.stringify(value);
      console.log(`  FAIL  SMOKE_OPTION_VALUE: ${option} got ${found}; expected ${choices?.join(' or ') ?? 'a non-empty value'}`);
      return EXIT_RED;
    }
    values.set(name, value);
  }
  const flag = (name: string): string | null => values.get(name) ?? null;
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
