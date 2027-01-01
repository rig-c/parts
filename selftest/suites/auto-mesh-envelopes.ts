import type { MotionKey, MotionSpec } from '../../src/motion.ts';
import { type MeshReductionInput } from '@rig-c/core/mesh';
import { type Reducer } from '../../src/automesh.ts';
import {
  ancestry, deriveEnvelope, type EnvelopeBasis, type EnvelopeDerivation, slotEnvelope,
} from '../../src/autoenvelope.ts';
import {
  caption as envelopeCaption, lcaEnvelope, lowestCommonAncestor, recorder, reproduces, sameBound, slotBoneOf,
} from '../../tools/auto_envelope_survey.ts';
import type { FixtureCaseReporter } from '../../selftest.ts';

function runAncestryIndexControl(say: FixtureCaseReporter): void {
  const bones = [
    { name: 'root' }, { name: 'arm', parent: 'root' },
    { name: 'tip', parent: 'root' }, { name: 'tip', parent: 'arm' },
    { name: 'cycle-a', parent: 'cycle-b' }, { name: 'cycle-b', parent: 'cycle-a' },
    { name: 'z-detached', parent: 'undeclared' },
  ];
  const tip = ancestry(bones, 'tip');
  const common = lowestCommonAncestor(bones, 'tip', ['unknown', 'arm', 'cycle-a', 'arm']);
  const cyclic = lowestCommonAncestor(bones, 'cycle-a', ['root']);
  const detached = lowestCommonAncestor(bones, 'tip', ['z-detached', 'root']);
  say('EB05_THE_SHARED_PARENT_INDEX_KEEPS_LAST_DECLARATIONS_CYCLES_AND_LATE_FOREST_STOPS',
    JSON.stringify(tip) === '["root","arm","tip"]' && ancestry(bones, 'cycle-a') === null &&
      'reference' in common && common.reference === 'arm' &&
      'stop' in cyclic && cyclic.stop.code === 'ENVELOPE_BONE_UNKNOWN' && cyclic.stop.bone === 'cycle-a' &&
      'stop' in detached && detached.stop.code === 'ENVELOPE_BONE_NOT_BELOW_REFERENCE' && detached.stop.bone === 'z-detached' &&
      detached.stop.detail.includes('(its ancestry: undeclared > z-detached; the slot\'s: root > arm > tip)'),
    JSON.stringify({ tip, common, cyclic, detached }),
    'the last parent wins, a cyclic bound path is skipped, and a late detached path still stops after the common prefix reaches the root (issue #1874)');
}

export function runAutoMeshEnvelopeControls(say: FixtureCaseReporter): void {
  runAncestryIndexControl(say);
  // ---------------------------------------------------------------------------
  // Issue #165 Stage A: tools/auto_envelope_survey.ts's instruments (EV01-EV06), each on a hand-built input.
  // ---------------------------------------------------------------------------

  // A hand skeleton: root > hip > chest > neck, and hip > skirt > skirt_a > skirt_b — the slot's bone (chest) under one
  // child of hip, the skirt under another, as on the public bottomwear parts. Joints in crop px, x 100 throughout.
  const treeEv: Array<{ name: string; parent?: string }> = [
    { name: 'root' },
    { name: 'hip', parent: 'root' },
    { name: 'chest', parent: 'hip' },
    { name: 'neck', parent: 'chest' },
    { name: 'skirt', parent: 'hip' },
    { name: 'skirt_a', parent: 'skirt' },
    { name: 'skirt_b', parent: 'skirt_a' },
  ];

  // EV01 — the lowest common ancestor by hand: chest with {skirt_a, skirt_b} is hip; chest with {neck} is chest itself;
  // chest alone is chest; a bound name the list does not hold is left to deriveEnvelope (ignored here). Every pair of
  // bones of one skeleton has one (the root is one): all 49 ordered pairs are tried and none stops. Planted: a second
  // root ("cape", no parent) — not one skeleton — must stop by the name src/autoenvelope.ts already gives a bone with
  // no chain to the reference, naming "cape", and never invent a reference; an unknown slot bone stops by its name.
  const lca01 = lowestCommonAncestor(treeEv, 'chest', ['skirt_b', 'skirt_a', 'chest']);
  const self01 = lowestCommonAncestor(treeEv, 'chest', ['neck']);
  const alone01 = lowestCommonAncestor(treeEv, 'chest', []);
  const unknownBound01 = lowestCommonAncestor(treeEv, 'chest', ['neck', 'ghost']);
  const pairs01 = treeEv.flatMap((a) => treeEv.map((b) => lowestCommonAncestor(treeEv, a.name, [b.name])));
  const forest01 = lowestCommonAncestor([...treeEv, { name: 'cape' }], 'chest', ['skirt_a', 'cape']);
  const unknownSlot01 = lowestCommonAncestor(treeEv, 'ghost', ['neck']);
  say(
    'EV01_THE_LOWEST_COMMON_ANCESTOR_IS_THE_HAND_BONE_EXISTS_FOR_EVERY_PAIR_OF_ONE_SKELETON_AND_A_SECOND_ROOT_STOPS_BY_NAME',
    JSON.stringify(lca01) === JSON.stringify({ reference: 'hip' }) && JSON.stringify(self01) === JSON.stringify({ reference: 'chest' }) && JSON.stringify(alone01) === JSON.stringify({ reference: 'chest' }) &&
      JSON.stringify(unknownBound01) === JSON.stringify({ reference: 'chest' }) && pairs01.length === 49 && pairs01.every((x) => 'reference' in x) &&
      'stop' in forest01 && forest01.stop.bone === 'cape' && forest01.stop.code === 'ENVELOPE_BONE_NOT_BELOW_REFERENCE' &&
      'stop' in unknownSlot01 && unknownSlot01.stop.bone === 'ghost' && unknownSlot01.stop.code === 'ENVELOPE_BONE_UNKNOWN',
    `chest+skirts ${JSON.stringify(lca01)}; chest+neck ${JSON.stringify(self01)}; chest alone ${JSON.stringify(alone01)}; with an unknown bound name ${JSON.stringify(unknownBound01)}; ${pairs01.filter((x) => 'reference' in x).length} of ${pairs01.length} pairs have one; planted second root ${JSON.stringify(forest01)}; unknown slot ${JSON.stringify(unknownSlot01)}`,
    'issue #165: the reference under test is the deepest bone on every ancestry of the slot\'s bone and the bound bones; in one skeleton it always exists, so the only input with none is a list that is not one skeleton, and that input keeps the stop\'s name rather than getting a fabricated reference',
  );

  // EV02 — the LCA envelope by hand, through rig-c's skinningEnvelopeBone. The idle keys chest's rotate over [-60, 60],
  // skirt's over [-60, 60] and skirt_b's over [0, 60]: each e = 2·sin(30°) = 1 (θ the largest |rotation|), no scale,
  // so every S = 1. Joints: chest (100, 100), skirt (100, 210), skirt_a (100, 250), skirt_b (100, 300); the origin
  // (0, 0). Bound bones {chest, skirt_a, skirt_b}; the LCA is hip. By the helper's definition (ε = Π(1 + e) − 1, τ from
  // the last bone up: δ = e·|c − cⱼ| + (1 + e)·δ + translate):
  //   chest:   chain [chest]                  ε = 2 − 1 = 1, pivot (100, 100), τ = 0;
  //   skirt_a: chain [skirt, skirt_a]         ε = 2·1 − 1 = 1, pivot (100, 250), τ = 1·|250 − 210| = 40;
  //   skirt_b: chain [skirt, skirt_a, skirt_b] ε = 2·1·2 − 1 = 3, pivot (100, 300), τ = 1·|300 − 210| = 90.
  // Compared to 1e-12 (2·sin(π/6) is 0.9999999999999999 in doubles). The slot's bone enters as a bone with its range,
  // and the reference (hip) does not. Planted: today's derivation, the slot's bone as reference, on the same input —
  // it must stop on skirt_a and skirt_b by ENVELOPE_BONE_NOT_BELOW_REFERENCE (the stop the card is about).
  const keyEv = (t: number, v: number): MotionKey => ({ t, v: [v] });
  const motionEv: MotionSpec = {
    spec: 'rigc-motion/1',
    archetype: 'fixture',
    cut: 'fixture',
    easings: {},
    groups: {},
    animations: {
      idle: {
        duration: 2,
        loop: true,
        note: 'EV fixture',
        tracks: [
          { bone: 'chest', property: 'rotate', keys: [keyEv(0, -60), keyEv(1, 60), keyEv(2, -60)] },
          { bone: 'skirt', property: 'rotate', keys: [keyEv(0, -60), keyEv(1, 60), keyEv(2, -60)] },
          { bone: 'skirt_b', property: 'rotate', keys: [keyEv(0, 0), keyEv(1, 60), keyEv(2, 0)] },
        ],
      },
    },
  };
  const jointsEv = new Map<string, readonly [number, number]>([
    ['root', [100, 400]],
    ['hip', [100, 200]],
    ['chest', [100, 100]],
    ['neck', [100, 50]],
    ['skirt', [100, 210]],
    ['skirt_a', [100, 250]],
    ['skirt_b', [100, 300]],
  ]);
  const basisEv: EnvelopeBasis = { bones: treeEv, joints: jointsEv, motion: motionEv, constraints: [] };
  const lca02 = lcaEnvelope(basisEv, 'chest', ['skirt_a', 'skirt_b', 'chest'], [0, 0]);
  const today02 = deriveEnvelope(basisEv, 'chest', ['skirt_a', 'skirt_b', 'chest'], [0, 0]);
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-12;
  const want02: Array<[string, number, [number, number], number]> = [
    ['chest', 1, [100, 100], 0],
    ['skirt_a', 1, [100, 250], 40],
    ['skirt_b', 3, [100, 300], 90],
  ];
  const got02 = 'envelope' in lca02.derivation ? lca02.derivation.envelope : null;
  say(
    'EV02_THE_LCA_ENVELOPE_IS_THE_HAND_ENVELOPE_WITH_THE_SLOT_BONE_AS_A_BONE_AND_TODAYS_REFERENCE_STOPS_ON_THE_SAME_INPUT',
    lca02.reference === 'hip' && JSON.stringify(lca02.handed) === JSON.stringify(['chest', 'skirt_a', 'skirt_b']) && got02 !== null && got02.reference === 'hip' &&
      got02.bones.length === 3 && want02.every(([bone, eps, pivot, tau], i) => got02.bones[i].bone === bone && near(got02.bones[i].linear, eps) && got02.bones[i].pivot[0] === pivot[0] && got02.bones[i].pivot[1] === pivot[1] && near(got02.bones[i].translation, tau)) &&
      'stops' in today02 && JSON.stringify(today02.stops.map((s) => [s.bone, s.code])) === JSON.stringify([['skirt_a', 'ENVELOPE_BONE_NOT_BELOW_REFERENCE'], ['skirt_b', 'ENVELOPE_BONE_NOT_BELOW_REFERENCE']]),
    `LCA ${lca02.reference}, handed ${lca02.handed.join(', ')}; envelope ${JSON.stringify(got02)}; planted the slot's bone as reference -> ${JSON.stringify('stops' in today02 ? today02.stops.map((s) => [s.bone, s.code]) : today02)}`,
    "issue #165 item 1: the derivation under test is deriveEnvelope with the LCA as reference and the slot's bone handed as a bound bone, so every bound bone has a chain the helper composes; the figures are the helper's own definition evaluated by hand, so a reference or chain read wrongly moves one",
  );

  // EV46 — issue #348: a bound bone's declared inherit mode is handed to rig-c as written, and rig-c's own refusal stops the envelope.
  const basis46: EnvelopeBasis = { ...basisEv, bones: treeEv.map((b) => (b.name === 'neck' ? { ...b, inherit: 'onlyTranslation' } : b)) };
  const plain46 = deriveEnvelope(basisEv, 'chest', ['chest', 'neck'], [0, 0]);
  const declared46 = deriveEnvelope(basis46, 'chest', ['chest', 'neck'], [0, 0]);
  say(
    'EV46_A_BOUND_BONES_DECLARED_INHERIT_MODE_REACHES_RIG_C_AND_ITS_REFUSAL_STOPS_THE_ENVELOPE',
    'envelope' in plain46 && 'stops' in declared46 && declared46.stops.length === 1 && declared46.stops[0].code === 'SKINNING_RANGE_UNSUPPORTED' && declared46.stops[0].detail.includes('"onlyTranslation"'),
    `neck as written -> ${'envelope' in plain46 ? 'an envelope' : JSON.stringify(plain46)}; neck onlyTranslation -> ${'stops' in declared46 ? declared46.stops.map((x) => `${x.bone} ${x.code}: ${x.detail}`).join(' | ') : 'an envelope'}`,
    "issue #348: this derivation used to write every setup's inherit as normal because the rig wrote none; a declared mode is now carried as the rig writes it, and rig-c, whose helper composes a chain only under normal, refuses it by name",
  );

  // EV03 — where every bound bone hangs below the slot's bone, the LCA is the slot's bone and the LCA derivation is
  // today's byte for byte (the five parts that already send). Planted: skirt_a added to the bound bones — the reference
  // moves to hip and the two derivations must differ. And `reproduces`, the tool's check that its own slot-bone
  // derivation is the row the stage wrote: the same envelope reproduces; a linear changed in its last digit does not;
  // stops reproduce by bone and code, and a different code does not.
  const lca03 = lcaEnvelope(basisEv, 'chest', ['chest', 'neck'], [0, 0]);
  const today03 = deriveEnvelope(basisEv, 'chest', ['chest', 'neck'], [0, 0]);
  const moved03 = lcaEnvelope(basisEv, 'chest', ['chest', 'neck', 'skirt_a'], [0, 0]);
  const todayMoved03 = deriveEnvelope(basisEv, 'chest', ['chest', 'neck', 'skirt_a'], [0, 0]);
  const env03 = 'envelope' in today03 ? today03.envelope.bones : [];
  const stops03 = 'stops' in todayMoved03 ? todayMoved03.stops : [];
  say(
    'EV03_WHERE_EVERY_BOUND_BONE_IS_BELOW_THE_SLOT_BONE_THE_LCA_DERIVATION_IS_TODAYS_AND_THE_REPRODUCTION_CHECK_CATCHES_ONE_DIGIT',
    lca03.reference === 'chest' && JSON.stringify(lca03.derivation) === JSON.stringify(today03) && 'envelope' in today03 &&
      moved03.reference === 'hip' && JSON.stringify(moved03.derivation) !== JSON.stringify(todayMoved03) &&
      reproduces(today03, { sent: true, envelope: env03, stops: [] }) &&
      !reproduces(today03, { sent: true, envelope: env03.map((b, i) => (i === 0 ? { ...b, linear: b.linear + 1e-15 } : b)), stops: [] }) &&
      !reproduces(today03, { sent: false, envelope: null, stops: [] }) && !reproduces(today03, undefined) &&
      reproduces(todayMoved03, { sent: false, envelope: null, stops: stops03.map((s) => ({ ...s, detail: 'any wording' })) }) &&
      !reproduces(todayMoved03, { sent: false, envelope: null, stops: stops03.map((s) => ({ ...s, code: 'ENVELOPE_BONE_UNKNOWN' })) }),
    `chest+neck: LCA ${lca03.reference}, equal to today's ${JSON.stringify(lca03.derivation) === JSON.stringify(today03)}; planted skirt_a: LCA ${moved03.reference}, equal ${JSON.stringify(moved03.derivation) === JSON.stringify(todayMoved03)}; today's stops ${JSON.stringify(stops03.map((s) => [s.bone, s.code]))}`,
    "issue #165 item 2 and Stage B's promise: parts whose bones all hang below the slot's bone stay byte-identical; and the survey refuses to read a part whose slot-bone derivation is not the stage's row, so its LCA derivation reads the rig the stage read",
  );

  // EV04 — the upper-bound check by hand: residual 0.5 against displacement 0.4 holds; equal holds (the bound is
  // inclusive); planted 0.4 against 0.5 is a counter-example naming both numbers; a missing or non-finite value on
  // either side is "not measured", never a pass.
  const holds04 = sameBound(0.5, 0.4);
  const equal04 = sameBound(0.4, 0.4);
  const counter04 = sameBound(0.4, 0.5);
  const missing04 = [sameBound(null, 0.3), sameBound(0.5, null), sameBound(Number.NaN, 0.1), sameBound(0.5, Number.POSITIVE_INFINITY)];
  say(
    'EV04_THE_RESIDUAL_HOLDS_AT_OR_ABOVE_THE_DISPLACEMENT_A_LOWER_RESIDUAL_IS_A_COUNTER_EXAMPLE_AND_A_MISSING_VALUE_IS_NOT_A_PASS',
    holds04.verdict === 'holds' && equal04.verdict === 'holds' && counter04.verdict === 'counter-example' && counter04.text.includes('0.4') && counter04.text.includes('0.5') &&
      missing04.every((m) => m.verdict === 'not measured'),
    `0.5/0.4 ${holds04.verdict}; 0.4/0.4 ${equal04.verdict}; planted 0.4/0.5 ${counter04.text}; missing ${missing04.map((m) => m.verdict).join(', ')}`,
    "issue #165 item 2: the card stops on a counter-example — a residual below the posed displacement on any part — so the check must name one with its numbers and must never read an absent reading as the bound holding",
  );

  // EV05 — the recorder hands the LCA envelope to the part's own reductions only: through a stub reducer (no rig-c),
  // the part's object gets the injected input and another part's — including one whose name extends this one's — is
  // handed through untouched (the same object); every call is recorded with what was sent.
  const sentEv05: string[] = [];
  const stubEv05: Reducer = (object, input) => {
    sentEv05.push(`${object}:${input.minArtSamples}`);
    return { code: 'STUB', object, detail: 'stub' };
  };
  const inputEv05 = { minArtSamples: 1 } as unknown as MeshReductionInput;
  const recEv05 = recorder('neck', (i) => ({ ...i, minArtSamples: 2 }), stubEv05);
  recEv05.run('config.meshes.neck.auto', inputEv05);
  recEv05.run('config.meshes.necklace.auto', inputEv05);
  recEv05.run('config.meshes.hair.auto', inputEv05);
  say(
    'EV05_THE_RECORDER_INJECTS_ONLY_THE_PARTS_OWN_REDUCTIONS_AND_RECORDS_WHAT_IT_SENT',
    JSON.stringify(sentEv05) === JSON.stringify(['config.meshes.neck.auto:2', 'config.meshes.necklace.auto:1', 'config.meshes.hair.auto:1']) &&
      recEv05.calls.length === 3 && recEv05.calls[1].sent === inputEv05 && recEv05.calls[2].sent === inputEv05 && recEv05.calls[0].sent !== inputEv05,
    `sent ${JSON.stringify(sentEv05)}; recorded ${recEv05.calls.length}`,
    "issue #165: the LCA run differs from today's by the part's targets.skinning alone; a reducer that touched another part's reduction, or matched by prefix, would change what the stage compares",
  );

  // EV06 — the slot's bone off a mesh entry (its first segment's bone, as the rig stage writes it on the slot) and the
  // picture's caption counts: [["chest", a, b], "skirt"] -> chest; ["sleeve_r"] -> sleeve_r; planted [] and [[1]] throw
  // naming the segment. A cell written as 63+2 at step 77 of 77 with residual 0.9684 and motion 0.8104 captions
  // "65 V (63+2)", "STEP 77 OF 77", "RESIDUAL 0.968", "MOTION 0.81 PX"; nothing written captions "NOTHING WRITTEN".
  const throwsEv06 = (segs: unknown): boolean => {
    try {
      slotBoneOf(segs);
      return false;
    } catch (err) {
      return (err as Error).message.includes('first segment names no bone');
    }
  };
  const cellEv06 = { verdict: 'accepted', steps: 77, chosen: 77, written: { hull: 63, interior: 2 }, wallS: 1, displacement: 0.8104, displacementAt: 'idle@grid@1', residual: 0.9684, residualState: 'pass', mesh: null, refusal: null };
  const capEv06 = envelopeCaption('LCA', cellEv06);
  const noneEv06 = envelopeCaption('TODAY', { ...cellEv06, written: null, chosen: null });
  say(
    'EV06_THE_SLOT_BONE_IS_THE_FIRST_SEGMENTS_AND_THE_CAPTION_COUNTS_ARE_THE_CELLS',
    slotBoneOf([['chest', [0, 0], [0, 1]], 'skirt']) === 'chest' && slotBoneOf(['sleeve_r']) === 'sleeve_r' && throwsEv06([]) && throwsEv06([[1]]) &&
      JSON.stringify(capEv06) === JSON.stringify(['LCA', '65 V (63+2)', 'STEP 77 OF 77', 'RESIDUAL 0.968', 'MOTION 0.81 PX']) && noneEv06[1] === 'NOTHING WRITTEN' && noneEv06[2] === 'NO STEP',
    `caption ${JSON.stringify(capEv06)}; nothing written ${JSON.stringify(noneEv06)}`,
    'the reference starts at the slot\'s bone the stage writes, and HQ reads the picture first, so its counts are the cell\'s figures, not retyped ones',
  );

  // ---------------------------------------------------------------------------
  // Issue #165 Stage B: the reference is the lowest common ancestor, in the package (src/autoenvelope.ts slotEnvelope;
  // EB01-EB04 here on the EV fixture, MO118-MO119 at the rig stage in the auto-motion suite).
  // ---------------------------------------------------------------------------

  // EB01 — where every bound bone hangs below the slot's bone the LCA is the slot's bone and slotEnvelope is the call
  // made before #165, deriveEnvelope(basis, slot, bound, origin), field for field: on chest + neck (neck unkeyed, so by
  // hand ε 0, pivot (100, 50), τ 0), and on every slot of the EV tree with every set of bound bones drawn from its own
  // subtree (the slot's bone in or out). Planted: a sibling-subtree bone (skirt_a) forced through the slot's bone as
  // reference — the old call stops on it by ENVELOPE_BONE_NOT_BELOW_REFERENCE while slotEnvelope moves to hip and sends.
  const subsetsEb = <T,>(xs: readonly T[]): T[][] => xs.reduce<T[][]>((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]]);
  const belowEb = (slot: string): string[] => treeEv.map((b) => b.name).filter((n) => (ancestry(treeEv, n) ?? []).includes(slot));
  const neck01 = slotEnvelope(basisEv, 'chest', ['chest', 'neck'], [0, 0]);
  const neckToday01 = deriveEnvelope(basisEv, 'chest', ['chest', 'neck'], [0, 0]);
  const neckEnv01 = 'envelope' in neck01.derivation ? neck01.derivation.envelope : null;
  let sameEb01 = 0;
  let ofEb01 = 0;
  for (const slot of treeEv.map((b) => b.name)) {
    for (const bound of subsetsEb(belowEb(slot))) {
      ofEb01++;
      const got = slotEnvelope(basisEv, slot, bound, [3, 7]);
      if (got.reference === slot && JSON.stringify(got.derivation) === JSON.stringify(deriveEnvelope(basisEv, slot, bound, [3, 7]))) sameEb01++;
    }
  }
  const forced01 = deriveEnvelope(basisEv, 'chest', ['chest', 'neck', 'skirt_a'], [0, 0]);
  const movedEb01 = slotEnvelope(basisEv, 'chest', ['chest', 'neck', 'skirt_a'], [0, 0]);
  say(
    'EB01_WHERE_THE_LCA_IS_THE_SLOT_BONE_THE_DERIVATION_IS_THE_PRE_165_CALL_FIELD_FOR_FIELD_AND_A_SIBLING_BONE_FORCED_THROUGH_IT_STOPS',
    neck01.reference === 'chest' && JSON.stringify(neck01.derivation) === JSON.stringify(neckToday01) &&
      neckEnv01 !== null && neckEnv01.reference === 'chest' && neckEnv01.bones.length === 1 && neckEnv01.bones[0].bone === 'neck' && neckEnv01.bones[0].linear === 0 &&
      neckEnv01.bones[0].pivot[0] === 100 && neckEnv01.bones[0].pivot[1] === 50 && neckEnv01.bones[0].translation === 0 &&
      ofEb01 > 0 && sameEb01 === ofEb01 &&
      'stops' in forced01 && JSON.stringify(forced01.stops.map((s) => [s.bone, s.code])) === JSON.stringify([['skirt_a', 'ENVELOPE_BONE_NOT_BELOW_REFERENCE']]) &&
      movedEb01.reference === 'hip' && 'envelope' in movedEb01.derivation,
    `chest+neck: reference ${neck01.reference}, envelope ${JSON.stringify(neckEnv01)}, equal to the pre-#165 call ${JSON.stringify(neck01.derivation) === JSON.stringify(neckToday01)}; ${sameEb01} of ${ofEb01} (slot, bound-within-its-subtree) pairs identical; planted skirt_a through chest -> ${JSON.stringify('stops' in forced01 ? forced01.stops.map((s) => [s.bone, s.code]) : forced01)}, slotEnvelope -> ${movedEb01.reference}`,
    "issue #165 Stage B item 1: the five public parts whose bound bones all hang below the slot's bone stay byte-identical; the derivation they get is the very call they got, so the pairs are compared whole, not a sample of fields",
  );

  // EB02 — the three public shapes in miniature (docs/evidence/auto-envelope-reference.md, §1), each by hand through
  // rig-c's helper as in EV02 (every e = 1 except skirt_b's chain): the slot's bone chest throughout.
  //   topwear  — bound {chest, hip}: the reference hip; sent chest (ε 1, pivot (100, 100), τ 0);
  //   bottomwear — bound {chest, hip, skirt_a, skirt_b}: hip; sent chest, skirt_a (1, (100, 250), 40), skirt_b (3, (100, 300), 90);
  //   the skirt alone — bound {chest, skirt_b}: hip; sent chest and skirt_b.
  // The stop does not fire on any of them. Planted: the pre-#165 call (the slot's bone as reference) on the same three —
  // each stops by ENVELOPE_BONE_NOT_BELOW_REFERENCE on exactly the bones not below chest, the tree where it used to fire.
  type HandEb = Array<[string, number, [number, number], number]>;
  const chestEb: [string, number, [number, number], number] = ['chest', 1, [100, 100], 0];
  const shapesEb: Array<[string, string[], HandEb, string[]]> = [
    ['topwear', ['chest', 'hip'], [chestEb], ['hip']],
    ['bottomwear', ['chest', 'hip', 'skirt_a', 'skirt_b'], [chestEb, ['skirt_a', 1, [100, 250], 40], ['skirt_b', 3, [100, 300], 90]], ['hip', 'skirt_a', 'skirt_b']],
    ['skirt alone', ['chest', 'skirt_b'], [chestEb, ['skirt_b', 3, [100, 300], 90]], ['skirt_b']],
  ];
  const matchesEb = (d: EnvelopeDerivation, want: HandEb): boolean =>
    'envelope' in d && d.envelope.bones.length === want.length && want.every(([bone, eps, pivot, tau], i) => d.envelope.bones[i].bone === bone && near(d.envelope.bones[i].linear, eps) && d.envelope.bones[i].pivot[0] === pivot[0] && d.envelope.bones[i].pivot[1] === pivot[1] && near(d.envelope.bones[i].translation, tau));
  const readEb02 = shapesEb.map(([name, bound, want, stopped]) => {
    const got = slotEnvelope(basisEv, 'chest', bound, [0, 0]);
    const old = deriveEnvelope(basisEv, 'chest', bound, [0, 0]);
    const oldStops = 'stops' in old ? old.stops.map((s) => `${s.bone} ${s.code}`) : [];
    return {
      name,
      ok: got.reference === 'hip' && 'envelope' in got.derivation && got.derivation.envelope.reference === 'hip' && matchesEb(got.derivation, want),
      planted: JSON.stringify(oldStops) === JSON.stringify(stopped.map((b) => `${b} ENVELOPE_BONE_NOT_BELOW_REFERENCE`)),
      text: `${name}: ${got.reference} ${JSON.stringify('envelope' in got.derivation ? got.derivation.envelope.bones.map((b) => [b.bone, b.linear, b.pivot, b.translation]) : got.derivation)}; pre-#165 stops ${oldStops.join(', ')}`,
    };
  });
  say(
    'EB02_THE_THREE_PUBLIC_SHAPES_IN_MINIATURE_SEND_THE_HAND_ENVELOPE_AGAINST_THE_LCA_WHERE_THE_SLOT_BONE_REFERENCE_STOPPED',
    readEb02.every((r) => r.ok && r.planted),
    readEb02.map((r) => r.text).join(' | '),
    "issue #165 Stage B items 1 and 3: the reference moves to the bone the slot's bone and the skirt share, the slot's bone enters with its own range because the weights bind it, and the stop the card was about no longer fires on the shapes it fired on",
  );

  // EB03 — the slot's bone the weights do not bind (no public part has it): bound {skirt_a, skirt_b}, slot chest — the
  // reference is still the LCA of all three, hip, and only skirt_a and skirt_b are sent (EV02's hand figures); chest is
  // not, since rig-c refuses a bone neither mesh binds (MO118 measures that refusal). Planted: Stage A's tool derivation,
  // which hands the slot's bone in always (tools/auto_envelope_survey.ts lcaEnvelope), sends chest as a fourth entry.
  const unbound03 = slotEnvelope(basisEv, 'chest', ['skirt_a', 'skirt_b'], [0, 0]);
  const stageA03 = lcaEnvelope(basisEv, 'chest', ['skirt_a', 'skirt_b'], [0, 0]);
  say(
    'EB03_A_SLOT_BONE_THE_WEIGHTS_DO_NOT_BIND_IS_NOT_SENT_AND_THE_BOUND_BONES_GO_AGAINST_THE_LCA',
    unbound03.reference === 'hip' && matchesEb(unbound03.derivation, [['skirt_a', 1, [100, 250], 40], ['skirt_b', 3, [100, 300], 90]]) &&
      stageA03.reference === 'hip' && 'envelope' in stageA03.derivation && stageA03.derivation.envelope.bones.map((b) => b.bone).join() === 'chest,skirt_a,skirt_b',
    `unbound slot: ${unbound03.reference} ${JSON.stringify('envelope' in unbound03.derivation ? unbound03.derivation.envelope.bones.map((b) => b.bone) : unbound03.derivation)}; planted Stage A's always-handed slot -> ${JSON.stringify('envelope' in stageA03.derivation ? stageA03.derivation.envelope.bones.map((b) => b.bone) : stageA03.derivation)}`,
    'issue #165 Stage B item 2: the slot\'s bone enters only when it is not the reference and the weights bind it; the envelope is "every bone either mesh binds", so an unbound one is not invented into it',
  );

  // EB04 — ENVELOPE_BONE_NOT_BELOW_REFERENCE cannot fire through slotEnvelope inside one skeleton: every slot of the EV
  // tree with every set of bound bones (7 x 2^7 = 896 derivations) sends, against a reference that is on the ancestry of
  // the slot's bone and of every bound bone. The check is alive: planted, deriveEnvelope handed a reference that is not
  // an ancestor (neck, with chest bound) stops on chest by that name; and a bone list with a second root (cape) — not a
  // skeleton — has no common ancestor, keeps the slot's bone as the reference and names cape by the same stop.
  let sendsEb04 = 0;
  let firedEb04 = 0;
  let onAncestryEb04 = 0;
  let ofEb04 = 0;
  const namesEb = treeEv.map((b) => b.name);
  for (const slot of namesEb) {
    for (const bound of subsetsEb(namesEb)) {
      ofEb04++;
      const got = slotEnvelope(basisEv, slot, bound, [0, 0]);
      if ('envelope' in got.derivation) sendsEb04++;
      else if (got.derivation.stops.some((s) => s.code === 'ENVELOPE_BONE_NOT_BELOW_REFERENCE')) firedEb04++;
      if ([slot, ...bound].every((b) => (ancestry(treeEv, b) ?? []).includes(got.reference))) onAncestryEb04++;
    }
  }
  const alive04 = deriveEnvelope(basisEv, 'neck', ['chest', 'neck'], [0, 0]);
  const forest04 = slotEnvelope({ ...basisEv, bones: [...treeEv, { name: 'cape' }] }, 'chest', ['chest', 'cape'], [0, 0]);
  say(
    'EB04_THE_STOP_CANNOT_FIRE_AGAINST_A_COMMON_ANCESTOR_IN_ONE_SKELETON_AND_IS_ALIVE_FOR_A_REFERENCE_THAT_IS_NOT_ONE',
    ofEb04 === 896 && sendsEb04 === ofEb04 && firedEb04 === 0 && onAncestryEb04 === ofEb04 &&
      'stops' in alive04 && JSON.stringify(alive04.stops.map((s) => [s.bone, s.code])) === JSON.stringify([['chest', 'ENVELOPE_BONE_NOT_BELOW_REFERENCE']]) &&
      forest04.reference === 'chest' && 'stops' in forest04.derivation && JSON.stringify(forest04.derivation.stops.map((s) => [s.bone, s.code])) === JSON.stringify([['cape', 'ENVELOPE_BONE_NOT_BELOW_REFERENCE']]),
    `${sendsEb04} of ${ofEb04} send, ${firedEb04} fire the stop, ${onAncestryEb04} with the reference on every ancestry; planted reference neck -> ${JSON.stringify('stops' in alive04 ? alive04.stops.map((s) => [s.bone, s.code]) : alive04)}; second root -> reference ${forest04.reference}, ${JSON.stringify('stops' in forest04.derivation ? forest04.derivation.stops.map((s) => [s.bone, s.code]) : forest04.derivation)}`,
    'issue #165 Stage B item 3: the check and its name stay, documented as unreachable through the rig stage; a gate nobody has seen fail is not a gate, so the same check is made to fire where its premise is broken',
  );
}
