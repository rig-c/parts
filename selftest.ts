#!/usr/bin/env bun
import { blankRigcRunClock, RIGC_RENDER_RUN_FILE } from './fixtures/rigc_run_clock.ts';
import './tools/check_row_guard.ts';
import { validationContractControls } from './fixtures/validation_contract.ts';
import { validationPinholeView } from './fixtures/validation_pinholes.ts';
import { validationBuild, validationBuildSummary, validationStreams, validationStreamSummary, validValidationStreams, type ValidationStream, validationProducerReceipt, validationFiles, validationDigest, validationHead, validationInput, validationScope, VALIDATION_VARIANTS, type ValidationBuild } from './fixtures/validation_cache.ts';
import type { ValidationVariant } from './fixtures/validation.ts';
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
import { TEXT_FILE, runDocumentReadCases, runTreeSuite, treeFiles, treeGuideCase } from './selftest/suites/tree.ts';
import { runMeasurementControls, runPreTallySuite, runTallySuite, summaryAgreementFaults } from './selftest/suites/run-tally.ts';
import { runAssembleExampleStage, runAssembleExamplesSuite } from './selftest/suites/assemble-examples.ts';
import { chainCheckWholeFile, runChainSuite, runPublicScenes, runValidationTravelProbe, withoutEyeSquash } from './selftest/suites/chain.ts';
import { readmeLoopLines, readmePasteSections, runReadmeLoop, runReadmeLoopSuite, runValidationReadmeTipDefect } from './selftest/suites/readme-loop.ts';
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
import { beginPhases, finishPhases, measurePhase, measurementPayloadValid, familyRows, observerPids, observeFamily, unmeasuredFamily, type PhaseRecord, type FamilyPeak } from './scripts/selftest_measure.ts';
import { sourceCaseNames } from './scripts/selftest_prefixes.ts';
import { counter, reportMeasuredCase, section, setSuiteRigcIdentityForReport } from './selftest/support.ts';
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
import { runWaistSuite } from './selftest/suites/waist.ts';
import { runCorePointerSuite } from './selftest/suites/core-pointer.ts';
import { BUILD_RUN_FILE, CHECK_RUN_FILE } from './src/runstamp.ts';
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
import fs, { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { runChainInheritSuite } from './selftest/suites/chain-inherit.ts';
import { runSubsetCoverSuite } from './selftest/suites/subset-cover.ts';
import { runFootOwnershipSuite } from './selftest/suites/foot-ownership.ts';
import { assembleStage, foldsLines, RIGC_MODEL_DOCUMENT, rigStage } from './src/build.ts';
import { writeCheckRig as originalWriteCheckRig } from './fixtures/checkrig.ts';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe } from './fixtures/cloth.ts';
import { type ProposeFixturePart, writeProposeFixture as originalWriteProposeFixture } from './fixtures/propose.ts';
// The runtime's own posing, for the one control that measures where a mesh's pixels go (PR14): a second opinion about a weighted vertex is what a measurement must not carry.
import { writePsdFixture as originalWritePsdFixture, writeWrapperFixture as originalWriteWrapperFixture } from './fixtures/synthetic.ts';
import { type AssembleInput, DEFAULT_PROJECT_RULE, drawOrder, type LimbPart, limbOrder, stageFields } from './src/assemble.ts';
import { barsNotMet, BUILD_REPORT_FILE, DEFAULT_PACK_MODE, FOLD_LINE, type FoldsLine, GEOMETRY_FILE, IDLE_MAX_PX, JUDGEMENT_LINES, MOTION_SEAM_LINE, type MotionSeamLine, packageRigc, packedBuildArgs, readMotionSeamBackground, motionSeamRequired, REPORTED_LINES, rigcIdentity, type RigcRunner, rigcRunnerAt, type RigcSpawn, SEAM_PX_BAR, SEAM_PX_LEVEL, officialRenderer, withoutPhysics } from './src/check.ts';
import { readRequirements } from './src/requirements.ts';
import { IDLE_FPS } from './src/motion.ts';
import { ANIMATIONS_FROM_SPEC, type BoneEntry, type CharacterConfig, type ConfigConstraint, configFileReferences, type Cut, type Limb, loadConfig, type Patch, type PlanEntry, parseConfig } from './src/config.ts';
import { blocks } from './fixtures/contour.ts';
import { type AlphaMask } from '@rig-c/core/mesh';
import { deflate9 } from '@rig-c/core/plate';
import { syntheticPolicy } from './fixtures/automesh.ts';
import { withPolicyMotion } from './fixtures/automotion.ts';
import { type AutoMotionCase } from './src/automotion.ts';
import { PartsError, type Problem } from './src/errors.ts';
import { type Layer, type LayerSet, readWrapperLayers } from './src/layers.ts';
import { PAINTING_RUN, type PartsFile, readFrom as originalReadFrom, readParts } from './src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from './src/raster/index.ts';
import { type BoneBasis, PartSet, type Placement, type Proposal, propose, gridNote, figureGrid, partGrid, readPartSet as originalReadPartSet, DEFAULT_GRID_RULE, PROPOSAL_CONFIG_SECTIONS } from './src/propose.ts';
import { parseKeypoints, type RigJoints, toRigJoints } from './src/keypoints.ts';
import { type PoseName, POSES } from './fixtures/poses.ts';
import { rigConfig, rigImages, rigParts, writeRigFixture as originalWriteRigFixture } from './fixtures/rig.ts';
import { buildRig as originalBuildRig, type MeshReport, rigJsonText, type RigSpec } from './src/rig.ts';
import { composeFromFiles, IMAGE_SEP, PREFIX_SEP, unprefixedNames } from './src/scene.ts';
import { sceneText } from './fixtures/scene.ts';
import { dustOf, figureRules, jsonValueSpan } from './src/meshdraft.ts';
import { type CheckSide, PROVENANCE_FILE } from './src/remesh.ts';
import { RETUNE_FILE } from './src/retune.ts';
import { DRAFT_COARSE_GRID, DRAFT_COSTLY_GRID, draftConfig, writeDraftFixture } from './fixtures/meshdraft.ts';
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
  // Issue #1747: core reads its deflate.wasm on the first PNG a process writes. That is code, not test data, so it loads before the guard.
  deflate9(new Uint8Array(1));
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
  TIP_OVER_ROOT: ['no-idle', 'no-parts', 'no-swing-parts', 'below-travel-floor', 'no-reading'],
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
  SEAM_OVER_MOTION: ['no-parts', 'no-root-gate', 'no-animation', 'no-complete-root-reading'],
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
  const expectedLastIndex =
    typeof seam.period === 'number' && Number.isFinite(seam.period) && seam.period > 0 ? Math.round(seam.period * IDLE_FPS) : -1;
  if (seam.spec !== 'rigc-loop-seam/1' || seam.status !== 'met' || seam.animation !== 'idle' || set.animation !== 'idle' ||
      seam.fps !== IDLE_FPS || seam.fps !== set.fps || typeof seam.period !== 'number' || !Number.isFinite(seam.period) || seam.period <= 0 ||
      !Number.isSafeInteger(expectedLastIndex) || set.sampled !== expectedLastIndex + 1 || set.duration !== expectedLastIndex * (1 / IDLE_FPS) ||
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

function isDriveRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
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

function runGroundExamplesSuite(): number | null {
  return runGroundExamplesSuiteImpl({ ROOT, temp, validationHole, sampleProduction });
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

function scanText(files: ReadonlyArray<readonly [string, string]>, test: (text: string) => string | null): string[] {
  const hits: string[] = [];
  for (const [name, text] of files) {
    const hit = test(text);
    if (hit !== null) hits.push(`${name}: ${hit}`);
  }
  return hits;
}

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

// The runtime version in CK51's named-entry positive fixture; TY10 holds the live pin to it.
const ENTRY_FIXTURE_SPINE_CORE = '4.3.13';
const SPINE_CORE = '@esotericsoftware/spine-core';
/** The upstream compiler's canonical npm name; the command remains `rigc`. */
const RIGC_PACKAGE = '@rig-c/core';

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

const sortedUnique = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** What `cli.ts` exposes: the commands `main` dispatches and the ones `LATER` registers, and every flag it spells as a quoted literal. */
function cliSurface(cli: string): { commands: string[]; flags: string[] } {
  const dispatched = [...cli.matchAll(/if \(command === '([a-z][a-z-]*)'\) return cmd/g)].map((m) => m[1]);
  const later = /const LATER\b[^=]*=\s*\[([\s\S]*?)\];/.exec(cli);
  const registered = later === null ? [] : [...later[1].matchAll(/\[\s*'([a-z][a-z-]*)'/g)].map((m) => m[1]);
  return { commands: sortedUnique([...dispatched, ...registered]), flags: sortedUnique([...cli.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1])) };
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
  | 'check'
  | 'assemble-examples'
  | 'chain'
  | 'readme-loop'
  | 'tree'
  | 'run-tally';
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
  'assemble-examples': 'selftest/suites/assemble-examples.ts',
  'chain': 'selftest/suites/chain.ts',
  'readme-loop': 'selftest/suites/readme-loop.ts',
  'tree': 'selftest/suites/tree.ts',
  'run-tally': 'selftest/suites/run-tally.ts',
} as const satisfies { readonly [Key in MovedSuiteKey]: `selftest/suites/${Key}.ts` };
// Static prefix discovery follows named imports only through supplied sources.
const SELFTEST_MODULE_FILES = [
  'selftest/support.ts',
  'selftest/raster-fixtures.ts',
  'selftest/temp.ts',
  ...Object.values(MOVED_SUITE_FILES),
  'selftest/suites/assemble-artist.ts',
  'selftest/suites/assemble-cuts.ts',
  'selftest/suites/assemble-limbs.ts',
  'selftest/suites/assemble-yield.ts',
  'selftest/suites/auto-mesh-geometry.ts',
  'selftest/suites/build-context.ts',
  'selftest/suites/build-gesture.ts',
  'selftest/suites/build-idle.ts',
  'selftest/suites/build-islands.ts',
  'selftest/suites/build-limbs.ts',
  'selftest/suites/build-outfit.ts',
  'selftest/suites/build-overlap.ts',
  'selftest/suites/build-records.ts',
  'selftest/suites/build-requirements.ts',
  'selftest/suites/build-seam.ts',
  'selftest/suites/build-sets.ts',
  'selftest/suites/check-animation.ts',
  'selftest/suites/check-environment.ts',
  'selftest/suites/check-fixture-line.ts',
  'selftest/suites/check-gate-chain.ts',
  'selftest/suites/check-judgements.ts',
  'selftest/suites/check-limbs.ts',
  'selftest/suites/check-motion-seam.ts',
  'selftest/suites/check-requirements.ts',
  'selftest/suites/check-rider.ts',
  'selftest/suites/check-rows.ts',
  'selftest/suites/check-seated.ts',
  'selftest/suites/check-shared.ts',
  'selftest/suites/check-source.ts',
  'selftest/suites/check-stretch.ts',
  'selftest/suites/check-sweep.ts',
  'selftest/suites/config-constraints.ts',
  'selftest/suites/config-motion.ts',
  'selftest/suites/config-sections.ts',
  'selftest/suites/config-shared.ts',
  'selftest/suites/propose-chains.ts',
  'selftest/suites/propose-cloth.ts',
  'selftest/suites/propose-features.ts',
  'selftest/suites/propose-fixtures.ts',
  'selftest/suites/propose-frames.ts',
  'selftest/suites/propose-layers.ts',
  'selftest/suites/propose-pose.ts',
  'selftest/suites/propose-skirt.ts',
  'selftest/suites/propose-types.ts',
  'selftest/suites/rig-constraints.ts',
  'selftest/suites/rig-contour.ts',
  'selftest/suites/rig-face.ts',
  'selftest/suites/rig-motion.ts',
  'selftest/suites/rig-stops.ts',
  'selftest/suites/rig-turn.ts',
  'selftest/suites/rig-weights.ts',
  'selftest/suites/rig-world.ts',
  'selftest/suites/scene-camera.ts',
  'selftest/suites/scene-canvas.ts',
  'selftest/suites/scene-clips.ts',
  'selftest/suites/scene-dial.ts',
  'selftest/suites/scene-ownership.ts',
  'selftest/suites/scene-placement.ts',
  'selftest/suites/scene-plates.ts',
  'selftest/suites/scene-receipts.ts',
  'selftest/suites/scene-repeat.ts',
  'selftest/suites/scene-stretch.ts',
  'selftest/suites/scene-support.ts',
  'selftest/suites/scene-wind.ts',
  'selftest/suites/tree-headings.ts',
  'selftest/suites/tree-ledger.ts',
  'selftest/suites/tree-names.ts',
  'selftest/suites/tree-source.ts',
];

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

function enterSampleProducerContext(): void { sampleProducerContext++; }
function leaveSampleProducerContext(): void { sampleProducerContext--; }

export {
  ACTIVE_VALIDATION_FEATURES,
  ASSEMBLE_STAGES,
  FLAT_FORM_RENDER_CEILING,
  OLD_README_PASTE_LINE,
  boneAt,
  chainCheckWholeFile,
  compiledSlots,
  enterSampleProducerContext,
  expectedContourProposal,
  firstLineDiff,
  flatFormLine,
  hazeLayer,
  leaveSampleProducerContext,
  pasteSites,
  quietSay,
  readmeLoopLines,
  readmePasteSections,
  runAssembleExampleStage,
  runChainSuite,
  runPublicScenes,
  runReadmeLoop,
  runValidationFeatureUnit,
  runValidationReadmeTipDefect,
  runValidationTravelProbe,
  sampleBuild,
  sampleProduction,
  sampleScratchConfig,
  sceneBarLines,
  sceneUnrenamed,
  validationHole,
  withLayer,
  withoutEyeSquash,
};
export type {
  AssembleStage,
};

export {
  ASSEMBLE_STAGE_FLAG,
  CASE_GROUP_UNITS,
  CHECK_SKIP_REASONS,
  CORPUS_FLAG,
  END_UNIT,
  ENV_TWINS,
  FORBIDDEN_BEGIN,
  FORBIDDEN_END,
  FORBIDDEN_NAMES,
  LEGACY_SHARD_RECORD_SPEC,
  MERGE_FLAG,
  ONLY_FLAG,
  RECORD_FLAG,
  RIGC_PACKAGE,
  RUN_FLAGS,
  SELFTEST_FAMILY_LIMIT_BYTES,
  SELFTEST_MODULE_FILES,
  SELFTEST_USAGE_EXIT,
  SHARDS,
  SHARD_FLAG,
  SHARD_RECORD_SPEC,
  SPLIT_SUITES,
  STARTED_FIRST,
  SUITES,
  SUMMARY_JSON_FLAG,
  SUMMARY_JSON_SPEC,
  SUMMARY_JSON_TOOL,
  TALLY_SUITE,
  UNIT_MARK,
  VERDICT_GUTTER,
  buildSummaryJson,
  casePrefix,
  casePrefixFaults,
  defaultSelftestWorkers,
  dispatchOrder,
  envTwin,
  finishSelftestPeak,
  gutterWord,
  isSectionHeader,
  longLineFaults,
  parseShardRecord,
  partialVerdict,
  printGreenSummary,
  readAssembleStageArgs,
  readRunArgs,
  recordFaults,
  replayAssembleStage,
  replayUnits,
  replayWorker,
  runUnits,
  scanText,
  selftestFamilyRss,
  selftestPeakFinish,
  selftestPeakVerdict,
  shardFaults,
  sortedUnique,
  startSelftestPeak,
  suiteSetFaults,
  unitMeasurement,
  workerRunOf,
};
export type {
  CheckBarId,
  SelftestRssRow,
  SelftestSummaryJson,
  ShardRecord,
  SuiteBlock,
  UnitMeasurement,
  WorkerRun,
};
