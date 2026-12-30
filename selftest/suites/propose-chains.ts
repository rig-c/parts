import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { POSES } from '../../fixtures/poses.ts';
import { type ProposeFixturePart } from '../../fixtures/propose.ts';
import { RIDER_RIG, RIDER_STRIP, riderParts, riderRecipe } from '../../fixtures/rider.ts';
import { block } from '../../fixtures/rig.ts';
import { SQUEEZE_AMPS, SQUEEZE_TIPS, squeezeConfig, squeezeImages, squeezeParts } from '../../fixtures/squeeze.ts';
import { TEXTURE_STRETCH_CEILING } from '../../src/check.ts';
import { type SkeletonSections } from '../../src/config.ts';
import { parseKeypoints, toRigJoints } from '../../src/keypoints.ts';
import {
  type BoneCoverage, DEFAULT_GRID_RULE, draftPassingChainSigns, FIGURE_GRID_DIVISOR,
  FIGURE_GRID_IDLE_PX, GRID_RULES, HAND_MIN_OF_OTHER, lint, lintLine, type NearEmptyHandFinding,
  PartSet, type Proposal, propose, type ProposedChainTrack, serializeProposal,
} from '../../src/propose.ts';
import { pyFixed } from '../../src/pyfmt.ts';
import { encodePngBytes, type Raster } from '../../src/raster/index.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';

/**
 * Issue #400: when a wrist keypoint says a hand is present on a side (`r_wrist` or `l_wrist`) and that side's
 * `handwear` part holds fewer opaque pixels than the bar — `ceil(0.25 * other.opaque_px)` when the other `handwear`
 * part is present, or `ceil(w * w)` from the forearm width `w` read by `limbWidth` when it is not — `lint` names the
 * part, its tag, its opaque pixel count, the wrist keypoint and the bar.
 *
 * - Negative control: `standing` (`1200` vs `1200`, bar `300`), `seated` (`816` vs `816`, bar `204`) and `lying`
 *   (`1120` vs `1120`, bar `280`) each hold well above 25 % of the other handwear layer and emit 0 `near-empty-hand`
 *   findings; when `r_wrist` is missing (`at: null`), a 15-px `sleeve_a` emits 0 `near-empty-hand` findings.
 * - Positive control (other-hand bar): on `standing`, shrinking `sleeve_a` (`full:handwear-r`) to `3x5 = 15` px at
 *   `(29, 150)` around `r_wrist [30, 152]` while `sleeve_b` (`full:handwear-l`) holds `1200` px emits 1
 *   `near-empty-hand` finding with `opaquePx === 15` and `bar === 300` (`ceil(0.25 * 1200)`).
 * - Positive control (forearm-width bar): on `standing` with `sleeve_b` omitted, `coat` (`full:topwear`) added at
 *   `24,100 12x50` (12 px wide across the right forearm from `r_elbow [30, 130]` to `r_wrist [30, 152]`), and
 *   `sleeve_a` shrunk to `3x5 = 15` px, `lint` falls back to `ceil(12 * 12) = 144` px and emits 1 `near-empty-hand`
 *   finding with `bar === 144`.
 */
function runNearEmptyHandControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const root = temp('near-empty-hand');
  try {
    const runPose = (label: string, parts: ProposeFixturePart[], rig: { w: number; h: number }, kp: Record<string, unknown>): NearEmptyHandFinding[] => {
      const d = join(root, label);
      writeProposeFixture(d, parts, rig);
      const P = readPartSet(d);
      const kf = parseKeypoints(kp, label);
      const j = toRigJoints(kf, kf.people[0]!, rig.w, rig.h);
      const prop = propose(P, j, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      return lint(P, prop, j).findings.filter((f): f is NearEmptyHandFinding => f.kind === 'near-empty-hand');
    };
    const cleanPoses = (['standing', 'seated', 'lying'] as const).map((k) => [k, runPose(`clean-${k}`, POSES[k].parts, POSES[k].rig, POSES[k].keypoints).length] as const);
    const sliverParts = POSES.standing.parts.map((p) => (p.name === 'sleeve_a' ? { ...p, x: 29, y: 150, w: 3, h: 5 } : p));
    const otherFindings = runPose('sliver-other', sliverParts, POSES.standing.rig, POSES.standing.keypoints);
    const otherF = otherFindings[0] ?? null;
    const otherLine = otherF !== null ? lintLine(otherF) : '';
    const wantOtherLine =
      'LINT sleeve_a (full:handwear-r) holds 15 opaque px while r_wrist at [30.0, 152.0] says a hand is there — below the bar of 300 px (0.25 of sleeve_b (full:handwear-l), 1200 px): the hands may overlap in the other layer and leave finger slivers here';
    const missingWristKp = structuredClone(POSES.standing.keypoints) as { people: Array<{ joints: Record<string, unknown> }> };
    missingWristKp.people[0]!.joints.r_wrist = { state: 'missing' };
    const noWristFindings = runPose('sliver-no-wrist', sliverParts, POSES.standing.rig, missingWristKp);

    const widthParts: ProposeFixturePart[] = [
      ...sliverParts.filter((p) => p.name !== 'sleeve_b'),
      { name: 'coat', from: 'full:topwear', x: 24, y: 100, w: 12, h: 50, colour: [150, 60, 60] },
    ];
    const widthFindings = runPose('sliver-width', widthParts, POSES.standing.rig, POSES.standing.keypoints);
    const widthF = widthFindings[0] ?? null;
    const widthLine = widthF !== null ? lintLine(widthF) : '';
    const wantWidthLine =
      'LINT sleeve_a (full:handwear-r) holds 15 opaque px while r_wrist at [30.0, 152.0] says a hand is there — below the bar of 144 px (forearm width 12.0 px squared): the hands may overlap in the other layer and leave finger slivers here';

    say(
      'PR516_NEAR_EMPTY_HAND_LAYER_IS_NAMED_AGAINST_OTHER_HAND_OR_FOREARM_WIDTH_WHEN_WRIST_KEYPOINT_IS_PRESENT',
      HAND_MIN_OF_OTHER === 0.25 &&
        cleanPoses.every(([, n]) => n === 0) &&
        otherFindings.length === 1 &&
        otherF !== null &&
        otherF.part === 'sleeve_a' &&
        otherF.from === 'full:handwear-r' &&
        otherF.opaquePx === 15 &&
        otherF.wrist === 'r_wrist' &&
        JSON.stringify(otherF.wristAt) === '[30,152]' &&
        otherF.bar === 300 &&
        otherF.basis.kind === 'other-hand' &&
        otherF.basis.otherPart === 'sleeve_b' &&
        otherF.basis.otherPx === 1200 &&
        otherLine === wantOtherLine &&
        noWristFindings.length === 0 &&
        widthFindings.length === 1 &&
        widthF !== null &&
        widthF.bar === 144 &&
        widthF.basis.kind === 'forearm-width' &&
        widthF.basis.width === 12 &&
        widthLine === wantWidthLine,
      `clean poses: ${cleanPoses.map(([k, n]) => `${k}=${n}`).join(', ')}; with other hand (1200 px): ${otherFindings.length} finding(s), line ${JSON.stringify(otherLine)}; without r_wrist: ${noWristFindings.length} finding(s); forearm-width fallback (12 px): ${widthFindings.length} finding(s), line ${JSON.stringify(widthLine)}`,
      'issue #400: when both hands are drawn together and See-through puts both hands into one handwear layer while leaving a finger sliver in the other, a placed wrist keypoint exposes the near-empty handwear layer against 25 % of the other handwear layer (or forearm width squared when there is no other handwear layer)',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #391: a part wrapped round a tail the back hair recipe drafts rides the links its pixels overlap. On
 * fixtures/rider.ts, by hand: the strip's 312 px over the right tail all lie nearest link 1, `hairback_r0_1`, so its
 * mesh's one segment is that link, and nothing of the accessory rule (its bone, its pendant) is drafted; the knot's
 * 200 px over the cap all lie nearest the head's span, so it overlaps no link and stays the region on head the
 * accessory rule makes of the second headwear layer. Planted beside them: the strip moved off every tail (x 200..237,
 * right of the left tail's x 164..189) overlaps nothing and takes the accessory rule; the fixture proposed without the
 * recipe drafts no tail, so nothing rides; and the strip renamed to a name that says nothing of tails rides the same
 * link — the link is read off the overlap, never off the part's name.
 */
function runRiderProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const root = temp('rider-propose');
  try {
    const at = (label: string, strip = RIDER_STRIP): PartSet => {
      const d = join(root, label);
      writeProposeFixture(d, riderParts(strip), RIDER_RIG);
      return readPartSet(d);
    };
    const prop = propose(at('on'), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const rides = (pr: Proposal, part: string): string[] => pr.notes.filter((n) => n.startsWith(`${part} (`) && n.includes('wraps a tail'));
    const segs = (pr: Proposal, part: string): string => JSON.stringify(pr.meshes[part]?.segments ?? null);
    const accessory = (pr: Proposal): string[] => pr.bones.flatMap((b) => ('name' in b ? [b.name] : [b.chain])).filter((n) => n.startsWith('hairpin'));
    const note = rides(prop, 'strip')[0] ?? '';
    say(
      'PR490_A_STRIP_ON_A_DRAFTED_TAIL_RIDES_THE_ONE_LINK_ITS_PIXELS_OVERLAP_AND_A_PART_ON_NO_LINK_STAYS_ON_HEAD',
      segs(prop, 'strip') === '["hairback_r0_1"]' &&
        !('strip' in prop.regions) &&
        accessory(prop).length === 0 &&
        note.includes('312 of its 456 px') &&
        note.includes('hairback_r0_1 312 px') &&
        prop.regions.knot === 'head' &&
        !('knot' in prop.meshes) &&
        rides(prop, 'knot').length === 0,
      `strip: segments ${segs(prop, 'strip')} (want ["hairback_r0_1"]), accessory bones ${JSON.stringify(accessory(prop))} (want none), note "${note.slice(0, 150)}…"; knot: region ${String(prop.regions.knot)} (want head), rider note ${rides(prop, 'knot').length === 0 ? 'absent' : 'WRITTEN'}`,
      "issue #391: under the recipe the tails move by the world, and a ribbon on head stays where the tail was; the strip's 312 px over the tail (26 columns x 12 rows) fall nearest link 1 and none nearest link 0, which ends 30 rows above it, so link 1 is the one segment; the knot lies on the head's span only and is the negative that must not move",
    );

    const off = propose(at('off', { ...RIDER_STRIP, x: 200 }), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const plain = propose(at('plain'), undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const renamed = propose(at('renamed', { ...RIDER_STRIP, name: 'band7' }), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const offSegs = segs(off, 'strip');
    say(
      'PR491_A_STRIP_OVER_NO_LINK_OR_WITHOUT_THE_RECIPE_TAKES_THE_ACCESSORY_RULE_AND_THE_LINK_IS_READ_OFF_THE_OVERLAP_NOT_THE_NAME',
      rides(off, 'strip').length === 0 &&
        !offSegs.includes('hairback') &&
        accessory(off).includes('hairpin') &&
        rides(plain, 'strip').length === 0 &&
        accessory(plain).includes('hairpin') &&
        segs(renamed, 'band7') === '["hairback_r0_1"]' &&
        rides(renamed, 'band7').length === 1,
      `strip at x 200..237: rider note ${rides(off, 'strip').length === 0 ? 'absent' : 'WRITTEN'}, segments ${offSegs.slice(0, 80)}, accessory bones ${JSON.stringify(accessory(off))}; without the recipe: rider note ${rides(plain, 'strip').length === 0 ? 'absent' : 'WRITTEN'}, accessory bones ${JSON.stringify(accessory(plain))}; renamed band7 on the tail: segments ${segs(renamed, 'band7')}`,
      'the planted negatives: a part over no link is not moved off its rule, the rule runs only where the recipe drafts a tail, and the name carries nothing — the overlap is the only input',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #314: two keyed chains on one lattice that swing into each other. On fixtures/squeeze.ts, by hand: the tips
 * stand at x 31 and 70 on one row, 39 px apart, and the proposer's mirror keys hairback_l at minus hairback_r's
 * amplitudes, link for link — opposed. The figures themselves are the rig stage's lattice and weights posed, never
 * typed in: the control holds them to check's bar (the pair above it, each chain alone and the one-sign reading at or
 * below it) and the check suite holds the predicted edge to the one `check` fails (CK241). Planted beside it: the same
 * pair with one sign is silent; with one chain's amplitudes doubled, past the bar alone, the pair is still named and
 * only the drop that leaves a passing chain is offered; under rule "heat" the pair is said not read.
 */
function runSqueezeControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const P = new PartSet(squeezeParts(), squeezeImages());
  const spec = (sign: 1 | -1, heat = false): SkeletonSections => {
    const c = squeezeConfig(sign) as unknown as SkeletonSections;
    return heat ? { ...c, meshes: { hair: { ...c.meshes.hair, rule: 'heat' } } } : c;
  };
  const opposed = lint(P, spec(-1));
  const same = lint(P, spec(1));
  const heat = lint(P, spec(-1, true));
  // Planted: hairback_l's amplitudes doubled, so it alone is past the bar — the pair is still named, and "drop one
  // chain" names the one whose removal leaves a passing chain, never the other.
  const heavySpec = spec(-1);
  const heavyRun = lint(P, { ...heavySpec, motion: { ...heavySpec.motion, tracks: heavySpec.motion.tracks.map((t) => ('chain' in t && t.chain === 'hairback_l' ? { ...t, amps: t.amps.map((a) => 2 * a) } : t)) } });
  const heavyF = heavyRun.findings.find((x) => x.kind === 'squeeze');
  const heavy = heavyF !== undefined && heavyF.kind === 'squeeze' ? heavyF : null;
  const heavyLine = heavyF === undefined ? '' : lintLine(heavyF);
  const fired = opposed.findings.filter((f) => f.kind === 'squeeze');
  const f = fired[0];
  const line = fired.length > 0 ? lintLine(f) : '';
  const sq = f !== undefined && f.kind === 'squeeze' ? f : null;
  const tops = sq === null ? [] : sq.vertices.map((v) => v.weights[0]?.bone);
  const cov = (n: string): BoneCoverage | undefined => opposed.coverage.find((c) => c.bone === n);
  const ceiling = TEXTURE_STRETCH_CEILING;
  say(
    'PR120_TWO_CHAINS_ON_ONE_LATTICE_SWUNG_INTO_EACH_OTHER_ARE_A_LINT_LINE_WITH_EACH_REMEDY_S_FIGURE_AND_ONE_SIGN_IS_SILENT',
    fired.length === 1 &&
      opposed.findings.length === 1 &&
      sq !== null &&
      sq.mesh === 'hair' &&
      sq.a.chain === 'hairback_r' &&
      sq.b.chain === 'hairback_l' &&
      sq.tipGap === SQUEEZE_TIPS.l[0] - SQUEEZE_TIPS.r[0] &&
      sq.tipGap === 39 &&
      sq.both.severity > ceiling &&
      sq.aloneA <= ceiling &&
      sq.aloneB <= ceiling &&
      sq.turned !== null &&
      sq.turned <= ceiling &&
      JSON.stringify([...tops].sort()) === '["hairback_l2","hairback_r2"]' &&
      line.startsWith("LINT hairback_r and hairback_l on mesh 'hair' squeeze it: swung together, every other bone held, edge ") &&
      line.includes(`(max(ratio, 1/ratio) ${pyFixed(sq.both.severity, 3)}; <= ${ceiling} is required, check's TEXTURE_STRETCH bar)`) &&
      line.endsWith(
        `Their tips are 39.0 px apart and their amplitudes are opposed (hairback_r [${SQUEEZE_AMPS.join(', ')}], hairback_l [${SQUEEZE_AMPS.map((a) => -a).join(', ')}]), so their tips swing towards each other and apart: give both the same sign (then ${pyFixed(sq.turned, 3)}), or drop one chain`,
      ) &&
      line.includes(`; alone, hairback_r reads ${pyFixed(sq.aloneA, 3)} and hairback_l ${pyFixed(sq.aloneB, 3)}. `) &&
      heavy !== null &&
      heavy.aloneA <= ceiling &&
      heavy.aloneB > ceiling &&
      heavyLine.endsWith(heavy.turned !== null && heavy.turned <= ceiling ? `give both the same sign (then ${pyFixed(heavy.turned, 3)}), or drop hairback_l, which alone is past the bar too` : 'drop hairback_l, which alone is past the bar too') &&
      cov('hairback_r0')?.read.includes("squeeze with hairback_l on mesh 'hair'") === true &&
      cov('hairback_l2')?.read.includes("squeeze with hairback_r on mesh 'hair'") === true &&
      cov('hairback_r2')?.lint === 1 &&
      cov('hairback_l2')?.lint === 1 &&
      same.findings.length === 0 &&
      same.squeezeUnread.length === 0 &&
      heat.findings.length === 0 &&
      heat.squeezeUnread.join('|') === 'mesh "hair" (hairback_r and hairback_l) is weighted by rule "heat"; only the distance rule is read here',
    `opposed: ${opposed.findings.length} finding(s), ${JSON.stringify(line.slice(0, 260))}…; hairback_l doubled: alone ${heavy?.aloneA.toFixed(3)} / ${heavy?.aloneB.toFixed(3)}, ${JSON.stringify(heavyLine.slice(-110))}; both ${sq?.both.severity.toFixed(3)}, alone ${sq?.aloneA.toFixed(3)} / ${sq?.aloneB.toFixed(3)}, one sign ${sq?.turned?.toFixed(3)}, tips ${sq?.tipGap}, the edge's vertices ride ${tops.join(', ')}; one sign: ${same.findings.length} finding(s); rule heat: ${heat.squeezeUnread.join('|') || 'read'}`,
    "issue #314: a consumer's proposal mirrored the back hair's two chains on one mass 39 px apart and lint printed 0 lines, then check failed an edge between them at 15.3; the proposer holds every number that squeeze follows from, so the lint builds the rig stage's lattice and weights, swings the pair alone and holds it to check's own bar — and one sign, the examinee's remedy, is silent",
  );
}

/** #751: selection belongs to fresh drafting; the existing squeeze reader still names the planted defect. */
function runDraftChainSignControls(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { runCli, writeRigFixture }: ProposeSuiteDependencies,
): void {
  const P = new PartSet(squeezeParts(), squeezeImages());
  const fixture = (sign: 1 | -1): Proposal => {
    const c = squeezeConfig(sign) as unknown as SkeletonSections;
    return { bones: c.bones, meshes: c.meshes, regions: c.regions as Record<string, string>, motion: c.motion as Proposal['motion'], proposed_rig_scale: 0.5, notes: [] };
  };
  const opposed = fixture(-1), before = JSON.stringify(opposed);
  const selected = draftPassingChainSigns(P, opposed);
  const squeeze = (p: Proposal) => lint(P, p).findings.filter((f) => f.kind === 'squeeze');
  const fresh = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const planted: Proposal = { ...fresh, motion: { ...fresh.motion, tracks: fresh.motion.tracks.map((t) => 'chain' in t && t.chain === 'hairback_l' ? { ...t, amps: t.amps.map((a) => -a) } : t) } };
  const freshChains = fresh.motion.tracks.filter((t): t is ProposedChainTrack => 'chain' in t && ['hairback_r', 'hairback_l'].includes(t.chain));
  say('PR751_FRESH_DRAFT_USES_MEASURED_PASSING_SIGN_AND_FORCED_OPPOSITION_STILL_LINTS',
    squeeze(opposed).length === 1 && squeeze(selected).length === 0 && JSON.stringify(opposed) === before &&
    selected.notes.some((n) => n.startsWith('shared-mesh chain signs:') && n.includes(`<= ${TEXTURE_STRETCH_CEILING}`)) &&
    freshChains.length === 2 && freshChains.every((t) => JSON.stringify(t.amps) === JSON.stringify(SQUEEZE_AMPS)) &&
    fresh.notes.some((n) => n.startsWith('shared-mesh chain signs:')) && squeeze(fresh).length === 0 && squeeze(planted).length === 1 &&
    JSON.stringify(selected.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map(Math.abs) } : t)) === JSON.stringify(opposed.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map(Math.abs) } : t)),
    `fixture findings ${squeeze(opposed).length}->${squeeze(selected).length}; fresh ${squeeze(fresh).length}, forced opposed ${squeeze(planted).length}; chains ${JSON.stringify(freshChains)}, notes ${JSON.stringify(selected.notes)}`,
    'the normal draft is exercised through propose, not just the selector; restoring the opposed signs must still fire the unchanged reader, and selection preserves all timing/magnitudes and the supplied object');
  const same = fixture(1);
  const heavy = fixture(-1);
  heavy.motion = { ...heavy.motion, tracks: heavy.motion.tracks.map((t) => 'chain' in t ? { ...t, amps: t.amps.map((a) => 100 * a) } : t) };
  const heavyFinding = squeeze(heavy)[0];
  const unread = fixture(-1);
  unread.meshes = { hair: { ...unread.meshes.hair, rule: 'heat' } };
  say('PR751_CLEAN_UNREAD_AND_NEITHER_SIGN_PASSING_DRAFTS_ARE_UNCHANGED',
    draftPassingChainSigns(P, same) === same && draftPassingChainSigns(P, unread) === unread &&
    heavyFinding !== undefined && heavyFinding.turned !== null && heavyFinding.turned > TEXTURE_STRETCH_CEILING && draftPassingChainSigns(P, heavy) === heavy,
    `clean same object ${draftPassingChainSigns(P, same) === same}; unread same object ${draftPassingChainSigns(P, unread) === unread}; heavy current ${heavyFinding?.both.severity}, alternative ${heavyFinding?.turned}, unchanged ${draftPassingChainSigns(P, heavy) === heavy}`,
    '100x amplitudes are an extreme defect, not a new bar; an unread or non-passing alternative must not be guessed into a correction');
  const shared = fixture(-1);
  const left = shared.bones.find((b) => 'chain' in b && b.chain === 'hairback_r');
  if (left === undefined || !('chain' in left)) throw new Error('squeeze fixture lost its first chain');
  shared.bones = [...shared.bones, { ...left, chain: 'hairback_third' }];
  const mirrored = shared.motion.tracks.find((t) => 'chain' in t && t.chain === 'hairback_l');
  if (mirrored === undefined || !('chain' in mirrored)) throw new Error('squeeze fixture lost its opposed track');
  shared.motion = { ...shared.motion, tracks: [...shared.motion.tracks, { ...mirrored, chain: 'hairback_third', amps: [...mirrored.amps] }] };
  shared.meshes = { ...shared.meshes, other: { grid: 16, r: 8, segments: ['hairback_l', 'hairback_third'] } };
  const sharedParts = squeezeParts();
  const sharedImages = squeezeImages();
  sharedImages.set('other', sharedImages.get('hair') as Raster);
  const sharedP = new PartSet({ ...sharedParts, parts: [...sharedParts.parts, { ...sharedParts.parts[0], name: 'other' }] }, sharedImages);
  const sharedBefore = lint(sharedP, shared).findings.filter((f) => f.kind === 'squeeze');
  const sharedSelected = draftPassingChainSigns(sharedP, shared);
  say('PR751_A_PASSING_SIGN_FOR_ONE_MESH_MUST_NOT_BREAK_ANOTHER_SHARED_PAIR',
    sharedBefore.length === 1 && sharedBefore[0].mesh === 'hair' && sharedBefore[0].turned !== null && sharedBefore[0].turned <= TEXTURE_STRETCH_CEILING && sharedSelected === shared,
    `before ${sharedBefore.map((f) => f.mesh).join(',')}, passing local alternative ${sharedBefore[0]?.turned}; globally unchanged ${sharedSelected === shared}`,
    'the second mesh shares hairback_l with a third chain already carrying its negative sign; flipping that shared track clears hair but would introduce an opposed squeeze on other');
  const home = join(dir, 'supplied-opposed-signs');
  const fx = writeRigFixture(home, squeezeConfig(-1), squeezeImages(), squeezeParts());
  const painting = join(home, 'painting.png');
  writeFileSync(painting, encodePngBytes(block(100, 320)));
  const input = readFileSync(fx.config, 'utf8');
  const observed = runCli(['propose', '--parts', fx.parts, '--source', painting, '--from-config', fx.config, '--out', join(home, 'lint')]);
  say('PR751_FROM_CONFIG_REMAINS_OBSERVATIONAL_AND_RETAINS_THE_OPPOSED_LINT',
    observed.status === 1 && observed.out.includes("LINT hairback_r and hairback_l on mesh 'hair' squeeze it:") &&
    !observed.out.includes('shared-mesh chain signs:') && readFileSync(fx.config, 'utf8') === input,
    `exit ${observed.status}; original squeeze line ${observed.out.includes("LINT hairback_r and hairback_l on mesh 'hair' squeeze it:")}; supplied bytes unchanged ${readFileSync(fx.config, 'utf8') === input}`,
    'a user-supplied config still receives the original diagnostic, never fresh-draft amplitude edits');
}

/**
 * Issue #265 (half 1): the drafted lattice's spacing. On fixtures/propose.ts's PROPOSE_PARTS (written into `dir`), by
 * hand: the parts' boxes run from y 40 (face) to 250 (skirt, 150 + 100), so H = 210 and the figure's spacing is
 * round(210 / 37) = round(5.676) = 6. The part rule: the sleeves (20x60) round(20 / 10) = 2, clamped to 5; the skirt
 * (80x100) round(80 / 10) = 8. So the default drafts the sleeves at 6 (5 -> 6) and keeps the skirt at 8, coarser
 * than 6; r is the part rule's, max(3, round(0.42 g)) = 3 for all three (2.1 and 3.36 round to 2 and 3); the face
 * is a region. Under `part` the grids are 5, 5, 8 and no spacing note is written.
 */
function runGridRuleControls(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, runCli }: ProposeSuiteDependencies,
): void {
  const P = readPartSet(dir);
  const fig = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const part = propose(P, undefined, null, 'part', undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantNote =
    "mesh spacing: grid 6 = round(H / 37), H 210 rig px the height of every part's box together (rows 40 to 250), in place of a tenth of each part's short side (sleeve_a 5 -> 6, sleeve_b 5 -> 6; kept, already as coarse: skirt 8); r is the part's own. " +
    'Calibrated on three figures of similar size (H 1106-1185 rig px, issue #265 Stage A), where every check bar passed at this divisor and the idle moved by up to 1.427 rig px against the finer lattice — no bar reads that. propose --grid-rule part drafts the part\'s own spacing';
  const meshes = (pr: Proposal): string =>
    Object.entries(pr.meshes)
      .map(([n, m]) => `${n} ${'grid' in m ? `grid ${m.grid} r ${m.r}` : Object.keys(m).join('/')}`)
      .join(', ');
  // The proposal with its grids and the spacing note taken out: what must not move between the two rules.
  const rest = (pr: Proposal): string => serializeProposal({ ...pr, meshes: Object.fromEntries(Object.entries(pr.meshes).map(([n, m]) => [n, 'grid' in m ? { ...m, grid: 0 } : m])), notes: pr.notes.filter((n) => !n.startsWith('mesh spacing:')) });
  const figureHeld = (pr: Proposal): boolean =>
    meshes(pr) === 'sleeve_a grid 6 r 3, sleeve_b grid 6 r 3, skirt grid 8 r 3' && pr.notes.filter((n) => n.startsWith('mesh spacing:')).length === 1 && pr.notes.includes(wantNote) && rest(pr) === rest(part);
  // Planted: the coarser skirt brought down to the figure's spacing — a rule that replaced every grid instead of raising the finer ones.
  const flattened: Proposal = { ...fig, meshes: { ...fig.meshes, skirt: { ...(fig.meshes.skirt as Extract<Proposal['meshes'][string], { grid: number }>), grid: 6 } } };
  say(
    'PR99_THE_DRAFTED_LATTICE_TAKES_THE_FIGURE_SPACING_AND_A_COARSER_PART_KEEPS_ITS_OWN',
    figureHeld(fig) && !figureHeld(part) && !figureHeld(flattened) && Object.values(fig.meshes).every((m) => 'grid' in m) && DEFAULT_GRID_RULE === 'figure' && FIGURE_GRID_DIVISOR === 37 && FIGURE_GRID_IDLE_PX === 1.427,
    `default: ${meshes(fig)}; note ${fig.notes.includes(wantNote) ? 'as derived' : `NOT as derived: ${JSON.stringify(fig.notes.find((n) => n.startsWith('mesh spacing:')) ?? null)}`}; everything else ${rest(fig) === rest(part) ? 'the part rule\'s' : 'DIFFERENT from the part rule\'s'}; ` +
      `the planted part-rule proposal (${meshes(part)}) ${figureHeld(part) ? 'PASSES' : 'fails'} the reading and the planted flattened skirt ${figureHeld(flattened) ? 'PASSES' : 'fails'} it; every drafted mesh a lattice: ${Object.values(fig.meshes).every((m) => 'grid' in m)}`,
    'issue #265 half 1: one spacing for the figure, round(H / 37), the divisor at which Stage A found every check bar passing on three figures — the finer parts are raised to it, a part already coarser keeps its own, r and every other value stay the part rule\'s, and the note says the cost and the calibration. propose drafts lattices only, so no drafted mesh has a soft region whose spacing could move',
  );

  const painting = join(dir, 'painting.png');
  const cliFig = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-figure'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliPart = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-part'), '--grid-rule', 'part', '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliBad = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-bad'), '--grid-rule', 'lattice', '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const cliCfg = runCli(['propose', '--parts', dir, '--source', painting, '--out', join(dir, 'g-cfg'), '--from-config', join(dir, 'none.json'), '--grid-rule', 'part']);
  const read = (sub: string): string => (existsSync(join(dir, sub, 'proposal.json')) ? readFileSync(join(dir, sub, 'proposal.json'), 'utf8') : '');
  say(
    'PR100_THE_REFERENCE_GRID_RULE_IS_ASKED_FOR_BY_NAME_AND_WRITES_THE_PART_SPACING_WITH_NO_SPACING_NOTE',
    meshes(part) === 'sleeve_a grid 5 r 3, sleeve_b grid 5 r 3, skirt grid 8 r 3' &&
      !part.notes.some((n) => n.startsWith('mesh spacing:')) &&
      GRID_RULES.join(',') === 'figure,part' &&
      cliFig.status === 0 &&
      read('g-figure') === serializeProposal(fig) &&
      cliPart.status === 0 &&
      read('g-part') === serializeProposal(part) &&
      read('g-part') !== read('g-figure') &&
      cliBad.status === 2 &&
      cliBad.out.includes('--grid-rule lattice; one of figure, part is required') &&
      !existsSync(join(dir, 'g-bad', 'proposal.json')) &&
      cliCfg.status === 2 &&
      cliCfg.out.includes('--grid-rule chooses the drafted spacing; --from-config proposes nothing'),
    `part: ${meshes(part)}, spacing note ${part.notes.some((n) => n.startsWith('mesh spacing:')) ? 'WRITTEN' : 'absent'}; CLI without the flag exit ${cliFig.status}, proposal.json ${read('g-figure') === serializeProposal(fig) ? 'is' : 'is NOT'} propose()'s; --grid-rule part exit ${cliPart.status}, ${read('g-part') === serializeProposal(part) ? 'is' : 'is NOT'} propose(…, 'part')'s and ${read('g-part') !== read('g-figure') ? 'differs from' : 'is THE SAME AS'} the default's; --grid-rule lattice exit ${cliBad.status}; with --from-config exit ${cliCfg.status}`,
    "issue #265: the reference's per-part rule is what the oracle examples are held to, so it must stay reachable by name and write exactly what it wrote before — an author who asks for nothing gets the figure's spacing, and a rule the proposer does not know is a usage error naming the two it does",
  );
}

export { runGridRuleControls, runSqueezeControls, runDraftChainSignControls, runRiderProposeControls, runNearEmptyHandControls };
