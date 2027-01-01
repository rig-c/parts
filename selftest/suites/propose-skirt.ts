import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BLOUSE, CLOTH_PARTS, CLOTH_RIG, clothRecipe, DRESS, DRESS_RIG, dressHipJoints, dressParts, HEM,
  HEM_BELOW, SHIFT,
} from '../../fixtures/cloth.ts';
import { draftTrees, type ClothRecipe, type ClothRecipes, type TreeChain } from '../../src/cloth.ts';
import { chainsLeftBehind } from '../../src/clothconfig.ts';
import { PartsError } from '../../src/errors.ts';
import type { PartRecord } from '../../src/parts.ts';
import { draftSkirt } from '../../src/propose-garments-skirt.ts';
import {
  checkProposal, DEFAULT_GRID_RULE, PartSet, type Proposal, proposalAsConfig, proposalAssemble,
  propose,
} from '../../src/propose.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';

function runSkirtBandControl(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const panel: PartRecord = {
    name: 'panel', from: 'full:bottomwear', x: 8, y: 4, w: 80, h: 106, opaque_px: 6400,
    projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  };
  const data = new Uint8ClampedArray(panel.w * panel.h * 4);
  for (let y = 0; y < panel.h; y++) {
    if (y >= 38 && y < 44) continue;
    const width = y < 66 ? 80 : 40;
    for (let x = 0; x < width; x++) data[(y * panel.w + x) * 4 + 3] = 255;
  }
  const P = new PartSet(
    { rig_size: [96, 112], scale_rig_per_source: 1, parts: [panel], ghost_px: {} },
    new Map([['panel', { width: panel.w, height: panel.h, data }]]),
  );
  const recipe: ClothRecipe = { chains: 3, links: 4, length_ratio: 0.7, split: { at: 2, into: 2 }, extent: 0.9, wind: [1, 4], gravity: [2, 8] };
  const trees: TreeChain[] = [];
  draftSkirt({
    P, hip: [48, 10.5], chest: [48, 3], bw: [panel], trunk: null, axis: 48, fh: 12,
    declaredPartsOf: () => null, recipeOf: () => recipe, gridR: () => [12, 4],
    T: (_p, _tag, r, input) => {
      const drafted = draftTrees(input, r);
      trees.push(...drafted);
      return drafted;
    },
    B: () => {}, C: () => {}, orSaid: (v, fallback) => v ?? fallback,
    bones: [], tracks: [], regions: {}, meshes: {}, notes: [], clothConstraints: [],
    clothHeld: new Map(), clothMeshed: new Map(), multiPartClaimed: new Set(),
  }, null, null);
  const left = trees.find(t => t.chain === 'skirt0a_');
  const right = trees.find(t => t.chain === 'skirt2b_');
  // The left reaches the box bottom 110, while the upper full-width tier ends at row 69.
  // At the right branch's earlier link row 59 the band still reaches across x 8..87.
  say('PR1873C_SKIRT_BANDS_READ_ACROSS_GAPS_AND_KEEP_SEPARATE_HEM_ROWS',
    left?.tip[0] === 11 && left.tip[1] === 106 && right?.tip[0] === 80 && right.tip[1] === 66 &&
      right.points[1]?.[0] === 80 && right.points[1][1] === 59,
    `left tip ${left?.tip}; right second link ${right?.points[1]}; right tip ${right?.tip}`,
    'a stepped hem keeps each column on its own art, using all rows of the band around a link even when the band starts in a gap');
}

/**
 * Issue #402: a skirt See-through returned inside `topwear`, on the dress fixture (fixtures/cloth.ts, every figure
 * derived there: hip y 164, the waist line 176.5, the dress's art 60 px across at the hip and 104 px across its last 24
 * rows, its rows below the hip 165 to 289; the blouse's box ends at y 170; the shift hangs but is 48 px across at both). PR480 with a recipe in play the dress is
 * named in a note — the part, its rows below the hip and the field — and nothing is drafted on its shape; the blouse,
 * the shift, and the dress with no recipe, get no such note. PR481 a bottomwear recipe with no part tagged bottomwear is refused as
 * before, the dress's line in the refusal, the blouse's refusal word for word the one written before. PR482 the
 * declared part takes the skirt's trees at the hand-computed points, in place of the robe chains. PR483 a part the
 * field cannot hand the recipe to is refused once by name.
 */
function runSkirtInsideProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { boneAt, codes, readPartSet, refusals, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  runSkirtBandControl(say);
  const dressDir = temp('skirt-inside-dress');
  const blouseDir = temp('skirt-inside-blouse');
  const pieceDir = temp('skirt-inside-piece');
  const skirtDir = temp('skirt-inside-skirt');
  const shiftDir = temp('skirt-inside-shift');
  const hemDir = temp('skirt-inside-hem');
  const belowDir = temp('skirt-inside-hem-below');
  try {
    writeProposeFixture(shiftDir, dressParts(SHIFT), DRESS_RIG);
    writeProposeFixture(dressDir, dressParts(DRESS), DRESS_RIG);
    writeProposeFixture(blouseDir, dressParts(BLOUSE), DRESS_RIG);
    writeProposeFixture(pieceDir, [...dressParts(DRESS), { ...DRESS, name: 'hem', cut_from: 'dress', y: 250, h: 40, rects: [[68, 250, 104, 40]] }], DRESS_RIG);
    writeProposeFixture(skirtDir, CLOTH_PARTS, CLOTH_RIG);
    const dress = readPartSet(dressDir);
    const blouse = readPartSet(blouseDir);
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const skirt = (part?: string): ClothRecipes => ({ ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], ...(part === undefined ? {} : { part }) } });
    const shaped = (notes: readonly string[]): string[] => notes.filter((n) => n.includes('shaped like a skirt'));
    const names = (n: string): boolean =>
      n.startsWith('dress (full:topwear): shaped like a skirt') && n.includes("its art's rows 165 to 289 lie below hip (y 164)") && n.includes('(104 px)') && n.includes('(60 px)') && n.includes('config.cloth.bottomwear.part: "dress"');

    const dHair = propose(dress, undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const dPlain = propose(dress, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const bHair = propose(blouse, undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const sHair = propose(readPartSet(shiftDir), undefined, null, DEFAULT_GRID_RULE, hair, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const dNotes = shaped(dHair.notes);
    const chainsOf = (pr: Proposal): string[] => pr.bones.filter((b) => 'chain' in b).map((b) => ('chain' in b ? b.chain : ''));
    say(
      'PR480_WITH_A_RECIPE_IN_PLAY_A_TOPWEAR_SHAPED_LIKE_A_SKIRT_IS_NAMED_AND_NOTHING_IS_DRAFTED_ON_ITS_SHAPE',
      dNotes.length === 1 && names(dNotes[0]) &&
        chainsOf(dHair).includes('robe_r') && chainsOf(dHair).includes('robe_l') && !chainsOf(dHair).some((c) => c.startsWith('skirt')) && (dHair.constraints ?? []).every((c) => !String(c.bone).startsWith('skirt')) &&
        shaped(dPlain.notes).length === 0 && shaped(bHair.notes).length === 0 && !bHair.notes.some((n) => n.includes('bottomwear.part')) && shaped(sHair.notes).length === 0,
      `dress, hair recipes only: ${dNotes.length} note(s) — ${dNotes.length === 1 ? dNotes[0].slice(0, 230) : 'none'}…; its chains ${chainsOf(dHair).filter((c) => /^(robe|skirt)/.test(c)).join(', ')}; dress with no recipe: ${shaped(dPlain.notes).length} such note(s); blouse (box ends at y 170, above 176.5) with the hair recipes: ${shaped(bHair.notes).length} such note(s); shift (hangs to y 290, 48 px across at the hip and at its bottom) with the hair recipes: ${shaped(sHair.notes).length} such note(s)`,
      'issue #402: the recipe found the skirt by the bottomwear tag alone and said nothing when See-through returned it inside topwear. The shape cannot tell a dress from an outer robe over a skirt (the public scarf\'s topwear passes it), so it is a name, not a draft; a topwear that ends at the waist is not named, and without --cloth no recipe is in play and nothing changes',
    );

    const dRef = refusals(() => propose(dress, undefined, null, DEFAULT_GRID_RULE, skirt(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const bRef = refusals(() => propose(blouse, undefined, null, DEFAULT_GRID_RULE, skirt(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const before = 'declares a recipe for "bottomwear", and no part is tagged "bottomwear"; leave the recipe out, or assemble the layer it is for';
    const one = (e: PartsError | null): boolean => e !== null && e.problems.length === 1 && e.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e.problems[0].object === 'config.cloth."bottomwear"';
    say(
      'PR481_A_SKIRT_RECIPE_WITH_NO_BOTTOMWEAR_PART_NAMES_THE_DRESS_IN_ITS_REFUSAL_AND_ONLY_THEN',
      one(dRef) && (dRef as PartsError).problems[0].detail.includes('or name the part that holds the skirt — ') && names((dRef as PartsError).problems[0].detail.slice((dRef as PartsError).problems[0].detail.indexOf('dress (full:topwear)'))) &&
        one(bRef) && (bRef as PartsError).problems[0].detail === before,
      `dress: ${codes(dRef)} — …${(dRef?.problems[0]?.detail ?? '').slice(110, 260)}…; blouse: ${codes(bRef)}, detail ${(bRef?.problems[0]?.detail ?? '') === before ? 'word for word the one written before' : `CHANGED: ${bRef?.problems[0]?.detail ?? 'none'}`}`,
      'issue #402: the refusal that told the author to assemble the layer is where the dress was lost; it now names the part and the field, and where no topwear is shaped like a skirt it says what it said before',
    );

    // By hand (fixtures/cloth.ts): the trees root 20 px below hip, y 184, and tip 4 px above the dress's box bottom,
    // y 286. Two links at length_ratio 0.5: q = 0.5, lengths 1 : 0.5 of the 102 px span, so link 1 starts at
    // 184 + 102/1.5 = 252. Tree 0 at 1/4 of the art's width, tree 1 at 3/4, in the 24-row band at each row: row 184's
    // band (172..195) is the first tier, x 90..149: 90 + 0.25*59 = 104.75 -> 105 and 134.25 -> 134; rows 252 and 286
    // reach the last tier, x 68..171: 68 + 0.25*103 = 93.75 -> 94 and 145.25 -> 145. The dress's art starts above the
    // chest (y 100 against 132), so it keeps the chest segment, chest y - 30 = 102 down to hip - 20 = 144, and the
    // waist line runs at hip + 5 = 169 over 0.09 .. 0.91 of its box's width, 68 + 9.36 -> 77 to 68 + 94.64 -> 163. Two
    // trees with no split are both the edge: strength 50 (the recipe's default edge), wind 1 -> 4, gravity 2 -> 8.
    const named = propose(dress, undefined, null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const influenceConflict = refusals(() => propose(dress, undefined, null, DEFAULT_GRID_RULE, {
      bottomwear: { ...skirt('dress').bottomwear!, influence: { across: true, max: 6, shape: 'smooth' } },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say('PR761_A_TORSO_RECIPE_CANNOT_SILENTLY_LOSE_AN_EXPLICIT_INFLUENCE_MODE',
      influenceConflict?.problems.some(p => p.code === 'PROPOSE_BUST_INPUT' && p.object.includes('influence')) === true,
      codes(influenceConflict), 'a contour torso and a declared influence mode are incompatible, so the input is refused with its field named');

    const want: Record<string, string> = { skirt0_: '[[105,184],[94,252]]->[94,286]', skirt1_: '[[134,184],[145,252]]->[145,286]' };
    const wrong = Object.entries(want).filter(([n, v]) => boneAt(named.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(named.bones, n)} (want ${v})`);
    const segs = JSON.stringify(named.meshes.dress?.segments ?? null);
    const phys = (named.constraints ?? []).filter((c) => String(c.bone).startsWith('skirt')).map((c) => `${String(c.bone)} ${String(c.strength)} ${String(c.wind)}/${String(c.gravity)}`);
    const note = named.notes.find((n) => n.startsWith('dress (full:topwear, which config.cloth."bottomwear".part names): config.cloth."bottomwear" -> 2 tree(s) from hip'));
    const loads = refusals(() => checkProposal(dress, named));
    say(
      'PR482_THE_DECLARED_PART_TAKES_THE_SKIRT_S_TREES_AT_THE_HAND_COMPUTED_POINTS_IN_PLACE_OF_THE_ROBE_CHAINS',
      wrong.length === 0 &&
        !chainsOf(named).some((c) => c.startsWith('robe')) &&
        segs === '[["chest",[120,102],[120,144]],["hip",[77,169],[163,169]],"skirt0_","skirt1_"]' &&
        'contour' in named.meshes.dress && JSON.stringify(named.meshes.dress.influences) === '{"maxInfluences":null,"floor":"continuous"}' &&
        JSON.stringify(phys) === '["skirt0_0 50 1/2","skirt0_1 50 4/8","skirt1_0 50 1/2","skirt1_1 50 4/8"]' &&
        note !== undefined && shaped(named.notes).length === 0 && loads === null,
      `${wrong.length === 0 ? 'skirt0_ and skirt1_ as derived' : `wrong: ${wrong.join('; ')}`}; robe chains ${chainsOf(named).filter((c) => c.startsWith('robe')).join(', ') || 'none'}; dress segments ${segs}; physics ${JSON.stringify(phys)}; the recipe's note ${note === undefined ? 'ABSENT' : 'written, naming the field'}; skirt-shape notes ${shaped(named.notes).length}; the proposal loads: ${codes(loads)}`,
      "issue #402: the author's declaration hands the skirt's rule and recipe to the part — trees from the hip over its art below it, the bodice on the chest segment as the long-robe bottomwear already is — with no mesh split: one contour torso under issue #986, weighted by the same segments",
    );

    const piece = readPartSet(pieceDir);
    const cases: Array<[string, PartSet, string, string]> = [
      ['a name no part has', dress, 'gown', 'names "gown", which is no part in parts.json'],
      ['the face', dress, 'face', 'names "face", from head:face; only a topwear part'],
      ['a bottomwear part', readPartSet(skirtDir), 'skirt', 'names "skirt", from full:bottomwear; a bottomwear part takes the recipe by its tag already'],
      ['the blouse, ending above the waist line', blouse, 'blouse', 'names "blouse", whose box ends at y=170, above hip + 0.25 face heights (y=176.5)'],
    ];
    const outcomes = cases.map(([what, parts, part, start]) => {
      const e = refusals(() => propose(parts, undefined, null, DEFAULT_GRID_RULE, skirt(part), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === 'PROPOSE_CLOTH_PART' && e.problems[0].object === 'config.cloth."bottomwear".part' && e.problems[0].detail.startsWith(start), got: codes(e) };
    });
    const pieceOk = refusals(() => propose(piece, undefined, null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR483_A_PART_THE_FIELD_CANNOT_HAND_THE_RECIPE_TO_IS_REFUSED_ONCE_BY_NAME',
      outcomes.every((o) => o.ok) && pieceOk === null,
      `${outcomes.map((o) => `${o.what}: ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}; the dress named beside its cut piece: ${pieceOk === null ? 'proposed' : codes(pieceOk)}`,
      'issue #402: a declaration that names nothing, a part of another tag or a topwear that stops at the waist would draft something other than it says — so it is refused by name, not drafted',
    );

    // PR510 — issue #416, by hand in fixtures/cloth.ts (HEM): the hem's 2080 px over the dress's art split 1040 / 1040
    // between skirt0_1 and skirt1_1, so it rides those two links, and the dress's trees are the only set.
    writeProposeFixture(hemDir, [...dressParts(DRESS), HEM], DRESS_RIG);
    writeProposeFixture(belowDir, [...dressParts(DRESS), HEM_BELOW], DRESS_RIG);
    const hemOn = propose(readPartSet(hemDir), dressHipJoints(), null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const hemOff = propose(readPartSet(belowDir), dressHipJoints(), null, DEFAULT_GRID_RULE, skirt('dress'), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const skirtChains = (pr: Proposal): string => chainsOf(pr).filter((c) => c.startsWith('skirt')).join(',');
    const treePhysics = (pr: Proposal): number => (pr.constraints ?? []).filter((c) => String(c.bone).startsWith('skirt')).length;
    const rideNote = (pr: Proposal): string | undefined => pr.notes.find((n) => n.startsWith('hem (full:bottomwear): lies on the trees of dress'));
    const onNote = rideNote(hemOn) ?? '';
    const onWrong = Object.entries(want).filter(([n, v]) => boneAt(hemOn.bones, n) !== v);
    const hemLoads = refusals(() => checkProposal(readPartSet(hemDir), hemOn));
    say(
      'PR510_A_BOTTOMWEAR_HEM_ON_A_DECLARED_DRESS_RIDES_THE_DRESS_S_LINKS_AND_ONE_SET_OF_TREES_IS_DRAFTED',
      skirtChains(hemOn) === 'skirt0_,skirt1_' && onWrong.length === 0 && treePhysics(hemOn) === 4 &&
        JSON.stringify(hemOn.meshes.hem?.segments ?? null) === '["skirt0_1","skirt1_1"]' && !('hem' in hemOn.regions) &&
        onNote.includes('2080 of its 2912 px lie over dress\'s art, nearest its spans skirt0_1 1040, skirt1_1 1040 px') && onNote.includes('rides the links skirt0_1, skirt1_1') && hemLoads === null &&
        skirtChains(hemOff) === 'skirt_hem0_,skirt_hem1_,skirt_dress0_,skirt_dress1_' && treePhysics(hemOff) === 8 && rideNote(hemOff) === undefined,
      `the hem across the dress's last tier: trees ${skirtChains(hemOn)}${onWrong.length === 0 ? ' at PR482\'s points' : ` WRONG: ${onWrong.map(([n]) => `${n} ${boneAt(hemOn.bones, n)}`).join('; ')}`}, ${treePhysics(hemOn)} tree constraint(s); hem segments ${JSON.stringify(hemOn.meshes.hem?.segments ?? null)}; note: ${onNote.slice(onNote.indexOf('—'), onNote.indexOf('—') + 120) || 'ABSENT'}…; loads ${codes(hemLoads)}. Planted, the same hem under the dress's box (over none of its art): trees ${skirtChains(hemOff)}, ${treePhysics(hemOff)} tree constraint(s), rider note ${rideNote(hemOff) === undefined ? 'none' : 'WRITTEN'}`,
      "issue #416: a hem See-through returned on its own took the skirt's recipe by its tag beside the declared dress, so one skirt carried two sets of trees, each on its own physics; on the dress it rides the dress's links by the overlap a part on a tail rides by (#391), and a bottomwear part over no link keeps its own trees",
    );
  } finally {
    for (const d of [dressDir, blouseDir, pieceDir, skirtDir, shiftDir, hemDir, belowDir]) rmSync(d, { recursive: true, force: true });
  }
}

/**
 * Issue #572, PR540–PR541: a keyed sibling the cloth recipe leaves behind. The fixture is fixtures/cloth.ts with its
 * back hair cut to the crown block alone, `[72, 20, 96, 52]` — hair that ends above the shoulders, which the proposer
 * drafts as one bone, `bun`, under `head`, keyed beside the fringe's three chains and the lock — proposed with the
 * `front hair` recipe only. By the draft's own tracks (read off the proposal, not typed here): `head` is keyed at
 * one amplitude and `bun` at a smaller one, so once the recipe takes the fringe's and the lock's keys `neck > head >
 * bun` is one unbranched run of keyed links, which `CHAIN_LAG` holds to non-decreasing amplitudes. Before it, `head`
 * had five keyed children and the run stopped at `head`.
 */
function runChainLeftBehindControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { readPartSet, runCli, temp, writeProposeFixture }: ProposeSuiteDependencies,
): void {
  const dir = temp('cloth-left-behind');
  try {
    const parts = CLOTH_PARTS.map((q) => (q.name === 'hair_back' ? { ...q, h: 52, rects: [[72, 20, 96, 52]] as Array<[number, number, number, number]> } : q));
    writeProposeFixture(dir, parts, CLOTH_RIG);
    const P = readPartSet(dir);
    const fringe = { 'front hair': clothRecipe()['front hair'] };
    const plain = propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, fringe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const ampOf = (pp: typeof plain, bone: string): number | null => {
      const t = pp.motion.tracks.find((x) => !('chain' in x) && x.bone === bone && x.prop === 'rotate');
      return t === undefined || 'chain' in t ? null : t.amp;
    };
    const headAmp = ampOf(prop, 'head');
    const bunAmp = ampOf(prop, 'bun');
    // The siblings by definition: the first link of each chain the plain draft hangs from head with an idle track and the draft with the recipe does not.
    const keyedNames = (pp: typeof plain): Set<string> => new Set(pp.motion.tracks.map((t) => ('chain' in t ? t.chain : t.bone)));
    const taken = plain.bones.filter((b) => 'chain' in b && b.parent === 'head' && keyedNames(plain).has(b.chain) && !keyedNames(prop).has(b.chain)).map((b) => ('chain' in b ? `${b.chain}0` : ''));
    const found = chainsLeftBehind(proposalAsConfig(P, plain), proposalAsConfig(P, prop));
    const f = found[0];
    const round3 = (x: number | null): number | null => (x === null ? null : Number(x.toFixed(3)));
    // The negative: the author's config already keys bun at head's amplitude — the left-behind sibling passes (equal is non-decreasing).
    const raise = (pp: typeof plain): typeof plain => ({ ...pp, motion: { ...pp.motion, tracks: pp.motion.tracks.map((t) => (!('chain' in t) && t.bone === 'bun' && t.prop === 'rotate' && headAmp !== null ? { ...t, amp: headAmp } : t)) } });
    const raised = chainsLeftBehind(proposalAsConfig(P, raise(plain)), proposalAsConfig(P, raise(prop)));
    // The second negative: a run the config before the recipe already holds is check's to name, as it was — not one the recipe made.
    const already = chainsLeftBehind(proposalAsConfig(P, prop), proposalAsConfig(P, prop));
    say(
      'PR540_A_KEYED_SIBLING_THE_RECIPE_LEAVES_ALONE_UNDER_ITS_PARENT_IS_NAMED_WITH_BOTH_AMPLITUDES_AND_NONE_WHEN_IT_ALREADY_PASSES',
      headAmp !== null &&
        bunAmp !== null &&
        round3(bunAmp) !== null &&
        (round3(bunAmp) as number) < (round3(headAmp) as number) &&
        taken.length === 4 &&
        found.length === 1 &&
        f.bone === 'bun' &&
        f.above === 'head' &&
        f.chain.join(' > ') === 'neck > head > bun' &&
        f.amp === round3(bunAmp) &&
        f.aboveAmp === round3(headAmp) &&
        JSON.stringify(f.siblings) === JSON.stringify(taken) &&
        f.field === 'motion.tracks bone "bun" prop "rotate" amp' &&
        raised.length === 0 &&
        already.length === 0 &&
        ampOf(prop, 'bun') === ampOf(plain, 'bun'),
      `draft: head amp ${headAmp}, bun amp ${bunAmp}; the recipe took ${taken.join(', ')} (want 4: the fringe's three and the lock); found ${found.length} (want 1): ${f === undefined ? 'none' : `${f.bone} under ${f.above}, ${f.amp} under ${f.aboveAmp}, chain ${f.chain.join(' > ')}, siblings ${f.siblings.join(', ')}, field ${f.field}`}; bun raised to head's amplitude: ${raised.length} (want 0); the run already in the config before: ${already.length} (want 0); the draft's bun track unchanged by the recipe: ${ampOf(prop, 'bun') === ampOf(plain, 'bun')}`,
      'issue #572: the recipe removes the idle keys of the trees it drafts, so a keyed sibling left under the same parent can join it in one unbranched run that CHAIN_LAG then holds to non-decreasing amplitudes; propose reads that with chainFigures, names it, and changes no amplitude',
    );

    // PR541 — the command: the LINT line is printed and counted; with --write-config the written config is what is read,
    // so an input whose bun already keys head's amplitude prints none; the written text is the same with and without the reading.
    const painting = join(dir, 'painting.png');
    const cfgOf = (pp: typeof plain): string => `${JSON.stringify({ key: 'fixture', cloth: fringe, assemble: proposalAssemble(P), bones: pp.bones, meshes: pp.meshes, regions: pp.regions, motion: pp.motion, proposed_rig_scale: pp.proposed_rig_scale }, null, 2)}\n`;
    const low = join(dir, 'lb-low.json');
    const high = join(dir, 'lb-high.json');
    writeFileSync(low, cfgOf(plain));
    writeFileSync(high, cfgOf(raise(plain)));
    const base = ['propose', '--parts', dir, '--source', painting, '--cloth'];
    const bare = runCli([...base, low, '--out', join(dir, 'lb-bare'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const wLow = runCli([...base, low, '--out', join(dir, 'lb-wlow'), '--write-config', join(dir, 'lb-wlow-out.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const wHigh = runCli([...base, high, '--out', join(dir, 'lb-whigh'), '--write-config', join(dir, 'lb-whigh-out.json'), '--no-bust', 'historical fixture: no bust landmarks recorded']);
    const lintOf = (o: string): string[] => o.split('\n').filter((l) => l.startsWith('LINT bun under head: '));
    const countOf = (o: string): string | undefined => o.split('\n').find((l) => / LINT line\(s\) over /.test(l));
    const want = round3(bunAmp)?.toFixed(3) ?? '?';
    const wantAbove = round3(headAmp)?.toFixed(3) ?? '?';
    const says = (l: string | undefined): boolean => l !== undefined && l.includes(`amplitude ${want} below the link above's ${wantAbove} in the keyed chain neck > head > bun`) && l.includes(`(${taken.join(', ')})`) && l.includes(`motion.tracks bone "bun" prop "rotate" amp at ${wantAbove} or more in size passes`);
    const highText = existsSync(join(dir, 'lb-whigh-out.json')) ? readFileSync(join(dir, 'lb-whigh-out.json'), 'utf8') : null;
    say(
      'PR541_PROPOSE_CLOTH_PRINTS_AND_COUNTS_THE_LEFT_BEHIND_LINT_AND_READS_THE_WRITTEN_CONFIG_UNDER_WRITE_CONFIG',
      bare.status === 0 &&
        lintOf(bare.out).length === 1 &&
        says(lintOf(bare.out)[0]) &&
        (countOf(bare.out) ?? '').startsWith('1 LINT line(s)') &&
        wLow.status === 0 &&
        lintOf(wLow.out).length === 1 &&
        says(lintOf(wLow.out)[0]) &&
        wHigh.status === 0 &&
        lintOf(wHigh.out).length === 0 &&
        (countOf(wHigh.out) ?? '').startsWith('0 LINT line(s)') &&
        highText !== null &&
        (JSON.parse(highText) as { motion: { tracks: Array<{ bone?: string; amp?: number }> } }).motion.tracks.find((t) => t.bone === 'bun')?.amp === headAmp,
      `--cloth: exit ${bare.status}, ${lintOf(bare.out).length} left-behind LINT (want 1), ${says(lintOf(bare.out)[0]) ? 'naming both amplitudes, the siblings and the field' : `NOT as derived: ${lintOf(bare.out)[0] ?? 'absent'}`}, count "${countOf(bare.out) ?? 'absent'}"; --write-config over the drafted bun: exit ${wLow.status}, ${lintOf(wLow.out).length} (want 1); over a bun the author raised to head's: exit ${wHigh.status}, ${lintOf(wHigh.out).length} (want 0), count "${countOf(wHigh.out) ?? 'absent'}", the written bun ${highText === null ? 'NOT WRITTEN' : 'keeps the author\'s amplitude'}`,
      'issue #572: the LINT reads what the run hands the author to build — the written config under --write-config, the proposal without it — and never rewrites the amplitude',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { runChainLeftBehindControls, runSkirtInsideProposeControls };
