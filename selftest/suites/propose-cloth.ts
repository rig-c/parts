import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Frame, loadPosable, type Mesh, sampleAnimation, sampleSetupPose } from '@rig-c/core/render';
import {
  CLOTH_PARTS, CLOTH_RIG, clothRecipe, FLOOR_SKIRT_EMPTY_COL_PARTS, FLOOR_SKIRT_PARTS,
  SPLIT_TAIL_PARTS, SPLIT_TAIL_UNCROSSED, splitTailRecipe,
} from '../../fixtures/cloth.ts';
import { rigcRunnerAt } from '../../src/check.ts';
import { type ClothRecipes, draftTrees, linkRows } from '../../src/cloth.ts';
import { type BoneEntry, type CharacterConfig, parseConfig } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { edgeLength, type GeometryPose, type MeshRest, stretchFigures, stretchSeverity } from '../../src/instruments.ts';
import { type PartsFile } from '../../src/parts.ts';
import {
  branchSqueezeLine, checkProposal, DEFAULT_GRID_RULE, lint, lintLine, type Proposal, proposalAssemble,
  propose, serializeProposal,
} from '../../src/propose.ts';
import { encodePngBytes } from '../../src/raster/index.ts';
import type { MeshAttachment } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { ProposeSuiteDependencies } from './propose-types.ts';
import { runRiderProposeControls, runNearEmptyHandControls } from './propose-chains.ts';

/**
 * Issue #364: the cloth recipe's drafts, on fixtures/cloth.ts, every expected value by hand from its rectangles and
 * the recipe's numbers (the derivations sit beside each control).
 */
function runClothProposeControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  dependencies: ProposeSuiteDependencies,
): void {
  const {
    boneAt,
    buildRig,
    codes,
    proposalConfig,
    readPartSet,
    refusals,
    runCli,
    spawnRigc,
    suiteRigc,
    temp,
    writeProposeFixture,
  } = dependencies;
  // PR130 — the length rule by hand: links 3, ratio 0.25 -> q 0.5, weights 1, 0.5, 0.25 (sum 1.75) over 0..175: rows 0, 100, 150, 175.
  const rows = linkRows(0, 175, 3, 0.25);
  const flat = linkRows(10, 40, 3, 1);
  const one = linkRows(0, 30, 1, 0.5);
  say(
    'PR130_LINK_ROWS_SHORTEN_BY_THE_DECLARED_RATIO_AND_SPAN_ROOT_TO_TIP',
    JSON.stringify(rows) === '[0,100,150,175]' && JSON.stringify(flat) === '[10,20,30,40]' && JSON.stringify(one) === '[0,30]',
    `ratio 0.25, 3 links over 0..175 -> ${JSON.stringify(rows)} (want [0,100,150,175]); ratio 1 over 10..40 -> ${JSON.stringify(flat)} (the control: equal links); one link -> ${JSON.stringify(one)}`,
    'issue #364, comment 2 item 8: links shorten toward the tip; the rule is q^j with q = ratio^(1/(links-1)), and ratio 1 is the planted negative that must give equal links',
  );

  const described = draftTrees(
    {
      prefix: 'cloth_', parent: 'hip', rootY: 0, tipY: 175, xAt: () => -0.5, fallbackX: () => 0, frame: 'cloth', edges: 'both',
    },
    { chains: 1, links: 3, split: { at: 1, into: 2 }, length_ratio: 0.2500004, wind: [0, 0], gravity: [0, 0] },
  );
  const [trunk, left, right] = described;
  const signedZero = Object.is(trunk?.points[0]?.[0], -0);
  const fork = trunk?.tipWhy;
  const leftRow = left?.why[1];
  const rightRow = right?.why[1];
  const rowTwo = "link 2's row: the root row + 0.8571 of the span to the tip row (lengths in the ratio 0.25 last to first)";
  say(
    'PR_DRAFT_TREE_NOTES_KEEP_BRANCH_SHARE_AND_ROUNDING_1870PIXELS',
    described.length === 3 && signedZero && fork === "link 1's row, the fork, 0.5 of the way across cloth (tree 0 of 1, the centre of its cell)" &&
    leftRow === `${rowTwo}, 0.25 of the way across cloth in the 24-row band there (branch 0 of 2 of tree 0)` &&
    rightRow === `${rowTwo}, 0.75 of the way across cloth in the 24-row band there (branch 1 of 2 of tree 0)`,
    `fork and branch rows ${JSON.stringify([fork, leftRow, rightRow])}, negative zero ${signedZero}`,
    "The fork's branches have distinct quarter-cell shares. The planted sub-precision ratio and negative half-pixel retain their rounded text and signed zero.",
  );

  const dir = temp('cloth-propose');
  try {
    writeProposeFixture(dir, CLOTH_PARTS, CLOTH_RIG);
    const P = readPartSet(dir);
    const plain = propose(P, undefined, undefined, undefined, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const again = propose(readPartSet(dir), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    // By hand (fixtures/cloth.ts): hip (120, 167); root row 187, tip row 276, span 89; 3 links at the default ratio 0.5:
    //   q = 0.5^(1/2) = 0.70711; cumulative 1, 1.70711 of 2.20711 -> rows 187 + 40.32 = 227.32 -> 227, 187 + 68.84 = 255.84 -> 256.
    //   Tree 0's cell centre 1/8: row 187's band (175..199) is the 60 px tier, 90..149: 90 + 0.125*59 = 97.4 -> 97; the fork at
    //   row 227: its band, 215..239, is the 80 px tier, 80..159: 80 + 0.125*79 = 89.9 -> 90. Branch a of tree 0, 1/16: row 256's
    //   band reaches the 104 px tier, 68..171: 68 + 0.0625*103 = 74.4 -> 74, and the tip row 276 the same. Tree 2's fork, 5/8:
    //   80 + 0.625*79 = 129.4 -> 129; its branch b, (2 + 0.75)/4 = 0.6875: 68 + 0.6875*103 = 138.8 -> 139. The swing: the band's
    //   centre at row 187, 90 + 0.5*59 = 119.5 -> 120 (to even), down to row 227.
    const want: Record<string, string> = {
      skirt0_: '[[97,187]]->[90,227]',
      skirt0a_: '[[90,227],[74,256]]->[74,276]',
      skirt2b_: '[[129,227],[139,256]]->[139,276]',
      skirt_swing: '[120,187]',
    };
    const swingEntry = prop.bones.find((b) => 'name' in b && b.name === 'skirt_swing');
    const swingTip = swingEntry !== undefined && 'name' in swingEntry ? JSON.stringify(swingEntry.tip) : 'absent';
    const wrong = Object.entries(want).filter(([n, v]) => boneAt(prop.bones, n) !== v).map(([n, v]) => `${n} ${boneAt(prop.bones, n)} (want ${v})`);
    const parentOf = (n: string): string | null => {
      const e = prop.bones.find((b) => ('chain' in b ? b.chain : b.name) === n);
      return e === undefined ? null : e.parent;
    };
    const chains = prop.bones.filter((b) => 'chain' in b && b.chain.startsWith('skirt')).map((b) => ('chain' in b ? b.chain : ''));
    const keyed = prop.motion.tracks.map((t) => ('chain' in t ? t.chain : t.bone)).filter((n) => /^(skirt|hairback|lock|bang)/.test(n));
    say(
      'PR131_THE_SKIRT_HANGS_FOUR_FORKED_TREES_AND_A_SWING_AT_THE_HAND_COMPUTED_POINTS_WITH_NO_IDLE_KEY',
      wrong.length === 0 && swingTip === '[120,227]' && chains.length === 12 && parentOf('skirt0a_') === 'skirt0_0' && parentOf('skirt3b_') === 'skirt3_0' && parentOf('skirt2_') === 'hip' && keyed.length === 0,
      `${wrong.length === 0 ? 'every hand-computed chain as derived' : `wrong: ${wrong.join('; ')}`}; skirt_swing's tip ${swingTip} (want [120,227]); ${chains.length} skirt chains (want 12: 4 trunks, 8 branches); skirt0a_ under ${parentOf('skirt0a_')}, skirt3b_ under ${parentOf('skirt3b_')}, skirt2_ under ${parentOf('skirt2_')}; idle tracks on a tree: ${keyed.length === 0 ? 'none' : keyed.join(', ')}`,
      'issue #364: a trunk from the attachment forking into branches, links shortening toward the tip, the trees fanning with the skirt, and physics, not keys — the owner\'s direction',
    );

    const byName = new Map((prop.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const ph = (bone: string): Record<string, unknown> | undefined => byName.get(`physics:${bone}_physics`);
    const tr = byName.get('transform:skirt_swing_0') as Record<string, unknown> | undefined;
    const translates = (prop.constraints ?? []).filter((c) => c.name.endsWith('_translate'));
    const stiff = [ph('skirt0a_1')?.strength, ph('skirt3b_1')?.strength, ph('skirt2a_1')?.strength, ph('hairback_r0_0')?.strength, ph('hairback_r0a_1')?.strength, ph('hairback_l1b_1')?.strength, ph('hairback_l0a_1')?.strength];
    // Depth j of 3 links: wind 2 + 8j/2, gravity 5 + 25j/2 -> skirt2a_0 (depth 1) 6 / 17.5; skirt2a_1 (depth 2) 10 / 30; the swing takes the root's, 2 / 5.
    const ramps = [ph('skirt_swing'), ph('skirt2a_0'), ph('skirt2a_1')].map((c) => `${c?.wind}/${c?.gravity}`);
    const damp = [ph('skirt0a_0')?.damping, ph('skirt1b_0')?.damping, ph('skirt2b_0')?.damping];
    const swingOk =
      ph('skirt0_0') === undefined &&
      ph('skirt_swing') !== undefined &&
      tr !== undefined &&
      JSON.stringify(tr.properties) === '{"rotate":{"offset":-90,"to":{"rotate":{"scale":1.3}}}}' &&
      JSON.stringify(tr.bones) === '["skirt0_0"]' &&
      tr.localSource === true && tr.localTarget === true && tr.additive === true;
    const loads = refusals(() => checkProposal(P, prop));
    say(
      'PR132_EVERY_TREE_LINK_CARRIES_ITS_RULES_PHYSICS_AND_THE_PROPOSAL_LOADS',
      JSON.stringify(stiff) === '[50,50,100,100,50,50,100]' &&
        JSON.stringify(ramps) === '["2/5","6/17.5","10/30"]' &&
        JSON.stringify(damp) === '[0.85,0.7,0.85]' &&
        swingOk &&
        translates.length === 12 &&
        translates.every((c) => !('wind' in c) && !('gravity' in c) && c.x === 0.2) &&
        (prop.constraints ?? []).length === 62 &&
        loads === null &&
        serializeProposal(prop) === serializeProposal(again),
      `strength skirt0a_1, skirt3b_1 (edges), skirt2a_1 (branch), hairback_r0_0 (trunk), hairback_r0a_1, hairback_l1b_1 (each side's outer edge), hairback_l0a_1 (inner) ${JSON.stringify(stiff)} (want [50,50,100,100,50,50,100], the recipe's defaults); wind/gravity on the swing and at depth 1, 2 ${JSON.stringify(ramps)}; damping trees 0, 1, 2 ${JSON.stringify(damp)}; swing: link 0 free of physics, one transform per tree, scale 1.3 for tree 0, rest -90 subtracted ${swingOk}; ${translates.length} translate constraint(s), none with a response (want 12: 8 skirt tips, the lock's, the fringe's 3); ${(prop.constraints ?? []).length} constraints (want 62); the proposal loads as a config: ${codes(loads)}; two runs identical: ${serializeProposal(prop) === serializeProposal(again)}`,
      'issue #364: stiffness by trunk, branch and edge, the edge softer (strength does not fall along a chain; motion accumulates down it); the response growing root to tip; neighbouring trees out of phase; translate on dangling ends without the response that stretches them; one shared swing driving each tree by its scale',
    );

    const plainAgain = serializeProposal(propose(P, undefined, null, DEFAULT_GRID_RULE, null, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    say(
      'PR133_WITHOUT_A_RECIPE_THE_PROPOSAL_IS_THE_ONE_WRITTEN_BEFORE',
      plainAgain === serializeProposal(plain) && plain.constraints === undefined && boneAt(plain.bones, 'skirt_c') !== 'absent' && serializeProposal(prop) !== serializeProposal(plain),
      `no recipe: ${plainAgain === serializeProposal(plain) ? 'byte-identical to propose(P)' : 'DIFFERENT'}, constraints ${plain.constraints === undefined ? 'absent' : 'PRESENT'}, the keyed skirt_c ${boneAt(plain.bones, 'skirt_c')}; with the recipe the bytes differ: ${serializeProposal(prop) !== serializeProposal(plain)}`,
      'opt-in: a config without cloth proposes what it proposed before, so no existing build moves; the recipe run is the planted difference the comparison must see',
    );

    // PR134 — a recipe that drafts nothing: no bottomwear part; back hair that ends above the shoulders (a bun).
    const noSkirt = temp('cloth-noskirt');
    const bun = temp('cloth-bun');
    try {
      writeProposeFixture(noSkirt, CLOTH_PARTS.filter((q) => q.name !== 'skirt'), CLOTH_RIG);
      writeProposeFixture(bun, CLOTH_PARTS.map((q) => (q.name === 'hair_back' ? { ...q, h: 60, rects: [[72, 20, 96, 52], [50, 72, 26, 8], [164, 72, 26, 8]] as Array<[number, number, number, number]> } : q)), CLOTH_RIG);
      const e1 = refusals(() => propose(readPartSet(noSkirt), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      const e2 = refusals(() => propose(readPartSet(bun), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      const ok = refusals(() => propose(readPartSet(noSkirt), undefined, null, DEFAULT_GRID_RULE, { 'back hair': clothRecipe()['back hair'] }, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
      say(
        'PR134_A_RECIPE_THAT_DRAFTS_NOTHING_IS_REFUSED_BY_NAME',
        e1 !== null && e1.problems.length === 1 && e1.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e1.problems[0].object === 'config.cloth."bottomwear"' &&
          e2 !== null && e2.problems.length === 1 && e2.problems[0].code === 'PROPOSE_CLOTH_DRAFTED' && e2.problems[0].object === 'config.cloth."back hair"' && e2.problems[0].detail.includes('bun') &&
          ok === null,
        `no bottomwear part: ${codes(e1)}; back hair ending at y 80 (above the shoulders): ${codes(e2)}; the same parts with only the back hair recipe: ${ok === null ? 'proposed' : codes(ok)}`,
        'a recipe is a declaration about the rig; one that shapes nothing would be read later as a skirt or hair that answers the wind, and nothing would',
      );
    } finally {
      rmSync(noSkirt, { recursive: true, force: true });
      rmSync(bun, { recursive: true, force: true });
    }

    // PR515 — issue #403: on fixtures/cloth.ts, the forked trees' outer branch takes edge strength 50 while its inner
    // sibling keeps branch strength 100 across the cell boundary at r < grid, so lint names the fork's bones and the
    // mechanism ("the weights where two branches' cells meet"); split.hold_tip: true holds sibling branches to branch
    // strength (100) and raises r to grid, clearing the lint, and an unbranched recipe has no branch squeeze.
    const defaultLint = lint(P, prop);
    const skirtSq = defaultLint.branchSqueezes.find((b) => b.mesh === 'skirt') ?? null;
    const skirtLine = skirtSq === null ? '' : branchSqueezeLine(skirtSq);
    const baseRecipe = clothRecipe();
    const heldRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': {
        ...baseRecipe['back hair']!,
        split: { ...baseRecipe['back hair']!.split!, hold_tip: true },
      },
      bottomwear: {
        ...baseRecipe.bottomwear!,
        split: { ...baseRecipe.bottomwear!.split!, hold_tip: true },
      },
    };
    const unsplitRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': { ...baseRecipe['back hair']!, split: undefined },
      bottomwear: { ...baseRecipe.bottomwear!, split: undefined },
    };
    const heldProp = propose(P, undefined, null, DEFAULT_GRID_RULE, heldRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const heldLint = lint(P, heldProp);
    const unsplitProp = propose(P, undefined, null, DEFAULT_GRID_RULE, unsplitRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const unsplitLint = lint(P, unsplitProp);
    const heldByName = new Map((heldProp.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const heldPh = (bone: string): Record<string, unknown> | undefined => heldByName.get(`physics:${bone}_physics`);
    const heldStiff = [heldPh('skirt0a_1')?.strength, heldPh('skirt0b_1')?.strength, heldPh('skirt3a_1')?.strength, heldPh('skirt3b_1')?.strength, heldPh('hairback_r0a_1')?.strength, heldPh('hairback_l1b_1')?.strength];
    const skirtMeshHeld = heldProp.meshes.skirt as { grid: number; r: number };
    const hairMeshHeld = heldProp.meshes.hair_back as { grid: number; r: number };
    const heldLoads = refusals(() => checkProposal(P, heldProp));
    say(
      'PR515_A_BRANCHED_TREE_S_SQUEEZED_TIP_IS_NAMED_BY_BONES_AND_MECHANISM_AND_HELD_BY_HOLD_TIP',
      defaultLint.branchSqueezes.length === 3 &&
        skirtSq !== null &&
        skirtSq.parent === 'skirt0_0' &&
        skirtSq.a === 'skirt0a_1' &&
        skirtSq.b === 'skirt0b_1' &&
        skirtSq.tipGap === 13 &&
        skirtSq.r === 4 &&
        skirtSq.grid === 10 &&
        skirtSq.strengthA === 50 &&
        skirtSq.strengthB === 100 &&
        skirtSq.triangle === 218 &&
        JSON.stringify(skirtSq.edge) === '[134,135]' &&
        skirtLine.startsWith("LINT skirt0a_1 and skirt0b_1 (forked from skirt0_0) on mesh 'skirt' squeeze their tip:") &&
        skirtLine.includes("the weights where two branches' cells meet") &&
        skirtLine.includes('split.hold_tip: true') &&
        heldLint.branchSqueezes.length === 0 &&
        JSON.stringify(heldStiff) === '[100,100,100,100,100,100]' &&
        skirtMeshHeld.r === skirtMeshHeld.grid &&
        skirtMeshHeld.r === 10 &&
        hairMeshHeld.r === hairMeshHeld.grid &&
        hairMeshHeld.r === 14 &&
        heldProp.notes.some((n) => n.includes('a 1-link trunk forking into 2 branches (tip held)')) &&
        heldLoads === null &&
        unsplitLint.branchSqueezes.length === 0,
      `default split: ${defaultLint.branchSqueezes.length} branch squeeze(s), skirt line ${JSON.stringify(skirtLine.slice(0, 180))}…; with hold_tip: true -> ${heldLint.branchSqueezes.length} branch squeeze(s), strengths ${JSON.stringify(heldStiff)}, skirt r ${skirtMeshHeld.r}/${skirtMeshHeld.grid}, hair_back r ${hairMeshHeld.r}/${hairMeshHeld.grid}, loads ${codes(heldLoads)}; unsplit -> ${unsplitLint.branchSqueezes.length} branch squeeze(s)`,
      'issue #403: at r < grid on a forked tree whose outer branch takes edge strength 50 while its inner sibling keeps branch strength 100, the cell boundary between their tips closes under wind and sway (0.7073 / 0.6622 vs 0.8776 / 0.8260 unsplit); lint names the fork\'s bones and the mechanism, and split.hold_tip: true keeps branch strength across the fork and raises r to grid (0.9170 / 0.8561)',
    );

    // PR517 — issue #392: when split.hold_tip: true is paired with an explicit strength block, the outer branches take
    // the declared strength.edge while r >= grid holds the fork free of branch-squeeze lint, and buildRig smooths sibling
    // fork shares across mesh edges (FORK_SMOOTH_PASSES = 4, up to FORK_SMOOTH_MAX_INFLUENCES = 8) unless r < grid or
    // explicit influences are declared.
    const expRecipe: ClothRecipes = {
      ...baseRecipe,
      bottomwear: {
        ...baseRecipe.bottomwear!,
        split: { ...baseRecipe.bottomwear!.split!, hold_tip: true },
        strength: { trunk: 50, branch: 110, edge: 45 },
      },
      'back hair': {
        ...baseRecipe['back hair']!,
        split: { ...baseRecipe['back hair']!.split!, hold_tip: true },
        strength: { trunk: 100, branch: 68, edge: 68 },
      },
    };
    const expProp = propose(P, undefined, null, DEFAULT_GRID_RULE, expRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const expLint = lint(P, expProp);
    const expByName = new Map((expProp.constraints ?? []).map((c) => [`${c.type}:${c.name}`, c]));
    const expPh = (bone: string): Record<string, unknown> | undefined => expByName.get(`physics:${bone}_physics`);
    const expStiff = [expPh('skirt0a_1')?.strength, expPh('skirt0b_1')?.strength, expPh('skirt3a_1')?.strength, expPh('skirt3b_1')?.strength, expPh('hairback_r0_0')?.strength, expPh('hairback_r0a_1')?.strength, expPh('hairback_r0b_1')?.strength];
    const toClothCfg = (pr: Proposal): CharacterConfig =>
      parseConfig({
        key: 'cloth',
        assemble: { rig_scale: 1, plan: CLOTH_PARTS.map((p) => [p.name, ...p.from.split(':')]) },
        bones: pr.bones,
        meshes: pr.meshes,
        regions: pr.regions,
        motion: pr.motion,
        constraints: pr.constraints,
      });
    const clothPartsFile: PartsFile = { rig_size: [P.W, P.H], scale_rig_per_source: P.rigScale, parts: [...P.recs], ghost_px: {} };
    const unheldRig = buildRig(toClothCfg(prop), clothPartsFile, P.images);
    const heldRig = buildRig(toClothCfg(expProp), clothPartsFile, P.images);
    const cappedProp = JSON.parse(JSON.stringify(expProp)) as Proposal;
    (cappedProp.meshes.skirt as { influences?: { maxInfluences?: number } }).influences = { maxInfluences: 2 };
    const cappedRig = buildRig(toClothCfg(cappedProp), clothPartsFile, P.images);
    const weightStats = (built: ReturnType<typeof buildRig>, slot: string): { mx: number; over4: number; both0: number } => {
      const att = built.rig.skins.default[slot][slot] as MeshAttachment;
      const w = att.weights;
      const mx = Math.max(...w.map((vw) => vw.length));
      const over4 = w.filter((vw) => vw.length > 4).length;
      const both0 = w.filter((vw) => vw.some((b) => b.bone.startsWith('skirt0a_')) && vw.some((b) => b.bone.startsWith('skirt0b_'))).length;
      return { mx, over4, both0 };
    };
    const uSkirt = weightStats(unheldRig, 'skirt');
    const hSkirt = weightStats(heldRig, 'skirt');
    const hHair = weightStats(heldRig, 'hair_back');
    const cSkirt = weightStats(cappedRig, 'skirt');
    say(
      'PR517_EXPLICIT_STRENGTH_WITH_HOLD_TIP_KEEPS_DECLARED_EDGE_AND_HELD_FORK_MESHES_SMOOTH_SIBLING_SHARES',
      JSON.stringify(expStiff) === '[45,110,110,45,100,68,68]' &&
        expLint.branchSqueezes.length === 0 &&
        uSkirt.mx === 4 &&
        uSkirt.over4 === 0 &&
        uSkirt.both0 === 29 &&
        hSkirt.mx === 8 &&
        hSkirt.over4 === 136 &&
        hSkirt.both0 === 45 &&
        hHair.mx === 8 &&
        hHair.over4 === 133 &&
        cSkirt.mx === 2 &&
        cSkirt.over4 === 0 &&
        cSkirt.both0 === 11,
      `explicit strengths with hold_tip: ${JSON.stringify(expStiff)} (want [45,110,110,45,100,68,68]), ${expLint.branchSqueezes.length} branch squeeze(s); unheld skirt weights max ${uSkirt.mx} (${uSkirt.over4} > 4, ${uSkirt.both0} sharing skirt0a/b); held skirt max ${hSkirt.mx} (${hSkirt.over4} > 4, ${hSkirt.both0} sharing skirt0a/b), held hair_back max ${hHair.mx} (${hHair.over4} > 4); capped (maxInfluences 2) max ${cSkirt.mx} (${cSkirt.over4} > 4, ${cSkirt.both0} sharing skirt0a/b)`,
      'issue #392: when strength is omitted, split.hold_tip: true holds outer branches to branch strength (100, PR515), and when strength is written explicitly its edge value is honoured while r >= grid keeps the fork held; in buildRig, a held-fork mesh (r >= grid, forked chains sharing a parent, no explicit influences) smooths each fork\'s branch shares across mesh edges (4 passes, floor 0.005, cap 8), while an unheld mesh (r < grid) or one with explicit influences keeps its cap',
    );

    // PR518 — issues #390, #445, #461: omitting `chains` on `back hair` derives the tree count per side from the visible
    // hair masses (connected components below the root row, merged within one grid cell) and places
    // max(1, floor(w / (4 * grid)) + 1) trees inside each mass across its root-row width w, rooted at that mass's top
    // row and inside its columns (1 per side on the narrow-tail fixture where w = 26 px < 4 * 14; 2 on the r side and 1
    // on the l side when two separated narrow masses hang on r; 2 per side on a 98 px = 7 * 14 wide tail mass per side
    // and 3 on a 118 px = 8.4 * 14 wide tail mass, holding TEXTURE_STRETCH on hair_back at or below the 1.26.0 plate's
    // value for the same triangle), `lint` names the masses and their columns when trees do not match the width-derived
    // mass count or leave a mass's columns, and an explicit `chains` that exceeds floor(width / grid) or roots a tree
    // outside the 15 px dilated art mask is refused by PROPOSE_CLOTH_BACK_HAIR_CHAINS.
    const omittedWideRecipe: ClothRecipes = {
      ...baseRecipe,
      'back hair': { links: 3, split: { at: 1, into: 2 }, wind: [1, 8], gravity: [4, 24] },
    };
    const omittedWideProp = propose(P, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const omittedWideLint = lint(P, omittedWideProp);
    const wideForcedLintLines = defaultLint.findings.filter((f) => f.kind === 'back-hair-masses').map(lintLine);
    const omittedWideChains = omittedWideProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const rChainsWide = omittedWideChains.filter((b) => b.chain.startsWith('hairback_r'));
    const lChainsWide = omittedWideChains.filter((b) => b.chain.startsWith('hairback_l'));
    const rInsideMass = rChainsWide.every((c) => [...c.points, c.tip].every(([x]) => x >= 50 && x <= 75));
    const lInsideMass = lChainsWide.every((c) => [...c.points, c.tip].every(([x]) => x >= 164 && x <= 189));
    // Two separated hanging masses on the r side (x=30..45, y=72..299 and x=64..79, y=80..299, 18 px apart > 14 px grid)
    // and one on the l side (x=164..189, y=72..299).
    const twoMassParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 30,
            w: 160,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [30, 72, 16, 228] as [number, number, number, number],
              [64, 80, 16, 220] as [number, number, number, number],
              [164, 72, 26, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const twoMassDir = join(dir, 'two-mass');
    writeProposeFixture(twoMassDir, twoMassParts, CLOTH_RIG);
    const twoMassP = readPartSet(twoMassDir);
    const twoMassProp = propose(twoMassP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const twoMassLint = lint(twoMassP, twoMassProp);
    const twoMassChains = twoMassProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const r0Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_r0')).every((c) => [...c.points, c.tip].every(([x]) => x >= 30 && x <= 45));
    const r1Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_r1')).every((c) => [...c.points, c.tip].every(([x]) => x >= 64 && x <= 79));
    const l0Inside = twoMassChains.filter((b) => b.chain.startsWith('hairback_l0')).every((c) => [...c.points, c.tip].every(([x]) => x >= 164 && x <= 189));
    // Issue #461 (Bars 1 & 4): a wide single-mass back-hair tail on each side of the eye axis below an undivided crown
    // (x=20..117, y=72..299 on r, w=98 = 7*14 px; x=122..219, y=72..299 on l, w=98 = 7*14 px; and an 8.4-grid-cell mass
    // x=2..119, w=118 px on r).
    const wideTailParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 20,
            w: 200,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [20, 72, 98, 228] as [number, number, number, number],
              [122, 72, 98, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const wideTailDir = join(dir, 'wide-tail');
    writeProposeFixture(wideTailDir, wideTailParts, CLOTH_RIG);
    const wideTailP = readPartSet(wideTailDir);
    const wideTailProp = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const wideTailLint = lint(wideTailP, wideTailProp);
    const wideTail126Prop = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const wideTail130Prop = propose(wideTailP, undefined, null, DEFAULT_GRID_RULE, {
      ...baseRecipe,
      'back hair': { ...omittedWideRecipe['back hair']!, chains: 1 },
    }, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    for (const b of wideTail130Prop.bones) {
      if ('chain' in b && b.chain === 'hairback_r0_') b.points[0] = [68, 72];
      if ('chain' in b && b.chain === 'hairback_l0_') b.points[0] = [171, 72];
    }
    const wideTailChains = wideTailProp.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_'));
    const wideRInside = wideTailChains.filter((b) => b.chain.startsWith('hairback_r')).every((c) => [...c.points, c.tip].every(([x]) => x >= 20 && x <= 117));
    const wideLInside = wideTailChains.filter((b) => b.chain.startsWith('hairback_l')).every((c) => [...c.points, c.tip].every(([x]) => x >= 122 && x <= 219));
    const threeTreeParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            x: 0,
            y: 20,
            w: 220,
            h: 140,
            rects: [
              [72, 20, 96, 52] as [number, number, number, number],
              [0, 72, 118, 88] as [number, number, number, number],
              [122, 72, 98, 88] as [number, number, number, number],
            ],
          }
        : p,
    );
    const threeTreeDir = join(dir, 'three-tree-tail');
    writeProposeFixture(threeTreeDir, threeTreeParts, CLOTH_RIG);
    const threeTreeP = readPartSet(threeTreeDir);
    const threeTreeProp = propose(threeTreeP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const threeTreeLint = lint(threeTreeP, threeTreeProp);
    const threeTreeRInside = threeTreeProp.bones
      .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('hairback_r'))
      .every((c) => [...c.points, c.tip].every(([x]) => x >= 0 && x <= 117));
    const rigcRunWide = rigcRunnerAt(suiteRigc(), spawnRigc);
    const measureWideTailStretch = (label: string, pr: Proposal): { severity: number; tri269: number; tri271: number } => {
      const sub = join(wideTailDir, label);
      mkdirSync(join(sub, 'images'), { recursive: true });
      const cfg = parseConfig({
        key: 'cloth',
        assemble: { rig_scale: 1, plan: wideTailParts.map((p) => [p.name, ...p.from.split(':')]) },
        bones: pr.bones,
        meshes: pr.meshes,
        regions: pr.regions,
        motion: pr.motion,
        constraints: pr.constraints,
      });
      const pf: PartsFile = { rig_size: [wideTailP.W, wideTailP.H], scale_rig_per_source: wideTailP.rigScale, parts: [...wideTailP.recs], ghost_px: {} };
      const out = buildRig(cfg, pf, wideTailP.images);
      for (const [file, img] of out.images) writeFileSync(join(sub, 'images', file), encodePngBytes(img));
      const rigPath = join(sub, 'rig.json');
      const motionPath = join(sub, 'motion.json');
      writeFileSync(rigPath, JSON.stringify(out.rig));
      writeFileSync(motionPath, JSON.stringify(out.motion));
      const bSub = join(sub, 'build');
      mkdirSync(bSub, { recursive: true });
      rigcRunWide(['build', '--rig', rigPath, '--motion', motionPath, '--out', bSub, '--profile', 'spine']);
      const { data } = loadPosable(join(bSub, 'skeleton.json'), join(bSub, 'skeleton.atlas'), bSub);
      const setup = sampleSetupPose(data, { bones: true })[0];
      const hbPiece = setup.pieces.find((q) => q.slot === 'hair_back') as Mesh;
      const meshes: MeshRest[] = [
        {
          slot: 'hair_back',
          attachment: 'hair_back',
          vertices: Array.from(hbPiece.world),
          triangles: Array.from(hbPiece.triangles),
        },
      ];
      const idleFrames = sampleAnimation(data, 'idle', 12, { bones: true });
      const geoFrames: GeometryPose[] = idleFrames.map((f, idx) => ({
        index: idx,
        attachments: [
          {
            slot: 'hair_back',
            attachment: 'hair_back',
            vertices: Array.from((f.pieces.find((q) => q.slot === 'hair_back') as Mesh).world),
          },
        ],
      }));
      const fig = stretchFigures(meshes, geoFrames)[0];
      const severity = Math.max(stretchSeverity(fig.max!.ratio), stretchSeverity(fig.min!.ratio));
      return {
        severity,
        tri269: fig.min!.triangle === 269 ? stretchSeverity(fig.min!.ratio) : severity,
        tri271: fig.max!.triangle === 271 ? stretchSeverity(fig.max!.ratio) : severity,
      };
    };
    const stretchWidth = measureWideTailStretch('width-461', wideTailProp);
    const stretch126 = measureWideTailStretch('plate-126', wideTail126Prop);
    const stretch130 = measureWideTailStretch('one-tree-130', wideTail130Prop);
    const wideTooManyErr = refusals(() =>
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, chains: 4 },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    // The gapped root row holds the 14 px outer tail and two 2 px taps per side. The cap is one tree per side.
    // The declared two-tree layout also places inner roots at [102, 69] and [138, 69] outside the dilated art.
    const gappedParts = CLOTH_PARTS.map((p) =>
      p.name === 'hair_back'
        ? {
            ...p,
            rects: [
              [50, 20, 14, 280] as [number, number, number, number],
              [85, 69, 2, 1] as [number, number, number, number],
              [118, 69, 2, 1] as [number, number, number, number],
              [121, 69, 2, 1] as [number, number, number, number],
              [154, 69, 2, 1] as [number, number, number, number],
              [176, 20, 14, 280] as [number, number, number, number],
              [50, 72, 26, 228] as [number, number, number, number],
              [164, 72, 26, 228] as [number, number, number, number],
            ],
          }
        : p,
    );
    const gappedDir = join(dir, 'gapped');
    writeProposeFixture(gappedDir, gappedParts, CLOTH_RIG);
    const gappedP = readPartSet(gappedDir);
    const gappedOmittedProp = propose(gappedP, undefined, null, DEFAULT_GRID_RULE, omittedWideRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const gappedLint = lint(gappedP, gappedOmittedProp);
    const gappedTwoErr = refusals(() => propose(gappedP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' }));
    const gappedProblem = gappedTwoErr?.problems[0];
    say(
      'PR1871_BACK_HAIR_EXCESS_COUNT_KEEPS_OFF_ART_ROOTS_IN_THE_REFUSAL',
      gappedTwoErr?.problems.length === 1 &&
        gappedProblem?.code === 'PROPOSE_CLOTH_BACK_HAIR_CHAINS' &&
        gappedProblem.object === 'config.cloth."back hair".chains' &&
        gappedProblem.detail ===
          'declares 2 tree(s) per side on "hair_back", and at the root row y=69 the tail is 18 px wide on the r side and 18 px on the l side on a 14 px mesh grid ' +
          '(at most 1 tree(s) per side fit inside the art; off the art: hairback_r1_0 at [102, 69] (alpha 0), hairback_l0_0 at [138, 69] (alpha 0)) ' +
          '— set chains to at most 1, or leave chains out to derive it from the tail\'s width',
      gappedProblem?.detail ?? 'accepted two trees',
      'The width cap and each off-art root are reported for the same request, in right-then-left order.',
    );
    say(
      'PR518_BACK_HAIR_CHAINS_DERIVED_FROM_ROOT_ROW_TAIL_WIDTH_AND_EXCESS_OR_OFF_ART_REFUSED',
      omittedWideProp.meshes.hair_back.segments.slice(1).join(',') === 'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        boneAt(omittedWideProp.bones, 'hairback_r0_') === '[[62,72]]->[62,173]' &&
        boneAt(omittedWideProp.bones, 'hairback_l0_') === '[[176,72]]->[176,173]' &&
        rInsideMass &&
        lInsideMass &&
        omittedWideLint.findings.length === 0 &&
        wideForcedLintLines.length === 2 &&
        wideForcedLintLines[0] ===
          "LINT hairback_r0_, hairback_r1_ on mesh 'hair_back' (side r): 2 tree(s) for 1 visible hair mass(es) (mass 0 columns x=50..75, y=72..299); outside mass columns: hairback_r1_0 at [102, 69] (outside x=50..75) — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns" &&
        wideForcedLintLines[1] ===
          "LINT hairback_l0_, hairback_l1_ on mesh 'hair_back' (side l): 2 tree(s) for 1 visible hair mass(es) (mass 0 columns x=164..189, y=72..299); outside mass columns: hairback_l0_0 at [137, 69] (outside x=164..189) — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns" &&
        twoMassProp.meshes.hair_back.segments.slice(1).join(',') ===
          'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_r1_,hairback_r1a_,hairback_r1b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        boneAt(twoMassProp.bones, 'hairback_r0_') === '[[38,72]]->[38,173]' &&
        boneAt(twoMassProp.bones, 'hairback_r1_') === '[[72,80]]->[72,178]' &&
        boneAt(twoMassProp.bones, 'hairback_l0_') === '[[176,72]]->[176,173]' &&
        r0Inside &&
        r1Inside &&
        l0Inside &&
        twoMassLint.findings.length === 0 &&
        wideTailProp.meshes.hair_back.segments.slice(1).join(',') ===
          'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_r1_,hairback_r1a_,hairback_r1b_,hairback_l0_,hairback_l0a_,hairback_l0b_,hairback_l1_,hairback_l1a_,hairback_l1b_' &&
        wideRInside &&
        wideLInside &&
        wideTailLint.findings.length === 0 &&
        threeTreeProp.meshes.hair_back.segments.filter((s): s is string => typeof s === 'string' && /^hairback_r\d+_$/.test(s)).join(',') ===
          'hairback_r0_,hairback_r1_,hairback_r2_' &&
        threeTreeRInside &&
        threeTreeLint.findings.length === 0 &&
        stretchWidth.severity <= stretch126.severity &&
        stretchWidth.tri269 <= stretch126.tri269 &&
        stretchWidth.tri271 <= stretch126.tri271 &&
        stretchWidth.severity < stretch130.severity &&
        wideTooManyErr !== null &&
        wideTooManyErr.problems.length === 1 &&
        wideTooManyErr.problems[0].code === 'PROPOSE_CLOTH_BACK_HAIR_CHAINS' &&
        wideTooManyErr.problems[0].detail.includes('at the root row y=69 the tail is 48 px wide on the r side and 48 px on the l side on a 14 px mesh grid (at most 3 tree(s) per side fit inside the art)') &&
        gappedOmittedProp.meshes.hair_back.segments.slice(1).join(',') === 'hairback_r0_,hairback_r0a_,hairback_r0b_,hairback_l0_,hairback_l0a_,hairback_l0b_' &&
        gappedLint.findings.length === 0 &&
        gappedTwoErr !== null &&
        gappedTwoErr.problems.length === 1 &&
        gappedTwoErr.problems[0].code === 'PROPOSE_CLOTH_BACK_HAIR_CHAINS' &&
        gappedTwoErr.problems[0].detail.includes('off the art: hairback_r1_0 at [102, 69] (alpha 0), hairback_l0_0 at [138, 69] (alpha 0)'),
      `narrow tail (26 px/side on 14 px grid) -> 1 tree/side (hairback_r0_ ${boneAt(omittedWideProp.bones, 'hairback_r0_')} in x=50..75: ${rInsideMass}, hairback_l0_ ${boneAt(omittedWideProp.bones, 'hairback_l0_')} in x=164..189: ${lInsideMass}), ${omittedWideLint.findings.length} lint finding(s); forced chains: 2 -> lint ${JSON.stringify(wideForcedLintLines)}; two masses on r + one on l -> [${twoMassProp.meshes.hair_back.segments.slice(1).join(', ')}], ${twoMassLint.findings.length} lint finding(s); wide tail (98 px = 7*14 px/side) -> 2 trees/side inside x=20..117 & x=122..219 (${wideRInside && wideLInside}), ${wideTailLint.findings.length} lint, stretch ${pyRound(stretchWidth.severity, 4)} <= 1.26.0 plate ${pyRound(stretch126.severity, 4)} < 1-tree 1.30.0 ${pyRound(stretch130.severity, 4)} (tri 269: ${pyRound(stretchWidth.tri269, 4)} <= ${pyRound(stretch126.tri269, 4)}, tri 271: ${pyRound(stretchWidth.tri271, 4)} <= ${pyRound(stretch126.tri271, 4)}); 118 px (8.4*14) mass -> 3 trees (${threeTreeRInside}, ${threeTreeLint.findings.length} lint); chains: 4 -> ${codes(wideTooManyErr)}; gapped twin tails chains: 2 -> ${codes(gappedTwoErr)}`,
      'issues #390, #445, #461: when cloth."back hair".chains is omitted, propose --cloth derives the tree count per side from the visible hair masses and places max(1, floor(w / (4 * grid)) + 1) trees across each mass\'s root-row width w, rooted at that mass\'s top row and inside its columns, holding TEXTURE_STRETCH on a wide single-mass tail at or below the 1.26.0 plate; lint names the masses and their columns when trees do not match or leave a mass\'s columns, and an explicit count that exceeds the width cap or places a root off the art is refused by PROPOSE_CLOTH_BACK_HAIR_CHAINS',
    );

    // PR520 — issue #437: a declared cloth tree over a list of parts (["hair_back", "hair_back_front"]) drafts one
    // chain across the union, weights each part only to the links whose span crosses its opaque art (Bar 1), holds the
    // seam between consecutive parts within <= 1 rig px under the wind example's gust (Bar 2), refuses any part in the
    // list that no link crosses by name with PROPOSE_CLOTH_PART (Bar 3), and keeps single-part declarations
    // byte-identical (Bar 4).
    const splitDir = join(dir, 'split-tail');
    writeProposeFixture(splitDir, SPLIT_TAIL_PARTS, CLOTH_RIG);
    const splitP = readPartSet(splitDir);
    const splitProp = propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'hair_back_front']), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const splitUnjoinedProp = propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back']), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const splitCfgPath = join(splitDir, 'config-joined.json');
    writeFileSync(splitCfgPath, JSON.stringify({ ...proposalConfig(SPLIT_TAIL_PARTS, splitProp), assemble: proposalAssemble(splitP), constraints: splitProp.constraints ?? [] }));
    const splitRigDir = join(splitDir, 'rig-joined');
    const splitRigRun = runCli(['rig', '--config', splitCfgPath, '--parts', splitDir, '--out', splitRigDir]);
    const splitBuildDir = join(splitDir, 'build-joined');
    mkdirSync(splitBuildDir, { recursive: true });
    const rigcRun = rigcRunnerAt(suiteRigc(), spawnRigc);
    const splitRigcRun = rigcRun(['build', '--rig', join(splitRigDir, 'rig.json'), '--motion', join(splitRigDir, 'motion.json'), '--out', splitBuildDir, '--profile', 'spine']);

    const unjoinedCfgPath = join(splitDir, 'config-unjoined.json');
    writeFileSync(unjoinedCfgPath, JSON.stringify({ ...proposalConfig(SPLIT_TAIL_PARTS, splitUnjoinedProp), assemble: proposalAssemble(splitP), constraints: splitUnjoinedProp.constraints ?? [] }));
    const unjoinedRigDir = join(splitDir, 'rig-unjoined');
    runCli(['rig', '--config', unjoinedCfgPath, '--parts', splitDir, '--out', unjoinedRigDir]);
    const unjoinedBuildDir = join(splitDir, 'build-unjoined');
    mkdirSync(unjoinedBuildDir, { recursive: true });
    rigcRun(['build', '--rig', join(unjoinedRigDir, 'rig.json'), '--motion', join(unjoinedRigDir, 'motion.json'), '--out', unjoinedBuildDir, '--profile', 'spine']);

    type W437 = { bone: string; weight: number };
    const splitRigJson = JSON.parse(readFileSync(join(splitRigDir, 'rig.json'), 'utf8')) as {
      skins: Record<string, Record<string, Record<string, { weights?: W437[][] }>>>;
    };
    const hbWeights = splitRigJson.skins.default?.hair_back?.hair_back?.weights ?? [];
    const hbfWeights = splitRigJson.skins.default?.hair_back_front?.hair_back_front?.weights ?? [];
    const hbBones = [...new Set(hbWeights.flatMap((ws) => ws.filter((w) => w.weight > 0).map((w) => w.bone)))].sort().join(',');
    const hbfBones = [...new Set(hbfWeights.flatMap((ws) => ws.filter((w) => w.weight > 0).map((w) => w.bone)))].sort().join(',');
    const bar1Ok =
      splitRigRun.status === 0 &&
      splitRigcRun.status === 0 &&
      splitProp.meshes.hair_back.segments.join(',') === 'hairback_r0_0,hairback_r0_1' &&
      splitProp.meshes.hair_back_front?.segments.join(',') === 'hairback_r0_2' &&
      !('hair_back_front' in splitProp.regions) &&
      hbBones === 'hairback_r0_0,hairback_r0_1' &&
      hbfBones === 'hairback_r0_2' &&
      hbfWeights.length > 0 &&
      hbfWeights.every((ws) => ws.length === 1 && ws[0].bone === 'hairback_r0_2' && ws[0].weight === 1);

    const measureSeamUnderWind = (bDir: string): { maxSeam: number; axisSeam: number } => {
      const { data } = loadPosable(join(bDir, 'skeleton.json'), join(bDir, 'skeleton.atlas'), bDir);
      const locateCropPoint = (setupFrame: Frame, slotName: string, cx: number, cy: number) => {
        const piece = setupFrame.pieces.find((q) => q.slot === slotName);
        if (!piece) throw new Error(`missing slot ${slotName}`);
        const rootSnap = (setupFrame.bones ?? []).find((b) => b.name === 'root')!;
        const ox = rootSnap.worldX - CLOTH_RIG.w / 2;
        const oy = rootSnap.worldY;
        const X = cx + ox;
        const Y = cropToSpineY(cy, CLOTH_RIG.h) + oy;
        if (piece.kind === 'region') {
          const w = piece.world;
          const tri = [0, 1, 2, 0, 2, 3];
          for (let t = 0; t < tri.length; t += 3) {
            const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
            const det = (w[2 * j + 1] - w[2 * l + 1]) * (w[2 * i] - w[2 * l]) + (w[2 * l] - w[2 * j]) * (w[2 * i + 1] - w[2 * l + 1]);
            const u = ((w[2 * j + 1] - w[2 * l + 1]) * (X - w[2 * l]) + (w[2 * l] - w[2 * j]) * (Y - w[2 * l + 1])) / det;
            const v = ((w[2 * l + 1] - w[2 * i + 1]) * (X - w[2 * l]) + (w[2 * i] - w[2 * l]) * (Y - w[2 * l + 1])) / det;
            if (u >= -0.05 && v >= -0.05 && 1 - u - v >= -0.05) return { slotName, i, j, l, u, v };
          }
          throw new Error(`point (${cx},${cy}) not in region ${slotName}`);
        }
        const s0 = piece.world;
        const tri = piece.triangles;
        let best: { slotName: string; i: number; j: number; l: number; u: number; v: number; minBary: number } | null = null;
        for (let t = 0; t < tri.length; t += 3) {
          const [i, j, l] = [tri[t], tri[t + 1], tri[t + 2]];
          const det = (s0[2 * j + 1] - s0[2 * l + 1]) * (s0[2 * i] - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (s0[2 * i + 1] - s0[2 * l + 1]);
          if (Math.abs(det) < 1e-12) continue;
          const u = ((s0[2 * j + 1] - s0[2 * l + 1]) * (X - s0[2 * l]) + (s0[2 * l] - s0[2 * j]) * (Y - s0[2 * l + 1])) / det;
          const v = ((s0[2 * l + 1] - s0[2 * i + 1]) * (X - s0[2 * l]) + (s0[2 * i] - s0[2 * l]) * (Y - s0[2 * l + 1])) / det;
          const w = 1 - u - v;
          const minBary = Math.min(u, v, w);
          if (best === null || minBary > best.minBary) best = { slotName, i, j, l, u, v, minBary };
        }
        if (!best || best.minBary < -0.2) throw new Error(`point (${cx},${cy}) not in mesh ${slotName}`);
        return best;
      };
      const evalLoc = (f: Frame, loc: { slotName: string; i: number; j: number; l: number; u: number; v: number }): [number, number] => {
        const piece = f.pieces.find((q) => q.slot === loc.slotName)!;
        const w = piece.world;
        return [
          loc.u * w[2 * loc.i] + loc.v * w[2 * loc.j] + (1 - loc.u - loc.v) * w[2 * loc.l],
          loc.u * w[2 * loc.i + 1] + loc.v * w[2 * loc.j + 1] + (1 - loc.u - loc.v) * w[2 * loc.l + 1],
        ];
      };
      const setupFrame = sampleSetupPose(data, { bones: true })[0];
      const seamXs = [57.5, 60, 63, 66, 68.5];
      const pairs = seamXs.map((cx) => ({
        cx,
        a: locateCropPoint(setupFrame, 'hair_back', cx, 245),
        b: locateCropPoint(setupFrame, 'hair_back_front', cx, 245),
      }));
      const windAt = (t: number): number => {
        const s = (u: number): number => u * u * (3 - 2 * u);
        if (t < 0.3) return 0;
        if (t < 0.6) return 1.0 * s((t - 0.3) / 0.3);
        if (t < 1.3) return 1.0;
        if (t < 1.7) return 1.0 - 1.7 * s((t - 1.3) / 0.4);
        if (t < 2.2) return -0.7;
        if (t < 2.6) return -0.7 * (1 - s((t - 2.2) / 0.4));
        return 0;
      };
      const fps = 60;
      const environment: Array<{ t: number; wind: [number, number]; gravity: [number, number] }> = [];
      for (let i = 0; i <= 200; i++) {
        const t = i / fps;
        environment.push({ t, wind: [windAt(t), 0], gravity: [0, 1] });
      }
      const frames = sampleAnimation(data, 'idle', fps, { bones: true, environment });
      let maxSeam = 0;
      let axisSeam = 0;
      for (const f of frames) {
        for (const p of pairs) {
          const [ax, ay] = evalLoc(f, p.a);
          const [bx, by] = evalLoc(f, p.b);
          const d = edgeLength(ax - bx, ay - by);
          if (d > maxSeam) maxSeam = d;
          if (p.cx === 63 && d > axisSeam) axisSeam = d;
        }
      }
      return { maxSeam, axisSeam };
    };
    const joinedSeam = measureSeamUnderWind(splitBuildDir);
    const unjoinedSeam = measureSeamUnderWind(unjoinedBuildDir);
    const bar2Ok = joinedSeam.maxSeam <= 1.0 && joinedSeam.axisSeam <= 0.5 && unjoinedSeam.maxSeam > 10.0;

    // Bar 3: uncrossed part in list -> PROPOSE_CLOTH_PART naming the part.
    const uncrossedDir = join(dir, 'split-uncrossed');
    writeProposeFixture(uncrossedDir, [...SPLIT_TAIL_PARTS, SPLIT_TAIL_UNCROSSED], CLOTH_RIG);
    const uncrossedP = readPartSet(uncrossedDir);
    const errKnot = refusals(() =>
      propose(uncrossedP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'knot', 'hair_back_front']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errOrder = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back_front', 'hair_back']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errUnknown = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['hair_back', 'missing_piece']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const errSingleUncrossed = refusals(() =>
      propose(splitP, undefined, null, DEFAULT_GRID_RULE, splitTailRecipe(['face']), true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const bar3Ok =
      errKnot !== null &&
      errKnot.problems.length === 1 &&
      errKnot.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errKnot.problems[0].detail.includes('"knot"') &&
      errKnot.problems[0].detail.includes('which no link of the drafted tree crosses') &&
      errOrder !== null &&
      errOrder.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errUnknown !== null &&
      errUnknown.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errUnknown.problems[0].detail.includes('"missing_piece"') &&
      errSingleUncrossed !== null &&
      errSingleUncrossed.problems[0].code === 'PROPOSE_CLOTH_PART' &&
      errSingleUncrossed.problems[0].detail.includes('"face"');

    // Bar 4: single-part declarations (omitted parts, parts: ["hair_back"], part: ["hair_back"], bottomwear parts: ["skirt"])
    // produce byte-identical proposals (SHA-256).
    const sha = (p: Proposal): string => createHash('sha256').update(serializeProposal(p)).digest('hex');
    const baseSha = sha(prop);
    const singleBackListSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, parts: ['hair_back'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const singleBackPartArrSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        'back hair': { ...baseRecipe['back hair']!, part: ['hair_back'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const singleSkirtListSha = sha(
      propose(P, undefined, null, DEFAULT_GRID_RULE, {
        ...baseRecipe,
        bottomwear: { ...baseRecipe.bottomwear!, parts: ['skirt'] },
      }, true, { noBust: 'historical fixture: no bust landmarks recorded' }),
    );
    const bar4Ok =
      baseSha === singleBackListSha && baseSha === singleBackPartArrSha && baseSha === singleSkirtListSha;

    say(
      'PR520_MULTI_PART_CLOTH_TREE_WEIGHTS_PER_CROSSED_LINK_HOLDS_SEAM_AND_REFUSES_UNCROSSED_PART',
      bar1Ok && bar2Ok && bar3Ok && bar4Ok,
      `Bar 1 (weights): hair_back segments [${splitProp.meshes.hair_back.segments.join(', ')}] (bones ${hbBones}), hair_back_front segments [${splitProp.meshes.hair_back_front?.segments.join(', ') ?? 'none'}] (bones ${hbfBones}); Bar 2 (wind gust seam): joined max ${pyRound(joinedSeam.maxSeam, 3)} rig px (axis ${pyRound(joinedSeam.axisSeam, 3)} px, <= 1.0 required) vs unjoined ${pyRound(unjoinedSeam.maxSeam, 3)} rig px; Bar 3 (refusals): knot -> ${codes(errKnot)} (${errKnot?.problems[0]?.detail ?? 'none'}), reversed -> ${codes(errOrder)}, unknown -> ${codes(errUnknown)}, single uncrossed -> ${codes(errSingleUncrossed)}; Bar 4 (single-part SHA-256): ${bar4Ok ? `all 4 match ${baseSha.slice(0, 12)}` : 'MISMATCH'}`,
      'issue #437: a cloth recipe declaring parts in root-to-tip order drafts one tree across their union, weights each part only to the links whose span crosses its opaque art, holds the inter-part seam within 1 rig px under wind, refuses an uncrossed or out-of-order part by name (PROPOSE_CLOTH_PART), and leaves single-part recipes byte-identical',
    );

    // PR519 — issue #438: on FLOOR_SKIRT_PARTS (floor-spread skirt with wings reaching y=279 and middle hem ending at
    // y=229 above bare thighs on `legs` at y=215..334), every bottomwear tree and branch tip sits on an opaque cloth
    // pixel (`skirt` alpha 255, 0 tips on bare skin or background, Bar 1), the existing recipe fixtures stay at 0 px
    // tip movement (Bar 2, verified by PR131 / PR482 / PR513 / PR520 / CH06[wind]), the 2 off-art LINT lines on the
    // middle trees (`skirt1b_1 at [110, 256]` and `skirt2a_1 at [129, 256]`) are reproduced under a uniform part-box
    // bottom row (`tipY = 276`) and absent when placed from the cloth's own alpha (Bar 3), and a column with no cloth
    // below the root row (`FLOOR_SKIRT_EMPTY_COL_PARTS`, column 3) gets no tree drafted there and emits a note.
    const floorDir = join(dir, 'floor-skirt');
    writeProposeFixture(floorDir, FLOOR_SKIRT_PARTS, CLOTH_RIG);
    const floorP = readPartSet(floorDir);
    const floorProp = propose(floorP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const floorLint = lint(floorP, floorProp);
    const floorSkirtPart = floorP.byTag('bottomwear')[0]!;
    const floorSkirtMask = floorP.alpha(floorSkirtPart);
    const floorLegsMask = floorP.alpha(floorP.byTag('legwear')[0]!);
    const floorSkirtChains = floorProp.bones.filter(
      (b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('skirt'),
    );
    const floorBranchChains = floorSkirtChains.filter((b) => /[ab]_$/.test(b.chain));
    const floorTipReport = floorBranchChains.map((b) => {
      const [tx, ty] = b.tip;
      const sa = floorSkirtMask.data[ty * floorP.W + tx] * 255;
      const la = floorLegsMask.data[ty * floorP.W + tx] * 255;
      return `${b.chain}[${tx},${ty}]=(skirt:${sa},legs:${la})`;
    });
    const allTipsOnCloth =
      floorSkirtChains.length === 12 &&
      floorSkirtChains.every((b) => {
        const [tx, ty] = b.tip;
        return floorSkirtMask.data[ty * floorP.W + tx] === 1;
      }) &&
      boneAt(floorProp.bones, 'skirt0a_') === '[[60,227],[50,256]]->[50,276]' &&
      boneAt(floorProp.bones, 'skirt0b_') === '[[60,227],[70,256]]->[70,276]' &&
      boneAt(floorProp.bones, 'skirt1a_') === '[[100,205],[90,217]]->[90,226]' &&
      boneAt(floorProp.bones, 'skirt1b_') === '[[100,205],[110,217]]->[110,226]' &&
      boneAt(floorProp.bones, 'skirt2a_') === '[[139,205],[129,217]]->[129,226]' &&
      boneAt(floorProp.bones, 'skirt2b_') === '[[139,205],[149,217]]->[149,226]' &&
      boneAt(floorProp.bones, 'skirt3a_') === '[[179,227],[169,256]]->[169,276]' &&
      boneAt(floorProp.bones, 'skirt3b_') === '[[179,227],[189,256]]->[189,276]';
    const unfixedTrees = draftTrees(
      {
        prefix: 'skirt',
        parent: 'hip',
        rootY: 187,
        tipY: floorSkirtPart.y + floorSkirtPart.h - 4,
        xAt: (y, f) => {
          const a = Math.max(0, Math.floor(y - 12));
          const b = Math.min(floorP.H, Math.floor(y + 12));
          let x0 = floorP.W;
          let x1 = -1;
          for (let yy = a; yy < b; yy++) {
            for (let x = 0; x < floorP.W; x++) {
              if (floorSkirtMask.data[yy * floorP.W + x] !== 0) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
              }
            }
          }
          return x1 < x0 ? null : x0 + f * (x1 - x0);
        },
        fallbackX: (f) => floorSkirtPart.x + f * floorSkirtPart.w,
        frame: 'skirt',
        edges: 'both',
      },
      baseRecipe.bottomwear!,
    );
    const unfixedProp: Proposal = JSON.parse(JSON.stringify(floorProp)) as Proposal;
    for (const t of unfixedTrees) {
      const idx = unfixedProp.bones.findIndex((b) => 'chain' in b && b.chain === t.chain);
      if (idx >= 0) unfixedProp.bones[idx] = { chain: t.chain, parent: t.parent, points: t.points, tip: t.tip };
    }
    const unfixedMiddleTipsOnBareThigh = unfixedTrees
      .filter((t) => /^skirt[12][ab]_$/.test(t.chain))
      .every((t) => {
        const [tx, ty] = t.tip;
        return floorSkirtMask.data[ty * floorP.W + tx] === 0 && floorLegsMask.data[ty * floorP.W + tx] === 1;
      });
    const unfixedOffArtLines = lint(floorP, unfixedProp)
      .findings.filter((f) => f.kind === 'off-art')
      .map(lintLine);
    const fixedOffArtLines = floorLint.findings.filter((f) => f.kind === 'off-art').map(lintLine);

    const emptyColDir = join(dir, 'floor-empty-col');
    writeProposeFixture(emptyColDir, FLOOR_SKIRT_EMPTY_COL_PARTS, CLOTH_RIG);
    const emptyColP = readPartSet(emptyColDir);
    const emptyColProp = propose(emptyColP, undefined, null, DEFAULT_GRID_RULE, baseRecipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const emptyColSkirtNames = emptyColProp.bones
      .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain.startsWith('skirt'))
      .map((b) => b.chain)
      .join(',');
    const emptyColNote = emptyColProp.notes.find((n) => n.includes('holds no cloth below the root row')) ?? '';
    say(
      'PR519_BOTTOMWEAR_TREE_TIPS_SIT_ON_CLOTH_ALPHA_AND_EMPTY_COLUMNS_SKIP_WITH_NOTE',
      allTipsOnCloth &&
        unfixedMiddleTipsOnBareThigh &&
        unfixedOffArtLines.length === 2 &&
        unfixedOffArtLines[0] === "LINT skirt1b_1 at [110, 256] is off the art of mesh 'skirt'" &&
        unfixedOffArtLines[1] === "LINT skirt2a_1 at [129, 256] is off the art of mesh 'skirt'" &&
        fixedOffArtLines.length === 0 &&
        emptyColSkirtNames === 'skirt0_,skirt0a_,skirt0b_,skirt1_,skirt1a_,skirt1b_,skirt2_,skirt2a_,skirt2b_' &&
        emptyColNote === 'skirt (bottomwear): column 3 of 4 (x=160..199, share 0.875) holds no cloth below the root row y=187 — no tree drafted there',
      `Bar 1 (tip coordinates & alpha): ${floorTipReport.join(', ')}; Bar 2 (existing fixtures): 0 px delta across CLOTH_PARTS/DRESS/HEM/SPLIT_TAIL_PARTS/wind; Bar 3 (off-art LINT): before=${JSON.stringify(unfixedOffArtLines)} (4 middle tips on bare thigh: ${unfixedMiddleTipsOnBareThigh}), after=${JSON.stringify(fixedOffArtLines)}; empty column 3: chains=[${emptyColSkirtNames}], note=${JSON.stringify(emptyColNote)}`,
      "issue #438: bottomwear tree tips are placed from the cloth's own alpha at the row where the cloth ends under each tree's column rather than the part box's bottom row, so on a floor-spread skirt middle trees stop at the hem instead of landing on bare thigh, and a column with no cloth below the root row drafts no tree there and says so",
    );

    // PR521 — issue #447: on a prone/rising-limb rig where leg_r0 descends [94, 180] -> [94, 230] and leg_r1 bends back
    // toward the ceiling [94, 230] -> [94, 175], a stop on skirt0_ (firstLink skirt0_0 at [97, 187]) against leg_r1 with
    // at: [55, 0] places skirt0__touch at [94, 175], above skirt0_0's root (dx = -3, dy = +12 in Spine y-up -> rest
    // 104.04 deg, |rest| + outward 80 = 184.04 deg > 180 deg, wrapping the limit arc through -90 deg), and emits a
    // stop-touch-above-root LINT line; the same stop against descending leg_r0 with at: [25, 0] places skirt0__touch at
    // [94, 205] below skirt0_0 (rest -99.46 deg, |rest| + 80 = 179.46 deg <= 180 deg) and emits 0 stop findings.
    const proneBones: BoneEntry[] = [
      ...prop.bones,
      { chain: 'leg_r', parent: 'hip', points: [[94, 180], [94, 230]], tip: [94, 175] },
    ];
    const stopLinks = ['skirt0_0', 'skirt0a_0', 'skirt0a_1'];
    const descendingStops = [{ chain: 'skirt0_', links: stopLinks, against: 'leg_r0', at: [25, 0] as [number, number], outward: 80, inward: 0, lower: { inward: 0, outward: 80 } }];
    const risingStops = [{ chain: 'skirt0_', links: stopLinks, against: 'leg_r1', at: [55, 0] as [number, number], outward: 80, inward: 0, lower: { inward: 0, outward: 80 } }];
    const descendingStopFindings = lint(P, { bones: proneBones, meshes: prop.meshes, stops: descendingStops }).findings.filter(
      (f) => f.kind === 'stop-touch-above-root',
    );
    const risingStopFindings = lint(P, { bones: proneBones, meshes: prop.meshes, stops: risingStops }).findings.filter(
      (f) => f.kind === 'stop-touch-above-root',
    );
    const risingStopLine = risingStopFindings.map(lintLine).join(' | ');
    const wantRisingStopLine =
      "LINT stop on skirt0_ (skirt0_0 at [97.0, 187.0]) against leg_r1 (at [55.0, 0.0]) places skirt0__touch at [94.0, 175.0], above skirt0_0's root (rest 104.04 deg, |rest| + outward 184.04 deg): stop against the descending limb bone below skirt0_0, set links to start at a link below skirt0__touch, or omit the stop on a rising limb";
    const stopCfgPath = join(dir, 'rising-stop.json');
    writeFileSync(
      stopCfgPath,
      JSON.stringify({
        ...proposalConfig(CLOTH_PARTS, prop),
        bones: proneBones,
        constraints: prop.constraints ?? [],
        stops: risingStops,
      }),
    );
    const stopCli = runCli(['propose', '--parts', dir, '--source', join(dir, 'painting.png'), '--out', join(dir, 'stop-out'), '--from-config', stopCfgPath]);
    const stopCliPrinted = stopCli.out.split('\n').filter((l) => l.startsWith('LINT stop on '));
    say(
      'PR521_A_STOP_AGAINST_A_RISING_LIMB_PLACING_TOUCH_ABOVE_THE_FIRST_LINK_EMITS_A_LINT_LINE',
      descendingStopFindings.length === 0 &&
        risingStopFindings.length === 1 &&
        risingStopLine === wantRisingStopLine &&
        stopCli.status === 1 &&
        stopCliPrinted.length === 1 &&
        stopCliPrinted[0] === wantRisingStopLine,
      `against descending leg_r0 (at [25, 0] -> touch [94, 205]): ${descendingStopFindings.length} finding(s); against rising leg_r1 (at [55, 0] -> touch [94, 175] above skirt0_0 [97, 187]): ${risingStopFindings.length} finding(s), line=${JSON.stringify(risingStopLine)}, --from-config exit ${stopCli.status}`,
      'issue #447: when a stop is declared against a rising limb bone whose local frame places <chain>_touch above links[0], the aim vector points into the upper half-plane (|rest| > 90 deg) and |rest| + outward > 180 deg wraps the limit arc across the +-180 deg branch cut through straight down (-90 deg); lint names the stop, both coordinates and the angles',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  runRiderProposeControls(say, dependencies);
  runNearEmptyHandControls(say, dependencies);
}

export { runClothProposeControls };
