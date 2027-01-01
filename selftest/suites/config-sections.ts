import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clothRecipe } from '../../fixtures/cloth.ts';
import { type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import {
  type ContourBustSpec, contourRegionsOf, deriveBustRegions, explicitSlotBones,
  loadClothConfig, loadConfig, loadEarlyConfig, parseConfig, parseEarlyConfig,
  parseProposalSections,
} from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { checkProposal, propose, type readPartSet as originalReadPartSet } from '../../src/propose.ts';
import { type Temp, type Refusals, type Codes, type FixtureGeneration, type RunCli } from './config-shared.ts';

/**
 * Issue #556: `config.requirements` names the requirements file `build` reads when no `--requirements` is given, a path
 * relative to the config's directory; the key is known to every loader, and the full loader reading from a path refuses
 * a value that is not a non-empty string, or a file that is not there, at its field.
 */
function runRequirementsConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('config-requirements');
  try {
    mkdirSync(join(dir, 'scene'));
    writeFileSync(join(dir, 'scene', 'reqs.json'), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 4, requirements: [] })}\n`);
    const at = (name: string, value: unknown): string => {
      const pth = join(dir, `${name}.json`);
      writeFileSync(pth, JSON.stringify({ ...minimalConfig(), requirements: value }));
      return pth;
    };
    const good = at('good', 'scene/reqs.json');
    const read = loadConfig(good).requirements;
    const loads = [refusals(() => loadConfig(good)), refusals(() => parseConfig({ ...minimalConfig(), requirements: 'not/read.json' })), refusals(() => parseEarlyConfig({ ...minimalConfig(), seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8] }, requirements: 'scene/reqs.json' }, 'assemble'))];
    const planted: Array<[string, string, string, string]> = [
      ['a number', at('number', 42), 'CONFIG_FIELD_TYPE', 'is 42; a non-empty string is required'],
      ['an empty string', at('empty', ''), 'CONFIG_FIELD_TYPE', 'is ""; a non-empty string is required'],
      ['a missing file', at('missing', 'scene/absent.json'), 'CONFIG_FILE_PRESENT', `names ${join(dir, 'scene', 'absent.json')}, which is no such file; a spine-parts-requirements/1 file`],
    ];
    const outcomes = planted.map(([what, pth, code, start]) => {
      const e = refusals(() => loadConfig(pth));
      const ok = e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === 'config.requirements' && e.problems[0].detail.startsWith(start);
      return { what, ok, got: `${codes(e)}: ${e?.problems[0]?.detail ?? ''}` };
    });
    say(
      'CF498_CONFIG_REQUIREMENTS_LOADS_AS_DECLARED_AND_A_NON_STRING_EMPTY_OR_MISSING_FILE_IS_REFUSED_AT_ITS_FIELD',
      loads.every((e) => e === null) && read === 'scene/reqs.json' && outcomes.every((o) => o.ok),
      `full loader from a path, parseConfig, assemble door: ${loads.map((e) => (e === null ? 'loads' : codes(e))).join(', ')}; read back ${JSON.stringify(read)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at config.requirements' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #556: a rebuild finds the requirements file a build needed only if the config names it; the path is the author\'s, kept as declared and read beside the config, and a value that names no file is refused at the field, as motion.animations_from is, before any stage runs',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #475: `meshes.<part>.contour.bust`, deriving `bust_r` and `bust_l` from `apex_r`, `apex_l` and `cleavage` with
 * `alpha` (default 0.22), `clearance` (default 3.8 px), `bone_r` (`boob_r`), `bone_l` (`boob_l`) and `spacing` (14 px),
 * refusing non-positive or overlapping `clearance` (`CONFIG_BUST_CLEARANCE`), duplicate `bust_r`/`bust_l` in
 * `contour.regions` (`CONFIG_REGION_NAME_UNIQUE`) and unresolved bones (`CONFIG_NAME_RESOLVES`).
 */
function runBustConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const bustCfg = (bust: unknown, regions?: unknown, extraBones = true): Record<string, unknown> => {
    const c = minimalConfig();
    if (extraBones) {
      (c.bones as Array<Record<string, unknown>>).push(
        { name: 'boob_r', parent: 'chest', at: [295, 665] },
        { name: 'boob_l', parent: 'chest', at: [496, 661] },
      );
    }
    const robe = (c.meshes as Record<string, Record<string, unknown>>).robe;
    delete robe.grid;
    robe.contour = {
      tolerance: 1,
      margin: 2,
      spacing: 28,
      ...(regions === undefined ? {} : { regions }),
      bust,
    };
    return c;
  };
  const defCfg = bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663] });
  const customCfg = bustCfg({ apex_r: [318, 776], apex_l: [498, 780], cleavage: [412, 778], alpha: 0.27, clearance: 9, bone_r: 'chest', bone_l: 'hip', spacing: 12 }, undefined, false);
  const loads = [refusals(() => parseConfig(defCfg)), refusals(() => parseConfig(customCfg))];
  const robeMesh = parseConfig(defCfg).meshes.robe;
  const parsedDef = 'contour' in robeMesh && robeMesh.contour !== undefined ? robeMesh.contour : (() => { throw new Error('expected contour mesh'); })();
  const derivedDef = contourRegionsOf(parsedDef);
  const BAT = 'config.meshes.robe.contour.bust';
  const planted: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['bust not an object', bustCfg('auto'), 'CONFIG_FIELD_TYPE', BAT, 'is "auto"; an object is required'],
    ['unknown key on bust', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], band: 80 }), 'CONFIG_KEY_KNOWN', `${BAT}.band`, 'is not a field here'],
    ['missing cleavage', bustCfg({ apex_r: [295, 665], apex_l: [496, 661] }), 'CONFIG_FIELD_PRESENT', `${BAT}.cleavage`, 'is absent and required'],
    ['apex_r off 1/256 grid', bustCfg({ apex_r: [295.001, 665], apex_l: [496, 661], cleavage: [402, 663] }), 'CONFIG_FIELD_TYPE', `${BAT}.apex_r[0]`, 'is 295.001; a multiple of 1/256 px within ±32768 px is required'],
    ['alpha 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], alpha: 0 }), 'CONFIG_FIELD_TYPE', `${BAT}.alpha`, 'is 0; a number above 0 is required'],
    ['alpha 1', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], alpha: 1 }), 'CONFIG_FIELD_TYPE', `${BAT}.alpha`, 'is 1; a core ratio in (0, 1) is required'],
    ['spacing 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], spacing: 0 }), 'CONFIG_FIELD_TYPE', `${BAT}.spacing`, 'is 0; a number above 0 is required'],
    ['unresolved default bone_r', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], bone_l: 'chest' }, undefined, false), 'CONFIG_NAME_RESOLVES', `${BAT}.bone_r`, 'is "boob_r"; a bone config.bones declares is required'],
    ['unresolved custom bone_l', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], bone_r: 'chest', bone_l: 'nobody' }, undefined, false), 'CONFIG_NAME_RESOLVES', `${BAT}.bone_l`, 'is "nobody"; a bone config.bones declares is required'],
    ['duplicate bust_r in regions', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663] }, [{ name: 'bust_r', shape: 'circle', cx: 295, cy: 665, r: 21, spacing: 14, band: 83, bone: 'boob_r' }]), 'CONFIG_REGION_NAME_UNIQUE', BAT, '"bust_r" is declared in both config.meshes.robe.contour.regions and config.meshes.robe.contour.bust'],
    ['clearance 0', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: 0 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 0 (giving R_r = 107, R_l = 94, R_r + R_l = 201 px against apex distance D = 201.04 px'],
    ['clearance negative', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: -2 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is -2 (giving R_r = 109, R_l = 96, R_r + R_l = 205 px against apex distance D = 201.04 px'],
    ['off-axis cleavage where R_r + R_l >= D', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [395, 600], clearance: 3.8 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 3.8 (giving R_r = 115, R_l = 114, R_r + R_l = 229 px against apex distance D = 201.04 px'],
    ['clearance exceeding cleavage distance', bustCfg({ apex_r: [295, 665], apex_l: [496, 661], cleavage: [402, 663], clearance: 100 }), 'CONFIG_BUST_CLEARANCE', `${BAT}.clearance`, 'is 100 (giving R_r = 7, R_l = -6'],
  ];
  const outcomes = planted.map(([what, c, code, object, start]) => {
    const e = refusals(() => parseConfig(c));
    const ok = e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start);
    return { what, ok, got: `${codes(e)}: ${e?.problems[0]?.detail ?? ''}` };
  });
  say(
    'CF497_CONTOUR_BUST_LOADS_DERIVES_BOTH_REGIONS_AND_REFUSES_OVERLAPPING_CLEARANCE_DUPLICATES_AND_BAD_FIELDS',
    loads.every((e) => e === null) &&
      derivedDef.length === 2 &&
      JSON.stringify(derivedDef[0]) === '{"name":"bust_r","shape":"circle","cx":295,"cy":665,"r":23,"spacing":14,"band":80,"bone":"boob_r"}' &&
      JSON.stringify(derivedDef[1]) === '{"name":"bust_l","shape":"circle","cx":496,"cy":661,"r":20,"spacing":14,"band":70,"bone":"boob_l"}' &&
      outcomes.every((o) => o.ok),
    `default and custom contour.bust load (${loads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), derived ${JSON.stringify(derivedDef)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #475: meshes.<part>.contour.bust derives bust_r and bust_l from apex_r, apex_l and cleavage, refuses clearance <= 0 or R_r + R_l >= D with CONFIG_BUST_CLEARANCE, refuses duplicate bust_r/bust_l in contour.regions with CONFIG_REGION_NAME_UNIQUE, and resolves bone_r/bone_l against config.bones',
  );
  // Issue #534: the printed remedy must pass the rounded predicate, not only its unrounded bound.
  const hinted = (apex_l: number[], cleavage: number[], clearance: number) =>
    bustCfg({ apex_r: [0, 0], apex_l, cleavage, clearance });
  const hintCases = [
    { what: 'off-axis rounding interval', apex_l: [20, 0], cleavage: [10, 3], bad: 0.45, first: 0.95 },
    { what: 'exact half rounds up', apex_l: [20, 0], cleavage: [10, 0], bad: 0.5, first: 0.51 },
  ].map(({ what, apex_l, cleavage, bad, first }) => {
    const e = refusals(() => parseConfig(hinted(apex_l, cleavage, bad)));
    const detail = e?.problems[0]?.detail ?? '';
    const match = /first passing clearance in 0\.01 px steps is ([0-9.]+) px/.exec(detail);
    const suggested = match === null ? NaN : Number(match[1]);
    const passes = Number.isFinite(suggested) && refusals(() => parseConfig(hinted(apex_l, cleavage, suggested))) === null;
    const below = refusals(() => parseConfig(hinted(apex_l, cleavage, first - 0.01)));
    return { what, ok: e?.problems.length === 1 && e.problems[0].code === 'CONFIG_BUST_CLEARANCE' && suggested === first && passes && below?.problems[0]?.code === 'CONFIG_BUST_CLEARANCE', detail };
  });
  const invalidDomain = [
    { what: 'near MAX_SAFE_INTEGER', apex_l: [Number.MAX_SAFE_INTEGER, 0], cleavage: [Number.MAX_SAFE_INTEGER / 2, Number.MAX_SAFE_INTEGER], object: `${BAT}.apex_l[0]`, hintUnavailable: true },
    { what: 'finite coordinates overflow the distances', apex_l: [1e200, 0], cleavage: [0, 1e200], object: `${BAT}.apex_l[0]`, hintUnavailable: true },
    { what: 'non-finite coordinate', apex_l: [20, 0], cleavage: [Infinity, 0], object: `${BAT}.cleavage`, hintUnavailable: false },
  ].map(({ what, apex_l, cleavage, object, hintUnavailable }) => {
    const e = refusals(() => parseConfig(hinted(apex_l, cleavage, 0)));
    const details = e?.problems.map((p) => p.detail).join('; ') ?? '';
    return { what, ok: e !== null && e.problems.some((p) => p.code === 'CONFIG_FIELD_TYPE' && p.object === object) &&
      !details.includes('first passing clearance') && (!hintUnavailable || details.includes('clearance hint unavailable')), details };
  });
  const impossible = refusals(() => parseConfig(hinted([2, 0], [1, 0], 0.1)));
  const impossibleDetail = impossible?.problems[0]?.detail ?? '';
  say(
    'CF521_BUST_CLEARANCE_HINT_PASSES_THE_ROUNDED_RULE_AND_NAMES_AN_INFEASIBLE_HUNDREDTH_GRID',
    hintCases.every((c) => c.ok) && invalidDomain.every((c) => c.ok) && impossible?.problems.length === 1 && impossible.problems[0].code === 'CONFIG_BUST_CLEARANCE' &&
      impossibleDetail.includes('no clearance in 0.01 px steps') && !impossibleDetail.includes('first passing clearance'),
    hintCases.map((c) => `${c.what}: ${c.ok ? 'hint passes and previous hundredth refuses' : c.detail}`).join('; ') + `; small-span: ${impossibleDetail}; invalid domain: ${invalidDomain.map((c) => `${c.what} ${c.ok ? 'named refusal, no numeric remedy' : c.details}`).join('; ')}`,
    'issue #534: round(d_s - clearance) controls overlap; the unrounded lower-bound mutant and exact half must refuse, each printed candidate must load, infeasible geometry must not promise a passing number, and invalid numerical domains must return named refusals without searching',
  );

  const landmarks: ContourBustSpec = { apex_r: [0, 0], apex_l: [40, 0], cleavage: [20, 0] };
  const bustPath = 'config.meshes.<part>.contour.bust';
  const raw = deriveBustRegions({ ...landmarks, clearance: 0 });
  const modelBustCases = [
    { fields: { ...landmarks, apex_r: Array<number>(2) }, code: 'CONFIG_FIELD_TYPE', field: 'apex_r' },
    { fields: { apex_l: landmarks.apex_l, cleavage: landmarks.cleavage }, code: 'CONFIG_FIELD_PRESENT', field: 'apex_r' },
    { fields: { ...landmarks, spacing: Infinity }, code: 'CONFIG_FIELD_TYPE', field: 'spacing' },
    { fields: { ...landmarks, apex_l: [1e200, 0], cleavage: [5e199, 0] }, code: 'CONFIG_BUST_CLEARANCE', field: 'clearance' },
  ];
  const modelBustProblems = modelBustCases.map(({ fields }) => refusals(() => deriveBustRegions(fields as ContourBustSpec)));
  say(
    'CF1856_BUST_PROJECTION_REFUSES_MISSING_SPARSE_AND_NON_FINITE_GEOMETRY',
    raw.every((region) => region.shape === 'circle' && region.r === 4 && region.band === 16) &&
      modelBustCases.every(({ code, field }, i) => modelBustProblems[i]?.problems.length === 1 &&
        modelBustProblems[i]?.problems[0].code === code && modelBustProblems[i]?.problems[0].object === `${bustPath}.${field}`),
    `zero-clearance projection ${JSON.stringify(raw)}; planted ${modelBustProblems.map(codes).join('; ')}`,
    'the direct projection preserves finite zero-clearance arithmetic and names each unusable landmark or non-finite result before returning circles',
  );

  const explicit = { image_sha256: '0'.repeat(64), region_sha256: '0'.repeat(64) };
  const declaredSlotBones = explicitSlotBones({ segments: ['head'], explicit });
  const missingSlot = refusals(() => explicitSlotBones({ segments: [], explicit }));
  const inheritedSegments = Array<string>(1);
  Object.setPrototypeOf(inheritedSegments, ['head']);
  const inheritedSlot = refusals(() => explicitSlotBones({ segments: inheritedSegments, explicit }));
  say(
    'CF1856_EXPLICIT_SLOT_BINDING_REQUIRES_AN_OWN_PRIMARY_SEGMENT',
    declaredSlotBones.join(',') === 'head' && [missingSlot, inheritedSlot].every((error) =>
      error?.problems.length === 1 && error.problems[0].code === 'CONFIG_FIELD_PRESENT' &&
      error.problems[0].object === 'config.meshes.<part>.segments[0]'),
    `declared ${declaredSlotBones.join(',')}; missing ${codes(missingSlot)}; inherited ${codes(inheritedSlot)}`,
    'a named explicit slot binding requires a declared first segment, including when an array prototype supplies an index',
  );
}

/**
 * Issue #439: `config.seethrough.arm_split`, an optional declaration separating overlapping arms in a single handwear
 * layer by a column `x` or a polyline `line` and an explicit draw `order`.
 */
function runArmSplitConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const withArmSplit = (arm_split: unknown): Record<string, unknown> => ({
    ...minimalConfig(),
    seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8], arm_split },
  });
  const xCfg = withArmSplit({ x: 32, order: ['handwear-r', 'handwear-l'] });
  const lineCfg = withArmSplit({ line: [[30, 0], [34, 64]], order: ['handwear-l', 'handwear-r'] });
  const loads = [
    refusals(() => parseConfig(xCfg)),
    refusals(() => parseEarlyConfig(xCfg, 'layers')),
    refusals(() => parseEarlyConfig(xCfg, 'assemble')),
    refusals(() => parseConfig(lineCfg)),
    refusals(() => parseEarlyConfig(lineCfg, 'assemble')),
  ];
  const readX = parseConfig(xCfg).seethrough?.arm_split;
  const readLine = parseConfig(lineCfg).seethrough?.arm_split;
  const planted: Array<[string, unknown, string, string, string]> = [
    ['arm_split not an object', 'none', 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split', 'is "none"; an object'],
    ['unknown key on arm_split', { x: 32, order: ['handwear-r', 'handwear-l'], extra: 1 }, 'CONFIG_KEY_KNOWN', 'config.seethrough.arm_split.extra', 'is not a field here'],
    ['missing order', { x: 32 }, 'CONFIG_FIELD_PRESENT', 'config.seethrough.arm_split.order', 'is absent and required'],
    ['duplicate tag in order', { x: 32, order: ['handwear-r', 'handwear-r'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.order', 'is ["handwear-r","handwear-r"]'],
    ['neither x nor line', { order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_PRESENT', 'config.seethrough.arm_split', 'has neither x nor line'],
    ['both x and line', { x: 32, line: [[30, 0], [34, 64]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line', 'is set alongside x'],
    ['x below 0', { x: -1, order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.x', 'is -1; a number at or above 0'],
    ['x above resolution', { x: 65, order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.x', 'is 65; a column inside the 64x64 run canvas'],
    ['line with 1 point', { line: [[32, 0]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line', 'is [[32,0]]; an array of at least 2 [x, y] points'],
    ['line point outside resolution', { line: [[32, 0], [65, 64]], order: ['handwear-r', 'handwear-l'] }, 'CONFIG_FIELD_TYPE', 'config.seethrough.arm_split.line[1]', 'is [65, 64]; a point inside the 64x64 run canvas'],
  ];
  const outcomes = planted.map(([what, s, code, object, start]) => {
    const c = withArmSplit(s);
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF496_SEETHROUGH_ARM_SPLIT_LOADS_WITH_X_OR_LINE_AND_ORDER_AND_REFUSES_BOTH_NEITHER_BAD_COORDINATES_OR_BAD_ORDER',
    loads.every((e) => e === null) &&
      JSON.stringify(readX) === '{"x":32,"order":["handwear-r","handwear-l"]}' &&
      JSON.stringify(readLine) === '{"line":[[30,0],[34,64]],"order":["handwear-l","handwear-r"]}' &&
      outcomes.every((o) => o.ok),
    `x and line load at full/layers/assemble doors (${loads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), read back ${JSON.stringify(readX)} and ${JSON.stringify(readLine)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #439: seethrough.arm_split declares either a split x or a polyline in seethrough.resolution coordinates and the two-tag draw order; declaring both, neither, a coordinate outside [0, resolution], a polyline of fewer than two points, or a draw order that does not name handwear-r and handwear-l once each is refused by name',
  );
}

/**
 * Issue #354: `propose` records `parts.json`'s `scale_rig_per_source` on the proposal as `proposed_rig_scale`, and
 * `assemble`, `rig` and `build` compare it against `assemble.rig_scale` when present and refuse a mismatch by name.
 */
function runProposedRigScaleConfigControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  temp: Temp,
  refusals: Refusals,
  codes: Codes,
  runCli: RunCli,
  writeProposeFixture: typeof originalWriteProposeFixture,
  readPartSet: typeof originalReadPartSet,
): void {
  const dir = temp('proposed-rig-scale');
  try {
    writeProposeFixture(dir);
    const pPath = join(dir, 'parts.json');
    const rawParts = JSON.parse(readFileSync(pPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(pPath, `${JSON.stringify({ ...rawParts, scale_rig_per_source: 0.5 }, null, 2)}\n`);
    const P = readPartSet(dir);
    const prop = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const min = minimalConfig();
    const baseCfg = {
      ...min,
      seethrough: { resolution: 64, steps: 1, seed: 1, offload: false, head_box: [0, 0, 8, 8] },
      assemble: { ...(min.assemble as Record<string, unknown>), rig_scale: 0.5 },
    };
    const handAuthored = [refusals(() => parseEarlyConfig(baseCfg, 'assemble')), refusals(() => parseConfig(baseCfg))];
    const matchingCfg = { ...baseCfg, proposed_rig_scale: prop.proposed_rig_scale };
    const matching = [refusals(() => parseEarlyConfig(matchingCfg, 'assemble')), refusals(() => parseConfig(matchingCfg)), refusals(() => checkProposal(P, prop))];
    const mismatchedCfg = { ...matchingCfg, assemble: { ...baseCfg.assemble, rig_scale: 1.0 } };
    const misAssemble = refusals(() => parseEarlyConfig(mismatchedCfg, 'assemble'));
    const misFull = refusals(() => parseConfig(mismatchedCfg));
    const cfgPath = join(dir, 'mismatch.json');
    writeFileSync(cfgPath, `${JSON.stringify(mismatchedCfg, null, 2)}\n`);
    const cliAssemble = runCli(['assemble', '--config', cfgPath, '--source', join(dir, 'none.png'), '--full', dir, '--head', dir, '--out', join(dir, 'out-a')]);
    const cliRig = runCli(['rig', '--config', cfgPath, '--parts', dir, '--out', join(dir, 'out-r')]);
    const cliBuild = runCli(['build', '--config', cfgPath, '--source', join(dir, 'none.png'), '--full', dir, '--head', dir, '--out', join(dir, 'out-b')]);
    const badType = refusals(() => parseConfig({ ...baseCfg, proposed_rig_scale: 0 }));
    const badProp = refusals(() => parseProposalSections({ bones: prop.bones, meshes: prop.meshes, regions: prop.regions, motion: prop.motion, proposed_rig_scale: -0.5 }));
    const wantDetail = 'is 0.5, and config.assemble.rig_scale is 1 — the bones, meshes, limbs and motion were proposed at rig_scale 0.5 and are in that rig canvas\'s pixels, so they do not scale when assemble.rig_scale changes; re-run assemble and propose at rig_scale 1 and paste the new proposal, or restore config.assemble.rig_scale to 0.5';
    say(
      'CF495_PROPOSED_RIG_SCALE_IS_RECORDED_BY_PROPOSE_AND_REFUSED_ON_MISMATCH_AT_ASSEMBLE_RIG_AND_BUILD',
      prop.proposed_rig_scale === 0.5 &&
        handAuthored.every((e) => e === null) &&
        matching.every((e) => e === null) &&
        misAssemble !== null && misAssemble.problems.length === 1 && misAssemble.problems[0].code === 'CONFIG_PROPOSED_RIG_SCALE' && misAssemble.problems[0].object === 'config.proposed_rig_scale' && misAssemble.problems[0].detail === wantDetail &&
        misFull !== null && misFull.problems.length === 1 && misFull.problems[0].code === 'CONFIG_PROPOSED_RIG_SCALE' && misFull.problems[0].detail === wantDetail &&
        [cliAssemble, cliRig, cliBuild].every((r) => r.status === 1 && r.out.includes('FAIL  CONFIG_PROPOSED_RIG_SCALE: config.proposed_rig_scale — is 0.5, and config.assemble.rig_scale is 1') && r.out.includes('re-run assemble and propose at rig_scale 1')) &&
        badType !== null && badType.problems.length === 1 && badType.problems[0].code === 'CONFIG_FIELD_TYPE' && badType.problems[0].object === 'config.proposed_rig_scale' &&
        badProp !== null && badProp.problems.length === 1 && badProp.problems[0].code === 'CONFIG_FIELD_TYPE' && badProp.problems[0].object === 'proposal.proposed_rig_scale',
      `propose at scale_rig_per_source 0.5 -> proposed_rig_scale ${prop.proposed_rig_scale}; positive: at 0.5 -> ${matching.map((e) => (e === null ? 'loads' : codes(e))).join('/')}, hand-authored without the field -> ${handAuthored.map((e) => (e === null ? 'loads' : codes(e))).join('/')}; planted: assemble.rig_scale 1.0 -> assemble ${codes(misAssemble)}, full ${codes(misFull)}, CLI assemble/rig/build exits ${cliAssemble.status}/${cliRig.status}/${cliBuild.status} (${(cliBuild.out.split('\n').find((l) => l.includes('FAIL')) ?? '').trim()}); 0 / -0.5 -> ${codes(badType)} / ${codes(badProp)}`,
      'issue #354: every coordinate propose writes is in the rig pixels of the assemble.rig_scale it read from parts.json, and changing rig_scale later leaves the bones and meshes at the old canvas size without a refusal unless the proposed scale is carried and checked',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #404: `config.stops`, rig-c's `RigStop` declarations (`@rig-c/core/stop`) carried in the character config and
 * proposal sections. CF490 loads an entry with explicit `links`, `lower`, `note` and `x-` and one that defaults `links`
 * to its chain's links, at both `parseConfig` and `parseProposalSections`, and refuses each planted structural or
 * resolution fault once by name at both doors.
 */
function runStopConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, refusals: Refusals, codes: Codes): void {
  const withStops = (stops: unknown): Record<string, unknown> => ({
    ...minimalConfig(),
    stops,
  });
  const propOf = (c: Record<string, unknown>): Record<string, unknown> => ({
    bones: c.bones,
    meshes: c.meshes,
    regions: c.regions,
    motion: c.motion,
    ...(c.stops === undefined ? {} : { stops: c.stops }),
  });
  const validStops = [
    {
      chain: 'hem',
      against: 'hip',
      at: [10, 0],
      inward: 0,
      outward: 60,
      lower: { inward: 0, outward: 30 },
      note: 'right leg stop',
      'x-author': 'test',
    },
    {
      chain: 'hem',
      links: ['hem0'],
      against: 'hip',
      at: [12, -2],
      inward: -5,
      outward: 45,
    },
  ];
  const fullLoad = refusals(() => parseConfig(withStops(validStops)));
  const propLoad = refusals(() => parseProposalSections(propOf(withStops(validStops))));
  const parsed = fullLoad === null ? parseConfig(withStops(validStops)).stops : undefined;
  const planted: Array<[string, unknown, string, string, string]> = [
    ['stops not an array', 'none', 'CONFIG_FIELD_TYPE', 'config.stops', 'is "none"; an array'],
    ['unknown key on stop', [{ ...validStops[1], extra: 1 }], 'CONFIG_KEY_KNOWN', 'config.stops[0].extra', 'is not a field here'],
    ['unknown key on lower', [{ ...validStops[0], lower: { inward: 0, outward: 30, extra: 1 } }], 'CONFIG_KEY_KNOWN', 'config.stops[0].lower.extra', 'is not a field here'],
    ['chain is a single bone', [{ ...validStops[1], chain: 'hip' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].chain', 'names "hip", which config.bones does not declare as a chain'],
    ['chain unknown', [{ ...validStops[1], chain: 'nowhere' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].chain', 'names "nowhere", which config.bones does not declare as a chain'],
    ['against unknown', [{ ...validStops[1], against: 'nowhere' }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].against', 'names "nowhere", which config.bones does not declare'],
    ['empty links', [{ ...validStops[0], links: [] }], 'CONFIG_FIELD_TYPE', 'config.stops[0].links', 'is []; a non-empty array is required'],
    ['unknown link bone', [{ ...validStops[1], links: ['nowhere'] }], 'CONFIG_NAME_RESOLVES', 'config.stops[0].links[0]', 'names "nowhere", which config.bones does not declare'],
    ['at not a pair', [{ ...validStops[1], at: [10] }], 'CONFIG_FIELD_TYPE', 'config.stops[0].at', 'is [10]; a point [x, y] in rig pixels is required'],
    ['inward above outward', [{ ...validStops[1], inward: 50, outward: 10 }], 'CONFIG_FIELD_TYPE', 'config.stops[0].inward', 'is 50, above outward 10; inward <= outward is required'],
    ['lower missing on 2-link stop', [{ chain: 'hem', against: 'hip', at: [10, 0], inward: 0, outward: 60 }], 'CONFIG_FIELD_PRESENT', 'config.stops[0].lower', 'is absent and required when the stop holds 2 links'],
    ['lower present on 1-link stop', [{ ...validStops[1], lower: { inward: 0, outward: 30 } }], 'CONFIG_FIELD_TYPE', 'config.stops[0].lower', 'is {"inward":0,"outward":30} on a 1-link stop'],
    ['lower missing outward', [{ ...validStops[0], lower: { inward: 0 } }], 'CONFIG_FIELD_PRESENT', 'config.stops[0].lower.outward', 'is absent and required'],
  ];
  const outcomes = planted.map(([what, s, code, object, start]) => {
    const c = withStops(s);
    const e1 = refusals(() => parseConfig(c));
    const e2 = refusals(() => parseProposalSections(propOf(c)));
    const obj2 = object.replace(/^config\./, 'proposal.');
    const ok1 = e1 !== null && e1.problems.length === 1 && e1.problems[0].code === code && e1.problems[0].object === object && e1.problems[0].detail.startsWith(start);
    const ok2 = e2 !== null && e2.problems.length === 1 && e2.problems[0].code === code && e2.problems[0].object === obj2 && e2.problems[0].detail.startsWith(start);
    return { what, ok: ok1 && ok2, got: `${codes(e1)} (${e1?.problems[0]?.detail ?? ''}) / ${codes(e2)}` };
  });
  say(
    'CF490_STOPS_LOAD_WITH_EXPLICIT_OR_DEFAULT_CHAIN_LINKS_AND_REFUSE_UNKNOWN_OR_UNRESOLVED_FIELDS_AT_BOTH_DOORS',
    fullLoad === null &&
      propLoad === null &&
      parsed?.length === 2 &&
      parsed[0].links === undefined &&
      JSON.stringify(parsed[1].links) === '["hem0"]' &&
      outcomes.every((o) => o.ok),
    `valid stops: parseConfig ${fullLoad === null ? 'loads' : codes(fullLoad)}, parseProposalSections ${propLoad === null ? 'loads' : codes(propLoad)}, count ${parsed?.length ?? 0}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #404: a stop names a chain in config.bones, optionally its links, and an against bone; unknown keys, single bones named as chains, unknown bones and missing or inverted bounds are refused at the config and proposal doors before rigc runs',
  );
}

/**
 * Issue #402: `cloth.bottomwear.part`, the field that hands the skirt's recipe to a topwear part holding a skirt (a
 * dress). CF480 it loads on the skirt's recipe at the full loader and through the cloth door; planted, it is refused
 * once by name on another tag's recipe, empty, or not a string. Whether the part exists is propose's (PR483).
 */
function runSkirtPartConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('skirt-part-config');
  try {
    const withPart = (tag: 'bottomwear' | 'back hair', v: unknown): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r[tag].part = v;
      return r;
    };
    const door = join(dir, 'door.json');
    writeFileSync(door, JSON.stringify({ key: 'k', cloth: withPart('bottomwear', 'dress') }));
    const read = refusals(() => loadClothConfig(door));
    const loads = [refusals(() => parseConfig({ ...minimalConfig(), cloth: withPart('bottomwear', 'dress') })), read];
    const readBack = read === null ? loadClothConfig(door).cloth.bottomwear?.part : 'refused';
    const planted: Array<[string, string, string, Record<string, unknown>]> = [
      ['part on back hair', 'CONFIG_CLOTH_PART_ON_BOTTOMWEAR', 'config.cloth."back hair".part', withPart('back hair', 'dress')],
      ['an empty name', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".part', withPart('bottomwear', '')],
      ['a number', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".part', withPart('bottomwear', 3)],
    ];
    const outcomes = planted.map(([what, code, object, cloth]) => {
      const e = refusals(() => parseConfig({ ...minimalConfig(), cloth }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF480_CLOTH_BOTTOMWEAR_PART_LOADS_ON_THE_SKIRT_S_RECIPE_AND_IS_REFUSED_ONCE_BY_NAME_ELSEWHERE',
      loads.every((e) => e === null) && readBack === 'dress' && outcomes.every((o) => o.ok),
      `the fixture recipe with bottomwear.part "dress": full loader ${loads[0] === null ? 'loads' : codes(loads[0])}, cloth door ${loads[1] === null ? 'loads' : codes(loads[1])}, read back as ${JSON.stringify(readBack)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #402: a skirt See-through returns inside topwear (a dress) is declared by the author, not guessed from its shape; the declaration names a part, so it is a non-empty string, and only the skirt has a recipe it can hand over',
    );
    const withParts = (tag: 'bottomwear' | 'back hair', field: 'parts' | 'part', v: unknown): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r[tag][field] = v;
      return r;
    };
    const partsDoor = join(dir, 'parts-door.json');
    writeFileSync(partsDoor, JSON.stringify({ key: 'k', cloth: withParts('back hair', 'parts', ['hair_back', 'hair_back_front']) }));
    const partsLoads = [
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'parts', ['hair_back', 'hair_back_front']) })),
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'part', ['hair_back', 'hair_back_front']) })),
      refusals(() => parseConfig({ ...minimalConfig(), cloth: withParts('back hair', 'parts', ['hair_back']) })),
      refusals(() => loadClothConfig(partsDoor)),
    ];
    const partsReadBack = partsLoads[3] === null ? loadClothConfig(partsDoor).cloth['back hair']?.parts : null;
    const bothFields = ((): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      r.bottomwear.part = 'dress';
      r.bottomwear.parts = ['dress'];
      return r;
    })();
    const partsPlanted: Array<[string, string, string, Record<string, unknown>]> = [
      ['empty parts list', 'CONFIG_FIELD_TYPE', 'config.cloth."back hair".parts', withParts('back hair', 'parts', [])],
      ['empty string in parts list', 'CONFIG_FIELD_TYPE', 'config.cloth."back hair".parts[1]', withParts('back hair', 'parts', ['hair_back', ''])],
      ['duplicate part in parts list', 'CONFIG_CLOTH_PARTS_UNIQUE', 'config.cloth."back hair".parts[1]', withParts('back hair', 'parts', ['hair_back', 'hair_back'])],
      ['both part and parts declared', 'CONFIG_CLOTH_PARTS_UNIQUE', 'config.cloth."bottomwear".parts', bothFields],
    ];
    const partsOutcomes = partsPlanted.map(([what, code, object, cloth]) => {
      const e = refusals(() => parseConfig({ ...minimalConfig(), cloth }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF482_CLOTH_PARTS_LIST_LOADS_ON_ANY_TAG_AND_DUPLICATES_OR_EMPTY_LISTS_ARE_REFUSED_ONCE_BY_NAME',
      partsLoads.every((e) => e === null) && JSON.stringify(partsReadBack) === '["hair_back","hair_back_front"]' && partsOutcomes.every((o) => o.ok),
      `multi-part and 1-element lists load (${partsLoads.map((e) => (e === null ? 'ok' : codes(e))).join(', ')}), read back ${JSON.stringify(partsReadBack)}; planted: ${partsOutcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #437: a declared tree accepts a list of parts in order from root to tip (parts or array part), the single-part form stays as the one-element list, and an empty list, non-string entry, duplicate part name, or both part and parts together is refused once by name',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #364: the `cloth` block. CF300 the fixture recipe loads at every door that sees it and through the cloth
 * door, and every planted fault is refused once by its own rule; CF301 the cloth door reads `key` and `cloth` and
 * nothing else; CF302 a block read by propose only moves no byte the full loader hands on.
 */
function runClothConfigControls(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes): void {
  const dir = temp('cloth-config');
  try {
    const withCloth = (edit: (r: Record<string, Record<string, unknown>>) => void = () => {}): Record<string, unknown> => {
      const r = JSON.parse(JSON.stringify(clothRecipe())) as Record<string, Record<string, unknown>>;
      edit(r);
      return { ...minimalConfig(), cloth: r };
    };
    const loads = [
      refusals(() => parseConfig(withCloth())),
      refusals(() => parseConfig(withCloth((r) => (r['front hair'].strength = { trunk: 100, branch: 100, edge: 13300 })))),
      refusals(() => parseConfig(withCloth((r) => (r.bottomwear.split = { at: 1, into: 2, hold_tip: true })))),
      refusals(() => parseConfig(withCloth((r) => delete r['back hair'].chains))),
      refusals(() => parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 }, cloth: clothRecipe() }, 'layers')),
    ];
    const planted: Array<[string, string, string, Record<string, unknown>]> = [
      ['a tag no recipe is for', 'CONFIG_KEY_KNOWN', 'config.cloth."topwear"', withCloth((r) => (r.topwear = { ...r.bottomwear }))],
      ['split.at at links', 'CONFIG_CLOTH_SPLIT_BEFORE_TIP', 'config.cloth."back hair".split.at', withCloth((r) => (r['back hair'].split = { at: 3, into: 2 }))],
      ['split.hold_tip not a boolean', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".split.hold_tip', withCloth((r) => (r.bottomwear.split = { at: 1, into: 2, hold_tip: 'yes' }))],
      ['wind tip below root', 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP', 'config.cloth."bottomwear".wind', withCloth((r) => (r.bottomwear.wind = [10, 2]))],
      ['gravity tip below root', 'CONFIG_CLOTH_RESPONSE_GROWS_TO_TIP', 'config.cloth."front hair".gravity', withCloth((r) => (r['front hair'].gravity = [3, 1]))],
      ['alternate_damping equal to damping', 'CONFIG_CLOTH_ALTERNATE_DIFFERS', 'config.cloth."bottomwear".alternate_damping', withCloth((r) => (r.bottomwear.alternate_damping = 0.85))],
      ['alternate_damping without damping', 'CONFIG_CLOTH_ALTERNATE_DIFFERS', 'config.cloth."back hair".alternate_damping', withCloth((r) => (r['back hair'].alternate_damping = 0.7))],
      ['three scales for four trees', 'CONFIG_CLOTH_SWING_SCALE_PER_TREE', 'config.cloth."bottomwear".swing.scales', withCloth((r) => (r.bottomwear.swing = { scales: [1.3, 1, 1.3] }))],
      // A23 by hand: step 1/60, mass 1, damping 0.85 (rig-c's default; front hair declares none) -> bound 2(1 + 0.85) = 3.7;
      // strength 13400 is k = 13400/3600 = 3.722, past it, and 13300 (the positive control above) 3.694, below it. Damping 0.7
      // (the skirt's odd trees) gives 3.4: strength 12300 is k = 3.417, past that bound and below the even trees' 3.7.
      ['a strength past the bound', 'CONFIG_CLOTH_SPRING_STABLE', 'config.cloth."front hair".strength.edge', withCloth((r) => (r['front hair'].strength = { trunk: 100, branch: 100, edge: 13400 }))],
      ['a strength past the alternate damping\'s bound only', 'CONFIG_CLOTH_SPRING_STABLE', 'config.cloth."bottomwear".strength.branch', withCloth((r) => (r.bottomwear.strength = { trunk: 100, branch: 12300, edge: 50 }))],
      ['a swing on back hair', 'CONFIG_CLOTH_SWING_SCALE_PER_TREE', 'config.cloth."back hair".swing', withCloth((r) => (r['back hair'].swing = { scales: [1, 1] }))],
      ['no chains on bottomwear', 'CONFIG_FIELD_PRESENT', 'config.cloth."bottomwear".chains', withCloth((r) => delete r.bottomwear.chains)],
      ['no chains on front hair', 'CONFIG_FIELD_PRESENT', 'config.cloth."front hair".chains', withCloth((r) => delete r['front hair'].chains)],
      ['no wind', 'CONFIG_FIELD_PRESENT', 'config.cloth."front hair".wind', withCloth((r) => delete r['front hair'].wind)],
      ['translate 0', 'CONFIG_FIELD_TYPE', 'config.cloth."bottomwear".translate', withCloth((r) => (r.bottomwear.translate = 0))],
      ['links 0', 'CONFIG_FIELD_TYPE', 'config.cloth."front hair".links', withCloth((r) => (r['front hair'].links = 0))],
      ['an empty block', 'CONFIG_FIELD_PRESENT', 'config.cloth', { ...minimalConfig(), cloth: {} }],
    ];
    const outcomes = planted.map(([what, code, object, cfg]) => {
      const e = refusals(() => parseConfig(cfg));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'CF300_THE_CLOTH_RECIPE_LOADS_AND_EACH_PLANTED_FAULT_IS_REFUSED_ONCE_BY_ITS_RULE',
      loads.every((e) => e === null) && outcomes.every((o) => o.ok),
      `the fixture recipe (fixtures/cloth.ts) at the full loader, with an edge strength of 13300 (k 3.694 < 3.7), and at the layers door: ${loads.map((e) => (e === null ? 'loads' : codes(e))).join(', ')}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #364: a recipe that would draft something other than it says — no branch links, a response weaker at the tip, an alternate that alternates nothing, a swing scale missing for a tree, a spring past the step\'s stability bound (A23: k = strength·massInverse·step² < 2(1 + damping^(60·step))) — is refused by name, not drafted',
    );

    const at = (name: string, v: unknown): string => {
      const f = join(dir, name);
      writeFileSync(f, JSON.stringify(v));
      return f;
    };
    const door = refusals(() => loadClothConfig(at('door.json', { key: 'k', assemble: { rig_scale: 'not read' }, cloth: clothRecipe() })));
    const noCloth = refusals(() => loadClothConfig(at('none.json', { key: 'k' })));
    const stray = refusals(() => loadClothConfig(at('stray.json', { key: 'k', cloth: clothRecipe(), drape: 1 })));
    say(
      'CF301_THE_CLOTH_DOOR_READS_KEY_AND_CLOTH_AND_REFUSES_NEITHER_ABSENT_NOR_AN_UNKNOWN_KEY_IN_SILENCE',
      door === null &&
        noCloth !== null && noCloth.problems.length === 1 && noCloth.problems[0].code === 'CONFIG_FIELD_PRESENT' && noCloth.problems[0].object === 'config.cloth' &&
        stray !== null && stray.problems.length === 1 && stray.problems[0].code === 'CONFIG_KEY_KNOWN' && stray.problems[0].object === 'config.drape',
      `key + cloth + an unread assemble: ${door === null ? 'loads' : codes(door)}; no cloth: ${codes(noCloth)}; an unknown top-level key: ${codes(stray)}`,
      'propose runs before the rig sections exist, so its door requires only what it reads; a config is still never half-known',
    );

    const plain = parseConfig(minimalConfig());
    const clothed = parseConfig(withCloth());
    const same = JSON.stringify({ ...clothed, cloth: undefined }) === JSON.stringify(plain);
    const changed = JSON.stringify({ ...clothed }) === JSON.stringify(plain);
    say(
      'CF302_THE_FULL_LOADER_HANDS_ON_A_CLOTHED_CONFIG_UNCHANGED_BUT_FOR_THE_BLOCK',
      same && !changed,
      `the clothed config, cloth left out, equals the plain one: ${same}; with cloth it differs (the comparison can see a block): ${!changed}`,
      'the loader vouches for cloth and passes it on as written; no stage after propose reads it, and RG200 holds the rig bytes to that',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #70: a key beginning `x-` holds any JSON value in every object the
 * loader vouches for, and nothing reads it. The door, its edges, the three
 * refusals that now name it, the part-name maps where it stays shut, and an
 * early door. That nothing reads a record is BU08's (the build) and CF13's
 * (the painting meta), byte for byte.
 */
function runRecordConfigCases(say: (name: string, ok: boolean, detail: string, why: string) => void, temp: Temp, refusals: Refusals, codes: Codes, fixtureGeneration: FixtureGeneration): void {
  const one = (err: PartsError | null): Problem | null => (err !== null && err.problems.length === 1 ? err.problems[0] : null);
  const line = (q: Problem | null, err: PartsError | null): string => (q === null ? codes(err) : `${q.code}: ${q.object} — ${q.detail}`);
  const kinds: Record<string, unknown> = { 'x-status': { gate: 'green', built_with: '0.8.2' }, 'x-seeds': [3, 7], 'x-builds': 2, 'x-reviewed': null };

  // Three depths, four kinds of value at each, and x-seed_note holding an object.
  const deep = { ...minimalConfig(), ...kinds };
  const g = fixtureGeneration();
  deep.generation = { ...g, ...kinds, 'x-seed_note': { why: 'a record, not an annotation' }, 'x-seeds_tried': [{ seed: 3, why: 'two figures' }], sampler: { ...(g.sampler as Record<string, unknown>), ...kinds } };
  const motion = deep.motion as Record<string, unknown>;
  motion.blink = { ...(motion.blink as Record<string, unknown>), ...kinds };
  const deepErr = refusals(() => parseConfig(deep));
  say(
    'CF50_RECORDS_UNDER_X_KEYS_LOAD_AT_THREE_DEPTHS_HOLDING_AN_OBJECT_AN_ARRAY_A_NUMBER_AND_NULL',
    deepErr === null,
    `${Object.keys(kinds).join(', ')} (an object, an array, a number, null) at config, config.generation, config.generation.sampler and config.motion.blink, with generation.x-seed_note holding an object and generation.x-seeds_tried a list of seeds with reasons -> ${deepErr === null ? 'loads' : codes(deepErr)}`,
    'issue #70: a project keeps its own records — gate results, rejected seeds — beside the conditions that made the rig; the record test comes before the annotation test, so x-seed_note is a record and may hold an object',
  );

  // The entry kinds that meet a test before Check.object: a bone entry (chain or
  // single by `'chain' in entry`), a track (the same), a patch (a bespoke `bone`
  // refusal first); and an entry of a part-name map, which Check.object checks.
  const entriesCfg = minimalConfig();
  const bones = entriesCfg.bones as Array<Record<string, unknown>>;
  bones[0]['x-placed'] = [32, 40];
  bones[3]['x-placed'] = null;
  const tracks = (entriesCfg.motion as { tracks: Array<Record<string, unknown>> }).tracks;
  tracks[0]['x-was'] = { amp: 0 };
  tracks[1]['x-was'] = 1;
  const asm = entriesCfg.assemble as Record<string, unknown>;
  (asm.extend_below_crop as Array<Record<string, unknown>>)[0]['x-n'] = 0;
  asm.patches = [{ name: 'hem', box: [2, 40, 30, 44], alpha: 'box', draw: 'back', 'x-bone': 'hip', 'x-from': { issue: 28 } }];
  (entriesCfg.regions as Record<string, unknown>).hem = 'hip';
  ((entriesCfg.meshes as Record<string, Record<string, unknown>>).robe)['x-grid_was'] = 4;
  const entriesErr = refusals(() => parseConfig(entriesCfg));
  const boneStill = structuredClone(entriesCfg);
  ((boneStill.assemble as Record<string, unknown>).patches as Array<Record<string, unknown>>)[0].bone = 'hip';
  const boneLine = one(refusals(() => parseConfig(boneStill)));
  say(
    'CF51_A_RECORD_ON_A_BONE_A_TRACK_A_PATCH_AN_EXTEND_AND_A_MESH_ENTRY_LOADS_AND_A_PATCH_BONE_IS_STILL_REFUSED',
    entriesErr === null && boneLine?.code === 'CONFIG_KEY_KNOWN' && boneLine.object === 'config.assemble.patches[0].bone' && boneLine.detail.includes('config.regions.<name>'),
    `x- records on bones[0] (single), bones[3] (chain), tracks[0] (single), tracks[1] (chain), extend_below_crop[0], patches[0] (x-bone among them) and meshes.robe -> ${entriesErr === null ? 'loads' : codes(entriesErr)}; the same patch with a plain bone besides -> ${line(boneLine, null)}`,
    'a bone and a track are told chain from single by a test before Check.object, and a patch meets a bespoke bone refusal first; none of those tests looks at an x- key, so each entry is an object Check.object vouches for and the door is open there. That the records change no byte of the build is BU08\'s',
  );

  const status = one(refusals(() => parseConfig({ ...minimalConfig(), status: { gate: 'green' } })));
  const nested = one(refusals(() => parseConfig({ ...minimalConfig(), motion: { ...(minimalConfig().motion as Record<string, unknown>), colour: 'warm' } })));
  const doors = (q: Problem | null): boolean => q !== null && q.detail.includes('a project\'s own record goes under a key beginning "x-" (any JSON, read by nothing)') && q.detail.includes('a remark under note or <name>_note (a string)');
  say(
    'CF52_A_PLAIN_UNKNOWN_KEY_IS_STILL_REFUSED_AND_THE_REFUSAL_NAMES_BOTH_DOORS',
    status?.code === 'CONFIG_KEY_KNOWN' && status.object === 'config.status' && status.detail.startsWith('is not a field here; known: key, ') && doors(status) && nested?.code === 'CONFIG_KEY_KNOWN' && nested.object === 'config.motion.colour' && doors(nested),
    `status: {"gate":"green"} -> ${line(status, null)}; motion.colour -> ${nested === null ? 'not one refusal' : `${nested.code} ${nested.object}, naming the doors: ${doors(nested)}`}`,
    'issue #70: the downstream author stripped the keys from a copy on every rebuild because the refusal listed the known fields and stopped; typo protection is the point of the loader, so the key is still refused, and the refusal now says where a record goes',
  );

  const near = ['xstatus', 'x_status', 'X-status', 'x-'].map((k) => ({ k, q: one(refusals(() => parseConfig({ ...minimalConfig(), [k]: { gate: 'green' } }))) }));
  const shortest = refusals(() => parseConfig({ ...minimalConfig(), 'x-s': 1 }));
  say(
    'CF53_XSTATUS_X_UNDERSCORE_A_CAPITAL_X_AND_A_BARE_X_DASH_ARE_REFUSED_AND_X_DASH_ONE_CHARACTER_LOADS',
    near.every(({ k, q }) => q?.code === 'CONFIG_KEY_KNOWN' && q.object === `config.${k}` && doors(q)) && shortest === null,
    `${near.map(({ k, q }) => `"${k}" -> ${q === null ? 'not one refusal' : `${q.code} ${q.object}`}`).join('; ')}; "x-s" -> ${codes(shortest)}`,
    'the prefix is exactly "x-" and a name after it: a near miss is a typo the loader names, not a record it swallows, and a bare "x-" names nothing',
  );

  const retiredAt = (key: string): Problem | null => one(refusals(() => parseConfig({ ...minimalConfig(), generation: { ...fixtureGeneration(), [key]: key === 'seed0' ? 3 : [3, 7] } })));
  const tried = retiredAt('seeds_tried');
  const seed0 = retiredAt('seed0');
  const structured = (q: Problem | null): boolean => q?.code === 'CONFIG_KEY_RETIRED' && q.detail.includes('the search belongs in generation.seed_note') && q.detail.includes('or as a structured record in generation.x-seeds_tried');
  say(
    'CF54_A_RETIRED_SEED_KEY_STAYS_RETIRED_AND_ITS_REFUSAL_NAMES_THE_STRUCTURED_DOOR',
    structured(tried) && tried?.object === 'config.generation.seeds_tried' && structured(seed0) && seed0?.object === 'config.generation.seed0',
    `generation.seeds_tried -> ${line(tried, null)}; generation.seed0 -> ${seed0 === null ? 'not one refusal' : `${seed0.code}, naming the structured door: ${structured(seed0)}`}`,
    'issue #70: a list of seeds with reasons is exactly the record the string rule refused; the retired key keeps its sentence, because a plain seeds_tried still is not a field, and gains the place a structured search now goes',
  );

  const objNote = one(refusals(() => parseConfig({ ...minimalConfig(), status_note: { gate: 'green' } })));
  const samplerNote = one(refusals(() => parseConfig({ ...minimalConfig(), generation: { ...fixtureGeneration(), sampler: { ...(fixtureGeneration().sampler as Record<string, unknown>), note: 4 } } })));
  const recordDoor = (q: Problem | null): boolean => q?.code === 'CONFIG_FIELD_TYPE' && q.detail.includes('an annotation is a string — a structured record goes under a key beginning "x-" (any JSON, read by nothing)');
  say(
    'CF55_A_NON_STRING_ANNOTATION_IS_STILL_REFUSED_AND_ITS_REFUSAL_NAMES_THE_RECORD_DOOR',
    recordDoor(objNote) && objNote?.object === 'config.status_note' && objNote.detail.startsWith('is {"gate":"green"}; ') && recordDoor(samplerNote) && samplerNote?.object === 'config.generation.sampler.note',
    `status_note: {"gate":"green"} -> ${line(objNote, null)}; generation.sampler.note: 4 -> ${samplerNote === null ? 'not one refusal' : `${samplerNote.code} ${samplerNote.object}`}`,
    'a note is prose beside the value it explains, and the string rule is what keeps it that; an author who wrote an object there meant a record, and is told where one goes',
  );

  // The part-name maps: the refusal an x- key meets there, measured, is the one
  // any part the plan does not make meets — the same code and the same words.
  const mapCase = (name: string, edit: (c: Record<string, unknown>, key: string) => void): { x: string[]; plain: string[] } => {
    const run = (key: string): string[] => {
      const c = minimalConfig();
      edit(c, key);
      return refusals(() => parseConfig(c))?.problems.map((q) => `${q.code} ${q.object} — ${q.detail}`.replaceAll(key, '<part>')) ?? [];
    };
    return { x: run('x-foo'), plain: run(`ghost_${name}`) };
  };
  const maps = {
    meshes: mapCase('meshes', (c, k) => { (c.meshes as Record<string, unknown>)[k] = { grid: 8, r: 4, segments: ['chest'] }; }),
    regions: mapCase('regions', (c, k) => { (c.regions as Record<string, unknown>)[k] = 'head'; }),
    still: mapCase('still', (c, k) => {
      const m = c.motion as { blink: Record<string, unknown> };
      m.blink.still = { [k]: { row: 3, bone: 'chest' } };
    }),
  };
  const shut = Object.values(maps).every((m) => m.x.length === 1 && m.x.join() === m.plain.join());
  const partCfg = minimalConfig();
  ((partCfg.assemble as Record<string, unknown>).plan as unknown[]).push(['x-cape', 'full', 'bottomwear']);
  (partCfg.regions as Record<string, unknown>)['x-cape'] = 'hip';
  const partErr = refusals(() => parseConfig(partCfg));
  const partMissing = structuredClone(partCfg);
  delete (partMissing.regions as Record<string, unknown>)['x-cape'];
  const unattached = one(refusals(() => parseConfig(partMissing)));
  say(
    'CF56_THE_DOOR_IS_SHUT_INSIDE_MESHES_REGIONS_AND_BLINK_STILL_WHERE_AN_X_KEY_IS_A_PART_NAME',
    shut && maps.meshes.x[0].startsWith('CONFIG_NAME_RESOLVES config.meshes.<part> — names a part that neither assemble.plan nor assemble.patches makes') && maps.still.x[0].startsWith('CONFIG_NAME_RESOLVES config.motion.blink.still.<part> — names "<part>", which config.regions does not attach') && partErr === null && unattached?.code === 'CONFIG_PART_ATTACHED' && unattached.object === 'part "x-cape"',
    `${Object.entries(maps).map(([k, m]) => `${k}["x-foo"] -> ${m.x.join('; ') || 'loads'} (a part named ghost_${k}: ${m.x.join() === m.plain.join() ? 'the same' : m.plain.join('; ')})`).join(' | ')}; a plan part named x-cape on a region -> ${codes(partErr)}, and with its region removed -> ${line(unattached, null)}`,
    'issue #70: meshes, regions and blink.still are keyed by part name, so an x- key there is a part name and meets whatever a part the plan does not make meets — it is never a record nothing reads. The positive half: a part named x-cape is a part, attached and required to be like any other',
  );

  const dir = temp('records-early');
  try {
    const early = { key: 'fixture', ...kinds, seethrough: { resolution: 1024, steps: 30, seed: 42, offload: true, ...kinds }, assemble: { rig_scale: 0.5, ...kinds } };
    const paintOnly = { key: 'fixture', ...kinds, generation: { ...fixtureGeneration(), ...kinds, sampler: { ...(fixtureGeneration().sampler as Record<string, unknown>), ...kinds } } };
    writeFileSync(join(dir, 'early.json'), JSON.stringify(early));
    writeFileSync(join(dir, 'paint.json'), JSON.stringify(paintOnly));
    writeFileSync(join(dir, 'typo.json'), JSON.stringify({ ...early, status: { gate: 'green' } }));
    const layersErr = refusals(() => loadEarlyConfig(join(dir, 'early.json'), 'layers'));
    const paintErr = refusals(() => loadEarlyConfig(join(dir, 'paint.json'), 'paint'));
    const typo = one(refusals(() => loadEarlyConfig(join(dir, 'typo.json'), 'layers')));
    say(
      'CF57_AN_EARLY_DOOR_ACCEPTS_A_RECORD_AND_STILL_REFUSES_A_PLAIN_UNKNOWN_NAMING_THE_DOORS',
      layersErr === null && paintErr === null && typo?.code === 'CONFIG_KEY_KNOWN' && typo.object === 'config.status' && doors(typo),
      `loadEarlyConfig(…, "layers") with records at config, seethrough and assemble -> ${codes(layersErr)}; loadEarlyConfig(…, "paint") with records at config, generation and generation.sampler -> ${codes(paintErr)}; the layers config plus a plain status -> ${line(typo, null)}`,
      'the early doors read through the same Check.object, so a config that carries its records from the first step is not refused before the rig exists and accepted after',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export {
  runRequirementsConfigControls, runBustConfigControls, runArmSplitConfigControls,
  runProposedRigScaleConfigControls, runStopConfigControls, runSkirtPartConfigControls,
  runClothConfigControls, runRecordConfigCases,
};
