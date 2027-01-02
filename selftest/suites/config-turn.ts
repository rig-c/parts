/** Turn auto-surface, roles, depths, bands, and moving-pair config controls (CF844, CF84–CF93). */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { loadConfigAndAnimations, parseConfig, turnMovingPartPair } from '../../src/config.ts';
import { Check } from '../../src/config-check.ts';
import { checkFaceAnimationBand } from '../../src/config-turn.ts';
import { PartsError } from '../../src/errors.ts';
import {
  EAR_DEPTH_RANGE,
  FACE_DEFORM_FRACTIONS,
  FACE_DEFORM_RANGES,
  FACE_RATED_PITCH_BAND,
  FACE_RATED_YAW_BAND,
  applyFaceSurfaceDeform,
  resolveFaceDeformFractions,
} from '../../src/turn.ts';
import { type Temp, type Refusals, type Codes, one75, show75 } from './config-shared.ts';

type ConfigSay = (name: string, ok: boolean, detail: string, why: string) => void;

export function runTurnAutoSurfaceConfigControls(say: ConfigSay, refusals: Refusals, codes: Codes): void {
  // Issue #844: numeric surface deforms cannot key both auto topologies.
  {
    const turnAutoConfig = (group: 'head' | 'body', role = 'surface', mode = 'auto'): Record<string, unknown> => {
      const raw = minimalConfig();
      const part = group === 'head' ? 'hair_back' : 'robe';
      const mesh = (raw.meshes as Record<string, Record<string, unknown>>)[part];
      if (mode !== 'grid') delete mesh.grid;
      if (mode === 'auto') mesh.auto = withPolicyMotion(syntheticPolicy(4));
      if (mode === 'contour') mesh.contour = { tolerance: 0, margin: 1, spacing: 4 };
      raw.turn = group === 'head'
        ? { pivot: 20, roles: { face: 'surface', [part]: role } }
        : { body: { pivot: 20, roles: { face: 'surface', [part]: role } } };
      return raw;
    };
    for (const group of ['head', 'body'] as const) {
      const part = group === 'head' ? 'hair_back' : 'robe';
      const field = group === 'head' ? `config.turn.roles.${part}` : `config.turn.body.roles.${part}`;
      const red = refusals(() => parseConfig(turnAutoConfig(group)));
      const modes = ['grid', 'contour'].map(mode => refusals(() => parseConfig(turnAutoConfig(group, 'surface', mode))));
      const carriers = ['unit', 'rear'].map(role => refusals(() => parseConfig(turnAutoConfig(group, role))));
      say(
        `CF844_${group.toUpperCase()}_AUTO_SURFACE_IS_REFUSED_WITH_A_WORKING_MESH_MODE`,
        red !== null && red.problems.length === 1 && red.problems[0].code === 'CONFIG_TURN_SURFACE_AUTO'
          && red.problems[0].object === field && [part, 'auto', 'grid', 'contour', 'unreduced source'].every(word => red.problems[0].detail.includes(word))
          && modes.every(e => e === null) && carriers.every(e => e === null),
        `auto surface: ${codes(red)}; grid/contour: ${modes.map(codes).join(', ')}; auto unit/rear: ${carriers.map(codes).join(', ')}`,
        'the candidate deform uses emitted vertices and influence order; the automatic motion gate also substitutes its unreduced reference with that motion',
      );
    }
    const legacy = turnAutoConfig('head');
    legacy.turn = { pivot: 1, depths: { face: 0.5, hair_back: 0.9 } };
    const plain = turnAutoConfig('body'); delete plain.turn;
    const legacyError = refusals(() => parseConfig(legacy));
    const plainError = refusals(() => parseConfig(plain));
    say('CF844_AUTO_WITHOUT_A_DEPTH_SURFACE_RETAINS_ITS_CONFIG_CONTRACT', legacyError === null && plainError === null,
      `legacy scalar turn: ${codes(legacyError)}; no turn: ${codes(plainError)}`,
      'only numeric depth-surface deforms require two topology-specific timelines; legacy bone carriers and absent turns do not');
  }
}

export function runTurnConfigControls(say: ConfigSay, temp: Temp, refusals: Refusals): void {
  // CF84 — issue #251: `turn` loads with a pivot and a depth per part the config attaches (an annotation beside them),
  // and each malformed field is refused at its field: no pivot, a pivot that is not a number, empty depths, a depth
  // for a part nobody attaches, a depth that is not a number, an unknown key, a turn that is not an object.
  const turned84 = (turn: unknown, edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> => {
    const c = { ...minimalConfig(), turn };
    edit(c);
    return c;
  };
  const TT = 'config.turn';
  const good84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.6 }, note: 'drafted by propose' })));
  const nopivot84 = refusals(() => parseConfig(turned84({ depths: { face: 0.4 } })));
  const text84 = refusals(() => parseConfig(turned84({ pivot: '0.5', depths: { face: 0.4 } })));
  const empty84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: {} })));
  const ghost84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, ghost: 0.3 } })));
  const nan84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: null } })));
  const typo84 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, centre: 0.5 })));
  const word84 = refusals(() => parseConfig(turned84('left')));
  say(
    'CF84_A_TURN_LOADS_AND_EVERY_MALFORMED_TURN_FIELD_IS_REFUSED_AT_ITS_FIELD',
    good84 === null &&
      one75(nopivot84, 'CONFIG_FIELD_PRESENT', `${TT}.pivot`, 'is absent and required') &&
      one75(text84, 'CONFIG_FIELD_TYPE', `${TT}.pivot`, 'is "0.5"; a finite number is required') &&
      one75(empty84, 'CONFIG_FIELD_TYPE', `${TT}.depths`, 'is {}; a non-empty object of part name -> See-through depth_median is required') &&
      one75(ghost84, 'CONFIG_NAME_RESOLVES', `${TT}.depths.ghost`) &&
      one75(nan84, 'CONFIG_FIELD_TYPE', `${TT}.depths.face`, 'is null; a finite number is required') &&
      one75(typo84, 'CONFIG_KEY_KNOWN', `${TT}.centre`) &&
      one75(word84, 'CONFIG_FIELD_TYPE', TT, 'is "left"; an object is required'),
    `{pivot 0.5, depths {face 0.4, robe 0.6}, note} -> ${show75(good84)}; planted: no pivot -> ${show75(nopivot84)}; "0.5" -> ${show75(text84)}; depths {} -> ${show75(empty84)}; ghost -> ${show75(ghost84)}; face null -> ${show75(nan84)}; centre -> ${show75(typo84)}; "left" -> ${show75(word84)}`,
    "issue #251: the turn is a pivot and a depth per part, both stated — no default pivot is guessed and no depth is invented for a part — and a depth for a part nothing draws would carry nothing, so it is refused by name",
  );

  // CF85 — the pivot must lie behind the nearest part. By hand on {face 0.4, robe 0.6}: the nearest is face at 0.4, so
  // 0.4 (the law's denominator 0) and 0.3 (every part against the dial) are refused by name; 0.400001 loads. A config
  // bone named "turn" is the control's name, refused only when the config has a turn.
  const at85 = refusals(() => parseConfig(turned84({ pivot: 0.4, depths: { face: 0.4, robe: 0.6 } })));
  const front85 = refusals(() => parseConfig(turned84({ pivot: 0.3, depths: { face: 0.4, robe: 0.6 } })));
  const just85 = refusals(() => parseConfig(turned84({ pivot: 0.400001, depths: { face: 0.4, robe: 0.6 } })));
  const addTurnBone = (c: Record<string, unknown>): void => {
    c.bones = [...(c.bones as unknown[]), { name: 'turn', parent: 'root', at: [32, 60] }];
  };
  const bone85 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 } }, addTurnBone)));
  const noTurn85 = refusals(() => {
    const c = minimalConfig();
    addTurnBone(c);
    return parseConfig(c);
  });
  say(
    'CF85_A_PIVOT_AT_OR_IN_FRONT_OF_THE_NEAREST_PART_IS_REFUSED_BY_NAME_AND_SO_IS_A_BONE_NAMED_FOR_THE_CONTROL',
    one75(
      at85,
      'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
      `${TT}.pivot`,
      `is 0.4; the nearest part, "face", lies at depth 0.4, and a pivot above that (further back) is required — each part travels (pivot − depth) / (pivot − 0.4) of the control's offset, which has no value at the nearest depth and turns every part against the dial in front of it`,
    ) &&
      one75(front85, 'CONFIG_TURN_PIVOT_BEHIND_NEAREST', `${TT}.pivot`) &&
      just85 === null &&
      one75(bone85, 'CONFIG_TURN_BONE_FREE', 'bone "turn"') &&
      noTurn85 === null,
    `pivot 0.4 -> ${show75(at85)}; 0.3 -> ${show75(front85)}; 0.400001 -> ${show75(just85)}; a bone "turn" with a turn -> ${show75(bone85)}; without one -> ${show75(noTurn85)}`,
    "issue #251: the fraction law (pivot − depth) / (pivot − nearest) has no value when the pivot is the nearest depth and points every part against the dial in front of it, so the bad pivot is refused by the rule's name, not clamped",
  );

  {
    const roles = { face: 'surface' };
    const dense = refusals(() => parseConfig(turned84({ roles, grid: [2, 2], counter: 0 })));
    const hole = [2];
    hole.length = 2;
    const sparse = refusals(() => parseConfig(turned84({ roles, grid: hole })));
    Object.setPrototypeOf(hole, [2, 2]);
    const inherited = refusals(() => parseConfig(turned84({ roles, grid: { face: hole } })));
    const record = refusals(() => parseConfig(turned84({ roles: { face: 'unit', 'x-test': 'counter' } })));
    say(
      'CF1856_TURN_GRID_DIMENSIONS_AND_CARRIER_ROLES_MUST_BE_DECLARED',
      dense === null && one75(sparse, 'CONFIG_FIELD_TYPE', 'config.turn.grid') &&
        one75(inherited, 'CONFIG_FIELD_TYPE', 'config.turn.grid.face') &&
        one75(record, 'CONFIG_TURN_SURFACE_REQUIRED', 'config.turn.roles'),
      `dense and zero counter ${show75(dense)}; sparse ${show75(sparse)}; inherited ${show75(inherited)}; record ${show75(record)}`,
      'only an own grid index supplies a dimension, and a project record cannot supply a surface or counter role',
    );
  }

  {
    const finite = refusals(() => parseConfig(turned84({ pivot: 1e308, depths: { face: 0, robe: 1e308 } })));
    const span = refusals(() => parseConfig(turned84({ pivot: 1e308, depths: { face: -1e308 } })));
    const fraction = refusals(() => parseConfig(turned84({ pivot: Number.MIN_VALUE, depths: { face: 0, robe: 1 } })));
    const prototypeDepth = (pivot: number): PartsError | null => refusals(() => parseConfig({
      ...minimalConfig(),
      assemble: { rig_scale: 1, plan: [['__proto__', 'head', 'face']] },
      meshes: {},
      regions: { ['__proto__']: 'head' },
      motion: { duration: 4, tracks: [] },
      turn: { pivot, depths: { ['__proto__']: 0 } },
    }));
    const validPrototypeDepth = prototypeDepth(1);
    const invalidPrototypeDepth = prototypeDepth(0);
    say(
      'CF1856_LEGACY_TURN_DEPTHS_REQUIRE_FINITE_NORMALIZATION_FOR_EACH_PART',
      finite === null && validPrototypeDepth === null &&
        one75(span, 'CONFIG_FIELD_TYPE', 'config.turn.pivot') &&
        one75(fraction, 'CONFIG_FIELD_TYPE', 'config.turn.depths.robe') &&
        one75(invalidPrototypeDepth, 'CONFIG_TURN_PIVOT_BEHIND_NEAREST', 'config.turn.pivot'),
      `large finite ${show75(finite)}; span overflow ${show75(span)}; fraction overflow ${show75(fraction)}; prototype name ${show75(validPrototypeDepth)} / ${show75(invalidPrototypeDepth)}`,
      'the turn law needs a representable span and fractions, and every own depth participates in selecting the nearest part',
    );
  }

  {
    const faceDepths = (depths: unknown): Check['problems'] => {
      const check = new Check();
      const animations = { file: 'motion.json', table: { turn: { tracks: [{ keys: [{ derive: { degrees: 1 } }] }] } } };
      checkFaceAnimationBand(check, animations, false, { depths }, new Set(['face', 'hair_back']));
      return check.problems;
    };
    const own = faceDepths({ face: 0, hair_back: 1 });
    const inherited: { face: number } = Object.create({ hair_back: 1 });
    inherited.face = 0;
    const problems = faceDepths(inherited);
    say(
      'CF1856_FACE_ANIMATION_REQUIRES_OWN_DEPTHS_FOR_ATTACHED_HEAD_PARTS',
      own.length === 0 && problems.length === 1 &&
        problems[0].code === 'CONFIG_TURN_REQUIRED' && problems[0].object === 'config.turn.depths.hair_back',
      `own depths ${own.length} problems; inherited depth ${problems.map((p) => `${p.code} ${p.object}`).join('; ')}`,
      'a depth inherited by the JavaScript object never becomes a declared depth for a turn animation',
    );
  }

  // CF86 — issue #436: turn.deform overrides any entry in FACE_DEFORM_FRACTIONS; a value outside FACE_DEFORM_RANGES is
  // refused by name (CONFIG_TURN_DEFORM_RANGE), an unknown key by CONFIG_KEY_KNOWN, and a valid override loads and
  // resolves.
  const okDeform86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { tilt_mid_y: -0.005, turn_mid_x: -0.007, note: 'custom fraction' } })));
  const outLow86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { tilt_mid_y: -0.05 } })));
  const outHigh86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { turn_ear_x: 2.0 } })));
  const unknownDeform86 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, deform: { no_such_fraction: 0.001 } })));
  const resolved86 = resolveFaceDeformFractions({ tilt_mid_y: -0.005 });
  const rangeKeysMatch86 = Object.keys(FACE_DEFORM_FRACTIONS).every((k) => {
    const [lo, hi] = FACE_DEFORM_RANGES[k as keyof typeof FACE_DEFORM_FRACTIONS];
    const d = FACE_DEFORM_FRACTIONS[k as keyof typeof FACE_DEFORM_FRACTIONS];
    return d >= lo && d <= hi;
  });
  say(
    'CF86_TURN_DEFORM_ACCEPTS_OVERRIDES_IN_RANGE_AND_REFUSES_OUT_OF_RANGE_BY_NAME',
    okDeform86 === null &&
      one75(outLow86, 'CONFIG_TURN_DEFORM_RANGE', 'config.turn.deform.tilt_mid_y', 'is -0.05; a per-degree fraction in [-0.02, 0] is required (default -0.0047)') &&
      one75(outHigh86, 'CONFIG_TURN_DEFORM_RANGE', 'config.turn.deform.turn_ear_x', 'is 2; a per-degree fraction in [0, 1.5] is required (default 0.85)') &&
      one75(unknownDeform86, 'CONFIG_KEY_KNOWN', 'config.turn.deform.no_such_fraction') &&
      resolved86.tilt_mid_y === -0.005 &&
      resolved86.turn_mid_x === FACE_DEFORM_FRACTIONS.turn_mid_x &&
      rangeKeysMatch86 &&
      typeof applyFaceSurfaceDeform === 'function',
    `in range -> ${show75(okDeform86)}; tilt_mid_y -0.05 -> ${show75(outLow86)}; turn_ear_x 2.0 -> ${show75(outHigh86)}; unknown -> ${show75(unknownDeform86)}; defaults inside ranges: ${rangeKeysMatch86}`,
    'issue #436: the Set B x2.5 per-degree fractions live in FACE_DEFORM_FRACTIONS with explicit [min, max] bounds in FACE_DEFORM_RANGES, and an override outside those bounds is refused by CONFIG_TURN_DEFORM_RANGE',
  );

  // CF87 — issue #472: single-plate rated band is ±15° yaw / ±12° pitch (FACE_RATED_BAND). Declaring turn.band or
  // animations_from turn/tilt derive.degrees above that without an assemble.alternates entry covering "face" is refused
  // by CONFIG_FACE_BAND_EXCEEDED; declaring an alternate face set accepts the wider band.
  const bandDir87 = temp('cf87-face-band');
  try {
    const okBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 15, pitch: 12 } })));
    const numBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: 30 })));
    const yawBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 20, pitch: 12 } })));
    const pitchBand87 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 15, pitch: 25 } })));
    const altCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 30, pitch: 25 } });
    (altCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'three_quarter', parts: ['face'] }];
    const okAltBand87 = refusals(() => parseConfig(altCfg87));
    const hiddenAltCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4 }, band: { yaw: 30, pitch: 25 } });
    (hiddenAltCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'faceless', hides: ['face'] }];
    const hiddenAltBand87 = refusals(() => parseConfig(hiddenAltCfg87));
    const animOverPath87 = join(bandDir87, 'over.motion.json');
    writeFileSync(
      animOverPath87,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 3,
            tracks: [{ group: 'features', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -30, depth: 36 } }, { t: 1.5, v: [0] }, { t: 3, derive: { kind: 'yaw', degrees: 30, depth: 36 } }] }],
          },
          tilt: {
            duration: 2.5,
            tracks: [{ group: 'features', property: 'translatey', keys: [{ t: 0, derive: { kind: 'pitch', degrees: -25, depth: 34 } }, { t: 1.25, v: [0] }, { t: 2.5, derive: { kind: 'pitch', degrees: 25, depth: 34 } }] }],
          },
        },
      }),
    );
    const animSinglePath87 = join(bandDir87, 'single.config.json');
    const animSingleCfg87 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (animSingleCfg87.motion as Record<string, unknown>).animations_from = 'over.motion.json';
    writeFileSync(animSinglePath87, JSON.stringify(animSingleCfg87));
    const animSingleRef87 = refusals(() => loadConfigAndAnimations(animSinglePath87));
    const animAltPath87 = join(bandDir87, 'alt.config.json');
    const animAltCfg87 = structuredClone(animSingleCfg87);
    (animAltCfg87.assemble as Record<string, unknown>).alternates = [{ name: 'three_quarter', parts: ['face'] }];
    writeFileSync(animAltPath87, JSON.stringify(animAltCfg87));
    const animAltOk87 = refusals(() => loadConfigAndAnimations(animAltPath87));
    say(
      'CF87_SINGLE_PLATE_FACE_BAND_EXCEEDING_15_YAW_OR_12_PITCH_IS_REFUSED_UNLESS_AN_ALTERNATE_FACE_SET_IS_DECLARED',
      okBand87 === null &&
        one75(numBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±30° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        one75(yawBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±20° / pitch ±12° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        one75(pitchBand87, 'CONFIG_FACE_BAND_EXCEEDED', 'config.turn.band', 'rates yaw ±15° / pitch ±25° on a single face plate; the rated band for one face plate is yaw ±15° / pitch ±12° — declare an alternate face set in config.assemble.alternates to go beyond ±15° / ±12°') &&
        okAltBand87 === null &&
        hiddenAltBand87 !== null &&
        hiddenAltBand87.problems.some((p) => p.code === 'CONFIG_FACE_BAND_EXCEEDED') &&
        animSingleRef87 !== null &&
        animSingleRef87.problems.filter((p) => p.code === 'CONFIG_FACE_BAND_EXCEEDED').length === 2 &&
        animAltOk87 === null &&
        FACE_RATED_YAW_BAND === 15 &&
        FACE_RATED_PITCH_BAND === 12,
      `band {15,12} -> ${show75(okBand87)}; band 30 -> ${show75(numBand87)}; yaw 20 -> ${show75(yawBand87)}; pitch 25 -> ${show75(pitchBand87)}; animations ±30/±25 without alt -> ${show75(animSingleRef87)}; with alt covering face -> ${show75(animAltOk87)}`,
      'issue #472: one front-facing face plate is rated to ±15° yaw / ±12° pitch; a config or motion file requesting a wider band without an alternate face set is refused by CONFIG_FACE_BAND_EXCEEDED naming the angle, the limit and the remedy',
    );

    // CF88 — issue #477: an ear track in animations_from turn/tilt with derive.depth in EAR_DEPTH_RANGE ([-50, 0]) loads,
    // and one outside [-50, 0] is refused by CONFIG_TURN_EAR_DEPTH_RANGE naming the value found and the allowed range.
    const earOkMotionPath88 = join(bandDir87, 'ear_ok.motion.json');
    writeFileSync(
      earOkMotionPath88,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 1.5,
            tracks: [{ group: 'ears', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: { ear_r: -14, ear_l: -14 } } }, { t: 0.75, v: [0] }, { t: 1.5, derive: { kind: 'yaw', degrees: 15, depth: { ear_r: -14, ear_l: -14 } } }] }],
          },
        },
      }),
    );
    const earOkCfgPath88 = join(bandDir87, 'ear_ok.config.json');
    const earOkCfg88 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (earOkCfg88.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(earOkCfgPath88, JSON.stringify(earOkCfg88));
    const earOk88 = refusals(() => loadConfigAndAnimations(earOkCfgPath88));

    const earBadMotionPath88 = join(bandDir87, 'ear_bad.motion.json');
    writeFileSync(
      earBadMotionPath88,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          turn: {
            duration: 1.5,
            tracks: [{ group: 'ears', property: 'translatex', keys: [{ t: 0, derive: { kind: 'yaw', degrees: -15, depth: 20 } }, { t: 0.75, v: [0] }, { t: 1.5, derive: { kind: 'yaw', degrees: 15, depth: { ear_r: -80, ear_l: -14 } } }] }],
          },
        },
      }),
    );
    const earBadCfgPath88 = join(bandDir87, 'ear_bad.config.json');
    const earBadCfg88 = turned84({ pivot: 0.5, depths: { face: 0.4, hair_back: 0.7 } });
    (earBadCfg88.motion as Record<string, unknown>).animations_from = 'ear_bad.motion.json';
    writeFileSync(earBadCfgPath88, JSON.stringify(earBadCfg88));
    const earBad88 = refusals(() => loadConfigAndAnimations(earBadCfgPath88));
    const earBadProblems88 = earBad88?.problems.filter((p) => p.code === 'CONFIG_TURN_EAR_DEPTH_RANGE') ?? [];
    say(
      'CF88_TURN_EAR_DEPTH_IN_RANGE_LOADS_AND_OUT_OF_RANGE_IS_REFUSED_BY_NAME',
      earOk88 === null &&
        earBadProblems88.length === 2 &&
        earBadProblems88[0]?.detail === 'is 20; an ear depth in [-50, 0] (at or behind the head pivot) is required' &&
        earBadProblems88[1]?.detail === 'is -80; an ear depth in [-50, 0] (at or behind the head pivot) is required' &&
        JSON.stringify(EAR_DEPTH_RANGE) === JSON.stringify([-50, 0]),
      `depth -14 -> ${show75(earOk88)}; depth 20 & -80 -> ${show75(earBad88)}`,
      'issue #477: an authored ear derive.depth in [-50, 0] loads, and a depth outside [-50, 0] is refused by CONFIG_TURN_EAR_DEPTH_RANGE naming the value found and the allowed interval',
    );

    // CF89 — issue #478: animations_from with turn/tilt derive keys requires config.turn (CONFIG_TURN_REQUIRED) and
    // requires any attached head part (face, hair_front, hair_back) to appear in config.turn.depths; turn.head.pivot
    // loads when behind the nearest part and is refused by CONFIG_TURN_PIVOT_BEHIND_NEAREST when at or in front of it.
    const noTurnCfgPath89 = join(bandDir87, 'no_turn.config.json');
    const noTurnCfg89 = minimalConfig() as Record<string, unknown>;
    (noTurnCfg89.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(noTurnCfgPath89, JSON.stringify(noTurnCfg89));
    const noTurnRef89 = refusals(() => loadConfigAndAnimations(noTurnCfgPath89));

    const missingHeadPartCfgPath89 = join(bandDir87, 'missing_head_part.config.json');
    const missingHeadPartCfg89 = turned84({ pivot: 0.6, depths: { face: 0.4 } });
    (missingHeadPartCfg89.motion as Record<string, unknown>).animations_from = 'ear_ok.motion.json';
    writeFileSync(missingHeadPartCfgPath89, JSON.stringify(missingHeadPartCfg89));
    const missingHeadPartRef89 = refusals(() => loadConfigAndAnimations(missingHeadPartCfgPath89));

    const headPivotOk89 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.6 } })));
    const headPivotBad89 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.4 } })));
    const deformKeys89 = Object.keys(FACE_DEFORM_FRACTIONS);
    say(
      'CF89_TURN_SLIDER_DERIVE_REQUIRES_CONFIG_TURN_AND_ATTACHED_HEAD_DEPTHS_AND_VALIDATES_HEAD_PIVOT',
      one75(
        noTurnRef89,
        'CONFIG_TURN_REQUIRED',
        'config.turn',
        "is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys; copy the turn block propose drafted into config.turn so the head pivot and each head part's depth are declared",
      ) &&
        one75(
          missingHeadPartRef89,
          'CONFIG_TURN_REQUIRED',
          'config.turn.depths.hair_back',
          'is absent and required when motion.animations_from carries a turn or tilt slider animation with derive keys and "hair_back" is attached; include "hair_back"\'s See-through depth_median in config.turn.depths so the head pivot and fraction are defined',
        ) &&
        headPivotOk89 === null &&
        one75(
          headPivotBad89,
          'CONFIG_TURN_PIVOT_BEHIND_NEAREST',
          'config.turn.head.pivot',
          'is 0.4; the nearest part, "face", lies at depth 0.4, and a head pivot above that (further back) is required',
        ) &&
        !deformKeys89.includes('turn_hair_back_cheek_x'),
      `no config.turn -> ${show75(noTurnRef89)}; missing hair_back depth -> ${show75(missingHeadPartRef89)}; head.pivot 0.6 -> ${show75(headPivotOk89)}; head.pivot 0.4 -> ${show75(headPivotBad89)}; turn_hair_back_cheek_x in FACE_DEFORM_FRACTIONS=${deformKeys89.includes('turn_hair_back_cheek_x')}`,
      'issue #478: face turn/tilt derive keys require config.turn and depths for attached face/hair_front/hair_back (CONFIG_TURN_REQUIRED), turn.head.pivot is checked behind the nearest part (CONFIG_TURN_PIVOT_BEHIND_NEAREST), and turn_hair_back_cheek_x is removed from FACE_DEFORM_FRACTIONS',
    );

    // CF90 — issue #479: turn.radius, turn.surface.radius and turn.head.radius accept positive numbers and refuse 0 / negative / unknown keys.
    const radOkTop90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, radius: 53 })));
    const radOkSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: 106.5 } })));
    const radOkHead90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, head: { pivot: 0.6, radius: 80 } })));
    const radZero90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, radius: 0 })));
    const radNegSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: -10 } })));
    const radUnkSurf90 = refusals(() => parseConfig(turned84({ pivot: 0.5, depths: { face: 0.4, robe: 0.7 }, surface: { radius: 53, extra: 1 } })));
    say(
      'CF90_TURN_SURFACE_RADIUS_VALIDATES_POSITIVE_AND_REFUSES_NON_POSITIVE_OR_UNKNOWN_KEYS',
      radOkTop90 === null &&
        radOkSurf90 === null &&
        radOkHead90 === null &&
        one75(radZero90, 'CONFIG_FIELD_TYPE', 'config.turn.radius', 'is 0; a number above 0 is required') &&
        one75(radNegSurf90, 'CONFIG_FIELD_TYPE', 'config.turn.surface.radius', 'is -10; a number above 0 is required') &&
        one75(
          radUnkSurf90,
          'CONFIG_KEY_KNOWN',
          'config.turn.surface.extra',
          'is not a field here; known: radius — a project\'s own record goes under a key beginning "x-" (any JSON, read by nothing), a remark under note or <name>_note (a string)',
        ),
      `radius 53 -> ${show75(radOkTop90)}; surface.radius 106.5 -> ${show75(radOkSurf90)}; head.radius 80 -> ${show75(radOkHead90)}; radius 0 -> ${show75(radZero90)}; surface.radius -10 -> ${show75(radNegSurf90)}; surface.extra -> ${show75(radUnkSurf90)}`,
      'issue #479: config.turn accepts positive radius, surface.radius and head.radius for the cylinder face projection and refuses non-positive values (CONFIG_FIELD_TYPE) or unknown surface keys (CONFIG_KEY_KNOWN)',
    );

    // CF91 — issue #473: an attachment track key {"t": …, "set": "<name>" | null} in motion.animations_from loads when
    // the named alternate set covers the track's slot (or is null on a declared slot), and is refused by
    // CONFIG_SET_COVERS_SLOT when the set does not cover the slot, is undeclared, or sits on a non-attachment track.
    const setMotionOkPath91 = join(bandDir87, 'set_ok.motion.json');
    writeFileSync(
      setMotionOkPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'face', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 0.5, set: null }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setCfg91 = (motionFile: string): string => {
      const p = join(bandDir87, `${motionFile}.config.json`);
      const cfg = minimalConfig() as Record<string, unknown>;
      (cfg.assemble as Record<string, unknown>).alternates = [{ name: 'a', parts: ['face'] }];
      (cfg.motion as Record<string, unknown>).animations_from = motionFile;
      writeFileSync(p, JSON.stringify(cfg));
      return p;
    };
    const setOk91 = refusals(() => loadConfigAndAnimations(setCfg91('set_ok.motion.json')));

    const setUncoveredPath91 = join(bandDir87, 'set_uncovered.motion.json');
    writeFileSync(
      setUncoveredPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'robe', property: 'attachment', keys: [{ t: 0, set: 'a' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setUncovered91 = refusals(() => loadConfigAndAnimations(setCfg91('set_uncovered.motion.json')));

    const setUndeclaredPath91 = join(bandDir87, 'set_undeclared.motion.json');
    writeFileSync(
      setUndeclaredPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ slot: 'face', property: 'attachment', keys: [{ t: 0, set: 'no_such' }, { t: 1, set: null }] }],
          },
        },
      }),
    );
    const setUndeclared91 = refusals(() => loadConfigAndAnimations(setCfg91('set_undeclared.motion.json')));

    const setWrongPropPath91 = join(bandDir87, 'set_wrong_prop.motion.json');
    writeFileSync(
      setWrongPropPath91,
      JSON.stringify({
        spec: 'rigc-motion/1',
        animations: {
          speak: {
            duration: 1,
            tracks: [{ bone: 'head', property: 'rotate', keys: [{ t: 0, set: 'a' }] }],
          },
        },
      }),
    );
    const setWrongProp91 = refusals(() => loadConfigAndAnimations(setCfg91('set_wrong_prop.motion.json')));
    say(
      'CF91_ATTACHMENT_TRACK_SET_KEY_LOADS_ON_COVERED_SLOT_AND_REFUSES_UNCOVERED_OR_UNDECLARED_SET_WITH_CONFIG_SET_COVERS_SLOT',
      setOk91 === null &&
        one75(
          setUncovered91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setUncoveredPath91}).animations.speak.tracks[0].keys[0].set`,
          'names alternate set "a" on slot "robe", which set "a" does not cover (set "a" covers: "face"); add "robe" to that set\'s parts (or hides) in config.assemble.alternates, or key a slot the set covers',
        ) &&
        one75(
          setUndeclared91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setUndeclaredPath91}).animations.speak.tracks[0].keys[0].set`,
          'names alternate set "no_such" for slot "face", which config.assemble.alternates does not declare (declared sets: "a")',
        ) &&
        one75(
          setWrongProp91,
          'CONFIG_SET_COVERS_SLOT',
          `config.motion.animations_from (${setWrongPropPath91}).animations.speak.tracks[0].keys[0].set`,
          'is "a" on a "rotate" track; a "set" key belongs on a slot attachment track ({"slot": "<part>", "property": "attachment", "keys": [{"t": …, "set": "<name>" | null}]})',
        ),
      `covered slot -> ${show75(setOk91)}; uncovered slot "robe" -> ${show75(setUncovered91)}; undeclared set -> ${show75(setUndeclared91)}; non-attachment track -> ${show75(setWrongProp91)}`,
      'issue #473: an attachment track key {"t": …, "set": "<name>" | null} in motion.animations_from resolves against config.assemble.alternates and fails with CONFIG_SET_COVERS_SLOT when the set does not cover the track\'s slot, is undeclared, or sits on a non-attachment track',
    );

    // CF92 — issue #476: a gesture subset set over a limb chain carries `drawn` only on bones ridden by its covered parts
    // (CONFIG_SET_COVERS_BONE on an uncovered bone) and must cover all segments of the limb at the base's joints without
    // naming the unsplit `from` layer, omitting a segment, or declaring custom polygon `cuts` (CONFIG_LIMB_SET_JOINTS).
    const gestureLimbCfg92 = (alt: Record<string, unknown>): Record<string, unknown> => {
      const c = JSON.parse(JSON.stringify(minimalConfig())) as Record<string, unknown>;
      const ass = c.assemble as Record<string, unknown>;
      ass.plan = [...(ass.plan as Array<[string, string, string]>), ['arm', 'full', 'handwear-r']];
      ass.alternates = [alt];
      c.bones = [
        ...(c.bones as Array<Record<string, unknown>>),
        { chain: 'arm_r', parent: 'hip', points: [[15, 16], [15, 28], [15, 40]], tip: [15, 50] },
      ];
      c.limbs = {
        arm_r: {
          segments: [
            { part: 'upperarm_r', from: 'arm', bone: 'arm_r0' },
            { part: 'forearm_r', from: 'arm', bone: 'arm_r1', joint: 'elbow' },
            { part: 'hand_r', from: 'arm', bone: 'arm_r2', joint: 'wrist' },
          ],
        },
      };
      c.regions = {
        ...(c.regions as Record<string, string>),
        upperarm_r: 'arm_r0',
        forearm_r: 'arm_r1',
        hand_r: 'arm_r2',
      };
      return c;
    };
    const gestureOk92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r', 'hand_r'],
          drawn: { arm_r0: -45, arm_r1: 0, arm_r2: 45 },
        }),
      ),
    );
    const gestureUncoveredBone92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r', 'hand_r'],
          drawn: { arm_r0: -45, hip: 10 },
        }),
      ),
    );
    const gestureUnsplitFrom92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['arm'],
        }),
      ),
    );
    const gesturePartialLimb92 = refusals(() =>
      parseConfig(
        gestureLimbCfg92({
          name: 'wave',
          source: 'wave.png',
          full: 'full_wave',
          head: 'head_wave',
          parts: ['upperarm_r', 'forearm_r'],
        }),
      ),
    );
    const gestureCustomCut92 = refusals(() => {
      const cutEntry = { from: 'face', into: 'chin', polygon: [[0, 0], [10, 0], [10, 10]], draw: 'front', overlap: 0 };
      const c = gestureLimbCfg92({
        name: 'wave',
        source: 'wave.png',
        full: 'full_wave',
        head: 'head_wave',
        parts: ['upperarm_r', 'forearm_r', 'hand_r'],
        cuts: [cutEntry],
      });
      (c.assemble as Record<string, unknown>).cuts = [cutEntry];
      (c.regions as Record<string, string>).chin = 'head';
      return parseConfig(c);
    });
    say(
      'CF92_GESTURE_LIMB_SUBSET_SET_ACCEPTS_COVERED_BONES_AND_REFUSES_UNCOVERED_DRAWN_BONE_OR_NON_BASE_LIMB_CUTS',
      gestureOk92 === null &&
        one75(
          gestureUncoveredBone92,
          'CONFIG_SET_COVERS_BONE',
          'config.assemble.alternates[0].drawn.hip',
          'names "hip", which alternate set "wave" does not cover (covered bones: "arm_r0", "arm_r1", "arm_r2"); a subset set may state drawn angles only for the bones its covered parts ride',
        ) &&
        one75(
          gestureUnsplitFrom92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].parts[0]',
          'names "arm", which config.limbs.arm_r cuts at the base\'s joints into "upperarm_r", "forearm_r", "hand_r"; a gesture set covers the limb chain\'s segment parts at the base\'s joints, not the unsplit layer',
        ) &&
        one75(
          gesturePartialLimb92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].parts',
          'covers ["upperarm_r", "forearm_r"] of config.limbs.arm_r, which cuts at the base\'s joints into ["upperarm_r", "forearm_r", "hand_r"]; a gesture set over a limb chain must cover all 3 of its segment parts so it is cut at the base\'s joints',
        ) &&
        one75(
          gestureCustomCut92,
          'CONFIG_LIMB_SET_JOINTS',
          'config.assemble.alternates[0].cuts',
          'declares custom polygon cuts on a gesture set covering config.limbs.arm_r; a gesture set is cut at the base\'s joints and declares no cuts of its own',
        ),
      `valid gesture set -> ${show75(gestureOk92)}; uncovered bone "hip" -> ${show75(gestureUncoveredBone92)}; unsplit from "arm" -> ${show75(gestureUnsplitFrom92)}; partial limb segments -> ${show75(gesturePartialLimb92)}; custom cut on limb set -> ${show75(gestureCustomCut92)}`,
      'issue #476: a subset set over a limb chain accepts drawn angles on the chain\'s covered bones and refuses drawn on an uncovered bone (CONFIG_SET_COVERS_BONE) or any limb set whose cuts are not the base\'s joints (CONFIG_LIMB_SET_JOINTS)',
    );
  } finally {
    rmSync(bandDir87, { recursive: true, force: true });
  }

  // CF93 — issue #791: turnMovingPartPair(cfg) returns null when cfg.turn is absent and, when present, classifies
  // moving pairs (surface vs unit/rear/physics, two "unit" meshes on their own <part>_unit carriers even when both
  // bind only "head", different unitDepths or bones, physics chain over another part, or different 1D depths) vs
  // still pairs (two non-turn parts on the same bone, or two "unit" regions bound to the same bone), while treating
  // an incomplete assemble-door mesh entry without bindings as binding nothing rather than throwing.
  const noTurnPred93 = turnMovingPartPair({});
  const rolePred93 = turnMovingPartPair({
    bones: [
      { name: 'head', parent: 'root', at: [20, 20] },
      { name: 'eye_r', parent: 'head', at: [16, 18] },
      { name: 'eye_l', parent: 'head', at: [24, 18] },
      { chain: 'bang', parent: 'head', points: [[20, 12], [20, 20]], tip: [20, 28] },
    ],
    regions: {
      topwear: 'root',
      neckwear: 'root',
      face: 'head',
      eyewhite_r: 'eye_r',
      lash_r: 'eye_r',
      eyewhite_l: 'eye_l',
      hair_back: 'head',
    },
    meshes: {
      hair_front: { grid: 8, r: 4, segments: ['bang'] },
      ahoge: { grid: 8, r: 4, segments: ['head'] },
      ribbon: { grid: 8, r: 4, segments: ['head'] },
    },
    constraints: [{ type: 'physics', name: 'bang0_phys', bone: 'bang0', rotate: 1, strength: 50 }],
    turn: {
      pivot: 55,
      roles: {
        face: 'surface',
        eyewhite_r: 'unit',
        lash_r: 'unit',
        eyewhite_l: 'unit',
        hair_front: 'unit',
        ahoge: 'unit',
        ribbon: 'unit',
        hair_back: 'rear',
      },
    },
  });
  const incompleteMeshPred93 = turnMovingPartPair({
    regions: { face: 'head' },
    meshes: { hair_front: {} as never },
    turn: { roles: { face: 'surface', hair_front: 'unit' } },
  });
  const depthPred93 = turnMovingPartPair({
    regions: { face: 'head', hair_back: 'head', brow_r: 'head' },
    turn: { pivot: 0.8, depths: { face: 0.4, brow_r: 0.4, hair_back: 0.7 } },
  });
  say(
    'CF93_TURN_MOVING_PART_PAIR_CLASSIFIES_MOVING_AND_STILL_PAIRS_FROM_ROLES_DEPTHS_AND_PHYSICS',
    noTurnPred93 === null &&
      rolePred93 !== null &&
      rolePred93('face', 'hair_front') === true &&
      rolePred93('face', 'eyewhite_r') === true &&
      rolePred93('face', 'hair_back') === true &&
      rolePred93('hair_front', 'topwear') === true &&
      rolePred93('ahoge', 'ribbon') === true &&
      rolePred93('eyewhite_r', 'eyewhite_l') === true &&
      rolePred93('eyewhite_r', 'lash_r') === false &&
      rolePred93('topwear', 'neckwear') === false &&
      rolePred93('face', 'face') === false &&
      incompleteMeshPred93 !== null &&
      incompleteMeshPred93('face', 'hair_front') === true &&
      depthPred93 !== null &&
      depthPred93('face', 'hair_back') === true &&
      depthPred93('face', 'brow_r') === false,
    `no turn -> ${String(noTurnPred93)}; surface/unit=${String(rolePred93?.('face', 'hair_front'))}, surface/rear=${String(rolePred93?.('face', 'hair_back'))}, physics/still=${String(rolePred93?.('hair_front', 'topwear'))}, unitMesh(head)/unitMesh(head)=${String(rolePred93?.('ahoge', 'ribbon'))}, unit(eye_r)/unit(eye_l)=${String(rolePred93?.('eyewhite_r', 'eyewhite_l'))}, unit(eye_r)/unit(eye_r)=${String(rolePred93?.('eyewhite_r', 'lash_r'))}, still/still=${String(rolePred93?.('topwear', 'neckwear'))}, incomplete mesh={} -> ${String(incompleteMeshPred93?.('face', 'hair_front'))}; 1D depths 0.4 vs 0.7=${String(depthPred93?.('face', 'hair_back'))}, 0.4 vs 0.4=${String(depthPred93?.('face', 'brow_r'))}`,
    'issue #791: which part pairs move relative to each other in a turn is defined in one place from the config sections the rig stage reads (turn roles/depths, per-part <part>_unit mesh carriers and physics chains), returning null when no turn is declared',
  );
}
