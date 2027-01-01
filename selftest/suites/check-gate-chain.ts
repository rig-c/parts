import { counter } from '../support.ts';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  barsNotMet, checkBarOutcomes, requirementsNotPass, buildGateLines, causeLines, chainLagWindows, chainLine, gateGreen, packEdgeProblems, type PackMode,
  opaqueShare, type PageEdges, parsePackLines, readRigcEntry, RIGC_ENTRY_VERSION, rigcFailed,
} from '../../src/check.ts';
import { lagStep, readSine } from '../../src/instruments.ts';
import { sineTrack } from '../../src/motion.ts';
import { failLine as printedFailLine, type Problem } from '../../src/errors.ts';
import { ENTRY_FIXTURE_SPINE_CORE, SPINE_CORE, codes, refusals, suiteRigc, temp } from '../../selftest.ts';

function runCheckGateChainCases(say: ReturnType<typeof counter>['say']): void {
  const data = new Uint8ClampedArray([91, 0, 0, 0, 0, 91, 90, 89, 1, 255, 254, 253, 254, 0, 0, 0, 255, 77]).subarray(1, 18);
  const share = opaqueShare({ width: 4, height: 1, data });
  const empty = opaqueShare({ width: 0, height: 0, data: new Uint8ClampedArray() });
  say('CK187302_PAGE_OPAQUE_SHARE_COUNTS_ANY_NONZERO_ALPHA', share === 3 / 4 && Number.isNaN(empty),
    `page share ${share}, empty ratio ${empty}`, 'count alpha bytes strictly above zero within the raster view');
  const gate = { gate_spine_html_green: true };
  const clean = { ...gate, seam_mean: 0, seam_px_over_40: 0 };
  const badSets = [new Array<unknown>(2), 42].map(sets => ({ ...clean, sets }));
  const badLoop = { ...gate, loop_max_diff: '0' };
  say(
    'CK1815_CORRUPT_READINGS_CANNOT_CLEAR_BARS',
    barsNotMet({ ...clean, sets: { alt: clean }, loop_max_diff: 0 }).length === 0 &&
      checkBarOutcomes({ ...gate, loop_max_diff: null }, {}).loop.status === 'SKIP' &&
      badSets.every(fig => barsNotMet(fig).join() === 'seam' && checkBarOutcomes(fig, {}).seam.status === 'FAIL') &&
      barsNotMet(badLoop).join() === 'loop' && checkBarOutcomes(badLoop, {}).loop.status === 'FAIL',
    `malformed sets ${badSets.map(barsNotMet).join('/')}, string diff ${barsNotMet(badLoop).join()}`,
    'optional measurements may be absent, but a corrupt container or a string difference is not an absent reading',
  );
  const seams = [
    { ...gate, seam_mean: 0 },
    { ...clean, seam_mean: NaN },
    { ...clean, seam_frame_scale: Infinity, seam_px_over_40: 100000 },
    { ...clean, seam_px_over_40: -Infinity },
    { ...clean, sets: { alt: { seam_mean: 0, seam_px_over_40: NaN } } },
  ].map(fig => barsNotMet(fig).join(','));
  say(
    'CK1793_SEAM_REQUIRES_COMPLETE_FINITE_READINGS',
    barsNotMet(clean).length === 0 && checkBarOutcomes(gate, {}).seam.status === 'SKIP' &&
      seams.every(name => name === 'seam'),
    `legacy scale omitted, missing count / NaN / infinite scale / negative infinity / alternate -> ${JSON.stringify(seams)}`,
    'absence of parts may skip the bar, but a partial reading or unordered comparison cannot clear it',
  );
  const pass = { status: 'PASS' };
  const inherited = Object.create(pass);
  const failed = requirementsNotPass({ requirements: { lines: { valid: pass, grip: inherited } } });
  const blink = (line: unknown) => checkBarOutcomes({ ...gate, BLINK_NO_HOLE: line }, {}).BLINK_NO_HOLE.status;
  say(
    'CK1793_ONLY_OWN_VERDICTS_CAN_PASS',
    barsNotMet(Object.create(gate)).join(',') === 'gate' && barsNotMet(gate).length === 0 &&
      blink(pass) === 'PASS' && blink(inherited) === 'FAIL' && failed.join(',') === 'grip' &&
      barsNotMet({ ...gate, BLINK_NO_HOLE: { status: 'PAS' } }).join(',') === 'BLINK_NO_HOLE',
    `own blink ${blink(pass)}, inherited blink ${blink(inherited)}, unmet requirements ${failed.join(',')}`,
    'a prototype cannot certify a report, and a corrupt verdict is not an unmeasured line',
  );
  const tenFailed = '  ..    49 assertions: 23 measured (13 passed, 10 failed), 26 skipped';
  const pack = parsePackLines(['  ..    pack: skeleton.png 1024x2048, 21 region(s), 49.2% covered, padding 2']);
  say(
    'CK08_A_GATE_IS_READ_BY_ITS_COUNT_NOT_BY_A_SUBSTRING_AND_NO_SUMMARY_IS_NOT_GREEN',
    tenFailed.includes('0 failed') && !gateGreen(0, [tenFailed]) && !gateGreen(0, []) && gateGreen(0, ['  ..    49 assertions: 14 measured (14 passed, 0 failed)']) && !gateGreen(1, ['  ..    49 assertions: 14 measured (14 passed, 0 failed)']) &&
      pack.length === 1 && pack[0].width === 1024 && pack[0].height === 2048 && pack[0].regions === 21 && pack[0].coveredPct === 49.2 && pack[0].padding === 2,
    `"10 failed" contains "0 failed" (${tenFailed.includes('0 failed')}) and reads ${gateGreen(0, [tenFailed]) ? 'GREEN' : 'red'}; no summary line reads ${gateGreen(0, []) ? 'GREEN' : 'red'}; a pack line parses to ${JSON.stringify(pack[0] ?? null)}`,
    "the reference judged a gate by the substring \"0 failed\", which \"10 failed\" contains, and by Python's all() over the summary lines, which is True of none; both would print green over a red build",
  );

  // The pack line, read whole: rigc 1.5.1-2.0.3's two forms (no shape clause, so rect) are read, anything else is
  // refused, and a line that disagrees with the --page-edges passed is refused. Every expectation is the line's own text.
  const freeLine = '  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges free';
  const potLine = '  ..    pack: skeleton.png 512x1024, 4 region(s), 22.9% covered, padding 2';
  const readFree = parsePackLines([freeLine]);
  const readPot = parsePackLines([potLine]);
  const diagonal = refusals(() => parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges diagonal']));
  const noPadding = refusals(() => parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered']));
  const rectUnder = (pageEdges: PageEdges): PackMode => ({ pageEdges, packShape: 'rect' });
  const freeUnderFree = packEdgeProblems(readFree, rectUnder('free'));
  const potUnderPot = packEdgeProblems(readPot, rectUnder('pot'));
  const potUnderFree = packEdgeProblems(readPot, rectUnder('free'));
  const freeUnderPot = packEdgeProblems(readFree, rectUnder('pot'));
  const odd = packEdgeProblems(parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2']), rectUnder('pot'));
  const one = (ps: Problem[]): string => ps.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' / ') || 'none';
  say(
    'CK49_A_PACK_LINE_IS_READ_WHOLE_AND_ONE_THAT_DISAGREES_WITH_THE_PAGE_EDGES_PASSED_IS_REFUSED',
    readFree.length === 1 &&
      readFree[0].pageEdges === 'free' &&
      readFree[0].width === 300 &&
      readFree[0].height === 500 &&
      readFree[0].line === freeLine.trim().replace(/^\.\.\s+/, '') &&
      readPot.length === 1 &&
      readPot[0].pageEdges === 'pot' &&
      freeUnderFree.length === 0 &&
      potUnderPot.length === 0 &&
      codes(diagonal) === 'CHECK_PACK_LINE_READS rigc\'s pack line "pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges diagonal"' &&
      codes(noPadding).startsWith('CHECK_PACK_LINE_READS ') &&
      potUnderFree.length === 1 &&
      potUnderFree[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      potUnderFree[0].detail.startsWith("rigc's pack line says page edges pot") &&
      freeUnderPot.length === 1 &&
      freeUnderPot[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      freeUnderPot[0].detail.startsWith("rigc's pack line says page edges free") &&
      odd.length === 1 &&
      odd[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      odd[0].detail.startsWith('is 300x500;'),
    `both forms read (free ${readFree[0]?.pageEdges}, pot ${readPot[0]?.pageEdges}); "page edges diagonal" -> ${diagonal?.problems[0] === undefined ? 'read' : `${diagonal.problems[0].code}: ${diagonal.problems[0].object}`}; no padding -> ${noPadding?.problems[0]?.code ?? 'read'}; a pot line under --page-edges free -> ${one(potUnderFree)}; a free line under pot -> ${one(freeUnderPot)}; 300x500 with no suffix under pot -> ${one(odd)}`,
    'a pack line half-read would drop the one field that changed, and a page whose edges are not the ones asked for is a build nobody ran; both are refused by name, and the two agreeing lines are the positive control',
  );

  // rig-c 2.1's pack line ends in the shape it packed under, after the page-edges clause or after the padding
  // (the four lines below are the forms rigc 2.1.3 and 2.10.1 printed on the public demo, both edges by both shapes). The
  // 1.5-2.0 form above, with no shape clause, reads as rect; an unknown shape, or the clauses out of order, is refused
  // by name; and a shape that disagrees with the --pack-shape passed is refused as edges are. Every expectation is the
  // line's own text.
  const newForms = [
    { line: '  ..    pack: skeleton.png 967x1338, 22 region(s), 91.2% covered, padding 2, page edges free, shape rect', edges: 'free', shape: 'rect' },
    { line: '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon', edges: 'free', shape: 'polygon' },
    { line: '  ..    pack: skeleton.png 1024x2048, 22 region(s), 56.3% covered, padding 2, shape rect', edges: 'pot', shape: 'rect' },
    { line: '  ..    pack: skeleton.png 1024x2048, 22 region(s), 56.3% covered, padding 2, shape polygon', edges: 'pot', shape: 'polygon' },
  ].map((f) => ({ ...f, read: parsePackLines([f.line]) }));
  const formsRead = newForms.every((f) => f.read.length === 1 && f.read[0].pageEdges === f.edges && f.read[0].packShape === f.shape && f.read[0].line === f.line.trim().replace(/^\.\.\s+/, ''));
  const formsAgree = newForms.every((f) => packEdgeProblems(f.read, { pageEdges: f.read[0].pageEdges, packShape: f.read[0].packShape }).length === 0);
  const oldIsRect = readFree[0]?.packShape === 'rect' && readPot[0]?.packShape === 'rect';
  const hullShape = refusals(() => parsePackLines(['  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape hull']));
  const swapped = refusals(() => parsePackLines(['  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, shape polygon, page edges free']));
  const polygonUnderRect = packEdgeProblems(newForms[1].read, { pageEdges: 'free', packShape: 'rect' });
  const rectUnderPolygon = packEdgeProblems(newForms[0].read, { pageEdges: 'free', packShape: 'polygon' });
  const oldUnderPolygon = packEdgeProblems(readFree, { pageEdges: 'free', packShape: 'polygon' });
  const bothWrong = packEdgeProblems(newForms[3].read, { pageEdges: 'free', packShape: 'rect' });
  say(
    'CK55_THE_PACK_LINES_SHAPE_IS_READ_BY_NAME_IN_EVERY_FORM_AND_ONE_THAT_DISAGREES_WITH_THE_PACK_SHAPE_PASSED_IS_REFUSED',
    formsRead &&
      formsAgree &&
      oldIsRect &&
      codes(hullShape) === 'CHECK_PACK_LINE_READS rigc\'s pack line "pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape hull"' &&
      codes(swapped).startsWith('CHECK_PACK_LINE_READS ') &&
      polygonUnderRect.length === 1 &&
      polygonUnderRect[0].code === 'CHECK_PACK_SHAPE' &&
      polygonUnderRect[0].detail.startsWith('rigc\'s pack line says shape polygon (it ends ", shape polygon"); the build was run with --pack-shape rect') &&
      rectUnderPolygon.length === 1 &&
      rectUnderPolygon[0].code === 'CHECK_PACK_SHAPE' &&
      rectUnderPolygon[0].detail.startsWith('rigc\'s pack line says shape rect (it ends ", shape rect"); the build was run with --pack-shape polygon') &&
      oldUnderPolygon.length === 1 &&
      oldUnderPolygon[0].code === 'CHECK_PACK_SHAPE' &&
      oldUnderPolygon[0].detail.startsWith('rigc\'s pack line says shape rect (no ", shape" clause') &&
      bothWrong.map((q) => q.code).join(',') === 'CHECK_PACK_PAGE_EDGES,CHECK_PACK_SHAPE',
    `2.1 forms read (${newForms.map((f) => `${f.read[0]?.pageEdges}/${f.read[0]?.packShape}`).join(', ')}) and agree with their own flags: ${formsAgree}; the 1.5-2.0 forms read as ${readFree[0]?.packShape} and ${readPot[0]?.packShape}; "shape hull" -> ${hullShape?.problems[0]?.code ?? 'read'}; shape before page edges -> ${swapped?.problems[0]?.code ?? 'read'}; a polygon line under --pack-shape rect -> ${one(polygonUnderRect)}; a rect line under polygon -> ${one(rectUnderPolygon)}; a 2.0 line under polygon -> ${one(oldUnderPolygon)}; a pot polygon line under free rect -> ${bothWrong.map((q) => q.code).join(', ')}`,
    'rig-c 2.1 appended the shape to the pack line, which the 2.0 reader refused whole; the reader takes both forms by name and nothing looser, and a page packed under a shape nobody asked for is a build nobody ran, refused as a page with the wrong edges is',
  );

  // check's own refusal of a red rigc run with no FAIL line: the core entry's refusal of validate (rig-c 2.0.3,
  // the line as it printed it, cut after its first clause), a FAIL line, and a run that printed nothing.
  const coreValidate = 'rigc validate: `validate` runs through spine-core (the gate it re-runs is the round trip through it), and the runtime could not be used';
  const refusedValidate = rigcFailed('validate --profile spine', { status: 1, out: `${coreValidate}\n` }, []);
  const failLineKept = rigcFailed('validate --profile spine', { status: 1, out: '  FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x\nrigc: red\n' }, ['  FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x']);
  const printedNothing = rigcFailed('validate --profile spine', { status: 1, out: '\n' }, []);
  say(
    'CK50_A_RED_RIGC_RUN_WITH_NO_FAIL_LINE_IS_REFUSED_BY_THE_LINE_THAT_NAMES_WHY',
    refusedValidate.length === 1 &&
      refusedValidate[0].code === 'CHECK_RIGC_GREEN' &&
      refusedValidate[0].detail === `exit 1: ${coreValidate}` &&
      failLineKept.length === 1 &&
      failLineKept[0].detail === 'exit 1: FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x' &&
      printedNothing.length === 1 &&
      printedNothing[0].detail === 'exit 1, and it printed nothing' &&
      causeLines('rigc build a\n  ..    b\nrigc: could not launch bun: x\n').join('|') === 'rigc: could not launch bun: x',
    `the core entry's validate refusal -> ${refusedValidate.map((q) => q.detail).join(' / ').slice(0, 120)}…; a FAIL line -> ${failLineKept.map((q) => q.detail).join(' / ')}; nothing printed -> ${printedNothing.map((q) => q.detail).join(' / ')}`,
    'a red run whose reason was not a FAIL line was quoted by its last lines whatever they said, and one that printed nothing produced no problem at all, which refuseIfAny does not refuse; the core entry refuses validate in one line no gate filter reads',
  );

  // The entry, read by name off `rigc --version`: the launcher's two lines as rig-c 2.0.3 writes them,
  // a third form, no line at all, and the live rigc beside this package, which must be the round trip
  // with the generated fixture pin; TY10 holds that fixture to the repository's live pin.
  const fullEntry = readRigcEntry(`2.0.3\nentry: cli.ts — @esotericsoftware/spine-core ${ENTRY_FIXTURE_SPINE_CORE} present\n`);
  const coreEntry = readRigcEntry('2.0.3\nentry: cli_core.ts — @esotericsoftware/spine-core absent — the round trip and the commands that need it are not available here; see --help\n');
  const thirdEntry = refusals(() => readRigcEntry('2.1.0\nentry: cli_wasm.ts — something else\n'));
  const noEntry = refusals(() => readRigcEntry('1.5.1\n'));
  const live = spawnSync(suiteRigc(), ['--version'], { encoding: 'utf8' });
  const liveEntry = readRigcEntry(`${live.stdout ?? ''}${live.stderr ?? ''}`);
  const entryDir = temp('check-entry');
  const pinned = (() => {
    try {
      const fixtureManifest = join(entryDir, 'package.json');
      writeFileSync(fixtureManifest, `${JSON.stringify({ devDependencies: { [SPINE_CORE]: ENTRY_FIXTURE_SPINE_CORE } }, null, 2)}\n`);
      return (JSON.parse(readFileSync(fixtureManifest, 'utf8')) as { devDependencies: Record<string, string> }).devDependencies[SPINE_CORE];
    } finally { rmSync(entryDir, { recursive: true, force: true }); }
  })();
  say(
    'CK51_THE_RIGC_ENTRY_IS_READ_BY_NAME_IN_BOTH_FORMS_AND_ANY_OTHER_IS_REFUSED',
    JSON.stringify(fullEntry) === JSON.stringify({ entry: 'cli.ts', spine_core: ENTRY_FIXTURE_SPINE_CORE }) &&
      pinned === ENTRY_FIXTURE_SPINE_CORE &&
      JSON.stringify(coreEntry) === '{"entry":"cli_core.ts","spine_core":null}' &&
      codes(thirdEntry) === 'CHECK_RIGC_ENTRY_READS rigc\'s entry line "entry: cli_wasm.ts — something else"' &&
      codes(noEntry) === 'CHECK_RIGC_ENTRY `rigc --version`' &&
      (noEntry?.problems[0].detail.includes(`rig-c ${RIGC_ENTRY_VERSION} or later is required`) ?? false) &&
      liveEntry.entry === 'cli.ts' &&
      liveEntry.spine_core === pinned,
    `full ${JSON.stringify(fullEntry)}; core ${JSON.stringify(coreEntry)}; a third form -> ${codes(thirdEntry)}; no entry line -> ${codes(noEntry)}; the live rigc -> ${JSON.stringify(liveEntry)} against the generated fixture's spine-core pin ${pinned}`,
    "rig-c 2.0's launcher chooses which validator gates a build by whether spine-core resolves beside it, and check.json records which one did; a reader that took any entry: line would record a third entry as one of the two",
  );

  // Both entries' build reports through the gate filter and the green test. The lines are rig-c 2.10.1's
  // on one build of the demo, the compile pass (clauses and paths cut): the core entry prints 52 assertions, an A00
  // SKIP, the figures line the full entry prints (since 2.2.0, firejune/rigc#1114) and a here: line; the full entry
  // prints 50. The core entry's 2.1.3 form, whose figures line carried physicsConstraints alone, is still read.
  const coreOut = [
    "  SKIP  A00_ROUNDTRIP_PARSE: spine-core's parser is the subject of this rule and this entry links none of it",
    '  ..    52 assertions: 24 measured (24 passed, 0 failed), 28 skipped, 0 not in profile "spine-html"',
    '  ..    pages=22 regions=22 bones=72 slots=22 animations=1 version=4.3.13 regionAttachments=14 meshAttachments=8 physicsConstraints=0 rig=demo_painting profile=spine-html',
    "  ..    here: 43 rule(s) on the model side over the document, 8 of the round trip's own restated over the emitted text; not run: A00_ROUNDTRIP_PARSE",
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const core213Out = [
    "  SKIP  A00_ROUNDTRIP_PARSE: spine-core's parser is the subject of this rule and this entry links none of it",
    '  ..    52 assertions: 24 measured (24 passed, 0 failed), 28 skipped, 0 not in profile "spine-html"',
    '  ..    physicsConstraints=0',
    "  ..    here: 43 rule(s) on the model side over the document, 8 of the round trip's own restated over the emitted text; not run: A00_ROUNDTRIP_PARSE",
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const fullOut = [
    '  PASS  A00_ROUNDTRIP_PARSE',
    '  ..    50 assertions: 23 measured (23 passed, 0 failed), 27 skipped, 0 not in profile "spine-html"',
    '  ..    pages=22 regions=22 bones=72 slots=22 animations=1 version=4.3.13 regionAttachments=14 meshAttachments=8 physicsConstraints=0 rig=demo_painting profile=spine-html',
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const coreLines = buildGateLines(coreOut);
  const core213Lines = buildGateLines(core213Out);
  const fullLines = buildGateLines(fullOut);
  const coreRed = buildGateLines(coreOut.replace('(24 passed, 0 failed)', '(23 passed, 1 failed)'));
  say(
    'CK52_BOTH_RIGC_ENTRIES_BUILD_REPORTS_ARE_READ_AND_THE_CORE_ENTRYS_SAYS_WHICH_RULES_RAN',
    coreLines.length === 4 &&
      coreLines[1].trim().startsWith('..    pages=22 ') &&
      coreLines[2].trim().startsWith('..    here: ') &&
      gateGreen(0, coreLines) &&
      !gateGreen(0, coreRed) &&
      parsePackLines(coreLines).length === 1 &&
      core213Lines.length === 3 &&
      core213Lines[1].trim().startsWith('..    here: ') &&
      gateGreen(0, core213Lines) &&
      parsePackLines(core213Lines)[0].line === parsePackLines(coreLines)[0].line &&
      fullLines.length === 3 &&
      !fullLines.some((l) => l.includes('here: ')) &&
      gateGreen(0, fullLines) &&
      parsePackLines(fullLines)[0].line === parsePackLines(coreLines)[0].line,
    `core entry: ${coreLines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, coreLines)}, one failed red ${!gateGreen(0, coreRed)}; its 2.1.3 form: ${core213Lines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, core213Lines)}; full entry: ${fullLines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, fullLines)}`,
    "the gate file is the verdict's record, so under the core entry it must carry the here: line that says the round trip did not run; the summary is read by its counts in both forms (52 and 50 assertions), the figures line the core entry gained in 2.2.0 is kept as the full entry's is, and the pack line is the same line under either entry and either release",
  );

  // CHAIN_LAG reads motion.json and the bone tree only, so its controls need no render.
  const chainRig = { bones: [{ name: 'root' }, { name: 'a', parent: 'root' }, { name: 'b', parent: 'a' }, { name: 'c', parent: 'b' }] };
  const chainMotion = (phases: number[], amps: number[]): Record<string, unknown> => ({
    groups: {},
    animations: { idle: { duration: 4, tracks: ['a', 'b', 'c'].map((b, i) => sineTrack(b, 'rotate', amps[i], 4, phases[i], 0, 4)) } },
  });
  const judge = (m: Record<string, unknown>): { line: Record<string, unknown>; codes: string[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: chainRig, motion: m }, ps) as Record<string, unknown>;
    return { line, codes: ps.map((p) => p.code) };
  };
  const good = judge(chainMotion([0.1, 0.2, 0.3], [1, 2, 3]));
  const back = judge(chainMotion([0.3, 0.2, 0.1], [1, 2, 3]));
  const shrink = judge(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]));
  const mirrored = judge(chainMotion([0.1, 0.2, 0.3], [-1, -2, -3]));
  const read = readSine(sineTrack('a', 'rotate', 0.25, 2, 0.37, 0, 4).keys, 4);
  say(
    'CK13_CHAIN_LAG_READS_EACH_LINKS_PHASE_AND_NAMES_A_REVERSED_OR_SHRINKING_CHAIN',
    good.line.status === 'PASS' &&
      good.line.min_step === 0.1 &&
      back.line.status === 'FAIL' &&
      String(back.line.first_violation).includes('"b" follows its keyed ancestor "a" by -0.100') &&
      back.codes.every((c) => c === 'CHECK_CHAIN_LAG') &&
      shrink.line.status === 'FAIL' &&
      String(shrink.line.first_violation).includes('"b" swings 2.000 under "a"\'s 3.000') &&
      mirrored.line.status === 'PASS' &&
      read !== null &&
      Math.abs(read.phase - 0.37) < 1e-3 &&
      Math.abs(read.amp - 0.25) < 1e-3 &&
      read.period === 2 &&
      Math.abs(lagStep(0.9, 0.05) - 0.15) < 1e-12,
    `in order: ${String((good.line.chains as string[] | undefined)?.[0])}; reversed: ${String(back.line.first_violation)}; shrinking: ${String(shrink.line.first_violation)}; mirrored (negative amps) ${String(mirrored.line.status)}; a 2 s sine at phase 0.37, amp 0.25 reads ${JSON.stringify(read)}; a lag across the cycle's end (0.9 -> 0.05) reads ${lagStep(0.9, 0.05).toFixed(3)}`,
    'the model writes phase + lag*i and one amplitude per link (src/motion.ts); the reading recovers them from the keys alone, a mirrored chain (negative amps, half a cycle) is the same lag, and a chain that leads or shrinks toward its tip is named at its first link that does',
  );

  // Issue #245: a chain carrying a part the scene declares rests is held to the opposite amplitude relation — the tip
  // moves no more than the root — and keeps its lag. The part `hand` is a region on `c`, the chain's last link; `loose`
  // is a region on `root`, which no chain carries.
  const restRig = { ...chainRig, slots: [{ name: 'hand', bone: 'c', attachment: 'hand' }, { name: 'loose', bone: 'root', attachment: 'loose' }], skins: { default: { hand: { hand: { type: 'region' } }, loose: { loose: { type: 'region' } } } } };
  const judgeRest = (m: Record<string, unknown>, rests: string[]): { line: Record<string, unknown>; problems: Problem[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: restRig, motion: m }, ps, { path: 'scene.json', rests }) as Record<string, unknown>;
    return { line, problems: ps };
  };
  const restShrink = judgeRest(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]), ['hand']);
  const restGrow = judgeRest(chainMotion([0.1, 0.2, 0.3], [1, 2, 3]), ['hand']);
  const restBack = judgeRest(chainMotion([0.3, 0.2, 0.1], [3, 2, 1]), ['hand']);
  const restLoose = judgeRest(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]), ['loose']);
  const growDetail = restGrow.problems[0];
  say(
    'CK240_A_CHAIN_CARRYING_A_PART_DECLARED_RESTS_IS_HELD_TO_AMPLITUDES_THAT_DO_NOT_GROW_AND_KEEPS_ITS_LAG',
    restShrink.line.status === 'PASS' &&
      restShrink.problems.length === 0 &&
      JSON.stringify(Object.keys(restShrink.line).slice(0, 4)) === JSON.stringify(['status', 'declared_rests', 'resting_chains', 'chains']) &&
      JSON.stringify(restShrink.line.declared_rests) === '["hand"]' &&
      JSON.stringify(restShrink.line.resting_chains) === '["a > b > c"]' &&
      shrink.line.status === 'FAIL' &&
      restGrow.line.status === 'FAIL' &&
      restGrow.problems.length === 2 &&
      restGrow.problems.every((q) => q.code === 'CHECK_CHAIN_LAG') &&
      growDetail?.object === 'bone "b" in the chain from "a", which carries "hand", declared rests by scene.json' &&
      growDetail.detail.startsWith('amplitude 2.000 above the link above\'s 1.000; non-increasing down the chain is required') &&
      String(restGrow.line.first_violation) === '"b" swings 2.000 over "a"\'s 1.000 in a chain declared resting' &&
      restBack.line.status === 'FAIL' &&
      String(restBack.line.first_violation).includes('"b" follows its keyed ancestor "a" by -0.100') &&
      restLoose.line.status === 'FAIL' &&
      JSON.stringify(restLoose.line.resting_chains) === '[]' &&
      String(restLoose.line.first_violation) === String(shrink.line.first_violation),
    `declared, shrinking: ${String(restShrink.line.status)}, resting ${JSON.stringify(restShrink.line.resting_chains)} (undeclared ${String(shrink.line.status)}); declared, growing: ${String(restGrow.line.first_violation)} — ${growDetail?.object ?? 'no problem'}: ${growDetail?.detail.slice(0, 120) ?? ''}; declared, leading: ${String(restBack.line.first_violation)}; declared on a part no chain carries: ${String(restLoose.line.first_violation)}`,
    "issue #245, from the consumer's lying figure: CHAIN_LAG asked a leg chain for amplitudes growing toward the foot, the end that rests. A chain carrying a part declared rests (its bound bone walked up to the chain, as rises finds its chain) is read the opposite way — non-increasing, the planted growing chain refused at its first link that grows — while the lag is kept, since the declaration says how far the tip moves and not when; a declared part no chain carries relaxes nothing",
  );

  // Issue #580: the step refusal says the raw phases it read, the fold, and the passing range. The step is read modulo
  // half a cycle, so a child at 0.27 under a parent at 0 (0.27 past a quarter) reads -0.230, and negating the child's
  // amplitude (read as amplitude 1 at 0.77) reads the same step. Every expected figure below is computed by hand from
  // the definition: 0.27 - 0 = 0.270; 0.77 - 0 = 0.770; both fold (mod 0.5 = 0.27, past 1/4) to 0.27 - 0.5 = -0.230; the
  // passing child phases are 0 + 0.001 .. 0 + 0.25 and the same half a cycle on: [0.001, 0.250], [0.501, 0.750].
  const stepRig = { bones: [{ name: 'root' }, { name: 'chest', parent: 'root' }, { name: 'sleeve_l0', parent: 'chest' }] };
  const stepMotion = (parentPhase: number, childPhase: number, childAmp: number): Record<string, unknown> => ({
    groups: {},
    animations: { idle: { duration: 4, tracks: [sineTrack('chest', 'rotate', 1, 4, parentPhase, 0, 4), sineTrack('sleeve_l0', 'rotate', childAmp, 4, childPhase, 0, 4)] } },
  });
  const stepJudge = (parentPhase: number, childPhase: number, childAmp: number): { status: string; problems: Problem[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: stepRig, motion: stepMotion(parentPhase, childPhase, childAmp) }, ps) as Record<string, unknown>;
    return { status: String(line.status), problems: ps };
  };
  const expectedStep = (child: string, diff: string): string =>
    'phase step -0.230 cycle(s); >= 0.001 is required — a link must lag the one above it. ' +
    `Phases read: "chest" 0.000, "sleeve_l0" ${child} (a negative amplitude is read as amplitude > 0 at phase + 0.5); ` +
    `the step is their difference, ${diff}, folded into (-1/4, 1/4] cycle, since a sine's sign is half a cycle — so flipping an amplitude's sign does not change it. ` +
    'To pass, the child\'s phase is the parent\'s + 0.001 to + 0.25, modulo 0.5: here a "sleeve_l0" phase in [0.001, 0.250] or [0.501, 0.750] (its "phase", or the "lag" on the chain track)';
  // The bar reads the line for each of its four statements, so a detail missing any one fails it.
  const saysStep = (detail: string, child: string, diff: string): boolean =>
    detail.startsWith('phase step -0.230 cycle(s); >= 0.001 is required') &&
    detail.includes(`Phases read: "chest" 0.000, "sleeve_l0" ${child}`) &&
    detail.includes('a negative amplitude is read as amplitude > 0 at phase + 0.5') &&
    detail.includes(`difference, ${diff}, folded into (-1/4, 1/4]`) &&
    detail.includes("flipping an amplitude's sign does not change it") &&
    detail.includes('[0.001, 0.250] or [0.501, 0.750]');
  const plus = stepJudge(0, 0.27, 1);
  const minus = stepJudge(0, 0.27, -1);
  const plusLine = plus.problems.length === 1 ? printedFailLine(plus.problems[0]) : `${plus.problems.length} problems`;
  const minusLine = minus.problems.length === 1 ? printedFailLine(minus.problems[0]) : `${minus.problems.length} problems`;
  // Planted: the detail this line carried before issue #580, for the same edge.
  const before580 = 'phase step -0.230 cycle(s); >= 0.001 is required — a link must lag the one above it (a larger "phase", or a positive "lag" on the chain track)';
  say(
    'CK530_A_CHAIN_STEP_REFUSAL_SAYS_THE_RAW_PHASES_THE_HALF_CYCLE_FOLD_AND_THE_PASSING_RANGE_AND_A_SIGN_FLIP_KEEPS_THE_STEP',
    plus.status === 'FAIL' &&
      minus.status === 'FAIL' &&
      plus.problems.length === 1 &&
      minus.problems.length === 1 &&
      plus.problems[0].code === 'CHECK_CHAIN_LAG' &&
      plus.problems[0].object === 'bone "sleeve_l0" under "chest"' &&
      minus.problems[0].object === 'bone "sleeve_l0" under "chest"' &&
      plus.problems[0].detail === expectedStep('0.270', '0.270') &&
      minus.problems[0].detail === expectedStep('0.770', '0.770') &&
      saysStep(plus.problems[0].detail, '0.270', '0.270') &&
      saysStep(minus.problems[0].detail, '0.770', '0.770') &&
      plusLine.endsWith('(see rig-parts guide CHECK_CHAIN_LAG)') &&
      !saysStep(before580, '0.270', '0.270'),
    `amp +1: ${plusLine} || amp -1: ${minusLine} || planted, the pre-#580 detail: ${saysStep(before580, '0.270', '0.270') ? 'ACCEPTED' : 'refused by the same reading'}`,
    "issue #580: a negated amplitude was read as a refusal of its sign, and \"a larger phase\" does not help until the phase has gone half a cycle; the line now names the phases read (a negative amplitude already at + 0.5), the fold into (-1/4, 1/4] that makes the sign irrelevant, and the child phases that pass for this parent — the same step, -0.230, both times",
  );

  // Issue #580: the range the line prints is the range the bar passes. A parent at 0 and at 0.9 (whose windows cross
  // the cycle's end), each child at the windows' edges and one step of 0.001 outside them, with the amplitude positive
  // and negated: the verdict is PASS exactly where the printed windows hold the child phase as read. Expected windows by
  // hand: parent 0 -> [0.001, 0.250], [0.501, 0.750]; parent 0.9 -> [0.000, 0.150], [0.401, 0.650], [0.901, 1).
  const inWindows = (ws: ReadonlyArray<readonly [number, number]>, x: number): boolean => ws.some(([lo, hi]) => x >= lo - 1e-9 && (hi === 1 ? x < 1 : x <= hi + 1e-9));
  const probes: Array<[number, number[]]> = [
    [0, [0, 0.001, 0.25, 0.251, 0.5, 0.501, 0.75, 0.751]],
    [0.9, [0.9, 0.901, 0.999, 0, 0.15, 0.151, 0.4, 0.401, 0.65, 0.651]],
  ];
  const windowRows: string[] = [];
  let windowsAgree = true;
  let plantedAgrees = true;
  for (const [parentPhase, children] of probes) {
    const ws = chainLagWindows(parentPhase);
    // Planted: the one window the pre-#580 advice ("a larger phase") implies, without the half cycle.
    const one: Array<[number, number]> = [[parentPhase + 0.001, parentPhase + 0.25]];
    for (const child of children) {
      for (const amp of [1, -1]) {
        const read = (((child + (amp < 0 ? 0.5 : 0)) % 1) + 1) % 1;
        const v = stepJudge(parentPhase, child, amp);
        const passes = v.status === 'PASS';
        if (passes !== inWindows(ws, Math.round(read * 1000) / 1000)) windowsAgree = false;
        if (passes !== inWindows(one, read)) plantedAgrees = false;
        windowRows.push(`${parentPhase}/${child}${amp < 0 ? '-' : '+'} ${v.status}`);
      }
    }
  }
  const wrapDetail = stepJudge(0.9, 0.2, 1).problems[0]?.detail ?? '';
  say(
    'CK531_THE_PASSING_RANGE_A_CHAIN_STEP_REFUSAL_PRINTS_IS_THE_RANGE_THE_BAR_PASSES_ACROSS_THE_CYCLE_END_AND_A_SIGN_FLIP',
    windowsAgree &&
      !plantedAgrees &&
      JSON.stringify(chainLagWindows(0)) === '[[0.001,0.25],[0.501,0.75]]' &&
      JSON.stringify(chainLagWindows(0.9)) === '[[0,0.15],[0.401,0.65],[0.901,1]]' &&
      wrapDetail.includes('phase step -0.200 cycle(s)') &&
      wrapDetail.includes('difference, 0.300, folded') &&
      wrapDetail.includes('a "sleeve_l0" phase in [0.000, 0.150] or [0.401, 0.650] or [0.901, 1)'),
    `${windowRows.join(', ')}; printed windows ${windowsAgree ? 'agree with every verdict' : 'DISAGREE with a verdict'}; planted single window ${plantedAgrees ? 'AGREES (no control)' : 'disagrees, as it must'}; parent 0.9, child 0.2: ${wrapDetail.slice(wrapDetail.indexOf('Phases read'))}`,
    'issue #580: the passing range is in the author\'s terms — child phases, modulo 0.5 — and it is held to the bar by probing its edges, not restated: two windows half a cycle apart, a window crossing the cycle\'s end split at 1, and a negated amplitude (read at + 0.5) passing exactly where the positive one does',
  );
}

export { runCheckGateChainCases };
