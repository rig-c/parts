import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { flatPainting, HEAD_LAYERS, limbConfig, LIMB_FULL, writeAssembleFixture } from '../../fixtures/assemble_fixture.ts';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { configWriteFixture, configWriteProposal } from '../../fixtures/configwrite.ts';
import { assembleStage, rigStage } from '../../src/build.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { loadConfig, type Blink } from '../../src/config.ts';
import { mergeConfigProposal, type ConfigJson } from '../../src/configwrite.ts';
import type { PartsError } from '../../src/errors.ts';
import { GUIDE_DOC, guideRule } from '../../src/guide.ts';
import { KEYPOINTS_SPACE, KEYPOINTS_SPEC } from '../../src/keypoints.ts';
import { PROPOSAL_CONFIG_SECTIONS, type Proposal } from '../../src/propose.ts';
import { runConfigWriteChecks } from '../../tools/check_configwrite.ts';
import { readConfigWriteTarget, stageConfigWrite } from '../../tools/configwrite.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type RunCli = (args: string[]) => { status: number; out: string };
type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;

// ---- Issue #679: destination attachment ownership and reference resolution -----------------------------------------

function runOnlyMissing679Checks(
  dir: string,
  say: (name: string, ok: boolean, detail: string) => void,
  runCli: RunCli,
  refusals: Refusals,
  codes: Codes,
  suiteRigc: () => string,
  spawnRigc: RigcSpawn,
): void {
  const cfg = limbConfig();
  const assembly = cfg.assemble as { plan: Array<[string, string, string]> };
  assembly.plan = [...assembly.plan.map(([n, run, tag]): [string, string, string] => [n === 'arm' ? 'handwear_r' : n, run, tag]), ['face', 'head', 'face']];
  const limbs = cfg.limbs as Record<string, { segments: Array<{ from: string }> }>;
  for (const s of limbs.arm_r.segments) s.from = 'handwear_r';
  (cfg.regions as Record<string, string>).face = 'hip';
  cfg.motion = { duration: 1, tracks: [{ bone: 'hip', prop: 'rotate', amp: 0, base: 0, period: 1, phase: 0 }] };
  const fixture = join(dir, 'only-missing-679');
  writeAssembleFixture(fixture, cfg, flatPainting(), { full: LIMB_FULL, head: HEAD_LAYERS });
  const config = join(fixture, 'config.json'), parts = join(fixture, 'assembled');
  assembleStage({ source: join(fixture, 'painting.png'), full: join(fixture, 'full'), head: join(fixture, 'head'), config, seam: 'near-white', project: 'core' },
    { partsJson: join(parts, 'parts.json'), partsDir: join(parts, 'parts'), recomposite: join(parts, 'recomposite.png'), errorMap: join(parts, 'error.png') }, () => {});
  const original = readFileSync(config, 'utf8'), mtime = statSync(config).mtimeMs;
  const rig = (label: string): PartsError | null => refusals(() => rigStage({ config, parts, out: join(fixture, `rig-${label}`) }, rigcRunnerAt(suiteRigc(), spawnRigc), join(fixture, `scratch-${label}`), () => {}));
  const before = rig('before');
  const joints = { neck: [64, 12], r_shoulder: [30, 20], r_elbow: [30, 60], r_wrist: [30, 100], r_hip: [68, 20], r_knee: [68, 60], r_ankle: [68, 100], l_hip: [96, 20], l_knee: [96, 60], l_ankle: [96, 100] };
  const keypoints = join(fixture, 'keypoints.json');
  writeFileSync(keypoints, JSON.stringify({ spec: KEYPOINTS_SPEC, space: KEYPOINTS_SPACE, width: 128, height: 128, source: 'flat-block joint coordinates', people: [{ id: 'a', joints: Object.fromEntries(Object.entries(joints).map(([k, at]) => [k, { state: 'observed', at }])) }] }));
  const out = join(fixture, 'propose');
  const receipt = join(out, 'propose-write-config.json');
  const write = (withKeypoints: boolean) => runCli(['propose', '--parts', parts, '--source', join(fixture, 'painting.png'), '--out', out, '--write-config', config, '--only-missing', ...(withKeypoints ? ['--keypoints', keypoints] : []), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  for (const withKeypoints of [false, true]) {
    const r = write(withKeypoints);
    const notes = r.out.split('\n').filter((l) => l.startsWith('note: --only-missing:'));
    const after = rig(withKeypoints ? 'with' : 'without');
    const armNote = notes.filter((n) => n.includes('part "handwear_r"') && n.includes('config.limbs.arm_r'));
    const prop = existsSync(join(out, 'proposal.json')) ? JSON.parse(readFileSync(join(out, 'proposal.json'), 'utf8')) as { limbs?: unknown; notes: string[] } : null;
    say(`MW679_${withKeypoints ? 'KEYPOINTS' : 'NO_KEYPOINTS'}_KEEPS_A_LIMB_CONFIG_BYTES_MTIME_AND_RIG_GREEN`,
      before === null && after === null && r.status === 0 && original === readFileSync(config, 'utf8') && statSync(config).mtimeMs === mtime && armNote.length === 1 && prop !== null && (withKeypoints ? prop.limbs !== undefined : prop.limbs === undefined) && prop.notes.some((n) => n.includes('--only-missing: skipped part "handwear_r"')),
      `propose exit ${r.status}; bytes unchanged ${original === readFileSync(config, 'utf8')}; mtime unchanged ${statSync(config).mtimeMs === mtime}; baseline rig ${codes(before)}, result rig ${codes(after)}; arm skip notes ${armNote.length}; ${r.status === 0 ? notes.join(' | ') : r.out}`);
  }

  const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const readReceipt = () => existsSync(receipt) ? JSON.parse(readFileSync(receipt, 'utf8')) as unknown : null;
  const expected = () => ({
    spec: 'rig-parts-propose-write-config/1', operation: 'propose --write-config',
    keypoints: { file: 'keypoints.json', sha256: sha(keypoints) }, config: { file: 'config.json', sha256: sha(config) },
  });
  const first = readReceipt();
  const firstExpected = expected();
  const sameMeaning = JSON.stringify(JSON.parse(readFileSync(keypoints, 'utf8')), null, 2) + '\n';
  writeFileSync(keypoints, sameMeaning);
  const reformatted = write(true);
  const second = readReceipt();
  const secondExpected = expected();
  const matches = (actual: unknown, wanted: ReturnType<typeof expected>) => JSON.stringify(actual) === JSON.stringify(wanted);
  say('MW1693_RECEIPT_BINDS_RAW_KEYPOINTS_AND_CONFIG_BYTES',
    reformatted.status === 0 && matches(first, firstExpected) && matches(second, secondExpected) &&
      firstExpected.keypoints.sha256 !== secondExpected.keypoints.sha256 && firstExpected.config.sha256 === secondExpected.config.sha256,
    `reformatted exit ${reformatted.status}; first receipt matches files ${matches(first, firstExpected)}; second matches files ${matches(second, secondExpected)}; keypoints hash changed ${firstExpected.keypoints.sha256 !== secondExpected.keypoints.sha256}; config hash unchanged ${firstExpected.config.sha256 === secondExpected.config.sha256}`);
  const unkeyed = write(false);
  say('MW1693_NO_KEYPOINTS_CLEARS_PREVIOUS_RECEIPT', second !== null && unkeyed.status === 0 && !existsSync(receipt),
    `prior receipt ${second !== null}; unkeyed write exit ${unkeyed.status}; receipt remains ${existsSync(receipt)}`);
  const regreen = write(true);
  const seeded = regreen.status === 0 && matches(readReceipt(), expected());
  writeFileSync(keypoints, '{');
  const refused = write(true);
  const refusedClean = !existsSync(receipt);
  say('MW1693_REFUSED_WRITE_CLEARS_PREVIOUS_RECEIPT', seeded && refused.status === 1 && refused.out.includes('KEYPOINTS_IS_JSON:') && refusedClean && readFileSync(config, 'utf8') === original,
    `prior receipt ${seeded}; invalid JSON exit ${refused.status}; named refusal ${refused.out.includes('KEYPOINTS_IS_JSON:')}; receipt remains ${!refusedClean}`);
  writeFileSync(keypoints, sameMeaning);
  const seedLate = write(true).status === 0 && matches(readReceipt(), expected());
  const overlay = join(out, 'render', 'landmarks.png');
  rmSync(overlay);
  mkdirSync(overlay);
  const partial = write(true);
  say('MW1693_PROPOSAL_ARTIFACT_FAILURE_CLEARS_PREVIOUS_RECEIPT', seedLate && partial.status === 1 && partial.out.includes('CONFIG_WRITE_FAILED:') && !existsSync(receipt) && readFileSync(config, 'utf8') === original,
    `prior receipt ${seedLate}; overlay path is a directory: exit ${partial.status}; named refusal ${partial.out.includes('CONFIG_WRITE_FAILED:')}; receipt remains ${existsSync(receipt)}`);
  writeFileSync(receipt, original);
  const collision = runCli(['propose', '--parts', parts, '--source', join(fixture, 'painting.png'), '--out', out, '--write-config', receipt, '--keypoints', keypoints]);
  say('MW1693_RECEIPT_PATH_CANNOT_BE_THE_CONFIG_DESTINATION',
    collision.status === 1 && collision.out.includes('PROPOSE_WRITE_CONFIG_RECEIPT:') && readFileSync(receipt, 'utf8') === original,
    `config at the reserved receipt path: exit ${collision.status}; named refusal ${collision.out.includes('PROPOSE_WRITE_CONFIG_RECEIPT:')}; config preserved ${readFileSync(receipt, 'utf8') === original}`);

  const raw = configWriteFixture();
  const prop = configWriteProposal();
  const make = (meshes: Record<string, unknown>, regions: Record<string, string> = {}): ReturnType<typeof mergeConfigProposal> & { notes: string[] } => {
    const p = { ...prop, meshes: meshes as unknown as Proposal['meshes'], regions, notes: [] as string[] };
    const result = mergeConfigProposal(raw, { kind: 'proposal-missing', proposal: p, parts: [] });
    return { ...result, notes: p.notes };
  };
  const rejected = (name: string, mesh: unknown, bone: string, region = false): void => {
    const r = region ? make({}, { [name]: bone }) : make({ [name]: mesh });
    say(`MW679_${name.toUpperCase()}_IS_SKIPPED_WITH_ITS_REFERENCE_NAMED`, r.changes.length === 0 && r.edits.length === 0 && JSON.stringify(r.config) === JSON.stringify(raw) && r.notes.length === 1 && r.notes[0].includes(`part "${name}"`) && r.notes[0].includes(`"${bone}"`),
      `${r.changes.length} changes, ${r.edits.length} edits; ${r.notes.join(' | ')}`);
  };
  rejected('foreign_region', null, 'leg_r0', true);
  rejected('foreign_chain', { grid: 8, r: 1, segments: ['draft_chain'] }, 'draft_chain');
  rejected('foreign_tuple', { grid: 8, r: 1, segments: [['draft_bone', [0, 0], [0, 8]]] }, 'draft_bone');
  const auto = { ...syntheticPolicy(4), motion: { maxLocalDeformation: 1 }, regions: [{ name: 'local', shape: 'circle', cx: 8, cy: 8, r: 4, maxEdgeLength: 4, transition: 0, grade: 0, minArtSamples: 1, bone: 'body', band: 0 }] };
  rejected('foreign_auto_bone', { auto: { ...auto, regions: [{ ...auto.regions[0], bone: 'draft_bone' }] }, r: 1, segments: ['hem'] }, 'draft_bone');
  rejected('foreign_auto_influence', { auto: { ...auto, protect: { influences: ['draft_bone'] } }, r: 1, segments: ['hem0'] }, 'draft_bone');
  rejected('foreign_auto_region', { auto: { ...auto, protect: { regionBoundaries: ['draft_region'] } }, r: 1, segments: ['hem'] }, 'draft_region');
  rejected('foreign_contour_bone', { contour: { tolerance: 0, margin: 1, spacing: 4, regions: [{ name: 'local', shape: 'circle', cx: 8, cy: 8, r: 4, spacing: 4, band: 0, bone: 'draft_bone' }] }, r: 1, segments: ['hem'] }, 'draft_bone');
  const valid = make({ chain: { grid: 8, r: 1, segments: ['hem'] }, link: { grid: 8, r: 1, segments: ['hem1'] }, tuple: { grid: 8, r: 1, segments: [['body', [0, 0], [0, 8]]] }, automatic: { auto: { ...auto, protect: { influences: ['hem0', 'root'], regionBoundaries: ['local'] } }, r: 1, segments: ['hem'] } }, { root_region: 'root' });
  say('MW679_CONFIG_CHAINS_EXPANDED_LINKS_ROOT_AND_LOCAL_AUTO_REGIONS_RESOLVE', valid.changes.length === 5 && valid.notes.length === 0,
    `${valid.changes.length} entries added; notes ${JSON.stringify(valid.notes)}; chain, link, explicit bone, root and local auto references read by the loader`);
  const patchRaw = structuredClone(raw);
  (patchRaw.assemble as Record<string, unknown>).patches = [{ name: 'painted', box: [0, 0, 8, 8], alpha: 'box', draw: 'front' }];
  const p = { ...prop, meshes: { painted: { grid: 8, r: 1, segments: ['body'] } }, regions: {}, notes: [] as string[] };
  const patch = mergeConfigProposal(patchRaw, { kind: 'proposal-missing', proposal: p, parts: [{ name: 'painted', from: 'painting:patch' }] });
  say('MW679_PATCH_OWNERSHIP_NEVER_DRAFTS_A_MESH', patch.changes.length === 0 && patch.edits.length === 0 && p.notes.length === 1 && p.notes[0].includes('assemble.patches') && p.notes[0].includes('always a region'), `${patch.changes.length} changes; ${p.notes.join(' | ')}`);
  const missingRaw = structuredClone(raw);
  (missingRaw.assemble as Record<string, unknown>).plan = [['sleeves', 'full', 'handwear-r']];
  const missingProp = { ...prop, meshes: {}, regions: { drape_r: 'absent', hand_r: 'body' }, notes: [] as string[] };
  const selected = mergeConfigProposal(missingRaw, { kind: 'proposal-missing', proposal: missingProp, parts: [{ name: 'drape_r', from: 'full:drape-r' }, { name: 'hand_r', from: 'full:hand-r' }] });
  say('MW679_A_SKIPPED_SPLIT_ENTRY_GETS_NO_PLAN_ROW_WHILE_A_RESOLVABLE_SIBLING_IS_ADDED',
    JSON.stringify((selected.config.assemble as { plan: ConfigJson }).plan) === JSON.stringify([['sleeves', 'full', 'handwear-r'], ['hand_r', 'full', 'hand-r']]) && selected.changes.length === 2 && !Object.hasOwn(selected.config.regions as object, 'drape_r') && missingProp.notes.some((n) => n.includes('"absent"')),
    `${JSON.stringify(selected.changes)}; ${missingProp.notes.join(' | ')}`);
}
// ---- End issue #679 controls --------------------------------------------------------------------------------------

/** #356 standalone controls also run through the shared tally and CI shards. */
function runConfigWriteSuite(
  ROOT: string,
  runCli: RunCli,
  refusals: Refusals,
  codes: Codes,
  suiteRigc: () => string,
  spawnRigc: RigcSpawn,
): number {
  section('config-write: owned proposal fields and staged replacement');
  const { say, bad } = counter();
  const dir = temp('config-write');
  try {
    const morePath1304 = join(dir, 'blink-more-1304.json');
    const initial1304 = configWriteFixture();
    writeFileSync(morePath1304, `${JSON.stringify(initial1304, null, 2)}\n`);
    const proposal1304 = configWriteProposal();
    const authoredBlink1304: Blink = { t: 1.3, more: [2.3, 3.3], eyes: ['eye'], brows: ['eye'], squash: 0.12, brow_drop: 1 };
    proposal1304.motion.blink = authoredBlink1304;
    const staged1304 = stageConfigWrite(readConfigWriteTarget(morePath1304), { kind: 'proposal', proposal: proposal1304, sections: PROPOSAL_CONFIG_SECTIONS });
    try { staged1304.commit(); } finally { staged1304.cancel(); }
    const written1304 = loadConfig(morePath1304).motion.blink;
    say('CWP1304_WRITEBACK_PRESERVES_SCALAR_T_AND_EVERY_MORE_ENTRY',
      written1304?.t === 1.3 && JSON.stringify(written1304.more) === '[2.3,3.3]' &&
        JSON.stringify(written1304) === JSON.stringify(proposal1304.motion.blink),
      JSON.stringify(written1304),
      'issue #1304: actual staged proposal replacement and the full loader retain the scalar and ordered extra times');
    const beforeBad1304 = readFileSync(morePath1304, 'utf8');
    const badProposal1304 = structuredClone(proposal1304);
    const invalidBlink1304: Blink = { ...authoredBlink1304, more: [3.3, 2.3] };
    badProposal1304.motion.blink = invalidBlink1304;
    const badWrite1304 = refusals(() => stageConfigWrite(readConfigWriteTarget(morePath1304), { kind: 'proposal', proposal: badProposal1304, sections: PROPOSAL_CONFIG_SECTIONS }));
    say('CWP1304_INVALID_MORE_WRITEBACK_REFUSES_WITHOUT_REPLACING_CONFIG',
      badWrite1304?.problems.length === 1 && badWrite1304.problems[0].code === 'CONFIG_BLINK_MORE_TIMES' &&
        badWrite1304.problems[0].object === 'config.motion.blink.more[1]' && readFileSync(morePath1304, 'utf8') === beforeBad1304,
      JSON.stringify(badWrite1304?.problems ?? null),
      'issue #1304: a nonincreasing proposed list is rejected by the writer validation before the existing config can be replaced');
    runConfigWriteChecks(dir, (name, ok, detail) => say(name, ok, detail, 'the same pure merge, filesystem and CLI controls as tools/check_configwrite.ts'));
    runOnlyMissing679Checks(dir,
      (name, ok, detail) => say(name, ok, detail, 'issue #679: destination attachment coverage, resolvable entries only, and unchanged limb config bytes and rig gate'),
      runCli, refusals, codes, suiteRigc, spawnRigc);
    const guide = readFileSync(join(ROOT, GUIDE_DOC), 'utf8');
    for (const code of ['CONFIG_WRITE_TARGET', 'CONFIG_WRITE_CHANGED', 'CONFIG_WRITE_FAILED', 'PROPOSE_WRITE_CONFIG_RECEIPT']) {
      const answer = runCli(['guide', code]);
      const row = guideRule(guide, code);
      const planted = guideRule(guide.split('\n').filter((l) => !l.includes(`<a id="${code}"></a>`)).join('\n'), code);
      say(`GW_${code}`, answer.status === 0 && 'lines' in row && answer.out === row.lines.join('\n') + '\n' && !('lines' in planted),
        `guide ${code}: exit ${answer.status}; planted missing row: ${'lines' in planted ? 'still answered' : 'refused'}`,
        'each newly emitted writer refusal has a callable guide row; deleting that row is a negative control');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runConfigWriteSuite };
