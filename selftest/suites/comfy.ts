import { PartsError } from '../../src/errors.ts';
import { coreGridTransform, cropCoreGrid, growMask, isCoreGridTransform, maskImage, pasteInside, prepareCoreGrid } from '../../src/plate.ts';
import { newRaster } from '../../src/raster/types.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fakePainting } from '../../fixtures/fakecomfy.ts';
import { CANVAS, WRAPPER_LAYERS } from '../../fixtures/synthetic.ts';
import type { Generation } from '../../src/config.ts';
import { buildPrompts, UPSCALE_MODEL, UPSCALE_THEN } from '../../src/graphs.ts';
import { type LayerSet, readWrapperLayers } from '../../src/layers.ts';
import { matteMask } from '../../src/matte.ts';
import { decodePngBytes, encodePngBytes } from '../../src/raster/index.ts';
import { prepareSeeThroughInput } from '../../src/seethrough-transform.ts';
import { renderSkeleton, SKELETONS } from '../../src/skeleton.ts';
import { runPlateChecks } from '../../tools/check_plate.ts';
import { runSeeThroughTransformChecks } from '../../tools/check_seethrough_transform.ts';
import { runVisibilityChecks } from '../../tools/check_visibility.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type ReadOr = (path: string) => string;
type TreeDiff = (a: string, b: string, normalise?: (bytes: Buffer, file: string) => Buffer) => string[];

interface HarnessResult {
  status: number;
  out: string;
  paths: string[];
  uploads: string[];
  prompts: number;
  fronts?: number;
}

/**
 * Where two harness paint scenarios' outputs differ: every file under each
 * scenario's --out, byte for byte, and the graph each sent the box. The one
 * value set aside is a meta's `elapsed_s`, which the clock writes and no
 * config can hold still. Empty means byte-identical.
 */
function paintRunDiff(dir: string, a: string, b: string, treeDiff: TreeDiff, readOr: ReadOr): string[] {
  const clockless = (bytes: Buffer, file: string): Buffer => (file.endsWith('_meta.json') ? Buffer.from(bytes.toString('utf8').replace(/"elapsed_s": [0-9.]+/, '"elapsed_s": <clock>')) : bytes);
  const out = treeDiff(join(dir, a), join(dir, b), clockless);
  const ga = readOr(join(dir, `${a}.prompts.json`));
  const gb = readOr(join(dir, `${b}.prompts.json`));
  if (ga === '' || ga !== gb) out.push(`the graph sent: ${ga === '' ? `${a} sent none` : 'differs'}`);
  return out;
}

function runComfySuite(
  ROOT: string,
  failLine: (out: string, code: string) => string | null,
  readJsonFile: (path: string) => Record<string, unknown> | null,
  runCli: (args: string[]) => { status: number; out: string },
  readOr: ReadOr,
  treeDiff: TreeDiff,
): number {
  section('comfy: the adapter against a fake ComfyUI on 127.0.0.1');
  const { say, bad } = counter();
  const matteRaw = { width: 3, height: 1, data: Uint8ClampedArray.of(127, 127, 127, 255, 128, 128, 128, 255, 0, 0, 0, 255) };
  const matte = matteMask(matteRaw, 3, 1, 127, null);
  say('CY1865_MATTE_RGBA',
    matte.width === 3 && matte.height === 1 && matte.data.join(',') === '0,0,0,255,255,255,255,255,0,0,0,255',
    `got ${matte.width}x${matte.height}: ${matte.data.join(',')}`,
    'Only 128 exceeds 127. Both black pixels and the white pixel are opaque.');
  const matteInvalid = { ...matteRaw, data: matteRaw.data.slice() };
  matteInvalid.data[7] = 254;
  matteInvalid.data[9] = 1;
  const matteRefusals = [[matteInvalid, 2, 127], [matteInvalid, 3, 254], [matteRaw, 3, 128]] as const;
  const matteProblems = matteRefusals.map(([raw, width, threshold]) => {
    try { matteMask(raw, width, 1, threshold, null); }
    catch (err) {
      if (err instanceof PartsError && err.problems.length === 1) return err.problems[0];
      throw err;
    }
    return undefined;
  });
  say('CY1865_MATTE_REFUSAL_ORDER',
    matteProblems[0]?.code === 'MATTE_GRID' &&
      matteProblems[1]?.code === 'MATTE_VALUES' &&
      matteProblems[1].detail === 'pixel 1 is not opaque grayscale; MaskToImage output is required' &&
      matteProblems[2]?.code === 'MATTE_EMPTY',
    `got ${JSON.stringify(matteProblems)}`,
    'Grid mismatch precedes pixel validation. The first bad alpha precedes the later color error and the empty-mask check.');
  const growInput = Uint8Array.of(
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 1,
    255, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
  );
  const grown = growMask({ width: 5, height: 4, inside: growInput }, 1);
  const growBytes = grown.inside.join('');
  say('CY1849_GROW_MASK', growBytes === '00011000110001100000', `got ${growBytes}`,
    'The right-edge seed fills the six pixels in its clipped square. Every other pixel stays clear, including the left-edge byte with value 255.');
  const maskPixels = maskImage({ width: 4, height: 1, inside: Uint8Array.of(0, 1, 2, 255) }).data.join(',');
  say('CY_MASK_IMAGE_EXACT_BINARY_OPAQUE_1870PIXELS', maskPixels === '0,0,0,255,255,255,255,255,0,0,0,255,0,0,0,255',
    `got ${maskPixels}`, 'Only mask byte 1 makes a white pixel. Zero and the planted nonbinary bytes are black, with opaque alpha everywhere.');
  const painting = newRaster(3, 1);
  painting.data.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const patch = newRaster(3, 1);
  patch.data.set([31, 41, 51, 61, 71, 81, 91, 101, 111, 121, 131, 141]);
  const pasted = pasteInside(painting, patch, { width: 3, height: 1, inside: Uint8Array.of(1, 255, 1) }).data.join(',');
  say('CY_PASTE_INSIDE_OPAQUE_WITH_SOURCE_RGB_1870PIXELS', pasted === '31,41,51,255,5,6,7,8,111,121,131,255',
    `got ${pasted}`, 'Two selected pixels get their own distinct RGB and opaque alpha. The planted nonbinary mask byte retains the painting RGBA.');
  const grid = coreGridTransform(3, 5);
  const inheritedPad = Object.setPrototypeOf([, 0], [0]);
  const rejected = (run: () => unknown): boolean => {
    try { run(); } catch (err) { return err instanceof PartsError && err.problems[0]?.code === 'PLATE_MASK_GRID'; }
    return false;
  };
  const gridCases = [
    isCoreGridTransform(grid, 3, 5),
    !isCoreGridTransform({ ...grid, pad: inheritedPad }, 3, 5),
    !isCoreGridTransform({ ...grid, source: [0, 5], padded: [0, 8] }, 0, 5),
    rejected(() => coreGridTransform(NaN, 8)),
    rejected(() => prepareCoreGrid(newRaster(0, 8), { width: 0, height: 8, inside: new Uint8Array() })),
    rejected(() => prepareCoreGrid({ ...newRaster(1, 1), width: 8, height: 8 }, { width: 8, height: 8, inside: new Uint8Array(64) })),
    rejected(() => prepareCoreGrid(newRaster(8, 8), { width: 8, height: 8, inside: new Uint8Array(1) })),
    grid !== undefined && rejected(() => cropCoreGrid(newRaster(8, 8), { ...grid, pad: [Number.NaN as 0, 0] })),
  ];
  say('CY1819_CORE_GRID', gridCases.every(Boolean), `grid controls: ${gridCases.join(', ')}`,
    'An off-grid painting pads to a complete RGBA grid. Even the on-grid shortcut needs complete buffers and the crop needs explicit zero offsets.');
  const dir = temp('comfy');
  try {
    runVisibilityChecks(join(dir, 'visibility-controls'), say);

    const depthProbe = spawnSync(process.execPath, [join(ROOT, 'tools/check_depthsheets.ts'), '--adapter-probe', join(dir, 'depth-probe')], { cwd: ROOT, encoding: 'utf8' });
    say('CY_DEPTH_FETCH_AND_MISSING_FILE_PLANT', depthProbe.status === 0, `exit ${depthProbe.status}; ${depthProbe.stdout} ${depthProbe.stderr}`, 'API and CLI default to visibility records with valid writer depth; missing or undeclared depth falls back to art only and records the same warning in the console and meta.json; active depth still refuses missing files');

    const h = spawnSync('bun', [join(ROOT, 'fixtures', 'comfyharness.ts'), dir], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
    let parsed: { image: string; platePainting: string; results: Record<string, HarnessResult> } | null = null;
    try {
      parsed = JSON.parse((h.stdout ?? '').trim().split('\n').pop() ?? '');
    } catch {
      parsed = null;
    }
    if (parsed === null) {
      say('CF00_THE_HARNESS_RAN', false, `exit ${h.status}; ${(h.stdout ?? '').slice(-400)} ${(h.stderr ?? '').slice(-400)}`, 'the scenarios run in a child process that serves the fake box');
      return bad();
    }
    const R = parsed.results;
    const fail = (r: HarnessResult | undefined, code: string): string | null => (r === undefined ? null : failLine(r.out, code));
    const nothingSent = (r: HarnessResult | undefined): boolean => r !== undefined && r.uploads.length === 0 && r.prompts === 0;
    const leftovers = (name: string): string[] => readdirSync(dir).filter((f) => f === name || f.startsWith(`.${name}.partial`));

    const ok = R['st-ok'];
    const out = join(dir, 'st-ok');
    const meta = readJsonFile(join(out, 'meta.json'));
    let set: LayerSet | null = null;
    try {
      set = readWrapperLayers(out);
    } catch {
      set = null;
    }
    const prompts = JSON.parse(readFileSync(join(dir, 'st-ok.prompts.json'), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
    const g = prompts[0];
    const uploaded = ok.uploads.length === 1 ? readFileSync(join(dir, 'st-ok.uploads', ok.uploads[0])) : null;
    const input = readFileSync(parsed.image);
    const preparedInput = encodePngBytes(prepareSeeThroughInput(decodePngBytes(input, 'fixture'), 512, 'rgba-zero').image);
    const layersRight =
      set !== null &&
      set.layers.map((l) => l.name).sort().join('|') === WRAPPER_LAYERS.map((l) => l.name).sort().join('|') &&
      set.layers.every((l) => l.opaquePx === (WRAPPER_LAYERS.find((w) => w.name === l.name)?.painted ?? -1) * (512 / CANVAS.w) ** 2);
    const graphRight =
      g !== undefined &&
      JSON.stringify(g['10']?.inputs) === '{"image":["1",0],"alpha":["1",1]}' &&
      JSON.stringify(g['3'].inputs.image) === '["10",0]' &&
      g['3'].inputs.seed === 7 &&
      g['3'].inputs.resolution === 512 &&
      g['3'].inputs.num_inference_steps === 3 &&
      g['2'].inputs.group_offload === true &&
      g['6'].inputs.use_lama === false &&
      g['7'].inputs.filename_prefix === meta?.prefix &&
      (meta?.input_transform as Record<string, unknown> | undefined)?.pad_fill === 'rgba-zero' &&
      !JSON.stringify(g).includes('%');
    const written = ['layers.json', 'meta.json'].map((f) => readFileSync(join(out, f), 'utf8'));
    const hostFree = written.every((t) => !t.includes('127.0.0.1'));
    const previews = existsSync(join(out, 'previews')) ? readdirSync(join(out, 'previews')).length : 0;
    say(
      'CY01_A_GREEN_RUN_WRITES_THE_WRAPPER_FORM_THE_LAYER_READER_ACCEPTS',
      ok.status === 0 && layersRight && graphRight && uploaded !== null && uploaded.equals(preparedInput) && hostFree && previews === 2 && meta?.seed === 7 && leftovers('st-ok').length === 1,
      `exit ${ok.status}; ${set === null ? 'the layer reader refused the output' : `${set.layers.length} layers read back, opaque counts ${layersRight ? 'equal to the fixture' : 'DIFFER'}`}; ` +
        `graph seed/resolution/steps/offload/lama/prefix ${graphRight ? 'as passed' : 'WRONG'}; upload ${uploaded === null ? 'absent' : uploaded.equals(preparedInput) ? 'byte-identical to the prepared input' : 'differs'}; ${previews} preview(s); host in written files: ${hostFree ? 'no' : 'YES'}; routes ${[...new Set(ok.paths)].join(', ')}`,
      'the positive control: the refusals below are only worth something if a box that answers correctly yields a layer set the next stage reads',
    );

    // Issue #860: inspect the submitted graph AND the written metadata, not only stdout.
    for (const [name, resolution, steps, seed, offload, source] of [
      ['st-guide', 1024, 30, 42, false, 'default'],
      ['st-config', 1024, 30, 43, true, 'config'],
      ['st-mixed', 1024, 30, 0, true, 'mixed'],
      ['st-config-low', 64, 1, 0, false, 'config'],
      ['st-config1-cli64', 64, 1, 0, false, 'resolution-cli'],
      ['st-flags-low', 64, 1, 0, false, 'cli'],
      ['st-flags-high', 512, 3, 7, true, 'cli'],
    ] as const) {
      const r = R[name];
      const sent = JSON.parse(readFileSync(join(dir, `${name}.prompts.json`), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
      const m = readJsonFile(join(dir, name, 'meta.json'));
      const settings = { resolution, steps, seed, offload };
      const sourcesRight = Object.entries(settings).every(([key, value]) => {
        const from = source === 'mixed' ? (key === 'seed' ? 'cli' : 'config') : source === 'resolution-cli' ? (key === 'resolution' ? 'cli' : 'config') : source;
        return r.out.includes(`${key} ${value} (source=${from === 'config' ? `config.seethrough.${key}` : from})`);
      });
      const sentRight = sent.length === 1 && sent[0]['3'].inputs.resolution === resolution && sent[0]['3'].inputs.num_inference_steps === steps && sent[0]['3'].inputs.seed === seed && sent[0]['5'].inputs.seed === seed && sent[0]['4'].inputs.group_offload === offload && sent[0]['2'].inputs.group_offload === offload;
      say(
        'CY15_SEETHROUGH_SETTINGS_REACH_THE_GRAPH_AND_META_WITH_THEIR_SOURCES',
        r.status === 0 && sentRight && Object.entries(settings).every(([key, value]) => m?.[key] === value) && sourcesRight && (name !== 'st-guide' || r.out.includes('--config <config.json> to use config.seethrough settings')),
        `${name}: exit ${r.status}; expected ${JSON.stringify(settings)} from ${source}; graph ${JSON.stringify(sent[0]?.['3'].inputs)}, offload ${JSON.stringify(sent[0]?.['2'].inputs.group_offload)}; meta ${JSON.stringify(m)}; output ${JSON.stringify(r.out.trim().slice(0, 650))}`,
        'flags win over config in both numeric directions, including zero seed and false offload; unchanged guide commands explicitly name default values and the config route',
      );
    }
    for (const [name, message] of [
      ['st-conflicting-offload', '--offload and --no-offload cannot be combined'],
      ['st-invalid-config', 'CONFIG_FIELD_TYPE: config.seethrough.seed'],
      ['st-invalid-seed', '--seed -1 is not an integer of at least 0'],
    ]) {
      const r = R[name];
      say(
        'CY16_SEETHROUGH_INVALID_SETTINGS_REFUSE_BEFORE_CONTACTING_THE_BOX',
        r.status !== 0 && r.out.includes(message) && r.paths.length === 0 && nothingSent(r) && leftovers(name).length === 0,
        `${name}: exit ${r.status}; requests ${r.paths.length}; ${JSON.stringify(r.out.trim())}`,
        'conflicting booleans and invalid CLI/config seeds cannot silently fall back or submit a graph',
      );
    }

    const noSteps = R['st-config-no-steps'];
    const noStepsFail = fail(noSteps, 'CONFIG_FIELD_PRESENT: config.seethrough.steps');
    const noStepsFails = (noSteps?.out ?? '').split('\n').filter((l) => l.startsWith('  FAIL  '));
    const authoredMissing = R['st-config-authored-missing'];
    const authoredFails = (authoredMissing?.out ?? '').split('\n').filter((l) => l.startsWith('  FAIL  '));
    say(
      'CY1672A_SEETHROUGH_CONFIG_OMITTING_RUN_SETTINGS_WITHOUT_FLAGS_REFUSES_BY_NAME_BEFORE_ANY_REQUEST',
      noSteps?.status === 1 &&
        noStepsFail !== null &&
        noStepsFail.includes('--steps') &&
        noStepsFails.length === 1 &&
        noSteps.paths.length === 0 &&
        nothingSent(noSteps) &&
        leftovers('st-config-no-steps').length === 0 &&
        authoredMissing?.status === 1 &&
        authoredFails.length === 3 &&
        authoredFails[0]?.includes('CONFIG_FIELD_PRESENT: config.seethrough.steps') === true &&
        authoredFails[0]?.includes('--steps') === true &&
        authoredFails[1]?.includes('CONFIG_FIELD_PRESENT: config.seethrough.seed') === true &&
        authoredFails[1]?.includes('--seed') === true &&
        authoredFails[2]?.includes('CONFIG_FIELD_PRESENT: config.seethrough.offload') === true &&
        authoredFails[2]?.includes('--offload') === true &&
        authoredFails[2]?.includes('--no-offload') === true &&
        authoredMissing.paths.length === 0 &&
        nothingSent(authoredMissing) &&
        leftovers('st-config-authored-missing').length === 0,
      `no steps -> exit ${String(noSteps?.status)}, ${noStepsFails.length} FAIL (${JSON.stringify(noStepsFail ?? '')}), requests ${String(noSteps?.paths.length)}; authored (resolution only) -> exit ${String(authoredMissing?.status)}, ${authoredFails.length} FAIL(s), requests ${String(authoredMissing?.paths.length)}`,
      'issue #1672: comfy seethrough --config refuses omitted steps, seed and offload when no CLI flag supplies them, collecting all problems and sending no request',
    );

    const noStepsCli = R['st-config-no-steps-cli'];
    const noStepsCliSent = JSON.parse(readFileSync(join(dir, 'st-config-no-steps-cli.prompts.json'), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
    const noStepsCliMeta = readJsonFile(join(dir, 'st-config-no-steps-cli', 'meta.json'));
    const authoredCli = R['st-config-authored-cli'];
    const authoredCliSent = JSON.parse(readFileSync(join(dir, 'st-config-authored-cli.prompts.json'), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
    const authoredCliMeta = readJsonFile(join(dir, 'st-config-authored-cli', 'meta.json'));
    const expected1672 = { resolution: 512, steps: 3, seed: 7, offload: true };
    const graphMatches1672 = (sent: Array<Record<string, { inputs: Record<string, unknown> }>>, m: Record<string, unknown> | null): boolean =>
      sent.length === 1 &&
      sent[0]['3'].inputs.resolution === expected1672.resolution &&
      sent[0]['3'].inputs.num_inference_steps === expected1672.steps &&
      sent[0]['3'].inputs.seed === expected1672.seed &&
      sent[0]['5'].inputs.seed === expected1672.seed &&
      sent[0]['2'].inputs.group_offload === expected1672.offload &&
      sent[0]['4'].inputs.group_offload === expected1672.offload &&
      Object.entries(expected1672).every(([k, v]) => m?.[k] === v);
    say(
      'CY1672B_SEETHROUGH_CLI_FLAGS_SUPPLY_OMITTED_CONFIG_FIELDS_AND_RECORD_CLI_AS_SOURCE',
      noStepsCli?.status === 0 &&
        graphMatches1672(noStepsCliSent, noStepsCliMeta) &&
        noStepsCli.out.includes('resolution 512 (source=config.seethrough.resolution), steps 3 (source=cli), seed 7 (source=config.seethrough.seed), offload true (source=config.seethrough.offload)') &&
        !noStepsCli.out.includes('config.seethrough.steps') &&
        authoredCli?.status === 0 &&
        graphMatches1672(authoredCliSent, authoredCliMeta) &&
        authoredCli.out.includes('resolution 512 (source=config.seethrough.resolution), steps 3 (source=cli), seed 7 (source=cli), offload true (source=cli)') &&
        ['steps', 'seed', 'offload'].every((k) => !authoredCli.out.includes(`config.seethrough.${k}`)),
      `no-steps + --steps 3 -> exit ${String(noStepsCli?.status)}, steps source=cli; authored + --steps/--seed/--offload -> exit ${String(authoredCli?.status)}, all three source=cli`,
      'issue #1672: when CLI flags supply fields omitted from config.seethrough, the run succeeds and never labels an omitted field config.seethrough.<key>',
    );

    for (const [name, field, value] of [
      ['st-config1', 'config.seethrough.resolution', 1],
      ['st-config63', 'config.seethrough.resolution', 63],
      ['st-cli-resolution1', '--resolution', 1],
    ] as const) {
      const r = R[name];
      say(
        'CY17_SEETHROUGH_RESOLVED_RESOLUTION_ENFORCES_THE_ADAPTER_FLOOR',
        r.status === 2 && r.out.includes(`${field} ${value} is not an integer of at least 64`) && r.paths.length === 0 && nothingSent(r) && leftovers(name).length === 0,
        `${name}: exit ${r.status}; requests ${r.paths.length}; prompts ${r.prompts}; output ${JSON.stringify(r.out.trim())}`,
        'config resolution 1 and 63 are valid canvas declarations but cannot reach the adapter host; explicit CLI 64 may override them after config validation',
      );
    }

    const busy = R['st-busy'], stBehind = R['st-behind'];
    const stBehindLine = fail(stBehind, 'COMFY_QUEUE_BEHIND');
    const stFronts = Object.entries(R).filter(([n]) => n.startsWith('st-')).reduce((a, [, r]) => a + (r.fronts ?? 0), 0);
    const noQueueControl = (r: HarnessResult | undefined): boolean => r !== undefined && !r.paths.some((p) => p.includes('/interrupt') || p.startsWith('POST /queue'));
    say(
      'CY02_SEETHROUGH_APPENDS_BEHIND_OTHER_JOBS_AND_REFUSES_A_LONG_WAIT_WITH_ITS_QUEUE_PLACE',
      busy?.status === 0 && existsSync(join(dir, 'st-busy', 'layers.json')) &&
        stBehind?.status === 1 && stBehindLine !== null && /place 2 of 2 pending with 2 job\(s\) ahead/.test(stBehindLine) && stBehind.prompts === 1 && leftovers('st-behind').length === 0 &&
        stFronts === 0 && noQueueControl(busy) && noQueueControl(stBehind),
      `someone else running: exit ${busy?.status} (queued behind it); stuck behind two: exit ${stBehind?.status}, "${stBehindLine ?? 'no COMFY_QUEUE_BEHIND line'}"; /prompt bodies asking for the front: ${stFronts}; no POST /queue or /interrupt sent`,
      'issue #1189: comfy seethrough appends behind other jobs, never cuts in, never reorders or cancels; on a long wait it stops and names its place in the queue',
    );

    const empty = R['st-no-outputs'];
    say(
      'CY03_A_HISTORY_ENTRY_WITH_NO_OUTPUTS_IS_REFUSED_AND_NOTHING_IS_WRITTEN',
      empty.status === 1 && fail(empty, 'COMFY_HISTORY_OUTPUTS') !== null && leftovers('st-no-outputs').length === 0,
      `exit ${empty.status}; "${fail(empty, 'COMFY_HISTORY_OUTPUTS') ?? 'no COMFY_HISTORY_OUTPUTS line'}"; left on disk: ${leftovers('st-no-outputs').join(', ') || 'nothing'}`,
      'a job that finished and saved nothing is not a result, and an empty directory at --out would read as one',
    );

    const bare = R['st-no-seethrough'];
    const missing = (bare.out.match(/COMFY_NODE_PRESENT: graph node \d+ — is a (SeeThrough_\w+)/g) ?? []).length;
    say(
      'CY04_A_BOX_WITHOUT_THE_SEETHROUGH_NODES_IS_REFUSED_NAMING_EACH_CLASS_BEFORE_UPLOAD',
      bare.status === 1 && missing === 6 && nothingSent(bare),
      `exit ${bare.status}; ${missing} SeeThrough_* class(es) named missing (6 in the workflow); uploads ${bare.uploads.length}, prompts ${bare.prompts}`,
      'the wrapper not installed is the likeliest failure on a fresh box, and /object_info answers it before a GPU is touched',
    );

    const stale = R['st-stale'];
    say(
      'CY05_A_MANIFEST_FROM_ANOTHER_RUN_IS_REFUSED',
      stale.status === 1 && fail(stale, 'COMFY_MANIFEST_IS_THIS_RUN') !== null && leftovers('st-stale').length === 0,
      `exit ${stale.status}; "${fail(stale, 'COMFY_MANIFEST_IS_THIS_RUN') ?? 'no COMFY_MANIFEST_IS_THIS_RUN line'}"`,
      'seethrough_psd_info.log names the last manifest ANY run wrote; reading it without checking the prefix would hand back somebody else\'s layers',
    );

    const paint = R['paint-ok'];
    const pdir = join(dir, 'paint-ok');
    const pm = readJsonFile(join(pdir, 'painting_5_meta.json'));
    const pprompts = JSON.parse(readFileSync(join(dir, 'paint-ok.prompts.json'), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
    const skel = encodePngBytes(renderSkeleton('stand_clasp', 16, 24));
    const control = existsSync(join(pdir, 'control_stand_clasp.png')) ? new Uint8Array(readFileSync(join(pdir, 'control_stand_clasp.png'))) : null;
    const up = paint.uploads.length === 1 ? new Uint8Array(readFileSync(join(dir, 'paint-ok.uploads', paint.uploads[0]))) : null;
    const eq = (a: Uint8Array | null, b: Uint8Array): boolean => a !== null && a.length === b.length && a.every((v, i) => v === b[i]);
    const painted = [5, 6].every((s) => existsSync(join(pdir, `painting_${s}.png`)) && eq(new Uint8Array(readFileSync(join(pdir, `painting_${s}.png`))), encodePngBytes(fakePainting(32, 48))));
    const positive = typeof pm?.positive === 'string' ? pm.positive : '';
    const seeds = pprompts.map((q) => q['3']?.inputs.seed);
    say(
      'CY06_A_GREEN_PAINT_WRITES_EACH_SEED_WITH_ITS_VERBATIM_PROMPTS_AND_THE_SKELETON_IT_UPLOADED',
      paint.status === 0 &&
        painted &&
        eq(control, skel) &&
        eq(up, skel) &&
        JSON.stringify(seeds) === '[5,6]' &&
        positive.includes(SKELETONS.stand_clasp.words) &&
        !positive.includes('symmetrical composition') &&
        JSON.stringify(pm?.dropped) === '["symmetrical composition"]' &&
        (pm?.control as Record<string, unknown> | undefined)?.model === 'controlnet-openpose-sdxl-1.0.safetensors' &&
        pprompts[0]?.['6']?.inputs.text === positive,
      `exit ${paint.status}; painting_5/6 ${painted ? 'byte-identical to what the box saved' : 'missing or different'}; control_stand_clasp.png ${eq(control, skel) ? '= the rendered skeleton' : 'differs'}, upload ${eq(up, skel) ? '= it' : 'differs'}; KSampler seeds ${JSON.stringify(seeds)}; dropped ${JSON.stringify(pm?.dropped)}; meta positive ${pprompts[0]?.['6']?.inputs.text === positive ? '= the text sent' : 'differs from the text sent'}`,
      'the meta is the record of what produced the painting, so the prompt in it is the prompt that was sent, and the control image is the one that was uploaded',
    );
    const upscaleMatches = (m: Record<string, unknown> | null): boolean =>
      JSON.stringify(m?.upscale) === JSON.stringify({ model: UPSCALE_MODEL, then: UPSCALE_THEN });
    const secondMeta = readJsonFile(join(pdir, 'painting_6_meta.json'));
    say('CY698_PAINT_META_RECORDS_THE_GRAPH_UPSCALE_MODEL_AND_THEN_FACTOR',
      upscaleMatches(pm) && upscaleMatches(secondMeta) && pprompts.every((g) => g['12'].inputs.model_name === UPSCALE_MODEL && g['14'].inputs.scale_by === UPSCALE_THEN) &&
      !upscaleMatches({ ...pm, upscale: { model: UPSCALE_MODEL, then: UPSCALE_THEN + 1 } }) && !upscaleMatches({ ...pm, upscale: undefined }),
      `two seed meta files name ${JSON.stringify(pm?.upscale)}; graph model ${String(pprompts[0]?.['12']?.inputs.model_name)}, then ${String(pprompts[0]?.['14']?.inputs.scale_by)}; missing and changed factors refused by the control`,
      'issue #698: the metadata names the constants the sent graph actually used, and planting a missing or different factor breaks the comparison');


    const ckpt = R['paint-missing-ckpt'];
    say(
      'CY07_A_CHECKPOINT_THE_BOX_DOES_NOT_LIST_IS_REFUSED_BEFORE_UPLOAD',
      ckpt.status === 1 && (fail(ckpt, 'COMFY_CHOICE_PRESENT') ?? '').includes('not_on_the_box.safetensors') && nothingSent(ckpt) && !existsSync(join(dir, 'paint-missing-ckpt', 'painting_5.png')),
      `exit ${ckpt.status}; "${fail(ckpt, 'COMFY_CHOICE_PRESENT') ?? 'no COMFY_CHOICE_PRESENT line'}"; uploads ${ckpt.uploads.length}, prompts ${ckpt.prompts}`,
      'a model name the box does not have fails the job after the queue wait; /object_info names it before',
    );

    const gone = R['st-unreachable'];
    say(
      'CY08_A_BOX_THAT_DOES_NOT_ANSWER_IS_REFUSED_NAMING_THE_HOST',
      gone.status === 1 && (fail(gone, 'COMFY_REACHABLE') ?? '').includes('127.0.0.1') && !existsSync(join(dir, 'st-unreachable')),
      `exit ${gone.status}; "${fail(gone, 'COMFY_REACHABLE') ?? 'no COMFY_REACHABLE line'}"`,
      'an unreachable host is the first thing an agent with a wrong address meets, and the line has to say which address',
    );

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (k !== 'COMFY_HOST' && v !== undefined) env[k] = v;
    const nohost = spawnSync('bun', [join(ROOT, 'cli.ts'), 'comfy', 'seethrough', '--image', parsed.image, '--out', join(dir, 'nohost')], { cwd: ROOT, encoding: 'utf8', env });
    const nohostOut = `${nohost.stdout ?? ''}${nohost.stderr ?? ''}`;
    const emptyHost = spawnSync('bun', [join(ROOT, 'cli.ts'), 'comfy', 'paint', '--config', join(dir, 'paint.json'), '--out', join(dir, 'nohost2')], { cwd: ROOT, encoding: 'utf8', env: { ...env, COMFY_HOST: '' } });
    say(
      'CY09_NO_HOST_IS_REFUSED_BY_NAME_AND_THERE_IS_NO_DEFAULT',
      nohost.status === 1 && failLine(nohostOut, 'COMFY_HOST_GIVEN') !== null && emptyHost.status === 1 && failLine(`${emptyHost.stdout ?? ''}`, 'COMFY_HOST_GIVEN') !== null,
      `no --host, no COMFY_HOST -> exit ${nohost.status} "${failLine(nohostOut, 'COMFY_HOST_GIVEN') ?? nohostOut.slice(0, 200)}"; COMFY_HOST="" -> exit ${emptyHost.status}`,
      "the reference defaulted to one person's LAN address; a host is the user's, supplied at run time, and an empty one is not one",
    );

    // The early door: a config that holds only what exists before the painting.
    const only = R['paint-only'];
    const onlyGen = (readJsonFile(join(dir, 'paint_only.json')) as { generation: Generation }).generation;
    const onlySent = JSON.parse(readFileSync(join(dir, 'paint-only.prompts.json'), 'utf8')) as Array<Record<string, { inputs: Record<string, unknown> }>>;
    const onlyMeta = readJsonFile(join(dir, 'paint-only', 'painting_11_meta.json'));
    const sentText = onlySent[0]?.['6']?.inputs.text;
    const sentSeed = onlySent[0]?.['3']?.inputs.seed;
    say(
      'CY10_A_CONFIG_OF_ONLY_KEY_AND_GENERATION_REACHES_THE_BOX_WITH_ITS_PROMPT_AND_SEED',
      only.status === 0 &&
        onlySent.length === 1 &&
        sentSeed === onlyGen.seed &&
        sentText === buildPrompts(onlyGen).positive &&
        existsSync(join(dir, 'paint-only', 'painting_11.png')) &&
        onlyMeta?.key === 'paint_only' &&
        failLine(only.out, '') === null,
      `exit ${only.status}; ${onlySent.length} prompt(s) queued, KSampler seed ${JSON.stringify(sentSeed)} (generation.seed ${onlyGen.seed}), positive ${sentText === buildPrompts(onlyGen).positive ? '= buildPrompts(generation)' : 'DIFFERS from buildPrompts(generation)'}; meta key ${JSON.stringify(onlyMeta?.key)}${failLine(only.out, '') === null ? '' : `; "${failLine(only.out, '')}"`}`,
      'comfy paint runs before See-through and before the rig, so a config that holds only key and generation is what exists then; the full loader refused it with five CONFIG_FIELD_PRESENT lines before a painting was generated',
    );

    const rigOnly = runCli(['rig', '--config', join(dir, 'paint_only.json'), '--parts', dir, '--out', join(dir, 'paint_only_rig')]);
    const rigSections = ['config.assemble', 'config.bones', 'config.meshes', 'config.regions', 'config.motion'];
    const rigNamed = rigSections.filter((f) => rigOnly.out.includes(`FAIL  CONFIG_FIELD_PRESENT: ${f} `));
    say(
      'CY11_THE_SAME_CONFIG_IS_STILL_REFUSED_BY_RIG_NAMING_EACH_SECTION',
      rigOnly.status === 1 && rigNamed.length === rigSections.length && !existsSync(join(dir, 'paint_only_rig')),
      `rig --config paint_only.json -> exit ${rigOnly.status}; CONFIG_FIELD_PRESENT for ${rigNamed.length}/${rigSections.length} of ${rigSections.join(', ')}`,
      'the early door narrows what one step requires; it does not open the full loader, which still stands in front of rig',
    );

    const noGen = R['paint-no-generation'];
    const noGenLine = failLine(noGen.out, 'CONFIG_FIELD_PRESENT: config.generation');
    const noGenFails = noGen.out.split('\n').filter((l) => l.startsWith('  FAIL  ')).length;
    say(
      'CY12_COMFY_PAINT_ON_A_CONFIG_WITHOUT_GENERATION_IS_REFUSED_NAMING_IT_BEFORE_THE_BOX_IS_ASKED',
      noGen.status === 1 &&
        noGenLine !== null &&
        noGenLine.includes('checkpoint') &&
        noGenLine.includes('pose or control') &&
        noGenFails === 1 &&
        noGen.paths.length === 0 &&
        !existsSync(join(dir, 'paint-no-generation')),
      `exit ${noGen.status}; "${noGenLine ?? 'no CONFIG_FIELD_PRESENT line for config.generation'}"; ${noGenFails} FAIL line(s); requests to the box: ${noGen.paths.length}`,
      'generation is the one block this step paints from, so on this door it is required, and its absence names the fields it has to hold; seethrough and assemble are not asked for, because they do not exist yet',
    );

    // Issue #70, the paint door's half of "read by nothing": what paint-only
    // wrote, against the same config with records and annotations written into
    // it, with one real sampler value changed besides, and with the sampler's
    // four keys in another order.
    const pr = paintRunDiff(dir, 'paint-only', 'paint-records', treeDiff, readOr);
    const pp = paintRunDiff(dir, 'paint-only', 'paint-records-plant', treeDiff, readOr);
    const metaPlant = pp.find((d) => d.startsWith('painting_11_meta.json'));
    const leaked = ['four steps', 'a remark on one field', 'x-tried', 'x-seeds_tried', 'x-why', 'x-source', 'x-status'].filter((w) => readOr(join(dir, 'paint-records', 'painting_11_meta.json')).includes(w));
    say(
      'CY13_RECORDS_AND_ANNOTATIONS_IN_THE_CONFIG_LEAVE_THE_PAINTING_META_AND_GRAPH_BYTE_IDENTICAL_AND_ONE_SAMPLER_VALUE_DOES_NOT',
      R['paint-records']?.status === 0 && R['paint-records-plant']?.status === 0 && pr.length === 0 && leaked.length === 0 && metaPlant !== undefined && pp.some((d) => d.startsWith('the graph sent')),
      `paint_records.json (a note, a steps_note and an x- record in generation.sampler; x- records in a LoRA, in generation.control and in generation; x- records at the top level holding an object, a number, null and an array) -> exit ${R['paint-records']?.status}, against paint-only: ${pr.length === 0 ? 'every file and the graph sent byte-identical (elapsed_s, the clock, set aside)' : pr.join(' | ')}; words of the records found in its meta: ${leaked.join(', ') || 'none'}; planted, generation.sampler.cfg 6 -> 6.5 -> ${pp.length === 0 ? 'IDENTICAL, so the comparison sees nothing' : pp.join(' | ')}`,
      'issue #70: an x- record and an annotation are read by nothing, and the painting meta is an output; it once wrote generation.sampler whole, so whatever its author wrote beside the four fields reached the meta. The plant is the witness that the comparison reads the meta and the graph at all',
    );

    const po = paintRunDiff(dir, 'paint-only', 'paint-reordered', treeDiff, readOr);
    say(
      'CY14_A_SAMPLER_WRITTEN_IN_ANOTHER_KEY_ORDER_WRITES_THE_SAME_META',
      R['paint-reordered']?.status === 0 && po.length === 0,
      `generation.sampler written scheduler, sampler, cfg, steps -> exit ${R['paint-reordered']?.status}, against paint-only (steps, cfg, sampler, scheduler): ${po.length === 0 ? 'every file and the graph sent byte-identical (elapsed_s set aside)' : po.join(' | ')}`,
      'determinism is a contract: the meta names the sampler\'s fields in one order (resolvedSampler), not in the order its author happened to type them',
    );

    const pBusy = R['paint-busy'], pBehind = R['paint-behind'];
    const pBehindLine = fail(pBehind, 'COMFY_QUEUE_BEHIND');
    const paintFronts = Object.entries(R).filter(([n]) => n.startsWith('paint-')).reduce((a, [, r]) => a + (r.fronts ?? 0), 0);
    say(
      'CY18_PAINT_APPENDS_BEHIND_OTHER_JOBS_AND_REFUSES_A_LONG_WAIT_WITH_ITS_QUEUE_PLACE',
      pBusy?.status === 0 && existsSync(join(dir, 'paint-busy', 'painting_11.png')) &&
        pBehind?.status === 1 && pBehindLine !== null && /place 2 of 2 pending with 2 job\(s\) ahead/.test(pBehindLine) && pBehind.prompts === 1 && leftovers('paint-behind').length === 0 &&
        paintFronts === 0 && noQueueControl(pBusy) && noQueueControl(pBehind),
      `someone else running: exit ${pBusy?.status} (queued behind it); stuck behind two: exit ${pBehind?.status}, "${pBehindLine ?? 'no COMFY_QUEUE_BEHIND line'}"; /prompt bodies asking for the front: ${paintFronts}; no POST /queue or /interrupt sent`,
      'issue #1189: comfy paint appends behind other jobs, never cuts in, never reorders or cancels; on a long wait it stops and names its place in the queue',
    );

    // Issue #1183: the step-4 plate producer, on the same harness run.
    runPlateChecks(dir, parsed.platePainting, R, say);
    runSeeThroughTransformChecks(dir, say);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runComfySuite };
