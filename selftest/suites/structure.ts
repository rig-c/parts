import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRigSpec } from '@rig-c/core/rig';
import { NO_EYE_PARTS, STRAND_RIG } from '../../fixtures/propose.ts';
import { constraintConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { arm, armRig, base, baseRenamed, baseWith, roleRig } from '../../fixtures/structure.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { validationMetadataReadings } from '../../fixtures/validation_metadata.ts';
import type { StructureSuiteDependencies } from '../../selftest.ts';
import { type BoneEntry, parseConfig } from '../../src/config.ts';
import { coverageLines } from '../../src/diagnostics.ts';
import { compare, compareLines, lint, propose } from '../../src/propose.ts';
import { rigJsonText } from '../../src/rig.ts';
import {
  BONEMAP_SPEC, compareStructure, configRoles, type Figure, FRAMES_NOT_RELATED, loadComparison,
  type PairRow, type ParentVerdict, parseBoneMap, readSkeleton, requiredProblems, type RoleOf,
  rigRoles, roleCounts, type Skeleton, type StructureComparison, structureLines,
} from '../../src/structure.ts';
import { counter, section } from '../support.ts';

// ---------------------------------------------------------------------------
// structure: two skeletons compared bone by bone through a map (issue #85)
// ---------------------------------------------------------------------------

function skelOf(raw: unknown): Skeleton {
  return readSkeleton(raw, 'fixture');
}

/** Two fixtures compared, through a map file's parsed form when one is given. */
function structureOf(a: unknown, b: unknown, map: unknown = null): StructureComparison {
  const l = skelOf(a);
  const r = skelOf(b);
  return compareStructure(l, r, map === null ? null : parseBoneMap(map, 'map', l, r));
}

function rowNamed(c: StructureComparison, left: string): PairRow | undefined {
  return c.rows.find((r) => r.left === left);
}

function valueOf(f: Figure): number | null {
  return 'value' in f ? f.value : null;
}

/**
 * Every row outside `owners` must read nothing: each measured figure exactly
 * 0 and each parent the same (or both roots). Returns what does not, so a
 * control can show that a change was found by the row that owns it and by no
 * other.
 */
function loudRows(c: StructureComparison, owners: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const r of c.rows) {
    if (owners.includes(r.left)) continue;
    for (const [what, f] of [['origin', r.origin], ['tip', r.tip], ['length', r.length.difference], ['direction', r.direction]] as const) {
      const v = valueOf(f);
      if (v !== null && v !== 0) out.push(`${r.left} ${what} ${v}`);
    }
    if (r.parent.kind !== 'same' && r.parent.kind !== 'roots') out.push(`${r.left} parent ${r.parent.kind}`);
  }
  return out;
}

function figureText(f: Figure): string {
  return 'value' in f ? String(f.value) : `SKIP (${f.skip})`;
}

/** `base()` with `head_ctl` inserted between chest and head, at head's origin, as the rig stage inserts a control. */
function withHeadControl(): Record<string, unknown> {
  const b = base();
  const bones = (b.bones as Array<Record<string, unknown>>).map((e) => (e.name === 'head' ? { ...e, parent: 'head_ctl' } : e));
  bones.splice(2, 0, { name: 'head_ctl', parent: 'chest', at: [100, 100] });
  b.bones = bones;
  return b;
}
/**
 * Issue #92, rule 6: a config's `constraints` give roles as a rig spec's do —
 * the bone an ik follows or a transform reads is a `target` — in `compare`,
 * in the coverage lines and so in what `basis.json` is read beside.
 */
function runConstraintRoleCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, constraintRender, readPartSet, temp, writeProposeFixture }:
    Pick<StructureSuiteDependencies, 'buildRig' | 'constraintRender' | 'readPartSet' | 'temp' | 'writeProposeFixture'>,
): void {
  const why = (s: string): string => `issue #92: ${s}`;
  const aim = { name: 'aim', type: 'ik', bones: ['hem1'], target: 'tgt' };
  const follow = { name: 'follow', type: 'transform', bones: ['eye'], source: 'tgt', properties: { rotate: { to: { rotate: {} } } } };
  const sway = { name: 'sway', type: 'physics', bone: 'hem0', rotate: 1 };
  const withC = parseConfig(constraintConfig([aim, follow, sway]));
  const without = parseConfig(constraintConfig());
  const roles = configRoles(withC);
  const bare = configRoles(without);
  const rigTargets = [...readSkeleton(JSON.parse(rigJsonText(buildRig(withC, rigParts(), rigImages()).rig)) as unknown, 'rig.json').roles].filter(([, r]) => r.role === 'target').map(([n]) => n);
  const cfgTargets = [...roles].filter(([, r]) => r.role === 'target').map(([n]) => n);
  const changed = [...roles].filter(([n, r]) => n !== 'tgt' && JSON.stringify(r) !== JSON.stringify(bare.get(n))).map(([n]) => n);
  say(
    'ST28_A_CONFIGS_CONSTRAINTS_MAKE_THE_BONE_THEY_FOLLOW_A_TARGET_AS_A_RIG_SPECS_DO_AND_MOVE_NO_OTHER_ROLE',
    JSON.stringify(roles.get('tgt')) === '{"role":"target","why":"the target of ik constraint \\"aim\\" (+1 more)"}' &&
      bare.get('tgt')?.role === 'unclassified' &&
      roles.get('hem0')?.role === 'deforms' &&
      cfgTargets.join(',') === 'tgt' &&
      rigTargets.join(',') === cfgTargets.join(',') &&
      changed.length === 0,
    `tgt with the constraints: ${JSON.stringify(roles.get('tgt'))}; without: ${bare.get('tgt')?.role}; hem0 under a physics constraint: ${roles.get('hem0')?.role}; targets from the config [${cfgTargets.join(', ')}], from the rig it builds, read as a rig.json [${rigTargets.join(', ')}]; other roles changed: [${changed.join(', ')}]`,
    why('configRoles reads config.constraints the way rigRoles reads a rig spec\'s — an ik\'s target and a transform\'s source, first in precedence — so the config and the rig it builds name the same targets; a physics constraint follows nothing, and no other bone\'s role moves'),
  );

  const dir = temp('constraints-roles');
  try {
    const built = constraintRender(join(dir, 'rig'), constraintConfig([aim]), 'ctl');
    writeFileSync(join(dir, 'with.json'), JSON.stringify(constraintConfig([aim])));
    writeFileSync(join(dir, 'without.json'), JSON.stringify(constraintConfig()));
    const rigPath = join(dir, 'rig', 'out', 'rig.json');
    const countLine = (left: string): string => structureLines(loadComparison(join(dir, left), rigPath, null)).find((l) => l.startsWith('  controls:'))?.trim() ?? 'no controls line';
    const agree = countLine('with.json');
    const differ = countLine('without.json');
    say(
      'ST29_COMPARE_COUNTS_THE_CONFIGS_TARGET_BESIDE_THE_RIG_IT_BUILT_AND_A_CONFIG_WITHOUT_THE_CONSTRAINT_DOES_NOT',
      built.status === 0 && agree.includes('; targets: left 1, right 1 — ') && differ.includes('; targets: left 0, right 1 — '),
      `config with the ik against its rig.json: ${agree}; the config without it against the same rig.json: ${differ}`,
      why('rig-parts compare reads roles off each side\'s spec; before, a config could state no constraint, so its targets were 0 against any rig that had one — now the config that made the rig agrees with it'),
    );

    // Coverage (issue #86) reads configRoles: a scene target on a proposal is said to be one, and why it is not checked.
    writeProposeFixture(join(dir, 'p'), NO_EYE_PARTS, STRAND_RIG, true);
    const P = readPartSet(join(dir, 'p'));
    const prop = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const single = prop.bones.find((b) => !('chain' in b)) as { name: string };
    const spec = { ...prop, bones: [...prop.bones, { name: 'tgt', parent: 'root', at: [0, 0] as [number, number] }] };
    const withCov = lint(P, { ...spec, constraints: [{ name: 'aim', type: 'ik', bones: [single.name], target: 'tgt' }] }).coverage.find((c) => c.bone === 'tgt');
    const withoutCov = lint(P, spec).coverage.find((c) => c.bone === 'tgt');
    const covLine = withCov === undefined ? 'no record' : (coverageLines([withCov])[0] ?? 'no line');
    say(
      'ST30_THE_COVERAGE_LINE_OF_A_SCENE_TARGET_SAYS_TARGET_AND_WHY_AND_WITHOUT_THE_CONSTRAINT_IT_SAYS_UNCLASSIFIED',
      withCov?.role?.role === 'target' && covLine.startsWith(`coverage tgt [target]: not checked — its role is target (the target of ik constraint "aim")`) && covLine.includes('a target may sit off the art by design') && withoutCov?.role?.role === 'unclassified',
      `with an ik on ${single.name} following tgt: ${covLine}; without: [${withoutCov?.role?.role ?? 'no record'}]`,
      why('the coverage lines read roles through configRoles, so a scene target placed off the art is said to be a target, by design, rather than an unclassified bone nothing checked'),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}


export function runStructureSuite({
  ROOT, buildRig, codes, constraintRender, readJsonAt, readPartSet, refusals, temp, validationHole, writeProposeFixture,
}: StructureSuiteDependencies): number {
  section('structure: two skeletons compared bone by bone, through a map');
  const { say, bad } = counter();
  const why = (s: string): string => `issue #85: ${s}`;

  const rig1819 = armRig();
  const bones1819 = rig1819.bones as object[];
  const inheritedBone = { ...rig1819, bones: bones1819.map((b, i) => i === 1 ? Object.create(b) : b) };
  const formCodes1819 = [Object.create(rig1819), inheritedBone].map(raw => refusals(() => skelOf(raw))?.problems[0]?.code);
  say('ST1819_OWN_BONES', skelOf(rig1819).bones.length === bones1819.length && formCodes1819.every(code => code === 'STRUCTURE_FORM'),
    `inherited rig and bone: ${formCodes1819.join(', ')}`, 'A JSON skeleton declares its own bones and each bone declares its own fields.');

  const map1819 = { spec: BONEMAP_SPEC, pairs: [['hip', 'hip']], required: ['hip'], frame: { scale: 1, offset: [0, 0] } };
  const readMap = (raw: unknown) => parseBoneMap(raw, 'map', null, null);
  const sparse = [Object.create(map1819), { ...map1819, pairs: Array(1) }, { ...map1819, required: Array(1) },
    { ...map1819, frame: { scale: 1, offset: Array(2) } }].map(raw => refusals(() => readMap(raw))?.problems[0]?.code);
  say('ST1819_DENSE_MAP', readMap(map1819).required[0] === 'hip' && sparse.every(code => code === 'STRUCTURE_MAP_FIELD'),
    `inherited map and sparse arrays: ${sparse.join(', ')}`, 'A missing array element cannot drop a pairing, a required bone or an offset coordinate.');

  const declaredRig = armRig();
  const declaredSlots = declaredRig.slots as { name: string; bone: string }[];
  const inheritedSlot = Object.assign(Object.create({ bone: declaredSlots[0].bone }), { name: declaredSlots[0].name });
  const inheritedSlotError = refusals(() => skelOf({ ...declaredRig, slots: [inheritedSlot, declaredSlots[1]] }));
  const nativeSkin = (declaredRig.skins as { default: { sleeve: { sleeve: { weights: unknown[] } } } }).default;
  const nativeSleeve = nativeSkin.sleeve.sleeve;
  const sparseWeights = [...nativeSleeve.weights];
  delete sparseWeights[1];
  const sparseWeightError = refusals(() => skelOf({
    ...declaredRig, skins: { default: { ...nativeSkin, sleeve: { sleeve: { ...nativeSleeve, weights: sparseWeights } } } },
  }));
  say('ST1858_OWN_RIG_SLOT_AND_WEIGHT_DECLARATIONS', skelOf(declaredRig).roles.get('arm')?.role === 'deforms' &&
    codes(inheritedSlotError) === 'STRUCTURE_FORM fixture slots[0]' &&
    codes(sparseWeightError) === 'STRUCTURE_FORM fixture skins.default.sleeve.sleeve.weights[1]',
  `inherited slot: ${codes(inheritedSlotError)}; sparse weight: ${codes(sparseWeightError)}`,
  'Parsed rig JSON carries own slot fields and a weight row at every declared vertex.');

  const parsed = parseRigSpec(declaredRig, 'fixture');
  const selfParent = { ...parsed, bones: parsed.bones.map((b) => b.name === 'arm' ? { ...b, parent: 'arm' } : b) };
  const badSlot = { ...parsed, slots: parsed.slots.map((s) => s.name === 'glove' ? { ...s, bone: 'missing' } : s) };
  const selfParentError = refusals(() => skelOf(selfParent));
  const selfParentRoleError = refusals(() => rigRoles(selfParent, 'fixture'));
  const unresolvedSlotError = refusals(() => rigRoles(badSlot, 'fixture'));
  say('ST1858_ROLE_REFERENCES_RESOLVE', rigRoles(parsed).get('hand')?.role === 'deforms' &&
    codes(selfParentError) === 'STRUCTURE_RIG_SPEC fixture' &&
    codes(selfParentRoleError) === 'STRUCTURE_NAME_RESOLVES fixture bone "arm".parent' &&
    codes(unresolvedSlotError) === 'STRUCTURE_NAME_RESOLVES fixture slot "glove".bone',
  `self parent spec: ${codes(selfParentError)}; self parent role: ${codes(selfParentRoleError)}; missing slot bone: ${codes(unresolvedSlotError)}`,
  'A slot binding needs a declared bone, and a parent must precede its child.');

  const deepRig = (count: number) => ({
    spec: 'rigc-rig/1', name: 'deep', slots: [],
    bones: Array.from({ length: count }, (_, i) => ({
      name: `b${i}`, ...(i === 0 ? {} : { parent: `b${i - 1}` }), x: 1e35, y: 0, scaleX: 1e35,
    })),
  });
  const finiteOrigin = skelOf(deepRig(8)).bones.at(-1)?.origin;
  const overflow = refusals(() => skelOf(deepRig(10)));
  say('ST1858_NORMALIZED_RIG_POINTS_ARE_FINITE', finiteOrigin?.every(Number.isFinite) === true &&
    codes(overflow) === 'STRUCTURE_GEOMETRY fixture bone "b8" origin; STRUCTURE_GEOMETRY fixture bone "b9" origin',
  `last finite point: [${finiteOrigin?.join(', ')}]; overflow: ${codes(overflow)}`,
  'Each authored value fits float32. Composing the rest frames can still overflow a normalized coordinate.');

  // ST01 — the positive control every other one is read against.
  const same = structureOf(base(), base());
  const kinds = same.rows.map((r) => r.parent.kind).join(',');
  const measured = (pick: (r: PairRow) => Figure): number => same.rows.filter((r) => 'value' in pick(r)).length;
  say(
    'ST01_AN_UNCHANGED_PAIR_READS_ZERO_IN_EVERY_ROW',
    same.rows.length === 7 &&
      loudRows(same).length === 0 &&
      measured((r) => r.origin) === 6 &&
      measured((r) => r.tip) === 4 &&
      measured((r) => r.length.difference) === 4 &&
      measured((r) => r.direction) === 4 &&
      kinds === 'roots,same,same,same,same,same,same' &&
      same.unmappedLeft.length + same.unmappedRight.length + same.missing.length === 0 &&
      same.relation.kind === 'shared',
    `${same.rows.length} pairs; loud rows: ${loudRows(same).join(', ') || 'none'}; measured origin ${measured((r) => r.origin)} (root SKIP), tip/length/direction ${measured((r) => r.tip)}/${measured((r) => r.length.difference)}/${measured((r) => r.direction)} (chest, head, hem0, hem1); parents ${kinds}`,
    why('the fixture (fixtures/structure.ts) has six placed bones and four with tips, counted by hand; nothing differs, so every figure is exactly 0 and every parent the same'),
  );

  // ST02 — eye moved 10 px along x; it is a leaf with no tip, so its origin is the only figure it moves.
  const moved = structureOf(base(), baseWith('eye', (e) => ({ ...e, at: [100, 80] })));
  const eye = rowNamed(moved, 'eye');
  say(
    'ST02_AN_ORIGIN_MOVED_10_PX_IS_10_IN_ITS_ORIGIN_ROW_AND_NOWHERE_ELSE',
    eye !== undefined && valueOf(eye.origin) === 10 && eye.parent.kind === 'same' && 'skip' in eye.tip && loudRows(moved, ['eye']).length === 0,
    `eye [90, 80] -> [100, 80]: origin ${eye === undefined ? 'no row' : figureText(eye.origin)}, parent ${eye?.parent.kind}; other rows loud: ${loudRows(moved, ['eye']).join(', ') || 'none'}`,
    why('the one figure propose --compare already read; its value is |100 - 90| = 10'),
  );

  // ST03 — eye re-parented from head to chest, origin unchanged.
  const reparented = structureOf(base(), baseWith('eye', (e) => ({ ...e, parent: 'chest' })));
  const rp = rowNamed(reparented, 'eye');
  const rpText = structureLines(reparented).find((l) => l.startsWith('  eye:')) ?? '';
  say(
    'ST03_A_CHANGED_PARENT_IS_NAMED_DIFFERENT_WITH_BOTH_PARENTS_AND_MOVES_NO_FIGURE',
    rp !== undefined &&
      rp.parent.kind === 'different' &&
      rp.parent.left === 'head' &&
      rp.parent.right === 'chest' &&
      valueOf(rp.origin) === 0 &&
      loudRows(reparented, ['eye']).length === 0 &&
      rpText.includes('parent DIFFERENT: left head, right chest'),
    `eye's parent head -> chest: ${JSON.stringify(rp?.parent)}, origin ${rp === undefined ? '-' : figureText(rp.origin)}; printed "${rpText.trim()}"`,
    why('the card\'s third row: a different parent at the same origin scored 0.0 px on every bone; here it is its own row and the distance rows stay 0'),
  );

  // ST04 — head's tip turned from straight up to straight right, same length 40.
  const turned = structureOf(base(), baseWith('head', (e) => ({ ...e, tip: [140, 100] })));
  const hd = rowNamed(turned, 'head');
  say(
    'ST04_A_TIP_TURNED_AT_THE_SAME_LENGTH_IS_FOUND_BY_TIP_AND_DIRECTION_NOT_LENGTH',
    hd !== undefined && valueOf(hd.tip) === Math.hypot(40, 40) && valueOf(hd.length.difference) === 0 && valueOf(hd.direction) === 90 && valueOf(hd.origin) === 0 && hd.parent.kind === 'same' && loudRows(turned, ['head']).length === 0,
    `head tip [100, 60] -> [140, 100]: tip ${hd === undefined ? '-' : figureText(hd.tip)}, length difference ${hd === undefined ? '-' : figureText(hd.length.difference)}, direction ${hd === undefined ? '-' : figureText(hd.direction)}`,
    why('hand-derived: the tip moves hypot(40, 40); both lengths are 40; up is atan2(-40, 0) = -90 deg and right 0 deg as drawn, so the direction turns +90 (clockwise on screen)'),
  );

  // ST05 — chest's tip pushed 20 px further up: longer, same direction.
  const longer = structureOf(base(), baseWith('chest', (e) => ({ ...e, tip: [100, 90] })));
  const ch = rowNamed(longer, 'chest');
  say(
    'ST05_A_TIP_PUSHED_ALONG_ITS_BONE_IS_FOUND_BY_TIP_AND_LENGTH_NOT_DIRECTION',
    ch !== undefined && valueOf(ch.tip) === 20 && ch.length.left === 40 && ch.length.right === 60 && valueOf(ch.length.difference) === 20 && valueOf(ch.direction) === 0 && loudRows(longer, ['chest']).length === 0,
    `chest tip [100, 110] -> [100, 90]: tip ${ch === undefined ? '-' : figureText(ch.tip)}, length ${ch?.length.left} -> ${ch?.length.right} (${ch === undefined ? '-' : figureText(ch.length.difference)}), direction ${ch === undefined ? '-' : figureText(ch.direction)}`,
    why('the card\'s fourth row: a changed tip scored 0.0 px; length and direction are separate figures, so a longer bone is not reported as a turned one'),
  );

  // ST06 / ST07 — the same geometry under other names.
  const renamed = baseRenamed({ eye: 'eye_x' });
  const noMap = structureOf(base(), renamed);
  say(
    'ST06_A_RENAMED_BONE_WITH_NO_MAP_IS_UNMAPPED_ON_EACH_SIDE_BY_NAME',
    noMap.rows.length === 6 && rowNamed(noMap, 'eye') === undefined && noMap.unmappedLeft.join(',') === 'eye' && noMap.unmappedRight.join(',') === 'eye_x' && loudRows(noMap).length === 0,
    `eye renamed eye_x: ${noMap.rows.length} pairs; unmapped left ${noMap.unmappedLeft.join(',')}, right ${noMap.unmappedRight.join(',')}`,
    why('the card\'s fifth row: with no map only an equal name pairs, so the bone is listed once on each side, never paired by resemblance'),
  );
  const renamed2 = baseRenamed({ head: 'skull', eye: 'eye_x' });
  const fullMap = { spec: BONEMAP_SPEC, pairs: [['root', 'root'], ['hip', 'hip'], ['chest', 'chest'], ['head', 'skull'], ['eye', 'eye_x'], ['hem0', 'hem0'], ['hem1', 'hem1']] };
  const mapped = structureOf(base(), renamed2, fullMap);
  const me = rowNamed(mapped, 'eye');
  say(
    'ST07_THE_SAME_GEOMETRY_RENAMED_THROUGH_A_MAP_READS_ZERO_AND_PARENTS_PAIR_THROUGH_IT',
    mapped.rows.length === 7 &&
      loudRows(mapped).length === 0 &&
      mapped.unmappedLeft.length + mapped.unmappedRight.length === 0 &&
      me?.right === 'eye_x' &&
      me.parent.kind === 'same' &&
      me.parent.left === 'head' &&
      me.parent.right === 'skull' &&
      mapped.pairing === 'map',
    `head -> skull and eye -> eye_x through the map: ${mapped.rows.length} pairs, loud rows ${loudRows(mapped).join(', ') || 'none'}; eye's parent ${JSON.stringify(me?.parent)}`,
    why('a renamed parent is the same parent through the map, so eye\'s parent row reads same and not different'),
  );

  // ST08 — a control bone inserted between chest and head, as the rig stage inserts <bone>_ctl.
  const inserted = structureOf(base(), withHeadControl());
  const ih = rowNamed(inserted, 'head');
  const flipped = structureOf(withHeadControl(), base());
  const fh = rowNamed(flipped, 'head');
  const elsewhere = withHeadControl();
  (elsewhere.bones as Array<Record<string, unknown>>)[2].parent = 'hip';
  const notBetween = rowNamed(structureOf(base(), elsewhere), 'head');
  const between = (p: ParentVerdict | undefined): string => (p !== undefined && (p.kind === 'inserted-right' || p.kind === 'inserted-left') ? `${p.kind} depth ${p.depth} [${p.between.join(',')}]` : String(p?.kind));
  say(
    'ST08_A_BONE_INSERTED_BETWEEN_IS_THE_ANCESTOR_AT_DEPTH_2_ON_EITHER_SIDE_AND_NOT_UNDER_ANOTHER_PARENT',
    between(ih?.parent) === 'inserted-right depth 2 [head_ctl]' &&
      between(fh?.parent) === 'inserted-left depth 2 [head_ctl]' &&
      inserted.unmappedRight.join(',') === 'head_ctl' &&
      loudRows(inserted, ['head']).length === 0 &&
      ih !== undefined &&
      valueOf(ih.origin) === 0 &&
      notBetween?.parent.kind === 'different',
    `right inserts head_ctl: head ${between(ih?.parent)}; sides swapped: ${between(fh?.parent)}; head_ctl hung from hip instead: ${notBetween?.parent.kind}`,
    why('the rig stage puts a <bone>_ctl between a keyed mesh bone and its parent, so a config against its rig.json must read "the same parent, one bone up", not "different"; the planted case where the first paired ancestor is not chest is different'),
  );

  // ST09 — two keyed control bones on the right only.
  const extra = base();
  (extra.bones as unknown[]).push({ name: 'sway_a', parent: 'hip', at: [100, 200] }, { name: 'sway_b', parent: 'hip', at: [100, 200] });
  (extra.motion as { tracks: unknown[] }).tracks.push({ bone: 'sway_a', prop: 'rotate', amp: 1, period: 4, phase: 0 }, { bone: 'sway_b', prop: 'rotate', amp: 1, period: 4, phase: 0 });
  const ext = structureOf(base(), extra);
  const countLine = structureLines(ext).find((l) => l.startsWith('  controls:')) ?? '';
  say(
    'ST09_EXTRA_CONTROL_BONES_ON_ONE_SIDE_ARE_A_REPORTED_COUNT_NOT_A_FAILURE',
    roleCounts(ext.left).control === 2 && roleCounts(ext.right).control === 4 && ext.missing.length === 0 && ext.unmappedRight.join(',') === 'sway_a,sway_b' && countLine === '  controls: left 2, right 4; targets: left 0, right 0 — the counts differ; reported, not failed' && loudRows(ext).length === 0,
    `"${countLine.trim()}"; unmapped right ${ext.unmappedRight.join(',')}; missing ${ext.missing.length}`,
    why('root and hip parent others (2 controls); sway_a and sway_b bind nothing and are keyed (2 more); how many controls a rig carries is its design, not an error'),
  );

  // ST10 — chest's tip on its origin: length 0, no tip.
  const zero = structureOf(base(), baseWith('chest', (e) => ({ ...e, tip: [100, 150] })));
  const z = rowNamed(zero, 'chest');
  const zSkip = z !== undefined && 'skip' in z.tip ? z.tip.skip : '';
  say(
    'ST10_A_ZERO_LENGTH_BONE_SAYS_SKIP_IN_TIP_LENGTH_AND_DIRECTION_NEVER_0',
    z !== undefined && 'skip' in z.tip && 'skip' in z.direction && 'skip' in z.length.difference && z.length.right === null && zSkip.includes('right: its tip is its origin, [100, 150]: length 0') && valueOf(z.origin) === 0 && loudRows(zero, ['chest']).length === 0,
    `chest tip [100, 110] -> [100, 150] on the right: tip ${z === undefined ? '-' : figureText(z.tip)}, direction ${z === undefined ? '-' : figureText(z.direction)}`,
    why('a bone with no length has no direction; a 0 there would read as "unchanged"'),
  );

  // ST11 / ST12 / ST13 — the stage rule, and its absence.
  const unrelated = structureOf(arm(), armRig(null));
  const geomSkips = unrelated.rows.flatMap((r) => [r.origin, r.tip, r.length.difference, r.direction]).every((f) => 'skip' in f && f.skip.includes(FRAMES_NOT_RELATED));
  say(
    'ST11_FRAMES_NOT_RELATED_SKIP_THE_GEOMETRIC_ROWS_AND_THE_STRUCTURAL_ONES_STILL_RUN',
    unrelated.relation.kind === 'none' && geomSkips && unrelated.rows.map((r) => r.parent.kind).join(',') === 'roots,same,same,same' && roleCounts(unrelated.right).deforms === 2,
    `${unrelated.relation.why}; every origin, tip, length difference and direction SKIP: ${geomSkips}; parents ${unrelated.rows.map((r) => r.parent.kind).join(',')}; right roles ${JSON.stringify(roleCounts(unrelated.right))}`,
    why('a rig with no stage is in its own world; no scale or offset is fitted to it, and the parents and roles need no frame'),
  );
  const staged = structureOf(arm(), armRig());
  const sa = rowNamed(staged, 'arm');
  say(
    'ST12_A_RIG_WITH_A_STAGE_IS_IN_RIG_PX_AND_ITS_CONFIG_READS_ZERO',
    staged.relation.kind === 'shared' && loudRows(staged).length === 0 && staged.rows.filter((r) => valueOf(r.origin) === 0).length === 3 && sa !== undefined && valueOf(sa.tip) === 0 && sa.length.right === 40,
    `stage x -100, y 0, 200x300: origins ${staged.rows.filter((r) => r.left !== 'root').map((r) => `${r.left} ${figureText(r.origin)}`).join(', ')} (root: no position in the config); arm tip ${sa === undefined ? '-' : figureText(sa.tip)}, right length ${sa?.length.right}`,
    why('hand-derived in fixtures/structure.ts: rig px = (wx - stage.x, stage.height - (wy - stage.y)) takes hip (0, 100) to (100, 200), arm (20, 150) to (120, 150), hand (60, 150) to (160, 150), and arm\'s length 40 along +x to (160, 150)'),
  );
  const offX = structureOf(arm(), armRig({ x: -95, y: 0, width: 200, height: 300 }));
  const offY = structureOf(arm(), armRig({ x: -100, y: 7, width: 200, height: 300 }));
  const allAre = (c: StructureComparison, v: number): boolean => c.rows.every((r) => r.left === 'root' || valueOf(r.origin) === v) && valueOf(rowNamed(c, 'arm')?.tip ?? { skip: '' }) === v;
  say(
    'ST13_A_STAGE_MOVED_5_PX_IN_X_OR_7_IN_Y_MOVES_EVERY_ORIGIN_BY_THAT',
    allAre(offX, 5) && allAre(offY, 7),
    `stage x -95: hip, arm, hand ${offX.rows.filter((r) => r.left !== 'root').map((r) => figureText(r.origin)).join(', ')}; stage y 7: ${offY.rows.filter((r) => r.left !== 'root').map((r) => figureText(r.origin)).join(', ')}`,
    why('the planted half of ST12: the rule reads the stage box, both coordinates, so a rule that ignored stage.x (rigc\'s own crop-point placement reads none) or stage.y would show here'),
  );

  // ST14 — a frame the map declares.
  const scaled = arm();
  const s2 = (p: number[]): number[] => [2 * p[0] + 10, 2 * p[1] + 20];
  scaled.bones = (scaled.bones as Array<{ at: number[]; tip?: number[] }>).map((b) => ({ ...b, at: s2(b.at), ...(b.tip === undefined ? {} : { tip: s2(b.tip) }) }));
  const declared = structureOf(arm(), scaled, { spec: BONEMAP_SPEC, frame: { scale: 2, offset: [10, 20] } });
  const undeclared = structureOf(arm(), scaled);
  const da = rowNamed(declared, 'arm');
  say(
    'ST14_A_FRAME_THE_MAP_DECLARES_IS_THE_RELATION_AND_WITHOUT_IT_THE_DISTANCES_ARE_RAW',
    declared.relation.kind === 'declared' && loudRows(declared).length === 0 && da?.length.right === 80 && valueOf(da.length.difference) === 0 && valueOf(rowNamed(undeclared, 'hip')?.origin ?? { skip: '' }) === Math.hypot(110, 220),
    `right = 2 * left + [10, 20], declared: loud rows ${loudRows(declared).join(', ') || 'none'}, arm length 40 -> ${da?.length.right}, difference ${da === undefined ? '-' : figureText(da.length.difference)}; undeclared, hip ${figureText(rowNamed(undeclared, 'hip')?.origin ?? { skip: 'no row' })}`,
    why('the author\'s numbers, not a fit: hip [100, 200] lands at [210, 420]; with no declaration both are rig px and hip reads hypot(110, 220)'),
  );

  // ST15 — required bones.
  const req = structureOf(base(), base(), { spec: BONEMAP_SPEC, required: ['hip', 'eye', 'wing'] });
  const reqOk = structureOf(base(), base(), { spec: BONEMAP_SPEC, required: ['hip', 'eye'] });
  const unpaired = structureOf(base(), base(), { spec: BONEMAP_SPEC, pairs: ['root', 'hip', 'chest', 'head', 'hem0', 'hem1'].map((n) => [n, n]), required: ['eye'] });
  const goneRight = structureOf(base(), baseRenamed({ eye: 'eye_x' }), { spec: BONEMAP_SPEC, required: ['eye'] });
  const missText = (c: StructureComparison): string => c.missing.map((m) => `${m.bone}: ${m.why}`).join('; ');
  const probs = requiredProblems(req, 'map.json');
  say(
    'ST15_A_REQUIRED_BONE_MISSING_THROUGH_THE_MAP_IS_NAMED_AND_ONE_PRESENT_IS_NOT',
    reqOk.missing.length === 0 &&
      req.missing.length === 1 &&
      req.missing[0].bone === 'wing' &&
      req.missing[0].why.includes('not a bone of the left') &&
      unpaired.missing.length === 1 &&
      unpaired.missing[0].why.includes('pairs it with nothing') &&
      goneRight.missing.length === 1 &&
      goneRight.missing[0].why.includes('not a bone of the right') &&
      probs.length === 1 &&
      probs[0].code === 'STRUCTURE_REQUIRED_PRESENT' &&
      probs[0].object === 'bone "wing"',
    `[hip, eye] -> ${reqOk.missing.length} missing; [hip, eye, wing] -> ${missText(req)}; eye in no pair -> ${missText(unpaired)}; eye renamed on the right, no pairs -> ${missText(goneRight)}`,
    why('a required joint is named when it is missing, never averaged away — the one row that fails'),
  );

  // ST16 — the map loader names every problem in one throw.
  const badMap = {
    spec: 'spine-parts-bonemap/2',
    pair: [],
    pairs: [['eye_x', 'eye_x'], ['nothing', 'eye'], ['hip', 'hip'], ['hip', 'chest'], 'x'],
    frame: { scale: 0 },
  };
  const left = skelOf(base());
  const right = skelOf(baseRenamed({ eye: 'eye_x' }));
  const mapErr = refusals(() => parseBoneMap(badMap, 'map', left, right));
  const wantMap = [
    'STRUCTURE_MAP_KEY_KNOWN map pair',
    'STRUCTURE_MAP_FIELD map spec',
    'STRUCTURE_MAP_RESOLVES map pairs[0][0]',
    'STRUCTURE_MAP_RESOLVES map pairs[1][0]',
    'STRUCTURE_MAP_RESOLVES map pairs[1][1]',
    'STRUCTURE_MAP_ONE_TO_ONE map pairs[3][0]',
    'STRUCTURE_MAP_FIELD map pairs[4]',
    'STRUCTURE_MAP_FIELD map frame.scale',
    'STRUCTURE_MAP_FIELD map frame.offset',
  ];
  const got = mapErr?.problems.map((p) => `${p.code} ${p.object}`) ?? [];
  const detailOf = (o: string): string => mapErr?.problems.find((p) => p.object === o)?.detail ?? '';
  const goodMap = refusals(() => parseBoneMap(fullMap, 'map', left, skelOf(renamed2)));
  say(
    'ST16_THE_MAP_LOADER_REFUSES_EVERY_PROBLEM_AT_ONCE_EACH_BY_NAME',
    got.join('|') === wantMap.join('|') && detailOf('map pairs[0][0]').includes('it is a bone of the right side') && detailOf('map pairs[1][0]').includes('not a bone of either side') && goodMap === null,
    `${got.length} problem(s): ${got.join('; ')}; a valid map -> ${codes(goodMap)}`,
    why('a name on neither side is refused by name, one on the wrong side says which side it is on, and no name pairs twice; the frame has no default scale or offset'),
  );

  // ST17 — roles off a config: every rule, once.
  const roleCfg = base();
  (roleCfg.bones as unknown[]).push({ name: 'spare', parent: 'head', at: [110, 80] }, { name: 'sway', parent: 'hip', at: [100, 200] }, { name: 'lash', parent: 'head', at: [90, 75] });
  roleCfg.regions = { face: 'head', iris: 'eye', lid: 'eye' };
  roleCfg.motion = {
    duration: 4,
    tracks: [{ chain: 'hem', amps: [1, 2], period: 2, phase: 0, lag: 0.1 }, { bone: 'sway', prop: 'rotate', amp: 1, period: 4, phase: 0 }],
    blink: { t: 1, eyes: ['eye'], squash: 0.1, still: { lid: { row: 70, bone: 'lash' } } },
  };
  const cfgRoles = skelOf(roleCfg).roles;
  const roleList = (m: Map<string, RoleOf>): string => [...m].map(([n, r]) => `${n}=${r.role}`).join(',');
  const wantCfgRoles = 'root=control,hip=control,chest=deforms,head=deforms,eye=deforms,hem0=deforms,hem1=deforms,spare=unclassified,sway=control,lash=deforms';
  say(
    'ST17_ROLES_OFF_A_CONFIG_SEGMENT_REGION_STILL_KEYED_PARENT_AND_UNCLASSIFIED',
    roleList(cfgRoles) === wantCfgRoles && cfgRoles.get('spare')?.why === 'binds nothing, is keyed by nothing and parents nothing' && cfgRoles.get('sway')?.why === 'binds nothing; keyed by motion.tracks[1]' && cfgRoles.get('lash')?.why === 'bound by motion.blink.still.lid',
    roleList(cfgRoles),
    why('chest is an explicit segment, hem0/hem1 a chain segment, head and eye regions, lash a blink.still piece; sway is keyed, root and hip parent; spare does none of these and the spec does not say what it is for'),
  );

  // ST18 — roles off a rig spec, and what a rig with an unread binding cannot settle.
  const rigRoleMap = skelOf(roleRig()).roles;
  const linked = roleRig();
  (linked.skins as { default: Record<string, unknown> }).default.flat = { flat: { type: 'linkedmesh', source: 'cloth', slot: 'cloth' } };
  const linkedRoles = skelOf(linked).roles;
  say(
    'ST18_ROLES_OFF_A_RIG_TARGETS_WEIGHTS_REGIONS_AND_AN_UNREAD_BINDING_LEAVES_THE_REST_UNCLASSIFIED',
    roleList(rigRoleMap) === 'root=control,grp=control,w1=deforms,w2=deforms,aim=target,src=target,rb=deforms,ub=deforms,leaf=unclassified' &&
      (rigRoleMap.get('leaf')?.why.includes('a rig.json carries no keys') ?? false) &&
      roleList(linkedRoles) === 'root=unclassified,grp=unclassified,w1=deforms,w2=deforms,aim=target,src=target,rb=deforms,ub=unclassified,leaf=unclassified' &&
      (linkedRoles.get('ub')?.why.includes('linked mesh') ?? false),
    `${roleList(rigRoleMap)} | with a linked mesh: ${roleList(linkedRoles)}`,
    why('an ik target and a transform source (4.2\'s target) are targets; w1, which the ik bends, is bound by weights and stays deforms; a linked mesh\'s bones are not read here, so a bone that binds nothing read cannot be called a control'),
  );

  // ST19 — the name says one thing, the spec another; the spec wins.
  const liars = skelOf(baseRenamed({ eye: 'eye_ctl', hip: 'mesh', chest: 'target' })).roles;
  say(
    'ST19_A_ROLE_IS_NEVER_READ_OFF_A_NAME',
    liars.get('eye_ctl')?.role === 'deforms' && liars.get('mesh')?.role === 'control' && liars.get('target')?.role === 'deforms',
    `eye_ctl ${liars.get('eye_ctl')?.role}, mesh ${liars.get('mesh')?.role}, target ${liars.get('target')?.role}`,
    why('a "_ctl" suffix is how this package names a control, not how the spec says it is one'),
  );

  // ST20 — form by what the file states.
  const forms = [skelOf(base()).form, readSkeleton(minimalConfig(), 'proposal.json').form, readSkeleton(armRig(), 'config.json').form].join(',');
  const noForm = refusals(() => readSkeleton({ meshes: {} }, 'x.json'));
  const otherSpec = refusals(() => readSkeleton({ spec: BONEMAP_SPEC }, 'x.json'));
  const badCfg = minimalConfig();
  (badCfg.bones as Array<Record<string, unknown>>)[1].parent = 'nobody';
  const cfgErr = refusals(() => readSkeleton(badCfg, 'c.json'));
  const badProp = base();
  (badProp.bones as Array<Record<string, unknown>>)[1].parent = 'nobody';
  const propErr = refusals(() => readSkeleton(badProp, 'p.json'));
  say(
    'ST20_THE_FORM_IS_READ_OFF_WHAT_THE_FILE_STATES_AND_ITS_LOADER_REFUSES_BY_NAME',
    forms === 'proposal,config,rig' &&
      codes(noForm) === 'STRUCTURE_FORM x.json' &&
      codes(otherSpec) === 'STRUCTURE_FORM x.json spec' &&
      codes(cfgErr) === 'CONFIG_NAME_RESOLVES c.json config.bones[1].parent' &&
      codes(propErr) === 'CONFIG_NAME_RESOLVES p.json proposal.bones[1].parent',
    `forms ${forms} (the fixtures handed with the other forms' file names); no form -> ${codes(noForm)}; a bone map handed as a skeleton -> ${codes(otherSpec)}; a bad parent -> ${codes(cfgErr)} / ${codes(propErr)}`,
    why('a file is a rig.json because it says rigc-rig/1, a config because it has a key, a proposal because it has bones and neither; its name is never read'),
  );

  // ST31 — issue #372: a proposal `propose --keypoints --cloth` wrote carries `limbs` and `constraints`; it reads as a
  // proposal under the loader's rules for both, and a limb or a constraint on a bone it does not declare, or a key no
  // proposal has, is still named. Read on wind's tracked proposal.json too, which is such a file.
  const clothProp = { ...base(), constraints: [{ type: 'physics', name: 'eye_physics', bone: 'eye', rotate: 1 }] };
  const clothForm = refusals(() => readSkeleton(clothProp, 'p.json'));
  const clothRead = clothForm === null ? readSkeleton(clothProp, 'p.json').form : 'refused';
  const strayCons = refusals(() => readSkeleton({ ...base(), constraints: [{ type: 'physics', name: 'wing_physics', bone: 'wing', rotate: 1 }] }, 'p.json'));
  const strayLimb = refusals(() => readSkeleton({ ...base(), limbs: { arm: { segments: [{ part: 'upper', from: 'sleeve', bone: 'wing' }, { part: 'lower', from: 'sleeve', bone: 'eye', joint: 'elbow' }] } } }, 'p.json'));
  const strayKey = refusals(() => readSkeleton({ ...base(), drape: 1 }, 'p.json'));
  const input31 = validationInput(ROOT);
  if (input31 === null) { validationHole('structure sample'); return bad(); }
  const windPath = join(input31, 'expected', 'authoring', 'proposal.json');
  const windRaw = readJsonAt(windPath) as Record<string, unknown>;
  const windErr = refusals(() => readSkeleton(windRaw, 'wind/proposal.json'));
  const windHas = ['limbs', 'constraints'].filter((k) => windRaw[k] !== undefined);
  say(
    'ST31_A_PROPOSAL_WITH_LIMBS_AND_THE_CLOTH_RECIPE_S_CONSTRAINTS_READS_AS_A_PROPOSAL_AND_A_BAD_ONE_IS_NAMED',
    clothForm === null &&
      clothRead === 'proposal' &&
      codes(strayCons) === 'CONFIG_NAME_RESOLVES p.json proposal.constraints[0].bone' &&
      (strayLimb?.problems.some((q) => q.code === 'CONFIG_NAME_RESOLVES' && q.object === 'p.json proposal.limbs.arm.segments[0].bone') ?? false) &&
      codes(strayKey) === 'CONFIG_KEY_KNOWN p.json proposal.drape' &&
      windErr === null &&
      windHas.length === 2,
    `a proposal with one physics constraint on "eye" -> ${clothForm === null ? `reads, form ${clothRead}` : codes(clothForm)}; wind's tracked proposal (holding ${windHas.join(' and ') || 'neither'}) -> ${windErr === null ? 'reads' : codes(windErr)}; planted: the constraint on "wing", which it does not declare -> ${codes(strayCons)}; a limb on "wing" -> ${codes(strayLimb)}; a key no proposal has -> ${codes(strayKey)}`,
    "issue #372: wind's tracked proposal.json is what `propose --keypoints --cloth` wrote, limbs (issue #349) and constraints (issue #364) included, and this suite's ST25 reads it beside the config; before #372 the proposal reader took only bones, meshes, regions, motion and notes, so the file propose wrote was refused by the comparison that reads it",
  );

  // ST21 — a rig spec rigc refuses, and names a rig resolves to nothing.
  const noName = armRig();
  delete noName.name;
  const rigcErr = refusals(() => readSkeleton(noName, 'r.json'));
  const ghost = roleRig();
  (ghost.constraints as Array<Record<string, unknown>>)[0].target = 'nobody';
  const cloth = (ghost.skins as { default: { cloth: { cloth: { weights: Array<Array<{ bone: string }>> } } } }).default.cloth.cloth;
  cloth.weights[1][0].bone = 'ghost';
  const ghostErr = refusals(() => readSkeleton(ghost, 'r.json'));
  say(
    'ST21_A_RIG_RIGC_REFUSES_IS_QUOTED_AND_EVERY_UNRESOLVED_NAME_IS_REFUSED_AT_ONCE',
    codes(rigcErr) === 'STRUCTURE_RIG_SPEC r.json' &&
      (rigcErr?.problems[0].detail.includes('"name"') ?? false) &&
      codes(ghostErr) === 'STRUCTURE_NAME_RESOLVES r.json ik constraint "reach".target; STRUCTURE_NAME_RESOLVES r.json skin "default" slot "cloth" attachment "cloth".weights[1][0].bone',
    `no name -> ${rigcErr?.problems[0].detail ?? 'nothing'}; an ik target and a weight naming no bone -> ${codes(ghostErr)}`,
    why('rigc\'s reader is the one that knows a rig spec, so its refusal is quoted rather than rewritten; the names this module reads are resolved by it and refused by name, all in one throw'),
  );

  // ST22 — names that resemble each other are not paired.
  const look = structureOf(baseRenamed({ eye: 'eye_l' }), baseRenamed({ eye: 'eye_L' }));
  say(
    'ST22_NOTHING_PAIRS_BY_RESEMBLANCE',
    rowNamed(look, 'eye_l') === undefined && look.unmappedLeft.join(',') === 'eye_l' && look.unmappedRight.join(',') === 'eye_L',
    `eye_l against eye_L: unmapped left ${look.unmappedLeft.join(',')}, right ${look.unmappedRight.join(',')}`,
    why('a near name is a guess; the map is how two names are said to be one bone'),
  );

  // ST23 — a rig bone placed by a cut manifest has no position here.
  const fromRig = armRig();
  (fromRig.bones as unknown[])[2] = { name: 'arm', parent: 'hip', length: 40, from: { anchor: 'shoulder' } };
  const fr = structureOf(arm(), fromRig);
  const frArm = rowNamed(fr, 'arm');
  const frHand = rowNamed(fr, 'hand');
  say(
    'ST23_A_RIG_BONE_PLACED_FROM_A_CUT_MANIFEST_AND_ITS_CHILDREN_SAY_SKIP',
    frArm !== undefined && 'skip' in frArm.origin && frArm.origin.skip.includes('cut manifest') && frHand !== undefined && 'skip' in frHand.origin && frHand.origin.skip.includes('sits under "arm"') && valueOf(rowNamed(fr, 'hip')?.origin ?? { skip: '' }) === 0,
    `arm ${figureText(frArm?.origin ?? { skip: 'no row' })}; hand ${figureText(frHand?.origin ?? { skip: 'no row' })}`,
    why('bone.from reads a manifest this command does not; x, y = 0 would be a position nobody wrote'),
  );

  // ST24 — two configs at different rig scales are not one frame.
  const half = minimalConfig();
  const full = minimalConfig();
  (full.assemble as Record<string, unknown>).rig_scale = 1;
  const scales = structureOf(half, full);
  const scalesSame = structureOf(half, minimalConfig());
  say(
    'ST24_TWO_CONFIGS_AT_DIFFERENT_RIG_SCALES_ARE_NOT_RELATED',
    scales.relation.kind === 'none' && scales.relation.why.includes('rig_scale 0.5 and 1') && scalesSame.relation.kind === 'shared' && loudRows(scalesSame).length === 0,
    `rig_scale 0.5 against 1: ${scales.relation.why}; against 0.5: ${scalesSame.relation.kind}`,
    why('a rig pixel at 0.5 source px per pixel is not one at 1, so the distances would be in two units'),
  );

  // #1113: each original comparison condition has a sample positive and a defect.
  const input25 = validationInput(ROOT);
  if (input25 === null) { validationHole('structure sample'); return bad(); }
  const metadata25 = validationMetadataReadings(input25);
  const names25 = ['stageOrigins', 'proposalIdentity', 'declaredMove', 'declaredDrift', 'authoredPhysics'] as const;
  say('ST25_SAMPLE_CONFIG_AND_GATED_RIG_AND_PROPOSAL_KEEP_EVERY_DECLARED_RELATION',
    names25.every(name => metadata25[name].ok && metadata25[name].defectRefused),
    names25.map(name => `${name}: ${metadata25[name].detail}`).join('; '),
    'controls-only stage parent insertion, origins, proposal identity, every moved link and note, declared drift, physics-owned extra bone; each paired with a defect');

  // ST26 — the printout and its determinism.
  const lines = structureLines(moved);
  const again = structureLines(structureOf(base(), baseWith('eye', (e) => ({ ...e, at: [100, 80] }))));
  const wantEye = '  eye: origin 10.000 px · parent same: head · tip, length, direction SKIP (left: states no tip; right: states no tip)';
  say(
    'ST26_THE_PRINTOUT_STATES_EACH_FIGURE_AND_THE_SAME_INPUT_PRINTS_THE_SAME_LINES',
    lines.includes(wantEye) && lines.join('\n') === again.join('\n') && lines.includes('  origin: 6 measured, max 10.000 px (eye), 1 SKIP'),
    `${lines.find((l) => l.startsWith('  eye:'))?.trim()} | ${lines.find((l) => l.startsWith('  origin:'))?.trim()}`,
    why('the messages are the UI: each pair is one line naming every figure or the SKIP and its reason'),
  );

  // ST27 — the gap the card names, on propose's compare(): it reads origins only.
  const bonesOf = (raw: Record<string, unknown>): BoneEntry[] => raw.bones as BoneEntry[];
  const blindParent = compare(bonesOf(base()), bonesOf(baseWith('eye', (e) => ({ ...e, parent: 'chest' }))));
  const blindTip = compare(bonesOf(base()), bonesOf(baseWith('head', (e) => ({ ...e, tip: [140, 100] }))));
  const blindName = compare(bonesOf(base()), bonesOf(renamed));
  say(
    'ST27_PROPOSE_COMPARE_STAYS_A_DISTANCE_TABLE_AND_THE_STRUCTURE_ROWS_FIND_WHAT_IT_CANNOT',
    blindParent.rows.every(([, v]) => v === 0) &&
      blindTip.rows.every(([, v]) => v === 0) &&
      blindName.onlyConfig.join(',') === 'eye_x' &&
      blindName.onlyProposal.join(',') === 'eye' &&
      rp?.parent.kind === 'different' &&
      valueOf(hd?.direction ?? { skip: '' }) === 90 &&
      compareLines(blindParent).join('\n') === compareLines(compare(bonesOf(base()), bonesOf(base()))).join('\n'),
    `compare(): parent changed -> max ${Math.max(...blindParent.rows.map(([, v]) => v))} px, tip turned -> max ${Math.max(...blindTip.rows.map(([, v]) => v))} px, renamed -> only in config ${blindName.onlyConfig.join(',')}, only in proposal ${blindName.onlyProposal.join(',')}; its printout for the re-parented pair is the unchanged pair's, line for line`,
    why('the card\'s table, kept true: compare() is untouched and still scores these 0, which is why the structure rows exist beside it'),
  );
  runConstraintRoleCases(say, { buildRig, constraintRender, readPartSet, temp, writeProposeFixture });
  return bad();
}
