import { type RunTally, SUMMARY_JSON_SPEC, SUMMARY_JSON_TOOL, type SelftestSummaryJson } from '../../selftest.ts';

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
export function checkSummaryAgreement(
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
