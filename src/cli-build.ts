import { applyTakenLayers } from './takelayers.ts';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PROJECT_RULES, type ProjectRule, proposeFields, proposePlan, proposeSinglePlan, SEAM_RULES, type SeamRule } from './assemble.ts';
import { parseAltArg } from '../tools/alternate-cli.ts';
import { type AlternateCliInput, assembleStage, build, BUILD_OWNS, BUILD_OWNS_FILES, checkStage, checkWrote, emitFillMasksStage, ERROR_MAP_FILE, readRuns, readSource, rigStage, suppliedCheckFlag } from './build.ts';
import { parsePageSize } from './check.ts';
import { checkClipStretch } from './clipstretch.ts';
import { loadEarlyConfig } from './config.ts';
import { configWriteLines, readConfigWriteTarget, stageConfigWrite, type StagedConfigWrite } from '../tools/configwrite.ts';
import { PartsError } from './errors.ts';
import { idleKeysOf, isIdleKeys } from './rig.ts';
import { checkPartsStage } from './partscheck.ts';
import { withinPartsPath } from './partsfiles.ts';
import { replacementTreeDigest } from './replacementrecord.ts';
import { type ArgvTable, assembleOutputFiles, bindAssembleWrapperInputs, buildAllocationOutputFiles, BUILD_RUN_FILE, type BuildWrapperRole, CHECK_RUN_FILE, clearRunRecord, clearRunStamp, type PartsRoute, realWhereItExists, recordArgv, rigOutputFiles, type RunStampFileEntry, type RunStampInputEntry, writeRunRecord, writeRunStamp } from './runstamp.ts';
import { type CliArguments, isPackShape, isPageEdges, packShapeOf, pageEdgesOf, parseLoopSeamFlags } from './cli-arguments.ts';
import { EXIT_OK, EXIT_REFUSED, printRefusal, usage } from './cli-output.ts';
import type { CliRuntime } from './cli-runtime.ts';
import type { runBuildProcess as runStageProcess } from '../tools/build-process.ts';

export function buildCommands(parsing: CliArguments, runtime: CliRuntime, runBuildProcess: typeof runStageProcess) {
  const { TAKES, takesValued, notTaken, flags } = parsing;
  const { findRigc, rigcRunner, readPackageIdentity, runStampClock, now, cwd, writeStdout } = runtime;

  /** `check`'s flags as its `check-run.json` record writes them back (issue #1541): its {@link TAKES} row and which values are paths. */
  const CHECK_ARGV: ArgvTable = { ...TAKES.check, paths: ['--rig', '--out', '--parts', '--source', '--requirements', '--environment', '--wind-band'] };
  /** `build`'s, for `build-run.json`; `--alt` holds up to three paths after its set name. */
  const BUILD_ARGV: ArgvTable = {
    ...TAKES.build,
    paths: ['--config', '--source', '--full', '--head', '--out', '--requirements', '--environment', '--wind-band'],
    compound: {
      '--alt': (value, path) => {
        const alt = parseAltArg(value);
        if (typeof alt === 'string') throw new Error(`run record: --alt ${JSON.stringify(value)} was accepted and no longer parses: ${alt}`);
        return `${alt.name}=${path(alt.source)}:${path(alt.full)}${alt.head === undefined ? '' : `:${path(alt.head)}`}`;
      },
    },
  };

  /** Capture before clearing or writing outputs. Let the stage report its own input refusals first. */
  function capturePartsInput(path: string, out: string): () => RunStampFileEntry {
    let root: string;
    let sha256: string;
    try {
      root = realWhereItExists(resolve(path));
      sha256 = replacementTreeDigest(root);
    } catch (error) {
      return () => { throw error; };
    }
    return () => {
      const finalRoot = realWhereItExists(resolve(path));
      const outRoot = realWhereItExists(resolve(out));
      let detail: string | undefined;
      if (finalRoot !== root) detail = `resolved to ${JSON.stringify(finalRoot)} after the stage; expected ${JSON.stringify(root)}`;
      // An overlapping output can change the source inventory itself, so its digest is the pre-stage snapshot.
      else if (!withinPartsPath(root, outRoot) && !withinPartsPath(outRoot, root)) {
        const after = replacementTreeDigest(root);
        if (after !== sha256) detail = `SHA-256 ${after} after the stage; expected ${sha256} from before the stage`;
      }
      if (detail !== undefined) throw new PartsError([{ code: 'RUN_PARTS_INPUT_CHANGED', object: path, detail }]);
      return { path, sha256 };
    };
  }

  function cmdRig(args: string[]): number {
    let fixedClock: string | undefined;
    try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
    let config: string | null = null;
    let partsDir: string | null = null;
    let out: string | null = null;
    let idleKeys: string | null = null;
    let pageEdges: string | null = null;
    let packShape: string | null = null;
    let pageSize: string | null = null;
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      const value = args[i + 1];
      if (!takesValued('rig', flag)) return usage(notTaken('rig', flag));
      if (value === undefined) return usage(`${flag} needs a value`);
      i++;
      if (flag === '--config') config = value;
      else if (flag === '--parts') partsDir = value;
      else if (flag === '--idle-keys') {
        if (idleKeys !== null) return usage('--idle-keys is given twice');
        idleKeys = value;
      } else if (flag === '--page-edges') {
        if (pageEdges !== null) return usage('--page-edges is given twice');
        pageEdges = value;
      } else if (flag === '--pack-shape') {
        if (packShape !== null) return usage('--pack-shape is given twice');
        packShape = value;
      } else if (flag === '--page-size') {
        if (pageSize !== null) return usage('--page-size is given twice');
        pageSize = value;
      } else out = value;
    }
    if (config === null) return usage('rig needs --config <config.json>');
    if (partsDir === null) return usage('rig needs --parts <dir> (the directory holding parts.json and parts/)');
    if (out === null) return usage('rig needs --out <dir>');
    const keys = idleKeysOf(idleKeys ?? undefined);
    if (!isIdleKeys(keys)) return usage(keys);
    const edges = pageEdgesOf(pageEdges ?? undefined);
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(packShape ?? undefined);
    if (!isPackShape(shape)) return usage(shape);
    let size: number | undefined;
    try {
      size = parsePageSize(pageSize ?? undefined);
    } catch (err) {
      return printRefusal(err);
    }
    const partsInput = capturePartsInput(partsDir, out);
    clearRunStamp(out);
    let bin: string;
    try {
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-rig-'));
    const startedAt = fixedClock ?? now();
    try {
      const pkg = readPackageIdentity();
      const rig = rigStage({ config, parts: partsDir, out, idleKeys: keys, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }) }, rigcRunner(bin), scratch, console.log);
      const finishedAt = fixedClock ?? now();
      writeRunStamp({ pkg, command: 'rig', startedAt, finishedAt, outDir: out, configPath: config, partsInput: partsInput(), outputPaths: rigOutputFiles(rig) });
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  function cmdCheckParts(args: string[]): number {
    const json = args.filter(arg => arg === '--json').length;
    if (json > 1) return usage('--json is given twice');
    const values = flags(args.filter(arg => arg !== '--json'), 'check-parts', ['--parts', '--out']);
    if (typeof values === 'string') return usage(values);
    try {
      const input = values.get('--parts') as string;
      const parts = existsSync(input) ? realpathSync(input) : input;
      const report = checkPartsStage(parts, values.get('--out') as string, json === 1 ? () => {} : console.log);
      if (json === 1) writeStdout(JSON.stringify(report, null, 2) + '\n');
      return report.exit_code;
    } catch (error) {
      if (error instanceof PartsError) return printRefusal(error);
      return printRefusal(new PartsError([{ code: 'PARTS_CHECK_INTERNAL', object: 'check-parts', detail: 'unexpected internal exception; no report was published' }]));
    }
  }

  function cmdCheck(args: string[]): number {
    // The switches check takes (issues #202, #209, #454): they carry no value, so they are taken out before the valued flags are read.
    const json = args.filter((a) => a === '--json').length;
    if (json > 1) return usage('--json is given twice');
    const seamPairs = args.filter((a) => a === '--seam-pairs').length;
    if (seamPairs > 1) return usage('--seam-pairs is given twice');
    const keepStills = args.filter((a) => a === '--keep-stills').length;
    if (keepStills > 1) return usage('--keep-stills is given twice');
    const noExtremes = args.filter((a) => a === '--no-extremes').length;
    if (noExtremes > 1) return usage('--no-extremes is given twice');
    const allSets = args.filter((a) => a === '--all-sets').length;
    if (allSets > 1) return usage('--all-sets is given twice');
    const f = flags(
      args.filter((a) => a !== '--seam-pairs' && a !== '--keep-stills' && a !== '--all-sets' && a !== '--no-extremes' && a !== '--json'),
      'check',
      [],
    );
    if (typeof f === 'string') return usage(f);
    const clipScene = f.get('--clip-stretch');
    if (clipScene !== undefined) {
      if (clipScene === '' || clipScene.startsWith('--')) return usage('--clip-stretch needs a scene path');
      if (args.length !== 2) return usage('--clip-stretch <scene.json> takes no other check flags');
      try {
        const bin = findRigc();
        const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-clip-stretch-'));
        try {
          return checkClipStretch(clipScene, scratch, rigcRunner(bin), console.log) ? EXIT_OK : EXIT_REFUSED;
        } finally {
          rmSync(scratch, { recursive: true, force: true });
        }
      } catch (err) {
        return printRefusal(err);
      }
    }
    if (!f.has('--rig')) return usage('check needs --rig <value>');
    if (!f.has('--out')) return usage('check needs --out <value>');
    if (allSets === 1 && f.has('--set')) return usage('--set and --all-sets are two modes; give one');
    const loopSeam = parseLoopSeamFlags(f);
    if (typeof loopSeam === 'string') return usage(loopSeam);
    const rig = f.get('--rig') as string;
    const out = f.get('--out') as string;
    let fixedClock: string | undefined;
    try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
    const edges = pageEdgesOf(f.get('--page-edges'));
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(f.get('--pack-shape'));
    if (!isPackShape(shape)) return usage(shape);
    try {
      const size = parsePageSize(f.get('--page-size'));
      const pkg = readPackageIdentity();
      const parts = f.get('--parts');
      const partsHome = parts ?? rig;
      const partsInput = existsSync(join(resolve(partsHome), 'parts.json')) ? capturePartsInput(partsHome, out) : undefined;
      clearRunRecord(out, CHECK_RUN_FILE);
      const bin = findRigc();
      const startedAt = fixedClock ?? now();
      const r = checkStage(
        {
          rig, parts, source: f.get('--source'), out, pageEdges: edges, packShape: shape,
          ...(size === undefined ? {} : { pageSize: size }), requirements: f.get('--requirements'), seamPairs: seamPairs === 1,
          keepStills: keepStills === 1, noExtremes: noExtremes === 1, ...(f.has('--set') ? { set: f.get('--set') as string } : {}),
          allSets: allSets === 1, ...(f.has('--environment') ? { environment: f.get('--environment') as string } : {}),
          ...(f.has('--wind-band') ? { windBand: f.get('--wind-band') as string } : {}), ...(loopSeam === undefined ? {} : { loopSeam }),
        },
        rigcRunner(bin),
        bin,
        json === 1 ? () => {} : console.log,
      );
      // Issue #1541: the record of the run, beside the report it completed.
      const wrote = checkWrote(r, out);
      writeRunRecord({ pkg, command: 'check', startedAt, finishedAt: fixedClock ?? now(), outDir: out,
        partsInput: partsInput?.(),
        outputs: [...wrote.written, ...wrote.dirs.map((d) => `${d}/`)], argv: recordArgv('check', args, CHECK_ARGV, out, cwd()) });
      if (json === 1) writeStdout(`${JSON.stringify(r.figures, null, 1)}\n`);
      return r.figures.PASS ? EXIT_OK : EXIT_REFUSED;
    } catch (err) {
      return printRefusal(err);
    }
  }

  function cmdAssemble(args: string[]): number {
    let fixedClock: string | undefined;
    try { fixedClock = runStampClock(); } catch (err) { return printRefusal(err); }
    const flags = new Map<string, string>();
    const alts: AlternateCliInput[] = [];
    let propose = false;
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--propose-plan') {
        propose = true;
        continue;
      }
      if (!takesValued('assemble', flag)) return usage(notTaken('assemble', flag));
      const value = args[i + 1];
      if (value === undefined) return usage(`${flag} needs a value`);
      if (flag === '--alt') {
        const parsed = parseAltArg(value);
        if (typeof parsed === 'string') return usage(parsed);
        if (alts.some((a) => a.name === parsed.name)) return usage(`--alt set "${parsed.name}" is given twice`);
        alts.push(parsed);
        i++;
        continue;
      }
      if (flags.has(flag)) return usage(`${flag} is given twice`);
      flags.set(flag, value);
      i++;
    }
    // --head is optional (issue #359): without it the full run is the one run, and it must hold the face.
    for (const f of ['--source', '--full', '--config']) if (!flags.has(f)) return usage(`assemble needs ${f}`);
    if (propose && flags.has('--requirements')) return usage('--requirements belongs to assemble output, not --propose-plan');
    if (propose && (flags.has('--out') || flags.has('--emit-fill-masks') || flags.has('--seam') || flags.has('--project') || alts.length > 0)) return usage('--propose-plan prints to the console; it takes none of --out, --emit-fill-masks, --seam, --project, --alt');
    if (!propose && flags.has('--write-config')) return usage('--write-config belongs to assemble --propose-plan');
    if (!propose && flags.has('--out') && flags.has('--emit-fill-masks')) return usage('--out and --emit-fill-masks are two modes; give one');
    if (!propose && !flags.has('--out') && !flags.has('--emit-fill-masks')) return usage('assemble needs --out <dir>');
    const seam = flags.get('--seam');
    if (seam !== undefined && !(SEAM_RULES as readonly string[]).includes(seam)) return usage(`--seam ${seam}; one of ${SEAM_RULES.join(', ')} is required`);
    const project = flags.get('--project');
    if (project !== undefined && !(PROJECT_RULES as readonly string[]).includes(project)) return usage(`--project ${project}; one of ${PROJECT_RULES.join(', ')} is required`);
    const [source, full, config] = ['--source', '--full', '--config'].map((f) => flags.get(f) as string);
    const head = flags.get('--head') ?? null;
    const writePath = flags.get('--write-config');
    if (writePath !== undefined && resolve(writePath) !== resolve(config)) return usage('--write-config must name the same file as --config for assemble --propose-plan (assemble --propose-plan updates --config in place; only propose --cloth --write-config writes to a new file)');
    let staged: StagedConfigWrite | null = null;
    try {
      if (propose) {
        const target = writePath === undefined ? null : readConfigWriteTarget(writePath);
        const src = readSource(source);
        const cfg = loadEarlyConfig(config, 'layers');
        const regionTakes = (cfg.assemble.take ?? []).filter((item) => 'seed' in item);
        if (regionTakes.length > 0) {
          throw new PartsError(regionTakes.map((item) => ({
            code: 'ASSEMBLE_REGION_TAKE_PLAN',
            object: `config.assemble.take part "${item.part}" from "${item.run_dir}"`,
            detail: `seeded region take (${item.run}, seed [${item.seed.join(', ')}]): region takes require a declared plan and setup_painting requirements at assemble/build; draft the plan before declaring a region take`,
          })));
        }
        const runs = applyTakenLayers(readRuns(full, head), src, { ...cfg, assemble: { ...cfg.assemble, plan: undefined } }, config);
        const g = proposeFields(cfg, runs.single ? { w: src.width, h: src.height } : null);
        const geometry = { sourceW: src.width, sourceH: src.height, ...g };
        const proposal = runs.single ? proposeSinglePlan(runs.full, geometry) : proposePlan(runs.full, runs.head, geometry);
        proposal.notes.unshift(...runs.notes);
        if (target !== null) {
          staged = stageConfigWrite(target, { kind: 'assemble-plan', plan: proposal.plan, extend_below_crop: proposal.extend_below_crop });
          staged.commit();
          for (const line of configWriteLines(target, staged.changes)) console.error(line);
        }
        console.log(JSON.stringify(proposal, null, 2));
        return EXIT_OK;
      }
      if (flags.has('--emit-fill-masks')) {
        const cfg = loadEarlyConfig(config, 'assemble', project as ProjectRule | undefined);
        if ((cfg.assemble.cuts ?? []).length === 0) return usage('assemble --emit-fill-masks requires at least one entry in config.assemble.cuts');
        emitFillMasksStage(
          { source, full, head, config, outDir: flags.get('--emit-fill-masks') as string, ...(flags.has('--requirements') ? { requirements: flags.get('--requirements') as string } : {}), ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }) },
          console.log,
        );
        return EXIT_OK;
      }
      const out = flags.get('--out') as string;
      clearRunStamp(out);
      const pkg = readPackageIdentity();
      const startedAt = fixedClock ?? now();
      let wrapperInputs: ReturnType<typeof bindAssembleWrapperInputs>;
      let route: PartsRoute | undefined;
      const result = assembleStage(
        { source, full, head, config, ...(flags.has('--requirements') ? { requirements: flags.get('--requirements') as string } : {}), ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }), ...(alts.length === 0 ? {} : { alts }) },
        { partsJson: join(out, 'rig', 'parts.json'), partsDir: join(out, 'rig', 'parts'), recomposite: join(out, 'render', 'recomposite_rig.png'), errorMap: join(out, 'render', ERROR_MAP_FILE) },
        console.log,
        (readings) => {
          wrapperInputs = bindAssembleWrapperInputs(readings);
          route = readings.route;
        },
      );
      const finishedAt = fixedClock ?? now();
      writeRunStamp({ pkg, command: 'assemble', route, startedAt, finishedAt, outDir: out, configPath: config, inputs: { cwd: cwd(), source, full, head }, wrapperInputs, outputPaths: assembleOutputFiles(out, result) });
      return EXIT_OK;
    } catch (err) {
      if (staged !== null) {
        try { staged.abort(err); } catch (combined) { return printRefusal(combined); }
      }
      return printRefusal(err);
    } finally {
      staged?.cancel();
    }
  }

  function cmdBuild(args: string[]): number {
    const flags = new Map<string, string>();
    const alts: AlternateCliInput[] = [];
    // The bare switches build takes: --loop its own, --seam-pairs and --keep-stills check's, forwarded (issue #257).
    const on = new Set<string>();
    const switches: readonly string[] = TAKES.build.switches;
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (switches.includes(flag)) {
        if (on.has(flag)) return usage(`${flag} is given twice`);
        on.add(flag);
        continue;
      }
      // A check flag whose value build supplies itself (--rig, --parts) is refused with what build reads instead (issue #257).
      const supplied = suppliedCheckFlag(flag);
      if (supplied !== null) return usage(supplied);
      if (!takesValued('build', flag)) return usage(notTaken('build', flag));
      const value = args[i + 1];
      if (value === undefined) return usage(`${flag} needs a value`);
      if (flag === '--alt') {
        const parsed = parseAltArg(value);
        if (typeof parsed === 'string') return usage(parsed);
        if (alts.some((a) => a.name === parsed.name)) return usage(`--alt set "${parsed.name}" is given twice`);
        alts.push(parsed);
        i++;
        continue;
      }
      if (flags.has(flag)) return usage(`${flag} is given twice`);
      flags.set(flag, value);
      i++;
    }
    // --head is optional (issue #359), as for assemble.
    for (const f of ['--config', '--source', '--full', '--out']) if (!flags.has(f)) return usage(`build needs ${f}`);
    if (on.has('--all-sets') && flags.has('--set')) return usage('--set and --all-sets are two modes; give one');
    const seam = flags.get('--seam');
    if (seam !== undefined && !(SEAM_RULES as readonly string[]).includes(seam)) return usage(`--seam ${seam}; one of ${SEAM_RULES.join(', ')} is required`);
    const project = flags.get('--project');
    if (project !== undefined && !(PROJECT_RULES as readonly string[]).includes(project)) return usage(`--project ${project}; one of ${PROJECT_RULES.join(', ')} is required`);
    const edges = pageEdgesOf(flags.get('--page-edges'));
    if (!isPageEdges(edges)) return usage(edges);
    const shape = packShapeOf(flags.get('--pack-shape'));
    if (!isPackShape(shape)) return usage(shape);
    const keys = idleKeysOf(flags.get('--idle-keys'));
    if (!isIdleKeys(keys)) return usage(keys);
    const loop = on.has('--loop');
    const leadText = flags.get('--lead-in');
    if (leadText !== undefined && !/^[1-9][0-9]*$/.test(leadText)) return usage(`--lead-in ${leadText}; a whole number of idle periods, 1 or more, is required`);
    if (leadText !== undefined && !loop) return usage('--lead-in needs --loop; it says which frames the loop is encoded from');
    let size: number | undefined;
    try {
      size = parsePageSize(flags.get('--page-size'));
    } catch (err) {
      return printRefusal(err);
    }
    const [config, source, full, out] = ['--config', '--source', '--full', '--out'].map((f) => flags.get(f) as string);
    const head = flags.get('--head') ?? null;
    const requirements = flags.get('--requirements');
    const environment = flags.get('--environment');
    const windBand = flags.get('--wind-band');
    let bin: string;
    let fixedClock: string | undefined;
    let pkg: { name: string; version: string };
    try {
      fixedClock = runStampClock();
      pkg = readPackageIdentity();
      bin = findRigc();
    } catch (err) {
      return printRefusal(err);
    }
    clearRunRecord(out, BUILD_RUN_FILE);
    const startedAt = fixedClock ?? now();
    const scratch = mkdtempSync(join(tmpdir(), 'rig-parts-build-'));
    try {
      let wrapperPngs: RunStampInputEntry<BuildWrapperRole>[] | undefined;
      let route: PartsRoute | undefined;
      const r = build(
        { config, source, full, head, out, ...(seam === undefined ? {} : { seam: seam as SeamRule }), ...(project === undefined ? {} : { project: project as ProjectRule }), loop, pageEdges: edges, packShape: shape, ...(size === undefined ? {} : { pageSize: size }), ...(requirements === undefined ? {} : { requirements }), idleKeys: keys, ...(leadText === undefined ? {} : { leadIn: Number(leadText) }), seamPairs: on.has('--seam-pairs'), keepStills: on.has('--keep-stills'), noExtremes: on.has('--no-extremes'), ...(alts.length === 0 ? {} : { alts }), ...(flags.has('--set') ? { set: flags.get('--set') as string } : {}), allSets: on.has('--all-sets'), ...(environment === undefined ? {} : { environment }), ...(windBand === undefined ? {} : { windBand }) },
        { rig: rigcRunner(bin), check: rigcRunner(bin), checkBin: bin, scratch: join(scratch, 'rig-gate'), stages: {
          assemble: (input, outputs) => {
            const reading = runBuildProcess({ stage: 'assemble', bin, input, outputs }, join(scratch, 'workers'));
            wrapperPngs = reading?.wrapperPngs;
            route = reading?.route;
            return reading;
          },
          rig: (input, _rigc, gateScratch) => runBuildProcess({ stage: 'rig', bin, input, scratch: gateScratch }, join(scratch, 'workers')),
          check: (input, _rigc, checkBin) => runBuildProcess({ stage: 'check', bin: checkBin, input }, join(scratch, 'workers')),
        } },
        console.log,
      );
      // Issue #1541: written whenever this build's check completed its report, green or not.
      if (r.check !== null) {
        const runCwd = cwd();
        writeRunRecord({ pkg, command: 'build', route, startedAt, finishedAt: fixedClock ?? now(), outDir: out, configPath: config,
          inputs: { cwd: runCwd, source, full, head, requirements, environment, windBand, alts },
          ...(wrapperPngs === undefined ? {} : { wrapperPngs }),
          outputs: [...BUILD_OWNS, ...BUILD_OWNS_FILES, ...buildAllocationOutputFiles(out)], argv: recordArgv('build', args, BUILD_ARGV, out, runCwd) });
      }
      return r.stoppedAt === null ? EXIT_OK : EXIT_REFUSED;
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  return { cmdRig, cmdCheckParts, cmdCheck, cmdAssemble, cmdBuild };
}
