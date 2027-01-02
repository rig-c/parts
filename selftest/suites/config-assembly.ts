/** Patch, cut, fill, and limb segment config controls (CF07, CF73–CF78, CF450, CF287–CF470). */
import { limbConfig } from '../../fixtures/assemble_fixture.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { parseConfig, parseEarlyConfig, parseProposalSections } from '../../src/config.ts';
import { PartsError } from '../../src/errors.ts';
import { type Temp, type Refusals, type Codes } from './config-shared.ts';

type ConfigSay = (name: string, ok: boolean, detail: string, why: string) => void;

export function runPatchAndCutConfigControls(say: ConfigSay, temp: Temp, refusals: Refusals, codes: Codes): void {
  // assemble.patches (issue #28): one entry that loads, then every malformed
  // one alone, each refused exactly once under its code and its object.
  const patchCfg = (entries: unknown[], edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = minimalConfig();
    (c.assemble as Record<string, unknown>).patches = entries;
    const regions = c.regions as Record<string, unknown>;
    for (const e of entries) if (typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string') regions[(e as { name: string }).name] = 'hip';
    edit(c);
    return c;
  };
  const hem = { name: 'hem', box: [2, 40, 30, 44], alpha: 'silhouette', draw: 'back' };
  const patchOk = refusals(() => parseConfig(patchCfg([hem, { ...hem, name: 'hem2', alpha: 'box', draw: { before: 'robe' } }, { ...hem, name: 'hem3', draw: 'front' }])));
  const patchMutants: Array<[string, unknown[], string, string, ((c: Record<string, unknown>) => void)?]> = [
    ['a name a plan part already has', [{ ...hem, name: 'face' }], 'CONFIG_PART_UNIQUE', 'config.assemble.patches[0].name'],
    ['a name two patches share', [hem, { ...hem }], 'CONFIG_PART_UNIQUE', 'config.assemble.patches[1].name'],
    ['a name that is a path', [{ ...hem, name: 'hem/x' }], 'CONFIG_PART_NAME', 'config.assemble.patches[0].name'],
    ['a box of three numbers', [{ ...hem, box: [2, 40, 30] }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].box'],
    ['a box with a negative corner', [{ ...hem, box: [-1, 40, 30, 44] }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].box'],
    ['an empty box', [{ ...hem, box: [30, 40, 30, 44] }], 'CONFIG_PATCH_BOX', 'config.assemble.patches[0].box'],
    ['an unknown alpha rule', [{ ...hem, alpha: 'union' }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].alpha'],
    ['a draw target no plan part has', [{ ...hem, draw: { before: 'skirt' } }], 'CONFIG_NAME_RESOLVES', 'config.assemble.patches[0].draw.before'],
    ['a draw value that is no position', [{ ...hem, draw: 'middle' }], 'CONFIG_FIELD_TYPE', 'config.assemble.patches[0].draw'],
    ['a draw object with an unknown key', [{ ...hem, draw: { before: 'robe', after: 'face' } }], 'CONFIG_KEY_KNOWN', 'config.assemble.patches[0].draw.after'],
    ['a bone written on the patch', [{ ...hem, bone: 'hip' }], 'CONFIG_KEY_KNOWN', 'config.assemble.patches[0].bone'],
    ['a missing field', [{ name: 'hem', box: [2, 40, 30, 44], draw: 'back' }], 'CONFIG_FIELD_PRESENT', 'config.assemble.patches[0].alpha'],
    ['a patch with a mesh', [hem], 'CONFIG_PART_ATTACHED', 'part "hem"', (c) => { (c.meshes as Record<string, unknown>).hem = { grid: 8, r: 4, segments: ['chest'] }; }],
    ['a patch with no region', [hem], 'CONFIG_PART_ATTACHED', 'part "hem"', (c) => { delete (c.regions as Record<string, unknown>).hem; }],
    ['patches that are not an array', [], 'CONFIG_FIELD_TYPE', 'config.assemble.patches', (c) => { (c.assemble as Record<string, unknown>).patches = { hem }; }],
  ];
  const patchOutcomes = patchMutants.map(([what, entries, code, object, edit]) => {
    const err = refusals(() => parseConfig(patchCfg(entries, edit)));
    const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
    return { what, code, object, ok: one !== null && one.code === code && one.object === object, got: err === null ? 'loads' : err.problems.map((q) => `${q.code} ${q.object}`).join('; '), line: one };
  });
  const patchMissed = patchOutcomes.filter((o) => !o.ok);
  const boneLine = patchOutcomes.find((o) => o.what === 'a bone written on the patch')?.line;
  say(
    'CF07_A_PATCH_ENTRY_LOADS_AND_EVERY_MALFORMED_ONE_IS_REFUSED_ONCE_BY_NAME',
    patchOk === null && patchMissed.length === 0 && (boneLine?.detail.includes('config.regions.<name>') ?? false),
    patchOk !== null
      ? `three good patches are refused: ${codes(patchOk)}`
      : patchMissed.length === 0
        ? `three patches (back, before robe, front; silhouette and box) load; ${patchOutcomes.length} planted entries, each refused exactly once under its code and object; e.g. ${boneLine?.code}: ${boneLine?.object} — ${boneLine?.detail}`
        : patchMissed.map((o) => `${o.what}: wanted ${o.code} at ${o.object}, got ${o.got}`).join(' | '),
    'issue #28: a patch is a part the tool cuts from the painting, so every field that places it resolves by name or is refused by name; the bone is not a patch field because a region\'s bone already has one place, config.regions',
  );

  // assemble.cuts (issue #170): one entry that loads — its piece a mesh, unlike a patch — then every malformed one alone,
  // each refused exactly once under its code and its object.
  const cutCfg = (entries: unknown[], edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = minimalConfig();
    const a = c.assemble as Record<string, unknown>;
    a.patches = [hem];
    a.cuts = entries;
    (c.regions as Record<string, unknown>).hem = 'hip';
    const regions = c.regions as Record<string, unknown>;
    for (const e of entries) if (typeof e === 'object' && e !== null && typeof (e as { into?: unknown }).into === 'string') regions[(e as { into: string }).into] = 'hip';
    edit(c);
    return c;
  };
  const tie = { from: 'robe', into: 'tie', polygon: [[2, 40], [30, 40], [30, 44]], draw: 'front', overlap: 0 };
  const cutOk = refusals(() =>
    parseConfig(
      cutCfg([tie, { ...tie, into: 'tie2', draw: { before: 'face' } }, { ...tie, from: 'face', into: 'tie3', draw: 'back' }], (c) => {
        delete (c.regions as Record<string, unknown>).tie;
        (c.meshes as Record<string, unknown>).tie = { grid: 8, r: 4, segments: ['hem'] };
      }),
    ),
  );
  const cutMutants: Array<[string, unknown[], string, string, ((c: Record<string, unknown>) => void)?]> = [
    ['a from no plan part has', [{ ...tie, from: 'skirt' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].from'],
    ['a from that is a patch', [{ ...tie, from: 'hem' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].from'],
    ["a from that is another cut's piece", [tie, { ...tie, from: 'tie', into: 'tie2' }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[1].from'],
    ['an into a plan part already has', [{ ...tie, into: 'face' }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[0].into'],
    ['an into a patch already has', [{ ...tie, into: 'hem' }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[0].into'],
    ['an into two cuts share', [tie, { ...tie, polygon: [[2, 50], [30, 50], [30, 54]] }], 'CONFIG_PART_UNIQUE', 'config.assemble.cuts[1].into'],
    ['an into that is a path', [{ ...tie, into: 'tie/x' }], 'CONFIG_PART_NAME', 'config.assemble.cuts[0].into'],
    ['a polygon of two points', [{ ...tie, polygon: [[2, 40], [30, 40]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon with a negative coordinate', [{ ...tie, polygon: [[2, 40], [30, -1], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon with a fractional coordinate', [{ ...tie, polygon: [[2, 40], [30.5, 40], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a polygon point of three numbers', [{ ...tie, polygon: [[2, 40, 0], [30, 40], [30, 44]] }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].polygon'],
    ['a draw value that is no position', [{ ...tie, draw: 'middle' }], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts[0].draw'],
    ['a draw target no plan part has', [{ ...tie, draw: { before: 'hem' } }], 'CONFIG_NAME_RESOLVES', 'config.assemble.cuts[0].draw.before'],
    ['a missing field', [{ from: 'robe', into: 'tie', polygon: tie.polygon, overlap: 0 }], 'CONFIG_FIELD_PRESENT', 'config.assemble.cuts[0].draw'],
    ['an unknown field', [{ ...tie, bone: 'hip' }], 'CONFIG_KEY_KNOWN', 'config.assemble.cuts[0].bone'],
    ['cuts that are not an array', [], 'CONFIG_FIELD_TYPE', 'config.assemble.cuts', (c) => { (c.assemble as Record<string, unknown>).cuts = { tie }; }],
  ];
  const cutOutcomes = cutMutants.map(([what, entries, code, object, edit]) => {
    const err = refusals(() => parseConfig(cutCfg(entries, edit)));
    const one = err !== null && err.problems.length === 1 ? err.problems[0] : null;
    return { what, code, object, ok: one !== null && one.code === code && one.object === object, got: err === null ? 'loads' : err.problems.map((q) => `${q.code} ${q.object}`).join('; '), line: one };
  });
  const cutMissed = cutOutcomes.filter((o) => !o.ok);
  const intoLine = cutOutcomes.find((o) => o.what === 'an into a plan part already has')?.line;
  say(
    'CF73_A_CUT_ENTRY_LOADS_AND_EVERY_MALFORMED_ONE_IS_REFUSED_ONCE_BY_NAME',
    cutOk === null && cutMissed.length === 0 && (intoLine?.detail.includes('assemble.plan[1]') ?? false),
    cutOk !== null
      ? `three good cuts (front, before face, back; one piece a mesh) are refused: ${codes(cutOk)}`
      : cutMissed.length === 0
        ? `three cuts (front, before face, back; the first piece a mesh) load; ${cutOutcomes.length} planted entries, each refused exactly once under its code and object; e.g. ${intoLine?.code}: ${intoLine?.object} — ${intoLine?.detail}`
        : cutMissed.map((o) => `${o.what}: wanted ${o.code} at ${o.object}, got ${o.got}`).join(' | '),
    'issue #170: a cut takes one plan part\'s pixels into a new part, so its source resolves to a plan part by name, its new name collides with no other part, and its polygon is rig pixels or nothing; a piece of a piece or of a patch would have no single layer behind it',
  );

  // The piece is a part like any other: the coverage rule holds it (neither a mesh nor a region is refused naming it),
  // two malformed cuts are named in one refusal, and plain assemble's early door reads the field with the same rules.
  const unattachedCut = refusals(() => parseConfig(cutCfg([tie], (c) => { delete (c.regions as Record<string, unknown>).tie; })));
  const bothCut = refusals(() => parseConfig(cutCfg([{ ...tie, from: 'skirt' }, { ...tie, into: 'tie2', polygon: [[1, 1]] }])));
  const early = (cuts: unknown): Record<string, unknown> => ({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [0, 0, 32, 32] }, assemble: { rig_scale: 0.5, plan: (minimalConfig().assemble as Record<string, unknown>).plan, cuts } });
  const earlyOk = refusals(() => parseEarlyConfig(early([tie]), 'assemble'));
  const earlyBad = refusals(() => parseEarlyConfig(early([{ ...tie, from: 'skirt' }]), 'assemble'));
  const layersDoor = refusals(() => parseEarlyConfig(early([{ ...tie, from: 'skirt' }]), 'layers'));
  const pairs = (e: PartsError | null): string => (e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; '));
  say(
    'CF74_A_CUT_PIECE_MUST_BE_ATTACHED_AND_EVERY_BAD_CUT_IS_NAMED_IN_ONE_REFUSAL_THROUGH_EITHER_DOOR',
    pairs(unattachedCut) === 'CONFIG_PART_ATTACHED part "tie"' &&
      pairs(bothCut) === 'CONFIG_NAME_RESOLVES config.assemble.cuts[0].from; CONFIG_FIELD_TYPE config.assemble.cuts[1].polygon' &&
      earlyOk === null &&
      pairs(earlyBad) === 'CONFIG_NAME_RESOLVES config.assemble.cuts[0].from' &&
      layersDoor === null,
    `a piece with neither a mesh nor a region -> ${pairs(unattachedCut)}; a bad from and a one-point polygon -> ${pairs(bothCut)}; plain assemble's door: a good cut -> ${pairs(earlyOk)}, a bad from -> ${pairs(earlyBad)}; the layers door, which reads no plan -> ${pairs(layersDoor)}`,
    'a piece the rig cannot attach is a refusal before any stage runs, as for a plan part; and assemble, which makes the piece, reads the field before it writes',
  );

  // A cut's overlap is required and is a whole number of rig pixels, 0 allowed: no width is guessed for the band.
  const overlapOf = (o: unknown): string => {
    const entry: Record<string, unknown> = { ...tie, overlap: o };
    if (o === undefined) delete entry.overlap;
    const e = refusals(() => parseConfig(cutCfg([entry])));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; ');
  };
  const ov = { zero: overlapOf(0), three: overlapOf(3), missing: overlapOf(undefined), negative: overlapOf(-1), half: overlapOf(1.5), text: overlapOf('2') };
  say(
    'CF77_A_CUT_S_OVERLAP_IS_REQUIRED_AND_A_NON_NEGATIVE_INTEGER',
    ov.zero === 'loads' && ov.three === 'loads' && ov.missing === 'CONFIG_FIELD_PRESENT config.assemble.cuts[0].overlap' &&
      [ov.negative, ov.half, ov.text].every((x) => x === 'CONFIG_FIELD_TYPE config.assemble.cuts[0].overlap'),
    `0 -> ${ov.zero}; 3 -> ${ov.three}; absent -> ${ov.missing}; -1 -> ${ov.negative}; 1.5 -> ${ov.half}; "2" -> ${ov.text}`,
    'HQ\'s ruling on #170: the band the base keeps under a piece is the author\'s to state, like draw — absent is a refusal naming the field, never a default',
  );

  // Issue #193: a cut's under is optional and, when present, a non-empty path string. The loader does not open the
  // file (the assemble stage reads it, relative to the config's directory), so a path to nothing still loads here.
  const underOf = (u: unknown, door: 'full' | 'assemble' = 'full'): string => {
    const entry: Record<string, unknown> = { ...tie, under: u };
    const e = refusals(() => (door === 'full' ? parseConfig(cutCfg([entry])) : parseEarlyConfig(early([entry]), 'assemble')));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}`).join('; ');
  };
  const un = { path: underOf('under/tie.png'), early: underOf('under/tie.png', 'assemble'), blank: underOf(''), num: underOf(3), nul: underOf(null), earlyBlank: underOf('', 'assemble') };
  say(
    'CF78_A_CUT_S_UNDER_IS_AN_OPTIONAL_NON_EMPTY_PATH_THROUGH_EITHER_DOOR',
    un.path === 'loads' && un.early === 'loads' && [un.blank, un.num, un.nul, un.earlyBlank].every((x) => x === 'CONFIG_FIELD_TYPE config.assemble.cuts[0].under'),
    `"under/tie.png" -> ${un.path} (plain assemble's door: ${un.early}); "" -> ${un.blank} (plain assemble's door: ${un.earlyBlank}); 3 -> ${un.num}; null -> ${un.nul}; absent -> CF73's good cuts`,
    'issue #193: the fill under a piece is the author\'s image, named by path; anything but a path is refused at the field, and an absent field is #170\'s cut exactly',
  );

  // CF450 — issue #360 (unit C): a cut's under_fill is optional and, when present, the one value "colour", through both
  // doors. The loader does not ask whether the cut has an under to fill with — a hidden-art layer can be one, and only
  // the assemble stage reads the layers (ASSEMBLE_UNDER_FILL_SOURCE, AS452) — so "colour" with no under file loads here.
  const fillOf = (f: unknown, door: 'full' | 'assemble' = 'full', under: string | null = 'under/tie.png'): string => {
    const entry: Record<string, unknown> = { ...tie, ...(under === null ? {} : { under }), under_fill: f };
    const e = refusals(() => (door === 'full' ? parseConfig(cutCfg([entry])) : parseEarlyConfig(early([entry]), 'assemble')));
    return e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ');
  };
  const fl = {
    colour: fillOf('colour'),
    early: fillOf('colour', 'assemble'),
    bare: fillOf('colour', 'full', null),
    alpha: fillOf('alpha'),
    color: fillOf('color'),
    blank: fillOf(''),
    num: fillOf(1),
    nul: fillOf(null),
    earlyAlpha: fillOf('alpha', 'assemble'),
  };
  const fillRefused = (x: string): boolean => x.startsWith('CONFIG_FIELD_TYPE config.assemble.cuts[0].under_fill: is ') && x.includes('; "colour" is required') && !x.includes('; CONFIG_');
  say(
    'CF450_A_CUT_S_UNDER_FILL_IS_THE_ONE_VALUE_COLOUR_THROUGH_EITHER_DOOR_AND_ANY_OTHER_IS_REFUSED_AT_THE_FIELD',
    fl.colour === 'loads' && fl.early === 'loads' && fl.bare === 'loads' && [fl.alpha, fl.color, fl.blank, fl.num, fl.nul, fl.earlyAlpha].every(fillRefused) && fl.alpha.startsWith('CONFIG_FIELD_TYPE config.assemble.cuts[0].under_fill: is "alpha"'),
    `"colour" -> ${fl.colour} (plain assemble's door: ${fl.early}; with no under file: ${fl.bare}); "alpha" -> ${fl.alpha}; "color" -> ${fl.color.split(': ')[0]}; "" -> ${fl.blank.split(': ')[0]}; 1 -> ${fl.num.split(': ')[0]}; null -> ${fl.nul.split(': ')[0]}; "alpha" through plain assemble's door -> ${fl.earlyAlpha.split(': ')[0]}; absent -> CF78's cuts`,
    'issue #360 item 11: the colour-only fill is opt-in and has one spelling; a near miss ("color", "alpha") would otherwise be read as the absent field and fill the alpha the author asked to keep, so it is refused at the field, through the full loader and plain assemble\'s alike',
  );
}

export function runLimbConfigControls(say: ConfigSay, refusals: Refusals, codes: Codes): void {
  // CF287 — issue #349: the limbs block. The limb fixture's config (fixtures/assemble_fixture.ts, limbConfig) loads in
  // the full loader and at the assemble door; each planted entry is refused once, under its code and object.
  const limbCfg = (edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = structuredClone(limbConfig());
    edit(c);
    return c;
  };
  const seg = (c: Record<string, unknown>, limb: string, i: number): Record<string, unknown> => (c.limbs as Record<string, { segments: Array<Record<string, unknown>> }>)[limb].segments[i];
  const loads287 = [refusals(() => parseConfig(limbCfg())), refusals(() => parseEarlyConfig(limbCfg(), 'assemble'))];
  const planted287: Array<[string, Record<string, unknown>, string, string]> = [
    ['a limb part on another bone', limbCfg((c) => ((c.regions as Record<string, string>).forearm_r = 'sleeve_r0')), 'CONFIG_LIMB_BONE', 'config.regions.forearm_r'],
    ['a lower bone not under the upper', limbCfg((c) => (seg(c, 'arm_r', 1).bone = 'leg_r1')), 'CONFIG_LIMB_BONES_CHAIN', 'config.limbs.arm_r.segments[1].bone'],
    ['a part taken twice with another between', limbCfg((c) => (c.limbs as Record<string, unknown>).leg_r = { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'shoes', bone: 'leg_r1', joint: 'knee' }, { part: 'foot_r', from: 'legs', bone: 'foot_r', joint: 'ankle' }] }), 'CONFIG_LIMB_FROM_RUN', 'config.limbs.leg_r.segments[2].from'],
    ['a range that leaves out rest', limbCfg((c) => (seg(c, 'arm_r', 1).range = [5, 30])), 'CONFIG_LIMB_RANGE', 'config.limbs.arm_r.segments[1].range'],
    ['a range that is no pair', limbCfg((c) => (seg(c, 'arm_r', 1).range = [-10])), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].range'],
    ['a joint on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).joint = 'shoulder')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].joint'],
    ['a lower segment with no joint', limbCfg((c) => delete seg(c, 'arm_r', 1).joint), 'CONFIG_FIELD_PRESENT', 'config.limbs.arm_r.segments[1].joint'],
    ['a limb of one segment', limbCfg((c) => ((c.limbs as Record<string, { segments: unknown[] }>).arm_r.segments = [{ part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' }])), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments'],
    ['a from that is no part', limbCfg((c) => (seg(c, 'arm_r', 0).from = 'sleeve')), 'CONFIG_NAME_RESOLVES', 'config.limbs.arm_r.segments[0].from'],
    ['a limb part named as a plan part', limbCfg((c) => {
      seg(c, 'arm_r', 0).part = 'shoes';
    }), 'CONFIG_PART_UNIQUE', 'config.limbs.arm_r.segments[0].part'],
    ['the taken part still attached', limbCfg((c) => ((c.regions as Record<string, string>).arm = 'hip')), 'CONFIG_NAME_RESOLVES', 'config.regions.arm'],
    ['a cap that is no path', limbCfg((c) => (seg(c, 'arm_r', 1).cap = '')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap'],
  ];
  const outcomes287 = planted287.map(([what, c, code, object]) => {
    const e = refusals(() => parseConfig(c));
    return { what, ok: e !== null && e.problems.filter((q) => q.code === code && q.object === object).length === 1, got: codes(e) };
  });
  const earlyNoBones = refusals(() => parseEarlyConfig(limbCfg((c) => delete c.bones), 'assemble'));
  const rangeOk = refusals(() => parseConfig(limbCfg((c) => (seg(c, 'arm_r', 1).range = [-10, 140]))));
  const withoutLimbs = refusals(() => parseConfig(limbCfg((c) => {
    delete c.limbs;
    c.regions = { legs: 'hip', shoes: 'hip', arm: 'hip' };
  })));
  say(
    'CF287_A_LIMBS_BLOCK_LOADS_AND_EACH_PLANTED_FAULT_IS_REFUSED_ONCE_BY_NAME',
    loads287.every((e) => e === null) && outcomes287.every((o) => o.ok) && rangeOk === null && withoutLimbs === null && earlyNoBones !== null && earlyNoBones.problems.some((q) => q.code === 'CONFIG_FIELD_PRESENT' && q.object === 'config.bones'),
    `the limb fixture loads: ${loads287.map((e) => (e === null ? 'yes' : codes(e))).join(', ')} (full, assemble door); a range [-10, 140] ${rangeOk === null ? 'loads' : codes(rangeOk)}; without limbs, the plan parts attached ${withoutLimbs === null ? 'load' : codes(withoutLimbs)}; at the assemble door with no bones: ${codes(earlyNoBones)}; planted: ${outcomes287.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #349: a limb names its parts, the parts they come from, and one bone each, the lower bone hanging from the upper; every name resolves or is refused by name, the part a limb takes is not a part itself, the joint and the range sit on the segment below the joint, and the range is measured from rest so rest is in it',
  );

  // CF440 — issue #360 (unit B): the cut's geometry at a joint, `edge: "feather"` and `cap_shape: "disc"`, on the
  // segment below it. Both load at both doors; any other value, and either field on the upper segment, is refused
  // once, by name, at both doors.
  const shaped440 = limbCfg((c) => Object.assign(seg(c, 'leg_r', 1), { edge: 'feather', cap_shape: 'disc' }));
  const loads440 = [refusals(() => parseConfig(shaped440)), refusals(() => parseEarlyConfig(shaped440, 'assemble'))];
  const read440 = parseConfig(shaped440).limbs?.leg_r.segments[1];
  const planted440: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['edge "soft"', limbCfg((c) => (seg(c, 'arm_r', 1).edge = 'soft')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].edge', 'is "soft"; "feather" is required'],
    ['edge true', limbCfg((c) => (seg(c, 'arm_r', 1).edge = true)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].edge', 'is true; "feather" is required'],
    ['cap_shape "round"', limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'round')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap_shape', 'is "round"; "disc" or "ball" is required'],
    ['edge on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).edge = 'feather')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].edge', 'is not a field on the upper segment'],
    ['cap_shape on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cap_shape = 'disc')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cap_shape', 'is not a field on the upper segment'],
  ];
  const outcomes440 = planted440.map(([what, c, code, object, start]) => {
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF440_A_LIMB_SEGMENT_S_EDGE_AND_CAP_SHAPE_LOAD_BELOW_A_JOINT_AND_ANY_OTHER_VALUE_OR_PLACE_IS_REFUSED_ONCE_BY_NAME_AT_BOTH_DOORS',
    loads440.every((e) => e === null) && read440?.edge === 'feather' && read440?.cap_shape === 'disc' && outcomes440.every((o) => o.ok),
    `edge "feather" and cap_shape "disc" on leg_r's knee: ${loads440.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door), read as ${JSON.stringify({ edge: read440?.edge, cap_shape: read440?.cap_shape })}; planted: ${outcomes440.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #360 (unit B): the two fields are the joint\'s, so they sit on the segment below it, as joint, range and cap do; each takes the one value it names, absent being the hard cut and the layer\'s half-disc, so no spelling is read as a nearby one and a field on the upper segment, which sits below no joint, is refused rather than ignored',
  );

  // CF520 — issue #579: `cap_shape: "ball"` on the segment below a joint loads at both doors and is read as written; a
  // spelling near it, and the value on the upper segment, are each refused once, by name, at both doors.
  const ball520 = limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'ball'));
  const loads520 = [refusals(() => parseConfig(ball520)), refusals(() => parseEarlyConfig(ball520, 'assemble'))];
  const read520 = parseConfig(ball520).limbs?.arm_r.segments[1].cap_shape;
  const planted520: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['cap_shape "Ball"', limbCfg((c) => (seg(c, 'arm_r', 1).cap_shape = 'Ball')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cap_shape', 'is "Ball"; "disc" or "ball" is required'],
    ['cap_shape "ball" on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cap_shape = 'ball')), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cap_shape', 'is not a field on the upper segment'],
  ];
  const outcomes520 = planted520.map(([what, c, code, object, start]) => {
    const both = [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble'))];
    const ok = both.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && e.problems[0].detail.startsWith(start));
    return { what, ok, got: both.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF520_CAP_SHAPE_BALL_LOADS_BELOW_A_JOINT_AND_A_NEAR_SPELLING_OR_THE_UPPER_SEGMENT_IS_REFUSED_ONCE_BY_NAME_AT_BOTH_DOORS',
    loads520.every((e) => e === null) && read520 === 'ball' && outcomes520.every((o) => o.ok),
    `cap_shape "ball" on arm_r's elbow: ${loads520.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door), read as ${JSON.stringify(read520)}; planted: ${outcomes520.map((o) => `${o.what} ${o.ok ? 'refused once at both doors' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #579: the ball is a second value of the field "disc" introduced, so it sits where that one does and is read exactly as written — a capitalised spelling is not mapped onto it, and the upper segment, which sits below no joint, still takes neither value',
  );

  // CF470 — issue #360 (unit D, item 14): `cut_band`, the band the cut is placed in, on the segment below a joint whose
  // two segments take one part. It loads at the three doors that read config.limbs (the full loader, the assemble door,
  // and the proposal sections `compare` reads); a band that is not a whole number of px from 1, one on the upper
  // segment, and one on a joint between two layers (leg_r's ankle: the shin takes "legs", the foot "shoes") are each
  // refused once, by name, at all three.
  const proposal470 = (c: Record<string, unknown>): Record<string, unknown> => ({ bones: c.bones, meshes: c.meshes, regions: c.regions, motion: c.motion, limbs: c.limbs });
  const banded470 = limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 3));
  const doors470 = (c: Record<string, unknown>): Array<ReturnType<typeof refusals>> => [refusals(() => parseConfig(c)), refusals(() => parseEarlyConfig(c, 'assemble')), refusals(() => parseProposalSections(proposal470(c)))];
  const loads470 = doors470(banded470);
  const read470 = parseConfig(banded470).limbs?.arm_r.segments[1].cut_band;
  const planted470: Array<[string, Record<string, unknown>, string, string, string]> = [
    ['cut_band 0', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 0)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is 0; a whole number of rig px, 1 or more, is required'],
    ['cut_band 2.5', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = 2.5)), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is 2.5; a whole number of rig px, 1 or more, is required'],
    ['cut_band "3"', limbCfg((c) => (seg(c, 'arm_r', 1).cut_band = '3')), 'CONFIG_FIELD_TYPE', 'config.limbs.arm_r.segments[1].cut_band', 'is "3"; a whole number of rig px, 1 or more, is required'],
    ['cut_band on the upper segment', limbCfg((c) => (seg(c, 'arm_r', 0).cut_band = 3)), 'CONFIG_KEY_KNOWN', 'config.limbs.arm_r.segments[0].cut_band', 'is not a field on the upper segment'],
    ['cut_band between two layers', limbCfg((c) => (seg(c, 'leg_r', 2).cut_band = 3)), 'CONFIG_KEY_KNOWN', 'config.limbs.leg_r.segments[2].cut_band', 'is not a field on a segment whose from ("shoes") is not the segment above\'s ("legs"); no line is cut between two layers'],
  ];
  const outcomes470 = planted470.map(([what, c, code, object, start]) => {
    const all = doors470(c);
    // The proposal sections are read under their own root, "proposal." for "config.".
    const objects = [object, object, object.replace(/^config\./, 'proposal.')];
    const ok = all.every((e, i) => e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === objects[i] && e.problems[0].detail.startsWith(start));
    return { what, ok, got: all.map((e) => codes(e)).join(' / ') };
  });
  say(
    'CF470_A_LIMB_SEGMENT_S_CUT_BAND_LOADS_BELOW_A_JOINT_IN_ONE_PART_AND_A_BAND_OF_NO_WHOLE_PX_OR_IN_THE_WRONG_PLACE_IS_REFUSED_ONCE_BY_NAME_AT_EVERY_DOOR',
    loads470.every((e) => e === null) && read470 === 3 && outcomes470.every((o) => o.ok),
    `cut_band 3 on arm_r's elbow: ${loads470.map((e) => (e === null ? 'loads' : codes(e))).join(', ')} (full, assemble door, proposal sections), read as ${String(read470)}; planted: ${outcomes470.map((o) => `${o.what} ${o.ok ? 'refused once at every door' : `NOT: ${o.got}`}`).join('; ')}`,
    'issue #360 (unit D): the band is the author\'s, a count of whole pixels the placement steps through, so no fraction or string is read as a nearby number; it is the joint\'s, so it sits below the joint; and a joint between two layers has no cut line to place, so a band there is refused rather than read by nothing',
  );
}
