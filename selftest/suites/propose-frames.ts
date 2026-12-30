import { join } from 'node:path';
import { LEGS_APART, LEGS_JOINED, POSES } from '../../fixtures/poses.ts';
import { LEVEL_FRINGE_PARTS, type ProposeFixturePart, TILTED_FRINGE_PARTS, TWO_LOCK_PARTS } from '../../fixtures/propose.ts';
import { FACE_EXPECT, faceConfig, faceImages, faceParts } from '../../fixtures/rig.ts';
import type { KeypointJson } from '../../selftest.ts';
import { type BoneEntry, parseConfig } from '../../src/config.ts';
import { headFrame } from '../../src/headframe.ts';
import { type RigJoints } from '../../src/keypoints.ts';
import { type PartRecord } from '../../src/parts.ts';
import {
  checkProposal, FRINGE_STEP_PX, FRONTAL_REFERENCE, headFrameNotes, lint, lintLine, PartSet,
  type Proposal, propose, proposeWithBasis, serializeProposal,
} from '../../src/propose.ts';
import { newMask } from '../../src/raster/index.ts';
import { pyRound } from '../../src/round.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';
import { poseDir, limbText } from './propose-fixtures.ts';

/**
 * Issue #249: the fringe's columns in the head's frame. The tilted head (fixtures/propose.ts TILTED_FRINGE_PARTS):
 * eye_r (82, 82), eye_l (114, 58), roll 36.869898 degrees; along the bar u = (0.8, -0.6), down the face n = (0.6, 0.8)
 * as drawn. The eye midpoint M = (98, 70); the face box 60,40 80x80, so the brow line is 0.18 * 80 = 14.4 px above the
 * eye line (depth -14.4) and the tip's depth is -14.4 + 19 = 4.6. The columns' feet are M + s u for
 * s = 60 + f * 80 - 98 = -18, 2, 22: (83.6, 80.8), (99.6, 68.8), (115.6, 56.8). Each column runs up-left into the
 * fringe's top row, y 10 (centre 10.5): the pixels of that row within half a pixel of the column, across =
 * 0.8 (cx - fx) - 0.6 (cy - fy), are cx 30.5 and 31.5 for bang_r, 55.5 and 56.5 for bang_c, 80.5 and 81.5 for
 * bang_l; the first of each is the shallower, depth 0.6 (cx - fx) + 0.8 (cy - fy) = -88.1, -73.1, -58.1, so the art
 * starts half a pixel above: -88.6, -73.6, -58.6. The block is solid, so that run holds the brow line and a point 13
 * px in. Roots at depth -75.6, -60.6, -45.6: (38.24, 20.32) -> (38, 20), (63.24, 20.32) -> (63, 20), (88.24, 20.32)
 * -> (88, 20). Link 1 at depth (d0 - 14.4) / 2 + 6 = -39, -31.5, -24 and -10, 0, +10 across: (52.2, 55.6) -> (52, 56),
 * (80.7, 43.6) -> (81, 44), (109.2, 31.6) -> (109, 32). Tips at depth 4.6 and -18, 0, +18 across: (71.96, 95.28) ->
 * (72, 95), (102.36, 72.48) -> (102, 72), (132.76, 49.68) -> (133, 50).
 *
 * The page template the reference wrote there: x 80, 100, 120, root 13 below the box's top (y 23), link 1 at
 * (23 + 55.6) / 2 + 6 = 45.3 -> 45 (the brow line y 70 - 14.4 = 55.6), tip y 74.6 -> 75, steps -10/0/+10 and
 * -18/0/+18. In the head's frame a link (dx, dy) as drawn is across 0.8 dx - 0.6 dy and down 0.6 dx + 0.8 dy; the
 * limit is atan((10 + sqrt(2)) / down). bang_r0 (-10, 22): across -21.2, down 11.6, 61.3 degrees > 44.5; bang_r1
 * (-8, 30): 51.8 > 30.7; bang_c0 (0, 22): 36.9 > 33.0; bang_c1 (0, 30): 36.9 > 25.4; bang_l0 (10, 22): across -5.2,
 * down 23.6, 12.4 < 25.8 (its outward step happens to lean with the head) — silent; bang_l1 (8, 30): across -11.6,
 * down 28.8, 21.9 > 21.6. The new chains: bang_r0 (14, 36) across -10.4, down 37.2, 15.6 < 17.1; bang_r1 (20, 39)
 * 9.7 < 14.8; bang_c0 (18, 24) and bang_c1 (21, 28) across 0; bang_l0 (21, 12) across 9.6, down 22.2, 23.4 < 27.2;
 * bang_l1 (24, 18) 16.3 < 21.6.
 */
function runFringeFrameCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, readPartSet, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const at = (sub: string, parts: ProposeFixturePart[]): PartSet => {
    const d = join(dir, sub);
    writeProposeFixture(d, parts);
    return readPartSet(d);
  };
  const Pt = at('fringe-tilted', TILTED_FRINGE_PARTS);
  const tp = propose(Pt, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const want: Record<string, string> = {
    bang_r: '[[38,20],[52,56]]->[72,95]',
    bang_c: '[[63,20],[81,44]]->[102,72]',
    bang_l: '[[88,20],[109,32]]->[133,50]',
  };
  const wrong = Object.entries(want).filter(([n, v]) => boneAt(tp.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(tp.bones, n)} (want ${v})`);
  const fringe = Pt.alpha(Pt.recs.find((p) => p.name === 'fringe') as PartRecord);
  const roots = ['bang_r', 'bang_c', 'bang_l'].map((n) => {
    const e = tp.bones.find((b) => 'chain' in b && b.chain === n);
    return e !== undefined && 'chain' in e ? e.points[0] : null;
  });
  const onArt = roots.every((q) => q !== null && fringe.data[q[1] * fringe.width + q[0]] === 1);
  say(
    'PR90_ON_A_TILTED_HEAD_THE_FRINGE_CHAINS_LEAN_WITH_THE_HEAD_AND_ROOT_ON_THE_ART',
    wrong.length === 0 && onArt,
    `${Object.keys(want)
      .map((n) => `${n} ${boneAt(tp.bones, n)}`)
      .join('; ')}; roots on the fringe's art: ${onArt}${wrong.length === 0 ? '' : `; wrong: ${wrong.join('; ')}`}`,
    "issue #249: on the trailer's seated character (head 23.7 degrees off vertical) the page template started in the hat and crossed the fringe; the columns now stand on the eye line's perpendicular, read off the eye bones as written (the one roll), and each root sits 13 px into the column's art",
  );

  const oldTemplate: BoneEntry[] = [
    ...tp.bones.filter((b) => !('chain' in b && b.chain.startsWith('bang_'))),
    { chain: 'bang_r', parent: 'head', points: [[80, 23], [70, 45]], tip: [62, 75] },
    { chain: 'bang_c', parent: 'head', points: [[100, 23], [100, 45]], tip: [100, 75] },
    { chain: 'bang_l', parent: 'head', points: [[120, 23], [130, 45]], tip: [138, 75] },
  ];
  const fired = lint(Pt, { bones: oldTemplate, meshes: tp.meshes }).findings.filter((f) => f.kind === 'off-lock');
  const quiet = lint(Pt, tp);
  const deg = (n: string): string => {
    const f = fired.find((x) => x.kind === 'off-lock' && x.bone === n);
    return f === undefined || f.kind !== 'off-lock' ? 'silent' : `${f.degrees.toFixed(1)}>${f.limit === null ? 'none' : f.limit.toFixed(1)}`;
  };
  const wantDeg: Record<string, string> = { bang_r0: '61.3>44.5', bang_r1: '51.8>30.7', bang_c0: '36.9>33.0', bang_c1: '36.9>25.4', bang_l0: 'silent', bang_l1: '21.9>21.6' };
  // A strand hanging past the chin on the same mesh is not a lock the head carries: the chin (100, 120) lies
  // 0.6 * 2 + 0.8 * 50 = 41.2 px down the face's axis from M, the strand's tip (40, 200) 0.6 * -58 + 0.8 * 130 = 69.2.
  const hanging: BoneEntry = { chain: 'strand', parent: 'head', points: [[40, 40], [40, 70]], tip: [40, 200] };
  const withStrand = lint(Pt, { bones: [...tp.bones, hanging], meshes: { ...tp.meshes, fringe: { ...tp.meshes.fringe, segments: [...tp.meshes.fringe.segments, 'strand'] } } });
  const strandRead = withStrand.coverage.filter((c) => c.bone.startsWith('strand') && c.read.some((r) => r.startsWith('off-lock')));
  const line = fired.length > 0 ? lintLine(fired[0]) : '';
  say(
    'PR91_THE_OFF_LOCK_LINT_FIRES_ON_THE_PAGE_TEMPLATE_AND_IS_SILENT_ON_THE_TURNED_CHAINS',
    Object.entries(wantDeg).every(([n, v]) => deg(n) === v) &&
      fired.length === 5 &&
      quiet.findings.length === 0 &&
      quiet.coverage.filter((c) => c.read.some((r) => r === "off-lock on mesh 'fringe'")).length === 6 &&
      withStrand.findings.length === 0 &&
      strandRead.length === 0 &&
      line.startsWith("LINT bang_r0 at [80, 23] runs to [70, 45] 61.3 degrees off the head's down axis (the eye line's perpendicular, roll 36.9), more than the 44.5 its reach allows") &&
      FRINGE_STEP_PX === 10,
    `the page template: ${Object.keys(wantDeg)
      .map((n) => `${n} ${deg(n)}`)
      .join(', ')}; the turned chains: ${quiet.findings.length} finding(s), ${quiet.coverage.filter((c) => c.read.some((r) => r.startsWith('off-lock'))).length} link(s) read; a strand to y 200, past the chin: ${withStrand.findings.length} finding(s), read ${strandRead.length}; ${JSON.stringify(line.slice(0, 160))}`,
    "the stated angle is derived, not chosen: a link may drift across the head's down axis by the template's widest step (10 px, the reference's) and a whole-pixel rounding at each end (sqrt(2) px), so atan(11.41 / reach); the page template leans the wrong way on a tilted head and fires, and the outward step of bang_l0 happens to lean with this head, which the hand derivation shows",
  );

  const P2 = at('fringe-two-locks', TWO_LOCK_PARTS);
  const two = proposeWithBasis(P2, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const lRoot = two.basis.bones.find((b) => b.bone === 'bang_l0');
  const Pl = at('fringe-level', LEVEL_FRINGE_PARTS);
  const level = propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const levelLint = lint(Pl, level);
  const note = (p: Proposal): string => p.notes.find((n) => n.startsWith('fringe (head:front hair): bang_r, bang_c, bang_l are a template, not its locks')) ?? '';
  // Two locks, 20..79 and 100..159: bang_r and bang_c enter the left lock as on the solid block (same chains); bang_l's
  // column enters the box's top at x 80.5, in the gap, and meets the right lock only at x 100, depth (100 - 115.6) / 0.6
  // = -26, too low to hold a root 13 px in above the brow line (-14.4): it falls back to 13 px below where the column
  // enters the box, depth (10 - 56.8) / 0.8 + 13 = -45.5, (88.3, 20.4) -> (88, 20), and the basis says so.
  // No eye pair: the page's axes, x 80, 100, 120 from the face box, the art's top y 10 -> root y 23, the brow line
  // 82 - 14.4 = 67.6, link 1 (23 + 67.6) / 2 + 6 = 51.3 -> 51, tip 86.6 -> 87: the reference's template.
  say(
    'PR92_A_PART_OF_SEVERAL_LOCKS_IS_NOTED_AS_A_TEMPLATE_AND_WITH_NO_EYE_PAIR_THE_COLUMNS_STAND_ON_THE_PAGE',
    boneAt(two.proposal.bones, 'bang_r') === want.bang_r &&
      boneAt(two.proposal.bones, 'bang_c') === want.bang_c &&
      boneAt(two.proposal.bones, 'bang_l') === '[[88,20],[109,32]]->[133,50]' &&
      (lRoot?.origin.fallback ?? '').startsWith("no run of fringe's art on the column holds a point 13 px in above the brow line") &&
      note(two.proposal).includes('roll 36.870 degrees') &&
      boneAt(level.bones, 'bang_r') === '[[80,23],[70,51]]->[62,87]' &&
      boneAt(level.bones, 'bang_c') === '[[100,23],[100,51]]->[100,87]' &&
      boneAt(level.bones, 'bang_l') === '[[120,23],[130,51]]->[138,87]' &&
      note(level).includes('on the page') &&
      note(level).endsWith('no head frame to turn the columns to: no single bone eye_l, so there is no eye line to turn to') &&
      levelLint.lockUnread.join('|') === "no single bone eye_l, so there is no eye line to turn to, so no chain was read against the head's down axis",
    `two locks: ${['bang_r', 'bang_c', 'bang_l'].map((n) => `${n} ${boneAt(two.proposal.bones, n)}`).join('; ')}; bang_l0's fallback ${JSON.stringify(lRoot?.origin.fallback ?? null)}; note ${JSON.stringify(note(two.proposal).slice(0, 120))}; no eye pair: ${['bang_r', 'bang_c', 'bang_l'].map((n) => `${n} ${boneAt(level.bones, n)}`).join('; ')}; lint: ${JSON.stringify(levelLint.lockUnread)}`,
    "issue #249 item 2: the opaque shape does not tell the locks painted inside one mass apart (each published front hair part and the trailer's is one 8-connected mass but for strays of 1-2 px), so every front hair part's columns are named a template rather than given a chain per lock; with no eye line there is no head frame, and the columns keep the page's axes, said, rather than a roll invented",
  );
}

/**
 * Issue #243: with the trunk joints, the trunk parts' [bone, from, to] segments run along neck -> hip, the line the
 * chest is placed on, instead of down the screen. The leaning figure (fixtures/poses.ts): neck (70, 70), the hips'
 * midpoint (130, 150), so the line's direction is (60, 80), unit u = (0.6, 0.8), atan(3/4) = 36.87 degrees off the
 * screen's vertical; across it v = (0.8, -0.6); the chest half way, (100, 110).
 *
 * Hand-derived, along the line: throat's chest segment from neck + 18u = (80.8, 84.4) -> (81, 84) to the chest
 * (100, 110); coat's chest segment from the coat's least extent along u — its corner (43, 52), (43 - 130) * 0.6 +
 * (52 - 150) * 0.8 = -130.6 from the hip, hip - 130.6u = (51.64, 45.52) -> (52, 46) — to hip - 20u = (118, 134), and its
 * hip segment from there to hip + 100u = (190, 230); skirt's chest segment from chest - 30u = (82, 86) to (118, 134).
 * The waist runs across, through hip + 5u = (133, 154), over 0.09..0.91 of the skirt's extent along v: every band's
 * bottom-left corner projects to -19.6 and top-right to +19.6 (each band is 9 px right and 12 px down of the last,
 * 9 * 0.8 - 12 * 0.6 = 0), so -16.072 and +16.072: (120.14, 163.64) -> (120, 164) and (145.86, 144.36) -> (146, 144).
 *
 * The tolerance: the shortest of these segments is the throat's, |chest - neck| - 18 = 50 - 18 = 32 px, and each end
 * is rounded by at most sqrt(0.5) px, so its direction is off by at most atan(2 * 0.7071 / 32) = 2.53 degrees; the bar
 * is 3. The draft before this card, on the same bones (the planted input): every segment down the screen — throat
 * [65, 88] -> [65, 110] on the eye axis, coat [100, 52] -> [100, 130] -> [100, 250] on the chest's x from its top row,
 * skirt [100, 80] -> [100, 130] — and the waist along the screen's x, [114, 155] -> [206, 155] (104 + 0.09 * 112 and
 * 104 + 0.91 * 112, rounded); each 36.87 degrees off its line.
 */
function runTrunkSegmentCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const { codes, poseJoints, readPartSet, refusals } = dependencies;
  const LE = poseDir(dir, 'leaning', dependencies);
  const Pl = readPartSet(LE);
  const Jl = poseJoints('leaning');
  const kp = propose(Pl, Jl, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  type Seg = [string, [number, number], [number, number]];
  const fixed = (p: Proposal, mesh: string, bone: string): Seg[] => (p.meshes[mesh]?.segments ?? []).filter((q): q is Seg => typeof q !== 'string' && q[0] === bone);
  // Degrees between the segment's direction and a unit direction.
  const off = (q: Seg, d: readonly [number, number]): number => {
    const dx = q[2][0] - q[1][0];
    const dy = q[2][1] - q[1][1];
    return (Math.acos(Math.max(-1, Math.min(1, (dx * d[0] + dy * d[1]) / Math.hypot(dx, dy)))) * 180) / Math.PI;
  };
  const U: [number, number] = [0.6, 0.8];
  const V: [number, number] = [0.8, -0.6];
  const BAR = 3;
  const read = (p: Proposal): Array<{ what: string; seg: Seg | undefined; d: [number, number] }> => [
    { what: 'throat chest', seg: fixed(p, 'throat', 'chest')[0], d: U },
    { what: 'coat chest', seg: fixed(p, 'coat', 'chest')[0], d: U },
    { what: 'coat hip', seg: fixed(p, 'coat', 'hip')[0], d: U },
    { what: 'skirt waist', seg: fixed(p, 'skirt', 'hip')[0], d: V },
  ];
  const within = (p: Proposal): boolean => read(p).every((r) => r.seg !== undefined && off(r.seg, r.d) <= BAR);
  const shown = (p: Proposal): string => read(p).map((r) => `${r.what} ${JSON.stringify(r.seg ?? null)} ${r.seg === undefined ? '-' : off(r.seg, r.d).toFixed(2)} deg`).join('; ');
  // Issue #262: the skirt (art from y 150, under the chest) hangs from the waist and drafts no chest segment, on this line or any.
  const want = '[81,84],[100,110] [52,46],[118,134] [118,134],[190,230] [120,164],[146,144]';
  const got = read(kp).map((r) => (r.seg === undefined ? 'none' : `${JSON.stringify(r.seg[1])},${JSON.stringify(r.seg[2])}`)).join(' ');
  // The planted input: the same bones, the segments as the draft before this card wrote them.
  const old: Proposal = {
    ...kp,
    meshes: {
      ...kp.meshes,
      throat: { ...kp.meshes.throat, segments: [['chest', [65, 88], [65, 110]], ...(kp.meshes.throat?.segments ?? []).slice(1)] },
      coat: { ...kp.meshes.coat, segments: [['chest', [100, 52], [100, 130]], ['hip', [100, 130], [100, 250]]] },
      skirt: { ...kp.meshes.skirt, segments: [['chest', [100, 80], [100, 130]], ['hip', [114, 155], [206, 155]], ...(kp.meshes.skirt?.segments ?? []).slice(2)] },
    },
  };
  const note = kp.notes.find((n) => n.startsWith('trunk segments ('));
  say(
    'PR86_WITH_THE_TRUNK_JOINTS_THE_TRUNK_SEGMENTS_RUN_ALONG_NECK_TO_HIP_AND_THE_WAIST_ACROSS_IT',
    got === want &&
      fixed(kp, 'skirt', 'chest').length === 0 &&
      within(kp) &&
      !within(old) &&
      read(old).every((r) => r.seg !== undefined && off(r.seg, r.d) > 36) &&
      note === "trunk segments (throat, coat, skirt): laid along neck -> hip, the line the chest was placed on (36.9 degrees off the screen's downward vertical, positive towards +x): each [bone, from, to] segment the rule drafts down the screen runs along that line instead, and the waist segment across it" &&
      refusals(() => checkProposal(Pl, kp)) === null,
    `with the joints: ${shown(kp)}; the planted draft before this card: ${shown(old)}; bar ${BAR} deg; note ${JSON.stringify(note ?? null)}; loads: ${codes(refusals(() => checkProposal(Pl, kp)))}`,
    'issue #243: the weights are measured from these segments, so on a leaning or lying trunk a segment down the screen weights the page, not the body; with the joints the bones already run along neck -> hip, and the segments now run where the bones do',
  );

  // Without keypoints the rule places the trunk (neck part: half way from the chin 58 to the throat's bottom 82 -> y 70 on
  // the eye axis 65; hip: the skirt's top 136 + 0.14 * 50 = 143 at its box's centre x 160; chest (160, 106.5)) and the
  // segments are today's verticals: throat [65, 88] -> [65, 106] (106.5 rounds to even), coat [160, 52] -> [160, 123] ->
  // [160, 243], and the skirt's waist [114, 148] -> [206, 148] — its art starts at 136, under the chest, so since issue
  // #262 it drafts no chest segment. On the standing figure with its joints the line is upright, (100, 98) -> (100, 160),
  // and the boxes are tight on the art, so the line's draft is the screen's to the byte: the waist [67, 165] -> [133, 165]
  // (60 + 0.09 * 80 = 67.2, 60 + 0.91 * 80 = 132.8). A neck joint on the hips' midpoint declares no line: the screen's
  // draft runs, and the note says why; there the chest is (130, 150), the skirt's art starts above it, and it keeps
  // [130, 120] -> [130, 130] (chest - 30 down to hip - 20).
  const no = propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const segsOf = (p: Proposal, ms: readonly string[]): string => ms.map((m) => JSON.stringify((p.meshes[m]?.segments ?? []).filter((q) => typeof q !== 'string'))).join(' ');
  const noWant = '[["chest",[65,88],[65,106]],["head",[65,52],[65,2]]] [["chest",[160,52],[160,123]],["hip",[160,123],[160,243]]] [["hip",[114,148],[206,148]]]';
  const Ps = readPartSet(poseDir(dir, 'standing', dependencies));
  const st = propose(Ps, poseJoints('standing'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const stWant = '[["hip",[67,165],[133,165]]]';
  const onePoint = propose(Pl, poseJoints('leaning', (k) => (k.people[0].joints.neck = { state: 'observed', at: [130, 150] })), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const oneWant = '[["chest",[65,168],[65,150]],["head",[65,52],[65,2]]] [["chest",[130,52],[130,130]],["hip",[130,130],[130,250]]] [["chest",[130,120],[130,130]],["hip",[114,155],[206,155]]]';
  const oneNote = "trunk segments: neck and hip are one point, [130.0, 150.0], so neck -> hip declares no line; the trunk parts' segments are drafted down the screen, as without keypoints";
  // Issue #270: the breath is a fraction of neck -> hip; on the neck-on-the-hips plant both are written at [130, 150],
  // the trunk has no length, and the breath keeps the reference's 1.3 with a note naming the two bones — never a
  // length invented for it. The same leaning figure with its joints as given gets the fraction of its own run, the
  // distance between the two written bones, not of its height on the screen: neck [70, 70] -> hip [130, 150] is a
  // 3-4-5 run, (60, 80), 100 px, so 2.50 px peak to peak, amp 1.25, by hand.
  const breathNote = (p: Proposal): string => p.notes.find((n) => n.startsWith('breath:')) ?? 'no breath note';
  const breathAmp = (p: Proposal): number | null => {
    const t = p.motion.tracks.find((x) => 'bone' in x && x.bone === 'chest' && x.prop === 'translatey');
    return t === undefined ? null : (t as { amp: number }).amp;
  };
  const leanAt = (p: Proposal, n: string): [number, number] => (p.bones.find((b) => 'name' in b && b.name === n) as { at: [number, number] }).at;
  const leanP = propose(Pl, Jl, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const [ln, lh] = [leanAt(leanP, 'neck'), leanAt(leanP, 'hip')];
  const leanLen = Math.hypot(lh[0] - ln[0], lh[1] - ln[1]);
  say(
    'PR98_A_TRUNK_OF_NO_LENGTH_KEEPS_THE_REFERENCE_BREATH_AND_SAYS_SO_AND_A_LEANING_ONE_BREATHES_ITS_OWN_RUN',
    breathAmp(onePoint) === 1.3 &&
      breathNote(onePoint) === "breath: neck [130, 150] -> hip [130, 150] are one point, so the trunk has no length to take a fraction of: chest translatey keeps the reference's amplitude 1.3 (2.60 px peak to peak), not 2.5 % of a torso — scale it to the figure" &&
      JSON.stringify([ln, lh]) === '[[70,70],[130,150]]' &&
      leanLen === 100 &&
      breathAmp(leanP) === 1.25 &&
      breathNote(leanP).includes(`of the torso's length, ${leanLen.toFixed(1)} px (neck [${ln[0]}, ${ln[1]}] -> hip [${lh[0]}, ${lh[1]}])`),
    `neck on the hips: amp ${breathAmp(onePoint)}, ${JSON.stringify(breathNote(onePoint))}; leaning with its joints: neck ${JSON.stringify(ln)} -> hip ${JSON.stringify(lh)}, ${leanLen.toFixed(3)} px, amp ${breathAmp(leanP)}, ${JSON.stringify(breathNote(leanP))}`,
    "issue #270: the breath's size is read off the trunk the proposal writes; a trunk of no length gives no size, and the rule falls back to the reference's amplitude by name rather than invent one, while a trunk along the page's diagonal breathes the fraction of its own run, not of its height on the screen",
  );
  say(
    'PR87_WITHOUT_A_TRUNK_LINE_THE_SEGMENTS_ARE_TODAYS_AND_AN_UPRIGHT_LINE_DRAFTS_THE_SAME_BYTES',
    segsOf(no, ['throat', 'coat', 'skirt']) === noWant &&
      !no.notes.some((n) => n.startsWith('trunk segments')) &&
      serializeProposal(no) === serializeProposal(propose(Pl, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) &&
      segsOf(st, ['skirt']) === stWant &&
      segsOf(onePoint, ['throat', 'coat', 'skirt']) === oneWant &&
      onePoint.notes.includes(oneNote) &&
      !onePoint.notes.some((n) => n.startsWith('trunk segments (')),
    `without keypoints: ${segsOf(no, ['throat', 'coat', 'skirt'])}; standing with its joints: ${segsOf(st, ['skirt'])}; neck on the hips: ${segsOf(onePoint, ['throat', 'coat', 'skirt'])}, ${JSON.stringify(onePoint.notes.find((n) => n.startsWith('trunk segments')) ?? null)}`,
    'the default path is the old one byte for byte; the line generalises the vertical draft rather than replacing it, so an upright trunk writes what it wrote; and a line through one point has no direction, so nothing is invented for it',
  );
}

/**
 * Issue #250: the head's frame. The face fixture (fixtures/rig.ts): eye_r (20, 28) and eye_l (36, 16), (16, -12) as
 * drawn, a 3-4-5 bar of 20 px at atan2(12, 16) = 36.869898 degrees, midpoint (28, 22); along the bar u = (0.8, -0.6),
 * down the face n = (0.6, 0.8). The mouth is an 8x4 block at (30, 36): its blob centroid in index coordinates is
 * (33.5, 37.5), (5.5, 15.5) off the midpoint, so down = (5.5 * 0.6 + 15.5 * 0.8) / 20 = 0.785. There is no nose part.
 */
function runHeadFrameCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { buildRig, refusals }: ProposeSuiteDependencies,
): void {
  const cfgOf = (moveEyeL?: [number, number]): Record<string, unknown> => {
    const c = faceConfig();
    if (moveEyeL !== undefined) (c.bones as Array<{ name?: string; at?: [number, number] }>).find((b) => b.name === 'eye_l')!.at = moveEyeL;
    return c;
  };
  const P = new PartSet(faceParts(), faceImages());
  const notes = headFrameNotes(P, parseConfig(cfgOf()).bones);
  const rig = buildRig(parseConfig(cfgOf()), faceParts(), faceImages());
  const roll = /roll (-?[0-9.]+) degrees/.exec(notes[0] ?? '')?.[1];
  const wantBar =
    "head frame: the bar runs through eye_r [20.0, 28.0] and eye_l [36.0, 16.0], the eye bones' origins, 20.000 px; roll 36.870 degrees (Spine's, counter-clockwise) — the line the rig turns the face bones to and declares as invariants.axes; eye midpoint [28.0, 22.0]";
  const wantPitch = `head pitch: the nose sits — (not read: no part tagged nose) of the way from the eye midpoint to the mouth (frontal 0.474..0.630); the stem, eye midpoint -> mouth, is 0.785 of the bar (frontal 0.510..0.675); frontal ranges read on ${FRONTAL_REFERENCE.faces.join(', ')}; the turn is not reported (src/propose.ts FRONTAL_REFERENCE says why)`;
  // Planted: eye_l's bone moved onto eye_r's row, its part left where it is. The frame follows the bones the rig turns
  // the face to, not the parts, so the roll reads 0 — as the rig's line does.
  const level = headFrameNotes(P, parseConfig(cfgOf([36, 28])).bones);
  const levelRig = buildRig(parseConfig(cfgOf([36, 28])), faceParts(), faceImages());
  const hf = headFrame([[20, 28], [36, 16]], 64, { nose: { missing: 'none' }, mouth: { part: 'mouth', at: [33.5, 37.5] } }, [], { missing: 'none' });
  say(
    'PR88_THE_HEAD_FRAMES_ROLL_IS_THE_LINE_THE_RIG_TURNS_THE_FACE_BONES_TO_AND_A_MISSING_NOSE_IS_NAMED',
    notes.length === 2 &&
      notes[0] === wantBar &&
      notes[1] === wantPitch &&
      hf.roll === rig.faceAxis.degrees &&
      pyRound(hf.roll, 6) === FACE_EXPECT.degrees &&
      level[0].includes('roll 0.000 degrees') &&
      levelRig.faceAxis.degrees === 0 &&
      refusals(() => headFrameNotes(P, parseConfig(cfgOf()).bones)) === null,
    `notes ${JSON.stringify(notes)}; headFrame's roll ${hf.roll}, the rig's face axis ${rig.faceAxis.degrees}; planted, eye_l's bone on eye_r's row: ${JSON.stringify(/roll [^ ]+ degrees/.exec(level[0])?.[0] ?? null)}, the rig's ${levelRig.faceAxis.degrees} (roll read ${roll ?? 'none'})`,
    "issue #250: the roll has one derivation — the line through the eye bones' origins as written, the line the rig turns the five face bones to and declares for rigc's A51 — so the frame propose notes cannot disagree with the rig; a feature with no part is named, never estimated",
  );

  // Level eyes (10, 20) and (30, 20) on a 64 px canvas: bar 20, u = (1, 0), n = (0, 1), midpoint (20, 20). A nose at
  // (24, 28) is 4 px across and 8 px down: side 0.2, down 0.4, skew atan2(0.2, 0.4) = 26.565051 degrees. The image-left
  // eyewhite is 4 px wide (pixel centres 8.5..11.5, 3 px), the image-right 6 px (27.5..32.5, 5 px): 3 / 5 = 0.6. The
  // face row runs x 5..39 (centres 5.5..39.5): 14.5 left of the midpoint, 19.5 right, 14.5 / 19.5 = 0.743590.
  const rect = (x0: number, x1: number, y: number): ReturnType<typeof newMask> => {
    const m = newMask(64, 64);
    for (let x = x0; x <= x1; x++) m.data[y * 64 + x] = 1;
    return m;
  };
  const read = (nose: [number, number], eyes: [[number, number], [number, number]]): ReturnType<typeof headFrame> =>
    headFrame(eyes, 64, { nose: { part: 'nose', at: nose }, mouth: { missing: 'no part tagged mouth' } }, [
      { part: 'ew_l', mask: rect(8, 11, 20), eye: [10, 20] },
      { part: 'ew_r', mask: rect(27, 32, 20), eye: [30, 20] },
    ], { part: 'face', mask: rect(5, 39, 20) });
  const off = read([24, 28], [[10, 20], [30, 20]]);
  const swapped = read([24, 28], [[30, 20], [10, 20]]);
  const onStem = read([20, 28], [[10, 20], [30, 20]]);
  const fig = (h: ReturnType<typeof headFrame>): string =>
    `nose ${'missing' in h.nose ? h.nose.missing : `${pyRound(h.nose.side, 6)}/${pyRound(h.nose.down, 6)}/${pyRound(h.nose.skew, 6)}`}; mouth ${'missing' in h.mouth ? h.mouth.missing : 'read'}; eyewhites ${'missing' in h.eyeWidths ? h.eyeWidths.missing : pyRound(h.eyeWidths.ratio, 6)}; face ${'missing' in h.faceHalves ? h.faceHalves.missing : pyRound(h.faceHalves.ratio, 6)}; nose along ${h.noseAlongStem}`;
  const want = 'nose 0.2/0.4/26.565051; mouth no part tagged mouth; eyewhites 0.6; face 0.74359; nose along null';
  say(
    'PR89_THE_TURN_FIGURES_READ_A_SYNTHETIC_OFFSET_STEM_BY_HAND_AND_A_STEM_ON_THE_PERPENDICULAR_READS_0',
    fig(off) === want && fig(swapped) === want && off.roll === 0 && 'side' in onStem.nose && onStem.nose.side === 0 && onStem.nose.skew === 0,
    `offset: ${fig(off)}; eyes handed right first: ${fig(swapped)}; nose on the perpendicular: ${fig(onStem)}`,
    "issue #250's T construction: the stem's skew off the bar's perpendicular, the eyewhites' widths and the face's halves along the bar; computed and controlled here, written by propose only once a three-quarter face reads it in order (FRONTAL_REFERENCE)",
  );
}

/**
 * Issue #241: a leg chain for the legwear part when the keypoints give hip, knee and ankle. On the seated figure
 * (fixtures/poses.ts) `legs` is the thighs x 125..184, y 140..159 and the shins x 165..184, y 160..229; the knees
 * (175, 145) and (178, 150) and the ankles (175, 225) and (178, 225) all lie on that art, and the art runs unbroken
 * between each pair. On the standing figure, `legs` is {@link LEGS_APART} or {@link LEGS_JOINED}, with ankles added.
 */
function runLegChainCases(
  dir: string,
  Pe: PartSet,
  _Je: RigJoints,
  se: Proposal,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, jointNoteLines, poseJoints, readPartSet, refusals, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const still = "no idle track is written for it: the chain is drafted whatever the pose, and whether the legs move is the scene's to key or drive";
  const legBones = (p: Proposal): string[] => p.bones.filter((b) => 'chain' in b && b.chain.startsWith('leg')).map((b) => ('chain' in b ? b.chain : ''));
  const legTracks = (p: Proposal): number => p.motion.tracks.filter((t) => 'chain' in t && t.chain.startsWith('leg')).length;

  // Seated (issue #349): a chain per leg, each from its own side's joints — leg_r (90,145) -> (175,145), tip (175,225);
  // leg_l (110,145) -> (178,150), tip (178,225) — and each leg a limb cut at its knee from the one legs part, a region
  // per segment: the part has no mesh, so no hip stub, and it is not itself attached.
  const seNote = `legs (full:legwear): one chain per leg, leg_r and leg_l — both ankles lie on its art; each runs hip -> knee -> ankle from its side's joints, the two limbs split the part between them (each pixel to the leg whose bones pass nearest it), and ${still}`;
  const seKnee = 'r_knee observed at [175.0, 145.0]: used as given for chain leg_r, link 1 (the ankle lies on legs)';
  const seMesh = JSON.stringify(se.meshes.legs ?? null);
  const unread = jointNoteLines(se).find((n) => n.startsWith('no rule reads ')) ?? '';
  const seLimbs = `${limbText(se, 'leg_r')}; ${limbText(se, 'leg_l')}`;
  say(
    'PR82_WITH_HIPS_KNEES_AND_ANKLES_THE_LEGWEAR_PART_IS_CUT_INTO_A_LIMB_PER_LEG',
    boneAt(se.bones, 'leg_r') === '[[90,145],[175,145]]->[175,225]' &&
      boneAt(se.bones, 'leg_l') === '[[110,145],[178,150]]->[178,225]' &&
      seLimbs === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee; thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      ['thigh_r', 'shin_r', 'thigh_l', 'shin_l'].map((n) => se.regions[n]).join(',') === 'leg_r0,leg_r1,leg_l0,leg_l1' &&
      seMesh === 'null' &&
      !('legs' in se.regions) &&
      legTracks(se) === 0 &&
      se.notes.includes(seNote) &&
      jointNoteLines(se).includes('chain leg_r: link 0 is the r_hip joint, [90.0, 145.0]') &&
      jointNoteLines(se).includes(seKnee) &&
      !/knee|ankle/.test(unread) &&
      propose(Pe, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).regions.legs === 'hip' &&
      refusals(() => checkProposal(Pe, se)) === null,
    `leg_r ${boneAt(se.bones, 'leg_r')}, leg_l ${boneAt(se.bones, 'leg_l')}; limbs ${seLimbs}; legs mesh ${seMesh}, region ${se.regions.legs ?? 'none'}; ${legTracks(se)} leg track(s); the rule note ${se.notes.includes(seNote) ? 'as written' : 'ABSENT'}; r_knee ${JSON.stringify(jointNoteLines(se).find((n) => n.startsWith('r_knee')))}; without joints legs rides ${propose(Pe, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).regions.legs}; loads ${codes(refusals(() => checkProposal(Pe, se)))}`,
    'issue #241 placed a seated figure\'s legs from its hips, knees and ankles; issue #349 cuts each leg at its knee into a thigh and a shin, each rigid on its link, where #241 meshed the part on one chain with a hip stub that pinned the thigh — the knees and ankles are named as used, and no chain carries an idle track',
  );

  // Standing, legs apart: r (90,160) -> (92,230), tip (88,285); l (110,160) -> (108,230), tip (112,285). Stubs: d_r =
  // (2, 70) / 70.03 = (0.0286, 0.9996): (89.60, 146.01) -> (90, 146) to (90.06, 162.00) -> (90, 162); d_l mirrors it
  // about x: (110, 146) to (110, 162). Box 36x95: grid max(5, round(3.6)) = 5, r 3. Joined at the knees: one chain
  // through (100, 160), (100, 230), (100, 285), its stub straight down, (100, 146) to (100, 162).
  const ankles = (k: KeypointJson): void => {
    k.people[0].joints.r_ankle = { state: 'observed', at: [88, 285] };
    k.people[0].joints.l_ankle = { state: 'observed', at: [112, 285] };
  };
  const Ja = poseJoints('standing', ankles);
  const dApart = join(dir, 'legs-apart');
  const dJoined = join(dir, 'legs-joined');
  writeProposeFixture(dApart, [...POSES.standing.parts, LEGS_APART], POSES.standing.rig);
  writeProposeFixture(dJoined, [...POSES.standing.parts, LEGS_JOINED], POSES.standing.rig);
  const Pa = readPartSet(dApart);
  const Pj = readPartSet(dJoined);
  // The reference's grid rule (issue #265), under which the box arithmetic above derives grid 5.
  const apart = propose(Pa, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const joined = propose(Pj, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const apartNote = `legs (full:legwear): one chain per leg, leg_r and leg_l — both ankles lie on its art; each runs hip -> knee -> ankle from its side's joints, the two limbs split the part between them (each pixel to the leg whose bones pass nearest it), and ${still}`;
  const legLimbs = (p: Proposal): string => `${limbText(p, 'leg_r')}; ${limbText(p, 'leg_l')}`;
  const wantLimbs = 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee; thigh_l legs leg_l0 | shin_l legs leg_l1 knee';
  say(
    'PR83_A_LEGWEAR_PART_GETS_A_CHAIN_AND_A_LIMB_PER_LEG_WHETHER_ITS_ART_SEPARATES_THE_LEGS_OR_NOT',
    [apart, joined].every(
      (p) =>
        legBones(p).join(',') === 'leg_r,leg_l' &&
        boneAt(p.bones, 'leg_r') === '[[90,160],[92,230]]->[88,285]' &&
        boneAt(p.bones, 'leg_l') === '[[110,160],[108,230]]->[112,285]' &&
        legLimbs(p) === wantLimbs &&
        !('legs' in p.meshes) &&
        p.notes.includes(apartNote),
    ) &&
      jointNoteLines(apart).includes('l_ankle observed at [112.0, 285.0]: used as given for chain leg_l, the tip (the ankle lies on legs)') &&
      legTracks(apart) + legTracks(joined) === 0 &&
      refusals(() => checkProposal(Pa, apart)) === null &&
      refusals(() => checkProposal(Pj, joined)) === null,
    `apart: ${legBones(apart).map((c) => `${c} ${boneAt(apart.bones, c)}`).join(', ')}, limbs ${legLimbs(apart)}; joined at the knees: ${legBones(joined).map((c) => `${c} ${boneAt(joined.bones, c)}`).join(', ')}, limbs ${legLimbs(joined)}; loads ${codes(refusals(() => checkProposal(Pa, apart)))} / ${codes(refusals(() => checkProposal(Pj, joined)))}`,
    'issue #241 drafted one chain through the midpoints when the legs touched, because two chains in one mesh tear the art where they meet; issue #349 cuts the part instead — each pixel to the leg whose bones pass nearest it — so two legs are two limbs whether the art separates them or not, and no midpoint chain stands for both',
  );

  // Negative: the seated figure with neither knee listed has no complete leg — no chain, and legs is the trunk rule's
  // region with the note it always had; the knees and ankles stay on the unread line. The same with the legs apart and
  // no ankles listed (the standing file as written).
  const noKnees = propose(Pe, poseJoints('seated', (k) => {
    delete k.people[0].joints.r_knee;
    delete k.people[0].joints.l_knee;
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const noAnkles = propose(Pa, poseJoints('standing'), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const plain = (p: Proposal): boolean =>
    legBones(p).length === 0 && p.regions.legs === 'hip' && !('legs' in p.meshes) && p.notes.includes('legs (full:legwear): no rule -> region on hip') && !p.notes.some((n) => n.includes('leg chain') || n.startsWith('chain leg'));
  const noKneesUnread = jointNoteLines(noKnees).find((n) => n.startsWith('no rule reads ')) ?? '';
  say(
    'PR84_WITHOUT_A_LEG_S_HIP_KNEE_AND_ANKLE_THE_LEGWEAR_PART_KEEPS_THE_TRUNK_RULE_AND_ITS_NOTE',
    plain(noKnees) && plain(noAnkles) && noKneesUnread.includes('r_knee missing (not listed), r_ankle observed at [175.0, 225.0], l_knee missing (not listed), l_ankle observed at [178.0, 225.0]'),
    `seated without knees: ${legBones(noKnees).length} leg chain(s), legs ${noKnees.regions.legs ?? 'not a region'}; ${JSON.stringify(noKneesUnread)}; standing apart without ankles: ${legBones(noAnkles).length} leg chain(s), legs ${noAnkles.regions.legs ?? 'not a region'}`,
    'the rule runs only on a complete leg; with less, nothing is drafted and nothing new is said, so a keypoint file without the leg joints proposes what it proposed before the rule existed',
  );

  // One complete leg: r_knee unlisted on the legs-apart figure drafts leg_l alone, and its note says why no r leg is
  // bound. r_ankle moved to (150, 285): the nearest art is x 117, 33 px off (over 15), so no leg is drafted and one note
  // says why, beside the trunk rule's.
  const oneLeg = propose(Pa, poseJoints('standing', (k) => {
    ankles(k);
    delete k.people[0].joints.r_knee;
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offAnkle = propose(Pa, poseJoints('standing', (k) => {
    ankles(k);
    k.people[0].joints.r_ankle = { state: 'observed', at: [150, 285] };
  }), undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offWhy = 'legs: no leg chain — r_ankle at [150.0, 285.0] lies on the art of no legwear part within 15 px, so it does not say which part its leg is; the trunk rule places it';
  say(
    'PR85_ONE_COMPLETE_LEG_DRAFTS_ITS_SIDE_AND_AN_ANKLE_OFF_EVERY_LEGWEAR_PART_DRAFTS_NONE_AND_SAYS_WHY',
    legBones(oneLeg).join(',') === 'leg_l' &&
      boneAt(oneLeg.bones, 'leg_l') === '[[110,160],[108,230]]->[112,285]' &&
      limbText(oneLeg, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      limbText(oneLeg, 'leg_r') === 'none' &&
      !('legs' in oneLeg.meshes) &&
      oneLeg.notes.includes(`legs (full:legwear): one leg chain, leg_l, hip -> knee -> ankle from the l joints — l_ankle lies on its art and no r leg is bound to it (r_knee has no position); ${still}`) &&
      legBones(offAnkle).length === 0 &&
      offAnkle.regions.legs === 'hip' &&
      offAnkle.notes.includes(offWhy) &&
      offAnkle.notes.includes('legs (full:legwear): no rule -> region on hip'),
    `r_knee unlisted: ${legBones(oneLeg).map((c) => `${c} ${boneAt(oneLeg.bones, c)}`).join(', ')}, ${JSON.stringify(oneLeg.notes.find((n) => n.startsWith('legs (full:legwear): one')))}; r_ankle off the art: ${legBones(offAnkle).length} chain(s), ${JSON.stringify(offAnkle.notes.find((n) => n.startsWith('legs: ')))}`,
    'a leg is placed from its own three joints or not at all, as an arm is; where a complete leg ends on no legwear part the joints do not say which part it moves, so nothing is drafted and the note names the ankle and the tolerance it missed',
  );

  // PR525 — issue #517: a shoe layer `shoes` (full:footwear) on the legs-apart figure, the right shoe x 80..95 and the
  // left x 104..119, y 270..289 (2 x 16 x 20 = 640 px). Both ankles, (88, 285) and (112, 285), lie on it and on their
  // leg's art, so the feet are drafted as before. The mutant moves l_knee to (122, 230) and l_ankle to (122, 285): the
  // ankle is 5 px right of the left leg (x 106..117), so the leg is still bound to `legs`, and 3 px right of the left
  // shoe, so it still binds `shoes`; but the shin bone is vertical, so the joint line is y = 285 (pixel rows 284 and
  // 285), and the leg_l art on it ends at x 119 — the pixel centre 119.5, 2.5 px from the joint, over the 1 px the cap
  // reads. Row 284 is read first, so the pixel is [119, 284]. No foot is drafted for either leg (one shoe layer), and
  // the LINT names foot_l with that distance; nothing is moved onto the art.
  const SHOES: ProposeFixturePart = { name: 'shoes', from: 'full:footwear', x: 80, y: 270, w: 40, h: 20, colour: [60, 40, 30], rects: [[80, 270, 16, 20], [104, 270, 16, 20]] };
  const dShoes = join(dir, 'legs-shoes');
  writeProposeFixture(dShoes, [...POSES.standing.parts, LEGS_APART, SHOES], POSES.standing.rig);
  const Ps = readPartSet(dShoes);
  const shod = proposeWithBasis(Ps, Ja, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offJ = poseJoints('standing', (k) => {
    ankles(k);
    k.people[0].joints.l_knee = { state: 'observed', at: [122, 230] };
    k.people[0].joints.l_ankle = { state: 'observed', at: [122, 285] };
  });
  const unshod = proposeWithBasis(Ps, offJ, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const offLint = lint(Ps, unshod.proposal, offJ, unshod.draftLint).findings.filter((f) => f.kind === 'limb-joint-off-art').map(lintLine);
  const wantLint =
    'LINT foot_l at [122, 285], the l_ankle joint and leg_l1\'s tip, lies on none of leg_l\'s art within 1 px along its joint line (the nearest of it on that line is the pixel [119, 284], 2.5 px from the joint), ' +
    'so assemble could not size the ankle\'s cap (ASSEMBLE_LIMB_JOINT_ON_ART): leg_l is drafted without its ankle cut and shoes stays one part — move the l_ankle keypoint onto the art of the leg or of shoes, then re-run propose';
  say(
    'PR525_AN_ANKLE_OFF_ITS_LEG_S_ART_ALONG_THE_JOINT_LINE_DRAFTS_THE_LEGS_WITHOUT_THE_FOOT_CUT_AND_A_LINT_NAMES_THE_DISTANCE',
    limbText(shod.proposal, 'leg_r') === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee | foot_r shoes foot_r ankle' &&
      limbText(shod.proposal, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee | foot_l shoes foot_l ankle' &&
      shod.draftLint.length === 0 &&
      limbText(unshod.proposal, 'leg_r') === 'thigh_r legs leg_r0 | shin_r legs leg_r1 knee' &&
      limbText(unshod.proposal, 'leg_l') === 'thigh_l legs leg_l0 | shin_l legs leg_l1 knee' &&
      !unshod.proposal.bones.some((b) => 'name' in b && b.name.startsWith('foot_')) &&
      'shoes' in unshod.proposal.regions &&
      offLint.length === 1 &&
      offLint[0] === wantLint &&
      refusals(() => checkProposal(Ps, unshod.proposal)) === null,
    `on the shoes: ${limbText(shod.proposal, 'leg_r')}; ${limbText(shod.proposal, 'leg_l')}, ${shod.draftLint.length} off; l_ankle at (122, 285): ${limbText(unshod.proposal, 'leg_r')}; ${limbText(unshod.proposal, 'leg_l')}; shoes rides ${unshod.proposal.regions.shoes ?? 'nothing'}; ${offLint.join(' / ') || 'no LINT'}; loads ${codes(refusals(() => checkProposal(Ps, unshod.proposal)))}`,
    'issue #517: propose drafted a foot cut at an ankle keypoint off the leg\'s art, and assemble then refused the config it wrote (ASSEMBLE_LIMB_JOINT_ON_ART); the joint is read as the cap reads it, and an ankle off it drafts the legs without the cut and says how far off on that line, never a joint the keypoints did not give',
  );
}

export { runLegChainCases, runTrunkSegmentCases, runHeadFrameCases, runFringeFrameCases };
