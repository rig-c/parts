import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NO_EYE_PARTS, STRAND_RIG, type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import { rigConfig, type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { rigStage } from '../../src/build.ts';
import { DEFAULT_PAGE_EDGES, type RigcRunner } from '../../src/check.ts';
import { loadConfig, loadConfigAndAnimations, parseConfig } from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { propose, type readPartSet as originalReadPartSet } from '../../src/propose.ts';
import { type Temp, type Refusals, type Codes, type RunCli, type ProposalConfig, build } from './config-shared.ts';

/** Issue #35: a blink group with no members, and brows stated without their drop, are the loader's refusals — before rig or build starts rigc. */
function runBlinkConfigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  ROOT: string,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  writeProposeFixture: typeof originalWriteProposeFixture,
  readPartSet: typeof originalReadPartSet,
  proposalConfig: ProposalConfig,
): void {
  const blinkCfg = (edit: (b: Record<string, unknown>) => void): Record<string, unknown> => {
    const c = minimalConfig();
    edit((c.motion as Record<string, unknown>).blink as Record<string, unknown>);
    return c;
  };
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  // Issue #1304: t remains the first scalar time; more is explicitly optional.
  const scalar1304 = parseConfig(blinkCfg(() => {})).motion.blink;
  const more1304 = parseConfig(blinkCfg((b) => { b.more = [2, 3]; })).motion.blink;
  say(
    'CF1304_MORE_TIMES_LOAD_WITHOUT_REPLACING_SCALAR_T_OR_INVENTING_A_LIST',
    scalar1304?.t === 1.5 && !Object.hasOwn(scalar1304, 'more') &&
      more1304?.t === 1.5 && JSON.stringify(more1304.more) === '[2,3]',
    `absent ${JSON.stringify(scalar1304)}; declared ${JSON.stringify(more1304)}`,
    'issue #1304: omission preserves the scalar-only shape; a nonempty increasing list loads in its declared order',
  );
  const morePlants1304: Array<[string, unknown, string]> = [
    ['CF1304_MORE_NONARRAY', 2, 'more'],
    ['CF1304_MORE_NULL', null, 'more'],
    ['CF1304_MORE_OBJECT', { t: 2 }, 'more'],
    ['CF1304_MORE_EMPTY', [], 'more'],
    ['CF1304_MORE_NONNUMBER', ['2'], 'more[0]'],
    ['CF1304_MORE_NAN', [2, NaN], 'more[1]'],
    ['CF1304_MORE_INFINITY', [2, Infinity], 'more[1]'],
    ['CF1304_MORE_NEGATIVE_INFINITY', [-Infinity], 'more[0]'],
    ['CF1304_MORE_DUPLICATE', [2, 2], 'more[1]'],
    ['CF1304_MORE_DECREASING', [3, 2], 'more[1]'],
    ['CF1304_MORE_EQUALS_T', [1.5], 'more[0]'],
    ['CF1304_MORE_BEFORE_T', [1.4], 'more[0]'],
    ['CF1304_MORE_SPARSE_ENTRY', Array(1), 'more[0]'],
  ];
  for (const [name, value, field] of morePlants1304) {
    // Parse the object directly: JSON.stringify would turn nonfinite values into null.
    const err = refusals(() => parseConfig(blinkCfg((b) => { b.more = value; })));
    const problem = one(err);
    say(name,
      problem?.code === 'CONFIG_BLINK_MORE_TIMES' && problem.object === `config.motion.blink.${field}`,
      `${String(value)} -> ${problem === null ? codes(err) : `${problem.code}: ${problem.object} — ${problem.detail}`}`,
      'issue #1304: each independently planted invalid list names more or its offending entry; sorting, deduplication and fallback would hide the input error',
    );
  }
  const arrayT1304 = one(refusals(() => parseConfig(blinkCfg((b) => { b.t = [1.5, 2]; }))));
  say('CF1304_T_STAYS_SCALAR',
    arrayT1304?.code === 'CONFIG_FIELD_TYPE' && arrayT1304.object === 'config.motion.blink.t',
    JSON.stringify(arrayT1304), 'issue #1304: more does not widen or replace the existing scalar t contract');
  const stillMore1304 = refusals(() => parseConfig(blinkCfg((b) => {
    b.more = [2]; b.still = { face: { row: 3, bone: 'head' } };
  })));
  const stillMoreGood1304 = refusals(() => parseConfig(blinkCfg((b) => {
    b.more = [2]; b.still = { face: { row: 3, bone: 'chest' } };
  })));
  say('CF1304_STILL_CUTOFF_NAMES_EVERY_BLINK_ENTRY',
    stillMoreGood1304 === null && stillMore1304?.problems.length === 2 &&
      stillMore1304.problems.every(p => p.code === 'CONFIG_STILL_OFF_THE_BLINK') &&
      stillMore1304.problems[0].object.endsWith('(config.motion.blink.t)') &&
      stillMore1304.problems[1].object.endsWith('(config.motion.blink.more[0])'),
    JSON.stringify(stillMore1304?.problems),
    'issue #1304: one shared still group failure names both owning blinks; the same cut on a non-eye bone loads');
  const noEyes = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = []))));
  const noBrows = refusals(() => parseConfig(blinkCfg((b) => (b.brows = []))));
  const eyesOnly = refusals(() => parseConfig(blinkCfg((b) => {
    delete b.brows;
    delete b.brow_drop;
  })));
  const noBlink = refusals(() => parseConfig((() => {
    const c = minimalConfig();
    delete (c.motion as Record<string, unknown>).blink;
    return c;
  })()));
  const e = one(noEyes);
  const b = one(noBrows);
  say(
    'CF30_AN_EMPTY_BLINK_GROUP_IS_REFUSED_BY_NAME_AND_A_BLINK_WITHOUT_BROWS_OR_NO_BLINK_LOADS',
    e?.code === 'CONFIG_BLINK_GROUP_MEMBERS' &&
      e.object === 'config.motion.blink.eyes' &&
      e.detail.includes('eyewhite-r / eyewhite-l') &&
      e.detail.includes('leave config.motion.blink out') &&
      b?.code === 'CONFIG_BLINK_GROUP_MEMBERS' &&
      b.object === 'config.motion.blink.brows' &&
      b.detail.includes('eyebrow-r / eyebrow-l') &&
      eyesOnly === null &&
      noBlink === null,
    `eyes [] -> ${e === null ? codes(noEyes) : `${e.code}: ${e.object} — ${e.detail}`}; brows [] -> ${codes(noBrows)}; no brows and no brow_drop -> ${codes(eyesOnly)}; no blink -> ${codes(noBlink)}`,
    'issue #35: rigc refuses a group with no members (group "eyes" declares no members), but at the rig gate, one stage after the input that was wrong; the loader names the field and the tags that would have filled it, and the two shapes the proposer now writes — eyes only, and no blink — both load',
  );

  const dropless = one(refusals(() => parseConfig(blinkCfg((b) => delete b.brow_drop))));
  const browless = one(refusals(() => parseConfig(blinkCfg((b) => delete b.brows))));
  say(
    'CF31_BROWS_AND_BROW_DROP_ARE_STATED_TOGETHER_OR_NOT_AT_ALL',
    dropless?.code === 'CONFIG_BLINK_BROWS_PAIRED' && dropless.object === 'config.motion.blink.brow_drop' && browless?.code === 'CONFIG_BLINK_BROWS_PAIRED' && browless.object === 'config.motion.blink.brows',
    `brows without brow_drop -> ${dropless === null ? 'not one refusal' : `${dropless.code} ${dropless.object}`}; brow_drop without brows -> ${browless === null ? 'not one refusal' : `${browless.code}: ${browless.object} — ${browless.detail}`}`,
    'brows became optional so an eyebrow-less figure can be stated; without the pairing, a drop with no brows would be a value nothing reads and brows with no drop a value the idle would have to invent',
  );

  const twiceEyes = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = ['head', 'head']))));
  // hip, not chest: the fixture keys chest.translatey with a single track, so
  // a brows group naming chest is also two tracks on one property (issue #49).
  const thriceBrows = refusals(() => parseConfig(blinkCfg((b) => (b.brows = ['head', 'hip', 'head', 'head']))));
  const bothOnce = refusals(() => parseConfig(blinkCfg((b) => (b.eyes = ['head', 'chest']))));
  const te = one(twiceEyes);
  const tb = one(thriceBrows);
  say(
    'CF40_A_BLINK_GROUP_NAMING_A_BONE_TWICE_IS_REFUSED_BY_NAME_WITH_ITS_INDICES',
    te?.code === 'CONFIG_BLINK_GROUP_UNIQUE' &&
      te.object === 'config.motion.blink.eyes' &&
      te.detail.startsWith('names "head" twice (at [0], [1]); each bone is named once') &&
      tb?.code === 'CONFIG_BLINK_GROUP_UNIQUE' &&
      tb.object === 'config.motion.blink.brows' &&
      tb.detail.startsWith('names "head" 3 times (at [0], [2], [3])') &&
      bothOnce === null,
    `eyes ["head", "head"] -> ${te === null ? codes(twiceEyes) : `${te.code}: ${te.object} — ${te.detail}`}; brows ["head", "hip", "head", "head"] -> ${tb === null ? codes(thriceBrows) : `${tb.code}: ${tb.detail.slice(0, 40)}…`}; eyes ["head", "chest"] -> ${codes(bothOnce)}`,
    'issue #45: rigc refuses a group naming a member twice, but at the rig gate; the loader names the group, the bone and every index it sits at, once per repeated bone, and two distinct members still load',
  );

  // Issue #49: two tracks keying one bone property. The three shapes, each a
  // refusal naming the property and both tracks by their config paths.
  const withTracks = (...extra: Array<Record<string, unknown>>): Record<string, unknown> => {
    const c = minimalConfig();
    ((c.motion as Record<string, unknown>).tracks as unknown[]).push(...extra);
    return c;
  };
  const sine = (bone: string, prop: string): Record<string, unknown> => ({ bone, prop, amp: 1, period: 4, phase: 0 });
  const twoSingles = one(refusals(() => parseConfig(withTracks(sine('head', 'rotate'), sine('head', 'rotate')))));
  const besideEyes = one(refusals(() => parseConfig(withTracks(sine('head', 'scaley')))));
  const besideLink = one(refusals(() => parseConfig(withTracks(sine('hem1', 'rotate')))));
  // The positive half: another property on the same bones (translatex beside the brows' translatey, scaley on a chain link), and every public example config as tracked.
  const otherProps = refusals(() => parseConfig(withTracks(sine('head', 'translatex'), sine('hem1', 'scaley'))));
  const sampleInput = validationInput(ROOT);
  const examples = sampleInput === null ? [] : [{ k: 'validation', err: refusals(() => loadConfig(join(sampleInput, 'config.json'))) }];
  const keyedOnce = (q: Problem | null, target: string, first: string, second: string): boolean =>
    q?.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE' && q.object === `bone property "${target}"` && q.detail.startsWith(`is keyed by 2 tracks: ${first} and ${second}; one track per bone property is required`);
  say(
    'CF42_TWO_TRACKS_ON_ONE_BONE_PROPERTY_ARE_REFUSED_NAMING_THE_PROPERTY_AND_BOTH_TRACKS',
    keyedOnce(twoSingles, 'head.rotate', 'config.motion.tracks[2]', 'config.motion.tracks[3]') &&
      keyedOnce(besideEyes, 'head.scaley', 'config.motion.tracks[2]', "config.motion.blink.eyes[0] (the blink's eyes group, which keys scaley on every member)") &&
      keyedOnce(besideLink, 'hem1.rotate', 'config.motion.tracks[1] (chain "hem", link 1)', 'config.motion.tracks[2]') &&
      otherProps === null &&
      examples.length > 0 &&
      examples.every((e) => e.err === null),
    `two singles on head.rotate -> ${twoSingles === null ? 'not one refusal' : `${twoSingles.code}: ${twoSingles.object} — ${twoSingles.detail}`}; a single on head.scaley beside the eyes group -> ${besideEyes === null ? 'not one refusal' : `${besideEyes.object}: ${besideEyes.detail.slice(0, 130)}…`}; a single on hem1.rotate beside the hem chain -> ${besideLink === null ? 'not one refusal' : `${besideLink.object}: ${besideLink.detail.slice(0, 90)}…`}; head.translatex and hem1.scaley -> ${codes(otherProps)}; ${examples.map((e) => `examples/${e.k}/config.json -> ${codes(e.err)}`).join(', ')}`,
    'issue #49: rigc refuses two tracks on one bone property (animation "idle" has two tracks on <bone>.<property>), but at the rig gate; the loader knows every track idleMotion writes — a chain keys rotate on each link, the eyes group scaley and the brows group translatey on each member — so it names the property and both tracks first, and a track on another property of the same bone still loads',
  );

  // The same forged config at rig and at build, with runners that count: the refusal must come before any rigc process.
  const dir = temp('blink-config');
  try {
    writeProposeFixture(dir, NO_EYE_PARTS, STRAND_RIG, true);
    const clean = proposalConfig(NO_EYE_PARTS, propose(readPartSet(dir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const forged = { ...clean, motion: { ...(clean.motion as Record<string, unknown>), blink: { t: 2.3, eyes: [], brows: [], squash: 0.12, brow_drop: 1.2 } } };
    writeFileSync(join(dir, 'clean.json'), JSON.stringify(clean));
    writeFileSync(join(dir, 'forged.json'), JSON.stringify(forged));
    const calls: string[] = [];
    const counting = (label: string): RigcRunner => (args) => {
      calls.push(`${label} ${args[0] ?? ''}`);
      return { status: 1, out: 'counting runner: no rigc here' };
    };
    const scratch = join(dir, 'scratch');
    mkdirSync(scratch, { recursive: true });
    const quiet = (): void => {};
    const atRig = refusals(() => rigStage({ config: join(dir, 'forged.json'), parts: dir, out: join(dir, 'rig-out') }, counting('rig'), scratch, quiet));
    const rigCalls = calls.length;
    const lines: string[] = [];
    const built = build(
      { config: join(dir, 'forged.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'build-out'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('build-rig'), check: counting('build-check'), checkBin: 'counting', scratch },
      (l) => lines.push(l),
    );
    const buildCalls = calls.length - rigCalls;
    // The positive control: the unforged config does reach the runner, so a count of zero above is the refusal and not a runner nobody calls.
    const reached = refusals(() => rigStage({ config: join(dir, 'clean.json'), parts: dir, out: join(dir, 'clean-out') }, counting('clean'), scratch, quiet));
    const cleanCalls = calls.length - rigCalls - buildCalls;
    const rigCodes = atRig?.problems.map((q) => `${q.code} ${q.object}`) ?? [];
    const buildFail = lines.filter((l) => l.includes('FAIL'));
    say(
      'CF32_AN_EMPTY_EYES_GROUP_STOPS_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      rigCodes.join('|') === 'CONFIG_BLINK_GROUP_MEMBERS config.motion.blink.eyes|CONFIG_BLINK_GROUP_MEMBERS config.motion.blink.brows' &&
        rigCalls === 0 &&
        built.stoppedAt === 'assemble' &&
        buildCalls === 0 &&
        buildFail.length === 2 &&
        buildFail.every((l) => l.includes('CONFIG_BLINK_GROUP_MEMBERS')) &&
        !existsSync(join(dir, 'rig-out')) &&
        reached !== null &&
        cleanCalls > 0,
      `rig -> ${rigCodes.join('; ') || 'nothing'}, ${rigCalls} rigc call(s); build stopped at ${built.stoppedAt ?? 'nothing'} with ${buildFail.length} FAIL line(s) (${buildFail[0]?.trim() ?? ''}), ${buildCalls} rigc call(s); the unforged config reaches the runner ${cleanCalls} time(s) (${reached?.problems[0]?.code ?? 'no refusal'} from the counting runner's red answer)`,
      'the loop\'s rule is that a refusal names the stage whose input is wrong: rig reads motion first and build asks the full loader before assemble writes anything, so neither may leave the empty group for rigc to find; the counting runner is the witness that no process was asked',
    );

    // Issue #45: a group naming one bone twice — the same forged-config walk, through the same counting runners.
    const twice = { ...clean, motion: { ...(clean.motion as Record<string, unknown>), blink: { t: 2.3, eyes: ['head', 'head'], squash: 0.12 } } };
    writeFileSync(join(dir, 'twice.json'), JSON.stringify(twice));
    const before = calls.length;
    const twiceRig = refusals(() => rigStage({ config: join(dir, 'twice.json'), parts: dir, out: join(dir, 'twice-out') }, counting('twice-rig'), scratch, quiet));
    const twiceRigCalls = calls.length - before;
    const twiceLines: string[] = [];
    const twiceBuilt = build(
      { config: join(dir, 'twice.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'twice-build'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('twice-build-rig'), check: counting('twice-build-check'), checkBin: 'counting', scratch },
      (l) => twiceLines.push(l),
    );
    const twiceBuildCalls = calls.length - before - twiceRigCalls;
    const twiceCodes = twiceRig?.problems.map((q) => `${q.code} ${q.object}`) ?? [];
    const twiceFail = twiceLines.filter((l) => l.includes('FAIL'));
    say(
      'CF41_A_BLINK_GROUP_NAMING_A_BONE_TWICE_STOPS_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      twiceCodes.join('|') === 'CONFIG_BLINK_GROUP_UNIQUE config.motion.blink.eyes' &&
        twiceRigCalls === 0 &&
        twiceBuilt.stoppedAt === 'assemble' &&
        twiceBuildCalls === 0 &&
        twiceFail.length === 1 &&
        twiceFail[0].includes('CONFIG_BLINK_GROUP_UNIQUE: config.motion.blink.eyes — names "head" twice') &&
        !existsSync(join(dir, 'twice-out')) &&
        cleanCalls > 0,
      `rig -> ${twiceCodes.join('; ') || 'nothing'}, ${twiceRigCalls} rigc call(s); build stopped at ${twiceBuilt.stoppedAt ?? 'nothing'} with ${twiceFail.length} FAIL line(s) (${twiceFail[0]?.trim() ?? ''}), ${twiceBuildCalls} rigc call(s); the unforged config reached the runner ${cleanCalls} time(s) above`,
      'issue #45: rigc refused a member named twice (group "eyes" names member "eye" twice) at the gate, one stage late; the loader refuses it first, so neither stage hands the group to a rigc process — CF32\'s positive control is the witness that the runner is one that gets called',
    );

    // Issue #49: a proposal config with its first track written twice — the same walk, the same counting runners.
    const cleanMotion = clean.motion as Record<string, unknown>;
    const cleanTracks = cleanMotion.tracks as unknown[];
    const shared = { ...clean, motion: { ...cleanMotion, tracks: [...cleanTracks, cleanTracks[0]] } };
    writeFileSync(join(dir, 'shared.json'), JSON.stringify(shared));
    const sharedBefore = calls.length;
    const sharedRig = refusals(() => rigStage({ config: join(dir, 'shared.json'), parts: dir, out: join(dir, 'shared-out') }, counting('shared-rig'), scratch, quiet));
    const sharedRigCalls = calls.length - sharedBefore;
    const sharedLines: string[] = [];
    const sharedBuilt = build(
      { config: join(dir, 'shared.json'), source: join(dir, 'painting.png'), full: join(dir, 'absent-full'), head: join(dir, 'absent-head'), out: join(dir, 'shared-build'), seam: 'near-white', project: 'core', loop: false, pageEdges: DEFAULT_PAGE_EDGES, noExtremes: true },
      { rig: counting('shared-build-rig'), check: counting('shared-build-check'), checkBin: 'counting', scratch },
      (l) => sharedLines.push(l),
    );
    const sharedBuildCalls = calls.length - sharedBefore - sharedRigCalls;
    const sharedProblems = sharedRig?.problems ?? [];
    const sharedFail = sharedLines.filter((l) => l.includes('FAIL'));
    const lastAt = `config.motion.tracks[${cleanTracks.length}]`;
    say(
      'CF43_TWO_TRACKS_ON_ONE_BONE_PROPERTY_STOP_RIG_AND_BUILD_BEFORE_ANY_RIGC_PROCESS',
      sharedProblems.length > 0 &&
        sharedProblems.every((q) => q.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE' && q.detail.includes('config.motion.tracks[0]') && q.detail.includes(lastAt)) &&
        sharedRigCalls === 0 &&
        sharedBuilt.stoppedAt === 'assemble' &&
        sharedBuildCalls === 0 &&
        sharedFail.length === sharedProblems.length &&
        sharedFail.every((l) => l.includes('CONFIG_BONE_PROPERTY_KEYED_ONCE')) &&
        !existsSync(join(dir, 'shared-out')) &&
        cleanCalls > 0,
      `the proposal's tracks[0] written again as ${lastAt}: rig -> ${sharedProblems.length} refusal(s) (${sharedProblems[0] === undefined ? 'none' : `${sharedProblems[0].code}: ${sharedProblems[0].object} — ${sharedProblems[0].detail.slice(0, 120)}…`}), ${sharedRigCalls} rigc call(s); build stopped at ${sharedBuilt.stoppedAt ?? 'nothing'} with ${sharedFail.length} FAIL line(s), ${sharedBuildCalls} rigc call(s); the unforged config reached the runner ${cleanCalls} time(s) above`,
      'issue #49: rigc refused the pair at the gate (animation "idle" has two tracks on …), one stage after the config that was wrong; the loader refuses it first, so neither stage starts a rigc process — CF32\'s positive control is the witness that the runner is one that gets called',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const altSetConfig = (firstName: string, secondName: string): Record<string, unknown> => {
    const c = minimalConfig();
    (c.assemble as Record<string, unknown>).alternates = [
      { name: firstName, parts: ['face'] },
      { name: secondName, parts: ['face'] },
    ];
    return c;
  };
  const altSetCase = one(refusals(() => parseConfig(altSetConfig('Warm', 'warm'))));
  const altSetNfd = one(refusals(() => parseConfig(altSetConfig('\u00e9', 'e\u0301'))));
  const altSetNearMiss = refusals(() => parseConfig(altSetConfig('Warm', 'cool')));
  say(
    'CF44_CASE_AND_UNICODE_COLLIDING_ALTERNATE_SETS_ARE_REFUSED_WITH_BOTH_NAMES',
    altSetCase?.code === 'CONFIG_PART_UNIQUE' &&
      altSetCase.object === 'config.assemble.alternates[1].name' &&
      altSetCase.detail.includes('"warm"') &&
      altSetCase.detail.includes('"Warm"') &&
      altSetNfd?.code === 'CONFIG_PART_UNIQUE' &&
      altSetNfd.object === 'config.assemble.alternates[1].name' &&
      altSetNfd.detail.includes('"e\u0301"') &&
      altSetNfd.detail.includes('"\u00e9"') &&
      altSetNearMiss === null,
    `Warm + warm -> ${altSetCase === null ? 'not one refusal' : `${altSetCase.code}: ${altSetCase.object} — ${altSetCase.detail}`}; NFC é + NFD e\\u0301 -> ${altSetNfd === null ? 'not one refusal' : `${altSetNfd.code}: ${altSetNfd.object} — ${altSetNfd.detail}`}; Warm + cool -> ${codes(altSetNearMiss)}`,
    'issue #1172: two alternate sets that fold equal under NFC + lower-case would collide on painting_allocation.<set>.json on a case-insensitive or Unicode-normalizing filesystem; the loader refuses them in memory with both set names',
  );
}

/**
 * Issue #569: the three refusals an author meets first in a `motion.animations_from` file print their
 * remedy, and AUTHORING's example file is held to the tree. CF510–CF512 plant each refusal through the
 * loader (`loadConfig`, which resolves the path); CF513 reads the example block out of AUTHORING's recipe
 * and loads it; CF514 builds it through rigc's gate on the rig fixture and plants the boundary key twice,
 * which is rigc's verdict, not the loader's; CF515 holds the recipe's quoted lines to what the tree prints.
 */
function runAnimationsFromDocControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  ROOT: string,
  temp: Temp,
  refusals: Refusals,
  runCli: RunCli,
  writeRigFixture: typeof originalWriteRigFixture,
): void {
  const dir = temp('animations-from-doc');
  try {
    const SPEC = 'rigc-motion/1';
    const FORM = `{"spec": "${SPEC}", "animations": {"<name>": {"duration": …, "tracks": [...]}}}`;
    const asConfig = (sub: string, from: string): string => {
      mkdirSync(join(dir, sub), { recursive: true });
      const c = minimalConfig();
      (c.motion as Record<string, unknown>).animations_from = from;
      const at = join(dir, sub, 'config.json');
      writeFileSync(at, JSON.stringify(c));
      return at;
    };
    const fileAt = (sub: string, name: string, body: unknown): void => {
      writeFileSync(join(dir, sub, name), typeof body === 'string' ? body : JSON.stringify(body));
    };
    const only = (e: PartsError | null): { code: string; object: string; detail: string } | null => (e !== null && e.problems.length === 1 ? e.problems[0] : null);
    const shown = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object.replace(dir, '<dir>')}: ${q.detail.replace(dir, '<dir>')}`).join('; '));
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] };

    // CF510 — `spec` absent: the line names the line to write and the whole file's shape.
    const noSpecCfg = asConfig('nospec', 'a.json');
    fileAt('nospec', 'a.json', { animations: { nod } });
    const noSpec = refusals(() => loadConfig(noSpecCfg));
    const specAt = `config.motion.animations_from (${join(dir, 'nospec', 'a.json')}).spec`;
    const namesSpec = (q: { code: string; object: string; detail: string } | null, object: string): boolean =>
      q !== null && q.code === 'CONFIG_FIELD_PRESENT' && q.object === object && q.detail.startsWith(`is absent and required: write "spec": "${SPEC}" beside "animations"`) && q.detail.endsWith(`the whole file is ${FORM}`);
    const oldLine = { code: 'CONFIG_FIELD_PRESENT', object: specAt, detail: 'is absent and required' };
    say(
      'CF510_AN_ANIMATIONS_FROM_FILE_WITH_NO_SPEC_IS_TOLD_THE_LINE_TO_WRITE_AND_THE_FILE_S_SHAPE',
      namesSpec(only(noSpec), specAt) && !namesSpec(oldLine, specAt),
      `{"animations": {"nod": …}} -> ${shown(noSpec)}; planted, the line before issue #569 ("is absent and required") -> ${namesSpec(oldLine, specAt) ? 'PASSES' : 'fails the bar'}`,
      'issue #569: an author who had never seen a motion-spec file was refused with the field\'s name and nothing to write; the version line is a value only rig-c\'s spec defines, so the refusal states it, and the shape, rather than leaving it to be copied from another file',
    );

    // CF511 — `spec` another value: the value found and the one required.
    const otherCfg = asConfig('otherspec', 'a.json');
    fileAt('otherspec', 'a.json', { spec: 'rigc-motion/2', animations: { nod } });
    const numCfg = asConfig('numspec', 'a.json');
    fileAt('numspec', 'a.json', { spec: 1, animations: { nod } });
    const other = only(refusals(() => loadConfig(otherCfg)));
    const num = only(refusals(() => loadConfig(numCfg)));
    const foundAndRequired = (q: { code: string; detail: string } | null, found: string): boolean =>
      q !== null && q.code === 'CONFIG_FIELD_TYPE' && q.detail === `is ${found}; "${SPEC}" is required, the motion-spec version motion.json states`;
    say(
      'CF511_AN_ANIMATIONS_FROM_SPEC_OF_ANOTHER_VALUE_NAMES_THE_VALUE_FOUND_AND_THE_ONE_REQUIRED',
      foundAndRequired(other, '"rigc-motion/2"') && other?.object === `config.motion.animations_from (${join(dir, 'otherspec', 'a.json')}).spec` && foundAndRequired(num, '1') &&
        !foundAndRequired({ code: 'CONFIG_FIELD_TYPE', detail: `is a string; "${SPEC}" is required, the motion-spec version motion.json states` }, '"rigc-motion/2"'),
      `"rigc-motion/2" -> ${other === null ? 'not one problem' : `${other.code}: ${other.detail}`}; 1 -> ${num === null ? 'not one problem' : `${num.code}: ${num.detail}`}; planted, a line without the value found -> fails the bar`,
      'issue #569: the version an author wrote is the value found, and the one rig-c reads is the value required; both on the line is the remedy',
    );

    // CF512 — the path is resolved beside the config: the line names the path as typed, the directory and the result.
    // The file sits where a reader resolving against the working directory of the run's parent would look: dir/anims.
    mkdirSync(join(dir, 'anims'), { recursive: true });
    fileAt('anims', 'a.json', { spec: SPEC, animations: { nod } });
    const besideCfg = asConfig('cfg', 'anims/a.json');
    const beside = only(refusals(() => loadConfig(besideCfg)));
    const base = join(dir, 'cfg');
    const resolvedTo = join(base, 'anims', 'a.json');
    const statesWhere = (d: string): boolean => d.startsWith(`names "anims/a.json", resolved against the config's directory ${base} (not the working directory) to ${resolvedTo}, which is no such file; `);
    const before569 = `names ${resolvedTo}, which is no such file; a file in rig-c's motion-spec shape, ${FORM}, its path relative to the config's directory is required`;
    say(
      'CF512_A_MISSING_ANIMATIONS_FROM_FILE_NAMES_THE_PATH_AS_TYPED_THE_CONFIG_S_DIRECTORY_AND_WHAT_THEY_RESOLVED_TO',
      beside !== null && beside.code === 'CONFIG_FILE_PRESENT' && beside.object === 'config.motion.animations_from' && statesWhere(beside.detail) && !statesWhere(before569),
      `config in <dir>/cfg naming "anims/a.json", the file at <dir>/anims/a.json -> ${beside === null ? 'not one problem' : `${beside.code}: ${beside.detail.split(dir).join('<dir>')}`}; planted, the line before issue #569 -> ${statesWhere(before569) ? 'PASSES' : 'fails the bar'}`,
      'issue #569: an author who put the file beside the working directory read "no such file" and a path it had not typed; the path as typed, the directory it was resolved against and the result are value found and where it looked',
    );

    // CF513 — AUTHORING's example file, read out of the recipe, loads; with `spec` removed it is CF510's line.
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const recipeOf = (t: string): string => {
      const at = t.indexOf('### Recipe: expressions and other named animations');
      return at === -1 ? '' : t.slice(at, t.indexOf('\n**Which way a key moves a bone.**', at));
    };
    const recipe = recipeOf(guide);
    const exampleOf = (r: string): string => {
      const at = r.indexOf('```json\n');
      return at === -1 ? '' : r.slice(at + '```json\n'.length, r.indexOf('\n```', at + 1));
    };
    const example = exampleOf(recipe);
    let parsed: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(example) as unknown;
      parsed = typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    const docCfg = asConfig('doc', 'animations.json');
    fileAt('doc', 'animations.json', example);
    const docLoad = parsed === null ? null : loadConfigAndAnimations(docCfg);
    const docNames = docLoad?.animations === null || docLoad === null ? '' : Object.keys(docLoad.animations.table).join();
    const noSpecDocCfg = asConfig('doc-nospec', 'animations.json');
    const { spec: _spec, ...withoutSpec } = parsed ?? {};
    fileAt('doc-nospec', 'animations.json', withoutSpec);
    const docNoSpec = only(refusals(() => loadConfig(noSpecDocCfg)));
    const exampleSays = parsed !== null && parsed.spec === SPEC && docNames !== '';
    say(
      'CF513_AUTHORING_S_ANIMATIONS_FROM_EXAMPLE_LOADS_AS_WRITTEN_AND_WITHOUT_SPEC_IS_CF510_S_LINE',
      exampleSays && namesSpec(docNoSpec, `config.motion.animations_from (${join(dir, 'doc-nospec', 'animations.json')}).spec`) && exampleOf(recipeOf('### Recipe: expressions and other named animations\n\nno block\n\n**Which way a key moves a bone.**')) === '',
      `the recipe's json block, ${example.split('\n').length} lines -> ${parsed === null ? 'does not parse' : `spec ${JSON.stringify(parsed.spec)}, loads beside a config: ${docNames || 'NOTHING'}`}; with spec removed -> ${docNoSpec === null ? 'not one problem' : `${docNoSpec.code}: ${docNoSpec.detail.slice(0, 80)}…`}; planted, a recipe with no block -> no example read`,
      'issue #569: the shape was found only by copying another file; the document now shows one, and a document example the loader would refuse is worse than none, so the tree reads it',
    );

    // CF514 — through rigc's gate on the rig fixture (chest and head added): the example builds; its boundary key
    // written twice is rigc's refusal, naming the animation, the track and the time, beside the line naming the file.
    const gateFixture = (name: string, file: unknown): { config: string; parts: string; out: string; file: string } => {
      const c = rigConfig();
      (c.bones as unknown[]).push({ name: 'chest', parent: 'body', at: [20, 24] }, { name: 'head', parent: 'chest', at: [20, 18] });
      (c.motion as Record<string, unknown>).animations_from = 'animations.json';
      const f = writeRigFixture(join(dir, name), c);
      writeFileSync(join(dir, name, 'animations.json'), JSON.stringify(file));
      return { ...f, out: join(dir, name, 'out'), file: join(dir, name, 'animations.json') };
    };
    const docGate = gateFixture('gate-doc', parsed);
    const green = runCli(['rig', '--config', docGate.config, '--parts', docGate.parts, '--out', docGate.out]);
    const twice = JSON.parse(JSON.stringify(parsed ?? {})) as { animations?: Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number }> }> }> };
    const sway = twice.animations?.sway;
    const head = sway?.tracks.find((tr) => tr.bone === 'head');
    if (sway !== undefined && head !== undefined) head.keys.push({ ...head.keys[head.keys.length - 1] });
    const dupGate = gateFixture('gate-dup', twice);
    const red = runCli(['rig', '--config', dupGate.config, '--parts', dupGate.parts, '--out', dupGate.out]);
    const rigcSays = 'animation "sway" bone "head" rotate: key times must strictly increase';
    const keyOrderCode = 'CE_COMPILE_KEY_TIMES_NOT_INCREASING';
    const keyOrderRefusal = (line: string): boolean => line.includes('rigc compile error: ') && line.includes(rigcSays) && new RegExp(`\\b${keyOrderCode}\\b`).test(line);
    const redLines = red.out.split('\n');
    const gateLine = redLines.find((l) => l.includes('FAIL') && l.includes('RIG_RIGC_GREEN')) ?? '';
    const fromLine = redLines.find((l) => l.includes(`animations beside the idle, from ${dupGate.file} as written: sway`)) ?? '';
    // Detail may grow; the code and named animation/bone/property cannot drift.
    const extended = `rigc compile error: <motion>: ${rigcSays} — additional adjacent-key detail (see rigc guide ${keyOrderCode})`;
    const detailExtensionHeld = keyOrderRefusal(extended);
    const wrongCodeRejected = !keyOrderRefusal(extended.replace(keyOrderCode, `${keyOrderCode}_OTHER`));
    const wrongBoneRejected = !keyOrderRefusal(extended.replace('bone "head"', 'bone "chest"'));
    const wrongPropertyRejected = !keyOrderRefusal(extended.replace('rotate:', 'translate:'));
    say(
      'CF514_THE_EXAMPLE_GATES_GREEN_AND_ITS_BOUNDARY_KEY_WRITTEN_TWICE_IS_RIGC_S_REFUSAL_BESIDE_THE_LINE_NAMING_THE_FILE',
      green.status === 0 && existsSync(join(docGate.out, 'motion.json')) &&
        red.status === 1 && keyOrderRefusal(gateLine) && fromLine !== '' &&
        !existsSync(join(dupGate.out, 'motion.json')) && detailExtensionHeld && wrongCodeRejected && wrongBoneRejected && wrongPropertyRejected,
      `the example on the fixture -> rig exit ${green.status}; head's last key written twice -> exit ${red.status}; gate line ${gateLine.includes(rigcSays) ? `holds "${rigcSays}"` : `LACKS "${rigcSays}": ${JSON.stringify(gateLine.trim())}`}; stable code ${new RegExp(`\\b${keyOrderCode}\\b`).test(gateLine)}; detail extension ${detailExtensionHeld}; wrong code/bone/property rejected ${wrongCodeRejected}/${wrongBoneRejected}/${wrongPropertyRejected}; the line naming the file: ${fromLine === '' ? 'ABSENT' : 'present'}; motion.json written: ${existsSync(join(dupGate.out, 'motion.json'))}`,
      'issue #569: a duplicate key time is rigc\'s to refuse (this package does not re-implement rigc\'s validation); what the author needs is that the refusal reaches them naming the animation, the track and the time, and the file it came from, which the rig stage\'s line above it names',
    );

    // CF515 — the recipe quotes the three lines as the tree prints them, and states the allowed and refused top-level keys (issue #753); the recipe before issue #569 quotes none.
    const flat = (t: string): string => t.replace(/\s+/g, ' ');
    const quotedCoreVersion = 'rig-c 2.69.0';
    const quotedKeyOrder = 'animation "sway" bone "head" rotate: key times must strictly increase — key 3 at t=2 does not come after key 2 at t=2 (keys counted from 0)';
    const quoted: Array<[string, string]> = [
      ['spec', `is absent and required: write "spec": "${SPEC}" beside "animations"`],
      ['path', `resolved against the config's directory`],
      ['path', '(not the working directory) to'],
      ['rigc', quotedKeyOrder],
    ];
    const printed: Record<string, string> = { spec: noSpec?.problems[0]?.detail ?? '', path: beside?.detail ?? '', rigc: gateLine };
    const easingsCfg = asConfig('easings', 'a.json');
    fileAt('easings', 'a.json', { spec: SPEC, animations: { nod }, easings: { slow: [0.2, 0, 0.8, 1] } });
    const easingsRefusal = only(refusals(() => loadConfig(easingsCfg)));
    const doorsCfg = asConfig('doors', 'a.json');
    fileAt('doors', 'a.json', { spec: SPEC, animations: { nod }, note: 'ok', 'x-record': 1 });
    const doorsOk = refusals(() => loadConfig(doorsCfg)) === null;
    const keyFacts = ['spec', 'animations', 'note', 'x-', 'easings', 'groups', 'setup', 'physics', 'mix', 'CONFIG_KEY_KNOWN', '§3'];
    const held = (r: string): boolean =>
      flat(r).includes(quotedCoreVersion) &&
      quoted.every(([k, q]) => flat(r).includes(q) && printed[k].includes(q)) &&
      keyFacts.every((w) => flat(r).includes(w));
    const before = '### Recipe: expressions and other named animations\n\nWrite a file in rig-c\'s motion-spec shape beside the config and name it:\n';
    const withoutKeyFacts = flat(recipe).replace(/easings/g, 'other');
    say(
      'CF515_THE_RECIPE_QUOTES_THE_THREE_REFUSALS_AS_THE_TREE_PRINTS_THEM',
      easingsRefusal !== null &&
        easingsRefusal.code === 'CONFIG_KEY_KNOWN' &&
        easingsRefusal.detail.includes('known: spec, animations') &&
        doorsOk &&
        held(recipe) &&
        !held(before) &&
        !held(withoutKeyFacts) &&
        !held(flat(recipe).replace(quotedKeyOrder, 'key times must strictly increase (at t=2)')) &&
        !held(recipe.replace(quotedCoreVersion, 'rig-c')),
      `${quoted.map(([k, q]) => `"${q}": recipe ${flat(recipe).includes(q) ? 'yes' : 'NO'}, printed ${printed[k].includes(q) ? 'yes' : 'NO'}`).join('; ')}; easings -> ${easingsRefusal === null ? 'loads' : `${easingsRefusal.code} (${easingsRefusal.detail.slice(0, 60)}…)`}; note + x-record -> ${doorsOk ? 'loads' : 'REFUSED'}; key facts in recipe: ${keyFacts.every((w) => flat(recipe).includes(w)) ? 'all present' : 'MISSING'}; planted without easings -> ${held(withoutKeyFacts) ? 'PASSES' : 'fails the bar'}`,
      'issues #569, #753: the document is the interface for the author who meets the line; the recipe quotes what the tree prints and names the allowed top-level keys (spec, animations, note, x-*) and the rig-c top-level keys CONFIG_KEY_KNOWN refuses (easings, groups, setup, physics, mix), pointing to the §3 field row',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { runBlinkConfigCases, runAnimationsFromDocControls };
