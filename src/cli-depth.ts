import { applyDepth, bindDepthMap, type DepthPlacementTurnCheck, prepareDepth, stageDepthPlacement } from './depthworkflow.ts';
import { depthMapFail } from './depthmaps.ts';
import { modelArrayMap, serializeModelArrayMap } from './modelarray.ts';
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { rigStage } from './build.ts';
import { loadConfig } from './config.ts';
import { guidePointer, PartsError, problemLine } from './errors.ts';
import { decodePngBytes } from './raster/png.ts';
import type { CliArguments } from './cli-arguments.ts';
import { EXIT_OK, printRefusal, usage } from './cli-output.ts';
import type { CliRuntime } from './cli-runtime.ts';

export function depthCommands(parsing: CliArguments, runtime: Pick<CliRuntime, 'findRigc' | 'rigcRunner'>) {
  const { flags } = parsing;
  const { findRigc, rigcRunner } = runtime;

  function cmdDepthPrepare(args: string[]): number {
    const f = flags(args, 'depth-prepare', ['--parts', '--config', '--out']);
    if (typeof f === 'string') return usage(f);
    try {
      const result = prepareDepth({ parts: f.get('--parts')!, config: f.get('--config')!, out: f.get('--out')! });
      console.log(`depth-prepare: ${result.parts.length} part(s); manifest.json binds crop, padding and source/input hashes`);
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function readDepthMapInput(file: string): Uint8Array {
    try {
      if (!statSync(file).isFile()) throw new Error('found a nonregular file');
      return readFileSync(file);
    } catch (error) {
      return depthMapFail('DEPTH_INPUT_PRESENT', JSON.stringify(file),
        `read failed (${JSON.stringify(error instanceof Error ? error.message : String(error))}); required a readable regular file`);
    }
  }

  function writeDepthMapFile(out: string, contents: string): void {
    try {
      const stage = mkdtempSync(join(realpathSync(dirname(out)), '.depth-map-'));
      try {
        const candidate = join(stage, 'map.json');
        writeFileSync(candidate, contents, { flag: 'wx' });
        // Publish complete bytes exclusively, including when two writers race for --out.
        linkSync(candidate, out);
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    } catch (error) {
      const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown error';
      return depthMapFail('DEPTH_OUTPUT_EMPTY', JSON.stringify(out),
        `map write failed (${code}); required an absent output file in a writable directory`);
    }
  }

  function cmdDepthMap(args: string[]): number {
    const f = flags(args, 'depth-map', ['--array', '--input', '--kind', '--part', '--out']);
    if (typeof f === 'string') return usage(f);
    const array = f.get('--array')!, input = f.get('--input')!, part = f.get('--part')!, out = f.get('--out')!;
    try {
      // Match depth-bind's accepted part names so the printed command can use the same name.
      if (!part || part.startsWith('.') || /[\\/]/.test(part) || part.includes('\0')) {
        return depthMapFail('DEPTH_MAP_BINDING', 'depth-map --part',
          `found ${JSON.stringify(part)}; required a nonempty plain part filename accepted by depth-bind`);
      }
      const raw = readDepthMapInput(array), png = readDepthMapInput(input);
      let image: ReturnType<typeof decodePngBytes>;
      try { image = decodePngBytes(png, JSON.stringify(input)); }
      catch (error) {
        return depthMapFail('DEPTH_INPUT_PRESENT', JSON.stringify(input),
          `decode failed (${JSON.stringify(error instanceof Error ? error.message : String(error))}); required a decodable prepared PNG`);
      }
      const map = modelArrayMap(raw, image, f.get('--kind')!, f.get('--padding'), JSON.stringify(array));
      writeDepthMapFile(out, serializeModelArrayMap(map));
      const quote = (value: string): string => "'" + value.replaceAll("'", "'\"'\"'") + "'";
      console.log(`depth-map: wrote ${JSON.stringify(out)} (${map.width}x${map.height}, ${map.channels} channel(s))`);
      console.log(`rig-parts depth-bind --map ${quote(out)} --input ${quote(input)} --part ${quote(part)}`);
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function cmdDepthBind(args: string[]): number {
    const f = flags(args, 'depth-bind', ['--map', '--input', '--part']);
    if (typeof f === 'string') return usage(f);
    try {
      const result = bindDepthMap({ map: f.get('--map')!, input: f.get('--input')!, part: f.get('--part')! });
      console.log(`depth-bind: part "${result.part}" mapSha256=${result.mapSha256} inputSha256=${result.inputSha256}; wrote map binding receipt`);
      console.log('depth-bind: binds these files at invocation; does not prove the map was inferred from this input');
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function cmdDepthApply(args: string[]): number {
    const f = flags(args, 'depth-apply', ['--parts', '--manifest', '--config', '--rig-config', '--out']);
    if (typeof f === 'string') return usage(f);
    try {
      const groups = f.get('--groups'), selected = groups === undefined ? {} : { groups: groups === '' ? [] : groups.split(',') };
      const sourceSha256 = f.get('--source-sha256');
      const result = applyDepth({ parts: f.get('--parts')!, manifest: f.get('--manifest')!, config: f.get('--config')!, rigConfig: f.get('--rig-config')!, out: f.get('--out')!, sourceSha256, ...selected });
      for (const row of result.parts as Array<Record<string, unknown>>) console.log(`depth-apply: ${row.part} levels=${row.levels} clip=${row.clipFraction} reliefRigPixels=${row.reliefRigPixels} sign=${row.sign}`);
      const selection = result.selection as { groups: string[]; leftOut: string[] } | undefined;
      if (selection !== undefined) console.log(`depth-apply: applied groups ${selection.groups.join(', ')}; left out ${selection.leftOut.length === 0 ? 'no part' : selection.leftOut.join(', ')}, without a depth sheet`);
      console.log(sourceSha256 === undefined
        ? 'depth-apply: wrote registered parts, config.json and depth-report.json; run rig for the core gate'
        : 'depth-apply: wrote registered parts with derivation receipt in set, with config.json and depth-report.json beside set; run rig for the core gate');
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  function depthPlaceTurnCheck(parts: string, scratch: string, placed: { recipe: string; config: string }): DepthPlacementTurnCheck {
    const config = placed.recipe, rigConfig = placed.config;
    const prepared = join(scratch, 'prepared'), applied = join(scratch, 'applied');
    let stage: 'prepare' | 'apply' | 'rig' = 'prepare';
    type WindingFinding = Extract<DepthPlacementTurnCheck, { status: 'refused' }>['winding'][number];
    const findings = new Map<string, WindingFinding>();
    try {
      prepareDepth({ parts, config, out: prepared });
      stage = 'apply';
      applyDepth({ parts, config, rigConfig, manifest: join(prepared, 'manifest.json'), out: applied }, () => {});
      stage = 'rig';
      const bin = findRigc();
      const configPath = join(applied, 'config.json');
      const { meshes } = loadConfig(configPath);
      rigStage({ config: configPath, parts: applied, out: join(scratch, 'rig') }, rigcRunner(bin), join(scratch, 'gate'), line => {
        const address = /^\s*FAIL\s+(A39_DEFORM_KEEPS_TRIANGLE_WINDING): animation "([^"]+)"(?: \(applied by slider "([^"]+)", not played on a track\))? deform ([^/]+)\/(\S+) (.+)$/.exec(line);
        if (address === null) return;
        const [, rule, animation, frame, slot, attachment, detail] = address;
        const witness = /^(?:BETWEEN )?key (\d+) \(t=[^)]+\)(?: and key (\d+) \(t=[^)]+\), [^:]+)?: (\d+) of (\d+) triangle\(s\) reverse winding\b/.exec(detail);
        if (witness === null) return;
        const [, key, endKey, reversed, triangles] = witness;
        const owners = Object.keys(meshes).filter(part => slot.startsWith(`${part}__island`));
        const part = !Object.hasOwn(meshes, slot) && owners.length === 1 ? owners[0] : slot;
        findings.set(line.trim(), {
          rule, animation, part, attachment, key: Number(key),
          ...(endKey === undefined ? {} : { endKey: Number(endKey) }),
          reversedTriangles: Number(reversed), triangles: Number(triangles),
          ...(frame === undefined ? {} : { frame }),
        });
      });
      return { status: 'built' };
    } catch (error) {
      if (!(error instanceof PartsError)) throw error;
      const problems = error.problems.map(({ code, object, detail }) => ({ code, object: object.replaceAll(scratch, '<scratch>'), detail: detail.replaceAll(scratch, '<scratch>') }));
      return { status: 'refused', stage, problems, winding: [...findings.values()] };
    }
  }

  function cmdDepthPlace(args: string[]): number {
    const checks = args.filter(arg => arg === '--check-turn').length;
    if (checks > 1) return usage('--check-turn is given twice');
    const f = flags(args.filter(arg => arg !== '--check-turn'), 'depth-place', ['--parts', '--config', '--rig-config', '--out']);
    if (typeof f === 'string') return usage(f);
    try {
      const input = { parts: f.get('--parts')!, config: f.get('--config')!, rigConfig: f.get('--rig-config')!, out: f.get('--out')! };
      const placement = stageDepthPlacement(input);
      if (checks === 0) placement.write(input.out);
      else {
        const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'rig-parts-depth-place-')));
        try {
          const placed = placement.write(join(scratch, 'placed'));
          const check = depthPlaceTurnCheck(input.parts, scratch, placed);
          placement.write(input.out, check);
          console.log(`depth-place: turn check ${check.status}`);
          if (check.status === 'refused') for (const problem of check.problems) {
            console.log(`depth-place: turn check ${problemLine(problem)}${guidePointer(problem.code)}`);
          }
        } finally { rmSync(scratch, { recursive: true, force: true }); }
      }
      const { anchor, near, pivot, scale, parts } = placement.report;
      console.log(`depth-place: anchor=${anchor} near=${near} scale=${scale} pivot=${pivot}`);
      for (const row of parts) {
        const round = row.round === undefined ? '' : ` roundScale=${row.round.scale} sections=${row.round.sections} IQR=${JSON.stringify(row.round.iqr)}`;
        console.log(`depth-place: ${row.part} visible=${row.visibleCount} fraction=${row.visibleFraction} mapMedian=${row.rawMedian} rigMedian=${row.rigMedian} impliedReliefScale=${row.reliefRatio}${round}`);
      }
      console.log('depth-place: wrote recipe.json, config.json and depth-place-report.json');
      return EXIT_OK;
    } catch (error) { return printRefusal(error); }
  }

  return { cmdDepthPrepare, cmdDepthMap, cmdDepthBind, cmdDepthApply, cmdDepthPlace };
}
