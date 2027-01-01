import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import {
  assemblyConfigChanges, assemblyConfigReading, assemblyProjectionProblems, projectAssemblyConfig,
} from '../../src/assembly-reading.ts';
import { writePng } from '../../src/raster/png.ts';
import { partBoxes, figureHeight } from '../../tools/density_survey.ts';
import {
  assembleConfig, HEAD_BOX, PLAN, RESOLUTION, RIG_SCALE, writeAssembleFixture,
} from '../../fixtures/assemble_fixture.ts';
import { readRigInputs } from '../../src/build.ts';
import { stageFields } from '../../src/assemble.ts';
import {
  ANIMATIONS_FROM_SPEC, CONFIG_REQUIRES, type ConfigDoor, loadEarlyConfig, turnMovingPartPair,
} from '../../src/config.ts';
import { readParts, serializeParts } from '../../src/parts.ts';
import { readPng } from '../../src/raster/index.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';

/**
 * Where docs/AUTHORING.md §4's table of loaders disagrees with
 * `CONFIG_REQUIRES`: a loader with no row, a row for no loader, or a row whose
 * "requires" cell is not that loader's fields in order. Empty is agreement.
 */
function doorTableFaults(guide: string): string[] {
  const lines = guide.split('\n');
  const head = lines.findIndex((l) => /^\| loader \| steps \| requires \|/.test(l));
  if (head < 0) return ['docs/AUTHORING.md has no "| loader | steps | requires |" table'];
  const rows = new Map<string, string[]>();
  for (const l of lines.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    rows.set(cells[0].replace(/`/g, ''), [...(cells[2] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  }
  const faults: string[] = [];
  for (const [door, fields] of Object.entries(CONFIG_REQUIRES) as Array<[ConfigDoor, readonly string[]]>) {
    const row = rows.get(door);
    if (row === undefined) faults.push(`no row for the ${door} loader`);
    else if (row.join(',') !== fields.join(',')) faults.push(`the ${door} row requires [${row.join(', ')}]; the loader requires [${fields.join(', ')}]`);
  }
  for (const door of rows.keys()) if (!(door in CONFIG_REQUIRES)) faults.push(`a row for "${door}", which is no loader`);
  return faults;
}

export function runAssemblyConfigControls(
  dir: string,
  say: FixtureCaseReporter,
  { codes, readOr, refusals, runCli, withoutAssemblyConfig }: Pick<AssembleSuiteDependencies, 'codes' | 'readOr' | 'refusals' | 'runCli' | 'withoutAssemblyConfig'>,
): void {
  // The flat fixture's short bottomwear produces coincident drafted skirt joints at this scale.
  const initial = assembleConfig({ plan: PLAN.filter(([name]) => name !== 'bottomwear') });
  Object.assign(initial.assemble as object, { edited_parts: { dir: '.', receipts: [] } });
  writeAssembleFixture(dir, initial);
  const config = join(dir, 'config.json');
  const out = join(dir, 'out');
  const partsDir = join(out, 'rig');
  const manifest = join(partsDir, 'parts.json');
  const source = join(dir, 'painting.png');
  const runs = ['--full', join(dir, 'full'), '--head', join(dir, 'head')];
  const assembleArgs = ['assemble', '--source', source, ...runs, '--config', config, '--out', out];
  const rig = (label: string) => runCli(['rig', '--parts', partsDir, '--config', config, '--out', join(dir, label)]);
  const refusalLine = (result: { out: string }) => result.out.split('\n').find(line => /^\s*FAIL  /.test(line))?.trim() ?? 'no CLI refusal';
  const assembled = runCli(assembleArgs);
  const before = assembled.status === 0 ? readParts(manifest) : null;
  const reading = before?.assembly_config;
  const beforeText = readOr(manifest);
  const fields = reading?.fields.map(row => row.name) ?? [];
  say('AS1385_ASSEMBLE_WRITES_A_ROUND_TRIPPING_CONFIG_READING',
    assembled.status === 0 && before !== null && reading !== undefined && serializeParts(before) === beforeText &&
      ['assemble.plan', 'assemble.rig_scale', 'seethrough.head_box'].every(name => fields.includes(name)) &&
      !fields.includes('assemble') && !fields.includes('assemble.edited_parts') && !fields.includes('turn'),
    `assemble exit ${assembled.status}; ${fields.join(', ') || refusalLine(assembled)}`,
    'the normal assemble command writes a readable digest and field digests and omits the empty edit ledger');
  if (reading === undefined || before === null) return;

  const proposed = runCli(['propose', '--parts', partsDir, '--source', source, ...runs, '--no-bust', 'synthetic blocks',
    '--write-config', config, '--out', join(dir, 'proposal')]);
  const staleDetail = 'assembly config changed at config.turn; re-run assemble from the current config';
  const notes = proposed.out.split('\n').filter(line => line.startsWith('note: assembly config changed'));
  say('AS1385_PROPOSE_NAMES_THE_STALE_TURN_WITHOUT_REWRITING_PARTS',
    proposed.status === 0 && notes.join('\n') === `note: ${staleDetail}` && readOr(manifest) === beforeText,
    `propose exit ${proposed.status}; ${notes.join(' | ') || refusalLine(proposed)}`,
    'the draft adds turn relationships to a config after the parts have already been written');

  const proposedText = readOr(config);
  const staleRig = rig('stale-rig');
  const from = join(partsDir, 'parts', 'face.png');
  const editedPath = join(dir, 'edited-face.png');
  const editedPart = (): ReturnType<typeof runCli> => {
    const edited = readPng(from);
    edited.data[0] ^= 1;
    writePng(editedPath, edited);
    return runCli(['edited-part', '--config', config, '--part', 'face', '--file', editedPath, '--from', from,
      '--editor', 'synthetic control', '--parts', manifest]);
  };
  const staleEdit = editedPart();
  const namesStaleTurn = (result: ReturnType<typeof runCli>): boolean =>
    result.status === 1 && refusalLine(result).startsWith(`FAIL  ASSEMBLY_CONFIG_STALE: ${config} — ${staleDetail}`);
  say('AS1385_RIG_AND_EDITED_PART_REFUSE_THE_STALE_MANIFEST',
    namesStaleTurn(staleRig) && namesStaleTurn(staleEdit) && !existsSync(join(dir, 'stale-rig', 'rig.json')) &&
      readOr(config) === proposedText && readOr(manifest) === beforeText,
    `rig exit ${staleRig.status}, ${refusalLine(staleRig)}; edited-part exit ${staleEdit.status}, ${refusalLine(staleEdit)}`,
    'either door refuses the existing manifest before emitting a rig or appending a receipt');

  const legacy = join(dir, 'legacy');
  mkdirSync(legacy);
  cpSync(join(partsDir, 'parts'), join(legacy, 'parts'), { recursive: true });
  copyFileSync(join(partsDir, 'painting_in_rig.png'), join(legacy, 'painting_in_rig.png'));
  writeFileSync(join(legacy, 'parts.json'), withoutAssemblyConfig(beforeText));
  const legacyError = refusals(() => readRigInputs(config, legacy));
  const malformed = [
    { ...reading, sha256: 'malformed' },
    { ...reading, sha256: (reading.sha256.startsWith('0') ? '1' : '0') + reading.sha256.slice(1) },
    { ...reading, fields: reading.fields.map((row, i) => i === 0 ? { ...row, sha256: 'malformed' } : row) },
  ].map((assembly_config, i) => {
    const planted = join(dir, `malformed-${i}.json`);
    writeFileSync(planted, JSON.stringify({ ...before, assembly_config }));
    return refusals(() => readParts(planted));
  });
  say('AS1385_LEGACY_MANIFEST_LOADS_AND_INVALID_DIGESTS_ARE_NAMED',
    legacyError === null && readParts(join(legacy, 'parts.json')).assembly_config === undefined &&
      malformed.every(error => error?.problems.length === 1 && error.problems[0].code === 'PARTS_FIELD_TYPE' &&
        error.problems[0].object.endsWith(' field "assembly_config"')),
    `legacy rig inputs: ${codes(legacyError)}; malformed aggregate, mismatched aggregate and malformed field: ${malformed.map(codes).join(' | ')}`,
    'the field may be absent on older manifests; a present digest must be well formed and agree with its field digests');

  const refreshed = runCli(assembleArgs);
  const after = refreshed.status === 0 ? readParts(manifest) : null;
  const greenRig = rig('fresh-rig');
  const refreshNote = 'note: reassembled parts after changes to config.turn';
  say('AS1385_REASSEMBLE_NAMES_CHANGED_KEYS_AND_RIG_ACCEPTS_THE_REFRESHED_PARTS',
    refreshed.status === 0 && refreshed.out.split('\n').includes(refreshNote) && after?.assembly_config !== undefined &&
      after.assembly_config.sha256 !== reading.sha256 && greenRig.status === 0 && existsSync(join(dir, 'fresh-rig', 'rig.json')),
    `assemble exit ${refreshed.status}, ${refreshed.out.includes(refreshNote) ? refreshNote : refusalLine(refreshed)}; rig exit ${greenRig.status}${greenRig.status === 0 ? '' : `, ${refusalLine(greenRig)}`}`,
    'reusing the assembly output replaces its old digest and makes the actual rig command accept the new parts');
  if (after?.assembly_config === undefined) return;

  const cfg = JSON.parse(proposedText) as { motion: Record<string, unknown> };
  writeFileSync(join(dir, 'extra-motion.json'), JSON.stringify({ spec: ANIMATIONS_FROM_SPEC, animations: { settle: { duration: 1, tracks: [] } } }));
  const physics = (bone: string, strength: number) => ({
    type: 'physics', name: `${bone}_physics`, bone, rotate: 1, inertia: 0.5, strength, damping: 0.85, mass: 1, mix: 1,
  });
  const variant = (label: string, fields: Record<string, unknown>): string => {
    const at = join(dir, `${label}.json`);
    writeFileSync(at, JSON.stringify({ ...cfg, ...fields }));
    return at;
  };
  const animation = variant('animation', { motion: { ...cfg.motion, animations_from: 'extra-motion.json' } });
  const hair = variant('hair', { constraints: [physics('hairback_r0', 60)] });
  const tunedHair = variant('tuned-hair', { constraints: [physics('hairback_r0', 40)] });
  const robe = variant('robe', { constraints: [physics('hairback_r0', 40), physics('robe_r0', 60)] });
  const unchanged = [animation, hair, tunedHair].map(at => ({
    name: basename(at), same: assemblyConfigReading(at, after).sha256 === after.assembly_config?.sha256,
    error: refusals(() => readRigInputs(at, partsDir)),
  }));
  const physicsError = refusals(() => readRigInputs(robe, partsDir));
  const physicsChanges = assemblyConfigChanges(robe, after);
  const topwearMoves = (at: string) => turnMovingPartPair(loadEarlyConfig(at, 'assemble'))?.('topwear', 'face');
  say('AS1385_TURNED_RIG_INPUTS_STAY_FRESH_UNLESS_PHYSICS_ADDS_A_MOVING_PAIR',
    unchanged.every(q => q.same && q.error === null) && topwearMoves(tunedHair) === false && topwearMoves(robe) === true &&
      physicsChanges.join(',') === 'constraints.physics' && physicsError?.problems.length === 1 &&
      physicsError.problems[0].code === 'ASSEMBLY_CONFIG_STALE' && physicsError.problems[0].detail.includes('config.constraints.physics'),
    `${unchanged.map(q => `${q.name}: digest ${q.same ? 'same' : 'changed'}, rig inputs ${codes(q.error)}`).join('; ')}; added robe physics: ${physicsChanges.join(', ')}, ${codes(physicsError)}`,
    'hair already moves relative to the other parts; robe physics makes equal-depth topwear and face move relative to each other');

  const freshEdit = editedPart();
  const receipts = loadEarlyConfig(config, 'assemble').assemble.edited_parts?.receipts ?? [];
  const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  say('AS1385_EDITED_PART_WITH_FRESH_PARTS_PATH_RECORDS_THE_RECEIPT',
    freshEdit.status === 0 && freshEdit.out.includes('edited-part: part "face"') && receipts.length === 1 &&
      receipts[0].part === 'face' && receipts[0].sha256 === sha(editedPath) && receipts[0].from_sha256 === sha(from) &&
      receipts[0].sha256 !== receipts[0].from_sha256 && readOr(manifest) === serializeParts(after) &&
      assemblyConfigChanges(config, after).join(',') === 'assemble.edited_parts',
    `edited-part exit ${freshEdit.status}; ${receipts.length} receipt(s)${freshEdit.status === 0 ? '' : `, ${refusalLine(freshEdit)}`}`,
    'an explicit current parts.json allows the edit receipt to be written against the refreshed part PNG');
}

export function runAssemblyProjectionControls(say: FixtureCaseReporter): void {
  const config = {
    assemble: { rig_scale: 1, plan: PLAN, stage_map: true },
    seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX },
    constraints: [
      { type: 'physics' as const, name: 'sleeve_sway', bone: 'upper', strength: 50 },
      { type: 'ik' as const, name: 'sleeve_ik', bones: ['upper'], target: 'lower' },
    ],
    motion: {
      duration: 1,
      tracks: [],
      blink: { t: 0.5, eyes: ['eye'], squash: 0.1, still: { lash: { row: 3, bone: 'lash' } } },
    },
    limbs: {
      sleeve: {
        segments: [
          { part: 'upper', from: 'topwear', bone: 'upper' },
          { part: 'lower', from: 'topwear', bone: 'lower', joint: 'elbow', cut_band: 2 },
        ],
        layout: { after: { part: 'topwear' } },
      },
    },
  };
  const projection = projectAssemblyConfig(config);
  const good = assemblyProjectionProblems(projection.rows);
  const { constraints, motion } = projection.config;
  const limbs = Object.values(stageFields(config).limbs ?? {});
  // @ts-expect-error The assembly limb view excludes the rig-only layout field.
  const layouts = limbs.map(({ layout }) => layout);
  say('AS1390_ASSEMBLY_PROJECTION_BINDS_ITS_SELECTED_FIELDS',
    good.length === 0 && limbs.length === 1 && limbs[0].segments[1].cut_band === 2 &&
      !Object.hasOwn(limbs[0], 'layout') && layouts[0] === undefined &&
      JSON.stringify(constraints) === '[{"type":"physics","bone":"upper"}]' &&
      JSON.stringify(motion) === '{"blink":{"still":{"lash":{"bone":"lash"}}}}',
    `${Object.keys(projection.rows).length} entries; ${good.join(' | ') || 'no binding faults'}`,
    'the projection retains joint cut geometry, physics binding and the blink carrier while dropping the other rig fields');

  const unbound = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.unbound_plant': { value: true },
  });
  say('AS1390_UNBOUND_ASSEMBLY_FIELD_IS_NAMED',
    unbound.length === 1 && unbound[0] === 'config.assemble.unbound_plant is projected without a digest binding or exemption',
    unbound.join(' | '), 'adding a projected input requires a binding or an explicit exemption');

  const stageMap = projection.rows['assemble.stage_map'];
  const hashed = assemblyProjectionProblems({
    ...projection.rows,
    'digest_plant': { value: true, bindings: { 'assemble.stage_map': () => undefined } },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_A_DIGEST_BINDS_THE_FIELD',
    hashed.length === 1 && hashed[0] === 'config.assemble.stage_map has an exemption and a digest binding',
    hashed.join(' | '), 'a declared hash binding makes the exemption stale even when the digest value is absent');

  const unprojected = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.stage_map': { exemption: stageMap.exemption },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_THE_FIELD_IS_UNPROJECTED',
    unprojected.length === 1 && unprojected[0] === 'config.assemble.stage_map has an exemption but is not projected',
    unprojected.join(' | '), 'an exemption requires a corresponding selected value');
}

export function runDensityBoxControls(dir: string, say: FixtureCaseReporter): void {
  const boxFile = join(dir, 'density-box.json');
  const boxText = (height: string): string => `{"parts":[{"name":"x","x":0,"y":0,"w":1,"h":${height}}]}`;
  writeFileSync(boxFile, boxText('2'));
  const height = figureHeight(partBoxes(boxFile)).height;
  writeFileSync(boxFile, boxText('1e999'));
  let refusal = '';
  try { partBoxes(boxFile); } catch (error) { refusal = error instanceof Error ? error.message : String(error); }
  rmSync(boxFile);
  say('AS1795_DENSITY_BOX_REQUIRES_FINITE_HEIGHT',
    height === 2 && refusal === 'DENSITY_FINITE_NUMBER: h is Infinity; a finite number is required',
    JSON.stringify({ height, refusal }), 'A two-pixel box and a JSON exponent overflowing the height field.');
}

export function runAssemblyAuthoringControls(
  dir: string,
  say: FixtureCaseReporter,
  { ROOT, buildArgs, entries, filesUnder, runCli }: Pick<AssembleSuiteDependencies, 'ROOT' | 'buildArgs' | 'entries' | 'filesUnder' | 'runCli'>,
): void {
  // AUTHORING §4's table against the loaders' one statement of what they require.
  const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
  const tableFaults = doorTableFaults(guide);
  const assembleRow = guide.split('\n').find((l) => l.startsWith('| `assemble` |')) ?? '';
  const plantedFaults = doorTableFaults(guide.replace(assembleRow, assembleRow.replace(', `assemble.plan`', '')));
  say(
    'AS15_AUTHORING_S_TABLE_OF_WHAT_EACH_STEP_REQUIRES_IS_THE_LOADERS',
    tableFaults.length === 0 && plantedFaults.length === 1 && plantedFaults[0].includes('assemble'),
    `${Object.keys(CONFIG_REQUIRES).length} loader row(s) equal CONFIG_REQUIRES: ${tableFaults.length === 0 ? 'yes' : tableFaults.join('; ')}; the assemble row without assemble.plan -> ${plantedFaults.join('; ') || 'not caught'}`,
    'issue #20: the step list said what the config held at each step in prose, twice, and plain assemble required four sections no step before it writes; the loaders now take their required keys from one constant and the guide is held to it',
  );

  // The README's order on the flat fixture, as far as the fixture can go:
  // a fresh config, --propose-plan pasted, then plain assemble. Past this the
  // fixture's 14x24 skirt makes a proposal rig refuses (RIG_CHAIN_POINTS),
  // so the whole loop is run on the fetched examples (RL01).
  const fresh = join(dir, 'fresh');
  const early: Record<string, unknown> = { key: 'fresh', seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: RIG_SCALE } };
  writeAssembleFixture(fresh, early);
  const freshArgs = (config: string, out: string | null): string[] => [
    'assemble', ...(out === null ? ['--propose-plan'] : []), '--source', join(fresh, 'painting.png'), '--full', join(fresh, 'full'), '--head', join(fresh, 'head'), '--config', join(fresh, config), ...(out === null ? [] : ['--out', join(fresh, out)]),
  ];
  const noPlan = runCli(freshArgs('config.json', 'noplan'));
  const noPlanLine = noPlan.out.split('\n').find((l) => l.includes('FAIL  CONFIG_FIELD_PRESENT: config.assemble.plan')) ?? '';
  const proposed = runCli(freshArgs('config.json', null));
  const proposal = proposed.status === 0 ? (JSON.parse(proposed.out) as { plan: unknown; extend_below_crop: unknown }) : null;
  const planned = { ...early, assemble: { rig_scale: RIG_SCALE, plan: proposal?.plan, extend_below_crop: proposal?.extend_below_crop } };
  writeFileSync(join(fresh, 'planned.json'), JSON.stringify(planned));
  const assembled = runCli(freshArgs('planned.json', 'work'));
  const wrote = filesUnder(join(fresh, 'work'));
  const buildEarly = runCli(buildArgs(fresh, join(fresh, 'built'), 'planned.json'));
  const buildLine = buildEarly.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  CONFIG_FIELD_PRESENT: config.bones')) ?? '';
  say(
    'AS16_A_FRESH_CONFIG_WITH_ITS_PLAN_PASTED_ASSEMBLES_AND_BUILD_STILL_ASKS_THE_FULL_LOADER',
    noPlan.status === 1 &&
      noPlanLine.includes('assemble --propose-plan') &&
      !existsSync(join(fresh, 'noplan')) &&
      proposal !== null &&
      assembled.status === 0 &&
      wrote.includes(join('rig', 'parts.json')) &&
      wrote.filter((f) => f.startsWith(join('rig', 'parts'))).length === (proposal.plan as unknown[]).length + 1 &&
      buildEarly.status === 1 &&
      buildLine !== '' &&
      buildEarly.out.includes('build: stopped at assemble; no later stage ran') &&
      entries(join(fresh, 'built')).length === 0,
    `key + seethrough + rig_scale, no plan -> exit ${noPlan.status}, "${noPlanLine.trim()}"; --propose-plan pasted -> assemble exit ${assembled.status}, wrote ${wrote.length} file(s); ` +
      `the same config to build -> exit ${buildEarly.status}, "${buildLine.trim()}", --out holds [${entries(join(fresh, 'built')).join(', ')}]`,
    'issue #20: assemble reads the plan and the See-through block and nothing of the rig, so it reads through the early door; build runs rig next, so it still asks the full loader before its assemble writes anything',
  );
}
