/** Order and draw-cycle occluder controls (OC14–OC21, OC29–OC31). */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { type PlanProposal, proposeFields, proposePlan, proposeSinglePlan } from '../src/assemble.ts';
import { readRuns } from '../src/build.ts';
import { loadConfig, loadEarlyConfig } from '../src/config.ts';
import { exportLayers, type Layer, type LayerSet } from '../src/layers.ts';
import { readLayerTag } from '../src/tags.ts';
import { OCCLUDER_DRAW_CYCLE, OCCLUDER_DRAW_ORDER, OCCLUDER_OVER_TAKEN } from '../src/occluders.ts';
import { sha256 } from '../src/plate.ts';
import { encodePngBytes, readPng } from '../src/raster/png.ts';
import { newRaster } from '../src/raster/types.ts';
import { applyTakenLayers } from '../src/takelayers.ts';
import {
  chainConfig,
  chainPlate,
  DEEPER_OCCLUDER_DEPTH,
  OCCLUDER,
  OCCLUDER_PX,
  OCCLUDER_RGB,
  SIDE,
  writeChainInputs,
  writePlateRun,
} from '../fixtures/occluder_chain.ts';
import { type Say, copied, declaration, DEFAULT_TAKE, refusal, stage } from './occluder_checks_shared.ts';

export function runOccluderOrderChecks(dir: string, say: Say): void {
  const take = DEFAULT_TAKE;
  // Issue #1241 controls (a)-(g): deeper-ranked taken occluder layer (depth 0.9 > limb depth 0.7).
  const deep = join(dir, 'occluder-deeper');
  rmSync(deep, { recursive: true, force: true });
  const extraLayer = newRaster(SIDE, SIDE);
  for (let y = OCCLUDER[1]; y < OCCLUDER[3]; y++) for (let x = OCCLUDER[0]; x < OCCLUDER[2]; x++) extraLayer.data.set([120, 140, 60, 255], (y * SIDE + x) * 4);
  const d = writeChainInputs(deep, null, DEEPER_OCCLUDER_DEPTH, [{ name: 'topwear', pixels: extraLayer, depth: 0.95 }]);
  const plateRunDir = writePlateRun(deep, encodePngBytes(chainPlate()));
  const reqHidden = [{ part: 'behind', occluder: 'front' }];

  // (a) Without `over`, the deeper-ranked case refuses ASSEMBLE_TAKE_PLAN_ORDER.
  const withoutOver = stage(deep, plateRunDir, chainConfig({ require_hidden_extent: reqHidden, occluders: [declaration(d.occluderSha)], take }), 'out-without-over');
  const planOrderProblem = withoutOver.error?.problems.find((q) => q.code === 'ASSEMBLE_TAKE_PLAN_ORDER');
  say('OC14_DEEPER_TAKEN_OCCLUDER_WITHOUT_OVER_REFUSES_TAKE_PLAN_ORDER',
    planOrderProblem !== undefined && planOrderProblem.object === 'full plan parts "behind" / "front"' && planOrderProblem.detail.includes('mixed-run depths 0.7 / 0.9') && planOrderProblem.detail.includes(`supports overlap at ${OCCLUDER_PX} run px`) && !existsSync(join(deep, 'out-without-over')),
    withoutOver.error?.message ?? 'accepted');

  // (b) With `over`, the same case builds (exit 0) and draws the occluder in front: every pixel of OCCLUDER carries OCCLUDER_RGB.
  const withOver = stage(deep, plateRunDir, chainConfig({ require_hidden_extent: reqHidden, occluders: [declaration(d.occluderSha, { over: ['front'] })], take }), 'out-with-over');
  let occluderRgbPx = 0;
  if (withOver.error === null && existsSync(join(deep, 'out-with-over', 'recomposite.png'))) {
    const recomp = readPng(join(deep, 'out-with-over', 'recomposite.png'));
    for (let y = OCCLUDER[1]; y < OCCLUDER[3]; y++) for (let x = OCCLUDER[0]; x < OCCLUDER[2]; x++) {
      const idx = (y * SIDE + x) * 4;
      if (recomp.data[idx] === OCCLUDER_RGB[0] && recomp.data[idx + 1] === OCCLUDER_RGB[1] && recomp.data[idx + 2] === OCCLUDER_RGB[2] && recomp.data[idx + 3] === 255) occluderRgbPx++;
    }
  }
  say('OC15_DEEPER_TAKEN_OCCLUDER_WITH_OVER_BUILDS_AND_DRAWS_IN_FRONT',
    withOver.error === null && copied(withOver.lines).length === 0 && occluderRgbPx === OCCLUDER_PX,
    `${withOver.error?.message ?? 'assembled'}; recomposite occluder rectangle holds OCCLUDER_RGB on ${occluderRgbPx}/${OCCLUDER_PX} px; copied WARN ${copied(withOver.lines).length}`);

  // (c) A planted undeclared mixed-run pair in the same build still refuses ASSEMBLE_TAKE_PLAN_ORDER.
  const cfgWithUndeclared = chainConfig({
    require_hidden_extent: reqHidden,
    occluders: [declaration(d.occluderSha, { over: ['front'] })],
    take: [{ run: 'full', run_dir: 'orig', st_input: 'painting.png', tags: ['objects', 'topwear'] }],
  });
  (cfgWithUndeclared.assemble as Record<string, unknown>).plan = [
    ['face', 'full', 'face'], ['eye_r', 'full', 'eyewhite-r'], ['eye_l', 'full', 'eyewhite-l'],
    ['behind', 'full', 'legwear'], ['front', 'full', 'objects'], ['undeclared', 'full', 'topwear'],
  ];
  const undeclaredPair = stage(deep, plateRunDir, cfgWithUndeclared, 'out-undeclared-pair');
  const undeclaredProblem = undeclaredPair.error?.problems.find((q) => q.code === 'ASSEMBLE_TAKE_PLAN_ORDER');
  say('OC16_UNDECLARED_MIXED_RUN_PAIR_IN_SAME_BUILD_STILL_REFUSES_PLAN_ORDER',
    undeclaredPair.error?.problems.length === 1 && undeclaredProblem?.object === 'full plan parts "behind" / "undeclared"' && undeclaredProblem.detail.includes('mixed-run depths 0.7 / 0.95') && !existsSync(join(deep, 'out-undeclared-pair')),
    undeclaredPair.error?.message ?? 'accepted');

  // (d) A plan that draws a declared `over` part behind its `under` refuses ASSEMBLE_OCCLUDER_DRAW_ORDER.
  const cfgReversedOver = chainConfig({
    occluders: [declaration(d.occluderSha, { over: ['front'] })],
    take,
  });
  (cfgReversedOver.assemble as Record<string, unknown>).plan = [
    ['face', 'full', 'face'], ['eye_r', 'full', 'eyewhite-r'], ['eye_l', 'full', 'eyewhite-l'],
    ['front', 'full', 'objects'], ['behind', 'full', 'legwear'],
  ];
  const reversedOver = stage(deep, plateRunDir, cfgReversedOver, 'out-reversed-over');
  const drawOrderProblem = reversedOver.error?.problems.find((q) => q.code === OCCLUDER_DRAW_ORDER);
  say('OC17_DECLARED_OVER_DRAWN_BEHIND_UNDER_REFUSES_OCCLUDER_DRAW_ORDER',
    reversedOver.error?.problems.length === 1 && drawOrderProblem?.object === 'full plan parts "front" / "behind"' && drawOrderProblem.detail.includes('config.assemble.occluders[0]') && !existsSync(join(deep, 'out-reversed-over')),
    reversedOver.error?.message ?? 'accepted');

  // (e) Three contradiction plants, each refusing ASSEMBLE_OCCLUDER_DRAW_CYCLE with no build output written.
  const cyclePlants = [
    {
      label: 'same-part',
      occluders: [declaration(d.occluderSha, { under: ['front'], over: ['front'] })],
      expectCycle: 'cycle front -> front',
    },
    {
      label: 'two-entry-swap',
      occluders: [
        declaration(d.occluderSha, { under: ['behind'], over: ['front'] }),
        declaration(d.occluderSha, { under: ['front'], over: ['behind'] }),
      ],
      expectCycle: 'cycle front -> behind -> front',
    },
    {
      label: 'three-entry-cycle',
      occluders: [
        declaration(d.occluderSha, { under: ['behind'], over: ['front'] }),
        declaration(d.occluderSha, { under: ['face'], over: ['behind'] }),
        declaration(d.occluderSha, { under: ['front'], over: ['face'] }),
      ],
      expectCycle: 'cycle front -> behind -> face -> front',
    },
  ];
  const cycleResults = cyclePlants.map(({ label, occluders: occs, expectCycle }) => {
    const outDir = `out-cycle-${label}`;
    const res = stage(deep, plateRunDir, chainConfig({ occluders: occs, take }), outDir);
    const prob = res.error?.problems.find((q) => q.code === OCCLUDER_DRAW_CYCLE);
    const ok = prob !== undefined && prob.detail.includes(expectCycle) && !existsSync(join(deep, outDir));
    return { label, ok, msg: prob ? `${prob.code}: ${prob.object} — ${prob.detail}` : (res.error?.message ?? 'accepted') };
  });
  say('OC18_CONTRADICTORY_OVER_UNDER_DECLARATIONS_REFUSE_DRAW_CYCLE',
    cycleResults.every((r) => r.ok),
    cycleResults.map((r) => `${r.label}: ${r.msg}`).join(' | '));

  // (f) An `over` part that isn't taken refuses ASSEMBLE_OCCLUDER_OVER_TAKEN.
  const untakenOver = stage(deep, plateRunDir, chainConfig({ occluders: [declaration(d.occluderSha, { over: ['front'] })] }), 'out-untaken-over');
  const untakenProblem = untakenOver.error?.problems.find((q) => q.code === OCCLUDER_OVER_TAKEN);
  say('OC19_UNTAKEN_OVER_PART_REFUSES_OCCLUDER_OVER_TAKEN',
    untakenOver.error?.problems.length === 1 && untakenProblem?.object === 'config.assemble.occluders[0].over[0]' && untakenProblem.detail.includes('part "front" (full:objects) is not taken by config.assemble.take') && !existsSync(join(deep, 'out-untaken-over')),
    untakenOver.error?.message ?? 'accepted');

  // Cross-run declared pair: `over` is a `full` row and `under` is a `head` row, with `over` drawn behind `under` in `assemble.plan`.
  const cfgCrossRun = chainConfig({
    occluders: [declaration(d.occluderSha, { over: ['front'] })],
    take,
  });
  (cfgCrossRun.seethrough as Record<string, unknown>).head_box = [0, 0, SIDE, SIDE];
  (cfgCrossRun.assemble as Record<string, unknown>).plan = [
    ['face', 'head', 'face'], ['eye_r', 'head', 'eyewhite-r'], ['eye_l', 'head', 'eyewhite-l'],
    ['front', 'full', 'objects'], ['behind', 'head', 'legwear'],
  ];
  const crossRunOver = stage(deep, plateRunDir, cfgCrossRun, 'out-cross-run-over', plateRunDir);
  const crossRunProblem = crossRunOver.error?.problems.find((q) => q.code === OCCLUDER_DRAW_ORDER);
  say('OC20_CROSS_RUN_DECLARED_OVER_DRAWN_BEHIND_UNDER_REFUSES_OCCLUDER_DRAW_ORDER',
    crossRunOver.error?.problems.length === 1 && crossRunProblem?.object === 'plan parts "front" (full) / "behind" (head)' && crossRunProblem.detail.includes('config.assemble.occluders[0]') && !existsSync(join(deep, 'out-cross-run-over')),
    crossRunOver.error?.message ?? 'accepted');

  // (g) None of the 5 public example configs declares `assemble.occluders` (byte stability of their assembled outputs is checked by CI's "Fetch pinned painting allocation examples" step via `tools/check_painting_public.ts`).
  const root = resolve(import.meta.dir, '..');
  const exampleKeys = ['demo', 'reference-demo', 'reference-sample', 'scarf', 'wind'] as const;
  const exampleRows = exampleKeys.map((key) => {
    const cfg = loadConfig(join(root, 'examples', key, 'config.json'));
    return { key, noOccluders: cfg.assemble.occluders === undefined };
  });
  say('OC21_PUBLIC_EXAMPLES_DECLARE_NO_OCCLUDERS',
    exampleRows.every((r) => r.noOccluders),
    exampleRows.map((r) => `${r.key}: occluders=${String(r.noOccluders ? 'absent' : 'present')}`).join(', '));

  // Issue #1247 controls (OC29-OC31): `assemble --propose-plan` honours `occluders[i].over`, refuses cycles at propose time with no write, and leaves proposals without `over` byte-identical.
  const propDir = join(dir, 'occluder-propose-over');
  rmSync(propDir, { recursive: true, force: true });
  mkdirSync(propDir, { recursive: true });
  const fillBox = (box: readonly [number, number, number, number], rgba: readonly [number, number, number, number]) => {
    const r = newRaster(SIDE, SIDE);
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) r.data.set(rgba, (y * SIDE + x) * 4);
    return r;
  };
  const propPaint = fillBox([0, 0, SIDE, SIDE], [250, 250, 250, 255]);
  for (let y = 24; y < 104; y++) for (let x = 32; x < 80; x++) propPaint.data.set([60, 90, 170, 255], (y * SIDE + x) * 4);
  const occRgba: readonly [number, number, number, number] = [OCCLUDER_RGB[0], OCCLUDER_RGB[1], OCCLUDER_RGB[2], 255];
  for (let y = OCCLUDER[1]; y < OCCLUDER[3]; y++) for (let x = OCCLUDER[0]; x < OCCLUDER[2]; x++) propPaint.data.set(occRgba, (y * SIDE + x) * 4);
  const propPaintBytes = encodePngBytes(propPaint);
  const propPaintPath = join(propDir, 'painting.png');
  writeFileSync(propPaintPath, propPaintBytes);
  const propPlate = fillBox([0, 0, SIDE, SIDE], [250, 250, 250, 255]);
  for (let y = 24; y < 104; y++) for (let x = 32; x < 80; x++) propPlate.data.set([60, 90, 170, 255], (y * SIDE + x) * 4);
  const propPlateBytes = encodePngBytes(propPlate);
  const propOcc = fillBox(OCCLUDER, occRgba);
  const propOccBytes = encodePngBytes(propOcc);
  writeFileSync(join(propDir, 'occluder.png'), propOccBytes);
  const propOccSha = sha256(propOccBytes);
  const propFaceLayers = [
    { name: 'face', pixels: fillBox([16, 4, 48, 20], [235, 200, 185, 255]), depth: 0.5 },
    { name: 'eyewhite-r', pixels: fillBox([16, 4, 32, 14], [250, 250, 250, 255]), depth: 0.4 },
    { name: 'eyewhite-l', pixels: fillBox([32, 4, 48, 14], [250, 250, 250, 255]), depth: 0.4 },
  ];
  const makeSet = (entries: ReadonlyArray<{ name: string; pixels: ReturnType<typeof fillBox>; depth: number }>, source: string): LayerSet => {
    const layers: Layer[] = entries.map(({ name, pixels, depth }, drawOrder) => {
      const tag = readLayerTag(name);
      if (tag === null) throw new Error(`generated tag ${name} does not resolve`);
      let opaquePx = 0;
      for (let p = 3; p < pixels.data.length; p += 4) if (pixels.data[p] > 8) opaquePx++;
      return { name, tag, pixels, file: null, left: 0, top: 0, right: SIDE, bottom: SIDE, depth, drawOrder, opaquePx };
    });
    return { form: 'wrapper', source, canvas: { w: SIDE, h: SIDE }, layers, hidden: [] };
  };
  const propOrigDir = join(propDir, 'orig');
  exportLayers(makeSet([...propFaceLayers, { name: 'legwear', pixels: fillBox([32, 24, 80, 104], [60, 90, 170, 255]), depth: 0.7 }, { name: 'objects', pixels: propOcc, depth: DEEPER_OCCLUDER_DEPTH }], 'prop-orig'), propOrigDir);
  writeFileSync(join(propOrigDir, 'meta.json'), JSON.stringify({ prompt_id: 'prop-orig', seed: 42, image_sha256: sha256(propPaintBytes) }));
  const propPlateRunDir = join(propDir, 'plate-run');
  exportLayers(makeSet([...propFaceLayers, { name: 'legwear', pixels: fillBox([32, 24, 80, 104], [60, 90, 170, 255]), depth: 0.7 }], 'prop-plate'), propPlateRunDir);
  writeFileSync(join(propPlateRunDir, 'meta.json'), JSON.stringify({ prompt_id: 'prop-plate', seed: 42, image_sha256: sha256(propPlateBytes) }));

  const makeEarlyCfg = (occluders?: unknown[], single = false): Record<string, unknown> => ({
    key: 'occluder_propose',
    seethrough: { resolution: SIDE, steps: 30, seed: 42, offload: false, ...(single ? {} : { head_box: [0, 0, SIDE, SIDE] }) },
    assemble: {
      rig_scale: 1,
      take: [{ run: 'full', run_dir: 'orig', st_input: 'painting.png', tags: ['objects'] }],
      ...(occluders === undefined ? {} : { occluders }),
    },
  });
  const runProposeInProcess = (cfgRaw: Record<string, unknown>, cfgName: string, single = false): PlanProposal => {
    const cfgPath = join(propDir, cfgName);
    writeFileSync(cfgPath, `${JSON.stringify(cfgRaw, null, 2)}\n`);
    const early = loadEarlyConfig(cfgPath, 'layers');
    const src = readPng(propPaintPath);
    const runs = applyTakenLayers(readRuns(propPlateRunDir, single ? null : propPlateRunDir), src, { ...early, assemble: { ...early.assemble, plan: undefined } }, cfgPath);
    const fields = proposeFields(early, single ? { w: src.width, h: src.height } : null);
    const g = { sourceW: src.width, sourceH: src.height, ...fields };
    return single ? proposeSinglePlan(runs.full, g) : proposePlan(runs.full, runs.head, g);
  };

  // Without `over`: `objects` (depth 0.9) is drafted BEFORE `legwear` (depth 0.7).
  const propWithoutOver = runProposeInProcess(
    makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], rgb_within: 20 }]),
    'cfg-without-over.json',
  );
  const namesWithoutOver = propWithoutOver.plan.map((r) => `${r[0]}:${r[1]}`);
  // Declaring `over: ['objects']` against that un-reordered draft refuses `ASSEMBLE_OCCLUDER_DRAW_ORDER`.
  const contradictCfg = chainConfig({
    occluders: [{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 }],
    take,
  });
  (contradictCfg.seethrough as Record<string, unknown>).head_box = [0, 0, SIDE, SIDE];
  (contradictCfg.assemble as Record<string, unknown>).plan = propWithoutOver.plan;
  const contradictRes = stage(propDir, propPlateRunDir, contradictCfg, 'out-contradict', propPlateRunDir);
  const contradictRefusal = contradictRes.error?.problems.find((q) => q.code === OCCLUDER_DRAW_ORDER);

  // With `over: ['objects']` (via CLI `--propose-plan --write-config`): `objects` moves after `legwear`, keeping every other row's relative order unchanged, and `assembleStage` accepts that draft.
  const cliWriteCfgPath = join(propDir, 'cfg-with-over.json');
  writeFileSync(cliWriteCfgPath, `${JSON.stringify(makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 }]), null, 2)}\n`);
  const cliPropose = spawnSync(
    process.execPath,
    [join(root, 'cli.ts'), 'assemble', '--source', propPaintPath, '--full', propPlateRunDir, '--head', propPlateRunDir, '--config', cliWriteCfgPath, '--propose-plan', '--write-config', cliWriteCfgPath],
    { encoding: 'utf8' },
  );
  const propWithOver = cliPropose.status === 0 ? (JSON.parse(cliPropose.stdout) as PlanProposal) : null;
  const namesWithOver = propWithOver?.plan.map((r) => `${r[0]}:${r[1]}`) ?? [];
  const acceptCfg = chainConfig({
    occluders: [{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 }],
    take,
  });
  (acceptCfg.seethrough as Record<string, unknown>).head_box = [0, 0, SIDE, SIDE];
  (acceptCfg.assemble as Record<string, unknown>).plan = propWithOver?.plan ?? [];
  const acceptRes = stage(propDir, propPlateRunDir, acceptCfg, 'out-accept-over', propPlateRunDir);

  // Cross-run `full` `over` (`objects`) / `head` `under` (`legwear`, `face`) and single-run `over` (`objects` over `legwear`):
  const propCrossRun = runProposeInProcess(
    makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear', 'face'], over: ['objects'], rgb_within: 20 }]),
    'cfg-cross-over.json',
  );
  const namesCrossRun = propCrossRun.plan.map((r) => `${r[0]}:${r[1]}`);
  const acceptCrossCfg = chainConfig({
    occluders: [{ image: 'occluder.png', sha256: propOccSha, under: ['legwear', 'face'], over: ['objects'], rgb_within: 20 }],
    take,
  });
  (acceptCrossCfg.seethrough as Record<string, unknown>).head_box = [0, 0, SIDE, SIDE];
  (acceptCrossCfg.assemble as Record<string, unknown>).plan = propCrossRun.plan;
  const acceptCrossRes = stage(propDir, propPlateRunDir, acceptCrossCfg, 'out-accept-cross', propPlateRunDir);
  const propSingleWithout = runProposeInProcess(
    makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], rgb_within: 20 }], true),
    'cfg-single-without.json',
    true,
  );
  const propSingleWith = runProposeInProcess(
    makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 }], true),
    'cfg-single-with.json',
    true,
  );
  say(
    'OC29_PROPOSE_PLAN_HONOURS_OCCLUDER_OVER_AND_ASSEMBLES',
    namesWithoutOver.join(',') === 'objects:full,legwear:full,face:head,eyewhite_r:head,eyewhite_l:head' &&
      contradictRefusal !== undefined &&
      cliPropose.status === 0 &&
      namesWithOver.join(',') === 'legwear:full,objects:full,face:head,eyewhite_r:head,eyewhite_l:head' &&
      acceptRes.error === null &&
      namesCrossRun.join(',') === 'legwear:full,face:head,objects:full,eyewhite_r:head,eyewhite_l:head' &&
      acceptCrossRes.error === null &&
      propSingleWithout.plan.map((r) => r[0]).join(',') === 'objects,legwear,face,eyewhite_r,eyewhite_l' &&
      propSingleWith.plan.map((r) => r[0]).join(',') === 'legwear,objects,face,eyewhite_r,eyewhite_l',
    `without over: [${namesWithoutOver.join(', ')}] (contradicts over -> ${contradictRefusal?.code ?? 'accepted'}); with over: [${namesWithOver.join(', ')}] (assemble: ${acceptRes.error?.message ?? 'accepted'}); cross-run over (under legwear+face): [${namesCrossRun.join(', ')}] (assemble: ${acceptCrossRes.error?.message ?? 'accepted'}); single-run: [${propSingleWithout.plan.map((r) => r[0]).join(', ')}] -> [${propSingleWith.plan.map((r) => r[0]).join(', ')}]`,
  );

  // OC23: A declared cycle refuses at propose time with no write (both in-process proposePlan/proposeSinglePlan and CLI `--propose-plan --write-config`).
  const cycleCfgPath = join(propDir, 'cfg-cycle.json');
  const cycleCfgText = `${JSON.stringify(
    makeEarlyCfg([
      { image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 },
      { image: 'occluder.png', sha256: propOccSha, under: ['objects'], over: ['legwear'], rgb_within: 20 },
    ]),
    null,
    2,
  )}\n`;
  writeFileSync(cycleCfgPath, cycleCfgText);
  const cycleBeforeSha = sha256(new Uint8Array(readFileSync(cycleCfgPath)));
  const directCycleRuns = readRuns(propPlateRunDir, propPlateRunDir);
  const directCycleRefusal = refusal(() =>
    proposePlan(directCycleRuns.full, directCycleRuns.head, {
      sourceW: SIDE,
      sourceH: SIDE,
      resolution: SIDE,
      headBox: [0, 0, SIDE, SIDE],
      rigScale: 1,
      occluderDeclarations: [
        { image: 'occluder.png', sha256: propOccSha, under: ['legwear'], over: ['objects'], rgb_within: 20 },
        { image: 'occluder.png', sha256: propOccSha, under: ['objects'], over: ['legwear'], rgb_within: 20 },
      ],
    }),
  );
  const cliCycle = spawnSync(
    process.execPath,
    [join(root, 'cli.ts'), 'assemble', '--source', propPaintPath, '--full', propPlateRunDir, '--head', propPlateRunDir, '--config', cycleCfgPath, '--propose-plan', '--write-config', cycleCfgPath],
    { encoding: 'utf8' },
  );
  const cycleAfterSha = sha256(new Uint8Array(readFileSync(cycleCfgPath)));
  const leftoverTemps = readdirSync(propDir).filter((f) => f.includes('.config-write-'));
  const cliCycleOut = `${cliCycle.stdout}${cliCycle.stderr}`;
  say(
    'OC30_PROPOSE_PLAN_REFUSES_DECLARED_OCCLUDER_CYCLE_WITH_NO_WRITE',
    directCycleRefusal?.problems.length === 1 &&
      directCycleRefusal.problems[0].code === OCCLUDER_DRAW_CYCLE &&
      cliCycle.status === 1 &&
      cliCycleOut.includes(OCCLUDER_DRAW_CYCLE) &&
      cliCycleOut.includes('cycle objects -> legwear -> objects') &&
      cycleBeforeSha === cycleAfterSha &&
      leftoverTemps.length === 0,
    `proposePlan refusal: ${directCycleRefusal?.problems[0]?.code ?? 'accepted'}; CLI exit ${cliCycle.status} (${cliCycleOut.trim().split('\n')[0] ?? ''}); config sha256 unchanged: ${cycleBeforeSha === cycleAfterSha}; temp residue: ${leftoverTemps.length}`,
  );

  // OC24: Proposal and `--write-config` without `over` are byte-identical to having no `occluders` on both the occluder chain fixture and the propose fixture.
  const chainAbsentCfgPath = join(deep, 'propose-absent.json');
  const chainNoOverCfgPath = join(deep, 'propose-no-over.json');
  const baseChainEarly = (occs?: unknown[]): string =>
    `${JSON.stringify(
      {
        key: 'occluder_chain',
        seethrough: { resolution: SIDE, steps: 30, seed: 42, offload: false },
        assemble: {
          rig_scale: 1,
          take,
          ...(occs === undefined ? {} : { occluders: occs }),
        },
      },
      null,
      2,
    )}\n`;
  writeFileSync(chainAbsentCfgPath, baseChainEarly());
  writeFileSync(chainNoOverCfgPath, baseChainEarly([declaration(d.occluderSha)]));
  const chainAbsentEarly = loadEarlyConfig(chainAbsentCfgPath, 'layers');
  const chainNoOverEarly = loadEarlyConfig(chainNoOverCfgPath, 'layers');
  const deepSrc = readPng(join(deep, 'painting.png'));
  const deepRunsAbsent = applyTakenLayers(readRuns(plateRunDir, null), deepSrc, { ...chainAbsentEarly, assemble: { ...chainAbsentEarly.assemble, plan: undefined } }, chainAbsentCfgPath);
  const deepRunsNoOver = applyTakenLayers(readRuns(plateRunDir, null), deepSrc, { ...chainNoOverEarly, assemble: { ...chainNoOverEarly.assemble, plan: undefined } }, chainNoOverCfgPath);
  const chainPropAbsent = JSON.stringify(proposeSinglePlan(deepRunsAbsent.full, { sourceW: SIDE, sourceH: SIDE, ...proposeFields(chainAbsentEarly, { w: SIDE, h: SIDE }) }), null, 2);
  const chainPropNoOver = JSON.stringify(proposeSinglePlan(deepRunsNoOver.full, { sourceW: SIDE, sourceH: SIDE, ...proposeFields(chainNoOverEarly, { w: SIDE, h: SIDE }) }), null, 2);
  const propAbsent = runProposeInProcess(makeEarlyCfg(undefined), 'cfg-absent.json');
  const writeAbsentPath = join(propDir, 'write-absent.json');
  const writeNoOverPath = join(propDir, 'write-no-over.json');
  const sharedWriteBase = `${JSON.stringify(makeEarlyCfg(undefined), null, 2)}\n`;
  writeFileSync(writeAbsentPath, sharedWriteBase);
  writeFileSync(writeNoOverPath, `${JSON.stringify(makeEarlyCfg([{ image: 'occluder.png', sha256: propOccSha, under: ['legwear'], rgb_within: 20 }]), null, 2)}\n`);
  const cliWriteAbsent = spawnSync(
    process.execPath,
    [join(root, 'cli.ts'), 'assemble', '--source', propPaintPath, '--full', propPlateRunDir, '--head', propPlateRunDir, '--config', writeAbsentPath, '--propose-plan', '--write-config', writeAbsentPath],
    { encoding: 'utf8' },
  );
  const cliWriteNoOver = spawnSync(
    process.execPath,
    [join(root, 'cli.ts'), 'assemble', '--source', propPaintPath, '--full', propPlateRunDir, '--head', propPlateRunDir, '--config', writeNoOverPath, '--propose-plan', '--write-config', writeNoOverPath],
    { encoding: 'utf8' },
  );
  const writtenNoOver = cliWriteNoOver.status === 0 && existsSync(writeNoOverPath)
    ? (JSON.parse(readFileSync(writeNoOverPath, 'utf8')) as { assemble: Record<string, unknown> })
    : null;
  if (writtenNoOver !== null) delete writtenNoOver.assemble.occluders;
  const writtenAbsent = cliWriteAbsent.status === 0 && existsSync(writeAbsentPath)
    ? (JSON.parse(readFileSync(writeAbsentPath, 'utf8')) as { assemble: Record<string, unknown> })
    : null;
  say(
    'OC31_PROPOSE_PLAN_WITHOUT_OVER_IS_BYTE_IDENTICAL',
    chainPropAbsent === chainPropNoOver &&
      JSON.stringify(propAbsent) === JSON.stringify(propWithoutOver) &&
      cliWriteAbsent.status === 0 &&
      cliWriteNoOver.status === 0 &&
      cliWriteAbsent.stdout === cliWriteNoOver.stdout &&
      writtenAbsent !== null &&
      writtenNoOver !== null &&
      JSON.stringify(writtenAbsent) === JSON.stringify(writtenNoOver),
    `occluder_chain proposal bytes equal: ${chainPropAbsent === chainPropNoOver}; two-run proposal bytes equal: ${JSON.stringify(propAbsent) === JSON.stringify(propWithoutOver)}; --write-config stdout equal: ${cliWriteAbsent.stdout === cliWriteNoOver.stdout}`,
  );
}
