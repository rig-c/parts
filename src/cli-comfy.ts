import { dirname, join, resolve } from 'node:path';
import { ComfyClient, resolveHost, runBackground, runMatte, runPainting, runSeeThrough } from './comfy/index.ts';
import { coreCfg, DEFAULT_GROW_PX, runForeground } from './plate.ts';
import { loadEarlyConfig, loadPaintConfig } from './config.ts';
import { PartsError, type Problem } from './errors.ts';
import type { CliArguments } from './cli-arguments.ts';
import { EXIT_OK, printRefusal, usage } from './cli-output.ts';

export function comfyCommands(parsing: CliArguments, readHost: () => string | undefined) {
  const { TAKES, takesValued, notTaken } = parsing;

  /** Parse `--flag value` pairs and bare `--switch`es, as the command's {@link TAKES} row names them; a string is a usage error. */
  function comfyFlags(args: string[], command: 'comfy seethrough' | 'comfy paint' | 'comfy plate' | 'comfy matte'): { v: Map<string, string>; on: Set<string> } | string {
    const switches: readonly string[] = TAKES[command].switches;
    const v = new Map<string, string>();
    const on = new Set<string>();
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (switches.includes(flag)) {
        if (on.has(flag)) return `${flag} is given twice`;
        on.add(flag);
        continue;
      }
      if (!takesValued(command, flag)) return notTaken(command, flag);
      const value = args[i + 1];
      if (value === undefined) return `${flag} needs a value`;
      if (v.has(flag)) return `${flag} is given twice`;
      v.set(flag, value);
      i++;
    }
    return { v, on };
  }

  /** The resolved flag or fallback must be an integer at or above `min`; a string is a usage error. */
  function intFlag(v: Map<string, string>, flag: string, fallback: number, min: number, fallbackSource = flag): number | string {
    const raw = v.get(flag);
    const n = raw === undefined ? fallback : Number(raw);
    return Number.isInteger(n) && n >= min ? n : `${raw === undefined ? fallbackSource : flag} ${raw ?? fallback} is not an integer of at least ${min}`;
  }

  /** A seconds flag above 0, or its stated default. */
  function secondsFlag(v: Map<string, string>, flag: string, fallback: number): number | string {
    const raw = v.get(flag);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : `${flag} ${raw} is not a number of seconds above 0`;
  }

  /** Flags `comfy plate --mode foreground` does not take: it runs no box and no model. */
  const PLATE_BOX_FLAGS = ['--graph', '--model', '--checkpoint-sha256', '--seed', '--grow', '--steps', '--cfg', '--prompt', '--negative', '--host', '--wait', '--timeout', '--poll'];

  async function cmdComfyPlate(v: Map<string, string>, on: Set<string> = new Set()): Promise<number> {
    const mode = v.get('--mode');
    if (mode !== 'background' && mode !== 'foreground' && mode !== 'occluder') return usage(`comfy plate needs --mode background, foreground or occluder${mode === undefined ? '' : `; got "${mode}"`}`);
    // Issue #1230: the occluder mode reads its mask from --occluder and nothing else; the other modes never read one.
    if (mode === 'occluder' && v.has('--mask-from')) return usage('comfy plate --mode occluder reads its mask from --occluder; --mask-from is for --mode background or foreground');
    if (mode === 'occluder' && !v.has('--occluder')) return usage('comfy plate --mode occluder needs --occluder <rgba png>');
    if (mode !== 'occluder') for (const x of ['--occluder', '--holes']) if (v.has(x) || on.has(x)) return usage(`${x} is for --mode occluder`);
    const painting = v.get('--painting');
    if (painting === undefined) return usage('comfy plate needs --painting <png>');
    const out = v.get('--out');
    if (out === undefined) return usage('comfy plate needs --out <dir>');
    try {
      if (mode === 'foreground') {
        const extra = PLATE_BOX_FLAGS.filter((x) => v.has(x));
        if (extra.length > 0) return usage(`comfy plate --mode foreground runs no box and no model; ${extra.join(', ')} ${extra.length === 1 ? 'is' : 'are'} for --mode background`);
        console.log(`rig-parts comfy plate: foreground ${painting} -> ${out}`);
        const r = runForeground({ painting, maskFrom: v.get('--mask-from'), out });
        console.log(`  mask from ${r.mask.source} ${r.mask.from}; no box, no model (graph ${r.graph})`);
        console.log(`  wrote ${join(out, r.output.path)} (sha256 ${r.output.sha256}), ${r.mask.path} and receipt.json`);
        return EXIT_OK;
      }
      const graph = v.get('--graph') ?? 'lama';
      if (graph !== 'lama' && graph !== 'core') return usage(`--graph ${graph} is not lama or core`);
      const wait = secondsFlag(v, '--wait', 1800);
      const timeout = secondsFlag(v, '--timeout', 3600);
      const poll = secondsFlag(v, '--poll', 3);
      for (const x of [wait, timeout, poll]) if (typeof x === 'string') return usage(x);
      const seed = intFlag(v, '--seed', 0, 0);
      const grow = intFlag(v, '--grow', DEFAULT_GROW_PX, 0);
      const steps = intFlag(v, '--steps', 30, 1);
      for (const x of [seed, grow, steps]) if (typeof x === 'string') return usage(x);
      if (graph === 'lama') for (const x of ['--steps', '--prompt', '--negative']) if (v.has(x)) return usage(`${x} is for --graph core; the lama graph takes no prompt and no steps`);
      const cfg = coreCfg(v.get('--cfg'), graph);
      console.log(`rig-parts comfy plate: ${mode} (${graph}) ${painting} -> ${out}`);
      // Every local refusal (no source mask, the checksum, the grid) comes before the host is resolved.
      const r = await runBackground(
        () => new ComfyClient(resolveHost(v.get('--host'), readHost()), { poll: poll as number, request: 30, wait: wait as number }),
        { mode, painting, maskFrom: v.get('--mask-from'), ...(mode === 'occluder' ? { occluder: v.get('--occluder'), holes: on.has('--holes') } : {}), out, graph, model: v.get('--model'), checkpointSha256: v.get('--checkpoint-sha256'), seed: seed as number, growPx: grow as number, steps: steps as number, ...(v.has('--cfg') ? { cfg } : {}), prompt: v.get('--prompt'), negative: v.get('--negative'), wait: wait as number, timeout: timeout as number },
        (l) => console.log(l),
      );
      console.log(`  wrote ${join(out, r.output.path)} (sha256 ${r.output.sha256}), ${r.mask.path} and receipt.json; model ${r.model?.name} (checkpoint sha256 declared), GPU ${r.gpu}`);
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  async function cmdComfyMatte(v: Map<string, string>): Promise<number> {
    const painting = v.get('--painting');
    const out = v.get('--out');
    if (painting === undefined || out === undefined) return usage('comfy matte needs --painting <png> and --out <dir>');
    const resolution = intFlag(v, '--resolution', 1024, 64);
    const threshold = intFlag(v, '--threshold', 10, 0);
    const wait = secondsFlag(v, '--wait', 1800);
    const timeout = secondsFlag(v, '--timeout', 3600);
    const poll = secondsFlag(v, '--poll', 3);
    for (const n of [resolution, threshold, wait, timeout, poll]) if (typeof n === 'string') return usage(n);
    try {
      const receipt = await runMatte(
        () => new ComfyClient(resolveHost(v.get('--host'), readHost()), { poll: poll as number, request: 30, wait: wait as number }),
        { painting, out, node: v.get('--node'), model: v.get('--model'), checkpointSha256: v.get('--checkpoint-sha256'), resolution: resolution as number, threshold: threshold as number, wait: wait as number, timeout: timeout as number },
        line => console.log(line),
      );
      console.log(`  wrote model-mask.png, mask.png and receipt.json; mask sha256 ${receipt.output.sha256}; checkpoint sha256 declared`);
      return EXIT_OK;
    } catch (err) { return printRefusal(err); }
  }

  async function cmdComfy(args: string[]): Promise<number> {
    const [sub, ...rest] = args;
    if (sub !== 'seethrough' && sub !== 'paint' && sub !== 'plate' && sub !== 'matte') return usage(`comfy takes seethrough, paint, plate or matte; got ${sub === undefined ? 'nothing' : `"${sub}"`}`);
    const f = comfyFlags(rest, `comfy ${sub}`);
    if (typeof f === 'string') return usage(f);
    if (sub === 'plate') return cmdComfyPlate(f.v, f.on);
    if (sub === 'matte') return cmdComfyMatte(f.v);
    const { v, on } = f;
    if (on.has('--offload') && on.has('--no-offload')) return usage('--offload and --no-offload cannot be combined');
    const wait = secondsFlag(v, '--wait', 1800);
    const timeout = secondsFlag(v, '--timeout', 3600);
    const poll = secondsFlag(v, '--poll', 3);
    for (const x of [wait, timeout, poll]) if (typeof x === 'string') return usage(x);
    const out = v.get('--out');
    if (out === undefined) return usage(`comfy ${sub} needs --out <dir>`);
    const configPath = v.get('--config');
    if (sub === 'paint' && configPath === undefined) return usage('comfy paint needs --config <config.json>');
    try {
      // The config is a local file, so it is answered before any host is: a
      // config comfy paint cannot paint from is refused with no box named.
      const paint = sub === 'paint' ? loadPaintConfig(configPath as string) : null;
      const cfg = paint === null ? null : paint.config;
      const early = sub === 'seethrough' && configPath !== undefined ? loadEarlyConfig(configPath, 'layers') : undefined;
      const depthConfig = early?.depth;
      const depthRun = v.get('--depth-run');
      if (sub === 'seethrough' && depthConfig !== undefined && depthRun !== 'full' && depthRun !== 'head') return usage('active config.depth requires --depth-run <full|head>; the source run is not inferred');
      if (sub === 'seethrough' && depthConfig === undefined && depthRun !== undefined) return usage('--depth-run requires --config with an explicit depth block');
      if (sub === 'seethrough') {
        const image = v.get('--image');
        if (image === undefined) return usage('comfy seethrough needs --image <png>');
        const resolution = intFlag(v, '--resolution', early?.seethrough.resolution ?? 1024, 64, 'config.seethrough.resolution');
        const steps = v.has('--steps') || early === undefined ? intFlag(v, '--steps', 30, 1) : early.seethrough.steps;
        const seed = v.has('--seed') || early === undefined ? intFlag(v, '--seed', 42, 0) : early.seethrough.seed;
        for (const x of [resolution, steps, seed]) if (typeof x === 'string') return usage(x);
        const prefix = v.get('--prefix') ?? 'spine_parts';
        if (!/^[A-Za-z0-9_-]+$/.test(prefix)) return usage(`--prefix ${prefix} is not letters, digits, "_" and "-"`);
        const cliOffload = on.has('--offload') || on.has('--no-offload');
        if (early !== undefined) {
          const missing: Problem[] = [];
          if (!v.has('--steps') && early.seethrough.steps === undefined) {
            missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.steps', detail: 'is absent and required by comfy seethrough; set config.seethrough.steps or pass --steps <n>' });
          }
          if (!v.has('--seed') && early.seethrough.seed === undefined) {
            missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.seed', detail: 'is absent and required by comfy seethrough; set config.seethrough.seed or pass --seed <n>' });
          }
          if (!cliOffload && early.seethrough.offload === undefined) {
            missing.push({ code: 'CONFIG_FIELD_PRESENT', object: 'config.seethrough.offload', detail: 'is absent and required by comfy seethrough; set config.seethrough.offload or pass --offload or --no-offload' });
          }
          if (missing.length > 0) throw new PartsError(missing);
        }
        const offload = on.has('--offload') ? true : on.has('--no-offload') ? false : (early?.seethrough.offload ?? false);
        const host = resolveHost(v.get('--host'), readHost());
        const client = new ComfyClient(host, { poll: poll as number, request: 30, wait: wait as number });
        const run = {
          image,
          out,
          prefix,
          resolution: resolution as number,
          steps: steps as number,
          seed: seed as number,
          offload,
          lama: on.has('--lama'),
          quant: on.has('--nf4') ? ('nf4' as const) : ('none' as const),
          wait: wait as number,
          timeout: timeout as number,
          ...(depthConfig === undefined ? {} : { depth: { config: depthConfig, run: depthRun as 'full' | 'head', base: dirname(resolve(configPath as string)) } }),
        };
        console.log(`rig-parts comfy seethrough: ${image} -> ${out}`);
        const source = (key: 'resolution' | 'steps' | 'seed' | 'offload'): string => {
          if (v.has(`--${key}`) || (key === 'offload' && cliOffload)) return 'cli';
          if (early !== undefined && Object.hasOwn(early.seethrough, key) && early.seethrough[key] !== undefined) return `config.seethrough.${key}`;
          return 'default';
        };
        console.log(`  resolution ${run.resolution} (source=${source('resolution')}), steps ${run.steps} (source=${source('steps')}), seed ${run.seed} (source=${source('seed')}), offload ${run.offload} (source=${source('offload')}); lama ${run.lama}, quant ${run.quant}; wait <= ${run.wait} s, timeout ${run.timeout} s`);
        if (early === undefined) console.log('  no config loaded; give --config <config.json> to use config.seethrough settings; explicit CLI flags override them');
        const r = await runSeeThrough(client, run, (l) => console.log(l));
        console.log(`  ${r.layers.length} layer(s) on a ${r.canvas[0]}x${r.canvas[1]} canvas, read back green by the layer reader: ${r.layers.join(', ')}`);
        console.log(`  wrote ${join(out, 'layers.json')}, meta.json, parts/ (${r.layers.length} PNG) and previews/ (${r.previews.length} PNG); GPU job ended`);
        return EXIT_OK;
      }
      const host = resolveHost(v.get('--host'), readHost());
      const client = new ComfyClient(host, { poll: poll as number, request: 30, wait: wait as number });
      if (cfg === null) return usage('comfy paint needs --config <config.json>');
      const seeds = intFlag(v, '--seeds', 1, 1);
      if (typeof seeds === 'string') return usage(seeds);
      const seed0 = intFlag(v, '--seed0', cfg.generation.seed, 0);
      if (typeof seed0 === 'string') return usage(seed0);
      console.log(`rig-parts comfy paint: ${cfg.key} -> ${out}`);
      console.log(`  ${seeds} seed(s) from ${seed0}${v.has('--seed0') ? '' : ' (generation.seed)'}; wait <= ${wait} s per seed, timeout ${timeout} s`);
      const done = await runPainting(client, { config: cfg, pose: paint === null ? null : paint.pose, out, seeds, seed0, wait: wait as number, timeout: timeout as number }, (l) => console.log(l));
      console.log(`  wrote ${done.length} painting(s): ${done.map((d) => `${d.file} ${d.size[0]}x${d.size[1]} in ${d.elapsed.toFixed(1)} s`).join(', ')}; GPU job(s) ended`);
      return EXIT_OK;
    } catch (err) {
      return printRefusal(err);
    }
  }

  return { cmdComfy };
}
