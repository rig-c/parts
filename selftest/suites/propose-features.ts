import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BARE_CROWN_PARTS, CUT_BASE_PARTS, CUT_PARTS, FACELESS_PARTS, IRIS_NO_EYEWHITE_PARTS, LONG_ROBE_PARTS,
  LONG_ROBE_RIG, MIXED_STRAND_PARTS, NO_BROW_PARTS, NO_EYE_PARTS, ONE_EYEWHITE_PARTS, PROPOSE_PARTS,
  PROPOSE_RIG, type ProposeFixturePart, STRAND_PARTS, STRAND_RIG,
} from '../../fixtures/propose.ts';
import { parseConfig } from '../../src/config.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import {
  BUST_LANDMARKS_ACT_SCHEMA, BUST_LANDMARKS_PROVENANCE_SPEC, BUST_LANDMARKS_PROVENANCE_SUFFIX,
  bustLandmarksText, type BustLandmarksFile, bustPointsMoved, readBustSidecar,
} from '../../src/bustlandmarks.ts';
import { readAct } from '../../src/bustlandmarks-act.ts';
import { readParts } from '../../src/parts.ts';
import {
  checkProposal, faceBoxOf, FACELESS_RATIOS, type FacelessRatios, type Proposal, proposalAssemble,
  propose, proposeWithBasis, serializeProposal, STRAND_LINK_AT,
} from '../../src/propose.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';
import { rectPixels, offBone } from './propose-fixtures.ts';

/** Direct Bust file and act controls on a fixture with no painting or subprocess. */
function runBustBoundaryCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const scratch = mkdtempSync(join(dir, 'bust-boundary-'));
  try {
    const landmarksPath = join(scratch, 'points.json');
    const sidecarPath = landmarksPath + BUST_LANDMARKS_PROVENANCE_SUFFIX;
    const points: BustLandmarksFile = { apex_r: [10, 20], apex_l: [40, 20], cleavage: [25, 20] };
    const bytes = Buffer.from(bustLandmarksText(points));
    const digest = (value: Buffer | string): string => createHash('sha256').update(value).digest('hex');
    const hash = digest(bytes);
    const frame = { width: 50, height: 30 };
    const record = JSON.stringify({
      spec: BUST_LANDMARKS_PROVENANCE_SPEC,
      act: { schema: BUST_LANDMARKS_ACT_SCHEMA, act_id: 'fixture-act', file_sha256: hash },
      row_sha256: hash,
      slot: 'shirt',
      source: { hash, frame },
      landmarks_sha256: hash,
      shape: { status: 'pending', fields: { alpha: 0.25, spacing: 14 } },
    });
    const check = (text: string | Buffer) => {
      writeFileSync(sidecarPath, text);
      try { return { sidecar: readBustSidecar(landmarksPath, bytes) }; }
      catch (error) { return { problems: error instanceof PartsError ? error.problems : [] }; }
    };
    const good = check(record).sidecar;
    const expected = (field: string, text: string | Buffer, detail: string): boolean => {
      const problems = check(text).problems;
      return problems?.length === 1 && problems[0].code === 'PROPOSE_BUST_SIDECAR' &&
        problems[0].object === sidecarPath + field && problems[0].detail.includes(detail);
    };
    const split = record.indexOf('fixture-act');
    const invalidUtf8 = Buffer.concat([Buffer.from(record.slice(0, split)), Buffer.from([255]), Buffer.from(record.slice(split))]);
    const sidecarCases = [
      expected(' source', record.replace('"width":50', '"width":1e999'), 'Infinity'),
      expected(' source', record.replace('"height":30', '"height":0'), 'positive finite dimensions'),
      expected(' shape.fields.spacing', record.replace('"spacing":14', '"spacing":0'), 'above 0'),
      expected(' shape.fields.alpha', record.replace('"alpha":0.25', '"alpha":1'), 'in (0, 1)'),
      expected(' act', record.replace('fixture-act', 'fixture\\u0000act'), 'fixture\\u0000act'),
      expected(' act', record.replace('fixture-act', 'fixture\\ud800act'), 'fixture\\ud800act'),
      expected('', invalidUtf8, 'invalid UTF-8'),
    ];
    say('PR1886_BUST_SIDECAR_BOUNDARIES', good?.pending?.fields.spacing === 14 && good.provenance.source.frame.width === 50 &&
      good.appliedText?.includes('"status": "applied"') === true && sidecarCases.every(Boolean),
      JSON.stringify(sidecarCases), 'pending shape and frame must be usable by the config writer, and identifier bytes must decode intact');

    const fromAct = (spacing: number, actId = 'fixture-act') => {
      const edit = {
        attachment: 'shirt', basis: 'setup',
        bust: { apex_l: [40, 20], apex_r: [10, 20], spacing }, skin: 'default', slot: 'shirt',
        source: { frame: { height: 30, width: 50 }, hash },
      };
      const act = { schema: BUST_LANDMARKS_ACT_SCHEMA, actId, value: { chestLandmarks: [{ edit, sha256: digest(JSON.stringify(edit)) }] } };
      const problems: Problem[] = [];
      const read = readAct(Buffer.from(JSON.stringify(act)), 'act.json', problems);
      return { read, problems };
    };
    const validAct = fromAct(15);
    const badSpacing = fromAct(0);
    const badActId = fromAct(15, 'bad\0id');
    say('PR1886_BUST_ACT_BOUNDARIES', validAct.read?.rows[0]?.shape.spacing === 15 && validAct.problems.length === 0 &&
      badSpacing.read === null && badSpacing.problems.length === 1 && badSpacing.problems[0].code === 'BUST_LANDMARKS_ROW' &&
      badSpacing.problems[0].object === 'value.chestLandmarks[0].edit.bust.spacing' &&
      badActId.read === null && badActId.problems.length === 1 && badActId.problems[0].code === 'BUST_LANDMARKS_ACT' &&
      badActId.problems[0].object === 'act.json actId',
      JSON.stringify([...badSpacing.problems, ...badActId.problems]), 'the act reader refuses invalid spacing and a malformed id before planning any output');

    const sparse = { ...points, apex_r: new Array<number>(2) as BustLandmarksFile['apex_r'] };
    sparse.apex_r[1] = points.apex_r[1];
    const declared = { ...points, cleavage: [25, 20] };
    let problem: Problem | undefined;
    try { bustLandmarksText(sparse); } catch (error) { if (error instanceof PartsError) [problem] = error.problems; }
    say('PR1886_BUST_SPARSE_POINT', problem?.code === 'BUST_LANDMARKS_ROW' && problem.object === 'landmarks.apex_r' &&
      bustPointsMoved(sparse, declared) && !bustPointsMoved(points, declared),
      problem?.detail ?? 'point serialized', 'a missing coordinate cannot serialize as null or compare equal to a declared coordinate');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Issue #86 on the rule fixtures: the basis each placement records names the rule that placed the bone. Each want row is
 * read off the rule in src/propose.ts, not off a run: the kind, the parts and bones it reads, its constants, its fallback.
 */
function runBasisFixtureCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { basisMismatch, placementRow, readPartSet, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  runBustBoundaryCases(dir, say);
  // The long robe (fixtures/propose.ts, PR08): the hip is the waist rule — the narrowest torso row below the shoulder line
  // found from the neck, + 0.14 face heights — with WAIST_MAX_OF_SHOULDERS 0.8; no neck part, so the neck takes 0.12 face
  // heights below the chin and says so; clasped hands are a region, so no sleeve bone and no sleeve record.
  // Planted: the same robe as one straight column (PR09) has no waist, and the hip records the 0.32 proportion as a stand-in.
  const robeDir = join(dir, 'basis-robe');
  writeProposeFixture(robeDir, LONG_ROBE_PARTS, LONG_ROBE_RIG);
  const robe = proposeWithBasis(readPartSet(robeDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const straightDir = join(dir, 'basis-straight');
  writeProposeFixture(
    straightDir,
    LONG_ROBE_PARTS.map((p) => (p.name === 'robe' ? { ...p, x: 60, w: 80, rects: undefined } : p)),
    LONG_ROBE_RIG,
  );
  const straight = proposeWithBasis(readPartSet(straightDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const robeWrong = basisMismatch(robe.bones, {
    hip: ['ratio parts= joints= bones=neck frame=torso|figure|face_box k=face_heights_below_waist=0.14|waist_max_of_shoulders=0.8 fb=-', 'none'],
    neck: ['ratio parts= joints= bones= frame=face_box|eye_axis k=face_heights_below_chin=0.12 fb=no neck part', 'none'],
  });
  const straightWrong = basisMismatch(straight.bones, { hip: ['ratio parts= joints= bones= frame=figure|eye_axis k=of_figure_height=0.32 fb=no waist found', 'none'] });
  say(
    'PR70_THE_ROBE_HIP_RECORDS_THE_WAIST_RULE_AND_ITS_CONSTANTS_AND_WITH_NO_WAIST_THE_PROPORTION_IT_STOOD_IN_WITH',
    robeWrong.length === 0 && straightWrong.length === 0 && !robe.bones.some((b) => b.bone.startsWith('sleeve_')) && robe.frame.torso.parts.join(',') === 'robe,shoes',
    `robe: ${robeWrong.length === 0 ? `hip ${placementRow(robe.bones[0].origin)}` : robeWrong.join(' || ')}; torso layers [${robe.frame.torso.parts.join(', ')}]; sleeve records ${robe.bones.filter((b) => b.bone.startsWith('sleeve_')).length}; no waist: ${straightWrong.length === 0 ? placementRow(straight.bones[0].origin) : straightWrong.join(' || ')}`,
    'a hip read off the silhouette and a hip placed at a share of the figure because no waist was found are different facts about the same bone; the record keeps them apart',
  );

  // The face-less figure (PR46): the face box is derived from the head run's hair (mop, fringe) and neck (throat), and
  // the frame says so; the neck reads throat (half way from the derived chin to its bottom), the bangs the derived box.
  const facelessDir = join(dir, 'basis-faceless');
  writeProposeFixture(facelessDir, FACELESS_PARTS);
  const fl = proposeWithBasis(readPartSet(facelessDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const flWrong = basisMismatch(fl.bones, {
    neck: ['ratio parts=throat joints= bones= frame=face_box|eye_axis k=share_chin_to_neck_bottom=0.5 fb=-', 'none'],
    // Issue #249: the root is read off the fringe's art on its column (a mask), from the face box and the eye line.
    bang_c0: ['mask parts=fringe joints= bones= frame=face_box|eye_axis|eye_line k=of_face_width=0.5|px_below_art_start=13 fb=-', 'none'],
  });
  // Planted: the hand-built figure, which has a face part, names it as its face box and nothing derived.
  const withFace = proposeWithBasis(readPartSet(join(dir)), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis.frame.face_box;
  say(
    'PR71_A_FACELESS_FIGURE_RECORDS_ITS_FACE_BOX_AS_DERIVED_FROM_HAIR_AND_NECK_AND_EVERY_RULE_THAT_READS_IT_SAYS_SO',
    fl.frame.face_box.parts.join(',') === 'mop,fringe,throat' &&
      fl.frame.face_box.rule.startsWith('derived from the head run') &&
      flWrong.length === 0 &&
      withFace.parts.join(',') === 'face' &&
      withFace.rule === 'the box of face, the face part',
    `face box: ${fl.frame.face_box.rule} [${fl.frame.face_box.parts.join(', ')}]; ${flWrong.length === 0 ? `neck ${placementRow(fl.bones.find((b) => b.bone === 'neck')?.origin ?? null)}` : flWrong.join(' || ')}; with a face part: ${withFace.rule} [${withFace.parts.join(', ')}]`,
    'issue #76 says in a note that the face box is a guess; the record carries the same fact to every bone that reads the box, so a reader of one bone does not need the note',
  );

  // The strand crown (PR12): the hairpin body is 0.6 of the way from the body's near edge to the pendant column, 47 px in;
  // each strand chain's link 1 sits STRAND_LINK_AT of the strand's height down, all measured on the crown's own pixels.
  const strandDir = join(dir, 'basis-strands');
  writeProposeFixture(strandDir, STRAND_PARTS, STRAND_RIG, true);
  const sb = proposeWithBasis(readPartSet(strandDir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }).basis;
  const sbWrong = basisMismatch(sb.bones, {
    hairpin: ['mask parts=crown joints= bones= frame= k=share_near_edge_to_pendant=0.6|px_further_in=47 fb=-', 'mask parts=crown joints= bones= frame= k= fb=-'],
    hairpin_strand0_0: ['mask parts=crown joints= bones= frame= k= fb=-', 'none'],
    hairpin_strand0_1: [`mask parts=crown joints= bones= frame= k=of_strand_height=${STRAND_LINK_AT} fb=-`, 'mask parts=crown joints= bones= frame= k= fb=-'],
  });
  say(
    'PR72_A_STRAND_CHAIN_AND_THE_BODY_IT_HANGS_FROM_RECORD_THEIR_MEASURES_ON_THE_ACCESSORY',
    sbWrong.length === 0 && sb.bones.filter((b) => b.bone.startsWith('hairpin_strand')).length === 4,
    `${sbWrong.length === 0 ? `hairpin ${placementRow(sb.bones.find((b) => b.bone === 'hairpin')?.origin ?? null)}` : sbWrong.join(' || ')}; strand links recorded ${sb.bones.filter((b) => b.bone.startsWith('hairpin_strand')).length} (two chains of two)`,
    "the reference's tassel constants are the hairpin's own; the record names them where they are used, so a strand chain is told from the body it hangs from",
  );
}

/** Issue #24: hanging strands on an accessory are found, noted, and given pendulum chains; the body they hang from stays on its bone. */
function runStrandCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const sdir = join(dir, 'strands');
  writeProposeFixture(sdir, STRAND_PARTS, STRAND_RIG, true);
  const P = readPartSet(sdir);
  const prop = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const again = serializeProposal(propose(readPartSet(sdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  // The shared body contributes the two shirt chains. Every other chain and track must still match the strand controls.
  const isRobeChain = (name: string): boolean => name === 'robe_r' || name === 'robe_l';
  const accessoryChains = (p: Proposal): string[] => p.bones.flatMap((b) => 'chain' in b && !isRobeChain(b.chain) ? [JSON.stringify(b)] : []);
  // Hand-derived from fixtures/propose.ts: strands at column centroids 7 and 92, rows 16..55, 5 wide;
  // each chain's links at the strand's top and 0.45 x 40 = 18 rows down, its tip on the last row.
  const wantNote = 'crown (head:headwear): 2 hanging strands at x=7,92, y 16-55,16-55, width 5,5 -> pendulum chains hairpin_strand0_, hairpin_strand1_';
  const chains = accessoryChains(prop);
  const wantChains = [
    '{"chain":"hairpin_strand0_","parent":"hairpin","points":[[7,16],[7,34]],"tip":[7,55]}',
    '{"chain":"hairpin_strand1_","parent":"hairpin","points":[[92,16],[92,34]],"tip":[92,55]}',
  ];
  const strandTracks = prop.motion.tracks.flatMap((t) => 'chain' in t && !isRobeChain(t.chain) ? [JSON.stringify(t)] : []);
  // The drafted 2 s period, scaled with the idle from the reference's 4 s to 40 frames at 12 fps (issue #252): 20/12 s.
  const wantTrack = (c: string): string => `{"chain":"${c}","amps":[4,7],"period":${20 / 12},"phase":0.2,"lag":0.12}`;
  // The body: 100 px wide, rows 0..15 -> its mean row 7.5, which rounds to even 8; the hold segment spans it.
  const segs = JSON.stringify(prop.meshes.crown?.segments ?? null);
  const segsOk = segs.endsWith(',["hairpin",[0,8],[99,8]],"hairpin_strand0_","hairpin_strand1_"]');
  const loads = refusals(() => parseConfig(proposalConfig(STRAND_PARTS, prop)));
  say(
    'PR12_TWO_HANGING_STRANDS_ARE_NOTED_AND_EACH_GETS_A_PENDULUM_CHAIN',
    prop.notes.includes(wantNote) &&
      prop.notes.filter((n) => n.includes('hanging strand')).length === 1 &&
      chains.join('|') === wantChains.join('|') &&
      strandTracks.join('|') === [wantTrack('hairpin_strand0_'), wantTrack('hairpin_strand1_')].join('|') &&
      segsOk &&
      loads === null &&
      again === serializeProposal(prop),
    `notes ${JSON.stringify(prop.notes.filter((n) => n.includes('strand')))}; chains ${chains.join(' ')}; tracks ${strandTracks.join(' ')}; crown segments ${segs}; config loader ${codes(loads)}; two runs ${again === serializeProposal(prop) ? 'identical' : 'DIFFERENT'}`,
    "issue #24: a crown with two tassels got one fixed bone and no chain, with no note, and hung stiff until the columns were measured by hand; a strand is a sub-shape of the pendant rows at least 3x as tall as wide and 0.2 of the part, and each gets the reference tassel's chain and sway",
  );

  const bdir = join(dir, 'bare-crown');
  writeProposeFixture(bdir, BARE_CROWN_PARTS, STRAND_RIG, true);
  const bare = propose(readPartSet(bdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const bareChains = accessoryChains(bare);
  say(
    'PR13_A_STRAND_FREE_CROWN_GETS_NO_STRAND_NOTE_AND_NO_CHAIN',
    bare.notes.every((n) => !n.includes('strand')) && bareChains.length === 0 && JSON.stringify(bare.meshes.crown?.segments) === '[["hairpin",[22,7],[0,7]],["hairpin",[99,-5],[22,25]]]',
    `notes ${JSON.stringify(bare.notes)}; chains [${bareChains.join(', ')}]; crown segments ${JSON.stringify(bare.meshes.crown?.segments)}`,
    "the positive control: the same crown without its tassels is 100 px wide in every row, so its only pendant row is its last and nothing in it is a strand — the reference's rigid bone and its two segments, unchanged",
  );

  // The proposal, pasted into a config as an agent would, through the rig and check stages.
  const cfg = join(sdir, 'config.json');
  writeFileSync(cfg, JSON.stringify(proposalConfig(STRAND_PARTS, prop)));
  const rig = runCli(['rig', '--config', cfg, '--parts', sdir, '--out', join(sdir, 'rig')]);
  const chk = runCli(['check', '--rig', join(sdir, 'rig'), '--parts', sdir, '--out', join(sdir, 'check')]);
  const crown = STRAND_PARTS.find((q) => q.name === 'crown') as ProposeFixturePart;
  const hairpin = prop.bones.find((b) => 'name' in b && b.name === 'hairpin');
  const at: [number, number] = hairpin !== undefined && 'name' in hairpin ? hairpin.at : [0, 0];
  const groups = { body: rectPixels(crown, 0), tips: [...rectPixels(crown, 1, 55), ...rectPixels(crown, 2, 55)] };
  const built = existsSync(join(sdir, 'check', 'build', 'skeleton.json')) ? offBone(join(sdir, 'check', 'build'), 'crown', 'hairpin', at, STRAND_RIG.h, groups) : null;
  // The mutant: the same proposal without the body-hold segment.
  const mdir = join(dir, 'strands-unheld');
  writeProposeFixture(mdir, STRAND_PARTS, STRAND_RIG, true);
  const unheld = proposalConfig(STRAND_PARTS, prop) as { meshes: Record<string, { segments: unknown[] }> } & Record<string, unknown>;
  unheld.meshes = { ...prop.meshes, crown: { ...prop.meshes.crown, segments: prop.meshes.crown.segments.filter((sg) => JSON.stringify(sg) !== '["hairpin",[0,8],[99,8]]') } };
  writeFileSync(join(mdir, 'config.json'), JSON.stringify(unheld));
  const mrig = runCli(['rig', '--config', join(mdir, 'config.json'), '--parts', mdir, '--out', join(mdir, 'rig')]);
  runCli(['check', '--rig', join(mdir, 'rig'), '--parts', mdir, '--out', join(mdir, 'check')]);
  const loose = existsSync(join(mdir, 'check', 'build', 'skeleton.json')) ? offBone(join(mdir, 'check', 'build'), 'crown', 'hairpin', at, STRAND_RIG.h, groups) : null;
  const f = (v: number | undefined): string => (v === undefined ? 'absent' : v.toFixed(3));
  say(
    'PR14_THE_STRAND_PROPOSAL_BUILDS_CHECKS_GREEN_AND_ONLY_THE_TASSELS_SWING',
    rig.status === 0 &&
      chk.status === 0 &&
      chk.out.includes('check: PASS') &&
      built !== null &&
      built.body < 1 &&
      built.tips > 2 &&
      mrig.status === 0 &&
      loose !== null &&
      loose.body >= 1 &&
      unheld.meshes.crown.segments.length === prop.meshes.crown.segments.length - 1,
    `rig exit ${rig.status}, check exit ${chk.status} (${chk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}); over the idle at 60 fps the body's ${groups.body.length} pixels leave the hairpin bone by at most ${f(built?.body)} px (< 1 required) while the ${groups.tips.length} tassel-tip pixels swing ${f(built?.tips)} px (> 2 required); without the body-hold segment (rig exit ${mrig.status}) the body leaves it by ${f(loose?.body)} px (>= 1 required)`,
    'the body rides its bone and the tassels ride their chains: the offset is measured against the bone rather than the screen, because the head roll moves the whole crown and that is the head, not a swing; the mutant shows the hold segment is what keeps the body under the pixel',
  );

  const xdir = join(dir, 'strands-mixed');
  writeProposeFixture(xdir, MIXED_STRAND_PARTS);
  const X = propose(readPartSet(xdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const want = [
    'veil (full:headwear): 1 hanging strand at x=20, y 120-159, width 5 -- no chain proposed (it rides the head as a region)',
    'crown (head:headwear): 2 hanging strands at x=52,151, y 20-79,20-79, width 5,19 -> pendulum chain hairpin_strand0_; no chain proposed at x=151 (a chain down it would run off the art)',
    'drops (full:earwear): 2 hanging strands at x=62,97, y 120-159,120-159, width 5,5 -> pendulum chains earring_strand0_, earring_strand1_',
  ];
  const got = X.notes.filter((n) => n.includes('hanging strand'));
  const xchains = accessoryChains(X);
  const wantX = [
    '{"chain":"hairpin_strand0_","parent":"hairpin","points":[[52,20],[52,47]],"tip":[52,79]}',
    '{"chain":"earring_strand0_","parent":"head","points":[[62,120],[62,138]],"tip":[62,159]}',
    '{"chain":"earring_strand1_","parent":"head","points":[[97,120],[97,138]],"tip":[97,159]}',
  ];
  const xloads = refusals(() => parseConfig(proposalConfig(MIXED_STRAND_PARTS, X)));
  say(
    'PR15_A_STRAND_WITH_NO_CHAIN_IS_NOTED_AS_SUCH_ON_A_REGION_AN_OFF_ART_LINK_AND_AN_ALL_PENDANT_PART',
    got.join('|') === want.join('|') && xchains.join('|') === wantX.join('|') && X.regions.veil === 'head' && !('drops' in X.regions) && xloads === null,
    `notes ${JSON.stringify(got)}; chains ${xchains.join(' ')}; veil -> region ${X.regions.veil ?? 'none'}; config loader ${codes(xloads)}`,
    "the note is the issue's must: whenever a strand is found and gets no chain — a second layer riding the head, a chain that would leave the art, a Z-shaped strand's second link — it is said with the strand's figures, never left silent; an all-pendant earring hangs one chain per strand from the head, as its single chain did",
  );
}

/** Issue #35: a figure with no eyewhite gets no blink, one with no eyebrow a blink with no brows group — each said in a note, each a rig that builds. */
function runBlinkCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const { codes, proposalConfig, readJsonFile, readPartSet, refusals, runCli, writeProposeFixture } = dependencies;
  const edir = join(dir, 'no-eyes');
  writeProposeFixture(edir, NO_EYE_PARTS, STRAND_RIG, true);
  const E = readPartSet(edir);
  const eprop = propose(E, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const eText = serializeProposal(eprop);
  const wantEyeNote = 'no blink: no eyewhite part (looked for: eyewhite-r, eyewhite-l), so the blink\'s eyes group would name no bone';
  const eLoads = refusals(() => checkProposal(E, eprop));
  say(
    'PR30_A_FIGURE_WITH_NO_EYEWHITE_GETS_NO_BLINK_AND_A_NOTE_NAMING_THE_TAGS_LOOKED_FOR',
    !('blink' in eprop.motion) && !eText.includes('"blink"') && eprop.notes.includes(wantEyeNote) && eprop.notes.filter((n) => n.includes('blink')).length === 1 && eLoads === null && eText === serializeProposal(propose(readPartSet(edir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `motion keys ${JSON.stringify(Object.keys(eprop.motion))}; "blink" in proposal.json: ${eText.includes('"blink"')}; notes ${JSON.stringify(eprop.notes.filter((n) => n.includes('blink')))}; loads: ${codes(eLoads)}`,
    'issue #35: the proposal used to write eyes [] and brows [], the loader accepted it, and rigc refused one stage later (group "eyes" declares no members); only eyewhite-r/-l make the eye bones, so a figure with neither has nothing to blink and no blink is written — the field absent, not null — and the note says which tags were looked for',
  );

  const bdir = join(dir, 'no-brows');
  writeProposeFixture(bdir, NO_BROW_PARTS, STRAND_RIG, true);
  const Bp = readPartSet(bdir);
  const bprop = propose(Bp, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantBrowNote = 'blink without brows: no eyebrow part (looked for: eyebrow-r, eyebrow-l), so the blink has no brows group and no brow_drop';
  const bLoads = refusals(() => checkProposal(Bp, bprop));
  say(
    'PR31_EYES_WITH_NO_EYEBROW_GET_A_BLINK_WITH_NO_BROWS_GROUP_AND_A_NOTE',
    JSON.stringify(bprop.motion.blink) === '{"t":2.3,"eyes":["eye_r","eye_l"],"squash":0.12}' && bprop.notes.includes(wantBrowNote) && bprop.notes.filter((n) => n.includes('blink')).length === 1 && bLoads === null,
    `blink ${JSON.stringify(bprop.motion.blink ?? null)}; notes ${JSON.stringify(bprop.notes.filter((n) => n.includes('blink')))}; loads: ${codes(bLoads)}`,
    'rigc refuses a group with no members, so an eyebrow-less figure gets the eyes half of the blink and neither brows nor the brow_drop that only brows read; the fixture\'s two eyewhites sit either side of the face centre, so both eye bones are made',
  );

  // Both proposals, pasted into a config as an agent would, through the rig stage (and check on the blink-less one).
  const ecfg = join(edir, 'config.json');
  writeFileSync(ecfg, JSON.stringify(proposalConfig(NO_EYE_PARTS, eprop)));
  const erig = runCli(['rig', '--config', ecfg, '--parts', edir, '--out', join(edir, 'rig')]);
  const echk = runCli(['check', '--rig', join(edir, 'rig'), '--parts', edir, '--out', join(edir, 'check')]);
  const emo = readJsonFile(join(edir, 'rig', 'motion.json'));
  const eTracks = JSON.stringify(emo === null ? null : (((emo.animations as Record<string, unknown>).idle as Record<string, unknown>).tracks as Array<Record<string, unknown>>).map((t) => t.group ?? null).filter((g) => g !== null));
  const skipLine = echk.out.split('\n').find((l) => l.includes('BLINK_NO_HOLE:')) ?? '';
  const bcfg = join(bdir, 'config.json');
  writeFileSync(bcfg, JSON.stringify(proposalConfig(NO_BROW_PARTS, bprop)));
  const brig = runCli(['rig', '--config', bcfg, '--parts', bdir, '--out', join(bdir, 'rig')]);
  const bmo = readJsonFile(join(bdir, 'rig', 'motion.json'));
  const bGroups = JSON.stringify(bmo?.groups ?? null);
  const bTracks = JSON.stringify(bmo === null ? null : (((bmo.animations as Record<string, unknown>).idle as Record<string, unknown>).tracks as Array<Record<string, unknown>>).filter((t) => t.group !== undefined).map((t) => `${String(t.group)}.${String(t.property)}`));
  say(
    'PR32_BOTH_PROPOSALS_RIG_GREEN_AND_CHECK_SKIPS_BLINK_NO_HOLE_BY_NAME_WHEN_THERE_IS_NO_EYE',
    erig.status === 0 &&
      JSON.stringify(emo?.groups ?? null) === '{}' &&
      eTracks === '[]' &&
      echk.status === 0 &&
      echk.out.includes('check: PASS') &&
      skipLine.trim() === 'BLINK_NO_HOLE: SKIP — no part comes from a See-through "eyewhite" layer, so there is no eye to look behind' &&
      brig.status === 0 &&
      bGroups === '{"eyes":["eye_r","eye_l"]}' &&
      bTracks === '["eyes.scaley"]',
    `no eyes: rig exit ${erig.status}, motion.json groups ${JSON.stringify(emo?.groups ?? null)}, group tracks ${eTracks}; check exit ${echk.status} (${echk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}), "${skipLine.trim()}"; no brows: rig exit ${brig.status}, groups ${bGroups}, group tracks ${bTracks}`,
    'the loader and rigc now agree with the proposal: a blink-less idle has no blink group or track and gates green, and check does not pretend to have looked behind an eye that is not there — SKIP with its reason, never a pass',
  );

  runEyelessFeatureCases(dir, say, dependencies);
}

/**
 * Issue #230: a piece an `assemble.cuts` entry took (parts.json `cut_from`)
 * is not given its base's rule a second time. Every expectation follows from
 * fixtures/propose.ts's CUT_PARTS doc: the pieces sit inside their bases'
 * boxes and the bases keep those pixels, so the proposal must be the uncut
 * set's plus one trunk region and one note per piece.
 */
function runCutPieceCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, readPartSet, refusals, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const cdir = join(dir, 'cut-pieces');
  const bdir = join(dir, 'cut-bases');
  const udir = join(dir, 'cut-unmarked');
  writeProposeFixture(cdir, CUT_PARTS);
  writeProposeFixture(bdir, CUT_BASE_PARTS);
  writeProposeFixture(
    udir,
    CUT_PARTS.map(({ cut_from: _, ...rest }) => rest),
  );
  const C = readPartSet(cdir);
  const cut = propose(C, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const base = propose(readPartSet(bdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantRegions: Record<string, string> = { skirt_under: 'hip', fringe_lock: 'head', mop_lock: 'head', lapel: 'chest' };
  const baseOf: Record<string, [string, string]> = { skirt_under: ['skirt', 'full:bottomwear'], fringe_lock: ['fringe', 'head:front hair'], mop_lock: ['mop', 'head:back hair'], lapel: ['coat', 'full:topwear'] };
  // The note per piece, in parts.json order (the trunk rule walks the file): skirt_under, fringe_lock, mop_lock, lapel.
  const wantNotes = Object.keys(wantRegions).map((n) => {
    const [b, from] = baseOf[n];
    return `${n} (${from}): a piece an assemble.cuts entry took from ${b}, so not given that layer's rule a second time (it would name ${b}'s bones and chains again) -> region on ${wantRegions[n]}, the nearest trunk bone; config.regions.${n} is the bone it rides, and a mesh in config.meshes is the author's to give it`;
  });
  const sorted = (r: Record<string, string>): string => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const pieceNotes = cut.notes.filter((n) => n.includes('a piece an assemble.cuts entry took'));
  const otherNotes = cut.notes.filter((n) => !n.includes('a piece an assemble.cuts entry took'));
  const names = cut.bones.map((b) => ('name' in b ? b.name : b.chain));
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  const ruled = ['bun', 'bang_r', 'bang_c', 'bang_l', 'robe_r', 'robe_l', 'skirt_r', 'skirt_c', 'skirt_l'];
  const missing = ruled.filter((n) => !names.includes(n));
  const same = JSON.stringify(cut.bones) === JSON.stringify(base.bones) && JSON.stringify(cut.meshes) === JSON.stringify(base.meshes) && JSON.stringify(cut.motion) === JSON.stringify(base.motion);
  const regionsOk = sorted(cut.regions) === sorted({ ...base.regions, ...wantRegions });
  const loads = refusals(() => checkProposal(C, cut));
  say(
    'PR77_A_PIECE_CUT_FROM_A_CHAIN_RULED_LAYER_RIDES_ITS_TRUNK_BONE_AND_THE_PROPOSAL_LOADS',
    same && regionsOk && dup.length === 0 && missing.length === 0 && JSON.stringify(pieceNotes) === JSON.stringify(wantNotes) && JSON.stringify(otherNotes) === JSON.stringify(base.notes) && loads === null,
    `pieces of bottomwear, topwear, back hair and front hair: bones, meshes and motion ${same ? 'identical to' : 'DIFFERENT from'} the uncut set's; regions ${regionsOk ? 'the uncut set\'s plus' : 'NOT the uncut set\'s plus'} ${JSON.stringify(wantRegions)} (got ${sorted(cut.regions)}); bones named twice: ${dup.join(', ') || 'none'}; rule bones missing: ${missing.join(', ') || 'none'}; piece notes ${JSON.stringify(pieceNotes) === JSON.stringify(wantNotes) ? 'as written by hand' : `got ${JSON.stringify(pieceNotes)}`}; other notes ${JSON.stringify(otherNotes) === JSON.stringify(base.notes) ? 'the uncut set\'s' : 'DIFFERENT'}; loads: ${codes(loads)}`,
    'issue #230: a cut from bottomwear ran the skirt rule for the piece as well as its base, naming skirt_r, skirt_c and skirt_l twice, and propose wrote a proposal its own loader refused; a piece now gets what a painting patch gets — a region on the nearest trunk bone, said in a note — and the author may mesh it',
  );

  // The old behaviour, planted: the piece given its base's skirt rule again (the chains and tracks repeated, a mesh on it).
  const skirtChains = cut.bones.filter((b) => 'chain' in b && b.chain.startsWith('skirt_'));
  const skirtTracks = cut.motion.tracks.filter((t) => 'chain' in t && t.chain.startsWith('skirt_'));
  const regionsLess = Object.fromEntries(Object.entries(cut.regions).filter(([n]) => n !== 'skirt_under'));
  const twice: Proposal = { ...cut, bones: [...cut.bones, ...skirtChains], meshes: { ...cut.meshes, skirt_under: cut.meshes.skirt }, regions: regionsLess, motion: { ...cut.motion, tracks: [...cut.motion.tracks, ...skirtTracks] } };
  const dupErr = refusals(() => checkProposal(C, twice));
  const dupChains = (dupErr?.problems ?? []).filter((q) => q.code === 'CONFIG_BONE_UNIQUE' && /declares the chain "skirt_[rcl]" a second time/.test(q.detail)).length;
  const keyedTwice = (dupErr?.problems ?? []).some((q) => q.code === 'CONFIG_BONE_PROPERTY_KEYED_ONCE');
  say(
    'PR78_A_PIECE_GIVEN_ITS_BASE_S_CHAIN_RULE_AGAIN_IS_REFUSED_BY_THE_LOADER_BY_NAME',
    dupErr !== null && dupChains === 3 && keyedTwice,
    `the skirt rule repeated for skirt_under (3 chains, 3 tracks, its mesh) -> ${dupChains} CONFIG_BONE_UNIQUE chain refusal(s) for skirt_r/c/l, CONFIG_BONE_PROPERTY_KEYED_ONCE ${keyedTwice ? 'present' : 'ABSENT'}; e.g. ${dupErr?.problems[0]?.code}: ${dupErr?.problems[0]?.object} — ${dupErr?.problems[0]?.detail}`,
    "the planted proposal is the issue's: the gate that caught it then must still catch it, so PR77's green is the fix and not a loader that stopped looking",
  );

  // An assembly from before cut_from: the reader takes it, propose refuses by name, once per shared layer.
  const U = readPartSet(udir);
  const readsOk = refusals(() => readParts(join(udir, 'parts.json'))) === null;
  const unmarked = refusals(() => propose(U, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
  const wantObjects = ['parts "skirt_under", "skirt" (full:bottomwear)', 'parts "coat", "lapel" (full:topwear)', 'parts "mop", "mop_lock" (head:back hair)', 'parts "fringe_lock", "fringe" (head:front hair)'];
  const got = (unmarked?.problems ?? []).map((q) => `${q.code} ${q.object}`);
  const said = (unmarked?.problems ?? []).every((q) => q.detail.endsWith('re-run assemble (1.6.0+) to record cut_from'));
  say(
    'PR79_PARTS_SHARING_A_LAYER_WITH_NO_CUT_FROM_ARE_READ_AND_PROPOSE_REFUSES_THEM_BY_NAME',
    readsOk && JSON.stringify(got) === JSON.stringify(wantObjects.map((o) => `PROPOSE_CUT_FROM_RECORDED ${o}`)) && said,
    `CUT_PARTS with cut_from stripped: parts.json ${readsOk ? 'reads' : 'is REFUSED'}; propose -> ${got.join('; ') || 'nothing'}; every detail ends with the re-run line: ${said}`,
    'parts.json is in draw order and a piece drawn "back" comes first, so with no cut_from which part takes the layer\'s rule is not in the file; propose says so per layer instead of guessing by order, while check, rig and the rest still read a 1.3.0-1.5.5 assembly',
  );

  // The plan propose's config check rebuilds: cut_from decides, not the file order.
  const shape = (a: Record<string, unknown>): string =>
    `plan ${(a.plan as Array<[string]>).map((e) => e[0]).join(',')}; cuts ${((a.cuts ?? []) as Array<{ from: string; into: string }>).map((q) => `${q.into}<-${q.from}`).join(',')}`;
  const marked = shape(proposalAssemble(C));
  const byOrder = shape(proposalAssemble(U));
  const wantMarked = 'plan skirt,sleeve_a,sleeve_b,face,coat,mop,fringe; cuts skirt_under<-skirt,fringe_lock<-fringe,mop_lock<-mop,lapel<-coat';
  const wantByOrder = 'plan skirt_under,sleeve_a,sleeve_b,face,coat,mop,fringe_lock; cuts skirt<-skirt_under,fringe<-fringe_lock,mop_lock<-mop,lapel<-coat';
  say(
    'PR80_A_PIECE_DRAWN_BEHIND_ITS_BASE_GOES_BACK_AS_THE_CUT_AND_ITS_BASE_AS_THE_PLAN_PART',
    marked === wantMarked && byOrder === wantByOrder,
    `with cut_from: ${marked} (by hand ${wantMarked}); the same file by order alone: ${byOrder} (by hand ${wantByOrder})`,
    'the old reading took the first part of a layer as its plan part, and a piece drawn "back" or before its base is first: skirt_under went back as the plan part and skirt as its cut. The loader cannot see the swap, so the reading itself is the control',
  );

  // The one rule that takes a piece (#199): a cut sleeve is a blob of its own, so the two-blob rule runs as for two layers.
  const hdir = join(dir, 'cut-sleeve');
  const pdir = join(dir, 'cut-sleeve-plain');
  const sleevePiece = PROPOSE_PARTS.map((p) => (p.name === 'sleeve_b' ? { ...p, from: 'full:handwear-r', cut_from: 'sleeve_a' } : p));
  writeProposeFixture(hdir, sleevePiece);
  writeProposeFixture(pdir, PROPOSE_PARTS);
  const H = readPartSet(hdir);
  const hp = propose(H, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const pp = propose(readPartSet(pdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const sleeveSame = JSON.stringify([hp.bones, hp.meshes, hp.regions, hp.motion]) === JSON.stringify([pp.bones, pp.meshes, pp.regions, pp.motion]);
  const hLoads = refusals(() => checkProposal(H, hp));
  say(
    'PR81_A_SLEEVE_CUT_FROM_A_HANDWEAR_PART_STILL_TAKES_THE_SLEEVE_RULE_AS_A_BLOB_OF_ITS_OWN',
    sleeveSame && hLoads === null && !hp.notes.some((n) => n.includes('a piece an assemble.cuts entry took')),
    `sleeve_b as a piece of sleeve_a (full:handwear-r): bones, meshes, regions and motion ${sleeveSame ? 'identical to' : 'DIFFERENT from'} PR01's two layers (sleeve chains ${hp.bones.map((b) => ('chain' in b ? b.chain : '')).filter((n) => n.startsWith('sleeve_')).join(', ')}); loads: ${codes(hLoads)}`,
    "issue #199's note tells the author to cut one sleeve out of a part holding both wrists and propose again; the sleeve rule names its chains by side, never once per part, so the piece repeats nothing and keeps its chain",
  );
}

/**
 * Issue #76: a figure with no face part gets a proposal, its face box derived
 * from the head run's hair and neck by the measured ratios and said in a note;
 * with nothing to derive from it is still refused by name; with a face the
 * fallback does not run.
 */
function runFacelessCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const fdir = join(dir, 'faceless');
  writeProposeFixture(fdir, FACELESS_PARTS, PROPOSE_RIG, true);
  const F = readPartSet(fdir);
  const fprop = propose(F, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  // Hand-derived from fixtures/propose.ts (hair `mop` top y 10 and `fringe` top y 20, neck `throat` 90,110 20x30) and the ratios
  // written in src/propose.ts (1.067, 0.131, 0.798): span L = 110 - 10 = 100; face height 1.067 L = 106.7;
  // top 10 + 0.131 L = 23.1; width 0.798 x 106.7 = 85.1466; centred on the neck's x 100 -> x0 = 57.4267.
  //   no eyewhite -> axis 100; chin 23.1 + 106.7 = 129.8; neck y = (129.8 + 140) / 2 = 134.9 -> 135;
  //   head y 23.1 + 0.88 x 106.7 = 116.996 -> 117; hip (100, 150 + 0.14 x 106.7 = 164.938) -> 165;
  //   chest y 134.9 + 0.5 x (164.938 - 134.9) = 149.919 -> 150; the hair ends at y 60, above
  //   neck y + 0.5 face heights (188.25), so a bun at (100, 10 + 0.36 x 50 = 28), tip (100, 60 - 5 = 55);
  //   skirt chains from y 184.938 in steps of (246 - 184.938) / 3 -> 185, 205, 226, tip 246 (x as PR01);
  //   the sleeves read no face value, so they are PR01's. The fringe (70,20 60x40): eye line 23.1 + 0.5 x 106.7 = 76.45,
  //   brow line 76.45 - 0.18 x 106.7 = 57.244; bang x at 57.4267 + f x 85.1466 for f 0.25 / 0.5 / 0.75 = 78.713, 100, 121.287;
  //   links at y 20 + 13 = 33 and (33 + 57.244) / 2 + 6 = 51.122, tips at 57.244 + 19 = 76.244, x + dx and x + 1.8 dx (dx -10, 0, 10).
  const fbox = faceBoxOf(F).box;
  const wantBox = [57.4267, 23.1, 85.1466, 106.7];
  const boxOk = fbox.every((v, i) => Math.abs(v - wantBox[i]) < 1e-9);
  const want: Record<string, string> = {
    hip: '[100,165]',
    chest: '[100,150]',
    neck: '[100,135]',
    head: '[100,117]',
    bun: '[[100,28]]->[100,55]',
    bang_r: '[[79,33],[69,51]]->[61,76]',
    bang_c: '[[100,33],[100,51]]->[100,76]',
    bang_l: '[[121,33],[131,51]]->[139,76]',
    sleeve_r: '[[30,115],[30,128],[30,140]]->[30,156]',
    sleeve_l: '[[170,115],[170,128],[170,140]]->[170,156]',
    skirt_r: '[[84,185],[84,205],[84,226]]->[84,246]',
    skirt_c: '[[100,185],[100,205],[100,226]]->[100,246]',
    skirt_l: '[[115,185],[115,205],[115,226]]->[115,246]',
  };
  const bunAt = fprop.bones.find((b) => 'name' in b && b.name === 'bun');
  const shown = (n: string): string => (n === 'bun' ? (bunAt !== undefined && 'name' in bunAt ? `[${JSON.stringify(bunAt.at)}]->${JSON.stringify(bunAt.tip ?? null)}` : 'absent') : boneAt(fprop.bones, n));
  const wrong = Object.entries(want).filter(([n, v]) => shown(n) !== v).map(([n, v]) => `${n} ${shown(n)} (want ${v})`);
  const names = fprop.bones.map((b) => ('name' in b ? b.name : b.chain));
  const fLoads = refusals(() => checkProposal(F, fprop));
  const fText = serializeProposal(fprop);
  say(
    'PR46_A_FACELESS_FIGURE_TAKES_ITS_FACE_BOX_FROM_THE_HEAD_RUN_HAIR_AND_NECK_BY_THE_MEASURED_RATIOS',
    boxOk && wrong.length === 0 && names.join(',') === 'hip,chest,neck,head,bun,bang_r,bang_c,bang_l,sleeve_r,sleeve_l,skirt_r,skirt_c,skirt_l' && fLoads === null && fText === serializeProposal(propose(readPartSet(fdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `box [${fbox.map((v) => v.toFixed(4)).join(', ')}] (want [${wantBox.join(', ')}]); ${names.length} bone entries (${names.join(', ')}); ${wrong.length === 0 ? 'every coordinate as derived' : `wrong: ${wrong.join('; ')}`}; loads: ${codes(fLoads)}; two runs ${fText === serializeProposal(propose(readPartSet(fdir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })) ? 'identical' : 'DIFFERENT'}`,
    'issue #76: the decomposer can find back hair and a neck and no face (a figure turned away, a partner half hidden); the proposer used to refuse outright, and now derives the face box every rule scales by from the hair\'s top and the neck\'s top by ratios measured on the two public examples — so every value here follows from the fixture\'s rectangles and those three written ratios',
  );

  const wantNote =
    "no face part: face box derived from the head run's hair (mop, fringe; top y=10) and neck (throat; top y=110, centre x=100.0), a span of 100 px — " +
    "height 1.067 of the span, top 0.131 of it below the hair's top, width 0.798 of the height, centred on the neck: x 57.4, y 23.1, 85.1x106.7 (ratios measured on the two public examples); " +
    'head, neck, the eye line when there is no eyewhite and every face-height scale are read off this guess, so correct those bones against the overlay; ' +
    'nothing to read for the eye bones, the eye axis, the blink and its still pieces (no eyewhite-r or eyewhite-l part), the brow bones (no eyebrow-r or eyebrow-l part), the mouth bone (no mouth part)';
  const blinkNote = "no blink: no eyewhite part (looked for: eyewhite-r, eyewhite-l), so the blink's eyes group would name no bone";
  // The same figure with two eyewhites, a brow and a mouth (variant A of the card's measurement): the note keeps its box and drops the rules that now have a part to read.
  const featured: ProposeFixturePart[] = [
    ...FACELESS_PARTS,
    { name: 'white_a', from: 'head:eyewhite-r', x: 80, y: 60, w: 10, h: 6, colour: [250, 250, 250] },
    { name: 'white_b', from: 'head:eyewhite-l', x: 110, y: 60, w: 10, h: 6, colour: [250, 250, 250] },
    { name: 'lip', from: 'head:mouth', x: 95, y: 100, w: 10, h: 4, colour: [200, 80, 80] },
  ];
  const adir = join(dir, 'faceless-featured');
  writeProposeFixture(adir, featured, PROPOSE_RIG, true);
  const aprop = propose(readPartSet(adir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantA = `${wantNote.slice(0, wantNote.indexOf('; nothing to read for'))}; nothing to read for the brow bones (no eyebrow-r or eyebrow-l part); the blink shuts the eyes over no face part, so check's BLINK_NO_HOLE says whether anything shows through`;
  say(
    'PR47_THE_FALLBACK_NOTE_NAMES_THE_PARTS_THE_BOX_AND_THE_RATIOS_AND_EACH_FACE_RULE_LEFT_WITH_NOTHING_TO_READ',
    fprop.notes[0] === wantNote && fprop.notes.includes(blinkNote) && fprop.notes.filter((n) => n.startsWith('no face part')).length === 1 && aprop.notes[0] === wantA && !aprop.notes.includes(blinkNote) && 'blink' in aprop.motion,
    `faceless: notes[0] ${fprop.notes[0] === wantNote ? 'as written' : `"${fprop.notes[0]}"`}, the no-blink note ${fprop.notes.includes(blinkNote) ? 'present' : 'ABSENT'}; with eyewhites and a mouth: notes[0] ${aprop.notes[0] === wantA ? 'names only the brow bones' : `"${aprop.notes[0]}"`}, blink ${'blink' in aprop.motion ? 'proposed' : 'absent'}`,
    'a proposal that guessed says so where an agent reads it: which parts were read, the box derived and the ratios, and by name every rule a face feature feeds that has no part to read — the eye, brow and mouth rules read their own parts, not the face box, so with eyewhites present the blink is proposed and the note no longer lists it',
  );

  const refusalOf = (sub: string, parts: ProposeFixturePart[]): Problem | null => {
    const d = join(dir, sub);
    writeProposeFixture(d, parts);
    const e = refusals(() => propose(readPartSet(d), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    return e === null ? null : e.problems[0];
  };
  const head = 'holds no part from a "face" layer';
  const fallback = 'and the face-less fallback, which derives a face box from the head run\'s hair ("front hair" or "back hair") and its "neck", cannot: ';
  const none = refusalOf('faceless-none', PROPOSE_PARTS.filter((p) => p.name !== 'face'));
  const wantNone = `${head} (found: full:bottomwear, full:handwear-r, full:handwear-l); head, neck, the eye axis and the face height every other rule scales by all come from it, ${fallback}the head run has neither`;
  const noHair = refusalOf('faceless-no-hair', FACELESS_PARTS.filter((p) => p.name !== 'mop' && p.name !== 'fringe'));
  const noNeck = refusalOf('faceless-no-neck', FACELESS_PARTS.filter((p) => p.name !== 'throat'));
  const low = refusalOf('faceless-low-hair', FACELESS_PARTS.map((p) => (p.name === 'mop' || p.name === 'fringe' ? { ...p, y: 120 } : p)));
  const cliOut = join(dir, 'faceless-none-out');
  const cli = runCli(['propose', '--parts', join(dir, 'faceless-none'), '--source', join(dir, 'faceless-none', 'painting.png'), '--out', cliOut, '--no-bust', 'historical fixture: no bust landmarks recorded']);
  const endsAs = (p: Problem | null, tail: string): boolean => p !== null && p.code === 'PROPOSE_FACE_PRESENT' && p.object === 'parts.json' && p.detail.endsWith(`${fallback}${tail}`);
  say(
    'PR48_NOTHING_TO_DERIVE_FROM_IS_STILL_PROPOSE_FACE_PRESENT_AND_THE_MESSAGE_NAMES_THE_FALLBACK_AND_WHAT_IT_NEEDS',
    none !== null &&
      none.code === 'PROPOSE_FACE_PRESENT' &&
      none.detail === wantNone &&
      endsAs(noHair, 'the head run has a neck (throat) but no hair part') &&
      endsAs(noNeck, 'the head run has hair (mop, fringe) but no "neck" part') &&
      endsAs(low, "the hair's top, y=120, is not above the top of throat, y=110, so there is no span to scale") &&
      cli.status === 1 &&
      !existsSync(join(cliOut, 'proposal.json')),
    [none, noHair, noNeck, low].map((p) => (p === null ? 'NOT REFUSED' : `${p.code}: …${p.detail.slice(p.detail.indexOf('cannot: '))}`)).join(' | ') + `; CLI exit ${cli.status}, proposal.json ${existsSync(join(cliOut, 'proposal.json')) ? 'WRITTEN' : 'not written'}`,
    'never a proposal from nothing: with no head-run part, with a neck and no hair, with hair and no neck, or with the hair starting below the neck, there is no span to derive a face box from, and the refusal says what the fallback reads and which half is missing',
  );

  const moved = (r: Partial<FacelessRatios>): [number, number, number, number] => faceBoxOf(F, { ...FACELESS_RATIOS, ...r }).box;
  const h = moved({ heightOfSpan: 1.2 });
  const t = moved({ topOfSpan: 0.2 });
  const w = moved({ widthOfHeight: 0.9 });
  // By hand: height 1.2 x 100 = 120; top 10 + 0.2 x 100 = 30; width 0.9 x 106.7 = 96.03, x0 100 - 48.015 = 51.985.
  say(
    'PR49_EACH_RATIO_CHANGED_MOVES_THE_DERIVED_BOX_BY_THE_HAND_COMPUTED_AMOUNT',
    Math.abs(h[3] - 120) < 1e-9 && Math.abs(t[1] - 30) < 1e-9 && Math.abs(w[2] - 96.03) < 1e-9 && Math.abs(w[0] - 51.985) < 1e-9 && boxOk,
    `height of span 1.2 -> face height ${h[3].toFixed(4)}; top of span 0.2 -> top ${t[1].toFixed(4)}; width of height 0.9 -> width ${w[2].toFixed(4)}, x0 ${w[0].toFixed(4)}; the written ratios -> [${fbox.map((v) => v.toFixed(4)).join(', ')}]`,
    'the planted negative: a box that did not move when a ratio moved would mean the ratio is not what derives it, and PR46\'s hand values would pass for the wrong reason',
  );

  const wdir = join(dir, 'faceless-with-face');
  const withFace: ProposeFixturePart[] = [...FACELESS_PARTS, PROPOSE_PARTS.find((p) => p.name === 'face') as ProposeFixturePart];
  writeProposeFixture(wdir, withFace, PROPOSE_RIG, true);
  const W = readPartSet(wdir);
  const wprop = propose(W, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wb = faceBoxOf(W);
  // By hand, from the face 80,40 40x50: axis 100, chin 90, neck y (90 + 140) / 2 = 115, head y 40 + 44 = 84,
  // hip 150 + 7 = 157, chest 115 + 0.5 x 42 = 136. The fallback on the same parts would put the head at y 117 (PR46).
  const wWant = { hip: '[100,157]', chest: '[100,136]', neck: '[100,115]', head: '[100,84]' };
  const wWrong = Object.entries(wWant).filter(([n, v]) => boneAt(wprop.bones, n) !== v);
  say(
    'PR50_WITH_A_FACE_PRESENT_THE_FALLBACK_DOES_NOT_RUN',
    wb.note === null && wb.box.join(',') === '80,40,40,50' && wWrong.length === 0 && !wprop.notes.some((n) => n.startsWith('no face part')) && boneAt(fprop.bones, 'head') !== boneAt(wprop.bones, 'head'),
    `the same hair and neck with a face: box [${wb.box.join(', ')}], note ${wb.note === null ? 'none' : 'WRITTEN'}; ${Object.keys(wWant).map((n) => `${n} ${boneAt(wprop.bones, n)}`).join(', ')}; planted (the fallback's box on these parts): head ${boneAt(fprop.bones, 'head')}, which this control would refuse`,
    'the fallback is for a figure with no face; one with a face reads the face, as the reference did, so both public proposals are unchanged — a fallback that ran anyway would move the head from y 84 to y 117 here',
  );

  // #1113: historical two-example ratio provenance is retired; PR46–PR50 retain the definition and all functional controls.

  // The face-less proposal, pasted into a config, through the rig stage and check: the face-reading lines SKIP by name.
  const cfg = join(fdir, 'config.json');
  writeFileSync(cfg, JSON.stringify(proposalConfig(FACELESS_PARTS, fprop)));
  const rig = runCli(['rig', '--config', cfg, '--parts', fdir, '--out', join(fdir, 'rig')]);
  const chk = runCli(['check', '--rig', join(fdir, 'rig'), '--parts', fdir, '--out', join(fdir, 'check')]);
  const line = (n: string): string => (chk.out.split('\n').find((l) => l.includes(`${n}:`)) ?? '').trim();
  const stillWant = 'STILL_REGIONS_DARK: SKIP — no part comes from a See-through "face" or "footwear" layer, so there is no still region to read';
  const blinkWant = 'BLINK_NO_HOLE: SKIP — no part comes from a See-through "eyewhite" layer, so there is no eye to look behind';
  say(
    'PR51_THE_FACELESS_PROPOSAL_RIGS_GREEN_AND_CHECK_SKIPS_THE_FACE_READING_LINES_BY_NAME',
    rig.status === 0 && chk.status === 0 && chk.out.includes('check: PASS') && line('STILL_REGIONS_DARK') === stillWant && line('BLINK_NO_HOLE') === blinkWant,
    `rig exit ${rig.status}; check exit ${chk.status} (${chk.out.includes('check: PASS') ? 'PASS' : 'not PASS'}); "${line('STILL_REGIONS_DARK')}"; "${line('BLINK_NO_HOLE')}"`,
    'a derived face box is a proposal an agent pastes and builds, so it must clear rigc\'s gate; and check reads the face only where a face part is, so its face half and the blink say SKIP with the reason — never a pass on a face nobody measured',
  );
}

/** Issue #45: irides and lashes on a side with no eyewhite ride head as regions, with the cause in a note — not a region on an eye bone nobody made. */
function runEyelessFeatureCases(
  dir: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { codes, proposalConfig, readPartSet, refusals, runCli, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const idir = join(dir, 'iris-no-eyewhite');
  writeProposeFixture(idir, IRIS_NO_EYEWHITE_PARTS, STRAND_RIG, true);
  const I = readPartSet(idir);
  const iprop = propose(I, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantNote = 'no eyewhite part for eye_r, eye_l (looked for: eyewhite-r, eyewhite-l): iris_a (head:irides-r), lash_b (head:eyelash-l) are placed on head as regions, rigid with the head and not blinking — an eye bone comes only from an eyewhite';
  const iLoads = refusals(() => checkProposal(I, iprop));
  const icfg = join(idir, 'config.json');
  writeFileSync(icfg, JSON.stringify(proposalConfig(IRIS_NO_EYEWHITE_PARTS, iprop)));
  const irig = runCli(['rig', '--config', icfg, '--parts', idir, '--out', join(idir, 'rig')]);
  const iBones = iprop.bones.map((b) => ('name' in b ? b.name : b.chain));
  // The mutant: the proposal as it was written before #45, both parts on the eye bones nobody made.
  const before = { ...iprop, regions: { ...iprop.regions, iris_a: 'eye_r', lash_b: 'eye_l' } };
  const beforeLoads = refusals(() => checkProposal(I, before));
  say(
    'PR40_AN_IRIS_AND_A_LASH_WITH_NO_EYEWHITE_RIDE_HEAD_WITH_THE_CAUSE_IN_A_NOTE',
    iprop.regions.iris_a === 'head' &&
      iprop.regions.lash_b === 'head' &&
      !iBones.includes('eye_r') &&
      !iBones.includes('eye_l') &&
      !('blink' in iprop.motion) &&
      iprop.notes.includes(wantNote) &&
      iLoads === null &&
      irig.status === 0 &&
      codes(beforeLoads) === 'CONFIG_NAME_RESOLVES config.regions.iris_a; CONFIG_NAME_RESOLVES config.regions.lash_b' &&
      serializeProposal(iprop) === serializeProposal(propose(readPartSet(idir), undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' })),
    `regions iris_a -> ${iprop.regions.iris_a}, lash_b -> ${iprop.regions.lash_b}; eye bones ${JSON.stringify(iBones.filter((b) => b.startsWith('eye')))}; notes ${JSON.stringify(iprop.notes.filter((n) => n.includes('eyewhite')))}; loads: ${codes(iLoads)}; rig exit ${irig.status}; the pre-#45 regions (eye_r, eye_l) -> ${codes(beforeLoads)}`,
    'issue #45: the proposer wrote the iris and the lash onto eye_r / eye_l, which only an eyewhite makes, and the loader refused the symptom (config.regions.iris_a — is "eye_r"); head is the bone the eye bone would hang from and the one the face already rides, so nothing is invented, the proposal still loads and rigs green, and the note names the cause and the tags looked for',
  );

  const odir = join(dir, 'one-eyewhite');
  writeProposeFixture(odir, ONE_EYEWHITE_PARTS, STRAND_RIG, true);
  const O = readPartSet(odir);
  const oprop = propose(O, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const wantOne = 'no eyewhite part for eye_l (looked for: eyewhite-l): lash_b (head:eyelash-l) is placed on head as a region, rigid with the head and not blinking — an eye bone comes only from an eyewhite';
  const oLoads = refusals(() => checkProposal(O, oprop));
  const ocfg = join(odir, 'config.json');
  writeFileSync(ocfg, JSON.stringify(proposalConfig(ONE_EYEWHITE_PARTS, oprop)));
  const orig = runCli(['rig', '--config', ocfg, '--parts', odir, '--out', join(odir, 'rig')]);
  say(
    'PR41_WITH_ONE_EYEWHITE_ITS_IRIS_RIDES_THE_EYE_BONE_AND_THE_OTHER_SIDES_LASH_RIDES_HEAD',
    oprop.regions.eye_a === 'eye_r' &&
      oprop.regions.iris_a === 'eye_r' &&
      oprop.regions.lash_b === 'head' &&
      JSON.stringify(oprop.motion.blink?.eyes ?? null) === '["eye_r"]' &&
      oprop.notes.includes(wantOne) &&
      oprop.notes.filter((n) => n.includes('no eyewhite part')).length === 1 &&
      oLoads === null &&
      orig.status === 0,
    `regions eye_a -> ${oprop.regions.eye_a}, iris_a -> ${oprop.regions.iris_a}, lash_b -> ${oprop.regions.lash_b}; blink eyes ${JSON.stringify(oprop.motion.blink?.eyes ?? null)}; notes ${JSON.stringify(oprop.notes.filter((n) => n.includes('eyewhite')))}; loads: ${codes(oLoads)}; rig exit ${orig.status}`,
    'the rule is per side: the eye bone the right eyewhite makes still carries its iris and blinks, and only the side with no eyewhite falls back to head, named in the note with only that side\'s tag',
  );
}

export { runStrandCases, runBlinkCases, runFacelessCases, runCutPieceCases, runBasisFixtureCases };
