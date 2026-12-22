import { checkRowFaults } from '../../tools/check_row_scope.ts';
import { validationRebuildProbe } from '../../fixtures/validation_rebuild.ts';
import { validationHoleProbe } from '../../fixtures/validation_hole.ts';
import { validationInput, validationScope, VALIDATION_VARIANTS } from '../../fixtures/validation_cache.ts';
import { COINCIDE_LINE, type SupportReport } from '../../src/coincide.ts';
import { measureBoundaryColour } from '../../src/boundarycolour.ts';
import { counter, section } from '../support.ts';
import { firstKeyOutOfOrder, keyOrderDigest, machineClass } from '../../tools/expected_form.ts';
import { builtPartsOverPixels } from '../../tools/png_identity.ts';
import { argvPathFromOut } from '../../src/runstamp.ts';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { clothLines, RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import {
  attachmentPoses, boneTrackOf, CLOTH_LINE, clothChains, type ClothLine, clothRow, DEFAULT_PACK_MODE,
  GEOMETRY_FILE, IDLE_MAX_PX, JUDGEMENT_LINES, measuredRules, MOTION_SEAM_LINE, type MotionSeamLine,
  packedBuildArgs, parsePackLines, readFrameSet, readGeometry, readMotionSeamBackground, motionSeamRequired,
  rigcRunnerAt, officialRenderer, TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, TIP_INSTRUMENT, withoutPhysics,
} from '../../src/check.ts';
import { halfTravels } from '../../src/instruments.ts';
import { readRequirements, placedArt } from '../../src/requirements.ts';
import { CONTROL_SUFFIX, IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { loadClothConfig, parseConfig, type SkeletonSections } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { PartsError, type Problem } from '../../src/errors.ts';
import { PAINTING_IN_RIG_FILE, type PartRecord, type PartsFile, readParts } from '../../src/parts.ts';
import { encodePngBytes, readPng } from '../../src/raster/index.ts';
import { configRoles } from '../../src/structure.ts';
import { checkProposal, expand, lint, PartSet, type Proposal, propose, proposeWithBasis, serializeProposal, DEFAULT_GRID_RULE, type GridRule } from '../../src/propose.ts';
import { basisFile, basisLine, checkBasis, coverageLines } from '../../src/diagnostics.ts';
import { choosePerson, loadKeypoints, type RigJoints, toRigJoints } from '../../src/keypoints.ts';
import { flattenRig, HEAD_UP_BONE, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { IMAGE_SEP, PLATE, SCENE_REPORT_FILE, unprefixedNames } from '../../src/scene.ts';
import { sceneText, writeFlatPlate } from '../../fixtures/scene.ts';
import { pyRound } from '../../src/round.ts';
import {
  ACTIVE_VALIDATION_FEATURES,
  FLAT_FORM_RENDER_CEILING,
  ROOT,
  boneAt,
  checkBuildMatchesModel,
  checkLegacyProjection,
  checkOutcomeFaults,
  codes,
  compiledSlots,
  enterSampleProducerContext,
  expectedContourProposal,
  firstLineDiff,
  flatFormLine,
  flatFormRender,
  isDriveRecord,
  lastLines,
  leaveSampleProducerContext,
  lineStatus,
  quietSay,
  readJsonAt,
  readJsonFile,
  readPartSet,
  refusals,
  runCli,
  runValidationFeatureUnit,
  sampleAutoDepthBytes,
  sampleBuild,
  sampleScratchConfig,
  sampleView,
  sceneBarLines,
  sceneUnrenamed,
  spawnRigc,
  splitPart,
  suiteRigc,
  temp,
  validationHole,
  wrapDegrees,
} from '../../selftest.ts';

/**
 * Two rig specs that share a motion spec and an images directory, each built
 * as `check` builds it (the packed rig-play build) and rendered by the
 * installed rigc — the setup pose (a throwaway `still` animation keying the
 * root by 0) and every idle frame at `IDLE_FPS`, `IDLE_MAX_PX` — and compared
 * frame for frame. A string is the reason nothing was compared.
 *
 * Both forms are compared with every physics constraint left out
 * (`withoutPhysics`, the loop bar's own door; issue #224). What the two forms
 * must share is the keyed pose, and a spring is not part of it: a `rotate`
 * drive steps off a bone's tip, and the flat form keeps no bone length, so
 * rigc's gate refuses that drive there by name (`A23_PHYSICS_CONSTRAINT_EFFECTIVE`,
 * "whose length is 0"), and where it is accepted it reads each bone's own
 * frame, which the two forms do not share.
 */
/**
 * A motion.json without the blink's `eyes` `scaley` track (issue #239): the face bones are turned to the eye line,
 * so the squash runs across it, and the flat form — every bone unturned — squashes across the page instead. What
 * the two forms must still draw alike is everything else.
 */
export function withoutEyeSquash(motion: unknown): unknown {
  const m = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, { tracks: Array<{ group?: string; property: string }> }> };
  for (const a of Object.values(m.animations)) a.tracks = a.tracks.filter((t) => !(t.group === 'eyes' && t.property === 'scaley'));
  return m;
}

// ---------------------------------------------------------------------------
// chain: build on every fetched public example, against its expected/
// ---------------------------------------------------------------------------

/**
 * Where two parsed JSON values differ, as `path: expected X, built Y` lines.
 * `tolerance(path)` may allow a numeric difference at a path: an absolute
 * band, or a number of decimals both sides are rounded to. A difference inside
 * its tolerance is reported in `within`, so a pass says what it forgave.
 */
interface Tolerance {
  abs?: number;
  decimals?: number;
}

function jsonDiffs(expected: unknown, built: unknown, tolerance: (path: string) => Tolerance | null, path = ''): { over: string[]; within: string[] } {
  const over: string[] = [];
  const within: string[] = [];
  const show = (v: unknown): string => (v === undefined ? 'absent' : JSON.stringify(v));
  const walk = (a: unknown, b: unknown, at: string): void => {
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) over.push(`${at}: expected ${a.length} item(s), built ${b.length}`);
      for (let i = 0; i < Math.min(a.length, b.length); i++) walk(a[i], b[i], `${at}[${i}]`);
      return;
    }
    if (typeof a === 'object' && a !== null && !Array.isArray(a) && typeof b === 'object' && b !== null && !Array.isArray(b)) {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      for (const k of ka) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], at === '' ? k : `${at}.${k}`);
      for (const k of kb) if (!ka.includes(k)) over.push(`${at === '' ? k : `${at}.${k}`}: expected absent, built ${show((b as Record<string, unknown>)[k])}`);
      return;
    }
    if (a === b) return;
    const tol = typeof a === 'number' && typeof b === 'number' ? tolerance(at) : null;
    if (tol !== null && typeof a === 'number' && typeof b === 'number') {
      const inside = tol.decimals !== undefined ? a.toFixed(tol.decimals) === b.toFixed(tol.decimals) : Math.abs(a - b) <= (tol.abs ?? 0) + 1e-12;
      if (inside) {
        within.push(`${at} ${a} vs ${b}`);
        return;
      }
    }
    over.push(`${at}: expected ${show(a)}, built ${show(b)}`);
  };
  walk(expected, built, path);
  return { over, within };
}

/**
 * The tolerances, each one measured and each one narrow:
 *
 * - parts.json — every count exact except `seam_override_px`, ±1. The assemble
 *   oracle (the ten reference characters, 2,282 of 2,288 fields exact) traced
 *   every one of its six misses to one cause: cv2 accumulates `warpAffine` in
 *   float32 and `src/raster/warp.ts` in float64, so an alpha the reference
 *   truncates to 254 is 255 here, and that pixel's composite difference lands
 *   on the seam limit's other side. On the two public examples it is one field:
 *   demo's `sleeves`, 4616 expected and 4615 built. `visible_px`,
 *   `occluded_px` and `visible_not_projected_px` have no reference value: the
 *   expected ones are this port's default build's, inserted beside the
 *   reference's fields, and are held exactly like the rest.
 * - motion.json — key times `t` to 6 decimals: the reference's blink times
 *   carried float64 sums (2.3699999999999997) that this port writes rounded
 *   (2.37). Since issue #32 lengthened the blink's hold the expected files are
 *   this port's own `build` output, which writes no such sum; the band stays
 *   because it is still the precision the rig stage writes times to.
 * - check.json — `seam_mean` ±0.005, every other field exact, the judgement
 *   lines included. Until issue #11 the file was the reference's, and the seam
 *   was measured on the parts this chain assembled, which are the reference's
 *   to within one level on a few pixels (above), so the mean moved in the third
 *   place: reference 0.209 vs 0.207 on sample, 0.328 vs 0.326 on demo. The
 *   reference has no judgement lines, so the file is now regenerated by this
 *   port's `build` and carries its own seam mean; the band stays, because it is
 *   the size of that measured parts difference. The check oracle itself is
 *   exact (0 difference) when handed the reference's own parts. A still slot's
 *   displacement in `STILL_REGIONS_DARK` (issue #123) is the arithmetic's own
 *   rounding wherever it is under its half's `tolerance_rig_px`, so it may differ
 *   by up to that tolerance — read off the expected file — and no further.
 */
function chainTolerance(file: string, expected?: unknown): (path: string) => Tolerance | null {
  if (file === 'parts.json') return (p) => (/^parts\[\d+\]\.seam_override_px$/.test(p) ? { abs: 1 } : null);
  if (file === 'motion.json') return (p) => (/\.t$/.test(p) ? { decimals: 6 } : null);
  if (file === 'check.json') {
    // A still slot's displacement under its half's tolerance is the arithmetic's rounding (issue #123); another
    // platform's libm may round the bones' trigonometry differently, so it may differ by up to that tolerance.
    const still = (expected as { STILL_REGIONS_DARK?: Record<string, { tolerance_rig_px?: number }> } | undefined)?.STILL_REGIONS_DARK;
    return (p) => {
      if (p === 'seam_mean') return { abs: 0.005 };
      const m = /^STILL_REGIONS_DARK\.(face|feet)\.(?:still_slots\[\d+\]\.)?(?:max|rms)_rig_px$/.exec(p);
      const tol = m === null ? undefined : still?.[m[1]]?.tolerance_rig_px;
      return tol === undefined ? null : { abs: tol };
    };
  }
  return () => null;
}

/**
 * The built parts.json against its expected one, field by field. `painting_in_rig.sha256` is held to the pixels of
 * the painting each manifest names (issue #1740): the two files' hashes part on a runtime's zlib alone. `plant`
 * stands in for the built manifest and painting, for CH07.
 */
function partsDiffs(exp: string, out: string, plant?: { json: string; painting: Uint8Array }): { over: string[]; within: string[] } {
  const side = (dir: string) => ({ json: readFileSync(join(dir, 'parts.json'), 'utf8'), painting: new Uint8Array(readFileSync(join(dir, PAINTING_IN_RIG_FILE))) });
  const expected = side(exp);
  return jsonDiffs(JSON.parse(expected.json), JSON.parse(builtPartsOverPixels(expected, plant ?? side(out))), chainTolerance('parts.json'));
}

/** parts.json's records are named by part in a diff, not by index alone. */
function namedPartsPath(parts: PartsFile, line: string): string {
  return line.replace(/^parts\[(\d+)\]/, (m, i: string) => `${m} ${parts.parts[Number(i)]?.name ?? '?'}`);
}

function summarise(d: { over: string[]; within: string[] }, limit = 3): string {
  const over = d.over.length === 0 ? 'no difference over tolerance' : `${d.over.length} over tolerance: ${d.over.slice(0, limit).join('; ')}${d.over.length > limit ? '; …' : ''}`;
  return `${over}${d.within.length > 0 ? `; ${d.within.length} within: ${d.within.slice(0, limit).join('; ')}${d.within.length > limit ? '; …' : ''}` : ''}`;
}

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

/** The worked environment schedule AUTHORING quotes (issue #502), beside wind's config. */
const BREEZE_FILE = 'breeze.json';

/**
 * Issue #502's fact on a built rig: the bones the idle keys (a bone track, or a group track's members), whether one of
 * them is `hip` or a bone above it, and the chains no keyed bone drives — no keyed bone at or above the leaf. The
 * block is held to it: a chain settles exactly when it is undriven, and the status is WARN exactly when one is.
 */
function idleDriveFacts(rig: Record<string, unknown>, motion: Record<string, unknown>, block: ClothLine): { undriven: string[]; problems: string[] } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isDriveRecord);
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const anims = isDriveRecord(motion.animations) ? motion.animations : {};
  const idle = isDriveRecord(anims.idle) ? anims.idle : {};
  const groups = isDriveRecord(motion.groups) ? motion.groups : {};
  const keyed = new Set<string>();
  for (const t of Array.isArray(idle.tracks) ? idle.tracks.filter(isDriveRecord) : []) {
    if (typeof t.bone === 'string') keyed.add(t.bone);
    else if (typeof t.group === 'string' && Array.isArray(groups[t.group])) for (const m of groups[t.group] as unknown[]) if (typeof m === 'string') keyed.add(m);
  }
  const upFrom = (b: string): string[] => {
    const out: string[] = [];
    for (let p: string | null = b; p !== null && !out.includes(p); p = parent.get(p) ?? null) out.push(p);
    return out;
  };
  const problems: string[] = [];
  const hipKeys = upFrom('hip').filter((b) => keyed.has(b));
  if (!parent.has('hip')) problems.push('the rig has no bone "hip"');
  if (hipKeys.length > 0) problems.push(`the idle keys ${hipKeys.map((b) => `"${b}"`).join(', ')}, at or above "hip"`);
  const undriven = block.rows.filter((row) => !upFrom(row.tip).some((b) => keyed.has(b))).map((row) => row.tip);
  for (const row of block.rows) {
    const free = undriven.includes(row.tip);
    if (free !== (row.settles_at !== null)) problems.push(`chain "${row.tip}" ${free ? 'has no idle-keyed bone at or above it' : 'hangs under an idle-keyed bone'} and ${row.settles_at === null ? 'does not settle' : `settles at ${String(row.settles_at)} s`}`);
  }
  const status = undriven.length > 0 ? 'WARN' : 'CLEAR';
  if (block.status !== status) problems.push(`status ${block.status}; ${status} is what ${undriven.length} undriven chain(s) print`);
  return { undriven, problems };
}

/** A copy of `motion` whose idle also turns `hip` (issue #502's plant): a rotate track of two keys. */
function withIdleHipKey(motion: Record<string, unknown>): Record<string, unknown> {
  const anims = isDriveRecord(motion.animations) ? motion.animations : {};
  const idle = isDriveRecord(anims.idle) ? anims.idle : {};
  const tracks = Array.isArray(idle.tracks) ? idle.tracks : [];
  return { ...motion, animations: { ...anims, idle: { ...idle, tracks: [...tracks, { bone: 'hip', property: 'rotate', keys: [{ time: 0, value: 0 }, { time: 0.5, value: 0.2 }] }] } } };
}

function sampleJudgementsPass(check: Record<string, unknown>, log: string): boolean {
  return JUDGEMENT_LINES.every(name => lineStatus(check, name) === 'PASS') && JUDGEMENT_LINES.every(name => log.includes(`[check]   ${name}: PASS — `));
}
function sampleBlinkHeld(fig: { closed?: string[]; idle_frames_closed?: number[]; hole_px?: number } | undefined): boolean {
  const shown = fig?.idle_frames_closed ?? [];
  const windows = (fig?.closed ?? []).map(line => /from ([\d.]+)s to ([\d.]+)s$/.exec(line)).map(match => match === null ? null : [Number(match[1]), Number(match[2])] as const);
  return shown.length > 0 && windows.length > 0 && windows.every(window => window !== null && shown.every(frame => frame / IDLE_FPS >= window[0] - 1e-9 && frame / IDLE_FPS <= window[1] + 1e-9)) && fig?.hole_px === 0;
}

function sampleSupportCoverage(support: SupportReport | undefined): boolean {
  const names = new Set(support?.pairs.flatMap(pair => [pair.back, pair.front]) ?? []);
  return support !== undefined && support.coverage.total === names.size * (names.size - 1) / 2 &&
    support.pairs.length === support.coverage.total && support.coverage.measured === 0 &&
    new Set(support.pairs.map(pair => JSON.stringify([pair.back, pair.front]))).size === support.coverage.total &&
    support.pairs.every(pair => pair.status === 'unavailable' && pair.boundary_length_px === null && typeof pair.reason === 'string');
}

/**
 * CH04's whole-file comparison of a validation variant's check.json (issue #1439): every key, in the
 * writer's order, under the chain tolerances. `build.model_sha256` is excluded by name: the model file's
 * path is part of what it hashes, and CH1372's model match holds it to the model file beside the report.
 * `pose_sha256` and the last place of `bounds` are exact on Linux, where the expected files are written;
 * on another platform a difference there is reported as machine class and not failed.
 */
export function chainCheckWholeFile(expectedText: string, currentText: string, platform: string): { over: string[]; within: string[]; machine: string[] } {
  const expected = JSON.parse(expectedText) as Record<string, unknown>;
  const current = JSON.parse(currentText) as Record<string, unknown>;
  const withoutModel = (v: Record<string, unknown>): Record<string, unknown> => {
    const out = { ...v };
    const build = out.build;
    if (build !== null && typeof build === 'object' && !Array.isArray(build)) {
      const { model_sha256: _model, ...rest } = build as Record<string, unknown>;
      out.build = rest;
    }
    const req = out.requirements;
    if (req !== null && typeof req === 'object' && !Array.isArray(req)) {
      const file = (req as Record<string, unknown>).file;
      if (file !== null && typeof file === 'object' && !Array.isArray(file)) {
        out.requirements = { ...(req as Record<string, unknown>), file: { ...(file as Record<string, unknown>), path: '<from check out>' } };
      }
    }
    return out;
  };
  const diffs = jsonDiffs(withoutModel(expected), withoutModel(current), chainTolerance('check.json', expected));
  const machine: string[] = [];
  const over = diffs.over.filter((line) => {
    const m = /^(\S+): expected (.*), built (.*)$/.exec(line);
    if (platform === 'linux' || m === null) return true;
    const value = (text: string): unknown => { try { return JSON.parse(text) as unknown; } catch { return text; } };
    if (!machineClass(m[1], value(m[2]), value(m[3]))) return true;
    machine.push(`${m[1]} differs by machine class: held to Linux`);
    return false;
  });
  const orderE = keyOrderDigest(JSON.stringify(withoutModel(expected))), orderC = keyOrderDigest(JSON.stringify(withoutModel(current)));
  if (orderE !== orderC) over.push(`key order: ${firstKeyOutOfOrder(JSON.stringify(expected), JSON.stringify(current)) ?? 'differs'} is out of the writer's order`);
  return { over, within: diffs.within, machine };
}

function chainCheckGoldenCase(ex: string, out: string, key: string, say: ReturnType<typeof counter>['say']) {
      const exp = join(ex, 'expected');
      const expectedText = readFileSync(join(exp, 'check.json'), 'utf8');
      const currentText = readFileSync(join(out, 'check', 'check.json'), 'utf8');
      const current = JSON.parse(currentText) as Record<string, unknown>;
      const report = current[COINCIDE_LINE];
      const rowFaults1089 = checkRowFaults(current);
      const check = chainCheckWholeFile(expectedText, currentText, process.platform);
      const outcomeFaults = checkOutcomeFaults(current);
      const modelMatch = checkBuildMatchesModel(join(out, 'check', 'check.json'), join(out, 'check', 'build', 'skeleton.model.json'));
      const reqFileRec = ((current.requirements as Record<string, unknown> | undefined)?.file ?? null) as { path?: unknown; sha256?: unknown } | null;
      const valInputDir = validationInput(ROOT);
      const wantReqPath = valInputDir === null ? null : argvPathFromOut(join(valInputDir, 'requirements.json'), join(out, 'check'), ROOT);
      const resolvedReq = reqFileRec !== null && typeof reqFileRec.path === 'string' ? resolve(join(out, 'check'), reqFileRec.path) : '';
      const reqMatch = reqFileRec === null || (
        reqFileRec.path === wantReqPath &&
        existsSync(resolvedReq) &&
        createHash('sha256').update(readFileSync(resolvedReq)).digest('hex') === reqFileRec.sha256
      );
      const support = report as SupportReport | undefined;
      const droppedPair = support === undefined ? undefined : { ...support, pairs: support.pairs.slice(1) };
      say(`CH943_SUPPORT_COVERAGE_IS_EXPLICIT[${key}]`, sampleSupportCoverage(support) && !sampleSupportCoverage(droppedPair),
        JSON.stringify({ coverage: support?.coverage, droppedPairRefused: !sampleSupportCoverage(droppedPair) }), 'every unavailable pair explicit; deleting one actual pair fails the same coverage predicate');
      say(
        `CH04_CHECK_JSON_IS_THE_EXPECTED_WHOLE_FILE[${key}]`,
        check.over.length === 0 && rowFaults1089.length === 0,
        `${summarise(check)}${check.machine.length > 0 ? `; ${check.machine.length} machine-class field(s) held to Linux: ${check.machine.join('; ')}` : ''}; build.model_sha256 excluded (CH1372 holds it to the model file); row metadata: ${rowFaults1089.join('; ') || 'complete'}`,
        'issue #1439: the whole report, spec, bar_outcomes and build included, in the writer\'s key order, under the existing tolerances; no legacy projection.',
      );
      if (key === 'standard') {
        // Planted: the expected file's spec and one bar outcome changed; the legacy projection used to drop both.
        const planted = JSON.parse(expectedText) as Record<string, unknown>;
        const outcomes = planted.bar_outcomes as Record<string, unknown> | undefined;
        const bar = outcomes === undefined ? undefined : Object.keys(outcomes)[0];
        const specPlant = chainCheckWholeFile(JSON.stringify({ ...planted, spec: 'rig-parts-check/0' }, null, 2), currentText, process.platform);
        const barPlant = bar === undefined || outcomes === undefined ? null
          : chainCheckWholeFile(JSON.stringify({ ...planted, bar_outcomes: { ...outcomes, [bar]: 'PLANTED' } }, null, 2), currentText, process.platform);
        const legacyHid = jsonDiffs(checkLegacyProjection({ ...planted, spec: 'rig-parts-check/0' }), checkLegacyProjection(current), chainTolerance('check.json', planted)).over.length === 0;
        say('CH1439_A_CHANGED_SPEC_OR_BAR_OUTCOME_IN_THE_EXPECTED_FILE_FAILS_CH04',
          check.over.length === 0 && specPlant.over.some((l) => l.startsWith('spec: ')) && barPlant !== null && barPlant.over.some((l) => l.startsWith(`bar_outcomes.${bar ?? ''}: `)),
          JSON.stringify({ spec: specPlant.over, bar: barPlant?.over ?? 'no bar_outcomes in the expected file', legacyProjectionHidSpec: legacyHid }),
          'issue #1439: CH04 compares the whole file, so the versioned outcome fields the legacy projection stripped are held to the snapshot.');
      }
      say(`CH1372_COMPLETED_CHAIN_REPORT_HAS_THE_DECLARED_OUTCOMES[${key}]`,
        outcomeFaults.length === 0 && current.PASS === true && modelMatch && reqMatch,
        JSON.stringify({ faults: outcomeFaults, modelMatch, reqMatch, build: current.build }),
        'The outcome map is well formed, the build model digest matches the model file beside the report, and requirements.file.path resolves from check/ to the requirements file with its sha256.');

}
function chainGateGoldenCase(ex: string, out: string, key: string, partCount: number, say: ReturnType<typeof counter>['say']) {
      const exp = join(ex, 'expected');
      const gates = ['gate_spine-html.txt'].map((f) => [f, firstLineDiff(readFileSync(join(exp, f), 'utf8'), readFileSync(join(out, 'check', f), 'utf8'))] as const);
      const pack = parsePackLines(readFileSync(join(out, 'check', 'gate_spine-html.txt'), 'utf8').split('\n'));
      say(
        `CH05_THE_GATE_FILE_IS_THE_EXPECTED_LINE_BY_LINE_AND_THE_PACK_HOLDS_EVERY_PART[${key}]`,
        gates.every(([, d]) => d === null) && pack.length === 1 && pack[0].regions === partCount,
        `${gates.map(([f, d]) => `${f}: ${d ?? 'identical'}`).join('; ')}; ${pack.map((p) => p.line).join(', ') || 'no pack line'} for ${partCount} part(s)`,
        "Exact gate text and packed region accounting over this original sample.",
      );

}

export function runValidationTravelProbe(key: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
if (key === 'standard' || key === 'travel') {
  const vFig = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
  const vTip = vFig.TIP_OVER_ROOT as { status: string; instrument: string; parts: Array<{ part: string; hang_from?: string; ratio?: number | null; world_ratio?: number | null; root_rig_px?: number; tip_rig_px?: number; unmeasured?: string; unmeasured_reason?: string; travel_floor_rig_px?: number; measured_driver?: string }> };
  const row = vTip.parts.find(p => p.part === 'bottomwear');
  const rec = readParts(join(out, 'parts.json')).parts.find(p => p.name === 'bottomwear') as PartRecord;
  const stage = (readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec).skeleton;
  const art = placedArt(rec.x, rec.y, readPng(join(out, 'parts', 'bottomwear.png')));
  const maxima = key === 'standard' ? [16, 20] : [620, 660];
  const atMax = maxima.map(max => {
    const dest = join(dir, `${key}-geometry-${max}`);
    const result = spawnSync(suiteRigc(), ['render', '--candidate', join(out, 'check', 'build'), '--animation', 'idle',
      '--fps', String(IDLE_FPS), '--max', String(max), '--geometry', ...(key === 'standard' ? ['--viewport', `${stage.x - stage.width / 2},${stage.y - stage.height / 2},${stage.width * 2},${stage.height * 2}`] : []), '--out', dest], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (result.status !== 0) { console.error(`validation travel render ${key} max ${max}: ${result.stdout ?? ''}${result.stderr ?? ''}`); return null; }
    const frames = readFrameSet(dest);
    return { travel: halfTravels(art, rec, stage, attachmentPoses(join(frames.dir, GEOMETRY_FILE), frames.written).map(f => f.get('bottomwear') ?? null)),
      scale: frames.viewport.scale };
  });
  const travels = atMax.map(r => r?.travel ?? null);
  const accepts = (row: typeof vTip.parts[number] | undefined): boolean => {
  const ratios = travels.map(t => t === null || t.root === null || t.tip === null ? null : Math.round(t.tip / t.root * 1000) / 1000);
  const same = travels.every(t => t !== null) && travels[0]?.root === travels[1]?.root && travels[0]?.tip === travels[1]?.tip && ratios.every(r => r === row?.world_ratio);
  const skip = key === 'travel';
  const other = vTip.parts.find(p => p.part === 'sleeve');
  const expected = skip
    ? row?.unmeasured === "below half a rig pixel: the motion does not show on the art's own grid" &&
      row.unmeasured_reason === 'below_travel_floor' && row.travel_floor_rig_px === TIP_TRAVEL_FLOOR &&
      row.measured_driver === 'none' &&
      typeof row.ratio === 'number' && row.ratio < TIP_RATIO_FLOOR && travels.every(t => t !== null && t.root !== null && t.tip !== null && Math.max(t.root, t.tip) < TIP_TRAVEL_FLOOR) &&
      other?.unmeasured === undefined && other?.unmeasured_reason === undefined && typeof other?.ratio === 'number' && other.ratio >= TIP_RATIO_FLOOR
    : typeof row?.ratio === 'number' && row.ratio >= TIP_RATIO_FLOOR && atMax.every(r => r !== null && r.travel.tip !== null && r.travel.tip * r.scale < 0.2);
  return same && expected && vTip.status === 'PASS' && vTip.instrument === TIP_INSTRUMENT && row?.hang_from === 'hip';
  };
  const skip = key === 'travel';
  const other = vTip.parts.find(p => p.part === 'sleeve');
  say(`${skip ? 'CH906_A_PART_BELOW_HALF_A_RIG_PIXEL_SKIPS_AT_EVERY_RENDER_SIZE_WITH_IDENTICAL_GEOMETRY' : 'CH905_A_HEM_UNDER_A_FIFTH_OF_A_FRAME_PIXEL_READS_ONE_TIP_OVER_ROOT_AT_EVERY_RENDER_SIZE_AND_PASSES_BY_THE_BAR'}[${key}]`,
    accepts(row),
    `max ${maxima.join(', ')}; geometry ${JSON.stringify(travels)}; hem ${JSON.stringify(row)}; other sleeve ${JSON.stringify(other)}`,
    'the same posed geometry at two raster sizes; a below-bar link under the fixed art-grid floor is explicitly unmeasured while an independent sleeve keeps the block measured');
  const broken = row === undefined ? undefined : { ...row };
  if (broken !== undefined) {
    if (skip) delete broken.unmeasured;
    else broken.world_ratio = (broken.world_ratio ?? 0) + 1;
  }
  say(`CH944_SAMPLE_FEATURE_DEFECT_IS_NAMED[${skip ? 'CH906:missing-art-grid-reason' : 'CH905:wrong-world-ratio'}]`,
    accepts(row) && !accepts(broken), `positive ${accepts(row)}; planted row ${JSON.stringify(broken)} accepted ${accepts(broken)}`,
    'the positive and defect go through exactly the same travel/geometry predicate');
  if (skip) for (const defect of ['missing-measured-driver', 'wrong-measured-driver', 'missing-unmeasured-reason', 'wrong-unmeasured-reason'] as const) {
    const brokenDriver = row === undefined ? undefined : { ...row };
    if (brokenDriver !== undefined) {
      if (defect === 'missing-measured-driver') delete brokenDriver.measured_driver;
      else if (defect === 'wrong-measured-driver') brokenDriver.measured_driver = 'unavailable';
      else if (defect === 'missing-unmeasured-reason') delete brokenDriver.unmeasured_reason;
      else brokenDriver.unmeasured_reason = 'limb_segment';
    }
    say(`CH944_SAMPLE_FEATURE_DEFECT_IS_NAMED[CH906:${defect}]`,
      accepts(row) && !accepts(brokenDriver), `positive ${accepts(row)}; planted row ${JSON.stringify(brokenDriver)} accepted ${accepts(brokenDriver)}`,
      'the actual travel row requires measured driver none and unmeasured_reason below_travel_floor; missing or wrong values are refused by the same geometry predicate without changing numeric expectations');
  }
}

}

function sampleBoneDirections(exCfg: { bones: Array<{ chain?: string; name?: string; at?: [number, number]; points?: Array<[number, number]>; tip?: [number, number] }> }, builtRig: RigSpec, rigW: number, rigH: number, builtParts: PartsFile['parts']) {
      const turnOf = new Map<string, number>();
      // A bone that does not inherit its parent's rotation (issue #348: a limb's foot, noRotationOrReflection) is turned
      // by its own rotation alone, as rig-c's poser turns it; issue #372's wind is the first example with one.
      for (const b of builtRig.bones) turnOf.set(b.name, (b.parent === undefined || b.inherit === 'noRotationOrReflection' || b.inherit === 'onlyTranslation' ? 0 : (turnOf.get(b.parent) ?? 0)) + (b.rotation ?? 0));
      const byBuilt = new Map(builtRig.bones.map((b) => [b.name, b]));
      const links = new Set<string>();
      const offAim: string[] = [];
      for (const e of exCfg.bones) {
        if (e.chain === undefined || e.points === undefined || e.tip === undefined) continue;
        const poly = [...e.points, e.tip];
        for (let k = 0; k < e.points.length; k++) {
          const n = `${e.chain}${k}`;
          const dx = poly[k + 1][0] - rigW / 2 - (poly[k][0] - rigW / 2);
          const dy = cropToSpineY(poly[k + 1][1], rigH) - cropToSpineY(poly[k][1], rigH);
          const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
          const len = pyRound(Math.sqrt(dx * dx + dy * dy), 3);
          for (const m of [n, `${n}${CONTROL_SUFFIX}`]) {
            const b = byBuilt.get(m);
            if (b === undefined) continue;
            links.add(m);
            const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - deg));
            if (miss > 1e-5 || b.length !== len) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} length ${b.length} (the config: ${pyRound(deg, 6)}, ${len})`);
          }
        }
      }
      // Issue #239: a single bone with a tip points at it, and the face bones stand on the eye line — read here off
      // the config and the built parts.json, by the definition (both eyewhites present; the line through the config's
      // eye_r and eye_l, image-left to image-right), not off the emitter.
      const tipped = new Set<string>();
      for (const e of exCfg.bones) {
        if (e.name === undefined || e.at === undefined || e.tip === undefined) continue;
        const dx = e.tip[0] - e.at[0];
        const dy = cropToSpineY(e.tip[1], rigH) - cropToSpineY(e.at[1], rigH);
        const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        const len = pyRound(Math.sqrt(dx * dx + dy * dy), 3);
        tipped.add(e.name);
        for (const m of [e.name, `${e.name}${CONTROL_SUFFIX}`]) {
          const b = byBuilt.get(m);
          if (b === undefined) continue;
          links.add(m);
          const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - deg));
          if (miss > 1e-5 || b.length !== len) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} length ${b.length} (its tip: ${pyRound(deg, 6)}, ${len})`);
        }
      }
      const eyewhites = ['eyewhite-r', 'eyewhite-l'].filter((t) => builtParts.some((p) => p.from.endsWith(`:${t}`) && p.cut_from === undefined));
      const eyeCentres = ['eye_r', 'eye_l'].flatMap((n) => exCfg.bones.filter((e) => e.name === n && e.at !== undefined).map((e) => e.at as [number, number]));
      const [eyeA, eyeB] = [...eyeCentres].sort((a, b) => a[0] - b[0]);
      const eyeDeg = eyewhites.length === 2 && eyeCentres.length === 2 ? (Math.atan2(cropToSpineY(eyeB[1], rigH) - cropToSpineY(eyeA[1], rigH), eyeB[0] - eyeA[0]) * 180) / Math.PI : null;
      const faceBones: string[] = [];
      if (eyeDeg !== null) {
        for (const n of ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'mouth']) {
          if (tipped.has(n)) continue;
          for (const m of [n, `${n}${CONTROL_SUFFIX}`]) {
            if (!byBuilt.has(m)) continue;
            faceBones.push(m);
            links.add(m);
            const miss = Math.abs(wrapDegrees((turnOf.get(m) ?? 0) - eyeDeg));
            if (miss > 1e-5) offAim.push(`${m} turned ${pyRound(turnOf.get(m) ?? 0, 6)} (the eye line: ${pyRound(eyeDeg, 6)})`);
          }
        }
      }
      // Issue #250: head_up, under head, points along the eye line + 90 and is as long as the eye midpoint lies from
      // head's origin along that axis, read off the config's head, eye_r and eye_l.
      const headAt = exCfg.bones.find((e) => e.name === 'head')?.at;
      if (eyeDeg !== null && headAt !== undefined) {
        const up = byBuilt.get(HEAD_UP_BONE);
        links.add(HEAD_UP_BONE);
        const a = ((eyeDeg + 90) * Math.PI) / 180;
        const reach = ((eyeA[0] + eyeB[0]) / 2 - headAt[0]) * Math.cos(a) + (cropToSpineY((eyeA[1] + eyeB[1]) / 2, rigH) - cropToSpineY(headAt[1], rigH)) * Math.sin(a);
        const miss = Math.abs(wrapDegrees((turnOf.get(HEAD_UP_BONE) ?? 0) - (eyeDeg + 90)));
        if (reach <= 0 ? up !== undefined : up === undefined || up.parent !== 'head' || miss > 1e-5 || up.length !== pyRound(reach, 3)) offAim.push(`${HEAD_UP_BONE} ${up === undefined ? 'absent' : `turned ${pyRound(turnOf.get(HEAD_UP_BONE) ?? 0, 6)} length ${up.length}`} (the eye line + 90: ${pyRound(eyeDeg + 90, 6)}, ${pyRound(reach, 3)})`);
      }
      const turnedOthers = builtRig.bones.filter((b) => !links.has(b.name) && turnOf.get(b.name) !== 0).map((b) => `${b.name} ${turnOf.get(b.name)}`);
  return { links, offAim, turnedOthers, faceBones, eyeDeg, ok: links.size > 0 && offAim.length === 0 && turnedOthers.length === 0 };
}

export function runChainSuite(_corpus: string | null = null, pre = false): number | null {
  const part = splitPart('chain');
  if (part.head) section('chain: one original validation sample and its declared variants');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('chain') : null;
  const found = pre ? ['standard'] as const : VALIDATION_VARIANTS;
  const { say, bad } = counter();
  const dir = temp('chain');
  enterSampleProducerContext();
  let planted: { key: string; out: string; exp: string } | null = null;
  // The green builds by example key: the public scenes of issue #74 compose these, rather than building twice.
  const greenBuilds = new Map<string, string>();
  try {
    for (const group of (pre ? [] : ACTIVE_VALIDATION_FEATURES)) if (part.has('feature-' + group)) runValidationFeatureUnit(group, join(dir, 'feature-' + group), say);
    for (const key of found) {
      // Issue #1113 narrows #395 isolation: units in this shard may reuse a frozen,
      // digest-verified build. The closing unit requests its scene/comparator inputs
      // through that same cache. Other shards and invocations remain independent.
      const mine = part.has(key);
      if (!mine && !(part.tail && (planted === null || Object.values(PUBLIC_SCENE_FOLDERS).includes(key)))) continue;
      const build = sampleBuild(key);
      if (build === null) throw new Error('validation input disappeared during the run');
      const ex = sampleView(join(dir, 'views'), key, input);
      const exp = join(ex, 'expected');
      const out = build.out;
      const inputs = key === 'travel' ? join(input, 'inputs', 'travel') : join(input, 'inputs');
      // Issue #607: the config is typed relative to the run's directory, the repository root, so check.json's config
      // record — the path as typed and the sha256 of its bytes — is the same on every machine and expected/ holds it.
      const r = { status: 0, out: build.log };
      const tail = lastLines(r.out, 4);
      const stopped = r.out.split('\n').find((l) => l.startsWith('build: stopped at')) ?? null;
      const refusal = r.out.split('\n').filter((l) => /^\[[a-z]+\] {3}FAIL {2}/.test(l)).slice(0, 3);
      (mine ? say : quietSay)(
        `CH01_BUILD_IS_GREEN_AND_ENDS_WITH_THE_ARTIFACT[${key}]`,
        r.status === 0 && tail.length === 4 && tail[0].trim().startsWith('pack: ') && tail.slice(1).every((l) => existsSync(l.trim())),
        r.status === 0 ? `exit 0; ${tail.map((l) => l.trim().replace(`${out}/`, '')).join(' | ')}` : `exit ${r.status}; ${stopped ?? 'no stop line'}; ${refusal.join(' | ') || lastLines(r.out, 3).join(' | ')}`,
        "The actual original-sample pipeline must end green with its three existing gated artifacts.",
      );
      if (r.status !== 0) continue;
      greenBuilds.set(key, out);
      if (planted === null) planted = { key, out, exp };
      if (!mine) continue;

      if (pre) {
        chainCheckGoldenCase(ex, out, key, say);
        chainGateGoldenCase(ex, out, key, readParts(join(exp, 'parts.json')).parts.length, say);
        continue;
      }

      // Drawn alternate regions intentionally retain their pose; their original raw golden/set controls run before flat-form-only base controls.
      if (key === 'gesture') {
        say(`CH30_THE_GESTURE_CONFIG_BUILDS_GREEN[${key}]`, (readJsonAt(join(out, 'check', 'check.json')) as { PASS?: boolean }).PASS === true, `gated cached producer ${build.seconds.toFixed(3)} s`, 'the drawn gesture variant is produced by the real CLI');
        const waveFiles = ['parts.json', 'rig.json', 'motion.json', 'mesh_report.json', 'sets.json'].map(f =>
          [f, f === 'parts.json' ? partsDiffs(exp, out) : jsonDiffs(readJsonAt(join(exp, f)), readJsonAt(join(out, 'rig', f)), chainTolerance(f))] as const);
        say(`CH31_THE_GESTURE_BUILD_IS_ITS_EXPECTED_AS_PARSED_VALUES[${key}]`,
          readParts(join(out, 'parts.json')).painting_in_rig !== undefined && waveFiles.every(([, d]) => d.over.length === 0),
          waveFiles.map(([f, d]) => `${f}: ${summarise(d)}`).join(' | '), 'original synthetic set, held to explicit tracked expectations');
        const wc = runCli(['check', '--rig', join(out, 'rig'), '--parts', out, '--source', join(inputs, 'painting.png'),
          '--set', 'wave_r', '--requirements', join(input, 'requirements.json'), '--out', join(dir, 'gesture-check-set')]);
        const missingSet = runCli(['check', '--rig', join(out, 'rig'), '--parts', out, '--set', 'missing-validation-set', '--out', join(dir, 'gesture-missing-set')]);
        say(`CH32_CHECK_SET_PASSES_ON_THE_GESTURE_SET[${key}]`, wc.status === 0 && missingSet.status === 1 && missingSet.out.includes('CHECK_INPUT_PRESENT: --set missing-validation-set'),
          `exit ${wc.status}; ${wc.out.split('\n').find(l => l.trim().startsWith('seam (wave_r):')) ?? 'no seam line'}`,
          'the real check poses the declared drawn set and measures its seams');
        continue;
      }

      const autoTurnBytes = sampleAutoDepthBytes(build, join(dir, `${key}-refusal`));
      say(`CH844_AUTO_DEPTH_REFUSAL_KEEPS_PUBLIC_EXAMPLE_BYTES[${key}]`, autoTurnBytes.ok, autoTurnBytes.detail,
        'a real auto-surface refusal leaves every output byte unchanged; a whitespace defect is detected and restored on a private copy');

      const expParts = readParts(join(exp, 'parts.json'));
      const parts = partsDiffs(exp, out);
      const named = { over: parts.over.map((l) => namedPartsPath(expParts, l)), within: parts.within.map((l) => namedPartsPath(expParts, l)) };
      say(
        `CH02_PARTS_JSON_IS_THE_EXPECTED_FIELD_BY_FIELD[${key}]`,
        parts.over.length === 0,
        `${expParts.parts.length} part(s): ${summarise(named)}`,
        "Field-by-field port regression snapshot; existing numeric tolerances remain unchanged. This is not reference-implementation parity.",
      );

      // Since issue #73 a chain link is turned along its chain; the reference wrote every bone unturned, so its
      // rig.json is compared with the built one's flat form — every offset carried out of its turned frame.
      const builtRig = readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec;
      const rigFiles = ['rig.json', 'motion.json', 'mesh_report.json'].map((f) => [f, jsonDiffs(f === 'rig.json' ? flattenRig(readJsonAt(join(exp, f)) as RigSpec) : readJsonAt(join(exp, f)), f === 'rig.json' ? flattenRig(builtRig) : readJsonAt(join(out, 'rig', f)), chainTolerance(f))] as const);
      say(
        `CH03_RIG_MOTION_AND_MESH_REPORT_ARE_THE_EXPECTED_AS_PARSED_VALUES[${key}]`,
        rigFiles.every(([, d]) => d.over.length === 0),
        rigFiles.map(([f, d]) => `${f}${f === 'rig.json' ? ' (flattenRig of the built one)' : ''}: ${summarise(d)}`).join(' | '),
        "The actual sample rig, motion and mesh report retain their explicit port snapshots; both rig forms pass through the same flattening transform.",
      );

      // Issue #942: the boundary colour-step bar's public positive control. An example that declares boundary_colour
      // in its tracked requirements.json (read here, not named by config.requirements, so check.json keeps its bytes)
      // is measured on this green build's gated candidate and must pass under its own declared allowance.
      const boundaryAt = join(ex, 'requirements.json');
      const boundaryDecl = existsSync(boundaryAt) ? readRequirements(boundaryAt).boundary_colour : undefined;
      if (boundaryDecl !== undefined) {
        let bOk = false;
        let bDetail = '';
        try {
          const builtRigJson = readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>;
          const problems942: Problem[] = [];
          const b = measureBoundaryColour(officialRenderer(), { build: join(out, 'check', 'build'), stage: builtRigJson.skeleton as { x: number; y: number; width: number; height: number }, parts: readParts(join(out, 'parts.json')), partsDir: join(out, 'parts'), imagesDir: join(out, 'rig', 'images'), rig: builtRigJson, fps: IDLE_FPS }, boundaryDecl, problems942);
          bOk = b.status === 'PASS' && b.unmeasured.length === 0 && problems942.length === 0 && b.boundary_pairs > 0 && b.frames > 1;
          bDetail = `${b.status}: ${b.boundary_pairs} boundary pair reading(s) over ${b.frames} frame(s), worst excess ${b.worst === null ? 'none' : `${b.worst.excess} (${b.worst.parts.join('|')}, ${b.worst.frame})`}, declared max_step_excess ${boundaryDecl.max_step_excess}${problems942.length === 0 ? '' : `; ${problems942.map((p) => `${p.code} ${p.object}`).slice(0, 3).join(' | ')}`}`;
        } catch (err) {
          bDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
        }
        say(`CH942_BOUNDARY_COLOUR_PASSES_UNDER_THE_DECLARED_ALLOWANCE[${key}]`, bOk, bDetail,
          "The actual gated candidate passes the declared boundary allowance. An independent wrong-reference RGB copy is rejected in CH945.");
      }

      // Issue #670: the wind example's gesture set — a drawn-only subset set on its right arm, its forearm on a
      // front slot (#664) — lives in a second config beside config.json, so config.json and expected/ keep their bytes.
      // It is held to expected-wave/ as built (its set regions are drawn turned, which the flat form refuses), and
      // check --set passes on it.

      const exCfg = readJsonAt(join(ex, 'config.json')) as { bones: Array<{ chain?: string; name?: string; at?: [number, number]; points?: Array<[number, number]>; tip?: [number, number] }> };
      const rigH = expParts.rig_size[1];
      const rigW = expParts.rig_size[0];
      const direction = sampleBoneDirections(exCfg, builtRig, rigW, rigH, readParts(join(out, 'parts.json')).parts);
      const { links, offAim, turnedOthers, faceBones, eyeDeg } = direction;
      const wrongDirection = structuredClone(builtRig);
      const wrongBone = wrongDirection.bones.find(bone => links.has(bone.name));
      if (wrongBone === undefined) throw new Error('direction defect has no aimed sample bone');
      wrongBone.rotation = (wrongBone.rotation ?? 0) + 1;
      const directionDefect = sampleBoneDirections(exCfg, wrongDirection, rigW, rigH, readParts(join(out, 'parts.json')).parts);
      say(
        `CH11_EVERY_LINK_AND_TIPPED_BONE_POINTS_AT_ITS_END_THE_FACE_BONES_ON_THE_EYE_LINE_AND_NO_OTHER_BONE_TURNED[${key}]`,
        direction.ok && !directionDefect.ok,
        `${links.size} chain link(s), tipped bone(s), face bone(s) and their controls (face: ${faceBones.length === 0 ? 'none' : `${faceBones.join(', ')} on ${pyRound(eyeDeg as number, 6)} degrees`}): ${offAim.length === 0 ? 'every world turn within 1e-5 degrees of the config\'s direction or the eye line, and every length the config\'s to 3 places' : offAim.slice(0, 3).join('; ')}; other bones turned: ${turnedOthers.length === 0 ? 'none' : turnedOthers.slice(0, 3).join(', ')}`,
        "Bone directions and lengths are derived from the config and the actual assembled eyes. A one-degree defect fails the same predicate.",
      );

      const flatRender = flatFormRender(join(dir, `${key}-flat-form`), builtRig, flattenRig(builtRig), withoutEyeSquash(readJsonAt(join(out, 'rig', 'motion.json'))), join(out, 'rig', 'images'));
      if (key === 'standard') {
        const displaced = flattenRig(builtRig);
        const eye = displaced.bones.find(bone => bone.name === 'eye_r');
        if (eye === undefined) throw new Error('flat-form defect has no eye bone');
        eye.x = (eye.x ?? 0) + 2;
        const wrong = flatFormRender(join(dir, 'wrong-flat-form'), builtRig, displaced, withoutEyeSquash(readJsonAt(join(out, 'rig', 'motion.json'))), join(out, 'rig', 'images'));
        say('CH946_SAMPLE_FLAT_RENDER_DEFECT[CH12]', typeof flatRender !== 'string' && flatRender.max <= FLAT_FORM_RENDER_CEILING && typeof wrong !== 'string' && wrong.max > FLAT_FORM_RENDER_CEILING,
          `positive ${flatFormLine(flatRender)}; +1 root pixel defect ${flatFormLine(wrong)}`, 'same real renderer and unchanged pixel ceiling, independent model copy');
      }
      say(
        `CH12_THE_BUILD_RENDERS_AS_ITS_FLAT_FORM_WITHIN_THE_MEASURED_CEILING[${key}]`,
        typeof flatRender !== 'string' && flatRender.max <= FLAT_FORM_RENDER_CEILING,
        flatFormLine(flatRender),
        "Both forms use the real renderer, with physics and eye-axis squash omitted identically. The existing pixel ceiling is unchanged; CH946 plants a displaced eye.",
      );

      chainCheckGoldenCase(ex, out, key, say);

      // Issue #501: the cloth reading on real art — the console's lines are check.json's block as printed, with figures.
      const clothBlock = (readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>)[CLOTH_LINE] as ClothLine | undefined;
      const clothPrinted = r.out
        .split('\n')
        .map((l) => l.replace(/^\[check\] /, '').trim())
        .filter((l) => l.startsWith(`${CLOTH_LINE}:`) || l.startsWith('WARN chain '));
      const hasPhysics = withoutPhysics(readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>, readJsonAt(join(out, 'rig', 'motion.json')) as Record<string, unknown>) !== null;
      say(
        `CH19_CLOTH_SETTLES_PRINTS_ITS_BLOCK_WITH_REAL_FIGURES_OR_A_SKIP_NAMING_WHY[${key}]`,
        hasPhysics
          ? clothBlock !== undefined &&
              clothBlock.status !== 'SKIP' &&
              clothBlock.rows.length > 0 &&
              clothBlock.rows.every((row) => Number.isFinite(row.max_rig_px_per_s) && Number.isFinite(row.min_rig_px_per_s) && row.min_rig_px_per_s >= 0 && row.max_rig_px_per_s >= row.min_rig_px_per_s) &&
              JSON.stringify(clothPrinted) === JSON.stringify(clothLines(clothBlock)) && JSON.stringify([...clothPrinted.slice(0, -1), 'corrupted sample cloth line']) !== JSON.stringify(clothLines(clothBlock))
          : clothBlock === undefined && clothPrinted.length === 1 && clothPrinted[0].startsWith(`${CLOTH_LINE}: SKIP — the rig declares no physics constraint`),
        clothBlock === undefined
          ? `no physics constraint: ${clothPrinted.join(' | ')}`
          : `${clothBlock.status}, ${clothBlock.warnings} of ${clothBlock.rows.length} chain(s) settle on the ${clothBlock.duration} s idle${clothBlock.warnings === 0 ? '' : `: ${clothBlock.rows.filter((row) => row.settles_at !== null).map((row) => `${row.tip} at ${String(row.settles_at)} s`).join(', ')}`}; slowest tip that does not settle ${Math.min(...clothBlock.rows.filter((row) => row.settles_at === null).map((row) => row.min_rig_px_per_s))} rig px/s; printed ${clothPrinted.length} line(s)${JSON.stringify(clothPrinted) === JSON.stringify(clothLines(clothBlock)) ? ', the block as printed' : ', DIFFERENT from the block'}`,
        "The actual physics block and its printed figures must agree exactly; no-physics must print its named SKIP. CLEAR and WARN are not PASS aliases.",
      );

      // Issue #502, decided (b): the drafted idle keys no hip, so a chain no idle key drives comes to rest, and the line
      // says so rather than staying silent. Read off the build's own rig.json and motion.json, with two plants on the
      // same data: a hip key put into the idle, and the block with one chain's settling turned over.
      const builtRigDoc = readJsonAt(join(out, 'rig', 'rig.json')) as Record<string, unknown>;
      const builtMotion = readJsonAt(join(out, 'rig', 'motion.json')) as Record<string, unknown>;
      if (clothBlock !== undefined && clothBlock.status !== 'SKIP') {
        const truth = idleDriveFacts(builtRigDoc, builtMotion, clothBlock);
        const hipKeyed = idleDriveFacts(builtRigDoc, withIdleHipKey(builtMotion), clothBlock);
        const turned = idleDriveFacts(builtRigDoc, builtMotion, { ...clothBlock, rows: clothBlock.rows.map((row, i) => (i === 0 ? { ...row, settles_at: row.settles_at === null ? 0 : null } : row)) });
        say(
          `CH20_THE_IDLE_KEYS_NO_HIP_AND_EXACTLY_THE_CHAINS_NO_IDLE_KEY_DRIVES_SETTLE[${key}]`,
          truth.problems.length === 0 && hipKeyed.problems.length > 0 && turned.problems.length > 0,
          `${truth.undriven.length} of ${clothBlock.rows.length} chain(s) under no idle-keyed bone (${truth.undriven.join(', ') || 'none'}), status ${clothBlock.status}: ${truth.problems.join('; ') || 'as read'}; plants — a hip key in the idle: ${hipKeyed.problems[0] ?? 'accepted'}; the first chain's settling turned over: ${turned.problems[0] ?? 'accepted'}`,
          "Idle ownership and settling are read from actual rig and motion. A hip key and a flipped settling record must each fail the same predicate.",
        );
      }

      // Issue #502: AUTHORING's worked schedule, held on the build it names. wind's build rendered under
      // examples/wind/breeze.json through rigc render --environment, and every chain read by CLOTH_SETTLES's own
      // definition: the skirt that settles under rigc's default world settles under the schedule nowhere; the guide
      // quotes the file as tracked.
      if (key === 'cloth' && clothBlock !== undefined && clothBlock.status !== 'SKIP') {
        const breezeFile = join(input, BREEZE_FILE);
        const breezeDir = join(dir, `${key}-breeze`);
        const er = rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--geometry', '--environment', breezeFile, '--out', breezeDir]);
        const physics = withoutPhysics(builtRigDoc, builtMotion);
        let breezeRows: ReturnType<typeof clothRow>[] = [];
        let unread = er.status === 0 ? '' : `render exit ${er.status}: ${lastLines(er.out, 2).join(' | ')}`;
        if (unread === '' && physics !== null) {
          const set = readFrameSet(breezeDir);
          const geoPath = join(set.dir, GEOMETRY_FILE);
          const geo = readGeometry(geoPath, set.written);
          for (const c of clothChains(builtRigDoc, physics.physics)) {
            const track = boneTrackOf(geo, geoPath, set, c.tip);
            if (typeof track === 'string') {
              unread = track;
              break;
            }
            breezeRows.push(clothRow(c, track));
          }
        }
        if (unread !== '') breezeRows = [];
        const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
        const quoted = existsSync(breezeFile) && guide.includes('rigc render --environment');
        const stillSettling = breezeRows.filter((row) => row.settles_at !== null);
        const settledCalm = clothBlock.rows.filter((row) => row.settles_at !== null);
        // The plant: the same predicate over check.json's rows, the idle with no schedule, must refuse.
        const keepsMoving = (rows: readonly ClothLine['rows'][number][]): boolean => rows.length === clothBlock.rows.length && settledCalm.length > 0 && rows.every((row) => row.settles_at === null);
        const plantRefused = !keepsMoving(clothBlock.rows);
        say(
          `CH21_THE_GUIDES_BREEZE_KEEPS_EVERY_CHAIN_THE_DEFAULT_WORLD_LETS_SETTLE_MOVING[${key}]`,
          unread === '' && keepsMoving(breezeRows) && plantRefused && quoted,
          unread !== ''
            ? unread
            : `${settledCalm.length} of ${clothBlock.rows.length} chain(s) settle under rigc's default world (check.json); under ${BREEZE_FILE}, ${stillSettling.length} settle${stillSettling.length === 0 ? '' : ` (${stillSettling.map((row) => `${row.tip} at ${String(row.settles_at)} s`).join(', ')})`}, the least of those chains' peaks under it ${settledCalm.length === 0 ? '-' : Math.min(...breezeRows.filter((row) => settledCalm.some((c) => c.tip === row.tip)).map((row) => row.max_rig_px_per_s))} rig px/s; plant — the same predicate over check.json's rows (no schedule): ${plantRefused ? 'refused' : 'ACCEPTED'}; AUTHORING quotes the file ${quoted ? 'verbatim' : 'NOT verbatim'}`,
          "The declared synthetic breeze keeps every calm-settling chain moving under the real environment renderer. Calm rows are the named negative.",
        );
      }

      // Issue #941, the public positive control: every pair wind's check declares — its four body roots and six limb
      // joints — re-read by the stock seam render over its build, every frame of every animation, through the required
      // bar's own reader and judgement: 0 background cells on every frame, and the block PASS.
      if (key === 'standard') {
        const windLine = (readJsonFile(join(out, 'check', 'check.json'))?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
        const bgDir = join(dir, `${key}-seam-required`);
        const list = (windLine?.pairs ?? []).map((p) => `${p.a}:${p.b}`).join(',');
        const br = windLine === null ? null : rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--seam', list, '--fps', String(IDLE_FPS), '--max', '16', '--out', bgDir]);
        let bgRows: ReturnType<typeof readMotionSeamBackground> = [];
        let bgError = windLine === null ? 'check.json holds no SEAM_OVER_MOTION' : br?.status === 0 ? '' : `render exit ${br?.status}: ${lastLines(br?.out ?? '', 2).join(' | ')}`;
        try { if (bgError === '' && windLine !== null) bgRows = readMotionSeamBackground(bgDir, windLine.animations, IDLE_FPS, windLine.pairs); }
        catch (e) { bgError = e instanceof PartsError ? e.problems.map((p) => `${p.code} ${p.object}`).join('; ') : String(e); }
        const bgProblems: Problem[] = [];
        const block = windLine === null || bgError !== '' ? null : motionSeamRequired(windLine, bgRows, 'a requirements file', bgProblems);
        const count = (c: string): number => block === null ? 0 : block.pairs.filter((p) => p.class === c).length;
        say(
          `CH913_EVERY_DECLARED_SEAM_PAIR_HOLDS_ZERO_BACKGROUND_ON_EVERY_FRAME[${key}]`,
          block !== null && block.status === 'PASS' && bgProblems.length === 0 && count('body-root') === 1 && count('internal-joint') === 1 && count('explicit') === 0 &&
            bgRows.length === block.pairs.length * (windLine?.animations.length ?? 0) && bgRows.every((r) => r.status === 'read' && r.hits.length === 0 && r.frames === r.banded),
          bgError !== '' ? bgError : `${block?.pairs.length ?? 0} pair(s) (${count('body-root')} body-root, ${count('internal-joint')} internal-joint, ${count('explicit')} explicit) over ${windLine?.animations.join(', ')}: frames read ${JSON.stringify(bgRows.map((r) => r.frames))}, background frames ${bgRows.reduce((n, r) => n + r.hits.length, 0)}, block ${block?.status}; ${bgProblems.map((p) => p.object).join('; ') || 'no refusal'}`,
          "Stock rendered seam readings cover every declared sample pair and frame with zero background cells. The single-cell defect is exercised in CH945.",
        );
      }

      runValidationTravelProbe(key, out, dir, say);

      const builtCheck = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
      const statuses = JUDGEMENT_LINES.map((n) => `${n} ${lineStatus(builtCheck, n) ?? 'absent'}`);
      say(
        `CH08_EVERY_JUDGEMENT_LINE_MEASURES_THE_EXAMPLE_AND_PASSES[${key}]`,
        sampleJudgementsPass(builtCheck, r.out) && JUDGEMENT_LINES.every(name => !sampleJudgementsPass({ ...builtCheck, [name]: { ...(builtCheck[name] as Record<string, unknown>), status: 'SKIP' } }, r.out)),
        statuses.join(', '),
        "Every core judgement must be measured PASS, in the JSON and console. Each planted SKIP fails this same predicate.",
      );

      const blinkFig = builtCheck.BLINK_NO_HOLE as { closed?: string[]; idle_frames_closed?: number[]; hole_px?: number } | undefined;
      const shownClosed = blinkFig?.idle_frames_closed ?? [];
      say(
        `CH904_THE_IDLE_FRAMES_SHOW_THE_CLOSED_EYE_AND_EACH_ONE_LIES_IN_THE_HOLD[${key}]`,
        sampleBlinkHeld(blinkFig) && !sampleBlinkHeld({ ...blinkFig, idle_frames_closed: [1000000] }),
        `idle_frames_closed ${JSON.stringify(shownClosed)} at ${IDLE_FPS} fps (${shownClosed.map((k) => (k / IDLE_FPS).toFixed(6)).join(', ') || 'none'} s) against ${(blinkFig?.closed ?? []).join('; ') || 'no closed window'}; hole ${blinkFig?.hole_px} px`,
        "Actual closed-eye frames must lie within every declared hold window and have zero holes. A frame outside the windows is the negative.",
      );

      chainGateGoldenCase(ex, out, key, expParts.parts.length, say);

      // The one gate: rigc's build under rig-play measures every rule validate under spine would. Run here,
      // where spine-core is present (the full entry), on this example's own rig; validate is not a stage any more.
      const subsetDir = join(dir, `${key}-subset`);
      const subBuild = spawnSync(suiteRigc(), ['build', '--rig', join(out, 'rig', 'rig.json'), '--motion', join(out, 'rig', 'motion.json'), '--out', subsetDir, ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      const subValidate = spawnSync(suiteRigc(), ['validate', subsetDir, '--profile', 'spine'], { encoding: 'utf8', maxBuffer: 1 << 28 });
      const builtRules = measuredRules(`${subBuild.stdout ?? ''}${subBuild.stderr ?? ''}`);
      const validRules = measuredRules(`${subValidate.stdout ?? ''}${subValidate.stderr ?? ''}`);
      const outside = validRules.filter((r) => !builtRules.includes(r));
      say(
        `CH09_VALIDATE_UNDER_SPINE_MEASURES_NO_RULE_THE_RIG_PLAY_BUILD_DOES_NOT[${key}]`,
        subBuild.status === 0 && subValidate.status === 0 && builtRules.length > 0 && validRules.length > 0 && outside.length === 0,
        `build exit ${subBuild.status}, ${builtRules.length} rule(s) measured; validate --profile spine exit ${subValidate.status}, ${validRules.length} rule(s) measured; ${outside.length === 0 ? 'every one of them is in the build\'s set' : `outside the build's set: ${outside.join(', ')}`}`,
        "The actual rig-play gate must include every measured spine-profile rule; the named extra-rule plant is in CH10.",
      );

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
    if (pre || !part.tail) return bad();

    // Issue #74's public scenes, composed from the builds above (each built once, here; in a sharded run, by the
    // closing unit).
    runPublicScenes(greenBuilds, dir, say);

    const standard = sampleBuild('standard');
    if (standard === null) throw new Error('sample disappeared before memo control');
    const scope = validationScope(ROOT);
    const rebuild = validationRebuildProbe(ROOT, scope.cache, scope.head, standard, join(dir, 'changed-input'));
    say('CH947_ONE_INPUT_BYTE_FORCES_ONE_REBUILD_THEN_REUSE', rebuild.ok, rebuild.detail, 'actual gated producer and immutable memo; metadata changes no art');
    const hole = validationHoleProbe(ROOT, join(dir, 'absent-sample'));
    say('CH948_ABSENT_SAMPLE_IS_A_REAL_ZERO_CONTROL_HOLE', hole.ok, hole.detail, 'actual private-copy selftest, no sample case can pass without its inputs');

    // CH09's comparator, planted: a validate line set carrying a rule the build's set lacks is named, and the
    // rig-play superset (the measured shape, PROF and SKIP lines not counted) is not.
    const plantBuild = '  PASS  A07_ATLAS_TEXT_SHAPE\n  PASS  A15_IDLE_NO_MESH_BONE_KEYS\n  SKIP  A13_MESH_BUDGET: none\n  ..    2 assertions: 2 measured (2 passed, 0 failed)\n  PASS  A07_ATLAS_TEXT_SHAPE\n';
    const plantSubset = measuredRules('  PASS  A07_ATLAS_TEXT_SHAPE\n  PROF  A15_IDLE_NO_MESH_BONE_KEYS: renderer rule, not in profile "spine"\n').filter((r) => !measuredRules(plantBuild).includes(r));
    const plantExtra = measuredRules('  PASS  A07_ATLAS_TEXT_SHAPE\n  FAIL  A99_A_RULE_ONLY_SPINE_HAS: x\n').filter((r) => !measuredRules(plantBuild).includes(r));
    say(
      'CH10_A_VALIDATE_RULE_THE_BUILD_DID_NOT_MEASURE_IS_NAMED_AND_THE_SUPERSET_IS_NOT',
      measuredRules(plantBuild).join(',') === 'A07_ATLAS_TEXT_SHAPE,A15_IDLE_NO_MESH_BONE_KEYS' && plantSubset.length === 0 && plantExtra.join(',') === 'A99_A_RULE_ONLY_SPINE_HAS',
      `build set ${measuredRules(plantBuild).join(', ')}; a subset with a PROF line -> outside ${plantSubset.join(', ') || 'none'}; a FAIL on a rule the build lacks -> outside ${plantExtra.join(', ') || 'none'}`,
      "CH09 passes when nothing is outside; this is the half that shows a rule outside would be found, and that a PROF or SKIP line is not counted as measured",
    );

    // The comparators themselves, planted: each difference must be named, and a difference inside its tolerance must not be.
    if (planted !== null) {
      const { out, exp } = planted;
      const rig = readJsonAt(join(out, 'rig', 'rig.json')) as { skins: { default: Record<string, Record<string, { weights?: Array<Array<{ weight: number }>> }>> } };
      let weightPath = '';
      for (const [slot, atts] of Object.entries(rig.skins.default)) {
        for (const [name, att] of Object.entries(atts)) {
          if (weightPath === '' && att.weights !== undefined && att.weights[0]?.length > 0) {
            att.weights[0][0].weight += 0.01;
            weightPath = `skins.default.${slot}.${name}.weights[0][0].weight`;
          }
        }
      }
      const rigPlant = jsonDiffs(flattenRig(readJsonAt(join(exp, 'rig.json')) as RigSpec), flattenRig(rig as unknown as RigSpec), chainTolerance('rig.json'));
      const wrongWay = jsonDiffs(flattenRig(readJsonAt(join(exp, 'rig.json')) as RigSpec), flattenRig(readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec, -1), chainTolerance('rig.json'));
      say(
        'CH13_A_FLATTEN_TURNING_THE_WRONG_WAY_IS_NAMED_BY_THE_RIG_COMPARATOR',
        wrongWay.over.some((l) => /^bones\[\d+\]\.[xy]:/.test(l)) && wrongWay.over.some((l) => /weights\[\d+\]\[\d+\]\.[xy]:/.test(l)),
        `on ${planted.key}: flattenRig read with the opposite sense -> ${wrongWay.over.length} difference(s) over tolerance, e.g. ${wrongWay.over.slice(0, 2).join('; ')}`,
        "CH03's rig.json half passes through flattenRig; a flatten with its sign wrong would turn every chain offset the other way, and the comparator has to name those bones and weights rather than forgive them",
      );
      const partsBuilt = readJsonAt(join(out, 'parts.json')) as { parts: Array<{ seam_override_px: number }> };
      partsBuilt.parts[0].seam_override_px += 2;
      const partsPlant = jsonDiffs(readJsonAt(join(exp, 'parts.json')), partsBuilt, chainTolerance('parts.json'));
      // Issue #1740: the built painting with one channel of one pixel a level off, bound by its own file hash as assemble binds it.
      const offPainting = readPng(join(out, PAINTING_IN_RIG_FILE));
      offPainting.data[0] ^= 1;
      const offBytes = encodePngBytes(offPainting);
      const offParts = readJsonAt(join(out, 'parts.json')) as { painting_in_rig: { sha256: string } };
      offParts.painting_in_rig.sha256 = createHash('sha256').update(offBytes).digest('hex');
      const pixelPlant = partsDiffs(exp, out, { json: JSON.stringify(offParts), painting: offBytes });
      const checkBuilt = readJsonAt(join(out, 'check', 'check.json')) as { seam_mean: number; BREATH_VISIBLE: { torso_heat_mean: number }; STILL_REGIONS_DARK: { face: { max_rig_px: number; tolerance_rig_px: number } } };
      checkBuilt.seam_mean += 0.01;
      checkBuilt.BREATH_VISIBLE.torso_heat_mean += 0.001;
      const stillTol = checkBuilt.STILL_REGIONS_DARK.face.tolerance_rig_px;
      checkBuilt.STILL_REGIONS_DARK.face.max_rig_px += 2 * stillTol;
      const stillInside = jsonDiffs({ STILL_REGIONS_DARK: { face: { max_rig_px: 0, tolerance_rig_px: stillTol } } }, { STILL_REGIONS_DARK: { face: { max_rig_px: stillTol / 2, tolerance_rig_px: stillTol } } }, chainTolerance('check.json', { STILL_REGIONS_DARK: { face: { tolerance_rig_px: stillTol } } }));
      const checkPlant = jsonDiffs(readJsonAt(join(exp, 'check.json')), checkBuilt, chainTolerance('check.json', readJsonAt(join(exp, 'check.json'))));
      const gateText = readFileSync(join(out, 'check', 'gate_spine-html.txt'), 'utf8');
      const gatePlant = firstLineDiff(readFileSync(join(exp, 'gate_spine-html.txt'), 'utf8'), gateText.replace(/padding (\d+)/, (_, n: string) => `padding ${Number(n) + 1}`));
      const insideTol = jsonDiffs({ parts: [{ seam_override_px: 10 }] }, { parts: [{ seam_override_px: 11 }] }, chainTolerance('parts.json'));
      say(
        'CH07_A_PLANTED_DIFFERENCE_IN_EACH_COMPARED_FILE_IS_NAMED_AND_ONE_INSIDE_ITS_TOLERANCE_IS_NOT',
        weightPath !== '' &&
          rigPlant.over.some((l) => l.startsWith(`${weightPath}:`)) &&
          partsPlant.over.some((l) => l.startsWith('parts[0].seam_override_px:')) &&
          pixelPlant.over.length === 1 && pixelPlant.over[0].startsWith('painting_in_rig.sha256:') &&
          checkPlant.over.some((l) => l.startsWith('seam_mean:')) &&
          checkPlant.over.some((l) => l.startsWith('BREATH_VISIBLE.torso_heat_mean:')) &&
          checkPlant.over.some((l) => l.startsWith('STILL_REGIONS_DARK.face.max_rig_px:')) &&
          stillInside.over.length === 0 &&
          stillInside.within.length === 1 &&
          gatePlant !== null &&
          gatePlant.includes('padding') &&
          insideTol.over.length === 0 &&
          insideTol.within.length === 1,
        `on ${planted.key}: a weight +0.01 -> ${rigPlant.over[0] ?? 'not named'}; seam_override_px +2 -> ${partsPlant.over.find((l) => l.startsWith('parts[0]')) ?? 'not named'}; one painting pixel a level off -> ${pixelPlant.over[0] ?? 'not named'}; seam_mean +0.01 -> ${checkPlant.over.find((l) => l.startsWith('seam_mean')) ?? 'not named'}; a judgement figure +0.001 -> ${checkPlant.over.find((l) => l.startsWith('BREATH_VISIBLE.')) ?? 'not named'}; the face's still displacement + twice its tolerance -> ${checkPlant.over.find((l) => l.startsWith('STILL_REGIONS_DARK.')) ?? 'not named'}, half its tolerance -> forgiven (${stillInside.within.join('') || 'not reported'}); padding +1 in the pack line -> ${gatePlant ?? 'not named'}; a ±1 seam override -> forgiven (${insideTol.within.join('') || 'not reported'})`,
        'a comparator that forgave everything would print the same green; each tolerance is shown to stop exactly where it says it stops',
      );
    }
  } finally {
    leaveSampleProducerContext();
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

/**
 * Every `animations` table (an object) or list (of names) in a compiled skeleton, in name order. rigc writes a
 * skeleton's animations in name order, and composing renames an animation beside the idle `hop` to `<id>:hop`,
 * which sorts after `idle` where `hop` sorted before it (issue #183): the same animations, listed in another order.
 */
function animationsByName(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(animationsByName);
  if (typeof v !== 'object' || v === null) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'animations' && Array.isArray(x) && x.every((n) => typeof n === 'string')) out[k] = [...x].sort();
    else if (k === 'animations' && typeof x === 'object' && x !== null && !Array.isArray(x)) out[k] = Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([n, a]) => [n, animationsByName(a)]));
    else out[k] = animationsByName(x);
  }
  return out;
}

/**
 * Every way a one-character composition at its own stage differs from that
 * character's build once the names are taken back: rig.json and motion.json
 * as text, every image's bytes, the atlas as text, every packed page's bytes,
 * skeleton.json and skeleton.model.json as values (Spine's `path` aside, see
 * {@link sceneUnrenamed}; and the order of the animations, see
 * {@link animationsByName}), and every idle frame's bytes. Empty when identical.
 */
function sceneIdentityDiffs(build: string, composed: string, id: string): string[] {
  const diffs: string[] = [];
  const rigName = (readJsonAt(join(build, 'rig', 'rig.json')) as { name: string }).name;
  for (const f of ['rig.json', 'motion.json']) {
    const want = readFileSync(join(build, 'rig', f), 'utf8');
    const got = rigJsonText(sceneUnrenamed(readJsonAt(join(composed, 'rig', f)), id, rigName, false));
    if (want !== got) diffs.push(`rig/${f} ${firstLineDiff(want, got) ?? 'differs'}`);
  }
  const imgs = readdirSync(join(build, 'rig', 'images')).sort();
  const cimgs = readdirSync(join(composed, 'rig', 'images')).sort();
  if (cimgs.join(',') !== imgs.map((f) => `${id}${IMAGE_SEP}${f}`).join(',')) diffs.push(`rig/images lists ${cimgs.length} file(s) against ${imgs.length}`);
  for (const f of imgs) {
    const c = join(composed, 'rig', 'images', `${id}${IMAGE_SEP}${f}`);
    if (!existsSync(c) || !readFileSync(c).equals(readFileSync(join(build, 'rig', 'images', f)))) diffs.push(`rig/images/${f} bytes`);
  }
  const bb = join(build, 'check', 'build');
  const cb = join(composed, 'check', 'build');
  const atlas = (d: string): string => readdirSync(d).find((f) => f.endsWith('.atlas')) ?? '';
  const atlasText = readFileSync(join(cb, atlas(cb)), 'utf8').split('\n').map((l) => (l.startsWith(`${id}${IMAGE_SEP}`) ? l.slice(id.length + 1) : l)).join('\n');
  if (atlas(bb) !== atlas(cb) || readFileSync(join(bb, atlas(bb)), 'utf8') !== atlasText) diffs.push(`atlas ${firstLineDiff(readFileSync(join(bb, atlas(bb)), 'utf8'), atlasText) ?? 'file name'}`);
  const pages = readdirSync(bb).filter((f) => f.endsWith('.png')).sort();
  if (readdirSync(cb).filter((f) => f.endsWith('.png')).sort().join(',') !== pages.join(',')) diffs.push('packed pages listed differently');
  for (const p of pages) if (!existsSync(join(cb, p)) || !readFileSync(join(cb, p)).equals(readFileSync(join(bb, p)))) diffs.push(`page ${p} bytes`);
  // The model document's spine.sha256 is the sha256 of the skeleton.json beside it, which a rename changes: each side's
  // is held to its own file's bytes, and then set aside so the rest of the document is compared as values.
  const ownHash = (dirPath: string, doc: unknown): unknown => {
    const d = doc as { spine?: { sha256?: string } };
    const hash = createHash('sha256').update(readFileSync(join(dirPath, 'skeleton.json'))).digest('hex');
    if (d.spine?.sha256 !== hash) diffs.push(`${RIGC_MODEL_DOCUMENT} in ${dirPath} carries spine.sha256 ${String(d.spine?.sha256)}, not its skeleton.json's ${hash}`);
    else d.spine.sha256 = '<sha256 of the skeleton.json beside it>';
    return d;
  };
  for (const f of ['skeleton.json', RIGC_MODEL_DOCUMENT]) {
    const model = f === RIGC_MODEL_DOCUMENT;
    const want = JSON.stringify(animationsByName(model ? ownHash(bb, readJsonAt(join(bb, f))) : readJsonAt(join(bb, f))));
    const got = JSON.stringify(animationsByName(sceneUnrenamed(model ? ownHash(cb, readJsonAt(join(cb, f))) : readJsonAt(join(cb, f)), id, rigName, true)));
    if (want !== got) {
      let i = 0;
      while (i < want.length && want[i] === got[i]) i++;
      diffs.push(`${f} at char ${i}: ${want.slice(Math.max(0, i - 40), i + 40)} | ${got.slice(Math.max(0, i - 40), i + 40)}`);
    }
  }
  const frames = (d: string): string[] => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.png')).sort() : []);
  const bf = frames(join(build, 'check', 'idle_frames', 'idle'));
  const cf = frames(join(composed, 'check', 'idle_frames', 'idle'));
  if (bf.length === 0 || bf.join(',') !== cf.join(',')) diffs.push(`idle frames ${cf.length} against ${bf.length}`);
  else for (const f of bf) if (!readFileSync(join(composed, 'check', 'idle_frames', 'idle', f)).equals(readFileSync(join(build, 'check', 'idle_frames', 'idle', f)))) diffs.push(`idle frame ${f} bytes`);
  return diffs;
}

/**
 * Issue #74 §4 on the public examples, from the chain suite's own green
 * builds (none is built twice): the two reference fixtures (examples/reference-demo
 * and reference-sample, composed under the ids demo and sample) side by side on one canvas
 * with a generated flat plate and a requirements file naming both characters'
 * bones; sample's first mesh slot drawn between demo's first two slots; and
 * each example alone at its own stage, which must compose to its build
 * renamed only. Every compose runs the real gate and the real check.
 */
/**
 * The two reference fixtures the public scenes compose (issue #227 took them off display as examples/reference-demo
 * and reference-sample); the scenes keep calling them demo and sample, the ids every name is prefixed with. The chain's
 * closing unit builds these two when the suite is split (issue #395).
 */
const PUBLIC_SCENE_FOLDERS: Readonly<Record<string, string>> = { demo: 'standard', sample: 'standard' };

export function runPublicScenes(green: ReadonlyMap<string, string>, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  enterSampleProducerContext();
  try { sampleScenes(green, dir, say); } finally { leaveSampleProducerContext(); }
}

function sampleScenes(green: ReadonlyMap<string, string>, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const FOLDER = PUBLIC_SCENE_FOLDERS;
  const demo = green.get(FOLDER.demo);
  const sample = green.get(FOLDER.sample);
  if (demo === undefined || sample === undefined) {
    say('CH907_DEMO_AND_SAMPLE_SIDE_BY_SIDE_WITH_A_GENERATED_PLATE_GATE_GREEN_AND_CHECK', false, `green builds: ${Object.values(FOLDER).map((f) => `${f} ${green.has(f) ? 'green' : 'NOT green'}`).join(', ')}; reference-demo and reference-sample are both required`, "Two instances of the same original sample compose under the real gate and check. Namespace defects are exercised by CH946.");
    return;
  }
  const sd = join(dir, 'scenes');
  mkdirSync(sd, { recursive: true });
  const [W, H] = readParts(join(demo, 'parts.json')).rig_size;
  const [W2, H2] = readParts(join(sample, 'parts.json')).rig_size;
  writeFlatPlate(join(sd, 'plate.png'), W + W2, Math.max(H, H2), [96, 112, 128]);
  const sceneAt = (name: string, body: Record<string, unknown>): string => {
    writeFileSync(join(sd, `${name}.json`), sceneText(body));
    return join(sd, `${name}.json`);
  };
  // The requirement bars are each example config's own first chain amplitude (degrees), widened by 0.5 degrees for
  // the bezier between keys: read from config.json, the input, never from a run.
  const firstChain = (_key: string): { chain: string; amp: number } => {
    const cfg = readJsonAt(join(ROOT, 'fixtures', 'validation-inputs', 'config.json')) as { motion: { tracks: Array<{ chain?: string; amps?: number[] }> } };
    const t = cfg.motion.tracks.find((x) => x.chain !== undefined && x.amps !== undefined) as { chain: string; amps: number[] };
    return { chain: t.chain, amp: Math.abs(t.amps[0]) };
  };
  const keyed = (build: string, chain: string): string => ((readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec).bones.some((b) => b.name === `${chain}0${CONTROL_SUFFIX}`) ? `${chain}0${CONTROL_SUFFIX}` : `${chain}0`);
  const reqs = [['demo', demo], ['sample', sample]].map(([key, build]) => {
    const { chain, amp } = firstChain(key);
    return { name: `${key.toUpperCase()}_SWAY`, kind: 'range', animation: 'idle', bone: `${key}:${keyed(build, chain)}`, lo_degrees: -(amp + 0.5), hi_degrees: amp + 0.5 };
  });
  const reqFile = join(sd, 'requirements.json');
  writeFileSync(reqFile, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: IDLE_FPS, requirements: reqs }, null, 1)}\n`);

  const sideOut = join(sd, 'side');
  const side = runCli(['compose', '--scene', sceneAt('side', { canvas: { width: W + W2, height: Math.max(H, H2) }, plate: { image: 'plate.png', provenance: 'generated', note: 'a flat colour generated by the selftest' }, characters: [{ id: 'demo', build: demo, offset: [0, 0] }, { id: 'sample', build: sample, offset: [W, 0] }], order: ['demo', 'sample'] }), '--out', sideOut, '--requirements', reqFile]);
  const sideRig = existsSync(join(sideOut, 'rig', 'rig.json')) ? (readJsonAt(join(sideOut, 'rig', 'rig.json')) as RigSpec) : null;
  const sideLeft = sideRig === null ? ['no rig.json'] : unprefixedNames(sideRig, readJsonAt(join(sideOut, 'rig', 'motion.json')) as MotionSpec, ['demo', 'sample'], true);
  const sideSlots = compiledSlots(join(sideOut, 'check', 'build'));
  // By hand: the canvas is W + W2 wide, so its Spine origin is at canvas x (W + W2) / 2. demo's root (its stage's bottom
  // centre, canvas x W / 2) lands W2 / 2 left of it, sample's (canvas x W + W2 / 2) W / 2 right of it; both stages are
  // the canvas's height, so y does not move. A region on root moves by that much and nothing else does.
  const handShift: Record<string, [number, number]> = { demo: [-W2 / 2, 0], sample: [W / 2, 0] };
  const rootRegions: string[] = [];
  const rootMiss: string[] = [];
  for (const [key, build] of [['demo', demo], ['sample', sample]] as const) {
    const own = readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec;
    for (const sl of own.slots.filter((x) => x.bone === 'root')) {
      const a = own.skins.default[sl.name]?.[sl.attachment ?? ''] as RegionAttachment | undefined;
      const c = sideRig?.skins.default[`${key}:${sl.name}`]?.[`${key}:${sl.attachment}`] as RegionAttachment | undefined;
      if (a === undefined || 'weights' in a) continue;
      rootRegions.push(`${key}:${sl.name}`);
      if (c?.x !== a.x + handShift[key][0] || c.y !== a.y + handShift[key][1]) rootMiss.push(`${key}:${sl.name} (${c?.x}, ${c?.y}) for (${a.x + handShift[key][0]}, ${a.y + handShift[key][1]})`);
    }
  }
  const demoSlots = (readJsonAt(join(demo, 'rig', 'rig.json')) as RigSpec).slots.map((s) => `demo:${s.name}`);
  const sampleSlots = (readJsonAt(join(sample, 'rig', 'rig.json')) as RigSpec).slots.map((s) => `sample:${s.name}`);
  say(
    'CH907_DEMO_AND_SAMPLE_SIDE_BY_SIDE_WITH_A_GENERATED_PLATE_GATE_GREEN_AND_CHECK',
    side.status === 0 && sideLeft.length === 0 && sideSlots.join(',') === [PLATE, ...demoSlots, ...sampleSlots].join(',') && rootMiss.length === 0 && rootRegions.length > 0,
    `canvas ${W + W2}x${Math.max(H, H2)}, sample at [${W}, 0]: exit ${side.status}; regions on root ${rootRegions.join(', ') || 'none'} moved by the hand shift ${rootMiss.length === 0 ? '(demo -W2/2 = ' + String(-W2 / 2) + ', sample W/2 = ' + String(W / 2) + ')' : rootMiss.join('; ')}; ${side.out.split('\n').filter((l) => /rigc build --profile|assertions: /.test(l) && l.startsWith('[compose]')).map((l) => l.replace('[compose]', '').trim()).join(' | ')}; ${sideSlots.length} slot(s), the plate first; unprefixed ${sideLeft.length === 0 ? 'none' : sideLeft.slice(0, 3).join('; ')}; ${sceneBarLines(side.out, join(sideOut, 'check'))}`,
    "Two instances of the same original sample compose under the real gate and check. Namespace defects are exercised by CH946.",
  );
  const reqLines = side.out.split('\n').filter((l) => /^\[check\] {3}(DEMO|SAMPLE)_SWAY: /.test(l)).map((l) => l.replace('[check]', '').trim().slice(0, 200));
  say(
    'CH908_A_REQUIREMENTS_FILE_NAMING_BOTH_CHARACTERS_BONES_IS_MEASURED_THROUGH_THE_COMPOSED_RIG',
    reqLines.length === 2 && reqLines.every((l) => / PASS — /.test(l)) && !reqLines.map((line, i) => i === 0 ? line.replace('PASS —', 'FAIL —') : line).every(line => / PASS — /.test(line)),
    `${reqs.map((r) => `${r.name} on ${r.bone} within [${r.lo_degrees}, ${r.hi_degrees}]`).join('; ')} -> ${reqLines.join(' | ') || 'no requirement lines'}`,
    "Both namespaced range requirements are actually measured. A named FAIL status cannot satisfy the same PASS predicate.",
  );

  const meshSlot = (build: string): string => {
    const r = readJsonAt(join(build, 'rig', 'rig.json')) as RigSpec;
    return r.slots.find((s) => 'type' in (r.skins.default[s.name]?.[s.attachment ?? ''] ?? {}))?.name ?? '';
  };
  const firstMesh = meshSlot(sample);
  const demoFirst = demoSlots[0].slice('demo:'.length);
  const interOut = join(sd, 'interleaved');
  const inter = runCli(['compose', '--scene', sceneAt('interleaved', { canvas: { width: W + W2 / 2, height: Math.max(H, H2) }, characters: [{ id: 'demo', build: demo, offset: [0, 0] }, { id: 'sample', build: sample, offset: [W2 / 2, 0] }], order: [`demo:${demoFirst}`, `sample:${firstMesh}`, 'demo', 'sample'] }), '--out', interOut]);
  const interSlots = compiledSlots(join(interOut, 'check', 'build'));
  const at = interSlots.indexOf(`sample:${firstMesh}`);
  say(
    'CH909_SAMPLES_FIRST_MESH_SLOT_DRAWN_BETWEEN_DEMOS_FIRST_TWO_SLOTS_GATES_GREEN',
    inter.status === 0 && at === 1 && interSlots[0] === demoSlots[0] && interSlots[2] === demoSlots[1] && interSlots.length === demoSlots.length + sampleSlots.length,
    `the rule: sample's first mesh slot ("${firstMesh}") between demo's first two ("${demoSlots[0]}", "${demoSlots[1]}"), overlapping by ${W2 / 2} px; exit ${inter.status}; compiled slots 0..3: ${interSlots.slice(0, 4).join(', ')} (of ${interSlots.length}); ${sceneBarLines(inter.out, join(interOut, 'check'))}`,
    "The composed sample mesh occupies the declared interleaved order. A missing slot is refused by SCENE_ORDER_RESOLVES in CH946.",
  );

  const identities: Array<[string, string[]]> = [];
  for (const [key, build] of [['demo', demo], ['sample', sample]] as const) {
    const [w, h] = readParts(join(build, 'parts.json')).rig_size;
    const o = join(sd, `${key}-alone`);
    const r = runCli(['compose', '--scene', sceneAt(`${key}-alone`, { canvas: { width: w, height: h }, characters: [{ id: key, build, offset: [0, 0] }], order: [key] }), '--out', o]);
    const diffs = r.status === 0 ? sceneIdentityDiffs(build, o, key) : [`exit ${r.status}: ${lastLines(r.out, 2).join(' | ')}`];
    identities.push([key, diffs]);
    say(
      `CH910_ONE_EXAMPLE_AT_ITS_OWN_STAGE_COMPOSES_TO_ITS_BUILD_RENAMED_ONLY[${key}]`,
      r.status === 0 && diffs.length === 0,
      diffs.length === 0
        ? `exit 0; rig.json, motion.json, ${readdirSync(join(build, 'rig', 'images')).length} image(s), the atlas, the packed page and every idle frame byte-identical once ${key}: and ${key}. are taken off; skeleton.json and ${RIGC_MODEL_DOCUMENT} equal as values but for the "path" Spine writes where an attachment's name ("${key}:x") is not its region's ("${key}.x"), and the model's spine.sha256, each side's the sha256 of its own skeleton.json`
        : diffs.slice(0, 4).join(' | '),
      "One instance composes to its own gated build with namespace changes alone; CH911 plants weight, packed-page and divergent-build defects.",
    );
  }
  // The comparator, planted: a composed copy with one weight nudged and one page byte flipped is named twice; another example's build is named.
  const demoAlone = join(sd, 'demo-alone');
  const nudged = join(sd, 'demo-alone-nudged');
  let plantedDiffs: string[] = [];
  let crossDiffs: string[] = [];
  if (existsSync(join(demoAlone, 'rig', 'rig.json'))) {
    cpSync(demoAlone, nudged, { recursive: true });
    const rigText = readFileSync(join(nudged, 'rig', 'rig.json'), 'utf8');
    writeFileSync(join(nudged, 'rig', 'rig.json'), rigText.replace(/"weight": 0\.(\d)/, (_, d: string) => `"weight": 0.${(Number(d) + 1) % 10}`));
    const page = readdirSync(join(nudged, 'check', 'build')).find((f) => f.endsWith('.png')) as string;
    const bytes = readFileSync(join(nudged, 'check', 'build', page));
    bytes[bytes.length - 20] ^= 1;
    writeFileSync(join(nudged, 'check', 'build', page), bytes);
    plantedDiffs = sceneIdentityDiffs(demo, nudged, 'demo');
    const divergent = join(sd, 'divergent-source');
    cpSync(demo, divergent, { recursive: true });
    const raw = readJsonAt(join(divergent, 'rig', 'rig.json')) as RigSpec;
    raw.bones[0].x = (raw.bones[0].x ?? 0) + 1;
    writeFileSync(join(divergent, 'rig', 'rig.json'), JSON.stringify(raw));
    crossDiffs = sceneIdentityDiffs(divergent, demoAlone, 'demo');
  }
  say(
    'CH911_THE_IDENTITY_COMPARATOR_NAMES_A_NUDGED_WEIGHT_A_FLIPPED_PAGE_BYTE_AND_ANOTHER_BUILD',
    plantedDiffs.some((d) => d.startsWith('rig/rig.json')) && plantedDiffs.some((d) => d.startsWith('page ')) && crossDiffs.length > 0,
    `nudged copy -> ${plantedDiffs.map((d) => d.slice(0, 60)).join(' | ') || 'nothing named'}; demo alone against sample's build -> ${crossDiffs.length} difference(s)`,
    "The actual identity comparator must reject a changed weight, a changed packed byte and a different source build.",
  );
  const legacyReportKeys = ['spec', 'scene', 'canvas', 'rig_name', 'pack_mode', 'plate', 'characters', 'order', 'idle_duration', 'scene_driven'];
  const reports = [sideOut, interOut, demoAlone, join(sd, 'sample-alone')].map(out => {
    const path = join(out, SCENE_REPORT_FILE);
    const row = readJsonFile(path);
    const expected = row === null ? '' : `${JSON.stringify(Object.fromEntries(legacyReportKeys.map(key => [key, row[key]])), null, 1)}\n`;
    return {
      name: basename(out),
      ok: row !== null && row.spec === 'spine-parts-scene-report/1' &&
        legacyReportKeys.every(key => Object.hasOwn(row, key)) && !Object.hasOwn(row, 'repeats') &&
        readFileSync(path, 'utf8') === expected,
    };
  });
  say('CH1618_PUBLIC_SCENE_REPORT_KEEPS_LEGACY_LAYOUT_WITHOUT_REPEATS',
    reports.every(row => row.ok), reports.map(row => `${row.name} ${row.ok ? 'matches' : 'differs'}`).join(', '),
    'issue #1618: hold the generated public scene report keys, order and bytes without repeats, including scene_driven after idle_duration from #1621');
  rmSync(sd, { recursive: true, force: true });
}
