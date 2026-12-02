#!/usr/bin/env bun
import { blankRigcRunClock, RIGC_RENDER_RUN_FILE } from './fixtures/rigc_run_clock.ts';
import './tools/check_row_guard.ts';
import { checkRowFaults, CORE_LOOP_SEAM_SERIES_PATH, runCheckRowSchemaChecks, runCheckRowGuardChecks } from './tools/check_row_scope.ts';
import { rowTableFaults, checkRowTypeInventory } from './tools/check_row_reference.ts';
import { runClothTargetsChecks } from './tools/check_cloth_targets.ts';
import { validationRebuildProbe } from './fixtures/validation_rebuild.ts';
import { validationHoleProbe } from './fixtures/validation_hole.ts';
import { validationContractControls } from './fixtures/validation_contract.ts';
import { validationPinholeView } from './fixtures/validation_pinholes.ts';
import { validationBuild, validationBuildSummary, validationStreams, validationStreamSummary, validValidationStreams, type ValidationStream, validationProducerReceipt, validationFiles, validationDigest, validationHead, validationInput, validationScope, VALIDATION_VARIANTS, type ValidationBuild } from './fixtures/validation_cache.ts';
import type { ValidationVariant } from './fixtures/validation.ts';
import { runCoincideMutants } from './tools/check_coincide.ts';
import { COINCIDE_LINE, type SupportReport } from './src/coincide.ts';
import { publicDiffControl } from './tools/check_diffcomponents.ts';
import { measureBoundaryColour } from './src/boundarycolour.ts';
import { runTakeLayersSuite } from './selftest/suites/take-layers.ts';
import { runJointContactSuite as runJointContactSuiteImpl } from './selftest/suites/joint-contact.ts';
import { runLimbSlotSuite as runLimbSlotSuiteImpl } from './selftest/suites/limb-slots.ts';
import { runLimbLayoutSuite as runLimbLayoutSuiteImpl } from './selftest/suites/limb-layout.ts';
import { runHybridLimbSuite as runHybridLimbSuiteImpl } from './selftest/suites/hybrid-limb.ts';
import { runFrontSlotSuite as runFrontSlotSuiteImpl } from './selftest/suites/front-slot.ts';
import { runArmSplitUpgradeSuite as runArmSplitUpgradeSuiteImpl } from './selftest/suites/arm-split-upgrade.ts';
import { runAlternateTipsSuite as runAlternateTipsSuiteImpl } from './selftest/suites/alternate-tips.ts';
import { runAlternateLayersSuite as runAlternateLayersSuiteImpl } from './selftest/suites/alternate-layers.ts';
import { runEditorReceiptsSuite as runEditorReceiptsSuiteImpl } from './selftest/suites/editor-receipts.ts';
import { runDepthMapSuite as runDepthMapSuiteImpl } from './selftest/suites/depth-maps.ts';
import { runConfigWriteSuite as runConfigWriteSuiteImpl } from './selftest/suites/config-write.ts';
import { runWrapperSuite as runWrapperSuiteImpl } from './selftest/suites/layers-wrapper.ts';
import { runPsdSuite as runPsdSuiteImpl } from './selftest/suites/layers-psd.ts';
import { runPartsSuite as runPartsSuiteImpl } from './selftest/suites/parts.ts';
import { runSheetSuite as runSheetSuiteImpl } from './selftest/suites/sheet.ts';
import { runPaintingSuite as runPaintingSuiteImpl } from './selftest/suites/painting.ts';
import { runLoopSuite as runLoopSuiteImpl } from './selftest/suites/loop.ts';
import { runPlausibilitySuite as runPlausibilitySuiteImpl } from './selftest/suites/plausibility.ts';
import { runSkeletonSuite as runSkeletonSuiteImpl } from './selftest/suites/skeleton.ts';
import { runInputsSuite as runInputsSuiteImpl } from './selftest/suites/inputs.ts';
import { runFetchExamplesSuite as runFetchExamplesSuiteImpl } from './selftest/suites/fetch-examples.ts';
import { runComfySuite as runComfySuiteImpl } from './selftest/suites/comfy.ts';
import { runConfigSuite as runConfigSuiteImpl } from './selftest/suites/config.ts';
import { runBoundaryDepthChecks as runBoundaryDepthChecksImpl, runRigSuite as runRigSuiteImpl } from './selftest/suites/rig.ts';
import { runProposeSuite as runProposeSuiteImpl, runWindRiderCases as runWindRiderCasesImpl } from './selftest/suites/propose.ts';
import { runKeypointsSuite as runKeypointsSuiteImpl } from './selftest/suites/keypoints.ts';
import { runDiagnosticsSuite as runDiagnosticsSuiteImpl } from './selftest/suites/diagnostics.ts';
import { runAssembleSuite as runAssembleSuiteImpl, runAssemblyConfigControls as runAssemblyConfigControlsImpl } from './selftest/suites/assemble.ts';
import { runRequirementsSuite as runRequirementsSuiteImpl } from './selftest/suites/requirements.ts';
import { runBehindSeamSuite as runBehindSeamSuiteImpl } from './selftest/suites/behind-seams.ts';
import { runArtJointSuite as runArtJointSuiteImpl } from './selftest/suites/fixed-skeleton.ts';
import { runSetupPaintingSuite as runSetupPaintingSuiteImpl } from './selftest/suites/setup-painting.ts';
import { runBoundaryColourSuite as runBoundaryColourSuiteImpl } from './selftest/suites/boundary-colour.ts';
import { runBuildSuite as runBuildSuiteImpl } from './selftest/suites/build.ts';
import { cliCaseGroups, runCliSuite } from './selftest/suites/cli.ts';
import { checkCaseGroups, runCheckSuite, runRowReviewFixture1089, runRowScopeFixture1089 } from './selftest/suites/check.ts';
import { runProposeCorpusSuite as runProposeCorpusSuiteImpl } from './selftest/suites/propose-corpus.ts';
import { runStructureSuite as runStructureSuiteImpl } from './selftest/suites/structure.ts';
import { runPartSourcesSuite as runPartSourcesSuiteImpl } from './selftest/suites/part-sources.ts';
import { runGroundExamplesSuite as runGroundExamplesSuiteImpl } from './selftest/suites/ground-examples.ts';
import { runInputsExamplesSuite as runInputsExamplesSuiteImpl } from './selftest/suites/inputs-examples.ts';
import { runPromptSuite as runPromptSuiteImpl } from './selftest/suites/prompt.ts';
import { runCorpusSuite as runCorpusSuiteImpl } from './selftest/suites/corpus.ts';
import { runAutoMeshExamplesSuite as runAutoMeshExamplesSuiteImpl } from './selftest/suites/auto-mesh-examples.ts';
import { runMeshStatsSuite as runMeshStatsSuiteImpl } from './selftest/suites/mesh-stats.ts';
import { runMeshDraftSuite as runMeshDraftSuiteImpl } from './selftest/suites/mesh-draft.ts';
import { runInfluenceSuite as runInfluenceSuiteImpl } from './selftest/suites/influence.ts';
import { runRemeshSuite as runRemeshSuiteImpl } from './selftest/suites/remesh.ts';
import { runRetuneSuite as runRetuneSuiteImpl } from './selftest/suites/retune.ts';
import { runContourSuite as runContourSuiteImpl } from './selftest/suites/contour.ts';
import { runContourWiringSuite as runContourWiringSuiteImpl } from './selftest/suites/contour-wiring.ts';
import { runAutoMeshSuite as runAutoMeshSuiteImpl } from './selftest/suites/auto-mesh.ts';
import { runAutoMotionSuite as runAutoMotionSuiteImpl } from './selftest/suites/auto-motion.ts';
import { runBuildCostSuite as runBuildCostSuiteImpl } from './selftest/suites/build-cost.ts';
import { runWindingSuite as runWindingSuiteImpl } from './selftest/suites/winding.ts';
import {
  runSceneAddressControls as runSceneAddressControlsImpl,
  runSceneOwnershipControls as runSceneOwnershipControlsImpl,
  runPlacementPivotSceneControls as runPlacementPivotSceneControlsImpl,
  runSceneRepeatControls as runSceneRepeatControlsImpl,
  runSceneSharedRootControl as runSceneSharedRootControlImpl,
  runSceneSuite as runSceneSuiteImpl,
} from './selftest/suites/scene.ts';
import { readDocument } from './tools/fixtures/read_document.ts';
import { runReadmePolicyChecks } from './scripts/readme_policy.ts';
import { runVerifyNovaChecks } from './scripts/verify_nova.ts';
import { beginPhases, finishPhases, measurePhase, phaseRecord, measurementPayloadValid, familyRows, observerPids, observeFamily, unmeasuredFamily, type PhaseRecord, type FamilyPeak } from './scripts/selftest_measure.ts';
import { sourceCaseNames } from './scripts/selftest_prefixes.ts';
import { counter, reportMeasuredCase, section, setSuiteRigcIdentityForReport, threw } from './selftest/support.ts';
import { newTemp } from './selftest/temp.ts';
import { runComponentsSuite } from './selftest/suites/raster-components.ts';
import { runMorphSuite } from './selftest/suites/raster-morph.ts';
import { runBlurSuite } from './selftest/suites/raster-blur.ts';
import { runResizeSuite } from './selftest/suites/raster-resize.ts';
import { runWarpSuite } from './selftest/suites/raster-warp.ts';
import { runPolySuite } from './selftest/suites/raster-poly.ts';
import { runCompositeSuite } from './selftest/suites/raster-composite.ts';
import { runPngSuite } from './selftest/suites/png.ts';
import { selftestCliArgs } from './fixtures/check_options.ts';
import { AUTOMATIC_WRITERS as AW817, provenanceAddsUp, provenanceLines } from './src/provenance.ts';
import { runWaistSuite } from './selftest/suites/waist.ts';
import { runMotionSeamDocumentationCases } from './tools/fixtures/motion_seam_controls.ts';
import { compareExpected, firstKeyOutOfOrder, keyOrderDigest, machineClass, MACHINE_CLASS_FILE, machineClassLine, recordedKeyOrder } from './tools/expected_form.ts';
import { runCorePointerSuite } from './selftest/suites/core-pointer.ts';
import { argvPathFromOut, BUILD_RUN_FILE, CHECK_RUN_FILE } from './src/runstamp.ts';
/**
 * rig-parts selftest — proof that every gate here can go RED.
 *
 * A gate nobody has seen fail is not a gate. So every raster op has a positive
 * control on a raster small enough to compute by hand AND a negative one that
 * a plausible wrong implementation would pass; every reader has a positive
 * control on an input this file writes and refusals planted one at a time;
 * and the tree itself is held to the rules CLAUDE.md states.
 *
 *   bun selftest.ts                   the public suites: everything below
 *   bun selftest.ts --corpus <dir>    plus an extra suite that reads real
 *   RIG_PARTS_CORPUS=<dir> bun selftest.ts     See-through output under <dir>
 *
 *   bun selftest.ts --only <suite>[,<suite>…]   a PARTIAL run of the named suites
 *
 * `--only` (issue #500) runs the named suites as the whole run does; every other
 * suite opens its section and prints `SKIP  <suite>: not run — --only`, and the
 * run ends without the summary, on a line saying it was partial, exiting 2 when
 * green and 1 when red. A partial green says nothing about the tree, so it never
 * ends the way the whole run ends. `run-tally` reads the run it is part of, so
 * it runs only when named beside a suite that printed a case. Any word on the
 * command line that is not one of these flags is refused by name, exit 2,
 * before a suite starts (`RT12`, `RT13`).
 *
 * The default run reads the original tracked validation sample and its
 * declared variants. An explicit --corpus adds read-only external corpus
 * coverage. Public examples are documentation/fetch-tool fixtures only.
 * Missing sample inputs are a HOLE, never a pass.
 *
 * ## Self-contained
 *
 * No arguments, no art, no network, no private repository: every input is
 * generated by fixtures or read from the original tracked validation sample. A fresh clone
 * runs this, and CI does.
 *
 * ## How the run counts itself
 *
 * Every suite is wrapped by `RunTally.of`, which counts the case lines it
 * PRINTS — `  PASS  NAME` and `  FAIL  NAME` at a two-space indent — rather
 * than trusting a number anybody wrote. The floor is one per suite: a suite
 * that says it ran and prints no case line, a suite that opens more or fewer
 * than one section, a case line printed outside every suite, a gutter word the
 * tally does not know, a returned failure count that disagrees with the FAIL
 * lines printed — each is a fault, and a run with a fault exits 2 rather than
 * printing green. A suite that has nothing to read (the corpus, when none is
 * named) says so: it opens its section and prints a SKIP and a HOLE line, and
 * it counts as not run, never as passed.
 *
 * The summary at the end states only figures asked of the tally. `TY09` reads
 * the summary's own source and refuses a digit written into its text and a
 * constant that only the summary reads.
 *
 * ## Suites run concurrently, and are printed and counted one by one
 *
 * Each suite runs in a worker process of its own — this file again, under
 * `--suite-worker <key>` — several at a time (`RIG_PARTS_SELFTEST_JOBS`, or
 * at most two workers by default for a 6 GiB slot). The parent prints what each worker
 * printed, in the suites' own order and one suite after another, through the
 * same `RunTally.of` as before, so the case lines and the counts are what a
 * sequential run prints. A worker that cannot account for its suite is that
 * suite's `SUITE_CRASHED` FAIL (`RT06`), and the suites tallied are held to
 * the list of suites, every one once and in order (`RT08`). The tally's own
 * suite runs last in the parent: it reads the live tally of every suite
 * before it. `RIG_PARTS_SELFTEST_JOBS=1` runs one worker at a time.
 *
 * ## CI runs the suites in shards, and merges them into one run
 *
 *   bun selftest.ts --shard <name> --record <file>   one shard's units, recorded
 *   bun selftest.ts --merge <dir>                     every shard's record, as one run
 *
 * A unit is a suite, or for a suite that builds every public example
 * (`SPLIT_SUITES`), one example of it and a closing unit (issue #395). CI runs
 * the units `SHARDS` gives each shard in a job of its own, and `test` merges the
 * records: every unit exactly once (`RT09` holds the partition, `RT10` the
 * records), each suite's units end to end in their own order (`RT11`), through
 * the same tally, run-tally suite and summary as a whole run, so the merged
 * stdout is a whole run's. A whole run, with neither flag, runs each suite in one
 * worker as before.
 *
 * Both variables were renamed with the package (`ENV_TWINS`): each new name is
 * read first and its former `SPINE_PARTS_` name is the fallback, so a script
 * written before the rename keeps working.
 */
import { mock } from 'bun:test';
import fs, { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { runChainInheritSuite } from './selftest/suites/chain-inherit.ts';
import { runSubsetCoverSuite } from './selftest/suites/subset-cover.ts';
import { runFootOwnershipSuite } from './selftest/suites/foot-ownership.ts';
import { assembleStage, clothLines, foldsLines, RIGC_MODEL_DOCUMENT, readSource as readSource944, rigStage } from './src/build.ts';
import { writeCheckRig as originalWriteCheckRig } from './fixtures/checkrig.ts';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe } from './fixtures/cloth.ts';
import { type ClothRecipes } from './src/cloth.ts';
import { type ProposeFixturePart, writeProposeFixture as originalWriteProposeFixture } from './fixtures/propose.ts';
// The runtime's own posing, for the one control that measures where a mesh's pixels go (PR14): a second opinion about a weighted vertex is what a measurement must not carry.
import { writePsdFixture as originalWritePsdFixture, writeWrapperFixture as originalWriteWrapperFixture } from './fixtures/synthetic.ts';
import { assemble, type AssembleInput, DEFAULT_PROJECT_RULE, DEFAULT_SEAM_RULE, drawOrder, type LimbPart, limbOrder, figuresLine, proposeFields, proposePlan, sourceInRig, stageFields, holeBox as pinholeBox944, measurePinholes, PINHOLES_RULE, sourceInRig as sourceInRig944 } from './src/assemble.ts';
import { attachmentPoses, barsNotMet, motionSeamFinding, checkStatuses, requirementsNotPass, type CheckFigures, boneTrackOf, BUILD_REPORT_FILE, CLOTH_LINE, clothChains, type ClothLine, clothRow, DEFAULT_PACK_MODE, FOLD_LINE, type FoldsLine, GEOMETRY_FILE, IDLE_MAX_PX, JUDGEMENT_LINES, measuredRules, MOTION_SEAM_LINE, type MotionSeamLine, packageRigc, packedBuildArgs, parsePackLines, readFrameSet, readGeometry, readMotionSeamBackground, motionSeamRequired, REPORTED_LINES, rigcIdentity, type RigcRunner, rigcRunnerAt, type RigcSpawn, SEAM_PX_BAR, SEAM_PX_LEVEL, officialRenderer, TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, TIP_INSTRUMENT, withoutPhysics } from './src/check.ts';
import { edgeLength, halfTravels, SWING_TAGS } from './src/instruments.ts';
import { pinholesRequired, readRequirements, placedArt } from './src/requirements.ts';
import { ALIASES, AliasTarballError, compareTarballs, MANIFEST as ALIAS_MANIFEST, packAlias, packInto, renamed } from './scripts/alias_tarball.ts';
import { confirmAlias, DEFAULT_ALIAS_WAIT_MINUTES, EXIT_ALIAS_WAIT, EXIT_NOT_SERVED } from './scripts/install_smoke.ts';
import { CONTROL_SUFFIX, IDLE_FPS, type MotionSpec } from './src/motion.ts';
import { ANIMATIONS_FROM_SPEC, type BoneEntry, type CharacterConfig, type ConfigConstraint, configFileReferences, type Cut, type Limb, loadClothConfig, loadConfig, loadEarlyConfig, type Patch, type PlanEntry, parseConfig, type SkeletonSections } from './src/config.ts';
import { cropToSpineY } from './src/coords.ts';
import { blocks } from './fixtures/contour.ts';
import { type AlphaMask } from '@rig-c/core/mesh';
import { syntheticPolicy } from './fixtures/automesh.ts';
import { withPolicyMotion } from './fixtures/automotion.ts';
import { type AutoMotionCase } from './src/automotion.ts';
import { jsonDifferences } from './tools/auto_spacing_survey.ts';
import { failLine as printedFailLine, PartsError, type Problem } from './src/errors.ts';
import { GUIDE_DOC, ledgerRows } from './src/guide.ts';
import { implausibleRules, type Layer, layerFigures, type LayerSet, readLayers, readWrapperLayers } from './src/layers.ts';
import { PAINTING_RUN, type PartRecord, type PartsFile, readFrom as originalReadFrom, readParts, serializeParts } from './src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from './src/raster/index.ts';
import { configRoles } from './src/structure.ts';
import { type BoneBasis, checkProposal, expand, lint, PartSet, type Placement, type Proposal, propose, proposeWithBasis, gridNote, figureGrid, partGrid, readPartSet as originalReadPartSet, serializeProposal, DEFAULT_GRID_RULE, type GridRule, PROPOSAL_CONFIG_SECTIONS } from './src/propose.ts';
import { basisFile, basisLine, checkBasis, coverageLines } from './src/diagnostics.ts';
import { choosePerson, loadKeypoints, parseKeypoints, type RigJoints, toRigJoints } from './src/keypoints.ts';
import { type PoseName, POSES } from './fixtures/poses.ts';
import { rigConfig, rigImages, rigParts, writeRigFixture as originalWriteRigFixture } from './fixtures/rig.ts';
import { buildRig as originalBuildRig, flattenRig, HEAD_UP_BONE, type MeshReport, type RegionAttachment, rigJsonText, type RigSpec } from './src/rig.ts';
import { composeFromFiles, IMAGE_SEP, PLATE, PREFIX_SEP, SCENE_REPORT_FILE, unprefixedNames } from './src/scene.ts';
import { sceneText, writeFlatPlate } from './fixtures/scene.ts';
import { dustOf, figureRules, jsonValueSpan } from './src/meshdraft.ts';
import { type CheckSide, PROVENANCE_FILE } from './src/remesh.ts';
import { RETUNE_FILE } from './src/retune.ts';
import { DRAFT_COARSE_GRID, DRAFT_COSTLY_GRID, draftConfig, writeDraftFixture } from './fixtures/meshdraft.ts';
import { pyRound } from './src/round.ts';
import { scaledPoints } from './src/skeleton.ts';
import { readTag, type TagReading } from './src/tags.ts';

const ROOT = import.meta.dir;

// ---------------------------------------------------------------------------
// the run's tally of itself
// ---------------------------------------------------------------------------

/**
 * The gutter words a case line reports under. `PASS` and `FAIL` are a case
 * that looked at something; `SKIP` and `INFO` are a suite saying it did not
 * run, which is a HOLE and never a pass, so they are seen and not counted.
 * Anything else at a two-space indent is refused by `tallyFaults`: a scanner
 * that stops recognising case lines goes quiet, not red, unless it refuses
 * what it does not know.
 */
const VERDICT_GUTTER: readonly string[] = ['PASS', 'FAIL'];
const QUIET_GUTTER: readonly string[] = ['SKIP', 'INFO'];
const FAIL_GUTTER = 'FAIL';

function gutterWord(line: string): string | null {
  const match = /^ {2}([A-Z]+)(?: |$)/.exec(line);
  return match === null ? null : match[1];
}

function caseName(line: string): string | null {
  const match = /^ {2}[A-Z]+ {2}(\S+)/.exec(line);
  return match === null ? null : match[1].replace(/:$/, '');
}

/** A case name's prefix (issue #516): the capitals before its first digit, `IF` of `IF01_…`; null for a name with no number after its capitals (`SUITE_CRASHED[…]`). */
function casePrefix(name: string): string | null {
  const m = /^([A-Z]+)\d/.exec(name);
  return m === null ? null : m[1];
}

function isSectionHeader(line: string): boolean {
  return /^── .+ ──$/.test(line);
}

interface SuiteSkip {
  name: string;
  reason: string;
  hole: boolean;
}

function parseSkipLine(line: string, suiteKey: string): SuiteSkip {
  const body = line.replace(/^ {2}SKIP */, '').trim();
  const m = /^([A-Za-z0-9_-]+): (.*)$/.exec(body);
  if (m !== null && (m[1] === suiteKey || casePrefix(m[1]) !== null)) {
    return { name: m[1], reason: m[2], hole: false };
  }
  return { name: suiteKey, reason: body, hole: false };
}

interface SuiteBlock {
  key: string;
  ran: boolean;
  controls: number;
  quiet: number;
  headers: number;
  fails: number;
  /** The failure count the suite handed back; a suite that did not run hands back none and failed nothing. */
  returned: number;
  names: readonly string[];
  skips: readonly SuiteSkip[];
}

/**
 * The longest line, in UTF-8 bytes, a run may print to stdout (issue #977). The v2.4.0 release log read through
 * `gh run view --log` (gh 2.65.0) stopped at AL09's 108,398-byte detail line in both release runs — every line after it,
 * the run-tally suite, the peak and the green summary, then npm's own refusal, was missing from what gh printed, while
 * the job's log (`gh api repos/<repo>/actions/jobs/<id>/logs`) held all of it. gh had read past a 20,564-byte line in the
 * same step. [Inference] gh splits a log with Go's `bufio.Scanner`, whose default token limit is 64 KiB, and stops
 * without an error at a longer line. Half of that leaves room for the prefixes a log reader adds to every line.
 */
const PRINTED_LINE_LIMIT = 32 * 1024;

/** One line over {@link PRINTED_LINE_LIMIT}: the suite printing it, the last case named before it, and its size. */
interface LongLine {
  key: string;
  after: string;
  bytes: number;
}

/** Where a run printed a line no log reader can be trusted to read past (issue #977). Empty is agreement. */
function longLineFaults(lines: readonly LongLine[]): string[] {
  return lines.map(
    (l) =>
      `the suite "${l.key || '(none)'}" printed a ${l.bytes}-byte line${l.after === '' ? '' : ` after ${l.after}`}, over the ${PRINTED_LINE_LIMIT}-byte limit; a log reader that stops at a long line (gh run view --log stopped at one of 108,398 bytes in release run 41621926246) drops every line after it, the verdict included, so shorten what that case prints`,
  );
}

class RunTally {
  readonly blocks: SuiteBlock[] = [];
  readonly gutter = new Map<string, number>();
  /** Every printed line over {@link PRINTED_LINE_LIMIT} bytes (issue #977). */
  readonly longLines: LongLine[] = [];
  private lastCase = '';
  private readonly named: string[] = [];
  private readonly skipped: SuiteSkip[] = [];
  private activeKey = '';
  private activeSkipStart = 0;
  private controlLines = 0;
  private failLines = 0;
  private quietLines = 0;
  private headerLines = 0;

  /** Count what one `console.log` printed, line by line. */
  observe(printed: string): void {
    for (const line of printed.split('\n')) {
      // A UTF-8 byte count is at most three per UTF-16 unit, so only a line this long can be over the limit.
      if (line.length * 3 > PRINTED_LINE_LIMIT) {
        const bytes = Buffer.byteLength(line, 'utf8');
        if (bytes > PRINTED_LINE_LIMIT) this.longLines.push({ key: this.activeKey, after: this.lastCase, bytes });
      }
      if (isSectionHeader(line)) {
        this.headerLines++;
        continue;
      }
      const word = gutterWord(line);
      if (word === null) {
        if (line.includes('This is a HOLE in this run') && this.skipped.length > this.activeSkipStart) {
          this.skipped[this.skipped.length - 1].hole = true;
        }
        continue;
      }
      this.gutter.set(word, (this.gutter.get(word) ?? 0) + 1);
      if (VERDICT_GUTTER.includes(word)) {
        this.controlLines++;
        const name = caseName(line);
        if (name !== null) {
          this.named.push(name);
          this.lastCase = name;
        }
        if (word === FAIL_GUTTER) this.failLines++;
      } else if (QUIET_GUTTER.includes(word)) {
        this.quietLines++;
        if (word === 'SKIP') this.skipped.push(parseSkipLine(line, this.activeKey));
      }
    }
  }

  /** Run one suite. It hands back its failure count, or `null` to say it had nothing to measure. */
  of(key: string, suite: () => number | null): number | null {
    const controls = this.controlLines;
    const quiet = this.quietLines;
    const headers = this.headerLines;
    const fails = this.failLines;
    const named = this.named.length;
    const skipStart = this.skipped.length;
    const prevKey = this.activeKey;
    const prevSkipStart = this.activeSkipStart;
    this.activeKey = key;
    this.activeSkipStart = skipStart;
    // A suite that throws is a named FAIL, not a stack trace that ends the run:
    // the crash is printed as a case line so the floor and the verdict see it.
    let value: number | null;
    try {
      value = suite();
    } catch (err) {
      console.log(`  FAIL  SUITE_CRASHED[${key}]: ${(err as Error).stack ?? String(err)}`);
      value = (this.failLines - fails);
    } finally {
      this.activeKey = prevKey;
      this.activeSkipStart = prevSkipStart;
    }
    const ran = value !== null;
    const skips = this.skipped.slice(skipStart).map((s) => ({
      name: s.name || key,
      reason: s.reason,
      hole: s.hole || (!ran && !s.reason.startsWith('not run — ')),
    }));
    this.blocks.push({
      key,
      ran,
      controls: this.controlLines - controls,
      quiet: this.quietLines - quiet,
      headers: this.headerLines - headers,
      fails: this.failLines - fails,
      returned: value ?? 0,
      names: this.named.slice(named),
      skips,
    });
    return value;
  }

  get total(): number {
    return this.controlLines;
  }

  get failures(): number {
    return this.blocks.reduce((sum, b) => sum + b.returned, 0);
  }

  /** What the summary may say about one suite. Throws rather than print a number nobody produced. */
  countOf(key: string): number {
    const block = this.blocks.find((b) => b.key === key);
    if (block === undefined) throw new Error(`selftest summary: no suite ran under the key "${key}"`);
    if (block.controls === 0) throw new Error(`selftest summary: the suite "${key}" printed no case line`);
    return block.controls;
  }
}

/** Everything that makes a run unable to account for itself. Empty means the counts can be trusted. */
function tallyFaults(blocks: readonly SuiteBlock[], gutter: ReadonlyMap<string, number>, controls: number): string[] {
  const faults: string[] = [];
  if (blocks.length === 0) faults.push('not one suite was tallied, so this run counted nothing about itself');
  const seen = new Set<string>();
  for (const b of blocks) {
    if (seen.has(b.key)) faults.push(`two suites were tallied under the key "${b.key}"`);
    seen.add(b.key);
    if (b.ran) {
      // ⭐ The floor, one suite at a time — never on the sum, because a total
      // that still clears its floor is how a suite that went to zero hides.
      if (b.controls === 0) faults.push(`the suite "${b.key}" reported that it ran and then printed no PASS or FAIL line at all`);
      if (b.headers !== 1) faults.push(`the suite "${b.key}" opened ${b.headers} section header(s); a suite opens exactly one`);
    } else {
      if (b.controls > 0) faults.push(`the suite "${b.key}" reported that it did not run and then printed ${b.controls} case line(s)`);
      if (b.headers === 0) faults.push(`the suite "${b.key}" did not run and opened no section at all, so nothing this run printed says it was skipped`);
      if (b.headers === 1 && b.quiet === 0) faults.push(`the suite "${b.key}" opened a section, did not run, and printed no line saying so`);
      if (b.headers > 1) faults.push(`the suite "${b.key}" did not run and opened ${b.headers} section headers`);
    }
    // 🔒 Two-sided: above the lines is a run claiming failures it never named;
    // below them is worse, because it is green.
    if (b.returned !== b.fails) faults.push(`the suite "${b.key}" printed ${b.fails} FAIL line(s) and handed back ${b.returned} failure(s)`);
  }
  for (const [word, count] of gutter) {
    if (!VERDICT_GUTTER.includes(word) && !QUIET_GUTTER.includes(word)) {
      faults.push(`${count} line(s) reported under the gutter word "${word}", which this tally does not know`);
    }
  }
  if (controls === 0) faults.push('not one PASS or FAIL line was recognised in this whole run, so the scan matched nothing');
  // Issue #516: one case prefix, one suite. A prefix two suites print lets the same ID name two cases (#378's suite
  // first printed IN01–IN05 beside inputs' IN01–IN10), and nothing else in the run sees it.
  faults.push(...casePrefixFaults(blocks));
  const summed = blocks.reduce((sum, b) => sum + b.controls, 0);
  if (summed !== controls) faults.push(`${controls - summed} case line(s) were printed outside every tallied suite`);
  return faults;
}

/** Shared by the live tally and the pre-check's static supplement. */
function casePrefixFaults(blocks: readonly Pick<SuiteBlock, 'key' | 'names'>[]): string[] {
  const faults: string[] = [];
  const owners = new Map<string, Map<string, string>>();
  for (const b of blocks) {
    for (const n of b.names) {
      const p = casePrefix(n);
      if (p === null) continue;
      const by = owners.get(p) ?? new Map<string, string>();
      if (!by.has(b.key)) by.set(b.key, n);
      owners.set(p, by);
    }
  }
  for (const [p, by] of owners) {
    if (by.size < 2) continue;
    faults.push(`the case prefix "${p}" is printed by ${by.size} suites — ${[...by].map(([k, n]) => `${k} (first ${n.split('_')[0]})`).join(', ')}; one prefix belongs to one suite, so rename the cases of every suite but one`);
  }
  return faults;
}

// ---------------------------------------------------------------------------
// printing a case
// ---------------------------------------------------------------------------

const writeWrapperFixture = (...args: Parameters<typeof originalWriteWrapperFixture>): ReturnType<typeof originalWriteWrapperFixture> =>
  measurePhase('fixture', 'writeWrapperFixture', () => originalWriteWrapperFixture(...args));

const writePsdFixture = (...args: Parameters<typeof originalWritePsdFixture>): ReturnType<typeof originalWritePsdFixture> =>
  measurePhase('fixture', 'writePsdFixture', () => originalWritePsdFixture(...args));

const writeRigFixture = (...args: Parameters<typeof originalWriteRigFixture>): ReturnType<typeof originalWriteRigFixture> =>
  measurePhase('fixture', 'writeRigFixture', () => originalWriteRigFixture(...args));

const writeCheckRig = (...args: Parameters<typeof originalWriteCheckRig>): ReturnType<typeof originalWriteCheckRig> =>
  measurePhase('fixture', 'writeCheckRig', () => originalWriteCheckRig(...args));

const writeProposeFixture = (...args: Parameters<typeof originalWriteProposeFixture>): ReturnType<typeof originalWriteProposeFixture> =>
  measurePhase('fixture', 'writeProposeFixture', () => originalWriteProposeFixture(...args));

const readPartSet = (...args: Parameters<typeof originalReadPartSet>): ReturnType<typeof originalReadPartSet> =>
  measurePhase('input', 'readPartSet', () => originalReadPartSet(...args));

const readFrom = (...args: Parameters<typeof originalReadFrom>): ReturnType<typeof originalReadFrom> =>
  measurePhase('input', 'readFrom', () => originalReadFrom(...args));

const buildRig = (...args: Parameters<typeof originalBuildRig>): ReturnType<typeof originalBuildRig> =>
  measurePhase('producer', 'buildRig', () => originalBuildRig(...args));

/** The process primitive the suites hand {@link rigcRunnerAt}, as `cli.ts`'s runner spawns: stdout then stderr, a process that did not start as 127. */
const spawnRigc: RigcSpawn = (bin, args) => {
  const began = performance.now();
  const r = spawnSync(bin, [...args], { encoding: 'utf8', maxBuffer: 1 << 28, ...(sampleProducerContext > 0 ? { timeout: 61000 } : {}) });
  if (sampleProducerContext > 0) validationProducerReceipt(validationScope(ROOT).cache, 'rigc:' + args[0], (performance.now() - began) / 1000, r.status);
  if (r.error !== undefined) return { status: 127, out: `could not start ${bin}: ${r.error.message}` };
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

/** The rigc this worker's suite resolved, once it has; null while it has run none. Each suite runs in a worker of its own, so this is that suite's. */
let suiteRigcBin: string | null = null;
let suiteRigcSeen: string | null = null;

/**
 * The rigc every suite runs (issue #337): this package's own `node_modules/.bin/rigc`, resolved from the package root
 * by {@link packageRigc} — not from a fixture's directory, not from a directory above the package, not from PATH — so
 * a fixture in a temp directory cannot pick another tree's.
 */
function suiteRigc(): string {
  suiteRigcBin ??= packageRigc(ROOT);
  return suiteRigcBin;
}

/** {@link suiteRigc} as {@link rigcIdentity} words it, read off one `--version` run the first time a FAIL line asks. */
function suiteRigcIdentity(): string {
  suiteRigcSeen ??= rigcIdentity(suiteRigc(), spawnRigc(suiteRigc(), ['--version']));
  return suiteRigcSeen;
}

setSuiteRigcIdentityForReport(() => suiteRigcBin === null ? null : suiteRigcIdentity());

/** The refusals a call threw, or null when it threw none. Anything but a PartsError is rethrown: a crash is not a refusal. */
function refusals(run: () => unknown): PartsError | null {
  try {
    run();
    return null;
  } catch (err) {
    if (err instanceof PartsError) return err;
    throw err;
  }
}

function codes(err: PartsError | null): string {
  return err === null ? 'nothing' : err.problems.map((p) => `${p.code} ${p.object}`).join('; ');
}

interface CheckReadScope {
  roots: Set<string>;
  denied: string[];
  reads: number;
  active: () => boolean;
  restore: () => void;
}

let checkReadScope: CheckReadScope | null = null;

/**
 * Issue #733: canonicalise a path through its nearest existing ancestor so a missing child under a symlinked
 * temp root (such as macOS's `/var/folders/…` -> `/private/var/folders/…`) resolves under the same `realpathSync`
 * prefix that `temp(...)` registered in `scope.roots`.
 */
function canonicalCheckPath(
  p: string,
  fsOps: { existsSync: (path: string) => boolean; realpathSync: (path: string) => string } = fs,
): string {
  let cur = isAbsolute(p) ? resolve(p) : resolve(p);
  const tail: string[] = [];
  while (!fsOps.existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) return join(cur, ...tail);
    tail.unshift(basename(cur));
    cur = parent;
  }
  return tail.length === 0 ? fsOps.realpathSync(cur) : join(fsOps.realpathSync(cur), ...tail);
}

/** Issue #640: test data for the complete check worker comes only from its generated temp directories. */
function startCheckReadScope(): CheckReadScope {
  if (checkReadScope !== null) throw new Error('CHECK_TEMP_INPUTS: a check read scope is already active');
  const original = { ...fs }, promises = { ...fsPromises }, originalFile = Bun.file;
  const canonical = (p: string): string => canonicalCheckPath(p, original);
  const scope: CheckReadScope = { roots: new Set(), denied: [], reads: 0, active: () => checkReadScope === scope,
    restore: () => {
      checkReadScope = null;
      mock.module('node:fs', () => ({ ...original, default: original }));
      mock.module('node:fs/promises', () => ({ ...promises, default: promises }));
      if (!Reflect.set(Bun, 'file', originalFile)) throw new Error('CHECK_TEMP_INPUTS: could not restore Bun.file');
    } };
  const inspect = (value: unknown, operation: string): void => {
    if (checkReadScope !== scope) return;
    const path = typeof value === 'string' ? value : Buffer.isBuffer(value) ? value.toString() : value instanceof URL && value.protocol === 'file:' ? fileURLToPath(value) : null;
    const absolute = path === null ? null : canonical(isAbsolute(path) ? path : resolve(path));
    if (absolute !== null && [...scope.roots].some((root) => absolute === root || absolute.startsWith(root + sep))) { scope.reads++; return; }
    const site = new Error().stack?.split('\n').find((line) => line.includes('selftest.ts:'))?.trim() ?? 'selftest.ts';
    const message = `CHECK_TEMP_INPUTS: ${absolute === null ? String(value) : relative(ROOT, absolute)} — data read outside generated check temp directories; ${site}; ${operation}`;
    scope.denied.push(message);
    throw new Error(message);
  };
  const watch = <T extends (...args: never[]) => unknown>(read: T, operation: string): T => new Proxy(read, { apply(target, receiver, args) { inspect(args[0], operation); return Reflect.apply(target, receiver, args); } });
  const guardedPromises = { ...promises, readFile: watch(promises.readFile, 'node:fs/promises.readFile'), open: watch(promises.open, 'node:fs/promises.open'), copyFile: watch(promises.copyFile, 'node:fs/promises.copyFile source'), cp: watch(promises.cp, 'node:fs/promises.cp source') };
  const guarded = { ...original, readFileSync: watch(original.readFileSync, 'fs.readFileSync'), readFile: watch(original.readFile, 'fs.readFile'), openSync: watch(original.openSync, 'fs.openSync'), open: watch(original.open, 'fs.open'), createReadStream: watch(original.createReadStream, 'fs.createReadStream'),
    copyFileSync: watch(original.copyFileSync, 'fs.copyFileSync source'), cpSync: watch(original.cpSync, 'fs.cpSync source'),
    promises: { ...guardedPromises, copyFile: watch(promises.copyFile, 'fs.promises.copyFile source'), cp: watch(promises.cp, 'fs.promises.cp source') } };
  // Bun updates existing named imports too: readers imported by PNG/parts helpers share this boundary.
  mock.module('node:fs', () => ({ ...guarded, default: guarded }));
  mock.module('node:fs/promises', () => ({ ...guardedPromises, default: guardedPromises }));
  checkReadScope = scope;
  if (!Reflect.set(Bun, 'file', watch(originalFile, 'Bun.file'))) { scope.restore(); throw new Error('CHECK_TEMP_INPUTS: cannot guard Bun.file'); }
  return scope;
}

function temp(label: string): string {
  const dir = newTemp(label);
  if (checkReadScope !== null) checkReadScope.roots.add(realpathSync(dir));
  return dir;
}

/** Missing declared sample inputs are an explicit hole; no fetched-art fallback. */
function validationHole(subject: string): null {
  console.log(`  SKIP  validation sample inputs are absent; ${subject} was not measured`);
  console.log('          ⚠️ This is a HOLE in this run, not a pass — restore fixtures/validation-inputs.');
  return null;
}

function sampleBuild(variant: ValidationVariant = 'standard'): ValidationBuild | null {
  const scope = validationScope(ROOT);
  return validationBuild(ROOT, scope.cache, scope.head, variant);
}

/** Read-only aliases for readers that take a config and expected/ beside inputs/. */
export function sampleView(holder: string, variant: ValidationVariant | 'authoring' | 'loop-plain' | 'loop-posed' | 'loop-cloth', input: string): string {
  const dir = join(holder, variant);
  mkdirSync(dir, { recursive: true });
  for (const name of ['inputs', 'requirements.json', 'pose.json', 'keypoints.json', 'animations.json']) {
    symlinkSync(name === 'inputs' && (variant === 'travel' || variant === 'authoring' || variant.startsWith('loop-')) ? join(input, 'inputs', 'travel') : join(input, name), join(dir, name));
  }
  symlinkSync(join(input, variant === 'standard' ? 'config.json' : `config.${variant}.json`), join(dir, 'config.json'));
  symlinkSync(join(input, 'expected', variant), join(dir, 'expected'));
  const proposal = join(input, 'expected', variant, 'proposal.json');
  if (existsSync(proposal)) symlinkSync(proposal, join(dir, 'proposal.json'));
  return dir;
}

function sampleScratchConfig(file: string, destinationDir = dirname(file)): Record<string, unknown> {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  for (const reference of configFileReferences(raw)) {
    const target = resolve(dirname(file), reference.value);
    reference.set(reference.at.startsWith('assemble.edited_parts.receipts[') ? relative(resolve(destinationDir), target).replaceAll('\\', '/') : target);
  }
  return raw;
}

/** Real loader refusal against a private copy, plus a byte-sensitivity plant. */
export function sampleAutoDepthBytes(build: ValidationBuild, holder: string): { ok: boolean; detail: string } {
  mkdirSync(holder, { recursive: true });
  const out = join(holder, 'auto-depth-output');
  cpSync(build.out, out, { recursive: true });
  const before = validationDigest(out);
  const raw = sampleScratchConfig(build.config, holder);
  const mesh = (raw.meshes as Record<string, Record<string, unknown>>).bottomwear;
  delete mesh.grid;
  mesh.auto = withPolicyMotion(syntheticPolicy(4));
  raw.turn = { body: { pivot: 20, roles: { face: 'surface', bottomwear: 'surface' } } };
  const file = join(holder, 'auto-depth-refused.json');
  writeFileSync(file, JSON.stringify(raw));
  const refused = runCli(['rig', '--config', file, '--parts', out, '--out', join(out, 'rig')]);
  const unchanged = before === validationDigest(out);
  const rig = join(out, 'rig', 'rig.json');
  const bytes = readFileSync(rig);
  writeFileSync(rig, Buffer.concat([bytes, Buffer.from(' ')]));
  const detected = before !== validationDigest(out);
  writeFileSync(rig, bytes);
  const restored = before === validationDigest(out);
  return { ok: refused.status === 1 && failLine(refused.out, 'CONFIG_TURN_SURFACE_AUTO') !== null && unchanged && detected && restored,
    detail: `real auto-depth exit ${refused.status}; refusal ${failLine(refused.out, 'CONFIG_TURN_SURFACE_AUTO') ?? 'absent'}; output unchanged ${unchanged}; whitespace defect detected ${detected}; restored ${restored}; sha256 ${before}` };
}

// ---------------------------------------------------------------------------
// input and output contracts
// ---------------------------------------------------------------------------

function runWrapperSuite(): number {
  return runWrapperSuiteImpl(writeWrapperFixture, writePsdFixture, refusals, codes);
}

function runPsdSuite(): number {
  return runPsdSuiteImpl(writePsdFixture, refusals, codes);
}

function runConfigSuite(): number {
  return runConfigSuiteImpl(ROOT, temp, refusals, codes, fixtureGeneration, sampleScratchConfig, runCli,
    writeRigFixture, writeProposeFixture, readPartSet, proposalConfig);
}

/** A generation block the loader accepts; every value is a fixture's, none is read here. */
function fixtureGeneration(): Record<string, unknown> {
  return {
    checkpoint: 'fixture_base.safetensors',
    loras: [{ name: 'fixture_style.safetensors', strength: 0.6 }],
    trigger: '',
    identity: '1girl, solo',
    sampler: { steps: 4, cfg: 6, sampler: 'euler', scheduler: 'normal' },
    costume: 'grey coat',
    negative_extra: '',
    style: 'white background',
    negative_pose: 'back view',
    latent: [16, 24],
    seed: 5,
    pose: 'standing',
  };
}

function runPartsSuite(): number {
  return runPartsSuiteImpl(ROOT, refusals, codes, readPartSet, readFrom);
}

function runSheetSuite(): number {
  return runSheetSuiteImpl(refusals, codes);
}

export interface FixtureChildDiagnostic { argv: string[]; status: number; stdout: string; stderr: string }
type FixtureCaseReporter = (name: string, ok: boolean, detail: string, why: string) => void;

let sampleProducerContext = 0;
function sampleProduction<T>(label: string, run: () => T): T {
  const began = performance.now();
  try { return run(); }
  finally {
    const scope = validationScope(ROOT);
    validationProducerReceipt(scope.cache, label, (performance.now() - began) / 1000, null);
  }
}
function runCli(args: string[], capture?: (child: FixtureChildDiagnostic) => void, keepDefaultExtremes = false): { status: number; out: string } {
  const argv = [join(ROOT, 'cli.ts'), ...selftestCliArgs(args, keepDefaultExtremes)];
  const configAt = args.indexOf('--config');
  const rigAt = args.indexOf('--rig');
  const configValue = configAt < 0 ? undefined : args[configAt + 1];
  const rigValue = rigAt < 0 ? undefined : args[rigAt + 1];
  const configFile = configValue === undefined || configValue.startsWith('--') ? null : configValue;
  const rigFile = rigValue === undefined || rigValue.startsWith('--') ? null : join(rigValue, 'rig.json');
  let sample = sampleProducerContext > 0;
  for (const file of [configFile, rigFile]) {
    if (file === null || file === undefined || !existsSync(file)) continue;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as { key?: string; name?: string };
      sample ||= raw.key === 'validation' || raw.name === 'validation_painting';
    } catch { /* A malformed config belongs to the actual CLI refusal. */ }
  }
  const producer = sample && ['assemble', 'rig', 'check', 'build', 'compose'].includes(args[0]);
  const began = performance.now();
  const r = measurePhase('producer', 'runCli:' + args[0], () => spawnSync('bun', argv, { cwd: ROOT, encoding: 'utf8', ...(producer ? { timeout: 61000 } : {}) }));
  if (producer) validationProducerReceipt(validationScope(ROOT).cache, 'cli:' + args[0], (performance.now() - began) / 1000, r.status);
  capture?.({ argv: ['bun', ...argv], status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** Generated synthetic fixtures only: retain both child streams on a red case, escaped so no child gutter enters RunTally. */
function fixtureChildDiagnostics(report: FixtureCaseReporter): { say: FixtureCaseReporter; runCli: (args: string[]) => { status: number; out: string } } {
  const children: FixtureChildDiagnostic[] = [];
  return {
    runCli: args => runCli(args, child => { children.push(child); }),
    say: (name, ok, detail, why) => report(name, ok,
      ok || children.length === 0 ? detail : detail + '; child diagnostics ' + JSON.stringify(children), why),
  };
}

/** Key-order-blind JSON text: the value with every object's keys sorted. */
function canonJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonJson).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** The FAIL lines of a run, trimmed. */
function failLines(out: string): string[] {
  return out.split('\n').filter((l) => l.includes('FAIL  ')).map((l) => l.trim());
}

/** `text` with the value at `path` replaced by `value`'s JSON, every other byte as it was. */
function withValueAt(text: string, path: (string | number)[], value: unknown): string {
  const sp = jsonValueSpan(text, path);
  return `${text.slice(0, sp.start)}${JSON.stringify(value)}${text.slice(sp.end)}`;
}

/**
 * Issue #571 bar on the public wind example (`examples/wind`, inputs from `bun run fetch-examples`), CL213–CL215:
 * its config's rig sections are its proposal's, value for value. CL213: the config with `cloth.bottomwear.links`
 * 3 -> 4, through `propose --keypoints … --write-config --from <the tracked config>`, exits 0; the written config
 * differs from the changed one only at the bottomwear chain's bones, constraints and tracks (every path's entry a
 * `skirt` name), and its rig sections are the run's proposal.json's, value for value; without `--from` the same run is
 * refused, `PROPOSE_WRITE_CONFIG_CONFLICT` at every re-drafted entry, nothing written. CL214: one skirt bone's `tip`
 * edited by hand in the same `--from` run is refused naming that bone, exit 1, nothing written. CL215: `build` on a
 * `--from` write is green — on `links` 3 -> 2, which also removes the entries of the link the change takes away:
 * the 3 -> 4 recipe's own draft does not build green on wind (`CHECK_TIP_OVER_ROOT` on the skirt, measured when this
 * landed, issue #571's report), which is the recipe's verdict and not the writer's, as CL213's equality to the
 * proposal shows.
 */
export function runWindWriteConfigFromCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const input = validationInput(ROOT);
  if (input === null) { validationHole('previous-recipe writer'); return; }
  const dir = temp('wind-from');
  try {
    const wind = sampleView(join(dir, 'view'), 'authoring', input);
    const inputs = join(wind, 'inputs');
    const asm = runCli(['assemble', '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--config', join(wind, 'config.json'), '--out', join(dir, 'asm')]);
    const pdir = join(dir, 'asm', 'rig');
    // The config and what it names by a relative path, beside each other, so the written config builds where it is.
    for (const file of ['pose.json', 'requirements.json', 'animations.json', 'keypoints.json']) copyFileSync(join(wind, file), join(dir, file));
    const trackedConfig = JSON.parse(readFileSync(join(wind, 'config.json'), 'utf8')) as { meshes: Record<string, unknown> };
    trackedConfig.meshes.topwear = expectedContourProposal(wind, readPartSet(pdir)).meshes.topwear;
    const tracked = JSON.stringify(trackedConfig, null, 2);
    const fromConfig = join(dir, 'previous-config.json');
    writeFileSync(fromConfig, tracked);
    const changedText = withValueAt(tracked, ['cloth', 'bottomwear', 'links'], 4);
    const changed = join(dir, 'config.json');
    writeFileSync(changed, changedText);
    const base = ['propose', '--parts', pdir, '--source', join(inputs, 'painting.png'), '--keypoints', join(wind, 'keypoints.json')];
    const write = (cfg: string, name: string, extra: string[]): { r: { status: number; out: string }; at: string; text: string | null } => {
      const at = join(dir, `${name}.json`);
      const r = runCli([...base, '--cloth', cfg, '--out', join(dir, name), '--write-config', at, '--no-bust', 'synthetic fixture has no bust landmarks', ...extra]);
      return { r, at, text: existsSync(at) ? readFileSync(at, 'utf8') : null };
    };
    const from = write(changed, 'from', ['--from', fromConfig]);
    const without = write(changed, 'without', []);
    const diff = from.text === null ? ['not written'] : wcDiffPaths(JSON.parse(changedText) as unknown, JSON.parse(from.text) as unknown);
    const sections = new Set(diff.map((q) => q.replace(/\/\{[^}]*\}$/, '')));
    const names = diff.map((q) => /\{([^}]*)\}$/.exec(q)?.[1] ?? '');
    const confined = diff.length > 0 && [...sections].every((q) => ['/bones', '/constraints', '/motion/tracks'].includes(q)) && names.every((n) => n.startsWith('skirt'));
    const vouched = /--from \S+: (\d+) entr(?:y|ies) taken as the previous recipe's draft/.exec(from.r.out)?.[1] ?? 'no count';
    const wl = failLines(without.r.out);
    const propAt = join(dir, 'from', 'proposal.json');
    const prop = existsSync(propAt) ? (JSON.parse(readFileSync(propAt, 'utf8')) as Record<string, unknown>) : {};
    const outObj = from.text === null ? {} : (JSON.parse(from.text) as Record<string, unknown>);
    const rigKeys = ['bones', 'constraints', 'meshes', 'regions', 'limbs'];
    const asProposed = from.text !== null && rigKeys.every((k) => canonJson(outObj[k]) === canonJson(prop[k])) && canonJson((outObj.motion as { tracks?: unknown } | undefined)?.tracks) === canonJson((prop.motion as { tracks?: unknown } | undefined)?.tracks);
    say(
      'CL213_ON_WIND_A_CHANGED_SKIRT_RECIPE_WITH_FROM_WRITES_ONLY_THE_SKIRTS_ENTRIES_AS_PROPOSED',
      asm.status === 0 &&
        from.r.status === 0 &&
        from.text !== null &&
        !from.text.includes(dir) &&
        confined &&
        asProposed &&
        vouched !== 'no count' &&
        without.r.status === 1 &&
        wl.length > 0 &&
        wl.every((l) => l.startsWith('FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: ')) &&
        without.text === null,
      `assemble exit ${asm.status}; links 3 -> 4 with --from the tracked config: exit ${from.r.status}, ${vouched} entr(ies) taken as the previous recipe's draft; structural diff ${diff.length} path(s) in ${[...sections].join(', ')}, ${confined ? 'every one a skirt entry' : 'NOT CONFINED'}: ${diff.join(' ')}; ${rigKeys.join(', ')} and motion.tracks ${asProposed ? 'equal' : 'NOT equal to'} proposal.json's; without --from: exit ${without.r.status}, ${wl.length} FAIL line(s), first ${(wl[0] ?? 'none').slice(0, 200)}`,
      "The actual sample recipe update changes only its skirt entries; the same update without --from is named as conflicts.",
    );

    const obj = JSON.parse(changedText) as { bones: Array<Record<string, unknown>> };
    const bi = obj.bones.findIndex((b) => b.chain === 'skirt1_');
    const tip = bi < 0 ? null : (obj.bones[bi].tip as number[]);
    const handText = tip === null ? null : withValueAt(changedText, ['bones', bi, 'tip'], [tip[0] - 4, tip[1]]);
    const handAt = join(dir, 'hand-config.json');
    writeFileSync(handAt, handText ?? '{}');
    const hand = write(handAt, 'hand', ['--from', fromConfig]);
    const hl = failLines(hand.r.out);
    say(
      'CL214_ON_WIND_A_HAND_EDITED_SKIRT_BONE_IS_REFUSED_BY_NAME_IN_THE_FROM_RUN',
      handText !== null &&
        hand.r.status === 1 &&
        hl.length === 1 &&
        hl[0].startsWith(`FAIL  PROPOSE_WRITE_CONFIG_CONFLICT: config.bones[${bi}] "skirt1_" — `) &&
        hl[0].includes("it equals neither the draft, the draft without the recipe, nor the previous recipe's draft") &&
        hand.text === null &&
        !existsSync(join(dir, 'hand', 'proposal.json')),
      `skirt1_ tip ${tip === null ? 'none' : `[${tip.join(',')}] -> [${tip[0] - 4},${tip[1]}]`} by hand, --from the tracked config: exit ${hand.r.status}, ${hl.join(' | ') || 'no FAIL line'}; config ${hand.text === null ? 'not written' : 'WRITTEN'}`,
      "An actual sample skirt tip edited by hand is refused by name under --from.",
    );

    // CL215: a --from write builds green — links 3 -> 2, whose write removes the previous recipe's third link.
    const shorterText = withValueAt(tracked, ['cloth', 'bottomwear', 'links'], 2);
    const shorter = join(dir, 'shorter-config.json');
    writeFileSync(shorter, shorterText);
    const sh = write(shorter, 'shorter', ['--from', fromConfig]);
    const removed = /spliced in from the draft/.test(sh.r.out) ? ((/text with (.+) spliced in from the draft/.exec(sh.r.out)?.[1] ?? '').split(', ').filter((l) => l.endsWith(' removed'))) : [];
    const shDiff = sh.text === null ? ['not written'] : wcDiffPaths(JSON.parse(shorterText) as unknown, JSON.parse(sh.text) as unknown);
    const shConfined = shDiff.length > 0 && shDiff.every((q) => /^\/(bones|constraints|motion\/tracks)\/\{skirt[^}]*\}$/.test(q));
    const built = sh.text === null ? { status: -1, out: '' } : runCli(['build', '--config', sh.at, '--source', join(inputs, 'painting.png'), '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--out', join(dir, 'build')]);
    const checkLine = built.out.split('\n').map((l) => l.replace(/^\[\w+\]\s*/, '').trim()).find((l) => l.startsWith('check: ')) ?? 'no check line';
    say(
      'CL215_ON_WIND_A_FROM_WRITE_BUILDS_GREEN_AND_REMOVES_THE_LINK_THE_CHANGE_TAKES_AWAY',
      sh.r.status === 0 && sh.text !== null && shConfined && removed.length > 0 && removed.every((l) => l.includes('skirt')) && built.status === 0 && checkLine.startsWith('check: PASS'),
      `links 3 -> 2 with --from the tracked config: exit ${sh.r.status}; structural diff ${shDiff.length} path(s), ${shConfined ? 'every one a skirt entry' : 'NOT CONFINED'}; ${removed.length} removed: ${removed.join(', ')}; build exit ${built.status}: "${checkLine}"`,
      "The actual changed sample config builds through the full gate and removes exactly the links and constraints the recipe no longer declares.",
    );

    // CL224 (issue #630): the back hair's recipe dropped, the skirt's and the front hair's kept.
    const keptObj = JSON.parse(tracked) as { cloth: Record<string, unknown> };
    const keptCloth = { ...keptObj.cloth };
    delete keptCloth['back hair'];
    const dropText = withValueAt(tracked, ['cloth'], keptCloth);
    const dropAt = join(dir, 'drop-config.json');
    writeFileSync(dropAt, dropText);
    const d1 = write(dropAt, 'drop', ['--from', fromConfig]);
    const d2 = write(dropAt, 'drop-again', ['--from', fromConfig]);
    const dPropAt = join(dir, 'drop', 'proposal.json');
    const dProp = existsSync(dPropAt) ? (JSON.parse(readFileSync(dPropAt, 'utf8')) as Record<string, unknown>) : {};
    const dObj = d1.text === null ? {} : (JSON.parse(d1.text) as Record<string, unknown>);
    const dUnequal = [...rigKeys.filter((k) => canonJson(dObj[k]) !== canonJson(dProp[k])), ...(canonJson((dObj.motion as { tracks?: unknown } | undefined)?.tracks) === canonJson((dProp.motion as { tracks?: unknown } | undefined)?.tracks) ? [] : ['motion.tracks'])];
    const dDiff = d1.text === null ? ['not written'] : wcDiffPaths(JSON.parse(dropText) as unknown, dObj);
    // The kept tags' entries — the skirt's trees and the front hair's (bang_) chains, and their meshes — keep the tracked config's values.
    const keptMoved = dDiff.filter((q) => /\{(skirt|bang_)[^}]*\}$/.test(q) || q.startsWith('/meshes/bottomwear') || q.startsWith('/meshes/hair_front'));
    const dCount = /taken as the previous recipe's draft, (\d+) entr(?:y|ies) returned to the plain draft/.exec(d1.r.out)?.[1] ?? 'no count';
    say(
      'CL224_ON_WIND_A_DROPPED_BACK_HAIR_RECIPE_WRITES_THE_PROPOSAL_AND_KEEPS_THE_SKIRT_AND_FRONT_HAIR',
      d1.r.status === 0 && d2.r.status === 0 && d1.text !== null && d1.text === d2.text && !d1.text.includes(dir) && dDiff.length > 0 && dUnequal.length === 0 && keptMoved.length === 0 && dCount !== 'no count' && Number(dCount) > 0,
      `cloth["back hair"] dropped, --from the tracked config: exit ${d1.r.status}/${d2.r.status} (two runs ${d1.text !== null && d1.text === d2.text ? 'byte-identical' : 'DIFFER'}); ${rigKeys.join(', ')} and motion.tracks ${dUnequal.length === 0 ? 'equal' : `NOT equal at ${dUnequal.join(', ')}`} to proposal.json's; structural diff ${dDiff.length} path(s): ${dDiff.join(' ')}; kept tags' entries moved: ${keptMoved.length === 0 ? 'none' : keptMoved.join(' ')}; ${dCount} returned to the plain draft`,
      "The actual dropped hair recipe retains the unchanged skirt/front-hair recipe entries and produces identical repeated writes.",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The array sections `--write-config` splices entry by entry (issue #552), and what names an entry, as the selftest reads them. */
const WC_ARRAYS: ReadonlyArray<{ path: string[]; id: (e: Record<string, unknown>) => string }> = [
  { path: ['bones'], id: (e) => String(e.name ?? e.chain) },
  { path: ['constraints'], id: (e) => String(e.name) },
  { path: ['motion', 'tracks'], id: (e) => (e.chain !== undefined ? String(e.chain) : `${String(e.bone)} ${String(e.prop)}`) },
];

/**
 * Every JSON path where `a` and `b` differ, key order aside: objects member by member, the arrays of
 * {@link WC_ARRAYS} entry by entry by name (`/bones/{hip}`), any other array whole.
 */
function wcDiffPaths(a: unknown, b: unknown, path: string[] = []): string[] {
  const named = WC_ARRAYS.find((s) => s.path.join('/') === path.join('/'));
  if (named !== undefined && (Array.isArray(a) || a === undefined) && (Array.isArray(b) || b === undefined) && (Array.isArray(a) || Array.isArray(b))) {
    const ka = new Map(((a ?? []) as Record<string, unknown>[]).map((e) => [named.id(e), e]));
    const kb = new Map(((b ?? []) as Record<string, unknown>[]).map((e) => [named.id(e), e]));
    return [...new Set([...ka.keys(), ...kb.keys()])].filter((k) => canonJson(ka.get(k)) !== canonJson(kb.get(k))).map((k) => `/${path.join('/')}/{${k}}`);
  }
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (obj(a) && obj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => wcDiffPaths(a[k], b[k], [...path, k]));
  return canonJson(a) === canonJson(b) ? [] : [`/${path.join('/')}`];
}

// ---------------------------------------------------------------------------
// the rig stage
// ---------------------------------------------------------------------------

/** The fixture config through the loader, so every control starts from a config the loader accepts. */
function rigCfg(edit: (c: Record<string, unknown>) => void = () => {}): CharacterConfig {
  const c = rigConfig();
  edit(c);
  return parseConfig(c);
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

// ---------------------------------------------------------------------------
// turned chains (issue #73): the setup pose's world, and the render against the flat form
// ---------------------------------------------------------------------------

/**
 * The largest per-frame max |d| (levels, over RGBA) allowed between a build
 * and its flat form (`flattenRig`) rendered by the installed rigc, setup pose
 * and every idle frame. Measured, not chosen: on the two public examples the
 * oriented build against its flat form is at most 1 level on the setup pose
 * and every idle frame but one — sample's idle frame 30, one opaque pixel 2
 * levels apart in blue — under rigc's core poser and spine-core alike, with
 * every bone origin and attachment vertex within 8.21e-5 world units (demo;
 * 4.62e-5 sample) and every bone origin as far from its landmark in both
 * forms. Inferred, not traced: two 8-bit roundings flipping together on a
 * float32 posing path that differs in the last bits. A ceiling of 1 fails the
 * 2 measured; 2 is that figure, so a 3-level pixel is over it.
 */
const FLAT_FORM_RENDER_CEILING = 2;

/** (-180, 180], test-side: the angle a region is drawn at. */
function wrapDegrees(d: number): number {
  const v = ((d % 360) + 360) % 360;
  return v > 180 ? v - 360 : v;
}

interface FlatFormRender {
  /** What was rendered: `still` (the setup pose) and/or `idle`. */
  anims: readonly string[];
  frames: number;
  /** The largest per-frame max |d|, in levels. */
  max: number;
  /** Pixels at exactly 1 level, and above 1, over every frame. */
  at1: number;
  over1: number;
  /** Each frame above 1 level, as `<set>/<file> <max>/<px above 1>`. */
  overFrames: string[];
}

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

export function flatFormRender(dir: string, rigA: RigSpec, rigB: RigSpec, motion: unknown, images: string, anims: readonly string[] = ['still', 'idle']): FlatFormRender | string {
  const plainA = withoutPhysics(rigA as unknown as Record<string, unknown>, motion as Record<string, unknown>);
  const plainB = withoutPhysics(rigB as unknown as Record<string, unknown>, motion as Record<string, unknown>);
  const a = (plainA === null ? rigA : plainA.rig) as unknown as RigSpec;
  const b = (plainB === null ? rigB : plainB.rig) as unknown as RigSpec;
  const m = JSON.parse(JSON.stringify(plainA === null ? motion : plainA.motion)) as { animations: Record<string, unknown> };
  m.animations.still = { duration: 0.1, loop: true, note: 'the setup pose', tracks: [{ bone: a.bones[0].name, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.1, v: [0] }] }] };
  const rigc = suiteRigc();
  const sets: Record<string, string[]> = {};
  for (const [name, rig] of [['a', a], ['b', b]] as const) {
    const d = join(dir, name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'rig.json'), rigJsonText({ ...rig, images }));
    writeFileSync(join(d, 'motion.json'), rigJsonText(m));
    const buildBegan = performance.now();
    const built = spawnSync(rigc, ['build', '--rig', join(d, 'rig.json'), '--motion', join(d, 'motion.json'), '--out', join(d, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (rigA.name === 'validation_painting') validationProducerReceipt(validationScope(ROOT).cache, 'flat:build:' + name, (performance.now() - buildBegan) / 1000, built.status);
    if (built.status !== 0) {
      const why = `${built.stdout ?? ''}${built.stderr ?? ''}`.split('\n').filter((l) => /FAIL|rror/.test(l)).slice(0, 2);
      return `${name}: rigc build exit ${built.status}: ${why.join(' | ')}`;
    }
    for (const anim of anims) {
      const renderBegan = performance.now();
      const r = spawnSync(rigc, ['render', '--candidate', join(d, 'build'), '--animation', anim, '--fps', String(anim === 'still' ? 10 : IDLE_FPS), '--max', String(IDLE_MAX_PX), '--out', join(d, anim)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      if (rigA.name === 'validation_painting') validationProducerReceipt(validationScope(ROOT).cache, 'flat:render:' + name + ':' + anim, (performance.now() - renderBegan) / 1000, r.status);
      if (r.status !== 0) return `${name}: rigc render ${anim} exit ${r.status}`;
      const sub = readdirSync(join(d, anim)).find((n) => n === anim || n.startsWith(`${anim}@`));
      if (sub === undefined) return `${name}: rigc render ${anim} wrote no frame directory`;
      sets[`${name}/${anim}`] = readdirSync(join(d, anim, sub))
        .filter((f) => /^f\d+\.png$/.test(f))
        .sort()
        .map((f) => join(d, anim, sub, f));
    }
  }
  const out: FlatFormRender = { anims, frames: 0, max: 0, at1: 0, over1: 0, overFrames: [] };
  for (const anim of anims) {
    const fa = sets[`a/${anim}`];
    const fb = sets[`b/${anim}`];
    if (fa.length === 0 || fa.length !== fb.length) return `${anim}: ${fa.length} frame(s) against ${fb.length}`;
    for (let i = 0; i < fa.length; i++) {
      const pa = readPng(fa[i]);
      const pb = readPng(fb[i]);
      // The render fits its grid to what is drawn, so a moved part can change the frame's size: no pixel is then comparable, and the frame counts as 255 levels apart.
      if (pa.width !== pb.width || pa.height !== pb.height) {
        out.frames++;
        out.max = 255;
        out.overFrames.push(`${anim}/${fa[i].split('/').pop()} ${pa.width}x${pa.height} against ${pb.width}x${pb.height}`);
        continue;
      }
      let fmax = 0;
      let fover = 0;
      let firstBad = '';
      for (let p = 0; p < pa.width * pa.height; p++) {
        let d = 0;
        for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(pa.data[p * 4 + c] - pb.data[p * 4 + c]));
        if (d === 1) out.at1++;
        if (d > 1) { fover++; if (firstBad === '') firstBad = ` at ${p % pa.width},${Math.floor(p / pa.width)} rgba ${Array.from(pa.data.subarray(p * 4, p * 4 + 4))} vs ${Array.from(pb.data.subarray(p * 4, p * 4 + 4))}`; }
        fmax = Math.max(fmax, d);
      }
      out.frames++;
      out.over1 += fover;
      out.max = Math.max(out.max, fmax);
      if (fmax > 1) out.overFrames.push(`${anim}/${fa[i].split('/').pop()} ${fmax}/${fover}${firstBad}`);
    }
  }
  return out;
}

function flatFormLine(r: FlatFormRender | string): string {
  if (typeof r === 'string') return `not compared: ${r}`;
  return `${r.frames} frame(s) (${r.anims.map((a) => (a === 'still' ? 'setup pose' : a)).join(' + ')}), max |d| ${r.max} level(s), ${r.at1} px at 1, ${r.over1} px above 1${r.overFrames.length > 0 ? ` (${r.overFrames.join(', ')})` : ''}`;
}

export function runBoundaryDepthChecks(dir: string, say: (name: string, ok: boolean, detail: string) => void, compiled = true, gates = true): void {
  runBoundaryDepthChecksImpl({ buildRig, codes, refusals, resolveRigImport }, dir, say, compiled, gates);
}

function runRigSuite(): number {
  return runRigSuiteImpl({
    autoRigConfig, buildRig, clothBuild, clothMask, codes, constraintRender, filesUnder,
    fixtureChildDiagnostics, FLAT_FORM_RENDER_CEILING, flatFormLine, flatFormRender, lastLines,
    POSE_BAR, proposalConfig, readJsonAt, readJsonFile, readPartSet, refusals, resolveRigImport,
    RIGC_PACKAGE, rigCfg, ROOT, runCli, spawnRigc, suiteRigc, temp, tipGap, withRecords,
    wrapDegrees, writeProposeFixture, writeRigFixture,
  });
}

export type { FixtureCaseReporter, GeometryBone };

export type RigSuiteDependencies = {
  autoRigConfig: typeof autoRigConfig;
  buildRig: typeof buildRig;
  clothBuild: typeof clothBuild;
  clothMask: typeof clothMask;
  codes: typeof codes;
  constraintRender: typeof constraintRender;
  filesUnder: typeof filesUnder;
  fixtureChildDiagnostics: typeof fixtureChildDiagnostics;
  FLAT_FORM_RENDER_CEILING: typeof FLAT_FORM_RENDER_CEILING;
  flatFormLine: typeof flatFormLine;
  flatFormRender: typeof flatFormRender;
  lastLines: typeof lastLines;
  POSE_BAR: typeof POSE_BAR;
  proposalConfig: typeof proposalConfig;
  readJsonAt: typeof readJsonAt;
  readJsonFile: typeof readJsonFile;
  readPartSet: typeof readPartSet;
  refusals: typeof refusals;
  resolveRigImport: (specifier: string) => string;
  RIGC_PACKAGE: typeof RIGC_PACKAGE;
  rigCfg: typeof rigCfg;
  ROOT: typeof ROOT;
  runCli: typeof runCli;
  spawnRigc: typeof spawnRigc;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  tipGap: typeof tipGap;
  withRecords: typeof withRecords;
  wrapDegrees: typeof wrapDegrees;
  writeProposeFixture: typeof writeProposeFixture;
  writeRigFixture: typeof writeRigFixture;
};

function resolveRigImport(specifier: string): string {
  return import.meta.resolve(specifier);
}

/** One bone's world transform in a `rigc-geometry/1` frame. */
interface GeometryBone {
  name: string;
  a: number;
  b: number;
  c: number;
  d: number;
  worldX: number;
  worldY: number;
}

/**
 * The bar a posed position or angle is held to when the definition says it is
 * exact: 1e-4 (rig units, or degrees). rigc writes every number as a float32
 * (`f32` in its compile), and the fixture's world coordinates stay inside
 * |30|, where a float32 step is 2^-19, about 1.9e-6 — so the bar is about 50
 * steps, and the misses the controls plant (2.58 units, a turned bone's whole
 * angle) are four orders above it.
 */
const POSE_BAR = 1e-4;

/**
 * A config through the `rig` command, then, if it is green, its `rig.json`
 * built and its idle rendered by the installed rigc with `--geometry`: every
 * bone's world transform in every idle frame. `edit` changes the written
 * rig.json before the build (a planted shape the rig stage would not write).
 */
function constraintRender(dir: string, config: Record<string, unknown>, idleKeys: 'ctl' | 'direct', edit?: (rig: RigSpec) => RigSpec): { status: number; out: string; rig: RigSpec | null; build: string; frames: Array<Map<string, GeometryBone>> | string } {
  const f = writeRigFixture(dir, config);
  const outDir = join(dir, 'out');
  const cli = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', outDir, '--idle-keys', idleKeys]);
  if (cli.status !== 0) return { status: cli.status, out: cli.out, rig: null, build: '', frames: 'the rig stage refused' };
  let rig = JSON.parse(readFileSync(join(outDir, 'rig.json'), 'utf8')) as RigSpec;
  if (edit !== undefined) {
    rig = edit(rig);
    writeFileSync(join(outDir, 'rig.json'), rigJsonText(rig));
  }
  const rigc = suiteRigc();
  const built = spawnSync(rigc, ['build', '--rig', join(outDir, 'rig.json'), '--motion', join(outDir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const buildOut = `${built.stdout ?? ''}${built.stderr ?? ''}`;
  if (built.status !== 0) return { status: cli.status, out: cli.out, rig, build: buildOut, frames: `rigc build exit ${built.status}` };
  const r = spawnSync(rigc, ['render', '--candidate', join(dir, 'build'), '--animation', 'idle', '--fps', String(IDLE_FPS), '--geometry', '--out', join(dir, 'render')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) return { status: cli.status, out: cli.out, rig, build: buildOut, frames: `rigc render exit ${r.status}` };
  const g = JSON.parse(readFileSync(join(dir, 'render', 'idle', GEOMETRY_FILE), 'utf8')) as { frames: Array<{ bones: GeometryBone[] }> };
  return { status: cli.status, out: cli.out, rig, build: buildOut, frames: g.frames.map((fr) => new Map(fr.bones.map((b) => [b.name, b]))) };
}

/** The largest per-frame distance between a bone's tip (origin + length along its x axis) and another bone's origin. */
function tipGap(frames: Array<Map<string, GeometryBone>>, bone: string, length: number, target: string): number {
  let worst = 0;
  for (const fr of frames) {
    const b = fr.get(bone) as GeometryBone;
    const t = fr.get(target) as GeometryBone;
    worst = Math.max(worst, Math.hypot(b.worldX + length * b.a - t.worldX, b.worldY + length * b.c - t.worldY));
  }
  return worst;
}

// ---------------------------------------------------------------------------
// the propose stage
// ---------------------------------------------------------------------------

function boneAt(bones: readonly BoneEntry[], name: string): string {
  const b = bones.find((e) => ('name' in e ? e.name : e.chain) === name);
  if (b === undefined) return 'absent';
  return 'chain' in b ? `${JSON.stringify(b.points)}->${JSON.stringify(b.tip)}` : JSON.stringify(b.at);
}

/** A proposal as a config the loader accepts: the plan is the parts themselves. */
function proposalConfig(parts: readonly ProposeFixturePart[], prop: Proposal): Record<string, unknown> {
  return {
    key: 'fixture',
    assemble: { rig_scale: 1, plan: parts.map((p) => [p.name, ...p.from.split(':')]) },
    bones: prop.bones,
    meshes: prop.meshes,
    regions: prop.regions,
    ...(prop.limbs === undefined ? {} : { limbs: prop.limbs }),
    motion: prop.motion,
  };
}

export function runWindRiderCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dir: string): void {
  runWindRiderCasesImpl(say, dir, { ROOT, buildRig, codes, readPartSet, refusals, sampleBuild, sampleScratchConfig, validationHole });
}

function runProposeSuite(): number {
  return runProposeSuiteImpl({
    ROOT, basisMismatch, boneAt, buildRig, codes, failLines, jointNoteLines, placementRow, poseJoints,
    proposalConfig, readJsonAt, readJsonFile, readPartSet, refusals, runCli, sampleBuild, sampleScratchConfig,
    spawnRigc, suiteRigc, temp, validationHole, writeProposeFixture, writeRigFixture, writeWrapperFixture,
  });
}

// ---------------------------------------------------------------------------
// external keypoints in propose (issue #75): the three generated poses
// ---------------------------------------------------------------------------

/** A keypoint file as JSON, editable before it is read. */
export type KeypointJson = Record<string, unknown> & { people: Array<{ id: string; joints: Record<string, unknown> }> };

/** A pose's hand-written keypoint file, edited, through the loader and the overlay's map — what `propose --keypoints` hands the proposer. */
function poseJoints(name: PoseName, edit: (k: KeypointJson) => void = () => {}): RigJoints {
  const raw = structuredClone(POSES[name].keypoints) as KeypointJson;
  edit(raw);
  const f = parseKeypoints(raw, `${name}.json`);
  return toRigJoints(f, f.people[0], POSES[name].rig.w, POSES[name].rig.h);
}

/** The notes `--keypoints` added: everything from the `keypoints:` header on. */
function jointNoteLines(p: Proposal): string[] {
  const i = p.notes.findIndex((n) => n.startsWith('keypoints: '));
  return i < 0 ? [] : p.notes.slice(i);
}

// ---------------------------------------------------------------------------
// the keypoint file and the door (issue #75)
// ---------------------------------------------------------------------------

function runPaintingSuite(): number {
  return runPaintingSuiteImpl(runCli);
}

function runKeypointsSuite(): number {
  return runKeypointsSuiteImpl({
    ROOT, codes, jointNoteLines, poseJoints, proposalConfig, readPartSet, refusals, runCli, temp, writeProposeFixture,
  });
}

function runProposeCorpusSuite(): number | null {
  return runProposeCorpusSuiteImpl(ROOT, validationHole);
}

function readJsonFile(path: string): Record<string, unknown> | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
}

// The signed wire contract, independent of the producer's classifier and legacy reader.
const CHECK_SKIP_REASONS = {
  gate: [],
  loop: ['no-idle', 'physics-omitted'],
  seam: ['no-parts'],
  BREATH_VISIBLE: ['no-idle', 'no-parts', 'no-eligible-region', 'no-reading'],
  BLINK_NO_HOLE: ['no-idle', 'no-parts', 'no-eye-parts', 'no-blink-track', 'no-reading'],
  CHAIN_LAG: ['no-idle', 'no-comparable-tracks'],
  TIP_OVER_ROOT: ['no-idle', 'no-parts', 'no-swing-parts', 'no-reading'],
  STILL_REGIONS_DARK: ['no-idle', 'no-parts', 'no-eligible-region', 'no-reading'],
  TEXTURE_STRETCH: ['no-idle', 'no-reading', 'no-meshes', 'no-visible-meshes'],
  ANIMATIONS_DO_NOT_FOLD: ['no-animation'],
  FEET_STAY_LEVEL: ['no-animation', 'no-parts', 'no-hanging-footwear', 'no-posed-footwear'],
  STRESS_OFF_CHAIN: ['no-idle', 'no-parts', 'no-handwear', 'no-readable-binding'],
  LIMB_ONE_BONE: ['no-parts', 'no-limb-segments'],
  SEAM_OVER_RANGE: ['no-parts', 'no-joint-range'],
  ART_JOINT_DISTANCE: ['undeclared', 'no-limit'],
  CUT_JOINT_MATERIAL: ['undeclared'],
  SETUP_MATCHES_PAINTING: ['undeclared', 'no-limit'],
  BOUNDARY_COLOUR_STEP: ['undeclared'],
  BEHIND_PART_SEAMS: ['undeclared', 'no-complete-threshold-reading'],
  SEAM_OVER_MOTION: ['no-root-gate', 'no-animation', 'no-complete-root-reading'],
} as const satisfies Record<string, readonly string[]>;
type CheckBarId = keyof typeof CHECK_SKIP_REASONS;

function checkBarOutcomes(fig: Record<string, unknown> | null): Record<string, unknown> {
  return isDriveRecord(fig?.bar_outcomes) ? fig.bar_outcomes : {};
}

function checkBarIs<Id extends CheckBarId>(fig: Record<string, unknown> | null, id: Id, wanted: 'PASS' | 'FAIL' | (typeof CHECK_SKIP_REASONS)[Id][number]): boolean {
  const outcome = wanted === 'PASS' || wanted === 'FAIL' ? { status: wanted } : { status: 'SKIP', reason: wanted };
  return JSON.stringify(checkBarOutcomes(fig)[id]) === JSON.stringify(outcome);
}

/** Compare the reported Core object and its endpoints to the take shipped by check or compose. */
function shippedLoopSeamFaults(checkDir: string, fig: Record<string, unknown> | null, cap: number): string[] {
  const idleDir = join(checkDir, 'idle_frames');
  const frames = readJsonFile(join(idleDir, 'frames.json'));
  const sets: unknown[] = Array.isArray(frames?.sets) ? frames.sets : [];
  const [set] = sets;
  if (sets.length !== 1 || !isDriveRecord(set) || typeof set.dir !== 'string') return ['missing shipped idle set'];
  const seam = fig?.loop_seam;
  if (!isDriveRecord(seam)) return ['missing check.json loop_seam'];
  const core = readJsonFile(join(idleDir, set.dir, 'loop-seam.json'));
  const faults: string[] = [];
  if (JSON.stringify(seam) !== JSON.stringify(core)) faults.push('differs from shipped Core report');
  if (seam.spec !== 'rigc-loop-seam/1' || seam.status !== 'met' || seam.animation !== 'idle' || set.animation !== 'idle' ||
      seam.fps !== IDLE_FPS || seam.fps !== set.fps || typeof seam.period !== 'number' || seam.period <= 0 || seam.period !== set.duration ||
      JSON.stringify(seam.viewport) !== JSON.stringify(frames?.viewport)) faults.push('schema, verdict or take identity');
  const bar = seam.bar;
  if (!isDriveRecord(bar) || bar.channelDelta !== 255 || bar.pixelsAbove !== 0 || seam.cap !== cap) faults.push('declared bar or cap');
  const series: unknown[] = Array.isArray(seam.series) ? seam.series : [];
  const [row] = series;
  if (series.length !== 1 || !isDriveRecord(row) || seam.warmup !== 0 || row.warmup !== 0 ||
      seam.pixelsAbove !== 0 || row.pixelsAbove !== 0 || seam.differingPixels !== row.differingPixels ||
      seam.maxChannelDelta !== row.maxChannelDelta) faults.push('first passing warm-up or series');
  for (const [name, filename, time] of [['first', 'f0000.png', 0], ['wrap', 'loop-wrap.png', seam.period]] as const) {
    const endpoint = seam[name];
    const filenameOnDisk = join(idleDir, set.dir, filename);
    if (!isDriveRecord(endpoint) || endpoint.path !== `${set.dir}/${filename}` || endpoint.time !== time ||
        (name === 'wrap' && endpoint.encoding !== 'png') || !existsSync(filenameOnDisk) ||
        endpoint.sha256 !== createHash('sha256').update(readFileSync(filenameOnDisk)).digest('hex')) faults.push(`${name} path, time or SHA-256`);
  }
  return faults;
}

function failedCheckBars(fig: Record<string, unknown> | null): string[] {
  return Object.entries(checkBarOutcomes(fig)).filter(([, outcome]) => isDriveRecord(outcome) && outcome.status === 'FAIL').map(([id]) => id);
}

function checkRequirementStatuses(fig: Record<string, unknown> | null): Record<string, unknown> {
  const requirements = fig?.requirements;
  if (!isDriveRecord(requirements) || !isDriveRecord(requirements.lines)) return {};
  return Object.fromEntries(Object.entries(requirements.lines).map(([id, line]) => [id, isDriveRecord(line) ? line.status : undefined]));
}

function checkBuildMatchesModel(reportPath: string, modelPath: string): boolean {
  const fig = readJsonFile(reportPath);
  if (!isDriveRecord(fig?.build) || typeof fig.build.model_sha256 !== 'string' || !existsSync(modelPath)) return false;
  return fig.build.model_sha256 === createHash('sha256').update(readFileSync(modelPath)).digest('hex');
}

function buildReportForwardProblem(checkOut: string, rigDir: string): string | null {
  const reportPath = join(checkOut, BUILD_REPORT_FILE);
  if (!existsSync(reportPath)) return `BUILD_REPORT_FORWARD: ${reportPath} — file does not exist; rigc build --report ${BUILD_REPORT_FILE} is required`;
  const report = readJsonFile(reportPath);
  if (report?.spec !== 'build-report/1' || report.command !== 'build') {
    return `BUILD_REPORT_FORWARD: ${reportPath} — spec=${JSON.stringify(report?.spec)} command=${JSON.stringify(report?.command)}; spec "build-report/1" and command "build" are required`;
  }
  const gates = Array.isArray(report.gates) ? report.gates.filter(isDriveRecord) : [];
  if (gates.length !== 2 || !gates.every((g) => Array.isArray(g.passed) && g.passed.length > 0 && Array.isArray(g.failures) && g.failures.length === 0)) {
    return `BUILD_REPORT_FORWARD: ${reportPath} gates[] — ${gates.length} gate(s) (${gates.map((g) => `passed=${Array.isArray(g.passed) ? g.passed.length : 'invalid'},failures=${Array.isArray(g.failures) ? g.failures.length : 'invalid'}`).join('; ')}); 2 passing gates (compile and packed) are required`;
  }
  if (!Array.isArray(report.pack) || report.pack.length === 0) {
    return `BUILD_REPORT_FORWARD: ${reportPath} pack[] — non-empty packed page list is required`;
  }
  const reportSha = createHash('sha256').update(readFileSync(reportPath)).digest('hex');
  const runPath = join(checkOut, 'build', 'run.json');
  if (!existsSync(runPath)) return `BUILD_REPORT_FORWARD: ${runPath} — file does not exist`;
  const run = readJsonFile(runPath);
  if (run?.spec !== 'rigc-run/1' || run.command !== 'build') {
    return `BUILD_REPORT_FORWARD: ${runPath} — spec=${JSON.stringify(run?.spec)} command=${JSON.stringify(run?.command)}; spec "rigc-run/1" and command "build" are required`;
  }
  const inputs = Array.isArray(run.inputs) ? run.inputs.filter(isDriveRecord) : [];
  const rigSha = createHash('sha256').update(readFileSync(join(rigDir, 'rig.json'))).digest('hex');
  const motionSha = createHash('sha256').update(readFileSync(join(rigDir, 'motion.json'))).digest('hex');
  const rigEntry = inputs.find((entry) => entry.role === 'rig');
  const motionEntry = inputs.find((entry) => entry.role === 'motion');
  if (rigEntry?.sha256 !== rigSha || motionEntry?.sha256 !== motionSha) {
    return `BUILD_REPORT_FORWARD: ${runPath} inputs[] — rig=${String(rigEntry?.sha256)} motion=${String(motionEntry?.sha256)}; expected rig=${rigSha} motion=${motionSha}`;
  }
  const outputs = Array.isArray(run.outputs) ? run.outputs.filter(isDriveRecord) : [];
  const reportOut = outputs.find((entry) => entry.path === `../${BUILD_REPORT_FILE}`);
  if (reportOut === undefined) {
    return `BUILD_REPORT_FORWARD: ${runPath} outputs[] — lacks ../${BUILD_REPORT_FILE}; --report was not forwarded to rigc build`;
  }
  if (reportOut.sha256 !== reportSha) {
    return `BUILD_REPORT_FORWARD: ${runPath} outputs[../${BUILD_REPORT_FILE}].sha256 — ${String(reportOut.sha256)} found; ${reportSha} on disk is required`;
  }
  return null;
}

function checkOutcomeFaults(fig: Record<string, unknown> | null): string[] {
  if (fig === null) return ['missing completed report'];
  const faults: string[] = [];
  const keys = Object.keys(fig);
  if (fig.spec !== 'rig-parts-check/1' || keys.slice(0, 3).join(',') !== 'spec,bar_outcomes,build' || keys.at(-1) !== 'PASS') faults.push('version or top-level order');
  if (!isDriveRecord(fig.build) || Object.keys(fig.build).join(',') !== 'model_sha256' || typeof fig.build.model_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(fig.build.model_sha256)) faults.push('build.model_sha256');
  const bars = checkBarOutcomes(fig);
  if (Object.keys(bars).join(',') !== Object.keys(CHECK_SKIP_REASONS).join(',')) faults.push('bar ids or order');
  for (const [id, reasons] of Object.entries(CHECK_SKIP_REASONS)) {
    const outcome = bars[id];
    if (!isDriveRecord(outcome)) { faults.push(`${id}: missing outcome`); continue; }
    const fields = Object.keys(outcome).join(',');
    const allowed: readonly string[] = reasons;
    if (outcome.status === 'SKIP' && fields === 'status,reason' && typeof outcome.reason === 'string' && allowed.includes(outcome.reason)) continue;
    if ((outcome.status === 'PASS' || outcome.status === 'FAIL') && fields === 'status') continue;
    faults.push(`${id}: ${JSON.stringify(outcome)}`);
  }
  const statuses = Object.values(checkRequirementStatuses(fig));
  if (statuses.some(status => status !== 'PASS' && status !== 'FAIL' && status !== 'NOT MEASURABLE')) faults.push('requirement status');
  const passes = failedCheckBars(fig).length === 0 && statuses.every(status => status === 'PASS');
  if (fig.PASS !== passes) faults.push('overall verdict');
  return faults;
}

function onlyFailedCheckBar(fig: Record<string, unknown> | null, id: CheckBarId): boolean {
  return fig?.PASS === false && failedCheckBars(fig).join(',') === id &&
    Object.values(checkRequirementStatuses(fig)).every(status => status === 'PASS');
}

function reportCheckBarPlant<Id extends CheckBarId>(
  say: FixtureCaseReporter, name: string, id: Id, failed: string, control: string, expected: 'PASS' | (typeof CHECK_SKIP_REASONS)[Id][number],
): void {
  const red = readJsonFile(failed);
  const green = readJsonFile(control);
  say(name, onlyFailedCheckBar(red, id) && checkBarIs(green, id, expected) && green?.PASS === true,
    JSON.stringify({ control: checkBarOutcomes(green)[id], failed: failedCheckBars(red) }),
    'Compare the completed reports from the existing positive control and the isolated bar defect.');
}

function checkLegacyProjection(fig: Record<string, unknown>): Record<string, unknown> {
  const { spec: _spec, bar_outcomes: _outcomes, build: _build, ...legacy } = fig;
  return legacy;
}

/** A judgement line's status in a check.json read back, or null. */
function lineStatus(fig: Record<string, unknown> | null, name: string): string | null {
  const l = fig?.[name];
  return typeof l === 'object' && l !== null && 'status' in l ? String((l as { status: unknown }).status) : null;
}

function failLine(out: string, code: string): string | null {
  return out.split('\n').find((l) => l.startsWith(`  FAIL  ${code}`)) ?? null;
}

/**
 * Issue #570: AUTHORING's recipe *planted feet on a parts figure*, its three json blocks — the config fragment,
 * `dance.json` and `feet.json` — read out of the guide and built as written on the figure the guide names: on the
 * 64x64 flat painting at scale 1 (a run pixel is a rig pixel), one `legwear` layer, two legs x 30..37 and 44..51 over
 * rows 12..49 joined by a band over rows 6..11 (one island), and one `footwear` layer, two shoes x 29..38 and 43..52
 * over rows 50..54. By hand, each leg is 44 px of bone, hip (34, 6) or (48, 6) to ankle (34, 50) or (48, 50):
 *
 * - The recipe: at t = 1 s the hip stands 3 px aside and 0 down, so the ankle lies sqrt(44^2 + 3^2) = 44.102154 px
 *   from the hip joint and the solver stretches the leg straight — the tip misses its stage point by 0.102154 px, the
 *   largest over the dance (at t = 0.5 s the hip has sunk 3 px, so the target is in reach). Each contact reads that,
 *   under its 0.5 px bar.
 * - The targets under the shins: the loader refuses both iks by name, and nothing is built.
 * - No ik: the shins ride the hip, so each tip travels as the hip does; its largest offset is at t = 0.5 s, (1.5, -3),
 *   sqrt(1.5^2 + 3^2) = 3.354102 px (between keys the offset is (3t, 3(1 - |2t - 1|)) over the first second, largest
 *   at the sink, and the same each second after).
 * - The knee: `leg_r`'s bendPositive true bends it outward (image left); drawn 1 px inward (x 35) the setup pose
 *   turns it over and the seam bar fails, drawn 1 px outward (x 33) it builds green.
 * - The outline uncut: without `maxEdge` each leg's side is one long edge, and the slivers fold in the dance.
 */
const FEET_HEADING = '### Recipe: planted feet on a parts figure';

/** The public synthetic recipe CK540 builds; TY21 holds the guide's parsed payloads to these values. */
function plantedFeetRecipeFixture(): [Record<string, unknown>, Record<string, unknown>, Record<string, unknown>] {
  return [
    {
      "bones": [
        { "name": "hip", "parent": "root", "at": [41, 4] },
        { "chain": "leg_r", "parent": "hip", "points": [[34, 6], [34, 28]], "tip": [34, 50] },
        { "chain": "leg_l", "parent": "hip", "points": [[48, 6], [48, 28]], "tip": [48, 50] },
        { "name": "foot_r", "parent": "root", "at": [34, 50] },
        { "name": "foot_l", "parent": "root", "at": [48, 50] }
      ],
      "constraints": [
        { "type": "ik", "name": "leg_r_ik", "bones": ["leg_r0", "leg_r1"], "target": "foot_r", "bendPositive": true },
        { "type": "ik", "name": "leg_l_ik", "bones": ["leg_l0", "leg_l1"], "target": "foot_l", "bendPositive": false }
      ],
      "meshes": {
        "legwear": { "contour": { "tolerance": 1, "margin": 1, "spacing": 4, "maxEdge": 4 }, "r": 4, "segments": ["leg_r", "leg_l"] }
      },
      "regions": { "shoes": "root" },
      "motion": {
        "duration": 1,
        "tracks": [{ "bone": "hip", "prop": "translatey", "amp": 0.5, "period": 1, "phase": 0, "base": 0.5 }],
        "animations_from": "dance.json"
      },
      "requirements": "feet.json"
    },
    {
      "spec": "rigc-motion/1",
      "animations": {
        "dance": {
          "duration": 4,
          "loop": true,
          "tracks": [
            { "bone": "hip", "property": "translatex", "keys": [{ "t": 0, "v": [0] }, { "t": 1, "v": [3] }, { "t": 2, "v": [0] }, { "t": 3, "v": [-3] }, { "t": 4, "v": [0] }] },
            { "bone": "hip", "property": "translatey", "keys": [{ "t": 0, "v": [0] }, { "t": 0.5, "v": [-3] }, { "t": 1, "v": [0] }, { "t": 1.5, "v": [-3] }, { "t": 2, "v": [0] }, { "t": 2.5, "v": [-3] }, { "t": 3, "v": [0] }, { "t": 3.5, "v": [-3] }, { "t": 4, "v": [0] }] }
          ]
        }
      }
    },
    {
      "spec": "spine-parts-requirements/1",
      "fps": 12,
      "requirements": [
        { "name": "RIGHT_ANKLE_STAYS", "kind": "contact", "animation": "dance", "bone": "leg_r1", "point": "tip", "target": { "stage": [34, 50] }, "within_px": 0.5 },
        { "name": "LEFT_ANKLE_STAYS", "kind": "contact", "animation": "dance", "bone": "leg_l1", "point": "tip", "target": { "stage": [48, 50] }, "within_px": 0.5 }
      ]
    }
  ];
}

/** The recipe's json blocks, in the order the guide writes them, from its heading to the next heading. */
function feetRecipeBlocks(guide: string): string[] {
  const at = guide.indexOf(`\n${FEET_HEADING}`);
  if (at === -1) return [];
  const end = guide.slice(at + 1).search(/\n#{2,3} /);
  const section = end === -1 ? guide.slice(at) : guide.slice(at, at + 1 + end);
  return [...section.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]);
}

/** Locate a JSON leaf in supplied bytes, for a source-line refusal or in-memory stale-field plant. */
function recipeJsonField(text: string, field: string): { from: number; to: number } | null {
  const source = ts.parseJsonText('recipe.json', text), statement = source.statements[0];
  let node: ts.Node | undefined = statement !== undefined && ts.isExpressionStatement(statement) ? statement.expression : undefined;
  for (const part of field.match(/[^.[\]]+/g) ?? []) {
    if (node !== undefined && ts.isObjectLiteralExpression(node)) {
      const property: ts.ObjectLiteralElementLike | undefined = node.properties.find((p) => ts.isPropertyAssignment(p) && (ts.isStringLiteral(p.name) || ts.isIdentifier(p.name)) && p.name.text === part);
      node = property !== undefined && ts.isPropertyAssignment(property) ? property.initializer : undefined;
    } else if (node !== undefined && ts.isArrayLiteralExpression(node) && /^\d+$/.test(part)) node = node.elements[Number(part)];
    else return null;
  }
  return node === undefined ? null : { from: node.getStart(source), to: node.end };
}

/** TY21 keeps the real recipe identical in meaning to the generated payloads CK540 actually builds. */
function feetRecipeFaults(file: string, guide: string): string[] {
  const blocks = feetRecipeBlocks(guide), heading = guide.indexOf(FEET_HEADING);
  const headingLine = heading < 0 ? 1 : guide.slice(0, heading).split('\n').length;
  if (blocks.length !== 3) return [`${file}:${headingLine} planted-feet recipe has ${blocks.length} JSON blocks; 3 generated payloads are required`];
  const expected = plantedFeetRecipeFixture(), faults: string[] = [];
  let cursor = heading;
  for (const [i, block] of blocks.entries()) {
    const at = guide.indexOf(block, cursor); cursor = at + block.length;
    let actual: unknown;
    try { actual = JSON.parse(block) as unknown; }
    catch { faults.push(`${file}:${guide.slice(0, at).split('\n').length} planted-feet recipe block ${i + 1} is not JSON`); continue; }
    for (const field of jsonDifferences(expected[i], actual)) {
      const range = recipeJsonField(block, field), line = guide.slice(0, at + (range?.from ?? 0)).split('\n').length;
      faults.push(`${file}:${line} planted-feet recipe block ${i + 1} field ${field} differs from the generated fixture`);
    }
  }
  return faults;
}

/** One bone's world transform, or one slot's posed vertices, as rigc's `render --geometry` writes them. */
export interface RiderPose {
  bones: Array<{ name: string; a: number; b: number; c: number; d: number; worldX: number; worldY: number }>;
  attachments: Array<{ slot: string; vertices?: number[] }>;
}

/**
 * The cloth fixture (fixtures/cloth.ts) proposed with its recipe, its proposal written as a config (`constraints`
 * with the rest, each edited by `edit`), built by `rig` and read by `check`. Returns the two commands' outputs and the
 * directories; `check` is not run when `rig` refused.
 */
function clothBuild(root: string, label: string, edit: (cs: ConfigConstraint[]) => ConfigConstraint[] = (cs) => cs, extra: Record<string, unknown> = {}): { rig: { status: number; out: string }; check: { status: number; out: string } | null; parts: string; out: string; checkOut: string; config: Record<string, unknown> } {
  const parts = join(root, 'parts');
  if (!existsSync(join(parts, 'parts.json'))) writeProposeFixture(parts, CLOTH_PARTS, CLOTH_RIG);
  const prop = propose(readPartSet(parts), undefined, null, DEFAULT_GRID_RULE, clothRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const config = { ...proposalConfig(CLOTH_PARTS, prop), constraints: edit(prop.constraints ?? []), ...extra };
  const cfgPath = join(root, `${label}.json`);
  writeFileSync(cfgPath, JSON.stringify(config));
  const out = join(root, `rig-${label}`);
  const rig = runCli(['rig', '--config', cfgPath, '--parts', parts, '--out', out]);
  const checkOut = join(root, `check-${label}`);
  const check = rig.status === 0 ? runCli(['check', '--rig', out, '--parts', parts, '--out', checkOut]) : null;
  return { rig, check, parts, out, checkOut, config };
}

function runRequirementsSuite(): number {
  return runRequirementsSuiteImpl({
    codes, refusals, reportCheckBarPlant, runCli, spawnRigc, suiteRigc, temp, writeCheckRig,
  });
}

// ---------------------------------------------------------------------------
// loop: the APNG and GIF encoders, read back by decoders written here
// ---------------------------------------------------------------------------

function runLoopSuite(): number {
  return runLoopSuiteImpl(writeCheckRig, runCli);
}

// ---------------------------------------------------------------------------
// build: the driver, on the generated assemble fixture
// ---------------------------------------------------------------------------

/** `build`'s flags over a fixture directory written by `writeAssembleFixture`. */
function buildArgs(dir: string, out: string, config = 'config.json'): string[] {
  return ['build', '--config', join(dir, config), '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', out];
}

/**
 * A copy of `cfg` with `x-` records written into every object the loader
 * vouches for that the config holds (issue #70): the top level, `assemble`,
 * each `extend_below_crop` and `patches` entry, `seethrough`, each bone entry,
 * each mesh entry, `motion`, each track and the blink — holding an object, an
 * array, a number and null between them, and one named `x-…_note`, which is a
 * record because the record test comes first. Nothing here changes a field.
 * `at` lists every place a record was written, so a control says what its
 * fixture actually held rather than what this function would write.
 */
function withRecords(cfg: Record<string, unknown>): { cfg: Record<string, unknown>; at: string[] } {
  const c = structuredClone(cfg);
  const at: string[] = [];
  const add = (o: unknown, where: string, extra: Record<string, unknown>): void => {
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return;
    Object.assign(o, extra);
    at.push(where);
  };
  const each = (list: unknown, where: string, extra: (i: number) => Record<string, unknown>): void => {
    if (Array.isArray(list)) list.forEach((o, i) => add(o, `${where}[${i}]`, extra(i)));
  };
  const values = (map: unknown, where: string, extra: Record<string, unknown>): void => {
    if (typeof map === 'object' && map !== null) for (const [k, o] of Object.entries(map)) add(o, `${where}.${k}`, extra);
  };
  add(c, 'config', { 'x-status': { gate: 'green', built_with: '0.8.2' }, 'x-seeds_tried': [3, 7], 'x-builds': 2, 'x-reviewed': null, 'x-seed_note': { why: 'a record, not an annotation' } });
  const a = c.assemble as Record<string, unknown> | undefined;
  add(a, 'assemble', { 'x-why': { rig_scale: 'measured off the painting' } });
  each(a?.extend_below_crop, 'extend_below_crop', (i) => ({ 'x-n': i }));
  each(a?.patches, 'patches', () => ({ 'x-from': { issue: 28 } }));
  add(c.seethrough, 'seethrough', { 'x-runs': ['full', 'head'] });
  each(c.bones, 'bones', (i) => ({ 'x-placed': i === 0 ? null : [i] }));
  values(c.meshes, 'meshes', { 'x-grid_was': 4 });
  const m = c.motion as Record<string, unknown> | undefined;
  add(m, 'motion', { 'x-tuned': ['by eye'] });
  each(m?.tracks, 'tracks', () => ({ 'x-was': { amp: 0 } }));
  const blink = m?.blink as Record<string, unknown> | undefined;
  add(blink, 'blink', { 'x-t_was': null });
  values(blink?.still, 'blink.still', { 'x-row_was': 19 });
  return { cfg: c, at };
}

/** The last non-empty lines a run printed. */
function lastLines(out: string, n: number): string[] {
  return out.split('\n').filter((l) => l.trim() !== '').slice(-n);
}

/** The top-level entries of a directory, sorted; none when it is absent. */
function entries(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

function runBuildSuite(): number {
  return runBuildSuiteImpl({
    buildArgs, buildReportForwardProblem, buildRig, checkBarIs, checkBuildMatchesModel, codes,
    entries, failedCheckBars, fixtureInput, lastLines, POSE_BAR, readJsonFile, readPartSet, refusals,
    ROOT, runCli, spawnRigc, suiteRigc, temp, tipGap, treeDiff, treeProductFiles,
    withoutAssemblyConfig, withRecords, wrapDegrees,
  });
}

export type BuildSuiteDependencies = {
  buildArgs: typeof buildArgs;
  buildReportForwardProblem: typeof buildReportForwardProblem;
  buildRig: typeof buildRig;
  checkBarIs: typeof checkBarIs;
  checkBuildMatchesModel: typeof checkBuildMatchesModel;
  codes: typeof codes;
  entries: typeof entries;
  failedCheckBars: typeof failedCheckBars;
  fixtureInput: typeof fixtureInput;
  lastLines: typeof lastLines;
  POSE_BAR: typeof POSE_BAR;
  readJsonFile: typeof readJsonFile;
  readPartSet: typeof readPartSet;
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  runCli: typeof runCli;
  spawnRigc: typeof spawnRigc;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  tipGap: typeof tipGap;
  treeDiff: typeof treeDiff;
  treeProductFiles: typeof treeProductFiles;
  withoutAssemblyConfig: typeof withoutAssemblyConfig;
  withRecords: typeof withRecords;
  wrapDegrees: typeof wrapDegrees;
};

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

/** parts.json's records are named by part in a diff, not by index alone. */
function namedPartsPath(parts: PartsFile, line: string): string {
  return line.replace(/^parts\[(\d+)\]/, (m, i: string) => `${m} ${parts.parts[Number(i)]?.name ?? '?'}`);
}

/** Two text files line by line: the first differing line, or null when equal. */
function firstLineDiff(expected: string, built: string): string | null {
  const a = expected.replace(/\n$/, '').split('\n');
  const b = built.replace(/\n$/, '').split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return `line ${i + 1}: expected ${JSON.stringify(a[i] ?? '(end of file)')}, built ${JSON.stringify(b[i] ?? '(end of file)')}`;
  }
  return null;
}

function readJsonAt(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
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

/** Preserve the historical oracle and declare only issue #986's torso-mode and note changes. */
function expectedContourProposal(ex: string, P: PartSet): Proposal {
  const original = JSON.parse(readFileSync(join(ex, 'proposal.json'), 'utf8')) as Proposal;
  if ((readJsonAt(join(ex, 'config.json')) as { key?: string }).key === 'validation') return original;
  const torso = original.meshes.topwear;
  if (torso === undefined || !('grid' in torso)) throw new Error('the public torso oracle must declare a topwear lattice');
  const rules = figureRules({ parts: [...P.recs] });
  if ('code' in rules) throw new PartsError([rules]);
  const dust = dustOf(P.images.get('topwear') as Raster);
  if ('keep' in dust) throw new Error(dust.keep);
  const onChain = torso.segments.some(segment => typeof segment === 'string' && original.bones.some(b => 'chain' in b && b.chain === segment));
  const meshes = {
    ...original.meshes,
    topwear: {
      contour: { tolerance: rules.tolerance, margin: rules.tolerance, spacing: rules.spacing, maxEdge: rules.spacing, ...(dust.stray === undefined ? {} : { stray: dust.stray }) },
      r: torso.r,
      segments: torso.segments,
      ...(onChain ? { influences: { maxInfluences: null, floor: 'continuous' as const } } : {}),
    },
  };
  const notes = [...original.notes];
  const gridAt = notes.findIndex(note => note.startsWith('mesh spacing:'));
  if (gridAt >= 0) {
    const lattices = Object.keys(original.meshes).filter(name => name !== 'topwear' && 'grid' in original.meshes[name]);
    const gridParts = lattices.map(name => {
      const part = P.recs.find(p => p.name === name);
      if (part === undefined) throw new Error(`the public lattice ${name} must name an assembled part`);
      return [name, partGrid(part)[0]] as const;
    });
    notes.splice(gridAt, 1, ...(gridParts.length === 0 ? [] : [gridNote(figureGrid(P.recs), gridParts)]));
  }
  const draftedNotes = [
    ...(dust.stray === undefined ? [] : [`topwear: contour dust rule leaves out ${dust.dust.length} island(s), ${dust.dust.reduce((sum, pixels) => sum + pixels, 0)} px; contour.stray=${dust.stray}`]),
    'topwear: contour bust omitted for the declared reason: historical fixture: no bust landmarks recorded',
    ...(onChain ? ["topwear: contour segments name a chain. Drafted influences.maxInfluences=null and floor=continuous to avoid the influence cut's weight step across short outline edges (issue #991)"] : []),
  ];
  notes.splice(gridAt < 0 ? notes.length : gridAt, 0, ...draftedNotes);
  return { ...original, meshes, notes };
}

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

function isDriveRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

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
  const vTip = vFig.TIP_OVER_ROOT as { status: string; instrument: string; parts: Array<{ part: string; hang_from?: string; ratio?: number | null; world_ratio?: number | null; root_rig_px?: number; tip_rig_px?: number; unmeasured?: string; travel_floor_rig_px?: number; measured_driver?: string }> };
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
    ? row?.unmeasured === "below half a rig pixel: the motion does not show on the art's own grid" && row.travel_floor_rig_px === TIP_TRAVEL_FLOOR &&
      row.measured_driver === 'none' &&
      typeof row.ratio === 'number' && row.ratio < TIP_RATIO_FLOOR && travels.every(t => t !== null && t.root !== null && t.tip !== null && Math.max(t.root, t.tip) < TIP_TRAVEL_FLOOR) &&
      other?.unmeasured === undefined && typeof other?.ratio === 'number' && other.ratio >= TIP_RATIO_FLOOR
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
  if (skip) for (const defect of ['missing-measured-driver', 'wrong-measured-driver'] as const) {
    const brokenDriver = row === undefined ? undefined : { ...row };
    if (brokenDriver !== undefined) {
      if (defect === 'missing-measured-driver') delete brokenDriver.measured_driver;
      else brokenDriver.measured_driver = 'unavailable';
    }
    say(`CH944_SAMPLE_FEATURE_DEFECT_IS_NAMED[CH906:${defect}]`,
      accepts(row) && !accepts(brokenDriver), `positive ${accepts(row)}; planted row ${JSON.stringify(brokenDriver)} accepted ${accepts(brokenDriver)}`,
      'the actual travel row requires measured driver none; missing or unavailable is refused by the same geometry predicate without changing numeric expectations');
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

/** Native composition over the actual gated sample, with namespace/order defects. */
export function runValidationScenePlants(build: ValidationBuild, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir, { recursive: true });
  const [w, h] = readParts(join(build.out, 'parts.json')).rig_size;
  const body = { canvas: { width: w * 2, height: h }, characters: [{ id: 'left', build: build.out, offset: [0, 0] }, { id: 'right', build: build.out, offset: [w, 0] }], order: ['left', 'right'] };
  const at = join(dir, 'scene.json'); writeFileSync(at, sceneText(body));
  const composed = composeFromFiles(at);
  const good = unprefixedNames(composed.rig, composed.motion, ['left', 'right'], false);
  const damaged = structuredClone(composed.rig);
  const hip = damaged.bones.find(bone => bone.name === 'left:hip');
  if (hip === undefined) throw new Error('namespace defect has no sample hip');
  hip.name = 'hip';
  const badNames = unprefixedNames(damaged, composed.motion, ['left', 'right'], false);
  say('CH946_SAMPLE_NAMESPACE_DEFECT[CH907]', good.length === 0 && badNames.length > 0, `positive ${good.join('; ') || 'all prefixed'}; stripped left:hip ${badNames.join('; ')}`, 'two instances of the same gated sample; same namespace reader');
  const source = readJsonAt(join(build.out, 'rig', 'rig.json')) as RigSpec;
  const wanted = ['left', 'right'].flatMap(id => source.slots.map(slot => id + ':' + slot.name));
  const ordered = composed.rig.slots.map(slot => slot.name);
  const missing = join(dir, 'missing-slot.json'); writeFileSync(missing, sceneText({ ...body, order: ['left:missing-slot', 'left', 'right'] }));
  const refusal = refusals(() => composeFromFiles(missing));
  say('CH946_SAMPLE_DRAW_ORDER_DEFECT[CH909]', ordered.join(',') === wanted.join(',') && refusal?.problems.some(problem => problem.code === 'SCENE_ORDER_RESOLVES') === true,
    `positive ${ordered.length} slots in declared order; missing slot ${codes(refusal)}`, 'actual composition loader names the missing sample slot; no output is emitted');
}

const VALIDATION_FEATURE_FLAG = '--validation-feature';
const VALIDATION_FEATURES = ['contracts', 'authoring', 'readme-plain', 'readme-posed', 'readme-cloth'] as const;
// Retired README units retain their frozen positions, with assertions owned by readme-loop.
const ACTIVE_VALIDATION_FEATURES = ['contracts', 'authoring'] as const;
type ValidationFeature = typeof ACTIVE_VALIDATION_FEATURES[number];

/** Internal child: original reporters are retained in its immutable result, not mixed into another suite's prefix. */
async function validationFeatureMain(group: ValidationFeature, result: string): Promise<void> {
  const input = validationInput(ROOT);
  if (input === null) throw new Error('validation feature input is absent');
  const lines: string[] = [];
  const original = console.log;
  console.log = (...values: unknown[]): void => { lines.push(values.map(String).join(' ')); };
  const { say } = counter();
  const dir = temp('sample-feature');
  try {
    if (group === 'contracts') {
      for (const row of validationContractControls(input, join(dir, 'contracts'))) say(row.name, row.ok, row.detail, 'actual sample positive and its named defect');
      const built = sampleBuild();
      if (built === null) throw new Error('sample disappeared');
      // Reader and statistics controls belong to corpus and mesh-stats respectively.
      runValidationBoundaryProbe(input, built.out, join(dir, 'boundary'), say);
      runValidationScenePlants(built, join(dir, 'scene-plants'), say);
    } else if (group === 'authoring') {
      runWindWriteConfigFromCases(say);
      // Rider, mesh, assemble and ground controls retain their standalone owners.
      const damaged = validationPinholeView(input, join(dir, 'declared-pinhole'));
      const out = join(dir, 'refused');
      const refused = sampleProduction('assemble:declared-pinhole', () => refusals(() => assembleStage({ source: join(damaged, 'inputs', 'painting.png'), full: join(damaged, 'inputs', 'layers', 'full'), head: join(damaged, 'inputs', 'layers', 'head'), config: join(damaged, 'config.json'), requirements: join(input, 'requirements.json') },
        { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite.png'), errorMap: join(out, 'error.png') }, () => {})));
      say('AE04_DECLARED_PINHOLE_DEFECT', refused?.problems.some(problem => problem.code === 'ASSEMBLE_PINHOLES') === true && !existsSync(out), codes(refused), "Declared zero pinholes pass. A private missing-texel derivative SKIPs only with exact documented boxes; declaring that same defect is refused in CH945.");
    }
    writeFileSync(result, JSON.stringify({ group, lines }));
  } finally {
    console.log = original;
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A child preserves each original feature assertion and its full diagnostic in a reviewable result. */
function runValidationFeatureUnit(group: ValidationFeature, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir, { recursive: true });
  const result = join(dir, 'feature.json');
  const child = spawnSync(process.execPath, [import.meta.path, VALIDATION_FEATURE_FLAG, group, '--result', result], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 28 });
  process.stderr.write(child.stderr ?? '');
  if (child.status !== 0 || !existsSync(result)) throw new Error(`sample feature ${group} crashed: ${child.stdout ?? ''}${child.stderr ?? ''}`);
  const record = JSON.parse(readFileSync(result, 'utf8')) as { group: string; lines: string[] };
  const evidence = process.env.RIG_PARTS_VALIDATION_EVIDENCE;
  if (evidence !== undefined) { const target = join(evidence, 'feature-records', group + '.json'); mkdirSync(dirname(target), { recursive: true }); cpSync(result, target); }
  if (record.group !== group || !Array.isArray(record.lines)) throw new Error('sample feature record has the wrong identity');
  let observations = 0;
  for (const line of record.lines) {
    const match = /^  (PASS|FAIL)  (\S+?)(?:: (.*))?$/.exec(line);
    if (match !== null) {
      observations++;
      say(`CH945_SAMPLE_FEATURE[${group}:${match[2]}]`, match[1] === 'PASS', match[3] ?? '', 'original feature reporter executed in its child; positive and named defect are both required');
    } else if (/^\n?── .* ──$/.test(line)) {
      // The child is part of chain, which already owns its one section header.
      continue;
    } else if (/^  WARN  /.test(line)) {
      observations++;
      console.log('  INFO  ' + line.trim());
    } else if (/^  HOLE  /.test(line)) {
      observations++;
      console.log('  SKIP  ' + line.trim());
      console.log('          ⚠️  This is a HOLE in this run.');
    } else {
      if (/^  (SKIP|INFO)  /.test(line)) observations++;
      // Preserve quiet statuses, their HOLE markers and every diagnostic line.
      // Unknown gutters also survive so RunTally can refuse them.
      console.log(line);
    }
  }
  if (observations === 0) throw new Error('sample feature child emitted no assertion or quiet status');
}

/** Single-profile feature probe; never registers a second suite. */
export function runValidationChainProfile(variant: ValidationVariant): number | null {
  const previous = unitPart;
  unitPart = variant;
  try { return runChainSuite(); } finally { unitPart = previous; }
}

export function runChainSuite(_corpus: string | null = null, pre = false): number | null {
  const part = splitPart('chain');
  if (part.head) section('chain: one original validation sample and its declared variants');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('chain') : null;
  const found = pre ? ['standard'] as const : VALIDATION_VARIANTS;
  const { say, bad } = counter();
  const dir = temp('chain');
  sampleProducerContext++;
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
          [f, jsonDiffs(readJsonAt(join(exp, f)), readJsonAt(f === 'parts.json' ? join(out, f) : join(out, 'rig', f)), chainTolerance(f))] as const);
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
      const parts = jsonDiffs(readJsonAt(join(exp, 'parts.json')), readJsonAt(join(out, 'parts.json')), chainTolerance('parts.json'));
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
          checkPlant.over.some((l) => l.startsWith('seam_mean:')) &&
          checkPlant.over.some((l) => l.startsWith('BREATH_VISIBLE.torso_heat_mean:')) &&
          checkPlant.over.some((l) => l.startsWith('STILL_REGIONS_DARK.face.max_rig_px:')) &&
          stillInside.over.length === 0 &&
          stillInside.within.length === 1 &&
          gatePlant !== null &&
          gatePlant.includes('padding') &&
          insideTol.over.length === 0 &&
          insideTol.within.length === 1,
        `on ${planted.key}: a weight +0.01 -> ${rigPlant.over[0] ?? 'not named'}; seam_override_px +2 -> ${partsPlant.over.find((l) => l.startsWith('parts[0]')) ?? 'not named'}; seam_mean +0.01 -> ${checkPlant.over.find((l) => l.startsWith('seam_mean')) ?? 'not named'}; a judgement figure +0.001 -> ${checkPlant.over.find((l) => l.startsWith('BREATH_VISIBLE.')) ?? 'not named'}; the face's still displacement + twice its tolerance -> ${checkPlant.over.find((l) => l.startsWith('STILL_REGIONS_DARK.')) ?? 'not named'}, half its tolerance -> forgiven (${stillInside.within.join('') || 'not reported'}); padding +1 in the pack line -> ${gatePlant ?? 'not named'}; a ±1 seam override -> forgiven (${insideTol.within.join('') || 'not reported'})`,
        'a comparator that forgave everything would print the same green; each tolerance is shown to stop exactly where it says it stops',
      );
    }
  } finally {
    sampleProducerContext--;
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

// ---------------------------------------------------------------------------
// the README loop, run in order on a fresh config (issue #20)
// ---------------------------------------------------------------------------

/** The `rig-parts …` lines of README.md's "The loop, for an agent" block, in order, comments dropped; a string says why none could be read. */
export function readmeLoopLines(readme: string): string[] | string {
  const at = readme.indexOf('## The loop, for an agent');
  if (at < 0) return 'README.md has no "## The loop, for an agent" section';
  const open = readme.indexOf('```sh\n', at);
  const close = open < 0 ? -1 : readme.indexOf('\n```', open + 6);
  if (open < 0 || close < 0) return 'the loop section has no ```sh block';
  const lines = readme
    .slice(open + 6, close)
    .split('\n')
    .map((l) => l.replace(/\s+#.*$/, '').trim())
    .filter((l) => l.startsWith('rig-parts '));
  return lines.length === 0 ? 'the loop block holds no rig-parts line' : lines;
}

/**
 * Issue #375: every sentence in `text` that tells an author to copy or paste
 * proposal sections into the config — `copy` or `paste`, then within 240
 * characters `into`, with at least one proposal key between them — with its
 * line and the proposal keys it names, in order. The words read are the
 * proposal's own keys ({@link PROPOSAL_CONFIG_SECTIONS} and `notes`), so a
 * sentence about the plan (`paste plan and extend_below_crop into
 * config.assemble`) is not one.
 */
function pasteSites(text: string): Array<{ line: number; names: string[] }> {
  const vocabulary: readonly string[] = [...PROPOSAL_CONFIG_SECTIONS, 'notes'];
  const sites: Array<{ line: number; names: string[] }> = [];
  for (const m of text.matchAll(/\b(?:copy|paste)\b([\s\S]{0,240}?)\binto\b/gi)) {
    const names = [...m[1].matchAll(/[a-z_]+/g)].map((w) => w[0]).filter((w) => vocabulary.includes(w));
    if (names.length > 0) sites.push({ line: text.slice(0, m.index).split('\n').length, names });
  }
  return sites;
}

/** The documents that must each hold at least one paste sentence (issue #375): the README's loop, the guide's command order, the skill. */
const PASTE_DOCS: readonly string[] = ['README.md', 'docs/AUTHORING.md', 'skills/rig-parts/SKILL.md'];

/**
 * Where a paste sentence in the tracked Markdown disagrees with the sections
 * the proposal writes (issue #375), one sentence per fault: a sentence that
 * names a different list, or in another order, and a document of
 * {@link PASTE_DOCS} that holds none. CHANGELOG.md is history and is not read.
 */
function pasteListFaults(docs: ReadonlyArray<readonly [string, string]>, sections: readonly string[]): string[] {
  const faults: string[] = [];
  for (const [f, t] of docs) {
    if (!f.endsWith('.md') || f === 'CHANGELOG.md') continue;
    for (const s of pasteSites(t)) {
      if (s.names.join(',') === sections.join(',')) continue;
      const missing = sections.filter((k) => !s.names.includes(k));
      const extra = s.names.filter((k) => !sections.includes(k));
      faults.push(`${f}:${s.line} copies ${s.names.join(', ')}; the proposal's sections are ${sections.join(', ')}${missing.length > 0 ? ` (missing ${missing.join(', ')})` : ''}${extra.length > 0 ? ` (not a section: ${extra.join(', ')})` : ''}${missing.length === 0 && extra.length === 0 ? ' (another order)' : ''}`);
    }
  }
  for (const f of PASTE_DOCS) {
    const doc = docs.find(([g]) => g === f);
    if (doc === undefined || pasteSites(doc[1]).length === 0) faults.push(`${f} holds no sentence saying which proposal sections to copy into the config`);
  }
  return faults;
}

/**
 * Issue #397: the words an example README says `expected/rig.json` is stored
 * flat in. That file is `flattenRig` of the built rig, every bone unturned,
 * and a build's `rig/rig.json` carries `rotation` and `length` on its chain
 * links, so a reader who diffs the two without being told sees a broken
 * build. TY19 reads the phrase with every run of whitespace as one space, so
 * a line wrap inside it does not hide it.
 */
const FLAT_FORM_PHRASE = '`expected/rig.json` is the flat form';

/**
 * Every README under `examples/` in `docs` that names `expected/rig.json` and
 * does not say {@link FLAT_FORM_PHRASE} (issue #397), one fault per README,
 * and the READMEs that name it.
 */
function flatFormFaults(docs: ReadonlyArray<readonly [string, string]>): { named: string[]; faults: string[] } {
  const named: string[] = [];
  const faults: string[] = [];
  for (const [f, t] of docs) {
    if (!f.startsWith('examples/') || !f.endsWith('/README.md') || !t.includes('expected/rig.json')) continue;
    named.push(f);
    if (!t.replace(/\s+/g, ' ').includes(FLAT_FORM_PHRASE)) faults.push(`${f} names expected/rig.json and never says "${FLAT_FORM_PHRASE}"`);
  }
  return { named, faults };
}

/** The sections the README's loop block says to copy from the proposal into the config; a string says why none could be read. */
export function readmePasteSections(readme: string): string[] | string {
  const at = readme.indexOf('## The loop, for an agent');
  const open = at < 0 ? -1 : readme.indexOf('```sh\n', at);
  const close = open < 0 ? -1 : readme.indexOf('\n```', open + 6);
  if (open < 0 || close < 0) return 'README.md has no "## The loop, for an agent" ```sh block';
  const sites = pasteSites(readme.slice(open + 6, close));
  return sites.length === 1 ? sites[0].names : `the loop block holds ${sites.length} sentences saying which proposal sections to copy into the config; one is required`;
}

/** The README's paste line before issue #375, verbatim: four sections, no `limbs`. RL04 plants it. */
const OLD_README_PASTE_LINE = '#       correct it, copy bones/meshes/regions/motion into config.json';

/**
 * Issue #568: every `ANIMATIONS_DO_NOT_FOLD` head line a tracked Markdown file
 * quotes (CHANGELOG.md is history and is not read), against the line
 * {@link foldsLines} — the console's own formatter — prints for the same
 * figures: status, animations, rate, physics constraints, counts. A quoted
 * line that names a folding mesh is not rebuilt (its rows are rigc's words) and
 * is a fault, as is one this reader cannot take apart. Returns how many lines
 * were read and one sentence per fault.
 */
function foldDocLineFaults(docs: ReadonlyArray<readonly [string, string]>): { read: number; faults: string[] } {
  const head = new RegExp(`^${FOLD_LINE}: (PASS|FAIL) — (\\d+) animation\\(s\\) read by rigc render --folds at (\\d+) fps(.*?) \\(([^()]*)\\): (\\d+) folding mesh\\(es\\), (\\d+) not declared in may_fold \\(<= (\\d+)\\)$`);
  const faults: string[] = [];
  let read = 0;
  for (const [f, t] of docs) {
    if (!f.endsWith('.md') || f === 'CHANGELOG.md') continue;
    t.split('\n').forEach((raw, i) => {
      const at = raw.indexOf(`${FOLD_LINE}: `);
      if (at === -1 || !/^(PASS|FAIL) — /.test(raw.slice(at + FOLD_LINE.length + 2))) return;
      read += 1;
      const quoted = raw.slice(at).trimEnd();
      const m = head.exec(quoted);
      if (m === null) {
        faults.push(`${f}:${i + 1} quotes a ${FOLD_LINE} line this reader cannot take apart: ${quoted}`);
        return;
      }
      const physics = /^, with its (\d+) physics constraint\(s\) on and off$/.exec(m[4]);
      const line: FoldsLine = {
        status: m[1] === 'PASS' ? 'PASS' : 'FAIL',
        animations: m[5].split(', '),
        fps: Number(m[3]),
        physics_left_out: m[4] === '' ? 0 : physics === null ? -1 : Number(physics[1]),
        folding: [],
        folding_undeclared: Number(m[7]),
        declared_not_folding: [],
        bar: Number(m[8]),
      };
      if (Number(m[6]) !== 0) faults.push(`${f}:${i + 1} quotes ${m[6]} folding mesh(es); a quoted line with rows is not rebuilt`);
      else if (line.physics_left_out === -1) faults.push(`${f}:${i + 1} says "${m[4].slice(2)}" where the line says how many physics constraints it read on and off: ${quoted}`);
      else if (foldsLines(line)[0] !== quoted) faults.push(`${f}:${i + 1} quotes "${quoted}"; the console prints "${foldsLines(line)[0]}" for the same figures`);
    });
  }
  return { read, faults };
}


/** Issue #591: only tree supplies the tracked guide to this document reader. */
function seamWorldDocFaults(file: string, text: string): string[] {
  const start = text.indexOf('**Physics seam environments**');
  const end = start < 0 ? -1 : text.indexOf('\n\n', start);
  const block = start < 0 ? '' : text.slice(start, end < 0 ? undefined : end);
  const required = ['Default: wind [1, 0], gravity [0, 1]', 'Still: wind [0, 0], gravity [0, 1]',
    'environment(null) returns to Default', 'informational', 'declared pairs', 'no wind response',
    'Adding reference worlds to a nonphysics reading stays byte-identical',
    'The original reading and any custom `--environment` schedule keep their existing meaning',
    'Per-frame hits are not embedded in check.json', '`seam_motion/default`', '`seam_motion/still`',
    'unrendered SKIP has no directory reference', 'no band is SKIP, never a measured zero',
    'issue #686 separately adds body-root declarations and their active-reading bar'];
  const rootStart = text.indexOf('**Body-root seam identity**');
  const rootEnd = rootStart < 0 ? -1 : text.indexOf('\n### ', rootStart);
  const roots = rootStart < 0 ? '' : text.slice(rootStart, rootEnd < 0 ? undefined : rootEnd);
  const rootRequired = ['exactly one segment0 part', 'named immediate parent', 'source provenance',
    '`topwear|upperarm_r`', '`topwear|upperarm_l`', '`bottomwear|thigh_r`', '`bottomwear|thigh_l`',
    'CHECK_MOTION_SEAM_ROOT', 'setup pose', '`banded > 0`', 'all matching drawings', 'px > round(max(box width, box height) / cell)',
    'eligible candidates all return valid setup banded 0', 'unmeasuredRoots', 'measured FAIL takes precedence over SKIP', 'measured PASS plus any unmeasured root stays SKIP',
    'active rendered environment fails `CHECK_SEAM_OVER_MOTION`',
    'overall PASS false and exits 1',
    'Existing internal-joint and explicit-only pairs remain warnings: their PASS, exit status and bar count are unchanged',
    'reference worlds remain informational', 'absence is not a zero or a PASS',
    'metric mode is `gap-open+under-ghost`', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB', 'resolved draw order', "pair's UNDER-owned drawing", 'stock partitions'];
  return required.every(s => block.includes(s)) && rootRequired.every(s => roots.includes(s)) ? [] :
    [file + ':' + (start < 0 ? 1 : text.slice(0, start).split('\n').length) + ' stale or missing physics seam environment or body-root exception contract'];
}

/** The seam bullet and its actual line in a supplied document (issue #640). */
function seamDocBullet(text: string): { text: string; line: number } {
  const at = text.indexOf('- **seam**: the setup-pose render against the flat composite');
  const end = at < 0 ? -1 : text.indexOf('\n- **loop**', at);
  return { text: at < 0 ? '' : text.slice(at, end < 0 ? undefined : end), line: at < 0 ? 1 : text.slice(0, at).split('\n').length };
}

/** CK99/CK108 hold this reader on generated input; TY21 supplies the real guide. */
function seamDocFaults(file: string, text: string): string[] {
  const bullet = seamDocBullet(text);
  const words = ['--seam-pairs', 'seam_pairs', 'check/seam/', 'differing_copies_px', '**not**', 'excluded', 'setup-pose still', `at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}`, '`seam_frame_scale`'];
  const countLine = bullet.text.split('\n').findIndex((line) => line.includes('at most') && line.includes('pixels over'));
  const faultLine = bullet.line + Math.max(0, countLine);
  const faults = words.every((word) => bullet.text.includes(word)) ? [] : [`${file}:${faultLine} stale seam bar: must name its still, pair counts/picture, counted band and rig-pixel scale`];
  const lines = text.split('\n'), pair = lines.findIndex((line) => line.includes('Each pair is a console line `seam pair'));
  if (pair < 0 || !lines.slice(pair, pair + 4).join('\n').includes('**magenta = a counted pixel**')) faults.push(`${file}:${pair < 0 ? 1 : pair + 1} seam pair legend must say magenta = a counted pixel beside its console line`);
  return faults;
}

/** CK106 holds this reader on a generated check file; TY22 supplies tracked example records. */
function seamExampleFaults(file: string, text: string): string[] {
  const lines = text.split('\n'), scaleLine = lines.findIndex((line) => /"seam_frame_scale[^"\s]*"\s*:/.test(line));
  const line = scaleLine < 0 ? Math.max(1, lines.findIndex((row) => row.includes('"seam_mean"')) + 1) : scaleLine + 1;
  let f: Record<string, unknown>;
  try { f = JSON.parse(text) as Record<string, unknown>; } catch { return [`${file}:1 check record is not JSON`]; }
  if (f === null || typeof f !== 'object' || Array.isArray(f)) return [`${file}:1 check record must be an object`];
  const scale = f.seam_frame_scale, count = f.seam_px_over_40, keys = Object.keys(f), at = keys.indexOf('seam_mean');
  return f.PASS === true && typeof scale === 'number' && Math.abs(scale - 1) < 0.1 && typeof count === 'number' && count <= SEAM_PX_BAR && barsNotMet(f).length === 0 &&
    keys.slice(at, at + 4).join(',') === 'seam_mean,seam_px_over_40,seam_px_over_80,seam_frame_scale' ? []
    : [`${file}:${line} stale seam verdict: PASS, near-one seam_frame_scale after the three seam figures, and green rig/frame-pixel bars are required`];
}

/** AUTHORING's reference-sample fold line before issue #568, verbatim: the wording from before issue #363. TY20 plants it (issue #627; CK560 until then). */
const OLD_FOLD_DOC_LINE = '[check]   ANIMATIONS_DO_NOT_FOLD: PASS — 2 animation(s) read by rigc render --folds at 12 fps, its 2 physics constraint(s) left out (idle, hop): 0 folding mesh(es), 0 not declared in may_fold (<= 0)';

interface LoopRun {
  /** The proposal sections pasted into the config at the drafting `propose` step, in order; empty before it runs. */
  pasted: string[];
  /** The drafting `propose` step's proposal as written, or null before it runs. */
  proposal: Record<string, unknown> | null;
  /** Each step as `command status`, in the order run. */
  ran: string[];
  /** The first step that did not exit 0, its status and its first FAIL line (or its last line, when it printed none), and every `FAIL  ` line it printed. */
  refused: { line: string; status: number; first: string; fails: string[] } | null;
}

/**
 * Run the README's loop lines against one fetched example, in `work`, as an
 * agent following the README would: the See-through runs are the fetched
 * layers, every relative path in a line lands in `work` except the painting and
 * the two runs, and what a `#    ->` comment says to paste into the config is
 * pasted — the head box, the plan, and of the proposal's sections each that
 * `paste` names and the proposal wrote (the README's own list, issue #375),
 * nothing else and nothing corrected. With `keypoints`, every `propose --parts`
 * line also takes `--keypoints <file>`, as AUTHORING §4 says to. The config
 * starts as the state after the first step's own fields are authored: `key`,
 * `seethrough` without `head_box`, and `assemble.rig_scale`, copied from the
 * example's config.
 */
export function runReadmeLoop(lines: readonly string[], ex: string, work: string, paste: readonly string[], keypoints: string | null = null, cloth: unknown = null, observe?: (line: string, result: { status: number; out: string }, seconds: number) => void): LoopRun {
  const inputs = join(ex, 'inputs');
  const painting = readPng(join(inputs, 'painting.png'));
  const recorded = JSON.parse(readFileSync(join(ex, 'config.json'), 'utf8')) as { key: string; seethrough: Record<string, unknown>; assemble: { rig_scale: number } };
  const { head_box: _box, ...seethrough } = recorded.seethrough;
  const configPath = join(work, 'config.json');
  const cfg: Record<string, unknown> & { seethrough: Record<string, unknown>; assemble: Record<string, unknown> } = {
    key: recorded.key,
    seethrough,
    assemble: { rig_scale: recorded.assemble.rig_scale },
  };
  // Issue #372: with a cloth recipe, the block is authored into the config and the drafting `propose --parts` line
  // takes `--cloth config.json`, as the README's paste step and AUTHORING §3's recipe say.
  if (cloth !== null) cfg.cloth = cloth;
  mkdirSync(work, { recursive: true });
  const save = (): void => writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`);
  save();
  const fixed: Record<string, string> = {
    'painting.png': join(inputs, 'painting.png'),
    'layers/full': join(inputs, 'layers', 'full'),
    'layers/head': join(inputs, 'layers', 'head'),
    'config.json': configPath,
  };
  const place = (token: string): string => {
    if (token.startsWith('--')) return token;
    if (/^\d+x\d+$/.test(token)) return `${painting.width}x${painting.height}`;
    return fixed[token] ?? join(work, token);
  };
  const ran: string[] = [];
  const pasted: string[] = [];
  let proposal: Record<string, unknown> | null = null;
  const known = ['inputs', 'layers', 'sheet', 'propose', 'assemble', 'build'];
  for (const line of lines) {
    const [command, ...rest] = line.split(/\s+/).slice(1);
    const args = [command, ...rest.map(place)];
    if (command === 'propose' && args.includes('--parts') && !args.includes('--from-config') && !args.includes('--compare')) {
      const landmarkFlag = args.indexOf('--bust-landmarks');
      if (landmarkFlag >= 0) args.splice(landmarkFlag, 2);
      args.push('--no-bust', 'synthetic fixture has no bust landmarks');
    }
    if (keypoints !== null && command === 'propose' && args.includes('--parts')) args.push('--keypoints', keypoints);
    if (cloth !== null && command === 'propose' && args.includes('--parts') && !args.includes('--from-config') && !args.includes('--compare')) args.push('--cloth', configPath);
    if (!known.includes(command)) return { pasted, proposal, ran, refused: { line, status: -1, first: `"${command}" is not a command this control knows how to run; teach runReadmeLoop what the README says to do with it`, fails: [] } };
    const began = performance.now();
    const r = runCli(args);
    observe?.(line, r, (performance.now() - began) / 1000);
    ran.push(`${command}${args.includes('--head-box') ? ' --head-box' : args.includes('--propose-plan') ? ' --propose-plan' : args.includes('--from-config') ? ' --from-config' : ''} ${r.status}`);
    if (r.status !== 0) {
      const printed = r.out.split('\n').filter((l) => l.trim() !== '');
      // A refusal's first FAIL line; for a crash, its first error line rather than the runtime's banner.
      const first = printed.find((l) => /FAIL {2}/.test(l)) ?? printed.find((l) => /\b(?:[A-Z]+[a-z]*Error|E[A-Z]{3,}):/.test(l)) ?? printed[printed.length - 1] ?? '(nothing printed)';
      return { pasted, proposal, ran, refused: { line, status: r.status, first: first.trim(), fails: printed.filter((l) => /FAIL {2}[A-Z_]+:/.test(l)).map((l) => l.trim()) } };
    }
    const out = (): string => args[args.indexOf('--out') + 1];
    if (command === 'propose' && args.includes('--head-box')) {
      const last = r.out.split('\n').filter((l) => l.trim() !== '').pop() ?? '';
      cfg.seethrough.head_box = (JSON.parse(last) as { head_box: unknown }).head_box;
      save();
    } else if (command === 'assemble' && args.includes('--propose-plan')) {
      const p = JSON.parse(r.out) as { plan: unknown; extend_below_crop: unknown };
      cfg.assemble.plan = p.plan;
      cfg.assemble.extend_below_crop = p.extend_below_crop;
      save();
    } else if (command === 'propose' && !args.includes('--from-config') && !args.includes('--compare')) {
      proposal = JSON.parse(readFileSync(join(out(), 'proposal.json'), 'utf8')) as Record<string, unknown>;
      for (const k of paste) {
        if (proposal[k] === undefined) continue;
        cfg[k] = proposal[k];
        pasted.push(k);
      }
      save();
    }
  }
  return { pasted, proposal, ran, refused: null };
}

/**
 * Where the README loop, pasted uncorrected, must end on one fetched example
 * (issue #118, #227): the parts whose correction the example's tracked config
 * records against its proposal on a part TIP_OVER_ROOT reads, and whether a
 * run ended there — at the build line, exit 1, naming exactly those parts on
 * CHECK_TIP_OVER_ROOT; with none, every step exit 0.
 */
function readmeLoopEnd(ex: string, lines: readonly string[]): { corrected: string[]; describe: string; reached: (r: LoopRun) => boolean } {
  // The meshes the example's tracked config moved off the proposal's lattice into contour mode — the one
  // correction a tracked example records against its proposal's meshes (scarf's bottomwear from issue #118, whose
  // lattice failed TIP_OVER_ROOT measured from the geometry, until issue #262 removed the chest segment that failed
  // it and scarf went back to the lattice). Pasted uncorrected, as this control pastes, the build must stop at
  // check and name exactly those parts on that line, and nothing else; with none, it must build green.
  type ChainEntry = { chain?: string; points?: unknown; tip?: unknown };
  const tracked = readJsonAt(join(ex, 'config.json')) as { meshes?: Record<string, Record<string, unknown>>; bones?: ChainEntry[]; assemble?: { plan?: Array<[string, string, string]> } };
  const proposed = readJsonAt(join(ex, 'proposal.json')) as { meshes?: Record<string, Record<string, unknown>>; bones?: ChainEntry[] };
  // A contour mesh that declares regions moved off the lattice to carry them (a lattice has none; sample's topwear and
  // bottomwear, issue #183), not as a TIP_OVER_ROOT correction, so the uncorrected build is not required to stop on it.
  const moved = Object.keys(tracked.meshes ?? {})
    .filter((m) => 'contour' in (tracked.meshes?.[m] ?? {}) && 'grid' in (proposed.meshes?.[m] ?? {}))
    .filter((m) => ((tracked.meshes?.[m]?.contour as { regions?: unknown[] } | undefined)?.regions ?? []).length === 0);
  // The other correction a tracked example records against TIP_OVER_ROOT (issue #227, the demo's skirt): a chain
  // whose points or tip the config moves off the proposal's, among the segments of a part TIP_OVER_ROOT reads (a
  // See-through handwear or bottomwear layer, by the plan's tag). A chain moved on any other part (scarf's robe_r on
  // topwear, issue #196) is not one, and the uncorrected build is not required to stop on it.
  const chainAt = (b: ChainEntry): string => JSON.stringify([b.points, b.tip]);
  const proposedChains = new Map((proposed.bones ?? []).filter((b) => b.chain !== undefined).map((b) => [b.chain as string, chainAt(b)]));
  const movedChains = new Set((tracked.bones ?? []).filter((b) => b.chain !== undefined && proposedChains.has(b.chain) && proposedChains.get(b.chain) !== chainAt(b)).map((b) => b.chain as string));
  const swingParts = new Set((tracked.assemble?.plan ?? []).filter((e) => (SWING_TAGS as readonly string[]).includes(readTag(e[2])?.base ?? '')).map((e) => e[0]));
  const rechained = Object.keys(tracked.meshes ?? {}).filter((m) => swingParts.has(m) && ((tracked.meshes?.[m]?.segments as unknown[] | undefined) ?? []).some((sg) => typeof sg === 'string' && movedChains.has(sg)));
  const corrected = [...new Set([...moved, ...rechained])].sort();
  const buildAt = lines.findIndex((l) => /^rig-parts build /.test(l));
  const reached = (r: LoopRun): boolean => {
    const named = (r.refused?.fails ?? []).map((l) => /FAIL {2}CHECK_TIP_OVER_ROOT: part "([^"]+)"/.exec(l)?.[1] ?? '');
    return corrected.length === 0
      ? r.refused === null && r.ran.length === lines.length
      : r.refused !== null && r.refused.line === lines[buildAt] && r.refused.status === 1 && r.ran.length === lines.length && [...named].sort().join(',') === corrected.join(',');
  };
  const describe =
    corrected.length === 0
      ? ''
      : `; the tracked config corrects [${corrected.join(', ')}] (${[moved.length > 0 ? `to contour mode: ${moved.join(', ')}` : '', rechained.length > 0 ? `its chains moved: ${rechained.join(', ')}` : ''].filter((x) => x !== '').join('; ')}), so the uncorrected build is required to stop there naming exactly those on CHECK_TIP_OVER_ROOT`;
  return { corrected, describe, reached };
}

/** A loop run in one line: every step in order with its exit, or the step that stopped and its FAIL lines. */
function loopReport(r: LoopRun, lines: readonly string[]): string {
  return r.refused === null
    ? `${r.ran.length} README step(s) in order, each exit 0: ${r.ran.join(', ')}`
    : `step ${r.ran.length + (r.refused.status === -1 ? 1 : 0)} of ${lines.length} refused (exit ${r.refused.status}): \`${r.refused.line}\` — ${r.refused.fails.length > 0 ? r.refused.fails.join(' | ') : r.refused.first}`;
}

/** Controlled uncorrected-chain failure; the good README profile remains the positive. */
export function runValidationReadmeTipDefect(input: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const text = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const lines = readmeLoopLines(text), paste = readmePasteSections(text);
  if (typeof lines === 'string' || typeof paste === 'string') throw new Error('README sequence unreadable');
  const ex = sampleView(join(dir, 'views'), 'loop-plain', input);
  const work = join(dir, 'bad');
  const result = runReadmeLoop(lines, ex, work, paste, null, null, (line) => {
    if (!line.startsWith('rig-parts propose ') || line.includes('--from-config') || line.includes('--head-box') || line.includes('--compare')) return;
    const at = join(work, 'work', 'proposal.json');
    const proposal = readJsonAt(at) as { bones: Array<{ chain?: string; points?: number[][]; tip?: number[] }>; meshes: Record<string, { segments: unknown[] }>; motion: { tracks: Array<{ chain?: string; amps?: number[] }> } };
    const mesh = proposal.meshes.bottomwear;
    const chain = proposal.bones.find(bone => bone.chain === mesh.segments.find(segment => typeof segment === 'string'));
    const part = readParts(join(work, 'work', 'rig', 'parts.json')).parts.find(part => part.name === 'bottomwear');
    if (chain?.chain === undefined || chain.points === undefined || chain.tip === undefined || part === undefined) throw new Error('README defect has no declared skirt chain');
    const dy = part.y + part.h - chain.points[0][1];
    chain.points = chain.points.map(point => [point[0], point[1] + dy]); chain.tip = [chain.tip[0], chain.tip[1] + dy];
    mesh.segments = [chain.chain + '0'];
    const track = proposal.motion.tracks.find(track => track.chain === chain.chain);
    if (track === undefined) throw new Error('README defect has no skirt stimulus');
    track.amps = [2, 4, 8];
    writeFileSync(at, JSON.stringify(proposal));
  });
  const corrected = join(dir, 'corrected'); mkdirSync(corrected, { recursive: true });
  cpSync(join(ex, 'config.json'), join(corrected, 'config.json'));
  writeFileSync(join(corrected, 'proposal.json'), JSON.stringify(result.proposal));
  const end = readmeLoopEnd(corrected, lines);
  say('RL07_SAMPLE_UNCORRECTED_CHAIN_STOPS_AT_CHECK_NAMING_ONLY_BOTTOMWEAR',
    end.corrected.join(',') === 'bottomwear' && end.reached(result),
    `${loopReport(result, lines)}; corrected ${end.corrected.join(',')}`, 'actual final check, above the fixed motion floor, exact CHECK_TIP_OVER_ROOT part set; no gate or expected status changed');
}

function runReadmeLoopSuite(): number | null {
  const part = splitPart('readme-loop');
  if (part.head) section('readme-loop: original sample, plain, posed and cloth authoring');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('readme-loop') : null;
  const { say, bad } = counter();
  const text = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const lines = readmeLoopLines(text), paste = readmePasteSections(text);
  if (typeof lines === 'string' || typeof paste === 'string') {
    (part.head ? say : quietSay)('RL01_THE_README_LOOP_RUNS_IN_ORDER_ON_A_FRESH_CONFIG', false, [lines, paste].filter(x => typeof x === 'string').join('; '), 'README sequence must parse');
    return bad();
  }
  const dir = temp('sample-readme');
  try {
    for (const profile of ['loop-plain', 'loop-posed', 'loop-cloth'] as const) {
      if (!part.has(profile)) continue;
      const ex = sampleView(join(dir, 'views'), profile, input);
      const tracked = readJsonAt(join(ex, 'config.json')) as Record<string, unknown>;
      const kp = profile === 'loop-plain' ? null : join(input, 'keypoints.json');
      const cloth = profile === 'loop-cloth' ? tracked.cloth : null;
      const work = join(dir, profile);
      const r = runReadmeLoop(lines, ex, work, paste, kp, cloth);
      const end = readmeLoopEnd(ex, lines);
      say(`RL01_THE_README_LOOP_RUNS_IN_ORDER_ON_A_FRESH_CONFIG[${profile}]`, end.reached(r), loopReport(r, lines), 'actual README commands and paste list, fresh config, every command exits green');
      const P = readPartSet(join(work, 'work', 'rig'));
      const dust = dustOf(P.images.get('topwear') as Raster);
      const mesh = (r.proposal?.meshes as Record<string, { contour?: { stray?: number } }> | undefined)?.topwear;
      const reportAt = join(work, 'out', 'rig', 'mesh_report.json');
      const report = existsSync(reportAt) ? readJsonAt(reportAt) as Array<{ part: string; contour?: { strayPixels: number; strayIslands: number } }> : [];
      const torso = report.find(row => row.part === 'topwear')?.contour;
      const dustPixels = 'keep' in dust ? null : dust.dust.reduce((sum, n) => sum + n, 0);
      const dustMatches = (row: typeof torso): boolean => !('keep' in dust) && dust.stray === 1 && mesh?.contour?.stray === dust.stray && row?.strayPixels === dustPixels && row?.strayIslands === dust.islands.length - 1;
      say(`RL06_CONTOUR_TORSO_DUST_DECLARATION_MATCHES_THE_BUILT_MESH_REPORT[${profile}]`, dustMatches(torso) && torso !== undefined && !dustMatches({ ...torso, strayPixels: torso.strayPixels + 1 }),
        `islands ${dust.islands.join(', ')} px; declared ${mesh?.contour?.stray}; report ${JSON.stringify(torso)}; +1 stray-pixel defect refused`, 'actual assembled sample torso, independent connected-component count');
      if (kp !== null) {
        const drafted = PROPOSAL_CONFIG_SECTIONS.filter(k => r.proposal?.[k] !== undefined);
        say(`RL03_THE_README_LOOP_WITH_KEYPOINTS_PASTES_EVERY_SECTION_THE_PROPOSAL_WROTE[${profile}]`, r.proposal?.limbs !== undefined && r.pasted.join(',') === drafted.join(',') && end.reached(r),
          `drafted ${drafted.join(',')}; pasted ${r.pasted.join(',')}; ${loopReport(r, lines)}`, 'real two-arm keypoint proposal; the old-four paste is the named defect below');
      }
      if (profile === 'loop-posed') {
        const old = pasteSites(OLD_README_PASTE_LINE)[0]?.names ?? [];
        const o = runReadmeLoop(lines, ex, join(dir, 'old-four'), old, kp);
        const fromAt = lines.findIndex(l => /^rig-parts propose /.test(l) && l.includes('--from-config'));
        const segs = Object.values((o.proposal?.limbs ?? {}) as Record<string, { segments: Array<{ part: string; from: string }> }>).flatMap(limb => limb.segments);
        const fails = o.refused?.fails ?? [];
        const resolves = (name: string): boolean => fails.some(line => line.startsWith(`FAIL  CONFIG_NAME_RESOLVES: config.meshes.${name} — `) || line.startsWith(`FAIL  CONFIG_NAME_RESOLVES: config.regions.${name} — `));
        const attached = (name: string): boolean => fails.some(line => line.startsWith(`FAIL  CONFIG_PART_ATTACHED: part "${name}" — `));
        say('RL04_THE_OLD_FOUR_SECTION_PASTE_WITH_KEYPOINTS_STOPS_AT_FROM_CONFIG_NAMING_EVERY_LIMB_PART[loop-posed]',
          old.join(',') === 'bones,meshes,regions,motion' && o.pasted.join(',') === old.join(',') && segs.length > 0 && o.refused?.line === lines[fromAt] && o.refused.status === 1 && segs.every(seg => resolves(seg.part) && attached(seg.from)) && fails.every(line => /^FAIL {2}(?:CONFIG_NAME_RESOLVES|CONFIG_PART_ATTACHED):/.test(line)),
          `${segs.map(seg => `${seg.part}: ${resolves(seg.part)}, ${seg.from}: ${attached(seg.from)}`).join('; ')}; ${loopReport(o, lines)}`, 'actual old paste stops before build and names every absent limb part and source attachment');
      }
      if (profile === 'loop-cloth') {
        const built = readJsonAt(join(work, 'config.json')) as Record<string, unknown>;
        const sections = PROPOSAL_CONFIG_SECTIONS.filter(k => tracked[k] !== undefined);
        const same = (raw: Record<string, unknown>): boolean => sections.every(k => JSON.stringify(raw[k]) === JSON.stringify(tracked[k]));
        const buildAt = lines.findIndex(line => line.startsWith('rig-parts build '));
        const plain = runReadmeLoop(lines.slice(0, buildAt), ex, join(dir, 'without-cloth'), paste, kp);
        const plainCfg = readJsonAt(join(dir, 'without-cloth', 'config.json')) as Record<string, unknown>;
        say('RL05_THE_README_LOOP_WITH_THE_CLOTH_RECIPE_PASTES_ITS_CONSTRAINTS_AND_IS_THE_TRACKED_CONFIG[loop-cloth]',
          end.reached(r) && r.pasted.includes('constraints') && r.pasted.join(',') === sections.join(',') && same(built) && !plain.pasted.includes('constraints') && !same(plainCfg),
          `pasted ${r.pasted.join(',')}; section equality ${same(built)}; no-recipe defect pastes ${plain.pasted.join(',')}, equality ${same(plainCfg)}`, 'actual three-recipe CLI workflow, versus the same draft without the recipe');
      }
    }
    if (part.tail) {
      runValidationReadmeTipDefect(input, join(dir, 'tip-defect'), say);
      const ex = sampleView(join(dir, 'closing'), 'loop-plain', input);
      const assembleAt = lines.findIndex(l => /^rig-parts assemble /.test(l) && !l.includes('--propose-plan'));
      const planAt = lines.findIndex(l => l.includes('--propose-plan'));
      const early = assembleAt > planAt && planAt >= 0 ? [...lines.slice(0, planAt), lines[assembleAt]] : null;
      const planted = early === null ? null : runReadmeLoop(early, ex, join(dir, 'early'), paste);
      const unknown = runReadmeLoop(['rig-parts animate --config config.json'], ex, join(dir, 'unknown'), paste);
      const first = planted?.refused?.first ?? '';
      say('RL02_AN_ASSEMBLE_BEFORE_ITS_PLAN_AND_A_LINE_THE_CONTROL_CANNOT_RUN_ARE_NAMED_AS_THE_STEP_THAT_STOPPED',
        planted?.refused?.line === lines[assembleAt] && first.startsWith('FAIL  CONFIG_FIELD_PRESENT: config.assemble.plan') && first.includes('assemble --propose-plan') && unknown.refused?.status === -1 && unknown.ran.length === 0,
        `early ${first}; unknown ${unknown.refused?.first}`, 'real early-assemble loader refusal and explicit unsupported-command stop');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

function fixtureInput(dir: string, painting = 'painting.png'): Omit<AssembleInput, 'seamRule'> {
  return {
    source: readPng(join(dir, painting)),
    full: readWrapperLayers(join(dir, 'full')),
    head: readWrapperLayers(join(dir, 'head')),
    ...stageFields(loadConfig(join(dir, 'config.json'))),
    projectRule: DEFAULT_PROJECT_RULE,
  };
}

/** Preserve the original manifest bytes in comparisons predating the optional reading. */
function withoutAssemblyConfig(text: string): string {
  return text.replace(/^  "assembly_config": \{\n[\s\S]*?^  \},\n/m, '');
}

export function runAssemblyConfigControls(dir: string, say: FixtureCaseReporter): void {
  runAssemblyConfigControlsImpl(dir, say, { codes, readOr, refusals, runCli, withoutAssemblyConfig });
}

function runAssembleSuite(): number {
  return runAssembleSuiteImpl({
    ROOT, buildArgs, buildRig, codes, entries, failLine, failLines, filesUnder, fixtureInput,
    paintedLayer, readOr, readPartSet, refusals, runCli, temp, withLayer, withoutAssemblyConfig,
  });
}

export type AssembleSuiteDependencies = {
  ROOT: typeof ROOT;
  buildArgs: typeof buildArgs;
  buildRig: typeof buildRig;
  codes: typeof codes;
  entries: typeof entries;
  failLine: typeof failLine;
  failLines: typeof failLines;
  filesUnder: typeof filesUnder;
  fixtureInput: typeof fixtureInput;
  paintedLayer: typeof paintedLayer;
  readOr: typeof readOr;
  readPartSet: typeof readPartSet;
  refusals: typeof refusals;
  runCli: typeof runCli;
  temp: typeof temp;
  withLayer: typeof withLayer;
  withoutAssemblyConfig: typeof withoutAssemblyConfig;
};

// ---------------------------------------------------------------------------
// the control skeleton, the See-through inputs, the prompt, the ComfyUI adapter
// ---------------------------------------------------------------------------

/**
 * A layer of `w x h` at (`left`, `top`), each pixel given by `fill(i)` in raster
 * order (null = transparent). The plausibility controls build their layers in
 * memory so every count below is the loop bound that made it.
 */
function paintedLayer(name: string, box: [number, number, number, number], fill: (i: number) => [number, number, number, number] | null, drawOrder = 0): Layer {
  const [left, top, w, h] = box;
  const pixels = newRaster(w, h);
  let opaquePx = 0;
  for (let i = 0; i < w * h; i++) {
    const v = fill(i);
    if (v === null) continue;
    pixels.data.set(v, i * 4);
    if (v[3] > 8) opaquePx++;
  }
  return { name, tag: readTag(name) as TagReading, file: null, pixels, left, top, right: left + w, bottom: top + h, depth: null, drawOrder, opaquePx };
}

/** `set` with `layer` in place of the layer of the same name, or put furthest back when there is none. */
function withLayer(set: LayerSet, layer: Layer): LayerSet {
  const at = set.layers.findIndex((l) => l.name === layer.name);
  const layers = at >= 0 ? set.layers.map((l, i) => (i === at ? { ...layer, depth: l.depth, drawOrder: l.drawOrder } : l)) : [layer, ...set.layers.map((l) => ({ ...l, drawOrder: l.drawOrder + 1 }))];
  return { ...set, layers };
}

/**
 * The haze the issue describes, as a planted layer: near-white (245), four in
 * five pixels at alpha 40 and every fifth at alpha 200, over the first `n`
 * pixels of a `side x side` canvas in raster order.
 */
function hazeLayer(name: string, side: number, n: number): Layer {
  return paintedLayer(name, [0, 0, side, side], (i) => (i >= n ? null : [245, 245, 245, i % 5 === 0 ? 200 : 40]));
}

function runPlausibilitySuite(): number {
  return runPlausibilitySuiteImpl(fixtureInput, paintedLayer, withLayer, hazeLayer, refusals, runCli);
}

function runSkeletonSuite(): number {
  return runSkeletonSuiteImpl(fixtureGeneration, refusals);
}

function runInputsSuite(): number {
  return runInputsSuiteImpl(refusals, codes, runCli);
}


/**
 * The assemble stage on the public examples, where they have been fetched
 * (`exampleDirs`: `examples/<key>/config.json` tracked, `inputs/painting.png`
 * and `inputs/layers/{full,head}` from `bun run fetch-examples`).
 */
/** Internal example stages stay inside one suite/unit record and run in print order. */
const ASSEMBLE_STAGE_FLAG = '--assemble-stage-worker';
const ASSEMBLE_STAGES = ['AE01', 'AE02', 'AE03', 'AE04'] as const;
type AssembleStage = typeof ASSEMBLE_STAGES[number];
const ASSEMBLE_CASES: Readonly<Record<AssembleStage, string>> = {
  AE01: 'AE01_EXAMPLE_ASSEMBLES_GREEN_AND_DETERMINISTIC',
  AE02: 'AE02_EXAMPLE_LAYERS_PASS_EVERY_PLAUSIBILITY_RULE_AND_A_PLANTED_HAZE_DOES_NOT',
  AE03: 'AE03_EVERY_TAG_OF_EITHER_RUN_IS_IN_A_ROW_OR_NAMED_ONCE_IN_NO_ROW',
  AE04: 'AE04_EXAMPLE_PINHOLES_DECLARED_PASS_AT_0_OR_UNDECLARED_SKIP_WITH_THE_README_NAMING_THEM',
};

function readAssembleStageArgs(args: readonly string[], examples: readonly string[]): { example: string; stage: AssembleStage; result: string } | string {
  if (args.length !== 5 || args[0] !== ASSEMBLE_STAGE_FLAG || args[3] !== '--result' || !args[4] || args[4].startsWith('--')) {
    return 'ASSEMBLE_STAGE_SELECTOR: expected ' + ASSEMBLE_STAGE_FLAG + ' <example> <' + ASSEMBLE_STAGES.join('|') + '> --result <file>; found ' + JSON.stringify(args);
  }
  if (!examples.includes(args[1])) return 'ASSEMBLE_STAGE_SELECTOR: example ' + JSON.stringify(args[1]) + ' is unknown; expected ' + examples.join(', ');
  const stage = ASSEMBLE_STAGES.find((s) => s === args[2]);
  if (stage === undefined) return 'ASSEMBLE_STAGE_SELECTOR: stage ' + JSON.stringify(args[2]) + ' is unknown; expected ' + ASSEMBLE_STAGES.join(', ');
  return { example: args[1], stage, result: args[4] };
}

function assembleStageKey(example: string, stage: AssembleStage): string {
  return 'assemble-examples@' + example + '/' + stage;
}

/** One stage must account for exactly its original case; a FAIL is retained and counted. */
function replayAssembleStage(example: string, stage: AssembleStage, run: WorkerRun | undefined, print: (line: string) => void, printErr: (text: string) => void): number {
  const key = assembleStageKey(example, stage);
  const refuse = (detail: string): never => { throw new Error('ASSEMBLE_STAGE_ACCOUNTING: ' + key + ' — ' + detail); };
  if (run === undefined) return refuse('no worker ran this stage');
  if (run.key !== key) return refuse('worker key is ' + JSON.stringify(run.key));
  if (run.status !== 0) return refuse('worker exited ' + String(run.status) + ': ' + run.stderr.trim());
  if (run.result === null) return refuse('worker wrote no result');
  let record: { key?: unknown; returned?: unknown; crash?: unknown };
  try {
    const value: unknown = JSON.parse(run.result);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return refuse('result is not an object');
    record = value;
  } catch (err) { return refuse('result is not readable JSON: ' + (err as Error).message); }
  if (record.key !== key) return refuse('result key is ' + JSON.stringify(record.key));
  if (typeof record.crash === 'string') return refuse('stage crashed: ' + record.crash);
  if (record.returned !== 0 && record.returned !== 1) return refuse('returned count is ' + JSON.stringify(record.returned) + ', expected 0 or 1');
  const lines = run.stdout === '' ? [] : run.stdout.replace(/\n$/, '').split('\n');
  const cases = lines.filter((l) => /^  (PASS|FAIL)  /.test(l));
  const expected = ASSEMBLE_CASES[stage] + '[' + example + ']';
  if (cases.length !== 1 || !(cases[0] === '  PASS  ' + expected || cases[0].startsWith('  FAIL  ' + expected + ': '))) return refuse('expected exactly one case ' + expected + '; found ' + JSON.stringify(cases));
  if (lines.some((l) => l.startsWith('── ') || (/^  [A-Z]+  /.test(l) && !/^  (PASS|FAIL)  /.test(l)))) return refuse('stage opened a section or printed an unexpected gutter word');
  const failures = cases[0].startsWith('  FAIL  ') ? 1 : 0;
  if (record.returned !== failures) return refuse('returned ' + record.returned + ' but printed ' + failures + ' FAIL');
  for (const line of lines) print(line);
  if (run.stderr !== '') printErr(run.stderr);
  return failures;
}

/** Planted stage records exercise the same reader as real ordinary children. */
function assembleStageControlFaults(): string[] {
  const faults: string[] = [];
  if (ASSEMBLE_STAGES.join(',') !== 'AE01,AE02,AE03,AE04') faults.push('stage sequence missing, duplicated or out of order');
  const known = ['demo'];
  const args = [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', 'stage.json'];
  const parsed = readAssembleStageArgs(args, known);
  if (typeof parsed === 'string' || parsed.example !== 'demo' || parsed.stage !== 'AE01' || parsed.result !== 'stage.json') faults.push('healthy stage selector refused');
  for (const planted of [[], args.slice(0, 4), [ASSEMBLE_STAGE_FLAG, 'unknown', 'AE01', '--result', 'x'], [ASSEMBLE_STAGE_FLAG, 'demo', 'AE99', '--result', 'x'], [...args, '--result', 'again'], [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', '--result']]) {
    const refusal = readAssembleStageArgs(planted, known);
    if (typeof refusal !== 'string' || !refusal.includes('ASSEMBLE_STAGE_SELECTOR')) faults.push('invalid stage selector accepted: ' + JSON.stringify(planted));
  }
  for (const stage of ASSEMBLE_STAGES) {
    const read = readAssembleStageArgs([ASSEMBLE_STAGE_FLAG, 'demo', stage, '--result', 'stage.json'], known);
    if (typeof read === 'string' || read.stage !== stage) faults.push('known stage selector refused: ' + stage);
  }
  const key = 'assemble-examples@demo/AE01';
  const name = 'AE01_EXAMPLE_ASSEMBLES_GREEN_AND_DETERMINISTIC[demo]';
  const fixture = (over: Partial<WorkerRun>): WorkerRun => ({ key, status: 0, stdout: '  PASS  ' + name + '\n          detail\n          origin: fixture\n', stderr: '', result: JSON.stringify({ key, returned: 0 }), ...over });
  const read = (run: WorkerRun | undefined): { value: number | string; out: string; err: string } => {
    const out: string[] = [], err: string[] = [];
    try { return { value: replayAssembleStage('demo', 'AE01', run, (l) => out.push(l), (s) => err.push(s)), out: out.join('\n'), err: err.join('') }; }
    catch (e) { return { value: (e as Error).message, out: out.join('\n'), err: err.join('') }; }
  };
  const healthy = read(fixture({ stderr: 'fixture stderr\n' }));
  if (healthy.value !== 0 || healthy.out + '\n' !== fixture({}).stdout || healthy.err !== 'fixture stderr\n') faults.push('healthy stage bytes/count changed');
  const red = read(fixture({ stdout: '  FAIL  ' + name + ': planted\n', result: JSON.stringify({ key, returned: 1 }) }));
  if (red.value !== 1 || red.out !== '  FAIL  ' + name + ': planted') faults.push('stage FAIL was hidden or recounted');
  const planted: Array<WorkerRun | undefined> = [undefined, fixture({ status: 1 }), fixture({ result: null }), fixture({ result: '{' }), fixture({ result: 'null' }), fixture({ key: key + '-other' }), fixture({ result: JSON.stringify({ key: 'other', returned: 0 }) }), fixture({ result: JSON.stringify({ key, crash: 'planted crash' }) }), fixture({ result: JSON.stringify({ key, returned: -1 }) }), fixture({ stdout: '' }), fixture({ stdout: fixture({}).stdout + fixture({}).stdout }), fixture({ stdout: '  PASS  AE02_WRONG[demo]\n' }), fixture({ stdout: '  FAIL  ' + name + ': planted\n' }), fixture({ result: JSON.stringify({ key, returned: 1 }) }), fixture({ stdout: '── unexpected ──\n' + fixture({}).stdout }), fixture({ stdout: fixture({}).stdout + '  SKIP  omitted\n' })];
  for (const run of planted) if (!(typeof read(run).value === 'string' && String(read(run).value).includes('ASSEMBLE_STAGE_ACCOUNTING'))) faults.push('invalid stage record accepted');
  return faults;
}

/** The original case blocks, each in an ordinary child with its own address space. */
export function runAssembleExampleStage(ex: string, stage: AssembleStage): number {
  const name = basename(ex);
  const { say, bad } = counter();
  switch (stage) {
  case 'AE01': {
    let detail: string;
    let ok = false;
    try {
      const input = {
        source: readPng(join(ex, 'inputs', 'painting.png')),
        full: readLayers(join(ex, 'inputs', 'layers', 'full')),
        head: readLayers(join(ex, 'inputs', 'layers', 'head')),
        ...stageFields(loadConfig(join(ex, 'config.json'))),
      };
      const a = assemble({ ...input, seamRule: DEFAULT_SEAM_RULE, projectRule: DEFAULT_PROJECT_RULE });
      const b = assemble({ ...input, seamRule: DEFAULT_SEAM_RULE, projectRule: DEFAULT_PROJECT_RULE });
      for (const line of provenanceLines(a.parts.parts)) console.log(line);
      const provenanceOk = a.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) &&
        !provenanceAddsUp({ ...p.provenance, edits: [...p.provenance.edits, { edit: 'cuts[999]', px: 1 }] }, p.opaque_px));
      const same = serializeParts(a.parts) === serializeParts(b.parts) && a.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(b.images[i].image))) === 0);
      const inside1005 = a.figure === null ? null : Uint8Array.from({length:a.figure.width*a.figure.height},(_,p)=>a.figure!.data[p*4]===255?1:0);
      const dc1005 = publicDiffControl(a.recomposite, sourceInRig(input.source, ...a.parts.rig_size), a.images, inside1005);
      ok = same && provenanceOk && dc1005.ok && a.parts.parts.every((p) => p.opaque_px > 0);
      detail = `${a.parts.parts.length} parts, two runs identical: ${same}; final provenance sums and each planted +1 edit refusal: ${provenanceOk}; ${dc1005.detail}; ${figuresLine(a.figures)}`;
    } catch (err) {
      detail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(`AE01_EXAMPLE_ASSEMBLES_GREEN_AND_DETERMINISTIC[${name}]`, ok, detail, "Original flat-block assembly: byte determinism, per-part provenance, and independent diff-map controls.");

    break;
  }
  case 'AE02': {
    let pDetail: string;
    let pOk = false;
    try {
      const painting = readPng(join(ex, 'inputs', 'painting.png'));
      const full = readLayers(join(ex, 'inputs', 'layers', 'full'));
      const head = readLayers(join(ex, 'inputs', 'layers', 'head'));
      const g = { sourceW: painting.width, sourceH: painting.height, ...proposeFields(loadEarlyConfig(join(ex, 'config.json'), 'layers')) };
      const crossed = [...layerFigures(full).map((f) => ['full', f] as const), ...layerFigures(head).map((f) => ['head', f] as const)].filter(([, f]) => implausibleRules(f).length > 0);
      const clean = proposePlan(full, head, g);
      const rest = layerFigures(full).find((f) => f.name === 'wings');
      const side = full.canvas.w;
      const hazed = rest === undefined ? null : proposePlan(withLayer(full, hazeLayer('wings', side, 2 * rest.restPx)), head, g);
      const topwear = full.layers.find((l) => l.name === 'topwear');
      const copied = topwear === undefined ? null : proposePlan(withLayer(full, { ...topwear, name: 'wings', tag: readTag('wings') as TagReading }), head, g);
      const hazeNotes = hazed?.notes.filter((n) => n.startsWith('wings: full run layer ')) ?? [];
      const note = hazeNotes[0] ?? '';
      pOk =
        crossed.length === 0 &&
        !clean.notes.some((n) => n.includes('PLAN_LAYER_')) &&
        hazed !== null &&
        JSON.stringify(hazed.plan) === JSON.stringify(clean.plan) &&
        JSON.stringify(hazed.extend_below_crop) === JSON.stringify(clean.extend_below_crop) &&
        // Issue #308: the wings' in-no-row note follows the full run's layer from empty to the haze; every other note is as before.
        hazeNotes.length === 1 &&
        hazed.notes.filter((n) => n !== note && !n.startsWith('wings: in no plan row — ')).join('|') === clean.notes.filter((n) => !n.startsWith('wings: in no plan row — ')).join('|') &&
        hazed.notes.filter((n) => n.startsWith('wings: in no plan row — full run: ') && n.includes(', crosses PLAN_LAYER_TRANSLUCENT, PLAN_LAYER_BACKGROUND (named with its figures in the note below)')).length === 1 &&
        note.startsWith('wings: full run layer 80.0% translucent, 100.0% background-coloured, 2.000x the rest of the figure -> not proposed by PLAN_LAYER_TRANSLUCENT') &&
        copied !== null &&
        copied.plan.some((p) => p[2] === 'wings') &&
        !copied.notes.some((n) => n.includes('PLAN_LAYER_'));
      pDetail = `${full.layers.length + head.layers.length} layers, ${crossed.length} crossing a rule${crossed.length > 0 ? ` (${crossed.map(([run, f]) => `${run}:${f.name} ${implausibleRules(f).join('+')}`).join(', ')})` : ''}; haze over ${rest === undefined ? '?' : 2 * rest.restPx} px -> "${note}"; a topwear copy as wings -> ${copied?.plan.some((p) => p[2] === 'wings') ? 'proposed' : 'NOT proposed'}`;
      if (!pOk) pDetail += '; diagnostic ' + JSON.stringify({ samePlan: JSON.stringify(hazed?.plan) === JSON.stringify(clean.plan), sameExtend: JSON.stringify(hazed?.extend_below_crop) === JSON.stringify(clean.extend_below_crop), clean: clean.notes, haze: hazed?.notes, copied: copied?.notes });
    } catch (err) {
      pDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(
      `AE02_EXAMPLE_LAYERS_PASS_EVERY_PLAUSIBILITY_RULE_AND_A_PLANTED_HAZE_DOES_NOT[${name}]`,
      pOk,
      pDetail,
      "Original full/head layers pass plausibility; the planted translucent background haze is named and omitted without changing the other plan entries.",
    );

    break;
  }
  case 'AE03': {
    let uDetail: string;
    let uOk = false;
    try {
      const painting = readPng(join(ex, 'inputs', 'painting.png'));
      const full = readLayers(join(ex, 'inputs', 'layers', 'full'));
      const head = readLayers(join(ex, 'inputs', 'layers', 'head'));
      const prop = proposePlan(full, head, { sourceW: painting.width, sourceH: painting.height, ...proposeFields(loadEarlyConfig(join(ex, 'config.json'), 'layers')) });
      const rows = new Set([...prop.plan.map((e) => e[2]), ...prop.extend_below_crop.map((e) => e.tag)]);
      const tags = [...new Set([...full.layers, ...head.layers].map((l) => l.name))];
      const named = (t: string): number => prop.notes.filter((n) => n.startsWith(`${t}: in no plan row — `)).length;
      const wrong = tags.filter((t) => (rows.has(t) ? 1 : 0) + named(t) !== 1);
      const left = tags.filter((t) => !rows.has(t));
      const nose = prop.notes.find((n) => n.startsWith('nose: in no plan row — ')) ?? '';
      const accounts = (notes: readonly string[]): boolean => tags.every(tag => (rows.has(tag) ? 1 : 0) + notes.filter(note => note.startsWith(`${tag}: in no plan row — `)).length === 1);
      const missingNote = prop.notes.filter(note => !note.startsWith('nose: in no plan row — '));
      uOk = wrong.length === 0 && left.length > 0 && nose.includes('add ["nose", "head", "nose"] to assemble.plan after the row that takes "face"') && accounts(prop.notes) && !accounts(missingNote);
      uDetail = `${tags.length} tags over both runs, ${tags.length - left.length} in a row, ${left.length} named in no row (${left.join(', ')}); named other than once: ${wrong.join(', ') || 'none'}; nose note ${nose === '' ? 'ABSENT' : 'names the head-run row'}`;
    } catch (err) {
      uDetail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    }
    say(
      `AE03_EVERY_TAG_OF_EITHER_RUN_IS_IN_A_ROW_OR_NAMED_ONCE_IN_NO_ROW[${name}]`,
      uOk,
      uDetail,
      "Every original full/head tag occurs in a plan row or exactly one explicit no-row note. Deleting the nose note fails this same accounting.",
    );
    break;
  }
  case 'AE04': {
    // Issue #944: an example declares the pinhole bar in its tracked requirements.json and must stay green at 0; one
    // that does not must SKIP, and its README must name every pinhole the stack holds (boxes, and #953 for why).
    const declaredAt = join(ex, 'requirements.json');
    let detail = '';
    let ok = false;
    const out = temp(`pinholes-${name}`);
    try {
      const declared = existsSync(declaredAt) && pinholesRequired(readRequirements(declaredAt));
      const lines: string[] = [];
      const r = assembleStage(
        { source: join(ex, 'inputs', 'painting.png'), full: join(ex, 'inputs', 'layers', 'full'), head: join(ex, 'inputs', 'layers', 'head'), config: join(ex, 'config.json'), project: DEFAULT_PROJECT_RULE, ...(declared ? { requirements: declaredAt } : {}) },
        { partsJson: join(out, 'rig', 'parts.json'), partsDir: join(out, 'rig', 'parts'), recomposite: join(out, 'render', 'recomposite_rig.png'), errorMap: join(out, 'render', 'recomposite_error_rig.png') },
        (l) => lines.push(l),
      );
      const rule = lines.filter((l) => l.startsWith(`${PINHOLES_RULE}: `));
      const noFigureMaskLine = r.figure === null && r.figureMask === undefined && !lines.some((l) => l.includes('figure mask (') || l.includes('figure rim '));
      if (declared) {
        ok = noFigureMaskLine && rule.length === 1 && rule[0].startsWith(`${PINHOLES_RULE}: PASS — 0 pinholes`);
        detail = `declared in requirements.json: ${rule.map((l) => l.slice(0, 100)).join(' | ') || 'no pinhole line'}; figure mask line absent without scene: ${noFigureMaskLine}`;
      } else {
        const [W, H] = r.parts.rig_size;
        const measured = measurePinholes(sourceInRig944(readSource944(join(ex, 'inputs', 'painting.png')), W, H), r.images).map(pinholeBox944).sort();
        const readmeLines = readFileSync(join(ex, 'README.md'), 'utf8').split('\n').filter((l) => l.includes(`\`${PINHOLES_RULE}: SKIP\``));
        const named = readmeLines.flatMap((l) => [...l.matchAll(/`(\d+,\d+ \d+x\d+)`/g)].map((m) => m[1])).sort();
        const linked = readmeLines.some((l) => l.includes('https://github.com/rig-c/parts/issues/953'));
        ok = noFigureMaskLine && rule.length === 1 && rule[0].startsWith(`${PINHOLES_RULE}: SKIP — not measured, not a pass`) && measured.length > 0 && named.join('|') === measured.join('|') && linked;
        detail = `undeclared: ${rule.map((l) => l.slice(0, 60)).join(' | ') || 'no pinhole line'}; measured ${measured.length} pinhole(s) ${measured.join(', ') || '(none: declare the bar in requirements.json)'}; README names ${named.join(', ') || 'none'}${linked ? ', links #953' : ', does NOT link #953'}; figure mask line absent without scene: ${noFigureMaskLine}`;
      }
    } catch (err) {
      detail = `refused or crashed: ${(err as Error).message.split('\n')[0]}`;
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    say(
      `AE04_EXAMPLE_PINHOLES_DECLARED_PASS_AT_0_OR_UNDECLARED_SKIP_WITH_THE_README_NAMING_THEM[${name}]`,
      ok,
      detail,
      "Declared zero pinholes pass. A private missing-texel derivative SKIPs only with exact documented boxes; declaring that same defect is refused in CH945.",
    );
    break;
  }
  }
  return bad();
}

function runGroundExamplesSuite(): number | null {
  return runGroundExamplesSuiteImpl({ ROOT, temp, validationHole, sampleProduction });
}

function runAssembleExamplesSuite(_corpus: string | null = null, pre = false): number | null {
  const part = splitPart('assemble-examples');
  if (part.head) section('assemble: original sample provenance, masks, layer accounting and pinholes');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('assemble-examples') : null;
  if (!part.has('standard')) return 0;
  const dir = temp('sample-assemble');
  let failures = 0;
  try {
    const view = sampleView(join(dir, 'views'), 'standard', input);
    for (const stage of (pre ? ['AE02'] as const : ASSEMBLE_STAGES)) failures += sampleProduction('assemble:' + stage, () => runAssembleExampleStage(view, stage));
    if (!pre) failures += sampleProduction('assemble:undeclared-pinhole', () => runAssembleExampleStage(validationPinholeView(input, join(dir, 'pinhole')), 'AE04'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return failures;
}

function assembleStageMain(args: readonly string[]): void {
  const request = readAssembleStageArgs(args, ['standard', 'pinhole']);
  if (typeof request === 'string') {
    console.error('selftest: ' + request);
    process.exit(2);
  }
  const { example, stage, result } = request;
  const key = assembleStageKey(example, stage);
  let record: { key: string; returned: number } | { key: string; crash: string };
  const dir = temp('sample-stage');
  try {
    const input = validationInput(ROOT);
    if (input === null) throw new Error('validation stage input is absent');
    const view = example === 'pinhole' ? validationPinholeView(input, join(dir, 'pinhole')) : sampleView(dir, 'standard', input);
    record = { key, returned: runAssembleExampleStage(view, stage) };
  } catch (err) {
    record = { key, crash: (err as Error).stack ?? String(err) };
  }
  rmSync(dir, { recursive: true, force: true });
  writeFileSync(result, JSON.stringify(record));
}

function runInputsExamplesSuite(): number | null {
  return runInputsExamplesSuiteImpl({ ROOT, validationHole });
}

function runPromptSuite(): number {
  return runPromptSuiteImpl(ROOT);
}

/** Inventory for byte parity. Render receipts sit beside frames.json under build's check/. */
function treeProductFiles(dir: string): string[] {
  const files = filesUnder(dir);
  const paths = new Set(files);
  return files.filter(file => {
    // Issue #1541: Parts' stage records measure the run and are checked by tools/check_run_record.ts.
    if (file === BUILD_RUN_FILE || file === CHECK_RUN_FILE) return false;
    return !(file.startsWith(`check${sep}`) && basename(file) === RIGC_RENDER_RUN_FILE &&
      paths.has(join(dirname(file), 'frames.json')));
  });
}

/**
 * Compare the output inventories and bytes, blanking the two clocks in rigc's
 * build run stamp before applying the caller's normaliser. Each difference
 * names the relative path. An empty first inventory is also a difference.
 */
function treeDiff(a: string, b: string, normalise: (bytes: Buffer, file: string) => Buffer = (bytes) => bytes): string[] {
  const out: string[] = [];
  const fa = treeProductFiles(a);
  const fb = treeProductFiles(b);
  if (fa.length === 0) out.push(`${a} holds nothing`);
  for (const f of [...new Set([...fa, ...fb])].sort()) {
    if (!fa.includes(f) || !fb.includes(f)) {
      out.push(`${f}: only under ${fa.includes(f) ? a : b}`);
      continue;
    }
    const x = normalise(blankRigcRunClock(readFileSync(join(a, f)), f), f);
    const y = normalise(blankRigcRunClock(readFileSync(join(b, f)), f), f);
    if (x.equals(y)) continue;
    let at = 0;
    while (at < x.length && at < y.length && x[at] === y[at]) at++;
    out.push(`${f}: differs from byte ${at} (${JSON.stringify(x.subarray(at, at + 24).toString('latin1'))} vs ${JSON.stringify(y.subarray(at, at + 24).toString('latin1'))})`);
  }
  return out;
}

/** A file's text, or "" when it is absent. */
function readOr(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function runComfySuite(): number {
  return runComfySuiteImpl(ROOT, failLine, readJsonFile, runCli, readOr, treeDiff);
}

// ---------------------------------------------------------------------------
// the extra suite: a corpus of real See-through output, read only
// ---------------------------------------------------------------------------

/** The corpus directory, if one was named; a name that does not exist exits 2. */
function corpusDir(): string | null {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--corpus');
  let named: string | null = null;
  if (at !== -1) {
    const value = argv[at + 1];
    if (value === undefined) {
      console.error('selftest: --corpus needs a path');
      process.exit(2);
    }
    named = resolve(value);
  } else {
    const set = envTwin(process.env, ENV_TWINS.corpus);
    if (set !== null) named = resolve(set.value);
  }
  if (named === null) return null;
  if (!existsSync(named)) {
    // A typo must not read as "no corpus": the one caller who asked for the
    // extra suite would be the one caller who silently does not get it.
    console.error(`selftest: --corpus named ${named}, which does not exist`);
    process.exit(2);
  }
  return named;
}

/**
 * Where what the readers saw disagrees with what the reference's parts.json
 * records. `seen` is every `<run>:<layer name>` the wrapper reader returned for
 * the example's two runs. The reference assembler writes a `ghost_px` entry for
 * every layer it read, so its keys are the layer set it saw, and every part's
 * `from` must be one of them — but a part cut from the painting
 * (`painting:<name>`, an `assemble.patches` entry), which no layer holds;
 * `planMismatch` places those against the config's patches. Empty means the
 * two agree.
 */
function layerSetMismatch(seen: ReadonlySet<string>, expected: PartsFile): string[] {
  const out: string[] = [];
  const recorded = new Set(Object.keys(expected.ghost_px));
  const onlySeen = [...seen].filter((k) => !recorded.has(k)).sort();
  const onlyRecorded = [...recorded].filter((k) => !seen.has(k)).sort();
  if (onlySeen.length > 0) out.push(`read here but absent from ghost_px: ${onlySeen.join(', ')}`);
  if (onlyRecorded.length > 0) out.push(`in ghost_px but not read here: ${onlyRecorded.join(', ')}`);
  const unsourced = expected.parts.filter((p) => !seen.has(p.from) && !p.from.startsWith(`${PAINTING_RUN}:`)).map((p) => `${p.name} <- ${p.from}`);
  if (unsourced.length > 0) out.push(`parts whose from is no layer read here: ${unsourced.join(', ')}`);
  return out;
}

/**
 * Where a config's plan, patches and cuts disagree with the expected parts
 * list: same names, same `<run>:<tag>` (a patch's is `painting:<name>`, a
 * cut's piece its from part's), in the order the stage draws them
 * (`drawOrder`: "back" patches and cuts, each plan part after the patches and
 * cuts drawn before it, "front" patches and cuts). With neither that is the plan.
 * With `limbs` (issue #372: wind's), the order is the stage's `limbOrder`: each
 * part a limb takes leaves it, and the limb's segments, each `<run>:<tag>` of
 * the part it takes, stand where its first segment's part stood.
 */
function planMismatch(plan: ReadonlyArray<readonly [string, string, string]>, expected: PartsFile, patches: readonly Patch[] = [], cuts: readonly Cut[] = [], limbs: Readonly<Record<string, Limb>> = {}): string[] {
  const limbParts: LimbPart[] = Object.entries(limbs).flatMap(([l, limb]) =>
    limb.segments.map((sg, k) => ({ limb: l, segment: k, part: sg.part, of: sg.from, record: { name: l, segment: k, of: sg.from, bone: sg.bone } })),
  );
  const order = limbOrder(drawOrder(plan.map(([name]) => name), patches, cuts), plan as PlanEntry[], cuts, limbParts);
  const want = order.map((d) => {
    if ('limb' in d) {
      const from = plan.find(([name]) => name === limbParts[d.limb].of);
      return `${limbParts[d.limb].part}=${from === undefined ? '?' : `${from[1]}:${from[2]}`}`;
    }
    if ('plan' in d) return `${plan[d.plan][0]}=${plan[d.plan][1]}:${plan[d.plan][2]}`;
    if ('cut' in d) {
      const from = plan.find(([name]) => name === cuts[d.cut].from);
      return `${cuts[d.cut].into}=${from === undefined ? '?' : `${from[1]}:${from[2]}`}`;
    }
    return `${patches[d.patch].name}=${PAINTING_RUN}:${patches[d.patch].name}`;
  });
  const got = expected.parts.map((p) => `${p.name}=${p.from}`);
  if (want.join('|') === got.join('|')) return [];
  const at = want.findIndex((w, i) => w !== got[i]);
  const i = at === -1 ? Math.min(want.length, got.length) : at;
  const what = patches.length === 0 ? `plan has ${want.length} part(s)` : `plan and patches have ${want.length} part(s) (${patches.length} patch(es))`;
  return [`${what}, parts.json ${got.length}; first difference at [${i}]: plan ${want[i] ?? 'ends'}, parts.json ${got[i] ?? 'ends'}`];
}

export function runValidationReaderProbe(input: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir, { recursive: true });
  const parts = readParts(join(out, 'parts.json'));
  const cfg = loadConfig(join(input, 'config.json'));
  const seen = new Set<string>();
  let layers = 0;
  for (const run of ['full', 'head']) for (const layer of readWrapperLayers(join(input, 'inputs', 'layers', run)).layers) { seen.add(`${run}:${layer.name}`); layers++; }
  const broken = join(dir, 'missing-png'); cpSync(join(input, 'inputs', 'layers', 'full'), broken, { recursive: true });
  const manifest = readJsonAt(join(broken, 'layers.json')) as { layers: Array<{ name: string }> };
  rmSync(join(broken, 'parts', `${manifest.layers[0].name}.png`));
  const missing = refusals(() => readWrapperLayers(broken));
  say('CO03_SAMPLE_INPUTS_READ_GREEN_AND_A_MISSING_PNG_IS_NAMED', layers > 0 && missing?.problems.some(p => p.code === 'LAYERS_PNG_PRESENT') === true,
    `${layers} layers over two complete runs; missing-PNG defect ${codes(missing)}`, 'the real wrapper reader, with a missing-file defect on an independent input copy');
  const dropped = new Set(seen); dropped.delete('full:topwear');
  const extra = new Set([...seen, 'head:earwear']);
  say('CO04_SAMPLE_LAYER_SET_MATCHES_PARTS_AND_DROPPED_OR_EXTRA_LAYERS_ARE_NAMED',
    layerSetMismatch(seen, parts).length === 0 && layerSetMismatch(dropped, parts).length > 0 && layerSetMismatch(extra, parts).length > 0,
    `${seen.size} layer identities; actual ghost/from comparison ${layerSetMismatch(seen, parts).join('; ') || 'equal'}; dropped and extra defects refused`, 'input readers and the gated producer independently account for every input layer');
  const plan = cfg.assemble.plan;
  const wrong = plan.map(row => row[0] === 'face' ? [row[0], row[1], 'nose'] as const : row);
  const planOf = (entries: ReadonlyArray<readonly [string, string, string]>, wanted: PartsFile = parts, patches: readonly Patch[] = cfg.assemble.patches ?? [], limbs = cfg.limbs ?? {}): string[] => planMismatch(entries, wanted, patches, cfg.assemble.cuts ?? [], limbs);
  say('CO05_SAMPLE_PLAN_MATCHES_PARTS_AND_WRONG_TAG_OR_MISSING_LIMBS_ARE_NAMED',
    planOf(plan).length === 0 && planOf(wrong).length > 0 && planOf(plan, parts, [], {}).length > 0,
    `actual plan ${planOf(plan).join('; ') || 'equal'}; wrong tag ${planOf(wrong).join('; ')}; omitted limbs ${planOf(plan, parts, [], {}).join('; ')}`, 'the plan reader uses the stage draw order and derives the limb pieces from the declared limbs');
  const face = parts.parts.find(part => part.name === 'face');
  if (face === undefined) throw new Error('validation patch control needs its face record');
  const at = parts.parts.indexOf(face);
  const patched: PartsFile = { ...parts, parts: [...parts.parts.slice(0, at), { ...face, name: 'gap', from: `${PAINTING_RUN}:gap` }, ...parts.parts.slice(at)] };
  const patch: Patch = { name: 'gap', box: [face.x, face.y, face.x + face.w, face.y + face.h], alpha: 'box', draw: { before: 'face' } };
  const unknown: PartsFile = { ...patched, parts: [...patched.parts, { ...face, name: 'earwear', from: 'head:earwear' }] };
  say('EX01_SAMPLE_PAINTING_PATCH_HAS_ITS_DRAW_POSITION_AND_IS_NOT_A_LAYER',
    planOf(plan, patched, [patch]).length === 0 && planOf(plan, patched, [{ ...patch, draw: 'front' }]).length > 0 &&
      planOf(plan, patched, []).length > 0 && planOf(plan, patched, [{ ...patch, name: 'other' }]).length > 0 &&
      layerSetMismatch(seen, patched).length === 0 && layerSetMismatch(seen, unknown).some(line => line.includes('earwear <- head:earwear')),
    'face-record-derived painting patch: before-face agrees; front/absent/wrong-name defects refused; painting is no layer, an unseen source still is', 'the comparator controls use the sample records; no patch image is generated and no art is cut');
}

export function runValidationStatsProbe(input: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir, { recursive: true });
  const expected = readJsonAt(join(out, 'rig', 'mesh_report.json')) as Array<{ part: string; vertices: number; triangles: number; mode?: string }>;
  const started = performance.now();
  const stats = runCli(['mesh-stats', '--config', join(input, 'config.json'), '--parts', out]);
  const ms = performance.now() - started;
  const raw = sampleScratchConfig(join(input, 'config.json'), dir);
  const torso = (raw.meshes as Record<string, Record<string, unknown>>).topwear;
  const contour = torso.contour as { spacing: number }; delete torso.contour; torso.grid = contour.spacing / 2;
  const config = join(dir, 'lattice.json'); writeFileSync(config, JSON.stringify(raw));
  const lattice = runCli(['mesh-stats', '--config', config, '--parts', out]);
  const wrongStats = meshStatsDiffs(lattice.out, expected);
  say('MS05_SAMPLE_GRID_AND_CONTOUR_COUNTS_MATCH_THE_GATED_REPORT_AND_WRONG_MODE_IS_NAMED',
    stats.status === 0 && meshStatsDiffs(stats.out, expected).length === 0 && lattice.status === 0 && wrongStats.some(line => line.includes('mode')) && wrongStats.some(line => line.includes('triangles')),
    `${stats.out.trim().replaceAll('\n', ' | ')}; planted lattice: ${wrongStats.join('; ')}`, 'the real CLI counts every configured mesh; its mode/count/total comparator rejects the wrong mode');
  const quick = (elapsed: number): boolean => elapsed < 5000;
  say('MS06_SAMPLE_MESH_STATS_RUNS_UNDER_5_S', stats.status === 0 && quick(ms) && !quick(5001), `${ms.toFixed(3)} ms including Bun; bound 5000 ms; planted 5001 ms refused by the same predicate`, 'ordinary-pool CLI wall clock, unchanged five-second bar');
}

export function runValidationBoundaryProbe(input: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  mkdirSync(dir, { recursive: true });
  const parts = readParts(join(out, 'parts.json'));
  const rig = readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec;
  const declaration = readRequirements(join(input, 'requirements.json')).boundary_colour;
  if (declaration === undefined) throw new Error('validation has no boundary declaration');
  const boundaryInput = { build: join(out, 'check', 'build'), stage: rig.skeleton, parts, partsDir: join(out, 'parts'), imagesDir: join(out, 'rig', 'images'), rig: rig as unknown as Record<string, unknown>, fps: IDLE_FPS };
  const problems: Problem[] = [];
  const boundary = measureBoundaryColour(officialRenderer(), boundaryInput, declaration, problems);
  const reference = join(dir, 'wrong-flat-reference'); cpSync(join(out, 'parts'), reference, { recursive: true });
  for (const file of readdirSync(reference).filter(file => file.endsWith('.png'))) {
    const path = join(reference, file), image = readPng(path);
    for (let p = 0; p < image.width * image.height; p++) image.data.set([128, 128, 128], p * 4);
    writeFileSync(path, encodePngBytes(image));
  }
  const wrongProblems: Problem[] = [];
  const wrongBoundary = measureBoundaryColour(officialRenderer(), { ...boundaryInput, partsDir: reference }, declaration, wrongProblems);
  say('CH942_SAMPLE_BOUNDARY_COLOUR_PASSES_AND_WRONG_FLAT_COLOUR_IS_NAMED',
    boundary.status === 'PASS' && boundary.unmeasured.length === 0 && boundary.boundary_pairs > 0 && boundary.frames > 1 && problems.length === 0 &&
      wrongBoundary.status === 'FAIL' && wrongProblems.some(problem => problem.code === 'CHECK_BOUNDARY_COLOUR_STEP'),
    `positive ${boundary.status}, ${boundary.boundary_pairs} readings, worst ${boundary.worst?.excess}; monochrome-reference defect ${wrongBoundary.status}, worst ${wrongBoundary.worst?.excess}, ${wrongProblems.map(p => p.code).join(', ')}`, "The actual gated candidate passes the declared boundary allowance. An independent wrong-reference RGB copy is rejected in CH945.");
  const check = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
  const seams = check[MOTION_SEAM_LINE] as MotionSeamLine;
  const dest = join(dir, 'seams');
  const rendered = rigcRunnerAt(suiteRigc(), spawnRigc)(['render', '--candidate', join(out, 'check', 'build'), '--seam', seams.pairs.map(pair => `${pair.a}:${pair.b}`).join(','), '--fps', String(IDLE_FPS), '--max', '16', '--out', dest]);
  const rows = rendered.status === 0 ? readMotionSeamBackground(dest, seams.animations, IDLE_FPS, seams.pairs) : [];
  const failures: Problem[] = [], defectFailures: Problem[] = [];
  const required = motionSeamRequired(seams, rows, 'validation requirements', failures);
  const badRows = structuredClone(rows);
  if (badRows[0] !== undefined) badRows[0].hits.push({ index: 0, time: 0, px: 1, cell: 1, box: [0, 0, 1, 1] });
  const rejected = motionSeamRequired(seams, badRows, 'validation requirements', defectFailures);
  say('CH913_SAMPLE_EVERY_DECLARED_SEAM_PAIR_HAS_ZERO_BACKGROUND_AND_ONE_CELL_IS_REFUSED',
    required.status === 'PASS' && failures.length === 0 && required.pairs.filter(pair => pair.class === 'body-root').length === 1 && required.pairs.filter(pair => pair.class === 'internal-joint').length === 1 &&
      rows.length === required.pairs.length * seams.animations.length && rows.every(row => row.status === 'read' && row.hits.length === 0 && row.frames === row.banded) &&
      rejected.status === 'FAIL' && defectFailures.some(problem => problem.code === 'CHECK_SEAM_OVER_MOTION_REQUIRED'),
    `${rows.length} stock rows across ${seams.animations.join(',')}; positive ${required.status}; planted single gapOpen cell ${rejected.status}: ${defectFailures.map(p => p.code + ' ' + p.object).join('; ')}`, "Stock rendered seam readings cover every declared sample pair and frame with zero background cells. The single-cell defect is exercised in CH945.");
}

export function runValidationMeasurementsProbe(input: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  runValidationReaderProbe(input, out, join(dir, 'readers'), say);
  runValidationStatsProbe(input, out, join(dir, 'stats'), say);
  runValidationBoundaryProbe(input, out, join(dir, 'boundary'), say);
}

function runCorpusSuite(dir: string | null): number | null {
  // Keep the shared probe visible to the runner's source walker before the moved corpus cases.
  const readSample: typeof runValidationReaderProbe = (input, out, scratch, say) =>
    runValidationReaderProbe(input, out, scratch, say);
  return runCorpusSuiteImpl(dir, { ROOT, runValidationReaderProbe: readSample, sampleBuild, temp, validationHole });
}

export type CorpusSuiteDependencies = {
  ROOT: typeof ROOT;
  runValidationReaderProbe: typeof runValidationReaderProbe;
  sampleBuild: typeof sampleBuild;
  temp: typeof temp;
  validationHole: typeof validationHole;
};

function runStructureSuite(): number {
  return runStructureSuiteImpl({
    ROOT, buildRig, codes, constraintRender, readJsonAt, readPartSet, refusals, temp, validationHole, writeProposeFixture,
  });
}

export type StructureSuiteDependencies = {
  ROOT: typeof ROOT;
  buildRig: typeof buildRig;
  codes: typeof codes;
  constraintRender: typeof constraintRender;
  readJsonAt: typeof readJsonAt;
  readPartSet: typeof readPartSet;
  refusals: typeof refusals;
  temp: typeof temp;
  validationHole: typeof validationHole;
  writeProposeFixture: typeof writeProposeFixture;
};

// ---------------------------------------------------------------------------
// the tree itself
// ---------------------------------------------------------------------------

/**
 * The `.gitignore` entries, read by a deliberately small matcher: a bare name
 * matches that path component anywhere, a leading `/` anchors it to the root,
 * and `*` matches within one component. A pattern using anything else is a
 * fault rather than a guess (`ignoreReaderFaults`).
 */
function ignorePatterns(): string[] {
  const path = join(ROOT, '.gitignore');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

function ignoreReaderFaults(patterns: string[]): string[] {
  return patterns.filter((p) => /[!?[\]]|\*\*/.test(p) || p.endsWith('/')).map((p) => `.gitignore pattern "${p}" uses syntax this reader does not implement`);
}

function ignored(rel: string, patterns: string[]): boolean {
  const parts = rel.split('/');
  const glob = (pattern: string, text: string): boolean => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(text);
  return patterns.some((p) => {
    if (p.startsWith('/')) {
      const anchored = p.slice(1).split('/');
      return anchored.every((seg, i) => parts[i] !== undefined && glob(seg, parts[i]));
    }
    return parts.some((seg) => glob(p, seg));
  });
}

/**
 * The files a commit of this tree would carry: everything under the root
 * minus `.git` and what `.gitignore` excludes — read off the disk rather than
 * off git, so the population is the same before the first commit as after it.
 */
function treeFiles(): string[] {
  const patterns = ignorePatterns();
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const abs = join(dir, entry);
      const rel = relative(ROOT, abs).split(sep).join('/');
      if (rel === '.git' || ignored(rel, patterns)) continue;
      if (statSync(abs).isDirectory()) walk(abs);
      else out.push(rel);
    }
  };
  walk(ROOT);
  return out;
}

const TEXT_FILE = /\.(ts|js|cjs|mjs|json|md|yml|yaml|lock|txt|sh|svg)$|(^|\/)(\.gitignore|LICENSE)$|^\.gitattributes$|^\.githooks\/pre-commit$/;
const SELFTEST_SOURCE_FILE = /^(?:selftest\.ts|selftest\/.*\.ts)$/;
/** The binary files the tree may carry: fixture PNGs and PSDs, and the examples' contact sheets and reference renders. */
const IMAGE_FILE = /\.(png|psd|jpg|webp|gif)$/;

function scanText(files: ReadonlyArray<readonly [string, string]>, test: (text: string) => string | null): string[] {
  const hits: string[] = [];
  for (const [name, text] of files) {
    const hit = test(text);
    if (hit !== null) hits.push(`${name}: ${hit}`);
  }
  return hits;
}

const HANGUL = new RegExp(
  `[${String.fromCharCode(0x1100)}-${String.fromCharCode(0x11ff)}${String.fromCharCode(0x3130)}-${String.fromCharCode(0x318f)}${String.fromCharCode(0xac00)}-${String.fromCharCode(0xd7a3)}]`,
);
const LAN_PREFIX = ['192', '168', ''].join('.');

// ▼▼▼ FORBIDDEN NAMES — the one place in this repository these words may appear ▼▼▼
//
// Character names from the private reference corpus. They must never appear in
// any other file of this tree — code, docs, fixtures, notes bound for a commit —
// because this repository is public and that corpus is not. `TY04` scans every
// text file for them and excludes only the lines between these two markers.
const FORBIDDEN_NAMES: readonly string[] = ['gyeongpae', 'yoyeon', 'chaebong', 'chunun', 'gyeonghong', 'lanyang', 'neungpa', 'seomwol', 'guunmong'];
// ▲▲▲ FORBIDDEN NAMES — end ▲▲▲

const FORBIDDEN_BEGIN = '// ▼▼▼ FORBIDDEN' + ' NAMES';
const FORBIDDEN_END = '// ▲▲▲ FORBIDDEN' + ' NAMES — end';

function withoutForbiddenBlock(text: string): string {
  const a = text.indexOf(FORBIDDEN_BEGIN);
  const b = a < 0 ? -1 : text.indexOf(FORBIDDEN_END, a);
  return a < 0 || b < 0 ? text : text.slice(0, a) + text.slice(b + FORBIDDEN_END.length);
}

function forbiddenNameIn(text: string): string | null {
  const lower = withoutForbiddenBlock(text).toLowerCase();
  const found = FORBIDDEN_NAMES.filter((n) => lower.includes(n));
  return found.length === 0 ? null : `names ${found.join(', ')}`;
}

/** Every `any` keyword a TypeScript file writes, with its line and whether an eslint-disable bracket covers it. */
function anyKeywords(name: string, text: string): Array<{ line: number; bracketed: boolean }> {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const src = text.split('\n');
  const open = (l: string): boolean => /eslint-disable\s+@typescript-eslint\/no-explicit-any/.test(l) && !/eslint-disable-(next-)?line/.test(l);
  const close = (l: string): boolean => /eslint-enable\s+@typescript-eslint\/no-explicit-any/.test(l);
  return lines.map((line) => {
    let inside = false;
    for (let i = 0; i < line - 1; i++) {
      if (open(src[i])) inside = true;
      if (close(src[i])) inside = false;
    }
    return { line, bracketed: inside };
  });
}

/** The code with every comment and every string, template and regex body blanked, offsets kept. */
function codeOnly(name: string, text: string): string {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const chars = text.split('');
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' ';
  };
  const seen = new Set<number>();
  const comments = (pos: number): void => {
    for (const r of [...(ts.getLeadingCommentRanges(text, pos) ?? []), ...(ts.getTrailingCommentRanges(text, pos) ?? [])]) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      blank(r.pos, r.end);
    }
  };
  const visit = (node: ts.Node): void => {
    comments(node.pos);
    comments(node.end);
    const literal =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node);
    if (literal) blank(node.getStart(sf) + 1, node.end - 1);
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return chars.join('');
}

const IMPURE: Array<[RegExp, string]> = [
  [/\bDate\s*\.\s*now\b|\bnew\s+Date\b/, 'reads the clock'],
  [/\bperformance\s*\.\s*now\b/, 'reads the clock'],
  [/\bMath\s*\.\s*random\b|\bcrypto\s*\.\s*(getRandomValues|randomUUID)\b/, 'draws randomness'],
  [/\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b/, 'opens the network'],
  [/\bfrom\s+['"]node:(http|https|net|dns|tls|dgram|child_process)['"]/, 'imports a network or process module'],
];

function impurityIn(code: string, imports: string): string | null {
  for (const [re, what] of IMPURE) if (re.test(what.startsWith('imports') ? imports : code)) return what;
  return null;
}

const SUMMARY_START = '// the summary' + ' begins here';
const SUMMARY_END = '// the summary' + ' ends here';

/** Digits written into the summary's literal text — a figure typed rather than counted. */
function typedFigures(region: string): string[] {
  const sf = ts.createSourceFile('summary.ts', region, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (/\d/.test(node.text)) hits.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** Top-level numeric constants only the summary region reads — a hand-kept figure one hop away. */
function summaryOnlyConstants(source: string, from: number, to: number): string[] {
  const sf = ts.createSourceFile('selftest.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const numeric = new Map<string, number>();
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer !== undefined && ts.isNumericLiteral(d.initializer)) numeric.set(d.name.text, d.name.getStart(sf));
    }
  }
  const inside = new Set<string>();
  const outside = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && numeric.has(node.text) && node.getStart(sf) !== numeric.get(node.text)) {
      const at = node.getStart(sf);
      (at >= from && at < to ? inside : outside).add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...inside].filter((k) => !outside.has(k));
}

// The runtime version in CK51's named-entry positive fixture; TY10 holds the live pin to it.
const ENTRY_FIXTURE_SPINE_CORE = '4.3.13';
const SPINE_CORE = '@esotericsoftware/spine-core';
/** The upstream compiler's canonical npm name; the command remains `rigc`. */
const RIGC_PACKAGE = '@rig-c/core';

/** Where this repository's spine-core devDependency pin and the installed rig-c's devDependency pin disagree, or null when they are equal. */
function pinDrift(ours: { devDependencies?: Record<string, string> }, theirs: { version?: string; devDependencies?: Record<string, string> } | null): string | null {
  if (theirs === null) return 'node_modules/@rig-c/core/package.json is not there; run `bun install`';
  const a = ours.devDependencies?.[SPINE_CORE];
  const b = theirs.devDependencies?.[SPINE_CORE];
  if (a === undefined) return `package.json declares no ${SPINE_CORE} devDependency`;
  if (b === undefined) return `rig-c ${theirs.version ?? '?'} declares no ${SPINE_CORE} devDependency, so there is no pin to hold this one to`;
  return a === b ? null : `package.json pins ${SPINE_CORE} ${a}; rig-c ${theirs.version ?? '?'} develops against ${b}; the two must be equal`;
}

/** Hold CK51's generated pin to the live manifest, naming the manifest line on drift. */
function entryFixturePinDrift(file: string, text: string, fixturePin: string): string | null {
  const manifest = JSON.parse(text) as { devDependencies?: Record<string, string> };
  const actual = manifest.devDependencies?.[SPINE_CORE];
  if (actual === fixturePin) return null;
  const line = Math.max(1, text.split('\n').findIndex((row) => row.includes(JSON.stringify(SPINE_CORE))) + 1);
  return `${file}:${line} ${SPINE_CORE} pin ${actual ?? 'absent'}; CK51's named-entry fixture requires ${fixturePin}`;
}

/** A placement as one comparable string: kind, the names it reads, its constants and its fallback. */
function placementRow(p: Placement | null): string {
  if (p === null) return 'none';
  return `${p.kind} parts=${p.parts.join('|')} joints=${p.joints.map((j) => `${j.name}:${j.state}:${j.listed}:${j.score}`).join('|')} bones=${p.bones.join('|')} frame=${p.frame.join('|')} k=${p.constants.map((c) => `${c.name}=${c.value}`).join('|')} fb=${p.fallback ?? '-'}`;
}

/** The rows of a want table that a record set does not match, each saying what it found. */
function basisMismatch(records: readonly BoneBasis[], want: Record<string, [string, string]>): string[] {
  const wrong: string[] = [];
  for (const [bone, [o, t]] of Object.entries(want)) {
    const r = records.find((b) => b.bone === bone);
    if (r === undefined) wrong.push(`${bone}: no record`);
    else {
      if (!placementRow(r.origin).startsWith(o)) wrong.push(`${bone} origin ${placementRow(r.origin)} (want ${o}…)`);
      if (!placementRow(r.tip).startsWith(t)) wrong.push(`${bone} tip ${placementRow(r.tip)} (want ${t}…)`);
    }
  }
  return wrong;
}

function runDiagnosticsSuite(): number {
  return runDiagnosticsSuiteImpl({
    ROOT, basisMismatch, codes, placementRow, poseJoints, proposalConfig, readPartSet, refusals, runCli, temp, writeProposeFixture,
  });
}

function sameVertices(got: ReadonlyArray<readonly [number, number]>, want: ReadonlyArray<readonly [number, number]>): boolean {
  return got.length === want.length && got.every((v, i) => v[0] === want[i][0] && v[1] === want[i][1]);
}

function vertexText(vs: ReadonlyArray<readonly [number, number]>): string {
  return vs.map(([x, y]) => `(${x},${y})`).join(' ');
}

function runContourSuite(): number {
  return runContourSuiteImpl({
    contourCloth, contourRigConfig, refusals, sameVertices, suiteRigc, temp, vertexText,
  });
}

export type ContourSuiteDependencies = {
  contourCloth: typeof contourCloth;
  contourRigConfig: typeof contourRigConfig;
  refusals: typeof refusals;
  sameVertices: typeof sameVertices;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  vertexText: typeof vertexText;
};

// ---------------------------------------------------------------------------
// the contour mode wired: config, local weights, the rig stage, the comparison's definitions (issue #84, step 2)
// ---------------------------------------------------------------------------

/**
 * The rig fixture (fixtures/rig.ts) with `cloth` as a contour mesh and one
 * circle region on a bone `soft` at rig (18, 14), parent `body`. By hand:
 * `cloth` is 16x8 at rig (10, 10); padded by 4 it is 24x16 with top-left at
 * rig (6, 6), its art at padded x 4..19, y 4..11. Tolerance 0 and margin 1
 * give the outline `blockOutline(4, 4, 16, 8)` padded (fixtures/contour.ts):
 * the block one pixel larger on every side less its four corner pixels, 12
 * vertices from (4, 3) — rig (10, 9) first. The region (rig (18, 14), r 2, band 2) is padded
 * (12, 8): its spacing-1 grid holds the centre itself, and (12, 11), 3 px
 * below it — g = 1 − (3 − 2)/2 = 0.5.
 */
function contourRigConfig(edit: (c: Record<string, unknown>) => void = () => {}): Record<string, unknown> {
  const c = rigConfig();
  (c.bones as unknown[]).push({ name: 'soft', parent: 'body', at: [18, 14] });
  c.meshes = {
    cloth: {
      contour: { tolerance: 0, margin: 1, spacing: 4, 'x-why': { by: 'selftest' }, regions: [{ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, spacing: 1, band: 2, bone: 'soft', 'x-seen': 1 }] },
      r: 8,
      segments: ['hem'],
    },
  };
  edit(c);
  return c;
}

function contourCloth(c: Record<string, unknown>): Record<string, unknown> {
  return (c.meshes as Record<string, Record<string, unknown>>).cloth.contour as Record<string, unknown>;
}

function runContourWiringSuite(): number {
  return runContourWiringSuiteImpl({
    buildArgs, buildRig, codes, contourCloth, contourRigConfig, lastLines, refusals, rigCfg, runCli, temp,
  });
}

export type ContourWiringSuiteDependencies = {
  buildArgs: typeof buildArgs;
  buildRig: typeof buildRig;
  codes: typeof codes;
  contourCloth: typeof contourCloth;
  contourRigConfig: typeof contourRigConfig;
  lastLines: typeof lastLines;
  refusals: typeof refusals;
  rigCfg: typeof rigCfg;
  runCli: typeof runCli;
  temp: typeof temp;
};

function treeGuideCase(text: ReadonlyArray<readonly [string, string]>, say: ReturnType<typeof counter>['say']) {
  // TY16 — issue #343: every rule the source can print has exactly one row in the guide's rule/line tables, the row's
  // first cell starts with one anchor per name, and no row names a rule the source cannot print.
  const guideSources = runtimeRuleSources(text);
  const guideText = readDocument(join(ROOT, GUIDE_DOC));
  const rigc16 = rigcSources();
  const drift16 = ledgerDrift(guideSources, guideText, rigc16);
  const rowLine = (name: string): string => guideText.split('\n').find((l) => l.includes(`<a id="${name}"></a>`)) ?? '';
  const loopRow = rowLine('CHECK_LOOP_CLOSES');
  const usageRow = rowLine('USAGE');
  const plants16 = [
    ledgerDrift(guideSources, guideText.replace(`${rowLine('CHECK_RIGC_PACKAGE')}\n`, ''), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(`${loopRow}\n`, `${loopRow}\n${loopRow}\n`), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(`${usageRow}\n`, `${usageRow}\n| <a id="DEAD_RULE"></a>\`DEAD_RULE\` | planted | nothing |\n`), rigc16).faults,
    ledgerDrift(guideSources, guideText.replace(loopRow, loopRow.replace('<a id="CHECK_LOOP_CLOSES"></a>', '')), rigc16).faults,
    ledgerDrift([...guideSources, ['src/plant.ts', "export const p = { code: 'PLANTED_RULE', object: 'x', detail: 'y' };\n// code: 'COMMENT_RULE'\n"]], guideText, rigc16).faults,
    ledgerDrift([...guideSources, ['src/plant.ts', 'export const q = (n: string) => ({ code: `CHECK_${NOWHERE_DECLARED}`, object: n, detail: n });\n']], guideText, rigc16).faults,
    ledgerDrift(guideSources, guideText, [...rigc16, ['src/plant.ts', "function refuse(code: string, m: string): never { throw new MeshReductionError(code, m); }\nrefuse('PLANTED_MESH_CODE', 'x');\n"]]).faults,
    ledgerDrift(guideSources.map(([f, s]) => [f, s.replaceAll('instanceof MeshReductionError', 'instanceof Error')] as const), guideText, rigc16).faults,
  ];
  const discovery16 = runtimeRuleSources([
    ['cli.ts', "import './tools/adapter.ts'; import type { Shape } from './tools/types.ts';"],
    ['tools/adapter.ts', "export { rule } from './nested.ts';"],
    ['tools/nested.ts', "export const rule = 'PLANTED_RUNTIME_RULE'; // COMMENT_RULE"],
    ['tools/types.ts', "export type Shape = 'TYPE_ONLY_RULE';"],
    ['tools/check_adapter.ts', "export const rule = 'TEST_ONLY_RULE';"],
  ]);
  const discovered16 = emittableRules(discovery16);
  const discoveryHit16 = discovery16.map(([f]) => f).join(',') === 'cli.ts,tools/adapter.ts,tools/nested.ts' &&
    [...discovered16.names.keys()].join(',') === 'PLANTED_RUNTIME_RULE' && discovered16.unread.length === 0;
  const plantsHit16 =
    plants16[0].length === 1 && plants16[0][0].startsWith('CHECK_RIGC_PACKAGE is printed by src/check.ts:') &&
    plants16[1].length === 1 && /^CHECK_LOOP_CLOSES is named by 2 rows/.test(plants16[1][0]) &&
    plants16[2].length === 1 && /^DEAD_RULE is named by the row at line \d+ and the source cannot print it$/.test(plants16[2][0]) &&
    plants16[3].length === 1 && plants16[3][0].includes('names CHECK_LOOP_CLOSES and its first cell starts with the anchor(s) none') &&
    plants16[4].join() === 'PLANTED_RULE is printed by src/plant.ts:1 and no row names it' &&
    plants16[5].length === 1 && plants16[5][0].startsWith('a name template whose constant does not resolve: src/plant.ts:1') &&
    plants16[6].join() === 'PLANTED_MESH_CODE is printed by rig-c src/plant.ts:2 and no row names it' &&
    plants16[7].length === drift16.quoted && plants16[7].every((f) => / is named by the row at line \d+ and the source cannot print it$/.test(f));
  say(
    'TY16_EVERY_RULE_THE_SOURCE_CAN_PRINT_HAS_EXACTLY_ONE_ANCHORED_ROW_IN_THE_GUIDE',
    drift16.emitted > 0 && drift16.quoted > 0 && drift16.faults.length === 0 && plantsHit16 && discoveryHit16,
    `${GUIDE_DOC}: ${drift16.faults.length === 0 ? `the ${drift16.emitted} name(s) the source can print are the ${drift16.named} its ${drift16.rows} rule/line row(s) name, each on one row with its anchor (${drift16.quoted} of them rig-c's mesh codes, which this package quotes in its lines)` : drift16.faults.join('; ')}` +
      `; runtime dependency discovery ${discoveryHit16 ? 'caught the transitive rule and excluded type-only/test/comment rules' : 'FAILED'}; planted: a row dropped -> ${plants16[0].join('; ') || 'not found'} | a row twice -> ${plants16[1].join('; ') || 'not found'} | a row for a dead name -> ${plants16[2].join('; ') || 'not found'} | an anchor dropped -> ${plants16[3].join('; ') || 'not found'} | a new code in the source (and one in a comment) -> ${plants16[4].join('; ') || 'not found'} | a name template on an undeclared constant -> ${plants16[5].join('; ') || 'not found'} | a new code rig-c's mesh library throws -> ${plants16[6].join('; ') || 'not found'} | no source catching MeshReductionError -> ${plants16[7].length} row(s) named as for a code nothing prints`,
    "issue #343: the guide is the one ledger, and a FAIL line's pointer prints the row naming its rule; a rule with no row sends the pointer nowhere, a rule on two rows prints two answers, and a row for a rule nothing prints is advice about a line no build shows. Read in both directions from the syntax tree of src/, cli.ts and their local runtime dependencies, so a comment never counts",
  );

  return { guideSources, guideText, rowLine };
}
function treeNamesCase(text: ReadonlyArray<readonly [string, string]>, say: ReturnType<typeof counter>['say']) {
  // TY12 — this package was renamed to rig-parts, on rig-c's precedent (TY11), and then to the scoped @rig-c/parts
  // (#222) with rig-parts kept as its command and as an alias. The first former name stays only where the transition
  // keeps it (FORMER_NAME_SPANS, FORMER_NAME_LINES, CHANGELOG.md); the second is refused only on an install line
  // (installLineHits), since it is still the command. Spelled here only in pieces, as TY11 does.
  const ourPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name?: string; bin?: Record<string, string>; files?: string[] };
  const staleNameLines = (f: string, t: string): string[] => [...formerNameLines(f, t), ...installLineHits(f, t)];
  const formerHits = text.flatMap(([f, t]) => staleNameLines(f, t));
  const staleAllowances = staleFormerNameLines(text);
  const bins = ourPkg.bin ?? {};
  const launcher = bins[COMMAND_NAME];
  const binsOk =
    ourPkg.name === PACKAGE_NAME &&
    Object.keys(bins).sort().join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].sort().join() &&
    launcher !== undefined &&
    bins[FORMER_PACKAGE_NAME] === launcher &&
    existsSync(join(ROOT, launcher)) &&
    (ourPkg.files ?? []).includes(launcher.replace(/^\.\//, ''));
  const plantFormer = [
    staleNameLines('plant.md', `run \`${FORMER_PACKAGE_NAME} build\` here`),
    staleNameLines('plant.md', `the [${FORMER_PACKAGE_NAME}-examples](https://github.com/firejune/${FORMER_PACKAGE_NAME}-examples) repository`),
    staleNameLines('plant.ts', `const spec = '${FORMER_PACKAGE_NAME}-scene/1';`),
    staleNameLines('CHANGELOG.md', `* ${FORMER_PACKAGE_NAME} 0.1.0`),
    staleNameLines('README.md', `npm install -g ${FORMER_PACKAGE_NAME}`),
    staleNameLines('README.md', `\`npm install -g ${COMMAND_NAME}\` installs the`),
    staleNameLines('SKILL.md', `(bunx ${COMMAND_NAME}, or bun add -d ${COMMAND_NAME})`),
    staleNameLines('README.md', `run \`${COMMAND_NAME} build --config config.json\``),
    staleNameLines('README.md', `\`npm i -D ${PACKAGE_NAME}\` installs the`),
    staleNameLines('CHANGELOG.md', `* npm install -g ${COMMAND_NAME}`),
  ].map((h) => h.length);
  const aliasLine = FORMER_NAME_LINES[0][1];
  const plantStaleAllowance = staleFormerNameLines(text.map(([f, t]) => [f, f === 'package.json' ? t.split('\n').filter((l) => l !== aliasLine).join('\n') : t] as const));
  const env = ENV_TWINS.corpus;
  const twins = [envTwin({ [env[0]]: 'new', [env[1]]: 'old' }, env), envTwin({ [env[1]]: 'old' }, env), envTwin({ [env[0]]: '', [env[1]]: 'old' }, env), envTwin({}, env)];
  const twinsOk = twins[0]?.name === env[0] && twins[0]?.value === 'new' && twins[1]?.name === env[1] && twins[2]?.name === env[1] && twins[3] === null;
  const twinNames = Object.values(ENV_TWINS).every(([now, former]) => now.startsWith('RIG_PARTS_') && former === `SPINE_PARTS_${now.slice('RIG_PARTS_'.length)}`);
  say(
    'TY12_THE_FORMER_PACKAGE_NAME_ONLY_WHERE_THE_TRANSITION_KEEPS_IT',
    formerHits.length === 0 && staleAllowances.length === 0 && binsOk && plantFormer.join() === '1,0,0,0,1,1,1,0,0,0' && plantStaleAllowance.length === 1 && twinsOk && twinNames,
    `${text.length} text file(s): ${formerHits.length === 0 ? `none names ${FORMER_PACKAGE_NAME} outside CHANGELOG.md, the ${FORMER_NAME_SPANS.length} kept span(s) and the ${FORMER_NAME_LINES.length} kept line(s), and no install line names ${COMMAND_NAME} as the package` : formerHits.slice(0, 6).join('; ')}` +
      `${staleAllowances.length === 0 ? '' : `; kept line(s) no longer found: ${staleAllowances.join('; ')}`}; package.json ${ourPkg.name ?? '(no name)'}${ourPkg.name === PACKAGE_NAME ? '' : ` (${PACKAGE_NAME} was required)`}, bin ${JSON.stringify(bins)}${binsOk ? '' : ` (${COMMAND_NAME} and ${FORMER_PACKAGE_NAME} on one launcher that exists and is in files were required)`}` +
      `; planted: a command line, an examples link, a spec id, a changelog line, a README install line, then for ${COMMAND_NAME}: an npm install line, a line holding a bunx and a bun add, a command line, the scoped install line, a changelog install line -> ${plantFormer.join(', ')} hit(s) (1, 0, 0, 0, 1, 1, 1, 0, 0, 0 required); the alias bin line dropped -> ${plantStaleAllowance.join('; ') || 'not reported'}` +
      `; ${env[0]} and ${env[1]} set, the former alone, the new one empty, neither -> ${twins.map((t) => (t === null ? 'none' : t.name)).join(', ')}${twinNames ? '' : '; a twin is not RIG_PARTS_<x> over SPINE_PARTS_<x>'}`,
    "the package went from its first npm name to rig-parts beside rig-c's own rename, then to the toolchain's scope (#222); a sentence or command still naming the first one sends an agent to a name kept only for the transition, an install line naming the second installs an alias rather than the package, and an allowance that outlived its line would widen the rule unseen",
  );

}

function remeshApiExportFaults(path: string, source: string | undefined): string[] {
  if (source === undefined) return [`${path}: source file missing`];
  const expected = new Map([['ApplyMeshEditActInput', 'type-only'], ['RemeshResult', 'type-only'], ['applyMeshEditAct', 'runtime']]);
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const exports = new Map<string, string>();
  const bindingNames = (name: ts.BindingName): string[] => ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((element) => ts.isBindingElement(element) ? bindingNames(element.name) : []);
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      const kind = statement.isTypeOnly ? 'type-only' : 'runtime';
      if (clause === undefined) exports.set('*', kind);
      else if (ts.isNamespaceExport(clause)) exports.set(clause.name.text, kind);
      else for (const element of clause.elements) exports.set(element.name.text, element.isTypeOnly ? 'type-only' : kind);
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      exports.set(statement.isExportEquals ? 'export =' : 'default', 'runtime');
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
    if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) exports.set('default', 'runtime');
    else if (ts.isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        for (const name of bindingNames(variable.name)) exports.set(name, 'runtime');
      }
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) {
      const kind = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ? 'type-only' : 'runtime';
      if (statement.name !== undefined) exports.set(statement.name.text, kind);
    }
  }
  return [
    ...[...expected].flatMap(([name, kind]) => {
      const found = exports.get(name);
      if (found === undefined) return [`${path}: missing export ${name}`];
      return found === kind ? [] : [`${path}: ${name} is ${found}; expected ${kind}`];
    }),
    ...[...exports.keys()].filter((name) => !expected.has(name)).sort().map((name) => `${path}: unexpected export ${name}`),
  ];
}

// SHA-256 of the exact tracked validation manifests before assembly_config was inserted. The public
// examples' entries were retired by issue #1439: their parts.json is regenerated on Linux by
// tools/regenerate_examples.ts, held in content by its --check in CI and in form by EXP01.
const EXPECTED_PARTS_LEGACY_HASHES = new Map([
  ['fixtures/validation-inputs/expected/cloth/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/gesture/parts.json', 'a314ce7d8e0cfbd4a6b8a862f9de59a9684a02ca7626400d715a18257215ca7d'],
  ['fixtures/validation-inputs/expected/no-neck/parts.json', '156073edc68e28a673afb477230053b489de717cf4e834b16639f1c535b7e311'],
  ['fixtures/validation-inputs/expected/physics-driven/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics-mixed/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/physics/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/standard/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/structure/parts.json', '937707df7c5a1158aeaf3c631b39e5d2cbc6dbcf3acc0a75e15001d48508d727'],
  ['fixtures/validation-inputs/expected/travel/parts.json', '7239884f86d5cc539fff0aa111fd18ce591ceb1220271dd676c9721c04c971b6'],
]);

function expectedPartsLegacyCase(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const files = text.filter(([file]) => /^fixtures\/validation-inputs\/expected\/[^/]+\/parts\.json$/.test(file));
  const missing = [...EXPECTED_PARTS_LEGACY_HASHES.keys()].filter(file => !files.some(([path]) => file === path));
  const keepsLegacyBytes = (body: string, sha256: string): boolean => {
    const stripped = withoutAssemblyConfig(body);
    return stripped !== body && createHash('sha256').update(stripped).digest('hex') === sha256;
  };
  const faults = [...missing.map(file => `${file}: missing snapshot`)];
  for (const [file, body] of files) {
    const expected = EXPECTED_PARTS_LEGACY_HASHES.get(file);
    if (expected === undefined) faults.push(`${file}: missing pre-migration hash`);
    else if (!keepsLegacyBytes(body, expected)) faults.push(`${file}: pre-migration bytes differ after stripping assembly_config`);
    else {
      const parsed = refusals(() => readParts(join(ROOT, file)));
      if (parsed !== null) faults.push(`${file}: ${parsed.message}`);
    }
  }
  const plantPath = 'fixtures/validation-inputs/expected/standard/parts.json';
  const plant = files.find(([file]) => file === plantPath)?.[1];
  const expected = EXPECTED_PARTS_LEGACY_HASHES.get(plantPath);
  const plantsRefused = plant !== undefined && expected !== undefined &&
    !keepsLegacyBytes(plant + '\n', expected) && !keepsLegacyBytes(withoutAssemblyConfig(plant), expected);
  say('TY1385_EXPECTED_PARTS_KEEP_PRE_MIGRATION_BYTES',
    faults.length === 0 && plantsRefused,
    `${files.length} expected validation manifests; ${faults.join(' | ') || 'all legacy hashes match'}; whitespace and missing field refused: ${plantsRefused}`,
    'Removing the assembly config record recovers the original file bytes. A whitespace change or removal of the record fails the same check.');
}

/** The expected parts.json and check.json files the regeneration tool writes (issue #1439). */
const EXPECTED_PARTS_FILE = /^(?:examples\/[^/]+\/expected(?:-wave)?|fixtures\/validation-inputs\/expected\/[^/]+)\/parts\.json$/;
const EXPECTED_CHECK_FILE = /^(?:examples\/[^/]+\/expected|fixtures\/validation-inputs\/expected\/[^/]+)\/check\.json$/;

/** A parts.json's form fault: null when the bytes are the writer's serialization of their own parse. */
function expectedPartsFormFault(file: string, body: string, at: string): string | null {
  let written: string;
  try { written = serializeParts(readParts(at)); }
  catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  if (written === body) return null;
  const key = firstKeyOutOfOrder(body, written);
  if (key !== null) return `${file}: key order is not the writer's; first key out of order ${key}`;
  const line = body.split('\n').findIndex((l, i) => l !== written.split('\n')[i]);
  return `${file}: bytes are not the writer's; line ${line + 1}`;
}

/** A check.json's form fault against its sidecar: null when the key order is the one the regeneration recorded and the indent is its writer's. */
function expectedCheckFormFault(file: string, body: string, sidecar: string | undefined): string | null {
  if (sidecar === undefined) return `${file}: no ${MACHINE_CLASS_FILE} beside it`;
  const recorded = recordedKeyOrder(sidecar);
  if (recorded === null) return `${file}: ${MACHINE_CLASS_FILE} is not the regeneration's one line`;
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch (e) { return `${file}: ${e instanceof Error ? e.message : String(e)}`; }
  const indent = file.startsWith('fixtures/') ? 2 : 1;
  if (`${JSON.stringify(parsed, null, indent)}\n` !== body) return `${file}: bytes are not JSON.stringify(parse, null, ${indent})`;
  const found = keyOrderDigest(body);
  return found === recorded ? null : `${file}: key order sha256 ${found} is not the ${recorded} the regeneration recorded (a key added, removed or moved by hand)`;
}

function expectedFormCases(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const byPath = new Map(text);
  const parts = text.filter(([f]) => EXPECTED_PARTS_FILE.test(f));
  const partsFaults = parts.flatMap(([f, body]) => { const fault = expectedPartsFormFault(f, body, join(ROOT, f)); return fault === null ? [] : [fault]; });
  // Plant: demo's parts.json with its first record's first two keys swapped.
  const plantFile = 'examples/demo/expected/parts.json';
  const plantBody = byPath.get(plantFile);
  let plantFault: string | null = null;
  if (plantBody !== undefined) {
    const doc = JSON.parse(plantBody) as { parts: Array<Record<string, unknown>> };
    const [k0, k1, ...rest] = Object.keys(doc.parts[0]);
    const swapped: Record<string, unknown> = { [k1]: doc.parts[0][k1], [k0]: doc.parts[0][k0] };
    for (const k of rest) swapped[k] = doc.parts[0][k];
    doc.parts[0] = swapped;
    const dir = temp('exp01-plant');
    try {
      const at = join(dir, 'parts.json');
      const planted = JSON.stringify(doc, null, 1) + '\n';
      writeFileSync(at, planted);
      // readParts reads the painting the manifest declares beside it.
      cpSync(join(ROOT, 'examples', 'demo', 'expected', 'painting_in_rig.png'), join(dir, 'painting_in_rig.png'));
      plantFault = expectedPartsFormFault(plantFile, planted, at);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  say('EXP01_EXPECTED_PARTS_ARE_THE_WRITERS_SERIALIZATION',
    parts.length >= 15 && partsFaults.length === 0 && plantFault !== null && plantFault.includes('first key out of order parts[0].'),
    `${parts.length} expected parts.json: ${partsFaults.join(' | ') || 'each is serializeParts(readParts(file))'}; planted key swap -> ${plantFault ?? 'not caught'}`,
    'issue #1439: an expected parts.json is the writer\'s bytes, so a hand edit that reorders, respaces or splices it is refused by name without a build; its values are held by the regeneration tool\'s --check');

  const checks = text.filter(([f]) => EXPECTED_CHECK_FILE.test(f));
  const sidecarOf = (f: string): string | undefined => byPath.get(f.replace(/check\.json$/, MACHINE_CLASS_FILE));
  const checkFaults = checks.flatMap(([f, body]) => { const fault = expectedCheckFormFault(f, body, sidecarOf(f)); return fault === null ? [] : [fault]; });
  const demoCheck = 'examples/demo/expected/check.json';
  const demoBody = byPath.get(demoCheck) ?? '{}';
  const spliceDoc = JSON.parse(demoBody) as Record<string, unknown>;
  spliceDoc.SPLICED_BY_HAND = { status: 'PASS' };
  const spliced = expectedCheckFormFault(demoCheck, JSON.stringify(spliceDoc, null, 1) + '\n', sidecarOf(demoCheck));
  const respaced = expectedCheckFormFault(demoCheck, JSON.stringify(JSON.parse(demoBody), null, 2) + '\n', sidecarOf(demoCheck));
  const fresh = expectedCheckFormFault(demoCheck, demoBody, machineClassLine(demoBody));
  say('EXP02_EXPECTED_CHECK_JSON_HOLDS_THE_WRITERS_KEY_ORDER',
    checks.length >= 14 && checkFaults.length === 0 && spliced !== null && spliced.includes('key order sha256') && respaced !== null && fresh === null,
    `${checks.length} expected check.json: ${checkFaults.join(' | ') || `each holds the key order its ${MACHINE_CLASS_FILE} records`}; planted top-level key -> ${spliced ?? 'not caught'}; respaced -> ${respaced ?? 'not caught'}`,
    'issue #1439: the sidecar records the sha256 of check.json\'s key paths as the regeneration wrote it, so a key spliced, dropped or moved by hand is refused without a build');

  // The --check comparison itself, on demo's tracked files against planted builds.
  const partsBody = byPath.get(plantFile) ?? '{"parts":[]}';
  const self = compareExpected(demoCheck, demoBody, demoBody, 'linux', true);
  const splice = compareExpected(demoCheck, demoBody, JSON.stringify(spliceDoc, null, 1) + '\n', 'linux', true);
  const staleDoc = JSON.parse(partsBody) as { parts: Array<{ opaque_px: number }> };
  const opaque = staleDoc.parts[0]?.opaque_px ?? 0;
  staleDoc.parts[0].opaque_px = opaque + 1;
  const stale = compareExpected(plantFile, JSON.stringify(staleDoc, null, 1) + '\n', partsBody, 'linux', true);
  const poseDoc = JSON.parse(demoBody) as { seam_scope: { domain: { states: Array<{ pose_sha256: string }> } } };
  poseDoc.seam_scope.domain.states[0].pose_sha256 = '0'.repeat(64);
  const posed = JSON.stringify(poseDoc, null, 1) + '\n';
  const serialize = (v: unknown): string => JSON.stringify(v, null, 1) + '\n';
  const poseLinux = compareExpected(demoCheck, demoBody, posed, 'linux', true, serialize);
  const poseMac = compareExpected(demoCheck, demoBody, posed, 'darwin', true, serialize);
  const ok = self.faults.length === 0 &&
    splice.faults.length === 1 && splice.faults[0].includes('SPLICED_BY_HAND: expected absent') &&
    stale.faults.length === 1 && stale.faults[0].includes(`parts[0].opaque_px: expected ${opaque + 1}, built ${opaque}`) &&
    poseLinux.faults.length === 1 && poseLinux.faults[0].includes('seam_scope.domain.states[0].pose_sha256') &&
    poseMac.faults.length === 0 && poseMac.machine.length === 1 && poseMac.machine[0].includes('differs by machine class: held to Linux') &&
    !machineClass('build.model_sha256', 'a', 'b') && !machineClass('parts[0].opaque_px', 1, 2);
  say('EXP03_THE_REGENERATION_CHECK_NAMES_A_SPLICE_A_STALE_VALUE_AND_A_MACHINE_CLASS_FIELD', ok,
    JSON.stringify({ self: self.faults.length, splice: splice.faults, stale: stale.faults, poseLinux: poseLinux.faults, poseMac: poseMac.machine }),
    'issue #1439: tools/regenerate_examples.ts --check fails a spliced key and a stale value by path with both values, fails a changed pose_sha256 on Linux and reports it as machine class, exit 0, on another platform');

  // Same values, other bytes: an expected file is held to the build's bytes, not to the tool's serializer (#1439 review).
  const respacedCheck = JSON.stringify(JSON.parse(demoBody), null, 2) + '\n';
  const indentLinux = compareExpected(demoCheck, respacedCheck, demoBody, 'linux', true, serialize);
  const indentMac = compareExpected(demoCheck, respacedCheck, demoBody, 'darwin', true, serialize);
  const partsRespaced = compareExpected(plantFile, JSON.stringify(JSON.parse(partsBody), null, '\t') + '\n', partsBody, 'linux', true);
  // A build the serializer does not reproduce (the writer changed its indent) with a machine-class difference.
  const posedWide = JSON.stringify(poseDoc, null, 2) + '\n';
  const otherWriter = compareExpected(demoCheck, demoBody, posedWide, 'darwin', true, serialize);
  const okBytes = indentLinux.faults.length === 1 && indentLinux.faults[0].includes('same values, other bytes than the build: line 2') &&
    indentMac.faults.length === 1 && indentMac.machine.length === 0 && indentMac.faults[0].includes('other bytes than the build') &&
    partsRespaced.faults.length === 1 && partsRespaced.faults[0].includes('other bytes than the build') &&
    otherWriter.faults.length === 1 && otherWriter.faults[0].includes('the serializer is not the writer on this build');
  say('EXP04_SAME_VALUES_IN_OTHER_BYTES_ARE_NOT_THE_BUILD', okBytes,
    JSON.stringify({ indentLinux: indentLinux.faults, indentMac: indentMac.faults, partsRespaced: partsRespaced.faults, otherWriter: otherWriter.faults }),
    'issue #1439 review: with no value difference the bytes are compared with the build\'s, on every platform; with machine-class differences only, the serializer must first reproduce the built bytes');
}

function readTreeText(files: readonly string[]): Array<readonly [string, string]> {
  return files.filter(f => TEXT_FILE.test(f)).map(f => {
    const path = join(ROOT, f);
    return [f, f.endsWith('.md') ? readDocument(path) : readFileSync(path, 'utf8')] as const;
  });
}

/** Detect heading selectors fed by a raw Markdown read through local bindings or helper arguments. */
function rawHeadingReadFaults(text: ReadonlyArray<readonly [string, string]>): string[] {
  const sources = new Map(text.map(([file, source]) => [file.replaceAll('\\', '/'), source] as const)
    .filter(([file, source]) => (SELFTEST_SOURCE_FILE.test(file) || /^tools\/.*\.[cm]?[jt]s$/.test(file)) &&
      /\b(?:readFile(?:Sync)?|Bun)\b/.test(source) && /(?:\.md\b|\bGUIDE_DOC\b)/i.test(source)));
  const options: ts.CompilerOptions = { noResolve: true, noLib: true, types: [], allowJs: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (file, target) => {
    const source = sources.get(file);
    return source === undefined ? undefined : ts.createSourceFile(file, source, target, true);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  const checker = program.getTypeChecker();
  const declaration = (node: ts.Node): ts.Declaration | undefined =>
    checker.getSymbolAtLocation(node)?.declarations?.[0];
  const nameOf = (expr: ts.Expression): string | undefined => {
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
    if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) return expr.argumentExpression.text;
    if (!ts.isIdentifier(expr)) return undefined;
    const named = declaration(expr);
    return named !== undefined && ts.isImportSpecifier(named) ? (named.propertyName ?? named.name).text : expr.text;
  };
  const receiver = (expr: ts.Expression): ts.Expression | undefined =>
    ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr) ? expr.expression : undefined;
  const selectors = new Set(['split', 'indexOf', 'lastIndexOf', 'search', 'match', 'matchAll']);
  const markerText = (node: ts.Node, seen = new Set<ts.Node>()): string => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (seen.has(node)) return '';
    const next = new Set(seen).add(node);
    const value = (child: ts.Node): string => markerText(child, next);
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => value(span.expression) + span.literal.text).join('');
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return value(node.left) + value(node.right);
    if (ts.isParenthesizedExpression(node)) return value(node.expression);
    if (ts.isIdentifier(node)) {
      const binding = declaration(node);
      if (binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined) return value(binding.initializer);
    }
    return '';
  };
  const heading = (node: ts.Node): boolean => {
    if (ts.isRegularExpressionLiteral(node)) {
      return /\\n(?:#{2,6}|#\{\d+(?:,\d*)?\})(?: |\\[st]|\[)|(?:^|\^|\()(?:#{1,6}|#\{\d+(?:,\d*)?\})[^\r\n]*\\n/.test(node.text.slice(1));
    }
    return /(?:^|\n)#{1,6}[ \t][^\n]*\n|\n#{2,6}[ \t]/.test(markerText(node));
  };
  const faults: string[] = [];
  for (const source of program.getSourceFiles()) {
    const calls: ts.CallExpression[] = [];
    const directCalls = new Map<string, ts.CallExpression[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        calls.push(node);
        if (ts.isIdentifier(node.expression)) {
          const name = node.expression.text;
          const matches = directCalls.get(name);
          if (matches === undefined) directCalls.set(name, [node]);
          else matches.push(node);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    const parameterInputs = (param: ts.ParameterDeclaration): ts.Expression[] => {
      const fn = param.parent;
      const variable = ts.isVariableDeclaration(fn.parent) && fn.parent.initializer === fn ? fn.parent : undefined;
      const name = variable?.name ?? fn.name;
      const index = fn.parameters.indexOf(param);
      if (name !== undefined && ts.isIdentifier(name)) {
        return (directCalls.get(name.text) ?? []).flatMap(call => {
          const arg = call.arguments[index];
          return arg !== undefined && declaration(call.expression) === (variable ?? fn) ? [arg] : [];
        });
      }
      const array = index === 0 && ts.isCallExpression(fn.parent) ? receiver(fn.parent.expression) : undefined;
      return array === undefined ? [] : [array];
    };

    const reaches = (root: ts.Node, matches: (node: ts.Node) => boolean): boolean => {
      const seen = new Set<ts.Node>();
      const follow = (node: ts.Node): boolean => {
        if (seen.has(node)) return false;
        seen.add(node);
        if (matches(node)) return true;
        if (ts.isIdentifier(node)) {
          const binding = declaration(node);
          if (binding !== undefined && ts.isVariableDeclaration(binding)) {
            if (binding.initializer !== undefined && follow(binding.initializer)) return true;
            const loop = binding.parent.parent;
            if (ts.isForOfStatement(loop) && follow(loop.expression)) return true;
          }
          if (binding !== undefined && ts.isParameter(binding) && parameterInputs(binding).some(follow)) return true;
        }
        return ts.forEachChild(node, child => follow(child) ? true : undefined) ?? false;
      };
      return follow(root);
    };
    // Resolve literal markers and path arguments without following unrelated runtime value producers.
    const hasLiteral = (node: ts.Node, matches: (node: ts.Node) => boolean, seen = new Set<ts.Node>()): boolean => {
      if (matches(node)) return true;
      if (seen.has(node)) return false;
      seen.add(node);
      const has = (child: ts.Node): boolean => hasLiteral(child, matches, seen);
      if (ts.isIdentifier(node)) {
        const binding = declaration(node);
        return binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined && has(binding.initializer);
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) return [...(node.arguments ?? [])].reverse().some(has);
      if (ts.isTemplateExpression(node)) return matches(node.head) || node.templateSpans.some(span => matches(span.literal) || has(span.expression));
      if (ts.isParenthesizedExpression(node)) return has(node.expression);
      return false;
    };
    const markdownPath = (node: ts.Node): boolean =>
      ((ts.isStringLiteralLike(node) || ts.isTemplateTail(node)) && /\.md$/i.test(node.text)) ||
      (ts.isIdentifier(node) && nameOf(node) === 'GUIDE_DOC');
    const rawReads = calls.filter(call => {
      const name = nameOf(call.expression);
      const owner = receiver(call.expression);
      return (name === 'readFileSync' || name === 'readFile' || (name === 'file' && owner !== undefined && ts.isIdentifier(owner) && owner.text === 'Bun')) &&
        call.arguments[0] !== undefined && hasLiteral(call.arguments[0], markdownPath);
    });
    if (rawReads.length === 0) continue;

    const rawNodes = new Set<ts.Node>(rawReads);
    const selected = new Set<ts.Node>();
    const takeOrigin = (node: ts.Node): boolean => {
      if (rawNodes.has(node)) selected.add(node);
      return false;
    };
    for (const call of calls) {
      const name = nameOf(call.expression);
      if (name === undefined) continue;
      const arg = call.arguments[0];
      const owner = receiver(call.expression);
      let document: ts.Expression | undefined;
      if (arg !== undefined && owner !== undefined) {
        if (selectors.has(name) && hasLiteral(arg, heading)) document = owner;
        else if ((name === 'exec' || name === 'test') && hasLiteral(owner, heading)) document = arg;
      }
      if (document !== undefined) reaches(document, takeOrigin);
    }
    for (const read of selected) {
      const { line } = source.getLineAndCharacterOfPosition(read.getStart(source));
      faults.push(source.fileName + ':' + (line + 1) + ': Markdown heading reads must use readDocument');
    }
  }
  return faults.sort();
}

function sourceBeforeScissors(guide: string): string {
  return guide.split('### Source before scissors\n')[1]?.split('**Patching')[0] ?? '';
}

function runDocumentReadCases(text: ReadonlyArray<readonly [string, string]>, say: FixtureCaseReporter): void {
  const path = 'tools\\plant_document.ts';
  const raw = [
    "import { readFileSync as raw } from 'node:fs';",
    "const path = join('docs', 'plant.md');",
    "const title = '### Plant\\n';",
    "const doc = raw(path, 'utf8');",
    "const section = doc.split(title)[1];",
    "const line = raw(path, 'utf8').search(/\\n#{2,3} /);",
    "const next = '\\n' + '#### ';",
    "const sectionIndex = (text: string) => text.indexOf(next);",
    "sectionIndex(raw(path, 'utf8'));",
  ].join('\n');
  const shared = "import { readDocument } from './fixtures/read_document.ts';\n" +
    raw.replaceAll("raw(path, 'utf8')", 'readDocument(path)');
  const quiet = "const plain = readFileSync('README.md', 'utf8');\nplain.indexOf('### Heading');";
  const live = rawHeadingReadFaults(text);
  const planted = rawHeadingReadFaults([[path, raw]]);
  const allowed = rawHeadingReadFaults([[path, shared + '\n' + quiet], ['src/plant_document.ts', raw]]);
  const fault = (line: number): string => 'tools/plant_document.ts:' + line + ': Markdown heading reads must use readDocument';
  say('TY44_MARKDOWN_HEADING_READS_USE_THE_SHARED_READER',
    live.length === 0 && planted.join('\n') === [fault(4), fault(6), fault(9)].join('\n') && allowed.length === 0,
    JSON.stringify({ live, planted, allowed }),
    'Issue #1524: direct Markdown heading reads in selftest.ts and tools use the shared reader before slicing.');

  const guidePath = join(ROOT, GUIDE_DOC);
  const guide = readDocument(guidePath);
  const real = sourceBeforeScissors(guide);
  const crlf = guide.replaceAll('\n', '\r\n');
  const dir = temp('document-crlf');
  try {
    const copy = join(dir, 'AUTHORING.md');
    writeFileSync(copy, crlf);
    const actual = sourceBeforeScissors(readDocument(copy));
    const rawSection = sourceBeforeScissors(crlf);
    say('TY45_THE_REAL_AUTHORING_SECTION_SURVIVES_CRLF',
      real.includes('Scissors are for structure, never for repair') && actual === real && rawSection === '',
      'Source before scissors: ' + real.length + ' LF characters, ' + actual.length +
        ' normalized CRLF characters, ' + rawSection.length + ' raw CRLF characters',
      'Issue #1524: a CRLF copy of the real guide gives the same nonempty section through the shared reader.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runTreeSuite(_corpus: string | null = null, pre = false): number {
  section('tree: the rules CLAUDE.md states, held to the files');
  const { say, bad } = counter();
  if (pre) {
    const text = readTreeText(treeFiles());
    treeNamesCase(text, say);
    treeGuideCase(text, say);
    return bad();
  }
  const supportMutants = temp('support-source-mutants');
  try { runCoincideMutants(supportMutants, (name, ok, detail) => say(name, ok, detail, 'issue #998: isolated source mutants belong to the tree-reading suite; generated check inputs retain their strict boundary')); }
  finally { rmSync(supportMutants, { recursive: true, force: true }); }
  runMotionSeamDocumentationCases(say);
  const patterns = ignorePatterns();
  const readerFaults = ignoreReaderFaults(patterns);
  const files = treeFiles();
  const text = readTreeText(files);
  runDocumentReadCases(text, say);
  expectedPartsLegacyCase(text, say);
  expectedFormCases(text, say);
  const unclassified = files.filter((f) => !TEXT_FILE.test(f) && !IMAGE_FILE.test(f));
  const missingSelftestSources = ['selftest.ts', ...SELFTEST_MODULE_FILES].filter(f => !text.some(([path]) => path === f));
  say(
    'TY00_THE_TREE_WALK_READS_EVERY_FILE_A_COMMIT_WOULD_CARRY',
    text.length > 0 && readerFaults.length === 0 && unclassified.length === 0 && missingSelftestSources.length === 0 && !files.some((f) => f.startsWith('node_modules/')),
    `${files.length} file(s) outside .gitignore, ${text.length} of them text, over ${patterns.length} ignore pattern(s)` +
      (readerFaults.length > 0 ? `; ${readerFaults.join('; ')}` : '') +
      (unclassified.length > 0 ? `; neither text nor a known image type: ${unclassified.join(', ')}` : '') +
      (missingSelftestSources.length > 0 ? `; missing selftest sources: ${missingSelftestSources.join(', ')}` : ''),
    'every scan below runs over this list, so the list is held first: a walk that read nothing, read node_modules, or skipped a file type would make every scan below green over the wrong population',
  );

  const sources = text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts')));
  const loose = sources.flatMap(([f, t]) => anyKeywords(f, t).map((a) => `${f}:${a.line}`));
  const selftestAny = text.filter(([f]) => SELFTEST_SOURCE_FILE.test(f))
    .flatMap(([f, t]) => anyKeywords(f, t).filter((a) => !a.bracketed).map((a) => `${f}:${a.line}`));
  const rootAnyCount = selftestAny.filter(f => f.startsWith('selftest.ts:')).length;
  const moduleAny = selftestAny.filter(f => f.startsWith('selftest/'));
  const plantAny = anyKeywords('plant.ts', 'const x: number = 1;\nexport const y = x as any;\n');
  const plantBracketed = anyKeywords(
    'plant.ts',
    '/* eslint-disable @typescript-eslint/no-explicit-any */\nconst y = 1 as any;\n/* eslint-enable @typescript-eslint/no-explicit-any */\nconst z = 2 as any;\n',
  );
  say(
    'TY01_NO_ANY_IN_SRC_OR_CLI_AND_NONE_OUTSIDE_THE_BRACKETS_IN_SELFTEST',
    sources.length > 0 && loose.length === 0 && selftestAny.length === 0 && plantAny.length === 1 && plantBracketed.map((a) => a.bracketed).join(',') === 'true,false',
    `${sources.length} file(s) in src/ and cli.ts with ${loose.length} \`any\`${loose.length > 0 ? ` at ${loose.join(', ')}` : ''}; selftest.ts outside a bracket: ${rootAnyCount}` +
      (moduleAny.length > 0 ? `; selftest/ outside a bracket: ${moduleAny.length} at ${moduleAny.join(', ')}` : '') +
      `; a planted \`as any\` is found (${plantAny.length}) and a bracket covers only what it brackets`,
    'eslint enforces the rule; this is the half it cannot state — that any exemption in selftest.ts is exactly as wide as its brackets',
  );

  const hangul = scanText(text, (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  const plantHangul = scanText([['plant.md', `note ${String.fromCharCode(0xd55c)}`]], (t) => (HANGUL.test(t) ? 'holds Hangul' : null));
  say(
    'TY02_NO_TRACKED_FILE_HOLDS_KOREAN_TEXT',
    hangul.length === 0 && plantHangul.length === 1,
    `${text.length} text file(s): ${hangul.length === 0 ? 'none holds Hangul' : hangul.join('; ')}; a planted syllable is found (${plantHangul.length})`,
    'the repository is English only; a note meant for one reader lives somewhere untracked',
  );

  const lan = scanText(text, (t) => (t.includes(LAN_PREFIX) ? `holds ${LAN_PREFIX}` : null));
  const plantLan = scanText([['plant.ts', `const host = 'http://${LAN_PREFIX}1.2:8188';`]], (t) => (t.includes(LAN_PREFIX) ? 'hit' : null));
  say(
    'TY03_NO_TRACKED_FILE_HOLDS_A_LAN_ADDRESS',
    lan.length === 0 && plantLan.length === 1,
    `${text.length} text file(s): ${lan.length === 0 ? 'no private-range address' : lan.join('; ')}; a planted one is found (${plantLan.length})`,
    "the GPU box a run used is the user's machine, not a default; a host comes from the environment or a flag",
  );

  const names = scanText(text, forbiddenNameIn);
  const plantName = scanText([['plant.md', `the ${FORBIDDEN_NAMES[0]} rig`]], forbiddenNameIn);
  const blockOnly = forbiddenNameIn(readFileSync(join(ROOT, 'selftest.ts'), 'utf8'));
  say(
    'TY04_NO_PRIVATE_CHARACTER_NAME_OUTSIDE_THE_MARKED_BLOCK',
    names.length === 0 && plantName.length === 1 && blockOnly === null && FORBIDDEN_NAMES.length > 0,
    `${FORBIDDEN_NAMES.length} name(s) over ${text.length} file(s): ${names.length === 0 ? 'none found' : names.join('; ')}; a planted one is found (${plantName.length})`,
    'the port is verified against a private corpus that never enters this tree; its names are the easiest part of it to leak',
  );

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { files: string[] };
  const absent = pkg.files.filter((f) => !existsSync(join(ROOT, f)));
  const plantFiles = [...pkg.files, 'tools/not-here.ts'].filter((f) => !existsSync(join(ROOT, f)));
  say(
    'TY05_EVERY_FILES_ENTRY_IN_PACKAGE_JSON_EXISTS',
    pkg.files.length > 0 && absent.length === 0 && plantFiles.length === 1,
    `${pkg.files.length} entr(ies) in files: ${absent.length === 0 ? 'all present' : `absent: ${absent.join(', ')}`}; a planted entry is reported (${plantFiles.length})`,
    'an entry whose file is gone drops out of the published package with no error; the smoke catches the other direction',
  );

  const pure = sources.filter(([f]) => f.startsWith('src/') && !f.startsWith('src/comfy/'));
  const impure = pure.map(([f, t]) => [f, impurityIn(codeOnly(f, t), t)] as const).filter(([, w]) => w !== null);
  const plantImpure = impurityIn(codeOnly('plant.ts', 'export const t = Date.now();'), '');
  const plantQuiet = impurityIn(codeOnly('plant.ts', '// Date.now() is refused here\nexport const t = "Math.random";\n'), '');
  say(
    'TY06_SRC_IS_PURE_OUTSIDE_SRC_COMFY',
    pure.length > 0 && impure.length === 0 && plantImpure !== null && plantQuiet === null,
    `${pure.length} file(s): ${impure.length === 0 ? 'no clock, randomness or network' : impure.map(([f, w]) => `${f} ${w}`).join('; ')}; a planted Date.now() is found, and the same words in a comment and a string are not`,
    'determinism is a contract: a stage that read the clock or the network could not promise the same bytes twice',
  );

  const importers = sources.filter(([, t]) => t.includes("'@rig-c/core/transform'")).map(([f]) => f);
  say(
    'TY07_ONLY_SRC_COORDS_IMPORTS_THE_Y_FLIP',
    importers.join(',') === 'src/coords.ts' && cropToSpineY(10, 100) === 90,
    `importers of @rig-c/core/transform: ${importers.join(', ') || 'none'}; cropToSpineY(10, 100) through the door = ${cropToSpineY(10, 100)}`,
    "rig-c forbids a second copy of its coordinate conversion; one door keeps every later stage on rigc's",
  );

  // TY1445 — issue #1445: no open-coded y flip (`height - y`, `stage.y + H - y`, `H - (y - stage.y)`) in src/ outside
  // src/coords.ts. Every binary `-` in src/**/*.ts (excluding src/coords.ts) whose left operand's rightmost `+` term
  // is a height term and whose right operand is not a numeric literal must either go through cropToSpineY or match one
  // of the named non-flip expression reasons below.
  const heightTerm1445 = /^(?:H|h|rigH|cropHeight|height|[A-Za-z_$][\w$.]*\.(?:H|h|height)|[A-Za-z_$][\w$.]*(?:Size|size|_size|canvas)\[1\])$/;
  const yFlipExemptions1445: ReadonlyArray<readonly [string, (expr: string, term: string, rhs: string) => boolean]> = [
    ['height-difference', (_expr, _term, rhs) => heightTerm1445.test(rhs)],
    ['border-inset-constant', (_expr, _term, rhs) => /^[A-Z][A-Z0-9_]+$/.test(rhs)],
    ['viewport-world-top-around-cropToSpineY', (expr) => /^vp\.y\s*\+\s*vp\.height\s*-\s*\(stage\.y\s*\+\s*cropToSpineY\(/.test(expr)],
    ['union-viewport-top-offset-check', (expr) => /^y\s*\+\s*height\s*-\s*stage\.y$/.test(expr)],
    ['neighbour-stride-loop-bound', (expr) => /^h\s*-\s*dy$/.test(expr)],
    ['still-split-lower-piece-height', (expr) => /^p\.h\s*-\s*r$/.test(expr)],
  ];
  const openCodedYFlipFaults1445 = (files: ReadonlyArray<readonly [string, string]>): { faults: string[]; exempted: string[] } => {
    const faults: string[] = [];
    const exempted: string[] = [];
    const unwrap1445 = (n: ts.Expression): ts.Expression => {
      while (ts.isParenthesizedExpression(n)) n = n.expression;
      return n;
    };
    const rightTerm1445 = (n: ts.Expression): ts.Expression => {
      const u = unwrap1445(n);
      if (ts.isBinaryExpression(u) && u.operatorToken.kind === ts.SyntaxKind.PlusToken) return rightTerm1445(u.right);
      return u;
    };
    for (const [f, content] of files) {
      if (!f.startsWith('src/') || !f.endsWith('.ts') || f === 'src/coords.ts') continue;
      const sf = ts.createSourceFile(f, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.MinusToken) {
          const term = rightTerm1445(node.left).getText(sf).trim();
          const rhs = unwrap1445(node.right).getText(sf).trim();
          if (heightTerm1445.test(term) && !/^\d+(?:\.\d+)?$/.test(rhs)) {
            const expr = node.getText(sf).replace(/\s+/g, ' ').trim();
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            const why = yFlipExemptions1445.find(([, fn]) => fn(expr, term, rhs))?.[0];
            if (why !== undefined) exempted.push(`${f}:${line} (${why})`);
            else faults.push(`${f}:${line} open-coded y flip \`${expr}\` (route through cropToSpineY in src/coords.ts)`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    return { faults, exempted };
  };
  const yFlipLive1445 = openCodedYFlipFaults1445(sources);
  const scratch1445 = temp('y-flip-1445');
  let yFlipPlant1445: { faults: string[]; exempted: string[] } = { faults: [], exempted: [] };
  try {
    mkdirSync(join(scratch1445, 'src'), { recursive: true });
    writeFileSync(join(scratch1445, 'src', 'coords.ts'), 'export function cropToSpineY(cropY: number, cropHeight: number): number {\n  return cropHeight - cropY;\n}\n');
    writeFileSync(
      join(scratch1445, 'src', 'plant.ts'),
      'export const row = (H: number, y: number, stageY: number): number => Math.floor(H - (y - stageY) - 0.5);\nexport const dy = (H: number, Y: number, stageY: number, y0: number): number => stageY + H - (Y + 0.5) - y0;\n',
    );
    const scratchFiles1445 = readdirSync(join(scratch1445, 'src'))
      .sort()
      .map((n) => [`src/${n}`, readFileSync(join(scratch1445, 'src', n), 'utf8')] as const);
    yFlipPlant1445 = openCodedYFlipFaults1445(scratchFiles1445);
  } finally {
    rmSync(scratch1445, { recursive: true, force: true });
  }
  const expectedPlant1445 =
    'src/plant.ts:1 open-coded y flip `H - (y - stageY)` (route through cropToSpineY in src/coords.ts) | ' +
    'src/plant.ts:2 open-coded y flip `stageY + H - (Y + 0.5)` (route through cropToSpineY in src/coords.ts)';
  say(
    'TY1445_NO_OPEN_CODED_Y_FLIP_IN_SRC_OUTSIDE_SRC_COORDS',
    yFlipLive1445.faults.length === 0 &&
      yFlipExemptions1445.every(([name]) => yFlipLive1445.exempted.some((e) => e.endsWith(`(${name})`))) &&
      yFlipPlant1445.faults.join(' | ') === expectedPlant1445,
    `${sources.filter(([f]) => f.startsWith('src/') && f !== 'src/coords.ts').length} src/ file(s) outside src/coords.ts: ${yFlipLive1445.faults.length === 0 ? 'no open-coded y flip' : yFlipLive1445.faults.join('; ')} (${yFlipLive1445.exempted.length} non-flip expression(s) across ${yFlipExemptions1445.length} named reason(s)); planted under scratch src/: ${yFlipPlant1445.faults.join(' | ') || 'MISSED'}`,
    'issue #1445: TY07 holds who imports @rig-c/core/transform, and this rule refuses an open-coded height - y flip in src/ outside src/coords.ts so every y conversion goes through cropToSpineY',
  );

  // TY39 — issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map. No deep @rig-c/core/... file path
  // remains in the tree, and every @rig-c/core/... specifier in .ts sources resolves through a named entry in
  // @rig-c/core's exports map. Deep paths are assembled in pieces here so this file is scanned like every other.
  const rigcPkg39Path = join(ROOT, 'node_modules', RIGC_PACKAGE, 'package.json');
  const rigcExports39 = existsSync(rigcPkg39Path)
    ? ((JSON.parse(readFileSync(rigcPkg39Path, 'utf8')) as { exports?: Record<string, string> }).exports ?? {})
    : {};
  const allowedRigc39 = new Set<string>([
    `${RIGC_PACKAGE}/package.json`,
    ...Object.keys(rigcExports39)
      .filter((k) => k.startsWith('./') && !k.includes('*'))
      .map((k) => `${RIGC_PACKAGE}/${k.slice(2)}`),
  ]);
  const deepRigcRe39 = new RegExp(`${RIGC_PACKAGE}\\/(?:(?:src|tools)\\/[^\\s'"\`)]+|[^\\s'"\`)]*\\.ts\\b)|rig-c\\/(?:src|tools)\\/[^\\s'"\`)]+`);
  const specRigcRe39 = new RegExp(`['"](\\@rig-c\\/core\\/[^'"]+)['"]`, 'g');
  const deepRigcPathFaults = (files: ReadonlyArray<readonly [string, string]>, allowed: ReadonlySet<string>): string[] => {
    const faults: string[] = [];
    for (const [f, content] of files) {
      if (f === 'CHANGELOG.md') continue;
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        const hit = deepRigcRe39.exec(line);
        if (hit !== null) {
          faults.push(`${f}:${idx + 1} names deep path ${hit[0]}`);
          return;
        }
        if (f.endsWith('.ts')) {
          for (const m of line.matchAll(specRigcRe39)) {
            if (!allowed.has(m[1])) faults.push(`${f}:${idx + 1} imports unexported ${m[1]}`);
          }
        }
      });
    }
    return faults;
  };
  const deepFaults39 = deepRigcPathFaults(text, allowedRigc39);
  const plantSrcDeep39 = `${RIGC_PACKAGE}/${['src', 'rig.ts'].join('/')}`;
  const plantToolsDeep39 = `${RIGC_PACKAGE}/${['tools', 'plate.ts'].join('/')}`;
  const plantCliDeep39 = `${RIGC_PACKAGE}/${['cli', 'ts'].join('.')}`;
  const plantUnexported39 = `${RIGC_PACKAGE}/unexported-entry`;
  const plants39 = [
    deepRigcPathFaults([['src/plant.ts', `import { parseRigSpec } from '${plantSrcDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['tools/plant.ts', `import { encodePng } from '${plantToolsDeep39}';\n`]], allowedRigc39),
    deepRigcPathFaults([['docs/plant.md', `Read \`${plantCliDeep39}\` directly.\n`]], allowedRigc39),
    deepRigcPathFaults([['src/plant.ts', `import { x } from '${plantUnexported39}';\n`]], allowedRigc39),
    deepRigcPathFaults(
      [
        ['CHANGELOG.md', `* moved off ${plantSrcDeep39}\n`],
        ['src/plant.ts', `import { parseRigSpec } from '${RIGC_PACKAGE}/rig';\n`],
      ],
      allowedRigc39,
    ),
  ];
  say(
    'TY39_NO_DEEP_RIG_C_CORE_FILE_PATHS_REMAIN_IN_THE_TREE',
    !('./*.ts' in rigcExports39) &&
      allowedRigc39.size > 1 &&
      deepFaults39.length === 0 &&
      plants39[0].join() === `src/plant.ts:1 names deep path ${plantSrcDeep39}` &&
      plants39[1].join() === `tools/plant.ts:1 names deep path ${plantToolsDeep39}` &&
      plants39[2].join() === `docs/plant.md:1 names deep path ${plantCliDeep39}` &&
      plants39[3].join() === `src/plant.ts:1 imports unexported ${plantUnexported39}` &&
      plants39[4].length === 0,
    `${text.length} text file(s) scanned against ${allowedRigc39.size - 1} named export(s) in ${RIGC_PACKAGE} ('./*.ts' present: ${'./*.ts' in rigcExports39}): ${deepFaults39.length === 0 ? 'no deep path or unexported specifier' : deepFaults39.join('; ')}; planted: ${plants39.slice(0, 4).map((p) => p.join(', ') || 'MISSED').join(' | ')}; changelog + named entry -> ${plants39[4].join(', ') || 'quiet'}`,
    'issue #910: @rig-c/core 3.0.0 removed `./*.ts` from its exports map, so every import and doc reference must use a named entry',
  );

  const remeshApi = 'src/remesh-api.ts';
  const remeshApiFaults = remeshApiExportFaults(remeshApi, sources.find(([path]) => path === remeshApi)?.[1]);
  const apiPlant = "export { applyMeshEditAct } from './impl.ts';\nexport type { ApplyMeshEditActInput, RemeshResult } from './impl.ts';\n";
  const apiControl = remeshApiExportFaults(remeshApi, apiPlant);
  const apiMissingFile = remeshApiExportFaults(remeshApi, undefined);
  const apiMissingType = remeshApiExportFaults(remeshApi, apiPlant.replace(', RemeshResult', ''));
  const apiWrongKind = remeshApiExportFaults(remeshApi, apiPlant.replace('export {', 'export type {'));
  const apiExtra = remeshApiExportFaults(remeshApi, apiPlant + 'export const implementationDetail = 1;\n');
  const apiWildcard = remeshApiExportFaults(remeshApi, apiPlant + "export * from './impl.ts';\n");
  say(
    'TY41_REMESH_API_SOURCE_EXISTS_AND_EXPORTS_EXACTLY_THE_PROMISED_NAMES',
    remeshApiFaults.length === 0 && apiControl.length === 0 &&
      apiMissingFile.join() === `${remeshApi}: source file missing` &&
      apiMissingType.join() === `${remeshApi}: missing export RemeshResult` &&
      apiWrongKind.join() === `${remeshApi}: applyMeshEditAct is type-only; expected runtime` &&
      apiExtra.join() === `${remeshApi}: unexpected export implementationDetail` &&
      apiWildcard.join() === `${remeshApi}: unexpected export *`,
    `entry: ${remeshApiFaults.join('; ') || 'all promised names present'}; plants: ${[apiMissingFile, apiMissingType, apiWrongKind, apiExtra, apiWildcard].map((faults) => faults.join('; ') || 'MISSED').join(' | ')}`,
    'issue #1159: hold the stable Bun source entry to its documented function and types, and refuse extra or wildcard exports',
  );

  const declareCall = /(^|[^.\w$])declare\s*\(/;
  const declared = text.filter(([f]) => f.endsWith('.ts')).filter(([f, t]) => declareCall.test(codeOnly(f, t))).map(([f]) => f);
  const plantDeclare = declareCall.test(codeOnly('plant.ts', 'const declare = (n: string) => n;\ndeclare("x");\n'));
  say(
    'TY08_NO_CALL_TO_A_FUNCTION_NAMED_DECLARE',
    declared.length === 0 && plantDeclare,
    `${declared.length === 0 ? 'no declare(...) call in any .ts file' : declared.join(', ')}; a planted one is found`,
    'measured while writing the config loader: Bun strips a statement `declare(...)` as a TypeScript ambient declaration while tsc accepts it as a call, so the call vanished at run time with typecheck and lint green, and no bone was ever registered',
  );

  // Issue #279: no Math.hypot on any path that writes: Bun 1.4.2 rounds its last bit one way on macOS and another on
  // Linux (#276 measured it on bit-identical vertices), so every length is src/length.ts's edgeLength, which is
  // correctly rounded everywhere. The scan reads code only (comments and strings stripped), so the doc comments
  // that name the function stay, and it catches the identifier in any form a call could take — Math.hypot(...),
  // const { hypot } = Math, a local alias.
  const hypotWord = /\bhypot\b/;
  const hypotScanned = sources.filter(([f]) => f === 'cli.ts' || f.startsWith('src/'));
  const hypotFound = hypotScanned.filter(([f, t]) => hypotWord.test(codeOnly(f, t))).map(([f]) => f);
  const hypotPlants = ['export const d = Math.hypot(3, 4);\n', 'const { hypot } = Math;\nexport const d = hypot(3, 4);\n'].map((t) => hypotWord.test(codeOnly('plant.ts', t)));
  const hypotQuiet = hypotWord.test(codeOnly('plant.ts', '// Math.hypot rounds per platform\nexport const why = "Math.hypot";\n'));
  say(
    'TY15_NO_MATH_HYPOT_UNDER_SRC_OR_IN_CLI_TS',
    hypotScanned.length > 0 && hypotScanned.some(([f]) => f === 'cli.ts') && hypotFound.length === 0 && hypotPlants.every((x) => x) && !hypotQuiet && edgeLength(34.26716181006313, 0.5713103861783111) === 34.27192399143071,
    `${hypotScanned.length} file(s) (src/ and cli.ts): ${hypotFound.length === 0 ? 'no hypot in code' : `hypot in ${hypotFound.join(', ')}`}; planted Math.hypot(3, 4) and a destructured hypot ${hypotPlants.map((x) => (x ? 'found' : 'MISSED')).join(', ')}; the word in a comment and a string ${hypotQuiet ? 'FLAGGED' : 'not flagged'}; edgeLength on #276's edge ${edgeLength(34.26716181006313, 0.5713103861783111)}`,
    "issue #279: Math.hypot's last bit differs between Bun on macOS and on Linux, which split one check.json between two CI machines on bit-identical geometry (#276); a written byte may not depend on the platform, so the one length is sqrt(dx*dx + dy*dy) and the call is refused by name",
  );

  const { guideSources, guideText, rowLine } = treeGuideCase(text, say);

  const sourceSection817 = sourceBeforeScissors(guideText);
  const remedyNames817 = ['SEETHROUGH_ARM_RUN_MERGED', 'SEETHROUGH_HEAD_RUN_HOLLOW', 'CHECK_SEAM_WITHIN_BAR', 'CHECK_SEAM_OVER_RANGE', 'SEAM_OVER_MOTION', 'CHECK_SEAM_OVER_MOTION'];
  const configRemedies817 = ['assemble.patches', 'assemble.cuts'];
  const configLinked817 = (g: string): boolean => configRemedies817.every(name => (g.split('\n').find(l => l.startsWith('| `' + name + '` |')) ?? '').includes('[Source before scissors](#source-before-scissors)'));
  const remediesLinked817 = (g: string): boolean => remedyNames817.every(name => (g.split('\n').find(l => l.includes(`<a id="${name}"></a>`)) ?? '').includes('[Source before scissors](#source-before-scissors)'));
  say('TY817_SOURCE_BEFORE_SCISSORS_AND_LAST_WRITER_REMEDIES',
    sourceSection817.includes('Scissors are for structure, never for repair') && sourceSection817.includes('last stage that changed a value wins') &&
    Object.keys(AW817).every(name => sourceSection817.includes('`' + name + '`')) && remediesLinked817(guideText) && configLinked817(guideText) &&
    !remediesLinked817(guideText.replace(rowLine('CHECK_SEAM_WITHIN_BAR'), rowLine('CHECK_SEAM_WITHIN_BAR').replace('[Source before scissors](#source-before-scissors)', 'unlinked'))),
    `${remedyNames817.length} changed refusal/WARN remedies and ${configRemedies817.length} config rows link the source ladder; all automatic stage names are documented; planted missing link is rejected`,
    'issue #817: source-first repair guidance; separate value and structural ownership axes, with raw equality first and only actual value changes replacing lineage');

  // TY17 — issue #343: every FAIL line the source prints ends with the guide's pointer, written by one function.
  const bare17 = pointerless(guideSources);
  const plants17 = [
    pointerless([['src/plant.ts', 'export const f = (m: string): string => `  FAIL  PLANTED_RULE: ${m}`;\n']]),
    pointerless([['src/plant.ts', "export const f = (m: string): string => `  FAIL  PLANTED_RULE: ${m}${guidePointer('PLANTED_RULE')}`;\n"]]),
    pointerless([['src/plant.ts', "export const f = (): string => '  FAIL  PLANTED_RULE: x';\n"]]),
  ];
  say(
    'TY17_EVERY_FAIL_LINE_THE_SOURCE_PRINTS_ENDS_WITH_THE_GUIDE_POINTER',
    bare17.length === 0 && plants17[0].join() === 'src/plant.ts:1' && plants17[1].length === 0 && plants17[2].join() === 'src/plant.ts:1' && printedFailLine({ code: 'X_Y', object: 'o', detail: 'd' }) === '  FAIL  X_Y: o — d (see rig-parts guide X_Y)',
    `${bare17.length === 0 ? `no FAIL line head in runtime sources outside failLine or a template ending guidePointer(…)` : `without the pointer: ${bare17.join(', ')}`}; planted: a template -> ${plants17[0].join(', ') || 'not found'}, the same ending guidePointer -> ${plants17[1].join(', ') || 'not flagged'}, a plain string -> ${plants17[2].join(', ') || 'not found'}; failLine writes "${printedFailLine({ code: 'X_Y', object: 'o', detail: 'd' })}"`,
    "issue #343: the pointer is the line's way to its row, in the form rig-c shares word for word; one function writes it, and a FAIL line written by hand elsewhere would be the one line without it",
  );

  // TY18 — issue #375: every sentence in the documents that says which proposal sections to copy into the config names
  // exactly the sections the proposal can write, read off src/propose.ts (whose type refuses a Proposal key the list
  // lacks), so a new section cannot go missing from one copy of the instruction while the others name it.
  const sections18 = [...PROPOSAL_CONFIG_SECTIONS];
  const drift18 = pasteListFaults(text, sections18);
  const sites18 = text.filter(([f]) => f.endsWith('.md') && f !== 'CHANGELOG.md').flatMap(([f, t]) => pasteSites(t).map((s) => `${f}:${s.line}`));
  const readmeText = text.find(([f]) => f === 'README.md')?.[1] ?? '';
  const readmeSite = pasteSites(readmeText)[0];
  const readmeLine = readmeSite === undefined ? '' : readmeText.split('\n')[readmeSite.line - 1];
  const withDoc = (f: string, edit: (t: string) => string): Array<readonly [string, string]> => text.map(([g, t]) => [g, g === f ? edit(t) : t] as const);
  const plants18 = [
    pasteListFaults(withDoc('README.md', (t) => t.replace(readmeLine, OLD_README_PASTE_LINE)), sections18),
    pasteListFaults(withDoc('skills/rig-parts/SKILL.md', (t) => t.replace(/\bcopy `bones`/, 'take `bones`')), sections18),
    pasteListFaults([...text, ['examples/plant/README.md', 'Copy `motion`, `bones`, `meshes`, `regions`, `limbs`, `constraints`, `turn`, `motion_seams` and `proposed_rig_scale` into the config.\n']], sections18),
    pasteListFaults([...text, ['examples/plant/README.md', 'Paste `bones`, `meshes`, `regions`, `limbs`, `motion`, `constraints`, `turn`, `motion_seams`, `proposed_rig_scale` and `notes` into the config.\n']], sections18),
    pasteListFaults([...text.filter(([f]) => f !== 'CHANGELOG.md'), ['CHANGELOG.md', `${OLD_README_PASTE_LINE}\n`], ['examples/plant/README.md', 'paste `plan` and `extend_below_crop` into `config.assemble`\n']], sections18),
  ];
  const plantsHit18 =
    plants18[0].length === 1 && new RegExp(`^README\\.md:${readmeSite?.line ?? -1} copies bones, meshes, regions, motion; .* \\(missing limbs, constraints, turn, motion_seams, proposed_rig_scale\\)$`).test(plants18[0][0]) &&
    plants18[1].join() === 'skills/rig-parts/SKILL.md holds no sentence saying which proposal sections to copy into the config' &&
    plants18[2].length === 1 && plants18[2][0].startsWith('examples/plant/README.md:1 copies motion, bones,') && plants18[2][0].endsWith('(another order)') &&
    plants18[3].length === 1 && plants18[3][0].endsWith('(not a section: notes)') && !plants18[3][0].includes('(missing') &&
    plants18[4].length === 0;
  say(
    'TY18_EVERY_PASTE_SENTENCE_NAMES_EVERY_SECTION_THE_PROPOSAL_WRITES',
    sites18.length >= PASTE_DOCS.length && drift18.length === 0 && plantsHit18,
    `${drift18.length === 0 ? `${sites18.length} sentence(s) (${sites18.join(', ')}) each name ${sections18.join(', ')}, PROPOSAL_CONFIG_SECTIONS in src/propose.ts` : drift18.join('; ')}` +
      `; planted: the README's old line -> ${plants18[0].join('; ') || 'not found'} | the skill's sentence gone -> ${plants18[1].join('; ') || 'not found'} | another order -> ${plants18[2].join('; ') || 'not found'} | notes named -> ${plants18[3].join('; ') || 'not found'} | the old line in CHANGELOG.md and the plan's paste sentence -> ${plants18[4].join('; ') || 'not flagged'}`,
    "issue #375: the README's paste step named four sections after --keypoints began drafting limbs (#349), and a config without them is refused at the next step; the list is read off the proposal's type, so every copy of the instruction is held to it rather than kept by hand",
  );

  // TY19 — issue #397: every README under examples/ that names expected/rig.json says it is the flat form, so a reader
  // who diffs a build's rig/rig.json against it is told why the chain links differ before concluding the build is broken.
  const flat19 = flatFormFaults(text);
  const demoReadme19 = 'examples/demo/README.md';
  const plants19 = [
    flatFormFaults([...text, ['examples/plant/README.md', '`expected/` holds `parts.json` and `expected/rig.json`, the build as written.\n']]).faults,
    flatFormFaults([...text, ['examples/plant/README.md', '`expected/rig.json` is the\nflat form: every bone unturned.\n']]).faults,
    flatFormFaults(withDoc(demoReadme19, (t) => t.replaceAll(FLAT_FORM_PHRASE, '`expected/rig.json` is the reference form'))).faults,
    flatFormFaults([...text, ['README.md', 'Diff your build against `expected/rig.json`.\n']]).faults,
  ];
  const plantsHit19 =
    plants19[0].join() === `examples/plant/README.md names expected/rig.json and never says "${FLAT_FORM_PHRASE}"` &&
    plants19[1].length === 0 &&
    plants19[2].join() === `${demoReadme19} names expected/rig.json and never says "${FLAT_FORM_PHRASE}"` &&
    plants19[3].length === 0;
  say(
    'TY19_EVERY_EXAMPLE_README_NAMING_EXPECTED_RIG_JSON_SAYS_IT_IS_THE_FLAT_FORM',
    flat19.named.length > 0 && flat19.faults.length === 0 && plantsHit19,
    `${flat19.faults.length === 0 ? `${flat19.named.length} README(s) under examples/ name expected/rig.json (${flat19.named.join(', ')}), each saying "${FLAT_FORM_PHRASE}"` : flat19.faults.join('; ')}` +
      `; planted: a README naming it without the phrase -> ${plants19[0].join('; ') || 'not found'} | the phrase wrapped across a line -> ${plants19[1].join('; ') || 'not flagged'} | the phrase gone from the demo README -> ${plants19[2].join('; ') || 'not found'} | the root README naming it -> ${plants19[3].join('; ') || 'not flagged'}`,
    "issue #397: expected/rig.json is flattenRig of the built rig, every bone unturned, and a build's rig/rig.json carries rotation and length on its chain links; a reader who built wind at 1.21.0 and diffed the two read thousands of differing lines as a broken package, where flattenRig of that build matched exactly",
  );

  // TY20 — issue #627 (from CK560, issue #568): every ANIMATIONS_DO_NOT_FOLD head line tracked Markdown quotes is the
  // line foldsLines, the console's formatter, prints for its own figures. CK560 holds that reader to the printed line;
  // the quotes are the tree's, so they are read here. Planted: AUTHORING's line from before #568 ("its 2 physics
  // constraint(s) left out", the wording before #363) in place of the current one.
  const docs20 = text.filter(([f]) => f.endsWith('.md'));
  const held20 = foldDocLineFaults(docs20);
  const current20 = OLD_FOLD_DOC_LINE.replace('its 2 physics constraint(s) left out', 'with its 2 physics constraint(s) on and off');
  const authoring20 = docs20.find(([f]) => f === 'docs/AUTHORING.md')?.[1] ?? '';
  const plantOld20 = foldDocLineFaults(withDoc('docs/AUTHORING.md', (t) => t.replace(current20, OLD_FOLD_DOC_LINE)));
  say(
    'TY20_EVERY_FOLD_LINE_TRACKED_MARKDOWN_QUOTES_IS_THE_LINE_THE_CONSOLE_PRINTS',
    docs20.length > 0 &&
      held20.read > 0 &&
      held20.faults.length === 0 &&
      authoring20.includes(current20) &&
      plantOld20.read === held20.read &&
      plantOld20.faults.length === 1 &&
      plantOld20.faults[0].startsWith('docs/AUTHORING.md:') &&
      plantOld20.faults[0].includes('"its 2 physics constraint(s) left out"'),
    `${held20.read} quoted ${FOLD_LINE} line(s) over ${docs20.length} tracked Markdown file(s), ${held20.faults.length === 0 ? "every one the console's" : held20.faults.join('; ')}; planted, AUTHORING's pre-#568 line -> ${plantOld20.faults.join('; ') || 'not caught'}`,
    "issue #568: an examinee read \"physics constraint(s) left out\" as the fold bar's and concluded it was silent where cloth folds, so every quoted line is rebuilt by the console's own formatter; issue #627: CK560 read these files from the check suite, whose result then moved with the working tree, and the tree suite is the one that reads the tree",
  );

  // Issue #640: the live guide/example files are tree inputs; check's readers use generated fixtures only.
  const file21 = 'docs/AUTHORING.md', guide21 = text.find(([file]) => file === file21)?.[1] ?? '';
  const held21 = seamDocFaults(file21, guide21), bullet21 = seamDocBullet(guide21);
  const bar21 = `at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}`;
  const old21 = `at most ${SEAM_PX_BAR} pixels over ${SEAM_PX_LEVEL}`;
  const staleText21 = guide21.replace(bullet21.text, bullet21.text.replace(bar21, old21));
  const stale21 = seamDocFaults(file21, staleText21);
  const line21 = staleText21.split('\n').findIndex((line) => line.includes(old21)) + 1;
  const recipe21 = feetRecipeFaults(file21, guide21), firstRecipe21 = feetRecipeBlocks(guide21)[0] ?? '';
  const recipeAt21 = guide21.indexOf(firstRecipe21, guide21.indexOf(FEET_HEADING));
  const parent21 = recipeJsonField(firstRecipe21, 'bones[3].parent');
  const lineRecipe21 = guide21.slice(0, recipeAt21 + (parent21?.from ?? 0)).split('\n').length;
  const staleRecipeText21 = parent21 === null ? guide21 : guide21.slice(0, recipeAt21 + parent21.from) + JSON.stringify('leg_r1') + guide21.slice(recipeAt21 + parent21.to);
  const staleRecipe21 = feetRecipeFaults(file21, staleRecipeText21);
  const missingRecipe21 = feetRecipeFaults(file21, guide21.replace(FEET_HEADING, '### Removed recipe'));
  const invalidRecipe21 = feetRecipeFaults(file21, guide21.replace(firstRecipe21, '{'));
  say(
    'TY21_AUTHORING_SEAM_AND_PLANTED_FEET_RECIPE_MATCH_THE_GENERATED_CHECK_INPUTS',
    guide21.length > 0 && held21.length === 0 && stale21.length === 1 && line21 > 0 && stale21[0].startsWith(`${file21}:${line21} `) &&
      recipe21.length === 0 && firstRecipe21.length > 0 && parent21 !== null &&
      staleRecipe21.length === 1 && staleRecipe21[0].startsWith(`${file21}:${lineRecipe21} `) && staleRecipe21[0].includes('bones[3].parent') &&
      missingRecipe21.length === 1 && invalidRecipe21.length === 1 && invalidRecipe21[0].includes('is not JSON'),
    `guide faults ${held21.join('; ') || 'none'}; planted pre-#202 seam line -> ${stale21.join('; ') || 'not caught'}; recipe faults ${recipe21.join('; ') || 'none'}; stale parent -> ${staleRecipe21.join('; ') || 'not caught'}; missing/invalid recipe ${missingRecipe21.join('; ')} / ${invalidRecipe21.join('; ')}`,
    'issue #640: live AUTHORING assertions from CK100 and CK108 belong to tree; CK99/CK108 keep generated reader/help controls, and stale tracked lines are refused by file:line. The guide\'s three parsed planted-feet payloads equal the structured fixtures CK540-544 build, including their planted invalid parent, without reading docs from check',
  );

  const envDoc = seamWorldDocFaults(file21, guide21);
  const docPlants: Array<[string, string, string]> = [
    ['default', 'Default: wind [1, 0], gravity [0, 1]', 'Default: wind [0, 0], gravity [0, 1]'],
    ['null', 'environment(null) returns to Default', 'environment(null) returns to Still'],
    ['missing environment', '**Physics seam environments**', '**Removed contract**'],
    ['raw hits', 'Per-frame hits are not embedded in check.json', 'Per-frame hits are embedded in check.json'],
    ['raw directory', 'seam_motion/still', '_seam_motion/still'],
    ['custom schedule', 'The original reading and any custom `--environment` schedule keep their existing meaning', 'The reference worlds replace the custom environment'],
    ['nonphysics bytes', 'Adding reference worlds to a nonphysics reading stays byte-identical', 'Every new root declaration stays byte-identical'],
    ['availability', 'no band is SKIP, never a measured zero', 'no band is a measured zero'],
    ['root exception', 'issue #686 separately adds body-root declarations and their active-reading bar', 'there is no active-reading exception'],
    ['missing roots', '**Body-root seam identity**', '**Removed root contract**'],
    ['root identity', 'exactly one segment0 part', 'the nearest limb part'],
    ['root setup predicate', '`banded > 0`', '`banded >= 0`'],
    ['all root contacts', 'all matching drawings', 'only the first matching drawing'],
    ['zero setup bands', 'eligible candidates all return valid setup banded 0', 'zero setup bands are a measured PASS'],
    ['zero root metadata', 'unmeasuredRoots', 'discardedRoots'],
    ['root fail precedence', 'measured FAIL takes precedence over SKIP', 'SKIP masks a measured FAIL'],
    ['partial root coverage', 'measured PASS plus any unmeasured root stays SKIP', 'any measured PASS completes the root bar'],
    ['root floor', 'px > round(max(box width, box height) / cell)', 'px >= round(max(box width, box height) / cell)'],
    ['active root gate', 'active rendered environment fails `CHECK_SEAM_OVER_MOTION`', 'active rendered environment only reports a warning'],
    ['root exit', 'overall PASS false and exits 1', 'overall PASS true and exits 0'],
    ['legacy warnings', 'Existing internal-joint and explicit-only pairs remain warnings: their PASS, exit status and bar count are unchanged', 'Existing internal-joint and explicit-only pairs also fail'],
    ['reference gate', 'reference worlds remain informational', 'reference worlds also gate'],
    ['root availability', 'absence is not a zero or a PASS', 'absence is a zero and a PASS'],
    ['root metric mode', 'metric mode is `gap-open+under-ghost`', 'metric mode is `gap-only`'],
    ['open partition', 'stock partitions', 'whole-box exemption'],
    ['owner capability', 'resolved draw order', 'slot-name guess'],
    ['under owner', "pair's UNDER-owned drawing", "pair's OVER-owned drawing"],
  ];
  const docResults = docPlants.map(([name, from, to]) => ({ name, replaced: guide21.includes(from), faults: seamWorldDocFaults(file21, guide21.replace(from, to)) }));
  say('TY23_PHYSICS_SEAM_GUIDE_HOLDS_DEFAULT_STILL_NULL_AND_AVAILABILITY',
    envDoc.length === 0 && docResults.every(result => result.replaced && result.faults.length === 1),
    JSON.stringify({ normal: envDoc.length === 0 ? 'green' : envDoc, plants: docResults }),
    'issue #591 default/still/null, raw directories, nonphysics bytes, custom schedules and availability stay held; issue #686 permits only the active body-root bar while legacy warnings and reference worlds keep their policy.');

  const files22 = ['reference-demo', 'reference-sample', 'scarf'].map((key) => `examples/${key}/expected/check.json`);
  const records22 = files22.map((file) => [file, text.find(([path]) => path === file)?.[1] ?? ''] as const);
  const held22 = records22.flatMap(([file, record]) => seamExampleFaults(file, record));
  const [file22, record22] = records22[0];
  const stale22 = seamExampleFaults(file22, record22.replace('"seam_frame_scale"', '"seam_frame_scale_before"'));
  const line22 = record22.split('\n').findIndex((line) => line.includes('"seam_frame_scale"')) + 1;
  say(
    'TY22_TRACKED_EXAMPLE_SEAM_VERDICTS_KEEP_BOTH_PIXEL_BARS_AND_THE_SCALE_FIELD',
    records22.every(([, record]) => record.length > 0) && held22.length === 0 && line22 > 0 && stale22.length === 1 && stale22[0].startsWith(`${file22}:${line22} `),
    `${records22.length} expected check records: ${held22.join('; ') || 'all green with scale and key order'}; planted stale scale-field line -> ${stale22.join('; ') || 'not caught'}`,
    'issue #640: the tracked records from CK107 belong to tree; CK106 keeps the generated record positive/negative, and each stale input is refused by its actual file:line',
  );

  const examples1372 = ['demo', 'reference-demo', 'reference-sample', 'scarf', 'wind'].map(key => {
    const fig = readJsonFile(join(ROOT, 'examples', key, 'expected', 'check.json'));
    const faults = checkOutcomeFaults(fig);
    if (fig === null) return { key, faults };
    const legacy = checkLegacyProjection(fig);
    const legacyStatuses = checkStatuses(legacy as unknown as CheckFigures);
    const withVersion = checkStatuses(fig as unknown as CheckFigures);
    if (JSON.stringify(withVersion) !== JSON.stringify(legacyStatuses) ||
        JSON.stringify(barsNotMet(fig)) !== JSON.stringify(barsNotMet(legacy)) ||
        JSON.stringify(requirementsNotPass(fig)) !== JSON.stringify(requirementsNotPass(legacy))) faults.push('legacy reader drift');
    if (fig.PASS !== true || failedCheckBars(fig).length !== 0) faults.push('expected green report');
    for (const id of Object.keys(CHECK_SKIP_REASONS) as CheckBarId[]) {
      const status = legacyStatuses[id];
      if (id !== MOTION_SEAM_LINE && (status === 'PASS' || status === 'FAIL') && !checkBarIs(fig, id, status)) faults.push(`${id}: legacy verdict differs`);
    }
    const seamMatches = key === 'wind' ? checkBarIs(fig, MOTION_SEAM_LINE, 'PASS') : checkBarIs(fig, MOTION_SEAM_LINE, 'no-root-gate');
    if (!seamMatches) faults.push('motion-seam gate outcome');
    return { key, faults };
  });
  const demo1372 = readJsonFile(join(ROOT, 'examples', 'demo', 'expected', 'check.json'));
  const missingIds1372 = (Object.keys(CHECK_SKIP_REASONS) as CheckBarId[]).filter(id => {
    const outcomes = { ...checkBarOutcomes(demo1372) };
    delete outcomes[id];
    return checkOutcomeFaults({ ...demo1372, bar_outcomes: outcomes }).includes(`${id}: missing outcome`);
  });
  const stability1378 = text.find(([file]) => file === STABILITY_DOC)?.[1] ?? '';
  const checkSection1378 = stability1378.slice(stability1378.indexOf('### Check report (`rig-parts-check/1`)'), stability1378.indexOf('### Run stamp (`run.json`, spec `rig-run/1`)'));
  const holdsStability1378 = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return flat.includes('starts with `spec: "rig-parts-check/1"`, `bar_outcomes`, and `build: { "model_sha256": "<64 lowercase hex>" }`') &&
      flat.includes('primary `check/build/skeleton.model.json` the check read (auxiliary `_loop`, `_still` and `_behind_seams_turn` builds are not hashed)') &&
      flat.includes("The model file carries paths relative to the rig's images, so the same rig checked into another folder records another hash; the key identifies a build output, not rig content.") &&
      flat.includes('The check only records; a consumer holding the report and the build can detect a report that does not belong to it by hashing the model file.');
  };
  const missingBuild1378 = demo1372 !== null && checkOutcomeFaults(Object.fromEntries(Object.entries(demo1372).filter(([k]) => k !== 'build'))).includes('version or top-level order');
  const badSha1378 = demo1372 !== null && checkOutcomeFaults({ ...demo1372, build: { model_sha256: '00' } }).includes('build.model_sha256');
  say('TY1372_FIVE_TRACKED_CHECK_REPORTS_KEEP_THE_VERSIONED_OUTCOMES_AND_LEGACY_VIEWS',
    examples1372.every(({ faults }) => faults.length === 0) && missingIds1372.length === Object.keys(CHECK_SKIP_REASONS).length && missingBuild1378 && badSha1378 &&
      holdsStability1378(checkSection1378) && !holdsStability1378(checkSection1378.replace('model_sha256', 'model_sha')),
    JSON.stringify({ examples: examples1372, omittedBarMutantsCaught: missingIds1372.length, missingBuild1378, badSha1378, stability: holdsStability1378(checkSection1378) }),
    'All five tracked reports satisfy the closed outcome and build.model_sha256 contract. Dropping each id or build is caught. The existing readers return the same views with the additive fields present.');

  // TY27 — issue #753 item 1: AUTHORING §4 step 8 and SKILL.md step 6 write the full propose --from-config invocation
  // with --parts, --source and --out, never eliding required flags with `… --from-config`.
  const skill24 = text.find(([file]) => file === 'skills/rig-parts/SKILL.md')?.[1] ?? '';
  const step8Start = guide21.indexOf('\n8. Correct, then ');
  const step8Block = step8Start < 0 ? '' : guide21.slice(step8Start, guide21.indexOf('\n9. ', step8Start));
  const fullFromConfig = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return !/propose\s+…\s+--from-config/.test(flat) && /rig-parts propose\s+--parts\s+\S+\s+--source\s+\S+\s+--out\s+\S+\s+--from-config\s+config\.json/.test(flat);
  };
  const plantElided = '8. Correct, then `rig-parts propose … --from-config config.json` to redraw the';
  say(
    'TY27_STEP_8_AND_SKILL_WRITE_THE_FULL_PROPOSE_FROM_CONFIG_INVOCATION_WITH_OUT',
    fullFromConfig(step8Block) && fullFromConfig(skill24) && !fullFromConfig(plantElided),
    `AUTHORING §4 step 8 full invocation: ${fullFromConfig(step8Block) ? 'yes' : 'NO'}; SKILL.md full invocation: ${fullFromConfig(skill24) ? 'yes' : 'NO'}; planted pre-#753 elided line -> ${fullFromConfig(plantElided) ? 'PASSES' : 'caught'}`,
    'issue #753: step 8 elided required flags as `rig-parts propose … --from-config config.json`, and an examinee running it literally hit `FAIL USAGE: propose needs --out <dir>`',
  );

  // TY28 — issue #759: AUTHORING §4 (--write-config) and §6 (PROPOSE_WRITE_CONFIG_FRESH) state both --write-config
  // destination rules side by side with their cited tree sections; the README loop and AUTHORING command reference/step 8 list the
  // accepted and refused flags of `propose --from-config`.
  const readme28 = text.find(([file]) => file === 'README.md')?.[1] ?? '';
  const wcStart = guide21.indexOf('**Saving proposed config fields (`--write-config`, issue #356).**');
  const wcBlock = wcStart < 0 ? '' : guide21.slice(wcStart, guide21.indexOf('\n## 5. ', wcStart));
  const freshRow = guide21.split('\n').find((l) => l.includes('<a id="PROPOSE_WRITE_CONFIG_FRESH"></a>')) ?? '';
  const holdingWriteConfigDoc = (wc: string, row: string): boolean => {
    const flatWc = wc.replace(/\s+/g, ' ');
    const flatRow = row.replace(/\s+/g, ' ');
    return (
      flatWc.includes('two destination rules') &&
      flatWc.includes('in place on an existing regular config') &&
      flatWc.includes('must name `--config` itself') &&
      flatWc.includes('§4, *What each step requires of the config*') &&
      flatWc.includes('§4 step 6') &&
      flatWc.includes('`propose --cloth <input.json> --write-config <out.json>` writes to a new file (`PROPOSE_WRITE_CONFIG_FRESH`') &&
      flatWc.includes('§3, *The config written*') &&
      flatRow.includes('unlike `assemble --propose-plan` and `propose` without `--cloth`, which update an existing `--config` in place; §4, *Saving proposed config fields*')
    );
  };
  const loopStart28 = readme28.indexOf('## The loop, for an agent');
  const loopEnd28 = loopStart28 < 0 ? -1 : readme28.indexOf('\n```', readme28.indexOf('```sh\n', loopStart28) + 6);
  const loopBlock28 = loopStart28 < 0 || loopEnd28 < 0 ? '' : readme28.slice(loopStart28, loopEnd28);
  const cmdRow28 = guide21.split('\n').find((l) => l.startsWith('| `propose ') && l.includes('--from-config')) ?? '';
  const acceptedFlags28 = ['--parts', '--source', '--out', '--from-config', '--keypoints', '--person'];
  const refusedFlags28 = ['--full', '--head', '--cloth', '--write-config', '--wrist-snap', '--grid-rule', '--only-missing', '--compare'];
  const holdingFromConfigDoc = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return acceptedFlags28.every((f) => flat.includes(f)) && refusedFlags28.every((f) => flat.includes(f));
  };
  const plantPre759Wc = wcBlock.replace(/\s+/g, ' ').replaceAll('two destination rules', 'different modes');
  const plantPre759Loop = '#    -> LINT lines; exit 1 while any remain';
  say(
    'TY28_AUTHORING_WRITE_CONFIG_RULES_AND_README_FROM_CONFIG_FLAGS_HOLD_THE_PARSER_FACTS',
    holdingWriteConfigDoc(wcBlock, freshRow) &&
      holdingFromConfigDoc(loopBlock28) &&
      holdingFromConfigDoc(cmdRow28) &&
      holdingFromConfigDoc(step8Block) &&
      !holdingWriteConfigDoc(plantPre759Wc, freshRow) &&
      !holdingFromConfigDoc(plantPre759Loop) &&
      !holdingFromConfigDoc(cmdRow28.replace('--person', '')),
    `AUTHORING --write-config + PROPOSE_WRITE_CONFIG_FRESH hold both rules and cited sections: ${holdingWriteConfigDoc(wcBlock, freshRow) ? 'yes' : 'NO'}; README loop + AUTHORING Commands row + step 8 list 6 accepted and 8 refused --from-config flags: ${holdingFromConfigDoc(loopBlock28) && holdingFromConfigDoc(cmdRow28) && holdingFromConfigDoc(step8Block) ? 'yes' : 'NO'}; planted pre-#759 --write-config block -> ${holdingWriteConfigDoc(plantPre759Wc, freshRow) ? 'PASSES' : 'caught'}; planted pre-#759 README loop line -> ${holdingFromConfigDoc(plantPre759Loop) ? 'PASSES' : 'caught'}; planted moved command row without --person -> ${holdingFromConfigDoc(cmdRow28.replace('--person', '')) ? 'PASSES' : 'caught'}`,
    'issue #759: the two --write-config destination rules (in-place existing config vs fresh file for --cloth) and the accepted flags of propose --from-config are stated at each doc and refusal site',
  );

  runReadmePolicyChecks(readme28, (name, ok, detail) => say(name, ok, detail, 'issue #873: README scope is enforced by the same check as CI, including planted failures'));

  // TY29 — issue #769: AUTHORING states the cloth recipe's count units (explicit back-hair chains per emitted side,
  // front-hair chains per qualifying hanging strand vs the fringe's two-link columns, omitted back-hair chains derived
  // from visible hair masses rather than a universal default of 1 or 2, and the fixture example not recommending two
  // trees on a one-mass side) and points mesh-stats / soft-region readers at mesh_report.json's per-region report.
  const clothRecipeStart29 = guide21.indexOf('### Recipe: cloth and hair that answer the world');
  const clothRecipeBlock29 = clothRecipeStart29 < 0 ? '' : guide21.slice(clothRecipeStart29, guide21.indexOf('\n**A keyed sibling left behind', clothRecipeStart29));
  const contourReportStart29 = guide21.indexOf("**What it reports.** `mesh_report.json`'s row for a contour mesh");
  const contourReportBlock29 = contourReportStart29 < 0 ? '' : guide21.slice(contourReportStart29, guide21.indexOf('\n**Refusals**', contourReportStart29));
  const softRegionStart29 = guide21.indexOf('**Choose region spacing against the triangle budget.**');
  const softRegionBlock29 = softRegionStart29 < 0 ? '' : guide21.slice(softRegionStart29, guide21.indexOf('\nA bounded calibration', softRegionStart29));
  const meshStatsStart29 = guide21.indexOf('### Counting the triangles before a build (`mesh-stats`, issue #566)');
  const meshStatsBlock29 = meshStatsStart29 < 0 ? '' : guide21.slice(meshStatsStart29, guide21.indexOf('\n### For artists:', meshStatsStart29));
  const holdingClothUnitsDoc29 = (s: string): boolean => {
    const flat = s.replace(/\s+/g, ' ');
    return (
      flat.includes('not a recommendation to declare two trees on a one-mass side') &&
      flat.includes('an explicit `chains: N` is passed to **each emitted side of the eye axis**') &&
      flat.includes('not a combined total across both sides') &&
      flat.includes("the recipe's `chains`, `links` and `split` are applied separately to each qualifying hanging strand and do not replace the fringe's fixed three two-link columns") &&
      flat.includes("applied **separately to each qualifying hanging strand** and does not replace the fringe's fixed two-link columns") &&
      flat.includes('**not** a universal default of 1 or 2 trees for every painting')
    );
  };
  const holdingMeshStatsRegionDoc29 = (ms: string, sr: string, cr: string): boolean => {
    const flatMs = ms.replace(/\s+/g, ' ');
    const flatSr = sr.replace(/\s+/g, ' ');
    const flatCr = cr.replace(/\s+/g, ' ');
    return (
      flatMs.includes('projects its `meshReport` via `meshStatsRows` to `{part, mode, vertices, triangles}` and the total (`meshStatsLines`)') &&
      flatMs.includes('writes no `mesh_report.json` or skeleton data and runs no `rigc` or `check`') &&
      flatMs.includes('it takes `--config` and `--parts` alone (no `--candidate`, `--regions`, `--report`') &&
      flatMs.includes('regions: [{ name, bone, reached, whole }, ...]') &&
      flatMs.includes('nonzero region contribution, `g > 0`, and `whole` counts vertices where `g >= 1`') &&
      flatMs.includes('see §3, *A contour mesh*, *What it reports*') &&
      flatMs.includes(
        "Neither `mesh-stats`'s dry totals nor `mesh_report.json`'s static `regions[].{reached, whole}` setup-weight counts are a rendered `> 0.5 px` counterfactual-motion count or a claim that the config passed the compiler, coverage, motion or visual `check` gates",
      ) &&
      flatSr.includes('see *A contour mesh*, *What it reports*, above, which `mesh-stats` does not print') &&
      flatCr.includes('regions: [{ name, bone, reached, whole }, ...]') &&
      flatCr.includes('where `g >= 1`') &&
      flatCr.includes('static setup-weight vertex counts, not a rendered frame-to-frame or `> 0.5 px` counterfactual-motion count')
    );
  };
  const plantPre769Cloth = clothRecipeBlock29.replaceAll('an explicit `chains: N` is passed to **each emitted side of the eye axis**', 'chains are across the piece');
  const plantPre769MeshStats =
    '(`demo` as tracked, nine lattices.) The package holds no triangle budget: a budget is the consumer\'s, and the command prints no line against one. One line per mesh, in parts.json\'s order, the row order of `mesh_report.json`; the mode is `lattice` for a `grid` entry, `contour`, `auto` or `influence`.';
  const plantPre769SoftRegion = "Read the part's `mesh_report.json` row first, and use `mesh-stats` for the candidate rather than waiting for a rendered build.";
  const plantPre769ContourReport = 'and, per region, the vertices its bone reaches (`g > 0`) and holds alone (`g = 1`).';
  say(
    'TY29_AUTHORING_CLOTH_COUNT_UNITS_AND_MESH_STATS_REGION_REPORT_POINTER_HOLD_THE_CODE_FACTS',
    holdingClothUnitsDoc29(clothRecipeBlock29) &&
      holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, contourReportBlock29) &&
      !holdingClothUnitsDoc29(plantPre769Cloth) &&
      !holdingMeshStatsRegionDoc29(plantPre769MeshStats, softRegionBlock29, contourReportBlock29) &&
      !holdingMeshStatsRegionDoc29(meshStatsBlock29, plantPre769SoftRegion, contourReportBlock29) &&
      !holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, plantPre769ContourReport),
    `AUTHORING cloth recipe count units: ${holdingClothUnitsDoc29(clothRecipeBlock29) ? 'yes' : 'NO'}; mesh-stats + soft-region + contour report cross-references: ${holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, contourReportBlock29) ? 'yes' : 'NO'}; planted pre-#769 cloth block -> ${holdingClothUnitsDoc29(plantPre769Cloth) ? 'PASSES' : 'caught'}; planted pre-#769 mesh-stats / soft-region / contour-report lines -> ${holdingMeshStatsRegionDoc29(plantPre769MeshStats, softRegionBlock29, contourReportBlock29) || holdingMeshStatsRegionDoc29(meshStatsBlock29, plantPre769SoftRegion, contourReportBlock29) || holdingMeshStatsRegionDoc29(meshStatsBlock29, softRegionBlock29, plantPre769ContourReport) ? 'PASSES' : 'caught'}`,
    'issue #769: the cloth recipe states its count units at the where/trees rows (back-hair chains per emitted side, front-hair chains per qualifying hanging strand vs the fringe, omitted back-hair chains derived from visible masses), and mesh-stats / soft-region docs point to mesh_report.json\'s regions[].{name, bone, reached, whole} static setup-weight counts',
  );

  const self = readFileSync(join(ROOT, 'selftest.ts'), 'utf8');
  const from = self.indexOf(SUMMARY_START);
  const to = from < 0 ? -1 : self.indexOf(SUMMARY_END, from);
  const region = from < 0 || to < 0 ? null : self.slice(from + SUMMARY_START.length, to);
  const typed = region === null ? null : typedFigures(region);
  const hopped = region === null ? null : summaryOnlyConstants(self, from, to);
  const plantTyped = typedFigures("console.log(`green — ${n('a')} controls, + 4 static controls`);");
  const plantDerived = typedFigures("console.log(`green — ${n('a')} controls, + ${n('b')} static controls`);");
  const miniature = `const SIX = 6;\nconst USED = 2;\nexport const w = USED + 1;\n${SUMMARY_START}\nconsole.log(SIX, USED);\n${SUMMARY_END}\n`;
  const plantHop = summaryOnlyConstants(miniature, miniature.indexOf(SUMMARY_START), miniature.indexOf(SUMMARY_END));
  say(
    'TY09_EVERY_FIGURE_IN_THE_SUMMARY_IS_COUNTED_NOT_WRITTEN',
    typed !== null && typed.length === 0 && hopped !== null && hopped.length === 0 && plantTyped.length === 1 && plantDerived.length === 0 && plantHop.join(',') === 'SIX',
    region === null
      ? 'the summary region was not found between its markers, so there is nothing to scan and no clean scan to report'
      : `the summary's literal text holds ${typed?.length ?? 0} digit(s)${typed !== null && typed.length > 0 ? `: ${typed.join(' | ')}` : ''} and ${hopped?.length ?? 0} constant(s) only it reads; a planted "+ 4" is found (${plantTyped.length}), the interpolated one is not (${plantDerived.length}), and a constant read only by a miniature summary is named (${plantHop.join(', ')})`,
    'a hand-written figure never goes red — it goes stale; the summary may state only what the run counted',
  );

  const oursText = readFileSync(join(ROOT, 'package.json'), 'utf8');
  const ours = JSON.parse(oursText) as { devDependencies?: Record<string, string> };
  const rigcPkgPath = join(ROOT, 'node_modules', RIGC_PACKAGE, 'package.json');
  const theirs = existsSync(rigcPkgPath) ? (JSON.parse(readFileSync(rigcPkgPath, 'utf8')) as { version?: string; devDependencies?: Record<string, string> }) : null;
  const drift = pinDrift(ours, theirs);
  const plantDrift = pinDrift({ devDependencies: { [SPINE_CORE]: '4.3.12' } }, theirs);
  const plantAbsent = pinDrift({ devDependencies: {} }, theirs);
  const fixtureDrift = entryFixturePinDrift('package.json', oursText, ENTRY_FIXTURE_SPINE_CORE);
  const fixturePlant = entryFixturePinDrift('package.json', oursText, `${ENTRY_FIXTURE_SPINE_CORE}-stale`);
  const pinLine = oursText.split('\n').findIndex((row) => row.includes(JSON.stringify(SPINE_CORE))) + 1;
  const installedVersion = spawnRigc(suiteRigc(), ['--version']);
  const cliVersion = installedVersion.out.trim().split('\n')[0];
  const versionDrift = (version: string | undefined): string | null => version === cliVersion ? null : `node_modules/${RIGC_PACKAGE}/package.json version ${version ?? 'absent'}; CLI reports ${cliVersion}`;
  const packageVersionDrift = versionDrift(theirs?.version);
  const versionPlant = versionDrift(`${cliVersion}-stale`);
  say(
    'TY10_THE_SPINE_CORE_PIN_IS_THE_ONE_RIG_C_DEVELOPS_AGAINST',
    drift === null && plantDrift !== null && plantAbsent !== null &&
      fixtureDrift === null && pinLine > 0 && fixturePlant !== null && fixturePlant.startsWith(`package.json:${pinLine} `) &&
      installedVersion.status === 0 && cliVersion.length > 0 && packageVersionDrift === null && versionPlant !== null,
    `package.json ${SPINE_CORE} ${ours.devDependencies?.[SPINE_CORE] ?? 'absent'}, rig-c ${theirs?.version ?? '(not installed)'}'s devDependency ${theirs?.devDependencies?.[SPINE_CORE] ?? 'absent'}: ${drift ?? 'equal'}; a planted 4.3.12 -> ${plantDrift ?? 'not found'}; a planted absence -> ${plantAbsent ?? 'not found'}; CK51 fixture ${ENTRY_FIXTURE_SPINE_CORE}: ${fixtureDrift ?? 'equal'}; planted fixture drift -> ${fixturePlant}; installed CLI ${cliVersion}: ${packageVersionDrift ?? 'equal'}, planted version drift -> ${versionPlant}`,
    "spine-core is this repository's development dependency — the round trip in its selftest and CI, the selftest's posing oracle, the two tools — because rig-c 2.0 stopped carrying it; a runtime other than the one rigc's round trip is developed against would be a second opinion nobody chose",
  );

  // TY11 — the upstream package was renamed on npm (2.20.4): every import, probe and sentence names the new one. The old
  // name is spelled here only in pieces, so this file is scanned like every other; CHANGELOG.md is history and keeps it.
  const oldPackage = ['spine', 'rigc'].join('-');
  const oldNameIn = (f: string, t: string): string | null => (f !== 'CHANGELOG.md' && t.includes(oldPackage) ? `names ${oldPackage}` : null);
  const stale = text.map(([f, t]) => [f, oldNameIn(f, t)] as const).filter(([, w]) => w !== null).map(([f]) => f);
  const deps = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {};
  const plantStale = [['plant.ts', `import { x } from '${oldPackage}/mesh';`], ['CHANGELOG.md', `* bump ${oldPackage}`]].map(([f, t]) => oldNameIn(f, t));
  say(
    'TY11_NO_FILE_BUT_THE_CHANGELOG_NAMES_THE_OLD_PACKAGE',
    stale.length === 0 && !(oldPackage in deps) && RIGC_PACKAGE in deps && theirs !== null && plantStale[0] !== null && plantStale[1] === null,
    `${text.length} text file(s): ${stale.length === 0 ? `none names ${oldPackage} outside CHANGELOG.md` : stale.join(', ')}; dependencies ${Object.keys(deps).join(', ')}; ${RIGC_PACKAGE} ${theirs?.version ?? '(not installed)'} installed; a planted import is found (${plantStale[0] ?? 'not found'}), the changelog's line is not (${plantStale[1] ?? 'exempt'})`,
    'npm renamed the upstream package to rig-c at 2.20.4 with the same exports map; an import of the old name resolves only while a stale node_modules still holds it, and a sentence naming it sends an agent to a package that is no longer published',
  );

  treeNamesCase(text, say);

  // TY13 — docs/STABILITY.md's command table, held to the commands cli.ts dispatches and the flags it spells.
  const cliText = readFileSync(join(ROOT, 'cli.ts'), 'utf8');
  const stabilityText = existsSync(join(ROOT, STABILITY_DOC)) ? readFileSync(join(ROOT, STABILITY_DOC), 'utf8') : '';
  const surface = cliSurface(cliText);
  const drift13 = commandDrift(cliText, stabilityText);
  const docCommands = stableBlock(stabilityText, 'commands');
  const rowOf = (cmd: string): string => (docCommands ?? '').split('\n').find((l) => l.startsWith(`| \`${cmd}\``)) ?? '';
  const plants13 = [
    commandDrift(cliText, stabilityText.replace(`${rowOf('inputs')}\n`, '')),
    commandDrift(cliText, stabilityText.replace('| (none) |', '| `serve` | `--port` |\n| (none) |')),
    commandDrift(cliText.replace("  if (command === 'compose') return cmdCompose(rest);", "  if (command === 'compose') return cmdCompose(rest);\n  if (command === 'serve') return cmdServe(['--port']);"), stabilityText),
    commandDrift(cliText, stabilityText.replace('| `rig` | `--config`', '| rig | `--config`')),
    commandDrift(cliText, stabilityText.replace('<!-- /stable:commands -->', '')),
    commandDrift(cliText, stabilityText.replace(rowOf('sheet'), rowOf('sheet').replace('`--source`, ', ''))),
    commandDrift(cliText, stabilityText.replace(rowOf('inputs'), rowOf('inputs').replace('`--out`', '`--out`, `--palette`'))),
    commandDrift(cliText, stabilityText.replace(rowOf('comfy'), rowOf('comfy').replace('`--host`, ', ''))),
    commandDrift(cliText.replace('const TAKES = {', 'const OTHER_TAKES = {'), stabilityText),
    commandDrift(cliText.replace("layers: { valued:", "layers: { unknown:"), stabilityText),
    commandDrift(cliText, stabilityText.replace(rowOf('layers'), rowOf('layers').replace('`--full`, ', ''))),
  ];
  const plantsHit13 =
    plants13[0].includes('command inputs is in cli.ts and not in the table') &&
    plants13[1].join() === 'command serve is in the table and not in cli.ts,flag --port is in the table and not in cli.ts' &&
    plants13[2].join() === 'command serve is in cli.ts and not in the table,flag --port is in cli.ts and not in the table' &&
    plants13[3].some((p) => p.startsWith('a row the reader cannot read:')) &&
    plants13[4].join() === `${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->` &&
    plants13[5].includes('command sheet accepts --source and its row does not list it') &&
    plants13[6].includes('command inputs lists --palette and does not accept it') &&
    plants13[7].includes('command comfy paint accepts --host and its row does not list it') &&
    plants13[8].includes('cli.ts holds no readable TAKES table') &&
    plants13[9].some(p => p.startsWith('a TAKES row the reader cannot read:')) &&
    plants13[10].includes('command layers accepts --full and its row does not list it');
  say(
    'TY13_THE_STABILITY_COMMAND_TABLE_IS_THE_COMMANDS_CLI_TS_DISPATCHES_AND_THE_FLAGS_IT_SPELLS',
    surface.commands.length > 0 && surface.flags.length > 0 && drift13.length === 0 && plantsHit13,
    `${STABILITY_DOC}: ${drift13.length === 0 ? `the table names the ${surface.commands.length} command(s) cli.ts dispatches (${surface.commands.join(', ')}) and the ${surface.flags.length} flag(s) it spells` : drift13.join('; ')}` +
      `; planted: a row dropped -> ${plants13[0].join('; ') || 'not found'} | a row cli.ts lacks -> ${plants13[1].join('; ') || 'not found'} | a command and flag only cli.ts has -> ${plants13[2].join('; ') || 'not found'} | a command cell not in backticks -> ${plants13[3].join('; ') || 'not found'} | the closing marker gone -> ${plants13[4].join('; ') || 'not found'}` +
      `; per-command plants: sheet --source dropped -> ${plants13[5].join('; ') || 'not found'} | inputs --palette added -> ${plants13[6].join('; ') || 'not found'} | comfy paint --host dropped -> ${plants13[7].join('; ') || 'not found'} | TAKES marker gone -> ${plants13[8].join('; ') || 'not found'} | unread TAKES row -> ${plants13[9].join('; ') || 'not found'} | layers --full dropped -> ${plants13[10].join('; ') || 'not found'}`,
    "issue #126 item 7: the stability statement is a promise about the CLI, so it is read off the CLI and held to it in both directions — a command or flag the page omits is a surface nobody promised, and one it names that cli.ts does not is a promise the package cannot keep. Command flag unions are also held to the parser's TAKES rows, with comfy subcommands separate; mode combinations remain the CLI's and the cli suite reads them from the help",
  );

  // TY40 — issue #919: skills/rig-parts/SKILL.md is a router whose commands, flags and links are held to cli.ts and the
  // tracked/shipped docs on disk, with prose ("rig-parts is") ignored without an exception table.
  const skillAudit40 = skillRouterFaults('skills/rig-parts/SKILL.md', skill24, cliText, text, pkg.files);
  const skillPlants40 = [
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts noncommand --out work\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts assemble --no-such-flag\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts compare --left a --right b --seam silhouette\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nSee [dead](https://github.com/rig-c/parts/blob/main/docs/AUTHORING.md#no-such-heading) and [gone](https://github.com/rig-c/parts/blob/main/docs/NOWHERE.md).\n`, cliText, text, pkg.files).faults,
    skillRouterFaults('skills/rig-parts/SKILL.md', `${skill24}\nrig-parts is a router and nothing more.\n`, cliText, text, pkg.files).faults,
  ];
  const plantsHit40 =
    skillPlants40[0].length === 1 && skillPlants40[0][0].includes('spells `rig-parts noncommand`') &&
    skillPlants40[1].length === 2 && skillPlants40[1][0].includes('spells `--no-such-flag` on `rig-parts assemble`') &&
    skillPlants40[2].length === 1 && skillPlants40[2][0].includes('spells `--seam` on `rig-parts compare`') &&
    skillPlants40[3].length === 2 && skillPlants40[3][0].includes('has no heading or anchor `#no-such-heading`') && skillPlants40[3][1].includes('links `docs/NOWHERE.md`') &&
    skillPlants40[4].length === 0;
  say(
    'TY40_THE_SKILL_ROUTER_HOLDS_EVERY_COMMAND_FLAG_AND_LINK_TO_THE_TREE',
    skillAudit40.commands > 0 && skillAudit40.flags > 0 && skillAudit40.links > 0 && skillAudit40.faults.length === 0 && plantsHit40,
    `skills/rig-parts/SKILL.md: ${skillAudit40.commands} command mention(s), ${skillAudit40.flags} flag mention(s), ${skillAudit40.links} link(s) — ${skillAudit40.faults.length === 0 ? 'all resolve against cli.ts and shipped docs' : skillAudit40.faults.join('; ')}` +
      `; planted: unknown command -> ${skillPlants40[0].join('; ') || 'MISSED'} | unknown flag -> ${skillPlants40[1].join('; ') || 'MISSED'} | wrong-command flag -> ${skillPlants40[2].join('; ') || 'MISSED'} | dead anchor and file -> ${skillPlants40[3].join('; ') || 'MISSED'} | prose "rig-parts is" -> ${skillPlants40[4].join('; ') || 'quiet'}`,
    'issue #919: every rig-parts command, --flag and guide link in skills/rig-parts/SKILL.md is held to cli.ts and the tracked/shipped docs on disk',
  );

  // TY14 — docs/STABILITY.md's config field list, held to the names the loader's object checks spell.
  const loaderText = readFileSync(join(ROOT, 'src', 'config.ts'), 'utf8');
  const loader = loaderFieldNames(loaderText);
  const drift14 = fieldDrift(loaderText, stabilityText);
  const plants14 = [
    fieldDrift(loaderText, stabilityText.replace('- **meshes.&lt;part&gt;.auto.motion.residual** — required: `maxResidual`\n', '')),
    fieldDrift(loaderText, stabilityText.replace('optional: `minAngle`', 'optional: `minAngle`, `maxEdgeRatio`')),
    fieldDrift(loaderText.replace("['maxResidual'], []", "['maxResidual'], ['tension']"), stabilityText),
    fieldDrift(loaderText.replace("c.object(`${at}.budget`, o.budget, ['maxCandidates'], [])", 'c.object(`${at}.budget`, o.budget, BUDGET_KEYS, [])'), stabilityText),
    fieldDrift(loaderText, stabilityText.replace('<!-- /stable:config -->', 'a sentence the list reader cannot read\n<!-- /stable:config -->')),
  ];
  const plantsHit14 =
    plants14[0].join() === 'field maxResidual is in the loader and not in the list' &&
    plants14[1].join() === 'field maxEdgeRatio is in the list and not in the loader' &&
    plants14[2].join() === 'field tension is in the loader and not in the list' &&
    plants14[3].some((p) => p.includes('BUDGET_KEYS')) &&
    plants14[4].join() === 'a line of the list the reader cannot read: a sentence the list reader cannot read';
  say(
    'TY14_THE_STABILITY_CONFIG_LIST_IS_THE_FIELDS_THE_LOADER_SPELLS',
    loader.names.length > 0 && loader.unread.length === 0 && drift14.length === 0 && plantsHit14,
    `${STABILITY_DOC}: ${drift14.length === 0 ? `the list names the ${loader.names.length} field(s) the ${loader.calls} object check(s) in src/config.ts spell` : drift14.join('; ')}` +
      `; planted: the residual line dropped -> ${plants14[0].join('; ') || 'not found'} | a field the loader lacks -> ${plants14[1].join('; ') || 'not found'} | a field only the loader has -> ${plants14[2].join('; ') || 'not found'} | a key list named by a constant the reader does not resolve -> ${plants14[3].join('; ') || 'not found'} | a stray line in the list -> ${plants14[4].join('; ') || 'not found'}`,
    "issue #126 item 7: the config contract is the loader's, so the page's field names are read off it in both directions; a key list the reader cannot resolve is named rather than skipped, so a new object check cannot pass this unread. It holds the names, not their nesting or which are required: the config suite holds those, refusal by refusal",
  );
  runAliasControls(say);
  runRepublishControls(say);
  runPushProvenanceControls(say);
  const rssRows: SelftestRssRow[] = [
    { pid: 11, parent: 1, start: '100', bytes: 16384 },
    { pid: 22, parent: 11, start: '200', bytes: 1073741824 },
    { pid: 33, parent: 22, start: '300', bytes: 8192 },
    { pid: 44, parent: 1, start: '400', bytes: 1073741824 },
  ];
  const holders = new Map<number, string>([[11, '100']]);
  const held = selftestFamilyRss(rssRows, holders);
  const parentOnly = rssRows[0].bytes;
  say('TY24_THE_PEAK_SAMPLER_INCLUDES_CHILDREN_AND_EXCLUDES_UNRELATED_HOLDERS', held === 1073766400 && parentOnly < 1073741824, `family ${held} B, planted parent-only ${parentOnly} B; the unrelated GiB is excluded`, 'issue #677: the child holds the allocation; parent-only accounting cannot establish the memory bar');
  const released = selftestFamilyRss([rssRows[0]], holders);
  const peakHeld = Math.max(held, released);
  say('TY25_THE_PEAK_SURVIVES_RELEASE_AND_REUSED_PIDS_DO_NOT_REVIVE_HOLDERS', peakHeld === held && released === 16384 && selftestFamilyRss([{ ...rssRows[0], start: 'replacement', bytes: 1073741824 }], holders) === 0, `held peak ${peakHeld} B, released current ${released} B; a different birth identity is excluded`, 'a peak is not the final current RSS and a reused PID is not its former allocation holder');
  const peakLines: string[] = [];
  const finishUnavailable = selftestPeakFinish(() => 'family RSS unavailable', (line) => { peakLines.push(line); });
  finishUnavailable();
  finishUnavailable();
  say('TY26_THE_UNAVAILABLE_FAMILY_PEAK_FINISHES_ONCE_AND_KEEPS_THE_OWN_PROCESS_PEAK', peakLines.length === 1 && peakLines[0].includes('self_max_rss_kib=') && peakLines[0].includes('family RSS unavailable'), `explicit finish plus exit finish writes ${peakLines.length} line(s); own-process field present: ${peakLines[0]?.includes('self_max_rss_kib=')}`, 'the fallback must be idempotent too; a platform without proc still keeps the own-process kernel maximum when its runtime supports it');
  runCheckRowSchemaChecks(say);
  runCheckRowGuardChecks(import.meta.dir, say);
  const motionPredicates1092 = [false, true].flatMap(root => ['read', 'skip'].flatMap(status => [0, 1].flatMap(banded => [0, 1].map(opens => ({ root, status, banded, opens })))));
  say('TY830_MOTION_ROW_FINDINGS_SHARE_THE_EXISTING_WARNING_AND_ROOT_FAILURE_PREDICATES',
    motionPredicates1092.every(r => motionSeamFinding(r.root, r.status, r.banded, r.opens) === (r.root ? r.status === 'read' && r.banded > 0 && r.opens > 0 : r.opens > 0)),
    `${motionPredicates1092.length} combinations; non-root skip/open warns, root read/unbanded/open is not a finding`,
    'only the row labels change; the existing warning count and root failure logic stay in place');
  const rowType1092 = checkRowTypeInventory(import.meta.dir);
  const unregisteredRowType = (path: string): string => `${path}: object-array type has no registered family`;
  const rowTypePlant1092 = checkRowTypeInventory(import.meta.dir, '\nexport interface CheckFigures { planted_rows: Array<{ measured: number }>; planted_objects: object[]; planted_unknown: unknown; planted_loop_seam: { series: Array<{ warmup: number }> } }\n');
  say('TY831_SERIALIZED_OBJECT_ARRAY_TYPES_REQUIRE_REGISTERED_PATHS',
    rowType1092.arrays.includes(CORE_LOOP_SEAM_SERIES_PATH) && rowType1092.faults.length === 0 &&
    ['planted_rows', 'planted_objects', 'planted_loop_seam.series'].every(path => rowTypePlant1092.faults.includes(unregisteredRowType(path))) &&
    rowTypePlant1092.faults.includes('planted_unknown: unknown output type has no documented schema exclusion'),
    `${rowType1092.arrays.length} declared object-array paths including Core's ${CORE_LOOP_SEAM_SERIES_PATH}; ${rowType1092.unknown.length} explicit open-type exclusions; ${rowType1092.faults.join('; ') || 'record-array, object-array, lookalike and unknown-type plants refused'}`,
    'type coverage is independent of whether a fixture emits a row. Core owns the exact loop seam series path. Open legacy figure dictionaries remain guarded recursively at serialization.');
  const rowDoc1089 = readFileSync(join(import.meta.dir, 'docs/AUTHORING.md'), 'utf8');
  const rowDocFaults1089 = rowTableFaults(import.meta.dir, rowDoc1089);
  const rowDocPlant1089 = rowDoc1089.replace('<!-- check-row-table:begin -->', '<!-- removed row table -->');
  say('TY823_CHECK_ROW_TABLE_IS_DERIVED_FROM_PRODUCERS', rowDocFaults1089.length === 0 && rowTableFaults(import.meta.dir, rowDocPlant1089).length > 0,
    rowDocFaults1089.join('; ') || 'producer calls match; planted missing table caught', 'the table records the scope, finding predicate, subjects and source locations of every producing call');
  runClothTargetsChecks(ROOT, say);
  runVerifyNovaChecks(ROOT, (name, ok, detail) => say(name, ok, detail, 'issue #1327: verify:nova sets RIG_PARTS_VALIDATION_HEAD from a clean HEAD, refuses missing/dirty/invalid inputs, and maps inner exit codes'));

  return bad();
}

// ---------------------------------------------------------------------------
// the aliases: one gated tree, published under every name (AL01–AL09)
// ---------------------------------------------------------------------------

interface AliasStep {
  name?: string;
  if?: string;
  run?: string;
}

/**
 * What is wrong with how `release.yml` publishes and confirms the aliases, and with how RELEASING.md says to confirm
 * them, as one sentence per fault; empty when each name in `ALIASES` is packed by exactly one step, after a gated
 * `npm publish` in the same job and under the same condition, which publishes the path it printed, and every
 * `bun run smoke` call confirms every alias. rig-c's `CUR122`, ported, and widened to two aliases (#222).
 */
function aliasWorkflowFaults(yml: string, doc: string, packageName: string): string[] {
  const faults: string[] = [];
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const lines = (step: AliasStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
  const packers: Array<{ job: string; at: number; step: AliasStep }> = [];
  const publishers: Array<{ job: string; at: number; step: AliasStep }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      if (lines(step).some((line) => line.includes('scripts/alias_tarball.ts pack'))) packers.push({ job, at, step });
      if (lines(step).some((line) => /^npm publish(\s|$)/.test(line))) publishers.push({ job, at, step });
    });
  }
  const packed: string[] = [];
  for (const packer of packers) {
    const packLine = lines(packer.step).find((line) => line.includes('scripts/alias_tarball.ts pack')) ?? '';
    const named = /--name\s+"?([^"\s]+)"?/.exec(packLine)?.[1] ?? null;
    if (named === null || !ALIASES.includes(named)) faults.push(`release.yml: an alias is packed as ${JSON.stringify(named)}, and scripts/alias_tarball.ts names the aliases ${ALIASES.join(', ')}`);
    else packed.push(named);
    const variable = /^([A-Za-z_][A-Za-z_\d]*)="\$\(bun scripts\/alias_tarball\.ts pack\b/.exec(packLine)?.[1] ?? null;
    const publishesIt = variable !== null && lines(packer.step).some((line) => line.startsWith(`npm publish "$${variable}"`));
    if (!publishesIt) faults.push('release.yml: the step that packs the alias does not `npm publish` the path it printed, so what is published is not what was compared');
    const gated = publishers.filter((p) => p.job === packer.job && p.at < packer.at);
    if (gated.length === 0) faults.push(`release.yml: no \`npm publish\` from the checkout runs before the alias in job "${packer.job}", so the alias goes out ahead of — or without — the gated publish`);
    else if (gated.some((p) => p.step.if !== packer.step.if)) {
      faults.push(`release.yml: the alias step "${packer.step.name ?? '(unnamed)'}" runs under ${JSON.stringify(packer.step.if ?? null)} and the gated publish under ${JSON.stringify(gated[0].step.if ?? null)}, so one can run where the other does not`);
    }
  }
  for (const alias of ALIASES) {
    const steps = packed.filter((name) => name === alias).length;
    if (steps !== 1) faults.push(`release.yml: ${steps} step(s) pack the alias ${alias} with scripts/alias_tarball.ts, where one does`);
  }
  const smokeCalls: Array<{ job: string; at: number; step: AliasStep; call: string }> = [];
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    (body.steps ?? []).forEach((step, at) => {
      for (const call of lines(step).filter((line) => line.startsWith('bun run smoke'))) smokeCalls.push({ job, at, step, call });
    });
  }
  const firstGated = publishers.find((p) => p.job === 'publish' && !lines(p.step).some((l) => l.includes('scripts/alias_tarball.ts pack')));
  const prePublishGates = smokeCalls.filter((c) => !c.call.includes('--source registry'));
  const registryConfirmations = smokeCalls.filter((c) => c.call.includes('--source registry'));
  if (prePublishGates.length !== 1) {
    faults.push(`release.yml: ${prePublishGates.length} pre-publish \`bun run smoke\` gate step(s) without \`--source registry\`, where 1 (\`bun run smoke -- --case clean\` before \`Publish to npm\`) is required`);
  } else {
    const pre = prePublishGates[0];
    if (pre.job !== 'publish' || pre.call !== 'bun run smoke -- --case clean' || firstGated === undefined || pre.at >= firstGated.at || pre.step.if !== firstGated.step.if) {
      faults.push(`release.yml: the pre-publish smoke gate \`${pre.call}\` in job "${pre.job}" at step ${pre.at + 1} must be \`bun run smoke -- --case clean\` before "Publish to npm" in job "publish" under the same condition`);
    }
  }
  if (registryConfirmations.length === 0) faults.push('release.yml calls no `bun run smoke -- --source registry`, so nothing confirms any name');
  for (const { call } of registryConfirmations) {
    const argv = call.split(/\s+/);
    const given = argv.flatMap((word, i) => (word === '--alias' ? [argv[i + 1] ?? '(nothing)'] : []));
    if ([...given].sort().join() !== [...ALIASES].sort().join()) {
      faults.push(`release.yml: \`${call}\` confirms ${given.length === 0 ? 'no alias' : `the alias(es) ${given.join(', ')}`}, and the aliases published are ${ALIASES.join(', ')}`);
    }
  }
  for (const name of [packageName, ...ALIASES]) {
    if (!doc.includes(`npm view ${name} version`)) faults.push(`RELEASING.md carries no \`npm view ${name} version\`, so the cut's own confirmation of that name is stated nowhere`);
  }
  faults.push(...releaseGraphFaults(wf as ReleaseWorkflow));
  return faults;
}

/** The one clause that picks a publish's dist-tag: `rc` exactly when the version in package.json holds a hyphen. */
const PRERELEASE_TAG_CASE = `case "$(node -p "require('./package.json').version")" in *-*) tag="--tag rc";; esac`;

/**
 * What is wrong with how `release.yml` keeps a prerelease off `latest`, one sentence per fault; empty when there are
 * two `npm publish` steps or more and each one sets `tag=""`, then runs `PRERELEASE_TAG_CASE`, then publishes with
 * `$tag` as its last word and no other `--tag`. A stable version then passes no tag, as before the clause existed.
 */
function prereleaseTagFaults(yml: string): string[] {
  let wf: { jobs?: Record<string, { steps?: AliasStep[] }> };
  try {
    wf = Bun.YAML.parse(yml) as { jobs?: Record<string, { steps?: AliasStep[] }> };
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  let publishes = 0;
  for (const body of Object.values(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      const lines = (step.run ?? '').split('\n').map((line) => line.trim());
      const at = lines.findIndex((line) => /^npm publish(\s|$)/.test(line));
      if (at === -1) continue;
      publishes++;
      const name = step.name ?? '(unnamed step)';
      const reset = lines.indexOf('tag=""');
      const clause = lines.indexOf(PRERELEASE_TAG_CASE);
      if (clause === -1 || clause > at) faults.push(`release.yml "${name}": no \`${PRERELEASE_TAG_CASE}\` before its \`npm publish\`, so a prerelease would go out on latest`);
      else if (reset === -1 || reset > clause) faults.push(`release.yml "${name}": \`tag=""\` is not set before the clause, so a stable version's tag is not empty`);
      const words = lines[at].split(/\s+/);
      if (words[words.length - 1] !== '$tag') faults.push(`release.yml "${name}": \`${lines[at]}\` does not end with $tag, so the clause's tag never reaches npm`);
      if (words.includes('--tag')) faults.push(`release.yml "${name}": \`${lines[at]}\` names a --tag of its own, so the tag does not follow the version`);
    }
  }
  if (publishes < 1 + ALIASES.length) faults.push(`release.yml: ${publishes} \`npm publish\` step(s), where the gated publish and the ${ALIASES.length} aliases are ${1 + ALIASES.length}`);
  return faults;
}

/** One file's bytes inside a tarball, read with tar rather than with the comparison under test. */
function tarMember(tgz: string, path: string): Buffer | null {
  const r = spawnSync('tar', ['-xzOf', `./${basename(tgz)}`, path], { cwd: dirname(tgz), maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** The regular files a tarball lists, by `tar -tzf`, independent of the comparison's own directory walk. */
function tarFileCount(tgz: string): number {
  const r = spawnSync('tar', ['-tzf', `./${basename(tgz)}`], { cwd: dirname(tgz), encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '' && !l.endsWith('/')).length : -1;
}

/** A copy of `tgz` repacked after `edit` ran on its extraction (`<dir>/package/...`), written into `out`. */
function editedTarball(tgz: string, out: string, edit: (pkgDir: string) => void): string {
  const dir = mkdtempSync(join(out, 'edit-'));
  const fd = fs.openSync(tgz, process.platform === 'win32' ? 'r' : fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`tar -xzf ${tgz} could not read its archive: archive is not a regular file`);
    const unpacked = spawnSync('tar', ['-xzf', '-'], { cwd: dir, stdio: [fd, 'pipe', 'pipe'] });
    if (unpacked.status !== 0) throw new Error(`tar -xzf ${tgz} exited ${unpacked.status}`);
  } finally {
    fs.closeSync(fd);
  }
  edit(join(dir, 'package'));
  return packInto(join(dir, 'package'), mkdtempSync(join(out, 'packed-')));
}

function runAliasControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;

  // AL01 — release.yml publishes each alias it confirms, after the gate, from the tarball it compared.
  const [firstAlias, lastAlias] = [ALIASES[0], ALIASES[ALIASES.length - 1]];
  const confirmed = ALIASES.map((name) => ` --alias ${name}`).join('');
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = aliasWorkflowFaults(yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasStepAt = yml.indexOf('      - name: Publish the alias');
  const aliasStep = aliasStepAt === -1 ? '' : yml.slice(aliasStepAt, yml.indexOf('\n\n', aliasStepAt) + 2);
  const preGateAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const preGateStep = preGateAt === -1 ? '' : yml.slice(preGateAt, yml.indexOf('\n\n', preGateAt) + 2);
  const gatedStep = '      - name: Publish to npm\n';
  const condition = "    if: ${{ needs.target.outputs.publish == 'true' }}\n";
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; quiet?: boolean }> = [
    { what: `the release run stops confirming ${lastAlias}`, yml: edit(yml, `"$version" --wait 15 --case clean${confirmed}`, `"$version" --wait 15 --case clean${confirmed.replace(` --alias ${lastAlias}`, '')}`) },
    { what: `the re-run stops confirming ${firstAlias}`, yml: edit(yml, `"$VERSION" --wait 15 --case clean${confirmed}`, `"$VERSION" --wait 15 --case clean${confirmed.replace(` --alias ${firstAlias}`, '')}`) },
    { what: `${lastAlias} is packed under another name`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${lastAlias}-other `) },
    { what: `${firstAlias} is packed twice and ${lastAlias} not at all`, yml: edit(yml, `pack --name ${lastAlias} `, `pack --name ${firstAlias} `) },
    { what: 'the alias step is dropped', yml: aliasStep === '' ? null : edit(yml, aliasStep, '') },
    { what: 'the alias is published ahead of the gated publish', yml: aliasStep === '' ? null : edit(yml.replace(aliasStep, ''), gatedStep, `${aliasStep}${gatedStep}`) },
    { what: 'the alias step publishes the checkout instead of the tarball', yml: edit(yml, 'npm publish "$alias_tgz" --provenance', 'npm publish --provenance') },
    { what: 'the publish job loses the release condition', yml: edit(yml, condition, '') },
    { what: 'the pre-publish smoke gate step is dropped', yml: preGateStep === '' ? null : edit(yml, preGateStep, '') },
    { what: 'the pre-publish smoke gate is moved after Publish to npm', yml: preGateStep === '' ? null : edit(yml.replace(preGateStep, ''), aliasStep, `${preGateStep}${aliasStep}`) },
    { what: `RELEASING.md stops confirming ${firstAlias}`, yml, doc: edit(doc, `npm view ${firstAlias} version`, `npm view ${firstAlias} dist-tags`) },
    { what: 'an alias step is renamed', yml: edit(yml, `name: Publish the alias ${lastAlias}`, 'name: Another name'), quiet: true },
  ];
  const probes: string[] = [];
  const cases: string[] = [];
  for (const plant of plants) {
    const plantedDoc = plant.doc === undefined ? doc : plant.doc;
    if (plant.yml === null || plantedDoc === null) {
      probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
      continue;
    }
    const raised = aliasWorkflowFaults(plant.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    if (plant.quiet === true) {
      if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
      cases.push(`${plant.what} -> quiet`);
      continue;
    }
    if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
    cases.push(`${plant.what} -> ${raised.length}: ${raised[0]?.slice(0, 160) ?? 'no fault'}`);
  }
  say(
    'AL01_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS',
    standing.length === 0 && probes.length === 0,
    `${standing.length === 0 ? `release.yml packs each of ${ALIASES.join(' and ')} — the names scripts/alias_tarball.ts holds — in a step of its own after the gated \`npm publish\` in the same job, under the same condition, and publishes the tarball it printed; every \`bun run smoke\` call confirms both; RELEASING.md carries \`npm view\` for ${[packageName, ...ALIASES].join(', ')}` : standing.join('; ')}` +
      `${probes.length === 0 ? '' : `; ${probes.join('; ')}`} — over ${plants.length} plant(s): ${cases.join('; ')}`,
    "an alias named in three places drifts in the one nobody reads, and an alias published ahead of the gate or from another tree than the one compared is the same files only by luck (rig-c's CUR122, rigc#1258); with two aliases (#222), one dropped from a step or a confirmation is the same drift",
  );

  // AL02–AL05 read tarballs packed from this tree into a temporary directory; the checkout is held untouched.
  const work = temp('alias');
  const rootBefore = readdirSync(ROOT).sort().join('\n');
  const manifestBefore = readFileSync(join(ROOT, 'package.json'));
  // The control a refusal from the script is reported under, so a pack that cannot be made is a named FAIL, not a crash.
  let pending = 'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED';
  try {
    const primary = packInto(ROOT, join(work, 'package'));
    const listed = tarFileCount(primary);
    // Every alias packed from the package tarball, as the release steps do; the first also straight from the tree.
    const packs = ALIASES.map((name) => {
      const pack = packAlias(name, join(work, `alias-${name}`), primary);
      const manifest = tarMember(pack.tgz, ALIAS_MANIFEST);
      return { name, pack, declared: manifest === null ? null : (JSON.parse(manifest.toString('utf8')) as { name?: string }).name };
    });
    const made = packs[0].pack;
    const reread = packAlias(ALIASES[0], join(work, 'alias-from-tree'));
    const untouched = readdirSync(ROOT).sort().join('\n') === rootBefore && readFileSync(join(ROOT, 'package.json')).equals(manifestBefore);
    say(
      'AL02_THIS_TREE_PACKED_UNDER_THE_ALIAS_CARRIES_THE_SAME_FILES_AND_THE_CHECKOUT_IS_NOT_TOUCHED',
      packs.every(
        ({ name, pack, declared }) =>
          pack.comparison.faults.length === 0 && pack.comparison.name === packageName && pack.comparison.alias === name && declared === name && pack.comparison.files === listed,
      ) &&
        reread.comparison.faults.length === 0 &&
        listed > 0 &&
        reread.comparison.files === listed &&
        untouched,
      `${packageName} packed from this tree and repacked as ${packs
        .map(({ declared, pack }) => `${declared ?? '(no manifest)'}: ${pack.comparison.faults.length === 0 ? `no difference but the name line over ${pack.comparison.files} file(s)` : pack.comparison.faults.join('; ')}`)
        .join(' | ')}; \`tar -tzf\` lists ${listed}; ` +
        `${ALIASES[0]} packed again from the tree with no --tarball: ${reread.comparison.faults.length === 0 ? `${reread.comparison.files} file(s), no difference` : reread.comparison.faults.join('; ')}; the checkout's entries and package.json ${untouched ? 'unchanged' : 'CHANGED'}`,
      "the positive control the planted ones below stand beside: the alias is this tree's own pack with one line changed, and making it writes nothing where the gate and the confirmation read",
    );

    pending = 'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET';
    // AL03 — one byte appended to one file of the alias is named by its path, both sizes and where they part.
    const readme = readFileSync(join(ROOT, 'README.md')).length;
    const oneByte = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'README.md'), Buffer.concat([readFileSync(join(pkg, 'README.md')), Buffer.from('x')])));
    const byteReading = compareTarballs(primary, oneByte);
    const wantByte = `package/README.md differs: ${readme} byte(s) in ${packageName}'s tarball and ${readme + 1} in ${ALIASES[0]}'s, first parting at byte ${readme}`;
    say(
      'AL03_ONE_BYTE_APPENDED_TO_ONE_FILE_OF_THE_ALIAS_IS_NAMED_BY_PATH_SIZES_AND_OFFSET',
      byteReading.faults.length === 1 && byteReading.faults[0] === wantByte && made.comparison.faults.length === 0,
      `planted: one byte appended to package/README.md of the alias -> ${byteReading.faults.length} fault(s): ${byteReading.faults.join('; ') || 'none'} (by hand: the README is ${readme} byte(s) in this tree, so "${wantByte}"); the unplanted pair: ${made.comparison.faults.length} fault(s)`,
      'the two tarballs cannot share a hash, so the promise is the unpacked content; a difference the size of one byte is the smallest it has to see, and it has to say where',
    );

    pending = 'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED';
    // AL04 — a file added, a file removed, the name left as it was, and a manifest edited beyond its name line.
    const extra = editedTarball(made.tgz, work, (pkg) => writeFileSync(join(pkg, 'src', 'planted_extra.ts'), 'export {};\n'));
    const missing = editedTarball(made.tgz, work, (pkg) => rmSync(join(pkg, 'NOTICE.md')));
    const versioned = editedTarball(made.tgz, work, (pkg) => {
      const m = join(pkg, 'package.json');
      writeFileSync(m, readFileSync(m, 'utf8').replace(/^(\s*"version"\s*:\s*")[^"]*(")/m, '$19.9.9$2'));
    });
    const readings: Array<[string, string[], string]> = [
      ['a file added to the alias', compareTarballs(primary, extra).faults, `package/src/planted_extra.ts is in ${ALIASES[0]}'s tarball and not in ${packageName}'s`],
      ['a file removed from the alias', compareTarballs(primary, missing).faults, `package/NOTICE.md is in ${packageName}'s tarball and not in ${ALIASES[0]}'s`],
      ['the package compared with itself', compareTarballs(primary, primary).faults, `${ALIAS_MANIFEST} names the alias ${JSON.stringify(packageName)}, the package's own name, so the second tarball is not under another name`],
      ['the alias version edited', compareTarballs(primary, versioned).faults, `${ALIAS_MANIFEST} differs beyond its name line`],
    ];
    const misread = readings.filter(([, faults, want]) => faults.length !== 1 || !faults[0].startsWith(want));
    say(
      'AL04_A_FILE_ADDED_OR_REMOVED_A_NAME_UNCHANGED_AND_A_MANIFEST_EDITED_BEYOND_ITS_NAME_ARE_EACH_NAMED',
      misread.length === 0,
      readings.map(([what, faults]) => `${what} -> ${faults.length} fault(s): ${faults.join(' | ').slice(0, 220) || 'none'}`).join('; ') +
        (misread.length === 0 ? '' : `; not read as required: ${misread.map(([what, , want]) => `${what} (one fault starting "${want}")`).join('; ')}`),
      'the one permitted difference is the name line; every other way two tarballs can part has to be named by the path it parts at, or the alias carries different files and the confirmation says it does not',
    );

    pending = 'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM';
    // AL05 — the script's command line: exit 0 on the pair, 1 on the planted one, 2 on a call that measures nothing;
    // the smoke's --alias refused where it would confirm nothing, before any network.
    const cli = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'alias_tarball.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const smoke = (args: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'scripts', 'install_smoke.ts'), ...args], { cwd: work, encoding: 'utf8' });
      return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const same = cli(['compare', primary, made.tgz]);
    const differs = cli(['compare', primary, oneByte]);
    const absent = cli(['compare', primary, join(work, 'no-such.tgz')]);
    const ownName = cli(['pack', '--name', packageName, '--out', join(work, 'own'), '--tarball', primary]);
    const twoNames = renamed(`{\n  "name": "${packageName}",\n  "x": {\n    "name": "${packageName}"\n  }\n}\n`, packageName, ALIASES[0]);
    const noName = renamed('{\n  "version": "1.0.0"\n}\n', packageName, ALIASES[0]);
    // `--case` names no case and `--wait 0` asks once, so a smoke that lost a refusal ends in seconds rather than a battery.
    const tree = smoke(['--case', 'no-such-case', '--alias', ALIASES[0]]);
    const self = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', packageName]);
    const bare = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias']);
    const twice = smoke(['--case', 'no-such-case', '--wait', '0', '--source', 'registry', '--alias', ALIASES[0], '--alias', ALIASES[0]]);
    const barePlay = smoke(['--case', 'no-such-case', '--play-version']);
    const twicePlay = smoke(['--case', 'no-such-case', '--play-version', '1.17.0', '--play-version', 'latest']);
    const help = smoke(['--help']);
    const cliOk =
      same.status === 0 &&
      same.out.includes('PASS  ALIAS_SAME_CONTENT') &&
      differs.status === 1 &&
      differs.out.includes('package/README.md differs') &&
      absent.status === 2 &&
      ownName.status === 2 &&
      ownName.out.includes("is the package's own name") &&
      twoNames === null &&
      noName === null;
    const refusal = 'FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES';
    const retryLines: string[] = [];
    const retryNaps: number[] = [];
    let packCalls = 0;
    const retryReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, DEFAULT_ALIAS_WAIT_MINUTES, '1.60.2', 'by-hand', {
      run: (_cmd, args) => {
        if (args[0] === 'view') return { status: 0, out: '1.60.2\n' };
        packCalls += 1;
        if (packCalls === 1) return { status: 1, out: 'npm error code ETARGET\n' };
        const dest = args[args.indexOf('--pack-destination') + 1];
        copyFileSync(made.tgz, join(dest, 'alias.tgz'));
        return { status: 0, out: '' };
      },
      sleep: (ms) => retryNaps.push(ms),
      log: (line) => retryLines.push(line),
    });
    const lateLines: string[] = [];
    const lateReading = confirmAlias(`${packageName}@1.60.2`, primary, `${ALIASES[0]}@1.60.2`, 0, '1.60.2', 'by-hand', {
      run: () => ({ status: 1, out: 'npm error code E404\n' }),
      sleep: () => {},
      log: (line) => lateLines.push(line),
    });
    const waitOk =
      DEFAULT_ALIAS_WAIT_MINUTES === 15 &&
      EXIT_NOT_SERVED === 3 &&
      EXIT_ALIAS_WAIT === 4 &&
      retryReading === 'same' &&
      retryNaps.join(',') === '5000' &&
      retryLines.some((l) => l.includes(`waiting up to 15 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      retryLines.some((l) => l.includes('packument served on attempt 1') && l.includes('tarball not served yet') && l.includes('into its 15 min wait')) &&
      retryLines.some((l) => l.includes(`PASS  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${ALIASES[0]}@1.60.2`)) &&
      lateReading === 'late' &&
      lateLines.some((l) => l.includes(`waiting up to 0 min for the registry to serve ${ALIASES[0]}@1.60.2 (packument and tarball)`)) &&
      lateLines.some((l) => l.includes(`WAIT  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry did not serve ${ALIASES[0]}@1.60.2 within its 0 min wait`) && l.includes(`${packageName}@1.60.2 installed and passed, and the alias is still waiting on the registry`)) &&
      !lateLines.some((l) => l.includes(refusal)) &&
      doc.includes('40021159671') &&
      doc.includes('2m 26s') &&
      doc.includes('| `4` |');
    const smokeOk =
      tree.status === 1 &&
      tree.out.includes(refusal) &&
      tree.out.includes('is for `--source registry`') &&
      self.status === 1 &&
      self.out.includes('is the name this tree publishes') &&
      bare.status === 1 &&
      bare.out.includes('needs the other name') &&
      twice.status === 1 &&
      twice.out.includes('is given twice') &&
      barePlay.status === 1 &&
      barePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version needs a version or dist-tag') &&
      twicePlay.status === 1 &&
      twicePlay.out.includes('FAIL  SMOKE_PLAY_LOADS_THE_BUILD: --play-version is given twice') &&
      help.status === 0 &&
      help.out.includes('--alias <name>') &&
      help.out.includes('--play-version <ver>') &&
      help.out.includes('4  the main package installed and passed') &&
      ![tree, self, bare, twice, barePlay, twicePlay].some((r) => r.out.includes('install smoke —')) &&
      waitOk;
    say(
      'AL05_THE_COMPARE_EXITS_0_1_2_AND_THE_SMOKE_REFUSES_AN_ALIAS_IT_COULD_NOT_CONFIRM',
      cliOk && smokeOk,
      `compare: the pair ${same.status}, the one-byte plant ${differs.status}, an absent tarball ${absent.status}; pack under the package's own name ${ownName.status}; a manifest with two name lines and one with none -> ${twoNames === null ? 'refused' : 'rewritten'}, ${noName === null ? 'refused' : 'rewritten'} (0, 1, 2, 2, refused, refused required); ` +
        `smoke: --alias on a tree source ${tree.status}, a second --alias naming the package itself ${self.status}, a second --alias with no name ${bare.status}, the same --alias twice ${twice.status} (1, 1, 1, 1 required, each before the run's header line), --help ${help.status} and ${help.out.includes('--alias <name>') ? 'lists' : 'does NOT list'} --alias; ` +
        `alias wait: ${DEFAULT_ALIAS_WAIT_MINUTES} min per alias, packument-first tarball retry -> ${retryReading} after ${retryNaps.length} sleep(s), unserved alias after main passed -> ${lateReading} (WAIT, exit ${EXIT_ALIAS_WAIT} vs main exit ${EXIT_NOT_SERVED})`,
      'a confirmation given a flag it cannot use would print a reading nobody took; the refusal has to come before the registry is asked anything, and an alias whose tarball lags its packument or is still arriving after the main package passed is retried within its own 15 min wait and reported as WAIT (exit 4), never as a broken cut',
    );
  } catch (error) {
    if (!(error instanceof AliasTarballError)) throw error;
    say(pending, false, `scripts/alias_tarball.ts refused: ${error.message.slice(0, 600)}`, 'the pack or the extraction this control reads could not be made, so it measured nothing');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // AL06 — the alias spellings TY12 admits, and only those.
  const forms: Array<[string, number]> = [
    [`Publish the alias ${FORMER_PACKAGE_NAME}`, 0],
    [`and the alias \`${FORMER_PACKAGE_NAME}\`, the name`, 0],
    [`bun scripts/alias_tarball.ts pack --name ${FORMER_PACKAGE_NAME} --out x`, 0],
    [`bun run smoke -- --case clean --alias ${FORMER_PACKAGE_NAME}`, 0],
    [`npm view ${FORMER_PACKAGE_NAME} version`, 0],
    [`npm install -g ${FORMER_PACKAGE_NAME}`, 1],
    [`npm view ${FORMER_PACKAGE_NAME} dist-tags`, 1],
    [`--alias ${FORMER_PACKAGE_NAME}-other`, 1],
    [`the ${FORMER_PACKAGE_NAME} alias`, 1],
  ];
  const read = forms.map(([line, want]) => [line, want, formerNameLines('plant.md', line).length] as const);
  const wrong = read.filter(([, want, got]) => want !== got);
  say(
    'AL06_THE_ALIAS_IS_SPELLED_ONLY_WHERE_IT_IS_NAMED_AS_THE_ALIAS',
    ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() && wrong.length === 0,
    `ALIASES ${ALIASES.join(', ')} ${ALIASES.join() === [COMMAND_NAME, FORMER_PACKAGE_NAME].join() ? 'are' : 'are NOT'} the command's name and the first former name; ${read.map(([line, want, got]) => `"${line}" -> ${got} hit(s) (${want} required)`).join('; ')}`,
    'the former name stays published as the alias, which is permanent rather than a transition; TY12 admits it introduced as the alias, in the pack and confirmation flags and in the registry confirmation, so an install line or a command naming it still goes red',
  );

  // AL07 — a prerelease goes out under the `rc` dist-tag on both publishes, and a stable version under none.
  const tagFaults = prereleaseTagFaults(yml);
  const gatedLine = 'npm publish "$x" --provenance --access public $tag';
  const clauseLine = `          ${PRERELEASE_TAG_CASE}\n`;
  const firstClause = yml.indexOf(clauseLine);
  const lastClause = yml.lastIndexOf(clauseLine);
  const cut = (at: number): string | null => (at === -1 ? null : yml.slice(0, at) + yml.slice(at + clauseLine.length));
  const tagPlants: Array<{ what: string; yml: string | null; want: string }> = [
    { what: 'the gated publish drops $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public'), want: 'does not end with $tag' },
    { what: "the alias's clause removed", yml: firstClause === lastClause ? null : cut(lastClause), want: 'Publish the alias' },
    { what: 'the clause matches rc instead of a hyphen', yml: edit(yml, 'in *-*) tag="--tag rc"', 'in *rc*) tag="--tag rc"'), want: 'a prerelease would go out on latest' },
    { what: 'the gated publish always tags rc', yml: yml.includes(`          tag=""\n${clauseLine}`) ? yml.replace(`          tag=""\n${clauseLine}`, '          tag="--tag rc"\n') : null, want: '"Publish to npm": no `case' },
    { what: 'a hard --tag next beside $tag', yml: edit(yml, gatedLine, 'npm publish "$x" --provenance --access public --tag next $tag'), want: 'names a --tag of its own' },
  ];
  const tagCases = tagPlants.map((p) => {
    if (p.yml === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = prereleaseTagFaults(p.yml).filter((f) => !tagFaults.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  const releasingSays = doc.includes('prereleases go out under the `rc` dist-tag');
  say(
    'AL07_BOTH_PUBLISHES_TAG_A_HYPHENATED_VERSION_RC_AND_A_STABLE_ONE_NOT_AT_ALL',
    tagFaults.length === 0 && tagCases.every((c) => c.ok) && releasingSays,
    `${tagFaults.length === 0 ? `every \`npm publish\` in release.yml sets tag="" and runs \`${PRERELEASE_TAG_CASE}\` before publishing with $tag last` : tagFaults.join('; ')}; RELEASING.md ${releasingSays ? 'says' : 'does NOT say'} prereleases go out under rc` +
      ` — planted: ${tagCases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'a 0.16.0 user\'s plain install must not receive a release candidate: npm puts an untagged publish on latest (npm 12 refuses a prerelease without --tag; npm 10 publishes it there), so both names take rc exactly when the version holds a hyphen, and a stable cut passes no tag and publishes as it always did',
  );
}

/** The refusals the unified tag/dispatch resolve step names, each as `::error::<CODE>:` (#555, #1262). */
const REPUBLISH_REFUSALS = [
  'RELEASE_DISPATCH_INPUT',
  'RELEASE_TAG_FORM',
  'RELEASE_ALREADY_PUBLISHED',
  'RELEASE_TAG_BELOW_LATEST',
  'RELEASE_REGISTRY_QUERY',
  'RELEASE_DISPATCH_REF',
  'RELEASE_TAG_UNRESOLVED',
  'PROVENANCE_SHA_MISMATCH',
  'RELEASE_TAG_NOT_ON_MAIN',
  'RELEASE_PACKAGE_VERSION',
] as const;

/** The publication job consumes the resolver job's explicit decision. */
const PUBLISH_CONDITION = "${{ needs.target.outputs.publish == 'true' }}";

/** The line RELEASING.md carries for what a failure after the tag leaves, and the two ways out of it (#555, #1262). */
const UNPUBLISHED_CUT_LINE = 'a failure after the tag is pushed leaves a version unpublished; the next cut carries it, or the tag is republished by dispatch';

interface ReleaseStep extends AliasStep {
  id?: string;
  'continue-on-error'?: boolean | string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface ReleaseWorkflow {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean; type?: string }> };
  };
  jobs?: Record<string, { if?: string; needs?: string | string[]; outputs?: Record<string, string>; steps?: ReleaseStep[] }>;
}

/** The split keeps the resolver decision, checkout and reader on one explicit publish path. */
function releaseGraphFaults(wf: ReleaseWorkflow): string[] {
  const faults: string[] = [];
  const target = wf.jobs?.target;
  const publish = wf.jobs?.publish;
  if (target === undefined) faults.push('release.yml has no target job');
  if (publish === undefined) return [...faults, 'release.yml has no publish job'];
  const needs = typeof publish.needs === 'string' ? [publish.needs] : publish.needs ?? [];
  if (!needs.includes('target')) faults.push('release.yml: publish job does not need target');
  if (publish.if !== PUBLISH_CONDITION) faults.push(`release.yml: publish job runs under ${JSON.stringify(publish.if ?? null)}, required ${PUBLISH_CONDITION}`);
  for (const name of ['publish', 'tag', 'sha', 'canonical', 'rig_parts', 'spine_parts']) {
    if (target?.outputs?.[name] !== `\${{ steps.target.outputs.${name} }}`) faults.push(`release.yml: target job output ${name} does not expose steps.target.outputs.${name}`);
  }
  const steps = publish.steps ?? [];
  for (const step of steps) {
    const label = step.name ?? step.uses ?? step.id ?? '(unnamed)';
    if (step.if !== undefined) faults.push(`release.yml: "${label}" runs under ${JSON.stringify(step.if)}, required an unconditional step inside the publish job`);
    const text = JSON.stringify(step);
    if (text.includes('steps.target.outputs.')) faults.push(`release.yml: "${label}" reads steps.target.outputs across the job boundary`);
    if (text.includes('steps.release.outputs.')) faults.push(`release.yml: "${label}" reads steps.release.outputs, which a dispatch never sets`);
    if ((step.uses ?? '').startsWith('actions/checkout@') && step.with?.ref !== '${{ needs.target.outputs.sha || needs.target.outputs.tag }}') faults.push(`release.yml: publish checkout takes ${JSON.stringify(step.with?.ref ?? null)}, not the resolved tag or verified SHA`);
  }
  const proofAt = steps.findIndex((step) => step.id === 'reuse');
  const proof = steps[proofAt];
  if (proof === undefined || !/^rig-c\/core\/\.github\/actions\/tree-verdict@[0-9a-f]{40}$/.test(proof.uses ?? '') || proof.if !== undefined || proof['continue-on-error'] !== undefined || proof.with?.purpose !== 'publish' || proof.with?.declaration !== 'scripts/tree-verdict.json') faults.push('release.yml: publication reader has no unconditional pinned publish proof');
  const readerAt = steps.findIndex((step) => step.id === 'publication-reader');
  const reader = steps[readerAt];
  const readerCommand = 'node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"';
  if (reader === undefined || reader.run !== readerCommand || reader.if !== undefined || reader['continue-on-error'] !== undefined || readerAt <= proofAt || reader.env?.TREE_VERDICT_TOOLS !== '${{ steps.reuse.outputs.tooling-path }}' || reader.env?.TREE_VERDICT_PATH !== '${{ steps.reuse.outputs.verdict-path }}') faults.push('release.yml: publication reader must run unconditionally after its proof with the exact lifecycle command and evidence');
  const beforeGate = steps.findIndex((step) => (step.run ?? '').trim() === 'bun run smoke -- --case clean');
  const publications = steps.flatMap((step, at) => /\bnpm (?:publish|pack)\b|scripts\/alias_tarball\.ts pack/.test(step.run ?? '') ? [at] : []);
  if (readerAt === -1 || beforeGate === -1 || beforeGate >= readerAt || publications.some((at) => readerAt >= at)) faults.push('release.yml: smoke must precede the publication reader, which must precede every pack or publish');
  return faults;
}

/**
 * What is wrong with how `release.yml` validates version-tag pushes and tag dispatches, and with how
 * RELEASING.md says so, one sentence per fault; empty when push triggers on `tags: ['v*']` without release-please,
 * dispatch takes an optional `tag` beside an optional `version`, the `target` job checks out `github.sha` and runs
 * one `target` step naming each refusal in `REPUBLISH_REFUSALS` without requiring a pre-existing GitHub release,
 * the publication job runs under `PUBLISH_CONDITION` and reads the tag from `needs.target`, the `confirm` job runs
 * on a `version` dispatch alone, and no `run:` block interpolates an input.
 */
function republishFaults(yml: string, doc: string, packageName: string): string[] {
  let wf: ReleaseWorkflow;
  try {
    wf = Bun.YAML.parse(yml) as ReleaseWorkflow;
  } catch (error) {
    return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const faults: string[] = [];
  const pushTags = wf.on?.push?.tags ?? [];
  if (wf.on?.push?.branches !== undefined || pushTags.join(',') !== 'v*') {
    faults.push(`release.yml: push trigger is ${JSON.stringify(wf.on?.push ?? null)}, where tags ["v*"] without branches is required`);
  }
  if (existsSync(join(ROOT, 'release-please-config.json')) || existsSync(join(ROOT, '.release-please-manifest.json'))) {
    faults.push('release-please config or manifest still exists in the repository root');
  }
  const ciWf = Bun.YAML.parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as { jobs?: Record<string, unknown> };
  if (ciWf.jobs?.ships !== undefined) faults.push('ci.yml still defines the obsolete ships job');
  const inputs = wf.on?.workflow_dispatch?.inputs ?? {};
  for (const name of ['tag', 'version']) {
    const input = inputs[name];
    if (input === undefined) faults.push(`release.yml: workflow_dispatch has no \`${name}\` input`);
    else if (input.required !== false || input.type !== 'string') faults.push(`release.yml: the dispatch input \`${name}\` is ${JSON.stringify({ required: input.required ?? null, type: input.type ?? null })}, where an optional string is what lets a dispatch give the other input alone`);
  }
  const targetJob = wf.jobs?.target;
  const steps = targetJob?.steps ?? [];
  if (targetJob === undefined) faults.push('release.yml has no target job');
  const jobIf = targetJob?.if ?? '';
  if (!jobIf.includes("github.event_name == 'push'") || !jobIf.includes("inputs.tag != ''")) faults.push(`release.yml: the target job runs under ${JSON.stringify(targetJob?.if ?? null)}, which does not admit both a push and a \`tag\` dispatch`);
  const please = steps.findIndex((s) => (s.uses ?? '').startsWith('googleapis/release-please-action@'));
  if (please !== -1) faults.push('release.yml: the target job still runs release-please');
  const targetCheckout = steps.findIndex((s) => (s.uses ?? '').startsWith('actions/checkout@'));
  const target = steps.findIndex((s) => s.id === 'target');
  if (targetCheckout === -1 || steps[targetCheckout]?.with?.ref !== '${{ github.sha }}') {
    faults.push('release.yml: the target job must check out ${{ github.sha }} before resolving the tag');
  }
  if (target === -1) faults.push('release.yml: the target job has no step with id `target` resolving the tag to publish');
  else {
    if (targetCheckout !== -1 && target <= targetCheckout) faults.push('release.yml: the resolve step must run after the target checkout');
    if (steps[target].if !== undefined) faults.push(`release.yml: the resolve step runs under ${JSON.stringify(steps[target].if)}, so a dispatch could skip its refusals`);
    const run = steps[target].run ?? '';
    for (const code of REPUBLISH_REFUSALS) if (!run.includes(`::error::${code}:`)) faults.push(`release.yml: the resolve step never prints \`::error::${code}:\`, so that refusal is not made by name`);
    if (run.includes('RELEASE_TAG_UNRELEASED') || run.includes('gh release view')) faults.push('release.yml: the resolve step still requires a pre-existing GitHub release');
    if (!run.includes('git rev-parse HEAD')) faults.push('release.yml: the resolve step does not verify the checked-out HEAD SHA');
    if (!run.includes('compare/refs%2Fheads%2Fmain...$tag_sha')) faults.push('release.yml: the resolve step does not verify protected-main ancestry');
    if (!run.includes("require('./package.json').version")) faults.push('release.yml: the resolve step does not verify package.json version');
    const already = run.indexOf('::error::RELEASE_ALREADY_PUBLISHED:');
    const below = run.indexOf('::error::RELEASE_TAG_BELOW_LATEST:');
    if (already !== -1 && below !== -1 && below < already) faults.push('release.yml: the resolve step refuses RELEASE_TAG_BELOW_LATEST before RELEASE_ALREADY_PUBLISHED, so a version already served is named as below latest');
    if (!run.includes(`registry_version "${packageName}"`)) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}" version\`, so a tag below the registry's latest is not refused`);
    if (!run.includes(`for name in ${[packageName, ...ALIASES].join(' ')}; do`) || !run.includes('registry_version "$name@$version"')) faults.push(`release.yml: the resolve step does not read \`npm view "${packageName}@$version" version\`, so a version the registry serves is not refused under the package's name`);
    for (const [variable, source] of [['INPUT_TAG', '${{ inputs.tag }}'], ['INPUT_VERSION', '${{ inputs.version }}']] as const) {
      if (steps[target].env?.[variable] !== source) faults.push(`release.yml: the resolve step's env does not set ${variable} to ${source}`);
    }
  }
  faults.push(...releaseGraphFaults(wf));
  const confirmIf = wf.jobs?.confirm?.if ?? '';
  if (!confirmIf.includes("inputs.version != ''") || !confirmIf.includes("inputs.tag == ''")) faults.push(`release.yml: the confirm job runs under ${JSON.stringify(wf.jobs?.confirm?.if ?? null)}, so it can run on a \`tag\` dispatch or with no version`);
  for (const [job, body] of Object.entries(wf.jobs ?? {})) {
    for (const step of body.steps ?? []) {
      if (/\$\{\{[^}]*\b(?:github\.event\.)?inputs\./.test(step.run ?? '')) faults.push(`release.yml: "${step.name ?? step.uses ?? '(unnamed)'}" in job "${job}" interpolates an input into its script; inputs reach a run block through env only`);
    }
  }
  if (!doc.includes(UNPUBLISHED_CUT_LINE)) faults.push(`RELEASING.md does not carry "${UNPUBLISHED_CUT_LINE}"`);
  if (!/gh workflow run release\.yml --ref (v[\w.-]+) -f tag=\1/.test(doc)) faults.push('RELEASING.md does not give the dispatch with matching --ref and tag');
  for (const code of REPUBLISH_REFUSALS) if (!doc.includes(code)) faults.push(`RELEASING.md does not name the refusal ${code}`);
  if (doc.includes('RELEASE_TAG_UNRELEASED')) faults.push('RELEASING.md still names the removed refusal RELEASE_TAG_UNRELEASED');
  return faults;
}

function runRepublishControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name;
  // AL08 — a version tag is published on push or recovered by dispatch through the same unified validation and steps.
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const doc = readFileSync(join(ROOT, 'RELEASING.md'), 'utf8');
  const standing = republishFaults(yml, doc, packageName);
  const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
  const aliasCondition = `      - name: Publish the alias ${ALIASES[0]}\n`;
  const publishCondition = `    if: ${PUBLISH_CONDITION}\n`;
  const readerAt = yml.indexOf('      - name: Gate every publication through the lifecycle reader\n');
  const readerStep = readerAt === -1 ? '' : yml.slice(readerAt, yml.indexOf('\n\n', readerAt) + 2);
  const smokeAt = yml.indexOf('      - name: Gate parts output through @rig-c/play\n');
  const smokeStep = smokeAt === -1 ? '' : yml.slice(smokeAt, yml.indexOf('\n\n', smokeAt) + 2);
  const plants: Array<{ what: string; yml: string | null; doc?: string | null; want: string }> = [
    { what: 'push trigger reverts to branches main', yml: edit(yml, "  push:\n    tags: ['v*']", '  push:\n    branches: [main]'), want: 'push trigger is' },
    { what: 'the tag input dropped', yml: edit(yml, '      tag:\n        description:', '      tagged:\n        description:'), want: 'no `tag` input' },
    { what: 'the version input required again', yml: edit(yml, '(leave tag empty)\n        required: false', '(leave tag empty)\n        required: true'), want: 'the dispatch input `version`' },
    { what: 'release-please step reintroduced', yml: edit(yml, '      - name: Resolve the tag to publish\n', '      - uses: googleapis/release-please-action@v4\n      - name: Resolve the tag to publish\n'), want: 'still runs release-please' },
    { what: 'target checkout omitted', yml: edit(yml, '      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.sha }}\n\n', ''), want: 'must check out ${{ github.sha }}' },
    { what: 'an alias publish keyed on release-please again', yml: edit(yml, aliasCondition, `${aliasCondition}        if: \${{ steps.release.outputs.release_created == 'true' }}\n`), want: `"Publish the alias ${ALIASES[0]}" runs under` },
    { what: 'the confirmation reads the cut tag again', yml: edit(yml, 'TAG_NAME: ${{ needs.target.outputs.tag }}', 'TAG_NAME: ${{ steps.release.outputs.tag_name }}'), want: 'reads steps.release.outputs' },
    { what: 'the checkout takes the cut tag again', yml: edit(yml, 'ref: ${{ needs.target.outputs.sha || needs.target.outputs.tag }}', 'ref: ${{ steps.release.outputs.tag_name }}'), want: 'not the resolved tag' },
    { what: 'the publish job loses its condition', yml: edit(yml, publishCondition, ''), want: 'publish job runs under' },
    { what: 'the publish job loses its target dependency', yml: edit(yml, '    needs: target\n', ''), want: 'publish job does not need target' },
    { what: 'the target job loses a published output', yml: edit(yml, '      canonical: ${{ steps.target.outputs.canonical }}\n', ''), want: 'target job output canonical' },
    { what: 'the publish step reads another job local output', yml: edit(yml, 'PUBLISH_NAME: ${{ needs.target.outputs.canonical }}', 'PUBLISH_NAME: ${{ steps.target.outputs.canonical }}'), want: 'reads steps.target.outputs across the job boundary' },
    { what: 'the publication reader becomes conditional', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        if: false\n'), want: 'publication reader must run unconditionally' },
    { what: 'the publication reader ignores failure', yml: edit(yml, '        id: publication-reader\n', '        id: publication-reader\n        continue-on-error: true\n'), want: 'publication reader must run unconditionally' },
    { what: 'the pinned publication proof is dropped', yml: edit(yml, '        id: reuse\n', '        id: other-proof\n'), want: 'publication reader has no unconditional pinned publish proof' },
    { what: 'the publication reader is dropped', yml: readerStep === '' ? null : edit(yml, readerStep, ''), want: 'publication reader must run unconditionally' },
    { what: 'smoke runs after the publication reader', yml: readerStep === '' || smokeStep === '' ? null : edit(yml.replace(smokeStep, ''), readerStep, `${readerStep}${smokeStep}`), want: 'smoke must precede the publication reader' },
    { what: 'the form refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_FORM:', '::error::'), want: 'RELEASE_TAG_FORM' },
    { what: 'the main-ancestry refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_NOT_ON_MAIN:', '::error::'), want: 'RELEASE_TAG_NOT_ON_MAIN' },
    { what: 'the package-version refusal dropped', yml: edit(yml, '::error::RELEASE_PACKAGE_VERSION:', '::error::'), want: 'RELEASE_PACKAGE_VERSION' },
    { what: 'a pre-existing GitHub release required again', yml: edit(yml, 'version="${tag#v}"', 'gh release view "$tag"; version="${tag#v}"'), want: 'pre-existing GitHub release' },
    { what: 'the below-latest refusal dropped', yml: edit(yml, '::error::RELEASE_TAG_BELOW_LATEST:', '::error::'), want: 'RELEASE_TAG_BELOW_LATEST' },
    { what: "the latest read dropped", yml: edit(yml, `registry_version "${packageName}"`, `registry_version "${packageName}-other"`), want: "below the registry's latest is not refused" },
    { what: 'the registry read under another name', yml: edit(yml, `for name in ${[packageName, ...ALIASES].join(' ')}; do`, `for name in ${['other', ...ALIASES].join(' ')}; do`), want: "under the package's name" },
    { what: 'an input interpolated into the script', yml: edit(yml, 'version="${tag#v}"', 'version="${{ inputs.tag }}"'), want: 'interpolates an input' },
    { what: 'the confirm job runs on a tag dispatch', yml: edit(yml, " && inputs.version != '' && inputs.tag == '' }}", ' }}'), want: 'the confirm job runs under' },
    { what: 'the release job runs on a push only', yml: edit(yml, "    if: ${{ github.event_name == 'push' || inputs.tag != '' || inputs.version == '' }}", "    if: ${{ github.event_name == 'push' }}"), want: 'the target job runs under' },
    { what: "RELEASING.md drops HQ's line", yml, doc: edit(doc, UNPUBLISHED_CUT_LINE, 'a failure after the tag is somebody else\'s'), want: 'RELEASING.md does not carry' },
  ];
  const cases = plants.map((p) => {
    const plantedDoc = p.doc === undefined ? doc : p.doc;
    if (p.yml === null || plantedDoc === null) return { what: p.what, ok: false, said: 'the edit found nothing to change, so this plant was never made' };
    const raised = republishFaults(p.yml, plantedDoc, packageName).filter((f) => !standing.includes(f));
    return { what: p.what, ok: raised.some((f) => f.includes(p.want)), said: raised.join(' | ') || 'no fault' };
  });
  say(
    'AL08_A_CUT_TAG_IS_REPUBLISHED_BY_DISPATCH_THROUGH_THE_SAME_STEPS_AND_EACH_REFUSAL_IS_NAMED',
    standing.length === 0 && cases.every((c) => c.ok),
    `${standing.length === 0 ? `release.yml triggers on push tags v* and workflow_dispatch (optional \`tag\` beside \`version\`), resolves and validates the tag in one step naming ${REPUBLISH_REFUSALS.join(', ')} (below-latest after already-published, without requiring a GitHub release), runs the publish job under ${PUBLISH_CONDITION} from the verified SHA with an unconditional reader, interpolates no input into a script, and RELEASING.md says how to cut and dispatch it` : standing.join('; ')}` +
      ` — planted ${plants.length}: ${cases.map((c) => `${c.what} -> ${c.ok ? 'named' : 'NOT named'} (${c.said.slice(0, 160)})`).join('; ')}`,
    'issue #555, #1262: deliberate version-tag pushes and manual tag dispatches share one resolver, gate and publish path without release-please or a pre-existing GitHub release requirement, and an input reaching a script through anything but env is an injection',
  );
}

/** Port of core #1552's closed shell controls: execute the resolver and actual publish bodies, never services. */
function runPushProvenanceControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  if (process.platform === 'win32') {
    console.log('  SKIP  AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED: windows cannot run the POSIX /bin/bash harness with executable shell stubs');
    return;
  }
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const mock = temp('push-provenance');
  const bin = join(mock, 'bin');
  mkdirSync(bin);
  const trace = join(mock, 'calls.txt');
  const commit = '1'.repeat(40);
  const different = '2'.repeat(40);
  const object = '3'.repeat(40);
  const tag = 'v1.2.3';
  const rule = 'PROVENANCE_SHA_MISMATCH';
  const pinned = '${{ needs.target.outputs.sha || needs.target.outputs.tag }}';
  const bodies: Record<string, string> = {
    git: "printf \"git %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\n[ \"$*\" = \"rev-parse HEAD\" ] || exit 91\nprintf \"%s\\n\" \"$MOCK_HEAD\"\nexit \"$MOCK_GIT_EXIT\"\n",
    gh: "printf \"gh %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = api ]; then\n  wanted_tag=\"${GITHUB_REF#refs/tags/}\"\n  if [ \"$EVENT\" = workflow_dispatch ]; then wanted_tag=\"$INPUT_TAG\"; fi\n  case \"$*\" in\n    \"api repos/$REPO/commits/refs%2Ftags%2F$wanted_tag --jq .sha\") printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/commits/tags%2F$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then exit 1; fi; printf \"%s\\n\" \"$MOCK_COMMIT\"; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/git/ref/tags/$wanted_tag --jq .sha\") if [ \"$MOCK_KIND\" = tag ]; then printf \"%s\\n\" \"$MOCK_OBJECT\"; else printf \"%s\\n\" \"$MOCK_COMMIT\"; fi; exit \"$MOCK_API_EXIT\";;\n    \"api repos/$REPO/compare/refs%2Fheads%2Fmain...$MOCK_COMMIT --jq .status\") printf \"%s\\n\" \"$MOCK_MAIN_STATUS\"; exit \"$MOCK_MAIN_EXIT\";;\n    *) exit 94;;\n  esac\nfi\nexit 95\n",
    npm: "printf \"npm %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = publish ]; then exit 0; fi\nif [ \"$1\" = pack ]; then printf 'mock-primary.tgz\\n'; exit 0; fi\n[ \"$1\" = view ] && [ \"$3\" = version ] || exit 92\nif [ \"$2\" = \"$MOCK_QUERY_SPEC\" ]; then printf '%s\\n' \"$MOCK_QUERY_REPLY\"; exit \"$MOCK_QUERY_EXIT\"; fi\ncase \"$2\" in\n  @rig-c/parts) value=\"$MOCK_LATEST\";;\n  *@*)\n    spec=\"$2\"; name=\"${spec%@*}\"\n    case \"$MOCK_NAMES\" in *\"|$name|\"*) ;; *) exit 96;; esac\n    case \"$MOCK_PRESENT\" in *\"|$name|\"*) value=\"$MOCK_TARGET_VERSION\";; *) printf '{\"error\":{\"code\":\"E404\"}}\\n'; exit 1;; esac;;\n  *) exit 96;;\nesac\nif [ \"${4:-}\" = --json ]; then printf '\"%s\"\\n' \"$value\"; else printf '%s\\n' \"$value\"; fi\n",
    bun: "printf \"bun %s\\n\" \"$*\" >> \"$MOCK_TRACE\"\nif [ \"$1\" = run ] && [ \"$2\" = \"$MOCK_GATE_FAILURE\" ]; then exit 73; fi\ncase \"$*\" in 'run typecheck'|'run lint'|'run selftest') exit 0;; esac\n[ \"$1\" = scripts/alias_tarball.ts ] && [ \"$2\" = pack ] && [ \"$3\" = --name ] || exit 93\nprintf 'mock-%s.tgz\\n' \"$4\"\n",
  };
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(bin, name), `#!/bin/bash\nset -euo pipefail\n${body}`, { mode: 0o755 });
  // Only the spelling/semver logic and package version reader use real executables.
  // No service command or credentials are inherited by the child.
  symlinkSync('/usr/bin/grep', join(bin, 'grep'));
  writeFileSync(join(bin, 'node'), `#!/bin/bash\nset -euo pipefail\nif [[ "$1" = */lifecycle.mjs ]]; then\n  bun run typecheck && bun run lint && bun run selftest\n  exit $?\nfi\nexec "$MOCK_NODE_EXECUTABLE" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  interface Scenario {
    name: string; event?: string; cutTag?: string; inputTag?: string; inputVersion?: string;
    commit?: string; sha?: string; head?: string; gitExit?: string; apiExit?: string;
    mainStatus?: string; mainExit?: string; pkgVersion?: string; served?: string; latest?: string;
    rule?: string; apiReads?: number; kind?: string; present?: readonly string[];
    querySpec?: string; queryReply?: string; queryExit?: string; gateFailure?: string; exit?: number; ref?: string;
  }
  const names = ['@rig-c/parts', ...ALIASES];
  const plans = ['canonical', 'rig_parts', 'spine_parts'];
  const scenarios: Scenario[] = [
    { name: 'matching lightweight push' },
    { name: 'matching behind-main push', mainStatus: 'behind' },
    { name: 'matching annotated push', kind: 'tag' },
    { name: 'prerelease push keeps rc', cutTag: 'v1.2.3-rc.1' },
    { name: 'push from main branch ref refuses', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'push without workflow ref refuses', ref: '', rule: 'RELEASE_DISPATCH_REF', apiReads: 0 },
    { name: 'invalid push tag form', cutTag: 'not-semver', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'invalid cut tag', cutTag: '../heads/main', rule: 'RELEASE_TAG_FORM', apiReads: 0 },
    { name: 'mismatching rerun retains cut tag', sha: different, rule },
    { name: 'checked-out HEAD differs from tag commit on push', head: different, rule },
    { name: 'checked-out HEAD lookup fails on push', gitExit: '1', rule },
    { name: 'checked-out short HEAD refuses on push', head: commit.slice(0, 7), rule },
    { name: 'annotated tag object is not the commit', kind: 'tag', sha: object, rule },
    { name: 'lookup fails with plausible SHA', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    ...['', 'null', commit.slice(0, 7), 'g'.repeat(40), `${commit}\n${different}`, `{"sha":"${commit}"}`].map((value) => ({ name: `invalid commit ${JSON.stringify(value)}`, commit: value, rule: 'RELEASE_TAG_UNRESOLVED' })),
    { name: 'push commit ahead of main refuses', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push commit diverged from main refuses', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push main compare failure refuses', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'push package version mismatch refuses', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'push already published refuses', served: '1.2.3', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'push below latest refuses', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'matching dispatch', event: 'workflow_dispatch' },
    { name: 'matching behind-main dispatch', event: 'workflow_dispatch', mainStatus: 'behind' },
    { name: 'dispatch from main refuses old tag', event: 'workflow_dispatch', ref: 'refs/heads/main', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from another tag refuses', event: 'workflow_dispatch', ref: 'refs/tags/v1.2.2', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch without a workflow ref refuses', event: 'workflow_dispatch', ref: '', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'dispatch from same-named branch refuses', event: 'workflow_dispatch', ref: 'refs/heads/v1.2.3', rule: 'RELEASE_DISPATCH_REF' },
    { name: 'matching annotated dispatch', event: 'workflow_dispatch', kind: 'tag' },
    { name: 'dispatch run SHA differs from tag commit', event: 'workflow_dispatch', sha: different, rule },
    { name: 'dispatch checked-out HEAD differs from tag commit', event: 'workflow_dispatch', head: different, rule },
    { name: 'dispatch annotated object is not commit', event: 'workflow_dispatch', kind: 'tag', sha: object, rule },
    { name: 'dispatch commit lookup fails', event: 'workflow_dispatch', apiExit: '1', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch short commit refuses', event: 'workflow_dispatch', commit: commit.slice(0, 7), rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch null commit refuses', event: 'workflow_dispatch', commit: 'null', rule: 'RELEASE_TAG_UNRESOLVED' },
    { name: 'dispatch commit ahead of main refuses', event: 'workflow_dispatch', mainStatus: 'ahead', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch commit diverged from main refuses', event: 'workflow_dispatch', mainStatus: 'diverged', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch main compare failure refuses', event: 'workflow_dispatch', mainExit: '1', rule: 'RELEASE_TAG_NOT_ON_MAIN' },
    { name: 'dispatch package version mismatch refuses', event: 'workflow_dispatch', pkgVersion: '1.2.2', rule: 'RELEASE_PACKAGE_VERSION' },
    { name: 'prerelease dispatch keeps rc', event: 'workflow_dispatch', inputTag: 'v1.2.3-rc.1' },
    { name: 'both dispatch inputs', event: 'workflow_dispatch', inputVersion: '1.2.3', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'neither dispatch input', event: 'workflow_dispatch', inputTag: '', rule: 'RELEASE_DISPATCH_INPUT' },
    { name: 'invalid dispatch form', event: 'workflow_dispatch', inputTag: 'main', rule: 'RELEASE_TAG_FORM' },
    { name: 'already published before below latest', event: 'workflow_dispatch', served: '1.2.3', latest: '1.2.4', rule: 'RELEASE_ALREADY_PUBLISHED' },
    { name: 'below latest', event: 'workflow_dispatch', latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    // Fixed before the resolver change: every subset, not just the reported alias failure.
    ...Array.from({ length: 8 }, (_, mask) => ({
      name: `registry subset ${mask}: ${names.filter((_, i) => (mask & (1 << i)) !== 0).join(',') || 'none'} served`,
      event: 'workflow_dispatch', present: names.filter((_, i) => (mask & (1 << i)) !== 0),
      ...(mask === 7 ? { rule: 'RELEASE_ALREADY_PUBLISHED' } : {}),
    })),
    ...['typecheck', 'lint', 'selftest'].map(gateFailure => ({ name: `alias recovery ${gateFailure} fails closed`, event: 'workflow_dispatch', present: names.slice(0, 2), gateFailure, exit: 73 })),
    { name: 'partial below latest', event: 'workflow_dispatch', present: names.slice(0, 2), latest: '1.2.4', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease below stable latest', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.1', latest: '1.2.3', rule: 'RELEASE_TAG_BELOW_LATEST' },
    { name: 'partial prerelease numeric ordering', event: 'workflow_dispatch', present: names.slice(0, 2), inputTag: 'v1.2.3-rc.10', latest: '1.2.3-rc.2' },
    { name: 'canonical latest absent', event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: '{"error":{"code":"E404"}}', queryExit: '1' },
    { name: 'npm 11 string view served', event: 'workflow_dispatch', present: [names[0]], querySpec: `${names[0]}@1.2.3`, queryReply: '"1.2.3"', queryExit: '0' },
    ...names.map(name => ({ name: `${name} npm 12 one-element array served`, event: 'workflow_dispatch', present: [name], querySpec: `${name}@1.2.3`, queryReply: '["1.2.3"]', queryExit: '0' })),
    { name: 'latest npm 12 one-element array', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.2"]', queryExit: '0' },
    { name: 'below latest npm 12 one-element array refuses', event: 'workflow_dispatch', present: names.slice(0, 2), querySpec: '@rig-c/parts', queryReply: '["1.2.4"]', queryExit: '0', rule: 'RELEASE_TAG_BELOW_LATEST' },
    ...names.flatMap(name => [
      ...['EAI_AGAIN', 'ENOTFOUND', 'E401', 'E403', 'E500'].map(code => ({
        name: `${name} registry ${code} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: JSON.stringify({ error: { code } }), queryExit: '1', rule: 'RELEASE_REGISTRY_QUERY',
      })),
      ...[
        { label: 'E404 text', reply: 'transport failed with E404 in its text', exit: '1' },
        { label: 'E500 mentions E404', reply: '{"error":{"code":"E500","summary":"E404"}}', exit: '1' },
        { label: 'malformed success', reply: '{', exit: '0' },
        { label: 'wrong version', reply: '"1.2.2"', exit: '0' },
        { label: 'two-element array', reply: '["1.2.3","1.2.4"]', exit: '0' },
        { label: 'success with error body', reply: '{"error":{"code":"E404"}}', exit: '0' },
      ].map(response => ({
        name: `${name} ${response.label} is not absent`, event: 'workflow_dispatch', present: names.filter(n => n !== name),
        querySpec: `${name}@1.2.3`, queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY',
      })),
    ]),
    ...[
      { label: 'transport', reply: '{"error":{"code":"EAI_AGAIN"}}', exit: '1' },
      { label: 'malformed', reply: 'not JSON', exit: '0' },
      { label: 'two-element array', reply: '["1.2.2","1.2.3"]', exit: '0' },
      { label: 'empty array', reply: '[]', exit: '0' },
      { label: 'non-string array element', reply: '[123]', exit: '0' },
      { label: 'wrong array version', reply: '["not-semver"]', exit: '0' },
      { label: 'object shape', reply: '{"version":"1.2.2"}', exit: '0' },
    ].map(response => ({ name: `latest ${response.label} is not absent`, event: 'workflow_dispatch', querySpec: '@rig-c/parts', queryReply: response.reply, queryExit: response.exit, rule: 'RELEASE_REGISTRY_QUERY' })),

  ];
  const inspect = (text: string): { faults: string[]; rows: string[] } => {
    const faults: string[] = [];
    const rows: string[] = [];
    const wf = Bun.YAML.parse(text) as ReleaseWorkflow;
    const steps = wf.jobs?.target?.steps ?? [];
    const publicationSteps = wf.jobs?.publish?.steps ?? [];
    faults.push(...releaseGraphFaults(wf));
    const targetAt = steps.findIndex((step) => step.id === 'target');
    const target = steps[targetAt];
    if (target?.run === undefined) return { faults: ['no executable target'], rows };
    const checkoutAt = publicationSteps.findIndex((step) => (step.uses ?? '').startsWith('actions/checkout@'));
    if (checkoutAt === -1 || publicationSteps[checkoutAt]?.with?.ref !== pinned) faults.push('checkout must consume the verified push SHA with dispatch tag fallback after target');
    if (target.if !== undefined || target['continue-on-error'] !== undefined) faults.push('target refusal can be skipped or ignored');
    const publishes = publicationSteps.map((step, at) => ({ step, at })).filter(({ step }) => /\bnpm publish\b/.test(step.run ?? ''));
    if (publishes.length !== 1 + ALIASES.length || publishes.some(({ step, at }) => at <= checkoutAt || step.if !== undefined)) faults.push('every canonical and alias publish must follow the checked target and checkout under the publish condition');
    for (const scenario of scenarios) {
      writeFileSync(trace, '');
      const outputFile = join(mock, 'outputs.txt');
      writeFileSync(outputFile, '');
      const cutFile = join(mock, 'already-cut-tag.txt');
      const cutTag = scenario.cutTag ?? tag;
      const effectiveTag = (scenario.event ?? 'push') === 'workflow_dispatch' ? (scenario.inputTag ?? tag) : cutTag;
      const cut = `${cutTag}\n${commit}\n`;
      writeFileSync(cutFile, cut);
      writeFileSync(join(mock, 'package.json'), JSON.stringify({ version: scenario.pkgVersion ?? effectiveTag.slice(1) }));
      const event = scenario.event ?? 'push';
      const sha = scenario.sha ?? commit;
      const env = {
        MOCK_NODE_EXECUTABLE: process.execPath,
        PATH: bin, MOCK_NAMES: `|${names.join('|')}|`, MOCK_TRACE: trace, MOCK_COMMIT: scenario.commit ?? commit, MOCK_HEAD: scenario.head ?? commit, MOCK_GIT_EXIT: scenario.gitExit ?? '0',
        MOCK_KIND: scenario.kind ?? 'commit', MOCK_OBJECT: object, MOCK_API_EXIT: scenario.apiExit ?? '0', MOCK_MAIN_STATUS: scenario.mainStatus ?? 'identical', MOCK_MAIN_EXIT: scenario.mainExit ?? '0',
        MOCK_PRESENT: `|${(scenario.present ?? (scenario.served ? names : [])).join('|')}|`, MOCK_LATEST: scenario.latest ?? '1.2.2',
        MOCK_GATE_FAILURE: scenario.gateFailure ?? '', MOCK_TARGET_VERSION: effectiveTag.slice(1), MOCK_QUERY_SPEC: scenario.querySpec ?? '', MOCK_QUERY_REPLY: scenario.queryReply ?? '', MOCK_QUERY_EXIT: scenario.queryExit ?? '1',
        EVENT: event, INPUT_TAG: scenario.inputTag ?? tag, INPUT_VERSION: scenario.inputVersion ?? '',
        REPO: 'mock/parts', GITHUB_SHA: sha, GITHUB_REF: scenario.ref ?? `refs/tags/${effectiveTag}`, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: outputFile, RUNNER_TEMP: 'mock-runner-temp',
      };
      const run = (body: string, stepEnv: Record<string, string> = {}) => spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', body], { cwd: mock, encoding: 'utf8', timeout: 5000, env: { ...env, ...stepEnv } });
      const resolved = run(target.run);
      const outputs = Object.fromEntries(readFileSync(outputFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split('=')));
      let exit = resolved.status;
      let output = `${resolved.stdout ?? ''}${resolved.stderr ?? ''}${resolved.error === undefined ? '' : String(resolved.error)}`;
      if (exit === 0 && outputs.publish === 'true') {
        const reader = publicationSteps.find((step) => step.id === 'publication-reader');
        const gated = run(reader?.run ?? 'exit 97', { TREE_VERDICT_TOOLS: 'mock-tooling', TREE_VERDICT_PATH: '' });
        exit = gated.status;
        output += `${gated.stdout ?? ''}${gated.stderr ?? ''}`;
        for (const { step } of exit === 0 ? publishes : []) {
          const stepEnv = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => {
            const field = /^\$\{\{ needs\.target\.outputs\.(\w+) \}\}$/.exec(String(value))?.[1];
            return [key, field === undefined ? String(value) : outputs[field] ?? ''];
          }));
          const ran = run(step.run ?? '', stepEnv);
          exit = ran.status;
          output += `${ran.stdout ?? ''}${ran.stderr ?? ''}${ran.error === undefined ? '' : String(ran.error)}`;
          if (exit !== 0) break;
        }
      }
      const calls = readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean);
      const published = calls.filter((line) => line.startsWith('npm publish '));
      const api = calls.filter((line) => line.startsWith('gh api '));
      const wantExit = scenario.exit ?? (scenario.rule === undefined ? 0 : 1);
      const missing = names.filter(name => !(scenario.present ?? (scenario.served ? names : [])).includes(name));
      const wantNames = wantExit === 0 ? missing : [];
      const wantPublished = wantNames.length;
      const publishedNames = published.map(line => {
        const tarball = /^npm publish mock-(.+)\.tgz /.exec(line)?.[1];
        return tarball === 'primary' ? names[0] : tarball ?? '(folder or unknown publish)';
      });
      if (JSON.stringify(publishedNames) !== JSON.stringify(wantNames)) faults.push(`${scenario.name}: published names ${JSON.stringify(publishedNames)}; required ${JSON.stringify(wantNames)}`);
      const packedNames = calls.filter(line => line.startsWith('bun scripts/alias_tarball.ts pack ')).map(line => /--name (\S+)/.exec(line)?.[1]);
      if (JSON.stringify(packedNames) !== JSON.stringify(wantNames.filter(name => name !== names[0]))) faults.push(`${scenario.name}: packed existing or wrong alias ${JSON.stringify(packedNames)}`);
      const canonicalPacks = calls.filter((line) => line === 'npm pack . --pack-destination .');
      if (canonicalPacks.length !== (wantNames.includes(names[0]) ? 1 : 0)) faults.push(`${scenario.name}: canonical pack count ${canonicalPacks.length}`);
      if (wantPublished > 0) {
        const gates = ['bun run typecheck', 'bun run lint', 'bun run selftest'];
        const firstPack = calls.findIndex((line) => line.startsWith('npm pack ') || line.startsWith('bun scripts/alias_tarball.ts pack '));
        if (gates.some((gate) => calls.filter((line) => line === gate).length !== 1 || calls.indexOf(gate) > firstPack)) faults.push(`${scenario.name}: publication reader must run each gate once before packing`);
      }
      if (exit !== wantExit || published.length !== wantPublished) faults.push(`${scenario.name}: exit ${exit}, publishes ${published.length}; required ${wantExit}/${wantPublished}; ${output}`);
      const beforeCommitApi = ['RELEASE_DISPATCH_INPUT', 'RELEASE_TAG_FORM', 'RELEASE_DISPATCH_REF'].includes(scenario.rule ?? '');
      const beforeCompareApi = beforeCommitApi || ['RELEASE_TAG_UNRESOLVED', 'PROVENANCE_SHA_MISMATCH'].includes(scenario.rule ?? '');
      const wantApi = scenario.apiReads === 0 || beforeCommitApi
        ? []
        : beforeCompareApi
          ? [`gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`]
          : [
              `gh api repos/mock/parts/commits/refs%2Ftags%2F${effectiveTag} --jq .sha`,
              `gh api repos/mock/parts/compare/refs%2Fheads%2Fmain...${commit} --jq .status`,
            ];
      if (JSON.stringify(api) !== JSON.stringify(wantApi)) faults.push(`${scenario.name}: unexpected API reads ${JSON.stringify(api)}; required ${JSON.stringify(wantApi)}`);
      if (scenario.rule !== undefined && !output.includes(`::error::${scenario.rule}:`)) faults.push(`${scenario.name}: missing named refusal ${scenario.rule}`);
      if (scenario.rule !== undefined && Object.keys(outputs).length !== 0) faults.push(`${scenario.name}: outputs emitted before refusal`);
      if (scenario.rule === rule && (!output.includes(scenario.head ?? sha) || !output.includes(commit) || !output.includes('the tag remains cut') || !output.includes(`gh workflow run release.yml --ref ${effectiveTag} -f tag=${effectiveTag}`))) faults.push(`${scenario.name}: refusal must name both SHAs and exact tag-ref recovery`);
      if (wantExit === 0 && JSON.stringify(outputs) !== JSON.stringify({ publish: 'true', tag: effectiveTag, sha: commit, ...Object.fromEntries(plans.map((plan, i) => [plan, missing.includes(names[i]) ? 'true' : 'false'])) })) faults.push(`${scenario.name}: wrong verified outputs ${JSON.stringify(outputs)}`);
      if (readFileSync(cutFile, 'utf8') !== cut) faults.push(`${scenario.name}: cut tag changed`);
      if (published.some((line) => !line.includes('--provenance'))) faults.push(`${scenario.name}: provenance dropped`);
      if (effectiveTag.includes('-') && published.some((line) => !line.endsWith('--tag rc'))) faults.push(`${scenario.name}: rc dist-tag dropped`);
      // Issue #977: one row per scenario, its exit and publishes only. With every scenario's calls and shell output this
      // detail was one 108,398-byte line, and `gh run view --log` stopped at it; a scenario that disagrees prints its
      // output in its fault above.
      rows.push(`${scenario.name}: exit ${exit}, publishes ${published.length}/${wantPublished}`);
    }
    return { faults, rows };
  };
  try {
    const standing = inspect(yml);
    const change = (from: string, to: string): string | null => yml.split(from).length === 2 ? yml.replace(from, to) : null;
    const plants = [
      { what: 'push ref prefix guard dropped', text: change('if [[ "${GITHUB_REF:-}" != refs/tags/* ]]; then', 'if false; then') },
      { what: 'tag form guard dropped', text: change('! printf \'%s\' "$tag" | grep -Eq', 'printf \'%s\' "$tag" | grep -Eq') },
      { what: 'workflow ref guard reversed', text: change('"${GITHUB_REF:-}" != "refs/tags/$tag"', '"${GITHUB_REF:-}" = "refs/tags/$tag"') },
      { what: 'SHA comparison reversed', text: change('"$GITHUB_SHA" != "$tag_sha"', '"$GITHUB_SHA" = "$tag_sha"') },
      { what: 'checked-out HEAD comparison reversed', text: change('"$head_sha" != "$tag_sha"', '"$head_sha" = "$tag_sha"') },
      { what: 'checked-out HEAD lookup failure ignored', text: change('if ! head_sha="$(git rev-parse HEAD)"', 'if head_sha="$(git rev-parse HEAD || echo ' + commit + ')"') },
      { what: 'lookup failure ignored', text: change('if ! tag_sha=', 'if tag_sha=') },
      { what: 'short SHA accepted', text: change('[[ ! "$tag_sha" =~ ^[0-9a-f]{40}$ ]]', '[[ ! "$tag_sha" =~ ^[0-9a-f]{7,40}$ ]]') },
      { what: 'short tag commit ref', text: change('commits/refs%2Ftags%2F$tag', 'commits/tags%2F$tag') },
      { what: 'tag object from refs API', text: change('commits/refs%2Ftags%2F$tag', 'git/ref/tags/$tag') },
      { what: 'main ancestry status check dropped', text: change('[ "$main_status" != identical ] && [ "$main_status" != behind ]', 'false') },
      { what: 'main ancestry accepts ahead commit', text: change('[ "$main_status" != behind ]', '[ "$main_status" != ahead ]') },
      { what: 'main compare failure ignored', text: change('if ! main_status=', 'if main_status=') },
      { what: 'package version check dropped', text: change('"$pkg_version" != "$version"', '"$pkg_version" = "$version"') },
      { what: 'publish output before comparison', text: change('if [ "$GITHUB_SHA" != "$tag_sha" ]; then', 'echo "publish=true" >> "$GITHUB_OUTPUT"; if [ "$GITHUB_SHA" != "$tag_sha" ]; then') },
      { what: 'checkout resolves mutable tag again', text: change(`ref: ${pinned}`, 'ref: ${{ needs.target.outputs.tag }}') },
      { what: 'recovery loses tag ref', text: yml.includes('release.yml --ref $tag -f tag=$tag') ? yml.replaceAll('release.yml --ref $tag -f tag=$tag', 'release.yml -f tag=$tag') : null },
      { what: 'target failure ignored', text: change('        id: target\n', '        id: target\n        continue-on-error: true\n') },
      { what: 'skip guards reversed', text: yml.includes('if [ "$PUBLISH_NAME" != true ]; then') ? yml.replaceAll('if [ "$PUBLISH_NAME" != true ]; then', 'if [ "$PUBLISH_NAME" = true ]; then') : null },
      { what: 'alias recovery loses tagged-tree gates', text: change('        run: node "$TREE_VERDICT_TOOLS/lifecycle.mjs" --declaration scripts/tree-verdict.json --verdict-path "$TREE_VERDICT_PATH"', '        run: echo removed-reader') },
      { what: 'canonical publish reverts to a folder', text: change('npm publish "$x" --provenance', 'npm publish --provenance') },
      { what: 'canonical pack writes another destination', text: change('npm pack . --pack-destination .', 'npm pack . --pack-destination elsewhere') },
      { what: 'alias plan fields swapped', text: change('PUBLISH_NAME: ${{ needs.target.outputs.rig_parts }}', 'PUBLISH_NAME: ${{ needs.target.outputs.spine_parts }}') },
      { what: 'registry failure accepted as absent', text: change('process.exit(v?.error?.code === "E404" ? 0 : 1);', 'process.exit(0);') },
      { what: 'registry version string-only parser rejects npm 12 array', text: change('const raw = JSON.parse(process.env.REGISTRY_REPLY); const v = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : null) : raw;', 'const v = JSON.parse(process.env.REGISTRY_REPLY);') },
      { what: 'registry version multi-element array takes first element', text: change('raw.length === 1 ? raw[0] : null', 'raw[0]') },
      { what: 'checkout SHA omitted', text: change('; echo "sha=$tag_sha" >> "$GITHUB_OUTPUT"', '') },
    ];
    const probes: string[] = [];
    const rows = [...standing.rows];
    for (const plant of plants) {
      if (plant.text === null || plant.text === yml) probes.push(`${plant.what}: no edit made`);
      else {
        const found = inspect(plant.text);
        if (found.faults.length === 0) probes.push(`${plant.what}: no fault fired`);
        // One row per mutant, with the affected scenario count and a sample of the first fault.
        const reds = [...new Set(found.faults.map((f) => scenarios.map((sc) => sc.name).filter((n) => f.startsWith(`${n}: `)).sort((a, b) => b.length - a.length)[0] ?? f.split(': ')[0]))];
        const redSummary = reds.length <= 4 ? reds.join(', ') : `${reds.slice(0, 4).join(', ')} (+${reds.length - 4} more)`;
        rows.push(`${plant.what}: ${found.faults.length} fault(s) in ${reds.length} scenario(s) (${redSummary}); first=${found.faults[0]?.slice(0, 160) ?? 'no fault'}`);
      }
    }
    const faults = [...standing.faults, ...probes];
    // Issue #977: keep each fault and each scenario or mutant on its own continuation line.
    const detail = [
      faults.length === 0 ? `${scenarios.length} shell scenarios and ${plants.length} mutants held` : `${faults.length} fault(s)`,
      ...faults,
      ...rows,
    ].map((line) => line.replaceAll('\n', '\\n')).join('\n          ');
    say('AL09_PUSH_PROVENANCE_MATCHES_THE_CUT_TAG_COMMIT_BEFORE_ANY_NAME_IS_PUBLISHED', faults.length === 0, detail,
      'issue #653, #1262: unified tag push and dispatch validation requires a full commit SHA, matching run SHA and checked-out HEAD, protected-main ancestry, package.json version match, and registry/semver checks before any name is published');
  } finally { rmSync(mock, { recursive: true, force: true }); }
}

/**
 * The package's name (#222: the toolchain's npm scope), the command it installs — the package's name from 1.0.0-rc.1
 * to 1.5.3, published since as an alias — and the name it was published under before the first rename, spelled in
 * pieces so TY12 scans this file too.
 */
const PACKAGE_NAME = ['@rig-c', 'parts'].join('/');
const COMMAND_NAME = ['rig', 'parts'].join('-');
const FORMER_PACKAGE_NAME = ['spine', 'parts'].join('-');

/**
 * Spans that keep the former name wherever they appear: the examples repository, which was not renamed, and the spec
 * ids of the files authors write (requirements, scene, keypoints, bonemap) and this package writes (basis, scene
 * report). Those name a file format, not the tool, and a file written before the rename must still read.
 */
const FORMER_NAME_SPANS: readonly RegExp[] = [
  new RegExp(`${FORMER_PACKAGE_NAME}-examples`, 'g'),
  new RegExp(`${FORMER_PACKAGE_NAME}-(?:basis|bonemap|keypoints|requirements|scene-report|scene)/\\d+`, 'g'),
  ...aliasSpans(),
];

/**
 * The former name is also the alias every version is published under (RELEASING.md, *Two names, one tree*), which
 * is not a transition: it is spelled where it is introduced as the alias, where the pack step and the confirmation
 * name it, and where a cut confirms it on the registry — and nowhere else, so an install line or a command naming
 * it is still refused (AL06).
 */
function aliasSpans(): RegExp[] {
  return [
    new RegExp(`the alias \`?${FORMER_PACKAGE_NAME}\`?`, 'g'),
    new RegExp(`--(?:name|alias) ${FORMER_PACKAGE_NAME}(?![\\w-])`, 'g'),
    new RegExp(`npm view ${FORMER_PACKAGE_NAME} version`, 'g'),
  ];
}

/** Whole lines that keep the former name, by file, each with why; every one must still be found (`staleFormerNameLines`). */
const FORMER_NAME_LINES: ReadonlyArray<readonly [string, string, string]> = [
  ['package.json', `    "${FORMER_PACKAGE_NAME}": "./bin/${COMMAND_NAME}.cjs"`, 'the transition bin: the former command on the same launcher'],
  ['.gitignore', `/${FORMER_PACKAGE_NAME}-*.tgz`, 'npm pack in a checkout of a tag before the rename writes the tarball under the former name'],
  ['scripts/alias_tarball.ts', `export const ALIASES: readonly string[] = ['${COMMAND_NAME}', '${FORMER_PACKAGE_NAME}'];`, 'the one place a program reads the aliases the package is also published as (AL01)'],
  ['.github/workflows/release.yml', `          for name in ${[PACKAGE_NAME, COMMAND_NAME, FORMER_PACKAGE_NAME].join(' ')}; do`, 'the pre-checkout registry plan checks every publish name (AL09)'],
  ['.github/workflows/release.yml', `              case "$name" in ${PACKAGE_NAME}) canonical=true;; ${COMMAND_NAME}) rig_parts=true;; ${FORMER_PACKAGE_NAME}) spine_parts=true;; esac`, 'the registry plan maps each missing name to its own publish flag (AL09)'],

];

/** The lines of one file that name the former package outside every allowance, as `file:line: text`. */
function formerNameLines(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(FORMER_PACKAGE_NAME)) return [];
  const kept = new Set(FORMER_NAME_LINES.filter(([f]) => f === file).map(([, line]) => line));
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (kept.has(line)) return;
    const rest = FORMER_NAME_SPANS.reduce((l, span) => l.replace(span, ''), line);
    if (rest.includes(FORMER_PACKAGE_NAME)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

/**
 * The lines of one file whose install command names the command's name as the package (`npm install -g <command>`,
 * `bun add -d <command>`, `bunx <command>`), as `file:line: text`. The command keeps its name and so does the alias,
 * but an install line spells the package's name (#222); a command line (`<command> build …`) is not an install line.
 */
function installLineHits(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(COMMAND_NAME)) return [];
  const install = new RegExp(`(?:\\b(?:npm|pnpm|yarn|bun) (?:i|install|add)|\\bbunx|\\bnpx)(?: +-[\\w-]+)* +${COMMAND_NAME}(?![\\w-])`);
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (install.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

// ---------------------------------------------------------------------------
// the stability statement, held to the code it describes (TY13, TY14)
// ---------------------------------------------------------------------------

/** The page that states what 1.0.0-rc.1 holds stable (issue #126 item 7). */
const STABILITY_DOC = 'docs/STABILITY.md';

// ---------------------------------------------------------------------------
// the guide's ledger, held to what the source can print (TY16, TY17; issue #343)
// ---------------------------------------------------------------------------

/** Include local runtime adapters reached from cli.ts/src without scanning unrelated test tools. */
function runtimeRuleSources(text: ReadonlyArray<readonly [string, string]>): Array<readonly [string, string]> {
  const available = new Map(text);
  const selected = new Set(text.filter(([f]) => f === 'cli.ts' || (f.startsWith('src/') && f.endsWith('.ts'))).map(([f]) => f));
  for (const file of selected) {
    const sf = ts.createSourceFile(file, available.get(file) ?? '', ts.ScriptTarget.Latest, true);
    for (const statement of sf.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
      const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause;
      if (bindings !== undefined && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) && bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly) && !(ts.isImportDeclaration(statement) && statement.importClause?.name !== undefined)) continue;
      const specifier = statement.moduleSpecifier;
      if (specifier === undefined || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue;
      const dependency = join(dirname(file), specifier.text).split(sep).join('/');
      if (dependency.endsWith('.ts') && available.has(dependency)) selected.add(dependency);
    }
  }
  return text.filter(([file]) => selected.has(file));
}

/**
 * Names the source spells in an upper-snake string but never prints at the
 * head of a line, so the guide owes them no row: rig-c's mesh-report row codes
 * (`MQ_…`), which `src/automesh.ts` and its kin read off rig-c's report; rig-c's
 * assertion names (`A47_…`), which `src/requirements.ts` matches in rigc's
 * lines; and the envelope stop codes (`ENVELOPE_…`), printed only inside a
 * mesh row's `residual not measurable: <bone> <CODE>` clause
 * (`src/autoenvelope.ts`). Each is a prefix with its reason, so a new name
 * under it is read the same way, and nothing else is let through.
 */
const READ_NOT_PRINTED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^MQ_/, "rig-c's mesh-report row codes, read off its report"],
  [/^A\d+_/, "rig-c's assertion names, matched in rigc's lines"],
  [/^ENVELOPE_/, "the envelope stop codes, printed inside a mesh row's clause, never at a line's head"],
];

/** A rule name as the source spells one in a code: at least one underscore, so `PASS` and `FAIL` are not names. */
const SOURCE_RULE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

/**
 * Every rule name the source can print at the head of a line, read from the
 * TypeScript syntax tree of each file (so comments are never read):
 * 1. a string literal, or a template with no substitution, that is a
 *    {@link SOURCE_RULE} name — a problem's `code`, a check line's name, a
 *    `WARN` rule — unless {@link READ_NOT_PRINTED} names its prefix;
 * 2. a problem's `code:` written as a name's head and one constant,
 *    `` code: `CHECK_${FOLD_LINE}` ``, with the constant resolved to its literal
 *    anywhere in the sources (one that does not resolve is an `unread` fault,
 *    never skipped);
 * 3. the rule a literal `FAIL  RULE:` line head spells (`USAGE`, `NOT_IMPLEMENTED`).
 */
function emittableRules(sources: ReadonlyArray<readonly [string, string]>): { names: Map<string, string[]>; unread: string[] } {
  const names = new Map<string, string[]>();
  const unread: string[] = [];
  const consts = new Map<string, string>();
  const trees = sources.map(([f, t]) => [f, ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true)] as const);
  const each = (n: ts.Node, visit: (x: ts.Node) => void): void => {
    visit(n);
    n.forEachChild((c) => each(c, visit));
  };
  for (const [, sf] of trees) {
    each(sf, (n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) consts.set(n.name.text, n.initializer.text);
    });
  }
  const add = (name: string, at: string): void => {
    if (READ_NOT_PRINTED.some(([re]) => re.test(name))) return;
    names.set(name, [...(names.get(name) ?? []), at]);
  };
  for (const [f, sf] of trees) {
    each(sf, (n) => {
      const at = `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (SOURCE_RULE.test(n.text)) add(n.text, at);
        for (const m of n.text.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
      } else if (ts.isTemplateExpression(n)) {
        for (const part of [n.head.text, ...n.templateSpans.map((s) => s.literal.text)]) for (const m of part.matchAll(/FAIL {2}([A-Z][A-Z0-9_]*): /g)) add(m[1], at);
        const span = n.templateSpans[0];
        const isCode = ts.isPropertyAssignment(n.parent) && ts.isIdentifier(n.parent.name) && n.parent.name.text === 'code';
        if (isCode && n.templateSpans.length === 1 && /^[A-Z][A-Z0-9_]*_$/.test(n.head.text) && span.literal.text === '') {
          const value = ts.isIdentifier(span.expression) ? consts.get(span.expression.text) : undefined;
          if (value !== undefined && SOURCE_RULE.test(`${n.head.text}${value}`)) add(`${n.head.text}${value}`, at);
          else unread.push(`${at} ${n.getText()}`);
        }
      }
    });
  }
  return { names, unread };
}

/**
 * The codes rig-c's mesh library throws (`MeshReductionError`), which this
 * package quotes inside its own lines — `AUTO_MESH_INPUT`, `AUTO_MESH_MOTION_INPUT`,
 * `MESH_DRAFT_COMPARE` and an automatic mesh's residual clause — so their rows
 * are this package's guide's (HQ's ruling on issue #343). Read from the
 * installed rig-c's syntax tree: each file that throws one, every string
 * literal handed as the first argument to `new MeshReductionError(…)` or to the
 * file's own thrower `refuse(…)`. Empty unless the sources catch the error by
 * name, since only then is a code quoted.
 */
function quotedRigcCodes(rigc: ReadonlyArray<readonly [string, string]>, sources: ReadonlyArray<readonly [string, string]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!sources.some(([, t]) => /instanceof MeshReductionError\b/.test(t))) return out;
  for (const [f, t] of rigc) {
    if (!t.includes('new MeshReductionError(')) continue;
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const callee = ts.isCallExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : ts.isNewExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : null;
      const first = (ts.isCallExpression(n) || ts.isNewExpression(n)) ? n.arguments?.[0] : undefined;
      if ((callee === 'refuse' || callee === 'MeshReductionError') && first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) && SOURCE_RULE.test(first.text)) {
        out.set(first.text, [...(out.get(first.text) ?? []), `rig-c ${f}:${sf.getLineAndCharacterOfPosition(first.getStart()).line + 1}`]);
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
}

/** The installed rig-c's source files, as `[path under src/, text]`. */
function rigcSources(): Array<readonly [string, string]> {
  const dir = join(ROOT, 'node_modules', '@rig-c', 'core', 'src');
  const out: Array<readonly [string, string]> = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d).sort()) {
      const abs = join(d, e);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (e.endsWith('.ts')) out.push([`src/${relative(dir, abs)}`, readFileSync(abs, 'utf8')]);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** What is wrong between the names the source can print (rig-c's quoted mesh codes among them) and the guide's ledger rows, one sentence each. */
function ledgerDrift(sources: ReadonlyArray<readonly [string, string]>, guide: string, rigc: ReadonlyArray<readonly [string, string]> = []): { faults: string[]; emitted: number; named: number; rows: number; quoted: number } {
  const { names, unread } = emittableRules(sources);
  const quoted = quotedRigcCodes(rigc, sources);
  for (const [n, at] of quoted) names.set(n, [...(names.get(n) ?? []), ...at]);
  const rows = ledgerRows(guide);
  const onRows = new Map<string, number[]>();
  for (const r of rows) for (const n of r.names) onRows.set(n, [...(onRows.get(n) ?? []), r.line]);
  const faults = [
    ...unread.map((u) => `a name template whose constant does not resolve: ${u}`),
    ...[...names.keys()].sort().filter((n) => !onRows.has(n)).map((n) => `${n} is printed by ${names.get(n)?.[0]} and no row names it`),
    ...[...onRows.keys()].sort().filter((n) => !names.has(n)).map((n) => `${n} is named by the row at line ${onRows.get(n)?.join(', ')} and the source cannot print it`),
    ...[...onRows].filter(([, ls]) => ls.length > 1).map(([n, ls]) => `${n} is named by ${ls.length} rows, at lines ${ls.join(', ')}; one is required`),
    ...rows.filter((r) => r.anchors.join() !== r.names.join()).map((r) => `the row at line ${r.line} names ${r.names.join(', ')} and its first cell starts with the anchor(s) ${r.anchors.join(', ') || 'none'}; <a id="NAME"></a> for each name, in order, is required`),
  ];
  return { faults, emitted: names.size, named: onRows.size, rows: rows.length, quoted: quoted.size };
}

/**
 * The FAIL lines the source prints without the guide's pointer: a string or
 * template holding `FAIL  ` (two spaces, a line's head) outside `failLine` in
 * `src/errors.ts`, unless the same template ends with `guidePointer(…)`.
 */
function pointerless(sources: ReadonlyArray<readonly [string, string]>): string[] {
  const out: string[] = [];
  for (const [f, t] of sources) {
    const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      const holds = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text.includes('FAIL  ') : ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].some((x) => x.includes('FAIL  ')) : false;
      if (holds) {
        const inFailLine = f === 'src/errors.ts' && ts.findAncestor(n, (a) => ts.isFunctionDeclaration(a) && a.name?.text === 'failLine') !== undefined;
        const last = ts.isTemplateExpression(n) ? n.templateSpans[n.templateSpans.length - 1] : undefined;
        const ends = last !== undefined && last.literal.text === '' && ts.isCallExpression(last.expression) && ts.isIdentifier(last.expression.expression) && last.expression.expression.text === 'guidePointer';
        if (!inFailLine && !ends) out.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        return;
      }
      n.forEachChild(visit);
    };
    visit(sf);
  }
  return out;
}


/** The text between `<!-- stable:<name> -->` and `<!-- /stable:<name> -->`, or null when either marker is missing. */
function stableBlock(doc: string, name: string): string | null {
  const open = `<!-- stable:${name} -->`;
  const close = `<!-- /stable:${name} -->`;
  const from = doc.indexOf(open);
  const to = from < 0 ? -1 : doc.indexOf(close, from + open.length);
  return from < 0 || to < 0 ? null : doc.slice(from + open.length, to);
}

const sortedUnique = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** What `cli.ts` exposes: the commands `main` dispatches and the ones `LATER` registers, and every flag it spells as a quoted literal. */
function cliSurface(cli: string): { commands: string[]; flags: string[] } {
  const dispatched = [...cli.matchAll(/if \(command === '([a-z][a-z-]*)'\) return cmd/g)].map((m) => m[1]);
  const later = /const LATER\b[^=]*=\s*\[([\s\S]*?)\];/.exec(cli);
  const registered = later === null ? [] : [...later[1].matchAll(/\[\s*'([a-z][a-z-]*)'/g)].map((m) => m[1]);
  return { commands: sortedUnique([...dispatched, ...registered]), flags: sortedUnique([...cli.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1])) };
}

/** `a` less `b`, each named with `what`. */
function oneWay(a: readonly string[], b: readonly string[], what: (x: string) => string): string[] {
  return a.filter((x) => !b.includes(x)).map(what);
}

/** Every difference between the page's command table and `cli.ts`, in both directions; empty when they agree. */
function commandDrift(cli: string, doc: string): string[] {
  const block = stableBlock(doc, 'commands');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->`];
  const rows = block.split('\n').filter((l) => l.startsWith('|') && !l.startsWith('| command |') && !l.startsWith('| ---'));
  const unread = rows.filter((l) => !/^\| (`[a-z][a-z-]*`|\(none\)) \|/.test(l));
  const commands = sortedUnique(rows.map((l) => /^\| `([a-z][a-z-]*)` \|/.exec(l)?.[1]).filter((c): c is string => c !== undefined));
  const flags = sortedUnique([...block.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map((m) => m[1]));
  const cliSide = cliSurface(cli);
  // TAKES is the parser's own flag table. Repeated modes share a command;
  // comfy's two subcommands keep separate rows.
  const listed = new Map<string, string[]>();
  for (const row of rows) {
    const command = /^\| `([a-z][a-z-]*)` \|/.exec(row)?.[1];
    if (command === undefined) continue;
    const key = command === 'comfy' ? `comfy ${/^\| `comfy` \| `([^`]+)`/.exec(row)?.[1] ?? ''}` : command;
    listed.set(key, sortedUnique([...(listed.get(key) ?? []), ...[...row.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map(m => m[1])]));
  }
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1];
  const pairFaults: string[] = takes === undefined ? ['cli.ts holds no readable TAKES table'] : [];
  for (const row of takes?.split('\n').filter(l => l.trim() !== '') ?? []) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) { pairFaults.push(`a TAKES row the reader cannot read: ${row.trim().slice(0, 60)}`); continue; }
    const command = parsed[1] ?? parsed[2];
    const accepted = sortedUnique([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map(m => m[1]));
    const named = listed.get(command) ?? [];
    pairFaults.push(
      ...oneWay(accepted, named, f => `command ${command} accepts ${f} and its row does not list it`),
      ...oneWay(named, accepted, f => `command ${command} lists ${f} and does not accept it`),
    );
  }
  return [
    ...pairFaults,
    ...unread.map((l) => `a row the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(cliSide.commands, commands, (c) => `command ${c} is in cli.ts and not in the table`),
    ...oneWay(commands, cliSide.commands, (c) => `command ${c} is in the table and not in cli.ts`),
    ...oneWay(cliSide.flags, flags, (f) => `flag ${f} is in cli.ts and not in the table`),
    ...oneWay(flags, cliSide.flags, (f) => `flag ${f} is in the table and not in cli.ts`),
  ];
}

function githubHeadingSlug(rawHeading: string): string {
  return rawHeading
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s/g, '-');
}

function skillRouterFaults(
  skillFile: string,
  skillText: string,
  cli: string,
  tracked: ReadonlyArray<readonly [string, string]>,
  shippedAllowlist: readonly string[],
): { commands: number; flags: number; links: number; faults: string[] } {
  const faults: string[] = [];
  const cliSide = cliSurface(cli);
  const validCommands = new Set<string>(cliSide.commands);
  const validFlags = new Set<string>(cliSide.flags);
  const commandFlags = new Map<string, Set<string>>();
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1] ?? '';
  for (const row of takes.split('\n').filter((l) => l.trim() !== '')) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) continue;
    const key = parsed[1] ?? parsed[2];
    const accepted = new Set([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1]));
    commandFlags.set(key, accepted);
    validCommands.add(key);
  }
  const trackedMap = new Map<string, string>(tracked);
  const isShipped = (p: string): boolean =>
    shippedAllowlist.some((entry) => {
      const clean = entry.replace(/\/+$/, '');
      return p === clean || p.startsWith(`${clean}/`);
    });

  // Skip YAML frontmatter on lines 1..closing `---`.
  const lines = skillText.split('\n');
  let bodyStart = 0;
  if (lines[0] === '---') {
    const closeIdx = lines.indexOf('---', 1);
    if (closeIdx > 0) bodyStart = closeIdx + 1;
  }
  const bodyLines = lines.map((l, i) => (i < bodyStart ? '' : l));
  const bodyJoined = bodyLines.join('\n');

  let commands = 0;
  let flags = 0;
  let links = 0;

  for (const m of bodyJoined.matchAll(/`([^`]+)`/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const span = m[1].replace(/\s+/g, ' ').trim();
    const spelled =
      /^(?:rig-parts\s+(comfy\s+[a-z][a-z-]*|[a-z][a-z-]*)\b|(comfy\s+[a-z][a-z-]*)\b|(?!rig-parts\b|npm\b|bun\b|bunx\b)([a-z][a-z-]*)(?=\s+--[a-z]))/.exec(
        span,
      );
    const cmd = spelled === null ? null : (spelled[1] ?? spelled[2] ?? spelled[3] ?? null);
    if (cmd !== null) {
      commands++;
      if (!validCommands.has(cmd)) {
        faults.push(
          `${skillFile}:${line} spells \`${span.startsWith('rig-parts') ? `rig-parts ${cmd}` : cmd}\`, and cli.ts offers ${[...validCommands].sort().join(', ')}`,
        );
      }
    }
    for (const fm of span.matchAll(/(?:^|\s)(--[a-z0-9][a-z0-9-]*)\b/g)) {
      const flag = fm[1];
      flags++;
      const cmdSet = cmd !== null ? commandFlags.get(cmd) : undefined;
      if (cmd !== null && cmdSet !== undefined && !cmdSet.has(flag)) {
        faults.push(
          `${skillFile}:${line} spells \`${flag}\` on \`${cmd.startsWith('comfy ') ? cmd : `rig-parts ${cmd}`}\`, which takes ${[...cmdSet].sort().join(', ')}`,
        );
      }
      if (!validFlags.has(flag)) {
        faults.push(`${skillFile}:${line} spells \`${flag}\`, and no rig-parts command takes that flag`);
      }
    }
  }

  for (const m of bodyJoined.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const href = m[1].trim();
    const repoMatch = /^https:\/\/github\.com\/rig-c\/parts\/blob\/main\/([^#]+)(?:#(.+))?$/.exec(href);
    const relMatch = /^https?:\/\//.test(href) ? null : /^([^#]+)(?:#(.+))?$/.exec(href);
    const resolved = repoMatch ?? relMatch;
    if (resolved === null) continue;
    links++;
    const targetPath = resolved[1];
    const anchor = resolved[2];
    const targetContent = trackedMap.get(targetPath);
    if (targetContent === undefined || !isShipped(targetPath)) {
      faults.push(`${skillFile}:${line} links \`${targetPath}\`, which is not a tracked and shipped file`);
      continue;
    }
    if (anchor !== undefined) {
      const slugs = new Set<string>();
      for (const tl of targetContent.split('\n')) {
        const hm = /^#{1,6}\s+(.*)$/.exec(tl);
        if (hm !== null) slugs.add(githubHeadingSlug(hm[1]));
        for (const am of tl.matchAll(/<a\s+id="([^"]+)"\s*><\/a>/g)) slugs.add(am[1]);
      }
      if (!slugs.has(anchor)) {
        faults.push(`${skillFile}:${line} links \`${targetPath}#${anchor}\`, and \`${targetPath}\` has no heading or anchor \`#${anchor}\``);
      }
    }
  }

  return { commands, flags, links, faults };
}

/** The quoted identifiers in a piece of source. */
const quotedNames = (src: string): string[] => [...src.matchAll(/'([A-Za-z_][A-Za-z0-9_]*)'/g)].map((m) => m[1]);

/** The text of the call whose `(` is at `open`, without its parentheses, or null when it never closes. */
function callArguments(src: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

/** A call's arguments split at its top-level commas. */
function topLevelArguments(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(args.slice(from, i));
      from = i + 1;
    }
  }
  out.push(args.slice(from));
  return out;
}

/**
 * The field names the config loader spells: every key list handed to `c.object(path, value, required, optional)`
 * in `src/config.ts`, with the constants those lists name resolved from their declarations — `TOP_KEYS`,
 * `GENERATION_REQUIRED`, a region's shape fields (`own`), and the required lists derived from `CONFIG_REQUIRES`.
 * A key list naming anything else is `unread`, so a new object check cannot pass unseen.
 */
function loaderFieldNames(src: string): { names: string[]; unread: string[]; calls: number } {
  const arrayOf = (name: string): string[] => quotedNames(new RegExp(`const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(src)?.[1] ?? '');
  const shapes = [...src.matchAll(/const own = ([^;]*);/g)].flatMap((m) => [...m[1].matchAll(/\[([^\]]*)\]/g)].flatMap((a) => quotedNames(a[1])));
  const requires = /CONFIG_REQUIRES\b[^=]*=\s*\{([^}]*)\}/.exec(src)?.[1] ?? '';
  const required = [...requires.matchAll(/'([A-Za-z_][\w.]*)'/g)].map((m) => m[1].split('.').pop() as string);
  const topKeys = arrayOf('CONFIG_SECTIONS').length > 0 ? arrayOf('CONFIG_SECTIONS') : arrayOf('TOP_KEYS');
  const resolves: Record<string, string[]> = { CONFIG_SECTIONS: topKeys, TOP_KEYS: topKeys, GENERATION_REQUIRED: arrayOf('GENERATION_REQUIRED'), own: shapes, required, sectionRequired: required };
  const glue = new Set(['door', 'filter', 'includes', 'k']);
  const names: string[] = [];
  const unread: string[] = [];
  let calls = 0;
  for (const m of src.matchAll(/\bc\.object\(/g)) {
    const args = callArguments(src, (m.index ?? 0) + m[0].length - 1);
    const lists = args === null ? null : topLevelArguments(args).slice(2);
    if (lists === null || lists.length !== 2) {
      unread.push(`a c.object call at offset ${m.index ?? 0} whose key lists cannot be read`);
      continue;
    }
    calls++;
    for (const list of lists) {
      names.push(...quotedNames(list));
      for (const id of list.replace(/'[^']*'/g, '').match(/[A-Za-z_$][\w$]*/g) ?? []) {
        if (id in resolves) names.push(...resolves[id]);
        else if (!glue.has(id)) unread.push(`a key list names ${id}, which this reader does not resolve: ${list.trim().slice(0, 60)}`);
      }
    }
  }
  return { names: sortedUnique(names), unread: sortedUnique(unread), calls };
}

/** Every difference between the page's config field list and the loader, in both directions; empty when they agree. */
function fieldDrift(loader: string, doc: string): string[] {
  const block = stableBlock(doc, 'config');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:config --> and <!-- /stable:config -->`];
  const lines = block.split('\n').filter((l) => l.trim() !== '');
  const unreadLines = lines.filter((l) => !l.startsWith('- **'));
  const listed = sortedUnique(lines.filter((l) => l.startsWith('- **')).flatMap((l) => [...l.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1])));
  const read = loaderFieldNames(loader);
  return [
    ...read.unread,
    ...unreadLines.map((l) => `a line of the list the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(read.names, listed, (f) => `field ${f} is in the loader and not in the list`),
    ...oneWay(listed, read.names, (f) => `field ${f} is in the list and not in the loader`),
  ];
}

/** The kept lines of `FORMER_NAME_LINES` whose file no longer holds them, so an allowance cannot outlive its line. */
function staleFormerNameLines(files: ReadonlyArray<readonly [string, string]>): string[] {
  return FORMER_NAME_LINES.filter(([file, line]) => !(files.find(([f]) => f === file)?.[1] ?? '').split('\n').includes(line)).map(([file, line]) => `${file}: ${line.trim()}`);
}

// ---------------------------------------------------------------------------
// the tally's own controls
// ---------------------------------------------------------------------------

function tallyPrefixCase(say: ReturnType<typeof counter>['say']): void {
  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({ key: 'alpha', ran: true, controls: 3, quiet: 0, headers: 1, fails: 0, returned: 0, names: [], skips: [], ...over });
  const gutter = (...words: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  // RT14 — issue #516: one case prefix, one suite. Planted: beta prints IN01 beside alpha's IN01 and IN02 (#378's
  // collision). Clean: alpha prints IF01 and IF02, beta IN01, and a crash line with no number (SUITE_CRASHED[beta])
  // has no prefix. RT05 holds the live tally of every suite run before this one to the same rule.
  const shared = tallyFaults([block({ names: ['IN01_A', 'IN02_B'] }), block({ key: 'beta', controls: 1, names: ['IN01_C'] })], gutter('PASS', 'PASS', 'PASS', 'PASS'), 4);
  const apart = tallyFaults([block({ names: ['IF01_A', 'IF02_B'] }), block({ key: 'beta', controls: 2, names: ['IN01_C', 'SUITE_CRASHED[beta]'] })], gutter('PASS', 'PASS', 'PASS', 'PASS', 'PASS'), 5);
  say(
    'RT14_A_CASE_PREFIX_TWO_SUITES_PRINT_FAULTS_NAMING_BOTH_AND_PREFIXES_EACH_SUITE_OWNS_DO_NOT',
    shared.length === 1 &&
      shared[0] === 'the case prefix "IN" is printed by 2 suites — alpha (first IN01), beta (first IN01); one prefix belongs to one suite, so rename the cases of every suite but one' &&
      apart.length === 0 &&
      casePrefix('PR525_X') === 'PR' &&
      casePrefix('SUITE_CRASHED[x]') === null,
    `planted: ${shared.join('; ') || 'no fault'}; clean: ${apart.length === 0 ? 'no fault' : apart.join('; ')}`,
    'issue #516: #378\'s suite first printed IN01–IN05 beside the inputs suite\'s IN01–IN10, and only a rename after the full run found it; the tally is the one place that reads every suite\'s case lines, so it refuses a prefix two suites print, by name, with no exception kept by hand',
  );

}

function runPreTallySuite(live: RunTally): number {
  section('run-tally: pre ownership rule, accounting and memory');
  const { say, bad } = counter();
  const faults = tallyFaults(live.blocks, live.gutter, live.total);
  say('RT05_THE_LIVE_TALLY_ACCOUNTS_FOR_EVERY_SUITE_SO_FAR_AND_REFUSES_AN_UNKNOWN_KEY',
    faults.length === 0 && live.blocks.length > 0,
    faults.join('; ') || 'selected pre forms account for their emitted case lines',
    'the same tally checks worker return counts, prefixes, gutter words and per-member floors');
  tallyPrefixCase(say);
  const peak = selftestPeakVerdict([finishSelftestPeak?.() ?? '']);
  if (peak.status === 'skip') console.log(`  SKIP  RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT: ${peak.detail}`);
  else say('RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT', peak.status === 'pass', peak.detail,
    'sampled test family RSS must fit the same six GiB limit; unavailable is never PASS');
  return bad();
}

function runMeasurementControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const why = 'issue #1045: private unit measurements preserve the case replay; missing coverage is explicit.';
  const nested = phaseRecord([
    { phase: 'fixture', label: 'outer', began: 1, ended: 9 },
    { phase: 'producer', label: 'inner', began: 3, ended: 7 },
    { phase: 'assertion', label: 'overlap', began: 6, ended: 10 },
  ], 12);
  say('RT25_PHASE_OVERLAPS_HAVE_ONE_OWNER_AND_KEEP_UNCLASSIFIED_TIME',
    nested.exclusiveMs.fixture === 2 && nested.exclusiveMs.producer === 3 && nested.exclusiveMs.assertion === 4 &&
    nested.exclusiveMs.unclassified === 3 && Object.values(nested.exclusiveMs).reduce((a, b) => a + b, 0) === 12,
    JSON.stringify(nested.exclusiveMs), why);
  const empty = phaseRecord([], 12);
  const legacy = unitMeasurement({ key: 'png', status: 0, stdout: '', stderr: '', result: null });
  say('RT26_MISSING_PHASE_AND_FAMILY_COVERAGE_IS_UNMEASURED',
    Object.values(empty.coverage).every(x => x === 'UNMEASURED') && empty.exclusiveMs.unclassified === 12 &&
    legacy.family.status === 'UNMEASURED' && legacy.family.bytes === null && 'status' in legacy.phases && legacy.phases.status === 'UNMEASURED',
    JSON.stringify({ coverage: empty.coverage, family: legacy.family.status, phases: legacy.phases }), why);
  const units = runUnits(SUITES.map(([key]) => key), []);
  if (typeof units === 'string') throw new Error(units);
  const records: ShardRecord[] = SHARDS.map(([shard, keys]) => ({ spec: SHARD_RECORD_SPEC, shard, jobs: 1, cores: 1,
    units: keys.map(key => ({ key, status: 0, stdout: '', stderr: '', result: null, began: 0, ended: 1,
      measurement: unitMeasurement({ key, status: 0, stdout: '', stderr: '', result: null }) })) }));
  const missing = structuredClone(records); missing[0].units.pop();
  const twice = structuredClone(records); twice[0].units.push(twice[0].units[0]);
  const attachDir = temp('measurement-attach');
  let attached: ShardRecord | string;
  try {
    const fixture = `import {launchWorker} from ${JSON.stringify(join(ROOT, 'selftest.ts'))};
const run=await launchWorker('png',null,${JSON.stringify(attachDir)});
console.log(JSON.stringify({spec:${JSON.stringify(SHARD_RECORD_SPEC)},shard:'1',jobs:1,cores:1,units:[{...run,began:0,ended:1}]}));`;
    const child = spawnSync(process.execPath, ['-e', fixture], { encoding: 'utf8', timeout: 10000 });
    attached = child.status === 0 ? parseShardRecord(child.stdout) : 'attachment fixture did not complete';
  } finally { rmSync(attachDir, { recursive: true, force: true }); }
  const droppedAttach = structuredClone(records[0]);
  delete droppedAttach.units[0].measurement;
  const droppedAttachVerdict = parseShardRecord(JSON.stringify(droppedAttach));
  say('RT27_UNIT_MEASUREMENT_INVENTORY_REQUIRES_EVERY_REGISTERED_UNIT_ONCE',
    typeof attached !== 'string' && attached.units[0]?.status === 0 && attached.units[0]?.measurement !== undefined &&
    typeof droppedAttachVerdict === 'string' && droppedAttachVerdict.includes('lacks its required measurement') &&
    shardFaults(SHARDS, units).length === 0 && recordFaults(records, SHARDS, units).length === 0 &&
    recordFaults(missing, SHARDS, units).length > 0 && recordFaults(twice, SHARDS, units).length > 0 &&
    records.flatMap(r => r.units).every(u => u.measurement?.unit === u.key && u.measurement.suite === u.key.split('@')[0]),
    `${units.length} registered units, ${caseGroupClause()}; actual attach ${typeof attached === 'string' ? attached : 'present'}; dropped attach ${typeof droppedAttachVerdict === 'string' ? droppedAttachVerdict : 'ACCEPTED'}; missing and duplicate records refused`, why);
  const legacyRecord = parseShardRecord(JSON.stringify({ spec: LEGACY_SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: records[0].units.map(({ measurement: _measurement, ...unit }) => unit) }));
  const corrupt = structuredClone(records[0]);
  corrupt.units[0].measurement!.family.bytes = 0;
  const invalidRecord = parseShardRecord(JSON.stringify(corrupt));
  const forged = { ...nested, exclusiveMs: { ...nested.exclusiveMs, fixture: 8 } };
  const variants = unitMeasurement({ key: 'png', status: 0, stdout: '  PASS  PN01_CASE[a]\n  PASS  PN01_CASE[b]\n  FAIL  PN02_OTHER: error\n', stderr: '', result: null });
  say('RT29_MEASUREMENT_READER_REJECTS_FORGED_TOTALS_AND_PRESERVES_LEGACY_COVERAGE',
    variants.caseIds.join(',') === 'PN01_CASE[a],PN01_CASE[b],PN02_OTHER' &&
    measurementPayloadValid(unmeasuredFamily(), nested) && !measurementPayloadValid(unmeasuredFamily(), forged) &&
    typeof legacyRecord !== 'string' && legacyRecord.units.every(u => u.measurement?.family.status === 'UNMEASURED') &&
    typeof invalidRecord === 'string' && invalidRecord.includes('invalid measurement payload'),
    `case identities ${variants.caseIds.join(",")}; legacy missing coverage retained; forged overlap totals and zero-valued unmeasured memory refused: ${typeof invalidRecord === 'string'}`, why);
  const dir = temp('unit-measurement');
  try {
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT28_CHILD_HELD_ALLOCATION_RAISES_THE_UNIT_FAMILY_PEAK: UNMEASURED; Linux /proc is required');
    } else {
      const control = spawnSync(process.execPath, [join(ROOT, 'scripts/selftest_measure.ts'), '--allocation-control', dir], { encoding: 'utf8', timeout: 15000 });
      const [low, high] = JSON.parse(control.stdout || '[]') as FamilyPeak[];
      say('RT28_CHILD_HELD_ALLOCATION_RAISES_THE_UNIT_FAMILY_PEAK',
        control.status === 0 && low?.status === 'MEASURED' && high?.status === 'MEASURED' &&
        high.holders.length >= 2 && (high.bytes ?? 0) - (low.bytes ?? 0) > 64 * 1024 ** 2 &&
        high.holders.some(h => h.bytes > 96 * 1024 ** 2),
        JSON.stringify({ exit: control.status, low, high }), why);
    }
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT30_MEASUREMENT_THROWS_SETTLE_THE_WORKER_WITH_NAMED_UNMEASURED_COVERAGE: UNMEASURED; Linux /proc is required for the stop-write plant');
    } else {
      const finishFixture = `import {mkdirSync} from 'node:fs';
  import {launchWorker} from ${JSON.stringify(join(ROOT, 'selftest.ts'))};
  import {observeFamily,observerPids} from ${JSON.stringify(join(ROOT, 'scripts/selftest_measure.ts'))};
  const rows=[];
  const deadline=setTimeout(()=>process.exit(9),5000);
  for (const kind of ['stop','builder']) {
   const path=${JSON.stringify(dir)}+'/'+kind; mkdirSync(path);
   const measure=kind==='builder'?()=>{throw new Error('PLANTED_UNIT_MEASUREMENT');}:undefined;
   const observe=kind==='stop'?(pid,file)=>{const finish=observeFamily(pid,file);mkdirSync(file+'.stop');return finish;}:undefined;
   const run=await launchWorker('png',null,path,false,measure,observe);
   rows.push({kind,returned:JSON.parse(run.result??'null')?.returned,measurement:run.measurement});
  }
  clearTimeout(deadline); console.log(JSON.stringify({rows,observers:observerPids.size}));`;
      const completed = spawnSync(process.execPath, ['-e', finishFixture], { encoding: 'utf8', timeout: 10000 });
      const finished = JSON.parse(completed.stdout || '{}') as { rows?: Array<{ kind: string; returned: number; measurement: UnitMeasurement }>; observers?: number };
      say('RT30_MEASUREMENT_THROWS_SETTLE_THE_WORKER_WITH_NAMED_UNMEASURED_COVERAGE',
        completed.status === 0 && finished.observers === 0 && finished.rows?.length === 2 &&
        finished.rows.every(row => row.returned === 0 && row.measurement.family.status === 'UNMEASURED' &&
          'status' in row.measurement.phases && row.measurement.phases.status === 'UNMEASURED' &&
          row.measurement.error?.includes(row.kind === 'stop' ? 'EISDIR' : 'PLANTED_UNIT_MEASUREMENT')),
        JSON.stringify({ exit: completed.status, ...finished }), why);
    }
    if (process.platform !== 'linux') {
      console.log('  SKIP  RT31_OBSERVERS_ARE_EXCLUDED_FROM_THE_SHARD_PEAK: UNMEASURED; Linux /proc is required');
    } else {
      // Fixed before the control's first measurement. Four real observers make an inclusion mutant exceed this band.
      const noiseBand = 16 * 1024 ** 2;
      const observerFixture = `import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {familyRows,observerPids,observeFamily} from ${JSON.stringify(join(ROOT, 'scripts/selftest_measure.ts'))};
${selftestFamilyRss.toString()}
${selftestPeakFinish.toString()}
${startSelftestPeak.toString()}
const baseline=startSelftestPeak(observerPids); await Bun.sleep(450); baseline();
const observers=Array.from({length:4},(_,i)=>observeFamily(process.pid,${JSON.stringify(dir)}+'/observer-'+i));
await Bun.sleep(250);
const observed=startSelftestPeak(observerPids); await Bun.sleep(650); observed();
console.log(JSON.stringify({registered:observerPids.size}));
await Promise.all(observers.map(finish=>finish()));
if(observerPids.size!==0)process.exit(3);`;
      const observed = spawnSync(process.execPath, ['-e', observerFixture], { encoding: 'utf8', timeout: 15000 });
      const peaks = [...observed.stderr.matchAll(/family_rss_bytes=(\d+)/g)].map(m => Number(m[1]));
      const registration = JSON.parse(observed.stdout || '{}') as { registered?: number };
      say('RT31_OBSERVERS_ARE_EXCLUDED_FROM_THE_SHARD_PEAK',
        observed.status === 0 && registration.registered === 4 && peaks.length === 2 && Math.abs(peaks[1] - peaks[0]) <= noiseBand,
        JSON.stringify({ exit: observed.status, registered: registration.registered, peaks, noiseBand }), why);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Synthetic receipt times exercise reporting and refusal without a timed producer. */
function runValidationProducerControls(say: FixtureCaseReporter): void {
  const dir = temp('producer-stream-controls');
  const errors: string[] = [];
  const printError = console.error;
  let over: string | null = null;
  let continued: string | null = null;
  let streams: ValidationStream[] = [];
  try {
    console.error = (...values: unknown[]): void => { errors.push(values.map(String).join(' ')); };
    const limit = join(dir, 'individual');
    validationProducerReceipt(limit, 'boundary', 60, 0);
    over = threw(() => validationProducerReceipt(limit, 'planted-slow', 60.001, 0));
    continued = threw(() => validationProducerReceipt(limit, 'after-slow', 1, 0));
    for (const shard of ['1', '2', '3', '4']) {
      const cache = join(dir, 'shard-' + shard);
      mkdirSync(cache, { recursive: true });
      // Recorded sample rows retain the legacy receipt shape as well.
      writeFileSync(join(cache, 'build-times.jsonl'), JSON.stringify({ variant: 'standard', seconds: 50, exit: 0 }) + '\n');
      for (const label of ['a', 'b', 'c']) validationProducerReceipt(cache, label, 50, 0);
    }
    streams = validationStreams(dir);
  } finally {
    console.error = printError;
    rmSync(dir, { recursive: true, force: true });
  }
  say('RT32_ONLY_AN_INDIVIDUAL_PRODUCER_OVER_SIXTY_SECONDS_FAILS_BY_IDENTITY',
    over?.includes('label planted-slow, variant planted-slow, kind feature-producer, seconds 60.001') === true && continued === null && errors.length === 15,
    `sixty-second boundary accepted; over-limit refusal ${over}; next receipt ${continued ?? 'accepted'}`,
    'synthetic receipt durations, with the same individual guard used by sample builds and feature producers');
  const text = validationStreamSummary(streams);
  const records = streams.map(stream => parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC,
    shard: stream.shard.slice('shard-'.length), jobs: 1, cores: 1, units: [], producerStreams: [stream] })));
  const replayed = records.flatMap(record => typeof record === 'string' ? [] : record.producerStreams ?? []);
  const damaged = structuredClone(streams);
  damaged[0].sample_seconds++;
  const forged = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: [], producerStreams: [damaged[0]] }));
  const wrongShard = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: 'other', jobs: 1, cores: 1, units: [], producerStreams: [streams[0]] }));
  say('RT33_LONG_STREAMS_REMAIN_MEASURED_AND_SURVIVE_SHARD_RECORD_REPLAY',
    streams.length === 4 && streams.every(stream => stream.sample_count === 1 && stream.feature_count === 3 &&
      stream.sample_seconds === 50 && stream.feature_seconds === 150 && stream.total_seconds === 200) &&
      records.every(record => typeof record !== 'string') && validationStreamSummary(replayed) === text &&
      forged === 'producerStreams does not account for its producer rows' &&
      wrongShard === 'producerStreams names another shard' && !text.includes('shard_limit'),
    text,
    'four recorded synthetic shards each sum past the former stream budget while every producer stays below sixty seconds; changed totals are refused');
}

function runTallySuite(live: RunTally, peakLines: (() => readonly string[]) | null = null): number {
  section('run-tally: the floor, planted');
  // What the run had printed when this suite began: this suite's own cases are
  // not in a block until it returns, so the live check reads the run up to here.
  const before = live.total;
  const gutterBefore = new Map(live.gutter);
  const { say, bad } = counter();
  const block = (over: Partial<SuiteBlock>): SuiteBlock => ({ key: 'alpha', ran: true, controls: 3, quiet: 0, headers: 1, fails: 0, returned: 0, names: [], skips: [], ...over });
  const gutter = (...words: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  const healthy = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS'), 3);
  const empty = tallyFaults([block({ controls: 0 }), block({ key: 'beta' })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT01_A_SUITE_THAT_RAN_AND_PRINTED_NO_CASE_FAULTS_WHILE_A_HEALTHY_ONE_DOES_NOT',
    healthy.length === 0 && empty.length === 1 && empty[0].includes('"alpha"'),
    `healthy: ${healthy.length === 0 ? 'no fault' : healthy.join('; ')}; a suite with no cases beside one with three: ${empty.join('; ')}`,
    'the floor is per suite; a floor on the sum is how a suite that went to zero stays hidden behind the others',
  );

  const outside = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS', 'PASS'), 4);
  const unknownWord = tallyFaults([block({})], gutter('PASS', 'PASS', 'PASS', 'WARN'), 3);
  const nothing = tallyFaults([block({ ran: false, controls: 0, quiet: 1 })], gutter('SKIP'), 0);
  say(
    'RT02_UNWRAPPED_LINES_AN_UNKNOWN_GUTTER_WORD_AND_AN_EMPTY_SCAN_EACH_FAULT',
    outside.some((f) => f.includes('outside every tallied suite')) && unknownWord.some((f) => f.includes('"WARN"')) && nothing.some((f) => f.includes('matched nothing')),
    `${outside.join('; ')} | ${unknownWord.join('; ')} | ${nothing.join('; ')}`,
    'a scanner that stops matching goes quiet, not red, unless the run refuses what it cannot account for',
  );

  const lying = tallyFaults([block({ fails: 1, returned: 0 })], gutter('PASS', 'PASS', 'FAIL'), 3);
  const claiming = tallyFaults([block({ fails: 0, returned: 2 })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT03_A_RETURNED_COUNT_THAT_DISAGREES_WITH_THE_FAIL_LINES_FAULTS_BOTH_WAYS',
    lying.length === 1 && lying[0].includes('printed 1 FAIL') && claiming.length === 1 && claiming[0].includes('handed back 2'),
    `${lying[0] ?? 'no fault'} | ${claiming[0] ?? 'no fault'}`,
    'below the lines is the dangerous direction — a FAIL printed and a green exit',
  );

  const skipped = tallyFaults([block({}), block({ key: 'beta', ran: false, controls: 0, quiet: 1 })], gutter('PASS', 'PASS', 'PASS', 'SKIP'), 3);
  const blank = tallyFaults([block({}), block({ key: 'beta', ran: false, controls: 0, headers: 0 })], gutter('PASS', 'PASS', 'PASS'), 3);
  say(
    'RT04_A_SKIPPED_SUITE_THAT_SAYS_SO_IS_NOT_A_FAULT_AND_ONE_THAT_LEAVES_A_BLANK_IS',
    skipped.length === 0 && blank.length === 1 && blank[0].includes('opened no section'),
    `a suite that opened its section and printed SKIP: ${skipped.length === 0 ? 'no fault' : skipped.join('; ')}; one that printed nothing: ${blank[0] ?? 'no fault'}`,
    'the negative control is the load-bearing half: a floor that refused every skipped suite would refuse the corpus suite on every public run',
  );

  const liveFaults = tallyFaults(live.blocks, gutterBefore, before);
  const asked = threw(() => live.countOf('a-suite-nobody-ran'));
  say(
    'RT05_THE_LIVE_TALLY_ACCOUNTS_FOR_EVERY_SUITE_SO_FAR_AND_REFUSES_AN_UNKNOWN_KEY',
    liveFaults.length === 0 && live.blocks.length > 0 && asked !== null,
    `${live.blocks.length} suite(s) tallied before this one, ${liveFaults.length === 0 ? 'no fault' : liveFaults.join('; ')}; asking for a suite that never ran: ${asked ?? 'answered'}`,
    'the summary asks the tally for its figures, so the tally must refuse a figure no suite produced',
  );

  // Issue #99: the suites run in workers and the parent replays what each printed. A worker that cannot
  // account for its suite has to become a named FAIL rather than a suite that printed nothing and passed.
  const worker = (over: Partial<WorkerRun>): WorkerRun => ({ key: 'alpha', status: 0, stdout: '── alpha ──\n  PASS  A01\n', stderr: '', result: JSON.stringify({ key: 'alpha', returned: 0 }), ...over });
  const replay = (run: WorkerRun | undefined): { lines: string[]; value: number | null | string } => {
    const lines: string[] = [];
    try {
      return { lines, value: replayWorker('alpha', run, (l) => lines.push(l), () => {}) };
    } catch (err) {
      return { lines, value: (err as Error).message };
    }
  };
  const stageFaults = assembleStageControlFaults();
  const fine = replay(worker({}));
  const hole = replay(worker({ result: JSON.stringify({ key: 'alpha', returned: null }), stdout: '── alpha ──\n  SKIP  nothing\n' }));
  const plants: Array<[string, { lines: string[]; value: number | null | string }, string]> = [
    ['no worker ran it', replay(undefined), 'no worker ran the suite "alpha"'],
    ['it wrote no result', replay(worker({ status: 1, result: null, stderr: 'killed\n' })), 'exited 1 without writing its result: killed'],
    ["another suite's result", replay(worker({ result: JSON.stringify({ key: 'beta', returned: 0 }) })), 'wrote the result of the suite "beta"'],
    ['it exited 1 after its result', replay(worker({ status: 1 })), 'wrote its result and exited 1'],
    ['a count that is no count', replay(worker({ result: JSON.stringify({ key: 'alpha', returned: -1 }) })), 'handed back -1'],
    ['the suite threw', replay(worker({ result: JSON.stringify({ key: 'alpha', crash: 'Error: boom' }) })), 'threw in its worker'],
  ];
  const missed = plants.filter(([, r, want]) => !(typeof r.value === 'string' && r.value.includes(want)));
  say(
    'RT06_A_WORKER_THAT_CANNOT_ACCOUNT_FOR_ITS_SUITE_THROWS_AND_A_HEALTHY_ONE_REPLAYS_ITS_LINES_AND_ITS_COUNT',
    stageFaults.length === 0 && fine.value === 0 && fine.lines.join('\n') === '── alpha ──\n  PASS  A01' && hole.value === null && hole.lines.length === 2 && missed.length === 0 && plants[1][1].lines.length === 2,
    `healthy -> ${fine.lines.length} line(s), count ${String(fine.value)}; a skip -> ${String(hole.value)}; ${plants.map(([what, r]) => `${what} -> ${typeof r.value === 'string' ? r.value : `NOT refused (${String(r.value)})`}`).join('; ')}${stageFaults.length === 0 ? '' : '; stage controls: ' + stageFaults.join('; ')}`,
    'issue #99: a suite run in another process is only as good as its accounting, and a throw here is what RunTally.of prints as the suite\'s SUITE_CRASHED FAIL line; the lines printed before the worker failed are still replayed, as an in-process suite\'s are before it throws',
  );

  const keys = SUITES.map(([k]) => k);
  const order = dispatchOrder(keys, STARTED_FIRST);
  const misspelt = dispatchOrder(keys, [...STARTED_FIRST, 'readme_loop']);
  const doubled = dispatchOrder(keys, [STARTED_FIRST[0], STARTED_FIRST[0]]);
  const once = typeof order !== 'string' && order.length === keys.length && keys.every((k) => order.filter((o) => o === k).length === 1);
  say(
    'RT07_THE_DISPATCH_STARTS_EVERY_SUITE_ONCE_AND_REFUSES_A_FIRST_STARTED_NAME_THAT_IS_NO_SUITE',
    once && typeof misspelt === 'string' && misspelt.includes('"readme_loop"') && typeof doubled === 'string' && doubled.includes('twice'),
    `${typeof order === 'string' ? order : `${order.length} suite(s) started for ${keys.length} in the run, each ${once ? 'once' : 'NOT once'}, first ${order.slice(0, STARTED_FIRST.length).join(', ')}`}; a misspelt name -> ${typeof misspelt === 'string' ? misspelt : 'accepted'}; a name twice -> ${typeof doubled === 'string' ? doubled : 'accepted'}`,
    'the order is scheduling only, so a wrong name never fails a control — which is why it must be refused by name: otherwise it costs exactly the time it was written to buy, and says nothing',
  );

  const liveKeys = live.blocks.map((b) => b.key);
  const liveSet = suiteSetFaults(liveKeys, keys);
  const dropped = suiteSetFaults(liveKeys.filter((k) => k !== 'png'), keys);
  const swapped = suiteSetFaults([liveKeys[1], liveKeys[0], ...liveKeys.slice(2)], keys);
  const stray = suiteSetFaults([...liveKeys, 'gamma'], keys);
  say(
    'RT08_THE_TALLIED_SUITES_ARE_EVERY_SUITE_OF_THE_RUN_IN_ORDER_AND_A_DROPPED_ONE_FAULTS',
    liveSet.length === 0 && dropped.length === 1 && dropped[0].includes('"png"') && swapped.length === 1 && swapped[0].includes('not in the order') && stray.length === 1 && stray[0].includes('"gamma"'),
    `the ${liveKeys.length} suite(s) tallied before this one against the run's ${keys.length}: ${liveSet.length === 0 ? 'no fault' : liveSet.join('; ')}; png dropped -> ${dropped.join('; ') || 'no fault'}; the first two swapped -> ${swapped.join('; ') || 'no fault'}; an extra suite -> ${stray.join('; ') || 'no fault'}`,
    'issue #99: the union of what the workers ran must be the whole run; a suite nobody dispatched and nobody replayed leaves no line at all, so its absence is held against the list of suites rather than against what was printed',
  );

  // Issue #395: CI runs the units in three shard jobs and `test` merges their records. The partition is held to every
  // unit of this tree once; the plants take one example unit out of every shard, put it in a second, and name a unit
  // that does not exist.
  const units = runUnits(keys, []);
  const unitList = typeof units === 'string' ? [] : units;
  const placed = typeof units === 'string' ? [units] : shardFaults(SHARDS, unitList);
  const plantUnit = unitList.filter((u) => u.includes(UNIT_MARK) && !u.endsWith(`${UNIT_MARK}${END_UNIT}`)).at(-1) ?? unitList.at(-1) ?? 'tree';
  const home = SHARDS.findIndex(([, us]) => us.includes(plantUnit));
  const second = SHARDS.findIndex((_, i) => i !== home);
  const unplaced = shardFaults(SHARDS.map(([n, us]) => [n, us.filter((u) => u !== plantUnit)] as const), unitList);
  const twicePlaced = shardFaults(SHARDS.map(([n, us], i) => [n, i === second ? [...us, plantUnit] : us] as const), unitList);
  const noUnit = shardFaults(SHARDS.map(([n, us], i) => [n, i === 0 ? [...us, 'readme_loop@demo'] : us] as const), unitList);
  // Issue #1456: every case-group suite's first group, taken out of every shard, is named as unplaced.
  const groupPlants = Object.entries(CASE_GROUP_UNITS).map(([key, groups]) => {
    const unit = `${key}${UNIT_MARK}${groups[0]}`;
    const faults = shardFaults(SHARDS.map(([n, us]) => [n, us.filter((u) => u !== unit)] as const), unitList);
    return { unit, fired: unitList.includes(unit) && faults.length === 1 && faults[0].includes(`"${unit}" is in no shard`) };
  });
  say(
    'RT09_EVERY_UNIT_OF_THE_RUN_IS_IN_EXACTLY_ONE_SHARD_AND_ONE_IN_NONE_OR_IN_TWO_FAULTS',
    placed.length === 0 &&
      groupPlants.length === Object.keys(CASE_GROUP_UNITS).length &&
      groupPlants.every((g) => g.fired) &&
      unitList.length >= keys.length &&
      unplaced.length === 1 &&
      unplaced[0].includes(`"${plantUnit}" is in no shard`) &&
      twicePlaced.length === 1 &&
      twicePlaced[0].includes(`"${plantUnit}" is placed 2 times`) &&
      noUnit.length === 1 &&
      noUnit[0].includes('"readme_loop@demo"'),
    `${unitList.length} unit(s) for ${keys.length} suite(s) (${SPLIT_SUITES.filter((key) => CASE_GROUP_UNITS[key] === undefined).join(', ')} split by sample; ${caseGroupClause()}) over ${SHARDS.length} shard(s): ${placed.length === 0 ? 'every unit once' : placed.join('; ')}; ${plantUnit} taken out of every shard -> ${unplaced.join('; ') || 'no fault'}; placed in a second shard -> ${twicePlaced.join('; ') || 'no fault'}; a unit that does not exist -> ${noUnit.join('; ') || 'no fault'}; a case group taken out -> ${groupPlants.map((g) => `${g.unit} ${g.fired ? 'named' : 'NOT NAMED'}`).join(', ')}`,
    "issue #395: a unit added to the run — a new example adds one to each split suite — and to no shard would be run by no CI job and leave no line; one in two shards would be counted twice. Every run, whole or sharded, holds the partition to the tree's units",
  );

  // The merge: the shards' records together must be every unit once. The healthy set is the partition itself; the
  // plants drop the same unit from its record and record it a second time, at the function and through a real
  // `--merge` run in a child process, which must exit 2 naming the unit before it replays anything.
  const recorded = (shard: string, us: readonly string[]): ShardRecord => ({
    spec: LEGACY_SHARD_RECORD_SPEC,
    shard,
    jobs: 1,
    cores: 1,
    units: us.map((u) => ({ key: u, status: 0, stdout: '', stderr: '', result: JSON.stringify({ key: u, returned: 0 }), began: 0, ended: 0 })),
  });
  const healthyRecords = SHARDS.map(([n, us]) => recorded(n, us));
  const dropRecord = healthyRecords.map((r) => ({ ...r, units: r.units.filter((u) => u.key !== plantUnit) }));
  const dupRecord = healthyRecords.map((r, i) => (i === second ? { ...r, units: [...r.units, ...recorded(r.shard, [plantUnit]).units] } : r));
  const healthyMerge = recordFaults(healthyRecords, SHARDS, unitList);
  const missingAt = recordFaults(dropRecord, SHARDS, unitList);
  const twiceAt = recordFaults(dupRecord, SHARDS, unitList);
  const shardGone = recordFaults(healthyRecords.slice(1), SHARDS, unitList);
  const unreadable = parseShardRecord(JSON.stringify({ spec: SHARD_RECORD_SPEC, shard: '1', jobs: 1, cores: 1, units: [{ key: plantUnit }] }));
  const mergeDir = temp('merge-plant');
  const mergeChild = (label: string, set: readonly ShardRecord[]): { status: number | null; err: string } => {
    const d = join(mergeDir, label);
    mkdirSync(d, { recursive: true });
    for (const r of set) writeFileSync(join(d, `shard-${r.shard}.json`), `${JSON.stringify(r)}\n`);
    const c = spawnSync(process.execPath, [join(ROOT, 'selftest.ts'), MERGE_FLAG, d], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return { status: c.status, err: `${c.stdout ?? ''}${c.stderr ?? ''}` };
  };
  let childMissing: { status: number | null; err: string };
  let childTwice: { status: number | null; err: string };
  try {
    childMissing = mergeChild('missing', dropRecord);
    childTwice = mergeChild('twice', dupRecord);
  } finally {
    rmSync(mergeDir, { recursive: true, force: true });
  }
  const wantMissing = `the unit "${plantUnit}" was recorded by no shard`;
  const wantTwice = `the unit "${plantUnit}" was recorded 2 times`;
  say(
    'RT10_THE_MERGE_REFUSES_A_UNIT_NO_SHARD_RECORDED_AND_ONE_RECORDED_TWICE',
    healthyMerge.length === 0 &&
      missingAt.some((f) => f.includes(wantMissing)) &&
      twiceAt.some((f) => f.includes(wantTwice)) &&
      shardGone.some((f) => f.includes(`the shard "${SHARDS[0][0]}" left no record`)) &&
      typeof unreadable === 'string' &&
      childMissing.status === 2 &&
      childMissing.err.includes(wantMissing) &&
      !childMissing.err.includes('── ') &&
      childTwice.status === 2 &&
      childTwice.err.includes(wantTwice) &&
      !childTwice.err.includes('── '),
    `the partition recorded as it stands -> ${healthyMerge.length === 0 ? 'no fault' : healthyMerge.join('; ')}; ${plantUnit} recorded by no shard -> ${missingAt.find((f) => f.includes(wantMissing)) ?? `NOT refused (${missingAt.join('; ') || 'no fault'})`}; recorded twice -> ${twiceAt.find((f) => f.includes(wantTwice)) ?? `NOT refused (${twiceAt.join('; ') || 'no fault'})`}; shard ${SHARDS[0][0]}'s record gone -> ${shardGone.find((f) => f.includes('left no record')) ?? 'NOT refused'}; a unit entry with no lines -> ${typeof unreadable === 'string' ? unreadable : 'read'}; ${MERGE_FLAG} in a child process: the unit missing -> exit ${childMissing.status}${childMissing.err.includes(wantMissing) ? ', named' : ', NOT named'}${childMissing.err.includes('── ') ? ', and it replayed a section' : ', nothing replayed'}; the unit twice -> exit ${childTwice.status}${childTwice.err.includes(wantTwice) ? ', named' : ', NOT named'}${childTwice.err.includes('── ') ? ', and it replayed a section' : ', nothing replayed'}`,
    "issue #395: `test` is the merge of the shard jobs' records, so the merge is where a unit nobody ran and a unit run twice must each go red — before a line is replayed, since a missing unit's lines would otherwise just be absent and a twice-run unit's counted twice",
  );

  // The replay of a split suite: its units' lines end to end in unit order, their failure counts summed; units that
  // all had nothing to read are a suite that did not run; units that disagree, or a unit with no worker, throw.
  const unitRun = (key: string, stdout: string, returned: number | null): WorkerRun => ({ key, status: 0, stdout, stderr: '', result: JSON.stringify({ key, returned }) });
  const twoUnits = ['alpha@a', 'alpha@end'];
  const joined: string[] = [];
  const sum = replayUnits('alpha', twoUnits, [unitRun('alpha@a', '── alpha ──\n  FAIL  A01: x\n', 1), unitRun('alpha@end', '  PASS  A02\n', 0)], (l) => joined.push(l), () => {});
  const none = replayUnits('alpha', twoUnits, [unitRun('alpha@a', '── alpha ──\n  SKIP  nothing\n', null), unitRun('alpha@end', '', null)], () => {}, () => {});
  const split = threw(() => replayUnits('alpha', twoUnits, [unitRun('alpha@a', '', 0), unitRun('alpha@end', '', null)], () => {}, () => {}));
  const gone = threw(() => replayUnits('alpha', twoUnits, [unitRun('alpha@a', '', 0), undefined], () => {}, () => {}));
  say(
    'RT11_A_SPLIT_SUITE_REPLAYS_ITS_UNITS_IN_ORDER_AND_SUMS_THEM_AND_UNITS_THAT_DISAGREE_THROW',
    sum === 1 && joined.join('\n') === '── alpha ──\n  FAIL  A01: x\n  PASS  A02' && none === null && split !== null && split.includes('disagree') && gone !== null && gone.includes('no worker ran the suite "alpha@end"'),
    `two units -> ${joined.length} line(s) in unit order, count ${String(sum)}; both with nothing to read -> ${String(none)}; one null beside one count -> ${split ?? 'accepted'}; the closing unit's worker absent -> ${gone ?? 'accepted'}`,
    "issue #395: a split suite is one block of the tally, so its units' lines are put end to end in the order a whole run prints them and its count is theirs; a unit that did not run beside one that did is not a skipped suite",
  );

  // Issue #500: the parent read the flags it knew and ignored every other word, so `--suite assemble` and `--only tree`
  // each ran every suite. Each command line below is run in a child process, which must refuse it by name and exit EX_USAGE
  // before a single section opens; the judges are held to forged runs of the old behaviour, which they must refuse.
  const child = (args: readonly string[], timeout: number): ChildRun => {
    const c = spawnSync(process.execPath, [join(ROOT, 'selftest.ts'), ...args], { encoding: 'utf8', maxBuffer: 1 << 26, timeout, killSignal: 'SIGKILL' });
    return { status: c.status, stdout: c.stdout ?? '', stderr: c.stderr ?? '' };
  };
  const stageRefusals = [
    [ASSEMBLE_STAGE_FLAG],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE99', '--result', 'unused.json'],
    [ASSEMBLE_STAGE_FLAG, 'no-such-example', 'AE01', '--result', 'unused.json'],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result'],
    [ASSEMBLE_STAGE_FLAG, 'demo', 'AE01', '--result', 'unused.json', '--result', 'again.json'],
  ].map((args) => refusalFaults(child(args, 30_000), 'ASSEMBLE_STAGE_SELECTOR:', 2));
  const refusedLines: Array<[readonly string[], string]> = [
    [['--unknown-flag'], '"--unknown-flag" is no flag of this run'],
    [['stray'], '"stray" follows no flag; this run takes no positional argument'],
    ...RUN_FLAGS.flatMap(([flag]): Array<[readonly string[], string]> => [
      [[flag], `${flag} needs a value`],
      [[flag, ''], `${flag} needs a value`],
      [[flag, ONLY_FLAG, 'png'], `${flag} needs a value`],
      [[flag, 'one', flag, 'two'], `${flag} was given twice`],
    ]),
    [[ONLY_FLAG, 'png', MERGE_FLAG, 'unused'], `${ONLY_FLAG} and ${SHARD_FLAG} or ${MERGE_FLAG}`],
    [[SHARD_FLAG, 'no-such-shard', RECORD_FLAG, 'unused.json'], 'is no shard; the shards are '],
    [[SHARD_FLAG, '1'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[MERGE_FLAG, 'unused', SHARD_FLAG, '1', RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [[MERGE_FLAG, 'unused', RECORD_FLAG, 'unused.json'], `${SHARD_FLAG} <name> takes ${RECORD_FLAG}`],
    [['--pre', '--unknown-flag'], '"--unknown-flag" is no flag of this run'],
    [['--pre', ONLY_FLAG, 'no-such-suite'], '"no-such-suite", which is no suite of this run; the suites are '],
    [['--pre', ONLY_FLAG, [...keys, TALLY_SUITE].join(',')], 'selftest:pre cannot select the full tree; its full verdict belongs to PR CI'],
    ...[ONLY_FLAG, SUMMARY_JSON_FLAG].flatMap((flag): Array<[readonly string[], string]> => [
      [['--pre', flag], `${flag} needs a value`],
      [['--pre', flag, ''], `${flag} needs a value`],
      [['--pre', flag, 'one', flag, 'two'], `${flag} was given twice`],
    ]),
    [[ONLY_FLAG, 'png,,tree'], 'holds an empty name between its commas'],
    [[ONLY_FLAG, 'png,png'], 'names the suite "png" twice'],
    [['--suite', 'assemble'], '"--suite" is no flag of this run'],
    [[ONLY_FLAG, 'no-such-suite'], '"no-such-suite", which is no suite of this run; the suites are '],
    [[ONLY_FLAG, 'png', SHARD_FLAG, SHARDS[0][0], RECORD_FLAG, 'unused.json'], `${ONLY_FLAG} and ${SHARD_FLAG} or ${MERGE_FLAG} each choose which suites run`],
  ];
  const refusedRuns = refusedLines.map(([args, want]) => [args, want, refusalFaults(child(args, 30_000), want)] as const);
  const pure = readRunArgs(['--suite', 'assemble'], RUN_FLAGS);
  const pureWhole = readRunArgs([CORPUS_FLAG, 'c', ONLY_FLAG, 'png'], RUN_FLAGS);
  const pureTwice = readRunArgs([ONLY_FLAG, 'png', ONLY_FLAG, 'tree'], RUN_FLAGS);
  // The mutant that drops the refusal: the old parent, which ran every suite and printed green.
  const oldWhole: ChildRun = { status: 0, stdout: '\n── png ──\n  PASS  PN01\n\nrig-parts selftest: green — 1 control(s) over 1 suite(s)\n', stderr: '' };
  const oldRefused = refusalFaults(oldWhole, refusedLines[0][1]);
  const oldUsageCode = refusalFaults({ status: 2, stdout: '', stderr: refusedLines[0][1] }, refusedLines[0][1]);
  say(
    'RT12_AN_UNKNOWN_FLAG_A_STRAY_WORD_AND_AN_UNKNOWN_SUITE_ARE_REFUSED_BY_NAME_BEFORE_ANY_SUITE_STARTS',
    stageRefusals.every((f) => f.length === 0) &&
    refusedRuns.every(([, , f]) => f.length === 0) &&
      Array.isArray(pure) &&
      pure.length === 2 &&
      pure[0].includes('"--suite"') &&
      pure[1].includes('"assemble" follows no flag') &&
      !Array.isArray(pureWhole) &&
      pureWhole.get(ONLY_FLAG) === 'png' &&
      Array.isArray(pureTwice) &&
      pureTwice.some((r) => r.includes('given twice')) &&
      oldRefused.length > 0 && oldUsageCode.some(fault => fault.includes(`not ${SELFTEST_USAGE_EXIT}`)),
    `${refusedRuns.map(([args, , f]) => `${args.join(' ')} -> ${f.length === 0 ? `exit ${SELFTEST_USAGE_EXIT}, named, no section opened` : f.join('; ')}`).join('; ')}; read: --suite assemble -> ${Array.isArray(pure) ? pure.join(' | ') : 'ACCEPTED'}; --only twice -> ${Array.isArray(pureTwice) ? pureTwice.join(' | ') : 'ACCEPTED'}; the old parent (every suite run, exit 0) -> ${oldRefused.join('; ') || 'NOT refused'}; former exit 2 -> ${oldUsageCode.join('; ')}${stageRefusals.every((f) => f.length === 0) ? '' : '; stage selectors: ' + stageRefusals.flat().join('; ')}`,
    'issue #500: a word the run does not read is a word the caller meant, and ignoring it ran the whole suite for every request of one — so it is refused by name, before a worker starts, rather than guessed at',
  );

  // Issue #500: `--only` is a PARTIAL run — the named suites run as they would in the whole run, every other suite opens
  // its section and prints one SKIP, and the run ends without the summary, on a line saying it was partial, exiting 2.
  const named = 'png';
  const partialRun = child([ONLY_FLAG, named], 120_000);
  const partialAt = partialFaults(partialRun, [named], [...keys, TALLY_SUITE]);
  const oldPartial = partialFaults({ ...oldWhole, stdout: [...keys, TALLY_SUITE].map((k) => `\n── ${k} ──\n  PASS  ${k}01`).join('\n') + `\n\nrig-parts selftest: green — ${keys.length + 1} control(s)\n` }, [named], [...keys, TALLY_SUITE]);
  const verdictGreen = partialVerdict([named], ['tree'], 3, 0);
  const verdictRed = partialVerdict([named], ['tree'], 3, 1);
  const verdictWhole = partialVerdict([...keys, TALLY_SUITE], [], 3, 0);
  say(
    'RT13_ONLY_RUNS_THE_NAMED_SUITE_SKIPS_EVERY_OTHER_BY_NAME_AND_EXITS_2_WHEN_GREEN_WITHOUT_THE_SUMMARY',
    partialAt.length === 0 &&
      oldPartial.length > 0 &&
      verdictGreen?.code === 2 &&
      verdictGreen.err === null &&
      verdictRed?.code === 1 &&
      verdictRed.err === 'rig-parts selftest: 1 control(s) failed' &&
      verdictRed.out.includes('PARTIAL') &&
      verdictWhole === null,
    `${ONLY_FLAG} ${named} in a child process -> exit ${partialRun.status ?? 'on a signal'}, ${partialAt.length === 0 ? `every other suite skipped by name, the PARTIAL line last, no summary` : partialAt.join('; ')}; the old parent (every suite run, the summary, exit 0) -> ${oldPartial.join('; ') || 'NOT refused'}; a red partial -> exit ${verdictRed?.code ?? 'none'}; ${ONLY_FLAG} naming every suite -> ${verdictWhole === null ? 'the whole run' : 'PARTIAL'}`,
    'issue #500: a partial green is a true statement about the suites it named and none about the tree, so it must never end the way the whole run ends — and a red found in part is still a red',
  );

  tallyPrefixCase(say);

  // RT15–RT17 — issue #725: `--summary-json <file>` writes a machine-readable summary derived from the same RunTally
  // that prints the console summary, with per-suite counts, skips, holes, partial flag and exit code.
  const allSuiteKeys = [...keys, TALLY_SUITE];
  const buildSyntheticFullTally = (withHoles: boolean): RunTally => {
    const t = new RunTally();
    for (let i = 0; i < allSuiteKeys.length; i++) {
      const k = allSuiteKeys[i];
      const liveBlock = live.blocks.find((b) => b.key === k);
      if (withHoles && k === 'corpus') {
        t.of(k, () => {
          t.observe(
            `── ${k} ──\n` +
              '  SKIP  no --corpus <dir>, no RIG_PARTS_CORPUS (or SPINE_PARTS_CORPUS) and no fetched examples/*/inputs\n' +
              '          ⚠️ This is a HOLE in this run, not a pass — no real layer set was read.',
          );
          return null;
        });
        continue;
      }
      const count = liveBlock !== undefined && liveBlock.ran && liveBlock.controls > 0 ? liveBlock.controls : 2;
      t.of(k, () => {
        t.observe(`── ${k} ──`);
        if (withHoles && k === 'cli') {
          t.observe(
            '  SKIP  CL213: no fetched examples/wind/inputs (painting.png + layers/{full,head}), so --write-config --from was not measured on the public example\n' +
              '          ⚠️ This is a HOLE in this run, not a pass — run `bun run fetch-examples` to measure issue #571 on the wind example.',
          );
        }
        for (let c = 1; c <= count; c++) t.observe(`  PASS  S${i}C${c}_OK`);
        return 0;
      });
    }
    return t;
  };
  const fullGreenTally = buildSyntheticFullTally(false);
  const greenPrinted: string[] = [];
  printGreenSummary(fullGreenTally, (l) => greenPrinted.push(l));
  const greenDoc = buildSummaryJson(fullGreenTally, null, [], 0);
  const greenAgree = summaryAgreementFaults(greenDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);

  const holeTally = buildSyntheticFullTally(true);
  const holePrinted: string[] = [];
  printGreenSummary(holeTally, (l) => holePrinted.push(l));
  const holeDoc = buildSummaryJson(holeTally, null, [], 0);
  const holeAgree = summaryAgreementFaults(holeDoc, holeTally, holePrinted.join('\n'), '', 0);

  const summaryDir = temp('summary-json');
  const partialJsonPath = join(summaryDir, 'partial-summary.json');
  let partialJsonRun: ChildRun = { status: null, stdout: '', stderr: '' };
  let partialDoc: SelftestSummaryJson | null = null;
  let partialJsonAgree: string[] = ['partial summary JSON was not written'];
  let shardSummaryRefusal: string[] = ['shard summary refusal did not run'];
  try {
    partialJsonRun = child([ONLY_FLAG, named, SUMMARY_JSON_FLAG, partialJsonPath], 120_000);
    if (existsSync(partialJsonPath)) {
      partialDoc = JSON.parse(readFileSync(partialJsonPath, 'utf8')) as SelftestSummaryJson;
      partialJsonAgree = summaryAgreementFaults(partialDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
    }
    shardSummaryRefusal = refusalFaults(
      child([SUMMARY_JSON_FLAG, join(summaryDir, 'unused.json'), SHARD_FLAG, SHARDS[0][0], RECORD_FLAG, join(summaryDir, 'rec.json')], 30_000),
      `${SUMMARY_JSON_FLAG} and ${SHARD_FLAG}`,
    );
  } finally {
    rmSync(summaryDir, { recursive: true, force: true });
  }
  const partialJsonAt = partialFaults(partialJsonRun, [named], allSuiteKeys);
  say(
    'RT15_SUMMARY_JSON_AGREES_WITH_PRINTED_SUMMARY_ON_FULL_HOLE_AND_PARTIAL_RUNS',
    greenAgree.length === 0 &&
      greenDoc.exit === 0 &&
      !greenDoc.partial &&
      greenDoc.totals.holes === 0 &&
      greenDoc.totals.controls === fullGreenTally.total &&
      holeAgree.length === 0 &&
      holeDoc.totals.holes === 2 &&
      holeDoc.holes.map((h) => `${h.suite}:${h.name}`).join(',') === 'cli:CL213,corpus:corpus' &&
      holeDoc.suites.find((s) => s.suite === 'corpus')?.status === 'hole' &&
      holeDoc.suites.find((s) => s.suite === 'cli')?.status === 'pass' &&
      partialJsonAt.length === 0 &&
      partialJsonAgree.length === 0 &&
      partialDoc !== null &&
      partialDoc.exit === 2 &&
      partialDoc.partial &&
      partialDoc.only?.join(',') === named &&
      partialDoc.totals.holes === 0 &&
      partialDoc.totals.skipped_suites === allSuiteKeys.length - 1,
    `full green (${greenDoc.totals.controls} controls over ${greenDoc.totals.ran} suites): ${greenAgree.join('; ') || 'agrees with printed summary'}; ` +
      `run with HOLEs (cli:CL213 + corpus): ${holeAgree.join('; ') || `agrees, holes=[${holeDoc.holes.map((h) => `${h.suite}:${h.name}`).join(', ')}]`}; ` +
      `partial ${ONLY_FLAG} ${named} ${SUMMARY_JSON_FLAG}: exit ${partialDoc?.exit ?? 'none'}, partial=${String(partialDoc?.partial)}, ${partialJsonAgree.join('; ') || 'agrees with PARTIAL line'}`,
    'issue #725: the JSON summary is derived from the same RunTally that prints the console summary, and must agree with it on a full green run, a run with suite-level and case-level HOLEs, and a partial --only run (exit 2)',
  );

  const blinkTally = new RunTally();
  blinkTally.of('rig', () => {
    blinkTally.observe(
      '── rig ──\n' +
        '  PASS  RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK\n' +
        '          face axes: BLINK_NO_HOLE: PASS; HOLE and SKIP in detail text\n' +
        '  PASS  SO21_ZERO_SETUP_BANDS_REMAIN_NAMED_SKIPS_AND_MEASURED_FAILURE_WINS\n' +
        '          detail quoting SKIP  A15_IDLE_NO_MESH_BONE_KEYS and HOLE text',
    );
    return 0;
  });
  const blinkDoc = buildSummaryJson(blinkTally, null, [], 0);
  const blinkAgree = summaryAgreementFaults(blinkDoc, blinkTally, '', '', 0);
  say(
    'RT16_CHECK_NAMES_WITH_HOLE_OR_SKIP_DO_NOT_CHANGE_SKIP_OR_HOLE_COUNTS',
    blinkAgree.length === 0 &&
      blinkDoc.totals.controls === 2 &&
      blinkDoc.totals.passed === 2 &&
      blinkDoc.totals.failed === 0 &&
      blinkDoc.totals.skipped === 0 &&
      blinkDoc.totals.holes === 0 &&
      blinkDoc.skips.length === 0 &&
      blinkDoc.holes.length === 0,
    `controls=${blinkDoc.totals.controls}, passed=${blinkDoc.totals.passed}, skipped=${blinkDoc.totals.skipped}, holes=${blinkDoc.totals.holes} (${blinkAgree.join('; ') || 'no fault'})`,
    'issue #725: a loose regex over logs captured RG82_BLINK_NO_HOLE as a HOLE; RunTally counts only 2-space gutter words, so PASS/FAIL case names and 10-space detail lines containing HOLE or SKIP never increment skipped or holes',
  );

  const plantSuiteDoc: SelftestSummaryJson = {
    ...greenDoc,
    suites: greenDoc.suites.map((s) => (s.suite === 'png' ? { ...s, controls: s.controls + 1, passed: s.passed + 1 } : s)),
  };
  const plantSuiteFaults = summaryAgreementFaults(plantSuiteDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantTotalsDoc: SelftestSummaryJson = {
    ...greenDoc,
    totals: { ...greenDoc.totals, controls: greenDoc.totals.controls + 1, failed: 1 },
  };
  const plantTotalsFaults = summaryAgreementFaults(plantTotalsDoc, fullGreenTally, greenPrinted.join('\n'), '', 0);
  const plantMissingHoleDoc: SelftestSummaryJson = {
    ...holeDoc,
    totals: { ...holeDoc.totals, holes: 0 },
    holes: [],
  };
  const plantMissingHoleFaults = summaryAgreementFaults(plantMissingHoleDoc, holeTally, holePrinted.join('\n'), '', 0);
  const plantForgedBlinkHoleDoc: SelftestSummaryJson = {
    ...blinkDoc,
    totals: { ...blinkDoc.totals, holes: 1 },
    holes: [{ suite: 'rig', name: 'RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK', reason: 'BLINK_NO_HOLE: PASS' }],
  };
  const plantForgedBlinkHoleFaults = summaryAgreementFaults(plantForgedBlinkHoleDoc, blinkTally, '', '', 0);
  const plantPartialExitDoc: SelftestSummaryJson | null =
    partialDoc === null ? null : { ...partialDoc, exit: 0, partial: false, only: null };
  const plantPartialExitFaults =
    plantPartialExitDoc === null ? [] : summaryAgreementFaults(plantPartialExitDoc, null, partialJsonRun.stdout, partialJsonRun.stderr, partialJsonRun.status);
  const flagNoVal = readRunArgs([SUMMARY_JSON_FLAG], RUN_FLAGS);
  const flagEmptyVal = readRunArgs([SUMMARY_JSON_FLAG, ''], RUN_FLAGS);
  const flagTwice = readRunArgs([SUMMARY_JSON_FLAG, 'a.json', SUMMARY_JSON_FLAG, 'b.json'], RUN_FLAGS);
  say(
    'RT17_SUMMARY_JSON_DISAGREEMENT_AND_BAD_FLAGS_ARE_REFUSED',
    plantSuiteFaults.some((f) => f.includes('suite "png"')) &&
      plantSuiteFaults.some((f) => f.includes('codec')) &&
      plantTotalsFaults.some((f) => f.includes('totals.controls=')) &&
      plantTotalsFaults.some((f) => f.includes('totals.failed=1')) &&
      plantMissingHoleFaults.some((f) => f.includes('missing 2 hole(s) recorded by the tally: cli:CL213, corpus:corpus')) &&
      plantMissingHoleFaults.some((f) => f.includes('printed HOLE line names "corpus"')) &&
      plantForgedBlinkHoleFaults.some((f) => f.includes('unexpected hole(s) not in the tally: rig:RG82_BLINK_NO_HOLE_IS_MEASURED_ON_THE_FACES_AXES_THROUGH_RIG_AND_CHECK')) &&
      plantPartialExitFaults.some((f) => f.includes('exit=0 disagrees with process exit 2')) &&
      plantPartialExitFaults.some((f) => f.includes('printed PARTIAL line was emitted, but summary JSON has partial=false')) &&
      Array.isArray(flagNoVal) &&
      flagNoVal.includes(`${SUMMARY_JSON_FLAG} needs a value`) &&
      Array.isArray(flagEmptyVal) &&
      flagEmptyVal.includes(`${SUMMARY_JSON_FLAG} needs a value`) &&
      Array.isArray(flagTwice) &&
      flagTwice.includes(`${SUMMARY_JSON_FLAG} was given twice`) &&
      shardSummaryRefusal.length === 0,
    `suite count plant -> ${plantSuiteFaults.join(' | ') || 'NOT refused'}; ` +
      `totals plant -> ${plantTotalsFaults.join(' | ') || 'NOT refused'}; ` +
      `missing hole plant -> ${plantMissingHoleFaults.join(' | ') || 'NOT refused'}; ` +
      `forged BLINK_NO_HOLE plant -> ${plantForgedBlinkHoleFaults.join(' | ') || 'NOT refused'}; ` +
      `partial exit/flag plant -> ${plantPartialExitFaults.join(' | ') || 'NOT refused'}; ` +
      `flags: no value -> ${Array.isArray(flagNoVal) ? flagNoVal.join(', ') : 'ACCEPTED'}, empty -> ${Array.isArray(flagEmptyVal) ? flagEmptyVal.join(', ') : 'ACCEPTED'}, twice -> ${Array.isArray(flagTwice) ? flagTwice.join(', ') : 'ACCEPTED'}, with --shard -> ${shardSummaryRefusal.length === 0 ? `exit ${SELFTEST_USAGE_EXIT}, named, no section opened` : shardSummaryRefusal.join(', ')}`,
    'issue #725: a gate nobody has seen fail is not a gate — planted per-suite count drift, total/failure drift, dropped HOLEs, a forged BLINK_NO_HOLE entry, a partial run claiming exit 0/partial=false, and invalid --summary-json flags are each refused by name',
  );
  const peakLine = (bytes: number): string => `selftest peak (stderr, never tallied): self_max_rss_kib=1; family_rss_bytes=${bytes}; interval_ms=200; samples=2; unreadable_proc_entries=0; method=linux-proc-status-summed-rss`;
  const unavailablePeak = 'selftest peak (stderr, never tallied): self_max_rss_kib=1; family RSS unavailable; Linux /proc is required';
  say('RT18_THE_FAMILY_PEAK_BOUNDARY_IS_INCLUSIVE_AND_UNAVAILABLE_IS_NEVER_PASS',
    selftestPeakVerdict([peakLine(SELFTEST_FAMILY_LIMIT_BYTES)]).status === 'pass' &&
      selftestPeakVerdict([peakLine(SELFTEST_FAMILY_LIMIT_BYTES + 1)]).status === 'fail' &&
      selftestPeakVerdict([unavailablePeak]).status === 'skip' &&
      selftestPeakVerdict([]).status === 'skip' &&
      selftestPeakVerdict(['family_rss_bytes=1']).status === 'fail' &&
      selftestPeakVerdict([unavailablePeak, peakLine(SELFTEST_FAMILY_LIMIT_BYTES + 1)]).status === 'fail' &&
      defaultSelftestWorkers(1) === 1 && defaultSelftestWorkers(20) === 2,
    '6 GiB equality PASS; +1 B FAIL; missing /proc SKIP; malformed FAIL; one over-limit shard stays red even beside an unavailable shard; default min(cores,2)',
    'issue #762: the run reads its family receipt, including every shard, rather than treating parent-only RSS or an unavailable measurement as green');

  if (process.platform !== 'linux' || !existsSync('/proc/self/stat')) {
    console.log('  SKIP  RT19_A_TOUCHED_CHILD_MAKES_THE_FIXTURE_PEAK_VERDICT_RED: Linux /proc is required');
  } else {
    // Fixture-only ceiling: this tests the production verdict path, not the machine's 6 GiB limit.
    const fixtureCeiling = 64 * 1024 ** 2;
    const fixtureAllocation = 128 * 1024 ** 2;
    // An isolated small sampler avoids this large file's own resident code dominating the fixture.
    const fixture = `import {existsSync,readFileSync,readdirSync} from 'node:fs';\n` +
      `import {spawn} from 'node:child_process';\n` +
      familyRows.toString() + '\n' + selftestFamilyRss.toString() + '\n' + selftestPeakFinish.toString() + '\n' + startSelftestPeak.toString() + '\n' +
      `const healthy=startSelftestPeak(); await new Promise(r=>setTimeout(r,450)); healthy();\n` +
      `const planted=startSelftestPeak(); const child=spawn(process.execPath,['-e',${JSON.stringify(`const held=new Uint8Array(${fixtureAllocation}); held.fill(7); console.log('TOUCHED_128_MIB'); setTimeout(()=>console.log(held[0]+held[held.length-1]),650);`)}],{stdio:['ignore','pipe','inherit']});\n` +
      `let touched=''; child.stdout.on('data',b=>touched+=b); const code=await new Promise(r=>child.on('close',r)); planted(); if(code!==0||!touched.includes('TOUCHED_128_MIB'))process.exit(1);\n`;
    const plantedRun = spawnSync(process.execPath, ['-e', fixture], { encoding: 'utf8', timeout: 15000 });
    const receipts = plantedRun.stderr.split('\n').filter((line) => line.startsWith('selftest peak (stderr, never tallied):'));
    const healthyVerdict = selftestPeakVerdict(receipts.slice(0, 1), fixtureCeiling);
    const plantedVerdict = selftestPeakVerdict(receipts.slice(1), fixtureCeiling);
    say('RT19_A_TOUCHED_CHILD_MAKES_THE_FIXTURE_PEAK_VERDICT_RED',
      plantedRun.status === 0 && receipts.length === 2 && healthyVerdict.status === 'pass' && plantedVerdict.status === 'fail',
      `fixture-only ceiling ${fixtureCeiling} B, touched child ${fixtureAllocation} B held 650 ms; healthy: ${healthyVerdict.status} ${healthyVerdict.detail}; plant: ${plantedVerdict.status} ${plantedVerdict.detail}; child exit ${plantedRun.status}`,
      'same sampler, emitted peak-line reader and verdict as the real run; a real child allocation crosses a fixture-only ceiling without consuming the 6 GiB slot; this is not a >6 GiB allocation test');
  }
  const verdict = selftestPeakVerdict(peakLines?.() ?? []);
  if (verdict.status === 'skip') console.log(`  SKIP  RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT: ${verdict.detail}`);
  else say('RT20_THE_RUNS_OWN_FAMILY_PEAK_FITS_ITS_SIX_GIB_SLOT', verdict.status === 'pass', verdict.detail,
    'the sampled family peak belongs to this run or every recorded shard; above 6 GiB is red; no Linux /proc measurement is SKIP, never PASS');
  const preFixture = (kind: 'pass' | 'fail' | 'skip' | 'lie'): RunTally => {
    const t = new RunTally();
    t.of('alpha', () => {
      t.observe('── alpha ──');
      if (kind === 'skip') { t.observe('  SKIP  no input'); return null; }
      t.observe(`  ${kind === 'pass' ? 'PASS' : 'FAIL'}  AA01_CONTROL`);
      return kind === 'fail' ? 1 : 0;
    });
    return t;
  };
  say('RT21_PRE_CHECK_REQUIRES_ACCOUNTED_SELECTED_CASES_WITHOUT_SKIPS_OR_HOLES',
    preRunExit(preFixture('pass'), ['alpha']) === 0 && preRunExit(preFixture('fail'), ['alpha']) === 1 &&
      preRunExit(preFixture('skip'), ['alpha']) === 2 && preRunExit(preFixture('lie'), ['alpha']) === 2 &&
      preRunExit(preFixture('pass'), ['alpha', 'missing']) === 2,
    'positive exit 0; named FAIL exit 1; SKIP, mismatched return count and missing selected member exit 2',
    'issue #842: minimum forms are a separate targeted result, never a promotion of an arbitrary partial exit code');
  const prefixFixture = "function alpha(): void { say('AA01_FIRST', true); helper(); }\n" +
    "function helper(): void { say('HH01_HELPER', true); }\n" +
    "function omitted(): void { /* say('AA02_COMMENT', true) */ say(`BB01_${1}`, true); }\n" +
    "function comfy(): void { say('CF00_THE_HARNESS_RAN', false); }\n";
  const declarations = (source: string): Pick<SuiteBlock, 'key' | 'names'>[] => [...sourceCaseNames(source,
    [['alpha', 'alpha'], ['omitted', 'omitted'], ['comfy', 'comfy']])].map(([key, names]) => ({ key, names }));
  const cleanDeclarations = declarations(prefixFixture);
  const omittedCollision = casePrefixFaults(declarations(prefixFixture.replace('BB01_', 'AA03_')));
  const unexempted = declarations(prefixFixture.replace("'CF00_THE_HARNESS_RAN', false", "'CF00_THE_HARNESS_RAN', true"));
  say('RT22_LITERAL_PREFIX_DECLARATIONS_INCLUDE_OMITTED_SUITES_AND_LOCAL_HELPERS',
    casePrefixFaults(cleanDeclarations).length === 0 && cleanDeclarations[0].names.includes('HH01_HELPER') &&
      omittedCollision.length === 1 && omittedCollision[0].includes('omitted') &&
      cleanDeclarations[2].names.length === 0 && unexempted[2].names.includes('CF00_THE_HARNESS_RAN'),
    `clean: ${casePrefixFaults(cleanDeclarations).length} faults; omitted-suite plant: ${omittedCollision.join('; ')}; harness exception applies only to the existing literal-false reporter`,
    'issue #842: the selected live tally cannot see omitted suites; local literal declarations supplement it, comments do not; imported and computed names remain the full CI tally responsibility');

  // RT23 — issue #977: a line over the limit faults the floor by suite, case and bytes; a line at the limit does not;
  // and the run so far printed none (AL09's 108,398-byte detail was the one that cut the v2.4.0 release log short).
  {
    const plant = new RunTally();
    plant.of('alpha', () => {
      plant.observe('── alpha ──');
      plant.observe('  PASS  A01_AT_THE_LIMIT');
      plant.observe(`          ${'x'.repeat(PRINTED_LINE_LIMIT - 10)}`);
      plant.observe('  PASS  A02_OVER_IT_IN_BYTES_NOT_IN_CHARACTERS');
      plant.observe(`          ${'é'.repeat(PRINTED_LINE_LIMIT / 2 - 4)}`);
      return 0;
    });
    const planted = longLineFaults(plant.longLines);
    const liveLong = longLineFaults(live.longLines);
    const caught = planted.length === 1 && planted[0].includes('"alpha"') && planted[0].includes('after A02_OVER_IT_IN_BYTES_NOT_IN_CHARACTERS') && planted[0].includes(`a ${PRINTED_LINE_LIMIT + 2}-byte line`);
    say(
      'RT23_A_PRINTED_LINE_OVER_THE_LOG_READERS_LIMIT_FAULTS_BY_SUITE_CASE_AND_BYTES_AND_THIS_RUN_PRINTED_NONE',
      caught && liveLong.length === 0,
      `limit ${PRINTED_LINE_LIMIT} bytes; planted: a line of exactly the limit -> ${planted.some((f) => f.includes(`a ${PRINTED_LINE_LIMIT}-byte line`)) ? 'FAULTED' : 'no fault'}, one of ${PRINTED_LINE_LIMIT / 2 + 6} characters and ${PRINTED_LINE_LIMIT + 2} bytes -> ${planted[0]?.split(', over')[0] ?? 'NOT faulted'}; this run so far: ${liveLong.length === 0 ? `no line over the limit in ${live.blocks.length} suite(s)` : liveLong.join(' | ')}`,
      'issue #977: gh run view --log stopped at AL09\'s 108,398-byte line in both v2.4.0 release runs, so the run-tally suite, the peak, the green summary and npm\'s own refusal after it were missing from what gh printed; the job log held them all',
    );
  }

  // RT24 — issue #977: a worker killed by a signal is named by its suite and its signal, its lines before the death are
  // replayed, and RunTally.of turns it into a FAIL line, so the run cannot end green. A real child, killed for real.
  {
    const dir = temp('rt24');
    try {
      const result = join(dir, 'alpha.json');
      const child = spawnSync(process.execPath, ['-e', "console.log('── alpha ──\\n  PASS  A01_BEFORE_THE_KILL'); process.kill(process.pid, 'SIGKILL');"], { encoding: 'buffer' });
      const run = workerRunOf('alpha', child.status, child.signal, [child.stdout], [child.stderr], result);
      const plant = new RunTally();
      const lines: string[] = [];
      const printLine = console.log;
      console.log = (...values: unknown[]): void => {
        const text = values.map(String).join(' ');
        lines.push(text);
        plant.observe(text);
      };
      try {
        plant.of('alpha', () => replayWorker('alpha', run, (line) => console.log(line), () => {}));
      } finally {
        console.log = printLine;
      }
      const crash = lines.find((l) => l.startsWith('  FAIL  SUITE_CRASHED[alpha]')) ?? '';
      const named = crash.includes('the worker for the suite "alpha" exited on SIGKILL without writing its result');
      say(
        'RT24_A_WORKER_KILLED_BY_A_SIGNAL_IS_NAMED_BY_SUITE_AND_SIGNAL_AND_FAILS_THE_RUN',
        child.signal === 'SIGKILL' && named && lines.includes('  PASS  A01_BEFORE_THE_KILL') && plant.failures === 1 && plant.blocks[0]?.fails === 1,
        `child status ${String(child.status)}, signal ${String(child.signal)}; replayed ${lines.length} line(s); ${crash.split('\n')[0] || 'no SUITE_CRASHED line'}; failures ${plant.failures}`,
        'issue #977: a worker that dies without its result must say which suite and how it died, in the run\'s own log, and the run must not end green; "exited on a signal" named neither the signal nor anything to look for',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  runMeasurementControls(say);
  runValidationProducerControls(say);
  return bad();
}

/** What a child run of this file left: its exit, and everything it printed. */
interface ChildRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Where a child run is not a refusal of its command line (issue #500): it exits with the expected code, names `want` on stderr, and opens no section. Empty is a refusal. */
function refusalFaults(run: ChildRun, want: string, exitCode = SELFTEST_USAGE_EXIT): string[] {
  const faults: string[] = [];
  if (run.status !== exitCode) faults.push(`exited ${run.status ?? 'on a signal'}, not ${exitCode}`);
  if (!run.stderr.includes(want)) faults.push(`did not print ${JSON.stringify(want)} on stderr`);
  const opened = `${run.stdout}\n${run.stderr}`.split('\n').filter(isSectionHeader).length;
  if (opened > 0) faults.push(`opened ${opened} suite section(s), so suites started`);
  return faults;
}

/**
 * Where a child run with `--only` is not a partial run of the suites `ran` among `suites` (issue #500): it exits 2, opens
 * one section per suite, prints a case for what it ran and the SKIP line for every other, and ends on the PARTIAL line
 * without the summary. Empty is agreement.
 */
function partialFaults(run: ChildRun, ran: readonly string[], suites: readonly string[]): string[] {
  const faults: string[] = [];
  const lines = run.stdout.split('\n');
  if (run.status !== 2) faults.push(`exited ${run.status ?? 'on a signal'}, not 2`);
  const opened = lines.filter(isSectionHeader).length;
  if (opened !== suites.length) faults.push(`opened ${opened} section(s) for ${suites.length} suite(s)`);
  const unskipped = suites.filter((k) => !ran.includes(k) && !lines.includes(`  SKIP  ${k}: not run — ${ONLY_FLAG}`));
  if (unskipped.length > 0) faults.push(`printed no SKIP line for ${unskipped.length} suite(s) it did not name (${unskipped.slice(0, 3).join(', ')}${unskipped.length > 3 ? ', …' : ''})`);
  const skippedNamed = ran.filter((k) => lines.includes(`  SKIP  ${k}: not run — ${ONLY_FLAG}`));
  if (skippedNamed.length > 0) faults.push(`skipped the suite(s) it named: ${skippedNamed.join(', ')}`);
  if (!lines.some((l) => VERDICT_GUTTER.includes(gutterWord(l) ?? ''))) faults.push('printed no case line, so nothing it named ran');
  const last = lines.filter((l) => l.trim() !== '').at(-1) ?? '';
  if (!last.startsWith('rig-parts selftest: PARTIAL run')) faults.push(`ended on ${JSON.stringify(last.slice(0, 80))}, not the PARTIAL line`);
  if (lines.some((l) => l.startsWith('rig-parts selftest: green'))) faults.push('printed the summary of a whole run');
  return faults;
}

// ---------------------------------------------------------------------------
// the run
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// scene: several finished builds composed into one rig (issue #74)
// ---------------------------------------------------------------------------

/**
 * A value with one character's composed names taken back to its build's:
 * `<id>:x` and `<id>.x` to `x`, and the rig's name (the id, alone in a
 * one-character scene) to the build's. With `dropPath`, for a compiled
 * skeleton: the `path` Spine writes because an attachment's name (`<id>:x`)
 * and its region's (`<id>.x`) differ is dropped where it names the
 * attachment's own region — the one byte class a one-character composition
 * adds, because a region name cannot hold `:` (see `src/scene.ts`).
 */
function sceneUnrenamed(v: unknown, id: string, rigName: string, dropPath: boolean, key = ''): unknown {
  if (typeof v === 'string') {
    if (v === id) return rigName;
    if (v.startsWith(`${id}${PREFIX_SEP}`) || v.startsWith(`${id}${IMAGE_SEP}`)) return v.slice(id.length + 1);
    // An image named inside a path (the model document's loose page, `../../rig/images/<id>.<file>`).
    return v.split(`/${id}${IMAGE_SEP}`).join('/');
  }
  if (Array.isArray(v)) return v.map((x) => sceneUnrenamed(x, id, rigName, dropPath));
  if (typeof v === 'object' && v !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const kk = sceneUnrenamed(k, id, rigName, false) as string;
      out[kk] = sceneUnrenamed(x, id, rigName, dropPath, kk);
    }
    if (dropPath && typeof out.path === 'string' && out.path === key) delete out.path;
    return out;
  }
  return v;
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

/** Every bar of a composed rig's check, as its console line and check.json say: measured with its status, or SKIP with the reason. */
function sceneBarLines(out: string, checkDir: string): string {
  const fig = readJsonFile(join(checkDir, 'check.json'));
  if (fig === null) return 'no check.json';
  const reason = (name: string): string => {
    const l = fig[name] as { status?: string; reason?: string } | undefined;
    if (l?.status === 'SKIP') return `SKIP (${String(l.reason).split(',')[0].split(':')[0]})`;
    return String(l?.status ?? 'absent');
  };
  const summary = out.split('\n').find((l) => l.startsWith('[check] check: ')) ?? 'no summary line';
  return `gate ${fig.gate_spine_html_green === true ? 'green' : 'RED'}; loop max |d| ${fig.loop_max_diff ?? 'SKIP'}; seam ${fig.seam_mean === null ? 'SKIP (no parts.json)' : fig.seam_mean}; ${[...JUDGEMENT_LINES, ...REPORTED_LINES].map((n) => `${n} ${reason(n)}`).join(', ')}; "${summary.replace('[check] ', '')}"`;
}

/** Stated directly in Core so the address census can also exercise a sequence and an event. */
export function runSceneAddressControls(dir: string, say: FixtureCaseReporter): void {
  runSceneAddressControlsImpl(dir, say);
}

export function runSceneOwnershipControls(dir: string, say: FixtureCaseReporter): void {
  runSceneOwnershipControlsImpl(dir, say, { lastLines, readJsonFile, refusals, runCli });
}

/** The slot names a compiled skeleton.json draws, in its order. */
function compiledSlots(buildDir: string): string[] {
  const sk = readJsonFile(join(buildDir, 'skeleton.json'));
  return ((sk?.slots as Array<{ name: string }> | undefined) ?? []).map((s) => s.name);
}

/** The issue #1498 controls also run independently of the larger scene suite. */
export function runPlacementPivotSceneControls(dir: string, say: FixtureCaseReporter): void {
  runPlacementPivotSceneControlsImpl(dir, say, { codes, lastLines, readJsonFile, refusals, runCli });
}

/** Exercise scene-authored root motion independently of the placement-pivot controls. */
export function runSceneSharedRootControl(dir: string, say: FixtureCaseReporter): void {
  runSceneSharedRootControlImpl(dir, say, { lastLines, runCli });
}

/** Synthetic pose and raw Spine playback controls for compose's opt-in repeated idle (#1511). */
export function runSceneRepeatControls(dir: string, say: FixtureCaseReporter, capture?: (child: FixtureChildDiagnostic) => void): void {
  runSceneRepeatControlsImpl(dir, say, {
    lastLines, readJsonAt, readJsonFile, refusals, runCli, suiteRigc,
  }, capture);
}

function runSceneSuite(): number {
  return runSceneSuiteImpl({
    ROOT, buildRig, checkBarIs, checkBarOutcomes, codes, compiledSlots, entries, failLine, firstLineDiff,
    isDriveRecord, lastLines, readJsonAt, readJsonFile, refusals, runCli, sceneBarLines, sceneUnrenamed,
    shippedLoopSeamFaults, spawnRigc, suiteRigc, temp,
  });
}

export type SceneSuiteDependencies = {
  ROOT: typeof ROOT;
  buildRig: typeof buildRig;
  checkBarIs: typeof checkBarIs;
  checkBarOutcomes: typeof checkBarOutcomes;
  codes: typeof codes;
  compiledSlots: typeof compiledSlots;
  entries: typeof entries;
  failLine: typeof failLine;
  firstLineDiff: typeof firstLineDiff;
  isDriveRecord: typeof isDriveRecord;
  lastLines: typeof lastLines;
  readJsonAt: typeof readJsonAt;
  readJsonFile: typeof readJsonFile;
  refusals: typeof refusals;
  runCli: typeof runCli;
  sceneBarLines: typeof sceneBarLines;
  sceneUnrenamed: typeof sceneUnrenamed;
  shippedLoopSeamFaults: typeof shippedLoopSeamFaults;
  spawnRigc: typeof spawnRigc;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
};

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
  sampleProducerContext++;
  try { sampleScenes(green, dir, say); } finally { sampleProducerContext--; }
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

/** Relative config files shared by the two scratch-build entry points (issue #997). */
function draftPathFixture(dir: string): { config: string; parts: string } {
  const fx = writeDraftFixture(dir, DRAFT_COARSE_GRID);
  const cfg = draftConfig(DRAFT_COARSE_GRID);
  cfg.requirements = 'requirements.json';
  cfg.motion = { ...(cfg.motion as Record<string, unknown>), animations_from: 'animations.json' };
  cfg.generation = { ...fixtureGeneration(), latent: [832, 1216], pose: 'standing', control: { skeleton: 'pose.json', strength: 0.8, end_percent: 0.7 } };
  writeFileSync(fx.config, JSON.stringify(cfg));
  writeFileSync(join(dir, 'requirements.json'), JSON.stringify({ spec: 'spine-parts-requirements/1', fps: IDLE_FPS, requirements: [] }));
  writeFileSync(join(dir, 'animations.json'), JSON.stringify({ spec: ANIMATIONS_FROM_SPEC, animations: {} }));
  writeFileSync(join(dir, 'pose.json'), JSON.stringify({ width: 832, height: 1216, points: scaledPoints('stand_sides', 832, 1216) }));
  return fx;
}

function runMeshDraftSuite(): number {
  return runMeshDraftSuiteImpl({
    codes, draftPathFixture, lastLines, readJsonFile, refusals, ROOT, runCli, suiteRigc,
    temp, validationHole, writeRigFixture,
  });
}

export type MeshDraftSuiteDependencies = {
  codes: typeof codes;
  draftPathFixture: typeof draftPathFixture;
  lastLines: typeof lastLines;
  readJsonFile: typeof readJsonFile;
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  runCli: typeof runCli;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  validationHole: typeof validationHole;
  writeRigFixture: typeof writeRigFixture;
};

// ---------------------------------------------------------------------------
// mesh-stats (issue #566)
// ---------------------------------------------------------------------------

/** One `mesh-stats:` mesh line read back: part, mode, vertices, triangles; null when the line is not one. */
function meshStatsLineOf(line: string): { part: string; mode: string; vertices: number; triangles: number } | null {
  const m = /^mesh-stats: (\S+) — (\S+) (\d+) vertices, (\d+) triangles/.exec(line.trim());
  return m === null ? null : { part: m[1], mode: m[2], vertices: Number(m[3]), triangles: Number(m[4]) };
}

/** Where `mesh-stats`' printed lines and a mesh report disagree, field by field, in order; the total line too. Empty means they agree. */
function meshStatsDiffs(out: string, report: ReadonlyArray<{ part: string; vertices: number; triangles: number; mode?: string }>): string[] {
  const lines = out.trim().split('\n').filter((l) => l.startsWith('mesh-stats: '));
  const rows = lines.map(meshStatsLineOf).filter((r) => r !== null);
  const diffs: string[] = [];
  if (rows.length !== report.length) diffs.push(`${rows.length} mesh line(s), the report holds ${report.length} row(s)`);
  report.forEach((r, i) => {
    const got = rows[i];
    if (got === undefined) return;
    for (const [k, want, have] of [
      ['part', r.part, got.part],
      ['mode', r.mode ?? 'lattice', got.mode],
      ['vertices', r.vertices, got.vertices],
      ['triangles', r.triangles, got.triangles],
    ] as const) {
      if (want !== have) diffs.push(`row ${i} ${k}: printed ${have}, report ${want}`);
    }
  });
  const total = report.reduce((n, r) => n + r.triangles, 0);
  const want = `mesh-stats: total ${total} triangles over ${report.length} mesh(es)`;
  if (lines[lines.length - 1] !== want) diffs.push(`last line "${lines[lines.length - 1] ?? ''}", the report's total is "${want}"`);
  return diffs;
}

function runMeshStatsSuite(): number | null {
  // Pass the shared probe directly so the source census follows its literal cases.
  return runMeshStatsSuiteImpl(
    { ROOT, runCli, sampleBuild, temp, validationHole, writeRigFixture },
    runValidationStatsProbe,
  );
}

export type MeshStatsSuiteDependencies = {
  ROOT: typeof ROOT;
  runCli: typeof runCli;
  sampleBuild: typeof sampleBuild;
  temp: typeof temp;
  validationHole: typeof validationHole;
  writeRigFixture: typeof writeRigFixture;
};

function runInfluenceSuite(): number {
  return runInfluenceSuiteImpl({
    codes, proposalConfig, readPartSet, refusals, runCli, suiteRigc, temp, writeProposeFixture,
  });
}

export type InfluenceSuiteDependencies = {
  codes: typeof codes;
  proposalConfig: typeof proposalConfig;
  readPartSet: typeof readPartSet;
  refusals: typeof refusals;
  runCli: typeof runCli;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  writeProposeFixture: typeof writeProposeFixture;
};

// ---------------------------------------------------------------------------
// remesh (issue #495)
// ---------------------------------------------------------------------------

/** The remesh suite's grid request: the strip's lattice at 12 instead of the fixture's 10 (fixtures/meshdraft.ts). */
const REMESH_GRID_REQUEST = { grid: DRAFT_COSTLY_GRID, r: 8, segments: ['tail'] };

/** Every file under `root` with its SHA-256, as one string: equal strings are equal trees. */
function treeDigest(root: string): string {
  if (!existsSync(root)) return 'absent';
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(`${p.slice(root.length + 1)} ${createHash('sha256').update(readFileSync(p)).digest('hex')}`);
    }
  };
  walk(root);
  return out.join('\n');
}

/** Independent reader: only an exact content-addressed copy of an input root record is an allowed new archive. */
function revisionArchiveMoves(a: Map<string, string>, b: Map<string, string>, replacing: string, moved: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const source of [PROVENANCE_FILE, RETUNE_FILE]) {
    const hash = a.get(source);
    if (hash === undefined) continue;
    const path = `provenance/${source.slice(0, -5)}-${hash}.json`;
    if (b.get(path) !== hash) moved.push(`parent ${source} not recoverable at ${path}`);
    else allowed.add(path);
  }
  if (!b.has(replacing)) moved.push(replacing);
  return allowed;
}

/** Read the written tree independently of the production hash-row and ancestry helpers. */
function revisionRowsAgree(dir: string, file: string, parentDir: string): boolean {
  if (!existsSync(join(dir, file))) return false;
  const record = readJsonFile(join(dir, file)) as { revision: Array<{ path: string; bytes: number; sha256: string }>; input: { provenance?: Array<{ source: string; path: string; bytes: number; sha256: string }> } };
  const rows = treeDigest(dir).split('\n').map((line) => {
    const [path, sha256] = line.split(' ');
    return { path, bytes: statSync(join(dir, path)).size, sha256 };
  }).filter((row) => row.path !== file);
  const parents = [PROVENANCE_FILE, RETUNE_FILE].filter((source) => existsSync(join(parentDir, source)));
  return JSON.stringify(rows) === JSON.stringify(record.revision) && parents.every((source) => {
    const bytes = readFileSync(join(parentDir, source));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const row = record.input.provenance?.find((p) => p.source === source);
    return row !== undefined && row.sha256 === sha256 && row.bytes === bytes.length && existsSync(join(dir, row.path)) && readFileSync(join(dir, row.path)).equals(bytes);
  });
}

/**
 * Issue #541, read from the far side: what one side of a provenance's check block carries against a separate `check`
 * run on the same revision — the run's printed `check:` line, compared whole, and its `check.json` by the suite's own
 * reading of the file, key by key in the file's order (a block with a `status` key gives that status; the three bars
 * with figures and no status — `gate_spine_html_green`, `loop_max_diff`, `seam_mean` — are read as `barsNotMet` reads
 * the file, a null figure being a SKIP). One sentence per difference: the first differing character of the line, then
 * each key whose status or place differs.
 */
function checkSideDrift(side: Pick<CheckSide, 'line' | 'status'>, stdout: string, checkJson: unknown): string[] {
  const out: string[] = [];
  const printed = stdout.split('\n').filter((l) => l.startsWith('check: '));
  if (printed.length !== 1) out.push(`the check run printed ${printed.length} "check: " line(s); one is required`);
  else if (side.line !== printed[0]) {
    let i = 0;
    while (i < side.line.length && side.line[i] === printed[0][i]) i++;
    out.push(`line: first difference at character ${i} — carried ${JSON.stringify(side.line.slice(i, i + 40))}, printed ${JSON.stringify(printed[0].slice(i, i + 40))}`);
  }
  if (typeof checkJson !== 'object' || checkJson === null || Array.isArray(checkJson)) return [...out, 'the check run wrote no check.json object'];
  const fig = checkJson as Record<string, unknown>;
  const notMet = barsNotMet(fig);
  const read = (bar: string, v: unknown): string => (v === null ? 'SKIP' : notMet.includes(bar) ? 'FAIL' : 'PASS');
  const loopUnmeasured = (v: unknown): boolean => v === null || (Array.isArray(fig.loop_physics) && fig.loop_physics.length > 0 && !notMet.includes('loop'));
  const want: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(fig)) {
    if (k === 'gate_spine_html_green') want.push(['gate', v === true ? 'PASS' : 'FAIL']);
    else if (k === 'loop_max_diff') want.push(['loop', loopUnmeasured(v) ? 'SKIP' : read('loop', v)]);
    else if (k === 'seam_mean') want.push(['seam', read('seam', v)]);
    else if (typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { status?: unknown }).status === 'string') want.push([k, String((v as { status: string }).status)]);
  }
  const got = Object.entries(side.status);
  for (const [k, s] of want) if (side.status[k] !== s) out.push(`status ${k}: carried ${side.status[k] ?? 'absent'}, check.json ${s}`);
  for (const [k] of got) if (!want.some(([w]) => w === k)) out.push(`status ${k}: carried ${side.status[k]}, check.json has no such block`);
  if (out.length === 0 && got.map(([k]) => k).join() !== want.map(([k]) => k).join()) out.push(`status order: carried ${got.map(([k]) => k).join(',')}, check.json ${want.map(([k]) => k).join(',')}`);
  return out;
}

function runRemeshSuite(): number {
  return runRemeshSuiteImpl({
    checkSideDrift, codes, draftPathFixture, readJsonFile, refusals, REMESH_GRID_REQUEST,
    revisionArchiveMoves, revisionRowsAgree, runCli, suiteRigc, temp, treeDigest, writeRigFixture,
  });
}

export type RemeshSuiteDependencies = {
  checkSideDrift: typeof checkSideDrift;
  codes: typeof codes;
  draftPathFixture: typeof draftPathFixture;
  readJsonFile: typeof readJsonFile;
  refusals: typeof refusals;
  REMESH_GRID_REQUEST: typeof REMESH_GRID_REQUEST;
  revisionArchiveMoves: typeof revisionArchiveMoves;
  revisionRowsAgree: typeof revisionRowsAgree;
  runCli: typeof runCli;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  treeDigest: typeof treeDigest;
  writeRigFixture: typeof writeRigFixture;
};

function runRetuneSuite(): number {
  return runRetuneSuiteImpl({
    checkSideDrift, codes, readJsonFile, refusals, REMESH_GRID_REQUEST, revisionArchiveMoves,
    revisionRowsAgree, runCli, suiteRigc, temp, treeDigest,
  });
}

export type RetuneSuiteDependencies = {
  checkSideDrift: typeof checkSideDrift;
  codes: typeof codes;
  readJsonFile: typeof readJsonFile;
  refusals: typeof refusals;
  REMESH_GRID_REQUEST: typeof REMESH_GRID_REQUEST;
  revisionArchiveMoves: typeof revisionArchiveMoves;
  revisionRowsAgree: typeof revisionRowsAgree;
  runCli: typeof runCli;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  treeDigest: typeof treeDigest;
};

// ---------------------------------------------------------------------------
// the automatic mesh mode (issue #126, item 2)
// ---------------------------------------------------------------------------

/** The rig fixture with `cloth` in the automatic mode under the synthetic policy (fixtures/automesh.ts), edited. */
function autoRigConfig(edit: (c: Record<string, unknown>, auto: Record<string, unknown>) => void = () => {}): Record<string, unknown> {
  const c = rigConfig();
  (c.bones as unknown[]).push({ name: 'soft', parent: 'body', at: [18, 14] });
  const auto = JSON.parse(JSON.stringify(withPolicyMotion(syntheticPolicy(4)))) as Record<string, unknown>;
  auto['x-why'] = { by: 'selftest' };
  c.meshes = { cloth: { auto, r: 8, segments: ['hem'] } };
  edit(c, auto);
  return c;
}

/** The fixture's cloth, padded as the rig stage pads it: a 16x8 opaque block at (4, 4) in 24x16 (fixtures/rig.ts). */
function clothMask(edit?: (alpha: Uint8Array) => void): AlphaMask {
  const m = blocks(24, 16, [[4, 4, 16, 8]]);
  edit?.(m.alpha);
  return m;
}

function runAutoMeshSuite(): number {
  return runAutoMeshSuiteImpl({
    autoRigConfig, buildRig, clothMask, contourRigConfig, motionStage, refusals, ROOT, sameVertices,
    scanText, suiteRigc, temp, TEXT_FILE, treeFiles, vertexText, writeRigFixture,
  });
}

export type AutoMeshSuiteDependencies = {
  autoRigConfig: typeof autoRigConfig;
  buildRig: typeof buildRig;
  clothMask: typeof clothMask;
  contourRigConfig: typeof contourRigConfig;
  motionStage: typeof motionStage;
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  sameVertices: typeof sameVertices;
  scanText: typeof scanText;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  TEXT_FILE: typeof TEXT_FILE;
  treeFiles: typeof treeFiles;
  vertexText: typeof vertexText;
  writeRigFixture: typeof writeRigFixture;
};

export function runAutoMeshExamplesSuite(): number | null {
  return runAutoMeshExamplesSuiteImpl({
    refusals, ROOT, sampleBuild, sampleProduction, sampleScratchConfig, suiteRigc, temp, validationHole,
  });
}

export type AutoMeshExamplesSuiteDependencies = {
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  sampleBuild: typeof sampleBuild;
  sampleProduction: typeof sampleProduction;
  sampleScratchConfig: typeof sampleScratchConfig;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  validationHole: typeof validationHole;
};

// ---------------------------------------------------------------------------
// the automatic mesh mode's motion gate (issue #126, item 3)
// ---------------------------------------------------------------------------

/** One rig stage run of the motion suite: the refusal (null on green), the printed lines, what the runner saw, and the out directory. */
export interface MotionStageRun {
  e: PartsError | null;
  log: string[];
  /** Every rigc `build` call in order: its rig.json text and, when green, the model document it wrote (after any plant). */
  builds: Array<{ rig: string; model: string | null }>;
  /** Every rigc call's first argument, in order. */
  calls: string[];
  out: string;
  rows: MeshReport[];
}

/**
 * The rig stage over the auto fixture through the installed rigc, with an optional plant: `plant(call, doc, reference)`
 * edits the parsed `skeleton.model.json` of the `call`-th green build (0 = the stage's own gate, the candidate; 1 = the
 * reference; past them, the acceptance loop's replays, then the gate and the reference of the rig with the replayed step)
 * before the stage reads it — `reference` says whether that build's cloth is the unreduced source — and `fake(call)`
 * stands in for rigc's answer to a call when it returns one.
 */
function motionStage(
  dir: string,
  config: Record<string, unknown>,
  plant?: (call: number, doc: Record<string, unknown>, reference: boolean) => void,
  fake?: (call: number) => { status: number; out: string } | null,
): MotionStageRun {
  const fx = writeRigFixture(dir, config);
  const rigc = suiteRigc();
  const builds: MotionStageRun['builds'] = [];
  const calls: string[] = [];
  const runner: RigcRunner = (args) => {
    calls.push(args[0]);
    const n = builds.length;
    const rigPath = args[args.indexOf('--rig') + 1];
    const faked = args[0] === 'build' ? (fake?.(n) ?? null) : null;
    if (faked !== null) {
      builds.push({ rig: readFileSync(rigPath, 'utf8'), model: null });
      return faked;
    }
    const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (args[0] === 'build') {
      const model = join(args[args.indexOf('--out') + 1], RIGC_MODEL_DOCUMENT);
      let text: string | null = null;
      if (r.status === 0 && existsSync(model)) {
        text = readFileSync(model, 'utf8');
        if (plant !== undefined) {
          const doc = JSON.parse(text) as Record<string, unknown>;
          // A reference build is one whose cloth is the first reference's (call 1): the unreduced source, before and after a replay.
          const clothText = (rigText: string): string => JSON.stringify((JSON.parse(rigText) as { skins: { default: Record<string, unknown> } }).skins.default.cloth);
          const rigNow = readFileSync(rigPath, 'utf8');
          plant(n, doc, n === 1 || (builds[1] !== undefined && clothText(rigNow) === clothText(builds[1].rig)));
          text = `${JSON.stringify(doc, null, 2)}\n`;
          writeFileSync(model, text);
        }
      }
      builds.push({ rig: readFileSync(rigPath, 'utf8'), model: text });
    }
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const log: string[] = [];
  const out = join(dir, 'out');
  const e = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out }, runner, join(dir, 'scratch'), (l) => log.push(l)));
  const rows = e === null && existsSync(join(out, 'mesh_report.json')) ? (JSON.parse(readFileSync(join(out, 'mesh_report.json'), 'utf8')) as MeshReport[]) : [];
  return { e, log, builds, calls, out, rows };
}

function runAutoMotionSuite(): number {
  return runAutoMotionSuiteImpl({
    autoRigConfig, buildRig, motionCaseOf, motionStage, refusals, ROOT, temp,
  });
}

export type AutoMotionSuiteDependencies = {
  autoRigConfig: typeof autoRigConfig;
  buildRig: typeof buildRig;
  motionCaseOf: typeof motionCaseOf;
  motionStage: typeof motionStage;
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  temp: typeof temp;
};

/** The motion case `buildRig` makes for the fixture's cloth under `config`, for calls made straight to the comparison. */
function motionCaseOf(config: Record<string, unknown>): AutoMotionCase | null {
  return buildRig(parseConfig(config), rigParts(), rigImages()).autoMotion[0] ?? null;
}

function runWindingSuite(): number {
  return runWindingSuiteImpl({
    autoRigConfig, buildRig,
  });
}

export type WindingSuiteDependencies = {
  autoRigConfig: typeof autoRigConfig;
  buildRig: typeof buildRig;
};

function runBuildCostSuite(): number {
  return runBuildCostSuiteImpl({
    autoRigConfig, buildRig, motionCaseOf, refusals, ROOT, suiteRigc, temp, writeRigFixture,
  });
}

export type BuildCostSuiteDependencies = {
  autoRigConfig: typeof autoRigConfig;
  buildRig: typeof buildRig;
  motionCaseOf: typeof motionCaseOf;
  refusals: typeof refusals;
  ROOT: typeof ROOT;
  suiteRigc: typeof suiteRigc;
  temp: typeof temp;
  writeRigFixture: typeof writeRigFixture;
};

function runFetchExamplesSuite(): number {
  return runFetchExamplesSuiteImpl(ROOT);
}

function runLimbSlotSuite(): number {
  return runLimbSlotSuiteImpl(suiteRigc, spawnRigc);
}

function runEditorReceiptsSuite(): number {
  return runEditorReceiptsSuiteImpl(runCli);
}

function runPartSourcesSuite(): number | null {
  return runPartSourcesSuiteImpl(ROOT, temp, validationHole);
}

function runAlternateLayersSuite(): number {
  return runAlternateLayersSuiteImpl(suiteRigc, spawnRigc);
}

function runSetupPaintingSuite(): number {
  return runSetupPaintingSuiteImpl({
    suiteRigc, spawnRigc, temp,
    readJsonFile, onlyFailedCheckBar, checkBarIs, failedCheckBars, checkBarOutcomes,
  });
}

function runBoundaryColourSuite(): number {
  return runBoundaryColourSuiteImpl({ suiteRigc, spawnRigc, temp, reportCheckBarPlant });
}

function runArtJointSuite(): number {
  return runArtJointSuiteImpl({ suiteRigc, spawnRigc, temp, reportCheckBarPlant });
}

function runAlternateTipsSuite(): number {
  return runAlternateTipsSuiteImpl(suiteRigc, spawnRigc);
}

function runHybridLimbSuite(): number {
  return runHybridLimbSuiteImpl(fixtureInput);
}

function runLimbLayoutSuite(): number {
  return runLimbLayoutSuiteImpl(suiteRigc, spawnRigc);
}

function runFrontSlotSuite(): number {
  return runFrontSlotSuiteImpl(suiteRigc, spawnRigc);
}

function runArmSplitUpgradeSuite(): number {
  return runArmSplitUpgradeSuiteImpl(suiteRigc, spawnRigc);
}

function runConfigWriteSuite(): number {
  return runConfigWriteSuiteImpl(ROOT, runCli, refusals, codes, suiteRigc, spawnRigc);
}

function runJointContactSuite(): number {
  return runJointContactSuiteImpl(refusals);
}

function runBehindSeamSuite(): number {
  return runBehindSeamSuiteImpl({ suiteRigc, spawnRigc, temp, reportCheckBarPlant });
}

function runDepthMapSuite(): number {
  return runDepthMapSuiteImpl(runCli, failLine, writeProposeFixture);
}

type MovedSuiteKey =
  | 'raster-components'
  | 'raster-morph'
  | 'raster-blur'
  | 'raster-resize'
  | 'raster-warp'
  | 'raster-poly'
  | 'raster-composite'
  | 'png'
  | 'core-pointer'
  | 'waist'
  | 'chain-inherit'
  | 'subset-cover'
  | 'foot-ownership'
  | 'take-layers'
  | 'joint-contact'
  | 'limb-slots'
  | 'limb-layout'
  | 'hybrid-limb'
  | 'front-slot'
  | 'arm-split-upgrade'
  | 'alternate-tips'
  | 'alternate-layers'
  | 'editor-receipts'
  | 'depth-maps'
  | 'config-write'
  | 'layers-wrapper'
  | 'layers-psd'
  | 'parts'
  | 'sheet'
  | 'painting'
  | 'loop'
  | 'plausibility'
  | 'skeleton'
  | 'inputs'
  | 'fetch-examples'
  | 'comfy'
  | 'config'
  | 'rig'
  | 'propose'
  | 'keypoints'
  | 'diagnostics'
  | 'assemble'
  | 'requirements'
  | 'behind-seams'
  | 'fixed-skeleton'
  | 'setup-painting'
  | 'boundary-colour'
  | 'build'
  | 'scene'
  | 'contour'
  | 'contour-wiring'
  | 'auto-mesh'
  | 'auto-motion'
  | 'build-cost'
  | 'winding'
  | 'mesh-draft'
  | 'influence'
  | 'remesh'
  | 'retune'
  | 'propose-corpus'
  | 'structure'
  | 'part-sources'
  | 'ground-examples'
  | 'inputs-examples'
  | 'prompt'
  | 'corpus'
  | 'auto-mesh-examples'
  | 'mesh-stats'
  | 'cli'
  | 'check';
const MOVED_SUITE_FILES = {
  'raster-components': 'selftest/suites/raster-components.ts',
  'raster-morph': 'selftest/suites/raster-morph.ts',
  'raster-blur': 'selftest/suites/raster-blur.ts',
  'raster-resize': 'selftest/suites/raster-resize.ts',
  'raster-warp': 'selftest/suites/raster-warp.ts',
  'raster-poly': 'selftest/suites/raster-poly.ts',
  'raster-composite': 'selftest/suites/raster-composite.ts',
  'png': 'selftest/suites/png.ts',
  'core-pointer': 'selftest/suites/core-pointer.ts',
  'waist': 'selftest/suites/waist.ts',
  'chain-inherit': 'selftest/suites/chain-inherit.ts',
  'subset-cover': 'selftest/suites/subset-cover.ts',
  'foot-ownership': 'selftest/suites/foot-ownership.ts',
  'take-layers': 'selftest/suites/take-layers.ts',
  'joint-contact': 'selftest/suites/joint-contact.ts',
  'limb-slots': 'selftest/suites/limb-slots.ts',
  'limb-layout': 'selftest/suites/limb-layout.ts',
  'hybrid-limb': 'selftest/suites/hybrid-limb.ts',
  'front-slot': 'selftest/suites/front-slot.ts',
  'arm-split-upgrade': 'selftest/suites/arm-split-upgrade.ts',
  'alternate-tips': 'selftest/suites/alternate-tips.ts',
  'alternate-layers': 'selftest/suites/alternate-layers.ts',
  'editor-receipts': 'selftest/suites/editor-receipts.ts',
  'depth-maps': 'selftest/suites/depth-maps.ts',
  'config-write': 'selftest/suites/config-write.ts',
  'layers-wrapper': 'selftest/suites/layers-wrapper.ts',
  'layers-psd': 'selftest/suites/layers-psd.ts',
  'parts': 'selftest/suites/parts.ts',
  'sheet': 'selftest/suites/sheet.ts',
  'painting': 'selftest/suites/painting.ts',
  'loop': 'selftest/suites/loop.ts',
  'plausibility': 'selftest/suites/plausibility.ts',
  'skeleton': 'selftest/suites/skeleton.ts',
  'inputs': 'selftest/suites/inputs.ts',
  'fetch-examples': 'selftest/suites/fetch-examples.ts',
  'comfy': 'selftest/suites/comfy.ts',
  'config': 'selftest/suites/config.ts',
  'rig': 'selftest/suites/rig.ts',
  'propose': 'selftest/suites/propose.ts',
  'keypoints': 'selftest/suites/keypoints.ts',
  'diagnostics': 'selftest/suites/diagnostics.ts',
  'assemble': 'selftest/suites/assemble.ts',
  'requirements': 'selftest/suites/requirements.ts',
  'behind-seams': 'selftest/suites/behind-seams.ts',
  'fixed-skeleton': 'selftest/suites/fixed-skeleton.ts',
  'setup-painting': 'selftest/suites/setup-painting.ts',
  'boundary-colour': 'selftest/suites/boundary-colour.ts',
  'build': 'selftest/suites/build.ts',
  'scene': 'selftest/suites/scene.ts',
  'contour': 'selftest/suites/contour.ts',
  'contour-wiring': 'selftest/suites/contour-wiring.ts',
  'auto-mesh': 'selftest/suites/auto-mesh.ts',
  'auto-motion': 'selftest/suites/auto-motion.ts',
  'build-cost': 'selftest/suites/build-cost.ts',
  'winding': 'selftest/suites/winding.ts',
  'mesh-draft': 'selftest/suites/mesh-draft.ts',
  'influence': 'selftest/suites/influence.ts',
  'remesh': 'selftest/suites/remesh.ts',
  'retune': 'selftest/suites/retune.ts',
  'propose-corpus': 'selftest/suites/propose-corpus.ts',
  'structure': 'selftest/suites/structure.ts',
  'part-sources': 'selftest/suites/part-sources.ts',
  'ground-examples': 'selftest/suites/ground-examples.ts',
  'inputs-examples': 'selftest/suites/inputs-examples.ts',
  'prompt': 'selftest/suites/prompt.ts',
  'corpus': 'selftest/suites/corpus.ts',
  'auto-mesh-examples': 'selftest/suites/auto-mesh-examples.ts',
  'mesh-stats': 'selftest/suites/mesh-stats.ts',
  'cli': 'selftest/suites/cli.ts',
  'check': 'selftest/suites/check.ts',
} as const satisfies { readonly [Key in MovedSuiteKey]: `selftest/suites/${Key}.ts` };
const SELFTEST_MODULE_FILES = ['selftest/support.ts', 'selftest/raster-fixtures.ts', 'selftest/temp.ts', ...Object.values(MOVED_SUITE_FILES)];

const SUITES: ReadonlyArray<readonly [string, (corpus: string | null) => number | null]> = [
  ['behind-seams', runBehindSeamSuite],
  ['depth-maps', runDepthMapSuite],
  ['joint-contact', runJointContactSuite],
  ['raster-components', runComponentsSuite],
  ['raster-morph', runMorphSuite],
  ['raster-blur', runBlurSuite],
  ['raster-resize', runResizeSuite],
  ['raster-warp', runWarpSuite],
  ['raster-poly', runPolySuite],
  ['raster-composite', runCompositeSuite],
  ['png', runPngSuite],
  ['layers-wrapper', runWrapperSuite],
  ['layers-psd', runPsdSuite],
  ['config', runConfigSuite],
  ['config-write', runConfigWriteSuite],
  ['core-pointer', runCorePointerSuite],
  ['parts', runPartsSuite],
  ['sheet', runSheetSuite],
  ['cli', runCliSuite],
  ['rig', runRigSuite],
  ['waist', runWaistSuite],
  ['chain-inherit', runChainInheritSuite],
  ['contour', runContourSuite],
  ['contour-wiring', runContourWiringSuite],
  ['auto-mesh', runAutoMeshSuite],
  ['auto-mesh-examples', runAutoMeshExamplesSuite],
  ['auto-motion', runAutoMotionSuite],
  ['build-cost', runBuildCostSuite],
  ['winding', runWindingSuite],
  ['propose', runProposeSuite],
  ['keypoints', runKeypointsSuite],
  ['painting', runPaintingSuite],
  ['propose-corpus', runProposeCorpusSuite],
  ['structure', runStructureSuite],
  ['diagnostics', runDiagnosticsSuite],
  ['check', runCheckSuite],
  ['requirements', runRequirementsSuite],
  ['fixed-skeleton', runArtJointSuite],
  ['setup-painting', runSetupPaintingSuite],
  ['boundary-colour', runBoundaryColourSuite],
  ['loop', runLoopSuite],
  ['assemble', runAssembleSuite],
  ['subset-cover', runSubsetCoverSuite],
  ['foot-ownership', runFootOwnershipSuite],
  ['limb-slots', runLimbSlotSuite],
  ['limb-layout', runLimbLayoutSuite],
  ['hybrid-limb', runHybridLimbSuite],
  ['front-slot', runFrontSlotSuite],
  ['arm-split-upgrade', runArmSplitUpgradeSuite],
  ['alternate-tips', runAlternateTipsSuite],
  ['alternate-layers', runAlternateLayersSuite],
  ['take-layers', runTakeLayersSuite],
  ['editor-receipts', runEditorReceiptsSuite],
  ['part-sources', runPartSourcesSuite],
  ['plausibility', runPlausibilitySuite],
  ['assemble-examples', runAssembleExamplesSuite],
  ['ground-examples', runGroundExamplesSuite],
  ['skeleton', runSkeletonSuite],
  ['inputs', runInputsSuite],
  ['inputs-examples', runInputsExamplesSuite],
  ['fetch-examples', runFetchExamplesSuite],
  ['prompt', runPromptSuite],
  ['comfy', runComfySuite],
  ['build', runBuildSuite],
  ['scene', runSceneSuite],
  ['chain', runChainSuite],
  ['mesh-draft', runMeshDraftSuite],
  ['mesh-stats', runMeshStatsSuite],
  ['influence', runInfluenceSuite],
  ['remesh', runRemeshSuite],
  ['retune', runRetuneSuite],
  ['readme-loop', runReadmeLoopSuite],
  ['tree', runTreeSuite],
  ['corpus', runCorpusSuite],
];

/**
 * The tally's own suite. It reads the live tally of every suite before it
 * (RT05), so it runs last, in the parent, after every worker's lines are in.
 */
const TALLY_SUITE = 'run-tally';

/**
 * The suites started first, longest first: the ones that build and render
 * rigs through rig-c, which held 96 % of a sequential run's wall time in
 * each of three runs on one machine (the per-suite table in the pull request
 * that closed issue #99). The longest of them alone bounds a concurrent run,
 * and started in print order they would begin last. Scheduling only — the run prints, counts and judges in `SUITES`
 * order whatever this says, and a name here that is no suite's is refused
 * (`dispatchOrder`), because a misspelt name would quietly cost the time it
 * exists to buy.
 */
const STARTED_FIRST: readonly string[] = ['readme-loop', 'chain', 'build', 'check', 'scene', 'assemble-examples', 'propose', 'rig', 'auto-mesh-examples', 'auto-motion', 'build-cost', 'auto-mesh'];

/** The argument that makes this file run one suite, or one unit of a split suite, as a worker, for the parent run, and nothing else. */
/** A sampled process identity: PID reuse must not retain the former holder. */
interface SelftestRssRow { pid: number; parent: number; start: string; bytes: number }

/** Sum discovered descendants, retaining an orphan only while its identity is unchanged. */
function selftestFamilyRss(rows: readonly SelftestRssRow[], known: Map<number, string>, excluded: ReadonlyMap<number, string> = new Map()): number {
  return familyRows(rows.filter(row => excluded.get(row.pid) !== row.start), known).reduce((sum, row) => sum + row.bytes, 0);
}

/** Linux /proc status RSS in KiB; shared pages count once per PID.
 * This samples the selftest family, excluding an ancestor package runner. A blocked event
 * loop or a child shorter than 200 ms can be missed; this line is not a memory guard.
 */
/** Node-compatible process.resourceUsage().maxRSS is KiB, not Bun.Subprocess bytes.
 * The own-process kernel high-water mark and the sampled descendants answer different questions.
 * https://nodejs.org/api/process.html#processresourceusage
 */
function selftestPeakFinish(familyText: () => string, write: (text: string) => void = (text) => { process.stderr.write(text); }): () => string {
  let line: string | null = null;
  return (): string => {
    if (line !== null) return line;
    let own = 'self_max_rss_kib=unavailable';
    try { own = 'self_max_rss_kib=' + process.resourceUsage().maxRSS; } catch { /* not supported by every runtime */ }
    line = 'selftest peak (stderr, never tallied): ' + own + '; ' + familyText() + '\n';
    write(line);
    return line;
  };
}
function startSelftestPeak(excluded: ReadonlyMap<number, string> = new Map()): () => string {
  if (process.platform !== 'linux' || !existsSync('/proc/self/stat')) {
    return selftestPeakFinish(() => 'family RSS unavailable; Linux /proc is required');
  }
  const identity = (text: string): readonly [number, string] => {
    const fields = text.slice(text.lastIndexOf(')') + 2).split(/\s+/);
    return [Number(fields[1]), fields[19]];
  };
  const [, rootStart] = identity(readFileSync('/proc/self/stat', 'utf8'));
  const known = new Map<number, string>([[process.pid, rootStart]]);
  let peak = 0;
  let samples = 0;
  let unreadable = 0;
  const sample = (): void => {
    const rows: SelftestRssRow[] = [];
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const [parent, start] = identity(readFileSync('/proc/' + entry + '/stat', 'utf8'));
        const rss = /^VmRSS:\s+(\d+)\s+kB$/m.exec(readFileSync('/proc/' + entry + '/status', 'utf8'));
        rows.push({ pid: Number(entry), parent, start, bytes: rss === null ? 0 : Number(rss[1]) * 1024 });
      } catch {
        unreadable++;
      }
    }
    peak = Math.max(peak, selftestFamilyRss(rows, known, excluded));
    samples++;
  };
  sample();
  const timer = setInterval(sample, 200);
  timer.unref();
  return selftestPeakFinish(() => {
    clearInterval(timer);
    sample();
    return 'family_rss_bytes=' + peak + '; interval_ms=200; samples=' + samples + '; unreadable_proc_entries=' + unreadable + '; method=linux-proc-status-summed-rss';
  });
}

/** The selftest family's slot budget; this does not change check's raster-union budget. */
const SELFTEST_FAMILY_LIMIT_BYTES = 6 * 1024 ** 3;

interface SelftestPeakVerdict { status: 'pass' | 'fail' | 'skip'; detail: string }

/** Read the emitted receipt, never substitute the parent's maxRSS for its descendants. */
function selftestPeakVerdict(lines: readonly string[], ceiling = SELFTEST_FAMILY_LIMIT_BYTES): SelftestPeakVerdict {
  if (lines.length === 0) return { status: 'skip', detail: 'no family peak receipt; Linux /proc measurement is unavailable' };
  const missing: string[] = [];
  const peaks: number[] = [];
  for (const [i, text] of lines.entries()) {
    const line = text.trim();
    if (/^selftest peak \(stderr, never tallied\): self_max_rss_kib=(?:\d+|unavailable); family RSS unavailable(?:; Linux \/proc is required)?$/.test(line)) {
      missing.push(`receipt ${i + 1}: Linux /proc family RSS unavailable`);
      continue;
    }
    const m = /^selftest peak \(stderr, never tallied\): self_max_rss_kib=(?:\d+|unavailable); family_rss_bytes=(\d+); interval_ms=200; samples=([1-9]\d*); unreadable_proc_entries=\d+; method=linux-proc-status-summed-rss$/.exec(line);
    if (m === null || !Number.isSafeInteger(Number(m[1])) || Number(m[1]) <= 0) return { status: 'fail', detail: `receipt ${i + 1}: malformed or empty family peak line` };
    peaks.push(Number(m[1]));
  }
  const peak = Math.max(0, ...peaks);
  // An unavailable shard cannot conceal a measured failure from another shard.
  if (peak > ceiling) return { status: 'fail', detail: `family_rss_bytes=${peak} exceeds ceiling_bytes=${ceiling}` };
  if (missing.length > 0) return { status: 'skip', detail: missing.join('; ') };
  return { status: 'pass', detail: `family_rss_bytes=${peak} <= ceiling_bytes=${ceiling}; ${peaks.length} measured receipt(s)` };
}

/** The measured operating point for one 6 GiB slot, bounded by the cores actually available. */
function defaultSelftestWorkers(cores: number): number { return Math.min(cores, 2); }

const WORKER_FLAG = '--suite-worker';

/** Fixed sample profiles/features and the case-group suites replay as one suite.
 * Normal, partial and CI runs dispatch exactly these units. */
const SPLIT_SUITES: readonly string[] = ['assemble-examples', 'chain', 'readme-loop', 'check', 'cli'];

/**
 * Issues #1021 and #1456: a suite registered here runs one worker unit per case group, named by its registry in
 * replay order; {@link caseGroupsOf} picks this worker's groups, and the whole suite runs every group in that order.
 */
const CASE_GROUP_UNITS: Readonly<Record<string, readonly string[]>> = {
  // The suites share root helpers. Read their registry keys after module initialization.
  get check() { return checkCaseGroups().map(([key]) => key); },
  get cli() { return cliCaseGroups().map(([key]) => key); },
};

/** How many case groups each case-group suite registers, for a control's detail. */
function caseGroupClause(): string {
  return Object.entries(CASE_GROUP_UNITS).map(([key, groups]) => `${key} uses ${groups.length} case groups`).join(', ');
}

/** The groups of the case-group suite `key` this worker runs, in registry order: every group when the suite runs whole. */
function caseGroupsOf<G extends readonly [string, ...unknown[]]>(key: string, groups: readonly G[]): G[] {
  const part = splitPart(key);
  return groups.filter(([group]) => part.has(group));
}

/** What joins a split suite's key to the example its unit runs, and the closing unit's name. */
const UNIT_MARK = '@';
const END_UNIT = 'end';

/** Unit replay order; sample membership is explicit and never enumerates public art. */
function suiteUnits(key: string, examples: readonly string[]): string[] {
  if (key === 'chain') return [...VALIDATION_VARIANTS, ...VALIDATION_FEATURES.map(group => 'feature-' + group), END_UNIT].map(part => `${key}${UNIT_MARK}${part}`);
  if (key === 'readme-loop') return ['loop-plain', 'loop-posed', 'loop-cloth', END_UNIT].map(part => `${key}${UNIT_MARK}${part}`);
  if (key === 'assemble-examples') return ['standard', END_UNIT].map(part => `${key}${UNIT_MARK}${part}`);
  const groups = CASE_GROUP_UNITS[key];
  if (groups !== undefined) return groups.map((group) => `${key}${UNIT_MARK}${group}`);
  return SPLIT_SUITES.includes(key) ? [...examples.map((e) => `${key}${UNIT_MARK}${e}`), `${key}${UNIT_MARK}${END_UNIT}`] : [key];
}

/** Every unit of a run over `keys`, in print order; a string names why there is no such list. */
function runUnits(keys: readonly string[], examples: readonly string[]): string[] | string {
  if (examples.includes(END_UNIT)) return `an example is named "${END_UNIT}", which is the name of every split suite's closing unit`;
  const unknown = SPLIT_SUITES.filter((k) => !keys.includes(k));
  if (unknown.length > 0) return `the split suite(s) ${unknown.map((k) => `"${k}"`).join(', ')} are no suite of this run`;
  return keys.flatMap((k) => suiteUnits(k, examples));
}

/**
 * Issue #1456, by #1452's placement (#1116's method) over five shards: precedence-constrained longest-first
 * placement over the per-unit median clocks of five green CI runs (44909945516, 44911425998, 44911662160,
 * 44912887953, 44914073049), shard 3 pre-loaded by its median 177 s public-painting allocation step, the #1113
 * sample consumers kept in their shard and relative order. `cli` is now ten case groups, CL26 four of them
 * (cli@usage-a to -d). Their clocks are local (macOS, one worker, a loaded machine) case-line timestamps of one whole
 * `cli` worker run (1109.3 s), scaled by 0.6466 so they sum to cli's 717.3 s CI median. Five shards predict at most
 * 598.9 s per job; the five-shard floor is 568.8 s. RT09 still requires every registered unit exactly once.
 */
const SHARDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['1', ['build', 'scene', 'cli@usage-b', 'mesh-draft', 'check@runPlantedFeetCases', 'check@extremes', 'auto-mesh-examples', 'chain@standard', 'chain@physics', 'chain@feature-contracts', 'readme-loop@loop-plain', 'chain@feature-readme-plain', 'layers-psd']],
  ['2', ['parts', 'check@judgements', 'rig', 'propose', 'boundary-colour', 'influence', 'check@runClothCheckCases', 'alternate-layers', 'check@runFeetLevelCases', 'config', 'check@runContourStepCases', 'check@stretch', 'corpus', 'chain@physics-driven', 'chain@structure', 'chain@feature-authoring', 'readme-loop@loop-cloth', 'assemble-examples@standard', 'assemble-examples@end']],
  ['3', ['retune', 'cli@usage-a', 'check@runAnimationFoldCases', 'cli@cloth', 'chain@no-neck', 'chain@gesture', 'check@seated', 'comfy', 'check@runLimbCheckCases', 'auto-mesh', 'check@runDressRiderCheckCases', 'loop', 'build-cost', 'waist', 'cli@receipts', 'cli@surface', 'alternate-tips', 'limb-layout', 'check@runRiderCheckCases', 'diagnostics', 'cli@artist', 'cli@check-flags', 'contour', 'inputs', 'hybrid-limb', 'check@runRigcIdentityCases', 'check@coincide', 'raster-morph', 'core-pointer', 'skeleton', 'fetch-examples', 'png', 'chain@feature-readme-posed', 'readme-loop@loop-posed', 'readme-loop@end']],
  ['4', ['cli@usage-d', 'remesh', 'check@runEnvironmentCheckCases', 'check@runMotionSeamCases', 'assemble', 'auto-motion', 'check@runBreathAloneCases', 'behind-seams', 'fixed-skeleton', 'check@runClothSettlesCases', 'requirements', 'check@runStressCases', 'mesh-stats', 'chain@cloth', 'chain@physics-mixed', 'chain@travel', 'chain@end', 'chain@feature-readme-cloth']],
  ['5', ['check@fixtures', 'tree', 'cli@usage-c', 'setup-painting', 'check@requirements', 'check@row-scope', 'check@weight-step', 'cli@guide', 'config-write', 'check@runDiscCheckCases', 'front-slot', 'check@runBallCheckCases', 'check@runSweepCheckCases', 'depth-maps', 'limb-slots', 'take-layers', 'contour-wiring', 'editor-receipts', 'chain-inherit', 'arm-split-upgrade', 'painting', 'layers-wrapper', 'keypoints', 'subset-cover', 'ground-examples', 'foot-ownership', 'plausibility', 'structure', 'part-sources', 'raster-warp', 'check@gate-chain', 'winding', 'raster-blur', 'raster-poly', 'joint-contact', 'raster-components', 'sheet', 'prompt', 'propose-corpus', 'inputs-examples', 'check@runMotionSeamWorldCases', 'raster-composite', 'check@runSweepUnitCases', 'raster-resize']],
];/**
 * The part of a split suite this worker runs (issue #395): null when it runs the whole suite, else the example its
 * unit names or {@link END_UNIT}. Set once, by {@link workerMain}, before the suite starts.
 */
let unitPart: string | null = null;

/** What one run of a split suite does: open the section and run what precedes the examples, run one example, run what follows them. */
interface SplitPart {
  head: boolean;
  has: (example: string) => boolean;
  tail: boolean;
}

/** {@link SplitPart} for the suite `key` in this worker: everything when the suite runs whole, else its unit's share. */
function splitPart(key: string): SplitPart {
  const part = unitPart;
  if (part === null) return { head: true, has: () => true, tail: true };
  return { head: suiteUnits(key, [])[0] === `${key}${UNIT_MARK}${part}`, has: (e) => e === part, tail: part === END_UNIT };
}

/** A `say` that prints and counts nothing: what a unit runs to reach a value another unit reports. */
const quietSay = (): void => {};

/**
 * The environment variables renamed with the package: each pair is the name
 * read first and the former name it falls back to. `jobs` sets how many workers
 * run at once (min(available cores, 2) when neither is set);
 * `corpus` names the extra suite's corpus when `--corpus` does not.
 */
const ENV_TWINS = {
  corpus: ['RIG_PARTS_CORPUS', 'SPINE_PARTS_CORPUS'],
  jobs: ['RIG_PARTS_SELFTEST_JOBS', 'SPINE_PARTS_SELFTEST_JOBS'],
} as const satisfies Record<string, readonly [string, string]>;

/** The first of a twin's two names that is set to something other than the empty string, and its value; null when neither is. */
function envTwin(env: Readonly<Record<string, string | undefined>>, twin: readonly [string, string]): { name: string; value: string } | null {
  for (const name of twin) {
    const value = env[name];
    if (value !== undefined && value !== '') return { name, value };
  }
  return null;
}

/** The order workers are started in: `first` in its order, then every other suite in `keys` order. A string names what is wrong. */
function dispatchOrder(keys: readonly string[], first: readonly string[]): string[] | string {
  const unknown = first.filter((k) => !keys.includes(k));
  if (unknown.length > 0) return `the suite(s) ${unknown.map((k) => `"${k}"`).join(', ')} are started first and are no suite of this run`;
  const twice = first.filter((k, i) => first.indexOf(k) !== i);
  if (twice.length > 0) return `the suite(s) ${twice.map((k) => `"${k}"`).join(', ')} are started first twice`;
  return [...first, ...keys.filter((k) => !first.includes(k))];
}

/** What one worker left behind: its exit, everything it printed, and the result file it wrote (null when it wrote none). */
interface UnitMeasurement {
  spec: 'rig-parts-selftest-unit/1';
  suite: string;
  unit: string;
  caseIds: string[];
  profile: { platform: string; arch: string; runtime: string; jobs: number; cores: number; intervalMs: number } | { status: 'UNMEASURED' };
  family: FamilyPeak;
  phases: PhaseRecord | { status: 'UNMEASURED' };
  error?: string;
}

/** Old records and failed workers retain explicit missing coverage instead of fabricated zeroes. */
function unitMeasurement(run: WorkerRun, family = unmeasuredFamily(), measuredProfile = false): UnitMeasurement {
  let phases: UnitMeasurement['phases'] = { status: 'UNMEASURED' };
  try {
    const record = JSON.parse(run.result ?? 'null') as { phases?: PhaseRecord } | null;
    if (record?.phases !== undefined && record.phases !== null) phases = record.phases;
  } catch { /* Replay owns malformed result diagnostics. */ }
  return {
    spec: 'rig-parts-selftest-unit/1', suite: run.key.split(UNIT_MARK)[0], unit: run.key,
    caseIds: [...new Set(run.stdout.split('\n')
      .filter(line => VERDICT_GUTTER.includes(gutterWord(line) ?? ''))
      .map(caseName).filter((name): name is string => name !== null))].sort(),
    profile: measuredProfile ? { platform: process.platform, arch: process.arch, runtime: Bun.version,
      jobs: workerCount(), cores: availableParallelism(), intervalMs: family.intervalMs } : { status: 'UNMEASURED' },
    family, phases,
  };
}

interface WorkerRun {
  key: string;
  status: number | null;
  /** The signal that ended the worker, when one did (issue #977); a record written before #977 has none. */
  signal?: string | null;
  stdout: string;
  stderr: string;
  result: string | null;
  measurement?: UnitMeasurement;
}

/** How a worker ended, as a refusal says it: its exit code, or the signal that killed it (issue #977). */
function workerExitText(run: Pick<WorkerRun, 'status' | 'signal'>): string {
  if (run.status !== null) return String(run.status);
  return typeof run.signal === 'string' && run.signal !== '' ? `on ${run.signal}` : 'on a signal';
}

/** A finished worker child as the run reads it: what it printed, how it ended, and the result file it left or did not. */
function workerRunOf(key: string, status: number | null, signal: string | null, out: readonly Buffer[], err: readonly Buffer[], result: string, extra = ''): WorkerRun {
  return { key, status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') + extra, result: existsSync(result) ? readFileSync(result, 'utf8') : null };
}

/**
 * Hand one suite's worker to the tally as if the suite had run here: print
 * every line it printed, in order, through `print` (which the tally observes),
 * and return the failure count it handed back. A worker that cannot account
 * for its suite — none ran it, it wrote no result, a result for another
 * suite, a result it did not exit 0 after — throws, and `RunTally.of` prints
 * that as the suite's `SUITE_CRASHED` FAIL line, as it does for a suite that
 * throws in-process. A suite that threw inside its worker throws its own stack
 * here, after the lines it printed before it threw.
 */
function replayWorker(key: string, run: WorkerRun | undefined, print: (line: string) => void, printErr: (text: string) => void): number | null {
  if (run === undefined) throw new Error(`no worker ran the suite "${key}", so nothing it would have printed was read`);
  const lines = run.stdout === '' ? [] : run.stdout.replace(/\n$/, '').split('\n');
  for (const line of lines) print(line);
  if (run.stderr !== '') printErr(run.stderr);
  const tail = run.stderr.trim().split('\n').slice(-3).join(' | ');
  if (run.result === null) throw new Error(`the worker for the suite "${key}" exited ${workerExitText(run)} without writing its result${tail === '' ? '' : `: ${tail}`}`);
  let record: { key?: unknown; returned?: unknown; crash?: unknown };
  try {
    record = JSON.parse(run.result) as typeof record;
  } catch {
    throw new Error(`the worker for the suite "${key}" wrote a result that is not JSON: ${run.result.slice(0, 80)}`);
  }
  if (record.key !== key) throw new Error(`the worker for the suite "${key}" wrote the result of the suite ${JSON.stringify(record.key)}`);
  if (typeof record.crash === 'string') {
    const err = new Error(`the suite "${key}" threw in its worker`);
    err.stack = record.crash;
    throw err;
  }
  if (run.status !== 0) throw new Error(`the worker for the suite "${key}" wrote its result and exited ${workerExitText(run)}${tail === '' ? '' : `: ${tail}`}`);
  if (record.returned !== null && !(typeof record.returned === 'number' && Number.isInteger(record.returned) && record.returned >= 0)) {
    throw new Error(`the worker for the suite "${key}" handed back ${JSON.stringify(record.returned)}, which is neither a failure count nor null`);
  }
  return record.returned;
}

/**
 * Where the suites the run tallied are not every suite of the run, once each
 * and in order. Empty is agreement. This is what holds the union of what the
 * workers ran to the whole run: a suite dropped from the dispatch is a block
 * missing here, whatever the workers printed.
 */
function suiteSetFaults(tallied: readonly string[], expected: readonly string[]): string[] {
  const faults: string[] = [];
  const missing = expected.filter((k) => !tallied.includes(k));
  const extra = tallied.filter((k) => !expected.includes(k));
  if (missing.length > 0) faults.push(`the suite(s) ${missing.map((k) => `"${k}"`).join(', ')} are suites of this run and were never tallied`);
  if (extra.length > 0) faults.push(`the suite(s) ${extra.map((k) => `"${k}"`).join(', ')} were tallied and are no suite of this run`);
  if (missing.length === 0 && extra.length === 0 && tallied.join('\n') !== expected.join('\n')) faults.push(`the suites were tallied as ${tallied.join(', ')}, not in the order ${expected.join(', ')}`);
  return faults;
}

/**
 * The worker's whole job: run the one suite, or the one unit of a split suite, named after `WORKER_FLAG`, let it
 * print, and write what it handed back under that name.
 */
function workerMain(argv: readonly string[], pre = false): void {
  const key = argv[argv.indexOf(pre ? PRE_WORKER_FLAG : WORKER_FLAG) + 1];
  const at = argv.indexOf('--result');
  const result = at === -1 ? undefined : argv[at + 1];
  const mark = key === undefined ? -1 : key.indexOf(UNIT_MARK);
  const suiteKey = mark === -1 ? key : key.slice(0, mark);
  const suite = pre ? PRE_WORKERS.find(([k]) => k === suiteKey) : SUITES.find(([k]) => k === suiteKey);
  const units = runUnits(SUITES.map(([k]) => k), []);
  const known = mark === -1 || (typeof units !== 'string' && units.includes(key));
  if (suite === undefined || !known || result === undefined) {
    console.error(`selftest: ${WORKER_FLAG} needs one of this run's suites or units and --result <file>; got ${JSON.stringify(key)} and ${JSON.stringify(result)}${typeof units === 'string' ? ` (${units})` : ''}`);
    process.exit(2);
  }
  unitPart = mark === -1 ? null : key.slice(mark + 1);
  beginPhases();
  let record: { key: string; returned: number | null } | { key: string; crash: string };
  try {
    record = { key, returned: suite[1](corpusDir()) };
  } catch (err) {
    record = { key, crash: (err as Error).stack ?? String(err) };
  }
  writeFileSync(result, JSON.stringify({ ...record, phases: finishPhases() }));
}

/** How many workers run at once: `ENV_TWINS.jobs` when set, a positive whole number or the run exits 2; else min(available cores, 2) for a 6 GiB slot. */
function workerCount(): number {
  const set = envTwin(process.env, ENV_TWINS.jobs);
  if (set === null) return defaultSelftestWorkers(availableParallelism());
  if (!/^[1-9]\d*$/.test(set.value)) {
    console.error(`selftest: ${set.name} is ${JSON.stringify(set.value)}; a positive whole number of workers is required`);
    process.exit(2);
  }
  return Number(set.value);
}

function launchWorker(key: string, corpus: string | null, dir: string, pre = false, measure = unitMeasurement, observe = observeFamily): Promise<WorkerRun> {
  const result = join(dir, `${key}.json`);
  const args = [import.meta.path, pre ? PRE_WORKER_FLAG : WORKER_FLAG, key, '--result', result, ...(corpus === null ? [] : ['--corpus', corpus])];
  return new Promise((done) => {
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const shard = SHARDS.find(([, units]) => units.includes(key))?.[0];
    const cache = process.env.RIG_PARTS_VALIDATION_CACHE;
    const env = shard === undefined || cache === undefined || process.env.RIG_PARTS_VALIDATION_SHARD !== undefined ? process.env :
      { ...process.env, RIG_PARTS_VALIDATION_CACHE: join(cache, 'shard-' + shard), RIG_PARTS_VALIDATION_SHARD: shard };
    const child = spawn(process.execPath, args, { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    let finishPeak: () => Promise<FamilyPeak>;
    try { finishPeak = child.pid === undefined ? async () => unmeasuredFamily() : observe(child.pid, result + '.rss'); }
    catch (error) { finishPeak = async () => { throw error; }; }
    let finished = false;
    const finish = async (status: number | null, signal: string | null, extra: string): Promise<void> => {
      if (finished) return;
      finished = true;
      let run: WorkerRun = { key, status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') + extra, result: null };
      let readError: unknown = null;
      try { run = workerRunOf(key, status, signal, out, err, result, extra); }
      catch (error) { readError = error; }
      try {
        const family = await finishPeak();
        if (readError !== null) throw readError;
        run.measurement = measure(run, family, true);
      } catch (error) {
        run.measurement = {
          spec: 'rig-parts-selftest-unit/1', suite: key.split(UNIT_MARK)[0], unit: key,
          caseIds: [...new Set(run.stdout.split('\n').filter(line => VERDICT_GUTTER.includes(gutterWord(line) ?? ''))
            .map(caseName).filter((name): name is string => name !== null))].sort(),
          profile: { status: 'UNMEASURED' }, family: unmeasuredFamily(), phases: { status: 'UNMEASURED' },
          error: error instanceof Error ? error.message : String(error),
        };
      } finally {
        done(run);
      }
    };
    child.on('error', (e) => finish(null, null, `could not start the worker: ${e.message}\n`));
    child.on('close', (status, signal) => finish(status, signal, ''));
  });
}

/** Start every suite's worker, `jobs` at a time in `order`; each suite's promise settles when its worker has exited. */
function startWorkers(order: readonly string[], jobs: number, launch: (key: string) => Promise<WorkerRun>): Map<string, Promise<WorkerRun>> {
  const settle = new Map<string, (run: WorkerRun) => void>();
  const runs = new Map<string, Promise<WorkerRun>>();
  for (const key of order) runs.set(key, new Promise<WorkerRun>((done) => settle.set(key, done)));
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < order.length) {
      const key = order[next++];
      const run = await launch(key);
      settle.get(key)?.(run);
    }
  };
  for (let i = 0; i < Math.min(jobs, order.length); i++) void lane();
  return runs;
}

/**
 * Each worker's wall time, for the run's log (issue #395: the CI log carried no per-suite time, so which suites hold
 * the job's minutes could not be read off it). Written to stderr only: the tally observes stdout, nothing compares
 * stderr, and a time is the one thing two runs of the same tree never agree on. One line per suite in `keys` order:
 * its seconds, then when its worker started and ended, from the parent's start.
 */
function workerClockText(keys: readonly string[], clock: ReadonlyMap<string, readonly [number, number]>, jobs: number, wallMs: number): string {
  const s = (ms: number): string => (ms / 1000).toFixed(1);
  const lines = [`selftest clock (stderr, never tallied): ${jobs} worker(s) at once on ${availableParallelism()} available core(s); every worker done at ${s(wallMs)} s`];
  for (const key of keys) {
    const at = clock.get(key);
    lines.push(at === undefined ? `  clock  ${key}  no worker finished` : `  clock  ${key}  ${s(at[1] - at[0])} s  (+${s(at[0])} .. +${s(at[1])})`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Where a partition of the run's units into shards is not every unit once (issue #395): a unit in no shard, a unit
 * placed twice, a name that is no unit, a shard named twice, a shard with no unit. Empty is agreement.
 */
function shardFaults(shards: ReadonlyArray<readonly [string, readonly string[]]>, units: readonly string[]): string[] {
  const faults: string[] = [];
  const names = shards.map(([n]) => n);
  const twiceNamed = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  if (twiceNamed.length > 0) faults.push(`the shard(s) ${twiceNamed.map((n) => `"${n}"`).join(', ')} are named twice`);
  for (const [n, us] of shards) if (us.length === 0) faults.push(`the shard "${n}" holds no unit`);
  const placed = shards.flatMap(([n, us]) => us.map((u) => [n, u] as const));
  for (const u of units) {
    const at = placed.filter(([, x]) => x === u).map(([n]) => `"${n}"`);
    if (at.length === 0) faults.push(`the unit "${u}" is in no shard, so a sharded run would never run it`);
    if (at.length > 1) faults.push(`the unit "${u}" is placed ${at.length} times (shard ${at.join(', ')}), so a sharded run would run it ${at.length} times`);
  }
  const unknown = placed.filter(([, u]) => !units.includes(u));
  if (unknown.length > 0) faults.push(`the shard entr(ies) ${unknown.map(([n, u]) => `"${u}" in shard "${n}"`).join(', ')} are no unit of this run`);
  return faults;
}

/** One unit's worker as a shard recorded it: the run, and when its worker started and ended, in ms from the shard's start. */
interface RecordedUnit extends WorkerRun {
  began: number;
  ended: number;
}

/** One shard's record, as `--record` writes it and `--merge` reads it. */
interface ShardRecord {
  spec: string;
  shard: string;
  jobs: number;
  cores: number;
  peakLine?: string;
  producerStreams?: ValidationStream[];
  units: RecordedUnit[];
}

const SHARD_RECORD_SPEC = 'rig-parts-selftest-shard/2';
const LEGACY_SHARD_RECORD_SPEC = 'rig-parts-selftest-shard/1';

/** A shard record read from its text, or what is wrong with it. */
function parseShardRecord(text: string): ShardRecord | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return 'not JSON';
  }
  if (typeof raw !== 'object' || raw === null) return 'not a JSON object';
  const r = raw as Partial<ShardRecord>;
  if (r.spec !== SHARD_RECORD_SPEC && r.spec !== LEGACY_SHARD_RECORD_SPEC) return `spec ${JSON.stringify(r.spec ?? null)}; one of "${LEGACY_SHARD_RECORD_SPEC}" or "${SHARD_RECORD_SPEC}" is required`;
  if (typeof r.shard !== 'string' || typeof r.jobs !== 'number' || typeof r.cores !== 'number' || !Array.isArray(r.units)) return 'shard, jobs, cores or units is absent or of the wrong type';
  if (r.peakLine !== undefined && typeof r.peakLine !== 'string') return 'peakLine is not a string';
  if (r.producerStreams !== undefined && !validValidationStreams(r.producerStreams)) return 'producerStreams does not account for its producer rows';
  if (r.producerStreams?.some(stream => stream.shard !== 'shard-' + r.shard)) return 'producerStreams names another shard';
  for (const u of r.units as unknown[]) {
    const x = (typeof u === 'object' && u !== null ? u : {}) as Partial<RecordedUnit>;
    const ok =
      typeof x.key === 'string' &&
      (x.status === null || typeof x.status === 'number') &&
      (x.signal === undefined || x.signal === null || typeof x.signal === 'string') &&
      typeof x.stdout === 'string' &&
      typeof x.stderr === 'string' &&
      (x.result === null || typeof x.result === 'string') &&
      typeof x.began === 'number' &&
      typeof x.ended === 'number';
    if (!ok) return `the unit entry ${JSON.stringify(x.key ?? null)} lacks one of key, status, stdout, stderr, result, began and ended, or holds one of the wrong type`;
    if (x.measurement === undefined && r.spec === SHARD_RECORD_SPEC) return `the unit entry ${JSON.stringify(x.key)} lacks its required measurement`;
    if (x.measurement === undefined) x.measurement = unitMeasurement(x as RecordedUnit);
    if (typeof x.measurement !== 'object' || x.measurement === null ||
      x.measurement.spec !== 'rig-parts-selftest-unit/1' || x.measurement.unit !== x.key ||
      x.measurement.suite !== x.key?.split(UNIT_MARK)[0] ||
      !Array.isArray(x.measurement.caseIds) || !x.measurement.caseIds.every(id => typeof id === 'string') ||
      x.measurement.caseIds.join('\n') !== unitMeasurement(x as RecordedUnit).caseIds.join('\n') ||
      !validMeasurementProfile(x.measurement.profile) ||
      !measurementPayloadValid(x.measurement.family, x.measurement.phases)) return `the unit entry ${JSON.stringify(x.key)} has an invalid measurement payload or unit identity`;
  }
  return r as ShardRecord;
}

function validMeasurementProfile(profile: UnitMeasurement['profile']): boolean {
  if (typeof profile !== 'object' || profile === null) return false;
  if ('status' in profile) return profile.status === 'UNMEASURED';
  return typeof profile.platform === 'string' && typeof profile.arch === 'string' && typeof profile.runtime === 'string' &&
    Number.isSafeInteger(profile.jobs) && profile.jobs > 0 && Number.isSafeInteger(profile.cores) && profile.cores > 0 &&
    profile.intervalMs === 200;
}

/**
 * Where a set of shard records is not one run of every unit once (issue #395): a shard with no record or with two, a
 * record for no shard, a record whose units are not its shard's, and — across every record — a unit recorded by no
 * shard or by two, and a recorded unit that is no unit of this run. Empty is agreement, and only then does the merge
 * replay anything.
 */
function recordFaults(records: readonly ShardRecord[], shards: ReadonlyArray<readonly [string, readonly string[]]>, units: readonly string[]): string[] {
  const faults: string[] = [];
  for (const [n] of shards) {
    const count = records.filter((r) => r.shard === n).length;
    if (count === 0) faults.push(`the shard "${n}" left no record`);
    if (count > 1) faults.push(`the shard "${n}" left ${count} records`);
  }
  for (const r of records) {
    const def = shards.find(([n]) => n === r.shard);
    if (def === undefined) {
      faults.push(`a record names the shard "${r.shard}", which is no shard of this run`);
      continue;
    }
    const ran = r.units.map((u) => u.key);
    if ([...ran].sort().join('\n') !== [...def[1]].sort().join('\n')) faults.push(`the shard "${r.shard}" recorded ${ran.join(', ') || 'no unit'}, not its units ${def[1].join(', ')}`);
  }
  const recorded = records.flatMap((r) => r.units.map((u) => [r.shard, u.key] as const));
  for (const u of units) {
    const by = recorded.filter(([, k]) => k === u).map(([s]) => `"${s}"`);
    if (by.length === 0) faults.push(`the unit "${u}" was recorded by no shard, so nothing it would have printed was read`);
    if (by.length > 1) faults.push(`the unit "${u}" was recorded ${by.length} times (shard ${by.join(', ')}), so its lines would be counted ${by.length} times`);
  }
  const strangers = [...new Set(recorded.map(([, k]) => k).filter((k) => !units.includes(k)))];
  if (strangers.length > 0) faults.push(`the record(s) hold ${strangers.map((k) => `"${k}"`).join(', ')}, which are no unit of this run`);
  return faults;
}

/**
 * Hand one suite's units to the tally as if the suite had run here (issue #395): each unit's lines, in `units` order,
 * through {@link replayWorker}, and the sum of their failure counts. A suite that ran whole is its one unit. The units
 * of a suite that had nothing to read all hand back null, and so does the suite; units that disagree throw, as a
 * worker that cannot account for itself does.
 */
function replayUnits(key: string, units: readonly string[], runs: ReadonlyArray<WorkerRun | undefined>, print: (line: string) => void, printErr: (text: string) => void): number | null {
  const values = units.map((u, i) => replayWorker(u, runs[i], print, printErr));
  const counts = values.filter((v): v is number => v !== null);
  if (counts.length === 0) return null;
  if (counts.length < values.length) {
    throw new Error(`the units of the suite "${key}" disagree whether it ran: ${units.filter((_, i) => values[i] === null).join(', ')} handed back null and ${units.filter((_, i) => values[i] !== null).join(', ')} a count`);
  }
  return counts.reduce((sum, v) => sum + v, 0);
}

/** The arguments that run one shard of the units and write its record, and that merge every shard's record into one run (issue #395). */
const SHARD_FLAG = '--shard';
const RECORD_FLAG = '--record';
const MERGE_FLAG = '--merge';

/** `--only <suite>[,<suite>…]` (issue #500): a PARTIAL run of the named suites, which exits 2 when green and is never a verdict. */
const ONLY_FLAG = '--only';
/** EX_USAGE distinguishes refused arguments from a green partial run (2) and a red run (1). */
const SELFTEST_USAGE_EXIT = 64;
const CORPUS_FLAG = '--corpus';

/** `--summary-json <file>` (issue #725): write a machine-readable summary derived from the same RunTally that prints the console summary. */
const SUMMARY_JSON_FLAG = '--summary-json';
const SUMMARY_JSON_SPEC = 'rig-selftest-summary/1';
const SUMMARY_JSON_TOOL = 'rig-parts';

/** Always included beside a lane's targeted suites; derivation: CONTRIBUTING.md. */
const PRE_SUITES: readonly string[] = ['assemble-examples', 'tree', 'chain', 'run-tally'];
const PRE_WORKER_FLAG = '--pre-worker';
const PRE_WORKERS: ReadonlyArray<readonly [string, (corpus: string | null) => number | null]> = [
  ['assemble-examples', () => runAssembleExamplesSuite(null, true)],
  ['tree', () => runTreeSuite(null, true)],
  ['chain', () => runChainSuite(null, true)],
];
const PRE_FORMS: Readonly<Record<string, string>> = { 'assemble-examples': 'demo/AE02', tree: 'TY12,TY16', chain: 'demo/CH01,CH04,CH05', 'run-tally': 'declaration ownership,RT05,RT14,RT20' };

function preRunFaults(tally: RunTally, selected: readonly string[]): string[] {
  return [...tallyFaults(tally.blocks, tally.gutter, tally.total),
    ...suiteSetFaults(tally.blocks.map(b => b.key), selected),
    ...tally.blocks.filter(b => !b.ran || b.controls === 0 || b.skips.length > 0).map(b => `${b.key}: pre form is incomplete (SKIP/HOLE/empty)`)];
}
function preRunExit(tally: RunTally, selected: readonly string[]): 0 | 1 | 2 {
  return preRunFaults(tally, selected).length > 0 ? 2 : tally.failures > 0 ? 1 : 0;
}

/** The actual selector, also used by focused regression controls. */
function preSuiteSelection(targeted: readonly string[]): string[] {
  const keys = [...SUITES.map(([key]) => key), TALLY_SUITE];
  const selected = [...new Set([...PRE_SUITES, ...targeted])];
  const unknown = selected.filter(key => !keys.includes(key));
  if (unknown.length > 0) throw new Error(`selftest:pre: unknown suites [${unknown.join(', ')}]`);
  if (selected.length === keys.length) throw new Error('selftest:pre cannot select the full tree; its full verdict belongs to PR CI');
  return selected;
}

async function preMain(argv: readonly string[]): Promise<void> {
  const args = readRunArgs(argv, [[ONLY_FLAG, '<suite>[,<suite>…]'], [SUMMARY_JSON_FLAG, '<file>']]);
  if (Array.isArray(args)) refuseArgs(args);
  const keys = [...SUITES.map(([key]) => key), TALLY_SUITE];
  const read = readOnlyList(args.get(ONLY_FLAG) ?? PRE_SUITES.join(','), keys);
  if (Array.isArray(read)) refuseArgs(read);
  let selected: string[];
  try {
    selected = [...preSuiteSelection([...read]).filter(k => k !== TALLY_SUITE), TALLY_SUITE];
  } catch (err) {
    console.error(`selftest:pre: INCOMPLETE — ${(err as Error).message}`);
    process.exit(SELFTEST_USAGE_EXIT);
  }
  if (validationInput(ROOT) === null) {
    console.error('selftest:pre: INCOMPLETE — missing original validation sample inputs; regenerate the sample. Full forms and full verdict: PR CI.');
    process.exitCode = 2;
    return;
  }
  const additionalSources = Object.fromEntries(SELFTEST_MODULE_FILES.map(file => [file, readFileSync(join(ROOT, file), 'utf8')]));
  const names = sourceCaseNames(readFileSync(import.meta.path, 'utf8'),
    [...SUITES.map(([key, fn]) => [key, fn.name] as const), [TALLY_SUITE, runTallySuite.name]], additionalSources);
  const prefixes = casePrefixFaults([...names].map(([key, names]) => ({ key, names })));
  console.log(`selftest:pre: literal reporter declarations in ${[...names.values()].filter(n => n.length > 0).length}/${names.size} suites; imported/computed names remain CI's live-tally responsibility.`);
  if (prefixes.length > 0) {
    for (const fault of prefixes) console.error(`selftest:pre: FAIL source case-prefix: ${fault}`);
    process.exitCode = 1;
    return;
  }
  console.log('selftest:pre: fixed minimum forms, one worker; full forms and full-tree verdict: PR CI.');
  const dir = temp('pre');
  const tally = new RunTally();
  const printLine = console.log;
  const clock: Record<string, number> = {};
  console.log = (...values: unknown[]): void => {
    tally.observe(values.map(String).join(' '));
    printLine(...values);
  };
  try {
    for (const key of selected.filter(k => k !== TALLY_SUITE)) {
      const began = performance.now();
      const run = await launchWorker(key, null, dir, PRE_WORKERS.some(([k]) => k === key));
      tally.of(key, () => replayWorker(key, run, line => console.log(line), text => process.stderr.write(text)));
      clock[key] = (performance.now() - began) / 1000;
    }
    const began = performance.now();
    tally.of(TALLY_SUITE, () => runPreTallySuite(tally));
    clock[TALLY_SUITE] = (performance.now() - began) / 1000;
  } finally {
    console.log = printLine;
    rmSync(dir, { recursive: true, force: true });
  }
  for (const key of selected) console.error(`selftest:pre clock ${key}: ${clock[key]?.toFixed(3)} s`);
  const faults = preRunFaults(tally, selected);
  const code = preRunExit(tally, selected);
  const summary = args.get(SUMMARY_JSON_FLAG);
  if (summary !== undefined) writeFileSync(resolve(summary), JSON.stringify({
    ...buildSummaryJson(tally, new Set(selected), faults, code),
    spec: 'rig-parts-pre/1', scope: 'fixed minimum forms', partial: true,
    forms: Object.fromEntries(selected.map(k => [k, PRE_FORMS[k] ?? 'full targeted suite'])), full_verdict: 'PR CI', wall_seconds: clock,
  }, null, 2) + '\n');
  for (const fault of faults) console.error(`selftest:pre: INCOMPLETE ${fault}`);
  console.log(`selftest:pre: ${code === 0 ? 'PASS' : code === 1 ? 'FAIL' : 'INCOMPLETE'} — ${tally.total} case lines in fixed minimum forms only; full forms and full-tree verdict: PR CI.`);
  process.exitCode = code;
}

type SummarySuiteStatus = 'pass' | 'fail' | 'hole' | 'skipped';

interface SummarySuiteEntry {
  suite: string;
  ran: boolean;
  controls: number;
  passed: number;
  failed: number;
  skipped: number;
  status: SummarySuiteStatus;
  reason: string | null;
}

interface SummarySkipEntry {
  suite: string;
  name: string;
  reason: string;
  hole: boolean;
}

interface SummaryHoleEntry {
  suite: string;
  name: string;
  reason: string;
}

interface SelftestSummaryJson {
  spec: string;
  tool: string;
  exit: 0 | 1 | 2;
  partial: boolean;
  only: string[] | null;
  faults: string[];
  totals: {
    suites: number;
    ran: number;
    skipped_suites: number;
    controls: number;
    passed: number;
    failed: number;
    skipped: number;
    holes: number;
  };
  suites: SummarySuiteEntry[];
  skips: SummarySkipEntry[];
  holes: SummaryHoleEntry[];
}

/**
 * Every flag the parent run reads, and the value it takes (issue #500). Each takes exactly one value, and nothing else
 * may stand on the command line: an unknown flag, a stray word, a flag given twice or one with no value is refused by
 * name before any suite starts. Until then the parent read the flags it knew and ignored the rest, so `--suite
 * assemble` and `--only tree` each ran every suite for the length of a whole run and said nothing about the word it had
 * dropped. `--suite-worker` is not here: it is the worker's own command line, which {@link workerMain} reads.
 */
const RUN_FLAGS: ReadonlyArray<readonly [string, string]> = [
  [CORPUS_FLAG, '<dir>'],
  [SHARD_FLAG, '<name>'],
  [RECORD_FLAG, '<file>'],
  [MERGE_FLAG, '<dir>'],
  [ONLY_FLAG, '<suite>[,<suite>…]'],
  [SUMMARY_JSON_FLAG, '<file>'],
];

/** The flags, as the refusal lists them. */
function runFlagsText(flags: ReadonlyArray<readonly [string, string]>): string {
  return flags.map(([f, v]) => `${f} ${v}`).join(', ');
}

/**
 * The parent run's command line read against `flags` (issue #500): each flag's value, or every refusal it holds — a
 * flag that is not one of them, a word that follows no flag, a flag given twice, a flag with no value. Nothing is read
 * generously, because whatever a guess decided would decide which suites a verdict covers.
 */
function readRunArgs(argv: readonly string[], flags: ReadonlyArray<readonly [string, string]>): Map<string, string> | string[] {
  const values = new Map<string, string>();
  const refusals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    const known = flags.some(([f]) => f === token);
    if (!known) {
      refusals.push(token.startsWith('-') ? `${JSON.stringify(token)} is no flag of this run` : `${JSON.stringify(token)} follows no flag; this run takes no positional argument`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.trim() === '' || value.startsWith('--')) {
      refusals.push(`${token} needs a value`);
      continue;
    }
    i++;
    if (values.has(token)) refusals.push(`${token} was given twice`);
    else values.set(token, value);
  }
  return refusals.length > 0 ? refusals : values;
}

/**
 * The suites `--only` names (issue #500), or every refusal it holds: an empty name between its commas, a name given
 * twice, a name that is no suite of this run — which lists the suites, since the caller who misspelt one needs the
 * spelling. `suites` is the run's registry, {@link SUITES} and the tally's own suite, so no second list of names is kept
 * beside it.
 */
function readOnlyList(value: string, suites: readonly string[]): Set<string> | string[] {
  const seen = new Set<string>();
  const refusals: string[] = [];
  const unknown: string[] = [];
  for (const name of value.split(',')) {
    if (name === '') refusals.push(`${ONLY_FLAG} ${value} holds an empty name between its commas`);
    else if (seen.has(name)) refusals.push(`${ONLY_FLAG} ${value} names the suite "${name}" twice`);
    else if (!suites.includes(name)) unknown.push(name);
    seen.add(name);
  }
  if (unknown.length > 0) refusals.push(`${ONLY_FLAG} names ${unknown.map((n) => `"${n}"`).join(', ')}, which ${unknown.length === 1 ? 'is no suite' : 'are no suites'} of this run; the suites are ${suites.join(', ')}`);
  return refusals.length > 0 ? refusals : seen;
}

/** Print every refusal and exit EX_USAGE, before any suite has started. */
function refuseArgs(refusals: readonly string[]): never {
  for (const r of refusals) console.error(`selftest: ${r}`);
  console.error(`selftest: the flags are ${runFlagsText(RUN_FLAGS)}; a run with none is the whole run`);
  process.exit(SELFTEST_USAGE_EXIT);
}

/**
 * How a run with `--only` ends (issue #500), or null when it is not partial — no flag, or a flag naming every suite,
 * which is the whole run spelled longhand and ends like one. A partial run never prints the summary: green, its last
 * line says it was partial and names what it skipped, and it exits 2; red, it exits 1 as the whole run would, because
 * a red found in part is a red in the whole.
 */
function partialVerdict(ran: readonly string[], skipped: readonly string[], cases: number, failures: number): { code: 1 | 2; err: string | null; out: string } | null {
  if (skipped.length === 0) return null;
  const out =
    `rig-parts selftest: PARTIAL run (${ONLY_FLAG}) — not a verdict on the tree. ${ran.length} suite(s) ran [${ran.join(', ')}] over ${cases} case line(s); ` +
    `${skipped.length} suite(s) were not run [${skipped.join(', ')}]. The full verdict belongs to PR CI's sharded run.`;
  return failures > 0 ? { code: 1, err: `rig-parts selftest: ${failures} control(s) failed`, out } : { code: 2, err: null, out };
}

/** Build the machine-readable summary (issue #725) from the same {@link RunTally} that prints the console summary. */
function buildSummaryJson(
  tally: RunTally,
  only: ReadonlySet<string> | null,
  faults: readonly string[],
  exit: 0 | 1 | 2,
): SelftestSummaryJson {
  const suites: SummarySuiteEntry[] = tally.blocks.map((b) => {
    const passed = b.controls - b.fails;
    const failed = b.fails;
    const skipped = b.skips.length;
    const status: SummarySuiteStatus =
      b.fails > 0 || b.returned > 0
        ? 'fail'
        : b.ran
          ? 'pass'
          : b.skips.some((s) => s.hole)
            ? 'hole'
            : 'skipped';
    const reason = b.ran ? null : (b.skips[0]?.reason ?? null);
    return {
      suite: b.key,
      ran: b.ran,
      controls: b.controls,
      passed,
      failed,
      skipped,
      status,
      reason,
    };
  });
  const skips: SummarySkipEntry[] = tally.blocks.flatMap((b) =>
    b.skips.map((s) => ({
      suite: b.key,
      name: s.name,
      reason: s.reason,
      hole: s.hole,
    })),
  );
  const holes: SummaryHoleEntry[] = skips
    .filter((s) => s.hole)
    .map(({ suite, name, reason }) => ({ suite, name, reason }));
  const ranCount = suites.filter((s) => s.ran).length;
  const skippedSuitesCount = suites.length - ranCount;
  const passedTotal = suites.reduce((sum, s) => sum + s.passed, 0);
  const failedTotal = suites.reduce((sum, s) => sum + s.failed, 0);
  const partial = only !== null && suites.some((s) => !only.has(s.suite));
  return {
    spec: SUMMARY_JSON_SPEC,
    tool: SUMMARY_JSON_TOOL,
    exit,
    partial,
    only: only === null ? null : [...only],
    faults: [...faults],
    totals: {
      suites: suites.length,
      ran: ranCount,
      skipped_suites: skippedSuitesCount,
      controls: tally.total,
      passed: passedTotal,
      failed: failedTotal,
      skipped: skips.length,
      holes: holes.length,
    },
    suites,
    skips,
    holes,
  };
}

function writeSummaryJson(path: string, doc: SelftestSummaryJson): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
}

const SUMMARY_CLAUSE_SUITES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['raster-op', ['raster-components', 'raster-morph', 'raster-blur', 'raster-resize', 'raster-warp', 'raster-poly', 'raster-composite']],
  ['codec', ['png']],
  ['wrapper-reader', ['layers-wrapper']],
  ['PSD-reader', ['layers-psd']],
  ['config', ['config']],
  ['parts.json', ['parts']],
  ['sheet', ['sheet']],
  ['CLI', ['cli']],
  ['assemble', ['assemble']],
  ['plausibility', ['plausibility']],
  ['propose', ['propose']],
  ['keypoints', ['keypoints']],
  ['painting', ['painting']],
  ['structure', ['structure']],
  ['diagnostics', ['diagnostics']],
  ['rig', ['rig']],
  ['chain-inherit', ['chain-inherit']],
  ['contour-mesh', ['contour']],
  ['contour-wiring', ['contour-wiring']],
  ['auto-mesh', ['auto-mesh']],
  ['check', ['check']],
  ['requirements', ['requirements']],
  ['fixed-skeleton', ['fixed-skeleton']],
  ['setup-painting', ['setup-painting']],
  ['boundary-colour', ['boundary-colour']],
  ['behind-seams', ['behind-seams']],
  ['loop-encoder', ['loop']],
  ['skeleton', ['skeleton']],
  ['inputs', ['inputs']],
  ['fetch-examples', ['fetch-examples']],
  ['prompt', ['prompt']],
  ['comfy-adapter', ['comfy']],
  ['build', ['build']],
  ['scene', ['scene']],
  ['tree', ['tree']],
  ['tally', ['run-tally']],
  ['corpus', ['corpus']],
  ['example-propose', ['propose-corpus']],
  ['assemble-example', ['assemble-examples']],
  ['example-inputs', ['inputs-examples']],
  ['example-auto-mesh', ['auto-mesh-examples']],
  ['example-chain', ['chain']],
  ['readme-loop', ['readme-loop']],
];

/** Where a `SelftestSummaryJson` disagrees with its `RunTally`, the printed summary/PARTIAL lines, or the exit code (issue #725). */
function summaryAgreementFaults(
  doc: SelftestSummaryJson,
  tally: RunTally | null,
  printedOut: string,
  printedErr: string,
  expectedExit: number | null,
): string[] {
  const faults: string[] = [];
  if (doc.spec !== SUMMARY_JSON_SPEC) faults.push(`summary JSON spec=${JSON.stringify(doc.spec)}, required ${JSON.stringify(SUMMARY_JSON_SPEC)}`);
  if (doc.tool !== SUMMARY_JSON_TOOL) faults.push(`summary JSON tool=${JSON.stringify(doc.tool)}, required ${JSON.stringify(SUMMARY_JSON_TOOL)}`);
  if (expectedExit !== null && doc.exit !== expectedExit) {
    faults.push(`summary JSON exit=${doc.exit} disagrees with process exit ${expectedExit}`);
  }
  const bySuite = new Map(doc.suites.map((s) => [s.suite, s]));
  const sumControls = doc.suites.reduce((sum, s) => sum + s.controls, 0);
  const sumPassed = doc.suites.reduce((sum, s) => sum + s.passed, 0);
  const sumFailed = doc.suites.reduce((sum, s) => sum + s.failed, 0);
  const sumSkipped = doc.suites.reduce((sum, s) => sum + s.skipped, 0);
  const ranSuites = doc.suites.filter((s) => s.ran).map((s) => s.suite);
  const unranSuites = doc.suites.filter((s) => !s.ran).map((s) => s.suite);
  if (doc.totals.suites !== doc.suites.length) faults.push(`summary JSON totals.suites=${doc.totals.suites} disagrees with suites.length=${doc.suites.length}`);
  if (doc.totals.ran !== ranSuites.length) faults.push(`summary JSON totals.ran=${doc.totals.ran} disagrees with ran suite count ${ranSuites.length}`);
  if (doc.totals.skipped_suites !== unranSuites.length) faults.push(`summary JSON totals.skipped_suites=${doc.totals.skipped_suites} disagrees with unran suite count ${unranSuites.length}`);
  if (doc.totals.controls !== sumControls) faults.push(`summary JSON totals.controls=${doc.totals.controls} disagrees with summed suite controls ${sumControls}`);
  if (doc.totals.passed !== sumPassed) faults.push(`summary JSON totals.passed=${doc.totals.passed} disagrees with summed suite passed ${sumPassed}`);
  if (doc.totals.failed !== sumFailed) faults.push(`summary JSON totals.failed=${doc.totals.failed} disagrees with summed suite failures ${sumFailed}`);
  if (doc.totals.skipped !== sumSkipped || doc.totals.skipped !== doc.skips.length) {
    faults.push(`summary JSON totals.skipped=${doc.totals.skipped} disagrees with summed suite skips ${sumSkipped} and skips.length=${doc.skips.length}`);
  }
  if (doc.totals.holes !== doc.holes.length) faults.push(`summary JSON totals.holes=${doc.totals.holes} disagrees with holes.length=${doc.holes.length}`);

  if (tally !== null) {
    if (doc.totals.controls !== tally.total) {
      faults.push(`summary JSON totals.controls=${doc.totals.controls} disagrees with tally.total=${tally.total}`);
    }
    if (doc.suites.length !== tally.blocks.length) {
      faults.push(`summary JSON has ${doc.suites.length} suite(s); tally has ${tally.blocks.length}`);
    }
    for (let i = 0; i < Math.min(doc.suites.length, tally.blocks.length); i++) {
      const s = doc.suites[i];
      const b = tally.blocks[i];
      const bPassed = b.controls - b.fails;
      if (s.suite !== b.key || s.ran !== b.ran || s.controls !== b.controls || s.passed !== bPassed || s.failed !== b.fails || s.skipped !== b.skips.length) {
        faults.push(
          `suite "${b.key}" summary JSON has ran=${s.ran}, controls=${s.controls}, passed=${s.passed}, failed=${s.failed}, skipped=${s.skipped}; ` +
            `tally has ran=${b.ran}, controls=${b.controls}, passed=${bPassed}, failed=${b.fails}, skipped=${b.skips.length}`,
        );
      }
    }
    const tallyHoles = tally.blocks.flatMap((b) => b.skips.filter((sk) => sk.hole).map((sk) => `${b.key}:${sk.name}`));
    const jsonHoles = doc.holes.map((h) => `${h.suite}:${h.name}`);
    const missingHoles = tallyHoles.filter((h) => !jsonHoles.includes(h));
    const extraHoles = jsonHoles.filter((h) => !tallyHoles.includes(h));
    if (missingHoles.length > 0) faults.push(`summary JSON holes is missing ${missingHoles.length} hole(s) recorded by the tally: ${missingHoles.join(', ')}`);
    if (extraHoles.length > 0) faults.push(`summary JSON holes holds unexpected hole(s) not in the tally: ${extraHoles.join(', ')}`);
  }

  const outLines = printedOut.split('\n').filter((l) => l.trim() !== '');
  const greenLine = outLines.find((l) => l.startsWith('rig-parts selftest: green — ')) ?? null;
  const partialLine = outLines.find((l) => l.startsWith('rig-parts selftest: PARTIAL run ')) ?? null;
  const holeLine = outLines.find((l) => l.startsWith('  ⚠️ HOLE: ')) ?? null;

  if (greenLine !== null) {
    if (doc.partial || doc.only !== null) faults.push(`printed whole-run green summary, but summary JSON has partial=${doc.partial}, only=${JSON.stringify(doc.only)}`);
    const m = /^rig-parts selftest: green — (\d+) control\(s\) over (\d+) suite\(s\): (.+)$/.exec(greenLine);
    if (m === null) {
      faults.push(`printed green summary line did not match expected format: ${JSON.stringify(greenLine)}`);
    } else {
      const printedTotal = Number(m[1]);
      const printedRan = Number(m[2]);
      if (doc.totals.controls !== printedTotal) {
        faults.push(`printed summary total ${printedTotal} control(s) disagrees with summary JSON totals.controls=${doc.totals.controls}`);
      }
      if (doc.totals.ran !== printedRan) {
        faults.push(`printed summary ran ${printedRan} suite(s) disagrees with summary JSON totals.ran=${doc.totals.ran}`);
      }
      const clauseMap = new Map(SUMMARY_CLAUSE_SUITES);
      for (const rawClause of m[3].split(', ')) {
        const cm = /^(?:\+ )?(\d+) (\S+)$/.exec(rawClause);
        if (cm === null) {
          faults.push(`printed summary clause ${JSON.stringify(rawClause)} is not "<count> <label>"`);
          continue;
        }
        const count = Number(cm[1]);
        const label = cm[2];
        const suiteKeys = clauseMap.get(label);
        if (suiteKeys === undefined) {
          faults.push(`printed summary clause ${JSON.stringify(rawClause)} names unknown label ${JSON.stringify(label)}`);
          continue;
        }
        const jsonSum = suiteKeys.reduce((sum, k) => sum + (bySuite.get(k)?.controls ?? 0), 0);
        if (jsonSum !== count) {
          faults.push(`printed summary clause "${rawClause}" (${suiteKeys.join('+')}) disagrees with summary JSON controls=${jsonSum}`);
        }
      }
    }
    const printedHoleSuites =
      holeLine === null
        ? []
        : (/^  ⚠️ HOLE: (.+) did not run, so this run does not cover (?:it|them)\.$/.exec(holeLine)?.[1].split(', ') ?? []);
    if (printedHoleSuites.join(',') !== unranSuites.join(',')) {
      faults.push(`printed HOLE suites [${printedHoleSuites.join(', ')}] disagree with summary JSON unran suites [${unranSuites.join(', ')}]`);
    }
    for (const hs of printedHoleSuites) {
      if (!doc.holes.some((h) => h.suite === hs)) {
        faults.push(`printed HOLE line names "${hs}", which is absent from summary JSON holes`);
      }
    }
  }

  if (partialLine !== null) {
    if (!doc.partial || doc.only === null || doc.only.length === 0) {
      faults.push(`printed PARTIAL line was emitted, but summary JSON has partial=${doc.partial}, only=${JSON.stringify(doc.only)}`);
    }
    const pm = /^rig-parts selftest: PARTIAL run \(--only\) — not a verdict on the tree\. (\d+) suite\(s\) ran \[([^\]]*)\] over (\d+) case line\(s\); (\d+) suite\(s\) were not run \[([^\]]*)\]\./.exec(partialLine);
    if (pm === null) {
      faults.push(`printed PARTIAL line did not match expected format: ${JSON.stringify(partialLine)}`);
    } else {
      const pRanCount = Number(pm[1]);
      const pRanList = pm[2] === '' ? [] : pm[2].split(', ');
      const pCases = Number(pm[3]);
      const pSkipCount = Number(pm[4]);
      const pSkipList = pm[5] === '' ? [] : pm[5].split(', ');
      if (doc.totals.ran !== pRanCount || ranSuites.join(',') !== pRanList.join(',')) {
        faults.push(`printed PARTIAL ran suites (${pRanCount}: [${pRanList.join(', ')}]) disagree with summary JSON (${doc.totals.ran}: [${ranSuites.join(', ')}])`);
      }
      if (doc.totals.controls !== pCases) {
        faults.push(`printed PARTIAL case count ${pCases} disagrees with summary JSON totals.controls=${doc.totals.controls}`);
      }
      if (doc.totals.skipped_suites !== pSkipCount || unranSuites.join(',') !== pSkipList.join(',')) {
        faults.push(`printed PARTIAL skipped suites (${pSkipCount}) disagree with summary JSON (${doc.totals.skipped_suites})`);
      }
    }
  }

  if (printedErr.includes('control(s) failed') && doc.totals.failed === 0) {
    faults.push('stderr reported failed controls, but summary JSON totals.failed=0');
  }
  return faults;
}

function printGreenSummary(tally: RunTally, log: (line: string) => void = console.log): void {
  // the summary begins here
  const n = (key: string): number => tally.countOf(key);
  const raster = ['raster-components', 'raster-morph', 'raster-blur', 'raster-resize', 'raster-warp', 'raster-poly', 'raster-composite'].reduce((sum, k) => sum + n(k), 0);
  const holes = tally.blocks.filter((b) => !b.ran).map((b) => b.key);
  const ran = tally.blocks.length - holes.length;
  const corpusClause = holes.includes('corpus') ? '' : `, + ${n('corpus')} corpus`;
  const chainClause = holes.includes('chain') ? '' : `, + ${n('chain')} example-chain`;
  const behindSeamsClause = holes.includes('behind-seams') ? '' : `, + ${n('behind-seams')} behind-seams`;
  const readmeLoopClause = holes.includes('readme-loop') ? '' : `, + ${n('readme-loop')} readme-loop`;
  const proposeClause = holes.includes('propose-corpus') ? '' : `, + ${n('propose-corpus')} example-propose`;
  const assembleExamplesClause = holes.includes('assemble-examples') ? '' : `, + ${n('assemble-examples')} assemble-example`;
  const inputsClause = holes.includes('inputs-examples') ? '' : `, + ${n('inputs-examples')} example-inputs`;
  const autoExamplesClause = holes.includes('auto-mesh-examples') ? '' : `, + ${n('auto-mesh-examples')} example-auto-mesh`;
  log(
    `rig-parts selftest: green — ${tally.total} control(s) over ${ran} suite(s): ${raster} raster-op, + ${n('png')} codec, ` +
      `+ ${n('layers-wrapper')} wrapper-reader, + ${n('layers-psd')} PSD-reader, + ${n('config')} config, + ${n('parts')} parts.json, ` +
      `+ ${n('sheet')} sheet, + ${n('cli')} CLI, + ${n('assemble')} assemble, + ${n('plausibility')} plausibility, + ${n('propose')} propose, + ${n('keypoints')} keypoints, + ${n('painting')} painting, + ${n('structure')} structure, + ${n('diagnostics')} diagnostics, + ${n('rig')} rig, + ${n('chain-inherit')} chain-inherit, + ${n('contour')} contour-mesh, + ${n('contour-wiring')} contour-wiring, + ${n('auto-mesh')} auto-mesh, + ${n('check')} check, + ${n('requirements')} requirements, + ${n('fixed-skeleton')} fixed-skeleton, + ${n('setup-painting')} setup-painting, + ${n('boundary-colour')} boundary-colour, + ${n('loop')} loop-encoder, + ${n('skeleton')} skeleton, + ${n('inputs')} inputs, + ${n('fetch-examples')} fetch-examples, + ${n('prompt')} prompt, + ${n('comfy')} comfy-adapter, + ${n('build')} build, + ${n('scene')} scene, + ${n('tree')} tree, + ${n('run-tally')} tally${corpusClause}${proposeClause}${assembleExamplesClause}${inputsClause}${autoExamplesClause}${chainClause}${readmeLoopClause}${behindSeamsClause}`,
  );
  if (holes.length > 0) log(`  ⚠️ HOLE: ${holes.join(', ')} did not run, so this run does not cover ${holes.length === 1 ? 'it' : 'them'}.`);
  // the summary ends here
}

/**
 * The run's verdict from its suites' workers: every suite's units replayed through one tally in `keys` order, the
 * tally's own suite, the floor, and the summary. A whole run reads its live workers; a merge reads the shards' records.
 * Both print the same stdout for the same worker lines, because it is this one function.
 */
async function reportRun(
  keys: readonly string[],
  unitsOf: (key: string) => readonly string[],
  runOf: (unit: string) => Promise<WorkerRun | undefined>,
  clockText: () => string,
  cleanup: () => void,
  only: ReadonlySet<string> | null = null,
  summaryJson: string | null = null,
  shardPeakLines: readonly string[] | null = null,
): Promise<void> {
  const tally = new RunTally();
  const printLine = console.log;
  console.log = (...args: unknown[]): void => {
    tally.observe(args.map((a) => (typeof a === 'string' ? a : String(a))).join(' '));
    printLine(...args);
  };
  const printErr = (text: string): void => {
    process.stderr.write(text);
  };
  // Issue #500: a suite `--only` did not name opens its section and prints one SKIP, so the floor holds it as it holds
  // any suite that did not run, and the run's suites are still every suite once and in order.
  const skipped: string[] = [];
  const skip = (key: string, why: string): void => {
    skipped.push(key);
    tally.of(key, () => {
      section(key);
      console.log(`  SKIP  ${key}: not run — ${why}`);
      return null;
    });
  };
  try {
    for (const key of keys) {
      if (only !== null && !only.has(key)) {
        skip(key, ONLY_FLAG);
        continue;
      }
      const units = unitsOf(key);
      const runs: Array<WorkerRun | undefined> = [];
      for (const unit of units) runs.push(await runOf(unit));
      tally.of(key, () => replayUnits(key, units, runs, (line) => console.log(line), printErr));
    }
  } finally {
    cleanup();
  }
  printErr(clockText());
  if (only !== null && !only.has(TALLY_SUITE)) skip(TALLY_SUITE, ONLY_FLAG);
  else if (only !== null && !tally.blocks.some((b) => b.controls > 0)) skip(TALLY_SUITE, `it measures the run it is part of, and no suite before it printed a case; name one beside it in ${ONLY_FLAG}`);
  else tally.of(TALLY_SUITE, () => runTallySuite(tally, () => shardPeakLines ?? [finishSelftestPeak?.() ?? '']));
  console.log = printLine;

  console.log('');
  const floor = [
    ...tallyFaults(tally.blocks, tally.gutter, tally.total),
    ...suiteSetFaults(tally.blocks.map((b) => b.key), [...keys, TALLY_SUITE]),
    ...longLineFaults(tally.longLines),
  ];
  if (floor.length > 0) {
    if (summaryJson !== null) writeSummaryJson(summaryJson, buildSummaryJson(tally, only, floor, 2));
    console.error('rig-parts selftest: this run cannot account for itself — that is not a pass, it is an empty gate');
    for (const f of floor) console.error(`  ${f}`);
    process.exit(2);
  }
  const bad = tally.failures;
  const partial = partialVerdict(
    tally.blocks.map((b) => b.key).filter((k) => !skipped.includes(k)),
    skipped,
    tally.total,
    bad,
  );
  if (partial !== null) {
    if (summaryJson !== null) writeSummaryJson(summaryJson, buildSummaryJson(tally, only, floor, partial.code));
    if (partial.err !== null) console.error(partial.err);
    console.log(partial.out);
    process.exit(partial.code);
  }
  if (bad > 0) {
    if (summaryJson !== null) writeSummaryJson(summaryJson, buildSummaryJson(tally, only, floor, 1));
    console.error(`rig-parts selftest: ${bad} control(s) failed`);
    process.exit(1);
  }
  printGreenSummary(tally);
  if (summaryJson !== null) writeSummaryJson(summaryJson, buildSummaryJson(tally, only, floor, 0));
}

/**
 * `--shard <name> --record <file>` (issue #395): run the units {@link SHARDS} gives the shard, as workers, `jobs` at a
 * time in the order listed, and write every worker's lines, result and clock to `file`. The shard judges nothing — the
 * merge does — but it prints its units' lines in run order for its own log, its clock on stderr, and exits 1 when a
 * unit wrote no result, exited non-zero or handed back a failure, so the job that ran a red unit is red too.
 */
async function shardMain(shard: string, record: string): Promise<void> {
  const mine = SHARDS.find(([n]) => n === shard)?.[1];
  if (mine === undefined) {
    console.error(`selftest: ${SHARD_FLAG} ${JSON.stringify(shard)} is no shard; the shards are ${SHARDS.map(([n]) => `"${n}"`).join(', ')}`);
    process.exit(SELFTEST_USAGE_EXIT);
  }
  const corpus = corpusDir();
  const jobs = workerCount();
  const results = temp('workers');
  const clock = new Map<string, readonly [number, number]>();
  const t0 = performance.now();
  const runs = startWorkers(mine, jobs, async (unit) => {
    const began = performance.now() - t0;
    const run = await launchWorker(unit, corpus, results);
    clock.set(unit, [began, performance.now() - t0]);
    return run;
  });
  const done: RecordedUnit[] = [];
  try {
    for (const unit of mine) {
      const run = (await runs.get(unit)) as WorkerRun;
      const [began, ended] = clock.get(unit) ?? [0, 0];
      done.push({ ...run, began, ended });
    }
  } finally {
    rmSync(results, { recursive: true, force: true });
  }
  const units = runUnits(SUITES.map(([k]) => k), []) as string[];
  const ordered = [...done].sort((a, b) => units.indexOf(a.key) - units.indexOf(b.key));
  for (const u of ordered) process.stdout.write(u.stdout);
  process.stderr.write(workerClockText(mine, clock, jobs, performance.now() - t0));
  mkdirSync(dirname(record), { recursive: true });
  const peakLine = finishSelftestPeak?.() ?? '';
  const peakVerdict = selftestPeakVerdict([peakLine]);
  const text: ShardRecord = { spec: SHARD_RECORD_SPEC, shard, jobs, cores: availableParallelism(), peakLine, producerStreams: validationStreams(validationScope(ROOT).cache), units: done };
  writeFileSync(record, `${JSON.stringify(text)}\n`);
  const red = done.filter((u) => {
    if (u.status !== 0 || u.result === null) return true;
    const r = JSON.parse(u.result) as { returned?: unknown; crash?: unknown };
    return typeof r.crash === 'string' || (typeof r.returned === 'number' && r.returned > 0);
  });
  if (peakVerdict.status !== 'pass') console.error(`rig-parts selftest: shard ${shard} family peak ${peakVerdict.status.toUpperCase()}: ${peakVerdict.detail}`);
  if (peakVerdict.status === 'fail') process.exit(1);
  if (red.length > 0) {
    console.error(`rig-parts selftest: shard ${shard}: ${red.map((u) => u.key).join(', ')} did not run green; the merge names what failed`);
    process.exit(1);
  }
}

/**
 * `--merge <dir>` (issue #395): read every shard record in `dir`, hold them together to every unit once
 * ({@link recordFaults}), then replay them through {@link reportRun} — the same tally, run-tally suite, floor and summary
 * a whole run prints, so the merged stdout is a whole run's. A record that cannot be read, or a set that is not every
 * unit once, exits 2 before anything is replayed.
 */
async function mergeMain(
  dir: string,
  keys: readonly string[],
  units: readonly string[],
  examples: readonly string[],
  summaryJson: string | null = null,
): Promise<void> {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
  const records: ShardRecord[] = [];
  const faults: string[] = [];
  if (!existsSync(dir)) faults.push(`${MERGE_FLAG} names ${dir}, which does not exist, so no shard's record was read`);
  for (const f of files) {
    const r = parseShardRecord(readFileSync(join(dir, f), 'utf8'));
    if (typeof r === 'string') faults.push(`${f} is no shard record: ${r}`);
    else records.push(r);
  }
  faults.push(...recordFaults(records, SHARDS, units));
  process.stderr.write(`rig-parts selftest: merging ${records.length} shard record(s) from ${dir}: ${records.map((r) => `shard ${r.shard} (${r.units.length} unit(s), ${r.jobs} worker(s) at once on ${r.cores} core(s))`).join(', ') || 'none'}\n`);
  if (faults.length > 0) {
    console.error('rig-parts selftest: the shard records are not one run of every unit once — that is not a pass, it is an empty gate');
    for (const f of faults) console.error(`  ${f}`);
    process.exit(2);
  }
  for (const record of records) {
    if (record.producerStreams === undefined) process.stderr.write(`validation producer stream unavailable: shard ${record.shard}, older record has no producer stream\n`);
  }
  process.stderr.write(validationStreamSummary(records.flatMap(record => record.producerStreams ?? [])) + '\n');
  const byUnit = new Map(records.flatMap((r) => r.units.map((u) => [u.key, { shard: r.shard, run: u }] as const)));
  const clockText = (): string => {
    const s = (ms: number): string => (ms / 1000).toFixed(1);
    const lines = ['selftest clock (stderr, never tallied): the merged shards, each unit\'s worker from its shard\'s start'];
    for (const r of records) lines.push(`  shard ${r.shard}  ${r.units.length} unit(s), ${r.jobs} worker(s) at once on ${r.cores} core(s), every worker done at ${s(Math.max(0, ...r.units.map((u) => u.ended)))} s`);
    for (const u of units) {
      const at = byUnit.get(u);
      lines.push(at === undefined ? `  clock  ${u}  not recorded` : `  clock  ${u}  ${s(at.run.ended - at.run.began)} s  (+${s(at.run.began)} .. +${s(at.run.ended)})  shard ${at.shard}`);
    }
    return `${lines.join('\n')}\n`;
  };
  await reportRun(keys, (key) => suiteUnits(key, examples), async (unit) => byUnit.get(unit)?.run, clockText, () => {}, null, summaryJson, records.map((r) => r.peakLine ?? 'selftest peak (stderr, never tallied): self_max_rss_kib=unavailable; family RSS unavailable'));
}

async function main(): Promise<void> {
  if (process.argv[2] === '--pre') {
    try { await preMain(process.argv.slice(3)); }
    catch (err) { console.error(`selftest:pre: INCOMPLETE — ${(err as Error).message}`); process.exitCode = 2; }
    return;
  }
  if (process.argv.includes(PRE_WORKER_FLAG)) { workerMain(process.argv, true); return; }
  if (process.argv.includes(ASSEMBLE_STAGE_FLAG)) {
    assembleStageMain(process.argv.slice(2));
    return;
  }
  if (process.argv.includes(WORKER_FLAG)) {
    workerMain(process.argv);
    return;
  }
  const keys = SUITES.map(([k]) => k);
  // Issue #500: the whole command line is read before anything starts, and a word this run does not take is refused.
  const args = readRunArgs(process.argv.slice(2), RUN_FLAGS);
  if (Array.isArray(args)) refuseArgs(args);
  const shard = args.get(SHARD_FLAG) ?? null;
  const record = args.get(RECORD_FLAG) ?? null;
  const merge = args.get(MERGE_FLAG) ?? null;
  const onlyValue = args.get(ONLY_FLAG) ?? null;
  const summaryJsonArg = args.get(SUMMARY_JSON_FLAG) ?? null;
  const summaryJson = summaryJsonArg === null ? null : resolve(summaryJsonArg);
  if (onlyValue !== null && (shard !== null || merge !== null)) refuseArgs([`${ONLY_FLAG} and ${SHARD_FLAG} or ${MERGE_FLAG} each choose which suites run; give one of them`]);
  if (summaryJson !== null && shard !== null) refuseArgs([`${SUMMARY_JSON_FLAG} and ${SHARD_FLAG} cannot be combined; a shard writes ${RECORD_FLAG} and produces no run summary`]);
  const onlyRead = onlyValue === null ? null : readOnlyList(onlyValue, [...keys, TALLY_SUITE]);
  if (Array.isArray(onlyRead)) refuseArgs(onlyRead);
  const only = onlyRead;
  if (shard !== null || record !== null || merge !== null) {
    if ((shard === null) !== (record === null) || (merge !== null && shard !== null)) {
      console.error(`selftest: ${SHARD_FLAG} <name> takes ${RECORD_FLAG} <file>, and ${MERGE_FLAG} <dir> stands alone`);
      process.exit(SELFTEST_USAGE_EXIT);
    }
    // The partition is held to every unit once before anything starts, in a shard and in the merge alike.
    const examples: readonly string[] = [];
    const units = runUnits(keys, examples);
    const partition = typeof units === 'string' ? [units] : shardFaults(SHARDS, units);
    if (typeof units === 'string' || partition.length > 0) {
      console.error('rig-parts selftest: the shards are not every unit of the run once');
      for (const f of partition) console.error(`  ${f}`);
      process.exit(2);
    }
    if (shard !== null && record !== null) await shardMain(shard, resolve(record));
    else if (merge !== null) await mergeMain(resolve(merge), keys, units, examples, summaryJson);
    return;
  }
  const corpus = corpusDir();
  const order = dispatchOrder(keys, STARTED_FIRST);
  if (typeof order === 'string') {
    console.error(`selftest: ${order}`);
    process.exit(2);
  }
  // Only the suites a partial run names get a worker; the rest are printed as skipped, in their place.
  const selectedOrder = only === null ? order : order.filter((k) => only.has(k));
  const started = selectedOrder.flatMap(key => suiteUnits(key, []));
  const timed = (only === null ? keys : keys.filter((k) => only.has(k))).flatMap(key => suiteUnits(key, []));
  const jobs = workerCount();
  const results = temp('workers');
  const clock = new Map<string, readonly [number, number]>();
  const t0 = performance.now();
  const runs = startWorkers(started, jobs, async (key) => {
    const began = performance.now() - t0;
    const run = await launchWorker(key, corpus, results);
    clock.set(key, [began, performance.now() - t0]);
    return run;
  });
  await reportRun(
    keys,
    (key) => suiteUnits(key, []),
    (key) => runs.get(key) ?? Promise.resolve(undefined),
    () => workerClockText(timed, clock, jobs, performance.now() - t0),
    () => rmSync(results, { recursive: true, force: true }),
    only,
    summaryJson,
  );
}

// Importing the selector/verdict for focused controls must not launch a run.
export { preSuiteSelection, preRunFaults, preRunExit, summaryAgreementFaults, runMeasurementControls, launchWorker };
const finishSelftestPeak = !import.meta.main || process.argv.includes(WORKER_FLAG) || process.argv.includes(PRE_WORKER_FLAG) || process.argv.includes(ASSEMBLE_STAGE_FLAG) || process.argv.includes(VALIDATION_FEATURE_FLAG) ? null : startSelftestPeak(observerPids);
if (import.meta.main && process.argv[2] === VALIDATION_FEATURE_FLAG) {
  const group = process.argv[3];
  if (!ACTIVE_VALIDATION_FEATURES.includes(group as ValidationFeature) || process.argv[4] !== '--result' || process.argv.length !== 6) throw new Error('invalid validation feature selector');
  await validationFeatureMain(group as ValidationFeature, process.argv[5]);
} else if (import.meta.main) {
  if (finishSelftestPeak !== null) process.on('exit', finishSelftestPeak);
  if (finishSelftestPeak !== null && process.env.RIG_PARTS_VALIDATION_CACHE === undefined) {
    // One parent owns the cache shared by all of this invocation's workers.
    // Independent shards/invocations get independent producers and receipts.
    const cache = temp('validation-cache');
    process.env.RIG_PARTS_VALIDATION_CACHE = cache;
    process.env.RIG_PARTS_VALIDATION_HEAD = validationHead(ROOT);
    process.on('exit', () => {
      if (!process.argv.includes(MERGE_FLAG)) process.stderr.write(validationBuildSummary(cache) + '\n');
      const evidence = process.env.RIG_PARTS_VALIDATION_EVIDENCE;
      if (evidence !== undefined) {
        for (const file of validationFiles(cache)) if (/(?:producer\.log|build\.log|green\.json|build-times\.jsonl|STOP\.json)$/.test(file)) {
          const destination = join(evidence, file); mkdirSync(dirname(destination), { recursive: true }); cpSync(join(cache, file), destination);
        }
      }
      rmSync(cache, { recursive: true, force: true });
    });
  }
  await main();
  finishSelftestPeak?.();
}

export { RunTally, reportMeasuredCase, runDocumentReadCases, treeGuideCase, treeFiles, TEXT_FILE, tallyFaults };

export {
  ENTRY_FIXTURE_SPINE_CORE,
  PRINTED_LINE_LIMIT,
  ROOT,
  SPINE_CORE,
  WC_ARRAYS,
  buildReportForwardProblem,
  buildRig,
  canonJson,
  canonicalCheckPath,
  caseGroupsOf,
  checkBarIs,
  checkBarOutcomes,
  checkBuildMatchesModel,
  checkLegacyProjection,
  checkOutcomeFaults,
  checkRequirementStatuses,
  cliSurface,
  clothBuild,
  codes,
  failLine,
  failLines,
  failedCheckBars,
  fixtureChildDiagnostics,
  foldDocLineFaults,
  isDriveRecord,
  lastLines,
  lineStatus,
  onlyFailedCheckBar,
  plantedFeetRecipeFixture,
  proposalConfig,
  readJsonAt,
  readJsonFile,
  readPartSet,
  refusals,
  runCli,
  runRowReviewFixture1089,
  runRowScopeFixture1089,
  seamDocBullet,
  seamDocFaults,
  seamExampleFaults,
  shippedLoopSeamFaults,
  spawnRigc,
  splitPart,
  startCheckReadScope,
  suiteRigc,
  temp,
  wcDiffPaths,
  withValueAt,
  withoutAssemblyConfig,
  wrapDegrees,
  writeCheckRig,
  writeProposeFixture,
  writeRigFixture,
  writeWrapperFixture,
};
export type {
  CheckReadScope,
};
