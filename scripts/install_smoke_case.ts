import { compareSceneBytes } from './scene_parity.ts';
import { COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun } from '../src/runstamp.ts';
import { createHash } from 'node:crypto';
import { runWithoutBun } from './smoke_without_bun.ts';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSmokePathInside } from './smoke_process.ts';
import { PACKAGE, REMESH_API_IMPORT, onPath, run, smokePackages } from './install_smoke_runtime.ts';
import { PLANTED, SPINE_CORE, type Plant, tarballFor } from './install_smoke_tarball.ts';
import { SECTIONS_PROBE, checkInstalledSectionsTypecheck, coreInstallFault, declaredSections } from './install_smoke_checks.ts';
import {
  CHECK_RIG_GENERATOR, EXPECT_OPAQUE, EXPECT_ORDER, EXPECT_SCENE_SLOTS, GENERATOR,
  RENDER_READ_PROBE, SCENE_GENERATOR, SEAM_SCOPE_GENERATOR, tableRows,
} from './install_smoke_fixtures.ts';
import {
  ASSEMBLY_READING_PATH, ASSEMBLY_READING_PROBE, ASSEMBLY_READING_SUBPATH,
  AUTO_GENERATOR, CLOTH_TARGETS_PATH, CLOTH_TARGETS_PROBE, CLOTH_TARGETS_SUBPATH,
  CONTOUR_PROBE, EXPECT_CONTOUR, PHYSICS_CLIPS_PATH, PHYSICS_CLIPS_PROBE, PHYSICS_CLIPS_SUBPATH,
  REMESH_API_PROBE, REPLACEMENT_PATH, REPLACEMENT_PROBE, REPLACEMENT_SUBPATH,
} from './install_smoke_probes.ts';
import { PLAY_GENERATOR, PLAY_PROBE } from './install_smoke_play.ts';

/**
 * The command the install puts on PATH. A scoped package's name is not a command, so the tool's command is its own
 * `bin` entry; every other command the installed package.json declares is run beside it (SMOKE_EVERY_BIN_RUNS_FROM_THE_INSTALL).
 */
const COMMAND = 'rig-parts';

// ---------------------------------------------------------------------------
// one case
// ---------------------------------------------------------------------------

export interface CaseSpec {
  name: string;
  source: { kind: 'tree' } | { kind: 'registry'; spec: string };
  installer: 'npm' | 'bun';
  plant: Plant;
  dirName: string;
  playVersion: string;
}

interface CaseResult {
  faults: string[];
  steps: string[];
  notes: string[];
  output: string;
}

export function runCase(spec: CaseSpec, work: string, keep: boolean, fetchedTgz?: string): CaseResult {
  const faults: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  let output = '';
  const fault = (step: string, message: string): void => {
    faults.push(message);
    steps.push(step);
  };

  const built = tarballFor(work, spec.source, spec.plant, fetchedTgz);
  for (const f of built.faults) fault('pack', f);
  if (built.tgz === '') return { faults, steps, notes, output };
  notes.push(`the tarball carries ${built.packedPaths} path(s)`);
  if (built.evidence !== '') notes.push(built.evidence);

  // An EMPTY directory with a package.json of its own, so npm resolves here and
  // does not walk up. `realpathSync` because a module specifier resolves
  // through the real path (macOS reaches its temp dir as /var and reports /private/var).
  mkdirSync(join(work, spec.dirName), { recursive: true });
  const home = realpathSync(join(work, spec.dirName));
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'rig-parts-install-smoke', private: true, version: '0.0.0', type: 'module' }, null, 2)}\n`);
  const install = spec.installer === 'npm' ? run('npm', ['install', built.tgz, '--no-audit', '--no-fund'], home) : run('bun', ['add', built.tgz, '--backend=copyfile'], home);
  output += install.out;
  const pkgRoot = join(home, 'node_modules', PACKAGE);
  const bin = join(home, 'node_modules', '.bin', COMMAND);
  if (!existsSync(join(pkgRoot, 'package.json')) || onPath(bin) === null) {
    fault('install', `SMOKE_INSTALL_EMPTY_DIR: ${spec.installer} install of ${built.tgz} exited ${install.status} and left ${existsSync(pkgRoot) ? `no .bin/${COMMAND}` : `no node_modules/${PACKAGE}`} under ${home}. ${install.out.trim().slice(0, 3000)}`);
    if (!keep) rmSync(home, { recursive: true, force: true });
    return { faults, steps, notes, output };
  }
  const installedPkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
    version?: string; bin?: Record<string, string>; dependencies?: Record<string, string>; exports?: Record<string, unknown>;
  };
  for (const name of Object.keys(installedPkg.bin ?? {})) smokePackages[name] = PACKAGE;
  const runRemeshApi = (args: string[]): void => {
    const probeFile = join(home, 'remesh_api_probe.ts');
    writeFileSync(probeFile, REMESH_API_PROBE);
    const probe = run('bun', [probeFile, ...args], home);
    output += probe.out;
    const evidence = probe.out.split('\n').find(line => line.startsWith('REMESH_API '));
    if (probe.status !== 0 || evidence === undefined) {
      fault('remesh-api', `SMOKE_REMESH_API_FROM_THE_INSTALL: \`${REMESH_API_IMPORT}\` probe exited ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(evidence);
    }
  };
  if (spec.plant !== 'none' && PLANTED[spec.plant].missingImport !== undefined) {
    runRemeshApi([]);
    return { faults, steps, notes, output };
  }

  const installedVersion = installedPkg.version ?? '';
  const coreFault = coreInstallFault(home);
  if (coreFault !== null) fault('core-identity', coreFault);
  else notes.push('exactly one @rig-c/core owns rigc in the fresh install');
  if (spec.plant === 'none' && coreFault === null) {
    const range = installedPkg.dependencies?.['@rig-c/core'];
    const coreSpec = '@rig-c/core@' + range;
    const beside = typeof range !== 'string' ? null : spec.installer === 'npm'
      ? run('npm', ['install', coreSpec, '--no-audit', '--no-fund'], home)
      : run('bun', ['add', coreSpec, '--backend=copyfile'], home);
    if (beside !== null) output += beside.out;
    const after = coreInstallFault(home);
    if (beside === null || beside.status !== 0 || after !== null)
      fault('core-identity', after ?? 'SMOKE_ONE_CORE: installing the declared canonical core beside parts failed');
    else notes.push('a direct @rig-c/core dependency beside parts still has one core and one rigc owner');
  }


  // Older registry artifacts predate the named export. The tree must always carry it.
  const assemblyReadingPath = join(pkgRoot, ASSEMBLY_READING_PATH);
  const assemblyReadingTarget = installedPkg.exports?.[ASSEMBLY_READING_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || assemblyReadingTarget !== undefined || existsSync(assemblyReadingPath))) {
    const probeFile = join(home, 'assembly_reading_probe.ts');
    writeFileSync(probeFile, ASSEMBLY_READING_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(assemblyReadingPath) && relative(realpathSync.native(assemblyReadingPath), realpathSync.native(resolvedPath)) === '';
    if (assemblyReadingTarget !== `./${ASSEMBLY_READING_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('assembly-reading', `SMOKE_ASSEMBLY_READING_FROM_THE_INSTALL: ${PACKAGE}/assembly-reading must resolve to ${assemblyReadingPath} and pass the digest probe; export ${JSON.stringify(assemblyReadingTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/assembly-reading matched its recorded digest, named the changed assemble.rig_scale field, and accepted a legacy manifest`);
    }
  }

  const physicsClipsPath = join(pkgRoot, PHYSICS_CLIPS_PATH);
  const physicsClipsTarget = installedPkg.exports?.[PHYSICS_CLIPS_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || physicsClipsTarget !== undefined || existsSync(physicsClipsPath))) {
    const probeFile = join(home, 'physics_clips_probe.ts');
    writeFileSync(probeFile, PHYSICS_CLIPS_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(physicsClipsPath) && relative(realpathSync.native(physicsClipsPath), realpathSync.native(resolvedPath)) === '';
    if (physicsClipsTarget !== `./${PHYSICS_CLIPS_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('physics-clips', `SMOKE_PHYSICS_CLIPS_FROM_THE_INSTALL: ${PACKAGE}/physics-clips must resolve to ${physicsClipsPath} and pass the clip probe; export ${JSON.stringify(physicsClipsTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/physics-clips listed the physics-only side clip with distinct constraints in first-keyed order`);
    }
  }

  const replacementPath = join(pkgRoot, REPLACEMENT_PATH);
  const replacementTarget = installedPkg.exports?.[REPLACEMENT_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || replacementTarget !== undefined || existsSync(replacementPath))) {
    const probeFile = join(home, 'replacement_probe.ts');
    writeFileSync(probeFile, REPLACEMENT_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(replacementPath) && relative(realpathSync.native(replacementPath), realpathSync.native(resolvedPath)) === '';
    if (replacementTarget !== `./${REPLACEMENT_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('replace-parts', `SMOKE_REPLACEMENT_FROM_THE_INSTALL: ${PACKAGE}/replace-parts must resolve to ${replacementPath} and pass the digest probe; export ${JSON.stringify(replacementTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/replace-parts imported in Bun and matched the independently computed empty inventory digest`);
    }
  }

  const clothTargetsPath = join(pkgRoot, CLOTH_TARGETS_PATH);
  const clothTargetsTarget = installedPkg.exports?.[CLOTH_TARGETS_SUBPATH];
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || clothTargetsTarget !== undefined || existsSync(clothTargetsPath))) {
    const probeFile = join(home, 'cloth_targets_probe.ts');
    writeFileSync(probeFile, CLOTH_TARGETS_PROBE);
    const probe = run('bun', [probeFile], home);
    output += probe.out;
    const resolved = probe.out.split(/\r?\n/).find(line => line.startsWith('RESOLVED '))?.slice('RESOLVED '.length);
    const resolvedPath = resolved?.startsWith('file://') ? fileURLToPath(resolved) : resolved;
    const matchesInstalledEntry = resolvedPath !== undefined && isSmokePathInside(pkgRoot, resolvedPath) &&
      existsSync(clothTargetsPath) && relative(realpathSync.native(clothTargetsPath), realpathSync.native(resolvedPath)) === '';
    if (clothTargetsTarget !== `./${CLOTH_TARGETS_PATH}` || probe.status !== 0 || !matchesInstalledEntry) {
      fault('cloth-targets', `SMOKE_CLOTH_TARGETS_FROM_THE_INSTALL: ${PACKAGE}/cloth-targets.json must resolve to ${clothTargetsPath} and carry schema "rig-parts/cloth-targets@1" with a non-empty string targets list; export ${JSON.stringify(clothTargetsTarget)}, exit ${probe.status}. ${probe.out.trim().slice(0, 1500)}`);
    } else {
      notes.push(`${PACKAGE}/cloth-targets.json resolved to ${CLOTH_TARGETS_PATH} with schema rig-parts/cloth-targets@1`);
    }
  }

  // --version, from the install, against the installed package.json.
  const version = run(bin, ['--version'], home);
  output += version.out;
  if (version.status !== 0 || version.out.trim() !== installedVersion) {
    fault('version', `SMOKE_VERSION_FROM_THE_INSTALL: \`${COMMAND} --version\` exited ${version.status} saying ${JSON.stringify(version.out.trim().slice(0, 400))}; the installed package.json says ${installedVersion}`);
  }

  // Every other command the installed package.json's \`bin\` declares — the former
  // name kept for the transition (README, Requirements) — runs too, once, and
  // says the same version. Read off the install, so what is proved is what an
  // upgrade from the former name runs, not what the tree meant to ship.
  const others = Object.keys(installedPkg.bin ?? {}).filter((name) => name !== COMMAND).sort();
  for (const name of others) {
    const other = join(home, 'node_modules', '.bin', name);
    const said = onPath(other) !== null ? run(other, ['--version'], home) : null;
    if (said !== null) output += said.out;
    if (said === null || said.status !== 0 || said.out.trim() !== installedVersion) {
      fault('bin', `SMOKE_EVERY_BIN_RUNS_FROM_THE_INSTALL: the installed package.json declares the command \`${name}\`; ${said === null ? `${spec.installer} left no .bin/${name}` : `\`${name} --version\` exited ${said.status} saying ${JSON.stringify(said.out.trim().slice(0, 400))}`}; exit 0 and ${installedVersion} were required`);
    }
  }
  if (others.length > 0 && !steps.includes('bin')) notes.push(`the command(s) ${others.join(', ')} beside ${COMMAND} ran from the install and said ${installedVersion}`);

  // The installed rigc's entry: neither rig-parts nor rig-c 2.x installs spine-core, so rigc's launcher
  // must find no runtime from its own package root and run cli_core.ts, rigc's own validator.
  const rigcBin = join(home, 'node_modules', '.bin', 'rigc');
  const rigcVersion = onPath(rigcBin) !== null ? run(rigcBin, ['--version'], home) : null;
  if (rigcVersion !== null) output += rigcVersion.out;
  const entryLine = rigcVersion?.out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('entry:')) ?? null;
  if (rigcVersion === null || rigcVersion.status !== 0 || entryLine === null || !/^entry: cli_core\.ts — @esotericsoftware\/spine-core absent — /.test(entryLine)) {
    fault(
      'rigc-entry',
      `SMOKE_RIGC_RUNS_THE_CORE_ENTRY: ${rigcVersion === null ? `no rigc at ${rigcBin}` : `\`rigc --version\` exited ${rigcVersion.status}, entry line ${JSON.stringify(entryLine)}`}; "entry: cli_core.ts — ${SPINE_CORE} absent — …" was required — an install of rig-parts carries no Spine runtime, so its build is gated by rigc's own validator`,
    );
  } else notes.push(`the installed rigc says ${entryLine}`);

  const runAutoAndRemesh = (): void => {
    // The automatic mesh mode, from the install, through the installed rig command and rigc's gate.
    writeFileSync(join(home, 'make_auto.ts'), AUTO_GENERATOR);
    const autoGen = run('bun', [join(home, 'make_auto.ts')], home);
    output += autoGen.out;
    const autoDir = join(home, 'auto-character');
    const autoRig = autoGen.status === 0 ? run(bin, ['rig', '--config', join(autoDir, 'config.json'), '--parts', autoDir, '--out', join(autoDir, 'rig')], home) : null;
    if (autoRig !== null) output += autoRig.out;
    const autoReport = existsSync(join(autoDir, 'rig', 'mesh_report.json')) ? (JSON.parse(readFileSync(join(autoDir, 'rig', 'mesh_report.json'), 'utf8')) as Array<{ mode?: unknown; vertices?: unknown; deformation?: { verdict?: unknown } }>) : null;
    const autoLine = autoRig?.out.split('\n').find((l) => l.includes('mesh cloth')) ?? '';
    // Issue #126 item 3: the motion gate ran from the install too — rig-c/meshcompare with no Spine runtime — and passed.
    if (autoRig === null || autoRig.status !== 0 || autoReport?.[0]?.mode !== 'auto' || autoReport[0].deformation?.verdict !== 'pass' || !/; motion \S+ <= 1 at idle@/.test(autoLine)) {
      fault(
        'auto',
        `SMOKE_AUTO_MESH_FROM_THE_INSTALL: ${
          autoRig === null
            ? `\`bun make_auto.ts\` exited ${autoGen.status}. ${autoGen.out.trim().slice(0, 1500)}`
            : `\`rig-parts rig\` exited ${autoRig.status}; mesh_report.json ${autoReport === null ? 'not written' : `mode ${JSON.stringify(autoReport[0]?.mode)}`}; exit 0, mode "auto", a motion verdict "pass" and a mesh line reading "motion <value> <= 1 at idle@…" were required. ${autoRig.out.trim().split('\n').filter((l) => /FAIL|rror|rigc/.test(l)).slice(0, 4).join(' | ').slice(0, 1500)}`
        }`,
      );
      return;
    }
    notes.push(`an auto mesh built from the install, passed the installed rigc's gate and its motion gate: ${autoLine.trim()}`);

    if (spec.plant === 'none') {
      const rig = join(autoDir, 'rig');
      const sourceBuild = join(autoDir, 'source-build');
      const model = join(sourceBuild, 'skeleton.model.json');
      const source = run(rigcBin, [
        'build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'),
        '--out', sourceBuild, '--profile', 'rig-play', '--pack', '--page-edges', 'free', '--pack-shape', 'polygon',
      ], home);
      output += source.out;
      if (source.status !== 0 || !existsSync(model)) {
        fault('remesh-api-source', `SMOKE_REMESH_API_SOURCE_MODEL: installed rigc build exited ${source.status} and must write skeleton.model.json. ${source.out.trim().slice(0, 1500)}`);
        return;
      }
      runRemeshApi([autoDir, model]);
    }
  };
  if (spec.name === 'remesh-api') {
    runAutoAndRemesh();
    return { faults, steps, notes, output };
  }

  // The fixture: written here, generated by the package's own modules.
  writeFileSync(join(home, 'make_fixture.ts'), GENERATOR);
  const gen = run('bun', [join(home, 'make_fixture.ts')], home);
  output += gen.out;
  if (gen.status !== 0) {
    fault('fixture', `SMOKE_FIXTURE_FROM_THE_PACKAGE: \`bun make_fixture.ts\` exited ${gen.status}. ${gen.out.trim().slice(0, 3000)}`);
  } else {
    const resolved = [...gen.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
    const outsideInstall = resolved.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
    if (resolved.length !== 2 || outsideInstall.length > 0) {
      fault('fixture', `SMOKE_FIXTURE_FROM_THE_PACKAGE: the generator's imports resolved to ${resolved.join(', ') || '(nothing)'}; both were required under ${join(home, 'node_modules')}`);
    } else notes.push(`the fixture's codec and PSD writer resolved inside the install`);
  }

  // `layers`, twice: the wrapper form and the PSD form must read back the same
  // draw order and the same opaque counts.
  for (const [label, input] of [
    ['wrapper', join(home, 'wrapper')],
    ['psd', join(home, 'fixture.psd')],
  ] as const) {
    const table = run(bin, ['layers', input], home);
    output += table.out;
    const rows = tableRows(table.out);
    const order = rows.map((r) => r.name).join(' < ');
    const counts = rows.every((r) => EXPECT_OPAQUE[r.name] === r.opaque);
    if (table.status !== 0 || order !== EXPECT_ORDER.join(' < ') || !counts) {
      fault(
        'layers',
        `SMOKE_LAYERS_READS_THE_FIXTURE: \`rig-parts layers\` on the ${label} input exited ${table.status} with order "${order}"${counts ? '' : ` and counts ${rows.map((r) => `${r.name}=${r.opaque}`).join(', ')}`}; "${EXPECT_ORDER.join(' < ')}" with ${Object.entries(EXPECT_OPAQUE).map(([n, c]) => `${n}=${c}`).join(', ')} was required. ${table.out.trim().slice(0, 2000)}`,
      );
    } else notes.push(`layers read the ${label} input: ${order}`);
  }

  // `sheet`, which exercises the resampler, the compositor, rigc's font and the encoder.
  const sheetOut = join(home, 'sheet.png');
  const sheet = run(bin, ['sheet', '--source', join(home, 'painting.png'), '--layers', join(home, 'wrapper'), '--out', sheetOut, '--cell', '60', '--cols', '2'], home);
  output += sheet.out;
  const header = existsSync(sheetOut) ? readFileSync(sheetOut) : null;
  const w = header !== null && header.length >= 24 ? header.readUInt32BE(16) : 0;
  const h = header !== null && header.length >= 24 ? header.readUInt32BE(20) : 0;
  if (sheet.status !== 0 || w !== 120 || h !== 120) {
    fault('sheet', `SMOKE_SHEET_WRITES_ITS_PNG: \`rig-parts sheet\` exited ${sheet.status} and wrote ${header === null ? 'nothing' : `a ${w}x${h} file`}; 120x120 (4 tiles, 2 columns of 60) was required. ${sheet.out.trim().slice(0, 2000)}`);
  } else notes.push('sheet wrote a 120x120 PNG');

  // `check` on a generated two-part rig: every rigc command a build runs, through the entry above.
  writeFileSync(join(home, 'make_checkrig.ts'), CHECK_RIG_GENERATOR);
  const rigGen = run('bun', [join(home, 'make_checkrig.ts')], home);
  output += rigGen.out;
  const checkOut = join(home, 'check-out');
  const check = rigGen.status === 0 ? run(bin, ['check', '--rig', join(home, 'checkrig'), '--out', checkOut, '--keep-stills'], home) : null;
  if (check !== null) output += check.out;
  const checkJson = existsSync(join(checkOut, 'check.json')) ? (JSON.parse(readFileSync(join(checkOut, 'check.json'), 'utf8')) as { PASS?: unknown; rigc_entry?: { entry?: unknown } }) : null;
  if (check === null || check.status !== 0 || !check.out.includes('check: PASS') || checkJson?.PASS !== true || checkJson.rigc_entry?.entry !== 'cli_core.ts') {
    fault(
      'check',
      `SMOKE_CHECK_FROM_THE_INSTALL: ${check === null ? `\`bun make_checkrig.ts\` exited ${rigGen.status}. ${rigGen.out.trim().slice(0, 2000)}` : `\`rig-parts check\` exited ${check.status}; check.json ${checkJson === null ? 'not written' : `PASS ${String(checkJson.PASS)}, rigc_entry ${JSON.stringify(checkJson.rigc_entry)}`}; exit 0, "check: PASS" and rigc_entry cli_core.ts were required. ${check.out.trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`}`,
    );
  } else notes.push(`check passed on the generated rig, gated by ${checkJson.rigc_entry?.entry as string}`);

  // Registry cuts without the current owner reader cannot run these probes.
  // Every tree run executes them: a missing helper there is a package defect.
  const installedCheckSource = existsSync(join(pkgRoot, 'src', 'check.ts')) ? readFileSync(join(pkgRoot, 'src', 'check.ts'), 'utf8') : '';
  if (spec.source.kind === 'tree' || installedCheckSource.includes('motionRootDrawOrderReader')) {
    writeFileSync(join(home, 'render_read_probe.ts'), RENDER_READ_PROBE);
    const rootOrder = check?.status === 0 ? run('bun', [join(home, 'render_read_probe.ts'), checkOut], home) : null;
    if (rootOrder !== null) output += rootOrder.out;
    if (rootOrder === null || rootOrder.status !== 0 || !rootOrder.out.includes('ROOT_DRAW_ORDER_RESOLVED a/b; wrong-time and missing-slot FRAMES_SIDECAR')) {
      fault('render-read', `SMOKE_RUNTIME_FREE_ROOT_DRAW_ORDER: ${rootOrder === null ? 'the installed check did not pass' : `exit ${rootOrder.status}: ${JSON.stringify(rootOrder.out.slice(0, 3000))}`}`);
    } else notes.push('runtime-free root order resolved actual geometry a/b; wrong-time and missing-slot refused FRAMES_SIDECAR');

    writeFileSync(join(home, 'make_seam_scope.ts'), SEAM_SCOPE_GENERATOR);
    const scopeGen = run('bun', [join(home, 'make_seam_scope.ts')], home);
    output += scopeGen.out;
    const scopeOut = join(home, 'seam-scope-out');
    const scopeCheck = scopeGen.status === 0 ? run(bin, ['check', '--rig', join(home, 'seam-scope'), '--out', scopeOut, '--all-sets', '--seam-pairs'], home) : null;
    if (scopeCheck !== null) output += scopeCheck.out;
    type Scope = { unavailable?: unknown; pairs?: Array<{ parts: string[]; whole_px_over_40: number; affected_px_over_40: number; inherited_px_over_40: number; reasons: Record<string, number> }> };
    type State = { PASS?: boolean; seam_scope?: Scope };
    const scopeJson = existsSync(join(scopeOut, 'check.json')) ? JSON.parse(readFileSync(join(scopeOut, 'check.json'), 'utf8')) as State & { sets?: Record<string, State> } : null;
    const pair = (row: State | undefined) => row?.seam_scope?.pairs?.find(p => p.parts.length === 2 && p.parts.includes('back') && p.parts.includes('front'));
    const inherited = pair(scopeJson?.sets?.extent), affected = pair(scopeJson?.sets?.cover);
    if (scopeCheck?.status !== 1 || scopeJson?.PASS !== false || scopeJson.seam_scope?.unavailable !== undefined ||
      scopeJson.sets?.extent?.PASS !== true || scopeJson.sets.extent.seam_scope?.unavailable !== undefined ||
      inherited?.whole_px_over_40 !== 64 || inherited.affected_px_over_40 !== 0 || inherited.inherited_px_over_40 !== 64 ||
      scopeJson.sets?.cover?.PASS !== false || scopeJson.sets.cover.seam_scope?.unavailable !== undefined ||
      affected === undefined || affected.affected_px_over_40 < 64 || (affected.reasons.posed_changed ?? 0) < 64 ||
      !scopeCheck.out.includes('CHECK_SEAM_WITHIN_BAR')) {
      fault('render-read', `SMOKE_RUNTIME_FREE_AFFECTED_SETS: generator ${scopeGen.status}; check ${scopeCheck?.status ?? 'not run'}; ${JSON.stringify({ inherited, affected, figures: scopeJson, diagnostic: scopeCheck?.out.slice(-3000) }).slice(0, 6000)}`);
    } else notes.push('runtime-free all-sets: base FAIL64 retained; disjoint set PASS inherited64/affected0; third occlusion FAIL affected64');
  } else {
    notes.push(`runtime-free root draw-order and seam_scope skipped on ${spec.source.spec} (installed check.ts does not export motionRootDrawOrderReader)`);
  }

  // `compose` from the install: a generated character checked green by the installed `check`, composed twice.
  writeFileSync(join(home, 'make_scene.ts'), SCENE_GENERATOR);
  const sceneGen = run('bun', [join(home, 'make_scene.ts')], home);
  output += sceneGen.out;
  const character = join(home, 'scene-character');
  const ownCheck = sceneGen.status === 0 ? run(bin, ['check', '--rig', join(character, 'rig'), '--parts', character, '--out', join(character, 'check')], home) : null;
  if (ownCheck !== null) output += ownCheck.out;
  const sceneOut = join(home, 'scene-out');
  const compose = ownCheck !== null && ownCheck.status === 0 ? run(bin, ['compose', '--scene', join(home, 'scene.json'), '--out', sceneOut], home) : null;
  if (compose !== null) output += compose.out;
  const sceneCheck = existsSync(join(sceneOut, 'check', 'check.json')) ? (JSON.parse(readFileSync(join(sceneOut, 'check', 'check.json'), 'utf8')) as { PASS?: unknown; rigc_entry?: { entry?: unknown } }) : null;
  const compiled = existsSync(join(sceneOut, 'check', 'build', 'skeleton.json')) ? ((JSON.parse(readFileSync(join(sceneOut, 'check', 'build', 'skeleton.json'), 'utf8')) as { slots?: Array<{ name: string }> }).slots ?? []).map((s) => s.name) : [];
  if (compose === null || compose.status !== 0 || !existsSync(join(sceneOut, 'scene.json')) || sceneCheck?.PASS !== true || sceneCheck.rigc_entry?.entry !== 'cli_core.ts' || compiled.join(',') !== EXPECT_SCENE_SLOTS.join(',')) {
    fault(
      'compose',
      `SMOKE_COMPOSE_FROM_THE_INSTALL: ${
        compose === null
          ? sceneGen.status !== 0
            ? `\`bun make_scene.ts\` exited ${sceneGen.status}. ${sceneGen.out.trim().slice(0, 2000)}`
            : `the character's own \`rig-parts check\` exited ${ownCheck?.status}. ${(ownCheck?.out ?? '').trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`
          : `\`rig-parts compose\` exited ${compose.status}; scene.json ${existsSync(join(sceneOut, 'scene.json')) ? 'written' : 'not written'}; check.json ${sceneCheck === null ? 'not written' : `PASS ${String(sceneCheck.PASS)}, rigc_entry ${JSON.stringify(sceneCheck.rigc_entry)}`}; compiled slots ${compiled.join(', ') || '(none)'}; exit 0, scene.json, PASS, rigc_entry cli_core.ts and slots ${EXPECT_SCENE_SLOTS.join(', ')} were required. ${compose.out.trim().split('\n').filter((l) => l.includes('FAIL')).slice(0, 3).join(' | ').slice(0, 2000)}`
      }`,
    );
  } else notes.push(`compose bound two copies of a checked character with a plate, drawing ${compiled.join(', ')}, gated by ${sceneCheck.rigc_entry?.entry as string}`);
  if (compose !== null && compose.status === 0) {
    // #1346: stable bytes at identical paths; retain explicit Core clock-field differences.
    const emitted = (root: string, prefix = ''): string[] => readdirSync(join(root, prefix), { withFileTypes: true })
      .flatMap(e => e.isDirectory() ? emitted(root, join(prefix, e.name)) : [join(prefix, e.name)]).sort();
    const files = emitted(sceneOut).filter(file => file !== COMPOSE_RUN_FILE), bytes = new Map(files.map(file => [file, readFileSync(join(sceneOut, file))]));
    const recordPath = join(sceneOut, COMPOSE_RUN_FILE);
    const recordBefore: ComposeRun | null = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) as ComposeRun : null;
    const refusal = (result: { out: string }) => result.out.split('\n').filter(line => /FAIL|refused|stopped/.test(line)).join(' | ') || 'no refusal line';
    const scenePath = join(home, 'scene.json');
    const declaration = JSON.parse(readFileSync(scenePath, 'utf8')) as Record<string, unknown>;
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: {} }, null, 1) + '\n');
    const parity = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += parity.out;
    const compared = compareSceneBytes(bytes, new Map((existsSync(sceneOut) ? emitted(sceneOut).filter(file => file !== COMPOSE_RUN_FILE) : []).map(file => [file, readFileSync(join(sceneOut, file))])));
    const recordAfter: ComposeRun | null = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) as ComposeRun : null;
    const expectedSceneHash = createHash('sha256').update(readFileSync(scenePath)).digest('hex');
    const recordBinds = recordBefore?.spec === COMPOSE_RUN_SPEC && recordAfter?.spec === COMPOSE_RUN_SPEC &&
      recordAfter.scene.sha256 === expectedSceneHash && recordBefore.scene.sha256 !== recordAfter.scene.sha256 &&
      JSON.stringify({ ...recordBefore, scene: recordAfter.scene }) === JSON.stringify(recordAfter);
    const equal = parity.status === 0 && files.length > 0 && compared.stableEqual && recordBinds;
    if (!equal) fault('compose', `SCENE_CLIP_LEGACY_BYTES: empty declaration exit ${parity.status}; stable parity ${equal}; raw parity ${compared.rawEqual}; differences ${JSON.stringify(compared.differences)}; ${refusal(parity)}`);
    else notes.push(`scene clips: absent versus empty declaration kept ${files.length} stable same-path files; raw equal ${compared.rawEqual}; Core clock differences ${JSON.stringify(compared.differences)}; compose record binds changed scene bytes ${recordBinds}`);
    const clip = { duration: 2, loop: true, tracks: [{ bone: 'plate', property: 'translatex', keys: [{ t: 0, v: [-2] }, { t: 1, v: [2] }, { t: 2, v: [-2] }] }] };
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: { pan: clip } }, null, 1) + '\n');
    const clipped = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += clipped.out;
    const result = existsSync(join(sceneOut, 'rig', 'motion.json')) ? JSON.parse(readFileSync(join(sceneOut, 'rig', 'motion.json'), 'utf8')) as { animations?: { idle?: { duration?: number }; pan?: { duration?: number } } } : null;
    if (clipped.status !== 0 || result?.animations?.pan?.duration !== 2 || result.animations.idle?.duration !== 1) fault('compose', `SCENE_CLIP_INSTALLED: exit ${clipped.status}; idle/pan ${result?.animations?.idle?.duration}/${result?.animations?.pan?.duration}; ${refusal(clipped)}`);
    clip.tracks[0].keys[2].v = [0];
    writeFileSync(scenePath, JSON.stringify({ ...declaration, animations: { pan: clip } }, null, 1) + '\n');
    const red = run(bin, ['compose', '--scene', scenePath, '--out', sceneOut], home);
    output += red.out;
    if (red.status !== 1 || !red.out.includes('SCENE_ANIMATION_LOOP_CLOSES') || existsSync(join(sceneOut, 'rig')) || existsSync(join(sceneOut, 'scene.json')) || existsSync(recordPath)) fault('compose', `SCENE_CLIP_INSTALLED_NONCLOSING: exit ${red.status}; refusal ${red.out.includes('SCENE_ANIMATION_LOOP_CLOSES')}; rig emitted ${existsSync(join(sceneOut, 'rig'))}; ${refusal(red)}`);
    else notes.push('installed scene clip retained its own duration and refused nonclosing posed endpoints before emission');
  }


  // The contour mesh, from the install, through rigc's deep path.
  writeFileSync(join(home, 'contour_probe.ts'), CONTOUR_PROBE);
  const probe = run('bun', [join(home, 'contour_probe.ts')], home);
  output += probe.out;
  const probed = [...probe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
  const strayProbe = probed.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
  if (probe.status !== 0 || !probe.out.split('\n').includes(EXPECT_CONTOUR) || probed.length !== 2 || strayProbe.length > 0) {
    fault(
      'contour',
      `SMOKE_CONTOUR_FROM_THE_INSTALL: \`bun contour_probe.ts\` exited ${probe.status}, printed ${JSON.stringify(probe.out.split('\n').find((l) => l.startsWith('CONTOUR') || l.startsWith('REFUSED')) ?? null)} and resolved ${probed.join(', ') || '(nothing)'}; "${EXPECT_CONTOUR}" with both imports under ${join(home, 'node_modules')} was required. ${probe.out.trim().slice(0, 1500)}`,
    );
  } else notes.push(`the contour mesh ran from the install through rig-c/mesh: ${EXPECT_CONTOUR}`);

  // Consumer import of CONFIG_SECTIONS from the installed package (issue #948).
  const installedConfigSource = existsSync(join(pkgRoot, 'src', 'config.ts')) ? readFileSync(join(pkgRoot, 'src', 'config.ts'), 'utf8') : '';
  const declared = declaredSections(installedConfigSource);
  const EXPECT_SECTIONS = `CONFIG_SECTIONS ${JSON.stringify(declared)}`;
  if (spec.plant === 'none' && (spec.source.kind === 'tree' || declared.length > 0)) {
    writeFileSync(join(home, 'sections_probe.ts'), SECTIONS_PROBE);
    const sectionsProbe = run('bun', [join(home, 'sections_probe.ts')], home);
    output += sectionsProbe.out;
    const resolvedSections = [...sectionsProbe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
    const straySections = resolvedSections.filter((p) => !isSmokePathInside(join(home, 'node_modules'), p));
    if (declared.length === 0 || sectionsProbe.status !== 0 || !sectionsProbe.out.split('\n').includes(EXPECT_SECTIONS) || resolvedSections.length !== 1 || straySections.length > 0) {
      fault(
        'sections',
        `SMOKE_CONFIG_SECTIONS_FROM_THE_INSTALL: \`bun sections_probe.ts\` exited ${sectionsProbe.status}, printed ${JSON.stringify(sectionsProbe.out.split('\n').find((l) => l.startsWith('CONFIG_SECTIONS')) ?? null)} and resolved ${resolvedSections.join(', ') || '(nothing)'}; "${EXPECT_SECTIONS}" resolved under ${join(home, 'node_modules')} was required. ${sectionsProbe.out.trim().slice(0, 1500)}`,
      );
    } else {
      notes.push(`CONFIG_SECTIONS (${declared.length}) imported from ${PACKAGE}/src/config.ts inside the install`);
      const sectionsTypecheck = checkInstalledSectionsTypecheck(home, spec.installer);
      output += sectionsTypecheck.output;
      if (sectionsTypecheck.fault !== null) fault('sections', sectionsTypecheck.fault);
      else notes.push(sectionsTypecheck.note);
    }
  }

  runAutoAndRemesh();

  // `@rig-c/play` loading the installed `rig-parts build --all-sets` output (`skeleton.model.json` + `sets.json`),
  // on the unplanted cases (`clean` and `unusual-path`). A `play` release can turn `parts` CI red on its own, so the
  // fault line names the `@rig-c/play` version and makes clear the refusal came from `@rig-c/play`.
  if (spec.plant === 'none') {
    writeFileSync(join(home, 'make_play.ts'), PLAY_GENERATOR);
    const playGen = run('bun', [join(home, 'make_play.ts')], home);
    output += playGen.out;
    const playChar = join(home, 'play-character');
    const playOut = join(home, 'play-out');
    const playBuild =
      playGen.status === 0
        ? run(
            bin,
            [
              'build',
              '--config',
              join(playChar, 'config.json'),
              '--source',
              join(playChar, 'painting.png'),
              '--full',
              join(playChar, 'full'),
              '--head',
              join(playChar, 'head'),
              '--out',
              playOut,
              '--all-sets',
            ],
            home,
          )
        : null;
    if (playBuild !== null) output += playBuild.out;
    const modelFile = join(playOut, 'check', 'build', 'skeleton.model.json');
    const setsFile = join(playOut, 'rig', 'sets.json');
    if (playBuild === null || playBuild.status !== 0 || !existsSync(modelFile) || !existsSync(setsFile)) {
      fault(
        'play',
        `SMOKE_PLAY_LOADS_THE_BUILD: ${
          playBuild === null
            ? `\`bun make_play.ts\` exited ${playGen.status}. ${playGen.out.trim().slice(0, 1500)}`
            : `the installed \`rig-parts build --all-sets\` exited ${playBuild.status} (skeleton.model.json ${existsSync(modelFile) ? 'present' : 'absent'}, sets.json ${existsSync(setsFile) ? 'present' : 'absent'}) before @rig-c/play@${spec.playVersion} could load it. ${playBuild.out.trim().slice(-2000)}`
        }`,
      );
    } else {
      copyFileSync(setsFile, join(playOut, 'check', 'build', 'sets.json'));
      const playConsumer = join(home, 'play-consumer');
      mkdirSync(playConsumer, { recursive: true });
      writeFileSync(join(playConsumer, 'package.json'), `${JSON.stringify({ name: 'rig-parts-play-smoke', private: true, version: '0.0.0', type: 'module' }, null, 2)}\n`);
      const playSpec = `@rig-c/play@${spec.playVersion}`;
      const playInstall =
        spec.installer === 'npm'
          ? run('npm', ['install', playSpec, '--no-audit', '--no-fund', '--prefer-online'], playConsumer)
          : run('bun', ['add', playSpec, '--backend=copyfile'], playConsumer);
      output += playInstall.out;
      const playPkgPath = join(playConsumer, 'node_modules', '@rig-c', 'play', 'package.json');
      if (playInstall.status !== 0 || !existsSync(playPkgPath)) {
        fault(
          'play',
          `SMOKE_PLAY_LOADS_THE_BUILD: ${spec.installer} install of ${playSpec} exited ${playInstall.status} and left no node_modules/@rig-c/play/package.json under ${playConsumer}. ${playInstall.out.trim().slice(0, 2000)}`,
        );
      } else {
        const installedPlayVersion = (JSON.parse(readFileSync(playPkgPath, 'utf8')) as { version?: string }).version ?? spec.playVersion;
        writeFileSync(join(playConsumer, 'play_probe.ts'), PLAY_PROBE);
        const playProbe = run('bun', [join(playConsumer, 'play_probe.ts'), join(playOut, 'check', 'build')], playConsumer);
        output += playProbe.out;
        const resolvedPlay = [...playProbe.out.matchAll(/^RESOLVED (.+)$/gm)].map((m) => (m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1]));
        const outsidePlay = resolvedPlay.filter((p) => !isSmokePathInside(join(playConsumer, 'node_modules'), p));
        if (playProbe.status !== 0 || !playProbe.out.includes('PLAY_LOADED spec=rigc-compiled/3 sets=authored,absent focus=[10,30]') || resolvedPlay.length !== 1 || outsidePlay.length > 0) {
          fault(
            'play',
            `SMOKE_PLAY_LOADS_THE_BUILD: @rig-c/play@${installedPlayVersion} (requested ${playSpec}) refused the installed rig-parts build output (skeleton.model.json + sets.json) — this refusal came from @rig-c/play's loader, not rig-parts: ${playProbe.out.trim().slice(0, 2000)}`,
          );
        } else {
          notes.push(`@rig-c/play@${installedPlayVersion} loaded the installed build's skeleton.model.json and sets.json (sets: authored focus [10, 30], absent without focus)`);
        }
      }
    }
  }

  // The shim's own promise: with bun off PATH it says so in one sentence.
  const nodePath = onPath('node');
  const entry = installedPkg.bin?.[COMMAND];
  if (nodePath === null || entry === undefined) {
    fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: the installed command and Node are required for the controlled search');
  } else {
    try {
      const withoutBun = runWithoutBun(nodePath, resolve(pkgRoot, entry), work);
      if (withoutBun.status !== 1 || !/runs on Bun/.test(withoutBun.out) || !/not found on PATH/.test(withoutBun.out)) {
        fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: Node-only search proved bun ENOENT; shim exit ' + withoutBun.status + ' saying ' + JSON.stringify(withoutBun.out.trim().slice(0, 300)));
      } else notes.push('Node-only search proved bun ENOENT; shim exit 1 names Bun and stops');
    } catch (error) {
      fault('shim', 'SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  if (!keep) rmSync(home, { recursive: true, force: true });
  return { faults, steps, notes, output };
}
