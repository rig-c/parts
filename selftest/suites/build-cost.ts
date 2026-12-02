import { counter, section } from '../support.ts';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import {
  checkStage, REFERENCE_BUILD_ARGS, REFERENCE_BUILD_LABEL, RIGC_MODEL_DOCUMENT, rigStage,
} from '../../src/build.ts';
import { DEFAULT_PACK_MODE, GATE_PROFILE, packedBuildArgs, type RigcRunner } from '../../src/check.ts';
import { type AutoSpec, parseConfig } from '../../src/config.ts';
import { CONVEX } from '../../fixtures/contour.ts';
import { type AlphaMask, type MeshReductionInput, writeMeshQualityReport } from '@rig-c/core/mesh';
import {
  autoReductionInput, autoSource, type Reducer, reductionKey, type ReductionResult, reuseReductions,
  runReduction,
} from '../../src/automesh.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import {
  basisOf, cappedReducer, classify, costLine, countingRunner, countsCell, deadlineRunner, emptyCost, fromWire,
  geometryRow, pinnedExamplesCommit, rerunSection, STOPPED_CODE, toWire, verdictText,
} from '../../tools/auto_matrix.ts';
import { motionInput, runComparison } from '../../src/automotion.ts';
import { type PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { pad } from '../../src/raster/index.ts';
import { rigImages, rigParts } from '../../fixtures/rig.ts';
import { type AutoMeshReport, type MeshReport, PAD, rigJsonText } from '../../src/rig.ts';
import { resolveSegments } from '../../tools/real_compare.ts';
import type { BuildCostSuiteDependencies } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// build-cost (issue #135): what an automatic part costs the rig stage, and what was cut
// ---------------------------------------------------------------------------

interface CostCall {
  args: string[];
  /** The model document a green build wrote, read before the scratch was emptied; null otherwise. */
  model: string | null;
}

interface CostRun {
  e: PartsError | null;
  log: string[];
  calls: CostCall[];
  out: string;
  /** The fixture's parts directory, which `check` reads. */
  parts: string;
  /** Model documents of the extra builds `also` asked for, by label. */
  extra: Map<string, string | null>;
}

/**
 * The rig stage on the rig fixture through the installed rigc, every call
 * recorded with its arguments. `fake` answers a call in rigc's place (a
 * planted red gate); `also` names extra builds to run beside a call, of the
 * same staged rig, each into its own directory under the stage's scratch, so
 * their model documents can be set beside the stage's own.
 */
function costStage(
  { refusals, suiteRigc, writeRigFixture }: Pick<BuildCostSuiteDependencies, 'refusals' | 'suiteRigc' | 'writeRigFixture'>,
  dir: string,
  config: Record<string, unknown>,
  opts: { fake?: (n: number) => { status: number; out: string } | null; also?: (n: number, args: string[]) => Array<{ label: string; out: string[]; flags: string[] }>; reduce?: Reducer } = {},
): CostRun {
  const fx = writeRigFixture(dir, config);
  const rigc = suiteRigc();
  const calls: CostCall[] = [];
  const extra = new Map<string, string | null>();
  let builds = 0;
  const runner: RigcRunner = (args) => {
    const n = args[0] === 'build' ? builds++ : -1;
    const faked = n >= 0 ? (opts.fake?.(n) ?? null) : null;
    if (faked !== null) {
      calls.push({ args: [...args], model: null });
      return faked;
    }
    const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    let model: string | null = null;
    if (args[0] === 'build') {
      const out = args[args.indexOf('--out') + 1];
      const path = join(out, RIGC_MODEL_DOCUMENT);
      if (r.status === 0 && existsSync(path)) model = readFileSync(path, 'utf8');
      const scratch = dirname(out);
      for (const x of opts.also?.(n, [...args]) ?? []) {
        const xo = join(scratch, ...x.out);
        const xr = spawnSync(rigc, ['build', '--rig', args[args.indexOf('--rig') + 1], '--motion', args[args.indexOf('--motion') + 1], '--out', xo, ...x.flags], { encoding: 'utf8', maxBuffer: 1 << 28 });
        extra.set(x.label, xr.status === 0 && existsSync(join(xo, RIGC_MODEL_DOCUMENT)) ? readFileSync(join(xo, RIGC_MODEL_DOCUMENT), 'utf8') : null);
      }
    }
    calls.push({ args: [...args], model });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const log: string[] = [];
  const out = join(dir, 'out');
  const e = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out, ...(opts.reduce === undefined ? {} : { reduce: opts.reduce }) }, runner, join(dir, 'scratch'), (l) => log.push(l)));
  return { e, log, calls, out, parts: fx.parts, extra };
}

/** A render call's identity for sharing: every argument but `--out` and its value. Two renders may share only when these are equal. */
function renderKey(args: readonly string[]): string {
  return args.filter((a, i) => a !== '--out' && args[i - 1] !== '--out').join(' ');
}

/** buildRig on the fixture with `reduce`, as the bytes it would write: rig.json, motion.json and mesh_report.json. */
function rigBytes(
  { buildRig }: Pick<BuildCostSuiteDependencies, 'buildRig'>,
  config: Record<string, unknown>,
  reduce?: Reducer,
): string {
  const r = buildRig(parseConfig(config), rigParts(), rigImages(), undefined, undefined, reduce);
  return `${rigJsonText(r.rig)}${rigJsonText(r.motion)}${rigJsonText(r.meshReport)}`;
}

export function runBuildCostSuite(dependencies: BuildCostSuiteDependencies): number {
  const {
    autoRigConfig, buildRig, motionCaseOf, refusals, ROOT, suiteRigc, temp,
  } = dependencies;
  section('build-cost: an automatic part through the rig stage — one reduction, a gated reference compiled without packing, no render (issue #135)');
  const { say, bad } = counter();
  const AT = 'config.meshes.cloth.auto';
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1200));
  const has = (args: readonly string[], ...want: string[]): boolean => want.every((w) => args.includes(w));
  const root = temp('build-cost');
  try {
    // BC01 — the positive control: two builds and nothing else; the candidate packed, the reference exactly REFERENCE_BUILD_ARGS.
    const packedFlags = packedBuildArgs(DEFAULT_PACK_MODE);
    const pos = costStage(dependencies, join(root, 'pos'), autoRigConfig(), {
      also: (n) => (n === 1 ? [{ label: 'packed reference', out: ['build-packed'], flags: packedFlags }, { label: 'deeper reference', out: ['deeper', 'build'], flags: [...REFERENCE_BUILD_ARGS] }] : []),
    });
    const cand = pos.calls[0];
    const ref = pos.calls[1];
    const tail = (c: CostCall | undefined): string[] => (c === undefined ? [] : c.args.slice(c.args.indexOf('--out') + 2));
    say(
      'BC01_AN_AUTO_PART_COSTS_THE_RIG_STAGE_TWO_BUILDS_THE_CANDIDATE_PACKED_AND_THE_REFERENCE_GATED_WITHOUT_PACK_AND_NO_RENDER',
      pos.e === null &&
        existsSync(join(pos.out, 'rig.json')) &&
        pos.calls.length === 2 &&
        pos.calls.every((c) => c.args[0] === 'build' && c.model !== null) &&
        JSON.stringify(tail(cand)) === JSON.stringify(packedFlags) &&
        JSON.stringify(tail(ref)) === JSON.stringify(REFERENCE_BUILD_ARGS) &&
        !tail(ref).includes('--pack') &&
        has(tail(ref), '--profile', GATE_PROFILE) &&
        pos.log.some((l) => l.includes(`rigc ${REFERENCE_BUILD_LABEL}, reference "cloth"`) && l.endsWith('exit 0')),
      `${lines(pos.e)}; calls ${pos.calls.map((c) => `[${c.args[0]} ${tail(c).join(' ')}]`).join(' ')}`,
      'issue #135, the owner\'s ruling 1: the candidate keeps its packed gate build exactly as before; the reference is compiled under the same rig-play gate without --pack, and the stage asks rigc for no render',
    );

    // BC02 — the reference is still gated: a red reference compile refuses the part by name, and nothing is written.
    const refRed = costStage(dependencies, join(root, 'refred'), autoRigConfig(), { fake: (n) => (n === 1 ? { status: 1, out: '  FAIL  A13_PLANTED: the reference compile refused by a planted gate\n' } : null) });
    say(
      'BC02_A_RED_REFERENCE_COMPILE_REFUSES_THE_PART_BY_NAME_AND_NOTHING_IS_WRITTEN',
      refRed.e !== null &&
        refRed.e.problems.some((p) => p.code === 'AUTO_MESH_MOTION_INPUT' && p.object === AT && p.detail.includes('A13_PLANTED') && p.detail.includes('unreduced source mesh')) &&
        !existsSync(refRed.out) &&
        refRed.calls.length === 2 &&
        JSON.stringify(tail(refRed.calls[1])) === JSON.stringify(REFERENCE_BUILD_ARGS),
      lines(refRed.e),
      'P8: the reference is independently gated; compiling it without packing keeps rigc\'s gate over the compile, and a red one is still not compared against',
    );

    // BC03 — the candidate is written only after both gates: a red candidate refuses before any reference is compiled.
    const candRed = costStage(dependencies, join(root, 'candred'), autoRigConfig(), { fake: (n) => (n === 0 ? { status: 1, out: '  FAIL  A13_PLANTED: the candidate refused by a planted gate\n' } : null) });
    say(
      'BC03_A_RED_CANDIDATE_GATE_REFUSES_BEFORE_ANY_REFERENCE_IS_COMPILED_AND_NOTHING_IS_WRITTEN',
      candRed.e !== null && candRed.e.problems.some((p) => p.code === 'RIG_RIGC_GREEN' && p.detail.includes('A13_PLANTED')) && !existsSync(candRed.out) && candRed.calls.length === 1,
      `${lines(candRed.e)}; calls ${candRed.calls.length}`,
      'emit only after green: nothing is written unless the candidate\'s gate and the motion gate over the gated reference both pass',
    );

    // BC04 — identity: the comparison over the unpacked reference is the comparison over a packed one, byte for byte.
    const mc = motionCaseOf(autoRigConfig());
    const packedRef = pos.extra.get('packed reference') ?? null;
    const report = (refModel: string | null): string => {
      if (mc === null || mc.motion === undefined || refModel === null || cand?.model === null || cand === undefined) return 'not run';
      const r = runComparison(AT, motionInput(mc, mc.motion, refModel, cand.model));
      return 'code' in r ? `refused ${problemLine(r)}` : writeMeshQualityReport(r);
    };
    const viaUnpacked = report(ref?.model ?? null);
    const viaPacked = report(packedRef);
    const row = existsSync(join(pos.out, 'mesh_report.json')) ? (JSON.parse(readFileSync(join(pos.out, 'mesh_report.json'), 'utf8')) as MeshReport[])[0] : undefined;
    const written = row !== undefined && 'mode' in row && row.mode === 'auto' ? JSON.stringify((row as AutoMeshReport).motion_report) : 'no row';
    say(
      'BC04_THE_COMPARISON_OVER_THE_UNPACKED_REFERENCE_IS_THE_COMPARISON_OVER_A_PACKED_ONE_BYTE_FOR_BYTE',
      viaUnpacked.startsWith('{') && viaUnpacked === viaPacked && written === JSON.stringify(JSON.parse(viaPacked)),
      `unpacked ${viaUnpacked.length} bytes, packed ${viaPacked.length} bytes, equal ${viaUnpacked === viaPacked}; the written motion_report is the packed one's: ${viaPacked.startsWith('{') && written === JSON.stringify(JSON.parse(viaPacked))}`,
      'issue #135, ruling 3: on the same input the verdict and every byte of the report are unchanged; the packed reference is built here beside the stage\'s, from the same staged rig, as main built it',
    );

    // BC05 — what packing changes in the reference's document is its pages and nothing else.
    const keysDiffer = (a: string | null, b: string | null): string[] => {
      if (a === null || b === null) return ['unread'];
      const x = JSON.parse(a) as Record<string, unknown>;
      const y = JSON.parse(b) as Record<string, unknown>;
      return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k])).sort();
    };
    const pagesOf = (t: string | null): string[] => (t === null ? [] : ((JSON.parse(t) as { pages?: Array<{ name: string }> }).pages ?? []).map((p) => p.name));
    const d5 = keysDiffer(ref?.model ?? null, packedRef);
    say(
      'BC05_THE_UNPACKED_AND_PACKED_REFERENCE_DOCUMENTS_DIFFER_IN_PAGES_ALONE',
      d5.join() === 'pages' && pagesOf(ref?.model ?? null).every((n) => n.startsWith('../images/')) && pagesOf(packedRef).every((n) => !n.startsWith('../images/')),
      `top-level keys that differ: [${d5.join(', ')}]; unpacked pages [${pagesOf(ref?.model ?? null).join(', ')}]; packed pages [${pagesOf(packedRef).join(', ')}]`,
      'the atlas layout is the one thing --pack decides, and rig-c\'s comparison allowlists it (correction 5); the packed pages of a reference were never written anywhere',
    );

    // BC06 — the plant: a reference compiled one directory deeper differs outside the allowlist and is refused by name.
    const deeper = report(pos.extra.get('deeper reference') ?? null);
    say(
      'BC06_A_REFERENCE_COMPILED_WHERE_THE_CANDIDATE_WAS_NOT_IS_COMPARE_INPUTS_DIFFER_SO_THE_REFERENCE_MUST_SIT_WHERE_A_PACKED_ONE_WOULD',
      deeper.startsWith('refused') && deeper.includes('COMPARE_INPUTS_DIFFER') && deeper.includes('images[0].page'),
      deeper.slice(0, 500),
      'the reference\'s build directory is the candidate\'s (gateThroughRigc stages both at <scratch>/build), so every relative image path agrees; one level off, the documents differ in more than layout and rigc refuses the comparison',
    );

    // BC07 — reuse: the same input's reduction handed back costs no reduceMesh call and writes the same bytes.
    const cfg = autoRigConfig();
    const recorded = new Map<string, ReductionResult>();
    let fresh = 0;
    const recording: Reducer = (object, input) => {
      fresh++;
      const r = runReduction(object, input);
      recorded.set(reductionKey(input), r);
      return r;
    };
    const freshBytes = rigBytes(dependencies, cfg, recording);
    let ran7 = 0;
    const reuse7 = reuseReductions(recorded, (o, i) => (ran7++, runReduction(o, i)));
    const reusedBytes = rigBytes(dependencies, cfg, reuse7.reduce);
    say(
      'BC07_A_REDUCTION_ALREADY_RUN_ON_THE_SAME_INPUT_IS_REUSED_WITH_NO_CALL_AND_THE_SAME_BYTES',
      fresh === 1 && recorded.size === 1 && ran7 === 0 && reuse7.reused() === 1 && reuse7.ran() === 0 && reusedBytes === freshBytes,
      `first build: ${fresh} call(s); second: reused ${reuse7.reused()}, ran ${reuse7.ran()} (counted ${ran7}); rig, motion and mesh report bytes equal: ${reusedBytes === freshBytes}`,
      'issue #135, ruling 1: the same reduction is not run twice; reduceMesh is deterministic (rig-c\'s contract, MO11 here), so the same input is the same result',
    );

    // BC08 — the plant: a different input (budget 1) is not answered from the map; it is run, and its bytes are its own.
    const cfg8 = autoRigConfig((_c, a) => (a.budget = { maxCandidates: 1 }));
    let ran8 = 0;
    const reuse8 = reuseReductions(recorded, (o, i) => (ran8++, runReduction(o, i)));
    const bytes8 = rigBytes(dependencies, cfg8, reuse8.reduce);
    const own8 = rigBytes(dependencies, cfg8);
    say(
      'BC08_A_DIFFERENT_INPUT_IS_NEVER_ANSWERED_FROM_ANOTHER_INPUTS_REDUCTION_IT_IS_RUN',
      ran8 === 1 && reuse8.reused() === 0 && bytes8 === own8 && bytes8 !== freshBytes,
      `budget 1: reused ${reuse8.reused()}, ran ${reuse8.ran()}; bytes equal its own fresh build: ${bytes8 === own8}; differ from the budget-2000 build: ${bytes8 !== freshBytes}`,
      'nothing is guessed: the key is the whole input, so a near match is a miss and a call, never a reused result',
    );

    // BC09 — the key by hand: the same input rebuilt is the same key; one alpha byte or one number changes it; a reused refusal names the asker.
    const spec9 = syntheticPolicy(8);
    const src9 = autoSource('convex', CONVEX.mask, spec9);
    const in9 = (mask: AlphaMask, spec: AutoSpec): MeshReductionInput | null => (Array.isArray(src9) ? null : autoReductionInput({ part: 'convex', mask, ox: 0, oy: 0, spec, source: src9, weights: null, boneOrder: [] }));
    const a9 = in9(CONVEX.mask, spec9);
    const b9 = in9({ width: CONVEX.mask.width, height: CONVEX.mask.height, alpha: new Uint8Array(CONVEX.mask.alpha) }, syntheticPolicy(8));
    const flipped = new Uint8Array(CONVEX.mask.alpha);
    flipped[0] = flipped[0] === 0 ? 1 : 0;
    const c9 = in9({ width: CONVEX.mask.width, height: CONVEX.mask.height, alpha: flipped }, spec9);
    const d9 = in9(CONVEX.mask, { ...spec9, targets: { ...spec9.targets, maxBoundaryDeviation: 2 } });
    const k = (x: MeshReductionInput | null): string => (x === null ? 'none' : reductionKey(x));
    const planted: Problem = { code: 'AUTO_MESH_INPUT', object: 'config.meshes.elsewhere.auto', detail: 'planted' };
    const reuse9 = a9 === null ? null : reuseReductions(new Map([[reductionKey(a9), planted]]), () => planted);
    const asked = reuse9 === null || a9 === null ? null : reuse9.reduce(AT, a9);
    say(
      'BC09_THE_KEY_IS_THE_WHOLE_INPUT_AND_A_REUSED_REFUSAL_NAMES_THE_FIELD_THAT_ASKED',
      a9 !== null && k(a9) === k(b9) && k(a9) !== k(c9) && k(a9) !== k(d9) && asked !== null && 'code' in asked && asked.object === AT && asked.detail === 'planted',
      `rebuilt equal ${k(a9) === k(b9)}; one alpha byte differs ${k(a9) !== k(c9)}; maxBoundaryDeviation 1 -> 2 differs ${k(a9) !== k(d9)}; reused refusal object ${asked !== null && 'code' in asked ? asked.object : 'none'}`,
      'by hand: an independent rebuild of one input (a fresh mask buffer, a fresh policy object) is the same key; flipping CONVEX\'s first alpha byte or one bound is not',
    );

    // BC10 — render sharing: the rig stage renders nothing, so check's renders have no twin; a size change is never shared.
    const checkCalls: string[][] = [];
    const bin = suiteRigc();
    const runner10: RigcRunner = (args) => {
      checkCalls.push([...args]);
      const r = spawnSync(bin, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const ce = existsSync(join(pos.out, 'rig.json')) ? refusals(() => checkStage({ rig: pos.out, parts: pos.parts, out: join(root, 'pos-check'), noExtremes: true }, runner10, bin, () => {})) : null;
    const renders = checkCalls.filter((c) => c[0] === 'render');
    const keys10 = renders.map(renderKey);
    const sizeChanged = renders.length === 0 ? [] : renders[0].map((a, i) => (renders[0][i - 1] === '--max' ? String(Number(a) + 1) : a));
    say(
      'BC10_THE_RIG_STAGE_RENDERS_NOTHING_CHECKS_RENDERS_ARE_PAIRWISE_DISTINCT_AND_A_SIZE_CHANGE_IS_NOT_THE_SAME_RENDER',
      ce === null &&
        pos.calls.every((c) => c.args[0] !== 'render') &&
        renders.length > 0 && renders.every(args => !args.includes('--extremes')) &&
        new Set(keys10).size === keys10.length &&
        renderKey(sizeChanged) !== keys10[0] &&
        renderKey([...renders[0]]) === keys10[0],
      `rig stage renders ${pos.calls.filter((c) => c.args[0] === 'render').length}; check renders ${renders.length}, distinct keys ${new Set(keys10).size}; --max +1 shares: ${renderKey(sizeChanged) === keys10[0]}; an identical copy shares: ${renderKey([...renders[0] ?? []]) === keys10[0]}`,
      'issue #135, ruling 2: render once only when input, schedule and settings are identical; the gate asks for no render, and check\'s renders already differ pairwise, so nothing is shared',
    );

    // BC11 — the matrix tool's cost line: each rigc call counted by kind, every figure printed as counted (by hand).
    const cost = emptyCost();
    const counted = countingRunner(() => ({ status: 0, out: '' }), cost);
    counted(['build', '--rig', 'r']);
    counted(['build', '--rig', 'r']);
    counted(['render', '--candidate', 'c']);
    counted(['--version']);
    cost.reduceGeometry = 3;
    cost.reduceTiming = 2;
    cost.reduceStage = 1;
    cost.reusedByStage = 3;
    const line11 = costLine(cost, 61499);
    say(
      'BC11_THE_MATRIX_COST_LINE_COUNTS_RIGC_CALLS_BY_KIND_AND_REDUCTIONS_BY_WHO_MADE_THEM',
      line11 ===
        'Cost of this run: wall time 61 s; rigc builds 2, renders 1, other rigc calls 1; reduceMesh calls 6 (3 by the geometry rows, 2 by the timing section, 1 by a rig stage on an input no geometry row ran); reductions a rig stage reused from a geometry row on the same input: 3.',
      line11,
      'issue #135 item 3: the document header states the run\'s wall time and its rigc build count; by hand, 2 builds + 1 render + 1 other, 3 + 2 + 1 = 6 reductions, 61499 ms rounds to 61 s',
    );

    // BC12 — the tool's cell path on the fixture: geometryRow's reduction handed to the rig stage is reused, and the stage writes the bytes it writes alone.
    const pf = rigParts();
    const p12 = pf.parts.find((q) => q.name === 'cloth');
    const img12 = rigImages().get('cloth');
    let g12: ReturnType<typeof geometryRow> | null = null;
    let stage12: CostRun | null = null;
    let ran12 = 0;
    let reused12 = 0;
    if (p12 !== undefined && img12 !== undefined) {
      const padded = pad(img12, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
      const alpha = new Uint8Array(padded.width * padded.height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = padded.data[i * 4 + 3];
      const parsed = parseConfig(cfg);
      const m12 = parsed.meshes.cloth as { segments: Array<string | [string, [number, number], [number, number]]>; r: number; auto: AutoSpec };
      const out12 = buildRig(parsed, pf, rigImages());
      const order = out12.rig.bones.map((b) => b.name);
      g12 = geometryRow('cloth', { width: padded.width, height: padded.height, alpha }, m12.auto, { ox: p12.x - PAD, oy: p12.y - PAD, segs: resolveSegments(parsed, m12.segments), r: m12.r, boneOrder: order, idle: basisOf(out12, parsed) }, null, () => 0);
      const done = new Map<string, ReductionResult>();
      if (g12.input !== null && g12.ran !== undefined && g12.ran !== null) done.set(reductionKey(g12.input), g12.ran);
      const reuse12 = reuseReductions(done, (o, i) => (ran12++, runReduction(o, i)));
      stage12 = costStage(dependencies, join(root, 'cell'), cfg, { reduce: reuse12.reduce });
      reused12 = reuse12.reused();
    }
    const same12 = (f: string): boolean => stage12 !== null && existsSync(join(stage12.out, f)) && readFileSync(join(stage12.out, f), 'utf8') === readFileSync(join(pos.out, f), 'utf8');
    // rig-c 2.29.0: the row's input carries the stage's amplitude, and the key covers it — the input without it is another input (the plant).
    const amp12 = g12 !== null && g12.input !== null && 'motionAmplitude' in g12.input;
    const bareKey12 = g12 === null || g12.input === null ? '' : reductionKey((({ motionAmplitude: _a, ...bare }) => bare)(g12.input));
    const keyCovers12 = g12 !== null && g12.input !== null && bareKey12 !== reductionKey(g12.input);
    say(
      'BC12_THE_MATRIX_CELL_PATH_REDUCES_ONCE_THE_RIG_STAGE_REUSES_THE_GEOMETRY_ROWS_RESULT_AND_WRITES_THE_SAME_BYTES',
      g12 !== null && g12.verdict.kind === 'accepted' && stage12 !== null && stage12.e === null && ran12 === 0 && reused12 === 1 && same12('rig.json') && same12('mesh_report.json') && same12('motion.json') && amp12 && keyCovers12,
      `geometry row ${g12?.verdict.kind ?? 'not run'}; stage reused ${reused12}, ran ${ran12}; rig.json ${same12('rig.json')}, mesh_report.json ${same12('mesh_report.json')}, motion.json ${same12('motion.json')} against the stage that reduced itself (BC01); the row's input carries the amplitude: ${amp12}, and without it keys as another input: ${keyCovers12}`,
      'issue #135 item B(i): main ran the cell\'s reduction twice, once in the geometry row and once inside `cli.ts rig`; the tool now hands the row\'s result to the stage, which checks the whole input before reusing it',
    );

    // BC13 — the per-cell cap (--cell-cap): a reduction run in a child process comes back as the very result the
    // in-process call returns, and the stage that reuses it writes the same bytes; a child past its cap is a stopped
    // row, never a wait; a number JSON cannot carry exactly is refused by name rather than altered on the way.
    let child13: ReturnType<typeof geometryRow> | null = null;
    let stage13: CostRun | null = null;
    let planted13: ReturnType<typeof geometryRow> | null = null;
    let wire13 = false;
    let crash13 = '';
    if (g12 !== null && g12.input !== null && p12 !== undefined) {
      const input13 = g12.input;
      const viaChild = cappedReducer(600, join(root, 'child13'));
      const ran13 = viaChild('cloth', input13);
      wire13 = g12.ran !== undefined && g12.ran !== null && toWire(ran13) === toWire(g12.ran);
      const done13 = new Map<string, ReductionResult>([[reductionKey(input13), ran13]]);
      stage13 = costStage(dependencies, join(root, 'cell13'), cfg, { reduce: reuseReductions(done13, () => ({ code: 'BC13_RAN', object: 'cloth', detail: 'the stage ran a reduction it should have reused' })).reduce });
      const parsed13 = parseConfig(cfg);
      const m13 = parsed13.meshes.cloth as { segments: Array<string | [string, [number, number], [number, number]]>; r: number; auto: AutoSpec };
      const out13 = buildRig(parsed13, pf, rigImages());
      const order13 = out13.rig.bones.map((b) => b.name);
      const mask13 = input13.art.mask;
      const w13 = { ox: p12.x - PAD, oy: p12.y - PAD, segs: resolveSegments(parsed13, m13.segments), r: m13.r, boneOrder: order13, idle: basisOf(out13, parsed13) };
      child13 = geometryRow('cloth', mask13, m13.auto, w13, null, () => 0, cappedReducer(600, join(root, 'child13b')));
      try {
        planted13 = geometryRow('cloth', mask13, m13.auto, w13, null, () => 0, cappedReducer(1, join(root, 'child13c'), ['bash', '-c', 'sleep 30', '--']));
      } catch (err) {
        crash13 = (err as Error).message.slice(0, 300);
      }
    }
    const same13 = (f: string): boolean => stage13 !== null && existsSync(join(stage13.out, f)) && readFileSync(join(stage13.out, f), 'utf8') === readFileSync(join(pos.out, f), 'utf8');
    const refuses13 = (v: unknown): string => {
      try {
        return `carried ${toWire(v)}`;
      } catch (err) {
        return (err as Error).message;
      }
    };
    const typed13 = fromWire(toWire({ a: Uint8Array.from([0, 7, 255]) })) as { a: unknown };
    say(
      'BC13_A_CAPPED_CELL_REDUCES_IN_A_CHILD_TO_THE_SAME_RESULT_AND_A_CELL_PAST_ITS_CAP_IS_STOPPED_NOT_AWAITED',
      wire13 &&
        stage13 !== null && stage13.e === null && same13('rig.json') && same13('mesh_report.json') && same13('motion.json') &&
        child13 !== null && g12 !== null && child13.verdict.kind === g12.verdict.kind && JSON.stringify(child13.result) === JSON.stringify(g12.result) && child13.candidatesTried === g12.candidatesTried &&
        planted13 !== null && planted13.verdict.kind === 'stopped' && verdictText(planted13.verdict) === `stopped at 1 s (the per-cell cap); reduceMesh returned nothing` && planted13.result === null && planted13.ms === null &&
        classify({ code: STOPPED_CODE, object: 'x', detail: 'd' }).kind === 'stopped' &&
        refuses13({ v: -0 }).includes('the number -0 cannot cross') && refuses13({ v: Number.POSITIVE_INFINITY }).includes('the number Infinity cannot cross') &&
        typed13.a instanceof Uint8Array && Array.from(typed13.a).join() === '0,7,255',
      `child result ${wire13 ? 'equal to' : 'NOT equal to'} the in-process one; stage reusing it: ${stage13 === null ? 'not run' : lines(stage13.e)}, rig.json ${same13('rig.json')}, mesh_report.json ${same13('mesh_report.json')}, motion.json ${same13('motion.json')} against BC01; row through the child ${child13 === null ? 'not run' : `${verdictText(child13.verdict)}, ${countsCell(child13.result)}, ${child13.candidatesTried} tried`}; planted child sleeping 30 s under a 1 s cap: ${planted13 === null ? `not run${crash13 === '' ? '' : ` (threw: ${crash13})`}` : verdictText(planted13.verdict)}; -0 -> ${refuses13({ v: -0 })}; Infinity -> ${refuses13({ v: Number.POSITIVE_INFINITY })}`,
      'the #126 close-out brief: any single reduction is capped and a cell past its cap is recorded as stopped; reduceMesh is synchronous, so the cap is a child process the parent can kill, and what crosses back must be the same result (JSON writes -0 as 0 and Infinity as null, so both are refused by name)',
    );

    // BC14 — the cap on a build: every rigc call of one build gets what remains of one deadline; a call killed there is exit 124 and named.
    const fast14 = deadlineRunner('true', 600);
    const okRun14 = fast14.run(['build']);
    const slow14 = deadlineRunner('sleep', 1);
    const t14 = performance.now();
    const killed14 = slow14.run(['5']);
    const after14 = slow14.run(['0']);
    const took14 = performance.now() - t14;
    say(
      'BC14_A_CAPPED_BUILDS_RIGC_CALLS_SHARE_ONE_DEADLINE_AND_A_CALL_PAST_IT_IS_STOPPED_AND_NAMED',
      okRun14.status === 0 && fast14.stopped() === null && killed14.status === 124 && killed14.out.includes('stopped at 1 s (the per-cell cap) during rigc 5') && after14.status === 124 && after14.out.includes('before rigc 0') && slow14.stopped() === 'rigc 5' && took14 < 4000,
      `under 600 s: exit ${okRun14.status}, stopped ${fast14.stopped()}; planted 5 s call under 1 s: exit ${killed14.status} "${killed14.out}"; the next call: exit ${after14.status} "${after14.out}"; first stop named ${slow14.stopped()}; both took ${Math.round(took14)} ms`,
      'the brief\'s cap on any single build: the rig and check stages make several rigc calls, so the cap is one deadline over all of them, and the first call it stops is the one the row names',
    );

    // BC15 — the re-running section: the pinned examples commit read off the fetch script, and every input, policy number and capped command written from the values the run used.
    const script15 = readFileSync(join(ROOT, 'scripts', 'fetch-examples.sh'), 'utf8');
    const byHand15 = script15.split('\n').filter((l) => l.startsWith('PINNED_COMMIT=')).map((l) => l.slice('PINNED_COMMIT='.length).trim());
    const pinned15 = pinnedExamplesCommit(script15);
    const placeholder15 = pinnedExamplesCommit('PINNED_COMMIT=__PLACEHOLDER__\n');
    const section15 = rerunSection({ rigcVersion: '9.8.7', pinned: pinned15, keys: ['demo', 'sample'] }).join('\n');
    say(
      'BC15_THE_RERUN_SECTION_NAMES_THE_PINNED_INPUTS_THE_POLICIES_BY_NUMBER_AND_THE_CAPPED_COMMANDS',
      byHand15.length === 1 && /^[0-9a-f]{40}$/.test(byHand15[0]) && pinned15 === byHand15[0] && placeholder15.startsWith('unread') &&
        section15.startsWith('## Re-running this evidence') &&
        section15.includes(`spine-parts-examples at commit ${byHand15[0]}`) &&
        section15.includes('public examples demo, sample') && section15.includes('rig-c 9.8.7 as') &&
        section15.includes('maxUndercut null (declared absent') && section15.includes('minCoverage 0.995') && section15.includes('stray 4') &&
        section15.includes('timeout 2700 bun tools/auto_matrix.ts --work <scratch dir> --cell-cap 600') &&
        section15.includes('timeout 600 bun tools/auto_motion_survey.ts > docs/evidence/auto-motion-survey.md') &&
        section15.includes('bun run fetch-examples'),
      `pinned ${pinned15} (by hand ${byHand15.join(', ')}); planted placeholder -> ${placeholder15}; section ${section15.length} chars`,
      'the owner\'s hand-over: next\'s rigging session reruns the evidence unchanged, so the document says which inputs at which commit, which policies with which numbers, and which commands under which caps — read off the tree, not typed (by hand: maxUndercut null, declared absent; rig-c CONTOUR_MIN_COVERAGE 0.995; the speck rule 4)',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}
