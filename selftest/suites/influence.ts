import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe, dressHipJoints } from '../../fixtures/cloth.ts';
import { PROPOSE_PARTS, type ProposeFixturePart } from '../../fixtures/propose.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { type ClothRecipe, type ClothRecipes, INFLUENCE_RADIUS_CELLS, linkRows, spanCrosses, tailOverlap, type TailSpan } from '../../src/cloth.ts';
import { type BoneEntry, loadClothConfig, parseConfig, type Segment } from '../../src/config.ts';
import type { PartsError } from '../../src/errors.ts';
import { notCompared } from '../../src/meshdraft.ts';
import { readParts } from '../../src/parts.ts';
import { DEFAULT_GRID_RULE, lintLine, PartSet, type Proposal, proposalAsConfig, propose, proposeWithBasis, serializeProposal } from '../../src/propose.ts';
import { FORK_SMOOTH_MAX_INFLUENCES, influenceReachHolds, type MeshAttachment, PAD, type RigSpec, smoothForkShares } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { InfluenceSuiteDependencies } from '../../selftest.ts';
import { counter, section } from '../support.ts';

// ---------------------------------------------------------------------------
// influence (issue #378)
// ---------------------------------------------------------------------------

/** The radii the influence suite declares on the cloth fixture: each above its part's farthest vertex (21.1043 and 53.4603 px, measured by the suite's IF02 refusals). */
const INFLUENCE_RADII: Readonly<Record<string, number>> = { skirt: 30, hair_back: 60 };

/** The influence block the suite declares beside each radius: rig-c's example cloth block (AUTHORING §3.4.7), the cell the lattice already had. */
function influenceEntry(lattice: Record<string, unknown>, radius: number, shape: 'linear' | 'smooth' = 'smooth'): Record<string, unknown> {
  return { influence: { cell: lattice.grid, radius, across: true, max: 6, shape }, segments: lattice.segments };
}

export function runInfluenceSuite({
  codes, proposalConfig, readPartSet, refusals, runCli, suiteRigc, temp, writeProposeFixture,
}: InfluenceSuiteDependencies): number {
  /**
   * The cloth fixture proposed with its recipe and written twice under `root`: `lattice.json` as proposed, and
   * `influence.json` with the parts of `radii` in the influence mode, every other byte the same. Returns the paths.
   */
  function influenceConfigs(root: string, radii: Readonly<Record<string, number>>, shape: 'linear' | 'smooth' = 'smooth'): { parts: string; lattice: string; influence: string; proposed: Record<string, Record<string, unknown>> } {
    const parts = join(root, 'parts');
    if (!existsSync(join(parts, 'parts.json'))) writeProposeFixture(parts, CLOTH_PARTS, CLOTH_RIG);
    const prop = propose(readPartSet(parts), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const base = { ...proposalConfig(CLOTH_PARTS, prop), constraints: prop.constraints ?? [] };
    const proposed = prop.meshes as unknown as Record<string, Record<string, unknown>>;
    const meshes = { ...proposed, ...Object.fromEntries(Object.entries(radii).map(([p, r]) => [p, influenceEntry(proposed[p], r, shape)])) };
    writeFileSync(join(root, 'lattice.json'), JSON.stringify(base));
    writeFileSync(join(root, 'influence.json'), JSON.stringify({ ...base, meshes }));
    return { parts, lattice: join(root, 'lattice.json'), influence: join(root, 'influence.json'), proposed };
  }

  /** The folds rigc's render reads on `rigDir` (built here, unpacked) for one animation: per slot, frames folded and the worst frame's triangles. */
  function influenceFolds(rigDir: string, scratch: string, animation: string, environment: string | null): Map<string, { frames: number; worst: number }> {
    const rigc = suiteRigc();
    const build = join(scratch, 'build');
    rmSync(build, { recursive: true, force: true });
    const b = spawnSync(rigc, ['build', '--rig', join(rigDir, 'rig.json'), '--motion', join(rigDir, 'motion.json'), '--out', build, '--profile', 'rig-play', '--copy-images'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (b.status !== 0) throw new Error(`influenceFolds: rigc build exited ${b.status}: ${`${b.stdout}${b.stderr}`.slice(-400)}`);
    const out = join(scratch, `render-${animation}`);
    const r = spawnSync(rigc, ['render', '--candidate', build, '--animation', animation, '--fps', '30', '--max', '64', '--folds', '--out', out, ...(environment === null ? [] : ['--environment', environment])], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`influenceFolds: rigc render exited ${r.status}: ${`${r.stdout}${r.stderr}`.slice(-400)}`);
    // A set drawn at any rate but rigc's default 12 is written to `<anim>@<fps>fps/` (rigc render --help).
    const file = join(out, `${animation}@30fps`, 'folds.json');
    const rows = (JSON.parse(readFileSync(file, 'utf8')) as { meshes: Array<{ slot: string; frames: unknown[]; worst: { triangles: unknown[] } | null }> }).meshes;
    return new Map(rows.map((m) => [m.slot, { frames: m.frames.length, worst: m.worst === null ? 0 : m.worst.triangles.length }]));
  }

  section('influence: cloth and hair weighted to every chain link near them, by rig-c\'s own segments rule (issue #378)');
  const { say, bad } = counter();
  const pixel = { width: 1, height: 1, data: new Uint8Array([1]) };
  const span: TailSpan = { a: [0, 0], b: [1, 0], link: true, bone: 'a' };
  const overlap = (spans: TailSpan[]) => tailOverlap({ spans, mask: pixel, part: 'tail' }, pixel, { x: 0, y: 0, w: 1, h: 1 });
  const invalid = [
    () => linkRows(0, 1, 0, 1), () => linkRows(0, 1, 2, NaN), () => linkRows(0, Infinity, 2, 1),
    () => linkRows(-1e308, 1e308, 2, 1), () => linkRows(0, 1e308, 3, 1),
    () => overlap([]), () => overlap(Array(1)), () => overlap([Object.create(span)]),
    () => spanCrosses({ ...span, a: [NaN, 0] }, pixel), () => spanCrosses({ ...span, b: [1e308, 0] }, pixel),
  ].map(run => refusals(run)?.problems[0]?.code);
  say('IF1821_CLOTH_GEOMETRY',
    linkRows(0, 30, 3, 1).join() === '0,10,20,30' && overlap([span, span]).counts.join() === '1,0' &&
      invalid.every(code => code === 'PROPOSE_CLOTH_GEOMETRY'),
    invalid.join(), 'Equal links and first-span ties stay deterministic. Invalid rows and spans refuse before sampling.');
  const root = temp('influence');
  type Row = { part: string; vertices: number; triangles: number; art_coverage: number; mode?: string; max_influences: number; reach?: { farthest: number; capped: number; widest: number }; lattice?: { keptCells: number } };
  const rowsOf = (dir: string): Row[] => JSON.parse(readFileSync(join(dir, 'mesh_report.json'), 'utf8')) as Row[];
  try {
    const fx = influenceConfigs(root, INFLUENCE_RADII);
    const extentParts = readPartSet(fx.parts);
    const extentRecipe: ClothRecipe = { chains: 3, links: 3, wind: [2, 10], gravity: [5, 30], extent: 0.33 };
    const extentDraft = (extent: number, influence: boolean) => propose(extentParts, undefined, null, DEFAULT_GRID_RULE, {
      bottomwear: { ...extentRecipe, extent, ...(influence ? { influence: { across: true, max: 6, shape: 'smooth' as const } } : {}) },
    }, true, { noBust: 'synthetic cloth fixture' });
    const collapse = refusals(() => extentDraft(0.001, false));
    const coarsePartsDir = join(root, 'cloth-coarse-grid');
    writeProposeFixture(coarsePartsDir, [...CLOTH_PARTS, { name: 'shoe', from: 'full:footwear', x: 110, y: 824, w: 20, h: 10, colour: [32, 64, 96] }], { w: 240, h: 840 });
    const coarseJoints = dressHipJoints();
    coarseJoints.joints.r_hip = { ...coarseJoints.joints.r_hip, at: [110, 167] };
    coarseJoints.joints.l_hip = { ...coarseJoints.joints.l_hip, at: [130, 167] };
    const coarse = refusals(() => propose(readPartSet(coarsePartsDir), coarseJoints, null, DEFAULT_GRID_RULE, { bottomwear: extentRecipe }, true, { noBust: 'synthetic cloth fixture' }));
    say('IF43_CLOTH_EXTENT_REFUSES_A_CELL_THAT_HOLDS_THE_FIRST_LINK',
      coarse?.problems[0]?.code === 'PROPOSE_CLOTH_EXTENT' && coarse.problems[0].detail.includes('holds 19 px') &&
      coarse.problems[0].detail.includes('first link spans 13 px') && extentDraft(0.33, false).notes.some((note) => note.includes('holds 9 px below row 247; first link spans rows 247..260 (13 px)')),
      `coarse ${coarse?.problems[0]?.detail ?? 'drafted'}; ordinary fixture holds 9 px against a 13 px first link`,
      'figure height 814 gives a 22 px lattice cell; with origin y156 the straddling cell ends at y266, holding the first link that ends at 260');
    const door = join(root, 'extent-door.json');
    writeFileSync(door, JSON.stringify({ key: 'fixture', cloth: { bottomwear: { ...extentRecipe, extent: 0 } } }));
    const invalid = refusals(() => loadClothConfig(door));
    writeFileSync(door, JSON.stringify({ key: 'fixture', cloth: { bottomwear: extentRecipe } }));
    const valid = loadClothConfig(door).cloth.bottomwear?.extent;
    writeFileSync(door, JSON.stringify({ key: 'fixture', cloth: { 'front hair': extentRecipe } }));
    const hairExtent = refusals(() => loadClothConfig(door));
    writeFileSync(door, JSON.stringify({ key: 'fixture', cloth: { bottomwear: { ...extentRecipe, parts: ['skirt'] } } }));
    const listExtent = refusals(() => loadClothConfig(door));
    const extent = extentDraft(0.33, false);
    const trunks = extent.bones.filter((bone): bone is Extract<BoneEntry, { chain: string }> => 'chain' in bone && /^skirt\d+_$/.test(bone.chain));
    say('IF40_CLOTH_EXTENT_COUNTS_FROM_TIP_AND_REFUSES_BAD_EXTENT',
      trunks.length === 3 && trunks.every((bone) => bone.points[0][1] === 247 && bone.tip?.[1] === 276) &&
      valid === 0.33 && invalid?.problems[0]?.code === 'CONFIG_CLOTH_EXTENT' &&
      hairExtent?.problems[0]?.object === 'config.cloth."front hair".extent' &&
      listExtent?.problems[0]?.object === 'config.cloth."bottomwear".extent' &&
      collapse?.problems[0]?.code === 'PROPOSE_CLOTH_EXTENT',
      `trunk rows ${trunks.map((bone) => `${bone.points[0][1]}..${bone.tip?.[1]}`).join(', ')}; invalid ${codes(invalid)}; collapse ${codes(collapse)}`,
      'fixture root 187 and tip 276 give round(276 - 0.33 * 89) = 247; zero is out of range and 0.001 collapses after rounding');
    for (const mode of ['lattice', 'influence'] as const) {
      const prop = mode === 'lattice' ? extent : extentDraft(0.33, true);
      const mesh = prop.meshes.skirt;
      const { fixed_above: _fixed, ...withoutHold } = mesh;
      const run = (hold: boolean) => {
        const dir = join(root, `extent-${mode}-${hold}`);
        const cfg = `${dir}.json`;
        writeFileSync(cfg, JSON.stringify({ ...proposalConfig(CLOTH_PARTS, prop), meshes: { ...prop.meshes, skirt: hold ? mesh : withoutHold }, constraints: prop.constraints }));
        const cmd = runCli(['rig', '--parts', fx.parts, '--config', cfg, '--out', dir]);
        if (cmd.status !== 0) return { exit: cmd.status, rows: [], at246: [], crossing: [] };
        const rig = JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as RigSpec;
        const att = rig.skins.default.skirt.skirt as MeshAttachment;
        const row = (i: number) => 156 + att.uvs[i * 2 + 1] * 128;
        const crossing = new Set<number>();
        for (let i = 0; i < att.triangles.length; i += 3) {
          const t = att.triangles.slice(i, i + 3);
          const rows = t.map(row);
          if (Math.min(...rows) < 247 && Math.max(...rows) > 247) t.forEach((v) => crossing.add(v));
        }
        return { exit: cmd.status, crossing: [...crossing].map((v) => att.weights![v]), rows: att.weights!.filter((_, i) => row(i) < 247), at246: att.weights!.filter((_, i) => Math.abs(row(i) - 246) < 0.001) };
      };
      const held = run(true);
      const free = run(false);
      const onlyHip = (row: { bone: string; weight: number }[]) => row.length === 1 && row[0].bone === 'hip' && row[0].weight === 1;
      say(`IF41_CLOTH_EXTENT_FIXES_UPPER_VERTICES[${mode}]`,
        held.exit === 0 && free.exit === 0 && held.rows.length > 0 && held.rows.every(onlyHip) &&
        held.at246.length > 0 && held.at246.every(onlyHip) && held.crossing.length > 0 && held.crossing.every(onlyHip) && free.at246.some((row) => row.some((w) => w.bone.startsWith('skirt'))),
        `rig exits ${held.exit}/${free.exit}; upper vertices ${held.rows.length}; y246 vertices ${held.at246.length}; unpinned rows with skirt ${free.at246.filter((row) => row.some((w) => w.bone.startsWith('skirt'))).length}`,
        'vertices at y246 precede the y247 root and have hip weight 1 in both mesh modes; removing the binding lets live links pull them');
    }
    const legacyParts = join(root, 'legacy-cloth');
    const legacyPainting = writeProposeFixture(legacyParts, [...CLOTH_PARTS, ...PROPOSE_PARTS.filter((p) => p.name.startsWith('sleeve_'))], CLOTH_RIG);
    const legacyDoor = join(root, 'legacy-input.json');
    const legacyWritten = join(root, 'legacy-written.json');
    const legacyOut = join(root, 'legacy-proposal');
    writeFileSync(legacyDoor, JSON.stringify({ key: 'probe', cloth: { bottomwear: clothRecipe().bottomwear } }));
    const legacy = runCli(['propose', '--parts', legacyParts, '--source', legacyPainting, '--out', legacyOut, '--no-bust', 'inventory', '--cloth', legacyDoor, '--write-config', legacyWritten]);
    const hash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
    const legacyCompared = legacy.status === 0 ? [join(legacyOut, 'proposal.json'), legacyWritten].map((file) => readFileSync(file)) : [];
    // Origin main 1a45c3f1716dc5bb4d15a4c053966cb59bac1bce, same fixture and command.
    const baselineHashes = ['8aff374897500ac39fbdeccc4102285a696ecace551cea07652e314a7bbf4999', 'c75aa951059e3015da87813c2f5066062b63cee293aba4b5b8e866f06811739e'];
    const same = (files: Buffer[]): boolean => files.length === baselineHashes.length && files.every((bytes, i) => hash(bytes) === baselineHashes[i]);
    say('IF42_LEGACY_CLOTH_PROPOSAL_AND_WRITTEN_CONFIG_KEEP_THE_BASELINE_BYTES',
      same(legacyCompared) && !same(legacyCompared.map((bytes) => Buffer.concat([bytes, Buffer.from(' ')]))),
      `propose exit ${legacy.status}; SHA-256 ${legacyCompared.map(hash).join(', ')}`,
      'the two raw outputs match the pre-extent control; adding one byte to each is rejected');
    const sleeveInput = { ...extentRecipe, chains: 1, links: 2, part: 'sleeve_a' };
    const sleeveRecipes: ClothRecipes = { 'handwear-r': sleeveInput, 'handwear-l': { ...sleeveInput, part: 'sleeve_b' } };
    const sleeveCfg = join(root, 'sleeve-recipe.json');
    const sleeveKeys = join(root, 'sleeve-keypoints.json');
    const sleeveOut = join(root, 'sleeve-proposal');
    const paintSize = { width: CLOTH_RIG.w, height: CLOTH_RIG.h };
    writeFileSync(sleeveCfg, JSON.stringify({ key: 'fixture', cloth: sleeveRecipes }));
    writeFileSync(sleeveKeys, JSON.stringify({
      spec: 'spine-parts-keypoints/1', space: { units: 'painting-px', origin: 'top-left', y: 'down' },
      ...paintSize, source: 'synthetic cloth fixture', people: [{
        id: 'fixture', joints: { r_elbow: { state: 'observed', at: [30, 122] }, l_elbow: { state: 'observed', at: [170, 122] } },
      }],
    }));
    const sleeveDraft = runCli(['propose', '--parts', legacyParts, '--source', legacyPainting, '--out', sleeveOut, '--no-bust', 'synthetic cloth fixture', '--keypoints', sleeveKeys, '--cloth', sleeveCfg]);
    const draftedSleeves = sleeveDraft.status === 0 ? JSON.parse(readFileSync(join(sleeveOut, 'proposal.json'), 'utf8')) as Proposal : null;
    const sleeveTrees = draftedSleeves?.bones.filter((bone): bone is Extract<BoneEntry, { chain: string }> => 'chain' in bone && bone.chain.startsWith('sleeve_')) ?? [];
    const sleeveP = readPartSet(legacyParts);
    const sleeveRigConfig = join(root, 'sleeve-rig.json');
    const sleeveRigDir = join(root, 'sleeve-rig');
    let sleeveRigExit: number | null = null;
    if (draftedSleeves !== null) {
      writeFileSync(sleeveRigConfig, JSON.stringify(proposalAsConfig(sleeveP, draftedSleeves)));
      sleeveRigExit = runCli(['rig', '--parts', legacyParts, '--config', sleeveRigConfig, '--out', sleeveRigDir]).status;
    }
    const sleeveJ = dressHipJoints();
    sleeveJ.joints.r_elbow = { state: 'observed', at: [30, 122], score: null, listed: true };
    sleeveJ.joints.l_elbow = { state: 'observed', at: [170, 122], score: null, listed: true };
    const missingElbow = refusals(() => propose(sleeveP, undefined, null, DEFAULT_GRID_RULE, sleeveRecipes, true, { noBust: 'synthetic cloth fixture' }));
    const wrongSide = refusals(() => propose(sleeveP, sleeveJ, null, DEFAULT_GRID_RULE, { 'handwear-r': { ...sleeveInput, part: 'sleeve_b' } }, true, { noBust: 'synthetic cloth fixture' }));
    writeFileSync(sleeveCfg, JSON.stringify({ key: 'fixture', cloth: { 'handwear-r': { ...sleeveInput, part: undefined } } }));
    const missingPart = refusals(() => loadClothConfig(sleeveCfg));
    const mixedJoints = { ...sleeveJ, joints: { ...sleeveJ.joints, l_elbow: { ...sleeveJ.joints.l_elbow, at: [32, 122] as [number, number] } } };
    const mixedSleeve = refusals(() => propose(sleeveP, mixedJoints, null, DEFAULT_GRID_RULE, sleeveRecipes, true, { noBust: 'synthetic cloth fixture' }));
    const cutSleeve = new PartSet({
      ...readParts(join(legacyParts, 'parts.json')),
      parts: sleeveP.recs.map((part) => part.name === 'sleeve_a' ? { ...part, limb: { name: 'arm_r', segment: 0, of: 'sleeve_a', bone: 'sleeve_r0' } } : part),
    }, sleeveP.images);
    const jointCut = refusals(() => propose(cutSleeve, sleeveJ, null, DEFAULT_GRID_RULE, sleeveRecipes, true, { noBust: 'synthetic cloth fixture' }));
    const field = 'config.cloth."handwear-r".part';
    say('IF44_NAMED_SLEEVE_CARRIERS_DRAFT_FROM_THE_ELBOW_AND_REFUSE_MISSING_OR_WRONG_INPUT',
      sleeveRigExit === 0 && sleeveTrees.map((b) => b.chain).join(',') === 'sleeve_r_0_,sleeve_l_0_' &&
      sleeveTrees.every((b) => b.parent === 'chest' && b.points[0][1] === 147 && b.tip?.[1] === 159) &&
      draftedSleeves?.constraints?.filter((c) => c.type === 'physics' && typeof c.bone === 'string' && c.bone.startsWith('sleeve')).length === 4 &&
      draftedSleeves?.limbs === undefined &&
      missingElbow?.problems[0]?.object === field && missingElbow.problems[0].detail.includes('r_elbow has no resolved position') &&
      wrongSide?.problems[0]?.object === field && wrongSide.problems[0].detail.includes('tagged "handwear-r"') &&
      missingPart?.problems[0]?.code === 'CONFIG_CLOTH_SLEEVE_PART' && missingPart.problems[0].object === field &&
      mixedSleeve?.problems[0]?.object === field && mixedSleeve.problems[0].detail.includes('opposite arm') &&
      jointCut?.problems[0]?.object === field && jointCut.problems[0].detail.includes('joint-cut limb'),
      `propose exit ${sleeveDraft.status}; rig exit ${sleeveRigExit}; ${sleeveTrees.map((b) => `${b.chain} rows ${b.points[0][1]}..${b.tip?.[1]}`).join(', ')}; missing elbow ${codes(missingElbow)}; wrong side ${codes(wrongSide)}; missing part ${codes(missingPart)}; mixed carrier ${codes(mixedSleeve)}; cut carrier ${codes(jointCut)}`,
      'the 60 px rectangles end on opaque row 159; elbow y122 and extent 0.33 place the new roots at y147, parent chest');
    const lat = runCli(['rig', '--config', fx.lattice, '--parts', fx.parts, '--out', join(root, 'rig-lattice')]);
    const inf = runCli(['rig', '--config', fx.influence, '--parts', fx.parts, '--out', join(root, 'rig-influence')]);
    const latRows = lat.status === 0 ? rowsOf(join(root, 'rig-lattice')) : [];
    const infRows = inf.status === 0 ? rowsOf(join(root, 'rig-influence')) : [];
    const pair = (p: string): [Row | undefined, Row | undefined] => [latRows.find((r) => r.part === p), infRows.find((r) => r.part === p)];
    const covered = Object.keys(INFLUENCE_RADII).map((p) => {
      const [a, b] = pair(p);
      return { p, a, b, ok: a !== undefined && b !== undefined && b.mode === 'influence' && b.art_coverage >= a.art_coverage };
    });
    const front = pair('hair_front');
    const lines = inf.out.split('\n');

    // IF01 — bars 1 and 2: the two parts in the influence mode, each covering no less art than its lattice, the triangles reported.
    say(
      'IF01_SKIRT_AND_BACK_HAIR_IN_THE_INFLUENCE_MODE_COVER_NO_LESS_ART_THAN_THEIR_LATTICE_AND_THE_MESH_LINE_REPORTS_THE_REACH',
      lat.status === 0 &&
        inf.status === 0 &&
        covered.every((c) => c.ok) &&
        JSON.stringify(front[0]) === JSON.stringify(front[1]) &&
        Object.keys(INFLUENCE_RADII).every((p) => lines.some((l) => l.trim().startsWith(`mesh ${p}`) && l.includes(`influence cell=`) && l.includes(`radius=${INFLUENCE_RADII[p]}`))) &&
        lines.filter((l) => l.trim().startsWith('reach      farthest vertex')).length === 2 &&
        lines.filter((l) => l.trim().startsWith('lattice    cell')).length === 2,
      `${covered.map((c) => `${c.p}: coverage ${c.a?.art_coverage} -> ${c.b?.art_coverage}, triangles ${c.a?.triangles} -> ${c.b?.triangles}, bones per vertex max ${c.a?.max_influences} -> ${c.b?.max_influences}, reach ${JSON.stringify(c.b?.reach ?? null)}`).join('; ')}; hair_front (a lattice in both) row unchanged: ${JSON.stringify(front[0]) === JSON.stringify(front[1])}; exit ${lat.status} / ${inf.status}`,
      'issue #378 bars 1 and 2: per part the mode covers, art_coverage not below the lattice\'s and the triangle count beside it; the part left on its lattice writes the row it wrote, and the rig stage prints the influence, reach and lattice lines',
    );

    // IF02 — bar 4: a radius that does not reach the farthest vertex is refused by name with the figure, before rigc.
    const shortRoot = join(root, 'short');
    mkdirSync(shortRoot, { recursive: true });
    const short = influenceConfigs(shortRoot, { skirt: 20, hair_back: 30 });
    const shortRun = runCli(['rig', '--config', short.influence, '--parts', short.parts, '--out', join(shortRoot, 'rig')]);
    const reachLines = shortRun.out.split('\n').filter((l) => l.includes('FAIL  RIG_INFLUENCE_REACH'));
    const skirtLine = reachLines.find((l) => l.includes('config.meshes.skirt.influence.radius')) ?? '';
    const hairLine = reachLines.find((l) => l.includes('config.meshes.hair_back.influence.radius')) ?? '';
    say(
      'IF02_A_RADIUS_THAT_DOES_NOT_REACH_THE_FARTHEST_VERTEX_IS_REFUSED_BY_NAME_WITH_THE_DISTANCE_AND_EQUAL_IS_NOT_ENOUGH',
      shortRun.status === 1 &&
        reachLines.length === 2 &&
        /is 20; vertex \d+ .* is 21\.1043 px from its nearest link \("skirt0_0"\)/.test(skirtLine) &&
        /is 30; vertex \d+ .* is 53\.4603 px from its nearest link \("hairback_r0_0"\)/.test(hairLine) &&
        !shortRun.out.includes('rigc build') &&
        !existsSync(join(shortRoot, 'rig')) &&
        !influenceReachHolds(5, 5) &&
        influenceReachHolds(5.000001, 5),
      `exit ${shortRun.status}; ${reachLines.map((l) => l.trim().slice(6, 230)).join(' | ')}; radius 5 at a vertex 5 px out: ${influenceReachHolds(5, 5)}`,
      'issue #378 bar 4, as ruled: the radius is declared per part, and the farthest lattice vertex\'s distance to its nearest link (rig-c\'s segmentDistance over its buildSegmentsLattice) is the figure it must exceed — one radius cannot fit both parts here (21.1 and 53.5 px), a pull is 0 at d = radius, so equal is refused, and nothing reaches rigc',
    );

    // IF03 — the one rule: the skirt as rig-c's own segments generator, compiled beside the explicit mesh, is the same mesh.
    const rigc = suiteRigc();
    const genDir = join(root, 'rig-generator');
    cpSync(join(root, 'rig-influence'), genDir, { recursive: true });
    const gen = JSON.parse(readFileSync(join(genDir, 'rig.json'), 'utf8')) as Record<string, unknown> & { bones: Array<{ name: string }>; skins: { default: Record<string, Record<string, Record<string, unknown>>> }; invariants?: Record<string, unknown> };
    const skirtPart = CLOTH_PARTS.find((q) => q.name === 'skirt') as ProposeFixturePart;
    const ox = skirtPart.x - PAD;
    const oy = skirtPart.y - PAD;
    const names = gen.bones.map((b) => b.name);
    const entries = (fx.proposed.skirt.segments as Segment[]).map((s) =>
      typeof s === 'string' ? names.filter((n) => n.startsWith(s) && /^\d+$/.test(n.slice(s.length))).sort((a, b) => Number(a.slice(s.length)) - Number(b.slice(s.length))) : { bone: s[0], from: [s[1][0] - ox, s[1][1] - oy], to: [s[2][0] - ox, s[2][1] - oy] },
    );
    const builtRig = JSON.parse(readFileSync(join(root, 'rig-influence', 'rig.json'), 'utf8')) as typeof gen;
    const slotBone = (builtRig as unknown as { slots: Array<{ name: string; bone: string }> }).slots.find((s) => s.name === 'skirt')?.bone ?? '';
    const world = (() => {
      // The slot bone's origin in crop px, read off the rig as written: the root sits at the canvas's bottom centre, and the slot bone hangs off it untransformed (the fixture's hip).
      const b = builtRig.bones.find((x) => x.name === slotBone) as unknown as { parent?: string; x: number; y: number };
      if (b.parent !== 'root') throw new Error(`IN03: the skirt's slot bone "${slotBone}" does not hang off root, so its origin is not its x, y`);
      return [CLOTH_RIG.w / 2 + b.x, CLOTH_RIG.h - b.y] as const;
    })();
    const skirtAtt = gen.skins.default.skirt.skirt;
    gen.skins.default.skirt.skirt = { type: 'mesh', image: skirtAtt.image, generator: { kind: 'segments', cell: fx.proposed.skirt.grid, bones: entries, influence: { radius: INFLUENCE_RADII.skirt, across: true, max: 6, shape: 'smooth' }, anchor: [world[0] - ox, world[1] - oy] } };
    gen.invariants = { ...(gen.invariants ?? {}), meshSlots: 3, meshTriangles: 300 };
    writeFileSync(join(genDir, 'rig.json'), JSON.stringify(gen));
    const compile = (dir: string, out: string): Record<string, unknown> | null => {
      const r = spawnSync(rigc, ['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', out, '--profile', 'rig-play', '--copy-images'], { encoding: 'utf8', maxBuffer: 1 << 28 });
      if (r.status !== 0) return null;
      const s = JSON.parse(readFileSync(join(out, 'skeleton.json'), 'utf8')) as { skins: Array<{ attachments?: Record<string, Record<string, Record<string, unknown>>> }> };
      return s.skins.map((k) => k.attachments?.skirt?.skirt).find((a) => a !== undefined) ?? null;
    };
    const ours = compile(join(root, 'rig-influence'), join(root, 'c-influence'));
    const theirs = compile(genDir, join(root, 'c-generator'));
    const sameKeys = ['uvs', 'triangles', 'hull', 'edges'].filter((k) => ours !== null && theirs !== null && JSON.stringify(ours[k]) === JSON.stringify(theirs[k]));
    const diff = (a: unknown, b: unknown): { bones: number; xy: number; w: number } | null => {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return null;
      let i = 0;
      const out = { bones: 0, xy: 0, w: 0 };
      while (i < a.length) {
        const n = a[i] as number;
        if (b[i] !== n) return null;
        i++;
        for (let k = 0; k < n; k++, i += 4) {
          if (a[i] !== b[i]) out.bones++;
          out.xy = Math.max(out.xy, Math.abs((a[i + 1] as number) - (b[i + 1] as number)), Math.abs((a[i + 2] as number) - (b[i + 2] as number)));
          out.w = Math.max(out.w, Math.abs((a[i + 3] as number) - (b[i + 3] as number)));
        }
      }
      return out;
    };
    const d3 = diff(ours?.vertices, theirs?.vertices);
    // The mutant: the same comparison against the generator stated with the other shape must see the difference.
    const linear = JSON.parse(JSON.stringify(gen)) as typeof gen;
    (linear.skins.default.skirt.skirt.generator as { influence: { shape: string } }).influence.shape = 'linear';
    const linDir = join(root, 'rig-linear');
    cpSync(genDir, linDir, { recursive: true });
    writeFileSync(join(linDir, 'rig.json'), JSON.stringify(linear));
    const dLin = diff(ours?.vertices, compile(linDir, join(root, 'c-linear'))?.vertices);
    say(
      'IF03_THE_EXPLICIT_MESH_IS_THE_MESH_RIG_C_S_OWN_SEGMENTS_GENERATOR_COMPILES_AND_THE_OTHER_SHAPE_IS_SEEN_TO_DIFFER',
      sameKeys.length === 4 && d3 !== null && d3.bones === 0 && d3.w <= 1e-5 && d3.xy <= 1e-4 && dLin !== null && dLin.w > 1e-3,
      `identical: ${sameKeys.join(', ') || 'none'}; vertices: ${d3 === null ? 'not comparable' : `bone index mismatches ${d3.bones}, max weight difference ${d3.w}, max bind difference ${d3.xy} px`}; against the generator at shape "linear": max weight difference ${dLin === null ? 'not comparable' : dLin.w}`,
      'the ruling on #378: the mesh is computed by rig-c\'s promised buildSegmentsLattice and influenceShares, so it is the mesh rig-c\'s own generator builds — the same lattice and the same bones per vertex, shares within the six-decimal grid\'s step (the segment ends are read off the config\'s landmarks here and off the posed bones there) — and a different pull is visibly different, so the comparison can fail',
    );

    // IF04 — bar 3: folds with physics on, the influence mesh no more than the lattice under the wind and under a hip sway.
    const wind = join(root, 'wind.json');
    writeFileSync(wind, JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0, wind: [1, 0] }, { t: 1.1, wind: [-1, 0] }, { t: 2.2, wind: [0, 0] }] }));
    const swayed = (mode: string): string => {
      const dir = join(root, `sway-${mode}`);
      cpSync(join(root, `rig-${mode}`), dir, { recursive: true });
      const m = JSON.parse(readFileSync(join(dir, 'motion.json'), 'utf8')) as { animations: Record<string, unknown> };
      m.animations.sway = { duration: 4, tracks: [{ bone: 'hip', property: 'rotate', keys: Array.from({ length: 49 }, (_, i) => ({ t: pyRound(i / 12, 6), v: [pyRound(60 * Math.sin((2 * Math.PI * i) / 24), 4)] })) }] };
      writeFileSync(join(dir, 'motion.json'), JSON.stringify(m));
      return dir;
    };
    const folds = (mode: string) => ({ wind: influenceFolds(swayed(mode), join(root, `f-${mode}`), 'idle', wind), sway: influenceFolds(join(root, `sway-${mode}`), join(root, `f-${mode}`), 'sway', null) });
    const fl = folds('lattice');
    const fi = folds('influence');
    const rows4 = ['wind', 'sway'].flatMap((k) => Object.keys(INFLUENCE_RADII).map((p) => ({ k, p, a: (fl as Record<string, Map<string, { frames: number; worst: number }>>)[k].get(p), b: (fi as Record<string, Map<string, { frames: number; worst: number }>>)[k].get(p) })));
    const seen = rows4.some((r) => (r.a?.frames ?? 0) > 0);
    const front4 = JSON.stringify(fl.sway.get('hair_front')) === JSON.stringify(fi.sway.get('hair_front'));
    say(
      'IF04_WITH_PHYSICS_ON_THE_INFLUENCE_MESH_FOLDS_NO_MORE_THAN_THE_LATTICE_UNDER_THE_WIND_AND_A_HIP_SWAY_THAT_FOLDS_THE_LATTICE',
      rows4.every((r) => r.a !== undefined && r.b !== undefined && r.b.frames <= r.a.frames && r.b.worst <= r.a.worst) && seen && front4,
      `${rows4.map((r) => `${r.k} ${r.p}: lattice ${r.a?.frames ?? '?'} frame(s), worst ${r.a?.worst ?? '?'} triangle(s) -> influence ${r.b?.frames ?? '?'}, worst ${r.b?.worst ?? '?'}`).join('; ')}; the stimulus folds the lattice: ${seen}; hair_front (a lattice in both) folds alike: ${front4}`,
      'issue #378 bar 3: rigc render --folds with the physics left in, (i) the idle under wind +1, -1, then calm and (ii) a hip sway of 60 degrees added in a scratch copy only; the sway is one the lattice is seen to fold under, so the reading is not blind, and the part left on its lattice reads the same on both sides',
    );

    // IF05 — the loader: the block's fields, and a field of the distance rule or another mode beside it, each by name.
    const robeAs = (entry: Record<string, unknown>): PartsError | null => refusals(() => {
      const c = minimalConfig();
      return parseConfig({ ...c, meshes: { ...(c.meshes as Record<string, unknown>), robe: entry } });
    });
    const good = robeAs({ influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'linear' }, segments: ['chest', 'hem'] });
    const planted: Array<[string, Record<string, unknown>, string, string]> = [
      ['r beside it', { influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'smooth' }, r: 6, segments: ['chest'] }, 'CONFIG_INFLUENCE_MODE', 'config.meshes.robe.r'],
      ['a grid beside it', { grid: 8, influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_MESH_MODE', 'config.meshes.robe'],
      ['no radius', { influence: { cell: 8, across: true, max: 4, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_FIELD_PRESENT', 'config.meshes.robe.influence.radius'],
      ['a radius of 0', { influence: { cell: 8, radius: 0, across: true, max: 4, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_FIELD_TYPE', 'config.meshes.robe.influence.radius'],
      ['across as a string', { influence: { cell: 8, radius: 20, across: 'yes', max: 4, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_FIELD_TYPE', 'config.meshes.robe.influence.across'],
      ['max 0', { influence: { cell: 8, radius: 20, across: true, max: 0, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_FIELD_TYPE', 'config.meshes.robe.influence.max'],
      ['a cubic shape', { influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'cubic' }, segments: ['chest'] }, 'CONFIG_FIELD_TYPE', 'config.meshes.robe.influence.shape'],
      ['a cell of 0', { influence: { cell: 0, radius: 20, across: true, max: 4, shape: 'smooth' }, segments: ['chest'] }, 'CONFIG_FIELD_TYPE', 'config.meshes.robe.influence.cell'],
    ];
    const outcomes = planted.map(([what, entry, code, object]) => {
      const e = robeAs(entry);
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    const nc = notCompared({ robe: { influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'smooth' }, segments: ['chest'] } });
    say(
      'IF05_THE_INFLUENCE_BLOCK_LOADS_AND_EACH_MISSING_OR_MALFORMED_FIELD_AND_EACH_FOREIGN_FIELD_IS_REFUSED_ONCE_BY_NAME',
      good === null && outcomes.every((o) => o.ok) && nc.length === 1 && nc[0].mode === 'influence',
      `the block: ${good === null ? 'loads' : codes(good)}; planted: ${outcomes.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}; mesh-draft names it ${nc.map((n) => n.mode).join()}`,
      'issue #378: cell, radius, across, max and shape are each required with no default (rig-c\'s own rule for its influence block), and r, exponent, rule, influences, stray and ribs belong to the distance rule or another mode — beside an influence mesh they would be read by nothing, so each is refused by name',
    );

    // IF06 — issue #518: `influence` on every recipe target drafts each part the recipe meshes in the influence mode,
    // at its lattice's cell and at farthest + 3 cells, where farthest is the figure the rig stage measures on the same
    // part: its mesh_report `reach.farthest`, read back from a rig built off the proposal (21.1043, 53.4603 and 29.4109
    // px on the skirt, back hair and front hair — IF02's figures for the first two). One LINT per part names both.
    const decl = { across: true, max: 6, shape: 'smooth' as const };
    const recipeWith = (edit: (t: string) => Record<string, unknown> | undefined): ReturnType<typeof clothRecipe> => {
      const r = clothRecipe() as Record<string, Record<string, unknown>>;
      for (const t of Object.keys(r)) {
        const e = edit(t);
        if (e !== undefined) r[t].influence = e;
      }
      return r as ReturnType<typeof clothRecipe>;
    };
    const P6 = readPartSet(fx.parts);
    const drafted6 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, recipeWith(() => decl), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const again6 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, recipeWith(() => decl), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const cfg6 = join(root, 'drafted.json');
    writeFileSync(cfg6, JSON.stringify({ ...proposalConfig(CLOTH_PARTS, drafted6.proposal), constraints: drafted6.proposal.constraints ?? [] }));
    const rig6 = runCli(['rig', '--config', cfg6, '--parts', fx.parts, '--out', join(root, 'rig-drafted')]);
    const rows6 = rig6.status === 0 ? rowsOf(join(root, 'rig-drafted')) : [];
    const want6 = ['skirt', 'hair_back', 'hair_front'].map((p) => {
      const m = drafted6.proposal.meshes[p] as unknown as { influence?: { cell: number; radius: number; across: boolean; max: number; shape: string } };
      const row = rows6.find((r) => r.part === p);
      const lattice = fx.proposed[p] as { grid: number };
      const far = row?.reach?.farthest ?? NaN;
      return { p, m, far, ok: m.influence !== undefined && m.influence.cell === lattice.grid && m.influence.radius === pyRound(far + INFLUENCE_RADIUS_CELLS * lattice.grid, 4) && m.influence.across && m.influence.max === 6 && m.influence.shape === 'smooth' };
    });
    const lint6 = drafted6.draftLint.filter((f) => f.kind === 'influence-radius').map(lintLine);
    const skirtLint = `LINT skirt on mesh 'skirt': influence radius 51.1043 = farthest 21.1043 + 3 × cell 10 — drafted by config.cloth."bottomwear".influence,`;
    say(
      'IF06_PROPOSE_CLOTH_WITH_INFLUENCE_DRAFTS_EACH_RECIPE_PART_AT_FARTHEST_PLUS_THREE_CELLS_AS_THE_RIG_STAGE_MEASURES_IT_AND_LINTS_IT',
      rig6.status === 0 &&
        want6.every((w) => w.ok) &&
        want6.find((w) => w.p === 'skirt')?.far === 21.1043 &&
        want6.find((w) => w.p === 'hair_back')?.far === 53.4603 &&
        lint6.length === 3 &&
        lint6.some((l) => l.startsWith(skirtLint)) &&
        serializeProposal(drafted6.proposal) === serializeProposal(again6.proposal),
      `${want6.map((w) => `${w.p}: ${JSON.stringify(w.m.influence ?? null)} beside the rig stage's farthest ${w.far}`).join('; ')}; rig exit ${rig6.status}; ${lint6.length} LINT line(s): ${lint6.map((l) => l.slice(0, 120)).join(' | ')}; two runs ${serializeProposal(drafted6.proposal) === serializeProposal(again6.proposal) ? 'byte-identical' : 'differ'}`,
      'issue #518: the radius is the reach floor (RIG_INFLUENCE_REACH\'s figure, measured here as the rig stage measures it) plus 3 of the part\'s cells — #513 read 0 folded frames from +2 to +6 cells on every covered part, +2 at the edge, and a radius at the floor folding more than the lattice; read against check as well (#599), +4 cells fails CHECK_TIP_OVER_ROOT on wind\'s bottomwear (1.471 < 1.4725), so the window is +2 to +3 and the 3 sits inside it; the author sees the rule and both figures, and the same inputs draft the same bytes',
    );

    // IF07 — a radius the recipe states is kept as stated and no LINT is printed for it; a recipe without `influence`
    // drafts the lattice it did before (the proposal byte for byte).
    const stated7 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, recipeWith((t) => (t === 'bottomwear' ? { ...decl, radius: 30 } : decl)), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const plain7 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const skirt7 = stated7.proposal.meshes.skirt as unknown as { influence?: { radius: number } };
    const lint7 = stated7.draftLint.filter((f) => f.kind === 'influence-radius').map((f) => (f.kind === 'influence-radius' ? f.part : ''));
    const lattice7 = propose(P6, undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
    say(
      'IF07_A_RADIUS_THE_RECIPE_STATES_IS_KEPT_VERBATIM_WITH_NO_LINT_AND_A_RECIPE_WITHOUT_INFLUENCE_DRAFTS_THE_LATTICE_AS_BEFORE',
      skirt7.influence?.radius === 30 &&
        lint7.sort().join() === 'hair_back,hair_front' &&
        plain7.draftLint.length === 0 &&
        serializeProposal(plain7.proposal) === serializeProposal(lattice7) &&
        ['skirt', 'hair_back', 'hair_front'].every((p) => JSON.stringify(plain7.proposal.meshes[p]) === JSON.stringify(fx.proposed[p])),
      `stated 30: skirt ${JSON.stringify(skirt7.influence ?? null)}, LINT for ${lint7.join(', ') || 'none'}; without influence: ${plain7.draftLint.length} LINT, meshes ${['skirt', 'hair_back', 'hair_front'].map((p) => `${p} ${JSON.stringify(plain7.proposal.meshes[p]) === JSON.stringify(fx.proposed[p]) ? 'as before' : 'CHANGED'}`).join(', ')}`,
      'issue #518 bar 2: the draft never overrides the author — a stated radius is the author\'s, held to the reach by the rig stage as any declared radius is — and a recipe that does not opt in drafts exactly what it drafted before the field existed',
    );

    // IF08 — the recipe's influence block: across, max and shape required, radius optional and positive, nothing else.
    const clothAs = (infl: unknown): PartsError | null => refusals(() => parseConfig({ ...minimalConfig(), cloth: { bottomwear: { ...clothRecipe().bottomwear, influence: infl } } }));
    const good8 = clothAs(decl);
    const at8 = 'config.cloth."bottomwear".influence';
    const planted8: Array<[string, unknown, string, string]> = [
      ['no shape', { across: true, max: 6 }, 'CONFIG_FIELD_PRESENT', `${at8}.shape`],
      ['across as a string', { ...decl, across: 'yes' }, 'CONFIG_FIELD_TYPE', `${at8}.across`],
      ['max 0', { ...decl, max: 0 }, 'CONFIG_FIELD_TYPE', `${at8}.max`],
      ['a cubic shape', { ...decl, shape: 'cubic' }, 'CONFIG_FIELD_TYPE', `${at8}.shape`],
      ['a radius of 0', { ...decl, radius: 0 }, 'CONFIG_FIELD_TYPE', `${at8}.radius`],
      ['a cell', { ...decl, cell: 8 }, 'CONFIG_KEY_KNOWN', `${at8}.cell`],
    ];
    const out8 = planted8.map(([what, infl, code, object]) => {
      const e = clothAs(infl);
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object, got: codes(e) };
    });
    say(
      'IF08_THE_RECIPE_S_INFLUENCE_BLOCK_LOADS_AND_EACH_MISSING_MALFORMED_OR_FOREIGN_FIELD_IS_REFUSED_ONCE_BY_NAME',
      good8 === null && clothAs({ ...decl, radius: 40 }) === null && out8.every((o) => o.ok),
      `the block: ${good8 === null ? 'loads' : codes(good8)}; with a radius: ${codes(clothAs({ ...decl, radius: 40 }))}; ${out8.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #518: across, max and shape are the author\'s — #513 did not vary them, so propose does not choose them — and the cell is the lattice\'s own, so a cell declared here would be read by nothing',
    );

    // IF11 — issue #615: a recipe with `influence` and `split.hold_tip: true` drafts its parts with `hold_tip: true` and
    // `max` raised to the lattice's smoothing cap (8), a declared max above it kept; the same recipe without hold_tip
    // drafts what it drafted before, and every part another recipe meshes is the same with or without it.
    const heldRecipe = (max: number): ReturnType<typeof clothRecipe> => {
      const r = recipeWith(() => ({ ...decl, max })) as Record<string, Record<string, unknown>>;
      r.bottomwear = { ...r.bottomwear, split: { ...(r.bottomwear.split as Record<string, unknown>), hold_tip: true } };
      return r as ReturnType<typeof clothRecipe>;
    };
    const held11 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, heldRecipe(6), true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const above11 = proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, heldRecipe(10), true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    const skirtInf = (pp: typeof held11): unknown => (pp.meshes.skirt as unknown as { influence?: unknown }).influence ?? null;
    const others11 = Object.keys(drafted6.proposal.meshes).filter((k) => k !== 'skirt');
    const want11 = { cell: fx.proposed.skirt.grid, radius: (skirtInf(drafted6.proposal) as { radius?: number } | null)?.radius, across: true, max: FORK_SMOOTH_MAX_INFLUENCES, shape: 'smooth', hold_tip: true };
    say(
      'IF11_A_HOLD_TIP_RECIPE_DRAFTS_HOLD_TIP_AND_MAX_EIGHT_ON_ITS_INFLUENCE_PARTS_AND_A_RECIPE_WITHOUT_IT_DRAFTS_AS_BEFORE',
      JSON.stringify(skirtInf(held11)) === JSON.stringify(want11) &&
        (skirtInf(above11) as { max?: number } | null)?.max === 10 &&
        (skirtInf(above11) as { hold_tip?: boolean } | null)?.hold_tip === true &&
        !JSON.stringify(skirtInf(drafted6.proposal)).includes('hold_tip') &&
        (skirtInf(drafted6.proposal) as { max?: number } | null)?.max === 6 &&
        others11.every((k) => JSON.stringify(held11.meshes[k]) === JSON.stringify(drafted6.proposal.meshes[k])),
      `held: ${JSON.stringify(skirtInf(held11))}; declared max 10: ${JSON.stringify(skirtInf(above11))}; without hold_tip: ${JSON.stringify(skirtInf(drafted6.proposal))}; the other meshes (${others11.join(', ')}) ${others11.every((k) => JSON.stringify(held11.meshes[k]) === JSON.stringify(drafted6.proposal.meshes[k])) ? 'the same' : 'DIFFER'}`,
      'issue #615 (HQ decision): the rig stage cannot see the recipe, so the draft writes what the recipe means on the mesh — hold_tip, and the max the smoothing needs (8, the lattice\'s cap; at 6 the smoothing does not close the gap) as the lattice\'s r is raised to its grid; a larger declared max is the author\'s, and nothing moves where the recipe does not opt in',
    );

    // IF12 — issue #615: the rig stage smooths a hold_tip influence mesh by the lattice's passes capped at the declared
    // max, and only it. Read independently: the same config with hold_tip removed is the pull as rig-c computes it
    // (IF03 holds that one to rig-c's own generator), and the held mesh must be exactly smoothForkShares of those
    // shares over the same triangles at that cap — the cap read at 8 and at 7 — with every other attachment unchanged.
    type Att = { triangles: number[]; weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> };
    type RigSkins = { skins: { default: Record<string, Record<string, Att>> } };
    const rig12 = (id: string, maxOf: number, held: boolean): { status: number; rig: RigSkins | null; row: (Row & { influence?: Record<string, unknown> }) | null } => {
      const pp = JSON.parse(JSON.stringify(held11)) as typeof held11;
      const inf = (pp.meshes.skirt as unknown as { influence: Record<string, unknown> }).influence;
      inf.max = maxOf;
      if (!held) delete inf.hold_tip;
      const cfg = join(root, `if12-${id}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(CLOTH_PARTS, pp), constraints: pp.constraints ?? [] }));
      const out = join(root, `rig-if12-${id}`);
      const r = runCli(['rig', '--config', cfg, '--parts', fx.parts, '--out', out]);
      return { status: r.status, rig: r.status === 0 ? (JSON.parse(readFileSync(join(out, 'rig.json'), 'utf8')) as RigSkins) : null, row: r.status === 0 ? (rowsOf(out).find((x) => x.part === 'skirt') ?? null) : null };
    };
    const shares12 = (a: Att): Array<Array<{ bone: string; weight: number }>> => a.weights.map((v) => v.map((e) => ({ bone: e.bone, weight: e.weight })));
    const reads12 = [8, 7].map((cap) => {
      const h = rig12(`held${cap}`, cap, true);
      const u = rig12(`plain${cap}`, cap, false);
      const ha = h.rig?.skins.default.skirt?.skirt;
      const ua = u.rig?.skins.default.skirt?.skirt;
      const expect = ua === undefined ? null : smoothForkShares(shares12(ua), ua.triangles, cap);
      const exact = ha !== undefined && expect !== null && JSON.stringify(shares12(ha)) === JSON.stringify(expect);
      const moved = ha !== undefined && ua !== undefined && JSON.stringify(shares12(ha)) !== JSON.stringify(shares12(ua));
      const widest = ha === undefined ? NaN : Math.max(...ha.weights.map((v) => v.length));
      const rest = h.rig !== null && u.rig !== null && Object.keys(h.rig.skins.default).filter((k) => k !== 'skirt').every((k) => JSON.stringify(h.rig?.skins.default[k]) === JSON.stringify(u.rig?.skins.default[k]));
      const echo = h.row?.influence?.hold_tip === true && u.row !== null && u.row.influence !== undefined && !('hold_tip' in u.row.influence);
      return { cap, ok: h.status === 0 && u.status === 0 && exact && moved && widest <= cap && h.row?.max_influences === widest && rest && echo, exact, moved, widest, rest, echo, status: `${h.status}/${u.status}` };
    });
    say(
      'IF12_A_HOLD_TIP_INFLUENCE_MESH_IS_THE_PULL_SMOOTHED_BY_THE_HELD_FORK_PASSES_CAPPED_AT_ITS_MAX_AND_WITHOUT_IT_IS_THE_PULL',
      reads12.every((r) => r.ok) && JSON.stringify(smoothForkShares([[{ bone: 'a', weight: 1 }], [{ bone: 'b', weight: 1 }], [{ bone: 'c', weight: 1 }]], [0, 1, 2])) === JSON.stringify(smoothForkShares([[{ bone: 'a', weight: 1 }], [{ bone: 'b', weight: 1 }], [{ bone: 'c', weight: 1 }]], [0, 1, 2], FORK_SMOOTH_MAX_INFLUENCES)),
      reads12.map((r) => `max ${r.cap}: exit ${r.status}, held = smoothForkShares(pull, triangles, ${r.cap}) exactly ${r.exact}, smoothing seen ${r.moved}, widest vertex ${r.widest} bone(s), other attachments unchanged ${r.rest}, mesh_report echoes hold_tip only when declared ${r.echo}`).join('; '),
      'issue #615 (HQ decision): the smoothing is the lattice\'s own function, capped at the declared max so no vertex exceeds the config, and it runs on the field alone — a mesh without hold_tip (a split skirt included, which the lattice\'s fork test alone would smooth) keeps rig-c\'s pull byte for byte; the lattice\'s call passes no cap and keeps its 8',
    );

    // IF13 — issue #615 bar 2: the fixture skirt drafted under hold_tip folds no more than its hold_tip lattice under
    // IF04's 60-degree hip sway with the physics on, where the draft before #615 (max 6, no hold_tip) folds more. The
    // same mesh at max 8 with hold_tip removed is read and printed, not held: on this skirt it reads as the lattice too.
    const sway13 = (id: string, cfgObj: Record<string, unknown>): number | null => {
      const cfg = join(root, `if13-${id}.json`);
      writeFileSync(cfg, JSON.stringify(cfgObj));
      const out = join(root, `rig-if13-${id}`);
      if (runCli(['rig', '--config', cfg, '--parts', fx.parts, '--out', out]).status !== 0) return null;
      const m = JSON.parse(readFileSync(join(out, 'motion.json'), 'utf8')) as { animations?: Record<string, unknown> };
      m.animations = { ...(m.animations ?? {}), sway: { duration: 4, tracks: [{ bone: 'hip', property: 'rotate', keys: Array.from({ length: 49 }, (_, i) => ({ t: pyRound(i / 12, 6), v: [pyRound(60 * Math.sin((2 * Math.PI * i) / 24), 4)] })) }] } };
      writeFileSync(join(out, 'motion.json'), JSON.stringify(m));
      return influenceFolds(out, join(root, `f13-${id}`), 'sway', null).get('skirt')?.frames ?? null;
    };
    const heldLattice = (() => {
      const r = clothRecipe() as Record<string, Record<string, unknown>>;
      r.bottomwear = { ...r.bottomwear, split: { ...(r.bottomwear.split as Record<string, unknown>), hold_tip: true } };
      return proposeWithBasis(P6, undefined, null, DEFAULT_GRID_RULE, r as ReturnType<typeof clothRecipe>, true, { noBust: 'historical fixture: no bust landmarks recorded' }).proposal;
    })();
    const unheld = (max: number): typeof held11 => {
      const pp = JSON.parse(JSON.stringify(held11)) as typeof held11;
      const inf = (pp.meshes.skirt as unknown as { influence: Record<string, unknown> }).influence;
      delete inf.hold_tip;
      inf.max = max;
      return pp;
    };
    const unsmoothed = unheld(FORK_SMOOTH_MAX_INFLUENCES);
    const before13 = unheld(6);
    const f13 = {
      lattice: sway13('lattice', { ...proposalConfig(CLOTH_PARTS, heldLattice), constraints: heldLattice.constraints ?? [] }),
      held: sway13('held', { ...proposalConfig(CLOTH_PARTS, held11), constraints: held11.constraints ?? [] }),
      unsmoothed: sway13('unsmoothed', { ...proposalConfig(CLOTH_PARTS, unsmoothed), constraints: unsmoothed.constraints ?? [] }),
      before: sway13('before', { ...proposalConfig(CLOTH_PARTS, before13), constraints: before13.constraints ?? [] }),
    };
    say(
      'IF13_UNDER_HOLD_TIP_THE_INFLUENCE_SKIRT_FOLDS_NO_MORE_THAN_ITS_LATTICE_WHERE_THE_DRAFT_BEFORE_IT_FOLDS_MORE',
      f13.lattice !== null && f13.held !== null && f13.unsmoothed !== null && f13.before !== null && f13.held <= f13.lattice && f13.before > f13.lattice,
      `skirt folded frames at a 60-degree hip sway, 30 fps, physics on: lattice under hold_tip ${f13.lattice ?? 'not built'}; influence drafted under hold_tip (max 8, smoothed) ${f13.held ?? 'not built'}; the draft before #615 (max 6, not smoothed) ${f13.before ?? 'not built'}; read, not held: max 8 with hold_tip removed ${f13.unsmoothed ?? 'not built'}`,
      'issue #615 bar 2: the stimulus folds the draft as it was before the field, so the reading is not blind; which half of the decision closes the gap is not this control\'s to hold — the max raised alone reads as the lattice here, and IF12 holds the smoothing itself',
    );

    // IF14 — issue #615: the loader takes `hold_tip: true` and refuses any other value by name, once.
    const holdAs = (v: unknown): PartsError | null => robeAs({ influence: { cell: 8, radius: 20, across: true, max: 4, shape: 'linear', hold_tip: v }, segments: ['chest', 'hem'] });
    const planted14: Array<[string, unknown]> = [['false', false], ['a string', 'yes'], ['a number', 1], ['null', null]];
    const out14 = planted14.map(([what, v]) => {
      const e = holdAs(v);
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === 'CONFIG_FIELD_TYPE' && e.problems[0].object === 'config.meshes.robe.influence.hold_tip', got: codes(e) };
    });
    say(
      'IF14_THE_INFLUENCE_BLOCK_TAKES_HOLD_TIP_TRUE_AND_REFUSES_ANY_OTHER_VALUE_ONCE_BY_NAME',
      holdAs(true) === null && out14.every((o) => o.ok),
      `hold_tip true: ${holdAs(true) === null ? 'loads' : codes(holdAs(true))}; ${out14.map((o) => `${o.what} ${o.ok ? 'refused once' : `NOT: ${o.got}`}`).join('; ')}`,
      'issue #615: true is the one spelling — absent leaves rig-c\'s pull, so false would be a second spelling of absent whose mesh_report echo differs from the bytes written before the field existed',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}
