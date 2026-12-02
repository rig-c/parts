import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type PoseName, POSES } from '../../fixtures/poses.ts';
import { PROPOSE_PARTS, type ProposeFixturePart, type writeProposeFixture as originalWriteProposeFixture } from '../../fixtures/propose.ts';
import type { KeypointJson } from '../../selftest.ts';
import type { BoneEntry, SkeletonSections } from '../../src/config.ts';
import {
  BASIS_SPEC,
  basisFile,
  checkBasis,
  coverageLines,
  legChainChoice,
  legChainChoiceLine,
  serializeBasis,
} from '../../src/diagnostics.ts';
import { PartsError } from '../../src/errors.ts';
import type { RigJoints } from '../../src/keypoints.ts';
import {
  BASIS_KINDS,
  basisLines,
  type BoneBasis,
  type BoneCoverage,
  coverageOutcome,
  expand,
  lint,
  PartSet,
  type Placement,
  type Proposal,
  type ProposalBasis,
  proposeWithBasis,
  type readPartSet as originalReadPartSet,
} from '../../src/propose.ts';
import { configRoles } from '../../src/structure.ts';
import { counter, section } from '../support.ts';

type DiagnosticsSuiteDependencies = {
  ROOT: string;
  basisMismatch: (records: readonly BoneBasis[], want: Record<string, [string, string]>) => string[];
  codes: (error: PartsError | null) => string;
  placementRow: (placement: Placement | null) => string;
  poseJoints: (name: PoseName, edit?: (keypoints: KeypointJson) => void) => RigJoints;
  proposalConfig: (parts: readonly ProposeFixturePart[], proposal: Proposal) => Record<string, unknown>;
  readPartSet: typeof originalReadPartSet;
  refusals: (run: () => unknown) => PartsError | null;
  runCli: (args: string[]) => { status: number; out: string };
  temp: (label: string) => string;
  writeProposeFixture: typeof originalWriteProposeFixture;
};

// ---------------------------------------------------------------------------
// diagnostics: what propose looked at, said (issue #86)
// ---------------------------------------------------------------------------

/** A coverage record as one comparable string: outcome, role, the checks that read it, the LINT count, the reasons. */
function coverageRow(c: BoneCoverage): string {
  return `${c.bone} ${coverageOutcome(c)} [${c.role?.role ?? 'not read'}] read=${c.read.join('|')} lint=${c.lint} why=${c.why.join(' | ')}`;
}

/** The lines of src/ (but structure.ts) that assign a bone role as a literal: a second role derivation. */
function roleAssignments(files: ReadonlyArray<readonly [string, string]>): string[] {
  const out: string[] = [];
  for (const [f, t] of files) {
    if (f === 'src/structure.ts') continue;
    t.split('\n').forEach((l, i) => {
      if (/role:\s*'(target|deforms|control|unclassified)'/.test(l)) out.push(`${f}:${i + 1}`);
    });
  }
  return out;
}

/** Every key path of a JSON value, in its key order, with array indices dropped: the shape a reader walks. */
function keyOrder(v: unknown, at = ''): string[] {
  if (Array.isArray(v)) return v.length === 0 ? [] : keyOrder(v[0], `${at}[]`);
  if (typeof v !== 'object' || v === null) return [];
  return Object.entries(v).flatMap(([k, x]) => [`${at}.${k}`, ...keyOrder(x, `${at}.${k}`)]);
}

/** The keys named "confidence" or "score" anywhere in a JSON value, with their path. */
function scoreKeys(v: unknown, at = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => scoreKeys(x, `${at}[${i}]`));
  if (typeof v !== 'object' || v === null) return [];
  return Object.entries(v).flatMap(([k, x]) => [...(k === 'confidence' || k === 'score' ? [`${at}.${k}`] : []), ...scoreKeys(x, `${at}.${k}`)]);
}

function runDiagnosticsSuite(
  {
    ROOT,
    basisMismatch,
    codes,
    placementRow,
    poseJoints,
    proposalConfig,
    readPartSet,
    refusals,
    runCli,
    temp,
    writeProposeFixture,
  }: DiagnosticsSuiteDependencies,
): number {
  section('diagnostics: what propose read, per bone, and what each bone rests on (issue #86)');
  const { say, bad } = counter();
  const dir = temp('diagnostics');
  try {
    writeProposeFixture(dir);
    const P = readPartSet(dir);
    const { proposal: prop, basis } = proposeWithBasis(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const spec = proposalConfig(PROPOSE_PARTS, prop) as unknown as SkeletonSections & { key: string };

    // ---- coverage on the hand-built figure (fixtures/propose.ts: face, skirt, two sleeves; PR01 derives every bone).
    // By definition: hip and chest are single bones, so the two screen torso rules read them (chest-not-between and the
    // rest run only with joints); every link of the five chains is named by its mesh's string segment, whose part exists,
    // so off-art reads it; neck binds nothing and motion.tracks[3] keys it -> control; head binds the face region only.
    const cov = lint(P, spec).coverage;
    const off = (m: string): string => `off-art on mesh '${m}'`;
    // Issue #314: the three skirt chains share the skirt's lattice and are keyed, so each pair is read by the squeeze
    // check (in pair order: r with c, r with l, c with l) after off-art; the sleeves are one chain to a mesh.
    const sq = (m: string, others: readonly string[]): string => others.map((o) => `|squeeze with ${o} on mesh '${m}'`).join('');
    const links = (c: string, m: string, others: readonly string[] = []): string[] => [0, 1, 2].map((k) => `${c}${k} checked, clean [deforms] read=${off(m)}${sq(m, others)} lint=0 why=`);
    const wantCov = [
      'hip checked, clean [deforms] read=hip-not-below-chest|hip-too-high lint=0 why=',
      // Issue #347: the sleeves draft no chest stub, and nothing else on this figure is weighted to chest (the skirt hangs
      // from the hip since #262), so chest binds nothing: a control the breath keys, still read by the torso rule.
      'chest checked, clean [control] read=hip-not-below-chest lint=0 why=',
      'neck not checked [control] read= lint=0 why=its role is control (binds nothing; keyed by motion.tracks[3]): it binds nothing, so there is no art to hold it to, and a control may sit off the art by design',
      "head not checked [deforms] read= lint=0 why=bound rigidly by regions.face: no check reads a region's bone",
      ...links('sleeve_r', 'sleeve_a'),
      ...links('sleeve_l', 'sleeve_b'),
      ...links('skirt_r', 'skirt', ['skirt_c', 'skirt_l']),
      ...links('skirt_c', 'skirt', ['skirt_r', 'skirt_l']),
      ...links('skirt_l', 'skirt', ['skirt_r', 'skirt_c']),
    ];
    const gotCov = cov.map(coverageRow);
    const wrongCov = wantCov.filter((w, i) => gotCov[i] !== w).map((w) => `${w.split(' ')[0]}: ${gotCov.find((g) => g.startsWith(`${w.split(' ')[0]} `)) ?? 'absent'}`);
    // The planted spec: PR03's, skirt_c moved to x 190, off the skirt (60..139 dilated to 45..154).
    const moved = { ...spec, bones: prop.bones.map((b) => ('chain' in b && b.chain === 'skirt_c' ? { ...b, points: b.points.map((q): [number, number] => [190, q[1]]) } : b)) };
    const movedLines = coverageLines(lint(P, moved).coverage);
    const summary = coverageLines(cov).at(-1);
    say(
      'DG01_COVERAGE_ON_THE_HAND_BUILT_FIGURE_IS_THE_HAND_DERIVED_TABLE_AND_A_LINK_OFF_THE_ART_IS_CHECKED_WITH_A_LINT_LINE',
      gotCov.length === wantCov.length &&
        wrongCov.length === 0 &&
        summary === 'coverage: 19 bone(s) — 17 checked and clean, 0 checked with a LINT line, 2 not checked; roles 0 target, 17 deforms, 2 control, 0 unclassified' &&
        movedLines.includes("coverage skirt_c1 [deforms]: checked, LINT — read by off-art on mesh 'skirt', squeeze with skirt_r on mesh 'skirt', squeeze with skirt_l on mesh 'skirt'; named by 1 LINT line(s)") &&
        movedLines.at(-1) === 'coverage: 19 bone(s) — 14 checked and clean, 3 checked with a LINT line, 2 not checked; roles 0 target, 17 deforms, 2 control, 0 unclassified',
      `${gotCov.length} record(s) (want ${wantCov.length}); ${wrongCov.length === 0 ? 'every one as derived' : `NOT as derived: ${wrongCov.join(' || ')}`}; ${summary}; planted skirt_c at x 190: ${movedLines.at(-1)}`,
      'the card: "checked, clean" and "not checked" are different lines and the summary counts both — 4 single bones and 5 three-link chains are 19 bones, 15 links and hip and chest read, neck and head not; the planted control moves three links off the art, and they turn from clean to LINT without leaving the checked count',
    );

    // ---- a single bone named as a segment, and an explicit segment: not read, and said. `tail` (on hip, at 100,200,
    // inside the skirt) is named by the skirt mesh both ways. Planted: `tail` as a one-link chain is read by off-art.
    const tailSpec = (asChain: boolean): SkeletonSections => ({
      ...spec,
      bones: [...prop.bones, asChain ? { chain: 'tail', parent: 'hip', points: [[100, 200]], tip: [100, 240] } : { name: 'tail', parent: 'hip', at: [100, 200] }],
      meshes: { ...spec.meshes, skirt: { ...spec.meshes.skirt, segments: [...spec.meshes.skirt.segments, 'tail', ['tail', [100, 190], [100, 230]]] } },
    });
    const single = lint(P, tailSpec(false)).coverage.find((c) => c.bone === 'tail');
    const asChain = lint(P, tailSpec(true)).coverage.find((c) => c.bone === 'tail0');
    // Issue #262: the skirt (art from y 150, under chest) drafts no chest segment, so its segments are the hip line
    // and three chains, [0..3], and the two planted ones land at [4] and [5].
    const wantSingle = [
      'named as a single bone by meshes.skirt.segments[4]: a single bone has no links, and the off-art check reads only the links <segment><digits> of a chain',
      'bound by the explicit [bone, from, to] segment meshes.skirt.segments[5]: a segment is a line, not an origin, and the off-art check reads origins',
    ];
    say(
      'DG02_A_SINGLE_BONE_NAMED_AS_A_SEGMENT_AND_AN_EXPLICIT_SEGMENT_ARE_NOT_CHECKED_AND_SAY_WHICH_SEGMENT',
      single !== undefined && coverageOutcome(single) === 'not checked' && single.role?.role === 'deforms' && single.why.join('\n') === wantSingle.join('\n') && asChain !== undefined && coverageRow(asChain) === "tail0 checked, clean [deforms] read=off-art on mesh 'skirt' lint=0 why=",
      `tail: ${single === undefined ? 'absent' : coverageRow(single)}; planted as a chain: ${asChain === undefined ? 'absent' : coverageRow(asChain)}`,
      'the off-art check reads the links <segment><digits> of a string segment, so a single bone has none and an explicit segment is a line; neither is read, and before issue #86 neither was said',
    );

    // ---- roles: neck is a control; `spare` (on head, binding, keyed and parenting nothing) is unclassified by structure.ts'
    // own reason. Planted: the face region bound to `spare` makes it a deforming bone, and the role reason goes.
    const spareSpec = (bound: boolean): SkeletonSections => ({ ...spec, bones: [...prop.bones, { name: 'spare', parent: 'head', at: [100, 20] }], regions: bound ? { face: 'spare' } : spec.regions });
    const spare = lint(P, spareSpec(false)).coverage.find((c) => c.bone === 'spare');
    const spareBound = lint(P, spareSpec(true)).coverage.find((c) => c.bone === 'spare');
    // Handed bones and meshes alone (as PR03 hands it), lint has nothing to read a role off, and says so rather than guess one.
    const bare = lint(P, { bones: prop.bones, meshes: prop.meshes }).coverage.find((c) => c.bone === 'neck');
    say(
      'DG03_A_CONTROL_AND_AN_UNCLASSIFIED_BONE_ARE_NOT_CHECKED_BY_THEIR_ROLE_AND_A_BOUND_ONE_BY_WHAT_BINDS_IT',
      spare !== undefined &&
        spare.why.join('\n') === 'its role is unclassified (binds nothing, is keyed by nothing and parents nothing): it binds nothing, so there is no art to hold it to' &&
        spareBound !== undefined &&
        spareBound.role?.role === 'deforms' &&
        spareBound.why.join('\n') === "bound rigidly by regions.face: no check reads a region's bone" &&
        gotCov[2] === wantCov[2] &&
        bare !== undefined &&
        bare.role === null &&
        bare.why[0] === 'its role is not read: the spec handed to lint carries no regions and motion',
      `spare: ${spare === undefined ? 'absent' : coverageRow(spare)}; planted (regions.face -> spare): ${spareBound === undefined ? 'absent' : coverageRow(spareBound)}; neck with no regions or motion handed: ${bare === undefined ? 'absent' : coverageRow(bare)}`,
      'a control or a target binds nothing, so it may sit off the art by design and is never a finding; the reason is its role, as structure.ts derives it from what the spec states',
    );

    // ---- the roles are structure.ts's, imported. Every record's role is configRoles' for its bone, on the hand-built
    // figure and on the seated proposal with joints; and no file under src/ but structure.ts assigns a role literal.
    const SE = join(dir, 'seated');
    writeProposeFixture(SE, POSES.seated.parts, POSES.seated.rig);
    const Pse = readPartSet(SE);
    const se = proposeWithBasis(Pse, poseJoints('seated'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const seSpec = proposalConfig(POSES.seated.parts, se) as unknown as SkeletonSections;
    const roleDiff = (s: SkeletonSections, PP: PartSet): string[] => {
      const roles = configRoles(s);
      return lint(PP, s).coverage.filter((c) => JSON.stringify(c.role) !== JSON.stringify(roles.get(c.bone))).map((c) => c.bone);
    };
    const srcFiles = readdirSync(join(ROOT, 'src'))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => [`src/${f}`, readFileSync(join(ROOT, 'src', f), 'utf8')] as const);
    const planted = roleAssignments([...srcFiles, ['src/planted.ts', "  out.set(n, { role: 'control', why: 'parents something' });"]]);
    say(
      'DG04_THE_ROLES_ARE_STRUCTURE_TS_CONFIGROLES_AND_NOT_DERIVED_A_SECOND_TIME',
      roleDiff(spec, P).length === 0 && roleDiff(seSpec, Pse).length === 0 && roleAssignments(srcFiles).length === 0 && planted.join(',') === 'src/planted.ts:1',
      `bones whose role is not configRoles': hand-built [${roleDiff(spec, P).join(', ')}], seated with joints [${roleDiff(seSpec, Pse).join(', ')}]; role literals assigned outside structure.ts: [${roleAssignments(srcFiles).join(', ')}]; planted file: [${planted.join(', ')}]`,
      'the card asks for roles as the structural comparison derives them: one derivation, imported, so a rule changed in one place cannot leave lint reading another',
    );

    // ---- a mesh that names no part: its chain's links are not checked, and say which segment and mesh. Planted: the
    // skirt mesh renamed `kilt`.
    const kiltSpec: SkeletonSections = { ...spec, meshes: Object.fromEntries(Object.entries(spec.meshes).map(([k, v]) => [k === 'skirt' ? 'kilt' : k, v])) };
    const kilt = lint(P, kiltSpec);
    const kiltC1 = kilt.coverage.find((c) => c.bone === 'skirt_c1');
    say(
      'DG05_A_MESH_NAMING_NO_PART_LEAVES_ITS_CHAIN_NOT_CHECKED_AND_NAMES_THE_SEGMENT',
      kilt.unknownMeshes.join(',') === 'kilt' &&
        kiltC1 !== undefined &&
        // Issue #262: no chest segment on the skirt, so skirt_c is its third segment, [2].
        kiltC1.why.join('\n') === 'its chain is named by meshes.kilt.segments[2] (mesh "kilt"), which names no part in parts.json' &&
        gotCov.find((g) => g.startsWith('skirt_c1 ')) === "skirt_c1 checked, clean [deforms] read=off-art on mesh 'skirt'|squeeze with skirt_r on mesh 'skirt'|squeeze with skirt_l on mesh 'skirt' lint=0 why=",
      `skirt mesh renamed kilt: unknown meshes [${kilt.unknownMeshes.join(', ')}]; ${kiltC1 === undefined ? 'skirt_c1 absent' : coverageRow(kiltC1)}`,
      'lint already printed that the mesh was not linted; the coverage says which bones that left unread',
    );

    // ---- the torso. No hip: chest is not read by the screen rules, and says so (with its explicit skirt segment). With
    // the standing joints the torso is read along neck -> hips: chest by chest-not-between and hip-not-past-chest, hip by
    // hip-not-past-chest and hip-nearer-neck; the neck bone is read by none (lint reads the neck JOINT).
    const noHip = lint(P, { ...spec, bones: prop.bones.filter((b) => !('name' in b && b.name === 'hip')) }).coverage.find((c) => c.bone === 'chest');
    const ST = join(dir, 'standing');
    writeProposeFixture(ST, POSES.standing.parts, POSES.standing.rig);
    const Pst = readPartSet(ST);
    const Jst = poseJoints('standing');
    const st = proposeWithBasis(Pst, Jst, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const stSpec = proposalConfig(POSES.standing.parts, st.proposal) as unknown as SkeletonSections;
    const stCov = lint(Pst, stSpec, Jst).coverage;
    const at = (n: string): string => coverageRow(stCov.find((c) => c.bone === n) as BoneCoverage);
    say(
      'DG06_WITHOUT_HIP_THE_CHEST_SAYS_WHY_IT_IS_NOT_CHECKED_AND_WITH_JOINTS_THE_TORSO_RULES_READ_HIP_AND_CHEST',
      noHip !== undefined &&
        noHip.why.join('\n') ===
          // Issue #262: the skirt hangs from the hip and no longer binds chest; since issue #347 the sleeves draft no chest
          // stub either, so chest binds nothing and is a control the breath keys.
          'its role is control (binds nothing; keyed by motion.tracks[0] (+1 more)): it binds nothing, so there is no art to hold it to, and a control may sit off the art by design\nthe torso checks read chest beside a single bone "hip", which the bones do not hold' &&
        // Issue #349: under the joints the arms are limbs, regions on their links, so chest binds no part's art there either.
        at('chest') === 'chest checked, clean [control] read=chest-not-between|hip-not-past-chest lint=0 why=' &&
        at('hip') === 'hip checked, clean [deforms] read=hip-not-past-chest|hip-nearer-neck lint=0 why=' &&
        at('neck').startsWith('neck not checked [control]'),
      `no hip: ${noHip === undefined ? 'chest absent' : coverageRow(noHip)}; standing with joints: ${at('hip')}; ${at('chest')}; ${at('neck').slice(0, 40)}…`,
      'the two torso rules are relations, so a chest with no hip has nothing to be read against; with joints the rules that run are the joint-frame ones, and the record names those',
    );

    // ---- under --keypoints, a sleeve chain the joints declare no line for. The arm is a limb (issue #349): its forearm
    // is a region on sleeve_r1, which no off-art check reads, and with r_wrist missing the links say both. Planted: the
    // wrist given -> the joint rule reads them.
    const noWrist = lint(Pst, stSpec, poseJoints('standing', (k) => (k.people[0].joints.r_wrist = { state: 'missing' }))).coverage.find((c) => c.bone === 'sleeve_r1');
    const withWrist = lint(Pst, stSpec, Jst).coverage.find((c) => c.bone === 'sleeve_r1');
    say(
      'DG07_UNDER_KEYPOINTS_A_CHAIN_THE_JOINTS_DECLARE_NO_LINE_FOR_SAYS_SO_ON_EVERY_UNREAD_LINK',
      noWrist !== undefined &&
        noWrist.why.join('\n') === "bound rigidly by regions.forearm_r: no check reads a region's bone\nlint chain sleeve_r: not read against the joints (r_wrist missing)" &&
        withWrist !== undefined &&
        coverageRow(withWrist) === 'sleeve_r1 checked, clean [deforms] read=chain-not-advancing along r_shoulder -> r_wrist lint=0 why=',
      `r_wrist missing: ${noWrist === undefined ? 'absent' : coverageRow(noWrist)}; planted (wrist given): ${withWrist === undefined ? 'absent' : coverageRow(withWrist)}`,
      'the rule-set lines say which chains the joints read; the coverage carries the same fact to each link it leaves unread',
    );

    // #356: leg placement is not a sleeve monotonicity measurement. Every unread
    // leg link says why; an actual off-art mesh read still counts as checked.
    const legReason = 'chain-not-advancing reads sleeve chains only; a bent knee need not advance along hip -> ankle';
    const seatedJoints = poseJoints('seated');
    const legLint = lint(Pse, seSpec, seatedJoints);
    const legRows = legLint.coverage.filter((c) => /^leg_[rl][0-9]+$/.test(c.bone));
    const legBasis = legLint.basis?.chains.filter((c) => /^leg_[rl]$/.test(c.chain)) ?? [];
    const noLegs = lint(Pst, stSpec, Jst);
    const noJoints = lint(Pse, seSpec);
    const meshLeg = lint(Pse, { ...seSpec, meshes: { ...seSpec.meshes, legs: { grid: 8, r: 8, segments: ['leg_r'] } } }, seatedJoints);
    const readLeg = meshLeg.coverage.find((c) => c.bone === 'leg_r1');
    const missingLegJoints = lint(Pse, seSpec, poseJoints('seated', (k) => {
      k.people[0].joints.r_hip = { state: 'missing' };
      k.people[0].joints.r_ankle = { state: 'missing' };
    }));
    say(
      'DG14_LEG_CHAINS_DECLARE_THE_UNMEASURED_JOINT_RULE_AND_NEVER_CLAIM_A_SLEEVE_CHECK',
      legRows.length === 4 && legRows.every((c) => coverageOutcome(c) === 'not checked' && c.read.length === 0 && c.why.includes(`lint chain ${c.bone.slice(0, -1)}: not read against the joints (${legReason})`)) &&
        legBasis.length === 2 && legBasis.every((c) => c.line === null && c.why === legReason) &&
        legLint.basis !== undefined && !basisLines(legLint.basis).some((l) => /^lint chain leg_.*each link/.test(l)) &&
        !noLegs.basis?.chains.some((c) => /^leg_/.test(c.chain)) && noJoints.basis === undefined &&
        !legLint.findings.some((f) => f.kind === 'chain-not-advancing' && /^leg_/.test(f.point)) &&
        readLeg !== undefined && readLeg.read.includes("off-art on mesh 'legs'") && coverageOutcome(readLeg) !== 'not checked' &&
        missingLegJoints.basis?.chains.filter((c) => /^leg_/.test(c.chain)).every((c) => c.line === null && c.why === legReason) === true,
      `seated legs: ${legRows.map(coverageRow).join('; ')}; basis: ${legBasis.map((c) => c.chain + ': ' + c.why).join('; ')}; planted mesh read: ${readLeg === undefined ? 'absent' : coverageRow(readLeg)}`,
      'leg joints place the chain but no chain-not-advancing rule measures a bent knee; coverage names that boundary, while a mesh read remains a measured read. No leg chain and no keypoints add no leg claim',
    );

    // #356 gap 7: count and identities are the proposal's actual chain/part
    // declarations. The paired controls change the selected branches, not a label.
    const twoChoice = legChainChoice(Pse, se, seatedJoints);
    const twoChoiceLine = legChainChoiceLine(twoChoice);
    const oneJoints = poseJoints('seated', (k) => delete k.people[0].joints.r_knee);
    const oneProposal = proposeWithBasis(Pse, oneJoints, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const oneChoice = legChainChoice(Pse, oneProposal, oneJoints);
    const oneChoiceLine = legChainChoiceLine(oneChoice);
    const noKneeJoints = poseJoints('seated', (k) => { delete k.people[0].joints.r_knee; delete k.people[0].joints.l_knee; });
    const noKneeProposal = proposeWithBasis(Pse, noKneeJoints, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const noKneeChoice = legChainChoice(Pse, noKneeProposal, noKneeJoints);
    const noKneeLine = legChainChoiceLine(noKneeChoice);
    const noKeypointLine = legChainChoiceLine(legChainChoice(Pse, proposeWithBasis(Pse, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal));
    const offLegJoints = poseJoints('seated', (k) => { k.people[0].joints.r_ankle = { state: 'observed', at: [15, 225] }; });
    const offLegProposal = proposeWithBasis(Pse, offLegJoints, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const offLegChoice = legChainChoice(Pse, offLegProposal, offLegJoints);
    const offLegLine = legChainChoiceLine(offLegChoice);
    const wantTwo = 'coverage leg-chain choice: 2 chains — leg_r: source "legs"; parts "thigh_r", "shin_r" | leg_l: source "legs"; parts "thigh_l", "shin_l"; selection only, not a checked verdict';
    const wantOne = 'coverage leg-chain choice: 1 chain — leg_l: source "legs"; parts "thigh_l", "shin_l"; selection only, not a checked verdict';
    say(
      'DG15_LEG_CHOICE_COVERAGE_NAMES_THE_TWO_ACTUAL_CHAINS_AND_PARTS_AND_ONE_WHEN_ONLY_ONE_LEG_IS_SELECTED',
      twoChoiceLine === wantTwo && oneChoiceLine === wantOne &&
        coverageLines(legLint.coverage, twoChoice).includes(wantTwo) && coverageLines(legLint.coverage, oneChoice).includes(wantOne) &&
        coverageLines(legLint.coverage, twoChoice).at(-1) === coverageLines(legLint.coverage).at(-1),
      `both knees: ${twoChoiceLine}; planted r_knee absent: ${oneChoiceLine}`,
      'the selected chains are counted from bones, and their source/driven parts from limb, mesh and region bindings; selection changes no measured coverage count',
    );
    say(
      'DG16_NO_LEG_CHOICE_NAMES_MISSING_JOINTS_OR_THE_PRODUCERS_REFUSAL_AND_NO_KEYPOINTS_IS_EXPLICIT',
      noKneeLine === 'coverage leg-chain choice: 0 chains — r_knee has no position; l_knee has no position' &&
        noKeypointLine === 'coverage leg-chain choice: 0 chains — no keypoints supplied; leg placement requires hip, knee and ankle positions' &&
        offLegChoice.chains.length === 0 && offLegChoice.none !== null && offLegProposal.notes.includes(offLegChoice.none) && offLegLine.includes('r_ankle at [15.0, 225.0] lies on the art of no legwear part') &&
        noKneeChoice.chains.length === 0 && !noKneeLine.includes('leg_r:') && !noKneeLine.includes('leg_l:'),
      `no knees: ${noKneeLine}; no keypoints: ${noKeypointLine}; planted ankle away from the part: ${offLegLine}`,
      'absence is a reported choice with its input or recorded producer reason; it is never reported as one chain, two chains or a checked verdict',
    );
    const choiceCli = (key: string, raw: KeypointJson | null): { status: number; out: string } => {
      const args = ['propose', '--parts', SE, '--source', join(SE, 'painting.png'), '--out', join(SE, 'choice-' + key)];
      if (raw !== null) {
        const path = join(SE, 'choice-' + key + '.json');
        writeFileSync(path, JSON.stringify(raw)); args.push('--keypoints', path);
      }
      return runCli([...args, '--no-bust', 'historical fixture: no bust landmarks recorded']);
    };
    const bothRaw = structuredClone(POSES.seated.keypoints) as KeypointJson;
    const oneRaw = structuredClone(bothRaw); delete oneRaw.people[0].joints.r_knee;
    const noneRaw = structuredClone(oneRaw); delete noneRaw.people[0].joints.l_knee;
    const choiceCalls = [choiceCli('two', bothRaw), choiceCli('one', oneRaw), choiceCli('none', noneRaw)];
    const wantChoiceLines = [wantTwo, wantOne, noKneeLine];
    say(
      'DG17_THE_REAL_PROPOSE_CLI_PRINTS_TWO_ONE_AND_ZERO_LEG_CHOICES_THROUGH_COVERAGE',
      choiceCalls.every((r, i) => r.status === 0 && r.out.split('\n').filter((l) => l.startsWith('coverage leg-chain choice:')).join('\n') === wantChoiceLines[i]),
      choiceCalls.map((r, i) => `${i}: exit ${r.status}; ${r.out.split('\n').find((l) => l.startsWith('coverage leg-chain choice:')) ?? r.out.slice(0, 300)}`).join(' | '),
      'the terminal coverage path uses the same actual selection record: removing one knee changes two chains to one, removing both changes it to none with the reason',
    );

    const renamedLegDir = join(dir, 'renamed-leg-source');
    writeProposeFixture(renamedLegDir, POSES.seated.parts.map((p) => p.name === 'legs' ? { ...p, name: 'lower-cloth' } : p), POSES.seated.rig);
    const renamedLegParts = readPartSet(renamedLegDir);
    const renamedLegProposal = proposeWithBasis(renamedLegParts, seatedJoints, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const renamedChoiceLine = legChainChoiceLine(legChainChoice(renamedLegParts, renamedLegProposal, seatedJoints));
    say(
      'DG18_LEG_CHOICE_SOURCE_NAMES_FOLLOW_THE_PROPOSAL_BINDINGS_RATHER_THAN_A_FIXED_PART_LABEL',
      renamedChoiceLine === wantTwo.replaceAll('"legs"', '"lower-cloth"') && renamedChoiceLine !== wantTwo && !renamedChoiceLine.includes('"legs"'),
      `source renamed in the synthetic parts: ${renamedChoiceLine}`,
      'renaming the source changes only the source identities read from the actual limb segments; the two chain identities and driven part identities remain the proposal\'s',
    );

    // ---- the basis on the hand-built figure, by hand (PR01's derivation): hip is bottomwear's top + 0.14 face heights;
    // chest is half way neck -> hip; neck has no neck part, so 0.12 face heights below the chin; head 0.88 face heights
    // below the face's top; each link a band measure on its own part, the skirt's from hip's y. Planted: hip recorded as a
    // mask measurement is caught by the same table.
    const wantBasis: Record<string, [string, string]> = {
      hip: ['ratio parts=skirt joints= bones= frame=face_box k=face_heights_below_top=0.14 fb=-', 'none'],
      chest: ['derived parts= joints= bones=neck|hip frame= k=share_neck_to_hip=0.5 fb=-', 'none'],
      neck: ['ratio parts= joints= bones= frame=face_box|eye_axis k=face_heights_below_chin=0.12 fb=no neck part', 'none'],
      head: ['ratio parts= joints= bones= frame=face_box|eye_axis k=face_heights_below_top=0.88 fb=-', 'none'],
      sleeve_r0: ['mask parts=sleeve_a joints= bones= frame= k=share_of_span=0 fb=-', 'none'],
      sleeve_r2: ['mask parts=sleeve_a joints= bones= frame= k=share_of_span=0.6666666666666666 fb=-', 'mask parts=sleeve_a joints= bones= frame= k= fb=-'],
      skirt_c1: ['mask parts=skirt joints= bones=hip frame= k=share_across=0.5|share_of_span=0.3333333333333333 fb=-', 'none'],
      skirt_c2: ['mask parts=skirt joints= bones=hip', 'mask parts=skirt joints= bones= frame= k=share_across=0.5 fb=-'],
    };
    const wrongBasis = basisMismatch(basis.bones, wantBasis);
    const plantedBasis = basisMismatch(
      basis.bones.map((b) => (b.bone === 'hip' ? { ...b, origin: { ...b.origin, kind: 'mask' as const } } : b)),
      wantBasis,
    );
    const kinds = BASIS_KINDS.map((k) => `${basis.bones.filter((b) => b.origin.kind === k).length} ${k}`).join(', ');
    say(
      'DG08_EACH_BONE_OF_THE_HAND_BUILT_FIGURE_RESTS_ON_THE_HAND_DERIVED_BASIS',
      wrongBasis.length === 0 && plantedBasis.length === 1 && plantedBasis[0].startsWith('hip origin mask') && kinds === '0 joint, 15 mask, 3 ratio, 1 derived' && basis.bones.length === 19,
      `${basis.bones.length} record(s), by origin ${kinds}; ${wrongBasis.length === 0 ? 'every row as derived' : `NOT as derived: ${wrongBasis.join(' || ')}`}; planted (hip as a mask): ${plantedBasis.join(' || ')}`,
      'a ratio is a rule of proportion with its constant, a mask is read off a part, a derived bone off other bones — each named where the placement happens; 15 links of 5 chains are measured on their parts',
    );

    // ---- joints, as the file declared them: the standing file's l_elbow is occluded with a position and score 0.4; a
    // score planted on r_shoulder (0.42) is recorded as given; nothing else in the file is a score or a confidence.
    const stRec = (n: string): string => placementRow(st.basis.bones.find((b) => b.bone === n)?.origin ?? null);
    const scored = proposeWithBasis(Pst, poseJoints('standing', (k) => (k.people[0].joints.r_shoulder = { state: 'observed', at: [30, 104], score: 0.42 })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
    const stFile = basisFile(Pst, st.proposal, st.basis, null);
    const keys = scoreKeys(JSON.parse(serializeBasis(stFile)));
    const plantedKeys = scoreKeys({ ...JSON.parse(serializeBasis(stFile)), confidence: 0.9 });
    const jointEntries = stFile.bones.reduce((n, b) => n + b.origin.joints.length + (b.tip?.joints.length ?? 0), 0);
    say(
      'DG09_A_JOINT_IS_RECORDED_WITH_ITS_STATE_LISTED_FLAG_AND_SCORE_AS_DECLARED_AND_NOTHING_ELSE_IS_A_SCORE',
      stRec('hip') === 'joint parts= joints=r_hip:observed:true:null|l_hip:observed:true:null bones= frame= k= fb=-' &&
        stRec('neck') === 'joint parts= joints=neck:observed:true:null bones= frame= k= fb=-' &&
        stRec('sleeve_l1') === 'joint parts= joints=l_elbow:occluded:true:0.4 bones= frame= k= fb=-' &&
        placementRow(scored.bones.find((b) => b.bone === 'sleeve_r0')?.origin ?? null) === 'joint parts= joints=r_shoulder:observed:true:0.42 bones= frame= k= fb=-' &&
        keys.length === jointEntries &&
        keys.every((k) => /\.joints\[\d+\]\.score$/.test(k)) &&
        plantedKeys.includes('.confidence'),
      `hip ${stRec('hip')}; sleeve_l1 ${stRec('sleeve_l1')}; r_shoulder planted with 0.42: ${placementRow(scored.bones.find((b) => b.bone === 'sleeve_r0')?.origin ?? null)}; ${keys.length} score key(s) over ${jointEntries} joint entr(ies), all inside joints; planted "confidence" key found: ${plantedKeys.includes('.confidence')}`,
      'a score is the producer\'s statement about its joint and is copied, not computed; a key named confidence, or a score outside a joint, would be a figure this package made up',
    );

    // ---- checkBasis: one plant per rule, thrown at once. Positive: the real record holds.
    const B0 = basis.bones;
    const plant = (bones: BoneBasis[]): PartsError | null => refusals(() => checkBasis(P, prop, { frame: basis.frame, bones }));
    const withOrigin = (n: string, o: Partial<Placement>): BoneBasis[] => B0.map((b) => (b.bone === n ? { ...b, origin: { ...b.origin, ...o } } : b));
    const dropped = plant(B0.filter((b) => b.bone !== 'skirt_c1'));
    const swapped = plant([B0[1], B0[0], ...B0.slice(2)]);
    const many = plant(
      B0.map((b) => {
        if (b.bone === 'hip') return { ...b, origin: { ...b.origin, parts: ['nope'], bones: ['ghost'] } };
        if (b.bone === 'head') return { ...b, origin: { ...b.origin, kind: 'joint' as const } };
        if (b.bone === 'chest') return { ...b, origin: { ...b.origin, bones: [] } };
        if (b.bone === 'neck') return { ...b, origin: { ...b.origin, constants: [{ name: 'x', value: Number.NaN }] } };
        return b;
      }),
    );
    const masked = plant(withOrigin('sleeve_r0', { joints: [{ name: 'r_shoulder', state: 'observed', listed: true, score: null, at: [0, 0] }] }));
    const clean = plant(B0);
    say(
      'DG10_CHECKBASIS_REFUSES_A_MISSING_RECORD_AN_ORDER_AN_UNKNOWN_NAME_AND_A_KIND_THAT_DOES_NOT_HOLD_EVERY_PROBLEM_AT_ONCE',
      clean === null &&
        codes(dropped) === 'BASIS_RECORDS_EVERY_BONE basis.json' &&
        dropped?.problems[0].detail.includes('; none for skirt_c1') === true &&
        swapped?.problems[0].detail.endsWith('(the same bones in another order)') === true &&
        codes(many) === 'BASIS_NAMES_RESOLVE basis.json bone "hip" origin; BASIS_NAMES_RESOLVE basis.json bone "hip" origin; BASIS_KIND_HOLDS basis.json bone "chest" origin; BASIS_KIND_HOLDS basis.json bone "neck" origin; BASIS_KIND_HOLDS basis.json bone "head" origin' &&
        codes(masked) === 'BASIS_KIND_HOLDS basis.json bone "sleeve_r0" origin',
      `the record as proposed: ${codes(clean)}; skirt_c1 dropped: ${dropped?.problems[0].detail ?? 'nothing'}; two swapped: ${codes(swapped)}; four planted at once: ${codes(many)}; a mask naming a joint: ${codes(masked)}`,
      'emit only after green: the record is held to the proposal it describes before either is written, and a reader collects every problem before it throws',
    );

    // ---- every generated figure: one record per bone, checkBasis green, and a fallback recorded where it is taken and
    // only there. Lying, without joints (fixtures/poses.ts; PR58 derives its LINT lines): both arms are right of the
    // eye axis x 40, so every band on the r side is empty -> sleeve_r's three links and its tip take the axis / the last
    // link; the l side's first band, rows 94..117 around chest y 106, holds no arm row (arms 60..73 and 126..139) ->
    // sleeve_l0 takes the axis; its other bands and tip hold art. With the joints no sleeve placement takes a fallback.
    const LYD = join(dir, 'lying');
    writeProposeFixture(LYD, POSES.lying.parts, POSES.lying.rig);
    const Ply = readPartSet(LYD);
    const lyRule = proposeWithBasis(Ply, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
    const lyJoint = proposeWithBasis(Ply, poseJoints('lying'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
    const fellBack = (b: ProposalBasis): string[] =>
      b.bones.flatMap((r) => [...(r.origin.fallback === null ? [] : [r.bone]), ...(r.tip?.fallback === undefined || r.tip.fallback === null ? [] : [`${r.bone} tip`])]).filter((n) => n.startsWith('sleeve_'));
    const figures: Array<[string, PartSet, RigJoints | undefined]> = [
      ['hand-built', P, undefined],
      ['standing', Pst, Jst],
      ['seated', Pse, poseJoints('seated')],
      ['lying', Ply, undefined],
      ['lying+joints', Ply, poseJoints('lying')],
    ];
    // A band read through the reference's `or`: the hand-built figure plus `tress` (head:back hair) 60,20 30x200, all left of
    // the eye axis x 100 (no eyewhite: the face's centre). It ends at y 220, below neck y 96 + half a face height (121), so it
    // hangs as two chains; the eye line is y 65 (half way down the face), so the bands sit at 65, 103.75 and 142.5, and every
    // one holds the tress on the r side and nothing on the l side -> hairback_l's three links take the eye axis, hairback_r's none.
    const TR = join(dir, 'tress');
    writeProposeFixture(TR, [...PROPOSE_PARTS, { name: 'tress', from: 'head:back hair', x: 60, y: 20, w: 30, h: 200, colour: [90, 60, 40] }]);
    const Ptr = readPartSet(TR);
    const tress = proposeWithBasis(Ptr, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
    const hairFell = tress.bones.filter((b) => b.bone.startsWith('hairback_') && b.origin.fallback !== null).map((b) => `${b.bone}: ${b.origin.fallback}`);
    figures.push(['tress', Ptr, undefined]);
    const held = figures.map(([n, PP, J]) => {
      const r = proposeWithBasis(PP, J, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const e = refusals(() => checkBasis(PP, r.proposal, r.basis));
      return `${n} ${r.basis.bones.length}/${expand(r.proposal.bones).byName.size}${e === null ? '' : ` ${codes(e)}`}`;
    });
    say(
      'DG11_A_FALLBACK_IS_RECORDED_WHERE_IT_IS_TAKEN_AND_ONLY_THERE_AND_EVERY_FIGURE_HOLDS_ONE_RECORD_PER_BONE',
      fellBack(lyRule).join(',') === 'sleeve_r0,sleeve_r1,sleeve_r2,sleeve_r2 tip,sleeve_l0' &&
        lyRule.bones.find((b) => b.bone === 'sleeve_r0')?.origin.fallback === 'no handwear on that side in the band: the eye axis x' &&
        fellBack(lyJoint).length === 0 &&
        hairFell.join(' | ') === [0, 1, 2].map((k) => `hairback_l${k}: no art on that side in the band: the eye axis x`).join(' | ') &&
        held.every((h) => /^\S+ (\d+)\/\1$/.test(h)),
      `lying by the rule: fallbacks on [${fellBack(lyRule).join(', ')}]; with joints: [${fellBack(lyJoint).join(', ')}]; a tress on one side: [${hairFell.join(' | ')}]; records/bones: ${held.join(', ')}`,
      "the reference's `or` stands a value in when a band is empty; the record says which placements took it, so a bone at the eye axis because nothing was there is told from one measured there",
    );

    // ---- --compare: the config's bone against the proposal's, by structure.ts. The config is the proposal with hip moved
    // [3, 4] (5 px, by hand), head re-parented to chest, skirt_c cut to two links (its second link's tip is then the chain
    // tip [100, 246] instead of the third link [100, 223]: 23 px) and a bone `extra` added. Planted: the unchanged config.
    const cfg = proposalConfig(PROPOSE_PARTS, prop) as Record<string, unknown> & { bones: BoneEntry[] };
    cfg.bones = [
      ...prop.bones.map((b): BoneEntry => {
        if ('name' in b && b.name === 'hip') return { ...b, at: [b.at[0] + 3, b.at[1] + 4] };
        if ('name' in b && b.name === 'head') return { ...b, parent: 'chest' };
        if ('chain' in b && b.chain === 'skirt_c') return { ...b, points: b.points.slice(0, 2) };
        return b;
      }),
      { name: 'extra', parent: 'head', at: [100, 30] },
    ];
    // A two-link chain takes two amplitudes (CONFIG_AMPS_MATCH_CHAIN): the config is one the loader accepts.
    cfg.motion = { ...prop.motion, tracks: prop.motion.tracks.map((t) => ('chain' in t && t.chain === 'skirt_c' ? { ...t, amps: t.amps.slice(0, 2) } : t)) };
    const cmp =basisFile(P, prop, basis, { where: 'config.json', config: cfg });
    const same = basisFile(P, prop, basis, { where: 'config.json', config: proposalConfig(PROPOSE_PARTS, prop) });
    const rec = (n: string): string => JSON.stringify(cmp.bones.find((b) => b.bone === n)?.config ?? null);
    say(
      'DG12_UNDER_COMPARE_EACH_BONE_SAYS_WHETHER_THE_CONFIG_DIFFERS_AND_HOW_FAR_AND_A_BONE_ONE_SIDE_HAS_IS_SAID_TO_BE_THAT',
      rec('hip') === '{"status":"differs","origin_px":5,"tip_px":null,"tip_why":"proposal: states no tip; config: states no tip","parent":{"proposal":"root","config":"root"}}' &&
        rec('head') === '{"status":"differs","origin_px":0,"tip_px":null,"tip_why":"proposal: states no tip; config: states no tip","parent":{"proposal":"neck","config":"chest"}}' &&
        rec('skirt_c1') === '{"status":"differs","origin_px":0,"tip_px":23,"tip_why":null,"parent":{"proposal":"skirt_c0","config":"skirt_c0"}}' &&
        rec('skirt_c2') === '{"status":"proposal only","origin_px":null,"tip_px":null,"tip_why":"the config has no bone of this name","parent":{"proposal":"skirt_c1","config":null}}' &&
        rec('chest') === '{"status":"same","origin_px":0,"tip_px":null,"tip_why":"proposal: states no tip; config: states no tip","parent":{"proposal":"hip","config":"hip"}}' &&
        JSON.stringify(cmp.config_only) === '["extra"]' &&
        cmp.compared_with === 'config "fixture"' &&
        same.bones.every((b) => b.config?.status === 'same') &&
        JSON.stringify(same.config_only) === '[]',
      `hip ${rec('hip')}; head ${rec('head')}; skirt_c1 ${rec('skirt_c1')}; skirt_c2 ${rec('skirt_c2')}; config only ${JSON.stringify(cmp.config_only)}; the unchanged config: ${same.bones.filter((b) => b.config?.status !== 'same').length} differ`,
      '"a person corrected it" is that fact and nothing more: where the bone is, where its tip is, which bone it hangs from — figures from the structural comparison, with no bar and no verdict on either side',
    );

    // ---- the file: its spec tag, its key order, the same bytes twice. Planted: a record with two keys swapped.
    const text = serializeBasis(cmp);
    const order = keyOrder(JSON.parse(text)).join(' ');
    const wantOrder = [
      '.spec .frame .frame.face_box .frame.face_box.rule .frame.face_box.parts .frame.eye_axis .frame.eye_axis.rule .frame.eye_axis.parts .frame.eye_line .frame.eye_line.rule .frame.eye_line.parts',
      '.frame.figure .frame.figure.rule .frame.figure.parts .frame.torso .frame.torso.rule .frame.torso.parts .compared_with .bones .bones[].bone .bones[].entry .bones[].origin',
      '.bones[].origin.kind .bones[].origin.rule .bones[].origin.parts .bones[].origin.joints .bones[].origin.bones .bones[].origin.frame .bones[].origin.constants .bones[].origin.constants[].name',
      '.bones[].origin.constants[].value .bones[].origin.fallback .bones[].tip .bones[].config .bones[].config.status .bones[].config.origin_px .bones[].config.tip_px .bones[].config.tip_why',
      '.bones[].config.parent .bones[].config.parent.proposal .bones[].config.parent.config .config_only',
    ].join(' ');
    const reordered = JSON.parse(text) as { bones: Array<{ origin: Record<string, unknown> }> };
    const { kind, ...rest } = reordered.bones[0].origin;
    reordered.bones[0].origin = { ...rest, kind };
    const swappedKeys = keyOrder(reordered).join(' ');
    say(
      'DG13_THE_FILE_STATES_ITS_SPEC_KEEPS_ONE_KEY_ORDER_AND_WRITES_THE_SAME_BYTES_TWICE',
      JSON.parse(text).spec === BASIS_SPEC && BASIS_SPEC === 'spine-parts-basis/1' && order === wantOrder && text === serializeBasis(basisFile(P, prop, proposeWithBasis(readPartSet(dir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis, { where: 'config.json', config: cfg })) && swappedKeys !== wantOrder,
      `spec ${JSON.stringify(JSON.parse(text).spec)}; key order ${order === wantOrder ? 'as written' : `NOT as written: ${order}`}; two runs ${text === serializeBasis(cmp) ? 'identical' : 'DIFFERENT'} (${text.length} bytes); planted (kind after rule): ${swappedKeys === wantOrder ? 'NOT caught' : 'caught'}`,
      'determinism is a contract: the same inputs write the same bytes, in a key order a reader can rely on, under a spec tag that names what the file is',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runDiagnosticsSuite };
