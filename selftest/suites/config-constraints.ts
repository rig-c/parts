import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RIG_KEYS, RIG_SKIN_CONSTRAINT_KEYS } from '@rig-c/core/rig';
import { constraintConfig, type writeRigFixture as originalWriteRigFixture } from '../../fixtures/rig.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { rigStage } from '../../src/build.ts';
import { type RigcRunner } from '../../src/check.ts';
import { CONSTRAINT_BONE_FIELDS, isDoorKey, loadEarlyConfig, parseConfig } from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { type Temp, type Refusals, type Codes, type RunCli } from './config-shared.ts';

/**
 * Issue #92: `config.constraints`, rig-c's own constraint shapes. The
 * loader owns the list, each entry's `type` and `name`, the bone names, and
 * what cannot mean what it says on the declared bones; every other field is
 * rigc's (RG59, BU15). The fixture is {@link minimalConfig} plus a scene
 * target `tgt` under root: bones root, hip, chest, head, hem0, hem1, tgt —
 * hem0's parent hip, hem1's hem0.
 */
function constraintCfg(constraints: unknown): Record<string, unknown> {
  const c = minimalConfig();
  (c.bones as unknown[]).push({ name: 'tgt', parent: 'root', at: [40, 20] });
  c.constraints = constraints;
  return c;
}

/** Each kind once, with a record, a note, a field rigc does not read, and an ik and a transform sharing a name. */
function everyKind(): Array<Record<string, unknown>> {
  return [
    { name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt', mixx: 1, 'x-why': { issue: 92 } },
    { name: 'aim', type: 'ik', bones: ['head'], target: 'tgt', note: 'the head turns toward the scene' },
    { name: 'reach', type: 'transform', bones: ['chest'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } },
    { name: 'ride', type: 'path', bones: ['hem0'], slot: 'robe' },
    { name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 },
    { name: 'dial', type: 'slider', animation: 'idle', bone: 'tgt', property: 'x' },
  ];
}

/**
 * The bone-field table held to rigc's `RIG_KEYS`: every field it names is a
 * key of rigc's shape for that kind, and no key of rigc's five shapes is a
 * record or annotation name (which `constraintForRig` leaves out). Returns
 * what disagrees; parameters so a planted table and a planted shape can be
 * shown to disagree.
 */
function boneFieldsAgainstRigc(table: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>>, keys: Readonly<Record<string, readonly string[]>>): string[] {
  const shape: Record<string, string> = { ik: 'RigIkConstraint', transform: 'RigTransformConstraint', path: 'RigPathConstraint', physics: 'RigPhysicsConstraint', slider: 'RigSliderConstraint' };
  const out: string[] = [];
  const kinds = RIG_SKIN_CONSTRAINT_KEYS as readonly string[];
  if (Object.keys(table).join(',') !== kinds.join(',')) out.push(`the table's kinds are ${Object.keys(table).join(', ')}; rigc's are ${kinds.join(', ')}`);
  for (const kind of kinds) {
    const own = keys[shape[kind]] ?? [];
    for (const [field] of table[kind] ?? []) if (!own.includes(field)) out.push(`${kind}.${field} is not a key of rigc's ${shape[kind]}`);
    for (const key of own) if (isDoorKey(key)) out.push(`rigc's ${shape[kind]} reads "${key}", a key the loader treats as a record or an annotation`);
  }
  return out;
}

function runConstraintConfigCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  runCli: RunCli,
  writeRigFixture: typeof originalWriteRigFixture,
): void {
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  const line = (q: Problem | null, err: PartsError | null): string => (q === null ? codes(err) : `${q.code}: ${q.object} — ${q.detail}`);
  const load = (constraints: unknown): PartsError | null => refusals(() => parseConfig(constraintCfg(constraints)));
  const edited = (i: number, edit: (c: Record<string, unknown>) => void): Array<Record<string, unknown>> => {
    const list = everyKind();
    edit(list[i]);
    return list;
  };

  const green = load(everyKind());
  const none = refusals(() => parseConfig(minimalConfig()));
  const empty = load([]);
  say(
    'CF58_EACH_OF_RIGCS_FIVE_CONSTRAINT_KINDS_LOADS_WITH_ITS_BONES_RESOLVED_AND_ITS_OTHER_FIELDS_UNREAD',
    green === null && none === null && empty === null,
    `an ik over hem0 and hem1 with a field rigc does not read (mixx) and an x- record, a one-bone ik with a note, a transform sharing the ik's name, a path naming a slot, a physics on a link, a slider on the target -> ${codes(green)}; no constraints -> ${codes(none)}; [] -> ${codes(empty)}`,
    'issue #92: the list is rigc\'s shape, verbatim — the loader resolves the bones and leaves mixx, slot and animation to rigc, which refuses them in its own words (RG59); an ik and a transform may share a name because rigc finds a constraint by its kind and its name',
  );

  const misses: Array<[string, number, (c: Record<string, unknown>) => void, string, string]> = [
    ['an ik link', 0, (c) => { c.bones = ['hem0', 'ghost']; }, 'config.constraints[0].bones[1]', 'ik constraint "reach"'],
    ['an ik target', 1, (c) => { c.target = 'ghost'; }, 'config.constraints[1].target', 'ik constraint "aim"'],
    ['a transform source', 2, (c) => { c.source = 'ghost'; }, 'config.constraints[2].source', 'transform constraint "reach"'],
    ['a path bone', 3, (c) => { c.bones = ['ghost']; }, 'config.constraints[3].bones[0]', 'path constraint "ride"'],
    ['a physics bone', 4, (c) => { c.bone = 'ghost'; }, 'config.constraints[4].bone', 'physics constraint "sway"'],
    ['a slider bone', 5, (c) => { c.bone = 'ghost'; }, 'config.constraints[5].bone', 'slider constraint "dial"'],
  ];
  const missOut = misses.map(([what, i, edit, object, label]) => {
    const err = load(edited(i, edit));
    const q = one(err);
    const ok = q?.code === 'CONFIG_NAME_RESOLVES' && q.object === object && q.detail === `names "ghost", which config.bones does not declare (${label}); the bones that exist: root, hip, chest, head, hem0, hem1, tgt`;
    return { what, ok, got: line(q, err) };
  });
  say(
    'CF59_A_BONE_NO_CONFIG_DECLARES_IS_REFUSED_IN_EVERY_BONE_FIELD_OF_THE_FIVE_KINDS_NAMING_THE_CONSTRAINT_FIELD_AND_NAME',
    missOut.every((m) => m.ok),
    missOut.every((m) => m.ok) ? `${missOut.length} fields, each one refusal; e.g. ${missOut[0].got}` : missOut.filter((m) => !m.ok).map((m) => `${m.what}: ${m.got}`).join(' | '),
    'everything resolves by name, and a miss is refused by name: the constraint, the field, the name and the bones that exist, before rigc\'s parser says only that the rig does not declare it',
  );

  const twice = one(load([...everyKind(), { name: 'reach', type: 'ik', bones: ['head'], target: 'tgt' }]));
  say(
    'CF60_TWO_CONSTRAINTS_OF_ONE_KIND_UNDER_ONE_NAME_ARE_REFUSED_AND_TWO_KINDS_MAY_SHARE_ONE',
    twice?.code === 'CONFIG_CONSTRAINT_NAME_UNIQUE' && twice.object === 'config.constraints[6].name' && twice.detail.startsWith('names the ik constraint "reach" again (first at constraints[0])') && green === null,
    `a second ik "reach" -> ${line(twice, null)}; the ik "reach" and the transform "reach" of CF58 -> ${codes(green)}`,
    'rig-c 2.10.1 resolves a constraint by its kind and its name (SkeletonData.findConstraint(name, type)) and refuses two of a kind under one name, so the loader keeps that identity — not a stricter one rigc measured production rigs breaking',
  );

  const typeCase = (edit: (c: Record<string, unknown>) => void): Problem | null => one(load(edited(1, edit)));
  const aimType = typeCase((c) => { c.type = 'aim'; });
  const capital = typeCase((c) => { c.type = 'IK'; });
  const untyped = typeCase((c) => { delete c.type; });
  const fiveNamed = `one of ${(RIG_SKIN_CONSTRAINT_KEYS as readonly string[]).join(', ')} is required`;
  say(
    'CF61_A_TYPE_RIGCS_UNION_DOES_NOT_NAME_IS_REFUSED_NAMING_THE_FIVE_AND_AN_ABSENT_ONE_IS_REQUIRED',
    aimType?.code === 'CONFIG_CONSTRAINT_TYPE_KNOWN' && aimType.object === 'config.constraints[1].type' && aimType.detail.startsWith(`is "aim"; ${fiveNamed}`) &&
      capital?.code === 'CONFIG_CONSTRAINT_TYPE_KNOWN' && capital.detail.startsWith(`is "IK"; ${fiveNamed}`) &&
      untyped?.code === 'CONFIG_FIELD_PRESENT' && untyped.object === 'config.constraints[1].type',
    `"aim" -> ${line(aimType, null)}; "IK" -> ${capital === null ? 'not one refusal' : `${capital.code} ${capital.object}`}; no type -> ${untyped === null ? 'not one refusal' : `${untyped.code} ${untyped.object}`}`,
    'the five kinds are read off rigc (RIG_SKIN_CONSTRAINT_KEYS), not typed here; rigc refuses an unknown type too, but the config is the input that is wrong, and "IK" is not a near miss to map to "ik" — no silent mapping of an unknown name to a nearby one',
  );

  const nameless = one(load(edited(1, (c) => { delete c.name; })));
  const blank = one(load(edited(1, (c) => { c.name = ''; })));
  const numbered = one(load(edited(1, (c) => { c.name = 3; })));
  say(
    'CF62_A_CONSTRAINT_WITHOUT_A_NON_EMPTY_STRING_NAME_IS_REFUSED',
    nameless?.code === 'CONFIG_FIELD_PRESENT' && nameless.object === 'config.constraints[1].name' && blank?.code === 'CONFIG_FIELD_TYPE' && blank.object === 'config.constraints[1].name' && numbered?.code === 'CONFIG_FIELD_TYPE' && numbered.detail.startsWith('is 3;'),
    `no name -> ${line(nameless, null)}; "" -> ${blank === null ? 'not one refusal' : `${blank.code} ${blank.object}`}; 3 -> ${numbered === null ? 'not one refusal' : `${numbered.code}: ${numbered.detail}`}`,
    'a constraint is found by its kind and its name, so a constraint with no name is one nothing can key, mix or exempt',
  );

  const shapes: Array<[string, unknown, string, string]> = [
    ['an object for the list', { reach: everyKind()[0] }, 'CONFIG_FIELD_TYPE', 'config.constraints'],
    ['a string for an entry', ['reach'], 'CONFIG_FIELD_TYPE', 'config.constraints[0]'],
    ['a number for a note', edited(1, (c) => { c.note = 4; }), 'CONFIG_FIELD_TYPE', 'config.constraints[1].note'],
    ['a name for a list of bones', edited(0, (c) => { c.bones = 'hem0'; }), 'CONFIG_FIELD_TYPE', 'config.constraints[0].bones'],
    ['a list for one bone', edited(4, (c) => { c.bone = ['hem1']; }), 'CONFIG_FIELD_TYPE', 'config.constraints[4].bone'],
  ];
  const shapeOut = shapes.map(([what, value, code, object]) => {
    const err = load(value);
    const q = one(err);
    return { what, ok: q?.code === code && q.object === object, got: line(q, err) };
  });
  say(
    'CF63_A_LIST_THAT_IS_NOT_ONE_AN_ENTRY_THAT_IS_NOT_AN_OBJECT_AND_A_BONE_FIELD_THAT_HOLDS_NO_NAME_ARE_REFUSED',
    shapeOut.every((s) => s.ok),
    shapeOut.map((s) => `${s.what} -> ${s.ok ? s.got.split(' — ')[0] : `WRONG: ${s.got}`}`).join('; '),
    'what the loader owns it refuses by shape: the list, the entry, an annotation (a string, as everywhere) and the fields that name bones; a bone field holding no name has nothing to resolve',
  );

  // CF64 — an ik's bones as a shape are rigc's (issue #103): the loader passes every shape, and rigc's
  // refusal reaches the author through the rig command in rigc's words. The rig fixture (fixtures/rig.ts)
  // under --idle-keys direct, so no control stands anywhere: hem1's parents are hem0, body, root, and
  // hem0's is body. The sentences are rig-c 2.15.0's (ikShapeFault, src/assertions/bodies/a47.ts),
  // filled in by hand from those parents.
  const ikShapes: Array<[string, string[], string]> = [
    ['[body, hem1]', ['body', 'hem1'], 'ik constraint "reach": "hem1" is not a child of "body" ("hem0" stands between), so the two-bone solve is not of the chain drawn'],
    ['[hem1, hem0]', ['hem1', 'hem0'], 'ik constraint "reach": "hem0" is not a child of "hem1" ("hem1" is not above it; its parent is "body"), so the two-bone solve is not of the chain drawn'],
    ['[body, hem0, hem1]', ['body', 'hem0', 'hem1'], 'ik constraint "reach" names 3 bones ("body", "hem0", "hem1"); the solver applies one or two, so a constraint over 3 moves nothing'],
  ];
  const shapeDir = temp('constraints-ik-shape');
  try {
    const shapeRuns = ikShapes.map(([what, bones, sentence], i) => {
      const cfg = constraintConfig([{ name: 'reach', type: 'ik', bones, target: 'tgt' }]);
      const loaded = refusals(() => parseConfig(cfg));
      const f = writeRigFixture(join(shapeDir, String(i)), cfg);
      const out = join(shapeDir, String(i), 'out');
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', out, '--idle-keys', 'direct']);
      const fails = r.out.split('\n').filter((l) => l.includes('FAIL'));
      const ok = loaded === null && r.status === 1 && fails.length === 1 && fails[0].trim().startsWith('FAIL  RIG_RIGC_GREEN: ') && fails[0].includes(sentence) && !fails[0].includes('--idle-keys direct`') && !existsSync(out);
      return { what, ok, got: `loader ${codes(loaded)}, rig exit ${r.status}, ${fails.length} FAIL line(s)${fails[0] === undefined ? '' : `: …${fails[0].slice(Math.max(0, fails[0].indexOf('ik constraint')), fails[0].indexOf('ik constraint') + 110)}…`}, --out ${existsSync(out) ? 'WRITTEN' : 'not written'}` };
    });
    const pairCfg = constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: 'tgt' }]);
    const pairFix = writeRigFixture(join(shapeDir, 'pair'), pairCfg);
    const pairRun = runCli(['rig', '--config', pairFix.config, '--parts', pairFix.parts, '--out', join(shapeDir, 'pair', 'out'), '--idle-keys', 'direct']);
    const oneCfg = constraintConfig([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'tgt' }]);
    const oneFix = writeRigFixture(join(shapeDir, 'one'), oneCfg);
    const oneRun = runCli(['rig', '--config', oneFix.config, '--parts', oneFix.parts, '--out', join(shapeDir, 'one', 'out'), '--idle-keys', 'direct']);
    say(
      'CF64_AN_IK_OVER_A_PAIR_THAT_IS_NOT_PARENT_AND_CHILD_OR_OVER_THREE_LOADS_AND_RIGC_REFUSES_IT_AT_RIG_IN_ITS_OWN_WORDS',
      shapeRuns.every((s) => s.ok) && pairRun.status === 0 && oneRun.status === 0 && existsSync(join(shapeDir, 'pair', 'out', 'rig.json')) && existsSync(join(shapeDir, 'one', 'out', 'rig.json')),
      `${shapeRuns.map((s) => `${s.what} -> ${s.ok ? '' : 'WRONG: '}${s.got}`).join('; ')}; positive: [hem0, hem1] -> rig exit ${pairRun.status}, [hem1] -> rig exit ${oneRun.status}`,
      'issue #103: from rig-c 2.15.0 the rig-spec parser refuses an ik over more than two bones, or over a pair whose second bone is not the first\'s child, by name (firejune/rigc#1205), so the loader\'s own refusal of #92 is gone and nothing here re-implements it; what holds is that rigc\'s sentence reaches the author on the one FAIL line, with nothing of this package\'s added where no control stands between',
    );
  } finally {
    rmSync(shapeDir, { recursive: true, force: true });
  }

  const under = one(load([{ name: 'reach', type: 'ik', bones: ['hem0'], target: 'hem1' }]));
  const itself = one(load([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'hem1' }]));
  const sourced = one(load([{ name: 'follow', type: 'transform', bones: ['hip'], source: 'head', properties: { rotate: { to: { rotate: {} } } } }]));
  const outside = load([{ name: 'aim', type: 'ik', bones: ['hem1'], target: 'chest' }, { name: 'follow', type: 'transform', bones: ['chest'], source: 'hem1', properties: { x: { to: { x: {} } } } }]);
  say(
    'CF65_A_TARGET_OR_SOURCE_THAT_MOVES_WITH_THE_BONES_ITS_CONSTRAINT_DRIVES_IS_REFUSED_AND_ONE_BESIDE_THEM_LOADS',
    under?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && under.object === 'config.constraints[0].target' && under.detail.startsWith('is "hem1", which sits under "hem0" (hem1 < hem0), a bone ik constraint "reach" drives;') &&
      itself?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && itself.detail.startsWith('is "hem1", which ik constraint "aim" also drives;') &&
      sourced?.code === 'CONFIG_CONSTRAINT_TARGET_DETACHED' && sourced.object === 'config.constraints[0].source' && sourced.detail.startsWith('is "head", which sits under "hip" (head < chest < hip)') &&
      outside === null,
    `ik over hem0 following hem1 -> ${line(under, null)}; ik over hem1 following hem1 -> ${itself === null ? 'not one refusal' : itself.code}; transform over hip reading head -> ${sourced === null ? 'not one refusal' : `${sourced.object}: ${sourced.detail.slice(0, 60)}…`}; an ik over hem1 following chest and a transform over chest reading hem1 -> ${codes(outside)}`,
    'a bone a constraint follows that moves with the bones it drives is a loop the solver chases; rigc measures that parentage only where a rig declares it (A25, which the rig stage declares — RG60), and the stage whose input is wrong is this one',
  );

  const agree = boneFieldsAgainstRigc(CONSTRAINT_BONE_FIELDS, RIG_KEYS as unknown as Record<string, readonly string[]>);
  const typo = boneFieldsAgainstRigc({ ...CONSTRAINT_BONE_FIELDS, ik: [['bones', 'list'], ['targett', 'one']] }, RIG_KEYS as unknown as Record<string, readonly string[]>);
  const noted = boneFieldsAgainstRigc(CONSTRAINT_BONE_FIELDS, { ...(RIG_KEYS as unknown as Record<string, readonly string[]>), RigPhysicsConstraint: [...RIG_KEYS.RigPhysicsConstraint, 'note'] });
  say(
    'CF66_THE_BONE_FIELD_TABLE_NAMES_ONLY_RIGCS_OWN_KEYS_AND_NO_RIGC_CONSTRAINT_KEY_IS_A_RECORD_OR_AN_ANNOTATION',
    agree.length === 0 && typo.length === 1 && typo[0] === 'ik.targett is not a key of rigc\'s RigIkConstraint' && noted.length === 1 && noted[0].includes('reads "note"'),
    `against the installed rig-c's RIG_KEYS: ${agree.length === 0 ? 'every field a key of its kind, no key a door' : agree.join('; ')}; planted "targett" -> ${typo.join('; ') || 'not named'}; planted a physics key "note" -> ${noted.join('; ') || 'not named'}`,
    'the one table kept of rigc\'s shapes is the bone-bearing field names, typed against rigc\'s interfaces and held at run time to rigc\'s RIG_KEYS; and since the rig stage leaves records and annotations out of what it hands rigc, no key rigc reads may look like one',
  );

  const dir = temp('constraints-early');
  try {
    writeFileSync(join(dir, 'early.json'), JSON.stringify({ key: 'fixture', seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true }, assemble: { rig_scale: 0.5 }, constraints: 'not read yet' }));
    const early = refusals(() => loadEarlyConfig(join(dir, 'early.json'), 'layers'));
    const full = one(load('not read yet'));
    say(
      'CF67_AN_EARLY_DOOR_CARRIES_CONSTRAINTS_UNREAD_AND_THE_FULL_LOADER_READS_THEM',
      early === null && full?.code === 'CONFIG_FIELD_TYPE' && full.object === 'config.constraints',
      `loadEarlyConfig(…, "layers") with constraints "not read yet" -> ${codes(early)}; parseConfig with the same -> ${line(full, null)}`,
      'constraints are written after the bones exist, like meshes and motion; a step before that carries the section without vouching for it, and the full loader, in front of rig and build, reads it',
    );

    // The refusal comes before any rigc process, at rig and at build.
    const fixture = writeRigFixture(join(dir, 'rig'), constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'ghost'], target: 'tgt' }]));
    const calls: string[] = [];
    const counting: RigcRunner = (args) => {
      calls.push(args[0] ?? '');
      return { status: 1, out: 'counting runner: no rigc here' };
    };
    const scratch = join(dir, 'scratch');
    mkdirSync(scratch, { recursive: true });
    const atRig = refusals(() => rigStage({ config: fixture.config, parts: fixture.parts, out: join(dir, 'rig-out') }, counting, scratch, () => {}));
    const cleanFixture = writeRigFixture(join(dir, 'clean'), constraintConfig([{ name: 'aim', type: 'ik', bones: ['eye'], target: 'tgt' }]));
    const reached = refusals(() => rigStage({ config: cleanFixture.config, parts: cleanFixture.parts, out: join(dir, 'clean-out') }, counting, scratch, () => {}));
    const q = one(atRig);
    say(
      'CF68_AN_UNRESOLVED_CONSTRAINT_BONE_STOPS_THE_RIG_STAGE_BEFORE_ANY_RIGC_PROCESS',
      q?.code === 'CONFIG_NAME_RESOLVES' && q.object === 'config.constraints[0].bones[1]' && calls.length === 1 && reached?.problems[0]?.code === 'RIG_RIGC_GREEN' && !existsSync(join(dir, 'rig-out')),
      `rig -> ${line(q, atRig)}; rigc calls: ${calls.length} (the unforged config's one: ${calls.join(', ')}, answered red by the counting runner -> ${reached?.problems[0]?.code ?? 'no refusal'}); rig-out written: ${existsSync(join(dir, 'rig-out'))}`,
      'the loader runs in front of the rig stage, so a name that does not resolve never reaches a rigc process; the unforged config reaching the runner is the witness that the count of one is not a runner nobody calls',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { runConstraintConfigCases };
