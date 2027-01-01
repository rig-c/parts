import type { counter } from '../support.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClothRecipes } from '../../src/cloth.ts';
import { loadClothConfig, parseConfig, type SkeletonSections } from '../../src/config.ts';
import { readParts } from '../../src/parts.ts';
import { configRoles } from '../../src/structure.ts';
import {
  checkProposal,
  expand,
  lint,
  type PartSet,
  type Proposal,
  propose,
  proposeWithBasis,
  serializeProposal,
  DEFAULT_GRID_RULE,
  type GridRule,
} from '../../src/propose.ts';
import { basisFile, basisLine, checkBasis, coverageLines } from '../../src/diagnostics.ts';
import { choosePerson, loadKeypoints, type RigJoints, toRigJoints } from '../../src/keypoints.ts';
import {
  boneAt,
  codes,
  expectedContourProposal,
  readJsonAt,
  readPartSet,
  refusals,
  runCli,
  sampleScratchConfig,
} from '../../selftest.ts';
import { jsonDiffs, summarise } from './chain-comparison.ts';

/**
 * The examples whose `proposal.json` is the oracle (issue #265): the reference implementation's proposals, which hold
 * this proposer to the reference's rules, its per-part grid rule among them. They are proposed under `part`; every
 * other example under the default, the figure's spacing.
 */
function exampleGridRule(_key: string): GridRule { return DEFAULT_GRID_RULE; }

/**
 * The cloth recipe an example's tracked config declares (issue #372: `wind`, the first example proposed with
 * `propose --cloth`), read through the loader `propose --cloth` reads it with, or null when the config has no `cloth`
 * block. Its tracked proposal.json is what `propose --cloth config.json` writes on the build's parts, so every control
 * that proposes on an example's parts proposes with this, as the author did.
 */
function exampleCloth(ex: string): ClothRecipes | null {
  const path = join(ex, 'config.json');
  return 'cloth' in (readJsonAt(path) as Record<string, unknown>) ? loadClothConfig(path).cloth : null;
}

/**
 * The keypoints file an example tracks beside its config (issue #372: wind's, the joints `rig-parts painting` read off
 * the painting — the wrists, knees and ankles by eye, the hips occluded), or null. Its config's `limbs` are what
 * `propose --keypoints` drafts from it, so every control that proposes on the example proposes with these joints.
 */
function exampleKeypointsFile(ex: string): string | null {
  const path = join(ex, 'keypoints.json');
  return existsSync(path) ? path : null;
}

/** {@link exampleKeypointsFile} read as the proposer reads it, on the part set `P`; undefined when the example tracks none. */
function exampleJoints(ex: string, P: PartSet): RigJoints | undefined {
  const file = exampleKeypointsFile(ex);
  if (file === null) return undefined;
  const kp = loadKeypoints(file);
  return toRigJoints(kp, choosePerson(kp, undefined, file), P.W, P.H);
}

/**
 * Issue #440: the parts an example's proposal is drafted on are the build's own (`out`), even when the config declares
 * `limbs` (wind, issue #372): `propose` reconstructs the pre-limb layers from the cut limb segments in the same run,
 * without a second `assemble` with `limbs` left out.
 */
function exampleProposalParts(_ex: string, out: string, _dir: string, _key: string): string {
  return out;
}

/** The face-feature tags issue #76's measurement removes from an example's plan (its variant B): the face and everything on it. */
const FACE_FEATURE_PLAN_TAGS: readonly string[] = ['face', 'eyewhite-r', 'eyewhite-l', 'irides-r', 'irides-l', 'eyelash-r', 'eyelash-l', 'eyebrow-r', 'eyebrow-l', 'mouth'];

/**
 * Issue #86 on a fetched example, on the parts its chain build assembled (`out`): one basis record per proposed bone and
 * checkBasis green; and lint's coverage reads exactly the bones its definition says it reads — every link of a chain a
 * string segment of a mesh with a part names, and hip and chest (both single bones, so the two screen rules run) — and
 * each record's role is structure.ts's. The figures (outcomes, roles, kinds, and against the tracked config) are printed,
 * not barred.
 */
function runExampleDiagnostics(key: string, ex: string, out: string, say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string): void {
  let ok = false;
  let detail = '';
  try {
    const P = readPartSet(exampleProposalParts(ex, out, dir, key));
    const { proposal, basis } = proposeWithBasis(P, exampleJoints(ex, P), null, DEFAULT_GRID_RULE, exampleCloth(ex), true, { noBust: 'synthetic fixture has no bust landmarks' });
    const held = refusals(() => checkBasis(P, proposal, basis));
    const missingBasis = { ...basis, bones: basis.bones.slice(1) };
    const basisDefect = refusals(() => checkBasis(P, proposal, missingBasis));
    const sections = proposal as unknown as SkeletonSections;
    const cov = lint(P, sections).coverage;
    const parts = new Set(P.recs.map((p) => p.name));
    const chains = new Map(proposal.bones.flatMap((b) => ('chain' in b ? [[b.chain, b.points.length] as const] : [])));
    const want = new Set<string>(['hip', 'chest']);
    for (const [m, spec] of Object.entries(proposal.meshes)) {
      if (!parts.has(m)) continue;
      for (const sp of spec.segments) if (typeof sp === 'string' && chains.has(sp)) for (let k = 0; k < (chains.get(sp) as number); k++) want.add(`${sp}${k}`);
    }
    const got = new Set(cov.filter((c) => c.read.length > 0).map((c) => c.bone));
    const diff = [...new Set([...want, ...got])].filter((n) => want.has(n) !== got.has(n));
    const roles = configRoles(sections);
    const roleOff = cov.filter((c) => JSON.stringify(c.role) !== JSON.stringify(roles.get(c.bone))).map((c) => c.bone);
    const cfg = parseConfig(JSON.parse(readFileSync(join(ex, 'config.json'), 'utf8')));
    const file = basisFile(P, proposal, basis, { where: 'config.json', config: cfg });
    ok = held === null && basisDefect !== null && basis.bones.length === expand(proposal.bones).byName.size && diff.length === 0 && roleOff.length === 0 && file.bones.length === basis.bones.length;
    detail =
      `${basis.bones.length} record(s) for ${expand(proposal.bones).byName.size} bone(s), checkBasis ${codes(held)}; read by definition and by lint ${diff.length === 0 ? 'the same' : `DIFFERENT on ${diff.join(', ')}`}; roles not configRoles': [${roleOff.join(', ')}]; ` +
      `${coverageLines(cov).at(-1)}; ${basisLine(file, '…').replace(/ under …$/, '')}`;
  } catch (err) {
    detail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
  }
  say(
    `CH903_EVERY_PROPOSED_BONE_ON_THE_EXAMPLE_HAS_ONE_BASIS_RECORD_AND_LINT_READS_EXACTLY_THE_BONES_ITS_DEFINITION_NAMES[${key}]`,
    ok,
    detail,
    "Every actual proposed bone has one basis record and the documented lint coverage. Removing one basis record is refused by name.",
  );
}

/**
 * Issue #76 on a fetched example, beside its chain build (`out`): the proposal
 * on the built parts is the tracked one in key order as well as value, with no
 * fallback note; and the example re-assembled with its face-feature plan
 * entries removed gets a proposal — the fallback's note, a config the loader
 * takes — whose head and neck are reported against the with-face proposal's
 * in px and in true face heights. No bar is set on that distance: it is the
 * figure the ratios' two-example sample gives, printed so a change shows.
 */
function runFacelessExample(key: string, ex: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  let withFace: Proposal | null = null;
  let exact = 'not proposed';
  let orderDefect = false;
  try {
    const P = readPartSet(exampleProposalParts(ex, out, dir, key));
    withFace = propose(P, exampleJoints(ex, P), null, exampleGridRule(key), exampleCloth(ex), true, { noBust: 'synthetic fixture has no bust landmarks' });
    const tracked = serializeProposal(expectedContourProposal(ex, P));
    const built = serializeProposal(withFace);
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(tracked) as Record<string, unknown>).reverse()), null, 2) + '\n';
    orderDefect = reordered !== tracked && jsonDiffs(JSON.parse(reordered), JSON.parse(tracked), () => null).over.length === 0;
    exact = built === tracked ? `identical, ${built.length} bytes` : `DIFFERENT from byte ${[...built].findIndex((c, i) => c !== tracked[i])}`;
  } catch (err) {
    exact = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
  }
  const fallbackNoted = withFace !== null && withFace.notes.some((n) => n.startsWith('no face part'));
  say(
    `CH901_THE_TRACKED_PROPOSAL_IS_WRITTEN_IN_KEY_ORDER_AND_VALUE_AND_THE_FALLBACK_STAYS_OFF[${key}]`,
    exact.startsWith('identical') && withFace !== null && !fallbackNoted && orderDefect,
    `proposal.json re-serialized (two-space indent, its own key order) against serializeProposal on the built parts: ${exact}; fallback note ${fallbackNoted ? 'WRITTEN' : 'absent'}`,
    "The original sample proposal retains ordered bytes and has no fallback note. A key-order-only defect differs while preserving parsed values.",
  );

  const cfg = sampleScratchConfig(join(ex, 'config.json'), join(dir, `${key}-faceless`)) as Record<string, unknown> & {
    assemble: { plan: Array<[string, string, string]>; extend_below_crop?: Array<{ part: string }> };
    meshes: Record<string, unknown>;
    regions: Record<string, unknown>;
  };
  // A pose file the config's generation names is read beside the config (issue #198; the demo's, issue #227); this
  // variant is written to a directory of its own, so the file is named by its absolute path, as the chain suite's
  // variants name motion.animations_from.
  const control = (cfg as { generation?: { control?: { skeleton?: string } } }).generation?.control;
  if (control?.skeleton !== undefined && existsSync(join(ex, control.skeleton))) control.skeleton = join(ex, control.skeleton);
  // Issue #372: the limbs are not what this variant measures, and the proposer drafts from the parts before their cut.
  delete cfg.limbs;
  const gone = cfg.assemble.plan.filter((e) => FACE_FEATURE_PLAN_TAGS.includes(e[2])).map((e) => e[0]);
  cfg.assemble.plan = cfg.assemble.plan.filter((e) => !FACE_FEATURE_PLAN_TAGS.includes(e[2]));
  if (cfg.assemble.extend_below_crop !== undefined) cfg.assemble.extend_below_crop = cfg.assemble.extend_below_crop.filter((e) => !gone.includes(e.part));
  for (const g of gone) {
    delete cfg.meshes[g];
    delete cfg.regions[g];
  }
  const vdir = join(dir, `${key}-faceless`);
  mkdirSync(vdir, { recursive: true });
  writeFileSync(join(vdir, 'config.json'), JSON.stringify(cfg));
  const inputs = join(ex, 'inputs');
  const asm = runCli(['assemble', '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--config', join(vdir, 'config.json'), '--out', vdir]);
  let detail = `assemble without ${gone.join(', ')}: exit ${asm.status}`;
  // The fallback derives the face from the head run's hair AND its neck. An example whose plan takes no head-run
  // neck (scarf: the scarf covers it) cannot reach it, and the proposer must refuse by name rather than guess.
  if (!cfg.assemble.plan.some((e) => e[1] === 'head' && e[2] === 'neck')) {
    const refused = asm.status === 0 ? refusals(() => propose(readPartSet(join(vdir, 'rig')), undefined, undefined, undefined, undefined, true, { noBust: 'synthetic fixture has no bust landmarks' })) : null;
    const named = refused?.problems.find((q) => q.code === 'PROPOSE_FACE_PRESENT') ?? null;
    say(
      `CH912_AN_EXAMPLE_WITH_NO_NECK_PART_AND_ITS_FACE_PLAN_ENTRIES_REMOVED_IS_REFUSED_BY_NAME_NOT_GUESSED[${key}]`,
      asm.status === 0 && refused !== null && refused.problems.length === 1 && named !== null && named.detail.includes('but no "neck" part'),
      `${detail}; its plan takes no head-run "neck"; propose -> ${codes(refused)}${named === null ? '' : `: …${named.detail.slice(named.detail.indexOf('the face-less fallback'))}`}`,
      "The actual sample without face and neck is refused by PROPOSE_FACE_PRESENT, never guessed.",
    );
    return;
  }
  let ok = false;
  if (asm.status === 0 && withFace !== null) {
    try {
      const V = readPartSet(join(vdir, 'rig'));
      const v = propose(V, undefined, undefined, undefined, undefined, true, { noBust: 'synthetic fixture has no bust landmarks' });
      checkProposal(V, v);
      const real = readParts(join(ex, 'expected', 'parts.json')).parts.find((p) => p.from === 'head:face');
      const fh = real?.h ?? Number.NaN;
      const off = ['head', 'neck', 'chest', 'hip'].map((n) => {
        const a = JSON.parse(boneAt(withFace?.bones ?? [], n)) as [number, number];
        const b = JSON.parse(boneAt(v.bones, n)) as [number, number];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return `${n} ${JSON.stringify(b)} vs ${JSON.stringify(a)}: ${d.toFixed(1)} px = ${(d / fh).toFixed(3)} face heights`;
      });
      const note = v.notes.find((n) => n.startsWith('no face part')) ?? null;
      ok = note !== null && v.notes[0] === note && !v.bones.some((b) => 'name' in b && (b.name.startsWith('eye_') || b.name.startsWith('brow_') || b.name === 'mouth'));
      detail += `; propose: ${note === null ? 'NO FALLBACK NOTE' : `"${note.slice(0, note.indexOf(' (ratios'))}…"`}; loads; ${off.join('; ')} (the true face is ${fh} px tall)`;
    } catch (err) {
      detail += `; propose refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
  }
  say(
    `CH902_THE_EXAMPLE_WITH_ITS_FACE_PLAN_ENTRIES_REMOVED_GETS_A_PROPOSAL_FROM_THE_FALLBACK[${key}]`,
    ok,
    detail,
    "Removing the actual face entries invokes the hair-and-neck fallback, names its basis, and still produces a loadable proposal. Distances are reported, never barred.",
  );
}

export function runProposalControls(key: string, ex: string, out: string, dir: string, say: ReturnType<typeof counter>['say']): void {
  let proposal: string;
  let proposalOk = false;
  try {
    const P = readPartSet(exampleProposalParts(ex, out, dir, key));
    const prop = propose(P, exampleJoints(ex, P), null, exampleGridRule(key), exampleCloth(ex), true, { noBust: 'synthetic fixture has no bust landmarks' });
    checkProposal(P, prop);
    const d = jsonDiffs(expectedContourProposal(ex, P), JSON.parse(serializeProposal(prop)) as unknown, () => null);
    proposalOk = d.over.length === 0;
    proposal = summarise(d);
  } catch (err) {
    proposal = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
  }
  say(
    `CH06_PROPOSE_ON_THE_BUILT_PARTS_IS_THE_TRACKED_PROPOSAL[${key}]`,
    proposalOk,
    proposal,
    "Actual proposer output from the assembled sample, compared with its explicitly regenerated snapshot.",
  );

  // Issue #265: which grid rule the tracked proposal holds, read both ways — the oracle's is the part rule's and the
  // default would move it; every other example's is the default's and the part rule would move it.
  let ruleDetail = '';
  let ruleOk = false;
  try {
    const P = readPartSet(exampleProposalParts(ex, out, dir, key));
    const tracked = serializeProposal(expectedContourProposal(ex, P));
    const cloth = exampleCloth(ex);
    const joints = exampleJoints(ex, P);
    const asFig = serializeProposal(propose(P, joints, null, DEFAULT_GRID_RULE, cloth, true, { noBust: 'synthetic fixture has no bust landmarks' })) === tracked;
    const asPart = serializeProposal(propose(P, joints, null, 'part', cloth, true, { noBust: 'synthetic fixture has no bust landmarks' })) === tracked;
    const partTracked = JSON.stringify(readJsonAt(join(ex, 'expected', 'proposal.part.json')));
    const actualPart = JSON.stringify(JSON.parse(serializeProposal(propose(P, joints, null, 'part', cloth, true, { noBust: 'synthetic fixture has no bust landmarks' }))));
    ruleOk = asFig && !asPart && partTracked === actualPart;
    ruleDetail = `figure golden ${asFig}; wrong-rule defect ${asPart}; independent part-rule golden ${partTracked === actualPart}`;
  } catch (err) {
    ruleDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
  }
  say(
    `CH17_THE_ORACLE_PROPOSALS_HOLD_THE_PART_GRID_RULE_AND_EVERY_OTHER_THE_FIGURE_SPACING[${key}]`,
    ruleOk,
    ruleDetail,
    "Both figure and part spacing have explicit original-sample goldens. Substituting the other rule must differ.",
  );

  // Issue #372: an example whose config declares a cloth recipe (wind) tracks the proposal `propose --cloth` writes.
  // CH06 and CH17 propose with the recipe; this reads the other side — the same parts proposed without it are not
  // the tracked file and write no constraints — so a control that silently dropped the recipe could not pass CH06.
  const clothOf = exampleCloth(ex);
  if (key === 'cloth' && clothOf !== null) {
    let clothDetail = '';
    let clothOk = false;
    try {
      const P = readPartSet(exampleProposalParts(ex, out, dir, key));
      const tracked = serializeProposal(expectedContourProposal(ex, P));
      const joints = exampleJoints(ex, P);
      const withRecipe = propose(P, joints, null, exampleGridRule(key), clothOf, true, { noBust: 'synthetic fixture has no bust landmarks' });
      const without = propose(P, joints, null, exampleGridRule(key), undefined, true, { noBust: 'synthetic fixture has no bust landmarks' });
      const cfgCons = ((readJsonAt(join(ex, 'config.json')) as { constraints?: unknown[] }).constraints ?? []).length;
      const recipeCons = (withRecipe.constraints ?? []).length;
      clothOk = serializeProposal(withRecipe) === tracked && serializeProposal(without) !== tracked && without.constraints === undefined && recipeCons > 0 && recipeCons === cfgCons;
      clothDetail = `cloth recipe on ${Object.keys(clothOf).join(', ')}: with it the proposal ${serializeProposal(withRecipe) === tracked ? 'IS' : 'is not'} the tracked file (${recipeCons} constraint(s); the config holds ${cfgCons}); planted, the recipe left out: ${serializeProposal(without) === tracked ? 'IS the tracked file' : 'not the tracked file'}, constraints ${without.constraints === undefined ? 'absent' : `${without.constraints.length} written`}`;
    } catch (err) {
      clothDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(
      `CH18_A_CLOTH_EXAMPLE_TRACKS_THE_RECIPE_S_PROPOSAL_AND_ITS_CONSTRAINTS_AND_WITHOUT_THE_RECIPE_IT_IS_NOT[${key}]`,
      clothOk,
      clothDetail,
      "The actual recipe proposal retains its constraints; the same sample without its recipe is the named negative.",
    );
  }

  runFacelessExample(key, ex, out, dir, say);
  runExampleDiagnostics(key, ex, out, say, dir);
}
